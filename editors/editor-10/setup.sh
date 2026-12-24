#!/bin/sh
set -eu
cd "$(dirname "$0")"
npm ci --cache "$PWD/.npm" --no-audit --no-fund --include=dev
npm run build
