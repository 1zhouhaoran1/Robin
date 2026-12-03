package io.github.ling71671.robin.platforms.qqmusic

import io.github.ling71671.robin.platforms.ProviderPlaylistNotFound
import io.github.ling71671.robin.platforms.ProviderUnavailable
import io.github.ling71671.robin.platforms.ProviderWarningCode
import java.math.BigInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import tools.jackson.databind.JsonNode

class QqOpenPlaylistsTest {
    private val playlist = "18446744073709551614-12"
    private val identity = requireNotNull(QqPlaylistId.decode(playlist))

    private fun page(ids: List<Int>, total: Int, more: Any? = null) = qqJson(
        mapOf("dirinfo" to mapOf("dissid" to identity.id.toString(), "dirid" to identity.dirId),
            "total_song_num" to total, "songlist_size" to ids.size, "songlist" to ids.map(::song)) +
            if (more == null) emptyMap() else mapOf("hasmore" to more),
    )

    private fun song(id: Int) = mapOf("id" to id, "type" to 1, "name" to "Track $id")

    private fun reader(total: Int, detail: (Int, Int) -> JsonNode) = QqOpenPlaylists(qqFixtureCredential) { op, params ->
        when (op) {
            QqOperation.CREATED -> {
                assertEquals(mapOf("uin" to "42"), params)
                created(listOf(playlistRow(total)))
            }
            QqOperation.COLLECTED -> {
                assertEquals(mapOf<String, Any>("uin" to "fixture-encrypted", "offset" to 0, "size" to 10), params)
                collected(listOf(mapOf("tid" to 5, "name" to "Collected")), 1, false)
            }
            QqOperation.TRACKS -> {
                assertEquals(BigInteger(identity.id.toString()), params["disstid"])
                assertEquals(12, params["dirid"])
                assertEquals(1, params["orderlist"])
                detail(params.getValue("song_begin") as Int, params.getValue("song_num") as Int)
            }
            else -> error("Unexpected operation")
        }
    }

    @Test
    fun readsCreatedAndCollectedPlaylistsAndChecksMembership() {
        val source = reader(0) { _, _ -> error("Unexpected detail request") }
        val lists = source.list {}
        assertEquals(listOf(playlist, "5-0"), lists.map { it.id })
        assertNull(lists.last().trackCount)
        assertEquals(playlist, identity.encode())
        for (invalid in listOf("7-0", "../7-0", "005-0", "0-0", "7/0")) {
            assertFailsWith<ProviderPlaylistNotFound> { source.tracks(invalid) {} }
        }
    }

    @Test
    fun readsEmptyAndMultipageAccountCollectionsAndRejectsPartialListings() {
        var finished = true
        var repeat = false
        var collection = emptyList<Map<String, Any>>()
        val offsets = mutableListOf<Int>()
        val source = QqOpenPlaylists(qqFixtureCredential) { operation, params ->
            when (operation) {
                QqOperation.CREATED -> created(emptyList(), finished)
                QqOperation.COLLECTED -> {
                    val offset = params.getValue("offset") as Int
                    offsets.add(offset)
                    val rows = if (repeat && offset > 0) collection.take(1) else collection.drop(offset).take(10)
                    collected(rows, collection.size, offset + rows.size < collection.size)
                }
                else -> error("Unexpected operation")
            }
        }
        assertTrue(source.list {}.isEmpty())
        offsets.clear()
        collection = (1..11).map { mapOf("tid" to it, "name" to "List $it") }
        assertEquals(11, source.list {}.size)
        assertEquals(listOf(0, 10), offsets)
        repeat = true
        assertFailsWith<ProviderUnavailable> { source.list {} }
        finished = false
        assertFailsWith<ProviderUnavailable> { source.list {} }
    }

