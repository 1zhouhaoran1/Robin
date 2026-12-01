package io.github.ling71671.robin.bootstrap

import io.github.ling71671.robin.http.ProblemTypes
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import java.security.MessageDigest
import org.springframework.beans.factory.annotation.Value
import org.springframework.core.annotation.Order
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.web.util.ServletRequestPathUtils
import org.springframework.web.util.pattern.PathPatternParser
import tools.jackson.databind.json.JsonMapper

/**
 * Requires the per-launch token on every request below `/api`.
 *
 * The CLI generates the token when it starts the service and configures it through
 * `robin.local-api.token`. The service refuses to start without a token so the local
 * API is never exposed without authentication. The token is compared in constant time.
 */
@Component
@Order(1)
class LocalApiTokenFilter(
    @Value("\${robin.local-api.token:}") private val configuredToken: String,
    private val jsonMapper: JsonMapper,
) : OncePerRequestFilter() {

    private val apiPath = PathPatternParser.defaultInstance.parse("/api/**")

    override fun initFilterBean() {
        if (configuredToken.isBlank()) {
            throw IllegalStateException(
                "robin.local-api.token must be set: the CLI passes a per-launch token when it starts the service.",
            )
        }
    }

    override fun shouldNotFilter(request: HttpServletRequest): Boolean {
        // Match the same parsed path Spring MVC uses for controller routing.
        val path = ServletRequestPathUtils.parse(request).pathWithinApplication()
        return !apiPath.matches(path)
    }

    override fun doFilterInternal(request: HttpServletRequest, response: HttpServletResponse, chain: FilterChain) {
        val presented = bearerToken(request.getHeader("Authorization"))
        if (presented == null || !MessageDigest.isEqual(
                presented.toByteArray(Charsets.UTF_8),
                configuredToken.toByteArray(Charsets.UTF_8),
            )
        ) {
            response.status = HttpStatus.UNAUTHORIZED.value()
            response.contentType = MediaType.APPLICATION_PROBLEM_JSON_VALUE
            response.setHeader("WWW-Authenticate", "Bearer")
            response.characterEncoding = "UTF-8"
            response.writer.use { it.write(jsonMapper.writeValueAsString(unauthorized())) }
            return
        }
        chain.doFilter(request, response)
    }

    private fun bearerToken(header: String?): String? {
        if (header.isNullOrBlank()) return null
        val scheme = header.substringBefore(' ', missingDelimiterValue = "")
        val token = header.substringAfter(' ', missingDelimiterValue = "").trim()
        return token.takeIf { it.isNotEmpty() && scheme.equals("bearer", ignoreCase = true) }
    }

    private fun unauthorized(): ProblemDetail = ProblemDetail.forStatusAndDetail(
        HttpStatus.UNAUTHORIZED,
        "Use the token generated for this Robin session.",
    ).apply {
        type = java.net.URI.create(ProblemTypes.UNAUTHORIZED)
        title = "Unauthorized"
    }
}
