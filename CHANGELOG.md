# Changelog

What changed in each GoatMediaStackarr version, newest first. The same list is on the web page and in the app (*What's new*), and each GitHub release uses its version's part.

## Unreleased

- **Four new built-in apps**, off until you switch them on in the template (see the wiki page *Apps*):
  - **Tunarr** (port 8000): your own TV channels from your library, with a guide, in Plex's and Jellyfin's Live TV. It gets your Plex (or Jellyfin) as its source by itself.
  - **Lingarr** (port 9876): translates subtitles into the languages you pick (Hindi, say), free with Google or Bing, set up with Radarr and Sonarr.
  - **SuggestArr** (port 5010): asks Seerr for films and shows like the ones your people finish. Seerr and your media server are filled in; finish its set-up on its page.
  - **Posterr** (port 3000): a "now showing" poster screen for a spare TV or tablet. Plex, Sonarr and Radarr are filled in, and its settings get a password of their own (on the Stack page).

## v1.0.46.6 — 2027-01-01

- **Stream rules per profile** (Settings → Users → Plex access): how many screens at once, the highest quality, and a **bedtime** (every night or school nights only). A stream past them stops with a message on the person's screen saying why. Kids start with one screen and 21:00–07:00 on school nights; Friends with one screen up to 1080p.
- **`/suggest` in Discord and Telegram**: something to watch tonight from your library, by kind and mood, or something the whole family can watch; never above the person's age level; a button for something else.
- **Weekly Discord digest** in #new-on-plex: most watched (Tautulli), new this week, coming up, and leaving soon with **Keep** buttons. Day and hour to choose; *Post the digest now*.
- **Welcome message** to each new Discord member with the member role: how to accept the invite and set up Plex on a TV, phone or computer, and what to do when it buffers. The text can be changed.
- **Fair sharing of your upload** (Download rules): remote streams first. qBittorrent's upload gets what the streams leave, Plex is told your upload speed; replaces *Slow downloads while someone streams*.

## v1.0.46.5 — 2027-01-01

- **Plex access by age and role** (Settings → Users). Profiles such as Kids, Teenager, Young adult, Mature, Family and Friends, each with its own libraries, highest age rating (U/UA/A, PG-13, TV-MA … whatever your libraries have), labels to hide and downloads on or off, plus a Default for everyone else. People get the profile of their Discord role, or one you pick for them; GoatMediaStackarr keeps it right on plex.tv every 10 minutes, so giving someone a role in Discord changes what they see on Plex. *Make these roles in Discord* creates the roles with their own colours. Membarr invites new people with the Default profile's libraries.

## v1.0.46.4 — 2027-01-01

- **Your Discord server, run by itself** (see the wiki page *Discord server*). GoatMediaStackarr's Discord bot now:
  - makes a **Plex** category with #welcome (a pinned how-to), #new-on-plex, #server-status, #requests and #report-a-problem, the member channels only for the member role Membarr gives (Settings → Alerts → Your Discord server → *Set up my Discord server*);
  - posts new movies and episodes with their posters, a show's new episodes together, and when Plex goes down and comes back;
  - has `/report` (what is wrong, picked from a list), `/reports`, `/status` and `/help` besides `/request`;
  - links people Membarr invited by itself, once they have signed in here with Plex (same email);
  - tries to reconnect less and less often when Discord keeps closing the connection, so the token is not reset.
- **Problem reports**: the person who reported something hears (on Home and in their linked chat) when an admin marks it fixed.
- **Fixed**: the monthly report was kept in the same place as the problem reports, so on the 1st of a month it could remove problem reports.
- Signing in with Plex keeps the Plex account's email on the profile, if it had none.

- **Membarr no longer logs in to Discord again and again.** It asked Discord for the Presence intent too (it never uses it); with that off, Discord refused it, it restarted every few seconds and Discord reset the bot's token after 1000 logins. It now asks only for Server Members and Message Content, and if it stops soon after starting it waits longer each time (1 minute up to an hour) before trying again.

- **Replace cam copies**: changing two of its settings quickly could lose one; quick changes are now saved together.
- New checks for the disk guard and for Membarr's setup on the Stack page.

## v1.0.46.3 — 2026-12-30

- **Seeding rules now stop torrents of private trackers too.** A category's rule (stop after ratio 1, say) used to leave every torrent of a tracker with a seeding goal alone, so it kept seeding. Now the rule waits only until the tracker's goal is met (no hit and run), then stops, removes or deletes it, and bonus slots no longer start it again.
- **Speed limits per category hold.** The limit was shared only among the torrents moving at that moment, while every other torrent in the category got the same share, so when several started at once the category went far past its limit. Now most of it goes to the moving torrents and a small part to the rest, so together they stay within it.

- **One command to update your Unraid template**: `curl -fsSL https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/scripts/unraid-template-update.sh | bash` in the Unraid terminal adds any new settings to your saved template and keeps every value you set (a `.bak` copy of the old one is kept).

## v1.0.46.2 — 2026-12-27

- **Pages no longer slide sideways on a phone.** Opening a page could push it to the right, hiding its left side, whenever something on it was a little wider than the screen (the Requests search box, for one). The page now always fits the screen width, and only the menu bar scrolls sideways.

- **Membarr, a new built-in app** (off until you turn on *App: Membarr*): a Discord bot. Whoever gets the role you choose in your Discord server is asked for their Plex email and invited to your Plex, and taken off again when the role goes. Set it up on the Stack page: the bot's token and the role; GoatMediaStackarr fills in your Plex for it.

## v1.0.46.1 — 2026-12-27

- **One setting for each job:**
  - **Public torrents**: the *Public trackers* step inside *Remove after the tracker's seeding goal* is gone; *Stop or remove public torrents when done* does it. A setting there moves over by itself: "as soon as it has finished" becomes that setting, and a ratio or days goal becomes a seeding rule for each category.
  - **Stuck downloads**: Health's *Fix problems by itself* no longer removes downloads that stopped moving; *Stuck downloads* (Download rules) does it. Health still fixes failed downloads and restarts apps.
  - **"When a seeding limit is reached"** is gone from Speed schedule: what happens when a torrent has seeded enough is set in Seeding rules.
- **Settings that worked against each other, fixed:**
  - Recyclarr reset the scores of the sound-language formats (Preferred audio language) to 0 at every sync. It now leaves them alone, and the sound setup runs again after each sync.
  - A seeding rule (by category) could stop or remove a private tracker's torrent that its bonus slots or the ratio keeper wanted kept, and the seeding goals then started it again. Torrents of a tracker with a seeding goal are now left to that goal.
  - The seeding goals started public torrents again that *Stop or remove public torrents when done* had stopped. Starting again is now for private trackers only.
  - qBittorrent's own share limit (and its "when reached" action) could stop or remove a private torrent before its tracker's goal. It is now lifted for those torrents until their goal is met.
  - A seeding rule that deletes files could delete files a cross-seed copy still uses. That torrent is now only removed.
  - When a stream ended inside the speed schedule's hours, *Slow downloads while someone streams* switched the slower speed off. It now leaves the schedule's slower speed on.
  - *Wake and sleep the server* could put the server to sleep during the maintenance window, so backups and scans never ran. It now stays awake through it.
## v1.0.46.0 — 2026-12-26

- **Remove after the tracker's seeding goal, made simpler.** Every torrent seeds until its tracker's goal is met: never removed before, and one that stopped early is started again (in Automatic, with qBittorrent's own limit lifted). After the goal, each tracker has **Bonus slots** (IPTorrents: 15): torrents still short of their goal take slots first, then the newest downloads; when a tracker has more seeding torrents than slots, the oldest downloads that met their goal are removed first. The bonus formulas and the "few other seeders" choice are gone. Seeding rules (by category) also wait for a private tracker's goal.
- **Removing downloads asks one thing.** On the web page and in the app, Remove now just asks **Keep the files** or **Delete the files** (Sonarr and Radarr are told, so they stop waiting for it). The *Removing downloads* section in Download rules, and the app's *Ask before removing* setting, are gone.
- Fixed: the new seeding rules and *Remove after the tracker's seeding goal* shared one "done" list, so each could show the other's entries.
- **Ratio keeper in KB, MB, GB or TB.** *Show uploads and downloads in* picks the unit for every tracker's totals (or *Best fit*), and the profile page's uploaded and downloaded numbers can be typed in KB, MB, GB or TB, each with its own unit.
- **Stop or remove public torrents when done.** The rule can now **remove** a finished public torrent (the files stay) instead of stopping it. It waits until Sonarr or Radarr has imported it, so they don't lose track of the download. Private torrents still keep seeding.
- **Seeding rules, made again.** Each rule is a category (or *Every torrent*), a ratio and/or a number of days (*or*: whichever comes first; *and*: both), and what then happens: **stop seeding**, **remove the torrent** (files kept) or **delete the torrent and its files** (into the recycle bin when it is on). A line under each rule says it in words, and *Done by these rules* lists what they did. Days instead of minutes; the action is chosen per rule, no longer under Speed schedule. Torrents tagged `keep-seeding` are left alone, and one you start again by hand is not stopped again. Older rules are carried over (their minutes become days) and the share limits they set in qBittorrent are put back to qBittorrent's own.
- **Preferred audio language has an on/off switch** at the top, saved as soon as you flip it.
- **Import finished downloads is gone.** Downloads are no longer imported by GoatMediaStackarr itself; Sonarr and Radarr import their own. Instead, when they **can't import** a download you get one alert with their reason (new alert *Download failed to import*, on for every alert channel), and **Import to library** on the download still fixes it by hand. **Import failure alerts** (Settings → Download rules) picks the download categories that send these alerts; the others never do (none ticked: every category).
- **Preferred audio language, made again.** Everything is now downloaded in its **original language** (a Korean film in Korean, a Hindi film in Hindi), and a copy with only a dubbed sound track is never taken. Add languages under **Also want these languages** and a copy with the original *and* them is wanted: **dual audio** for one language, **multi audio** for two or more (an English film with Hindi added → English + Hindi). Pick whether to download the original-language copy now and swap it when a dual-audio one turns up, or to wait until one exists. The page shows what a Hindi, an English and a Korean title would get. Radarr and Sonarr are set up by themselves a few minutes after the start (and every day, for new quality profiles); the older "Audio: …" custom formats are replaced. *Choose a release* marks each copy: ★ every language, *only* the original alone, *Dubbed only*.
- **TMDB through the VPN.** Some internet providers in India (Jio, for one) block TMDB, which Discover, Box office, title pages and Seerr all read. With the VPN on, GoatMediaStackarr and Seerr now reach TMDB through it (the apps here and your home network stay direct). `TMDB_VPN=false` keeps them direct.
- **After an update: did every app come back?** Ten minutes after an update, every app that worked before is checked again. One that does not answer shows on the Stack page (and goes to your alert channels) with three ways back: restart it, **use that app's previous version** (the version before is now kept for the downloaded apps), or go back to the whole version before (the line to paste into Unraid).
- **Can my friends reach it?** A **Check now** button on the Stack page (From outside your home) opens your outside addresses the way a friend's phone would (through the VPN when it is on), checks the right app answers, explains what is wrong in plain words (tunnel not running, wrong port, Cloudflare Access, home-only address), and asks Plex whether Remote Access works.
- **Box office: get it when it's out, and where it streams.** Each film shows where it streams (Netflix, Prime Video, JioHotstar, ZEE5…) or the date it comes out at home. **Get it when it's out** requests it now so it downloads once it is released at home; **Tell me when it streams** sends you a message on the day it lands on a streaming service. A new *Just came to streaming* row lists cinema films of the last four months you can now watch at home.
- **Film news: your stars.** Follow actors and directors from Film news (or from their page): a *Your stars* tab, their news first in the others, and a message when one has a trailer, a first look or a release date.
- **Indian cinema on Home.** New and popular films and shows in Hindi, Tamil, Telugu, Malayalam, Kannada, Punjabi, Bengali and Marathi (hide or move it with Customize). The Library has a **Sound language** filter (for example, the films with Hindi sound).
- **Watch time per person.** Settings → Limits shows how long each person watched each day for the last two weeks, and every Sunday evening the kids' screen time of the week can go to WhatsApp, Telegram or email (alert *Weekly screen time of the kids*).
- **Android app: Box office and Film news**, with *Get it when it's out*, *Tell me when it streams* and your stars. **The app's player** now lets you pick the sound track and subtitles on the smaller stream, carries on from where you stopped on another device, and tells the server where you are so the TV and the web page carry on from it too.
- **Cinema, a new part of the menu.** **Box office**: films newly in cinemas in India or the US, newest and most talked about first, with what they have taken (the latest figure from the box-office reports, like *₹312 crore* or *$58 million*, and TMDB's worldwide takings and budget), the day of their run, and the box-office reports themselves. **Film news**: the latest from Bollywood and Hollywood, and an *Events & awards* tab (award nominations, festivals, premieres, trailer launches) with the films coming to cinemas in the next two weeks. From the news sites' own feeds (Bollywood Hungama, Koimoi, Times of India, Rediff, Filmfare, Deadline, Variety, TheWrap, The Hollywood Reporter); each headline opens its article. The films in cinemas need a TMDB key (Settings → Lists).
## v1.0.45.9 — 2026-12-25

- **Player: sound and subtitles.** The player's menu lists the film's sound tracks and subtitles (Hindi, English, …) and switches while it plays; the language you pick is kept for the next episode and next time.
- **Player: carries on everywhere.** Where you stop is told to Jellyfin or Emby (your own account there) and to Plex (for admins: Plex's key is the owner's), so *Continue watching* on the TV and the phone carries on from it, and the player offers to carry on from where you stopped on any device.
- **Player: play on a TV.** A Cast button (Chrome, on a page opened over https) sends the film to a Chromecast or a TV with Chromecast built in; the player's controls drive the TV, and *Play here instead* brings it back.
- **Wizarr sets itself up.** Its admin account is made for you (the login is on the Stack page), your Plex, Jellyfin and Emby are added to it with your outside addresses, and GoatMediaStackarr connects to it with its own key, so *Wizarr invite link* works straight away. Only what is missing is added: a Wizarr you set up yourself keeps its settings.
- **Starting up, live on the Stack page.** While the container starts, the Stack page shows the start order step by step and what each app is doing: waiting (and for which apps), starting, or ready.
- **Old app packs are cleaned up** once a month on GitHub Packages (the three newest of each app are kept, and nothing younger than 90 days is touched).
## v1.0.45.8 — 2026-12-23

- **RSS articles open.** Tap an article to read its description with the pictures, download it or open its page (on the web page and in the app). When a feed sends no picture, the poster and plot of the movie or show are shown instead, from Radarr or Sonarr. Opening an article marks it read. Addresses that hold your tracker key are never shown.
- **Better copies on Home shows only what is still going to be upgraded.** Titles already replaced are gone from it. New titles no longer appear as *Upgrading* just after they are imported, and a film you already have from the web is no longer listed because its digital release came out (only its Blu-ray can still better it).
- **Fixed: qBittorrent starting over and over** with *LocalPeer: failed to connect to server* in the log. After a stop that was cut short, its lock file stayed behind and it took itself for already running. The old lock (and a copy left running) is now cleared before it starts. The same message also comes when it cannot write its settings folder (a full disk, wrong permissions): the log now says so, with the space left.

## v1.0.45.7 — 2026-12-22

- **Remove after the tracker's seeding goal, rebuilt** (Settings → Download rules).
  - **Manual or Automatic**, one switch. *Manual*: nothing goes by itself; the torrents that met their goal but are still seeding are listed, each with **Remove**, and **Remove all**. *Automatic*: they are removed by themselves, checked every 10 minutes.
  - **Every torrent says why it is still there**: ready to remove, waiting for Sonarr or Radarr (with their own message), kept for bonus points, few other seeders, kept by the ratio keeper, stopped before its goal, still seeding (what is missing), or no goal for its tracker.
  - **Fixed: torrents stayed after meeting their goal.** Many trackers use another address in the torrent than their website (IPTorrents: bgp.technology), so their goal was never applied. The known ones are recognised, others are learned from what Sonarr and Radarr grabbed, and any left can be matched by hand. One tracker on several addresses no longer gets its bonus places several times. An app that is off (Lidarr, say) no longer holds up everybody's torrents, only its own. The check has its own clock, so a slow job elsewhere cannot delay it, and errors are shown on the page.
  - **Bonus places**: when a tracker's places are all filled, the oldest downloads are removed first and the newest keep the places. Torrents in other categories on that tracker count too.
  - **cross-seed copies** now follow the goal of their own tracker (on by default; untick it to leave them seeding).
  - **Safer**: a torrent counts as imported only when Sonarr's or Radarr's history says so; files another torrent still seeds are kept; time spent stopped no longer counts as seeding; a torrent the download app stopped early is no longer taken as done when its tracker has a goal that is not met.
  - **The settings are four short steps**: which downloads, each private tracker's goal, public trackers, and what happens then. Your saved goals are kept.

## v1.0.45.6 — 2026-12-22

- **Fixed: app downloads came again with every update.** Each release rebuilt every app pack, and a rebuilt pack differs from the last one in its timestamps even when the app has not changed, so containers downloaded Seerr, Kometa, Tautulli, Wizarr and cross-seed again after each update. A pack is now named after its app's version and how it is made, and a release reuses the one already published when neither changed; a container that already has that version (made the same way) keeps it. This update still downloads them once more; after that, only apps with a new version are downloaded.
## v1.0.45.5 — 2026-12-22

- **Kometa's poster badges**: ratings badges now work (Kometa fills in IMDb and TMDB ratings first, which they need; before they showed nothing), streaming-service badges use your country from *Where to watch* (India by default) instead of the US, and in TV libraries the quality and sound badges go on each episode as well as the show. Save Kometa's settings again (Stack → Kometa → Save and run now) for these to take effect.
- **Better copies on Home**: titles being replaced by a better copy, with the quality before and after. *Upgrading*: a better copy is downloading now for something already in your library. *Better copy soon*: a film below the quality its profile wants whose digital or Blu-ray release is in the next three weeks (or came out in the last two, while Radarr looks for it), with the date: a telecine or cam that a WEB-DL or Blu-ray will replace. *Upgraded*: replaced in the last 7 days (episodes of one show together). Tap one to open it.
## v1.0.45.4 — 2026-12-22

- **The web page's player, rebuilt.** Its own controls instead of the browser's: the time bar is the whole movie or episode (jump anywhere, also back before where it started, with the time under the pointer), −10 s / +30 s, previous and next episode, volume, quality (1080p, 720p, 480p, Original) and speed in one menu, picture-in-picture and full screen. **Skip intro** and **Skip credits** when Plex or Jellyfin knows where they are; at the end of an episode the next one starts after 10 seconds (or now, or cancel). It offers to carry on where you stopped. Keys: Space or K, ← →, J L, ↑ ↓, M, F, N, S, 0–9, Esc. It shows when it is loading, starts the stream again by itself once when Plex ends it (after a long pause), and says what went wrong with *Try again* otherwise. Plex now sends the web page only what every browser plays (H.264 video, AAC sound), so films with AC3, DTS or HEVC play with sound, and the copy Plex or Jellyfin was making is stopped when the player closes.
## v1.0.45.3 — 2026-12-22

- **Apps you switch off are no longer downloaded or updated.** The optional apps (Seerr, Bazarr, SABnzbd, Tautulli, ruTorrent with rTorrent, Deluge, NZBGet, Kometa, Wizarr and cross-seed) are now *app packs* next to the image: the image itself is smaller, and the container downloads only the packs of the apps you switched on, into `/config/.packs`, checking each against the checksum the image was built with. A pack is downloaded again only when its app has a new version; switching an app off removes its pack. Without internet the version already there keeps working. Each pack is scanned for security holes before a release, like the image.
- **Sonarr and Radarr links on a library title's page work again** for the built-in Sonarr and Radarr (the page did not know which built-in app to link to, so the buttons were left out).
- **Plex (or Jellyfin, Emby) and Play on a title's page**: a movie or show in your library now has a button that opens it in Plex, Jellyfin or Emby, and **Play**, which plays it right in the web page (a show starts at your next episode not watched yet). Pick 1080p, 720p, 480p or Original while it plays. Only what your profile may watch is shown; screen time and bedtime still apply.
- **Audiobookshelf is no longer built in.** It is gone from the container, the Unraid template and the start order (the container is smaller and builds faster). An Audiobookshelf you run yourself can still be added under Settings → Apps, and Home still shows *Continue listening* from it. Its settings in `/config/audiobookshelf` are left as they were.
## v1.0.45.2 — 2026-12-21

- **Wizarr invite links fixed**: Wizarr answers with only the end of the link (`/j/CODE`), which came out as a broken link. The link is now made whole with Wizarr's outside address (Stack → From outside your home) or, without one, your server's address and Wizarr's port. Links for a few days now last a week (Wizarr has a day, a week, a month or for ever), not for ever, and a Wizarr with no media server added gets a clear message.
- **Kometa: "TMDb Error: Invalid API key"** came when Settings → Lists has TMDB's long Read Access Token (GoatMediaStackarr's own lists accept it, Kometa does not). Kometa now gets the short API Key, which is inside that token; spaces around a pasted key are taken off, and anything that is not a key gets a clear message when you save.
## v1.0.45.1 — 2026-12-21

- **Fixed: Kometa stopped with "KOMETA_VPN: unbound variable"** when the container template has no `KOMETA_VPN` setting (which is normal). It is now on by default as intended.
- **Apps start in order**: when the container starts or restarts, the helpers come first and the main apps after them: 1. FlareSolverr and Byparr, 2. qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd and NZBGet, 3. Prowlarr, 4. Sonarr, Radarr and Lidarr, 5. Plex, Jellyfin, Emby and Audiobookshelf, 6. Bazarr, Unpackerr, cross-seed, autobrr, Tautulli, Seerr, Kometa and Wizarr. Each step waits until the apps before it answer (at most 3 minutes, `GOAT_START_WAIT` to change it, 0 to turn it off), so Sonarr and Radarr no longer start complaining that qBittorrent or Prowlarr can't be reached. Restarting one app later starts it straight away.
## v1.0.45.0 — 2026-12-21

- **Kometa works where TMDB is blocked**: with the VPN on, Kometa now reaches TMDB and the other sites through the VPN (a small relay in the VPN helper that only opens encrypted connections to the internet), while Plex and your home network stay direct. Jio and some other Indian providers cut connections to api.themoviedb.org, which showed as *TMDb Error: Failed to Connect … Connection reset by peer*.
## v1.0.44.9 — 2026-12-21

- **On the way has its own page** (`/on-the-way`, in the menu's Downloads group) instead of sitting on the Downloads page; in the app it is its own screen under More, and no longer repeated on Downloads. Home's summary opens it.
- **Audiobookshelf stays on version 2** for now. Its version 3 (out this week) is a rewrite with a new page and a database change that can't be undone, so it will come in a later update once it has been tried here.
- **Kometa has a Set up button** on the Stack page (it has no page of its own to open), which goes to its panel. The wiki's *Apps* page explains setting it up step by step.
- **Wizarr works again**: its page opened, but no button or form did anything, because its scripts (htmx and Alpine) and fonts were left out of the image. They are now built as in Wizarr's own image, the build stops if they are missing, and CI checks that they load. The wiki's *Apps* page now walks through setting Wizarr up, step by step.
## v1.0.44.8 — 2026-12-20

- **New README and wiki**: rewritten from the start with every feature, new pictures of the web page (all twelve styles, festival rows, On the way, Catch me up, the seeding, ratio and freeleech rules, Who's watching?, the monthly report) and of the app, a new *Private trackers* wiki page, and no more "try it before you trust it" warning. The demo now has family profiles with PINs and a kids profile, so *Who's watching?* can be tried there.
- **Safety check of the whole app** (each feature against the others, and who may do what):
  - **Kids profiles only watch.** They can no longer add titles, pause or resume downloads, search for missing episodes or ask for anything, even when their profile's other permissions would allow it. *Leaving soon* shows them only titles rated for their age.
  - **Switch profile is stricter.** Admins, and profiles with two-step sign-in or passkeys, can no longer be switched to, because switching would get round those protections. A kids profile can't hop to another kids profile without a PIN, so screen time can't be dodged. Five wrong PINs now pause switching to that profile for 10 minutes, even if someone signs in again.
  - **Only an admin can stop or message someone's Jellyfin or Emby stream**, the same as Plex already was.
  - **RSS feeds:** refreshing or marking them read needs the *control downloads* permission.
  - **Daily screen time** now also stops saving videos to the phone once the day's time is used up.
  - **New seasons** of a show on the *Leaving soon* list (and not kept) are announced but not downloaded. New seasons are also not downloaded while the disk guard has paused downloads for space, and the freeleech hunter waits too.
  - **Festival rows** offer titles *to ask for* only to people who can make requests.

## v1.0.44.7 — 2026-12-20

- **A new look: Aurora**, now the default for anyone who has not picked a style. Slow-moving coloured light behind frosted cards, glowing titles and a glowing accent. Your own style choice stays as it is (Appearance).
- **Motion everywhere** (Appearance → Motion: Full, Gentle or Off). Pages slide in when you change tab, cards and rows rise in one after another as a page opens and as you scroll to them, buttons ripple where you press them, a soft light follows the pointer across cards, posters zoom gently on hover, and dialogs and messages spring in. A thin bar at the top shows when the server is still answering. A *back to top* button appears far down a page, and on a phone you can pull down at the top of a page to load it again. "Reduce motion" on your device turns it off by itself.

- **On the way to your library** (Downloads, Home, and *On the way* in the app's menu). Every movie, show, season and episode that Sonarr and Radarr are busy with, and where it is now: *Searching*, *Waiting*, *Downloading* (how far, and how long is left), *Importing*, *Stuck* (with the reason), *Missing* (aired but not here, with nothing coming), or *Just arrived*. A show's page shows it for each episode too, and a movie's page for the movie.
- **Four new styles** (Appearance): **Clay**, soft and puffy pastels; **Rangoli**, warm and festive with marigold, deep pink and peacock teal; **Retro**, an 80s video shop with a sunset over a grid; and **Pop**, a comic page with thick outlines and bright colours. The app has them too, as styles and colour themes.

- **Tidier settings**. Download rules (and Account) fold each section to its name, like *Preferred audio language*, *Import finished downloads*, *Speed schedule* or *Seeding rules*: tap one to open it. *Find a setting* at the top shows only the sections that mention what you type, and *Open all* / *Close all* do what they say. The same in the app's Download rules.

- **Scores** (title pages, web and app). IMDb, Rotten Tomatoes and Metacritic under each title. Add a free OMDb key (Settings → Lists) for every title; without one, movies in Radarr show the scores Radarr keeps. The library can be sorted by Rotten Tomatoes too.
- **Catch me up** (a show's page). The last few episodes you watched, retold in a line or two each, and which one is next (its title only), so you can carry on after a break. From Tautulli or Jellyfin.
- **Spoiler-free** (Account, or your profile in the app). The story and pictures of episodes you have not watched yet are hidden; a tap shows them.
- **New seasons** (Settings → Users, or *Shared screens and seasons* in the app). When Sonarr learns a show has a new season, the people who watched it (or asked for it, or keep it on their watchlist) hear about it. It can also be monitored and looked for straight away. A new alert, *New season of a show*, for your channels.
- **Indian ratings for kids profiles**. U, UA 7+, UA 13+, UA 16+ and A are understood however they are written ("U/A 13+", "UA13", "UA (13+)"), and the age choices say which ratings each allows. In Plex, set a library's certification country to India to get them.
- **Festival rows on Home**. Around Diwali, Holi, Navratri, Eid, Christmas, New Year, Republic Day and Independence Day: movies for the festival that are here, and some to ask for. Can be turned off in Settings → Users.
- **Switch profile** ("Who's watching?") on shared TVs and phones. An admin turns it on (Settings → Users); then anyone can switch to a profile that has a PIN by typing its PIN, and to kids profiles without one if allowed. Five wrong PINs pause it for 10 minutes.
- **Voice search**. A microphone next to the search box in the app and on the web page (Chrome, Edge, Safari).
- **AniList** (Account → Trakt, Letterboxd, Refract and AniList). Anime you finish is marked on your AniList, and your *Planning* list joins your watchlist. An admin adds an AniList app first (Settings → Lists).

## v1.0.44.6 — 2026-12-18

- **Freeleech hunter** (Settings → Download rules). When a private tracker makes everything free to download (it does not count against your ratio), GoatMediaStackarr notices it from the tracker's newest releases, checked every 30 minutes through Prowlarr. It then looks on that tracker for everything still wanted (missing episodes, one search per season, and missing movies) and hands the free releases to Sonarr and Radarr, which take the ones they want. You hear when an event starts, and how many were taken.
- **Tracker log-in reminders** (Settings → Download rules). Trackers that turn off accounts nobody logs in to (TorrentDay after 89 days, the AvistaZ network after 60) get a reminder a week before and two days before, with an **Open** button for the site and **I logged in** to start the count again. Also in the app.
- **Where to watch** (title pages, web and app). A movie or show page shows the streaming services it is on in your country. Tick the ones the house pays for (Settings → Download rules → Streaming services you pay for): those are marked, and requesting or adding a title already on one of them asks first.
- **Daily screen time** (Users, or the profile page in the app). So many minutes a day on school days and on weekends for a profile. Time counts while something plays on Plex, Jellyfin or in the app's player; ten minutes before the end the person hears, and at the limit it stops with a message until the next day. The time left shows at the top of Home.
- **WhatsApp alerts** (Settings → Alerts → Add a channel → WhatsApp). Any alert can go to WhatsApp, through CallMeBot (free, for your own number). Add one channel for each family member who wants them.
- **Electricity** (Settings → Download rules). An estimate of what the server costs a month: each minute counts as busy or idle, and time asleep in the sleep hours as asleep, with the watts and the unit price you enter. It shows this month so far, the whole month, last month, and what the sleep hours saved.
- **Monthly report**. On the 1st: what was added and watched (and by whom), requests, space used and freed, tracker ratios, bonus points, freeleech events and electricity. On Home in the first week (admins), under Account, in the app's menu, and sent to the alert channels that have **Monthly report** ticked.

## v1.0.44.5 — 2026-12-18

- **Seeding goals for private and public trackers** (Settings → Download rules → Seeding goals). Private trackers keep their own rules (seeding goal, bonus, few seeders), with **Any other private tracker** for the rest. Public trackers get one rule for all of them: done **as soon as it finishes downloading**, or after a ratio or some days, and then removed or stopped, chosen on its own. Private or public comes from the torrent itself (what qBittorrent, ruTorrent and Deluge say) and from Prowlarr.
- **Ratio keeper: private trackers only.** Public trackers keep no ratio, so they are no longer counted or listed.

## v1.0.44.4 — 2026-12-15

- **SceneTime's rules** (from its rules page): every torrent seeds at least 72 hours, whatever the ratio (the app waits half a day more); bonus for every torrent seeding with no limit, so the 25 smallest keep seeding (change the number for more).
- **TorrentLeech's bonus** (from its bonus page): 0.04 points an hour for each torrent over 10 MB, in two groups of 100 places (more than 5 seeders; up to 5 seeders), with up to 10% more for size and 5% more for rare ones. Each group's places are filled on their own, so the app never keeps more of one kind than earns.
- **TorrentDay's rules** (from its rules page): seed to 1:1 or 72 hours (the app waits half a day more, as the site's count is what counts), bonus 0.2 points an hour for each of up to 15 torrents seeding, and a warning before 89 days without using the account.
- **Sturdier updates**: building the update now tries again when Ubuntu's download server is busy, instead of failing.

## v1.0.44.3 — 2026-12-15

- **Seeding for bonus points** (Settings → Download rules → Seeding goals). Trackers like IPTorrents pay bonus points for each torrent seeding, whatever its size, up to a number of torrents (IPTorrents: 0.2 points an hour each, up to 15). Give a tracker that number and exactly that many keep seeding: first the ones still short of their seeding goal, then the smallest finished ones (same points, least space). Stopped ones start again when places free up; the rest go once they have met their goal. The page shows how many places are filled and about how many points a day that makes. **Fill in IPTorrents** sets its rules in one tap (1:1 or 336 hours, 15 torrents, 0.2 points an hour).
- **Rules for every tracker**: **Fill in a tracker's rules** now knows IPTorrents, the whole AvistaZ network (AvistaZ, PrivateHD, CinemaZ, ExoticaZ, AnimeZ), FileList, TorrentLeech, BeyondHD, Blutopia, Aither, LST, OnlyEncodes, Fearnopeer, DesiTorrents, PassThePopcorn, BroadcasTheNet and MoreThanTV, and any other site running UNIT3D or Gazelle. Each says where its numbers come from (your rules, the same network, the site software's defaults, or other people's write-ups) so you know which to check. **Your trackers in Prowlarr** lists your private trackers with their rules ready, one tap each or **Add all**.
- **Two more ways trackers pay bonus**: **UNIT3D** (by the torrent's age, size, how long you have seeded it, and being its last seeder, as UNIT3D sites pay by default) and **Gazelle** (by size, seeding time and fewer seeders). Every torrent earns on these, so you choose how many of the best-earning ones keep seeding.
- **Each tracker pays bonus its own way**: choose "the same for each torrent" (IPTorrents) or the **AvistaZ formula** (by how many torrents are seeding, full at 100, plus extra for old torrents few others seed, big ones over 10 GB and huge ones over 99 GB). At least as many torrents as earn the full bonus always keep seeding, even after their goal; the ones earning extra get the places first. **Fill in AvistaZ** sets its rules: ratio 0.5 per torrent, full bonus at 100 torrents, keep seeding while fewer than 2 others seed it, and a warning when nothing was downloaded from it for 80 days (it deletes accounts with no download in 90).
- **Never leave a torrent few others seed**: per tracker, torrents with fewer than a set number of other seeders keep seeding (and are started again), whatever their goal.
- **Stop instead of remove**: a torrent that met its goal can now be stopped (kept, ready to seed again for bonus) instead of removed.

- **Downloads by tracker** (web page and app): a Tracker filter next to Category lists every tracker your torrents come from, with how many each, and each torrent shows its tracker. In the app, tapping a torrent's tracker shows only that tracker's torrents.

## v1.0.44.2 — 2026-12-14

- **What's new** now shows the changes of the version you are on under that version, instead of under "Coming next" (it did not understand four-part version numbers like 1.0.44.1).

## v1.0.44.1 — 2026-12-13

- **Gaps in shows** (Wanted → Gaps in shows, web page and app): shows with episodes missing between ones you have ("S02: 1–6, 8 here, 7 missing"), seasons that stop early, and seasons with nothing yet. Search for them in one go, or let it look every night (between 1 and 5, up to 60 episodes).
- **Request limits per kind**: besides "so many requests a week", an admin can now allow so many movies and so many shows (Users). People see what they have left on Requests ("You can ask for 2 movies, 1 show this week") and when the next one frees up.
- **Guest passes**: an invite (or a person, under Users) can end by itself after a day, a week, a month or a set number of days. When it ends, the person is signed out, cannot sign in again, and their Jellyfin account is turned off.
- **Leaving soon** (off until you turn it on: Settings → Download rules). Space rules that remove what was watched a while ago (or added long ago and never watched), only while free space is low if you want. Nothing goes without warning: a title is first on a **Leaving soon** row on Home for some days, the people who asked for it hear, and anyone can press **Keep it**. Someone who asked for a title and has not watched it yet keeps it from going. Removed files go to the recycle bin when it is on.
- **Movie night intro** (your profile in the app): before a movie in the app's player, one or two trailers, played straight from YouTube, of what is coming to your library or what you have not watched yet. Every movie, or Friday to Sunday only. **Skip** any time (or the back button); with no internet to YouTube the movie simply starts.
- **Live TV**: admins add channel lists (M3U, such as the free iptv-org lists for India, Hindi, news or kids, suggested on the page) under Settings → Apps → Live TV, with an optional programme guide (XMLTV). The channels play in the app (Live TV in the menu), and the lists are also added to Jellyfin as a tuner.
- **Wake and sleep the server** (Settings → Download rules, admins). The server can go to sleep in chosen hours when nothing is going on (nobody watching, nothing downloading, nothing being made smaller), and set its clock to wake up in the morning. It does this through SSH with a key it makes (add it once; on Unraid: Users → root → SSH authorized keys); **Test** checks it works. With the network card's address set, the app's **Can't reach your server** page has a **Wake the server** button (Wake-on-LAN; be on the same Wi-Fi).

## v1.0.44.0 — 2026-12-13

- **Ratio keeper** (Settings → Download rules; the app's Download rules too). Keeps every private tracker's ratio healthy:
  - What each tracker's torrents upload and download is counted from the torrent apps (a torrent removed later still counts). Enter the uploaded and downloaded totals from a tracker's profile page and the ratio shown is the site's own.
  - Each tracker is **Healthy** (download freely), **Watch** (prefer freeleech, keep seeding) or **Danger** (freeleech only, keep seeding everything), with how much can still be downloaded before its minimum ratio. You are told when one gets worse.
  - Tracker search results say **Good for your ratio** (freeleech, upload ×2, many people downloading it), **Fine**, or **Avoid** (it would take a tracker under its minimum, or nobody seeds it).
  - It can set Prowlarr for you: a tracker in danger searches freeleech only, and the healthier a tracker, the higher its priority, so Sonarr and Radarr pick it first. Everything is put back as it was when you turn it off.
  - While a tracker needs upload, its torrents keep seeding even past their seeding goals.

- **Much smaller updates.** Until now nearly every layer of the image was made again for each new version, so even a small update downloaded about 1 GB. Now each app is its own layer, made again only when that app has a new release (Ubuntu's and the apps' Python and Node security fixes: once a month). A GoatMediaStackarr update downloads only GoatMediaStackarr itself (a few MB) plus the apps that changed. The first update after this one is still a full download, once.

## v1.0.43.7 — 2026-12-13

- **Refract** (getrefract.app, a free tracker for what you watch): each person can connect their own Refract with a personal key (Settings → Account, or their profile in the app). Their Refract history comes in and counts as watched (Surprise me, For you), and what they finish in Plex (through Tautulli), Jellyfin, Emby and the app's player goes to their Refract history: once a day, and straight away from the app's player. The same play is never sent twice. **Bring in my Refract history** is also under Watched elsewhere.

- **Bedtime** for a profile (kids, usually): hours when nothing plays, every night or school nights only (Sunday to Thursday). Plex and Jellyfin streams stop with a message, the app's player waits, and the web page and app say it is bedtime. Set it under Settings → Users, or on the profile's page in the app.
- **🎲 Surprise me** (Home, web page and app): three titles from your library you have not watched, leaning to the genres you watch most. Choose a movie or a show, how long, a mood (funny, exciting, feel-good, thoughtful, scary, mind-bending) and family-friendly.
- **Follow an actor or director** (their page, web page and app): you hear when they have a new film or show, and with **Ask for their new ones by itself** it is requested for you (approved like your other requests). Checked twice a day.
- **Sleep timer** in the app's player: 15 minutes to 1½ hours, or at the end of this episode; the sound fades out before it stops.
- **Player languages** (your profile): the app's player starts in the first of up to three sound languages the video has (Hindi first, say), with subtitles if you want them. Smaller streams from Jellyfin carry that language too.
- **Torrents the tracker removed** ("unregistered"): with **Remove stuck downloads** on, a torrent its private tracker removed is taken out at once and searched for again, instead of waiting hours (qBittorrent).
- **Watched elsewhere** (Settings → Account, and your profile in the app): bring in Letterboxd's watched.csv, Netflix's viewing history or your connected Trakt account's history. Surprise me and For you then leave out what you have seen.
- **Kept episodes only while charging**: the phone saves the next episodes of a show on Wi-Fi while it charges (overnight, say), never over mobile data. On by default; switch it under Offline.

- **Skip intro and credits** (Android app player). While an intro plays, a **Skip intro** button shows; at the end credits, **Next episode** (or **Skip credits** on a movie or the last episode). It works when the media server knows where they are: Plex finds intros and credits itself, Jellyfin through its media segments or the Intro Skipper plugin, Emby through its intro and credits marks. Under the quality button, **Skip intros by itself** skips every intro without pressing anything. Videos saved on the phone do not have the buttons yet.

- **Family voting** (web page and Android app). On Requests, everyone sees what the others asked for (not who asked) and can vote with **I want this too**. Asking for something that is already asked for adds your vote instead of a second request. The most wanted come first; when two or more people want something its download goes to the front of qBittorrent's queue, and everyone who voted hears when it is ready (and when it is approved or declined). Admins can turn voting off, or have a request approved by itself when 2 to 10 people want it.
- **What uses the space** (Health, admins; web page and Android app): each library's size, the 25 biggest titles, how much came in over the last 30 days, how much each person's requests take, and when each disk is full at the pace of the last two weeks. The Android app's Health page now shows that fill-up forecast under each disk too.

## v1.0.43.6 — 2026-12-12

- **Fewer security warnings in the image.** Ubuntu's latest security fixes are installed while building; Audiobookshelf and Seerr get newer versions of the packages their releases bring with known holes (and Audiobookshelf no longer carries its build tools); the Python packages the apps bring along (urllib3, oauthlib, dnspython, soupsieve and others) are moved to their newest versions. Most warnings left are inside the .NET runtime that Sonarr, Radarr, Lidarr and Prowlarr ship with themselves, which only their own updates can fix (about 380 serious ones left, down from about 490 — most are the same runtime counted once per file).

## v1.0.43.5 — 2026-12-11

- **Library in pages** (web page and Android app): 120 titles a page instead of *Show more*, with page numbers (first, last and the ones around), previous and next, and **Per page** (60, 120, 240, 480 or 1,000; remembered). The count at the top says which titles you are seeing ("page 2 of 14, 121–240"). A big library stays quick because only one page is drawn.
- **Android, Library: sorting and filters.** Sort by name (A–Z or Z–A), date added, year (newest or oldest), rating, size, most missing or next episode; show everything, missing something, complete, monitored or not; filter by status and by genre (with how many of each). Search also finds genres and the network or studio.
## v1.0.43.4 — 2026-12-11

- **Fix file permissions** (Health, admins): when Sonarr, Radarr or another app says *Access to the path … is denied* or a folder is not writable, the file was made by another program or user. The new button gives every file in your media and download folders (and the apps' own library folders) back to the apps' user, with read and write rights; nothing is moved or deleted. On the Logs page, such a line has its own **Fix permissions** button for just that folder, and so do Health problems about permissions.
## v1.0.43.3 — 2026-12-08

- **Tracker websites fit your screen:** a site built only for computers (no phone layout, or a fixed desktop width) is squeezed to the width of your phone or window: page frames, wide tables and banners fit, long release names wrap, short columns (size, seeders) stay on one line. A small **Desktop view** button at the bottom switches back to the site as it is (pinch to zoom) and is remembered for that site; **Fit to screen** switches again. Sites with their own phone layout keep it.
## v1.0.43.2 — 2026-12-08

- **RSS takes less room** (web page and Android app): Articles, Feeds and Rules are a drop-down menu, on one line with the feed and category menus. On the web page each article's **Mark read** and **Download** are small icons, Mark all as read and Refresh are icons next to the filter, and the selection bar at the bottom shows only icons.
- **Data plan** (Downloads, Data per day; admins): **Reset** on the day your internet plan starts, and a fourth box counts what came in and went out since then (torrents and Usenet). It renews on that day every month by itself; change the day in the list next to it, or turn it off. On the phone, the data card shows the plan's month, and **Reset** is under the days when the card is open.
- **Android, RSS, selecting articles:** no more card taking half the screen. The line under the feed and category menus turns into the selection's own line: Cancel, how many are picked, Select all, and **Mark read** and **Download** as icons (Download goes into the category picked in the menu). Mark all as read is an icon too.
## v1.0.43.1 — 2026-12-07

- **Android, RSS:** the feed and the category are two drop-down menus on one line, instead of rows of buttons that pushed the articles down. The category picked there is used for downloads (one article, or several selected).
- **Seven more apps**, each off until you switch it on (Unraid template, *App:* switches), and each also connectable from outside the container under Settings, Apps:
  - **Transmission** (torrents) and **NZBGet** (Usenet): added to Sonarr, Radarr and Lidarr by themselves; the Downloads and Usenet pages, Home and the phone app show them like qBittorrent and SABnzbd. They follow qBittorrent and SABnzbd onto the VPN.
  - **Emby**: a media server like Jellyfin (port 8097), downloaded on first start and set up with its libraries and an admin login. Everything that works with Jellyfin works with it: Continue watching, Recently added, title pages, watch parties, offline saving.
  - **Audiobookshelf** (port 13378): audiobooks and podcasts, set up with Audiobooks and Podcasts libraries; Home shows Continue listening and Recently added.
  - **Kometa**: Plex collections and poster badges every night, picked on the Stack page (Save and run now).
  - **Byparr**: a Cloudflare helper like FlareSolverr that gets through on more sites, added to Prowlarr by itself.
  - **Wizarr** (port 5690): invite links that make an account on Plex, Jellyfin or Emby; the Users page makes them once Wizarr is added under Settings, Apps.

## v1.0.43 — 2026-12-06

- **Android: titles open their own page instead of playing straight away.** Tapping something in Continue watching, or in the new **Recently added to Plex** row on Home, opens a page with the poster, what it is about, and:
  - **Resume from 43:12** (or **Play**), and **Play from the start**;
  - **Save to this phone** with a size to pick, and **Play on a TV**;
  - **Open in Plex** (or Jellyfin);
  - for a show: its seasons and episodes (an episode opens its own page), **Play** for the next episode, and **Keep the next episodes on this phone**.
- **Picking downloads or RSS articles no longer pushes the list down:** the actions for what is picked float at the bottom of the screen instead of taking rows at the top. On a phone they are icons, sit above the bottom bar, and scroll sideways if they do not fit.
- **Health: each app's problems fold away.** A panel shows its app, how many things to check and an arrow; the arrow (or the heading) shows or hides them, and the page remembers which ones you opened. "Needs attention" folds the same way.
- RSS articles on a phone: the title has the width of the row instead of a narrow column. The demo has a pretend feed to try the RSS page with.
- Pages no longer keep an empty transform after their opening animation, which stopped floating bars from staying on screen.
- **One search for shows and movies:** Add now looks in Sonarr and Radarr at once; each result says Show or Movie, and All / Shows / Movies narrows them. The list next to the box still searches just shows, just movies, or one app.
- **The library shows shows and movies together:** "Shows and movies" is the default, with All / Shows / Movies (and how many of each) next to the search. Picking one app from the list shows only that library, as before. Selecting several titles works across both apps; changing the quality profile needs titles from one app.
- **Show and movie pages, more like Sonarr's and Radarr's:**
  - **Refresh** in the toolbar: Sonarr or Radarr looks the title up again and scans its folder, then the page shows what they found.
  - **The quality profile can be changed right on the page:** its label is a list of the app's profiles.
  - **The network (shows) or studio (movies)** has its own label.
  - **Every ID link** (IMDb, TMDB, TVDB, Trakt, Sonarr/Radarr) shows the same small "opens in a new tab" mark, since they all do. Before, only Trakt had it.
- **Search for this episode searches right away.** On a show's page, the magnifier next to an episode starts the search there, instead of opening the episode's page. The episode's title opens its page.

## v1.0.42.8 — 2026-12-06

- **Fixes from a review of the new features:**
  - **Space saver:** the same file could be started twice, if the next check came while a finished file was still being checked and swapped. A file is now taken until its swap is done.
  - **Space saver:** a half-made file left by a run that never finished (the server restarted while encoding) is cleared after a day.
  - **Space saver:** the panel says plainly that the old file is deleted, not kept, when the recycle bin is off.
  - **Recyclarr:** it is downloaded from GitHub, and now runs with only what it needs (no other passwords or keys from the container's settings).
  - **Filmography:** a person's details are kept for a day at most, not a week, so browsing many people doesn't hold on to memory.
  - **FAQ:** links can only go to a web address or another question.

## v1.0.42.7 — 2026-12-06

- **A Sonarr or Radarr link next to the IMDb, TMDB, TVDB and Trakt links** on every title page: shows, movies, episodes (Sonarr's page for the show) and Discover's title page when the title is in your library. Discover's title page now shows those ID links too. The Sonarr/Radarr link is for admins.

- **Android player: previous and next.**
  - On an episode, next goes to the next episode. Previous goes back to the start, or, in the first few seconds, to the episode before. At the end of an episode the next one starts by itself.
  - This works for episodes played from Plex or Jellyfin and for episodes saved on the phone.
- **Android player: Save to this phone.** A Save button at the top of the player keeps what's playing for offline viewing, at the quality it's playing, so you can save from wherever you started playing. Saved videos are under Offline, as before.

## v1.0.42.6 — 2026-12-05

- **Tracker websites open right inside GoatMediaStackarr** (Downloads → Trackers → Open): the site fills the page under a small bar with Trackers (back), Home and New tab buttons, with the menu still beside it. Before, sites opened in a new browser tab. A search result's page opens the same way when that tracker is one of your websites. It's still sandboxed: the site's scripts can't reach GoatMediaStackarr or your sign-in, and every download or magnet button goes straight to qBittorrent.

## v1.0.42.5 — 2026-12-01

- **Space saver** (Settings → Download rules, off until switched on; also in the Android app): big video files are re-encoded to H.265 at night, which takes about half the space for the same picture.
  - **When:** one file at a time, at the lowest priority, between the hours you choose.
  - **Which files:** those above a size you set, in the folders you choose (every folder except music by default).
  - **Quality and speed:** Smaller files, Balanced or Best picture. It uses Intel/AMD or NVIDIA graphics when the container has them, and the processor otherwise.
  - **Safety:** the new file must be as long, keep every audio and subtitle track, and be at least 15% smaller. Only then does it take the old file's place, and the old file goes to the recycle bin. Sonarr or Radarr is asked to rescan the title.
  - **Left alone:** HDR and Dolby Vision files, files already in H.265 or AV1, and files still shared with a seeding torrent.
  - **What you see:** how much space was saved, what's waiting, the file being worked on with its progress, and why files were left as they are. *Run now* and *Pause until tomorrow night* buttons; a notice each morning with what the night saved.

- **Try it before installing:** `docker run --rm -p 2806:2806 -e DEMO=true ghcr.io/bdlnaredi/goatmediastackarr` starts only the web page with made-up data (sign in as demo / demo-mediahub). No apps run and nothing is kept. See *Try it first* in the README.

## v1.0.42.4 — 2026-11-30

- The Android app's build no longer fails when Maven Central has a hiccup: the part the screen tests download is kept between builds, and the second try waits a moment.

## v1.0.42.3 — 2026-11-29

- **New download rules, each with its own on/off switch** (Settings → Download rules; all off until you switch them on):
  - **Stuck downloads:** a download with no progress for hours (6 by default), or stuck on "downloading metadata", is removed. Its release can be blocklisted and Sonarr or Radarr can search for another. By default only what Sonarr, Radarr or Lidarr asked for is touched.
  - **Disk guard:** downloads (torrents and SABnzbd) pause when the downloads or media disk has less than a set amount free, 20 GB by default. They carry on by themselves once there is room again, with a notice each time.
  - **Recyclarr:** keeps Sonarr's and Radarr's quality sizes and a quality profile to the TRaSH Guides' recommendations. Choose WEB-1080p for shows, and HD, 4K or both for movies. It's downloaded the first time it's switched on and runs once a day; *Update now* runs it straight away, and *What it said* shows the result.
- **Stop public torrents when done** now works with ruTorrent and Deluge too, not only qBittorrent.
- **Android: Download rules**, under the Server menu: on/off switches for all of these and for how Remove works.
- The image now includes git, which Recyclarr needs.

- **Titles, people and library items open as pages of their own** (web). Every title, cast member and "More like this" poster opens as a full page in place of the current one, with the menu still beside it. Before, these opened as layers stacked over the page.
  - Each page has its own address: `/title/movie/…`, `/person/…`, `/library/tv/…`.
  - The browser's Back and Forward move between pages, a refresh stays on the page, and the address can be bookmarked or shared.
  - Ctrl-click or middle-click opens a page in a new tab.
  - The Back button on a page goes back the same way. A page opened straight from its address goes back to its section.

## v1.0.42.2 — 2026-11-28

- **Filmography: two tabs, and much faster** (web and Android):
  - **Known for** shows a person's best-known titles first. Ranking is by how many people rated each one; guest spots, playing themselves, talk shows and unreleased titles are left out.
  - **Complete career** lists every title year by year with small posters, as All, Movies, Shows or In your library, 80 at a time.
  - The server keeps a person's details for an hour, so pages open quickly. The web page also starts fetching when you rest the pointer on a cast member.

## v1.0.42.1 — 2026-11-28

- **Stop public torrents when done** (Settings → Download rules): a torrent from a public tracker is stopped as soon as it finishes downloading, instead of seeding on. You can pick categories; with none ticked it applies to every category. Private-tracker torrents keep seeding toward their goals. The app knows public from private by qBittorrent's own flag, and anything it can't tell about is left alone. A torrent you start again by hand, or one tagged `keep-seeding`, keeps seeding.

## v1.0.42 — 2026-11-28

- **Removing downloads**: Remove asks in one dialog instead of two pop-ups. You can keep or delete the files, **also remove it from Sonarr / Radarr** (off their queue), **blocklist the release** and **search for another**. The same choices are in the Android app.
  - Tick boxes select several downloads at once, and Shift-click takes every download in between.
  - Removed downloads leave the list at once while the removing carries on in the background, so the page no longer waits or freezes.
  - Settings → Download rules → **Removing downloads** turns each part on or off and sets which boxes start ticked.
- **Finished downloads removed by themselves, after import and seeding**: *Remove after the tracker's seeding goal* has a new choice, *Also when the download app has finished seeding it*. It uses qBittorrent's own share limits for trackers without a rule. Still nothing is removed before Sonarr or Radarr has imported it.
- **Less memory** (`GOAT_LOW_MEMORY`, on by default, in the template's advanced view):
  - Every app gets fewer memory pools.
  - Sonarr, Radarr, Lidarr, Prowlarr and Jellyfin get a smaller .NET heap that gives memory back sooner.
  - GoatMediaStackarr no longer keeps every search's answer for good.
- **A smoother Downloads page**: a long list shows 150 at a time (with *Show more*). Each second, only the rows that changed are redrawn, and rows off the screen are skipped.

- **Show and movie pages laid out like Sonarr's and Radarr's** (every style): a toolbar of actions across the top (Back, Search, Interactive search, Monitor all, Remove, open in Sonarr/Radarr), then a band with the backdrop behind the poster, the title and year, the facts, labels (Path, Size, Quality profile, Status, Episodes), the IDs and the overview. A show's seasons are blocks with their own monitor switch, have/total count, size and buttons, and each opens to a table of its episodes (number, title, air date, status).
- **Arr style: pages open beside the side menu.** A show's or movie's page used to open behind the side menu; it now opens to the right of it, under the top bar.

## v1.0.41.1 — 2026-11-25

- **The FAQ in the web page and the app**: Settings → Help → **FAQ** (web page) and ☰ → **FAQ** (Android app) show the questions only, in sections; tap one and its answer opens under it. A search box finds questions by their answers too, and the sections at the top jump to their questions. It is the same FAQ as on GitHub ([docs/FAQ.md](docs/FAQ.md)), read from the server, so it is never out of date.

- **FAQ** ([docs/FAQ.md](docs/FAQ.md)): installing, signing in, turning apps on and off, setting up each app (Plex, Tautulli, FlareSolverr, Unpackerr, cross-seed, autobrr…), watching Plex from outside your home with Plex and Tautulli in the container, reaching everything from outside, the VPN, downloads, requests, the Android app, backups, updates and CPU use. Linked from the README.

## v1.0.41 — 2026-11-24

- **Settings, redesigned** (like Sonarr's settings, in every style). Settings opens on a start page listing every section under You, Server, Care and Help, each with what it is for. Each section has its own page: the sections down the side on a computer, the section's parts as headed groups instead of boxes, names in front of their fields on wide screens, and "‹ Settings" back to the start. On a phone the start page is the menu. Addresses: `/settings` is the start page, `/settings/acct` your account, and so on.

- **New style: Arr** (Settings → Appearance → Style), laid out like Sonarr and Radarr: a header bar across the top with the name, search and you; the sections down a dark sidebar, the open one showing its pages under it; the page title as a toolbar strip; flat 4px corners, posters edge to edge, Sonarr's greys and blue (any accent colour still works). Light keeps the dark header and sidebar. On a phone it uses the menu at the bottom, in the same colours.

- **A switch for every app** in the Unraid template: *App: Sonarr*, *App: Plex*, *App: Unpackerr*, *App: cross-seed*, *App: autobrr* and the rest, each true or false, instead of typing names into *Apps to run*. `GOAT_APP_<NAME>` outside Unraid. *Apps to run* still works: when it holds a list of your own it keeps deciding (so updating the template cannot turn your apps on or off); empty it to use the switches. The log names the apps that run at every start.
- README: every app in one table near the top, and *Switch apps on and off* right after Install.

## v1.0.40 — 2026-11-23

- **Android app: a side menu.** ☰ at the top left of Home, Discover, Library and Downloads (or a swipe from the left edge) opens it: the apps of your stack first, each opening its page in the app (Sonarr and Radarr their library, qBittorrent and SABnzbd their downloads, Prowlarr the indexers, Bazarr subtitles, Lidarr music, Tautulli stats, Seerr requests, Unraid its page; the others their own web page), then every other page, and Settings at the bottom. It replaces the More tab, so the bar at the bottom has four.

- Logins made for you (Stack page) are only made and shown for the apps that run: no Jellyfin admin password when Jellyfin is not in *Apps to run*, and the same for qBittorrent, ruTorrent and Deluge. A login made before is kept (hidden), so turning the app on again still works.

## v1.0.39 — 2026-11-23

- Copying backups to the cloud failed with "permission denied" for the backup of the stack made before an update. That backup was made at start as root and kept unreadable to GoatMediaStackarr; every backup of the stack now belongs to the app user, and ones already there are fixed at the next start.
- Category speed limits: changing or removing a limit while a regular check was running could leave the old limit on a torrent for a few more seconds. Checks now take turns.

- Backups keep exactly the number you set, newest first. Backups of the whole stack made with Back up now (and the copies made before an update or a restore) were kept up to 20 and never counted; now they count with the scheduled ones. Automatic backups of GoatMediaStackarr's settings kept 3 more than set, and a copy from before a restore was never removed. Older ones are cleared at the next backup.

- "Back up to the cloud now" copies in the background. It used to keep the page waiting until the whole stack's backup had uploaded, which can take many minutes; a proxy in front (Cloudflare gives up after 100 seconds) then ended the wait, and the page said only "Something went wrong". The button now shows it is copying (you can leave the page), then the result or the real error. Errors with no message from the server now say what happened (for example, Cloudflare giving up).

- One-tap Google Drive asks Google for Drive access only. Before, it also asked for your email address, so Google's page showed a box for each, and if the Drive box was left unticked, backups failed with "Request had insufficient authentication scopes". A sign-in without Drive access is now refused with a clear message, and that error from an older connection says to disconnect and connect again.

## v1.0.38 — 2026-11-23

- **Google Drive can connect in one tap** (Settings → Backup → Google Drive): Google's page opens, you allow access, and you are sent straight back to GoatMediaStackarr, connected, with your Google account shown. No address to copy and paste. It needs your own Google app: set *Google client ID* and *Google client secret* on the container (Unraid: advanced view; the description links to Google Cloud and says what to set). It only gets access to the files GoatMediaStackarr puts in your Drive, and passes through a small page on GitHub Pages that sends you back to your own GoatMediaStackarr. Without them, Google Drive connects with the pasted address, as before.

- Connecting Google Drive or OneDrive for cloud backups is more forgiving. The address can be pasted whole, without `http://`, cut short, or as the code alone, and pasting it connects straight away (no Connect button needed). It keeps working if the page was reloaded, Google Drive was pressed again, or the server restarted while you were signing in; before, any of these made the pasted address fail. The sign-in waits 30 minutes. A sign-in helper left over from before a restart no longer blocks the next one ("rclone did not start signing in"), and a code that is too old says to sign in again.

- qBittorrent's page did not add uploaded .torrent files (since v1.0.36): the file was chosen, but the torrent never appeared. The page's qBittorrent session was dropped on its way through GoatMediaStackarr, and qBittorrent keeps an uploaded file in that session until the page adds it. The session is passed on again. Phone apps signed in at `/engines/qbittorrent` now keep one qBittorrent session each, instead of starting a new one on every call.

## v1.0.37 — 2026-11-19

- Tautulli opened on its login page: Tautulli 2.19 sets a random password on its own and writes it only to its log. The built-in Tautulli now gets a password GoatMediaStackarr knows, and Open on the Stack page signs you in with it, as before. A password you set in Tautulli yourself is left alone. Phone apps still use Tautulli's API key at `/engines/tautulli`. Tautulli also no longer reports its settings file as damaged on a first start.

## v1.0.36 — 2026-11-19

- qBittorrent in other apps: phone and desktop apps for qBittorrent (nzb360, qBitController and the like) could not sign in, because the built-in qBittorrent is only reachable through GoatMediaStackarr's page. They now sign in at this page's address plus `/engines/qbittorrent` with the qBittorrent login from Stack → Logins made for you. After 8 wrong passwords that address waits 10 minutes.

- Android: a video player in the app. A tap on Continue watching on Home plays the title right there, from where you left it (a long press still opens Plex or Jellyfin). Seeking, audio and subtitle tracks, speed, picture-in-picture when you leave it, and it remembers where you stopped. On Wi-Fi it plays the original file; on mobile data Plex or Jellyfin makes it smaller as it plays (the quality button switches between original, 1080p, 720p and 480p). More → Offline gets Play here, and saved videos play in the app too. The phone gets a short-lived link from the server, never a Plex or Jellyfin key. Played to the end, it is marked as watched (in Plex for the owner's account).

## v1.0.35 — 2026-11-18

- Before an update: at each start, every app whose version changed gets a backup of its settings before it runs ("Before an update" under Settings → Backup, with the versions; the newest 3 are kept). Put back undoes an update that spoiled something.
- Maintenance window (Settings → Backup): a quiet time when backups, library scans, the duplicate scan and the season-pack search run together, never while someone is watching.
- Lists you follow: an IMDb, Letterboxd or Trakt list or watchlist; what is added to it is requested, at most so many a week.
- Because you watched: works from Plex itself when there is no Tautulli, and each suggestion has Not interested.
- App, Offline: keep the next episodes of a show saved (over Wi-Fi), the watched ones deleted.
- App: Chromecast. Play a Plex or Jellyfin title, or a saved video, on a TV.

- When the disk with the settings folder is full, the dashboard no longer stops at start: it keeps running, says so in the log and on the Health page, and saves again once there is room.
- Recycle bin: nothing more goes into it on a disk that is over 90% full (deleting frees the space at once there), and what waits in it on such a disk is deleted for good, oldest first, until there is room.

## v1.0.33 — 2026-11-17

- Watch together: finding a title on Plex failed with "Cannot access 'plex' before initialization". Fixed.

## v1.0.32 — 2026-11-17

- Unraid: running containers with a web page have an Open button (web and app).
- Quiet hours: each person chooses hours when only problems make a sound on their phone and in their browsers; the rest arrives silently. Alert channels can have quiet hours too: what can wait is held and sent as one message when they end, and you choose what still comes through (the VPN going down, a disk problem…).
- Upgrades (Health, and in the app): movies and episodes below the quality their profile wants, with a search for one or all. Admins hear once a week how many there are.
- Season packs (Settings → Download rules): a finished season missing several episodes is searched as a whole season, so Sonarr takes a season pack.
- Watch together: a watch party for a movie or episode on Plex or Jellyfin. The invited get a notification with a page to open it and see how far everyone is from the host.
- App, Offline: save a movie or episode on the phone, made smaller by Plex or Jellyfin (or the original), to watch without the internet.
- App on Android TV: Play next on the home screen has what you were watching, and a row "New in your library" is added.

- App: three new home-screen widgets. Downloads shows the three busiest downloads with progress bars and time left, with Pause all and Resume all buttons. Server (admins) shows whether every app answers, the VPN and the fullest disk. Shortcuts opens Search, Discover, Requests or Downloads in one tap.

- Recycle bin (Health, and More → Recycle bin in the app): torrents deleted with their files, files deleted from a title, titles removed with their files and duplicate copies wait there for 7 days (choose 1 to 30, or off) before they are gone. Put back returns the files and adds the torrent to qBittorrent again, or the title to Radarr or Sonarr, as it was. Files are moved within their own disk, so this is instant even for large films.
- App: share a magnet link, a .torrent file, or an IMDb or TMDB page from another app to GoatMediaStackarr. Links and files are added as downloads (choose the app and category); pages open that title's page. Opening a magnet link or a .torrent file also offers the app.

## v1.0.31 — 2026-11-17

- App, Downloads: the top takes far less room and scrolls away with the list, so the screen is filled with downloads. Today's and this week's totals and the speeds right now share one card; category and order are small menus on one line; Pause all, Resume all, Categories and Speed limits are in the ⋮ menu next to + (Add a link).

## v1.0.30 — 2026-11-15

- Publishing a version works again: the security check before publishing scanned the arm64 image as if it were for Intel/AMD, could not find it, and stopped v1.0.29 from being published even though nothing was found. Each image is now scanned as its own type, and a scan that cannot run says so instead of reporting security holes.

## v1.0.29 — 2026-11-15

- Security updates found by the first scan: the newest certifi (trusted certificate authorities; an older list still trusted a compromised one) for Bazarr, SABnzbd and Deluge, and PyJWT 2.14 for SABnzbd (an older one let a wrong key pass). Two holes in the ASP.NET Core runtime that Radarr, Lidarr and Prowlarr carry inside their own releases can only be fixed by their next release; they are listed in `.trivyignore` until mid-January, and the weekly rebuild takes those releases when they come.
- **Security scan of the image**: every build is scanned with Trivy for known security holes (CVEs) in everything inside it (Ubuntu's packages and every app). All of them are listed in the repository's Security tab on GitHub. A build fails, and a version or the weekly `latest` is not published, while there is a **critical** hole that already has a fix; holes that don't apply here can be listed in `.trivyignore` with the reason.
- FlareSolverr downloads on its first start even when GitHub's API turns the request away (it allows 60 an hour per address without a sign-in, and shared addresses run out); it then finds the newest version from the release page instead of saying "Cannot reach GitHub" every minute.
- **Security**: files File Browser hands out (downloads, previews and share links) open sandboxed, so a web page or picture with scripts in it (one that came with a torrent, say) cannot run as GoatMediaStackarr's own site and act for whoever opened it. Share link downloads are counted only when the link exists and the download worked, the count is kept small and written to disk at most once a minute, so nobody can make it grow or keep the disk busy by asking for made-up links. PINs and passwords are compared in constant time.
## v1.0.28 — 2026-11-15

- **Cloud backups go to Google Drive, OneDrive or iCloud Drive** (Settings → Backup → *Copy backups to the cloud*), instead of S3 and WebDAV, which are gone (a copy set up that way stops, and the page says so). Google Drive and OneDrive connect through their own sign-in page: allow access, then paste the address you are sent to (it does not open; that is expected). Google Drive is only given access to the files GoatMediaStackarr puts there. iCloud Drive connects with your Apple ID, its password and the 6-digit code Apple shows on your devices; Apple asks for a new code about once a month, and Advanced Data Protection has to be off. rclone, now in the image, does the copying.
- **Plex invites**: an invite link can be for Plex accounts only (Settings → Users → Invite links → *Plex accounts only*; every invite is, while Plex only is on). Whoever opens it presses **Join with Plex** and signs in on Plex's own page: their profile is made from their Plex account, with the apps and rights of the invite, the invite's Plex libraries are shared with that account, and they sign in with Plex from then on (no password). Someone who already has a profile with that Plex account is just signed in. It works even while Sign in with Plex is off.
- **Plex only** (Settings → Users → Sign in with Plex): everyone but admins must sign in with Plex. Their password and passkeys stop working, profiles signed in another way are signed out when it is turned on, and the sign-in page (and the app's) shows *Sign in with Plex* first, with the name and password folded away under *Admin? Sign in with your password*.
- **Ratio and seeding** (Downloads → *Ratio and seeding*): per tracker, how many torrents, how many are seeding, what was uploaded and downloaded and the ratio, and each tracker's seeding rule. Below, every finished torrent that has not met its tracker's rule yet, with what it still needs, and **Resume** for one that stopped seeding. The rules are the ones under Settings → Download rules → Seeding goals (removing by itself can stay off).
- **No accidental hit and runs**: removing a torrent that has not met its tracker's seeding rule asks first, on the web page and in the app, saying what it still needs. *Needs attention* on Health lists finished torrents that are not seeding (paused, stopped, failed) but still need to.
- **Watching now**: a stream being converted says why (for example "video HEVC → H264, by the processor (slow)" for Plex, or "because of the video format" for Jellyfin). Jellyfin viewers can be sent a **Message** on their screen, and *End stream* shows them the reason first. The Android app's Home shows how each stream plays and has **End stream** (and Message for Jellyfin) for admins.
- **Duplicate copies** (Health, admins): finds a second video in a movie's folder (an old copy left after an upgrade), an episode twice in a show's folder, and a movie in two Radarrs, biggest first, with the space it would free. Copies Sonarr and Radarr use are never deleted; the others are deleted with one click, and a movie in two Radarrs can be taken out of one (kept out with an import exclusion). Samples, extras and featurettes are not counted.
## v1.0.26 — 2026-11-14

- **Titles in your library open their library page**: a movie or show that is already in Sonarr or Radarr (added from Search or Discover, or a request that was approved) now opens its full library page from Discover, Search, Requests, Home, the watchlist and More like this, on the web page and in the app: seasons and episodes, files, monitoring, searching, Choose a release, subtitles, cast and More like this. Before, it opened the short title page with an *Open in library* button. A title just added, or a request just approved, counts straight away. Request titles on the Requests page can be tapped now too.
- **Speed limits on a schedule**: a category's limit can be for some hours and days only (Downloads → Categories and tags → *Speed limit*: From, To and the days), say 09:00–23:00 on weekdays. Past midnight works (22:00 to 07:00). Outside those hours the category has no limit of its own; the list says "(not now)".
- **Speed limits in the Android app**: Downloads → **Speed limits** sets qBittorrent's own limits (and the alternative ones) and each category's, with its hours and days.
- **Unlock with fingerprint or face** in the Android app (Settings → Account, once a PIN is set): the PIN screen asks for your fingerprint or face straight away; *Use PIN* or the keypad still work.
- **cross-seed's paused trackers on Health**: *Needs attention* names each tracker cross-seed has paused, why ("too many requests", or an error) and until when, with **Restart** to search it again now.
- **Shared links** (Stack page → File Browser → *Shared links*): every File Browser share link with its end date, whether it has a password, and how often it was downloaded (counted from this version on); copy the link or its direct download link, open it, or remove it.
## v1.0.25 — 2026-11-12

- **PIN**: a 4-digit PIN asked for whenever GoatMediaStackarr is opened on a device that is already signed in. Create, change or turn it off under Settings → Account (web page) or Settings → Account → PIN (app). The web page asks for it in a new tab or window, when the browser is opened again, and after 5 minutes away; the app when it is opened and when it comes back after a minute away. Your password still signs you in, and right after signing in no PIN is asked for. 5 wrong PINs sign that device out. Forgot it? *Forgot your PIN? Sign out*, sign in again, and set a new one (within 15 minutes of signing in, the current one isn't needed).
## v1.0.24 — 2026-11-11

- File Browser opens your media and downloads folders again. Newer File Browser versions refuse to follow its links to them ("403 Forbidden") unless told to, and now they are.
- File Browser's share links work for anyone you send them to, without signing in to GoatMediaStackarr: the share page and the file's direct download link (`…/engines/filebrowser/api/public/dl/…`). Everything else in File Browser is still for admins only.
- cross-seed: restarting it (on the Stack page, or the container) starts every tracker afresh. cross-seed pauses a tracker for an hour or more after an error or "too many requests" and remembered that across restarts, so new torrents were skipped as "filtered by temporarily disabled indexers" with no way to undo it.
- A category's speed limit can also be set in Downloads → **Categories and tags**: each category shows its limit and has a **Speed limit** button.

## v1.0.23 — 2026-11-11

- Speed limits per category for qBittorrent (Downloads → Speed limit settings → Per category): a download and an upload limit in KB/s for all of a category's torrents together. qBittorrent itself only has one limit for everything and one per torrent, so every minute GoatMediaStackarr shares the category's limit out among its torrents that are moving data (a stalled one doesn't take a part away from the others). A torrent moved to another category, or a limit taken off, gets its own limit removed again.
- RSS shows new articles by itself, on the web page and in the Android app: the articles and the feeds' unread counts are checked again every minute (and when you come back to the page), and a few times in the seconds after **Refresh feeds**, as qBittorrent fetches them. Before, the list stayed as it was when opened, and Refresh feeds in the app didn't reload it at all. What you typed in the filter, ticked or scrolled to stays as it is.

## v1.0.22 — 2026-11-11

- The README is rewritten: a tour led by new screenshots (Logs, Suggestions, a request's conversation, Year in review, Replace cam copies, the status page) and the Android app, a section for the people who use your server, and answers to common questions. Nothing was left out.
- cross-seed looks for a torrent on your other trackers the moment it finishes in qBittorrent, single episodes included. Before, it only searched on its daily schedule and left single episodes out, so a torrent you had just downloaded, already on another tracker, could wait a day or never be cross-seeded. Downloads → a torrent → Find on other trackers asks it to search that torrent now, even one searched lately or older than two weeks.
- Replace cam copies (Settings → Download rules, off until turned on): a movie you only have as a cam, telesync or telecine copy (workprint can be ticked too) has that file deleted a day before its digital or Blu-ray release, whichever is first (the number of days can be changed), and Radarr searches for a proper copy. Checked every hour; the page lists each such copy and when it goes, and what was done shows there and on Health. Movies without a release date are kept. Everyone who can watch (not kids profiles) is told in a few words why the movie is gone for now and when the proper copy comes; whoever requested it is told it was their request.
- ruTorrent starts again when its session folder belongs to another user ("Could not lock session directory: Permission denied"), after a restore or copy done as root, say. At every start, folders inside each app's folder are now given back to the user the apps run as, not only the app folder itself and the files directly in it; and rTorrent's whole folder is checked before it starts.
## v1.0.21 — 2026-11-11

- VPN with PIA: when PIA's website cannot be reached to sign in (the network's DNS fails or blocks privateinternetaccess.com), it signs in through the region's own PIA server by its address instead, as PIA's own scripts did, so it can still connect. And the reason a PIA connection fails is written to the VPN's log (Logs → VPN) and shown on the Stack page; before, it could be left out of both, with only "Connecting to PIA" again and again.
- FlareSolverr no longer stops with "Error getting browser User-Agent ... Temporary failure in name resolution". Its Linux build downloaded a chromedriver at every start, through the VPN, and gave up when that lookup failed. The container now downloads the matching chromedriver itself, once per browser version and outside the VPN, so FlareSolverr starts without going online.
## v1.0.20 — 2026-11-11

- Unraid template: the overview now names every app the container can run (ruTorrent, Deluge, Unpackerr, cross-seed, autobrr and File Browser too), Apps through VPN says which apps follow qBittorrent and Prowlarr onto the VPN, and five settings that were only in the README are in it now: VPN DNS, DNS for the apps, File Browser, Logs for each app and UMASK.
- Health: pressing Test indexers again (or any button, or anywhere on the page) no longer also opens an empty Import to library window that said it could not import. The button now only tests the indexers.

## v1.0.19 — 2026-11-09

- Alerts from the logs: admins are told when an app keeps writing errors (5 in 15 minutes unless changed under Settings → Alerts → Errors in the logs), with the last error. Once per app, then not again for 6 hours.
- App updates (Stack page): which apps in the image have a newer release out, from each app's releases on GitHub, with what each one changed. Checked twice a day, with a Check now button, and admins are told once per new version (the "Newer app versions out" alert). The image is rebuilt every Monday with them.
- Disk space forecast (Health): under each disk, when it fills up at the rate of the last two weeks, with a small chart of free space. Free space is noted once an hour. Admins are told when a disk will be full within 14 days (changeable under Settings → Alerts → Space running out; the "Disk filling up soon" alert).
- Conversations on requests and problem reports: the person who asked and the admins write back and forth ("can you get the 4K one?"), and each side is told in the bell, on the phone and through the admins' alert channels. A done report opens again when its person writes.
- Report a problem with any title in the library (on its page): will not play, wrong language, bad copy. The admins are told and can write back. Before, only your own requests could be reported.
- Status page for friends (Settings → Status page, off until turned on): /status shows, without signing in, whether Plex or Jellyfin, Requests and new downloads are working, with the last two days and your own message. You pick the apps; nothing else about the server is shown.
- Notifications in the browser: Settings → Account → Turn on notifications here sends what the bell says to that browser even with the page closed, on a computer, Android, and iPhone or iPad (iOS 16.4 or newer, added to the Home Screen). Tapping one opens the page it is about. Install as an app is on the same panel where the browser allows it.
## v1.0.18 — 2026-11-09

- Logs (Server menu, admins; also in the app under More): read what every app is writing. Pick one app or all of them together in time order, newest at the bottom, with each line's time, app and level. Show only problems or errors, find a word, follow new lines every 5 seconds, copy or save them as a file. The apps of the stack, the VPN and GoatMediaStackarr itself now each keep their own log in /config/logs/<app>/ (about 3 MB each, and the container's log still has every line). Apps you added are read through their APIs: Sonarr, Radarr, Lidarr, Readarr, Prowlarr, qBittorrent, SABnzbd, Bazarr, Tautulli and Seerr. Each app on the Stack page has a Logs button that opens its log.
## v1.0.17 — 2026-11-09

- Upcoming leaves out episodes and movies that are already downloaded in the quality they should be (they still show while Sonarr or Radarr wait for a better copy). On the web, in the app and in its widget.
- Stats: only admins see everyone's viewing. Anyone else sees their own plays, charts and history, and at the bottom the server's most watched movies and shows and most active viewers, counted only in the libraries they can open. Before, someone with a password account (not Sign in with Plex) saw the whole server.
- Stats and Year in review never show a title hidden from that person: hidden labels, tags (collections), genres or ratings, the label and rating limits set in Plex itself, and kids profiles' ages. It still counts in their own totals.
## v1.0.16 — 2026-11-08

- Suggestions (in the Server menu, and More in the app): anyone can suggest an idea or report a problem, and vote for the ones they want too (most wanted first). Admins send them on to the project's GitHub Issues: in one click with a GitHub token saved on that page, or without one by opening GitHub's new-issue page already filled in. Names are not sent unless the admin turns that on.
- Import finished downloads (Settings → Download rules): each download waiting to be imported has a **Don't import** button that takes it off the list for good, and **Don't import any** clears them all at once. They stay in Downloads. A download you removed from qBittorrent no longer stays on the list as waiting.
- autobrr's page and API work behind /engines/autobrr (autobrr ignored that address for its API until told otherwise). Existing autobrr settings are fixed on the next start.
- Trakt and Letterboxd (Account): connect your own Trakt and your watchlist stays the same in both places (added or removed on either side), and what you finish in Plex goes to your Trakt history. Give your Letterboxd name and its public watchlist comes in. New watchlist items are asked for straight away when that is on. An admin adds a Trakt app once (Settings, Lists: client ID and secret).
- cross-seed is built in: add `cross-seed` to the apps to run and the torrents you already have are found on your other trackers and seeded there too, with no extra download or space (hard links). It is set up for you from Prowlarr's trackers, qBittorrent, Sonarr and Radarr, checks the trackers' feeds every 30 minutes and searches recent torrents daily. Through the VPN when qBittorrent is.
- autobrr is built in: add `autobrr` to the apps to run, open it from the Stack page, and it grabs new releases from your trackers' IRC announce channels the moment they appear. Through the VPN when qBittorrent is.
- Invite friends, all in one link: an invite can now also share your Plex libraries with their Plex account (pick which; plex.tv sends them the invite) and make them a Jellyfin account with the same name and password. Add a welcome note, and the first time they sign in they get a short guide: accept the Plex invite, sign in to Jellyfin, how to request, and the Android app.
- Android app, a second home-screen widget: what is coming up (today, tomorrow, the days after) and the requests (how many wait for you as an admin, or how many of yours are on the way). Tap it to open Upcoming or Requests.
- Android app, act from the notification: a new request has Approve and Decline buttons, and a download or server problem has Pause all (every torrent client and SABnzbd at once), without opening the app.
- Android TV: the app installs and shows on the TV home screen with its own banner, and the remote's D-pad shows where you are with a ring around the focused card, poster, row or button.

## v1.0.15 — 2026-11-08

- Android app: an *Address at home* (Settings → Server), like nzb360's local address. On Wi-Fi, when GoatMediaStackarr answers at that address, the app talks to it there (faster, and it works when the internet is down); anywhere else it switches back to the main address by itself. You stay signed in either way.
- A new menu: Home, then Watch (Discover, Library, Watchlist, Upcoming, Music & books, Watch stats), Add (Search, Requests, Wanted, Subtitles), Downloads (Downloads, Usenet, RSS, Trackers, Indexers) and Server (Health, Stack, Unraid, Settings). Each group has its icon, and each page in the drop-down lists its icon and a line about what is there. On phones, More is a tidy list in the same groups.
- Every menu item, Settings section and title can open in a new tab, like Sonarr and Radarr: menu items are real links (Ctrl/⌘-click, middle-click, or "Open in new tab" when you right-click or long-press), and Ctrl/middle-click on a poster opens that show or movie in a new tab. A title from Discover or Search now has its own address too (/title/movie/…), for bookmarks and sharing.
- Unpackerr is built in: add `unpackerr` to the apps to run (GOAT_ENGINES) and downloads that arrive as .rar, .zip or .7z archives are unpacked so Sonarr, Radarr and Lidarr can import them, then the unpacked copy is removed after the import (the archive keeps seeding). It is connected to those apps for you, shows on the Stack page with start, stop and restart, and logs to appdata/goatmediastackarr/unpackerr. Torrents only by default (SABnzbd unpacks its own); `UNPACKERR_PROTOCOLS=torrent,usenet` adds Usenet.

## v1.0.14 — 2026-11-08

- Adding from Search now asks where it goes, its quality, what to monitor (and for shows the series type and season folders; for movies the minimum availability), and whether to start searching now, on the web and in the app.
- The last choices for adding or requesting (folder, quality, monitor and the rest) are remembered, for shows and movies apart, and offered again in Search, Discover's request options and Music & books.
- RSS: set how often qBittorrent checks the feeds, how many articles it keeps, and turn reading the feeds or the download rules on and off (Feeds, for admins; web and app).
- Search your trackers: pick one tracker to search on its own (remembered), or search all and tap a tracker to see only its results.
- Sites: pages with tooltips built into their links (BWTorrents' torrent list, for one) showed `', VAUTO, WIDTH, 0, DELAY, 0);}" onmouseout=…` text instead of the names. Pages are now rewritten tag by tag, so text inside an attribute is never cut open, and the tooltip posters load through the site browser (and the VPN) too.
- Sort downloads by download or upload speed, time left, progress, seeders, peers, ratio, size or name (as well as newest and active first), on the web and in the app. The ⇅ button turns the order around, and your choice is remembered.

## v1.0.13 — 2026-11-08

- Android app, Downloads: tap a download (or its category) to change its category, pause it or remove it. Pause and resume are their own button now, and the ⋮ button opens the rest.
- Passkeys in the Android app: *Sign in with a passkey* on the sign-in screen, and Settings → Passkeys to add one with your fingerprint or face (kept by Google Password Manager, Samsung Pass and the like). The same passkey works in the browser at that address. It needs the server's public https address (your Cloudflare address, say): GoatMediaStackarr now serves the /.well-known/assetlinks.json that tells Android the app belongs to it.

## v1.0.12 — 2026-11-08

- Android app: *Import to library* on a finished torrent (its menu), each channel's own words for a trigger (✎, with the parameters to tap in and a preview) and its conditions under Alerts.
- Data per day counts ruTorrent and Deluge too.
- *Continue watching* on the dashboard and on the app's Home: what you started and did not finish (On Deck in Plex for the owner, Tautulli's history for everyone else, your own Jellyfin account), with how far you got. Tap one to carry on in Plex or Jellyfin.
- Subtitles on each title (Library, web and app): which languages Bazarr gets for it (pick a language profile right there), the subtitles it has and the ones missing, and *Find subtitles* to look for the rest. A show tells how many episodes miss subtitles.
- Request rules (Settings → Limits): approve requests straight away when they fit a rule, such as movies rated 7 or more and under 10 GB, for everyone or for chosen people. Before asking, people see about how big a request will be (from its running time and the quality it will be grabbed at), whether it goes through by itself, and how many requests they have left. Admins see the size on each waiting request.
- VPN extras on the Stack page: a *Speed test* through the VPN and without it (download, upload and delay, and how much of your speed the VPN keeps), *Find the fastest* PIA regions from your server (only ones with port forwarding when that is on), and an alert when the forwarded port stops working (qBittorrent firewalled or no port from the VPN) and when it works again.
- Unraid health in alerts: you hear when a disk gets too hot (Unraid's own limit, or the one under Alerts), is disabled, wrong or missing, gets new read/write errors or a SMART warning, and when a parity check ends (with or without errors). These come with the *Array full, disk or parity problem* trigger, with {disk}, {temp} and {problem} for your own words and conditions.
- Year in review: each person's year in Plex (from Tautulli) with hours watched, top shows and movies, their night and hour, the longest binge, the first thing they watched, month by month, and their requests. Admins can look at anyone's, or everyone's with who watched the most and how the library grew. It is on the dashboard and the app's Home from November to January, under Account, and in the app's Settings. Newsletters can now be sent once a year (on a December day you pick) as the Year in review: everyone's to the channels, and each person's own by email.
- Passkeys: sign in with Face ID, a fingerprint, Windows Hello or a security key, with no password or code. Add them under Account; each works at the address it was made at, and browsers allow them only over https (your Cloudflare or Tailscale address) or at localhost. When two-step sign-in is required, a passkey counts as the second step.

## v1.0.11 — 2026-11-02

- Downloads shows *Data per day*: how many GB were downloaded and uploaded today, yesterday and this week, with a bar for each of the last 7 days (or 30) and a table. Torrents are counted by GoatMediaStackarr from qBittorrent from now on (a restart of qBittorrent does not lose any), Usenet comes from SABnzbd's own numbers. In the app, tap the line under the speeds to see each day.
## v1.0.10 — 2026-11-01

- Seerr kept going offline and online within seconds: GoatMediaStackarr checked it with Seerr's status page, which asks GitHub for Seerr's newest version every time, so a slow or failing name lookup made Seerr look down for a moment. It is now checked with a question Seerr answers by itself, and any app only counts as offline after two missed checks in a row (about a minute), so one slow answer no longer flips it.
- Discover marks what is already here, on the web page and in the app: *Available* when it is on your Plex (or Jellyfin) server or downloaded, *Partly available* for a show with some episodes, and *Requested* when someone asked for it, it is waiting in Seerr, or it is added to Sonarr or Radarr but not downloaded yet.
## v1.0.8 — 2026-10-31

- Finished downloads into the library: a torrent Sonarr and Radarr did not grab themselves (from Trackers, RSS or added by hand) is imported when it finishes and every video file in it is a clear match; it is copied, so it keeps seeding. The rest wait under Settings → Download rules, and any finished torrent (Downloads → open it) or download stuck with "No files found are eligible for import" (Health) has *Import to library*: see what Sonarr or Radarr make of each file, say which movie, or which show, season and episode, and import. On by default; it only looks at downloads that finish from now on.
## v1.0.7 — 2026-10-31

- Dashboard posters: the accent ring on hover is drawn inside the poster, so it is even on all four sides; before, a scrolling row cut it off on one side, and the sliding row's faded edges hid part of it.

## v1.0.6 — 2026-10-31

- Android app: a movie or show shows where its files are saved, admins can delete the file of a movie, an episode or a whole season and open it in Radarr or Sonarr, *Choose a release* sorts by seeders, size, indexer or age and marks your preferred audio language with a ★, title pages show *More from* the studio or network, Health lists every app's warnings with a button to fix them, *Alerts* (under More) ticks what each channel is told about and turns newsletters on, off or sends one now, and Settings → *Chat apps* links Telegram or Discord.
- Copy backups to the cloud (Settings → Backup): every new backup, GoatMediaStackarr's own and the whole stack's, is copied to S3-compatible storage (Amazon S3, Backblaze B2, Cloudflare R2, Wasabi, MinIO) or a WebDAV folder (Nextcloud, ownCloud, Synology, Koofr), keeping the newest few there. A test button, *Back up to the cloud now*, and an alert when a copy fails.
- Requests from Telegram and Discord (Settings → Alerts → Channels and triggers): paste a bot token and people send the name of a movie or show to the bot, pick it from the posters and tap Request. It counts as their own request, with their limits and approval, and they hear in the chat when it is approved and ready. Each person links their chat once with a code from Settings → Account → Chat apps. Telegram also takes /requests; Discord has /request, /requests and /link, answered only to them. No port needs opening.
- Preferred audio language (Settings → Download rules): pick the languages you want, most wanted first (like Hindi, then English). Radarr and Sonarr get a custom format for each, scored in every quality profile, so they choose those releases and can replace a file when a better-language release turns up; "Dual audio" releases can count too, and you can allow only those languages. Interactive search lists them first with a ★.
- Health: *Needs attention* lists every app's warnings in one place (Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, SABnzbd, qBittorrent, and any app that stopped answering), errors first, with a link to what it means and a button that does what can be done from here: test the indexers or download clients again, check again, or restart a built-in app.
- Opening Tautulli from the Stack page went to 127.0.0.1:8181 instead of your server's address: Tautulli answers with its inside address when it sends you on to its home page. Such redirects from the built-in apps now stay on your server's address.

## v1.0.5 — 2026-10-31

- The bar at the top (logo, Watch, Requests, Downloads, Server, and the phone's top bar) stays in place and is solid, so the page scrolls underneath it instead of showing through or over it.

## v1.0.4 — 2026-10-31

- Alerts work like Tautulli's. New triggers: playback starts, stops, pauses and resumes, watched (90%), transcoding starts, a new device, and recently added to Plex or Jellyfin. Each channel can give any trigger its own subject and text with {parameters} (user, title, player, quality, stream decision, progress and more; `<…>` parts drop out when empty), with a live preview and a test button, and conditions (like *user is not* admin, or *location is* wan) decide whether it is sent at all.
- Newsletters, also like Tautulli's: besides the weekly one, add as many as you like, each with its own schedule (every day, week or month, at an hour), how many days it looks back, which libraries, movies and/or shows, what it shows (recently added with posters, coming up, numbers), a subject with {parameters}, words at the top, and who gets it (any alert channels and/or everyone's email). Preview it, send it now, and look at the ones already sent.

## v1.0.3 — 2026-10-31

- Library: each movie and episode shows where its file is saved (and a show its folder), an admin can delete the file of a movie, an episode or a whole season (the title stays in the library), and an Open in Radarr or Sonarr button sits next to the IMDb and TMDB links.
- Interactive search can be sorted by seeders, size, indexer or age, as well as best match.
- Title pages show "More from" the studio (movies) or network (shows) under "More like this".
- Requests go to the folder that holds your library: when most of it is in another root folder (after an import, say), Seerr's default folder moves there, once, and again after each import. A folder you choose later is kept.
- "getaddrinfo EAI_AGAIN api.themoviedb.org" when asking for a movie: the network's DNS did not answer for TMDB. At every start GoatMediaStackarr now checks that TMDB can be looked up and, when it cannot, adds public DNS servers after your own. `GOAT_DNS` sets the servers yourself. Seerr also gets its DNS cache and IPv4 first.
- PIA's regions are built into the image, so the VPN page lists them at once without asking PIA's site.
- The logo and name in the menu go to Home.
- Settings: About is last, the Activity list is compact (by day, with a filter), and Status pages are gone.

## v1.0.1 — 2026-10-31

- Settings is more compact: smaller section buttons, panels and fields, so more fits on one screen.
- Appearance: 18 accent colours plus a colour picker for any colour you like, two new styles (Neon and Paper), and a running light: the accent colour runs around the screen, around every section, or around the section under the pointer, with a speed slider. It stays still when the device asks for reduced motion.
- File Browser is part of the stack: the media and downloads folders in the browser (upload, download, rename, move, delete), opened from the Stack page through GoatMediaStackarr, for admins only. `GOAT_FILEBROWSER=false` turns it off. Its settings are in the stack backups.

## v0.9.8 — 2026-10-31

- Request options: when an admin (or a profile that can add things) asks for a movie or show, a short form asks for the quality, the folder, what to monitor (a whole show, future episodes, the first or latest season…), and for movies when they count as available. Quality and folder go to Seerr; monitoring and availability are set in Radarr or Sonarr once Seerr has added it. The last choices are remembered. Web page and app.
- Tracker websites load faster: pictures, styles, scripts and fonts are now kept even when the site sets a cookie with them (most trackers do on every answer, so before nothing was kept), for a day instead of six hours.
- Adding an indexer: *Base URL* now lists the site's addresses (Prowlarr only gives them when asked).
- Docker compose and Docker Desktop: the VPN apps (Prowlarr, qBittorrent…) could not look up any address with the VPN on, so adding indexers failed with a DNS error. On their own Docker network they ask Docker's resolver at 127.0.0.11, and that question could not be sent into the tunnel; it now goes through a small forwarder that asks the VPN's DNS server through the tunnel.
- Unraid page: containers with an update have an *Update* button, and *Update all* updates every one (needs Unraid 7.2, or an up-to-date Unraid Connect plugin). Also in the app.
- Stats: a movie or show that is in your library opens there when clicked (web page and app).
- Dashboard: *Recently added to Plex* (and Jellyfin) open the title in Plex (or Jellyfin) itself.
- Built-in Plex is told your server's real address (*Custom server access URLs*) and your home network (*LAN Networks*), from the address you open GoatMediaStackarr with. Inside Docker it only knew the container's own address, so TVs and phones at home could end up on Plex's relay ("Indirect", lower quality) and their streams counted as remote. Filled in when empty; anything you set yourself in Plex stays.
- Built-in apps open on your server's address, never 127.0.0.1: the Apps list and the dashboard show and open them through GoatMediaStackarr's own address (or Jellyfin, Seerr, Plex, ruTorrent and Deluge on their own ports of that address), and are marked *Built in* instead of offering an address to edit that would be put back on every start.
- Seerr's *Open in Sonarr/Radarr* and *Play on Jellyfin* links use your server's address (or the one set for outside your home) instead of 127.0.0.1; the apps still talk to each other inside the container. An address or link you change in Seerr yourself is kept, and Sonarr or Radarr is no longer added a second time when you do.

## v0.9.7 — 2026-10-26

- Interactive search for a whole season and for each episode, on the web page and in the app: each season has *Choose a release* (season packs your indexers have) next to *Search season*, and each episode has its own *Choose a release* button beside its search, instead of only inside the episode's page.

## v0.9.6 — 2026-10-26

- Require two-step sign-in (Settings → Users): for nobody, admins or everyone, or for chosen profiles. Someone who has not set it up is asked to the next time they sign in, and nothing else opens until they do; it then cannot be turned off while it is required. People who sign in with Plex are left out, except admins.
- Email me when something is ready (Account): when something you asked for, or put on your watchlist, is in the library, you get an email; several at once come in one. Off unless you turn it on.
- Library and Search open faster: a library is kept for a minute and shown at once when older while it is fetched again in the background; the same search is not asked again for ten minutes; anything you change makes them fresh straight away.
- Remove after the tracker's seeding goal (Settings → Download rules): give each tracker its own rule (a ratio, days seeding, or both, plus one for any other tracker). A finished movie or show in the chosen categories is removed (with its downloaded files, if you want) once it meets its tracker's goal and Sonarr or Radarr has imported it. Works with qBittorrent, ruTorrent and Deluge; shows what is due right now and what was removed.

## v0.9.2 — 2026-10-25

- Discover opens straight away: its lists are fetched ahead of time (soon after starting, then every 3 hours) and kept on disk, so a restart does not empty them; an older copy is shown at once and refreshed quietly; a site that is slow or briefly down is asked again instead of showing an error; Trakt posters are kept for a month.

## v0.9.1 — 2026-10-25

- ruTorrent: after its password is changed on the Stack page, Sonarr, Radarr, Lidarr and Prowlarr are restarted once, as they keep sending the old login until they restart (they could not reach rTorrent).
- Android app in Hindi, Spanish, German and French (Settings → Language, or the phone's own language), with the same words as the web page.
- Android home-screen widget: download and upload speeds and what is playing; tap it to open Downloads, or the arrows to refresh.
- Android app: the update message shows what the new version changes (its release notes), for everyone, not only admins.
- Android app: Watchlist (on every title page, and its own page under More), the collection a movie belongs to, *Because you watched …* on Home, missing episodes on a show's page to ask for one by one, the self-healing list on Health, and kids profiles get the simpler menu.
- Ask for a single episode: a show's page lists its missing episodes, and each can be asked for on its own (no Sonarr access needed). Once approved, Sonarr monitors it and searches for it; it follows the usual approval, limits and *Ready to watch* message.
- Weekly email for everyone (Settings → Alerts, *Also email everyone their own week*): each person with an email address gets their own week: their requests and watchlist titles that came in, what is new in the library (kids profiles only what suits them) and what is coming up. Each person can turn it off, or preview it, under Account.
- Kids profiles (Settings → Users, *Kids profile* and an age): a simpler look with only what is already in the library and rated for that age; titles without a rating are left out. No searching, discovering or requesting, and the dashboard keeps to the pictures and suggestions.
- Invite links (Settings → Users): make a link (or a QR code) that lets people make their own profile, with the apps, rights and kids setting you choose. It can work for a day, a week, a month or until removed, and for one person or more; the list shows who joined with each.
- Watchlist (web page: Watch → Watchlist): each person keeps a list of what they want to watch, from any title's page. It shows which are in the library, requested or not yet, and the person gets a message when one lands in the library. Admins can have whatever goes on a watchlist requested by itself (request limits and approval still apply).
- Collections: a movie's page says which collection it belongs to (every Bond film, say); the collection's page lists every film in it, which you have, and *Request the missing ones* asks for the rest in one go. *Collections* in the Library (Radarr) lists them all with how many of each you have.
- *Because you watched …* on the dashboard: suggestions from what each person actually watched (their Jellyfin account, or Plex through Tautulli), or else from what they asked for and put on their watchlist.
- Fix problems by itself (the Health page, on by default): a download that failed, or that has not moved for a day (or the hours you choose), is removed, blocked and searched for again by Sonarr, Radarr or Lidarr; an app inside the container that stops answering is restarted (at most once in 30 minutes and three times a day, never one you stopped by hand, never during its first start). Every fix is listed on the Health page and told to admins.
- Backups of the whole stack (Settings → Backup): every app's settings and databases in one file, without artwork, caches and logs: Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, ruTorrent, Deluge, SABnzbd, Jellyfin, Seerr, Tautulli, Plex, the VPN files, and GoatMediaStackarr's keys, logins, profiles and history. Databases are copied with SQLite's own backup, so one in use is still copied whole. Every day or once a week at a time you choose, keeping the last few; or *Back up now*. Download one, or drop one in the backups folder to move to a new server.
- *Put back* (guided): choose which apps to put back, and only those are stopped, replaced and started again; the apps are then connected to each other again. A copy of how they were just before is made first, so a restore can be undone, and a restore that fails changes nothing. A failed backup or restore is told to admins (the bell, and alert channels that want it).

## v0.7.5 — 2026-10-24

- A new design for the web page, in four styles to choose from under Appearance → Style: **Cinema** (dark and poster-first like a streaming app, with the menu as a bar across the top), **Dashboard** (clean cards and clear lists, information first), **Glass** (frosted panels over your artwork) and **Compact** (flat and tight, more on every screen). Each works in light and dark and with every accent colour.
- The menu is grouped: *Watch* (Dashboard, Discover, Search, Library, Upcoming, Music & books), *Requests* (Requests, Wanted), *Downloads* (Downloads, RSS, Usenet, Trackers, Indexers, Subtitles) and *Server* (Stack, Health, Unraid, Stats, Settings). On a phone the bottom bar has Dashboard, Library, Downloads and Requests, and *More* lists the rest by group.
- *What's new*: every version's changes, on the web page and in the app. It opens by itself once after an update, and a dot shows until you have seen it.
- Android app: the same four styles (Settings → Style), each with its own shapes, density, bottom bar and amount of artwork, and working with every theme. *More* is a grid of pages grouped like the web page's menu, and *What's new* is there too (it opens by itself once after the server is updated).
- The changelog is kept by version, with dates, and each GitHub release now carries its version's notes.
- A new README, with new screenshots of every style on a computer, a phone and the app.
- Phones: the Stack page no longer gets wider than the screen (a long VPN provider name in its list), which pushed the bottom bar out of view; the setup checklist lines up its ticks with their text. Pictures that cannot load leave an empty space instead of a broken-image sign.

## v0.7.0 — 2026-10-24

- Stack page: the logins made for you (qBittorrent, ruTorrent, Deluge, Jellyfin) each have a *Change* button to set your own password (or make a random one). The app takes it straight away, and Sonarr, Radarr, Lidarr, Prowlarr and GoatMediaStackarr itself are given the new one, so nothing loses its connection.
- ruTorrent: no more "The request to rTorrent has timed out" right after a start (its page waits for rTorrent, and allows 30 seconds instead of 10); the GeoIP, source and unpack plugins now have what they need (PHP's sqlite3 and zip, and unzip), and the plugins that need programs the image does not carry (Cloudflare bypass, dump, spectrogram) are turned off instead of warning at every start.
- ruTorrent: its log no longer fills with "Failed to poll event" and a line for every page request (harmless messages from PHP's web server); real errors still show.
- Dashboard: the poster ticker has no buttons any more; swipe or scroll it instead. Only the featured banner has back and forward buttons.

## v0.6.6 — 2026-10-24

- FlareSolverr: fixed "Chrome / Chromium version not detected!". Its browser needed one more system library (libwayland-server0). FlareSolverr now checks its browser starts before it runs, and if it does not, the log says why and the missing libraries are added again.

## v0.6.3 — 2026-10-24

- Cast and *More like this* (web page and app): movies and shows in the Library, on Discover and on title pages list their cast and similar titles (marked when already in your library or requested). Tapping an actor opens their own page: picture, birthday, biography and their whole filmography, newest first, filterable to movies, shows or what is in your library. Any title there opens its page, where it can be requested. Comes from Seerr, or from TMDB when there is no Seerr.
- Dashboard: the poster ticker is much bigger (posters about twice the size, with the title on hover) and can be swiped; the featured banner has back and forward buttons, and *Recently added to Plex*, *Recently added to Radarr and Sonarr*, *Top rated* and *Coming up* have back and forward buttons too. The Radarr/Sonarr row now says it is from Radarr and Sonarr and may still be downloading, while the Plex row says it is ready to watch.
- Dashboard: *Recently added to Radarr and Sonarr* (may still be downloading) and *Recently added to Plex* (ready to watch) are now clearly separate rows.

## v0.6.2 — 2026-10-24

- ruTorrent and Deluge built in, next to qBittorrent (add `rutorrent` or `deluge` to Apps to run). ruTorrent's page is on port 8090 (ruTorrent from its own GitHub releases, with rTorrent built from its own source) and Deluge's Web UI on port 8112 (the Deluge team's release). Logins are made for you, the downloading follows qBittorrent onto the VPN with the kill switch, and Sonarr, Radarr, Lidarr and Prowlarr get them as download clients after qBittorrent. They show in Downloads and on the Stack page.
- FlareSolverr no longer starts without its browser ("Chrome / Chromium web browser not installed"). A copy whose built-in Chromium is missing, for example after unpacking stopped on a full disk, is downloaded again; a new download must contain Chromium before it replaces the working one; and it first checks there is about 1.5 GB free in App data.
- Deluge starts on every machine: its Python environment has the parts newer Deluge needs (pkg_resources, an older pyOpenSSL).

## v0.5.6 — 2026-10-20

- ruTorrent and Deluge: connect the ones you already run (Settings → Apps). They show in Downloads on the web page and in the app like qBittorrent (list, filters, pause, resume, remove, labels, details, adding links and .torrent files), finished downloads count in the history and alerts, and *Use in Sonarr/Radarr* adds them to Sonarr, Radarr and Lidarr as a download client.
- Android app: messages that come at the end of a network call no longer crash the app when the page was already left.
- App updates are visible: the Stack page (web page and app) shows each app's version, and after an update lists what changed ("Sonarr 4.0.15 → 4.0.16"). Admins see it in the bell, and alert channels can be told (Alerts: "Apps inside the container are updated").
- The weekly rebuild now really updates Seerr, Bazarr and SABnzbd too. Seerr was fixed at 3.5.0, and Bazarr and SABnzbd could be reused from an earlier build.
- RSS in the app: tick several articles (Select, or press and hold one), then download them all at once into a category, or mark them read. Select all, too.

## v0.5.5 — 2026-10-20

- Prowlarr keeps sending indexers to Sonarr, Radarr and Lidarr after their API keys change (for example after restoring one of them from a backup): every start updates the key Prowlarr has for them.
- Seerr keeps working with Sonarr and Radarr after their API keys change: every start checks the address and key Seerr uses for the built-in Sonarr and Radarr and updates them (or adds them back if they were removed). A stale key showed as "Unable to get queue from Radarr/Sonarr server" in Seerr's download tracker, and requests could fail.

## v0.5.4 — 2026-10-19

- WireGuard (PIA and provider files): traffic now really flows. WireGuard's encrypted packets kept the VPN apps' mark, so they were sent back into the tunnel in a loop — the handshake worked but nothing came back, and huge amounts showed as sent. WireGuard now marks its own packets separately. A new test runs a real WireGuard tunnel with the kill switch on every change.

## v0.5.0 — 2026-10-19

- Private Internet Access (PIA) built in: choose PIA on the Stack page, enter your PIA username and password and pick a region (or the fastest), and the VPN connects over WireGuard with no file to download. PIA's port forwarding is supported too: the port is renewed every 15 minutes and given to qBittorrent.
- OpenVPN no longer fails with "Cannot ioctl TUNSETIFF goatvpn: Device or resource busy" after the VPN is reconnected or its settings are saved: the VPN service now takes its tunnel down when it is stopped or restarted, stops a connection attempt that timed out, and clears any tunnel left over from before it starts a new one.
- Seerr's own page (port 5055) no longer shows "Seerr Updated, please reload" every time it opens: its version number is now built into the page as well as the server, so the two agree.

## v4.7.8 — 2026-10-19 (a mistyped tag; it came between 0.4.7 and 0.5.0)

- Tracker websites load much faster, especially through the VPN: pages pass through as they arrive instead of being fetched whole twice first; pictures, styles, scripts and fonts are kept for six hours (on the server and on the phone), so later pages skip them; text is compressed on the way to the phone; sign-in cookies are saved a few seconds later in one go instead of on every picture; and reopening a site keeps its address, so the phone's own cache keeps working.

## v0.4.7 — 2026-10-19

- Alerts: every channel (ntfy, Discord, Telegram, email…) has its own list of what it is told about — finished and grabbed downloads, new requests, a request ready to watch, problem reports, an app offline, the VPN, a full array, streaming limits, new versions and the weekly newsletter — and an optional name. Channels you already had keep sending what they sent before.
- Interactive search in the app: "Choose a release" on a movie, on each episode of a show and on every Wanted item lists what your indexers have (quality, size, seeders, language, why Sonarr or Radarr would skip it), and Download sends the one you pick.
- Upcoming in the app has a Calendar view: a month grid with a dot for each episode or movie, earlier and later months, and the list for the day you tap.
- Stack (web page and app): each app has a Stop button, and a stopped app a Start button; it stays stopped until you start it or the container restarts.
- Settings on the web page: the sections are tabs across the top instead of a list down the side, and a new Limits section shows everyone's streaming and space this month (and earlier months) with their limits, changeable in place.
- Admins can sign in with Plex: link your Plex account first in Settings → Account (web page or app); until then Plex sign-in still refuses admin accounts, so nobody can take one over through Plex.
- Tracker websites opened on a phone use the phone's width instead of a zoomed-out desktop page, when the site does not say how to show itself on phones.

## v0.3.9 — 2026-10-19

- Trackers (web page and app, admins): search all your Prowlarr trackers at once and send a result to qBittorrent; and browse tracker websites (IPTorrents, TorrentLeech, TorrentDay…) inside GoatMediaStackarr, each through the VPN or not (your choice when adding it), signed in once, with every download or magnet button going straight to qBittorrent. A small helper inside the container fetches the VPN sites, so they use the tunnel and stop when it is down.

## v0.3.8 — 2026-10-19

- Android app notifications: real phone notifications, also when the app is closed (it looks every 15, 30 or 60 minutes, and every 30 seconds while open; no Google services needed). For everyone: ready to watch, request approved or declined, a download that failed, streaming limits, new versions. For admins also: new requests, problem reports, server problems (an app stops answering, the VPN drops, the array is nearly full) and, if wanted, every finished download. Each kind can be switched off in Settings → Notifications, with a test button; tapping one opens its page. Home has a bell with the number of new ones, and a list of all of them.
- Unraid: the image carries Unraid's icon label, so the Docker tab can pick up the current icon.
- Update notices: when a newer release is out, the phone app says so on Home (with a button to get the new app) and in Settings; admins are also told, in the app and on the web page, to update the container (Unraid's Docker tab, Update). Checked against GitHub's latest release at most every 6 hours; "Later" or "Got it" hides it until the next version.
- From outside the home: phone apps for Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, SABnzbd and Tautulli (nzb360, LunaSea…) work through GoatMediaStackarr's address at `/engines/<app>` with that app's own API key; the Stack page takes the outside addresses of Jellyfin, Seerr and Plex (a Cloudflare hostname), and its Open buttons use them away from home.

## v0.3.6 — 2026-10-18

- Requests show where they really are, read from Radarr or Sonarr and from Plex or Jellyfin instead of waiting on Seerr: Requested (waiting for an admin), Approved, looking for a download, Downloading (with how far along and time left), Copying to the library, In the library (waiting for Plex), and Available (on Plex or Jellyfin). Plex and Jellyfin are asked to look for the new files, and the person is told when it is ready. Before, a finished download could stay on "Downloading".
- Movie and show pages (web page and app) have the title's picture faded in behind them.
- Health page: disk space is shown once (not under every app), each folder says what it is (Media library, Downloads, App data, the container's Docker image), big disks are shown in TB with how full they are, and an app's name is no longer repeated next to it.

## v0.3.4 — 2026-10-18

- Web page: movies and shows (from the Library, Discover, Search, Wanted and Upcoming) open as their own full page with a Back button, instead of a pop-up; each episode shows its story (tap it to read all of it) and its length.

## v0.3.3 — 2026-10-18

- Streaming limits: each person may stream 100 GB a month from Plex and Jellyfin by default; at 80% they get a phone message, and at the limit their streams are stopped with a message until the 1st. The default, "only count streams from outside the home", and a limit per person (or none) are set in the app and on the web page (Settings → Limits). The app's Profile shows this month's streaming and the last six months; the Users page shows everyone's.
- Android app, version 3: movies and shows open their own page (story, cast, seasons, trailer, in the library or not) instead of a pop-up; each episode shows its story and can be searched for; an RSS page (articles, feeds, auto-download rules); Downloads adds magnet links, filters and moves by category, and admins manage categories and tags; a Profile page with your picture, the space your requests take and your watch time; a fuller Settings page (start page, poster size, update speed, hide episode stories, password, recovery email, phone messages, signed-in devices).
- Profile pictures: upload one from the app (it is made small on the phone first); it shows next to your name.
- Space limits: an admin can give each person a limit in GB (in the app on their profile, or on the web page under Settings → Users). It counts the disk space of what they requested; at the limit, new requests are refused with a message saying so.
- Adding a download category says what went wrong (a name already taken, or one starting or ending with a slash) instead of failing silently.

## v0.3.2 — 2026-10-18

- Android app, version 2: Wanted, Music (Lidarr, with adding artists), Subtitles (find missing ones through Bazarr), Stats (Tautulli), Health, Indexers (test and remove), Usenet servers (add, test, change, remove), Unraid (array, disks, start and stop containers), Users (add and delete profiles) and Bring in your setup, all from More.
- qBittorrent's torrent port is 50413 instead of 6881, which many trackers block (qBittorrent showed "port is blacklisted"). Installs still on 6881 are moved; a port picked by hand is kept; `TORRENT_PORT` sets another.

## v0.3.1 — 2026-10-18

- Android app: a native app (Kotlin and Jetpack Compose) with its own design and eight themes, Home, Discover, Search, Library with show and movie pages, Downloads, Requests, Upcoming, Stack and Settings; sign in with a password (and two-step code) or with Plex. Each release has `goatmediastackarr.apk` attached.

## v0.3.0 — 2026-10-18

- Smaller image: Bazarr and SABnzbd are built in a separate stage, so compilers no longer ship in the image; identical .NET runtime files shared by Sonarr, Radarr, Lidarr and Prowlarr are stored once; Seerr's source maps and docs are dropped.
- Runs on 64-bit ARM as well as x86: one image name for both, each built on its own native machine. Bazarr uses Jellyfin's ffmpeg and ffprobe, since its own download only has them for x86.
- Weekly rebuild with the newest engines, published as `latest` only when every check passes.
- Optional FlareSolverr, downloaded on first start, added to Prowlarr as a tagged proxy and kept on the VPN with Prowlarr.
- Shows and movies have their own address (`/library/tv/<app>/<id>`); opening one updates the address and Back closes it.

## v0.2.4 — 2026-10-18

- Importing from Sonarr, Radarr or Lidarr can bring in your settings first (ticked by default): quality profiles, custom formats, delay and release profiles, and file naming, so every show, movie and artist keeps its own profile and new downloads are named like your files.
- Importing keeps tags, on shows, movies, artists and Prowlarr indexers (a FlareSolverr tag, say), matched by name.
- Tautulli works with a Plex server outside the container too, unless you already pointed it at another server yourself.
- The setup checklist ticks Indexers once Prowlarr has at least one, and Usenet once SABnzbd has a news server.

## v0.2.3 — 2026-10-18

- Seerr works with a Plex server outside the container: when no Jellyfin or Plex runs inside, it signs in through the Plex server added under Settings, then Apps.
- The version shown in the interface is the installed release, not 0.1.0.

## v0.2.2 — 2026-10-18

- Stack page: "Apps connected to each other" gets its tick once the connections succeed, even while Plex is still waiting to be linked (that has its own item), and the page updates itself while the apps are being connected.
- Seerr's own request page is on port 5055 (add the port to the container), and the Stack page has an Open button for it.

## v0.2.1 — 2026-10-18

- OpenVPN: files a .ovpn names without a folder (`credentials.conf`, `ca.crt`, keys) are found next to it in the vpn folder; a file that needs a username and password with none given now says so on the Stack page instead of failing.
- Bazarr no longer gets stuck on "port already in use" (code -105) after a restart: its worker is run directly, so stopping it really stops it.

## v0.2.0 — 2026-10-18

- Every tab and Settings section has its own address (/downloads, /settings/apps); dialogs open as layers that the back button closes.
- Stack page: setup checklist, VPN controls with file upload and leak test, app health and restarts, generated logins, Plex linking, connection results.
- Usenet page: add, change, test and remove your provider's news servers in SABnzbd.
- Bring in your current setup: copy shows, movies, artists and Prowlarr indexers from existing apps, with folder translation and nothing added twice.

## v0.1.0 — 2026-10-18

- One image with Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and Tautulli, each kept running by s6 and restarted on its own if it stops.
- First start creates every key and password and writes each engine's settings, so they listen only inside the container.
- Automatic connections: library folders and download clients in Sonarr, Radarr and Lidarr; Prowlarr syncing to all three; Bazarr with Sonarr and Radarr; Jellyfin set up with its libraries; Seerr signed in through Jellyfin and connected to Sonarr and Radarr. Running again skips what already exists.
- Built-in VPN (WireGuard or OpenVPN) for qBittorrent, SABnzbd and Prowlarr only, with a kill switch, DNS through the tunnel, automatic reconnect and NAT-PMP port forwarding.
- Interface from MediaHub 0.14.19: the built-in apps are added and kept up to date automatically, `/api/goat/status` reports the VPN and connections, and admins can open each engine's own page at `/engines/<name>/`.
- Web page on port 2806.
- Library and downloads are separate folders (`/media`, `/downloads`) by default; `MEDIA_DIR` and `DOWNLOADS_DIR` let both live inside one shared folder instead.
- Optional built-in Plex: downloaded from plex.tv on first start, linked with a claim code, libraries created, and Tautulli and (optionally) Seerr connected to it. An existing Plex server can be added instead.
- Jellyfin's first-run setup survives its start-up restart, and failed connections are retried right away.
- New goat logo and app icons; the interface is named GoatMediaStackarr.
- README screenshots, refreshed by the "Update screenshots" workflow.
- Unraid template and docker-compose example.
