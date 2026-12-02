package io.github.ling71671.robin.http

import java.beans.PropertyEditorSupport
import java.util.UUID

internal const val UUID_PATTERN = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
private val canonicalUuid = Regex(UUID_PATTERN)

internal class UuidEditor : PropertyEditorSupport() {
    override fun setAsText(text: String) {
        require(canonicalUuid.matches(text))
        value = UUID.fromString(text)
    }
}
