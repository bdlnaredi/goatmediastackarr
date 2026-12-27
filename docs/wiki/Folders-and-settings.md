# Folders and settings

## Folders

```
/media/tv            TV shows (Sonarr; Jellyfin, Emby and Plex "TV Shows")
/media/movies        Movies (Radarr; "Movies")
/media/music         Music (Lidarr; "Music")
/downloads/torrents  qBittorrent, ruTorrent, Deluge and Transmission
/downloads/usenet    SABnzbd and NZBGet
```

**One share for everything** makes finished downloads move into the library instantly (hardlinks) instead of being copied: map `/data` to `/mnt/user/data` and set `MEDIA_DIR=/data/media` and `DOWNLOADS_DIR=/data/downloads`. Existing files are never re-owned or moved.

## What's in App data

`appdata/goatmediastackarr/` holds each app's own folder, and:

| | |
|---|---|
| `goat/secrets.json` | the keys and passwords made on first start |
| `goat/wired.json` | what was connected on the last start |
| `goat/settings.json` | settings changed on the Stack page (they win over the template) |
| `ui/` | GoatMediaStackarr's accounts and settings |
| `vpn/` | your VPN file |
| `logs/<app>/` | each app's own log (about 3 MB each) |
| `kometa/config.yml` | Kometa's settings, written from the Stack page |
| `membarr/` | Membarr's settings (`config.ini`), bot token and the list of who it invited (`app.db`) |

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `PUID` / `PGID` | `99` / `100` | User and group that own the files (Unraid's nobody/users) |
| `TZ` | `Etc/UTC` | Time zone |
| `UMASK` | `002` | New files are group-writable |
| `GOAT_APP_<NAME>` | see [[Apps]] | `true` runs the app, `false` leaves it out |
| `GOAT_ENGINES` | *(empty)* | The older list of apps to run; a list of your own decides over the switches |
| `GOAT_FILEBROWSER` | `true` | File Browser on or off |
| `GOAT_APP_LOGS` | `true` | Each app keeps its own log for the Logs page |
| `GOAT_START_WAIT` | `180` | Seconds an app waits for the apps that start before it ([[Apps]]: the order they start in); `0` starts them all at once |
| `GOAT_LOW_MEMORY` | `true` | The apps hold on to less memory |
| `GOAT_DNS` | *(automatic)* | DNS servers for the apps, like `1.1.1.1,8.8.8.8`; `off` leaves DNS alone |
| `TMDB_VPN` | `true` | With the VPN on, GoatMediaStackarr and Seerr reach TMDB through it ([[VPN]]) |
| `KOMETA_VPN` | `true` | With the VPN on, Kometa reaches the internet through it |
| `TORRENT_PORT` | `50413` | qBittorrent's incoming port |
| `TRANSMISSION_PORT` | `50416` | Transmission's incoming port |
| `PLEX_CLAIM` | | Links the built-in Plex to your account (start within 4 minutes) |
| `PLEX_UPDATE` / `EMBY_UPDATE` | `true` | `false` keeps the installed Plex / Emby |
| `PLEX_URL`, `PLEX_TOKEN` | | Your own Plex outside the container (for Tautulli and Seerr) |
| `SEERR_MEDIA_SERVER` | | `plex` or `jellyfin`, when both run |
| `UNPACKERR_PROTOCOLS` | `torrent` | `torrent,usenet` to unpack usenet downloads too |
| `CROSSSEED_RSS_CADENCE`, `CROSSSEED_SEARCH_CADENCE`, `CROSSSEED_EXCLUDE_OLDER` | | How often cross-seed looks |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | | Your own Google app, for one-tap Google Drive backups |

VPN settings are on the [[VPN]] page.
