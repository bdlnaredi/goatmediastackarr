package com.bdlnaredi.goatstack.ui.screens

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.HourglassBottom
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Theaters
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.SubcomposeAsyncImage
import com.bdlnaredi.goatstack.PlayerActivity
import com.bdlnaredi.goatstack.data.Cinema
import com.bdlnaredi.goatstack.data.Gaps
import com.bdlnaredi.goatstack.data.Leaving
import com.bdlnaredi.goatstack.data.LiveTv
import com.bdlnaredi.goatstack.data.MyLimits
import com.bdlnaredi.goatstack.data.WakeInfo
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.GhostButton
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LoadView
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.Poster
import com.bdlnaredi.goatstack.ui.EmptyState
import com.bdlnaredi.goatstack.ui.SectionTitle
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

// ---------- Request limits ----------

/** "You can ask for 2 movies, 1 show this week." on Requests, when an admin set limits for this person. */
@Composable
fun LimitsNote() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val data = rememberLoad { runCatching { ctx.api.get<MyLimits>("/api/me/limits") }.getOrDefault(MyLimits(none = true)) }
    val l = data.value ?: return
    if (l.none) return
    val parts = listOfNotNull(
        l.left.all?.let { "$it more request${if (it == 1) "" else "s"}" },
        l.left.movie?.let { "$it movie${if (it == 1) "" else "s"}" },
        l.left.tv?.let { "$it show${if (it == 1) "" else "s"}" })
    if (parts.isEmpty()) return
    val per = when (l.days) { 1 -> "today"; 7 -> "this week"; else -> "in ${l.days} days" }
    val full = l.left.all == 0 || l.left.movie == 0 || l.left.tv == 0
    val frees = if (full && l.next > System.currentTimeMillis())
        " One frees up " + java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(java.util.Date(l.next)) + "." else ""
    Row(Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(g.primary.copy(alpha = 0.12f)).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.Inbox, null, tint = g.primary)
        Spacer(Modifier.width(10.dp))
        Text("You can ask for ${parts.joinToString(", ")} $per.$frees", style = MaterialTheme.typography.bodySmall, color = g.text)
    }
}

// ---------- Missing episodes ----------

/** Shows with episodes missing between ones that are there, or seasons that stop early; search for them in one go. */
@Composable
fun GapsList() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad { ctx.api.get<Gaps>("/api/gaps") }
    fun search(sid: String, ids: List<Long>, what: String) = scope.launch {
        try {
            ctx.api.send("POST", "/api/gaps/search", buildJsonObject { put("sid", sid); put("ids", JsonArray(ids.map { JsonPrimitive(it) })) })
            toast("Looking for $what")
        } catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    LoadView(data) { d ->
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (ctx.user.admin) item("auto") {
                GoatCard(Modifier.fillMaxWidth(), padding = 12.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Look for these every night", style = MaterialTheme.typography.titleSmall, color = g.text)
                            Text("Between 1 and 5 at night, up to 60 episodes.", style = MaterialTheme.typography.labelSmall, color = g.muted)
                        }
                        Switch(d.auto, { on -> scope.launch {
                            try { ctx.api.send("PUT", "/api/gaps/auto", buildJsonObject { put("auto", on) }); data.reload() } catch (e: Exception) { toast(e.message ?: "That did not work") }
                        } }, colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
                    }
                }
            }
            if (d.shows.isEmpty()) item("none") {
                EmptyState(Icons.Rounded.CheckCircle, "No gaps", "Every show has all the episodes that aired (of the seasons it follows).")
            }
            items(d.shows, key = { "${it.sid}:${it.seriesId}" }) { s ->
                GoatCard(Modifier.fillMaxWidth(), padding = 12.dp, onClick = if (s.tmdb > 0) ({ ctx.title("tv", s.tmdb) }) else null) {
                    Row {
                        Poster(s.poster, s.title, Modifier.width(52.dp), corner = 10.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(s.title + if (s.year > 0) " (${s.year})" else "", style = MaterialTheme.typography.titleSmall, color = g.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (s.ended) Text("Ended", style = MaterialTheme.typography.labelSmall, color = g.muted)
                            s.seasons.forEach { x ->
                                Text(x.text, style = MaterialTheme.typography.bodySmall, color = if (x.kind == "gap") g.warn else g.text.copy(alpha = 0.85f))
                            }
                            val ids = s.seasons.flatMap { x -> x.missing.map { it.id } }
                            if (ctx.user.can("add") || ctx.user.admin) GhostButton("Search for ${ids.size} episode${if (ids.size == 1) "" else "s"}", icon = Icons.Rounded.Search, color = g.primary,
                                modifier = Modifier.padding(top = 6.dp), onClick = { search(s.sid, ids, "${ids.size} episode${if (ids.size == 1) "" else "s"} of ${s.title}") })
                        }
                    }
                }
            }
        }
    }
}

