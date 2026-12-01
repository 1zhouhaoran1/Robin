package io.github.ling71671.robin.platforms.netease

import java.math.BigInteger
import java.net.URI
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.interfaces.RSAPublicKey
import java.security.spec.X509EncodedKeySpec
import java.time.Duration
import java.util.Base64
import java.util.HexFormat
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

internal class NetEaseUnavailable : RuntimeException()
internal class NetEaseSignInRequired : RuntimeException()
internal class NetEasePlaylistNotFound : RuntimeException()

internal enum class NetEaseEndpoint(val path: String, val web: Boolean = false) {
    QR_KEY("/api/login/qrcode/unikey"),
    QR_CHECK("/api/login/qrcode/client/login"),
    ACCOUNT("/api/w/nuser/account/get", web = true),
    PLAYLISTS("/api/user/playlist", web = true),
    PLAYLIST_DETAIL("/api/v6/playlist/detail"),
    SONG_DETAIL("/api/v3/song/detail"),
}

internal class NetEaseReply(val body: JsonNode, val setCookies: List<String> = emptyList()) {
    val code: Int get() = body.path("code").asInt()
}

internal fun interface NetEaseTransport {
    fun post(endpoint: NetEaseEndpoint, parameters: Map<String, Any>, credential: NetEaseCredential?): NetEaseReply
}

/** NetEase's WEAPI/EAPI wire format, based on API Enhanced v4.41.1 (see META-INF notice). */
internal class NetEaseHttp(
    private val json: JsonMapper = JsonMapper.builder().build(),
    private val http: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5))
        .followRedirects(HttpClient.Redirect.NEVER)
        .version(HttpClient.Version.HTTP_1_1)
        .build(),
) : NetEaseTransport {
    private val random = SecureRandom()
    private val anonymousId = HEX.formatHex(ByteArray(32).also(random::nextBytes))
    @Volatile
    private var deviceCookie: String? = null

    override fun post(
        endpoint: NetEaseEndpoint,
        parameters: Map<String, Any>,
        credential: NetEaseCredential?,
    ): NetEaseReply {
        val web = endpoint.web
        val cookies = mutableMapOf(
            "os" to "pc",
            "appver" to "3.1.17.204416",
            "osver" to "Microsoft-Windows-10-Professional-build-19045-64bit",
            "channel" to "netease",
        )
        credential?.cookies?.let(cookies::putAll)
        val csrf = cookies["__csrf"].orEmpty()
        cookies["__csrf"] = csrf
        deviceCookie?.let { cookies.putIfAbsent("NMTID", it) }

        val data = parameters.toMutableMap()
        data["e_r"] = false
        if (web) {
            data["csrf_token"] = csrf
            cookies["_ntes_nuid"] = anonymousId
            cookies["__remember_me"] = "true"
        } else {
            cookies["requestId"] = System.currentTimeMillis().toString() + "_" + random.nextInt(1000).toString().padStart(4, '0')
            cookies["resolution"] = "1920x1080"
            cookies["versioncode"] = "140"
            cookies["mobilename"] = ""
            cookies["buildver"] = (System.currentTimeMillis() / 1000).toString()
            data["header"] = cookies
        }
        val text = json.writeValueAsString(data)
        val form = if (web) webForm(text) else desktopForm(endpoint.path, text)
        val base = if (web) "https://music.163.com/weapi/" else "https://interfacepc.music.163.com/eapi/"
        val request = HttpRequest.newBuilder(URI.create(base + endpoint.path.removePrefix("/api/")))
            .timeout(Duration.ofSeconds(12))
            .header("Content-Type", "application/x-www-form-urlencoded")
            .header("Accept", "application/json")
            .header("Referer", "https://music.163.com/")
            .header("User-Agent", if (web) WEB_AGENT else DESKTOP_AGENT)
            .header("Cookie", cookies.entries.joinToString("; ") { (key, value) -> "$key=" + formValue(value) })
            .POST(HttpRequest.BodyPublishers.ofString(form))
            .build()
        val response = try {
            http.send(request, HttpResponse.BodyHandlers.ofString())
        } catch (_: java.io.IOException) {
            throw NetEaseUnavailable()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw NetEaseUnavailable()
        }
        if (credential != null && response.statusCode() in listOf(401, 403)) throw NetEaseSignInRequired()
        if (response.statusCode() != 200) throw NetEaseUnavailable()
        val body = try {
            json.readTree(response.body())
        } catch (_: tools.jackson.core.JacksonException) {
            throw NetEaseUnavailable()
        }
        if (!body.isObject) throw NetEaseUnavailable()
        val setCookies = response.headers().allValues("Set-Cookie")
        NetEaseCredential.extract(setCookies)["NMTID"]?.let { deviceCookie = it }
        return NetEaseReply(body, setCookies)
    }

    private fun webForm(text: String): String {
        val secret = buildString { repeat(16) { append(ALPHABET[random.nextInt(ALPHABET.length)]) } }
        val inner = Base64.getEncoder().encodeToString(encrypt(text, WEB_KEY, "CBC"))
        val params = Base64.getEncoder().encodeToString(encrypt(inner, secret, "CBC"))
        val rsa = BigInteger(1, secret.reversed().toByteArray()).modPow(PUBLIC_KEY.publicExponent, PUBLIC_KEY.modulus)
        return "params=" + formValue(params) + "&encSecKey=" + rsa.toString(16).padStart(256, '0')
    }

    private fun desktopForm(path: String, text: String): String {
        val digest = MessageDigest.getInstance("MD5").digest(("nobody" + path + "use" + text + "md5forencrypt").toByteArray())
        val payload = "$path-36cd479b6b5-$text-36cd479b6b5-" + HEX.formatHex(digest)
        return "params=" + HEX.withUpperCase().formatHex(encrypt(payload, DESKTOP_KEY, "ECB"))
    }

    private fun encrypt(text: String, key: String, mode: String): ByteArray {
        val cipher = Cipher.getInstance("AES/$mode/PKCS5Padding")
        val aesKey = SecretKeySpec(key.toByteArray(), "AES")
        if (mode == "CBC") {
            cipher.init(Cipher.ENCRYPT_MODE, aesKey, IvParameterSpec(WEB_IV.toByteArray()))
        } else {
            cipher.init(Cipher.ENCRYPT_MODE, aesKey)
        }
        return cipher.doFinal(text.toByteArray())
    }

    private companion object {
        val HEX: HexFormat = HexFormat.of()
        const val WEB_IV = "0102030405060708"
        const val WEB_KEY = "0CoJUm6Qyw8W8jud"
        const val DESKTOP_KEY = "e82ckenh8dichen8"
        const val ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
        const val WEB_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"
        const val DESKTOP_AGENT = "NeteaseMusic 9.0.90/5038 (iPhone; iOS 16.2; zh_CN)"
        val PUBLIC_KEY: RSAPublicKey = KeyFactory.getInstance("RSA").generatePublic(
            X509EncodedKeySpec(Base64.getDecoder().decode(
                "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ37BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvaklV8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44oncaTWz7OBGLbCiK45wIDAQAB"
            )),
        ) as RSAPublicKey
    }
}

internal fun formValue(value: String): String = URLEncoder.encode(value, Charsets.UTF_8).replace("+", "%20")
