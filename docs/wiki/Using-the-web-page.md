# Using the web page

## Pick a look

Twelve complete designs, each in light and dark with any accent colour. **Appearance → Style**.

| | | |
|---|---|---|
| ![Aurora](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-aurora.png) | ![Cinema](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-cinema.png) | ![Rangoli](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-rangoli.png) |
| **Aurora** (the default): moving light behind frosted cards | **Cinema**: dark and poster-first, menu across the top | **Rangoli**: festive marigold, pink and peacock teal |
| ![Clay](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-clay.png) | ![Pop](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-pop.png) | ![Retro](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-retro.png) |
| **Clay**: soft, puffy pastels | **Pop**: comic-page outlines and bright colours | **Retro**: an 80s video shop |
| ![Dashboard](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-dash.png) | ![Glass](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-glass.png) | ![Arr](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/style-arr.png) |
| **Dashboard**: clean cards, information first | **Glass**: frosted panels over artwork | **Arr**: laid out like Sonarr and Radarr |

**Neon**, **Paper** and **Compact** are there too. **Motion** (Appearance → Motion: *Full*, *Gentle* or *Off*): pages slide in, cards rise as you scroll, buttons ripple, a light follows the pointer, a bar at the top shows while the server answers, *back to top* appears far down a page, and on a phone you can pull down to reload. "Reduce motion" on your device turns it off.

Every page has its own address (`/downloads`, `/library`, `/title/movie/…`, `/settings/alerts`…), so bookmarks and the Back button work. **Ctrl K** (or `/`) opens quick search. On a phone the menu is a bottom bar with **More**.

## Home

What's playing and who is watching, speeds, the server's health and what needs you; then **On the way to your library**, **festival rows** (Diwali, Holi, Navratri, Eid, Christmas, New Year, Republic and Independence Day), **Leaving soon** with **Keep it**, **Better copies** (a better copy downloading now, a telecine or cam whose digital or Blu-ray release is around now; titles already replaced are not listed), **Continue watching** and **Recently added** from Plex, Jellyfin or Emby, **Continue listening** from Audiobookshelf, Radarr's and Sonarr's newest, **Because you watched**, top rated and coming up. **🎲 Surprise me** picks from your library what you haven't watched, by kind, length, mood and family-friendly. Screen time left today and the monthly report (first week) show at the top when they apply. **Customize** chooses what Home shows.

![Festival row](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/festival-row.png)

## Find something

- **Search**: Sonarr and Radarr at once; every result says *Show* or *Movie*. The microphone next to the box is **voice search** (Chrome, Edge, Safari).
- **Discover**: trending, popular and upcoming from TMDB, Trakt and TheTVDB.
- **Library**: shows and movies together or apart, posters or a list, 60 to 1,000 a page, sorted by name, date, year, rating, Rotten Tomatoes, size, most missing or next episode, filtered by status and genre.
- **Title pages**: story, cast, seasons, trailer, **More like this**, **scores** (IMDb, Rotten Tomatoes, Metacritic; with a free OMDb key under Settings → Lists), **where to watch** (your paid services marked, and asked about before downloading one), and for shows **Catch me up**: the last episodes you watched, retold, and which one is next. A title in your library opens its library page, Sonarr/Radarr style, with where each episode is on its way, buttons to open it in Sonarr or Radarr and in Plex, Jellyfin or Emby, and **Play** to watch it right in the web page: a show starts at your next episode, and the player's menu has the sound track and subtitles (the language you pick is kept), quality (1080p, 720p, 480p or Original) and speed. Where you stop is told to Plex or Jellyfin, so you can carry on from it on any device, and **Cast** (Chrome, over https) plays it on a Chromecast.
- **Spoiler-free** (Account): stories and pictures of episodes you haven't watched are hidden until tapped.
- **Actors and directors**: *Known for* and *Complete career*; **Follow** to hear about (or request) their new ones.
- **Watchlist**, **Collections**, **Missing episodes**, **Upcoming** (two weeks or a month calendar), **Gaps in shows** (Wanted) and **Music & books** (Lidarr, Readarr).
- **Trakt, Letterboxd, Refract and AniList** (Settings → Account): watchlists and history kept in step; **Watched elsewhere** brings in Letterboxd's or Netflix's export so suggestions skip what you've seen.

