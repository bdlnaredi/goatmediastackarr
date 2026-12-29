# Downloads and On the way

## On the way to your library

Every movie, show, season and episode Sonarr and Radarr are busy with, and where it is right now: **Searching**, **Waiting**, **Downloading** (how far, how long), **Importing**, **Stuck** (with the reason, like "No files found are eligible for import"), **Missing** (aired, not here, nothing coming) or **Just arrived**. Its own page in the menu (**On the way**), a summary on Home, per episode on a show's page, and in the app.

## Downloads, in one list

qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd and NZBGet together: pause, resume, force start, remove, categories and tags, files, trackers, peers, and adding links or `.torrent` files. Sort by speed, time left, progress, seeders, ratio, size or name; filter by category or tracker. Ticked downloads show their actions in a bar at the bottom (Shift-click ticks a range).

- **Removing** asks one thing: **Keep the files** or **Delete the files**. Sonarr and Radarr are told, so they stop waiting for it. Deleted files can wait in the **Recycle bin**.
- **Couldn't import**: when Sonarr or Radarr cannot import a finished download, you get an alert with their reason (Settings → Alerts → *Download failed to import*). Open the download and press **Import to library** to say what it is.
- **Speed limits per category**, for all of a category's torrents together, for some hours and days if you like (2 MB/s for `movies` from 09:00 to 23:00 on weekdays, say). Most of the limit goes to the torrents moving data and a small part to the others, so together they stay within it; it is checked every minute.
- **RSS**: qBittorrent's feeds and rules; tap an article for its description and pictures, tick several to download at once.
- **Usenet**: queue, history and news servers for SABnzbd and NZBGet.
- **Indexers**: search, test and remove Prowlarr's sites.
- **Trackers** (admins): search every Prowlarr tracker at once, or browse a tracker's own site inside the page, through the VPN or not, signed in once.
- **Data plan**: a counter that starts again on the day your internet plan does.

All the automatic rules (seeding, stuck downloads, disk guard…) are on [[Download rules]]; the private-tracker ones on [[Private trackers]].

![Downloads](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/downloads.png)
