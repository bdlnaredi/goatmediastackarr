# Apps

Every app has its own **App:** switch in the Unraid template: **true** runs it, **false** leaves it out; then **Apply**. Not on Unraid? Set `GOAT_APP_<NAME>=true` or `false` (`GOAT_APP_SONARR`, `GOAT_APP_CROSS_SEED`, `GOAT_APP_WIZARR`…).

> Already have a list in *Apps to run* (`GOAT_ENGINES`)? It keeps deciding, so an updated template can't turn your apps on or off by itself. Set the switches to match, then empty that list (advanced view). The log says which one is in charge at every start.

## What's inside

| App | What it does | Default | Port / where |
|---|---|---|---|
| **Sonarr** | Finds and downloads TV shows | on | Stack page |
| **Radarr** | Finds and downloads movies | on | Stack page |
| **Lidarr** | Finds and downloads music | on | Stack page |
| **Prowlarr** | Your indexer sites in one place, given to Sonarr, Radarr and Lidarr | on | Stack page |
| **Bazarr** | Subtitles | on | Stack page |
| **qBittorrent** | The main torrent app (VPN when on) | on | Stack page |
| **SABnzbd** | Usenet (VPN when on) | on | Stack page |
| **Jellyfin** | Plays your library on TVs, phones and the web | on | 8096 |
| **Seerr** | Family and friends ask for shows and movies | on | 5055 |
| **File Browser** | Media and downloads folders in the browser | on | Stack page |
| **Plex** | A built-in Plex server (downloaded from plex.tv) | off | 32400 |
| **Tautulli** | Plex statistics, Stats, Year in review | off | Stack page |
| **FlareSolverr** | Gets past Cloudflare checks on indexer sites (x86 only) | off | inside |
| **Byparr** | Like FlareSolverr, with a Firefox-based browser | off | inside |
| **ruTorrent** | Another torrent app (rTorrent) | off | 8090 |
| **Deluge** | Another torrent app | off | 8112 |
| **Transmission** | Another torrent app | off | Stack page |
| **NZBGet** | Another Usenet app | off | Stack page |
| **Emby** | A media server like Jellyfin (downloaded on first start) | off | 8097 |
| **Kometa** | Plex collections and poster badges, every night | off | Stack page |
| **Membarr** | Discord bot: a role in your Discord server → an invite to your Plex | off | Stack page |
| **Tunarr** | Your own TV channels from your library, in Plex's and Jellyfin's Live TV | off | port 8000 |
| **Lingarr** | Translates subtitles into the languages you pick (Hindi, say) | off | port 9876 |
| **SuggestArr** | Asks Seerr for films and shows like the ones your people finish | off | port 5000 |
| **Posterr** | A "now showing" poster screen for a spare TV or tablet | off | port 3000 |
| **Wizarr** | Invite links that make a Plex, Jellyfin or Emby account | off | 5690 |
| **Unpackerr** | Unpacks `.rar`, `.zip`, `.7z` downloads for import | off | inside |
| **cross-seed** | Seeds your torrents on your other trackers too | off | inside |
| **autobrr** | Grabs releases from trackers' IRC announce channels | off | Stack page |

**Bring your own:** any of these that you already run elsewhere, plus Readarr, Jackett, Unraid itself and an existing Plex, can be added under **Settings → Apps** with its address and API key (or login). They show on the same pages as the built-in ones.

## The order they start in

When the container starts or restarts, the apps start step by step, so the main apps find what they need already running:

| Step | Apps |
|---|---|
| 1 | FlareSolverr, Byparr |
| 2 | qBittorrent, ruTorrent, Deluge, Transmission, SABnzbd, NZBGet |
| 3 | Prowlarr |
| 4 | Sonarr, Radarr, Lidarr |
| 5 | Plex, Jellyfin, Emby |
| 6 | Bazarr, Unpackerr, cross-seed, autobrr, Tautulli, Seerr, Kometa, Wizarr, Membarr |

The **Stack** page shows it live while the container starts (*Starting up*: waiting, and for which apps, starting, ready). Each step waits until the switched-on apps of the steps before it answer, at most 3 minutes (then it starts anyway, and its log says which app it gave up on). GoatMediaStackarr's own page, File Browser and the VPN don't wait. Restarting a single app later starts it straight away. `GOAT_START_WAIT` (seconds) changes the limit; `0` starts everything at once, as before.

## Notes for each app that starts off

