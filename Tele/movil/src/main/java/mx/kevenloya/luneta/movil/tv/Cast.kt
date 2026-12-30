package mx.kevenloya.luneta.movil.tv

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.DataInputStream
import java.io.File
import java.net.InetSocketAddress
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.time.Instant
import java.util.concurrent.Executors
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager
import kotlin.math.abs
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import mx.kevenloya.luneta.movil.Deck
import mx.kevenloya.luneta.movil.MainActivity
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.PlayRequest
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.player.Stills

class CastDevice(val id: String, val name: String, val host: String, val port: Int)

/** Las TVs con Chromecast o Google TV de la casa. */
class CastFinder(context: Context) {
    var devices by mutableStateOf<List<CastDevice>>(emptyList()); private set
    private val c = context.applicationContext; private val nsd = c.getSystemService(Context.NSD_SERVICE) as? NsdManager; private val hands = Executors.newSingleThreadExecutor(); private var ear: NsdManager.DiscoveryListener? = null; private var air: WifiManager.MulticastLock? = null; private val main = MainScope()
    private val waiting = ArrayDeque<NsdServiceInfo>(); private var busy = false

    fun start() {
        val nsd = nsd ?: return; if (ear != null) return
        air = (c.getSystemService(Context.WIFI_SERVICE) as? WifiManager)?.createMulticastLock("luneta")?.apply { setReferenceCounted(false); runCatching { acquire() } }
        val l = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(t: String) {}; override fun onDiscoveryStopped(t: String) {}; override fun onStartDiscoveryFailed(t: String, e: Int) { main.launch { ear = null } }; override fun onStopDiscoveryFailed(t: String, e: Int) {}
            override fun onServiceFound(s: NsdServiceInfo) { main.launch { waiting += s; next() } }
            override fun onServiceLost(s: NsdServiceInfo) { main.launch { devices = devices.filter { it.id != s.serviceName } } }
        }
        ear = l; runCatching { nsd.discoverServices("_googlecast._tcp", NsdManager.PROTOCOL_DNS_SD, l) }.onFailure { ear = null }
    }
    fun stop() { ear?.let { runCatching { nsd?.stopServiceDiscovery(it) } }; ear = null; runCatching { air?.release() }; air = null }
    /** Ya no contestó: que no salga en la lista hasta que vuelva a aparecer. */
    fun forget(d: CastDevice) { devices = devices.filter { it.id != d.id } }
    /** Android solo resuelve una a la vez. */
    @Suppress("DEPRECATION")
    private fun next() {
        if (busy) return; val s = waiting.removeFirstOrNull() ?: return; busy = true
        fun done(i: NsdServiceInfo?) = main.launch { busy = false
            if (i != null) {
                fun t(k: String) = i.attributes[k]?.decodeToString()
                val host = i.host?.hostAddress; val video = t("ca")?.toIntOrNull()?.let { it and 1 == 1 } ?: true // las bocinas no
                if (host != null && video) devices = (devices.filter { it.id != i.serviceName } + CastDevice(i.serviceName, t("fn") ?: i.serviceName, host, i.port)).sortedBy { it.name } }
            next() }
        runCatching { nsd!!.resolveService(s, object : NsdManager.ResolveListener { override fun onServiceResolved(i: NsdServiceInfo) { done(i) }; override fun onResolveFailed(i: NsdServiceInfo, e: Int) { done(null) } }) }.onFailure { done(null) }
    }
}

/** Una forma de mandarle el video a la TV. */
class Way(val url: String, val type: String, val pieces: Boolean)

/** Habla con la TV en el idioma de Chromecast. La TV pone el video; aquí queda el control. Todo pasa en el hilo principal, menos la red. */
class CastLine(private val device: CastDevice, private val ways: List<Way>, private val request: PlayRequest, private val start: Double, private val lost: () -> Unit) {
    private val scope = MainScope(); private val out = Executors.newSingleThreadExecutor(); @Volatile private var socket: SSLSocket? = null
    private var turn = 0; private var number = 0; private var app: String? = null; private var session: String? = null; private var media: Int? = null; private var state = ""; private var reason = ""; private var sent = false
    private var at = start; private var since = now(); private var speed = 1.0; private var lines = emptyList<JsonObject>(); private var active = emptyList<Int>(); private val began = now(); private var heard = now()
    var duration = 0.0; private set; var wants = true; private set; var trouble: String? = null; private set
    private fun now() = System.nanoTime() / 1e9

