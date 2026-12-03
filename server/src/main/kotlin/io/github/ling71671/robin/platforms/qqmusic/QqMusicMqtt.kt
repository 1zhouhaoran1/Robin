package io.github.ling71671.robin.platforms.qqmusic

import com.hivemq.client.mqtt.datatypes.MqttQos
import com.hivemq.client.mqtt.datatypes.MqttUtf8String
import com.hivemq.client.mqtt.MqttClientSslConfig
import com.hivemq.client.mqtt.mqtt5.Mqtt5AsyncClient
import com.hivemq.client.mqtt.mqtt5.Mqtt5Client
import com.hivemq.client.mqtt.mqtt5.Mqtt5ClientConfig
import com.hivemq.client.mqtt.mqtt5.auth.Mqtt5EnhancedAuthMechanism
import com.hivemq.client.mqtt.mqtt5.datatypes.Mqtt5UserProperties
import com.hivemq.client.mqtt.mqtt5.datatypes.Mqtt5UserProperty
import com.hivemq.client.mqtt.mqtt5.exceptions.Mqtt5ConnAckException
import com.hivemq.client.mqtt.mqtt5.message.auth.Mqtt5Auth
import com.hivemq.client.mqtt.mqtt5.message.auth.Mqtt5AuthBuilder
import com.hivemq.client.mqtt.mqtt5.message.auth.Mqtt5EnhancedAuthBuilder
import com.hivemq.client.mqtt.mqtt5.message.connect.Mqtt5Connect
import com.hivemq.client.mqtt.mqtt5.message.connect.connack.Mqtt5ConnAck
import com.hivemq.client.mqtt.mqtt5.message.connect.connack.Mqtt5ConnAckReasonCode
import com.hivemq.client.mqtt.mqtt5.message.disconnect.Mqtt5Disconnect
import com.hivemq.client.mqtt.mqtt5.message.publish.Mqtt5Publish
import com.hivemq.client.mqtt.mqtt5.message.subscribe.Mqtt5Subscribe
import com.hivemq.client.mqtt.mqtt5.message.subscribe.suback.Mqtt5SubAckReasonCode
import io.github.ling71671.robin.platforms.ProviderUnavailable
import io.reactivex.FlowableSubscriber
import io.reactivex.schedulers.Schedulers
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.ThreadLocalRandom
import java.util.concurrent.TimeUnit.SECONDS
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import org.reactivestreams.Subscription

internal fun interface QqMqttTransport {
    fun subscribe(qrId: String, receive: (String?, ByteArray) -> Unit, disconnected: () -> Unit): AutoCloseable
}

