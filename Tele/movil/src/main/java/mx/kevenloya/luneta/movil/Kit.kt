package mx.kevenloya.luneta.movil

import android.os.Build
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import coil3.compose.AsyncImage
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

/** Las mismas medidas que en iPhone y iPad: en tablet todo respira más. Con la ventana angosta se usa lo del teléfono. */
data class Look(val wide: Boolean = false) {
    val margin: Dp get() = if (wide) 40.dp else 20.dp; val gap: Dp get() = if (wide) 16.dp else 12.dp; val poster: Dp get() = if (wide) 138.dp else 112.dp
    val heading: TextUnit get() = if (wide) 22.sp else 20.sp; val still: Dp get() = if (wide) 256.dp else 214.dp; val genre: Dp get() = if (wide) 150.dp else 118.dp; val rows: Dp get() = if (wide) 34.dp else 28.dp
    val cells get() = GridCells.Adaptive(if (wide) 130.dp else 104.dp); val between: Dp get() = if (wide) 12.dp else 10.dp
}
val LocalLook = staticCompositionLocalOf { Look() }
/** Es tablet, aunque la ventana esté angosta. */
val LocalBig = staticCompositionLocalOf { false }

// Navegación

sealed interface Route {
    data class Root(val tab: Tab, val shelf: Shelf? = null) : Route
    /** choose: baja a las versiones. resume: arranca solo con el mismo archivo. */
    data class Detail(val title: Title, val choose: Boolean = false, val resume: Boolean = false) : Route
    data class OfPerson(val person: Person) : Route
    data class OfGenre(val genre: Genre) : Route
    data class All(val name: String, val catalog: Catalog) : Route
    data class OfShelf(val shelf: Shelf) : Route
    data class Grid(val shelf: Shelf, val pick: Int) : Route
}
enum class Tab(val label: String, val icon: ImageVector) { Home("Inicio", Icons.Rounded.Home), Catalogs("Catálogos", Icons.Rounded.GridView), Mine("Mi lista", Icons.Rounded.Favorite), Search("Buscar", Icons.Rounded.Search), History("Historial", Icons.Rounded.Schedule), Platform("Plataforma", Icons.Rounded.Tv) }

/** Cada pantalla recuerda lo que ya bajó y hasta dónde ibas. */
class Page(val route: Route, val depth: Int) {
    val list = LazyListState(); val grid = LazyGridState(); private val kept = HashMap<String, Any?>()
    @Suppress("UNCHECKED_CAST") fun <T> keep(k: String, make: () -> T): T = kept.getOrPut(k, make) as T
    fun row(name: String): LazyListState = keep("fila/$name") { LazyListState() }
}
class Nav(root: Route) {
    val stack = mutableStateListOf(Page(root, 0)); val top get() = stack.last(); private var last = 0L
    /** Dos toques seguidos no abren dos veces lo mismo. */
    fun push(r: Route) { val now = System.currentTimeMillis(); if (now - last < 500) return; last = now; stack += Page(r, stack.size) }
    fun pop() { if (stack.size > 1) stack.removeAt(stack.size - 1) }
    fun home() { while (stack.size > 1) stack.removeAt(stack.size - 1) }
}
val LocalNav = staticCompositionLocalOf<Nav> { error("sin navegación") }
val LocalPage = staticCompositionLocalOf<Page> { error("sin página") }

// Toques y vidrio

/** Un botón sin efectos raros: solo se apaga tantito mientras lo tocas. */
@OptIn(ExperimentalFoundationApi::class)
fun Modifier.tap(label: String? = null, enabled: Boolean = true, chosen: Boolean? = null, onLong: (() -> Unit)? = null, onClick: () -> Unit): Modifier = composed {
    val source = remember { MutableInteractionSource() }; val down by source.collectIsPressedAsState(); val a by animateFloatAsState(if (down) 0.6f else 1f, label = "toque"); val buzz = LocalHapticFeedback.current
    alpha(a).combinedClickable(source, null, enabled, role = Role.Button, onLongClick = onLong?.let { f -> { buzz.performHapticFeedback(HapticFeedbackType.LongPress); f() } }, onClick = onClick)
        .semantics { if (label != null) contentDescription = label; if (chosen != null) selected = chosen }
}

