package com.bdlnaredi.goatstack.ui.screens

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Cast
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.DownloadForOffline
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material.icons.rounded.Tv
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.data.OfflineLink
import com.bdlnaredi.goatstack.data.Service
import com.bdlnaredi.goatstack.ui.Bar
import com.bdlnaredi.goatstack.ui.GhostButton
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LoadView
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.Poster
import com.bdlnaredi.goatstack.ui.PrimaryButton
import com.bdlnaredi.goatstack.ui.SectionTitle
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// A title on Plex or Jellyfin (/api/media/item): what it is, where the person stopped, and its seasons or episodes.
@Serializable
data class MediaSeason(val key: String = "", val title: String = "", val n: Int = 0, val left: Int? = null)
@Serializable
data class MediaEp(val key: String = "", val title: String = "", val sub: String = "", val thumb: String = "", val duration: Long = 0, val progress: Double = 0.0, val watched: Boolean = false, val spoiler: Boolean = false)
@Serializable
data class MediaNext(val key: String = "", val title: String = "", val sub: String = "")
@Serializable
data class MediaItem(val sid: String = "", val app: String = "", val appName: String = "", val key: String = "", val kind: String = "movie", val title: String = "", val sub: String = "",
    val year: Int = 0, val summary: String = "", val thumb: String = "", val duration: Long = 0, val progress: Double = 0.0, val watched: Boolean = false,
    val genres: List<String> = emptyList(), val rating: String = "", val studio: String = "", val showKey: String = "", val season: String? = null,
    val seasons: List<MediaSeason> = emptyList(), val episodes: List<MediaEp> = emptyList(), val next: MediaNext? = null, val may: Boolean = false,
    val machine: String = "", val server: String = "", val spoiler: Boolean = false)

/** Where a title opens in Plex (its web app, or the Plex app if it is set to open those links) or in Jellyfin's page. */
internal fun mediaWebLink(apiBase: String, media: Service, key: String, machine: String, server: String): String? = when {
    key.isBlank() -> null
    media.type == "plex" -> if (machine.isBlank()) null else "https://app.plex.tv/desktop/#!/server/$machine/details?key=" + java.net.URLEncoder.encode("/library/metadata/$key", "UTF-8")
    else -> {
        val b = if (media.managed || media.url.isBlank()) runCatching { java.net.URI(apiBase).let { "${it.scheme}://${it.host}:${if (media.type == "emby") 8097 else 8096}/" } }.getOrNull() else media.url.trimEnd('/') + "/"
        // Emby's pages are #!/item, Jellyfin's #/details.
        b?.let { "${it}web/index.html" + (if (media.type == "emby") "#!/item?id=$key" else "#/details?id=$key") + if (server.isNotBlank()) "&serverId=$server" else "" }
    }
}

private fun clock(s: Long): String { val h = s / 3600; val m = (s % 3600) / 60; return if (h > 0) "${h}h ${m}m" else "${m} min" }
private fun at(s: Long): String { val h = s / 3600; val m = (s % 3600) / 60; val x = s % 60; return if (h > 0) "%d:%02d:%02d".format(h, m, x) else "%d:%02d".format(m, x) }

private val SAVE_Q = listOf("480" to "480p · small", "720" to "720p", "1080" to "1080p", "orig" to "Original")

/** Asks the server for a link and lets Android's download manager save it into the app's Offline folder. */
internal suspend fun saveToPhone(context: Context, api: com.bdlnaredi.goatstack.data.Api, server: String, sid: String, key: String, title: String, sub: String, q: String) {
    val r = api.post<OfflineLink>("/api/offline", buildJsonObject { put("sid", sid); put("key", key); put("title", title); put("sub", sub); put("q", q) })
    val name = r.name.replace(Regex("[^\\w .()-]"), "_") + "." + (r.ext.ifEmpty { "mkv" })
    val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    dm.enqueue(DownloadManager.Request(Uri.parse(server.trimEnd('/') + r.url))
        .setTitle(r.name).setDescription("Saving for offline")
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_MOVIES, "GoatStack/$name"))
}

/** A title's page: Play or Resume here, save it to the phone, play it on a TV, or open it in Plex / Jellyfin.
 *  Shows list their seasons and episodes; an episode opens its own page (nothing starts playing from a list). */
