# Installation

## Try it first (demo)

Demo mode starts only GoatMediaStackarr's web page, filled with made-up shows, movies, downloads and people. No apps run, nothing is downloaded, nothing touches your files. On any computer with Docker:

```bash
docker run --rm -p 2806:2806 -e DEMO=true ghcr.io/bdlnaredi/goatmediastackarr:latest
```

Open http://localhost:2806 (on Unraid `http://<server-ip>:2806`) and sign in as **demo**, password **demo-mediahub**. Ctrl+C stops it and everything is gone. Port 2806 taken? Use `-p 2900:2806` and open port 2900.

## Install on Unraid

About ten minutes, most of it waiting.

1. **Add the container**: in Unraid's **Apps** tab (Community Applications) search for **GoatMediaStackarr** and press **Install**. The template there is kept the same as [`unraid/goatmediastackarr.xml`](https://github.com/bdlnaredi/goatmediastackarr/blob/main/unraid/goatmediastackarr.xml). Or add it by hand:

   | Setting | Value |
   |---|---|
   | Repository | `ghcr.io/bdlnaredi/goatmediastackarr:latest` |
   | `/config` | `/mnt/user/appdata/goatmediastackarr` (every app's settings: back this up) |
   | `/media` | `/mnt/user/media` (your library) |
   | `/downloads` | `/mnt/user/downloads` (torrents and usenet) |
   | Extra parameters | `--cap-add=NET_ADMIN --device=/dev/net/tun --sysctl net.ipv4.conf.all.src_valid_mark=1 --sysctl net.ipv4.conf.all.rp_filter=2` |

2. **Map the ports** you need (see the table below).
3. **Start it** and give it a few minutes: the first start sets up and connects every app.
4. **Open `http://YOUR-SERVER:2806`** and make your admin account. You land on the **Stack** page and its setup checklist.
5. **Add indexers** (the Indexers page, or Prowlarr's own page) and your news server under **Usenet** if you use usenet.
6. **Turn on the [[VPN]]** if you want one.

![First start: the setup checklist](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/stack-setup.png)

Keep App data on a cache drive or SSD with room to grow. The image is about 2.5 GB; Jellyfin will not start with less than 2 GB free in App data, and FlareSolverr or Byparr need about 1.5 GB each when turned on.

## Ports

| Port | What | When |
|---|---|---|
| 2806 | GoatMediaStackarr (the way in to everything else) | always |
| 8096 | Jellyfin | Jellyfin on (default) |
| 5055 | Seerr's own request page | Seerr on (default) |
| 32400 | Plex | Plex on |
| 8090 | ruTorrent | ruTorrent on |
| 8112 | Deluge | Deluge on |
| 8097 | Emby | Emby on |
| 13378 | Audiobookshelf (and its phone app) | Audiobookshelf on |
| 5690 | Wizarr's invite pages | Wizarr on |
| 50413 tcp/udp | qBittorrent's torrent port (with the VPN off) | optional |
| 50414, 50415, 50416 | ruTorrent's, Deluge's and Transmission's torrent ports | optional |

Transmission, NZBGet and the other apps without a port of their own open through GoatMediaStackarr (Stack page).

## Not on Unraid

Use [`docker-compose.yml`](https://github.com/bdlnaredi/goatmediastackarr/blob/main/docker-compose.yml). Each app is switched with `GOAT_APP_<NAME>=true` or `false` (see [[Apps]]).

## What happens on the first start

- Every app gets its own API key and, where it needs one, a login (they are listed on the Stack page under *Logins made for you*).
- Sonarr, Radarr and Lidarr get their library folders and the download clients; Prowlarr sends its indexers to all three; Bazarr is linked to Sonarr and Radarr.
- Jellyfin (and Emby, Plex, Audiobookshelf when on) get their libraries.
- Seerr signs in through Jellyfin or Plex and sends requests to Sonarr and Radarr.
- The Stack page's *Connections* shows each step. *Connect the apps again* is safe any time; anything that failed is retried at the next start.