/** Lo que hay detrás del vidrio. */
class Backdrop { var layer: GraphicsLayer? = null; var origin = Offset.Zero }
val LocalBackdrop = staticCompositionLocalOf { Backdrop() }
@Composable
fun Modifier.behindGlass(b: Backdrop): Modifier {
    val l = rememberGraphicsLayer(); SideEffect { b.layer = l }
    return onGloballyPositioned { b.origin = it.positionInRoot() }.drawWithContent { l.record { this@drawWithContent.drawContent() }; drawLayer(l) }
}
/** Vidrio: desenfoca lo de atrás. En Android 11 o menos queda un fondo oscuro casi sólido. */
@Composable
fun Modifier.glass(shape: Shape, tint: Color = Color(0xFF1C1F2B)): Modifier {
    val b = LocalBackdrop.current; val blur = rememberGraphicsLayer(); var at by remember { mutableStateOf(Offset.Zero) }; val can = Build.VERSION.SDK_INT >= 31
    return onGloballyPositioned { at = it.positionInRoot() }.clip(shape).drawBehind {
        val l = b.layer
        if (can && l != null && !l.isReleased && size.width > 0) { val d = b.origin - at; blur.renderEffect = BlurEffect(24.dp.toPx(), 24.dp.toPx(), TileMode.Clamp); blur.record { translate(d.x, d.y) { drawLayer(l) } }; drawLayer(blur); drawRect(tint.copy(alpha = 0.62f)) } else drawRect(tint.copy(alpha = 0.95f))
    }.border(0.8.dp, Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.22f), Color.White.copy(alpha = 0.08f))), shape)
}
/** El de los botones redondos, encima de fotos. */
fun Modifier.dark(shape: Shape): Modifier = clip(shape).background(Color(0x80141721)).border(0.8.dp, Color.White.copy(alpha = 0.16f), shape)

@Composable
fun RoundGlass(icon: ImageVector, label: String, modifier: Modifier = Modifier, size: Dp = 44.dp, color: Color = Color.White, enabled: Boolean = true, onClick: () -> Unit) =
    Box(modifier.size(size).tap(label, enabled, onClick = onClick).dark(CircleShape), Alignment.Center) { Glyph(icon, size * 0.5f, if (enabled) color else color.copy(alpha = 0.4f)) }
@Composable
fun HeartButton(t: Title, size: Dp = 44.dp, enabled: Boolean = true) {
    val app = LocalApp.current; val on = app.library.isLiked(t.id); val buzz = LocalHapticFeedback.current
    RoundGlass(if (on) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder, if (on) "Quitar de Mi lista" else "Agregar a Mi lista", size = size, color = if (on) Coral else Color.White, enabled = enabled) { buzz.performHapticFeedback(HapticFeedbackType.ToggleOn); app.toggleLike(t) }
}
@Composable
fun PlayPill(text: String, modifier: Modifier = Modifier, icon: ImageVector = Icons.Rounded.PlayArrow, onClick: () -> Unit) =
    Row(modifier.height(52.dp).tap(text, onClick = onClick).clip(CircleShape).background(Color.White).padding(horizontal = 16.dp), Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) { Glyph(icon, 24.dp, Ink); Words(text, 17.sp, FontWeight.SemiBold, Ink, lines = 1, fit = true) }
/** Botón blanco grande de las pantallas de entrada. */
@Composable
fun BigButton(text: String, modifier: Modifier = Modifier, busy: Boolean = false, off: Boolean = false, onClick: () -> Unit) =
    Box(modifier.fillMaxWidth().height(52.dp).alpha(if (off) 0.5f else 1f).tap(text, !busy && !off, onClick = onClick).clip(CircleShape).background(Color.White), Alignment.Center) { if (busy) Spinner(size = 24.dp, color = Ink) else Words(text, 17.sp, FontWeight.SemiBold, Ink, lines = 1) }
