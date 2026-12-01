package io.github.ling71671.robin.tracks

import java.time.Instant
import java.util.UUID

/** A saved track as returned by the local API. */
data class Track(
    val id: UUID,
    val title: String,
    val artist: String,
    val favorite: Boolean,
    /** Time when the service stored the track, in UTC. */
    val createdAt: Instant,
)

/** One page of the library. `total` counts all tracks before paging. */
data class TrackPage(
    val items: List<Track>,
    val limit: Int,
    val offset: Int,
    val total: Int,
)