    init {
        scope.launch(Dispatchers.IO) {
            try {
                // Los Chromecast se identifican con un certificado hecho por ellos mismos, dentro de la casa
                val any = object : X509TrustManager { override fun checkClientTrusted(c: Array<X509Certificate>, t: String) {}; override fun checkServerTrusted(c: Array<X509Certificate>, t: String) {}; override fun getAcceptedIssuers() = emptyArray<X509Certificate>() }
                val s = SSLContext.getInstance("TLS").apply { init(null, arrayOf(any), SecureRandom()) }.socketFactory.createSocket() as SSLSocket
                socket = s; s.connect(InetSocketAddress(device.host, device.port), 8000); s.startHandshake(); withContext(Dispatchers.Main) { heard = now(); hello() }
                val i = DataInputStream(s.inputStream.buffered()); while (isActive) { val n = i.readInt(); if (n !in 1..1_000_000) break; val b = ByteArray(n); i.readFully(b); withContext(Dispatchers.Main) { heard = now(); open(b) } }
            } catch (e: CancellationException) { throw e } catch (_: Exception) {}
            withContext(Dispatchers.Main) { fail() }
        }
        scope.launch { var n = 0; while (true) { delay(1000); n++; if (trouble != null) continue; if (app == null && now() - began > 14) { fail(); continue }; if (n % 5 == 0) say("tp.heartbeat", "receiver-0", false) { put("type", "PING") }; if (media != null && n % 2 == 0) tell("GET_STATUS"); if (now() - heard > 25) fail() } }
    }
    private fun fail() { if (trouble != null) return; trouble = if (app == null) "No encontré la TV. Revisa que esté prendida y en el mismo Wi-Fi." else "Se perdió la conexión con la TV"; if (app == null) lost() }

    // El paquete: quién habla, a quién, de qué y el mensaje
    private fun say(space: String, to: String, counted: Boolean = true, body: JsonObjectBuilder.() -> Unit) {
        val o = buildJsonObject { body(); if (counted) put("requestId", ++number) }.toString().toByteArray(); val b = java.io.ByteArrayOutputStream(); b.write(byteArrayOf(8, 0))
        fun part(field: Int, d: ByteArray) { b.write(field shl 3 or 2); var n = d.size; while (n > 127) { b.write(n and 127 or 128); n = n ushr 7 }; b.write(n); b.write(d) }
        part(2, "sender-luneta".toByteArray()); part(3, to.toByteArray()); part(4, "urn:x-cast:com.google.cast.$space".toByteArray()); b.write(byteArrayOf(0x28, 0)); part(6, o); val all = b.toByteArray(); val s = socket ?: return
        runCatching { out.execute { runCatching { val x = s.outputStream; x.write(java.nio.ByteBuffer.allocate(4).putInt(all.size).array() + all); x.flush() } } }
    }
    private fun tell(type: String, more: JsonObjectBuilder.() -> Unit = {}) { val a = app ?: return; val m = media ?: return; say("media", a) { put("type", type); put("mediaSessionId", m); more() } }
    private fun hello() { say("tp.connection", "receiver-0", false) { put("type", "CONNECT") }; say("receiver", "receiver-0") { put("type", "LAUNCH"); put("appId", APP) } }
    private fun open(b: ByteArray) {
        var i = 0; var from = ""; var body = ""; fun num(): Int { var v = 0; var s = 0; while (i < b.size) { val x = b[i++].toInt() and 0xff; v = v or (x and 127 shl s); s += 7; if (x < 128 || s > 28) break }; return v }
        while (i < b.size) { val k = num(); if (k and 7 == 0) { num(); continue }; if (k and 7 != 2) return; val n = num(); if (n < 0 || i + n > b.size) return; if (k shr 3 == 2) from = String(b, i, n) else if (k shr 3 == 6) body = String(b, i, n); i += n }
        val o = runCatching { parse(body).jsonObject }.getOrNull() ?: return
        when (o.text("type")) {
            "PING" -> say("tp.heartbeat", from, false) { put("type", "PONG") }
            "RECEIVER_STATUS" -> { val a = o.obj("status")?.list("applications")?.each { x -> x.takeIf { it.text("appId") == APP } }?.firstOrNull(); val t = a?.text("transportId")
                if (t != null) { if (app == null) { app = t; session = a.text("sessionId"); say("tp.connection", t, false) { put("type", "CONNECT") }; load() } } else if (app != null && trouble == null) trouble = "La TV cerró el video" }
            "LAUNCH_ERROR" -> trouble = "La TV no quiso abrir el video. Intenta de nuevo."
            "MEDIA_STATUS" -> o.list("status").each { status(it) }
            "LOAD_FAILED" -> failed(); "CLOSE" -> if (from == app) fail()
        }
    }
    private fun load() {
        val a = app ?: return; val w = ways.getOrNull(turn) ?: return; val t = request.title; state = ""; reason = ""; media = null
        say("media", a) { put("type", "LOAD"); put("autoplay", true); put("currentTime", maxOf(at, start)); putJsonObject("media") {
            put("contentId", w.url); put("contentUrl", w.url); put("contentType", w.type); put("streamType", "BUFFERED"); if (w.pieces) { put("hlsSegmentFormat", "fmp4"); put("hlsVideoSegmentFormat", "fmp4") }
            putJsonObject("metadata") { put("metadataType", 0); put("title", request.episode?.name ?: t.name); request.episode?.let { put("subtitle", "${t.name}, ${it.code}") }; sized(t.background ?: t.poster, "w1280")?.let { u -> putJsonArray("images") { addJsonObject { put("url", u) } } } } } }
    }
    /** Si no quiso de una forma, se intenta de la otra. */
    private fun failed() { if (position > start + 5) trouble = "Se cortó el video en la TV" else if (turn + 1 < ways.size) { turn++; load() } else trouble = "La TV no pudo abrir esta versión. Prueba con otra." }
    private fun status(s: JsonObject) {
        s.int("mediaSessionId")?.let { media = it }; s.num("currentTime")?.let { if (it > 0 || state == "PLAYING") { at = it; since = now() } }; s.num("playbackRate")?.let { if (it > 0) speed = it }
        s.obj("media")?.let { m -> m.num("duration")?.let { if (it > 0) duration = it }; (m["tracks"] as? JsonArray)?.let { l -> lines = l.filterIsInstance<JsonObject>() } }; (s["activeTrackIds"] as? JsonArray)?.let { l -> active = l.mapNotNull { (it as? JsonPrimitive)?.intOrNull } }
        val p = s.text("playerState") ?: return; val was = state; state = p; reason = s.text("idleReason") ?: ""; if (p == "PLAYING") sent = true; if ((p == "PLAYING" || p == "PAUSED") && was != p) wants = p == "PLAYING"; if (p == "IDLE" && reason == "ERROR") failed()
    }

