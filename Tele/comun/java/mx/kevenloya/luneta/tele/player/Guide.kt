package mx.kevenloya.luneta.tele.player

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.*
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.SubtitleParser
import java.io.BufferedInputStream
import java.io.InputStream
import java.util.concurrent.ConcurrentSkipListMap
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.kevenloya.luneta.tele.core.Net
import okhttp3.Request

/**
 * Hay archivos MKV sin índice, o con uno que el reproductor no entiende. Con esos, cualquier salto se va al segundo cero.
 * Aquí se busca el punto dentro del archivo: se lee un pedacito, se ve qué minuto es y se afina en unos cuantos intentos.
 */
@OptIn(UnstableApi::class)
class Guide(private val url: String, private val start: Double) {
    private class Place(val at: Long, val time: Double)
    private val points = ConcurrentSkipListMap<Long, Long>().apply { put(0L, 0L) }
    @Volatile var active = false; private set
    @Volatile private var length = 0L; @Volatile private var total = 0.0; @Volatile private var scale = 1_000_000L; @Volatile private var real = url
    private val client = Net.client.newBuilder().cache(null).callTimeout(20, TimeUnit.SECONDS).build()

    /** Deja listo el salto a ese segundo. false: no se encontró. */
    suspend fun prepare(t: Double): Boolean = withContext(Dispatchers.IO) { locate(t) }

    internal fun place(t: Double) = points.floorEntry((t * 1e6).toLong())
    private fun locate(t: Double): Boolean {
        if (t < 8) return true
        points.floorEntry((t * 1e6).toLong())?.let { if (it.key > 0 && t - it.key / 1e6 < NEAR) return true }
        var lo = Place(0, 0.0); var hi = Place(length, total); var best: Place? = null
        for (n in 0 until 24) {
            if (hi.at - lo.at < 262_144 || hi.time <= lo.time) { if (best == null && lo.at == 0L) return true; break }
            // Primero a ojo, según el tiempo; si no se acerca, a la mitad
            val f = if (n % 2 == 1 && n > 2) 0.5 else ((t - NEAR / 3 - lo.time) / (hi.time - lo.time)).coerceIn(0.01, 0.97)
            val guess = lo.at + ((hi.at - lo.at) * f).toLong()
            val p = runCatching { cluster(guess, hi.at) }.getOrElse { if (n > 16) null else continue }
            if (p == null) { hi = Place(guess, hi.time); continue }
            if (p.time > t) hi = Place(guess, p.time) else { best = p; lo = Place(p.at + 4, p.time); if (t - p.time < NEAR) break }
        }
        val b = best ?: return false
        points[(b.time * 1e6).toLong()] = b.at; return true
    }

    private fun open(from: Long): InputStream {
        val r = client.newCall(Request.Builder().url(real).header("Range", "bytes=$from-").header("Accept-Encoding", "identity").build()).execute()
        if (r.code != 206 && !(r.code == 200 && from == 0L)) { r.close(); error("sin rangos: ${r.code}") }
        real = r.request.url.toString(); r.header("Content-Range")?.substringAfterLast('/')?.toLongOrNull()?.let { length = it } ?: r.body.contentLength().let { if (r.code == 200 && it > 0) length = it }
        val s = BufferedInputStream(r.body.byteStream(), 65_536)
        return object : InputStream() { override fun read() = s.read(); override fun close() { r.close() } }
    }
    /** El primer bloque que empieza después de ese punto, con su tiempo. */
    private fun cluster(from: Long, until: Long): Place? = open(from).use { s ->
        var at = from; var w = 0; val last = minOf(until, from + 40_000_000)
        fun byte(): Int { at++; return s.read().also { if (it < 0) throw java.io.EOFException() } }
        try { while (at < last) {
            w = (w shl 8) or byte()
            if (w == CLUSTER) { w = 0; val head = at - 4; val t = time(::byte); if (t != null && t <= total * 1.05 + 5) return Place(head, t) }
        } } catch (_: java.io.EOFException) {}
        null
    }
    /** Lee el tiempo del bloque. Antes puede venir una suma de control o relleno. */
    private fun time(byte: () -> Int): Double? {
        fun number(): Long { val a = byte(); if (a == 0) return -1; val n = Integer.numberOfLeadingZeros(a) - 24; var v = (a and (0x7f shr n)).toLong(); repeat(n) { v = (v shl 8) or byte().toLong() }; return v }
        if (number() < 0) return null
        for (i in 0..3) when (byte()) {
            0xE7 -> { val n = number(); if (n !in 1..8) return null; var v = 0L; repeat(n.toInt()) { v = (v shl 8) or byte().toLong() }; return if (v < 0) null else v * scale / 1e9 }
            0xBF, 0xEC -> { val n = number(); if (n !in 0..4096) return null; repeat(n.toInt()) { byte() } }
            else -> return null
        }
        return null
    }
    private fun learn() {
        val h = ByteArray(262_144); var n = 0
        open(0).use { s -> while (n < h.size) { val b = s.read(); if (b < 0) break; h[n++] = b.toByte() } }
        fun find(vararg k: Int, from: Int = 0, to: Int = n): Int { for (i in from until to - k.size) if (k.indices.all { h[i + it].toInt() and 0xff == k[it] }) return i; return -1 }
        val info = find(0x15, 0x49, 0xA9, 0x66); if (info < 0) return
        val s = find(0x2A, 0xD7, 0xB1, from = info, to = minOf(n, info + 4096)); if (s < 0) return
        val c = (h[s + 3].toInt() and 0xff) - 0x80; if (c !in 1..8) return
        var v = 0L; for (i in 0 until c) v = (v shl 8) or (h[s + 4 + i].toLong() and 0xff); if (v in 1..1_000_000_000) scale = v
    }
    private fun ending(): Double {
        var best = 0.0; var from = maxOf(0, length - 12_000_000); total = 1e6
        while (true) { val p = cluster(from, length) ?: break; best = p.time; from = p.at + 4 }
        return best
    }

