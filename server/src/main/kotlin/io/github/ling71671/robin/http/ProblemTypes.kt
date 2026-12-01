package io.github.ling71671.robin.http

/** Stable problem types from the OpenAPI contract. Clients branch on these instead of on prose. */
object ProblemTypes {
    const val INVALID_REQUEST = "urn:robin:problem:invalid-request"
    const val UNAUTHORIZED = "urn:robin:problem:unauthorized"
    const val NOT_FOUND = "urn:robin:problem:not-found"
    const val UNSUPPORTED_MEDIA_TYPE = "urn:robin:problem:unsupported-media-type"
    const val LIBRARY_UNAVAILABLE = "urn:robin:problem:library-unavailable"
    const val INTERNAL_ERROR = "urn:robin:problem:internal-error"
}
