package mx.kevenloya.luneta.tele.core

import java.time.Instant
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

data class Session(val access: String, val refresh: String, val expires: Instant, val email: String) {
    override fun toString() = "Session"
    fun json() = buildJsonObject { put("a", access); put("r", refresh); put("e", expires.toEpochMilli()); put("m", email) }.toString()
    companion object { fun of(s: String): Session? = runCatching { parse(s).jsonObject.let { Session(it.text("a")!!, it.text("r")!!, Instant.ofEpochMilli(it.num("e")!!.toLong()), it.text("m") ?: "") } }.getOrNull() }
}

/** Las cuentas, en Supabase. La clave es la pública: los permisos los cuida la base de datos. */
class Cloud(private val base: String = HOME, @Volatile var session: Session? = null, private val onSession: (Session?) -> Unit) {
    private val renewing = Mutex()
    private fun set(s: Session?) { session = s; onSession(s) }

    // Entrar con el teléfono

    suspend fun qrStart(code: String, secret: String) { qr("start", buildJsonObject { put("code", code); put("secret", secret); put("kind", "Tele") }) }
    /** En cuanto la aprueban abre su propia sesión y regresa la caja con el link, si venía. null: todavía no. */
    suspend fun qrClaim(code: String, secret: String): Pass? {
        val o = qr("claim", buildJsonObject { put("code", code); put("secret", secret) })
        val t = o.text("token") ?: return null
        val r = try { call("POST", "auth/v1/verify", body = buildJsonObject { put("type", "magiclink"); put("token_hash", t) }, auth = false) } catch (e: Trouble) { if (e.what == Trouble.What.Offline) throw e; throw expired() }
        set(readSession(r)); return Pass(o.text("box"), session!!.email)
    }
    /** Con correo y contraseña. */
    suspend fun signIn(email: String, password: String) {
        try { set(readSession(call("POST", "auth/v1/token", listOf("grant_type" to "password"), buildJsonObject { put("email", email); put("password", password) }, auth = false))) }
        catch (e: Trouble) { throw if ("invalid_credentials" in e.detail) Trouble(Trouble.What.Server, "El correo o la contraseña no son correctos.") else if ("email_not_confirmed" in e.detail) Trouble(Trouble.What.Server, "Falta confirmar ese correo. Entra una vez en Luneta de tu teléfono.", e.detail) else e }
    }

    // Crear cuenta y recuperar la contraseña: llega un código al correo

    private fun mail(e: Trouble): Trouble {
        val d = e.detail; fun has(vararg w: String) = w.any { it in d }
        if (e.what != Trouble.What.Server) return e
        val m = when {
            d == "429" || has("over_email_send", "over_request") -> "Ya se mandaron varios correos. Espera un rato antes de pedir otro."
            has("email_address_not_authorized") -> "Todavía no podemos mandarle correos a esta dirección."
            has("email_address_invalid", "validation_failed") -> "Revisa el correo, parece que está mal escrito."
            has("user_not_found", "signup_disabled", "otp_disabled") -> "No hay una cuenta con ese correo. Revisa que esté bien escrito o crea una."
            has("weak_password") -> return weak()
            has("user_already_exists", "email_exists") -> return exists()
            else -> return e
        }
        return Trouble(Trouble.What.Server, m, d)
    }
    private fun weak() = Trouble(Trouble.What.Server, "Usa una contraseña de al menos $SHORTEST caracteres que no sea fácil de adivinar.")
    private fun exists() = Trouble(Trouble.What.Server, "Ya hay una cuenta con ese correo. Inicia sesión o recupera tu contraseña.")
    private suspend fun post(path: String, fields: JsonObjectBuilder.() -> Unit): Net.Reply {
        val sum = java.security.MessageDigest.getInstance("SHA-256").digest(Ticket.random().toByteArray())
        val o = buildJsonObject { fields(); put("code_challenge", java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(sum)); put("code_challenge_method", "s256") }
        try { return call("POST", "auth/v1/$path", listOf("redirect_to" to "luneta://entrar"), o, auth = false) } catch (e: Trouble) { throw mail(e) }
    }
    /** true: ya quedó adentro; false: falta el código que llega al correo. */
    suspend fun signUp(email: String, password: String): Boolean {
        if (password.length < SHORTEST) throw weak()
        val r = post("signup") { put("email", email); put("password", password) }; val o = parse(r.text).jsonObject
        if (o.text("access_token") != null) { set(readSession(r)); return true }
        // Cuando el correo ya tiene cuenta, el servidor contesta como si nada pero sin identidades
        if (((o.obj("user") ?: o)["identities"] as? JsonArray)?.isEmpty() == true) throw exists()
        return false
    }
    suspend fun recover(email: String) { post("recover") { put("email", email) } }
    suspend fun resend(email: String) { post("resend") { put("type", "signup"); put("email", email) } }
    suspend fun enter(email: String, code: String, recovery: Boolean) {
        try { set(readSession(call("POST", "auth/v1/verify", body = buildJsonObject { put("type", if (recovery) "recovery" else "signup"); put("email", email); put("token", code.filter(Char::isDigit)) }, auth = false))) }
        catch (e: Trouble) { throw if (e.what == Trouble.What.Offline) e else Trouble(Trouble.What.Server, "Ese código no es correcto o ya venció. Pide otro.") }
    }
    suspend fun setPassword(p: String) {
        if (p.length < SHORTEST) throw weak()
        try { call("PUT", "auth/v1/user", body = buildJsonObject { put("password", p) }) } catch (e: Trouble) { if ("same_password" !in e.detail) throw mail(e) } // ya era esa
    }