@Composable
fun SecondButton(text: String, enabled: Boolean = true, onClick: () -> Unit) = Box(Modifier.fillMaxWidth().height(52.dp).tap(text, enabled, onClick = onClick).clip(CircleShape).background(Color.White.copy(alpha = 0.13f)), Alignment.Center) { Words(text, 17.sp, FontWeight.SemiBold, lines = 1) }
/** Un botón de puro texto: se puede picar en todo su alto y sus orillas, no solo sobre las letras. */
@Composable
fun TextTap(text: String, modifier: Modifier = Modifier, size: TextUnit = 16.sp, weight: FontWeight = FontWeight.SemiBold, color: Color = Color.White, enabled: Boolean = true, onClick: () -> Unit) =
    Box(modifier.heightIn(min = 44.dp).alpha(if (enabled) 1f else 0.4f).tap(text, enabled, onClick = onClick).padding(horizontal = 14.dp), Alignment.Center) { Words(text, size, weight, color, align = TextAlign.Center) }
val Red = Color(0xFFFF4245)

@Composable
fun Problem(text: String, retry: () -> Unit) = Column(Modifier.fillMaxWidth().padding(28.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) { Glyph(Icons.Rounded.WifiOff, 38.dp, Soft); Words(text, 16.sp, color = Soft, align = TextAlign.Center); TextTap("Intentar de nuevo", onClick = retry) }
@Composable fun Loading(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().padding(40.dp), Alignment.Center) { Spinner() }
@Composable fun Empty(icon: ImageVector, title: String, text: String? = null) = Column(Modifier.fillMaxWidth().padding(horizontal = 40.dp, vertical = 90.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) { Glyph(icon, 48.dp, Soft); Words(title, 21.sp, FontWeight.Bold, align = TextAlign.Center); if (text != null) Words(text, 15.sp, color = Soft, align = TextAlign.Center) }

/** Sombra detrás de la hora y la batería para que siempre se lean. */
@Composable
fun BoxScope.StatusShade() = Box(Modifier.align(Alignment.TopCenter).fillMaxWidth().height(WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 18.dp).background(Brush.verticalGradient(listOf(Ink.copy(alpha = 0.85f), Ink.copy(alpha = 0f)))))
val statusTop: Dp @Composable get() = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
/** Lo que tapa el menú de abajo. */
val bottomRoom: Dp @Composable get() = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + if (LocalLook.current.wide) 28.dp else 100.dp

// Imágenes

/** Imagen que llena su espacio; mientras llega se ve un cuadro tenue. */
@Composable
fun Photo(url: String?, modifier: Modifier = Modifier, alignment: Alignment = Alignment.Center) = Box(modifier.background(Color.White.copy(alpha = 0.07f))) { AsyncImage(url, null, Modifier.matchParentSize(), alignment = alignment, contentScale = ContentScale.Crop) }
@Composable
fun PosterView(t: Title, modifier: Modifier = Modifier, radius: Dp = 14.dp) = Box(modifier.aspectRatio(2f / 3f).clip(RoundedCornerShape(radius)).background(Color.White.copy(alpha = 0.07f)), Alignment.Center) {
    if (t.poster == null) Words(t.name, 15.sp, FontWeight.SemiBold, modifier = Modifier.padding(10.dp), align = TextAlign.Center, lines = 5) else AsyncImage(sized(t.poster, "w500"), null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
}
@Composable
fun PosterLink(t: Title, modifier: Modifier = Modifier, radius: Dp = 14.dp, place: Int? = null) {
    val nav = LocalNav.current; var menu by remember { mutableStateOf(false) }
    Box(modifier) {
        Box(Modifier.tap(if (place != null) "Número $place, ${t.name}" else t.name, onLong = { menu = true }) { nav.push(Route.Detail(t)) }) {
            PosterView(t, Modifier.fillMaxWidth(), radius)
            if (place != null) Box(Modifier.matchParentSize().clip(RoundedCornerShape(radius)).background(Brush.linearGradient(listOf(Color.Black.copy(alpha = 0.75f), Color.Transparent), Offset.Zero, Offset(260f, 330f)))) {
                androidx.compose.foundation.text.BasicText("$place", Modifier.padding(start = 11.dp, top = 2.dp).clearAndSetSemantics {}, TextStyle(Brush.verticalGradient(listOf(Color.White, Color.White.copy(alpha = 0.65f))), fontSize = 40.sp, fontWeight = FontWeight.Bold, fontFamily = Inter, shadow = Shadow(Color.Black.copy(alpha = 0.4f), blurRadius = 8f)))
            }
        }
        if (menu) Drop({ menu = false }) { LikeLine(t) { menu = false } }
    }
}
/** El logotipo oficial del título si existe; si no, su nombre en grande. */
@Composable
fun TitleArt(t: Title, height: Dp, leading: Boolean = false) {
    var bad by remember(t.logo) { mutableStateOf(t.logo == null) }
    Box(Modifier.height(height).widthIn(max = if (leading) 400.dp else 290.dp).semantics { contentDescription = t.name; heading() }, if (leading) Alignment.BottomStart else Alignment.Center) {
        if (bad) Words(t.name, if (leading) 54.sp else 40.sp, FontWeight.Bold, align = if (leading) TextAlign.Start else TextAlign.Center, lines = 2, height = 1.05f, fit = true)
        else AsyncImage(sized(t.logo, "w500"), null, Modifier.fillMaxSize(), alignment = if (leading) Alignment.BottomStart else Alignment.Center, contentScale = ContentScale.Fit, onError = { bad = true })
    }
}
private val translated = mapOf("Sci-Fi & Fantasy" to "Ciencia ficción y fantasía", "Action & Adventure" to "Acción y aventura", "War & Politics" to "Guerra y política", "Kids" to "Infantil", "News" to "Noticias", "Soap" to "Telenovela", "Talk" to "Programa de entrevistas")
fun facts(t: Title): String = listOfNotNull(t.genres.firstOrNull()?.let { translated[it] ?: it }, t.year?.let { y -> val p = y.split("-"); if (p.size == 2 && p[0] == p[1]) p[0] else y.removeSuffix("-") }, t.runtime, t.rating?.let { "★ $it" }).filter { it.isNotEmpty() }.joinToString("  ·  ")

private val tones = listOf(Color(0xFF8C404D), Color(0xFF593670), Color(0xFF2B4578), Color(0xFF2E6B66))
/** Foto redonda de un actor; sin foto, sus iniciales. */
@Composable
fun FaceView(name: String, photo: String?, size: Dp, modifier: Modifier = Modifier) = Box(modifier.size(size).clip(CircleShape).background(tones[name.sumOf { it.code } % 4]), Alignment.Center) {
    Words(name.split(" ").filter { it.isNotEmpty() }.take(2).map { it.first() }.joinToString(""), (size.value * 0.3f).sp, FontWeight.SemiBold); if (photo != null) AsyncImage(photo, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
}

// Filas

@Composable
fun RowTitle(text: String, open: (() -> Unit)? = null) {
    val look = LocalLook.current
    if (open == null) Words(text, look.heading, FontWeight.Bold, modifier = Modifier.padding(horizontal = look.margin).semantics { heading() })
    else Row(Modifier.padding(horizontal = look.margin).tap("$text, ver toda la lista", onClick = open), Arrangement.spacedBy(3.dp), Alignment.CenterVertically) { Words(text, look.heading, FontWeight.Bold, modifier = Modifier.weight(1f, false), lines = 2); Glyph(Icons.Rounded.ChevronRight, 22.dp, Soft) }
}
@Composable
fun Strip(name: String, height: Dp, content: LazyListScope.() -> Unit) { val look = LocalLook.current; LazyRow(Modifier.fillMaxWidth().height(height), LocalPage.current.row(name), PaddingValues(horizontal = look.margin), horizontalArrangement = Arrangement.spacedBy(look.gap), content = content) }
@Composable
fun PosterStrip(name: String, titles: List<Title>?, ranked: Boolean = false, end: (LazyListScope.() -> Unit)? = null) {
    val look = LocalLook.current; val w = Modifier.width(look.poster)
    Strip(name, look.poster * 1.5f) {
        if (titles == null) items(if (look.wide) 8 else 4) { Box(w.aspectRatio(2f / 3f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.07f))) }
        else items(if (ranked) minOf(10, titles.size) else titles.size, { titles[it].id }) { PosterLink(titles[it], w, place = if (ranked) it + 1 else null) }
        end?.invoke(this)
    }
}
@Composable
fun Section(name: String, titles: List<Title>) = Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { RowTitle(name); PosterStrip(name, titles) }

/** Una fila que baja su lista sola. Sin nada que enseñar no ocupa lugar. open: a dónde lleva su título. */
@Composable
fun CatalogRow(name: String, c: Catalog, ranked: Boolean = false, used: Used? = null, least: Int = 1, open: Route? = null) {
    val app = LocalApp.current; val nav = LocalNav.current; val page = LocalPage.current
    val l = page.keep("lista/${c.id}") { mutableStateOf(app.cached(c)?.let { used?.fresh(it, c.id) ?: it }) }; var failed by remember(c.id) { mutableStateOf(false) }; var round by remember { mutableIntStateOf(0) }
    LaunchedEffect(c.id, round) { if (l.value == null) { failed = false; try { l.value = app.titles(c).let { used?.fresh(it, c.id) ?: it } } catch (e: Trouble) { failed = true } } }
    val t = l.value; if (t != null && t.size < least) return
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        RowTitle(name, open?.let { r -> { nav.push(r) } })
        if (failed) Row(Modifier.padding(horizontal = LocalLook.current.margin).height(44.dp).tap(onClick = { round++ }), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Glyph(Icons.Rounded.Refresh, 18.dp, Soft); Words("No cargó. Toca para reintentar", 15.sp, color = Soft) }
        else PosterStrip(name, t, ranked)
    }
}
@Composable
fun ContinueRow(only: (Title) -> Boolean = { true }) {
    val app = LocalApp.current; val nav = LocalNav.current; val look = LocalLook.current; val l = app.library.continueWatching.filter { only(it.title) }; if (l.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        RowTitle("Seguir viendo")
        Strip("seguir", look.still * 9f / 16f + 46.dp) {
            items(l.size, { l[it].videoID }) { i -> val p = l[i]; var menu by remember { mutableStateOf(false) }
                Box {
                    Column(Modifier.width(look.still).tap("Seguir viendo ${p.title.name}, ${p.caption}", onLong = { menu = true }) { nav.push(Route.Detail(p.title, resume = true)) }, Arrangement.spacedBy(2.dp)) {
                        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(14.dp))) { Photo(sized(p.episode?.thumbnail ?: p.title.background, "w780"), Modifier.fillMaxSize()); Bar(p.fraction, Modifier.align(Alignment.BottomCenter).padding(10.dp)) }
                        Words(p.title.name, 14.sp, FontWeight.SemiBold, modifier = Modifier.padding(top = 5.dp), lines = 1); Words(p.caption, 13.sp, color = Soft, lines = 1)
                    }
                    if (menu) Drop({ menu = false }) { DropLine("Ver ficha", Icons.Rounded.Info) { menu = false; nav.push(Route.Detail(p.title)) }; DropLine("Quitar de Seguir viendo", Icons.Rounded.Close) { menu = false; app.forget(p.title) }; LikeLine(p.title) { menu = false } }
                }
            }
        }
    }
}

