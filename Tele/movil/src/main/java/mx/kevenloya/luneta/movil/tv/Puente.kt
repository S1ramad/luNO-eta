package mx.kevenloya.luneta.movil.tv

import java.io.BufferedInputStream
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToLong
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import mx.kevenloya.luneta.tele.core.Cue
import mx.kevenloya.luneta.tele.core.Pick
import mx.kevenloya.luneta.tele.core.Speech

// Un MKV visto como lo pide la TV: una lista de pedacitos en MP4, con sus audios y subtítulos aparte. El video y el audio pasan tal cual, sin perder calidad.

private class Out(n: Int = 4096) {
    var b = ByteArray(n); var n = 0
    private fun room(k: Int) { if (n + k > b.size) b = b.copyOf(maxOf(b.size * 2, n + k)) }
    fun u8(v: Int) { room(1); b[n++] = v.toByte() }
    fun u16(v: Int) { u8(v shr 8); u8(v) }
    fun u32(v: Int) { u16(v shr 16); u16(v) }
    fun u64(v: Long) { u32((v shr 32).toInt()); u32(v.toInt()) }
    fun text(s: String) = put(s.toByteArray())
    fun zeros(k: Int) = repeat(k) { u8(0) }
    fun put(x: ByteArray, from: Int = 0, to: Int = x.size) { room(to - from); System.arraycopy(x, from, b, n, to - from); n += to - from }
    fun set32(at: Int, v: Int) { for (k in 0..3) b[at + k] = (v shr (24 - 8 * k)).toByte() }
    inline fun box(name: String, f: () -> Unit) { val at = n; u32(0); text(name); f(); set32(at, n - at) }
    inline fun full(name: String, version: Int = 0, flags: Int = 0, f: () -> Unit) = box(name) { u32(version shl 24 or flags); f() }
    fun done(): ByteArray = b.copyOf(n)
}
/** Lee de bit en bit. */
private class Bits(val b: ByteArray, val from: Int = 0) { var at = 0; fun take(n: Int): Int { var v = 0; repeat(n) { val k = from + at / 8; v = v shl 1 or if (k < b.size) (b[k].toInt() and 0xff shr (7 - at % 8)) and 1 else 0; at++ }; return v } }
private fun ByteArray.at(i: Int) = this[i].toInt() and 0xff

class Sample(val at: Span, val long: Int, val shift: Int = 0, val key: Boolean = true)

/** Una pista lista para mandarse: cómo se anuncia y cómo se describe. */
class Lane private constructor(val track: Track, val codec: String, val scale: Int, /** Muestras por cuadro de audio. */ val samples: Int, val channels: Int, private val entry: ByteArray) {
    private val video get() = track.sort == Sort.Video

