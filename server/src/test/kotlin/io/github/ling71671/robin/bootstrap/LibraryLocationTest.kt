package io.github.ling71671.robin.bootstrap

import java.nio.file.Paths
import kotlin.test.Test
import kotlin.test.assertEquals

class LibraryLocationTest {

    @Test
    fun `windows uses the per-user LocalAppData directory`() {
        val path = LibraryLocation.defaultDatabasePath(
            osName = "Windows 11",
            userHome = "C:\\Users\\synthetic",
            localAppData = "C:\\Users\\synthetic\\AppData\\Local",
            xdgDataHome = null,
        )
        assertEquals(Paths.get("C:\\Users\\synthetic\\AppData\\Local", "Robin", "robin.db"), path)
    }

    @Test
    fun `windows falls back to the user home when LocalAppData is unset`() {
        val path = LibraryLocation.defaultDatabasePath("Windows 11", "C:\\Users\\synthetic", null, null)
        assertEquals(Paths.get("C:\\Users\\synthetic", "AppData", "Local", "Robin", "robin.db"), path)
    }

    @Test
    fun `macOS uses Application Support`() {
        val path = LibraryLocation.defaultDatabasePath("Mac OS X", "/Users/synthetic", null, null)
        assertEquals(Paths.get("/Users/synthetic", "Library", "Application Support", "Robin", "robin.db"), path)
    }

    @Test
    fun `linux honours XDG_DATA_HOME`() {
        val path = LibraryLocation.defaultDatabasePath("Linux", "/home/synthetic", null, "/var/lib/synthetic-data")
        assertEquals(Paths.get("/var/lib/synthetic-data", "Robin", "robin.db"), path)
    }

    @Test
    fun `linux falls back to the local share directory`() {
        val path = LibraryLocation.defaultDatabasePath("Linux", "/home/synthetic", null, null)
        assertEquals(Paths.get("/home/synthetic", ".local", "share", "Robin", "robin.db"), path)
    }
}
