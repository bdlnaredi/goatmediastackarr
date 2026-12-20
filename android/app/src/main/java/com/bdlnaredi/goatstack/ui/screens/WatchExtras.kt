package com.bdlnaredi.goatstack.ui.screens

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.data.MediaCard
import com.bdlnaredi.goatstack.data.TitleInfo
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.GhostButton
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.PrimaryButton
import com.bdlnaredi.goatstack.ui.SectionTitle
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Scores, Catch me up, spoiler-free, festival rows, Switch profile, AniList, kids ages with India's ratings, voice
// search, and the admin's settings for these (and new-season alerts).

@Serializable data class Scores(val imdb: Double = 0.0, val imdbVotes: Long = 0, val rt: Int = 0, val mc: Int = 0, val via: String = "", val omdb: Boolean = false)
@Serializable data class CatchEp(val season: Int = 0, val number: Int = 0, val title: String = "", val overview: String = "", val date: String = "")
@Serializable data class CatchUp(val none: Boolean = false, val last: CatchEp? = null, val at: Long = 0, val ago: String = "", val recap: List<CatchEp> = emptyList(), val next: CatchEp? = null)
@Serializable data class Festival(val on: Boolean = false, val id: String = "", val name: String = "", val emoji: String = "", val line: String = "", val have: List<MediaCard> = emptyList(), val more: List<MediaCard> = emptyList())
@Serializable data class SwitchUser(val id: String = "", val name: String = "", val kids: Boolean = false, val pin: Boolean = false)
@Serializable data class SwitchList(val on: Boolean = false, val list: List<SwitchUser> = emptyList())
@Serializable data class NewSeasonCfg(val on: Boolean = false, val auto: Boolean = false)
@Serializable data class FestNow(val name: String = "", val line: String = "")
@Serializable data class WatchSettings(val switcher: Boolean = false, val kidsNoPin: Boolean = false, val festivals: Boolean = true, val newSeason: NewSeasonCfg = NewSeasonCfg(), val festival: FestNow? = null)
@Serializable data class NewSeasonFound(val title: String = "", val season: Int = 0)
@Serializable data class NewSeasonCheck(val found: List<NewSeasonFound> = emptyList())
@Serializable data class AniOpts(val send: Boolean = true, val plan: Boolean = true)
@Serializable data class AniSync(val can: Boolean = false, val url: String = "", val connected: Boolean = false, val name: String = "", val last: Long = 0, val error: String = "", val sent: Int = 0, val planned: Int = 0, val opts: AniOpts = AniOpts())
@Serializable data class SyncInfo(val anilist: AniSync = AniSync())
@Serializable data class KeyHint(val on: Boolean = false, val hint: String = "")
@Serializable data class ListKeys(val omdb: KeyHint = KeyHint(), val anilist: String = "")

private fun code(e: CatchEp) = "S%02dE%02d".format(e.season, e.number)

/** Under a title: IMDb, Rotten Tomatoes and Metacritic. */
@Composable
fun ScoresRow(t: TitleInfo) {
    val ctx = LocalCtx.current
    val uri = LocalUriHandler.current
    val data = rememberLoad("scores", t.type, t.id) { runCatching { ctx.api.get<Scores>("/api/scores?type=${t.type}&id=${t.id}&imdb=${t.ids?.imdb.orEmpty()}") }.getOrNull() }
    val s = data.value ?: return
    if (s.imdb <= 0 && s.rt <= 0 && s.mc <= 0) return
    Row(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (s.imdb > 0) ScoreChip("IMDb", "%.1f".format(s.imdb), Color(0xFFF5C518), Modifier.clickable(enabled = !t.ids?.imdb.isNullOrEmpty()) { runCatching { uri.openUri("https://www.imdb.com/title/${t.ids?.imdb}/") } })
        if (s.rt > 0) ScoreChip(if (s.rt >= 60) "🍅" else "🤢", "${s.rt}%", if (s.rt >= 60) Color(0xFFFA320A) else Color(0xFF8BC34A))
        if (s.mc > 0) ScoreChip("MC", "${s.mc}", Color(0xFF66CC33))
    }
}

