package mx.kevenloya.luneta.tele.ui

import androidx.compose.foundation.Canvas
import kotlinx.coroutines.launch
import androidx.compose.ui.unit.Dp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material.icons.Icons
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.border
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import kotlinx.coroutines.delay
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.*

@Composable
fun QR(text: String, modifier: Modifier) {
    val m = remember(text) { QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 0, EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M)) }
    Canvas(modifier) { val s = size.width / m.width; for (y in 0 until m.height) for (x in 0 until m.width) if (m[x, y]) drawRect(Ink, Offset(x * s, y * s), Size(s + 0.6f, s + 0.6f)) }
}

@Composable
fun SignIn(fixed: String? = null) {
    var typing by remember { mutableStateOf(false) }; if (typing) { ByHand { typing = false }; return }
    val app = LocalApp.current; var ticket by remember { mutableStateOf<Ticket?>(null) }; var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }
    // Cambia el código antes de que venza y pregunta cada 2 segundos
    LaunchedEffect(round) {
        if (fixed != null) return@LaunchedEffect
        problem = null
        while (true) {
            val t = Ticket()
            try {
                app.start(t); ticket = t
                while (System.currentTimeMillis() - t.made < 270_000) { delay(2000); try { if (app.claim(t)) return@LaunchedEffect } catch (e: Trouble) { if (e.what != Trouble.What.Offline) throw e } }
            } catch (e: Trouble) { if (e.what != Trouble.What.QrExpired) { problem = e.message; ticket = null; return@LaunchedEffect } else delay(1500) }
        }
    }
    CompositionLocalProvider(LocalPage provides remember { Page(Route.Section(Tab.Home)) }) {
        Row(Modifier.fillMaxSize().background(Brush.radialGradient(listOf(Color(0xFF2A1F5C), Ink), Offset(300f, 200f), 1500f)).padding(horizontal = 90.dp), Arrangement.spacedBy(70.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
            Column(Modifier.width(430.dp), Arrangement.spacedBy(16.dp)) {
                Image(painterResource(R.drawable.luna), null, Modifier.size(84.dp).clip(RoundedCornerShape(20.dp))); Words("Entra con tu teléfono", 36.sp, FontWeight.Bold, height = 1.1f)
                listOf("Abre Luneta en tu iPhone.", "Toca el ícono del QR, arriba en Inicio.", "Apunta a este código. La TV entra sola.").forEachIndexed { i, t -> Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(28.dp).clip(CircleShape).background(Dim), Alignment.Center) { Words("${i + 1}", 14.sp, FontWeight.Bold) }; Words(t, 16.sp, color = Color.White.copy(alpha = 0.9f)) } }
                (problem ?: app.notice)?.let { Words(it, 14.sp, color = Coral) }
                Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(12.dp)) { if (problem != null) Pill("otra", "Intentar de nuevo", first = true) { round++ }; Pill("mano", "Entrar con correo", icon = Icons.Rounded.Email, first = problem == null) { typing = true }; Pill("sin", "Usar sin cuenta") { app.useWithoutAccount() } }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.size(290.dp).clip(RoundedCornerShape(30.dp)).background(Color.White), Alignment.Center) { val u = fixed ?: ticket?.url; if (u != null) QR(u, Modifier.size(246.dp)) else if (problem == null) Box(Modifier.size(70.dp).clip(CircleShape).background(Ink), Alignment.Center) { Spinner() } }
                Words(if (problem == null) "Esperando a tu teléfono…" else "Sin conexión", 14.sp, color = Soft)
            }
        }
    }
}

