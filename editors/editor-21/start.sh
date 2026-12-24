#!/bin/sh
# Starts the app on $PORT (default 3000) with data in $DATA_DIR (default ./data).
# `exec` replaces the shell, so stopping this script stops the server.
if [ -n "$DATA_DIR" ]; then
  case "$DATA_DIR" in
    /*) ;;
    *) DATA_DIR="$PWD/$DATA_DIR" ;;
  esac
  export DATA_DIR
fi
cd "$(dirname "$0")" || exit 1
exec node server/main.ts
