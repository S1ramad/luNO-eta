package mx.kevenloya.luneta.movil

import android.app.PictureInPictureParams
import android.content.Context
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.util.Rational
import android.view.SurfaceView
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.annotation.OptIn
import androidx.compose.animation.*
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeDown
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.ui.SubtitleView
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import mx.kevenloya.luneta.movil.tv.CastDevice
import mx.kevenloya.luneta.movil.tv.CastFinder
import mx.kevenloya.luneta.movil.tv.Remote
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.PlayRequest
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.player.PlayerModel
import mx.kevenloya.luneta.tele.player.Stills
import mx.kevenloya.luneta.tele.ui.*

enum class Panel { Info, People, Episodes, Audio, Captions, Speed, Cast; val low get() = this == Info || this == People || this == Episodes }

/** Lo que se puede hacer con una película, esté aquí o en la TV. */
abstract class Deck {
    abstract val request: PlayRequest; abstract val position: Double; abstract val duration: Double; abstract val playing: Boolean; abstract val waiting: Boolean; abstract val problem: String?; abstract val canNext: Boolean
    abstract val audio: List<Pair<Int, String>>; abstract val audioID: Int?; abstract val captions: List<Pair<Int, String>>; abstract val captionID: Int?; abstract val online: List<SubHit>; abstract val onlineID: String?; abstract val note: String?; abstract val shift: Double; abstract val rate: Float; abstract val stills: Stills
    abstract fun toggle(); abstract fun go(s: Double); abstract fun pickAudio(id: Int); abstract fun captionsOff(); abstract fun caption(id: Int); abstract fun caption(h: SubHit); abstract fun nudge(d: Double); abstract fun pick(r: Float); abstract fun next(); abstract fun openEpisode(e: Episode); abstract fun retry()
    open fun poke() {}
    /** El audio se puede adelantar o atrasar; en la TV no. */
    open val lag: Double? = null; open fun lag(d: Double) {}
    private var shown by mutableStateOf<Panel?>(null)
    var panel: Panel? get() = shown; set(v) { shown = v; paneled(v != null); poke() }
    protected open fun paneled(on: Boolean) {}
    var dragging by mutableStateOf<Double?>(null); var people by mutableStateOf<List<Person>?>(null)
    fun jump(d: Double) = go(position + d)
}

private class LocalDeck(val m: PlayerModel) : Deck() {
    override val request get() = m.request; override val position get() = m.position; override val duration get() = m.duration; override val playing get() = m.playing; override val waiting get() = m.waiting; override val problem get() = m.problem; override val canNext get() = m.canNext
    override val audio get() = m.audio; override val audioID get() = m.audioID; override val captions get() = m.captions; override val captionID get() = m.captionID; override val online get() = m.online; override val onlineID get() = m.onlineID; override val note get() = m.onlineNote; override val shift get() = m.shift; override val rate get() = m.rate; override val stills get() = m.stills
    override fun toggle() = m.toggle(); override fun go(s: Double) { m.go(s); m.poke() }; override fun pickAudio(id: Int) { m.pickAudio(id); m.poke() }; override fun captionsOff() { m.captionsOff(); m.poke() }; override fun caption(id: Int) { m.caption(id); m.poke() }; override fun caption(h: SubHit) { m.caption(h); m.poke() }
    override fun nudge(d: Double) = m.nudge(d); override fun pick(r: Float) = m.pick(r); override fun next() = m.next(); override fun openEpisode(e: Episode) = m.open(e); override fun retry() = m.retry(); override fun poke() = m.poke()
    override fun paneled(on: Boolean) { m.panel = if (on) PlayerModel.Panel.Speed else null }
    private var late by mutableDoubleStateOf(0.0); init { LagFactory.micros = 0 }
    override val lag: Double get() = late
    override fun lag(d: Double) { late = if (d == 0.0) 0.0 else (((late + d) * 20).roundToInt() / 20.0).coerceIn(-5.0, 5.0); LagFactory.micros = (late * 1e6).toLong() }
    var filled by mutableStateOf(false); var hop by mutableStateOf<Double?>(null)
    /** Doble toque a un lado: 10 segundos; seguidos se van sumando. */
    fun leap(d: Double) { val h = hop; hop = if (h != null && h * d > 0) h + d else d; go(position + d) }
}

/** Deja mover el audio respecto al video: el reloj de la película se corre lo que pidas. */
@OptIn(UnstableApi::class)
class LagFactory(context: Context) : DefaultRenderersFactory(context) {
    override fun buildAudioSink(context: Context, floats: Boolean, params: Boolean): AudioSink? = super.buildAudioSink(context, floats, params)?.let { Late(it) }
    private class Late(s: AudioSink) : ForwardingAudioSink(s) { override fun getCurrentPositionUs(ended: Boolean): Long { val t = super.getCurrentPositionUs(ended); return if (t == AudioSink.CURRENT_POSITION_NOT_SET) t else t + micros } }
    companion object { @Volatile var micros = 0L }
}

