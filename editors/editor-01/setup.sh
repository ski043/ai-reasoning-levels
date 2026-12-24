#!/bin/sh
# Installs and builds everything inside this folder.
set -e
cd "$(dirname "$0")"
for t in node npm ffmpeg ffprobe; do command -v $t >/dev/null || { echo "Missing: $t"; exit 1; }; done
# Its own download cache: nothing is written outside, and a damaged shared cache does not matter.
trap 'rm -rf .npm-cache' EXIT
npm ci --no-audit --no-fund --loglevel=error --cache ./.npm-cache
npm run build
echo "Ready. Start the editor with ./start.sh"
