package com.bdlnaredi.goatstack.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.SwapVert
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Sell
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.data.QbList
import com.bdlnaredi.goatstack.data.QbCategory
import com.bdlnaredi.goatstack.data.QbMeta
import com.bdlnaredi.goatstack.data.SabQueue
import com.bdlnaredi.goatstack.data.Torrent
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.Bar
import com.bdlnaredi.goatstack.ui.ChoiceRow
import com.bdlnaredi.goatstack.ui.EmptyState
import com.bdlnaredi.goatstack.ui.Format
import com.bdlnaredi.goatstack.ui.GhostButton
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LoadView
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.PageTitle
import com.bdlnaredi.goatstack.ui.StatTile
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

val TORRENT_CLIENTS = listOf("qbittorrent", "rutorrent", "deluge", "transmission")
/** SABnzbd, and NZBGet (the server answers for it the same way). */
val USENET_CLIENTS = listOf("sabnzbd", "nzbget")
/** Media servers the app plays from: Jellyfin and Emby answer the same way. */
val JF_TYPES = listOf("jellyfin", "emby")

private val FILTERS = listOf("active" to "Active", "all" to "All", "done" to "Finished", "paused" to "Paused")

@Composable
fun DownloadsScreen() {
    val svcs = services()
    // Torrents from qBittorrent, ruTorrent or Deluge: the server answers the same way for all three.
    val qbs = svcs.filter { it.type in TORRENT_CLIENTS }
    val sabs = svcs.filter { it.type in USENET_CLIENTS }
    val kinds = buildList { qbs.forEach { add(it.id to it.name) }; sabs.forEach { add(it.id to it.name) } }
    var sel by rememberSaveable { mutableStateOf(kinds.firstOrNull()?.first ?: "") }
    // Picked in the side menu: that download app.
    val want by com.bdlnaredi.goatstack.ui.LocalCtx.current.app.openService.collectAsStateWithLifecycle()
    val app = com.bdlnaredi.goatstack.ui.LocalCtx.current.app
    androidx.compose.runtime.LaunchedEffect(want, kinds) { want?.let { id -> if (kinds.any { it.first == id }) { sel = id; app.openService.value = null } } }
    val cur = svcs.firstOrNull { it.id == sel } ?: svcs.firstOrNull { it.type in TORRENT_CLIENTS || it.type in USENET_CLIENTS }
    val g = LocalGoat.current

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        PageTitle("Downloads", cur?.name, menu = true)
        if (cur == null) { EmptyState(Icons.Rounded.Download, "No download apps", "Your profile has no qBittorrent, ruTorrent, Deluge or SABnzbd to show."); return@Column }
        if (kinds.size > 1) { ChoiceRow(kinds, cur.id, { sel = it }); Spacer(Modifier.height(8.dp)) }
        // Torrents show it inside their list (with the speeds now), so it scrolls away with the rest of the top.
        if (cur.type in TORRENT_CLIENTS) Torrents(cur.id, cur.type == "qbittorrent") else { TrafficCard(); Usenet(cur.id) }
    }
}

/** How many GB came in and went out: today and this week, and the last 7 days as bars when tapped.
 *  With [live] (down, up in bytes a second) the speeds right now are on top, so one card shows both. */
