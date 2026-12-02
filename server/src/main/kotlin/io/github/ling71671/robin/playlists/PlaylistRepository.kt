package io.github.ling71671.robin.playlists

import io.github.ling71671.robin.tracks.trackRowMapper
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository

@Repository
class PlaylistRepository(private val jdbc: JdbcTemplate) {

    private val playlistRowMapper = RowMapper { rs, _ ->
        Playlist(UUID.fromString(rs.getString("id")), rs.getString("name"))
    }

    private val itemRowMapper = RowMapper { rs, row ->
        PlaylistItem(UUID.fromString(rs.getString("item_id")), trackRowMapper.mapRow(rs, row))
    }

    private val itemQuery = """
        SELECT i.id AS item_id, t.id, t.title, t.artist, t.favorite, t.created_at
        FROM playlist_items i
        JOIN tracks t ON t.id = i.track_id
    """.trimIndent()

    fun list(): List<Playlist> =
        jdbc.query("SELECT id, name FROM playlists ORDER BY name COLLATE NOCASE, id", playlistRowMapper)

    fun exists(id: UUID): Boolean =
        jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM playlists WHERE id = ?)", Boolean::class.java, id.toString(),
        ) == true

    fun insert(playlist: Playlist) {
        jdbc.update("INSERT INTO playlists (id, name) VALUES (?, ?)", playlist.id.toString(), playlist.name)
    }

    fun rename(playlist: Playlist): Boolean =
        jdbc.update("UPDATE playlists SET name = ? WHERE id = ?", playlist.name, playlist.id.toString()) != 0

    fun delete(id: UUID): Boolean = jdbc.update("DELETE FROM playlists WHERE id = ?", id.toString()) != 0

    fun listItems(playlistId: UUID): List<PlaylistItem> =
        jdbc.query("$itemQuery WHERE i.playlist_id = ? ORDER BY i.position", itemRowMapper, playlistId.toString())

    fun findItem(id: UUID): PlaylistItem? =
        jdbc.query("$itemQuery WHERE i.id = ?", itemRowMapper, id.toString()).singleOrNull()

    /** Assign the next position in the same statement that appends the item. */
    fun append(itemId: UUID, playlistId: UUID, trackId: UUID): Boolean = jdbc.update(
        """
        INSERT INTO playlist_items (id, playlist_id, track_id, position)
        SELECT ?, p.id, t.id,
            COALESCE((SELECT MAX(position) FROM playlist_items WHERE playlist_id = p.id), -1) + 1
        FROM playlists p CROSS JOIN tracks t
        WHERE p.id = ? AND t.id = ?
        """.trimIndent(),
        itemId.toString(),
        playlistId.toString(),
        trackId.toString(),
    ) != 0

    fun removeItem(playlistId: UUID, itemId: UUID): Boolean =
        jdbc.update(
            "DELETE FROM playlist_items WHERE playlist_id = ? AND id = ?", playlistId.toString(), itemId.toString(),
        ) != 0
}
