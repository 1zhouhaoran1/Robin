package io.github.ling71671.robin.platforms.netease

import com.fasterxml.jackson.annotation.JsonInclude
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID

internal class NetEaseSessionNotFound : RuntimeException()
internal class NetEaseCredentialStoreError : RuntimeException()

internal data class NetEaseQr(val content: String, val expiresAt: Instant)
@JsonInclude(JsonInclude.Include.NON_NULL)
internal data class NetEaseSessionView(
    val id: UUID,
    val platform: String = "netease",
    val status: String,
    val qr: NetEaseQr? = null,
    val pollAfterMs: Long? = null,
    val failureCode: String? = null,
)

internal class NetEaseSessions(
    private val provider: NetEaseProvider,
    private val store: NetEaseCredentialStore,
    private val clock: Clock = Clock.systemUTC(),
) {
    private class Session(
        val id: UUID = UUID.randomUUID(),
        var account: NetEaseAccount? = null,
        var key: String? = null,
        var expiresAt: Instant? = null,
        var nextPollAt: Instant? = null,
        var pending: NetEaseCredential? = null,
        var waitingForConfirmation: Boolean = false,
        var failureCode: String? = null,
        var retryDelayMs: Long = POLL_MS,
    )

    private var current: Session? = null

    @Synchronized
    fun start(): NetEaseSessionView {
        val saved = persisted { store.read() }
        val account = saved?.let(provider::account)
        val next = if (account != null) {
            Session(account = account)
        } else {
            val key = provider.qrKey()
            val createdAt = clock.instant()
            Session(key = key, expiresAt = createdAt.plus(QR_LIFETIME), nextPollAt = createdAt.plusMillis(POLL_MS))
        }
        current = next
        return view(next)
    }

    @Synchronized
    fun poll(id: UUID): NetEaseSessionView {
        val session = session(id)
        val key = session.key ?: return view(session)
        val now = clock.instant()
        val expiresAt = checkNotNull(session.expiresAt)
        if (!now.isBefore(expiresAt)) {
            endChallenge(session)
            return view(session)
        }
        if (now.isBefore(checkNotNull(session.nextPollAt))) return view(session)

        try {
            if (session.pending == null) {
                val result = provider.poll(key)
                when (result.status) {
                    NetEaseQrStatus.SCAN -> session.waitingForConfirmation = false
                    NetEaseQrStatus.CONFIRM -> session.waitingForConfirmation = true
                    NetEaseQrStatus.AUTHORIZED -> {
                        session.waitingForConfirmation = true
                        session.pending = checkNotNull(result.credential)
                    }
                    NetEaseQrStatus.EXPIRED -> endChallenge(session)
                    NetEaseQrStatus.REJECTED -> fail(session, "authorization-rejected")
                }
            }
            session.pending?.let { credential ->
                val account = provider.account(credential)
                when {
                    !clock.instant().isBefore(expiresAt) -> endChallenge(session)
                    account == null -> fail(session, "authorization-rejected")
                    else -> {
                        persisted { store.save(credential) }
                        session.account = account
                        endChallenge(session)
                    }
                }
            }
            session.retryDelayMs = POLL_MS
        } catch (_: NetEaseUnavailable) {
            session.retryDelayMs = (session.retryDelayMs * 2).coerceAtMost(MAX_POLL_MS)
        } catch (_: NetEaseCredentialStoreError) {
            fail(session, "credential-store-error")
        }
        val polledAt = clock.instant()
        if (session.key != null && !polledAt.isBefore(expiresAt)) endChallenge(session)
        session.nextPollAt = polledAt.plusMillis(session.retryDelayMs)
        return view(session)
    }

    @Synchronized
    fun cancel(id: UUID) {
        if (current?.id == id) current = null
    }

    @Synchronized
    fun clear() {
        persisted { store.clear() }
        current = null
    }

    fun playlists(id: UUID): List<NetEasePlaylist> {
        val account = signedIn(id)
        return provider.playlists(account) { checkActive(id, account) }
    }

    fun tracks(id: UUID, playlistId: String): NetEasePlaylistTracks {
        val account = signedIn(id)
        return provider.tracks(account, playlistId) { checkActive(id, account) }
    }

    @Synchronized
    private fun signedIn(id: UUID): NetEaseAccount = session(id).account ?: throw NetEaseSignInRequired()

    @Synchronized
    private fun checkActive(id: UUID, account: NetEaseAccount) {
        if (signedIn(id) !== account) throw NetEaseSignInRequired()
    }

    private fun session(id: UUID): Session = current?.takeIf { it.id == id } ?: throw NetEaseSessionNotFound()

    private fun endChallenge(session: Session) {
        session.key = null
        session.pending = null
    }

    private fun fail(session: Session, code: String) {
        session.failureCode = code
        endChallenge(session)
    }

    private fun view(session: Session): NetEaseSessionView {
        session.failureCode?.let { return NetEaseSessionView(session.id, status = "failed", failureCode = it) }
        if (session.account != null) return NetEaseSessionView(session.id, status = "authorized")
        val key = session.key ?: return NetEaseSessionView(session.id, status = "expired")
        val expiresAt = checkNotNull(session.expiresAt)
        val remaining = Duration.between(clock.instant(), checkNotNull(session.nextPollAt)).toMillis()
        return NetEaseSessionView(
            session.id,
            status = if (session.waitingForConfirmation) "waiting-for-confirmation" else "waiting-for-scan",
            qr = NetEaseQr("https://music.163.com/login?codekey=" + formValue(key), expiresAt),
            pollAfterMs = remaining.coerceIn(250, MAX_POLL_MS),
        )
    }

    private inline fun <T> persisted(operation: () -> T): T = try {
        operation()
    } catch (_: RuntimeException) {
        throw NetEaseCredentialStoreError()
    } catch (_: java.io.IOException) {
        throw NetEaseCredentialStoreError()
    }

    private companion object {
        val QR_LIFETIME: Duration = Duration.ofMinutes(3)
        const val POLL_MS = 2500L
        const val MAX_POLL_MS = 10000L
    }
}
