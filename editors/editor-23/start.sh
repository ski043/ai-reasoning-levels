#!/bin/sh
# Starts Reelsmith. Settings: PORT (default 3000), DATA_DIR (default: data in this folder;
# a relative path counts from where you call this script) and HOST (default: this computer
# only; HOST=0.0.0.0 also serves the local network, where anyone who can reach the port can
# use the editor). ALLOWED_HOSTS: extra names, separated by commas, it may be opened by.
set -e
if [ -n "${DATA_DIR:-}" ]; then
  case "$DATA_DIR" in
    /*) ;;
    *) DATA_DIR="$PWD/$DATA_DIR" ;;
  esac
  export DATA_DIR
fi
CDPATH= cd -- "$(dirname -- "$0")"
# exec: signals sent to this script reach the server, so stopping the script stops the app
exec node server/index.ts