/** Lo que está en la TV; hay uno a la vez. */
object Casting {
    var remote by mutableStateOf<Remote?>(null); private set
    private var finder: CastFinder? = null
    fun finder(c: Context) = finder ?: CastFinder(c).also { finder = it }
    fun send(c: Context, app: AppModel, r: PlayRequest, d: CastDevice, at: Double, audio: String?, cues: List<Cue>, onlineID: String?, online: List<SubHit>, rate: Float) {
        remote?.close(); remote = Remote(c.applicationContext, app, r, d, at, audio, cues, onlineID, online, rate, finder(c)) { x -> if (remote === x) { remote = null; if (app.playing === x.given) app.playing = null } }
    }
    /** Otra película en la misma TV. */
    fun play(c: Context, app: AppModel, r: PlayRequest) { val old = remote ?: return; send(c, app, r, old.device, startOf(app, r), null, emptyList(), null, emptyList(), 1f) }
    fun startOf(app: AppModel, r: PlayRequest) = app.library.progressFor(r.videoID).let { p -> if (p != null && !p.isFinished && p.position > 61) maxOf(0.0, p.position - 5) else 0.0 }
    /** Deja de transmitir. here: la película regresa a este aparato, justo donde iba. */
    fun stop(app: AppModel, here: Boolean) { val x = remote ?: return; val at = x.position; remote = null; x.close(); app.playing = if (here) x.request.copy(at = at) else null }
}

@Composable
fun PlayerPage(r: PlayRequest) {
    val app = LocalApp.current; val c = LocalContext.current; val x = Casting.remote
    if (x != null) { LaunchedEffect(r) { if (x.given !== r) Casting.play(c, app, r) }; RemotePage(x) } else LocalPlayer(r)
}

// El reproductor de este aparato

@OptIn(UnstableApi::class)
@Composable
private fun LocalPlayer(r: PlayRequest) {
    val app = LocalApp.current; val c = LocalContext.current; val big = LocalBig.current; val act = LocalActivity.current; val main = act as? MainActivity
    val m = remember(r) { PlayerModel(c.applicationContext, r, app, MainScope()) }; val deck = remember(m) { LocalDeck(m) }; val owner = LocalLifecycleOwner.current; val tiny = main?.tiny == true
    var ratio by remember { mutableFloatStateOf(16f / 9f) }; val canFloat = remember { c.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }
    fun shape() = PictureInPictureParams.Builder().setAspectRatio(Rational((ratio.coerceIn(0.45f, 2.35f) * 1000).roundToInt(), 1000)).apply { if (Build.VERSION.SDK_INT >= 31) { setAutoEnterEnabled(m.playing && m.problem == null); setSeamlessResizeEnabled(true) } }.build()
    fun float() { deck.panel = null; m.controls = false; runCatching { act?.enterPictureInPictureMode(shape()) } }
    DisposableEffect(m) {
        val l = object : androidx.media3.common.Player.Listener { override fun onVideoSizeChanged(v: androidx.media3.common.VideoSize) { if (v.height > 0) ratio = v.width * v.pixelWidthHeightRatio / v.height } }; m.player.addListener(l)
        // Al salir se pausa, no se cierra: al regresar sigue donde ibas
        val o = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_STOP && m.player.playWhenReady) m.toggle() }; owner.lifecycle.addObserver(o); val keys = Keys(c.applicationContext, m)
        onDispose { owner.lifecycle.removeObserver(o); m.player.removeListener(l); keys.close(); m.close(); LagFactory.micros = 0 }
    }
    if (act != null) DisposableEffect(Unit) {
        val bars = WindowCompat.getInsetsController(act.window, act.window.decorView); bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; bars.hide(WindowInsetsCompat.Type.systemBars()); if (!big) act.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        if (Build.VERSION.SDK_INT >= 28) act.window.attributes = act.window.attributes.apply { layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
        onDispose { bars.show(WindowInsetsCompat.Type.systemBars()); if (!big) act.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT; main?.onLeave = null; if (Build.VERSION.SDK_INT >= 31) runCatching { act.setPictureInPictureParams(PictureInPictureParams.Builder().setAutoEnterEnabled(false).build()) } }
    }
    if (canFloat && main != null) { SideEffect { main.onLeave = { if (Build.VERSION.SDK_INT < 31 && m.playing && m.problem == null) float() } }; if (Build.VERSION.SDK_INT >= 31) LaunchedEffect(m.playing, m.problem, ratio) { runCatching { main.setPictureInPictureParams(shape()) } } }
    val view = LocalView.current; DisposableEffect(m.playing) { view.keepScreenOn = m.playing; onDispose { view.keepScreenOn = false } }
    LaunchedEffect(tiny) { if (tiny) { deck.panel = null; m.controls = false } }
    PlayerFace(deck, tiny, if (canFloat && main != null) ::float else null, { d -> val at = m.position; Casting.send(c, app, r, d, at, m.audio.firstOrNull { it.first == m.audioID }?.second, m.words, m.onlineID, m.online, m.rate) }) { fill ->
        BoxWithConstraints(Modifier.fillMaxSize().clipToBounds(), Alignment.Center) {
            val wide = ratio >= maxWidth / maxHeight; val s = if (wide != fill) Modifier.requiredSize(maxWidth, maxWidth / ratio) else Modifier.requiredSize(maxHeight * ratio, maxHeight)
            AndroidView({ SurfaceView(it).apply { m.player.setVideoSurfaceView(this) } }, s, onRelease = { v -> m.player.clearVideoSurfaceView(v) })
        }
    }
}

