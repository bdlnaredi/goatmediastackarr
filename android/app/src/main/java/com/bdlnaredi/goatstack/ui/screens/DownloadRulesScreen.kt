package com.bdlnaredi.goatstack.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.data.tr
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LoadView
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.Format
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

private fun JsonObject.b(k: String) = (this[k] as? JsonPrimitive)?.booleanOrNull == true
private fun JsonObject.n(k: String) = ((this[k] as? JsonPrimitive)?.doubleOrNull ?: 0.0).toInt()
private fun JsonObject.o(k: String) = (this[k] as? JsonObject) ?: JsonObject(emptyMap())
private fun JsonObject.with(k: String, v: Any): JsonObject = JsonObject(this + (k to when (v) { is Boolean -> JsonPrimitive(v); is Number -> JsonPrimitive(v); else -> JsonPrimitive(v.toString()) } as JsonElement))

/** The admins' download rules, each part with its own on/off switch: stopping public torrents when done, removing stuck
 *  downloads, the disk guard, Recyclarr, and how Remove works. The same as Settings → Download rules on the web page. */
@Composable
fun DownloadRulesScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    val rules = rememberLoad(Unit) { ctx.api.get<JsonObject>("/api/dlrules") }
    val pub = rememberLoad(Unit) { ctx.api.get<JsonObject>("/api/pubstop") }
    val rm = rememberLoad(Unit) { ctx.api.get<JsonObject>("/api/dlremove") }
    val sv = rememberLoad(Unit) { ctx.api.get<JsonObject>("/api/saver") }
    fun save(path: String, body: JsonObject, reload: () -> Unit) = scope.launch {
        try { ctx.api.send("PUT", path, body); toast(tr("Saved")) } catch (e: Exception) { toast(e.message ?: "Could not save") }
        reload()
    }
    var find by rememberSaveable { mutableStateOf("") }
    androidx.compose.runtime.CompositionLocalProvider(LocalFind provides find) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 32.dp)) {
        item { BackPage("Download rules", "Tap a section to open it") }
        item("find") {
            androidx.compose.material3.OutlinedTextField(find, { find = it }, placeholder = { Text(tr("Find a setting: audio, seeding, speed…")) }, singleLine = true,
                leadingIcon = { Icon(Icons.Rounded.Search, null, tint = g.muted) },
                trailingIcon = { if (find.isNotEmpty()) androidx.compose.material3.IconButton(onClick = { find = "" }) { Icon(Icons.Rounded.Close, tr("Clear"), tint = g.muted) } },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp))
        }
        item("ratio") { RatioKeeperPart() }
        if (ctx.user.admin) { item("logins") { LoginsPart() }; item("freeleech") { FreeleechPart() }; item("energy") { EnergyPart() } }
        item {
            LoadView(pub, Modifier.padding(16.dp)) { p ->
                Part("Stop public torrents when done", "A torrent from a public tracker stops as soon as it has finished downloading; private trackers keep seeding.") {
                    Toggle("Stop finished public torrents", p.b("on")) { on -> save("/api/pubstop", buildJsonObject { put("on", on); put("cats", p["cats"] ?: kotlinx.serialization.json.JsonArray(emptyList())) }, pub.reload) }
                }
            }
        }
        item {
            LoadView(rules, Modifier.padding(16.dp)) { r ->
                Column {
                    val st = r.o("stuck")
                    val setStuck = { o: JsonObject -> save("/api/dlrules", buildJsonObject { put("stuck", o) }, rules.reload) }
                    Part("Stuck downloads", "A download that has not moved for hours is removed, and Sonarr or Radarr look for another release.") {
                        Toggle("Remove stuck downloads", st.b("on")) { setStuck(st.with("on", it)) }
                        Stepper("After", st.n("hours"), "hours without progress", 1, 168) { setStuck(st.with("hours", it)) }
                        CheckLine(tr("Removed by the tracker (unregistered): at once"), st.b("unreg")) { setStuck(st.with("unreg", it)) }
                        CheckLine(tr("Stuck fetching its details"), st.b("meta")) { setStuck(st.with("meta", it)) }
                        CheckLine(tr("Stalled: nothing downloaded at all"), st.b("stalled")) { setStuck(st.with("stalled", it)) }
                        CheckLine(tr("Only what Sonarr, Radarr or Lidarr asked for"), st.b("onlyArr")) { setStuck(st.with("onlyArr", it)) }
                        CheckLine(tr("Blocklist the release"), st.b("block")) { setStuck(st.with("block", it)) }
                        CheckLine(tr("Search for another release"), st.b("search")) { setStuck(st.with("search", it)) }
                    }
                    val dk = r.o("disk")
                    Part("Disk guard", "When the downloads or media disk is nearly full, downloads pause, and carry on once there is room again.") {
                        Toggle("Pause downloads when a disk is nearly full", dk.b("on")) { save("/api/dlrules", buildJsonObject { put("disk", dk.with("on", it)) }, rules.reload) }
                        Stepper("When less than", dk.n("minGB"), "GB is free", 1, 10000, step = 5) { save("/api/dlrules", buildJsonObject { put("disk", dk.with("minGB", it)) }, rules.reload) }
                        if (r["diskPaused"] is JsonObject) Text(tr("Downloads are paused now: the disk is nearly full."), color = g.bad, style = MaterialTheme.typography.bodySmall)
                    }
                    val rc = r.o("recyclarr")
                    val last = r["recyLast"] as? JsonObject
                    Part("Recyclarr: better quality settings", "Keeps Sonarr's and Radarr's quality settings to the TRaSH Guides' recommendations, once a day.") {
                        Toggle("Keep the quality settings up to date", rc.b("on")) { save("/api/dlrules", buildJsonObject { put("recyclarr", rc.with("on", it)) }, rules.reload) }
                        if (r.b("recyRunning")) Text(tr("Updating now…"), color = g.muted, style = MaterialTheme.typography.bodySmall)
                        else if (last != null) Text(tr(if (last.b("ok")) "Last update worked" else "Last try failed: see the web page for what it said"), color = if (last.b("ok")) g.muted else g.bad, style = MaterialTheme.typography.bodySmall)
                        if (rc.b("on")) TextButton(onClick = { scope.launch { try { ctx.api.send("POST", "/api/dlrules/recyclarr"); toast(tr("Updating now…")) } catch (e: Exception) { toast(e.message ?: "") }; rules.reload() } }) { Text(tr("Update now"), color = g.primary) }
                    }
                }
            }
        }
        item {
            LoadView(sv, Modifier.padding(16.dp)) { d ->
                val c = d.o("cfg")
                val run = d["running"] as? JsonObject
                Part("Space saver", "Big video files are re-encoded to H.265 at night, about half the space for the same picture. The old file goes to the recycle bin.") {
                    Toggle("Make big files smaller at night", c.b("on")) { save("/api/saver", c.with("on", it), sv.reload) }
                    Text(tr("From") + " %02d:00 ".format(c.n("start")) + tr("to") + " %02d:00".format(c.n("end")) + " · " + tr("files of at least") + " ${c.n("minGB")} GB", color = g.muted, style = MaterialTheme.typography.bodySmall)
                    val saved = (((d["saved"] as? JsonPrimitive)?.doubleOrNull ?: 0.0) / 1e9)
                    Text(tr("Saved so far") + ": " + "%.1f GB".format(saved) + " · " + tr("Waiting") + ": ${d.n("waiting")}", color = g.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 6.dp))
                    if (run != null) Text("${(run["name"] as? JsonPrimitive)?.content ?: ""} · ${run.n("pct")}%", color = g.primary, style = MaterialTheme.typography.bodySmall)
                    if (c.b("on")) TextButton(onClick = { scope.launch { try { ctx.api.send("POST", if (run != null || d.b("force")) "/api/saver/pause" else "/api/saver/run") } catch (e: Exception) { toast(e.message ?: "") }; sv.reload() } }) {
                        Text(tr(if (run != null || d.b("force")) "Pause until tomorrow night" else "Run now"), color = g.primary)
                    }
                    Text(tr("When, which files and the quality: on the web page."), color = g.muted, style = MaterialTheme.typography.labelSmall)
                }
            }
        }
        item {
            LoadView(rm, Modifier.padding(16.dp)) { c ->
                val setRm = { k: String, v: Boolean -> save("/api/dlremove", c.with(k, v), rm.reload) }
                Part("Removing downloads", "How Remove works on the Downloads page.") {
                    Toggle("Ask what to do when removing", c.b("ask")) { setRm("ask", it) }
                    Text(tr("Ticked to start with"), style = MaterialTheme.typography.labelLarge, color = g.muted, modifier = Modifier.padding(top = 8.dp))
                    CheckLine(tr("Delete the downloaded files"), c.b("files")) { setRm("files", it) }
                    CheckLine(tr("Also remove from Sonarr / Radarr"), c.b("arr")) { setRm("arr", it) }
                    CheckLine(tr("Blocklist the release"), c.b("block")) { setRm("block", it) }
                    CheckLine(tr("Search for another"), c.b("search")) { setRm("search", it) }
                    Toggle("Select several at once (web page)", c.b("multi")) { setRm("multi", it) }
                    Toggle("Remove in the background", c.b("bg")) { setRm("bg", it) }
                }
            }
        }
    }
    }
}

