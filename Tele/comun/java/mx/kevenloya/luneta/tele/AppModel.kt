package mx.kevenloya.luneta.tele

import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import mx.kevenloya.luneta.tele.core.*

/** at: empieza justo en ese segundo, sin preguntarle a la biblioteca. */
data class PlayRequest(val title: Title, val episode: Episode?, val version: Version, val at: Double? = null) { val videoID get() = episode?.id ?: title.id }

/** Todo se toca desde el hilo principal. */
class AppModel(private val store: Store, private val scope: CoroutineScope, cloudBase: String = Cloud.HOME) {
    enum class Source { Own, Shared, Standard }
    enum class Stage { SignIn, Profiles, App }

    var email by mutableStateOf<String?>(null); private set
    var guest by mutableStateOf(store["sinCuenta"] != null); private set
    var profiles by mutableStateOf<List<Profile>>(emptyList()); private set
    var profile by mutableStateOf<Profile?>(null); private set
    var last: String? = null; private set
    var library by mutableStateOf(Library()); private set
    var addon by mutableStateOf(Addon.standard); private set
    var source by mutableStateOf(Source.Standard); private set
    var manifest by mutableStateOf<Manifest?>(null); private set
    var manifestError by mutableStateOf<String?>(null); private set
    var forYou by mutableStateOf(ForYou()); private set
    var forYouReady by mutableStateOf(false); private set
    var notice by mutableStateOf<String?>(null)
    var syncProblem by mutableStateOf<String?>(null); private set
    var playing by mutableStateOf<PlayRequest?>(null)
    var speech by mutableStateOf(Speech.of(store["audio"])); private set
    /** El día que están enseñando las pantallas: al cambiar, Inicio se arma otra vez con lo de hoy. */
    var day by mutableStateOf(LocalDate.now().toEpochDay().toInt()); private set
    /** La foto de cada género sale de su Top 10 de hoy. Cambia cada día, no se repite entre géneros y se guarda para que salga de inmediato. */
    class Scene(val image: String, val id: String, val day: Int)
    val art = mutableStateMapOf<String, Scene>()

    // Solo en el teléfono
    /** Correo del que se espera el código; se guarda por si el sistema cierra la app mientras lo buscas. */
    class Waiting(val email: String, val sent: Long, val recovery: Boolean)
    var waiting by mutableStateOf<Waiting?>(null); private set
    /** Entró para recuperar la cuenta, pero la contraseña nueva no se guardó. */
    var needsPassword by mutableStateOf(false)
    /** Solo quien administra Luneta ve el Hub. */
    var isAdmin by mutableStateOf(false); private set
    var lastSync by mutableStateOf<Long?>(null); private set
    /** El QR de otro aparato que está esperando respuesta. */
    var invite by mutableStateOf<Invite?>(null)
    class Cover(val image: String, val title: String)
    /** La escena de cada plataforma en Catálogos: algo de su Top 10 de hoy. */
    val covers = mutableStateMapOf<String, Cover>()
    private var coverDay = 0
    private var guestTastes by mutableStateOf<List<Title>>(emptyList())

    class StremioLink(val key: String, val email: String, val last: Long?)
    private val stremioLinks = mutableStateMapOf<String, StremioLink>(); private val stremioSpot get() = profile?.id ?: "sin"

    private val cloud: Cloud
    val hub get() = cloud
    private val lists = HashMap<String, List<Title>>(); private val platformRows = HashMap<String, ForYou>()
    private var lastTaste: String? = null; private var checkedIn = 0L; private var syncing = false; private var again = false; private var planned: Job? = null

    val stage get() = if (email == null && !guest) Stage.SignIn else if (email != null && profile == null) Stage.Profiles else Stage.App
    val today: Int get() = LocalDate.now().toEpochDay().toInt()

