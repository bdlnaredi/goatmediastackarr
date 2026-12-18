package com.bdlnaredi.goatstack.ui.screens

import android.widget.Toast
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bdlnaredi.goatstack.data.Service
import com.bdlnaredi.goatstack.data.SeerrSeasons
import com.bdlnaredi.goatstack.ui.Ctx
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Composable
fun services(): List<Service> {
    val s by LocalCtx.current.app.services.collectAsStateWithLifecycle()
    return s
}

@Composable
fun toaster(): (String) -> Unit {
    val c = LocalContext.current
    // A message can come from the end of a network call; Android only shows them from the main thread.
    return toast@{ msg ->
        // Leaving a page cancels its calls; that is not something to tell anyone about.
        if (Regex("(Job|coroutine) was cancelled", RegexOption.IGNORE_CASE).containsMatchIn(msg)) return@toast
        val main = android.os.Looper.getMainLooper()
        if (android.os.Looper.myLooper() == main) Toast.makeText(c, msg, Toast.LENGTH_SHORT).show()
        else android.os.Handler(main).post { Toast.makeText(c, msg, Toast.LENGTH_SHORT).show() }
    }
}

/** What to ask for: a movie, or a show with all or some seasons. */
data class Ask(val mediaType: String, val mediaId: Long, val title: String, val year: String, val poster: String)

/** Sends a request through the server (which applies the profile's request limit and approval rules). */
suspend fun sendRequest(ctx: Ctx, seerr: Service, a: Ask, seasons: List<Int>, opts: kotlinx.serialization.json.JsonObject? = null): String {
    val r = ctx.api.post<com.bdlnaredi.goatstack.data.MediaRequest>("/api/requests", buildJsonObject {
        put("sid", seerr.id); put("mediaType", a.mediaType); put("mediaId", a.mediaId); put("title", a.title); put("year", a.year); put("poster", a.poster)
        if (seasons.isNotEmpty()) put("seasons", JsonArray(seasons.map { JsonPrimitive(it) }))
        if (opts != null) put("opts", opts)
    })
    if (r.joined) return "Someone already asked for it, so your vote was added: ${r.wants} people want it now."
    return if (r.status == "approved") "Requested. It is on its way." else "Requested. An admin will look at it."
}

/**
 * Asks to confirm a request. For a show it first reads the seasons from Seerr, so you can pick all or some.
 * Calls [onDone] with a message when the request was sent, or null when it was cancelled.
 */
