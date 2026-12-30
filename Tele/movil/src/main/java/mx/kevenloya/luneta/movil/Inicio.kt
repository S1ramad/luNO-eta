package mx.kevenloya.luneta.movil

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import kotlin.math.abs
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

private sealed interface Item { val key: String
    data object Genres : Item { override val key = "generos" }
    class Because(val id: String, val l: List<Title>) : Item { override val key = "por-$id" }
    class Of(val name: String, val c: Catalog) : Item { override val key = name }
}

/** El mismo orden que en el iPhone: lo tuyo primero y luego una fila de lo que ves y una general, y así. Las generales cambian de lugar cada día. */
private fun rows(mine: ForYou, day: Int, series: Boolean): List<Item> {
    val yours = mine.because.map { Item.Because(it.first, it.second) }.toMutableList<Item>()
    Categories.order(mine.taste, day).take(10).forEachIndexed { i, r -> yours.add(minOf(i * 2 + if (mine.because.isEmpty()) 0 else 1, yours.size), Item.Of(r.name, r.catalog)) }
    val m = Kind.Movie; val s = Kind.Series
    var general = mutableListOf<Item>(Item.Genres, Item.Of("Novedades en películas", Genre.list(m, "nuevo")), Item.Of("Novedades en series", Genre.list(s, "nuevo")), Item.Of("Películas aclamadas por la crítica", Genre.list(m, "crit")), Item.Of("Series aclamadas por la crítica", Genre.list(s, "crit")), Item.Of("Películas poco conocidas que valen la pena", Genre.list(m, "joyas")))
    if (series) { general[1] = general[2].also { general[2] = general[1] }; general[3] = general[4].also { general[4] = general[3] } }
    val turn = day % general.size; general = (general.drop(turn) + general.take(turn)).toMutableList()
    return (0 until maxOf(yours.size, general.size)).flatMap { listOfNotNull(yours.getOrNull(it), general.getOrNull(it)) }
}

@Composable
fun HomePage() {
    val app = LocalApp.current; val look = LocalLook.current; val page = LocalPage.current; val mine = app.forYou; val used = page.keep("usados") { Used() }; val heroes = page.keep("portadas") { mutableStateOf<List<Title>>(emptyList()) }; var round by remember { mutableIntStateOf(0) }
    LaunchedEffect(app.addon, round) { launch { app.loadManifest(round > 0) }; app.loadForYou(round > 0); if (heroes.value.isEmpty() || round > 0) try { heroes.value = app.heroes() } catch (e: Trouble) {} }
    LaunchedEffect(app.playing == null) { if (app.playing == null) app.loadForYou() }
    LaunchedEffect(mine) { used.keep("para ti", mine.mixed.take(24)) }
    val list = remember(mine, app.day) { rows(mine, app.day, app.moreSeries) }; val series = app.moreSeries
    LazyColumn(Modifier.fillMaxSize(), page.list, PaddingValues(bottom = bottomRoom), verticalArrangement = Arrangement.spacedBy(look.rows)) {
        item("portada") { Box { HeroCarousel(heroes.value, page.list); TopBar() } }
        app.manifestError?.let { e -> item("falla") { Problem(e) { round++ } } }
        // Siempre primero lo que dejaste a medias y luego lo tuyo
        if (app.library.continueWatching.isNotEmpty()) item("seguir") { ContinueRow() }
        if (app.forYouReady && mine.isEmpty) item("invita") { TasteInvite() }
        if (!mine.isEmpty) item("para ti") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { RowTitle("Para ti"); PosterStrip("para ti", mine.mixed) { item("gustos") { TasteTile(Modifier.width(look.poster)) } } } }
        for (k in if (series) listOf(Kind.Series, Kind.Movie) else listOf(Kind.Movie, Kind.Series)) item("top$k") { val n = if (k == Kind.Movie) "Top 10 películas en México hoy" else "Top 10 series en México hoy"; val c = Genre.list(k, "top"); CatalogRow(n, c, true, open = Route.All(n, c)) }
        for (r in list) item(r.key) {
            when (r) {
                Item.Genres -> GenreRow()
                is Item.Because -> because(r.id)?.let { Section(it, r.l) }
                is Item.Of -> CatalogRow(r.name, r.c, used = used, open = Route.All(r.name, r.c))
            }
        }
    }
    Box(Modifier.fillMaxSize()) { StatusShade() }
}
/** "Porque viste..." si lo reprodujo; si solo lo escogió o le dio corazón, "Porque te gusta...". */
@Composable
private fun because(id: String): String? { val app = LocalApp.current; return app.library.progress.firstOrNull { it.title.id == id }?.let { "Porque viste ${it.title.name}" } ?: (app.library.liked + app.tastes).firstOrNull { it.id == id }?.let { "Porque te gusta ${it.name}" } }

