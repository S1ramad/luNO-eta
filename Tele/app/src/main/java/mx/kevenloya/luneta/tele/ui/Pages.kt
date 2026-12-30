package mx.kevenloya.luneta.tele.ui

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.BuildConfig
import mx.kevenloya.luneta.tele.core.*

// Portada

/** Pasa sola cada 10 segundos. Las bolitas se seleccionan y con izquierda y derecha se pasa a mano. */
@Composable
fun Hero(titles: List<Title>) {
    val app = LocalApp.current; val nav = LocalNav.current; val page = LocalPage.current
    val index = page.keep("portada") { mutableIntStateOf(0) }; val full = page.keep("fichas") { mutableStateMapOf<String, Title>() }
    val play = remember { FocusRequester() }; val dots = remember { FocusRequester() }; val focus = LocalFocusManager.current; var past by remember { mutableStateOf(false) }; val i = if (titles.isEmpty()) 0 else index.intValue % titles.size
    val time = remember { Animatable(0f) }; val now = titles.getOrNull(i)
    LaunchedEffect(titles.firstOrNull()?.id, i, app.playing == null) {
        if (now == null) return@LaunchedEffect
        launch { for (t in listOf(now, titles[(i + 1) % titles.size])) if (t.id !in full) try { full[t.id] = app.addon.details(t.kind, t.id) } catch (_: Trouble) {} }
        time.snapTo(0f); if (titles.size < 2 || app.playing != null) return@LaunchedEffect
        time.animateTo(1f, tween(10_000, easing = LinearEasing)); index.intValue = (i + 1) % titles.size
    }
    Box(Modifier.fillMaxWidth().height(424.dp)) {
        Crossfade(now?.let { full[it.id] ?: it }, animationSpec = tween(600), label = "portada") { t ->
            Box(Modifier.fillMaxSize()) {
                if (t != null) Picture(sized(t.background ?: t.poster, "w1280"), Modifier.fillMaxSize(), alignment = Alignment.TopCenter)
                Shade()
                if (t != null) Column(Modifier.align(Alignment.BottomStart).padding(start = EDGE, bottom = 98.dp).width(430.dp), Arrangement.spacedBy(9.dp)) {
                    TitleArt(t, 92.dp, 320.dp); Facts(t); t.overview?.let { Words(it, 13.sp, color = Color.White.copy(alpha = 0.88f), lines = 3, height = 1.4f) }
                }
            }
        }
        if (now != null) Row(Modifier.align(Alignment.BottomStart).padding(start = EDGE, bottom = 46.dp).onPreviewKeyEvent { if (it.key == Key.DirectionDown && it.type == KeyEventType.KeyDown && titles.size > 1) { dots.requestFocus(); true } else false }, Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            PlayPill("portada/ver", "Reproducir", first = true, requester = play) { nav.push(Route.Detail(full[now.id] ?: now, true)) }
            Heart(now, "portada/corazon")
            Pill("portada/ficha", "Más información") { nav.push(Route.Detail(full[now.id] ?: now)) }
        }
        if (titles.size > 1) {
            fun turn(way: Int) { index.intValue = (i + way + titles.size) % titles.size }
            // Aquí la izquierda pasa la portada y nunca abre el menú; para eso está Atrás
            Tap("portada/bolitas", { nav.push(Route.Detail(full[now!!.id] ?: now)) }, Modifier.align(Alignment.BottomCenter).padding(bottom = 4.dp).focusProperties { canFocus = !past }.onPreviewKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) false else when (e.key) {
                    Key.DirectionLeft -> { turn(-1); true }; Key.DirectionRight -> { turn(1); true }; Key.DirectionUp -> { play.requestFocus(); true }
                    Key.DirectionDown -> { past = true; play.requestFocus(); focus.moveFocus(androidx.compose.ui.focus.FocusDirection.Down); past = false; true }
                    else -> false
                }
            }, CircleShape, 1f, false, label = "Recomendación ${i + 1} de ${titles.size}", requester = dots) { on ->
                Row(Modifier.background(if (on) Color.White.copy(alpha = 0.24f) else Color.Transparent).then(if (on) Modifier.border(1.5.dp, Color.White, CircleShape) else Modifier).padding(horizontal = 14.dp, vertical = 9.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                    if (on) Glyph(Icons.Rounded.ChevronLeft, 16.dp)
                    val start = (i - 4).coerceIn(0, maxOf(0, titles.size - 8))
                    for (n in start until minOf(titles.size, start + 8)) if (n == i) Box(Modifier.size(24.dp, 7.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.4f))) { Box(Modifier.fillMaxHeight().fillMaxWidth(maxOf(0.29f, time.value)).clip(CircleShape).background(Color.White)) }
                        else Box(Modifier.size(7.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.45f)))
                    if (on) Glyph(Icons.Rounded.ChevronRight, 16.dp)
                }
            }
        }
    }
}