/** Entrar escribiendo el correo y la contraseña con el control. */
@Composable
private fun ByHand(close: () -> Unit) {
    val app = LocalApp.current; val scope = rememberCoroutineScope(); var mail by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }; var show by remember { mutableStateOf(false) }; var busy by remember { mutableStateOf(false) }; var problem by remember { mutableStateOf<String?>(null) }; val enter = remember { FocusRequester() }
    fun go() { if (busy) return; if ('@' !in mail || pass.isEmpty()) { problem = "Escribe tu correo y tu contraseña."; return }; busy = true; problem = null; scope.launch { try { app.signIn(mail, pass) } catch (e: Trouble) { problem = e.message }; busy = false } }
    CompositionLocalProvider(LocalPage provides remember { Page(Route.Section(Tab.Home)) }) {
        Box(Modifier.fillMaxSize().background(Brush.radialGradient(listOf(Color(0xFF2A1F5C), Ink), Offset(300f, 200f), 1500f)).onBack { if (!busy) close() }, Alignment.Center) {
            Column(Modifier.width(520.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
                Image(painterResource(R.drawable.luna), null, Modifier.size(72.dp).clip(RoundedCornerShape(18.dp))); Words("Entra con tu correo", 32.sp, FontWeight.Bold, modifier = Modifier.padding(bottom = 8.dp))
                Field(mail, "Tu correo", Icons.Rounded.Email, true, KeyboardType.Email, "correo") { mail = it }
                Field(pass, "Tu contraseña", Icons.Rounded.Lock, false, if (show) KeyboardType.Text else KeyboardType.Password, "clave", down = enter) { pass = it }
                Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Pill("entrar", "Entrar", strong = true, requester = enter) { go() }; Pill("ver", if (show) "Ocultar contraseña" else "Ver contraseña") { show = !show }; Pill("qr", "Usar el QR") { if (!busy) close() }; if (busy) Spinner(size = 26.dp) }
                problem?.let { Words(it, 14.sp, color = Coral, align = TextAlign.Center) }; Words("¿Todavía no tienes cuenta o se te olvidó la contraseña? Eso se arregla en Luneta de tu teléfono.", 13.sp, color = Soft, align = TextAlign.Center)
            }
        }
    }
}

@Composable
fun Profiles() {
    val app = LocalApp.current; var problem by remember { mutableStateOf<String?>(null) }; var round by remember { mutableIntStateOf(0) }; var ready by remember { mutableStateOf(false) }
    var edit by remember { mutableStateOf(false) }; var form by remember { mutableStateOf<Profile?>(null) }; val l = app.profiles
    LaunchedEffect(round) { problem = null; try { app.loadProfiles(); ready = true } catch (e: Trouble) { problem = e.message } }
    fun fresh() { form = Profile(uuid(), "", l.size % TINTS.size) }
    form?.let { f -> key(f.id) { ProfileForm(f, l.none { it.id == f.id }) { form = null } }; return }
    // Al entrar o salir de editar, el foco vuelve al primer perfil
    key(edit) { CompositionLocalProvider(LocalPage provides remember { Page(Route.Section(Tab.Home)) }) {
        Column(Modifier.fillMaxSize().background(Ink).then(if (edit) Modifier.onBack { edit = false } else Modifier), Arrangement.spacedBy(44.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
            Words(if (edit) "¿Cuál quieres editar?" else "¿Quién está viendo?", 36.sp, FontWeight.Bold)
            if (l.isEmpty()) { if (problem != null) { Words(problem!!, 16.sp, color = Soft, align = TextAlign.Center); Pill("otra", "Intentar de nuevo", first = true) { round++ } } else if (ready) { Words("Todavía no hay perfiles en tu cuenta.", 16.sp, color = Soft); Pill("crear", "Crear perfil", icon = Icons.Rounded.Add, strong = true, first = true) { fresh() } } else Spinner() }
            else { val size = if (l.size > 5) 104.dp else 124.dp
                Row(horizontalArrangement = Arrangement.spacedBy(30.dp)) { l.forEachIndexed { i, p ->
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) { var on by remember { mutableStateOf(false) }
                        Tap(p.id, { if (edit) form = p else app.choose(p) }, Modifier.size(size), CircleShape, 1.12f, first = if (l.any { it.id == app.last }) p.id == app.last else i == 0, label = if (edit) "Editar a ${p.name}" else p.name, onFocus = { on = it }) { Avatar(p, size); if (edit) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.5f)), Alignment.Center) { Glyph(Icons.Rounded.Edit, 34.dp) } }; Words(p.name, 17.sp, FontWeight.SemiBold, if (on) Color.White else Soft) }
                } }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { Pill("editar", if (edit) "Listo" else "Editar", icon = if (edit) Icons.Rounded.Check else Icons.Rounded.Edit) { edit = !edit }; if (edit && l.size < Profile.LIMIT) Pill("agregar", "Agregar perfil", icon = Icons.Rounded.Add) { fresh() } }
            }
        }
    } }
}

