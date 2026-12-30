package mx.kevenloya.luneta.tele.core

import java.text.Normalizer

private val MARKS = Regex("\\p{M}+")
fun plain(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(MARKS, "").lowercase()

enum class Speech(val key: String, val label: String) { Latino("latino", "Español latino"), English("ingles", "Inglés"), Original("original", "Idioma original"); companion object { fun of(k: String?) = entries.firstOrNull { it.key == k } ?: Latino } }

/** Escoge y nombra pistas: solo español, inglés y el idioma original. */
object Pick {
    data class Raw(val id: Int, val name: String, val code: String? = null)
    private class Tongue(val code: String, val name: String, val forms: List<String>)
    private val tongues = listOf(
        Tongue("es", "Español", listOf("spa", "esp", "spanish", "espanol", "castellano", "castilian", "latino", "latam")), Tongue("en", "Inglés", listOf("eng", "english", "ingles")),
        Tongue("ja", "Japonés", listOf("jpn", "jap", "japanese", "japones")), Tongue("ko", "Coreano", listOf("kor", "korean", "coreano")), Tongue("fr", "Francés", listOf("fre", "fra", "french", "frances")),
        Tongue("pt", "Portugués", listOf("por", "portuguese", "portugues")), Tongue("de", "Alemán", listOf("ger", "deu", "german", "aleman")), Tongue("it", "Italiano", listOf("ita", "italian", "italiano")),
        Tongue("zh", "Chino", listOf("chi", "zho", "chinese", "chino", "mandarin", "cantonese", "cn")), Tongue("ru", "Ruso", listOf("rus", "russian", "ruso")), Tongue("hi", "Hindi", listOf("hin", "hindi")),
        Tongue("tr", "Turco", listOf("tur", "turkish", "turco")), Tongue("sv", "Sueco", listOf("swe", "swedish", "sueco")), Tongue("da", "Danés", listOf("dan", "danish", "danes")), Tongue("no", "Noruego", listOf("nor", "nob", "norwegian", "noruego")),
        Tongue("pl", "Polaco", listOf("pol", "polish", "polaco")), Tongue("th", "Tailandés", listOf("tha", "thai", "tailandes")), Tongue("ar", "Árabe", listOf("ara", "arabic", "arabe")), Tongue("nl", "Neerlandés", listOf("dut", "nld", "dutch")),
    )

    fun language(t: Raw): String? {
        val c = t.code?.let { plain(it).split('-', '_').first() }
        if (c != null) tongues.firstOrNull { it.code == c || c in it.forms }?.let { return it.code }
        fun words(s: String) = plain(s).split(Regex("[^\\p{L}]+")).filter { it.length > 2 }
        return words(t.name).firstNotNullOfOrNull { w -> tongues.firstOrNull { w in it.forms }?.code }
    }

    /** Si no hay ninguna conocida quedan todas numeradas, o con "strict" solo las que no dicen su idioma. */
    fun tidy(all: List<Raw>, keep: String? = null, strict: Boolean = false): List<Pair<Int, String>> {
        val known = all.mapNotNull { t -> language(t)?.takeIf { it == "es" || it == "en" || it == keep }?.let { t to it } }
        if (known.isEmpty()) { val l = if (strict) all.filter { language(it) == null } else all; return l.mapIndexed { i, t -> t.id to if (l.size == 1) "Única pista" else "Pista ${i + 1}" } }
        val mixed = known.filter { it.second == "es" }.map { variant(it.first) }.toSet().size > 1; val used = HashMap<String, Int>()
        return known.map { (t, code) ->
            var n = tongues.first { it.code == code }.name
            if (code == "es" && mixed) n += when (variant(t)) { 2 -> " latino"; 0 -> " de España"; else -> "" }
            val x = plain(t.name)
            n += when {
                Regex("coment|comment").containsMatchIn(x) -> " (comentarios)"; Regex("audio ?desc|descrip").containsMatchIn(x) -> " (audiodescripción)"
                Regex("forced|forzad").containsMatchIn(x) -> " (forzados)"; Regex("\\bsdh\\b|sordos|hearing").containsMatchIn(x) -> " (para sordos)"; else -> ""
            }
            val k = (used[n] ?: 0) + 1; used[n] = k
            t.id to if (k > 1) "$n $k" else n
        }
    }

    /** En español gana siempre el latino, luego el que no dice de dónde es y al final el de España. */
    fun audio(list: List<Raw>, prefer: Speech, original: String?): Int? {
        val main = list.filter { !Regex("coment|comment|audio ?desc|descrip").containsMatchIn(plain(it.name)) }
        fun first(c: String?) = c?.let { main.firstOrNull { t -> language(t) == it }?.id }
        val es = main.filter { language(it) == "es" }.sortedWith(compareByDescending<Raw> { variant(it) }.thenBy { it.id }).firstOrNull()?.id
        return when (prefer) { Speech.Latino -> es ?: first(original) ?: first("en"); Speech.English -> first("en") ?: first(original) ?: es; Speech.Original -> first(original) ?: first("en") ?: es }
    }
    /** Los subtítulos en español que se ponen solos cuando el audio no lo está. */
    fun spanish(list: List<Raw>): Int? = list.filter { language(it) == "es" && !Regex("forced|forzad").containsMatchIn(plain(it.name)) }.sortedWith(compareByDescending<Raw> { variant(it) }.thenBy { it.id }).firstOrNull()?.id

    /** 2: latino; 1: no dice; 0: de España. */
    private fun variant(r: Raw): Int {
        val t = plain(r.name).replace("castilian", ""); val c = plain(r.code ?: "")
        if (c.endsWith("419") || c.endsWith("-mx") || Regex("latin|latam|\\blat\\b|mexic").containsMatchIn(t)) return 2
        return if (c.endsWith("-es") || Regex("castellano|espana|spain|europe").containsMatchIn(t)) 0 else 1
    }

    /** La que se abre sola: primero el idioma y, en ese idioma, la mejor calidad. 4K Latino, 1080p Latino, 4K Inglés, 1080p Inglés. Si en Ajustes escogiste otro audio, el inglés va antes. */
    fun best(v: List<Version>, prefer: Speech = Speech.Latino): Version? {
        val latin = prefer == Speech.Latino
        return v.maxByOrNull { x ->
            val n = x.name.lowercase()
            val voice = if ("latino" in n) { if (latin) 4 else 2 } else if ("ingl" in n || "english" in n) { if (latin) 3 else 4 } else if ("varios" in n) { if (latin) 2 else 3 } else 1
            val size = if ("4k" in n || "2160" in n) 4 else if ("2k" in n || "1440" in n) 3 else if ("1080" in n) 2 else if ("720" in n) 1 else 0
            voice * 10 + size - if (x.doubt) 100 else 0
        }
    }
}