@Composable
private fun TrafficCard(live: Pair<Long, Long>? = null) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    // Above the speeds: what is on its way to the library (searching, downloading, importing, stuck, missing).
    PipelineCard(Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
    var open by rememberSaveable { mutableStateOf(false) }
    val data = rememberLoad("traffic") { runCatching { ctx.api.get<com.bdlnaredi.goatstack.data.Traffic>("/api/traffic?days=7") }.getOrNull() }
    val t = data.value?.takeIf { it.days.isNotEmpty() }
    if (t == null) { if (live != null) LiveSpeeds(live); return }
    fun gb(b: Long): String { val v = b / 1e9; return if (v >= 100) "${v.toInt()} GB" else if (v >= 10) "%.1f GB".format(v) else if (v >= 0.01) "%.2f GB".format(v) else if (b > 0) "${maxOf(1, (b / 1e6).toInt())} MB" else "0 GB" }
    val today = t.days.last()
    GoatCard(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = if (live == null) 8.dp else 0.dp), padding = 12.dp, onClick = { open = !open }) {
        if (live != null) {
            LiveRow(live)
            Spacer(Modifier.height(6.dp))
        }
        val plan = t.plan
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Today ↓ ${gb(today.dl + today.usenet)} ↑ ${gb(today.ul)}", style = MaterialTheme.typography.labelMedium, color = g.muted, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("Week ↓ ${gb(t.total.dl)} ↑ ${gb(t.total.ul)}", style = MaterialTheme.typography.labelMedium, color = g.muted, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Icon(if (open) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, if (open) "Hide the days" else "Show each day", tint = g.muted, modifier = Modifier.size(20.dp))
        }
        // The data plan's month: since it renewed (or was reset), with Reset for admins.
        val day = { k: String -> runCatching { java.time.LocalDate.parse(k).format(java.time.format.DateTimeFormatter.ofPattern("d MMM")) }.getOrDefault(k) }
        if (plan != null) Text("Plan since ${day(plan.from)} ↓ ${gb(plan.dl)} ↑ ${gb(plan.ul)} · renews ${day(plan.renews)}", style = MaterialTheme.typography.labelMedium, color = g.text,
            modifier = Modifier.padding(top = 4.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (open && ctx.user.admin) {
            var asking by remember { mutableStateOf(false) }
            val scope = rememberCoroutineScope()
            val toast = toaster()
            Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(if (plan == null) "Monthly data plan? Reset on the day it starts." else "Reset when the plan starts again early, or on a new day.",
                    style = MaterialTheme.typography.labelSmall, color = g.muted, modifier = Modifier.weight(1f))
                androidx.compose.material3.TextButton(onClick = { asking = true }) {
                    Icon(Icons.Rounded.Refresh, null, tint = g.primary, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp))
                    Text(if (plan == null) "Start plan" else "Reset", color = g.primary)
                }
            }
            if (asking) androidx.compose.material3.AlertDialog(onDismissRequest = { asking = false },
                title = { Text("Reset the data plan?") },
                text = { Text("Its month is counted from now on, and starts again on this day every month.") },
                confirmButton = { androidx.compose.material3.TextButton(onClick = {
                    asking = false
                    scope.launch {
                        try { ctx.api.send("POST", "/api/traffic/plan", buildJsonObject { put("reset", true) }); toast("Data plan reset"); data.reload() }
                        catch (e: Exception) { toast(e.message ?: "That did not work") }
                    }
                }) { Text("Reset") } },
                dismissButton = { androidx.compose.material3.TextButton(onClick = { asking = false }) { Text("Cancel") } })
        }
        if (open) {
            Spacer(Modifier.height(10.dp))
            val mx = maxOf(1L, t.days.maxOf { maxOf(it.dl + it.usenet, it.ul) })
            Row(Modifier.fillMaxWidth().height(110.dp), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.Bottom) {
                t.days.forEach { d ->
                    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        androidx.compose.foundation.layout.Box(Modifier.width(9.dp).height((100f * (d.dl + d.usenet) / mx).coerceAtLeast(if (d.dl + d.usenet > 0) 2f else 0f).dp)
                            .clip(RoundedCornerShape(3.dp)).background(g.primary))
                        androidx.compose.foundation.layout.Box(Modifier.width(9.dp).height((100f * d.ul / mx).coerceAtLeast(if (d.ul > 0) 2f else 0f).dp)
                            .clip(RoundedCornerShape(3.dp)).background(g.good))
                    }
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                t.days.forEachIndexed { i, d ->
                    val day = runCatching { java.time.LocalDate.parse(d.date).dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.getDefault()) }.getOrDefault("")
                    Text(if (i == t.days.size - 1) "Today" else day, style = MaterialTheme.typography.labelSmall, color = g.muted)
                }
            }
            Spacer(Modifier.height(8.dp))
            t.days.reversed().forEach { d ->
                Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
                    Text(runCatching { java.time.LocalDate.parse(d.date).format(java.time.format.DateTimeFormatter.ofPattern("EEE d MMM")) }.getOrDefault(d.date), style = MaterialTheme.typography.bodySmall, color = g.text, modifier = Modifier.weight(1f))
                    Text("↓ ${gb(d.dl + d.usenet)}", style = MaterialTheme.typography.bodySmall, color = g.primary, modifier = Modifier.width(90.dp))
                    Text("↑ ${gb(d.ul)}", style = MaterialTheme.typography.bodySmall, color = g.good, modifier = Modifier.width(80.dp))
                }
            }
        }
    }
}

