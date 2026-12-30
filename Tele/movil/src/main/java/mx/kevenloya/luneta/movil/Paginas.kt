package mx.kevenloya.luneta.movil

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate
import java.time.Period
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

/** Color de la tarjeta de cada sección. */
fun shade(name: String) = Color(when (name) { Shelf.NEWEST -> 0xFF047F5E; "Netflix" -> 0xFFD0000B; "Disney+" -> 0xFF001CA8; "HBO Max" -> 0xFF5A00BA; "Prime Video" -> 0xFF009BCF; "Paramount+" -> 0xFF003FE8; "ViX" -> 0xFFFA4600; "Crunchyroll" -> 0xFFFF6F00; "Apple TV+" -> 0xFF383A48; else -> 0xFF4A4D5C })
fun lowerFirst(s: String) = s.replaceFirstChar { it.lowercase(Locale("es", "MX")) }

@Composable
fun BigTitle(t: String, modifier: Modifier = Modifier) = Words(t, if (LocalLook.current.wide) 40.sp else 34.sp, FontWeight.Bold, modifier = modifier.semantics { heading() }, height = 1.15f)
/** El lugar de la barra de arriba en las pantallas principales. */
val mainTop: Dp @Composable get() = statusTop + if (LocalLook.current.wide) 68.dp else 8.dp
/** La flecha para regresar, y lo que vaya a la derecha. */
@Composable
fun BoxScope.BackBar(title: String? = null, end: (@Composable () -> Unit)? = null) {
    val nav = LocalNav.current
    Box(Modifier.align(Alignment.TopCenter).fillMaxWidth().statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 8.dp).height(44.dp)) {
        if (nav.stack.size > 1) RoundGlass(Icons.Rounded.ChevronLeft, "Regresar", Modifier.align(Alignment.CenterStart)) { nav.pop() }
        if (title != null) Words(title, 17.sp, FontWeight.SemiBold, modifier = Modifier.align(Alignment.Center).padding(horizontal = 60.dp), lines = 1); Box(Modifier.align(Alignment.CenterEnd)) { end?.invoke() }
    }
}

// Catálogos