@Composable
fun ContinueRow(only: (Progress) -> Boolean = { true }) {
    val app = LocalApp.current; val nav = LocalNav.current; val l = app.library.continueWatching.filter(only); var asked by remember { mutableStateOf<Progress?>(null) }
    if (l.isEmpty()) return
    Column(Modifier.padding(bottom = 14.dp)) {
        Heading("Seguir viendo")
        Strip { items(l.size, key = { l[it].title.id }) { i -> val p = l[i]
            Column(Modifier.width(STILL)) {
                Tap("seguir/${p.title.id}", { nav.push(Route.Detail(p.title, resume = true)) }, Modifier.fillMaxWidth().aspectRatio(16f / 9f), label = "Seguir viendo ${p.title.name}", onLong = { asked = p }) {
                    Box(Modifier.fillMaxSize().background(Color(0xFF1B1E29))); Picture(sized(p.episode?.thumbnail ?: p.title.background, "w500"), Modifier.fillMaxSize())
                    Bar(p.fraction, Modifier.align(Alignment.BottomCenter).padding(9.dp))
                }
                Words(p.title.name, 13.sp, FontWeight.SemiBold, modifier = Modifier.padding(top = 9.dp), lines = 1); Words(p.caption, 12.sp, color = Soft, lines = 1)
            }
        } }
        asked?.let { p -> Sheet(p.title.name, { asked = null }) { Pill("quitar", "Quitar de Seguir viendo", Modifier.fillMaxWidth(), Icons.Rounded.Close, first = true) { app.forget(p.title); asked = null }; LikeLine(p.title, { asked = null }); Pill("dejar", "Cancelar", Modifier.fillMaxWidth()) { asked = null } } }
    }
}
@Composable private fun TitleRow(name: String, l: List<Title>, tastes: Boolean = false) = Column(Modifier.padding(bottom = 14.dp)) { val nav = LocalNav.current; Heading(name); PosterStrip(name, l) { if (tastes) item { More("$name/gustos", "＋\nAjustar gustos") { nav.push(Route.Tastes) } } } }

@Composable
fun Home() {
    val app = LocalApp.current; val page = LocalPage.current; val nav = LocalNav.current; val heroes = page.keep("heroes") { mutableStateOf<List<Title>>(emptyList()) }; var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }
    LaunchedEffect(app.addon, round) { problem = null; if (heroes.value.isEmpty()) try { heroes.value = app.heroes() } catch (e: Trouble) { problem = e.message } }
    LaunchedEffect(app.library, app.playing == null) { if (app.playing == null) app.loadForYou() }
    val used = remember { Used() }; val mine = app.forYou; val rows = remember(mine, app.moreSeries, app.library.liked.size) { used.keep("para ti", mine.mixed.take(24)); homeRows(app, mine, used) }
    Rows {
        row("portada", true) { if (problem != null && heroes.value.isEmpty()) Box(Modifier.height(300.dp).padding(top = 120.dp)) { Problem(problem!!, first = true) { round++ } } else Hero(heroes.value) }
        row("seguir") { ContinueRow() }
        row("parati") { if (!mine.isEmpty) TitleRow("Para ti", mine.mixed, true) else if (app.forYouReady && app.profile != null) Column(Modifier.padding(start = EDGE, bottom = 24.dp), Arrangement.spacedBy(12.dp)) { Words("Para ti", 18.sp, FontWeight.Bold); Words("Escoge algunos títulos que te gusten y aquí aparecen recomendaciones para ti.", 14.sp, color = Soft); Pill("gustos", "Escoger lo que me gusta", icon = Icons.Rounded.Add) { nav.push(Route.Tastes) } } }
        for (k in if (app.moreSeries) listOf(Kind.Series, Kind.Movie) else listOf(Kind.Movie, Kind.Series)) row("top$k") { CatalogRow(if (k == Kind.Movie) "Top 10 películas en México hoy" else "Top 10 series en México hoy", Genre.list(k, "top"), true) }
        for ((k, body) in rows) row(k, body = { body() })
    }
}

