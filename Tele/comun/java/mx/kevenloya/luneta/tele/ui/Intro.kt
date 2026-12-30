package mx.kevenloya.luneta.tele.ui

import androidx.compose.animation.core.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import mx.kevenloya.luneta.tele.R

private val Drift = CubicBezierEasing(0.33f, 0.06f, 0.55f, 1f); private val Melt = CubicBezierEasing(0.4f, 0f, 0.6f, 1f); private val Rise = CubicBezierEasing(0.35f, 0f, 0.3f, 1f); private val Glow = CubicBezierEasing(0.4f, 0f, 0.4f, 1f)
/** Entrada: las nubes se van deshaciendo y dejan ver la luna del logo. Dura tres segundos y medio y no estorba: lo de atrás se sigue cargando. */
@Composable
fun Intro(done: () -> Unit) {
    val t = remember { Animatable(0f) }; LaunchedEffect(Unit) { t.animateTo(3350f, tween(3350, easing = LinearEasing)); done() }
    fun part(from: Int, long: Int, e: Easing) = e.transform(((t.value - from) / long).coerceIn(0f, 1f))
    BoxWithConstraints(Modifier.fillMaxSize().graphicsLayer { alpha = 1f - part(2750, 600, Melt) }.background(Ink)) {
        val m = minOf(maxWidth, maxHeight) * 0.3f; val center = Modifier.align(Alignment.TopCenter).offset(y = maxHeight * 0.5f)
        Box(Modifier.fillMaxSize().drawBehind { val p = part(200, 2600, Glow); val r = m.toPx() * 2.5f * (0.7f + 0.3f * p); val c = Offset(size.width / 2, size.height * 0.5f); if (p > 0) drawCircle(Brush.radialGradient(0f to Color(0x80703EE8), 0.45f to Color(0x2E4628A0), 1f to Color.Transparent, center = c, radius = r), r, c, p) })
        Image(painterResource(R.drawable.luna_sola), null, center.offset(y = -m * 0.5f).size(m).graphicsLayer { val p = part(100, 2300, Rise); alpha = 0.15f + 0.85f * p; scaleX = 0.93f + 0.07f * p; scaleY = scaleX })
        /** La nube y, debajo, la misma ya hecha niebla: primero se va la nube y al último la niebla. */
        @Composable fun Cloud(cloud: Int, mist: Int, shape: Float, top: Float, x0: Float, x1: Float, y1: Float, s0: Float) = Box(center.offset(y = m * top).requiredSize(m * 2.3f, m * 2.3f * shape).graphicsLayer { val p = part(0, 3400, Drift); translationX = size.width * (x0 + (x1 - x0) * p); translationY = size.height * y1 * p; scaleX = s0 + (1.36f - s0) * p; scaleY = scaleX; clip = false }, Alignment.Center) {
            Image(painterResource(mist), null, Modifier.requiredSize(m * 2.99f, m * 2.99f * shape).graphicsLayer { alpha = 1f - part(500, 2100, Melt) }, contentScale = ContentScale.FillBounds)
            Image(painterResource(cloud), null, Modifier.fillMaxSize().graphicsLayer { alpha = 1f - part(150, 1900, Melt) }, contentScale = ContentScale.FillBounds)
        }
        Cloud(R.drawable.nube1, R.drawable.niebla1, 0.5f, -0.66f, -0.18f, -0.84f, -0.05f, 1.12f); Cloud(R.drawable.nube2, R.drawable.niebla2, 0.458f, -0.42f, 0.18f, 0.84f, 0.04f, 1.12f); Cloud(R.drawable.nube3, R.drawable.niebla3, 0.368f, -0.08f, 0f, -0.1f, 0.52f, 1.1f)
    }
}
