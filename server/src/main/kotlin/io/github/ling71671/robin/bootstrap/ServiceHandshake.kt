package io.github.ling71671.robin.bootstrap

import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.PrintStream
import kotlin.concurrent.thread
import kotlin.system.exitProcess
import org.springframework.boot.runApplication
import org.springframework.context.ConfigurableApplicationContext
import io.github.ling71671.robin.RobinApplication

/**
 * Startup handshake between the CLI (the parent) and the local service, as described in the
 * architecture:
 *
 * 1. The CLI starts the service with `--robin.handshake.enabled=true` and writes the
 *    per-launch token to the child's stdin as one line. The token never appears on a
 *    command line, where other local processes could read it.
 * 2. The service runs with that token, binds loopback on an OS-assigned port, and prints
 *    `robin-ready <port>` to stdout once the local API is up.
 * 3. When the CLI closes stdin, the service releases the library and exits.
 *
 * stdout carries only the handshake line from this class; anything else the service
 * writes there is log output, which the CLI forwards to its own stderr.
 */
object ServiceHandshake {

    const val ENABLED_PROPERTY = "robin.handshake.enabled"
    const val READY_PREFIX = "robin-ready "

    fun isEnabled(args: Array<out String>): Boolean =
        args.any { it == "--$ENABLED_PROPERTY" || it == "--$ENABLED_PROPERTY=true" }

    /** Reads the first line of stdin as the token and rejects anything that is not a single word. */
    fun readToken(stdin: BufferedReader): String {
        val line = stdin.readLine()
            ?: throw IllegalStateException("The launcher closed stdin before sending the local API token.")
        val token = line.trim()
        require(token.isNotEmpty() && token.none { it.isWhitespace() }) {
            "The local API token must be a non-empty single line."
        }
        return token
    }

    /** Writes the readiness line once the web server is bound. */
    fun reportReady(context: ConfigurableApplicationContext, stdout: PrintStream) {
        val port = context.environment.getProperty("local.server.port", Int::class.java)
            ?: throw IllegalStateException("The local service did not report a bound port.")
        stdout.println("$READY_PREFIX$port")
        stdout.flush()
    }

    /**
     * Drains stdin on a daemon thread and shuts the context down cleanly when the parent
     * closes it. The process exits afterwards so no thread can keep it alive; tests pass
     * their own `exit` to keep the test JVM running.
     */
    fun awaitParentExit(
        stdin: BufferedReader,
        context: ConfigurableApplicationContext,
        exit: (Int) -> Unit = ::exitProcess,
    ) {
        thread(name = "robin-parent-watch", isDaemon = true) {
            runCatching { while (stdin.read() != -1) { /* wait for the parent to close stdin */ } }
            runCatching { context.close() }
            exit(0)
        }
    }

    /** Runs the whole handshake: read token, start, report ready, then wait for the parent. */
    fun launch(
        args: Array<out String>,
        stdin: BufferedReader,
        stdout: PrintStream,
        exit: (Int) -> Unit = ::exitProcess,
    ): ConfigurableApplicationContext {
        val token = readToken(stdin)
        val context = runApplication<RobinApplication>(*args, "--robin.local-api.token=$token")
        reportReady(context, stdout)
        awaitParentExit(stdin, context, exit)
        return context
    }

    fun launchFromSystemStreams(args: Array<out String>): ConfigurableApplicationContext =
        launch(args, BufferedReader(InputStreamReader(System.`in`, Charsets.UTF_8)), System.out)
}
