package io.github.ling71671.robin.tracks

import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Size

/**
 * Body of `POST /api/v1/tracks`.
 *
 * Both fields are required, may hold at most 200 characters and must contain a
 * non-whitespace character. They are nullable so that a missing or `null` field is
 * reported as a field error instead of a malformed body.
 */
data class CreateTrackRequest(
    @field:NotBlank(message = "Enter a non-blank title.")
    @field:Size(max = 200, message = "Use at most 200 characters.")
    val title: String?,

    @field:NotBlank(message = "Enter a non-blank artist.")
    @field:Size(max = 200, message = "Use at most 200 characters.")
    val artist: String?,
)
