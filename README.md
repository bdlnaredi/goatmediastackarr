<p align="center"><img src="docs/logo/logo.svg" alt="GoatMediaStackarr logo" width="150"></p>

<h1 align="center">GoatMediaStackarr</h1>

<p align="center"><b>Your whole media server in one container.</b><br>
Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and File Browser, already set up and talking to each other,<br>
plus Plex, Tautulli, Emby, ruTorrent, Deluge, Transmission, NZBGet, FlareSolverr, Byparr, Kometa, Wizarr, Unpackerr, cross-seed and autobrr when you switch them on,<br>
behind one web page, one Android app and one login, with a VPN and kill switch for the download apps.</p>

<p align="center">
<a href="https://github.com/bdlnaredi/goatmediastackarr/releases/latest"><img src="https://img.shields.io/github/v/release/bdlnaredi/goatmediastackarr?label=release&color=f5b62a" alt="Latest release"></a>
<a href="https://github.com/bdlnaredi/goatmediastackarr/actions/workflows/ci.yml"><img src="https://github.com/bdlnaredi/goatmediastackarr/actions/workflows/ci.yml/badge.svg" alt="Checks"></a>
<img src="https://img.shields.io/badge/runs%20on-Intel%2FAMD%20%C2%B7%20ARM-3ecf8e" alt="Runs on Intel/AMD and ARM">
<img src="https://img.shields.io/badge/apps-Web%20%C2%B7%20Android%20%C2%B7%20Android%20TV-8b7cf6" alt="Web, Android and Android TV">
<img src="https://img.shields.io/badge/Unraid-Community%20Applications-f15a2c" alt="In Unraid's Community Applications">
</p>

<p align="center"><img src="docs/screenshots/style-aurora.png" alt="Home in the Aurora style: a festival row and titles leaving soon" width="920"></p>

<p align="center">
<a href="#install-on-unraid">Install</a> ·
<a href="#a-tour">Tour</a> ·
<a href="#private-trackers-seeding-and-ratio">Trackers</a> ·
<a href="#for-the-people-who-use-it">Your people</a> ·
<a href="#on-your-phone-and-tv">Phone &amp; TV</a> ·
<a href="#the-vpn">VPN</a> ·
<a href="#safe-by-design">Safety</a> ·
<a href="docs/FAQ.md">FAQ</a> ·
<a href="https://github.com/bdlnaredi/goatmediastackarr/wiki">Wiki</a>
</p>

---

## What it is

Running a media server usually means a dozen containers, a dozen web pages, a dozen passwords, and an evening copying API keys from one app into another. Then a VPN container for the download apps, a request app for the family, another app for your phone, and one day an update breaks a connection and you go looking through twelve logs.

**GoatMediaStackarr is all of that in one container.** On its first start it gives every app its own keys and passwords, connects each app to the ones it needs, and opens one web page where you sign in once. From there the whole house finds something to watch, asks for shows and movies, follows them all the way into the library, and you look after the server. The same things are in a native Android app, on phones and Android TV.

**At a glance**

