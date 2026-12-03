package io.github.ling71671.robin.platforms.qqmusic

import io.github.ling71671.robin.platforms.ProviderUnavailable
import io.netty.bootstrap.Bootstrap
import io.netty.buffer.ByteBuf
import io.netty.buffer.ByteBufUtil
import io.netty.channel.ChannelFutureListener
import io.netty.channel.ChannelHandlerContext
import io.netty.channel.ChannelInitializer
import io.netty.channel.ChannelOption
import io.netty.channel.MultiThreadIoEventLoopGroup
import io.netty.channel.SimpleChannelInboundHandler
import io.netty.channel.nio.NioIoHandler
import io.netty.channel.socket.SocketChannel
import io.netty.channel.socket.nio.NioSocketChannel
import io.netty.handler.codec.MessageToMessageCodec
import io.netty.handler.codec.http.DefaultHttpHeaders
import io.netty.handler.codec.http.HttpClientCodec
import io.netty.handler.codec.http.HttpObjectAggregator
import io.netty.handler.codec.http.websocketx.BinaryWebSocketFrame
import io.netty.handler.codec.http.websocketx.WebSocketClientProtocolConfig
import io.netty.handler.codec.http.websocketx.WebSocketClientProtocolHandler
import io.netty.handler.codec.http.websocketx.WebSocketFrameAggregator
import io.netty.handler.codec.mqtt.MqttConnAckMessage
import io.netty.handler.codec.mqtt.MqttConnectReturnCode
import io.netty.handler.codec.mqtt.MqttDecoder
import io.netty.handler.codec.mqtt.MqttEncoder
import io.netty.handler.codec.mqtt.MqttMessage
import io.netty.handler.codec.mqtt.MqttMessageBuilders
import io.netty.handler.codec.mqtt.MqttMessageType
import io.netty.handler.codec.mqtt.MqttProperties
import io.netty.handler.codec.mqtt.MqttPublishMessage
import io.netty.handler.codec.mqtt.MqttQoS
import io.netty.handler.codec.mqtt.MqttSubAckMessage
import io.netty.handler.codec.mqtt.MqttVersion
import io.netty.handler.ssl.SslContext
import io.netty.handler.ssl.SslContextBuilder
import io.netty.handler.timeout.IdleState
import io.netty.handler.timeout.IdleStateEvent
import io.netty.handler.timeout.IdleStateHandler
import java.net.URI
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.ThreadLocalRandom
import java.util.concurrent.TimeUnit.SECONDS
import java.util.concurrent.TimeoutException

internal fun interface QqMqttTransport {
    fun subscribe(qrId: String, receive: (String?, ByteArray) -> Unit, disconnected: () -> Unit): AutoCloseable
}

