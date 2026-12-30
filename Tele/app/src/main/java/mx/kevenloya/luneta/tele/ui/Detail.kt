package mx.kevenloya.luneta.tele.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Search
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.Period
import java.time.format.DateTimeFormatter
import java.util.Locale
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.PlayRequest
import mx.kevenloya.luneta.tele.core.*

/** Donde te quedaste; si terminaste ese episodio, el que sigue; si no has visto nada, el primero. */
private fun pickEpisode(app: AppModel, t: Title): Episode? {
    if (t.kind != Kind.Series) return null
    val first = t.inSeason(t.seasons.firstOrNull { it > 0 } ?: 0).firstOrNull()
    val last = app.library.progress.firstOrNull { it.title.id == t.id } ?: return first; val e = last.episode ?: return first
    return if (last.isFinished) t.after(e)?.takeIf { it.isOut() } ?: e else e
}

/** Las versiones de lo que se está por ver: la búsqueda rápida, la larga y cuál es el archivo que ya se estaba viendo. */
private class Versions(private val app: AppModel, val kind: Kind) {
    var list by mutableStateOf<List<Version>>(emptyList()); private set
    var of by mutableStateOf<String?>(null); private set
    var searching by mutableStateOf(false); private set
    var digging by mutableStateOf(false); private set
    var dug by mutableStateOf<String?>(null); private set
    var problem by mutableStateOf<String?>(null); private set
    var note by mutableStateOf<String?>(null); private set
    private var wanted: String? = null; var link by mutableStateOf<String?>(null)
    suspend fun load(id: String) {
        wanted = id; if (of == id && list.isNotEmpty()) return
        list = emptyList(); of = null; problem = null; note = null; digging = false; searching = true
        try { val v = app.addon.versions(kind, id, app.fileFor(id)); if (wanted == id) list = v } catch (e: Trouble) { if (wanted == id) problem = e.message } finally { if (wanted == id) { of = id; searching = false } }
    }
    /** "Buscar más opciones": tarda unos 10 segundos y pone el latino primero. */
    suspend fun dig() {
        val id = of ?: return; if (digging || searching) return; digging = true; note = null
        try { val v = app.addon.versions(kind, id, app.fileFor(id), true); if (wanted != id) return; val had = list.size; list = Version.merge(list, v); problem = null; val n = list.size - had; note = if (n > 1) "Salieron $n más" else if (n == 1) "Salió una más" else "No salió nada nuevo" }
        catch (e: Trouble) { if (wanted == id) note = e.message } finally { if (wanted == id) { digging = false; dug = id } }
    }
    fun ready(id: String?) = id != null && of == id
    fun chosen(id: String?) = if (ready(id)) list.firstOrNull { it.url == link } ?: mine(id) else null
    fun mine(id: String?) = app.fileFor(id)?.let { f -> if (ready(id)) list.firstOrNull { it.key == f } else null }
}