    /** El encabezado de la pista. */
    fun opening(): ByteArray { val o = Out(); val t = track
        fun matrix() { for (v in intArrayOf(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)) o.u32(v) }
        o.box("ftyp") { o.text("iso6"); o.u32(1); o.text("iso6mp41cmfcdash") }
        o.box("moov") {
            o.full("mvhd") { o.u32(0); o.u32(0); o.u32(1000); o.u32(0); o.u32(0x10000); o.u16(0x100); o.zeros(10); matrix(); o.zeros(24); o.u32(2) }
            o.box("trak") {
                o.full("tkhd", 0, 7) { o.u32(0); o.u32(0); o.u32(1); o.u32(0); o.u32(0); o.zeros(12); o.u16(if (video) 0 else 0x100); o.u16(0); matrix(); val w = if (t.shownHeight > 0 && t.shownWidth > 0) t.height * t.shownWidth / t.shownHeight else t.width; o.u32(if (video) w shl 16 else 0); o.u32(if (video) t.height shl 16 else 0) }
                o.box("mdia") {
                    o.full("mdhd") { o.u32(0); o.u32(0); o.u32(scale); o.u32(0); o.u16(0x55C4); o.u16(0) }
                    o.full("hdlr") { o.u32(0); o.text(if (video) "vide" else "soun"); o.zeros(12); o.text("Luneta"); o.u8(0) }
                    o.box("minf") {
                        if (video) o.full("vmhd", 0, 1) { o.zeros(8) } else o.full("smhd") { o.zeros(4) }
                        o.box("dinf") { o.full("dref") { o.u32(1); o.full("url ", 0, 1) {} } }
                        o.box("stbl") { o.full("stsd") { o.u32(1); o.put(entry) }; o.full("stts") { o.u32(0) }; o.full("stsc") { o.u32(0) }; o.full("stsz") { o.u32(0); o.u32(0) }; o.full("stco") { o.u32(0) } }
                    }
                }
            }
            o.box("mvex") { o.full("trex") { o.u32(1); o.u32(1); o.u32(0); o.u32(0); o.u32(0) } }
        }
        return o.done()
    }
    /** Un pedazo: from es cuándo empieza, en la medida de la pista. */
    fun piece(n: Int, from: Long, l: List<Sample>, b: ByteArray): ByteArray { val strip = track.strip; val o = Out(l.sumOf { it.at.size + strip.size } + 2000 + l.size * 16)
        o.box("styp") { o.text("msdh"); o.u32(0); o.text("msdhmsixcmfs") }; val moof = o.n; var fix = 0
        o.box("moof") { o.full("mfhd") { o.u32(n + 1) }
            o.box("traf") { o.full("tfhd", 0, 0x020000) { o.u32(1) }; o.full("tfdt", 1) { o.u64(from) }
                o.full("trun", 1, if (video) 0xF01 else 0x301) { o.u32(l.size); fix = o.n; o.u32(0); for (s in l) { o.u32(s.long); o.u32(s.at.size + strip.size); if (video) { o.u32(if (s.key) 0x02000000 else 0x01010000); o.u32(s.shift) } } } } }
        o.set32(fix, o.n - moof + 8); o.box("mdat") { for (s in l) { o.put(strip); o.put(b, s.at.from, s.at.to) } }
        return o.done()
    }

