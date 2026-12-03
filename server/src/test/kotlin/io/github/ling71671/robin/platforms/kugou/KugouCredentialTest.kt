package io.github.ling71671.robin.platforms.kugou

import io.github.ling71671.robin.platforms.*
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.*
import org.junit.jupiter.api.condition.EnabledOnOs
import org.junit.jupiter.api.condition.OS
import org.junit.jupiter.api.io.TempDir

class KugouCredentialTest {
    @TempDir lateinit var directory: Path

    @Test
    @EnabledOnOs(OS.WINDOWS)
    fun authorizationPersistsOnlyAfterVerificationAndRestoresAcrossManagers() {
        val clock = ProviderTestClock()
        var valid = true
        val provider = KugouProvider { op, _, _ ->
            val data = when (op) {
                Operation.KEY -> """{"qrcode":"fixture"}"""
                Operation.POLL -> """{"status":4,"userid":42,"token":"fixture-only"}"""
                Operation.LIST -> if (valid) """{"userid":42,"list_count":0}""" else throw ProviderSignInRequired()
                else -> error("Unexpected read")
            }
            json.readTree(data)
        }
        fun registry() = ProviderRegistry(listOf(ProviderRegistration.of(provider)), DpapiProviderCredentials(directory), clock)
        val store = DpapiProviderCredentials(directory)
        val other = "synthetic-cookie".toByteArray()
        store.save(ProviderPlatform.QQ_MUSIC, other)
        val first = registry()
        val session = first.start(provider.platform)
        clock.advance(2000)
        assertEquals("authorized", first.session(session.id).poll(session.id).status)
        val file = directory.resolve("kugou.dpapi")
        assertFalse(Files.readAllBytes(file).decodeToString().contains("fixture-only"))
        val next = registry()
        assertEquals("authorized", next.start(provider.platform).status)
        valid = false
        val expired = next.start(provider.platform)
        assertEquals("waiting-for-scan", expired.status)
        clock.advance(2000)
        assertEquals("authorization-rejected", next.session(expired.id).poll(expired.id).failureCode)
        Files.write(file, byteArrayOf(0, 1, 2))
        assertFailsWith<ProviderCredentialStoreError> { registry().start(provider.platform) }
        next.clear(provider.platform)
        assertFalse(Files.exists(file))
        assertContentEquals(other, store.read(ProviderPlatform.QQ_MUSIC))
    }
}
