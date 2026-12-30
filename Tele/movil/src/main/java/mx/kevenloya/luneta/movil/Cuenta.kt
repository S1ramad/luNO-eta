package mx.kevenloya.luneta.movil

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateUtils
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.BuildConfig
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

/** "hace 5 minutos", "ayer". */
fun ago(t: Long): String = if (System.currentTimeMillis() - t < 60_000) "hace un momento" else DateUtils.getRelativeTimeSpanString(t, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString().replaceFirstChar { it.lowercase() }
fun ago(t: Instant?): String = t?.let { ago(it.toEpochMilli()) } ?: "Todavía no entra"

// Entrar

private enum class Step { Start, Create, SignIn, Forgot, Phone }

@Composable
private fun Brand(title: String, text: String) {
    val main = title == "Luneta"; val side = if (main) 128.dp else 72.dp
    Image(painterResource(R.drawable.luna), null, Modifier.size(side).clip(RoundedCornerShape(side * 0.23f)))
    Words(title, 36.sp, FontWeight.Bold, align = TextAlign.Center, height = 1.15f, modifier = Modifier.semantics { heading() }); Words(text, 17.sp, color = Soft, align = TextAlign.Center)
}

@Composable
fun SignIn() {
    val app = LocalApp.current; val sheets = LocalSheets.current; val scope = rememberCoroutineScope(); val focus = LocalFocusManager.current; val big = LocalBig.current
    var step by remember { mutableStateOf(Step.Start) }; var mail by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }; var code by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }; val second = remember { FocusRequester() }
    val w = app.waiting; val inside = w != null || step != Step.Start
    fun run(f: suspend () -> Unit) { if (busy) return; busy = true; error = null; app.notice = null; focus.clearFocus(); scope.launch { try { f() } catch (e: Trouble) { error = e.message }; busy = false } }
    fun go(s: Step) { step = s; error = null; app.notice = null }
    fun back() { focus.clearFocus(); error = null; app.notice = null; code = ""
        if (w != null) { mail = w.email; step = if (w.recovery) Step.Forgot else Step.Create; app.forgetEmail() } else if (step == Step.Forgot) step = Step.SignIn else { step = Step.Start; pass = "" } }
    BackHandler(inside) { back() }
    @Composable fun problem() = (error ?: app.notice)?.let { Words(it, 14.sp, color = Coral, align = TextAlign.Center) }
    @Composable fun form(title: String, text: String, button: String, act: suspend () -> Unit) {
        val withPass = step != Step.Forgot; val ready = '@' in mail && (!withPass || pass.length >= if (step == Step.Create) Cloud.SHORTEST else 1)
        Brand(title, text); Spacer(Modifier.height(4.dp))
        Entry(mail, "Tu correo", type = KeyboardType.Email, action = if (withPass) ImeAction.Next else ImeAction.Go, onDone = { if (withPass) runCatching { second.requestFocus() } else if (ready) run(act) }) { mail = it }
        if (withPass) PasswordEntry(pass, focus = second, onDone = { if (ready) run(act) }) { pass = it }
        problem(); BigButton(button, busy = busy, off = !ready) { run(act) }
        if (step == Step.SignIn) { TextTap("Olvidé mi contraseña") { go(Step.Forgot) }; TextTap("Crear una cuenta") { go(Step.Create) } } else if (step == Step.Create) TextTap("Ya tengo cuenta") { go(Step.SignIn) }
    }
    Box(Modifier.fillMaxSize().background(Ink).imePadding()) {
        BoxWithConstraints(Modifier.fillMaxSize()) { val high = maxHeight
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).heightIn(min = high).systemBarsPadding().padding(24.dp).padding(top = if (inside) 40.dp else 0.dp), Arrangement.Center, Alignment.CenterHorizontally) {
                Column(Modifier.widthIn(max = 460.dp).fillMaxWidth(), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
                    if (w != null) {
                        val ready = code.count(Char::isDigit) >= 6 && (!w.recovery || pass.length >= Cloud.SHORTEST); val send = { run { app.enterCode(code, pass) } }
                        Glyph(Icons.Rounded.MarkEmailUnread, 64.dp, Coral); Words("Escribe el código", 32.sp, FontWeight.Bold, align = TextAlign.Center, height = 1.15f); Words("Te mandamos un código a ${w.email}. Si no lo ves, revisa el correo no deseado.", 17.sp, color = Soft, align = TextAlign.Center)
                        Entry(code, "Código", type = KeyboardType.Number, center = true, size = 22.sp, weight = FontWeight.SemiBold, action = if (w.recovery) ImeAction.Next else ImeAction.Go, onDone = { if (w.recovery) runCatching { second.requestFocus() } else if (ready) send() }) { code = it.filter(Char::isDigit).take(10) }
                        if (w.recovery) PasswordEntry(pass, "Contraseña nueva", second, { if (ready) send() }) { pass = it }
                        problem(); BigButton(if (w.recovery) "Guardar y entrar" else "Confirmar", busy = busy, off = !ready) { send() }
                        var left by remember(w.sent) { mutableIntStateOf(60) }; LaunchedEffect(w.sent) { while (true) { left = 60 - ((System.currentTimeMillis() - w.sent) / 1000).toInt(); if (left <= 0) break; delay(500) } }
                        TextTap(if (left > 0) "Mandar otro código ($left)" else "Mandar otro código", enabled = left <= 0 && !busy) { run { app.resend(); code = "" } }
                    } else when (step) {
                        Step.Start -> {
                            Brand("Luneta", "Con tu cuenta tienes Mi lista y Seguir viendo en todos tus aparatos."); Spacer(Modifier.height(12.dp))
                            BigButton("Crear cuenta") { go(Step.Create) }; SecondButton("Iniciar sesión") { go(Step.SignIn) }; if (big) SecondButton("Entrar con tu teléfono") { go(Step.Phone) }
                            problem(); TextTap("Usar sin cuenta") { app.useWithoutAccount() }; TextTap("Qué guardamos de ti", size = 14.sp, weight = FontWeight.Normal, color = Soft) { sheets.show(560.dp, 660.dp) { PrivacyPage() } }
                        }
                        Step.Create -> form("Crear cuenta", "Escribe tu correo y escoge una contraseña de al menos ${Cloud.SHORTEST} caracteres.", "Crear cuenta") { app.signUp(mail, pass) }
                        Step.SignIn -> form("Iniciar sesión", "Escribe el correo y la contraseña de tu cuenta.", "Entrar") { app.enter(mail, pass) }
                        Step.Forgot -> form("Recuperar contraseña", "Te mandamos un código a tu correo para que pongas una nueva.", "Mandar código") { pass = ""; app.recover(mail) }
                        Step.Phone -> PhoneSignIn()
                    }
                }
            }
        }
        if (inside) RoundGlass(Icons.Rounded.ChevronLeft, "Regresar", Modifier.statusBarsPadding().padding(start = 16.dp, top = 6.dp)) { back() }
    }
}

