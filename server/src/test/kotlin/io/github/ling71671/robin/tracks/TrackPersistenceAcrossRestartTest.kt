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
    fun `edits, favorite state and deletion survive a service restart`(@TempDir directory: Path) {
        val library = directory.resolve("robin.db")
        lateinit var keptId: String
        lateinit var createdAt: String

        TestApplications.start(library).use { first ->
            val api = LocalApiTestClient(TestApplications.port(first))
            val kept = api.post("/tracks", """{"title":"Midnight Walk","artist":"North Harbor"}""")
            keptId = kept.json["id"].asString()
            createdAt = kept.json["createdAt"].asString()
            val removed = api.post("/tracks", """{"title":"Removed","artist":"A"}""")
            assertEquals(200, api.put("/tracks/$keptId", """{"title":"Midnight Walk (Remaster)","artist":"North Harbor"}""").status)
            assertEquals(200, api.put("/tracks/$keptId/favorite", """{"favorite":true}""").status)
            assertEquals(204, api.delete("/tracks/${removed.json["id"].asString()}").status)
        }

        TestApplications.start(library).use { second ->
            val api = LocalApiTestClient(TestApplications.port(second))
            val page = api.get("/tracks")

            assertEquals(1, page.json["total"].asInt())
            val track = page.json["items"][0]
            assertEquals(keptId, track["id"].asString())
            assertEquals("Midnight Walk (Remaster)", track["title"].asString())
            assertEquals(true, track["favorite"].asBoolean())
            assertEquals(createdAt, track["createdAt"].asString())
            assertEquals(1, api.get("/tracks?q=remaster").json["total"].asInt(), "the edit is searchable after restart")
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
