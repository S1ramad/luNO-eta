package mx.kevenloya.luneta.tele.core

import java.time.Duration
import java.time.Instant
import kotlin.math.abs
import kotlinx.serialization.json.*

data class Progress(val videoID: String, val title: Title, val episode: Episode?, val position: Double, val duration: Double, val updated: Instant = Times.now(), val deleted: Boolean = false, val file: String? = null) {
    val fraction get() = if (duration > 0) (position / duration).coerceIn(0.0, 1.0) else 0.0
    val isFinished get() = fraction >= 0.93
    val caption get() = leftText(position, duration).let { t -> episode?.let { "${it.code}, quedan $t" } ?: "Quedan $t" }
    /** En un envío de varios renglones todos deben traer las mismas columnas. */
    fun json(profile: String) = buildJsonObject {
        put("profile_id", profile); put("video_id", videoID); put("title", file?.let { JsonObject(title.json() + ("file" to JsonPrimitive(it))) } ?: title.json()); put("episode", episode?.json() ?: JsonNull)
        put("position", position); put("duration", duration); put("updated_at", Times.write(updated)); put("deleted", deleted)
    }
    companion object {
        fun of(o: JsonObject): Progress? = Progress(o.text("video_id") ?: return null, o.obj("title")?.let(Title::of) ?: return null, o.obj("episode")?.let(Episode::of), o.num("position") ?: 0.0, o.num("duration") ?: 0.0, o.text("updated_at")?.let(Times::read) ?: return null, o.flag("deleted"), o.obj("title")?.text("file"))
    }
}
data class Like(val title: Title, val added: Instant, val updated: Instant, val deleted: Boolean = false) {
    fun json(profile: String) = buildJsonObject { put("profile_id", profile); put("title_id", title.id); put("title", title.json()); put("added_at", Times.write(added)); put("updated_at", Times.write(updated)); put("deleted", deleted) }
    companion object { fun of(o: JsonObject): Like? = Like(o.obj("title")?.let(Title::of) ?: return null, o.text("added_at")?.let(Times::read) ?: return null, o.text("updated_at")?.let(Times::read) ?: return null, o.flag("deleted")) }
}
/** Una vez que alguien vio algo: para su historial. */
data class Watch(val id: String, val videoID: String, val title: Title, val episode: Episode?, val started: Instant, val seconds: Int, val device: String) {
    fun json(profile: String) = buildJsonObject {
        put("id", id); put("profile_id", profile); put("video_id", videoID); put("title", title.json()); put("episode", episode?.json() ?: JsonNull)
        put("started_at", Times.write(started)); put("seconds", seconds.coerceIn(0, 172_800)); put("device", device.take(60))
    }
    companion object { fun of(o: JsonObject): Watch? = Watch(o.text("id") ?: return null, o.text("video_id") ?: return null, o.obj("title")?.let(Title::of) ?: return null, o.obj("episode")?.let(Episode::of), o.text("started_at")?.let(Times::read) ?: return null, o.int("seconds") ?: 0, o.text("device") ?: "") }
}
/** Peso positivo: más de esto. Negativo: lo dejó a medias. */
data class Signal(val id: String, val kind: Kind, val weight: Double)
data class Changes(val likes: List<Like> = emptyList(), val progress: List<Progress> = emptyList(), val cursor: Instant? = null) { val isEmpty get() = likes.isEmpty() && progress.isEmpty() }

