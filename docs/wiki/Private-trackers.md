# Private trackers

Settings → Download rules (and *Download rules* in the app). Everything here is off until you turn it on.

## Seeding goals

**Remove after the tracker's seeding goal** has two sets of rules:

- **Private trackers**, each with its own goal (a ratio or hours to seed), what happens when it is met (**remove** or **stop**, kept ready to seed again), and **Any other private tracker** for the rest. **Fill in a tracker's rules** knows IPTorrents, TorrentDay, TorrentLeech, SceneTime, the AvistaZ network (AvistaZ, PrivateHD, CinemaZ, ExoticaZ, AnimeZ), FileList, BeyondHD, Blutopia, Aither, LST, OnlyEncodes, Fearnopeer, DesiTorrents, PassThePopcorn, BroadcasTheNet, MoreThanTV and any other UNIT3D or Gazelle site, and says where each number comes from.
- **Public trackers**: one rule for all of them: done as soon as they finish downloading, or after a ratio or some days; then removed or stopped.

Private or public comes from the torrent itself (and from Prowlarr). Nothing is removed before Sonarr or Radarr has imported it. It works with qBittorrent, ruTorrent and Deluge.

![Seeding goals](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/seeding-goals.png)

## Bonus points

Trackers pay bonus their own way, and each tracker's rule says which:

- **The same for each torrent, up to a number** (IPTorrents: 0.2 points an hour, up to 15; TorrentDay likewise): exactly that many keep seeding.
- **The AvistaZ formula**: by how many torrents seed (full at 100), plus extra for old, rarely seeded, big and huge ones.
- **TorrentLeech**: two groups of 100 places (more than 5 seeders; up to 5), each filled on its own, with size and rarity extras.
- **UNIT3D** and **Gazelle**: every torrent earns by age, size, seeding time and seeders; you choose how many of the best keep seeding.

Places go first to torrents still short of their goal, then to the best earners, then the smallest (same points, least space). **Keep seeding while fewer than** so many others seed protects torrents few people have.

## Ratio keeper

Each private tracker's upload and download are counted from the torrent apps (enter the numbers from the tracker's profile page to match the site). Each tracker is **Healthy**, **Watch** or **Danger**, with how much can still be downloaded before its minimum. Tracker search results say **Good for your ratio**, **Fine** or **Avoid**. Optionally Prowlarr is set for you: freeleech only for a tracker in danger, a higher priority for healthy ones, all put back when turned off. While a tracker needs upload, its torrents keep seeding past their goals. Public trackers are not listed: they keep no ratio.

![Ratio keeper](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/ratio-keeper.png)

## Freeleech hunter

When a tracker makes everything free to download, GoatMediaStackarr notices it from the tracker's newest releases (checked every 30 minutes through Prowlarr), then looks there for everything still wanted (one search per season, and missing movies) and hands the free releases to Sonarr and Radarr. It waits while the disk guard has downloads paused for space.

## Log-in reminders

Trackers that turn off accounts nobody uses (TorrentDay after 89 days, the AvistaZ network after 60) get a reminder a week and two days before, with **Open** for the site and **I logged in** to start the count again.

## More ratio, no extra download

- **cross-seed** seeds what you already have on your other trackers (hard links, no extra space).
- **autobrr** grabs releases from your trackers' IRC announce channels as they appear.
- **Torrents the tracker removed** ("unregistered") are taken out at once and searched for again, with *Stuck downloads* on.
- **Downloads by tracker**: a Tracker filter on Downloads, web page and app.
