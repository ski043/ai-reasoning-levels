#!/bin/sh
set -eu
cd "$(dirname "$0")"
npm install --no-audit --no-fund
./node_modules/.bin/esbuild editor.jsx --bundle --minify --loader:.woff2=file --outfile=public/app.js
