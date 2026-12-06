package io.github.ling71671.robin.http

import io.github.ling71671.robin.imports.AlreadyCommitted
import io.github.ling71671.robin.imports.InvalidDecision
import java.net.URI
import org.slf4j.LoggerFactory
import org.springframework.beans.TypeMismatchException
import org.springframework.dao.DataAccessException
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.HttpMediaTypeNotSupportedException
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.MissingServletRequestParameterException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.context.request.WebRequest
import org.springframework.web.method.annotation.HandlerMethodValidationException
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler
import org.springframework.web.servlet.resource.NoResourceFoundException
import tools.jackson.databind.exc.MismatchedInputException
import tools.jackson.databind.exc.UnrecognizedPropertyException

// Match Kotlin's trim rules so a validated field cannot become empty when stored.
internal const val NON_BLANK_TEXT = "(?s).*[^\\p{javaWhitespace}\\p{javaSpaceChar}].*"

internal class StalePreview : RuntimeException()
internal class InvalidTrackPair : RuntimeException()

class LocalResourceNotFoundException(override val message: String) : RuntimeException(message)

/** One entry of the `errors` array in a problem response: the offending field and how to fix it. */
data class FieldValidationError(val field: String, val message: String)

/**
 * Turns framework and application failures into RFC 9457 problem details with the
 * `urn:robin:problem:*` types and `application/problem+json` content type from the contract.
 */
@RestControllerAdvice
class ApiExceptionHandler : ResponseEntityExceptionHandler() {

    private val log = LoggerFactory.getLogger(javaClass)

    override fun handleMethodArgumentNotValid(
        ex: MethodArgumentNotValidException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> {
        val errors = ex.bindingResult.fieldErrors.map { error ->
            FieldValidationError(error.field, error.defaultMessage ?: "Check the supplied value.")
        }
        return problem(HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid request", "Check the supplied fields.", errors)
    }

    override fun handleHttpMessageNotReadable(
        ex: HttpMessageNotReadableException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> {
        val fieldError = when (val cause = ex.cause) {
            is UnrecognizedPropertyException -> FieldValidationError(cause.propertyName, "Remove this unknown field.")
            is MismatchedInputException -> {
                val field = cause.path.lastOrNull()?.propertyName
                when {
                    field === null -> null
                    cause.targetType == String::class.java -> FieldValidationError(field, "Enter a text value.")
                    cause.targetType == Boolean::class.javaObjectType || cause.targetType == Boolean::class.javaPrimitiveType ->
                        FieldValidationError(field, "Choose true or false.")
                    else -> null
                }
            }
            else -> null
        }
        return if (fieldError != null) {
            problem(
                HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid request", "Check the supplied fields.",
                listOf(fieldError),
            )
        } else {
            problem(HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid request", "The request body must be valid JSON.")
        }
    }

    override fun handleHandlerMethodValidationException(
        ex: HandlerMethodValidationException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> {
        val errors = ex.parameterValidationResults.flatMap { result ->
            val field = result.methodParameter.parameterName ?: "parameter"
            result.resolvableErrors.map { FieldValidationError(field, it.defaultMessage ?: "Check the supplied value.") }
        }
        return problem(HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid request", "Check the supplied fields.", errors)
    }

    override fun handleTypeMismatch(
        ex: TypeMismatchException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> {
        val name = (ex as? MethodArgumentTypeMismatchException)?.name ?: "parameter"
        val message = when (name) {
            "limit" -> "Choose a whole number from 1 to 100."
            "offset" -> "Choose a whole number of 0 or more."
            "id", "duplicateId" -> "Use a track ID from the library."
            "playlistId", "itemId" -> "Enter a UUID."
            else -> "Choose a whole number."
        }
        return problem(
            HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid request", "Check the supplied fields.",
            listOf(FieldValidationError(name, message)),
        )
    }

    override fun handleMissingServletRequestParameter(
        ex: MissingServletRequestParameterException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> = problem(
        HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid request", "Check the supplied fields.",
        listOf(FieldValidationError(ex.parameterName, "Supply this parameter.")),
    )

    override fun handleHttpMediaTypeNotSupported(
        ex: HttpMediaTypeNotSupportedException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> = problem(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE, ProblemTypes.UNSUPPORTED_MEDIA_TYPE,
        "Unsupported media type", "Send the request body as application/json.",
    )

    override fun handleNoResourceFoundException(
        ex: NoResourceFoundException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> = problem(HttpStatus.NOT_FOUND, ProblemTypes.NOT_FOUND, "Not found", "The requested resource does not exist.")

    @ExceptionHandler(LocalResourceNotFoundException::class)
    fun handleLocalResourceNotFound(ex: LocalResourceNotFoundException): ResponseEntity<Any> =
        problem(HttpStatus.NOT_FOUND, ProblemTypes.NOT_FOUND, "Not found", ex.message)

    @ExceptionHandler(InvalidTrackPair::class)
    fun handleInvalidTrackPair(): ResponseEntity<Any> =
        problem(HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid track pair", "Select two different tracks.")

    @ExceptionHandler(StalePreview::class)
    fun handleStalePreview(): ResponseEntity<Any> =
        problem(HttpStatus.CONFLICT, "urn:robin:problem:stale-preview", "Stale preview", "Refresh the preview and review the changes again.")

    @ExceptionHandler(AlreadyCommitted::class)
    fun handleAlreadyCommitted(): ResponseEntity<Any> =
        problem(HttpStatus.CONFLICT, "urn:robin:problem:import-already-committed", "Import already committed",
            "This preview was committed with different decisions.")

    @ExceptionHandler(InvalidDecision::class)
    internal fun handleInvalidDecision(ex: InvalidDecision): ResponseEntity<Any> =
        problem(HttpStatus.BAD_REQUEST, ProblemTypes.INVALID_REQUEST, "Invalid import decision", ex.message)

    /** SQLite is locked, busy or unreadable: the library is there but cannot be used right now. */
    @ExceptionHandler(DataAccessException::class)
    fun handleLibraryUnavailable(ex: DataAccessException, request: WebRequest): ResponseEntity<Any> {
        log.warn("The local library rejected a request: {}", ex.mostSpecificCause.message)
        return problem(
            HttpStatus.SERVICE_UNAVAILABLE, ProblemTypes.LIBRARY_UNAVAILABLE,
            "Library unavailable", "The local library is temporarily unavailable.",
        )
    }

    @ExceptionHandler(Exception::class)
    fun handleUnexpected(ex: Exception, request: WebRequest): ResponseEntity<Any> {
        log.error("Unexpected error while handling {}", request.getDescription(false), ex)
        return problem(HttpStatus.INTERNAL_SERVER_ERROR, ProblemTypes.INTERNAL_ERROR, "Internal error", "Robin could not complete the request.")
    }

    private fun problem(
        status: HttpStatus,
        type: String,
        title: String,
        detail: String,
        errors: List<FieldValidationError> = emptyList(),
    ): ResponseEntity<Any> {
        val body = ProblemDetail.forStatusAndDetail(status, detail).apply {
            this.type = URI.create(type)
            this.title = title
            if (errors.isNotEmpty()) setProperty("errors", errors)
        }
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_PROBLEM_JSON).body(body)
    }
}