@Composable
fun CatalogsPage() {
    val app = LocalApp.current; val look = LocalLook.current; val nav = LocalNav.current; val page = LocalPage.current; val shelves = app.manifest?.shelves ?: emptyList(); val scope = rememberCoroutineScope()
    LaunchedEffect(shelves.size, app.day) { app.loadManifest(); app.loadCovers(shelves) }
    val side = if (look.wide) look.margin else 16.dp; val gap = if (look.wide) 18.dp else 12.dp; val width = LocalConfiguration.current.screenWidthDp; val columns = maxOf(2, ((width - side.value * 2 + gap.value) / ((if (look.wide) 230 else 150) + gap.value)).toInt())
    LazyVerticalGrid(GridCells.Fixed(if (look.wide) minOf(columns, 5) else columns), Modifier.fillMaxSize().drawBehind {
        // Luz suave detrás de la pantalla, que se apaga hacia abajo
        val h = 620.dp.toPx(); val r = 460.dp.toPx()
        drawRect(Brush.radialGradient(listOf(Color(0x99402E8F), Color.Transparent), Offset.Zero, r)); drawRect(Brush.radialGradient(listOf(Color(0x800D527A), Color.Transparent), Offset(size.width, h * 0.1f), r)); drawRect(Brush.radialGradient(listOf(Color(0x40611F73), Color.Transparent), Offset(size.width * 0.55f, h * 0.62f), r * 0.8f))
    }, page.grid, PaddingValues(start = side, end = side, top = mainTop, bottom = bottomRoom), horizontalArrangement = Arrangement.spacedBy(gap), verticalArrangement = Arrangement.spacedBy(gap)) {
        item("titulo", { GridItemSpan(maxLineSpan) }) { BigTitle("Catálogos", Modifier.padding(start = if (look.wide) 0.dp else 4.dp, bottom = 2.dp)) }
        app.manifestError?.let { e -> item("falla", { GridItemSpan(maxLineSpan) }) { Problem(e) { scope.launch { app.loadManifest(true) } } } }
        shelves.firstOrNull { it.isNewest }?.let { s -> item(s.name, { GridItemSpan(maxLineSpan) }) { Tile(s, true) { nav.push(Route.OfShelf(s)) } } }
        items(shelves.filter { !it.isNewest }, { it.name }) { s -> Tile(s) { nav.push(Route.OfShelf(s)) } }
    }
    Box(Modifier.fillMaxSize()) { StatusShade() }
}
/** Una escena de algo que se está viendo ahí, con el color de la plataforma subiendo desde abajo. Cambia cada día. */
@Composable
private fun Tile(s: Shelf, wide: Boolean = false, open: () -> Unit) {
    val app = LocalApp.current; val look = LocalLook.current; val tint = shade(s.name); val cover = app.covers[s.name]; val shape = RoundedCornerShape(if (wide) 28.dp else 24.dp)
    Box(Modifier.fillMaxWidth().aspectRatio(if (wide) (if (look.wide) 3.4f else 1.78f) else if (look.wide) 1.5f else 1.12f).tap(s.name, onClick = open).clip(shape).background(Brush.linearGradient(listOf(tint.copy(alpha = 0.75f), tint))).border(0.7.dp, Color.White.copy(alpha = 0.16f), shape)) {
        if (cover != null) Photo(sized(cover.image, if (wide) "w1280" else "w780"), Modifier.matchParentSize())
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(0.3f to tint.copy(alpha = 0f), 0.74f to tint.copy(alpha = 0.78f), 1f to tint)))
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(0.5f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.5f))))
        Column(Modifier.align(Alignment.BottomStart).padding(horizontal = if (wide) 20.dp else 15.dp).padding(bottom = if (wide) 18.dp else 13.dp), Arrangement.spacedBy(2.dp)) {
            Words(if (wide) "Lo más nuevo" else s.name, if (wide) (if (look.wide) 46.sp else 32.sp) else if (look.wide) 28.sp else 23.sp, FontWeight.Bold, lines = 1, fit = true, height = 1.1f)
            (if (wide) "Estrenos de todas las plataformas" else cover?.title)?.let { Words(it, if (wide) 15.sp else 13.sp, FontWeight.Medium, Color.White.copy(alpha = 0.82f), lines = 1) }
        }
    }
}