    companion object {
        private fun hex(v: Int) = "%02X".format(v)
        fun video(t: Track): Lane? { val s = t.setup; val name: String; val code: String
            when {
                t.codec == "V_MPEG4/ISO/AVC" && s.size > 6 -> { name = "avc1"; code = "avc1." + hex(s.at(1)) + hex(s.at(2)) + hex(s.at(3)) }
                t.codec == "V_MPEGH/ISO/HEVC" && s.size > 22 -> {
                    // Dolby Vision de una sola capa: sin avisarlo, la TV lo pinta morado y verde
                    if (t.dolby.size >= 4 && t.dolby.at(2) shr 1 == 5) { name = "dvh1"; code = "dvh1.05.%02d".format((t.dolby.at(2) and 1 shl 5) or (t.dolby.at(3) shr 3)) }
                    else { name = "hvc1"; val space = listOf("", "A", "B", "C")[s.at(1) shr 6]; val tier = if (s.at(1) and 0x20 != 0) "H" else "L"; var compat = 0; for (k in 2..5) compat = compat shl 8 or s.at(k)
                        code = "hvc1.$space${s.at(1) and 0x1F}.${Integer.toHexString(Integer.reverse(compat)).uppercase()}.$tier${s.at(12)}" + (6..11).map(s::at).dropLastWhile { it == 0 }.joinToString("") { "." + Integer.toHexString(it).uppercase() } }
                }
                t.codec == "V_AV1" && s.size >= 4 -> { name = "av01"; code = "av01.%d.%02d%s.%02d".format(s.at(1) shr 5, s.at(1) and 0x1F, if (s.at(2) and 0x80 != 0) "H" else "M", if (s.at(2) and 0x40 != 0) 10 else 8) }
                else -> return null
            }
            val o = Out()
            o.box(name) {
                o.zeros(6); o.u16(1); o.zeros(16); o.u16(t.width); o.u16(t.height); o.u32(0x480000); o.u32(0x480000); o.u32(0); o.u16(1); o.zeros(32); o.u16(24); o.u16(0xFFFF)
                o.box(if (name == "avc1") "avcC" else if (name == "av01") "av1C" else "hvcC") { o.put(s) }; if (name == "dvh1") o.box("dvcC") { o.put(t.dolby) }
                t.color?.let { c -> if (c.transfer != 2 || c.primaries != 2) o.box("colr") { o.text("nclx"); o.u16(c.primaries); o.u16(c.transfer); o.u16(c.matrix); o.u8(if (c.full) 0x80 else 0) } }
                if (t.shownWidth > 0 && t.shownHeight > 0 && abs(t.shownWidth * t.height - t.shownHeight * t.width) > t.height * 4) o.box("pasp") { o.u32(t.shownWidth * t.height); o.u32(t.shownHeight * t.width) }
            }
            return Lane(t, code, 90000, 0, 0, o.done())
        }
        fun canSend(t: Track) = listOf("A_AAC", "A_AC3", "A_EAC3").any { t.codec == it || t.codec.startsWith("$it/") } && !t.squeezed && (!t.codec.startsWith("A_AAC") || t.setup.size >= 2)

        /** first: el primer cuadro; ahí viene escrito cómo está hecho el audio Dolby. */
        fun audio(t: Track, first: ByteArray): Lane? { val o = Out(); var rate = t.rate.toInt(); var channels = t.channels; val samples: Int; val codec: String
            fun head() { o.zeros(6); o.u16(1); o.zeros(8); o.u16(channels); o.u16(16); o.u32(0); o.u32(rate shl 16) }
            if (t.codec.startsWith("A_AAC")) {
                val x = Bits(t.setup); var kind = x.take(5); if (kind == 31) kind = 32 + x.take(6); val k = x.take(4); val table = intArrayOf(96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350)
                rate = if (k == 15) x.take(24) else table.getOrElse(k) { rate }; val c = x.take(4); channels = if (c == 7) 8 else if (c > 0) c else channels; samples = 1024; codec = "mp4a.40.$kind"
                o.box("mp4a") { head(); o.full("esds") { val z = t.setup.size; o.u8(3); o.u8(23 + z); o.u16(1); o.u8(0); o.u8(4); o.u8(15 + z); o.u8(0x40); o.u8(0x15); o.zeros(3); o.u32(0); o.u32(0); o.u8(5); o.u8(z); o.put(t.setup); o.u8(6); o.u8(1); o.u8(2) } }
            } else {
                if (first.size <= 8 || first.at(0) != 0x0B || first.at(1) != 0x77) return null
                val rates = intArrayOf(48000, 44100, 32000, 24000); val wide = intArrayOf(2, 1, 2, 3, 3, 4, 4, 5)
                if (first.at(5) shr 3 <= 10) {
                    val x = Bits(first, 4); val f = x.take(2); val size = x.take(6); val id = x.take(5); val mode = x.take(3); val a = x.take(3); if (a and 1 != 0 && a != 1) x.take(2); if (a and 4 != 0) x.take(2); if (a == 2) x.take(2); val low = x.take(1)
                    rate = rates[minOf(f, 2)]; channels = wide[a] + low; samples = 1536; codec = "ac-3"
                    o.box("ac-3") { head(); o.box("dac3") { val v = (f shl 22) or (id shl 17) or (mode shl 14) or (a shl 11) or (low shl 10) or (size shr 1 shl 5); o.u8(v shr 16); o.u16(v) } }
                } else {
                    // Un cuadro puede traer un segundo pedazo con los canales de más (7.1)
                    var i = 0; var bytes = 0; var f = 0; var id = 16; var a = 0; var low = 0; var extra = 0; var place = 0; var blocks = 6
                    while (i + 8 < first.size && first.at(i) == 0x0B && first.at(i + 1) == 0x77) {
                        val x = Bits(first, i + 2); val type = x.take(2); x.take(3); val n = (x.take(11) + 1) * 2; val f1 = x.take(2); val f2 = x.take(2); val a1 = x.take(3); val l1 = x.take(1); val d1 = x.take(5)
                        if (type == 1) { extra++; x.take(5); if (x.take(1) == 1) x.take(8); if (a1 == 0) { x.take(5); if (x.take(1) == 1) x.take(8) }
                            if (x.take(1) == 1) { val m = x.take(16); for ((bit, to) in listOf(5 to 0, 6 to 1, 7 to 2, 8 to 3, 9 to 4, 10 to 5, 11 to 6, 12 to 7, 14 to 8)) if (m shr (15 - bit) and 1 == 1) place = place or (1 shl to) }
                        } else if (i == 0) { f = f1; a = a1; low = l1; id = d1; blocks = if (f1 == 3) 6 else intArrayOf(1, 2, 3, 6)[f2]; rate = if (f1 == 3) intArrayOf(24000, 22050, 16000, 24000)[f2] else rates[f1] } else break
                        bytes += n; i += n
                    }
                    samples = 256 * blocks; channels = maxOf(t.channels, wide[a] + low); codec = "ec-3"; val speed = minOf(8191L, bytes * 8L * rate / samples / 1000).toInt()
                    o.box("ec-3") { head(); o.box("dec3") { o.u16(speed shl 3); val v = (f shl 22) or (id shl 17) or (a shl 9) or (low shl 8); o.u8(v shr 16); o.u16((v and 0xFF00) or (extra shl 1) or (place shr 8)); if (extra > 0) o.u8(place) } }
                }
            }
            return Lane(t, codec, rate, samples, channels, o.done())
        }
    }
}

