package io.github.ling71671.robin.platforms.qqmusic

import io.github.ling71671.robin.platforms.ProviderAuthorization
import io.github.ling71671.robin.platforms.ProviderUnavailable
import io.netty.bootstrap.ServerBootstrap
import io.netty.buffer.Unpooled
import io.netty.channel.Channel
import io.netty.channel.ChannelHandlerContext
import io.netty.channel.ChannelInitializer
import io.netty.channel.MultiThreadIoEventLoopGroup
import io.netty.channel.SimpleChannelInboundHandler
import io.netty.channel.nio.NioIoHandler
import io.netty.channel.socket.SocketChannel
import io.netty.channel.socket.nio.NioServerSocketChannel
import io.netty.handler.codec.http.HttpObjectAggregator
import io.netty.handler.codec.http.HttpServerCodec
import io.netty.handler.codec.http.websocketx.BinaryWebSocketFrame
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolHandler
import io.netty.handler.ssl.SslContextBuilder
import io.netty.handler.ssl.SslProvider
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.nio.file.Files
import java.nio.file.Path
import java.security.KeyStore
import java.time.Duration
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit.SECONDS
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.TrustManagerFactory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import org.junit.jupiter.api.io.TempDir

class QqMusicMqttTest {
    @TempDir
    lateinit var temporary: Path

    @Test
    fun deliversDelayedCookiesBeforeBrokerDisconnectOverWss() {
        val challenge = QqMusicChallenge(QR_ID)
        val enteredPublish = CountDownLatch(1)
        val sentDisconnect = CountDownLatch(1)
        val disconnected = CountDownLatch(1)
        val events = ConcurrentLinkedQueue<Pair<String, Thread>>()
        LocalWssBroker(temporary).use { broker ->
            broker.transport.subscribe(QR_ID, { type, payload ->
                enteredPublish.countDown()
                // Hold application delivery until the broker has written its terminal packet.
                check(sentDisconnect.await(10, SECONDS)) { "Broker did not send DISCONNECT" }
                events.add(type.orEmpty() to Thread.currentThread())
                challenge.receive(type, payload)
            }, {
                events.add("disconnect" to Thread.currentThread())
                challenge.record(QqLoginEvent.Failed)
                disconnected.countDown()
            }).use {
                val connection = broker.awaitSubscription()
                connection.send(cookies("fixture-first"))
                try {
                    assertTrue(enteredPublish.await(5, SECONDS), "Production publish callback never arrived")
                    connection.send(cookies("fixture-duplicate"))
                    connection.send(packet(0xe0, byteArrayOf()))
                } finally {
                    sentDisconnect.countDown()
                }
                assertTrue(disconnected.await(5, SECONDS), "Broker disconnect notification never arrived")
                val observed = events.toList()
                assertEquals(listOf("cookies", "cookies", "disconnect"), observed.map { it.first })
                observed.forEach { assertSame(observed.last().second, it.second) }
                val cookies = assertIs<QqLoginEvent.Cookies>(challenge.currentEvent())
                assertEquals("fixture-first", cookies.key)
                var exchanges = 0
                val provider = QqMusicProvider({ operation, params, _ ->
                    assertEquals(QqOperation.LOGIN, operation)
                    assertEquals("fixture-first", params["token"])
                    exchanges++
                    qqMapper.readTree(qqFixtureCredential.encode())
                }, broker.transport)
                assertIs<ProviderAuthorization.Authorized<*>>(provider.pollChallenge(challenge))
                assertEquals(1, exchanges)
            }
        }
    }

    @Test
    fun cancellationClosesTheBrokerConnection() {
        LocalWssBroker(temporary).use { broker ->
            val challenge = QqMusicChallenge(QR_ID)
            challenge.use {
                val connection = broker.transport.subscribe(QR_ID, it::receive) { it.record(QqLoginEvent.Failed) }
                it.attach(connection, Duration.ofSeconds(30))
                val socket = broker.awaitSubscription()
                it.close()
                assertTrue(socket.closeFuture().await(5, SECONDS), "The broker socket remained open after cancellation")
                assertEquals(QqLoginEvent.Expired, it.currentEvent())
            }
        }
    }

    @Test
    fun refusedConnectionWithoutAuthMethodDoesNotSubscribe() {
        LocalWssBroker(temporary, connAckCode = 0x87).use { broker ->
            assertFailsWith<ProviderUnavailable> {
                broker.transport.subscribe(QR_ID, { _, _ -> error("Unexpected publication") }, {}).close()
            }
            assertTrue(broker.noSubscription())
        }
    }

    @Test
    fun rejectsAnUnexpectedAuthMethodInSuccessfulConnAck() {
        LocalWssBroker(temporary, authMethod = "other").use { broker ->
            assertFailsWith<ProviderUnavailable> {
                broker.transport.subscribe(QR_ID, { _, _ -> error("Unexpected publication") }, {}).close()
            }
            assertTrue(broker.noSubscription())
        }
    }

