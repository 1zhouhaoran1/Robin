package io.github.ling71671.robin.platforms.kugou

import com.sun.net.httpserver.HttpServer
import io.github.ling71671.robin.platforms.*
import java.net.InetSocketAddress
import java.net.URI
import java.net.URLDecoder
import kotlin.test.*

class KugouHttpTest {
    @Test
    fun signsExactBodyAndRoutesAuthenticatedReadsWithoutFollowingRedirects() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        var status = 200
        var envelope = """{"status":1,"error_code":0,"data":{"list_count":1}}"""
        val seen = java.util.concurrent.LinkedBlockingQueue<Pair<String, String>>()
        server.createContext("/") { exchange ->
            exchange.use {
                val params = it.requestURI.rawQuery.split('&').associate { entry ->
                    entry.substringBefore('=') to URLDecoder.decode(entry.substringAfter('='), Charsets.UTF_8)
                }
                val body = it.requestBody.readAllBytes().decodeToString()
                val web = it.requestMethod == "GET"
                val signed = signature(web, params - "signature", body) == params["signature"]
                val router = it.requestHeaders.getFirst("x-router") ?: ""
                seen.add((it.requestURI.path + " " + router + " " + signed) to body)
                val bytes = envelope.toByteArray()
                it.sendResponseHeaders(status, bytes.size.toLong())
                it.responseBody.write(bytes)
            }
        }
        server.start()
        try {
            val origin = URI.create("http://127.0.0.1:" + server.address.port)
            KugouHttp(origin, origin).use { http ->
                http.read(Operation.KEY, emptyMap(), null)
                assertEquals("/v2/qrcode  true" to "", seen.remove())
                val credential = KugouCredential("42", "synthetic+/&=")
                http.read(Operation.LIST, mapOf("page" to 1), credential)
                val request = seen.remove()
                assertEquals("/v7/get_all_list cloudlist.service.kugou.com true", request.first)
                assertEquals(credential.token, json.readTree(request.second).path("token").asString())
                envelope = """{"status":0,"error_code":20018}"""
                assertFailsWith<ProviderSignInRequired> { http.read(Operation.LIST, emptyMap(), credential) }
                envelope = """{"status":0,"error_code":999}"""
                assertFailsWith<ProviderUnavailable> { http.read(Operation.LIST, emptyMap(), credential) }
                envelope = "malformed"
                assertFailsWith<ProviderUnavailable> { http.read(Operation.KEY, emptyMap(), null) }
                status = 401
                assertFailsWith<ProviderSignInRequired> { http.read(Operation.POLL, mapOf("qrcode" to "fixture"), null) }
                status = 302
                assertFailsWith<ProviderUnavailable> { http.read(Operation.KEY, emptyMap(), null) }
            }
        } finally { server.stop(0) }
    }
}
