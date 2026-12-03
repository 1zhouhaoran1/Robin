package io.github.ling71671.robin.platforms.qqmusic

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import io.github.ling71671.robin.platforms.MemoryProviderCredentials
import io.github.ling71671.robin.platforms.ProviderPlatform
import io.github.ling71671.robin.platforms.ProviderRegistration
import io.github.ling71671.robin.platforms.ProviderRegistry
import io.github.ling71671.robin.platforms.ProviderSessionNotFound
import io.github.ling71671.robin.platforms.ProviderTestClock
import io.github.ling71671.robin.platforms.ProviderUnavailable
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.http.HttpRequest
import java.nio.ByteBuffer
import java.time.Duration
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Flow
import java.util.concurrent.TimeUnit.SECONDS
import java.util.concurrent.atomic.AtomicInteger
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

internal val qqMapper = JsonMapper()
internal fun qqJson(value: Any): JsonNode = qqMapper.valueToTree(value)
internal const val QQ_TEST_QR = "https://example.invalid/qr-fixture"
private const val QR_ID = "synthetic-qr-id"
private val loginFields = mapOf(
    "musicid" to 42, "musickey" to "fixture-key", "encryptUin" to "fixture-encrypted", "loginType" to 2,
)
internal val qqFixtureCredential = requireNotNull(QqMusicCredential.fromLogin(qqJson(loginFields)))
private val qrPng by lazy {
    val pixels = QRCodeWriter().encode(QQ_TEST_QR, BarcodeFormat.QR_CODE, 160, 160)
    val image = BufferedImage(160, 160, BufferedImage.TYPE_INT_RGB)
    for (y in 0 until 160) {
        for (x in 0 until 160) image.setRGB(x, y, if (pixels[x, y]) 0 else 0xffffff)
    }
    ByteArrayOutputStream().use {
        check(ImageIO.write(image, "png", it))
        Base64.getEncoder().encodeToString(it.toByteArray())
    }
}
internal fun qqQrResponse() = qqJson(mapOf("qrcodeID" to QR_ID, "qrcode" to "data:image/png;base64,$qrPng"))

internal class QqMockMqtt : QqMqttTransport {
    val subscriptions = mutableListOf<Subscription>()
    var fail = false

    override fun subscribe(qrId: String, receive: (String?, ByteArray) -> Unit, disconnected: () -> Unit): AutoCloseable {
        assertEquals(QR_ID, qrId)
        val subscription = Subscription(receive, disconnected)
        subscriptions.add(subscription)
        if (fail) {
            subscription.close()
            throw ProviderUnavailable()
        }
        return subscription
    }

    class Subscription(private val receive: (String?, ByteArray) -> Unit, val disconnect: () -> Unit) : AutoCloseable {
        private val closed = CountDownLatch(1)
        val closes = AtomicInteger()

        fun emit(type: String, payload: String = "{}") = receive(type, payload.encodeToByteArray())
        fun cookies() = emit("cookies", """{"cookies":{"qqmusic_uin":{"value":"42"},"qqmusic_key":{"value":"one-use"}}}""")
        fun awaitClosed() = assertTrue(closed.await(3, SECONDS))
        override fun close() {
            closes.incrementAndGet()
            closed.countDown()
        }
    }
}

class QqMusicProviderTest {
    private val clock = ProviderTestClock()
    private val mqtt = QqMockMqtt()
    private val store = MemoryProviderCredentials()
    private var login = { qqJson(loginFields) }
    private var account: () -> JsonNode = { qqJson(mapOf("userInfo" to mapOf("musicid" to 42))) }
    private var verified = 0
    private var exchanges = 0
    private val http = QqMusicTransport { operation, params, credential ->
        when (operation) {
            QqOperation.QR -> {
                assertNull(credential)
                assertEquals(mapOf("tmeAppID" to "qqmusic", "ct" to 11, "cv" to 20_090_008), params)
                qqQrResponse()
            }
            QqOperation.LOGIN -> {
                assertNull(credential)
                assertEquals("42", params["musicid"].toString())
                assertEquals(QR_ID, params["qrCodeID"])
                assertEquals("one-use", params["token"])
                exchanges++
                login()
            }
            QqOperation.ACCOUNT -> {
                assertEquals("fixture-key", credential?.musicKey)
                assertTrue(params.isEmpty())
                verified++
                account()
            }
            else -> error("Unexpected operation")
        }
    }
    private val provider = QqMusicProvider(http, mqtt, clock)
    private val registry = registry()
    private val platform = ProviderPlatform.QQ_MUSIC
    private fun registry() = ProviderRegistry(listOf(ProviderRegistration.of(provider)), store, clock)
    private fun poll(id: java.util.UUID) = registry.session(id).poll(id)

