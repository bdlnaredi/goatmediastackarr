package com.bdlnaredi.goatstack.ui.screens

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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.Newspaper
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.bdlnaredi.goatstack.data.tr
import com.bdlnaredi.goatstack.ui.Badge
import com.bdlnaredi.goatstack.ui.ChoiceRow
import com.bdlnaredi.goatstack.ui.EmptyState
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
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

// ---------- What the server sends (/api/cinema/box and /api/cinema/news) ----------
@Serializable data class CinemaProvider(val name: String = "", val logo: String = "")
@Serializable data class CinemaOtt(val digital: String = "", val streaming: List<CinemaProvider> = emptyList(), val rent: Boolean = false)
@Serializable data class CinemaHeadline(val title: String = "", val link: String = "", val source: String = "", val at: Long = 0, val amount: String = "")
@Serializable data class CinemaFilm(
    val tmdb: Long = 0, val title: String = "", val date: String = "", val day: Int = 0, val poster: String = "", val lang: String = "",
    val revenue: Long = 0, val budget: Long = 0, val latest: CinemaHeadline? = null, val ott: CinemaOtt? = null, val available: Int = 0,
)
@Serializable data class CinemaNewsItem(val title: String = "", val link: String = "", val img: String = "", val at: Long = 0, val summary: String = "", val source: String = "", val stars: List<String> = emptyList())
@Serializable data class CinemaBox(
    val films: List<CinemaFilm> = emptyList(), val streamingNow: List<CinemaFilm> = emptyList(), val news: List<CinemaNewsItem> = emptyList(),
    val tmdb: Boolean = true, val seerr: String = "", val watching: List<Long> = emptyList(),
)
@Serializable data class CinemaStar(val id: Long = 0, val name: String = "", val photo: String = "")
@Serializable data class CinemaSoon(val tmdb: Long = 0, val title: String = "", val date: String = "", val poster: String = "", val region: String = "")
@Serializable data class CinemaNews(val items: List<CinemaNewsItem> = emptyList(), val soon: List<CinemaSoon> = emptyList(), val sources: List<String> = emptyList(), val stars: List<CinemaStar> = emptyList())
@Serializable data class CinemaPerson(val id: Long = 0, val name: String = "", val photo: String = "", val known: String = "")

private fun shortDate(d: String): String = runCatching { LocalDate.parse(d.take(10)).format(DateTimeFormatter.ofPattern("d MMM", Locale.getDefault())) }.getOrDefault(d)
private fun future(d: String): Boolean = runCatching { LocalDate.parse(d.take(10)).isAfter(LocalDate.now()) }.getOrDefault(false)
private fun ago(at: Long): String {
    if (at <= 0) return ""
    val m = (System.currentTimeMillis() - at) / 60000
    return when { m < 60 -> "${maxOf(1, m)} min ago"; m < 48 * 60 -> "${m / 60} h ago"; else -> "${m / 1440} days ago" }
}
private fun money(n: Long): String = when { n >= 1_000_000_000 -> "$" + String.format(Locale.US, "%.1f", n / 1e9) + " billion"; n >= 1_000_000 -> "$" + (n / 1_000_000) + " million"; else -> "$$n" }

/** Where a film streams, or when it comes out at home. */
@Composable
private fun OttLine(o: CinemaOtt?) {
    val g = LocalGoat.current
    if (o == null) return
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
        o.streaming.take(3).forEach { p ->
            if (p.logo.isNotBlank()) { AsyncImage(model = p.logo, contentDescription = p.name, modifier = Modifier.size(20.dp).clip(RoundedCornerShape(5.dp))); Spacer(Modifier.width(4.dp)) }
        }
        val text = when {
            o.streaming.isNotEmpty() -> tr("Streaming on") + " " + o.streaming.take(2).joinToString(", ") { it.name }
            o.digital.isNotBlank() && future(o.digital) -> tr("At home from") + " " + shortDate(o.digital)
            o.digital.isNotBlank() -> tr("Out at home since") + " " + shortDate(o.digital)
            else -> tr("Not at home yet")
        }
        Text(text, style = MaterialTheme.typography.labelSmall, color = if (o.streaming.isNotEmpty()) g.text else g.muted)
    }
}

