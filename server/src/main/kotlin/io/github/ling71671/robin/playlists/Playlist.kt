package io.github.ling71671.robin.playlists

import io.github.ling71671.robin.tracks.Track
import java.util.UUID

data class Playlist(val id: UUID, val name: String)

data class PlaylistList(val items: List<Playlist>)

/** The ID identifies an occurrence of a track, which may appear more than once. */
data class PlaylistItem(val id: UUID, val track: Track)

data class PlaylistItems(val items: List<PlaylistItem>)
