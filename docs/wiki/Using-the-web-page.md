# Using the web page

## Pick a look

Four complete designs, each in light and dark with any accent colour: **Cinema** (the default, dark and poster-first, menu across the top), **Dashboard** (clean cards, information first), **Glass** (frosted panels over artwork) and **Compact** (flat and tight). **Appearance → Style**.

| | |
|---|---|
| ![Cinema](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-cinema.png) | ![Dashboard](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-dash.png) |
| ![Glass](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-glass.png) | ![Compact](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-compact.png) |

Every page has its own address (`/downloads`, `/library`, `/settings/alerts`…), so bookmarks and the Back button work. **Ctrl K** (or `/`) opens quick search. On a phone the menu is a bottom bar with **More**.

## Home

What's playing and who is watching, speeds, the server's health and what needs you; then a poster wall, featured titles, **Continue watching** and **Recently added** from Plex, Jellyfin or Emby, **Continue listening** from Audiobookshelf, Radarr's and Sonarr's newest, top rated and coming up. **Customize** chooses what it shows and in which order. **🎲 Surprise me** picks something from your library you haven't watched, leaning to what you usually like, with what kind, how long, mood and family-friendly.

## Find something

- **Add** searches Sonarr and Radarr at once: every result says *Show* or *Movie*, and **All / Shows / Movies** narrows them. The list beside the box searches only shows, only movies or one app.
- **Discover**: trending, popular and upcoming from TMDB, Trakt and TheTVDB.
- **Ratio keeper** (Settings → Download rules): each private tracker's ratio, with advice (download freely, prefer freeleech, freeleech only), tracker search results marked good or to avoid for your ratio, and (if you choose) Prowlarr set per tracker: freeleech only when a ratio is close to its minimum, and a higher priority for healthy trackers.
- **Freeleech hunter**, **tracker log-in reminders** and **electricity** (Settings → Download rules): what is wanted is looked for during a tracker's freeleech, reminders before a tracker turns off an unused account, and what the server costs a month.
- **Where to watch**: title pages show the streaming services a title is on; tick the ones you pay for and it asks before downloading one of those.
- **Daily screen time** (Users) for a profile, **WhatsApp alerts** (Alerts), and the **monthly report** (Account, and Home in the first week).
- **Scores** (IMDb, Rotten Tomatoes, Metacritic) and **Catch me up** on title pages, **spoiler-free** mode (Account), **festival rows** on Home, **Switch profile** (menu, once turned on in Users), **new-season alerts** (Users), **voice search** (the microphone by the search box) and **AniList** (Account).
- **Gaps in shows** (Wanted): episodes missing between ones you have, or seasons that stop early; search for them at once or every night.
- **Leaving soon** (Settings → Download rules, off by default): space rules that remove what was watched long ago, with days of warning on Home and a **Keep it** button for everyone.
- **Live TV** (Settings → Apps): add channel lists (M3U); they play in the Android app and are added to Jellyfin.
- **Wake and sleep** (Settings → Download rules): the server sleeps in chosen hours when nothing is going on and wakes by itself in the morning (through SSH; add the key it shows once). The app can wake it over Wi-Fi.
- **Guest passes and request limits** (Users, and invites): a person's access can end by itself, and requests can be limited per week for movies and shows separately.
- **Follow** an actor or director on their page: you hear when they have a new film or show, and it can be asked for by itself.
- **Watched elsewhere** (Settings → Account): bring in Letterboxd's or Netflix's export file, or your Trakt or Refract history, so Surprise me and For you know what you've seen.
- **Refract** (Settings → Account): connect your [Refract](https://getrefract.app) tracker with a personal key. Your Refract history counts as watched here, and what you finish in Plex, Jellyfin, Emby or the app goes to Refract (once a day, and straight away from the app's player).
- **Library**: shows and movies together by default, with **All / Shows / Movies** and counts beside the search, posters or a list, and filters. Pick one app from the list to see only that library. **Select** works across both apps.
- **Every title has its own page**: story, cast, seasons, trailer and **More like this**. One in your library opens its library page, Sonarr/Radarr style: **Refresh**, the quality profile (change it in place), network or studio, IMDb/TMDB/TVDB/Trakt/Sonarr/Radarr links, seasons and episodes with **search for this episode** right there.
- **Actors**: their filmography, the whole career or what they are known for.
- **Watchlist**, **Collections**, **Missing episodes**, **Upcoming** (two weeks or a month calendar), **Music & books** (Lidarr, Readarr), and **Trakt / Letterboxd** syncing under Settings → Account.

![A title's page](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/title.png)

## Requests

Anyone can ask for a show or movie; admins approve or decline, or let a profile approve itself. A request shows where it really is, from *Requested* through *Downloading* (how far, how long) to *Available*. Each request has a conversation, an estimate of its size, and **Request rules** (Settings → Limits) approve the ones that fit by themselves. **Report a problem** with any library title.

**Family voting**: everyone sees what the others asked for (without who asked) under *Asked for by others*, and can press **I want this too**. Asking for something someone already asked for counts as a vote. The most wanted come first, their downloads go to the front of qBittorrent's queue, and everyone who voted hears when it's ready. Admins can switch voting off, or have a request approved by itself once 2–10 people want it. **Wanted** lists what Sonarr and Radarr are still looking for, with **Choose a release**.

## Downloads

qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd and NZBGet in one place: pause, resume, force start, remove, categories and tags, files, trackers, peers, speed limits and schedules, adding links or `.torrent` files. Ticking downloads shows their actions in a bar floating at the bottom, so the list never moves.

- **Speed limits per category**, for some hours and days if you like.
- **Import finished downloads** that Sonarr and Radarr didn't grab themselves (Settings → Download rules).
- **Season packs**, **Replace cam copies** and **Lists you follow** (IMDb, Letterboxd, Trakt) under Download rules and Watchlist.
- **Ratio and seeding** per tracker, with a warning before a hit and run.
- **RSS**: qBittorrent's feeds and rules; tick several articles and download them at once.
- **Usenet**: the queue, history and news servers.
- **Trackers**: search every Prowlarr tracker at once, or browse a tracker's own site right inside the page.
- **Remove downloads** asks what to do with the files and with Sonarr/Radarr (blocklist, search for another); removed files can wait in the **Recycle bin**.

## When something breaks

- **Logs**: every app's lines, one at a time or all together in time order; show only problems, search, follow, save.
- **Health**: each app's problems (folded per app; open the ones you want), stuck downloads, disk space with a fill-up forecast, **What uses the space** (each library's size, the 25 biggest titles, what came in over the last 30 days and what each person asked for), **Fix problems by itself**, **Duplicate copies**, the **Recycle bin** (7 days by default) and **Upgrades**.
- **Alerts** to email, ntfy, Discord, Telegram, Pushover, Gotify or a webhook, each choosing what it hears about, with quiet hours.

## Running the server

- **Stack** (admins): the [[VPN]], every app with Restart/Stop/Start/Logs, app updates and what changed, logins made for you, outside addresses, Plex linking, Kometa, connections and **Bring in your current setup**.
- **File Browser**: your folders in the browser, with share links.
- **Unraid**: the array, disks and containers, if you add your Unraid server.
- **Space saver** (Settings → Download rules): big video files re-encoded to H.265 at night, which takes about half the space.
- **Settings**: Account (password, PIN, two-step, passkeys, Sign in with Plex), Appearance, Apps, Lists, Users, Limits, Status page, Alerts, Download rules, Backup, Activity.
