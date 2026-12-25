#!/bin/bash
# Usage: sync-sources.sh rooms|editors <NN>...   Copies the source code of FINISHED runs into this repository, without installs, builds, data, or temp files.
kind=$1; shift; P=$(cd "$(dirname "$0")/.." && pwd)
case $kind in rooms) src=$P/../ai-hotel-rooms/room- dst=$P/rooms/room-;; editors) src=$P/../ai-video-editors/editor- dst=$P/editors/editor-;; *) exit 1;; esac
for n in "$@"; do mkdir -p "$dst$n"; rsync -a --delete --exclude node_modules --exclude .next --exclude /data --exclude /dist --exclude .cache --exclude .npm-cache --exclude .tmp --exclude .work --exclude tmp --exclude .git --exclude .claude --exclude .codex --exclude .DS_Store --exclude '*.tsbuildinfo' --exclude '.venv' --exclude __pycache__ "$src$n/" "$dst$n/"; done