/** En la tablet: enseña un código para que tu teléfono la deje entrar. */
@Composable
private fun PhoneSignIn() {
    val app = LocalApp.current; var ticket by remember { mutableStateOf<Ticket?>(null) }; var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }
    // Cambia el código antes de que venza y pregunta cada 2 segundos
    LaunchedEffect(round) { problem = null
        while (true) { val t = Ticket()
            try { app.start(t); ticket = t; while (System.currentTimeMillis() - t.made < 270_000) { delay(2000); try { if (app.claim(t)) return@LaunchedEffect } catch (e: Trouble) { if (e.what != Trouble.What.Offline) throw e } } }
            catch (e: Trouble) { if (e.what != Trouble.What.QrExpired) { problem = e.message; ticket = null; return@LaunchedEffect } else delay(1500) } } }
    Words("Entra con tu teléfono", 32.sp, FontWeight.Bold, align = TextAlign.Center, height = 1.15f); Words("En Luneta de tu teléfono toca el ícono del QR, arriba en Inicio, y apunta aquí.", 17.sp, color = Soft, align = TextAlign.Center)
    Box(Modifier.padding(vertical = 14.dp).size(280.dp).clip(RoundedCornerShape(28.dp)).background(Color.White), Alignment.Center) { val t = ticket; if (t != null) Code(t.url, Modifier.size(236.dp)) else if (problem == null) Spinner(color = Ink) else Glyph(Icons.Rounded.WifiOff, 48.dp, Ink) }
    if (problem != null) { Words(problem!!, 14.sp, color = Coral, align = TextAlign.Center); TextTap("Intentar de nuevo") { round++ } } else Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(size = 18.dp, color = Soft); Words("Esperando a tu teléfono…", 15.sp, color = Soft) }
}
@Composable
private fun Code(text: String, modifier: Modifier) {
    val m = remember(text) { QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 0, EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M)) }
    Canvas(modifier) { val s = size.width / m.width; for (y in 0 until m.height) for (x in 0 until m.width) if (m[x, y]) drawRect(Ink, Offset(x * s, y * s), Size(s + 0.6f, s + 0.6f)) }
}

