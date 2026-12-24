#!/bin/sh
# Installs everything the app needs into this folder and builds it.
set -eu
cd "$(dirname "$0")"

need() {
  command -v "$1" >/dev/null 2>&1 || { echo "Please install $1 first ($2)." >&2; exit 1; }
}
need node "version 22.13 or newer, https://nodejs.org"
need npm "it comes with Node.js"
need ffmpeg "https://ffmpeg.org"
need ffprobe "it comes with ffmpeg"
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)' || {
  echo "Node.js $(node -v) is too old. Version 22.13 or newer is needed." >&2
  exit 1
}

# The model for captions from speech is fetched while everything else is installed.
node scripts/fetch-speech.mjs &
speech=$!
trap 'kill "$speech" 2>/dev/null || true' EXIT

# The download cache stays inside this folder too, and is not needed afterwards.
cache="$PWD/.cache/npm"
echo "Installing packages…"
npm ci --cache "$cache" --no-audit --no-fund --no-update-notifier --loglevel=error
rm -rf "$cache"
rmdir .cache 2>/dev/null || true

echo "Building…"
node scripts/build.mjs

if kill -0 "$speech" 2>/dev/null; then echo "Fetching the speech model (190 MB, at most five minutes)…"; fi
wait "$speech" || echo "Everything else works. Run ./setup.sh again later to add captions from speech."
echo "Done. Start the editor with ./start.sh"
