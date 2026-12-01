package io.github.ling71671.robin.tracks

import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

/** Business rules for the local library: creating and listing tracks. */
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
    fun list(limit: Int, offset: Int): TrackPage = TrackPage(
        items = repository.selectPage(limit, offset),
        limit = limit,
        offset = offset,
        total = repository.count(),
    )
}
