package io.github.ling71671.robin.imports

import io.github.ling71671.robin.http.StalePreview
import io.github.ling71671.robin.platforms.ProviderTrack
import io.github.ling71671.robin.playlists.Playlist
import io.github.ling71671.robin.playlists.PlaylistNameRequest
import io.github.ling71671.robin.playlists.PlaylistRepository
import io.github.ling71671.robin.tracks.normalizeTrackText
import jakarta.validation.Valid
import jakarta.validation.Validator
import jakarta.validation.constraints.NotNull
import java.util.UUID
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.json.JsonMapper

internal class AlreadyCommitted : RuntimeException()
internal class InvalidDecision(override val message: String) : RuntimeException(message)

internal data class PlaylistDecision(val action: String, val name: String? = null, val playlistId: UUID? = null)
internal data class CommitRequest(val decisions: List<@NotNull String>, val playlist: PlaylistDecision)
internal data class ImportResult(val playlistId: UUID?, val createdTracks: Int, val addedEntries: Int, val skippedEntries: Int)

@RestController
internal class ImportCommitController(private val service: ImportCommitService) {
    @PostMapping("/api/v1/imports/{previewId}/commit", consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun commit(@PathVariable previewId: UUID, @Valid @RequestBody request: CommitRequest): ImportResult =
        service.commit(previewId, request)
}

@Service
internal class ImportCommitService(
    private val jdbc: JdbcTemplate,
    private val previews: PendingPreviews,
    private val playlists: PlaylistRepository,
    private val validator: Validator,
    private val json: JsonMapper,
) {
    @Transactional
    fun commit(previewId: UUID, request: CommitRequest): ImportResult {
        // First statement in SQLite's deferred transaction must take the writer lock.
        jdbc.update("UPDATE library_state SET revision = revision WHERE id = 1")
        val decisions = json.writeValueAsString(request)
        val receipt = jdbc.query(
            "SELECT decisions_json, result_json FROM import_commits WHERE preview_id = ?",
            { rs, _ -> rs.getString(1) to rs.getString(2) }, previewId.toString(),
        ).singleOrNull()
        if (receipt != null) {
            if (decisions != receipt.first) throw AlreadyCommitted()
            return json.readValue(receipt.second, ImportResult::class.java)
        }

        val preview = previews.get(previewId)
        val revision = jdbc.queryForObject("SELECT revision FROM library_state WHERE id = 1", Long::class.java)
        if (revision != preview.revision) throw StalePreview()
        if (request.decisions.size != preview.entries.size) throw InvalidDecision("Choose one action per preview entry.")

        val playlistId = destination(request.playlist)
        // An ordered copy of missing tracks keeps all their occurrences, even when the source repeats one.
        val alreadyPresent = if (request.playlist.action == "append") jdbc.queryForList(
            "SELECT DISTINCT track_id FROM playlist_items WHERE playlist_id = ?", String::class.java, playlistId.toString(),
        ).toHashSet() else emptySet()
        val resolved = mutableMapOf<String, UUID>()
        val createdFrom = mutableMapOf<String, ProviderTrack>()
        var created = 0
        var added = 0
        var skipped = 0
        for ((index, decision) in request.decisions.withIndex()) {
            val entry = preview.entries[index]
            val track = preview.source.items[index]
            val previous = resolved[track.id]
            val id = when (decision) {
                "skip" -> { skipped++; continue }
                "add" -> {
                    if (!entry.canAdd) throw InvalidDecision("Cannot add entry ${index + 1}.")
                    if (previous != null && createdFrom[track.id] != track)
                        throw InvalidDecision("Conflicting choices for entry ${index + 1}. Reuse the accepted track or skip this entry.")
                    previous ?: insertTrack(track).also {
                        createdFrom[track.id] = track
                        created++
                    }
                }
                "reuse" -> entry.localMatch?.id?.let(UUID::fromString)
                    ?: previous?.takeIf { entry.category == "duplicate" || entry.category == "uncertain" }
                    ?: throw InvalidDecision("Choose an available match for entry ${index + 1}.")
                else -> throw InvalidDecision("Unknown action for entry ${index + 1}.")
            }
            if (previous != null && previous != id) throw InvalidDecision("Choose one track for the same source ID.")
            if (previous == null && preview.source.platform != null) {
                // Reliable matches already have the binding. Never replace a different track's identity.
                jdbc.update(
                    "INSERT INTO track_sources(platform, remote_id, track_id) VALUES (?, ?, ?) ON CONFLICT(platform, remote_id) DO NOTHING",
                    preview.source.platform.id, track.id, id.toString(),
                )
            }
            resolved[track.id] = id
            if (playlistId != null && id.toString() !in alreadyPresent) {
                check(playlists.append(UUID.randomUUID(), playlistId, id))
                added++
            }
        }
        val result = ImportResult(playlistId, created, added, skipped)
        jdbc.update("INSERT INTO import_commits(preview_id, decisions_json, result_json) VALUES (?, ?, ?)",
            previewId.toString(), decisions, json.writeValueAsString(result))
        return result
    }

    private fun destination(choice: PlaylistDecision): UUID? = when (choice.action) {
        "copy" -> {
            if (choice.playlistId != null || validator.validate(PlaylistNameRequest(choice.name)).isNotEmpty())
                throw InvalidDecision("Supply a playlist name of 1 to 200 characters for the copy.")
            val playlist = Playlist(UUID.randomUUID(), choice.name!!.trim())
            playlists.insert(playlist)
            playlist.id
        }
        "append" -> {
            if (choice.name != null || choice.playlistId == null || !playlists.exists(choice.playlistId))
                throw InvalidDecision("Select a local playlist for the append.")
            choice.playlistId
        }
        "skip" -> {
            if (choice.name != null || choice.playlistId != null) throw InvalidDecision("Skip takes no playlist target.")
            null
        }
        else -> throw InvalidDecision("Choose copy, append or skip for the playlist.")
    }

    private fun insertTrack(track: ProviderTrack): UUID {
        val id = UUID.randomUUID()
        val title = track.title.trim()
        val artist = track.artists.joinToString(", ").trim()
        jdbc.update(
            """INSERT INTO tracks (id, title, artist, album, duration_ms, created_at, title_normalized, artist_normalized)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            id.toString(), title, artist, track.album, track.durationMs, System.currentTimeMillis(),
            normalizeTrackText(title), normalizeTrackText(artist),
        )
        return id
    }
}
