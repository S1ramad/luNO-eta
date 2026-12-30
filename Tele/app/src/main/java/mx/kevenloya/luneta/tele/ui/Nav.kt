package mx.kevenloya.luneta.tele.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.*

enum class Tab(val label: String, val icon: ImageVector) { Home("Inicio", Icons.Rounded.Home), Search("Buscar", Icons.Rounded.Search), Genres("Géneros", Icons.Rounded.TheaterComedy), List("Mi lista", Icons.Rounded.Favorite), Settings("Ajustes", Icons.Rounded.Settings) }
sealed interface Route {
    data class Section(val tab: Tab) : Route
    data class Platform(val shelf: Shelf) : Route
    data class Detail(val title: Title, val play: Boolean = false, val resume: Boolean = false) : Route
    data class Actor(val person: Person) : Route
    data class OneGenre(val genre: Genre) : Route
    data class All(val name: String, val catalog: Catalog) : Route
    data object Tastes : Route
}

class Nav {
    val stack = mutableStateListOf(Page(Route.Section(Tab.Home)))
    val top get() = stack.last(); val root get() = stack.first().route
    var side by mutableStateOf(false)
    val sideFocus = FocusRequester()
    fun push(r: Route) { stack += Page(r) }
    fun pop() { if (stack.size > 1) { stack.removeAt(stack.size - 1); top.wanted = top.last } }
    /** Picar una sección siempre lleva a su pantalla principal. */
    fun go(r: Route) { side = false; stack.clear(); stack += Page(r) }
    fun open() { if (stack.size == 1) side = true }
    fun close() { side = false; top.refocus() }
}

@Composable
fun Shell(nav: Nav, onExit: () -> Unit) {
    val app = LocalApp.current; val holder = rememberSaveableStateHolder()
    LaunchedEffect(app.addon) { app.loadManifest() }
    LaunchedEffect(app.wanted) { app.wanted?.let { nav.go(Route.Section(Tab.Home)); nav.push(Route.Detail(it, resume = true)); app.wanted = null } }
    remember { nav.top.also { if (it.last != null) it.wanted = it.last } } // al volver del reproductor
    CompositionLocalProvider(LocalNav provides nav) {
        fun back() { if (nav.stack.size > 1) nav.pop() else if (!nav.side) nav.open() else if (nav.root != Route.Section(Tab.Home)) nav.go(Route.Section(Tab.Home)) else onExit() }
        BackHandler { back() }
        val behind = rememberGraphicsLayer(); val focus = LocalFocusManager.current
        Box(Modifier.fillMaxSize().background(Ink).onBack(::back)) {
            val page = nav.top
            Box(Modifier.fillMaxSize().then(if (nav.side) Modifier.drawWithContent { behind.record { this@drawWithContent.drawContent() }; drawLayer(behind) } else Modifier)
                // A la izquierda de lo primero ya no hay nada: ahí se abre el menú
                .onKeyEvent { if (it.key == Key.DirectionLeft && it.type == KeyEventType.KeyDown && !nav.side) { if (!focus.moveFocus(FocusDirection.Left) && it.nativeKeyEvent.repeatCount == 0) nav.open(); true } else false }) {
            key(page) {
                CompositionLocalProvider(LocalPage provides page) { holder.SaveableStateProvider(System.identityHashCode(page)) { Box(Modifier.fillMaxSize().focusGroup()) { Screen(page.route) } } }
                // Si lo que tenía el foco ya no existe, empieza en lo primero de la pantalla
                LaunchedEffect(Unit) { delay(900); if (page.wanted != null) { page.wanted = null; page.refocus() } }
            }
            }
            Side(nav, behind)
        }
    }
}

/** El botón Atrás del control. Se atiende aquí porque si no, el primer toque solo quita la selección. */
fun Modifier.onBack(f: () -> Unit) = onKeyEvent { if (it.key == Key.Back) { if (it.type == KeyEventType.KeyUp) f(); true } else false }

@Composable
private fun Screen(r: Route) = when (r) {
    is Route.Section -> when (r.tab) { Tab.Home -> Home(); Tab.Search -> Search(); Tab.Genres -> Genres(); Tab.List -> MyList(); Tab.Settings -> Settings() }
    is Route.Platform -> Platform(r.shelf); is Route.Detail -> Detail(r.title, r.play, r.resume); is Route.Actor -> Actor(r.person); is Route.OneGenre -> OneGenre(r.genre); is Route.All -> AllOf(r.name, r.catalog); Route.Tastes -> Tastes()
}

