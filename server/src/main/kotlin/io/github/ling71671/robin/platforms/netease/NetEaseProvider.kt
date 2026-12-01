package io.github.ling71671.robin.platforms.netease

import tools.jackson.databind.JsonNode

internal class NetEaseAccount(val id: String, val credential: NetEaseCredential)

internal enum class NetEaseQrStatus { SCAN, CONFIRM, AUTHORIZED, EXPIRED, REJECTED }
internal class NetEaseQrResult(val status: NetEaseQrStatus, val credential: NetEaseCredential? = null)

internal data class NetEasePlaylist(val id: String, val name: String, val trackCount: Int?)
internal data class NetEaseTrack(val id: String, val title: String, val artists: List<String>, val album: String?, val durationMs: Long?)
internal data class NetEasePlaylistWarning(val code: String, val message: String)
internal data class NetEasePlaylistTracks(
    val items: List<NetEaseTrack>,
    val total: Int,
    val complete: Boolean,
    val warning: NetEasePlaylistWarning? = null,
)

internal class NetEaseProvider(private val upstream: NetEaseTransport) {
    fun qrKey(): String {
        val reply = upstream.post(NetEaseEndpoint.QR_KEY, mapOf("type" to 3), null)
        val key = reply.body.path("unikey")
        if (reply.code != 200 || !key.isString || key.asString().length !in 1..512) throw NetEaseUnavailable()
        return key.asString()
    }

    fun poll(key: String): NetEaseQrResult {
        val reply = upstream.post(NetEaseEndpoint.QR_CHECK, mapOf("type" to 3, "key" to key), null)
        return when (reply.code) {
            800 -> NetEaseQrResult(NetEaseQrStatus.EXPIRED)
            801 -> NetEaseQrResult(NetEaseQrStatus.SCAN)
            802 -> NetEaseQrResult(NetEaseQrStatus.CONFIRM)
            803 -> {
                val credential = NetEaseCredential.fromCookies(reply.setCookies)
                if (credential == null) NetEaseQrResult(NetEaseQrStatus.REJECTED)
                else NetEaseQrResult(NetEaseQrStatus.AUTHORIZED, credential)
            }
            301, 401, 403 -> NetEaseQrResult(NetEaseQrStatus.REJECTED)
            else -> throw NetEaseUnavailable()
        }
    }

    fun account(credential: NetEaseCredential): NetEaseAccount? {
        val reply = try {
            upstream.post(NetEaseEndpoint.ACCOUNT, emptyMap(), credential)
        } catch (_: NetEaseSignInRequired) {
            return null
        }
        if (reply.code in REJECTED_CODES) return null
        if (reply.code != 200) throw NetEaseUnavailable()
        val account = reply.body.path("account")
        if (account.isNull) return null
        val accountId = account.path("id").providerId() ?: throw NetEaseUnavailable()
        if (reply.body.path("profile").path("userId").providerId() != accountId) throw NetEaseUnavailable()
        return NetEaseAccount(accountId, credential)
    }

    fun playlists(account: NetEaseAccount, checkSession: () -> Unit): List<NetEasePlaylist> {
        val items = linkedMapOf<String, NetEasePlaylist>()
        repeat(MAX_ACCOUNT_PAGES) { page ->
            checkSession()
            val reply = get(
                NetEaseEndpoint.PLAYLISTS,
                mapOf("uid" to account.id, "limit" to ACCOUNT_PAGE_SIZE, "offset" to page * ACCOUNT_PAGE_SIZE, "includeVideo" to true),
                account,
            )
            val rows = reply.path("playlist")
            val more = reply.path("more")
            if (!rows.isArray || !more.isBoolean || rows.size() > ACCOUNT_PAGE_SIZE ||
                (more.asBoolean() && rows.size() != ACCOUNT_PAGE_SIZE)
            ) throw NetEaseUnavailable()
            for (row in rows) {
                val id = row.path("id").providerId() ?: throw NetEaseUnavailable()
                val name = row.path("name").nonblankText() ?: throw NetEaseUnavailable()
                val count = row.path("trackCount").count()
                if (items.putIfAbsent(id, NetEasePlaylist(id, name, count)) != null) throw NetEaseUnavailable()
            }
            if (!more.asBoolean()) {
                checkSession()
                return items.values.toList()
            }
        }
        throw NetEaseUnavailable()
    }