/** Una plataforma abierta: igual que Inicio, pero solo con lo suyo. */
@Composable
fun ShelfPage(s: Shelf) {
    val app = LocalApp.current; val look = LocalLook.current; val nav = LocalNav.current; val page = LocalPage.current; val code = if (s.isNewest) null else s.code
    val heroes = page.keep("portadas") { mutableStateOf<List<Title>>(emptyList()) }; val pool = page.keep("lista") { mutableStateOf<List<Title>>(emptyList()) }; val mine = page.keep("mio") { mutableStateOf(ForYou()) }; val used = page.keep("usados") { Used() }; var failed by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }
    LaunchedEffect(s.name, round) {
        if (pool.value.isNotEmpty()) return@LaunchedEffect; failed = null; val main = s.lists.lastOrNull()?.second ?: return@LaunchedEffect
        try {
            val first = app.titles(main); heroes.value = first.filter { it.background != null }.take(10).ifEmpty { first.take(1) }
            suspend fun more(n: Int) = try { app.addon.titles(main, n) } catch (e: Trouble) { emptyList() }
            pool.value = (more(40) + more(80) + (try { app.titles(s.lists[0].second) } catch (e: Trouble) { emptyList() }) + first).distinctBy { it.id }
        } catch (e: Trouble) { failed = e.message }
    }
    LaunchedEffect(app.tastes) { launch { app.learnPlatforms() }; if (code != null) { mine.value = app.forYouOn(code); used.keep("para ti", mine.value.mixed.take(16)) } }
    fun here(t: Title) = (s.code != null && s.code!! in app.platforms(t)) || pool.value.any { it.id == t.id }
    // Novedades, aclamadas y categorías de esta plataforma; primero las que más van contigo
    val cats = remember(code, app.forYou.taste) { if (code == null) emptyList() else {
        val l = mutableListOf(Genre.Row("Novedades en películas", Genre.list(Kind.Movie, "nuevo", on = code)), Genre.Row("Novedades en series", Genre.list(Kind.Series, "nuevo", on = code)), Genre.Row("Películas aclamadas por la crítica", Genre.list(Kind.Movie, "crit", on = code)), Genre.Row("Series aclamadas por la crítica", Genre.list(Kind.Series, "crit", on = code)))
        Categories.order(app.forYou.taste, app.day, code).forEachIndexed { i, r -> l.add(minOf(i * 2, l.size), r) }; l } }
    LazyColumn(Modifier.fillMaxSize(), page.list, PaddingValues(bottom = bottomRoom), verticalArrangement = Arrangement.spacedBy(look.rows)) {
        item("portada") { Box { HeroCarousel(heroes.value, page.list)
            Box(Modifier.padding(start = if (look.wide) look.margin else if (nav.stack.size > 1) 74.dp else 20.dp, end = 20.dp, top = statusTop + if (look.wide) 66.dp else 8.dp).height(44.dp), Alignment.CenterStart) { Words(s.name, 32.sp, FontWeight.Bold, lines = 1, fit = true, modifier = Modifier.semantics { heading() }) } } }
        failed?.let { e -> if (heroes.value.isEmpty()) item("falla") { Problem(e) { round++ } } }
        if (app.library.continueWatching.any { here(it.title) }) item("seguir") { ContinueRow(::here) }
        if (code != null) {
            if (!mine.value.isEmpty) item("para ti") { Section("Para ti", mine.value.mixed) }
            for (k in listOf(Kind.Movie, Kind.Series)) item("top$k") { CatalogRow("Top 10 ${if (k == Kind.Movie) "películas" else "series"} en ${s.name} hoy", Genre.list(k, "en", code), true) }
        }
        s.lists.forEachIndexed { i, (name, c) -> item("lista-$name") { CatalogRow(name, c, open = Route.Grid(s, i)) } }
        if (code != null) for (r in cats) item(r.catalog.id) { CatalogRow(r.name, r.catalog, used = used, least = 5, open = Route.All("${s.name}: ${lowerFirst(r.name)}", r.catalog)) }
        else {
            fun score(t: Title) = t.rating?.toDoubleOrNull() ?: 0.0
            val p = pool.value
            for ((n, l) in listOf("Películas" to p.filter { it.kind == Kind.Movie }, "Series" to p.filter { it.kind == Kind.Series }, "Mejor calificadas" to p.filter { score(it) >= 7.5 && score(it) < 10 }.sortedByDescending(::score))) if (l.size >= 4) item("mas-$n") { Section(n, l.take(30)) } }
    }
    Box(Modifier.fillMaxSize()) { StatusShade(); val gone by remember { derivedStateOf { page.list.firstVisibleItemIndex > 0 } }; BackBar(if (gone && !look.wide) s.name else null) }
}

// Cuadrículas que van pidiendo más conforme bajas