    init {
        val s = store.secret("sesion")?.let(Session::of)
        email = s?.email
        profiles = store["perfiles"]?.let { t -> runCatching { parse(t).jsonObject.list("l").each(Profile::of) }.getOrNull() } ?: emptyList()
        // Al abrir siempre se pregunta quién está viendo; el de la última vez queda señalado
        last = store["perfil"]?.let { t -> runCatching { Profile.of(parse(t).jsonObject)?.id }.getOrNull() }
        library = if (s != null) Library() else store.library(null)?.let(Library::of) ?: Library()
        store["fondosGeneros"]?.split("\n")?.forEach { l -> val x = l.split("\t"); if (x.size == 4) x[3].toIntOrNull()?.let { art[x[0]] = Scene(x[1], x[2], it) } }
        store.secret("espera")?.split("\n")?.let { if (it.size == 3) waiting = Waiting(it[0], it[1].toLongOrNull() ?: 0, it[2] == "1") }
        store["portadas"]?.split("\n")?.forEach { l -> val x = l.split("\t"); if (x.size == 3) covers[x[0]] = Cover(x[1], x[2]) }
        store["gustos"]?.let { t -> guestTastes = runCatching { parse(t).jsonObject.list("l").each(Title::of) }.getOrDefault(emptyList()) }
        store.secret("stremio")?.let { t -> runCatching { parse(t).jsonObject.forEach { (k, v) -> v.jsonObject.let { o -> stremioLinks[k] = StremioLink(o.text("k")!!, o.text("m") ?: "", o.num("t")?.toLong()) } } } }
        cloud = Cloud(cloudBase, s) { n -> store.secret("sesion", n?.json()); scope.launch { if (n == null) closed() } }
        pickAddon()
    }

    // Addon