    @Test
    fun usesSixVerifiedOffsetsForTheSanitizedFiftyEightTrackFixture() {
        val fixture = javaClass.getResourceAsStream("/fixtures/qqmusic-issue-9.json")!!.use { qqMapper.readTree(it) }
        val pages = fixture.path("liveObservation").path("pages").toList()
        fun ids(row: JsonNode) = row.path("tracks").iterator().asSequence()
            .map { it.asString().removePrefix("T").toInt() }.toList()
        val orderedIds = pages.flatMap(::ids)
        val requests = mutableListOf<Pair<Int, Int>>()
        val result = reader(58) { offset, size ->
            requests.add(offset to size)
            if (size == 10) {
                val fixturePage = pages[offset / size]
                assertEquals(offset / size + 1, fixturePage.path("page").asInt())
                page(ids(fixturePage), fixturePage.path("total").asInt(), fixturePage.path("hasMore").asBoolean())
            } else {
                assertEquals(9, size)
                page(orderedIds.drop(offset).take(size), 58, offset + size < 58)
            }
        }.tracks(playlist) {}
        val offsets = (0..50 step 10).map { it to 10 }
        assertEquals(offsets + (0..54 step 9).map { it to 9 }, requests)
        assertTrue(result.complete)
        assertEquals(58, result.total)
        assertEquals((1..58).map { "$it-1" }, result.items.map { it.id })
    }

    @Test
    fun keepsRepeatedTracksAcrossABoundaryInOrder() {
        val ids = (1..10).toList() + listOf(10, 11)
        val result = reader(ids.size) { offset, size ->
            page(ids.drop(offset).take(size), ids.size, if (offset + size < ids.size) 1 else 0)
        }.tracks(playlist) {}
        assertTrue(result.complete)
        assertEquals(ids.map { "$it-1" }, result.items.map { it.id })
    }

    @Test
    fun confirmsTwoIdenticalPagesWhenTheyReallyOccurInThePlaylist() {
        val ids = (1..10).toList().let { it + it }
        val requests = mutableListOf<Pair<Int, Int>>()
        val result = reader(ids.size) { offset, size ->
            requests.add(offset to size)
            page(ids.drop(offset).take(size), ids.size, if (offset + size < ids.size) 1 else 0)
        }.tracks(playlist) {}
        assertTrue(result.complete)
        assertEquals(ids.map { "$it-1" }, result.items.map { it.id })
        assertEquals(listOf(0 to 10, 10 to 10, 0 to 9, 9 to 9, 18 to 9), requests)
    }

    @Test
    fun anUnconfirmedReplayReturnsOnlyThePrefixBeforeTheSuspectPage() {
        val ids = (1..20).toList()
        val result = reader(20) { offset, size ->
            page(if (size == 10) ids.take(size) else ids.drop(offset).take(size), 20, offset + size < 20)
        }.tracks(playlist) {}
        assertFalse(result.complete)
        assertEquals(ProviderWarningCode.PAGE_UNAVAILABLE, result.warning?.code)
        assertEquals(ids.take(10).map { "$it-1" }, result.items.map { it.id })
    }

    @Test
    fun shortTerminalReplayCannotPassIndependentVerification() {
        val ids = (1..12).toList()
        val requests = mutableListOf<Pair<Int, Int>>()
        val result = reader(12) { offset, size ->
            requests.add(offset to size)
            val returned = if (offset == 10 && size == 10) ids.take(2) else ids.drop(offset).take(size)
            page(returned, 12, offset + size < 12)
        }.tracks(playlist) {}
        assertEquals(listOf(0 to 10, 10 to 10, 0 to 9, 9 to 9), requests)
        assertFalse(result.complete)
        assertEquals(ProviderWarningCode.PAGE_UNAVAILABLE, result.warning?.code)
        assertEquals(12, result.total)
        assertEquals((1..10).map { "$it-1" }, result.items.map { it.id })
    }

    @Test
    fun verifiesLegitimateFinalEntriesThatMatchTheStartOfThePlaylist() {
        val ids = (1..10).toList() + listOf(1, 2)
        val result = reader(12) { offset, size ->
            page(ids.drop(offset).take(size), 12, offset + size < 12)
        }.tracks(playlist) {}
        assertTrue(result.complete)
        assertEquals(ids.map { "$it-1" }, result.items.map { it.id })
    }