private class More { var l by mutableStateOf<List<Title>>(emptyList()); var skip = 0; var done by mutableStateOf(false); var error by mutableStateOf<String?>(null) }
@Composable
private fun CatalogGrid(c: Catalog, top: Dp, tint: Color? = null, bar: @Composable BoxScope.() -> Unit, head: @Composable () -> Unit) {
    val app = LocalApp.current; val look = LocalLook.current; val page = LocalPage.current; val m = page.keep("mas/${c.id}") { More() }; var round by remember { mutableIntStateOf(0) }
    val near by remember(c.id) { derivedStateOf { val i = page.grid.layoutInfo; (i.visibleItemsInfo.lastOrNull()?.index ?: 0) >= i.totalItemsCount - 9 } }
    LaunchedEffect(c.id, near, m.l.size, round) {
        if (m.done || !(near || m.l.isEmpty())) return@LaunchedEffect; m.error = null
        try { val p = if (m.skip == 0) app.titles(c) else app.sourceOf(c).titles(c, m.skip); val known = m.l.map { it.id }.toSet(); val fresh = p.filter { it.id !in known }; m.skip += 40; m.done = fresh.isEmpty(); m.l = m.l + fresh } catch (e: Trouble) { m.error = e.message }
    }
    Box(Modifier.fillMaxSize().then(if (tint != null) Modifier.background(Brush.verticalGradient(listOf(tint.copy(alpha = 0.7f), Ink), endY = 1100f)) else Modifier)) {
        LazyVerticalGrid(look.cells, Modifier.fillMaxSize(), page.grid, PaddingValues(start = look.margin, end = look.margin, top = top, bottom = bottomRoom), horizontalArrangement = Arrangement.spacedBy(look.between), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item("arriba", { GridItemSpan(maxLineSpan) }) { Column(Modifier.padding(bottom = 6.dp), Arrangement.spacedBy(18.dp)) { head() } }
            items(m.l, { it.id }) { PosterLink(it, radius = 18.dp) }
            item("abajo", { GridItemSpan(maxLineSpan) }) { val e = m.error; if (e != null) Problem(e) { round++ } else if (!m.done) Loading() else if (m.l.isEmpty()) Words("No hay nada en esta lista por ahora.", 16.sp, color = Soft, align = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 40.dp)) }
        }
        StatusShade(); bar()
    }
}
private val barTop: Dp @Composable get() = statusTop + 64.dp
@Composable
fun ListPage(name: String, c: Catalog) = CatalogGrid(c, barTop, bar = { BackBar() }) { Words(name, 28.sp, FontWeight.Bold, modifier = Modifier.semantics { heading() }, height = 1.15f) }
@Composable
fun GridPage(s: Shelf, first: Int) { val page = LocalPage.current; var pick by page.keep("orden") { mutableIntStateOf(first) }
    key(pick) { CatalogGrid(s.lists[pick].second, barTop, shade(s.name), { BackBar() }) { Words(s.name, 34.sp, FontWeight.Bold, modifier = Modifier.semantics { heading() }); if (s.lists.size > 1) Segments(s.lists.map { it.first }, pick) { pick = it } } } }

// Mi lista

@Composable
fun MyListPage() {
    val app = LocalApp.current; val look = LocalLook.current; val page = LocalPage.current; var kind by page.keep("tipo") { mutableStateOf<Kind?>(null) }; var removed by remember { mutableStateOf<Title?>(null) }; val shown = app.library.liked.filter { kind == null || it.kind == kind }
    LaunchedEffect(removed) { if (removed != null) { delay(5000); removed = null } }
    Box(Modifier.fillMaxSize()) {
        LazyVerticalGrid(look.cells, Modifier.fillMaxSize(), page.grid, PaddingValues(start = look.margin, end = look.margin, top = mainTop, bottom = bottomRoom), horizontalArrangement = Arrangement.spacedBy(look.between), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item("titulo", { GridItemSpan(maxLineSpan) }) { Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Words("Mi lista", 32.sp, FontWeight.Bold, modifier = Modifier.semantics { heading() })
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for ((t, k) in listOf("Todo" to null, "Películas" to Kind.Movie, "Series" to Kind.Series)) { val on = kind == k; Box(Modifier.height(44.dp).tap(t, chosen = on) { kind = k }.clip(CircleShape).background(if (on) Color.White else Color.White.copy(alpha = 0.13f)).padding(horizontal = 18.dp), Alignment.Center) { Words(t, 15.sp, FontWeight.SemiBold, if (on) Ink else Color.White) } } }
            } }
            if (shown.isEmpty()) item("nada", { GridItemSpan(maxLineSpan) }) { Column(Modifier.fillMaxWidth().padding(top = 110.dp, start = 24.dp, end = 24.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) { Glyph(Icons.Rounded.Favorite, 48.dp, Coral); Words("Aquí va lo que te gusta", 21.sp, FontWeight.Bold); Words("Toca el corazón en cualquier película o serie y la encuentras aquí.", 16.sp, color = Soft, align = TextAlign.Center) } }
            items(shown, { it.id }) { t -> Box(Modifier.animateItem()) { PosterLink(t, radius = 18.dp); RoundGlass(Icons.Rounded.Favorite, "Quitar ${t.name} de Mi lista", Modifier.align(Alignment.TopEnd).padding(8.dp), color = Coral, size = 40.dp) { app.toggleLike(t); removed = t } } }
        }
        StatusShade(); var last by remember { mutableStateOf<Title?>(null) }; if (removed != null) last = removed
        AnimatedVisibility(removed != null, Modifier.align(Alignment.BottomCenter).padding(bottom = bottomRoom - 8.dp, start = 20.dp, end = 20.dp), enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
            Row(Modifier.widthIn(max = 480.dp).fillMaxWidth().height(54.dp).clip(CircleShape).background(Color(0xF22A2C38)).padding(start = 18.dp, end = 6.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) { Words("Quitada de Mi lista", 15.sp); TextTap("Deshacer", size = 15.sp, color = Coral) { last?.let(app::restoreLike); removed = null } }
        }
    }
}

