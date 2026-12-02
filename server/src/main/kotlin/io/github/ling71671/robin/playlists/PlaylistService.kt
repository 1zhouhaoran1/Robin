package io.github.ling71671.robin.playlists

import io.github.ling71671.robin.http.LocalResourceNotFoundException
import java.util.UUID
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class PlaylistService(private val repository: PlaylistRepository) {

    fun list(): PlaylistList = PlaylistList(repository.list())

    fun create(request: PlaylistNameRequest): Playlist {
        val playlist = Playlist(UUID.randomUUID(), request.name.orEmpty().trim())
        repository.insert(playlist)
        return playlist
    }

    fun rename(id: UUID, request: PlaylistNameRequest): Playlist {
        val playlist = Playlist(id, request.name.orEmpty().trim())
        if (!repository.rename(playlist)) throw playlistNotFound()
        return playlist
    }

    fun delete(id: UUID) {
        if (!repository.delete(id)) throw playlistNotFound()
    }

    @Transactional(readOnly = true)
    fun listItems(playlistId: UUID): PlaylistItems {
        if (!repository.exists(playlistId)) throw playlistNotFound()
        return PlaylistItems(repository.listItems(playlistId))
    }

    @Transactional
    fun addItem(playlistId: UUID, trackId: UUID): PlaylistItem {
        val itemId = UUID.randomUUID()
        if (!repository.append(itemId, playlistId, trackId)) {
            if (!repository.exists(playlistId)) throw playlistNotFound()
            throw LocalResourceNotFoundException("The track does not exist in the library.")
        }
        return checkNotNull(repository.findItem(itemId)) { "The new playlist item could not be read." }
    }

    fun removeItem(playlistId: UUID, itemId: UUID) {
        if (!repository.removeItem(playlistId, itemId)) {
            throw LocalResourceNotFoundException("The item does not exist in this playlist.")
        }
    }

    private fun playlistNotFound() = LocalResourceNotFoundException("The playlist does not exist.")
}
