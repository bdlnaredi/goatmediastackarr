<p align="center"><img src="docs/logo/logo.svg" alt="GoatMediaStackarr logo" width="150"></p>

<h1 align="center">GoatMediaStackarr</h1>

<p align="center"><b>Your whole media server in one container.</b><br>
Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and File Browser, already set up and talking to each other,<br>
plus Plex, Tautulli, FlareSolverr, Byparr, ruTorrent, Deluge, Transmission, NZBGet, Emby, Audiobookshelf, Kometa, Wizarr, Unpackerr, cross-seed and autobrr when you switch them on,<br>
behind one web page, one Android app and one login, with a VPN and kill switch for the download apps.</p>

<p align="center">
<a href="https://github.com/bdlnaredi/goatmediastackarr/releases/latest"><img src="https://img.shields.io/github/v/release/bdlnaredi/goatmediastackarr?label=release&color=f5b62a" alt="Latest release"></a>
<a href="https://github.com/bdlnaredi/goatmediastackarr/actions/workflows/ci.yml"><img src="https://github.com/bdlnaredi/goatmediastackarr/actions/workflows/ci.yml/badge.svg" alt="Checks"></a>
<img src="https://img.shields.io/badge/runs%20on-Intel%2FAMD%20%C2%B7%20ARM-3ecf8e" alt="Runs on Intel/AMD and ARM">
<img src="https://img.shields.io/badge/apps-Web%20%C2%B7%20Android%20%C2%B7%20Android%20TV-8b7cf6" alt="Web, Android and Android TV">
</p>

<p align="center"><img src="docs/screenshots/style-cinema.png" alt="The dashboard in the Cinema style" width="920"></p>

<p align="center">
<a href="#install-on-unraid">Install</a> ·
<a href="#a-tour">Tour</a> ·
<a href="#for-the-people-who-use-it">Your people</a> ·
<a href="#on-your-phone-and-tv">Phone &amp; TV</a> ·
<a href="#the-vpn">VPN</a> ·
<a href="#switch-apps-on-and-off">Apps on/off</a> ·
<a href="docs/FAQ.md">FAQ</a> ·
<a href="https://github.com/bdlnaredi/goatmediastackarr/wiki">Wiki</a> ·
<a href="#troubleshooting">Troubleshooting</a>
</p>

---

## Why this exists

Running a media server usually means a dozen containers, a dozen web pages, a dozen passwords, and an evening of copying API keys from one app into another. Then a VPN container that the download apps have to be routed through. Then a request app for the family. Then another app for your phone. Then one day an update breaks a connection, and you go looking through twelve logs.

**GoatMediaStackarr is all of that in one container.** On its first start it gives every app its own keys and passwords, connects every app to the ones it needs, and opens one web page where you sign in once. From there you watch what's new, ask for shows and movies, follow downloads and look after the server. The same things are in a native Android app.

### Every app in the box

