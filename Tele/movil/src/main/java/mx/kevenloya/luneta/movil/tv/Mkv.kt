package mx.kevenloya.luneta.movil.tv

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import mx.kevenloya.luneta.tele.core.Net
import okhttp3.Request

// Lee un MKV por internet sin bajarlo completo: solo el índice y los pedazos que hacen falta. Es lo mismo que Matroska.swift.

class BridgeTrouble(message: String) : Exception(message) {
    companion object {
        fun notMkv() = BridgeTrouble("Esta versión no se puede mandar a la TV. Prueba con otra."); fun noIndex() = BridgeTrouble("Esta versión no trae índice y no se puede mandar a la TV. Prueba con otra.")
        fun noAudio() = BridgeTrouble("La TV no acepta el audio de esta versión. Prueba con otra."); fun network() = BridgeTrouble("Se cortó la conexión con el video")
    }
}

/** Un archivo en internet del que se piden pedazos. */
class RemoteFile(private val origin: String) {
    @Volatile private var direct: String? = null
    @Volatile var size = 0L; private set
    private val http = Net.client.newBuilder().cache(null).readTimeout(20, TimeUnit.SECONDS).callTimeout(60, TimeUnit.SECONDS).build()

    suspend fun read(from: Long, count: Int): ByteArray = withContext(Dispatchers.IO) {
        if (size > 0 && from >= size) return@withContext ByteArray(0)
        for (n in 0..2) {
            try {
                http.newCall(Request.Builder().url(direct ?: origin).header("Range", "bytes=$from-${from + maxOf(1, count) - 1}").header("Accept-Encoding", "identity").build()).execute().use { r ->
                    if (r.code == 206) {
                        // Ya sin vueltas: así no se le pide al addon resolver el link cada vez
                        if (direct == null) direct = r.request.url.toString()
                        if (size == 0L) r.header("Content-Range")?.substringAfterLast('/')?.toLongOrNull()?.let { size = it }
                        return@withContext r.body.bytes()
                    }
                }
            } catch (_: IOException) {}
            direct = null // pudo vencer
            if (n < 2) delay((n + 1) * 500L)
        }
        throw BridgeTrouble.network()
    }
}

/** Un pedazo del archivo: de dónde a dónde. */
class Span(val from: Int, val to: Int) { val size get() = to - from }

/** Las cajitas de las que está hecho un MKV. */
class Boxes(val b: ByteArray, var i: Int = 0) {
    class Item(val id: Long, val start: Int, val end: Int)
    fun u(k: Int) = b[k].toInt() and 0xff
    fun id(): Long? { if (i >= b.size || u(i) == 0) return null; val n = Integer.numberOfLeadingZeros(u(i)) - 23; if (n > 4 || i + n > b.size) return null; var v = 0L; repeat(n) { v = v shl 8 or u(i++).toLong() }; return v }
    /** -1: no dice cuánto mide. */
    fun size(): Long? {
        if (i >= b.size || u(i) == 0) return null; val n = Integer.numberOfLeadingZeros(u(i)) - 23; if (i + n > b.size) return null
        val top = (1 shl (8 - n)) - 1; var v = (u(i) and top).toLong(); var full = v == top.toLong(); i++
        repeat(n - 1) { if (u(i) != 0xff) full = false; v = v shl 8 or u(i++).toLong() }; return if (full) -1 else v
    }
    fun items(from: Int = 0, to: Int = b.size): List<Item> { val l = ArrayList<Item>(); i = from; while (i < to) { val d = id() ?: break; val s = size() ?: break; val e = if (s < 0) to else minOf(to.toLong(), i + s).toInt(); l += Item(d, i, e); i = e }; return l }
    fun num(x: Item): Long { var v = 0L; for (k in x.start until minOf(x.end, x.start + 8)) v = v shl 8 or u(k).toLong(); return v }
    fun real(x: Item): Double = when (x.end - x.start) { 4 -> java.lang.Float.intBitsToFloat(num(x).toInt()).toDouble(); 8 -> java.lang.Double.longBitsToDouble(num(x)); else -> 0.0 }
    fun text(x: Item): String { var e = x.start; while (e < x.end && b[e] != 0.toByte()) e++; return String(b, x.start, e - x.start, Charsets.UTF_8) }
    fun bytes(x: Item): ByteArray = b.copyOfRange(x.start, x.end)
}

enum class Sort { Video, Audio, Text }
class Colors(var primaries: Int = 2, var transfer: Int = 2, var matrix: Int = 2, var full: Boolean = false)
class Track {
    var number = 0; var sort = Sort.Text; var codec = ""; var name = ""; var language = "eng"; var setup = ByteArray(0); var forced = false
    /** Cuánto dura un cuadro, en nanosegundos. 0: no dice. */
    var frame = 0L; var width = 0; var height = 0; var shownWidth = 0; var shownHeight = 0; var rate = 48000.0; var channels = 2; var color: Colors? = null
    /** Dolby Vision, si trae. */
    var dolby = ByteArray(0)
    /** Lo que cada cuadro trae recortado al principio. */
    var strip = ByteArray(0); var squeezed = false
}

