package io.github.ling71671.robin.platforms.netease

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertEquals
import org.junit.jupiter.api.io.TempDir

class NetEaseRoutesTest {
    @TempDir
    lateinit var temporary: Path

    @Test
    fun providerActionsUseTheSharedLaunchToken() {
        TestApplications.start(temporary.resolve("library.db")).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            val body = """{"platform":"kugou"}"""
            for (route in listOf("/provider-sessions", "/provider-sessions;version=1")) {
                val denied = api.post(route, body, auth = null)
                assertEquals(401, denied.status)
                assertEquals("urn:robin:problem:unauthorized", denied.json.path("type").stringValue())
            }
            val disabled = api.post("/provider-sessions", body)
            assertEquals(422, disabled.status)
            assertEquals("no-store", disabled.header("Cache-Control"))
            assertEquals("urn:robin:problem:provider-disabled", disabled.json.path("type").stringValue())
        }
    }
}
