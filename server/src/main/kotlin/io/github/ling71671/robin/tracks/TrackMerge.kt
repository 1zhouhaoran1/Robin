package io.github.ling71671.robin.tracks

import io.github.ling71671.robin.http.InvalidTrackPair
import io.github.ling71671.robin.http.LocalResourceNotFoundException
import io.github.ling71671.robin.http.StalePreview
import io.github.ling71671.robin.http.UuidEditor
import jakarta.validation.Valid
import jakarta.validation.constraints.NotBlank
import java.util.UUID
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.WebDataBinder
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.InitBinder
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

internal data class MergeRecord(
    val track: Track, val album: String?, val genre: String?, val durationMs: Long?, val isrc: String?,
    val playlistEntries: Long, val listeningEvents: Long, val sources: Long,
)
internal data class MergePreview(val keep: MergeRecord, val remove: MergeRecord, val version: String)
internal data class ConfirmMerge(@field:NotBlank val version: String)

@RestController
@RequestMapping("/api/v1/tracks/{id}/merge/{duplicateId}")
internal class TrackMergeController(private val service: TrackMergeService) {
    @InitBinder("id", "duplicateId")
    fun bindId(binder: WebDataBinder) = binder.registerCustomEditor(UUID::class.java, UuidEditor())

    @GetMapping
    fun preview(@PathVariable id: UUID, @PathVariable duplicateId: UUID) = service.preview(id, duplicateId)

    @PostMapping(consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun confirm(@PathVariable id: UUID, @PathVariable duplicateId: UUID, @Valid @RequestBody request: ConfirmMerge) =
        service.confirm(id, duplicateId, request.version)
}

@Service
internal class TrackMergeService(private val jdbc: JdbcTemplate, private val tracks: TrackRepository) {
    @Transactional(readOnly = true)
    fun preview(id: UUID, duplicateId: UUID): MergePreview {
        if (id == duplicateId) throw InvalidTrackPair()
        val keep = record(id)
        val remove = record(duplicateId)
        val revision = jdbc.queryForObject("SELECT revision FROM library_state WHERE id = 1", Long::class.java)
        // V0.1 tracks library edits in the revision, but recording a listen does not advance it.
        val version = "$id/$duplicateId/$revision/${keep.listeningEvents}/${remove.listeningEvents}"
        return MergePreview(keep, remove, version)
    }

    @Transactional
    fun confirm(id: UUID, duplicateId: UUID, version: String): Track {
        // Acquire SQLite's writer lock before checking that the reviewed snapshot is still current.
        jdbc.update("UPDATE library_state SET revision = revision WHERE id = 1")
        val reviewed = preview(id, duplicateId)
        if (version != reviewed.version) throw StalePreview()
        if (reviewed.remove.track.favorite && !reviewed.keep.track.favorite) tracks.setFavorite(id, true)
        val keep = id.toString()
        val remove = duplicateId.toString()
        jdbc.update("UPDATE playlist_items SET track_id = ? WHERE track_id = ?", keep, remove)
        jdbc.update("UPDATE listening_events SET track_id = ? WHERE track_id = ?", keep, remove)
        jdbc.update("UPDATE track_sources SET track_id = ? WHERE track_id = ?", keep, remove)
        check(tracks.delete(duplicateId))
        return reviewed.keep.track.copy(favorite = reviewed.keep.track.favorite || reviewed.remove.track.favorite)
    }

    private fun record(id: UUID): MergeRecord = jdbc.query(
        """
        SELECT t.*,
               (SELECT COUNT(*) FROM playlist_items WHERE track_id = t.id) AS entries,
               (SELECT COUNT(*) FROM listening_events WHERE track_id = t.id) AS events,
               (SELECT COUNT(*) FROM track_sources WHERE track_id = t.id) AS sources
        FROM tracks t WHERE t.id = ?
        """.trimIndent(),
        { rs, row ->
            MergeRecord(
                trackRowMapper.mapRow(rs, row), rs.getString("album"), rs.getString("genre"),
                rs.getLong("duration_ms").takeUnless { rs.wasNull() }, rs.getString("isrc"),
                rs.getLong("entries"), rs.getLong("events"), rs.getLong("sources"),
            )
        }, id.toString(),
    ).singleOrNull() ?: throw LocalResourceNotFoundException("No track exists with this ID.")
}