@Composable
private fun ScoreChip(label: String, value: String, color: Color, modifier: Modifier = Modifier) {
    val g = LocalGoat.current
    Row(modifier.clip(RoundedCornerShape(8.dp)).background(g.muted.copy(alpha = 0.15f)).padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, color = if (label.length > 2) Color.Black else g.text,
            modifier = if (label.length > 2) Modifier.clip(RoundedCornerShape(3.dp)).background(color).padding(horizontal = 4.dp) else Modifier)
        Spacer(Modifier.width(5.dp))
        Text(value, style = MaterialTheme.typography.labelMedium, color = g.text)
    }
}

/** On a show's page: "Catch me up", the last episodes this person watched retold (nothing ahead of them). */
@Composable
fun CatchUpButton(t: TitleInfo, modifier: Modifier = Modifier) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    if (t.type != "tv" || services().none { it.type in setOf("tautulli", "jellyfin", "emby") }) return
    var busy by remember { mutableStateOf(false) }
    var got by remember { mutableStateOf<CatchUp?>(null) }
    GhostButton(if (busy) "Looking…" else "Catch me up", icon = Icons.Rounded.History, enabled = !busy, modifier = modifier, onClick = {
        scope.launch { busy = true; try { got = ctx.api.get<CatchUp>("/api/catchup?id=${t.id}") } catch (e: Exception) { toast(e.message ?: "That did not work") }; busy = false }
    })
    got?.let { d ->
        AlertDialog(onDismissRequest = { got = null }, confirmButton = { TextButton(onClick = { got = null }) { Text("Close") } },
            title = { Text("Catch me up: ${t.title}") },
            text = {
                if (d.none || d.last == null) Text("You have not watched this show here yet (or not in the last year).", color = g.muted)
                else LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    item { Text("You stopped at ${code(d.last)}${if (d.last.title.isNotBlank()) " · " + d.last.title else ""} (${d.ago}).", color = g.text) }
                    items(d.recap) { e ->
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(g.muted.copy(alpha = 0.1f)).padding(10.dp)) {
                            Text(code(e) + if (e.title.isNotBlank()) " · " + e.title else "", style = MaterialTheme.typography.titleSmall, color = g.text)
                            Text(e.overview.ifBlank { "No story written for this one." }, style = MaterialTheme.typography.bodySmall, color = g.text.copy(alpha = 0.85f))
                        }
                    }
                    item { Text(d.next?.let { "Next up: ${code(it)}${if (it.title.isNotBlank()) " · " + it.title else ""}" } ?: "That was the last episode out so far.", color = g.primary) }
                }
            })
    }
}

/** Home: the festival of these days (Diwali, Holi, Eid, Christmas…), its movies here and some to ask for. */
@Composable
fun FestivalRow() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val data = rememberLoad("festival") { runCatching { ctx.api.get<Festival>("/api/festival") }.getOrNull() }
    val f = data.value ?: return
    if (!f.on || (f.have.isEmpty() && f.more.isEmpty())) return
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        SectionTitle("${f.emoji} ${f.line}")
        listOf("Here to watch" to f.have, "To ask for" to f.more).filter { it.second.isNotEmpty() }.forEach { (label, l) ->
            Text(label, style = MaterialTheme.typography.labelMedium, color = g.muted, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                items(l, key = { "fest${it.type}${it.id}" }) { x -> MediaPoster(x, Modifier.width(112.dp)) }
            }
        }
    }
}

