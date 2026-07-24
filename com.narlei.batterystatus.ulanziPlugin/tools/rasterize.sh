#!/usr/bin/env bash
# Rasterizes the SVGs written by gen-banners.mjs into exact-size PNGs.
# Chrome headless is used instead of qlmanage because qlmanage pads the canvas
# to a square and softens the type.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RES="$ROOT/resources"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

shoot() { # name width height
  local name="$1" w="$2" h="$3"
  {
    printf '<html><head><style>html,body{margin:0;padding:0;width:%spx;height:%spx;overflow:hidden}svg{display:block}</style></head><body>' "$w" "$h"
    cat "$RES/$name.svg"
    printf '</body></html>'
  } > "$TMP/$name.html"

  "$CHROME" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$w,$h" --screenshot="$RES/$name.png" "file://$TMP/$name.html" 2>/dev/null
  echo "  $name.png  $(sips -g pixelWidth -g pixelHeight "$RES/$name.png" | tr -d ' \n' | sed 's/.*pixelWidth:/w=/;s/pixelHeight:/ h=/')"
}

node "$ROOT/com.narlei.batterystatus.ulanziPlugin/tools/gen-banners.mjs"
shoot cover 1600 800
shoot banner1 2400 1600
shoot banner2 2400 1600
rm -f "$RES"/*.svg
echo "done"