/** Los botones de los audífonos, la pantalla bloqueada y la ventanita. */
private class Keys(c: Context, private val m: PlayerModel) : androidx.media3.common.Player.Listener {
    private val s = MediaSession(c, "luneta")
    init {
        s.setCallback(object : MediaSession.Callback() { override fun onPlay() { if (!m.playing) m.toggle() }; override fun onPause() { if (m.playing) m.toggle() }; override fun onSeekTo(p: Long) { m.go(p / 1000.0) }; override fun onFastForward() { m.go(m.position + 10) }; override fun onRewind() { m.go(m.position - 10) }; override fun onSkipToNext() { m.next() } })
        m.player.addListener(this); s.isActive = true; tell()
    }
    override fun onEvents(p: androidx.media3.common.Player, e: androidx.media3.common.Player.Events) = tell()
    private fun tell() {
        val p = m.player; val e = m.request.episode; val on = when { p.playWhenReady && p.playbackState == androidx.media3.common.Player.STATE_BUFFERING -> PlaybackState.STATE_BUFFERING; p.playWhenReady -> PlaybackState.STATE_PLAYING; else -> PlaybackState.STATE_PAUSED }
        s.setPlaybackState(PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_FAST_FORWARD or PlaybackState.ACTION_REWIND or if (m.canNext) PlaybackState.ACTION_SKIP_TO_NEXT else 0L).setState(on, p.currentPosition, m.rate).build())
        s.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, e?.name ?: m.request.title.name).putString(MediaMetadata.METADATA_KEY_ARTIST, e?.let { "${m.request.title.name}, ${it.code}" } ?: "Luneta").putLong(MediaMetadata.METADATA_KEY_DURATION, maxOf(0, p.duration)).build())
    }
    fun close() { m.player.removeListener(this); s.isActive = false; s.release() }
}

private val CardInk = Color(0xFF212033)

/** Todo lo que va encima del video, igual que en iPhone y iPad. */
@OptIn(UnstableApi::class)
@Composable
private fun PlayerFace(d: LocalDeck, tiny: Boolean, float: (() -> Unit)?, cast: (CastDevice) -> Unit, surface: @Composable (Boolean) -> Unit) {
    val app = LocalApp.current; val m = d.m; val pad = LocalBig.current; val calm = tween<Float>(200); var size by remember { mutableIntStateOf(app.captionSize) }
    BackHandler { if (d.panel != null) d.panel = null else app.playing = null }
    LaunchedEffect(d.hop) { if (d.hop != null) { delay(700); d.hop = null } }
    fun touch() { if (d.panel != null) d.panel = null else if (m.controls && m.problem == null) m.controls = false else m.poke() }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        surface(d.filled)
        if (tiny) { m.line?.let { Caption(it, 11f, Modifier.align(Alignment.BottomCenter).padding(bottom = 6.dp)) }; return@Box }
        Box(Modifier.fillMaxSize().semantics { contentDescription = "Video" }
            .pointerInput(d) { awaitEachGesture { awaitFirstDown(false); var z = 1f; var two = false; do { val e = awaitPointerEvent(); if (e.changes.count { it.pressed } > 1) { two = true; z *= e.calculateZoom(); e.changes.forEach { it.consume() } } } while (e.changes.any { it.pressed }); if (two) { if (z > 1.12f) d.filled = true else if (z < 0.88f) d.filled = false } } }
            .pointerInput(d) { detectTapGestures(onDoubleTap = { d.leap(if (it.x < this.size.width / 2) -10.0 else 10.0) }, onTap = { touch() }) })
        val up = m.controls && m.problem == null
        // Todos los subtítulos se ven igual: los del archivo también los dibuja la app. Los que vienen como imagen se quedan como vienen
        val own = m.embedded.takeIf { l -> l.isNotEmpty() && l.none { it.bitmap != null } }?.mapNotNull { it.text?.toString()?.trim()?.ifEmpty { null } }?.joinToString("\n")
        if (m.line == null && own == null && m.embedded.isNotEmpty()) AndroidView({ SubtitleView(it) }, Modifier.fillMaxSize().padding(bottom = if (up) (if (pad) 180.dp else 118.dp) else 10.dp)) { v -> v.setCues(m.embedded) }
        if (m.problem == null) (m.line ?: own?.ifEmpty { null })?.let { Caption(it, (if (up) minOf(17, size) else size) * if (pad) 1.4f else 1f, Modifier.align(Alignment.BottomCenter).padding(horizontal = if (pad) 48.dp else 90.dp).padding(bottom = if (up) (if (pad) 190.dp else 128.dp) else if (pad) 44.dp else 20.dp)) }
        d.hop?.let { h -> Column(Modifier.align(if (h < 0) Alignment.CenterStart else Alignment.CenterEnd).padding(horizontal = if (pad) 120.dp else 60.dp).size(110.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.4f)), Arrangement.spacedBy(6.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Glyph(if (h < 0) Icons.Rounded.FastRewind else Icons.Rounded.FastForward, 34.dp); Words("${abs(h).toInt()} s", 16.sp, FontWeight.Bold) } }
        if (m.problem != null) Failure(d, "Elegir otra versión") { app.playing = null } else if (!m.controls && m.waiting) Spinner(Modifier.align(Alignment.Center), 44.dp)
        // "Saltar intro" se queda encima de todo mientras acaba de empezar, o mientras se ven los controles
        val part = m.offer; AnimatedVisibility(part != null && d.panel == null && (m.fresh || up) && m.problem == null, Modifier.zIndex(2f).align(Alignment.BottomEnd).padding(end = if (pad) 28.dp else 32.dp, bottom = if (up) (if (pad) 190.dp else 158.dp) else if (pad) 44.dp else 28.dp), enter = fadeIn(calm), exit = fadeOut(calm)) { val t = remember { part?.text ?: "" }
            Row(Modifier.height(46.dp).tap(t) { m.skip() }.clip(RoundedCornerShape(12.dp)).background(Color.White).padding(start = 14.dp, end = 18.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Glyph(Icons.Rounded.SkipNext, 22.dp, Ink); Words(t, 15.sp, FontWeight.SemiBold, Ink, lines = 1) } }
        AnimatedVisibility(up, enter = fadeIn(calm), exit = fadeOut(calm)) { Controls(d, pad, float, cast, size) { size = it; app.captionSize = it } }
    }
}

