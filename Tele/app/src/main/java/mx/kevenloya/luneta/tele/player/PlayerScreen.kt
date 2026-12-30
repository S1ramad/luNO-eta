package mx.kevenloya.luneta.tele.player

import android.view.SurfaceView
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.SubtitleView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import mx.kevenloya.luneta.tele.PlayRequest
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

@Composable
fun PlayerScreen(r: PlayRequest) {
    val app = LocalApp.current; val context = LocalContext.current.applicationContext
    val m = remember(r) { PlayerModel(context, r, app, MainScope()) }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(m) {
        val o = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_STOP) { m.close(); app.playing = null } }
        owner.lifecycle.addObserver(o); onDispose { owner.lifecycle.removeObserver(o); m.close() }
    }
    PlayerFace(m) { AndroidView({ SurfaceView(it).apply { keepScreenOn = true; m.player.setVideoSurfaceView(this) } }, it, onRelease = { v -> m.player.clearVideoSurfaceView(v) }) }
}

@OptIn(UnstableApi::class)
@Composable
fun PlayerFace(m: PlayerModel, surface: @Composable (Modifier) -> Unit) {
    val app = LocalApp.current; val base = remember { FocusRequester() }; val bar = remember { FocusRequester() }; val page = remember(m) { Page(Route.Section(Tab.Home)) }
    var ratio by remember { mutableFloatStateOf(16f / 9f) }
    DisposableEffect(m) { val l = object : androidx.media3.common.Player.Listener { override fun onVideoSizeChanged(v: androidx.media3.common.VideoSize) { if (v.height > 0) ratio = v.width * v.pixelWidthHeightRatio / v.height } }; m.player.addListener(l); onDispose { m.player.removeListener(l) } }
    fun back() { if (m.aim != null && !m.searching) m.cancelAim() else if (m.panel != null) { m.panel = null; m.poke() } else if (m.controls && m.playing && m.problem == null) m.controls = false else app.playing = null }
    BackHandler { back() }
    var opened by remember { mutableStateOf(false) } // al cerrar una lista, el foco vuelve al botón que la abrió
    LaunchedEffect(m.controls, m.panel, m.problem != null) { if (m.panel != null) opened = true else { delay(30); if (opened && m.controls && m.problem == null) { opened = false; if (page.refocus()) return@LaunchedEffect }; runCatching { if (m.controls && m.problem == null) bar.requestFocus() else base.requestFocus() } } }
    CompositionLocalProvider(LocalPage provides page) {
        Box(Modifier.fillMaxSize().background(Color.Black).onBack(::back).onPreviewKeyEvent { e ->
            if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
            val held = e.nativeKeyEvent.repeatCount
            when (e.key) {
                Key.MediaPlayPause, Key.Spacebar -> { m.toggle(); true }; Key.MediaPlay -> { if (!m.playing) m.toggle(); true }; Key.MediaPause -> { if (m.playing) m.toggle(); true }
                Key.MediaFastForward -> { m.hop(1, held); true }; Key.MediaRewind -> { m.hop(-1, held); true }; Key.MediaNext -> { m.next(); true }; Key.MediaStop -> { app.playing = null; true }
                else -> if (m.controls || m.panel != null || m.problem != null) { if (m.panel == null) m.poke(); false } else when (e.key) {
                    Key.DirectionLeft -> { m.hop(-1, held); true }; Key.DirectionRight -> { m.hop(1, held); true }; Key.DirectionCenter, Key.Enter -> { if (m.fresh && held == 0) m.skip() else m.press(); true }; Key.DirectionUp, Key.DirectionDown -> { m.poke(); true }; else -> false
                }
            }
        }.focusRequester(base).focusable()) {
            Box(Modifier.fillMaxSize(), Alignment.Center) { surface(if (ratio >= 16f / 9f) Modifier.fillMaxWidth().aspectRatio(ratio) else Modifier.fillMaxHeight().aspectRatio(ratio, true)) }
            // Todos los subtítulos se ven igual: los del archivo también los dibuja la app. Los que vienen como imagen se quedan como vienen
            val own = m.embedded.takeIf { l -> l.isNotEmpty() && l.none { it.bitmap != null } }?.mapNotNull { it.text?.toString()?.trim()?.ifEmpty { null } }?.joinToString("\n")
            if (m.line == null && own == null) AndroidView({ SubtitleView(it) }, Modifier.fillMaxSize().padding(bottom = if (m.controls) 158.dp else 18.dp)) { v -> v.setCues(m.embedded) }
            (m.line ?: own?.ifEmpty { null })?.let { Caption(it, app.captionSize, Modifier.align(Alignment.BottomCenter).padding(bottom = if (m.controls) 178.dp else 34.dp)) }
            if (m.waiting && m.playing && m.problem == null) Spinner(Modifier.align(Alignment.Center), 56.dp)
            // OK lo salta; con cualquier otra tecla salen los controles, que también traen el botón
            val o = m.offer; AnimatedVisibility(o != null && m.fresh && !m.controls && m.panel == null, Modifier.align(Alignment.BottomEnd).padding(end = 48.dp, bottom = 44.dp), enter = fadeIn(), exit = fadeOut()) { val t = remember { o?.text ?: "" }
                Row(Modifier.height(46.dp).clip(RoundedCornerShape(12.dp)).background(Color.White).padding(start = 16.dp, end = 20.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Glyph(Icons.Rounded.SkipNext, 22.dp, Ink); Words(t, 16.sp, FontWeight.SemiBold, Ink) } }
            AnimatedVisibility(m.controls && m.problem == null, enter = fadeIn(), exit = fadeOut()) { Controls(m, bar) }
            m.problem?.let { t -> Column(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.7f)), Arrangement.spacedBy(18.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Words(t, 20.sp, FontWeight.SemiBold, align = TextAlign.Center); Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { Pill("otra", "Intentar de nuevo", first = true) { m.retry() }; Pill("version", "Elegir otra versión") { app.choosing = true; app.playing = null } } } }
            m.panel?.let { PanelView(m, it) }
        }
    }
}

