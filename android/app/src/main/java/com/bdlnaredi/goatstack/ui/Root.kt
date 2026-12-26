package com.bdlnaredi.goatstack.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Explore
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import kotlinx.coroutines.launch
import com.bdlnaredi.goatstack.data.AppState
import com.bdlnaredi.goatstack.data.Me
import com.bdlnaredi.goatstack.data.Phase
import com.bdlnaredi.goatstack.data.User
import com.bdlnaredi.goatstack.ui.screens.DetailScreen
import com.bdlnaredi.goatstack.ui.screens.DiscoverScreen
import com.bdlnaredi.goatstack.ui.screens.DownloadsScreen
import com.bdlnaredi.goatstack.ui.screens.HomeScreen
import com.bdlnaredi.goatstack.ui.screens.LibraryScreen
import com.bdlnaredi.goatstack.ui.screens.LoginScreen
import com.bdlnaredi.goatstack.ui.screens.MoreScreen
import com.bdlnaredi.goatstack.ui.screens.OfflineScreen
import com.bdlnaredi.goatstack.ui.screens.RequestsScreen
import com.bdlnaredi.goatstack.ui.screens.SearchScreen
import com.bdlnaredi.goatstack.ui.screens.ServerScreen
import com.bdlnaredi.goatstack.ui.screens.SettingsScreen
import com.bdlnaredi.goatstack.ui.screens.StackScreen
import com.bdlnaredi.goatstack.ui.screens.UpcomingScreen
import com.bdlnaredi.goatstack.ui.theme.LocalGoat