@Composable
private fun Caption(t: String, size: Float, modifier: Modifier) = BasicText(t, modifier.clip(RoundedCornerShape(8.dp)).background(Color.Black.copy(alpha = 0.5f)).padding(horizontal = 12.dp, vertical = 4.dp), TextStyle(Color.White, size.sp, FontWeight.SemiBold, fontFamily = Inter, textAlign = TextAlign.Center, lineHeight = (size * 1.22f).sp, shadow = Shadow(Color.Black, Offset(0f, 1f), 4f)))

@Composable
private fun Controls(d: LocalDeck, pad: Boolean, float: (() -> Unit)?, cast: (CastDevice) -> Unit, size: Int, resize: (Int) -> Unit) {
    val app = LocalApp.current; val p = d.panel; val side = p != null && !p.low; val edge = WindowInsets.displayCutout.asPaddingValues(); val dir = androidx.compose.ui.unit.LayoutDirection.Ltr; val rim = if (pad) 24.dp else maxOf(28.dp, edge.calculateLeftPadding(dir), edge.calculateRightPadding(dir))
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.55f), 0.34f to Color.Black.copy(alpha = 0.12f), 0.5f to Color.Black.copy(alpha = 0.12f), 1f to Color.Black.copy(alpha = 0.85f)))) {
        if (p != null) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.3f)).pointerInput(d) { detectTapGestures { d.panel = null } }.semantics { contentDescription = "Cerrar panel" })
        Column(Modifier.fillMaxSize().padding(horizontal = rim, vertical = if (pad) 20.dp else 12.dp)) {
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                RoundGlass(Icons.Rounded.Close, "Cerrar") { app.playing = null }
                if (float != null) RoundGlass(Icons.Rounded.PictureInPictureAlt, "Imagen flotante", onClick = float)
                RoundGlass(Icons.Rounded.Cast, "Mandar a Chromecast") { d.panel = if (p == Panel.Cast) null else Panel.Cast }
                Spacer(Modifier.weight(1f)); RoundGlass(if (d.filled) Icons.Rounded.CloseFullscreen else Icons.Rounded.OpenInFull, if (d.filled) "Ver completo" else "Llenar la pantalla") { d.filled = !d.filled; d.poke() }; Volume { d.poke() }
            }
            Spacer(Modifier.weight(1f))
            Column(Modifier.alpha(if (side && !pad) 0f else 1f), Arrangement.spacedBy(if (pad) 12.dp else 6.dp)) {
                if (p != null && p.low) LowerCard(d, p, pad) else { Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Alignment.Bottom) { Heading(d, Modifier.weight(1f)); Tools(d) }; Timeline(d) }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for ((t, k) in listOf("Información" to Panel.Info, "Reparto" to Panel.People, "Episodios" to Panel.Episodes)) if (k != Panel.Episodes || d.request.title.episodes.isNotEmpty()) { val on = p == k
                    Box(Modifier.height(44.dp).tap(t, chosen = on) { d.panel = if (on) null else k }, Alignment.Center) { Box(Modifier.height(34.dp).clip(CircleShape).background(if (on) Color.White else Color.White.copy(alpha = 0.14f)).padding(horizontal = 16.dp), Alignment.Center) { Words(t, 14.sp, FontWeight.SemiBold, if (on) Ink else Color.White, lines = 1) } } } }
            }
        }
        if (p == null) Transport(d, if (pad) 64.dp else 44.dp, Modifier.align(Alignment.Center))
        if (p != null && side) PanelCard(d, p, pad, size, resize, cast, if (p == Panel.Cast) Modifier.align(Alignment.TopStart).padding(top = if (pad) 76.dp else 64.dp, start = rim, bottom = 12.dp) else Modifier.align(Alignment.BottomEnd).padding(bottom = if (pad) 170.dp else 8.dp, end = rim, top = 8.dp))
    }
}

