package io.github.ling71671.robin.tracks

import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

/** The requested track ID is not in the library; answered as 404 by the API layer. */
class TrackNotFoundException(val id: UUID) : RuntimeException("No track exists with this ID.")

/** Business rules for the local library: creating, listing, editing and favoriting tracks. */
@Service
class TrackService(private val repository: TrackRepository) {

    /** Trims the fields, generates the ID and timestamp, and stores the track as not favorite. */
    @Transactional
    fun create(request: CreateTrackRequest): Track {
        val track = Track(
            id = UUID.randomUUID(),
            title = request.title.orEmpty().trim(),
            artist = request.artist.orEmpty().trim(),
            favorite = false,
            // SQLite stores whole milliseconds; keep the returned value identical to the stored one.
            createdAt = Instant.now().truncatedTo(ChronoUnit.MILLIS),
        )
        return repository.insert(track)
    }

    /** Items and total come from the same read transaction, as the contract requires. */
    @Transactional(readOnly = true)
    fun list(limit: Int, offset: Int, search: String? = null): TrackPage = TrackPage(
        items = repository.selectPage(limit, offset, search),
        limit = limit,
        offset = offset,
        total = repository.count(search),
    )

    @Transactional(readOnly = true)
    fun get(id: UUID): Track = repository.selectById(id) ?: throw TrackNotFoundException(id)

    /** Replaces the text fields; favorite state, creation time and list position are kept. */
    @Transactional
    fun update(id: UUID, request: UpdateTrackRequest): Track {
        val updated = repository.updateText(
            id,
            request.title.orEmpty().trim(),
            request.artist.orEmpty().trim(),
        )
        if (!updated) throw TrackNotFoundException(id)
        return repository.selectById(id) ?: throw TrackNotFoundException(id)
    }

    @Transactional
    fun delete(id: UUID) {
        if (!repository.delete(id)) throw TrackNotFoundException(id)
    }

    /** Storing the state the track already has succeeds and changes nothing. */
    @Transactional
    fun setFavorite(id: UUID, favorite: Boolean): Track {
        if (!repository.setFavorite(id, favorite)) throw TrackNotFoundException(id)
        return repository.selectById(id) ?: throw TrackNotFoundException(id)
    }
}