/** Una fila que sale de lo que ves y una general, y así. Las generales cambian de lugar cada día. */
private fun homeRows(app: AppModel, mine: ForYou, used: Used): List<Pair<String, @Composable () -> Unit>> {
    fun list(n: String, c: Catalog): Pair<String, @Composable () -> Unit> = c.id to { CatalogRow(n, c, used = used) }
    val yours = ArrayList<Pair<String, @Composable () -> Unit>>()
    for ((id, l) in mine.because) {
        val seen = app.library.progress.firstOrNull { it.title.id == id }?.title; val n = seen?.let { "Porque viste ${it.name}" } ?: (app.library.liked + app.tastes).firstOrNull { it.id == id }?.let { "Porque te gusta ${it.name}" } ?: continue
        yours += "por$id" to { TitleRow(n, l) }
    }
    val some = yours.isNotEmpty(); Categories.order(mine.taste, app.day).take(10).forEachIndexed { i, r -> yours.add(minOf(i * 2 + if (some) 1 else 0, yours.size), list(r.name, r.catalog)) }
    val order = if (app.moreSeries) listOf(Kind.Series, Kind.Movie) else listOf(Kind.Movie, Kind.Series)
    var general = listOf<Pair<String, @Composable () -> Unit>>("generos" to { GenreRow() }) + order.map { list(if (it == Kind.Movie) "Novedades en películas" else "Novedades en series", Genre.list(it, "nuevo")) } +
        order.map { list(if (it == Kind.Movie) "Películas aclamadas por la crítica" else "Series aclamadas por la crítica", Genre.list(it, "crit")) } + listOf(list("Películas poco conocidas que valen la pena", Genre.list(Kind.Movie, "joyas")))
    val turn = app.day % general.size; general = general.drop(turn) + general.take(turn)
    return (0 until maxOf(yours.size, general.size)).flatMap { listOfNotNull(yours.getOrNull(it), general.getOrNull(it)) }
}

/** Igual que Inicio, pero solo con lo de aquí. */
@Composable
fun Platform(s: Shelf) {
    val app = LocalApp.current; val page = LocalPage.current; val heroes = page.keep("heroes") { mutableStateOf<List<Title>>(emptyList()) }; val pool = page.keep("todo") { mutableStateOf<List<Title>>(emptyList()) }; val used = remember { Used() }
    val mine = page.keep("mio") { mutableStateOf(ForYou()) }; var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }; val code = s.code.takeIf { !s.isNewest }
    LaunchedEffect(round) {
        problem = null
        try { val l = app.titles(s.lists.last().second); heroes.value = l.filter { it.background != null }.take(10); 
            val more = if (s.isNewest) listOf(40, 80).flatMap { try { app.addon.titles(s.lists.last().second, it) } catch (_: Trouble) { emptyList() } } else emptyList()
            pool.value = (more + app.titles(s.lists.first().second) + l).distinctBy { it.id } } catch (e: Trouble) { if (heroes.value.isEmpty()) problem = e.message }
    }
    LaunchedEffect(app.library.liked.size) { if (code != null) mine.value = app.forYouOn(code).also { used.keep("para ti", it.mixed.take(16)) } }
    LaunchedEffect(Unit) { app.learnPlatforms() }
    val here = { p: Progress -> s.code in app.platforms(p.title) || pool.value.any { it.id == p.title.id } }
    Rows {
        row("portada", true) { if (problem != null) Box(Modifier.height(300.dp).padding(top = 120.dp)) { Problem(problem!!, first = true) { round++ } } else Hero(heroes.value) }
        row("seguir") { ContinueRow(here) }
        if (code != null) {
            row("parati") { if (!mine.value.isEmpty) TitleRow("Para ti", mine.value.mixed) }
            row("topm") { CatalogRow("Top 10 películas en ${s.name} hoy", Genre.list(Kind.Movie, "en", code), true) }; row("tops") { CatalogRow("Top 10 series en ${s.name} hoy", Genre.list(Kind.Series, "en", code), true) }
        }
        for ((label, c) in s.lists) row(c.id) { CatalogRow(label, c) }
        if (code != null) {
            val l = mutableListOf(Genre.Row("Novedades en películas", Genre.list(Kind.Movie, "nuevo", on = code)), Genre.Row("Novedades en series", Genre.list(Kind.Series, "nuevo", on = code)), Genre.Row("Películas aclamadas por la crítica", Genre.list(Kind.Movie, "crit", on = code)), Genre.Row("Series aclamadas por la crítica", Genre.list(Kind.Series, "crit", on = code)))
            Categories.order(app.forYou.taste, app.day, code).forEachIndexed { i, r -> l.add(minOf(i * 2, l.size), r) }
            for (r in l) row(r.catalog.id) { CatalogRow(r.name, r.catalog, least = 5, used = used) }
        } else {
            // "Lo Más Nuevo" junta todas las plataformas: sus filas salen de lo que ya se bajó
            for ((n, l) in listOf("Películas" to pool.value.filter { it.kind == Kind.Movie }, "Series" to pool.value.filter { it.kind == Kind.Series }, "Mejor calificadas" to pool.value.filter { (it.rating?.toDoubleOrNull() ?: 0.0).let { r -> r >= 7.5 && r < 10 } }.sortedByDescending { it.rating!!.toDouble() })) if (l.size >= 4) row(n) { TitleRow(n, l.take(30)) }
        }
    }
}

