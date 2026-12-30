package mx.kevenloya.luneta.tele.core

import java.time.Instant
import java.time.OffsetDateTime
import java.util.UUID
import kotlin.math.roundToInt
import kotlinx.serialization.json.*

// Lo mismo que LunetaCore en Swift: los nombres de los campos son los del addon y los de la base de datos.

val Lenient = Json { ignoreUnknownKeys = true; isLenient = true }

fun JsonObject.text(k: String): String? = (this[k] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content?.takeIf { it.isNotEmpty() }
fun JsonObject.int(k: String): Int? = (this[k] as? JsonPrimitive)?.doubleOrNull?.toInt()
fun JsonObject.num(k: String): Double? = (this[k] as? JsonPrimitive)?.doubleOrNull
fun JsonObject.flag(k: String): Boolean = (this[k] as? JsonPrimitive)?.booleanOrNull ?: false
fun JsonObject.obj(k: String): JsonObject? = this[k] as? JsonObject
fun JsonObject.list(k: String): JsonArray = this[k] as? JsonArray ?: JsonArray(emptyList())
fun JsonObject.words(k: String): List<String> = list(k).mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p !is JsonNull }?.content }
/** Ignora los elementos dañados en vez de fallar completa. */
fun <T> JsonArray.each(f: (JsonObject) -> T?): List<T> = mapNotNull { e -> (e as? JsonObject)?.let { runCatching { f(it) }.getOrNull() } }
fun parse(s: String): JsonElement = Lenient.parseToJsonElement(s)
private fun JsonObjectBuilder.some(k: String, v: String?) { if (v != null) put(k, v) }

enum class Kind(val key: String) { Movie("movie"), Series("series"); companion object { fun of(s: String?) = entries.firstOrNull { it.key == s } } }

data class Episode(val id: String, val name: String, val season: Int, val number: Int, val overview: String? = null, val thumbnail: String? = null, val released: String? = null) {
    val code get() = "T$season E$number"
    /** ¿Ya se estrenó? Sin fecha se asume que sí. */
    fun isOut(now: Instant = Instant.now()): Boolean = released?.let(Times::read)?.let { it <= now } ?: true
    fun json() = buildJsonObject { put("id", id); put("title", name); put("season", season); put("episode", number); some("overview", overview); some("thumbnail", thumbnail); some("released", released) }
    companion object {
        fun of(o: JsonObject): Episode? {
            val n = o.int("episode") ?: 0
            return Episode(o.text("id") ?: return null, o.text("title") ?: o.text("name") ?: "Episodio $n", o.int("season") ?: 0, n, o.text("overview"), o.text("thumbnail"), o.text("released"))
        }
    }
}

data class Title(
    val id: String, val kind: Kind, val name: String, val poster: String? = null, val background: String? = null, val logo: String? = null, val overview: String? = null,
    val year: String? = null, val rating: String? = null, val runtime: String? = null, val genres: List<String> = emptyList(), val cast: List<String> = emptyList(),
    val episodes: List<Episode> = emptyList(), val platforms: List<String> = emptyList(), val original: String? = null,
) {
    /** Ligero, para guardar: sin episodios. */
    val summary get() = if (episodes.isEmpty()) this else copy(episodes = emptyList())
    /** Los especiales (temporada 0) van al final. */
    val seasons: List<Int> get() = episodes.map { it.season }.toSortedSet().let { all -> all.filter { it > 0 } + all.filter { it <= 0 } }
    fun inSeason(n: Int) = episodes.filter { it.season == n }.sortedBy { it.number }
    fun after(e: Episode): Episode? { val l = seasons.filter { it > 0 }.flatMap(::inSeason); val i = l.indexOfFirst { it.id == e.id }; return if (i < 0) null else l.getOrNull(i + 1) }
    /** "Drama · 2026 · 110 min" */
    val facts get() = listOfNotNull(genres.firstOrNull(), year, runtime).joinToString("  ·  ")

    fun json(): JsonObject = buildJsonObject {
        put("id", id); put("type", kind.key); put("name", name); some("poster", poster); some("background", background); some("logo", logo); some("description", overview)
        some("releaseInfo", year); some("imdbRating", rating); some("runtime", runtime); some("original", original)
        putJsonArray("genres") { genres.forEach { add(it) } }; putJsonArray("cast") { cast.forEach { add(it) } }
        putJsonArray("videos") { episodes.forEach { add(it.json()) } }; putJsonArray("platforms") { platforms.forEach { add(it) } }
    }
    companion object {
        fun of(o: JsonObject): Title? = Title(
            o.text("id") ?: return null, Kind.of(o.text("type")) ?: return null, o.text("name") ?: "Sin título", o.text("poster"), o.text("background"), o.text("logo"), o.text("description"),
            o.text("releaseInfo"), o.text("imdbRating"), o.text("runtime"), o.words("genres"), o.words("cast"), o.list("videos").each(Episode::of), o.words("platforms"), o.text("original"))
    }
}

