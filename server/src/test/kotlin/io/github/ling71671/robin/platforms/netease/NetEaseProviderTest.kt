package io.github.ling71671.robin.platforms.netease

import io.github.ling71671.robin.platforms.MemoryProviderCredentials
import io.github.ling71671.robin.platforms.ProviderAccount
import io.github.ling71671.robin.platforms.ProviderPlatform
import io.github.ling71671.robin.platforms.ProviderSessionNotFound
import io.github.ling71671.robin.platforms.ProviderSessions
import io.github.ling71671.robin.platforms.ProviderSignInRequired
import io.github.ling71671.robin.platforms.ProviderTrack
import io.github.ling71671.robin.platforms.ProviderUnavailable
import io.github.ling71671.robin.platforms.ProviderWarningCode
import io.github.ling71671.robin.platforms.SessionDirectory
import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.assertFailsWith
import tools.jackson.databind.json.JsonMapper

class NetEaseProviderTest {
    private val json = JsonMapper.builder().build()
    private val credential = requireNotNull(NetEaseCredential.fromCookies(listOf("MUSIC_U=fixture-session; HttpOnly")))

    @Test
    fun qrStatusAndStoredSignIn() {
        val clock = TestClock()
        val store = MemoryProviderCredentials()
        var polls = 0
        var validated = 0
        val provider = NetEaseProvider(NetEaseTransport { endpoint, parameters, auth ->
            when (endpoint) {
                NetEaseEndpoint.QR_KEY -> reply(mapOf("code" to 200, "unikey" to "fixture key"))
                NetEaseEndpoint.QR_CHECK -> {
                    assertEquals("fixture key", parameters["key"])
                    polls++
                    if (polls == 1) reply(mapOf("code" to 802))
                    else reply(mapOf("code" to 803), listOf("MUSIC_U=fixture-session; HttpOnly"))
                }
                NetEaseEndpoint.ACCOUNT -> {
                    assertEquals("fixture-session", auth?.cookies?.get("MUSIC_U"))
                    validated++
                    if (validated == 1) throw ProviderUnavailable()
                    reply(mapOf("code" to 200, "account" to mapOf("id" to 42), "profile" to mapOf("userId" to "42")))
                }
                else -> error("Unexpected endpoint")
            }
        })
        val firstProcess = ProviderSessions(provider, store, SessionDirectory(), clock)
        val start = firstProcess.start()
        assertEquals("waiting-for-scan", start.status)
        assertEquals("https://music.163.com/login?codekey=fixture%20key", start.qr?.content)
        assertEquals("waiting-for-scan", firstProcess.poll(start.id).status)
        assertEquals(0, polls)
        assertFailsWith<ProviderSignInRequired> { firstProcess.playlists(start.id) }

        clock.advance(2500)
        assertEquals("waiting-for-confirmation", firstProcess.poll(start.id).status)
        clock.advance(2500)
        assertEquals("waiting-for-confirmation", firstProcess.poll(start.id).status)
        assertNull(store.read(ProviderPlatform.NETEASE))
        clock.advance(5000)
        val authorized = firstProcess.poll(start.id)
        assertEquals("authorized", authorized.status)
        assertEquals(2, polls)
        assertNull(authorized.qr)
        assertNotNull(store.read(ProviderPlatform.NETEASE))

        val afterRestart = ProviderSessions(provider, store, SessionDirectory(), clock)
        val restored = afterRestart.start()
        assertEquals("authorized", restored.status)
        afterRestart.clear()
        assertFailsWith<ProviderSessionNotFound> { afterRestart.poll(restored.id) }
        assertNull(store.read(ProviderPlatform.NETEASE))
        assertEquals("waiting-for-scan", afterRestart.start().status)
    }

    @Test
    fun canceledAndExpiredSessionsStopPolling() {
        val clock = TestClock()
        val provider = NetEaseProvider(NetEaseTransport { endpoint, _, _ ->
            assertEquals(NetEaseEndpoint.QR_KEY, endpoint)
            reply(mapOf("code" to 200, "unikey" to "fixture"))
        })
        val sessions = ProviderSessions(provider, MemoryProviderCredentials(), SessionDirectory(), clock)
        val first = sessions.start()
        val second = sessions.start()
        assertFailsWith<ProviderSessionNotFound> { sessions.poll(first.id) }
        clock.advance(180_000)
        assertEquals("expired", sessions.poll(second.id).status)
        assertNull(sessions.poll(second.id).qr)
        sessions.cancel(second.id)
        assertFailsWith<ProviderSessionNotFound> { sessions.poll(second.id) }
    }

