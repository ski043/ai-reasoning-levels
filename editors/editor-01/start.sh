#!/bin/sh
# DATA_DIR is read relative to the folder you start from, as usual for paths.
DIR="$(cd "$(dirname "$0")" && pwd)"
case "${DATA_DIR:=$DIR/data}" in /*) ;; *) DATA_DIR="$PWD/$DATA_DIR" ;; esac
export DATA_DIR
cd "$DIR"
[ -f dist/index.html ] || { echo "Run ./setup.sh first."; exit 1; }
exec node --disable-warning=ExperimentalWarning server/main.ts
