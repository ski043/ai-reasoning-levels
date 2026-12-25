#!/bin/sh
# Installs everything and builds the web app. Safe to run again.
# Needs Node 23.6 or newer (with npm), ffmpeg and ffprobe.
set -e
CDPATH= cd -- "$(dirname -- "$0")"
export npm_config_cache="$PWD/.cache/npm"

for tool in node npm; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Error: $tool is not installed. Install Node 23.6 or newer." >&2; exit 1; }
done
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 23 || (a === 23 && b >= 6) ? 0 : 1)' ||
  { echo "Error: Node $(node -v) is too old. Install Node 23.6 or newer." >&2; exit 1; }
for tool in ffmpeg ffprobe; do
  command -v "$tool" >/dev/null 2>&1 || echo "Warning: $tool was not found on PATH; Reelsmith needs it to run." >&2
done

npm ci --no-audit --no-fund
node scripts/download-models.ts ||
  echo "Warning: the speech model could not be downloaded; automatic captions stay unavailable until setup.sh succeeds again." >&2
npm run build

echo "Setup finished. Start Reelsmith with ./start.sh"
