#!/bin/sh
# Installs and builds everything. Needs Node.js, ffmpeg and an internet connection.
set -eu
cd "$(dirname "$0")"
export npm_config_cache="$PWD/.npm-cache"

echo "Installing packages..."
npm ci --no-audit --no-fund --loglevel=error

echo "Fetching the speech recognition model (for auto captions, about 210 MB)..."
node scripts/fetch-models.mjs || echo "Warning: the speech model could not be downloaded. Everything works except auto captions; run ./setup.sh again later to add it."

echo "Building..."
node scripts/build.mjs
echo "Done. Start the editor with ./start.sh"