/** "Who's watching?": the profiles this phone may switch to; a PIN for those that have one. */
@Composable
fun SwitchProfileScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val data = rememberLoad("switch") { ctx.api.get<SwitchList>("/api/switch") }
    var pick by remember { mutableStateOf<SwitchUser?>(null) }
    var pin by remember { mutableStateOf("") }
    var err by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    fun go(u: SwitchUser, p: String) = scope.launch {
        busy = true; err = ""
        try { ctx.app.switchTo(u.id, p) } catch (e: Exception) { err = e.message ?: "That did not work"; pin = "" }
        busy = false
    }
    Box(Modifier.fillMaxSize()) {
    Column(Modifier.fillMaxSize()) {
        BackPage("Who's watching?", "Switch profile on this phone")
        com.bdlnaredi.goatstack.ui.LoadView(data) { d ->
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (d.list.isEmpty()) item {
                    Text("No other profile can be switched to here. A profile shows up once it has a PIN (Settings, PIN)" + if (ctx.user.admin) ", or is a kids profile when you allow that (More, Shared screens)." else ".", color = g.muted)
                }
                items(d.list, key = { it.id }) { u ->
                    GoatCard(Modifier.fillMaxWidth(), onClick = { if (!busy) { if (u.pin) { pick = u; pin = ""; err = "" } else go(u, "") } }, padding = 14.dp) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(44.dp).clip(CircleShape).background(g.primary), contentAlignment = Alignment.Center) {
                                Text(u.name.take(1).uppercase(), color = g.onPrimary, style = MaterialTheme.typography.titleMedium)
                            }
                            Spacer(Modifier.width(12.dp))
                            Text(u.name, style = MaterialTheme.typography.titleMedium, color = g.text, modifier = Modifier.weight(1f))
                            if (u.kids) Badge("Kids", g.good)
                            if (u.pin) { Spacer(Modifier.width(6.dp)); Badge("PIN", g.muted) }
                        }
                    }
                }
                if (err.isNotEmpty() && pick == null) item { Text(err, color = g.bad) }
            }
        }
    }
    // The PIN on a number pad over the page (four digits switch straight away).
    pick?.let { u ->
        Box(Modifier.fillMaxSize().background(g.bg.copy(alpha = 0.97f)).clickable(enabled = true) {}, contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                Text("PIN for ${u.name}", style = MaterialTheme.typography.headlineSmall, color = g.text)
                Row(Modifier.padding(vertical = 18.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    repeat(4) { i -> Box(Modifier.size(14.dp).clip(CircleShape).background(if (i < pin.length) g.text else g.muted.copy(alpha = 0.3f))) }
                }
                Text(err.ifEmpty { " " }, color = g.bad, style = MaterialTheme.typography.bodySmall)
                for (row in listOf(listOf("1", "2", "3"), listOf("4", "5", "6"), listOf("7", "8", "9"), listOf("x", "0", "<"))) {
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), modifier = Modifier.padding(vertical = 6.dp)) {
                        for (k in row) Box(Modifier.size(64.dp).clip(CircleShape).background(g.card).clickable(enabled = !busy) {
                            when (k) {
                                "x" -> { pick = null; pin = ""; err = "" }
                                "<" -> pin = pin.dropLast(1)
                                else -> { err = ""; pin = (pin + k).take(4); if (pin.length == 4) go(u, pin) }
                            }
                        }, contentAlignment = Alignment.Center) {
                            Text(when (k) { "x" -> "✕"; "<" -> "⌫"; else -> k }, style = MaterialTheme.typography.titleLarge, color = g.text)
                        }
                    }
                }
            }
        }
    }
}
}

@Composable
private fun ToggleLine(title: String, text: String, on: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    val g = LocalGoat.current
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 4.dp)) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = if (enabled) g.text else g.muted)
            if (text.isNotBlank()) Text(text, style = MaterialTheme.typography.labelSmall, color = g.muted)
        }
        Switch(on, onChange, enabled = enabled, colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
    }
}

/** Your profile: spoiler-free mode, and Switch profile when it is on. */
@Composable
fun SpoilerCard() {
    val ctx = LocalCtx.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var on by remember { mutableStateOf(ctx.user.spoilerFree) }
    GoatCard(Modifier.fillMaxWidth()) {
        ToggleLine("Spoiler-free", "Hide the story and pictures of episodes you have not watched yet. A tap shows them.", on) { v ->
            on = v
            scope.launch { try { ctx.api.send("PUT", "/api/me/spoilers", buildJsonObject { put("on", v) }); ctx.app.refresh(); toast(if (v) "Spoiler-free is on" else "Spoiler-free is off") } catch (e: Exception) { on = !v; toast(e.message ?: "That did not work") } }
        }
        if (ctx.user.switcher) GhostButton("Switch profile", icon = Icons.Rounded.Person, modifier = Modifier.padding(top = 6.dp), onClick = { ctx.go("switch") })
    }
}

