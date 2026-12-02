package io.github.ling71671.robin.history

import io.github.ling71671.robin.http.UUID_PATTERN
import jakarta.validation.Valid
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Pattern
import java.beans.PropertyEditorSupport
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.web.bind.WebDataBinder
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.InitBinder
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/listening-events")
class ListeningHistoryController(private val service: ListeningHistoryService) {

    @InitBinder("limit", "offset")
    fun bindPagination(binder: WebDataBinder) {
        binder.registerCustomEditor(Int::class.javaObjectType, object : PropertyEditorSupport() {
            override fun setAsText(text: String) {
                value = text.toInt()
            }
        })
    }

    @PostMapping(consumes = [MediaType.APPLICATION_JSON_VALUE])
    @ResponseStatus(HttpStatus.CREATED)
    fun recordListen(@Valid @RequestBody request: RecordListenRequest): ListeningEvent =
        service.record(UUID.fromString(requireNotNull(request.trackId)))

    @GetMapping
    fun listListeningEvents(
        @RequestParam(name = "limit", required = false)
        @Min(value = 1, message = "Choose a value from 1 to 100.")
        @Max(value = 100, message = "Choose a value from 1 to 100.")
        limit: Int?,

        @RequestParam(name = "offset", required = false)
        @Min(value = 0, message = "Choose a value of 0 or more.")
        offset: Int?,
    ): ListeningEventPage = service.list(limit ?: 50, offset ?: 0)
}

data class RecordListenRequest(
    @field:NotNull(message = "Supply the track ID.")
    @field:Pattern(regexp = UUID_PATTERN, message = "Enter a UUID.")
    val trackId: String?,
)
