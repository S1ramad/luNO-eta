package mx.kevenloya.luneta.movil

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.PlayRequest
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

/** Lo que sabe una ficha. Nada se reproduce hasta que escoges; lo que llevas a medias sigue con su mismo archivo. */
private class Card(val app: AppModel, val preview: Title, val resume: Boolean, var choose: Boolean) {
    var full by mutableStateOf<Title?>(null); var error by mutableStateOf<String?>(null); var people by mutableStateOf(Crew())
    var season by mutableIntStateOf(1); var episode by mutableStateOf<Episode?>(null)
    var versions by mutableStateOf<List<Version>>(emptyList()); /** De qué video son las versiones que ya llegaron. */ var found by mutableStateOf<String?>(null); var versionsError by mutableStateOf<String?>(null)
    var digging by mutableStateOf(false); private var dug: String? = null; var note by mutableStateOf<String?>(null); var going by mutableStateOf(false); var chosen by mutableStateOf<Version?>(null); var lost by mutableStateOf(false); /** Cambia para que la pantalla baje a las versiones. */ var calls by mutableIntStateOf(0); private var fired = false

    val title get() = full ?: preview; val video get() = if (title.kind == Kind.Movie) full?.id else episode?.id
    val file get() = app.fileFor(video); private val mine get() = if (found == video) file?.let { f -> versions.firstOrNull { it.key == f } } else null
    val can get() = full != null && video != null && app.manifest?.hasStreams == true; val busy get() = can && found != video

    suspend fun load() { if (full != null) return; error = null; app.loadManifest(); try { full = app.addon.details(preview.kind, preview.id); pick() } catch (e: Trouble) { error = e.message } }
    /** Donde te quedaste; si terminaste ese episodio, el que sigue; si no has visto nada, el primero. */
    fun pick() {
        val f = full ?: return; if (f.kind != Kind.Series) return
        val last = app.library.progress.firstOrNull { it.title.id == f.id }; val e = last?.episode
        episode = if (e != null) (if (last.isFinished) f.after(e)?.takeIf { it.isOut() } ?: e else e) else f.inSeason(f.seasons.firstOrNull { it > 0 } ?: 0).firstOrNull(); episode?.let { season = it.season }
    }
    suspend fun find(scope: CoroutineScope) {
        val id = video ?: return; app.loadManifest(); if (app.manifest?.hasStreams == false) return
        if (!fired) { fired = true; if (resume) { going = true; if (file == null) go(scope) } else if (choose) calls++ }
        if (found == id) return go(scope)
        versions = emptyList(); chosen = null; found = null; versionsError = null; note = null; digging = false
        try { val v = app.addon.versions(title.kind, id, file); versions = v; chosen = file?.let { f -> v.firstOrNull { it.key == f } } } catch (e: Trouble) { versionsError = e.message }
        found = id; go(scope)
    }
    /** "Buscar más": tarda unos 10 segundos y pone el latino primero. */
    suspend fun dig() {
        val id = found ?: return; if (id != video || digging) return; digging = true; note = null
        try { val v = app.addon.versions(title.kind, id, file, true); if (found != id) return; val had = versions.size; versions = Version.merge(versions, v); versionsError = null; val n = versions.size - had; note = if (n > 1) "Salieron $n más" else if (n == 1) "Salió una más" else "No salió nada nuevo" } catch (e: Trouble) { if (found == id) note = e.message }
        if (found == id) { digging = false; dug = id }
    }
    fun watch(scope: CoroutineScope) { if (file != null) { going = true; go(scope) } else calls++ }
    /** Arranca con el mismo archivo en cuanto llegue. Si no sale en la búsqueda rápida se busca en la larga; si ya no está, se escoge. */
    fun go(scope: CoroutineScope) {
        if (!going || !can) return; val m = mine
        if (m != null) { going = false; play(m) } else if (file != null && found == video && dug != video) { if (!digging) scope.launch { dig(); go(scope) } } else if (file == null || found == video) { lost = file != null; going = false; calls++ }
    }
    fun play(v: Version) { val f = full ?: return; lost = false; app.playing = PlayRequest(f, episode, v) }
}