class MkvFile private constructor(val file: RemoteFile) {
    class Cue(val time: Double, val tick: Long, val cluster: Long, val inside: Int?)
    class Block(val track: Int, val tick: Long, val key: Boolean, val frames: List<Span>) { var long: Long? = null }

    var tracks = emptyList<Track>(); private set
    var duration = 0.0; private set
    /** Nanosegundos por marca de tiempo. */
    var scale = 1_000_000L; private set
    var cues = emptyList<Cue>(); private set
    /** Dónde acaba lo último que es video. */
    var end = 0L; private set
    val video get() = tracks.firstOrNull { it.sort == Sort.Video }

    private suspend fun load() {
        val head = file.read(0, 393_216); val h = Boxes(head)
        if (h.id() != 0x1A45DFA3L) throw BridgeTrouble.notMkv(); val skip = h.size() ?: throw BridgeTrouble.notMkv(); h.i += skip.toInt()
        if (h.id() != 0x18538067L || h.size() == null) throw BridgeTrouble.notMkv()
        val base = h.i.toLong(); val places = HashMap<Long, Long>(); val done = HashSet<Long>(); var index: ByteArray? = null
        /** Un elemento completo, aunque haya que ir por él. */
        suspend fun whole(at: Long): Triple<Long, ByteArray, Long>? {
            var b = if (at + 16 <= head.size) head.copyOfRange(at.toInt(), head.size) else file.read(at, 65_536); val c = Boxes(b); val id = c.id() ?: return null; val s = c.size() ?: return null; val k = c.i
            if (id == CLUSTER || s < 0) return Triple(id, ByteArray(0), at)
            val next = at + k + s; if (id !in WANTED || s >= 64_000_000) return Triple(id, ByteArray(0), next)
            if (b.size - k < s) b += file.read(at + b.size, (s - (b.size - k)).toInt()); if (b.size - k < s) return null
            return Triple(id, b.copyOfRange(k, k + s.toInt()), next)
        }
        fun take(id: Long, b: ByteArray) {
            if (b.isEmpty() || (id != SEEK && !done.add(id))) return; val c = Boxes(b)
            when (id) {
                SEEK -> for (s in c.items()) if (s.id == 0x4DBBL) { var what = 0L; var at = -1L; for (x in c.items(s.start, s.end)) if (x.id == 0x53ABL) what = c.num(x) else if (x.id == 0x53ACL) at = c.num(x); if (at >= 0) places.putIfAbsent(what, base + at) }
                INFO -> { var d = 0.0; for (x in c.items()) if (x.id == 0x2AD7B1L) scale = maxOf(1, c.num(x)) else if (x.id == 0x4489L) d = c.real(x); duration = d * scale / 1e9 }
                TRACKS -> tracks = c.items().filter { it.id == 0xAEL }.mapNotNull { track(c, it) }
                CUES -> index = b
            }
        }
        var at = base
        for (n in 0 until 40) { val (id, body, next) = whole(at) ?: break; if (next <= at) break; take(id, body); at = next }
        for (id in listOf(SEEK, INFO, TRACKS, CUES)) if (id !in done) places[id]?.let { p -> whole(p)?.let { if (it.first == id) take(id, it.second) } }
        val v = video ?: throw BridgeTrouble.notMkv(); index?.let { read(it, base, v.number) }
        // El índice suele ir al final: ahí ya no hay video
        end = file.size; val p = places[CUES]; val last = cues.lastOrNull(); if (p != null && last != null && p > last.cluster) end = minOf(end, p)
    }
    private fun read(b: ByteArray, base: Long, video: Int) {
        val c = Boxes(b); val mine = ArrayList<Cue>(); val any = ArrayList<Cue>()
        for (p in c.items()) if (p.id == 0xBBL) { var tick = 0L
            for (x in c.items(p.start, p.end)) { if (x.id == 0xB3L) tick = c.num(x); if (x.id != 0xB7L) continue; var t = 0; var at = -1L; var inside: Int? = null
                for (y in c.items(x.start, x.end)) when (y.id) { 0xF7L -> t = c.num(y).toInt(); 0xF1L -> at = c.num(y); 0xF0L -> inside = c.num(y).toInt() }
                if (at >= 0) Cue(tick.toDouble() * scale / 1e9, tick, base + at, inside).let { if (t == video) mine += it; any += it } }
        }
        cues = mine.ifEmpty { any }.sortedBy { it.tick }.distinctBy { it.tick }
    }

