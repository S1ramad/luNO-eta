package mx.kevenloya.luneta.tele

import java.net.URI
import java.security.KeyPairGenerator
import java.security.spec.*
import java.util.Base64
import javax.crypto.*
import javax.crypto.spec.*
import kotlinx.coroutines.runBlocking
import mx.kevenloya.luneta.tele.core.*
import org.junit.Assert.*
import org.junit.Test

class Piezas {
    /** Lo cierra como el teléfono, con las herramientas de Java (no las de la app). */
    private fun seal(link: String, url: String): String {
        val q = URI(url).query.split("&").associate { it.substringBefore("=") to it.substringAfter("=") }; val raw = Base64.getUrlDecoder().decode(q["k"])
        val kp = KeyPairGenerator.getInstance("X25519").generateKeyPair(); val kf = java.security.KeyFactory.getInstance("X25519")
        val le = raw.copyOf(); le[31] = (le[31].toInt() and 0x7f).toByte(); val theirs = kf.generatePublic(XECPublicKeySpec(NamedParameterSpec.X25519, java.math.BigInteger(1, le.reversedArray())))
        val ss = KeyAgreement.getInstance("X25519").run { init(kp.private); doPhase(theirs, true); generateSecret() }
        fun mac(k: ByteArray, d: ByteArray) = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(k, "x")); doFinal(d) }
        val key = mac(mac(q["c"]!!.toByteArray(), ss), "luneta-link".toByteArray() + 1)
        val nonce = ByteArray(12).also { java.security.SecureRandom().nextBytes(it) }
        val ct = Cipher.getInstance("ChaCha20-Poly1305").run { init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "ChaCha20"), IvParameterSpec(nonce)); doFinal(link.toByteArray()) }
        val u = (kp.public as java.security.interfaces.XECPublicKey).u.toByteArray().reversedArray().copyOf(32)
        return Base64.getEncoder().encodeToString(u + nonce + ct)
    }
    @Test fun caja() { val t = Ticket(); assertTrue(t.code.length == 43); val b = seal("https://ejemplo.com/abc/manifest.json", t.url); assertEquals("https://ejemplo.com/abc/manifest.json", t.open(b)); assertNull(Ticket().open(b)); assertNull(t.open(b.dropLast(6) + "AAAAAA")); assertNull(t.open("x")) }
    @Test fun audio() {
        val l = listOf(Pick.Raw(0, "English", "eng"), Pick.Raw(1, "Español (España)", "spa"), Pick.Raw(2, "Español Latino", "spa"))
        assertEquals(2, Pick.audio(l, Speech.entries[0], "en"))
        fun best(p: Speech, vararg n: String) = Pick.best(n.map { Version(it, "https://$it") }, p)?.name
        assertEquals("1080p Latino", best(Speech.Latino, "4K Inglés", "1080p Latino")); assertEquals("4K Latino", best(Speech.Latino, "1080p Latino", "4K Inglés", "4K Latino"))
        assertEquals("4K Inglés", best(Speech.Latino, "1080p Inglés", "4K Varios", "4K Inglés")); assertEquals("1080p Inglés", best(Speech.English, "4K Latino", "1080p Inglés")); assertNull(best(Speech.Latino))
    }
    @Test fun biblioteca() {
        val t = Title("tt1", Kind.Series, "Uno", episodes = (1..3).map { Episode("tt1:1:$it", "E$it", 1, it) }); val e = t.episodes[1]
        var l = Library().save(Progress(e.id, t, e, 500.0, 3000.0)).toggleLike(t); l = Library.of(l.json())!!
        assertEquals(1, l.continueWatching.size); assertTrue(l.isLiked("tt1")); assertTrue(l.hasPending); assertEquals(500.0, l.progressFor(e.id)!!.position, 0.0)
        l = l.confirm(l.pending); assertFalse(l.hasPending); assertEquals("tt1:1:3", t.after(e)?.id); assertTrue(l.forget("tt1").continueWatching.isEmpty())
    }
    @Test fun subtitulos() = runBlocking { val h = OpenSubs.find(Kind.Movie, "tt1375666", "Inception.2010.1080p.BluRay"); assertTrue(h.isNotEmpty()); assertTrue(h.any { it.isSpanish }); val c = OpenSubs.cues(h.first { it.isSpanish }); assertTrue(c.size > 300); assertNull(OpenSubs.line(-5.0, c)) }
    @Test fun red() = runBlocking {
        val a = Addon.standard; assertTrue(a.manifest().shelves.size >= 8); val b = a.details(Kind.Series, "tt0903747"); assertTrue(b.seasons.size >= 5); assertTrue(a.people(Kind.Series, "tt0903747").let { it.cast.size > 3 && it.directors.size > 3 }); assertTrue(a.search("batman").size > 5)
    }
    @Test fun nube() = runBlocking {
        val s = Servidor(); try {
            var saved: Session? = null; val c = Cloud(s.base, null) { saved = it }; val t = Ticket(); c.qrStart(t.code, t.secret); assertNull(c.qrClaim(t.code, t.secret)); s.approved = true; s.box = seal("https://ejemplo.com/x/manifest.json", t.url)
            assertEquals("https://ejemplo.com/x/manifest.json", c.qrClaim(t.code, t.secret)!!.box?.let(t::open)); assertEquals("kevin@ejemplo.com", saved?.email); assertEquals(3, c.profiles().size); assertTrue(s.calls.first().second.contains("\"kind\":\"Tele\""))
            s.blocked = true; try { c.touch("d", "Google TV", "Android 14", "1", null); fail() } catch (e: Trouble) { assertEquals(Trouble.What.Blocked, e.what) }; assertNull(saved)
        } finally { s.stop() }
    }
}
