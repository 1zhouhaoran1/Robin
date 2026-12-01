package io.github.ling71671.robin.bootstrap

import io.github.ling71671.robin.support.TestApplications
import java.nio.file.Path
import org.junit.jupiter.api.io.TempDir
import kotlin.test.Test
import kotlin.test.assertTrue

class LocalApiTokenFilterTests {

    @Test
    fun `the service refuses to start without a local API token`(@TempDir directory: Path) {
        val failure = runCatching { TestApplications.start(directory.resolve("robin.db"), token = null) }.exceptionOrNull()

        assertTrue(failure != null, "expected startup to fail")
        val messages = generateSequence(failure) { it.cause }.mapNotNull { it.message }.joinToString(" | ")
        assertTrue("robin.local-api.token" in messages, "expected the cause to name the token property, got: $messages")
    }
}
