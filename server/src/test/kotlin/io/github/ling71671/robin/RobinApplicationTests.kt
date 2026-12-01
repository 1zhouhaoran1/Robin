package io.github.ling71671.robin

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Files
import java.nio.file.Path
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RobinApplicationTests {

    @LocalServerPort
    private var port: Int = 0

    @Autowired
    lateinit var environment: org.springframework.core.env.Environment

    companion object {
        private lateinit var library: Path

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            library = Files.createTempDirectory("robin-application").resolve("robin.db")
            registry.add("robin.library-path") { library.toString() }
            registry.add("robin.local-api.token") { "test-token" }
        }

        @JvmStatic
        @AfterAll
        fun cleanup() {
            if (::library.isInitialized) library.parent.toFile().deleteRecursively()
        }
    }

    @Test
    fun `the service binds to loopback on an OS-assigned port`() {
        val bound = environment.getProperty("local.server.port", Int::class.java)
        assertTrue(bound != null && bound > 0, "Expected an OS-assigned port, got $bound")

        // An unmapped path must still answer from the loopback interface, and the API
        // area stays behind the local token even for paths that do not exist.
        val response = HttpClient.newHttpClient().send(
            HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/v1/not-mapped")).GET().build(),
            HttpResponse.BodyHandlers.discarding(),
        )

        assertEquals(401, response.statusCode())
    }
}
