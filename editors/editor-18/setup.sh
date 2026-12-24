#!/bin/sh
# Installs everything inside this folder and builds the editor.
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js 24 or newer is needed."; exit 1; }
node -e 'if (+process.versions.node.split(".")[0] < 24) { console.error("Node.js 24 or newer is needed."); process.exit(1) }'
# A cache inside this folder: nothing is written elsewhere, and a damaged ~/.npm cannot get in the way.
npm ci --no-audit --no-fund --cache ./.npm-cache
npm run build
