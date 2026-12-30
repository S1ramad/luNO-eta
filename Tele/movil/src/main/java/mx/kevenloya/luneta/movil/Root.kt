package mx.kevenloya.luneta.movil

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ViewSidebar
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import kotlin.math.roundToInt
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

// Hojas que suben desde abajo

/** Una hoja con sus pantallas de adentro. */
class SheetState(val width: Dp, val height: Dp, first: @Composable () -> Unit) {
    val pages = mutableStateListOf(first); var closing by mutableStateOf(false)
    fun push(p: @Composable () -> Unit) { pages += p }
    fun pop() { if (pages.size > 1) pages.removeAt(pages.size - 1) else close() }
    fun close() { closing = true }
}
class Sheets { val stack = mutableStateListOf<SheetState>(); fun show(width: Dp = 600.dp, height: Dp = 720.dp, page: @Composable () -> Unit) { stack += SheetState(width, height, page) } }
val LocalSheets = staticCompositionLocalOf<Sheets> { error("sin hojas") }
val LocalSheet = staticCompositionLocalOf<SheetState> { error("sin hoja") }
/** El color de las hojas y de sus renglones. */
val SheetInk = Color(0xFF17181F); val RowInk = Color(0xFF262832)

@Composable
private fun SheetHost(s: SheetState, gone: () -> Unit) {
    val big = LocalBig.current && LocalLook.current.wide; val up = remember { Animatable(1f) }; val scope = rememberCoroutineScope(); val focus = LocalFocusManager.current; var high by remember { mutableIntStateOf(1) }
    LaunchedEffect(Unit) { up.animateTo(0f, tween(360, easing = FastOutSlowInEasing)) }
    LaunchedEffect(s.closing) { if (s.closing) { focus.clearFocus(); up.animateTo(1f, tween(240)); gone() } }
    BackHandler(!s.closing) { s.pop() }
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().graphicsLayer { alpha = (1 - up.value) * 0.55f }.background(Color.Black).pointerInput(Unit) { awaitPointerEventScope { while (true) { val e = awaitPointerEvent(); e.changes.forEach { if (it.pressed != it.previousPressed && !it.pressed) s.close(); it.consume() } } } })
        val shape = if (big) RoundedCornerShape(34.dp) else RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp)
        val drag = Modifier.draggable(rememberDraggableState { d -> scope.launch { up.snapTo((up.value + d / high).coerceIn(0f, 1f)) } }, Orientation.Vertical, onDragStopped = { v -> if (up.value > 0.25f || v > 1800) s.close() else scope.launch { up.animateTo(0f, tween(220)) } })
        Box(Modifier.align(if (big) Alignment.Center else Alignment.BottomCenter).then(if (big) Modifier.imePadding().padding(24.dp).widthIn(max = s.width).heightIn(max = s.height) else Modifier.padding(top = statusTop + 10.dp)).fillMaxSize().graphicsLayer { high = size.height.roundToInt().coerceAtLeast(1); translationY = up.value * (size.height + 200f) }
            .clip(shape).background(SheetInk).pointerInput(Unit) { /* sólo para que el toque no pase a lo de atrás; si aquí se consume el movimiento del dedo, los botones de adentro se cancelan */ awaitPointerEventScope { while (true) awaitPointerEvent() } }) {
            CompositionLocalProvider(LocalSheet provides s) {
                Box(Modifier.fillMaxWidth().height(76.dp).then(drag))   // toda la barra de arriba jala la hoja
                AnimatedContent(s.pages.size, transitionSpec = { val way = if (targetState > initialState) 1 else -1; (slideInHorizontally(tween(300)) { if (way > 0) it else -it / 4 } + fadeIn(tween(200))) togetherWith (slideOutHorizontally(tween(300)) { if (way > 0) -it / 4 else it } + fadeOut(tween(260))) }, label = "hoja") { n ->
                    Box(Modifier.fillMaxSize().background(SheetInk)) { s.pages.getOrNull(n - 1)?.invoke() }
                }
                Box(Modifier.align(Alignment.TopCenter).fillMaxWidth().height(20.dp), Alignment.Center) { if (!big) Box(Modifier.size(36.dp, 5.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.3f))) }
            }
        }
    }
}