/** What is typed in "Find a setting": only the sections that mention it show, opened. */
private val LocalFind = androidx.compose.runtime.compositionLocalOf { "" }

/** One section: its name and a line about it; tapped, it opens (each one remembered on this phone while the app runs). */
@Composable
private fun Part(title: String, text: String, content: @Composable () -> Unit) {
    val g = LocalGoat.current
    val find = LocalFind.current.trim().lowercase()
    if (find.isNotEmpty() && find !in tr(title).lowercase() && find !in tr(text).lowercase()) return
    var open by androidx.compose.runtime.saveable.rememberSaveable(title) { mutableStateOf(false) }
    val shown = open || find.isNotEmpty()
    GoatCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), onClick = if (shown && find.isEmpty()) null else ({ open = true })) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable(enabled = find.isEmpty()) { open = !open }) {
            Text(tr(title), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = g.text, modifier = Modifier.weight(1f))
            Icon(if (shown) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, if (shown) "Close" else "Open", tint = g.muted)
        }
        Text(tr(text), style = MaterialTheme.typography.bodySmall, color = g.muted, maxLines = if (shown) Int.MAX_VALUE else 1,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp, bottom = if (shown) 8.dp else 0.dp))
        if (shown) content()
    }
}

@Composable
private fun Toggle(text: String, on: Boolean, onChange: (Boolean) -> Unit) {
    val g = LocalGoat.current
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(tr(text), color = g.text, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
        Switch(on, onChange, colors = SwitchDefaults.colors(checkedTrackColor = g.primary, checkedThumbColor = g.onPrimary))
    }
}

