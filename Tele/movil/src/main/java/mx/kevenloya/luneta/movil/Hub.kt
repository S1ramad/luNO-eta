package mx.kevenloya.luneta.movil

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.zxing.BinaryBitmap
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.Executors
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.core.*
import mx.kevenloya.luneta.tele.ui.*

private fun icon(kind: String) = if ("TV" in kind || kind == "Tele" || kind == "Roku" || "Samsung" in kind) Icons.Rounded.Tv else if ("iPad" in kind || "Tablet" in kind) Icons.Rounded.Tablet else if ("Mac" in kind || "Windows" in kind) Icons.Rounded.Laptop else Icons.Rounded.Smartphone

// Aparatos

@Composable
private fun DeviceLine(d: Device, account: String? = null, end: @Composable () -> Unit) { val app = LocalApp.current; val mine = d.id == app.thisDevice
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        Glyph(icon(d.kind), 28.dp)
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Words(if (mine) "${d.kind} (este)" else d.kind, 17.sp, lines = 1, modifier = Modifier.weight(1f, false)); d.profile?.let { Tag(it, Color.White) }; if (d.blocked) Tag("Bloqueado", Red) }
            if (account != null) Words(account, 13.sp, color = Soft, lines = 1); Words("${d.system}, Luneta ${d.app}", 13.sp, color = Soft, lines = 1); Words(if (mine) "En uso" else ago(d.seen), 13.sp, color = Soft, lines = 1)
        }
        if (!mine) end()
    }
}
@Composable private fun Tag(t: String, c: Color) = Box(Modifier.clip(CircleShape).background(c.copy(alpha = 0.18f)).padding(horizontal = 8.dp, vertical = 2.dp)) { Words(t, 12.sp, FontWeight.SemiBold, c, lines = 1) }
@Composable private fun Small(t: String, color: Color = Color.White, on: Boolean, go: () -> Unit) = Box(Modifier.height(34.dp).tap(t, on, onClick = go).clip(CircleShape).background(color.copy(alpha = 0.16f)).padding(horizontal = 12.dp), Alignment.Center) { Words(t, 14.sp, FontWeight.Medium, color, lines = 1) }

/** Los dos botones de un aparato: cerrar su sesión y, en el Hub, bloquearlo. */
@Composable
private fun DeviceButtons(d: Device, user: String? = null, block: Boolean = false, failed: (String?) -> Unit, done: suspend () -> Unit) {
    val app = LocalApp.current; val scope = rememberCoroutineScope(); var busy by remember { mutableStateOf(false) }; var ask by remember { mutableStateOf(false) }
    fun run(f: suspend () -> Unit) { busy = true; failed(null); scope.launch { try { f(); done() } catch (e: Trouble) { failed(e.message) }; busy = false } }
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) { if (!d.blocked) Small("Cerrar sesión", on = !busy) { run { app.close(d, user) } }; if (block) Small(if (d.blocked) "Desbloquear" else "Bloquear", if (d.blocked) Color.White else Red, !busy) { if (d.blocked) run { app.hub.hubBlock(d.id, false) } else ask = true } }
    if (ask) Ask("¿Bloquear este ${d.kind}?", "Se cierra su sesión y no puede volver a entrar a Luneta hasta que lo desbloquees.", "Bloquear", true, close = { ask = false }) { run { app.hub.hubBlock(d.id, true) } }
}

@Composable
fun DevicesPage() {
    val app = LocalApp.current; var l by remember { mutableStateOf<List<Device>?>(null) }; var error by remember { mutableStateOf<String?>(null) }; suspend fun load() { try { l = app.devices(); error = null } catch (e: Trouble) { error = e.message } }; LaunchedEffect(Unit) { load() }
    SheetPage("Mis aparatos") { error?.let { Group(null, it, true) }; val d = l; if (d == null) { if (error == null) Loading() } else Group(null, null, false, *d.map { x -> @Composable { DeviceLine(x) { DeviceButtons(x, failed = { error = it }) { load() } } } }.toTypedArray()) }
}

