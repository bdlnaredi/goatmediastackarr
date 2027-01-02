# GoatMediaStackarr: one container that runs a whole media stack.
# Engines are the official open-source releases, fetched at build time and run side by side under s6-overlay.
#
# Small updates: each app is built in its own stage and copied in as its own layer, and the version numbers of the
# apps (looked up by the publishing workflow, scripts/app-versions.sh) are what decide whether a layer is made again.
# So an update downloads only the apps that changed and GoatMediaStackarr itself (a few MB), not the whole image.
# REFRESH (the month) brings Ubuntu's and the Python and Node packages' security fixes once a month.

ARG NODE_VERSION=22
# full: every app is inside the image (what CI tests, and a build anyone can make). lean: the image the publishing
# workflow puts out, where the optional apps are "app packs" (see below and goat/packs.js), downloaded by a container
# only for the apps switched on, and again only when that app has a new version.
ARG FLAVOR=full

# ---------- Seerr is built from source on glibc so it runs on the Ubuntu base below ----------
FROM node:${NODE_VERSION}-bookworm AS seerr
# "latest" takes the newest Seerr release each time the image is built (the weekly rebuild too); a tag pins one.
ARG SEERR_VERSION=latest
# The publishing workflow passes the newest tag, so this stage is built again only when Seerr has a new release (or
# once a month for the security fixes below).
ARG REFRESH=
ENV CYPRESS_INSTALL_BINARY=0 CI=true
WORKDIR /app
# COMMIT_TAG has to be set while building: Seerr bakes it into its page and compares it with committag.json (the
# server's copy). If they differ, the page shows "Seerr Updated, please reload" on every visit.
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    tag="${SEERR_VERSION}"; \
    if [ "$tag" = latest ]; then tag=$(curl -fsSL --retry 4 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/seerr-team/seerr/releases/latest | node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).tag_name'); fi; \
    echo "Seerr $tag" && \
    corepack enable && \
    git clone --depth 1 --branch "$tag" https://github.com/seerr-team/seerr /app && \
    export COMMIT_TAG="$tag" && \
    # Security fixes its release does not have yet: newer patch versions of these (tar is only used while building).
    node -e 'const fs=require("fs"),p=JSON.parse(fs.readFileSync("package.json"));p.pnpm=p.pnpm||{};p.pnpm.overrides=Object.assign(p.pnpm.overrides||{},{"tar@<8.0.2":"^8.0.2","nodemailer@<10":"10.2.1","next@<16.4.6":"16.4.6"});fs.writeFileSync("package.json",JSON.stringify(p,null,2))' && \
    pnpm install --no-frozen-lockfile && \
    pnpm build && \
    rm -rf .next/cache && \
    pnpm prune --prod && \
    # Source maps, tests and docs are not needed to run it.
    find . -name '*.map' -not -path './.git/*' -delete && rm -rf .git cypress docs && \
    echo "{\"commitTag\": \"$tag\"}" > committag.json && \
    # Stop the build if the page and the server would disagree about the version.
    grep -rqsF "$tag" .next/static .next/required-server-files.json || { echo "Seerr version tag missing from its page build"; exit 1; }

# ---------- Python apps (Bazarr, SABnzbd, Deluge, Kometa), each in its own stage, built with compilers the final image never carries ----------
FROM ubuntu:24.04 AS pybase
ARG TARGETARCH
ENV DEBIAN_FRONTEND=noninteractive
COPY goat/fetch-release.sh /usr/local/bin/fetch-release
COPY goat/py-fixes.sh /usr/local/bin/py-fixes
# Ubuntu's and Debian's download servers are sometimes slow or briefly out of step: apt tries again instead of failing the build.
RUN printf 'Acquire::Retries "10";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
ARG REFRESH=
RUN chmod +x /usr/local/bin/fetch-release /usr/local/bin/py-fixes && (for i in 1 2 3 4 5; do apt-get update && exit 0; echo "apt-get update failed (mirror busy?), trying again"; sleep 20; done; exit 1) && \
    apt-get install -y --no-install-recommends ca-certificates curl jq unzip git python3 python3-venv python3-dev build-essential libxml2-dev libxslt1-dev
# Security fixes for the Python packages the apps bring along (goat/py-fixes.sh). Each app's stage below names REFRESH
# too, so these are brought up to date once a month even when the app itself has no new release.
ENV PY_FIXES="certifi pyjwt urllib3 pyasn1 soupsieve dnspython msgpack semver oauthlib setuptools pip"

FROM pybase AS bazarr
ARG BAZARR_VERSION=latest
ARG REFRESH=
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    fetch-release morpheus65535/bazarr "${BAZARR_VERSION}" '^bazarr\.zip$' /tmp/bazarr.zip /tmp/v-bazarr && \
    mkdir -p /opt/bazarr && unzip -q /tmp/bazarr.zip -d /opt/bazarr && rm /tmp/bazarr.zip && mv /tmp/v-bazarr /opt/bazarr/.goat-version && \
    python3 -m venv /opt/bazarr/venv && \
    /opt/bazarr/venv/bin/pip install --no-cache-dir -r /opt/bazarr/requirements.txt && \
    py-fixes /opt/bazarr/venv/bin/python "" /opt/bazarr/libs && \
    find /opt/bazarr -name __pycache__ -prune -exec rm -rf {} +

FROM pybase AS sabnzbd
ARG SABNZBD_VERSION=latest
ARG REFRESH=
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    fetch-release sabnzbd/sabnzbd "${SABNZBD_VERSION}" '^SABnzbd-.*-(src|source)\.tar\.gz$' /tmp/sab.tar.gz /tmp/v-sab && \
    mkdir -p /opt/sabnzbd && tar -xzf /tmp/sab.tar.gz -C /opt/sabnzbd --strip-components=1 && rm /tmp/sab.tar.gz && mv /tmp/v-sab /opt/sabnzbd/.goat-version && \
    python3 -m venv /opt/sabnzbd/venv && \
    /opt/sabnzbd/venv/bin/pip install --no-cache-dir -r /opt/sabnzbd/requirements.txt && \
    (cd /opt/sabnzbd && /opt/sabnzbd/venv/bin/python tools/make_mo.py >/dev/null 2>&1 || true) && \
    py-fixes /opt/sabnzbd/venv/bin/python && \
    find /opt/sabnzbd -name __pycache__ -prune -exec rm -rf {} +

