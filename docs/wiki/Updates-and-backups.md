# Updates and backups

## Updates

- **Weekly rebuild**: every Monday the image is rebuilt with the newest release of every app, every check runs, and only then is it published as `latest` (also `weekly` and `weekly-YYYYMMDD`). Version tags such as `1.0.44.7` never change.
- **Small downloads**: each app is its own layer of the image, made again only when that app has a new release, so an update downloads GoatMediaStackarr itself (a few MB) plus the apps that changed.
- **Apps you switched off are never downloaded.** The optional apps (Seerr, Bazarr, SABnzbd, Tautulli, ruTorrent, Deluge, NZBGet, Kometa, Wizarr, cross-seed) are *app packs*: the container downloads one when its app is switched on, into `/config/.packs`, checks it against the checksum the image was built with, and downloads it again only when that app has a new version. The version before is kept too, for going back. Switching an app off removes its pack; switching it on again downloads it on the next start. The first start after turning one on takes a little longer while it downloads. If a new version cannot be downloaded (no internet), the version already there is used.
- **You choose when to update**: Unraid's Docker tab shows *update ready*; click **Update** (or let the Auto Update plugin do it). Each app whose version changed gets a backup of its settings before it starts (*Before an update* under Settings → Backup), so **Put back** can undo an update that spoiled something.
- **After an update, every app is checked.** Ten minutes after the start, each app that worked before is checked again. One that doesn't answer is shown on the [[Stack page]] and sent to your alert channels, with **Restart it**, **Use the previous version** (the version before is kept for each downloaded app, so one app can go back without the rest) and the line to paste into Unraid to go back to the whole version before.
- **What's new** (in the menu; More in the app) lists every version's changes and opens once after an update. The Stack page lists each app's version and what changed ("Sonarr 4.0.15 → 4.0.16"), and **App updates** shows which apps have a newer release out.
- **Unraid template**: the one in Community Applications is kept the same as this repository's, checked every 6 hours.
- Plex, Emby, FlareSolverr and Byparr are downloaded at start, not in the image, and check for a newer release at each start.

![What's new](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/whats-new.png)

## Backups

- **Backups of the whole stack** (Settings → Backup): every app's settings and databases in one file, daily or weekly. **Put back** restores only the apps you pick, after keeping a copy of how they were.
- **A copy in the cloud**: Google Drive, OneDrive or iCloud Drive, connected under Settings → Backup; the newest few are kept there.
- **Maintenance window**: a weekly or daily quiet time when backups, library scans, the duplicate scan and the season-pack search run together, never while someone is watching.
- **Recycle bin** (Health): deleted torrents with their files, deleted files and removed titles wait 7 days (or 1–30, or off) and can be put back.
