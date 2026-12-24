#!/bin/sh
set -eu
cd "$(dirname "$0")"
export npm_config_cache="$PWD/.npm-cache"
npm ci --no-audit --no-fund --include=dev
npm run build
