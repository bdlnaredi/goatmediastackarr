#!/bin/sh
# py-fixes PYTHON [CONSTRAINTS_FILE] [LIBS_DIR]
# Security fixes for Python packages an app brings along, when its own release has an older one: each package in
# PY_FIXES (plus cryptography and pyOpenSSL, unless a constraints file holds them back) that the app's environment
# already has is moved to its newest version. LIBS_DIR is a folder of packages an app carries itself (Bazarr's libs):
# the ones in the list there are replaced too.
set -eu
py="$1"; keep="${2:-}"; libs="${3:-}"
fixes="${PY_FIXES:-certifi pyjwt urllib3 pyasn1 soupsieve dnspython msgpack semver oauthlib setuptools pip}"
extra="cryptography pyopenssl"; [ -n "$keep" ] && extra=""
want=$(for p in $fixes $extra; do "$py" -m pip show -q "$p" >/dev/null 2>&1 && echo "$p"; done || true)
echo "$py: $(echo $want)"
[ -z "$want" ] || "$py" -m pip install --no-cache-dir -q --upgrade ${keep:+-c "$keep"} $want
if [ -n "$libs" ]; then
  got=; for p in $fixes; do
    d=$(find "$libs" -maxdepth 1 -iname "$(echo "$p" | tr - _)-*.dist-info")
    [ -n "$d" ] && rm -rf $d && got="$got $p"
  done
  echo "$libs:$got"; [ -z "$got" ] || "$py" -m pip install --no-cache-dir -q --no-deps --upgrade --target "$libs" $got
fi
