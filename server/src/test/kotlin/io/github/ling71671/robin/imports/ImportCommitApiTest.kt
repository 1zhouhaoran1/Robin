package io.github.ling71671.robin.imports

import io.github.ling71671.robin.support.LocalApiTestClient
import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import java.util.concurrent.Callable
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.jdbc.core.JdbcTemplate
import kotlin.test.assertEquals

class ImportCommitApiTest {
    private fun item(id: String, title: String) =
        """{"id":"$id","title":"$title","artists":["Finch"],"album":"Room","durationMs":12000}"""
    private val a = item("a", "North")
    private val b = item("b", "South")
    private val source = """{"platform":"netease","items":[$a,$b,$a]}"""
    private val copy = """{"decisions":["add","add","reuse"],"playlist":{"action":"copy","name":"Test mix"}}"""
    private fun path(api: LocalApiTestClient, body: String = source): String {
        val preview = api.post("/imports/preview", body)
        assertEquals(200, preview.status, preview.body)
        return "/imports/" + preview.json["previewId"].stringValue() + "/commit"
    }

    @Test
    fun `concurrent retries store a single ordered copy and replay it after restart`(@TempDir dir: Path) {
        val db = dir.resolve("library.db")
        val (url, result) = TestApplications.start(db).use { ctx ->
            val api = LocalApiTestClient(TestApplications.port(ctx))
            val url = path(api)
            val gate = CyclicBarrier(6)
            val responses = Executors.newFixedThreadPool(6).use { pool ->
                pool.invokeAll(List(6) { Callable { gate.await(); api.post(url, copy) } }).map { it.get() }
            }
            responses.forEach { assertEquals(200, it.status, it.body) }
            assertEquals(1, responses.map { it.body }.distinct().size)
            val saved = responses.first()
            val id = saved.json["playlistId"].stringValue()
            assertEquals(2, saved.json["createdTracks"].intValue())
            assertEquals(3, saved.json["addedEntries"].intValue())
            val entries = api.get("/playlists/$id/items").json["items"]
            assertEquals(listOf("North", "South", "North"), (0..2).map { entries[it]["track"]["title"].stringValue() })
            val jdbc = ctx.getBean(JdbcTemplate::class.java)
            assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM tracks WHERE album='Room' AND duration_ms=12000", Int::class.java))
            assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM track_sources", Int::class.java))
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM import_commits", Int::class.java))
            url to saved.body
        }
        TestApplications.start(db).use { ctx ->
            val api = LocalApiTestClient(TestApplications.port(ctx))
            assertEquals(result, api.post(url, copy).body)
            val conflict = api.post(url, copy.replace("Test mix", "Another copy"))
            assertEquals(409, conflict.status)
            assertEquals("urn:robin:problem:import-already-committed", conflict.json["type"].stringValue())
            assertEquals(1, api.get("/playlists").json["items"].size())
        }
    }

    @Test
    fun `two service instances serialize competing previews and share the winning receipt`(@TempDir dir: Path) {
        val db = dir.resolve("library.db")
        TestApplications.start(db).use { first ->
            TestApplications.start(db).use { second ->
                val clients = listOf(first, second).map { LocalApiTestClient(TestApplications.port(it)) }
                val urls = clients.map { path(it) }
                val gate = CyclicBarrier(2)
                val responses = Executors.newFixedThreadPool(2).use { pool ->
                    pool.invokeAll(clients.mapIndexed { i, api ->
                        Callable { gate.await(); api.post(urls[i], copy) }
                    }).map { it.get() }
                }
                assertEquals(listOf(200, 409), responses.map { it.status }.sorted())
                val winner = responses.indexOfFirst { it.status == 200 }
                assertEquals(responses[winner].body, clients[1 - winner].post(urls[winner], copy).body)
                assertEquals(1, clients.first().get("/playlists").json["items"].size())
            }
        }
    }

    @Test
    fun `stale revisions and lost pending previews require a new review`(@TempDir dir: Path) {
        val db = dir.resolve("library.db")
        val pending = TestApplications.start(db).use { ctx ->
            val api = LocalApiTestClient(TestApplications.port(ctx))
            val stale = path(api)
            api.post("/playlists", """{"name":"Separate edit"}""")
            val conflict = api.post(stale, copy)
            assertEquals(409, conflict.status)
            assertEquals("urn:robin:problem:stale-preview", conflict.json["type"].stringValue())
            assertEquals(0, api.get("/tracks").json["total"].intValue())
            path(api)
        }
        TestApplications.start(db).use { ctx ->
            val api = LocalApiTestClient(TestApplications.port(ctx))
            assertEquals(409, api.post(pending, copy).status)
            assertEquals(200, api.post(path(api), copy).status)
        }
    }

    @Test
    fun `failure writing the final receipt rolls back every table and allows retry`(@TempDir dir: Path) {
        TestApplications.start(dir.resolve("library.db")).use { ctx ->
            val api = LocalApiTestClient(TestApplications.port(ctx))
            val url = path(api)
            val jdbc = ctx.getBean(JdbcTemplate::class.java)
            jdbc.execute("""CREATE TRIGGER fail_receipt BEFORE INSERT ON import_commits
                BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END""")
            assertEquals(503, api.post(url, copy).status)
            for (table in listOf("tracks", "track_sources", "playlists", "playlist_items", "import_commits")) {
                assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM $table", Int::class.java), table)
            }
            assertEquals(0L, jdbc.queryForObject("SELECT revision FROM library_state", Long::class.java))
            jdbc.execute("DROP TRIGGER fail_receipt")
            assertEquals(200, api.post(url, copy).status)
        }
    }

    @Test
    fun `file IDs stay local and explicit reuse and append preserve missing repetitions`(@TempDir dir: Path) {
        TestApplications.start(dir.resolve("library.db")).use { ctx ->
            val api = LocalApiTestClient(TestApplications.port(ctx))
            val existing = api.post("/tracks", """{"title":"South","artist":"Finch"}""").json["id"].stringValue()
            val dest = api.post("/playlists", """{"name":"Destination"}""").json["id"].stringValue()
            api.post("/playlists/$dest/items", """{"trackId":"$existing"}""")
            val url = path(api, """{"platform":null,"items":[$a,$b,$a,${item("", "Invalid")}]}""")
            val append = """{"decisions":["add","reuse","reuse","skip"],"playlist":{"action":"append","playlistId":"$dest"}}"""
            assertEquals(400, api.post(url, append.replace("\"skip\"", "null")).status)
            assertEquals(400, api.post(url, append.replace("\"skip\"", "\"add\"")).status)
            val saved = api.post(url, append)
            assertEquals(200, saved.status, saved.body)
            assertEquals(1, saved.json["createdTracks"].intValue())
            assertEquals(2, saved.json["addedEntries"].intValue())
            assertEquals(1, saved.json["skippedEntries"].intValue())
            val entries = api.get("/playlists/$dest/items").json["items"]
            assertEquals(listOf("South", "North", "North"), (0..2).map { entries[it]["track"]["title"].stringValue() })
            val jdbc = ctx.getBean(JdbcTemplate::class.java)
            assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM track_sources", Int::class.java))
            val next = path(api, """{"platform":null,"items":[${item("a", "Elsewhere")}]}""")
            val noPlaylist = api.post(next, """{"decisions":["add"],"playlist":{"action":"skip"}}""")
            assertEquals(200, noPlaylist.status, noPlaylist.body)
            assertEquals(3, api.get("/tracks").json["total"].intValue())
        }
    }
}
