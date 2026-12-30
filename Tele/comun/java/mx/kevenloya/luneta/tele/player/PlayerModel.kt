package mx.kevenloya.luneta.tele.player

import android.content.Context
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.*
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import java.time.Instant
import kotlinx.coroutines.*
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.PlayRequest
import mx.kevenloya.luneta.tele.core.*

@OptIn(UnstableApi::class)
class PlayerModel(context: Context, val request: PlayRequest, private val app: AppModel, private val scope: CoroutineScope) : Player.Listener {
    enum class Panel { Audio, Captions, Speed, Episodes }
    private val from = request.at ?: app.library.progressFor(request.videoID).let { p -> if (p != null && !p.isFinished && p.position > 61) maxOf(0.0, p.position - 5) else 0.0 }
    private val guide = Guide(request.version.url, from)
    val player: ExoPlayer = ExoPlayer.Builder(context, factory(context).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON).setEnableDecoderFallback(true))
        .setMediaSourceFactory(DefaultMediaSourceFactory(OkHttpDataSource.Factory(Net.client).setUserAgent("Luneta/0.8"), guide.extractors))
        // Hasta 96 MB adelantados: aguanta tropiezos de internet sin llenar la memoria de la tele
        .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(30_000, 180_000, 1_500, 4_000).setTargetBufferBytes(96 * 1024 * 1024).setPrioritizeTimeOverSizeThresholds(false).build())
        .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true).setHandleAudioBecomingNoisy(true).setSeekParameters(androidx.media3.exoplayer.SeekParameters.EXACT).build()

    var position by mutableDoubleStateOf(0.0); private set
    var duration by mutableDoubleStateOf(0.0); private set
    var playing by mutableStateOf(true); private set
    var waiting by mutableStateOf(true); private set
    var problem by mutableStateOf<String?>(null); private set
    var aim by mutableStateOf<Double?>(null); private set
    var controls by mutableStateOf(true)
    var panel by mutableStateOf<Panel?>(null)
    var rate by mutableFloatStateOf(1f); private set
    var audio by mutableStateOf<List<Pair<Int, String>>>(emptyList()); private set
    var audioID by mutableStateOf<Int?>(null); private set
    var captions by mutableStateOf<List<Pair<Int, String>>>(emptyList()); private set
    var captionID by mutableStateOf<Int?>(null); private set
    var online by mutableStateOf<List<SubHit>>(emptyList()); private set
    var onlineID by mutableStateOf<String?>(null); private set
    var onlineNote by mutableStateOf<String?>("Buscando…"); private set
    var line by mutableStateOf<String?>(null); private set
    var shift by mutableDoubleStateOf(0.0); private set
    var embedded by mutableStateOf<List<androidx.media3.common.text.Cue>>(emptyList()); private set
    var details by mutableStateOf(""); private set

    /** "Saltar intro" y sus parecidos, mientras toca. fresh: acaba de empezar y se enseña aunque no haya controles. */
    var offer by mutableStateOf<Skip.Offer?>(null); private set
    var fresh by mutableStateOf(false); private set
    private var skips = emptyList<Skip>(); private var used: Skip? = null; private var since = 0L

    private class Ref(val group: TrackGroup, val index: Int)
    private var audioRefs = emptyList<Ref>(); private var textRefs = emptyList<Ref>(); private var rawAudio = emptyList<Pick.Raw>(); private var rawText = emptyList<Pick.Raw>()
    private var chose = false; private var decided = false; private var searched = false; private var cues = emptyList<Cue>(); private var started = false; private var closed = false
    /** Los subtítulos de internet que se están usando. */
    val words get() = cues
    private var hideJob: Job? = null; private var seekJob: Job? = null; private var landed = 0L; private var subJob: Job? = null; private var watched = 0.0; private var lastTick = System.nanoTime(); private var lastSave = 0L; private var watch: Watch? = null
    private val following = request.episode?.let { request.title.after(it) }?.takeIf { it.isOut() }
    val canNext get() = following != null
    /** Modo línea de tiempo: la película espera en pausa mientras buscas el minuto. */
    val stills = Stills(request.version.url, scope); private var wasPlaying = true
    private val original = request.title.original ?: if (request.title.genres.any { it == "Animación" || it == "Anime" }) "ja" else null

    init {
        player.addListener(this)
        position = from
        player.setMediaItem(MediaItem.fromUri(request.version.url), (from * 1000).toLong()); player.prepare(); player.play()
        scope.launch { while (true) { tick(); delay(200) } }
        scope.launch { delay(6000); stills.warm() }
        scope.launch {
            try { online = OpenSubs.find(request.title.kind, request.videoID, request.version.filename ?: request.version.name); onlineNote = if (online.isEmpty()) "No hay en español ni inglés" else null } catch (e: Trouble) { onlineNote = "No se pudieron cargar" }
            searched = true; if (decided) autoOnline()
        }
        if (request.episode != null) scope.launch { try { skips = trial ?: Addon.standard.skips(request.title.kind, request.videoID) } catch (e: Trouble) {} }
        poke()
    }
    fun skip() { val o = offer ?: return; used = o.part; offer = null; if (o.to == null) next() else go(o.to); if (panel == null) controls = false }

    private fun tick() {
        val now = System.nanoTime(); val step = minOf(2.0, (now - lastTick) / 1e9); lastTick = now
        if (player.duration > 0) duration = player.duration / 1000.0
        if (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_ENDED) position = player.currentPosition / 1000.0
        playing = if (aim != null && !searching) wasPlaying else player.playWhenReady; waiting = problem == null && (searching || player.playbackState == Player.STATE_BUFFERING)
        if (player.isPlaying) { watched += step; started = true }
        line = if (cues.isEmpty()) null else OpenSubs.line(position - shift, cues)
        val o = if (problem != null || aim != null) null else Skip.offer(skips, position, duration, canNext, used)
        if (o != offer) { if (o != null) since = System.currentTimeMillis(); offer = o }; fresh = o != null && System.currentTimeMillis() - since < 12000
        if (started && System.currentTimeMillis() - lastSave > 8000 && player.isPlaying) save()
    }
    private fun save(finished: Boolean = false) {
        if (!started || duration <= 0) return
        lastSave = System.currentTimeMillis()
        if (watched >= 30) { val w = (watch ?: Watch(uuid(), request.videoID, request.title, request.episode, Instant.now().minusSeconds(watched.toLong()), 0, Here.kind)).copy(seconds = watched.toInt()); watch = w; app.log(w) }
        app.save(Progress(request.videoID, request.title, request.episode, if (finished) duration else position, duration, file = request.version.key))
    }
    fun close() { if (closed) return; if (player.playbackState != Player.STATE_ENDED) save(); closed = true; player.removeListener(this); player.release(); scope.cancel() }

    override fun onPlaybackStateChanged(s: Int) { if (s == Player.STATE_ENDED && started) { save(true); if (canNext) next() else app.playing = null } }
    override fun onPlayerError(e: PlaybackException) {
        problem = when (e.errorCode) {
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "Se cortó la conexión con el video"
            PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED, PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES, PlaybackException.ERROR_CODE_DECODER_INIT_FAILED -> if (Here.phone) "Este aparato no puede abrir esta versión. Prueba con otra." else "Esta TV no puede abrir esta versión. Prueba con otra."
            else -> "No se pudo abrir este archivo. Prueba con otra versión."
        }
        details = e.errorCodeName; android.util.Log.w("Luneta", "reproductor ${e.errorCodeName}"); controls = true
    }
    fun retry() { problem = null; player.prepare(); player.play() }
    override fun onCues(g: androidx.media3.common.text.CueGroup) { embedded = g.cues }

    // Pistas

    override fun onTracksChanged(t: Tracks) {
        fun refs(type: Int): List<Pair<Ref, Format>> = t.groups.filter { it.type == type }.flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it, true) }.map { Ref(g.mediaTrackGroup, it) to g.getTrackFormat(it) } }
        fun raw(l: List<Pair<Ref, Format>>) = l.mapIndexed { i, (_, f) -> Pick.Raw(i, f.label ?: "", f.language) }
        fun chosen(type: Int, l: List<Ref>): Int? = t.groups.firstOrNull { it.type == type && it.isSelected }?.let { g -> l.indexOfFirst { it.group == g.mediaTrackGroup && g.isTrackSelected(it.index) }.takeIf { it >= 0 } }
        val a = refs(C.TRACK_TYPE_AUDIO); val s = refs(C.TRACK_TYPE_TEXT); audioRefs = a.map { it.first }; textRefs = s.map { it.first }; rawAudio = raw(a); rawText = raw(s)
        audio = Pick.tidy(rawAudio, original); captions = Pick.tidy(rawText, strict = true); audioID = chosen(C.TRACK_TYPE_AUDIO, audioRefs); captionID = chosen(C.TRACK_TYPE_TEXT, textRefs)
        if (!chose && rawAudio.isNotEmpty()) { chose = true; Pick.audio(rawAudio, app.speech, original)?.let { if (it != audioID) { pickAudio(it); return } } }
        if (!decided && rawAudio.isNotEmpty()) decide()
    }
    private fun override(type: Int, r: Ref?) { player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(type, r == null).clearOverridesOfType(type).apply { if (r != null) setOverrideForType(TrackSelectionOverride(r.group, r.index)) }.build() }
    fun pickAudio(id: Int) { audioRefs.getOrNull(id)?.let { override(C.TRACK_TYPE_AUDIO, it) }; audioID = id }
    private fun pickText(id: Int?) { override(C.TRACK_TYPE_TEXT, id?.let(textRefs::getOrNull)); captionID = id }
    /** Si el audio no está en español se ponen solos en español: primero los del archivo; si no, los de OpenSubtitles. */
    private fun decide() {
        decided = true; val es = rawAudio.firstOrNull { it.id == audioID }?.let(Pick::language)?.let { it == "es" } ?: request.version.latino
        if (es || !app.captions) { pickText(null); return }
        val own = Pick.spanish(rawText.filter { r -> captions.any { it.first == r.id } }); pickText(own); if (own == null && searched) autoOnline()
    }
    private fun autoOnline() {
        if (onlineID != null || captionID != null || !app.captions || rawAudio.firstOrNull { it.id == audioID }?.let(Pick::language) == "es") return
        if (rawAudio.firstOrNull { it.id == audioID }?.let(Pick::language) == null && request.version.latino) return
        subJob = scope.launch { OpenSubs.firstComplete(online.filter { it.isSpanish }, request.title.kind)?.let { (h, c) -> cues = c; onlineID = h.id } }
    }
    fun captionsOff() { subJob?.cancel(); cues = emptyList(); onlineID = null; pickText(null); app.captions = false }
    fun caption(id: Int) { subJob?.cancel(); cues = emptyList(); onlineID = null; pickText(id); app.captions = true }
    fun caption(h: SubHit) { subJob?.cancel(); app.captions = true; onlineNote = "Cargando…"; subJob = scope.launch { try { val c = OpenSubs.cues(h); pickText(null); cues = c; onlineID = h.id; onlineNote = null } catch (e: Trouble) { onlineNote = "Ese no se pudo cargar" } } }
    fun nudge(d: Double) { shift = if (d == 0.0) 0.0 else (shift + d).coerceIn(-60.0, 60.0) }

    // Controles

    fun toggle() { if (problem != null) return retry(); if (aim != null) return land(); player.playWhenReady = !player.playWhenReady; playing = player.playWhenReady; if (!playing) save(); poke() }
    fun pick(r: Float) { rate = r; player.setPlaybackSpeed(r) }
    fun go(s: Double) {
        val t = s.coerceIn(0.0, maxOf(0.0, duration - 1)); seekJob?.cancel(); landed = System.currentTimeMillis()
        if (!guide.active) { aim = null; position = t; player.seekTo((t * 1000).toLong()); return }
        // Sin índice: primero se encuentra el lugar. Si no se puede, se queda donde iba en vez de volver al inicio.
        aim = t; seekJob = scope.launch { val ok = guide.prepare(t); landed = System.currentTimeMillis(); aim = null; if (ok) { position = t; player.seekTo((t * 1000).toLong()) } }
    }
    /** Entra al modo línea de tiempo: cada toque suma y, si lo dejas apretado, avanza más rápido. No salta hasta que piques OK; con Atrás se queda donde ibas. */
    fun hop(way: Int, held: Int) {
        if (duration <= 0) return
        val step = if (held > 40) 120.0 else if (held > 20) 60.0 else if (held > 6) 30.0 else 10.0
        if (searching) return
        if (aim == null) { wasPlaying = player.playWhenReady; player.playWhenReady = false }
        val t = ((aim ?: position) + way * step).coerceIn(0.0, duration - 1); aim = t; stills.ask(t); poke()
    }
    fun land() { val t = aim ?: return; if (searching) return; stills.rest(); player.playWhenReady = true; playing = true; go(t); poke() }
    /** Atrás: se sale sin moverse de donde iba. */
    fun cancelAim() { if (searching) return; aim = null; stills.rest(); player.playWhenReady = wasPlaying; playing = wasPlaying; poke() }
    /** OK sobre la línea: en modo línea de tiempo confirma el salto; si no, pausa o sigue. */
    fun press() { if (aim != null) land() else if (System.currentTimeMillis() - landed > 600) toggle() }
    val searching get() = seekJob?.isActive == true
    fun next() { following?.let(::open) }
    fun open(e: Episode) {
        if (closed) return; player.pause(); waiting = true
        scope.launch {
            try { val v = app.addon.versions(Kind.Series, e.id); val pick = v.firstOrNull { it.name == request.version.name && !it.doubt } ?: Pick.best(v, app.speech)
                if (pick == null) problem = "Todavía no hay versiones de ${e.code}." else app.playing = PlayRequest(request.title, e, pick) } catch (x: Trouble) { problem = x.message }
        }
    }
    /** Enseña los controles y los esconde solos. */
    fun poke() { controls = true; hideJob?.cancel(); hideJob = scope.launch { delay(4500); while (!playing || panel != null || aim != null || problem != null) delay(1000); controls = false } }

    /** Las pruebas la cambian para tener una bocina de mentira. */
    companion object { var factory: (Context) -> DefaultRenderersFactory = ::DefaultRenderersFactory; var trial: List<Skip>? = null }
}