/** The speeds right now, on one line: ↓ in, ↑ out. */
@Composable
private fun LiveRow(live: Pair<Long, Long>) {
    val g = LocalGoat.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.ArrowDownward, "Down", tint = g.primary, modifier = Modifier.size(18.dp))
        Text(Format.speed(live.first), style = MaterialTheme.typography.titleMedium, color = g.text, modifier = Modifier.weight(1f).padding(start = 4.dp), maxLines = 1)
        Icon(Icons.Rounded.ArrowUpward, "Up", tint = g.accent, modifier = Modifier.size(18.dp))
        Text(Format.speed(live.second), style = MaterialTheme.typography.titleMedium, color = g.text, modifier = Modifier.weight(1f).padding(start = 4.dp), maxLines = 1)
    }
}

@Composable
private fun LiveSpeeds(live: Pair<Long, Long>) {
    GoatCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp), padding = 12.dp) { LiveRow(live) }
}

/** A small chip that shows what is picked and opens the choices as a menu: one line instead of a whole row of chips. */
@Composable
internal fun <T> MenuChip(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, modifier: Modifier = Modifier) {
    val g = LocalGoat.current
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        Row(Modifier.clip(RoundedCornerShape(50)).background(g.card).clickable { open = true }.padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, null, tint = g.muted, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text(options.firstOrNull { it.first == selected }?.second ?: label, style = MaterialTheme.typography.labelLarge, color = g.text, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false))
            Icon(Icons.Rounded.ExpandMore, label, tint = g.muted, modifier = Modifier.size(18.dp))
        }
        DropdownMenu(open, { open = false }) {
            options.forEach { (v, l) ->
                DropdownMenuItem(text = { Text(l, color = if (v == selected) g.primary else g.text) }, onClick = { open = false; onSelect(v) })
            }
        }
    }
}

/** Asks again every [ms] while the screen is open, keeping what is shown until the new answer arrives. */
@Composable
fun AutoRefresh(ms: Long, reload: () -> Unit) {
    LaunchedEffect(ms) { if (!com.bdlnaredi.goatstack.ui.Tuning.still) while (true) { delay(ms); reload() } }
}

private val DL_SORTS = listOf("added" to "Newest", "status" to "Active first", "dl" to "Down speed", "ul" to "Up speed", "eta" to "Time left", "progress" to "Progress",
    "seeds" to "Seeders", "peers" to "Peers", "ratio" to "Ratio", "size" to "Size", "name" to "Name")

/** Biggest (or soonest) first; finished ones and ones with no estimate go last for time left. */
private fun dlComparator(sort: String): Comparator<Torrent> {
    val newest = compareByDescending<Torrent> { it.added }
    fun eta(t: Torrent) = if (t.done || t.eta <= 0 || t.eta >= 8640000) Long.MAX_VALUE else t.eta
    fun rank(t: Torrent) = when { !t.paused && !t.done -> 0; !t.paused && t.upspeed > 0 -> 1; !t.paused -> 2; else -> 3 }
    return when (sort) {
        "status" -> compareBy<Torrent> { rank(it) }.then(newest)
        "dl" -> compareByDescending<Torrent> { it.dlspeed }.then(newest)
        "ul" -> compareByDescending<Torrent> { it.upspeed }.then(newest)
        "eta" -> compareBy<Torrent> { eta(it) }.thenByDescending { it.dlspeed }
        "progress" -> compareByDescending<Torrent> { it.progress }.then(newest)
        "seeds" -> compareByDescending<Torrent> { it.seeds }.then(newest)
        "peers" -> compareByDescending<Torrent> { it.peers }.then(newest)
        "ratio" -> compareByDescending<Torrent> { it.ratio }.then(newest)
        "size" -> compareByDescending<Torrent> { it.size }.then(newest)
        "name" -> compareBy(String.CASE_INSENSITIVE_ORDER) { it.name }
        else -> newest
    }
}

