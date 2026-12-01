package io.github.ling71671.robin

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.core.env.Environment
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RobinApplicationTests {

    @Autowired
    lateinit var environment: Environment

    @Test
    fun `the service binds to loopback on an OS-assigned port`() {
        val port = environment.getProperty("local.server.port", Int::class.java)
        assertTrue(port != null && port > 0, "Expected an OS-assigned port, got $port")

        // An unmapped path must still answer from the loopback interface.
        val response = HttpClient.newHttpClient().send(
            HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/v1/not-mapped")).GET().build(),
            HttpResponse.BodyHandlers.discarding(),
        )

        assertEquals(404, response.statusCode())
    }
}
