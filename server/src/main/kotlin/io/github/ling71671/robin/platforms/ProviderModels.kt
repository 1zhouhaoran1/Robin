package io.github.ling71671.robin.platforms

import com.fasterxml.jackson.annotation.JsonInclude
import com.fasterxml.jackson.annotation.JsonValue
import jakarta.validation.constraints.NotNull
import java.time.Instant
import java.util.UUID

internal enum class ProviderPlatform(@get:JsonValue val id: String) {
    NETEASE("netease"),
    QQ_MUSIC("qq-music"),
    KUGOU("kugou");

    companion object {
        fun parse(id: String): ProviderPlatform = entries.firstOrNull { it.id == id }
            ?: throw InvalidProviderRequest()
    }
}

internal class ProviderAccount<Context : Any>(val id: String, val context: Context)
internal data class ProviderPlaylist(val id: String, val name: String, val trackCount: Int?)
internal data class ProviderTrack(
    val id: String,
    val title: String,
    val artists: List<@NotNull String>,
    val album: String?,
    val durationMs: Long?,
)

internal enum class ProviderWarningCode(@get:JsonValue val value: String) {
    COUNT_MISMATCH("count-mismatch"),
    PAGE_UNAVAILABLE("page-unavailable"),
    TRACK_UNAVAILABLE("track-unavailable"),
    PLAYLIST_UNCONFIRMED("playlist-unconfirmed"),
    PLAYLIST_CHANGED("playlist-changed"),
}

internal data class ProviderPlaylistWarning(val code: ProviderWarningCode, val message: String)
internal data class ProviderPlaylistTracks(
    val items: List<ProviderTrack>,
    val total: Int,
    val complete: Boolean,
    val warning: ProviderPlaylistWarning? = null,
) {
    init {
        require(total >= 0 && items.size <= total)
        require(if (complete) items.size == total && warning == null else warning != null)
    }
}

internal data class ProviderQrChallenge(val content: String, val expiresAt: Instant)

@JsonInclude(JsonInclude.Include.NON_NULL)
internal data class ProviderSessionView(
    val id: UUID,
    val platform: ProviderPlatform,
    val status: String,
    val qr: ProviderQrChallenge? = null,
    val pollAfterMs: Long? = null,
    val failureCode: String? = null,
)

internal class InvalidProviderRequest : RuntimeException()
internal class ProviderNotEnabled : RuntimeException()
internal class ProviderSessionNotFound : RuntimeException()
internal class ProviderPlaylistNotFound : RuntimeException()
internal class ProviderSignInRequired : RuntimeException()
internal class ProviderUnavailable : RuntimeException()
internal class ProviderCredentialStoreError : RuntimeException()
