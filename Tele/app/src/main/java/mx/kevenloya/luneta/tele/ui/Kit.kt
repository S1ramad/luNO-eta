package mx.kevenloya.luneta.tele.ui

import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.*

/** La orilla izquierda del contenido. */
val EDGE = 56.dp
val RIGHT = 40.dp

val LocalNav = staticCompositionLocalOf<Nav> { error("sin navegación") }
val LocalPage = staticCompositionLocalOf { Page(Route.Section(Tab.Home)) }

/** Lo que cada pantalla recuerda para volver a ella: dónde estaba el foco y lo que ya había bajado. */
class Page(val route: Route) {
    var last: String? = null; var wanted by mutableStateOf<String?>(null)
    var lastFocus: FocusRequester? = null; var first: FocusRequester? = null
    var atTop by mutableStateOf(true)
    val kept = HashMap<String, Any?>()
    @Suppress("UNCHECKED_CAST") fun <T> keep(k: String, make: () -> T): T = kept.getOrPut(k, make) as T
    fun refocus(): Boolean = listOfNotNull(lastFocus, first).any { runCatching { it.requestFocus() }.getOrDefault(false) }
}

/** Todo lo que se puede picar con el control. key: para que el foco regrese aquí. first: donde empieza el foco de la pantalla. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Tap(key: String, onClick: () -> Unit, modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(12.dp), grow: Float = 1.07f, ring: Boolean = true, first: Boolean = false, enabled: Boolean = true, label: String? = null,
        onLong: (() -> Unit)? = null, requester: FocusRequester = remember { FocusRequester() }, onFocus: (Boolean) -> Unit = {}, fill: Boolean = false, content: @Composable BoxScope.(Boolean) -> Unit) {
    val page = LocalPage.current; var on by remember { mutableStateOf(false) }; val source = remember { MutableInteractionSource() }
    val size by animateFloatAsState(if (on) grow else 1f, tween(140), label = "foco")
    if (first) SideEffect { page.first = requester }
    LaunchedEffect(Unit) { if (page.wanted == key || (first && page.last == null)) { page.wanted = null; page.last = key; for (i in 0..12) { if (page.last != key || runCatching { requester.requestFocus() }.getOrDefault(false)) break; kotlinx.coroutines.delay(60) } } }
    Box(
        modifier.focusRequester(requester).onFocusChanged { on = it.isFocused; if (it.isFocused) { page.last = key; page.lastFocus = requester }; onFocus(it.isFocused) }
            .scale(size).then(if (ring && on) Modifier.border(2.5.dp, Color.White, shape) else Modifier).clip(shape)
            .combinedClickable(source, null, enabled, role = Role.Button, onLongClick = onLong, onClick = onClick).then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier),
        contentAlignment = Alignment.Center, propagateMinConstraints = fill,
    ) { content(on) }
}

/** Botón redondeado: claro con el foco, tenue sin él. */
@Composable
fun Pill(key: String, text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, strong: Boolean = false, chosen: Boolean = false, first: Boolean = false, enabled: Boolean = true, requester: FocusRequester = remember { FocusRequester() }, onFocus: (Boolean) -> Unit = {}, onClick: () -> Unit) {
    Tap(key, onClick, modifier, CircleShape, 1.05f, false, first, enabled, requester = requester, onFocus = onFocus, fill = true) { on ->
        val back = if (on) Color.White else if (strong) Color.White.copy(alpha = 0.88f) else if (chosen) Color.White.copy(alpha = 0.26f) else Dim; val ink = if (on || strong) Ink else Color.White
        Row(Modifier.background(back).heightIn(min = 40.dp).padding(horizontal = 20.dp), Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
            if (icon != null) Glyph(icon, 20.dp, ink); Words(text, 14.sp, FontWeight.SemiBold, ink, lines = 1)
        }
    }
}
@Composable
fun Round(key: String, icon: ImageVector, label: String, modifier: Modifier = Modifier, size: Dp = 40.dp, tint: Color = Color.White, requester: FocusRequester = remember { FocusRequester() }, onFocus: (Boolean) -> Unit = {}, onClick: () -> Unit) {
    Tap(key, onClick, modifier, CircleShape, 1.1f, false, label = label, requester = requester, onFocus = onFocus) { on -> Box(Modifier.size(size).background(if (on) Color.White else Dim), Alignment.Center) { Glyph(icon, size * 0.5f, if (on && tint == Color.White) Ink else tint) } }
}
@Composable
fun Heart(t: Title, key: String, modifier: Modifier = Modifier, requester: FocusRequester = remember { FocusRequester() }, onFocus: (Boolean) -> Unit = {}) {
    val app = LocalApp.current; val on = app.library.isLiked(t.id)
    Round(key, if (on) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, if (on) "Quitar de Mi lista" else "Agregar a Mi lista", modifier, tint = if (on) Coral else Color.White, requester = requester, onFocus = onFocus) { app.toggleLike(t) }
}
@Composable fun PlayPill(key: String, text: String, modifier: Modifier = Modifier, first: Boolean = false, requester: FocusRequester = remember { FocusRequester() }, onFocus: (Boolean) -> Unit = {}, onClick: () -> Unit) = Pill(key, text, modifier, Icons.Rounded.PlayArrow, strong = true, first = first, requester = requester, onFocus = onFocus, onClick = onClick)

