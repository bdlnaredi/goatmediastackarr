package com.bdlnaredi.goatstack.data

import kotlinx.serialization.Serializable

// Version 3 pages. Same rule as Models.kt: every field has a default.

// ---------- A movie or show in full (/api/title) ----------
@Serializable
data class TitleInfo(
    val type: String = "movie", val id: Long = 0, val title: String = "", val year: String = "", val date: String = "",
    val tagline: String = "", val overview: String = "", val poster: String = "", val backdrop: String = "", val rating: Double = 0.0,
    val runtime: Int = 0, val genres: List<String> = emptyList(), val status: String = "", val studio: String = "",
    val cast: List<CastMember> = emptyList(), val seasons: List<TitleSeason> = emptyList(), val trailer: String = "",
    val seerr: String = "", val available: Int = 0, val library: LibLink? = null, val request: ReqState? = null,
    val similar: List<MediaCard> = emptyList(), val watch: Boolean = false, val collection: CollRef? = null, val maker: Maker? = null,
    val ids: TitleIds? = null,
)
@Serializable data class TitleIds(val imdb: String = "", val tmdb: Long = 0)
/** The studio (movies) or network (shows) a title comes from. */
@Serializable data class Maker(val id: Long = 0, val name: String = "", val kind: String = "")
@Serializable data class CollRef(val id: Long = 0, val name: String = "", val poster: String = "")

// ---------- Watchlist, collections, "Because you watched", missing episodes ----------
@Serializable data class WatchItem(
    val uid: String = "", val type: String = "movie", val id: Long = 0, val title: String = "", val year: String = "", val poster: String = "",
    val added: Long = 0, val inLib: Boolean = false, val wanted: Boolean = false, val request: String = "",
)
@Serializable data class Watchlist(val auto: Boolean = false, val items: List<WatchItem> = emptyList())
/** The answer to adding: [requested] is "approved", "pending", an object with an error, or nothing. */
@Serializable data class WatchAdd(val ok: Boolean = false, val items: List<WatchItem> = emptyList(), val requested: kotlinx.serialization.json.JsonElement? = null)
@Serializable data class ForYou(val rows: List<ForYouRow> = emptyList())
@Serializable data class ForYouRow(val because: Because = Because(), val source: String = "", val items: List<MediaCard> = emptyList())
@Serializable data class Because(val type: String = "movie", val id: Long = 0, val title: String = "")
@Serializable data class TitleCollection(
    val id: Long = 0, val name: String = "", val overview: String = "", val poster: String = "", val backdrop: String = "", val seerr: String = "",
    val parts: List<CollPart> = emptyList(),
)
@Serializable data class CollPart(
    val type: String = "movie", val id: Long = 0, val title: String = "", val year: String = "", val poster: String = "",
    val rating: Double = 0.0, val available: Int = 0, val inLib: Boolean = false, val requested: Boolean = false,
)
@Serializable data class CollAsk(val asked: Int = 0, val approved: Int = 0, val waiting: Int = 0, val errors: List<String> = emptyList())
@Serializable data class TitleEpisode(
    val season: Int = 0, val num: Int = 0, val title: String = "", val date: String = "", val aired: Boolean = false,
    val has: Boolean = false, val monitored: Boolean = false, val asked: Boolean = false,
)
/** Self-healing on the Health page: its settings and what it fixed. */
@Serializable data class Heal(val cfg: HealCfg = HealCfg(), val log: List<HealEntry> = emptyList())
@Serializable data class HealCfg(val on: Boolean = true, val stuck: Boolean = true, val failed: Boolean = true, val apps: Boolean = true, val hours: Int = 24)
@Serializable data class HealEntry(val at: Long = 0, val kind: String = "", val app: String = "", val title: String = "", val what: String = "")

@Serializable data class CastMember(val id: Long = 0, val name: String = "", val role: String = "", val photo: String = "")
/** A small poster card: "More like this" and a person's filmography. [available] is Seerr's status (5 = available). */
@Serializable
data class MediaCard(
    val type: String = "movie", val id: Long = 0, val title: String = "", val year: String = "", val poster: String = "",
    val rating: Double = 0.0, val available: Int = 0, val inLib: Boolean = false, val role: String = "", val crew: Boolean = false,
)
/** One actor or film maker (/api/person), with everything they were in, newest first. */
@Serializable
data class PersonInfo(
    val id: Long = 0, val name: String = "", val photo: String = "", val bio: String = "", val born: String = "", val died: String = "",
    val place: String = "", val known: String = "", val seerr: String = "", val credits: List<MediaCard> = emptyList(),
    /** The titles they are best known for, as "movie:123" / "tv:456", best first. */
    val knownFor: List<String> = emptyList(),
    /** Whether you follow them (their new films and shows are told about), and ask for them by itself. */
    val follow: PersonFollow = PersonFollow(),
)
@Serializable data class TitleSeason(val n: Int = 0, val episodes: Int = 0, val name: String = "", val date: String = "")
@Serializable data class LibLink(val sid: String = "", val id: Long = 0, val kind: String = "movie")
@Serializable data class ReqState(val status: String = "", val stage: String = "")