/** El volumen del aparato. */
@Composable
private fun Volume(touched: () -> Unit) {
    val c = LocalContext.current; val a = remember { c.getSystemService(Context.AUDIO_SERVICE) as AudioManager }; val top = remember { maxOf(1, a.getStreamMaxVolume(AudioManager.STREAM_MUSIC)) }
    fun now() = a.getStreamVolume(AudioManager.STREAM_MUSIC) / top.toFloat()
    var level by remember { mutableFloatStateOf(now()) }; var held by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { while (true) { delay(400); if (!held) level = now() } }
    Row(Modifier.size(170.dp, 44.dp).dark(CircleShape).padding(start = 12.dp, end = 16.dp).semantics { contentDescription = "Volumen, ${(level * 100).roundToInt()} por ciento" }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
        Glyph(if (level == 0f) Icons.AutoMirrored.Rounded.VolumeOff else if (level < 0.5f) Icons.AutoMirrored.Rounded.VolumeDown else Icons.AutoMirrored.Rounded.VolumeUp, 20.dp)
        Box(Modifier.weight(1f).fillMaxHeight().pointerInput(Unit) { awaitEachGesture { val f = awaitFirstDown(); held = true; fun set(x: Float) { level = (x / size.width).coerceIn(0f, 1f); a.setStreamVolume(AudioManager.STREAM_MUSIC, (level * top).roundToInt(), 0); touched() }; set(f.position.x); while (true) { val e = awaitPointerEvent(); val k = e.changes.firstOrNull() ?: break; if (!k.pressed) break; set(k.position.x); k.consume() }; held = false } }, Alignment.CenterStart) {
            val h = if (held) 9.dp else 6.dp; Box(Modifier.fillMaxWidth().height(h).clip(CircleShape).background(Color.White.copy(alpha = 0.32f))) { Box(Modifier.fillMaxWidth(level).fillMaxHeight().background(Color.White)) }
        }
    }
}

// Piezas compartidas con el control de la TV

@Composable
private fun Transport(d: Deck, gap: Dp, modifier: Modifier = Modifier) = Row(modifier, Arrangement.spacedBy(gap), Alignment.CenterVertically) {
    RoundGlass(Icons.Rounded.Replay10, "Retroceder 10 segundos", size = 58.dp) { d.jump(-10.0) }
    if (d.waiting) Box(Modifier.size(78.dp).dark(CircleShape), Alignment.Center) { Spinner(size = 36.dp) } else RoundGlass(if (d.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (d.playing) "Pausar" else "Reproducir", size = 78.dp) { d.toggle() }
    RoundGlass(Icons.Rounded.Forward10, "Adelantar 10 segundos", size = 58.dp) { d.jump(10.0) }
}
@Composable
private fun Heading(d: Deck, modifier: Modifier) = Column(modifier, Arrangement.spacedBy(1.dp)) { val e = d.request.episode; if (e != null) Words("${d.request.title.name}, ${e.code}", 13.sp, FontWeight.Medium, Color.White.copy(alpha = 0.88f), lines = 1); Words(e?.name ?: d.request.title.name, 21.sp, FontWeight.Bold, lines = 1) }
private fun speedName(r: Float) = (if (r == r.toInt().toFloat()) "${r.toInt()}" else "$r") + "x"
/** Velocidad, audio, subtítulos y siguiente. */
@Composable
private fun Tools(d: Deck) = Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    fun open(p: Panel) { d.panel = if (d.panel == p) null else p }
    if (d.rate == 1f) RoundGlass(Icons.Rounded.Speed, "Velocidad") { open(Panel.Speed) } else Box(Modifier.size(44.dp).tap("Velocidad, ${speedName(d.rate)}") { open(Panel.Speed) }.dark(CircleShape), Alignment.Center) { Words(speedName(d.rate), 13.sp, FontWeight.Bold, lines = 1) }
    RoundGlass(Icons.Rounded.GraphicEq, "Audio") { open(Panel.Audio) }
    RoundGlass(if (d.onlineID != null || d.captionID != null) Icons.Rounded.Subtitles else Icons.Rounded.ClosedCaptionOff, "Subtítulos") { open(Panel.Captions) }
    if (d.canNext) RoundGlass(Icons.Rounded.SkipNext, "Siguiente episodio") { d.next() }
}
/** "1:02:07" o "45:12" */
internal fun clock(s: Double): String { val t = maxOf(0, s.toInt()); val h = t / 3600; return if (h > 0) "%d:%02d:%02d".format(Locale.US, h, t / 60 % 60, t % 60) else "%d:%02d".format(Locale.US, t / 60, t % 60) }

@Composable
private fun Timeline(d: Deck) { val at = d.dragging ?: d.position
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Words(clock(at), 13.sp, FontWeight.SemiBold, modifier = Modifier.width(62.dp), lines = 1); Scrubber(d, Modifier.weight(1f)); Words("-" + clock(d.duration - at), 13.sp, FontWeight.SemiBold, modifier = Modifier.width(66.dp), lines = 1, align = TextAlign.End) } }