    val position: Double get() = at + if (state == "PLAYING") minOf(10.0, now() - since) * speed else 0.0
    val waiting get() = wants && state != "PLAYING"; val started get() = sent; val ended get() = state == "IDLE" && reason == "FINISHED"
    private fun raw(kind: String) = lines.filter { it.text("type") == kind }.mapNotNull { t -> t.int("trackId")?.let { Pick.Raw(it, t.text("name") ?: "", t.text("language")) } }
    val audio get() = raw("AUDIO"); val audioID get() = audio.map { it.id }.let { l -> l.firstOrNull { it in active } ?: l.firstOrNull() }
    val texts get() = raw("TEXT").filter { it.name != Bridge.MARK }; val textID get() = texts.map { it.id }.firstOrNull { it in active }
    fun play() { wants = true; tell("PLAY") }
    fun pause() { at = position; since = now(); wants = false; tell("PAUSE") }
    fun seek(s: Double) { at = s; since = now(); state = "BUFFERING"; tell("SEEK") { put("currentTime", s); put("resumeState", if (wants) "PLAYBACK_START" else "PLAYBACK_PAUSE") } }
    private fun use(a: Int?, t: Int?) { active = listOfNotNull(a, t); tell("EDIT_TRACKS_INFO") { putJsonArray("activeTrackIds") { active.forEach { add(it) } } } }
    fun setAudio(id: Int) = use(id, raw("TEXT").map { it.id }.firstOrNull { it in active })
    fun setText(id: Int?) = use(audioID, id)
    fun showOnline() { raw("TEXT").firstOrNull { it.name == Bridge.MARK }?.let { use(audioID, it.id) } }
    fun setRate(r: Float) { speed = r.toDouble(); tell("SET_PLAYBACK_RATE") { put("playbackRate", r) } }
    fun stop() { session?.let { s -> say("receiver", "receiver-0") { put("type", "STOP"); put("sessionId", s) } }; scope.cancel(); val s = socket; socket = null; runCatching { out.execute { Thread.sleep(400); runCatching { s?.close() } }; out.shutdown() } }
    private companion object { const val APP = "CC1AD845" }
}

