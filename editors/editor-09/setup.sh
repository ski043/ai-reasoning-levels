#!/bin/sh
set -eu
cd "$(dirname "$0")"
npm install --include=dev --no-fund --no-audit
npm run build
node server/studio.js
