# Your people

- **Invite links** (Settings → Users): a link or QR code that lets someone make their own profile, with the apps and rights you choose. An invite can share your Plex libraries, make them a Jellyfin account, and greet them with a welcome note. With *Plex accounts only*, they join with their Plex account. **Wizarr** links ([[Apps]]) make their account on Plex, Jellyfin or Emby.
- **Guest passes**: an invite or a person can end by itself after a day, a week, a month or so many days. They are signed out, can't sign in again, and their Jellyfin account is turned off.
- **Plex only**: with Sign in with Plex on, everyone but admins signs in with their Plex account.
- **Profiles**: choose what each person can see and do, and which apps they reach.
- **Kids profiles** only watch: a simpler look with only what's in the library and rated for their age, and no adding, downloading, controlling or requesting. Ratings from the US and India's CBFC count (U, UA 7+, UA 13+, UA 16+, A, however they are written); in Plex, set a library's certification country to India to get the Indian ones.
- **Bedtime**: hours when nothing plays for a profile, every night or school nights only. Plex and Jellyfin streams stop with a message, and the app's player waits.
- **Daily screen time**: so many minutes a day on school days and on weekends. Time counts while something plays on Plex, Jellyfin or in the app; ten minutes before the end they hear, and at the limit playing (and saving to the phone) stops until tomorrow.
- **Watch time** (Settings → Limits): how long each person watched each day for the last two weeks, on Plex, Jellyfin, Emby and the player here. Every Sunday evening the kids' screen time of the week (total, average a day, the busiest day) can go to WhatsApp, Telegram or email: tick **Weekly screen time of the kids** on that alert channel.
- **Who's watching?** (Settings → Users → *Shared screens*): on a shared TV or phone, anyone signed in can switch to a profile that has a PIN by typing that PIN, and to kids profiles without one if you allow it. Admins, and profiles with two-step sign-in or passkeys, are never offered. Five wrong PINs pause switching to that profile for 10 minutes.
- **Spoiler-free**, **voice search** and their own connected **Trakt, Letterboxd, Refract and AniList** (Settings → Account).
- **Limits**: 100 GB of streaming a month by default (admins are never limited), a message at 80%, streams stop at the limit until the 1st. Requests can be limited per week (movies and shows separately), and the disk space a person's requests take can be capped.
- **Stats** and **Year in review** from Tautulli: admins see everyone; others see their own, never with a title hidden from them.
- **Weekly email**: each person's requests and watchlist titles that came in, what's new and what's coming. **New-season** messages for shows they watched.
- **Status page** (Settings → Status page): `/status`, open without signing in, says whether Plex/Jellyfin, requests and downloads work, with a message from you.
- **Suggestions**: everyone can suggest an idea or report a problem and vote; admins send them on to GitHub Issues.

| | |
|---|---|
| ![Who's watching?](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/switch-profile.png) | ![Shared screens, festivals and new seasons](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/shared-screens.png) |

![The status page](https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/docs/screenshots/status-page.png)
