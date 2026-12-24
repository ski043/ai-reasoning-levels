#!/bin/sh
# DATA_DIR may be relative to where the script is called from.
[ -n "$DATA_DIR" ] && case "$DATA_DIR" in /*) ;; *) DATA_DIR="$PWD/$DATA_DIR"; export DATA_DIR ;; esac
cd "$(dirname "$0")" || exit 1
exec node --disable-warning=ExperimentalWarning server/main.ts
