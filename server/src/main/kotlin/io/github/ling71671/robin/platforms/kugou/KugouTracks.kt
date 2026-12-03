package io.github.ling71671.robin.platforms.kugou

import io.github.ling71671.robin.platforms.*
import io.github.ling71671.robin.platforms.ProviderWarningCode.*
import tools.jackson.databind.JsonNode

/** Per-call reader. Paged and independent reads always use the account's Cloud listid. */
internal class KugouTracks(
    private val http: KugouTransport,
    private val credential: KugouCredential,
    private val playlist: KugouPlaylist,
    private val check: () -> Unit,
) {
    private val tracks = mutableListOf<ProviderTrack>()
    private var total = playlist.count ?: 0

    private fun partial(code: ProviderWarningCode, reason: String) =
        ProviderPlaylistTracks(tracks.toList(), total, false, ProviderPlaylistWarning(code, reason))

    private fun page(number: Int, size: Int): JsonNode {
        check()
        return http.read(Operation.TRACKS, mapOf("listid" to playlist.listId, "type" to 0, "page" to number,
            "pagesize" to size, "area_code" to 1, "allplatform" to 1, "show_cover" to 1), credential)
    }

    private fun track(row: JsonNode): ProviderTrack? {
        val id = row.path("mixsongid").id() ?: return null
        val title = row.path("name").nonblankText() ?: return null
        val artists = row.path("singerinfo").mapNotNull { it.path("name").nonblankText() }
        val album = row.path("albuminfo").path("name").nonblankText()
        return ProviderTrack(id, title, artists, album, row.path("timelen").count()?.toLong())
    }

    fun read(): ProviderPlaylistTracks {
        check()
        val count = try {
            val detail = http.read(Operation.DETAIL, mapOf("data" to listOf(mapOf("global_collection_id" to playlist.globalId))), credential)
            val row = (if (detail.isArray) detail else detail.path("info")).rows().singleOrNull()
            row?.takeIf { it.path("global_collection_id").id() == playlist.globalId }?.path("count")?.count()
        } catch (_: ProviderUnavailable) { null }
        if (count == null) {
            if (playlist.count == null) throw ProviderUnavailable()
            return partial(PLAYLIST_UNCONFIRMED, "Could not confirm the selected playlist.")
        }
        if (playlist.count != null && count != total) return partial(PLAYLIST_CHANGED, "The playlist count changed.")
        total = count
        val size = 30
        var number = 1
        try {
            while (true) {
                val data = page(number, size)
                if (data.path("page").count() != number || data.path("pagesize").count() != size)
                    return partial(PAGE_UNAVAILABLE, "The source returned a different page.")
                if (data.path("count").count() != total) return partial(PLAYLIST_CHANGED, "The source total changed.")
                val rows = data.path("info").rows()
                val remaining = total - tracks.size
                if (rows.size != minOf(size, remaining)) return partial(COUNT_MISMATCH, "A page had an unexpected length.")
                if (remaining == 0) break
                for (row in rows) tracks += track(row) ?: return partial(TRACK_UNAVAILABLE, "A track has no identity or title.")
                number++
            }
        } catch (_: ProviderUnavailable) { return partial(PAGE_UNAVAILABLE, "A playlist page was unavailable.") }

        if (total > 0) {
            try {
                val data = page(1, total)
                if (data.path("page").count() != 1 || data.path("pagesize").count() != total)
                    return partial(PLAYLIST_UNCONFIRMED, "The source could not confirm the full sequence.")
                if (data.path("count").count() != total) return partial(PLAYLIST_CHANGED, "The source total changed.")
                val control = data.path("info").rows()
                if (control.size != total) return partial(PLAYLIST_UNCONFIRMED, "The order check returned an incomplete list.")
                val mismatch = tracks.indices.firstOrNull { tracks[it].id != control[it].path("mixsongid").id() }
                if (mismatch != null) {
                    tracks.subList(mismatch, tracks.size).clear()
                    return partial(PLAYLIST_CHANGED, "The order differed between reads.")
                }
            } catch (_: ProviderUnavailable) { return partial(PLAYLIST_UNCONFIRMED, "Could not confirm the playlist order.") }
        }
        return ProviderPlaylistTracks(tracks, total, true)
    }
}