/** Everything a screen needs: the server connection, who is signed in, and a way to move around. */
class Ctx(val app: AppState, val me: Me, val user: User, val nav: NavHostController) {
    val api get() = app.api
    fun go(route: String) = nav.navigate(route) { launchSingleTop = true }
    /** One of the main pages at the bottom, the way its tab opens it. */
    fun tab(route: String) = nav.navigate(route) {
        popUpTo(nav.graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true; restoreState = true
    }
    fun back() { nav.popBackStack() }
    fun item(sid: String, kind: String, id: Long) = go("item/$sid/$kind/$id")
    /** Interactive search for one Radarr movie or Sonarr episode. */
    fun releases(sid: String, id: Long, title: String, season: Int = -1) = go("releases/$sid/$id?t=${android.net.Uri.encode(title)}&season=$season")
    /** The full page for a movie or show, by its TMDB number. */
    fun title(type: String, id: Long) = go("title/${if (type == "tv") "tv" else "movie"}/$id")
    /** An actor's page with everything they were in, by their TMDB number. */
    fun person(id: Long) = go("person/$id")
    fun profile(uid: String? = null) = go(if (uid == null || uid == user.id) "profile" else "profile/$uid")
    val prefs get() = app.prefs.value
    /** Opens what a notification points at. */
    fun openLink(l: String) {
        val p = l.split(':')
        when {
            p[0] == "title" && p.size == 3 -> p[2].toLongOrNull()?.let { title(p[1], it) }
            p[0] == "party" && p.size == 2 && p[1].matches(Regex("[a-f0-9]{12}")) -> go("party/${p[1]}")
            l == "update" -> go("settings")
            l == "profile" -> profile()
            l == "watchlist" -> go("watchlist")
            l in listOf("requests", "downloads", "health", "stack", "users", "unraid", "notifications", "upcoming", "search", "discover", "recyclebin", "upgrades", "parties", "offline", "follows") -> go(l)
            l == "suggestions" || l == "logs" -> go(l)
            l == "box" -> go("boxoffice")
            l == "news" -> go("filmnews")
            else -> go("notifications")
        }
    }
}

val LocalCtx = staticCompositionLocalOf<Ctx> { error("No context") }
/** Opens the side menu (☰ at the top left of the main pages). */
val LocalMenu = staticCompositionLocalOf<() -> Unit> { {} }

@Composable
fun GoatRoot(state: AppState) {
    val phase by state.phase.collectAsStateWithLifecycle()
    val g = LocalGoat.current
    // The chosen language: its word list is read before anything is drawn, and everything is drawn again when it changes.
    val prefs by state.prefs.collectAsStateWithLifecycle()
    val context = androidx.compose.ui.platform.LocalContext.current
    val lang = androidx.compose.runtime.remember(prefs.lang) { com.bdlnaredi.goatstack.data.I18n.load(context, prefs.lang); com.bdlnaredi.goatstack.data.I18n.lang }
    androidx.compose.runtime.key(lang) {
    Box(Modifier.fillMaxSize().background(g.bg)) {
        AnimatedContent(targetState = phase, transitionSpec = { fadeIn() togetherWith fadeOut() },
            contentKey = { it::class }, label = "phase") { p ->
            when (p) {
                is Phase.Starting -> Box(Modifier.fillMaxSize())
                is Phase.NeedServer -> ServerScreen(state)
                is Phase.NeedLogin -> LoginScreen(state, p.me)
                is Phase.Offline -> OfflineScreen(state, p.message)
                is Phase.Ready -> Box(Modifier.fillMaxSize()) {
                    MainShell(state, p.me, p.user)
                    val locked by state.locked.collectAsStateWithLifecycle()
                    if (locked && p.user.pin) com.bdlnaredi.goatstack.ui.screens.PinLock(state, p.user)
                }
            }
        }
    }
    }
}

private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val TABS = listOf(
    Tab("home", "Home", Icons.Rounded.Home),
    Tab("discover", "Discover", Icons.Rounded.Explore),
    Tab("library", "Library", Icons.Rounded.GridView),
    Tab("downloads", "Downloads", Icons.Rounded.Download),
)

/** The bar of main pages at the bottom, drawn the way the style wants: a floating pill (Glass), a dark strip (Cinema), or flat. */
@Composable
private fun GoatBar(route: String, kidsMode: Boolean = false, onTab: (Tab) -> Unit) {
    val g = LocalGoat.current
    val st = com.bdlnaredi.goatstack.ui.theme.LocalStyle.current
    val floating = st.floatingBar
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(if (floating) 28.dp else 0.dp)
    val bg = when (st.id) {
        "cinema" -> if (g.dark) androidx.compose.ui.graphics.Color(0xF4050506) else g.surface.copy(alpha = 0.97f)
        "glass" -> g.card.copy(alpha = 0.88f)
        else -> g.surface
    }
    val h = if (st.density < 0.9f) 58.dp else 66.dp
    Box(Modifier.fillMaxWidth().then(if (floating) Modifier.navigationBarsPadding().padding(horizontal = 14.dp, vertical = 10.dp) else Modifier)) {
        Column(Modifier.fillMaxWidth().clip(shape).background(bg)
            .then(if (floating) Modifier.border(1.dp, androidx.compose.ui.graphics.Color.White.copy(alpha = if (g.dark) 0.12f else 0.6f), shape) else Modifier)) {
            if (!floating) Box(Modifier.fillMaxWidth().height(1.dp).background(g.line.copy(alpha = if (st.id == "cinema") 0.4f else 0.9f)))
            Row(Modifier.fillMaxWidth().then(if (floating) Modifier else Modifier.navigationBarsPadding()).height(h).padding(horizontal = 6.dp),
                verticalAlignment = Alignment.CenterVertically) {
                TABS.filter { it.route != "discover" || !kidsMode }.forEach { t ->
                    val on = route == t.route
                    Column(
                        Modifier.weight(1f).fillMaxHeight().padding(vertical = 4.dp)
                            .clip(androidx.compose.foundation.shape.RoundedCornerShape(if (floating) 22.dp else st.buttonCorner))
                            .clickable { onTab(t) },
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
                    ) {
                        val pill = on && st.id != "cinema"
                        Box(Modifier.clip(androidx.compose.foundation.shape.RoundedCornerShape(50)).background(if (pill) g.primary.copy(alpha = 0.2f) else androidx.compose.ui.graphics.Color.Transparent)
                            .padding(horizontal = 16.dp, vertical = 3.dp)) {
                            Icon(t.icon, contentDescription = null, tint = if (on) g.primary else g.muted, modifier = Modifier.size(if (st.density < 0.9f) 21.dp else 24.dp))
                        }
                        Text(com.bdlnaredi.goatstack.data.tr(t.label), style = MaterialTheme.typography.labelSmall, color = if (on) g.text else g.muted, maxLines = 1,
                            fontWeight = if (on) androidx.compose.ui.text.font.FontWeight.Bold else androidx.compose.ui.text.font.FontWeight.Medium)
                    }
                }
            }
        }
    }
}

@Composable
private fun MainShell(state: AppState, me: Me, user: User) {
    val nav = rememberNavController()
    val ctx = Ctx(state, me, user, nav)
    val g = LocalGoat.current
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route ?: "home"
    val showBar = TABS.any { it.route == route }
    val context = androidx.compose.ui.platform.LocalContext.current
    val prefs by state.prefs.collectAsStateWithLifecycle()
    val link by state.pendingLink.collectAsStateWithLifecycle()
    // A tapped notification opens its page.
    androidx.compose.runtime.LaunchedEffect(link) { link?.let { l -> state.linkDone(); ctx.openLink(l) } }
    // Shared to the app from another one: a title page opens, a magnet link or .torrent file is offered as a download.
    val shared by state.pendingShare.collectAsStateWithLifecycle()
    // Notifications: checked every 30 seconds while the app is open, and in the background by Android.
    androidx.compose.runtime.LaunchedEffect(prefs.notify, prefs.every) { com.bdlnaredi.goatstack.data.Notify.schedule(context, prefs) }
    androidx.compose.runtime.LaunchedEffect(Unit) {
        if (!Tuning.still) while (true) {
            try { com.bdlnaredi.goatstack.data.Notify.check(context, state.store, state.api, state.prefs.value) } catch (_: Exception) { }
            kotlinx.coroutines.delay(30_000)
        }
    }
    // After the server is updated, its "What's new" opens once. The first time only remembers the version.
    androidx.compose.runtime.LaunchedEffect(me.version) {
        val p = state.prefs.value
        if (me.version.isNotBlank() && p.seenVersion != me.version) {
            state.setPrefs(p.copy(seenVersion = me.version))
            if (p.seenVersion.isNotBlank()) runCatching { nav.navigate("whatsnew") }
        }
    }
    // Android 13 and newer ask once whether the app may show notifications.
    val ask = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { }
    androidx.compose.runtime.LaunchedEffect(Unit) {
        val p = state.prefs.value
        if (!Tuning.still && p.notify && !p.askedNotify && android.os.Build.VERSION.SDK_INT >= 33 && !com.bdlnaredi.goatstack.data.Notify.allowed(context)) {
            state.setPrefs(p.copy(askedNotify = true)); ask.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        }
    }
    // The side menu: everything that is not a tab at the bottom (the apps of the stack, every other page, Settings).
    val drawer = androidx.compose.material3.rememberDrawerState(androidx.compose.material3.DrawerValue.Closed)
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    // Kept between redraws: a new one each time would make every page redraw with it.
    val openMenu: () -> Unit = androidx.compose.runtime.remember(scope, drawer) { { scope.launch { drawer.open() } } }
    androidx.activity.compose.BackHandler(enabled = drawer.isOpen) { scope.launch { drawer.close() } }
    CompositionLocalProvider(LocalCtx provides ctx, LocalMenu provides openMenu) {
        // Not while the PIN is asked: a dialog would show above the lock screen.
        val pinLocked by state.locked.collectAsStateWithLifecycle()
        val shareToast = com.bdlnaredi.goatstack.ui.screens.toaster()
        // A page (TMDB, IMDb) opens from here; links and files get a dialog. What was shared is cleared first, and the page
        // opens a frame later, so the app is not redrawn and moved to a new page in the same moment.
        androidx.compose.runtime.LaunchedEffect(Unit) {
            kotlinx.coroutines.flow.combine(state.pendingShare, state.locked) { s, l -> s to l }.collect { (sh, locked) ->
                if (sh == null || (locked && user.pin)) return@collect
                val page: Pair<String, Long>? = when (sh) {
                    is com.bdlnaredi.goatstack.data.Shared.Title -> sh.type to sh.id
                    is com.bdlnaredi.goatstack.data.Shared.Imdb -> try { state.api.get<com.bdlnaredi.goatstack.data.Resolved>("/api/resolve?imdb=${sh.id}").let { it.type to it.id } }
                        catch (e: Exception) { shareToast(e.message ?: "Could not find that title"); null }
                    is com.bdlnaredi.goatstack.data.Shared.Unknown -> { shareToast(if (sh.text.endsWith(".")) sh.text else "Nothing to open in that: share a magnet link, a .torrent file, or an IMDb or TMDB page."); null }
                    else -> return@collect
                }
                state.shareDone()
                if (page != null) { androidx.compose.runtime.withFrameNanos { }; ctx.title(page.first, page.second) }
            }
        }
        if (!(pinLocked && user.pin)) (shared as? com.bdlnaredi.goatstack.data.Shared.Links ?: shared as? com.bdlnaredi.goatstack.data.Shared.TorrentFile)?.let { sh ->
            com.bdlnaredi.goatstack.ui.screens.SharedHandler(sh) { state.shareDone() } }
        androidx.compose.material3.ModalNavigationDrawer(
            drawerState = drawer,
            gesturesEnabled = showBar || drawer.isOpen,
            drawerContent = {
                androidx.compose.material3.ModalDrawerSheet(drawerContainerColor = g.surface, drawerContentColor = g.text,
                    modifier = Modifier.fillMaxWidth(0.84f)) {
                    // Only drawn while it shows, so the page behind keeps its own lists and texts to itself.
                    if (drawer.isOpen || drawer.isAnimationRunning || drawer.targetValue == androidx.compose.material3.DrawerValue.Open)
                        com.bdlnaredi.goatstack.ui.screens.SideMenu(route) { scope.launch { drawer.close() } }
                }
            },
        ) {
        Scaffold(
            containerColor = g.bg,
            bottomBar = {
                if (showBar) GoatBar(route, user.kids != null) { t -> ctx.tab(t.route) }
            },
        ) { pad ->
            val start = androidx.compose.runtime.remember { state.prefs.value.start.takeIf { s -> TABS.any { it.route == s } } ?: "home" }
            NavHost(nav, startDestination = start, modifier = Modifier.padding(pad)) {
                composable("home") { HomeScreen() }
                composable("discover") { DiscoverScreen() }
                composable("library") { LibraryScreen() }
                composable("downloads") { DownloadsScreen() }
                composable("more") { MoreScreen() }
                composable("search") { SearchScreen() }
                composable("requests") { RequestsScreen() }
                composable("upcoming") { UpcomingScreen() }
                composable("stack") { StackScreen() }
                composable("settings") { SettingsScreen() }
                composable("wanted") { com.bdlnaredi.goatstack.ui.screens.WantedScreen() }
                composable("livetv") { com.bdlnaredi.goatstack.ui.screens.LiveTvScreen() }
                composable("subtitles") { com.bdlnaredi.goatstack.ui.screens.SubtitlesScreen() }
                composable("music") { com.bdlnaredi.goatstack.ui.screens.MusicScreen() }
                composable("health") { com.bdlnaredi.goatstack.ui.screens.HealthScreen() }
                composable("indexers") { com.bdlnaredi.goatstack.ui.screens.IndexersScreen() }
                composable("newsservers") { com.bdlnaredi.goatstack.ui.screens.NewsServersScreen() }
                composable("stats") { com.bdlnaredi.goatstack.ui.screens.StatsScreen() }
                composable("unraid") { com.bdlnaredi.goatstack.ui.screens.UnraidScreen() }
                composable("users") { com.bdlnaredi.goatstack.ui.screens.UsersScreen() }
                composable("import") { com.bdlnaredi.goatstack.ui.screens.ImportScreen() }
                composable("rss") { com.bdlnaredi.goatstack.ui.screens.RssScreen() }
                composable("profile") { com.bdlnaredi.goatstack.ui.screens.ProfileScreen(null) }
                composable("profile/{uid}", arguments = listOf(navArgument("uid") { type = NavType.StringType })) { e ->
                    com.bdlnaredi.goatstack.ui.screens.ProfileScreen(e.arguments?.getString("uid"))
                }
                composable("devices") { com.bdlnaredi.goatstack.ui.screens.DevicesScreen() }
                composable("alerts") { com.bdlnaredi.goatstack.ui.screens.AlertsScreen() }
                composable("chats") { com.bdlnaredi.goatstack.ui.screens.ChatAppsScreen() }
                composable("wrapped") { com.bdlnaredi.goatstack.ui.screens.WrappedScreen() }
                composable("report") { com.bdlnaredi.goatstack.ui.screens.ReportScreen() }
                composable("pipeline") { com.bdlnaredi.goatstack.ui.screens.PipelineScreen() }
                composable("switch") { com.bdlnaredi.goatstack.ui.screens.SwitchProfileScreen() }
                composable("watchsettings") { com.bdlnaredi.goatstack.ui.screens.WatchSettingsScreen() }
                composable("passkeys") { com.bdlnaredi.goatstack.ui.screens.PasskeysScreen() }
                composable("recyclebin") { com.bdlnaredi.goatstack.ui.screens.RecycleBinScreen() }
                composable("upgrades") { com.bdlnaredi.goatstack.ui.screens.UpgradesScreen() }
                composable("parties") { com.bdlnaredi.goatstack.ui.screens.PartiesScreen() }
                composable("offline") { com.bdlnaredi.goatstack.ui.screens.OfflineScreen() }
                composable("follows") { com.bdlnaredi.goatstack.ui.screens.FollowsScreen() }
                composable("party/{id}") { e -> com.bdlnaredi.goatstack.ui.screens.PartyScreen(e.arguments?.getString("id").orEmpty()) }
                composable("trackers") { com.bdlnaredi.goatstack.ui.screens.TrackersScreen() }
                composable("notifications") { com.bdlnaredi.goatstack.ui.screens.NotificationsScreen() }
                composable(
                    "title/{type}/{id}",
                    arguments = listOf(navArgument("type") { type = NavType.StringType }, navArgument("id") { type = NavType.LongType }),
                ) { e -> com.bdlnaredi.goatstack.ui.screens.TitleScreen(e.arguments?.getString("type").orEmpty(), e.arguments?.getLong("id") ?: 0) }
                composable("watchlist") { com.bdlnaredi.goatstack.ui.screens.WatchlistScreen() }
                // A title on Plex or Jellyfin (from Continue watching or Recently added): play, save to the phone, open in the app.
                composable("media/{sid}/{key}?at={at}", arguments = listOf(navArgument("sid") { type = NavType.StringType }, navArgument("key") { type = NavType.StringType },
                    navArgument("at") { type = NavType.StringType; defaultValue = "0" })) { e ->
                    com.bdlnaredi.goatstack.ui.screens.MediaItemScreen(e.arguments?.getString("sid").orEmpty(), e.arguments?.getString("key").orEmpty(), e.arguments?.getString("at")?.toDoubleOrNull() ?: 0.0)
                }
                composable("collection/{id}", arguments = listOf(navArgument("id") { type = NavType.LongType })) { e ->
                    com.bdlnaredi.goatstack.ui.screens.CollectionScreen(e.arguments?.getLong("id") ?: 0)
                }
                composable("whatsnew") { com.bdlnaredi.goatstack.ui.screens.WhatsNewScreen() }
                composable("boxoffice") { com.bdlnaredi.goatstack.ui.screens.BoxOfficeScreen() }
                composable("filmnews") { com.bdlnaredi.goatstack.ui.screens.FilmNewsScreen() }
                composable("faq") { com.bdlnaredi.goatstack.ui.screens.FaqScreen() }
                composable("dlrules") { com.bdlnaredi.goatstack.ui.screens.DownloadRulesScreen() }
                composable("suggestions") { com.bdlnaredi.goatstack.ui.screens.SuggestionsScreen() }
                composable("logs") { com.bdlnaredi.goatstack.ui.screens.LogsScreen() }
                composable("person/{id}", arguments = listOf(navArgument("id") { type = NavType.LongType })) { e ->
                    com.bdlnaredi.goatstack.ui.screens.PersonScreen(e.arguments?.getLong("id") ?: 0)
                }
                composable(
                    "releases/{sid}/{id}?t={t}&season={season}",
                    arguments = listOf(navArgument("sid") { type = NavType.StringType }, navArgument("id") { type = NavType.LongType }, navArgument("t") { type = NavType.StringType; defaultValue = "" },
                        navArgument("season") { type = NavType.IntType; defaultValue = -1 }),
                ) { e -> val a = e.arguments!!; com.bdlnaredi.goatstack.ui.screens.ReleasesScreen(a.getString("sid").orEmpty(), a.getLong("id"), a.getString("t").orEmpty(), a.getInt("season")) }
                composable(
                    "item/{sid}/{kind}/{id}",
                    arguments = listOf(navArgument("sid") { type = NavType.StringType }, navArgument("kind") { type = NavType.StringType }, navArgument("id") { type = NavType.LongType }),
                ) { e ->
                    val a = e.arguments!!
                    DetailScreen(a.getString("sid").orEmpty(), a.getString("kind").orEmpty(), a.getLong("id"))
                }
            }
        }
        }
    }
}