private val HAIR = listOf("Calvo", "Rapado", "Corto", "Copete", "Rizado", "Afro", "Lacio largo", "Ondulado", "Fleco", "Coleta", "Chongo", "Rizado largo"); private val TONES = listOf("Negro", "Castaño oscuro", "Castaño", "Rubio", "Pelirrojo", "Canoso", "Morado", "Rosa"); private val EYES = listOf("Café", "Miel", "Verde", "Azul", "Gris", "Negro"); private val MOUTHS = listOf("Neutro", "Sonrisa", "Con dientes")
private val WEAR = listOf("lentes" to "Lentes", "sol" to "Lentes de sol", "aretes" to "Aretes", "sombrero" to "Sombrero", "gorra" to "Gorra"); private val RIVAL = mapOf("lentes" to "sol", "sol" to "lentes", "sombrero" to "gorra", "gorra" to "sombrero")
private val ROOMS = listOf("sala" to "Sala", "recamara" to "Recámara", "comedor" to "Comedor", "cocina" to "Cocina", "oficina" to "Oficina", "juegos" to "Juegos", "ninos" to "Niños", "jardin" to "Jardín", "cochera" to "Cochera", "gimnasio" to "Gimnasio")

/** Editar un perfil con el control: a la izquierda cómo va quedando, a la derecha todo lo que se puede cambiar. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ProfileForm(p: Profile, isNew: Boolean, close: () -> Unit) {
    val app = LocalApp.current; val scope = rememberCoroutineScope(); var name by remember { mutableStateOf(p.name) }; var color by remember { mutableIntStateOf(p.color) }; var a by remember { mutableStateOf(p.avatar) }; var photo by remember { mutableStateOf(p.photo) }
    var face by remember { mutableStateOf(p.avatar?.takeIf { it.room == null } ?: Face()) }; var room by remember { mutableStateOf(p.avatar?.room ?: "sala") }; var ask by remember { mutableStateOf<String?>(null) }; var busy by remember { mutableStateOf(false) }; var problem by remember { mutableStateOf<String?>(null) }
    val n = name.trim().take(24); val kind = if (photo != null) "Foto" else if (a == null) "Inicial" else if (a!!.room != null) "Cuarto" else "Avatar"; val changed = n != p.name || color != p.color || a != p.avatar || photo != p.photo
    fun put(f: Face) { face = f; a = f }
    fun work(f: suspend () -> Unit) { if (busy) return; ask = null; busy = true; problem = null; scope.launch { try { f(); close() } catch (e: Trouble) { problem = e.message; busy = false } } }
    fun save() { if (n.isEmpty()) { ask = null; problem = "Escribe un nombre para guardar." } else work { app.saveProfile(p.copy(name = n, color = color, avatar = a, photo = photo), isNew) } }
    fun leave() { if (!busy) { if (changed && n.isNotEmpty()) ask = "salir" else close() } }
    @Composable fun face(f: Face) = Avatar(Profile("", "", color, avatar = f), 54.dp)
    CompositionLocalProvider(LocalPage provides remember { Page(Route.Section(Tab.Home)) }) {
        Row(Modifier.fillMaxSize().background(Ink).onBack { leave() }) {
            Column(Modifier.width(320.dp).fillMaxHeight().padding(horizontal = 24.dp), Arrangement.spacedBy(16.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
                Avatar(Profile("", n.ifEmpty { "?" }, color, avatar = a, photo = photo), 170.dp); Words(n.ifEmpty { "Sin nombre" }, 24.sp, FontWeight.Bold, lines = 1); problem?.let { Words(it, 14.sp, color = Coral, align = TextAlign.Center) }; if (busy) Spinner(size = 28.dp)
            }
            CompositionLocalProvider(LocalBringIntoViewSpec provides Half) { Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(top = 40.dp, bottom = 60.dp), Arrangement.spacedBy(20.dp)) {
                Words(if (isNew) "Perfil nuevo" else "Editar perfil", 28.sp, FontWeight.Bold, modifier = Modifier.padding(start = 16.dp))
                Box(Modifier.padding(start = 16.dp).width(420.dp)) { Field(name, "Nombre", Icons.Rounded.Edit, isNew, KeyboardType.Text, words = true) { name = it.take(24) } }
                Row(Modifier.padding(start = 16.dp), Arrangement.spacedBy(12.dp)) {
                    Pill("guardar", if (isNew) "Crear" else "Guardar", icon = Icons.Rounded.Check, strong = true, first = !isNew) { save() }
                    if (kind == "Avatar") Pill("azar", "Al azar", icon = Icons.Rounded.Casino) { put(Face(Parts.skins.indices.random(), HAIR.indices.random(), TONES.indices.random(), EYES.indices.random(), MOUTHS.indices.random(), listOf(listOf("lentes", "sol"), listOf("sombrero", "gorra"), listOf("aretes")).filter { Math.random() < 0.25 }.map { it.random() })) }
                    if (!isNew) Pill("borrar", "Borrar perfil") { ask = "borrar" }
                }
                Column(verticalArrangement = Arrangement.spacedBy(9.dp)) { Words("Imagen", 14.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 16.dp)); Row(Modifier.padding(start = 16.dp), Arrangement.spacedBy(12.dp)) { for (k in listOf("Inicial", "Avatar", "Cuarto") + if (p.photo != null) listOf("Foto") else emptyList()) Pill("imagen$k", k, chosen = kind == k) { photo = if (k == "Foto") p.photo else null; if (k != "Foto") a = if (k == "Inicial") null else if (k == "Avatar") face else face.copy(room = room) } } }
                Choices("Color", TINTS.indices.map { "Color ${it + 1}" }, 44.dp, { color == it }, { color = it }) { Dot(TINTS[it]) }
                a?.takeIf { kind == "Avatar" }?.let { f ->
                    Choices("Cabello", HAIR, 66.dp, { f.hair == it }, { put(f.copy(hair = it)) }) { face(f.copy(hair = it, wear = emptyList())) }
                    Choices("Color de cabello", TONES, 44.dp, { f.tone == it }, { put(f.copy(tone = it)) }) { Dot(Color(Parts.tones[it])) }
                    Choices("Piel", Parts.skins.indices.map { "Piel ${it + 1}" }, 44.dp, { f.skin == it }, { put(f.copy(skin = it)) }) { Dot(Color(Parts.skins[it])) }
                    Choices("Ojos", EYES, 44.dp, { f.eyes == it }, { put(f.copy(eyes = it)) }) { Dot(Color(Parts.eyes[it])) }
                    Choices("Boca", MOUTHS, 66.dp, { f.mouth == it }, { put(f.copy(mouth = it)) }) { face(f.copy(mouth = it)) }
                    Choices("Accesorios", WEAR.map { it.second }, 66.dp, { WEAR[it].first in f.wear }, { val k = WEAR[it].first; put(f.copy(wear = if (k in f.wear) f.wear - k else f.wear.filter { x -> x != RIVAL[k] } + k)) }) { face(f.copy(wear = listOf(WEAR[it].first))) }
                }
                if (kind == "Cuarto") Choices("Cuarto", ROOMS.map { it.second }, 66.dp, { a?.room == ROOMS[it].first }, { room = ROOMS[it].first; a = face.copy(room = room); if (isNew && (n.isEmpty() || ROOMS.any { r -> r.second == n })) name = ROOMS[it].second }) { face(Face(room = ROOMS[it].first)) }
            } }
        }
        when (ask) {
            "borrar" -> Sheet("¿Borrar a ${p.name}?", { ask = null }, "Se borran su lista y lo que lleva visto en todos los aparatos.") { Pill("no", "Cancelar", Modifier.fillMaxWidth(), first = true) { ask = null }; Pill("si", "Borrar perfil", Modifier.fillMaxWidth()) { work { app.removeProfile(p) } } }
            "salir" -> Sheet("¿Guardar los cambios?", { ask = null }) { Pill("si", "Guardar", Modifier.fillMaxWidth(), Icons.Rounded.Check, first = true) { save() }; Pill("no", "Salir sin guardar", Modifier.fillMaxWidth()) { close() } }
        }
    }
}
@Composable private fun Dot(c: Color) = Box(Modifier.size(34.dp).clip(CircleShape).background(c))
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Choices(label: String, names: List<String>, size: Dp, on: (Int) -> Boolean, go: (Int) -> Unit, tile: @Composable (Int) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
    Words(label, 14.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 16.dp))
    LazyRow(Modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 12.dp, end = 56.dp, top = 6.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        items(names.size) { i -> Tap("$label$i", { go(i) }, Modifier.size(size), CircleShape, 1.12f, label = names[i]) { f -> Box(Modifier.fillMaxSize().then(if (on(i) && !f) Modifier.border(2.dp, Coral, CircleShape) else Modifier), Alignment.Center) { tile(i) } } }
    }
}