    /** Corre en el hilo que baja el video, así que puede esperar a la red. */
    internal fun fix(m: SeekMap): SeekMap {
        if (m.isSeekable) return m
        return runCatching {
            learn(); if (length <= 0) return m
            total = if (m.durationUs == C.TIME_UNSET) ending() else m.durationUs / 1e6
            if (total < 1) return m
            active = true; if (start > 8) locate(start)
            android.util.Log.i("Luneta", "video sin índice: se busca por partes")
            object : SeekMap {
                override fun isSeekable() = true
                override fun getDurationUs() = (total * 1e6).toLong()
                override fun getSeekPoints(t: Long): SeekMap.SeekPoints { val e = points.floorEntry(maxOf(0, t))!!; return SeekMap.SeekPoints(SeekPoint(e.key, e.value)) }
            }
        }.onFailure { android.util.Log.w("Luneta", "guía: $it") }.getOrDefault(m)
    }

    private inner class Wrapped(val x: Extractor) : Extractor {
        override fun sniff(i: ExtractorInput) = x.sniff(i)
        override fun getSniffFailureDetails() = x.sniffFailureDetails
        override fun init(o: ExtractorOutput) = x.init(object : ExtractorOutput {
            override fun track(id: Int, type: Int) = o.track(id, type)
            override fun endTracks() = o.endTracks()
            override fun seekMap(m: SeekMap) = o.seekMap(fix(m))
        })
        override fun read(i: ExtractorInput, p: PositionHolder) = x.read(i, p)
        override fun seek(p: Long, t: Long) = x.seek(p, t)
        override fun release() = x.release()
        override fun getUnderlyingImplementation() = x.underlyingImplementation
    }
    val extractors = object : ExtractorsFactory {
        private val base = DefaultExtractorsFactory()
        private fun wrap(l: Array<Extractor>) = l.map { if (it.underlyingImplementation is MatroskaExtractor) Wrapped(it) else it }.toTypedArray()
        override fun createExtractors() = wrap(base.createExtractors())
        override fun createExtractors(u: Uri, h: Map<String, List<String>>) = wrap(base.createExtractors(u, h))
        override fun setSubtitleParserFactory(f: SubtitleParser.Factory): ExtractorsFactory { base.setSubtitleParserFactory(f); return this }
        @Deprecated("igual que la original") @Suppress("DEPRECATION") override fun experimentalSetTextTrackTranscodingEnabled(b: Boolean): ExtractorsFactory { base.experimentalSetTextTrackTranscodingEnabled(b); return this }
        override fun experimentalSetCodecsToParseWithinGopSampleDependencies(c: Int): ExtractorsFactory { base.experimentalSetCodecsToParseWithinGopSampleDependencies(c); return this }
    }
    private companion object { const val CLUSTER = 0x1F43B675; const val NEAR = 6.0 }
}
