#!/bin/bash
# Downloads Byparr (github.com/ThePhaseless/Byparr) into /config/byparr/app with uv, its Python and its packages,
# then its browser (Camoufox). Runs as the PUID user before Byparr starts; checks for a newer release at every start.
set -u
B=/config/byparr DIR=$B/app
export UV_PYTHON_INSTALL_DIR=$B/python UV_CACHE_DIR=$B/.cache/uv XDG_CACHE_HOME=$B/.cache UV_NO_PROGRESS=1
have=$(cat "$DIR/VERSION" 2>/dev/null || true)
ok() { [[ -x "$DIR/.venv/bin/python" && -f "$DIR/main.py" ]]; }
# uv (Astral's Python package manager), the one program Byparr's setup needs.
if [[ ! -x $B/bin/uv ]]; then
  a=x86_64; [[ "$(uname -m)" == aarch64 ]] && a=aarch64
  mkdir -p $B/bin && curl -fsSL --retry 3 "https://github.com/astral-sh/uv/releases/latest/download/uv-${a}-unknown-linux-gnu.tar.gz" | tar -xz -C $B/bin --strip-components=1 \
    || { echo "[goat-byparr] Could not download uv."; ok && exit 0 || exit 1; }
fi
info=$(curl -fsSL --retry 3 --max-time 30 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} https://api.github.com/repos/ThePhaseless/Byparr/releases/latest 2>/dev/null) || info=""
want=$(jq -r '.tag_name // empty' <<<"$info" 2>/dev/null)
[[ -n "$want" ]] || want=$(curl -fsSI --retry 3 --max-time 30 https://github.com/ThePhaseless/Byparr/releases/latest 2>/dev/null | tr -d '\r' | sed -n 's#^[Ll]ocation: .*/releases/tag/\([^ ]*\)$#\1#p' | tail -1)
if [[ -z "$want" ]]; then ok && { echo "[goat-byparr] GitHub not reachable; starting the installed Byparr $have."; exit 0; }; echo "[goat-byparr] Cannot reach GitHub to download Byparr."; exit 1; fi
if ok && [[ "$have" == "$want" ]]; then exit 0; fi
free_mb=$(df -Pm $B | awk 'NR==2 {print $4}')
if [[ -n "$free_mb" && "$free_mb" -lt 1500 ]]; then echo "[goat-byparr] Not enough free space in App data: Byparr and its browser need about 1.5 GB, there is ${free_mb} MB."; ok && exit 0 || exit 1; fi
echo "[goat-byparr] Downloading Byparr $want${have:+ (replacing $have)}"
tmp=$(mktemp -d $B/.download.XXXXXX); trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 "https://github.com/ThePhaseless/Byparr/archive/refs/tags/${want}.tar.gz" | tar -xz -C "$tmp" --strip-components=1 \
  || { echo "[goat-byparr] Download failed."; ok && exit 0 || exit 1; }
cd "$tmp" && $B/bin/uv sync --frozen --no-dev --python-preference only-managed >/dev/null 2>&1 || $B/bin/uv sync --no-dev --python-preference only-managed \
  || { echo "[goat-byparr] Its Python packages could not be installed."; ok && exit 0 || exit 1; }
# Camoufox's browser (downloaded once; kept in the cache folder above).
./.venv/bin/python -m camoufox fetch >/dev/null 2>&1 || ./.venv/bin/python -m camoufox fetch || echo "[goat-byparr] Camoufox's browser was not downloaded now; Byparr may fetch it itself."
echo "$want" > VERSION; cd /
rm -rf "$DIR.old"; [[ -d "$DIR" ]] && mv "$DIR" "$DIR.old"; mv "$tmp" "$DIR" && rm -rf "$DIR.old"; trap - EXIT
echo "[goat-byparr] Byparr $want installed."
