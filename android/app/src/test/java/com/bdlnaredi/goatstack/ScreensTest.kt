package com.bdlnaredi.goatstack

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bdlnaredi.goatstack.data.AppState
import com.bdlnaredi.goatstack.data.Phase
import com.bdlnaredi.goatstack.data.Store
import com.bdlnaredi.goatstack.ui.GoatRoot
import com.bdlnaredi.goatstack.ui.Tuning
import com.bdlnaredi.goatstack.ui.theme.GoatTheme
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Opens every main screen against a pretend server and photographs it. A screen that crashes, or that cannot
 * read what the server sends, fails here. The pictures land in build/outputs/roborazzi when recording.
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w400dp-h880dp-xxhdpi")
class ScreensTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private lateinit var server: MockWebServer
    private lateinit var fake: FakeServer
    private lateinit var state: AppState

    @Before fun start() {
        Tuning.still = true
        server = MockWebServer()
        fake = FakeServer(server)
        server.dispatcher = fake
        server.start()
        val store = Store(ApplicationProvider.getApplicationContext())
        runBlocking { store.setServer("") }
        state = AppState(store)
    }

    @After fun stop() { server.shutdown() }

    private fun show() {
        compose.setContent {
            val t by state.theme.collectAsStateWithLifecycle()
            val p by state.prefs.collectAsStateWithLifecycle()
            GoatTheme(t, p.style) { GoatRoot(state) }
        }
    }

    private fun waitFor(text: String, timeout: Long = 20_000) {
        try {
            compose.waitUntil(timeout) { compose.onAllNodesWithText(text, substring = true, ignoreCase = true).fetchSemanticsNodes().isNotEmpty() }
        } catch (e: Throwable) {
            // Say what was on screen instead, so a failure explains itself.
            val seen = compose.onAllNodes(androidx.compose.ui.test.isRoot()).fetchSemanticsNodes().flatMap { root ->
                fun texts(n: androidx.compose.ui.semantics.SemanticsNode): List<String> =
                    n.config.getOrElse(androidx.compose.ui.semantics.SemanticsProperties.Text) { emptyList() }.map { t -> t.text } + n.children.flatMap { texts(it) }
                texts(root)
            }
            runCatching { shot("zz-failed-waiting-for-${text.replace(Regex("[^A-Za-z0-9]+"), "-")}") }
            throw AssertionError("Waited for \"$text\". On screen: ${seen.take(40)}. Server calls: ${fake.calls.takeLast(12)}", e)
        }
    }

    /** Lets pictures arrive from the pretend server before the photo is taken. */
    private fun settle(ms: Long = 1500) {
        val until = System.currentTimeMillis() + ms
        while (System.currentTimeMillis() < until) { compose.mainClock.advanceTimeBy(100); Thread.sleep(50) }
        compose.waitForIdle()
    }

    private fun shot(name: String) { settle(); compose.onRoot().captureRoboImage("build/outputs/roborazzi/$name.png") }

    private fun tap(text: String) {
        compose.onAllNodes(hasText(text) and hasClickAction()).onFirst().performClick()
        compose.waitForIdle()
    }

    /** Opens a season on a show's page: scroll to it, tap it, and its episodes show (tried again if the tap was lost). */
    private fun openSeason(season: String, episode: String) {
        fun shown(): Boolean {
            val until = System.currentTimeMillis() + 6_000
            while (System.currentTimeMillis() < until) {
                if (compose.onAllNodesWithText(episode, substring = true).fetchSemanticsNodes().isNotEmpty()) return true
                compose.mainClock.advanceTimeBy(250); Thread.sleep(100); compose.waitForIdle()
            }
            return false
        }
        repeat(3) { attempt ->
            scrollTo(season); tap(season)
            if (shown()) return
            // Open, but scrolled away from it? Then it is further down the page.
            if (runCatching { scrollTo(episode) }.isSuccess && shown()) return
            println("openSeason: \"$episode\" not shown after try ${attempt + 1} (lists on screen: ${compose.onAllNodes(hasScrollAction()).fetchSemanticsNodes().size})")
        }
        waitFor(episode)
    }

    private fun back() { compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }; compose.waitForIdle() }

    private fun connect() {
        val err = runBlocking { state.connect(server.url("/").toString()) }
        assertTrue("connecting failed: $err", err == null)
    }

    @Test fun signInScreens() {
        fake.signedIn = false
        show()
        waitFor("Server address")
        shot("01-server")
        connect()
        waitFor("Sign in with Plex")
        shot("02-sign-in")
    }

    @Test fun mainScreens() {
        connect()
        assertTrue(state.phase.value is Phase.Ready)
        show()
        waitFor("Playing now")
        shot("03-home")

        tap("Discover"); waitFor("Trending"); waitFor("Quiet Orbit"); shot("04-discover")
        tap("Library"); waitFor("Your shows"); waitFor("Paper Moon"); shot("05-library")
        compose.onAllNodesWithText("Paper Moon").onFirst().performClick(); waitFor("Monitored"); waitFor("3 episodes are missing subtitles"); waitFor("Search now"); shot("06-show")
        back()
        tap("Downloads"); waitFor("Downloading"); shot("07-downloads")
        openMenu(); waitFor("Go to"); shot("08-more")
        openFromMore("Requests"); waitFor("Waiting for an admin"); waitFor("Family voting"); shot("09-requests"); back()
        openFromMore("Upcoming"); waitFor("Being downloaded"); shot("10-upcoming"); back()
        openFromMore("Stack"); waitFor("VPN connected"); shot("11-stack"); back()
        openFromMore("Settings"); waitFor("Dark and poster-first"); shot("12-settings")
        scrollTo("Light and warm"); tap("Paper"); settle(500); shot("13-settings-paper")
        back(); tap("Home"); waitFor("Playing now"); shot("14-home-paper")
        for (t in listOf("midnight", "aurora", "ember")) {
            compose.runOnUiThread { state.setTheme(t) }; compose.waitForIdle(); shot("15-home-$t")
        }

        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    /** Opens the side menu (☰ at the top left of the main pages), unless it is open already. */
    private fun openMenu() {
        compose.waitForIdle()
        if (compose.onAllNodes(androidx.compose.ui.test.hasTestTag("menu")).fetchSemanticsNodes().isEmpty()) {
            val button = androidx.compose.ui.test.hasContentDescription("Menu") and hasClickAction()
            // Scrolled down the page, ☰ is off the top: back up to it first.
            if (compose.onAllNodes(button).fetchSemanticsNodes().isEmpty()) {
                compose.onAllNodes(hasScrollAction()).onFirst().performScrollToNode(button); compose.waitForIdle()
            }
            compose.onAllNodes(button).onFirst().performClick()
        }
        compose.waitUntil(10_000) { compose.onAllNodes(androidx.compose.ui.test.hasTestTag("menu")).fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle()
    }

    /** In the side menu: scroll to an entry and open it. */
    private fun openFromMore(text: String) {
        openMenu()
        val inMenu = hasText(text) and hasClickAction() and androidx.compose.ui.test.hasAnyAncestor(androidx.compose.ui.test.hasTestTag("menu"))
        compose.onNode(androidx.compose.ui.test.hasTestTag("menu")).performScrollToNode(inMenu)
        compose.waitForIdle()
        compose.onAllNodes(inMenu).onFirst().performClick()
        compose.waitForIdle()
    }

    @Test fun morePages() {
        connect()
        show()
        waitFor("Playing now")
        openMenu(); waitFor("Go to"); shot("20-more-v2")
        for ((entry, wait, name) in listOf(
            Triple("Wanted", "in total", "21-wanted"),
            Triple("Music", "Aurora Lines", "22-music"),
            Triple("Subtitles", "Hindi", "23-subtitles"),
            Triple("Stats", "Plays per day", "24-stats"),
            Triple("Health", "to look at", "25-health"),
            Triple("Indexers", "Cloudy Site", "26-indexers"),
            Triple("Usenet servers", "Newshosting", "27-usenet-servers"),
            Triple("Unraid", "Array started", "28-unraid"),
            Triple("Users", "Ravi", "29-users"),
        )) {
            openFromMore(entry); waitFor(wait); shot(name); back()
        }
        openFromMore("Trackers"); waitFor("Search your trackers")
        compose.onNode(hasSetTextAction()).performTextInput("Dune")
        compose.onNode(hasSetTextAction()).performImeAction(); waitFor("Dune.Part.Two"); waitFor("Avoid: bad for your ratio"); shot("48-tracker-search")
        tap("Websites"); waitFor("TorrentLeech"); shot("49-tracker-sites"); back()
        openFromMore("Bring in your setup"); waitFor("The old app")
        tap("Sonarr")
        compose.onNode(hasText("Its address", substring = true) and hasSetTextAction()).performTextInput("http://192.168.1.10:8989")
        compose.onNode(hasText("Its API key", substring = true) and hasSetTextAction()).performTextInput("0123456789abcdef")
        tap("Check"); waitFor("already here"); shot("30-import")
        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    /** Scrolls the page's list until [text] is on screen. */
    private fun scrollTo(text: String) {
        // The page that is leaving can still be on screen for a moment, so try every list until one has it.
        // What is further down can still be loading (each row asks the server on its own), so keep trying for a while.
        var last: Throwable? = null
        val until = System.currentTimeMillis() + 15_000
        do {
            val lists = compose.onAllNodes(hasScrollAction())
            val n = lists.fetchSemanticsNodes().size
            for (i in n - 1 downTo 0) {
                try { lists[i].performScrollToNode(hasText(text, substring = true, ignoreCase = true)); compose.waitForIdle(); return } catch (e: Throwable) { last = e }
            }
            compose.mainClock.advanceTimeBy(250); Thread.sleep(100); compose.waitForIdle()
        } while (System.currentTimeMillis() < until)
        throw AssertionError("No list on screen has \"$text\"", last)
    }

    @Test fun version3Pages() {
        fake.latest = "9.9.0"
        connect()
        show()
        waitFor("Version 9.9.0 is out"); shot("45-home-update")
        waitFor("Playing now")
        // A movie opens its own page, not a pop-up.
        tap("Discover"); waitFor("Quiet Orbit")
        compose.onAllNodesWithText("Quiet Orbit").onFirst().performClick(); waitFor("Some signals"); shot("31-title")
        // The cast opens a person's page with everything they were in; "More like this" sits under the cast.
        scrollTo("Ana Reyes"); compose.onAllNodesWithText("Ana Reyes").onFirst().performClick(); waitFor("Complete career 5"); waitFor("Lisbon, Portugal"); shot("56-person")
        tap("Shows 1"); waitFor("Northwind"); back()
        scrollTo("More like this"); waitFor("Paper Kites"); shot("55-more-like-this")
        scrollTo("Cast"); shot("32-title-cast")
        // The collection a movie belongs to opens its own page.
        scrollTo("The Orbit Saga"); tap("The Orbit Saga"); waitFor("Three films about"); shot("70-collection"); back()
        back()
        // A show's episodes have their story, and a missing one can be searched for.
        tap("Library"); waitFor("Paper Moon")
        compose.onAllNodesWithText("Paper Moon").onFirst().performClick(); waitFor("Search now")
        openSeason("Season 3", "The storm cuts"); waitFor("Search season")
        scrollTo("5. Chapter 21"); tap("5. Chapter 21"); waitFor("Choose a release"); shot("33-episodes")
        back()
        tap("Downloads"); waitFor("Every category"); waitFor("Newest"); waitFor("Every tracker"); shot("34-downloads-categories")
        openMenu(); waitFor("Go to")
        openFromMore("RSS"); waitFor("Ubuntu 26.04"); shot("35-rss")
        tap("Articles"); tap("Rules"); waitFor("Ubuntu releases"); shot("36-rss-rules"); back()
        openFromMore("Profile"); waitFor("Space on the server"); shot("37-profile")
        scrollTo("Taking the most space"); shot("38-profile-more"); back()
        openFromMore("Users"); waitFor("Streaming in"); waitFor("grandma.plex"); shot("43-users-streaming")
        tap("Ravi"); waitFor("Streaming limit"); shot("39-profile-admin"); scrollTo("Space limit"); shot("44-profile-admin-space"); back(); back()
        openFromMore("Settings"); waitFor("Dark and poster-first")
        scrollTo("Poster size"); shot("40-settings-phone")
        scrollTo("Signed-in devices"); shot("41-settings-account")
        tap("Signed-in devices"); waitFor("Chrome on Windows"); shot("42-devices"); back()
        scrollTo("Notify me on this phone"); scrollTo("Finished downloads"); shot("46-settings-notifications"); back()
        tap("Home"); waitFor("Playing now")
        compose.onAllNodes(androidx.compose.ui.test.hasContentDescription("otifications", substring = true) and hasClickAction()).onFirst().performClick()
        waitFor("VPN not active"); shot("47-notifications")
        tap("Ready to watch"); waitFor("Some signals"); back()
        // Alerts: each channel's triggers, and the newsletters. (Back from the notifications first.)
        back(); waitFor("Playing now")
        openMenu(); waitFor("Go to")
        openFromMore("Alerts"); waitFor("Family"); waitFor("New request"); shot("75-alerts")
        tap("Newsletters"); waitFor("Friday movie night"); shot("76-newsletters"); back()
        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    /** The four styles, each photographed on Home and with the side menu open, and the What's new page. */
    @Test fun styles() {
        connect()
        show()
        waitFor("Playing now")
        for (st in listOf("cinema", "dash", "glass", "compact")) {
            compose.runOnUiThread { state.setPrefs(state.prefs.value.copy(style = st)) }
            compose.waitForIdle(); waitFor("Playing now"); shot("60-home-$st")
            openMenu(); waitFor("Go to"); shot("61-more-$st")
            back(); compose.waitUntil(10_000) { compose.onAllNodes(androidx.compose.ui.test.hasTestTag("menu")).fetchSemanticsNodes().isEmpty() }; waitFor("Playing now")
        }
        openFromMore("FAQ"); waitFor("Tap a question"); tap("The steps (direct connection, best quality):"); waitFor("Map port 32400"); waitFor("LAN Networks"); shot("64-faq"); back()
        openMenu(); waitFor("Go to"); openFromMore("What's new"); waitFor("A new design in four styles"); waitFor("Your version"); shot("62-whats-new"); back()
        openFromMore("Settings"); waitFor("Style"); waitFor("Dashboard"); shot("63-settings-style")
        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    /** Watchlist, "Because you watched", self-healing, the update notes and the app in Hindi. */
    @Test fun version5Pages() {
        fake.latest = "9.9.0"
        connect()
        show()
        waitFor("Version 9.9.0 is out"); waitFor("Kids profiles"); shot("71-home-update-notes")
        waitFor("Playing now")
        scrollTo("Because you watched"); waitFor("Ember Falls"); shot("72-for-you")
        openMenu(); waitFor("Go to")
        openFromMore("Watchlist"); waitFor("Waiting for approval"); shot("73-watchlist"); back()
        openFromMore("Health"); waitFor("to look at"); waitFor("Fix problems by itself"); waitFor("Glass.City.S02E06"); shot("74-health-healing"); back()
        openFromMore("Suggestions"); waitFor("Suggest something"); waitFor("Dark mode for the widget"); shot("76-suggestions"); back()
        openFromMore("Logs"); waitFor("All apps together"); waitFor("Import failed, path does not exist"); shot("77-logs"); back()
        compose.runOnUiThread { state.setPrefs(state.prefs.value.copy(lang = "hi")) }
        compose.waitForIdle(); waitFor("होम"); shot("75-home-hindi")
        compose.runOnUiThread { state.setPrefs(state.prefs.value.copy(lang = "")) }
        compose.waitForIdle()
        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    @Test fun recycleBinAndSharing() {
        connect()
        show()
        waitFor("Playing now")
        // Surprise me: something from the library not watched yet.
        tap("Surprise me"); waitFor("Another"); waitFor("A city made of glass."); tap("Close")
        // An IMDb page shared from the browser: its title page opens.
        compose.runOnUiThread { state.share(com.bdlnaredi.goatstack.data.Shared.parse("https://m.imdb.com/title/tt0111161/?ref_=x")) }
        compose.waitUntil(10_000) { fake.calls.any { it.startsWith("GET /api/resolve?imdb=tt0111161") } }
        waitFor("Some signals"); shot("80-share-imdb")
        back()
        openMenu(); waitFor("Go to")
        openFromMore("Recycle bin"); waitFor("Quiet Orbit (2026)"); waitFor("Put back"); shot("78-recycle-bin"); back()
        openFromMore("Upgrades"); waitFor("Riverside (2025)"); waitFor("Search all"); shot("82-upgrades"); back()
        openFromMore("Watch together"); waitFor("Start one"); waitFor("Coming up and on now"); shot("83-watch-together")
        tap("Quiet Orbit"); waitFor("Open in Plex"); waitFor("12 s behind"); shot("84-watch-party"); back(); back()
        openFromMore("Offline"); waitFor("Nothing saved yet"); waitFor("Save something"); shot("85-offline"); back()
        openFromMore("Lists you follow"); waitFor("Best of 2026"); shot("86-lists-you-follow"); back()
        // A magnet link shared from a browser: offered as a download, into a category.
        compose.runOnUiThread { state.share(com.bdlnaredi.goatstack.data.Shared.parse("Check this magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Neon.Saints.2026.1080p")) }
        waitFor("Add a download"); waitFor("Neon.Saints.2026.1080p")
        tap("Add")
        compose.waitUntil(10_000) { fake.calls.any { it.startsWith("POST /api/torrent/add") } }
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Add a download").fetchSemanticsNodes().isEmpty() }
        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    /** Leaving soon on Home, gaps in shows, live TV, and the address the app keeps to wake the server. */
    @Test fun houseFeatures() {
        connect()
        show()
        waitFor("Playing now")
        scrollTo("Leaving soon"); waitFor("Copper Valley"); waitFor("Goes in"); shot("90-leaving-soon")
        tap("Keep it")
        compose.waitUntil(10_000) { fake.calls.any { it.startsWith("POST /api/leaving/keep") } }
        compose.waitUntil(10_000) { com.bdlnaredi.goatstack.ui.screens.Wol.saved(ApplicationProvider.getApplicationContext()) == "aa:bb:cc:dd:ee:ff" }
        assertTrue("a wake packet is 102 bytes", com.bdlnaredi.goatstack.ui.screens.Wol.packet("aa:bb:cc:dd:ee:ff")?.size == 102)
        openMenu(); waitFor("Go to")
        openFromMore("Wanted"); waitFor("in total"); tap("Gaps in shows"); waitFor("S02: 1–6, 8 here, 7 missing"); shot("91-gaps")
        tap("Search for 1 episode")
        compose.waitUntil(10_000) { fake.calls.any { it.startsWith("POST /api/gaps/search") } }
        back()
        openFromMore("Live TV"); waitFor("Aaj Tak"); waitFor("2 channels"); shot("92-live-tv")
        tap("Aaj Tak")
        val started = org.robolectric.Shadows.shadowOf(ApplicationProvider.getApplicationContext<android.app.Application>()).nextStartedActivity
        assertTrue("the channel plays in the app's player", started?.component?.className == PlayerActivity::class.java.name && started.getStringExtra("live") == "https://example.com/a.m3u8")
        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    /** Streaming services on a title page and in the request dialog; tracker log-ins, freeleech and electricity in Download rules; the monthly report. */
    @Test fun houseFeatures2() {
        connect()
        show()
        waitFor("Playing now")
        tap("Discover"); waitFor("Quiet Orbit")
        compose.onAllNodesWithText("Quiet Orbit").onFirst().performClick(); waitFor("Some signals")
        waitFor("Streams on"); waitFor("Netflix (yours)"); shot("93-streams-on")
        back()
        openFromMore("Download rules"); waitFor("Download rules")
        scrollTo("Tracker log-in reminders"); tap("Tracker log-in reminders"); waitFor("TorrentDay"); waitFor("4 days left (every 89 days)"); shot("94-login-reminders")
        tap("I logged in")
        compose.waitUntil(10_000) { fake.calls.any { it.startsWith("POST /api/logins/done") } }
        scrollTo("Freeleech hunter"); tap("Freeleech hunter"); waitFor("Freeleech now"); waitFor("98% of the 50 newest free · 6 taken"); shot("95-freeleech")
        scrollTo("Electricity"); tap("Electricity"); waitFor("This month so far: 13.2 units, ₹105.6 (about ₹190.1 for the month)")
        back()
        openFromMore("Monthly report"); waitFor("November 2026"); waitFor("Added: 4 movies, 31 episodes."); shot("96-monthly-report")
    }

    @Test fun festivalRow() {
        connect()
        show()
        waitFor("Playing now")
        scrollTo("Diwali in 3 days"); waitFor("Festival of Lights"); shot("97-festival-row")
    }

    @Test fun scoresOnTitle() {
        connect()
        show()
        waitFor("Playing now")
        tap("Discover"); waitFor("Quiet Orbit")
        compose.onAllNodesWithText("Quiet Orbit").onFirst().performClick(); waitFor("Some signals")
        waitFor("IMDb"); waitFor("8.4"); waitFor("91%"); shot("98-scores")
    }

    @Test fun watchSettingsPage() {
        connect()
        show()
        waitFor("Playing now")
        openFromMore("Shared screens and seasons"); waitFor("Kids profiles without a PIN too"); waitFor("Now: Diwali in 3 days.")
        scrollTo("Check now"); tap("Check now"); waitFor("Harbor Lights season 3"); shot("99-watch-settings")
    }

    @Test fun switchProfilePage() {
        connect()
        show()
        waitFor("Playing now")
        openFromMore("Switch profile"); waitFor("Who's watching?"); waitFor("Chhotu")
        tap("Ravi"); waitFor("PIN for Ravi"); shot("100-switch-profile")
    }

    @Test fun onTheWay() {
        connect()
        show()
        waitFor("Playing now")
        openFromMore("On the way"); waitFor("Night Shift"); waitFor("Stuck"); waitFor("No files found are eligible for import")
        waitFor("Downloading 64%"); waitFor("S02E06–E08"); shot("101-on-the-way")
    }

    @Test fun version4Pages() {
        connect()
        show()
        waitFor("Playing now")
        openMenu(); waitFor("Go to")
        // Upcoming has a month calendar as well as the list.
        openFromMore("Upcoming"); waitFor("Being downloaded"); tap("Calendar")
        waitFor(java.time.YearMonth.now().format(java.time.format.DateTimeFormatter.ofPattern("MMMM yyyy", java.util.Locale.getDefault())))
        waitFor("Today"); shot("50-upcoming-calendar"); back()
        // Apps can be stopped and started.
        openFromMore("Stack"); waitFor("VPN connected"); scrollTo("Jellyfin"); waitFor("Tap Start"); shot("51-stack-stopped"); back()
        // Wanted: interactive search, then download one release.
        openFromMore("Wanted"); waitFor("in total")
        compose.onAllNodes(androidx.compose.ui.test.hasContentDescription("Choose a release")).onFirst().performClick()
        waitFor("2160p.WEB-DL"); waitFor("Not wanted in profile"); shot("52-releases")
        tap("Download"); waitFor("Sent to downloader")
        assertTrue("the grab reached the server", fake.calls.any { it.startsWith("POST /api/grab") })
        back(); back()
        // RSS: tick several articles and download them in one go.
        openFromMore("RSS"); waitFor("Ubuntu 26.04")
        tap("Select"); waitFor("0 selected")
        compose.onAllNodesWithText("Ubuntu 26.04 LTS desktop amd64").onFirst().performClick()
        compose.onAllNodesWithText("Fedora 45 Workstation x86_64").onFirst().performClick()
        waitFor("2 selected"); shot("54-rss-select")
        // Download is an icon now: found by what it says to screen readers.
        compose.onAllNodes(androidx.compose.ui.test.hasContentDescription("Download 2", substring = true) and hasClickAction()).onFirst().performClick(); compose.waitForIdle()
        compose.waitUntil(10_000) { fake.calls.any { it.startsWith("POST /api/rss/download") } }
        back()
        // Admins link their Plex account here before they can sign in with Plex.
        openFromMore("Settings"); waitFor("Dark and poster-first"); scrollTo("Sign in with Plex"); waitFor("Linked to ann.plex"); shot("53-settings-plex")
        assertTrue("calls the pretend server does not know: ${fake.misses}", fake.misses.isEmpty())
    }

    /** A tap on Continue watching opens the title's page; Resume there plays it in the app's own player, from where it was left. */
    @Test fun playsInTheApp() {
        connect()
        show()
        waitFor("Playing now")
        scrollTo("Continue watching"); waitFor("Glass Meridian")
        compose.onAllNodesWithText("Glass Meridian").onFirst().performClick()
        waitFor("Resume from 44:24"); waitFor("Save to this phone"); waitFor("Open in Jellyfin"); shot("55-title-page")
        assertTrue("nothing plays before Resume", org.robolectric.Shadows.shadowOf(ApplicationProvider.getApplicationContext<android.app.Application>()).peekNextStartedActivity()?.component?.className != PlayerActivity::class.java.name)
        tap("Resume from 44:24")
        val started = org.robolectric.Shadows.shadowOf(ApplicationProvider.getApplicationContext<android.app.Application>()).nextStartedActivity
        assertTrue("the player opened", started?.component?.className == PlayerActivity::class.java.name)
        assertTrue("for that title", started.getStringExtra("key") == "m1" && started.getStringExtra("sid") == "j1")
        assertTrue("from where it was left", started.getDoubleExtra("at", 0.0) in 0.36..0.38)
    }
}
