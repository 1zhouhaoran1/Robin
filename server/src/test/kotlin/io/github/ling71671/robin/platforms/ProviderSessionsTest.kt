package io.github.ling71671.robin.platforms

import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit.SECONDS
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ProviderSessionsTest {
    private val clock = ProviderTestClock()
    private val store = MemoryProviderCredentials()
    private val first = FixtureProvider(ProviderPlatform.NETEASE)
    private val second = FixtureProvider(ProviderPlatform.QQ_MUSIC, lifetimeMs = 15_000, intervalMs = 500)
    private val registry = registry(first, second)

    @Test
    fun differentPlatformsUseIndependentChallengesAndSchedules() {
        val start = clock.instant()
        val netease = registry.start(first.platform)
        val qq = registry.start(second.platform)
        assertEquals("netease/fixture", netease.qr?.content)
        assertEquals("qq-music/fixture", qq.qr?.content)
        assertEquals(start.plusSeconds(3), netease.qr?.expiresAt)
        assertEquals(start.plusSeconds(15), qq.qr?.expiresAt)
        assertEquals(1000, netease.pollAfterMs)
        assertEquals(500, qq.pollAfterMs)
        clock.advance(500)
        assertEquals("waiting-for-confirmation", registry.session(qq.id).poll(qq.id).status)
        assertEquals("waiting-for-scan", registry.session(netease.id).poll(netease.id).status)
        registry.cancel(qq.id)
        assertFailsWith<ProviderSessionNotFound> { registry.session(qq.id) }
        assertEquals(first.platform, registry.session(netease.id).poll(netease.id).platform)
        assertFailsWith<ProviderNotEnabled> { registry.start(ProviderPlatform.KUGOU) }
        assertFailsWith<IllegalArgumentException> { registry(first, first) }
    }

    @Test
    fun transientErrorsBackOffOnlyUntilExpiry() {
        var calls = 0
        first.poll = { calls++; throw ProviderUnavailable() }
        val start = registry.start(first.platform)
        clock.advance(1000)
        val backedOff = registry.session(start.id).poll(start.id)
        assertEquals(2000, backedOff.pollAfterMs)
        clock.advance(1999)
        assertEquals(1, registry.session(start.id).poll(start.id).pollAfterMs)
        assertEquals(1, calls)
        clock.advance(1)
        val expired = registry.session(start.id).poll(start.id)
        assertEquals("expired", expired.status)
        assertNull(expired.qr)
        assertNull(expired.pollAfterMs)
        assertEquals(1, calls)
    }

    @Test
    fun savedCredentialsSurviveCancelAndManagerRestartAndClearIsolatedByPlatform() {
        first.poll = { ProviderAuthorization.Authorized("first") }
        second.poll = { ProviderAuthorization.Authorized("second") }
        val a = registry.start(first.platform)
        val b = registry.start(second.platform)
        clock.advance(1000)
        assertEquals("authorized", registry.session(a.id).poll(a.id).status)
        assertEquals("authorized", registry.session(b.id).poll(b.id).status)
        registry.cancel(a.id)

        val restarted = registry(first, second)
        val restored = restarted.start(first.platform)
        val other = restarted.start(second.platform)
        assertEquals("authorized", restored.status)
        assertEquals("authorized", other.status)
        restarted.clear(first.platform)
        assertFailsWith<ProviderSessionNotFound> { restarted.session(restored.id) }
        assertEquals("waiting-for-scan", restarted.start(first.platform).status)
        assertEquals("authorized", restarted.session(other.id).poll(other.id).status)
        assertEquals("second", store.read(second.platform)?.let(second::decodeCredential))
    }

    @Test
    fun cancelWhileAuthorizationIsInFlightPreventsSavingAndDoesNotBlockAnotherPlatform() {
        assertLateAuthorizationIgnored(clear = false)
    }

    @Test
    fun clearWhileAccountVerificationIsInFlightPreventsSaving() {
        assertLateAuthorizationIgnored(clear = true)
    }

    @Test
    fun clearInvalidatesAnInFlightStartThatReadAnOldCredential() {
        store.save(first.platform, first.encodeCredential("old"))
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        first.verify = { entered.countDown(); assertTrue(release.await(10, SECONDS)); ProviderAccount("account", it) }
        Executors.newVirtualThreadPerTaskExecutor().use { executor ->
            val waiting = executor.submit {
                assertFailsWith<ProviderUnavailable> { registry.start(first.platform) }
            }
            try {
                assertTrue(entered.await(5, SECONDS))
                executor.submit { registry.clear(first.platform) }.get(2, SECONDS)
            } finally {
                release.countDown()
            }
            waiting.get(5, SECONDS)
        }
        assertNull(store.read(first.platform))
        assertEquals("waiting-for-scan", registry.start(first.platform).status)
    }

    @Test
    fun detachedChallengeClosesOutsideThePlatformLock() {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val old = registry.start(first.platform)
        first.close = {
            entered.countDown()
            assertTrue(release.await(5, SECONDS))
        }
        Executors.newVirtualThreadPerTaskExecutor().use { executor ->
            val cancel = executor.submit { registry.cancel(old.id) }
            try {
                assertTrue(entered.await(3, SECONDS))
                val next = executor.submit<ProviderSessionView> { registry.start(first.platform) }.get(2, SECONDS)
                assertEquals("waiting-for-scan", next.status)
                assertFailsWith<ProviderSessionNotFound> { registry.session(old.id) }
            } finally {
                release.countDown()
            }
            cancel.get(5, SECONDS)
        }
    }

    private fun assertLateAuthorizationIgnored(clear: Boolean) {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val block = { entered.countDown(); assertTrue(release.await(10, SECONDS)) }
        first.poll = {
            if (!clear) block()
            ProviderAuthorization.Authorized("late")
        }
        first.verify = {
            if (clear) block()
            ProviderAccount("account", it)
        }
        val old = registry.start(first.platform)
        val other = registry.start(second.platform)
        clock.advance(1000)
        Executors.newVirtualThreadPerTaskExecutor().use { executor ->
            val waiting = executor.submit {
                assertFailsWith<ProviderSessionNotFound> { registry.session(old.id).poll(old.id) }
            }
            try {
                assertTrue(entered.await(5, SECONDS))
                executor.submit {
                    assertEquals("waiting-for-confirmation", registry.session(other.id).poll(other.id).status)
                    registry.cancel(other.id)
                    assertFailsWith<ProviderSessionNotFound> { registry.session(other.id) }
                    if (clear) registry.clear(first.platform) else registry.cancel(old.id)
                }.get(2, SECONDS)
            } finally {
                release.countDown()
            }
            waiting.get(5, SECONDS)
        }
        assertNull(store.read(first.platform))
        assertEquals("waiting-for-scan", registry.start(first.platform).status)
    }

    private fun registry(vararg providers: FixtureProvider) =
        ProviderRegistry(providers.map { ProviderRegistration.of(it) }, store, clock)
}

