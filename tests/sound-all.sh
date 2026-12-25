#!/bin/bash
# sound-all.sh <clips folder> <out folder> <NN>...  sound-position.py and loudness.py on every homepage editor copy, three at a time, with empty data.
P=$(cd "$(dirname "$0")/.." && pwd); export P FX=$1 O=$2; shift 2; mkdir -p "$O"
one() { n=$1; D=$(mktemp -d); cd "$P/homepage/editors/editor-$n" || exit; PORT=287$n DATA_DIR=$D ./start.sh >/dev/null 2>&1 &
  for i in $(seq 100); do curl -sf "http://127.0.0.1:287$1/api/projects" >/dev/null && break; sleep .1; done
  { python3 "$P/tests/sound-position.py" "http://127.0.0.1:287$1" "$FX"; python3 "$P/tests/loudness.py" "http://127.0.0.1:287$1"; } > "$O/$1.txt" 2>&1
  kill $(lsof -ti "tcp:287$1" -sTCP:LISTEN); sleep 1; rm -rf "$D"; }
export -f one; printf '%s\n' "$@" | xargs -n1 -P3 bash -c 'one "$0"'
