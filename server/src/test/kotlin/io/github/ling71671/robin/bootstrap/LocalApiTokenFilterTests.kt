package io.github.ling71671.robin.bootstrap

import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import org.junit.jupiter.api.io.TempDir
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import tools.jackson.databind.json.JsonMapper
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

class LocalApiTokenFilterTests {

    @Test
    fun `only the API path requires a token under a servlet context`() {
        val filter = LocalApiTokenFilter("test-token", JsonMapper())
        for (path in listOf("/api", "/api/", "/api/v1/tracks", "/api-docs")) {
            val request = MockHttpServletRequest("GET", "/robin$path").apply { contextPath = "/robin" }
            val response = MockHttpServletResponse()
            val chain = MockFilterChain()

            filter.doFilter(request, response, chain)

            if (path == "/api-docs") {
                assertSame(request, chain.request)
            } else {
                assertEquals(401, response.status, path)
                assertEquals("Bearer", response.getHeader("WWW-Authenticate"))
                assertNull(chain.request, path)
            }
        }
    }

    @Test
    fun `the service refuses to start without a local API token`(@TempDir directory: Path) {
        val failure = runCatching { TestApplications.start(directory.resolve("robin.db"), token = null) }.exceptionOrNull()

        assertTrue(failure != null, "expected startup to fail")
        val messages = generateSequence(failure) { it.cause }.mapNotNull { it.message }.joinToString(" | ")
        assertTrue("robin.local-api.token" in messages, "expected the cause to name the token property, got: $messages")
    }
}
