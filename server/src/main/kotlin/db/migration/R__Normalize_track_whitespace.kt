package db.migration

import io.github.ling71671.robin.tracks.normalizeTrackText
import org.flywaydb.core.api.migration.BaseJavaMigration
import org.flywaydb.core.api.migration.Context

/** Backfills normalized fields in libraries written before Unicode whitespace was collapsed. */
class R__Normalize_track_whitespace : BaseJavaMigration() {
    override fun getChecksum(): Int = 1

    override fun migrate(context: Context) {
        val connection = context.connection
        connection.prepareStatement(
            "UPDATE tracks SET title_normalized = ?, artist_normalized = ? WHERE id = ?",
        ).use { update ->
            connection.createStatement().use { select ->
                select.executeQuery("SELECT id, title, artist, title_normalized, artist_normalized FROM tracks").use { rows ->
                    while (rows.next()) {
                        val title = normalizeTrackText(rows.getString("title"))
                        val artist = normalizeTrackText(rows.getString("artist"))
                        if (title != rows.getString("title_normalized") || artist != rows.getString("artist_normalized")) {
                            update.setString(1, title)
                            update.setString(2, artist)
                            update.setString(3, rows.getString("id"))
                            update.addBatch()
                        }
                    }
                }
            }
            update.executeBatch()
        }
    }
}