    @Test
    fun listsEveryAccountPage() {
        val offsets = mutableListOf<Int>()
        val provider = NetEaseProvider(NetEaseTransport { endpoint, parameters, _ ->
            assertEquals(NetEaseEndpoint.PLAYLISTS, endpoint)
            assertEquals("42", parameters["uid"])
            val offset = parameters["offset"] as Int
            offsets.add(offset)
            val rows = if (offset == 0) 1..30 else 31..32
            reply(mapOf("code" to 200, "playlist" to rows.map { playlist(it, 0) }, "more" to (offset == 0)))
        })
        val rows = provider.playlists(ProviderAccount("42", credential)) {}
        assertEquals((1..32).map { it.toString() }, rows.map { it.id })
        assertEquals(listOf(0, 30), offsets)
    }

    @Test
    fun preservesTrackOrderAndRepeatedIdsAcrossAPageBoundary() {
        val ids = (1..100).toList() + listOf(100, 101, 102)
        val client = TrackClient(ids)
        val actual = NetEaseProvider(client).tracks(ProviderAccount("42", credential), "7") {}

        assertEquals(listOf(100, 3), client.songPages)
        assertEquals(2, client.manifestReads)
        assertTrue(actual.complete)
        assertNull(actual.warning)
        assertEquals(ids.size, actual.total)
        assertEquals(ids.map { it.toString() }, actual.items.map { it.id })
        assertEquals(ProviderTrack("1", "Track 1", listOf("Artist"), "Album", 1550), actual.items.first())
    }

    @Test
    fun returnsAWarningWithTheReadPrefixWhenALaterPageFails() {
        val ids = (1..103).toList()
        val client = TrackClient(ids, failSecondPage = true)
        val actual = NetEaseProvider(client).tracks(ProviderAccount("42", credential), "7") {}

        assertFalse(actual.complete)
        assertEquals(ProviderWarningCode.PAGE_UNAVAILABLE, actual.warning?.code)
        assertEquals(103, actual.total)
        assertEquals((1..100).map { it.toString() }, actual.items.map { it.id })
    }

    @Test
    fun returnsAWarningWhenTheProviderChangesTheManifest() {
        val client = TrackClient(listOf(1, 2, 3), changedManifest = listOf(1, 3, 2))
        val actual = NetEaseProvider(client).tracks(ProviderAccount("42", credential), "7") {}

        assertFalse(actual.complete)
        assertEquals(ProviderWarningCode.PLAYLIST_CHANGED, actual.warning?.code)
        assertEquals(listOf("1", "2", "3"), actual.items.map { it.id })
    }

    private inner class TrackClient(
        private val ids: List<Int>,
        private val failSecondPage: Boolean = false,
        private val changedManifest: List<Int> = ids,
    ) : NetEaseTransport {
        val songPages = mutableListOf<Int>()
        var manifestReads = 0

        override fun post(
            endpoint: NetEaseEndpoint, parameters: Map<String, Any>, credential: NetEaseCredential?,
        ): NetEaseReply = when (endpoint) {
            NetEaseEndpoint.PLAYLISTS -> reply(mapOf("code" to 200, "playlist" to listOf(playlist(7, ids.size)), "more" to false))
            NetEaseEndpoint.PLAYLIST_DETAIL -> {
                manifestReads++
                val manifest = if (manifestReads == 1) ids else changedManifest
                reply(mapOf("code" to 200, "playlist" to playlist(7, manifest.size) + ("trackIds" to manifest.map { mapOf("id" to it) })))
            }
            NetEaseEndpoint.SONG_DETAIL -> {
                val requested = json.readTree(parameters["c"] as String).iterator().asSequence()
                    .map { it.path("id").asInt() }.toList()
                songPages.add(requested.size)
                if (failSecondPage && songPages.size == 2) throw ProviderUnavailable()
                reply(mapOf("code" to 200, "songs" to requested.reversed().map { id ->
                    mapOf("id" to id, "name" to "Track $id", "ar" to listOf(mapOf("name" to "Artist")),
                        "al" to mapOf("name" to "Album"), "dt" to 1550)
                }))
            }
            else -> error("Unexpected endpoint")
        }
    }

    private fun playlist(id: Int, tracks: Int): Map<String, Any> = mapOf("id" to id, "name" to "List $id", "trackCount" to tracks)

    private fun reply(body: Map<String, Any>, cookies: List<String> = emptyList()) =
        NetEaseReply(json.readTree(json.writeValueAsString(body)), cookies)

    private class TestClock(private var now: Instant = Instant.parse("2026-01-01T00:00:00Z")) : Clock() {
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId): Clock = Clock.fixed(now, zone)
        override fun instant(): Instant = now
        fun advance(milliseconds: Long) { now = now.plusMillis(milliseconds) }
    }
}
