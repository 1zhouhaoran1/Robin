package io.github.ling71671.robin.tracks

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestResponse
import java.nio.file.Files
import java.nio.file.Path
import java.time.Instant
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

/** `POST` and `GET /api/v1/tracks` against the OpenAPI contract, over real HTTP and a real SQLite file. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TrackApiTests {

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
            library = Files.createTempDirectory("robin-track-api").resolve("robin.db")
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

    // --- creating tracks ---

    @Test
    fun `creating a track returns 201 with the saved track`() {
        val response = api.post("/tracks", """{"title":"Midnight Walk","artist":"North Harbor"}""")

        assertEquals(201, response.status)
        val track = response.json
        UUID.fromString(track["id"].asString())
        assertEquals("Midnight Walk", track["title"].asString())
        assertEquals("North Harbor", track["artist"].asString())
        assertEquals(false, track["favorite"].asBoolean())
        assertTrue(Instant.parse(track["createdAt"].asString()).isAfter(Instant.EPOCH))
        assertTrue(track["createdAt"].asString().endsWith("Z"), "createdAt is UTC: ${track["createdAt"]}")
    }

    @Test
    fun `creating a track trims surrounding whitespace`() {
        val response = api.post("/tracks", """{"title":"  Midnight Walk  ","artist":" North Harbor"}""")

        assertEquals(201, response.status)
        assertEquals("Midnight Walk", response.json["title"].asString())
        assertEquals("North Harbor", response.json["artist"].asString())
    }

    @Test
    fun `each creation adds a track with a new ID`() {
        val first = api.post("/tracks", """{"title":"A","artist":"B"}""").json["id"].asString()
        val second = api.post("/tracks", """{"title":"A","artist":"B"}""").json["id"].asString()

        assertTrue(first != second)
        assertEquals(2, api.get("/tracks").json["total"].asInt())
    }

    @Test
    fun `a blank title returns the documented field error`() {
        val response = api.post("/tracks", """{"title":"   ","artist":"North Harbor"}""")

        assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
        val errors = response.json["errors"]
        assertEquals(1, errors.size())
        assertEquals("title", errors[0]["field"].asString())
        assertEquals("Enter a non-blank title.", errors[0]["message"].asString())
    }

    @Test
    fun `a blank artist returns a field error`() {
        val response = api.post("/tracks", """{"title":"Midnight Walk","artist":""}""")

        assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
        assertEquals("artist", response.json["errors"][0]["field"].asString())
        assertEquals("Enter a non-blank artist.", response.json["errors"][0]["message"].asString())
    }

    @Test
    fun `a title longer than 200 characters is rejected`() {
        val response = api.post("/tracks", """{"title":"${"x".repeat(201)}","artist":"North Harbor"}""")

        assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
        assertEquals("title", response.json["errors"][0]["field"].asString())
        assertEquals("Use at most 200 characters.", response.json["errors"][0]["message"].asString())
    }

    @Test
    fun `track text length is measured in Unicode code points`() {
        val title = String(Character.toChars(0x20000)).repeat(200)
        val accepted = api.post("/tracks", """{"title":"$title","artist":"North Harbor"}""")
        val rejected = api.post("/tracks", """{"title":"${title}x","artist":"North Harbor"}""")

        assertEquals(201, accepted.status)
        assertEquals(title, accepted.json["title"].asString())
        assertEquals(400, rejected.status)
        assertEquals("title", rejected.json["errors"][0]["field"].asString())
    }

    @Test
    fun `track text must remain non-blank after trimming`() {
        val response = api.post("/tracks", """{"title":"\u00a0","artist":"North Harbor"}""")

        assertEquals(400, response.status)
        assertEquals("title", response.json["errors"][0]["field"].asString())
    }

    @Test
    fun `non-string track fields are rejected and named`() {
        for (body in listOf("""{"title":123,"artist":"North Harbor"}""", """{"title":true,"artist":"North Harbor"}""")) {
            val response = api.post("/tracks", body)

            assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
            assertEquals("title", response.json["errors"][0]["field"].asString())
            assertEquals("Enter a text value.", response.json["errors"][0]["message"].asString())
        }
        assertEquals(0, api.get("/tracks").json["total"].asInt())
    }

    @Test
    fun `a missing or null field is reported as a field error`() {
        val missing = api.post("/tracks", """{"title":"Midnight Walk"}""")
        val nullArtist = api.post("/tracks", """{"title":"Midnight Walk","artist":null}""")

        assertEquals(400, missing.status)
        assertEquals("artist", missing.json["errors"][0]["field"].asString())
        assertEquals(400, nullArtist.status)
        assertEquals("artist", nullArtist.json["errors"][0]["field"].asString())
    }

    @Test
    fun `an unknown field is rejected and named`() {
        val response = api.post("/tracks", """{"title":"Midnight Walk","artist":"North Harbor","album":"Dusk"}""")

        assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
        assertEquals("album", response.json["errors"][0]["field"].asString())
        assertEquals("Remove this unknown field.", response.json["errors"][0]["message"].asString())
    }

    @Test
    fun `malformed JSON is rejected`() {
        val response = api.post("/tracks", """{"title":"Midnight Walk","artist":""")

        assertProblem(response, 400, "urn:robin:problem:invalid-request", "The request body must be valid JSON.")
    }

    @Test
    fun `a non-JSON content type returns 415`() {
        val response = api.post("/tracks", "title=Midnight Walk", contentType = "text/plain")

        assertProblem(response, 415, "urn:robin:problem:unsupported-media-type", "Send the request body as application/json.")
    }

    // --- listing tracks ---

    @Test
    fun `an empty library returns an empty page with the defaults`() {
        val response = api.get("/tracks")

        assertEquals(200, response.status)
        val page = response.json
        assertEquals(0, page["items"].size())
        assertEquals(50, page["limit"].asInt())
        assertEquals(0, page["offset"].asInt())
        assertEquals(0, page["total"].asInt())
    }

    @Test
    fun `listing returns newest tracks first with the total before paging`() {
        createThreeTracks()

        val page = api.get("/tracks").json

        assertEquals(3, page["total"].asInt())
        assertEquals(listOf("Third", "Second", "First"), page["items"].mapItems { it["title"].asString() })
    }

    @Test
    fun `tracks stored at the same instant sort by descending ID`() {
        val first = api.post("/tracks", """{"title":"First","artist":"A"}""").json["id"].asString()
        val second = api.post("/tracks", """{"title":"Second","artist":"A"}""").json["id"].asString()
        jdbc.update("UPDATE tracks SET created_at = ?", 1_000L)

        val page = api.get("/tracks").json

        val expected = listOf(first, second).sortedDescending()
        assertEquals(expected, page["items"].mapItems { it["id"].asString() })
    }

    @Test
    fun `pagination selects the requested slice and keeps the total`() {
        createThreeTracks()

        val page = api.get("/tracks?limit=2&offset=1").json

        assertEquals(listOf("Second", "First"), page["items"].mapItems { it["title"].asString() })
        assertEquals(2, page["limit"].asInt())
        assertEquals(1, page["offset"].asInt())
        assertEquals(3, page["total"].asInt())
    }

    @Test
    fun `an offset past the end returns no items but the total`() {
        createThreeTracks()

        val page = api.get("/tracks?limit=50&offset=10").json

        assertEquals(0, page["items"].size())
        assertEquals(3, page["total"].asInt())
    }

    @Test
    fun `a limit outside 1 to 100 returns the documented error`() {
        for (limit in listOf("0", "101")) {
            val response = api.get("/tracks?limit=$limit")
            assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
            assertEquals("limit", response.json["errors"][0]["field"].asString())
            assertEquals("Choose a value from 1 to 100.", response.json["errors"][0]["message"].asString())
        }
    }

    @Test
    fun `a non-numeric limit or a negative offset returns 400`() {
        val notANumber = api.get("/tracks?limit=abc")
        assertEquals(400, notANumber.status)
        assertEquals("limit", notANumber.json["errors"][0]["field"].asString())

        val negative = api.get("/tracks?offset=-1")
        assertEquals(400, negative.status)
        assertEquals("offset", negative.json["errors"][0]["field"].asString())
        assertEquals("Choose a value of 0 or more.", negative.json["errors"][0]["message"].asString())
    }

    @Test
    fun `supplied pagination values must be decimal integers`() {
        for ((field, value) in listOf("limit" to "", "offset" to "", "limit" to "0x10")) {
            val response = api.get("/tracks?$field=$value")

            assertProblem(response, 400, "urn:robin:problem:invalid-request", "Check the supplied fields.")
            assertEquals(field, response.json["errors"][0]["field"].asString())
        }
    }

    // --- local API token ---

    @Test
    fun `a request without the launch token returns 401 with a Bearer challenge`() {
        val response = api.get("/tracks", auth = null)

        assertProblem(response, 401, "urn:robin:problem:unauthorized", "Use the token generated for this Robin session.")
        assertEquals("Bearer", response.header("WWW-Authenticate"))
    }

    @Test
    fun `a request with a wrong token returns 401`() {
        val response = api.post("/tracks", """{"title":"X","artist":"Y"}""", auth = "not-the-token")

        assertProblem(response, 401, "urn:robin:problem:unauthorized", "Use the token generated for this Robin session.")
        assertEquals(0, api.get("/tracks").json["total"].asInt(), "the rejected request stored nothing")
    }

    @Test
    fun `unmapped API paths also require the token`() {
        val anonymous = api.get("/not-mapped", auth = null)
        val authenticated = api.get("/not-mapped")

        assertEquals(401, anonymous.status)
        assertEquals(404, authenticated.status)
    }

    // --- helpers ---

    /** Creates three tracks and pins their timestamps so the order does not depend on clock resolution. */
    private fun createThreeTracks() {
        val ids = listOf("First", "Second", "Third").mapIndexed { index, title ->
            val id = api.post("/tracks", """{"title":"$title","artist":"North Harbor"}""").json["id"].asString()
            jdbc.update("UPDATE tracks SET created_at = ? WHERE id = ?", (index + 1) * 1_000L, id)
            id
        }
        assertEquals(3, ids.toSet().size)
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