class Bridge private constructor(private val mkv: MkvFile, /** Los subtítulos de internet que se están usando. */ private val cues: List<Cue>, private val folder: File, private val scope: CoroutineScope) {
    class Sound(val number: Int, val name: String, val language: String)
    private class Piece(val from: MkvFile.Cue, val to: MkvFile.Cue?, val length: Double)
    private lateinit var video: Lane; private var sounds = emptyList<Pair<Sound, Lane>>(); private var texts = emptyList<Sound>(); private var pieces = emptyList<Piece>()

    private fun index(t: Double) = maxOf(0, (pieces.indexOfFirst { it.from.time > t }.takeIf { it >= 0 } ?: pieces.size) - 1)
    private suspend fun prepare(start: Double, original: String?, prefer: Speech, chosen: String?) {
        video = Lane.video(mkv.video ?: throw BridgeTrouble.notMkv()) ?: throw BridgeTrouble.notMkv(); if (mkv.cues.size < 2 || mkv.duration <= 1) throw BridgeTrouble.noIndex()
        // Pedazos de 4 segundos o un poco más, siempre donde hay un cuadro completo
        val out = ArrayList<Piece>(); var a = mkv.cues[0]; for (c in mkv.cues.drop(1)) if (c.time - a.time >= 4 && mkv.duration - c.time > 1) { out += Piece(a, c, c.time - a.time); a = c }; out += Piece(a, null, maxOf(0.5, mkv.duration - a.time)); pieces = out
        val raw = mkv.tracks.filter { it.sort == Sort.Audio && Lane.canSend(it) }; if (raw.isEmpty()) throw BridgeTrouble.noAudio()
        val list = raw.map { Pick.Raw(it.number, it.name, it.language) }; val named = Pick.tidy(list, original)
        // El primer cuadro de cada audio dice cómo está hecho
        val firsts = HashMap<Int, ByteArray>(); val here = index(start)
        for (i in listOf(here, here + 1, 0)) if (firsts.size < named.size && i in pieces.indices) { val b = bytes(i).first; MkvFile.walk(b) { k -> if (k.track !in firsts) raw.firstOrNull { it.number == k.track }?.let { t -> k.frames.firstOrNull()?.let { firsts[k.track] = t.strip + b.copyOfRange(it.from, it.to) } }; firsts.size < raw.size } }
        val all = named.mapNotNull { (id, name) -> val t = raw.first { it.number == id }; val l = Pick.language(Pick.Raw(id, t.name, t.language)); Lane.audio(t, firsts[id] ?: ByteArray(0))?.let { Sound(id, name, if (l == "es") (if ("España" in name) "es-ES" else "es-419") else l ?: "und") to it } }.toMutableList()
        if (all.isEmpty()) throw BridgeTrouble.noAudio(); val best = Pick.audio(list.filter { r -> all.any { it.first.number == r.id } }, prefer, original)
        val i = all.indexOfFirst { it.first.name == chosen }.takeIf { chosen != null && it >= 0 } ?: all.indexOfFirst { it.first.number == best }; if (i > 0) all.add(0, all.removeAt(i))
        sounds = all.filter { it.second.codec == all[0].second.codec } // el reproductor de Chromecast se confunde si los audios vienen en formatos distintos
        val written = mkv.tracks.filter { it.sort == Sort.Text && it.codec.startsWith("S_TEXT") && !it.squeezed }
        texts = if (written.isEmpty()) emptyList() else Pick.tidy(written.map { Pick.Raw(it.number, (if (it.forced) "forced " else "") + it.name, it.language) }, strict = true).map { (id, name) -> Sound(id, name, if (name.startsWith("Ingl")) "en" else "es-419") }
    }
    fun close() { scope.cancel(); folder.deleteRecursively() }