// ---------- Leaving soon ----------

/** On Home: what the space rules will remove soon. Anyone can keep a title (it is then never removed by them). */
@Composable
fun LeavingRow() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad { runCatching { ctx.api.get<Leaving>("/api/leaving") }.getOrDefault(Leaving()) }
    val d = data.value ?: return
    if (!d.rules.on || d.list.isEmpty() || ctx.user.kids != null) return
    val now = System.currentTimeMillis()
    Column {
        SectionTitle("Leaving soon")
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            items(d.list, key = { it.key }) { x ->
                GoatCard(Modifier.width(250.dp), padding = 12.dp) {
                    Row {
                        Poster(x.poster, x.title, Modifier.width(56.dp), corner = 10.dp)
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(x.title, style = MaterialTheme.typography.titleSmall, color = g.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            val days = ((x.at - now) / 86_400_000L).coerceAtLeast(0)
                            Text(if (days == 0L) "Goes today" else "Goes in $days day${if (days == 1L) "" else "s"}", style = MaterialTheme.typography.labelSmall, color = g.warn)
                            if (x.why.isNotBlank()) Text(x.why, style = MaterialTheme.typography.labelSmall, color = g.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            GhostButton("Keep it", color = g.primary, modifier = Modifier.padding(top = 4.dp), onClick = {
                                scope.launch {
                                    try { ctx.api.send("POST", "/api/leaving/keep", buildJsonObject { put("key", x.key) }); toast("Kept: ${x.title}"); data.reload() }
                                    catch (e: Exception) { toast(e.message ?: "That did not work") }
                                }
                            })
                        }
                    }
                }
            }
        }
    }
}

// ---------- Movie night intro ----------

/** On your profile: a trailer or two (from YouTube) before a movie in the app's player. */
@Composable
fun CinemaCard() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad { runCatching { ctx.api.get<Cinema>("/api/me/cinema") }.getOrDefault(Cinema()) }
    val c = data.value ?: return
    fun save(v: Cinema) = scope.launch {
        try { ctx.api.send("PUT", "/api/me/cinema", buildJsonObject { put("on", v.on); put("count", v.count) }); data.reload(); toast("Saved") }
        catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    GoatCard(Modifier.fillMaxWidth()) {
        Text("Movie night intro", style = MaterialTheme.typography.titleSmall, color = g.text)
        Text("Before a movie in the app's player: trailers (played from YouTube) of what is coming to the library or what you have not watched yet. Skip any time.",
            style = MaterialTheme.typography.labelSmall, color = g.muted)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MenuChip(listOf("off" to "Off", "on" to "Every movie", "weekends" to "Fri to Sun"), c.on, { save(c.copy(on = it)) }, Icons.Rounded.Theaters, "When", Modifier.weight(1f))
            if (c.on != "off") MenuChip(listOf(1 to "1 trailer", 2 to "2 trailers"), c.count, { save(c.copy(count = it)) }, Icons.Rounded.Movie, "How many", Modifier.weight(1f))
        }
    }
}

// ---------- Live TV ----------

