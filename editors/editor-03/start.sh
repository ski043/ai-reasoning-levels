#!/bin/bash
# Starts the editor. PORT (3000) and DATA_DIR (./data) can be set in the environment.
[ -n "$DATA_DIR" ] && case "$DATA_DIR" in /*) ;; *) export DATA_DIR="$PWD/$DATA_DIR";; esac
cd "$(dirname "$0")"
exec node --disable-warning=ExperimentalWarning server/main.ts