// Historial

private val day = DateTimeFormatter.ofPattern("EEEE, d 'de' MMMM 'de' yyyy", Locale("es", "MX")); private val hour = DateTimeFormatter.ofPattern("h:mm a", Locale("es", "MX"))
/** sheet: dentro de Ajustes; si no, como sección de la barra de lado. */
@Composable
fun HistoryPage(sheet: Boolean) {
    val app = LocalApp.current; val scope = rememberCoroutineScope(); var l by remember { mutableStateOf<List<Watch>?>(null) }; var more by remember { mutableStateOf(true) }; var error by remember { mutableStateOf<String?>(null) }; var ask by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { try { l = app.history().also { more = it.size == 100 } } catch (e: Trouble) { error = e.message } }
    fun run(f: suspend () -> Unit) { scope.launch { try { f(); error = null } catch (e: Trouble) { error = e.message } } }
    val body: @Composable () -> Unit = {
        val zone = ZoneId.systemDefault(); val days = (l ?: emptyList()).groupBy { it.started.atZone(zone).toLocalDate() }.toList()
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = if (sheet) 16.dp else 40.dp, end = if (sheet) 16.dp else 40.dp, top = if (sheet) 0.dp else mainTop, bottom = 40.dp)) {
            if (!sheet) item("titulo") { Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { BigTitle("Mi historial"); if (!l.isNullOrEmpty()) TextTap("Borrar todo", color = Red) { ask = true } } }
            error?.let { e -> item("falla") { Words(e, 14.sp, color = Coral, modifier = Modifier.padding(16.dp)) } }
            if (l == null && error == null) item("espera") { Loading() }; if (l?.isEmpty() == true) item("nada") { Empty(Icons.Rounded.Schedule, "Nada por aquí", "Lo que veas a partir de ahora aparece con su fecha y hora.") }
            for ((d, items) in days) { item("$d") { Words(d.format(day).replaceFirstChar { it.uppercase() }, 15.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 16.dp, top = 22.dp, bottom = 8.dp)) }
                items(items, { it.id }) { w -> var menu by remember { mutableStateOf(false) }; if (w.id == l?.lastOrNull()?.id && more) LaunchedEffect(w.id) { more = false; try { val n = app.history(w.started); l = l.orEmpty() + n; more = n.size == 100 } catch (e: Trouble) {} }
                    Box(Modifier.animateItem().padding(bottom = 1.dp)) {
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(if (items.size == 1) 24.dp else 12.dp)).background(RowInk).tap("${w.title.name}, borrar", onLong = { menu = true }) { menu = true }.padding(12.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
                            PosterView(w.title, Modifier.width(44.dp), 7.dp)
                            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) { Words(w.title.name, 17.sp, lines = 1); w.episode?.let { Words("${it.code}, ${it.name}", 13.sp, color = Soft, lines = 1) }; Words("${w.started.atZone(zone).format(hour)}, ${maxOf(1, w.seconds / 60)} min${if (w.device.isEmpty()) "" else " en ${w.device}"}", 13.sp, color = Soft, lines = 1) }
                        }
                        if (menu) Drop({ menu = false }) { DropLine("Borrar", Icons.Rounded.DeleteOutline, Red) { menu = false; run { app.deleteHistory(w.id); l = l?.filter { it.id != w.id } } } }
                    }
                } }
        }
    }
    if (sheet) SheetPage("Mi historial", extra = { if (!l.isNullOrEmpty()) SheetButton("Borrar todo", color = Red) { ask = true } }, scroll = false) { body() } else body()
    if (ask) Ask("¿Borrar todo el historial de este perfil?", "Seguir viendo y Mi lista no cambian.", "Borrar", true, close = { ask = false }) { run { app.deleteHistory(); l = emptyList() } }
}

