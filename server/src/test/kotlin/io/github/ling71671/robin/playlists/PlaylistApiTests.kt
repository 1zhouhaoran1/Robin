package io.github.ling71671.robin.playlists

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import io.github.ling71671.robin.support.TestResponse
import java.nio.file.Path
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.jdbc.core.JdbcTemplate
import tools.jackson.databind.JsonNode

class PlaylistApiTests {

    @Test
    fun `a version one library upgrades and playlist order with duplicates survives restart`(@TempDir directory: Path) {
        val library = directory.resolve("robin.db")
        val olderTrack = TestApplications.start(library, flywayTarget = "1").use { app ->
            LocalApiTestClient(TestApplications.port(app)).createTrack("Midnight Walk")
        }
        val (playlist, expectedEntries) = TestApplications.start(library).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            val otherTrack = api.createTrack("River Bend")
            val created = api.post("/playlists", """{"name":"  Evening Walk  "}""").bodyAt(201)
            assertEquals("Evening Walk", created["name"].asString())
            val playlistId = created.id()
            val renamed = api.patch("/playlists/$playlistId", """{"name":"Night Walk"}""").bodyAt(200)
            assertEquals(playlistId, renamed.id())
            assertEquals(emptyList(), api.entries(playlistId))

            val first = api.append(playlistId, olderTrack.id())
            val middle = api.append(playlistId, otherTrack.id())
            val removed = api.append(playlistId, olderTrack.id())
            val last = api.append(playlistId, olderTrack.id())
            assertEquals(4, setOf(first.id(), middle.id(), removed.id(), last.id()).size)
            assertEquals(olderTrack, first["track"])
            assertEquals(listOf(first, middle, removed, last), api.entries(playlistId))
            assertEquals(204, api.delete("/playlists/$playlistId/items/${removed.id()}").status)
            renamed to listOf(first, middle, last)
        }

