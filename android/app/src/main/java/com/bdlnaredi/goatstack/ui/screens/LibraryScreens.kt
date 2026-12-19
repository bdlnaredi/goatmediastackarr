package com.bdlnaredi.goatstack.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.data.LibItem
import com.bdlnaredi.goatstack.data.SeriesDetail
import com.bdlnaredi.goatstack.data.FileStatus
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.ui.platform.LocalUriHandler
import com.bdlnaredi.goatstack.ui.Backdrop
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.Bar
import com.bdlnaredi.goatstack.ui.ChoiceRow
import com.bdlnaredi.goatstack.ui.Ctx
import com.bdlnaredi.goatstack.ui.EmptyState
import com.bdlnaredi.goatstack.ui.Format
import com.bdlnaredi.goatstack.ui.GhostButton
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LoadView
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.PageTitle
import com.bdlnaredi.goatstack.ui.Poster
import com.bdlnaredi.goatstack.ui.SectionTitle
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material.icons.automirrored.rounded.Sort
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Category
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bdlnaredi.goatstack.data.Prefs
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** The last library list each app sent, so opening an item does not download the whole list again. */
object LibCache {
    val lists = HashMap<String, List<LibItem>>()
    suspend fun get(ctx: Ctx, sid: String, fresh: Boolean = false): List<LibItem> {
        if (!fresh) lists[sid]?.let { return it }
        return ctx.api.get<List<LibItem>>("/api/library?sid=$sid").also { lists[sid] = it }
    }
}

private val SORTS = listOf("added" to "Newest added", "title" to "Name A–Z", "titleDesc" to "Name Z–A", "year" to "Newest year", "yearAsc" to "Oldest year",
    "rating" to "Best rated", "rt" to "Rotten Tomatoes", "size" to "Biggest", "missing" to "Most missing", "next" to "Next episode")
private val SHOWS = listOf("" to "Everything", "missing" to "Missing something", "complete" to "Complete", "mon" to "Monitored", "unmon" to "Not monitored")
private val STATUS = mapOf("continuing" to "Continuing", "ended" to "Ended", "upcoming" to "Upcoming", "released" to "Released", "inCinemas" to "In cinemas", "announced" to "Announced", "tba" to "To be announced", "deleted" to "Removed")