    // El teléfono deja entrar a otro aparato

    private suspend fun ask(action: String, body: JsonObject): JsonObject = parse(call("POST", "functions/v1/qr", body = JsonObject(body + ("action" to JsonPrimitive(action)))).text).jsonObject
    suspend fun qrPeek(code: String): String = ask("peek", buildJsonObject { put("code", code) }).text("kind") ?: "aparato"
    suspend fun qrApprove(code: String, box: String?): String = ask("approve", buildJsonObject { put("code", code); box?.let { put("box", it) } }).text("kind") ?: "aparato"

    // Aparatos, historial y Hub

    suspend fun devices(): List<Device> = rows("rest/v1/devices", listOf("select" to "id,kind,system,app,last_seen", "blocked_at" to "is.null", "order" to "last_seen.desc")).each(Device::of)
    /** Sin user, uno propio; con user, solo quien administra. */
    suspend fun close(device: String, user: String? = null) { val who = user ?: session?.access?.let(::userID) ?: throw signedOut(); call("POST", "rest/v1/rpc/close_device", body = buildJsonObject { put("p_user", who); put("p_id", device) }) }
    private fun userID(token: String): String? = runCatching { parse(java.util.Base64.getUrlDecoder().decode(token.split(".")[1]).decodeToString()).jsonObject.text("sub") }.getOrNull()
    suspend fun deleteHistory(profile: String, id: String? = null) { call("DELETE", "rest/v1/history", listOfNotNull("profile_id" to "eq.$profile", id?.let { "id" to "eq.$it" }), prefer = "return=minimal") }
    private suspend fun rpc(name: String, body: JsonObjectBuilder.() -> Unit = {}): JsonElement = call("POST", "rest/v1/rpc/$name", body = buildJsonObject(body)).text.let { if (it.isBlank()) JsonNull else parse(it) }
    suspend fun hubAccounts(): List<Access> = (rpc("hub_accounts") as? JsonArray)?.each(Access::of) ?: emptyList()
    suspend fun hubUsage(days: Int, zone: String): Usage = Usage.of(rpc("hub_usage") { put("p_days", days); put("p_zone", zone) }.jsonObject)
    suspend fun hubInvite(email: String, note: String) { try { rpc("hub_invite") { put("p_email", email); put("p_note", note) } } catch (e: Trouble) { throw if (e.detail.startsWith("400")) Trouble(Trouble.What.Server, "Revisa el correo, parece que está mal escrito.") else e } }
    suspend fun hubUninvite(email: String) { rpc("hub_uninvite") { put("p_email", email) } }
    suspend fun hubBlock(device: String, on: Boolean) { rpc("hub_block_device") { put("p_id", device); put("p_on", on) } }
    suspend fun hubDelete(user: String) { rpc("hub_delete_account") { put("p_user", user) } }
    class Pass(val box: String?, val email: String)
    private suspend fun qr(action: String, body: JsonObject): JsonObject = parse(call("POST", "functions/v1/qr", body = JsonObject(body + ("action" to JsonPrimitive(action))), auth = false).text).jsonObject
    private fun expired() = Trouble(Trouble.What.QrExpired, if (Here.phone) "Ese código ya venció. Pide uno nuevo en la pantalla y escanéalo otra vez." else "Ese código ya venció.")

