package io.github.ling71671.robin.platforms.qqmusic

import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

internal class QqMusicCredential private constructor(
    val musicId: ULong,
    val musicKey: String,
    val encryptedUin: String,
    val loginType: Int,
    val expiresAt: Long?,
) {
    fun encode(): ByteArray = mapper.writeValueAsBytes(
        mapOf(
            "version" to 1,
            "musicid" to musicId.toString(),
            "musickey" to musicKey,
            "encryptUin" to encryptedUin,
            "loginType" to loginType,
            "expiresAt" to expiresAt,
        ),
    )

    companion object {
        private val mapper = JsonMapper()

        fun decode(bytes: ByteArray): QqMusicCredential? {
            if (bytes.isEmpty() || bytes.size > 16_384) return null
            val node = try {
                mapper.readTree(bytes)
            } catch (_: JacksonException) {
                return null
            }
            if (node.path("version").qqCount() != 1) return null
            val expiry = node.path("expiresAt")
            val expiresAt = if (expiry.isNull) null else expiry.qqPositiveLong() ?: return null
            return parse(node, expiresAt)
        }

        fun fromLogin(node: JsonNode): QqMusicCredential? {
            val created = node.path("musickeyCreateTime").qqPositiveLong()
            val lifetime = node.path("keyExpiresIn").qqPositiveLong()
            val expiry = if (created != null && lifetime != null && created <= Long.MAX_VALUE - lifetime) {
                created + lifetime
            } else null
            return parse(node, expiry)
        }

        private fun parse(node: JsonNode, expiresAt: Long?): QqMusicCredential? {
            val id = node.path("musicid").qqUnsigned()?.takeIf { it > 0uL } ?: return null
            val key = node.path("musickey").qqText()?.takeIf(::isToken) ?: return null
            val encrypted = node.path("encryptUin").qqText()?.takeIf(::isToken) ?: return null
            val type = if (node.has("loginType")) node.path("loginType").qqCount() ?: return null
                else if (key.startsWith("W_X")) 1 else 2
            if (type == 0) return null
            return QqMusicCredential(id, key, encrypted, type, expiresAt)
        }

        private fun JsonNode.qqPositiveLong(): Long? =
            qqUnsigned()?.takeIf { it in 1uL..Long.MAX_VALUE.toULong() }?.toLong()
    }
}

internal fun isToken(value: String): Boolean =
    value.isNotEmpty() && value.length <= 4096 && value.all { it in '!'..'~' }
