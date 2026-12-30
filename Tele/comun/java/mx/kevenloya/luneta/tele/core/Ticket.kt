package mx.kevenloya.luneta.tele.core

import com.google.crypto.tink.subtle.Hkdf
import com.google.crypto.tink.subtle.X25519
import java.security.SecureRandom
import java.util.Base64

/** Lo que guarda la tele mientras enseña el QR. El secreto y la llave privada nunca salen de aquí. */
class Ticket {
    val code = random(); val secret = random()
    private val key = X25519.generatePrivateKey()
    val made = System.currentTimeMillis()
    val url = "luneta://tv?c=$code&k=" + Base64.getUrlEncoder().withoutPadding().encodeToString(X25519.publicFromPrivate(key))

    /** El link viaja cerrado con la llave del QR: 32 de llave pública, 12 de número, el texto y 16 de sello. */
    fun open(box: String): String? = runCatching {
        val d = Base64.getDecoder().decode(box); require(d.size > 60)
        val lock = Hkdf.computeHkdf("HMACSHA256", X25519.computeSharedSecret(key, d.copyOf(32)), code.toByteArray(), "luneta-link".toByteArray(), 32)
        chacha(lock, d.copyOfRange(32, d.size))
    }.getOrNull()

    private fun chacha(lock: ByteArray, sealed: ByteArray): String = com.google.crypto.tink.aead.internal.InsecureNonceChaCha20Poly1305(lock).decrypt(sealed.copyOf(12), sealed.copyOfRange(12, sealed.size), ByteArray(0)).decodeToString()

    companion object {
        /** El link del addon viaja cerrado con la llave que venía en el QR: solo lo abre el aparato que lo enseñó. */
        fun seal(link: String, i: Invite): String? = runCatching {
            val mine = X25519.generatePrivateKey(); val lock = Hkdf.computeHkdf("HMACSHA256", X25519.computeSharedSecret(mine, i.key), i.code.toByteArray(), "luneta-link".toByteArray(), 32)
            val once = ByteArray(12).also { SecureRandom().nextBytes(it) }
            Base64.getEncoder().encodeToString(X25519.publicFromPrivate(mine) + once + com.google.crypto.tink.aead.internal.InsecureNonceChaCha20Poly1305(lock).encrypt(once, link.toByteArray(), ByteArray(0)))
        }.getOrNull()
        private const val LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        fun random(): String { val r = SecureRandom(); return String(CharArray(43) { LETTERS[r.nextInt(64)] }) }
    }
}

/** Lo que trae el QR: luneta://tv?c=código&k=llave pública del aparato. */
class Invite private constructor(val code: String, val key: ByteArray) {
    companion object {
        private val CODE = Regex("[A-Za-z0-9_-]{32,64}")
        fun of(s: String?): Invite? {
            val u = runCatching { java.net.URI(s ?: return null) }.getOrNull() ?: return null; if (u.scheme != "luneta" || u.host != "tv") return null
            val q = (u.rawQuery ?: return null).split("&").associate { it.substringBefore("=") to it.substringAfter("=", "") }
            val k = runCatching { Base64.getUrlDecoder().decode((q["k"] ?: return null).trimEnd('=')) }.getOrNull() ?: return null
            return Invite(q["c"]?.takeIf(CODE::matches) ?: return null, k.takeIf { it.size == 32 } ?: return null)
        }
    }
}