    private fun pickAddon() {
        val old = addon
        val own = store.secret("addon")?.let(Addon::of); val shared = store.secret("compartido")?.let(Addon::of)
        addon = own ?: shared ?: Addon.standard; source = if (own != null) Source.Own else if (shared != null) Source.Shared else Source.Standard
        if (addon != old) { manifest = null; manifestError = null; lists.clear() }
    }
    fun disconnect() { scope.launch {
        if (email != null) try { cloud.saveAddon(null) } catch (e: Trouble) { notice = "No se pudo quitar el link de tu cuenta. ${e.message}"; return@launch }
        store["addonDeCuenta"] = null; store.secret("addon", null); pickAddon(); loadManifest()
    } }
    /** Guarda tu link en tu cuenta. Si no se pudo, se queda aquí y se intenta la próxima vez. */
    private suspend fun keepAddon(link: String) { if (email == null) return; store["addonDeCuenta"] = try { cloud.saveAddon(link); "1" } catch (e: Trouble) { null } }
    /** Revisa el link antes de guardarlo. */
    suspend fun connect(link: String) {
        val a = Addon.of(link) ?: throw Trouble(Trouble.What.Data, "Ese link no parece de un addon. Debe terminar en manifest.json."); val m = a.manifest()
        store.secret("addon", a.base); keepAddon(a.base); addon = a; source = Source.Own; lists.clear(); manifest = m; manifestError = null
    }
    fun clearLists() { lists.clear() }
    private suspend fun trending(s: Shelf): List<Title> {
        val c = s.code; suspend fun some(c: Catalog) = try { titles(c) } catch (e: Trouble) { emptyList() }
        if (!s.isNewest && c != null) {
            val a = some(Genre.list(Kind.Movie, "en", c)); val b = some(Genre.list(Kind.Series, "en", c))
            val l = (0 until maxOf(a.size, b.size)).flatMap { listOfNotNull(a.getOrNull(it), b.getOrNull(it)) }; if (l.any { it.background != null }) return l
        }
        return s.lists.lastOrNull()?.second?.let { some(it) } ?: emptyList()
    }
    suspend fun loadCovers(shelves: List<Shelf>) {
        val d = today; if (shelves.isEmpty() || coverDay == d) return
        val all = coroutineScope { shelves.map { s -> async { s to trending(s) } }.awaitAll() }
        val used = HashSet<String>(); var n = 0
        for ((s, l) in all) { val good = l.filter { it.background != null && it.id !in used }.take(6); if (good.isEmpty()) continue; val t = good[d % good.size]; used += t.id; n++; covers[s.name] = Cover(t.background!!, t.name) }
        if (n == 0) return
        store["portadas"] = covers.entries.joinToString("\n") { (k, v) -> "$k\t${v.image}\t${v.title}" }; if (n == shelves.size) coverDay = d
    }
    suspend fun loadManifest(force: Boolean = false) {
        if (manifest != null && !force) return
        manifestError = null
        try { val m = addon.manifest(); if (force) lists.clear(); manifest = m } catch (e: Trouble) { manifestError = e.message }
    }
    private suspend fun loadShared() {
        val (own, shared) = try { cloud.addons() } catch (e: Trouble) { return } // sin conexión se queda como estaba
        if (email == null) return
        // Tu link vive en tu cuenta: el de aquí se sube si la cuenta no tenía; si lo cambiaste o quitaste en otro aparato, aquí también
        val mine = store.secret("addon"); val before = addon
        if (own != null) { if (own != mine) store.secret("addon", own); store["addonDeCuenta"] = "1" }
        else if (mine != null) { if (store["addonDeCuenta"] != null) { store.secret("addon", null); store["addonDeCuenta"] = null } else keepAddon(mine) }
        if (shared != store.secret("compartido")) store.secret("compartido", shared)
        pickAddon(); if (addon != before) loadManifest()
    }
    /** Las listas de géneros y categorías siempre salen del addon de fábrica. */
    fun sourceOf(c: Catalog) = if (c.id.startsWith("lun.")) Addon.standard else addon
    suspend fun titles(c: Catalog): List<Title> = lists[c.id] ?: sourceOf(c).titles(c).also { if (it.isNotEmpty()) lists[c.id] = it }
    fun cached(c: Catalog) = lists[c.id]
    /** Al volver otro día, las listas se piden de nuevo. */
    fun newDay() { if (day != today) { day = today; lists.clear(); platformRows.clear(); lastTaste = null } }
    suspend fun loadArt(g: Genre) {
        val d = day; if (art[g.id]?.day == d) return
        val l = try { titles(Genre.list(if (g.movies) Kind.Movie else Kind.Series, "top", g.id)) } catch (e: Trouble) { return }
        if (art[g.id]?.day == d) return
        val used = art.values.filter { it.day == d }.map { it.id }.toSet(); val good = l.filter { it.background != null && it.id !in used }.take(5); if (good.isEmpty()) return
        val t = good[d % good.size]; art[g.id] = Scene(t.background!!, t.id, d); store["fondosGeneros"] = art.entries.joinToString("\n") { (k, v) -> "$k\t${v.image}\t${v.id}\t${v.day}" }
    }
    /** La portada pasa por lo mejor de "Para ti"; sin gustos todavía, por lo más visto. Cada día empieza en otro título. */
    suspend fun heroes(): List<Title> {
        withTimeoutOrNull(6000) { while (!forYouReady) delay(80) }
        var l = forYou.mixed.take(12).filter { it.background != null }
        if (l.size < 4) { val m = titles(Genre.list(Kind.Movie, "top")); val s = titles(Genre.list(Kind.Series, "top")); l = (0 until maxOf(m.size, s.size)).flatMap { listOfNotNull(m.getOrNull(it), s.getOrNull(it)) }.filter { it.background != null } }
        l = l.take(10); return if (l.isEmpty()) l else (day % l.size).let { l.drop(it) + l.take(it) }
    }

    /** De qué plataforma es lo que dejaste a medias, cuando el guardado no lo dice. */
    private val learned = mutableStateMapOf<String, List<String>>()
    fun platforms(t: Title) = t.platforms.ifEmpty { learned[t.id] ?: emptyList() }
    suspend fun learnPlatforms() { for (t in library.continueWatching.take(20).map { it.title }) if (t.platforms.isEmpty() && t.id !in learned) try { learned[t.id] = addon.details(t.kind, t.id).platforms } catch (e: Trouble) {} }

    // Para ti

