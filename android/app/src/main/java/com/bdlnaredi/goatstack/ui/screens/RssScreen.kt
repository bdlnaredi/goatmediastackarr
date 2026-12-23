package com.bdlnaredi.goatstack.ui.screens

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.DoneAll
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Deselect
import androidx.compose.material.icons.rounded.SelectAll
import androidx.compose.material.icons.rounded.RssFeed
import androidx.compose.material.icons.automirrored.rounded.Article
import androidx.compose.material.icons.automirrored.rounded.Rule
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.data.QbMeta
import com.bdlnaredi.goatstack.data.RssArticle
import com.bdlnaredi.goatstack.data.RssBatch
import com.bdlnaredi.goatstack.data.RssFeed
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.ChoiceRow
import com.bdlnaredi.goatstack.ui.EmptyState
import com.bdlnaredi.goatstack.ui.Format
import com.bdlnaredi.goatstack.ui.GhostButton
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LoadView
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/** Auto-download rules exactly as qBittorrent keeps them, so a change sends back everything it did not touch. */
@Serializable private data class RssRules(val rules: List<JsonObject> = emptyList(), val feeds: List<RssFeedRef> = emptyList())
@Serializable private data class RssFeedRef(val path: String = "", val url: String = "")

private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.bool(k: String) = (this[k] as? JsonPrimitive)?.booleanOrNull ?: false

/**
 * qBittorrent's RSS reader: the newest articles from every feed (download one with a tap), the feeds themselves,
 * and the rules that download matching articles by themselves. Feeds and rules are changed by admins only.
 */