internal class ProviderTestClock : Clock() {
    private var instant = Instant.parse("2026-01-01T00:00:00Z")
    override fun getZone(): ZoneId = ZoneOffset.UTC
    override fun withZone(zone: ZoneId): Clock = fixed(instant, zone)
    override fun instant(): Instant = instant
    fun advance(milliseconds: Long) { instant = instant.plusMillis(milliseconds) }
}

internal class FixtureProvider(
    override val platform: ProviderPlatform,
    private val lifetimeMs: Long = 3000,
    private val intervalMs: Long = 1000,
) : MusicProvider<String, Int, String> {
    var poll: () -> ProviderAuthorization<String> = { ProviderAuthorization.WaitingForConfirmation }
    var verify: (String) -> ProviderAccount<String>? = { ProviderAccount("account", it) }
    var close: () -> Unit = {}
    var playlistId = "playlist"
    var warning: ProviderWarningCode? = null

    override fun decodeCredential(bytes: ByteArray) = bytes.decodeToString().removePrefix(platform.id + ":")
    override fun encodeCredential(credential: String) = (platform.id + ":" + credential).encodeToByteArray()
    override fun verifyAccount(credential: String) = verify(credential)
    override fun startChallenge(clock: Clock) = ProviderChallenge(
        ProviderQrChallenge(platform.id + "/fixture", clock.instant().plusMillis(lifetimeMs)), 42,
        pollAfterMs = intervalMs, maxBackoffMs = intervalMs * 4,
    )
    override fun pollChallenge(challenge: Int) = poll()
    override fun closeChallenge(challenge: Int) = close()
    override fun playlists(account: ProviderAccount<String>, checkSession: () -> Unit) =
        listOf(ProviderPlaylist(playlistId, "Fixture playlist", null))

    override fun tracks(account: ProviderAccount<String>, playlistId: String, checkSession: () -> Unit): ProviderPlaylistTracks {
        if (playlistId != this.playlistId) throw ProviderPlaylistNotFound()
        val track = ProviderTrack("fixture-track", "Fixture track", emptyList(), null, null)
        val code = warning ?: return ProviderPlaylistTracks(listOf(track, track), 2, true)
        return ProviderPlaylistTracks(listOf(track), 2, false, ProviderPlaylistWarning(code, "Fixture warning"))
    }
}
