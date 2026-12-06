# Remote access

GoatMediaStackarr's own page (port 2806) is the way in to everything except the apps with ports of their own: Jellyfin (8096), Seerr (5055), Plex (32400), ruTorrent (8090), Deluge (8112), Emby (8097), Audiobookshelf (13378) and Wizarr (5690). The other apps' pages are at `/engines/<app>/` (Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Tautulli, autobrr, Transmission, NZBGet), for admins, signed in through GoatMediaStackarr.

## Tailscale
With the Unraid Tailscale plugin, use `http://<unraid's tailscale name>:2806` in the browser and the app; the other ports work as they are. The best way to watch Jellyfin or Emby away from home.

## Cloudflare Tunnel
Point a hostname such as `goat.example.com` at port 2806, and give Jellyfin, Seerr (and Emby, Audiobookshelf, Wizarr, ruTorrent or Deluge if you use them) their own hostnames. Enter those on the Stack page under **From outside your home**, so every Open button and invite link uses them. Cloudflare's terms don't allow streaming lots of video through a free tunnel.

## Phone apps for the *arr apps
nzb360, LunaSea, Ruddarr and similar: use `https://goat.example.com/engines/sonarr` (or `/engines/radarr`…) with that app's API key from its Settings → General. For qBittorrent apps, `https://goat.example.com/engines/qbittorrent` with the qBittorrent login from the Stack page.

## The Android app
Settings → Server holds two addresses: the one at home and the one outside. The app uses the home one on your Wi-Fi and the outside one anywhere else, by itself.

## Plex from outside
Plex inside Docker only knows the container's address, so GoatMediaStackarr tells Plex your server's real address and home network (when they're empty, or still what it set). Remote viewers then connect directly instead of through Plex's relay. Anything you set yourself in Plex stays.