| | |
|---|---|
| 🎬 **Watch** | Home with what's new, festival rows, *Surprise me* and *Because you watched*; every title with IMDb, Rotten Tomatoes and Metacritic scores, where it streams, and *Catch me up* for shows |
| 🙋 **Ask** | Requests with a live stage (searching, downloading, importing…), family voting, limits per person, and new-season alerts |
| 🚚 **Follow** | *On the way to your library*: every movie, show and episode the apps are busy with, and exactly where it is |
| ⬇️ **Download** | Every torrent and Usenet app in one list, speed limits per category and hour, a VPN with kill switch |
| 🏴 **Private trackers** | Seeding goals per tracker (with each tracker's own bonus rules), a ratio keeper, a freeleech hunter and log-in reminders |
| 🧹 **Look after it** | Logs of every app together, a health page that fixes what it can, disk guard, space saver, leaving soon, recycle bin, backups to the cloud |
| 👨‍👩‍👧 **Family** | Invite links, kids profiles with Indian (CBFC) and US ratings, bedtime, daily screen time, *Who's watching?* on shared screens |
| 📱 **Everywhere** | Web page (installable), Android and Android TV app with its own player, offline saving, widgets and notifications |
| 🎨 **Your look** | Twelve styles, light and dark, any accent colour, and smooth motion you can turn down or off |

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
| **Emby** | A media server like Jellyfin, on port 8097 (downloaded on first start) | off |
| **ruTorrent** | Another torrent app (rTorrent), with its own page | off |
| **Deluge** | Another torrent app, with its own page | off |
| **Transmission** | Another torrent app, its page through the Stack page | off |
| **NZBGet** | Another Usenet app next to SABnzbd | off |
| **FlareSolverr** | Gets past Cloudflare checks on indexer sites (x86 only) | off |
| **Byparr** | Gets past Cloudflare checks like FlareSolverr, with a Firefox-based browser | off |
| **Unpackerr** | Unpacks `.rar`, `.zip` and `.7z` downloads so they can be imported | off |
| **cross-seed** | Seeds the torrents you have on your other trackers too, with no extra download | off |
| **autobrr** | Grabs releases from your trackers' IRC announce channels as they appear | off |
| **Kometa** | Plex collections (trending, Oscar winners…) and poster badges (4K, HDR), every night | off |
| **Wizarr** | Invite links that make someone an account on Plex, Jellyfin or Emby, on port 5690 | off |

**Bring your own:** any of these that you already run elsewhere, plus Readarr, Jackett, Unraid itself and an existing Plex, under Settings → Apps.

- **Already connected.** Library folders and download clients in Sonarr, Radarr and Lidarr. Prowlarr sends its indexers to all three. Bazarr works with Sonarr and Radarr. Jellyfin gets Movies, TV Shows and Music libraries. Seerr signs in through Jellyfin or Plex and sends requests to Sonarr and Radarr.
- **Kept connected.** Every start checks the connections again, so a restored backup with an old API key just works.
- **Small updates.** Each app is its own layer of the image, so an update downloads only GoatMediaStackarr itself (a few MB) and the apps that changed. The optional apps are *app packs*, downloaded only when you switch them on (and again only when they have a new version), so apps you don't use are never downloaded or updated.
- **Intel/AMD and ARM.** One image name for both, rebuilt every week with the newest release of every app, and published only when every check passes.

---

## Try it first (demo)

Look around before installing anything: demo mode starts only GoatMediaStackarr's web page, filled with made-up shows, movies, downloads, trackers and people. No apps run, nothing is downloaded and nothing touches your files. On any computer with Docker (Docker Desktop on Windows or Mac, or an Unraid terminal):

```bash
docker run --rm -p 2806:2806 -e DEMO=true ghcr.io/bdlnaredi/goatmediastackarr:latest
```

Then open http://localhost:2806 (on Unraid: `http://<server-ip>:2806`) and sign in as **demo**, password **demo-mediahub**. Press Ctrl+C to stop it; everything is gone when it stops. (Already using port 2806? Use `-p 2900:2806` and open port 2900 instead.)

## Install on Unraid

Five steps, about ten minutes, most of it waiting.

1. **Add the container.** In Unraid's **Apps** tab (Community Applications), search for **GoatMediaStackarr** and press **Install**. The template there is kept the same as [`unraid/goatmediastackarr.xml`](unraid/goatmediastackarr.xml) in this repository. Or add a container by hand:

   | Setting | Value |
   |---|---|
   | Repository | `ghcr.io/bdlnaredi/goatmediastackarr:latest` |
   | `/config` | `/mnt/user/appdata/goatmediastackarr` (every app's settings: back this up) |
   | `/media` | `/mnt/user/media` (your library) |
   | `/downloads` | `/mnt/user/downloads` (torrents and usenet) |
   | Ports | `2806` GoatMediaStackarr · `8096` Jellyfin · `5055` Seerr · and only if turned on: `32400` Plex, `8097` Emby, `5690` Wizarr, `8090` ruTorrent, `8112` Deluge |
   | Extra parameters | `--cap-add=NET_ADMIN --device=/dev/net/tun --sysctl net.ipv4.conf.all.src_valid_mark=1 --sysctl net.ipv4.conf.all.rp_filter=2` |

   Not on Unraid? Use [`docker-compose.yml`](docker-compose.yml).
2. **Start it** and give it a few minutes: the first start sets up and connects every app.
3. **Open `http://YOUR-SERVER:2806`** and make your admin account. You land on the **Stack** page and its setup checklist.
4. **Add indexers** (the Indexers page, or Prowlarr's own page), and your news server under **Usenet** if you use usenet.
5. **Turn on the VPN** if you want one (see [The VPN](#the-vpn)).

<p align="center"><img src="docs/screenshots/stack-setup.png" alt="First start: the setup checklist" width="760"></p>

Keep App data on a cache drive or SSD with room to grow. The image is about 2.5 GB; Jellyfin won't start with less than 2 GB free in App data, and FlareSolverr or Byparr need about 1.5 GB each when turned on.

---

## Switch apps on and off

Every app has its own **App:** switch in the Unraid template: set it to **true** to run the app, **false** to leave it out, then **Apply**. The first ten are on and the rest off unless you change them. Not on Unraid? Set `GOAT_APP_<NAME>=true` or `false` (`GOAT_APP_SONARR`, `GOAT_APP_CROSS_SEED`, …) in [`docker-compose.yml`](docker-compose.yml).

> **Already had a list in *Apps to run*?** It keeps deciding, so an updated template can't turn your apps on or off by itself. Set the switches to match, then empty *Apps to run (list)* (advanced view) to use them. The log says which one is in charge at every start.

What the ones that start off need:

- **Plex**: map port 32400, put a claim code from [plex.tv/claim](https://plex.tv/claim) in `PLEX_CLAIM` and start within 4 minutes. Its libraries are made for you. Plex isn't shipped in the image (it isn't open source); it is downloaded from plex.tv on first start, like the official container. `PLEX_UPDATE=false` keeps the installed version. Already have a Plex server? Add it under Settings → Apps instead; both work alongside Jellyfin.
- **Tautulli**: Plex statistics, Stats, Year in review and *Catch me up* (needs Plex).
- **Emby**: a media server like Jellyfin, on port 8097, set up with Movies, TV Shows and Music libraries and an admin login (on the Stack page). Everything that works with Jellyfin works with it: Continue watching, Recently added, title pages, watch parties, offline saving.
- **ruTorrent**, **Deluge**, **Transmission** and **NZBGet**: more download apps next to qBittorrent and SABnzbd ([below](#rutorrent-and-deluge)). Sonarr, Radarr and Lidarr get them as download clients, they follow qBittorrent and SABnzbd onto the VPN, and the Downloads and Usenet pages show them all together.
- **FlareSolverr** and **Byparr**: for when indexer sites show Cloudflare's "checking your browser" page. They are downloaded on first start, added to Prowlarr as a proxy with the tag `flaresolverr` (Byparr gets `byparr` when both run; tag the sites that need it), and follow Prowlarr onto the VPN. FlareSolverr is x86 only.
- **Unpackerr**: unpacks downloads that arrive as `.rar` (or `.zip`, `.7z`) archives, waits for the import, then removes the unpacked copy (the archive keeps seeding). `UNPACKERR_PROTOCOLS=torrent,usenet` also handles usenet.
- **cross-seed**: finds the torrents you already have on your *other* trackers and seeds them there too, with no extra download (hard links in `downloads/cross-seed`, so no extra space either). Set up from the stack: every torrent tracker in Prowlarr, qBittorrent, Sonarr and Radarr. Each finished torrent is searched right away; **Find on other trackers** on a torrent searches it on demand. A tracker that errors or says "too many requests" is paused for a while (Health shows which and until when, with a restart button).
- **autobrr**: grabs new releases from your private trackers' IRC announce channels the moment they appear. Open it from the Stack page (admins only), make its account, add your trackers' IRC details and filters, and add qBittorrent as the download client (`127.0.0.1:8080` with the qBittorrent login from the Stack page).
- **Kometa**: Plex collections (new releases, trending, IMDb top, by streaming service, Oscar winners…) and small badges on posters (4K, HDR, audio, ratings), once a night. Pick them on the Stack page; it needs Plex and a TMDB API key (Settings → Lists).
- **Wizarr**: invite links that make someone an account on Plex, Jellyfin or Emby and walk them through the apps. Make its admin account on the first visit, create an API key there, and add it under Settings → Apps: the Users page then has a **Wizarr invite link** button.

Seerr works with one media server: Jellyfin when it runs, otherwise Plex. `SEERR_MEDIA_SERVER=plex` picks Plex while both run (decided on Seerr's first setup).

### ruTorrent and Deluge

**Built in.** Switch on *App: ruTorrent* and/or *App: Deluge* and map their ports.

| | ruTorrent | Deluge |
|---|---|---|
| Its page | `http://<server>:8090` | `http://<server>:8112` |
| Sign-in | user `goat` and a password made for you | a password made for you |
| Torrent port | 50414 | 50415 |
| Settings | `appdata/goatmediastackarr/rutorrent` (your own rTorrent settings go in `rtorrent.local.rc`) | `appdata/goatmediastackarr/deluge` |

The logins are on the Stack page (*Logins made for you*), where you can change them. Sonarr, Radarr, Lidarr and Prowlarr get both as download clients after qBittorrent. **Ones you already run** (in another container or on a seedbox): add them under Settings → Apps, and **Use in Sonarr/Radarr** adds them as a download client.

---

## A tour

### Twelve looks, and motion

Complete designs, not colour schemes: shapes, spacing, surfaces, how much artwork shows and, on a computer, where the menu sits. Each works in light and dark with any accent colour. **Appearance → Style** on the web page, **Settings → Style** in the app.

| | | |
|---|---|---|
| ![Aurora](docs/screenshots/style-aurora.png) | ![Cinema](docs/screenshots/style-cinema.png) | ![Rangoli](docs/screenshots/style-rangoli.png) |
| **Aurora** (the default): slow-moving coloured light behind frosted cards | **Cinema**: dark and poster-first, the menu as a bar across the top | **Rangoli**: festive marigold, deep pink and peacock teal |
| ![Clay](docs/screenshots/style-clay.png) | ![Pop](docs/screenshots/style-pop.png) | ![Retro](docs/screenshots/style-retro.png) |
| **Clay**: soft, puffy pastels | **Pop**: a comic page, thick outlines and bright colours | **Retro**: an 80s video shop, a sunset over a grid |
| ![Dashboard](docs/screenshots/style-dash.png) | ![Glass](docs/screenshots/style-glass.png) | ![Arr](docs/screenshots/style-arr.png) |
| **Dashboard**: clean cards, information first | **Glass**: frosted panels over your artwork | **Arr**: laid out like Sonarr and Radarr |
| ![Neon](docs/screenshots/style-neon.png) | ![Paper](docs/screenshots/style-paper.png) | ![Compact](docs/screenshots/style-compact.png) |
| **Neon**: near-black with glowing accent edges | **Paper**: warm and calm, serif headings, like a printed page | **Compact**: flat and tight, light on older devices |

**Motion** (Appearance → Motion: *Full*, *Gentle* or *Off*): pages slide in when you change tab, cards and rows rise in as you scroll to them, buttons ripple where you press them, a soft light follows the pointer, and dialogs spring in. A thin bar at the top shows while the server is answering, a *back to top* button appears far down a page, and on a phone you can pull down at the top of a page to load it again. "Reduce motion" on your device turns it off by itself.

<p align="center">
<img src="docs/screenshots/phone-aurora.png" width="23%" alt="Aurora on a phone">
<img src="docs/screenshots/phone-cinema.png" width="23%" alt="Cinema on a phone">
<img src="docs/screenshots/phone-rangoli.png" width="23%" alt="Rangoli on a phone">
<img src="docs/screenshots/phone-pop.png" width="23%" alt="Pop on a phone">
</p>

It works on a phone as well as a computer. Every page has its own address (`/downloads`, `/library`, `/title/movie/…`, `/settings/alerts`…), so bookmarks, links and the Back button work. **Ctrl K** (or `/`) opens quick search for pages, downloads, requests and the library. Long settings pages fold each section to its name, with **Find a setting** at the top.

### Home

The front door: what's playing and who is watching (with *End stream* and a message to viewers, for admins), speeds, the server's health and what needs you. Then:

- **On the way to your library**: how many titles are searching, downloading, importing, stuck or missing, one tap from the full list.
- **Festival rows** around Diwali, Holi, Navratri, Eid, Christmas, New Year, Republic Day and Independence Day: movies for the festival that are here, and some to ask for.
- **Leaving soon** (when space rules are on), with **Keep it** for everyone.
- **Continue watching** and **Recently added** from Plex, Jellyfin or Emby, **Continue listening** from your own Audiobookshelf (Settings → Apps), Radarr's and Sonarr's newest, top rated, coming up and a drifting poster wall.
- **🎲 Surprise me**: three titles from your library you haven't watched, leaning to the genres you watch most. Pick movie or show, how long, a mood (funny, exciting, feel-good, thoughtful, scary, mind-bending) and family-friendly.
- **Because you watched**: suggestions from what each person actually watched, with *Not interested*.
- **Screen time left today** for profiles that have a limit, and the **monthly report** in the first week of the month.

**Customize** chooses what Home shows and in which order.

| | |
|---|---|
| ![Festival row](docs/screenshots/festival-row.png) | ![Surprise me](docs/screenshots/surprise-me.png) |

### Find something to watch

| | |
|---|---|
| ![Discover](docs/screenshots/discover.png) | ![Library](docs/screenshots/library.png) |
| ![A show's page with scores and Catch me up](docs/screenshots/show-page.png) | ![An actor's filmography](docs/screenshots/person.png) |

- **Discover** and **Search**: what's trending, popular and coming on TMDB, Trakt and TheTVDB, and one search across Sonarr and Radarr (every result says *Show* or *Movie*). **Voice search**: the microphone next to the search box (web page in Chrome, Edge and Safari, and the app).
- **Library**: shows and movies together or apart, posters or a list, 60 to 1,000 a page, sorted by name, date added, year, rating, Rotten Tomatoes, size, most missing or next episode, filtered by status and genre.
- **Every title has its own page**: story, cast, seasons, trailer and **More like this**, plus:
  - **Scores**: IMDb, Rotten Tomatoes and Metacritic (with a free OMDb key in Settings → Lists; without one, movies in Radarr show the scores Radarr keeps).
  - **Where to watch**: the streaming services it is on in your country. Tick the ones the house pays for, and requesting a title already on one of them asks first.
  - **Catch me up** (shows): the last few episodes you watched, retold in a line or two each, and which one is next (its title only), from Tautulli or Jellyfin.
  - One in your library opens its library page, laid out like Sonarr's and Radarr's: **Refresh**, the quality profile changed in place, network or studio, IMDb, TMDB, TVDB, Trakt and Sonarr/Radarr links, seasons and episodes with **search for this episode** right there, and where each episode is on its way to the library.
- **Spoiler-free** (Account): the story and pictures of episodes you haven't watched yet are hidden until you tap them.
- **Actors and directors**: what they're *Known for* and their *Complete career*. **Follow** one to hear when they have a new film or show; it can be requested for you by itself.
- **Watchlist**: everyone keeps their own. It shows which are here, on their way or not asked for yet, and each person hears when theirs lands. Admins can have watchlist titles asked for automatically.
- **Collections**, **Missing episodes**, and **Upcoming** (two weeks or a month calendar).
- **Gaps in shows** (Wanted): episodes missing between ones you have ("S02: 1–6, 8 here, 7 missing"), seasons that stop early and seasons with nothing yet. Search them in one go, or every night.
- **Your other trackers**: connect **Trakt** (watchlist kept the same both ways, what you finish goes to your history), **Letterboxd** (watchlist), **Refract** and **AniList** (anime you finish is marked there; your *Planning* list joins your watchlist). **Watched elsewhere** brings in Letterboxd's or Netflix's export, or your Trakt history, so suggestions skip what you've seen.
- **Music & books**: Lidarr's artists and Readarr's authors.

| | |
|---|---|
| ![Catch me up](docs/screenshots/catch-me-up.png) | ![Gaps in shows](docs/screenshots/gaps.png) |

### Cinema: box office and film news

- **Box office**: films newly in cinemas in India or the US, with what they have taken so far (the newest figure from the box-office reports, like *₹312 crore* or *$58 million*, plus TMDB's worldwide takings and budget), the day of their run, and the latest box-office reports.
- **Film news**: Bollywood, Hollywood, and **Events & awards** (nominations, festivals, premieres, trailer launches) with the films coming to cinemas in the next two weeks. From the news sites' own feeds; every headline opens its article.

| | |
|---|---|
| ![Box office](docs/screenshots/box-office.png) | ![Film news](docs/screenshots/film-news.png) |

### Ask for it, and follow it all the way

Anyone can ask for a show or movie. Admins approve or decline, or let a profile approve itself. A request doesn't just say "pending": it shows where it really is, from *Requested* and *Approved* through *Looking for a download*, *Downloading* (how far, how long), *Copying to the library* and *In the library* to *Available*.

<p align="center"><img src="docs/screenshots/request-talk.png" alt="A conversation on a request" width="760"></p>

- **Talk about it.** Each request has a conversation: the person who asked and the admins write back and forth, and each side is told.
- **Family voting.** Everyone sees what the others asked for (not who asked) and can press **I want this too**. The most wanted come first, their downloads go to the front of qBittorrent's queue, and everyone who voted hears when it's ready. Admins can have a request approved once 2–10 people want it.
- **Know before you ask.** A request shows about how big it will be and whether it needs an admin. **Request rules** (Settings → Limits) approve the ones that fit by themselves: by kind, rating, size and person. **Request limits** allow so many movies and so many shows a week per person, and people see what they have left.
- **New seasons.** When Sonarr learns a show has a new season, everyone who watched it (or asked for it, or keeps it on their watchlist) hears about it, and it can be monitored and looked for straight away.
- **Lists you follow**: an IMDb, Letterboxd or Trakt list or watchlist; what is added to it is requested for you, at most so many a week.
- **Report a problem** with any title (won't play, wrong language, bad copy); the admins are told and can write back. **Subtitles** on a title's page show what Bazarr has and wants, with **Find subtitles**.

### On the way to your library

Every movie, show, season and episode that Sonarr and Radarr are busy with, and where it is right now: **Searching**, **Waiting**, **Downloading** (how far and how long), **Importing**, **Stuck** (with the reason, like "No files found are eligible for import"), **Missing** (aired but not here, and nothing coming) or **Just arrived**. On its own **On the way** page in the menu (Downloads group), a summary on Home, on every show's page per episode, and under *On the way* in the app. Tap one to open it.

<p align="center"><img src="docs/screenshots/on-the-way.png" alt="On the way to your library" width="760"></p>

### Downloads, in one place

qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd and NZBGet in one list: pause, resume, force start, remove, categories and tags, files, trackers, peers, speed limits and schedules, and adding links or `.torrent` files. Sort by speed, time left, progress, seeders, ratio, size or name; filter by category or by **tracker**.

| | |
|---|---|
| ![Downloads](docs/screenshots/downloads.png) | ![Requests](docs/screenshots/requests.png) |
| ![Usenet](docs/screenshots/usenet.png) | ![Indexers](docs/screenshots/indexers.png) |

- **Speed limits per category**, for all of a category's torrents together, for some hours and days if you like (say 2 MB/s for `movies` from 09:00 to 23:00 on weekdays).
- **Removing** asks once: keep or delete the files, also remove it from Sonarr/Radarr, blocklist the release, search for another. Tick several, or Shift-click a range.
- **Import finished downloads** that Sonarr and Radarr didn't grab themselves; the unclear ones wait for you to say what they are.
- **Season packs**: a finished season missing several episodes is searched as a whole season.
- **Replace cam copies**: a cam or telesync copy is swapped for a proper one on release day, and everyone who can watch is told why it is gone for now.
- **Stop public torrents when done**, **Stuck downloads** removed and searched again (including torrents the tracker removed), and a **Disk guard** that pauses downloads when a disk gets full.
- **RSS** (qBittorrent's feeds and rules; tick several articles and download them at once), **Usenet** (queue, history, news servers), **Indexers** (search, test, remove) and a **Data plan** counter that resets on the day your internet plan starts.
- **Trackers** (admins): search every Prowlarr tracker at once and send a result to qBittorrent, or browse a tracker's own website right inside the page, through the VPN or not, signed in once, fitted to your screen.

### Private trackers: seeding and ratio

<p align="center"><img src="docs/screenshots/ratio-keeper.png" alt="Ratio keeper" width="760"></p>

- **Seeding goals per tracker** (Settings → Download rules), **Manual** (a list of what met its goal, removed with one click) or **Automatic**: each private tracker keeps its own rule (a ratio or hours to seed), and **Fill in a tracker's rules** knows IPTorrents, TorrentDay, TorrentLeech, SceneTime, the AvistaZ network (AvistaZ, PrivateHD, CinemaZ, ExoticaZ, AnimeZ), FileList, BeyondHD, Blutopia, Aither, LST, OnlyEncodes, Fearnopeer, DesiTorrents, PassThePopcorn, BroadcasTheNet, MoreThanTV and any UNIT3D or Gazelle site. Public trackers get one rule for all of them: done as soon as they finish, or after a ratio or some days, then removed or stopped.
- **Seeding for bonus points**: each tracker pays bonus its own way (the same per torrent, the AvistaZ formula, TorrentLeech's two groups of 100, UNIT3D or Gazelle), and exactly as many torrents as earn the most keep seeding, the smallest first so they take the least space. **Stop instead of remove** keeps a finished torrent ready to seed again.
- **Never leave a torrent few others seed**: per tracker, torrents with fewer than a set number of other seeders keep seeding.
- **Ratio keeper**: each tracker is *Healthy*, *Watch* or *Danger*, with how much can still be downloaded before its minimum. Search results say **Good for your ratio** or **Avoid**, and Prowlarr can be set for you (freeleech only for a tracker in danger, a higher priority for healthy ones).
- **Freeleech hunter**: when a tracker makes everything free to download, GoatMediaStackarr notices and looks there for everything still wanted.
- **Tracker log-in reminders** before a tracker turns off an account nobody logged in to (TorrentDay after 89 days, the AvistaZ network after 60), with **I logged in** to start the count again.
- **cross-seed** and **autobrr** (see [the apps](#switch-apps-on-and-off)) for more ratio with no extra download.

| | |
|---|---|
| ![Seeding goals](docs/screenshots/seeding-goals.png) | ![Freeleech hunter](docs/screenshots/freeleech.png) |

### Space and housekeeping

- **Leaving soon**: space rules that remove what was watched long ago (or added long ago and never watched), only while free space is low if you want. Nothing goes without warning: a title is on a *Leaving soon* row for some days, the people who asked for it hear, and anyone can press **Keep it**.
- **Space saver**: big video files re-encoded to H.265 at night (graphics card when there is one), about half the space for the same picture. The new file must be as long, keep every audio and subtitle track and be at least 15% smaller, or the old one stays.
- **Recyclarr**: Sonarr's and Radarr's quality sizes and profiles kept to the TRaSH Guides' recommendations.
- **Recycle bin**: deleted torrents, files, titles and duplicates wait 7 days (or 1–30) before they're gone; **Put back** returns them as they were.
- **What uses the space**, **Duplicate copies**, **Upgrades** (copies below the quality their profile wants) and **Fix file permissions** on the Health page.

<p align="center"><img src="docs/screenshots/leaving-soon.png" alt="Space rules: Leaving soon" width="760"></p>

<p align="center"><img src="docs/screenshots/download-rules.png" alt="Download rules, folded to their names, with Find a setting" width="760"></p>

### When something breaks

<p align="center"><img src="docs/screenshots/logs.png" alt="Logs: every app's lines together" width="920"></p>

- **Logs** (admins): what every app writes, one at a time or **all together in time order**. Show only problems, find a word, follow new lines, copy or save them.
- **Health**: each app's problems (folded per app), stuck downloads, and disk space with a **forecast** of when each disk fills up. **Fix problems by itself** (on by default) removes, blocks and searches again for downloads that failed or haven't moved for a day, and restarts a built-in app that stops answering.
- **Alerts** to email, WhatsApp, ntfy, Discord, Telegram, Pushover, Gotify or any webhook, each with its own list of what it hears about, and quiet hours: an app down, the VPN dropped, a disk filling up, an app error streak, a new season, the monthly report…

<p align="center"><img src="docs/screenshots/health.png" alt="Health" width="760"></p>

### Run the server

- **Stack** (admins): the VPN, every app's health and version with **Restart**, **Stop**, **Start**, **Logs** and its own page, **App updates** with what changed, **Logins made for you** with **Change**, outside addresses, Plex linking, Kometa and the connections.
- **Backups of the whole stack** (Settings → Backup): every app's settings and databases in one file, daily or weekly, a copy before every app update, and a guided *Put back* for only the apps you pick. Copies can go to **Google Drive, OneDrive or iCloud Drive**.
- **Maintenance window**: backups, library scans, the duplicate scan and the season-pack search run together in a quiet hour, never while someone is watching.
- **Wake and sleep**: the server sleeps in chosen hours when nothing is going on and wakes by itself in the morning; the app can wake it over Wi-Fi.
- **Electricity**: what the server costs a month, busy, idle and asleep, with your watts and unit price.
- **Monthly report** on the 1st: what was added and watched (and by whom), requests, space, tracker ratios, bonus points, freeleech events and electricity.
- **File Browser** with share links, **Unraid** (the array, disks and containers), **Live TV** channel lists (M3U, with an optional guide) for the app and Jellyfin, and a **status page** for friends.

| | |
|---|---|
| ![Stack](docs/screenshots/stack.png) | ![Monthly report](docs/screenshots/monthly-report.png) |

---

## For the people who use it

A media server is usually for more than one person. GoatMediaStackarr treats them as people, not as an afterthought.

- **Invite links** (Settings → Users): a link or QR code that lets people make their own profile (or join with their Plex account), with the apps and rights you choose. An invite can share your Plex libraries, make them a Jellyfin account and greet them with a welcome note. **Wizarr** links do the same for Plex, Jellyfin and Emby.
- **Guest passes**: an invite or a person can end by itself after a day, a week, a month or so many days; they are signed out and their Jellyfin account is turned off.
- **Profiles that fit**: choose what each person can see and do. **Kids profiles** only watch: a simpler look with only what is in the library and rated for their age (US ratings and India's CBFC U, UA 7+, UA 13+, UA 16+ and A), and no adding, downloading or requesting.
- **Bedtime** (hours when nothing plays, every night or school nights only) and **Daily screen time** (so many minutes on school days and weekends; a warning ten minutes before, then playing stops until tomorrow).
- **Who's watching?** On a shared TV or phone, switch to another profile by typing its PIN (kids profiles without a PIN if you allow it). Admins and profiles with two-step sign-in are never offered.
- **Limits**: 100 GB of streaming a month by default (admins are never limited), a message at 80%, and the disk space a person's requests take can be capped too.
- **Stats** and **Year in review** from Tautulli: admins see everyone; anyone else sees their own, never with a title hidden from them.
- **Weekly email** with each person's requests and watchlist titles that came in, what's new and what's coming.
- **A status page for friends** at `/status`, open without signing in: whether Plex or Jellyfin, requests and new downloads work, with a message from you.
- **Suggestions**: everyone can suggest an idea or report a problem and vote; admins send them on to GitHub Issues.

| | |
|---|---|
| ![Who's watching?](docs/screenshots/switch-profile.png) | ![Year in review](docs/screenshots/year-in-review.png) |

---

## On your phone and TV

### The web page, as an app

Open GoatMediaStackarr in Chrome or Edge and choose **Install** (or Settings → Account → **Install as an app**). On an iPhone or iPad, use Share → **Add to Home Screen**. **Turn on notifications here** sends the bell's messages to that browser even with the page closed (HTTPS or localhost).

### The Android app

A native app (Kotlin and Jetpack Compose), not a web page in a frame, with the same styles and colour themes.

<p>
<img src="docs/android/15-home-aurora.png" width="19%" alt="Home">
<img src="docs/android/98-scores.png" width="19%" alt="A movie with scores and where it streams">
<img src="docs/android/101-on-the-way.png" width="19%" alt="On the way">
<img src="docs/android/97-festival-row.png" width="19%" alt="Festival row">
<img src="docs/android/100-switch-profile.png" width="19%" alt="Who's watching?">
</p>
<p>
<img src="docs/android/07-downloads.png" width="19%" alt="Downloads">
<img src="docs/android/56-person.png" width="19%" alt="An actor's filmography">
<img src="docs/android/92-live-tv.png" width="19%" alt="Live TV">
<img src="docs/android/96-monthly-report.png" width="19%" alt="Monthly report">
<img src="docs/android/81-widgets.png" width="19%" alt="Widgets">
</p>

- **Everything on the web page**: Home, Discover, Search (with **voice search**), Library, title pages with scores, where to watch and *Catch me up*, Requests, Downloads, *On the way*, RSS, Upcoming, Wanted and *Gaps in shows*, Health, Logs, Download rules and the rest, in a side menu.
- **Player**: tap *Continue watching* to play in the app: seeking, audio and subtitle tracks in your languages, picture-in-picture, previous and next episode, **Skip intro** and **Next episode**, a **sleep timer**, and a **movie night intro** (a trailer or two before a movie). The original file on Wi-Fi, a smaller stream on mobile data.
- **Offline**: save a movie or episode for a flight, or keep a show's next episodes saved (over Wi-Fi, while charging), the watched ones deleted.
- **Live TV**, **Chromecast**, **Watch together** (a watch party with a countdown and everyone's place) and **Android TV** (D-pad, *Play next* and *New in your library* rows).
- **Notifications** without Google services, with **Approve**, **Decline** and **Pause all** in the notification; **quiet hours**.
- **Five widgets**: Speeds, Coming up, Downloads, Server, Shortcuts. **Share to the app**: magnet links, `.torrent` files, IMDb or TMDB pages.
- **Sign in** with a password (two-step codes work), a passkey or Plex; a **PIN** with fingerprint or face unlock; **Who's watching?** on shared phones and TVs.
- **Address at home**: the local address on your Wi-Fi, the outside one anywhere else. **Languages**: English, Hindi, Spanish, German, French.

**Install:** download `goatmediastackarr.apk` from the [latest release](https://github.com/bdlnaredi/goatmediastackarr/releases/latest) on your phone and open it, then enter the address you use in the browser, for example `192.168.1.10:2806`. Android 8 or newer; newer versions install over older ones, and the app tells you when one is out.

---

## The VPN

Only the apps that need it use the VPN: by default qBittorrent, SABnzbd and Prowlarr. ruTorrent, Deluge, Transmission, NZBGet, cross-seed and autobrr follow them, and FlareSolverr and Byparr follow Prowlarr. Jellyfin streaming, Seerr, Sonarr, Radarr and the web pages keep your normal connection, so nobody's movie night is slowed down by a VPN.

- **Kill switch**: the VPN apps are cut off from the internet before they start, and whenever the tunnel is down. They never fall back to your home connection, but can still talk to the other apps. Their DNS goes through the tunnel too, which also gets around providers that block indexer sites.
- **Private Internet Access (PIA)** needs no file: on the Stack page choose PIA, enter your username and password, pick a region or *Fastest*, and press **Save and apply**.
- **Any other provider**: put its WireGuard `.conf` (or OpenVPN `.ovpn`) file in `appdata/goatmediastackarr/vpn/`, or upload it on the Stack page, and turn the VPN on.
- **Port forwarding**: PIA's own (`VPN_PORT_FORWARD=pia`) or NAT-PMP for ProtonVPN and similar (`natpmp`); the forwarded port is given to qBittorrent.
- **Leak test** and **Speed test** on the Stack page. If it doesn't connect, Logs → VPN says why.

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

Settings changed on the Stack page are saved in `appdata/goatmediastackarr/goat/settings.json` and win over the template.

---

## From outside your home

GoatMediaStackarr's own page (port 2806) is the way in to everything except Jellyfin, Seerr, Plex, Emby, Wizarr, ruTorrent and Deluge, which have their own ports. The other apps' own pages are at `/engines/<app>/` (Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Tautulli, autobrr), for admins, signed in through GoatMediaStackarr.

- **Tailscale** (the Unraid plugin): use `http://<unraid's tailscale name>:2806` in the browser and the app; the other ports work as they are. Best for watching away from home.
- **Cloudflare Tunnel**: point a hostname such as `goat.example.com` at port 2806, give Jellyfin and Seerr their own hostnames, and enter those on the Stack page under *From outside your home*. Cloudflare's terms don't allow streaming lots of video through a free tunnel.
- **Phone apps** for Sonarr, Radarr and the others (nzb360, LunaSea, Ruddarr…): use `https://goat.example.com/engines/sonarr` (or `/engines/radarr`…) with that app's API key. For qBittorrent apps, use `https://goat.example.com/engines/qbittorrent` with the qBittorrent login from the Stack page.

## Moving from your current setup

On the Stack page, **Bring in your current setup** copies shows, movies, artists and Prowlarr indexers from the Sonarr, Radarr, Lidarr or Prowlarr you use now. Enter its address and API key, press **Check**, say where each old folder is inside GoatMediaStackarr (for example `/tv` → `/media/tv`), then **Bring in**.

- It keeps each item's monitored state, seasons, quality profile and tags, and doesn't search or download anything. With *Also bring in your settings* (on by default) your quality profiles, custom formats, delay and release profiles and file naming come first.
- Your old apps are only read from. Running it again adds only what's new.
- Stop the old apps afterwards, so two of them don't rename and upgrade the same files.

## Folders and storage

```
/media/tv            TV shows (Sonarr, Jellyfin "TV Shows")
/media/movies        Movies (Radarr, Jellyfin "Movies")
/media/music         Music (Lidarr, Jellyfin "Music")
/downloads/torrents  qBittorrent, ruTorrent, Deluge and Transmission
/downloads/usenet    SABnzbd and NZBGet
```

**One share for everything** makes finished downloads move into the library instantly (hardlinks) instead of being copied: map `/data` to `/mnt/user/data` and set `MEDIA_DIR=/data/media` and `DOWNLOADS_DIR=/data/downloads`. Existing files are never re-owned or moved.

What's kept in `appdata/goatmediastackarr/`: each app's own folder; `goat/secrets.json` (the keys and passwords made on first start); `goat/wired.json` (what was connected on the last start); `ui/` (GoatMediaStackarr's accounts and settings); `vpn/` (your VPN file); `logs/` (each app's own log).

| Setting | Default | Meaning |
|---|---|---|
| `PUID` / `PGID` | `99` / `100` | User and group that own the files (Unraid's nobody/users) |
| `TZ` | `Etc/UTC` | Time zone |
| `UMASK` | `002` | New files are group-writable |
| `GOAT_LOW_MEMORY` | `true` | The apps hold on to less memory. `false` gives them their usual settings |
| `GOAT_APP_<NAME>` | see [Switch apps on and off](#switch-apps-on-and-off) | One per app: `true` runs it, `false` leaves it out |
| `GOAT_ENGINES` | *(empty)* | The older way to pick apps, as a list. When it holds a list of your own, it decides |
| `GOAT_FILEBROWSER` | `true` | File Browser (Stack page, admins only) |
| `GOAT_APP_LOGS` | `true` | Each app keeps its own log in `/config/logs/<app>/` for the Logs page |
| `GOAT_DNS` | *(automatic)* | DNS servers for the apps, like `1.1.1.1,8.8.8.8`. Left empty, public servers are added when your network's DNS can't look up TMDB. `off` leaves DNS alone |
| `TORRENT_PORT` | `50413` | qBittorrent's incoming port (6881 is blocked by many trackers) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | | Your own Google app, for one-tap Google Drive backups |

---

## Safe by design

- **Private by default.** The apps listen only inside the container; you reach them through GoatMediaStackarr, signed in. Their own pages are for admins only.
- **Sign-in your way**: passwords, two-step codes, passkeys, Sign in with Plex, a PIN on each device, and a list of signed-in devices to sign out.
- **Every action is checked on the server**, not only hidden in the page: kids profiles only watch, people see only the apps you gave them, and only admins stop someone's stream or change the server. Switching profiles never gets round a password, two-step sign-in or passkey.
- **Nothing deleted by surprise**: removed files go to the recycle bin, space rules warn days ahead, and finished downloads are never removed before Sonarr or Radarr has imported them or before the tracker's seeding goal.
- **The image is scanned** for known security holes with Trivy on every build; a critical one with a fix stops the release.

## Updates

<p align="center"><img src="docs/screenshots/whats-new.png" alt="What's new" width="760"></p>

- **What's new** (web page: in the menu; app: More) lists every version's changes. It opens by itself once after an update. The same list is [CHANGELOG.md](CHANGELOG.md), and each [GitHub release](https://github.com/bdlnaredi/goatmediastackarr/releases) carries its notes.
- **Weekly rebuild**: every Monday the image is rebuilt with the newest release of every app, every check runs, and only then is it published as `latest`. Version tags such as `1.0.44.7` never change.
- **You choose when to update**: Unraid's Docker tab shows *update ready*; click **Update**. Each app gets a backup of its settings before it starts on a new version, so *Put back* can undo an update. Afterwards the Stack page lists what changed ("Sonarr 4.0.15 → 4.0.16").

## Troubleshooting

**The [FAQ](docs/FAQ.md) answers most questions** (also under Settings → Help in the web page and app). Start with **Logs** and pick *Problems*: most answers are there in plain words.

- **A connection failed on first start**: the Stack page's *Connections* says which and why. *Connect the apps again* is safe any time.
- **Seerr: "needs a media server"**: turn on Jellyfin, or add your Plex under Settings → Apps.
- **No posters, and `[TMDB] … ECONNRESET` in the log**: some internet providers block TMDB. Leave `GOAT_DNS` empty, or set `GOAT_DNS=1.1.1.1,8.8.8.8`.
- **"Unable to get queue from Radarr/Sonarr" after restoring a backup**: the restored app has its old API key; the next start fixes it.
- **The VPN keeps saying "Connecting"**: Logs → VPN, *Problems*, says whether the sign-in, the region's server or the tunnel failed.
- **An app says "Permission denied"**: Health → **Fix file permissions**, or restart the container.

Still stuck? [Open an issue](https://github.com/bdlnaredi/goatmediastackarr/issues) with the lines that look wrong (*Save* on the Logs page gives you a file), or send it from **Suggestions**.

## Questions people ask

**I already run Sonarr, Radarr and qBittorrent. Do I start over?**
No. *Bring in your current setup* copies your shows, movies, artists, indexers and quality settings. Or keep them where they are and add them under Settings → Apps.

**I use Plex, not Jellyfin. Is that fine?**
Yes. Add your Plex under Settings → Apps (or run the built-in one), and set *App: Jellyfin* to false if you don't want it.

**Will it touch my files?**
Only what Sonarr, Radarr and Lidarr do anyway: rename, move into the library, and upgrade to better copies. Space saver, Leaving soon and Replace cam copies only change files once you turn them on, and what they remove goes to the recycle bin first.

**Does it work on a Raspberry Pi or other ARM board?**
Yes, 64-bit ARM, with the same image name. FlareSolverr is the one app that's x86 only (Byparr works on both).

## Licenses

GoatMediaStackarr is GPL-3.0-or-later. It runs each app's official release unchanged, under that app's own license (see [THIRD_PARTY.md](THIRD_PARTY.md)). Sonarr, Radarr, Jellyfin and the other names belong to their projects; GoatMediaStackarr isn't affiliated with or endorsed by them. The web page grew out of [MediaHub](https://github.com/bdlnaredi/mediahub).

## Development

```
cd ui && npm test                 # the web page and its server, against pretend apps
node --test test/*.test.js        # settings, wiring and the control service
sudo bash test/vpn-killswitch.sh  # the kill switch, in real network namespaces
sudo bash test/vpn-wireguard.sh   # the kill switch with a real WireGuard tunnel
node scripts/screenshots.js       # these screenshots, in demo mode (also the "Update screenshots" workflow)
```

Every change is built for Intel/AMD and ARM and started for real: every app must answer and be connected, ruTorrent and Deluge must take a torrent, FlareSolverr must open a page, each app must write its own log, the login passwords must change, and the VPN apps must stay offline without a VPN. The Android app is built and every screen photographed. Tagging a version publishes the image and the app, and the GitHub release gets that version's part of the changelog.

The logo is drawn by `docs/logo/make_logo.py`, which also writes the app icons.
