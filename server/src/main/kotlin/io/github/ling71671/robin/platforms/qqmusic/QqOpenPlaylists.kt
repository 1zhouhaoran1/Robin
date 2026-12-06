package io.github.ling71671.robin.platforms.qqmusic

import io.github.ling71671.robin.platforms.ProviderPlaylist
import io.github.ling71671.robin.platforms.ProviderPlaylistNotFound
import io.github.ling71671.robin.platforms.ProviderPlaylistTracks
import io.github.ling71671.robin.platforms.ProviderPlaylistWarning
import io.github.ling71671.robin.platforms.ProviderTrack
import io.github.ling71671.robin.platforms.ProviderUnavailable
import io.github.ling71671.robin.platforms.ProviderWarningCode
import tools.jackson.databind.JsonNode

/** Ordered account reads through the QQ Music APP CGI endpoints. */
internal class QqOpenPlaylists(
    private val credential: QqMusicCredential,
    private val request: (QqOperation, Map<String, Any>) -> JsonNode,
) {
    fun list(checkSession: () -> Unit): List<ProviderPlaylist> {
        val created = read(QqOperation.CREATED, mapOf("uin" to credential.musicId.toString()), checkSession)
        val createdRows = playlistRows(created, "v_playlist")
        val createdTotal = created.path("total").qqCount()
        if (created.path("bFinish").qqFlag() != true || createdRows.size != createdTotal ||
            createdRows.distinctBy { it.id }.size != createdRows.size) throw ProviderUnavailable()

        val collected = linkedMapOf<String, ProviderPlaylist>()
        var collectedTotal: Int? = null
        var offset = 0
        do {
            val reply = read(QqOperation.COLLECTED, mapOf(
                "uin" to credential.encryptedUin, "offset" to offset, "size" to PAGE_SIZE,
            ), checkSession)
            val rows = playlistRows(reply, "v_list")
            val total = reply.path("total").qqCount() ?: throw ProviderUnavailable()
            val more = reply.path("hasmore").qqFlag() ?: throw ProviderUnavailable()
            val failed = reply.path("v_failTids")
            val deleted = reply.path("v_delTids")
            val size = reply.path("number").qqCount()
            if (reply.path("hide").qqFlag() != false || !failed.isArray || !failed.isEmpty ||
                !deleted.isArray || !deleted.isEmpty || (size != rows.size && size != PAGE_SIZE) ||
                (collectedTotal != null && collectedTotal != total) || offset > total ||
                rows.size != minOf(PAGE_SIZE, total - offset)) throw ProviderUnavailable()
            rows.forEach { if (collected.putIfAbsent(it.id, it) != null) throw ProviderUnavailable() }
            collectedTotal = total
            offset += rows.size
            if (more != (offset < total)) throw ProviderUnavailable()
        } while (more)
        return (createdRows + collected.values).distinctBy { it.id }
    }

    fun tracks(playlistId: String, checkSession: () -> Unit): ProviderPlaylistTracks {
        val id = QqPlaylistId.decode(playlistId) ?: throw ProviderPlaylistNotFound()
        val selected = list(checkSession).firstOrNull { it.id == playlistId }
            ?: throw ProviderPlaylistNotFound()
        val first = readPages(id, selected.trackCount, PAGE_SIZE, checkSession)
        val replayOffset = first.replayOffset
        val result = first.result
        if (replayOffset != null && !result.complete) return unconfirmedReplay(first)
        if (!result.complete) return result

        // Different boundaries let the control read check positions independently.
        val control = try {
            readPages(id, result.total, PAGE_SIZE - 1, checkSession).result
        } catch (_: ProviderUnavailable) {
            null
        }
        val sameOrder = control?.complete == true && result.items.map { it.id } == control.items.map { it.id }
        if (sameOrder) return result
        if (replayOffset != null) return unconfirmedReplay(first)
        val changed = control?.complete == true || control?.warning?.code == ProviderWarningCode.PLAYLIST_CHANGED
        return if (changed) partial(result.items, result.total, ProviderWarningCode.PLAYLIST_CHANGED,
            "The playlist changed during the final check.")
        else partial(result.items, result.total, ProviderWarningCode.PLAYLIST_UNCONFIRMED,
            "The final playlist check could not be completed.")
    }

    private class ReadResult(val result: ProviderPlaylistTracks, val replayOffset: Int?)

    private fun unconfirmedReplay(read: ReadResult): ProviderPlaylistTracks {
        val offset = checkNotNull(read.replayOffset)
        return partial(read.result.items.take(offset), read.result.total, ProviderWarningCode.PAGE_UNAVAILABLE,
            "Page ${offset / PAGE_SIZE + 1} repeated an earlier page and its positions could not be confirmed.")
    }

    private fun readPages(
        playlist: QqPlaylistId, listedCount: Int?, pageSize: Int, checkSession: () -> Unit,
    ): ReadResult {
        val tracks = mutableListOf<ProviderTrack>()
        val seenPages = mutableSetOf<List<String>>()
        var repeatedAt: Int? = null
        var total: Int? = null
        var page = 1

        fun stop(code: ProviderWarningCode, reason: String): ReadResult {
            val expected = total ?: throw ProviderUnavailable()
            return ReadResult(partial(tracks.toList(), expected, code, "Page $page. $reason"), repeatedAt)
        }

        while (true) {
            val offset = (page - 1) * pageSize
            if (offset != tracks.size) return stop(ProviderWarningCode.PAGE_UNAVAILABLE, "Unexpected page offset.")
            val reply = try {
                read(QqOperation.TRACKS, mapOf(
                    "disstid" to playlist.numericId(), "dirid" to playlist.dirId,
                    "song_begin" to offset, "song_num" to pageSize,
                    "tag" to 1, "userinfo" to 1, "orderlist" to 1, "onlysonglist" to 0,
                ), checkSession)
            } catch (_: ProviderUnavailable) {
                return stop(ProviderWarningCode.PAGE_UNAVAILABLE, "The provider could not return this page.")
            }
            val reported = reply.path("total_song_num").qqCount()
                ?: return stop(ProviderWarningCode.PAGE_UNAVAILABLE, "The total was missing or invalid.")
            val previous = total
            if (previous == null) total = reported
            if ((previous ?: listedCount ?: reported) != reported || !matchesPlaylist(reply, playlist)) {
                return stop(ProviderWarningCode.PLAYLIST_CHANGED, "The playlist identity or count changed.")
            }
            val rows = reply.path("songlist")
            val more = reply.path("hasmore").qqFlag()
            if (!rows.isArray || more == null ||
                (reply.has("song_begin") && reply.path("song_begin").qqCount() != offset)) {
                return stop(ProviderWarningCode.PAGE_UNAVAILABLE, "The page or its continuation flag was invalid.")
            }
            val expectedSize = minOf(pageSize, reported - offset)
            if (reply.path("songlist_size").qqCount() != rows.size() || rows.size() != expectedSize) {
                return stop(ProviderWarningCode.COUNT_MISMATCH, "Expected $expectedSize playlist entries but received ${rows.size()}.")
            }
            val batch = mutableListOf<ProviderTrack>()
            for (row in rows) {
                val track = toTrack(row)
                if (track == null) {
                    tracks.addAll(batch)
                    return stop(ProviderWarningCode.TRACK_UNAVAILABLE, "A track identity or title was missing.")
                }
                batch.add(track)
            }
            if (batch.isNotEmpty() && repeatedAt == null) {
                val identities = batch.map { it.id }
                val repeatedPrefix = batch.size < pageSize && seenPages.any { it.take(batch.size) == identities }
                if (repeatedPrefix || !seenPages.add(identities)) repeatedAt = offset
            }
            if (more != (offset + batch.size < reported)) {
                return stop(ProviderWarningCode.COUNT_MISMATCH, "The continuation flag disagreed with the reported total.")
            }
            tracks.addAll(batch)
            if (!more) return ReadResult(ProviderPlaylistTracks(tracks, reported, true), repeatedAt)
            page++
        }
    }

    private fun playlistRows(reply: JsonNode, field: String): List<ProviderPlaylist> {
        val rows = reply.path(field)
        if (!rows.isArray) throw ProviderUnavailable()
        return rows.iterator().asSequence().map { row ->
            val identity = playlistIdentity(row) ?: throw ProviderUnavailable()
            val title = row.qqField("title", "dissname", "name", "dirName").qqText() ?: throw ProviderUnavailable()
            val count = row.qqField("songnum", "songNum", "song_cnt")
            val trackCount = if (count.isMissingNode || count.isNull) null else count.qqCount() ?: throw ProviderUnavailable()
            ProviderPlaylist(identity.encode(), title, trackCount)
        }.toList()
    }

    private fun playlistIdentity(row: JsonNode): QqPlaylistId? {
        val id = row.qqField("id", "tid", "dissid")
        val dir = row.qqField("dirid", "dirId")
        val tid = if (id.isMissingNode) 0uL else id.qqUnsigned() ?: return null
        val dirId = if (dir.isMissingNode) 0 else dir.qqCount() ?: return null
        return if (tid != 0uL || dirId != 0) QqPlaylistId(tid, dirId) else null
    }

    private fun matchesPlaylist(reply: JsonNode, expected: QqPlaylistId): Boolean {
        val actual = playlistIdentity(reply.path("dirinfo")) ?: return false
        // A zero input dir ID means the collection did not supply it.
        return (expected.id == 0uL || expected.id == actual.id) &&
            (expected.dirId == 0 || expected.dirId == actual.dirId)
    }

    private fun toTrack(row: JsonNode): ProviderTrack? {
        val id = QqTrackId.parse(row) ?: return null
        val title = row.path("title").qqText() ?: row.path("name").qqText() ?: return null
        val singers = row.path("singer")
        return ProviderTrack(
            id.encode(), title, if (singers.isArray) singers.mapNotNull { it.path("name").qqText() } else emptyList(),
            row.path("album").path("name").qqText(), row.path("interval").qqCount()?.let { it.toLong() * 1000 },
        )
    }

    private fun read(operation: QqOperation, parameters: Map<String, Any>, checkSession: () -> Unit): JsonNode {
        checkSession()
        val reply = request(operation, parameters)
        checkSession()
        for (field in listOf("code", "subcode")) {
            if (reply.has(field) && reply.path(field).qqCount() != 0) throw ProviderUnavailable()
        }
        return reply
    }

    private fun partial(items: List<ProviderTrack>, total: Int, code: ProviderWarningCode, reason: String) =
        ProviderPlaylistTracks(items, total, false, ProviderPlaylistWarning(code, "$reason Read ${items.size} of $total playlist entries."))

    private companion object {
        const val PAGE_SIZE = 10
    }
}