// Menús y preguntas

/** El menú que sale al dejar picado o al tocar una lista de opciones. */
@Composable
fun Drop(close: () -> Unit, alignment: Alignment = Alignment.Center, content: @Composable ColumnScope.() -> Unit) = Popup(alignment, onDismissRequest = close, properties = PopupProperties(focusable = true)) {
    Column(Modifier.padding(8.dp).width(IntrinsicSize.Max).widthIn(min = 220.dp, max = 300.dp).clip(RoundedCornerShape(18.dp)).background(Color(0xF22A2C38)).border(0.8.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(18.dp)).heightIn(max = 420.dp).verticalScroll(rememberScrollState()).padding(vertical = 6.dp), content = content)
}
@Composable
fun DropLine(text: String, icon: ImageVector? = null, color: Color = Color.White, on: Boolean = false, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 46.dp).tap(text, chosen = on, onClick = onClick).padding(horizontal = 16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
    if (icon != null) Glyph(icon, 20.dp, color); Words(text, 16.sp, FontWeight.Medium, color, Modifier.weight(1f)); if (on) Glyph(Icons.Rounded.Check, 18.dp)
}
@Composable fun LikeLine(t: Title, done: () -> Unit) { val app = LocalApp.current; val on = app.library.isLiked(t.id); DropLine(if (on) "Quitar de Mi lista" else "Agregar a Mi lista", if (on) Icons.Rounded.HeartBroken else Icons.Rounded.FavoriteBorder) { app.toggleLike(t); done() } }