// Buscar

@Composable
fun SearchPage() {
    val app = LocalApp.current; val look = LocalLook.current; val home = LocalHome.current; val page = LocalPage.current; val q = home.query.trim(); val found = page.keep("resultados") { mutableStateOf(Found()) }; val asked = page.keep("busqueda") { mutableStateOf("") }; var error by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }; val nav = LocalNav.current
    LaunchedEffect(q, round) {
        error = null; if (q.length < 2) { found.value = Found(); asked.value = ""; return@LaunchedEffect }; if (asked.value == q) return@LaunchedEffect
        delay(350) // espera a que termines de escribir
        try { found.value = app.addon.find(q); asked.value = q } catch (e: Trouble) { found.value = Found(); error = e.message }
    }
    val idle = q.length < 2; val gap = if (idle) look.gap else look.between
    LazyVerticalGrid(if (idle) GridCells.Adaptive(if (look.wide) 200.dp else 150.dp) else look.cells, Modifier.fillMaxSize(), page.grid, PaddingValues(start = look.margin, end = look.margin, top = mainTop, bottom = bottomRoom), horizontalArrangement = Arrangement.spacedBy(gap), verticalArrangement = Arrangement.spacedBy(if (idle) gap else 16.dp)) {
        item("titulo", { GridItemSpan(maxLineSpan) }) { Column(Modifier.padding(bottom = 4.dp), Arrangement.spacedBy(18.dp)) { BigTitle("Buscar"); if (look.wide) SearchField(home, 52.dp); if (idle) Words("Géneros", 22.sp, FontWeight.Bold, modifier = Modifier.semantics { heading() }) } }
        val e = error
        if (idle) items(Genre.all, { it.id }) { g -> GenreCard(g, Modifier.fillMaxWidth().height(if (look.wide) 136.dp else 104.dp), 18.dp) }
        else if (e != null) item("falla", { GridItemSpan(maxLineSpan) }) { Problem(e) { round++ } }
        else if (found.value.isEmpty) item("nada", { GridItemSpan(maxLineSpan) }) { if (asked.value != q) Loading() else Column(Modifier.fillMaxWidth().padding(40.dp).padding(top = 40.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) { Words("Sin resultados para “$q”", 21.sp, FontWeight.Bold, align = TextAlign.Center); Words("Revisa cómo se escribe o prueba con el título en inglés.", 16.sp, color = Soft, align = TextAlign.Center) } }
        else { val f = found.value
            items(f.titles, { "${it.kind}${it.id}" }) { t -> Column(verticalArrangement = Arrangement.spacedBy(3.dp)) { PosterLink(t, radius = 18.dp); Words(t.name, 14.sp, FontWeight.SemiBold, lines = 1, modifier = Modifier.padding(top = 4.dp)); Words(listOfNotNull(if (t.kind == Kind.Movie) "Película" else "Serie", t.year).joinToString(", "), 13.sp, color = Soft, lines = 1) } }
            if (f.people.isNotEmpty()) item("personas", { GridItemSpan(maxLineSpan) }) { Column(Modifier.bleed(look.margin).padding(top = if (f.titles.isEmpty()) 0.dp else 14.dp)) { Faces("Personas", f.people) } } }
    }
    Box(Modifier.fillMaxSize()) { StatusShade() }
}
/** Se sale de los márgenes de la pantalla, para que una fila corra de orilla a orilla. */
private fun Modifier.bleed(by: Dp) = layout { m, c -> val w = c.maxWidth + (by * 2).roundToPx(); val x = m.measure(c.copy(minWidth = w, maxWidth = w)); layout(c.maxWidth, x.height) { x.place(-by.roundToPx(), 0) } }

