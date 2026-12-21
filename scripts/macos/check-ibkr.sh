#!/bin/zsh -f
# Run the native desktop checks without launching a trading session.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
stage="$(mktemp -d "${TMPDIR:-/tmp}/trading-agent-native.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
typeset -a flags
flags=(-swift-version 5 -parse-as-library -framework AppKit -module-cache-path "$stage/modules")
/usr/bin/swiftc "${flags[@]}" IBKRDesk.swift -o "$stage/IBKRDesk"
/usr/bin/swiftc "${flags[@]}" -D DESK_TEST IBKRDesk.swift IBKRDeskTests.swift -o "$stage/IBKRDeskTests"
"$stage/IBKRDeskTests"
