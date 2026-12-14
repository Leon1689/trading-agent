#!/usr/bin/env bash
# Run from a clean checkout. Never source this file into a login shell.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(tr -d '[:space:]' < .nvmrc)
if [[ $version != 26.11.1 ]]; then
  echo "Review the pinned runtime and its checksums after changing .nvmrc." >&2
  exit 1
fi

# A managed checkout may have a read-only home, even when npm is present.
# Keep the pinned toolchain and npm downloads together unless explicitly configured.
cache_root="${XDG_CACHE_HOME:-$HOME/.cache}/trading-agent"
temporary_cache=
if ! (umask 077 && mkdir -p -- "$cache_root" && [[ -w $cache_root ]]) 2>/dev/null; then
  temporary_cache=$(mktemp -d "${TMPDIR:-/tmp}/trading-agent-cache.XXXXXXXX")
  trap 'rm -rf -- "$temporary_cache"' EXIT
  cache_root=$temporary_cache
fi
if [[ -z ${npm_config_cache:-} && -z ${NPM_CONFIG_CACHE:-} ]]; then
  export npm_config_cache="$cache_root/npm"
fi

fetch_verified() {
  local package=$1 release=$2 checksum=$3 target=$4
  curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location \
    --retry 2 --connect-timeout 15 --max-time 240 \
    "https://registry.npmjs.org/$package/-/$package-$release.tgz" --output "$target"
  if [[ $(openssl dgst -sha512 -binary "$target" | openssl base64 -A) != "$checksum" ]]; then
    echo "Integrity check failed for $package@$release. Stopping before extraction." >&2
    exit 1
  fi
}

install_linux_runtime() (
  # Linux Cloud may have only the package-manager allowlist. No sudo, shell profile
  # edits, npm lifecycle scripts or changes to the system Node installation.
  set -euo pipefail
  umask 077
  local cache=$1 package=$2 hash=$3 stage
  mkdir -p -- "$(dirname "$cache")"
  stage=$(mktemp -d "$(dirname "$cache")/install.XXXXXXXX")
  trap 'rm -rf -- "$stage"' EXIT
  mkdir -p "$stage/runtime/bin" "$stage/runtime/npm"
  fetch_verified "$package" "$version" "$hash" "$stage/node.tgz"
  fetch_verified npm 11.20.0 'dF3EDFwbYN+N5RUip+ZYDe0NeURK5BgqKOcvT1iNtUYhTMTl0FwWhBuXrS7KtXyduqyTMS5aaQaregnHDAxNgw==' "$stage/npm.tgz"
  tar -xzf "$stage/node.tgz" -C "$stage/runtime" --strip-components=1 package/bin/node
  tar -xzf "$stage/npm.tgz" -C "$stage/runtime/npm" --strip-components=1
  ln -s ../npm/bin/npm-cli.js "$stage/runtime/bin/npm"
  ln -s ../npm/bin/npx-cli.js "$stage/runtime/bin/npx"
  [[ $("$stage/runtime/bin/node" -v) == "v$version" ]]
  mv -T -- "$stage/runtime" "$cache"
)

if [[ $(node -v 2>/dev/null || true) != "v$version" ]] || ! command -v npm >/dev/null; then
  case "$(uname -sm)" in
    "Linux x86_64")
      package=node-linux-x64
      hash='x0HTN8AjLFagUzkMKpUYJEcBWHij10MebHfaKyCbC4AT0IVvCiv79nti2h9bg2MFX7m0nj+8W5ywVrUvdeiWGQ=='
      ;;
    "Linux aarch64"|"Linux arm64")
      package=node-linux-arm64
      hash='r9H2BWKi4Wy8fBBmRRNzf2bWaq5Kww9ozGzb41fffF1M8ZS58VlIyi2Bfebg5B/ISybJJpaTQ5+7FZXeVrDd1A=='
      ;;
    *)
      echo "Install Node.js $version with npm, then retry." >&2
      exit 1
      ;;
  esac
  cache="$cache_root/$package-$version-npm-11.20.0"
  if [[ ! -d $cache ]]; then
    install_linux_runtime "$cache" "$package" "$hash"
  fi
  export PATH="$cache/bin:$PATH"
fi
[[ $(node -v) == "v$version" ]] || exit 1

if [[ ${1:-} == -- && $# -gt 1 ]]; then
  shift
  if [[ -z $temporary_cache ]]; then
    exec "$@"
  fi
  # Keep the cleanup trap active when using a one-shot cache.
  "$@"
  exit 0
elif (( $# )); then
  echo "Usage: bash scripts/cloud-setup.sh [-- command args...]" >&2
  exit 2
fi

printf 'Node %s, npm %s\n' "$(node -v)" "$(npm --version)"
npm ci --ignore-scripts --include=dev --no-audit --no-fund
npm run check:design
npm run build:web
npm run check:startup
# CI Linux images ship Chrome. Keep the CLI and migration checks usable on
# minimal Linux installations, and explicitly report missing browser coverage.
if [[ -n ${CHROME_PATH:-} ]] || command -v google-chrome >/dev/null || command -v chromium >/dev/null; then
  export CHROME_PATH="${CHROME_PATH:-$(command -v google-chrome || command -v chromium)}"
  npm run check:browser
else
  echo "Browser check not run. Set CHROME_PATH to Chrome/Chromium and run npm run check:browser." >&2
fi