@Composable
fun LibraryScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val libs = services().filter { it.type == "sonarr" || it.type == "radarr" }
    var sid by rememberSaveable { mutableStateOf(ctx.app.lastLibrary) }
    // Picked in the side menu: that Sonarr or Radarr.
    val want by ctx.app.openService.collectAsStateWithLifecycle()
    androidx.compose.runtime.LaunchedEffect(want, libs) { want?.let { id -> if (libs.any { it.id == id }) { sid = id; ctx.app.rememberLibrary(id); ctx.app.openService.value = null } } }
    val cur = libs.firstOrNull { it.id == sid } ?: libs.firstOrNull()
    var filter by rememberSaveable { mutableStateOf("") }
    var sort by rememberSaveable { mutableStateOf("added") }
    var show by rememberSaveable { mutableStateOf("") }
    var status by rememberSaveable { mutableStateOf("") }
    var genre by rememberSaveable { mutableStateOf("") }
    var page by rememberSaveable { mutableStateOf(0) }
    val prefs by ctx.app.prefs.collectAsStateWithLifecycle()
    val per = prefs.libPer

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        PageTitle("Library", cur?.let { if (it.type == "sonarr") "Your shows" else "Your movies" }, menu = true)
        if (cur == null) {
            EmptyState(Icons.Rounded.GridView, "No library here", "Your profile has no Sonarr or Radarr to show. Ask an admin for access.")
            return@Column
        }
        if (libs.size > 1) {
            ChoiceRow(libs.map { it.id to it.name }, cur.id, { sid = it; ctx.app.rememberLibrary(it) })
            Spacer(Modifier.height(10.dp))
        }
        GoatField(filter, { filter = it; page = 0 }, "Find in ${cur.name}", Icons.Rounded.Search, ime = ImeAction.Search, modifier = Modifier.padding(horizontal = 16.dp))
        Spacer(Modifier.height(8.dp))
        val tvLib = cur.type == "sonarr"
        val data = rememberLoad(cur.id) { LibCache.get(ctx, cur.id, fresh = true) }
        // Sort and filters as drop-down menus on one line (scrolls sideways when they do not fit).
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            MenuChip(SORTS.filter { (it.first != "next" || tvLib) && (it.first != "rt" || !tvLib) }, sort, { sort = it; page = 0 }, Icons.AutoMirrored.Rounded.Sort, "Sort")
            MenuChip(SHOWS, show, { show = it; page = 0 }, Icons.Rounded.FilterList, "Show")
            val all = data.value.orEmpty()
            val statuses = all.map { it.status }.filter { it.isNotBlank() }.distinct().sortedBy { STATUS[it] ?: it }
            if (statuses.size > 1) MenuChip(listOf("" to "Any status") + statuses.map { it to (STATUS[it] ?: it) }, status, { status = it; page = 0 }, Icons.Rounded.Info, "Status")
            val genres = all.flatMap { it.genres }.groupingBy { it }.eachCount().entries.sortedBy { it.key }
            if (genres.isNotEmpty()) MenuChip(listOf("" to "Any genre") + genres.map { it.key to "${it.key} (${it.value})" }, genre, { genre = it; page = 0 }, Icons.Rounded.Category, "Genre")
        }
        Spacer(Modifier.height(6.dp))
        LoadView(data) { all ->
            val f = filter.trim().lowercase()
            val list = all.filter { x ->
                (f.isEmpty() || x.title.lowercase().contains(f) || x.genres.any { it.lowercase().contains(f) } || x.maker.lowercase().contains(f)) &&
                when (show) { "missing" -> x.missing > 0; "complete" -> x.missing == 0; "mon" -> x.monitored; "unmon" -> !x.monitored; else -> true } &&
                (status.isEmpty() || x.status == status) && (genre.isEmpty() || genre in x.genres)
            }.let { l ->
                val name = { x: LibItem -> x.title.lowercase().removePrefix("the ").removePrefix("a ") }
                when (sort) {
                    "title" -> l.sortedBy(name)
                    "titleDesc" -> l.sortedByDescending(name)
                    "year" -> l.sortedByDescending { it.year }
                    "yearAsc" -> l.sortedBy { if (it.year > 0) it.year else 9999 }
                    "rating" -> l.sortedByDescending { it.rating }
                    "rt" -> l.sortedByDescending { it.rt }
                    "missing" -> l.sortedByDescending { it.missing }
                    "size" -> l.sortedByDescending { it.size }
                    "next" -> l.sortedBy { it.next.ifBlank { "9999" } }
                    else -> l.sortedByDescending { it.added }
                }
            }
            val pages = maxOf(1, (list.size + per - 1) / per)
            val pg = page.coerceIn(0, pages - 1)
            val shown = list.drop(pg * per).take(per)
            val grid = rememberLazyGridState()
            androidx.compose.runtime.LaunchedEffect(pg, sort, show, status, genre, f) { grid.scrollToItem(0) }
            if (list.isEmpty()) EmptyState(Icons.Rounded.Search, "Nothing found", if (all.isEmpty()) "This library is empty so far." else "No title matches. Try another search or filter.")
            else LazyVerticalGrid(GridCells.Adaptive(ctx.prefs.posterDp.dp), state = grid, contentPadding = PaddingValues(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                item(key = "count", span = { GridItemSpan(maxLineSpan) }) {
                    Text("${list.size} ${if (list.size == 1) "title" else "titles"}" + (if (list.size != all.size) " of ${all.size}" else "") +
                        if (pages > 1) " · page ${pg + 1} of $pages (${pg * per + 1}–${pg * per + shown.size})" else "",
                        style = MaterialTheme.typography.labelMedium, color = g.muted)
                }
                items(shown, key = { it.id }) { x ->
                    Column(Modifier.clickable { ctx.item(cur.id, if (cur.type == "sonarr") "tv" else "movie", x.id) }) {
                        Box {
                            Poster(x.poster, x.title, Modifier.fillMaxWidth())
                            if (x.missing > 0) Badge(if (cur.type == "sonarr") "${x.missing} missing" else "Missing", g.bad, Modifier.align(Alignment.TopEnd).padding(6.dp), filled = true)
                            else if (x.total > 0 && x.have >= x.total) Box(Modifier.align(Alignment.TopEnd).padding(6.dp).size(22.dp).clip(CircleShape).background(g.good), contentAlignment = Alignment.Center) {
                                Icon(Icons.Rounded.CheckCircle, null, tint = g.bg, modifier = Modifier.size(16.dp))
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(x.title, style = MaterialTheme.typography.bodySmall, color = g.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(listOf(if (x.year > 0) x.year.toString() else "", if (x.size > 0) Format.bytes(x.size) else "").filter { it.isNotEmpty() }.joinToString(" · "),
                            style = MaterialTheme.typography.labelSmall, color = g.muted)
                    }
                }
                // Pages: previous and next, the page number, and how many titles a page shows (remembered).
                item(key = "pager", span = { GridItemSpan(maxLineSpan) }) {
                    Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = { page = pg - 1 }, enabled = pg > 0) { Icon(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, "Previous page", tint = if (pg > 0) g.primary else g.muted) }
                        Text("Page ${pg + 1} of $pages", style = MaterialTheme.typography.labelLarge, color = g.text)
                        IconButton(onClick = { page = pg + 1 }, enabled = pg < pages - 1) { Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, "Next page", tint = if (pg < pages - 1) g.primary else g.muted) }
                        Spacer(Modifier.weight(1f))
                        MenuChip(Prefs.LIB_PERS.map { it.toString() to "$it per page" }, per.toString(), { v ->
                            val first = pg * per
                            ctx.app.setPrefs(prefs.copy(libPer = v.toInt()))
                            page = first / v.toInt()
                        }, Icons.Rounded.GridView, "Per page")
                    }
                }
            }
        }
    }
}