    companion object {
        private const val CLUSTER = 0x1F43B675L; private const val SEEK = 0x114D9B74L; private const val INFO = 0x1549A966L; private const val TRACKS = 0x1654AE6BL; private const val CUES = 0x1C53BB6BL; private val WANTED = setOf(SEEK, INFO, TRACKS, CUES)
        suspend fun open(url: String): MkvFile = MkvFile(RemoteFile(url)).also { withContext(Dispatchers.Default) { it.load() } }

        private fun track(c: Boxes, e: Boxes.Item): Track? {
            val t = Track(); var type = 0
            for (x in c.items(e.start, e.end)) when (x.id) {
                0xD7L -> t.number = c.num(x).toInt(); 0x83L -> type = c.num(x).toInt(); 0x86L -> t.codec = c.text(x); 0x63A2L -> t.setup = c.bytes(x)
                0x22B59CL -> if (t.language == "eng") t.language = c.text(x); 0x22B59DL -> t.language = c.text(x); 0x536EL -> t.name = c.text(x); 0x23E383L -> t.frame = c.num(x); 0x55AAL -> t.forced = c.num(x) != 0L
                0xE0L -> for (y in c.items(x.start, x.end)) when (y.id) {
                    0xB0L -> t.width = c.num(y).toInt(); 0xBAL -> t.height = c.num(y).toInt(); 0x54B0L -> t.shownWidth = c.num(y).toInt(); 0x54BAL -> t.shownHeight = c.num(y).toInt()
                    0x55B0L -> t.color = Colors().apply { for (z in c.items(y.start, y.end)) { val v = c.num(z).toInt(); when (z.id) { 0x55B1L -> matrix = v; 0x55BAL -> transfer = v; 0x55BBL -> primaries = v; 0x55B9L -> full = v == 2 } } }
                }
                0xE1L -> for (y in c.items(x.start, x.end)) if (y.id == 0xB5L) t.rate = c.real(y) else if (y.id == 0x9FL) t.channels = c.num(y).toInt()
                0x41E4L -> { var kind = 0L; var extra = ByteArray(0); for (y in c.items(x.start, x.end)) if (y.id == 0x41E7L) kind = c.num(y) else if (y.id == 0x41EDL) extra = c.bytes(y); if (kind == 0x64766343L || kind == 0x64767643L) t.dolby = extra } // dvcC, dvvC
                0x6D80L -> for (y in c.items(x.start, x.end)) if (y.id == 0x6240L) for (z in c.items(y.start, y.end)) if (z.id == 0x5034L) { var algo = 0L; var set = ByteArray(0); for (w in c.items(z.start, z.end)) if (w.id == 0x4254L) algo = c.num(w) else if (w.id == 0x4255L) set = c.bytes(w); if (algo == 3L) t.strip = set else t.squeezed = true }
            }
            if (t.number <= 0) return null
            t.sort = when (type) { 1 -> Sort.Video; 2 -> Sort.Audio; 17 -> Sort.Text; else -> return null }; return t
        }

        /** Recorre los bloques de un pedazo que empieza en un cluster. La función regresa false para parar. */
        fun walk(b: ByteArray, see: (Block) -> Boolean) {
            val c = Boxes(b); var now = 0L
            while (c.i < b.size) {
                val id = c.id() ?: return; val s = c.size() ?: return; if (id == CLUSTER) continue // se entra al cluster
                if (s < 0) return; val from = c.i; if (from + s > b.size) { if (id == 0xE7L || id == 0xA3L || id == 0xA0L) return; return }; val to = from + s.toInt()
                when (id) {
                    0xE7L -> now = c.num(Boxes.Item(id, from, to))
                    0xA3L -> if (s >= 4) block(c, from, to, now, null)?.let { if (!see(it)) return }
                    0xA0L -> { var body: Boxes.Item? = null; var long: Long? = null; var refers = false
                        for (x in c.items(from, to)) if (x.id == 0xA1L) body = x else if (x.id == 0x9BL) long = c.num(x) else if (x.id == 0xFBL) refers = true
                        body?.let { y -> block(c, y.start, y.end, now, !refers)?.let { k -> k.long = long; if (!see(k)) return } } }
                }
                c.i = to
            }
        }
        private fun block(c: Boxes, from: Int, to: Int, now: Long, key: Boolean?): Block? {
            c.i = from; val t = c.size() ?: return null; if (c.i + 3 > to) return null
            val tick = now + (c.u(c.i) shl 8 or c.u(c.i + 1)).toShort(); val flags = c.u(c.i + 2); c.i += 3; val lace = flags and 0x06; val l = ArrayList<Span>(1)
            if (lace == 0) l += Span(c.i, to) else {
                if (c.i >= to) return null; val n = c.u(c.i++) + 1; val sizes = ArrayList<Int>(n)
                when (lace) {
                    0x02 -> repeat(n - 1) { var s = 0; while (c.i < to) { val v = c.u(c.i++); s += v; if (v != 255) break }; sizes += s }
                    0x04 -> ((to - c.i) / n).let { s -> repeat(n - 1) { sizes += s } }
                    else -> for (j in 0 until n - 1) { val at = c.i; val v = c.size() ?: return null; sizes += if (j == 0) v.toInt() else sizes[j - 1] + v.toInt() - ((1 shl (7 * (c.i - at) - 1)) - 1) }
                }
                for (s in sizes) { if (s < 0 || c.i + s > to) return null; l += Span(c.i, c.i + s); c.i += s }; l += Span(c.i, to)
            }
            return Block(t.toInt(), tick, key ?: (flags and 0x80 != 0), l)
        }
    }
}
