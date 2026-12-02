package io.github.ling71671.robin.support

import io.github.ling71671.robin.RobinApplication
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpHeaders
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Path
import org.springframework.boot.SpringApplication
import org.springframework.context.ConfigurableApplicationContext
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

/** Starts the service the way the CLI will: random loopback port, explicit library path and token. */
object TestApplications {

    fun start(
        libraryPath: Path,
        token: String? = "test-token",
        flywayTarget: String? = null,
    ): ConfigurableApplicationContext =
        SpringApplication(RobinApplication::class.java).run(
            *listOfNotNull(
                "--spring.main.banner-mode=off",
                "--server.port=0",
                "--robin.library-path=$libraryPath",
                token?.let { "--robin.local-api.token=$it" },
                flywayTarget?.let { "--spring.flyway.target=$it" },
                "--logging.level.root=WARN",
            ).toTypedArray(),
        )

    fun port(context: ConfigurableApplicationContext): Int =
        requireNotNull(context.environment.getProperty("local.server.port", Int::class.java)) { "service did not bind a port" }
}

data class TestResponse(val status: Int, val headers: HttpHeaders, val body: String) {
    fun header(name: String): String? = headers.firstValue(name).orElse(null)

    val json: JsonNode get() = JsonMapper().readTree(body)
}

/** Thin loopback HTTP client so tests control headers and raw bodies exactly. */
class LocalApiTestClient(port: Int, private val token: String? = "test-token") {

    private val base = "http://127.0.0.1:$port/api/v1"
    private val http = HttpClient.newHttpClient()

    fun get(path: String, auth: String? = token): TestResponse = send("GET", path, null, null, auth)

    fun post(path: String, body: String, contentType: String? = "application/json", auth: String? = token): TestResponse =
        send("POST", path, body, contentType, auth)

    fun put(path: String, body: String, contentType: String? = "application/json", auth: String? = token): TestResponse =
        send("PUT", path, body, contentType, auth)

    fun delete(path: String, auth: String? = token): TestResponse = send("DELETE", path, null, null, auth)

    fun patch(path: String, body: String): TestResponse = send("PATCH", path, body, "application/json", token)

    private fun send(method: String, path: String, body: String?, contentType: String?, auth: String?): TestResponse {
        val publisher = if (body != null) HttpRequest.BodyPublishers.ofString(body) else HttpRequest.BodyPublishers.noBody()
        val builder = HttpRequest.newBuilder(URI.create("$base$path")).method(method, publisher)
        if (contentType != null && body != null) builder.header("Content-Type", contentType)
        if (auth != null) builder.header("Authorization", "Bearer $auth")
        val response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString())
        return TestResponse(response.statusCode(), response.headers(), response.body())
    }
}