/** Una pantalla dentro de una hoja: su barra con título y los botones de los lados. */
@Composable
fun SheetPage(title: String, left: String? = null, right: String? = null, rightOn: Boolean = true, busy: Boolean = false, onRight: () -> Unit = {}, extra: (@Composable () -> Unit)? = null, scroll: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    val s = LocalSheet.current; val inside = remember { s.pages.size > 1 }
    Column(Modifier.fillMaxSize().imePadding()) {
        Box(Modifier.fillMaxWidth().height(76.dp).padding(start = 14.dp, end = 14.dp, top = 16.dp), Alignment.Center) {
            Words(title, 17.sp, FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 100.dp), lines = 1)
            if (inside) Box(Modifier.align(Alignment.CenterStart).size(44.dp).tap("Regresar") { s.pop() }.clip(CircleShape).background(Color.White.copy(alpha = 0.1f)), Alignment.Center) { Glyph(Icons.Rounded.ChevronLeft, 28.dp) }
            else if (left != null) SheetButton(left, Modifier.align(Alignment.CenterStart)) { s.close() }
            Row(Modifier.align(Alignment.CenterEnd)) { extra?.invoke(); if (right != null) SheetButton(right, enabled = rightOn && !busy, busy = busy, onClick = onRight) }
        }
        Column(Modifier.fillMaxSize().then(if (scroll) Modifier.verticalScroll(rememberScrollState()) else Modifier).then(if (scroll) Modifier.navigationBarsPadding().padding(bottom = 24.dp) else Modifier), content = content)
    }
}
@Composable
fun SheetButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false, color: Color = Color.White, onClick: () -> Unit) =
    Box(modifier.height(44.dp).tap(text, enabled, onClick = onClick).clip(CircleShape).background(Color.White.copy(alpha = 0.1f)).padding(horizontal = 16.dp), Alignment.Center) { if (busy) Spinner(size = 20.dp) else Words(text, 16.sp, FontWeight.SemiBold, if (enabled) color else color.copy(alpha = 0.35f), lines = 1) }

/** Un grupo de renglones, como en los ajustes del iPhone. */
@Composable
fun Group(header: String? = null, footer: String? = null, bad: Boolean = false, vararg rows: (@Composable () -> Unit)?) {
    val l = rows.filterNotNull()
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = if (header == null) 14.dp else 22.dp)) {
        if (header != null) Words(header, 15.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 16.dp, bottom = 8.dp))
        if (l.isNotEmpty()) Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(RowInk)) { l.forEachIndexed { i, r -> if (i > 0) Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp).height(0.6.dp).background(Color.White.copy(alpha = 0.12f))); r() } }
        if (footer != null) Words(footer, 13.sp, color = if (bad) Coral else Soft, modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp))
    }
}
/** Un renglón: nombre, dato y flecha. */
@Composable
fun Line(name: String, value: String? = null, icon: ImageVector? = null, arrow: Boolean = false, color: Color = Color.White, enabled: Boolean = true, busy: Boolean = false, onClick: (() -> Unit)? = null) =
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).then(if (onClick != null) Modifier.tap(null, enabled, onClick = onClick) else Modifier).padding(horizontal = 16.dp, vertical = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        if (icon != null) Glyph(icon, 23.dp, color)
        Words(name, 17.sp, color = if (enabled) color else color.copy(alpha = 0.4f), modifier = Modifier.weight(1f))
        if (value != null) Words(value, 17.sp, color = Soft, lines = 1, modifier = Modifier.widthIn(max = 210.dp)); if (busy) Spinner(size = 20.dp); if (arrow) Glyph(Icons.Rounded.ChevronRight, 20.dp, Soft.copy(alpha = 0.7f))
    }