// Hub: solo lo ve quien administra Luneta; el servidor lo vuelve a revisar en cada consulta

@Composable
fun HubPage() {
    val app = LocalApp.current; val s = LocalSheet.current; val sheets = LocalSheets.current; val list = remember { mutableStateOf<List<Access>?>(null) }; var usage by remember { mutableStateOf<Usage?>(null) }; var days by remember { mutableIntStateOf(1) }; var error by remember { mutableStateOf<String?>(null) }
    suspend fun load() { try { list.value = app.hub.hubAccounts(); usage = app.hub.hubUsage(listOf(7, 30, 90)[days], ZoneId.systemDefault().id); error = null } catch (e: Trouble) { error = e.message } }
    LaunchedEffect(days) { load() }
    SheetPage("Hub") {
        error?.let { Group(null, it, true) }; val l = list.value; if (l == null) { if (error == null) Loading(); return@SheetPage }
        @Composable fun RowScope.stat(n: Int, what: String, go: @Composable () -> Unit) = Column(Modifier.weight(1f).tap("$n $what") { s.push(go) }.padding(vertical = 14.dp), Arrangement.spacedBy(2.dp), Alignment.CenterHorizontally) { Words("$n", 26.sp, FontWeight.Bold); Row(verticalAlignment = Alignment.CenterVertically) { Words(what, 13.sp, color = Soft); Glyph(Icons.Rounded.ChevronRight, 14.dp, Soft) } }
        Group(null, null, false, { Row { stat(l.count { it.invited }, "Invitados") { AccountsPage("Invitados", { list.value.orEmpty().filter { it.invited } }, "Todavía no invitas a nadie", ::load) }; stat(l.count { it.user != null }, "Cuentas") { AccountsPage("Cuentas", { list.value.orEmpty().filter { it.user != null } }, "Todavía no hay cuentas", ::load) }; stat(l.sumOf { it.devices.size }, "Aparatos") { AllDevicesPage({ list.value.orEmpty() }, ::load) } } })
        Group("Accesos", "Los invitados reciben tu link para reproducir cuando entran con ese correo.", false, *(l.map { a -> @Composable { AccessLine(a) { s.push { AccessPage(a, ::load) } } } } + @Composable { Line("Invitar a alguien", icon = Icons.Rounded.Add) { sheets.show(480.dp, 360.dp) { InvitePage(::load) } } }).toTypedArray())
        val u = usage ?: return@SheetPage
        Words("Uso general", 15.sp, FontWeight.SemiBold, Soft, Modifier.padding(start = 32.dp, top = 22.dp, bottom = 8.dp)); Segments(listOf("7 días", "30 días", "90 días"), days, Modifier.padding(horizontal = 16.dp)) { days = it }
        Group(null, "No te cuenta a ti ni dice quién vio qué. Un título aparece cuando lo vieron dos cuentas o más; las horas, cuando hay tres o más.", false, *listOfNotNull<@Composable () -> Unit>({ Line("Cuentas que vieron algo", "${u.accounts}") }, u.hours?.let { h -> { Line("Horas vistas entre todos", "$h") } },
            u.byHour?.let { h -> { Column(Modifier.padding(16.dp), Arrangement.spacedBy(10.dp)) { Words("A qué hora se usa más", 15.sp, color = Soft); val top = maxOf(1, h.maxOrNull() ?: 1); Row(Modifier.fillMaxWidth().height(120.dp), Arrangement.spacedBy(3.dp), Alignment.Bottom) { h.forEach { Box(Modifier.weight(1f).fillMaxHeight(maxOf(0.01f, it.toFloat() / top)).clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)).background(Coral)) } }; Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { for (x in listOf(0, 6, 12, 18, 23)) Words("$x h", 12.sp, color = Soft) } } } }).toTypedArray(),
            *u.top.map { (t, n) -> @Composable { Row(Modifier.fillMaxWidth().padding(12.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) { PosterView(t, Modifier.width(40.dp), 7.dp); Column(Modifier.weight(1f)) { Words(t.name, 17.sp, lines = 1); Words("$n cuentas", 13.sp, color = Soft) } } } }.toTypedArray())
    }
}
@Composable
private fun AccessLine(a: Access, go: () -> Unit) = Row(Modifier.fillMaxWidth().tap(a.note ?: a.email, onClick = go).padding(horizontal = 16.dp, vertical = 12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
    Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { Words(a.note ?: a.email, 17.sp, lines = 1, modifier = Modifier.weight(1f, false)); if (a.admin) Tag("Tú", Coral) else if (!a.invited) Tag("Sin link", Color(0xFFFF9F0A)) }
        if (a.note != null) Words(a.email, 13.sp, color = Soft, lines = 1); Words(if (a.user == null) "Todavía no entra" else "${ago(a.seen)}, ${if (a.devices.size == 1) "1 aparato" else "${a.devices.size} aparatos"}", 13.sp, color = Soft)
    }
    Glyph(Icons.Rounded.ChevronRight, 20.dp, Soft)
}
@Composable
private fun AccountsPage(name: String, list: () -> List<Access>, empty: String, changed: suspend () -> Unit) { val s = LocalSheet.current; SheetPage(name) { val l = list(); if (l.isEmpty()) Empty(Icons.Rounded.PeopleOutline, empty) else Group(null, null, false, *l.map { a -> @Composable { AccessLine(a) { s.push { AccessPage(a, changed) } } } }.toTypedArray()) } }
/** Todos los aparatos de todas las cuentas, con el perfil que usó cada uno la última vez. */
@Composable
private fun AllDevicesPage(list: () -> List<Access>, changed: suspend () -> Unit) { var error by remember { mutableStateOf<String?>(null) }; val l = list().flatMap { a -> a.devices.map { it to a } }.sortedByDescending { it.first.seen }
    SheetPage("Aparatos") { error?.let { Group(null, it, true) }; if (l.isEmpty()) Empty(Icons.Rounded.Smartphone, "Todavía no hay aparatos") else Group(null, "Cerrar sesión lo saca de su cuenta, pero puede volver a entrar. Un aparato bloqueado sale de su cuenta la próxima vez que se conecta y no puede volver a entrar, con ninguna cuenta, hasta que lo desbloquees.", false, *l.map { (d, a) -> @Composable { DeviceLine(d, a.note ?: a.email) { DeviceButtons(d, a.user, true, { error = it }, changed) } } }.toTypedArray()) } }

