package io.github.ling71671.robin.bootstrap

import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.InputStreamReader
import java.io.PipedInputStream
import java.io.PipedOutputStream
import java.io.PrintStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Path
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ServiceHandshakeTests {

    @Test
    fun `the handshake is enabled only by its explicit flag`() {
        assertTrue(ServiceHandshake.isEnabled(arrayOf("--robin.handshake.enabled=true")))
        assertTrue(ServiceHandshake.isEnabled(arrayOf("--robin.handshake.enabled")))
        assertTrue(!ServiceHandshake.isEnabled(arrayOf("--robin.local-api.token=x")))
        assertTrue(!ServiceHandshake.isEnabled(emptyArray()))
    }

    @Test
    fun `the token is the trimmed first line of stdin`() {
        val stdin = BufferedReader(InputStreamReader("  abc123  \n".byteInputStream()))

        assertEquals("abc123", ServiceHandshake.readToken(stdin))
    }

    @Test
    fun `an empty or multi-word token is rejected`() {
        assertFailsWith<IllegalArgumentException> {
            ServiceHandshake.readToken(BufferedReader(InputStreamReader("   \n".byteInputStream())))
        }
        assertFailsWith<IllegalArgumentException> {
            ServiceHandshake.readToken(BufferedReader(InputStreamReader("two words\n".byteInputStream())))
        }
        assertFailsWith<IllegalStateException> {
            ServiceHandshake.readToken(BufferedReader(InputStreamReader("".byteInputStream())))
        }
    }

    @Test
    fun `a launched service reports its port, accepts the token and exits when stdin closes`(@TempDir directory: Path) {
        val library = directory.resolve("robin.db")
        val fromParent = PipedOutputStream()
        val toChild = PipedInputStream(fromParent, 64 * 1024)
        val stdout = ByteArrayOutputStream()
        fromParent.write("launch-token\n".toByteArray())
        fromParent.flush()

        val context = ServiceHandshake.launch(
            arrayOf("--spring.main.banner-mode=off", "--robin.library-path=$library", "--logging.level.root=WARN"),
            BufferedReader(InputStreamReader(toChild, Charsets.UTF_8)),
            PrintStream(stdout, true),
            exit = { /* keep the test JVM alive; the closed context proves the shutdown path ran */ },
        )
        try {
            val port = parseReadyLine(stdout.toString("UTF-8"))
            assertEquals(port, context.environment.getProperty("local.server.port", Int::class.java))

            val http = HttpClient.newHttpClient()
            val authorized = http.send(
                HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/v1/tracks")).header("Authorization", "Bearer launch-token").GET().build(),
                HttpResponse.BodyHandlers.ofString(),
            )
            assertEquals(200, authorized.statusCode())

            val anonymous = http.send(
                HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/v1/tracks")).GET().build(),
                HttpResponse.BodyHandlers.ofString(),
            )
            assertEquals(401, anonymous.statusCode())
        } finally {
            fromParent.close()
        }

        // Closing stdin must release the library and stop the process's web server.
        val deadline = System.nanoTime() + 15_000_000_000L
        while (System.nanoTime() < deadline && context.isActive) Thread.sleep(50)
        assertTrue(!context.isActive, "the service should shut down after the parent closes stdin")
    }

    private fun parseReadyLine(text: String): Int {
        val line = text.lineSequence().firstOrNull { it.startsWith(ServiceHandshake.READY_PREFIX) }
            ?: throw AssertionError("no readiness line in stdout; got: $text")
        return line.removePrefix(ServiceHandshake.READY_PREFIX).trim().toInt()
    }
}