// Géneros

/** Los dos tonos de cada género: claros arriba, oscuros abajo. */
private val tones = mapOf(
    "accion" to (0xFFFFB36B to 0xFFE2412E), "comedia" to (0xFF7DE8FF to 0xFF7CD85A), "drama" to (0xFFD9CDB8 to 0xFF3E8FE0), "terror" to (0xFFFF8A7A to 0xFF9E1230), "scifi" to (0xFF7FE3FF to 0xFF4B5BEF), "romance" to (0xFFFFC2D6 to 0xFFE8507F),
    "suspenso" to (0xFFB9D3E6 to 0xFF2F7C8F), "animacion" to (0xFFFFE07A to 0xFFF07F2D), "anime" to (0xFFFF9DF0 to 0xFF6A35E8), "fantasia" to (0xFF8FF0E4 to 0xFFF08A4B), "crimen" to (0xFFF2C46D to 0xFF8C3B2A), "aventura" to (0xFFB5EE8E to 0xFF1F9A7A),
    "familia" to (0xFFFFD98A to 0xFF4FB6E8), "documentales" to (0xFFCDE9C4 to 0xFF3C8C6B), "coreanas" to (0xFFFFB8C9 to 0xFF5B6FE6), "mexicanas" to (0xFFFFC46B to 0xFFD8366E), "independiente" to (0xFFA9C0FF to 0xFFD9705C), "reality" to (0xFFFFF08A to 0xFFE8478F),
    "historia" to (0xFFE9D2A6 to 0xFF9A6A35), "guerra" to (0xFFC9CFAE to 0xFF5F6B3A), "musica" to (0xFFF3A6FF to 0xFF3F63F0), "western" to (0xFFFFD08A to 0xFFB5532A))
/** Blanco y negro, un poco más claro. */
private val gray = ColorFilter.colorMatrix(ColorMatrix(floatArrayOf(0.223f, 0.751f, 0.076f, 0f, 55f, 0.223f, 0.751f, 0.076f, 0f, 55f, 0.223f, 0.751f, 0.076f, 0f, 55f, 0f, 0f, 0f, 1f, 0f)))
/** Foto en dos tonos con la escena de un título del género. */
@Composable
fun GenreArt(g: Genre, modifier: Modifier, wide: Boolean = false) {
    val app = LocalApp.current; LaunchedEffect(g.id, app.day) { app.loadArt(g) }; val t = tones[g.id] ?: (0xFFC9D2E8 to 0xFF5A6A9A); val l = listOf(Color(t.first), Color(t.second)); val b = if (wide) Brush.horizontalGradient(l) else Brush.verticalGradient(l)
    Box(modifier.background(Brush.verticalGradient(l), alpha = 0.5f)) { app.art[g.id]?.let { a -> Picture(sized(a.image, if (wide) "w1280" else "w780"), Modifier.matchParentSize().graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent { drawContent(); drawRect(b, blendMode = BlendMode.Multiply); drawRect(b, alpha = 0.16f, blendMode = BlendMode.Screen) }, filter = gray) } }
}
@Composable
fun GenreCard(g: Genre, modifier: Modifier, radius: Dp = 20.dp) { val nav = LocalNav.current; val shape = RoundedCornerShape(radius)
    Box(modifier.tap(g.name) { nav.push(Route.OfGenre(g)) }.clip(shape).border(0.7.dp, Color.White.copy(alpha = 0.18f), shape)) { GenreArt(g, Modifier.matchParentSize()); Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(72.dp).background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.6f))))); Words(g.name, 19.sp, FontWeight.SemiBold, modifier = Modifier.align(Alignment.BottomStart).padding(12.dp), lines = 2, height = 1.1f, fit = true) } }
