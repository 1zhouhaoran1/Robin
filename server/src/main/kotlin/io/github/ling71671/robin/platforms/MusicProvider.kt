package io.github.ling71671.robin.platforms

import java.time.Clock

/** Each provider owns its credential codec, challenge state and signed-in context. */
internal interface MusicProvider<Credential : Any, Challenge : Any, Context : Any> {
    val platform: ProviderPlatform
    fun decodeCredential(bytes: ByteArray): Credential?
    fun encodeCredential(credential: Credential): ByteArray
    fun verifyAccount(credential: Credential): ProviderAccount<Context>?
    fun startChallenge(clock: Clock): ProviderChallenge<Challenge>
    fun pollChallenge(challenge: Challenge): ProviderAuthorization<Credential>
    fun closeChallenge(challenge: Challenge) {}
    fun playlists(account: ProviderAccount<Context>, checkSession: () -> Unit): List<ProviderPlaylist>
    fun tracks(account: ProviderAccount<Context>, playlistId: String, checkSession: () -> Unit): ProviderPlaylistTracks
}

internal class ProviderChallenge<State : Any>(
    val qr: ProviderQrChallenge,
    val state: State,
    val pollAfterMs: Long,
    val maxBackoffMs: Long = pollAfterMs,
) {
    init {
        require(pollAfterMs > 0 && maxBackoffMs >= pollAfterMs)
    }
}

internal sealed interface ProviderAuthorization<out Credential : Any> {
    data object WaitingForScan : ProviderAuthorization<Nothing>
    data object WaitingForConfirmation : ProviderAuthorization<Nothing>
    class Authorized<Credential : Any>(val credential: Credential) : ProviderAuthorization<Credential>
    data object Expired : ProviderAuthorization<Nothing>
    data object Rejected : ProviderAuthorization<Nothing>
    data object Failed : ProviderAuthorization<Nothing>
}