![A show's page with scores and Catch me up](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/show-page.png)

## Cinema

- **Box office**: films newly in cinemas in India or the US, with what they have taken so far (the newest figure from the box-office reports, and TMDB's worldwide takings and budget), the day of their run, and the latest box-office reports. Tap a film to open it (and request it once it is out), a headline to read the article.
- **Film news**: Bollywood, Hollywood, and **Events & awards** (nominations, festivals, premieres, trailer launches) with the films coming to cinemas in the next two weeks. Headlines come from the news sites' own feeds and open on their sites.

The films need a TMDB key (Settings → Lists); the news works without one. If your internet provider blocks TMDB (Jio does), the films can't be read.

![Box office](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/box-office.png)

## Requests

Anyone can ask for a show or movie; admins approve or decline, or let a profile approve itself. A request shows where it really is, from *Requested* through *Downloading* (how far, how long) to *Available*. Each request has a conversation and an estimate of its size; **Request rules** (Settings → Limits) approve the ones that fit by themselves, and **request limits** allow so many movies and shows a week per person.

- **Family voting**: everyone sees what the others asked for (without who) and can press **I want this too**; the most wanted come first and go to the front of qBittorrent's queue.
- **New seasons** (Settings → Users): people who watched a show hear when it gets a new season, and it can be downloaded straight away.
- **Lists you follow** (IMDb, Letterboxd, Trakt), **Report a problem**, **Subtitles** and **Wanted** with **Choose a release**.

## On the way to your library

Every movie, show, season and episode Sonarr and Radarr are busy with, and where it is: **Searching**, **Waiting**, **Downloading** (how far, how long), **Importing**, **Stuck** (with why), **Missing** or **Just arrived**. Its own page in the menu (**On the way**, in the Downloads group), a summary on Home with *See all*, per episode on a show's page, and in the app.

![On the way](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/on-the-way.png)

## Downloads

qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd and NZBGet in one place: pause, resume, force start, remove, categories, tags and **trackers**, files, peers, speed limits and schedules, adding links or `.torrent` files. Ticked downloads show their actions in a bar floating at the bottom.

- **Speed limits per category**, for some hours and days if you like.
- **Removing** asks once: the files, Sonarr/Radarr, blocklist, search for another. Removed files can wait in the **Recycle bin**.
- **Download rules** (Settings), each folded to its name with **Find a setting** at the top: preferred audio language, import finished downloads, speed schedule, seeding rules and goals, slow downloads while someone streams, stop public torrents when done, stuck downloads, disk guard, Recyclarr, ratio keeper, freeleech hunter, tracker log-in reminders, season packs, replace cam copies, leaving soon, space saver, wake and sleep, electricity and streaming services you pay for. See [[Private trackers]] for the tracker ones.
- **RSS** (tap an article for its description and pictures, or the title's poster and plot when the feed has none), **Usenet**, **Indexers**, a **Data plan** counter, and **Trackers**: search every Prowlarr tracker at once, or browse a tracker's own site inside the page.

![Download rules](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/download-rules.png)

## When something breaks

- **Logs**: every app's lines, one at a time or all together in time order; only problems, search, follow, save.
- **Health**: each app's problems (folded per app), stuck downloads, disk space with a fill-up forecast, **What uses the space**, **Fix problems by itself**, **Fix file permissions**, **Duplicate copies**, the **Recycle bin** and **Upgrades**.
- **Alerts** to email, WhatsApp, ntfy, Discord, Telegram, Pushover, Gotify or a webhook, each choosing what it hears about, with quiet hours.

## Running the server

- **Stack** (admins): the [[VPN]] with a leak and speed test, every app with Restart/Stop/Start/Logs, app updates and what changed, logins made for you, outside addresses, Plex linking, Kometa, connections and **Bring in your current setup**.
- **Backups** (Settings → Backup): the whole stack daily or weekly, before every app update, to Google Drive, OneDrive or iCloud Drive; *Put back* for the apps you pick. **Maintenance window** for the heavy jobs.
- **Wake and sleep**, **Electricity** and the **Monthly report** (on the 1st: added, watched, requests, space, ratios, bonus, freeleech, electricity).
- **File Browser** with share links, **Unraid** (array, disks, containers), **Live TV** lists (Settings → Apps) for the app and Jellyfin, and the **Status page** for friends.
- **Settings**: Account (password, PIN, two-step, passkeys, Sign in with Plex, spoiler-free, connected trackers), Appearance, Apps, Lists, Users, Limits, Status page, Alerts, Download rules, Backup, Activity, and the FAQ under Help.

![Monthly report](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/monthly-report.png)
