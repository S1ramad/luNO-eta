package mx.kevenloya.luneta.tele.player

import android.graphics.Bitmap
import android.media.MediaDataSource
import android.media.MediaMetadataRetriever
import android.os.Build
import android.util.LruCache
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.kevenloya.luneta.tele.core.Net
import okhttp3.Request

/**
 * Las imágenes de la vista previa. Con el índice del MKV se baja solo el cuadro de ese minuto; se envuelve en un video de un cuadro y Android lo convierte en imagen.
 * La película no se toca ni se vuelve a abrir.
 */
class Stills(private val url: String, private val scope: CoroutineScope) {
    private class Cue(val time: Double, val tick: Long, val cluster: Long, val inside: Int?)
    private class Film(val track: ByteArray, val number: Long, val scale: Long, val cues: List<Cue>)
    private val client = Net.client.newBuilder().cache(null).callTimeout(15, TimeUnit.SECONDS).build()
    @Volatile private var real = url; private var film: Film? = null; /** Este archivo no trae índice: no hay imágenes. */
    var hopeless by mutableStateOf(false); private set
    private var tries = 0
    private val made = LruCache<Int, Bitmap>(80); private val failed = HashSet<Int>()
    private var want: Int? = null; private var job: Job? = null
    /** Cambia cuando llega una imagen. */
    var count by mutableStateOf(0); private set

    private fun slot(t: Double) = Math.round(t / STEP).toInt()
    /** La que se tenga más cerca de ese minuto; si no hay ninguna cerca, nada: una de lejos confunde. */
    fun near(t: Double): Bitmap? { count; val s = slot(t); for (d in 0..4) { made[s - d]?.let { return it }; made[s + d]?.let { return it } }; return null }

    fun ask(t: Double) {
        want = slot(t); if (job?.isActive == true || hopeless) return
        job = scope.launch {
            while (isActive) {
                val w = want ?: break
                // La de aquí primero; ya quieto, las de los lados
                val s = listOf(w, w + 1, w - 1, w + 2, w - 2, w + 3, w - 3).firstOrNull { it >= 0 && made[it] == null && it !in failed } ?: break
                val b = withContext(Dispatchers.IO) { runCatching { still(s * STEP) }.onFailure { android.util.Log.w("Luneta", "vista previa: ${it.message}") }.getOrNull() }
                if (hopeless) break
                if (b != null) { made.put(s, b); count++ } else { failed += s; delay(200) }
            }
        }
    }
    /** Lee el índice antes de que haga falta. */
    fun warm() { scope.launch(Dispatchers.IO) { runCatching { load() } } }
    fun rest() { want = null }

    private fun read(from: Long, n: Int): ByteArray {
        val r = client.newCall(Request.Builder().url(real).header("Range", "bytes=$from-${from + n - 1}").header("Accept-Encoding", "identity").build()).execute()
        return r.use { if (it.code != 206) { real = url; error("respuesta ${it.code}") }; real = it.request.url.toString(); it.body.bytes() }
    }

    /** Un lector de las cajitas del MKV. */
    private class Box(val id: Long, val from: Int, val to: Int)
    private class Scan(val b: ByteArray, var i: Int = 0) {
        fun u(k: Int) = b[k].toInt() and 0xff
        fun id(): Long? { if (i >= b.size || u(i) == 0) return null; val n = Integer.numberOfLeadingZeros(u(i)) - 23; if (n > 4 || i + n > b.size) return null; var v = 0L; repeat(n) { v = v shl 8 or u(i++).toLong() }; return v }
        /** -1: no dice cuánto mide. */
        fun size(): Long? { if (i >= b.size || u(i) == 0) return null; val n = Integer.numberOfLeadingZeros(u(i)) - 23; if (i + n > b.size) return null; val top = (1 shl (8 - n)) - 1; var v = (u(i) and top).toLong(); var full = v == top.toLong(); i++; repeat(n - 1) { if (u(i) != 0xff) full = false; v = v shl 8 or u(i++).toLong() }; return if (full) -1 else v }
        fun num(x: Box): Long { var v = 0L; for (k in x.from until minOf(x.to, x.from + 8)) v = v shl 8 or u(k).toLong(); return v }
        fun boxes(from: Int, to: Int): List<Box> { val l = ArrayList<Box>(); i = from; while (i < to) { val d = id() ?: break; val s = size() ?: break; val e = if (s < 0) to else minOf(to.toLong(), i + s).toInt(); l += Box(d, i, e); i = e }; return l }
    }