    @Test
    fun preservesTheConfirmedPrefixOnFailureOrContradictoryResponses() {
        val invalidPages: List<Pair<ProviderWarningCode, () -> JsonNode>> = listOf(
            ProviderWarningCode.PAGE_UNAVAILABLE to { throw ProviderUnavailable() },
            ProviderWarningCode.PAGE_UNAVAILABLE to { page(listOf(11, 12), 12) },
            ProviderWarningCode.PLAYLIST_CHANGED to { page(listOf(11, 12), 13, false) },
            ProviderWarningCode.COUNT_MISMATCH to { page(listOf(11), 12, false) },
            ProviderWarningCode.COUNT_MISMATCH to { page(listOf(11, 12), 12, true) },
            ProviderWarningCode.TRACK_UNAVAILABLE to { page(listOf(11, 12), 12, false).also {
                (it.path("songlist").path(0) as tools.jackson.databind.node.ObjectNode).remove("name")
            } },
            ProviderWarningCode.PAGE_UNAVAILABLE to { page(listOf(11, 12), 12, false).also {
                (it as tools.jackson.databind.node.ObjectNode).put("song_begin", 0)
            } },
        )
        for ((code, invalidPage) in invalidPages) {
            val result = reader(12) { offset, _ ->
                if (offset == 0) page((1..10).toList(), 12, true) else invalidPage()
            }.tracks(playlist) {}
            assertFalse(result.complete)
            assertEquals(12, result.total)
            assertEquals((1..10).map { "$it-1" }, result.items.map { it.id })
            assertEquals(code, result.warning?.code)
            assertTrue(result.warning!!.message.contains("Page 2"))
        }
    }

    @Test
    fun preservesDifferentTypesAndMapsOptionalMetadata() {
        val result = reader(2) { _, _ -> page(listOf(1, 1), 2, false).also {
            val second = it.path("songlist").path(1) as tools.jackson.databind.node.ObjectNode
            second.put("type", 6)
            second.put("interval", 123)
            second.set("singer", qqJson(listOf(mapOf("name" to "First"), mapOf("name" to "Second"))))
            second.set("album", qqJson(mapOf("name" to "Album")))
        } }.tracks(playlist) {}
        assertTrue(result.complete)
        assertEquals(listOf("1-1", "1-6"), result.items.map { it.id })
        assertNull(result.items.first().album)
        assertEquals("Album", result.items.last().album)
        assertEquals(listOf("First", "Second"), result.items.last().artists)
        assertEquals(123_000L, result.items.last().durationMs)
    }

    @Test
    fun verifiesAnEmptyPlaylistAndChecksOrderAgainBeforeClaimingCompleteness() {
        assertTrue(reader(0) { _, _ -> page(emptyList(), 0, false) }.tracks(playlist) {}.complete)
        for ((expected, verification) in listOf<Pair<ProviderWarningCode, () -> JsonNode>>(
            ProviderWarningCode.PLAYLIST_CHANGED to { page(listOf(2, 1), 2, false) },
            ProviderWarningCode.PLAYLIST_UNCONFIRMED to { throw ProviderUnavailable() },
        )) {
            var requests = 0
            val result = reader(2) { _, _ -> if (++requests == 1) page(listOf(1, 2), 2, false) else verification() }
                .tracks(playlist) {}
            assertFalse(result.complete)
            assertEquals(expected, result.warning?.code)
            assertEquals(listOf("1-1", "2-1"), result.items.map { it.id })
        }
    }

    private fun playlistRow(total: Int) = mapOf(
        "tid" to identity.id.toString(), "dirId" to identity.dirId, "dirName" to "Created", "songNum" to total,
    )

    private fun created(rows: List<Map<String, Any>>, finished: Boolean = true) =
        qqJson(mapOf("v_playlist" to rows, "total" to rows.size, "bFinish" to finished))

    private fun collected(rows: List<Map<String, Any>>, total: Int, more: Boolean) =
        qqJson(mapOf("v_list" to rows, "number" to rows.size, "total" to total, "hasmore" to more,
            "hide" to false, "v_delTids" to emptyList<Int>(), "v_failTids" to emptyList<Int>()))
}
