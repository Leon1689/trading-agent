#!/bin/zsh -f
# Build launchers from this checkout. No credentials, browser state or account information are packaged.
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
[[ $# = 1 || ( $# = 2 && "$2" = "--ibkr-only" ) ]] || { echo "Usage: build-desk.sh DEST [--ibkr-only]"; exit 1; }
dest="$1"
typeset -a labels
labels=('trading agent IBKR')
if [[ $# = 1 ]]; then
  labels+=('trading agent' 'trading agent PAPER' 'trading agent 通知测试')
fi
runtime="$(command -v node)"
[[ "$runtime" = /* && -x "$runtime" && -f "$root/apps/web/dist/index.html" ]] || { echo "Run npm ci and npm run build:web first."; exit 1; }
mkdir -p "$dest"
for label in "${labels[@]}"; do
  [[ ! -e "$dest/$label.app" && ! -L "$dest/$label.app" ]] || { echo "Choose a fresh output directory."; exit 1; }
done
stage="$(mktemp -d "$dest/.launcher.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
/usr/bin/swiftc -swift-version 5 -parse-as-library -framework AppKit -module-cache-path "$stage/modules" "$root/scripts/macos/IBKRDesk.swift" -o "$stage/IBKRDesk"
if [[ $# = 1 ]]; then
  /usr/bin/swiftc -swift-version 5 -framework AppKit -module-cache-path "$stage/modules" "$root/scripts/macos/TradingAgent.swift" -o "$stage/TradingDesk"
fi
mkdir "$stage/Trading.iconset"
for size in 16 32 128 256 512; do
  /usr/bin/sips -s format png -z "$size" "$size" "$root/apps/web/public/icon.svg" --out "$stage/Trading.iconset/icon_${size}x${size}.png" >/dev/null
  twice=$((size*2))
  /usr/bin/sips -s format png -z "$twice" "$twice" "$root/apps/web/public/icon.svg" --out "$stage/Trading.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
/usr/bin/iconutil -c icns "$stage/Trading.iconset" -o "$stage/Trading.icns"
function make_trading_app {
  local label="$1" kind="$2" paper="$3" bundle="$stage/$1.app/Contents"
  mkdir -p "$bundle/MacOS" "$bundle/Resources"
  local binary=TradingDesk
  if [[ "$kind" = ibkr ]]; then binary=IBKRDesk; fi
  install -m 700 "$stage/$binary" "$bundle/MacOS/TradingDesk"
  install -m 600 "$stage/Trading.icns" "$bundle/Resources/Trading.icns"
  local info="$bundle/Info.plist"
  /usr/bin/plutil -create xml1 "$info"
  /usr/bin/plutil -insert CFBundleIdentifier -string "local.trading-agent.$kind" "$info"
  /usr/bin/plutil -insert CFBundlePackageType -string APPL "$info"
  /usr/bin/plutil -insert CFBundleName -string "$label" "$info"
  /usr/bin/plutil -insert CFBundleDisplayName -string "$label" "$info"
  /usr/bin/plutil -insert CFBundleExecutable -string TradingDesk "$info"
  /usr/bin/plutil -insert CFBundleVersion -string 1 "$info"
  /usr/bin/plutil -insert CFBundleIconFile -string Trading "$info"
  /usr/bin/plutil -insert TradingNode -string "$runtime" "$info"
  /usr/bin/plutil -insert TradingRoot -string "$root" "$info"
  /usr/bin/plutil -insert TradingPaper -bool "$paper" "$info"
  if [[ "$kind" = "alerts" ]]; then
    /usr/bin/plutil -insert TradingAlertDemo -bool YES "$info"
  fi
  /usr/bin/codesign --force --sign - "$stage/$label.app"
  /usr/bin/codesign --verify --strict "$stage/$label.app"
}
make_trading_app "trading agent IBKR" ibkr NO
if [[ $# = 1 ]]; then
  make_trading_app "trading agent" research NO
  make_trading_app "trading agent PAPER" paper YES
  make_trading_app "trading agent 通知测试" alerts NO
fi
for label in "${labels[@]}"; do
  mv -n "$stage/$label.app" "$dest/"
  [[ ! -d "$stage/$label.app" ]] || { echo "Output already exists."; exit 1; }
done
