#!/usr/bin/env bash
# Publishes the app packs for one processor type and prints the list for the lean image (one line of JSON, given to
# its build as PACKS). Each pack is a one- or two-layer image next to GoatMediaStackarr's own in the registry, tagged
# pack-<app>-<arch>-<id>, so a container downloads only the apps switched on (goat/packs.js), and checks each layer
# against the digest listed here.
#
#   scripts/packs.sh <amd64|arm64> <image, e.g. ghcr.io/owner/repo> <build-args file> > packs.json
set -euo pipefail
arch="$1" image="$2" argsfile="$3"
PACKS=(tautulli nzbget rutorrent deluge bazarr sabnzbd kometa cross-seed wizarr membarr tunarr lingarr suggestarr posterr seerr)
args=(--platform "linux/$arch" --provenance=false --sbom=false --secret id=GITHUB_TOKEN,env=GITHUB_TOKEN
      --cache-from "type=registry,ref=${PACKS_CACHE:-$image}:buildcache-$arch" --cache-from "type=gha,scope=$arch")
while IFS= read -r l; do [[ -n "$l" ]] && args+=(--build-arg "$l"); done < "$argsfile"

# The apps' version numbers.
rm -rf /tmp/packver && docker buildx build "${args[@]}" --target pack-versions --output type=local,dest=/tmp/packver . >&2
ver() { if [[ "$1" == seerr ]]; then jq -r .commitTag /tmp/packver/seerr.json; else tr -d '\r\n' < "/tmp/packver/$1"; fi | sed -E 's/^(v|release-)//; s/_v[0-9.]+$//'; }

repo="${image#*/}" registry="${image%%/*}" local=
# A registry on this machine (CI's test of the lean image): plain http, and no tags needed.
if [[ "$registry" == localhost:* || "$registry" == 127.0.0.1:* ]]; then local=1; fi
rm -f /tmp/pack-digests.txt
json=$(jq -n --arg r "${local:+http://}$registry" --arg p "$repo" '{registry: $r, repo: $p, apps: {}}')
# A pack is named after its app's version and how it is made (scripts/pack-recipe.js). When that pack is already in
# the registry (an earlier release, same version, same recipe), it is used as it is: rebuilding it would give a file
# that differs only in its timestamps, and every container would download the app again for nothing.
manifest_of() { # <ref> → the manifest, or nothing when there is none
  if [[ -n "$local" ]]; then curl -fsS -H 'Accept: application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json' "http://$registry/v2/$repo/manifests/${1#*"${repo}"[:@]}" 2>/dev/null || true
  else docker buildx imagetools inspect --raw "$1" 2>/dev/null || true; fi
}
for app in "${PACKS[@]}"; do
  v=$(ver "$app"); [[ "$app" == rutorrent ]] && v="$v+$(ver rtorrent)"
  tag="pack-$app-$arch-$(printf '%s' "$v" | tr -c 'A-Za-z0-9_.-' '_' | cut -c1-60)-$(node scripts/pack-recipe.js "pack-$app")"
  manifest=$(manifest_of "$image:$tag")
  if jq -e '.layers | length > 0' <<<"$manifest" >/dev/null 2>&1; then
    echo "pack $app $v: unchanged, the one already published ($tag)" >&2
  else
    docker buildx build "${args[@]}" --target "pack-$app" --metadata-file "/tmp/pack-$app.json" \
      --output "type=image,name=$image,push-by-digest=true,name-canonical=true,push=true,oci-mediatypes=true,compression=gzip,force-compression=true${local:+,registry.insecure=true}" . >&2
    digest=$(jq -r '."containerimage.digest"' "/tmp/pack-$app.json")
    manifest=$(manifest_of "$image@$digest")
    if [[ -n "$local" ]]; then
      curl -fsS -X PUT -H 'Content-Type: application/vnd.oci.image.manifest.v1+json' --data-binary "$manifest" "http://$registry/v2/$repo/manifests/$tag" >/dev/null
    else
      # Its name keeps it in the registry (and lets the next release find it).
      docker buildx imagetools create -t "$image:$tag" "$image@$digest" >&2
    fi
  fi
  echo "$app $image:$tag" >> /tmp/pack-digests.txt
  layers=$(jq -c '[.layers[] | {digest, size}]' <<<"$manifest")
  jq -e 'length > 0 and all(.[]; .digest | startswith("sha256:"))' <<<"$layers" >/dev/null
  json=$(jq -c --arg a "$app" --arg v "$(ver "$app")" --arg r "${tag##*-}" --argjson l "$layers" '.apps[$a] = {version: $v, recipe: $r, layers: $l}' <<<"$json")
  echo "pack $app $v: $(jq -r 'map(.size) | add / 1048576 | floor' <<<"$layers") MB" >&2
done
# rTorrent comes with ruTorrent: its version is listed too, for the update notes.
echo "rtorrent $(ver rtorrent)" >&2
jq -c --arg v "$(ver rtorrent)" '.rtorrent = $v' <<<"$json"
