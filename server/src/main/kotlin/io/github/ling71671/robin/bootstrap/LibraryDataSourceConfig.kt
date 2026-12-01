package io.github.ling71671.robin.bootstrap

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import java.util.Properties
import javax.sql.DataSource
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment

/**
 * Opens the local SQLite library with the connection settings from the architecture:
 * enforced foreign keys, a bounded busy timeout and WAL journaling.
 *
 * Robin is a single-user local service, so one pooled connection keeps SQLite's
 * one-writer rule simple and every request reuses the same open file.
 */
@Configuration
class LibraryDataSourceConfig {

    @Bean
    fun libraryDataSource(environment: Environment): DataSource {
        val libraryPath = LibraryLocation.prepare(LibraryLocation.resolve(environment))
        val config = HikariConfig().apply {
            poolName = "robin-library"
            jdbcUrl = "jdbc:sqlite:${libraryPath.toString().replace('\\', '/')}"
            maximumPoolSize = 1
            minimumIdle = 1
            dataSourceProperties = Properties().apply {
                setProperty("foreign_keys", "on")
                setProperty("journal_mode", "WAL")
                setProperty("busy_timeout", "5000")
            }
        }
        return HikariDataSource(config)
    }
}
