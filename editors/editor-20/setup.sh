#!/usr/bin/env bash
# Installs everything inside this folder and builds the editor. Needs the internet.
set -euo pipefail
cd "$(dirname "$0")"

major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$major" -lt 24 ]; then
  echo "Kerf needs Node.js 24 or newer (found: $(node -v 2>/dev/null || echo none))." >&2
  exit 1
fi
for tool in ffmpeg ffprobe npm; do
  command -v "$tool" >/dev/null || { echo "Kerf needs '$tool' on the PATH." >&2; exit 1; }
done

# Keep npm's download cache inside this folder too.
export npm_config_cache="$PWD/.cache/npm"
npm ci --include=dev --no-audit --no-fund
npm run build

# The speech model for automatic captions (about 210 MB). Everything else works without it.
node scripts/fetch-model.ts || echo "Warning: the speech model could not be downloaded; automatic captions are switched off. Run ./setup.sh again to retry." >&2

echo "Done. Start the editor with ./start.sh"