Each one has its own **App:** switch in the Unraid template (Yes/No); see [Switch apps on and off](#switch-apps-on-and-off).

| App | What it does | |
|---|---|---|
| **Sonarr** | Finds and downloads TV shows, keeps series up to date | on |
| **Radarr** | Finds and downloads movies | on |
| **Lidarr** | Finds and downloads music | on |
| **Prowlarr** | Your indexer sites in one place, given to Sonarr, Radarr and Lidarr | on |
| **Bazarr** | Subtitles for your shows and movies | on |
| **qBittorrent** | The main torrent app (through the VPN when it is on) | on |
| **SABnzbd** | Usenet downloads (through the VPN when it is on) | on |
| **Jellyfin** | Plays your library on TVs, phones and the web | on |
| **Seerr** | Family and friends ask for shows and movies | on |
| **File Browser** | Your media and downloads folders in the browser | on |
| **Plex** | A built-in Plex server (downloaded from plex.tv on first start) | off |
| **Tautulli** | Plex statistics, Stats and Year in review | off |
| **FlareSolverr** | Gets past Cloudflare checks on indexer sites (x86 only) | off |
| **ruTorrent** | Another torrent app (rTorrent), with its own page | off |
| **Deluge** | Another torrent app, with its own page | off |
| **Unpackerr** | Unpacks `.rar`, `.zip` and `.7z` downloads so they can be imported | off |
| **cross-seed** | Seeds the torrents you have on your other trackers too, with no extra download | off |
| **autobrr** | Grabs releases from your trackers' IRC announce channels as they appear | off |
| **Transmission** | Another torrent app, its page through the Stack page | off |
| **NZBGet** | Another Usenet app next to SABnzbd | off |
| **Emby** | A media server like Jellyfin, on port 8097 (downloaded on first start) | off |
| **Audiobookshelf** | Audiobooks and podcasts, with its own phone app, on port 13378 | off |
| **Kometa** | Plex collections (trending, Oscar winners…) and poster badges (4K, HDR), every night | off |
| **Byparr** | Gets past Cloudflare checks like FlareSolverr, with a Firefox-based browser | off |
| **Wizarr** | Invite links that make someone an account on Plex, Jellyfin or Emby, on port 5690 | off |

**Bring your own:** any of these that you already run elsewhere, plus Readarr, Jackett, Unraid itself and an existing Plex, under Settings → Apps.

- **Already connected.** Library folders and download clients in Sonarr, Radarr and Lidarr. Prowlarr sends its indexers to all three. Bazarr works with Sonarr and Radarr. Jellyfin gets Movies, TV Shows and Music libraries. Seerr signs in through Jellyfin or Plex and sends requests to Sonarr and Radarr.
- **Kept connected.** Every start checks the connections again, so a restored backup with an old API key just works.
- **Private by default.** The apps listen only inside the container. You reach them through GoatMediaStackarr, signed in.
- **Intel/AMD and ARM.** One image name for both, rebuilt every week with the newest release of every app, and published only when every check passes.

> **Version 1.0.** Everything here is tested on every change, inside the real image on both kinds of processor. The web page grew out of [MediaHub](https://github.com/bdlnaredi/mediahub). Try it before you trust it with a library you can't replace, and keep backups (it can make them for you).

---

## Try it first (demo)

Look around before installing anything: demo mode starts only GoatMediaStackarr's web page, filled with made-up shows, movies, downloads and people. No apps run, nothing is downloaded and nothing touches your files. On any computer with Docker (Docker Desktop on Windows or Mac, or an Unraid terminal):

```bash
docker run --rm -p 2806:2806 -e DEMO=true ghcr.io/bdlnaredi/goatmediastackarr:latest
```

Then open http://localhost:2806 (on Unraid: `http://<server-ip>:2806`) and sign in as **demo**, password **demo-mediahub**. Press Ctrl+C to stop it; everything is gone when it stops. (Already using port 2806? Use `-p 2900:2806` and open port 2900 instead.)

## Install on Unraid

Five steps, about ten minutes, most of it waiting.

1. **Add the container.** Use the template in [`unraid/goatmediastackarr.xml`](unraid/goatmediastackarr.xml) (the [MediaHub](https://github.com/bdlnaredi/mediahub) repository carries the same one), or add a container by hand:

   | Setting | Value |
   |---|---|
   | Repository | `ghcr.io/bdlnaredi/goatmediastackarr:latest` |
   | `/config` | `/mnt/user/appdata/goatmediastackarr` (every app's settings: back this up) |
   | `/media` | `/mnt/user/media` (your library) |
   | `/downloads` | `/mnt/user/downloads` (torrents and usenet) |
   | Ports | `2806` GoatMediaStackarr · `8096` Jellyfin · `5055` Seerr · and only if turned on: `32400` Plex, `8090` ruTorrent, `8112` Deluge |
   | Extra parameters | `--cap-add=NET_ADMIN --device=/dev/net/tun --sysctl net.ipv4.conf.all.src_valid_mark=1 --sysctl net.ipv4.conf.all.rp_filter=2` |

   Not on Unraid? Use [`docker-compose.yml`](docker-compose.yml).
2. **Start it** and give it a few minutes: the first start sets up and connects every app.
3. **Open `http://YOUR-SERVER:2806`** and make your admin account. You land on the **Stack** page and its setup checklist.
4. **Add indexers** (the Indexers page, or Prowlarr's own page), and your news server under **Usenet** if you use usenet.
5. **Turn on the VPN** if you want one (see [The VPN](#the-vpn)).

<p align="center"><img src="docs/screenshots/stack-setup.png" alt="First start: the setup checklist" width="760"></p>

Keep App data on a cache drive or SSD with room to grow. The image is about 2.5 GB; Jellyfin won't start with less than 2 GB free in App data, and FlareSolverr needs about 1.5 GB when it is turned on.

---

## Switch apps on and off

Every app has its own **App:** switch in the Unraid template: set it to **true** to run the app, **false** to leave it out, then **Apply**. The first ten are on and the rest off unless you change them. Not on Unraid? Set `GOAT_APP_<NAME>=true` or `false` (`GOAT_APP_SONARR`, `GOAT_APP_CROSS_SEED`, …) in [`docker-compose.yml`](docker-compose.yml).

> **Already had a list in *Apps to run*?** It keeps deciding, so an updated template can't turn your apps on or off by itself. Set the switches to match, then empty *Apps to run (list)* (advanced view) to use them. The log says which one is in charge at every start.

What the ones that start off need:

- **Plex**: for a built-in Plex server: map port 32400, put a claim code from [plex.tv/claim](https://plex.tv/claim) in `PLEX_CLAIM` and start within 4 minutes. Its libraries are made for you. Plex isn't shipped in the image (it isn't open source); it is downloaded from plex.tv on first start, like the official container. `PLEX_UPDATE=false` keeps the installed version. Already have a Plex server? Add it under Settings → Apps instead; both work alongside Jellyfin.
- **Tautulli**: for Plex statistics, Stats and Year in review (needs Plex).
- **FlareSolverr**: for when indexer sites show Cloudflare's "checking your browser" page. It is downloaded on first start with its own browser, added to Prowlarr as a proxy with the tag `flaresolverr` (tag the sites that need it), and follows Prowlarr onto the VPN. x86 only.
- **ruTorrent** and **Deluge**: for more torrent apps next to qBittorrent ([below](#rutorrent-and-deluge)).
- **cross-seed** finds the torrents you already have on your *other* trackers and seeds them there too, with no extra download (hard links in `downloads/cross-seed`, so no extra space either). It is set up from the stack: every torrent tracker in Prowlarr, qBittorrent, Sonarr and Radarr. Each torrent that finishes in qBittorrent is searched right away, single episodes included; **Find on other trackers** on a torrent in Downloads searches it on demand; and it also checks the trackers' new releases every 30 minutes and your recent torrents once a day (`CROSSSEED_RSS_CADENCE`, `CROSSSEED_SEARCH_CADENCE`, `CROSSSEED_EXCLUDE_OLDER`). After adding a tracker to Prowlarr, restart cross-seed on the Stack page. If a tracker had an error or said "too many requests", cross-seed pauses it for a while (Logs → cross-seed: *Failed to reach* or *rate limit*); restarting cross-seed starts every tracker afresh.
- **autobrr** grabs new releases from your private trackers' IRC announce channels the moment they appear, which is the fastest way to build ratio. Open it from the Stack page (it is at `/engines/autobrr`, admins only), make its account, add your trackers' IRC details and filters, and add qBittorrent as the download client (`127.0.0.1:8080` with the qBittorrent login from the Stack page).
- **Transmission** and **NZBGet**: another torrent app and another Usenet app. Sonarr, Radarr and Lidarr get them as download clients, and the Downloads and Usenet pages show them like qBittorrent and SABnzbd. Add your news server in NZBGet's own page (Stack page).
- **Emby**: a media server like Jellyfin, on port 8097. It is downloaded from Emby's releases on first start, set up with Movies, TV Shows and Music libraries and an admin account (its login is on the Stack page), and shows on Home like Jellyfin (Continue watching, Recently added, the app's title pages).
- **Audiobookshelf**: audiobooks and podcasts, with its own phone app, on port 13378. Put audiobooks in `media/audiobooks` (one folder per book); Audiobooks and Podcasts libraries and an admin login are made for you, and Home shows Continue listening and Recently added.
- **Kometa**: makes Plex collections (new releases, trending, IMDb top, by streaming service, Oscar winners…) and small badges on posters (4K, HDR, audio, ratings), once a night. Pick them on the Stack page; it needs Plex and a TMDB API key (Settings, Lists).
- **Byparr**: like FlareSolverr (same kind of proxy in Prowlarr) with a Firefox-based browser that gets through on sites FlareSolverr fails on. Downloaded on first start (about 1.5 GB). Alone it uses the `flaresolverr` tag; next to FlareSolverr it gets a `byparr` tag of its own.
- **Wizarr**: invite links that make someone an account on your Plex, Jellyfin or Emby and walk them through the apps, on port 5690. Make its admin account on the first visit, create an API key there, and add it under Settings, Apps: the Users page then has a **Wizarr invite link** button.
- **Unpackerr**: for downloads that arrive as `.rar` (or `.zip`, `.7z`) archives, which Sonarr, Radarr and Lidarr can't import on their own. It unpacks them in the downloads folder, waits for the import, then removes the unpacked copy (the archive keeps seeding). It is connected to Sonarr, Radarr and Lidarr for you and has no page of its own; it shows on the Stack page. `UNPACKERR_PROTOCOLS=torrent,usenet` also handles usenet (SABnzbd unpacks its own by default).

Seerr works with one media server: Jellyfin when it runs, otherwise Plex. `SEERR_MEDIA_SERVER=plex` picks Plex while both run (decided on Seerr's first setup).

### ruTorrent and Deluge

**Built in.** Switch on *App: ruTorrent* and/or *App: Deluge* and map their ports.

| | ruTorrent | Deluge |
|---|---|---|
| Its page | `http://<server>:8090` | `http://<server>:8112` |
| Sign-in | user `goat` and a password made for you | a password made for you |
| Torrent port | 50414 | 50415 |
| Settings | `appdata/goatmediastackarr/rutorrent` (your own rTorrent settings go in `rtorrent.local.rc`) | `appdata/goatmediastackarr/deluge` |

The logins are on the Stack page (*Logins made for you*), where you can change them. Sonarr, Radarr, Lidarr and Prowlarr get both as download clients after qBittorrent (used only when qBittorrent isn't available; change the priorities in their Download Clients settings to make one the main one). Finished files go to `downloads/torrents/complete`.

**Ones you already run** (in another container or on a seedbox): add them under Settings → Apps. They appear in Downloads like the built-in ones, and **Use in Sonarr/Radarr** adds them to Sonarr, Radarr and Lidarr as a download client.

---

## A tour

### Pick a look

Four complete designs, not four colour schemes: shapes, spacing, surfaces, how much artwork shows and, on a computer, even where the menu sits. Each works in light and dark with every accent colour. **Appearance → Style** on the web page, **Settings → Style** in the app.

| | |
|---|---|
| ![Cinema](docs/screenshots/style-cinema.png) | ![Dashboard](docs/screenshots/style-dash.png) |
| **Cinema** (the default): dark and poster-first like a streaming app, with the menu as a bar across the top | **Dashboard**: clean cards and clear lists, information first |
| ![Glass](docs/screenshots/style-glass.png) | ![Compact](docs/screenshots/style-compact.png) |
| **Glass**: frosted panels floating over your artwork | **Compact**: flat and tight, more on every screen, light on older devices |

<p align="center">
<img src="docs/screenshots/phone-cinema.png" width="23%" alt="Cinema on a phone">
<img src="docs/screenshots/phone-dash.png" width="23%" alt="Dashboard on a phone">
<img src="docs/screenshots/phone-glass.png" width="23%" alt="Glass on a phone">
<img src="docs/screenshots/phone-compact.png" width="23%" alt="Compact on a phone">
</p>

It works on a phone as well as a computer. Every page has its own address (`/downloads`, `/library`, `/settings/alerts`…), so bookmarks, links and the Back button work, and a pop-up counts as a step back. **Ctrl K** (or `/`) opens quick search for pages, downloads, requests and the library. The menu has four groups: drop-downs across the top in Cinema, a side menu in the others, and on a phone a bottom bar with **More** for the rest.

<p align="center"><img src="docs/screenshots/menu-cinema.png" alt="The menu in the Cinema style" width="760"></p>

### Find something to watch

The dashboard is the front door: what's playing and who is watching (and, for admins, why a stream is being converted, with *End stream* and a message to Jellyfin viewers), download and upload speed, the server's health and what needs you. Below that, a drifting poster wall of your library, featured titles, *Continue watching* from Plex or Jellyfin, *Recently added to Plex* (ready now), *Recently added to Radarr and Sonarr* (maybe still downloading), top rated and coming up. **Customize** chooses what it shows and in which order.

| | |
|---|---|
| ![Discover](docs/screenshots/discover.png) | ![Library](docs/screenshots/library.png) |
| ![A title's page with its cast and More like this](docs/screenshots/title.png) | ![An actor's filmography](docs/screenshots/person.png) |

- **Discover** and **Search**: what's trending, popular and coming on TMDB, Trakt and TheTVDB, and a search across Sonarr and Radarr.
- **Library**: your shows and movies, as posters or a list, with filters. A show's page has its seasons and episodes (each with its story), monitoring, search and **Choose a release** (pick a release yourself from what your indexers have).
- **Every title has its own page**: story, cast, seasons, trailer and **More like this**. One already in your library (added, or a request that was approved) opens its full library page instead, from anywhere: Discover, Search, Requests, Home or the watchlist. Tap an actor for everything they were in, filterable to movies, shows or what you already have.
- **Watchlist**: everyone keeps their own list from any title's page. It shows which are here, on their way or not asked for yet, and each person hears when theirs lands. Admins can have watchlist titles asked for automatically.
- **Collections** and **Because you watched**: a movie's page names its collection, the collection's page lists every film with *Request the missing ones*, Radarr's collections are under Library, and the dashboard suggests titles from what each person actually watched.
- **Missing episodes**: a show's page lists the episodes that aren't here, and each can be asked for on its own.
- **Upcoming**: the next two weeks, or a month calendar. Anything already downloaded in the quality it should be is left out; one still waiting for a better copy stays.
- **Trakt and Letterboxd** (Settings → Account): connect your own Trakt and your watchlist stays the same in both places, and what you finish in Plex goes to your Trakt history. A public Letterboxd watchlist can be brought in too.
- **Music & books**: Lidarr's artists and Readarr's authors.

<p align="center"><img src="docs/screenshots/library-item.png" alt="A show with its seasons" width="49%"> <img src="docs/screenshots/upcoming.png" alt="Upcoming" width="49%"></p>

### Ask for it, and follow it all the way

Anyone can ask for a show or movie. Admins approve or decline, or let a profile approve itself. A request doesn't just say "pending": it shows where it really is, from *Requested* and *Approved* through *Looking for a download*, *Downloading* (how far, how long), *Copying to the library* and *In the library* to *Available*.

<p align="center"><img src="docs/screenshots/request-talk.png" alt="A conversation on a request" width="760"></p>

- **Talk about it.** Each request has a conversation: the person who asked and the admins write back and forth ("can you get the 4K one?"), and each side is told.
- **Know before you ask.** A request shows about how big it will be and whether it needs an admin. **Request rules** (Settings → Limits) approve the ones that fit by themselves: by kind, rating, size and person. Request limits per person.
- **Report a problem** with any title in the library (won't play, wrong language, bad copy). The admins are told and can write back.
- **Subtitles**: on a title's page, the subtitles Bazarr has and the languages it wants, with **Find subtitles**.
- **Wanted**: what Sonarr and Radarr are still looking for, with **Choose a release** on each.

### Downloads, in one place

qBittorrent, ruTorrent, Deluge and SABnzbd in one list: pause, resume, remove, categories and tags, files, trackers, peers, speed limits and schedules, and adding links or `.torrent` files. Sort by speed, time left, progress, seeders, ratio, size or name.

- **Speed limits per category** (Downloads → **Categories and tags** → *Speed limit* on a category, or Speed limit settings): a download and upload limit for all of a category's torrents together, say 2 MB/s for `movies` so TV episodes still come in fast. It is shared among the category's torrents that are moving data and checked every minute; take it off and their own limits go too. A limit can be for **some hours and days only**, say 09:00–23:00 on weekdays, so movies come in at full speed at night.

| | |
|---|---|
| ![Downloads](docs/screenshots/downloads.png) | ![Requests](docs/screenshots/requests.png) |
| ![Usenet](docs/screenshots/usenet.png) | ![Indexers](docs/screenshots/indexers.png) |

- **Import finished downloads** (Settings → Download rules): a torrent Sonarr and Radarr didn't grab themselves (from Trackers, RSS or added by hand) is imported when it finishes and every file is a clear match. The rest wait on that page: **Import** to say what it is, or **Don't import** to take it off the list (or all of them at once). One you remove from Downloads leaves the list by itself.
- **Maintenance window** (Settings → Backup): a weekly or daily quiet time when the automatic backups, Plex's and Jellyfin's library scans, the duplicate scan and the season-pack search run together, never while someone is watching (then they wait).
- **Lists you follow** (Watchlist on the web, More in the app): paste an IMDb, Letterboxd or Trakt list or watchlist; what is added to it is requested for you, at most so many a week, with the same approval as your own requests.
- **Season packs** (Settings → Download rules, off until you turn it on): when a season has finished airing and 3 or more of its episodes are missing (you choose), Sonarr is asked to search the whole season, so it takes one season pack instead of each episode on its own. Each season is tried once a week, three times at most.
- **Replace cam copies** (Settings → Download rules, off until you turn it on): a movie you only have as a cam, telesync or telecine copy has that file deleted a day (or as many as you choose) before it comes out digitally or on Blu-ray, and Radarr searches for a proper copy, so the good one arrives on release day. Everyone who can watch is told in a few words why it is gone for now. The page lists every such copy and when it goes; movies without a release date are kept.

  <img src="docs/screenshots/cam-copies.png" alt="Replace cam copies" width="620">
- **Ratio and seeding**: per tracker, uploaded, downloaded and ratio, and every torrent that has not met its tracker's seeding rule yet. Removing one of those asks first, so there are no accidental hit and runs.
- **RSS**: qBittorrent's feeds and auto-download rules, and how often the feeds are checked.
- **Usenet**: SABnzbd's queue and history, and your provider's news servers (add, test, change, remove).
- **Trackers** (admins): search all your Prowlarr trackers at once (or one on its own) and send a result to qBittorrent; or browse a tracker's own website right inside GoatMediaStackarr's page, through the VPN or not, signed in once, with every download or magnet button going straight to qBittorrent.
- **Indexers**: search, test and remove the sites in Prowlarr and Jackett. **Subtitles**: what Bazarr is still missing.

### When something breaks

Something always breaks eventually: a tracker goes down, an import fails, a disk fills up. GoatMediaStackarr is built to tell you first, show you why, and fix what it can by itself.

<p align="center"><img src="docs/screenshots/logs.png" alt="Logs: every app's lines together" width="920"></p>

- **Logs** (admins): what every app is writing, one at a time or **all together in time order**, newest at the bottom. Show only problems or errors, find a word, follow new lines as they come, copy or save them. The apps of the stack (and the VPN and GoatMediaStackarr itself) each keep their own log in `/config/logs/<app>/`, about 3 MB each; apps you added are read through their own API (Sonarr, Radarr, Lidarr, Readarr, Prowlarr, qBittorrent, SABnzbd, Bazarr, Tautulli, Seerr). Each app on the Stack page has a *Logs* button too.
- **Alerts from the logs**: admins are told when an app **keeps writing errors** (5 in 15 minutes unless changed under Alerts).
- **Health**: problems the apps report, stuck downloads, and disk space per folder, with a **forecast** of when each disk fills up at the rate of the last two weeks (and a small chart). **Fix problems by itself** (on by default) removes, blocks and searches again for downloads that failed or haven't moved for a day, and restarts a built-in app that stops answering. Every fix is listed there. *Needs attention* also names any tracker **cross-seed has paused** (after an error or "too many requests"), why and until when, with a button to restart it.
- **Duplicate copies**: an old copy left in a movie's folder after an upgrade, an episode twice, or a movie in two Radarrs, with the space it frees. Copies Sonarr and Radarr use are never touched.
- **Recycle bin** (Health): a torrent deleted with its files, a file deleted from a title, a title removed with its files and a duplicate copy wait here for 7 days (or 1–30, or off) before they are really gone. **Put back** returns the files and adds the torrent to qBittorrent again (same folder and category) or the title to Radarr or Sonarr (same folder, no new search). The files are moved, not copied: each disk keeps its own hidden `.goat-recycle` folder at its top, so even a large film goes in and out at once. They still take their space until they go.
- **Upgrades** (Health, and More → Upgrades in the app): every movie and episode whose copy is below the quality its profile wants, with a **Search** for one or **Search all**. Once a week admins are told how many there are.
- **Alerts** to email, ntfy, Discord, Telegram, Pushover, Gotify or any webhook, each with its own list of what it hears about: a disk filling up within two weeks, an app down, a newer app version out, a VPN that dropped, a parity check that ended.

<p align="center"><img src="docs/screenshots/health.png" alt="Health" width="760"></p>

### Run the server

- **Stack** (admins): everything about the container. The VPN (on or off, PIA with a region list or your provider's file, which apps use it, port forwarding, a leak test). Every app's health and version with **Restart**, **Stop**, **Start** and its own page. What changed after an update, and **App updates**: which apps have a newer release out, with what it changed, checked twice a day. **Logins made for you** (Jellyfin, qBittorrent, ruTorrent, Deluge) with **Change** to set your own password, which Sonarr, Radarr, Lidarr and Prowlarr are given too. The outside addresses for the Open buttons, linking Plex, and the connections, with a button to run them again.
- **File Browser** (admins): the media and downloads folders in the browser, opened from the Stack page: upload, download, rename, move and delete files. **Share** a file or folder to get a link anyone can open without signing in (with an expiry and a password if you like); the share page also has its direct download link. **Shared links** on the Stack page lists every link with its end date and how often it was downloaded, to copy or remove.
- **Unraid**: the array, disks and containers, if you add your Unraid server. A running container with a web page (its WebUI in Unraid) has an **Open** button.
- **Backups of the whole stack** (Settings → Backup): every app's settings and databases in one file, daily or weekly, and a guided *Put back* that restores only the apps you pick (with a copy of how they were just before). A copy of every backup can go to **Google Drive, OneDrive or iCloud Drive**: connect one under Settings → Backup (Google and Microsoft through their sign-in page and the address it sends you to, or Google in one tap with your own Google app set as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; iCloud with your Apple ID and the code Apple shows), and the newest few are kept there.
- **Settings**: *Account* (password, a **PIN** asked for whenever the page or app is opened, two-step sign-in, passkeys, Sign in with Plex, devices, notifications on this device), *Appearance*, *Apps*, *Discover lists*, *Users*, *Limits*, *Status page*, *Alerts*, *Download rules*, *Backup* and *Activity*.

| | |
|---|---|
| ![Stack](docs/screenshots/stack.png) | ![Settings](docs/screenshots/settings-apps.png) |

---

## For the people who use it

A media server is usually for more than one person. GoatMediaStackarr treats them as people, not as an afterthought.

- **Invite links** (Settings → Users): a link or QR code that lets people make their own profile (or, with *Plex accounts only*, join with their Plex account, no password), with the apps and rights you choose, for a day, a week, a month or until you remove it. An invite can also share your Plex libraries with their Plex account, make them a Jellyfin account, and greet them with a welcome note and a short how-to the first time they sign in.
- **Plex only**: with Sign in with Plex on, you can make everyone but admins sign in with their Plex account; names and passwords are then for admins only.
- **Profiles that fit**: choose what each person can see and do. **Kids profiles** get a simpler look with only what's in the library and rated for their age, and no searching or requesting.
- **Limits**: everyone may stream 100 GB a month from Plex and Jellyfin by default (admins are never limited). At 80% they get a message, and at the limit their streams stop until the 1st. Change the default, count only streams from outside the home, or give someone their own limit under Settings → Limits. Admins can also cap the disk space a person's requests take.
- **Their own stats**: **Stats** shows what gets watched, from Tautulli. Admins see everyone; anyone else sees their own viewing, plus the server's most watched titles and most active viewers counted only in the libraries they can open, never with a title hidden from them (hidden labels, tags, genres or ratings, Plex's own limits, kids profiles).
- **Year in review**: each person's year in Plex (hours, top shows and movies, busiest day), from Tautulli, on the dashboard from November to January, and as an email if you want. Only admins can look at anyone else's year or the whole server's, and titles hidden from someone are left out of theirs.

  <img src="docs/screenshots/year-in-review.png" alt="Year in review" width="760">
- **Weekly email for everyone** (Settings → Alerts): each person with an email address gets their own week: their requests and watchlist titles that came in, what's new and what's coming.
- **A status page for friends** (Settings → Status page, off until you turn it on): a page anyone can open at `/status` without signing in, to see whether Plex (or Jellyfin), Requests and new downloads are working, with the last two days and a message from you ("Plex restarts tonight at 11"). Nothing else about the server is on it. Fewer "is Plex down?" messages.

  <img src="docs/screenshots/status-page.png" alt="The status page friends see" width="420">
- **Suggestions**: everyone can suggest an idea or report a problem and vote for others'. Admins send them on to [this project's GitHub Issues](https://github.com/bdlnaredi/goatmediastackarr/issues), in one click with a GitHub token (a fine-grained token with *Issues: Read and write* on the repository) or by opening GitHub's new-issue page already filled in. Names stay off GitHub unless you choose otherwise.

  <img src="docs/screenshots/suggestions.png" alt="Suggestions" width="760">

---

## On your phone and TV

### The web page, as an app

Open GoatMediaStackarr in Chrome or Edge and choose **Install** (or Settings → Account → **Install as an app**): it gets its own window and icon. On an iPhone or iPad, use Share → **Add to Home Screen**.

Settings → Account → **Turn on notifications here** sends what the bell says to that browser, even with the page closed: something you asked for is ready, a request was answered, someone wrote to you, and for admins new requests, problem reports and server problems. It works on a computer, on Android, and on iPhones and iPads (iOS 16.4 or newer) once added to the Home Screen. Each browser is turned on separately, and browsers allow it only on an HTTPS address (or localhost).

### The Android app

A native app (Kotlin and Jetpack Compose), not a web page in a frame. Same four styles, plus eight colour themes: G.O.A.T. Gold, Midnight for OLED, Ember, Aurora, Forest, Paper, Glacier and Material You.

<p>
<img src="docs/android/60-home-cinema.png" width="24%" alt="Home, Cinema">
<img src="docs/android/60-home-dash.png" width="24%" alt="Home, Dashboard">
<img src="docs/android/60-home-glass.png" width="24%" alt="Home, Glass">
<img src="docs/android/60-home-compact.png" width="24%" alt="Home, Compact">
</p>
<p>
<img src="docs/android/31-title.png" width="19%" alt="A movie's page">
<img src="docs/android/56-person.png" width="19%" alt="An actor's filmography">
<img src="docs/android/07-downloads.png" width="19%" alt="Downloads">
<img src="docs/android/61-more-cinema.png" width="19%" alt="More, grouped">
<img src="docs/android/63-settings-style.png" width="19%" alt="Choosing a style">
</p>

- **Home**: speeds, what's playing and downloading, what's coming, the latest requests, and whether every app and the VPN are fine. A bell with what's new for you.
- **Discover**, **Search** and **Library**, with each title's page (cast, More like this, seasons, trailer) and actors' filmographies; request through Seerr (the whole show or chosen seasons) or add straight to Sonarr or Radarr.
- **Downloads** with every client, **Speed limits** (qBittorrent's own and per category, with hours and days), **RSS** (tick several articles and download them at once), **Upcoming** with a calendar, **Wanted** and **Choose a release**.
- **More**: every other page in groups like the web page (Watch, Requests, Downloads, Server, You), including **Watchlist**, **Suggestions**, **Logs** (admins) and **What's new**.
- **Notifications** that work with the app closed and without Google services: something you asked for is ready, a request was approved or declined, your streaming limit; for admins also new requests, problem reports and server problems. **Approve** or **Decline** a new request, or **Pause all** downloads, straight from the notification.
- **Watch together**: pick a movie or episode on Plex or Jellyfin, a time, and who to invite. They get a notification with the party's page: a countdown, **Open in Plex/Jellyfin**, and everyone's place in it (how many seconds behind or ahead of the host), to line up.
- **Offline**: save a movie or episode on the phone for a flight. Or pick a show and the app keeps its **next episodes** you have not watched saved (1 to 5, over Wi-Fi), deleting the ones you have watched.
- **Player**: tap a title in Continue watching to play it in the app: seeking, audio and subtitle tracks, picture-in-picture, and it carries on where you stopped. The original file on Wi-Fi, a smaller stream on mobile data (switch with the quality button).
- **Chromecast**: play a Plex or Jellyfin title, or a video saved on the phone, on a TV with Chromecast (More → Offline → Play on a TV). The phone and the TV must be on the same Wi-Fi; for a saved video the phone hands it to the TV itself.
- **Offline (one title)**: save a movie or episode on the phone for a flight. Plex or Jellyfin makes a smaller copy as it downloads (480p, 720p or 1080p), or take the original. Play or delete it under More → Offline.
- **Android TV home screen**: on a TV, what you were watching is in Android TV's **Play next** row, and the app adds a row of its own, **New in your library**.
- **Quiet hours** (Settings → Notifications in the app, Profile on the web): at night only problems make a sound; the rest arrives silently. Admins can give the alert channels quiet hours too (Settings → Alerts): what can wait is held and sent as one message when they end.
- **Share to the app**: from Chrome or any app, share a magnet link, a .torrent file (or open one from your downloads), or an IMDb or TMDB page to GoatMediaStackarr. A link or file is added as a download (pick the app and category); a page opens that movie's or show's page, to request it.
- **Five home-screen widgets**:
  - **Speeds**: download and upload speeds and what's playing.
  - **Coming up**: what's coming out and the requests (waiting for you, or yours on the way).
  - **Downloads**: the three busiest downloads with progress bars and time left, and **Pause all** / **Resume all** without opening the app.
  - **Server** (admins): whether every app answers (and which do not), the VPN with its country, and the fullest disk.
  - **Shortcuts**: one tap to Search, Discover, Requests or Downloads.
- **Address at home** (Settings → Server): on your Wi-Fi the app talks to the server's local address, anywhere else the outside one, by itself.
- **Profile**: your picture, your streaming this month, the space your requests take and your watch time.
- **In your language**: English, Hindi, Spanish, German or French (Settings → Language).
- **Sign in** with your name and password (two-step codes work), a **passkey** (fingerprint or face), or **Sign in with Plex**. With a **PIN** (Settings → Account → PIN), the app asks for it each time it opens, and after a minute away; turn on **Unlock with fingerprint or face** to skip typing it.
- **Android TV**: the same app installs on a TV, shows on its home screen, and works with the remote's D-pad.

**Install:** download `goatmediastackarr.apk` from the [latest release](https://github.com/bdlnaredi/goatmediastackarr/releases/latest) on your phone and open it. Then enter the address you use in the browser, for example `192.168.1.10:2806`. Android 8 or newer; newer versions install over older ones, and the app tells you when one is out.

---

## The VPN

Only the apps that need it use the VPN: by default qBittorrent, SABnzbd and Prowlarr. ruTorrent's rTorrent, Deluge, cross-seed and autobrr follow qBittorrent, and FlareSolverr follows Prowlarr. Jellyfin streaming, Seerr, Sonarr, Radarr and the web pages keep your normal connection, so nobody's movie night is slowed down by a VPN.

- **Kill switch**: the VPN apps are cut off from the internet before they start, and whenever the tunnel is down. They never fall back to your home connection, but can still talk to the other apps, so Sonarr can always reach qBittorrent. Their DNS goes through the tunnel too, which also gets around providers that block indexer sites.
- **Private Internet Access (PIA)** needs no file: on the Stack page choose PIA, enter your PIA username (`p1234567`) and password, pick a region or *Fastest*, and press **Save and apply**. If PIA's website can't be reached to sign in (a DNS problem, or a blocked site), it signs in through the region's own server instead.
- **Any other provider**: put its WireGuard `.conf` (or OpenVPN `.ovpn`) file in `appdata/goatmediastackarr/vpn/`, or upload it on the Stack page, and turn the VPN on.
- **Port forwarding**: PIA's own (`VPN_PORT_FORWARD=pia`, in regions that allow it, renewed every 15 minutes) or NAT-PMP for ProtonVPN and similar (`natpmp`). The forwarded port is given to qBittorrent.
- **Leak test** on the Stack page compares the VPN apps' address with your server's own. If it doesn't connect, Logs → VPN says why.

| Setting | Default | Meaning |
|---|---|---|
| `VPN_ENABLED` | `false` | Turn the VPN on |
| `VPN_PROVIDER` | | `pia` for Private Internet Access; empty uses your file |
| `VPN_REGION` | fastest | PIA region id, like `swiss` or `ca_toronto` |
| `VPN_TYPE` | `wireguard` | `wireguard` or `openvpn` (PIA always uses WireGuard) |
| `VPN_USER`, `VPN_PASS` | | PIA sign-in, or OpenVPN sign-in if your provider needs one |
| `VPN_APPS` | `qbittorrent,sabnzbd,prowlarr` | Which apps use the VPN |
| `VPN_DNS` | from the VPN file | DNS through the tunnel |
| `VPN_PORT_FORWARD` | `off` | `pia` or `natpmp` |
| `VPN_PF_GATEWAY` | `10.2.0.1` | NAT-PMP gateway inside the tunnel |

Settings changed on the Stack page are saved in `appdata/goatmediastackarr/goat/settings.json` and win over the template. The kill switch is tested on every change, including with a real WireGuard tunnel.

---

## From outside your home

GoatMediaStackarr's own page (port 2806) is the way in to everything except Jellyfin, Seerr, Plex, ruTorrent and Deluge, which have their own ports. The other apps' own pages are at `/engines/<app>/` (Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Tautulli, autobrr), for admins, signed in through GoatMediaStackarr.

- **Tailscale** (the Unraid plugin): use `http://<unraid's tailscale name>:2806` in the browser and the app; the other ports work as they are. Best for watching Jellyfin away from home.
- **Cloudflare Tunnel**: point a hostname such as `goat.example.com` at port 2806, and give Jellyfin, Seerr (and ruTorrent or Deluge, if you use their pages) their own hostnames. Enter those on the Stack page under *From outside your home* so the Open buttons use them. Cloudflare's terms don't allow streaming lots of video through a free tunnel.
- **Phone apps** for Sonarr, Radarr and the others (nzb360, LunaSea, Ruddarr…): use `https://goat.example.com/engines/sonarr` (or `/engines/radarr`…) with that app's API key from its Settings → General. For qBittorrent apps (nzb360, qBitController…), use `https://goat.example.com/engines/qbittorrent` with the qBittorrent login from the Stack page (Logins made for you).

## Moving from your current setup

On the Stack page, **Bring in your current setup** copies shows, movies, artists and Prowlarr indexers from the Sonarr, Radarr, Lidarr or Prowlarr you use now. Enter its address and API key, press **Check**, say where each old folder is inside GoatMediaStackarr (for example `/tv` → `/media/tv`), then **Bring in**.

- It keeps each item's monitored state, seasons, quality profile and tags, and doesn't search or download anything. With *Also bring in your settings* (on by default) your quality profiles, custom formats, delay and release profiles and file naming come first.
- Your old apps are only read from. Running it again adds only what's new. History and download clients aren't copied; indexers with a password or cookie may need it again.
- Don't run the old apps on the same media folder afterwards: both would download, rename and upgrade the same files. Stop the old containers once you're happy.

## Folders and storage

```
/media/tv            TV shows (Sonarr, Jellyfin "TV Shows")
/media/movies        Movies (Radarr, Jellyfin "Movies")
/media/music         Music (Lidarr, Jellyfin "Music")
/downloads/torrents  qBittorrent, ruTorrent and Deluge
/downloads/usenet    SABnzbd
```

**One share for everything** makes finished downloads move into the library instantly (hardlinks) instead of being copied: map `/data` to `/mnt/user/data` and set `MEDIA_DIR=/data/media` and `DOWNLOADS_DIR=/data/downloads`. Existing files are never re-owned or moved.

What's kept in `appdata/goatmediastackarr/`: each app's own folder; `goat/secrets.json` (the keys and passwords made on first start); `goat/wired.json` (what was connected on the last start); `ui/` (GoatMediaStackarr's accounts and settings); `vpn/` (your VPN file); `logs/` (each app's own log).

| Setting | Default | Meaning |
|---|---|---|
| `PUID` / `PGID` | `99` / `100` | User and group that own the files (Unraid's nobody/users) |
| `TZ` | `Etc/UTC` | Time zone |
| `UMASK` | `002` | New files are group-writable |
| `GOAT_LOW_MEMORY` | `true` | The apps hold on to less memory: fewer memory pools for every app, and a smaller .NET heap for Sonarr, Radarr, Lidarr, Prowlarr and Jellyfin. `false` gives them their usual settings |
| `GOAT_APP_<NAME>` | see [Switch apps on and off](#switch-apps-on-and-off) | One per app: `GOAT_APP_SONARR`, `GOAT_APP_PLEX`, `GOAT_APP_CROSS_SEED`… `true` runs it, `false` leaves it out |
| `GOAT_ENGINES` | *(empty)* | The older way to pick apps, as a list (`sonarr,radarr,…`). When it holds a list of your own, it decides and the switches are not used |
| `GOAT_FILEBROWSER` | `true` | File Browser (its switch in the template): your media and downloads folders in the browser (Stack page → File Browser, admins only). `false` turns it off |
| `GOAT_APP_LOGS` | `true` | Each app of the stack keeps its own log in `/config/logs/<app>/` for the Logs page (the lines still go to the container's log too). `false` turns it off. |
| `GOAT_DNS` | *(automatic)* | DNS servers for the apps, like `1.1.1.1,8.8.8.8`. Left empty, GoatMediaStackarr checks at every start that TMDB can be looked up and, if your network's DNS fails it, adds public servers after your own. `off` leaves DNS alone |
| `TORRENT_PORT` | `50413` | qBittorrent's incoming port (6881 is blocked by many trackers) |

---

## Updates

<p align="center"><img src="docs/screenshots/whats-new.png" alt="What's new" width="760"></p>

- **What's new** (web page: in the menu; app: More) lists every version's changes. It opens by itself once after an update, and a dot shows until you've seen it. The same list is [CHANGELOG.md](CHANGELOG.md), and each [GitHub release](https://github.com/bdlnaredi/goatmediastackarr/releases) carries its version's notes.
- **Weekly rebuild**: every Monday GitHub rebuilds the image with the newest release of every app, runs every check, and only then publishes it as `latest` (also `weekly` and `weekly-YYYYMMDD`). Version tags such as `1.0.19` never change.
- **You choose when to update**: Unraid's Docker tab shows *update ready*; click **Update** (or let the Auto Update plugin do it). Back up App data first: a newer app can change its database so an older one can't read it. Afterwards the Stack page lists each app's version and what changed ("Sonarr 4.0.15 → 4.0.16"), and admins hear about it in the bell and on any alert channel that wants it.

## Troubleshooting

**The [FAQ](docs/FAQ.md) answers most questions**: installing, setting up each app, Plex from outside your home, the VPN, downloads, the Android app, backups and updates.

Start with **Logs** (in the Server menu) and pick *Problems*: most answers are there in plain words.

- **A connection failed on first start**: the Stack page's *Connections* says which and why. *Connect the apps again* is safe any time; failed ones are also retried at the next start.
- **Seerr: "needs a media server"**: turn on Jellyfin, or add your Plex under Settings → Apps.
- **No posters in Seerr or Discover, and `[TMDB] … ECONNRESET` in the log**: some internet providers block TMDB. Leave `GOAT_DNS` empty (it adds public DNS servers when TMDB can't be looked up), or set `GOAT_DNS=1.1.1.1,8.8.8.8`.
- **"Unable to get queue from Radarr/Sonarr" after restoring a backup**: the restored app has its old API key; the next container start fixes it.
- **The VPN keeps saying "Connecting to PIA"**: open Logs → VPN and pick *Problems*; the lines there say what failed (sign-in, the region's server, or the tunnel check).
- **Tracker websites are slow through the VPN**: pick a VPN server near you, prefer WireGuard, and add sites that allow it *without the VPN*.
- **An app says "Permission denied" on its own folder** (after restoring or copying App data as root): restart the container; every start hands each app's folders back to the user it runs as.
- **Older problems** (Seerr saying "Seerr Updated" on every visit, OpenVPN "TUNSETIFF … busy", WireGuard sending but not receiving, FlareSolverr without its browser or "version not detected", ruTorrent timing out right after a start): all fixed; update the container. [What's new](CHANGELOG.md) says in which version.

Still stuck? [Open an issue](https://github.com/bdlnaredi/goatmediastackarr/issues) with the lines that look wrong (*Save* on the Logs page gives you a file), or send it from **Suggestions**.

## Questions people ask

**I already run Sonarr, Radarr and qBittorrent. Do I start over?**
No. *Bring in your current setup* copies your shows, movies, artists, indexers and quality settings. Or keep them where they are and add them under Settings → Apps: GoatMediaStackarr works with apps it didn't start, too.

**I use Plex, not Jellyfin. Is that fine?**
Yes. Add your Plex under Settings → Apps (or run the built-in one), and set *App: Jellyfin* to false if you don't want it.

**Will it touch my files?**
Only what Sonarr, Radarr and Lidarr do anyway: rename, move into the library, and upgrade to better copies. It never re-owns or moves your existing library. Replace cam copies only deletes when you turn it on.

**Does it work on a Raspberry Pi or other ARM board?**
Yes, 64-bit ARM, with the same image name. FlareSolverr is the one app that's x86 only.

## Licenses

GoatMediaStackarr is GPL-3.0-or-later. It runs each app's official release unchanged, under that app's own license (see [THIRD_PARTY.md](THIRD_PARTY.md)). Sonarr, Radarr, Jellyfin and the other names belong to their projects; GoatMediaStackarr isn't affiliated with or endorsed by them.

## Development

```
cd ui && npm test                 # the web page and its server, against pretend apps
node --test test/*.test.js        # settings, wiring and the control service
sudo bash test/vpn-killswitch.sh  # the kill switch, in real network namespaces
sudo bash test/vpn-wireguard.sh   # the kill switch with a real WireGuard tunnel
node scripts/screenshots.js       # these screenshots, in demo mode (also the "Update screenshots" workflow)
```

Every image is scanned for known security holes with Trivy (all of them in the Security tab; a critical one with a fix stops the build and the release). Every change is also built for Intel/AMD and ARM and started for real: every app must answer and be connected, ruTorrent and Deluge must take a torrent, FlareSolverr must open a page (and start again with DNS broken), each app must write its own log, the login passwords must change, and the VPN apps must stay offline without a VPN. The Android app is built and every screen photographed in each style. Tagging a version (`v1.0.22`) publishes the image and the app, and the GitHub release gets that version's part of the changelog.

The logo is drawn by `docs/logo/make_logo.py`, which also writes the app icons.