# Deluge, the official release from PyPI (published by the Deluge team). It uses Ubuntu's libtorrent bindings
# (python3-libtorrent, installed in the final image), so its environment can see the system's Python packages.
FROM pybase AS deluge
ARG DELUGE_VERSION=latest
ARG REFRESH=
RUN python3 -m venv --system-site-packages /opt/deluge && \
    # Deluge still imports pkg_resources, which Python 3.12 environments no longer include; setuptools 81 drops it.
    # pyOpenSSL 24.3 removed X509Req, which Deluge 2.2 uses to make its certificate ("Unable to start deluged").
    /opt/deluge/bin/pip install --no-cache-dir "setuptools<81" "pyopenssl<24.3" "deluge$([ "$DELUGE_VERSION" = latest ] || echo "==${DELUGE_VERSION#deluge-}")" && \
    printf 'setuptools<81\npyopenssl<24.3\n' > /tmp/deluge-keep.txt && py-fixes /opt/deluge/bin/python /tmp/deluge-keep.txt && \
    /opt/deluge/bin/python -W ignore -c 'import pkg_resources, deluge.pluginmanagerbase; from OpenSSL.crypto import X509Req' && \
    /opt/deluge/bin/pip show deluge | sed -n 's/^Version: //p' > /opt/deluge/.goat-version && cat /opt/deluge/.goat-version && \
    find /opt/deluge -name __pycache__ -prune -exec rm -rf {} +

# Kometa (Plex collections and overlays), from its own release, with its packages in its own environment.
FROM pybase AS kometa
ARG KOMETA_VERSION=latest
ARG REFRESH=
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    set -e; tag="${KOMETA_VERSION}"; \
    [ "$tag" = latest ] && tag=$(curl -fsSL --retry 4 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/Kometa-Team/Kometa/releases/latest | jq -r .tag_name); \
    echo "Kometa $tag"; mkdir -p /opt/kometa; \
    curl -fsSL --retry 4 "https://github.com/Kometa-Team/Kometa/archive/refs/tags/${tag}.tar.gz" | tar -xz -C /opt/kometa --strip-components=1; \
    rm -rf /opt/kometa/.github /opt/kometa/docs /opt/kometa/tests; \
    python3 -m venv /opt/kometa/venv && /opt/kometa/venv/bin/pip install --no-cache-dir -r /opt/kometa/requirements.txt; \
    py-fixes /opt/kometa/venv/bin/python; \
    find /opt/kometa -name __pycache__ -prune -exec rm -rf {} +; \
    echo "${tag#v}" > /opt/kometa/.goat-version

# Membarr (a Discord bot: whoever gets a chosen role in your Discord server is asked for their email and invited to
# Plex), from the maintained fork's newest release tag, with its packages in its own environment. Its settings and
# its list of members live in /config/membarr. It asked Discord for every privileged intent, Presence included, which it
# never uses: with Presence off Discord refused it, it crashed and logged in again and again until Discord reset the bot's
# token. Now it asks only for the two it uses (Server Members, Message Content).
FROM pybase AS membarr
ARG MEMBARR_VERSION=latest
ARG REFRESH=
RUN set -e; tag="${MEMBARR_VERSION}"; \
    [ "$tag" = latest ] && tag=$(git ls-remote --tags --refs https://github.com/YouKyi/Membarr | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1); \
    echo "Membarr $tag"; git clone -q --depth 1 --branch "$tag" https://github.com/YouKyi/Membarr /opt/membarr; cd /opt/membarr; \
    rm -rf .git .github; \
    sed -i 's/intents = discord.Intents.all()/intents = discord.Intents.default()/' run.py; grep -q 'intents = discord.Intents.default()' run.py; \
    python3 -m venv /opt/membarr/venv && /opt/membarr/venv/bin/pip install --no-cache-dir -r requirements.txt; \
    py-fixes /opt/membarr/venv/bin/python; \
    rm -rf app/config && ln -s /config/membarr app/config && rm -f bot.env; \
    find /opt/membarr -name __pycache__ -prune -exec rm -rf {} +; \
    echo "${tag#v}" > /opt/membarr/.goat-version

# ---------- rTorrent (the downloader behind ruTorrent), built from its own source: github.com/rakshasa ----------
FROM ubuntu:24.04 AS rtorrent
ARG RTORRENT_VERSION=latest
ENV DEBIAN_FRONTEND=noninteractive
# Ubuntu's and Debian's download servers are sometimes slow or briefly out of step: apt tries again instead of failing the build.
RUN printf 'Acquire::Retries "10";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
RUN (for i in 1 2 3 4 5; do apt-get update && exit 0; echo "apt-get update failed (mirror busy?), trying again"; sleep 20; done; exit 1) && apt-get install -y --no-install-recommends ca-certificates curl jq git build-essential autoconf autoconf-archive automake libtool pkg-config \
      libcurl4-openssl-dev libssl-dev zlib1g-dev libncurses-dev
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    set -e; tag="${RTORRENT_VERSION}"; \
    [ "$tag" = latest ] && tag=$(curl -fsSL --retry 4 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/rakshasa/rtorrent/releases/latest | jq -r .tag_name); \
    echo "rTorrent $tag"; \
    git clone -q --depth 1 --branch "$tag" https://github.com/rakshasa/libtorrent /src/libtorrent; \
    git clone -q --depth 1 --branch "$tag" https://github.com/rakshasa/rtorrent /src/rtorrent; \
    cd /src/libtorrent && autoreconf -fi && ./configure --prefix=/opt/rtorrent --disable-debug && make -j"$(nproc)" && make install; \
    cd /src/rtorrent && autoreconf -fi && \
      PKG_CONFIG_PATH=/opt/rtorrent/lib/pkgconfig LDFLAGS="-Wl,-rpath,/opt/rtorrent/lib" ./configure --prefix=/opt/rtorrent --with-xmlrpc-tinyxml2 --disable-debug && \
      make -j"$(nproc)" && make install; \
    rm -rf /opt/rtorrent/include /opt/rtorrent/lib/pkgconfig /opt/rtorrent/lib/*.la /opt/rtorrent/lib/*.a /opt/rtorrent/share; \
    strip /opt/rtorrent/bin/rtorrent /opt/rtorrent/lib/libtorrent.so.*; \
    /opt/rtorrent/bin/rtorrent -h >/dev/null 2>&1 || true; \
    echo "${tag#v}" > /opt/rtorrent/.goat-version

# ---------- Node runtime for the GoatMediaStackarr UI, the wiring script and Seerr ----------
FROM node:${NODE_VERSION}-bookworm-slim AS node

# ---------- cross-seed (a Node program) with its own packages ----------
FROM node:${NODE_VERSION}-bookworm-slim AS crossseed
ARG CROSSSEED_VERSION=6
ARG REFRESH=
# Ubuntu's and Debian's download servers are sometimes slow or briefly out of step: apt tries again instead of failing the build.
RUN printf 'Acquire::Retries "10";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
RUN (for i in 1 2 3 4 5; do apt-get update && exit 0; echo "apt-get update failed (mirror busy?), trying again"; sleep 20; done; exit 1) && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && \
    mkdir -p /opt/cross-seed && cd /opt/cross-seed && npm init -y >/dev/null && \
    npm install --omit=dev --no-audit --no-fund "cross-seed@${CROSSSEED_VERSION}" && \
    node -e "console.log('cross-seed', require('/opt/cross-seed/node_modules/cross-seed/package.json').version)" && \
    node -p "require('/opt/cross-seed/node_modules/cross-seed/package.json').version" > /opt/cross-seed/.goat-version

# ---------- Wizarr (invite links for Plex, Jellyfin and Emby), with its own Python (uv) and its page's styles and scripts ----------
FROM node:${NODE_VERSION}-bookworm AS wizarr
ARG WIZARR_VERSION=latest
ARG REFRESH=
ENV UV_PYTHON_INSTALL_DIR=/opt/wizarr/.python UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    set -e; tag="${WIZARR_VERSION}"; \
    [ "$tag" = latest ] && tag=$(curl -fsSL --retry 4 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/wizarrrr/wizarr/releases/latest | node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).tag_name'); \
    echo "Wizarr $tag"; a=$(uname -m); \
    mkdir -p /usr/local/uv && curl -fsSL --retry 4 "https://github.com/astral-sh/uv/releases/latest/download/uv-${a}-unknown-linux-gnu.tar.gz" | tar -xz -C /usr/local/uv --strip-components=1; \
    git clone -q --depth 1 --branch "$tag" https://github.com/wizarrrr/wizarr /opt/wizarr; cd /opt/wizarr; \
    /usr/local/uv/uv sync --frozen --no-dev --python-preference only-managed; \
    /usr/local/uv/uv run --frozen --no-dev --no-sync pybabel compile --use-fuzzy -d app/translations || true; \
    /usr/local/uv/uv pip install --no-config --python .venv/bin/python --upgrade "certifi>=2026.10.18"; \
    have=$(.venv/bin/python -c 'import sys,importlib.metadata as m; n={(d.metadata["Name"] or "").lower().replace("_","-") for d in m.distributions()}; print(*[p for p in sys.argv[1:] if p in n])' urllib3 pyasn1 soupsieve dnspython msgpack semver oauthlib pyjwt cryptography pyopenssl setuptools); \
    echo "Wizarr fixes: $have"; [ -z "$have" ] || /usr/local/uv/uv pip install --no-config --python .venv/bin/python --upgrade $have; \
    .venv/bin/python -c "import certifi; print(\"certifi\", certifi.__version__)"; \
    # The whole build, as Wizarr's own image does it: its styles, and its scripts (htmx, Alpine) and fonts copied
    # out of node_modules. Without the scripts its pages show, but no button or form does anything.
    mkdir -p app/static/js app/static/css; \
    npm --prefix app/static ci --no-audit --no-fund && DOCKER_BUILD=true npm --prefix app/static run build; \
    for f in js/vendor/htmx.min.js js/vendor/alpine.min.js css/main.css; do [ -s "app/static/$f" ] || { echo "Wizarr is missing app/static/$f"; exit 1; }; done; \
    rm -rf app/static/node_modules app/static/package.json app/static/package-lock.json app/static/copy-assets.js app/static/watch-tailwind.sh app/static/src; \
    rm -rf database .cache .git && ln -s /config/wizarr database && ln -s /config/wizarr/cache .cache; \
    echo "${tag#v}" > /opt/wizarr/.goat-version

# ---------- Lingarr (optional, port 9876): translates subtitles (into Hindi, say) when only another language has them.
# Its page is built with Node, the server with .NET on the build machine for the target processor (self-contained, so
# the image needs no .NET runtime). Its database and keys live in /config/lingarr.
FROM --platform=$BUILDPLATFORM node:24-bookworm AS lingarr-client
ARG LINGARR_VERSION=latest
ARG REFRESH=
RUN set -e; tag="${LINGARR_VERSION}"; [ "$tag" = latest ] && tag=$(git ls-remote --tags --refs https://github.com/lingarr-translate/lingarr | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1); \
    echo "Lingarr $tag"; git clone -q --depth 1 --branch "$tag" https://github.com/lingarr-translate/lingarr /src; \
    cd /src/Lingarr.Client && npm ci --no-audit --no-fund && npm run build; \
    mkdir -p /src/Lingarr.Server/wwwroot && cp -r /src/Lingarr.Client/dist/. /src/Lingarr.Server/wwwroot/; \
    rm -rf /src/Lingarr.Client/node_modules /src/.git; echo "${tag#v}" > /src/.goat-version
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS lingarr
ARG TARGETARCH
COPY --from=lingarr-client /src /src
RUN set -e; a=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x64); v=$(cat /src/.goat-version); cd /src; \
    dotnet publish Lingarr.Server/Lingarr.Server.csproj -c Release -r "linux-$a" --self-contained true -o /opt/lingarr /p:Version="$v" /p:UseAppHost=true; \
    test -x /opt/lingarr/Lingarr.Server && test -s /opt/lingarr/wwwroot/index.html; \
    rm -rf /opt/lingarr/config && ln -s /config/lingarr /opt/lingarr/config; echo "$v" > /opt/lingarr/.goat-version

# ---------- SuggestArr (optional, port 5000): asks Seerr for films and shows like the ones your people finish ----------
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm AS suggestarr-client
ARG SUGGESTARR_VERSION=latest
ARG REFRESH=
RUN set -e; tag="${SUGGESTARR_VERSION}"; [ "$tag" = latest ] && tag=$(git ls-remote --tags --refs https://github.com/giuseppe99barchetta/SuggestArr | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1); \
    echo "SuggestArr $tag"; git clone -q --depth 1 --branch "$tag" https://github.com/giuseppe99barchetta/SuggestArr /opt/suggestarr; \
    cd /opt/suggestarr/client && npm ci --no-audit --no-fund && npm run build; \
    mkdir -p ../static/img && cp -r dist/. ../static/ && cp src/assets/logo.png ../static/img/logo.png && cp -r node_modules/swagger-ui-dist ../static/swagger-ui; \
    cd /opt/suggestarr && find client -mindepth 1 -maxdepth 1 ! -name package.json -exec rm -rf {} +; rm -rf .git docs tools unraid; \
    echo "${tag#v}" > /opt/suggestarr/.goat-version
FROM pybase AS suggestarr
COPY --from=suggestarr-client /opt/suggestarr /opt/suggestarr
RUN set -e; cd /opt/suggestarr; python3 -m venv venv && venv/bin/pip install --no-cache-dir -r api_service/requirements.txt; \
    py-fixes /opt/suggestarr/venv/bin/python; \
    mkdir -p config && rm -rf config/config_files && ln -s /config/suggestarr config/config_files; \
    find /opt/suggestarr -name __pycache__ -prune -exec rm -rf {} +

# ---------- Posterr (optional, port 3000): a "now showing" poster screen for a spare TV or tablet ----------
FROM node:${NODE_VERSION}-bookworm AS posterr
ARG POSTERR_VERSION=latest
ARG REFRESH=
RUN set -e; tag="${POSTERR_VERSION}"; [ "$tag" = latest ] && tag=$(git ls-remote --tags --refs https://github.com/petersem/posterr | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1); \
    echo "Posterr $tag"; git clone -q --depth 1 --branch "$tag" https://github.com/petersem/posterr /opt/posterr; cd /opt/posterr; \
    # Its parts with known holes that have fixed versions: request's (plex-api's) old form-data (the 2.5 line works the
    # same), handlebars, and whatever npm can fix without a change that breaks something.
    node -e "const p=require('./package.json');p.overrides={...(p.overrides||{}),request:{'form-data':'^2.5.4'},handlebars:'^4.7.10'};require('fs').writeFileSync('package.json',JSON.stringify(p,null,2))"; \
    npm install --omit=dev --no-audit --no-fund; npm audit fix --omit=dev --no-fund >/dev/null 2>&1 || true; node -e "require('request'); require('handlebars')"; rm -rf .git doco; \
    rm -rf config saved public/custom && ln -s /config/posterr config && ln -s /config/posterr/saved saved && ln -s /config/posterr/custom public/custom; \
    echo "${tag#v}" > /opt/posterr/.goat-version

# ---------- Downloaded programs, each in its own stage (copied into the final image as one layer each) ----------
FROM ubuntu:24.04 AS fetch
ARG TARGETARCH
ENV DEBIAN_FRONTEND=noninteractive
COPY goat/fetch-release.sh /usr/local/bin/fetch-release
COPY goat/dedupe.py /usr/local/bin/dedupe
RUN printf 'Acquire::Retries "10";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries && \
    chmod +x /usr/local/bin/fetch-release && (for i in 1 2 3 4 5; do apt-get update && exit 0; echo "apt-get update failed (mirror busy?), trying again"; sleep 20; done; exit 1) && \
    apt-get install -y --no-install-recommends ca-certificates curl jq xz-utils unzip python3 && mkdir -p /out/opt/goat/versions

# s6-overlay (process supervisor that keeps every engine running and restarts the one that stops).
FROM fetch AS s6
ARG S6_OVERLAY_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    fetch-release just-containers/s6-overlay "${S6_OVERLAY_VERSION}" '^s6-overlay-noarch\.tar\.xz$' /tmp/s6-noarch.tar.xz && \
    a=$([ "$TARGETARCH" = arm64 ] && echo aarch64 || echo x86_64) && \
    fetch-release just-containers/s6-overlay "${S6_OVERLAY_VERSION}" "^s6-overlay-${a}\.tar\.xz$" /tmp/s6-arch.tar.xz && \
    tar -C /out -Jxpf /tmp/s6-noarch.tar.xz && tar -C /out -Jxpf /tmp/s6-arch.tar.xz && rm /tmp/s6-*.tar.xz

# Sonarr, Radarr, Lidarr, Prowlarr: official self-contained .NET builds for glibc. Each carries its own copy of
# the .NET runtime; identical files are hardlinked in the same step, so the image stores them only once.
FROM fetch AS arrs
ARG SONARR_VERSION=latest
ARG RADARR_VERSION=latest
ARG LIDARR_VERSION=latest
ARG PROWLARR_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    set -e; a=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x64); \
    for app in "Sonarr ${SONARR_VERSION}" "Radarr ${RADARR_VERSION}" "Lidarr ${LIDARR_VERSION}" "Prowlarr ${PROWLARR_VERSION}"; do \
      set -- $app; name=$1; tag=$2; low=$(echo "$name" | tr 'A-Z' 'a-z'); \
      fetch-release "$name/$name" "$tag" "^${name}\..*linux(-core)?-${a}\.tar\.gz$" "/tmp/$low.tar.gz" "/out/opt/goat/versions/$low"; \
      mkdir -p "/out/opt/$low" && tar -xzf "/tmp/$low.tar.gz" -C "/out/opt/$low" --strip-components=1 && rm "/tmp/$low.tar.gz"; \
      rm -rf "/out/opt/$low/${name}.Update"; \
      test -x "/out/opt/$low/$name"; \
    done; \
    python3 /usr/local/bin/dedupe /out/opt/sonarr /out/opt/radarr /out/opt/lidarr /out/opt/prowlarr

# Tunarr (optional, port 8000): your own TV channels from your library (a 24-hour cartoon channel, say), for Plex's and
# Jellyfin's Live TV. One program with its search (Meilisearch) and stream helper next to it.
FROM fetch AS tunarr
ARG TUNARR_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    set -e; a=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x64); \
    fetch-release chrisbenincasa/tunarr "$TUNARR_VERSION" "^tunarr-.*linux-${a}\.tar\.gz$" /tmp/tunarr.tar.gz /out/opt/goat/versions/tunarr; \
    mkdir -p /out/opt/tunarr && tar -xzf /tmp/tunarr.tar.gz -C /out/opt/tunarr --strip-components=1 && rm /tmp/tunarr.tar.gz; \
    test -x /out/opt/tunarr/tunarr && test -x /out/opt/tunarr/meilisearch; \
    sed 's/^v//' /out/opt/goat/versions/tunarr > /out/opt/tunarr/.goat-version

# qBittorrent (static qbittorrent-nox build, no GUI).
FROM fetch AS qbittorrent
ARG QBITTORRENT_TAG=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    a=$([ "$TARGETARCH" = arm64 ] && echo aarch64 || echo x86_64) && mkdir -p /out/usr/local/bin && \
    fetch-release userdocs/qbittorrent-nox-static "${QBITTORRENT_TAG}" "^${a}-qbittorrent-nox$" /out/usr/local/bin/qbittorrent-nox /out/opt/goat/versions/qbittorrent && \
    chmod +x /out/usr/local/bin/qbittorrent-nox

# File Browser: the media and downloads folders in the browser (one small program).
FROM fetch AS filebrowser
ARG FILEBROWSER_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    a=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo amd64) && \
    fetch-release filebrowser/filebrowser "${FILEBROWSER_VERSION}" "^linux-${a}-filebrowser\.tar\.gz$" /tmp/fb.tar.gz /out/opt/goat/versions/filebrowser && \
    mkdir -p /out/opt/filebrowser && tar -xzf /tmp/fb.tar.gz -C /out/opt/filebrowser filebrowser && rm /tmp/fb.tar.gz && chmod +x /out/opt/filebrowser/filebrowser

# rclone: copies backups to Google Drive, OneDrive or iCloud Drive (Settings → Backup; one program).
FROM fetch AS rclone
ARG RCLONE_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    a=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo amd64) && mkdir -p /out/usr/local/bin && \
    fetch-release rclone/rclone "${RCLONE_VERSION}" "^rclone-v[0-9.]+-linux-${a}\.zip$" /tmp/rclone.zip /out/opt/goat/versions/rclone && \
    unzip -q -j /tmp/rclone.zip '*/rclone' -d /out/usr/local/bin && rm /tmp/rclone.zip && chmod +x /out/usr/local/bin/rclone && /out/usr/local/bin/rclone version | head -1

# Unpackerr: unpacks .rar/.zip/.7z downloads for Sonarr, Radarr and Lidarr (one small program; runs when in GOAT_ENGINES).
FROM fetch AS unpackerr
ARG UNPACKERR_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    a=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo amd64) && mkdir -p /out/usr/local/bin && \
    fetch-release Unpackerr/unpackerr "${UNPACKERR_VERSION}" "^unpackerr[._-]([^/]*[._-])?(${a}[._-]linux|linux[._-]${a})(\.tar)?\.gz$" /tmp/unpackerr.gz /out/opt/goat/versions/unpackerr && \
    mkdir -p /tmp/up && if tar -tzf /tmp/unpackerr.gz >/dev/null 2>&1; then tar -xzf /tmp/unpackerr.gz -C /tmp/up && f=$(find /tmp/up -type f -name 'unpackerr*' ! -name '*.*' | head -n1) && mv "$f" /out/usr/local/bin/unpackerr; \
    else gunzip -c /tmp/unpackerr.gz > /out/usr/local/bin/unpackerr; fi && rm -rf /tmp/up /tmp/unpackerr.gz && chmod +x /out/usr/local/bin/unpackerr && /out/usr/local/bin/unpackerr --version

# autobrr: grabs releases from tracker IRC announce channels (one small program; runs when in GOAT_ENGINES).
FROM fetch AS autobrr
ARG AUTOBRR_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    a=$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x86_64) && mkdir -p /out/usr/local/bin && \
    fetch-release autobrr/autobrr "${AUTOBRR_VERSION}" "^autobrr_[^/]*_linux_${a}\.tar\.gz$" /tmp/autobrr.tgz /out/opt/goat/versions/autobrr && \
    mkdir -p /tmp/ab && tar -xzf /tmp/autobrr.tgz -C /tmp/ab && mv /tmp/ab/autobrr /out/usr/local/bin/autobrr && ([ -f /tmp/ab/autobrrctl ] && mv /tmp/ab/autobrrctl /out/usr/local/bin/ || true) && \
    rm -rf /tmp/ab /tmp/autobrr.tgz && chmod +x /out/usr/local/bin/autobrr && /out/usr/local/bin/autobrr version