internal class QqMusicMqtt(
    private val host: String = "mu.y.qq.com",
    private val port: Int = 443,
    private val tls: MqttClientSslConfig = MqttClientSslConfig.builder().build(),
) : QqMqttTransport {
    override fun subscribe(qrId: String, receive: (String?, ByteArray) -> Unit, disconnected: () -> Unit): AutoCloseable {
        val topic = "management.qrcode_login/$qrId"
        val clientId = "${System.currentTimeMillis()}${ThreadLocalRandom.current().nextInt(1000, 10_000)}"
        var path = HANDSHAKE
        repeat(4) { attempt ->
            val listening = AtomicBoolean()
            val publishes = AtomicReference<Subscription>()
            val client = Mqtt5Client.builder()
                .identifier(clientId).transportConfig().serverHost(host).serverPort(port)
                .socketConnectTimeout(5, SECONDS).mqttConnectTimeout(5, SECONDS).sslConfig(tls)
                .webSocketConfig().serverPath(path).subprotocol("mqtt").handshakeTimeout(5, SECONDS)
                .httpHeaders(HEADERS).applyWebSocketConfig().applyTransportConfig()
                // Deliver PUBLISH on the MQTT event loop before later disconnect notifications.
                .executorConfig().applicationScheduler(Schedulers.trampoline()).applyExecutorConfig()
                .addDisconnectedListener {
                    try {
                        if (listening.getAndSet(false)) disconnected()
                    } finally {
                        publishes.getAndSet(null)?.cancel()
                    }
                }
                .buildAsync()
            val close = AutoCloseable {
                val shouldDisconnect = listening.getAndSet(false)
                publishes.getAndSet(null)?.cancel()
                if (shouldDisconnect) disconnect(client)
            }
            val connect = client.connectWith().keepAlive(45).cleanStart(true).noSessionExpiry()
                .enhancedAuth(AppAuthMethod)
                .userProperties(properties(
                    "tmeAppID" to "qqmusic", "business" to "management", "hashTag" to qrId,
                    "clientTag" to "management.user", "userID" to qrId,
                )).send()
            try {
                connect.get(25, SECONDS)
            } catch (error: ExecutionException) {
                val ack = (error.cause as? Mqtt5ConnAckException)?.mqttMessage ?: throw ProviderUnavailable()
                val redirected = redirectPath(ack)
                if (redirected == null || attempt == 3) throw ProviderUnavailable()
                path = redirected
                return@repeat
            } catch (_: TimeoutException) {
                connect.whenComplete { _, error -> if (error == null) client.disconnect() }
                throw ProviderUnavailable()
            } catch (_: InterruptedException) {
                connect.whenComplete { _, error -> if (error == null) client.disconnect() }
                Thread.currentThread().interrupt()
                throw ProviderUnavailable()
            }

            listening.set(true)
            var subscribed = false
            try {
                val subscription = Mqtt5Subscribe.builder().topicFilter(topic).qos(MqttQos.AT_MOST_ONCE)
                    .userProperties(properties("authorization" to "tmelogin", "pubsub" to "unicast")).build()
                val ack = client.toRx().subscribePublishes(subscription).subscribeSingleFuture(
                    object : FlowableSubscriber<Mqtt5Publish> {
                        override fun onSubscribe(stream: Subscription) {
                            publishes.set(stream)
                            stream.request(Long.MAX_VALUE)
                        }

                        override fun onNext(message: Mqtt5Publish) {
                            if (message.topic.toString() == topic) {
                                val type = message.userProperties.asList().lastOrNull { it.name.toString() == "type" }
                                receive(type?.value?.toString(), message.payloadAsBytes)
                            }
                        }

                        override fun onError(error: Throwable) {
                            if (listening.get()) disconnected()
                        }

                        override fun onComplete() = Unit
                    }
                ).get(6, SECONDS)
                if (ack.reasonCodes.singleOrNull() != Mqtt5SubAckReasonCode.GRANTED_QOS_0) {
                    throw ProviderUnavailable()
                }
                subscribed = true
                return close
            } catch (_: ExecutionException) {
                throw ProviderUnavailable()
            } catch (_: TimeoutException) {
                throw ProviderUnavailable()
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                throw ProviderUnavailable()
            } finally {
                if (!subscribed) close.close()
            }
        }
        throw ProviderUnavailable()
    }

    private fun disconnect(client: Mqtt5AsyncClient) {
        try {
            client.disconnect().get(2, SECONDS)
        } catch (_: ExecutionException) {
            // The network may already be closed.
        } catch (_: TimeoutException) {
            // The asynchronous disconnect continues independently.
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
    }

    private fun redirectPath(ack: Mqtt5ConnAck): String? {
        if (ack.reasonCode != Mqtt5ConnAckReasonCode.USE_ANOTHER_SERVER &&
            ack.reasonCode != Mqtt5ConnAckReasonCode.SERVER_MOVED) return null
        val node = ack.serverReference.orElse(null)?.toString() ?: return null
        // QQ carries its node address as a path segment on the original TLS host.
        if (!Regex("[A-Za-z0-9.\\-]+:[0-9]{1,5}").matches(node)) return null
        return "$HANDSHAKE/$node"
    }

    private fun properties(vararg entries: Pair<String, String>) =
        Mqtt5UserProperties.of(entries.map { (name, value) -> Mqtt5UserProperty.of(name, value) })

    private companion object {
        const val HANDSHAKE = "/ws/handshake"
        val HEADERS = mapOf(
            "Origin" to "https://y.qq.com", "Referer" to "https://y.qq.com/",
            "User-Agent" to "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
        )
    }
}

/** QQ identifies the APP QR handshake with a method and sends the outcome in PUBLISH messages. */
private object AppAuthMethod : Mqtt5EnhancedAuthMechanism {
    override fun getMethod(): MqttUtf8String = MqttUtf8String.of("pass")
    override fun getTimeout() = 5
    override fun onAuth(config: Mqtt5ClientConfig, connect: Mqtt5Connect, auth: Mqtt5EnhancedAuthBuilder) =
        CompletableFuture.completedFuture<Void>(null)

    override fun onContinue(config: Mqtt5ClientConfig, auth: Mqtt5Auth, reply: Mqtt5AuthBuilder) =
        CompletableFuture.completedFuture(false)

    override fun onAuthSuccess(config: Mqtt5ClientConfig, ack: Mqtt5ConnAck) =
        CompletableFuture.completedFuture(true)

    override fun onReAuth(config: Mqtt5ClientConfig, auth: Mqtt5AuthBuilder) =
        CompletableFuture.failedFuture<Void>(ProviderUnavailable())

    override fun onReAuthSuccess(config: Mqtt5ClientConfig, auth: Mqtt5Auth) = CompletableFuture.completedFuture(false)
    override fun onAuthRejected(config: Mqtt5ClientConfig, ack: Mqtt5ConnAck) = Unit
    override fun onReAuthRejected(config: Mqtt5ClientConfig, disconnect: Mqtt5Disconnect) = Unit
    override fun onAuthError(config: Mqtt5ClientConfig, error: Throwable) = Unit
    override fun onReAuthError(config: Mqtt5ClientConfig, error: Throwable) = Unit
}
