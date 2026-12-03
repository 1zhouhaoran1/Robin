package io.github.ling71671.robin.platforms.netease


internal class NetEaseCredential private constructor(val cookies: Map<String, String>) {
    fun encode(): ByteArray = cookies.entries.joinToString("\n") { (name, value) -> "$name=$value" }.toByteArray()

    companion object {
        fun decode(bytes: ByteArray): NetEaseCredential? = fromCookies(bytes.decodeToString().lineSequence().toList())

        private val allowed = setOf("MUSIC_U", "__csrf", "NMTID")
        private val cookieValue = Regex("[\\x21\\x23-\\x2B\\x2D-\\x3A\\x3C-\\x5B\\x5D-\\x7E]{1,4096}")

        fun extract(setCookies: List<String>): Map<String, String> = buildMap {
            for (entry in setCookies) {
                val pair = entry.substringBefore(';').trim()
                val name = pair.substringBefore('=')
                val value = pair.substringAfter('=', "")
                if (name in allowed && cookieValue.matches(value)) put(name, value)
            }
        }

        fun fromCookies(setCookies: List<String>): NetEaseCredential? {
            val cookies = extract(setCookies)
            return if ("MUSIC_U" in cookies) NetEaseCredential(cookies) else null
        }
    }
}
