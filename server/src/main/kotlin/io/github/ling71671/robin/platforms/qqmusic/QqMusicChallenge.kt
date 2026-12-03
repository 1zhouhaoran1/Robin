package io.github.ling71671.robin.platforms.qqmusic

import java.time.Duration
import tools.jackson.core.JacksonException
import tools.jackson.databind.json.JsonMapper

internal sealed interface QqLoginEvent {
    data object Waiting : QqLoginEvent
    data object Scanned : QqLoginEvent
    data object Rejected : QqLoginEvent
    data object Expired : QqLoginEvent
    data object Failed : QqLoginEvent
    class Cookies(val musicId: ULong, val key: String) : QqLoginEvent
}

internal class QqMusicChallenge(val id: String) : AutoCloseable {
    private var event: QqLoginEvent = QqLoginEvent.Waiting
    private var connection: AutoCloseable? = null
    private var expiry: Thread? = null
    private var closed = false

    fun attach(subscription: AutoCloseable, remaining: Duration) {
        val release = synchronized(this) {
            if (closed || remaining.isNegative || remaining.isZero) {
                closed = true
                event = QqLoginEvent.Expired
                true
            } else {
                if (!terminal()) connection = subscription
                expiry = Thread.startVirtualThread {
                    try {
                        Thread.sleep(remaining)
                        close()
                    } catch (_: InterruptedException) {
                        // Session ended before its deadline.
                    }
                }
                terminal()
            }
        }
        if (release) subscription.close()
    }

    @Synchronized
    fun currentEvent(): QqLoginEvent = event

    fun receive(type: String?, payload: ByteArray) {
        val next = when (type) {
            "scanned" -> QqLoginEvent.Scanned
            "canceled" -> QqLoginEvent.Rejected
            "timeout" -> QqLoginEvent.Expired
            "loginFailed" -> QqLoginEvent.Failed
            "cookies" -> parseCookies(payload) ?: QqLoginEvent.Failed
            else -> return
        }
        record(next)
    }

    fun record(next: QqLoginEvent) {
        val release = synchronized(this) {
            if (closed || terminal()) return
            event = next
            if (terminal()) takeConnection() else null
        }
        // MQTT listeners must return without waiting for the client to disconnect.
        if (release != null) Thread.startVirtualThread { release.close() }
    }

    override fun close() {
        val release = synchronized(this) {
            if (closed) return
            closed = true
            event = QqLoginEvent.Expired
            expiry?.takeUnless { it === Thread.currentThread() }?.interrupt()
            expiry = null
            takeConnection()
        }
        release?.close()
    }

    private fun terminal() = event != QqLoginEvent.Waiting && event != QqLoginEvent.Scanned

    private fun takeConnection() = connection.also { connection = null }

    private fun parseCookies(payload: ByteArray): QqLoginEvent.Cookies? {
        if (payload.isEmpty() || payload.size > 16_384) return null
        val cookies = try {
            mapper.readTree(payload).path("cookies")
        } catch (_: JacksonException) {
            return null
        }
        val id = cookies.path("qqmusic_uin").path("value").qqUnsigned()?.takeIf { it > 0uL } ?: return null
        val key = cookies.path("qqmusic_key").path("value").qqText()?.takeIf(::isToken) ?: return null
        return QqLoginEvent.Cookies(id, key)
    }

    private companion object {
        val mapper = JsonMapper()
    }
}
