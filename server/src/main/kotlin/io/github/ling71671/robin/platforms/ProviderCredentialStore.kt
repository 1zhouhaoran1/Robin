package io.github.ling71671.robin.platforms

import com.sun.jna.platform.win32.Crypt32Util
import com.sun.jna.platform.win32.WinCrypt.CRYPTPROTECT_UI_FORBIDDEN
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING

/** The service owns the byte arrays returned by read. Implementations must copy bytes retained by save. */
internal interface ProviderCredentialStore {
    fun read(platform: ProviderPlatform): ByteArray?
    fun save(platform: ProviderPlatform, bytes: ByteArray)
    fun clear(platform: ProviderPlatform)
}

internal class MemoryProviderCredentials : ProviderCredentialStore {
    private val credentials = mutableMapOf<ProviderPlatform, ByteArray>()

    @Synchronized
    override fun read(platform: ProviderPlatform): ByteArray? = credentials[platform]?.copyOf()

    @Synchronized
    override fun save(platform: ProviderPlatform, bytes: ByteArray) {
        credentials.put(platform, bytes.copyOf())?.fill(0)
    }

    @Synchronized
    override fun clear(platform: ProviderPlatform) {
        credentials.remove(platform)?.fill(0)
    }
}

internal class DpapiProviderCredentials(private val directory: Path) : ProviderCredentialStore {
    override fun read(platform: ProviderPlatform): ByteArray? {
        val encrypted = try {
            Files.readAllBytes(file(platform))
        } catch (_: NoSuchFileException) {
            return null
        }
        return Crypt32Util.cryptUnprotectData(encrypted, CRYPTPROTECT_UI_FORBIDDEN)
    }

    override fun save(platform: ProviderPlatform, bytes: ByteArray) {
        val encrypted = Crypt32Util.cryptProtectData(bytes, CRYPTPROTECT_UI_FORBIDDEN)
        Files.createDirectories(directory)
        val temporary = Files.createTempFile(directory, "${platform.id}-", ".tmp")
        try {
            Files.write(temporary, encrypted)
            try {
                Files.move(temporary, file(platform), ATOMIC_MOVE, REPLACE_EXISTING)
            } catch (_: AtomicMoveNotSupportedException) {
                Files.move(temporary, file(platform), REPLACE_EXISTING)
            }
        } finally {
            Files.deleteIfExists(temporary)
        }
    }

    override fun clear(platform: ProviderPlatform) {
        Files.deleteIfExists(file(platform))
    }

    private fun file(platform: ProviderPlatform) = directory.resolve("${platform.id}.dpapi")
}
