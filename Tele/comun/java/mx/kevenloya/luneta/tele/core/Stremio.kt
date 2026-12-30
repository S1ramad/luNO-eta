package mx.kevenloya.luneta.tele.core

import java.time.Instant
import java.util.Base64
import java.util.zip.Inflater
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.serialization.json.*
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** Trae de Stremio lo que ya viste. Se entra con su enlace por código: Luneta nunca ve la contraseña. Solo lee, no cambia nada allá. */
object Stremio {
    class Code(val code: String, val link: String)
    private fun bad() = Trouble(Trouble.What.Server, "Stremio no respondió bien. Intenta en un momento.")
    private suspend fun ask(url: String, body: JsonObject? = null): JsonObject {
        val r = try { Net.send(Request.Builder().url(url).apply { if (body != null) post(body.toString().toRequestBody(JSON_TYPE)) }.build()) } catch (e: Trouble) { throw Trouble(Trouble.What.Offline, "No hay conexión con Stremio. Revisa tu internet e intenta de nuevo.") }
        return runCatching { parse(r.text).jsonObject }.getOrNull() ?: throw bad()
    }
    suspend fun start(): Code {
        val r = ask("https://link.stremio.com/api/v2/create?type=Create").obj("result") ?: throw bad(); val u = r.text("link") ?: throw bad()
        if (runCatching { java.net.URI(u).host }.getOrNull() != "link.stremio.com") throw bad()
        return Code(r.text("code") ?: throw bad(), u)
    }
    /** null mientras no lo hayas aceptado en Stremio. */
    suspend fun claim(c: Code): String? = ask("https://link.stremio.com/api/v2/read?type=Read&code=${Addon.esc(c.code)}").obj("result")?.text("authKey")
    private suspend fun call(method: String, body: JsonObject): JsonElement {
        val o = ask("https://api.strem.io/api/$method", body)
        o.obj("error")?.let { throw if ("session" in (it.text("message") ?: "").lowercase()) Trouble(Trouble.What.SignedOut, "Stremio cerró la conexión. Vuelve a vincular tu cuenta.") else bad() }
        return o["result"] ?: throw bad()
    }
    suspend fun email(key: String): String = (call("getUser", buildJsonObject { put("type", "GetUser"); put("authKey", key) }) as? JsonObject)?.text("email") ?: ""
    /** Cierra en Stremio la sesión que abrió Luneta. */
    suspend fun close(key: String) { try { call("logout", buildJsonObject { put("type", "Logout"); put("authKey", key) }) } catch (e: Trouble) {} }
    suspend fun items(key: String): List<Item> = (call("datastoreGet", buildJsonObject { put("authKey", key); put("collection", "libraryItem"); putJsonArray("ids") {}; put("all", true) }) as? JsonArray ?: throw bad()).each(Item::of)

    /** Un título de la biblioteca de Stremio. Los tiempos vienen en milisegundos. */
    class Item(val id: String, val kind: Kind, val name: String, val poster: String?, val video: String?, val offset: Double, val duration: Double, val times: Int, val seen: Instant, val watched: String?, val hidden: Boolean) {
        /** Va a medias, o es el episodio que sigue. */
        val going get() = offset > 0 && !hidden && (duration <= 0 || offset / duration < 0.93)
        /** "tt123:2:5" → temporada 2, episodio 5 */
        val place: Pair<Int, Int>? get() = video?.split(":")?.takeIf { it.size == 3 && it[0] == id }?.let { (it[1].toIntOrNull() ?: return null) to (it[2].toIntOrNull() ?: return null) }
        companion object {
            fun of(o: JsonObject): Item? {
                val id = o.text("_id")?.takeIf { it.startsWith("tt") && it.drop(2).all(Char::isDigit) } ?: return null; val k = Kind.of(o.text("type")) ?: return null; val s = o.obj("state") ?: return null
                val off = (s.num("timeOffset") ?: 0.0) / 1000; val times = maxOf(s.num("timesWatched") ?: 0.0, s.num("flaggedWatched") ?: 0.0).toInt(); val w = s.text("watched")
                if (off <= 0 && times <= 0 && w == null) return null // guardado, pero sin ver
                val d = listOf(s.text("lastWatched"), o.text("_mtime")).firstNotNullOfOrNull { it?.let(Times::read) } ?: return null
                return Item(id, k, o.text("name") ?: "", o.text("poster")?.takeIf { it.startsWith("http") }, s.text("video_id"), off, (s.num("duration") ?: 0.0) / 1000, times, minOf(d, Instant.now()), w, o.flag("removed") && !o.flag("temp"))
            }
        }
    }