    val tastes get() = profile?.tastes ?: guestTastes
    val moreSeries get() = library.progress.take(20).let { l -> l.count { it.title.kind == Kind.Series } > l.count { it.title.kind == Kind.Movie } }
    suspend fun loadForYou(force: Boolean = false) {
        val signals = library.signals(tastes); val known = library.known(tastes)
        val key = signals.joinToString("") { "${it.id}${(it.weight * 4).toInt()}" } + "|${known.size}"
        if (!force && key == lastTaste) return
        if (signals.none { it.weight > 0 }) { forYou = ForYou(); forYouReady = true; lastTaste = key; platformRows.clear(); return }
        try { forYou = Addon.standard.forYou(signals, known); lastTaste = key; platformRows.clear() } catch (e: Trouble) {} // se queda lo que había
        forYouReady = true
    }
    suspend fun forYouOn(platform: String): ForYou {
        platformRows[platform]?.let { return it }
        val signals = library.signals(tastes); if (signals.none { it.weight > 0 }) return ForYou()
        return try { Addon.standard.forYou(signals, library.known(tastes), platform).also { platformRows[platform] = it } } catch (e: Trouble) { ForYou() }
    }
    fun save(tastes: List<Title>) {
        val p = profile?.copy(tastes = tastes.take(20).map { Title(it.id, it.kind, it.name, it.poster) }) ?: return
        profile = p; store["perfil"] = p.json().toString()
        scope.launch { try { cloud.update(p) } catch (e: Trouble) { notice = e.message }; loadForYou() }
    }

    /** Igual, pero avisa si no se pudo guardar. También sirve sin cuenta. */
    suspend fun keepTastes(l: List<Title>) {
        val light = l.take(20).map { Title(it.id, it.kind, it.name, it.poster) }; val p = profile?.copy(tastes = light)
        if (p != null) { cloud.update(p); profile = p; store["perfil"] = p.json().toString() } else { guestTastes = light; store["gustos"] = "{\"l\":[${light.joinToString(",") { it.json().toString() }}]}" }
        scope.launch { loadForYou() }
    }

    // Mi lista y progreso

    fun toggleLike(t: Title) = change(2000) { it.toggleLike(t) }
    fun restoreLike(t: Title) = change(2000) { it.restoreLike(t) }
    fun save(p: Progress) = change(30_000) { it.save(p) }
    /** El archivo con el que se quedó a medias, para seguir con el mismo. */
    fun fileFor(videoID: String?) = videoID?.let(library::progressFor)?.takeIf { !it.isFinished && it.position > 60 }?.file
    /** El reproductor pide escoger otra versión al regresar a la ficha. */
    var choosing = false
    fun forget(t: Title) = change(2000) { it.forget(t.id) }
    fun log(w: Watch) { if (profile != null) change(30_000) { it.log(w) } }
    private fun change(soon: Long, f: (Library) -> Library) { library = f(library); saveLibrary(); plan(soon) }
    private fun saveLibrary() { val l = library; val p = profile?.id; scope.launch(Dispatchers.IO) { store.library(p, l.json()) } }

    // Entrar y salir

    fun useWithoutAccount() { store["sinCuenta"] = "1"; guest = true; profile = null; library = store.library(null)?.let(Library::of) ?: Library(); notice = null }
    fun leaveGuest() { store["sinCuenta"] = null; guest = false }
    suspend fun start(t: Ticket) = cloud.qrStart(t.code, t.secret)
    /** true cuando el teléfono ya dijo que sí y la tele quedó adentro. */
    suspend fun claim(t: Ticket): Boolean {
        val pass = cloud.qrClaim(t.code, t.secret) ?: return false
        pass.box?.let(t::open)?.let(Addon::of)?.let { store.secret("addon", it.base); pickAddon() }
        leaveGuest(); profiles = emptyList(); profile = null; library = Library(); notice = null
        email = pass.email
        checkIn(true); if (email == null) return true
        loadShared()
        try { loadProfiles() } catch (e: Trouble) { notice = e.message }
        scope.launch { loadManifest() }
        return true
    }
    /** Con correo y contraseña, escritos con el control. */
    suspend fun signIn(mail: String, password: String) {
        cloud.signIn(mail.trim().lowercase(), password); leaveGuest(); profiles = emptyList(); profile = null; library = Library(); notice = null; email = cloud.session?.email
        checkIn(true); if (email == null) return
        loadShared(); try { loadProfiles() } catch (e: Trouble) { notice = e.message }
        scope.launch { loadManifest() }
    }
    // Crear cuenta y recuperar la contraseña