/** Poner o cambiar la contraseña con la sesión abierta. */
@Composable
fun PasswordPage() {
    val app = LocalApp.current; val s = LocalSheet.current; val scope = rememberCoroutineScope(); var text by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }
    fun save() { if (busy || text.length < Cloud.SHORTEST) return; busy = true; error = null; scope.launch { try { app.setPassword(text); s.close() } catch (e: Trouble) { error = e.message }; busy = false } }
    SheetPage("Contraseña", "Cancelar") { Column(Modifier.padding(24.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) {
        Words("Usa al menos ${Cloud.SHORTEST} caracteres. Con ella entras en tus otros aparatos.", 16.sp, color = Soft, align = TextAlign.Center); PasswordEntry(text, "Contraseña nueva", onDone = ::save) { text = it }
        error?.let { Words(it, 14.sp, color = Coral, align = TextAlign.Center) }; BigButton("Guardar", busy = busy, off = text.length < Cloud.SHORTEST) { save() }
    } }
}

@Composable
fun PrivacyPage() = SheetPage("Tus datos", right = "Listo", onRight = LocalSheet.current::close) {
    Group("Qué se guarda en tu cuenta", null, false, { Line("Tu correo, para que puedas entrar", icon = Icons.Rounded.MailOutline) }, { Line("Los nombres y colores de tus perfiles", icon = Icons.Rounded.PeopleOutline) }, { Line("Mi lista, tus gustos y tu historial, con fecha y hora", icon = Icons.Rounded.FavoriteBorder) }, { Line("Los aparatos donde usas la cuenta: tipo, sistema y última vez", icon = Icons.Rounded.Smartphone) }, { Line("El link de tu addon, si pegaste uno, para que llegue a tus otros aparatos", icon = Icons.Rounded.Key) }, { Line("Si vinculas Stremio, lo que ya viste allá pasa a tu perfil", icon = Icons.Rounded.Link) })
    Group("Qué no se guarda", null, false, { Line("Tu contraseña de Stremio: nunca la vemos, y el permiso se queda en este aparato", icon = Icons.Rounded.Link) }, { Line("Tu contraseña como la escribes: solo se guarda una versión que no se puede leer", icon = Icons.Rounded.Lock) })
    Group(null, null, false, { Line("Los datos están en Supabase, en Estados Unidos. Solo tu cuenta puede leerlos desde la app. Quien administra Luneta ve en su Hub tu correo, tus aparatos y cuándo entraste, pero no qué ves. También tiene acceso técnico a la base de datos. No hay anuncios ni se venden tus datos.") })
    Group(null, null, false, { Line("Puedes borrar tu historial cuando quieras en Ajustes. Para borrar tu cuenta completa, pídeselo a quien te invitó.") })
}

// Perfiles