/** The channels from the lists an admin added; tap one to watch it in the app's player. */
@Composable
fun LiveTvScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val context = LocalContext.current
    val data = rememberLoad { ctx.api.get<LiveTv>("/api/livetv") }
    var q by rememberSaveable { mutableStateOf("") }
    var group by rememberSaveable { mutableStateOf("") }
    Column(Modifier.fillMaxSize()) {
        BackPage("Live TV", "Channels from your lists")
        LoadView(data) { d ->
            if (d.channels.isEmpty()) {
                EmptyState(Icons.Rounded.LiveTv, "No channels yet",
                    if (ctx.user.admin) "Add a channel list (M3U) on the website: Settings, Apps, Live TV." else "Ask an admin to add a channel list.")
                return@LoadView
            }
            val groups = d.channels.map { it.group.ifBlank { "Other" } }.distinct().sorted()
            OutlinedTextField(q, { q = it }, singleLine = true, placeholder = { Text("Find a channel") }, modifier = Modifier.padding(horizontal = 16.dp).fillMaxWidth())
            Spacer(Modifier.height(6.dp))
            if (groups.size > 1) MenuChip(listOf("" to "All groups") + groups.map { it to it }, group, { group = it }, Icons.Rounded.LiveTv, "Group", Modifier.padding(horizontal = 16.dp))
            val list = d.channels.filter { (group.isEmpty() || it.group.ifBlank { "Other" } == group) && (q.isBlank() || it.name.contains(q.trim(), true)) }
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item { Text("${list.size} channel${if (list.size == 1) "" else "s"}", style = MaterialTheme.typography.labelMedium, color = g.muted) }
                items(list.take(500), key = { it.id + it.list }) { c ->
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(g.card).clickable { PlayerActivity.live(context, c.url, c.name, c.group) }.padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(44.dp).clip(RoundedCornerShape(8.dp)).background(g.surface), contentAlignment = Alignment.Center) {
                            if (c.logo.isBlank()) Text(c.name.take(1).uppercase(), color = g.muted)
                            else SubcomposeAsyncImage(model = c.logo, contentDescription = null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize().padding(4.dp),
                                error = { Text(c.name.take(1).uppercase(), color = g.muted) })
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(c.name, style = MaterialTheme.typography.titleSmall, color = g.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            val sub = listOf(c.group, c.lang).filter { it.isNotBlank() }.joinToString(" · ")
                            if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.labelSmall, color = g.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

// ---------- Wake the server ----------

/** Wake-on-LAN: the "magic packet" (6 × 0xFF, then the network address 16 times), sent to everyone on the Wi-Fi. */
object Wol {
    fun packet(mac: String): ByteArray? {
        val hex = mac.split(':', '-').filter { it.isNotBlank() }
        if (hex.size != 6) return null
        val m = hex.map { it.toIntOrNull(16)?.toByte() ?: return null }
        return ByteArray(6) { 0xFF.toByte() } + (1..16).flatMap { m }.toByteArray()
    }

    fun send(mac: String): Boolean {
        val p = packet(mac) ?: return false
        return runCatching {
            DatagramSocket().use { s ->
                s.broadcast = true
                for (port in listOf(9, 7)) s.send(DatagramPacket(p, p.size, InetAddress.getByName("255.255.255.255"), port))
            }
            true
        }.getOrDefault(false)
    }

    private fun prefs(c: Context) = c.getSharedPreferences("wake", Context.MODE_PRIVATE)
    fun saved(c: Context): String = prefs(c).getString("mac", "").orEmpty()
    fun remember(c: Context, mac: String) = prefs(c).edit().putString("mac", mac).apply()
}

/** While signed in: remembers the server's network address, so the app can wake it when it cannot reach it. */
@Composable
fun RememberWake() {
    val ctx = LocalCtx.current
    val context = LocalContext.current
    LaunchedEffect(Unit) {
        val w = runCatching { ctx.api.get<WakeInfo>("/api/power/wake-info") }.getOrNull() ?: return@LaunchedEffect
        Wol.remember(context, if (w.on) w.mac else "")
    }
}

/** On "Can't reach your server": sends the wake signal (when the server was set up for it), then tries again. */
@Composable
fun WakeButton(retry: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val mac = remember { Wol.saved(context) }
    var note by remember { mutableStateOf("") }
    if (mac.isBlank()) return
    GhostButton("Wake the server", icon = Icons.Rounded.PowerSettingsNew, modifier = Modifier.fillMaxWidth(), onClick = {
        scope.launch {
            val ok = withContext(Dispatchers.IO) { Wol.send(mac) }
            note = if (ok) "Wake signal sent. It can take a minute to start; trying again…" else "Could not send it. Be on the same Wi-Fi as the server."
            if (ok) { kotlinx.coroutines.delay(45_000); retry() }
        }
    })
    if (note.isNotEmpty()) Text(note, style = MaterialTheme.typography.labelSmall, color = LocalGoat.current.muted, modifier = Modifier.padding(top = 6.dp))
}


// ---------- Daily screen time ----------

/** At the top of Home for a profile with screen time: how much is left today (from 30 minutes left). */
@Composable
fun ScreenTimeBanner() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val t = ctx.user.screenToday ?: return
    val left = t.left ?: return
    if (t.limit <= 0 || left > 30 || ctx.user.bedNow) return
    Row(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(g.accent.copy(alpha = 0.18f)).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.HourglassBottom, null, tint = g.accent)
        Spacer(Modifier.width(12.dp))
        Text(if (left > 0) "$left minutes of screen time left today." else "Screen time is up for today. See you tomorrow!", style = MaterialTheme.typography.bodyMedium, color = g.text)
    }
}

private val SCREEN_MINS = listOf(0, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360)
private fun minsText(m: Int) = if (m == 0) "No limit" else if (m >= 60) "${m / 60} h${if (m % 60 > 0) " ${m % 60} min" else ""}" else "$m min"

/** An admin sets a profile's screen time a day (on its profile page). */
@Composable
fun ScreenTimeCard(u: com.bdlnaredi.goatstack.data.Profile2, reload: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val s = u.screen
    fun save(v: com.bdlnaredi.goatstack.data.ScreenTime?) = scope.launch {
        try {
            ctx.api.send("PUT", "/api/users/${u.id}", buildJsonObject {
                if (v == null) put("screen", kotlinx.serialization.json.JsonNull) else put("screen", buildJsonObject { put("school", v.school); put("weekend", v.weekend) })
            }); toast("Saved"); reload()
        } catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    GoatCard(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Screen time a day", style = MaterialTheme.typography.titleSmall, color = g.text)
                Text("Counted while something plays (Plex, Jellyfin or this app). At the limit it stops with a message, until tomorrow.", style = MaterialTheme.typography.labelSmall, color = g.muted)
                u.screenToday?.takeIf { it.limit > 0 }?.let { Text("Today: ${it.used} of ${it.limit} min", style = MaterialTheme.typography.labelSmall, color = g.primary) }
            }
            Switch(s != null, { on -> save(if (on) com.bdlnaredi.goatstack.data.ScreenTime(120, 240) else null) }, colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
        }
        if (s != null) {
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MenuChip(SCREEN_MINS.map { it to "School days: ${minsText(it)}" }, s.school, { save(s.copy(school = it)) }, Icons.Rounded.HourglassBottom, "School days", Modifier.weight(1f))
                MenuChip(SCREEN_MINS.map { it to "Weekends: ${minsText(it)}" }, s.weekend, { save(s.copy(weekend = it)) }, Icons.Rounded.HourglassBottom, "Weekends", Modifier.weight(1f))
            }
        }
    }
}

// ---------- Streaming services ----------

/** On a title page: the services it streams on here, the house's own marked. */
@Composable
fun StreamingRow(type: String, id: Long) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val data = rememberLoad(type, id) { runCatching { ctx.api.get<com.bdlnaredi.goatstack.data.Streaming>("/api/wheretowatch?type=$type&id=$id") }.getOrDefault(com.bdlnaredi.goatstack.data.Streaming()) }
    val d = data.value ?: return
    if (d.services.isEmpty()) return
    Column(Modifier.padding(top = 10.dp)) {
        Text("Streams on", style = MaterialTheme.typography.labelMedium, color = g.muted)
        Spacer(Modifier.height(4.dp))
        androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            d.services.forEach { x -> Badge(x.name + if (x.name in d.mine) " (yours)" else "", if (x.name in d.mine) g.good else g.muted) }
        }
    }
}

