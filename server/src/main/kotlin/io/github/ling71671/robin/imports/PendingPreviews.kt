package io.github.ling71671.robin.imports

import io.github.ling71671.robin.http.StalePreview
import java.time.Duration
import java.util.UUID
import org.springframework.stereotype.Component

internal data class PendingPreview(
    val source: PreviewRequest,
    val entries: List<PreviewEntry>,
    val revision: Long,
    val createdAt: Long,
)

/** Unconfirmed previews live only in the service that compared the source with the library. */
@Component
internal class PendingPreviews {
    private val pending = LinkedHashMap<UUID, PendingPreview>()
    private val lifetime = Duration.ofMinutes(30).toNanos()

    @Synchronized
    fun register(source: PreviewRequest, entries: List<PreviewEntry>, revision: Long): ImportPreview {
        val now = System.nanoTime()
        pending.values.removeIf { now - it.createdAt >= lifetime }
        if (pending.size >= 64) pending.remove(pending.keys.first())
        val id = UUID.randomUUID()
        pending[id] = PendingPreview(source, entries, revision, now)
        return ImportPreview(id, entries)
    }

    @Synchronized
    fun get(id: UUID): PendingPreview = pending[id]?.takeIf { System.nanoTime() - it.createdAt < lifetime }
        ?: throw StalePreview()
}