// El menú: un panel de vidrio que flota sobre la pantalla. Cerrado solo queda una pastilla con el nombre de la sección.

private val MARGIN = 20.dp
private const val SMALL = 6f

/** Desenfoca lo que hay detrás. Se hace a la sexta parte del tamaño para que la tele no se esfuerce. */
@Composable
private fun Modifier.glass(behind: GraphicsLayer): Modifier {
    val small = rememberGraphicsLayer()
    return drawBehind {
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            val m = MARGIN.toPx()
            small.renderEffect = BlurEffect(9f, 9f, TileMode.Clamp)
            small.record(size = IntSize((size.width / SMALL).toInt() + 1, (size.height / SMALL).toInt() + 1)) { drawRect(Ink); scale(1 / SMALL, Offset.Zero) { translate(-m, -m) { drawLayer(behind) } } }
            scale(SMALL, Offset.Zero) { drawLayer(small) }
            drawRect(Color(0x9E14161F))
        } else drawRect(Color(0xF5191B26))
    }
}

@Composable
private fun Side(nav: Nav, behind: GraphicsLayer) {
    val app = LocalApp.current; val root = nav.stack.size == 1
    AnimatedVisibility(root && !nav.side && nav.top.atTop, enter = fadeIn(tween(160)), exit = fadeOut(tween(120))) {
        Row(Modifier.padding(start = EDGE - 18.dp, top = 22.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.38f)).padding(start = 8.dp, end = 16.dp, top = 6.dp, bottom = 6.dp), Arrangement.spacedBy(9.dp), Alignment.CenterVertically) {
            Glyph(Icons.Rounded.ChevronLeft, 18.dp, Soft)
            when (val r = nav.root) { is Route.Platform -> { ShelfMark(r.shelf.name); Words(r.shelf.name, 14.sp, FontWeight.SemiBold) }; is Route.Section -> { Glyph(r.tab.icon, 18.dp); Words(r.tab.label, 14.sp, FontWeight.SemiBold) }; else -> {} }
        }
    }
    AnimatedVisibility(root && nav.side, enter = fadeIn(tween(170)) + slideInHorizontally(tween(200)) { -it / 8 }, exit = fadeOut(tween(130))) {
        CompositionLocalProvider(LocalPage provides remember { Page(Route.Section(Tab.Home)).apply { last = "menu" } }) {
            LaunchedEffect(Unit) { for (n in 0..20) { if (runCatching { nav.sideFocus.requestFocus() }.getOrDefault(false)) break; delay(16) } }
            val shape = RoundedCornerShape(24.dp)
            Column(Modifier.padding(MARGIN).width(206.dp).fillMaxHeight().shadow(24.dp, shape).clip(shape).glass(behind).border(1.dp, Color.White.copy(alpha = 0.11f), shape)
                .focusProperties { onExit = { if (nav.side) cancelFocusChange() } }.focusGroup()
                .onPreviewKeyEvent { if (it.key == Key.DirectionRight && it.type == KeyEventType.KeyDown) { nav.close(); true } else false }
                .padding(horizontal = 8.dp)) {
                Spacer(Modifier.height(10.dp))
                val p = app.profile
                if (p != null) Item(nav, null, p.name, "perfil", { app.switchProfile() }, { Clock(it) }) { Avatar(p, 26.dp) }
                else Row(Modifier.padding(horizontal = 8.dp, vertical = 5.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Image(painterResource(R.drawable.luna), null, Modifier.size(26.dp).clip(CircleShape)); Words("Luneta", 14.sp, FontWeight.SemiBold, modifier = Modifier.weight(1f)); Clock(false) }
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 10.dp)) {
                    listOf(Tab.Search, Tab.Home, Tab.Genres, Tab.List, Tab.Settings).forEach { t -> Item(nav, Route.Section(t), t.label) { on -> Box(Modifier.size(26.dp).clip(CircleShape).background(if (on) Color.Black.copy(alpha = 0.09f) else Color.White.copy(alpha = 0.15f)), Alignment.Center) { Glyph(t.icon, 15.dp, if (on) Ink else Color.White) } } }
                    app.manifest?.shelves?.takeIf { it.isNotEmpty() }?.let { l ->
                        Words("Plataformas", 11.sp, FontWeight.SemiBold, Color.White.copy(alpha = 0.55f), Modifier.padding(start = 8.dp, top = 12.dp, bottom = 5.dp))
                        l.forEach { s -> Item(nav, Route.Platform(s), s.name) { on -> ShelfMark(s.name, 26.dp, if (on) Ink else Color.White) } }
                    }
                }
            }
        }
    }
}
@Composable
private fun Clock(on: Boolean) {
    val c = LocalContext.current; fun now() = android.text.format.DateFormat.getTimeFormat(c).format(java.util.Date())
    var t by remember { mutableStateOf(now()) }
    LaunchedEffect(Unit) { while (true) { t = now(); delay(5000) } }
    Words(t, 11.sp, FontWeight.Medium, if (on) Ink.copy(alpha = 0.6f) else Color.White.copy(alpha = 0.55f), lines = 1)
}
@Composable
private fun Item(nav: Nav, route: Route?, name: String, key: String = name, action: () -> Unit = { nav.go(route!!) }, end: @Composable (Boolean) -> Unit = {}, icon: @Composable (Boolean) -> Unit) {
    val here = route != null && nav.root == route
    Tap(key, action, Modifier.fillMaxWidth(), RoundedCornerShape(11.dp), 1f, false, label = name, requester = if (here) nav.sideFocus else remember { FocusRequester() }) { on ->
        Row(Modifier.fillMaxWidth().background(if (on) Color.White.copy(alpha = 0.94f) else if (here) Dim else Color.Transparent).padding(horizontal = 8.dp, vertical = 5.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            icon(on); Words(name, 13.sp, FontWeight.SemiBold, if (on) Ink else Color.White, Modifier.weight(1f), 1); end(on)
        }
    }
}

private val SHADES = mapOf(Shelf.NEWEST to 0xFF047F5E, "Netflix" to 0xFFD0000B, "Disney+" to 0xFF001CA8, "HBO Max" to 0xFF5A00BA, "Prime Video" to 0xFF009BCF, "Paramount+" to 0xFF003FE8, "ViX" to 0xFFFA4600, "Crunchyroll" to 0xFFFF6F00, "Apple TV+" to 0xFF383A48)
fun shade(name: String) = Color(SHADES[name] ?: 0xFF4A4D5C)
@Composable
fun ShelfMark(name: String, size: Dp = 22.dp, seal: Color = Color.White) {
    if (name == Shelf.NEWEST) Box(Modifier.size(size), Alignment.Center) { androidx.compose.foundation.Canvas(Modifier.size(size * 0.86f)) {
        val p = Path(); val m = this.size.width / 2
        for (i in 0..180) { val a = i / 180.0 * 2 * PI; val d = m * (0.89 + 0.11 * cos(a * 10)); val x = (m + d * cos(a)).toFloat(); val y = (m + d * sin(a)).toFloat(); if (i == 0) p.moveTo(x, y) else p.lineTo(x, y) }
        p.close(); drawPath(p, seal)
    } } else Box(Modifier.size(size).clip(CircleShape).background(shade(name)), Alignment.Center) {
        if (name.startsWith("Apple")) Image(painterResource(R.drawable.manzana), null, Modifier.size(size * 0.62f)) else Words(name.take(1).uppercase(), (size.value * 0.54f).sp, FontWeight.Bold)
    }
}

/** Una pantalla hecha de filas: la que tiene el foco sube a su lugar. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Rows(content: RowsScope.() -> Unit) {
    val state = rememberLazyListState(); val scope = rememberCoroutineScope(); val lift = with(LocalDensity.current) { 118.dp.roundToPx() }
    val s = RowsScope().apply(content)
    val page = LocalPage.current; val high = remember { derivedStateOf { state.firstVisibleItemIndex == 0 && state.firstVisibleItemScrollOffset < 60 } }; LaunchedEffect(high.value) { page.atTop = high.value }
    CompositionLocalProvider(LocalBringIntoViewSpec provides Still) {
        LazyColumn(Modifier.fillMaxSize(), state, PaddingValues(bottom = 260.dp)) {
            s.list.forEachIndexed { i, r ->
                item(key = r.key) { Box(Modifier.onFocusChanged { if (it.hasFocus) scope.launch { state.animateScrollToItem(i, if (r.top) 0 else -lift) } }) { r.body(this@item) } }
            }
        }
    }
}
class RowsScope {
    class R(val key: String, val top: Boolean, val body: @Composable LazyItemScope.() -> Unit)
    val list = ArrayList<R>()
    /** top: se queda pegada arriba, como la portada. */
    fun row(key: String, top: Boolean = false, body: @Composable LazyItemScope.() -> Unit) { list += R(key, top, body) }
}
