package com.bdlnaredi.goatstack.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.Casino
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Subtitles
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.data.Bedtime
import com.bdlnaredi.goatstack.data.FollowResult
import com.bdlnaredi.goatstack.data.HistoryInfo
import com.bdlnaredi.goatstack.data.HistoryResult
import com.bdlnaredi.goatstack.data.PersonInfo
import com.bdlnaredi.goatstack.data.PlayLangs
import com.bdlnaredi.goatstack.data.Profile2
import com.bdlnaredi.goatstack.data.Surprise
import com.bdlnaredi.goatstack.ui.Format
import com.bdlnaredi.goatstack.ui.GhostButton
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.Poster
import com.bdlnaredi.goatstack.ui.PrimaryButton
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// ---------- Bedtime ----------

/** At the top of Home while it is bedtime for this profile. */
@Composable
fun BedtimeBanner() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    Row(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(g.accent.copy(alpha = 0.18f)).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.Bedtime, null, tint = g.accent)
        Spacer(Modifier.width(12.dp))
        Text("It is bedtime: nothing plays until ${ctx.user.bedtime?.to ?: "the morning"}. Sleep well!", style = MaterialTheme.typography.bodyMedium, color = g.text)
    }
}

private val BED_FROM = listOf("19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00", "22:30", "23:00", "23:30", "00:00")
private val BED_TO = listOf("05:00", "05:30", "06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00")

/** An admin sets a profile's bedtime (on its profile page). */
@Composable
fun BedtimeCard(u: Profile2, reload: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val b = u.bedtime
    fun save(v: Bedtime?) = scope.launch {
        try {
            ctx.api.send("PUT", "/api/users/${u.id}", buildJsonObject {
                if (v == null) put("bedtime", JsonNull) else put("bedtime", buildJsonObject { put("from", v.from); put("to", v.to); put("school", v.school) })
            }); toast("Saved"); reload()
        } catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    GoatCard(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Bedtime", style = MaterialTheme.typography.titleSmall, color = g.text)
                Text("Nothing plays in these hours (by the server clock): Plex and Jellyfin stop with a message and the app's player waits.", style = MaterialTheme.typography.labelSmall, color = g.muted)
            }
            Switch(b != null, { on -> save(if (on) Bedtime() else null) }, colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
        }
        if (b != null) {
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MenuChip(BED_FROM.map { it to "From $it" }, b.from, { save(b.copy(from = it)) }, Icons.Rounded.Bedtime, "From", Modifier.weight(1f))
                MenuChip(BED_TO.map { it to "To $it" }, b.to, { save(b.copy(to = it)) }, Icons.Rounded.Schedule, "To", Modifier.weight(1f))
            }
            CheckLine("School nights only (Sunday to Thursday)", b.school) { save(b.copy(school = it)) }
        }
    }
}

// ---------- Surprise me ----------

private val MOODS = listOf("" to "Any mood", "funny" to "Funny", "exciting" to "Exciting", "feelgood" to "Feel-good", "thoughtful" to "Thoughtful", "scary" to "Scary", "mindbending" to "Mind-bending")

/** A button on Home that opens Surprise me. */
@Composable
fun SurpriseButton(modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    GhostButton("Surprise me", icon = Icons.Rounded.Casino, modifier = modifier, onClick = { open = true })
    if (open) SurpriseDialog { open = false }
}

