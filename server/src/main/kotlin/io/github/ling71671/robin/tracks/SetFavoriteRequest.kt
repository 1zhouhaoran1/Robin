package io.github.ling71671.robin.tracks

import jakarta.validation.constraints.NotNull

/**
 * Body of `PUT /api/v1/tracks/{id}/favorite`.
 *
 * Nullable so a missing or `null` favorite is reported as a field error. The
 * JSON mapper rejects non-boolean values before validation runs.
 */
data class SetFavoriteRequest(
    @field:NotNull(message = "Choose true or false.")
    val favorite: Boolean?,
)