@Composable
fun RequestDialog(a: Ask, onDone: (String?) -> Unit) {
    val ctx = LocalCtx.current
    val context = LocalContext.current
    val g = LocalGoat.current
    val seerr = services().firstOrNull { it.type == "seerr" }
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var seasons by remember { mutableStateOf<List<Int>?>(null) }
    val picked = remember { mutableStateListOf<Int>() }
    var all by remember { mutableStateOf(true) }
    // Choices for admins and profiles that can add things: quality, folder, monitoring, minimum availability.
    var options by remember { mutableStateOf<com.bdlnaredi.goatstack.data.ReqOptions?>(null) }
    var server by remember { mutableStateOf<com.bdlnaredi.goatstack.data.ReqServer?>(null) }
    var profile by remember { mutableStateOf(0) }
    var folder by remember { mutableStateOf("") }
    var monitor by remember { mutableStateOf(if (a.mediaType == "tv") "all" else "1") }
    var avail by remember { mutableStateOf("released") }
    val mem = remember(a.mediaType) { com.bdlnaredi.goatstack.data.AddMemory(context, com.bdlnaredi.goatstack.data.AddMemory.kindOf(a.mediaType)) }
    LaunchedEffect(a.mediaId, seerr?.id) {
        if (seerr != null && (ctx.user.admin || ctx.user.can("add"))) {
            val o = try { ctx.api.get<com.bdlnaredi.goatstack.data.ReqOptions>("/api/request/options?sid=${seerr.id}&type=${a.mediaType}") } catch (_: Exception) { null }
            options = o
            o?.servers?.let { l -> (l.firstOrNull { it.isDefault } ?: l.firstOrNull())?.let { sv -> server = sv; profile = sv.profileId; folder = sv.folder; avail = sv.minAvail
                // The last choices on this phone (from here or from Search), when this server has them.
                if (sv.profiles.any { it.id == mem.profile }) profile = mem.profile
                if (sv.folders.any { it.path == mem.folder }) folder = mem.folder
                mem.monitor.takeIf { it.isNotEmpty() }?.let { m -> monitor = if (a.mediaType == "tv") (if (m == "latestSeason") "lastSeason" else m) else (if (m == "0") "0" else "1") }
                mem.avail.takeIf { it.isNotEmpty() }?.let { avail = it } } }
        }
    }

    LaunchedEffect(a.mediaId) {
        if (a.mediaType == "tv" && seerr != null) {
            seasons = try { ctx.api.get<SeerrSeasons>("/api/seerr/tv?sid=${seerr.id}&id=${a.mediaId}").seasons.map { it.n } } catch (_: Exception) { emptyList() }
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDone(null) },
        containerColor = g.surface,
        title = { Text("Request ${a.title}", style = MaterialTheme.typography.titleLarge) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                StreamingNote(a.mediaType, a.mediaId)
                when {
                    seerr == null -> Text("Requests need Seerr, and it is not set up on this server yet.", color = g.muted)
                    !ctx.user.can("request") -> Text("Your profile cannot make requests. Ask an admin.", color = g.muted)
                    a.mediaType == "tv" -> {
                        val list = seasons
                        if (list == null) Text("Reading the seasons…", color = g.muted)
                        else {
                            Row(Modifier.fillMaxWidth().clickable { all = !all }, verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(all, { all = it }, colors = CheckboxDefaults.colors(checkedColor = g.primary))
                                Text("Every season, and new ones as they come", color = g.text)
                            }
                            if (!all && list.isNotEmpty()) {
                                Spacer(Modifier.height(8.dp))
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    list.forEach { n ->
                                        val on = n in picked
                                        FilterChip(selected = on, onClick = { if (on) picked.remove(n) else picked.add(n) }, label = { Text("Season $n") },
                                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = g.primary, selectedLabelColor = g.onPrimary))
                                    }
                                }
                            }
                        }
                    }
                    else -> Text(if (ctx.user.admin || ctx.user.autoApprove) "It will be added and searched for right away." else "It is checked against the request rules; an admin approves the rest.", color = g.muted)
                }
                val sv = server
                if (options?.choose == true && sv != null) {
                    Spacer(Modifier.height(12.dp))
                    val list = options!!.servers
                    if (list.size > 1) { OptLabel("Server"); com.bdlnaredi.goatstack.ui.ChoiceRow(list.map { it to it.name }, sv, { s2 -> server = s2; profile = s2.profileId; folder = s2.folder; avail = s2.minAvail }, Modifier.padding(start = 0.dp)) }
                    OptLabel("Quality"); com.bdlnaredi.goatstack.ui.ChoiceRow(sv.profiles.map { it.id to it.name }, profile, { profile = it })
                    OptLabel("Folder"); com.bdlnaredi.goatstack.ui.ChoiceRow(sv.folders.map { it.path to it.path }, folder, { folder = it })
                    OptLabel("Monitor")
                    if (a.mediaType == "tv") com.bdlnaredi.goatstack.ui.ChoiceRow(listOf("all" to "All episodes", "future" to "Future episodes", "missing" to "Missing episodes", "existing" to "Existing episodes",
                        "firstSeason" to "First season", "lastSeason" to "Latest season", "pilot" to "Pilot episode", "none" to "None"), monitor, { monitor = it })
                    else com.bdlnaredi.goatstack.ui.ChoiceRow(listOf("1" to "Monitored", "0" to "Not monitored"), monitor, { monitor = it })
                    if (a.mediaType != "tv") { OptLabel("Minimum availability"); com.bdlnaredi.goatstack.ui.ChoiceRow(listOf("announced" to "Announced", "inCinemas" to "In cinemas", "released" to "Released"), avail, { avail = it }) }
                }
                // About how big it will be, and whether it goes through by itself or waits for an admin.
                val chosen = if (a.mediaType == "tv" && !all) picked.sorted() else emptyList()
                var est by remember { mutableStateOf<com.bdlnaredi.goatstack.data.ReqEstimate?>(null) }
                LaunchedEffect(a.mediaId, chosen, profile) {
                    est = if (seerr == null || !ctx.user.can("request") || (a.mediaType == "tv" && !all && chosen.isEmpty())) null
                    else runCatching { ctx.api.get<com.bdlnaredi.goatstack.data.ReqEstimate>("/api/request/estimate?type=${a.mediaType}&id=${a.mediaId}" + (if (chosen.isNotEmpty()) "&seasons=" + chosen.joinToString(",") else "") + (if (profile > 0) "&profileId=$profile" else "")) }.getOrNull()
                }
                est?.let { e ->
                    Spacer(Modifier.height(12.dp))
                    Text("About ${com.bdlnaredi.goatstack.ui.Format.bytes(e.bytes)} (" + (if (e.episodes > 0) "${e.episodes} episodes" else "${e.minutes} min") + (if (e.quality.isNotEmpty()) " at ${e.quality}" else "") + ")", color = g.text, style = MaterialTheme.typography.bodyMedium)
                    when (e.approve) {
                        "rule" -> Text("Goes through straight away" + if (e.rule.isNotEmpty()) " (${e.rule})" else "", color = g.good, style = MaterialTheme.typography.bodySmall)
                        "admin" -> Text("Waits for an admin", color = g.muted, style = MaterialTheme.typography.bodySmall)
                    }
                    e.left?.let { Text("$it request${if (it == 1) "" else "s"} left for the last ${e.days} days", color = g.muted, style = MaterialTheme.typography.bodySmall) }
                }
                if (error != null) { Spacer(Modifier.height(10.dp)); Text(error!!, color = g.bad) }
            }
        },
        confirmButton = {
            val ok = seerr != null && ctx.user.can("request") && (a.mediaType != "tv" || seasons != null) && (all || picked.isNotEmpty() || a.mediaType != "tv")
            TextButton(enabled = ok && !busy, onClick = {
                busy = true; error = null
                scope.launch {
                    val sv = server
                    val opts = if (options?.choose == true && sv != null) buildJsonObject {
                        put("serverId", sv.id); if (profile > 0) put("profileId", profile); if (folder.isNotEmpty()) put("rootFolder", folder)
                        if (a.mediaType == "tv") put("monitor", monitor) else { put("monitor", monitor == "1"); put("minAvail", avail) }
                    } else null
                    if (opts != null) { mem.profile = profile; mem.folder = folder; mem.monitor = if (a.mediaType == "tv" && monitor == "lastSeason") "latestSeason" else monitor; if (a.mediaType != "tv") mem.avail = avail }
                    try { onDone(sendRequest(ctx, seerr!!, a, if (a.mediaType == "tv" && !all) picked.sorted() else emptyList(), opts)) }
                    catch (e: Exception) { error = e.message; busy = false }
                }
            }) { Text(if (busy) "Sending…" else "Request", color = if (ok) g.primary else g.muted) }
        },
        dismissButton = { TextButton(onClick = { onDone(null) }, enabled = !busy) { Text("Cancel", color = g.muted) } },
    )
}