/** Three titles from the library this person has not watched, with what kind, how long, mood and family-friendly. */
@Composable
fun SurpriseDialog(onClose: () -> Unit) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val sp = LocalContext.current.getSharedPreferences("surprise", android.content.Context.MODE_PRIVATE)
    var kind by remember { mutableStateOf(sp.getString("kind", "any")!!) }
    var max by remember { mutableIntStateOf(sp.getInt("max", 0)) }
    var mood by remember { mutableStateOf(sp.getString("mood", "")!!) }
    var family by remember { mutableStateOf(sp.getBoolean("family", false)) }
    var again by remember { mutableIntStateOf(0) }
    LaunchedEffect(kind, max, mood, family) { sp.edit().putString("kind", kind).putInt("max", max).putString("mood", mood).putBoolean("family", family).apply() }
    val data = rememberLoad(kind, max, mood, family, again) { ctx.api.get<Surprise>("/api/surprise?kind=$kind&max=$max&mood=$mood&family=${if (family) 1 else 0}") }
    AlertDialog(onDismissRequest = onClose, containerColor = g.card,
        title = { Text("Surprise me", color = g.text) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MenuChip(listOf("any" to "Movie or show", "movie" to "A movie", "tv" to "A show"), kind, { kind = it }, Icons.Rounded.FilterList, "What", Modifier.weight(1f))
                    MenuChip(listOf(0 to "Any length", 45 to "Under 45 min", 90 to "Under 1½ h", 120 to "Under 2 h"), max, { max = it }, Icons.Rounded.Timer, "Length", Modifier.weight(1f))
                }
                MenuChip(MOODS, mood, { mood = it }, Icons.Rounded.Casino, "Mood")
                if (ctx.user.kids == null) CheckLine("Family-friendly", family) { family = it }
                val d = data.value
                when {
                    d == null -> Text("Picking…", color = g.muted)
                    d.picks.isEmpty() -> Text("Nothing fits. Try other choices.", color = g.muted)
                    else -> d.picks.forEachIndexed { i, x ->
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if (i == 0) g.primary.copy(alpha = 0.12f) else g.surface)
                            .clickable { onClose(); ctx.title(x.type, x.id) }.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Poster(x.poster, x.title, Modifier.width(if (i == 0) 70.dp else 44.dp), corner = 8.dp)
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(x.title, style = if (i == 0) MaterialTheme.typography.titleMedium else MaterialTheme.typography.titleSmall, color = g.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text(listOfNotNull(x.year.takeIf { it > 0 }?.toString(), if (x.type == "tv") "${x.seasons.coerceAtLeast(1)} season${if (x.seasons == 1) "" else "s"}" else x.runtime.takeIf { it > 0 }?.let { "$it min" },
                                    x.genres.take(2).joinToString(", ").ifEmpty { null }).joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = g.muted)
                                if (i == 0 && x.overview.isNotBlank()) Text(x.overview, style = MaterialTheme.typography.bodySmall, color = g.text.copy(alpha = 0.8f), maxLines = 3, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { again++ }) { Text("Another", color = g.primary) } },
        dismissButton = { TextButton(onClick = onClose) { Text("Close", color = g.muted) } })
}

// ---------- Following a person ----------

/** Follow on a person's page, and "ask for their new ones by itself". */
@Composable
fun FollowRow(p: PersonInfo) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var on by remember(p.id) { mutableStateOf(p.follow.on) }
    var auto by remember(p.id) { mutableStateOf(p.follow.auto) }
    if (ctx.user.kids != null) return
    fun set(f: Boolean, a: Boolean) = scope.launch {
        try {
            val r = if (f) ctx.api.post<FollowResult>("/api/people/${p.id}/follow", buildJsonObject { put("name", p.name); put("photo", p.photo); put("auto", a) })
            else { ctx.api.send("DELETE", "/api/people/${p.id}/follow"); FollowResult(false, false) }
            on = r.following; auto = r.auto
            if (f && !a) toast("Following ${p.name}. You hear when they have something new.")
        } catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    Column(Modifier.padding(top = 8.dp)) {
        if (on) GhostButton("Following", icon = Icons.Rounded.Check, color = g.primary, onClick = { set(false, false) })
        else PrimaryButton("Follow", icon = Icons.Rounded.PersonAdd, onClick = { set(true, false) })
        if (on && ctx.user.can("request")) CheckLine("Ask for their new ones by itself", auto) { set(true, it) }
    }
}

// ---------- Your profile: player languages and watched elsewhere ----------

