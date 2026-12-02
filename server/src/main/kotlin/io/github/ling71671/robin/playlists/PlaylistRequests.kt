package io.github.ling71671.robin.playlists

import io.github.ling71671.robin.http.NON_BLANK_TEXT
import io.github.ling71671.robin.http.UUID_PATTERN
import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Pattern
import org.hibernate.validator.constraints.CodePointLength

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
