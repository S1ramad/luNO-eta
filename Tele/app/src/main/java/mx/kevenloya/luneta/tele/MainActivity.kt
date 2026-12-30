package mx.kevenloya.luneta.tele

import android.app.Application
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.background
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import mx.kevenloya.luneta.tele.core.Net
import mx.kevenloya.luneta.tele.player.PlayerScreen
import mx.kevenloya.luneta.tele.ui.*
import okhttp3.Cache

class LunetaApp : Application(), SingletonImageLoader.Factory {
    val scope = MainScope()
    val model by lazy { AppModel(Store(this), scope) }
    override fun onCreate() { super.onCreate(); Net.client = Net.client.newBuilder().cache(Cache(cacheDir.resolve("red"), 60L * 1024 * 1024)).build() }
    override fun newImageLoader(context: PlatformContext) = ImageLoader.Builder(context).components { add(OkHttpNetworkFetcherFactory({ Net.client.newBuilder().cache(null).build() })) }
        .memoryCache { MemoryCache.Builder().maxSizePercent(context, 0.2).build() }.diskCache { DiskCache.Builder().directory(cacheDir.resolve("fotos")).maxSizeBytes(250L * 1024 * 1024).build() }.crossfade(180).build()
}

class MainActivity : ComponentActivity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val app = (application as LunetaApp).model; val door = if (b == null) Inicio.door(intent) else null; if (door != null) app.through(door.profile, door.title) else if (b == null) app.ask()
        setContent { CompositionLocalProvider(LocalApp provides app) { var intro by remember { mutableStateOf(b == null && door == null) }; Box { Root(app) { finish() }; if (intro) Intro { intro = false } } } }
    }
    override fun onStart() { super.onStart(); (application as LunetaApp).let { it.model.back(); it.model.newDay(); it.scope.launch { it.model.sync() } } }
    /** Picaron una tarjeta en el inicio de la TV con Luneta ya abierta. */
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); setIntent(i); Inicio.door(i)?.let { (application as LunetaApp).model.through(it.profile, it.title) } }
    override fun onStop() { super.onStop(); (application as LunetaApp).let { it.model.away(); it.scope.launch { Inicio.put(it, it.model); it.model.sync(); Inicio.put(it, it.model) } } }
}

@Composable
fun Root(app: AppModel, onExit: () -> Unit) {
    val holder = rememberSaveableStateHolder()
    Box(Modifier.fillMaxSize().background(Ink)) {
        when (app.stage) {
            AppModel.Stage.SignIn -> SignIn()
            AppModel.Stage.Profiles -> Profiles()
            AppModel.Stage.App -> key(app.profile?.id, app.day) {
                val nav = remember { Nav() }; val r = app.playing
                // Al reproducir, lo de atrás se quita para dejarle toda la tele al video, y al volver sigue donde estaba
                if (r != null) key(r) { PlayerScreen(r) } else holder.SaveableStateProvider("${app.profile?.id}/${app.day}") { Shell(nav, onExit) }
            }
        }
    }
}
