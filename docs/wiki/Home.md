<p align="center"><img src="https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/logo/logo.svg" alt="GoatMediaStackarr" width="120"></p>

# GoatMediaStackarr

**Your whole media server in one container.** Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and File Browser come already set up and talking to each other. Plex, Tautulli, Emby, ruTorrent, Deluge, Transmission, NZBGet, FlareSolverr, Byparr, Kometa, Wizarr, Unpackerr, cross-seed and autobrr are there when you switch them on. All of it sits behind one web page, one Android app and one login, with a VPN and kill switch for the download apps.

![Home in the Aurora style](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-aurora.png)

## Why

A media server usually means a dozen containers, a dozen web pages, a dozen passwords and an evening of copying API keys between them, then a VPN container, a request app and a phone app on top. On its first start GoatMediaStackarr gives every app its own keys and passwords, connects each app to the ones it needs, and opens one page where you sign in once. Every start checks those connections again, so a restored backup with an old key still works.

## Where to start

| | |
|---|---|
| **New here?** | [Try the demo](Installation#try-it-first-demo), then [[Installation]] |
| **Which apps are inside, and how to turn them on** | [[Apps]] |
| **Using the web page** | [[Looks and motion]] · [[Home page]] · [[Finding something]] · [[Cinema]] · [[Requests]] · [[Discord server]] · [[Downloads]] |
| **Running the server** | [[Stack page]] · [[Settings]] · [[Download rules]] · [[Space and housekeeping]] · [[Logs, health and alerts|Logs health and alerts]] |
| **Private trackers, seeding and ratio** | [[Private trackers]] |
| **Family and friends** | [[Your people]] |
| **Phone and TV** | [[Android app]] |
| **The VPN, and reaching it from outside** | [[VPN]] · [[Remote access]] |
| **Already run Sonarr, Radarr…?** | [[Moving from your current setup]] |
| **Folders, settings, backups and updates** | [[Folders and settings]] · [[Updates and backups]] |
| **Something wrong?** | [[Troubleshooting]] · [FAQ](https://github.com/bdlnaredi/goatmediastackarr/blob/main/docs/FAQ.md) |

## What it does

- **Watch**: Home with festival rows, *Surprise me* and *Because you watched*; every title with IMDb, Rotten Tomatoes and Metacritic scores, where it streams, and *Catch me up* for shows; spoiler-free mode and voice search.
- **Cinema**: box office for India and the US, where each film streams and when it comes home, Bollywood and Hollywood news, and news about the stars you follow.
- **Ask**: requests that show where they really are, family voting, limits per person, and new-season alerts.
- **Follow**: *On the way to your library* shows every movie, show and episode as searching, downloading, importing, stuck, missing or just arrived.
- **Download**: every torrent and Usenet app in one list, speed limits per category and hour, a VPN with kill switch.
- **Private trackers**: seeding goals per tracker with each tracker's bonus rules, a ratio keeper, a freeleech hunter and log-in reminders.
- **Look after it**: every app's logs together, a health page that fixes what it can, disk guard, space saver, leaving soon, recycle bin, backups to the cloud, wake and sleep, electricity and a monthly report.
- **Family**: invite links and guest passes, kids profiles with Indian (CBFC) and US ratings, bedtime, daily screen time, watch time per person and *Who's watching?* on shared screens.
- **Everywhere**: an installable web page and a native Android and Android TV app with its own player, offline saving, Live TV, widgets and notifications.
- **Twelve looks** (Aurora, Cinema, Rangoli, Clay, Pop, Retro, Dashboard, Glass, Arr, Neon, Paper, Compact), light and dark, with motion you can turn down or off.

## In short

- **One login** for everything: the apps' own pages open through GoatMediaStackarr at `/engines/<app>/`, for admins.
- **Private by default:** the apps listen only inside the container, and every action is checked on the server.
- **Intel/AMD and 64-bit ARM**, one image name: `ghcr.io/bdlnaredi/goatmediastackarr:latest`, in Unraid's Community Applications.
- **Rebuilt every week** with the newest release of every app, published only when every check passes; updates download only what changed.

GoatMediaStackarr is GPL-3.0-or-later and runs each app's official release unchanged, under that app's own license. It is not affiliated with Sonarr, Radarr, Jellyfin, Plex or any of the other projects.