@Composable
private fun Torrents(sid: String, qbit: Boolean = true) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var filter by rememberSaveable { mutableStateOf("active") }
    var deleting by remember { mutableStateOf<Torrent?>(null) }
    var early by remember { mutableStateOf<Triple<Torrent, Boolean, String>?>(null) }
    var withFiles by remember { mutableStateOf(false) }
    // The Remove dialog's other choices: off Sonarr's/Radarr's queue, blocklist the release, search for another.
    var withArr by remember { mutableStateOf(true) }
    var withBlock by remember { mutableStateOf(false) }
    var withSearch by remember { mutableStateOf(false) }
    var cat by rememberSaveable { mutableStateOf<String?>(null) }
    var trk by rememberSaveable { mutableStateOf<String?>(null) }
    var managing by remember { mutableStateOf(false) }
    var limits by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    var moving by remember { mutableStateOf<Torrent?>(null) }
    var importing by remember { mutableStateOf<Torrent?>(null) }
    importing?.let { t -> ImportDialog(sid, t.hash, t.name) { importing = null } }
    val data = rememberLoad(sid) { ctx.api.get<QbList>("/api/qb/$sid/list") }
    val meta = rememberLoad(sid) { ctx.api.get<QbMeta>("/api/qb/$sid/meta") }
    AutoRefresh(ctx.prefs.refreshMs) { data.reload() }
    val canControl = ctx.user.can("control")
    val cats = meta.value?.categories.orEmpty()
    val sp = androidx.compose.ui.platform.LocalContext.current.getSharedPreferences("downloads", android.content.Context.MODE_PRIVATE)
    var sort by remember { mutableStateOf(sp.getString("sort", "added")?.takeIf { k -> DL_SORTS.any { it.first == k } } ?: "added") }
    var rev by remember { mutableStateOf(sp.getBoolean("rev", false)) }

    fun act(action: String, hashes: Any, ok: String, files: Boolean = false, force: Boolean = false, arr: Boolean = false, block: Boolean = false, search: Boolean = false) {
        scope.launch {
            try {
                val binned = ctx.api.sendBinned("POST", "/api/qb/$sid/act", buildJsonObject {
                    put("action", action); if (hashes is String) put("hashes", hashes) else put("hash", (hashes as Torrent).hash)
                    if (files) put("files", true); if (force) put("force", true)
                    if (arr) put("arr", true); if (block) put("block", true); if (search) put("search", true)
                })
                toast(if (binned) "$ok · in the recycle bin, to put back" else ok)
            } catch (e: com.bdlnaredi.goatstack.data.ApiError) {
                // Not seeded long enough for its tracker yet: asked again (removing now can be a hit and run).
                if (e.code == 409 && action == "delete" && hashes is Torrent) early = Triple(hashes, files, e.message ?: "")
                else toast(e.message ?: "That did not work")
            } catch (e: Exception) { toast(e.message ?: "That did not work") }
        }
    }

    LoadView(data) { q ->
        // Trackers the torrents come from, most torrents first ("" = not looked up yet).
        val trackers = q.torrents.groupingBy { it.tracker }.eachCount().entries.sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
        val trkOk = trk == null || trackers.any { it.key == trk }
        val list = q.torrents.filter { cat == null || it.category == cat }.filter { !trkOk || trk == null || it.tracker == trk }.filter {
            when (filter) {
                "active" -> !it.paused && (!it.done || it.dlspeed > 0 || it.upspeed > 0)
                "done" -> it.done
                "paused" -> it.paused
                else -> true
            }
        }.sortedWith(dlComparator(sort)).let { if (rev) it.reversed() else it }
        var tools by remember { mutableStateOf(false) }
        // Everything above the downloads scrolls away with them, so a full screen of downloads is one swipe away.
        LazyColumn(contentPadding = PaddingValues(top = 0.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item(key = "speeds") { TrafficCard(live = q.dl to q.ul) }
            item(key = "filters") { ChoiceRow(FILTERS, filter, { filter = it }) }
            if (trackers.any { it.key.isNotEmpty() }) item(key = "trackers") {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                    MenuChip(listOf<Pair<String?, String>>(null to "Every tracker") + trackers.map { (h, n) -> h to (if (h.isEmpty()) "Not known yet" else h) + " ($n)" },
                        if (trkOk) trk else null, { trk = it }, Icons.Rounded.Dns, "Tracker", Modifier.weight(1f, fill = false))
                }
            }
            item(key = "tools") {
                // Category, order and the actions on one line; the actions for all of them are in the ⋮ menu.
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (cats.isNotEmpty()) MenuChip(listOf<Pair<String?, String>>(null to "Every category") + cats.map { it.name to it.name } + listOf("" to "No category"), cat, { cat = it }, Icons.Rounded.Folder, "Category", Modifier.weight(1f, fill = false))
                        MenuChip(DL_SORTS, sort, { sort = it; sp.edit().putString("sort", it).apply() }, Icons.Rounded.FilterList, "Order", Modifier.weight(1f, fill = false))
                        IconButton(onClick = { rev = !rev; sp.edit().putBoolean("rev", rev).apply() }, modifier = Modifier.size(40.dp)) { Icon(Icons.Rounded.SwapVert, if (rev) "Order: reversed" else "Reverse the order", tint = if (rev) g.primary else g.muted) }
                    }
                    if (ctx.user.can("add")) IconButton(onClick = { adding = true }, modifier = Modifier.size(40.dp)) { Icon(Icons.Rounded.Add, "Add a link", tint = g.primary) }
                    if (canControl || (ctx.user.admin && qbit)) Box {
                        IconButton(onClick = { tools = true }, modifier = Modifier.size(40.dp)) { Icon(Icons.Rounded.MoreVert, "More download actions", tint = g.text) }
                        DropdownMenu(tools, { tools = false }) {
                            if (canControl) {
                                DropdownMenuItem(text = { Text("Pause all") }, leadingIcon = { Icon(Icons.Rounded.Pause, null) }, onClick = { tools = false; act("pause", "all", "Paused everything") })
                                DropdownMenuItem(text = { Text("Resume all") }, leadingIcon = { Icon(Icons.Rounded.PlayArrow, null) }, onClick = { tools = false; act("resume", "all", "Resumed everything") })
                            }
                            // ruTorrent and Deluge make their labels themselves when one is first used; managing them is qBittorrent's.
                            if (ctx.user.admin && qbit) {
                                DropdownMenuItem(text = { Text("Categories and tags") }, leadingIcon = { Icon(Icons.Rounded.Folder, null) }, onClick = { tools = false; managing = true })
                                DropdownMenuItem(text = { Text("Speed limits") }, leadingIcon = { Icon(Icons.Rounded.Speed, null) }, onClick = { tools = false; limits = true })
                            }
                        }
                    }
                }
            }
            if (list.isEmpty()) item(key = "empty") { EmptyState(Icons.Rounded.Download, "Nothing here", if (filter == "active") "No downloads are running right now." else "No downloads match.") }
            items(list, key = { it.hash }) { t ->
                var menu by remember { mutableStateOf(false) }
                // Tapping the download opens its actions (category, pause, remove…), not only the small button.
                GoatCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp).then(if (canControl) Modifier.clickable { menu = true } else Modifier), padding = 14.dp) {
                    Row(verticalAlignment = Alignment.Top) {
                        Column(Modifier.weight(1f)) {
                            Text(t.name, style = MaterialTheme.typography.bodyMedium, color = g.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Spacer(Modifier.height(6.dp))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                val st = Format.torrentState(t.state)
                                Badge(st, when (st) { "Downloading" -> g.primary; "Seeding", "Finished" -> g.good; "Problem" -> g.bad; else -> g.muted })
                                if (t.category.isNotEmpty()) Badge(t.category, g.accent, if (canControl) Modifier.clickable { moving = t } else Modifier)
                                else if (canControl && cats.isNotEmpty()) Badge("+ Category", g.muted, Modifier.clickable { moving = t })
                                if (t.tracker.isNotEmpty()) Text(t.tracker, style = MaterialTheme.typography.labelSmall, color = g.muted, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.clickable { trk = t.tracker })
                            }
                        }
                        if (canControl) Row {
                            IconButton(onClick = { act(if (t.paused) "resume" else "pause", t, if (t.paused) "Resumed" else "Paused") }) { Icon(if (t.paused) Icons.Rounded.PlayArrow else Icons.Rounded.Pause, if (t.paused) "Resume" else "Pause", tint = g.text) }
                            Box {
                                IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, "More actions", tint = g.text) }
                                DropdownMenu(menu, { menu = false }) {
                                    DropdownMenuItem(text = { Text(if (t.paused) "Resume" else "Pause") }, leadingIcon = { Icon(if (t.paused) Icons.Rounded.PlayArrow else Icons.Rounded.Pause, null) },
                                        onClick = { menu = false; act(if (t.paused) "resume" else "pause", t, if (t.paused) "Resumed" else "Paused") })
                                    DropdownMenuItem(text = { Text("Force start") }, leadingIcon = { Icon(Icons.Rounded.Bolt, null) }, onClick = { menu = false; act("force", t, "Started") })
                                    DropdownMenuItem(text = { Text("Check files") }, leadingIcon = { Icon(Icons.Rounded.Refresh, null) }, onClick = { menu = false; act("recheck", t, "Checking") })
                                    DropdownMenuItem(text = { Text("Category…") }, leadingIcon = { Icon(Icons.Rounded.Folder, null) }, onClick = { menu = false; moving = t })
                                    if (ctx.user.admin && qbit && t.done) DropdownMenuItem(text = { Text("Import to library") }, leadingIcon = { Icon(Icons.Rounded.Download, null) }, onClick = { menu = false; importing = t })
                                    if (ctx.user.can("remove")) DropdownMenuItem(text = { Text("Remove", color = g.bad) }, leadingIcon = { Icon(Icons.Rounded.Delete, null, tint = g.bad) },
                                        onClick = { menu = false; withFiles = false; if (ctx.prefs.confirmRemove) deleting = t else act("delete", t, "Removed") })
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Bar(t.progress.toFloat(), color = if (t.done) g.good else g.primary)
                    Spacer(Modifier.height(6.dp))
                    Text(buildList {
                        add(Format.percent(t.progress)); add(Format.bytes(t.size))
                        if (t.dlspeed > 0) add("↓ " + Format.speed(t.dlspeed))
                        if (t.upspeed > 0) add("↑ " + Format.speed(t.upspeed))
                        if (!t.done && !t.paused) add(Format.eta(t.eta) + " left")
                        if (t.done) add("ratio %.2f".format(t.ratio))
                    }.joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = g.muted)
                }
            }
        }
    }
    if (limits) SpeedLimitsDialog(sid, cats.map { it.name }) { limits = false }
    if (managing) CategoriesDialog(sid, meta.value ?: QbMeta(), onChanged = { meta.reload() }) { managing = false }
    if (adding) AddLinkDialog(sid, cats) { ok -> adding = false; if (ok) data.reload() }
    moving?.let { t ->
        PickCategory(t.category, cats, onPick = { c -> moving = null; scope.launch {
            try { ctx.api.send("POST", "/api/qb/$sid/act", buildJsonObject { put("action", "category"); put("hash", t.hash); put("value", c) }); toast(if (c.isEmpty()) "Category removed" else "Moved to $c"); data.reload() }
            catch (e: Exception) { toast(e.message ?: "That did not work") }
        } }, onClose = { moving = null })
    }
    early?.let { (t, files, why) ->
        Confirm("Not seeded long enough yet", "$why. Removing it now can count as a hit and run, which trackers warn or ban for.\n\n${t.name}", "Remove anyway", danger = true,
            onYes = { early = null; act("delete", t, "Removed", files = files, force = true) }, onNo = { early = null; toast("Kept, so it can finish seeding") })
    }
    deleting?.let { t ->
        Confirm("Remove this download?", t.name, "Remove", danger = true,
            extra = {
                CheckLine("Also delete the downloaded files", withFiles, danger = true) { withFiles = it }
                CheckLine("Also remove from Sonarr / Radarr", withArr) { withArr = it; if (!it) { withBlock = false; withSearch = false } }
                CheckLine("Blocklist this release", withBlock) { withBlock = it; if (it) withArr = true }
                CheckLine("Search for another", withSearch) { withSearch = it; if (it) withArr = true }
            },
            onYes = { deleting = null; act("delete", t, if (withBlock || withSearch) "Removed · Sonarr/Radarr will look for another" else "Removed", files = withFiles, arr = withArr, block = withBlock, search = withSearch) }, onNo = { deleting = null })
    }
}