    // Listas

    /** Lo que responde a cada dirección. null: no existe. */
    suspend fun answer(path: String): Pair<String, ByteArray>? {
        val name = path.substringBeforeLast('.'); val kind = path.substringAfterLast('.', ""); val list = "application/vnd.apple.mpegurl"
        if (path == "luneta.m3u8") return list to master().toByteArray(); val who = name.substringBefore('-'); if (kind == "m3u8") return list to playlist(who).toByteArray(); if ('-' !in name) return null
        val rest = name.substringAfter('-'); if (rest == "i") return (if (who == "v") video else sounds.firstOrNull { "a${it.first.number}" == who }?.second)?.let { "video/mp4" to it.opening() }
        val n = rest.toIntOrNull()?.takeIf { it in pieces.indices } ?: return null
        if (who == "sx") return "text/vtt" to vtt(cues.filter { it.end > pieces[n].from.time && it.start < pieces[n].from.time + pieces[n].length }).toByteArray()
        made(n); if (who == "v" && n + 1 in pieces.indices) scope.launch { runCatching { made(n + 1) } } // el siguiente se va bajando mientras se ve este
        val f = File(folder, "$who-$n"); return withContext(Dispatchers.IO) { if (f.exists()) (if (kind == "vtt") "text/vtt" else "video/mp4") to f.readBytes() else null }
    }
    private fun master(): String {
        fun q(s: String) = s.replace('"', '\'')
        val t = video.track; val s = StringBuilder("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n")
        sounds.forEachIndexed { i, (x, l) -> s.append("#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"${q(x.name)}\",LANGUAGE=\"${x.language}\",DEFAULT=${if (i == 0) "YES" else "NO"},AUTOSELECT=YES,CHANNELS=\"${l.channels}\",URI=\"a${x.number}.m3u8\"\n") }
        fun sub(name: String, lang: String, uri: String) { s.append("#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",NAME=\"${q(name)}\",LANGUAGE=\"$lang\",DEFAULT=NO,AUTOSELECT=NO,FORCED=NO,URI=\"$uri\"\n") }
        if (cues.isNotEmpty()) sub(MARK, "es-MX", "sx.m3u8"); for (x in texts) sub(x.name, x.language, "s${x.number}.m3u8")
        val speed = maxOf(500_000L, (mkv.file.size * 8.0 / mkv.duration).toLong()); val codecs = (listOf(video.codec) + sounds.map { it.second.codec }).distinct().joinToString(",")
        s.append("#EXT-X-STREAM-INF:BANDWIDTH=${speed * 2},AVERAGE-BANDWIDTH=$speed,CODECS=\"$codecs\",RESOLUTION=${t.width}x${t.height}"); if (t.frame > 0) s.append(",FRAME-RATE=%.3f".format(Locale.US, 1e9 / t.frame))
        val range = if (video.codec.startsWith("dvh1") || t.color?.transfer == 16) "PQ" else if (t.color?.transfer == 18) "HLG" else "SDR"
        return s.append(",VIDEO-RANGE=$range,AUDIO=\"a\"${if (cues.isEmpty() && texts.isEmpty()) "" else ",SUBTITLES=\"s\""},CLOSED-CAPTIONS=NONE\nv.m3u8\n").toString()
    }
    private fun playlist(who: String): String { val words = who.startsWith("s"); val s = StringBuilder("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:${ceil(pieces.maxOf { it.length }).toInt()}\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n")
        if (!words) s.append("#EXT-X-MAP:URI=\"$who-i.mp4\"\n"); pieces.forEachIndexed { i, p -> s.append("#EXTINF:%.5f,\n".format(Locale.US, p.length)).append("$who-$i.${if (words) "vtt" else "m4s"}\n") }; return s.append("#EXT-X-ENDLIST\n").toString() }