    private fun clean(m: String) = m.trim().lowercase()
    private fun wait(mail: String, recovery: Boolean) { waiting = Waiting(mail, System.currentTimeMillis(), recovery).also { store.secret("espera", "${it.email}\n${it.sent}\n${if (recovery) 1 else 0}") }; notice = null }
    fun forgetEmail() { waiting = null; store.secret("espera", null); notice = null }
    private suspend fun entered() {
        forgetEmail(); leaveGuest(); profiles = emptyList(); profile = null; library = Library(); notice = null; email = cloud.session?.email
        checkIn(true); if (email == null) return
        loadShared(); try { loadProfiles() } catch (e: Trouble) {}
        scope.launch { loadManifest() }
    }
    suspend fun signUp(address: String, password: String) { val m = clean(address); if (cloud.signUp(m, password)) entered() else wait(m, false) }
    suspend fun enter(address: String, password: String) {
        val m = clean(address)
        try { cloud.signIn(m, password) } catch (e: Trouble) { if ("email_not_confirmed" !in e.detail) throw e; cloud.resend(m); wait(m, false); return } // le falta el código
        entered()
    }
    suspend fun recover(address: String) { val m = clean(address); cloud.recover(m); wait(m, true) }
    suspend fun resend() { val w = waiting ?: return; if (w.recovery) cloud.recover(w.email) else cloud.resend(w.email); wait(w.email, w.recovery) }
    /** En una recuperación se guarda la contraseña nueva antes de pasar. */
    suspend fun enterCode(code: String, password: String) {
        val w = waiting ?: return
        cloud.enter(w.email, code, w.recovery)
        if (w.recovery) try { cloud.setPassword(password) } catch (e: Trouble) { needsPassword = true }
        entered()
    }
    suspend fun setPassword(p: String) { cloud.setPassword(p); needsPassword = false }

    // Aparatos, historial y el QR de otros aparatos

    val thisDevice: String get() = store["aparato"] ?: ""
    suspend fun devices() = cloud.devices()
    suspend fun close(d: Device, user: String? = null) = cloud.close(d.id, user)
    suspend fun history(before: java.time.Instant? = null): List<Watch> {
        val p = profile ?: return emptyList(); val seen = library.watches.values.toList()
        if (seen.isNotEmpty()) try { cloud.add(seen, p.id); library = library.confirm(seen); saveLibrary() } catch (e: Trouble) {}
        return cloud.history(p.id, before)
    }
    suspend fun deleteHistory(id: String? = null) { profile?.let { cloud.deleteHistory(it.id, id) } }
    suspend fun peek(i: Invite) = cloud.qrPeek(i.code)
    /** Deja entrar al otro aparato. Si aquí tienes tu propio link, se lo pasa cifrado: el servidor no lo puede leer. */
    suspend fun approve(i: Invite): Pair<String, Boolean> { val box = if (source == Source.Own) store.secret("addon")?.let { Ticket.seal(it, i) } else null; return cloud.qrApprove(i.code, box) to (box != null) }

    // Stremio

    val stremio get() = stremioLinks[stremioSpot]
    var stremioBusy by mutableStateOf(false); private set
    private fun keepStremio() = store.secret("stremio", if (stremioLinks.isEmpty()) null else buildJsonObject { stremioLinks.forEach { (k, v) -> putJsonObject(k) { put("k", v.key); put("m", v.email); v.last?.let { put("t", it) } } } }.toString())
    /** true cuando ya lo aceptaste en Stremio. */
    suspend fun claimStremio(c: Stremio.Code): Boolean {
        val spot = stremioSpot; val key = Stremio.claim(c) ?: return false; val mail = try { Stremio.email(key) } catch (e: Trouble) { "" }
        stremioLinks[spot] = StremioLink(key, mail, null); keepStremio(); return true
    }
    /** Junta lo visto allá con lo de este perfil. Regresa cuántos títulos y cuántos van a medias. */
    suspend fun importStremio(all: Boolean = true): Pair<Int, Int> {
        val l = stremio ?: return 0 to 0; if (stremioBusy) return 0 to 0
        stremioBusy = true; val spot = stremioSpot; val start = System.currentTimeMillis()
        try {
            var items = Stremio.items(l.key); if (!all) l.last?.let { t -> items = items.filter { it.seen.toEpochMilli() > t - 2 * 86_400_000L } }
            val there = Stremio.library(items)
            if (spot != stremioSpot || stremio?.key != l.key) return 0 to 0
            stremioLinks[spot] = StremioLink(l.key, l.email, start); keepStremio()
            change(1000) { it.adopt(there) }; loadForYou()
            val mine = library.continueWatching.map { it.title.id }.toSet()
            return there.progress.map { it.title.id }.toSet().size to there.continueWatching.count { it.title.id in mine }
        } catch (e: Trouble) { if (e.what == Trouble.What.SignedOut) unlinkStremio(spot); throw e } finally { stremioBusy = false }
    }
    /** Al abrir la app trae lo nuevo, cuando mucho cada media hora. */
    suspend fun refreshStremio() { val t = stremio?.last ?: return; if (System.currentTimeMillis() - t > 1_800_000) try { importStremio(false) } catch (e: Trouble) {} }
    fun unlinkStremio(spot: String = stremioSpot) { val l = stremioLinks.remove(spot) ?: return; keepStremio(); scope.launch { Stremio.close(l.key) } }