@Composable
fun RssScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val qbs = services().filter { it.type == "qbittorrent" }
    var sel by rememberSaveable { mutableStateOf(qbs.firstOrNull()?.id ?: "") }
    val cur = qbs.firstOrNull { it.id == sel } ?: qbs.firstOrNull()
    var tab by rememberSaveable { mutableStateOf("articles") }
    var adding by remember { mutableStateOf(false) }
    var newRule by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val toast = toaster()
    // Bumped by "Check the feeds now", so the lists look again a few times while qBittorrent fetches them.
    var checked by remember { mutableIntStateOf(0) }

    Column(Modifier.fillMaxSize()) {
        BackPage("RSS", cur?.name ?: "Feeds and auto-downloads") {
            if (cur != null) IconButton(onClick = {
                scope.launch {
                    try { ctx.api.send("POST", "/api/rss/${cur.id}/refresh", buildJsonObject { put("path", "") }); toast("Checking every feed for new articles"); checked++ }
                    catch (e: Exception) { toast(e.message ?: "That did not work") }
                }
            }) { Icon(Icons.Rounded.Refresh, "Check the feeds now", tint = g.text) }
            if (cur != null && ctx.user.admin) IconButton(onClick = { if (tab == "rules") newRule = true else adding = true }) {
                Icon(Icons.Rounded.Add, if (tab == "rules") "New rule" else "Add a feed", tint = g.primary)
            }
        }
        if (cur == null) { EmptyState(Icons.Rounded.RssFeed, "No qBittorrent", "RSS feeds are read by qBittorrent, and your profile has none to show."); return@Column }
        if (qbs.size > 1) { ChoiceRow(qbs.map { it.id to it.name }, cur.id, { sel = it }); Spacer(Modifier.height(8.dp)) }
        // Articles, Feeds or Rules: a drop-down menu. On Articles it shares one line with the feed and category menus.
        val tabMenu: @Composable (Modifier) -> Unit = { m ->
            MenuChip(listOf("articles" to "Articles", "feeds" to "Feeds", "rules" to "Rules"), tab, { tab = it },
                when (tab) { "feeds" -> Icons.Rounded.RssFeed; "rules" -> Icons.AutoMirrored.Rounded.Rule; else -> Icons.AutoMirrored.Rounded.Article }, "Show", m)
        }
        if (tab != "articles") { Row(Modifier.padding(horizontal = 16.dp)) { tabMenu(Modifier) }; Spacer(Modifier.height(8.dp)) }
        val feeds = rememberLoad(cur.id, adding) { ctx.api.get<List<RssFeed>>("/api/rss/${cur.id}/feeds") }
        // New articles show up by themselves: every minute, and a few times after checking the feeds now.
        LaunchedEffect(cur.id) { if (!com.bdlnaredi.goatstack.ui.Tuning.still) while (true) { delay(60_000); feeds.reload() } }
        LaunchedEffect(checked) { if (checked > 0) for (ms in listOf(2_000L, 4_000L, 9_000L)) { delay(ms); feeds.reload() } }
        when (tab) {
            "feeds" -> Column(Modifier.fillMaxSize()) { if (ctx.user.admin) RssSettingsCard(cur.id); Feeds(cur.id, feeds.value, feeds.reload) { adding = true } }
            "rules" -> Rules(cur.id, newRule) { newRule = false }
            else -> Articles(cur.id, feeds.value.orEmpty(), checked, tabMenu)
        }
    }
    if (adding && cur != null) AddFeed(cur.id) { ok -> adding = false; if (ok) toast("Feed added. Its articles arrive in a moment.") }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun Articles(sid: String, feeds: List<RssFeed>, checked: Int, tabMenu: @Composable (Modifier) -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var feed by rememberSaveable { mutableStateOf("") }
    var unreadOnly by rememberSaveable { mutableStateOf(false) }
    var open by remember { mutableStateOf<RssArticle?>(null) }
    val data = rememberLoad(sid, feed) { ctx.api.get<List<RssArticle>>("/api/rss/$sid/articles" + if (feed.isNotEmpty()) "?feed=${com.bdlnaredi.goatstack.data.Api.enc(feed)}" else "") }
    LaunchedEffect(sid, feed) { if (!com.bdlnaredi.goatstack.ui.Tuning.still) while (true) { delay(60_000); data.reload() } }
    LaunchedEffect(checked) { if (checked > 0) for (ms in listOf(2_000L, 4_000L, 9_000L)) { delay(ms); data.reload() } }
    val readNow = remember { androidx.compose.runtime.mutableStateMapOf<String, Boolean>() }
    val names = feeds.associate { it.path to it.name }
    // Selecting several: "Select" (or a long press on an article) shows a tick box on each one.
    var selecting by rememberSaveable { mutableStateOf(false) }
    val picked = remember { androidx.compose.runtime.mutableStateMapOf<String, RssArticle>() }
    var cat by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val meta = rememberLoad(sid) { runCatching { ctx.api.get<QbMeta>("/api/qb/$sid/meta") }.getOrNull() }
    fun keyOf(a: RssArticle) = a.feed + "/" + a.id
    fun toggle(a: RssArticle) { val k = keyOf(a); if (picked.containsKey(k)) picked.remove(k) else picked[k] = a }
    fun done() { selecting = false; picked.clear() }

    if (feeds.isEmpty()) {
        Row(Modifier.padding(horizontal = 16.dp)) { tabMenu(Modifier) }
        EmptyState(Icons.Rounded.RssFeed, "No feeds yet", if (ctx.user.admin) "Add a feed with + above. Its newest articles show here, ready to download." else "An admin has not added any RSS feeds yet.")
        return
    }
    // Three drop-down menus on one line: Articles/Feeds/Rules, which feed, and the category downloads go into.
    val cats = meta.value?.categories.orEmpty()
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        tabMenu(Modifier.weight(0.8f))
        MenuChip(listOf("" to "Every feed") + feeds.map { it.path to (if (it.unread > 0) "${it.name} · ${it.unread}" else it.name) }, feed, { feed = it },
            Icons.Rounded.RssFeed, "Feed", Modifier.weight(1f))
        if (cats.isNotEmpty() && ctx.user.can("add"))
            MenuChip(listOf("" to "No category") + cats.map { it.name to it.name }, cat, { cat = it }, Icons.Rounded.Folder, "Category", Modifier.weight(1f))
    }
    // One line under the menus: "Only unread", All read and Select; while selecting it becomes the selection's own line
    // (how many, select all, and Download / Mark read as icons), so the articles keep the screen.
    if (!selecting) Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        androidx.compose.foundation.layout.Box(Modifier.weight(1f)) { CheckLine("Only unread", unreadOnly) { unreadOnly = it } }
        IconButton(onClick = {
            scope.launch {
                try {
                    (if (feed.isEmpty()) feeds.map { it.path } else listOf(feed)).forEach { ctx.api.send("POST", "/api/rss/$sid/read", buildJsonObject { put("path", it) }) }
                    toast("Marked as read"); data.reload()
                } catch (e: Exception) { toast(e.message ?: "That did not work") }
            }
        }) { Icon(Icons.Rounded.DoneAll, "Mark all as read", tint = g.primary) }
        TextButton(onClick = { selecting = true }) { Text("Select", color = g.primary) }
    }
    LoadView(data) { all ->
        val list = all.filter { !unreadOnly || !(it.read || readNow[it.id] == true) }
        if (selecting) Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { done() }) { Icon(Icons.Rounded.Close, "Cancel", tint = g.text) }
            Text("${picked.size} selected", style = MaterialTheme.typography.titleSmall, color = g.text, modifier = Modifier.weight(1f))
            val allOn = picked.size == list.size && list.isNotEmpty()
            IconButton(onClick = { if (allOn) picked.clear() else list.forEach { picked[keyOf(it)] = it } }) {
                Icon(if (allOn) Icons.Rounded.Deselect else Icons.Rounded.SelectAll, if (allOn) "Select none" else "Select all", tint = g.primary)
            }
            IconButton(onClick = {
                busy = true
                scope.launch {
                    try {
                        picked.values.forEach { a -> ctx.api.send("POST", "/api/rss/$sid/read", buildJsonObject { put("path", a.feed); put("id", a.id) }); readNow[a.id] = true }
                        toast("Marked as read"); done()
                    } catch (e: kotlinx.coroutines.CancellationException) { throw e
                    } catch (e: Exception) { toast(e.message ?: "That did not work") }
                    busy = false
                }
            }, enabled = picked.isNotEmpty() && !busy) { Icon(Icons.Rounded.DoneAll, "Mark read", tint = if (picked.isNotEmpty()) g.primary else g.muted) }
            if (ctx.user.can("add")) androidx.compose.material3.FilledIconButton(onClick = {
                busy = true
                scope.launch {
                    try {
                        val chosen = picked.values.toList()
                        val r = ctx.api.post<RssBatch>("/api/rss/download", buildJsonObject {
                            put("sid", sid); if (cat.isNotEmpty()) put("category", cat)
                            put("items", kotlinx.serialization.json.JsonArray(chosen.map { a -> buildJsonObject { put("feed", a.feed); put("id", a.id) } }))
                        })
                        chosen.forEach { readNow[it.id] = true }
                        toast((if (r.failed.isEmpty()) "Added ${r.added} to downloads" else "Added ${r.added}; ${r.failed.size} had no download link") + if (cat.isNotEmpty()) " ($cat)" else "")
                        done()
                    } catch (e: kotlinx.coroutines.CancellationException) { throw e  // the page was left; nothing to say
                    } catch (e: Exception) { toast(e.message ?: "Could not add them") }
                    busy = false
                }
            }, enabled = picked.isNotEmpty() && !busy, colors = androidx.compose.material3.IconButtonDefaults.filledIconButtonColors(containerColor = g.primary, contentColor = g.onPrimary)) {
                Icon(Icons.Rounded.Download, "Download ${picked.size}" + if (cat.isNotEmpty()) " into $cat" else "")
            }
        }
        if (list.isEmpty()) EmptyState(Icons.Rounded.RssFeed, "Nothing new", if (unreadOnly) "Every article has been read." else "These feeds have no articles yet.")
        else LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(list, key = { it.feed + "/" + it.id }) { a ->
                val read = a.read || readNow[a.id] == true
                val on = picked.containsKey(keyOf(a))
                GoatCard(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).combinedClickable(
                    onClick = { if (selecting) toggle(a) else open = a },
                    onLongClick = { if (!selecting) selecting = true; toggle(a) },
                ), padding = 12.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (selecting) androidx.compose.material3.Checkbox(on, { toggle(a) },
                            colors = androidx.compose.material3.CheckboxDefaults.colors(checkedColor = g.primary, checkmarkColor = g.onPrimary))
                        Column(Modifier.weight(1f)) {
                            Text(a.title, style = MaterialTheme.typography.bodyMedium, color = if (read) g.muted else g.text, maxLines = 3, overflow = TextOverflow.Ellipsis)
                            Spacer(Modifier.height(6.dp))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                if (!read) Badge("New", g.primary)
                                Text(listOf(names[a.feed] ?: a.feed, Format.ago(Format.parseMillis(a.date))).filter { it.isNotEmpty() }.joinToString(" · "),
                                    style = MaterialTheme.typography.labelSmall, color = g.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        }
    }
    open?.let { a ->
        GrabArticle(sid, a, cat, onRead = { readNow[a.id] = true }) { open = null }
    }
}