/** play: lleva a las versiones en cuanto llegan. Nada se reproduce hasta que se escoge. resume: sigue con el mismo archivo de la otra vez. */
@Composable
fun Detail(preview: Title, play: Boolean, resume: Boolean) {
    val app = LocalApp.current; val page = LocalPage.current
    val full = page.keep("ficha") { mutableStateOf<Title?>(null) }; val t = full.value ?: preview; val episode = page.keep("episodio") { mutableStateOf<Episode?>(null) }; val season = page.keep("temporada") { mutableIntStateOf(1) }
    val vs = page.keep("versiones") { Versions(app, preview.kind) }; val people = page.keep("reparto") { mutableStateOf(Crew()) }; val going = page.keep("sigue") { mutableStateOf(resume) }; val choosing = page.keep("escoge") { mutableStateOf(play) }; val lost = page.keep("perdido") { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }; val scope = rememberCoroutineScope()
    val video = if (t.kind == Kind.Movie) full.value?.id else episode.value?.id; val streams = app.manifest?.hasStreams == true; val can = full.value != null && video != null && streams; val file = app.fileFor(video); val mine = vs.mine(video); val chosen = vs.chosen(video); val top = remember { FocusRequester() }; val strip = key(video) { rememberLazyListState() }; val had = remember { intArrayOf(0) }

    fun start(v: Version) { going.value = false; choosing.value = false; page.kept["regreso"] = true; app.playing = PlayRequest(full.value ?: return, episode.value, v) }
    LaunchedEffect(round) {
        problem = null
        if (full.value == null) try { val f = app.addon.details(preview.kind, preview.id); episode.value = pickEpisode(app, f); episode.value?.let { season.intValue = it.season }; full.value = f } catch (e: Trouble) { problem = e.message }
        else if (page.kept.remove("regreso") != null) { if (app.choosing) { app.choosing = false; choosing.value = true } else { val e = pickEpisode(app, full.value!!); episode.value = e; e?.let { season.intValue = it.season } } }
    }
    LaunchedEffect(full.value?.id) { full.value?.let { f -> if (people.value.cast.isEmpty()) try { people.value = Addon.standard.people(f.kind, f.id) } catch (_: Trouble) {} } }
    LaunchedEffect(video, app.addon, streams) { if (video != null && streams) vs.load(video) }
    // Seguir viendo: arranca solo con el mismo archivo; si ya no está o no se sabe cuál era, se escoge
    LaunchedEffect(going.value, video, can, vs.ready(video)) { if (going.value && can && (file == null || vs.ready(video))) { if (mine == null && file != null && vs.dug != video) vs.dig(); val m = vs.mine(video); if (m != null) start(m) else { lost.value = if (file != null) video else null; going.value = false; choosing.value = true } } }
    // Escoger: el control se va a la sección de versiones, sin tapar nada
    // Al marcar una versión el control sube al botón de ver: con otro OK empieza
    val main = remember { FocusRequester() }
    suspend fun show() { strip.scrollToItem(0); repeat(12) { delay(50); if (runCatching { top.requestFocus() }.getOrDefault(false)) return } }
    LaunchedEffect(choosing.value, can, vs.ready(video)) { if (choosing.value && can && vs.ready(video)) { choosing.value = false; scope.launch { show() } } }
    LaunchedEffect(vs.list) { if (had[0] in 1 until vs.list.size) scope.launch { show() }; had[0] = if (vs.ready(video)) vs.list.size else 0 }

    Rows {
        row("arriba", true) {
            Box(Modifier.fillMaxWidth().height(if (can && vs.ready(video)) 500.dp else 440.dp)) {
                Picture(sized(t.background ?: t.poster, "w1280"), Modifier.fillMaxWidth().height(440.dp), alignment = Alignment.TopCenter); Box(Modifier.fillMaxWidth().height(441.dp)) { Shade() }
                Column(Modifier.align(Alignment.BottomStart).padding(start = 56.dp, bottom = 10.dp)) {
                    TitleArt(t, 92.dp, 340.dp); Spacer(Modifier.height(10.dp)); Facts(t); t.overview?.let { Words(it, 13.sp, color = Color.White.copy(alpha = 0.88f), modifier = Modifier.padding(top = 9.dp).width(500.dp), lines = 4, height = 1.4f) }
                    (problem ?: if (lost.value != null && lost.value == video && vs.ready(video) && chosen == null) "El archivo de la otra vez ya no está. Elige otro." else null)?.let { Words(it, 14.sp, color = Coral, modifier = Modifier.padding(top = 10.dp)) }
                    Row(Modifier.padding(top = 16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                        val half = video?.let { app.library.progressFor(it) }?.let { !it.isFinished && it.position > 61 } == true
                        val text = if (problem != null) "Intentar de nuevo" else if (can) { if (chosen != null) "${if (half) "Seguir" else "Ver"} ${episode.value?.let { "${it.code} " } ?: ""}en ${chosen.name}" else if (!vs.ready(video)) "Buscando versiones…" else if (vs.list.isNotEmpty()) "Elige una versión" else vs.problem ?: "No hay versiones por ahora" } else if (app.manifest?.hasStreams == false) "Falta tu link: entra con tu teléfono" else if (app.manifestError != null) "No hay conexión con tu addon" else "Cargando…"
                        Pill("ver", text, icon = if (chosen != null && problem == null) Icons.Rounded.PlayArrow else null, strong = chosen != null, first = true, requester = main) { if (problem != null) round++ else if (can) { if (chosen != null) start(chosen) else if (vs.list.isNotEmpty()) scope.launch { show() } else if (vs.ready(video)) scope.launch { vs.load(video!!) } } else if (app.manifest == null) scope.launch { app.loadManifest() } }
                        Heart(t, "corazon"); if (going.value || (can && !vs.ready(video))) Spinner(size = 26.dp)
                    }
                    if (can && vs.ready(video)) Strip(Modifier.padding(top = 14.dp).offset(x = (-56).dp), 10.dp, 56.dp, 56.dp, 6.dp, strip) {
                        items(vs.list.size) { i -> val v = vs.list[i]; val on = v == chosen
                            Choice("version$i", v.name, if (v.doubt) "Puede ser otro título" else v.sizeText, on, v.doubt, if (i == 0) top else remember { FocusRequester() }) { if (on) start(v) else { vs.link = v.url; scope.launch { delay(60); runCatching { main.requestFocus() } } } }
                        }
                        item { Choice("mas", if (vs.digging) "Buscando…" else "Buscar más", if (vs.digging) "Unos 10 s" else vs.note ?: "Latino primero", requester = if (vs.list.isEmpty()) top else remember { FocusRequester() }, icon = Icons.Rounded.Search, busy = vs.digging) { scope.launch { vs.dig() } } }
                    }
                }
            }
        }
        if (t.seasons.size > 1) row("temporadas") { Strip(gap = 10.dp, start = 56.dp) { items(t.seasons.size) { i -> val n = t.seasons[i]; Pill("temporada$n", if (n > 0) "Temporada $n" else "Especiales", chosen = n == season.intValue) { season.intValue = n } } } }
        if (t.episodes.isNotEmpty()) row("episodios") {
            val l = t.inSeason(season.intValue); val state = key(season.intValue) { rememberLazyListState(maxOf(0, l.indexOfFirst { it.id == episode.value?.id })) }
            key(season.intValue) { Strip(Modifier.padding(bottom = 16.dp), 16.dp, 56.dp, 300.dp, 8.dp, state) {
                items(l.size, key = { l[it].id }) { i -> val e = l[i]; val p = app.library.progressFor(e.id); val out = e.isOut()
                    Column(Modifier.width(STILL).alpha(if (out) 1f else 0.5f)) {
                        Tap("ep${e.id}", { if (out) { if (episode.value?.id == e.id && chosen != null) start(chosen) else { episode.value = e; if (app.fileFor(e.id) != null) going.value = true else choosing.value = true } } }, Modifier.fillMaxWidth().aspectRatio(16f / 9f), label = "${e.code}, ${e.name}") {
                            Picture(sized(e.thumbnail ?: t.background, "w500"), Modifier.fillMaxSize().background(Color(0xFF1B1E29))); if (p != null && p.position > 60) Bar(p.fraction, Modifier.align(Alignment.BottomCenter).padding(9.dp))
                            if (going.value && episode.value?.id == e.id) Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = 0.5f)), Alignment.Center) { Spinner() }
                        }
                        Words(if (out) "Episodio ${e.number}" else "Episodio ${e.number}, próximamente", 11.sp, color = Soft, modifier = Modifier.padding(top = 9.dp)); Words(e.name, 13.sp, FontWeight.SemiBold, lines = 1); e.overview?.let { Words(it, 11.sp, color = Soft, lines = 2) }
                    }
                }
            } }
        }
        val cast = people.value.cast.ifEmpty { t.cast.map { Person(null, it) } }
        if (cast.isNotEmpty()) row("reparto") { Faces("actor", "Reparto", cast) }
        if (people.value.directors.isNotEmpty()) row("dirige") { Faces("dirige", "Dirección", people.value.directors) }
    }
}
/** Una fila de personas; al picar una se abre su página. */
@Composable
fun Faces(key: String, name: String, l: List<Person>, head: FocusRequester? = null) { val nav = LocalNav.current; val start = 56.dp
    Column { Words(name, 18.sp, FontWeight.Bold, modifier = Modifier.padding(start = start))
        Strip(gap = 12.dp, start = start) { items(l.size) { i -> val p = l[i]
            Column(Modifier.width(98.dp), horizontalAlignment = Alignment.CenterHorizontally) { Tap("$key$i", { if (p.key != null) nav.push(Route.Actor(p)) }, Modifier.size(88.dp), CircleShape, label = p.name, requester = if (i == 0 && head != null) head else remember { FocusRequester() }) { Portrait(p.name, p.photo, 88.dp) }; Words(p.name, 12.sp, FontWeight.SemiBold, modifier = Modifier.padding(top = 8.dp), lines = 2, align = TextAlign.Center); p.role?.let { Words(it, 11.sp, color = Soft, lines = 1, align = TextAlign.Center) } }
        } }
    }
}