    private suspend fun checkIn(force: Boolean = false) {
        if (email == null || (!force && System.currentTimeMillis() - checkedIn < 600_000)) return
        val id = store["aparato"] ?: uuid().also { store["aparato"] = it }
        try { isAdmin = cloud.touch(id, Here.kind, "Android ${Build.VERSION.RELEASE}", BuildConfig.VERSION_NAME, profile?.id); checkedIn = System.currentTimeMillis() }
        catch (e: Trouble) { if (e.what == Trouble.What.Blocked) { playing = null; store.secret("addon", null); store.secret("compartido", null); pickAddon(); clear(); notice = e.message } }
    }
    /** La cerraron o venció: el link compartido no se queda en la tele. */
    private fun closed() { if (email != null) { store.secret("compartido", null); if (store["addonDeCuenta"] != null) { store.secret("addon", null); store["addonDeCuenta"] = null }; pickAddon(); clear() } }
    private fun clear() {
        planned?.cancel(); planned = null; (profiles + listOfNotNull(profile)).forEach { store.library(it.id, null) }
        email = null; profile = null; profiles = emptyList(); library = store.library(null)?.let(Library::of) ?: Library(); store["perfil"] = null; store["perfiles"] = null
        forYou = ForYou(); forYouReady = false; lastTaste = null; platformRows.clear(); syncProblem = null; checkedIn = 0
        isAdmin = false; needsPassword = false; lastSync = null; for (k in stremioLinks.keys.toList()) if (k != "sin") unlinkStremio(k)
    }
    suspend fun signOut(force: Boolean): Boolean {
        if (!force && library.hasPending) { sync(); if (library.hasPending) return false }
        email = null; cloud.signOut(); store.secret("compartido", null); if (!Here.phone || store["addonDeCuenta"] != null) store.secret("addon", null); store["addonDeCuenta"] = null; pickAddon(); clear(); return true
    }

    // Perfiles

    private var left = 0L
    /** Se abrió de nuevo aunque el sistema la tuviera guardada. */
    fun ask() { if (email != null && profile != null) switchProfile() }
    /** Lo que pidió una tarjeta del inicio de la TV: las pantallas lo abren y siguen donde iba. */
    var wanted by mutableStateOf<Title?>(null)
    /** La tarjeta dice de quién es: se entra directo a ese perfil, sin preguntar. */
    fun through(spot: String?, id: String) {
        left = 0; if (playing != null) playing = null
        if (email != null) { if (profile?.id != spot) { val p = profiles.firstOrNull { it.id == spot } ?: return ask(); if (profile != null) switchProfile(); choose(p) } } else if (!guest || spot != null) return
        wanted = library.progress.firstOrNull { it.title.id == id }?.title
    }
    /** Si la app se quedó abierta atrás un buen rato, al volver también pregunta. */
    fun away() { left = System.currentTimeMillis() }
    fun back() { val long = left > 0 && System.currentTimeMillis() - left > 600_000; left = 0; if (long && profile != null && playing == null && !busy()) switchProfile() }
    /** Hay algo andando en la TV: no se interrumpe para preguntar. */
    var busy: () -> Boolean = { false }