    /** A loopback broker limited to the MQTT packets the APP QR subscription uses. */
    private class LocalWssBroker(
        temporary: Path,
        private val connAckCode: Int = 0,
        private val authMethod: String? = null,
    ) : AutoCloseable {
        private val keyStore = testCertificate(temporary)
        private val keyManager = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply {
            init(keyStore, TEST_PASSWORD.toCharArray())
        }
        private val trustManager = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply {
            init(keyStore)
        }
        private val subscribed = LinkedBlockingQueue<Channel>()
        private val ssl = SslContextBuilder.forServer(keyManager).sslProvider(SslProvider.JDK).build()
        private val loop = MultiThreadIoEventLoopGroup(1, NioIoHandler.newFactory())
        private val listener = try {
            ServerBootstrap().group(loop).channel(NioServerSocketChannel::class.java)
                .childHandler(object : ChannelInitializer<SocketChannel>() {
                    override fun initChannel(socket: SocketChannel) {
                        socket.pipeline().addLast(
                            ssl.newHandler(socket.alloc()),
                            HttpServerCodec(),
                            HttpObjectAggregator(8_192),
                            WebSocketServerProtocolHandler("/ws/handshake", "mqtt"),
                            packetHandler(),
                        )
                    }
                }).bind("127.0.0.1", 0).sync().channel()
        } catch (error: Exception) {
            loop.shutdownGracefully(0, 5, SECONDS).sync()
            throw error
        }
        val transport = QqMusicMqtt(
            host = "127.0.0.1",
            port = (listener.localAddress() as InetSocketAddress).port,
            tls = SslContextBuilder.forClient().trustManager(trustManager).build(),
        )

        fun awaitSubscription(): Channel = assertNotNull(subscribed.poll(5, SECONDS), "MQTT SUBSCRIBE not received")

        fun noSubscription() = subscribed.isEmpty()

        private fun packetHandler() = object : SimpleChannelInboundHandler<BinaryWebSocketFrame>() {
            override fun channelRead0(ctx: ChannelHandlerContext, frame: BinaryWebSocketFrame) {
                val data = frame.content()
                val type = data.readUnsignedByte().toInt() ushr 4
                while (data.readUnsignedByte().toInt() and 0x80 != 0) {
                    // Consume MQTT Remaining Length before inspecting the variable header.
                }
                when (type) {
                    1 -> {
                        val connect = data.toString(Charsets.UTF_8)
                        check(connect.contains("\u0015\u0000\u0004pass") && connect.contains("tmeAppID") && connect.contains(QR_ID))
                        // QQ's real CONNACK has no Authentication Method property.
                        val properties = encoded {
                            authMethod?.let { writeByte(0x15); mqttString(it) }
                        }
                        ctx.writeAndFlush(BinaryWebSocketFrame(Unpooled.wrappedBuffer(
                            packet(0x20, byteArrayOf(0, connAckCode.toByte(), properties.size.toByte()) + properties),
                        )))
                    }
                    8 -> {
                        val messageIdHigh = data.readByte()
                        val messageIdLow = data.readByte()
                        val subscribe = data.toString(Charsets.UTF_8)
                        check(subscribe.contains(TOPIC) && subscribe.contains("authorization"))
                        ctx.writeAndFlush(BinaryWebSocketFrame(Unpooled.wrappedBuffer(
                            packet(0x90, byteArrayOf(messageIdHigh, messageIdLow, 0, 0)),
                        )))
                        subscribed.add(ctx.channel())
                    }
                }
            }
        }

        override fun close() {
            listener.close().sync()
            loop.shutdownGracefully(0, 5, SECONDS).sync()
        }
    }

    private companion object {
        const val QR_ID = "synthetic-qr-id"
        const val TOPIC = "management.qrcode_login/$QR_ID"
        const val TEST_PASSWORD = "fixture-password"

        fun testCertificate(directory: Path): KeyStore {
            val keystore = directory.resolve("loopback.p12")
            val keytool = Path.of(System.getProperty("java.home"), "bin",
                if (System.getProperty("os.name").startsWith("Windows")) "keytool.exe" else "keytool")
            val process = ProcessBuilder(
                keytool.toString(), "-genkeypair", "-alias", "loopback", "-keyalg", "EC",
                "-storetype", "PKCS12", "-keystore", keystore.toString(), "-storepass", TEST_PASSWORD,
                "-dname", "CN=127.0.0.1", "-ext", "SAN=ip:127.0.0.1", "-validity", "1",
            ).redirectErrorStream(true).start()
            if (!process.waitFor(20, SECONDS)) {
                process.destroyForcibly()
                error("keytool did not generate the loopback certificate")
            }
            assertEquals(0, process.exitValue(), process.inputStream.bufferedReader().use { it.readText() })
            return KeyStore.getInstance("PKCS12").apply {
                Files.newInputStream(keystore).use { load(it, TEST_PASSWORD.toCharArray()) }
            }
        }

        fun Channel.send(bytes: ByteArray) {
            val sent = writeAndFlush(BinaryWebSocketFrame(Unpooled.wrappedBuffer(bytes)))
            assertTrue(sent.await(5, SECONDS), "Broker did not write the MQTT packet")
            assertTrue(sent.isSuccess, "Broker packet write failed")
        }

        fun cookies(key: String): ByteArray {
            val properties = encoded {
                writeByte(0x26)
                mqttString("type")
                mqttString("cookies")
            }
            val body = encoded {
                mqttString(TOPIC)
                writeByte(properties.size)
                write(properties)
                write("""{"cookies":{"qqmusic_uin":{"value":"42"},"qqmusic_key":{"value":"$key"}}}""".encodeToByteArray())
            }
            return packet(0x30, body)
        }

        fun packet(type: Int, body: ByteArray) = encoded {
            writeByte(type)
            var length = body.size
            while (length >= 128) {
                writeByte(length % 128 or 0x80)
                length /= 128
            }
            writeByte(length)
            write(body)
        }

        fun encoded(block: DataOutputStream.() -> Unit): ByteArray =
            ByteArrayOutputStream().also { bytes -> DataOutputStream(bytes).use(block) }.toByteArray()

        fun DataOutputStream.mqttString(value: String) {
            val bytes = value.encodeToByteArray()
            writeShort(bytes.size)
            write(bytes)
        }
    }
}
