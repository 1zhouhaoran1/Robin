package io.github.ling71671.robin.platforms

import com.sun.jna.platform.win32.Crypt32Util
import com.sun.jna.platform.win32.WinCrypt.CRYPTPROTECT_UI_FORBIDDEN
import io.github.ling71671.robin.platforms.netease.NetEaseCredential
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertNull
import org.junit.jupiter.api.condition.EnabledOnOs
import org.junit.jupiter.api.condition.OS
import org.junit.jupiter.api.io.TempDir

class ProviderCredentialStoreTest {
    @TempDir
    lateinit var directory: Path

    @Test
    @EnabledOnOs(OS.WINDOWS)
    fun opensLegacyNetEaseDpapiFileAndKeepsDifferentPlatformFormatsAcrossInstances() {
        val oldFormat = "MUSIC_U=fixture\n__csrf=fixture-csrf".encodeToByteArray()
        Files.write(directory.resolve("netease.dpapi"), Crypt32Util.cryptProtectData(oldFormat, CRYPTPROTECT_UI_FORBIDDEN))
        val binary = byteArrayOf(0, 9, -1)
        DpapiProviderCredentials(directory).save(ProviderPlatform.KUGOU, binary)
        val restarted = DpapiProviderCredentials(directory)
        val restored = requireNotNull(restarted.read(ProviderPlatform.NETEASE))
        val decoded = requireNotNull(NetEaseCredential.decode(restored))
        assertContentEquals(oldFormat, decoded.encode())
        assertContentEquals(binary, restarted.read(ProviderPlatform.KUGOU))
        restarted.clear(ProviderPlatform.NETEASE)
        assertNull(restarted.read(ProviderPlatform.NETEASE))
        assertContentEquals(binary, restarted.read(ProviderPlatform.KUGOU))
        assertNull(restarted.read(ProviderPlatform.QQ_MUSIC))
    }
}