    fun tracks(account: NetEaseAccount, playlistId: String, checkSession: () -> Unit): NetEasePlaylistTracks {
        val selected = playlists(account, checkSession).find { it.id == playlistId } ?: throw NetEasePlaylistNotFound()
        checkSession()
        val manifest = manifest(account, playlistId)
        if (manifest.ids.size != manifest.count || selected.trackCount?.let { it != manifest.count } == true) {
            return partial(emptyList(), manifest.count, "count-mismatch", "The playlist count differs from the ordered track list. Refresh and try again.")
        }
        val tracks = ArrayList<NetEaseTrack>(manifest.count)
        for (page in manifest.ids.chunked(TRACK_PAGE_SIZE)) {
            checkSession()
            val details = readTrackDetails(account, page.toSet())
            checkSession()
            if (details == null) return partial(tracks, manifest.count, "page-unavailable", "A page of track details could not be loaded. Try again.")
            for (id in page) {
                val track = details[id] ?: return partial(
                    tracks, manifest.count, "track-unavailable", "The provider omitted a track or its title. Try again for the full playlist.",
                )
                tracks.add(track)
            }
        }
        checkSession()
        val finalManifest = try {
            manifest(account, playlistId)
        } catch (_: NetEaseUnavailable) {
            return partial(tracks, manifest.count, "playlist-unconfirmed", "The playlist could not be rechecked. Refresh before importing.")
        }
        checkSession()
        if (finalManifest != manifest) {
            return partial(tracks, manifest.count, "playlist-changed", "The playlist changed while it was being read. Refresh and try again.")
        }
        return NetEasePlaylistTracks(tracks, manifest.count, complete = true)
    }

    private data class Manifest(val count: Int, val ids: List<String>)

    private fun manifest(account: NetEaseAccount, playlistId: String): Manifest {
        val playlist = get(NetEaseEndpoint.PLAYLIST_DETAIL, mapOf("id" to playlistId, "n" to 100_000, "s" to 8), account)
            .path("playlist")
        if (playlist.path("id").providerId() != playlistId) throw NetEaseUnavailable()
        val count = playlist.path("trackCount").count() ?: throw NetEaseUnavailable()
        val ids = playlist.path("trackIds")
        if (!ids.isArray) throw NetEaseUnavailable()
        return Manifest(count, ids.mapNotNull { it.path("id").providerId() })
    }

    private fun readTrackDetails(account: NetEaseAccount, wanted: Set<String>): Map<String, NetEaseTrack>? {
        val requestIds = wanted.joinToString(",", "[", "]") { """{"id":$it}""" }
        val rows = try {
            get(NetEaseEndpoint.SONG_DETAIL, mapOf("c" to requestIds), account).path("songs")
        } catch (_: NetEaseUnavailable) {
            return null
        }
        if (!rows.isArray) return null
        val details = mutableMapOf<String, NetEaseTrack>()
        val seen = mutableSetOf<String>()
        for (row in rows) {
            val id = row.path("id").providerId() ?: return null
            if (id !in wanted || !seen.add(id)) return null
            val title = row.path("name").nonblankText() ?: continue
            val artists = row.path("ar").takeIf { it.isArray }
                ?.mapNotNull { it.path("name").nonblankText() }.orEmpty()
            val album = row.path("al").path("name").nonblankText()
            val duration = row.path("dt").takeIf { it.isIntegralNumber }?.asLong()?.takeIf { it >= 0 }
            details[id] = NetEaseTrack(id, title, artists, album, duration)
        }
        return details
    }

    private fun get(endpoint: NetEaseEndpoint, parameters: Map<String, Any>, account: NetEaseAccount): JsonNode {
        val reply = upstream.post(endpoint, parameters, account.credential)
        if (reply.code in REJECTED_CODES) throw NetEaseSignInRequired()
        if (reply.code != 200) throw NetEaseUnavailable()
        return reply.body
    }

    private fun partial(tracks: List<NetEaseTrack>, count: Int, code: String, message: String) =
        NetEasePlaylistTracks(tracks, count, complete = false, warning = NetEasePlaylistWarning(code, message))

    private fun JsonNode.providerId(): String? =
        if (isIntegralNumber || isString) asString().takeIf(PROVIDER_ID::matches) else null

    private fun JsonNode.nonblankText(): String? = if (isString) asString().takeIf(String::isNotBlank) else null

    private fun JsonNode.count(): Int? =
        if (isIntegralNumber && asLong() in 0L..Int.MAX_VALUE.toLong()) asInt() else null

    companion object {
        val PROVIDER_ID = Regex("[1-9][0-9]{0,19}")
        private val REJECTED_CODES = setOf(301, 401, 403)
        private const val TRACK_PAGE_SIZE = 100
        private const val ACCOUNT_PAGE_SIZE = 30
        private const val MAX_ACCOUNT_PAGES = 100
    }
}