/** Una opción para ver ("4K Latino", "1080p Inglés"...). */
data class Version(val name: String, val url: String, val filename: String? = null, val size: Long = 0, val doubt: Boolean = false) {
    /** Con qué se reconoce el archivo la próxima vez. Nunca el link, que trae tu acceso. */
    val key get() = (filename ?: name).take(300)
    val sizeText: String? get() = if (size <= 0) null else if (size >= 1_000_000_000) "%.1f GB".format(java.util.Locale.US, size / 1e9) else "%.0f MB".format(java.util.Locale.US, size / 1e6)
    val latino get() = name.contains("latino", ignoreCase = true)
    companion object {
        fun of(o: JsonObject): Version? {
            val u = o.text("url")?.takeIf { it.startsWith("http://", true) || it.startsWith("https://", true) } ?: return null
            val h = o.obj("behaviorHints")
            return Version((o.text("name") ?: o.text("title") ?: "Ver").replace("\n", " "), u, h?.text("filename"), h?.num("videoSize")?.toLong() ?: 0, o.flag("dudoso"))
        }
        /** Lo que ya había más lo que salió al buscar otra vez, latino primero. */
        fun merge(old: List<Version>, fresh: List<Version>): List<Version> {
            fun id(v: Version) = "${v.name}|${v.filename ?: v.url}|${v.size}"
            val have = fresh.map(::id).toSet()
            return (fresh + old.filter { id(it) !in have }).sortedBy { v -> listOf("latino", "varios", "castellano", "ingl").indexOfFirst { v.name.contains(it, true) }.let { if (it < 0) 4 else it } }
        }
    }
}

data class Catalog(val id: String, val type: String = "Todo", val name: String = "")
/** Una plataforma con sus listas ("Nuevo", "Popular"). */
data class Shelf(val name: String, val lists: List<Pair<String, Catalog>>) {
    /** "mix.nfx.recent" → "nfx" */
    val code: String? get() = lists.firstOrNull()?.second?.id?.split(".")?.takeIf { it.size == 3 && it[0] == "mix" }?.get(1)
    val isNewest get() = name == NEWEST
    companion object { const val NEWEST = "Lo Más Nuevo" }
}
private val ORDER = listOf(Shelf.NEWEST, "Netflix", "Disney+", "HBO Max", "Prime Video", "Paramount+", "ViX", "Crunchyroll", "Apple TV+")

data class Manifest(val name: String, val catalogs: List<Catalog>, val hasStreams: Boolean) {
    val shelves: List<Shelf> = catalogs.mapNotNull { c -> c.name.split(" · ").takeIf { it.size == 2 }?.let { it[0] to (it[1] to c) } }
        .groupBy({ it.first }, { it.second }).map { Shelf(it.key, it.value) }.withIndex().sortedBy { (i, s) -> ORDER.indexOf(s.name).let { n -> if (n < 0) 100 + i else n } }.map { it.value }
    companion object {
        fun of(o: JsonObject) = Manifest(o.text("name") ?: "Addon", o.list("catalogs").each { c -> Catalog(c.text("id")!!, c.text("type")!!, c.text("name")!!) },
            o.list("resources").any { r -> ((r as? JsonPrimitive)?.content ?: (r as? JsonObject)?.text("name")) == "stream" })
    }
}

data class Person(val key: Int?, val name: String, val role: String? = null, val photo: String? = null)
data class Artist(val name: String, val photo: String?, val bio: String?, val born: String?, val died: String?, val place: String?, val movies: List<Title>, val series: List<Title>, val directed: List<Title> = emptyList(), val leads: Boolean = false) {
    /** Las filas de su página. A quien se dedica a dirigir le va primero lo que dirigió. */
    val works get(): List<Pair<String, List<Title>>> { val led = "Dirigió" to directed; val l = listOf("Películas" to movies, "Series" to series); return (if (leads) listOf(led) + l else l + led).filter { it.second.isNotEmpty() } }
}
/** Quién actúa y quién dirige. En una serie, directors trae a quien la creó y a quienes más episodios dirigieron. */
data class Crew(val cast: List<Person> = emptyList(), val directors: List<Person> = emptyList())
/** Lo que sale al buscar por título, por quien actúa o por quien dirige. */
data class Found(val titles: List<Title> = emptyList(), val people: List<Person> = emptyList()) { val isEmpty get() = titles.isEmpty() && people.isEmpty() }

data class ForYou(val movies: List<Title> = emptyList(), val series: List<Title> = emptyList(), val because: List<Pair<String, List<Title>>> = emptyList(), val taste: List<String> = emptyList()) {
    val isEmpty get() = movies.isEmpty() && series.isEmpty()
    /** Una y una. */
    val mixed: List<Title> by lazy { (0 until maxOf(movies.size, series.size)).flatMap { listOfNotNull(movies.getOrNull(it), series.getOrNull(it)) } }
}

// Cuenta

