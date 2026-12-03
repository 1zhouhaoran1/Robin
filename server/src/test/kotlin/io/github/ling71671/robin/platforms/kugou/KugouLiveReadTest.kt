package io.github.ling71671.robin.platforms.kugou

import io.github.ling71671.robin.platforms.DpapiProviderCredentials
import io.github.ling71671.robin.platforms.ProviderPlatform
import java.nio.file.Path
import kotlin.test.*
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.junit.jupiter.api.condition.EnabledOnOs
import org.junit.jupiter.api.condition.OS

/** Opt-in aggregate evidence for an already authorized, isolated Windows profile. */
@EnabledOnOs(OS.WINDOWS)
@EnabledIfEnvironmentVariable(named = "ROBIN_KUGOU_VERIFY_DIR", matches = ".+")
class KugouLiveReadTest {
    private val http = KugouHttp()

    @AfterTest
    fun closeClient() = http.close()

    @Test
    fun comparePagedAndIndependentCloudReads() {
        val provider = KugouProvider { op, args, credential ->
            http.read(op, args, credential).also { data ->
                if (op == Operation.LIST) {
                    val rows = data.path("info").rows()
                    val owned = rows.count { it.path("list_create_userid").id() == credential?.userId }
                    println("Account page " + args["page"] + " size " + args["pagesize"] +
                        " returned " + rows.size + " owned " + owned + " collected total " + data.path("collect_count").count())
                }
                if (op == Operation.TRACKS) println("Cloud page " + data.path("page").count() +
                    " size " + data.path("pagesize").count() + " returned " + data.path("info").rows().size +
                    " total " + data.path("count").count())
            }
        }
        val directory = Path.of(System.getenv("ROBIN_KUGOU_VERIFY_DIR"), "credentials")
        val bytes = assertNotNull(DpapiProviderCredentials(directory).read(ProviderPlatform.KUGOU))
        val credential = try { assertNotNull(provider.decodeCredential(bytes)) } finally { bytes.fill(0) }
        val account = assertNotNull(provider.verifyAccount(credential))
        val lists = provider.playlists(account) {}
        val selected = lists.firstOrNull { it.trackCount == 84 } ?: lists.maxBy { it.trackCount ?: 0 }
        assertTrue((selected.trackCount ?: 0) > 30)
        val result = provider.tracks(account, selected.id) {}
        assertTrue(result.complete)
        println("Ordered positions " + result.items.size + ", distinct " + result.items.distinctBy { it.id }.size +
            ", artist present " + result.items.count { it.artists.isNotEmpty() } +
            ", album present " + result.items.count { it.album != null })
    }
}
