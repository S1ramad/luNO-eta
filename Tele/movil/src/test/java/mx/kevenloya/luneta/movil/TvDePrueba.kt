package mx.kevenloya.luneta.movil

import java.io.DataInputStream
import java.security.KeyStore
import java.util.concurrent.CopyOnWriteArrayList
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import kotlinx.serialization.json.*
import mx.kevenloya.luneta.tele.core.*

/** Un Chromecast de mentira: contesta lo que contestaría la TV y anota lo que le piden. */
class TvDePrueba(private val rejects: Int = 0) {
    val heard = CopyOnWriteArrayList<JsonObject>(); @Volatile var url: String? = null; @Volatile var state = "IDLE"; @Volatile var at = 0.0; @Volatile var end = 141.0; private var since = 0L; private var loads = 0; private var active = listOf(1); @Volatile private var line: SSLSocket? = null
    private val door = SSLContext.getInstance("TLS").apply { val k = KeyStore.getInstance("PKCS12"); TvDePrueba::class.java.getResourceAsStream("/tv.p12").use { k.load(it, "prueba".toCharArray()) }; init(KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(k, "prueba".toCharArray()) }.keyManagers, null, null) }.serverSocketFactory.createServerSocket(0)
    val port get() = door.localPort
    fun asked(type: String) = heard.filter { it.text("type") == type }
    init { Thread { while (true) { val s = try { door.accept() as SSLSocket } catch (e: Exception) { return@Thread }; line = s; Thread { runCatching { talk(s) } }.start() } }.start() }
    fun stop() { door.close(); runCatching { line?.close() } }
    fun cut() { runCatching { line?.close() } }
    private fun now() = if (state == "PLAYING") at + (System.nanoTime() - since) / 1e9 else at
    private fun set(s: String) { at = now(); since = System.nanoTime(); state = s }
    private fun talk(s: SSLSocket) { val i = DataInputStream(s.inputStream.buffered())
        while (true) { val b = ByteArray(i.readInt()); i.readFully(b); var p = 0; fun num(): Int { var v = 0; var k = 0; while (true) { val x = b[p++].toInt() and 255; v = v or (x and 127 shl k); k += 7; if (x < 128) return v } }
            var space = ""; var body = ""; var to = ""; while (p < b.size) { val k = num(); if (k and 7 == 0) { num(); continue }; val n = num(); val t = String(b, p, n); p += n; when (k shr 3) { 3 -> to = t; 4 -> space = t; 6 -> body = t } }
            val o = parse(body).jsonObject; heard += o; val id = o.int("requestId") ?: 0
            when (o.text("type")) {
                "LAUNCH" -> say(s, "receiver-0", space, """{"type":"RECEIVER_STATUS","requestId":$id,"status":{"applications":[{"appId":"CC1AD845","sessionId":"s1","transportId":"web-1"}]}}""")
                "LOAD" -> { check(to == "web-1"); if (loads++ < rejects) say(s, to, space, """{"type":"LOAD_FAILED","requestId":$id}""") else { url = o.obj("media")!!.text("contentId"); at = o.num("currentTime") ?: 0.0; since = System.nanoTime(); state = "PLAYING"; status(s, id) } }
                "PLAY" -> { set("PLAYING"); status(s, id) }; "PAUSE" -> { set("PAUSED"); status(s, id) }; "SEEK" -> { set(state); at = o.num("currentTime")!!; status(s, id) }
                "EDIT_TRACKS_INFO" -> { active = o["activeTrackIds"]!!.jsonArray.map { it.jsonPrimitive.int }; status(s, id) }; "GET_STATUS", "SET_PLAYBACK_RATE" -> status(s, id)
            }
        }
    }
    private fun status(s: SSLSocket, id: Int) = say(s, "web-1", "urn:x-cast:com.google.cast.media", """{"type":"MEDIA_STATUS","requestId":$id,"status":[{"mediaSessionId":1,"playerState":"$state","currentTime":${now()},"playbackRate":1,"activeTrackIds":$active,"media":{"duration":$end,"tracks":[{"trackId":1,"type":"AUDIO","name":"Latino","language":"es-419"},{"trackId":2,"type":"AUDIO","name":"Inglés","language":"en"},{"trackId":3,"type":"TEXT","name":"Español","language":"es-419"}]}}]}""")
    @Synchronized private fun say(s: SSLSocket, from: String, space: String, body: String) { val b = java.io.ByteArrayOutputStream(); b.write(byteArrayOf(8, 0)); fun part(f: Int, d: ByteArray) { b.write(f shl 3 or 2); var n = d.size; while (n > 127) { b.write(n and 127 or 128); n = n ushr 7 }; b.write(n); b.write(d) }
        part(2, from.toByteArray()); part(3, "sender-luneta".toByteArray()); part(4, space.toByteArray()); b.write(byteArrayOf(0x28, 0)); part(6, body.toByteArray()); val a = b.toByteArray(); s.outputStream.write(java.nio.ByteBuffer.allocate(4).putInt(a.size).array() + a); s.outputStream.flush() }
}