/** In the request dialog: a note when the house already has it on a service it pays for. */
@Composable
fun StreamingNote(type: String, id: Long) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val data = rememberLoad(type, id) { runCatching { ctx.api.get<com.bdlnaredi.goatstack.data.Streaming>("/api/wheretowatch?type=$type&id=$id") }.getOrDefault(com.bdlnaredi.goatstack.data.Streaming()) }
    val d = data.value ?: return
    if (!d.ask || d.mine.isEmpty()) return
    Text("Already on ${d.mine.joinToString(", ")}, which you pay for. Request it anyway?", style = MaterialTheme.typography.bodySmall, color = g.warn,
        modifier = Modifier.padding(bottom = 10.dp).fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(g.warn.copy(alpha = 0.12f)).padding(10.dp))
}

// ---------- Monthly report ----------

/** Last month (or any kept month): added, watched, space, trackers, bonus points and electricity. Admins. */
@Composable
fun ReportScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    var month by rememberSaveable { mutableStateOf("") }
    val data = rememberLoad(month) { ctx.api.get<com.bdlnaredi.goatstack.data.MonthReport>("/api/report" + if (month.isNotEmpty()) "?month=$month" else "") }
    Column(Modifier.fillMaxSize()) {
        BackPage("Monthly report", "Added, watched, space, trackers, electricity")
        LoadView(data) { d ->
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(d.name + if (d.partial) " (so far)" else "", style = MaterialTheme.typography.titleLarge, color = g.text, modifier = Modifier.weight(1f))
                        if (d.months.size > 1) MenuChip(d.months.map { it to it }, d.key, { month = it }, Icons.Rounded.Movie, "Month")
                    }
                }
                items(d.text.split('\n').drop(1)) { line ->
                    GoatCard(Modifier.fillMaxWidth(), padding = 12.dp) { Text(line, style = MaterialTheme.typography.bodyMedium, color = g.text) }
                }
            }
        }
    }
}
