package io.github.ling71671.robin.bootstrap

import java.nio.file.Files
import java.nio.file.Path
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@SpringBootTest
class LibraryDataSourceConfigTests {

    @Autowired
    private lateinit var jdbc: JdbcTemplate

    companion object {
        private lateinit var library: Path

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            library = Files.createTempDirectory("robin-datasource").resolve("nested").resolve("robin.db")
            registry.add("robin.library-path") { library.toString() }
            registry.add("robin.local-api.token") { "test-token" }
        }

        @JvmStatic
        @AfterAll
        fun cleanup() {
            if (::library.isInitialized) library.parent.parent.toFile().deleteRecursively()
        }
    }

    @Test
    fun `the library file is created at the configured path with its parent directories`() {
        assertTrue(Files.isRegularFile(library), "expected $library to exist")
    }

    @Test
    fun `foreign keys are enforced`() {
        assertEquals(1, jdbc.queryForObject("PRAGMA foreign_keys", Int::class.java))
    }

    @Test
    fun `journal mode is WAL`() {
        assertEquals("wal", jdbc.queryForObject("PRAGMA journal_mode", String::class.java)?.lowercase())
    }

    @Test
    fun `the busy timeout is bounded`() {
        val timeout = jdbc.queryForObject("PRAGMA busy_timeout", Int::class.java)
        assertTrue(timeout != null && timeout > 0, "expected a positive busy timeout, got $timeout")
    }

    @Test
    fun `the configured path wins over the default location`() {
        val environment = org.springframework.mock.env.MockEnvironment()
            .withProperty(LibraryLocation.LIBRARY_PATH_PROPERTY, "/tmp/custom/robin.db")

        assertEquals(Path.of("/tmp/custom/robin.db"), LibraryLocation.resolve(environment))
    }
}
