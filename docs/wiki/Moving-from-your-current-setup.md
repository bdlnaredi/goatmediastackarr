# Moving from your current setup

## Bring it in
On the Stack page, **Bring in your current setup** copies shows, movies, artists and Prowlarr indexers from the Sonarr, Radarr, Lidarr or Prowlarr you use now:

1. Enter its address and API key, press **Check**.
2. Say where each old folder is inside GoatMediaStackarr (for example `/tv` → `/media/tv`).
3. Press **Bring in**.

- Each item keeps its monitored state, seasons, quality profile and tags. Nothing is searched or downloaded.
- With *Also bring in your settings* (on by default) your quality profiles, custom formats, delay and release profiles and file naming come first.
- Your old apps are only read from. Running it again adds only what's new. History and download clients aren't copied; indexers with a password or cookie may need it again.
- Don't run the old apps on the same media folder afterwards: both would download, rename and upgrade the same files. Stop the old containers once you're happy.

## Or keep them
Keep your apps where they are and add them under **Settings → Apps**. GoatMediaStackarr works with apps it didn't start too: Sonarr, Radarr, Lidarr, Readarr, Prowlarr, Jackett, qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd, NZBGet, Bazarr, Seerr, Plex, Jellyfin, Emby, Tautulli, Audiobookshelf, Wizarr and Unraid. A torrent app added this way has **Use in Sonarr/Radarr**, which adds it to them as a download client.

## Plex instead of Jellyfin
Add your Plex under Settings → Apps (or run the built-in one) and set *App: Jellyfin* to false if you don't want it.
