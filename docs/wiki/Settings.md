# Settings

Each section of **Settings**, and what is in it. Sections marked *admins* are only there for admins.

## You

- **Account**: your password, **Recovery email**, **two-step sign-in** (and recovery codes), **Passkeys**, **Sign in with Plex**, your PIN for shared screens, **Spoiler-free**, **Player languages** (the sound and subtitles to start with), **Phone messages for you**, **Notifications on this device**, **Trakt, Letterboxd, Refract and AniList**, **Watched elsewhere**, signed-in devices, and *Install as an app*.
- **Appearance**: style, theme, accent colour, running light, motion, menu and language; see [[Looks and motion]].

## Server (admins)

- **Apps**: the apps GoatMediaStackarr talks to: the built-in ones, and any you run elsewhere (Sonarr, Radarr, Lidarr, Readarr, Prowlarr, Jackett, qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd, NZBGet, Bazarr, Seerr, Plex, Jellyfin, Emby, Tautulli, Wizarr, Unraid), each with **Test connection**. **Live TV** channel lists (M3U, with an optional guide) are here too.
- **Discover lists**: the keys for TMDB (Discover, Box office, Indian cinema, title pages; the short API key or the long Read Access Token), Trakt, TheTVDB and OMDb (IMDb, Rotten Tomatoes and Metacritic scores).
- **Users**: profiles and what each can see and do, invite links and guest passes, kids profiles (age, bedtime, daily screen time), request limits, **Shared screens, festivals and new seasons**, and **Sign in with Plex** for everyone. See [[Your people]].
- **Limits**:
  - **Streaming default**: how much each person may stream in a month (100 GB unless you change it; admins are never limited), counting only streams from outside the home if you like.
  - **Watch time**: how long each person watched each day for the last two weeks (Plex, Jellyfin, Emby and the player here), today against their daily limit. With kids profiles, *every Sunday evening, send the kids' screen time of the week* to the alert channels that have **Weekly screen time of the kids** ticked (WhatsApp, Telegram, email…), and **Send one now**.
  - **Request rules**: requests that fit are approved by themselves; see [[Requests]].
  - **Who is using what**: each person's streaming this month and the space their requests take, with their own limits.

## Care (admins)

- **Alerts**: channels, what each hears about, quiet hours, the weekly newsletter, **Chat apps** and **Requests from Telegram and Discord**; see [[Logs, health and alerts|Logs health and alerts]].
- **Status page**: `/status` for friends, open without signing in, with what it shows and a message from you.
- **Download rules**: see [[Download rules]].
- **Backup**: **Automatic backups** of the whole stack, **Copy backups to the cloud** (Google Drive, OneDrive, iCloud Drive) and **Restore**; see [[Updates and backups]].
- **Activity**: who did what, and when.

## Help

- **FAQ**: answers to common questions, also [here](https://github.com/bdlnaredi/goatmediastackarr/blob/main/docs/FAQ.md).
- **About**: your version and where you are connected.