    @Test
    fun createsQrDecodesOriginalContentPollsOneSubscriptionAndRestoresValidatedCredentials() {
        val start = registry.start(platform)
        assertEquals(QQ_TEST_QR, start.qr?.content)
        val socket = mqtt.subscriptions.single()
        clock.advance(1_500)
        assertEquals("waiting-for-scan", poll(start.id).status)
        socket.emit("scanned")
        clock.advance(1_500)
        assertEquals("waiting-for-confirmation", poll(start.id).status)
        socket.cookies()
        socket.cookies()
        clock.advance(1_500)
        assertEquals("authorized", poll(start.id).status)
        assertEquals(1, exchanges)
        socket.awaitClosed()
        assertEquals(1, socket.closes.get())
        assertEquals("authorized", registry().start(platform).status)
        assertEquals(2, verified)
        assertEquals(1, mqtt.subscriptions.size)
        val saved = assertNotNull(store.read(platform)?.let(provider::decodeCredential))
        assertEquals(42uL, saved.musicId)
        assertEquals("fixture-encrypted", saved.encryptedUin)
    }

    @Test
    fun handlesTerminalEventsAndMalformedCookies() {
        for ((type, status, failure) in listOf(
            Triple("canceled", "failed", "authorization-rejected"),
            Triple("timeout", "expired", null),
            Triple("loginFailed", "failed", "provider-error"),
            Triple("cookies", "failed", "provider-error"),
        )) {
            val start = registry.start(platform)
            val socket = mqtt.subscriptions.last()
            socket.emit(type, if (type == "cookies") "{" else "{}")
            socket.awaitClosed()
            clock.advance(1_500)
            val end = poll(start.id)
            assertEquals(status, end.status)
            assertEquals(failure, end.failureCode)
            registry.cancel(start.id)
            assertEquals(1, socket.closes.get())
        }
        assertNull(store.read(platform))
    }

    @Test
    fun handlesTransportFailureAndMissingLoginFields() {
        mqtt.fail = true
        assertFailsWith<ProviderUnavailable> { registry.start(platform) }
        assertEquals(1, mqtt.subscriptions.single().closes.get())
        mqtt.fail = false
        val start = registry.start(platform)
        mqtt.subscriptions.last().disconnect()
        clock.advance(1_500)
        assertEquals("provider-error", poll(start.id).failureCode)

        login = { qqJson(loginFields - "musickey") }
        val retry = registry.start(platform)
        mqtt.subscriptions.last().cookies()
        clock.advance(1_500)
        assertEquals("provider-error", poll(retry.id).failureCode)
        assertNull(store.read(platform))
    }

    @Test
    fun cancellationExpiryReplacementAndClearReleaseEachConnectionOnce() {
        val cancelled = registry.start(platform)
        val socket = mqtt.subscriptions.last()
        registry.cancel(cancelled.id)
        socket.cookies()
        assertFailsWith<ProviderSessionNotFound> { poll(cancelled.id) }

        val expired = registry.start(platform)
        clock.advance(180_000)
        assertEquals("expired", poll(expired.id).status)

        val replaced = registry.start(platform)
        val active = registry.start(platform)
        assertFailsWith<ProviderSessionNotFound> { poll(replaced.id) }

        store.save(ProviderPlatform.NETEASE, byteArrayOf(1))
        registry.clear(platform)
        assertFailsWith<ProviderSessionNotFound> { poll(active.id) }
        assertEquals(listOf(1, 1, 1, 1), mqtt.subscriptions.map { it.closes.get() })
        assertEquals(0, exchanges)
        assertEquals(1, store.read(ProviderPlatform.NETEASE)?.single()?.toInt())
    }

    @Test
    fun closesAbandonedChallengeWhenThereIsNoStatusPoll() {
        val closed = CountDownLatch(1)
        val challenge = QqMusicChallenge(QR_ID)
        challenge.attach(AutoCloseable { closed.countDown() }, Duration.ofMillis(5))
        assertTrue(closed.await(3, SECONDS))
        assertEquals(QqLoginEvent.Expired, challenge.currentEvent())
    }

