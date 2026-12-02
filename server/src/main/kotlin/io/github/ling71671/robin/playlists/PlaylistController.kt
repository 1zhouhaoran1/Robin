package io.github.ling71671.robin.playlists

import jakarta.validation.Valid
import java.beans.PropertyEditorSupport
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.web.bind.WebDataBinder
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.InitBinder
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/playlists")
class PlaylistController(private val service: PlaylistService) {

    private val uuidPattern = Regex(UUID_PATTERN)

    @InitBinder("playlistId", "itemId")
    fun bindIds(binder: WebDataBinder) {
        binder.registerCustomEditor(UUID::class.java, object : PropertyEditorSupport() {
            override fun setAsText(text: String) {
                require(uuidPattern.matches(text))
                value = UUID.fromString(text)
            }
        })
    }

    @GetMapping
    fun list(): PlaylistList = service.list()

    @PostMapping(consumes = [MediaType.APPLICATION_JSON_VALUE])
    @ResponseStatus(HttpStatus.CREATED)
    fun create(@Valid @RequestBody request: PlaylistNameRequest): Playlist = service.create(request)

    @PatchMapping("/{playlistId}", consumes = [MediaType.APPLICATION_JSON_VALUE])
    fun rename(
        @PathVariable playlistId: UUID,
        @Valid @RequestBody request: PlaylistNameRequest,
    ): Playlist = service.rename(playlistId, request)

    @DeleteMapping("/{playlistId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun delete(@PathVariable playlistId: UUID) = service.delete(playlistId)

    @GetMapping("/{playlistId}/items")
    fun items(@PathVariable playlistId: UUID): PlaylistItems = service.listItems(playlistId)

    @PostMapping("/{playlistId}/items", consumes = [MediaType.APPLICATION_JSON_VALUE])
    @ResponseStatus(HttpStatus.CREATED)
    fun addItem(
        @PathVariable playlistId: UUID,
        @Valid @RequestBody request: AddPlaylistItemRequest,
    ): PlaylistItem = service.addItem(playlistId, UUID.fromString(requireNotNull(request.trackId)))

    @DeleteMapping("/{playlistId}/items/{itemId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun removeItem(@PathVariable playlistId: UUID, @PathVariable itemId: UUID) =
        service.removeItem(playlistId, itemId)
}
