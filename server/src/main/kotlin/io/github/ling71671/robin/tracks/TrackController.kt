package io.github.ling71671.robin.tracks

import jakarta.validation.Valid
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/** `/api/v1/tracks` as defined in `openapi/robin-v1.yaml`. */
@RestController
@RequestMapping("/api/v1/tracks")
class TrackController(private val service: TrackService) {

    @PostMapping(consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun createTrack(@Valid @RequestBody request: CreateTrackRequest): ResponseEntity<Track> =
        ResponseEntity.status(HttpStatus.CREATED).body(service.create(request))

    @GetMapping
    fun listTracks(
        @RequestParam(name = "limit", defaultValue = "50")
        @Min(value = 1, message = "Choose a value from 1 to 100.")
        @Max(value = 100, message = "Choose a value from 1 to 100.")
        limit: Int,

        @RequestParam(name = "offset", defaultValue = "0")
        @Min(value = 0, message = "Choose a value of 0 or more.")
        offset: Int,
    ): TrackPage = service.list(limit, offset)
}