    suspend fun signOut() { if (session != null) runCatching { call("POST", "auth/v1/logout", listOf("scope" to "local")) }; set(null) }
    /** El link compartido, si este correo está en la lista de invitados. */
    suspend fun sharedAddon(): String? = (parse(call("POST", "rest/v1/rpc/my_addon", body = JsonObject(emptyMap())).text) as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

    /** El link que guarda tu cuenta y el compartido. */
    suspend fun addons(): Pair<String?, String?> {
        val o = parse(call("POST", "rest/v1/rpc/my_addons", body = JsonObject(emptyMap())).text).jsonObject
        val (own, shared) = listOf("own", "shared").map { k -> (o[k] as? JsonPrimitive)?.contentOrNull?.ifEmpty { null } }
        return own to shared
    }
    /** Con null se quita de la cuenta y de todos los aparatos. */
    suspend fun saveAddon(link: String?) { call("POST", "rest/v1/rpc/save_addon", body = buildJsonObject { put("p_link", link ?: "") }) }

    /** Avisa que este aparato sigue en uso. */
    suspend fun touch(device: String, kind: String, system: String, app: String, profile: String?): Boolean {
        try { return (parse(call("POST", "rest/v1/rpc/touch_device", body = buildJsonObject { put("p_id", device); put("p_kind", kind); put("p_system", system); put("p_app", app); profile?.let { put("p_profile", it) } }).text) as? JsonPrimitive)?.booleanOrNull ?: false }
        catch (e: Trouble) {
            if ("device_blocked" in e.detail) { set(null); throw Trouble(Trouble.What.Blocked, if (Here.phone) "Este aparato está bloqueado en Luneta. Pídele a quien te invitó que lo desbloquee." else "Esta TV está bloqueada en Luneta. Pídele a quien te invitó que la desbloquee.") }
            if ("session_closed" in e.detail) { set(null); throw signedOut() }
            throw e
        }
    }

    suspend fun profiles(): List<Profile> = rows("rest/v1/profiles", listOf("select" to "id,name,color,tastes,avatar,photo", "order" to "created_at,id")).each(Profile::of)
    suspend fun addProfile(p: Profile) {
        try { call("POST", "rest/v1/profiles", body = buildJsonObject { put("id", p.id); put("name", p.name); put("color", p.color) }, prefer = "return=minimal") }
        catch (e: Trouble) { if ("profile_limit" in e.detail) throw Trouble(Trouble.What.Server, "Puedes tener hasta ${Profile.LIMIT} perfiles."); throw e }
        if (p.avatar != null || p.photo != null) update(p, true)
    }
    suspend fun removeProfile(id: String) { call("DELETE", "rest/v1/profiles", listOf("id" to "eq.$id"), prefer = "return=minimal") }
    /** La foto sólo se manda al editar el perfil: así un aparato que no ha visto la nueva no regresa la anterior. */
    suspend fun update(p: Profile, photo: Boolean = false) { call("PATCH", "rest/v1/profiles", listOf("id" to "eq.${p.id}"), JsonObject(p.json() - "id" - (if (photo) "" else "photo")), "return=minimal") }

    /** Lo que cambió desde la última vez. Se pide medio minuto de más por si dos aparatos guardaron al mismo tiempo. */
    suspend fun pull(profile: String, since: Instant?): Changes {
        val l = table("likes", "title_id", profile, since); val p = table("progress", "video_id", profile, since)
        return Changes(l.mapNotNull(Like::of), p.mapNotNull(Progress::of), (l + p).mapNotNull { it.text("synced_at")?.let(Times::read) }.maxOrNull())
    }
    private suspend fun table(name: String, key: String, profile: String, since: Instant?): List<JsonObject> {
        val all = ArrayList<JsonObject>()
        while (true) {
            val q = mutableListOf("select" to "*", "profile_id" to "eq.$profile", "order" to "synced_at,$key", "limit" to "500", "offset" to "${all.size}")
            since?.let { q += "synced_at" to "gte.${Times.write(it.minusSeconds(30))}" }
            val part = rows("rest/v1/$name", q).filterIsInstance<JsonObject>(); all += part
            if (part.size < 500) return all
        }
    }
    suspend fun push(c: Changes, profile: String) { upsert("likes", "profile_id,title_id", c.likes.map { it.json(profile) }); upsert("progress", "profile_id,video_id", c.progress.map { it.json(profile) }) }
    suspend fun add(w: List<Watch>, profile: String) = upsert("history", "id", w.map { it.json(profile) })
    suspend fun history(profile: String, before: Instant? = null): List<Watch> = rows("rest/v1/history", listOfNotNull("select" to "*", "profile_id" to "eq.$profile", "order" to "started_at.desc", "limit" to "100", before?.let { "started_at" to "lt.${Times.write(it)}" })).each(Watch::of)

    private suspend fun upsert(table: String, keys: String, rows: List<JsonObject>) {
        suspend fun send(l: List<JsonObject>) { call("POST", "rest/v1/$table", listOf("on_conflict" to keys), JsonArray(l), "resolution=merge-duplicates,return=minimal") }
        for (part in rows.chunked(100)) try { send(part) } catch (e: Trouble) {
            if (e.what != Trouble.What.Server || !e.detail.startsWith("400")) throw e
            // un renglón que la base no acepta no debe detener a los demás
            for (r in part) try { send(listOf(r)) } catch (x: Trouble) { if (!x.detail.startsWith("400")) throw x }
        }
    }

    // Red

    private suspend fun rows(path: String, q: List<Pair<String, String>>): JsonArray = parse(call("GET", path, q).text) as? JsonArray ?: JsonArray(emptyList())

    private suspend fun call(method: String, path: String, query: List<Pair<String, String>> = emptyList(), body: JsonElement? = null, prefer: String? = null, auth: Boolean = true): Net.Reply {
        val url = "$base/$path".toHttpUrl().newBuilder().apply { query.forEach { (k, v) -> addQueryParameter(k, v) } }.build()
        var token = if (auth) access() else null
        for (attempt in 0..1) {
            val b = Request.Builder().url(url).header("apikey", KEY); token?.let { b.header("Authorization", "Bearer $it") }; prefer?.let { b.header("Prefer", it) }
            b.method(method, body?.toString()?.toRequestBody(JSON_TYPE) ?: if (method == "GET") null else ByteArray(0).toRequestBody())
            val r = Net.send(b.build())
            if (r.code in 200..299) return r
            if (r.code == 401 && auth && attempt == 0) { token = renew(token!!).access; continue } // el permiso venció antes de tiempo
            throw problem(r)
        }
        throw signedOut()
    }

    private suspend fun access(): String { val s = session ?: throw signedOut(); return if (s.expires > Instant.now().plusSeconds(60)) s.access else renew(s.access).access }
    /** Renueva una sola vez aunque la pidan varios al mismo tiempo. */
    private suspend fun renew(old: String): Session = renewing.withLock {
        val s = session ?: throw signedOut()
        if (s.access != old) return s
        try {
            val n = readSession(call("POST", "auth/v1/token", listOf("grant_type" to "refresh_token"), buildJsonObject { put("refresh_token", s.refresh) }, auth = false))
            if (session?.refresh != s.refresh) throw signedOut()
            set(n); n
        } catch (e: Trouble) {
            if (e.what == Trouble.What.Server && e.detail.take(3) in listOf("400", "401", "403")) { if (session?.refresh == s.refresh) set(null); throw signedOut() }
            throw e
        }
    }
    private fun signedOut() = Trouble(Trouble.What.SignedOut, if (Here.phone) "Tu sesión se cerró. Vuelve a entrar." else "Tu sesión se cerró. Vuelve a entrar con tu teléfono.")
    private fun readSession(r: Net.Reply): Session {
        val o = parse(r.text).jsonObject
        return Session(o.text("access_token") ?: throw problem(r), o.text("refresh_token")!!, Instant.now().plusSeconds(o.num("expires_in")?.toLong() ?: 3600), o.obj("user")?.text("email") ?: "")
    }
    private fun problem(r: Net.Reply): Trouble {
        val o = runCatching { parse(r.text).jsonObject }.getOrNull(); val code = o?.text("error_code") ?: ""
        if (code == "qr_expired" || code == "qr_bad") return expired()
        if (r.code == 429 || code.endsWith("rate_limit")) return Trouble(Trouble.What.Server, "Demasiados intentos. Espera un momento.", if (code.isEmpty()) "429" else code)
        return Trouble(Trouble.What.Server, "Tu cuenta no respondió bien (${r.code}). Intenta en un momento.", listOfNotNull("${r.code}", code, o?.text("msg"), o?.text("message")).joinToString(" "))
    }

    companion object {
        const val SHORTEST = 8
        const val HOME = "https://tu-proyecto.supabase.co"
        private const val KEY = "sb_publishable_TU_CLAVE"
    }
}