/** One article: its description with the pictures (or the title's poster and plot when the feed has none); download it (into a category, if wanted) or mark it read. */
@Composable
private fun GrabArticle(sid: String, a: RssArticle, startCat: String, onRead: () -> Unit, onClose: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val meta = rememberLoad(sid) { ctx.api.get<QbMeta>("/api/qb/$sid/meta") }
    var cat by remember { mutableStateOf(startCat) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() }, containerColor = g.surface,
        title = { Text(a.title, style = MaterialTheme.typography.titleMedium, color = g.text) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                ArticleBody(sid, a)
                val cats = meta.value?.categories.orEmpty()
                if (cats.isNotEmpty()) {
                    Spacer(Modifier.height(12.dp))
                    Text("Category", style = MaterialTheme.typography.labelLarge, color = g.muted)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        (listOf("" to "None") + cats.map { it.name to it.name }).forEach { (v, label) ->
                            FilterChip(selected = cat == v, onClick = { cat = v }, label = { Text(label) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = g.primary, selectedLabelColor = g.onPrimary))
                        }
                    }
                }
                if (!ctx.user.can("add")) { Spacer(Modifier.height(8.dp)); Text("Your profile cannot add downloads.", color = g.muted) }
                if (error != null) { Spacer(Modifier.height(8.dp)); Text(error!!, color = g.bad) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && ctx.user.can("add"), onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        ctx.api.send("POST", "/api/rss/download", buildJsonObject { put("sid", sid); put("feed", a.feed); put("id", a.id); if (cat.isNotEmpty()) put("category", cat) })
                        onRead(); toast("Added to downloads"); onClose()
                    } catch (e: Exception) { error = e.message; busy = false }
                }
            }) { Icon(Icons.Rounded.Download, null, tint = g.primary, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(4.dp)); Text(if (busy) "Adding…" else "Download", color = g.primary) }
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = {
                scope.launch {
                    try { ctx.api.send("POST", "/api/rss/$sid/read", buildJsonObject { put("path", a.feed); put("id", a.id) }); onRead() } catch (_: Exception) { }
                    onClose()
                }
            }) { Text("Mark read", color = g.muted) }
        },
    )
}