/** La película que está en la TV, controlada desde aquí. Sigue aunque cierres su pantalla. */
class Remote(private val context: Context, val app: AppModel, request: PlayRequest, val device: CastDevice, at: Double, private var audioName: String?, cues: List<Cue>, onlineID: String?, override val online: List<SubHit>, rate: Float, private val finder: CastFinder, private val done: (Remote) -> Unit) : Deck() {
    /** Lo que se pidió ver; los episodios que siguen no lo cambian. */
    val given = request
    override var request by mutableStateOf(request); private set
    override var position by mutableDoubleStateOf(at); private set; override var duration by mutableDoubleStateOf(app.library.progressFor(request.videoID)?.duration ?: 0.0); private set; override var playing by mutableStateOf(true); private set; override var waiting by mutableStateOf(true); private set; var connecting by mutableStateOf(true); private set; override var problem by mutableStateOf<String?>(null); private set
    override var audio by mutableStateOf<List<Pair<Int, String>>>(emptyList()); private set; override var audioID by mutableStateOf<Int?>(null); private set; override var captions by mutableStateOf<List<Pair<Int, String>>>(emptyList()); private set; override var captionID by mutableStateOf<Int?>(null); private set
    override var onlineID by mutableStateOf(onlineID); private set; override var note by mutableStateOf<String?>(null); private set; override var shift by mutableDoubleStateOf(0.0); private set; override var rate by mutableFloatStateOf(rate); private set
    override var stills by mutableStateOf(Stills(request.version.url, MainScope())); private set
    private var closed = false
    private var cues = cues; private var captionName: String? = null; private val scope = MainScope(); private var line: CastLine? = null; private var server: BridgeServer? = null; private var film: Deferred<MkvFile>? = null; private var going: Job? = null; private var subs: Job? = null
    private var watched = 0.0; private var last = System.nanoTime(); private var lastSave = 0L; private var watch: Watch? = null; private var set = false; private var opened = System.currentTimeMillis()
    private val following get() = request.episode?.let { request.title.after(it) }?.takeIf { it.isOut() }; override val canNext get() = following != null
    private fun original(t: Title) = t.original ?: if (t.genres.any { it == "Animación" || it == "Anime" }) "ja" else null

    init { launch(at); scope.launch { while (true) { tick(); delay(250) } }; CastService.start(context) }