@Composable
fun Profiles() {
    val app = LocalApp.current; val sheets = LocalSheets.current; var edit by remember { mutableStateOf(false) }; var ready by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }; val l = app.profiles
    LaunchedEffect(round) { error = null; try { app.loadProfiles() } catch (e: Trouble) { error = e.message }; ready = true }
    BackHandler(edit) { edit = false }
    val fresh = { sheets.show(520.dp, 760.dp) { ProfilePage(Profile(uuid(), "", l.size % TINTS.size), true) } }
    BoxWithConstraints(Modifier.fillMaxSize().background(Ink)) { val high = maxHeight
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).heightIn(min = high).systemBarsPadding().padding(24.dp), Arrangement.spacedBy(34.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
            Words(if (edit) "Editar perfiles" else "¿Quién está viendo?", 30.sp, FontWeight.Bold, align = TextAlign.Center, modifier = Modifier.semantics { heading() }); val e = error
            if (l.isEmpty() && !ready) Box(Modifier.height(200.dp), Alignment.Center) { Spinner() } else if (l.isEmpty() && e != null) Problem(e) { ready = false; round++ }
            else {
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(Modifier.widthIn(max = 560.dp), Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally), Arrangement.spacedBy(28.dp), maxItemsInEachRow = if (LocalLook.current.wide) 4 else 2) {
                    for (p in l) Tile(p.name, if (edit) "Editar a ${p.name}" else p.name, { if (edit) sheets.show(520.dp, 760.dp) { ProfilePage(p, false) } else app.choose(p) }) { Avatar(p, 108.dp); if (edit) Box(Modifier.size(108.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.45f)), Alignment.Center) { Glyph(Icons.Rounded.Edit, 36.dp) } }
                    if (l.size < Profile.LIMIT && !edit) Tile("Agregar", "Agregar perfil", fresh) { Box(Modifier.size(108.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.1f)), Alignment.Center) { Glyph(Icons.Rounded.Add, 44.dp, Soft) } }
                }
                if (l.isNotEmpty()) Box(Modifier.height(46.dp).tap(if (edit) "Listo" else "Editar") { edit = !edit }.dark(CircleShape).padding(horizontal = 24.dp), Alignment.Center) { Words(if (edit) "Listo" else "Editar", 17.sp, FontWeight.SemiBold) }
            }
        }
    }
}
@Composable
private fun Tile(name: String, label: String, go: () -> Unit, circle: @Composable BoxScope.() -> Unit) = Column(Modifier.width(124.dp).tap(label, onClick = go), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) { Box(content = circle); Words(name, 16.sp, FontWeight.Medium, lines = 1) }

private val HAIR = listOf("Calvo", "Rapado", "Corto", "Copete", "Rizado", "Afro", "Lacio largo", "Ondulado", "Fleco", "Coleta", "Chongo", "Rizado largo"); private val TONES = listOf("Negro", "Castaño oscuro", "Castaño", "Rubio", "Pelirrojo", "Canoso", "Morado", "Rosa"); private val EYES = listOf("Café", "Miel", "Verde", "Azul", "Gris", "Negro"); private val MOUTHS = listOf("Neutro", "Sonrisa", "Con dientes")
private val WEAR = listOf("lentes" to "Lentes", "sol" to "Lentes de sol", "aretes" to "Aretes", "sombrero" to "Sombrero", "gorra" to "Gorra"); private val RIVAL = mapOf("lentes" to "sol", "sol" to "lentes", "sombrero" to "gorra", "gorra" to "sombrero")
private val ROOMS = listOf("sala" to "Sala", "recamara" to "Recámara", "comedor" to "Comedor", "cocina" to "Cocina", "oficina" to "Oficina", "juegos" to "Juegos", "ninos" to "Niños", "jardin" to "Jardín", "cochera" to "Cochera", "gimnasio" to "Gimnasio")

