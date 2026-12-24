#!/bin/bash
# Creates the test files used by the test suite. Usage: make-media.sh <folder>
set -e
mkdir -p "$1"; cd "$1"
ff() { ffmpeg -nostdin -v error -y "$@"; }
ff -f lavfi -i testsrc2=s=1920x1080:r=30:d=12 -f lavfi -i sine=440:d=12:r=48000 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac a.mp4
ff -f lavfi -i testsrc=s=1920x1080:r=29.97:d=6 -f lavfi -i sine=880:d=6:r=44100 -c:v libx265 -x265-params log-level=error -tag:v hvc1 -preset ultrafast -pix_fmt yuv420p -c:a aac phone_h.mov
ff -display_rotation 90 -i phone_h.mov -c copy phone.mov
ff -f lavfi -i mandelbrot=s=1280x720:r=60 -t 5 -c:v libx264 -preset veryfast -pix_fmt yuv420p silent60.mp4
ff -f lavfi -i "sine=220:d=20" -ac 2 music.mp3
ff -f lavfi -i "anoisesrc=d=3:a=0.2" voice.wav
ff -f lavfi -i testsrc2=s=3000x2000 -frames:v 1 -update 1 photo.jpg
ff -f lavfi -i "color=red@0.5:s=400x400,format=rgba" -frames:v 1 -update 1 logo.png
ff -f lavfi -i testsrc=s=320x240:r=10:d=2 anim.gif
ff -f lavfi -i testsrc=s=320x240 -frames:v 1 -update 1 still.gif
head -c 400000 a.mp4 > trunc.mp4; echo "hello this is text" > notes.txt; head -c 50000 /dev/urandom > junk.mp4; : > empty.mp4
ff -f lavfi -i testsrc2=s=640x360:r=25:d=4 -c:v libx264 -movflags +faststart fs.mp4; head -c 60000 fs.mp4 > trunc_fs.mp4
ff -f lavfi -i testsrc2=s=1920x1080:r=30:d=4 -vf format=yuv420p10le -c:v libx265 -x265-params log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc -preset ultrafast hdr.mov
ff -f lavfi -i testsrc2=s=720x576:r=25:d=3 -vf setsar=16/11 -c:v mpeg2video -q:v 4 dv.mpg
ff -f lavfi -i testsrc2=s=640x360:r=30:d=6 -vf "select='not(mod(n,3))+lt(n,60)'" -fps_mode vfr vfr.mp4
ff -f lavfi -i "testsrc2=s=400x300:r=30:d=3,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(gt(X,200),255,0)'" -c:v libvpx-vp9 alpha.webm
# black/white switch and a beep every second, for checking cuts and sync
ff -f lavfi -i "color=black:s=640x360:r=30:d=10,drawbox=c=white:t=fill:enable='lt(mod(t,1),0.0999)'" -f lavfi -i "sine=1000:d=10:r=48000,volume='if(lt(mod(t,1),0.1),1,0)':eval=frame:precision=float,asetnsamples=48" -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 192k sync.mp4