# NZBGet (optional usenet app): its official Linux installer, which carries its own unrar and 7-Zip.
FROM fetch AS nzbget
ARG NZBGET_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    fetch-release nzbgetcom/nzbget "${NZBGET_VERSION}" '^nzbget-[0-9.]+-bin-linux\.run$' /tmp/nzbget.run /out/opt/goat/versions/nzbget && \
    a=$([ "$TARGETARCH" = arm64 ] && echo aarch64 || echo x86_64) && \
    sh /tmp/nzbget.run --destdir /out/opt/nzbget --arch "$a" && rm /tmp/nzbget.run && test -x /out/opt/nzbget/nzbget && test -f /out/opt/nzbget/nzbget.conf && /out/opt/nzbget/nzbget -v | head -n1

# Tautulli (Plex statistics) ships its own libraries.
FROM fetch AS tautulli
ARG TAUTULLI_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    mkdir -p /out/opt/tautulli && \
    tag="${TAUTULLI_VERSION}"; [ "$tag" = latest ] && tag=$(curl -fsSL ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/Tautulli/Tautulli/releases/latest | jq -r .tag_name); \
    echo "Tautulli $tag" && echo "$tag" > /out/opt/goat/versions/tautulli && \
    curl -fsSL "https://github.com/Tautulli/Tautulli/archive/refs/tags/${tag}.tar.gz" | tar -xz -C /out/opt/tautulli --strip-components=1