data class Face(val skin: Int = 1, val hair: Int = 2, val tone: Int = 1, val eyes: Int = 0, val mouth: Int = 1, val wear: List<String> = emptyList(), val room: String? = null) {
    fun json() = buildJsonObject { put("skin", skin); put("hair", hair); put("tone", tone); put("eyes", eyes); put("mouth", mouth); putJsonArray("wear") { wear.forEach { add(it) } }; some("room", room) }
    companion object { fun of(o: JsonObject) = Face(o.int("skin") ?: 1, o.int("hair") ?: 2, o.int("tone") ?: 1, o.int("eyes") ?: 0, o.int("mouth") ?: 1, o.words("wear"), o.text("room")) }
}

data class Profile(val id: String, val name: String, val color: Int, val tastes: List<Title> = emptyList(), val avatar: Face? = null, val photo: String? = null) {
    fun json() = buildJsonObject { put("id", id); put("name", name); put("color", color); putJsonArray("tastes") { tastes.forEach { add(it.json()) } }; put("avatar", avatar?.json() ?: JsonNull); put("photo", photo) }
    companion object { const val LIMIT = 6; fun of(o: JsonObject): Profile? = Profile(o.text("id") ?: return null, o.text("name") ?: "", o.int("color") ?: 0, o.list("tastes").each(Title::of), o.obj("avatar")?.let(Face::of), o.text("photo")?.takeIf { it.startsWith("data:image/jpeg;base64,") }) }
}

/** Un aparato donde se ha usado la cuenta. */
data class Device(val id: String, val kind: String, val system: String, val app: String, val seen: Instant?, val profile: String? = null, val blocked: Boolean = false) {
    companion object { fun of(o: JsonObject) = Device(o.text("id")!!, o.text("kind") ?: "", o.text("system") ?: "", o.text("app") ?: "", o.text("last_seen")?.let(Times::read), o.text("profile"), o.flag("blocked")) }
}
/** Un renglón del Hub. */
data class Access(val email: String, val note: String?, val invited: Boolean, val user: String?, val admin: Boolean, val seen: Instant?, val devices: List<Device>) {
    companion object { fun of(o: JsonObject) = Access(o.text("email")!!, o.text("note"), o.flag("invited"), o.text("user_id"), o.flag("admin"), o.text("last_seen")?.let(Times::read), o.list("devices").each(Device::of)) }
}
/** Uso general: sin nombres ni correos. */
data class Usage(val accounts: Int, val hours: Double?, val top: List<Pair<Title, Int>>, val byHour: List<Int>?) {
    companion object { fun of(o: JsonObject) = Usage(o.int("accounts") ?: 0, o.num("hours_watched"), o.list("top").each { t -> Title.of(t.obj("title")!!)!! to (t.int("accounts") ?: 0) }, (o["by_hour"] as? JsonArray)?.map { (it as? JsonPrimitive)?.intOrNull ?: 0 }) }
}

object Times {
    /** El servidor manda de cero a seis decimales. */
    fun read(s: String): Instant? = runCatching { OffsetDateTime.parse(if (' ' in s) s.replaceFirst(' ', 'T') else s).toInstant() }.getOrNull()
    fun write(t: Instant): String = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC).format(t)
    /** Milisegundos cerrados: es lo que viaja al servidor. */
    fun now(): Instant = Instant.ofEpochMilli(System.currentTimeMillis())
}

fun clock(seconds: Double): String { val s = maxOf(0, seconds.takeIf { it.isFinite() }?.toInt() ?: 0); val h = s / 3600; val m = s / 60 % 60; return if (h > 0) "%d:%02d:%02d".format(h, m, s % 60) else "%d:%02d".format(m, s % 60) }
fun leftText(position: Double, duration: Double): String { val l = maxOf(1, ((duration - position) / 60).roundToInt()); return if (l >= 60) "${l / 60} h ${l % 60} min" else "$l min" }
fun uuid(): String = UUID.randomUUID().toString()

private val TMDB = Regex("/t/p/[^/]+/")
/** TMDB entrega fondos gigantes en "original"; se pide el tamaño justo. */
fun sized(url: String?, size: String): String? = url?.let { if ("image.tmdb.org/t/p/" in it) it.replace(TMDB, "/t/p/$size/") else it }

/** Un pedazo que se puede saltar: recap, intro o credits. Los tiempos los pone la gente (IntroDB). */
data class Skip(val kind: String, val from: Double, val to: Double?) {
    /** Lo que se ofrece mientras dura. to null: pasar al siguiente episodio. */
    data class Offer(val text: String, val to: Double?, val part: Skip)
    companion object {
        fun offer(l: List<Skip>, at: Double, duration: Double, next: Boolean, used: Skip?): Offer? {
            if (duration <= 0) return null; val s = l.firstOrNull { at >= it.from && at < minOf(it.to ?: duration, duration) - 2 } ?: return null; if (s == used) return null; val end = s.to
            return if (s.kind == "credits") when { s.from <= duration / 2 -> null; next -> Offer("Siguiente episodio", null, s); end != null && duration - end > 20 -> Offer("Saltar créditos", end, s); else -> null }
            else if (end != null && end < duration * 0.6) Offer(if (s.kind == "recap") "Saltar resumen" else "Saltar intro", end, s) else null
        }
    }
}
