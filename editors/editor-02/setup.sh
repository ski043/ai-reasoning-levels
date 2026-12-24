#!/bin/sh
# Installs and builds everything inside this folder.
set -e
cd "$(dirname "$0")"
export npm_config_cache="$PWD/.cache/npm" npm_config_update_notifier=false
npm ci --no-audit --no-fund
npm run build