/** Una pregunta al centro, como las de iOS. yes == null: solo avisa. */
@Composable
fun Ask(title: String, text: String?, yes: String?, danger: Boolean = false, no: String = if (yes == null) "Listo" else "Cancelar", close: () -> Unit, act: () -> Unit = {}) = Dialog(close) {
    Column(Modifier.widthIn(max = 310.dp).clip(RoundedCornerShape(30.dp)).background(Color(0xFF262833)).border(0.8.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(30.dp)).padding(20.dp), Arrangement.spacedBy(8.dp)) {
        Words(title, 18.sp, FontWeight.SemiBold); if (text != null) Words(text, 15.sp, color = Color.White.copy(alpha = 0.8f)); Spacer(Modifier.height(8.dp))
        val b = Modifier.weight(1f).height(48.dp)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(b.tap(no, onClick = close).clip(CircleShape).background(Color.White.copy(alpha = 0.13f)), Alignment.Center) { Words(no, 16.sp, FontWeight.SemiBold, lines = 1) }
            if (yes != null) Box(b.tap(yes) { close(); act() }.clip(CircleShape).background(if (danger) Red else Color.White), Alignment.Center) { Words(yes, 16.sp, FontWeight.SemiBold, if (danger) Color.White else Ink, lines = 1, fit = true) }
        }
    }
}

