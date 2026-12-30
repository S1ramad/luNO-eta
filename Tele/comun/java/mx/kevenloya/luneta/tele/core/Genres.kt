package mx.kevenloya.luneta.tele.core

import kotlin.math.pow

data class Genre(val id: String, val name: String, val movies: Boolean = true, val series: Boolean = true) {
    data class Row(val name: String, val catalog: Catalog, val ranked: Boolean = false)
    val rows: List<Row> get() = listOf(
        Row("Top 10 películas", list(Kind.Movie, "top", id), true), Row("Top 10 series", list(Kind.Series, "top", id), true),
        Row("Novedades en películas", list(Kind.Movie, "nuevo", id)), Row("Novedades en series", list(Kind.Series, "nuevo", id)),
        Row("Películas aclamadas por la crítica", list(Kind.Movie, "crit", id)), Row("Series aclamadas por la crítica", list(Kind.Series, "crit", id)),
        Row("Películas poco conocidas", list(Kind.Movie, "joyas", id)), Row("Series poco conocidas", list(Kind.Series, "joyas", id)),
    ).filter { if (it.catalog.id.startsWith("lun.m")) movies else series }

    companion object {
        /** Las arma el addon con el mismo código. Con "on", solo lo de esa plataforma. */
        fun list(k: Kind, list: String, genre: String = "todo", on: String? = null) = Catalog("lun.${if (k == Kind.Movie) "m" else "t"}.$list.$genre${on?.let { ".$it" } ?: ""}")
        val all = listOf(
            Genre("accion", "Acción"), Genre("comedia", "Comedia"), Genre("drama", "Drama"), Genre("terror", "Terror"), Genre("scifi", "Ciencia ficción"), Genre("romance", "Romance"),
            Genre("suspenso", "Suspenso"), Genre("animacion", "Animación"), Genre("anime", "Anime"), Genre("fantasia", "Fantasía"), Genre("crimen", "Crimen"), Genre("aventura", "Aventura"),
            Genre("familia", "Familia"), Genre("documentales", "Documentales"), Genre("coreanas", "Coreanas"), Genre("mexicanas", "Mexicanas"), Genre("independiente", "Independiente", series = false),
            Genre("reality", "Reality", movies = false), Genre("historia", "Historia"), Genre("guerra", "Guerra"), Genre("musica", "Música", series = false), Genre("western", "Western"),
        )
    }
}

private class Category(val kind: Kind, val code: String, val name: String, val genres: List<String>)
object Categories {
    private val movies = listOf(
        Category(Kind.Movie, "suspenso", "Suspenso que te atrapa", listOf("suspenso", "crimen")), Category(Kind.Movie, "comedia", "Para reírte un rato", listOf("comedia")),
        Category(Kind.Movie, "accion", "Acción sin descanso", listOf("accion", "aventura")), Category(Kind.Movie, "hechos", "Basadas en hechos reales", listOf("historia", "drama", "guerra")),
        Category(Kind.Movie, "terror", "Terror para no dormir", listOf("terror")), Category(Kind.Movie, "mente", "Ciencia ficción alucinante", listOf("scifi")),
        Category(Kind.Movie, "romcom", "Comedias románticas", listOf("romance", "comedia")), Category(Kind.Movie, "familia", "Para ver en familia", listOf("familia", "animacion")), Category(Kind.Movie, "clasicos", "Clásicos que hay que ver", listOf("drama", "crimen")),
    )
    private val series = listOf(
        Category(Kind.Series, "maraton", "Terminadas, para maratonear", listOf("drama", "suspenso")), Category(Kind.Series, "crimen", "Crimen y misterio", listOf("crimen", "suspenso")),
        Category(Kind.Series, "comedias", "Series de comedia", listOf("comedia")), Category(Kind.Series, "miniseries", "Miniseries para un fin de semana", listOf("drama", "historia")),
        Category(Kind.Series, "fantasia", "Otros mundos", listOf("fantasia", "scifi", "aventura")), Category(Kind.Series, "kdrama", "Dramas coreanos", listOf("romance", "drama")),
        Category(Kind.Series, "anime", "Anime imperdible", listOf("animacion", "anime")), Category(Kind.Series, "drama", "Dramas que enganchan", listOf("drama")),
    )
    /** Primero lo que más va con el perfil; el resto rota cada día. Alterna películas y series. */
    fun order(taste: List<String>, day: Int, on: String? = null): List<Genre.Row> {
        fun sorted(l: List<Category>) = l.withIndex().map { (i, c) ->
            val best = c.genres.mapNotNull { g -> taste.indexOf(g).takeIf { it >= 0 }?.let { 1.0 / (it + 1) } }.maxOrNull() ?: 0.0
            (best + ((i * 7 + day) % l.size).toDouble() / l.size * 0.3) to Genre.Row(c.name, Genre.list(c.kind, "cat", c.code, on))
        }.sortedByDescending { it.first }.map { it.second }
        val m = sorted(movies); val s = sorted(series)
        return (0 until maxOf(m.size, s.size)).flatMap { listOfNotNull(m.getOrNull(it), s.getOrNull(it)) }
    }
}

internal fun half(days: Double, life: Double) = 2.0.pow(-maxOf(0.0, days) / life)