/** El que tiene el foco queda pegado a la izquierda, y los demás se recorren. */
@OptIn(ExperimentalFoundationApi::class)
private class Pin(val at: Float) : BringIntoViewSpec { override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = offset - at }
/** Las pantallas se recorren solas, por filas: aquí no se mueve nada más. */
@OptIn(ExperimentalFoundationApi::class)
object Still : BringIntoViewSpec { override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = 0f }

/** Lo que tiene el foco queda a la mitad de la lista. */
@OptIn(ExperimentalFoundationApi::class)
object Half : BringIntoViewSpec { override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = offset - (containerSize - size) / 2 }

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Strip(modifier: Modifier = Modifier, gap: Dp = 14.dp, start: Dp = EDGE, end: Dp = 400.dp, tall: Dp = 10.dp, state: LazyListState = rememberLazyListState(), content: LazyListScope.() -> Unit) {
    val at = with(androidx.compose.ui.platform.LocalDensity.current) { start.toPx() }
    CompositionLocalProvider(LocalBringIntoViewSpec provides remember(at) { Pin(at) }) {
        LazyRow(modifier.fillMaxWidth(), state, PaddingValues(start = start, end = end, top = tall, bottom = tall), horizontalArrangement = Arrangement.spacedBy(gap), content = content)
    }
}
@Composable fun Heading(t: String, modifier: Modifier = Modifier) = Words(t, 18.sp, FontWeight.Bold, modifier = modifier.padding(start = EDGE), lines = 1)

val POSTER = 118.dp; val STILL = 214.dp
@Composable
fun Poster(t: Title, key: String, modifier: Modifier = Modifier.width(POSTER), rank: Int? = null, first: Boolean = false, onFocus: (Boolean) -> Unit = {}, onClick: (() -> Unit)? = null) {
    val nav = LocalNav.current; var asked by remember { mutableStateOf(false) }
    if (asked) LikeSheet(t) { asked = false }
    Tap(key, onClick ?: { nav.push(Route.Detail(t)) }, modifier.aspectRatio(2f / 3f), first = first, label = if (rank != null) "Número $rank, ${t.name}" else t.name, onFocus = onFocus, onLong = if (onClick == null) ({ asked = true }) else null) {
        Box(Modifier.fillMaxSize().background(Color(0xFF1B1E29)), Alignment.Center) { Words(t.name, 12.sp, FontWeight.SemiBold, Soft, Modifier.padding(8.dp), 4, TextAlign.Center) }
        Picture(sized(t.poster, "w342"), Modifier.fillMaxSize())
        if (rank != null) Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color.Black.copy(alpha = 0.78f), Color.Transparent), end = androidx.compose.ui.geometry.Offset(190f, 190f)))) { Words("$rank", 32.sp, FontWeight.Bold, modifier = Modifier.padding(start = 9.dp, top = 2.dp)) }
    }
}
@Composable
fun PosterStrip(row: String, titles: List<Title>, ranked: Boolean = false, end: (LazyListScope.() -> Unit)? = null) = Strip {
    items(if (ranked) minOf(10, titles.size) else titles.size, key = { titles[it].id }) { i -> val t = titles[i]; Poster(t, "$row/${t.id}", rank = if (ranked) i + 1 else null) }
    end?.invoke(this)
}
@Composable fun Ghosts() = Row(Modifier.padding(start = EDGE, top = 10.dp, bottom = 10.dp), Arrangement.spacedBy(14.dp)) { repeat(7) { Box(Modifier.width(POSTER).aspectRatio(2f / 3f).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.06f))) } }