/** The description as the server sends it: headings, text, list lines and pictures. */
@Composable
private fun ArticleBody(sid: String, a: RssArticle) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    val q = "feed=${com.bdlnaredi.goatstack.data.Api.enc(a.feed)}&id=${com.bdlnaredi.goatstack.data.Api.enc(a.id)}"
    var body by remember(a) { mutableStateOf<com.bdlnaredi.goatstack.data.RssBody?>(null) }
    var about by remember(a) { mutableStateOf<com.bdlnaredi.goatstack.data.RssAbout?>(null) }
    var done by remember(a) { mutableStateOf(false) }
    val failed = remember(a) { androidx.compose.runtime.mutableStateMapOf<String, Boolean>() }
    val pics = body?.blocks.orEmpty().filter { it.t == "img" }.map { it.v }
    // No picture, or none that loads: the movie's or show's own poster and plot.
    val bare = body != null && pics.all { failed[it] == true }
    LaunchedEffect(a) {
        body = try { ctx.api.get<com.bdlnaredi.goatstack.data.RssBody>("/api/rss/$sid/article?$q") }
            catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { com.bdlnaredi.goatstack.data.RssBody() }
    }
    LaunchedEffect(bare) {
        if (!bare) return@LaunchedEffect
        about = try { ctx.api.get<com.bdlnaredi.goatstack.data.RssAboutBox>("/api/rss/$sid/article/about?$q").about }
            catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }
        done = true
    }
    val b = body
    if (b == null) { Text("Loading…", color = g.muted); return }
    about?.let { x ->
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (x.poster.isNotEmpty()) coil.compose.AsyncImage(model = x.poster, contentDescription = null, modifier = Modifier.width(96.dp).clip(RoundedCornerShape(10.dp)))
            Column(Modifier.weight(1f)) {
                Text(x.title + if (x.year > 0) " (${x.year})" else "", style = MaterialTheme.typography.titleSmall, color = g.text)
                Text(x.overview, style = MaterialTheme.typography.bodySmall, color = g.muted)
            }
        }
        Spacer(Modifier.height(10.dp))
    }
    b.blocks.forEach { p ->
        when (p.t) {
            "img" -> if (failed[p.v] != true) coil.compose.AsyncImage(model = p.v, contentDescription = null, onError = { failed[p.v] = true },
                contentScale = androidx.compose.ui.layout.ContentScale.FillWidth, modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).clip(RoundedCornerShape(10.dp)))
            "h" -> Text(p.v, style = MaterialTheme.typography.titleSmall, color = g.text, modifier = Modifier.padding(vertical = 4.dp))
            else -> Text(if (p.t == "li") "• ${p.v}" else p.v, style = MaterialTheme.typography.bodyMedium, color = g.text, modifier = Modifier.padding(vertical = 3.dp))
        }
    }
    if (b.blocks.none { it.t != "img" } && bare && done && about == null) Text("This feed sends no description for it.", color = g.muted)
    if (b.page.isNotEmpty()) TextButton(onClick = { runCatching { uri.openUri(b.page) } }) { Text("Open its page", color = g.primary) }
}