    // Pedazos

    /** Los bytes de un pedazo y dónde acaba. */
    private suspend fun bytes(n: Int): Pair<ByteArray, Long> { val p = pieces[n]; val end = p.to?.let { minOf(mkv.end, it.cluster + (it.inside ?: 65_536) + 16) } ?: mkv.end; return mkv.file.read(p.from.cluster, maxOf(1, end - p.from.cluster).coerceAtMost(200_000_000).toInt()) to end }
    private val lock = Mutex(); private val going = HashMap<Int, Deferred<Unit>>(); private val used = ArrayList<Int>()
    /** Que dos pedidos del mismo pedazo no lo bajen dos veces, y que no se llene el aparato. */
    private suspend fun made(n: Int) {
        val t = lock.withLock { used.remove(n as Any); used += n; going[n]?.takeIf { !it.isCancelled } ?: scope.async(Dispatchers.Default) { make(n) }.also { going[n] = it } }
        try { t.await() } catch (e: Exception) { lock.withLock { if (going[n] === t) going.remove(n) }; throw e }
        lock.withLock { while (used.size > 14) { val x = used.removeAt(0); going.remove(x); folder.listFiles { f -> f.name.endsWith("-$x") }?.forEach { it.delete() } } }
    }
    private class Frame(val tick: Long, val key: Boolean, val at: Span)
    /** Baja el pedazo una sola vez y de ahí saca el video, cada audio y cada subtítulo. */
    private suspend fun make(n: Int) {
        val p = pieces[n]; val v = video.track; var (b, end) = bytes(n); var frames = ArrayList<Frame>(); var heard = HashMap<Int, ArrayList<Pair<Long, Span>>>(); var said = HashMap<Int, ArrayList<Cue>>(); val unit = mkv.scale / 1e9
        for (round in 0 until 12) {
            frames = ArrayList(); heard = HashMap(); said = HashMap(); var open = n == 0; var closed = false
            MkvFile.walk(b) { k ->
                if (k.track == v.number && k.key) { if (p.to != null && k.tick >= p.to.tick) { closed = true; return@walk false }; if (k.tick >= p.from.tick) open = true }
                if (!open) return@walk true
                if (k.track == v.number) for (f in k.frames) frames += Frame(k.tick, k.key, f) else if (sounds.any { it.first.number == k.track }) for (f in k.frames) heard.getOrPut(k.track) { ArrayList() } += k.tick to f
                else if (texts.any { it.number == k.track }) k.frames.firstOrNull()?.let { f -> val a = k.tick * unit; val t = mkv.tracks.first { it.number == k.track }; val s = plain((t.strip + b.copyOfRange(f.from, f.to)).decodeToString(), t.codec.endsWith("ASS") || t.codec.endsWith("SSA")); if (s.isNotEmpty()) said.getOrPut(k.track) { ArrayList() } += Cue(a, a + (k.long ?: 3000L) * unit, s) }
                true
            }
            // Algunos archivos no dicen en qué punto del bloque está el cuadro: se lee un poco más hasta dar con él
            if (closed || p.to == null || p.to.inside != null || end >= mkv.end) break
            val more = mkv.file.read(end, 1_000_000); if (more.isEmpty()) break; b += more; end += more.size
        }
        if (frames.isEmpty()) throw BridgeTrouble.network()
        // El MKV dice cuándo se ve cada cuadro; falta cuándo se decodifica: los mismos tiempos, en orden
        val clock = mkv.scale * 90000 / 1e9; val usual = if (v.frame > 0) v.frame * 90000 / 1e9 else 0.0
        fun time(t: Long): Long { val x = t * clock; if (usual <= 0) return x.roundToLong(); val y = (x / usual).roundToLong() * usual; return (if (abs(y - x) <= clock * 1.01) y else x).roundToLong() }
        val shown = frames.map { time(it.tick) }; val order = shown.sorted(); val last = if (usual > 0) usual.roundToLong().toInt() else if (order.size > 1) (order[order.size - 1] - order[order.size - 2]).toInt() else 3750
        save("v", n, video.piece(n, order[0], frames.mapIndexed { i, f -> Sample(f.at, if (i + 1 < order.size) (order[i + 1] - order[i]).toInt() else last, (shown[i] - order[i]).toInt(), f.key) }, b))
        for ((info, s) in sounds) { val h = heard[info.number] ?: emptyList<Pair<Long, Span>>(); val size = s.samples.toDouble()
            // Todos los cuadros miden lo mismo: se cuentan en vez de creerle al milisegundo redondeado
            val x = (h.firstOrNull()?.first ?: p.from.tick) * unit * s.scale; val y = (x / size).roundToLong() * size; save("a${info.number}", n, s.piece(n, maxOf(0.0, if (abs(y - x) <= s.scale * 0.0015) y else x).roundToLong(), h.map { Sample(it.second, s.samples) }, b)) }
        for (t in texts) save("s${t.number}", n, vtt(said[t.number] ?: emptyList()).toByteArray())
    }
    private suspend fun save(who: String, n: Int, b: ByteArray) = withContext(Dispatchers.IO) { File(folder, "$who-$n").writeBytes(b) }