@Composable
private fun Caption(t: String, size: Int, modifier: Modifier) = androidx.compose.foundation.text.BasicText(t, modifier.widthIn(max = 720.dp).clip(RoundedCornerShape(8.dp)).background(Color.Black.copy(alpha = 0.5f)).padding(horizontal = 12.dp, vertical = 4.dp), TextStyle(Color.White, size.sp, FontWeight.SemiBold, fontFamily = Inter, textAlign = TextAlign.Center, lineHeight = (size * 1.25f).sp, shadow = Shadow(Color.Black, Offset(0f, 1f), 4f)))

@Composable
private fun Controls(m: PlayerModel, bar: FocusRequester) {
    val below = remember { FocusRequester() }
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.5f), 0.3f to Color.Transparent, 0.52f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.9f)))) {
        if (!m.playing && m.aim == null) Box(Modifier.align(Alignment.Center).size(84.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.45f)), Alignment.Center) { Glyph(Icons.Rounded.PlayArrow, 50.dp) }
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 48.dp, vertical = 26.dp), Arrangement.spacedBy(10.dp)) {
            if (m.aim == null) {
                m.request.episode?.let { Words("${m.request.title.name}, ${it.code}", 13.sp, FontWeight.Medium, Color.White.copy(alpha = 0.88f)) }
                Words(m.request.episode?.name ?: m.request.title.name, 22.sp, FontWeight.Bold, lines = 1)
            } else Preview(m)
            Scrubber(m, bar, below)
            if (m.aim != null) Words("OK para ver desde aquí   ·   Atrás para quedarte donde ibas", 13.sp, FontWeight.Medium, Color.White.copy(alpha = 0.8f), Modifier.height(44.dp).padding(top = 10.dp)) else Row(Modifier.padding(top = 4.dp), Arrangement.spacedBy(10.dp)) {
                m.offer?.takeIf { it.to != null }?.let { o -> Pill("saltar", o.text, icon = Icons.Rounded.SkipNext) { m.skip() } }
                Pill("audio", "Audio", icon = Icons.Rounded.GraphicEq, requester = below) { m.panel = PlayerModel.Panel.Audio }; Pill("subs", "Subtítulos", icon = Icons.Rounded.Subtitles, chosen = m.captionID != null || m.onlineID != null) { m.panel = PlayerModel.Panel.Captions }
                Pill("velocidad", if (m.rate == 1f) "Velocidad" else speed(m.rate), icon = Icons.Rounded.Speed) { m.panel = PlayerModel.Panel.Speed }
                if (m.request.title.episodes.isNotEmpty()) Pill("episodios", "Episodios", icon = Icons.Rounded.VideoLibrary) { m.panel = PlayerModel.Panel.Episodes }
                if (m.canNext) Pill("siguiente", "Siguiente", icon = Icons.Rounded.SkipNext) { m.next() }
                Pill("inicio", "Desde el inicio", icon = Icons.Rounded.Replay) { m.go(0.0) }
            }
        }
    }
}

