#!/bin/bash
# check.sh <NN> <scratch folder> : booking test, then starts the built copy on port 287NN for photos.
n=$1; S=$2; P=$(cd "$(dirname "$0")/.." && pwd)
for p in 286$n 287$n; do lsof -ti tcp:$p -sTCP:LISTEN >/dev/null && { echo "PORT $p IS BUSY, stop"; exit 1; }; done
bash $P/tests/evaluate.sh $n $S/rooms > $S/ev$n.txt 2>&1; head -4 $S/ev$n.txt; sed -n '/failures/,$p' $S/ev$n.txt | head -20
mkdir -p $S/rooms/d$n $P/results/room-$n
(cd $S/rooms/room-$n; PORT=287$n DATA_DIR=$S/rooms/d$n exec npm start) > $S/run$n.log 2>&1 &
sleep 3; for p in $(lsof -ti tcp:287$n -sTCP:LISTEN); do echo "photo server runs in: $(lsof -a -p $p -d cwd -Fn | tail -1)"; done; df -h /System/Volumes/Data | tail -1
