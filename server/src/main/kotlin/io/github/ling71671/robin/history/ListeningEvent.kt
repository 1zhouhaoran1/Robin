package io.github.ling71671.robin.history

import java.time.Instant
import java.util.UUID

data class ListeningEvent(
    val id: Long,
    val trackId: UUID?,
    val title: String,
    val artist: String,
    val recordedAt: Instant,
)

data class ListeningEventPage(
    val items: List<ListeningEvent>,
    val limit: Int,
    val offset: Int,
    val total: Int,
)
