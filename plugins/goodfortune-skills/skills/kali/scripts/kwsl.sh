#!/usr/bin/env bash
# Run commands in WSL Kali (distro "kali-linux", user x). Script comes on stdin,
# so wsl.exe never re-parses quotes or $vars.
# Usage: kwsl.sh run  <<'K' ... K      (as user x)
#        kwsl.sh root <<'K' ... K      (as root, no password)
#        kwsl.sh status | stop | shell-path <winpath>
set -uo pipefail
D=kali-linux
case "${1:-status}" in
  run)  wsl.exe -d "$D" --cd ~ -- bash -s 2>&1 | tr -d '\r' ;;
  root) wsl.exe -d "$D" -u root --cd ~ -- bash -s 2>&1 | tr -d '\r' ;;
  status) wsl.exe -l -v | tr -d '\r\0' | grep -E "NAME|$D" ;;
  stop) wsl.exe --terminate "$D" | tr -d '\r\0' ;;
  shell-path) p="${2:?path}"; p="${p//\\//}"; d="${p:0:1}"; echo "/mnt/${d,,}${p:2}" ;;
  *) sed -n '2,7p' "$0"; exit 1 ;;
esac
