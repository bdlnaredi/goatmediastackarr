#!/command/with-contenv bash
# Starts one engine as the PUID/PGID user. Apps listed in VPN_APPS also get the VPN group,
# which is what sends their traffic through the tunnel (see vpn-init.sh).
# Settings changed in the interface (settings.json) take priority over the container template.
eval "$(node "$(dirname "$0")/settings.js" env 2>/dev/null)"
set -u
name="$1"
PUID="${PUID:-99}"; PGID="${PGID:-100}"; GID="${GOAT_VPN_GID:-9000}"
in_list() { [[ ",${2// /}," == *",$1,"* ]]; }

# ruTorrent and Deluge each have a second service for their web page; it is on when the app is.
app="${name%-web}"
# File Browser is always there (it is small), unless GOAT_FILEBROWSER=false.
if [[ "$name" == filebrowser && "${GOAT_FILEBROWSER:-true}" == false ]]; then echo "[goat] File Browser is turned off (GOAT_FILEBROWSER)."; exec sleep infinity; fi
if [[ "$name" != ui && "$name" != wire && "$name" != sitefetch && "$name" != filebrowser ]] && ! in_list "$app" "${GOAT_ENGINES,,}"; then
  echo "[goat] $name is turned off (its App switch, or Apps to run)."
  exec sleep infinity
fi

# Each app keeps its own log too (Settings → Logs reads it): /config/logs/<app>/current, about 3 MB, with the lines
# still going to the container's log as before. GOAT_APP_LOGS=false turns this off.
# s6-log: "1" copies each line to the container's log as it was; the options before the folder (keep 2 old files of
# 1 MB, put the time in front) apply to the folder only, since each option is for the next action alone.
if [[ "${GOAT_APP_LOGS:-true}" != false ]] && command -v s6-log >/dev/null 2>&1 && mkdir -p "/config/logs/$name" 2>/dev/null; then
  # If s6-log cannot start (the folder is still locked by the last run's, say), cat passes the lines on as before.
  exec > >(s6-log 1 n2 s1000000 T "/config/logs/$name" || exec cat) 2>&1
fi

# App packs (the published image): an app that is a pack starts once its download is here (packs.js). Normally the
# container's start already fetched it; if that failed (no internet), it is tried again each time the app starts.
case "$name" in
  rutorrent|rutorrent-web) pack=rutorrent; pdir=rtorrent ;; deluge|deluge-web) pack=deluge; pdir=deluge ;;
  tautulli|nzbget|bazarr|sabnzbd|kometa|cross-seed|wizarr|membarr|tunarr|lingarr|suggestarr|posterr|seerr) pack="$name"; pdir="$name" ;; *) pack="" ;;
esac
if [[ -n "$pack" && ! -e "/opt/$pdir" ]] && jq -e --arg a "$pack" '.apps[$a]' /opt/goat/packs.json >/dev/null 2>&1; then
  /usr/local/bin/node "$(dirname "$0")/packs.js" ensure "$pack" || true
  if [[ ! -e "/opt/$pdir" ]]; then echo "[goat] $name is not downloaded yet; trying again in a minute."; sleep 60; exit 1; fi
fi

# Start order (start-order.js): while the container is starting, the helpers start first (FlareSolverr and Byparr,
# then the download apps, then Prowlarr), the main apps after them (Sonarr, Radarr, Lidarr, then Plex, Jellyfin,
# Emby), and the apps that use those last. Each waits, at most GOAT_START_WAIT seconds, for the steps before it.
/usr/local/bin/node "$(dirname "$0")/start-order.js" wait "$name" || true

groups="$PGID"
vpn_list="${VPN_APPS:-}"; vpn_list="${vpn_list,,}"
# FlareSolverr visits indexer sites on Prowlarr's behalf, so it uses the VPN whenever Prowlarr does.
in_list prowlarr "$vpn_list" && vpn_list="$vpn_list,flaresolverr,byparr"
# ruTorrent's rTorrent and Deluge's daemon download torrents, so they follow qBittorrent onto the VPN. Their web pages
# (rutorrent-web, deluge-web) never use the VPN: they must answer on your network.
in_list qbittorrent "$vpn_list" && vpn_list="$vpn_list,rutorrent,deluge,transmission,autobrr,cross-seed"
in_list sabnzbd "$vpn_list" && vpn_list="$vpn_list,nzbget"
# The site browser's helper always uses the VPN when the VPN is on (sites added "without the VPN" do not use it at all).
vpn_list="$vpn_list,sitefetch"
vpn_on="${VPN_ENABLED:-false}"
if [[ "${vpn_on,,}" == true ]] && in_list "$name" "$vpn_list"; then
  if [[ ! -f /run/goat/killswitch-ok ]]; then
    echo "[goat] Not starting $name: the VPN kill switch is not active, and $name must only use the VPN."
    sleep 60; exit 1
  fi
  groups="$PGID,$GID"
fi

