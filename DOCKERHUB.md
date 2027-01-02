<p align="center"><img src="https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/logo/logo.svg" alt="GoatMediaStackarr logo" width="150"></p>

# GoatMediaStackarr

**Your whole media server in one container.**

Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and File Browser, already set up and talking to each other, plus Plex, Tautulli, FlareSolverr, ruTorrent, Deluge, Transmission, NZBGet, Emby, Kometa, Wizarr, Membarr, Tunarr, Lingarr, SuggestArr, Posterr, Unpackerr, cross-seed and autobrr when you switch them on. All behind one web page, one Android app and one login, with a VPN and kill switch for the download apps.

![The dashboard](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-cinema.png)

Full guide, screenshots and the Android app: **https://github.com/bdlnaredi/goatmediastackarr**

## Quick start

```yaml
services:
  goatmediastackarr:
    image: bdlnaredi/goatmediastackarr:latest   # same image: ghcr.io/bdlnaredi/goatmediastackarr
    container_name: goatmediastackarr
    restart: unless-stopped
    cap_add: [NET_ADMIN]
    devices: ["/dev/net/tun"]
    sysctls:
      - net.ipv4.conf.all.src_valid_mark=1
      - net.ipv4.conf.all.rp_filter=2
    ports:
      - "2806:2806"   # GoatMediaStackarr
      - "8096:8096"   # Jellyfin
      - "5055:5055"   # Seerr
    volumes:
      - ./config:/config        # every app's settings: back this up
      - /path/to/media:/media
      - /path/to/downloads:/downloads
```

Then open `http://YOUR-SERVER:2806` and make your admin account. The first start takes a few minutes while every app is set up and connected.

On Unraid, use the template from the repository (`unraid/goatmediastackarr.xml`).

## Tags

| Tag | What it is |
|---|---|
| `latest` | Newest release (or weekly rebuild) |
| `X.Y.Z`, `X.Y` | A specific release |
| `weekly` | Rebuilt every week with the newest version of each app |

Works on Intel/AMD (amd64) and ARM (arm64). The image is about 2.5 GB.
