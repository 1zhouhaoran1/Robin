package io.github.ling71671.robin.platforms.qqmusic

import io.github.ling71671.robin.RobinApplication
import io.github.ling71671.robin.platforms.DpapiProviderCredentials
import io.github.ling71671.robin.platforms.MemoryProviderCredentials
import io.github.ling71671.robin.platforms.ProviderPlatform
import io.github.ling71671.robin.platforms.ProviderRegistration
import io.github.ling71671.robin.platforms.ProviderRegistry
import io.github.ling71671.robin.platforms.ProviderTestClock
import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.jupiter.api.io.TempDir
import org.junit.jupiter.api.condition.EnabledOnOs
import org.junit.jupiter.api.condition.OS
import org.springframework.boot.SpringApplication
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Primary

class QqMusicRoutesTest {
    @TempDir
    lateinit var directory: Path

    @Test
    fun apiAuthenticatesSignsInAndReadsOpaquePlaylistsAndPartialTracks() {
        SpringApplication(RobinApplication::class.java, Config::class.java).run(
            "--spring.main.banner-mode=off", "--server.port=0", "--robin.local-api.token=test-token",
            "--robin.library-path=${directory.resolve("qq-api.db")}", "--logging.level.root=WARN",
        ).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            val mqtt = app.getBean(QqMockMqtt::class.java)
            val clock = app.getBean(ProviderTestClock::class.java)
            val body = """{"platform":"qq-music"}"""
            assertEquals(401, api.post("/provider-sessions", body, auth = null).status)
            val started = api.post("/provider-sessions", body)
            assertEquals(201, started.status)
            assertEquals("no-store", started.header("Cache-Control"))
            assertEquals(QQ_TEST_QR, started.json.path("qr").path("content").asString())
            val route = requireNotNull(started.header("Location")).removePrefix("/api/v1")
            val subscription = mqtt.subscriptions.single()
            subscription.emit("scanned")
            clock.advance(1_500)
            assertEquals("waiting-for-confirmation", api.get(route).json.path("status").asString())
            subscription.cookies()
            clock.advance(1_500)
            assertEquals("authorized", api.get(route).json.path("status").asString())
            val list = api.get("$route/playlists")
            assertEquals("no-store", list.header("Cache-Control"))
            val id = list.json.path("items").path(0).path("id").asString()
            assertEquals("18446744073709551614-200", id)
            val tracksPath = "$route/playlists/$id/tracks"
            assertEquals(401, api.get(tracksPath, auth = null).status)
            val tracks = api.get(tracksPath)
            assertEquals(200, tracks.status)
            assertEquals("no-store", tracks.header("Cache-Control"))
            assertFalse(tracks.json.path("complete").asBoolean())
            assertEquals("page-unavailable", tracks.json.path("warning").path("code").asString())
            assertEquals(1, tracks.json.path("total").asInt())
            assertEquals(204, api.delete("/provider-credentials/qq-music").status)
            assertEquals(404, api.get(route).status)
        }
    }

    @Test
    @EnabledOnOs(OS.WINDOWS)
    fun windowsStorePersistsQqCredentialAndClearIsPlatformScoped() {
        val registryClock = ProviderTestClock()
        val provider = QqMusicProvider({ operation, _, _ ->
            assertEquals(QqOperation.ACCOUNT, operation)
            qqJson(mapOf("musicid" to 42))
        }, QqMockMqtt(), registryClock)
        val platform = ProviderPlatform.QQ_MUSIC
        val first = DpapiProviderCredentials(directory)
        first.save(platform, provider.encodeCredential(qqFixtureCredential))
        first.save(ProviderPlatform.NETEASE, byteArrayOf(1))
        val reopened = DpapiProviderCredentials(directory)
        val registry = ProviderRegistry(listOf(ProviderRegistration.of(provider)), reopened, registryClock)
        assertEquals("authorized", registry.start(platform).status)
        registry.clear(platform)
        assertTrue(reopened.read(platform) == null)
        assertEquals(1, reopened.read(ProviderPlatform.NETEASE)?.single()?.toInt())
    }

    @TestConfiguration(proxyBeanMethods = false)
    internal class Config {
        @Bean
        fun mockMqtt() = QqMockMqtt()

        @Bean
        fun providerClock() = ProviderTestClock()

        @Bean
        @Primary
        fun qqTestRegistry(mqtt: QqMockMqtt, clock: ProviderTestClock): ProviderRegistry {
            val http = QqMusicTransport { operation, _, _ ->
                when (operation) {
                    QqOperation.QR -> qqQrResponse()
                    QqOperation.LOGIN -> qqMapper.readTree(qqFixtureCredential.encode())
                    QqOperation.ACCOUNT -> qqJson(mapOf("musicid" to 42))
                    QqOperation.CREATED -> qqMapper.readTree("""
                        {"total":1,"bFinish":true,"v_playlist":[
                            {"tid":"18446744073709551614","dirId":200,"dirName":"Fixture playlist","songNum":1}
                        ]}
                    """.trimIndent())
                    QqOperation.COLLECTED -> qqMapper.readTree("""
                        {"hide":false,"number":0,"total":0,"hasmore":0,"v_list":[],"v_delTids":[],"v_failTids":[]}
                    """.trimIndent())
                    QqOperation.TRACKS -> qqMapper.readTree("""
                        {"dirinfo":{"id":"18446744073709551614","dirid":200},"total_song_num":1,
                         "songlist_size":1,"songlist":[{"id":7,"type":1,"title":"Fixture song"}]}
                    """.trimIndent())
                }
            }
            return ProviderRegistry(listOf(ProviderRegistration.of(QqMusicProvider(http, mqtt, clock))),
                MemoryProviderCredentials(), clock)
        }
    }
}
