#!/bin/sh
set -eu
cd "$(dirname "$0")"
npm install --no-audit --no-fund
node_modules/.bin/esbuild app.js --bundle --minify --outfile=public/app.js
cp node_modules/@fontsource/inter/files/inter-latin-*-normal.woff2 public/
node artwork.js