    @Synchronized private fun load(): Film? {
        film?.let { return it }
        val h = read(0, 393_216); val s = Scan(h)
        if (s.id() != 0x1A45DFA3L) { hopeless = true; return null }
        val e = s.size() ?: return null; s.i += e.toInt(); if (s.id() != 0x18538067L || s.size() == null) { hopeless = true; return null }
        val base = s.i.toLong(); val places = HashMap<Long, Long>(); val got = HashMap<Long, ByteArray>()
        fun whole(at: Long): Triple<Long, ByteArray, Long>? {
            var b = if (at + 16 <= h.size) h.copyOfRange(at.toInt(), h.size) else read(at, 65_536); val c = Scan(b); val id = c.id() ?: return null; val n = c.size() ?: return null
            if (id == CLUSTER || n < 0) return Triple(id, ByteArray(0), at)
            val next = at + c.i + n; if (id !in WANTED || n > 48_000_000) return Triple(id, ByteArray(0), next)
            if (b.size - c.i < n) b += read(at + b.size, (n - (b.size - c.i)).toInt())
            if (b.size - c.i < n) return null
            return Triple(id, b.copyOfRange(c.i, c.i + n.toInt()), next)
        }
        var at = base
        for (k in 0 until 40) {
            val (id, body, next) = whole(at) ?: break; if (next <= at) break; at = next; if (body.isEmpty()) continue
            if (id == SEEK) { val c = Scan(body); for (x in c.boxes(0, body.size)) if (x.id == 0x4DBBL) { var what = 0L; var where = -1L; for (y in c.boxes(x.from, x.to)) { if (y.id == 0x53ABL) what = c.num(y) else if (y.id == 0x53ACL) where = c.num(y) }; if (where >= 0) places.putIfAbsent(what, base + where) } } else got.putIfAbsent(id, body)
        }
        for (id in listOf(INFO, TRACKS, CUES)) if (id !in got) places[id]?.let { p -> whole(p)?.let { if (it.first == id) got[id] = it.second } }
        val scale = got[INFO]?.let { b -> val c = Scan(b); c.boxes(0, b.size).firstOrNull { it.id == 0x2AD7B1L }?.let(c::num) } ?: 1_000_000L
        val t = got[TRACKS]; val q = got[CUES]; if (t == null || q == null) { hopeless = true; return null }
        val c = Scan(t); var number = 0L; var track: ByteArray? = null
        for (x in c.boxes(0, t.size)) if (x.id == 0xAEL && track == null) { val l = c.boxes(x.from, x.to); if (l.any { it.id == 0x83L && c.num(it) == 1L }) { number = l.first { it.id == 0xD7L }.let(c::num); track = t.copyOfRange(x.from, x.to) } }
        if (track == null) { hopeless = true; return null }
        val d = Scan(q); val l = ArrayList<Cue>()
        for (x in d.boxes(0, q.size)) if (x.id == 0xBBL) { val p = d.boxes(x.from, x.to); val tick = p.firstOrNull { it.id == 0xB3L }?.let(d::num) ?: continue
            for (y in p) if (y.id == 0xB7L) { var n = 0L; var a = -1L; var inside: Int? = null; for (z in d.boxes(y.from, y.to)) when (z.id) { 0xF7L -> n = d.num(z); 0xF1L -> a = d.num(z); 0xF0L -> inside = d.num(z).toInt() }; if (n == number && a >= 0) l += Cue(tick * scale / 1e9, tick, base + a, inside) } }
        if (l.isEmpty()) { hopeless = true; return null }
        return Film(track, number, scale, l.sortedBy { it.tick }).also { film = it }
    }