/** Box office: films newly in cinemas in India or the US, what they have taken, where they stream, and the reports. */
@Composable
fun BoxOfficeScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val uri = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var region by remember { mutableStateOf("in") }
    var again by remember { mutableIntStateOf(0) }
    var ask by remember { mutableStateOf<Ask?>(null) }
    val asked = remember { mutableStateListOf<Long>() }
    val following = remember { mutableStateListOf<Long>() }
    val data = rememberLoad(region, again) { ctx.api.get<CinemaBox>("/api/cinema/box?region=$region").also { following.clear(); following.addAll(it.watching) } }
    Column(Modifier.fillMaxSize()) {
        BackPage("Box office", "New films and their takings")
        ChoiceRow(listOf("in" to "India", "us" to "USA"), region, { region = it }, Modifier.padding(bottom = 8.dp))
        LoadView(data, Modifier.padding(16.dp)) { d ->
            val card: @Composable (CinemaFilm, Boolean) -> Unit = { f, cinema ->
                GoatCard(Modifier.fillMaxWidth(), padding = 10.dp, onClick = { ctx.title("movie", f.tmdb) }) {
                    Row {
                        Poster(f.poster, f.title, Modifier.width(78.dp), corner = 10.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(f.title, style = MaterialTheme.typography.titleSmall, color = g.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(listOfNotNull(f.date.takeIf { it.isNotBlank() }?.let { shortDate(it) }, if (f.day > 0) tr("Day") + " ${f.day}" else null).joinToString(" · "),
                                style = MaterialTheme.typography.labelSmall, color = g.muted)
                            if (cinema) {
                                val amt = f.latest?.amount?.takeIf { it.isNotBlank() } ?: if (f.revenue > 0) money(f.revenue) else ""
                                Text(amt.ifBlank { tr("No figures yet") }, style = if (amt.isBlank()) MaterialTheme.typography.bodySmall else MaterialTheme.typography.titleLarge,
                                    fontWeight = if (amt.isBlank()) FontWeight.Normal else FontWeight.Bold, color = if (amt.isBlank()) g.muted else g.text)
                                if (f.budget > 0) Text(tr("Budget") + " " + money(f.budget), style = MaterialTheme.typography.labelSmall, color = g.muted)
                            }
                            OttLine(f.ott)
                            f.latest?.takeIf { cinema && it.link.startsWith("http") }?.let { h ->
                                Text(h.title + " · " + h.source + " " + ago(h.at), style = MaterialTheme.typography.labelSmall, color = g.primary, maxLines = 2, overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(top = 4.dp).clickable { runCatching { uri.openUri(h.link) } })
                            }
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 6.dp)) {
                                val streams = f.ott?.streaming?.isNotEmpty() == true
                                when {
                                    f.available >= 4 -> Badge(tr("In your library"), g.good)
                                    f.available == 2 || f.tmdb in asked -> Badge(tr("Requested"), g.primary)
                                    d.seerr.isNotBlank() -> PrimaryButton(if (streams || (f.ott?.digital ?: "").let { it.isNotBlank() && !future(it) }) "Get it" else "Get it when it's out",
                                        onClick = { ask = Ask("movie", f.tmdb, f.title, f.date.take(4), f.poster) })
                                }
                                if (!streams) {
                                    val on = f.tmdb in following
                                    GhostButton(if (on) "Following" else "Tell me when it streams", icon = if (on) Icons.Rounded.NotificationsActive else Icons.Rounded.Notifications, onClick = {
                                        scope.launch {
                                            try {
                                                ctx.api.send("POST", "/api/cinema/watch", buildJsonObject { put("tmdb", f.tmdb); put("title", f.title); put("poster", f.poster); put("region", region); put("on", !on) })
                                                if (on) following.remove(f.tmdb) else following.add(f.tmdb)
                                                toast(if (on) "Not following it any more" else "You'll get a message when it streams")
                                            } catch (e: Exception) { toast(e.message ?: "That did not work") }
                                        }
                                    })
                                }
                            }
                        }
                    }
                }
            }
            LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (!d.tmdb) item { Text(tr("Add a TMDB key in Settings → Lists to see the films in cinemas; the box-office reports work without it."), style = MaterialTheme.typography.bodySmall, color = g.warn) }
                if (d.films.isEmpty() && d.tmdb) item { EmptyState(Icons.Rounded.Movie, "No new films found", "None in cinemas right now, or TMDB could not be reached.") }
                items(d.films.size, key = { "f$it" }) { card(d.films[it], true) }
                if (d.streamingNow.isNotEmpty()) {
                    item { SectionTitle("Just came to streaming") }
                    items(d.streamingNow.size, key = { "s$it" }) { card(d.streamingNow[it], false) }
                }
                if (d.news.isNotEmpty()) {
                    item { SectionTitle("Box-office reports") }
                    items(d.news.size, key = { "n$it" }) { NewsCard(d.news[it]) }
                }
            }
        }
    }
    ask?.let { a -> RequestDialog(a) { msg -> ask = null; if (msg != null) { asked.add(a.mediaId); toast(msg) } } }
}

@Composable
private fun NewsCard(x: CinemaNewsItem) {
    val g = LocalGoat.current
    val uri = LocalUriHandler.current
    GoatCard(Modifier.fillMaxWidth(), padding = 10.dp, onClick = { if (x.link.startsWith("http")) runCatching { uri.openUri(x.link) } }) {
        Row {
            if (x.img.startsWith("http")) { AsyncImage(model = x.img, contentDescription = null, modifier = Modifier.width(96.dp).height(60.dp).clip(RoundedCornerShape(8.dp)), contentScale = androidx.compose.ui.layout.ContentScale.Crop); Spacer(Modifier.width(10.dp)) }
            Column(Modifier.weight(1f)) {
                Text(x.title, style = MaterialTheme.typography.titleSmall, color = g.text, maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (x.summary.isNotBlank()) Text(x.summary, style = MaterialTheme.typography.bodySmall, color = g.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp)) {
                    x.stars.take(2).forEach { s -> Badge("★ $s", g.primary); Spacer(Modifier.width(4.dp)) }
                    Text(x.source + (if (x.at > 0) " · " + ago(x.at) else ""), style = MaterialTheme.typography.labelSmall, color = g.muted)
                }
            }
        }
    }
}