@Composable
fun DetailScreen(sid: String, kind: String, id: Long) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val tv = kind == "tv"
    val item = rememberLoad(sid, id) { LibCache.get(ctx, sid).firstOrNull { it.id == id } ?: LibCache.get(ctx, sid, fresh = true).first { it.id == id } }
    var reload by remember { mutableStateOf(0) }
    val series = rememberLoad(sid, id, tv, reload) { if (tv) ctx.api.get<SeriesDetail>("/api/series/$sid/$id") else null }
    // Where it is on the way to the library (searching, downloading, importing, stuck): its episodes too.
    val pipe = rememberLoad(sid, id, "pipe", reload) { if (ctx.user.kids == null) runCatching { ctx.api.get<PipeTitle>("/api/pipeline?sid=$sid&id=$id") }.getOrNull() else null }
    // Where the movie's file is saved (a show's folder comes with its seasons).
    val file = rememberLoad(sid, id, tv, reload) { if (!tv) runCatching { ctx.api.get<FileStatus>("/api/filestatus?sid=$sid&id=$id") }.getOrNull() else null }
    var delFile by remember { mutableStateOf<Triple<String, Long, String>?>(null) }  // kind, id (or season), what
    val uri = LocalUriHandler.current
    val svc = ctx.app.services.value.firstOrNull { it.id == sid }
    var monitored by remember { mutableStateOf<Boolean?>(null) }
    var remove by remember { mutableStateOf(false) }
    var withFiles by remember { mutableStateOf(false) }
    val open = remember { mutableStateMapOf<Int, Boolean>() }
    val seasonMon = remember { mutableStateMapOf<Int, Boolean>() }
    val openEp = remember { mutableStateMapOf<Long, Boolean>() }

    fun act(ok: String, block: suspend () -> Unit) { scope.launch { try { block(); toast(ok) } catch (e: Exception) { toast(e.message ?: "That did not work") } } }

    LoadView(item) { x ->
        val mon = monitored ?: x.monitored
        Box(Modifier.fillMaxSize()) {
        com.bdlnaredi.goatstack.ui.PageBackground(ctx.api.abs(x.fanart) ?: x.poster)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 32.dp)) {
            item {
                Backdrop(ctx.api.abs(x.fanart) ?: x.poster, height = 300.dp, overPicture = true) {
                    IconButton(onClick = { ctx.back() }, modifier = Modifier.statusBarsPadding().padding(8.dp).clip(CircleShape).background(g.bg.copy(alpha = 0.6f))) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back", tint = g.text)
                    }
                }
            }
            item {
                Row(Modifier.padding(horizontal = 20.dp).offset(y = (-90).dp)) {
                    Poster(x.poster, x.title, Modifier.width(118.dp), corner = 14.dp)
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f).padding(top = 40.dp)) {
                        Text(x.title, style = MaterialTheme.typography.headlineSmall, color = g.text, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        Text(listOf(if (x.year > 0) "${x.year}" else "", x.cert, if (x.runtime > 0) "${x.runtime} min" else "", x.maker).filter { it.isNotBlank() }.joinToString(" · "),
                            style = MaterialTheme.typography.labelMedium, color = g.muted)
                        if (x.rating > 0) Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.Star, null, tint = g.primary, modifier = Modifier.size(15.dp)); Text(" %.1f".format(x.rating), style = MaterialTheme.typography.labelMedium, color = g.text)
                        }
                    }
                }
            }
            item {
                Column(Modifier.padding(horizontal = 20.dp).offset(y = (-70).dp)) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (tv) Badge("${x.have} of ${x.total} episodes", if (x.have >= x.total && x.total > 0) g.good else g.warn)
                        else Badge(if (x.have > 0) "Downloaded" else if (mon) "Wanted" else "Not wanted", if (x.have > 0) g.good else g.warn)
                        if (x.size > 0) Badge(Format.bytes(x.size), g.accent)
                        if (x.profile.isNotEmpty()) Badge(x.profile, g.primary)
                        x.genres.take(3).forEach { Badge(it, g.muted) }
                    }
                    val where = if (tv) series.value?.folder.orEmpty() else file.value?.file?.path?.ifEmpty { file.value?.file?.name.orEmpty() } ?: file.value?.folder.orEmpty()
                    if (where.isNotEmpty()) Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Rounded.Folder, null, tint = g.muted, modifier = Modifier.size(15.dp).padding(top = 1.dp)); Spacer(Modifier.width(6.dp))
                        Text(where, style = MaterialTheme.typography.labelSmall.copy(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace), color = g.muted)
                    }
                    Spacer(Modifier.height(14.dp))
                    Text(x.overview, style = MaterialTheme.typography.bodyMedium, color = g.text.copy(alpha = 0.85f))
                    if (tv && x.next.isNotEmpty()) { Spacer(Modifier.height(10.dp)); Text("Next episode: ${Format.day(x.next)} ${Format.time(x.next)}", style = MaterialTheme.typography.labelLarge, color = g.primary) }
                    Spacer(Modifier.height(16.dp))
                    SubsCard(sid, id, if (tv) "series" else "movie", Modifier.padding(bottom = 10.dp))
                    if (ctx.user.can("add")) {
                        GoatCard(Modifier.fillMaxWidth(), padding = 14.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(if (mon) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder, null, tint = g.primary)
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text("Monitored", style = MaterialTheme.typography.titleSmall, color = g.text)
                                    Text(if (mon) "New and missing ${if (tv) "episodes" else "copies"} are downloaded" else "Nothing new is downloaded", style = MaterialTheme.typography.bodySmall, color = g.muted)
                                }
                                Switch(mon, { v -> monitored = v; act(if (v) "Now monitored" else "No longer monitored") {
                                    ctx.api.send("POST", "/api/monitor", buildJsonObject { put("sid", sid); put("kind", if (tv) "series" else "movie"); put("id", id); put("monitored", v) })
                                } }, colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
                            }
                        }
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            GhostButton("Search now", icon = Icons.Rounded.Search, modifier = Modifier.weight(1f), onClick = {
                                act("Searching for it") { ctx.api.send("POST", "/api/bulk", buildJsonObject { put("sid", sid); put("action", "search"); put("ids", JsonArray(listOf(JsonPrimitive(id)))) }) }
                            })
                            if (ctx.user.admin) GhostButton("Remove", icon = Icons.Rounded.Delete, color = g.bad, modifier = Modifier.weight(1f), onClick = { remove = true })
                        }
                        // Admins: delete just the movie's file (it stays in the library), and open it in Radarr or Sonarr itself.
                        if (ctx.user.admin) Row(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (!tv && file.value?.file?.id?.let { it > 0 } == true) GhostButton("Delete file", icon = Icons.Rounded.Delete, color = g.bad, modifier = Modifier.weight(1f), onClick = { delFile = Triple("movie", id, x.title) })
                            if (svc != null) GhostButton(if (tv) "Sonarr" else "Radarr", icon = Icons.AutoMirrored.Rounded.OpenInNew, modifier = Modifier.weight(1f), onClick = {
                                val base = (if (svc.managed) ctx.api.base + "/engines/${svc.type}" else svc.url).trimEnd('/')
                                val slug = if (tv) series.value?.slug?.ifEmpty { x.slug } ?: x.slug else x.slug.ifEmpty { x.tmdb.toString() }
                                runCatching { uri.openUri(base + (if (tv) "/series/" else "/movie/") + android.net.Uri.encode(slug)) }
                            })
                        }
                        // Interactive search: pick the release yourself. For a show it is per episode (open a season, then an episode).
                        if (!tv) { Spacer(Modifier.height(10.dp)); GhostButton("Choose a release", icon = Icons.Rounded.Search, modifier = Modifier.fillMaxWidth(), onClick = { ctx.releases(sid, id, x.title) }) }
                    }
                }
            }
            // Who is in it (tap someone for everything they were in) and similar titles.
            if (x.tmdb > 0) item(key = "extras") { TitleExtras(if (tv) "tv" else "movie", x.tmdb, Modifier.offset(y = (-64).dp)) }
            val sd = series.value
            if (tv && sd != null) {
                item { SectionTitle("Seasons", Modifier.offset(y = (-60).dp)) }
                sd.seasons.filter { it.n > 0 }.sortedByDescending { it.n }.forEach { s ->
                    item(key = "s${s.n}") {
                        val eps = sd.episodes.filter { it.season == s.n }
                        val have = eps.count { it.has }
                        val aired = eps.count { it.aired }
                        val sMon = seasonMon[s.n] ?: s.monitored
                        val isOpen = open[s.n] == true
                        GoatCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 5.dp).offset(y = (-60).dp), padding = 14.dp, onClick = { open[s.n] = !isOpen }) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text("Season ${s.n}", style = MaterialTheme.typography.titleSmall, color = g.text)
                                    Text("$have of ${eps.size} episodes" + (if (aired < eps.size) " · ${eps.size - aired} still to air" else ""), style = MaterialTheme.typography.bodySmall, color = g.muted)
                                }
                                if (ctx.user.can("add")) Switch(sMon, { v -> seasonMon[s.n] = v; act(if (v) "Season ${s.n} monitored" else "Season ${s.n} not monitored") {
                                    ctx.api.send("POST", "/api/monitor", buildJsonObject { put("sid", sid); put("kind", "season"); put("id", id); put("season", s.n); put("monitored", v) })
                                } }, colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
                                Icon(if (isOpen) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, null, tint = g.muted)
                            }
                            Spacer(Modifier.height(8.dp))
                            Bar(if (eps.isEmpty()) 0f else have.toFloat() / eps.size, color = if (have == eps.size) g.good else g.primary, height = 4.dp)
                            if (isOpen) {
                                // The whole season: let Sonarr pick, or choose a season pack yourself.
                                if (ctx.user.can("add") && aired > 0) Row(Modifier.padding(top = 4.dp)) {
                                    androidx.compose.material3.TextButton(onClick = {
                                        act("Searching season ${s.n}") { ctx.api.send("POST", "/api/auto", buildJsonObject { put("sid", sid); put("id", id); put("scope", "season"); put("season", s.n) }) }
                                    }) { Icon(Icons.Rounded.Search, null, tint = g.primary, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text(com.bdlnaredi.goatstack.data.tr("Search season"), color = g.primary) }
                                    androidx.compose.material3.TextButton(onClick = { ctx.releases(sid, id, "${x.title} · ${com.bdlnaredi.goatstack.data.tr("Season")} ${s.n}", s.n) }) {
                                        Icon(Icons.Rounded.Search, null, tint = g.primary, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text(com.bdlnaredi.goatstack.data.tr("Choose a release"), color = g.primary) }
                                }
                                if (ctx.user.admin && have > 0) androidx.compose.material3.TextButton(onClick = { delFile = Triple("season", s.n.toLong(), "season ${s.n}") }) {
                                    Icon(Icons.Rounded.Delete, null, tint = g.bad, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text("Delete the season's files", color = g.bad) }
                                Spacer(Modifier.height(8.dp))
                                eps.sortedBy { it.num }.forEach { e ->
                                    val epOpen = openEp[e.id] == true
                                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { openEp[e.id] = !epOpen }.padding(vertical = 7.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(if (e.has) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked, null,
                                                tint = if (e.has) g.good else if (e.aired && e.monitored) g.bad else g.muted, modifier = Modifier.size(18.dp))
                                            Spacer(Modifier.width(10.dp))
                                            Column(Modifier.weight(1f)) {
                                                Text("${e.num}. ${e.title.ifEmpty { "Episode ${e.num}" }}", style = MaterialTheme.typography.bodyMedium, color = g.text, maxLines = if (epOpen) 3 else 1, overflow = TextOverflow.Ellipsis)
                                                Text(listOf(if (e.date.isNotEmpty()) Format.day(e.date) else "", if (e.runtime > 0) "${e.runtime} min" else "", e.quality, if (e.size > 0) Format.bytes(e.size) else "").filter { it.isNotEmpty() }.joinToString(" · "),
                                                    style = MaterialTheme.typography.labelSmall, color = g.muted)
                                            }
                                            pipe.value?.eps?.get(e.id.toString())?.takeIf { it.stage != "done" && it.stage != "missing" }?.let { PipeBadge(it.stage, it.progress) }
                                        }
                                        // The episode's story: a short preview, all of it once tapped. "Hide spoilers" keeps it closed until tapped.
                                        if (e.overview.isNotBlank() && (epOpen || (!ctx.prefs.spoilers && !ctx.user.spoilerFree))) Text(e.overview, style = MaterialTheme.typography.bodySmall, color = g.text.copy(alpha = 0.75f),
                                            maxLines = if (epOpen) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 28.dp, top = 4.dp))
                                        else if (e.overview.isBlank() && epOpen) Text("No description for this episode yet.", style = MaterialTheme.typography.bodySmall, color = g.muted, modifier = Modifier.padding(start = 28.dp, top = 4.dp))
                                        if (epOpen && e.path.isNotEmpty()) Text(e.path, style = MaterialTheme.typography.labelSmall.copy(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace), color = g.muted, modifier = Modifier.padding(start = 28.dp, top = 4.dp))
                                        if (epOpen && ctx.user.admin && e.has) androidx.compose.material3.TextButton(onClick = { delFile = Triple("episode", e.id, "episode ${e.num}") }, modifier = Modifier.padding(start = 20.dp)) {
                                            Icon(Icons.Rounded.Delete, null, tint = g.bad, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text("Delete file", color = g.bad) }
                                        if (epOpen && ctx.user.can("add") && e.aired) Row(Modifier.padding(start = 20.dp, top = 2.dp)) {
                                            if (!e.has) androidx.compose.material3.TextButton(onClick = {
                                                act("Searching for episode ${e.num}") { ctx.api.send("POST", "/api/auto", buildJsonObject { put("sid", sid); put("id", e.id); put("scope", "episode") }) }
                                            }) { Icon(Icons.Rounded.Search, null, tint = g.primary, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text("Search", color = g.primary) }
                                            androidx.compose.material3.TextButton(onClick = { ctx.releases(sid, e.id, "${x.title} · S${s.n.toString().padStart(2, '0')}E${e.num.toString().padStart(2, '0')}") }) {
                                                Icon(Icons.Rounded.Search, null, tint = g.primary, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text("Choose a release", color = g.primary) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        }
        delFile?.let { (k, did, what) -> Confirm(
            "Delete the file${if (k == "season") "s" else ""}?", "The downloaded file${if (k == "season") "s" else ""} of $what ${if (k == "season") "are" else "is"} deleted from the disk. It stays in the library${if (x.monitored) " and may be downloaded again while monitored" else ""}.", "Delete", danger = true,
            onYes = {
                delFile = null
                scope.launch {
                    try {
                        val binned = ctx.api.sendBinned("DELETE", if (k == "season") "/api/files?sid=$sid&kind=season&id=$id&season=$did" else "/api/files?sid=$sid&kind=$k&id=$did")
                        LibCache.lists.remove(sid); reload++
                        toast(if (binned) "Deleted · in the recycle bin, to put back" else "Deleted")
                    } catch (e: Exception) { toast(e.message ?: "That did not work") }
                }
            },
            onNo = { delFile = null },
        ) }
        if (remove) Confirm(
            "Remove ${x.title}?", "It is taken out of ${if (tv) "Sonarr" else "Radarr"} and will not be downloaded again.", "Remove", danger = true,
            extra = { CheckLine("Also delete its files from the disk", withFiles, danger = true) { withFiles = it } },
            onYes = {
                remove = false
                scope.launch {
                    try {
                        val binned = ctx.api.sendBinned("DELETE", "/api/library/$sid/$id?files=${if (withFiles) 1 else 0}")
                        LibCache.lists.remove(sid); toast(if (binned) "Removed · in the recycle bin, to put back" else "Removed"); ctx.back()
                    } catch (e: Exception) { toast(e.message ?: "Could not remove it") }
                }
            },
            onNo = { remove = false },
        )
    }
}