@Composable
private fun Usenet(sid: String) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad(sid) { ctx.api.get<SabQueue>("/api/sab/$sid/queue") }
    AutoRefresh(3000) { data.reload() }
    LoadView(data) { q ->
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatTile("Speed", Format.speed(q.speed.toLong()), Modifier.weight(1f), Icons.Rounded.ArrowDownward)
            StatTile("Left", q.left ?: "–", Modifier.weight(1f), tint = g.accent)
            StatTile("Time", q.timeleft ?: "–", Modifier.weight(1f), tint = g.good)
        }
        if (ctx.user.can("control")) {
            Spacer(Modifier.height(10.dp))
            GhostButton(if (q.paused) "Resume usenet" else "Pause usenet", icon = if (q.paused) Icons.Rounded.PlayArrow else Icons.Rounded.Pause,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp), onClick = {
                    scope.launch {
                        try { ctx.api.send("POST", "/api/sab/$sid/act", buildJsonObject { put("op", if (q.paused) "resume" else "pause") }); toast(if (q.paused) "Resumed" else "Paused") }
                        catch (e: Exception) { toast(e.message ?: "That did not work") }
                    }
                })
        }
        if (q.jobs.isEmpty()) EmptyState(Icons.Rounded.Download, "The queue is empty", "Nothing is downloading from usenet right now.")
        else LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(q.jobs) { j ->
                GoatCard(Modifier.fillMaxWidth(), padding = 14.dp) {
                    Text(j.name, style = MaterialTheme.typography.bodyMedium, color = g.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Spacer(Modifier.height(8.dp))
                    Bar((j.pct / 100).toFloat(), color = g.accent)
                    Spacer(Modifier.height(6.dp))
                    Text(listOfNotNull("${j.pct.toInt()}%", j.size, j.left?.let { "$it left" }).joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = g.muted)
                }
            }
        }
    }
}


