package mx.kevenloya.luneta.tele.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import mx.kevenloya.luneta.tele.AppModel
import mx.kevenloya.luneta.tele.R
import mx.kevenloya.luneta.tele.core.Title

// Las piezas que comparten la TV y el teléfono.

val Ink = Color(0xFF0B0D14); val Coral = Color(0xFFFF6F6B); val Soft = Color(0xFFB9BCC8); val Dim = Color.White.copy(alpha = 0.12f)
val Inter = FontFamily(Font(R.font.inter_regular), Font(R.font.inter_medium, FontWeight.Medium), Font(R.font.inter_semibold, FontWeight.SemiBold), Font(R.font.inter_bold, FontWeight.Bold))

val LocalApp = staticCompositionLocalOf<AppModel> { error("sin app") }

@Composable
fun Words(t: String, size: TextUnit, weight: FontWeight = FontWeight.Normal, color: Color = Color.White, modifier: Modifier = Modifier, lines: Int = Int.MAX_VALUE, align: TextAlign = TextAlign.Start, height: Float = 1.25f, fit: Boolean = false) {
    BasicText(t, modifier, TextStyle(color = color, fontSize = size, fontWeight = weight, fontFamily = Inter, textAlign = align, lineHeight = size * height), overflow = TextOverflow.Ellipsis, maxLines = lines,
        autoSize = if (fit) TextAutoSize.StepBased(size * 0.6f, size, 1.sp) else null)
}
@Composable fun Glyph(i: ImageVector, size: Dp, color: Color = Color.White, modifier: Modifier = Modifier) = Image(rememberVectorPainter(i), null, modifier.size(size), colorFilter = ColorFilter.tint(color))
@Composable
fun Picture(url: String?, modifier: Modifier = Modifier, scale: ContentScale = ContentScale.Crop, alignment: Alignment = Alignment.Center, filter: ColorFilter? = null) = AsyncImage(url, null, modifier, contentScale = scale, alignment = alignment, colorFilter = filter)

/** Recuerda qué enseñó cada fila para no repetirlo en las siguientes. */
class Used {
    private val rows = HashMap<String, Set<String>>()
    fun keep(row: String, l: List<Title>) { rows[row] = l.map { it.id }.toSet() }
    fun fresh(l: List<Title>, row: String): List<Title> {
        val others = rows.filterKeys { it != row }.values.flatten().toSet(); val new = l.filter { it.id !in others }
        return (if (new.size >= 8) new else l).also { keep(row, it.take(8)) } // mejor repetir que dejar la fila casi vacía
    }
}

@Composable
fun Bar(value: Double, modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(4.dp).drawBehind {
    val r = CornerRadius(size.height / 2); drawRoundRect(Color.White.copy(alpha = 0.4f), cornerRadius = r); drawRoundRect(Color.White, size = Size(size.width * value.toFloat().coerceIn(0f, 1f), size.height), cornerRadius = r)
})
@Composable fun Spinner(modifier: Modifier = Modifier, size: Dp = 34.dp, color: Color = Color.White) {
    val t = androidx.compose.animation.core.rememberInfiniteTransition(label = "carga"); val a by t.animateFloat(0f, 360f, androidx.compose.animation.core.infiniteRepeatable(tween(900, easing = androidx.compose.animation.core.LinearEasing)), label = "giro")
    androidx.compose.foundation.Canvas(modifier.size(size)) { drawArc(color.copy(alpha = 0.9f), a, 270f, false, style = androidx.compose.ui.graphics.drawscope.Stroke(size.toPx() * 0.1f, cap = androidx.compose.ui.graphics.StrokeCap.Round), topLeft = androidx.compose.ui.geometry.Offset(size.toPx() * 0.08f, size.toPx() * 0.08f), size = Size(this.size.width * 0.84f, this.size.height * 0.84f)) }
}