/** Una fila que baja su lista sola. Sin nada que enseñar no ocupa lugar. */
@Composable
fun CatalogRow(name: String, c: Catalog, ranked: Boolean = false, least: Int = 1, used: Used? = null) {
    val app = LocalApp.current; val nav = LocalNav.current
    var l by remember(c.id) { mutableStateOf(app.cached(c)?.let { used?.fresh(it, c.id) ?: it }) }; var failed by remember(c.id) { mutableStateOf(false) }; var round by remember { mutableIntStateOf(0) }
    LaunchedEffect(c.id, round) { if (l == null) { failed = false; try { l = app.titles(c).let { used?.fresh(it, c.id) ?: it } } catch (e: Trouble) { failed = true } } }
    if (l != null && l!!.size < least) return
    Column(Modifier.padding(bottom = 14.dp)) {
        Heading(name)
        if (failed) Pill("$name/otra", "No cargó. Intentar de nuevo", Modifier.padding(start = EDGE, top = 10.dp, bottom = 10.dp)) { round++ }
        else l?.let { t -> PosterStrip(name, t, ranked) { if (!ranked && (app.cached(c)?.size ?: t.size) >= 20) item { More("$name/todo") { nav.push(Route.All(name, c)) } } } } ?: Ghosts()
    }
}
@Composable fun More(key: String, text: String = "Ver todo", onClick: () -> Unit) = Tap(key, onClick, Modifier.width(POSTER).aspectRatio(2f / 3f), label = text) { on -> Box(Modifier.fillMaxSize().background(if (on) Color.White.copy(alpha = 0.24f) else Dim), Alignment.Center) { Words(text, 15.sp, FontWeight.SemiBold, align = TextAlign.Center) } }

/** El logotipo del título; sin logotipo, su nombre. */
@Composable
fun TitleArt(t: Title, height: Dp, width: Dp) {
    var bad by remember(t.logo) { mutableStateOf(t.logo == null) }
    if (bad) Words(t.name, 38.sp, FontWeight.Bold, modifier = Modifier.widthIn(max = width), lines = 2, height = 1.08f)
    else AsyncImage(sized(t.logo, "w500"), t.name, Modifier.height(height).width(width), contentScale = ContentScale.Fit, alignment = Alignment.BottomStart, onError = { bad = true })
}
@Composable
fun Facts(t: Title, more: String? = null) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Words(listOfNotNull(more, t.facts.ifEmpty { null }).joinToString("  ·  "), 13.sp, FontWeight.SemiBold, Color.White.copy(alpha = 0.88f)); t.rating?.let { Words("★ $it", 13.sp, FontWeight.SemiBold, Color(0xFFFFD166)) }
}
/** Oscurece la foto lo justo para leer el texto. */
@Composable
fun BoxScope.Shade() {
    Box(Modifier.matchParentSize().background(Brush.horizontalGradient(0f to Ink.copy(alpha = 0.94f), 0.38f to Ink.copy(alpha = 0.62f), 0.72f to Color.Transparent)))
    Box(Modifier.matchParentSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.25f), 0.25f to Color.Transparent, 0.55f to Color.Transparent, 1f to Ink)))
}
@Composable
fun Problem(text: String, key: String = "otra", first: Boolean = false, retry: () -> Unit) = Column(Modifier.padding(start = EDGE, top = 20.dp), Arrangement.spacedBy(14.dp)) { Words(text, 16.sp, color = Soft, modifier = Modifier.widthIn(max = 520.dp)); Pill(key, "Intentar de nuevo", first = first, onClick = retry) }
/** Al dejar apretado OK sobre una portada. */
@Composable
fun LikeSheet(t: Title, close: () -> Unit) = Sheet(t.name, close) { LikeLine(t, close, true); Pill("dejar", "Cancelar", Modifier.fillMaxWidth()) { close() } }
@Composable
fun LikeLine(t: Title, close: () -> Unit, first: Boolean = false) { val app = LocalApp.current; val on = app.library.isLiked(t.id)
    Pill("corazon", if (on) "Quitar de Mi lista" else "Agregar a Mi lista", Modifier.fillMaxWidth(), if (on) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, first = first) { app.toggleLike(t); close() } }
