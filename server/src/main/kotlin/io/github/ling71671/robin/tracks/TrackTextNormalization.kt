package io.github.ling71671.robin.tracks

private val whitespaceRun = Regex("[\\p{javaWhitespace}\\p{javaSpaceChar}]+")

/** Case-insensitive, whitespace-collapsed form used for search and import matching. */
internal fun normalizeTrackText(value: String): String =
    value.trim().lowercase().replace(whitespaceRun, " ")