/** The sound the app's player starts with (the first of these the video has) and subtitles. */
@Composable
fun PlayerLangsCard() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad { ctx.api.get<PlayLangs>("/api/me/langs") }
    val d = data.value ?: return
    fun save(audio: List<String>, subs: String) = scope.launch {
        try { ctx.api.send("PUT", "/api/me/langs", buildJsonObject { put("audio", JsonArray(audio.filter { it.isNotEmpty() }.map { JsonPrimitive(it) })); put("subs", subs) }); data.reload(); toast("Saved") }
        catch (e: Exception) { toast(e.message ?: "That did not work") }
    }
    val opts = listOf("" to "—") + d.all.map { it.code to it.name }
    GoatCard(Modifier.fillMaxWidth()) {
        Text("Player languages", style = MaterialTheme.typography.titleSmall, color = g.text)
        Text("The player starts in the first of these the video has (handy for Hindi dubs).", style = MaterialTheme.typography.labelSmall, color = g.muted)
        Spacer(Modifier.height(8.dp))
        val a = (d.audio + listOf("", "", "")).take(3)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            (0..2).forEach { i ->
                MenuChip(if (i == 0) listOf("" to "As the video says") + d.all.map { it.code to it.name } else opts, a[i],
                    { v -> save(a.toMutableList().also { it[i] = v }, d.subs) }, Icons.Rounded.Language, if (i == 0) "Sound" else "else", Modifier.weight(1f))
            }
        }
        Spacer(Modifier.height(6.dp))
        MenuChip(listOf("" to "Subtitles off") + d.all.map { it.code to "Subtitles: ${it.name}" }, d.subs, { save(d.audio, it) }, Icons.Rounded.Subtitles, "Subtitles")
    }
}

/** Bring in what was watched on Letterboxd, Netflix or Trakt (counted for Surprise me and For you). */
@Composable
fun WatchedElsewhereCard() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val data = rememberLoad { ctx.api.get<HistoryInfo>("/api/me/history") }
    var busy by remember { mutableStateOf(false) }
    fun send(body: kotlinx.serialization.json.JsonObject) = scope.launch {
        busy = true
        try { val r = ctx.api.post<HistoryResult>("/api/me/history", body); toast("${r.found} of ${r.titles} titles found"); data.reload() }
        catch (e: Exception) { toast(e.message ?: "That did not work") }
        busy = false
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) scope.launch {
            val text = withContext(Dispatchers.IO) { runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes().take(10_000_000).toByteArray().decodeToString() } }.getOrNull() }
            if (text == null) toast("Could not read that file") else send(buildJsonObject { put("csv", text) })
        }
    }
    val d = data.value ?: HistoryInfo()
    GoatCard(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.History, null, tint = g.primary)
            Spacer(Modifier.width(10.dp))
            Text("Watched elsewhere", style = MaterialTheme.typography.titleSmall, color = g.text)
        }
        Text("Letterboxd's watched.csv (Settings → Data → Export) or Netflix's NetflixViewingHistory.csv (Profile → Viewing activity → Download all).", style = MaterialTheme.typography.labelSmall, color = g.muted)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton(if (busy) "Matching…" else "Choose a file", enabled = !busy, modifier = Modifier.weight(1f), onClick = { pick.launch("*/*") })
            if (d.trakt) GhostButton("From Trakt", enabled = !busy, modifier = Modifier.weight(1f), onClick = { send(buildJsonObject { put("source", "trakt") }) })
            if (d.refract) GhostButton("From Refract", enabled = !busy, modifier = Modifier.weight(1f), onClick = { send(buildJsonObject { put("source", "refract") }) })
        }
        // Refract (getrefract.app): connect with a personal key; then its history comes in and what you finish goes to it.
        if (!d.refract) {
            var key by remember { mutableStateOf("") }
            Spacer(Modifier.height(10.dp))
            Text("Refract: paste a personal key (Refract → Settings → Developers → Personal keys) and what you watch is tracked there too.", style = MaterialTheme.typography.labelSmall, color = g.muted)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                androidx.compose.material3.OutlinedTextField(key, { key = it.trim() }, placeholder = { Text("rfk_…") }, singleLine = true, modifier = Modifier.weight(1f))
                GhostButton("Connect", enabled = key.startsWith("rfk_") && !busy, onClick = {
                    scope.launch {
                        busy = true
                        try { ctx.api.send("PUT", "/api/me/sync", buildJsonObject { put("refract", key) }); toast("Refract connected. Your history is coming in."); data.reload() }
                        catch (e: Exception) { toast(e.message ?: "That did not work") }
                        busy = false
                    }
                })
            }
        }
        Text(if (d.count > 0) "${d.count} titles counted as watched" + (d.last?.let { " · last from ${it.kind.replaceFirstChar { c -> c.uppercase() }}, ${Format.ago(it.at)}" } ?: "") else "Nothing brought in yet.",
            style = MaterialTheme.typography.labelSmall, color = g.muted, modifier = Modifier.padding(top = 6.dp))
    }
}