# ruTorrent (optional, port 8090): its own release from github.com/Novik/ruTorrent, served by PHP's web server.
FROM fetch AS rutorrent
ARG RUTORRENT_VERSION=latest
RUN --mount=type=secret,id=GITHUB_TOKEN,env=GITHUB_TOKEN \
    set -e; tag="${RUTORRENT_VERSION}"; \
    [ "$tag" = latest ] && tag=$(curl -fsSL --retry 4 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/Novik/ruTorrent/releases/latest | jq -r .tag_name); \
    echo "ruTorrent $tag"; mkdir -p /out/opt/rutorrent; \
    curl -fsSL --retry 4 "https://github.com/Novik/ruTorrent/archive/refs/tags/${tag}.tar.gz" | tar -xz -C /out/opt/rutorrent --strip-components=1; \
    rm -rf /out/opt/rutorrent/tests /out/opt/rutorrent/.github; test -f /out/opt/rutorrent/plugins/httprpc/action.php; \
    # Plugins that need programs this image does not carry (Cloudflare bypass in Python, dumptorrent, sox) are
    # turned off, so ruTorrent does not warn about them at every start.
    printf '\n[_cloudflare]\nenabled = no\n\n[dump]\nenabled = no\n\n[spectrogram]\nenabled = no\n' >> /out/opt/rutorrent/conf/plugins.ini; \
    # Wait up to 30 seconds (not 10) for rTorrent before saying it timed out: it is slow right after a start.
    sed -i -E 's/("webui\.reqtimeout":[[:space:]]*)10000/\130000/' /out/opt/rutorrent/js/webui.js; grep -q '"webui.reqtimeout":[[:space:]]*30000' /out/opt/rutorrent/js/webui.js; \
    echo "${tag#v}" > /out/opt/goat/versions/rutorrent

