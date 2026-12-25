#!/bin/bash
# rooms-again.sh <out folder> <NN>...  Repeats the booking test on the built homepage copies, six at a time.
P=$(cd "$(dirname "$0")/.." && pwd); export P O=$1; shift; mkdir -p "$O"
one() { node "$P/tests/guest-test.mjs" "$P/homepage/rooms/room-$1" "286$1" > "$O/$1.json" 2> "$O/$1.err"; echo "$1 $(jq -r '"\(.passed)/\(.total)"' "$O/$1.json" 2>/dev/null || echo FAILED)"; }
export -f one; printf '%s\n' "$@" | xargs -n1 -P6 bash -c 'one "$0"'
