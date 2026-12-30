package mx.kevenloya.luneta.tele

import kotlinx.coroutines.runBlocking
import mx.kevenloya.luneta.tele.player.Guide
import org.junit.Assert.assertTrue
import org.junit.Test

/** Una hora de video con partes muy pesadas y partes muy ligeras: encontrar el punto con pocas lecturas. */
@org.junit.runner.RunWith(org.robolectric.RobolectricTestRunner::class) @org.robolectric.annotation.Config(sdk = [36], application = android.app.Application::class)
class Largo {
    @Test fun buscar() = runBlocking {
        org.junit.Assume.assumeTrue(java.io.File("/tmp/mkv/largo.mkv").exists())
        val s = Servidor(); try {
            for (t in listOf(12.0, 300.0, 1000.0, 1799.0, 1805.0, 2500.0, 3300.0, 3590.0)) {
                val g = Guide(s.base + "/v./largo.mkv", 0.0); g.fix(androidx.media3.extractor.SeekMap.Unseekable(3_600_000_000L)); s.calls.clear()
                val ok = g.prepare(t); val e = g.place(t)!!; println("LARGO $t -> ${e.key / 1e6} ok=$ok lecturas=${s.calls.size}"); assertTrue(ok && t - e.key / 1e6 in 0.0..60.0)
            }
        } finally { s.stop() }
    }
}
