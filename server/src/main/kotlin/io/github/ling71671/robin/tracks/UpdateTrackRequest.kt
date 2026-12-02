package io.github.ling71671.robin.tracks

import io.github.ling71671.robin.http.NON_BLANK_TEXT
import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Pattern
import org.hibernate.validator.constraints.CodePointLength

/**
 * Body of `PUT /api/v1/tracks/{id}`.
 *
 * The editable text fields follow the same rules as a creation: required,
 * non-blank and at most 200 characters. Nullable so a missing or `null` field
 * is reported as a field error instead of a malformed body.
 */
data class UpdateTrackRequest(
    @field:NotNull(message = "Enter a non-blank title.")
    @field:Pattern(regexp = NON_BLANK_TEXT, message = "Enter a non-blank title.")
    @field:CodePointLength(max = 200, message = "Use at most 200 characters.")
    val title: String?,

    @field:NotNull(message = "Enter a non-blank artist.")
    @field:Pattern(regexp = NON_BLANK_TEXT, message = "Enter a non-blank artist.")
    @field:CodePointLength(max = 200, message = "Use at most 200 characters.")
    val artist: String?,
)