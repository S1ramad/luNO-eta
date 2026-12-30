package mx.kevenloya.luneta.tele

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import kotlinx.serialization.json.*
import mx.kevenloya.luneta.tele.core.*
import okhttp3.OkHttpClient
import okhttp3.Request

/** Hace de cuenta (Supabase) y de addon con versiones; los catálogos salen del addon de verdad. */
class Servidor {
    val calls = java.util.Collections.synchronizedList(ArrayList<Pair<String, String>>()); val asked = java.util.Collections.synchronizedList(ArrayList<String>()); var box: String? = null; @Volatile var approved = false; @Volatile var blocked = false; @Volatile var own: String? = null
    private val foto = java.io.File("/tmp/foto.txt").takeIf { it.exists() }?.readText()
    var profiles = """[{"id":"p1","name":"Kevin","photo":${foto?.let { "\"$it\"" }},"color":0,"tastes":[],"avatar":{"skin":2,"hair":3,"tone":0,"eyes":1,"mouth":2,"wear":["lentes"],"room":null}},{"id":"p2","name":"Papá","color":2,"tastes":[],"avatar":{"skin":1,"hair":0,"tone":1,"eyes":0,"mouth":1,"wear":[],"room":null}},{"id":"p3","name":"Sofía","color":4,"tastes":[],"avatar":null}]"""
    private val web = OkHttpClient(); private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply { executor = Executors.newFixedThreadPool(8) }
    val base get() = "http://127.0.0.1:${server.address.port}"
    init {
        server.createContext("/") { x ->
            val path = x.requestURI.path; val body = x.requestBody.readBytes().decodeToString(); calls += "${x.requestMethod} $path" to body; var code = 200
            if (path.startsWith("/v.")) {
                val f = if (path == "/v.mkv" || path == "/v.mp4") java.io.File("../../Pruebas/prueba.mkv") else java.io.File("/tmp/mkv/" + path.substringAfterLast("/")); val ask = x.requestHeaders.getFirst("Range")?.let { Regex("bytes=(\\d+)-(\\d*)").find(it) }?.groupValues; val from = ask?.get(1)?.toLong() ?: 0L; val to = minOf(f.length() - 1, ask?.get(2)?.toLongOrNull() ?: Long.MAX_VALUE); var n = to - from + 1
                x.responseHeaders.add("Accept-Ranges", "bytes"); if (ask != null) x.responseHeaders.add("Content-Range", "bytes $from-$to/${f.length()}"); x.sendResponseHeaders(if (ask != null) 206 else 200, n)
                runCatching { f.inputStream().use { i -> i.skip(from); x.responseBody.use { o -> val k = ByteArray(65536); while (n > 0) { val r = i.read(k, 0, minOf(n, k.size.toLong()).toInt()); if (r < 0) break; o.write(k, 0, r); n -= r } } } }; return@createContext
            }
            val out = try { when {
                path == "/functions/v1/qr" -> { val o = parse(body).jsonObject; if (o.text("action") == "start") """{"ok":true}""" else if (approved) """{"token":"t","box":${box?.let { "\"$it\"" } ?: "null"}}""" else "{}" }
                path.startsWith("/auth/v1/") -> """{"access_token":"a","refresh_token":"r","expires_in":3600,"user":{"email":"kevin@ejemplo.com"}}"""
                path.endsWith("touch_device") -> if (blocked) { code = 400; """{"message":"device_blocked"}""" } else "null"
                path.endsWith("my_addons") -> """{"own":${own?.let { "\"$it\"" } ?: "null"},"shared":null}"""; path.endsWith("save_addon") -> { own = parse(body).jsonObject.text("p_link")?.ifEmpty { null }; "null" } path == "/rest/v1/profiles" -> { val l = parse(profiles).jsonArray.map { it.jsonObject }; val id = x.requestURI.query?.substringAfter("id=eq.", "")?.substringBefore("&") ?: ""
                    when (x.requestMethod) { "PATCH" -> profiles = JsonArray(l.map { if (it.text("id") == id) JsonObject(it + parse(body).jsonObject) else it }).toString(); "POST" -> profiles = JsonArray(l + JsonObject(mapOf("tastes" to JsonArray(emptyList()), "avatar" to JsonNull) + parse(body).jsonObject)).toString(); "DELETE" -> profiles = JsonArray(l.filter { it.text("id") != id }).toString() }; profiles } path.startsWith("/rest/v1/") -> "[]"
                path.startsWith("/stream/") -> if ("tt9999999" in path) "{}" else { val q = x.requestURI.rawQuery ?: ""; asked += q
                    fun v(n: String, f: String, z: Long, d: Boolean = false) = """{"name":"$n","url":"$base/v.mp4?$f","dudoso":$d,"behaviorHints":{"filename":"$f","videoSize":$z}}"""
                    val l = listOf(v("4K Latino", "Serie.2160p.Latino.mkv", 18400000000), v("4K Inglés", "Serie.2160p.mkv", 21100000000), v("1080p Latino", "Serie.1080p.Latino.mkv", 4200000000, true), v("720p Latino", "Serie.720p.Latino.mkv", 1900000000))
                    if ("mas=1" in q) Thread.sleep(3000); """{"streams":[${(if ("mas=1" in q) listOf(l[0], v("4K Latino", "Serie.2160p.HMAX.Latino.mkv", 9800000000), l[2], v("1080p Latino", "Serie.1080p.WEB.Latino.mkv", 3900000000), l[3], v("1080p Castellano", "Serie.1080p.Castellano.mkv", 3100000000), l[1]) else l).joinToString(",")}]}""" }
                else -> { val t = web.newCall(Request.Builder().url(Addon.standard.base + x.requestURI.rawPath).build()).execute().use { code = it.code; it.body.string() }; if (path == "/manifest.json") JsonObject(parse(t).jsonObject + ("resources" to buildJsonArray { add("catalog"); add("meta"); add("stream") })).toString() else t }
            } } catch (e: Exception) { code = 500; "{}" }
            val b = out.toByteArray(); x.sendResponseHeaders(code, b.size.toLong()); x.responseBody.use { it.write(b) }
        }
        server.start()
    }
    fun stop() = server.stop(0)
}
/** Robolectric no trae el llavero de Android. */
class StoreDePrueba(c: android.content.Context) : Store(c) {
    val secrets = HashMap<String, String?>()
    override fun secret(k: String) = secrets[k]
    override fun secret(k: String, v: String?) { secrets[k] = v }
}