@Composable
private fun Stepper(before: String, value: Int, after: String, min: Int, max: Int, step: Int = 1, onChange: (Int) -> Unit) {
    val g = LocalGoat.current
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(tr(before), color = g.text)
        OutlinedButton(onClick = { onChange((value - step).coerceAtLeast(min)) }, contentPadding = PaddingValues(0.dp), modifier = Modifier.width(40.dp).height(36.dp)) { Text("−") }
        Text("$value", color = g.text, fontWeight = FontWeight.Bold)
        OutlinedButton(onClick = { onChange((value + step).coerceAtMost(max)) }, contentPadding = PaddingValues(0.dp), modifier = Modifier.width(40.dp).height(36.dp)) { Text("+") }
        Text(tr(after), color = g.muted, modifier = Modifier.weight(1f))
    }
    Spacer(Modifier.height(2.dp))
}


/** Ratio keeper: each private tracker's ratio and what to do about it (the minimum and profile numbers are set on the web page). */
@Composable
private fun RatioKeeperPart() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val data = rememberLoad { ctx.api.get<com.bdlnaredi.goatstack.data.RatioKeeper>("/api/ratiokeeper") }
    val d = data.value ?: return
    fun set(k: String, v: Boolean) = scope.launch { runCatching { ctx.api.send("PUT", "/api/ratiokeeper", buildJsonObject { put(k, v) }) }; data.reload() }
    Column(Modifier.padding(16.dp)) {
        Part("Ratio keeper", "Keeps each private tracker's ratio healthy: download freely, prefer freeleech, or freeleech only while a ratio is close to its minimum. Tracker search results say which ones are good for the ratio. Only private trackers are listed.") {
            Toggle("Keep my ratios healthy", d.on) { set("on", it) }
            if (d.on) {
                if (d.prowlarrHere) Toggle("Set Prowlarr by it (freeleech only in danger, priority by health)", d.prowlarr) { set("prowlarr", it) }
                Toggle("Keep seeding while a tracker needs upload", d.keep) { set("keep", it) }
                d.trackers.filter { it.down > 0 }.forEach { t ->
                    Spacer(Modifier.height(10.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(t.name, style = MaterialTheme.typography.titleSmall, color = g.text, modifier = Modifier.weight(1f))
                        Badge(when (t.status) { "danger" -> "Danger"; "watch" -> "Watch"; else -> "Healthy" }, when (t.status) { "danger" -> g.bad; "watch" -> g.warn; else -> g.good })
                    }
                    Text("Ratio ${t.ratio?.let { "%.2f".format(it) } ?: "—"} (minimum ${t.min}) · ${Format.disk(t.buffer)} left · ${t.advice}", style = MaterialTheme.typography.labelSmall, color = g.muted)
                }
            }
        }
    }
}