/** A plain "are you sure" dialog, red when [danger]. */
@Composable
fun Confirm(title: String, text: String, yes: String, danger: Boolean = false, extra: (@Composable () -> Unit)? = null, onYes: () -> Unit, onNo: () -> Unit) {
    val g = LocalGoat.current
    AlertDialog(
        onDismissRequest = onNo, containerColor = g.surface,
        title = { Text(title) },
        text = { Column { Text(text, color = g.muted); if (extra != null) { Spacer(Modifier.height(10.dp)); extra() } } },
        confirmButton = { TextButton(onClick = onYes) { Text(yes, color = if (danger) g.bad else g.primary) } },
        dismissButton = { TextButton(onClick = onNo) { Text("Cancel", color = g.muted) } },
    )
}

@Composable
fun CheckLine(text: String, checked: Boolean, danger: Boolean = false, onChange: (Boolean) -> Unit) {
    val g = LocalGoat.current
    Row(Modifier.fillMaxWidth().clickable { onChange(!checked) }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked, onChange, colors = CheckboxDefaults.colors(checkedColor = if (danger) g.bad else g.primary))
        Spacer(Modifier.width(4.dp))
        Text(text, color = g.text)
    }
}

@Composable
private fun OptLabel(text: String) {
    Text(com.bdlnaredi.goatstack.data.tr(text), style = MaterialTheme.typography.labelLarge, color = LocalGoat.current.muted, modifier = Modifier.padding(top = 10.dp, bottom = 4.dp))
}