// Escribir

@Composable
fun Entry(value: String, hint: String, modifier: Modifier = Modifier, type: KeyboardType = KeyboardType.Text, secret: Boolean = false, center: Boolean = false, size: TextUnit = 17.sp, weight: FontWeight = FontWeight.Normal, caps: KeyboardCapitalization = KeyboardCapitalization.None, action: ImeAction = ImeAction.Done,
          focus: FocusRequester = remember { FocusRequester() }, height: Dp = 56.dp, start: (@Composable () -> Unit)? = null, end: (@Composable () -> Unit)? = null, onDone: () -> Unit = {}, set: (String) -> Unit) {
    val style = TextStyle(Color.White, size, weight, fontFamily = Inter, textAlign = if (center) TextAlign.Center else TextAlign.Start)
    BasicTextField(value, set, modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = hint }, textStyle = style, singleLine = true, cursorBrush = SolidColor(Coral), visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(caps, false, type, action), keyboardActions = KeyboardActions { onDone(); if (action == ImeAction.Done || action == ImeAction.Search || action == ImeAction.Go) defaultKeyboardAction(ImeAction.Done) else defaultKeyboardAction(action) }) { inner ->
        Row(Modifier.fillMaxWidth().height(height).clip(CircleShape).background(Color.White.copy(alpha = 0.1f)).padding(horizontal = 18.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            start?.invoke(); Box(Modifier.weight(1f), if (center) Alignment.Center else Alignment.CenterStart) { if (value.isEmpty()) Words(hint, size, weight, Soft.copy(alpha = 0.75f), lines = 1); inner() }; end?.invoke()
        }
    }
}
/** Contraseña con ojito para verla. */
@Composable
fun PasswordEntry(value: String, label: String = "Contraseña", focus: FocusRequester = remember { FocusRequester() }, onDone: () -> Unit = {}, set: (String) -> Unit) { var show by remember { mutableStateOf(false) }
    Entry(value, label, type = KeyboardType.Password, secret = !show, focus = focus, action = ImeAction.Go, onDone = onDone, set = set, end = { Box(Modifier.offset(x = 10.dp).size(44.dp).tap(if (show) "Ocultar contraseña" else "Ver contraseña") { show = !show }, Alignment.Center) { Glyph(if (show) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, 22.dp, Soft) } }) }
/** Dos o tres opciones en una pastilla. */
@Composable
fun Segments(options: List<String>, pick: Int, modifier: Modifier = Modifier, white: Boolean = false, set: (Int) -> Unit) = Row(modifier.fillMaxWidth().clip(CircleShape).background(Color.White.copy(alpha = 0.1f)).padding(if (white) 4.dp else 3.dp)) {
    options.forEachIndexed { i, t -> val on = i == pick; Box(Modifier.weight(1f).height(if (white) 40.dp else 34.dp).tap(t, chosen = on) { set(i) }.clip(CircleShape).background(if (!on) Color.Transparent else if (white) Color.White else Color.White.copy(alpha = 0.24f)), Alignment.Center) { Words(t, if (white) 15.sp else 14.sp, FontWeight.SemiBold, if (on && white) Ink else Color.White, lines = 1) } }
}
