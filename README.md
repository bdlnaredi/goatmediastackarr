<p align="center"><img src="docs/logo/logo.svg" alt="GoatMediaStackarr logo" width="130"></p>

<h1 align="center">GoatMediaStackarr</h1>

<p align="center"><b>Your whole media server in one container.</b><br>
Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and more, already set up and talking to each other,<br>
behind one web page, one Android app and one login, with a VPN and kill switch for the download apps.</p>

<p align="center">
<a href="https://github.com/bdlnaredi/goatmediastackarr/releases/latest"><img src="https://img.shields.io/github/v/release/bdlnaredi/goatmediastackarr?label=release&color=f5b62a" alt="Latest release"></a>
<a href="https://github.com/bdlnaredi/goatmediastackarr/actions/workflows/ci.yml"><img src="https://github.com/bdlnaredi/goatmediastackarr/actions/workflows/ci.yml/badge.svg" alt="Checks"></a>
<img src="https://img.shields.io/badge/runs%20on-Intel%2FAMD%20%C2%B7%20ARM-3ecf8e" alt="Runs on Intel/AMD and ARM">
<img src="https://img.shields.io/badge/apps-Web%20%C2%B7%20Android%20%C2%B7%20Android%20TV-8b7cf6" alt="Web, Android and Android TV">
<img src="https://img.shields.io/badge/Unraid-Community%20Applications-f15a2c" alt="In Unraid's Community Applications">
</p>

<p align="center"><img src="docs/screenshots/style-aurora.png" alt="Home in the Aurora style" width="900"></p>

<p align="center">
<a href="#install">Install</a> ·
<a href="#try-it-first">Demo</a> ·
<a href="#what-it-does">Features</a> ·
<a href="https://github.com/bdlnaredi/goatmediastackarr/wiki">Wiki</a> ·
<a href="docs/FAQ.md">FAQ</a> ·
<a href="CHANGELOG.md">What's new</a>
</p>

---

A media server usually means a dozen containers, a dozen web pages, a dozen passwords and an evening of copying API keys between them. **GoatMediaStackarr is all of that in one container.** On its first start it gives every app its own keys and passwords, connects each app to the ones it needs, and opens one page where you sign in once. Every start checks those connections again.

## Install

1. In Unraid's **Apps** tab, search for **GoatMediaStackarr** and press **Install** (not on Unraid? use [`docker-compose.yml`](docker-compose.yml)).
2. Start it and give it a few minutes; then open `http://YOUR-SERVER:2806` and make your admin account.
3. Follow the checklist on the Stack page: add indexers, and turn on the VPN if you want one.

