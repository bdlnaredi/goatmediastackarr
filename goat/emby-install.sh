#!/bin/bash
# Downloads Emby Server (the official .deb from github.com/MediaBrowser/Emby.Releases) into /config/emby/app.
# Runs as the PUID user before Emby starts. Emby is free to use but not open source, so like Plex it is fetched on
# first start rather than shipped in the image. EMBY_UPDATE=false keeps the installed version.
set -u
DIR=/config/emby/app
BIN="$DIR/opt/emby-server/system/EmbyServer"
have=$(cat "$DIR/VERSION" 2>/dev/null || true)
if [[ -x "$BIN" && "${EMBY_UPDATE:-true}" == "false" ]]; then exit 0; fi
arch=amd64; [[ "$(uname -m)" == aarch64 ]] && arch=arm64
info=$(curl -fsSL --retry 3 --max-time 30 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/MediaBrowser/Emby.Releases/releases/latest 2>/dev/null) || info=""
if [[ -n "$info" ]]; then
  want=$(jq -r .tag_name <<<"$info")
  url=$(jq -r --arg a "$arch" '[.assets[] | select(.name | test("^emby-server-deb_.*_" + $a + "\\.deb$"))][0].browser_download_url // empty' <<<"$info")
else
  want=$(curl -fsSI --retry 3 --max-time 30 https://github.com/MediaBrowser/Emby.Releases/releases/latest 2>/dev/null | tr -d '\r' | sed -n 's#^[Ll]ocation: .*/releases/tag/\([0-9][^ ]*\)$#\1#p' | tail -1)
  url=${want:+https://github.com/MediaBrowser/Emby.Releases/releases/download/$want/emby-server-deb_${want}_${arch}.deb}
fi
if [[ -z "$want" ]]; then
  [[ -x "$BIN" ]] && { echo "[goat-emby] GitHub not reachable; starting the installed Emby $have."; exit 0; }
  echo "[goat-emby] Cannot reach GitHub to download Emby. It will be tried again in a minute."; exit 1
fi
if [[ -x "$BIN" && "$have" == "$want" ]]; then exit 0; fi
[[ -n "$url" ]] || { echo "[goat-emby] The release $want has no $arch download."; [[ -x "$BIN" ]] && exit 0 || exit 1; }
echo "[goat-emby] Downloading Emby Server $want${have:+ (replacing $have)}"
tmp=$(mktemp -d /config/emby/.download.XXXXXX); trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 -o "$tmp/emby.deb" "$url" || { echo "[goat-emby] Download failed."; [[ -x "$BIN" ]] && exit 0 || exit 1; }
mkdir -p "$tmp/new" && dpkg-deb -x "$tmp/emby.deb" "$tmp/new" || { echo "[goat-emby] The download could not be unpacked."; [[ -x "$BIN" ]] && exit 0 || exit 1; }
[[ -x "$tmp/new/opt/emby-server/system/EmbyServer" ]] || { echo "[goat-emby] The download is laid out differently (no EmbyServer in it)."; [[ -x "$BIN" ]] && exit 0 || exit 1; }
echo "$want" > "$tmp/new/VERSION"
rm -rf "$DIR.old"; [[ -d "$DIR" ]] && mv "$DIR" "$DIR.old"
mv "$tmp/new" "$DIR" && rm -rf "$DIR.old"
echo "[goat-emby] Emby Server $want installed."