// La app

/** El menú: qué pestaña está abierta y por dónde va cada una. */
class Home {
    var tab by mutableStateOf(Tab.Home); var shelf by mutableStateOf<Shelf?>(null); private val navs = HashMap<String, Nav>()
    val nav get() = navs.getOrPut(if (tab == Tab.Platform) "p/${shelf?.name}" else tab.name) { Nav(Route.Root(tab, shelf.takeIf { tab == Tab.Platform })) }
    fun go(t: Tab, s: Shelf? = null) { if (t == tab && s?.name == shelf?.name) nav.home() else { shelf = s; tab = t } }
    var query by mutableStateOf("")
}
val LocalHome = staticCompositionLocalOf<Home> { error("sin menú") }

@Composable
fun Root(app: AppModel, intro: Boolean, onExit: () -> Unit) {
    val c = LocalConfiguration.current; val big = c.smallestScreenWidthDp >= 600; val look = Look(big && c.screenWidthDp >= 600); val sheets = remember { Sheets() }; val drop = remember { Backdrop() }; val d = LocalDensity.current; var moon by remember { mutableStateOf(intro) }
    CompositionLocalProvider(LocalApp provides app, LocalLook provides look, LocalBig provides big, LocalSheets provides sheets, LocalBackdrop provides drop, LocalDensity provides Density(d.density, 1f)) {
        Box(Modifier.fillMaxSize().background(Ink)) {
            when (app.stage) {
                AppModel.Stage.SignIn -> SignIn()
                AppModel.Stage.Profiles -> Profiles()
                AppModel.Stage.App -> key(app.profile?.id, app.day) { Shell(onExit) }
            }
            LaunchedEffect(app.stage) { if (app.stage != AppModel.Stage.App) sheets.stack.forEach { it.close() } }
            LaunchedEffect(app.needsPassword) { if (app.needsPassword) sheets.show(480.dp, 380.dp) { PasswordPage() } }
            for (s in sheets.stack.toList()) key(s) { SheetHost(s) { sheets.stack.remove(s) } }
            AskInvite()
            if (app.playing == null && app.stage == AppModel.Stage.App) MiniRemote(Modifier.align(Alignment.BottomCenter))
            app.playing?.let { r -> key(r) { PlayerPage(r) } }
            if (moon) Intro { moon = false }
        }
    }
}

@Composable
private fun Shell(onExit: () -> Unit) {
    val app = LocalApp.current; val look = LocalLook.current; val home = remember { Home() }; val nav = home.nav; val drop = LocalBackdrop.current; var side by remember { mutableStateOf(app.sidebar) }
    LaunchedEffect(app.addon) { app.loadManifest() }
    BackHandler { if (nav.stack.size > 1) nav.pop() else if (home.tab == Tab.Search && home.query.isNotEmpty()) home.query = "" else if (home.tab != Tab.Home) home.go(Tab.Home) else onExit() }
    CompositionLocalProvider(LocalHome provides home) {
        Row(Modifier.fillMaxSize()) {
            if (look.wide && side) Sidebar(home) { side = false; app.sidebar = false }
            Box(Modifier.weight(1f).fillMaxHeight()) {
                Box(Modifier.fillMaxSize().behindGlass(drop).background(Ink)) { key(nav) { Pages(nav) } }
                if (!look.wide) TabBar(home, Modifier.align(Alignment.BottomCenter)) else if (!side) TopTabs(home, Modifier.align(Alignment.TopCenter)) { side = true; app.sidebar = true }
            }
        }
    }
}

