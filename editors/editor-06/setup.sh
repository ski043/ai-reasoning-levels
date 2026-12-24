#!/usr/bin/env bash
# Installs the packages and builds the app. Everything stays inside this folder.
set -euo pipefail
cd "$(dirname "$0")"

need() { command -v "$1" >/dev/null 2>&1 || { echo "Rushes needs '$1' on the PATH." >&2; exit 1; }; }
need node; need npm; need ffmpeg; need ffprobe
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<13)){console.error("Rushes needs Node 22.13 or newer, found "+process.versions.node);process.exit(1)}'

# Only on Linux: no gigabytes of graphics card drivers for the speech library.
export ONNXRUNTIME_NODE_INSTALL=skip
npm ci --no-audit --no-fund || { echo "The exact versions could not be installed, trying the nearest ones."; npm install --no-audit --no-fund; }
# The speech library brings programs for every kind of computer. The others are 200 MB that nobody needs here.
here="$(node -p 'process.platform + "/" + process.arch')"
for dir in node_modules/onnxruntime-node/bin/napi-v*/*/*; do case "$dir" in */"$here") ;; *) rm -rf "$dir" ;; esac; done
node scripts/build.mjs
# Without the speech model everything but the recognition works, so this may fail. It says so itself.
node scripts/get-speech-model.mjs || true
echo "Ready. Start with ./start.sh"
