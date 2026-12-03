package io.github.ling71671.robin.platforms.kugou

import io.github.ling71671.robin.platforms.*
import java.time.Clock
import java.util.Base64
import tools.jackson.databind.JsonNode

internal class KugouCredential(val userId: String, val token: String)
internal class KugouChallenge(val key: String)
internal class KugouAccountContext(val credential: KugouCredential)
internal class KugouPlaylist(val globalId: String, val listId: String, val name: String, val count: Int?, val created: Boolean) {
    val id: String get() = listOf(globalId, listId).joinToString(".") {
        Base64.getUrlEncoder().withoutPadding().encodeToString(it.toByteArray())
    }
    fun view() = ProviderPlaylist(id, name, count)

    companion object {
        fun identifiers(value: String): Pair<String, String>? {
            val parts = value.split('.', limit = 2)
            if (parts.size != 2 || parts.any(String::isEmpty)) return null
            return try {
                val decoded = parts.map { Base64.getUrlDecoder().decode(it).decodeToString(throwOnInvalidSequence = true) }
                decoded[0] to decoded[1]
            } catch (_: IllegalArgumentException) {
                null
            } catch (_: java.nio.charset.CharacterCodingException) {
                null
            }
        }
    }
}

internal fun JsonNode.nonblankText() = takeIf { it.isString }?.asString()?.takeIf(String::isNotBlank)
internal fun JsonNode.id(): String? = if (isIntegralNumber) asString() else nonblankText()
internal fun JsonNode.count(): Int? = id()?.toIntOrNull()?.takeIf { it >= 0 }
internal fun JsonNode.rows(): List<JsonNode> = when {
    isNull -> emptyList()
    isArray -> toList()
    else -> throw ProviderUnavailable()
}

internal class KugouProvider(private val http: KugouTransport) :
    MusicProvider<KugouCredential, KugouChallenge, KugouAccountContext> {
    override val platform = ProviderPlatform.KUGOU
    private fun credential(data: JsonNode): KugouCredential? {
        val user = data.path("userid").id()?.takeIf { it.toLongOrNull()?.let { n -> n > 0 } == true } ?: return null
        val token = data.path("token").nonblankText()?.takeIf { it.length <= 8192 && it.none(Char::isISOControl) } ?: return null
        return KugouCredential(user, token)
    }
    override fun decodeCredential(bytes: ByteArray) = try {
        credential(json.readTree(bytes))
    } catch (_: tools.jackson.core.JacksonException) { null }

    override fun encodeCredential(credential: KugouCredential): ByteArray =
        json.writeValueAsBytes(mapOf("userid" to credential.userId, "token" to credential.token))

    override fun startChallenge(clock: Clock): ProviderChallenge<KugouChallenge> {
        val data = http.read(Operation.KEY, emptyMap(), null)
        val key = data.path("qrcode").nonblankText()?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{1,512}")) } ?: throw ProviderUnavailable()
        val qr = ProviderQrChallenge(qrContent(key), clock.instant().plusSeconds(180))
        return ProviderChallenge(qr, KugouChallenge(key), 2000, 8000)
    }

    override fun pollChallenge(challenge: KugouChallenge): ProviderAuthorization<KugouCredential> {
        val data = try {
            http.read(Operation.POLL, mapOf("qrcode" to challenge.key), null)
        } catch (_: ProviderSignInRequired) { return ProviderAuthorization.Rejected }
        return when (data.path("status").count()) {
            0 -> ProviderAuthorization.Expired
            1 -> ProviderAuthorization.WaitingForScan
            2 -> ProviderAuthorization.WaitingForConfirmation
            4 -> credential(data)?.let { ProviderAuthorization.Authorized(it) } ?: ProviderAuthorization.Failed
            else -> ProviderAuthorization.Failed
        }
    }

    private fun page(credential: KugouCredential, number: Int, size: Int) =
        http.read(Operation.LIST, mapOf("total_ver" to 979, "type" to 2, "page" to number, "pagesize" to size), credential)

    override fun verifyAccount(credential: KugouCredential): ProviderAccount<KugouAccountContext>? {
        val data = try { page(credential, 1, 1) } catch (_: ProviderSignInRequired) { return null }
        val user = data.path("userid").id() ?: throw ProviderUnavailable()
        if (user != credential.userId) return null
        data.path("list_count").count() ?: throw ProviderUnavailable()
        return ProviderAccount(user, KugouAccountContext(credential))
    }

    private fun accountLists(account: ProviderAccount<KugouAccountContext>, check: () -> Unit): List<KugouPlaylist> {
        val lists = mutableListOf<KugouPlaylist>()
        val globals = mutableSetOf<String>()
        val locals = mutableSetOf<String>()
        var total: Int? = null
        var collected: Int? = null
        val pageSize = 4
        var number = 1
        while (true) {
            check()
            val data = page(account.context.credential, number, pageSize)
            if (data.path("userid").id() != account.id) throw ProviderSignInRequired()
            val count = data.path("list_count").count() ?: throw ProviderUnavailable()
            val saved = data.path("collect_count").count() ?: throw ProviderUnavailable()
            if (saved > count || (total != null && (total != count || collected != saved))) throw ProviderUnavailable()
            total = count
            collected = saved
            if (data.has("page") && data.path("page").count() != number) throw ProviderUnavailable()
            val rows = data.path("info").rows()
            if (rows.size != minOf(pageSize, count - lists.size)) throw ProviderUnavailable()
            if (rows.isEmpty()) {
                if (lists.count { !it.created } != saved) throw ProviderUnavailable()
                return lists
            }
            for (row in rows) {
                val global = row.path("global_collection_id").id() ?: throw ProviderUnavailable()
                val local = row.path("listid").id() ?: throw ProviderUnavailable()
                if (!globals.add(global) || !locals.add(local)) throw ProviderUnavailable()
                val owner = row.path("list_create_userid").id() ?: throw ProviderUnavailable()
                lists += KugouPlaylist(global, local, row.path("name").nonblankText() ?: throw ProviderUnavailable(),
                    row.path("count").count(), owner == account.id)
            }
            number++
        }
    }

    override fun playlists(account: ProviderAccount<KugouAccountContext>, checkSession: () -> Unit) =
        accountLists(account, checkSession).map(KugouPlaylist::view)

    override fun tracks(account: ProviderAccount<KugouAccountContext>, playlistId: String, checkSession: () -> Unit): ProviderPlaylistTracks {
        val ids = KugouPlaylist.identifiers(playlistId) ?: throw ProviderPlaylistNotFound()
        val selected = accountLists(account, checkSession).find { it.globalId == ids.first && it.listId == ids.second && it.id == playlistId }
            ?: throw ProviderPlaylistNotFound()
        return KugouTracks(http, account.context.credential, selected, checkSession).read()
    }
}
