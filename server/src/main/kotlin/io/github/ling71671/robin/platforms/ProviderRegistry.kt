package io.github.ling71671.robin.platforms

import java.time.Clock
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Type-erased routing boundary. The actual challenge, credential and account stay in a typed session manager. */
internal interface PlatformSessions {
    fun start(): ProviderSessionView
    fun poll(id: UUID): ProviderSessionView
    fun cancel(id: UUID)
    fun clear()
    fun playlists(id: UUID): List<ProviderPlaylist>
    fun tracks(id: UUID, playlistId: String): ProviderPlaylistTracks
}

internal class ProviderRegistration private constructor(
    val platform: ProviderPlatform,
    val bind: (ProviderCredentialStore, SessionDirectory, Clock) -> PlatformSessions,
) {
    companion object {
        fun <C : Any, Q : Any, A : Any> of(provider: MusicProvider<C, Q, A>) =
            ProviderRegistration(provider.platform) { store, directory, clock ->
                ProviderSessions(provider, store, directory, clock)
            }
    }
}

internal class SessionDirectory {
    private val sessions = ConcurrentHashMap<UUID, PlatformSessions>()

    fun add(id: UUID, owner: PlatformSessions) {
        check(sessions.putIfAbsent(id, owner) == null)
    }

    fun remove(id: UUID, owner: PlatformSessions) {
        sessions.remove(id, owner)
    }

    fun find(id: UUID): PlatformSessions? = sessions[id]
}

internal class ProviderRegistry(
    registrations: List<ProviderRegistration>,
    private val store: ProviderCredentialStore,
    clock: Clock = Clock.systemUTC(),
) {
    private val directory = SessionDirectory()
    private val platforms = registrations.associate { it.platform to it.bind(store, directory, clock) }

    init {
        require(platforms.size == registrations.size) { "Duplicate music provider registration." }
    }

    fun start(platform: ProviderPlatform) = (platforms[platform] ?: throw ProviderNotEnabled()).start()
    fun session(id: UUID): PlatformSessions = directory.find(id) ?: throw ProviderSessionNotFound()
    fun cancel(id: UUID) { directory.find(id)?.cancel(id) }

    fun clear(platform: ProviderPlatform) {
        val sessions = platforms[platform]
        if (sessions != null) sessions.clear() else credentialOperation { store.clear(platform) }
    }
}

internal inline fun <T> credentialOperation(action: () -> T): T = try {
    action()
} catch (_: RuntimeException) {
    throw ProviderCredentialStoreError()
} catch (_: java.io.IOException) {
    throw ProviderCredentialStoreError()
}
