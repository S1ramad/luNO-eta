package mx.kevenloya.luneta.tele.core

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/** Un problema que se le puede contar a la persona. */
class Trouble(val what: What, message: String, val detail: String = "") : Exception(message) { enum class What { Offline, SignedOut, Blocked, QrExpired, Server, Data } }

object Net {
    var client: OkHttpClient = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(45, TimeUnit.SECONDS).build()

    class Reply(val code: Int, val bytes: ByteArray) { val text get() = bytes.decodeToString() }

    suspend fun send(r: Request): Reply = suspendCancellableCoroutine { c ->
        val call = client.newCall(r)
        c.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) { if (c.isActive) c.resumeWithException(offline()) }
            override fun onResponse(call: Call, response: Response) {
                val r = try { response.use { Reply(it.code, it.body.bytes()) } } catch (e: IOException) { if (c.isActive) c.resumeWithException(offline()); return }
                if (c.isActive) c.resume(r)
            }
        })
    }
    private fun offline() = Trouble(Trouble.What.Offline, if (Here.phone) "No hay conexión. Revisa tu internet e intenta de nuevo." else "No hay conexión. Revisa el internet de la TV e intenta de nuevo.")
}
