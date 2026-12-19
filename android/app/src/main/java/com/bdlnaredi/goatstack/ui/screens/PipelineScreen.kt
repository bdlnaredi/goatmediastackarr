package com.bdlnaredi.goatstack.ui.screens

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.Bar
import com.bdlnaredi.goatstack.ui.GoatCard
import com.bdlnaredi.goatstack.ui.LoadView
import com.bdlnaredi.goatstack.ui.LocalCtx
import com.bdlnaredi.goatstack.ui.Poster
import com.bdlnaredi.goatstack.ui.rememberLoad
import com.bdlnaredi.goatstack.ui.theme.LocalGoat
import kotlinx.serialization.Serializable

// "On the way to your library": every movie, show and episode Sonarr and Radarr are busy with, and where it is now.

@Serializable data class PipePart(val stage: String = "", val n: Int = 0, val line: String = "")
@Serializable data class PipeItem(val key: String = "", val sid: String = "", val kind: String = "movie", val id: Long = 0, val title: String = "", val year: Int = 0, val poster: String = "",
    val stage: String = "done", val progress: Double = 0.0, val eta: String = "", val problem: String = "", val parts: List<PipePart> = emptyList())
@Serializable data class PipeList(val counts: Map<String, Int> = emptyMap(), val items: List<PipeItem> = emptyList())
@Serializable data class PipeEp(val stage: String = "", val progress: Double = 0.0, val eta: String = "", val problem: String = "")
@Serializable data class PipeTitle(val stage: String = "done", val progress: Double = 0.0, val eta: String = "", val problem: String = "", val parts: List<PipePart> = emptyList(), val eps: Map<String, PipeEp> = emptyMap())

val PIPE_STAGES = listOf("problem", "importing", "downloading", "queued", "searching", "missing", "done")
private val PIPE_NAME = mapOf("problem" to "Stuck", "importing" to "Importing", "downloading" to "Downloading", "queued" to "Waiting", "searching" to "Searching", "missing" to "Missing", "done" to "Just arrived")

@Composable
private fun pipeColor(stage: String): Color { val g = LocalGoat.current; return when (stage) { "problem", "missing" -> g.bad; "queued", "searching" -> g.warn; "done" -> g.good; else -> g.primary } }

/** A stage as a label: "Downloading 45%", "Importing", "Searching"… */
@Composable
fun PipeBadge(stage: String, progress: Double = 0.0) {
    Badge(PIPE_NAME[stage].orEmpty().ifEmpty { stage } + if (stage == "downloading" && progress > 0) " ${(progress * 100).toInt()}%" else "", pipeColor(stage))
}

/** On Downloads and Home: how many are on the way, by stage; tapped, the list. */
@Composable
fun PipelineCard(modifier: Modifier = Modifier) {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    if (ctx.user.kids != null || services().none { it.type == "sonarr" || it.type == "radarr" }) return
    val data = rememberLoad("pipecard") { runCatching { ctx.api.get<PipeList>("/api/pipeline") }.getOrNull() }
    val d = data.value ?: return
    val on = PIPE_STAGES.filter { it != "done" && (d.counts[it] ?: 0) > 0 }
    if (on.isEmpty()) return
    GoatCard(modifier.fillMaxWidth(), onClick = { ctx.go("pipeline") }, padding = 14.dp) {
        Text("On the way to your library", style = MaterialTheme.typography.titleSmall, color = g.text)
        Spacer(Modifier.height(6.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            on.forEach { Badge("${d.counts[it]} ${PIPE_NAME[it].orEmpty().lowercase()}", pipeColor(it)) }
        }
    }
}

@Composable
fun PipelineScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val data = rememberLoad("pipeline") { ctx.api.get<PipeList>("/api/pipeline") }
    var show by rememberSaveable { mutableStateOf("all") }
    Column(Modifier.fillMaxSize()) {
        BackPage("On the way", "Searching, downloading, importing, stuck or missing") {
            androidx.compose.material3.IconButton(onClick = { data.reload() }) { androidx.compose.material3.Icon(androidx.compose.material.icons.Icons.Rounded.Refresh, "Look again", tint = g.text) }
        }
        LoadView(data) { d ->
            val l = d.items.filter { show == "all" || it.stage == show }
            LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    MenuChip(listOf("all" to "Everything (${d.items.size})") + PIPE_STAGES.filter { (d.counts[it] ?: 0) > 0 }.map { it to "${PIPE_NAME[it]} (${d.counts[it]})" }, show, { show = it },
                        androidx.compose.material.icons.Icons.Rounded.FilterList, "Show")
                }
                if (l.isEmpty()) item { Text("Nothing on the way right now.", color = g.muted, modifier = Modifier.padding(top = 8.dp)) }
                items(l, key = { it.key }) { x ->
                    GoatCard(Modifier.fillMaxWidth(), onClick = { ctx.item(x.sid, if (x.kind == "tv") "tv" else "movie", x.id) }, padding = 12.dp) {
                        Row(verticalAlignment = Alignment.Top) {
                            if (x.poster.isNotEmpty()) { Poster(x.poster, x.title, Modifier.width(46.dp), corner = 8.dp); Spacer(Modifier.width(12.dp)) }
                            Column(Modifier.weight(1f)) {
                                Text(x.title + if (x.year > 0) " (${x.year})" else "", style = MaterialTheme.typography.titleSmall, color = g.text)
                                Spacer(Modifier.height(4.dp))
                                if (x.parts.isEmpty()) PipeBadge(x.stage, x.progress)
                                x.parts.forEach { p ->
                                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 2.dp)) {
                                        PipeBadge(p.stage, if (p.stage == x.stage) x.progress else 0.0); Spacer(Modifier.width(6.dp))
                                        Text(p.line, style = MaterialTheme.typography.labelSmall, color = g.muted)
                                    }
                                }
                                if (x.stage == "downloading" && x.progress > 0) { Spacer(Modifier.height(6.dp)); Bar(x.progress.toFloat(), height = 4.dp) }
                                if (x.eta.isNotEmpty() && x.stage == "downloading") Text("About ${x.eta} left", style = MaterialTheme.typography.labelSmall, color = g.muted)
                                if (x.problem.isNotEmpty()) Text(x.problem, style = MaterialTheme.typography.labelSmall, color = g.bad)
                            }
                        }
                    }
                }
            }
        }
    }
}
