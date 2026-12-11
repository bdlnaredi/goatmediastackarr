#!/bin/bash
# Scans a built image for known security holes (CVEs) with Trivy.
#   scan-image.sh IMAGE report OUT.sarif   every hole found, as a SARIF file for GitHub's Security tab (never fails)
#   scan-image.sh IMAGE block              fails when there is a CRITICAL hole that already has a fixed version
# IMAGE is a local image (goat:ci) or one in a registry (ghcr.io/…@sha256:…, signed in with docker login).
# Holes listed in .trivyignore (one CVE id per line, with a comment saying why) are left out of both.
set -euo pipefail
img="$1"; mode="$2"
TRIVY_VERSION=0.76.2

if ! command -v trivy >/dev/null; then
  case "$(uname -m)" in x86_64) a=64bit ;; aarch64|arm64) a=ARM64 ;; *) echo "scan-image: unknown processor $(uname -m)"; exit 1 ;; esac
  base="https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}"
  f="trivy_${TRIVY_VERSION}_Linux-${a}.tar.gz"
  tmp=$(mktemp -d)
  curl -fsSL --retry 4 -o "$tmp/$f" "$base/$f"
  curl -fsSL --retry 4 -o "$tmp/sums.txt" "$base/trivy_${TRIVY_VERSION}_checksums.txt"
  # Only a download that matches the release's own checksum is used.
  (cd "$tmp" && grep " ${f}\$" sums.txt | sha256sum -c -) || { echo "::error::The Trivy download does not match its checksum"; exit 1; }
  tar -xzf "$tmp/$f" -C "$tmp" trivy && sudo install -m 755 "$tmp/trivy" /usr/local/bin/trivy && rm -rf "$tmp"
fi
trivy --version | head -1

common=(image --scanners vuln --timeout 45m --quiet)
[[ -f .trivyignore ]] && common+=(--ignorefile .trivyignore)
# SCAN_PLATFORM=linux/arm64 scans that processor's image when IMAGE holds more than one, or one for another processor.
[[ -n "${SCAN_PLATFORM:-}" ]] && common+=(--platform "$SCAN_PLATFORM")

case "$mode" in
  report)
    out="${3:-trivy.sarif}"
    trivy "${common[@]}" --format sarif --output "$out" "$img" || { echo "::warning::The security scan did not finish"; echo '{"version":"2.1.0","runs":[]}' > "$out"; }
    # A short count on the run's page too.
    trivy "${common[@]}" --format json --output /tmp/trivy.json --skip-db-update "$img" >/dev/null 2>&1 || true
    if [[ -s /tmp/trivy.json ]]; then
      for s in CRITICAL HIGH MEDIUM LOW; do
        n=$(jq "[.Results[]?.Vulnerabilities[]? | select(.Severity==\"$s\")] | length" /tmp/trivy.json)
        fixed=$(jq "[.Results[]?.Vulnerabilities[]? | select(.Severity==\"$s\" and (.FixedVersion // \"\") != \"\")] | length" /tmp/trivy.json)
        echo "::notice::Security scan: $n $s ($fixed with a fix available)"
      done
      # Where they are: each part of the image (an app's folder, the system packages) with its counts, biggest first,
      # on the run's summary page; the whole list is kept with the run (trivy-*.json).
      cp /tmp/trivy.json "${out%.sarif}.json" 2>/dev/null || true
      if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
        { echo "### Security scan: where the holes are"; echo; echo "| Part of the image | Package | Installed | Fixed in | HIGH | MEDIUM | LOW |"; echo "|---|---|---|---|---|---|---|"
          jq -r '[.Results[]? | .Target as $t | .Vulnerabilities[]? | {t:$t, p:.PkgName, v:.InstalledVersion, f:(.FixedVersion // ""), s:.Severity}]
            | group_by([.t,.p,.v]) | map({t:.[0].t, p:.[0].p, v:.[0].v, f:([.[].f|select(.!="")]|unique|join(", ")|.[0:60]),
                h:([.[]|select(.s=="HIGH")]|length), m:([.[]|select(.s=="MEDIUM")]|length), l:([.[]|select(.s=="LOW")]|length)})
            | sort_by(-(.h*100+.m)) | .[:150][] | "| \(.t|.[0:70]) | \(.p) | \(.v) | \(.f) | \(.h) | \(.m) | \(.l) |"' /tmp/trivy.json
        } > /tmp/trivy-where.md || true
        cat /tmp/trivy-where.md >> "$GITHUB_STEP_SUMMARY"
        # In the log too (the run's summary page cannot be read by every tool).
        echo "::group::Where the holes are"; cat /tmp/trivy-where.md; echo "::endgroup::"
      fi
    fi
    ;;
  block)
    # Only what can be fixed by updating: a hole nobody has fixed yet cannot be fixed here either.
    # Holes found exit 3; any other failure (image not found, download error) is reported as the scan not running.
    set +e
    trivy "${common[@]}" --severity CRITICAL --ignore-unfixed --exit-code 3 --format table "$img" 2>&1 | tee /tmp/trivy-block.txt
    rc=${PIPESTATUS[0]}
    set -e
    if [[ $rc == 3 ]]; then
      grep -oE 'CVE-[0-9]{4}-[0-9]+' /tmp/trivy-block.txt | sort -u | head -20 | sed 's/^/::error title=Critical security hole with a fix::/' || true
      echo "::error::The image has critical security holes that already have fixes (listed above). Update the part named, or, if it does not apply here, add the CVE to .trivyignore with the reason."
      exit 1
    elif [[ $rc != 0 ]]; then
      echo "::error::The security scan could not run (exit $rc), so nothing was checked. See the FATAL line above."
      exit 1
    fi
    ;;
  *) echo "scan-image: mode is report or block"; exit 1 ;;
esac
