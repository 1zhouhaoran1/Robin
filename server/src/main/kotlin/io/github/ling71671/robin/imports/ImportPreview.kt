package io.github.ling71671.robin.imports

import com.fasterxml.jackson.annotation.JsonProperty
import io.github.ling71671.robin.platforms.ProviderPlatform
import io.github.ling71671.robin.platforms.ProviderTrack
import io.github.ling71671.robin.tracks.CreateTrackRequest
import io.github.ling71671.robin.tracks.normalizeTrackText
import jakarta.validation.Valid
import jakarta.validation.Validator
import jakarta.validation.constraints.NotNull
import java.util.UUID
import org.springframework.http.CacheControl
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController

internal data class PreviewRequest(
    @param:JsonProperty(required = true) val platform: ProviderPlatform?,
    val items: List<@NotNull @Valid ProviderTrack>,
)
internal data class LocalMatch(val id: String, val title: String, val artist: String, val album: String?, val durationMs: Long?)
internal data class PreviewEntry(
    val category: String,
    val reason: String,
    val localMatch: LocalMatch? = null,
    val sourcePosition: Int? = null,
    val canAdd: Boolean = category == "new",
)
internal data class ImportPreview(val previewId: UUID, val entries: List<PreviewEntry>)

@RestController
internal class ImportPreviewController(private val planner: ImportPlanner) {
    @PostMapping("/api/v1/imports/preview", consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun preview(@Valid @RequestBody request: PreviewRequest): ResponseEntity<ImportPreview> =
        ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(planner.preview(request))
}

private fun nameKey(title: String, artist: String) = normalizeTrackText(title) to normalizeTrackText(artist)

private data class SourceEntry(val position: Int, val track: ProviderTrack, val invalid: String?) {
    val name = nameKey(track.title, track.artists.joinToString(", "))

    fun conflictsWith(match: LocalMatch): Boolean =
        name != nameKey(match.title, match.artist) ||
            (track.album != null && match.album != null && normalizeTrackText(track.album) != normalizeTrackText(match.album)) ||
            (track.durationMs != null && match.durationMs != null && track.durationMs != match.durationMs)
}

@Service
internal class ImportPlanner(private val jdbc: JdbcTemplate, private val validator: Validator, private val previews: PendingPreviews) {
    @Transactional(readOnly = true)
    fun preview(request: PreviewRequest): ImportPreview {
        val revision = jdbc.queryForObject("SELECT revision FROM library_state WHERE id = 1", Long::class.java)!!
        val entries = request.items.mapIndexed { index, track -> SourceEntry(index + 1, track, invalidReason(track)) }
        val valid = entries.filter { it.invalid == null }
        val byId = valid.groupBy { it.track.id }
        val conflicts = byId.mapValues { (_, group) ->
            when {
                group.any { it.name != group.first().name } -> "title or artist"
                group.mapNotNull { it.track.album?.let(::normalizeTrackText) }.distinct().size > 1 -> "album"
                group.mapNotNull { it.track.durationMs }.distinct().size > 1 -> "duration"
                else -> null
            }
        }
        // Two different IDs suffice to give every ambiguous row a concrete counterpart.
        val distinctByName = valid.distinctBy { it.track.id to it.name }.groupBy { it.name }

        // One SQLite snapshot for both identity and text matches, including older manual tracks.
        val localByName = mutableMapOf<Pair<String, String>, MutableMap<String, LocalMatch>>()
        val localById = mutableMapOf<String, LocalMatch>()
        jdbc.query(
            """
            SELECT t.id, t.title, t.artist, t.album, t.duration_ms, t.title_normalized, t.artist_normalized, s.remote_id
            FROM tracks t LEFT JOIN track_sources s ON s.track_id = t.id AND s.platform = ?
            ORDER BY t.id
            """.trimIndent(),
            { rs ->
                val match = LocalMatch(rs.getString("id"), rs.getString("title"), rs.getString("artist"),
                    rs.getString("album"), (rs.getObject("duration_ms") as Number?)?.toLong())
                val name = rs.getString("title_normalized") to rs.getString("artist_normalized")
                if (name in distinctByName) localByName.getOrPut(name) { linkedMapOf() }[match.id] = match
                val remoteId = rs.getString("remote_id")
                if (remoteId != null && remoteId in byId) localById[remoteId] = match
            },
            request.platform?.id,
        )

        val plan = entries.map { entry ->
            val id = entry.track.id
            val reliable = localById[id]
            val conflict = conflicts[id]
            val candidates = localByName[entry.name]
            val first = byId[id]?.first()
            val similar = distinctByName[entry.name]?.take(2)?.firstOrNull { it.track.id != id }
            when {
                entry.invalid != null -> PreviewEntry("invalid", entry.invalid)
                conflict != null -> PreviewEntry("uncertain", "Entries with this source ID disagree on $conflict.", reliable, canAdd = reliable == null)
                reliable != null && entry.conflictsWith(reliable) ->
                    PreviewEntry("uncertain", "The source ID matches a library track but its metadata differs.", reliable)
                reliable != null -> PreviewEntry("duplicate", "Same platform and track ID as the library track.", reliable)
                !candidates.isNullOrEmpty() -> PreviewEntry("uncertain",
                    "Matched by title and artist only. Library candidates: ${candidates.size}.", candidates.values.first(), canAdd = true)
                similar != null ->
                    PreviewEntry("uncertain", "Same title and artist as another source ID.", sourcePosition = similar.position, canAdd = true)
                first != null && first.position != entry.position ->
                    PreviewEntry("duplicate", "Repeated source ID. Keep this playlist occurrence.", sourcePosition = first.position)
                else -> PreviewEntry("new", "No matching source ID or title and artist.")
            }
        }
        return previews.register(request, plan, revision)
    }

    private fun invalidReason(track: ProviderTrack): String? {
        if (track.id.isBlank()) return "Missing provider track ID."
        if (track.artists.any { it.isBlank() }) return "Missing artist name."
        if (track.durationMs != null && track.durationMs < 0) return "Duration must be zero or greater."
        val violations = validator.validate(CreateTrackRequest(track.title, track.artists.joinToString(", ")))
        return violations.sortedBy { it.propertyPath.toString() }.takeIf { it.isNotEmpty() }
            ?.joinToString(" ") { "${it.propertyPath}: ${it.message}" }
    }
}
