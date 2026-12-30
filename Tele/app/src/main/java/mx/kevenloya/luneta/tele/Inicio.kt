package mx.kevenloya.luneta.tele

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.tv.TvContract.WatchNextPrograms as Row
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import mx.kevenloya.luneta.tele.core.*

/** La fila "Seguir mirando" del inicio de la TV. Se usa la de Android (Watch Next), que no pide permiso a Google; algunas Google TV solo enseñan ahí las apps que Google aprobó. */
object Inicio {
    private const val GUEST = "sin"; private const val MOST = 8; private val one = Mutex()
    class Door(val profile: String?, val title: String)
    /** Lo que trae una tarjeta: de quién es y qué título. */
    fun door(i: Intent?): Door? { val u = i?.data ?: return null; if (u.scheme != "luneta" || u.host != "ver" || u.pathSegments.size != 2) return null; return Door(u.pathSegments[0].takeIf { it != GUEST }, u.pathSegments[1]) }

    private class Card(val key: String, val seen: Long, val values: ContentValues)
    private fun card(c: Context, spot: String, p: Progress): Card {
        val go = Intent(Intent.ACTION_VIEW, Uri.Builder().scheme("luneta").authority("ver").appendPath(spot).appendPath(p.title.id).build()).setClass(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val e = p.episode; val seen = p.updated.toEpochMilli(); val key = "$spot/${p.title.id}"
        return Card(key, seen, ContentValues().apply {
            put(Row.COLUMN_TYPE, if (e != null) Row.TYPE_TV_EPISODE else Row.TYPE_MOVIE); put(Row.COLUMN_WATCH_NEXT_TYPE, Row.WATCH_NEXT_TYPE_CONTINUE); put(Row.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, seen)
            put(Row.COLUMN_TITLE, p.title.name); put(Row.COLUMN_SHORT_DESCRIPTION, p.caption); put(Row.COLUMN_EPISODE_TITLE, e?.name); put(Row.COLUMN_SEASON_DISPLAY_NUMBER, e?.season?.toString()); put(Row.COLUMN_EPISODE_DISPLAY_NUMBER, e?.number?.toString())
            put(Row.COLUMN_POSTER_ART_URI, sized(p.title.background ?: e?.thumbnail ?: p.title.poster, "w780")); put(Row.COLUMN_POSTER_ART_ASPECT_RATIO, Row.ASPECT_RATIO_16_9)
            put(Row.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, (p.position * 1000).toInt()); put(Row.COLUMN_DURATION_MILLIS, (p.duration * 1000).toInt())
            put(Row.COLUMN_INTENT_URI, go.toUri(Intent.URI_INTENT_SCHEME)); put(Row.COLUMN_INTERNAL_PROVIDER_ID, key)
        })
    }
    /** Deja la fila igual que Seguir viendo del perfil que está viendo. Mientras se pregunta quién es, se queda como estaba. */
    suspend fun put(c: Context, app: AppModel) {
        val spot = app.profile?.id ?: GUEST.takeIf { app.guest }; val out = app.email == null && !app.guest; if (spot == null && !out) return
        val l = if (out || !app.homeRow) emptyList() else app.library.continueWatching.take(MOST).map { card(c, spot!!, it) }
        withContext(Dispatchers.IO) { one.withLock { try { write(c, l) } catch (e: Exception) { android.util.Log.w("Luneta", "inicio de la TV: ${e.javaClass.simpleName}") } } }
    }
    private fun write(c: Context, l: List<Card>) {
        val r = c.contentResolver; val want = l.associateBy { it.key }.toMutableMap()
        r.query(Row.CONTENT_URI, arrayOf(Row._ID, Row.COLUMN_INTERNAL_PROVIDER_ID, Row.COLUMN_BROWSABLE, Row.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS), null, null, null)?.use { q ->
            while (q.moveToNext()) {
                val at = ContentUris.withAppendedId(Row.CONTENT_URI, q.getLong(0)); val x = want.remove(q.getString(1)); val hidden = !q.isNull(2) && q.getInt(2) == 0
                // Si la quitaron desde el inicio de la TV no regresa, a menos que la vuelvan a ver
                if (x == null) r.delete(at, null, null) else if (hidden && x.seen <= q.getLong(3)) continue else if (hidden) { r.delete(at, null, null); r.insert(Row.CONTENT_URI, x.values) } else if (x.seen != q.getLong(3)) r.update(at, x.values, null, null)
            }
        }
        for (x in want.values) r.insert(Row.CONTENT_URI, x.values)
    }
}