@Composable
private fun Scrubber(d: Deck, modifier: Modifier) {
    val pad = LocalBig.current; val total = maxOf(d.duration, 1.0); val on = d.dragging != null; val f = ((d.dragging ?: d.position) / total).toFloat().coerceIn(0f, 1f); val w = if (pad) 256.dp else 176.dp; val h = w * 9f / 16f
    // Al soltar, la vista previa se queda un momento mientras la película llega a ese minuto
    var look by remember { mutableStateOf<Double?>(null) }; LaunchedEffect(d.dragging) { val x = d.dragging; if (x != null) look = x else if (look != null) { d.stills.rest(); delay(1500); look = null } }
    BoxWithConstraints(modifier.height(32.dp).semantics { contentDescription = "Posición, ${clock(d.position)}" }.pointerInput(d) { awaitEachGesture {
        val a = awaitFirstDown(); if (d.duration <= 60) return@awaitEachGesture; a.consume(); fun set(x: Float) { val t = (x / size.width).coerceIn(0f, 1f) * d.duration; d.dragging = t; d.stills.ask(t); d.poke() }; set(a.position.x)
        while (true) { val e = awaitPointerEvent(); val k = e.changes.firstOrNull { it.id == a.id } ?: break; if (!k.pressed) break; set(k.position.x); k.consume() }; d.dragging?.let { t -> d.dragging = null; d.go(t) } } }, Alignment.CenterStart) {
        val long = maxWidth; val thick = if (on) 10.dp else 7.dp; val knob = if (on) 24.dp else 18.dp
        Box(Modifier.fillMaxWidth().height(thick).clip(CircleShape).background(Color.White.copy(alpha = 0.36f))) { Box(Modifier.fillMaxWidth(f).fillMaxHeight().background(Color.White)) }
        Box(Modifier.offset(x = long * f - knob / 2).size(knob).shadow(3.dp, CircleShape).background(Color.White, CircleShape))
        look?.let { t -> val i = d.stills.near(t)
            Box(Modifier.align(Alignment.TopStart).wrapContentSize(Alignment.TopStart, true).offset(x = (long * (t / total).toFloat() - w / 2).coerceIn(0.dp, maxOf(0.dp, long - w)), y = -h - 10.dp).size(w, h).clip(RoundedCornerShape(12.dp)).background(Color.Black).border(1.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(12.dp)), Alignment.Center) {
                if (i != null) Image(i.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) else { Picture(sized(d.request.title.background, "w300"), Modifier.fillMaxSize().blur(14.dp).alpha(0.5f)); if (!d.stills.hopeless) Spinner(size = 22.dp) }
                Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 6.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.65f)).padding(horizontal = 8.dp, vertical = 3.dp)) { Words(clock(t), 13.sp, FontWeight.Bold) }
            }
        }
    }
}

@Composable
private fun Failure(d: Deck, other: String, act: () -> Unit) = Column(Modifier.fillMaxSize().padding(30.dp), Arrangement.spacedBy(16.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
    Words(d.problem ?: "", 18.sp, FontWeight.SemiBold, align = TextAlign.Center)
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        @Composable fun pill(t: String, f: () -> Unit) = Box(Modifier.height(44.dp).tap(t, onClick = f).clip(CircleShape).background(Color(0xFF2A2C38)).border(0.8.dp, Color.White.copy(alpha = 0.16f), CircleShape).padding(horizontal = 16.dp), Alignment.Center) { Words(t, 14.sp, FontWeight.SemiBold, lines = 1) }
        pill("Intentar de nuevo") { d.retry() }; pill(other, act) }
}

// Paneles

@Composable
private fun PanelCard(d: Deck, p: Panel, pad: Boolean, size: Int, resize: (Int) -> Unit, cast: (CastDevice) -> Unit, modifier: Modifier) {
    val low = if (pad) 310.dp else if (p == Panel.Captions && d.onlineID != null) 148.dp else if (p == Panel.Audio && d.lag != null) 190.dp else 240.dp
    Column(modifier.width(if (p == Panel.Captions) 390.dp else if (p == Panel.Speed) 220.dp else 330.dp).clip(RoundedCornerShape(26.dp)).background(CardInk.copy(alpha = 0.97f)).border(1.dp, Color.White.copy(alpha = 0.2f), RoundedCornerShape(26.dp)).pointerInput(Unit) { detectTapGestures { } }.padding(12.dp), Arrangement.spacedBy(6.dp)) {
        Words(when (p) { Panel.Audio -> "Audio"; Panel.Captions -> "Subtítulos"; Panel.Speed -> "Velocidad"; else -> "Mandar a la TV" }, 13.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 12.dp, top = 2.dp))
        @Composable fun rows(c: @Composable ColumnScope.() -> Unit) = Column(Modifier.fillMaxWidth().heightIn(max = low).verticalScroll(rememberScrollState()), Arrangement.spacedBy(2.dp), content = c)
        when (p) {
            Panel.Audio -> { rows { if (d.audio.isEmpty()) Note("Una sola pista"); for ((id, n) in d.audio) Choice(n, id == d.audioID) { d.pickAudio(id) } }; d.lag?.let { Stepper("Sincronía", it, "Adelantar audio", "Atrasar audio", 0.05) { x -> d.lag(x); d.poke() } } }
            Panel.Captions -> {
                rows {
                    Choice("Desactivados", d.captionID == null && d.onlineID == null) { d.captionsOff() }; for ((id, n) in d.captions) Choice(n, id == d.captionID && d.onlineID == null) { d.caption(id) }
                    Words("OpenSubtitles", 13.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 12.dp, top = 8.dp)); d.note?.let { Note(it) }
                    d.online.forEachIndexed { i, h -> val n = d.online.take(i + 1).count { it.label == h.label }; Choice(if (n > 1) "${h.label} $n" else h.label, h.id == d.onlineID) { d.caption(h) } }
                }
                if (d.onlineID != null) { Stepper("Sincronía", d.shift, "Adelantar subtítulos", "Atrasar subtítulos", 0.25) { d.nudge(it); d.poke() }
                    if (d is LocalDeck) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Words("Tamaño", 14.sp, FontWeight.Medium, modifier = Modifier.weight(1f).padding(start = 12.dp)); Small(Icons.Rounded.TextDecrease, "Letra más chica") { resize(maxOf(16, size - 3)); d.poke() }; Small(Icons.Rounded.TextIncrease, "Letra más grande") { resize(minOf(37, size + 3)); d.poke() } } }
            }
            Panel.Speed -> rows { for (r in listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)) Choice(if (r == 1f) "Normal" else speedName(r), d.rate == r) { d.pick(r); d.poke() } }
            else -> { val c = LocalContext.current; val f = remember { Casting.finder(c) }; DisposableEffect(Unit) { f.start(); onDispose { f.stop() } }
                if (f.devices.isEmpty()) { Row(Modifier.padding(12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Spinner(size = 22.dp); Words("Buscando TVs en tu Wi-Fi…", 15.sp, FontWeight.Medium) }; Hint("Tu Chromecast o Google TV debe estar en el mismo Wi-Fi.") }
                else { rows { for (x in f.devices) Choice(x.name, false, Icons.Rounded.Tv) { d.panel = null; cast(x) } }; Hint("El video pasa por este aparato: déjalo prendido y con Luneta abierta.") } }
        }
    }
}
@Composable private fun Note(t: String) = Box(Modifier.height(36.dp).padding(horizontal = 12.dp), Alignment.CenterStart) { Words(t, 14.sp, color = Soft) }
@Composable private fun Hint(t: String) = Words(t, 13.sp, color = Soft, modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 6.dp))
@Composable private fun Choice(t: String, on: Boolean, icon: ImageVector? = null, f: () -> Unit) = Row(Modifier.fillMaxWidth().height(44.dp).tap(t, chosen = on, onClick = f).clip(RoundedCornerShape(13.dp)).background(Color.White.copy(alpha = if (on) 0.18f else 0f)).padding(horizontal = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { if (icon != null) Glyph(icon, 20.dp); Words(t, 15.sp, FontWeight.Medium, modifier = Modifier.weight(1f), lines = 1); if (on) Glyph(Icons.Rounded.Check, 18.dp) }
@Composable private fun Small(i: ImageVector, label: String, f: () -> Unit) = Box(Modifier.size(44.dp, 40.dp).tap(label, onClick = f).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.14f)), Alignment.Center) { Glyph(i, 20.dp) }
@Composable private fun Stepper(name: String, v: Double, less: String, more: String, step: Double, f: (Double) -> Unit) = Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
    Words(name, 14.sp, FontWeight.Medium, modifier = Modifier.weight(1f).padding(start = 12.dp)); Small(Icons.Rounded.Remove, less) { f(-step) }
    Box(Modifier.size(62.dp, 40.dp).tap("$name en cero") { f(0.0) }, Alignment.Center) { Words(if (v == 0.0) "0 s" else "%+.2f s".format(Locale.US, v), 13.sp, FontWeight.SemiBold, lines = 1) }; Small(Icons.Rounded.Add, more) { f(step) }
}