    suspend fun loadProfiles() {
        val l = cloud.profiles(); if (email == null) return
        profiles = l; store["perfiles"] = "{\"l\":[${l.joinToString(",") { it.json().toString() }}]}"
        val mine = profile ?: return
        val now = l.firstOrNull { it.id == mine.id }
        if (now == null) { store.library(mine.id, null); switchProfile() } else if (now != mine) { profile = now; store["perfil"] = now.json().toString() }
    }
    fun choose(p: Profile) {
        library = store.library(p.id)?.let(Library::of) ?: Library()
        // La primera vez, lo que ya estaba en el teléfono pasa a este perfil
        val old = if (Here.phone) store.library(null)?.let(Library::of)?.takeIf { !it.isEmpty } else null; if (old != null) { library = library.adopt(old); store.library(null, null) }
        profile = p; if (old != null) saveLibrary(); last = p.id; store["perfil"] = p.json().toString()
        forYou = ForYou(); forYouReady = false; lastTaste = null; platformRows.clear(); checkedIn = 0; plan(0)
    }
    suspend fun saveProfile(p: Profile, isNew: Boolean) {
        if (isNew) cloud.addProfile(p) else cloud.update(p, true)
        try { loadProfiles() } catch (e: Trouble) {} // se baja la próxima vez
        profiles = if (profiles.any { it.id == p.id }) profiles.map { if (it.id == p.id) it.copy(name = p.name, color = p.color, avatar = p.avatar, photo = p.photo) else it } else profiles + p
        if (profile?.id == p.id) { profile = p; store["perfil"] = p.json().toString() }
    }
    suspend fun removeProfile(p: Profile) { cloud.removeProfile(p.id); store.library(p.id, null); profiles = profiles.filter { it.id != p.id }; if (profile?.id == p.id) switchProfile() }
    fun switchProfile() {
        val p = profile; val c = library.pending
        if (p != null && !c.isEmpty) scope.launch { try { cloud.push(c, p.id); store.library(p.id)?.let { store.library(p.id, Library.of(it).confirm(c).json()) } } catch (e: Trouble) {} }
        planned?.cancel(); planned = null; profile = null; library = Library(); store["perfil"] = null
    }

    // Sincronizar

    private fun plan(after: Long) {
        if (email == null || profile == null || (planned?.isActive == true && after > 5000)) return
        planned?.cancel()
        planned = scope.launch { delay(after); planned = null; sync() }
    }
    /** Baja lo nuevo, lo junta con lo de aquí y sube lo que falte. Sin internet se intenta después. */
    suspend fun sync() {
        val p = profile ?: return; if (email == null) return
        if (syncing) { again = true; return }
        syncing = true
        try {
            loadProfiles(); if (profile?.id != p.id) return
            checkIn(); loadShared()
            val news = cloud.pull(p.id, library.cursor); if (profile?.id != p.id) return
            library = library.merge(news)
            val out = library.pending
            if (!out.isEmpty) { cloud.push(out, p.id); if (profile?.id == p.id) library = library.confirm(out) }
            val seen = library.watches.values.toList()
            if (seen.isNotEmpty()) { cloud.add(seen, p.id); if (profile?.id == p.id) library = library.confirm(seen) }
            saveLibrary(); syncProblem = null; lastSync = System.currentTimeMillis()
        } catch (e: Trouble) { syncProblem = e.message } finally { syncing = false; if (again) { again = false; plan(0) } }
    }

    fun prefer(s: Speech) { speech = s; store["audio"] = s.key }
    /** En tablet, el menú de lado abierto. */
    var sidebar: Boolean get() = store["menuDeLado"] == "1"; set(v) { store["menuDeLado"] = if (v) "1" else "0" }
    /** Enseñar Seguir viendo en el inicio de la TV. */
    var homeRow: Boolean get() = store["inicioApagado"] == null; set(v) { store["inicioApagado"] = if (v) null else "1" }
    var captions: Boolean get() = store["subtitulosApagados"] == null; set(v) { store["subtitulosApagados"] = if (v) null else "1" }
    var captionSize: Int get() = store["tamanoSubtitulos"]?.toIntOrNull() ?: if (Here.phone) 22 else 26; set(v) { store["tamanoSubtitulos"] = "$v" }
}