    companion object {
        /** Así se llaman los subtítulos que pone la app, para no enseñarlos como si vinieran en el video. */
        const val MARK = "luneta-subs"
        suspend fun make(mkv: MkvFile, cache: File, start: Double, original: String?, prefer: Speech, chosen: String?, cues: List<Cue>): Bridge {
            val f = File(cache, "puente-${System.nanoTime()}"); f.mkdirs(); val b = Bridge(mkv, cues, f, CoroutineScope(SupervisorJob() + Dispatchers.Default))
            try { withContext(Dispatchers.Default) { b.prepare(start, original, prefer, chosen) } } catch (e: Exception) { b.close(); throw e }; return b
        }
        private fun vtt(l: List<Cue>): String { fun c(s: Double): String { val ms = (maxOf(0.0, s) * 1000).roundToLong(); return "%02d:%02d:%02d.%03d".format(Locale.US, ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000) }
            return "WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n\n" + l.joinToString("") { "${c(it.start)} --> ${c(it.end)}\n${it.text.replace("&", "&amp;").replace("<", "&lt;")}\n\n" } }
        private val DRAWN = Regex("\\{[^}]*\\}"); private val TAGS = Regex("<[^>]*>")
        /** El texto limpio, sin instrucciones de letra ni de lugar. */
        private fun plain(s: String, drawn: Boolean): String { var t = s; if (drawn) t = (s.split(",", limit = 9).lastOrNull() ?: s).replace("\\N", "\n").replace("\\n", "\n").replace("\\h", " "); return t.replace(DRAWN, "").replace(TAGS, "").lines().map { it.trim() }.filter { it.isNotEmpty() }.joinToString("\n") }
    }
}