@Composable
private fun Feeds(sid: String, feeds: List<RssFeed>?, reload: () -> Unit, onAdd: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var removing by remember { mutableStateOf<RssFeed?>(null) }
    if (feeds == null) return
    if (feeds.isEmpty()) {
        if (ctx.user.admin) EmptyState(Icons.Rounded.RssFeed, "No feeds yet", "Add the RSS address your tracker or site gives you.",
            action = { GhostButton("Add a feed", icon = Icons.Rounded.Add, onClick = onAdd) })
        else EmptyState(Icons.Rounded.RssFeed, "No feeds yet", "An admin has not added any RSS feeds yet.")
        return
    }
    LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        items(feeds, key = { it.path }) { f ->
            GoatCard(Modifier.fillMaxWidth(), padding = 14.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (f.error) Icons.Rounded.Warning else Icons.Rounded.RssFeed, null, tint = if (f.error) g.bad else g.primary)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(f.name, style = MaterialTheme.typography.titleSmall, color = g.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(if (f.error) "Could not be read the last time it was checked" else "${f.total} articles · ${f.unread} unread", style = MaterialTheme.typography.bodySmall, color = if (f.error) g.bad else g.muted)
                        Text(f.url, style = MaterialTheme.typography.labelSmall, color = g.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    IconButton(onClick = {
                        scope.launch {
                            try { ctx.api.send("POST", "/api/rss/$sid/refresh", buildJsonObject { put("path", f.path) }); toast("Checking ${f.name}") } catch (e: Exception) { toast(e.message ?: "That did not work") }
                        }
                    }) { Icon(Icons.Rounded.Refresh, "Check ${f.name} now", tint = g.muted) }
                    if (ctx.user.admin) IconButton(onClick = { removing = f }) { Icon(Icons.Rounded.Delete, "Remove ${f.name}", tint = g.muted) }
                }
            }
        }
    }
    removing?.let { f ->
        Confirm("Remove ${f.name}?", "qBittorrent stops reading this feed. Downloads already added are kept.", "Remove", danger = true,
            onYes = { removing = null; scope.launch { try { ctx.api.send("POST", "/api/rss/$sid/feed", buildJsonObject { put("op", "remove"); put("path", f.path) }); toast("Removed"); reload() } catch (e: Exception) { toast(e.message ?: "Could not remove it") } } },
            onNo = { removing = null })
    }
}