@Composable
fun DetailPage(r: Route.Detail) {
    val app = LocalApp.current; val look = LocalLook.current; val nav = LocalNav.current; val page = LocalPage.current; val sheets = LocalSheets.current; val scope = rememberCoroutineScope(); val c = page.keep("ficha") { Card(app, r.title, r.resume, r.choose) }; val t = c.title; var more by remember { mutableStateOf(false) }; var round by remember { mutableIntStateOf(0) }
    LaunchedEffect(round) { c.load() }
    LaunchedEffect(c.full?.id) { val f = c.full; if (f != null && c.people.cast.isEmpty()) try { c.people = Addon.standard.people(f.kind, f.id) } catch (e: Trouble) {} }
    LaunchedEffect(c.video, app.addon) { c.find(scope) }
    LaunchedEffect(app.playing == null) { if (app.playing == null && c.full != null) { c.pick(); if (app.choosing) { app.choosing = false; c.calls++ } } }
    LaunchedEffect(c.calls) { if (c.calls > 0) { c.calls = 0; page.list.animateScrollToItem(1, -220) } }

    val words: @Composable (Int) -> Unit = { n -> t.overview?.let { Words(it, if (look.wide) 16.sp else 15.sp, color = Color.White.copy(alpha = 0.87f), height = 1.4f, lines = if (more) Int.MAX_VALUE else n, modifier = Modifier.animateContentSize().tap { more = !more }) } }
    val button: @Composable (Modifier) -> Unit = { m -> val v = c.chosen
        if (c.can && v != null) { val half = c.video?.let(app.library::progressFor)?.let { !it.isFinished && it.position > 61 } == true; PlayPill("${if (half) "Seguir" else "Ver"} ${c.episode?.let { it.code + " " } ?: ""}en ${v.name}", m) { c.play(v) } }
        else if (app.manifest?.hasStreams == false) PlayPill("Agregar mi link para ver", m, Icons.Rounded.Link) { sheets.show(480.dp, 400.dp) { LinkPage() } }
        else Row(m.heightIn(min = 52.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.12f)).padding(horizontal = 16.dp), Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
            if (c.error == null && (c.busy || !c.can)) Spinner(size = 20.dp)
            Words(if (c.error != null) "No cargó la ficha" else if (!c.can || c.busy) "Buscando versiones…" else if (c.versions.isEmpty()) c.versionsError ?: "No hay versiones por ahora" else "Elige una versión", 16.sp, FontWeight.SemiBold, align = TextAlign.Center)
        } }

    LazyColumn(Modifier.fillMaxSize(), page.list, PaddingValues(bottom = bottomRoom)) {
        item("arriba") {
            Box(Modifier.fillMaxWidth().height(if (look.wide) 600.dp else 400.dp)) {
                Photo(sized(t.background ?: t.poster, if (look.wide) "original" else "w1280"), Modifier.fillMaxSize())
                if (look.wide) { Shade(true)
                    Column(Modifier.align(Alignment.BottomStart).padding(horizontal = look.margin).padding(bottom = 18.dp).widthIn(max = 520.dp), Arrangement.spacedBy(12.dp)) { TitleArt(t, 120.dp, true); Words(facts(t), 14.sp, FontWeight.SemiBold, Color.White.copy(alpha = 0.88f)); words(4); button(Modifier.padding(top = 6.dp).widthIn(max = 360.dp).fillMaxWidth()) }
                } else {
                    Box(Modifier.matchParentSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.3f), 0.35f to Color.Transparent, 0.8f to Ink.copy(alpha = 0.8f), 1f to Ink)))
                    Column(Modifier.align(Alignment.BottomCenter).padding(horizontal = 20.dp).padding(bottom = 4.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) { TitleArt(t, 84.dp); Words(facts(t), 14.sp, FontWeight.Medium, Color.White.copy(alpha = 0.88f), align = TextAlign.Center) }
                }
            }
        }
        item("ver") {
            Column(Modifier.padding(horizontal = look.margin).padding(top = 14.dp), Arrangement.spacedBy(18.dp)) {
                if (!look.wide) button(Modifier.fillMaxWidth()); if (c.can && !c.busy) Versions(c) { scope.launch { c.dig() } }; if (!look.wide) words(4)
                c.error?.let { Problem(it) { round++ } }
            }
        }
        if (t.episodes.isNotEmpty()) item("episodios") { Episodes(c, t) { e -> val v = c.chosen; if (e.id == c.episode?.id && v != null) c.play(v) else { c.episode = e; c.watch(scope) } } }
        val cast = c.people.cast.ifEmpty { t.cast.map { Person(null, it) } }
        if (cast.isNotEmpty()) item("reparto") { // mientras llegan las fotos se ven los nombres que ya trae la ficha
            Faces("Reparto", cast, Modifier.padding(top = 26.dp))
        }
        if (c.people.directors.isNotEmpty()) item("dirige") { Faces("Dirección", c.people.directors, Modifier.padding(top = 26.dp)) }
    }
    Box(Modifier.fillMaxSize()) { StatusShade(); BackBar { HeartButton(t, enabled = c.full != null || t.id.startsWith("tt")) } }
}

/** Una fila de personas; al tocar una se abre su página. */
@Composable
fun Faces(name: String, l: List<Person>, modifier: Modifier = Modifier) { val look = LocalLook.current; val nav = LocalNav.current; val w = if (look.wide) 118.dp else 94.dp
    Column(modifier, Arrangement.spacedBy(12.dp)) { RowTitle(name)
        Strip(name, if (look.wide) 176.dp else 156.dp) { itemsIndexed(l) { _, p -> Column(Modifier.width(w).tap(p.name, p.key != null) { nav.push(Route.OfPerson(p)) }, Arrangement.spacedBy(3.dp), Alignment.CenterHorizontally) { FaceView(p.name, p.photo, if (look.wide) 104.dp else 84.dp, Modifier.padding(bottom = 3.dp)); Words(p.name, 13.sp, FontWeight.SemiBold, align = TextAlign.Center, lines = 2); p.role?.let { Words(it, 12.sp, color = Soft, align = TextAlign.Center, lines = 1) } } } }
    }
}