/** Una versión, o el botón de buscar más, que va al final de la misma sección. */
@Composable
private fun Choice(key: String, name: String, small: String?, on: Boolean = false, warn: Boolean = false, requester: FocusRequester, icon: ImageVector = Icons.Rounded.CheckCircle, busy: Boolean = false, go: () -> Unit) =
    Tap(key, go, Modifier.width(146.dp).height(50.dp), RoundedCornerShape(14.dp), 1.05f, false, label = name, requester = requester) { f -> val ink = if (f) Ink else Color.White
        Row(Modifier.fillMaxSize().background(if (f) Color.White else Color.White.copy(alpha = if (on) 0.2f else 0.08f)).then(if (on && !f) Modifier.border(1.5.dp, Color.White, RoundedCornerShape(14.dp)) else Modifier).padding(horizontal = 13.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Words(name, 13.sp, FontWeight.SemiBold, ink, lines = 1); small?.let { Words(it, 11.sp, color = if (warn) (if (f) Color(0xFFB3261E) else Color(0xFFFF8F88)) else if (f) Ink.copy(alpha = 0.7f) else Soft, lines = 1) } }
            if (busy) Spinner(size = 16.dp, color = ink) else if (on || icon != Icons.Rounded.CheckCircle) Glyph(icon, 17.dp, ink)
        }
    }