### Plex
Map port 32400, put a claim code from [plex.tv/claim](https://plex.tv/claim) in `PLEX_CLAIM` and start within 4 minutes. Its Movies, TV Shows and Music libraries are made for you. Plex is downloaded from plex.tv on first start (it isn't open source), like the official container; `PLEX_UPDATE=false` keeps the installed version. Already have a Plex server? Add it under Settings → Apps instead.

### Tautulli
Plex statistics, the Stats page and Year in review. Needs Plex (built in, or `PLEX_URL` and `PLEX_TOKEN` for your own).

### FlareSolverr and Byparr
For indexer sites that show Cloudflare's "checking your browser" page. Each is downloaded on first start with its own browser (about 1.5 GB) and added to Prowlarr as a proxy. Tag the sites that need it `flaresolverr` in Prowlarr. With both on, Byparr gets a `byparr` tag of its own, so you can choose per site. Both follow Prowlarr onto the VPN. FlareSolverr is x86 only.

### ruTorrent, Deluge and Transmission
More torrent apps next to qBittorrent. Sonarr, Radarr, Lidarr and Prowlarr get them as download clients after qBittorrent (used only when qBittorrent isn't available; change the priorities in their Download Clients settings to make one the main one). They show in Downloads with qBittorrent and follow it onto the VPN.

| | ruTorrent | Deluge | Transmission |
|---|---|---|---|
| Its page | `http://<server>:8090` | `http://<server>:8112` | Stack page (`/engines/transmission/web/`) |
| Sign-in | user `goat` + a password made for you | a password made for you | through GoatMediaStackarr |
| Torrent port | 50414 | 50415 | 50416 |

### NZBGet
Another Usenet app next to SABnzbd. Added to Sonarr, Radarr and Lidarr, shown on the Usenet page, and follows SABnzbd onto the VPN. Add your news server in NZBGet's own page (Stack page).

### Emby
A media server like Jellyfin on port 8097. Downloaded from Emby's releases on first start (`EMBY_UPDATE=false` keeps the installed version) and set up with Movies, TV Shows and Music libraries and an admin account (its login is on the Stack page). Everything that works with Jellyfin works with Emby: Continue watching, Recently added, the title pages in the app, watch parties, offline saving.

### Kometa
Makes Plex collections (new releases, trending, IMDb top, by streaming service, Oscar winners, franchises…) and small badges on posters (4K, HDR, audio, ratings), once a night. Kometa has no page of its own, so it has no **Open** button: it is set up inside GoatMediaStackarr.

1. Turn on *App: Kometa* in the Unraid template.
2. Connect Plex: **Settings → Apps → Add → Plex** (or turn on the built-in Plex). Kometa works only with Plex.
3. Add a TMDB API key: **Settings → Lists** (the short *API Key* from themoviedb.org → Settings → API, not the long Read Access Token).
4. Open the **Stack** page and press **Set up** next to Kometa (or scroll down to the **Kometa** panel).
5. Tick the collections and poster badges you want, choose the time, and press **Save and run now**. The first run can take an hour or more on a big library; *Its log* in the panel shows how far it is.
6. In Plex, the new collections show in each library's *Collections* tab; to have some on Plex's Home, open the collection → ⋯ → *Visible on* → Home.

To take badges off again, untick them, save and run it once.

**"TMDb Error: Failed to Connect … Connection reset by peer"**: your internet provider blocks TMDB (Jio does, and some other Indian providers). With the [[VPN]] on, Kometa goes to TMDB and the other sites through the VPN by itself (Plex and your home network stay direct); its log says *Kometa goes to TMDB and the other sites through the VPN*. Without the VPN, only another provider or a VPN helps: changing DNS does not, because the provider cuts the connection by the site's name.

### Membarr
A Discord bot. When someone in your Discord server gets the role you choose (you give it by hand, or a membership bot gives it), the bot sends them a private message asking for their Plex email, and invites that email to your Plex. When the role is taken away, or they leave the server, they are taken off Plex again. Membarr has no page of its own: it is set up on the **Stack** page.

1. Turn on *App: Membarr* in the Unraid template, then **Apply**.
2. Connect Plex: **Settings → Apps → Add → Plex** (or turn on the built-in Plex). Membarr invites to Plex only.
3. Make the bot: open [discord.com/developers/applications](https://discord.com/developers/applications) → **New Application** → give it a name. On **Bot**, press **Reset Token** and copy the token. On the same page turn on **Server Members Intent** and **Message Content Intent** and save.
4. On the **Stack** page, in the **Membarr** panel, paste the token, type the role's name (like *Plex Member*; several roles: separate them with commas) and press **Save and start**.
5. Press **Add the bot to your Discord server** in the panel and pick your server.
6. In Discord, make the role (Server Settings → Roles) and drag the bot's own role above it.

If Membarr stops soon after starting (a wrong bot token, or one of the two intents off), it waits before trying again: 1 minute, then 2, 4 … up to an hour, so Discord does not reset the token for logging in too often. Saving its settings on the Stack page starts it at once. If Discord did reset the token (it emails you), press **Reset Token** on the bot's page, copy the new one and paste it in the panel.

Invited people get all your Plex libraries. If Seerr has an outside address (Settings → Outside addresses), the bot also tells them where to ask for things. In Discord, admins can also use Membarr's own commands: `/plex invite`, `/plex remove`, `/membarr dbls` (the list of who was invited).

**Charging money for it**: a membership bot (for example one that takes payments and gives a role) can give the role, and Membarr does the rest. Plex's terms do not allow charging people for access to your server, and charging for films and shows you do not hold the rights to is against copyright law in most countries, India included.

### Tunarr
Makes TV channels out of your own films and shows: a 24-hour cartoon channel for the kids, "90s Bollywood", a channel that plays one show from the first episode, with a TV guide. Plex and Jellyfin show them in **Live TV**.

1. Turn on *App: Tunarr* and map port 8000, then **Apply**. GoatMediaStackarr gives Tunarr your Plex (or Jellyfin) as its media source by itself.
2. Open Tunarr (Stack page → Open), **Channels → New channel**, pick what plays on it.
3. In Plex: **Settings → Live TV & DVR → Set up Plex DVR**, and enter this server's address with port 8000 (like `192.168.1.10:8000`) if Plex does not find it; pick the channels and, for the guide, the XMLTV address Tunarr shows (`http://192.168.1.10:8000/api/xmltv.xml`). In Jellyfin: **Dashboard → Live TV**, add a tuner *HDHomeRun* at the same address and the same guide address.

Watching a Tunarr channel needs Plex Pass for Plex's Live TV (Jellyfin is free).

### Lingarr
Translates subtitles: when a film has only English subtitles, Lingarr makes Hindi (or any language) ones from them, for the films and shows Radarr and Sonarr have. It is set up with Radarr and Sonarr here.

1. Turn on *App: Lingarr* and map port 9876, then **Apply**.
2. Open Lingarr (Stack page → Open). **Settings → Services**: pick the translator. *Google* and *Bing* are free and need nothing; DeepL, OpenAI, Gemini, Anthropic and others give better translations with a key of your own.
3. **Settings → Languages**: the languages to translate from (English) and to (Hindi, say). Turn on **Automation** to have new subtitles translated by themselves, or translate a film from its list.

### SuggestArr
Looks at what the people on your Plex (or Jellyfin) finish watching and asks Seerr for similar films and shows, a few at a time, on a schedule.

1. Turn on *App: SuggestArr* and map port 5000, then **Apply**. GoatMediaStackarr fills in Seerr and your media server for it.
2. Open SuggestArr (Stack page → Open) and go through its set-up: it asks for a TMDB API key (filled in if you gave one under Settings → Lists), which people's watching to use, how many suggestions and how often. Requests it makes go through Seerr like anyone's, so your request rules and approval still apply.

### Posterr
A poster screen in the style of a cinema: what is playing now, coming soon (from Sonarr and Radarr), new arrivals and random picks from your library. Open it full screen on a spare TV, an old tablet or a phone on a stand.

1. Turn on *App: Posterr* and map port 3000, then **Apply**. GoatMediaStackarr fills in Plex, Sonarr and Radarr and gives its settings page a password of its own (Stack page → logins).
2. Open it (Stack page → Open) on the screen you want it on. Its settings (what to show, how long each poster stays, themes) are at `/settings` on the same address.

### Wizarr
Invite links for friends and family. Whoever opens one gets an account on your Plex, Jellyfin or Emby and a short walk-through of how to start watching. Wizarr has its own page on port 5690.

Turn on *App: Wizarr* in the Unraid template and map port 5690. Wizarr **sets itself up**:
- its admin account is made for you; the login is on the **Stack** page (*Logins made for you*)
- your Plex, Jellyfin and Emby (the ones under Settings → Apps) are added to it, with your outside addresses
- GoatMediaStackarr connects to it with its own API key, so **Settings → Users → Invites → Wizarr invite link** works straight away

A server you add later is added to Wizarr too. Anything you set up in Wizarr yourself is left as it is (a Wizarr that already had an admin keeps it, and a media server it already has is not added twice).

Friends outside your home need to reach the link: give Wizarr an outside address (see [[Remote access]]) and enter it on the Stack page under **From outside your home**, so the links use it.

### Unpackerr
For downloads that arrive as `.rar` (or `.zip`, `.7z`) archives. It unpacks them, waits for Sonarr, Radarr or Lidarr to import, then removes the unpacked copy (the archive keeps seeding). `UNPACKERR_PROTOCOLS=torrent,usenet` also handles usenet.

### cross-seed
Finds the torrents you already have on your *other* trackers and seeds them there too, with no extra download (hard links in `downloads/cross-seed`, so no extra space). It uses every torrent tracker in Prowlarr. Each finished torrent is searched right away; **Find on other trackers** on a torrent searches it on demand. After adding a tracker to Prowlarr, restart cross-seed on the Stack page.

### autobrr
Grabs new releases from your private trackers' IRC announce channels the moment they appear. Open it from the Stack page, make its account, add your trackers' IRC details and filters, and add qBittorrent as its download client (`127.0.0.1:8080` with the qBittorrent login from the Stack page).

## Seerr and its media server
Seerr works with one media server: Jellyfin when it runs, otherwise Plex. `SEERR_MEDIA_SERVER=plex` picks Plex while both run (decided on Seerr's first setup).

## Restart, stop, start, logins
The **Stack** page lists every app with its health and version, and **Restart**, **Stop**, **Start**, **Logs** and its own page. *Logins made for you* shows the logins GoatMediaStackarr made, with **Change** where the app allows it (Sonarr, Radarr, Lidarr and Prowlarr are given the new password too).
