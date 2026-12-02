package io.github.ling71671.robin.history

import io.github.ling71671.robin.http.LocalResourceNotFoundException
import java.time.Instant
import java.util.UUID
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class ListeningHistoryService(private val repository: ListeningHistoryRepository) {

    @Transactional
    fun record(trackId: UUID): ListeningEvent =
        repository.record(trackId, Instant.now()) ?: throw LocalResourceNotFoundException("No track exists with this ID.")

    @Transactional(readOnly = true)
    fun list(limit: Int, offset: Int): ListeningEventPage = ListeningEventPage(
        items = repository.selectPage(limit, offset),
        limit = limit,
        offset = offset,
        total = repository.count(),
    )
}
