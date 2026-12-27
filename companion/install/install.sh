#!/bin/sh
# Installs the TuffAgent companion on macOS or Linux: downloads the ready-made program,
# checks it, and has it set itself up in the browsers here. In the user's own account only.
#   curl -fsSL <address>/install.sh | sh -s -- <the extension's ID>
# scripts/build-companion.mjs fills in the address and the checksums.
set -eu

from='@FROM@'
sums='@SUMS@'

stop() { echo "$1" >&2; exit 1; }

get() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1" -o "$2"; else wget -qO "$2" "$1"; fi
}

sum() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1
}

# All of it in here, so that half a download does nothing.
main() {
  case "$(uname -s)" in
    Darwin) system=darwin ;;
    Linux) system=linux ;;
    *) stop "There is no companion for $(uname -s)." ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) chip=arm64 ;;
    x86_64 | amd64) chip=amd64 ;;
    *) stop "There is no ready-made companion for $(uname -m)." ;;
  esac
  # A terminal opened with Rosetta says it is on Intel.
  if [ "$system" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then chip=arm64; fi
  file="tuffagent-$system-$chip"
  want=$(echo "$sums" | awk -v f="$file" '$2 == f { print $1 }')
  [ -n "$want" ] || stop "There is no $file in this version."

  # In the home folder, where it will live too: some systems let nothing run from /tmp.
  temp=$(mktemp -d "$HOME/.tuffagent.XXXXXX")
  trap 'rm -rf "$temp"' EXIT
  trap 'exit 1' HUP INT TERM
  echo 'Downloading the TuffAgent companion…'
  get "$from/$file" "$temp/tuffagent" || stop "Couldn’t download $from/$file"
  [ "$(sum "$temp/tuffagent")" = "$want" ] || stop 'The download isn’t what it should be, so nothing was installed. Try again.'
  chmod 755 "$temp/tuffagent"
  if [ -n "${1:-}" ]; then "$temp/tuffagent" install --extension "$1"; else "$temp/tuffagent" install; fi
}

main "$@"
