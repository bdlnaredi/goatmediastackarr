#!/bin/bash
# Brings your saved GoatMediaStackarr template on Unraid up to date, without losing your settings.
# Run it in the Unraid terminal:
#   curl -fsSL https://raw.githubusercontent.com/bdlnaredi/goatmediastackarr/main/scripts/unraid-template-update.sh | bash
# New settings are added with their default values; every setting you already have keeps your value.
# A copy of your old template is kept next to it (.bak).
set -euo pipefail
DIR=/boot/config/plugins/dockerMan/templates-user
URL=https://raw.githubusercontent.com/bdlnaredi/mediahub/main/unraid/goatmediastackarr.xml
[ -d "$DIR" ] || { echo "No Unraid templates folder here ($DIR). Run this in the Unraid terminal."; exit 1; }
mapfile -t mine < <(grep -lis 'goatmediastackarr' "$DIR"/my-*.xml || true)
[ "${#mine[@]}" -gt 0 ] || { echo "No GoatMediaStackarr container template found in $DIR. Install it from Apps first."; exit 1; }
new=$(mktemp); trap 'rm -f "$new"' EXIT
curl -fsSL "$URL?$(date +%s)" -o "$new" || { echo "Could not download the new template."; exit 1; }
for f in "${mine[@]}"; do
  cp "$f" "$f.bak"
  # shellcheck disable=SC2016 # PHP code, not shell
  php -r '
    [$f, $n] = [$argv[1], $argv[2]];
    $old = new DOMDocument(); $old->preserveWhiteSpace = true; $old->load($f);
    $upd = new DOMDocument(); $upd->load($n);
    $root = $old->documentElement; $added = [];
    $have = [];
    foreach ($old->getElementsByTagName("Config") as $c) $have[$c->getAttribute("Type") . "|" . $c->getAttribute("Target")] = $c;
    foreach ($upd->getElementsByTagName("Config") as $c) {
      $k = $c->getAttribute("Type") . "|" . $c->getAttribute("Target");
      if (isset($have[$k])) {
        // Keep your value; take the new name, help text and choices.
        foreach (["Name", "Description", "Default"] as $a) $have[$k]->setAttribute($a, $c->getAttribute($a));
        continue;
      }
      $root->appendChild($old->createTextNode("  "));
      $root->appendChild($old->importNode($c, true));
      $root->appendChild($old->createTextNode("\n"));
      $added[] = $c->getAttribute("Name");
    }
    // The description shown in Unraid.
    foreach (["Overview", "Support", "Project", "Icon", "TemplateURL"] as $t) {
      $u = $upd->getElementsByTagName($t)->item(0); $o = $old->getElementsByTagName($t)->item(0);
      if ($u && $o) $o->nodeValue = htmlspecialchars($u->nodeValue, ENT_XML1);
    }
    $old->save($f);
    echo basename($f) . ": " . (count($added) ? count($added) . " new setting(s) added:\n  - " . implode("\n  - ", $added) : "already had every setting; texts updated") . "\n";
  ' "$f" "$new"
done
echo "Done. Open the Docker tab, click the GoatMediaStackarr icon, Edit: the new settings are there (off by default). Press Apply to use them."
