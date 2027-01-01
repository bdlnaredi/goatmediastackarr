# Download rules

**Settings → Download rules** (admins). Every rule is folded to its name; **Find a setting** at the top opens the one you type. Each is off until you turn it on, unless it says otherwise.

| Rule | What it does |
|---|---|
| **Preferred audio language** | A switch, on by default: everything is downloaded in its **original language** (a Korean film in Korean, a Hindi film in Hindi), and a copy with only a dubbed track is never taken. **Also want these languages** (Hindi, say): a copy with the original *and* them is wanted, **dual audio** for one, **multi audio** for two or more (an English film → English + Hindi). Choose whether to take the original-language copy now and swap it when a dual-audio one turns up, or to **wait** until one exists. Set up in every Radarr and Sonarr as custom formats named *Sound: …*, and *Choose a release* marks each copy: ★ every language, *only* the original alone, *Dubbed only* |
| **Import failure alerts** | When Sonarr or Radarr can't import a finished download you get an alert with their reason. Tick the download categories that should send one (`movies`, `tv`…, and *No category, and Usenet*); the others never do. None ticked: every category |
| **Speed schedule** | qBittorrent's alternative (slower) speed limits at set hours; the limits themselves are set on Downloads |
| **Slow downloads while someone streams** | qBittorrent's alternative (slower) speed while someone watches on Plex or Jellyfin, the normal speed again when they stop |
| **Seeding rules** | For a qBittorrent category (or *Every torrent*): when a finished torrent has reached a **ratio**, seeded so many **days**, or both (*or* / *and*), it is **stopped**, **removed** (files kept) or **deleted with its files** (into the recycle bin when it is on). A category's own rule comes before *Every torrent*; torrents tagged `keep-seeding` are left alone, and one you start again by hand is not stopped again. For a private tracker with a seeding goal, the rule waits until that goal is met too (so the tracker never counts it as a hit and run), then it acts, even if the torrent had one of the tracker's bonus slots, and it is not started again for one; and files a cross-seed copy still uses are never deleted. *Done by these rules* lists what each did |
| **Seeding goals per tracker** | Each private tracker's own ratio or hours, with its bonus rules; see [[Private trackers]] |
| **Stop or remove public torrents when done** | A torrent from a public tracker is **stopped** or **removed** (files kept) once it has finished, for the categories you tick. Removing waits until Sonarr or Radarr has imported it. Private torrents keep seeding |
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

## Fair sharing of your upload
People watching from outside your home use your internet upload, and so does seeding. Give your upload speed (from fast.com or speedtest.net) and turn it on: remote streams come first. Every half minute qBittorrent's upload limit is set to what the remote streams leave (90% of your upload, less what they use; your own limit is never raised, and it comes back when nobody streams from outside). With **Tell Plex my upload speed**, Plex's *Internet upload speed* is set to 90% of yours, so Plex lowers remote quality instead of buffering. It replaces *Slow downloads while someone streams*; turning it off puts both settings back.