// Géneros

private val TONES = mapOf("accion" to (0xFFFFB36B to 0xFFE2412E), "comedia" to (0xFF7DE8FF to 0xFF7CD85A), "drama" to (0xFFD9CDB8 to 0xFF3E8FE0), "terror" to (0xFFFF8A7A to 0xFF9E1230), "scifi" to (0xFF7FE3FF to 0xFF4B5BEF), "romance" to (0xFFFFC2D6 to 0xFFE8507F),
    "suspenso" to (0xFFB9D3E6 to 0xFF2F7C8F), "animacion" to (0xFFFFE07A to 0xFFF07F2D), "anime" to (0xFFFF9DF0 to 0xFF6A35E8), "fantasia" to (0xFF8FF0E4 to 0xFFF08A4B), "crimen" to (0xFFF2C46D to 0xFF8C3B2A), "aventura" to (0xFFB5EE8E to 0xFF1F9A7A), "familia" to (0xFFFFD98A to 0xFF4FB6E8),
    "documentales" to (0xFFCDE9C4 to 0xFF3C8C6B), "coreanas" to (0xFFFFB8C9 to 0xFF5B6FE6), "mexicanas" to (0xFFFFC46B to 0xFFD8366E), "independiente" to (0xFFA9C0FF to 0xFFD9705C), "reality" to (0xFFFFF08A to 0xFFE8478F), "historia" to (0xFFE9D2A6 to 0xFF9A6A35), "guerra" to (0xFFC9CFAE to 0xFF5F6B3A), "musica" to (0xFFF3A6FF to 0xFF3F63F0), "western" to (0xFFFFD08A to 0xFFB5532A))
private val GRAY = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f); this[0, 4] = 50f; this[1, 4] = 50f; this[2, 4] = 50f })
@Composable
private fun GenreArt(g: Genre, wide: Boolean, modifier: Modifier) {
    val app = LocalApp.current; val (a, b) = TONES[g.id] ?: (0xFFC9D2E8 to 0xFF5A6A9A); LaunchedEffect(g.id, app.day) { app.loadArt(g) }
    val l = listOf(Color(a), Color(b))
    Box(modifier.graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.background(Brush.verticalGradient(l))) {
        Picture(sized(app.art[g.id]?.image, if (wide) "w1280" else "w300"), Modifier.fillMaxSize(), filter = GRAY)
        androidx.compose.foundation.Canvas(Modifier.fillMaxSize()) { val s = if (wide) Brush.horizontalGradient(l) else Brush.verticalGradient(l); drawRect(s, blendMode = BlendMode.Multiply); drawRect(s, alpha = 0.16f, blendMode = BlendMode.Screen) }
    }
}
@Composable
private fun GenreCard(g: Genre, key: String, modifier: Modifier, first: Boolean = false) { val nav = LocalNav.current
    Tap(key, { nav.push(Route.OneGenre(g)) }, modifier, RoundedCornerShape(16.dp), first = first, label = g.name) {
        GenreArt(g, false, Modifier.fillMaxSize()); Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.5f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.62f)))); Words(g.name, 15.sp, FontWeight.SemiBold, modifier = Modifier.align(Alignment.BottomStart).padding(11.dp), lines = 2)
    } }