/** Información, reparto y episodios: sube desde abajo sin parar el video. */
@Composable
private fun LowerCard(d: Deck, p: Panel, pad: Boolean) {
    val app = LocalApp.current; val t = d.request.title; val e = d.request.episode
    Box(Modifier.fillMaxWidth().height(if (pad) 240.dp else 160.dp).clip(RoundedCornerShape(24.dp)).background(CardInk.copy(alpha = 0.94f)).border(1.dp, Color.White.copy(alpha = 0.18f), RoundedCornerShape(24.dp)).pointerInput(Unit) { detectTapGestures { } }, Alignment.Center) {
        when (p) {
            Panel.Info -> Row(Modifier.fillMaxSize().padding(16.dp), Arrangement.spacedBy(18.dp)) {
                Photo(sized(e?.thumbnail ?: t.background ?: t.poster, "w780"), Modifier.fillMaxHeight().aspectRatio(16f / 9f).clip(RoundedCornerShape(14.dp)))
                Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp)) {
                    Words(e?.name ?: t.name, if (pad) 24.sp else 19.sp, FontWeight.Bold, lines = 1); Words(listOfNotNull(e?.let { "${t.name}, ${it.code}" }, facts(t), d.request.version.name).filter { it.isNotEmpty() }.joinToString("  ·  "), 13.sp, FontWeight.Medium, Soft, lines = 1)
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) { Words(e?.overview ?: t.overview ?: "Sin descripción", if (pad) 16.sp else 14.sp) }
                }
                Column(Modifier.width(168.dp), Arrangement.spacedBy(8.dp)) { @Composable fun act(n: String, i: ImageVector, f: () -> Unit) = Row(Modifier.fillMaxWidth().height(44.dp).tap(n, onClick = f).clip(CircleShape).background(Color.White.copy(alpha = 0.15f)), Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) { Glyph(i, 19.dp); Words(n, 14.sp, FontWeight.SemiBold, lines = 1) }
                    val on = app.library.isLiked(t.id); act("Desde el inicio", Icons.Rounded.RestartAlt) { d.panel = null; d.go(0.0) }; act(if (on) "En Mi lista" else "Mi lista", if (on) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder) { app.toggleLike(t); d.poke() } }
            }
            Panel.People -> { LaunchedEffect(d) { if (d.people == null) d.people = (try { Addon.standard.people(t.kind, t.id).cast } catch (x: Trouble) { emptyList() }).ifEmpty { t.cast.map { Person(null, it) } } }; val l = d.people
                if (l == null) Spinner() else if (l.isEmpty()) Words("No hay datos del reparto.", 15.sp, color = Soft)
                else LazyRow(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) { items(l.size) { i -> val x = l[i]; Column(Modifier.width(if (pad) 130.dp else 98.dp), Arrangement.spacedBy(5.dp), Alignment.CenterHorizontally) { FaceView(x.name, x.photo, if (pad) 110.dp else 80.dp); Words(x.name, 12.sp, FontWeight.SemiBold, lines = 1); Words(x.role ?: "", 11.sp, color = Soft, lines = 1) } } }
            }
            else -> { val l = remember(e?.season) { t.inSeason(e?.season ?: 1) }; val s = rememberLazyListState(maxOf(0, l.indexOfFirst { it.id == e?.id })); val w = if (pad) 230.dp else 160.dp
                LazyRow(Modifier.fillMaxSize(), s, PaddingValues(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) { items(l.size, { l[it].id }) { i -> val x = l[i]; val on = x.id == e?.id
                    Column(Modifier.width(w).alpha(if (x.isOut()) 1f else 0.5f).tap("${x.number}. ${x.name}", x.isOut(), on) { if (!on) { d.panel = null; d.openEpisode(x) } }, Arrangement.spacedBy(3.dp)) { Photo(sized(x.thumbnail ?: t.background, "w500"), Modifier.size(w, w * 9f / 16f).clip(RoundedCornerShape(11.dp)).then(if (on) Modifier.border(2.5.dp, Color.White, RoundedCornerShape(11.dp)) else Modifier)); Words("${x.number}. ${x.name}", 13.sp, FontWeight.SemiBold, lines = 1) } } }
            }
        }
    }
}