// ---------- What someone uses (/api/usage) ----------
@Serializable
data class Usage(
    val id: String = "", val name: String = "", val requests: ReqCounts = ReqCounts(), val reqLimit: ReqLimit? = null,
    val space: Space? = null, val limitGb: Int = 0, val watch: List<WatchTime>? = null, val devices: Int = 0,
    val stream: StreamUse? = null,
)

/** Streaming from Plex and Jellyfin this calendar month. [limitGb] 0 means no limit; [custom] false means the default applies. */
@Serializable
data class StreamUse(
    val month: String = "", val bytes: Long = 0, val all: Long = 0, val wan: Long = 0, val limitGb: Double = 0.0, val custom: Boolean = false,
    val defaultGb: Double = 100.0, val wanOnly: Boolean = false, val resets: Long = 0, val history: List<MonthUse> = emptyList(),
)
@Serializable data class MonthUse(val month: String = "", val bytes: Long = 0)

/** Everyone's streaming this month (/api/streaming), for admins. */
@Serializable
data class StreamAll(
    val month: String = "", val months: List<String> = emptyList(), val defaultGb: Double = 100.0, val wanOnly: Boolean = false,
    val resets: Long = 0, val users: List<StreamRow> = emptyList(),
)
@Serializable data class StreamRow(val id: String = "", val name: String = "", val profile: Boolean = false, val bytes: Long = 0, val all: Long = 0, val wan: Long = 0, val limitGb: Double = 0.0)
@Serializable data class ReqCounts(val total: Int = 0, val month: Int = 0, val approved: Int = 0, val pending: Int = 0, val declined: Int = 0)
@Serializable data class ReqLimit(val n: Int = 0, val days: Int = 7)
@Serializable data class Space(val bytes: Long = 0, val items: List<SpaceItem> = emptyList())
@Serializable data class SpaceItem(val title: String = "", val year: String = "", val mediaType: String = "movie", val mediaId: Long = 0, val poster: String = "", val size: Long = 0)
@Serializable data class WatchTime(val days: Int = 0, val plays: Int = 0, val seconds: Long = 0)

// ---------- Signed-in devices (/api/sessions) ----------
@Serializable
data class Device(val id: String = "", val user: String = "", val device: String = "", val ip: String = "", val at: Long = 0, val seen: Long = 0, val current: Boolean = false)

// ---------- RSS (qBittorrent) ----------
@Serializable data class RssFeed(val path: String = "", val name: String = "", val url: String = "", val unread: Int = 0, val total: Int = 0, val error: Boolean = false)
@Serializable data class RssArticle(val id: String = "", val title: String = "", val date: String = "", val feed: String = "", val read: Boolean = false)
/** One article's description: pieces of text (h, p, li) and pictures (img), made safe by the server. */
@Serializable data class RssBlock(val t: String = "p", val v: String = "")
@Serializable data class RssBody(val blocks: List<RssBlock> = emptyList(), val page: String = "", val author: String = "")
@Serializable data class RssAboutBox(val about: RssAbout? = null)
@Serializable data class RssAbout(val title: String = "", val year: Int = 0, val overview: String = "", val poster: String = "")

// ---------- Download categories and tags (/api/qb/{sid}/meta) ----------
@Serializable data class QbMeta(val free: Long = 0, val categories: List<QbCategory> = emptyList(), val tags: List<String> = emptyList())
@Serializable data class QbCategory(val name: String = "", val path: String = "")
/** Where a title is in the library (/api/inlib), or empty when it is not. */
/** The recycle bin (admins): what was deleted lately, how long it is kept. */
@Serializable data class BinItem(val id: String = "", val kind: String = "", val name: String = "", val by: String = "", val app: String = "", val at: Long = 0, val size: Long = 0, val until: Long = 0, val files: Int = 0, val where: String = "")
/** Upgrades (admins): what is below the quality its profile wants. */
@Serializable data class UpgItem(val id: Long = 0, val title: String = "", val sub: String = "", val quality: String = "", val size: Long = 0, val wants: String = "", val parent: Long = 0)
@Serializable data class UpgApp(val sid: String = "", val name: String = "", val type: String = "", val total: Int = 0, val items: List<UpgItem> = emptyList(), val error: String = "")
@Serializable data class UpgList(val apps: List<UpgApp> = emptyList())
/** Lists you follow. */
@Serializable data class FollowRecent(val title: String = "", val at: Long = 0, val status: String = "")
@Serializable data class Follow(val id: String = "", val url: String = "", val kind: String = "", val name: String = "", val perWeek: Int = 5, val off: Boolean = false, val mine: Boolean = true,
    val who: String = "", val count: Int = 0, val last: Long = 0, val error: String = "", val week: Int = 0, val recent: List<FollowRecent> = emptyList())