# ---------- Final image ----------
# ---------- App packs: each optional app on its own, for the lean image (scripts/packs.sh publishes them) ----------
# The top folders of a pack become /opt/<folder> (goat/packs.js links them from /config/.packs).
FROM scratch AS pack-tautulli
COPY --from=tautulli /out/opt/tautulli /tautulli
FROM scratch AS pack-nzbget
COPY --from=nzbget /out/opt/nzbget /nzbget
FROM scratch AS pack-rutorrent
COPY --from=rutorrent /out/opt/rutorrent /rutorrent
COPY --from=rtorrent /opt/rtorrent /rtorrent
FROM scratch AS pack-deluge
COPY --from=deluge /opt/deluge /deluge
FROM scratch AS pack-bazarr
COPY --from=bazarr /opt/bazarr /bazarr
FROM scratch AS pack-sabnzbd
COPY --from=sabnzbd /opt/sabnzbd /sabnzbd
FROM scratch AS pack-kometa
COPY --from=kometa /opt/kometa /kometa
FROM scratch AS pack-cross-seed
COPY --from=crossseed /opt/cross-seed /cross-seed
FROM scratch AS pack-membarr
COPY --from=membarr /opt/membarr /membarr
FROM scratch AS pack-wizarr
COPY --from=wizarr /opt/wizarr /wizarr
FROM scratch AS pack-tunarr
COPY --from=tunarr /out/opt/tunarr /tunarr
FROM scratch AS pack-lingarr
COPY --from=lingarr /opt/lingarr /lingarr
FROM scratch AS pack-suggestarr
COPY --from=suggestarr /opt/suggestarr /suggestarr
FROM scratch AS pack-posterr
COPY --from=posterr /opt/posterr /posterr
FROM scratch AS pack-seerr
COPY --from=seerr /app /seerr
# Their version numbers, read by scripts/packs.sh.
FROM scratch AS pack-versions
COPY --from=tautulli /out/opt/goat/versions/tautulli /tautulli
COPY --from=nzbget /out/opt/goat/versions/nzbget /nzbget
COPY --from=rutorrent /out/opt/goat/versions/rutorrent /rutorrent
COPY --from=rtorrent /opt/rtorrent/.goat-version /rtorrent
COPY --from=deluge /opt/deluge/.goat-version /deluge
COPY --from=bazarr /opt/bazarr/.goat-version /bazarr
COPY --from=sabnzbd /opt/sabnzbd/.goat-version /sabnzbd
COPY --from=kometa /opt/kometa/.goat-version /kometa
COPY --from=crossseed /opt/cross-seed/.goat-version /cross-seed
COPY --from=wizarr /opt/wizarr/.goat-version /wizarr
COPY --from=membarr /opt/membarr/.goat-version /membarr
COPY --from=tunarr /out/opt/goat/versions/tunarr /tunarr
COPY --from=lingarr /opt/lingarr/.goat-version /lingarr
COPY --from=suggestarr /opt/suggestarr/.goat-version /suggestarr
COPY --from=posterr /opt/posterr/.goat-version /posterr
COPY --from=seerr /app/committag.json /seerr.json