private val FACES = listOf(Color(0xFF8C404D), Color(0xFF593670), Color(0xFF2B4578), Color(0xFF2E6B66))
@Composable
fun Portrait(name: String, photo: String?, size: Dp) = Box(Modifier.size(size).clip(CircleShape).background(FACES[name.sumOf { it.code } % 4]), Alignment.Center) { Words(name.split(" ").take(2).mapNotNull { it.firstOrNull() }.joinToString(""), (size.value * 0.3f).sp, FontWeight.SemiBold); Picture(photo, Modifier.fillMaxSize()) }

@Composable
fun Actor(p: Person) {
    val page = LocalPage.current; val a = page.keep("actor") { mutableStateOf<Artist?>(null) }; var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }
    LaunchedEffect(round) { problem = null; if (a.value == null) try { a.value = Addon.standard.artist(p.key!!) } catch (e: Trouble) { problem = e.message } }
    Rows {
        row("quien", true) { Column { Row(Modifier.padding(start = 56.dp, top = 34.dp, bottom = 22.dp, end = 60.dp), Arrangement.spacedBy(28.dp)) {
            Portrait(p.name, a.value?.photo ?: p.photo, 160.dp)
            Column(Modifier.padding(top = 8.dp), Arrangement.spacedBy(6.dp)) { Words(p.name, 34.sp, FontWeight.Bold); a.value?.let { w -> life(w)?.let { l -> Words(l, 13.sp, FontWeight.Medium, Soft) }; w.bio?.let { b -> Words(b, 13.sp, color = Color.White.copy(alpha = 0.86f), modifier = Modifier.padding(top = 4.dp).widthIn(max = 640.dp), lines = 5, height = 1.4f) } }; if (a.value == null && problem == null) Spinner(Modifier.padding(top = 10.dp)) }
        }
            // La primera lista va pegada a la persona, para que las dos se vean juntas
            problem?.let { Problem(it, first = true) { round++ } }
            a.value?.works?.firstOrNull()?.let { (n, l) -> FirstRow { Column(Modifier.padding(bottom = 14.dp)) { Heading(n); PosterStrip("p", l) } } }
        } }
        a.value?.works?.drop(1)?.forEach { (n, l) -> row(n) { Column { Heading(n); PosterStrip(n, l) } } }
    }
}
private fun life(a: Artist): String? {
    fun day(s: String?) = s?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val f = DateTimeFormatter.ofPattern("d 'de' MMMM 'de' yyyy", Locale("es", "MX"))
    val b = day(a.born); val d = day(a.died)
    return listOfNotNull(b?.let { val y = Period.between(it, d ?: LocalDate.now()).years; if (d == null) "${it.format(f)} ($y años)" else "${it.format(f)} - ${d.format(f)} ($y años)" }, a.place).joinToString("  ·  ").ifEmpty { null }
}