Step by step, with every port and setting: **[Installation](https://github.com/bdlnaredi/goatmediastackarr/wiki/Installation)**. Already run Sonarr, Radarr or qBittorrent? **[Bring them in](https://github.com/bdlnaredi/goatmediastackarr/wiki/Moving-from-your-current-setup)**.

## Try it first

```bash
docker run --rm -p 2806:2806 -e DEMO=true ghcr.io/bdlnaredi/goatmediastackarr:latest
```

Open http://localhost:2806 and sign in as **demo** / **demo-mediahub**. Made-up shows, downloads and people; nothing runs and nothing touches your files.

## What it does

Each line links to the wiki page that explains it and its settings.

**Watch and find**
- [**Looks**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Looks-and-motion): twelve complete styles (Aurora, Cinema, Rangoli, Pop, Retro…), light and dark, any accent colour, motion you can turn down.
- [**Home**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Home-page): continue watching, festival rows, **Indian cinema** (Hindi, Tamil, Telugu and more), better copies, *Because you watched*, *Surprise me*.
- [**Finding something**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Finding-something): search and voice search, Discover, a Library with filters (including **sound language**), title pages with IMDb/Rotten Tomatoes/Metacritic scores, where it streams, *Catch me up*, and a **player in the page** with sound and subtitle choice and Cast.
- [**Cinema**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Cinema): **box office** for India and the US, where each film streams or when it comes home, **Get it when it's out**, **Tell me when it streams**, Bollywood and Hollywood news, events and awards, and news about **the stars you follow**.

**Ask and download**
- [**Requests**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Requests): live stages from *Requested* to *Available*, a conversation on each, family voting, request rules and limits, new-season alerts, lists you follow.
- [**Discord server**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Discord-server): a server for your members that runs by itself: invites to Plex by role (Membarr), `/request`, `/report`, `/status`, new arrivals and outages posted, channels made by the bot.
- [**Downloads**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Downloads): *On the way to your library*, and every torrent and Usenet app in one list, with speed limits per category, RSS, indexers and tracker search.
- [**Download rules**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Download-rules): preferred audio language, stuck downloads, disk guard, season packs, replace cam copies, wake and sleep, electricity…
- [**Private trackers**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Private-trackers): seeding goals per tracker with each one's bonus rules, ratio keeper, freeleech hunter, log-in reminders, cross-seed.

**Run it**
- [**The Stack page**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Stack-page): every built-in app with restart and logs, the start order, **a check after every update with a way back**, **Can my friends reach it?**, logins, Kometa.
- [**Apps inside**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Apps): ten on from the start, nineteen more to switch on (Plex, Tautulli, Emby, ruTorrent, Deluge, Transmission, NZBGet, FlareSolverr, Byparr, Kometa, Wizarr, Membarr, Tunarr, Lingarr, SuggestArr, Posterr, Unpackerr, cross-seed, autobrr), each downloaded only when you turn it on.
- [**VPN**](https://github.com/bdlnaredi/goatmediastackarr/wiki/VPN): only the download apps use it, with a kill switch; PIA built in or any WireGuard/OpenVPN file; TMDB through it when your provider blocks TMDB.
- [**Space and housekeeping**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Space-and-housekeeping): leaving soon with *Keep it*, space saver (H.265), recycle bin, duplicates.
- [**Logs, health and alerts**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Logs-health-and-alerts): every app's logs together, a health page that fixes what it can, alerts to WhatsApp, Telegram, Discord, email and more.
- [**Settings**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Settings): every section explained, from your account to backups.
- [**Updates and backups**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Updates-and-backups) · [**Remote access**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Remote-access) · [**Folders and settings**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Folders-and-settings) · [**Troubleshooting**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Troubleshooting)

**For everyone in the house**
- [**Your people**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Your-people): invite links and guest passes, kids profiles with Indian (CBFC) and US ratings, bedtime, daily screen time, **watch time per person** with a weekly summary, *Who's watching?* on shared screens.
- [**Android app**](https://github.com/bdlnaredi/goatmediastackarr/wiki/Android-app): a native app for phones and Android TV with its own player, Cinema, offline saving, Live TV, widgets and notifications. Download `goatmediastackarr.apk` from the [latest release](https://github.com/bdlnaredi/goatmediastackarr/releases/latest).

| | | |
|---|---|---|
| ![Box office](docs/screenshots/box-office.png) | ![On the way to your library](docs/screenshots/on-the-way.png) | ![Ratio keeper](docs/screenshots/ratio-keeper.png) |
| **Box office** | **On the way** | **Ratio keeper** |

## Safe by design

- The apps listen only inside the container; you reach them through GoatMediaStackarr, signed in. Their own pages are for admins only.
- Passwords, two-step codes, passkeys, Sign in with Plex and a PIN per device. Every action is checked on the server, not only hidden in the page.
- Nothing is deleted by surprise: removed files wait in the recycle bin, and space rules warn days ahead.
- The image is rebuilt every week with the newest release of every app, scanned with Trivy, and published only when every check passes.

## Licenses

GoatMediaStackarr is GPL-3.0-or-later. It runs each app's official release unchanged, under that app's own license (see [THIRD_PARTY.md](THIRD_PARTY.md)). Sonarr, Radarr, Jellyfin and the other names belong to their projects; GoatMediaStackarr isn't affiliated with or endorsed by them. The web page grew out of [MediaHub](https://github.com/bdlnaredi/mediahub).

## Development

```
cd ui && npm test                 # the web page and its server, against pretend apps
node --test test/*.test.js        # settings, wiring, app packs and the control service
sudo bash test/vpn-killswitch.sh  # the kill switch, in real network namespaces
node scripts/screenshots.js       # the screenshots, in demo mode
```

Every change is built for Intel/AMD and ARM and started for real; the Android app is built and every screen photographed. Tagging a version publishes the image and the app.