@Serializable data class FollowList(val follows: List<Follow> = emptyList())
@Serializable data class FollowMade(val id: String = "", val name: String = "", val count: Int = 0, val error: String = "")
/** Offline sync: the next episodes of a show this person has not watched. */
@Serializable data class OfflineEp(val key: String = "", val title: String = "", val sub: String = "")
@Serializable data class OfflineNext(val title: String = "", val items: List<OfflineEp> = emptyList())
/** Offline: the short-lived link a saved video is fetched with. */
/** A link for the app's player: the original file, or a smaller stream (HLS) starting [from] seconds in; [duration] in seconds (0 when not known). */
@Serializable data class PlayLink(val url: String = "", val hls: Boolean = false, val duration: Long = 0, val from: Long = 0, val markers: List<Marker> = emptyList(),
    val tracks: PlayTracks = PlayTracks(), val resume: Long = 0)
/** The sound tracks and subtitles a video has (a smaller stream carries the one picked; "Off" has id -1). */
@Serializable data class PlayTracks(val audio: List<PlayTrack> = emptyList(), val subs: List<PlayTrack> = emptyList())
@Serializable data class PlayTrack(val id: Long = 0, val label: String = "", val lang: String = "", val on: Boolean = false)
/** Where the intro ("intro") or the end credits ("credits") are, in seconds into the title. */
@Serializable data class Marker(val type: String = "", val start: Double = 0.0, val end: Double = 0.0)
@Serializable data class OfflineLink(val url: String = "", val name: String = "", val ext: String = "")
/** Watch together. */
@Serializable data class PartyHit(val key: String = "", val kind: String = "movie", val title: String = "", val sub: String = "", val thumb: String = "")
@Serializable data class PartyFound(val items: List<PartyHit> = emptyList())
@Serializable data class PartyPerson(val id: String = "", val name: String = "")
@Serializable data class PartyPeople(val people: List<PartyPerson> = emptyList())
@Serializable data class PartyItem(val id: String = "", val title: String = "", val sub: String = "", val at: Long = 0, val host: String = "", val mine: Boolean = false)
@Serializable data class PartyList(val parties: List<PartyItem> = emptyList())
@Serializable data class PartyMade(val id: String = "")
@Serializable data class PartyMember(val id: String = "", val name: String = "", val host: Boolean = false, val watching: Boolean = false, val state: String = "", val offset: Long = 0, val player: String = "", val behind: Int? = null)
@Serializable data class PartyView(val id: String = "", val sid: String = "", val app: String = "", val appName: String = "", val managed: Boolean = false, val url: String = "", val machine: String = "", val server: String = "",
    val key: String = "", val title: String = "", val sub: String = "", val kind: String = "", val at: Long = 0, val hostName: String = "", val people: List<PartyMember> = emptyList())
/** Which title page a shared IMDb link is. */
@Serializable data class Resolved(val type: String = "movie", val id: Long = 0)
@Serializable data class BinList(val days: Int = 7, val items: List<BinItem> = emptyList(), val total: Long = 0)
@Serializable data class InLib(val sid: String = "", val id: Long = 0, val kind: String = "")
/** qBittorrent's own limits, in KB/s (0 = none); "alt" are used while alternative speeds are on. */
@Serializable data class QbPrefs(val dl: Int = 0, val up: Int = 0, val altDl: Int = 0, val altUp: Int = 0)
/** A category's limit (KB/s, for all its torrents together), optionally only between from and to ("HH:MM") and on some days (0 = Sunday). */
@Serializable data class CatLimit(val dl: Int = 0, val up: Int = 0, val from: String = "", val to: String = "", val days: List<Int> = emptyList())
@Serializable data class CatLimits(val limits: Map<String, CatLimit> = emptyMap(), val now: Map<String, Boolean> = emptyMap())

/** The newest release on GitHub (/api/updates), and whether the server itself is behind (told to admins only). */
@Serializable
data class Updates(val server: String = "", val latest: String = "", val url: String = "", val apk: String = "", val published: String = "", val notes: String = "", val serverUpdate: Boolean = false)

