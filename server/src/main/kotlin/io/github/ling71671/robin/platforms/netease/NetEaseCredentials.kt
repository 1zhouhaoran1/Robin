package io.github.ling71671.robin.platforms.netease

import com.sun.jna.platform.win32.Crypt32Util
import com.sun.jna.platform.win32.WinCrypt.CRYPTPROTECT_UI_FORBIDDEN
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING

internal class NetEaseCredential private constructor(val cookies: Map<String, String>) {
    fun encode(): ByteArray = cookies.entries.joinToString("\n") { (name, value) -> "$name=$value" }.toByteArray()

    companion object {
        private val allowed = setOf("MUSIC_U", "__csrf", "NMTID")
        private val cookieValue = Regex("[\\x21\\x23-\\x2B\\x2D-\\x3A\\x3C-\\x5B\\x5D-\\x7E]{1,4096}")

        fun extract(setCookies: List<String>): Map<String, String> = buildMap {
            for (entry in setCookies) {
                val pair = entry.substringBefore(';').trim()
                val name = pair.substringBefore('=')
                val value = pair.substringAfter('=', "")
                if (name in allowed && cookieValue.matches(value)) put(name, value)
            }
        }

        fun fromCookies(setCookies: List<String>): NetEaseCredential? {
            val cookies = extract(setCookies)
            return if ("MUSIC_U" in cookies) NetEaseCredential(cookies) else null
        }
    }
}

internal interface NetEaseCredentialStore {
    fun read(): NetEaseCredential?
    fun save(credential: NetEaseCredential)
    fun clear()
}

internal class MemoryNetEaseCredentials : NetEaseCredentialStore {
    private var credential: NetEaseCredential? = null
    override fun read(): NetEaseCredential? = credential
    override fun save(credential: NetEaseCredential) { this.credential = credential }
    override fun clear() { credential = null }
}

internal class DpapiNetEaseCredentials(private val file: Path) : NetEaseCredentialStore {
    override fun read(): NetEaseCredential? {
        val encrypted = try {
            Files.readAllBytes(file)
        } catch (_: NoSuchFileException) {
            return null
        }
        val plaintext = Crypt32Util.cryptUnprotectData(encrypted, CRYPTPROTECT_UI_FORBIDDEN)
        return try {
            NetEaseCredential.fromCookies(plaintext.decodeToString().lineSequence().toList())
        } finally {
            plaintext.fill(0)
        }
    }

    override fun save(credential: NetEaseCredential) {
        val plaintext = credential.encode()
        val encrypted = try {
            Crypt32Util.cryptProtectData(plaintext, CRYPTPROTECT_UI_FORBIDDEN)
        } finally {
            plaintext.fill(0)
        }
        Files.createDirectories(file.parent)
        val temporary = Files.createTempFile(file.parent, "netease-", ".tmp")
        try {
            Files.write(temporary, encrypted)
            try {
                Files.move(temporary, file, ATOMIC_MOVE, REPLACE_EXISTING)
            } catch (_: AtomicMoveNotSupportedException) {
                Files.move(temporary, file, REPLACE_EXISTING)
            }
        } finally {
            Files.deleteIfExists(temporary)
        }
    }

    override fun clear() {
        Files.deleteIfExists(file)
    }
}