@Composable fun GenreRow() = Column(Modifier.padding(bottom = 14.dp)) { Heading("Buscar por género"); Strip { items(Genre.all.size) { GenreCard(Genre.all[it], "genero/${Genre.all[it].id}", Modifier.width(POSTER).aspectRatio(2f / 3f)) } } }

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Grid(columns: Int, top: (@Composable () -> Unit)? = null, content: LazyGridScope.() -> Unit) = CompositionLocalProvider(LocalBringIntoViewSpec provides remember { Middle }) {
    val state = rememberLazyGridState(); val page = LocalPage.current; val high = remember { derivedStateOf { state.firstVisibleItemIndex == 0 && state.firstVisibleItemScrollOffset < 60 } }; LaunchedEffect(high.value) { page.atTop = high.value }
    LazyVerticalGrid(GridCells.Fixed(columns), Modifier.fillMaxSize(), state, contentPadding = PaddingValues(EDGE, if (page.route is Route.Section) 80.dp else 26.dp, RIGHT, 60.dp), verticalArrangement = Arrangement.spacedBy(18.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) { top?.let { item(span = { GridItemSpan(maxLineSpan) }) { it() } }; content() }
}
@OptIn(ExperimentalFoundationApi::class)
private object Middle : androidx.compose.foundation.gestures.BringIntoViewSpec { override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = offset - (containerSize - size) * 0.45f }

@Composable fun Genres() = Grid(6) { items(Genre.all.size) { GenreCard(Genre.all[it], Genre.all[it].id, Modifier.fillMaxWidth().aspectRatio(2f / 2.7f), it == 0) } }
@Composable
fun OneGenre(g: Genre) = Rows {
    row("titulo", true) { Box(Modifier.fillMaxWidth().height(170.dp), Alignment.Center) { GenreArt(g, true, Modifier.fillMaxSize()); Box(Modifier.matchParentSize().background(Brush.verticalGradient(0.5f to Color.Transparent, 1f to Ink))); Words(g.name, 44.sp, FontWeight.Bold) } }
    g.rows.forEachIndexed { i, r -> row(r.catalog.id) { if (i == 0) FirstRow { CatalogRow(r.name, r.catalog, r.ranked) } else CatalogRow(r.name, r.catalog, r.ranked) } }
}
/** Al llegar, el foco entra a esta fila en cuanto tenga algo. */
@Composable
fun FirstRow(content: @Composable () -> Unit) {
    val page = LocalPage.current; val f = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (page.last == null) for (n in 0..60) { delay(150); if (page.last != null || runCatching { f.requestFocus() }.getOrDefault(false)) break } }
    Box(Modifier.focusRequester(f).focusGroup()) { content() }
}


/** Una lista completa que va pidiendo más conforme bajas. */
@Composable
fun AllOf(name: String, c: Catalog) {
    val app = LocalApp.current; val page = LocalPage.current; val l = page.keep("lista") { mutableStateListOf<Title>() }; val skip = page.keep("salto") { mutableIntStateOf(0) }; var busy by remember { mutableStateOf(false) }; val done = page.keep("fin") { mutableStateOf(false) }; var problem by remember { mutableStateOf<String?>(null) }; var need by remember { mutableIntStateOf(0) }
    LaunchedEffect(need) {
        if (busy || done.value || (need == 0 && l.isNotEmpty())) return@LaunchedEffect
        busy = true; problem = null
        try { val p = if (skip.intValue == 0) app.titles(c) else app.sourceOf(c).titles(c, skip.intValue); val fresh = p.filter { t -> l.none { it.id == t.id } }; l += fresh; skip.intValue += 40; done.value = fresh.isEmpty() } catch (e: Trouble) { problem = e.message } finally { busy = false }
    }
    Grid(6, { Words(name, 28.sp, FontWeight.Bold) }) {
        items(l.size, key = { l[it].id }) { i -> Poster(l[i], l[i].id, Modifier.fillMaxWidth(), first = i == 0, onFocus = { if (it && i > l.size - 13) need++ }) }
        if (busy) item(span = { GridItemSpan(maxLineSpan) }) { Box(Modifier.fillMaxWidth().padding(20.dp), Alignment.Center) { Spinner() } }
        problem?.let { t -> item(span = { GridItemSpan(maxLineSpan) }) { Problem(t, first = l.isEmpty()) { need++ } } }
        if (done.value && l.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Words("No hay nada en esta lista por ahora.", 16.sp, color = Soft) }
    }
}

