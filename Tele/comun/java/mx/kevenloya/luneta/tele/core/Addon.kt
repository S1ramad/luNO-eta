package mx.kevenloya.luneta.tele.core

import java.net.URLEncoder
import kotlin.math.roundToInt
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

val JSON_TYPE = "application/json".toMediaType()

/** base puede traer la clave privada: nunca se imprime ni se registra. */
class Addon private constructor(val base: String) {
    override fun equals(other: Any?) = other is Addon && other.base == base
    override fun hashCode() = base.hashCode()
    override fun toString() = "Addon"

    private suspend fun get(path: String): JsonObject = read(Net.send(Request.Builder().url(base + path).build()))
    private fun read(r: Net.Reply): JsonObject {
        if (r.code != 200) throw Trouble(Trouble.What.Server, if (r.code == 404) "El addon no encontró esto (404)." else "El addon respondió con un error (${r.code}). Intenta de nuevo.")
        return runCatching { parse(r.text).jsonObject }.getOrNull() ?: throw Trouble(Trouble.What.Data, "El addon mandó datos que la app no entiende.")
    }

    suspend fun manifest() = Manifest.of(get("/manifest.json"))
    suspend fun titles(c: Catalog, skip: Int = 0): List<Title> = get("/catalog/${esc(c.type)}/${esc(c.id)}${if (skip > 0) "/skip=$skip" else ""}.json").list("metas").each(Title::of).distinctBy { it.id }
    suspend fun details(k: Kind, id: String): Title = get("/meta/${k.key}/${esc(id)}.json").obj("meta")?.let(Title::of) ?: throw Trouble(Trouble.What.Server, "El addon no encontró esto (404).")
    /** videoID es el id de la película o del episodio (tt123:1:2). */
    /** luneta=1: solo archivos de ese título, no de otro que se llame igual. file: el que se estaba viendo. more: la búsqueda larga. Otros addons no hacen caso de esto. */
    suspend fun versions(k: Kind, videoID: String, file: String? = null, more: Boolean = false): List<Version> = get("/stream/${k.key}/${esc(videoID)}.json?luneta=1${if (more) "&mas=1" else ""}${if (file != null) "&mismo=${java.net.URLEncoder.encode(file, "UTF-8")}" else ""}").list("streams").each(Version::of)
    suspend fun search(q: String): List<Title> = if (q.isBlank()) emptyList() else hits("/search/${esc(q.trim())}")
    /** Lo más conocido de todos los tiempos, para escoger gustos. */
    suspend fun wellKnown() = hits("/popular")
    /** Por título, por quien actúa o por quien dirige. */
    suspend fun find(q: String): Found = if (q.isBlank()) Found() else standard.get("/luneta/buscar/${esc(q.trim())}.json").let { Found(it.list("results").each(::hit), it.list("people").each(::person)) }
    private fun person(o: JsonObject) = Person(o.int("id"), o.text("name")!!, o.text("role"), o.text("photo"))
    private suspend fun hits(path: String) = get(path).list("results").each(::hit)
    private fun hit(o: JsonObject) =
        Title("tmdb:${o.int("id")!!}", if (o.text("t") == "movie") Kind.Movie else Kind.Series, o.text("name")!!, sized(o.text("poster"), "w500"), year = o.text("year"))
    suspend fun people(k: Kind, videoID: String): Crew = get("/luneta/reparto/${k.key}/${esc(videoID)}.json").let { Crew(it.list("cast").each(::person), it.list("directors").each(::person)) }
    suspend fun artist(key: Int): Artist = get("/luneta/persona/$key/aparte.json").let { Artist(it.text("name") ?: "", it.text("photo"), it.text("bio"), it.text("born"), it.text("died"), it.text("place"), it.list("movies").each(Title::of), it.list("series").each(Title::of), it.list("directed").each(Title::of), it.flag("leads")) }

    /** Dónde van el resumen, la entrada y los créditos, en segundos. to null: hasta el final. */
    suspend fun skips(k: Kind, videoID: String): List<Skip> = get("/luneta/saltos/${k.key}/${esc(videoID)}.json").list("skips").each { Skip(it.text("kind")!!, it.num("from")!!, it.num("to")) }

    /** Las señales van en cada consulta: el addon no guarda quién ve qué. */
    suspend fun forYou(signals: List<Signal>, known: List<String>, platform: String? = null): ForYou {
        val body = buildJsonObject {
            putJsonArray("s") { signals.take(30).forEach { s -> addJsonArray { add(s.id); add(s.kind.key); add((s.weight * 100).roundToInt() / 100.0) } } }
            putJsonArray("x") { known.takeLast(1500).forEach { add(it) } }; platform?.let { put("p", it) }
        }
        val o = read(Net.send(Request.Builder().url("$base/luneta/parati").post(body.toString().toRequestBody(JSON_TYPE)).build()))
        return ForYou(o.list("movies").each(Title::of), o.list("series").each(Title::of), o.list("because").each { b -> b.text("id")!! to b.list("metas").each(Title::of) }, o.words("taste"))
    }

    companion object {
        /** El que trae la app de fábrica: catálogos y fichas, sin claves. */
        val standard = Addon("https://tu-addon.example.com")
        fun of(link: String): Addon? {
            var s = link.trim(); if (s.startsWith("stremio://", true)) s = "https://" + s.substring(10); if (!s.startsWith("http", true)) s = "https://$s"
            for (t in listOf("/manifest.json", "/configure", "/")) s = s.removeSuffix(t)
            val u = runCatching { java.net.URI(s) }.getOrNull() ?: return null
            return if (u.host?.let { "." in it || it == "localhost" } == true && u.query == null) Addon(s) else null
        }
        fun esc(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20").replace("*", "%2A").replace("%7E", "~").replace("%3A", ":")
    }
}
