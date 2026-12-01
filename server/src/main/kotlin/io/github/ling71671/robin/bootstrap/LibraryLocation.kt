package io.github.ling71671.robin.bootstrap

import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.Paths
import org.springframework.core.env.Environment

/**
 * Resolves the SQLite library file for the current OS user.
 *
 * Set `robin.library-path` to keep the library elsewhere, for example in tests. Otherwise
 * the library lives in the user's Robin application-data directory, so the same file is
 * opened on every launch and tracks survive a restart.
 */
object LibraryLocation {

    const val LIBRARY_PATH_PROPERTY = "robin.library-path"
    const val DATA_DIR_PROPERTY = "robin.data-dir"
    const val DATABASE_FILE_NAME = "robin.db"

    fun resolve(environment: Environment): Path {
        environment.getProperty(LIBRARY_PATH_PROPERTY)?.trim()?.takeIf { it.isNotEmpty() }?.let {
            return Paths.get(it)
        }
        environment.getProperty(DATA_DIR_PROPERTY)?.trim()?.takeIf { it.isNotEmpty() }?.let {
            return Paths.get(it).resolve(DATABASE_FILE_NAME)
        }
        return defaultDatabasePath(
            osName = System.getProperty("os.name") ?: "",
            userHome = System.getProperty("user.home") ?: ".",
            localAppData = System.getenv("LOCALAPPDATA"),
            xdgDataHome = System.getenv("XDG_DATA_HOME"),
        )
    }

    /** Pure function so the per-platform layout can be verified without touching the real user profile. */
    fun defaultDatabasePath(osName: String, userHome: String, localAppData: String?, xdgDataHome: String?): Path {
        val os = osName.lowercase()
        val dataDirectory = when {
            os.startsWith("windows") ->
                Paths.get(localAppData?.takeIf { it.isNotBlank() } ?: Paths.get(userHome, "AppData", "Local").toString(), "Robin")

            os.startsWith("mac") || os.startsWith("darwin") ->
                Paths.get(userHome, "Library", "Application Support", "Robin")

            else ->
                Paths.get(xdgDataHome?.takeIf { it.isNotBlank() } ?: Paths.get(userHome, ".local", "share").toString(), "Robin")
        }
        return dataDirectory.resolve(DATABASE_FILE_NAME)
    }

    /** Makes sure the parent directory exists and returns the absolute path to hand to JDBC. */
    fun prepare(path: Path): Path {
        val absolute = path.toAbsolutePath().normalize()
        Files.createDirectories(absolute.parent)
        return absolute
    }
}
