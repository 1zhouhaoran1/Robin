package io.github.ling71671.robin.platforms.netease

import io.github.ling71671.robin.platforms.InvalidProviderRequest
import io.github.ling71671.robin.platforms.MusicProvider
import io.github.ling71671.robin.platforms.ProviderAccount
import io.github.ling71671.robin.platforms.ProviderAuthorization
import io.github.ling71671.robin.platforms.ProviderChallenge
import io.github.ling71671.robin.platforms.ProviderPlatform
import io.github.ling71671.robin.platforms.ProviderPlaylist
import io.github.ling71671.robin.platforms.ProviderPlaylistNotFound
import io.github.ling71671.robin.platforms.ProviderPlaylistTracks
import io.github.ling71671.robin.platforms.ProviderPlaylistWarning
import io.github.ling71671.robin.platforms.ProviderQrChallenge
import io.github.ling71671.robin.platforms.ProviderSignInRequired
import io.github.ling71671.robin.platforms.ProviderTrack
import io.github.ling71671.robin.platforms.ProviderUnavailable
import io.github.ling71671.robin.platforms.ProviderWarningCode
import java.time.Clock
import tools.jackson.databind.JsonNode

internal class NetEaseProvider(private val upstream: NetEaseTransport) :
    MusicProvider<NetEaseCredential, String, NetEaseCredential> {
    override val platform = ProviderPlatform.NETEASE

    override fun decodeCredential(bytes: ByteArray) = NetEaseCredential.decode(bytes)
    override fun encodeCredential(credential: NetEaseCredential) = credential.encode()

    override fun startChallenge(clock: Clock): ProviderChallenge<String> {
        val key = qrKey()
        return ProviderChallenge(
            ProviderQrChallenge("https://music.163.com/login?codekey=" + formValue(key), clock.instant().plusSeconds(180)),
            key, pollAfterMs = 2500, maxBackoffMs = 10000,
        )
    }

    private fun qrKey(): String {
        val reply = upstream.post(NetEaseEndpoint.QR_KEY, mapOf("type" to 3), null)
        val key = reply.body.path("unikey")
        if (reply.code != 200 || !key.isString || key.asString().length !in 1..512) throw ProviderUnavailable()
        return key.asString()
    }

    override fun pollChallenge(challenge: String): ProviderAuthorization<NetEaseCredential> {
        val reply = upstream.post(NetEaseEndpoint.QR_CHECK, mapOf("type" to 3, "key" to challenge), null)
        return when (reply.code) {
            800 -> ProviderAuthorization.Expired
            801 -> ProviderAuthorization.WaitingForScan
            802 -> ProviderAuthorization.WaitingForConfirmation
            803 -> {
                val credential = NetEaseCredential.fromCookies(reply.setCookies)
                if (credential == null) ProviderAuthorization.Rejected
                else ProviderAuthorization.Authorized(credential)
            }
            301, 401, 403 -> ProviderAuthorization.Rejected
            else -> throw ProviderUnavailable()
        }
    }

    override fun verifyAccount(credential: NetEaseCredential): ProviderAccount<NetEaseCredential>? {
        val reply = try {
            upstream.post(NetEaseEndpoint.ACCOUNT, emptyMap(), credential)
        } catch (_: ProviderSignInRequired) {
            return null
        }
        if (reply.code in REJECTED_CODES) return null
        if (reply.code != 200) throw ProviderUnavailable()
        val account = reply.body.path("account")
        if (account.isNull) return null
        val accountId = account.path("id").providerId() ?: throw ProviderUnavailable()
        if (reply.body.path("profile").path("userId").providerId() != accountId) throw ProviderUnavailable()
        return ProviderAccount(accountId, credential)
    }

    override fun playlists(account: ProviderAccount<NetEaseCredential>, checkSession: () -> Unit): List<ProviderPlaylist> {
        val items = linkedMapOf<String, ProviderPlaylist>()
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
            ) throw ProviderUnavailable()
            for (row in rows) {
                val id = row.path("id").providerId() ?: throw ProviderUnavailable()
                val name = row.path("name").nonblankText() ?: throw ProviderUnavailable()
                val count = row.path("trackCount").count()
                if (items.putIfAbsent(id, ProviderPlaylist(id, name, count)) != null) throw ProviderUnavailable()
            }
            if (!more.asBoolean()) {
                checkSession()
                return items.values.toList()
            }
        }
        throw ProviderUnavailable()
    }

    override fun tracks(account: ProviderAccount<NetEaseCredential>, playlistId: String, checkSession: () -> Unit): ProviderPlaylistTracks {
        if (!PROVIDER_ID.matches(playlistId)) throw InvalidProviderRequest()
        val selected = playlists(account, checkSession).find { it.id == playlistId } ?: throw ProviderPlaylistNotFound()
        checkSession()
        val manifest = manifest(account, playlistId)
        if (manifest.ids.size != manifest.count || selected.trackCount?.let { it != manifest.count } == true) {
            return partial(emptyList(), manifest.count, ProviderWarningCode.COUNT_MISMATCH, "The playlist count differs from the ordered track list. Refresh and try again.")
        }
        val tracks = ArrayList<ProviderTrack>(manifest.count)
        for (page in manifest.ids.chunked(TRACK_PAGE_SIZE)) {
            checkSession()
            val details = readTrackDetails(account, page.toSet())
            checkSession()
            if (details == null) return partial(tracks, manifest.count, ProviderWarningCode.PAGE_UNAVAILABLE, "A page of track details could not be loaded. Try again.")
            for (id in page) {
                val track = details[id] ?: return partial(
                    tracks, manifest.count, ProviderWarningCode.TRACK_UNAVAILABLE, "The provider omitted a track or its title. Try again for the full playlist.",
                )
                tracks.add(track)
            }
        }
        checkSession()
        val finalManifest = try {
            manifest(account, playlistId)
        } catch (_: ProviderUnavailable) {
            return partial(tracks, manifest.count, ProviderWarningCode.PLAYLIST_UNCONFIRMED, "The playlist could not be rechecked. Refresh before importing.")
        }
        checkSession()
        if (finalManifest != manifest) {
            return partial(tracks, manifest.count, ProviderWarningCode.PLAYLIST_CHANGED, "The playlist changed while it was being read. Refresh and try again.")
        }
        return ProviderPlaylistTracks(tracks, manifest.count, complete = true)
    }

    private data class Manifest(val count: Int, val ids: List<String>)

    private fun manifest(account: ProviderAccount<NetEaseCredential>, playlistId: String): Manifest {
        val playlist = get(NetEaseEndpoint.PLAYLIST_DETAIL, mapOf("id" to playlistId, "n" to 100_000, "s" to 8), account)
            .path("playlist")
        if (playlist.path("id").providerId() != playlistId) throw ProviderUnavailable()
        val count = playlist.path("trackCount").count() ?: throw ProviderUnavailable()
        val ids = playlist.path("trackIds")
        if (!ids.isArray) throw ProviderUnavailable()
        return Manifest(count, ids.mapNotNull { it.path("id").providerId() })
    }

    private fun readTrackDetails(account: ProviderAccount<NetEaseCredential>, wanted: Set<String>): Map<String, ProviderTrack>? {
        val requestIds = wanted.joinToString(",", "[", "]") { """{"id":$it}""" }
        val rows = try {
            get(NetEaseEndpoint.SONG_DETAIL, mapOf("c" to requestIds), account).path("songs")
        } catch (_: ProviderUnavailable) {
            return null
        }
        if (!rows.isArray) return null
        val details = mutableMapOf<String, ProviderTrack>()
        val seen = mutableSetOf<String>()
        for (row in rows) {
            val id = row.path("id").providerId() ?: return null
            if (id !in wanted || !seen.add(id)) return null
            val title = row.path("name").nonblankText() ?: continue
            val artists = row.path("ar").takeIf { it.isArray }
                ?.mapNotNull { it.path("name").nonblankText() }.orEmpty()
            val album = row.path("al").path("name").nonblankText()
            val duration = row.path("dt").takeIf { it.isIntegralNumber }?.asLong()?.takeIf { it >= 0 }
            details[id] = ProviderTrack(id, title, artists, album, duration)
        }
        return details
    }

    private fun get(endpoint: NetEaseEndpoint, parameters: Map<String, Any>, account: ProviderAccount<NetEaseCredential>): JsonNode {
        val reply = upstream.post(endpoint, parameters, account.context)
        if (reply.code in REJECTED_CODES) throw ProviderSignInRequired()
        if (reply.code != 200) throw ProviderUnavailable()
        return reply.body
    }

    private fun partial(tracks: List<ProviderTrack>, count: Int, code: ProviderWarningCode, message: String) =
        ProviderPlaylistTracks(tracks, count, complete = false, warning = ProviderPlaylistWarning(code, message))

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
