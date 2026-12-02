package io.github.ling71671.robin.tracks

import io.github.ling71671.robin.http.NON_BLANK_TEXT
import io.github.ling71671.robin.http.UuidEditor
import jakarta.validation.Valid
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import jakarta.validation.constraints.Pattern
import java.beans.PropertyEditorSupport
import java.util.UUID
import org.hibernate.validator.constraints.CodePointLength
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.WebDataBinder
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.InitBinder
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/** `/api/v1/tracks` as defined in `openapi/robin-v1.yaml`. */
@RestController
@RequestMapping("/api/v1/tracks")
class TrackController(private val service: TrackService) {

    @InitBinder("limit", "offset")
    fun bindPagination(binder: WebDataBinder) {
        binder.registerCustomEditor(Int::class.javaObjectType, object : PropertyEditorSupport() {
            override fun setAsText(text: String) {
                value = text.toInt()
            }
        })
    }

    @InitBinder("id")
    fun bindTrackId(binder: WebDataBinder) {
        binder.registerCustomEditor(UUID::class.java, UuidEditor())
    }

    @PostMapping(consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun createTrack(@Valid @RequestBody request: CreateTrackRequest): ResponseEntity<Track> =
        ResponseEntity.status(HttpStatus.CREATED).body(service.create(request))

    @GetMapping
    fun listTracks(
        @RequestParam(name = "limit", required = false)
        @Min(value = 1, message = "Choose a value from 1 to 100.")
        @Max(value = 100, message = "Choose a value from 1 to 100.")
        limit: Int?,

        @RequestParam(name = "offset", required = false)
        @Min(value = 0, message = "Choose a value of 0 or more.")
        offset: Int?,

        @RequestParam(name = "q", required = false)
        @Pattern(regexp = NON_BLANK_TEXT, message = "Enter a non-blank search.")
        @CodePointLength(max = 200, message = "Use at most 200 characters.")
        q: String?,
    ): TrackPage = service.list(limit ?: 50, offset ?: 0, q)

    @GetMapping("/{id}")
    fun getTrack(@PathVariable id: UUID): Track = service.get(id)

    @PutMapping("/{id}", consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun updateTrack(@PathVariable id: UUID, @Valid @RequestBody request: UpdateTrackRequest): Track =
        service.update(id, request)

    @DeleteMapping("/{id}")
    fun deleteTrack(@PathVariable id: UUID): ResponseEntity<Void> {
        service.delete(id)
        return ResponseEntity.noContent().build()
    }

    @PutMapping("/{id}/favorite", consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun setTrackFavorite(@PathVariable id: UUID, @Valid @RequestBody request: SetFavoriteRequest): Track =
        service.setFavorite(id, requireNotNull(request.favorite))
}
