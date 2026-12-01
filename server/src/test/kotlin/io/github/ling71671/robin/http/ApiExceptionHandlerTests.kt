package io.github.ling71671.robin.http

import org.springframework.dao.DataAccessResourceFailureException
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.web.context.request.ServletWebRequest
import kotlin.test.Test
import kotlin.test.assertEquals

/** Covers the two problem responses that cannot be provoked through the real API without fault injection. */
class ApiExceptionHandlerTests {

    private val handler = ApiExceptionHandler()
    private val request = ServletWebRequest(MockHttpServletRequest())

    @Test
    fun `a data access failure becomes 503 library unavailable`() {
        val response = handler.handleLibraryUnavailable(DataAccessResourceFailureException("database is locked"), request)

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, response.statusCode)
        assertEquals(MediaType.APPLICATION_PROBLEM_JSON, response.headers.contentType)
        val body = response.body as org.springframework.http.ProblemDetail
        assertEquals(ProblemTypes.LIBRARY_UNAVAILABLE, body.type.toString())
        assertEquals("The local library is temporarily unavailable.", body.detail)
    }

    @Test
    fun `an unexpected failure becomes 500 internal error without leaking the exception`() {
        val response = handler.handleUnexpected(IllegalStateException("secret internals"), request)

        assertEquals(HttpStatus.INTERNAL_SERVER_ERROR, response.statusCode)
        val body = response.body as org.springframework.http.ProblemDetail
        assertEquals(ProblemTypes.INTERNAL_ERROR, body.type.toString())
        assertEquals("Robin could not complete the request.", body.detail)
    }
}