/** El cuadrito con la imagen de ese minuto, encima de la línea. */
@Composable
private fun Preview(m: PlayerModel) {
    val at = m.aim ?: return; val f = if (m.duration > 0) (at / m.duration).toFloat().coerceIn(0f, 1f) else 0f; val i = m.stills.near(at)
    // La línea empieza después del ícono y el reloj, y acaba antes de lo que falta
    BoxWithConstraints(Modifier.fillMaxWidth()) { val w = 232.dp; val from = 90.dp; val long = maxWidth - from - 78.dp
        Column(Modifier.offset(x = (from + long * f - w / 2).coerceIn(0.dp, maxWidth - w)).width(w), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(12.dp)).background(Color(0xFF14161F)).border(1.5.dp, Color.White.copy(alpha = 0.55f), RoundedCornerShape(12.dp)), Alignment.Center) {
                if (i != null) androidx.compose.foundation.Image(i.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                else { Picture(sized(m.request.episode?.thumbnail ?: m.request.title.background, "w300"), Modifier.fillMaxSize()); Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = if (m.stills.hopeless) 0.3f else 0.65f))); if (!m.stills.hopeless) Spinner(size = 26.dp) }
            }
            Words(clock(at), 15.sp, FontWeight.Bold)
        }
    }
}

@Composable
private fun Scrubber(m: PlayerModel, bar: FocusRequester, below: FocusRequester) {
    var on by remember { mutableStateOf(false) }; val at = m.aim ?: m.position; val f = if (m.duration > 0) (at / m.duration).toFloat().coerceIn(0f, 1f) else 0f; val was = if (m.duration > 0) (m.position / m.duration).toFloat().coerceIn(0f, 1f) else 0f
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Glyph(if (m.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, 22.dp); Words(clock(at), 13.sp, FontWeight.SemiBold, modifier = Modifier.width(54.dp))
        Box(Modifier.weight(1f).height(26.dp).focusRequester(bar).focusProperties { if (m.aim != null) down = FocusRequester.Cancel else down = below }.onFocusChanged { on = it.isFocused }.onKeyEvent { e ->
            if (e.type != KeyEventType.KeyDown) false else when (e.key) { Key.DirectionLeft -> { m.hop(-1, e.nativeKeyEvent.repeatCount); true }; Key.DirectionRight -> { m.hop(1, e.nativeKeyEvent.repeatCount); true }; Key.DirectionCenter, Key.Enter -> { m.press(); true }; else -> false }
        }.focusable().drawBehind {
            val h = if (on) 8.dp.toPx() else 5.dp.toPx(); val y = (size.height - h) / 2; val r = CornerRadius(h / 2)
            drawRoundRect(Color.White.copy(alpha = 0.34f), Offset(0f, y), Size(size.width, h), r); drawRoundRect(Color.White, Offset(0f, y), Size(size.width * f, h), r)
            if (m.aim != null) drawCircle(Color.White.copy(alpha = 0.6f), h * 0.8f, Offset(size.width * was, size.height / 2)); if (on) drawCircle(Color.White, h * 1.25f, Offset(size.width * f, size.height / 2))
        })
        Words("-" + clock(m.duration - at), 13.sp, FontWeight.SemiBold, modifier = Modifier.width(64.dp), align = TextAlign.End)
    }
}
private fun speed(r: Float) = if (r % 1f == 0f) "${r.toInt()}x" else "${r}x"

