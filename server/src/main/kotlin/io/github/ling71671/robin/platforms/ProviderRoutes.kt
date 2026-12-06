package io.github.ling71671.robin.platforms

import io.github.ling71671.robin.platforms.netease.NetEaseHttp
import io.github.ling71671.robin.platforms.netease.NetEaseProvider
import io.github.ling71671.robin.platforms.qqmusic.QqMusicHttp
import io.github.ling71671.robin.platforms.qqmusic.QqMusicMqtt
import io.github.ling71671.robin.platforms.qqmusic.QqMusicProvider
import jakarta.servlet.http.HttpServletResponse
import java.net.URI
import java.nio.file.Path
import java.util.UUID
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory
import org.springframework.boot.web.server.WebServerFactoryCustomizer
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
internal class ProviderConfiguration {
    @Bean
    fun netEaseRegistration(): ProviderRegistration = ProviderRegistration.of(NetEaseProvider(NetEaseHttp()))

    @Bean
    fun qqMusicRegistration(): ProviderRegistration = ProviderRegistration.of(QqMusicProvider(QqMusicHttp(), QqMusicMqtt()))

    @Bean
    fun providerRegistry(registrations: List<ProviderRegistration>): ProviderRegistry {
        val store = if (System.getProperty("os.name").startsWith("Windows", ignoreCase = true)) {
            val directory = System.getenv("ROBIN_DATA_DIR")?.takeIf(String::isNotBlank)?.let(Path::of)
                ?: System.getenv("LOCALAPPDATA")?.takeIf(String::isNotBlank)?.let { Path.of(it, "Robin") }
                ?: Path.of(System.getProperty("user.home"), "AppData", "Local", "Robin")
            DpapiProviderCredentials(directory.resolve("credentials"))
        } else {
            MemoryProviderCredentials()
        }
        return ProviderRegistry(registrations, store)
    }

    @Bean
    fun preserveEncodedProviderPathSegments() = WebServerFactoryCustomizer<TomcatServletWebServerFactory> { factory ->
        // Spring decodes individual segments for both request matching and the local API token filter.
        factory.addConnectorCustomizers({ connector ->
            connector.encodedSolidusHandling = "passthrough"
            connector.encodedReverseSolidusHandling = "passthrough"
        })
    }
}

internal data class ProviderPlaylistList(val items: List<ProviderPlaylist>)
internal class ProviderStartUnavailable : RuntimeException()

@RestController
@RequestMapping("/api/v1")
internal class ProviderRoutes(private val registry: ProviderRegistry) {
    @ModelAttribute
    fun preventCaching(response: HttpServletResponse) {
        response.setHeader("Cache-Control", "no-store")
    }

    @PostMapping("/provider-sessions", consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun start(@RequestBody body: JsonNode): ResponseEntity<ProviderSessionView> {
        val platform = body.path("platform")
        if (!body.isObject || body.size() != 1 || !platform.isString) throw InvalidProviderRequest()
        val session = try {
            registry.start(ProviderPlatform.parse(platform.stringValue()))
        } catch (_: ProviderUnavailable) {
            throw ProviderStartUnavailable()
        }
        return ResponseEntity.created(URI.create("/api/v1/provider-sessions/" + session.id)).body(session)
    }

    @GetMapping("/provider-sessions/{id}")
    fun status(@PathVariable id: String): ProviderSessionView = parseId(id).let { registry.session(it).poll(it) }

    @DeleteMapping("/provider-sessions/{id}")
    fun cancel(@PathVariable id: String): ResponseEntity<Void> {
        registry.cancel(parseId(id))
        return ResponseEntity.noContent().build()
    }

    @DeleteMapping("/provider-credentials/{platform}")
    fun clear(@PathVariable platform: String): ResponseEntity<Void> {
        registry.clear(ProviderPlatform.parse(platform))
        return ResponseEntity.noContent().build()
    }

    @GetMapping("/provider-sessions/{id}/playlists")
    fun playlists(@PathVariable id: String): ProviderPlaylistList =
        ProviderPlaylistList(parseId(id).let { registry.session(it).playlists(it) })

    @GetMapping("/provider-sessions/{id}/playlists/{playlistId}/tracks")
    fun tracks(@PathVariable id: String, @PathVariable playlistId: String): ProviderPlaylistTracks {
        val sessionId = parseId(id)
        return registry.session(sessionId).tracks(sessionId, playlistId)
    }

    @ExceptionHandler(
        InvalidProviderRequest::class, ProviderNotEnabled::class, ProviderSessionNotFound::class,
        ProviderPlaylistNotFound::class, ProviderSignInRequired::class, ProviderUnavailable::class,
        ProviderStartUnavailable::class, ProviderCredentialStoreError::class,
    )
    fun problem(error: RuntimeException): ProblemDetail = when (error) {
        is InvalidProviderRequest -> detail(HttpStatus.BAD_REQUEST, "invalid-request", "Check the supplied fields.")
        is ProviderNotEnabled -> detail(HttpStatus.UNPROCESSABLE_CONTENT, "provider-not-enabled", "Choose a platform enabled in this build.")
        is ProviderSessionNotFound -> detail(HttpStatus.NOT_FOUND, "provider-session-not-found", "Start a new platform sign-in session.")
        is ProviderPlaylistNotFound -> detail(HttpStatus.NOT_FOUND, "playlist-not-found", "The selected playlist was not found in the signed-in account.")
        is ProviderSignInRequired -> detail(HttpStatus.CONFLICT, "provider-sign-in-required", "Sign in to the music platform again.")
        is ProviderUnavailable -> detail(HttpStatus.SERVICE_UNAVAILABLE, "playlist-source-unavailable", "The platform could not return the requested playlist data.")
        is ProviderStartUnavailable -> detail(HttpStatus.SERVICE_UNAVAILABLE, "provider-unavailable", "The platform could not start sign-in.")
        else -> detail(HttpStatus.INTERNAL_SERVER_ERROR, "internal-error", "The local credential store is unavailable.")
    }

    private fun detail(status: HttpStatus, code: String, message: String): ProblemDetail =
        ProblemDetail.forStatusAndDetail(status, message).also { it.type = URI.create("urn:robin:problem:$code") }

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
