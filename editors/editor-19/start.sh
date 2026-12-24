#!/bin/sh
# Starts the app on $PORT (default 3000) with data in $DATA_DIR (default ./data).
cd "$(dirname "$0")" || exit 1
export DATA_DIR="${DATA_DIR:-./data}"
case "$DATA_DIR" in /*) ;; *) DATA_DIR="$OLDPWD/${DATA_DIR#./}" ;; esac
export DATA_DIR
exec node --disable-warning=ExperimentalWarning server/main.ts
