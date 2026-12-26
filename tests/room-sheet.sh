#!/bin/bash
# room-sheet.sh <NN>: one overview picture of a room's photos, saved as results/room-NN-sheet.png
cd "$(dirname "$0")/../results/room-$1" || exit 1; T=$(mktemp -d); i=0
for f in 1-enter 2-look-a 2-look-b 4-lights-off 5-lights-on 6-red-01 6-red-02 6-red-03 6-red-04 6-red-05 7-red-again 8-booking 9-balcony 9-balcony-red 9-balcony-back; do [ -e $f.png ] || continue; i=$((i+1)); cp $f.png $T/$(printf %02d $i).png; done
ffmpeg -v error -y -i $T/%02d.png -vf "scale=800:450,tile=3x$(((i+2)/3)):padding=6" -frames:v 1 ../room-$1-sheet.png; rm -r "$T"
