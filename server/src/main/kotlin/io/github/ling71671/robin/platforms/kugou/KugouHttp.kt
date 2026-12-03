package io.github.ling71671.robin.platforms.kugou

import io.github.ling71671.robin.platforms.ProviderSignInRequired
import io.github.ling71671.robin.platforms.ProviderUnavailable
import java.math.BigInteger
import java.net.URI
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.security.MessageDigest
import java.time.Duration
import java.time.Instant
import java.util.HexFormat
import java.util.UUID
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

internal val json = JsonMapper.builder().build()
private const val QR_PAGE = "https://h5.kugou.com/apps/loginQRCode/html/index.html"
internal fun qrContent(key: String) = "$QR_PAGE?qrcode=$key"

internal enum class Operation(val path: String, val router: String? = null) {
    KEY("/v2/qrcode"), POLL("/v2/get_userinfo_qrcode"),
    LIST("/v7/get_all_list", "cloudlist.service.kugou.com"),
    DETAIL("/v3/get_list_info", "pubsongs.kugou.com"),
    TRACKS("/v4/get_list_all_file_v3", "cloudlist.service.kugou.com"),
}

internal fun interface KugouTransport {
    fun read(op: Operation, args: Map<String, Any>, credential: KugouCredential?): JsonNode
}

internal fun signature(web: Boolean, params: Map<String, String>, body: String): String {
    val salt = if (web) "NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt" else "OIlwieks28dk2k092lksi2UIkp"
    val entries = params.entries.map { (key, value) -> "$key=$value" }
    val canonical = if (web) entries.sorted().joinToString("") else
        params.toSortedMap().entries.joinToString("") { (key, value) -> "$key=$value" }
    return HexFormat.of().formatHex(MessageDigest.getInstance("MD5").digest((salt + canonical + body + salt).toByteArray()))
}

internal class KugouHttp(
    private val loginOrigin: URI = URI.create("https://login-user.kugou.com"),
    private val gatewayOrigin: URI = URI.create("https://gateway.kugou.com"),
) : KugouTransport, AutoCloseable {
    private val client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build()
    private val mid = BigInteger(1, MessageDigest.getInstance("MD5").digest(UUID.randomUUID().toString().toByteArray())).toString()
    private val dev = UUID.randomUUID().toString().replace("-", "").take(10).uppercase()

    override fun read(op: Operation, args: Map<String, Any>, credential: KugouCredential?): JsonNode {
        val web = op.router == null
        val params = mutableMapOf("dfid" to "-", "mid" to mid, "uuid" to "-", "appid" to "1005",
            "clientver" to "20489", "clienttime" to Instant.now().epochSecond.toString())
        credential?.let { params.putAll(mapOf("userid" to it.userId, "token" to it.token)) }
        when (op) {
            Operation.KEY -> params.putAll(mapOf("appid" to "1001", "type" to "1", "plat" to "4",
                "srcappid" to "2919", "qrcode_txt" to "$QR_PAGE?appid=1005&"))
            Operation.POLL -> params.putAll(mapOf("plat" to "4", "srcappid" to "2919", "dev" to dev, "qrcode" to args.getValue("qrcode").toString()))
            Operation.LIST -> params["plat"] = "1"
            else -> Unit
        }
        val body = if (web) "" else json.writeValueAsString(args + mapOf("userid" to credential!!.userId, "token" to credential.token))
        params["signature"] = signature(web, params, body)
        val query = params.entries.joinToString("&") { (k, v) -> k + "=" + URLEncoder.encode(v, Charsets.UTF_8) }
        val origin = if (web) loginOrigin else gatewayOrigin
        val request = HttpRequest.newBuilder(origin.resolve(op.path + "?" + query))
            .timeout(Duration.ofSeconds(10)).header("dfid", "-").header("mid", mid)
            .header("clienttime", params.getValue("clienttime"))
            .header("kg-rc", "1").header("kg-rec", "1").header("kg-thash", "5d816a0")
            .header("kg-rf", "B9EDA08A64250DEFFBCADDEE00F8F25F")
            .header("User-Agent", "Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi")
        if (!web) request.header("x-router", op.router).header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body))
        try {
            val reply = client.send(request.build(), HttpResponse.BodyHandlers.ofByteArray())
            if (reply.headers().firstValue("ssa-code").isPresent) throw ProviderUnavailable()
            if (reply.statusCode() == 401 && op != Operation.KEY) throw ProviderSignInRequired()
            if (reply.statusCode() != 200) throw ProviderUnavailable()
            val root = json.readTree(reply.body())
            val error = root.path("error_code")
            if (!web && error.count() == 20018) throw ProviderSignInRequired()
            if (root.path("status").count() != 1 || (!error.isMissingNode && error.count() != 0)) throw ProviderUnavailable()
            return root.path("data")
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw ProviderUnavailable()
        } catch (_: java.io.IOException) {
            throw ProviderUnavailable()
        } catch (_: tools.jackson.core.JacksonException) {
            throw ProviderUnavailable()
        }
    }

    override fun close() = client.close()
}
