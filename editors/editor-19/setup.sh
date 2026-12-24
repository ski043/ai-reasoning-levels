#!/bin/sh
# Installs everything and builds the editor. May use the internet.
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js 24 or newer is required" >&2; exit 1; }
command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null || { echo "ffmpeg and ffprobe must be on the PATH" >&2; exit 1; }
npm ci --no-audit --no-fund
node scripts/setup-assets.ts
npm run build
echo "Done. Start with ./start.sh"
