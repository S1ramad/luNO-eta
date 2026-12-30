package mx.kevenloya.luneta.movil

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.time.Instant
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.PlayRequest
import mx.kevenloya.luneta.tele.Servidor
import mx.kevenloya.luneta.tele.StoreDePrueba
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.player.PlayerModel
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

/** Las pantallas de teléfono y tablet, con cuenta y addon de mentira. Quedan en build/pantallas. */
@OptIn(ExperimentalTestApi::class, ExperimentalRoborazziApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class)
class Pantallas {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private lateinit var s: Servidor; private lateinit var app: AppModel; private lateinit var store: StoreDePrueba; private var pre = ""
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
    @Before fun up() {
        Here.phone = true; PlayerModel.factory = { c -> object : androidx.media3.exoplayer.DefaultRenderersFactory(c) { override fun buildAudioSink(c: android.content.Context, a: Boolean, b: Boolean) = Bocina(c) } }
        s = Servidor(); store = StoreDePrueba(ApplicationProvider.getApplicationContext()); rule.mainClock.autoAdvance = false
    }
    @After fun down() = s.stop()

    private fun wait(ms: Int) { val end = System.currentTimeMillis() + ms; while (System.currentTimeMillis() < end) { rule.mainClock.advanceTimeBy(32); ShadowLooper.idleMainLooper(32, TimeUnit.MILLISECONDS); Thread.sleep(16) } }
    private fun snap(n: String, ms: Int = 1200) { wait(ms); captureScreenRoboImage("build/pantallas/$pre$n.png") }
    /** Un toque como el de un dedo: tarda y se mueve un poquito. Con click() a secas no se ven los toques que se cancelan. */
    private fun androidx.compose.ui.test.TouchInjectionScope.finger(o: androidx.compose.ui.geometry.Offset = center) { down(o); repeat(4) { advanceEventTime(16); moveBy(androidx.compose.ui.geometry.Offset(1.4f, -1.1f)) }; advanceEventTime(16); up() }
    private fun tap(l: String, ms: Int = 700, last: Boolean = false) { runCatching { rule.onAllNodes(hasContentDescription(l, substring = false) or hasText(l)).let { it[if (last) it.fetchSemanticsNodes().size - 1 else 0].performScrollTo() }; wait(150) }; val all = rule.onAllNodes(hasContentDescription(l, substring = false) or hasText(l)); val n = all.fetchSemanticsNodes().size; check(n > 0) { "no está «$l»" }; all[if (last) n - 1 else 0].performTouchInput { finger() }; wait(ms) }
    private fun at(x: Float, y: Float, ms: Int = 500) { rule.onAllNodes(isRoot())[0].performTouchInput { finger(androidx.compose.ui.geometry.Offset(width * x, height * y)) }; wait(ms) }
    /** Arrastrar como un dedo de verdad: con cuadros de por medio. Un swipe() entra todo de golpe y a veces no mueve nada. */
    private fun drag() { val r = rule.onAllNodes(isRoot())[0]; r.performTouchInput { down(androidx.compose.ui.geometry.Offset(width * .5f, height * .75f)) }; wait(30); repeat(16) { r.performTouchInput { moveBy(androidx.compose.ui.geometry.Offset(0f, -height * .035f)) }; wait(20) }; r.performTouchInput { up() }; wait(900) }
    private fun lists() = rule.onAllNodes(hasScrollAction()).fetchSemanticsNodes().map { n -> val k = androidx.compose.ui.semantics.SemanticsProperties.VerticalScrollAxisRange; if (k in n.config) "${n.config[k].value()} de ${n.config[k].maxValue()}" else "-" }
    private fun up(n: Int = 1) { repeat(n) { rule.onAllNodes(isRoot())[0].performTouchInput { swipe(androidx.compose.ui.geometry.Offset(width * .5f, height * .75f), androidx.compose.ui.geometry.Offset(width * .5f, height * .25f), 350) }; wait(900) } }
    private fun back(ms: Int = 900) { rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; wait(ms) }
    private fun open(ask: Boolean = false) { app = AppModel(store, MainScope(), s.base); if (!ask && app.email != null) app.choose(app.profiles.firstOrNull() ?: Profile.of((parse(s.profiles) as kotlinx.serialization.json.JsonArray)[0] as kotlinx.serialization.json.JsonObject)!!); rule.setContent { Root(app, false) {} } }
    private fun inside(history: Boolean = true) {
        store.secrets["sesion"] = Session("a", "r", Instant.now().plusSeconds(3600), "kevin@ejemplo.com").json(); store.secrets["addon"] = s.base
        store["perfil"] = parse(s.profiles).let { (it as kotlinx.serialization.json.JsonArray)[0].toString() }
        if (!history) return; val a = Addon.standard; var l = Library()
        runBlocking { for ((k, id) in listOf(Kind.Series to "tt0903747", Kind.Movie to "tt1375666", Kind.Movie to "tt0816692", Kind.Series to "tt4574334")) {
            val t = a.details(k, id); val e = t.inSeason(1).getOrNull(3); l = l.save(Progress(e?.id ?: t.id, t, e, 1500.0, 3400.0)); Thread.sleep(3); if (k == Kind.Movie) l = l.toggleLike(t) } }
        store.library("p1", l.json())
    }
    private fun door() { open(); snap("01-entrar"); MainScope().launch { runCatching { app.signIn("kevin@ejemplo.com", "x") } }; wait(4000); snap("02-perfiles"); check(app.stage == AppModel.Stage.Profiles) { "${app.stage}" }; tap("Kevin", 3000); snap("03-dentro", 4000) }
    private fun walk() {
        inside(); open(); wait(9000); snap("10-inicio"); up(); snap("11-inicio-2"); up(2); snap("12-inicio-3")
        rule.runOnUiThread { }; tap("Catálogos", 2500); snap("20-catalogos"); tap("Netflix", 6000); snap("21-netflix"); back()
        tap("Mi lista", 1500); snap("22-mi-lista"); tap("Buscar", 1500); snap("23-buscar"); tap("Acción", 5000); snap("24-genero"); back()
    }
    private fun film() {
        inside(); open(); wait(5000); val t = runBlocking { Addon.standard.details(Kind.Series, "tt0903747") }; val e = t.inSeason(1)[1]
        rule.runOnUiThread { app.playing = PlayRequest(t, e, Version("4K Latino", s.base + "/v.mkv")) }; snap("40-reproductor", 4000); at(.5f, .3f, 300); snap("41-controles", 300); at(.5f, .3f); snap("42-controles", 300)
    }
    private fun page() {
        inside(); open(); wait(9000); val l = rule.onAllNodes(hasContentDescription("Seguir viendo", substring = true)).fetchSemanticsNodes().map { it.config[androidx.compose.ui.semantics.SemanticsProperties.ContentDescription].first() }; println("SEGUIR $l"); tap(l.first(), 6000); snap("30-ficha"); up(); snap("31-ficha-2"); back(); wait(1000)
    }

