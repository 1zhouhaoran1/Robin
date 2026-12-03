package io.github.ling71671.robin.platforms.kugou

import io.github.ling71671.robin.platforms.*
import java.time.Clock
import kotlin.test.*
import tools.jackson.databind.JsonNode

class KugouProviderTest {
    private val credential = KugouCredential("42", "fixture-only")
    private val account = ProviderAccount("42", KugouAccountContext(credential))
    private val fixture = json.readTree(javaClass.getResourceAsStream("/fixtures/kugou-issue-9.json")!!)
    private fun node(value: Any): JsonNode = json.valueToTree(value)

    @Test
    fun md5Vectors() {
        val params = mapOf("b" to "2", "a" to "1")
        assertEquals("15296c0392f84253df9929fd01fb2b1a", signature(true, params, "{}"))
        assertEquals("1b2ecb9deb4cc0c02364a3c159c2b79b", signature(false, params, "{}"))
    }

    @Test
    fun qrAndAccountVerification() {
        var status = 1
        var user = "42"
        var reject = false
        val provider = KugouProvider { op, args, saved ->
            when (op) {
                Operation.KEY -> node(mapOf("qrcode" to "fixture-key"))
                Operation.POLL -> {
                    assertEquals("fixture-key", args["qrcode"])
                    if (reject) throw ProviderSignInRequired()
                    node(mapOf("status" to status, "userid" to user, "token" to "fixture-only"))
                }
                Operation.LIST -> {
                    assertEquals("fixture-only", saved!!.token)
                    if (reject) throw ProviderSignInRequired()
                    node(mapOf("userid" to user, "list_count" to 0))
                }
                else -> error("Unexpected endpoint")
            }
        }
        val challenge = provider.startChallenge(Clock.systemUTC())
        assertEquals(qrContent("fixture-key"), challenge.qr.content)
        fun poll() = provider.pollChallenge(challenge.state)
        assertEquals(ProviderAuthorization.WaitingForScan, poll())
        status = 2
        assertEquals(ProviderAuthorization.WaitingForConfirmation, poll())
        status = 0
        assertEquals(ProviderAuthorization.Expired, poll())
        status = 17
        assertEquals(ProviderAuthorization.Failed, poll())
        status = 4
        val authorized = assertIs<ProviderAuthorization.Authorized<KugouCredential>>(poll())
        val restored = assertNotNull(provider.decodeCredential(provider.encodeCredential(authorized.credential)))
        assertEquals("42", provider.verifyAccount(restored)?.id)
        assertNull(provider.decodeCredential("invalid".toByteArray()))
        user = "7"
        assertNull(provider.verifyAccount(restored))
        user = ""
        assertEquals(ProviderAuthorization.Failed, poll())
        reject = true
        assertEquals(ProviderAuthorization.Rejected, poll())
        assertNull(provider.verifyAccount(restored))
    }

    private fun lists(total: Int, alter: (Int, MutableMap<String, Any?>) -> Unit = { _, _ -> }) =
        KugouProvider { op, args, _ ->
            assertEquals(Operation.LIST, op)
            val page = args.getValue("page") as Int
            val size = args.getValue("pagesize") as Int
            val rows = ((page - 1) * size until minOf(page * size, total)).map { index ->
                mapOf("global_collection_id" to "global/歌单-$index", "listid" to index + 1,
                    "name" to "Playlist $index", "count" to 84, "is_mine" to 0,
                    "list_create_userid" to if (index == 9) 99 else 42)
            }
            val data = mutableMapOf<String, Any?>("userid" to 42, "page" to page, "list_count" to total,
                "collect_count" to if (total == 10) 1 else 0, "info" to rows.ifEmpty { null })
            alter(page, data)
            node(data)
        }

    @Test
    fun accountPagesAndOpaqueIdentity() {
        for (total in listOf(0, 1, fixture.path("accountPlaylists").path("reported").intValue())) {
            val items = lists(total).playlists(account) {}
            assertEquals((0 until total).map { "Playlist $it" }, items.map { it.name })
            assertEquals(total, items.map { it.id }.toSet().size)
            assertTrue(items.all { it.id.matches(Regex("[a-zA-Z0-9_.-]+")) })
            items.forEachIndexed { index, item ->
                assertEquals("global/歌单-$index" to (index + 1).toString(), KugouPlaylist.identifiers(item.id))
            }
        }
        assertFailsWith<ProviderPlaylistNotFound> { lists(1).tracks(account, "invalid") {} }
        for (field in listOf("page", "list_count", "info")) {
            val source = lists(10) { page, data -> if (page == 2) data[field] = if (field == "info") null else 1 }
            assertFailsWith<ProviderUnavailable> { source.playlists(account) {} }
        }
        val duplicate = lists(10) { page, data -> if (page == 2) {
            val rows = data["info"] as List<*>
            data["info"] = List(rows.size) { rows.first() }
        } }
        assertFailsWith<ProviderUnavailable> { duplicate.playlists(account) {} }
        assertFailsWith<ProviderSignInRequired> { lists(1) { _, data -> data["userid"] = 3 }.playlists(account) {} }
    }

