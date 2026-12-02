package io.github.ling71671.robin.history

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import java.time.Instant
import java.util.UUID
import org.junit.jupiter.api.io.TempDir
import org.springframework.jdbc.core.JdbcTemplate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ListeningHistoryApiTests {

    @Test
    fun `an existing library can record and page repeated listens in timestamp and ID order`(@TempDir directory: Path) {
        val library = directory.resolve("robin.db")
        val track = TestApplications.start(library, flywayTarget = "2").use { application ->
            val api = LocalApiTestClient(TestApplications.port(application))
            val response = api.post("/tracks", """{"title":"Midnight Walk","artist":"North Harbor"}""")
            assertEquals(201, response.status)
            response.json
        }
        val body = """{"trackId":"${track["id"].asString()}"}"""

        TestApplications.start(library).use { application ->
            val api = LocalApiTestClient(TestApplications.port(application))
            val empty = api.get("/listening-events")
            assertEquals(200, empty.status)
            assertEquals(0, empty.json["items"].size())
            assertEquals(50, empty.json["limit"].asInt())
            assertEquals(0, empty.json["offset"].asInt())
            assertEquals(0, empty.json["total"].asInt())

            val beforeRecording = Instant.ofEpochMilli(Instant.now().toEpochMilli())
            val ids = List(3) {
                val response = api.post("/listening-events", body)
                assertEquals(201, response.status, response.body)
                val event = response.json
                assertEquals(track["id"], event["trackId"])
                assertEquals(track["title"], event["title"])
                assertEquals(track["artist"], event["artist"])
                val recordedAt = Instant.parse(event["recordedAt"].asString())
                assertTrue(recordedAt >= beforeRecording && recordedAt <= Instant.now())
                event["id"].asLong()
            }
            assertEquals(3, ids.toSet().size)

            val jdbc = application.getBean(JdbcTemplate::class.java)
            jdbc.update("UPDATE listening_events SET recorded_at = 2000")
            jdbc.update("UPDATE listening_events SET recorded_at = 1000 WHERE id = ?", ids.last())
            val newest = api.get("/listening-events?limit=2")
            val older = api.get("/listening-events?limit=2&offset=2")
            assertEquals(200, newest.status)
            assertEquals(200, older.status)
            assertEquals(3, newest.json["total"].asInt())
            assertEquals(3, older.json["total"].asInt())
            assertEquals(2, older.json["offset"].asInt())
            assertEquals(2, newest.json["items"].size())
            assertEquals(1, older.json["items"].size())
            assertEquals(ids[1], newest.json["items"][0]["id"].asLong())
            assertEquals(ids[0], newest.json["items"][1]["id"].asLong())
            assertEquals(ids[2], older.json["items"][0]["id"].asLong())
        }
    }

    @Test
    fun `invalid requests and missing tracks do not add listens`(@TempDir directory: Path) {
        TestApplications.start(directory.resolve("robin.db")).use { application ->
            val api = LocalApiTestClient(TestApplications.port(application))
            val missingTrack = """{"trackId":"${UUID.randomUUID()}"}"""

            assertEquals(401, api.get("/listening-events", auth = null).status)
            assertEquals(401, api.post("/listening-events", missingTrack, auth = null).status)
            assertEquals(415, api.post("/listening-events", missingTrack, contentType = "text/plain").status)
            val missing = api.post("/listening-events", missingTrack)
            assertEquals(404, missing.status)
            assertEquals("No track exists with this ID.", missing.json["detail"].asString())

            for (body in listOf("{}", """{"trackId":"1-2-3-4-5"}""", """{"trackId":37}""")) {
                val response = api.post("/listening-events", body)
                assertEquals(400, response.status)
                assertEquals("trackId", response.json["errors"][0]["field"].asString())
            }
            for (query in listOf("limit=0", "limit=101", "limit=0x10", "offset=-1")) {
                assertEquals(400, api.get("/listening-events?$query").status, query)
            }
            assertEquals(0, api.get("/listening-events").json["total"].asInt())
        }
    }
}