/** Las versiones y, al final de la misma sección, el botón para buscar más. */
@Composable
private fun Versions(c: Card, dig: () -> Unit) = Column(Modifier.widthIn(max = 900.dp).fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
    Words("Versión", 17.sp, FontWeight.Bold, modifier = Modifier.semantics { heading() }); if (c.lost && c.chosen == null) Words("El archivo de la otra vez ya no está. Elige otro.", 14.sp, color = Soft)
    BoxWithConstraints { val n = maxOf(1, ((maxWidth + 8.dp) / 158.dp).toInt()); val all: List<Version?> = c.versions + null
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { for (row in all.chunked(n)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (v in row) if (v != null) { val on = v == c.chosen; Choice(v.name, if (v.doubt) "Puede ser otro título" else v.sizeText, Modifier.weight(1f), on, v.doubt, { c.chosen = v }) { if (on) Glyph(Icons.Rounded.CheckCircle, 24.dp) } }
                else Choice(if (c.digging) "Buscando…" else "Buscar más", if (c.digging) "Unos 10 s" else c.note ?: "Latino primero", Modifier.weight(1f), onClick = { if (!c.digging) dig() }) { if (c.digging) Spinner(size = 20.dp) else Glyph(Icons.Rounded.Search, 22.dp) }
            repeat(n - row.size) { Spacer(Modifier.weight(1f)) }
        } }
    }
}
@Composable
private fun Choice(name: String, small: String?, modifier: Modifier, on: Boolean = false, warn: Boolean = false, onClick: () -> Unit, end: @Composable () -> Unit) { val shape = RoundedCornerShape(16.dp)
    Row(modifier.height(56.dp).tap(name, chosen = on, onClick = onClick).clip(shape).background(Color.White.copy(alpha = if (on) 0.18f else 0.07f)).border(if (on) 1.5.dp else 1.dp, Color.White.copy(alpha = if (on) 1f else 0.14f), shape).padding(horizontal = 14.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
        Column(Modifier.weight(1f), Arrangement.spacedBy(1.dp)) { Words(name, 15.sp, FontWeight.SemiBold, lines = 1, fit = true); if (small != null) Words(small, 13.sp, color = if (warn) Coral else Soft, lines = 1, fit = true) }; end()
    } }

@Composable
private fun Episodes(c: Card, t: Title, open: (Episode) -> Unit) {
    val app = LocalApp.current; val look = LocalLook.current; val still = if (look.wide) 280.dp else 224.dp; val state = LocalPage.current.row("episodios"); var menu by remember { mutableStateOf(false) }; val l = remember(t.id, t.episodes.size, c.season) { t.inSeason(c.season) }; fun name(n: Int) = if (n > 0) "Temporada $n" else "Especiales"
    LaunchedEffect(c.episode?.id, c.season) { val i = l.indexOfFirst { it.id == c.episode?.id }; if (i >= 0) state.animateScrollToItem(i) else state.scrollToItem(0) }
    Column(Modifier.padding(top = 26.dp), Arrangement.spacedBy(10.dp)) {
        Box(Modifier.padding(horizontal = look.margin)) {
            Row(Modifier.height(44.dp).tap(name(c.season), t.seasons.size > 1) { menu = true }, Arrangement.spacedBy(4.dp), Alignment.CenterVertically) { Words(name(c.season), look.heading, FontWeight.Bold); if (t.seasons.size > 1) Glyph(Icons.Rounded.KeyboardArrowDown, 24.dp) }
            if (menu) Drop({ menu = false }, Alignment.TopStart) { for (n in t.seasons) DropLine(name(n), on = n == c.season) { menu = false; c.season = n } }
        }
        Strip("episodios", still * 9f / 16f + 102.dp) {
            itemsIndexed(l, { _, e -> e.id }) { _, e -> val on = e.id == c.episode?.id; val p = app.library.progressFor(e.id); val shape = RoundedCornerShape(14.dp)
                Column(Modifier.width(still).alpha(if (e.isOut()) 1f else 0.55f).tap("Episodio ${e.number}, ${e.name}", e.isOut(), on) { open(e) }, Arrangement.spacedBy(2.dp)) {
                    Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(shape).then(if (on) Modifier.border(2.5.dp, Color.White, shape) else Modifier)) {
                        Photo(sized(e.thumbnail ?: t.background, "w500"), Modifier.matchParentSize()); if (on) Box(Modifier.matchParentSize().border(2.5.dp, Color.White, shape)); if (p != null && p.position > 61) Bar(p.fraction, Modifier.align(Alignment.BottomCenter).padding(10.dp))
                        if (on && c.going) Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = 0.5f)), Alignment.Center) { Spinner() }
                    }
                    Words(if (e.isOut()) "Episodio ${e.number}" else "Episodio ${e.number}, próximamente", 13.sp, color = Soft, modifier = Modifier.padding(top = 6.dp)); Words(e.name, 15.sp, FontWeight.SemiBold, lines = 1); e.overview?.let { Words(it, 13.sp, color = Soft, lines = 2) }
                }
            }
        }
    }
}
