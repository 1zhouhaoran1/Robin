package io.github.ling71671.robin.tracks

import io.github.ling71671.robin.http.NON_BLANK_TEXT
import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Pattern
import org.hibernate.validator.constraints.CodePointLength

/**
 * Body of `POST /api/v1/tracks`.
 *
 * Both fields are required, may hold at most 200 characters and must contain a
 * non-whitespace character. They are nullable so that a missing or `null` field is
 * reported as a field error instead of a malformed body.
 */
data class CreateTrackRequest(
    @field:NotNull(message = "Enter a non-blank title.")
    @field:Pattern(regexp = NON_BLANK_TEXT, message = "Enter a non-blank title.")
    @field:CodePointLength(max = 200, message = "Use at most 200 characters.")
    val title: String?,

    @field:NotNull(message = "Enter a non-blank artist.")
    @field:Pattern(regexp = NON_BLANK_TEXT, message = "Enter a non-blank artist.")
    @field:CodePointLength(max = 200, message = "Use at most 200 characters.")
    val artist: String?,
)