@Composable
private fun Pages(nav: Nav) = CompositionLocalProvider(LocalNav provides nav) {
    AnimatedContent(nav.top, transitionSpec = {
        val move = tween<IntOffset>(340, easing = FastOutSlowInEasing); val c = if (targetState.depth >= initialState.depth) slideInHorizontally(move) { it } togetherWith slideOutHorizontally(move) { -it / 4 } + fadeOut(tween(340), 0.4f)
        else slideInHorizontally(move) { -it / 4 } + fadeIn(tween(200), 0.5f) togetherWith slideOutHorizontally(move) { it }
        c.targetContentZIndex = targetState.depth.toFloat(); c
    }, contentKey = { it }, label = "páginas") { p ->
        CompositionLocalProvider(LocalPage provides p) {
            Box(Modifier.fillMaxSize().background(Ink)) {
                when (val r = p.route) {
                    is Route.Root -> when (r.tab) { Tab.Home -> HomePage(); Tab.Catalogs -> CatalogsPage(); Tab.Mine -> MyListPage(); Tab.Search -> SearchPage(); Tab.History -> HistoryPage(false); Tab.Platform -> r.shelf?.let { ShelfPage(it) } }
                    is Route.Detail -> DetailPage(r); is Route.OfPerson -> PersonPage(r.person); is Route.OfGenre -> GenrePage(r.genre); is Route.All -> ListPage(r.name, r.catalog); is Route.OfShelf -> ShelfPage(r.shelf); is Route.Grid -> GridPage(r.shelf, r.pick)
                }
            }
        }
    }
}

/** El menú flotante de abajo; en Buscar se vuelve el buscador. */
@Composable
private fun TabBar(home: Home, modifier: Modifier) {
    val pad = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding(); val searching = home.tab == Tab.Search && home.nav.stack.size == 1; var before by remember { mutableStateOf(Tab.Home) }
    val row = modifier.fillMaxWidth().imePadding().padding(start = 21.dp, end = 21.dp, bottom = maxOf(pad, 10.dp) + 8.dp)
    if (searching) Row(row, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
        Box(Modifier.size(56.dp).tap(before.label) { home.query = ""; home.go(before) }.glass(CircleShape), Alignment.Center) { Glyph(before.icon, 26.dp) }
        Box(Modifier.weight(1f).glass(CircleShape)) { SearchField(home, 56.dp) }
    } else Row(row, Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Row(Modifier.weight(1f).height(62.dp).glass(CircleShape).padding(4.dp)) {
            for (t in listOf(Tab.Home, Tab.Catalogs, Tab.Mine)) { val on = home.tab == t
                Column(Modifier.weight(1f).fillMaxHeight().tap(t.label, chosen = on) { home.go(t) }.clip(CircleShape).background(if (on) Color.White.copy(alpha = 0.2f) else Color.Transparent), Arrangement.Center, Alignment.CenterHorizontally) { Glyph(t.icon, 25.dp); Words(t.label, 11.sp, FontWeight.SemiBold, lines = 1) }
            }
        }
        Box(Modifier.size(62.dp).tap("Buscar", chosen = home.tab == Tab.Search) { if (home.tab != Tab.Search) before = home.tab; home.go(Tab.Search) }.glass(CircleShape), Alignment.Center) { Glyph(Icons.Rounded.Search, 28.dp) }
    }
}
@Composable
fun SearchField(home: Home, height: Dp, focus: FocusRequester = remember { FocusRequester() }) = Entry(home.query, "Título, actor o director", height = height, action = ImeAction.Search, focus = focus, start = { Glyph(Icons.Rounded.Search, 22.dp, Soft) },
    end = if (home.query.isEmpty()) null else ({ Box(Modifier.offset(x = 10.dp).size(44.dp).tap("Borrar") { home.query = "" }, Alignment.Center) { Glyph(Icons.Rounded.Cancel, 20.dp, Soft) } })) { home.query = it }

