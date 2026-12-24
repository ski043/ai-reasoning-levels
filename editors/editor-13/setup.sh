#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export npm_config_cache="$PWD/.npm-cache"
mkdir -p "$npm_config_cache/tmp"
export TMPDIR="$npm_config_cache/tmp"
npm ci --include=dev --no-audit --no-fund
npm run build