@Composable
private fun PanelView(m: PlayerModel, p: PlayerModel.Panel) {
    val app = LocalApp.current
    class Line(val text: String, val on: Boolean, val note: String? = null, val head: Boolean = false, val go: () -> Unit = {})
    val lines = when (p) {
        PlayerModel.Panel.Audio -> m.audio.ifEmpty { listOf(0 to "Una sola pista") }.map { (id, n) -> Line(n, id == m.audioID) { m.pickAudio(id) } }
        PlayerModel.Panel.Speed -> listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f).map { r -> Line(if (r == 1f) "Normal" else speed(r), r == m.rate) { m.pick(r) } }
        PlayerModel.Panel.Captions -> buildList {
            add(Line("Desactivados", m.captionID == null && m.onlineID == null) { m.captionsOff() }); m.captions.forEach { (id, n) -> add(Line(n, id == m.captionID) { m.caption(id) }) }
            add(Line("OpenSubtitles", false, m.onlineNote, true)); val seen = HashMap<String, Int>(); m.online.forEach { h -> val k = (seen[h.label] ?: 0) + 1; seen[h.label] = k; add(Line(if (k > 1) "${h.label} $k" else h.label, h.id == m.onlineID) { m.caption(h) }) }
            if (m.onlineID != null) { add(Line("Sincronía", false, if (m.shift == 0.0) "A tiempo" else "%+.1f s".format(m.shift), true)); add(Line("Adelantar medio segundo", false) { m.nudge(-0.5) }); add(Line("Atrasar medio segundo", false) { m.nudge(0.5) }) }
            add(Line("Tamaño", false, null, true)); for ((n, s) in listOf("Chico" to 21, "Normal" to 26, "Grande" to 32)) add(Line(n, app.captionSize == s) { app.captionSize = s; m.panel = null; m.panel = p })
        }
        PlayerModel.Panel.Episodes -> m.request.title.inSeason(m.request.episode?.season ?: 1).filter { it.isOut() }.map { e -> Line("${e.number}. ${e.name}", e.id == m.request.episode?.id) { m.panel = null; m.open(e) } }
    }
    val start = maxOf(0, lines.indexOfFirst { it.on })
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.35f)), Alignment.CenterEnd) {
        CompositionLocalProvider(LocalPage provides remember(p) { Page(Route.Section(Tab.Home)) }) {
            Column(Modifier.padding(28.dp).width(330.dp).heightIn(max = 470.dp).clip(RoundedCornerShape(24.dp)).background(Color(0xF51B1E2B)).padding(14.dp)) {
                Words(when (p) { PlayerModel.Panel.Audio -> "Audio"; PlayerModel.Panel.Captions -> "Subtítulos"; PlayerModel.Panel.Speed -> "Velocidad"; PlayerModel.Panel.Episodes -> "Temporada ${m.request.episode?.season ?: 1}" }, 14.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 12.dp, top = 4.dp, bottom = 8.dp))
                LazyColumn(state = rememberLazyListState(maxOf(0, start - 3))) { items(lines.size) { i -> val l = lines[i]
                    if (l.head) Row(Modifier.fillMaxWidth().padding(start = 12.dp, top = 12.dp, bottom = 6.dp, end = 12.dp), Arrangement.SpaceBetween) { Words(l.text, 13.sp, FontWeight.SemiBold, Soft); l.note?.let { Words(it, 12.sp, color = Soft) } }
                    else Tap("linea$i", l.go, Modifier.fillMaxWidth(), RoundedCornerShape(12.dp), 1f, false, i == start) { f -> Row(Modifier.fillMaxWidth().background(if (f) Color.White else Color.Transparent).padding(horizontal = 12.dp, vertical = 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) { Words(l.text, 15.sp, FontWeight.SemiBold, if (f) Ink else Color.White, Modifier.weight(1f), 1); if (l.on) Glyph(Icons.Rounded.Check, 19.dp, if (f) Ink else Color.White) } }
                } }
            }
        }
    }
}
