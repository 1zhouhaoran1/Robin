package io.github.ling71671.robin.platforms.qqmusic

import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import io.github.ling71671.robin.platforms.MusicProvider
import io.github.ling71671.robin.platforms.ProviderAccount
import io.github.ling71671.robin.platforms.ProviderAuthorization
import io.github.ling71671.robin.platforms.ProviderChallenge
import io.github.ling71671.robin.platforms.ProviderPlatform
import io.github.ling71671.robin.platforms.ProviderQrChallenge
import io.github.ling71671.robin.platforms.ProviderSignInRequired
import io.github.ling71671.robin.platforms.ProviderUnavailable
import java.io.IOException
import java.math.BigInteger
import java.time.Clock
import java.time.Duration
import java.util.Base64
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream

internal class QqMusicProvider(
    private val http: QqMusicTransport,
    private val mqtt: QqMqttTransport,
    private val credentialClock: Clock = Clock.systemUTC(),
) : MusicProvider<QqMusicCredential, QqMusicChallenge, QqMusicCredential> {
    override val platform = ProviderPlatform.QQ_MUSIC

    override fun decodeCredential(bytes: ByteArray) = QqMusicCredential.decode(bytes)
    override fun encodeCredential(credential: QqMusicCredential) = credential.encode()

    override fun verifyAccount(credential: QqMusicCredential): ProviderAccount<QqMusicCredential>? {
        if (credential.expiresAt?.let { credentialClock.instant().epochSecond >= it } == true) return null
        val profile = try {
            http.request(QqOperation.ACCOUNT, emptyMap(), credential)
        } catch (error: QqCgiError) {
            if (error.invalidCredential) return null
            throw ProviderUnavailable()
        }
        if (!profile.isObject) throw ProviderUnavailable()
        if (profile.has("code")) {
            val code = profile.path("code").qqCount() ?: throw ProviderUnavailable()
            if (isCredentialRejection(code)) return null
            if (code != 0) throw ProviderUnavailable()
        }
        // Login supplies the identity. A successful authenticated profile read verifies the credential,
        // and any reported identity must agree with the one returned by Login.
        for (record in listOf(profile, profile.path("userInfo"))) {
            for (field in listOf("musicid", "uin")) {
                if (record.has(field) && record.path(field).qqUnsigned() != credential.musicId) return null
            }
            if (record.has("encryptUin") && record.path("encryptUin").qqText() != credential.encryptedUin) return null
        }
        return ProviderAccount(credential.musicId.toString(), credential)
    }

    override fun startChallenge(clock: Clock): ProviderChallenge<QqMusicChallenge> {
        val expiresAt = clock.instant().plusSeconds(180)
        val response = try {
            http.request(QqOperation.QR, mapOf("tmeAppID" to "qqmusic", "ct" to 11, "cv" to QqMusicHttp.VERSION), null)
        } catch (_: QqCgiError) {
            throw ProviderUnavailable()
        }
        val id = response.path("qrcodeID").qqText()?.takeIf {
            it.length <= 256 && it.all { ch -> ch in '!'..'~' && ch !in "/+#" }
        } ?: throw ProviderUnavailable()
        val content = decodeQr(response.path("qrcode").qqText() ?: throw ProviderUnavailable())
        val state = QqMusicChallenge(id)
        try {
            state.attach(mqtt.subscribe(id, state::receive) { state.record(QqLoginEvent.Failed) },
                Duration.between(clock.instant(), expiresAt))
        } catch (error: RuntimeException) {
            state.close()
            throw error
        }
        return ProviderChallenge(ProviderQrChallenge(content, expiresAt), state, 1_500, 6_000)
    }

    override fun pollChallenge(challenge: QqMusicChallenge): ProviderAuthorization<QqMusicCredential> =
        when (val event = challenge.currentEvent()) {
            QqLoginEvent.Waiting -> ProviderAuthorization.WaitingForScan
            QqLoginEvent.Scanned -> ProviderAuthorization.WaitingForConfirmation
            QqLoginEvent.Rejected -> ProviderAuthorization.Rejected
            QqLoginEvent.Expired -> ProviderAuthorization.Expired
            QqLoginEvent.Failed -> ProviderAuthorization.Failed
            is QqLoginEvent.Cookies -> exchange(challenge.id, event)
        }

    private fun exchange(id: String, event: QqLoginEvent.Cookies): ProviderAuthorization<QqMusicCredential> {
        val response = try {
            http.request(QqOperation.LOGIN, mapOf(
                "musicid" to BigInteger(event.musicId.toString()), "qrCodeID" to id, "token" to event.key,
            ), null)
        } catch (error: QqCgiError) {
            return if (error.rejectedLogin) ProviderAuthorization.Rejected else ProviderAuthorization.Failed
        }
        if (response.has("code") && response.path("code").qqCount() != 0) return ProviderAuthorization.Failed
        val credential = QqMusicCredential.fromLogin(response) ?: return ProviderAuthorization.Failed
        if (credential.musicId != event.musicId) return ProviderAuthorization.Rejected
        return ProviderAuthorization.Authorized(credential)
    }

    override fun closeChallenge(challenge: QqMusicChallenge) = challenge.close()

    override fun playlists(account: ProviderAccount<QqMusicCredential>, checkSession: () -> Unit) =
        reader(account.context).list(checkSession)

    override fun tracks(account: ProviderAccount<QqMusicCredential>, playlistId: String, checkSession: () -> Unit) =
        reader(account.context).tracks(playlistId, checkSession)

    private fun reader(credential: QqMusicCredential) = QqOpenPlaylists(credential) { operation, parameters ->
        try {
            http.request(operation, parameters, credential)
        } catch (error: QqCgiError) {
            if (error.invalidCredential) throw ProviderSignInRequired()
            throw ProviderUnavailable()
        }
    }

    private fun decodeQr(encoded: String): String {
        if (encoded.length > 512_000) throw ProviderUnavailable()
        try {
            val png = Base64.getDecoder().decode(encoded.substringAfter(','))
            return MemoryCacheImageInputStream(png.inputStream()).use { input ->
                val reader = ImageIO.getImageReadersByFormatName("png").next()
                try {
                    reader.input = input
                    val width = reader.getWidth(0)
                    val height = reader.getHeight(0)
                    if (width !in 1..1024 || height !in 1..1024) throw ProviderUnavailable()
                    val pixels = reader.read(0).getRGB(0, 0, width, height, null, 0, width)
                    QRCodeReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(width, height, pixels))))
                        .text.takeIf(String::isNotBlank) ?: throw ProviderUnavailable()
                } finally {
                    reader.dispose()
                    png.fill(0)
                }
            }
        } catch (_: IllegalArgumentException) {
            throw ProviderUnavailable()
        } catch (_: IOException) {
            throw ProviderUnavailable()
        } catch (_: ReaderException) {
            throw ProviderUnavailable()
        }
    }
}