@Composable
fun GenreRow() { val look = LocalLook.current; Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { RowTitle("Buscar por género"); Strip("generos", look.genre * 1.5f) { items(Genre.all, { it.id }) { GenreCard(it, Modifier.width(look.genre).fillMaxHeight()) } } } }
@Composable
fun GenrePage(g: Genre) {
    val look = LocalLook.current; val page = LocalPage.current
    LazyColumn(Modifier.fillMaxSize(), page.list, PaddingValues(top = barTop, bottom = bottomRoom), verticalArrangement = Arrangement.spacedBy(look.rows)) {
        item("portada") { Box(Modifier.fillMaxWidth().height(if (look.wide) 260.dp else 168.dp), Alignment.Center) { GenreArt(g, Modifier.matchParentSize(), true); Words(g.name, if (look.wide) 48.sp else 32.sp, FontWeight.Bold, align = TextAlign.Center, modifier = Modifier.padding(horizontal = 20.dp).semantics { heading() }) } }
        items(g.rows, { it.catalog.id }) { r -> CatalogRow(r.name, r.catalog, r.ranked, open = Route.All("${g.name}: ${lowerFirst(r.name)}", r.catalog)) }
    }
    Box(Modifier.fillMaxSize()) { StatusShade(); BackBar() }
}

// Actores

@Composable
fun PersonPage(p: Person) {
    val look = LocalLook.current; val page = LocalPage.current; val artist = page.keep("actor") { mutableStateOf<Artist?>(null) }; var error by remember { mutableStateOf<String?>(null) }; var more by remember { mutableStateOf(false) }; var round by remember { mutableIntStateOf(0) }; val a = artist.value
    LaunchedEffect(p, round) { if (artist.value != null) return@LaunchedEffect; error = null; val k = p.key; if (k == null) error = "No hay más datos de ${p.name}." else try { artist.value = Addon.standard.artist(k) } catch (e: Trouble) { error = e.message } }
    @Composable fun about(center: Boolean) { val side = if (center) TextAlign.Center else TextAlign.Start
        Column(horizontalAlignment = if (center) Alignment.CenterHorizontally else Alignment.Start, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Words(p.name, if (look.wide) 40.sp else 28.sp, FontWeight.Bold, align = side, height = 1.15f, modifier = Modifier.semantics { heading() }); a?.let(::life)?.let { Words(it, 14.sp, FontWeight.Medium, Soft, align = side) }
            a?.bio?.let { Words(it, 15.sp, color = Color.White.copy(alpha = 0.86f), lines = if (more) Int.MAX_VALUE else 4, height = 1.4f, modifier = Modifier.widthIn(max = 760.dp).padding(top = 6.dp).animateContentSize().tap { more = !more }) }
        } }
    LazyColumn(Modifier.fillMaxSize(), page.list, PaddingValues(top = barTop, bottom = bottomRoom), verticalArrangement = Arrangement.spacedBy(look.rows)) {
        item("quien") { val photo = a?.photo ?: p.photo; if (look.wide) Row(Modifier.padding(horizontal = look.margin), Arrangement.spacedBy(30.dp)) { FaceView(p.name, photo, 190.dp); about(false) } else Column(Modifier.fillMaxWidth().padding(horizontal = look.margin), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) { FaceView(p.name, photo, 132.dp); about(true) } }
        error?.let { e -> item("falla") { Problem(e) { round++ } } }
        if (a != null) { a.works.forEach { (n, l) -> item(n) { Section(n, l) } } } else if (error == null) item("espera") { Loading() }
    }
    Box(Modifier.fillMaxSize()) { StatusShade(); BackBar() }
}
private val long = DateTimeFormatter.ofPattern("d 'de' MMMM 'de' yyyy", Locale("es", "MX"))
private fun life(a: Artist): String? {
    fun day(s: String?) = s?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val b = day(a.born); val d = day(a.died); val years = b?.let { Period.between(it, d ?: LocalDate.now()).years }
    return listOfNotNull(b?.let { if (d == null) "${it.format(long)} ($years años)" else "${it.format(long)} - ${d.format(long)} ($years años)" }, a.place).joinToString("  ·  ").ifEmpty { null }
}

