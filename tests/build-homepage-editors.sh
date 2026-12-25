#!/bin/bash
# build-homepage-editors.sh <NN>...  Fresh copy and setup of finished editors in homepage/editors, four at a time.
P=$(cd "$(dirname "$0")/.." && pwd); export P
one() { n=$1; d=$P/homepage/editors/editor-$n; mkdir -p "$d"
  rsync -a --exclude node_modules --exclude .cache --exclude .npm-cache --exclude .tmp --exclude .work --exclude .git --exclude /data --exclude /dist --exclude .claude --exclude .codex "$P/../ai-video-editors/editor-$n/" "$d/"
  (cd "$d" && ./setup.sh > "$P/homepage/logs/setup-editor-$n.log" 2>&1; echo "editor-$n setup $?"); }
export -f one; printf '%s\n' "$@" | xargs -P 4 -I{} bash -c 'one {}'
