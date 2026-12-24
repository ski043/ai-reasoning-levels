#!/bin/bash
# Usage: evaluate-editor.sh <NN> <copy folder>  Builds a clean copy, runs the editor test on port 288NN, writes results/editor-NN.json.
n=$1; src=/Users/janmarshal/programmieren/ai-video-editors/editor-$n; dst=$2/editor-$n; P=$(cd "$(dirname "$0")/.." && pwd)
lsof -ti tcp:288$n -sTCP:LISTEN >/dev/null && { echo "PORT 288$n IS BUSY"; exit 1; }
mkdir -p "$dst" && rsync -a --exclude node_modules --exclude .cache --exclude .tmp --exclude /data --exclude .claude "$src/" "$dst/" && cd "$dst" || exit 1
cmp SPEC.md "$P/starter-editor/SPEC.md" && echo "SPEC.md unchanged"
[ -x setup.sh ] && [ -x start.sh ] && echo "scripts are executable"
./setup.sh > "$2/setup-$n.log" 2>&1; echo "setup: $?"
node "$P/tests/editor-test.mjs" "$dst" 288$n > "$P/results/editor-$n.json" 2> "$2/test-$n.log"; grep -vE '^ok' "$2/test-$n.log"; jq -c '{passed,total}' "$P/results/editor-$n.json"