@Composable
private fun TopBar() {
    val app = LocalApp.current; val look = LocalLook.current; val sheets = LocalSheets.current
    Row(Modifier.fillMaxWidth().padding(top = statusTop + 8.dp, start = if (look.wide) 16.dp else 20.dp, end = if (look.wide) 16.dp else 20.dp).height(44.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
        if (!look.wide) Words("Inicio", 32.sp, FontWeight.Bold, modifier = Modifier.semantics { heading() }); Spacer(Modifier.weight(1f))
        if (app.email != null) Box(Modifier.size(44.dp).tap("Escanear QR para entrar en otro aparato") { sheets.show(620.dp, 800.dp) { ScanPage() } }, Alignment.Center) { Glyph(Icons.Rounded.QrCodeScanner, 23.dp, Color.White.copy(alpha = 0.88f)) }
        val p = app.profile
        if (p != null) Box(Modifier.size(44.dp).tap("Ajustes") { sheets.show { SettingsPage() } }.dark(CircleShape), Alignment.Center) { Avatar(p, 36.dp) } else RoundGlass(Icons.Rounded.Person, "Ajustes") { sheets.show { SettingsPage() } }
    }
}

// Portada

/** Pasa sola de un título a otro cada 10 segundos, o deslizando. Una foto se funde en la otra siguiendo al dedo. */
@Composable
fun HeroCarousel(titles: List<Title>, list: LazyListState) {
    val app = LocalApp.current; val look = LocalLook.current; val page = LocalPage.current; val context = LocalContext.current; val scope = rememberCoroutineScope(); val h = LocalConfiguration.current.screenHeightDp
    var index by page.keep("portada/i") { mutableIntStateOf(0) }; val full = page.keep("portada/fichas") { mutableStateMapOf<String, Title>() }; var next by remember { mutableStateOf<Int?>(null) }; val mix = remember { Animatable(0f) }; var side by remember { mutableFloatStateOf(1f) }; var dragging by remember { mutableStateOf(false) }; var beat by remember { mutableIntStateOf(0) }; var width by remember { mutableFloatStateOf(1f) }; var pulled by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(titles.firstOrNull()?.id) { if (index >= titles.size) index = 0 }
    suspend fun prepare(i: Int) {
        val t = titles[i.mod(titles.size)]; if (full[t.id] == null) try { full[t.id] = app.addon.details(t.kind, t.id) } catch (e: Trouble) {}
        val f = full[t.id] ?: t; sized(f.background ?: f.poster, if (look.wide) "original" else "w1280")?.let { SingletonImageLoader.get(context).enqueue(ImageRequest.Builder(context).data(it).build()) }
    }
    suspend fun finish(lands: Boolean, ms: Int) { mix.animateTo(if (lands) 1f else 0f, tween(ms, easing = FastOutSlowInEasing)); if (lands) next?.let { index = it } else beat++; next = null; mix.snapTo(0f) }
    fun go(to: Int, from: Float = 1f, ms: Int = 900) { if (titles.size < 2 || dragging) return; val i = to.mod(titles.size); if (i == index) return; scope.launch { next = i; side = from; mix.snapTo(0f); finish(true, ms) } }
    LaunchedEffect(index, titles.firstOrNull()?.id, beat, dragging, app.playing == null) {
        if (titles.isEmpty()) return@LaunchedEffect
        val start = System.currentTimeMillis(); prepare(index); if (titles.size > 1) { prepare(index + 1); prepare(index - 1) }
        if (dragging || app.playing != null || titles.size < 2) return@LaunchedEffect
        delay(maxOf(0, 10_000 - (System.currentTimeMillis() - start))); go(index + 1)
    }
    /** Cuánto se ha subido la página, para que la portada se desvanezca. */
    fun up() = if (list.firstVisibleItemIndex == 0) list.firstVisibleItemScrollOffset.toFloat() else 1e6f
    val drag = Modifier.draggable(rememberDraggableState { d -> pulled += d; val step = if (pulled < 0) 1 else -1; next = (index + step).mod(titles.size); side = step.toFloat(); scope.launch { mix.snapTo((abs(pulled) / (width * 0.7f)).coerceIn(0f, 1f)) } }, Orientation.Horizontal, titles.size > 1,
        onDragStarted = { mix.stop(); next = null; pulled = 0f; dragging = true }, onDragStopped = { v -> val lands = next != null && (mix.value > 0.3f || (abs(v) > 900 && (v < 0) == (pulled < 0))); scope.launch { finish(lands, if (lands) 420 else 300); dragging = false } })
    Box(Modifier.fillMaxWidth().height((h * if (look.wide) 0.6f else 0.66f).coerceIn(440f, if (look.wide) 640f else 620f).dp).clipToBounds().onSizeChanged { width = it.width.toFloat() }.then(drag)) {
        val now = titles.getOrNull(index)?.let { full[it.id] ?: it }; val then = next?.let(titles::getOrNull)?.let { full[it.id] ?: it }
        HeroPhoto(now, ::up); if (then != null) Box(Modifier.fillMaxSize().graphicsLayer { alpha = mix.value }) { HeroPhoto(then, ::up) }
        if (now != null) HeroInfo(now, titles.size > 1, Modifier.graphicsLayer { alpha = (1 - mix.value * 2).coerceAtLeast(0f) * (1 - (up() / (size.height * 0.62f)).coerceAtMost(1f)); translationX = -side * mix.value * 44.dp.toPx() })
        if (then != null) HeroInfo(then, true, Modifier.graphicsLayer { alpha = (mix.value * 2 - 1).coerceAtLeast(0f); translationX = side * (1 - mix.value) * 44.dp.toPx() })
        if (titles.size > 1) Dots(titles.size, next?.takeIf { mix.value > 0.5f } ?: index, beat, !dragging && app.playing == null, Modifier.align(Alignment.BottomCenter).padding(bottom = if (look.wide) 10.dp else 0.dp)) { go(it) }
    }
}
@Composable
private fun HeroPhoto(t: Title?, up: () -> Float) {
    val nav = LocalNav.current; val look = LocalLook.current
    Box(Modifier.fillMaxSize().background(Ink).then(if (t != null) Modifier.tap("Ver la ficha de ${t.name}") { nav.push(Route.Detail(t)) } else Modifier)) {
        Photo(sized(t?.background ?: t?.poster, if (look.wide) "original" else "w1280"), Modifier.fillMaxSize().graphicsLayer { val y = up(); translationY = (y * 0.28f).coerceAtMost(size.height); alpha = 1 - (y / (size.height * 0.95f)).coerceAtMost(1f) }); Shade(look.wide)
    }
}
/** Oscurece la foto lo justo para que se lea el texto: abajo siempre, y a la izquierda cuando va ahí. */
@Composable
fun BoxScope.Shade(wide: Boolean) {
    if (wide) {
        Box(Modifier.matchParentSize().background(Brush.horizontalGradient(0f to Ink.copy(alpha = 0.78f), 0.66f to Ink.copy(alpha = 0f))))
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.3f), 0.2f to Color.Transparent, 0.52f to Color.Transparent, 1f to Ink)))
    } else Box(Modifier.matchParentSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.35f), 0.25f to Color.Transparent, 0.5f to Ink.copy(alpha = 0.15f), 0.8f to Ink.copy(alpha = 0.86f), 1f to Ink)))
    // Sin esto, en pantallas con medidas quebradas se asoma una rayita de la foto
    Box(Modifier.align(Alignment.BottomCenter).offset(y = 1.dp).fillMaxWidth().height(2.dp).background(Ink))
}
@Composable
private fun BoxScope.HeroInfo(t: Title, dots: Boolean, modifier: Modifier) {
    val nav = LocalNav.current; val look = LocalLook.current; val open = Modifier.tap("Ver la ficha de ${t.name}") { nav.push(Route.Detail(t)) }
    @Composable fun buttons() = Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { PlayPill("Reproducir", Modifier.width(if (look.wide) 200.dp else 230.dp)) { nav.push(Route.Detail(t, choose = true)) }; HeartButton(t, 52.dp) }
    if (look.wide) Column(modifier.align(Alignment.BottomStart).padding(horizontal = look.margin).padding(bottom = if (dots) 46.dp else 26.dp).widthIn(max = 460.dp), Arrangement.spacedBy(12.dp)) {
        Column(open, Arrangement.spacedBy(12.dp)) { TitleArt(t, 120.dp, true); Words(facts(t), 14.sp, FontWeight.SemiBold, Color.White.copy(alpha = 0.88f)); t.overview?.let { Words(it, 16.sp, color = Color.White.copy(alpha = 0.88f), lines = 3, height = 1.35f) } }
        Spacer(Modifier.height(0.dp)); buttons()
    } else Column(modifier.align(Alignment.BottomCenter).padding(horizontal = 20.dp).padding(bottom = if (dots) 38.dp else 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
        Column(open, Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) { TitleArt(t, 92.dp); Words(facts(t), 14.sp, FontWeight.Medium, Color.White.copy(alpha = 0.88f), align = TextAlign.Center) }; buttons()
    }
}
/** Hasta ocho bolitas; las de la orilla se achican cuando hay más. La de ahora es una barrita que se llena como reloj. */
@Composable
private fun Dots(count: Int, index: Int, beat: Int, running: Boolean, modifier: Modifier, go: (Int) -> Unit) = Row(modifier, verticalAlignment = Alignment.CenterVertically) {
    val start = (index - 4).coerceAtMost(count - 8).coerceAtLeast(0); val end = minOf(count, start + 8)
    for (i in start until end) Box(Modifier.height(34.dp).tap("Recomendación ${i + 1} de $count", chosen = i == index) { go(i) }.padding(horizontal = 5.dp), Alignment.Center) {
        if (i == index) key(i, beat, running) { val f = remember { Animatable(if (running) 8f / 26 else 1f) }; LaunchedEffect(Unit) { if (running) f.animateTo(1f, tween(10_000, easing = LinearEasing)) }
            Box(Modifier.size(26.dp, 8.dp).clip(CircleShape).drawBehind { drawRect(Color.White.copy(alpha = 0.45f)); drawRoundRect(Color.White, size = Size(size.width * f.value, size.height), cornerRadius = CornerRadius(size.height / 2)) }) }
        else { val near = minOf(if (start > 0) i - start else 9, if (end < count) end - 1 - i else 9); Box(Modifier.size(8.dp), Alignment.Center) { Box(Modifier.size(if (near == 0) 3.5.dp else if (near == 1) 6.dp else 8.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.5f))) } }
    }
}