    private fun launch(t: Double) {
        going?.cancel(); position = t; connecting = true; problem = null; val r = request; val url = r.version.url; val path = url.substringBefore('?').lowercase()
        val easy = listOf(path, (r.version.filename ?: "").lowercase()).any { it.endsWith(".mp4") || it.endsWith(".m4v") || it.endsWith(".m3u8") }
        going = scope.launch {
            try {
                val ways = ArrayList<Way>()
                if (easy) ways += Way(url, if (path.endsWith(".m3u8")) "application/x-mpegURL" else "video/mp4", false)
                else {
                    try {
                        val f = film?.takeIf { !it.isCancelled } ?: scope.async(SupervisorJob()) { MkvFile.open(url) }.also { film = it }
                        val b = Bridge.make(f.await(), context.cacheDir, t, original(r.title), app.speech, audioName, if (onlineID == null) emptyList() else cues.map { Cue(it.start + shift, it.end + shift, it.text) }); val s = withContext(Dispatchers.IO) { BridgeServer(b) }
                        server?.stop(); server = s; ways += Way(withContext(Dispatchers.IO) { s.url() }, "application/x-mpegURL", true)
                    } catch (e: BridgeTrouble) { film = null; android.util.Log.w("Luneta", "puente: ${e.message}") }
                    ways += Way(url, "video/x-matroska", false)
                }
                line?.stop(); set = false; opened = System.currentTimeMillis(); line = CastLine(device, ways, r, t) { finder.forget(device) }; connecting = false
            } catch (e: CancellationException) { throw e } catch (e: Exception) { connecting = false; problem = "No se pudo preparar el video para la TV" }
        }
    }
    private fun tick() {
        val now = System.nanoTime(); val step = minOf(2.0, (now - last) / 1e9); last = now; val l = line; if (l == null || connecting) { waiting = true; return }
        if (l.duration > 0) duration = l.duration; if (l.started) position = l.position; playing = l.wants; waiting = l.waiting && l.trouble == null
        val a = l.audio; val t = l.texts; audio = Pick.tidy(a, original(request.title)); captions = if (t.isEmpty()) emptyList() else Pick.tidy(t, strict = true); audioID = l.audioID; captionID = l.textID
        // Lo que estaba puesto aquí se pone igual allá
        if (!set && l.started && (a.isNotEmpty() || t.isNotEmpty())) { set = true; audio.firstOrNull { it.second == audioName }?.let { if (it.first != audioID) l.setAudio(it.first) }; if (onlineID != null) l.showOnline() else captions.firstOrNull { it.second == captionName }?.let { l.setText(it.first) }; if (rate != 1f) l.setRate(rate) }
        problem = l.trouble ?: if (!l.started && System.currentTimeMillis() - opened > 60_000) "Esta versión está tardando demasiado. Prueba con otra." else null
        if (l.started && playing && !waiting) watched += step; if (l.started && System.currentTimeMillis() - lastSave > 8000 && playing) save()
        if (l.ended && l.started) { save(true); if (canNext) next() else close() }
    }
    fun save(finished: Boolean = false) {
        if (line?.started != true || duration <= 0) return; lastSave = System.currentTimeMillis()
        if (watched >= 30) { val w = (watch ?: Watch(uuid(), request.videoID, request.title, request.episode, Instant.now().minusSeconds(watched.toLong()), 0, Here.kind)).copy(seconds = watched.toInt()); watch = w; app.log(w) }
        app.save(Progress(request.videoID, request.title, request.episode, if (finished) duration else position, duration, file = request.version.key))
    }
    override fun toggle() { val l = line ?: return; if (l.wants) l.pause() else l.play(); playing = l.wants; save() }
    override fun go(s: Double) { val t = s.coerceIn(0.0, maxOf(0.0, duration - 1)); position = t; line?.seek(t) }
    override fun pickAudio(id: Int) { audioName = audio.firstOrNull { it.first == id }?.second; line?.setAudio(id); audioID = id }
    override fun captionsOff() { onlineID = null; captionName = null; line?.setText(null); app.captions = false }
    override fun caption(id: Int) { onlineID = null; captionName = captions.firstOrNull { it.first == id }?.second; line?.setText(id); app.captions = true }
    /** La lista que tiene la TV ya no cambia: se le manda otra, en el mismo minuto. */
    override fun caption(h: SubHit) { subs?.cancel(); app.captions = true; note = "Cargando…"; subs = scope.launch { try { cues = OpenSubs.cues(h); onlineID = h.id; note = null; shift = 0.0; launch(position) } catch (e: Trouble) { note = "Ese no se pudo cargar" } } }
    override fun nudge(d: Double) { shift = if (d == 0.0) 0.0 else (shift + d).coerceIn(-60.0, 60.0); subs?.cancel(); subs = scope.launch { delay(1500); launch(position) } }
    override fun pick(r: Float) { rate = r; line?.setRate(r) }
    override fun retry() { launch(position) }
    override fun next() { following?.let(::openEpisode) }
    override fun openEpisode(e: Episode) { save(); waiting = true; connecting = true; going?.cancel()
        going = scope.launch { try { val v = app.addon.versions(Kind.Series, e.id); val p = v.firstOrNull { it.name == request.version.name && !it.doubt } ?: Pick.best(v, app.speech); if (p == null) { problem = "Todavía no hay versiones de ${e.code}."; return@launch }
            request = PlayRequest(request.title, e, p); film = null; stills = Stills(p.url, scope); watched = 0.0; watch = null; onlineID = null; cues = emptyList(); duration = 0.0; launch(0.0) } catch (x: Trouble) { problem = x.message; connecting = false } } }
    fun close() { if (closed) return; closed = true; save(); scope.cancel(); line?.stop(); server?.let { s -> Thread { s.stop() }.start() }; CastService.stop(context); done(this) }
}

/** Mientras la TV tiene el video, el teléfono se lo va pasando: este aviso evita que Android duerma la app. */
class CastService : Service() {
    private var wake: PowerManager.WakeLock? = null; private var wifi: WifiManager.WifiLock? = null
    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, f: Int, id: Int): Int {
        val m = getSystemService(NotificationManager::class.java); m.createNotificationChannel(NotificationChannel("tv", "Video en la TV", NotificationManager.IMPORTANCE_LOW))
        val n = Notification.Builder(this, "tv").setSmallIcon(R.drawable.aviso).setContentTitle("Luneta").setContentText("Mandando el video a tu TV. Toca para controlarlo.").setOngoing(true).setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(7, n)
        if (wake == null) { wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "luneta:tv").apply { acquire(6 * 3600_000L) }
            @Suppress("DEPRECATION") val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF; wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)?.createWifiLock(mode, "luneta:tv")?.apply { acquire() } }
        return START_NOT_STICKY
    }
    override fun onDestroy() { runCatching { wake?.release() }; runCatching { wifi?.release() }; super.onDestroy() }
    companion object { fun start(c: Context) { runCatching { c.startForegroundService(Intent(c, CastService::class.java)) } }; fun stop(c: Context) { c.stopService(Intent(c, CastService::class.java)) } }
}
