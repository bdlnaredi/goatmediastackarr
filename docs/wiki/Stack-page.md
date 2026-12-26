# The Stack page

**Server → Stack** (admins): the apps inside GoatMediaStackarr. From top to bottom:

- **Starting up**: while the container starts, the start order step by step (helpers first, then the download apps and Prowlarr, then Sonarr, Radarr and the media servers, then the rest) and what each app is doing.
- **After an update**: ten minutes after an update, every app that worked before is checked again. One that doesn't answer is listed here (and sent to your alert channels) with three ways back:
  - **Restart it**.
  - **Use the previous version**: for the apps that are downloaded separately (Seerr, Bazarr, SABnzbd, Tautulli, ruTorrent, Deluge, NZBGet, Kometa, Wizarr, cross-seed), the version before the newest is kept, and this switches that one app back. It stays there until the app has a version newer than the one that broke, or until you press **Use the newest again**.
  - **Go back to the whole version before**: the line to paste into Unraid (Docker → GoatMediaStackarr → Edit → Repository), and the one to put back later for updates again. Your settings and apps stay as they are.
- **Finish setting up**: the first-start checklist (apps connected, VPN, indexers, usenet).
- **VPN**: on or off, provider, region, your VPN file, **Leak test** and **Speed test**; see [[VPN]].
- **Apps**: each app's health and version, with **Restart**, **Stop**, **Start**, **Logs** and its own page. **Recent updates** says what changed in each.
- **App updates**: which apps have a newer release out, and what it changes.
- **From outside your home**: the addresses Jellyfin, Seerr, Plex, Emby, Wizarr, ruTorrent and Deluge have from outside (a Cloudflare hostname, say), so Open buttons and invite links use them. **Can my friends reach it? → Check now** opens each one the way a friend's phone would (through the VPN when it is on, so from truly outside), checks the right app answers, and says what's wrong in plain words: the tunnel isn't running, the hostname points at the wrong port, Cloudflare Access asks for a sign-in, the address only works at home… It also asks Plex whether its **Remote Access** works. See [[Remote access]].
- **Logins made for you**: the Jellyfin, Emby, Wizarr, qBittorrent, ruTorrent and Deluge logins, with **Show** and **Change** (Sonarr, Radarr, Prowlarr and this page are given the new one too).
- **Plex**: link the built-in Plex to your account with a claim code.
- **Kometa**: which collections and poster badges, the time it runs every night, **Save and run now**, and its log.
- **Connections**: what was connected on the last start, and **Connect the apps again**.
- **Bring in your current setup**: see [[Moving from your current setup]].

![Stack](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/stack.png)
