# Download rules

**Settings → Download rules** (admins). Every rule is folded to its name; **Find a setting** at the top opens the one you type. Each is off until you turn it on, unless it says otherwise.

| Rule | What it does |
|---|---|
| **Preferred audio language** | The sound languages you want, in order (Hindi, then English, say). Set up in Radarr and Sonarr as custom formats, and marked in *Choose a release* |
| **Import finished downloads** | Downloads Sonarr and Radarr didn't grab themselves are matched and imported; unclear ones wait for you to say what they are |
| **Speed schedule** | qBittorrent's alternative (slower) speed limits at set hours; the limits themselves are set on Downloads |
| **Slow downloads while someone streams** | qBittorrent's alternative (slower) speed while someone watches on Plex or Jellyfin, the normal speed again when they stop |
| **Seeding rules** | For public trackers: stop or remove a torrent as soon as it finishes, or after a ratio or some days |
| **Seeding goals per tracker** | Each private tracker's own ratio or hours, with its bonus rules; see [[Private trackers]] |
| **Stop public torrents when done** | Public torrents stop seeding once imported |
| **Stuck downloads** | Downloads that haven't moved for a while (or that the tracker removed) are removed, blocked and searched again |
| **Disk guard** | Downloads pause when a disk gets nearly full, and carry on when there is room again |
| **Season packs** | A finished season with several episodes missing is searched as a whole season |
| **Replace cam copies** | A cam or telesync copy is swapped for a proper one on release day; people who could watch it hear why it's gone for now |
| **Recyclarr** | Sonarr's and Radarr's quality sizes and profiles kept to the TRaSH Guides |
| **Ratio keeper**, **Freeleech hunter**, **Tracker log-in reminders** | See [[Private trackers]] |
| **Space rules (leaving soon)** and **Space saver** | See [[Space and housekeeping]] |
| **Wake and sleep the server** | The server sleeps in chosen hours when nothing is going on, and wakes by itself (or from the app) |
| **Electricity** | Your server's watts busy, idle and asleep, and your unit price: what it costs a month, in the monthly report |
| **Streaming services you pay for** | Ticked services are marked on title pages, and asking for a title already on one asks first |
| **Maintenance window** | Backups, library scans, the duplicate scan and the season-pack search run together in a quiet hour, never while someone watches |

![Download rules](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/download-rules.png)