@Composable
fun ProfilePage(p: Profile, isNew: Boolean) {
    val app = LocalApp.current; val s = LocalSheet.current; val scope = rememberCoroutineScope(); var name by remember { mutableStateOf(p.name) }; var color by remember { mutableIntStateOf(p.color) }; var a by remember { mutableStateOf(p.avatar) }; var photo by remember { mutableStateOf(p.photo) }
    // La cara y el cuarto que ibas armando, por si cambias de uno a otro
    var face by remember { mutableStateOf(p.avatar?.takeIf { it.room == null } ?: Face()) }; var room by remember { mutableStateOf(p.avatar?.room ?: "sala") }; var ask by remember { mutableStateOf(false) }; var busy by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }
    val n = name.trim().take(24); val kind = if (photo != null) 3 else if (a == null) 0 else if (a!!.room == null) 1 else 2
    fun put(f: Face) { face = f; a = f }
    fun work(f: suspend () -> Unit) { if (busy) return; busy = true; error = null; scope.launch { try { f(); s.close() } catch (e: Trouble) { error = e.message }; busy = false } }
    fun save() { if (n.isNotEmpty()) work { app.saveProfile(p.copy(name = n, color = color, avatar = a, photo = photo), isNew) } }
    SheetPage(if (isNew) "Perfil nuevo" else "Editar perfil", "Cancelar") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 12.dp), Arrangement.spacedBy(22.dp), Alignment.CenterHorizontally) {
            Avatar(Profile("", n.ifEmpty { "?" }, color, avatar = a, photo = photo), 120.dp)
            Segments(listOf("Inicial", "Avatar", "Cuarto") + if (p.photo != null) listOf("Foto") else emptyList(), kind, white = true) { photo = if (it == 3) p.photo else null; if (it < 3) a = when (it) { 0 -> null; 1 -> face; else -> face.copy(room = room) } }
            Entry(name, "Nombre", center = true, size = 20.sp, weight = FontWeight.SemiBold, caps = KeyboardCapitalization.Words) { name = it.take(24) }
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { for (r in TINTS.indices.chunked(4)) Row(Modifier.fillMaxWidth(), Arrangement.SpaceAround) { for (i in r) Ring(color == i, 56.dp, "Color ${i + 1}", { color = i }) { Box(Modifier.size(46.dp).clip(CircleShape).background(TINTS[i])) } } }
            val f = a
            if (kind == 1 && f != null) {
                fun look(x: Face) = Profile("", "", color, avatar = x)
                Options("Tono de piel", Parts.skins.size) { Dot(Color(Parts.skins[it]), f.skin == it, "Piel ${it + 1}") { put(f.copy(skin = it)) } }
                Options("Peinado de hombre", 6) { Pic(look(f.copy(hair = it)), f.hair == it, HAIR[it]) { put(f.copy(hair = it)) } }
                Options("Peinado de mujer", 6) { val i = it + 6; Pic(look(f.copy(hair = i)), f.hair == i, HAIR[i]) { put(f.copy(hair = i)) } }
                Options("Color de cabello", TONES.size) { Dot(Color(Parts.tones[it]), f.tone == it, TONES[it]) { put(f.copy(tone = it)) } }
                Options("Color de ojos", EYES.size) { Dot(Color(Parts.eyes[it]), f.eyes == it, EYES[it]) { put(f.copy(eyes = it)) } }
                Options("Expresión", MOUTHS.size) { Pic(look(f.copy(mouth = it)), f.mouth == it, MOUTHS[it]) { put(f.copy(mouth = it)) } }
                Options("Accesorios (puedes ponerte varios)", WEAR.size) { val k = WEAR[it].first; val on = k in f.wear; val with = f.copy(wear = f.wear.filter { x -> x != RIVAL[k] && x != k } + k); Pic(look(with), on, WEAR[it].second) { put(if (on) f.copy(wear = f.wear - k) else with) } }
                Row(Modifier.height(44.dp).tap("Al azar") { put(Face(Parts.skins.indices.random(), HAIR.indices.random(), TONES.indices.random(), EYES.indices.random(), MOUTHS.indices.random(), listOf(listOf("lentes", "sol"), listOf("sombrero", "gorra"), listOf("aretes")).filter { Math.random() < 0.25 }.map { it.random() })) }, Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Glyph(Icons.Rounded.Casino, 22.dp); Words("Al azar", 15.sp, FontWeight.SemiBold) }
            } else if (kind == 2 && f != null) {
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(Modifier.fillMaxWidth(), Arrangement.SpaceEvenly, Arrangement.spacedBy(16.dp)) { for ((id, t) in ROOMS) { val on = f.room == id; Column(Modifier.width(86.dp), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) {
                    // En un perfil nuevo el nombre se pone solo, mientras no hayas escrito otro
                    Ring(on, 80.dp, t, { room = id; a = face.copy(room = id); if (isNew && (n.isEmpty() || ROOMS.any { it.second == n })) name = t }) { Avatar(Profile("", "", color, avatar = Face(room = id)), 72.dp) }; Words(t, 12.sp, FontWeight.Medium, if (on) Color.White else Soft, lines = 1) } } }
            }
            error?.let { Words(it, 14.sp, color = Coral, align = TextAlign.Center) }
            BigButton(if (isNew) "Crear perfil" else "Guardar", busy = busy, off = n.isEmpty()) { save() }; if (!isNew) TextTap("Borrar perfil", color = Red, enabled = !busy) { ask = true }
        }
    }
    if (ask) Ask("¿Borrar a ${p.name}?", "Se borran su lista y lo que lleva visto en todos los aparatos.", "Borrar", true, close = { ask = false }) { work { app.removeProfile(p) } }
}
@Composable private fun Ring(on: Boolean, size: Dp, label: String, go: () -> Unit, content: @Composable BoxScope.() -> Unit) = Box(Modifier.size(size).tap(label, chosen = on, onClick = go).then(if (on) Modifier.border(3.dp, Color.White, CircleShape) else Modifier), Alignment.Center, content = content)
@Composable private fun Dot(c: Color, on: Boolean, label: String, go: () -> Unit) = Ring(on, 46.dp, label, go) { Box(Modifier.size(38.dp).clip(CircleShape).background(c).border(1.dp, Color.White.copy(alpha = 0.25f), CircleShape)) }
@Composable private fun Pic(p: Profile, on: Boolean, name: String, go: () -> Unit) = Column(Modifier.width(76.dp), Arrangement.spacedBy(5.dp), Alignment.CenterHorizontally) { Ring(on, 70.dp, name, go) { Avatar(p, 62.dp) }; Words(name, 11.sp, FontWeight.Medium, if (on) Color.White else Soft, lines = 1) }
@Composable private fun Options(name: String, count: Int, tile: @Composable (Int) -> Unit) = Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) { Words(name, 14.sp, FontWeight.SemiBold, Soft); Row(Modifier.horizontalScroll(rememberScrollState()).padding(4.dp), Arrangement.spacedBy(10.dp)) { repeat(count) { tile(it) } } }