@Composable
fun MediaItemScreen(sid: String, key: String, seen: Double = 0.0) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val context = LocalContext.current
    val uri = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val media = services().firstOrNull { it.id == sid }
    var season by remember(key) { mutableStateOf("") }
    // Spoiler-free: a hidden story is shown when tapped (asked for again, unhidden).
    var reveal by remember(key) { mutableStateOf(false) }
    val data = rememberLoad(sid, key, season, reveal) { ctx.api.get<MediaItem>("/api/media/item?sid=$sid&key=" + java.net.URLEncoder.encode(key, "UTF-8") + (if (season.isNotEmpty()) "&season=$season" else "") + if (reveal) "&spoil=1" else "") }
    var quality by remember { mutableStateOf("720") }
    var keepN by remember { mutableIntStateOf(2) }
    var busy by remember { mutableStateOf(false) }
    var casting by remember { mutableStateOf<CastWhat?>(null) }
    casting?.let { w -> CastDialog(w) { casting = null } }
    val appName = media?.name ?: when (media?.type) { "jellyfin" -> "Jellyfin"; "emby" -> "Emby"; else -> "Plex" }

    Column(Modifier.fillMaxSize()) {
        BackPage(data.value?.title ?: "", data.value?.appName ?: appName)
        LoadView(data) { x ->
            val playable = x.kind == "movie" || x.kind == "episode"
            val progress = if (x.progress > 0) x.progress else seen
            val resume = playable && progress > 0.01 && progress < 0.95
            val web = media?.let { mediaWebLink(ctx.api.base, it, x.key, x.machine, x.server) }
            LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item(key = "head") {
                    Row(verticalAlignment = Alignment.Top) {
                        Poster(ctx.api.mediaImage(sid, x.app, x.thumb), x.title, Modifier.width(116.dp), corner = 12.dp)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(x.title, style = MaterialTheme.typography.titleLarge, color = g.text)
                            if (x.sub.isNotBlank() && x.sub != x.year.toString()) Text(x.sub, style = MaterialTheme.typography.bodyMedium, color = g.text)
                            val meta = listOfNotNull(x.year.takeIf { it > 0 }?.toString(), x.duration.takeIf { it > 0 }?.let { clock(it) }, x.rating.ifBlank { null }, x.studio.ifBlank { null })
                            if (meta.isNotEmpty()) Text(meta.joinToString(" · "), style = MaterialTheme.typography.labelMedium, color = g.muted, modifier = Modifier.padding(top = 4.dp))
                            if (x.genres.isNotEmpty()) Text(x.genres.joinToString(", "), style = MaterialTheme.typography.labelMedium, color = g.muted)
                            if (x.watched && !resume) Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 6.dp)) {
                                Icon(Icons.Rounded.CheckCircle, null, tint = g.good, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp))
                                Text("Watched", style = MaterialTheme.typography.labelMedium, color = g.good)
                            }
                            if (resume) {
                                Spacer(Modifier.height(8.dp)); Bar(progress.toFloat(), height = 4.dp)
                                if (x.duration > 0) Text("${clock((x.duration * (1 - progress)).toLong())} left", style = MaterialTheme.typography.labelSmall, color = g.muted, modifier = Modifier.padding(top = 4.dp))
                            }
                        }
                    }
                }
                item(key = "actions") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (!x.may) Text("Playing and saving in the app are not available for this title on your profile.", style = MaterialTheme.typography.bodySmall, color = g.muted)
                        if (x.may && playable) {
                            PrimaryButton(if (resume && x.duration > 0) "Resume from ${at((x.duration * progress).toLong())}" else if (resume) "Resume" else "Play", icon = Icons.Rounded.PlayArrow, modifier = Modifier.fillMaxWidth(),
                                onClick = { com.bdlnaredi.goatstack.PlayerActivity.stream(context, sid, x.key, x.title, x.sub, if (resume) progress else 0.0) })
                            if (resume) GhostButton("Play from the start", icon = Icons.Rounded.Replay, modifier = Modifier.fillMaxWidth(),
                                onClick = { com.bdlnaredi.goatstack.PlayerActivity.stream(context, sid, x.key, x.title, x.sub, 0.0) })
                        }
                        val nx = x.next
                        if (x.may && !playable && nx != null) PrimaryButton("Play ${nx.sub.substringBefore(' ')}", icon = Icons.Rounded.PlayArrow, modifier = Modifier.fillMaxWidth(),
                            onClick = { com.bdlnaredi.goatstack.PlayerActivity.stream(context, sid, nx.key, nx.title, nx.sub) })
                        if (x.may && playable) GhostButton("Play on a TV", icon = Icons.Rounded.Cast, modifier = Modifier.fillMaxWidth(), onClick = {
                            casting = CastWhat(x.title, x.sub) {
                                val r = ctx.api.post<OfflineLink>("/api/offline", buildJsonObject { put("sid", sid); put("key", x.key); put("title", x.title); put("sub", x.sub); put("q", if (quality == "orig") "1080" else quality) })
                                ctx.app.server.trimEnd('/') + r.url
                            }
                        })
                        if (web != null) GhostButton("Open in $appName", icon = Icons.AutoMirrored.Rounded.OpenInNew, modifier = Modifier.fillMaxWidth(), onClick = { runCatching { uri.openUri(web) } })
                        if (x.kind != "show" && x.showKey.isNotBlank()) GhostButton("All episodes of ${x.title}", icon = Icons.Rounded.Tv, modifier = Modifier.fillMaxWidth(), onClick = { ctx.go("media/$sid/${x.showKey}") })
                    }
                }
                // Offline: this movie or episode, or the next episodes of a show kept on the phone.
                if (x.may) item(key = "offline") {
                    GoatCard(Modifier.fillMaxWidth(), padding = 14.dp) {
                        Text(if (playable) "Save to this phone" else "Keep the next episodes on this phone", style = MaterialTheme.typography.titleSmall, color = g.text)
                        Spacer(Modifier.height(6.dp))
                        if (!playable) Chips(listOf("1" to "1 episode", "2" to "2 episodes", "3" to "3 episodes", "5" to "5 episodes"), keepN.toString()) { keepN = it.toInt() }
                        Chips(if (playable) SAVE_Q else SAVE_Q.filter { it.first != "orig" }, quality) { quality = it }
                        Text(when {
                            !playable -> "Saved over Wi-Fi, a few times a day. Ones you have watched are deleted from this phone."
                            quality == "orig" -> "The file as it is on the server: best picture, but large."
                            else -> "Made smaller by $appName while it downloads. About ${mbPerHour(quality)} an hour."
                        }, style = MaterialTheme.typography.labelSmall, color = g.muted, modifier = Modifier.padding(vertical = 6.dp))
                        PrimaryButton(if (busy) "Starting…" else if (playable) "Save to this phone" else "Keep them on this phone", icon = Icons.Rounded.DownloadForOffline, enabled = !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                            if (!playable) {
                                com.bdlnaredi.goatstack.OfflineSync.add(context, com.bdlnaredi.goatstack.SyncShow(sid, x.showKey.ifBlank { x.key }, x.title, keepN, if (quality == "orig") "720" else quality))
                                toast("Kept. The next ones are saved over Wi-Fi.")
                            } else {
                                busy = true
                                scope.launch {
                                    try { saveToPhone(context, ctx.api, ctx.app.server, sid, x.key, x.title, x.sub, quality); toast("Saving. It shows in your notifications, and in Offline when done.") }
                                    catch (e: Exception) { toast(e.message ?: "That did not work") }
                                    busy = false
                                }
                            }
                        })
                    }
                }
                if (x.summary.isNotBlank()) item(key = "sum") { Text(x.summary, style = MaterialTheme.typography.bodyMedium, color = g.text) }
                if (x.spoiler) item(key = "spoil") {
                    Text("Story hidden (spoiler-free). Tap to show it.", style = MaterialTheme.typography.bodyMedium, color = g.muted,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(g.muted.copy(alpha = 0.12f)).clickable { reveal = true }.padding(12.dp))
                }
                if (x.seasons.isNotEmpty()) {
                    item(key = "seasons") {
                        Column {
                            SectionTitle("Episodes", Modifier.padding(top = 4.dp))
                            Chips(x.seasons.map { it.key to it.title + if (it.left != null && it.left > 0) " · ${it.left} new" else "" }, x.season ?: "") { season = it }
                        }
                    }
                }
                // An episode opens its own page, where it is played or saved.
                items(x.episodes, key = { "ep:" + it.key }) { e ->
                    GoatCard(Modifier.fillMaxWidth(), onClick = { ctx.go("media/$sid/${e.key}?at=${e.progress}") }, padding = 12.dp) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(e.sub, style = MaterialTheme.typography.bodyMedium, color = g.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                if (e.duration > 0) Text(clock(e.duration), style = MaterialTheme.typography.labelSmall, color = g.muted)
                                if (e.progress > 0.01 && e.progress < 0.95) { Spacer(Modifier.height(4.dp)); Bar(e.progress.toFloat(), height = 3.dp) }
                            }
                            if (e.watched) Icon(Icons.Rounded.CheckCircle, "Watched", tint = g.good, modifier = Modifier.size(20.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Chips(opts: List<Pair<String, String>>, sel: String, pick: (String) -> Unit) {
    val g = LocalGoat.current
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        opts.forEach { (v, l) ->
            FilterChip(selected = sel == v, onClick = { pick(v) }, label = { Text(l) },
                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = g.primary, selectedLabelColor = g.onPrimary))
        }
    }
}
