package io.github.ling71671.robin.platforms

import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID

internal class ProviderSessions<C : Any, Q : Any, A : Any>(
    private val provider: MusicProvider<C, Q, A>,
    private val store: ProviderCredentialStore,
    private val directory: SessionDirectory,
    private val clock: Clock,
) : PlatformSessions {
    private class Session<C : Any, Q : Any, A : Any>(
        val id: UUID = UUID.randomUUID(),
        var account: ProviderAccount<A>? = null,
        var challenge: ProviderChallenge<Q>? = null,
        var nextPollAt: Instant? = null,
        var pending: C? = null,
        var awaitingConfirmation: Boolean = false,
        var failureCode: String? = null,
        var delayMs: Long = 0,
        var polling: Boolean = false,
    )

    private val lock = Any()
    private var current: Session<C, Q, A>? = null
    private var startGeneration = 0L

    override fun start(): ProviderSessionView = withChallengeCleanup { detach ->
        val (generation, saved) = synchronized(lock) {
            ++startGeneration to credentialOperation { store.read(provider.platform) }
        }
        val credential = saved?.let {
            try {
                credentialOperation { provider.decodeCredential(it) }
            } finally {
                it.fill(0)
            }
        }
        val account = credential?.let(provider::verifyAccount)
        val next = if (account != null) {
            Session<C, Q, A>(account = account)
        } else {
            synchronized(lock) { requireCurrentStart(generation) }
            val challenge = provider.startChallenge(clock)
            val now = clock.instant()
            if (!now.isBefore(challenge.qr.expiresAt)) {
                detach(challenge.state)
                throw ProviderUnavailable()
            }
            Session<C, Q, A>(
                challenge = challenge,
                nextPollAt = nextCheck(now, challenge, challenge.pollAfterMs),
                delayMs = challenge.pollAfterMs,
            )
        }

        return synchronized(lock) {
            if (generation != startGeneration) {
                next.challenge?.let { detach(it.state) }
                throw ProviderUnavailable()
            }
            removeCurrent(detach)
            current = next
            directory.add(next.id, this)
            view(next, clock.instant())
        }
    }

    override fun poll(id: UUID): ProviderSessionView = withChallengeCleanup { detach ->
        val (session, challenge, pending) = synchronized(lock) {
            val session = currentSession(id)
            val now = clock.instant()
            val challenge = session.challenge ?: return view(session, now)
            if (expire(session, now, detach) || session.polling || now.isBefore(checkNotNull(session.nextPollAt))) {
                return view(session, now)
            }
            session.polling = true
            Triple(session, challenge, session.pending)
        }

        try {
            val result = if (pending == null) provider.pollChallenge(challenge.state)
                else ProviderAuthorization.Authorized(pending)
            val credential = synchronized(lock) {
                currentSession(id)
                val now = clock.instant()
                if (expire(session, now, detach)) return view(session, now)
                when (result) {
                    is ProviderAuthorization.Authorized -> {
                        session.awaitingConfirmation = true
                        session.pending = result.credential
                        result.credential
                    }
                    else -> {
                        when (result) {
                            ProviderAuthorization.WaitingForScan -> session.awaitingConfirmation = false
                            ProviderAuthorization.WaitingForConfirmation -> session.awaitingConfirmation = true
                            ProviderAuthorization.Expired -> endChallenge(session, detach)
                            ProviderAuthorization.Rejected -> fail(session, "authorization-rejected", detach)
                            ProviderAuthorization.Failed -> fail(session, "provider-error", detach)
                        }
                        if (session.challenge != null) reschedule(session, challenge, now, challenge.pollAfterMs)
                        return view(session, now)
                    }
                }
            }
            val account = provider.verifyAccount(credential)
            synchronized(lock) {
                currentSession(id)
                val now = clock.instant()
                if (!expire(session, now, detach)) {
                    if (account == null) {
                        fail(session, "authorization-rejected", detach)
                    } else {
                        credentialOperation {
                            val bytes = provider.encodeCredential(credential)
                            try {
                                store.save(provider.platform, bytes)
                            } finally {
                                bytes.fill(0)
                            }
                        }
                        session.account = account
                        endChallenge(session, detach)
                    }
                }
                return view(session, now)
            }
        } catch (_: ProviderUnavailable) {
            synchronized(lock) {
                currentSession(id)
                val now = clock.instant()
                if (!expire(session, now, detach)) {
                    val delay = session.delayMs + minOf(session.delayMs, challenge.maxBackoffMs - session.delayMs)
                    reschedule(session, challenge, now, delay)
                }
                return view(session, now)
            }
        } catch (_: ProviderCredentialStoreError) {
            synchronized(lock) {
                currentSession(id)
                fail(session, "credential-store-error", detach)
                return view(session, clock.instant())
            }
        } finally {
            synchronized(lock) { session.polling = false }
        }
    }

    override fun cancel(id: UUID) = withChallengeCleanup { detach ->
        synchronized(lock) {
            if (current?.id == id) removeCurrent(detach)
        }
    }

    override fun clear() = withChallengeCleanup { detach ->
        synchronized(lock) {
            startGeneration++
            removeCurrent(detach)
            credentialOperation { store.clear(provider.platform) }
        }
    }

    override fun playlists(id: UUID) = withAccount(id, provider::playlists)

    override fun tracks(id: UUID, playlistId: String) = withAccount(id) { account, verify ->
        provider.tracks(account, playlistId, verify)
    }

    private fun <T> withAccount(id: UUID, operation: (ProviderAccount<A>, () -> Unit) -> T): T {
        val account = synchronized(lock) { currentSession(id).account ?: throw ProviderSignInRequired() }
        val checkSession = { synchronized(lock) {
            if (currentSession(id).account !== account) throw ProviderSignInRequired()
        } }
        return operation(account, checkSession).also { checkSession() }
    }

    private fun currentSession(id: UUID): Session<C, Q, A> =
        current?.takeIf { it.id == id } ?: throw ProviderSessionNotFound()

    private fun requireCurrentStart(generation: Long) {
        if (generation != startGeneration) throw ProviderUnavailable()
    }

    private fun removeCurrent(detach: (Q) -> Unit) {
        current?.let {
            directory.remove(it.id, this)
            endChallenge(it, detach)
        }
        current = null
    }

    private fun expire(session: Session<C, Q, A>, now: Instant, detach: (Q) -> Unit): Boolean {
        val challenge = session.challenge ?: return true
        if (now.isBefore(challenge.qr.expiresAt)) return false
        endChallenge(session, detach)
        return true
    }

    private fun endChallenge(session: Session<C, Q, A>, detach: (Q) -> Unit) {
        session.challenge?.let { detach(it.state) }
        session.challenge = null
        session.pending = null
    }

    private fun fail(session: Session<C, Q, A>, code: String, detach: (Q) -> Unit) {
        session.failureCode = code
        endChallenge(session, detach)
    }

    private inline fun <T> withChallengeCleanup(operation: ((Q) -> Unit) -> T): T {
        var detached: Q? = null
        try {
            return operation { state -> detached = state }
        } finally {
            // The state was detached under the session lock. Transport shutdown happens outside it.
            detached?.let(provider::closeChallenge)
        }
    }

    private fun reschedule(session: Session<C, Q, A>, challenge: ProviderChallenge<Q>, now: Instant, delayMs: Long) {
        session.delayMs = delayMs
        session.nextPollAt = nextCheck(now, challenge, delayMs)
    }

    private fun nextCheck(now: Instant, challenge: ProviderChallenge<Q>, delayMs: Long): Instant =
        now.plus(minOf(Duration.ofMillis(delayMs), Duration.between(now, challenge.qr.expiresAt)))

    private fun view(session: Session<C, Q, A>, now: Instant): ProviderSessionView {
        val id = session.id
        val platform = provider.platform
        session.failureCode?.let { return ProviderSessionView(id, platform, "failed", failureCode = it) }
        if (session.account != null) return ProviderSessionView(id, platform, "authorized")
        val challenge = session.challenge ?: return ProviderSessionView(id, platform, "expired")
        val untilPoll = Duration.between(now, checkNotNull(session.nextPollAt)).toMillis()
        val remaining = Duration.between(now, challenge.qr.expiresAt).toMillis()
        val delay = if (untilPoll <= 0 && session.polling) session.delayMs else untilPoll
        return ProviderSessionView(
            id, platform,
            if (session.awaitingConfirmation) "waiting-for-confirmation" else "waiting-for-scan",
            challenge.qr,
            minOf(delay, remaining).coerceAtLeast(1),
        )
    }
}