export HOME="/config/$app"
umask "${UMASK:-002}"
# Less memory (GOAT_LOW_MEMORY=false turns this off):
# - every app: at most two malloc arenas, the C library's memory pools (by default up to 8 per CPU core, each keeping
#   freed memory for itself), which is where most of a long-running app's "unused but held" memory goes;
# - Sonarr, Radarr, Lidarr, Prowlarr and Jellyfin (.NET): the workstation garbage collector, which keeps one small heap
#   instead of one per core, and gives memory back sooner;
# - GoatMediaStackarr's own page, Seerr and cross-seed (Node.js): a smaller young-object area.
if [[ "${GOAT_LOW_MEMORY:-true}" != false ]]; then
  export MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072
  case "$name" in
    sonarr|radarr|lidarr|prowlarr|jellyfin|emby) export DOTNET_gcServer=0 DOTNET_GCConserveMemory=5 DOTNET_TieredPGO=0 ;;
    ui|seerr|cross-seed|sitefetch) export NODE_OPTIONS="${NODE_OPTIONS:-} --max-semi-space-size=4" ;;
  esac
fi
case "$name" in
  sonarr|radarr|lidarr|prowlarr)
    bin="/opt/$name/${name^}"; cmd=("$bin" -nobrowser "-data=/config/$name") ;;
  bazarr)
    cd /opt/bazarr || exit 1
    # Run Bazarr's worker directly. Its bazarr.py launcher does not pass a stop on to the worker, which then keeps
    # port 6767 and makes every later start fail ("port already in use", code -105). Bazarr's own restart and
    # shutdown write these files and exit; s6 then starts it again.
    export STOPFILE=/config/bazarr/bazarr.stop RESTARTFILE=/config/bazarr/bazarr.restart
    rm -f "$STOPFILE" "$RESTARTFILE"
    # A worker left behind by an older version of this container still holds the port; stop it first.
    pkill -f 'bazarr/main\.py --no-update' 2>/dev/null && sleep 2
    cmd=(/opt/bazarr/venv/bin/python -u /opt/bazarr/bazarr/main.py --no-update --config /config/bazarr) ;;
  qbittorrent)
    # qBittorrent keeps a lock file with its process number, and quits ("LocalPeer: failed to connect to server") when
    # that number is in use. After a stop that was cut short the file stays, and after a restart another app can have the
    # number, so it would never start again. Only this service starts it: any copy still running is a leftover (stopped
    # first, with time to save), and with none running the lock is old.
    if pgrep -x qbittorrent-nox >/dev/null; then
      echo "[goat] qbittorrent: stopping a copy left running from before."
      pkill -x qbittorrent-nox
      for _ in $(seq 1 60); do pgrep -x qbittorrent-nox >/dev/null || break; sleep 1; done
      pkill -9 -x qbittorrent-nox && sleep 1
    fi
    rm -f /config/qbittorrent/qBittorrent/config/{lockfile,ipc-socket}
    # It must be able to write its own settings folder (it puts the lock there).
    chown "$PUID:$PGID" /config/qbittorrent /config/qbittorrent/qBittorrent /config/qbittorrent/qBittorrent/config 2>/dev/null
    # It gives the same message when it cannot write there at all (disk full, read-only, wrong owner), so say which it is.
    qd=/config/qbittorrent/qBittorrent/config
    if ! werr=$(s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" sh -c 'echo test > "$1/.goat-write" && rm -f "$1/.goat-write"' _ "$qd" 2>&1); then
      rm -f "$qd/.goat-write"
      echo "[goat] qbittorrent cannot start: user $PUID:$PGID cannot write in $qd (${werr:-unknown reason}). Space there: $(df -h "$qd" 2>/dev/null | awk 'NR==2 {print $4 " free of " $2 " (" $5 " used)"}'). Free some space on the disk with the config folder (appdata), or correct its permissions. Trying again in 30 seconds."
      sleep 30; exit 1
    fi
    cmd=(/usr/local/bin/qbittorrent-nox --profile=/config/qbittorrent --webui-port=8080) ;;
  rutorrent)
    # rTorrent, the downloader behind ruTorrent. -D keeps the older command names ruTorrent still uses.
    export TERM=xterm
    # A lock left behind when the container stopped would keep it from starting.
    rm -f /config/rutorrent/session/rtorrent.lock
    # rTorrent must be able to write its session (it locks it); a folder or file in it owned by someone else stops it.
    find /config/rutorrent \( ! -user "$PUID" -o ! -group "$PGID" \) -exec chown -h "$PUID:$PGID" {} + 2>/dev/null
    cmd=(/opt/rtorrent/bin/rtorrent -n -D -o import=/config/rutorrent/rtorrent.rc) ;;
  rutorrent-web)
    # ruTorrent's page on port 8090, served by PHP's own web server behind a small gatekeeper that asks for the login
    # made for you (rutorrent-router.php). It reads its settings from these RU_ variables.
    sec=/config/goat/secrets.json
    export RU_USER="$(jq -r '.rutorrentUser // "goat"' "$sec")" RU_PASS="$(jq -r '.rutorrentPass // ""' "$sec")"
    export RU_SCGI_HOST=127.0.0.1 RU_SCGI_PORT=5000 RU_TOP_DIR=/ RU_PROFILE_PATH=/config/rutorrent/share
    export RU_TEMP_DIRECTORY=/config/rutorrent/tmp RU_LOG_FILE=/config/rutorrent/errors.log PHP_CLI_SERVER_WORKERS=8
    # Start once rTorrent answers, so the first page does not time out waiting for it (up to a minute).
    for _ in $(seq 1 60); do (exec 3<>/dev/tcp/127.0.0.1/5000) 2>/dev/null && break; sleep 1; done
    # PHP's web server answers with several worker processes. A worker left over from before a restart (after the
    # login was changed, say) would keep the port and keep asking for the old password, so stop any first.
    pkill -f -- '-S 0\.0\.0\.0:8090' 2>/dev/null && sleep 1
    # Open ruTorrent once in the background, so its plugins (RSS, scheduler, ratio rules) run without anyone opening it.
    ( sleep 15; curl -fsS -o /dev/null -u "$RU_USER:$RU_PASS" http://127.0.0.1:8090/php/getplugins.php || true ) &
    cmd=(/usr/bin/php -d variables_order=EGPCS -d memory_limit=256M -d upload_max_filesize=32M -d post_max_size=40M -d max_execution_time=300
         -S 0.0.0.0:8090 -t /opt/rutorrent /opt/goat/bin/rutorrent-router.php) ;;
  deluge)
    # Deluge's daemon. Only reachable inside the container; its Web UI (deluge-web) is the way in.
    cmd=(/opt/deluge/bin/deluged -d -c /config/deluge -L info) ;;
  deluge-web)
    cmd=(/opt/deluge/bin/deluge-web -d -c /config/deluge -p 8112 -i 0.0.0.0 -L info) ;;
  sabnzbd)
    cmd=(/opt/sabnzbd/venv/bin/python /opt/sabnzbd/SABnzbd.py --config-file /config/sabnzbd/sabnzbd.ini --browser 0) ;;
  jellyfin)
    cmd=(/usr/bin/jellyfin --datadir /config/jellyfin/data --configdir /config/jellyfin/config
         --cachedir /config/jellyfin/cache --logdir /config/jellyfin/log --webdir /usr/share/jellyfin/web)
    # Jellyfin will not start without a working ffmpeg, so point it at whichever one is installed.
    for ff in /usr/lib/jellyfin-ffmpeg/ffmpeg /usr/bin/ffmpeg; do [[ -x "$ff" ]] && { cmd+=(--ffmpeg "$ff"); break; }; done
    export TMPDIR=/config/jellyfin/tmp; mkdir -p "$TMPDIR" && chown "$PUID:$PGID" "$TMPDIR" ;;
  seerr)
    # Seerr cannot run under a sub-address, so it has its own port (5055) for its request page. It has its own sign-in.
    cd /opt/seerr || exit 1
    export NODE_ENV=production CONFIG_DIRECTORY=/config/seerr HOST=0.0.0.0 PORT=5055
    # With the VPN on, Seerr goes to TMDB through the VPN helper's relay (init.js, seerrProxy). TMDB_VPN=false: direct.
    /usr/local/bin/node /opt/goat/bin/init.js seerr || true
    cmd=(/usr/local/bin/node dist/index.js) ;;
  tautulli)
    if in_list plex "${GOAT_ENGINES,,}"; then
      # When Plex is being linked (PLEX_CLAIM), give it up to 10 minutes to download and link first,
      # so Tautulli starts already connected to it.
      prefs="/config/plex/Library/Application Support/Plex Media Server/Preferences.xml"
      [[ -n "${PLEX_CLAIM:-}" ]] && for _ in $(seq 1 120); do grep -q 'PlexOnlineToken="[^"]' "$prefs" 2>/dev/null && break; sleep 5; done
    fi
    # Points Tautulli at the built-in Plex, or at your own Plex server when that is set.
    /usr/local/bin/node /opt/goat/bin/init.js tautulli
    cmd=(/usr/bin/python3 /opt/tautulli/Tautulli.py --datadir /config/tautulli --config /config/tautulli/config.ini --nolaunch) ;;
  flaresolverr)
    if [[ "$(uname -m)" != x86_64 ]]; then
      echo "[goat] FlareSolverr only offers a ready-made build for x86 servers, so it is not available on $(uname -m)."
      exec sleep infinity
    fi
    # Its bundled Chromium needs some system libraries. They are added the first time it runs in this container,
    # instead of making the image bigger for everyone.
    fs_libs() {
      echo "[goat] Adding the libraries FlareSolverr's browser needs (first start only)..."
      if apt-get update -qq && apt-get install -y -qq --no-install-recommends libnss3 libnspr4 libatk-bridge2.0-0t64 libatk1.0-0t64 \
           libatspi2.0-0t64 libgbm1 libdrm2 libwayland-server0 libwayland-client0 libxkbcommon0 libasound2t64 libcups2t64 libdbus-1-3 libxcomposite1 libxdamage1 libxrandr2 \
           libxfixes3 libxi6 libxext6 libxrender1 libxss1 libpango-1.0-0 libcairo2 libgtk-3-0t64 libglib2.0-0t64 fontconfig \
           fonts-liberation xvfb xauth >/dev/null; then
        mkdir -p /var/lib/goat && touch /var/lib/goat/flaresolverr-libs; rm -rf /var/lib/apt/lists/*
      else echo "[goat] Could not add them (no internet?). Trying again in a minute."; sleep 60; exit 1; fi
    }
    [[ -f /var/lib/goat/flaresolverr-libs ]] || fs_libs
    mkdir -p /config/flaresolverr && chown "$PUID:$PGID" /config/flaresolverr
    if ! s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" /opt/goat/bin/flaresolverr-install.sh; then sleep 60; exit 1; fi
    # FlareSolverr reads the browser's version from "chrome --version" and gives up without it. Ask the browser
    # ourselves, the same way, so the real reason shows in the log; missing libraries are added again.
    fs_dir=/config/flaresolverr/app/flaresolverr fs_chrome=/config/flaresolverr/app/flaresolverr/_internal/chrome/chrome
    fs_ver() { s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" env HOME=/config/flaresolverr LD_LIBRARY_PATH="$fs_dir/_internal" "$fs_chrome" --version 2>&1 | head -c 600; }
    v=$(fs_ver)
    if ! grep -Eq '[0-9]+\.[0-9]+\.' <<<"$v"; then
      echo "[goat] FlareSolverr's browser did not start: ${v:-no answer}"
      miss=$(LD_LIBRARY_PATH="$fs_dir/_internal" ldd "$fs_chrome" 2>/dev/null | awk '/not found/ {print $1}' | tr '\n' ' ')
      [[ -n "$miss" ]] && echo "[goat] Libraries it cannot find: $miss"
      rm -f /var/lib/goat/flaresolverr-libs; fs_libs; v=$(fs_ver)
      grep -Eq '[0-9]+\.[0-9]+\.' <<<"$v" || { echo "[goat] FlareSolverr's browser still does not start: ${v:-no answer}. Trying again in 5 minutes."; sleep 300; exit 1; }
    fi
    echo "[goat] FlareSolverr's browser: $v"
    # FlareSolverr's Linux build downloads a chromedriver for its browser at every start, through the VPN when the VPN
    # is on, and stops ("Error getting browser User-Agent ... name resolution") when that lookup fails. Fetch the
    # matching one here instead, once per browser version and outside the VPN, and put it where FlareSolverr looks
    # first (/app/chromedriver, as in its own Docker image); then it starts without going online at all.
    major=$(grep -oE '[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+' <<<"$v" | head -n1 | cut -d. -f1)
    cd_dir=/config/flaresolverr/chromedriver/$major
    if [[ -n "$major" && ! -x "$cd_dir/chromedriver" ]]; then
      if s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" bash -c '
          set -e; d="$1"; m="$2"; t=$(mktemp -d); trap "rm -rf $t" EXIT
          ver=$(curl -fsSL --retry 3 --max-time 30 "https://googlechromelabs.github.io/chrome-for-testing/LATEST_RELEASE_$m")
          curl -fsSL --retry 3 --max-time 180 -o "$t/cd.zip" "https://storage.googleapis.com/chrome-for-testing-public/$ver/linux64/chromedriver-linux64.zip"
          unzip -q "$t/cd.zip" -d "$t" && mkdir -p "$d" && install -m 755 "$t/chromedriver-linux64/chromedriver" "$d/chromedriver.new" && mv "$d/chromedriver.new" "$d/chromedriver"
          echo "$ver" > "$d/VERSION"' _ "$cd_dir" "$major"; then
        echo "[goat] FlareSolverr's chromedriver $(cat "$cd_dir/VERSION" 2>/dev/null) is ready."
        find /config/flaresolverr/chromedriver -mindepth 1 -maxdepth 1 -type d ! -name "$major" -exec rm -rf {} + 2>/dev/null
      else
        echo "[goat] Could not download FlareSolverr's chromedriver; FlareSolverr will try to fetch it itself."
      fi
    fi
    if [[ -x "$cd_dir/chromedriver" ]]; then mkdir -p /app && ln -sfn "$cd_dir/chromedriver" /app/chromedriver
    else rm -f /app/chromedriver; fi
    export HOST=127.0.0.1 PORT=8191 HEADLESS=true LOG_LEVEL="${FLARESOLVERR_LOG_LEVEL:-info}" TZ="${TZ:-UTC}"
    cd /config/flaresolverr/app/flaresolverr || exit 1
    cmd=(./flaresolverr) ;;
  plex)
    mkdir -p /config/plex && chown "$PUID:$PGID" /config/plex
    if ! s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" /opt/goat/bin/plex-install.sh; then sleep 60; exit 1; fi
    export PLEX_MEDIA_SERVER_HOME=/config/plex/pms/usr/lib/plexmediaserver
    export PLEX_MEDIA_SERVER_APPLICATION_SUPPORT_DIR="/config/plex/Library/Application Support"
    export PLEX_MEDIA_SERVER_MAX_PLUGIN_PROCS=6 PLEX_MEDIA_SERVER_INFO_VENDOR=Docker PLEX_MEDIA_SERVER_INFO_DEVICE="GoatMediaStackarr"
    export LD_LIBRARY_PATH="$PLEX_MEDIA_SERVER_HOME/lib" TMPDIR=/config/plex/tmp
    mkdir -p "$PLEX_MEDIA_SERVER_APPLICATION_SUPPORT_DIR" /config/plex/tmp && chown "$PUID:$PGID" /config/plex/Library "$PLEX_MEDIA_SERVER_APPLICATION_SUPPORT_DIR" /config/plex/tmp
    # Plex leaves a PID file behind when the container stops; a stale one stops it starting again.
    rm -f "$PLEX_MEDIA_SERVER_APPLICATION_SUPPORT_DIR/Plex Media Server/plexmediaserver.pid"
    cmd=("$PLEX_MEDIA_SERVER_HOME/Plex Media Server") ;;
  ui)
    cd /opt/goat/ui || exit 1
    export HOME=/config/ui PORT=2806 DATA_DIR=/config/ui GOAT_MANAGED=/config/goat/managed.json GOAT_RUN=/run/goat GOAT_WIRED=/config/goat/wired.json
    cmd=(/usr/local/bin/node server.js) ;;
  filebrowser)
    # File Browser: your media and downloads folders in the browser (upload, download, rename, move, delete). It opens
    # through GoatMediaStackarr at /engines/filebrowser/ for admins only, so it has no sign-in of its own.
    export HOME=/config/filebrowser
    fb=/opt/filebrowser/filebrowser db=/config/filebrowser/filebrowser.db
    mkdir -p /config/filebrowser /files && chown "$PUID:$PGID" /config/filebrowser
    ln -sfn "${MEDIA_DIR:-/media}" /files/media; ln -sfn "${DOWNLOADS_DIR:-/downloads}" /files/downloads
    as() { s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" "$@"; }
    opts=(--address 127.0.0.1 --port "${GOAT_PORT_FILEBROWSER:-8095}" --root /files --baseurl /engines/filebrowser --auth.method=noauth)
    if [[ ! -f "$db" ]]; then
      as "$fb" -d "$db" config init "${opts[@]}" >/dev/null && as "$fb" -d "$db" users add goat "$(head -c 24 /dev/urandom | base64 | tr -dc A-Za-z0-9)" --perm.admin >/dev/null
    else as "$fb" -d "$db" config set "${opts[@]}" >/dev/null; fi
    # /files/media and /files/downloads point at your folders; newer File Browser versions only follow such links when
    # told to (without it the folders open as "403 Forbidden").
    cmd=("$fb" -d "$db" --followExternalSymlinks) ;;
  cross-seed)
    mkdir -p /config/cross-seed && chown -R "$PUID:$PGID" /config/cross-seed
    export CONFIG_DIR=/config/cross-seed
    node /opt/goat/bin/crossseed.js; rc=$?
    if (( rc == 3 )); then sleep 300; exit 1; fi
    (( rc == 0 )) || { sleep 60; exit 1; }
    # cross-seed pauses a tracker after an error or "too many requests" and remembers that across restarts (an hour
    # or more), which leaves new torrents "filtered by temporarily disabled indexers". A restart starts them afresh.
    if [[ -s /config/cross-seed/cross-seed.db ]]; then
      /opt/cross-seed/node_modules/.bin/cross-seed clear-indexer-failures >/dev/null 2>&1 \
        && echo "[goat] cross-seed: paused trackers cleared, every tracker is searched again" || true
    fi
    chown -R "$PUID:$PGID" /config/cross-seed "${DOWNLOADS_DIR:-/downloads}/cross-seed" 2>/dev/null || true
    cmd=(/opt/cross-seed/node_modules/.bin/cross-seed daemon) ;;
  autobrr)
    # autobrr's own settings: behind GoatMediaStackarr's address at /engines/autobrr, listening inside the container only.
    mkdir -p /config/autobrr && chown "$PUID:$PGID" /config/autobrr
    f=/config/autobrr/config.toml
    if [[ ! -s "$f" ]]; then
      printf '# Made by GoatMediaStackarr on first start; your changes here are kept.\nhost = "127.0.0.1"\nport = %s\nbaseUrl = "/engines/autobrr/"\nlogPath = "/config/autobrr/logs/autobrr.log"\nlogLevel = "INFO"\ncheckForUpdates = false\nsessionSecret = "%s"\nbaseUrlModeLegacy = false\n' \
        "${GOAT_PORT_AUTOBRR:-7474}" "$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" > "$f"
      chown "$PUID:$PGID" "$f"; chmod 600 "$f"
    fi
    # Without this autobrr ignores baseUrl for its API (the "legacy" mode) and the page behind /engines/autobrr breaks.
    grep -q '^baseUrlModeLegacy' "$f" || echo 'baseUrlModeLegacy = false' >> "$f"
    mkdir -p /config/autobrr/logs && chown "$PUID:$PGID" /config/autobrr/logs
    cmd=(/usr/local/bin/autobrr --config /config/autobrr) ;;
  unpackerr)
    # Unpackerr: unpacks downloads that come as .rar (and .zip, .7z…) archives, so Sonarr, Radarr and Lidarr can import
    # them, then removes the unpacked copy once they have. It watches each app's queue through its API key.
    mkdir -p /config/unpackerr && chown "$PUID:$PGID" /config/unpackerr
    key() { sed -n 's:.*<ApiKey>\([^<]*\)</ApiKey>.*:\1:p' "/config/$1/config.xml" 2>/dev/null | head -n1; }
    n=0
    for a in sonarr radarr lidarr; do
      in_list "$a" "${GOAT_ENGINES,,}" || continue
      k=$(key "$a"); [[ -z "$k" ]] && continue
      A="${a^^}"; port=$(node -e "process.stdout.write(String(require('/opt/goat/bin/engines.js').ENGINES['$a'].port))")
      export "UN_${A}_0_URL=http://127.0.0.1:${port}/engines/${a}" "UN_${A}_0_API_KEY=${k}" "UN_${A}_0_PATHS_0=${DOWNLOADS_DIR:-/downloads}"
      export "UN_${A}_0_PROTOCOLS=${UNPACKERR_PROTOCOLS:-torrent}" "UN_${A}_0_DELETE_ORIG=false" "UN_${A}_0_DELETE_DELAY=${UNPACKERR_DELETE_DELAY:-5m}"
      n=$((n+1))
    done
    if (( n == 0 )); then echo "[goat] Unpackerr waits for Sonarr, Radarr or Lidarr to make their API keys (first start). Trying again in a minute."; sleep 60; exit 1; fi
    # Its log goes to its own file (not the container log, which it would fill with a queue line every minute).
    export UN_LOG_FILE=/config/unpackerr/unpackerr.log UN_LOG_FILES=3 UN_LOG_FILE_MB=5 UN_QUIET=true UN_LOG_QUEUES=10m UN_DEBUG="${UNPACKERR_DEBUG:-false}"
    export UN_INTERVAL="${UNPACKERR_INTERVAL:-2m}" UN_START_DELAY=1m UN_RETRY_DELAY=5m UN_MAX_RETRIES=3 UN_PARALLEL="${UNPACKERR_PARALLEL:-1}"
    export UN_FILE_MODE=0664 UN_DIR_MODE=0775 UN_ACTIVITY=false
    echo "[goat] Unpackerr watches $n app(s) for archives in ${DOWNLOADS_DIR:-/downloads}."
    cmd=(/usr/local/bin/unpackerr) ;;
  transmission)
    # Transmission's daemon; init.js wrote its settings (only inside the container, page at /engines/transmission/web/).
    cmd=(/usr/bin/transmission-daemon -f -g /config/transmission --logfile /dev/stdout) ;;
  nzbget)
    # NZBGet in the foreground (-s); init.js wrote nzbget.conf. Its page opens through GoatMediaStackarr.
    cmd=(/opt/nzbget/nzbget -s -c /config/nzbget/nzbget.conf -o OutputMode=log) ;;
  emby)
    mkdir -p /config/emby && chown "$PUID:$PGID" /config/emby
    if ! s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" /opt/goat/bin/emby-install.sh; then sleep 60; exit 1; fi
    A=/config/emby/app/opt/emby-server
    export AMDGPU_IDS=$A/share/libdrm/amdgpu.ids FONTCONFIG_PATH=$A/etc/fonts LD_LIBRARY_PATH=$A/lib:$A/extra/lib LIBVA_DRIVERS_PATH=$A/extra/lib/dri \
      OCL_ICD_VENDORS=$A/extra/etc/OpenCL/vendors PCI_IDS_PATH=$A/share/hwdata/pci.ids SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt
    mkdir -p /config/emby/data && chown "$PUID:$PGID" /config/emby/data
    cmd=("$A/system/EmbyServer" -programdata /config/emby/data -ffdetect "$A/bin/ffdetect" -ffmpeg "$A/bin/ffmpeg" -ffprobe "$A/bin/ffprobe" -restartexitcode 3) ;;
  kometa)
    # Kometa: Plex collections and overlays. GoatMediaStackarr writes its config.yml (Stack page, Kometa); it then runs
    # every night at the time set there, and once straight away when asked (the run-now file).
    mkdir -p /config/kometa && chown "$PUID:$PGID" /config/kometa
    if [[ ! -s /config/kometa/config.yml ]]; then echo "[goat] Kometa waits to be set up: open GoatMediaStackarr, Stack, Kometa."; sleep 300; exit 1; fi
    cd /opt/kometa || exit 1
    # With the VPN on, Kometa reaches the internet through the VPN helper's HTTPS relay (sitefetch.js), because some
    # providers block TMDB (Jio cuts api.themoviedb.org). Plex, the apps here and the home network stay direct.
    # KOMETA_VPN=false turns this off.
    kvpn="${KOMETA_VPN:-true}"; venabled="${VPN_ENABLED:-false}"
    if [[ "${venabled,,}" == "true" && "${kvpn,,}" != "false" ]]; then
      plexhost=$(sed -n 's#^  url: *["'"'"']\{0,1\}https\{0,1\}://\([^/:"'"'"']*\).*#\1#p' /config/kometa/config.yml | head -1)
      export HTTPS_PROXY=http://127.0.0.1:8899 HTTP_PROXY=http://127.0.0.1:8899
      export NO_PROXY="localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10,.local,.lan,.home,.internal${plexhost:+,$plexhost}"
      export https_proxy="$HTTPS_PROXY" http_proxy="$HTTP_PROXY" no_proxy="$NO_PROXY"
      echo "[goat] Kometa goes to TMDB and the other sites through the VPN (Plex${plexhost:+ at $plexhost} directly)."
    fi
    if [[ -f /config/kometa/run-now ]]; then
      rm -f /config/kometa/run-now
      echo "[goat] Kometa: running now, as asked."
      s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" /opt/kometa/venv/bin/python kometa.py --config /config/kometa/config.yml --run --read-only-config || echo "[goat] Kometa's run ended with a problem (see its log)."
    fi
    t=$(cat /config/kometa/time 2>/dev/null); [[ "$t" =~ ^[0-2][0-9]:[0-5][0-9]$ ]] || t=04:00
    cmd=(/opt/kometa/venv/bin/python kometa.py --config /config/kometa/config.yml --times "$t" --read-only-config) ;;
  membarr)
    # Membarr: the Discord bot that invites people with a chosen role to Plex. GoatMediaStackarr writes its settings
    # (Stack page, Membarr): config.ini with Plex's address and key and the role, and the bot's token.
    mkdir -p /config/membarr && chown "$PUID:$PGID" /config/membarr
    tok=$(cat /config/membarr/token 2>/dev/null)
    if [[ -z "$tok" || ! -s /config/membarr/config.ini ]]; then echo "[goat] Membarr waits to be set up: open GoatMediaStackarr, Stack, Membarr."; sleep 300; exit 1; fi
    # It logs in to Discord each time it starts, and Discord resets the bot's token after about 1000 logins in a short
    # time. So when it stops soon after starting, the next start waits longer each time: 1, 2, 4 … up to 60 minutes.
    bo=/config/membarr/.restarts   # removed when its settings are saved, so a fix starts it at once
    read -r last n 2>/dev/null < "$bo" || { last=0; n=0; }
    now=$(date +%s)
    if (( now - ${last:-0} < 600 )); then n=$(( ${n:-0} + 1 )); else n=0; fi
    if (( n > 0 )); then w=$(( 60 * (1 << (n > 7 ? 6 : n - 1)) )); (( w > 3600 )) && w=3600
      echo "[goat] Membarr stopped soon after starting (look above for why: a wrong or reset bot token, or Server Members Intent or Message Content Intent turned off in Discord). Starting again in $((w / 60)) minute(s)."
      sleep "$w"; now=$(date +%s); fi
    echo "$now $n" > "$bo"
    cd /opt/membarr || exit 1
    export token="$tok" PYTHONUNBUFFERED=1
    if [[ -s /config/membarr/seer_request_url ]]; then seer_request_url=$(cat /config/membarr/seer_request_url); export seer_request_url; fi
    cmd=(/opt/membarr/venv/bin/python -u run.py) ;;
  byparr)
    # Byparr: answers like FlareSolverr, with Camoufox (a Firefox made for this). Downloaded with its browser on first start.
    by_libs() {
      echo "[goat] Adding the libraries Byparr's browser needs (first start only)..."
      if apt-get update -qq && apt-get install -y -qq --no-install-recommends libgtk-3-0t64 libdbus-glib-1-2 libx11-xcb1 libxt6t64 libasound2t64 libxcomposite1 libxdamage1 \
           libxrandr2 libxfixes3 libxi6 libxext6 libxrender1 libpango-1.0-0 libcairo2 libnss3 libgbm1 fontconfig fonts-liberation xvfb xauth >/dev/null; then
        mkdir -p /var/lib/goat && touch /var/lib/goat/byparr-libs; rm -rf /var/lib/apt/lists/*
      else echo "[goat] Could not add them (no internet?). Trying again in a minute."; sleep 60; exit 1; fi
    }
    [[ -f /var/lib/goat/byparr-libs ]] || by_libs
    mkdir -p /config/byparr && chown "$PUID:$PGID" /config/byparr
    if ! s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" env HOME=/config/byparr /opt/goat/bin/byparr-install.sh; then sleep 300; exit 1; fi
    cd /config/byparr/app || exit 1
    export HOST=127.0.0.1 PORT="${GOAT_PORT_BYPARR:-8192}" TZ="${TZ:-UTC}" UV_PYTHON_INSTALL_DIR=/config/byparr/python
    cmd=(xvfb-run -a /config/byparr/app/.venv/bin/python main.py) ;;
  tunarr)
    # Tunarr: its database, search index and channels in /config/tunarr. Plex and Jellyfin reach it as a TV tuner at
    # this server's address, port 8000. It finds ffmpeg at /usr/bin/ffmpeg (Jellyfin's).
    mkdir -p /config/tunarr && chown -R "$PUID:$PGID" /config/tunarr
    export TUNARR_DATABASE_PATH=/config/tunarr TUNARR_SERVER_PORT="${GOAT_PORT_TUNARR:-8000}" TUNARR_BIND_ADDR=0.0.0.0 HOME=/config/tunarr \
      TUNARR_MEILISEARCH_PATH=/opt/tunarr/meilisearch TUNARR_ERSATZTV_NEXT_PATH=/opt/tunarr/ersatztv-channel TUNARR_SEARCH_PORT="${GOAT_TUNARR_SEARCH_PORT:-7705}"
    cd /opt/tunarr || exit 1
    cmd=(/opt/tunarr/tunarr server) ;;
  lingarr)
    # Lingarr: database and keys in /config/lingarr; Radarr and Sonarr here, with their keys, so it sees their subtitles.
    # It uses Jellyfin's ffmpeg to take subtitles out of videos.
    mkdir -p /config/lingarr && chown -R "$PUID:$PGID" /config/lingarr
    key() { sed -n 's:.*<ApiKey>\([^<]*\)</ApiKey>.*:\1:p' "/config/$1/config.xml" 2>/dev/null | head -n1; }
    for a in radarr sonarr; do
      in_list "$a" "${GOAT_ENGINES,,}" || continue
      k=$(key "$a"); [[ -z "$k" ]] && continue
      port=$(node -e "process.stdout.write(String(require('/opt/goat/bin/engines.js').ENGINES['$a'].port))")
      export "${a^^}_URL=http://127.0.0.1:${port}/engines/${a}" "${a^^}_API_KEY=${k}"
    done
    export ASPNETCORE_URLS="http://0.0.0.0:${GOAT_PORT_LINGARR:-9876}" DB_CONNECTION=sqlite SQLITE_DB_PATH=/config/lingarr/local.db \
      DB_HANGFIRE_SQLITE_PATH=/config/lingarr/Hangfire.db ENCRYPTION_KEYS=/config/lingarr/keys FFMPEG_PATH=/usr/lib/jellyfin-ffmpeg \
      TELEMETRY_ENABLED=false HOME=/config/lingarr DOTNET_CLI_TELEMETRY_OPTOUT=1
    cd /opt/lingarr || exit 1
    cmd=(/opt/lingarr/Lingarr.Server) ;;
  suggestarr)
    # SuggestArr: its settings (config.yaml; GoatMediaStackarr fills in Seerr and your media server the first time) and
    # its list of what it asked for, in /config/suggestarr. You finish its set-up on its own page.
    mkdir -p /config/suggestarr && chown -R "$PUID:$PGID" /config/suggestarr
    cd /opt/suggestarr || exit 1
    export LOG_LEVEL=info HOME=/config/suggestarr SUGGESTARR_PORT="${GOAT_PORT_SUGGESTARR:-5010}"
    cmd=(/opt/suggestarr/venv/bin/uvicorn api_service.app:asgi_app --host 0.0.0.0 --port "${GOAT_PORT_SUGGESTARR:-5010}" --log-level info) ;;
  posterr)
    # Posterr: settings (GoatMediaStackarr fills in Plex, Sonarr and Radarr the first time, and its own password) and
    # pictures in /config/posterr.
    mkdir -p /config/posterr/saved/imagecache /config/posterr/custom/pictures/default
    chown -R "$PUID:$PGID" /config/posterr
    cd /opt/posterr || exit 1
    export PORT="${GOAT_PORT_POSTERR:-3000}" NODE_ENV=production HOME=/config/posterr
    cmd=(/usr/local/bin/node index.js) ;;
  wizarr)
    # Wizarr: invite links for Plex, Jellyfin and Emby, on its own port (5690) so invited people can open them.
    # Its database is kept in /config/wizarr; the first visit asks you to make its admin account.
    mkdir -p /config/wizarr/cache && chown -R "$PUID:$PGID" /config/wizarr
    cd /opt/wizarr || exit 1
    export FLASK_APP=run.py LOG_LEVEL=INFO DISABLE_BUILTIN_AUTH=false HOME=/config/wizarr
    s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" /opt/wizarr/.venv/bin/flask db upgrade || { echo "[goat] Wizarr could not prepare its database."; sleep 60; exit 1; }
    cmd=(/opt/wizarr/.venv/bin/gunicorn --config gunicorn.conf.py --preload --workers 2 --bind "0.0.0.0:${GOAT_PORT_WIZARR:-5690}" --umask 007 run:app) ;;
  sitefetch)
    export HOME=/config/goat SITEFETCH_PORT=8899
    cmd=(/usr/local/bin/node /opt/goat/bin/sitefetch.js) ;;
  wire)
    export HOME=/config/goat
    # Connects the engines, then stays idle so s6 does not run it again until the next start.
    s6-applyuidgid -u "$PUID" -g "$PGID" -G "$PGID" /usr/local/bin/node /opt/goat/bin/wire.js
    exec sleep infinity ;;
  *) echo "[goat] unknown engine $name"; exec sleep infinity ;;
esac

# PHP's built-in server writes a line for every request, and with several workers "Failed to poll event" whenever a
# worker's wait is interrupted (harmless: it just waits again). Keep those out of the log; real errors still show.
if [[ "$name" == rutorrent-web ]]; then
  exec > >(grep --line-buffered -Ev 'Failed to poll event|:[0-9]+ (Accepted|Closing)$|\]: (GET|POST|HEAD|OPTIONS) ') 2>&1
fi
exec s6-applyuidgid -u "$PUID" -g "$PGID" -G "$groups" "${cmd[@]}"