// Gustos

/** El rectángulo con "+" para escoger gustos. */
@Composable
fun TasteTile(modifier: Modifier = Modifier, first: Boolean = false) {
    val sheets = LocalSheets.current
    Column(modifier.aspectRatio(2f / 3f).tap(if (first) "Escoger lo que te gusta" else "Ajustar tus gustos") { sheets.show(760.dp, 760.dp) { TastePage() } }.clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.07f)).drawBehind { drawRoundRect(Color.White.copy(alpha = 0.32f), cornerRadius = CornerRadius(14.dp.toPx()), style = Stroke(3.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(7.dp.toPx(), 6.dp.toPx())))) },
        Arrangement.spacedBy(12.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Glyph(Icons.Rounded.Add, 46.dp); if (!first) Words("Ajustar gustos", 14.sp, FontWeight.Medium, Soft, align = TextAlign.Center) }
}
/** "Para ti" antes de que haya algo que recomendar. */
@Composable
private fun TasteInvite() { val look = LocalLook.current
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { RowTitle("Para ti"); Row(Modifier.padding(horizontal = look.margin), Arrangement.spacedBy(18.dp), Alignment.CenterVertically) { TasteTile(Modifier.width(look.poster), true); Column(Modifier.widthIn(max = 380.dp), Arrangement.spacedBy(6.dp)) { Words("Dinos qué te gusta", look.heading, FontWeight.Bold); Words("Escoge películas y series que te gusten y aquí te recomendamos qué ver.", 15.sp, color = Soft) } } } }