/** Categories (each with its own folder) and tags in qBittorrent. Admins only, same as on the web page. */
@Composable
private fun CategoriesDialog(sid: String, meta: QbMeta, onChanged: () -> Unit, onClose: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var folder by remember { mutableStateOf("") }
    var tag by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // What is shown, updated right away so a new category appears without waiting for qBittorrent to be asked again.
    val cats = remember(meta) { androidx.compose.runtime.mutableStateListOf<QbCategory>().apply { addAll(meta.categories) } }
    val tags = remember(meta) { androidx.compose.runtime.mutableStateListOf<String>().apply { addAll(meta.tags) } }

    fun post(kind: String, op: String, n: String, path: String = "", done: () -> Unit) {
        busy = true; error = null
        scope.launch {
            try {
                ctx.api.send("POST", "/api/qb/$sid/$kind", buildJsonObject { put("op", op); put("name", n); if (path.isNotBlank()) put("path", path) })
                done(); onChanged()
            } catch (e: Exception) { error = e.message ?: "That did not work" }
            busy = false
        }
    }

    androidx.compose.material3.AlertDialog(
        onDismissRequest = onClose, containerColor = g.surface,
        title = { Text("Categories and tags") },
        text = {
            Column(Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState())) {
                Text("A category keeps downloads apart and can save them to their own folder.", style = MaterialTheme.typography.bodySmall, color = g.muted)
                Spacer(Modifier.height(10.dp))
                if (cats.isEmpty()) Text("No categories yet.", color = g.muted)
                cats.forEach { c ->
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Icon(Icons.Rounded.Folder, null, tint = g.primary, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text(c.name, style = MaterialTheme.typography.bodyMedium, color = g.text)
                            Text(c.path.ifBlank { "Default folder" }, style = MaterialTheme.typography.labelSmall, color = g.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        IconButton(enabled = !busy, onClick = { post("cat", "remove", c.name) { cats.remove(c) } }) { Icon(Icons.Rounded.Close, "Remove ${c.name}", tint = g.muted) }
                    }
                }
                Spacer(Modifier.height(8.dp))
                GoatField(name, { name = it }, "New category", Icons.Rounded.Folder)
                Spacer(Modifier.height(6.dp))
                GoatField(folder, { folder = it }, "Its folder (optional)", Icons.Rounded.Folder, ime = androidx.compose.ui.text.input.ImeAction.Done)
                Spacer(Modifier.height(8.dp))
                GhostButton(if (busy) "Saving…" else "Add category", icon = Icons.Rounded.Add, enabled = !busy && name.isNotBlank(), modifier = Modifier.fillMaxWidth(), onClick = {
                    val n = name.trim(); val f = folder.trim()
                    post("cat", "create", n, f) { cats.add(QbCategory(n, f)); name = ""; folder = "" }
                })
                Spacer(Modifier.height(16.dp))
                Text("Tags", style = MaterialTheme.typography.titleSmall, color = g.text)
                Spacer(Modifier.height(6.dp))
                if (tags.isEmpty()) Text("No tags yet.", color = g.muted)
                androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    tags.forEach { t ->
                        androidx.compose.material3.InputChip(selected = false, onClick = { if (!busy) post("tag", "remove", t) { tags.remove(t) } }, label = { Text(t) },
                            trailingIcon = { Icon(Icons.Rounded.Close, "Remove $t", modifier = Modifier.size(16.dp)) })
                    }
                }
                Spacer(Modifier.height(6.dp))
                GoatField(tag, { tag = it }, "New tag", Icons.Rounded.Sell, ime = androidx.compose.ui.text.input.ImeAction.Done)
                Spacer(Modifier.height(8.dp))
                GhostButton("Add tag", icon = Icons.Rounded.Add, enabled = !busy && tag.isNotBlank(), modifier = Modifier.fillMaxWidth(), onClick = {
                    val n = tag.trim(); post("tag", "create", n) { if (n !in tags) tags.add(n); tag = "" }
                })
                if (error != null) { Spacer(Modifier.height(10.dp)); Text(error!!, color = g.bad) }
            }
        },
        confirmButton = { androidx.compose.material3.TextButton(onClick = onClose) { Text("Done", color = g.primary) } },
    )
}