@Composable
fun MyList() {
    val app = LocalApp.current; val l = app.library.liked
    Grid(6) {
        if (l.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Words("Aquí aparece todo lo que marques con el corazón.", 16.sp, color = Soft) }
        items(l.size, key = { l[it].id }) { i -> Poster(l[i], l[i].id, Modifier.fillMaxWidth(), first = i == 0) }
    }
}

// Buscar

@Composable
fun Search() {
    val app = LocalApp.current; val page = LocalPage.current; val text = page.keep("texto") { mutableStateOf("") }; val found = page.keep("hallado") { mutableStateOf<Found?>(null) }; var busy by remember { mutableStateOf(false) }; var problem by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(text.value) {
        val q = text.value.trim(); if (q.length < 2) { found.value = null; busy = false; return@LaunchedEffect }
        if (page.kept["ultimo"] == q) return@LaunchedEffect
        delay(450); busy = true; problem = null
        try { found.value = app.addon.find(q); page.kept["ultimo"] = q } catch (e: Trouble) { problem = e.message } finally { busy = false }
    }
    val head = remember { FocusRequester() } // del buscador se baja al primer resultado, no al de en medio
    Grid(6, { Column(verticalArrangement = Arrangement.spacedBy(14.dp)) { Field(text.value, "Buscar por título, actor o director", down = head.takeIf { found.value?.isEmpty == false }) { text.value = it }; problem?.let { Words(it, 14.sp, color = Coral) }; if (busy) Spinner(size = 26.dp) else if (found.value?.isEmpty == true) Words("No encontré nada con “${text.value.trim()}”.", 16.sp, color = Soft) else if (found.value == null) Words("Géneros", 18.sp, FontWeight.Bold) } }) {
        val l = found.value; if (l == null) { items(Genre.all.size) { GenreCard(Genre.all[it], "g/${Genre.all[it].id}", Modifier.fillMaxWidth().aspectRatio(2f / 2.7f)) }; return@Grid }
        items(l.titles.size, key = { "${l.titles[it].kind}${l.titles[it].id}" }) { Poster(l.titles[it], l.titles[it].id, if (it == 0) Modifier.fillMaxWidth().focusRequester(head) else Modifier.fillMaxWidth()) }
        // Las personas van hasta abajo y corren de orilla a orilla, como cualquier fila
        if (l.people.isNotEmpty()) item("personas ${page.kept["ultimo"]}", { GridItemSpan(maxLineSpan) }) { Column(Modifier.layout { m, c -> val a = EDGE.roundToPx(); val w = c.maxWidth + a + RIGHT.roundToPx(); val x = m.measure(c.copy(minWidth = w, maxWidth = w)); layout(c.maxWidth, x.height) { x.place(-a, 0) } }) { Faces("persona", "Personas", l.people, head.takeIf { l.titles.isEmpty() }) } }
    }
}
/** Al picarlo se abre el teclado de la tele, que también tiene dictado. */
@Composable
fun Field(value: String, hint: String, icon: ImageVector = Icons.Rounded.Search, first: Boolean = true, type: KeyboardType? = null, id: String = "campo", words: Boolean = false, down: FocusRequester? = null, set: (String) -> Unit) {
    val secret = type == KeyboardType.Password
    val page = LocalPage.current; val box = remember { FocusRequester() }; val field = remember { FocusRequester() }; val keys = LocalSoftwareKeyboardController.current; var typing by remember { mutableStateOf(false) }; val focus = LocalFocusManager.current
    LaunchedEffect(typing) { if (typing) { field.requestFocus(); keys?.show() } }
    Box(Modifier.fillMaxWidth()) {
        Tap(id, { typing = true }, Modifier.fillMaxWidth().then(if (down != null) Modifier.focusProperties { this.down = down } else Modifier), CircleShape, 1.01f, first = first, requester = box) { on ->
            Row(Modifier.fillMaxWidth().background(if (on) Color.White.copy(alpha = 0.2f) else Dim).padding(horizontal = 20.dp, vertical = 13.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Glyph(icon, 22.dp); if (!typing) Words(if (secret) "•".repeat(value.length).ifEmpty { hint } else value.ifEmpty { hint }, 17.sp, FontWeight.Medium, if (value.isEmpty()) Soft else Color.White, lines = 1) else Spacer(Modifier.height(22.dp)) }
        }
        if (typing) BasicTextField(value, set, Modifier.fillMaxWidth().padding(start = 54.dp, end = 20.dp, top = 13.dp).focusRequester(field)
            .onPreviewKeyEvent { if (it.key == Key.DirectionDown && it.type == KeyEventType.KeyDown) { typing = false; keys?.hide(); box.requestFocus(); focus.moveFocus(androidx.compose.ui.focus.FocusDirection.Down); true } else if (it.key == Key.Back && it.type == KeyEventType.KeyUp) { typing = false; keys?.hide(); box.requestFocus(); true } else false },
            textStyle = TextStyle(Color.White, 17.sp, FontWeight.Medium, fontFamily = Inter), singleLine = true, cursorBrush = SolidColor(Coral), keyboardOptions = KeyboardOptions(if (words) KeyboardCapitalization.Words else KeyboardCapitalization.None, if (type == null || words) null else false, type ?: KeyboardType.Text, if (type == null) ImeAction.Search else ImeAction.Done), visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None, keyboardActions = KeyboardActions { typing = false; keys?.hide(); box.requestFocus(); focus.moveFocus(androidx.compose.ui.focus.FocusDirection.Down) })
    }
}

// Gustos

@Composable
fun Tastes() {
    val app = LocalApp.current; val nav = LocalNav.current; val page = LocalPage.current; val l = page.keep("lista") { mutableStateOf<List<Title>>(emptyList()) }; val on = page.keep("escogidos") { mutableStateMapOf<String, Title>().apply { app.tastes.forEach { put(it.id, it) } } }; var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }
    val text = page.keep("texto") { mutableStateOf("") }; val found = page.keep("hallado") { mutableStateOf<List<Title>?>(null) }; var busy by remember { mutableStateOf(false) }
    LaunchedEffect(text.value) { val q = text.value.trim(); if (q.length < 2) { found.value = null; busy = false; page.kept.remove("ultimo"); return@LaunchedEffect }; if (page.kept["ultimo"] == q) return@LaunchedEffect; delay(450); busy = true; try { found.value = Addon.standard.search(q); page.kept["ultimo"] = q } catch (_: Trouble) {} finally { busy = false } }
    LaunchedEffect(round) { problem = null; if (l.value.isEmpty()) try { l.value = (app.tastes + Addon.standard.wellKnown()).distinctBy { it.id } } catch (e: Trouble) { problem = e.message } }
    Grid(7, { Column { Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Words("¿Qué te gusta?", 28.sp, FontWeight.Bold); Words("Escoge hasta 20. Entre más escojas, mejor le atina.", 14.sp, color = Soft) }; Pill("listo", "Listo (${on.size})", strong = true) { app.save(on.values.toList()); nav.pop() } }
        Spacer(Modifier.height(16.dp)); Field(text.value, "Buscar películas y series", first = false) { text.value = it }; if (busy) Spinner(size = 26.dp) else if (found.value?.isEmpty() == true) Words("No encontré nada con “${text.value.trim()}”.", 16.sp, color = Soft) } }) {
        problem?.let { item(span = { GridItemSpan(maxLineSpan) }) { Problem(it, first = true) { round++ } } }
        val shown = found.value ?: l.value
        items(shown.size, key = { shown[it].id }) { i -> val t = shown[i]; val yes = t.id in on
            Box { Poster(t, t.id, Modifier.fillMaxWidth(), first = i == 0 && found.value == null) { if (yes) on.remove(t.id) else if (on.size < 20) on[t.id] = t }
                if (yes) Box(Modifier.matchParentSize().clip(RoundedCornerShape(12.dp)).background(Color.Black.copy(alpha = 0.45f)).border(3.dp, Coral, RoundedCornerShape(12.dp)), Alignment.Center) { Glyph(Icons.Rounded.Favorite, 34.dp, Coral) } }
        }
    }
}