    private fun read(alter: (Int, Int, MutableMap<String, Any?>) -> Unit = { _, _, _ -> }): ProviderPlaylistTracks {
        val ids = fixture.path("trackRead").path("pages").flatMap { page ->
            page.path("tracks").toList().map { it.asString() }
        }.toMutableList()
        ids[30] = ids[29]
        val selected = KugouPlaylist("fixture/global", "7", "Playlist A", ids.size, true)
        val transport = KugouTransport { op, args, _ ->
            if (op == Operation.DETAIL) {
                assertEquals(listOf(mapOf("global_collection_id" to selected.globalId)), args["data"])
                node(listOf(mapOf("global_collection_id" to selected.globalId, "count" to ids.size)))
            } else {
                assertEquals(Operation.TRACKS, op)
                assertEquals(selected.listId, args["listid"])
                val page = args.getValue("page") as Int
                val size = args.getValue("pagesize") as Int
                val rows = ids.drop((page - 1) * size).take(size).map { mapOf("mixsongid" to it, "name" to it) }
                val data = mutableMapOf<String, Any?>("info" to rows.ifEmpty { null }, "count" to ids.size,
                    "page" to page, "pagesize" to size)
                alter(page, size, data)
                node(data)
            }
        }
        return KugouTracks(transport, credential, selected) {}.read()
    }

    @Test
    fun unconfirmedDetailPreservesTheListedCount() {
        val selected = KugouPlaylist("g", "7", "Fixture", 12, true)
        for (detail in listOf("""[{"global_collection_id":"other","count":12}]""", """[{"global_collection_id":"g"}]""", "null")) {
            val http = KugouTransport { op, _, _ ->
                assertEquals(Operation.DETAIL, op)
                json.readTree(detail)
            }
            val result = KugouTracks(http, credential, selected) {}.read()
            assertEquals(12, result.total)
            assertEquals(ProviderWarningCode.PLAYLIST_UNCONFIRMED, result.warning?.code)
        }
    }

    @Test
    fun readsThreePagesTerminalProbeAndIndependentControl() {
        val calls = mutableListOf<Pair<Int, Int>>()
        val result = read { page, size, _ -> calls += page to size }
        assertTrue(result.complete)
        assertEquals(84, result.items.size)
        assertEquals(result.items[29], result.items[30])
        assertTrue(result.items.all { it.artists.isEmpty() && it.album == null })
        assertEquals(listOf(1 to 30, 2 to 30, 3 to 30, 4 to 30, 1 to 84), calls)
    }

    @Test
    fun reportsOnlyVerifiedPrefixOnBadPagesAndMutation() {
        for ((field, value, code) in listOf(
            Triple("page", 1, ProviderWarningCode.PAGE_UNAVAILABLE),
            Triple("count", 83, ProviderWarningCode.PLAYLIST_CHANGED),
            Triple("info", emptyList<Any>(), ProviderWarningCode.COUNT_MISMATCH),
        )) {
            val result = read { page, _, data -> if (page == 2) data[field] = value }
            assertEquals(30, result.items.size)
            assertEquals(code, result.warning?.code)
        }
        for (field in listOf("name", "mixsongid")) {
            val invalid = read { page, _, data -> if (page == 3) {
                val rows = data["info"] as List<*>
                data["info"] = rows.take(1) + listOf(mapOf(field to "fixture")) + rows.drop(2)
            } }
            assertEquals(61, invalid.items.size)
            assertEquals(ProviderWarningCode.TRACK_UNAVAILABLE, invalid.warning?.code)
        }
        val terminal = read { page, _, _ -> if (page == 4) throw ProviderUnavailable() }
        assertEquals(84, terminal.items.size)
        assertEquals(ProviderWarningCode.PAGE_UNAVAILABLE, terminal.warning?.code)
        val changed = read { _, size, data -> if (size == 84) data["info"] = (data["info"] as List<*>).reversed() }
        assertTrue(changed.items.isEmpty())
        assertEquals(ProviderWarningCode.PLAYLIST_CHANGED, changed.warning?.code)
    }
}
