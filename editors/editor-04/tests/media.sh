#!/bin/bash
# Makes the files the tests use. Usage: media.sh <folder>
set -e
mkdir -p "$1"; cd "$1"
F="ffmpeg -v error -y"
(
# frame n shows its number as grey level: luma = 16 + n*2 (first 100 frames)
$F -f lavfi -i "nullsrc=s=640x360:r=30:d=3.3,geq=lum='16+2*N':cb=128:cr=128" -c:v libx264 -qp 4 -pix_fmt yuv420p count.mp4 &
$F -f lavfi -i "color=red:s=1280x720:r=30:d=4" -f lavfi -i "sine=440:r=48000:d=4" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest red.mp4 &
$F -f lavfi -i "color=0x00ff00:s=640x480:r=25:d=4" -c:v libx264 -pix_fmt yuv420p green-silent.mp4 &
$F -f lavfi -i "testsrc2=s=1920x1080:r=30:d=6" -f lavfi -i "sine=330:r=44100:d=6" -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac test1080.mp4 &
wait
) &
# 1 s of flash and beep every second, to measure sync
$F -f lavfi -i "color=black:s=640x360:r=30:d=6,drawbox=x=0:y=0:w=640:h=360:color=white:t=fill:enable='lt(mod(n,30),2)'" -f lavfi -i "aevalsrc='0.5*sin(2*PI*1000*t)*lt(mod(t,1),0.05)':s=48000:d=6" -c:v libx264 -pix_fmt yuv420p -c:a aac flash.mp4 &
$F -f lavfi -i "color=blue:s=1920x1080:r=30:d=3" -f lavfi -i "sine=220:d=3" -c:v libx264 -pix_fmt yuv420p -c:a aac tmp-rot.mp4 && $F -display_rotation 90 -i tmp-rot.mp4 -c copy phone-rotated.mp4 && rm tmp-rot.mp4 &
# variable frame rate: one long frame, then fast ones
($F -f lavfi -i "color=red:s=640x360:r=1:d=1" -vf "settb=1/1000" -c:v libx264 -pix_fmt yuv420p -f h264 /dev/null
$F -f lavfi -i "color=red:s=640x360:r=30:d=10" -f lavfi -i "color=blue:s=640x360:r=30:d=10" -filter_complex "[0][1]concat=n=2:v=1,select='eq(n,0)+gt(n,300)',settb=1/15360" -fps_mode vfr -c:v libx264 -pix_fmt yuv420p vfr.mp4) &
$F -f lavfi -i "testsrc2=s=1280x720:r=30:d=2" -vf "scale=out_color_matrix=bt2020nc,format=yuv420p10le" -c:v libx265 -preset ultrafast -x265-params "log-level=0:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc" -color_primaries bt2020 -color_trc arib-std-b67 -colorspace bt2020nc -tag:v hvc1 hdr.mov &
$F -f lavfi -i "sine=880:r=44100:d=5" -c:a libmp3lame tone.mp3 &
$F -f lavfi -i "sine=440:r=48000:d=8" -c:a pcm_s16le tone.wav &
$F -f lavfi -i "color=0x3366cc:s=800x600" -frames:v 1 picture.png &
$F -f lavfi -i "color=white:s=400x400,format=rgba,geq=r=255:g=0:b=255:a='255*lt(hypot(X-200,Y-200),150)'" -frames:v 1 alpha.png &
$F -f lavfi -i "testsrc2=s=4032x3024" -frames:v 1 photo.jpg &
$F -f lavfi -i "testsrc2=s=320x240:r=10:d=2" anim.gif &
# one second of sound, one second of silence; a beat of 120 a minute; three scenes; a face-like picture in front of a green screen
$F -f lavfi -i "testsrc2=s=640x360:r=30:d=8" -f lavfi -i "aevalsrc='0.4*sin(2*PI*300*t)*lt(mod(t,2),1)':s=48000:d=8" -c:v libx264 -pix_fmt yuv420p -c:a aac pauses.mp4 &
$F -f lavfi -i "aevalsrc='0.8*sin(2*PI*70*t)*exp(-18*mod(t,0.5))+0.12*sin(2*PI*220*t)':s=44100:d=12" beats.wav &
$F -f lavfi -i "color=0x884422:s=640x360:r=30:d=2" -f lavfi -i "testsrc=s=640x360:r=30:d=2" -f lavfi -i "color=0x2244aa:s=640x360:r=30:d=2" -filter_complex "[0][1][2]concat=n=3:v=1,format=yuv420p" -c:v libx264 scenes.mp4 &
$F -f lavfi -i "color=0x18b04a:s=1280x720:r=30:d=4,drawbox=x=440:y=160:w=400:h=560:color=0xd8a07a:t=fill" -c:v libx264 -pix_fmt yuv420p screen.mp4 &
$F -f lavfi -i "testsrc2=s=641x361:r=24000/1001:d=2" -c:v libvpx-vp9 -cpu-used 8 odd.webm &
wait
python3 - <<'P'
d=open('test1080.mp4','rb').read()
open('truncated.mp4','wb').write(d[:len(d)//2])              # the index is at the end, so nothing is left
open('garbage.mp4','wb').write(bytes((i*7919)%251 for i in range(50000)))
open('text.mp4','w').write('This is not a video.\n'*50)
open('empty.mp4','wb')
d=open('photo.jpg','rb').read()
exif=b'Exif\0\0'+b'MM\0*\0\0\0\x08'+b'\0\x01'+b'\x01\x12\0\x03\0\0\0\x01\0\x06\0\0'+b'\0\0\0\0'
open('photo-turned.jpg','wb').write(d[:2]+b'\xff\xe1'+(len(exif)+2).to_bytes(2,'big')+exif+d[2:])
open('logo.svg','w').write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50" fill="#0a0"/></svg>')
P
$F -i test1080.mp4 -c copy -movflags +faststart fast.mp4
python3 -c "
d=open('fast.mp4','rb').read(); open('truncated-usable.mp4','wb').write(d[:len(d)//2])"
rm fast.mp4
# Frame n shows n as a bar code (ten bars, black or white), with a beep at every full second. In many kinds of files.
$F -f lavfi -i "nullsrc=s=640x360:r=30:d=9,geq=lum='16+219*mod(floor(N/pow(2\\,floor(X/64)))\\,2)':cb=128:cr=128" -f lavfi -i "aevalsrc='0.5*sin(2*PI*1000*t)*lt(mod(t,1),0.05)':s=48000:d=9" -c:v libx264 -qp 6 -g 250 -bf 3 -pix_fmt yuv420p -c:a aac code.mp4
M="-c:v mpeg2video -q:v 2 -g 15 -bf 2 -pix_fmt yuv420p"
$F -i code.mp4 -c copy code.ts &
$F -i code.mp4 -c:v copy -c:a ac3 -mpegts_m2ts_mode 1 code.mts &
$F -i code.mp4 $M -c:a mp2 code.mpg &
$F -i code.mp4 $M -c:a ac3 -f vob code.vob &
$F -i code.mp4 $M -c:a pcm_s16le code.mxf &
$F -i code.mp4 -c:v mpeg4 -q:v 1 -bf 2 -g 250 -c:a libmp3lame code.avi &
$F -i code.mp4 -itsoffset 0.5 -i code.mp4 -map 0:v -map 1:a -c copy late-sound.ts &
wait
# speech, where the computer can speak
if command -v say >/dev/null; then
  say -o talk.aiff "Hello and welcome to my channel. Today we are going to build a small wooden boat." && $F -f lavfi -i "color=0x335577:s=640x360:r=30" -i talk.aiff -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest talk.mp4 && rm talk.aiff
fi
printf 'TITLE "Swap"\nLUT_3D_SIZE 2\n0 0 0\n0 0 1\n0 1 0\n0 1 1\n1 0 0\n1 0 1\n1 1 0\n1 1 1\n' > swap.cube