@Composable
private fun AccessPage(first: Access, changed: suspend () -> Unit) {
    val app = LocalApp.current; val s = LocalSheet.current; val scope = rememberCoroutineScope(); var a by remember { mutableStateOf(first) }; var error by remember { mutableStateOf<String?>(null) }; var ask by remember { mutableStateOf(false) }
    fun run(f: suspend () -> Unit) { error = null; scope.launch { try { f(); changed() } catch (e: Trouble) { error = e.message } } }
    SheetPage(a.note ?: "Acceso") {
        error?.let { Group(null, it, true) }
        Group(null, null, false, { Line("Correo", a.email) }, a.note?.let { n -> { Line("Nota", n) } }, { Line("Última vez", if (a.user == null) "Todavía no entra" else ago(a.seen)) })
        Group(null, "Si lo apagas, su app deja de reproducir la próxima vez que se conecte. Para estar seguro, cierra también sus aparatos.", false, { val on = a.invited
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).tap("Recibe tu link", chosen = on) { run { if (on) app.hub.hubUninvite(a.email) else app.hub.hubInvite(a.email, ""); a = a.copy(invited = !on) } }.padding(horizontal = 16.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) { Words("Recibe tu link", 17.sp); Box(Modifier.size(58.dp, 30.dp).clip(CircleShape).background(if (on) Coral else Color.White.copy(alpha = 0.2f)).padding(2.dp)) { Box(Modifier.align(if (on) Alignment.CenterEnd else Alignment.CenterStart).size(34.dp, 26.dp).clip(CircleShape).background(Color.White)) } } })
        if (a.devices.isNotEmpty()) Group("Aparatos", null, false, *a.devices.map { d -> @Composable { DeviceLine(d) { DeviceButtons(d, a.user, true, { error = it }) { app.hub.hubAccounts().firstOrNull { it.email == a.email }?.let { a = it }; changed() } } } }.toTypedArray())
        val u = a.user; if (u != null && !a.admin) Group(null, "Úsalo si la persona te lo pide.", false, { Line("Borrar esta cuenta", color = Red) { ask = true } })
        if (ask && u != null) Ask("¿Borrar la cuenta de ${a.email}?", "Se borran sus perfiles, listas e historial. No se puede deshacer.", "Borrar", true, close = { ask = false }) { run { app.hub.hubDelete(u); app.hub.hubUninvite(a.email); s.pop() } }
    }
}
@Composable
private fun InvitePage(done: suspend () -> Unit) {
    val app = LocalApp.current; val s = LocalSheet.current; val scope = rememberCoroutineScope(); var mail by remember { mutableStateOf("") }; var note by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }
    SheetPage("Invitar", "Cancelar", "Invitar", '@' in mail, busy, { busy = true; scope.launch { try { app.hub.hubInvite(mail.trim(), note.trim()); s.close(); done() } catch (e: Trouble) { error = e.message }; busy = false } }) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp), Arrangement.spacedBy(12.dp)) { Entry(mail, "Correo", type = KeyboardType.Email) { mail = it }; Entry(note, "Nombre o nota (opcional)", caps = KeyboardCapitalization.Words) { note = it }; Words(error ?: "Pídele que cree su cuenta en Luneta con este mismo correo.", 13.sp, color = if (error != null) Coral else Soft, modifier = Modifier.padding(horizontal = 14.dp)) }
    }
}

