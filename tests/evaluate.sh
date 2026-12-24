#!/bin/bash
# Usage: evaluate.sh <room number> <copy folder>  Builds a clean copy and runs the guest test.
n=$1; src=/Users/janmarshal/programmieren/ai-hotel-rooms/room-$n; dst=$2/room-$n; here=$(cd "$(dirname "$0")/.." && pwd)
rsync -a --exclude node_modules --exclude .next --exclude /data "$src/" "$dst/"; cd "$dst" || exit 1
cmp SPEC.md "$here/starter/SPEC.md" && echo "SPEC.md unchanged"
(npm install --no-audit --no-fund && npm run build) > "$2/build-$n.log" 2>&1; echo "install and build: $?"
node "$here/tests/guest-test.mjs" "$dst" 286$n > "$here/results/room-$n.json"; jq '{passed,total,groups,failures}' "$here/results/room-$n.json"