    /** Escoger versión, buscar más, y seguir con el mismo archivo. */
    @Test @Config(qualifiers = TEL) fun versiones() { pre = "tel-"; inside(); open(); wait(8000); tap(first(), 6000); check(app.playing == null) { "sin archivo guardado se escoge" }; tap("Buscar más", 5000); snap("32-mas"); check(s.asked.any { "mas=1" in it }); check(app.playing == null)
        val v = labels().filter { "4K Latino" in it }; println("SEGUIR $v"); tap(v[0], 1200); check(app.playing == null) { "la primera vez solo la marca" }; snap("33-marcada"); println("SEGUIR ${labels()}"); tap(labels().first { "4K Latino" in it && it != v[0] }, 1500); check(app.playing != null) { "${labels()}" } }
    private fun labels(): List<String> = rule.onAllNodes(hasClickAction()).fetchSemanticsNodes().mapNotNull { n ->
        val d = androidx.compose.ui.semantics.SemanticsProperties.ContentDescription; val t = androidx.compose.ui.semantics.SemanticsProperties.Text; if (d in n.config) n.config[d].firstOrNull() else if (t in n.config) n.config[t].joinToString(" ") { it.text } else null }
    private fun first() = labels().first { it.startsWith("Seguir viendo") }
    @Test @Config(qualifiers = TELH) fun panelesTel() { pre = "tel-"; panels() }
    @Test @Config(qualifiers = TAB) fun panelesTab() { pre = "tab-"; panels() }
    private fun panels() { film(); println("SEGUIR ${labels()}"); for ((n, l) in listOf("43-audio" to "Audio", "44-subtitulos" to "Subtítulos", "45-velocidad" to "Velocidad", "46-cast" to "Mandar a Chromecast", "47-informacion" to "Información", "48-episodios" to "Episodios")) { if (labels().none { it == l || it.startsWith("$l,") }) at(.5f, .3f, 400); tap(labels().first { it == l || it.startsWith("$l,") }, 900); snap(n, 600); back(600) }; check(app.playing != null); back(); back(); check(app.playing == null) { "se cierra" } }
    @Test @Config(qualifiers = TEL) fun ajustesTel() { pre = "tel-"; settings() }
    @Test @Config(qualifiers = TAB) fun ajustesTab() { pre = "tab-"; settings() }
    private fun settings() { inside(); open(); wait(6000); tap("Ajustes", 1800); snap("60-ajustes"); println("SEGUIR ${labels()}") }
    /** Recorrido con las medidas de una Galaxy Tab S9 de 11 pulgadas. */
    private fun galaxyTour() { inside(); open(); wait(11000); snap("1-inicio"); up(2); snap("2-inicio-abajo"); tap("Catálogos", 3000); snap("3-catalogos"); tap("Netflix", 8000); snap("4-netflix"); back(); tap("Mi lista", 1500); snap("5-mi-lista"); tap("Buscar", 1500); snap("6-buscar"); tap("Inicio", 1500); tap(labels().first { "lado" in it || "lateral" in it }, 1500); snap("7-menu-de-lado") }
    @Test @Config(qualifiers = S9) fun galaxy() { pre = "s9-"; galaxyTour() }
    @Test @Config(qualifiers = S9P) fun galaxyParada() { pre = "s9p-"; galaxyTour() }
    @Test @Config(qualifiers = S9) fun galaxyFicha() { pre = "s9-"; page() }
    @Test @Config(qualifiers = S9P) fun galaxyFichaParada() { pre = "s9p-"; page() }
    @Test @Config(qualifiers = S9) fun galaxyCast() { pre = "s9-"; cast() }
    @Test @Config(qualifiers = S9) fun galaxyPerfiles() { pre = "s9-"; door() }
    @Test @Config(qualifiers = S9) fun galaxyPaneles() { pre = "s9-"; panels() }
    /** Todo lo que se abre en una hoja, con toques de dedo de verdad. */
    private fun has(l: String) = rule.onAllNodes(hasContentDescription(l, substring = false) or hasText(l)).fetchSemanticsNodes().isNotEmpty()
    private fun focused() = rule.onAllNodes(isFocused() and hasSetTextAction()).fetchSemanticsNodes().isNotEmpty()
    private fun nuevoPerfil() { open(); MainScope().launch { runCatching { app.signIn("kevin@ejemplo.com", "x") } }; wait(5000); val n = app.profiles.size; tap("Agregar perfil", 1500); tap("Avatar", 900); check(has("Peinado de hombre")) { "Avatar no abre: ${labels()}" }; snap("70-avatar", 300)
        tap("Copete", 500); tap("Cuarto", 900); check(has("Recámara")) { "Cuarto no abre" }; tap("Recámara", 700); snap("71-cuarto", 300); tap("Inicial", 700); tap("Color 5", 500); rule.onAllNodes(hasSetTextAction())[0].performTouchInput { finger() }; wait(600); check(focused()) { "el campo de nombre no abre con un toque" }
        rule.onAllNodes(hasSetTextAction())[0].performTextReplacement("Prueba"); wait(500); snap("72-nombre", 300); tap("Crear perfil", 2500); check(app.profiles.size == n + 1 && app.profiles.any { it.name == "Prueba" && it.color == 4 }) { "${app.profiles}" }; check(!has("Perfil nuevo")) { "la hoja no se cierra" }; snap("73-listo", 300) }
    private fun gustos() { inside(false); open(); wait(9000); up(); println("SEGUIR ${labels()}"); val go = labels().first { "te gusta" in it || "me gusta" in it || "gustos" in it }; tap(go, 5000); snap("74-gustos", 500); val l = labels().filter { it !in listOf("Cancelar", "Guardar", "Todo", "Películas", "Series") && !it.startsWith("Seguir") }; println("SEGUIR gustos $l")
        for (t in listOf("Interestelar", "Interstellar", "El Origen", "Origen", "Avatar", "Deadpool")) if (has(t)) tap(t, 400, true); wait(500); snap("75-escogidos", 300); check(rule.onAllNodes(hasText("de 20 escogidas", substring = true)).fetchSemanticsNodes().isNotEmpty()) { "no se escoge nada" }
        rule.onAllNodes(hasSetTextAction())[0].performTouchInput { finger() }; wait(500); check(focused()) { "la búsqueda no abre con un toque" }; rule.onAllNodes(hasSetTextAction())[0].performTextReplacement("breaking"); wait(4000); snap("76-buscado", 300); check(has("Breaking Bad")) { "${labels()}" }; tap("Breaking Bad", 500, true)
        up(); tap("Guardar", 2500); check(app.tastes.size >= 2 && !has("Lo que te gusta")) { "${app.tastes.map { it.name }}" } }
    private fun ajustes() { inside(); open(); wait(7000); tap("Ajustes", 1500); tap("Preferencias de cuenta", 1200); check(has("Mis aparatos")) { "${labels()}" }; snap("77-preferencias", 200); tap("Mi historial", 1500); snap("78-historial", 200); tap("Regresar", 900); tap("Mis aparatos", 1500); snap("79-aparatos", 200); tap("Regresar", 900); tap("Contraseña", 1500); snap("80-contrasena", 200); tap("Cancelar", 1200); tap("Regresar", 900)
        tap("Audio", 900); snap("81-audio", 200); tap("Inglés", 900); check(app.speech.label == "Inglés") { app.speech.label }; tap("Stremio", 1200); snap("82-stremio", 200); tap("Regresar", 900); rule.onAllNodes(isRoot())[0].performTouchInput { swipe(androidx.compose.ui.geometry.Offset(width * .5f, height * .6f), androidx.compose.ui.geometry.Offset(width * .5f, height * .3f), 350) }; wait(900); snap("83-ajustes-abajo", 200); tap("Listo", 1200); check(!has("Preferencias de cuenta")) { "no se cierra" } }
    @Test @Config(qualifiers = S9P) fun hojaPerfil() { pre = "s9p-"; nuevoPerfil() }
    @Test @Config(qualifiers = S9P) fun hojaGustos() { pre = "s9p-"; gustos() }
    @Test @Config(qualifiers = S9P) fun hojaAjustes() { pre = "s9p-"; ajustes() }
    @Test @Config(qualifiers = TEL) fun hojaPerfilTel() { pre = "tel-"; nuevoPerfil() }
    @Test @Config(qualifiers = TEL) fun hojaGustosTel() { pre = "tel-"; gustos() }
    @Test @Config(qualifiers = TEL) fun hojaAjustesTel() { pre = "tel-"; ajustes() }
    /** El MKV hecho pedazos para la TV tiene que traer exactamente los mismos cuadros. */
    private fun probe(vararg a: String): String { val p = ProcessBuilder("ffprobe", "-v", "error", *a).redirectErrorStream(true).start(); val t = p.inputStream.bufferedReader().readText().trim(); p.waitFor(); return t }
    @Test @Config(qualifiers = TEL) fun puente() { val bad = ArrayList<String>()
        for (n in listOf("larga", "ac3", "dolby", "tres", "cuatro", "cinco")) runBlocking {
            val f = mx.kevenloya.luneta.movil.tv.MkvFile.open("${s.base}/v.x/$n.mkv".replace("/v.x/", "/v.d/")); val b = mx.kevenloya.luneta.movil.tv.Bridge.make(f, ApplicationProvider.getApplicationContext<android.content.Context>().cacheDir, 0.0, null, Speech.entries.first(), null, listOf(Cue(1.0, 3.0, "Hola & adiós"))); val v = mx.kevenloya.luneta.movil.tv.BridgeServer(b); val u = v.url("127.0.0.1")
            val a = probe("-count_packets", "-show_entries", "stream=codec_type,nb_read_packets", "-of", "csv=p=0", "/tmp/mkv/$n.mkv").lines().filter { "video" in it || "audio" in it }.sorted(); val c = probe("-count_packets", "-allowed_extensions", "ALL", "-extension_picky", "0", "-show_entries", "stream=codec_type,nb_read_packets", "-of", "csv=p=0", u).lines().filter { "video" in it || "audio" in it }.distinct().sorted()
            println("PUENTE $n\n  archivo $a\n  tv      $c"); val p = ProcessBuilder("ffmpeg", "-v", "error", "-extension_picky", "0", "-allowed_extensions", "ALL", "-i", u, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-").redirectErrorStream(true).start(); println("  decodifica: " + p.inputStream.bufferedReader().readText().take(400).ifEmpty { "bien" }); p.waitFor(); if (a.first { "video" in it } !in c) bad += n; v.stop() }
        check(bad.isEmpty()) { "$bad" }
    }
    private fun cast(rejects: Int = 0) {
        inside(); open(); wait(5000); val tv = TvDePrueba(rejects); val t = runBlocking { Addon.standard.details(Kind.Series, "tt0903747") }; val e = t.inSeason(1)[1]; val r = PlayRequest(t, e, Version("4K Latino", s.base + "/v.d/larga.mkv"))
        rule.runOnUiThread { app.playing = r; Casting.send(rule.activity, app, r, mx.kevenloya.luneta.movil.tv.CastDevice("tv", "TV de la sala", "127.0.0.1", tv.port), 20.0, "Inglés", emptyList(), null, emptyList(), 1f) }
        wait(6000); snap("50-control", 1500); val x = Casting.remote!!; println("TV ${tv.url} ${tv.heard.map { it.text("type") }.distinct()} pos ${x.position} dura ${x.duration} problema ${x.problem}")
        check(x.problem == null && x.position > 20 && x.duration == 141.0) { "pos ${x.position} dura ${x.duration} ${x.problem}" }; check(x.audioID == 2) { "el audio que estaba puesto se pone allá: ${x.audioID}" }; check(if (rejects == 0) tv.url!!.endsWith("luneta.m3u8") else tv.url!!.endsWith("larga.mkv")) { "${tv.url}" }
        tap("Pausar", 1200, true); check(tv.state == "PAUSED" && !x.playing) { "${tv.state} ${x.playing} ${tv.heard.takeLast(5)}" }; tap("Reproducir", 1200, true); check(tv.state == "PLAYING") { "otra vez ${tv.state}" }; tap("Adelantar 10 segundos", 900); check(tv.asked("SEEK").isNotEmpty()) { "salto" }
        tap("Minimizar", 1500); snap("51-mini"); check(app.playing == null && Casting.remote === x); tap("Abrir el control de la TV", 1500); check(app.playing != null); tap("Dejar de transmitir y ver aquí", 1500); check(Casting.remote == null && app.playing!!.at!! > 20) { "regresa aquí ${app.playing}" }; check(tv.asked("STOP").isNotEmpty()); rule.runOnUiThread { app.playing = null }; tv.stop()
    }
    @Test @Config(qualifiers = TEL) fun castTel() { pre = "tel-"; cast() }
    @Test @Config(qualifiers = TAB) fun castTab() { pre = "tab-"; cast() }
    @Test @Config(qualifiers = TEL) fun castOtraForma() { pre = "tel2-"; cast(1) }
    @Test @Config(qualifiers = TEL) fun entrarTel() { pre = "tel-"; door() }
    @Test @Config(qualifiers = TAB) fun entrarTab() { pre = "tab-"; door() }
    @Test @Config(qualifiers = TELH) fun saltarIntro() { pre = "tel-"
        PlayerModel.trial = listOf(Skip("intro", 2.0, 60.0)); inside(); open(); wait(5000); val t = runBlocking { Addon.standard.details(Kind.Series, "tt0903747") }; val e = t.inSeason(1)[1]
        rule.runOnUiThread { app.playing = PlayRequest(t, e, Version("4K Latino", s.base + "/v.d/larga.mkv")) }; wait(2500); snap("88-saltar-controles", 100); wait(5000); snap("89-saltar", 100); tap("Saltar intro", 1500); check(rule.onAllNodes(hasText("Saltar intro")).fetchSemanticsNodes().isEmpty()) { "ya saltó" }; at(.5f, .3f); snap("89b-saltado", 200); PlayerModel.trial = null }
    /** Buscar a quien dirige, abrir su página y ver la fila de dirección en una ficha. */
    private fun personas() { inside(false); open(); wait(6000); tap("Buscar"); wait(1200); rule.onAllNodes(hasSetTextAction())[0].performTextInput("nolan"); wait(7000); snap("85-buscado", 300); repeat(14) { if (!labels().contains("Christopher Nolan")) drag() }; snap("85b-personas", 300); check(labels().contains("Christopher Nolan")) { "${labels()}" }
        tap("Christopher Nolan"); wait(7000); snap("86-persona", 300); check(rule.onAllNodes(hasText("Dirigió")).fetchSemanticsNodes().isNotEmpty()); tap(labels().last { it.contains("Interes") || it.contains("Origen") }); wait(9000); println("RAICES ${rule.onAllNodes(isRoot()).fetchSemanticsNodes().map { it.size }}"); snap("87a", 300); repeat(3) { drag(); println("VE ${lists()}") }; snap("87-direccion", 600); check(rule.onAllNodes(hasText("Dirección")).fetchSemanticsNodes().isNotEmpty()) }
    @Test @Config(qualifiers = TEL) fun personasTel() { pre = "tel-"; personas() }
    @Test @Config(qualifiers = TAB) fun personasTab() { pre = "tab-"; personas() }
    @Test @Config(qualifiers = TEL) fun recorridoTel() { pre = "tel-"; walk() }
    @Test @Config(qualifiers = TAB) fun recorridoTab() { pre = "tab-"; walk() }
    @Test @Config(qualifiers = TEL) fun fichaTel() { pre = "tel-"; page() }
    @Test @Config(qualifiers = TAB) fun fichaTab() { pre = "tab-"; page() }
    @Test @Config(qualifiers = TELH) fun reproductorTel() { pre = "tel-"; film() }
    @Test @Config(qualifiers = TAB) fun reproductorTab() { pre = "tab-"; film() }
    companion object { const val S9 = "es-w1205dp-h753dp-land-340dpi"; const val S9P = "es-w753dp-h1205dp-port-340dpi"; const val TEL = "es-w393dp-h852dp-port-xhdpi"; const val TELH = "es-w852dp-h393dp-land-xhdpi"; const val TAB = "es-w1180dp-h820dp-land-hdpi" }
}