/** Your profile: AniList. What you finish of anime is marked there; your Planning list joins your watchlist. */
@Composable
fun AniListCard() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val uri = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad("anilist") { runCatching { ctx.api.get<SyncInfo>("/api/me/sync").anilist }.getOrNull() }
    val a = data.value ?: return
    if (!a.can && !a.connected) return
    var token by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    fun put(body: kotlinx.serialization.json.JsonObject, ok: String) = scope.launch {
        busy = true; try { ctx.api.send("PUT", "/api/me/sync", body); toast(ok); data.reload() } catch (e: Exception) { toast(e.message ?: "That did not work") }; busy = false
    }
    GoatCard(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("AniList", style = MaterialTheme.typography.titleSmall, color = g.text, modifier = Modifier.weight(1f))
            if (a.connected) Badge(a.name.ifBlank { "Connected" }, g.good)
        }
        if (a.connected) {
            Text(listOfNotNull(if (a.sent > 0) "${a.sent} episodes marked" else null, if (a.planned > 0) "${a.planned} from your Planning list" else null, a.error.ifBlank { null }).joinToString(" · ").ifBlank { "Connected. Checked every half hour." },
                style = MaterialTheme.typography.labelSmall, color = if (a.error.isNotBlank()) g.bad else g.muted)
            ToggleLine("Mark anime I finish", "On your AniList, episode by episode", a.opts.send) { v -> put(buildJsonObject { put("anilistOpts", buildJsonObject { put("send", v); put("plan", a.opts.plan) }) }, "Saved") }
            ToggleLine("My Planning list", "Joins my watchlist here", a.opts.plan) { v -> put(buildJsonObject { put("anilistOpts", buildJsonObject { put("send", a.opts.send); put("plan", v) }) }, "Saved") }
            GhostButton("Disconnect", enabled = !busy, onClick = { put(buildJsonObject { put("anilist", "") }, "AniList disconnected") })
        } else {
            Text("1. Open AniList and allow GoatMediaStackarr. 2. Copy the long token it shows and paste it here.", style = MaterialTheme.typography.labelSmall, color = g.muted)
            GhostButton("Open AniList", modifier = Modifier.padding(vertical = 4.dp), onClick = { runCatching { uri.openUri(a.url) } })
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(token, { token = it.trim() }, placeholder = { Text("Token from AniList") }, singleLine = true, modifier = Modifier.weight(1f))
                GhostButton("Connect", enabled = token.length >= 20 && !busy, onClick = { put(buildJsonObject { put("anilist", token) }, "AniList connected") })
            }
        }
    }
}

/** Kids ages, with what each allows in India's (CBFC) and the US ratings. */
val KID_AGES = listOf(4 to "4 · U, G", 7 to "7 · U, UA 7+, PG", 10 to "10 · UA 7+, PG", 13 to "13 · UA 13+, PG-13", 16 to "16 · UA 16+, TV-14")

/** An admin, on a kids profile's page: up to which age (India's ratings count too). */
@Composable
fun KidsAgeCard(u: com.bdlnaredi.goatstack.data.Profile2, reload: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val k = u.kids ?: return
    GoatCard(Modifier.fillMaxWidth()) {
        Text("Kids profile", style = MaterialTheme.typography.titleSmall, color = g.text)
        Text("Only titles rated for this age. Indian ratings count too (U, UA 7+, UA 13+, UA 16+, A): in Plex, set the library's certification country to India.", style = MaterialTheme.typography.labelSmall, color = g.muted)
        Spacer(Modifier.height(8.dp))
        MenuChip(KID_AGES, k.age, { a -> scope.launch { try { ctx.api.send("PUT", "/api/users/${u.id}", buildJsonObject { put("kids", buildJsonObject { put("age", a) }) }); toast("Saved"); reload() } catch (e: Exception) { toast(e.message ?: "That did not work") } } },
            Icons.Rounded.Person, "Up to age")
    }
}

/** A microphone by a search box: Android's own speech typing; what was heard is searched for. */
@Composable
fun VoiceButton(onText: (String) -> Unit) {
    val g = LocalGoat.current
    val toast = toaster()
    val launch = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.trim()?.takeIf { it.isNotEmpty() }?.let(onText)
    }
    IconButton(onClick = {
        val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN").putExtra(RecognizerIntent.EXTRA_PROMPT, "Say a show or movie")
        try { launch.launch(i) } catch (_: ActivityNotFoundException) { toast("Voice typing is not on this phone (it comes with the Google app)") }
    }) { Icon(Icons.Rounded.Mic, "Search by voice", tint = g.primary) }
}

