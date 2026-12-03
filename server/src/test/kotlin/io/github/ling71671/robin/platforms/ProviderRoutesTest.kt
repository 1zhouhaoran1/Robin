package io.github.ling71671.robin.platforms

import io.github.ling71671.robin.RobinApplication
import io.github.ling71671.robin.platforms.netease.NetEaseEndpoint
import io.github.ling71671.robin.platforms.netease.NetEaseProvider
import io.github.ling71671.robin.platforms.netease.NetEaseReply
import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import io.github.ling71671.robin.support.TestResponse
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.junit.jupiter.api.io.TempDir
import org.springframework.boot.SpringApplication
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Primary
import tools.jackson.databind.json.JsonMapper

class ProviderRoutesTest {
    @TempDir
    lateinit var temporary: Path

    @Test
    fun productionRoutesAuthenticateAndRegisterAllThreePlatforms() {
        TestApplications.start(temporary.resolve("library.db")).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            for (route in listOf("/provider-sessions", "/provider-sessions;version=1")) {
                val denied = api.post(route, """{"platform":"kugou"}""", auth = null)
                assertEquals(401, denied.status)
                assertEquals("urn:robin:problem:unauthorized", denied.json.path("type").stringValue())
            }
            assertEquals(ProviderPlatform.NETEASE, app.getBean("netEaseRegistration", ProviderRegistration::class.java).platform)
            assertEquals(ProviderPlatform.QQ_MUSIC, app.getBean("qqMusicRegistration", ProviderRegistration::class.java).platform)
            assertEquals(ProviderPlatform.KUGOU, app.getBean("kugouRegistration", ProviderRegistration::class.java).platform)
            assertProblem(api.post("/provider-sessions", """{"platform":"unknown"}"""), 400, "invalid-request")
            assertProblem(api.delete("/provider-credentials/unknown"), 400, "invalid-request")
            assertProblem(api.get("/provider-sessions/not-a-uuid"), 400, "invalid-request")
            assertProblem(api.get("/provider-sessions/00000000-0000-4000-8000-000000000001"), 404, "provider-session-not-found")
        }
    }

    @Test
    fun realMvcRoutesPreserveOpaqueIdsAndNetEaseIdsAndSerializeContractWarnings() {
        SpringApplication(RobinApplication::class.java, FixtureConfiguration::class.java).run(
            "--spring.main.banner-mode=off", "--server.port=0", "--robin.local-api.token=test-token",
            "--robin.library-path=${temporary.resolve("integration.db")}", "--logging.level.root=WARN",
        ).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            val fixture = app.getBean(FixtureProvider::class.java)
            val opaqueId = "remote:mix/收藏?part#frag%2F;\\"
            fixture.playlistId = opaqueId
            val encodedId = "remote%3Amix%2F%E6%94%B6%E8%97%8F%3Fpart%23frag%252F%3B%5C"

            val other = start(api, "qq-music")
            val netease = start(api, "netease")
            val playlist = api.get("$other/playlists").json.path("items").path(0)
            assertEquals(opaqueId, playlist.path("id").stringValue())
            assertTrue(playlist.path("trackCount").isNull)
            val path = "$other/playlists/$encodedId/tracks"
            assertEquals(401, api.get(path, auth = null).status)
            val complete = api.get(path)
            assertEquals(200, complete.status)
            assertEquals("no-store", complete.header("Cache-Control"))
            assertTrue(complete.json.path("warning").isNull)
            assertTrue(complete.json.path("items").path(0).path("durationMs").isNull)
            assertEquals(listOf("fixture-track", "fixture-track"), complete.json.path("items").iterator().asSequence().map { it.path("id").asString() }.toList())
            val contractCodes = listOf("count-mismatch", "page-unavailable", "track-unavailable", "playlist-unconfirmed", "playlist-changed")
            assertEquals(contractCodes, ProviderWarningCode.entries.map { it.value })
            for ((code, wireValue) in ProviderWarningCode.entries.zip(contractCodes)) {
                fixture.warning = code
                val partial = api.get(path)
                assertEquals(200, partial.status)
                assertEquals(wireValue, partial.json.path("warning").path("code").stringValue())
                assertEquals(false, partial.json.path("complete").asBoolean())
            }
            fixture.warning = null
            for ((id, segment) in listOf("." to "%2E;", ".." to "%2E%2E;")) {
                fixture.playlistId = id
                assertEquals(200, api.get("$other/playlists/$segment/tracks").status)
            }
            assertEquals(200, api.get("$netease/playlists/7/tracks").status)
            assertProblem(api.get("$netease/playlists/not-a-number/tracks"), 400, "invalid-request")
            assertEquals(204, api.delete("/provider-credentials/kugou").status)
            assertEquals(204, api.delete(other).status)
            assertEquals(204, api.delete(other).status)
            assertProblem(api.get(other), 404, "provider-session-not-found")
            assertEquals("authorized", api.get(netease).json.path("status").stringValue())
        }
    }

    private fun start(api: LocalApiTestClient, platform: String): String {
        val response = api.post("/provider-sessions", """{"platform":"$platform"}""")
        assertEquals(201, response.status)
        assertEquals("no-store", response.header("Cache-Control"))
        assertEquals(platform, response.json.path("platform").stringValue())
        assertEquals("authorized", response.json.path("status").stringValue())
        return requireNotNull(response.header("Location")).removePrefix("/api/v1")
    }

    private fun assertProblem(response: TestResponse, status: Int, type: String) {
        assertEquals(status, response.status)
        assertTrue(response.header("Content-Type")!!.startsWith("application/problem+json"))
        assertEquals("no-store", response.header("Cache-Control"))
        assertEquals("urn:robin:problem:$type", response.json.path("type").stringValue())
    }

    @TestConfiguration(proxyBeanMethods = false)
    internal class FixtureConfiguration {
        @Bean
        fun fixtureProvider() = FixtureProvider(ProviderPlatform.QQ_MUSIC)

        @Bean
        @Primary
        fun fixtureRegistry(fixture: FixtureProvider): ProviderRegistry {
            val json = JsonMapper()
            val netease = NetEaseProvider { endpoint, _, _ ->
                val body = when (endpoint) {
                    NetEaseEndpoint.ACCOUNT -> """{"code":200,"account":{"id":42},"profile":{"userId":42}}"""
                    NetEaseEndpoint.PLAYLISTS -> """{"code":200,"more":false,"playlist":[{"id":7,"name":"Test list","trackCount":0}]}"""
                    NetEaseEndpoint.PLAYLIST_DETAIL -> """{"code":200,"playlist":{"id":7,"trackCount":0,"trackIds":[]}}"""
                    else -> error("Unexpected operation")
                }
                NetEaseReply(json.readTree(body))
            }
            val store = MemoryProviderCredentials()
            store.save(netease.platform, "MUSIC_U=fixture".encodeToByteArray())
            store.save(fixture.platform, fixture.encodeCredential("fixture"))
            return ProviderRegistry(listOf(ProviderRegistration.of(netease), ProviderRegistration.of(fixture)), store)
        }
    }
}