FROM ubuntu:24.04 AS base

# amd64 (Intel/AMD) or arm64 (Raspberry Pi 4/5, Apple-silicon hosts, ARM servers); set by docker buildx.
ARG TARGETARCH
# Each engine version can be pinned at build time (--build-arg SONARR_VERSION=v4.0.0.1); "latest" takes the newest
# stable release. The version of GoatMediaStackarr itself (VERSION) is set at the very end, so a new version does not
# make every layer new.

LABEL org.opencontainers.image.title="GoatMediaStackarr" \
      org.opencontainers.image.description="A whole self-hosted media stack in one container: Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, qBittorrent, SABnzbd, Jellyfin, Seerr and Tautulli behind one interface, with a built-in VPN" \
      org.opencontainers.image.source="https://github.com/bdlnaredi/goatmediastackarr" \
      org.opencontainers.image.licenses="GPL-3.0-or-later" \
      net.unraid.docker.icon="https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/ui/public/icon-192.png" \
      net.unraid.docker.webui="http://[IP]:[PORT:2806]/"

ENV DEBIAN_FRONTEND=noninteractive \
    PATH=/command:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=C.UTF-8 \
    S6_BEHAVIOUR_IF_STAGE2_FAILS=0 \
    S6_CMD_WAIT_FOR_SERVICES_MAXTIME=0 \
    S6_KILL_GRACETIME=10000 \
    S6_VERBOSITY=1 \
    PUID=99 \
    PGID=100 \
    UMASK=002 \
    TZ=Etc/UTC \
    MEDIA_DIR=/media \
    DOWNLOADS_DIR=/downloads \
    GOAT_ENGINES=sonarr,radarr,lidarr,prowlarr,bazarr,qbittorrent,sabnzbd,jellyfin,seerr \
    PLEX_UPDATE=true \
    VPN_ENABLED=false \
    VPN_TYPE=wireguard \
    VPN_APPS=qbittorrent,sabnzbd,prowlarr \
    LAN_NETWORK= \
    VPN_PORT_FORWARD=off