// Control mientras el video está en la TV

@Composable
private fun RemotePage(x: Remote) {
    val app = LocalApp.current; val pad = LocalBig.current; val t = x.request.title; val e = x.request.episode; BackHandler { if (x.panel != null) x.panel = null else app.playing = null }
    Box(Modifier.fillMaxSize().background(Ink).pointerInput(Unit) { detectTapGestures { } }, Alignment.Center) {
        if (Build.VERSION.SDK_INT >= 31) Picture(sized(t.background ?: t.poster, "w780"), Modifier.fillMaxSize().blur(50.dp).alpha(0.55f)) else Picture(sized(t.background ?: t.poster, "w300"), Modifier.fillMaxSize().alpha(0.18f)); Box(Modifier.fillMaxSize().background(Ink.copy(alpha = 0.45f)))
        Column(Modifier.safeDrawingPadding().widthIn(max = 480.dp).fillMaxSize().padding(20.dp), Arrangement.spacedBy(20.dp), Alignment.CenterHorizontally) {
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                RoundGlass(Icons.Rounded.KeyboardArrowDown, "Minimizar") { app.playing = null }
                Box(Modifier.weight(1f), Alignment.Center) { Row(Modifier.height(44.dp).dark(CircleShape).padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Glyph(Icons.Rounded.Tv, 19.dp); Words(x.device.name, 15.sp, FontWeight.SemiBold, lines = 1) } }
                RoundGlass(if (pad) Icons.Rounded.TabletAndroid else Icons.Rounded.PhoneAndroid, "Dejar de transmitir y ver aquí") { Casting.stop(app, true) }
            }
            if (x.problem != null) Box(Modifier.weight(1f)) { Failure(x, "Ver aquí") { Casting.stop(app, true) } } else {
                Box(Modifier.weight(1f), Alignment.Center) { PosterView(t, Modifier.heightIn(max = 340.dp).shadow(24.dp, RoundedCornerShape(22.dp)), 22.dp) }
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) { Words(e?.name ?: t.name, 24.sp, FontWeight.Bold, lines = 1); Words(e?.let { "${t.name}, ${it.code}" } ?: facts(t), 15.sp, color = Soft, lines = 1) }
                Timeline(x); Transport(x, 34.dp); if (x.connecting) Words("Preparando el video para la TV…", 14.sp, color = Soft); Tools(x); Spacer(Modifier.height(if (pad) 40.dp else 12.dp))
            }
        }
        x.panel?.let { p -> Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.4f)).pointerInput(Unit) { detectTapGestures { x.panel = null } }); PanelCard(x, p, true, 22, {}, {}, Modifier.padding(16.dp)) }
    }
}

/** Barrita sobre las pestañas mientras algo sigue en la TV. */
@Composable
fun MiniRemote(modifier: Modifier) {
    val app = LocalApp.current; val x = Casting.remote ?: return; val look = LocalLook.current; val low = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding(); val shape = RoundedCornerShape(22.dp)
    Row(modifier.padding(horizontal = 20.dp).padding(bottom = if (look.wide) 20.dp + low else maxOf(low, 10.dp) + 78.dp).widthIn(max = 520.dp).fillMaxWidth().height(66.dp).tap("Abrir el control de la TV") { app.playing = x.given }.glass(shape).padding(start = 12.dp, end = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        PosterView(x.request.title, Modifier.width(34.dp), 7.dp); Column(Modifier.weight(1f)) { Words(x.request.episode?.name ?: x.request.title.name, 15.sp, FontWeight.SemiBold, lines = 1); Words(if (x.problem != null) "Se detuvo en ${x.device.name}" else "En ${x.device.name}", 12.sp, color = Soft, lines = 1) }
        Box(Modifier.size(44.dp).tap(if (x.playing) "Pausar" else "Reproducir") { x.toggle() }, Alignment.Center) { if (x.waiting && x.problem == null) Spinner(size = 22.dp) else Glyph(if (x.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, 28.dp) }
        Box(Modifier.size(40.dp, 44.dp).tap("Dejar de transmitir") { Casting.stop(app, false) }, Alignment.Center) { Glyph(Icons.Rounded.Close, 22.dp) }
    }
}
