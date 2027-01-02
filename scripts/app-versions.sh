#!/usr/bin/env bash
# Prints the newest version of every app the image carries, as build arguments (NAME=version, one per line), plus
# REFRESH (the month). The publishing workflow passes them to docker build: a layer is made again only when its
# app's version changed (and the monthly security refresh), so an update downloads only what changed.
# An app whose version cannot be looked up is left out (its stage then uses "latest" as before).
set -uo pipefail
auth=(); [ -n "${GITHUB_TOKEN:-}" ] && auth=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
gh_latest() { curl -fsSL --retry 3 --retry-delay 3 "${auth[@]}" "https://api.github.com/repos/$1/releases/latest" 2>/dev/null | jq -er '.tag_name // empty' 2>/dev/null; }
out() { if [ -n "$2" ]; then echo "$1=$2"; else echo "app-versions: could not look up $1, using latest" >&2; fi; }

out SEERR_VERSION "$(gh_latest seerr-team/seerr)"
out BAZARR_VERSION "$(gh_latest morpheus65535/bazarr)"
out SABNZBD_VERSION "$(gh_latest sabnzbd/sabnzbd)"
out KOMETA_VERSION "$(gh_latest Kometa-Team/Kometa)"
out RTORRENT_VERSION "$(gh_latest rakshasa/rtorrent)"
out WIZARR_VERSION "$(gh_latest wizarrrr/wizarr)"
# Membarr has version tags but no releases: the newest tag.
out MEMBARR_VERSION "$(git ls-remote --tags --refs https://github.com/YouKyi/Membarr 2>/dev/null | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1)"
out TUNARR_VERSION "$(gh_latest chrisbenincasa/tunarr)"
# These three have version tags (Lingarr's without a "v"): the newest tag.
out LINGARR_VERSION "$(git ls-remote --tags --refs https://github.com/lingarr-translate/lingarr 2>/dev/null | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1)"
out SUGGESTARR_VERSION "$(git ls-remote --tags --refs https://github.com/giuseppe99barchetta/SuggestArr 2>/dev/null | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1)"
out POSTERR_VERSION "$(git ls-remote --tags --refs https://github.com/petersem/posterr 2>/dev/null | sed 's#.*refs/tags/##' | grep -E '^v?[0-9]+(\.[0-9]+)+$' | sort -V | tail -1)"
out S6_OVERLAY_VERSION "$(gh_latest just-containers/s6-overlay)"
out SONARR_VERSION "$(gh_latest Sonarr/Sonarr)"
out RADARR_VERSION "$(gh_latest Radarr/Radarr)"
out LIDARR_VERSION "$(gh_latest Lidarr/Lidarr)"
out PROWLARR_VERSION "$(gh_latest Prowlarr/Prowlarr)"
out QBITTORRENT_TAG "$(gh_latest userdocs/qbittorrent-nox-static)"
out FILEBROWSER_VERSION "$(gh_latest filebrowser/filebrowser)"
out RCLONE_VERSION "$(gh_latest rclone/rclone)"
out UNPACKERR_VERSION "$(gh_latest Unpackerr/unpackerr)"
out AUTOBRR_VERSION "$(gh_latest autobrr/autobrr)"
out NZBGET_VERSION "$(gh_latest nzbgetcom/nzbget)"
out TAUTULLI_VERSION "$(gh_latest Tautulli/Tautulli)"
out RUTORRENT_VERSION "$(gh_latest Novik/ruTorrent)"
out JELLYFIN_VERSION "$(gh_latest jellyfin/jellyfin)"
out DELUGE_VERSION "$(curl -fsSL --retry 3 https://pypi.org/pypi/deluge/json 2>/dev/null | jq -er '.info.version // empty' 2>/dev/null)"
out CROSSSEED_VERSION "$(npm view 'cross-seed@6' version 2>/dev/null | tail -n1 | sed -E "s/.*'([^']+)'.*/\1/; s/^cross-seed@//; s/ .*//")"
echo "REFRESH=$(date -u +%Y-%m)"
