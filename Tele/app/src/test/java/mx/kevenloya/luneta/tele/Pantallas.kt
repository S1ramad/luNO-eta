package mx.kevenloya.luneta.tele

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.activity.ComponentActivity
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import java.time.Instant
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.runBlocking
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.Intro
import mx.kevenloya.luneta.tele.ui.LocalApp
import org.junit.After
import org.junit.Before
import org.junit.Rule
import kotlinx.coroutines.launch
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "es-w960dp-h540dp-land-television-xhdpi")
class Pantallas {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private lateinit var s: Servidor; private lateinit var app: AppModel; private lateinit var store: StoreDePrueba
    /** Una bocina que avanza con el reloj. */
    private class Bocina(c: android.content.Context) : androidx.media3.exoplayer.audio.ForwardingAudioSink(androidx.media3.exoplayer.audio.DefaultAudioSink.Builder(c).build()) {
        private var from = -1L; private var at = 0L; private var on = false; private var since = 0L; private var end = false; private var speed = androidx.media3.common.PlaybackParameters.DEFAULT
        private fun now() = android.os.SystemClock.elapsedRealtime() * 1000
        override fun configure(f: androidx.media3.common.Format, b: Int, o: IntArray?) {}
        override fun play() { if (!on) { on = true; since = now() } }
        override fun pause() { if (on) { at += now() - since; on = false } }
        override fun handleBuffer(b: java.nio.ByteBuffer, t: Long, n: Int): Boolean { if (from < 0) { from = t; at = 0; since = now() }; b.position(b.limit()); return true }
        override fun getCurrentPositionUs(e: Boolean) = if (from < 0) Long.MIN_VALUE else from + at + if (on) now() - since else 0
        override fun handleDiscontinuity() {}
        override fun hasPendingData() = from >= 0 && !end
        override fun isEnded() = end
        override fun playToEndOfStream() { end = true }
        override fun flush() { from = -1; end = false }
        override fun reset() { flush(); on = false }
        override fun release() {}
        override fun setPlaybackParameters(p: androidx.media3.common.PlaybackParameters) { speed = p }
        override fun getPlaybackParameters() = speed
    }
    @Before fun bocina() { mx.kevenloya.luneta.tele.player.PlayerModel.factory = { c -> object : androidx.media3.exoplayer.DefaultRenderersFactory(c) { override fun buildAudioSink(c: android.content.Context, a: Boolean, b: Boolean) = Bocina(c) } } }
    @Before fun up() { s = Servidor(); store = StoreDePrueba(ApplicationProvider.getApplicationContext()); rule.mainClock.autoAdvance = false; androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false) }
    @After fun down() = s.stop()

    private fun wait(ms: Int) { val end = System.currentTimeMillis() + ms; while (System.currentTimeMillis() < end) { rule.mainClock.advanceTimeBy(32); ShadowLooper.idleMainLooper(32, java.util.concurrent.TimeUnit.MILLISECONDS); Thread.sleep(16) } }
    private fun snap(name: String, ms: Int = 2500) { wait(ms); rule.onRoot().captureRoboImage("build/pantallas/$name.png") }
    private fun press(k: List<Key>) = k.forEach { rule.onRoot().performKeyInput { keyDown(it); keyUp(it) }; wait(350) }
    private fun open(ask: Boolean = false) { app = AppModel(store, MainScope(), s.base); if (!ask && app.email != null) app.choose(app.profiles.firstOrNull() ?: Profile.of((parse(s.profiles) as kotlinx.serialization.json.JsonArray)[0] as kotlinx.serialization.json.JsonObject)!!); rule.setContent { CompositionLocalProvider(LocalApp provides app) { val m = androidx.compose.ui.platform.LocalInputModeManager.current; androidx.compose.runtime.remember { m.requestInputMode(androidx.compose.ui.input.InputMode.Keyboard) }; Root(app) {} } } }
    private fun inside(history: Boolean = true) {
        val now = Instant.now().plusSeconds(3600)
        store.secrets["sesion"] = Session("a", "r", now, "kevin@ejemplo.com").json(); store.secrets["addon"] = s.base
        store["perfil"] = parse(s.profiles).let { (it as kotlinx.serialization.json.JsonArray)[0].toString() }
        if (!history) return; val a = Addon.standard; var l = Library()
        runBlocking {
            for ((k, id) in listOf(Kind.Series to "tt0903747", Kind.Movie to "tt1375666", Kind.Movie to "tt0816692", Kind.Series to "tt4574334")) {
                val t = a.details(k, id); val e = t.inSeason(1).getOrNull(3)
                l = l.save(Progress(e?.id ?: t.id, t, e, 1500.0, 3400.0)); Thread.sleep(3); if (k == Kind.Movie) l = l.toggleLike(t)
            }
        }
        store.library("p1", l.json())
    }

    /** La fila se recorre con el control: lo que tiene el foco siempre queda completo en la pantalla. */
    @Test fun filasLargas() {
        inside(); open(); wait(8000); press(listOf(Key.DirectionDown)); wait(700); press(listOf(Key.Enter)); wait(6000)
        fun seen(what: String) { wait(900); val n = rule.onAllNodes(isFocused()).fetchSemanticsNodes().last(); val w = rule.onRoot().fetchSemanticsNode().size.width; val x = n.positionInRoot.x; println("FILA $what x=$x ancho=${n.size.width} de $w ${n.config.getOrElse(androidx.compose.ui.semantics.SemanticsProperties.ContentDescription) { listOf("") }}"); check(x >= 0 && x + n.size.width <= w) { "$what queda fuera: x=$x ancho ${n.size.width} de $w" } }
        fun name() = rule.onAllNodes(isFocused()).fetchSemanticsNodes().last().config.getOrElse(androidx.compose.ui.semantics.SemanticsProperties.ContentDescription) { listOf("") }.first()
        snap("60-ficha", 300); press(listOf(Key.DirectionDown)); println("FILA en ${name()}"); repeat(12) { if (name() != "Buscar más") press(listOf(Key.DirectionRight)) }; check(name() == "Buscar más") { name() }; press(listOf(Key.Enter)); wait(6000)
        repeat(9) { press(listOf(Key.DirectionRight)); seen("version $it") }; snap("61-versiones", 300)
        repeat(4) { if (!name().startsWith("T")) press(listOf(Key.DirectionDown)) }; val a = name(); repeat(4) { press(listOf(Key.DirectionRight)); seen("episodio $it") }; snap("62-episodios", 300); check(name() != a)
    }
    private fun label() = rule.onAllNodes(isFocused()).fetchSemanticsNodes().lastOrNull()?.config?.getOrElse(androidx.compose.ui.semantics.SemanticsProperties.ContentDescription) { listOf("") }?.first() ?: "-"
    /** Al escoger una versión el control sube al botón de ver; con otro OK empieza. */
    @Test fun versionYVer() {
        inside(); open(); wait(8000); press(listOf(Key.DirectionDown)); wait(700); press(listOf(Key.Enter)); wait(6000); press(listOf(Key.DirectionDown, Key.Enter)); wait(900)
        val up = rule.onAllNodes(isFocused()).fetchSemanticsNodes().last(); println("FILA versión: foco en y=${up.positionInRoot.y} ${label()}"); snap("63-escogida", 300); check(app.playing == null); press(listOf(Key.Enter)); wait(1200); check(app.playing != null) { "no empezó: ${label()}" }
    }
    /** Buscar dentro de lo que me gusta. */
    @Test fun gustosBuscar() {
        inside(false); open(); wait(9000); press(listOf(Key.DirectionDown, Key.DirectionDown)); wait(900); println("FILA invita ${label()}"); press(listOf(Key.Enter)); wait(6000); snap("64-gustos", 300); val n = app.tastes.size
        press(listOf(Key.Enter)); wait(300); press(listOf(Key.DirectionUp)); wait(500); println("FILA arriba ${label()}"); snap("65-campo", 300); press(listOf(Key.Enter)); wait(700); rule.onAllNodes(hasSetTextAction())[0].performTextInput("breaking"); wait(4000); snap("66-hallado", 300)
        rule.onAllNodes(hasSetTextAction())[0].performImeAction(); wait(900); println("FILA abajo ${label()}"); press(listOf(Key.Enter)); wait(500); snap("67-escogido", 300)
    }
    @Test fun saltarIntro() {
        mx.kevenloya.luneta.tele.player.PlayerModel.trial = listOf(Skip("intro", 2.0, 60.0)); inside(); open(); wait(5000); val t = runBlocking { Addon.standard.details(Kind.Series, "tt0903747") }; val e = t.inSeason(1)[1]
        rule.runOnUiThread { app.playing = PlayRequest(t, e, Version("4K Latino", s.base + "/v.d/larga.mkv")) }; wait(6500); snap("72-saltar", 100); println("FILA ${rule.onAllNodes(hasText("Saltar intro")).fetchSemanticsNodes().size}")
        press(listOf(Key.Enter)); wait(1500); println("FILA luego ${rule.onAllNodes(hasText("Saltar intro")).fetchSemanticsNodes().size}"); press(listOf(Key.DirectionDown)); wait(600); snap("73-saltado", 100); mx.kevenloya.luneta.tele.player.PlayerModel.trial = null
    }
    /** Buscar a quien dirige, abrir su página y ver la fila de dirección en una ficha. */
    @Test fun personas() {
        inside(false); open(); wait(6000); press(listOf(Key.DirectionLeft)); wait(700); press(listOf(Key.DirectionUp)); wait(400); println("FILA menú ${label()}"); press(listOf(Key.Enter)); wait(1800); println("FILA campo ${label()}"); press(listOf(Key.Enter)); wait(700); rule.onAllNodes(hasSetTextAction())[0].performTextInput("nolan"); wait(7000); rule.onAllNodes(hasSetTextAction())[0].performImeAction(); wait(900); println("FILA abajo ${label()}"); snap("68-resultados", 300); check(label()?.contains("Nolan") != true)
        var n = 0; while (label() != "Christopher Nolan" && n++ < 14) { press(listOf(Key.DirectionDown)); wait(600) }; println("FILA personas ${label()} en $n"); snap("69-personas", 300); press(listOf(Key.DirectionUp)); wait(600); println("FILA sube ${label()}"); press(listOf(Key.DirectionDown)); wait(600); println("FILA regresa ${label()}"); check(label() == "Christopher Nolan"); press(listOf(Key.Enter)); wait(8000); snap("70-dirige", 300); println("FILA suya ${label()}"); press(listOf(Key.Enter)); wait(9000); repeat(5) { press(listOf(Key.DirectionDown)); wait(700) }; println("FILA fin ${label()}"); snap("71-direccion", 300)
    }
    @Test fun addonEnLaCuenta() {
        fun other(link: String? = null): Pair<StoreDePrueba, AppModel> { val t = StoreDePrueba(ApplicationProvider.getApplicationContext()); if (link != null) t.secrets["addon"] = link; return t to AppModel(t, MainScope(), s.base) }
        fun go(m: AppModel, f: suspend AppModel.() -> Unit) { val j = MainScope().launch { m.f() }; val end = System.currentTimeMillis() + 20000; while (j.isActive && System.currentTimeMillis() < end) { ShadowLooper.idleMainLooper(20, java.util.concurrent.TimeUnit.MILLISECONDS); Thread.sleep(20) }; check(j.isCompleted) }
        val (t1, a) = other(s.base); go(a) { signIn("kevin@ejemplo.com", "x") }; check(s.own == s.base) { "el link de esta TV se sube: ${s.own}" }
        val (t2, b) = other(); go(b) { signIn("kevin@ejemplo.com", "x") }; check(t2.secrets["addon"] == s.base && b.source == AppModel.Source.Own) { "llega a la otra: ${t2.secrets["addon"]}" }
        b.disconnect(); go(b) { kotlinx.coroutines.delay(1500) }; check(s.own == null && t2.secrets["addon"] == null) { "se quita de la cuenta" }
        t1["addonDeCuenta"] = "1" // en la prueba los ajustes son los mismos para las dos
        go(a) { signIn("kevin@ejemplo.com", "x") }; check(t1.secrets["addon"] == null && s.own == null) { "se quita en la primera y no se vuelve a subir: ${t1.secrets["addon"]} ${s.own}" }
        s.own = s.base; go(b) { signIn("kevin@ejemplo.com", "x") }; go(b) { signOut(true) }; check(t2.secrets["addon"] == null && s.own == s.base) { "al salir no se queda aquí" }
    }
    @Test fun entrar() {
        open(); snap("01-entrar"); s.approved = true
        wait(4000); snap("02-perfiles", 500); check(app.stage == AppModel.Stage.Profiles)
        press(listOf(Key.DirectionRight)); snap("02b-perfiles", 300); press(listOf(Key.DirectionLeft, Key.Enter)); wait(500); check(app.profile?.name == "Kevin") { "perfil ${app.profile}" }
    }
    @Test fun recorrido() {
        inside(); open(); snap("03-inicio", 9000)
        press(listOf(Key.DirectionLeft)); snap("04-menu", 700)
        press(listOf(Key.DirectionRight)); snap("04b-cerrado", 500)
        press(listOf(Key.DirectionDown)); snap("05-seguir", 1500); press(listOf(Key.DirectionDown)); snap("06-parati", 2500); press(listOf(Key.DirectionDown)); snap("07-top", 2500)
        press(listOf(Key.DirectionRight, Key.DirectionRight)); snap("07b-top", 1500); press(listOf(Key.Enter)); snap("08-ficha", 6000)
        press(listOf(Key.DirectionDown)); snap("09-ficha", 1500); press(listOf(Key.DirectionDown)); snap("10-ficha", 1500); press(listOf(Key.DirectionDown)); snap("10b-ficha", 1500)
        press(listOf(Key.Enter)); snap("11-despues", 4000)
        back(); snap("12-regreso", 1500)
        back(); snap("13-regreso", 1500)
    }
    @Test fun bolitas() {
        inside(); open(); wait(7000); press(listOf(Key.DirectionDown)); snap("50-bolitas", 500)
        press(listOf(Key.DirectionRight, Key.DirectionRight)); snap("51-derecha", 2500); press(listOf(Key.DirectionLeft, Key.DirectionLeft, Key.DirectionLeft)); snap("52-izquierda", 2500)
        back(); snap("53-atras", 700); press(listOf(Key.DirectionRight)); press(listOf(Key.DirectionDown)); snap("54-abajo", 1500)
        press(listOf(Key.DirectionUp)); wait(500); press(listOf(Key.DirectionLeft)); snap("55-boton-izquierda", 700)
    }
    @Test fun apretado() {
        inside(); open(); wait(9000); press(listOf(Key.DirectionDown, Key.DirectionDown, Key.DirectionDown)); val n = app.library.liked.size
        rule.onRoot().performKeyInput { keyDown(Key.DirectionCenter); advanceEventTime(900); keyUp(Key.DirectionCenter) }; wait(700)
        rule.onAllNodes(isRoot()).onLast().captureRoboImage("build/pantallas/60-apretado.png")
        rule.onAllNodes(isRoot()).onLast().performKeyInput { keyDown(Key.Enter); keyUp(Key.Enter) }; wait(700); check(app.library.liked.size == n + 1) { "corazones ${app.library.liked.size} de $n" }
        rule.runOnUiThread { val d = AppModel::class.java.getDeclaredField("day\$delegate"); d.isAccessible = true; @Suppress("UNCHECKED_CAST") (d.get(app) as androidx.compose.runtime.MutableState<Int>).value -= 1 }
        wait(500); rule.runOnUiThread { app.newDay() }; snap("61-otro-dia", 7000)
    }
    private fun key(a: Int, k: Int, n: Int = 0, window: (android.view.KeyEvent) -> Unit) { val t = android.os.SystemClock.uptimeMillis(); rule.runOnUiThread { window(android.view.KeyEvent(t, t, a, k, n, 0, 0, 0, 0, android.view.InputDevice.SOURCE_DPAD)) } }
    private fun menu() = org.robolectric.shadows.ShadowDialog.getLatestDialog()?.takeIf { it.isShowing }
    /** Como en la TV: OK apretado, el menú se abre con el dedo todavía puesto y lo que sigue ya le llega al menú. */
    @Test fun menuDeSeguir() {
        val ok = android.view.KeyEvent.KEYCODE_DPAD_CENTER; val down = android.view.KeyEvent.KEYCODE_DPAD_DOWN
        inside(); open(); wait(9000); press(listOf(Key.DirectionDown, Key.DirectionDown)); wait(500); val n = app.library.continueWatching.size
        key(0, ok) { rule.activity.dispatchKeyEvent(it) }; for (i in 1..30) { if (menu() != null) break; wait(50); key(0, ok, i) { rule.activity.dispatchKeyEvent(it) } }
        wait(200); println("MENU abierto ${menu() != null}"); checkNotNull(menu())
        for (i in 31..36) { key(0, ok, i) { menu()?.dispatchKeyEvent(it) }; wait(50) }; key(1, ok) { menu()?.dispatchKeyEvent(it) }; wait(500)
        println("MENU al soltar ${menu() != null} seguir ${app.library.continueWatching.size} de $n"); check(menu() != null && app.library.continueWatching.size == n)
        for (i in 0..2) { for (a in 0..1) key(a, down) { menu()?.dispatchKeyEvent(it) }; wait(400); println("MENU abajo $i ${menu() != null}"); if (menu() != null) rule.onAllNodes(isRoot()).onLast().captureRoboImage("build/pantallas/62-menu-$i.png"); check(menu() != null) { "se cerró al bajar $i" } }
        for (i in 0..1) { for (a in 0..1) key(a, android.view.KeyEvent.KEYCODE_DPAD_UP) { menu()?.dispatchKeyEvent(it) }; wait(400) }
        for (a in 0..1) key(a, ok) { menu()?.dispatchKeyEvent(it) }; wait(600); check(menu() == null && app.library.continueWatching.size == n - 1) { "no quitó ${app.library.continueWatching.size} de $n" }
    }
    /** Una tecla de verdad: le llega al menú si hay uno abierto, o a la pantalla. */
    private fun tap(k: Int, times: Int = 1, ms: Int = 350) { repeat(times) { for (a in 0..1) key(a, k) { e -> menu()?.dispatchKeyEvent(e) ?: rule.activity.dispatchKeyEvent(e) }; wait(ms) } }
    private fun shot(n: String, ms: Int = 500) { wait(ms); rule.onAllNodes(isRoot()).onLast().captureRoboImage("build/pantallas/$n.png") }
    private val ok = android.view.KeyEvent.KEYCODE_DPAD_CENTER; private val down = android.view.KeyEvent.KEYCODE_DPAD_DOWN; private val up = android.view.KeyEvent.KEYCODE_DPAD_UP; private val right = android.view.KeyEvent.KEYCODE_DPAD_RIGHT; private val left = android.view.KeyEvent.KEYCODE_DPAD_LEFT; private val atras = android.view.KeyEvent.KEYCODE_BACK
    @Test fun entrada() { rule.setContent { Intro {} }; for ((i, ms) in listOf(100, 600, 600, 500, 600, 700).withIndex()) { rule.mainClock.advanceTimeBy(ms.toLong()); ShadowLooper.idleMainLooper(); rule.onRoot().captureRoboImage("build/pantallas/00-entrada-$i.png") } }
    @Test fun siemprePregunta() {
        inside(); open(true); wait(1500); shot("65-pregunta"); check(app.stage == AppModel.Stage.Profiles && app.last == "p1") { "${app.stage} ${app.last}" }; tap(ok); wait(800); check(app.profile?.name == "Kevin" && app.library.continueWatching.size == 4) { "${app.profile?.name} ${app.library.continueWatching.size}" }
        rule.runOnUiThread { app.ask() }; wait(500); check(app.profile == null); check(app.last == "p1")
    }
    @Test fun aMano() {
        open(); wait(1500); shot("66-qr"); tap(ok); wait(600); shot("67-correo"); tap(down, 2); tap(ok); wait(400); shot("68-falta"); rule.onNodeWithText("Escribe tu correo y tu contraseña.").assertExists(); check(app.email == null)
        rule.runOnUiThread { kotlinx.coroutines.runBlocking { } }; kotlinx.coroutines.runBlocking { runCatching { app.signIn("Kevin@Ejemplo.com ", "secreta") } }; wait(1500); check(app.email == "kevin@ejemplo.com" && app.stage == AppModel.Stage.Profiles); check(s.calls.any { it.first == "POST /auth/v1/token" && "kevin@ejemplo.com" in it.second })
    }
    @Test fun versiones() {
        inside(); open(); wait(9000); tap(down, 2); tap(ok); wait(6000); shot("70-escoge"); check(app.playing == null && menu() == null) { "sin archivo guardado se escoge, sin ventana encima" }; check(s.asked.any { "luneta=1" in it })
        tap(right, 4); shot("71-al-final"); tap(ok, 1, 500); shot("72-buscando", 100); wait(4000); shot("73-mas"); check(s.asked.any { "mas=1" in it }); check(app.playing == null)
        tap(right); tap(ok); shot("74-marcada"); check(app.playing == null) { "la primera vez solo la marca" }; tap(ok); wait(500); check(app.playing?.version?.filename == "Serie.2160p.HMAX.Latino.mkv") { "${app.playing}" }
        val id = app.playing!!.videoID; val t = app.playing!!.title; val e = app.playing!!.episode; val back = { for (a in 0..1) key(a, atras) { rule.activity.dispatchKeyEvent(it) }; wait(1500) }
        rule.runOnUiThread { app.playing = null; app.save(Progress(id, t, e, 900.0, 3000.0, file = "Serie.1080p.Latino.mkv")) }; wait(1500); shot("75-ficha")
        back(); tap(ok); wait(5000); check(app.playing?.version?.filename == "Serie.1080p.Latino.mkv") { "mismo archivo: ${app.playing}" }; check(s.asked.any { "mismo=Serie.1080p.Latino.mkv" in it })
        rule.runOnUiThread { app.playing = null; app.save(Progress(id, t, e, 900.0, 3000.0, file = "otro.mkv")) }; wait(1500); back(); tap(ok); wait(5000); shot("76-ya-no-esta"); check(app.playing == null)
        check(Library.of(app.library.json()).progressFor(id)?.file == "otro.mkv") { "no se guardó el archivo" }
    }
    @Test fun editarPerfiles() {
        open(); wait(500); s.approved = true; wait(4000); shot("80-quien"); tap(down); shot("81-editar"); tap(ok); shot("82-cual"); tap(right); tap(ok); shot("83-editor", 900)
        tap(down); tap(down, 2); shot("84-cabello", 700); tap(right, 5); tap(ok); shot("85-rizado", 700); tap(down, 5); shot("86-accesorios", 700); tap(ok); shot("87-puesto", 700); tap(atras); shot("88-guardar"); check(menu() != null); tap(ok); wait(1500); shot("89-listo")
        check(app.profiles[1].avatar!!.hair != 0 && s.profiles.contains("\"p2\"") && s.calls.any { it.first == "PATCH /rest/v1/profiles" }) { "${app.profiles[1]}" }
        tap(down); tap(right); tap(ok); shot("90-nuevo", 900); tap(down, 2); tap(ok); shot("91-sin-nombre"); check(app.profiles.size == 3)
        rule.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().let { println("CAMPOS ${it.size}") }
        tap(atras); wait(600); shot("92-regreso"); tap(ok); wait(700); shot("93-borrar", 300); tap(right, 2); tap(ok); shot("94-seguro"); check(menu() != null); tap(down); tap(ok); wait(1500); check(app.profiles.size == 2) { "no se borró: ${app.profiles.size}" }
        tap(atras); shot("95-fin"); tap(ok); wait(1000); check(app.profile != null)
    }
    @get:Rule val codecs = androidx.media3.test.utils.robolectric.ShadowMediaCodecConfig.withAllDefaultSupportedCodecs()
    private fun back() = rule.runOnUiThread { for (a in 0..1) rule.activity.dispatchKeyEvent(android.view.KeyEvent(a, android.view.KeyEvent.KEYCODE_BACK)) }
    @Test fun cuadros() {
        for (f in listOf("a", "b")) { val x = java.io.File("/tmp/br/v/$f.mkv"); if (!x.exists()) continue
            val st = mx.kevenloya.luneta.tele.player.Stills("http://127.0.0.1:8123/$f.mkv", MainScope()); for (t in listOf(0.0, 31.0, 55.0)) java.io.File("/tmp/br/k-$f-${t.toInt()}.mkv").writeBytes(st.one(t)!!) }
    }
    @Test fun motor() {
        org.robolectric.shadows.ShadowLog.stream = System.out
        val c = ApplicationProvider.getApplicationContext<android.content.Context>(); app = AppModel(store, MainScope(), s.base)
        val t = Title("tt1375666", Kind.Movie, "Prueba")
        lateinit var m: mx.kevenloya.luneta.tele.player.PlayerModel
        rule.runOnUiThread { m = mx.kevenloya.luneta.tele.player.PlayerModel(c, PlayRequest(t, null, Version("4K Latino", s.base + "/v.mkv")), app, MainScope()); m.player.addAnalyticsListener(androidx.media3.exoplayer.util.EventLogger()) }
        for (i in 0..5) { wait(1500); println("ESTADO ${m.player.playbackState} pos ${m.position} dur ${m.duration} buf ${m.player.bufferedPosition} audio ${m.audio} ${m.audioID} subs ${m.captions} ${m.captionID} prob ${m.problem} ${m.details} online ${m.online.size}") }
    }
    @Test fun saltos() {
        org.robolectric.shadows.ShadowLog.stream = System.out
        val c = ApplicationProvider.getApplicationContext<android.content.Context>(); app = AppModel(store, MainScope(), s.base)
        for (f in listOf("v.mkv", "v./sin.mkv", "v./otra.mkv", "v./nada.mkv").filter { "./" !in it || java.io.File("/tmp/mkv/" + it.substringAfterLast("/")).exists() }) {
            var old = -1L
            rule.runOnUiThread { val p = androidx.media3.exoplayer.ExoPlayer.Builder(c, mx.kevenloya.luneta.tele.player.PlayerModel.factory(c)).build(); p.setMediaItem(androidx.media3.common.MediaItem.fromUri(s.base + "/" + f)); p.prepare(); p.play(); plain = p }
            wait(1200); rule.runOnUiThread { plain!!.seekTo(90_000) }; wait(900); rule.runOnUiThread { old = plain!!.currentPosition; plain!!.release() }
            lateinit var m: mx.kevenloya.luneta.tele.player.PlayerModel
            rule.runOnUiThread { m = mx.kevenloya.luneta.tele.player.PlayerModel(c, PlayRequest(Title("tt$f", Kind.Movie, "Prueba"), null, Version("4K Latino", s.base + "/" + f)), app, MainScope()) }
            wait(1500); val d = m.duration; rule.runOnUiThread { m.go(90.0) }; wait(1500); val a = m.position; rule.runOnUiThread { m.go(20.0) }; wait(1500); val b = m.position; rule.runOnUiThread { m.go(120.0) }; wait(1500); val e = m.position
            rule.runOnUiThread { m.close() }
            rule.runOnUiThread { m = mx.kevenloya.luneta.tele.player.PlayerModel(c, PlayRequest(Title("tt$f", Kind.Movie, "Prueba"), null, Version("4K Latino", s.base + "/" + f)), app, MainScope()) }
            wait(2500); val r = m.position; rule.runOnUiThread { m.close() }
            println("SALTO $f antes=$old dur=$d a90=$a a20=$b a120=$e retoma=$r")
            check(a in 88.0..95.0 && b in 18.0..25.0 && e in 118.0..125.0 && r in 114.0..128.0) { f }
        }
    }
    private var plain: androidx.media3.exoplayer.ExoPlayer? = null
    @Test fun reproductor() {
        inside(); open(); wait(5000); val t = runBlocking { Addon.standard.details(Kind.Series, "tt0903747") }; val e = t.inSeason(1)[1]
        rule.runOnUiThread { app.playing = PlayRequest(t, e, Version("4K Latino", s.base + "/v.mkv")) }
        snap("30-reproductor", 3000); val before = app.library.progressFor(e.id)
        press(listOf(Key.DirectionRight, Key.DirectionRight, Key.DirectionRight)); snap("31-buscar", 2600); press(listOf(Key.Enter)); snap("32-salto", 900)
        press(listOf(Key.DirectionDown)); press(listOf(Key.DirectionDown)); snap("33-botones", 200); press(listOf(Key.Enter)); snap("34-audio", 400); back(); wait(300)
        press(listOf(Key.DirectionRight, Key.Enter)); snap("35-subtitulos", 400); press(listOf(Key.DirectionDown, Key.Enter)); snap("35b-subtitulos", 300); back(); snap("36-con-subtitulos", 5500)
        press(listOf(Key.Enter)); snap("38-pausa", 500); press(listOf(Key.Enter))
        val p = app.library.progressFor(e.id); println("PROGRESO ${p?.position} de ${p?.duration}")
        wait(5000); back(); snap("39-salida", 1500); check(app.playing == null); check(app.library.progressFor(e.id)!!.position > 20)
        rule.runOnUiThread { app.playing = PlayRequest(t, e, Version("4K Latino", s.base + "/v.mkv")) }; snap("40-seguir", 900)
    }
    @Test fun secciones() {
        inside(); open(); wait(5000)
        press(listOf(Key.DirectionLeft, Key.DirectionUp, Key.Enter)); snap("20-buscar", 5000)
        press(listOf(Key.DirectionLeft, Key.DirectionDown, Key.DirectionDown, Key.Enter)); snap("21-generos", 5000)
        press(listOf(Key.Enter)); snap("22-genero", 6000); back(); wait(800)
        press(listOf(Key.DirectionLeft, Key.DirectionDown, Key.Enter)); snap("23-milista", 3000)
        press(listOf(Key.DirectionLeft, Key.DirectionDown, Key.Enter)); snap("24-ajustes", 1500)
        press(listOf(Key.DirectionLeft, Key.DirectionDown, Key.DirectionDown, Key.DirectionDown)); snap("25-menu-plataformas", 600); press(listOf(Key.Enter)); snap("26-plataforma", 7000)
        press(listOf(Key.DirectionDown)); snap("27-plataforma", 3000); press(listOf(Key.DirectionDown)); snap("28-plataforma", 3000)
    }

    /** El proveedor de TV, de mentira: guarda los renglones en memoria. */
    class TvFalsa : android.content.ContentProvider() {
        companion object { val rows = java.util.concurrent.ConcurrentSkipListMap<Long, android.content.ContentValues>(); var next = 1L }
        override fun onCreate() = true
        override fun query(u: android.net.Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?): android.database.Cursor { val c = android.database.MatrixCursor(p!!); for ((id, v) in rows) c.addRow(p.map { if (it == "_id") id else v.get(it) }); return c }
        override fun insert(u: android.net.Uri, v: android.content.ContentValues?): android.net.Uri { val id = next++; rows[id] = android.content.ContentValues(v).apply { put("browsable", 1) }; return android.content.ContentUris.withAppendedId(u, id) }
        override fun update(u: android.net.Uri, v: android.content.ContentValues?, s: String?, a: Array<String>?): Int { rows[android.content.ContentUris.parseId(u)]!!.putAll(v); return 1 }
        override fun delete(u: android.net.Uri, s: String?, a: Array<String>?): Int { rows.remove(android.content.ContentUris.parseId(u)); return 1 }
        override fun getType(u: android.net.Uri): String? = null
    }
    @Test fun inicioTv() {
        TvFalsa.rows.clear(); org.robolectric.Robolectric.buildContentProvider(TvFalsa::class.java).create("android.media.tv")
        inside(); app = AppModel(store, MainScope(), s.base); app.choose(app.profiles.firstOrNull() ?: Profile.of((parse(s.profiles) as kotlinx.serialization.json.JsonArray)[0] as kotlinx.serialization.json.JsonObject)!!); val c = ApplicationProvider.getApplicationContext<android.content.Context>(); val rows = TvFalsa.rows
        runBlocking { Inicio.put(c, app) }; println("\nFILA tarjetas ${rows.values.map { it.getAsString("title") + " " + it.getAsString("short_description") + " " + it.getAsString("poster_art_uri") }}"); check(rows.size == 4); println("FILA intento ${rows.values.first().getAsString("intent_uri")}")
        val ids = rows.keys.toList(); runBlocking { Inicio.put(c, app) }; check(rows.keys.toList() == ids)
        val first = rows.entries.first(); first.value.put("browsable", 0); runBlocking { Inicio.put(c, app) }; check(rows.keys.toList() == ids && rows[first.key]!!.getAsInteger("browsable") == 0)
        val p = app.library.continueWatching.first { it.title.name == first.value.getAsString("title") }; app.save(p.copy(position = 1800.0, updated = Times.now())); runBlocking { Inicio.put(c, app) }; check(rows.size == 4 && first.key !in rows); println("FILA la vio otra vez y regresa")
        app.homeRow = false; runBlocking { Inicio.put(c, app) }; check(rows.isEmpty()); app.homeRow = true; runBlocking { Inicio.put(c, app) }; check(rows.size == 4)
        // Mientras pregunta quién es no se borra; al picar una entra directo a ese perfil
        val i = android.content.Intent.parseUri(rows.values.first { it.getAsInteger("type") == android.media.tv.TvContract.WatchNextPrograms.TYPE_MOVIE }.getAsString("intent_uri"), android.content.Intent.URI_INTENT_SCHEME); app.switchProfile(); runBlocking { Inicio.put(c, app) }; check(rows.size == 4)
        rule.setContent { CompositionLocalProvider(LocalApp provides app) { Root(app) {} } }; wait(1500); check(app.stage == AppModel.Stage.Profiles); val d = Inicio.door(i)!!; app.through(d.profile, d.title); check(app.stage == AppModel.Stage.App); wait(9000); snap("90-desde-inicio", 300); println("FILA abre ${app.playing?.title?.name} ${app.playing?.version?.name} sección ${app.profile?.name}")
    }
    /** Salir con el botón Inicio a media película guarda el minuto en ese momento, y la tarjeta sigue con el mismo archivo. */
    @Test fun inicioSigue() {
        TvFalsa.rows.clear(); org.robolectric.Robolectric.buildContentProvider(TvFalsa::class.java).create("android.media.tv"); val c = ApplicationProvider.getApplicationContext<android.content.Context>()
        inside(); open(); wait(5000); val t = runBlocking { Addon.standard.details(Kind.Series, "tt0903747") }; val e = t.inSeason(1)[1]
        rule.runOnUiThread { app.playing = PlayRequest(t, e, Version("1080p Latino", s.base + "/v.mkv", filename = "Serie.1080p.Latino.mkv")) }; wait(9000); val before = app.library.progressFor(e.id)?.position
        rule.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED); val p = app.library.progressFor(e.id)!!; println("\nFILA minuto antes $before al salir ${p.position}"); check(app.playing == null); check(p.position > (before ?: 0.0))
        app.save(p.copy(position = 100.0, duration = 3000.0, updated = Times.now())); runBlocking { Inicio.put(c, app) }; val card = TvFalsa.rows.values.first { it.getAsString("internal_provider_id") == "p1/tt0903747" }; println("FILA ${card.getAsString("title")} ${card.getAsString("short_description")} ${card.getAsInteger("last_playback_position_millis")}")
        rule.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED); wait(1500); check(app.playing == null) { "volver no reproduce nada solo" }
        val d = Inicio.door(android.content.Intent.parseUri(card.getAsString("intent_uri"), android.content.Intent.URI_INTENT_SCHEME))!!; rule.runOnUiThread { app.through(d.profile, d.title) }; wait(7000); println("FILA sigue ${app.playing?.version?.filename} ${app.playing?.episode?.code}"); check(app.playing?.version?.filename == "Serie.1080p.Latino.mkv")
        rule.runOnUiThread { app.through("no-existe", "tt1") }; wait(800); check(app.stage == AppModel.Stage.Profiles) { "de un perfil que ya no está: se pregunta" }
    }
}
