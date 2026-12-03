package io.github.ling71671.robin.imports

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.jdbc.core.JdbcTemplate
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ImportPreviewApiTest {
    @Test
    fun `source identity is scoped to its platform and conflicting metadata needs review`(@TempDir directory: Path) {
        TestApplications.start(directory.resolve("library.db")).use { context ->
            val api = LocalApiTestClient(TestApplications.port(context))
            val local = api.post("/tracks", """{"title":"North Window","artist":"Finch"}""").json["id"].stringValue()
            context.getBean(JdbcTemplate::class.java).update(
                "INSERT INTO track_sources(platform, remote_id, track_id) VALUES (?, ?, ?)", "qq-music", "same", local,
            )
            fun item(id: String, title: String, album: String = "Room") =
                """{"id":"$id","title":"$title","artists":["Finch"],"album":"$album","durationMs":null}"""
            fun preview(platform: String, vararg items: String) = api.post("/imports/preview",
                """{"platform":"$platform","items":[${items.joinToString(",")}]}""")

            val track = item("same", "NORTH　Window")
            val duplicate = preview("qq-music", track)
            assertEquals(200, duplicate.status)
            assertEquals("no-store", duplicate.header("Cache-Control"))
            val row = duplicate.json["entries"][0]
            assertEquals("duplicate", row["category"].stringValue())
            assertEquals(local, row["localMatch"]["id"].stringValue())

            val ambiguous = preview("kugou", track).json["entries"][0]
            assertEquals("uncertain", ambiguous["category"].stringValue())
            assertTrue(ambiguous["reason"].stringValue().contains("title and artist"))
            val edited = preview("qq-music", item("same", "South Window")).json["entries"][0]
            assertEquals("uncertain", edited["category"].stringValue())
            assertEquals(local, edited["localMatch"]["id"].stringValue())

            val repeated = preview("netease", item("a", "Walk"), item("a", "Walk", "Live"),
                item("b", "River"), item("c", "river"), item("d", "x".repeat(201))).json["entries"]
            assertEquals(listOf("uncertain", "uncertain", "uncertain", "uncertain", "invalid"),
                (0 until repeated.size()).map { repeated[it]["category"].asString() })
            assertEquals(4, repeated[2]["sourcePosition"].intValue())
            assertTrue(repeated[0]["reason"].stringValue().contains("album"))
            assertEquals(3, repeated[3]["sourcePosition"].intValue())
            assertTrue(repeated[4]["reason"].stringValue().contains("200"))
            assertEquals(400, preview("unrecognized", track).status)
            assertEquals(400, preview("netease", "null").status)
            assertEquals(400, preview("netease", track.replace("""["Finch"]""", "[null]")).status)
        }
    }
}