// Ajustes

/** Campo para pegar el link del addon. */
@Composable
private fun LinkForm(button: String, done: () -> Unit) {
    val app = LocalApp.current; val scope = rememberCoroutineScope(); val clip = LocalContext.current.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager; var link by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }
    fun go() { if (busy || link.isBlank()) return; busy = true; error = null; scope.launch { try { app.connect(link); link = ""; done() } catch (e: Trouble) { error = e.message }; busy = false } }
    Column(Modifier.padding(14.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
        Entry(link, "Link de tu addon", type = KeyboardType.Uri, action = ImeAction.Go, onDone = ::go, end = { Box(Modifier.offset(x = 10.dp).size(40.dp).tap("Pegar") { clip?.primaryClip?.getItemAt(0)?.text?.let { link = it.toString() } }.clip(CircleShape).background(Color.White.copy(alpha = 0.14f)), Alignment.Center) { Glyph(Icons.Rounded.ContentPaste, 20.dp) } }) { link = it }
        error?.let { Words(it, 14.sp, color = Coral, align = TextAlign.Center) }; BigButton(button, busy = busy, off = link.isBlank()) { go() }
    }
}
/** Se abre desde una ficha cuando el addon solo trae catálogos. */
@Composable
fun LinkPage() { val s = LocalSheet.current; SheetPage("Link para ver", "Cancelar") { Words("El addon que trae Luneta muestra catálogos y fichas. Para reproducir, pega tu link personal. Con tu cuenta, llega solo a tus otros aparatos.", 16.sp, color = Soft, align = TextAlign.Center, modifier = Modifier.padding(horizontal = 24.dp, vertical = 10.dp)); LinkForm("Agregar") { s.close() } } }

