package io.github.ling71671.robin.playlists

import io.github.ling71671.robin.http.NON_BLANK_TEXT
import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Pattern
import org.hibernate.validator.constraints.CodePointLength

internal const val UUID_PATTERN = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"

data class PlaylistNameRequest(
    @field:NotNull(message = "Enter a non-blank name.")
    @field:Pattern(regexp = NON_BLANK_TEXT, message = "Enter a non-blank name.")
    @field:CodePointLength(max = 200, message = "Use at most 200 characters.")
    val name: String?,
)

data class AddPlaylistItemRequest(
    @field:NotNull(message = "Supply the track ID.")
    @field:Pattern(regexp = UUID_PATTERN, message = "Enter a UUID.")
    val trackId: String?,
)