// Gustos

@Composable
fun TastePage() {
    val app = LocalApp.current; val sheet = LocalSheet.current; val scope = rememberCoroutineScope(); var picked by remember { mutableStateOf(app.tastes) }; var text by remember { mutableStateOf("") }; var known by remember { mutableStateOf<List<Title>>(emptyList()) }; var found by remember { mutableStateOf<List<Title>?>(null) }; var kind by remember { mutableIntStateOf(0) }; var busy by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { try { known = Addon.standard.wellKnown() } catch (e: Trouble) { error = e.message } }
    LaunchedEffect(text) { val q = text.trim(); if (q.length < 2) { found = null; return@LaunchedEffect }; delay(350); try { found = Addon.standard.search(q) } catch (e: Trouble) {} }
    fun toggle(t: Title) { picked = if (picked.any { it.id == t.id }) picked.filter { it.id != t.id } else if (picked.size < 20) listOf(t) + picked else picked.also { error = "Ya escogiste 20. Quita una para agregar otra." } }
    val shown = (found ?: known).filter { kind == 0 || (it.kind == Kind.Movie) == (kind == 1) }
    SheetPage("Lo que te gusta", "Cancelar", "Guardar", picked != app.tastes, busy, { busy = true; error = null; scope.launch { try { app.keepTastes(picked); sheet.close() } catch (e: Trouble) { error = e.message }; busy = false } }, scroll = false) {
        LazyVerticalGrid(GridCells.Adaptive(100.dp), Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 4.dp, bottom = 40.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item("arriba", { GridItemSpan(maxLineSpan) }) { Column(Modifier.padding(bottom = 6.dp), Arrangement.spacedBy(16.dp)) {
                Entry(text, "Busca una película o serie", height = 46.dp, action = ImeAction.Search, start = { Glyph(Icons.Rounded.Search, 20.dp, Soft) }) { text = it }
                Words(if (picked.isEmpty()) "Escoge al menos 3. Entre más escojas, mejor le atinamos." else "${picked.size} de 20 escogidas", 15.sp, color = Soft)
                if (picked.isNotEmpty()) LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { items(picked, { it.id }) { t -> Box(Modifier.animateItem().width(52.dp).tap("Quitar ${t.name}") { toggle(t) }) { PosterView(t, Modifier.fillMaxWidth(), 9.dp); Glyph(Icons.Rounded.Cancel, 20.dp, modifier = Modifier.align(Alignment.TopEnd).padding(1.dp)) } } }
                Segments(listOf("Todo", "Películas", "Series"), kind) { kind = it }
                error?.let { Words(it, 14.sp, color = Coral) }
            } }
            if (shown.isEmpty()) item("nada", { GridItemSpan(maxLineSpan) }) { if (found == null && error == null) Loading() else Words("Sin resultados", 16.sp, color = Soft, align = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(40.dp)) }
            items(shown, { it.id }) { t -> val on = picked.any { it.id == t.id }
                Box(Modifier.tap(t.name, chosen = on) { toggle(t) }) { PosterView(t, Modifier.fillMaxWidth(), 12.dp); if (on) Box(Modifier.matchParentSize().clip(RoundedCornerShape(12.dp)).background(Color.Black.copy(alpha = 0.45f)).border(3.dp, Color.White, RoundedCornerShape(12.dp)), Alignment.Center) { Glyph(Icons.Rounded.CheckCircle, 40.dp) } }
            }
        }
    }
}