object Versions {
    private fun parts(v: String) = v.removePrefix("v").split('.', '-').take(3).map { it.toIntOrNull() ?: 0 } .let { it + List(3 - it.size) { 0 } }
    /** True when [a] is a later version than [b] ("0.3.10" is later than "0.3.9"; "0.0.41-dev" counts as 0.0.41). */
    fun newer(a: String, b: String): Boolean {
        if (a.isBlank()) return false
        val x = parts(a); val y = parts(b)
        for (i in 0..2) if (x[i] != y[i]) return x[i] > y[i]
        return false
    }
}

// ---------- Notifications (/api/notifications) ----------
@Serializable data class Feed(val last: Long = 0, val read: Long = 0, val items: List<FeedItem> = emptyList(), val quiet: Boolean = false)
/** Quiet hours (by the server's clock). */
@Serializable data class Quiet(val on: Boolean = false, val from: String = "23:00", val to: String = "08:00")
@Serializable data class QuietSaved(val quiet: Quiet = Quiet(), val now: Boolean = false)
@Serializable data class FeedItem(val id: Long = 0, val at: Long = 0, val kind: String = "", val title: String = "", val body: String = "", val link: String = "", val ref: String = "")

// ---------- Trackers: searching them, and their websites (/api/sites, /api/trackers) ----------
@Serializable data class SiteInfo(val id: String = "", val name: String = "", val url: String = "", val vpn: Boolean = true, val category: String = "", val signedIn: Boolean = false)
@Serializable data class TrackerHit(val id: String = "", val title: String = "", val size: Long = 0, val seeders: Int = 0, val leechers: Int = 0, val indexer: String = "", val date: String = "", val info: String = "",
    /** Ratio keeper: good, ok or avoid for that tracker's ratio, and why; free: freeleech. */
    val ratio: RatioVerdict? = null, val free: Boolean = false)
@Serializable data class RatioVerdict(val verdict: String = "ok", val why: List<String> = emptyList())
/** Ratio keeper: each tracker's standing. */
@Serializable data class RatioTracker(val site: String = "", val name: String = "", val ratio: Double? = null, val min: Double = 1.0, val buffer: Long = 0, val up: Long = 0, val down: Long = 0,
    val status: String = "good", val advice: String = "", val baseUp: Long = 0, val baseDown: Long = 0, val baseAt: Long = 0)
@Serializable data class RatioKeeper(val on: Boolean = false, val prowlarr: Boolean = true, val keep: Boolean = true, val prowlarrHere: Boolean = false, val trackers: List<RatioTracker> = emptyList())
@Serializable data class OpenReply(val url: String = "", val direct: Boolean = false, val site: String = "")

/** One release an indexer has for a movie or episode (interactive search). */
@Serializable data class Release(
    val guid: String = "", val indexerId: Int = 0, val title: String = "", val size: Long = 0, val seeders: Int = 0, val leechers: Int = 0,
    val indexer: String = "", val quality: String = "", val age: Int = 0, val rejected: Boolean = false, val why: String = "",
    val langs: List<String> = emptyList(), val link: String = "", val protocol: String = "", val group: String = "",
    val pref: Int = 0, val prefLang: String = "",
)

/** The answer to downloading several RSS articles at once: how many were added, and the titles that had no link. */
@Serializable data class RssBatch(val added: Int = 0, val failed: List<String> = emptyList())

// ---------- What's new (/api/changelog) ----------
@Serializable
data class Changelog(val current: String = "", val versions: List<ChangeVersion> = emptyList())
@Serializable
data class ChangeVersion(val version: String = "", val date: String = "", val items: List<String> = emptyList(), val current: Boolean = false, val next: Boolean = false)

// ---------- FAQ (/api/faq, from docs/FAQ.md) ----------
@Serializable data class Faq(val sections: List<FaqSection> = emptyList())
@Serializable data class FaqSection(val id: String = "", val title: String = "", val items: List<FaqItem> = emptyList())
@Serializable data class FaqItem(val q: String = "", val blocks: List<FaqBlock> = emptyList())
/** A paragraph (t = "p", text) or a list (t = "ul" or "ol", items). */
@Serializable data class FaqBlock(val t: String = "p", val text: String = "", val items: List<FaqLi> = emptyList())
@Serializable data class FaqLi(val text: String = "", val sub: List<String> = emptyList())

// ---------- Choices when asking for something (/api/request/options) ----------
@Serializable data class ReqOptions(val choose: Boolean = false, val kind: String = "", val servers: List<ReqServer> = emptyList())
@Serializable data class ReqServer(
    val id: Int = 0, val name: String = "", val isDefault: Boolean = false, val profiles: List<ReqProfile> = emptyList(), val folders: List<ReqFolder> = emptyList(),
    val profileId: Int = 0, val folder: String = "", val minAvail: String = "released",
)
@Serializable data class ReqProfile(val id: Int = 0, val name: String = "")
@Serializable data class ReqFolder(val path: String = "", val free: Long = 0)
