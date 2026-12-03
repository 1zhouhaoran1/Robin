package io.github.ling71671.robin.platforms.qqmusic

import io.github.ling71671.robin.platforms.ProviderUnavailable
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

internal enum class QqOperation(val module: String, val method: String) {
    QR("music.login.LoginServer", "CreateQRCode"),
    LOGIN("music.login.LoginServer", "Login"),
    ACCOUNT("music.UserInfo.userInfoServer", "GetLoginUserInfo"),
    CREATED("music.musicasset.PlaylistBaseRead", "GetPlaylistByUin"),
    COLLECTED("music.musicasset.PlaylistFavRead", "CgiGetPlaylistFavInfo"),
    TRACKS("music.srfDissInfo.DissInfo", "CgiGetDiss"),
}

internal fun interface QqMusicTransport {
    fun request(operation: QqOperation, parameters: Map<String, Any>, credential: QqMusicCredential?): JsonNode
}

internal class QqCgiError(val code: Int) : RuntimeException() {
    val invalidCredential: Boolean get() = isCredentialRejection(code)
    val rejectedLogin: Boolean get() = invalidCredential || code in setOf(20261, 20271, 20272, 20274, 20277, 20278, 20279, 20450)
}

internal fun isCredentialRejection(code: Int): Boolean = code in setOf(1000, 104400, 104401)

internal class QqMusicHttp(
    private val mapper: JsonMapper = JsonMapper(),
    private val send: (HttpRequest) -> JsonNode = defaultTransport(mapper),
) : QqMusicTransport {
    override fun request(operation: QqOperation, parameters: Map<String, Any>, credential: QqMusicCredential?): JsonNode {
        val comm = mutableMapOf(
            "ct" to if (operation == QqOperation.QR) "23" else "11",
            "cv" to if (operation == QqOperation.QR) "0" else VERSION.toString(),
            "v" to VERSION.toString(),
            "chid" to "10003505",
            "tmeAppID" to "qqmusic",
        )
        if (credential != null) {
            comm["qq"] = credential.musicId.toString()
            comm["authst"] = credential.musicKey
            comm["tmeLoginType"] = credential.loginType.toString()
        }
        if (operation == QqOperation.LOGIN) comm["tmeLoginType"] = "6"
        val body = mapOf("comm" to comm, "req_0" to mapOf(
            "module" to operation.module, "method" to operation.method, "param" to parameters,
        ))
        val request = HttpRequest.newBuilder(URI.create("https://u.y.qq.com/cgi-bin/musicu.fcg"))
            .timeout(Duration.ofSeconds(10))
            .header("Content-Type", "application/json")
            .header("User-Agent", "QQMusic $VERSION(android 14)")
            .POST(HttpRequest.BodyPublishers.ofByteArray(mapper.writeValueAsBytes(body)))
            .build()
        val envelope = try {
            send(request)
        } catch (_: IOException) {
            throw ProviderUnavailable()
        } catch (_: JacksonException) {
            throw ProviderUnavailable()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw ProviderUnavailable()
        }
        checkCode(envelope)
        val reply = envelope.path("req_0")
        checkCode(reply)
        val data = reply.path("data").takeIf { it.isObject } ?: throw ProviderUnavailable()
        if (operation == QqOperation.ACCOUNT && !reply.has("code") && !data.has("code")) throw ProviderUnavailable()
        return data
    }

    private fun checkCode(node: JsonNode) {
        val field = node.path("code")
        val code = if (field.isIntegralNumber) field.qqCount() else null
        if (!node.isObject || (code == null && !field.isMissingNode)) throw ProviderUnavailable()
        if (code != null && code != 0) throw QqCgiError(code)
    }

    companion object {
        const val VERSION = 20_090_008

        private fun defaultTransport(mapper: JsonMapper): (HttpRequest) -> JsonNode {
            val client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build()
            return { request ->
                val response = client.send(request, HttpResponse.BodyHandlers.ofByteArray())
                val bytes = response.body()
                try {
                    if (response.statusCode() != 200) throw ProviderUnavailable()
                    mapper.readTree(bytes)
                } finally {
                    bytes.fill(0)
                }
            }
        }
    }
}