internal class QqMusicMqtt(
    private val host: String = "mu.y.qq.com",
    private val port: Int = 443,
    private val tls: SslContext = SslContextBuilder.forClient().build(),
) : QqMqttTransport {
    override fun subscribe(qrId: String, receive: (String?, ByteArray) -> Unit, disconnected: () -> Unit): AutoCloseable {
        val loop = MultiThreadIoEventLoopGroup(1, NioIoHandler.newFactory())
        val clientId = "${System.currentTimeMillis()}${ThreadLocalRandom.current().nextInt(1000, 10_000)}"
        var path = HANDSHAKE
        var subscribed = false
        try {
            repeat(4) {
                val session = LoginSubscription(qrId, clientId, receive, disconnected)
                val upgrade = WebSocketClientProtocolConfig.newBuilder()
                    .webSocketUri(URI("wss", null, host, port, path, null, null))
                    .subprotocol("mqtt").customHeaders(HEADERS).handshakeTimeoutMillis(5000)
                    .maxFramePayloadLength(MAX_PACKET).build()
                val channel = Bootstrap().group(loop).channel(NioSocketChannel::class.java)
                    .option(ChannelOption.CONNECT_TIMEOUT_MILLIS, 5000)
                    .handler(object : ChannelInitializer<SocketChannel>() {
                        override fun initChannel(socket: SocketChannel) {
                            val ssl = tls.newHandler(socket.alloc(), host, port)
                            val engine = ssl.engine()
                            engine.sslParameters = engine.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
                            socket.pipeline().addLast(
                                ssl, HttpClientCodec(), HttpObjectAggregator(8192),
                                WebSocketClientProtocolHandler(upgrade), WebSocketFrameAggregator(MAX_PACKET),
                                MqttFrames(), MqttDecoder(MAX_PACKET), MqttEncoder.INSTANCE, session,
                            )
                        }
                    }).connect(host, port).addListener(ChannelFutureListener.CLOSE_ON_FAILURE).channel()
                try {
                    val redirect = session.ready.get(20, SECONDS)
                    if (redirect == null) {
                        channel.closeFuture().addListener { loop.shutdownGracefully(0, 2, SECONDS) }
                        subscribed = true
                        return AutoCloseable {
                            if (channel.isActive) {
                                channel.writeAndFlush(MqttMessage.DISCONNECT).addListener(ChannelFutureListener.CLOSE)
                            }
                        }
                    }
                    path = "$HANDSHAKE/$redirect"
                } finally {
                    if (!subscribed) channel.close()
                }
            }
            throw ProviderUnavailable()
        } catch (_: ExecutionException) {
            throw ProviderUnavailable()
        } catch (_: TimeoutException) {
            throw ProviderUnavailable()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw ProviderUnavailable()
        } finally {
            if (!subscribed) loop.shutdownGracefully(0, 2, SECONDS)
        }
    }

    private class MqttFrames : MessageToMessageCodec<BinaryWebSocketFrame, ByteBuf>() {
        override fun decode(ctx: ChannelHandlerContext, frame: BinaryWebSocketFrame, out: MutableList<Any>) {
            out.add(frame.content().retain())
        }

        override fun encode(ctx: ChannelHandlerContext, bytes: ByteBuf, out: MutableList<Any>) {
            out.add(BinaryWebSocketFrame(bytes.retain()))
        }
    }

    private class LoginSubscription(
        private val qrId: String,
        private val clientId: String,
        private val receive: (String?, ByteArray) -> Unit,
        private val disconnected: () -> Unit,
    ) : SimpleChannelInboundHandler<MqttMessage>() {
        // A node address requests a retry on the same TLS host. Null means SUBACK granted the subscription.
        val ready = CompletableFuture<String?>()
        private val topic = "management.qrcode_login/$qrId"
        private var sentSubscribe = false
        private var listening = false

        override fun userEventTriggered(ctx: ChannelHandlerContext, event: Any) {
            if (event == WebSocketClientProtocolHandler.ClientHandshakeStateEvent.HANDSHAKE_COMPLETE) {
                val properties = userProperties("tmeAppID" to "qqmusic", "business" to "management",
                    "hashTag" to qrId, "clientTag" to "management.user", "userID" to qrId)
                properties.add(MqttProperties.StringProperty(MqttProperties.AUTHENTICATION_METHOD, "pass"))
                send(ctx, MqttMessageBuilders.connect().protocolVersion(MqttVersion.MQTT_5).clientId(clientId)
                    .cleanSession(true).keepAlive(KEEP_ALIVE).properties(properties).build())
            } else if (event is IdleStateEvent) {
                if (event.state() == IdleState.WRITER_IDLE) send(ctx, MqttMessage.PINGREQ) else ctx.close()
            } else super.userEventTriggered(ctx, event)
        }

        override fun channelRead0(ctx: ChannelHandlerContext, msg: MqttMessage) {
            if (!msg.decoderResult().isSuccess) {
                ctx.close()
                return
            }
            when (msg) {
                is MqttConnAckMessage -> onConnect(ctx, msg)
                is MqttSubAckMessage -> {
                    if (!sentSubscribe || listening || msg.variableHeader().messageId() != 1 ||
                        msg.payload().reasonCodes() != listOf(0)) {
                        ctx.close()
                    } else {
                        listening = true
                        ready.complete(null)
                    }
                }
                is MqttPublishMessage -> {
                    if (sentSubscribe && msg.variableHeader().topicName() == topic &&
                        msg.fixedHeader().qosLevel() == MqttQoS.AT_MOST_ONCE) {
                        val type = msg.variableHeader().properties().getProperties(MqttProperties.USER_PROPERTY)
                            .filterIsInstance<MqttProperties.UserProperty>().lastOrNull { it.value().key == "type" }
                        receive(type?.value()?.value, ByteBufUtil.getBytes(msg.payload()))
                    }
                }
                else -> if (msg.fixedHeader().messageType() != MqttMessageType.PINGRESP) ctx.close()
            }
        }

        private fun onConnect(ctx: ChannelHandlerContext, ack: MqttConnAckMessage) {
            val header = ack.variableHeader()
            val props = header.properties()
            val code = header.connectReturnCode()
            if (sentSubscribe || ready.isDone) {
                ctx.close()
                return
            }
            if (code == MqttConnectReturnCode.CONNECTION_REFUSED_SERVER_MOVED ||
                code == MqttConnectReturnCode.CONNECTION_REFUSED_USE_ANOTHER_SERVER) {
                val node = props.getProperty(MqttProperties.SERVER_REFERENCE)?.value() as? String
                if (node != null && NODE.matches(node)) ready.complete(node)
                ctx.close()
                return
            }
            // QQ requires "pass" in CONNECT and can omit its echo in a successful CONNACK.
            val method = props.getProperty(MqttProperties.AUTHENTICATION_METHOD)?.value()
            if (code != MqttConnectReturnCode.CONNECTION_ACCEPTED || header.isSessionPresent ||
                (method != null && method != "pass") || props.getProperty(MqttProperties.AUTHENTICATION_DATA) != null) {
                ctx.close()
                return
            }
            val keepAlive = props.getProperty(MqttProperties.SERVER_KEEP_ALIVE)?.value() as? Int ?: KEEP_ALIVE
            if (keepAlive > 0) ctx.pipeline().addBefore(ctx.name(), "keepAlive", IdleStateHandler(keepAlive * 2, keepAlive, 0))
            sentSubscribe = true
            send(ctx, MqttMessageBuilders.subscribe().messageId(1).addSubscription(MqttQoS.AT_MOST_ONCE, topic)
                .properties(userProperties("authorization" to "tmelogin", "pubsub" to "unicast")).build())
        }

        private fun send(ctx: ChannelHandlerContext, msg: MqttMessage) {
            ctx.writeAndFlush(msg).addListener(ChannelFutureListener.CLOSE_ON_FAILURE)
        }

        override fun channelInactive(ctx: ChannelHandlerContext) {
            ready.completeExceptionally(ProviderUnavailable())
            if (listening) disconnected()
        }

        override fun exceptionCaught(ctx: ChannelHandlerContext, cause: Throwable) {
            ctx.close()
        }
    }

    private companion object {
        const val HANDSHAKE = "/ws/handshake"
        const val KEEP_ALIVE = 45
        const val MAX_PACKET = 65_536
        val NODE = Regex("[A-Za-z0-9.\\-]+:[0-9]{1,5}")
        val HEADERS = DefaultHttpHeaders().apply {
            set("Origin", "https://y.qq.com")
            set("Referer", "https://y.qq.com/")
            set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36")
        }

        fun userProperties(vararg pairs: Pair<String, String>) = MqttProperties().apply {
            for ((key, value) in pairs) add(MqttProperties.UserProperty(key, value))
        }
    }
}
