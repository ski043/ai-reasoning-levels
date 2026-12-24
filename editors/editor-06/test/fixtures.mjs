// Makes the test files in test/.fixtures (skips what exists). `node test/fixtures.mjs`, or import { fixtures }.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, truncateSync, copyFileSync, statSync } from 'node:fs';

import { resolve } from 'node:path';

export const dir = resolve('test/.fixtures') + '/';
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] });
/** 16 blocks across the lower half show the frame number in binary (left = bit 0); the upper half is a moving test picture. */
const barcode = (w, h, r, d) => ['-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:r=${r}:d=${d},format=yuv420p,geq=lum='if(gt(Y,H/2),if(mod(floor(N/pow(2,floor(X*16/W))),2),235,16),lum(X,Y))':cb='if(gt(Y,H/4),128,cb(X,Y))':cr='if(gt(Y,H/4),128,cr(X,Y))'`];
const tone = (f, d, amp = 0.25) => ['-f', 'lavfi', '-i', `aevalsrc=${amp}*sin(2*PI*${f}*t):d=${d}:s=48000`];
const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'];
const tag709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];

const make = {
  'landscape.mp4': (o) => ff(...barcode(1920, 1080, 30, 12), ...tone(440, 12), ...x264, ...tag709, '-g', '60', '-c:a', 'aac', '-ac', '2', '-shortest', o),
  'small25.mp4': (o) => ff(...barcode(640, 360, 25, 8), ...tone(660, 8), ...x264, '-c:a', 'aac', '-ac', '2', o),
  'film23976.mov': (o) => ff(...barcode(1280, 720, '24000/1001', 6), ...tone(330, 6), ...x264, '-c:a', 'aac', '-ac', '1', o),
  'sixty.mp4': (o) => ff(...barcode(1280, 720, 60, 5), ...tone(550, 5), ...x264, '-c:a', 'aac', o),
  'silent.mp4': (o) => ff(...barcode(1280, 720, 30, 5), ...x264, '-an', o),
  'portrait-coded.mp4': (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=6', ...tone(500, 6), '-c:v', 'libx265', '-x265-params', 'log-level=error', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '1', o),
  'phone-portrait.mov': (o) => ff('-display_rotation', '-90', '-i', 'portrait-coded.mp4', '-c', 'copy', o),
  'vfr.mp4': (o) => ff(...barcode(640, 360, 30, 10), ...tone(440, 10), '-vf', "select='not(between(n,60,149))+eq(n,100)*0',settb=1/90000", '-fps_mode', 'vfr', ...x264, '-c:a', 'aac', o),
  'hlg4k.mov': (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=3840x2160:r=30:d=4', ...tone(440, 4), '-vf', 'format=yuv420p10le', '-c:v', 'libx265', '-x265-params', 'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-c:a', 'aac', o),
  'web.webm': (o) => ff(...barcode(854, 480, 30, 5), ...tone(440, 5), '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '1M', '-c:a', 'libopus', o),
  'alpha.webm': (o) => ff('-f', 'lavfi', '-i', "color=red@1:s=400x400:r=30:d=3,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lt(hypot(X-200,Y-200),60+N),255,0)'", '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '1M', '-auto-alt-ref', '0', o),
  'surround.mkv': (o) => ff(...barcode(1280, 720, 30, 4), '-f', 'lavfi', '-i', 'sine=440:d=4:r=48000', '-filter_complex', '[1:a]pan=5.1|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0[a]', '-map', '0:v', '-map', '[a]', ...x264, '-c:a', 'ac3', o),
  'old.avi': (o) => ff('-f', 'lavfi', '-i', 'testsrc=s=720x576:r=25:d=4', ...tone(440, 4), '-c:v', 'mpeg4', '-q:v', '4', '-c:a', 'mp3', o),
  'camera.ts': (o) => ff('-ss', '1', ...barcode(1280, 720, 30, 6), ...tone(440, 6), ...x264, '-c:a', 'aac', '-output_ts_offset', '5', o),
  'late-video.mp4': (o) => ff('-itsoffset', '0.5', ...barcode(640, 360, 30, 4), ...tone(440, 4.5), ...x264, '-c:a', 'aac', o),
  'anim.gif': (o) => ff('-f', 'lavfi', '-i', 'testsrc=s=200x150:r=10:d=2', o),
  'red.mp4': (o) => ff('-f', 'lavfi', '-i', 'color=red:s=1280x720:r=30:d=5', ...tone(300, 5), ...x264, '-c:a', 'aac', o),
  'blue.mp4': (o) => ff('-f', 'lavfi', '-i', 'color=blue:s=1280x720:r=30:d=5', ...tone(900, 5), ...x264, '-c:a', 'aac', o),
  'tone.wav': (o) => ff(...tone(440, 10), '-ac', '2', o),
  'mono.wav': (o) => ff(...tone(440, 6, 0.5), '-ac', '1', o),
  'song.mp3': (o) => { ff('-f', 'lavfi', '-i', 'color=green:s=300x300', '-frames:v', '1', 'cover.jpg'); ff(...tone(220, 20), '-i', 'cover.jpg', '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-c:v', 'copy', '-disposition:v', 'attached_pic', o); },
  'voice.m4a': (o) => ff('-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*180*t)*(0.6+0.4*sin(2*PI*5*t))*lt(mod(t,3),1.8)':d=15:s=44100", '-c:a', 'aac', o),
  'beat.wav': (o) => ff('-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*60*mod(t,0.5))*exp(-12*mod(t,0.5))':d=16:s=48000", o),
  'photo.jpg': (o) => ff('-f', 'lavfi', '-i', 'testsrc2=s=1600x1000', '-frames:v', '1', o),
  'logo.png': (o) => ff('-f', 'lavfi', '-i', "color=orange@1:s=500x300,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(hypot((X-250)/1.6,Y-150),140),255,0)'", '-frames:v', '1', o),
  'pic.webp': (o) => ff('-i', 'photo.jpg', '-frames:v', '1', '-c:v', 'png', 'pic-tmp.png') ?? execFileSync('sips', ['-s', 'format', 'heic', 'pic-tmp.png', '--out', 'pic.heic'], { cwd: dir, stdio: 'ignore' }) ?? ff('-i', 'photo.jpg', '-c:v', 'bmp', 'pic.bmp') ?? copyFileSync(dir + 'pic-tmp.png', o),
  'exif6.jpg': (o) => {
    const d = readFileSync(dir + 'photo.jpg');
    const app = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0', 'latin1')]);
    const len = Buffer.alloc(2); len.writeUInt16BE(app.length + 2);
    writeFileSync(o, Buffer.concat([d.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, app, d.subarray(2)]));
  },
  'garbage.mp4': (o) => { const b = Buffer.alloc(300_000); let s = 7; for (let i = 0; i < b.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = s >> 16; } writeFileSync(o, b); },
  'garbage.mp3': (o) => copyFileSync(dir + 'garbage.mp4', o),
  'notes.txt': (o) => writeFileSync(o, 'Just some text.\nNot a video.\n'.repeat(50)),
  'empty.mp4': (o) => writeFileSync(o, ''),
  'no-index.mp4': (o) => { copyFileSync(dir + 'landscape.mp4', o); truncateSync(o, Math.floor(statSync(o).size * 0.6)); },
  'cut-off.mp4': (o) => { ff('-i', 'landscape.mp4', '-c', 'copy', '-movflags', '+faststart', o); truncateSync(o, Math.floor(statSync(o).size * 0.5)); },
};

export function fixtures(only) {
  mkdirSync(dir, { recursive: true });
  for (const [name, fn] of Object.entries(make)) {
    if (only && !only.includes(name)) continue;
    if (!existsSync(dir + name)) { try { fn(dir + name); } catch (e) { throw new Error(`${name}: ${e.stderr ?? e}`); } }
  }
  return dir;
}
if (process.argv[1]?.endsWith('fixtures.mjs') && import.meta.url.endsWith('fixtures.mjs')) { fixtures(); console.log(dir); }