@Composable
fun SettingsPage() {
    val app = LocalApp.current; val s = LocalSheet.current; val sheets = LocalSheets.current; val scope = rememberCoroutineScope(); var ask by remember { mutableStateOf<String?>(null) }; var busy by remember { mutableStateOf(false) }; var audio by remember { mutableStateOf(false) }; val p = app.profile
    SheetPage("Ajustes", right = "Listo", onRight = s::close) {
        if (app.email != null) Group("Cuenta", app.syncProblem, false,
            if (p == null) null else ({ Row(Modifier.fillMaxWidth().tap("Editar perfil de ${p.name}") { sheets.show(520.dp, 760.dp) { ProfilePage(p, false) } }.padding(horizontal = 16.dp, vertical = 12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Avatar(p, 44.dp); Column(Modifier.weight(1f)) { Words(p.name, 17.sp); Words("Editar perfil", 13.sp, color = Soft) }; Glyph(Icons.Rounded.ChevronRight, 20.dp, Soft) } }),
            if (p == null) null else ({ Line("Cambiar de perfil", arrow = true) { s.close(); app.switchProfile() } }),
            { Line("Preferencias de cuenta", arrow = true) { s.push { PreferencesPage() } } },
            { Line("Cerrar sesión", color = Coral, enabled = !busy, busy = busy) { busy = true; scope.launch { if (app.signOut(false)) s.close() else ask = "salir"; busy = false } } })
        else Group("Cuenta", "Con una cuenta, Mi lista y Seguir viendo te siguen a todos tus aparatos. Lo que ya tienes aquí se pasa a tu perfil.", false, { Line("Entrar o crear cuenta", color = Coral) { s.close(); app.leaveGuest() } })
        Group(null, "Trae a este perfil lo que ya viste en Stremio, para Seguir viendo y Para ti.", false, { Line("Stremio", if (app.stremio == null) "Vincular" else "Vinculado", Icons.Rounded.Link, true) { s.push { StremioPage() } } })
        if (app.email != null) Group(null, "En la TV o la Mac escoge Entrar con tu teléfono y apunta la cámara al código.", false, { Line("Escanear QR para entrar en otro aparato", icon = Icons.Rounded.QrCodeScanner) { s.close(); sheets.show(620.dp, 800.dp) { ScanPage() } } })
        if (app.isAdmin) Group(null, "Solo tú lo ves.", false, { Line("Hub", icon = Icons.Rounded.AdminPanelSettings, arrow = true) { s.push { HubPage() } } })
        Group("Reproductor", "Se pone solo en todo lo que veas. Si no viene en ese idioma, se usa el original con subtítulos en español.", false, { Box { Line("Audio", app.speech.label, arrow = true) { audio = true }; if (audio) Drop({ audio = false }, Alignment.BottomEnd) { for (x in Speech.entries) DropLine(x.label, on = x == app.speech) { app.prefer(x); audio = false } } } })
        Group("Addon", null, false, { Line("Nombre", app.manifest?.name ?: "Sin conexión") }, { Line("Reproduce", if (app.manifest?.hasStreams == true) "Sí" else "No, solo catálogos") })
        Group(null, when (app.source) { AppModel.Source.Own -> (if (app.email != null) "Tu link se guarda en tu cuenta y llega solo a tus otros aparatos." else "Tu link se guarda cifrado en este aparato.") + " No se lo compartas a nadie: trae tu acceso para reproducir."; AppModel.Source.Shared -> "Tu cuenta ya trae un link compartido para reproducir. Si tienes el tuyo, pégalo aquí."; AppModel.Source.Standard -> "Luneta ya trae los catálogos. Para reproducir, pega tu link personal. Se guarda cifrado en este aparato." }, false, { LinkForm("Usar este link") { s.close() } })
        if (app.source == AppModel.Source.Own) Group(null, null, false, { Line("Quitar mi link", color = Red) { ask = "link" } })
        Group(null, null, false, { Line("Versión", BuildConfig.VERSION_NAME) })
    }
    when (ask) {
        "salir" -> Ask("Hay cambios sin subir", "No hay conexión con tu cuenta. Si sales ahora, se pierde lo último que guardaste en este aparato.", "Salir de todos modos", true, close = { ask = null }) { scope.launch { app.signOut(true); s.close() } }
        "link" -> Ask("¿Quitar tu link?", "Se quedan los catálogos que trae Luneta, Mi lista y lo que llevas visto. Para reproducir tendrás que pegarlo otra vez.", "Quitar", true, close = { ask = null }) { app.disconnect(); s.close() }
    }
}

@Composable
private fun PreferencesPage() {
    val app = LocalApp.current; val s = LocalSheet.current; val sheets = LocalSheets.current; val scope = rememberCoroutineScope(); var busy by remember { mutableStateOf(false) }
    SheetPage("Preferencias de cuenta") {
        Group(null, app.syncProblem, true, { Line("Mi historial", arrow = true) { s.push { HistoryPage(true) } } }, { Line("Mis aparatos", arrow = true) { s.push { DevicesPage() } } }, { Line("Sincronizar ahora", if (busy) null else app.lastSync?.let(::ago), busy = busy, enabled = !busy) { busy = true; scope.launch { app.sync(); busy = false } } })
        Group("Cuenta", null, false, { Line("Correo", app.email) }, { Line("Contraseña", arrow = true) { sheets.show(480.dp, 380.dp) { PasswordPage() } } }, { Line("Qué guardamos de ti", arrow = true) { sheets.show(560.dp, 660.dp) { PrivacyPage() } } })
    }
}

/** Vincular Stremio: se acepta en su página con un código y Luneta trae lo que ya viste. */
@Composable
private fun StremioPage() {
    val app = LocalApp.current; val context = LocalContext.current; val scope = rememberCoroutineScope(); var code by remember { mutableStateOf<Stremio.Code?>(null) }; var starting by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }; var result by remember { mutableStateOf<Pair<Int, Int>?>(null) }; var ask by remember { mutableStateOf(false) }; val l = app.stremio
    fun open(u: String) { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u))) }.onFailure { error = "No se pudo abrir el navegador." } }
    fun bring() { error = null; scope.launch { try { result = app.importStremio() } catch (e: Trouble) { error = e.message } } }
    // Pregunta cada 2 segundos si ya lo aceptaste. Sigue al volver de la página.
    LaunchedEffect(code) { val c = code ?: return@LaunchedEffect; val end = System.currentTimeMillis() + 900_000
        while (System.currentTimeMillis() < end) { try { if (app.claimStremio(c)) { code = null; bring(); return@LaunchedEffect } } catch (e: Trouble) {}; delay(2000) }; code = null; error = "Ese código ya venció. Pide otro." }
    SheetPage("Stremio") {
        if (l == null) Group(null, "Entras en la página de Stremio, así que Luneta no ve tu contraseña. Solo se lee lo que has visto; no cambia nada en Stremio.", false, { Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 24.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
            Glyph(Icons.Rounded.Link, 54.dp, Coral); Words("Trae lo que ya viste", 22.sp, FontWeight.Bold); Words("Tus series y películas de Stremio pasan ${app.profile?.let { "al perfil ${it.name}" } ?: "a este aparato"}: las que llevas a medias salen en Seguir viendo y lo que ya viste mejora Para ti.", 15.sp, color = Soft, align = TextAlign.Center); val c = code
            if (c != null) { Words(c.code, 36.sp, FontWeight.Bold); BigButton("Abrir Stremio") { open(c.link) }; Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Spinner(size = 18.dp, color = Soft); Words("Entra a tu cuenta, acepta el código y regresa aquí.", 14.sp, color = Soft) } }
            else BigButton("Vincular con Stremio", busy = starting) { starting = true; error = null; scope.launch { try { val n = Stremio.start(); code = n; open(n.link) } catch (e: Trouble) { error = e.message }; starting = false } }
        } }) else {
            Group(null, result?.let { (t, g) -> if (t == 0) "No hay nada visto en esa cuenta de Stremio." else "Listo: $t ${if (t == 1) "título" else "títulos"}, $g en Seguir viendo." } ?: "Lo nuevo se trae solo cuando abres Luneta en este aparato.", false, if (l.email.isEmpty()) null else ({ Line("Cuenta", l.email) }), app.profile?.let { p -> { Line("Pasa a", p.name) } }, l.last?.let { t -> { Line("Última vez", ago(t)) } }, { Line(if (app.stremioBusy) "Trayendo lo que has visto…" else "Traer ahora", color = Coral, enabled = !app.stremioBusy, busy = app.stremioBusy) { bring() } })
            Group(null, null, false, { Line("Desvincular", color = Red) { ask = true } })
        }
        error?.let { Group(null, it, true) }
    }
    if (ask) Ask("¿Desvincular Stremio?", "Lo que ya pasó a Luneta se queda. Solo deja de traer lo nuevo.", "Desvincular", true, close = { ask = false }) { app.unlinkStremio(); result = null; code = null; error = null }
}