# Ubuntu's and Debian's download servers are sometimes slow or briefly out of step: apt tries again instead of failing the build.
RUN printf 'Acquire::Retries "10";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
# System packages: networking/VPN tools, Python for Bazarr/SABnzbd/Tautulli, .NET runtime needs, unpackers for SABnzbd.
# REFRESH (the month) makes this layer again once a month, for Ubuntu's security fixes.
ARG REFRESH=
RUN (for i in 1 2 3 4 5; do apt-get update && exit 0; echo "apt-get update failed (mirror busy?), trying again"; sleep 20; done; exit 1) && \
    # Ubuntu's security fixes released since its base image was made (the C library among them).
    apt-get upgrade -y --no-install-recommends && \
    apt-get install -y --no-install-recommends \
      ca-certificates curl jq gnupg tzdata xz-utils git \
      iproute2 iptables wireguard-tools openvpn natpmpc procps openssh-client \
      libicu74 libsqlite3-0 sqlite3 mediainfo \
      python3 python3-venv libxml2 libxslt1.1 \
      par2 7zip unrar \
      php8.3-cli php8.3-mbstring php8.3-xml php8.3-curl php8.3-sqlite3 php8.3-zip unzip python3-libtorrent libncursesw6 transmission-daemon && \
    find /usr/share/doc -type f ! -name copyright -delete && rm -rf /var/lib/apt/lists/* /var/cache/apt /usr/share/man/*
# Jellyfin (from its own package repository) and its ffmpeg, made again when Jellyfin has a new release.
ARG JELLYFIN_VERSION=latest
RUN echo "Jellyfin ${JELLYFIN_VERSION}" && (for i in 1 2 3 4 5; do apt-get update && exit 0; echo "apt-get update failed (mirror busy?), trying again"; sleep 20; done; exit 1) && apt-get install -y --no-install-recommends gnupg && \
    install -d /etc/apt/keyrings && \
    curl -fsSL https://repo.jellyfin.org/jellyfin_team.gpg.key | gpg --dearmor -o /etc/apt/keyrings/jellyfin.gpg && \
    echo "deb [signed-by=/etc/apt/keyrings/jellyfin.gpg] https://repo.jellyfin.org/ubuntu noble main" > /etc/apt/sources.list.d/jellyfin.list && \
    (for i in 1 2 3 4 5; do apt-get update && exit 0; echo "apt-get update failed (mirror busy?), trying again"; sleep 20; done; exit 1) && \
    apt-get install -y --no-install-recommends jellyfin-server jellyfin-web && \
    # Newer Jellyfin no longer pulls in its ffmpeg automatically, and refuses to start without one: install the newest.
    ff=$(apt-cache search --names-only '^jellyfin-ffmpeg[0-9]*$' | awk '{print $1}' | sort -V | tail -n1) && \
    echo "Installing $ff" && apt-get install -y --no-install-recommends "$ff" && \
    test -x /usr/lib/jellyfin-ffmpeg/ffmpeg && /usr/lib/jellyfin-ffmpeg/ffmpeg -hide_banner -version | head -n1 && \
    # Bazarr needs ffmpeg and ffprobe. Its download only has them for x86, so on ARM it would refuse to start;
    # give it Jellyfin's, which exist on both.
    for b in ffmpeg ffprobe; do test -x "/usr/lib/jellyfin-ffmpeg/$b" && ln -sf "/usr/lib/jellyfin-ffmpeg/$b" "/usr/local/bin/$b" || exit 1; [ -e "/usr/bin/$b" ] || ln -s "/usr/lib/jellyfin-ffmpeg/$b" "/usr/bin/$b"; done && \
    apt-get purge -y gnupg && apt-get autoremove -y && \
    find /usr/share/doc -type f ! -name copyright -delete && rm -rf /var/lib/apt/lists/* /var/cache/apt /usr/share/man/*

# The downloaded programs (one layer each: an update downloads only the ones that changed).
COPY --from=s6 /out/ /
COPY --from=filebrowser /out/ /
COPY --from=rclone /out/ /
COPY --from=unpackerr /out/ /
COPY --from=autobrr /out/ /
COPY --from=qbittorrent /out/ /
COPY --from=arrs /out/ /

# Node.js for the UI, the wiring script and Seerr.
COPY --from=node /usr/local/bin/node /usr/local/bin/node

# ---------- The optional apps: inside the image (full), or as app packs (lean) ----------
FROM base AS apps-full
COPY --from=tautulli /out/ /
COPY --from=nzbget /out/ /
COPY --from=rutorrent /out/ /
COPY --from=rtorrent /opt/rtorrent /opt/rtorrent
COPY --from=deluge /opt/deluge /opt/deluge
COPY --from=bazarr /opt/bazarr /opt/bazarr
COPY --from=sabnzbd /opt/sabnzbd /opt/sabnzbd
COPY --from=kometa /opt/kometa /opt/kometa
COPY --from=crossseed /opt/cross-seed /opt/cross-seed
COPY --from=wizarr /opt/wizarr /opt/wizarr
COPY --from=membarr /opt/membarr /opt/membarr
COPY --from=tunarr /out/opt/tunarr /opt/tunarr
COPY --from=lingarr /opt/lingarr /opt/lingarr
COPY --from=suggestarr /opt/suggestarr /opt/suggestarr
COPY --from=posterr /opt/posterr /opt/posterr
COPY --from=seerr /app /opt/seerr

FROM base AS apps-lean

FROM apps-${FLAVOR}

# GoatMediaStackarr itself: the UI (built from MediaHub), the setup scripts and the service definitions.
COPY ui /opt/goat/ui
# What changed in each version, for the "What's new" page.
COPY CHANGELOG.md /opt/goat/CHANGELOG.md
# The FAQ, shown in Settings → FAQ and in the app.
COPY docs/FAQ.md /opt/goat/FAQ.md
COPY goat /opt/goat/bin
COPY rootfs /
# PIA's list of regions, built in so the VPN page shows them at once without asking PIA's site.
RUN curl -fsSL --retry 4 --retry-all-errors https://serverlist.piaservers.net/vpninfo/servers/v6 | head -n 1 > /opt/goat/bin/pia-regions.json && \
    jq -e '.regions | length > 20' /opt/goat/bin/pia-regions.json >/dev/null || { echo 'PIA region list not fetched; the VPN page will ask PIA instead'; rm -f /opt/goat/bin/pia-regions.json; }
# The version of GoatMediaStackarr: only the layers from here on change with it.
ARG VERSION=dev
# The app packs of a lean image (scripts/packs.sh makes this list, given here in base64); none in a full one.
ARG PACKS_B64=
ENV GOAT_VERSION=${VERSION}
LABEL org.opencontainers.image.version="${VERSION}"
RUN chmod +x /opt/goat/bin/*.sh /opt/goat/bin/*.js && \
    if [ -d /opt/rtorrent ]; then test -x /opt/rtorrent/bin/rtorrent && /opt/rtorrent/bin/rtorrent -h | head -n 1 && \
      test -x /opt/deluge/bin/deluged && /opt/deluge/bin/python -c 'import libtorrent, deluge; print("Deluge with libtorrent", libtorrent.__version__)' || exit 1; fi && \
    mkdir -p /opt/goat/versions && cp /opt/cross-seed/.goat-version /opt/goat/versions/cross-seed 2>/dev/null; \
    find /etc/s6-overlay/s6-rc.d \( -name run -o -name finish \) -exec chmod +x {} + && \
    echo "${VERSION}" > /opt/goat/VERSION && \
    # Which version of each app this image carries. GoatMediaStackarr compares it with the last one it ran, to say
    # what an update changed.
    v=/opt/goat/versions && \
    for a in bazarr sabnzbd rtorrent deluge kometa wizarr membarr tunarr lingarr suggestarr posterr; do if [ -f /opt/$a/.goat-version ]; then cp /opt/$a/.goat-version $v/$a; fi; done && \
    if [ -f /opt/seerr/committag.json ]; then jq -r .commitTag /opt/seerr/committag.json > $v/seerr; fi && \
    # App packs (lean): their versions, from the list the publishing workflow made.
    PACKS=$(printf '%s' "$PACKS_B64" | base64 -d 2>/dev/null || true) && [ -n "$PACKS" ] || PACKS='{}'; \
    echo "$PACKS" | jq -e 'type == "object"' >/dev/null && echo "$PACKS" | jq -c . > /opt/goat/packs.json && \
    jq -r '.apps // {} | to_entries[] | "\(.key)\t\(.value.version)"' /opt/goat/packs.json | while IFS="$(printf '\t')" read -r a ver; do printf '%s' "$ver" > "$v/$a"; done && \
    if jq -e '.rtorrent' /opt/goat/packs.json >/dev/null; then jq -r .rtorrent /opt/goat/packs.json > $v/rtorrent; fi && \
    dpkg-query -W -f='${Version}' transmission-daemon | sed 's/[-+~].*//' > $v/transmission && \
    dpkg-query -W -f='${Version}' jellyfin-server | sed 's/[+-].*//' > $v/jellyfin && \
    (cd $v && for f in *; do printf '%s\t%s\n' "$f" "$(tr -d '\r\n' < "$f")"; done) | \
      jq -R -s --arg built "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg goat "${VERSION}" \
        '{built: $built, goat: $goat, apps: (split("\n") | map(select(length > 0) | split("\t") | {(.[0]): (.[1] | sub("^(v|release-)"; "") | sub("_v[0-9.]+$"; ""))}) | add)}' > /opt/goat/versions.json && \
    cat /opt/goat/versions.json

# /media and /downloads are not declared as volumes, so mapping one shared folder instead leaves no stray volumes behind.
VOLUME ["/config"]
# 2806 = GoatMediaStackarr, 8096 = Jellyfin, 5055 = Seerr's request page, 32400 = Plex (when turned on), 50413 = torrent port when the VPN is off
# (not 6881: trackers block 6881-6889; set TORRENT_PORT for another one). When turned on: 8090 = ruTorrent, 8112 = Deluge,
# with 50414 and 50415 as their torrent ports.
# 8097 = Emby, 5690 = Wizarr (when turned on); 50416 = Transmission's torrent port.
EXPOSE 2806 8096 5055 32400 50413 50413/udp 8090 8112 50414 50414/udp 50415 50415/udp 8097 5690 50416 50416/udp

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD curl -fsS http://127.0.0.1:2806/api/health >/dev/null || exit 1

ENTRYPOINT ["/init"]