@Composable
private fun AddFeed(sid: String, onDone: (Boolean) -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    var url by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone(false) }, containerColor = g.surface,
        title = { Text("Add an RSS feed") },
        text = {
            Column {
                GoatField(url, { url = it }, "Feed address (https://…)", Icons.Rounded.Link, keyboard = androidx.compose.ui.text.input.KeyboardType.Uri)
                Spacer(Modifier.height(8.dp))
                GoatField(name, { name = it }, "Name (optional)", Icons.Rounded.RssFeed, ime = ImeAction.Done)
                if (error != null) { Spacer(Modifier.height(8.dp)); Text(error!!, color = g.bad) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && url.isNotBlank(), onClick = {
                busy = true; error = null
                scope.launch {
                    try { ctx.api.send("POST", "/api/rss/$sid/feed", buildJsonObject { put("op", "add"); put("url", url.trim()); if (name.isNotBlank()) put("path", name.trim()) }); onDone(true) }
                    catch (e: Exception) { error = e.message; busy = false }
                }
            }) { Text(if (busy) "Adding…" else "Add", color = g.primary) }
        },
        dismissButton = { TextButton(onClick = { onDone(false) }, enabled = !busy) { Text("Cancel", color = g.muted) } },
    )
}

@Composable
private fun Rules(sid: String, creating: Boolean, onCreated: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad(sid, creating) { ctx.api.get<RssRules>("/api/rss/$sid/rules") }
    var removing by remember { mutableStateOf<String?>(null) }
    val flipped = remember { androidx.compose.runtime.mutableStateMapOf<String, Boolean>() }

    fun save(name: String, rule: JsonObject, ok: String) {
        scope.launch {
            try { ctx.api.send("POST", "/api/rss/$sid/rule", buildJsonObject { put("op", "set"); put("name", name); put("rule", rule) }); toast(ok) }
            catch (e: Exception) { toast(e.message ?: "That did not work"); flipped.remove(name) }
        }
    }

    LoadView(data) { r ->
        if (r.rules.isEmpty()) EmptyState(Icons.AutoMirrored.Rounded.Rule, "No rules yet", if (ctx.user.admin) "A rule downloads new articles that match some words, by itself. Add one with + above." else "An admin has not made any auto-download rules.")
        else LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(r.rules, key = { it.str("name") }) { rule ->
                val name = rule.str("name")
                val on = flipped[name] ?: rule.bool("enabled")
                GoatCard(Modifier.fillMaxWidth(), padding = 14.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(name, style = MaterialTheme.typography.titleSmall, color = g.text)
                            val must = rule.str("mustContain"); val not = rule.str("mustNotContain")
                            Text(listOf(if (must.isNotBlank()) "has \"$must\"" else "everything", if (not.isNotBlank()) "not \"$not\"" else "").filter { it.isNotEmpty() }.joinToString(", "),
                                style = MaterialTheme.typography.bodySmall, color = g.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            val cat = rule.str("assignedCategory"); val last = rule.str("lastMatch")
                            if (cat.isNotBlank() || last.isNotBlank()) Text(listOf(if (cat.isNotBlank()) "into $cat" else "", if (last.isNotBlank()) "last match $last" else "").filter { it.isNotEmpty() }.joinToString(" · "),
                                style = MaterialTheme.typography.labelSmall, color = g.muted)
                        }
                        if (ctx.user.admin) {
                            Switch(on, { v -> flipped[name] = v; save(name, JsonObject(rule + ("enabled" to JsonPrimitive(v))), if (v) "Rule on" else "Rule off") },
                                colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
                            IconButton(onClick = { removing = name }) { Icon(Icons.Rounded.Delete, "Remove $name", tint = g.muted) }
                        } else Badge(if (on) "On" else "Off", if (on) g.good else g.muted)
                    }
                }
            }
        }
        if (creating) NewRule(sid, r.feeds) { ok -> onCreated(); if (ok) { toast("Rule saved"); data.reload() } }
    }
    removing?.let { n ->
        Confirm("Remove the rule $n?", "Nothing new is downloaded by it. Downloads it already added are kept.", "Remove", danger = true,
            onYes = { removing = null; scope.launch { try { ctx.api.send("POST", "/api/rss/$sid/rule", buildJsonObject { put("op", "remove"); put("name", n) }); toast("Removed"); data.reload() } catch (e: Exception) { toast(e.message ?: "Could not remove it") } } },
            onNo = { removing = null })
    }
}

