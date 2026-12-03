package io.github.ling71671.robin.platforms.qqmusic

import java.math.BigInteger
import tools.jackson.databind.JsonNode

internal fun JsonNode.qqText(): String? = if (isString) asString().takeIf(String::isNotBlank) else null

internal fun JsonNode.qqUnsigned(): ULong? =
    if (isIntegralNumber || isString) asString().toULongOrNull()?.takeIf { it.toString() == asString() } else null

internal fun JsonNode.qqCount(): Int? = qqUnsigned()?.takeIf { it <= Int.MAX_VALUE.toULong() }?.toInt()

internal fun JsonNode.qqFlag(): Boolean? = when {
    isBoolean -> asBoolean()
    isIntegralNumber && asString() == "0" -> false
    isIntegralNumber && asString() == "1" -> true
    else -> null
}

internal fun JsonNode.qqField(vararg names: String): JsonNode =
    names.firstOrNull(::has)?.let(::path) ?: path(names.first())

internal data class QqPlaylistId(val id: ULong, val dirId: Int) {
    init {
        require(dirId >= 0 && (id != 0uL || dirId != 0))
    }

    fun encode(): String = "$id-$dirId"
    fun numericId(): BigInteger = BigInteger(id.toString())

    companion object {
        fun decode(encoded: String): QqPlaylistId? {
            val id = encoded.substringBefore('-').toULongOrNull() ?: return null
            val dirId = encoded.substringAfter('-', "").toIntOrNull() ?: return null
            if (dirId < 0 || (id == 0uL && dirId == 0)) return null
            return QqPlaylistId(id, dirId).takeIf { it.encode() == encoded }
        }
    }
}

internal data class QqTrackId(val id: ULong, val type: Int) {
    fun encode(): String = "$id-$type"

    companion object {
        fun parse(row: JsonNode): QqTrackId? {
            val id = row.path("id").qqUnsigned()?.takeIf { it != 0uL } ?: return null
            val type = row.path("type").qqCount() ?: return null
            return QqTrackId(id, type)
        }
    }
}
