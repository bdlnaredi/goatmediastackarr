# Troubleshooting

Start with **Logs** (Server menu) and pick *Problems*: most answers are there in plain words. The [FAQ](https://github.com/bdlnaredi/goatmediastackarr/blob/main/docs/FAQ.md) covers installing, each app, Plex from outside, the VPN, downloads, the Android app, backups and updates.

| What you see | What to do |
|---|---|
| A connection failed on first start | The Stack page's *Connections* says which and why. *Connect the apps again* is safe any time; failed ones are retried at the next start. |
| Seerr: "needs a media server" | Turn on Jellyfin, or add your Plex under Settings → Apps. |
| No posters, Box office empty, `[TMDB] … ECONNRESET` in the log | Some providers block TMDB (Jio, for one). Turn on the [[VPN]]: GoatMediaStackarr, Seerr and Kometa then reach TMDB through it. Without a VPN, leave `GOAT_DNS` empty (it adds public DNS when needed) or set `GOAT_DNS=1.1.1.1,8.8.8.8`. |
| "Unable to get queue from Radarr/Sonarr" after restoring a backup | The restored app has its old API key; the next container start fixes it. |
| The VPN keeps saying "Connecting to PIA" | Logs → VPN, *Problems*: sign-in, the region's server, or the tunnel check. |
| Tracker websites slow through the VPN | A server near you, WireGuard, and sites that allow it *without the VPN*. |
| "Permission denied" on an app's own folder | Restart the container; every start hands each app's folders back to the user it runs as. |
| Jellyfin won't start | It needs at least 2 GB free in App data. |
| FlareSolverr or Byparr never answer | They need about 1.5 GB free in App data, and FlareSolverr only runs on x86. Their log on the Stack page says what's missing. |
| Emby or Wizarr page doesn't open | Map their port (8097, 5690). |
| Kometa does nothing | Set it up on the Stack page; it needs Plex and a TMDB API key (the short one). Its log is there too. |
| Kometa: *TMDb Error: Failed to Connect … Connection reset by peer* | Your internet provider blocks TMDB (Jio, for one). Turn on the [[VPN]] and update: Kometa then reaches TMDB through it. |
| Wizarr's page opens but no button or form works | Update the container (fixed in the version after 20 December 2026: Wizarr's scripts were missing). |
| An app stopped working after an update | The [[Stack page]] shows it under *Not working since the update*: restart it, use its previous version, or go back to the whole version before. |
| Friends can't open Jellyfin, Seerr or Plex from outside | Stack page → From outside your home → **Check now** says which address fails and why. |
| Wizarr invite link fails | Check Wizarr's address and API key under Settings → Apps (Test connection). |

Still stuck? [Open an issue](https://github.com/bdlnaredi/goatmediastackarr/issues) with the lines that look wrong (*Save* on the Logs page gives you a file), or send it from **Suggestions**.