// El QR de otros aparatos

private fun article(kind: String) = "tu ${if (kind == "Tele") "TV" else kind}"

/** Cuando el QR se leyó con la cámara normal, la app pregunta antes. */
@Composable
fun AskInvite() {
    val app = LocalApp.current; val scope = rememberCoroutineScope(); val i = app.invite; var kind by remember { mutableStateOf<String?>(null) }; var result by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(i?.code, app.email) { kind = null; if (i == null || app.email == null) return@LaunchedEffect; try { kind = app.peek(i) } catch (e: Trouble) { app.invite = null; result = e.message } }
    val k = kind; if (i != null && k != null) Ask("¿Quieres iniciar sesión?", "Vas a entrar con ${app.email} en ${article(k)}. Acéptalo solo si el código está en un aparato tuyo.", "Iniciar sesión", close = { app.invite = null }) { scope.launch { result = try { "Listo, ya entraste en ${article(app.approve(i).first)}." } catch (e: Trouble) { e.message } } }
    result?.let { Ask(it, null, null, close = { result = null }) }
}

/** La cámara de la app: al leer el código, el otro aparato entra solo. */
@Composable
fun ScanPage() {
    val app = LocalApp.current; val s = LocalSheet.current; val context = LocalContext.current; val scope = rememberCoroutineScope(); var can by remember { mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) }; var denied by remember { mutableStateOf(false) }; var working by remember { mutableStateOf(false) }; var hint by remember { mutableStateOf<String?>(null) }; var done by remember { mutableStateOf<Pair<String, Boolean>?>(null) }; var failed by remember { mutableStateOf<String?>(null) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { can = it; denied = !it }; LaunchedEffect(Unit) { if (!can) ask.launch(Manifest.permission.CAMERA) }
    fun found(t: String) { if (working || done != null || failed != null) return; val i = Invite.of(t); if (i == null) { hint = "Ese código no es de Luneta."; return }; working = true; scope.launch { try { done = app.approve(i) } catch (e: Trouble) { failed = e.message }; working = false } }
    @Composable fun message(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, text: String, button: String, go: () -> Unit) = Column(Modifier.widthIn(max = 420.dp).padding(28.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) { Glyph(icon, 68.dp, Coral); Words(title, 26.sp, FontWeight.Bold, align = TextAlign.Center); Words(text, 16.sp, color = Soft, align = TextAlign.Center); BigButton(button, Modifier.padding(top = 14.dp), onClick = go) }
    Box(Modifier.fillMaxSize().background(Color.Black), Alignment.Center) { val d = done; val f = failed
        if (d != null) message(Icons.Rounded.CheckCircle, "Ya entraste en ${article(d.first)}", if (d.second) "También le pasamos tu link para reproducir. Si no fuiste tú, cierra esa sesión en Ajustes, Mis aparatos." else "Si no fuiste tú, cierra esa sesión en Ajustes, Mis aparatos.", "Listo") { s.close() }
        else if (f != null) message(Icons.Rounded.Warning, "No se pudo", f, "Escanear otra vez") { hint = null; failed = null }
        else if (denied) message(Icons.Rounded.PhotoCamera, "Luneta no puede usar la cámara", "Actívala en los ajustes del teléfono, en Luneta, Permisos, Cámara.", "Abrir Ajustes") { runCatching { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))) } }
        else if (can) {
            Eye(Modifier.fillMaxSize(), ::found); Box(Modifier.size(250.dp).border(4.dp, Color.White, RoundedCornerShape(34.dp)), Alignment.Center) { if (working) Spinner(size = 56.dp) }
            Box(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(24.dp).dark(RoundedCornerShape(22.dp)).padding(horizontal = 22.dp, vertical = 14.dp)) { Words(hint ?: "Apunta al código de tu TV. Escanea solo códigos de aparatos tuyos.", 16.sp, FontWeight.SemiBold, align = TextAlign.Center) }
        }
        RoundGlass(Icons.Rounded.Close, "Cerrar", Modifier.align(Alignment.TopStart).padding(16.dp)) { s.close() }
    }
}
@Composable
private fun Eye(modifier: Modifier, found: (String) -> Unit) {
    val owner = LocalLifecycleOwner.current; val now by rememberUpdatedState(found); val hands = remember { Executors.newSingleThreadExecutor() }; var camera by remember { mutableStateOf<ProcessCameraProvider?>(null) }
    DisposableEffect(Unit) { onDispose { camera?.unbindAll(); hands.shutdown() } }
    AndroidView({ c -> PreviewView(c).also { v -> v.implementationMode = PreviewView.ImplementationMode.COMPATIBLE; val main = ContextCompat.getMainExecutor(c); val f = ProcessCameraProvider.getInstance(c)
        f.addListener({ runCatching {
            val p = f.get(); camera = p; val see = Preview.Builder().build().also { it.surfaceProvider = v.surfaceProvider }
            val read = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build().also { a -> a.setAnalyzer(hands) { i -> val t = i.use(::decode); if (t != null) main.execute { now(t) } } }
            p.unbindAll(); p.bindToLifecycle(owner, if (p.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA, see, read)
        } }, main) } }, modifier)
}
/** Lee un QR en la parte de luz de la imagen; no hace falta girarla. */
private fun decode(i: ImageProxy): String? = runCatching {
    val p = i.planes[0]; val w = p.rowStride; val h = i.height; val b = ByteArray(w * h); p.buffer.rewind(); p.buffer.get(b, 0, minOf(b.size, p.buffer.remaining()))
    QRCodeReader().decode(BinaryBitmap(HybridBinarizer(PlanarYUVLuminanceSource(b, w, h, 0, 0, i.width, h, false)))).text
}.getOrNull()