@Composable
private fun NewRule(sid: String, feeds: List<RssFeedRef>, onDone: (Boolean) -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val meta = rememberLoad(sid) { ctx.api.get<QbMeta>("/api/qb/$sid/meta") }
    var name by remember { mutableStateOf("") }
    var must by remember { mutableStateOf("") }
    var not by remember { mutableStateOf("") }
    var cat by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone(false) }, containerColor = g.surface,
        title = { Text("New auto-download rule") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("New articles in every feed that match are downloaded by themselves.", style = MaterialTheme.typography.bodySmall, color = g.muted)
                Spacer(Modifier.height(10.dp))
                GoatField(name, { name = it }, "Rule name", Icons.AutoMirrored.Rounded.Rule)
                Spacer(Modifier.height(6.dp))
                GoatField(must, { must = it }, "Must contain (e.g. 1080p)", Icons.Rounded.Add)
                Spacer(Modifier.height(6.dp))
                GoatField(not, { not = it }, "Must not contain (optional)", Icons.Rounded.Delete, ime = ImeAction.Done)
                val cats = meta.value?.categories.orEmpty()
                if (cats.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Text("Category", style = MaterialTheme.typography.labelLarge, color = g.muted)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        (listOf("" to "None") + cats.map { it.name to it.name }).forEach { (v, label) ->
                            FilterChip(selected = cat == v, onClick = { cat = v }, label = { Text(label) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = g.primary, selectedLabelColor = g.onPrimary))
                        }
                    }
                }
                if (feeds.isEmpty()) { Spacer(Modifier.height(8.dp)); Text("Add a feed first, or the rule has nothing to read.", color = g.warn) }
                if (error != null) { Spacer(Modifier.height(8.dp)); Text(error!!, color = g.bad) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && name.isNotBlank(), onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        ctx.api.send("POST", "/api/rss/$sid/rule", buildJsonObject {
                            put("op", "set"); put("name", name.trim())
                            put("rule", buildJsonObject {
                                put("enabled", true); put("mustContain", must.trim()); put("mustNotContain", not.trim()); put("smartFilter", true)
                                put("affectedFeeds", JsonArray(feeds.map { JsonPrimitive(it.url) })); if (cat.isNotEmpty()) put("assignedCategory", cat)
                            })
                        })
                        onDone(true)
                    } catch (e: Exception) { error = e.message; busy = false }
                }
            }) { Text(if (busy) "Saving…" else "Save", color = g.primary) }
        },
        dismissButton = { TextButton(onClick = { onDone(false) }, enabled = !busy) { Text("Cancel", color = g.muted) } },
    )
}

/** How often qBittorrent checks the feeds, and whether it reads them and runs the download rules. */
@Composable
private fun RssSettingsCard(sid: String) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val cfg = rememberLoad("rssset", sid) { runCatching { ctx.api.get<com.bdlnaredi.goatstack.data.RssSettings>("/api/rss/$sid/settings") }.getOrNull() }
    val c = cfg.value ?: return
    val save: (kotlinx.serialization.json.JsonObject, String) -> Unit = { body, msg -> scope.launch {
        try { ctx.api.send("PUT", "/api/rss/$sid/settings", body); toast(msg); cfg.reload() } catch (e: Exception) { toast(e.message ?: "Could not save it") } } }
    com.bdlnaredi.goatstack.ui.GoatCard(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp), padding = 14.dp) {
        Text("Check the feeds every", style = MaterialTheme.typography.titleSmall, color = g.text)
        Spacer(Modifier.height(6.dp))
        val steps = (listOf(5, 10, 15, 30, 60, 120, 360, 720) + c.interval).distinct().sorted()
        ChoiceRow(steps.map { it to if (it < 60) "$it min" else if (it % 60 == 0) "${it / 60} h" else "$it min" }, c.interval, { v -> save(buildJsonObject { put("interval", v) }, "Feeds are checked every ${if (v < 60) "$v minutes" else "${v / 60} hours"}") }, Modifier.padding(start = 0.dp))
        Spacer(Modifier.height(4.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Read the feeds", color = g.text, modifier = Modifier.weight(1f))
            androidx.compose.material3.Switch(c.on, { v -> save(buildJsonObject { put("on", v) }, if (v) "Reading the feeds" else "Feeds are not read now") })
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Run the download rules", color = g.text, modifier = Modifier.weight(1f))
            androidx.compose.material3.Switch(c.rules, { v -> save(buildJsonObject { put("rules", v) }, if (v) "Rules download by themselves" else "Rules are off") })
        }
    }
}
