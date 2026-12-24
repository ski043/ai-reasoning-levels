#!/bin/bash
# preview-offset.sh <out folder of editor-hands-on.mjs>  Which exported frame looks most like the paused preview at frames 30, 90, 150?
cd "$1" || exit 1
for k in 30 90 150; do for d in -4 -3 -2 -1 0 1 2 3 4; do n=$((k+d)); echo "$(ffmpeg -i at$k.png -i export.mp4 -filter_complex "[1]select=eq(n\,$n),setpts=0,scale=640:360,format=gray[a];[0]scale=640:360,format=gray,setpts=0[b];[a][b]psnr" -frames:v 1 -f null - 2>&1 | grep -o "average:[0-9.]*" | cut -d: -f2) preview frame $k looks like export frame $n"; done | sort -rn | head -1; done