/** Film news: your stars, Bollywood, Hollywood, and events and awards (with the films coming to cinemas soon). */
@Composable
fun FilmNewsScreen() {
    val ctx = LocalCtx.current
    val g = LocalGoat.current
    val scope = rememberCoroutineScope()
    val toast = toaster()
    var tab by remember { mutableStateOf("bollywood") }
    var again by remember { mutableIntStateOf(0) }
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<CinemaPerson>>(emptyList()) }
    val data = rememberLoad(tab, again) { ctx.api.get<CinemaNews>("/api/cinema/news?tab=$tab") }
    Column(Modifier.fillMaxSize()) {
        BackPage("Film news", "Bollywood, Hollywood, events")
        ChoiceRow(listOf("stars" to "★ Your stars", "bollywood" to "Bollywood", "hollywood" to "Hollywood", "events" to "Events & awards"), tab, { tab = it }, Modifier.padding(bottom = 8.dp))
        LoadView(data, Modifier.padding(16.dp)) { d ->
            val items = if (tab == "stars") d.items else d.items.filter { it.stars.isNotEmpty() } + d.items.filter { it.stars.isEmpty() }
            LazyColumn(contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (tab == "stars") item {
                    GoatCard(Modifier.fillMaxWidth(), padding = 12.dp) {
                        Text(tr("Stars you follow"), style = MaterialTheme.typography.titleSmall, color = g.text)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(vertical = 6.dp)) {
                            if (d.stars.isEmpty()) Text(tr("No one yet."), style = MaterialTheme.typography.bodySmall, color = g.muted)
                            d.stars.forEach { p ->
                                GhostButton(p.name + "  ✕", onClick = { scope.launch { try { ctx.api.send("DELETE", "/api/people/${p.id}/follow"); again++ } catch (e: Exception) { toast(e.message ?: "That did not work") } } })
                            }
                        }
                        GoatField(q, { v -> q = v; scope.launch { found = if (v.trim().length < 2) emptyList() else runCatching { ctx.api.get<List<CinemaPerson>>("/api/cinema/people?q=" + java.net.URLEncoder.encode(v.trim(), "UTF-8")) }.getOrDefault(emptyList()) } },
                            tr("Follow an actor or director…"), Icons.Rounded.Star, Modifier.fillMaxWidth())
                        found.forEach { p ->
                            Text("+ " + p.name + (if (p.known.isNotBlank()) " (${p.known})" else ""), style = MaterialTheme.typography.bodyMedium, color = g.primary,
                                modifier = Modifier.fillMaxWidth().clickable {
                                    scope.launch {
                                        try { ctx.api.send("POST", "/api/people/${p.id}/follow", buildJsonObject { put("name", p.name); put("photo", p.photo) }); toast(tr("Following") + " " + p.name); q = ""; found = emptyList(); again++ }
                                        catch (e: Exception) { toast(e.message ?: "That did not work") }
                                    }
                                }.padding(vertical = 8.dp))
                        }
                        Text(tr("Their news comes first, and you get a message when there is a trailer, a first look or a release date."), style = MaterialTheme.typography.labelSmall, color = g.muted)
                    }
                }
                if (d.soon.isNotEmpty()) {
                    item { SectionTitle("In cinemas soon") }
                    items(d.soon, key = { "soon" + it.tmdb + it.region }) { f ->
                        GoatCard(Modifier.fillMaxWidth(), padding = 10.dp, onClick = { ctx.title("movie", f.tmdb) }) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Poster(f.poster, f.title, Modifier.width(48.dp), corner = 8.dp)
                                Spacer(Modifier.width(10.dp))
                                Column { Text(f.title, style = MaterialTheme.typography.titleSmall, color = g.text); Text(shortDate(f.date) + " · " + (if (f.region == "IN") tr("India") else tr("USA")), style = MaterialTheme.typography.labelSmall, color = g.muted) }
                            }
                        }
                    }
                }
                if (items.isEmpty()) item { EmptyState(Icons.Rounded.Newspaper, if (tab == "stars") "Nothing about them yet" else "No news right now", if (tab == "stars") "Follow someone above, or wait for news about them." else "The news sites may be unreachable from your server.") }
                items(items.size, key = { "i$it" }) { NewsCard(items[it]) }
                if (d.sources.isNotEmpty()) item { Text(tr("From") + " " + d.sources.joinToString(", "), style = MaterialTheme.typography.labelSmall, color = g.muted) }
            }
        }
    }
}
