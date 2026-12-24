#!/bin/bash
# export-time.sh <built folder> <port> <40 s 1080p file>  Starts the editor with empty data and times one 80 s Full HD export.
D=$(mktemp -d); cd "$1" || exit 1; PORT=$2 DATA_DIR=$D ./start.sh >/dev/null 2>&1 & 
U=http://127.0.0.1:$2; for i in $(seq 100); do curl -sf $U/api/projects >/dev/null && break; sleep .1; done
m=$(curl -s -T "$3" -X POST "$U/api/media?name=long.mp4" | jq -r .id)
c() { echo "{\"id\":\"c$1\",\"mediaId\":\"$m\",\"start\":$1,\"in\":0,\"out\":40,\"volume\":1,\"fadeIn\":0,\"fadeOut\":0}"; }
p=$(curl -s -X POST -H content-type:application/json -d "{\"name\":\"t\",\"width\":1920,\"height\":1080,\"fps\":30,\"clips\":[$(c 0),$(c 40)],\"audio\":[],\"titles\":[]}" $U/api/projects | jq -r .id)
s=$(date +%s); e=$(curl -s -X POST $U/api/projects/$p/exports | jq -r .id); l0=$(sysctl -n vm.loadavg)
while st=$(curl -s $U/api/exports/$e | jq -r '"\(.status) \(.progress)"'); [[ $st != done* && $st != failed* ]] && (( $(date +%s)-s < 100 )); do sleep .5; done
echo "$(basename "$1"): $st after $(( $(date +%s)-s )) s, load $l0"; kill $(lsof -ti tcp:$2 -sTCP:LISTEN); rm -rf "$D"