    /** Marca de "es el que sigue": se ve en Seguir viendo, pero empieza desde el principio. */
    private const val QUEUED = 60.5
    /** Lo pasa al formato de Luneta. full: la ficha, si se pudo bajar. */
    internal fun progress(i: Item, full: Title?): List<Progress> {
        val t = full?.copy(id = i.id) ?: Title(i.id, i.kind, i.name, i.poster); val long = if (i.duration > 60) i.duration else if (i.kind == Kind.Movie) 6000.0 else 2700.0
        val at = if (i.going) minOf(maxOf(i.offset, QUEUED), long * 0.92) else long
        if (i.kind == Kind.Movie) return if (!i.going && i.times <= 0 && i.offset <= 0) emptyList() else listOf(Progress(i.id, t, null, if (i.going) at else if (i.times > 0 || i.offset / long >= 0.93) long else minOf(i.offset, long), long, i.seen))
        val list = t.seasons.filter { it > 0 }.flatMap(t::inSeason); val out = ArrayList<Progress>()
        i.place?.let { (s, n) -> if (i.going || i.times > 0) { val e = list.firstOrNull { it.season == s && it.number == n } ?: Episode("${i.id}:$s:$n", "Episodio $n", s, n); out += Progress("${i.id}:$s:$n", t, e, at, long, i.seen) } }
        // Los últimos que terminó: así sabe que la serie le gusta y salen marcados
        val ids = list.map { it.id }; val seen = Seen.of(i.watched); val done = if (seen == null) emptyList() else list.filterIndexed { k, _ -> seen.has(k, ids) }
        done.takeLast(10).reversed().forEachIndexed { k, e -> if (out.none { it.videoID == e.id }) out += Progress(e.id, t, e, long, long, i.seen.minusSeconds((k + 1) * 60L)) }
        if (out.isEmpty() && i.times > 0) list.firstOrNull()?.let { out += Progress(it.id, t, it, long, long, i.seen) }
        return out
    }

    /** Todo lo visto, listo para juntarse con lo de Luneta. Baja la ficha de lo más reciente para tener portadas y episodios. */
    suspend fun library(all: List<Item>): Library = coroutineScope {
        val recent = all.sortedByDescending { it.seen }; val going = recent.filter { it.going }.take(60); val rest = recent.filter { !it.going }
        val list = going + rest.take(240); val ask = going + rest.filter { it.kind == Kind.Series }.take(60) + rest.filter { it.kind == Kind.Movie }.take(30); val gate = Semaphore(6)
        val full = ask.map { i -> async { gate.withPermit { i.id to try { Addon.standard.details(i.kind, i.id) } catch (e: Trouble) { null } } } }.awaitAll().toMap()
        val parts = list.map { progress(it, full[it.id]) }
        // Primero lo principal de cada título; los episodios de más solo si caben
        (parts.mapNotNull { it.firstOrNull() } + parts.flatMap { it.drop(1) }).take(380).fold(Library()) { l, p -> l.save(p) }
    }

    /** Stremio guarda los vistos como "tt123:2:5:12:eJw…": un episodio de referencia, su lugar en la lista y un bit por episodio, comprimido. */
    internal class Seen private constructor(private val anchor: String, private val length: Int, private val bits: ByteArray) {
        fun has(index: Int, ids: List<String>): Boolean { val a = ids.indexOf(anchor); if (a < 0) return false; val k = index - a + length - 1; return k >= 0 && k / 8 < bits.size && (bits[k / 8].toInt() shr (k % 8)) and 1 == 1 }
        companion object {
            fun of(s: String?): Seen? = runCatching {
                val p = s!!.split(":"); require(p.size >= 3); val n = p[p.size - 2].toInt(); require(n > 0)
                val z = Inflater().apply { setInput(Base64.getDecoder().decode(p.last())) }; val b = ByteArray(200_000); val k = z.inflate(b); z.end(); require(k > 0)
                Seen(p.dropLast(2).joinToString(":"), n, b.copyOf(k))
            }.getOrNull()
        }
    }
}