        TestApplications.start(library).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            assertEquals(listOf(playlist), api.get("/playlists").bodyAt(200)["items"].toList())
            assertEquals("Night Walk", playlist["name"].asString())
            assertEquals(expectedEntries, api.entries(playlist.id()))
            val newEntry = api.append(playlist.id(), olderTrack.id())
            assertEquals(expectedEntries + listOf(newEntry), api.entries(playlist.id()))
        }
    }

    @Test
    fun `playlist deletion removes its entries and keeps the tracks`(@TempDir directory: Path) {
        TestApplications.start(directory.resolve("robin.db")).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            val jdbc = app.getBean(JdbcTemplate::class.java)
            val first = api.post("/playlists", """{"name":"Evening Walk"}""").bodyAt(201).id()
            val second = api.post("/playlists", """{"name":"Evening Walk"}""").bodyAt(201).id()
            val track = api.createTrack("Midnight Walk").id()
            val otherTrack = api.createTrack("River Bend").id()
            val firstEntry = api.append(first, track)
            api.append(second, track)
            api.append(second, otherTrack)

            assertEquals(404, api.delete("/playlists/$second/items/${firstEntry.id()}").status)
            assertEquals(listOf(firstEntry), api.entries(first))
            assertEquals(204, api.delete("/playlists/$first").status)
            assertEquals(404, api.get("/playlists/$first/items").status)
            assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM playlist_items", Int::class.java))
            assertEquals(2, api.get("/tracks").bodyAt(200)["total"].asInt())

            assertEquals(listOf(track, otherTrack), api.entries(second).map { it["track"].id() })
        }
    }

    @Test
    fun `deleting a track removes all its playlist occurrences across restarts`(@TempDir directory: Path) {
        val library = directory.resolve("robin.db")
        val (first, second, expectedEntries) = TestApplications.start(library).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            val jdbc = app.getBean(JdbcTemplate::class.java)
            val firstId = api.post("/playlists", """{"name":"First"}""").bodyAt(201).id()
            val secondId = api.post("/playlists", """{"name":"Second"}""").bodyAt(201).id()
            val removedTrack = api.createTrack("Midnight Walk").id()
            val survivor = api.createTrack("River Bend").id()

            api.append(firstId, removedTrack)
            val firstSurvivor = api.append(firstId, survivor)
            api.append(firstId, removedTrack)
            val secondSurvivor = api.append(firstId, survivor)
            api.append(secondId, removedTrack)
            api.append(secondId, removedTrack)

            assertEquals(204, api.delete("/tracks/$removedTrack").status)
            assertEquals(404, api.get("/tracks/$removedTrack").status)
            assertEquals(0, jdbc.queryForObject(
                "SELECT COUNT(*) FROM playlist_items WHERE track_id = ?", Int::class.java, removedTrack,
            ))
            assertEquals(listOf(firstSurvivor, secondSurvivor), api.entries(firstId))
            assertTrue(api.entries(secondId).isEmpty())
            val appended = api.append(firstId, survivor)
            Triple(firstId, secondId, listOf(firstSurvivor, secondSurvivor, appended))
        }

        TestApplications.start(library).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            assertEquals(expectedEntries, api.entries(first))
            assertTrue(api.entries(second).isEmpty())
        }
    }

    @Test
    fun `invalid fields and missing resources return documented problems`(@TempDir directory: Path) {
        TestApplications.start(directory.resolve("robin.db")).use { app ->
            val api = LocalApiTestClient(TestApplications.port(app))
            for (body in listOf("{}", """{"name":"  "}""", """{"name":true}""", """{"name":"${"x".repeat(201)}"}""")) {
                val problem = api.post("/playlists", body).bodyAt(400)
                assertEquals("urn:robin:problem:invalid-request", problem["type"].asString())
                assertEquals("name", problem["errors"][0]["field"].asString())
            }
            assertEquals(415, api.post("/playlists", """{"name":"Evening Walk"}""", "text/plain").status)
            assertEquals(401, api.get("/playlists", auth = null).status)

            val playlist = api.post("/playlists", """{"name":"Evening Walk"}""").bodyAt(201).id()
            val invalidPath = api.get("/playlists/1-2-3-4-5/items").bodyAt(400)
            assertEquals("playlistId", invalidPath["errors"][0]["field"].asString())
            val invalidTrack = api.post("/playlists/$playlist/items", """{"trackId":"1-2-3-4-5"}""").bodyAt(400)
            assertEquals("trackId", invalidTrack["errors"][0]["field"].asString())
            val missing = api.post("/playlists/$playlist/items", """{"trackId":"${UUID.randomUUID()}"}""").bodyAt(404)
            assertEquals("urn:robin:problem:not-found", missing["type"].asString())
            assertEquals(404, api.patch("/playlists/${UUID.randomUUID()}", """{"name":"Missing"}""").status)
            assertTrue(api.entries(playlist).isEmpty())
        }
    }

    @Test
    fun `concurrent appends from separate services keep every occurrence`(@TempDir directory: Path) {
        val library = directory.resolve("robin.db")
        TestApplications.start(library).use { first ->
            val firstClient = LocalApiTestClient(TestApplications.port(first))
            val playlist = firstClient.post("/playlists", """{"name":"Evening Walk"}""").bodyAt(201).id()
            val track = firstClient.createTrack("Midnight Walk").id()
            TestApplications.start(library).use { second ->
                val secondClient = LocalApiTestClient(TestApplications.port(second))
                val appended = Executors.newVirtualThreadPerTaskExecutor().use { threads ->
                    List(8) { index ->
                        threads.submit<JsonNode> {
                            val api = if (index % 2 == 0) firstClient else secondClient
                            api.append(playlist, track)
                        }
                    }.map { it.get(15, TimeUnit.SECONDS) }
                }
                val stored = secondClient.entries(playlist)
                assertEquals(8, stored.size)
                assertEquals(8, stored.map { it.id() }.toSet().size)
                assertEquals(appended.toSet(), stored.toSet())
                assertEquals(stored, firstClient.entries(playlist))
            }
        }
    }

    private fun LocalApiTestClient.createTrack(title: String): JsonNode =
        post("/tracks", """{"title":"$title","artist":"North Harbor"}""").bodyAt(201)

    private fun LocalApiTestClient.append(playlist: String, track: String): JsonNode =
        post("/playlists/$playlist/items", """{"trackId":"$track"}""").bodyAt(201)

    private fun LocalApiTestClient.entries(playlist: String): List<JsonNode> =
        get("/playlists/$playlist/items").bodyAt(200)["items"].toList()

    private fun TestResponse.bodyAt(expected: Int): JsonNode {
        assertEquals(expected, status, body)
        return json
    }

    private fun JsonNode.id(): String = this["id"].asString()
}
