#!/bin/bash
# photo-sheet.sh <out.png> <picture>...  Two-column sheet of same-size screenshots
o=$1; shift; a=(); f=""; v=""; l=""; j=0
for p in "$@"; do a+=(-i "$p"); f+="[$j]scale=1000:582:force_original_aspect_ratio=decrease,pad=1000:590,setsar=1[v$j];"; v+="[v$j]"; l+="$((j%2*1000))_$((j/2*590))|"; j=$((j+1)); done
ffmpeg -v error -y "${a[@]}" -filter_complex "$f${v}xstack=inputs=${j}:layout=${l%|}:fill=black" -frames:v 1 "$o"