// Ajustes

@Composable
fun Settings() {
    val app = LocalApp.current; val nav = LocalNav.current; val scope = rememberCoroutineScope(); var ask by remember { mutableStateOf<String?>(null) }; var link by remember { mutableStateOf(false) }
    @Composable fun line(key: String, name: String, value: String = "", first: Boolean = false, click: () -> Unit) = Tap(key, click, Modifier.width(620.dp), RoundedCornerShape(14.dp), 1.02f, false, first) { on ->
        Row(Modifier.fillMaxWidth().background(if (on) Color.White else Color.White.copy(alpha = 0.07f)).padding(horizontal = 20.dp, vertical = 14.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) { Words(name, 15.sp, FontWeight.SemiBold, if (on) Ink else Color.White); Words(value, 14.sp, color = if (on) Ink.copy(alpha = 0.7f) else Soft, lines = 1) }
    }
    Rows {
        row("ajustes", true) { Column(Modifier.padding(start = EDGE, top = 80.dp), Arrangement.spacedBy(9.dp)) {
            app.profile?.let { p -> Row(Modifier.padding(bottom = 8.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) { Avatar(p, 54.dp); Column { Words(p.name, 18.sp, FontWeight.Bold); Words(app.email ?: "", 13.sp, color = Soft) } } }
            line("audio", "Audio que se pone solo", app.speech.label, true) { app.prefer(Speech.entries[(app.speech.ordinal + 1) % 3]) }
            if (app.profile != null) { line("perfil", "Cambiar de perfil") { app.switchProfile() }; line("gustos", "Lo que me gusta", "${app.tastes.size}") { nav.push(Route.Tastes) } }
            var row by remember { mutableStateOf(app.homeRow) }; line("inicio", "Seguir viendo en el inicio de la TV", if (row) "Sí" else "No") { row = !row; app.homeRow = row }
            line("sync", "Sincronizar ahora", app.syncProblem ?: "") { scope.launch { app.sync() } }
            line("addon", "Addon", if (app.manifest?.hasStreams == true) "${app.manifest?.name}, listo para reproducir" else "Solo catálogos: falta tu link") { link = true }
            if (app.source == AppModel.Source.Own) line("quitar", "Quitar mi link de esta TV") { ask = "link" }
            if (app.email != null) line("salir", "Cerrar sesión") { scope.launch { if (!app.signOut(false)) ask = "salir" } } else line("entrar", "Entrar con mi teléfono") { app.leaveGuest() }
            Words("Luneta ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", 12.sp, color = Soft, modifier = Modifier.padding(top = 8.dp))
        } }
    }
    when (ask) {
        "link" -> Sheet("¿Quitar tu link?", { ask = null }, "Se quita de tu cuenta y de todos tus aparatos. Se quedan los catálogos.") { Pill("si", "Quitar", Modifier.fillMaxWidth()) { app.disconnect(); ask = null }; Pill("no", "Cancelar", Modifier.fillMaxWidth(), first = true) { ask = null } }
        "salir" -> Sheet("Hay cambios sin subir", { ask = null }, "No hay conexión con tu cuenta. Si sales ahora se pierde lo último que guardaste en esta TV.") { Pill("si", "Salir de todos modos", Modifier.fillMaxWidth()) { ask = null; scope.launch { app.signOut(true) } }; Pill("no", "Cancelar", Modifier.fillMaxWidth(), first = true) { ask = null } }
    }
    if (link) Sheet("Tu link", { link = false }, "Pégalo una sola vez con tu misma cuenta en tu teléfono o en tu-luneta.example.com, en Ajustes. Llega solo a esta TV al abrir Luneta.") { Pill("ya", "Entendido", Modifier.fillMaxWidth(), first = true) { link = false } }
}

/** Una pregunta o un menú encima de la pantalla. */
@Composable
fun Sheet(title: String, close: () -> Unit, text: String? = null, width: Dp = 420.dp, content: @Composable ColumnScope.() -> Unit) {
    // El menú se abre con OK todavía apretado: hasta que se suelte y se vuelva a picar, OK no escoge nada
    val back = LocalPage.current; val fresh = remember { booleanArrayOf(false) }
    androidx.compose.ui.window.Dialog(close, androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) {
        CompositionLocalProvider(LocalPage provides remember { Page(back.route) }) {
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.6f)).onPreviewKeyEvent {
                if (it.type == KeyEventType.KeyDown && it.nativeKeyEvent.repeatCount == 0) fresh[0] = true; !fresh[0] && it.key in listOf(Key.DirectionCenter, Key.Enter, Key.NumPadEnter)
            }, Alignment.Center) {
                Column(Modifier.width(width).clip(RoundedCornerShape(26.dp)).background(Color(0xFF1B1E2B)).padding(26.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) { Words(title, 20.sp, FontWeight.Bold, align = TextAlign.Center, lines = 2); text?.let { Words(it, 14.sp, color = Soft, align = TextAlign.Center) }; Spacer(Modifier.height(2.dp)); content() }
            }
        }
    }
}