/** Mi lista y lo que se quedó a medias. No cambia: cada cambio regresa una biblioteca nueva. */
data class Library(
    private val likes: Map<String, Like> = emptyMap(), private val watched: Map<String, Progress> = emptyMap(),
    private val newLikes: Set<String> = emptySet(), private val newProgress: Set<String> = emptySet(),
    val watches: Map<String, Watch> = emptyMap(), val cursor: Instant? = null,
) {
    val liked: List<Title> by lazy { likes.values.filter { !it.deleted }.sortedWith(compareByDescending<Like> { it.added }.thenByDescending { it.title.id }).map { it.title } }
    fun isLiked(id: String) = likes[id]?.deleted == false
    fun toggleLike(t: Title): Library {
        val on = !isLiked(t.id); val now = Times.now()
        return copy(likes = likes + (t.id to Like(t.summary, if (on) now else likes[t.id]?.added ?: now, now, !on)), newLikes = newLikes + t.id)
    }

    val progress: List<Progress> by lazy { watched.values.filter { !it.deleted }.sortedWith(compareByDescending<Progress> { it.updated }.thenByDescending { it.videoID }) }
    fun progressFor(videoID: String) = watched[videoID]?.takeIf { !it.deleted }
    fun save(p: Progress): Library = if (p.duration <= 0 || !p.duration.isFinite() || !p.position.isFinite()) this
        else copy(watched = watched + (p.videoID to p.copy(title = p.title.summary, position = maxOf(0.0, p.position), deleted = false)), newProgress = newProgress + p.videoID).trim()
    /** Lo último de cada título, sin terminar y con más de un minuto visto. */
    val continueWatching: List<Progress> by lazy { progress.distinctBy { it.title.id }.filter { !it.isFinished && it.position > 60 } }
    fun forget(titleID: String): Library {
        val gone = watched.values.filter { it.title.id == titleID && !it.deleted }; val now = Times.now()
        return copy(watched = watched + gone.associate { it.videoID to it.copy(deleted = true, updated = now) }, newProgress = newProgress + gone.map { it.videoID })
    }
    private fun trim(): Library { if (watched.size <= 450) return this; val old = watched.values.sortedByDescending { it.updated }.drop(400).filter { it.videoID !in newProgress }.map { it.videoID }; return copy(watched = watched - old.toSet()) }

    /** Lo que más pesa va primero; lo de hace meses pesa menos. */
    fun signals(tastes: List<Title>, now: Instant = Instant.now()): List<Signal> {
        fun age(d: Instant) = Duration.between(d, now).toMillis() / 86_400_000.0
        fun fresh(d: Instant) = 0.4 + 0.6 * half(age(d), 60.0)
        val out = LinkedHashMap<String, Signal>()
        fun add(t: Title, w: Double) { if (t.id.startsWith("tt") || t.id.startsWith("tmdb:")) out[t.id] = (out[t.id] ?: Signal(t.id, t.kind, 0.0)).let { it.copy(weight = it.weight + w) } }
        for (l in likes.values) if (!l.deleted) add(l.title, 3 * fresh(l.updated))
        for (seen in progress.groupBy { it.title.id }.values) {
            val last = seen.maxBy { it.updated }; val done = seen.count { it.isFinished }.toDouble()
            var w = if (last.title.kind == Kind.Series) (if (done > 0) minOf(4.0, 1.2 + 0.4 * done) else if (last.fraction > 0.5) 0.8 else 0.0) else (if (done > 0) 2.5 else if (last.fraction > 0.3) 1.2 else 0.0)
            if (done == 0.0 && last.fraction < 0.12 && last.position > 60 && age(last.updated) > 10 && !isLiked(last.title.id)) w = -1.0
            if (w != 0.0) add(last.title, if (w > 0) w * fresh(last.updated) else w)
        }
        val picked = if (out.size >= 8) 1.2 else 3.0
        for (t in tastes) add(t, picked)
        return out.values.filter { abs(it.weight) > 0.05 }.sortedWith(compareByDescending<Signal> { it.weight }.thenByDescending { it.id })
    }
    /** Lo que no hace falta recomendar porque ya lo conoce. */
    fun known(tastes: List<Title>): List<String> = (likes.values.filter { !it.deleted }.map { it.title.id } + progress.filter { it.position > 60 }.map { it.title.id } + tastes.map { it.id }).toSortedSet().toList()

    fun log(w: Watch): Library { val n = watches + (w.id to w.copy(title = w.title.summary)); return copy(watches = if (n.size > 300) n - n.values.minBy { it.started }.id else n) }
    fun confirm(sent: List<Watch>) = copy(watches = watches - sent.filter { watches[it.id]?.seconds == it.seconds }.map { it.id }.toSet())

    /** Vuelve a poner lo que se acababa de quitar, en su mismo lugar. */
    fun restoreLike(t: Title): Library = likes[t.id]?.let { copy(likes = likes + (t.id to it.copy(updated = Times.now(), deleted = false)), newLikes = newLikes + t.id) } ?: this
    /** Junta otra biblioteca con esta; en cada título gana lo más reciente. */
    fun adopt(o: Library): Library {
        val l = o.likes.filter { (k, v) -> !v.deleted && wins(v.updated, likes[k]?.updated) }; val p = o.watched.filter { (k, v) -> !v.deleted && wins(v.updated, watched[k]?.updated) }
        return copy(likes = likes + l, newLikes = newLikes + l.keys, watched = watched + p, newProgress = newProgress + p.keys).trim()
    }

    val isEmpty get() = liked.isEmpty() && progress.isEmpty()
    val hasPending get() = newLikes.isNotEmpty() || newProgress.isNotEmpty() || watches.isNotEmpty()
    val pending get() = Changes(newLikes.sorted().mapNotNull { likes[it] }, newProgress.sorted().mapNotNull { watched[it] })
    /** En cada título gana el cambio más reciente. */
    fun merge(c: Changes): Library {
        val l = c.likes.filter { wins(it.updated, likes[it.title.id]?.updated) }.associateBy { it.title.id }; val p = c.progress.filter { wins(it.updated, watched[it.videoID]?.updated) }.associateBy { it.videoID }
        return copy(likes = likes + l, newLikes = newLikes - l.keys, watched = watched + p, newProgress = newProgress - p.keys, cursor = listOfNotNull(c.cursor, cursor).maxOrNull()).trim()
    }
    private fun wins(a: Instant, b: Instant?) = b == null || a > b
    /** Ya se subió. Si cambió mientras viajaba, se queda pendiente. */
    fun confirm(c: Changes) = copy(newLikes = newLikes - c.likes.filter { likes[it.title.id]?.updated == it.updated }.map { it.title.id }.toSet(), newProgress = newProgress - c.progress.filter { watched[it.videoID]?.updated == it.updated }.map { it.videoID }.toSet())

    fun json(): String = buildJsonObject {
        putJsonArray("likes") { likes.values.forEach { add(it.json("")) } }; putJsonArray("watched") { watched.values.forEach { add(it.json("")) } }
        putJsonArray("newLikes") { newLikes.forEach { add(it) } }; putJsonArray("newProgress") { newProgress.forEach { add(it) } }
        putJsonArray("watches") { watches.values.forEach { add(it.json("")) } }; cursor?.let { put("cursor", Times.write(it)) }
    }.toString()
    companion object {
        fun of(s: String): Library = runCatching { parse(s).jsonObject }.getOrNull()?.let { o ->
            Library(o.list("likes").each(Like::of).associateBy { it.title.id }, o.list("watched").each(Progress::of).associateBy { it.videoID }, o.words("newLikes").toSet(), o.words("newProgress").toSet(), o.list("watches").each(Watch::of).associateBy { it.id }, o.text("cursor")?.let(Times::read))
        } ?: Library()
    }
}