/** En tablet: la pastilla de arriba. */
@Composable
private fun TopTabs(home: Home, modifier: Modifier, open: () -> Unit) = Box(modifier.fillMaxWidth().statusBarsPadding().padding(top = 8.dp, start = 16.dp, end = 16.dp)) {
    if (home.nav.stack.size == 1) Box(Modifier.size(44.dp).tap("Abrir el menú de lado", onClick = open).glass(CircleShape), Alignment.Center) { Glyph(Icons.AutoMirrored.Rounded.ViewSidebar, 22.dp) }
    Row(Modifier.align(Alignment.TopCenter).height(44.dp).glass(CircleShape).padding(4.dp)) {
        for (t in listOf(Tab.Home, Tab.Catalogs, Tab.Mine, Tab.Search)) { val on = home.tab == t || (t == Tab.Catalogs && home.tab == Tab.Platform)
            Box(Modifier.fillMaxHeight().tap(t.label, chosen = on) { home.go(t) }.clip(CircleShape).background(if (on) Color.White.copy(alpha = 0.2f) else Color.Transparent).padding(horizontal = 16.dp), Alignment.Center) { if (t == Tab.Search) Glyph(t.icon, 20.dp) else Words(t.label, 15.sp, FontWeight.Medium, lines = 1) }
        }
    }
}

/** En tablet: la barra de lado con las plataformas, igual que en el iPad y la Mac. */
@Composable
private fun Sidebar(home: Home, close: () -> Unit) {
    val app = LocalApp.current; val sheets = LocalSheets.current
    @Composable fun item(t: Tab, text: String = t.label, s: Shelf? = null) { val on = home.tab == t && (s == null || home.shelf?.name == s.name)
        Row(Modifier.fillMaxWidth().height(44.dp).tap(text, chosen = on) { home.go(t, s) }.clip(RoundedCornerShape(14.dp)).background(if (on) Color.White.copy(alpha = 0.14f) else Color.Transparent).padding(horizontal = 12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            if (s != null) ShelfBadge(s) else Glyph(t.icon, 21.dp); Words(text, 16.sp, FontWeight.Medium, lines = 1)
        }
    }
    @Composable fun head(t: String) = Words(t, 14.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 12.dp, top = 18.dp, bottom = 6.dp))
    Column(Modifier.width(270.dp).fillMaxHeight().background(Color(0xFF12141D)).statusBarsPadding().navigationBarsPadding().padding(12.dp)) {
        Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { Words("Luneta", 22.sp, FontWeight.Bold, modifier = Modifier.padding(start = 12.dp)); Box(Modifier.size(44.dp).tap("Cerrar el menú", onClick = close), Alignment.Center) { Glyph(Icons.AutoMirrored.Rounded.ViewSidebar, 22.dp) } }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            item(Tab.Home); item(Tab.Catalogs); item(Tab.Mine); item(Tab.Search)
            val l = app.manifest?.shelves ?: emptyList(); if (l.isNotEmpty()) { head("Plataformas"); for (s in l) item(Tab.Platform, s.name, s) }
            if (app.email != null) { head("Tu biblioteca"); item(Tab.History) }
        }
        Row(Modifier.fillMaxWidth().height(52.dp).tap("Ajustes") { sheets.show { SettingsPage() } }.padding(horizontal = 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { val p = app.profile; if (p != null) { Avatar(p, 36.dp); Words(p.name, 16.sp, FontWeight.SemiBold, lines = 1) } else { Glyph(Icons.Rounded.AccountCircle, 30.dp); Words("Ajustes", 16.sp, FontWeight.SemiBold) } }
    }
}
@Composable
fun ShelfBadge(s: Shelf, size: Dp = 24.dp) = Box(Modifier.size(size).clip(CircleShape).background(shade(s.name)), Alignment.Center) { if (s.isNewest) Glyph(Icons.Rounded.AutoAwesome, size * 0.6f) else if (s.name == "Apple TV+") Words("tv", (size.value * 0.4f).sp, FontWeight.Bold) else Words(s.name.take(1), (size.value * 0.5f).sp, FontWeight.Bold) }
