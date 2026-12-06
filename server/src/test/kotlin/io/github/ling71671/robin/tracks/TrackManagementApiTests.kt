package io.github.ling71671.robin.tracks

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestResponse
import java.nio.file.Files
import java.nio.file.Path
import java.util.UUID
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import tools.jackson.databind.JsonNode
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * `GET`, `PUT` and `DELETE /api/v1/tracks/{id}`, the favorite subresource and `q`
 * search, against the OpenAPI contract over real HTTP and a real SQLite file.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TrackManagementApiTests {

    @LocalServerPort
    private var port: Int = 0

    @Autowired
    private lateinit var jdbc: JdbcTemplate

    private val api get() = LocalApiTestClient(port)

    companion object {
        private lateinit var library: Path

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            library = Files.createTempDirectory("robin-track-management").resolve("robin.db")
            registry.add("robin.library-path") { library.toString() }
            registry.add("robin.local-api.token") { "test-token" }
        }

        @JvmStatic
        @AfterAll
        fun cleanup() {
            if (::library.isInitialized) library.parent.toFile().deleteRecursively()
        }
    }

    @BeforeEach
    fun emptyLibrary() {
        jdbc.update("DELETE FROM tracks")
    }

    // --- reading one track ---

    @Test
    fun `reading a track returns the stored values`() {
        val created = create("Midnight Walk", "North Harbor")

        val response = api.get("/tracks/${created["id"].asString()}")

        assertEquals(200, response.status)
        assertEquals(created, response.json)
    }

    @Test
    fun `reading an unknown track returns the documented 404`() {
        val response = api.get("/tracks/${UUID.randomUUID()}")

        assertProblem(response, 404, "urn:robin:problem:not-found", "No track exists with this ID.")
    }

    @Test
    fun `a malformed track ID returns a field error`() {
        val responses = listOf(
            api.get("/tracks/not-a-uuid"),
            api.get("/tracks/1-1-1-1-1"),
            api.put("/tracks/1-1-1-1-1", """{"title":"Track","artist":"Artist"}"""),
            api.delete("/tracks/1-1-1-1-1"),
            api.put("/tracks/1-1-1-1-1/favorite", """{"favorite":true}"""),
        )

        for (response in responses) {
            assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
            assertEquals("id", response.json["errors"][0]["field"].asString())
            assertEquals("Use a track ID from the library.", response.json["errors"][0]["message"].asString())
        }
    }

    // --- editing a track ---

    @Test
    fun `editing replaces the text and keeps the identity`() {
        val created = create("Midnight Walk", "North Harbor")
        val id = created["id"].asString()

        val response = api.put("/tracks/$id", """{"title":"  Midnight Walk (Remaster)  ","artist":" North Harbor "}""")

        assertEquals(200, response.status)
        val updated = response.json
        assertEquals(id, updated["id"].asString())
        assertEquals("Midnight Walk (Remaster)", updated["title"].asString())
        assertEquals("North Harbor", updated["artist"].asString())
        assertEquals(created["createdAt"].asString(), updated["createdAt"].asString())
        assertEquals(false, updated["favorite"].asBoolean())
        assertEquals(updated, api.get("/tracks/$id").json)
    }

    @Test
    fun `editing keeps the favorite state and the list position`() {
        val first = createAt("First", "A", 1_000)
        val second = createAt("Second", "A", 2_000)
        api.put("/tracks/${first["id"].asString()}/favorite", """{"favorite":true}""")

        api.put("/tracks/${first["id"].asString()}", """{"title":"First Edited","artist":"B"}""")

        val page = api.get("/tracks").json
        assertEquals(listOf("Second", "First Edited"), page["items"].mapItems { it["title"].asString() })
        assertEquals(true, api.get("/tracks/${first["id"].asString()}").json["favorite"].asBoolean())
        assertEquals(second["id"].asString(), page["items"][0]["id"].asString())
    }

    @Test
    fun `editing updates what search matches`() {
        val created = create("Midnight Walk", "North Harbor")

        api.put("/tracks/${created["id"].asString()}", """{"title":"River Bend","artist":"The Lanterns"}""")

        assertEquals(0, api.get("/tracks?q=midnight").json["total"].asInt())
        assertEquals(1, api.get("/tracks?q=lanterns").json["total"].asInt())
    }

    @Test
    fun `editing validates fields like creation`() {
        val id = create("Midnight Walk", "North Harbor")["id"].asString()

        val blank = api.put("/tracks/$id", """{"title":"   ","artist":"North Harbor"}""")
        assertProblem(blank, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
        assertEquals("title", blank.json["errors"][0]["field"].asString())
        assertEquals("Enter a non-blank title.", blank.json["errors"][0]["message"].asString())

        val tooLong = api.put("/tracks/$id", """{"title":"${"x".repeat(201)}","artist":"North Harbor"}""")
        assertEquals(400, tooLong.status)
        assertEquals("title", tooLong.json["errors"][0]["field"].asString())

        val nonString = api.put("/tracks/$id", """{"title":123,"artist":"North Harbor"}""")
        assertEquals(400, nonString.status)
        assertEquals("Enter a text value.", nonString.json["errors"][0]["message"].asString())

        val missing = api.put("/tracks/$id", """{"title":"Midnight Walk"}""")
        assertEquals(400, missing.status)
        assertEquals("artist", missing.json["errors"][0]["field"].asString())

        val unknown = api.put("/tracks/$id", """{"title":"Midnight Walk","artist":"North Harbor","favorite":true}""")
        assertEquals(400, unknown.status)
        assertEquals("favorite", unknown.json["errors"][0]["field"].asString())
        assertEquals("Remove this unknown field.", unknown.json["errors"][0]["message"].asString())

        assertEquals("Midnight Walk", api.get("/tracks/$id").json["title"].asString(), "rejected edits stored nothing")
    }

    @Test
    fun `editing an unknown track returns 404`() {
        val response = api.put("/tracks/${UUID.randomUUID()}", """{"title":"X","artist":"Y"}""")

        assertProblem(response, 404, "urn:robin:problem:not-found", "No track exists with this ID.")
    }

    @Test
    fun `editing with a non-JSON content type returns 415`() {
        val id = create("Midnight Walk", "North Harbor")["id"].asString()

        val response = api.put("/tracks/$id", "title=X", contentType = "text/plain")

        assertProblem(response, 415, "urn:robin:problem:unsupported-media-type", "Send the request body as application/json.")
    }

    // --- deleting a track ---

    @Test
    fun `deleting removes the track from reads and the list`() {
        val kept = create("Kept", "A")
        val removed = create("Removed", "A")

        val response = api.delete("/tracks/${removed["id"].asString()}")

        assertEquals(204, response.status)
        assertEquals("", response.body)
        assertEquals(404, api.get("/tracks/${removed["id"].asString()}").status)
        val page = api.get("/tracks").json
        assertEquals(1, page["total"].asInt())
        assertEquals(kept["id"].asString(), page["items"][0]["id"].asString())
    }

    @Test
    fun `deleting an unknown or already deleted track returns 404`() {
        val id = create("Once", "A")["id"].asString()
        assertEquals(204, api.delete("/tracks/$id").status)

        val response = api.delete("/tracks/$id")

        assertProblem(response, 404, "urn:robin:problem:not-found", "No track exists with this ID.")
    }

    // --- favorite state ---

    @Test
    fun `setting favorite stores the state and returns the track`() {
        val created = create("Midnight Walk", "North Harbor")
        val id = created["id"].asString()

        val response = api.put("/tracks/$id/favorite", """{"favorite":true}""")

        assertEquals(200, response.status)
        assertEquals(true, response.json["favorite"].asBoolean())
        assertEquals(created["createdAt"].asString(), response.json["createdAt"].asString())
        assertEquals(true, api.get("/tracks/$id").json["favorite"].asBoolean())
        assertEquals(true, api.get("/tracks").json["items"][0]["favorite"].asBoolean())
    }

    @Test
    fun `favorite can be cleared and setting the same state again succeeds`() {
        val id = create("Midnight Walk", "North Harbor")["id"].asString()
        api.put("/tracks/$id/favorite", """{"favorite":true}""")

        val again = api.put("/tracks/$id/favorite", """{"favorite":true}""")
        val cleared = api.put("/tracks/$id/favorite", """{"favorite":false}""")

        assertEquals(200, again.status)
        assertEquals(true, again.json["favorite"].asBoolean())
        assertEquals(200, cleared.status)
        assertEquals(false, cleared.json["favorite"].asBoolean())
    }

    @Test
    fun `a missing, null or non-boolean favorite is rejected and named`() {
        val id = create("Midnight Walk", "North Harbor")["id"].asString()
        for (body in listOf("""{}""", """{"favorite":null}""", """{"favorite":"true"}""", """{"favorite":1}""")) {
            val response = api.put("/tracks/$id/favorite", body)

            assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
            assertEquals("favorite", response.json["errors"][0]["field"].asString(), "body: $body")
            assertEquals("Choose true or false.", response.json["errors"][0]["message"].asString(), "body: $body")
        }
        assertEquals(false, api.get("/tracks/$id").json["favorite"].asBoolean(), "rejected requests stored nothing")
    }

    @Test
    fun `an unknown favorite field is rejected and named`() {
        val id = create("Midnight Walk", "North Harbor")["id"].asString()

        val response = api.put("/tracks/$id/favorite", """{"favorite":true,"starred":true}""")

        assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
        assertEquals("starred", response.json["errors"][0]["field"].asString())
        assertEquals("Remove this unknown field.", response.json["errors"][0]["message"].asString())
    }

    @Test
    fun `favoriting an unknown track returns 404`() {
        val response = api.put("/tracks/${UUID.randomUUID()}/favorite", """{"favorite":true}""")

        assertProblem(response, 404, "urn:robin:problem:not-found", "No track exists with this ID.")
    }

    // --- search ---

    @Test
    fun `search matches title and artist case-insensitively`() {
        createAt("Midnight Walk", "North Harbor", 1_000)
        createAt("River Bend", "The Lanterns", 2_000)
        createAt("Harbor Lights", "North Collective", 3_000)

        val page = api.get("/tracks?q=north").json

        assertEquals(2, page["total"].asInt())
        assertEquals(listOf("Harbor Lights", "Midnight Walk"), page["items"].mapItems { it["title"].asString() })
    }

    @Test
    fun `search is a substring match and collapses whitespace on both sides`() {
        create("Midnight Walk", "North Harbor")

        assertEquals(1, api.get("/tracks?q=night%20wa").json["total"].asInt())
        assertEquals(1, api.get("/tracks?q=MIDNIGHT%20%20WALK").json["total"].asInt())
        assertEquals(1, api.get("/tracks?q=%20midnight%20").json["total"].asInt())
    }

    @Test
    fun `search collapses full-width and nonbreaking spaces on both sides`() {
        val created = create("月光\u3000奏鸣曲", "North\u00a0Harbor")
        assertEquals(1, api.get("/tracks?q=%E6%9C%88%E5%85%89%20%E5%A5%8F%E9%B8%A3%E6%9B%B2").json["total"].asInt())
        assertEquals(1, api.get("/tracks?q=north%20harbor").json["total"].asInt())

        val id = created["id"].asString()
        assertEquals(200, api.put("/tracks/$id", """{"title":"Midnight Walk","artist":"North Harbor"}""").status)
        assertEquals(1, api.get("/tracks?q=midnight%E3%80%80%C2%A0walk").json["total"].asInt())
    }

    @Test
    fun `search folds Unicode case`() {
        create("Mönch", "Ärger")

        assertEquals(1, api.get("/tracks?q=m%C3%B6nch").json["total"].asInt())
        assertEquals(1, api.get("/tracks?q=%C3%A4rger").json["total"].asInt())
    }

    @Test
    fun `LIKE wildcards in the query stay literal`() {
        create("100% Pure", "A")
        create("1000 Pure", "A")
        create("Under_Score", "A")
        create("UnderXScore", "A")

        assertEquals(listOf("100% Pure"), api.get("/tracks?q=100%25").json["items"].mapItems { it["title"].asString() })
        assertEquals(listOf("Under_Score"), api.get("/tracks?q=under_score").json["items"].mapItems { it["title"].asString() })
    }

    @Test
    fun `search keeps newest-first paging and counts matches before paging`() {
        createAt("Walk One", "A", 1_000)
        createAt("Walk Two", "A", 2_000)
        createAt("Walk Three", "A", 3_000)
        createAt("Unrelated", "A", 4_000)

        val page = api.get("/tracks?q=walk&limit=2&offset=1").json

        assertEquals(3, page["total"].asInt())
        assertEquals(listOf("Walk Two", "Walk One"), page["items"].mapItems { it["title"].asString() })
    }

    @Test
    fun `a search without matches returns an empty page`() {
        create("Midnight Walk", "North Harbor")

        val page = api.get("/tracks?q=nothing").json

        assertEquals(0, page["total"].asInt())
        assertEquals(0, page["items"].size())
    }

    @Test
    fun `a blank or overlong query is rejected and named`() {
        val blank = api.get("/tracks?q=%20%20")
        assertProblem(blank, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
        assertEquals("q", blank.json["errors"][0]["field"].asString())
        assertEquals("Enter a non-blank search.", blank.json["errors"][0]["message"].asString())

        val long = api.get("/tracks?q=${"x".repeat(201)}")
        assertEquals(400, long.status)
        assertEquals("q", long.json["errors"][0]["field"].asString())
        assertEquals("Use at most 200 characters.", long.json["errors"][0]["message"].asString())
    }

    // --- local API token ---

    @Test
    fun `management operations require the launch token`() {
        val id = create("Midnight Walk", "North Harbor")["id"].asString()

        assertEquals(401, api.get("/tracks/$id", auth = null).status)
        assertEquals(401, api.put("/tracks/$id", """{"title":"X","artist":"Y"}""", auth = null).status)
        assertEquals(401, api.delete("/tracks/$id", auth = null).status)
        assertEquals(401, api.put("/tracks/$id/favorite", """{"favorite":true}""", auth = null).status)
        assertEquals("Midnight Walk", api.get("/tracks/$id").json["title"].asString())
    }

    @Test
    fun `merge rejects invalid pairs, a reversed decision and changes since review`() {
        val a = create("Evening Tide", "Blue Pier")["id"].asString()
        val b = create("Evening Tide Live", "Blue Pier")["id"].asString()
        val path = "/tracks/$a/merge/$b"
        assertEquals(400, api.get("/tracks/$a/merge/$a").status)
        assertEquals(400, api.get("/tracks/$a/merge/1-1-1-1-1").status)
        assertEquals(404, api.get("/tracks/$a/merge/${UUID.randomUUID()}").status)
        assertEquals(401, api.get(path, auth = null).status)
        val preview = api.get(path)
        assertEquals(200, preview.status)
        val body = """{"version":${preview.json["version"]}}"""
        assertEquals(401, api.post(path, body, auth = null).status)
        assertEquals(400, api.post(path, "{}").status)
        assertEquals(409, api.post("/tracks/$b/merge/$a", body).status)
        api.post("/listening-events", """{"trackId":"$b"}""")
        assertEquals(409, api.post(path, body).status)
        val refreshed = api.get(path).json
        api.put("/tracks/$a", """{"title":"New title","artist":"Blue Pier"}""")
        assertEquals(409, api.post(path, """{"version":${refreshed["version"]}}""").status)
        assertEquals(2, api.get("/tracks").json["total"].asInt())
    }

    @Test
    fun `failed final delete rolls back all merge writes and the same preview can be retried`() {
        val keep = create("Field", "North")["id"].asString()
        val remove = create("Field Demo", "West")["id"].asString()
        jdbc.update("UPDATE tracks SET favorite = 1 WHERE id = ?", remove)
        val playlist = UUID.randomUUID().toString()
        jdbc.update("INSERT INTO playlists VALUES (?, 'Repeats')", playlist)
        for ((position, id) in listOf(remove, keep, remove).withIndex()) {
            jdbc.update("INSERT INTO playlist_items VALUES (?, ?, ?, ?)", UUID.randomUUID().toString(), playlist, id, position)
        }
        jdbc.update("INSERT INTO track_sources VALUES ('netease', 'test-first', ?), ('netease', 'test-second', ?)", keep, remove)
        api.post("/listening-events", """{"trackId":"$remove"}""")
        fun snapshot() = listOf("tracks", "playlist_items", "listening_events", "track_sources", "library_state")
            .map { jdbc.queryForList("SELECT * FROM $it ORDER BY rowid") }
        val before = snapshot()
        val path = "/tracks/$keep/merge/$remove"
        val preview = api.get(path).json
        assertEquals(2, preview["remove"]["playlistEntries"].asInt())
        assertEquals(1, preview["remove"]["listeningEvents"].asInt())
        assertEquals(1, preview["keep"]["sources"].asInt())
        assertEquals(before, snapshot())
        val body = """{"version":${preview["version"]}}"""
        jdbc.execute("CREATE TRIGGER fail_delete BEFORE DELETE ON tracks BEGIN SELECT RAISE(ABORT, 'test rollback'); END")
        try {
            assertEquals(503, api.post(path, body).status)
            assertEquals(before, snapshot())
        } finally {
            jdbc.execute("DROP TRIGGER fail_delete")
        }
        assertEquals(true, api.post(path, body).json["favorite"].asBoolean())
        assertEquals(404, api.post(path, body).status)
        assertEquals(listOf(keep, keep), jdbc.queryForList("SELECT track_id FROM track_sources", String::class.java))
    }

    // --- helpers ---

    private fun create(title: String, artist: String): JsonNode {
        val response = api.post("/tracks", """{"title":"$title","artist":"$artist"}""")
        assertEquals(201, response.status, "body: ${response.body}")
        return response.json
    }

    /** Creates a track with a pinned timestamp so ordering does not depend on clock resolution. */
    private fun createAt(title: String, artist: String, epochMillis: Long): JsonNode {
        val track = create(title, artist)
        jdbc.update("UPDATE tracks SET created_at = ? WHERE id = ?", epochMillis, track["id"].asString())
        return track
    }

    private fun assertProblem(response: TestResponse, status: Int, type: String, detail: String) {
        assertEquals(status, response.status, "body: ${response.body}")
        assertTrue(
            response.header("Content-Type")?.startsWith("application/problem+json") == true,
            "expected application/problem+json but got ${response.header("Content-Type")}",
        )
        assertEquals(type, response.json["type"].asString())
        assertEquals(status, response.json["status"].asInt())
        assertEquals(detail, response.json["detail"].asString())
        assertTrue(response.json["title"].asString().isNotBlank())
    }

    private fun JsonNode.mapItems(transform: (JsonNode) -> String): List<String> = (0 until size()).map { transform(this[it]) }
}
