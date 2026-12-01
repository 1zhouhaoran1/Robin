package io.github.ling71671.robin.tracks

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import org.junit.jupiter.api.io.TempDir
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * Starts the service twice against the same SQLite file with a fresh Spring context
 * each time, so the database is closed and reopened the way it is across launches.
 */
class TrackPersistenceAcrossRestartTest {

    @Test
    fun `a track survives a service restart`(@TempDir directory: Path) {
        val library = directory.resolve("robin.db")

        val created = TestApplications.start(library).use { first ->
            LocalApiTestClient(TestApplications.port(first)).post("/tracks", """{"title":"Midnight Walk","artist":"North Harbor"}""")
        }
        assertEquals(201, created.status)

        TestApplications.start(library).use { second ->
            val page = LocalApiTestClient(TestApplications.port(second)).get("/tracks")

            assertEquals(200, page.status)
            assertEquals(1, page.json["total"].asInt())
            val track = page.json["items"][0]
            assertEquals(created.json["id"].asString(), track["id"].asString())
            assertEquals("Midnight Walk", track["title"].asString())
            assertEquals("North Harbor", track["artist"].asString())
            assertEquals(false, track["favorite"].asBoolean())
            assertEquals(created.json["createdAt"].asString(), track["createdAt"].asString())
        }
    }

    @Test
    fun `a restart against a fresh library does not see tracks from another file`(@TempDir directory: Path) {
        TestApplications.start(directory.resolve("one.db")).use { first ->
            LocalApiTestClient(TestApplications.port(first)).post("/tracks", """{"title":"Isolated","artist":"A"}""")
        }

        TestApplications.start(directory.resolve("two.db")).use { second ->
            assertEquals(0, LocalApiTestClient(TestApplications.port(second)).get("/tracks").json["total"].asInt())
        }
    }
}