/** Le entrega a la TV los pedazos que arma el puente, en la red de la casa. Solo responde a quien traiga la clave de esta vez. */
class BridgeServer(private val bridge: Bridge) {
    private val key = ByteArray(12).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }; private val door = ServerSocket(0); private val lines = ConcurrentHashMap.newKeySet<Socket>()
    /** La dirección de la lista principal. */
    fun url(host: String? = address()) = "http://${host ?: "127.0.0.1"}:${door.localPort}/$key/luneta.m3u8"
    init { Thread({ while (!door.isClosed) { val s = try { door.accept() } catch (e: Exception) { break }; lines += s; Thread({ try { s.use(::talk) } catch (_: Exception) {}; lines -= s }, "luneta-tv").start() } }, "luneta-puerta").start() }
    fun stop() { runCatching { door.close() }; lines.forEach { runCatching { it.close() } }; bridge.close() }

    private fun talk(s: Socket) {
        s.soTimeout = 120_000; s.tcpNoDelay = true; val input = BufferedInputStream(s.getInputStream()); val out = s.getOutputStream()
        while (true) {
            val head = StringBuilder(); while (!head.endsWith("\r\n\r\n")) { val c = input.read(); if (c < 0 || head.length > 32_768) return; head.append(c.toChar()) }
            val l = head.toString().split("\r\n"); val first = l[0].split(" "); if (first.size < 2) return; val path = first[1].substringBefore('?')
            var status = "404 Not Found"; var type = "text/plain"; var body = ByteArray(0); var more = ""
            if (first[0] == "OPTIONS") status = "204 No Content" else if (path.startsWith("/$key/")) try {
                runBlocking { bridge.answer(path.removePrefix("/$key/")) }?.let { (t, d) -> status = "200 OK"; type = t; body = d
                    l.firstOrNull { it.startsWith("range:", true) }?.substringAfter('=')?.split("-")?.let { r -> val from = r[0].trim().toIntOrNull(); if (from != null && from < d.size) { val to = minOf(d.size - 1, r.getOrNull(1)?.trim()?.toIntOrNull() ?: (d.size - 1)); if (to >= from) { more = "Content-Range: bytes $from-$to/${d.size}\r\n"; status = "206 Partial Content"; body = d.copyOfRange(from, to + 1) } } } }
            } catch (e: Exception) { status = "503 Service Unavailable" }
            out.write("HTTP/1.1 $status\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nAccept-Ranges: bytes\r\n${more}Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Expose-Headers: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nCache-Control: max-age=600\r\nConnection: keep-alive\r\n\r\n".toByteArray())
            if (first[0] != "HEAD") out.write(body); out.flush()
        }
    }
    companion object {
        /** La dirección de este aparato en el Wi-Fi. */
        fun address(): String? { val l = NetworkInterface.getNetworkInterfaces()?.toList().orEmpty().filter { runCatching { it.isUp && !it.isLoopback }.getOrDefault(false) }.flatMap { n -> n.inetAddresses.toList().filterIsInstance<Inet4Address>().filter { it.isSiteLocalAddress }.map { n.name to it.hostAddress } }
            return (l.firstOrNull { it.first.startsWith("wlan") } ?: l.firstOrNull { it.first.startsWith("eth") } ?: l.firstOrNull { !it.first.startsWith("tun") && !it.first.startsWith("rmnet") } ?: l.firstOrNull())?.second }
    }
}
