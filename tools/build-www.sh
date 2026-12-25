#!/usr/bin/env bash
# Menyiapkan paket UI (dipakai PWA/GitHub Pages, APK, dan EXE).
#   GAS_URL=https://script.google.com/macros/s/XXX/exec tools/build-www.sh [folder-output]
set -euo pipefail
export PYTHONUTF8=1
cd "$(dirname "$0")/.."
OUT="${1:-dist/www}"
: "${GAS_URL:?Set GAS_URL (URL /exec Web App GAS)}"
# versi = waktu commit → sama untuk semua workflow pada commit yang sama (dipakai OTA)
VER="${UI_VERSION:-$(git log -1 --format=%ct 2>/dev/null || date +%s)}"
rm -rf "$OUT"; mkdir -p "$OUT"; cp -r www/. "$OUT/"

# REPO (owner/nama) dipakai untuk memeriksa rilis APK/EXE terbaru di GitHub Releases
printf "window.KF_CONFIG = { API_URL: '%s', UI_VERSION: '%s', REPO: '%s' };\n" "$GAS_URL" "$VER" "${GITHUB_REPOSITORY:-}" > "$OUT/js/config.js"
sed -i "s/__VERSION__/${VER}/" "$OUT/sw.js"
# Windows runner: "python3" hanya alias Store yang gagal → pakai python yang benar-benar jalan
PY=python3; "$PY" -c "" 2>/dev/null || PY=python
"$PY" - "$OUT" "$VER" <<'PY'
import json, os, sys
out, ver = sys.argv[1], int(sys.argv[2])
files = sorted(os.path.relpath(os.path.join(d, f), out).replace(os.sep, '/') for d, _, fs in os.walk(out) for f in fs if f != 'version.json')
json.dump({"version": ver, "files": files}, open(os.path.join(out, 'version.json'), 'w'))
print(f"UI versi {ver}: {len(files)} file -> {out}")
PY
