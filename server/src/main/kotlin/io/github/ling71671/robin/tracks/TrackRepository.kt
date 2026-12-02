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

    fun selectById(id: UUID): Track? = jdbc.query(
        """
        SELECT id, title, artist, favorite, created_at
        FROM tracks
        WHERE id = ?
        """.trimIndent(),
        rowMapper,
        id.toString(),
    ).firstOrNull()

    /** Newest tracks first; tracks stored at the same instant sort by descending ID. */
    fun selectPage(limit: Int, offset: Int, search: String? = null): List<Track> {
        val pattern = search?.let { likePattern(it) }
        val where = if (pattern === null) "" else "WHERE title_normalized LIKE ? ESCAPE '\\' OR artist_normalized LIKE ? ESCAPE '\\'"
        val arguments = if (pattern === null) arrayOf<Any>(limit, offset) else arrayOf<Any>(pattern, pattern, limit, offset)
        return jdbc.query(
            """
            SELECT id, title, artist, favorite, created_at
            FROM tracks
            $where
            ORDER BY created_at DESC, id DESC
            LIMIT ? OFFSET ?
            """.trimIndent(),
            rowMapper,
            *arguments,
        )
    }

    fun count(search: String? = null): Int {
        val pattern = search?.let { likePattern(it) }
        val where = if (pattern === null) "" else "WHERE title_normalized LIKE ? ESCAPE '\\' OR artist_normalized LIKE ? ESCAPE '\\'"
        val arguments = if (pattern === null) emptyArray<Any>() else arrayOf<Any>(pattern, pattern)
        return jdbc.queryForObject("SELECT COUNT(*) FROM tracks $where", Int::class.java, *arguments) ?: 0
    }

    /** Replaces the editable text and its normalized forms. Returns false when the ID is unknown. */
    fun updateText(id: UUID, title: String, artist: String): Boolean = jdbc.update(
        """
        UPDATE tracks
        SET title = ?, artist = ?, title_normalized = ?, artist_normalized = ?
        WHERE id = ?
        """.trimIndent(),
        title,
        artist,
        normalize(title),
        normalize(artist),
        id.toString(),
    ) > 0

    fun setFavorite(id: UUID, favorite: Boolean): Boolean = jdbc.update(
        "UPDATE tracks SET favorite = ? WHERE id = ?",
        if (favorite) 1 else 0,
        id.toString(),
    ) > 0

    fun delete(id: UUID): Boolean = jdbc.update("DELETE FROM tracks WHERE id = ?", id.toString()) > 0

    /** Case-insensitive, whitespace-collapsed form used for search and import matching. */
    private fun normalize(value: String): String = value.trim().lowercase().replace(Regex("\\s+"), " ")

    /** Substring match on the normalized columns; LIKE wildcards in the query stay literal. */
    private fun likePattern(search: String): String {
        val escaped = normalize(search)
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        return "%$escaped%"
    }
}