package io.github.ling71671.robin.history

import java.time.Instant
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository

@Repository
class ListeningHistoryRepository(private val jdbc: JdbcTemplate) {

    /** Reads and copies the track as part of the insert, including when it is being edited or deleted. */
    fun record(trackId: UUID, recordedAt: Instant): ListeningEvent? = jdbc.query(
        """
        INSERT INTO listening_events (track_id, title, artist, recorded_at)
        SELECT id, title, artist, ? FROM tracks WHERE id = ?
        RETURNING id, track_id, title, artist, recorded_at
        """.trimIndent(),
        eventRowMapper,
        recordedAt.toEpochMilli(),
        trackId.toString(),
    ).firstOrNull()

    fun selectPage(limit: Int, offset: Int): List<ListeningEvent> = jdbc.query(
        """
        SELECT id, track_id, title, artist, recorded_at
        FROM listening_events
        ORDER BY recorded_at DESC, id DESC
        LIMIT ? OFFSET ?
        """.trimIndent(),
        eventRowMapper,
        limit,
        offset,
    )

    fun count(): Int = jdbc.queryForObject("SELECT COUNT(*) FROM listening_events", Int::class.java) ?: 0

    private val eventRowMapper = RowMapper { row, _ ->
        ListeningEvent(
            id = row.getLong("id"),
            trackId = row.getString("track_id")?.let(UUID::fromString),
            title = row.getString("title"),
            artist = row.getString("artist"),
            recordedAt = Instant.ofEpochMilli(row.getLong("recorded_at")),
        )
    }
}