    /** El cuadro completo que empieza en ese punto del índice. */
    private fun frame(f: Film, c: Cue): ByteArray? {
        var b = read(c.cluster, (c.inside ?: 0) + 327_680)
        for (n in 0 until 5) {
            val s = Scan(b); var now = 0L; var stop = 0
            while (s.i < b.size) {
                stop = s.i; val id = s.id() ?: break; val z = s.size() ?: break
                if (id == CLUSTER) continue
                if (z < 0) return null
                val from = s.i; if (from + z > b.size) break; val to = from + z.toInt()
                if (id == 0xE7L) now = s.num(Box(id, from, to))
                val k = if (id == 0xA3L) Box(id, from, to) else if (id == 0xA0L) s.boxes(from, to).let { l -> if (l.any { it.id == 0xFBL }) null else l.firstOrNull { it.id == 0xA1L } } else null
                if (k != null) { s.i = k.from; val t = s.size(); val rel = (s.u(s.i) shl 8 or s.u(s.i + 1)).toShort(); val flags = s.u(s.i + 2)
                    if (t == f.number && (id == 0xA0L || flags and 0x80 != 0) && now + rel >= c.tick) return b.copyOfRange(s.i + 3, k.to) }
                s.i = to
            }
            val s2 = Scan(b, stop); s2.id(); val z = s2.size() ?: 0; val more = if (z in 1..60_000_000) maxOf(65_536, (s2.i + z - b.size).toInt()) else 1_000_000
            val r = read(c.cluster + b.size, more); if (r.isEmpty()) return null; b += r
        }
        return null
    }

    /** Un MKV de un solo cuadro: el de ese minuto, con la descripción original de la pista. */
    internal fun one(t: Double): ByteArray? {
        val f = load() ?: run { if (++tries > 3) hopeless = true; return null }
        val c = f.cues.minBy { abs(it.time - t) }; val data = frame(f, c) ?: return null
        val o = ByteArrayOutputStream(data.size + f.track.size + 200)
        fun pack(v: Long, b: ByteArray): ByteArray { val x = ByteArrayOutputStream(); for (k in 3 downTo 0) if ((v shr (8 * k)) != 0L) x.write((v shr (8 * k)).toInt() and 0xff); x.write(0x08); for (k in 3 downTo 0) x.write(b.size ushr (8 * k) and 0xff); x.write(b); return x.toByteArray() }
        o.write(pack(0x1A45DFA3, pack(0x4286, byteArrayOf(1)) + pack(0x42F7, byteArrayOf(1)) + pack(0x42F2, byteArrayOf(4)) + pack(0x42F3, byteArrayOf(8)) + pack(0x4282, "matroska".toByteArray()) + pack(0x4287, byteArrayOf(4)) + pack(0x4285, byteArrayOf(2))))
        val number = byteArrayOf((0x80 or f.number.toInt()).toByte())
        o.write(pack(0x18538067, pack(INFO, pack(0x2AD7B1, byteArrayOf(0x0F, 0x42, 0x40)) + pack(0x4489, byteArrayOf(0x42, 0x28, 0, 0))) + pack(TRACKS, pack(0xAE, f.track)) + pack(CLUSTER, pack(0xE7, byteArrayOf(0)) + pack(0xA3, number + byteArrayOf(0, 0, 0x80.toByte()) + data))))
        return o.toByteArray()
    }

    private fun still(t: Double): Bitmap? {
        val all = one(t) ?: return null; val r = MediaMetadataRetriever()
        try {
            r.setDataSource(object : MediaDataSource() {
                override fun readAt(p: Long, b: ByteArray, off: Int, n: Int): Int { if (p >= all.size) return -1; val k = minOf(n.toLong(), all.size - p).toInt(); System.arraycopy(all, p.toInt(), b, off, k); return k }
                override fun getSize() = all.size.toLong(); override fun close() {}
            })
            if (Build.VERSION.SDK_INT >= 27) return r.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 480, 270)
            val full = r.getFrameAtTime(0) ?: return null; return Bitmap.createScaledBitmap(full, 480, 480 * full.height / full.width, true)
        } finally { runCatching { r.release() } }
    }
    private companion object { const val STEP = 10.0; const val CLUSTER = 0x1F43B675L; const val SEEK = 0x114D9B74L; const val INFO = 0x1549A966L; const val TRACKS = 0x1654AE6BL; const val CUES = 0x1C53BB6BL; val WANTED = setOf(SEEK, INFO, TRACKS, CUES) }
}
