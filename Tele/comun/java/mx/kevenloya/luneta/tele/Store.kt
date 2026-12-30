package mx.kevenloya.luneta.tele

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Lo que se queda en la tele. El link privado y la sesión van cifrados con una llave que no sale del aparato. */
open class Store(private val c: Context) {
    private val prefs = c.getSharedPreferences("luneta", Context.MODE_PRIVATE)
    operator fun get(k: String): String? = prefs.getString(k, null)
    operator fun set(k: String, v: String?) { prefs.edit().apply { if (v == null) remove(k) else putString(k, v) }.apply() }

    open fun secret(k: String): String? = prefs.getString("s.$k", null)?.let { runCatching { val d = Base64.decode(it, 0); cipher(Cipher.DECRYPT_MODE, d.copyOf(12)).doFinal(d, 12, d.size - 12).decodeToString() }.getOrNull() }
    open fun secret(k: String, v: String?) {
        val sealed = v?.let { runCatching { cipher(Cipher.ENCRYPT_MODE, null).let { x -> Base64.encodeToString(x.iv + x.doFinal(it.toByteArray()), Base64.NO_WRAP) } }.getOrNull() }
        set("s.$k", sealed)
    }
    private fun cipher(mode: Int, iv: ByteArray?): Cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { if (iv == null) init(mode, key()) else init(mode, key(), GCMParameterSpec(128, iv)) }
    private fun key(): SecretKey {
        val s = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (s.getKey("luneta", null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("luneta", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    /** Cada perfil tiene su archivo; sin cuenta se usa "biblioteca.json". */
    private fun file(profile: String?) = File(c.filesDir, if (profile == null) "biblioteca.json" else "biblioteca-$profile.json")
    fun library(profile: String?): String? = runCatching { file(profile).readText() }.getOrNull()
    @Synchronized fun library(profile: String?, text: String?) { val f = file(profile); if (text == null) { f.delete(); return }; val t = File(f.path + ".nuevo"); t.writeText(text); t.renameTo(f) }
}