/** Tracker log-in reminders: when each is due, and "I logged in". Set up on the web page. */
@Composable
private fun LoginsPart() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val data = rememberLoad { ctx.api.get<com.bdlnaredi.goatstack.data.TrackerLogins>("/api/logins") }
    val d = data.value ?: return
    val context = androidx.compose.ui.platform.LocalContext.current
    Column(Modifier.padding(16.dp)) {
        Part("Tracker log-in reminders", "Some trackers turn off accounts nobody logs in to. You hear a week before and two days before; after logging in, tap I logged in. Add trackers on the web page (Settings, Download rules).") {
            if (d.list.isEmpty()) Text("No reminders yet.", style = MaterialTheme.typography.bodySmall, color = g.muted)
            d.list.forEach { x ->
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(x.name, style = MaterialTheme.typography.titleSmall, color = g.text)
                        val left = x.left
                        Text(if (left == null) "Every ${x.days} days" else if (left > 0) "$left days left (every ${x.days} days)" else "Log in now",
                            style = MaterialTheme.typography.labelSmall, color = if (left != null && left <= 7) g.warn else g.muted)
                    }
                    TextButton({ runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(x.url))) } }) { Text("Open") }
                    TextButton({ scope.launch { runCatching { ctx.api.send("POST", "/api/logins/done", buildJsonObject { put("site", x.site) }) }; data.reload() } }) { Text("I logged in") }
                }
            }
        }
    }
}

/** Freeleech hunter: on or off, and what each tracker looks like now. */
@Composable
private fun FreeleechPart() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val data = rememberLoad { ctx.api.get<com.bdlnaredi.goatstack.data.Freeleech>("/api/freeleech") }
    val d = data.value ?: return
    Column(Modifier.padding(16.dp)) {
        Part("Freeleech hunter", "When a private tracker makes everything free to download for a while, what is still wanted is looked for there, and Sonarr and Radarr take the free releases they want.") {
            if (!d.prowlarr) Text("Needs Prowlarr (Settings, Apps).", style = MaterialTheme.typography.bodySmall, color = g.warn)
            Toggle("Hunt during freeleech", d.cfg.on) { on -> scope.launch { runCatching { ctx.api.send("PUT", "/api/freeleech", buildJsonObject { put("on", on) }) }; data.reload() } }
            d.trackers.forEach { t ->
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(t.name, style = MaterialTheme.typography.titleSmall, color = g.text, modifier = Modifier.weight(1f))
                    if (t.on) Badge("Freeleech now", g.good)
                }
                Text(if (t.n > 0) "${t.pct}% of the ${t.n} newest free" + (if (t.on && t.took > 0) " · ${t.took} taken" else "") else "Not checked yet", style = MaterialTheme.typography.labelSmall, color = g.muted)
            }
        }
    }
}

/** Electricity: this month so far, and last month. Watts and price are set on the web page. */
@Composable
private fun EnergyPart() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val data = rememberLoad { ctx.api.get<com.bdlnaredi.goatstack.data.Energy>("/api/energy") }
    val d = data.value ?: return
    if (!d.cfg.on) return
    val c = d.cfg.currency
    Column(Modifier.padding(16.dp)) {
        Part("Electricity", "An estimate of what the server costs: busy, idle and asleep time, with the watts and unit price set on the web page.") {
            Text("This month so far: ${d.now.kwh} units, $c${d.now.cost} (about $c${d.now.monthCost} for the month)", style = MaterialTheme.typography.bodyMedium, color = g.text)
            Text("${d.now.hours.busy} h busy, ${d.now.hours.idle} h idle, ${d.now.hours.sleep} h asleep" + (if (d.now.savedCost > 0) " · sleep hours saved $c${d.now.savedCost}" else ""), style = MaterialTheme.typography.labelSmall, color = g.muted)
            d.last?.let { Text("Last month: ${it.kwh} units, $c${it.cost}", style = MaterialTheme.typography.labelSmall, color = g.muted) }
        }
    }
}