/** Admins: Switch profile, festival rows, new seasons, and the OMDb and AniList keys. */
@Composable
fun WatchSettingsScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad("watchsettings") { ctx.api.get<WatchSettings>("/api/watchsettings") }
    val keys = rememberLoad("listkeys") { runCatching { ctx.api.get<ListKeys>("/api/listsettings") }.getOrDefault(ListKeys()) }
    var found by remember { mutableStateOf<String?>(null) }
    fun save(c: WatchSettings) = scope.launch {
        try {
            ctx.api.send("PUT", "/api/watchsettings", buildJsonObject {
                put("switcher", c.switcher); put("kidsNoPin", c.kidsNoPin); put("festivals", c.festivals)
                put("newSeason", buildJsonObject { put("on", c.newSeason.on); put("auto", c.newSeason.auto) })
            }); toast("Saved"); data.reload(); ctx.app.refresh()
        } catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    fun key(name: String, v: String) = scope.launch {
        try { ctx.api.send("PUT", "/api/listsettings", buildJsonObject { put(name, v) }); toast(if (v.isEmpty()) "Removed" else "Saved"); keys.reload() } catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    Column(Modifier.fillMaxSize()) {
        BackPage("Shared screens and seasons", "Switch profile, festivals, new seasons, scores, AniList")
        com.bdlnaredi.goatstack.ui.LoadView(data) { c ->
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    GoatCard(Modifier.fillMaxWidth()) {
                        ToggleLine("Switch profile", "\"Who's watching?\" on shared TVs and phones: to a profile with a PIN, by typing its PIN. Never to admins or profiles with two-step sign-in.", c.switcher) { save(c.copy(switcher = it)) }
                        ToggleLine("Kids profiles without a PIN too", "No PIN needed to switch to them", c.kidsNoPin, enabled = c.switcher) { save(c.copy(kidsNoPin = it)) }
                    }
                }
                item {
                    GoatCard(Modifier.fillMaxWidth()) {
                        ToggleLine("Festival rows on Home", (c.festival?.let { "Now: ${it.line}. " } ?: "") + "Diwali, Holi, Navratri, Eid, Christmas, New Year, Republic and Independence Day. Needs a TMDB key.", c.festivals) { save(c.copy(festivals = it)) }
                    }
                }
                item {
                    GoatCard(Modifier.fillMaxWidth()) {
                        ToggleLine("New seasons", "Tell the people who watched a show when it gets a new season", c.newSeason.on) { save(c.copy(newSeason = c.newSeason.copy(on = it))) }
                        ToggleLine("And download it", "The new season is monitored in Sonarr and looked for", c.newSeason.auto, enabled = c.newSeason.on) { save(c.copy(newSeason = c.newSeason.copy(auto = it))) }
                        GhostButton("Check now", onClick = {
                            scope.launch { try { val r = ctx.api.post<NewSeasonCheck>("/api/newseason/check"); found = if (r.found.isEmpty()) "Nothing new. (The first check only notes what each show has.)" else r.found.joinToString(", ") { "${it.title} season ${it.season}" } } catch (e: Exception) { toast(e.message ?: "That did not work") } }
                        })
                        found?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = g.muted) }
                    }
                }
                item {
                    val k = keys.value ?: ListKeys()
                    var omdb by remember { mutableStateOf("") }
                    var ani by remember(k.anilist) { mutableStateOf(k.anilist) }
                    GoatCard(Modifier.fillMaxWidth()) {
                        Text("Scores (OMDb)", style = MaterialTheme.typography.titleSmall, color = g.text)
                        Text(if (k.omdb.on) "Saved ${k.omdb.hint}. IMDb, Rotten Tomatoes and Metacritic show on title pages." else "A free key from omdbapi.com shows IMDb, Rotten Tomatoes and Metacritic on every title page. Without one, movies in Radarr still show Radarr's.",
                            style = MaterialTheme.typography.labelSmall, color = g.muted)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(omdb, { omdb = it.trim() }, placeholder = { Text("OMDb key") }, singleLine = true, modifier = Modifier.weight(1f))
                            GhostButton("Save", enabled = omdb.length >= 6, onClick = { key("omdb", omdb); omdb = "" })
                        }
                        Spacer(Modifier.height(12.dp))
                        Text("AniList app", style = MaterialTheme.typography.titleSmall, color = g.text)
                        Text("Make a client at anilist.co, Settings, Developer, with the redirect URL https://anilist.co/api/v2/oauth/pin. Its ID (a number) lets each person connect their AniList.", style = MaterialTheme.typography.labelSmall, color = g.muted)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(ani, { ani = it.filter { c -> c.isDigit() } }, placeholder = { Text("Client ID") }, singleLine = true, modifier = Modifier.weight(1f))
                            GhostButton("Save", onClick = { key("anilist", ani) })
                        }
                    }
                }
            }
        }
    }
}
