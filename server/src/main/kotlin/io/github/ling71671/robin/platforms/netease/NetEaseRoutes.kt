package io.github.ling71671.robin.platforms.netease

import jakarta.servlet.http.HttpServletResponse
import java.net.URI
import java.nio.file.Path
import java.util.UUID
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.ModelAttribute
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.JsonNode

@Configuration(proxyBeanMethods = false)
internal class NetEaseConfiguration {

    @Bean
    fun netEaseSessions(): NetEaseSessions {
        val store = if (System.getProperty("os.name").startsWith("Windows", ignoreCase = true)) {
            val directory = System.getenv("ROBIN_DATA_DIR")?.takeIf(String::isNotBlank)?.let(Path::of)
                ?: System.getenv("LOCALAPPDATA")?.takeIf(String::isNotBlank)?.let { Path.of(it, "Robin") }
                ?: Path.of(System.getProperty("user.home"), "AppData", "Local", "Robin")
            DpapiNetEaseCredentials(directory.resolve("credentials").resolve("netease.dpapi"))
        } else {
            MemoryNetEaseCredentials()
        }
        return NetEaseSessions(NetEaseProvider(NetEaseHttp()), store)
    }
}

internal class InvalidProviderRequest : RuntimeException()
internal class ProviderDisabled : RuntimeException()
internal data class NetEasePlaylistList(val items: List<NetEasePlaylist>)

@RestController
@RequestMapping("/api/v1")
internal class NetEaseRoutes(private val sessions: NetEaseSessions) {
    @ModelAttribute
    fun preventCaching(response: HttpServletResponse) {
        response.setHeader("Cache-Control", "no-store")
    }

    @PostMapping("/provider-sessions", consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun start(@RequestBody body: JsonNode): ResponseEntity<NetEaseSessionView> {
        val platform = body.path("platform")
        if (!body.isObject || body.size() != 1 || !platform.isString) throw InvalidProviderRequest()
        requireNetEase(platform.stringValue())
        val session = sessions.start()
        return ResponseEntity.created(URI.create("/api/v1/provider-sessions/" + session.id)).body(session)
    }

    @GetMapping("/provider-sessions/{sessionId}")
    fun status(@PathVariable sessionId: String): NetEaseSessionView = sessions.poll(parseId(sessionId))

    @DeleteMapping("/provider-sessions/{sessionId}")
    fun cancel(@PathVariable sessionId: String): ResponseEntity<Void> {
        sessions.cancel(parseId(sessionId))
        return ResponseEntity.noContent().build()
    }

    @DeleteMapping("/provider-credentials/{platform}")
    fun clear(@PathVariable platform: String): ResponseEntity<Void> {
        requireNetEase(platform)
        sessions.clear()
        return ResponseEntity.noContent().build()
    }

    @GetMapping("/provider-sessions/{sessionId}/playlists")
    fun playlists(@PathVariable sessionId: String): NetEasePlaylistList =
        NetEasePlaylistList(sessions.playlists(parseId(sessionId)))

    @GetMapping("/provider-sessions/{sessionId}/playlists/{playlistId}/tracks")
    fun tracks(@PathVariable sessionId: String, @PathVariable playlistId: String): NetEasePlaylistTracks {
        if (!NetEaseProvider.PROVIDER_ID.matches(playlistId)) throw InvalidProviderRequest()
        return sessions.tracks(parseId(sessionId), playlistId)
    }

    @ExceptionHandler(
        InvalidProviderRequest::class, ProviderDisabled::class, NetEaseSessionNotFound::class,
        NetEasePlaylistNotFound::class, NetEaseSignInRequired::class, NetEaseUnavailable::class,
        NetEaseCredentialStoreError::class,
    )
    fun problem(error: RuntimeException): ProblemDetail = when (error) {
        is InvalidProviderRequest -> detail(HttpStatus.BAD_REQUEST, "invalid-request", "Check the supplied fields.")
        is ProviderDisabled -> detail(HttpStatus.UNPROCESSABLE_CONTENT, "provider-disabled", "This platform is unavailable in this build.")
        is NetEaseSessionNotFound -> detail(HttpStatus.NOT_FOUND, "session-not-found", "Start a new platform session.")
        is NetEasePlaylistNotFound -> detail(HttpStatus.NOT_FOUND, "playlist-not-found", "Choose a playlist from the signed-in account.")
        is NetEaseSignInRequired -> detail(HttpStatus.CONFLICT, "sign-in-required", "Sign in to NetEase Cloud Music again.")
        is NetEaseUnavailable -> detail(HttpStatus.SERVICE_UNAVAILABLE, "provider-unavailable", "NetEase Cloud Music is temporarily unavailable.")
        else -> detail(HttpStatus.INTERNAL_SERVER_ERROR, "credential-store-error", "The local credential store is unavailable.")
    }

    private fun detail(status: HttpStatus, code: String, message: String): ProblemDetail =
        ProblemDetail.forStatusAndDetail(status, message).also { it.type = URI.create("urn:robin:problem:$code") }

    private fun requireNetEase(platform: String) {
        when (platform) {
            "netease" -> Unit
            "qq-music", "kugou" -> throw ProviderDisabled()
            else -> throw InvalidProviderRequest()
        }
    }

    private fun parseId(value: String): UUID {
        val id = try {
            UUID.fromString(value)
        } catch (_: IllegalArgumentException) {
            throw InvalidProviderRequest()
        }
        if (!id.toString().equals(value, ignoreCase = true)) throw InvalidProviderRequest()
        return id
    }
}
