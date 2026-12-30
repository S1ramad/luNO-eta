package mx.kevenloya.luneta.movil

import android.app.Application
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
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
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.Store
import mx.kevenloya.luneta.tele.core.Here
import mx.kevenloya.luneta.tele.core.Invite
import mx.kevenloya.luneta.tele.core.Net
import mx.kevenloya.luneta.tele.player.PlayerModel
import okhttp3.Cache

class LunetaMovil : Application(), SingletonImageLoader.Factory {
    val scope = MainScope()
    val model by lazy { AppModel(Store(this), scope) }
    override fun onCreate() {
        super.onCreate(); Here.phone = true; Here.kind = if (resources.configuration.smallestScreenWidthDp >= 600) "Tablet Android" else "Android"; PlayerModel.factory = ::LagFactory
        Net.client = Net.client.newBuilder().cache(Cache(cacheDir.resolve("red"), 60L * 1024 * 1024)).build()
    }
    override fun newImageLoader(context: PlatformContext) = ImageLoader.Builder(context).components { add(OkHttpNetworkFetcherFactory({ Net.client.newBuilder().cache(null).build() })) }
        .memoryCache { MemoryCache.Builder().maxSizePercent(context, 0.25).build() }.diskCache { DiskCache.Builder().directory(cacheDir.resolve("fotos")).maxSizeBytes(300L * 1024 * 1024).build() }.crossfade(200).build()
}

class MainActivity : ComponentActivity() {
    /** El video va en su ventanita, encima de otras apps. */
    var tiny by mutableStateOf(false); private set
    /** Lo que se hace al salir a la pantalla de inicio con un video andando. */
    var onLeave: (() -> Unit)? = null
    private val app get() = application as LunetaMovil

    override fun onCreate(b: Bundle?) {
        super.onCreate(b); enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        // Como en el iPhone: en el teléfono solo el reproductor gira la pantalla
        if (resources.configuration.smallestScreenWidthDp < 600) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        if (b == null) { app.model.busy = { Casting.remote != null }; if (Casting.remote == null) app.model.ask(); read(intent) }
        setContent { Root(app.model, b == null) { finish() } }
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); read(i) }
    private fun read(i: Intent?) { val v = Invite.of(i?.dataString) ?: return; app.model.invite = v; if (app.model.email == null) app.model.notice = "Primero entra a tu cuenta aquí. En cuanto entres te preguntamos por el otro aparato." }
    override fun onStart() { super.onStart(); app.model.let { m -> m.back(); m.newDay(); app.scope.launch { m.sync(); m.refreshStremio() } } }
    override fun onStop() { super.onStop(); app.model.away(); app.scope.launch { app.model.sync() } }
    override fun onUserLeaveHint() { super.onUserLeaveHint(); onLeave?.invoke() }
    override fun onPictureInPictureModeChanged(on: Boolean, c: Configuration) { super.onPictureInPictureModeChanged(on, c); tiny = on }
}
