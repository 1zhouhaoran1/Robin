package io.github.ling71671.robin.tracks

import java.sql.ResultSet
import java.time.Instant
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository

/** SQLite access for the `tracks` table. Keeps SQL next to the feature that owns it. */
@Repository
class TrackRepository(private val jdbc: JdbcTemplate) {

    private val rowMapper = RowMapper { rs: ResultSet, _ ->
        Track(
            id = UUID.fromString(rs.getString("id")),
            title = rs.getString("title"),
            artist = rs.getString("artist"),
            favorite = rs.getBoolean("favorite"),
            createdAt = Instant.ofEpochMilli(rs.getLong("created_at")),
        )
    }

    fun insert(track: Track): Track {
        jdbc.update(
            """
            INSERT INTO tracks (id, title, artist, favorite, created_at, title_normalized, artist_normalized)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """.trimIndent(),
            track.id.toString(),
            track.title,
            track.artist,
            if (track.favorite) 1 else 0,
            track.createdAt.toEpochMilli(),
            normalize(track.title),
            normalize(track.artist),
        )
        return track
    }

    /** Newest tracks first; tracks stored at the same instant sort by descending ID. */
    fun selectPage(limit: Int, offset: Int): List<Track> = jdbc.query(
        """
        SELECT id, title, artist, favorite, created_at
        FROM tracks
        ORDER BY created_at DESC, id DESC
        LIMIT ? OFFSET ?
        """.trimIndent(),
        rowMapper,
        limit,
        offset,
    )

    fun count(): Int = jdbc.queryForObject("SELECT COUNT(*) FROM tracks", Int::class.java) ?: 0

    /** Case-insensitive, whitespace-collapsed form used later for import matching. */
    private fun normalize(value: String): String = value.trim().lowercase().replace(Regex("\\s+"), " ")
}
