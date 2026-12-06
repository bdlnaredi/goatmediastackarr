<p align="center"><img src="https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/logo/logo.svg" alt="GoatMediaStackarr" width="120"></p>

# GoatMediaStackarr

**Your whole media server in one container.** Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and File Browser come already set up and talking to each other. Plex, Tautulli, FlareSolverr, Byparr, ruTorrent, Deluge, Transmission, NZBGet, Emby, Audiobookshelf, Kometa, Wizarr, Unpackerr, cross-seed and autobrr are there when you switch them on. All of it sits behind one web page, one Android app and one login, with a VPN and kill switch for the download apps.

![The dashboard](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-cinema.png)

## Why

A media server usually means a dozen containers, a dozen web pages, a dozen passwords and an evening of copying API keys between them, then a VPN container, a request app and a phone app on top. On its first start GoatMediaStackarr gives every app its own keys and passwords, connects each app to the ones it needs, and opens one page where you sign in once. Every start checks those connections again, so a restored backup with an old key still works.

## Where to start

| | |
|---|---|
| **New here?** | [Try the demo](Installation#try-it-first-demo), then [[Installation]] |
| **Which apps are inside, and how to turn them on** | [[Apps]] |
| **What the web page can do** | [[Using the web page]] |
| **Family and friends** | [[Your people]] |
| **Phone and TV** | [[Android app]] |
| **The VPN** | [[VPN]] |
| **Reaching it from outside your home** | [[Remote access]] |
| **Already run Sonarr, Radarr…?** | [[Moving from your current setup]] |
| **Folders, settings, backups and updates** | [[Folders and settings]] · [[Updates and backups]] |
| **Something wrong?** | [[Troubleshooting]] · [FAQ](https://github.com/bdlnaredi/goatmediastackarr/blob/main/docs/FAQ.md) |

## In short

- **One login** for everything: the apps' own pages open through GoatMediaStackarr at `/engines/<app>/`, for admins.
- **Private by default:** the apps listen only inside the container.
- **Intel/AMD and 64-bit ARM**, one image name: `ghcr.io/bdlnaredi/goatmediastackarr:latest`.
- **Rebuilt every week** with the newest release of every app, published only when every check passes.
- **Four looks** (Cinema, Dashboard, Glass, Compact), light and dark, on a computer or a phone.
- **A native Android app** (and Android TV) with widgets, notifications, offline viewing and its own player.

GoatMediaStackarr is GPL-3.0-or-later and runs each app's official release unchanged, under that app's own license. It is not affiliated with Sonarr, Radarr, Jellyfin, Plex or any of the other projects.
