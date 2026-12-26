package com.bdlnaredi.goatstack

import android.app.AlertDialog
import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import android.app.DownloadManager
import android.os.Environment
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import androidx.media3.ui.PlayerView
import com.bdlnaredi.goatstack.data.PlayLink
import com.bdlnaredi.goatstack.data.Store
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File

/**
 * The app's own video player. Plays a movie or episode from Plex or Jellyfin (through a short-lived link from the
 * server: the original file, or a smaller stream on mobile data), or a video saved on the phone. Seeking, audio and
 * subtitle tracks, speed, picture-in-picture, and it carries on where you stopped. On an episode, previous and next
 * go to the episodes either side (and the next one starts by itself at the end); Save keeps what is playing on the phone.
 * When Plex, Jellyfin or Emby know where the intro and the end credits are, "Skip intro" and "Next episode" show
 * while they play (and intros can be skipped by themselves, chosen under the quality button).
 */
@OptIn(UnstableApi::class)
class PlayerActivity : ComponentActivity() {
    companion object {
        private val QUALITY = listOf("orig" to "Original", "1080" to "1080p", "720" to "720p", "480" to "480p")

        /** Plays [key] from the media server [sid]; [at] is the part already watched (0 to 1). */
        fun stream(ctx: Context, sid: String, key: String, title: String, sub: String = "", at: Double = 0.0) =
            ctx.startActivity(Intent(ctx, PlayerActivity::class.java).putExtra("sid", sid).putExtra("key", key).putExtra("title", title).putExtra("sub", sub).putExtra("at", at)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

        /** Plays a live TV channel ([url] straight from the channel list). */
        fun live(ctx: Context, url: String, name: String, group: String = "") =
            ctx.startActivity(Intent(ctx, PlayerActivity::class.java).putExtra("live", url).putExtra("title", name).putExtra("sub", group).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

        /** Plays a video saved on the phone. */
        fun file(ctx: Context, f: File) =
            ctx.startActivity(Intent(ctx, PlayerActivity::class.java).putExtra("file", f.absolutePath).putExtra("title", f.nameWithoutExtension).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private var player: ExoPlayer? = null
    private lateinit var view: PlayerView
    private lateinit var qualityBtn: TextView
    private lateinit var saveBtn: TextView
    private lateinit var titleView: TextView
    private lateinit var skipBtn: TextView
    private lateinit var sleepBtn: TextView
    /** Sleep timer: stop at this moment (elapsed real time), or at the end of what is playing. */
    private var sleepAt = 0L
    private var sleepEnd = false
    /** Intro and credits of what is playing, and the ones already skipped by themselves (each only once). */
    private var markers: List<com.bdlnaredi.goatstack.data.Marker> = emptyList()
    private val autoSkipped = mutableSetOf<Double>()
    private var skipJob: kotlinx.coroutines.Job? = null
    private var sid = ""; private var key = ""; private var file: String? = null
    /** The sound track and subtitles picked in this player (a smaller stream is made again with them), and their languages. */
    private var tracks = com.bdlnaredi.goatstack.data.PlayTracks()
    private var wantAudio: Long? = null; private var wantSubs: Long? = null
    private var resumeAsked = false
    private var progressJob: kotlinx.coroutines.Job? = null
    private lateinit var tracksBtn: TextView
    /** A live TV channel: no resume, no quality, no saving, no episodes either side. */
    private var live: String? = null
    /** Not from the media server: the quality and save buttons are not shown. */
    private val notServer get() = file != null || live != null
    /** Movie night intro: trailers shown (in a web view, from YouTube) before a movie. */
    private var preroll: FrameLayout? = null
    private var prerollWeb: android.webkit.WebView? = null
    private lateinit var root: FrameLayout
    private var title = ""; private var sub = ""
    private var quality = "orig"
    /** For a smaller stream: where in the title the stream's time 0 is (seconds). */
    private var base = 0L
    private var duration = 0L
    private var doneSent = false
    private val prefs by lazy { getSharedPreferences("player", MODE_PRIVATE) }
    private val resumeKey get() = file?.let { "file:$it" } ?: "$sid:$key"
    /** An episode either side: on the server ([key]) or saved on the phone ([file]). */
    private data class Ep(val key: String, val title: String, val sub: String, val file: String? = null)
    private var prevEp: Ep? = null
    private var nextEp: Ep? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars()); systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        view = PlayerView(this).apply {
            setBackgroundColor(Color.BLACK); keepScreenOn = true
            setShowSubtitleButton(true); setShowNextButton(true); setShowPreviousButton(true)
            contentDescription = "Video player"
        }
        qualityBtn = TextView(this).apply {
            setTextColor(Color.WHITE); textSize = 14f; setPadding(36, 24, 36, 24); setBackgroundColor(0x66000000)
            contentDescription = "Picture quality"; isFocusable = true
            setOnClickListener { askQuality() }
        }
        saveBtn = TextView(this).apply {
            text = "⤓ Save"; setTextColor(Color.WHITE); textSize = 14f; setPadding(36, 24, 36, 24); setBackgroundColor(0x66000000)
            contentDescription = "Save to this phone"; isFocusable = true
            setOnClickListener { saveToPhone() }
        }
        titleView = TextView(this).apply { setTextColor(Color.WHITE); textSize = 16f; setPadding(36, 24, 36, 24); setShadowLayer(4f, 0f, 0f, Color.BLACK) }
        skipBtn = TextView(this).apply {
            setTextColor(Color.BLACK); textSize = 16f; setPadding(48, 28, 48, 28); visibility = View.GONE; isFocusable = true
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            background = android.graphics.drawable.GradientDrawable().apply { cornerRadius = 18f; setColor(0xF2FFFFFF.toInt()) }
            setOnClickListener { skipNow() }
        }
        sleepBtn = TextView(this).apply {
            text = "☾ Sleep"; setTextColor(Color.WHITE); textSize = 14f; setPadding(36, 24, 36, 24); setBackgroundColor(0x66000000)
            contentDescription = "Sleep timer"; isFocusable = true
            setOnClickListener { askSleep() }
        }
        tracksBtn = TextView(this).apply {
            text = "🔊 Sound & subtitles"; setTextColor(Color.WHITE); textSize = 14f; setPadding(36, 24, 36, 24); setBackgroundColor(0x66000000)
            contentDescription = "Sound and subtitles"; isFocusable = true; visibility = View.GONE
            setOnClickListener { askTracks() }
        }
        view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { v -> qualityBtn.visibility = if (!notServer) v else View.GONE; saveBtn.visibility = if (!notServer) v else View.GONE; titleView.visibility = v
            tracksBtn.visibility = if (!notServer && (tracks.audio.size > 1 || tracks.subs.size > 1)) v else View.GONE
            sleepBtn.visibility = if (sleepAt > 0 || sleepEnd) View.VISIBLE else v })
        root = FrameLayout(this)
        setContentView(root.apply {
            addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            addView(titleView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START))
            addView(qualityBtn, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END))
            addView(saveBtn, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END).apply { topMargin = 150 })
            addView(sleepBtn, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END).apply { topMargin = 300 })
            addView(tracksBtn, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END).apply { topMargin = 450 })
            addView(skipBtn, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply { bottomMargin = 300; marginEnd = 48 })
        })
        watchMarkers()
        load(intent)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); savePosition(); load(intent) }

    private fun load(i: Intent) {
        closePreroll()
        file = i.getStringExtra("file"); live = i.getStringExtra("live"); sid = i.getStringExtra("sid").orEmpty(); key = i.getStringExtra("key").orEmpty()
        title = i.getStringExtra("title").orEmpty(); sub = i.getStringExtra("sub").orEmpty(); doneSent = false
        tracks = com.bdlnaredi.goatstack.data.PlayTracks(); wantAudio = null; wantSubs = null; resumeAsked = false
        titleView.text = listOf(title, sub).filter { it.isNotBlank() }.joinToString(" · ")
        prevEp = null; nextEp = null
        markers = emptyList(); autoSkipped.clear(); skipBtn.visibility = View.GONE
        val lv = live
        if (lv != null) {
            qualityBtn.visibility = View.GONE; saveBtn.visibility = View.GONE; base = 0L; duration = 0L
            start(MediaItem.Builder().setUri(lv).setMediaMetadata(meta()).apply { if (lv.contains(".m3u8", true)) setMimeType(MimeTypes.APPLICATION_M3U8) }.build(), 0L)
            return
        }
        findAround()
        val saved = prefs.getLong(resumeKey, 0L)
        val f = file
        if (f != null) { start(MediaItem.Builder().setUri(Uri.fromFile(File(f))).setMediaMetadata(meta()).build(), saved * 1000); return }
        // On mobile data a smaller stream, on Wi-Fi the original (unless chosen otherwise before).
        val metered = runCatching { (getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered }.getOrDefault(false)
        quality = prefs.getString(if (metered) "q.cell" else "q.wifi", if (metered) "720" else "orig")!!
        val from = if (saved > 0) saved else 0L
        val at = if (saved > 0) 0.0 else i.getDoubleExtra("at", 0.0)
        // A movie from the start: a trailer or two first, when the person turned on movie night intro.
        if (from == 0L && at == 0.0 && !Regex("S\\d+\\s*E\\d+", RegexOption.IGNORE_CASE).containsMatchIn(sub)) maybePreroll { open(from, at) }
        else open(from, at)
    }

    /** Asks the server for trailers to show first; [then] starts the movie (right away when there are none). */
    private fun maybePreroll(then: () -> Unit) {
        val t = title
        lifecycleScope.launch {
            val r = runCatching { withContext(Dispatchers.IO) { Widgets.api(this@PlayerActivity) }?.get<com.bdlnaredi.goatstack.data.Preroll>("/api/preroll?title=" + Uri.encode(t)) }.getOrNull()
            if (t != title || isFinishing) return@launch
            val l = r?.trailers.orEmpty()
            if (l.isEmpty()) then() else showPreroll(l, then)
        }
    }

    /** The trailers, full screen, played by YouTube's own player; Skip (or the back button) goes to the movie. */
    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    private fun showPreroll(list: List<com.bdlnaredi.goatstack.data.Trailer>, then: () -> Unit) {
        var done = false
        var started = false
        val label = TextView(this).apply { setTextColor(Color.WHITE); textSize = 15f; setPadding(40, 28, 40, 28); setShadowLayer(4f, 0f, 0f, Color.BLACK) }
        fun say(i: Int) { val x = list.getOrNull(i) ?: return; label.text = (if (x.soon) "Coming to your library: " else "Also in your library: ") + x.title + (if (x.year > 0) " (${x.year})" else "") }
        fun finishIt() { if (done) return; done = true; closePreroll(); then() }
        val web = android.webkit.WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.domStorageEnabled = true
            addJavascriptInterface(object {
                @android.webkit.JavascriptInterface fun playing(i: Int) { runOnUiThread { started = true; say(i) } }
                @android.webkit.JavascriptInterface fun done() { runOnUiThread { finishIt() } }
            }, "Android")
        }
        val skip = TextView(this).apply {
            text = "Skip to the movie ›"; setTextColor(Color.BLACK); textSize = 16f; setPadding(48, 28, 48, 28); isFocusable = true
            setTypeface(typeface, android.graphics.Typeface.BOLD); contentDescription = "Skip the trailers"
            background = android.graphics.drawable.GradientDrawable().apply { cornerRadius = 18f; setColor(0xF2FFFFFF.toInt()) }
            setOnClickListener { finishIt() }
        }
        val box = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK); isClickable = true
            addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            addView(label, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START))
            addView(skip, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply { bottomMargin = 120; marginEnd = 48 })
        }
        preroll = box; prerollWeb = web
        root.addView(box, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        say(0)
        // YouTube asks apps to say who they are (the Referer): the page is given this app's name as its address.
        web.loadDataWithBaseURL("https://$packageName", TrailerPage.html(list.map { it.key }, "https://$packageName"), "text/html", "utf-8", null)
        // Nothing plays (no network to YouTube, or blocked): straight to the movie.
        root.postDelayed({ if (!started) finishIt() }, 12_000)
    }

    private fun closePreroll() {
        prerollWeb?.let { runCatching { it.stopLoading(); it.loadUrl("about:blank"); it.destroy() } }
        preroll?.let { root.removeView(it) }
        preroll = null; prerollWeb = null
    }

    @Deprecated("Back during the trailers skips them")
    override fun onBackPressed() {
        val b = preroll
        if (b != null) { b.getChildAt(2)?.performClick(); return }
        @Suppress("DEPRECATION") super.onBackPressed()
    }

    /** Asks the server for a link at [quality], starting [from] seconds in (or [at], the part watched). */
    private fun open(from: Long, at: Double = 0.0) {
        qualityBtn.text = QUALITY.firstOrNull { it.first == quality }?.second ?: quality
        lifecycleScope.launch {
            try {
                val api = withContext(Dispatchers.IO) { Widgets.api(this@PlayerActivity) } ?: throw IllegalStateException("Sign in to the app first")
                val server = withContext(Dispatchers.IO) { Store(this@PlayerActivity).load().server }.trimEnd('/')
                val r = api.post<PlayLink>("/api/play", buildJsonObject {
                    put("sid", sid); put("key", key); put("title", title); put("sub", sub); put("q", quality); put("from", from); put("at", at)
                    wantAudio?.let { put("audio", it) }; wantSubs?.let { put("subs", it) }
                    // The next episode keeps the languages picked for the last one.
                    prefs.getString("aLang", null)?.let { put("audioLang", it) }; prefs.getString("sLang", null)?.let { put("subLang", it) }
                })
                // Where you stopped on another device (Plex, Jellyfin or the web page): carried on from there.
                if (!resumeAsked && from == 0L && at == 0.0 && r.resume > 30) {
                    resumeAsked = true
                    Toast.makeText(this@PlayerActivity, "Carrying on from " + hms(r.resume), Toast.LENGTH_SHORT).show()
                    if (r.hls) { open(r.resume); return@launch }
                }
                resumeAsked = true
                tracks = r.tracks
                duration = r.duration; markers = r.markers
                base = if (r.hls) r.from else 0L
                val item = MediaItem.Builder().setUri(server + r.url).setMediaMetadata(meta())
                    .apply { if (r.hls) setMimeType(MimeTypes.APPLICATION_M3U8) }.build()
                start(item, if (r.hls) 0L else (if (r.resume > 30 && from == 0L && at == 0.0) r.resume else r.from) * 1000)
            } catch (e: Exception) { Toast.makeText(this@PlayerActivity, e.message ?: "Could not play that", Toast.LENGTH_LONG).show(); finish() }
        }
    }

    private fun meta() = MediaMetadata.Builder().setTitle(title).setSubtitle(sub).build()

    private fun start(item: MediaItem, at: Long) {
        val p = player ?: ExoPlayer.Builder(this).setSeekBackIncrementMs(10_000).setSeekForwardIncrementMs(30_000).build().also { p ->
            player = p; view.player = wrapped(p)
            p.setAudioAttributes(androidx.media3.common.AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            applyLangs(p)
            p.addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) finished() }
                override fun onPlayerError(error: PlaybackException) { Toast.makeText(this@PlayerActivity, "Could not play: ${error.errorCodeName}", Toast.LENGTH_LONG).show() }
                override fun onVideoSizeChanged(size: VideoSize) { pipParams()?.let { runCatching { setPictureInPictureParams(it) } } }
                override fun onIsPlayingChanged(playing: Boolean) { if (!playing) savePosition(); progress(if (playing) "playing" else "paused"); progressLoop(playing) }
            })
        }
        p.setMediaItem(item, at.coerceAtLeast(0)); p.prepare(); p.playWhenReady = true
    }

    /** Seconds into the title. */
    private fun position(): Long = base + (player?.currentPosition ?: 0L) / 1000
    private fun length(): Long = duration.takeIf { it > 0 } ?: player?.duration?.takeIf { it > 0 }?.let { base + it / 1000 } ?: 0L

    private fun savePosition() {
        if (live != null) return
        val p = player ?: return
        if (p.playbackState == Player.STATE_IDLE) return
        val pos = position(); val len = length()
        // Near the end counts as watched: nothing to carry on from.
        if (pos < 30 || (len > 0 && pos > len * 0.95)) prefs.edit().remove(resumeKey).apply() else prefs.edit().putLong(resumeKey, pos).apply()
    }

    private fun finished() {
        if (live != null) { finish(); return }
        prefs.edit().remove(resumeKey).apply()
        if (file == null && !doneSent) {
            doneSent = true
            val s = sid; val k = key
            lifecycleScope.launch { runCatching { Widgets.api(this@PlayerActivity)?.send("POST", "/api/play/done", buildJsonObject { put("sid", s); put("key", k) }) } }
        }
        // The sleep timer was "at the end of this one": nothing more starts.
        if (sleepEnd) { sleepEnd = false; Toast.makeText(this, "Sleep timer: stopped. Good night!", Toast.LENGTH_LONG).show(); finish(); return }
        // An episode with one after it: that one starts.
        val n = nextEp
        if (n != null) { Toast.makeText(this, "Next: " + listOf(n.title, n.sub).filter { it.isNotBlank() }.joinToString(" · "), Toast.LENGTH_SHORT).show(); go(n) } else finish()
    }

    /** The player as the controls see it: previous and next go to the episodes either side. */
    private fun wrapped(p: ExoPlayer): Player = object : ForwardingPlayer(p) {
        override fun getAvailableCommands(): Player.Commands = super.getAvailableCommands().buildUpon()
            .addIf(Player.COMMAND_SEEK_TO_NEXT, nextEp != null).addIf(Player.COMMAND_SEEK_TO_PREVIOUS, true).build()
        override fun isCommandAvailable(command: Int): Boolean = when (command) {
            Player.COMMAND_SEEK_TO_NEXT -> nextEp != null
            Player.COMMAND_SEEK_TO_PREVIOUS -> true
            else -> super.isCommandAvailable(command)
        }
        override fun seekToNext() { nextEp?.let { go(it) } }
        // A few seconds in, or no episode before: back to the start of this one (like any player).
        override fun seekToPrevious() {
            val pr = prevEp
            if (pr != null && position() < 6) go(pr) else if (base > 0) open(0) else seekTo(0)
        }
    }

    /** Plays [e] in place of what is playing (what was playing keeps its place, to carry on from later). */
    private fun go(e: Ep) {
        savePosition()
        val i = Intent().putExtra("title", e.title).putExtra("sub", e.sub)
        if (e.file != null) i.putExtra("file", e.file) else i.putExtra("sid", sid).putExtra("key", e.key)
        load(i)
    }

    /** The episodes either side: the server knows them for a stream; for a saved one, the saved files of the same show. */
    private fun findAround() {
        val f = file
        if (f != null) {
            val me = File(f)
            val show = Regex("^(.*) - S\\d{2}E\\d{2}").find(me.nameWithoutExtension)?.groupValues?.get(1) ?: return
            val list = me.parentFile?.listFiles()?.filter { it.isFile && it.nameWithoutExtension.startsWith("$show - S") }?.sortedBy { it.name }.orEmpty()
            val i = list.indexOfFirst { it.absolutePath == me.absolutePath }
            fun ep(x: File) = Ep("", x.nameWithoutExtension, "", x.absolutePath)
            prevEp = list.getOrNull(i - 1)?.let(::ep); nextEp = if (i >= 0) list.getOrNull(i + 1)?.let(::ep) else null
            refreshControls(); return
        }
        val s = sid; val k = key
        lifecycleScope.launch {
            val r = runCatching { withContext(Dispatchers.IO) { Widgets.api(this@PlayerActivity) }?.get<JsonObject>("/api/play/around?sid=" + Uri.encode(s) + "&key=" + Uri.encode(k)) }.getOrNull() ?: return@launch
            if (s != sid || k != key) return@launch
            fun ep(o: Any?): Ep? = (o as? JsonObject)?.let { j -> Ep((j["key"] as? JsonPrimitive)?.contentOrNull ?: return@let null, (j["title"] as? JsonPrimitive)?.contentOrNull ?: "", (j["sub"] as? JsonPrimitive)?.contentOrNull ?: "") }
            prevEp = ep(r["prev"]); nextEp = ep(r["next"])
            refreshControls()
        }
    }

    /** Seconds into the title, to the tenth. */
    private fun exactPosition(): Double = base + (player?.currentPosition ?: 0L) / 1000.0

    /** The intro or credits playing now (not in its last second, so the button does not flash at the end). */
    private fun markerNow(): com.bdlnaredi.goatstack.data.Marker? { val t = exactPosition(); return markers.firstOrNull { t >= it.start && t < it.end - 1 } }

    /** Twice a second: shows "Skip intro" / "Next episode" while one plays, and skips intros by themselves when chosen. */
    private fun watchMarkers() {
        skipJob?.cancel()
        skipJob = lifecycleScope.launch {
            while (true) {
                kotlinx.coroutines.delay(500)
                sleepTick()
                val m = if (player?.isPlaying == true || player?.playbackState == Player.STATE_READY) markerNow() else null
                if (m == null || isInPictureInPictureMode) { skipBtn.visibility = View.GONE; continue }
                if (m.type == "intro" && prefs.getBoolean("autoskip", false) && autoSkipped.add(m.start)) {
                    skipNow(); Toast.makeText(this@PlayerActivity, "Skipped the intro", Toast.LENGTH_SHORT).show(); continue
                }
                val label = if (m.type == "intro") "Skip intro" else if (nextEp != null) "Next episode ▸" else "Skip credits"
                if (skipBtn.text.toString() != label) { skipBtn.text = label; skipBtn.contentDescription = label }
                skipBtn.visibility = View.VISIBLE
            }
        }
    }

    /** Sleep timer: the sound fades over the last 20 seconds, then it pauses (or, for "end of this one", it stops there). */
    private fun sleepTick() {
        val p = player ?: return
        val left = when {
            sleepAt > 0 -> sleepAt - android.os.SystemClock.elapsedRealtime()
            sleepEnd && length() > 0 -> (length() - position()) * 1000
            else -> { if (p.volume < 1f) p.volume = 1f; return }
        }
        sleepBtn.text = "☾ " + if (sleepEnd) "End of this one" else "%d:%02d".format(left.coerceAtLeast(0) / 60000, left.coerceAtLeast(0) / 1000 % 60)
        if (sleepEnd) { p.volume = (left / 20000f).coerceIn(0.05f, 1f); return }
        if (left > 20000) { p.volume = 1f; return }
        p.volume = (left / 20000f).coerceIn(0f, 1f)
        if (left <= 0) {
            sleepAt = 0; p.pause(); p.volume = 1f; savePosition(); sleepBtn.text = "☾ Sleep"
            Toast.makeText(this, "Sleep timer: paused. Good night!", Toast.LENGTH_LONG).show()
        }
    }

    private fun askSleep() {
        val opts = listOf(0 to "Off", 15 to "15 minutes", 30 to "30 minutes", 45 to "45 minutes", 60 to "1 hour", 90 to "1½ hours", -1 to "At the end of this one")
        val cur = if (sleepEnd) -1 else if (sleepAt > 0) -2 else 0
        AlertDialog.Builder(this).setTitle("Sleep timer")
            .setSingleChoiceItems(opts.map { it.second }.toTypedArray(), opts.indexOfFirst { it.first == cur }) { d, which ->
                d.dismiss()
                val m = opts[which].first
                sleepEnd = m == -1; sleepAt = if (m > 0) android.os.SystemClock.elapsedRealtime() + m * 60_000L else 0L
                player?.volume = 1f
                if (m == 0) sleepBtn.text = "☾ Sleep"
                Toast.makeText(this, if (m == 0) "Sleep timer off" else if (m == -1) "Stops at the end of this one" else "Pauses in ${opts[which].second}", Toast.LENGTH_SHORT).show()
            }.show()
    }

    /** The person's languages (Profile → Player languages): sound starts in the first the video has; subtitles if chosen. */
    private fun applyLangs(p: ExoPlayer) {
        lifecycleScope.launch {
            val me = runCatching { withContext(Dispatchers.IO) { Widgets.api(this@PlayerActivity) }?.get<JsonObject>("/api/me") }.getOrNull() ?: return@launch
            val u = (me["user"] as? JsonObject) ?: me
            val audio = (u["audioLangs"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
            val subs = (u["subLang"] as? JsonPrimitive)?.contentOrNull.orEmpty()
            if (audio.isEmpty() && subs.isEmpty()) return@launch
            p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().apply {
                if (audio.isNotEmpty()) setPreferredAudioLanguages(*audio.toTypedArray())
                if (subs.isNotEmpty()) setPreferredTextLanguages(subs).setSelectUndeterminedTextLanguage(false)
            }.build()
        }
    }

    /** The button: past the intro; at the credits, the next episode (or the end of a movie). */
    private fun skipNow() {
        val m = markerNow() ?: return
        skipBtn.visibility = View.GONE
        if (m.type == "intro") seekTitle(m.end) else nextEp?.let { go(it) } ?: finished()
    }

    /** Goes to [t] seconds into the title (a smaller stream that starts later than that is asked for again from there). */
    private fun seekTitle(t: Double) {
        val p = player ?: return
        if (t >= base) p.seekTo(((t - base) * 1000).toLong()) else open(t.toLong())
    }

    /** The controls look again at what previous and next can do. */
    private fun refreshControls() { player?.let { view.player = wrapped(it) } }

    /** Save: what is playing is saved on the phone (at the quality playing; the original when that is what plays). */
    private fun saveToPhone() {
        if (notServer) return
        val s = sid; val k = key; val t = title; val sb = sub; val q = quality
        lifecycleScope.launch {
            try {
                val api = withContext(Dispatchers.IO) { Widgets.api(this@PlayerActivity) } ?: throw IllegalStateException("Sign in to the app first")
                val server = withContext(Dispatchers.IO) { Store(this@PlayerActivity).load().server }.trimEnd('/')
                val r = api.post<com.bdlnaredi.goatstack.data.OfflineLink>("/api/offline", buildJsonObject { put("sid", s); put("key", k); put("title", t); put("sub", sb); put("q", q) })
                val name = r.name.replace(Regex("[^\\w .()-]"), "_") + "." + (r.ext.ifEmpty { "mkv" })
                val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(DownloadManager.Request(Uri.parse(server + r.url)).setTitle(r.name).setDescription("Saving for offline")
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalFilesDir(this@PlayerActivity, Environment.DIRECTORY_MOVIES, "GoatStack/$name"))
                Toast.makeText(this@PlayerActivity, "Saving to this phone. It shows under Offline when done.", Toast.LENGTH_LONG).show()
            } catch (e: Exception) { Toast.makeText(this@PlayerActivity, e.message ?: "Could not save it", Toast.LENGTH_LONG).show() }
        }
    }

    private fun askQuality() {
        val labels = QUALITY.map { it.second }.toTypedArray()
        AlertDialog.Builder(this).setTitle("Picture quality")
            .setSingleChoiceItems(labels, QUALITY.indexOfFirst { it.first == quality }) { d, which ->
                d.dismiss()
                val q = QUALITY[which].first
                if (q == quality) return@setSingleChoiceItems
                quality = q
                val metered = runCatching { (getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered }.getOrDefault(false)
                prefs.edit().putString(if (metered) "q.cell" else "q.wifi", q).apply()
                open(position())
            }
            .setNeutralButton(if (prefs.getBoolean("autoskip", false)) "Stop skipping intros by itself" else "Skip intros by itself") { _, _ ->
                val on = !prefs.getBoolean("autoskip", false); prefs.edit().putBoolean("autoskip", on).apply()
                Toast.makeText(this, if (on) "Intros are skipped by themselves" else "Intros show a Skip button", Toast.LENGTH_SHORT).show()
            }.show()
    }

    private fun pipParams(): PictureInPictureParams? {
        val s = player?.videoSize ?: return null
        val r = if (s.width > 0 && s.height > 0) Rational(s.width, s.height).let { if (it.toFloat() > 2.39f) Rational(239, 100) else if (it.toFloat() < 0.42f) Rational(42, 100) else it } else Rational(16, 9)
        return PictureInPictureParams.Builder().setAspectRatio(r).apply { if (Build.VERSION.SDK_INT >= 31) setAutoEnterEnabled(player?.isPlaying == true) }.build()
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (player?.isPlaying == true && Build.VERSION.SDK_INT < 31 && packageManager.hasSystemFeature("android.software.picture_in_picture"))
            runCatching { pipParams()?.let { enterPictureInPictureMode(it) } }
    }

    override fun onPictureInPictureModeChanged(inPip: Boolean, cfg: Configuration) {
        super.onPictureInPictureModeChanged(inPip, cfg)
        view.useController = !inPip
        qualityBtn.visibility = if (inPip || notServer) View.GONE else qualityBtn.visibility
        saveBtn.visibility = if (inPip || notServer) View.GONE else saveBtn.visibility
        if (inPip) { skipBtn.visibility = View.GONE; sleepBtn.visibility = View.GONE }
    }

    override fun onPause() { super.onPause(); savePosition() }

    override fun onStop() {
        super.onStop()
        savePosition()
        // Left the player (or closed the small window): it stops.
        player?.pause()
        if (!isChangingConfigurations) { player?.release(); player = null; view.player = null; finish() }
    }

    override fun onDestroy() { progress("stopped"); progressJob?.cancel(); closePreroll(); player?.release(); player = null; super.onDestroy() }

    private fun hms(s: Long): String = if (s >= 3600) String.format(java.util.Locale.US, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) else String.format(java.util.Locale.US, "%d:%02d", s / 60, s % 60)

    /** Tells the server where you are, so Continue watching on the TV, the web page and here carry on from it. */
    private fun progress(state: String) {
        if (live != null || file != null || sid.isBlank() || key.isBlank()) return
        val pos = position(); val len = length(); val s = sid; val k = key
        if (pos < 5) return
        val app = applicationContext
        kotlinx.coroutines.CoroutineScope(Dispatchers.IO).launch {
            runCatching { Widgets.api(app)?.send("POST", "/api/play/progress", buildJsonObject { put("sid", s); put("key", k); put("pos", pos); put("dur", len); put("state", state) }) }
        }
    }
    private fun progressLoop(on: Boolean) {
        progressJob?.cancel(); progressJob = null
        if (on) progressJob = lifecycleScope.launch { while (true) { kotlinx.coroutines.delay(30_000); progress("playing") } }
    }

    /** Sound and subtitles: the tracks the video has. A smaller stream is made again with the one picked. */
    private fun askTracks() {
        val a = tracks.audio; val sb = tracks.subs
        val labels = (a.map { "🔊 " + it.label } + sb.map { "💬 " + it.label }).toTypedArray()
        val checked = (a.map { it.on } + sb.map { it.on }).toBooleanArray()
        AlertDialog.Builder(this).setTitle("Sound and subtitles")
            .setItems(labels.mapIndexed { i, l -> if (checked[i]) "✓ $l" else l }.toTypedArray()) { d, which ->
                d.dismiss()
                if (which < a.size) { val t = a[which]; if (t.on) return@setItems; wantAudio = t.id; if (t.lang.isNotBlank()) prefs.edit().putString("aLang", t.lang).apply() }
                else { val t = sb[which - a.size]; if (t.on) return@setItems; wantSubs = t.id; prefs.edit().putString("sLang", if (t.id < 0) "off" else t.lang.ifBlank { "off" }).apply() }
                open(position())
            }.show()
    }
}