@Composable
private fun PickCategory(current: String, cats: List<QbCategory>, onPick: (String) -> Unit, onClose: () -> Unit) {
    val g = LocalGoat.current
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onClose, containerColor = g.surface,
        title = { Text("Move to a category") },
        text = {
            Column(Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState())) {
                (listOf("" to "No category") + cats.map { it.name to it.name }).forEach { (v, label) ->
                    Row(Modifier.fillMaxWidth().clickable { onPick(v) }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.RadioButton(selected = v == current, onClick = { onPick(v) })
                        Text(label, color = g.text)
                    }
                }
                if (cats.isEmpty()) Text("There are no categories yet. An admin can add them with Categories.", style = MaterialTheme.typography.bodySmall, color = g.muted)
            }
        },
        confirmButton = { androidx.compose.material3.TextButton(onClick = onClose) { Text("Cancel", color = g.muted) } },
    )
}

/** Add downloads by magnet link (admins may also paste torrent web addresses), into a category if wanted. */
@Composable
private fun AddLinkDialog(sid: String, cats: List<QbCategory>, onDone: (Boolean) -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var links by remember { mutableStateOf("") }
    var cat by remember { mutableStateOf("") }
    var paused by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    androidx.compose.material3.AlertDialog(
        onDismissRequest = { if (!busy) onDone(false) }, containerColor = g.surface,
        title = { Text("Add a download") },
        text = {
            Column(Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState())) {
                androidx.compose.material3.OutlinedTextField(links, { links = it }, label = { Text("Magnet links, one per line") }, minLines = 3, modifier = Modifier.fillMaxWidth(),
                    leadingIcon = { Icon(Icons.Rounded.Link, null) })
                if (cats.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Text("Category", style = MaterialTheme.typography.labelLarge, color = g.muted)
                    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        (listOf("" to "None") + cats.map { it.name to it.name }).forEach { (v, label) ->
                            androidx.compose.material3.FilterChip(selected = cat == v, onClick = { cat = v }, label = { Text(label) },
                                colors = androidx.compose.material3.FilterChipDefaults.filterChipColors(selectedContainerColor = g.primary, selectedLabelColor = g.onPrimary))
                        }
                    }
                }
                CheckLine("Add paused", paused) { paused = it }
                if (error != null) { Spacer(Modifier.height(8.dp)); Text(error!!, color = g.bad) }
            }
        },
        confirmButton = {
            androidx.compose.material3.TextButton(enabled = !busy && links.isNotBlank(), onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        ctx.api.send("POST", "/api/torrent/add", buildJsonObject { put("sid", sid); put("url", links.trim()); if (cat.isNotEmpty()) put("category", cat); if (paused) put("paused", true) })
                        toast("Added"); onDone(true)
                    } catch (e: Exception) { error = e.message; busy = false }
                }
            }) { Text(if (busy) "Adding…" else "Add", color = g.primary) }
        },
        dismissButton = { androidx.compose.material3.TextButton(onClick = { onDone(false) }, enabled = !busy) { Text("Cancel", color = g.muted) } },
    )
}
