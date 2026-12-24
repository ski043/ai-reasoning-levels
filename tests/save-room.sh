#!/bin/bash
# save-room.sh <NN> <scratch folder>: stops the photo copy, saves JPEG photos and source, moves the built copy to the homepage
n=$1; cd "$(dirname "$0")/.." || exit 1; p=$(lsof -ti tcp:287$n -sTCP:LISTEN); [ -n "$p" ] && kill $p
mkdir -p photos/room-$n; for f in results/room-$n/*.png; do sips -s format jpeg -s formatOptions 82 "$f" --out "photos/room-$n/$(basename "$f" .png).jpg" >/dev/null; done
bash tests/sync-sources.sh rooms $n; [ -e homepage/rooms/room-$n ] && { echo "homepage/rooms/room-$n already exists"; exit 1; }
rm -rf "$2/rooms/room-$n/data"; mv "$2/rooms/room-$n" homepage/rooms/room-$n; ls -d homepage/rooms/room-$n/.next