    @Test
    fun cancellationWhileAccountVerificationIsInFlightPreventsSaving() {
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val start = registry.start(platform)
        val socket = mqtt.subscriptions.single()
        socket.cookies()
        account = {
            entered.countDown()
            assertTrue(release.await(5, SECONDS))
            qqJson(mapOf("musicid" to 42))
        }
        clock.advance(1_500)
        Executors.newVirtualThreadPerTaskExecutor().use { executor ->
            val poll = executor.submit { assertFailsWith<ProviderSessionNotFound> { poll(start.id) } }
            try {
                assertTrue(entered.await(3, SECONDS))
                registry.cancel(start.id)
            } finally {
                release.countDown()
            }
            poll.get(5, SECONDS)
        }
        socket.awaitClosed()
        assertEquals(1, socket.closes.get())
        assertNull(store.read(platform))
    }

    @Test
    fun expiredRejectedAndMalformedCredentialsCannotRestoreAnAccount() {
        val expired = assertNotNull(QqMusicCredential.fromLogin(qqJson(loginFields +
            mapOf("musickeyCreateTime" to 1, "keyExpiresIn" to 1))))
        assertNull(provider.verifyAccount(expired))
        assertEquals(0, verified)
        assertNull(provider.decodeCredential(byteArrayOf()))
        assertNull(provider.decodeCredential("{".encodeToByteArray()))
        assertNull(QqMusicCredential.fromLogin(qqJson(loginFields - "encryptUin")))
        account = { qqJson(mapOf("userInfo" to mapOf("musicid" to 43))) }
        assertNull(provider.verifyAccount(qqFixtureCredential))
        account = { throw QqCgiError(104401) }
        store.save(platform, qqFixtureCredential.encode())
        val replacement = registry.start(platform)
        assertEquals("waiting-for-scan", replacement.status)
        registry.cancel(replacement.id)
    }

    @Test
    fun usesTheUnsignedCgiEnvelopeAndDifferentLoginContexts() {
        lateinit var body: JsonNode
        var reply = qqMapper.readTree("""{"code":0,"req_0":{"code":0,"data":{"accepted":true}}}""")
        val sender = QqMusicHttp { request ->
            assertEquals("https://u.y.qq.com/cgi-bin/musicu.fcg", request.uri().toString())
            assertEquals("POST", request.method())
            body = qqMapper.readTree(request.bodyText())
            reply
        }
        assertTrue(sender.request(QqOperation.ACCOUNT, emptyMap(), qqFixtureCredential).path("accepted").asBoolean())
        assertEquals("fixture-key", body.path("comm").path("authst").asString())
        assertEquals("GetLoginUserInfo", body.path("req_0").path("method").asString())
        sender.request(QqOperation.QR, mapOf("tmeAppID" to "qqmusic"), null)
        assertEquals("23", body.path("comm").path("ct").asString())
        assertEquals("0", body.path("comm").path("cv").asString())
        sender.request(QqOperation.LOGIN, emptyMap(), null)
        assertEquals("6", body.path("comm").path("tmeLoginType").asString())
        assertTrue(body.path("comm").path("authst").isMissingNode)
        reply = qqMapper.readTree("""{"code":0,"req_0":{"code":104401,"data":{}}}""")
        assertTrue(assertFailsWith<QqCgiError> { sender.request(QqOperation.ACCOUNT, emptyMap(), qqFixtureCredential) }
            .invalidCredential)
        assertFailsWith<ProviderUnavailable> {
            QqMusicHttp { throw IOException() }.request(QqOperation.QR, emptyMap(), null)
        }
    }

    private fun HttpRequest.bodyText(): String {
        val bytes = ByteArrayOutputStream()
        val completed = CompletableFuture<String>()
        bodyPublisher().orElseThrow().subscribe(object : Flow.Subscriber<ByteBuffer> {
            override fun onSubscribe(subscription: Flow.Subscription) = subscription.request(Long.MAX_VALUE)
            override fun onNext(item: ByteBuffer) = bytes.write(ByteArray(item.remaining()).also { item.get(it) })
            override fun onError(error: Throwable) { completed.completeExceptionally(error) }
            override fun onComplete() { completed.complete(bytes.toString(Charsets.UTF_8)) }
        })
        return completed.get(2, SECONDS)
    }
}
