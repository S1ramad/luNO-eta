package mx.kevenloya.luneta.tele.core

import java.nio.ByteBuffer
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import kotlinx.serialization.json.jsonObject
import okhttp3.Request

data class Cue(val start: Double, val end: Double, val text: String)

/** Un subtítulo encontrado en OpenSubtitles. */
data class SubHit(val id: String, val url: String, val lang: String, val file: String, val release: String = "", val group: String = "", val format: String = "") {
    private val text get() = plain("$file $release")
    val isSpanish get() = lang in listOf("spa", "spl", "es")
    val isLatino get() = isSpanish && (lang == "spl" || Regex("latin|latam|es-419|es-mx|(^|[ ._\\-\\[(])lat([ ._\\-\\])]|$)").containsMatchIn(text))
    val label get() = if (isLatino) "Español latino" else if (isSpanish) "Español" else "Inglés"
    /** Mismo grupo y mismo origen suelen estar en sincronía. */
    fun score(filename: String): Int {
        val f = words(filename); val mine = words("$file $release"); var s = 0
        if (group.isNotEmpty() && group.lowercase() in f) s += 60
        val a = source(filename); val b = source("$format $file $release"); if (a != null && b != null) s += if (a == b) 35 else -10
        s += minOf(30, f.intersect(mine).size * 3)
        if (isLatino) s += 45 else if (Regex("castellano|espana|spain|es-es|european").containsMatchIn(text)) s -= 15
        if (Regex("forced|forzad").containsMatchIn(text)) s -= 200 // solo traducen letreros
        return s
    }
    companion object {
        fun words(s: String) = s.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }.toSet()
        fun source(s: String): String? { val w = words(s); fun any(vararg x: String) = x.any { it in w }
            return if (any("web", "webrip", "webdl", "hmax", "amzn", "nf", "dsnp")) "web" else if (any("bluray", "bdrip", "brrip", "remux", "bdremux", "uhd") || "blu-ray" in s.lowercase()) "bluray" else if (any("dvd", "dvdrip")) "dvd" else if (any("hdtv", "dsr")) "tv" else null }
    }
}

object OpenSubs {
    suspend fun find(k: Kind, videoID: String, filename: String): List<SubHit> {
        if (!videoID.startsWith("tt")) return emptyList()
        val r = Net.send(Request.Builder().url("https://opensubtitles-v3.strem.io/subtitles/${k.key}/${Addon.esc(videoID)}.json").build())
        if (r.code != 200) throw Trouble(Trouble.What.Server, "No se pudieron cargar")
        return rank(parse(r.text).jsonObject.list("subtitles").each { SubHit(it.text("id") ?: uuid(), it.text("url")!!, it.text("lang") ?: "", it.text("subtitleFileName") ?: "", it.text("movieReleaseName") ?: "", it.text("releaseGroup") ?: "", it.text("releaseFormat") ?: "") }, filename)
    }
    fun rank(all: List<SubHit>, filename: String): List<SubHit> {
        fun top(l: List<SubHit>, n: Int) = l.map { it to it.score(filename) }.sortedByDescending { it.second }.map { it.first }.distinctBy { it.url }.take(n)
        return top(all.filter { it.isSpanish }, 8) + top(all.filter { it.lang == "eng" || it.lang == "en" }, 3)
    }
    suspend fun cues(h: SubHit): List<Cue> {
        val r = Net.send(Request.Builder().url(h.url).build())
        return (if (r.code == 200) parseSrt(text(r.bytes)) else emptyList()).ifEmpty { throw Trouble(Trouble.What.Data, "No se pudieron cargar") }
    }
    /** Los que traen muy pocas líneas solo traducen letreros. */
    suspend fun firstComplete(hits: List<SubHit>, k: Kind): Pair<SubHit, List<Cue>>? {
        for (h in hits.take(5)) { val c = try { cues(h) } catch (e: Trouble) { continue }; if (c.size >= if (k == Kind.Movie) 200 else 90) return h to c }
        return null
    }
    fun text(d: ByteArray): String = runCatching { Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(d)).toString() }.getOrElse { String(d, Charset.forName("windows-1252")) }

    private val TAGS = Regex("<[^>]+>|\\{\\\\[^}]*\\}"); private val ADS = Regex("opensubtitles|osdb\\.link|subdivx|www\\.[a-z0-9\\-]+\\.(com|org|net)", RegexOption.IGNORE_CASE)
    /** Entiende SRT y VTT, y limpia etiquetas de formato. */
    fun parseSrt(s: String): List<Cue> {
        val lines = s.replace("\uFEFF", "").replace("\r\n", "\n").replace("\r", "\n").split("\n"); val out = ArrayList<Cue>(); var i = 0
        while (i < lines.size) {
            val p = lines[i++].split("-->"); if (p.size != 2) continue
            val a = time(p[0]) ?: continue; val b = time(p[1]) ?: continue; if (b <= a) continue
            val body = ArrayList<String>()
            while (i < lines.size && lines[i].isNotBlank()) { if ("-->" in lines[i]) { if (body.lastOrNull()?.toIntOrNull() != null) body.removeAt(body.size - 1); break }; body += lines[i++].trim() }
            val t = body.joinToString("\n").replace(TAGS, "").replace("&amp;", "&").replace("&nbsp;", " ").trim()
            if (t.isNotEmpty() && !ADS.containsMatchIn(t)) out += Cue(a, b, t)
        }
        return out.sortedBy { it.start }
    }
    private fun time(s: String): Double? { val p = s.trim().split(" ").first().replace(",", ".").split(":").map { it.toDoubleOrNull() }; return if (p.size !in 2..3 || null in p) null else p.fold(0.0) { a, b -> a * 60 + b!! } }
    /** Lo que se lee en ese segundo (puede haber dos a la vez). */
    fun line(t: Double, cues: List<Cue>): String? {
        var lo = 0; var hi = cues.size; while (lo < hi) { val m = (lo + hi) / 2; if (cues[m].start <= t) lo = m + 1 else hi = m }
        return cues.subList(maxOf(0, lo - 4), lo).filter { it.end > t }.joinToString("\n") { it.text }.ifEmpty { null }
    }
}
