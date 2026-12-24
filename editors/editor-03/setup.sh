#!/bin/bash
# Installs all packages into this folder and builds the editor.
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js 24 or newer is needed."; exit 1; }
for t in ffmpeg ffprobe; do command -v $t >/dev/null || { echo "$t is needed on the PATH."; exit 1; }; done
# npm's own cache stays in this folder too, so nothing outside is needed or changed.
export npm_config_cache="$PWD/.npm-cache"
npm ci --include=dev --no-audit --no-fund
npm run build
rm -rf .npm-cache
echo "Ready. Start the editor with ./start.sh"
