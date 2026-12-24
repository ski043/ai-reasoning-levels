// Makes the test files: node tests/media/make.mjs <folder>
// Coded videos show their frame number as 12 black or white fields, and beep
// at every full second, so tests can check timing exactly.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'kerf-media'));
mkdirSync(dir, { recursive: true });

const run = (args) => new Promise((resolve, reject) => {
  const child = spawn('ffmpeg', ['-nostdin', '-y', '-v', 'error', ...args], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  child.on('exit', (code) => (code ? reject(new Error(`${args.at(-1)}: ${err.slice(0, 500)}`)) : resolve()));
});
const make = async (name, args) => {
  const file = path.join(dir, name);
  if (existsSync(file)) return;
  const temp = `tmp-${name}`;
  await run([...args, temp]);
  renameSync(path.join(dir, temp), file);
};

/** Bit i of the frame number is field i, in a band across the middle. */
const coded = (w, h, fps, seconds, extra = '') =>
  `nullsrc=s=${w}x${h}:r=${fps}:d=${seconds},format=yuv420p,geq=lum='if(between(Y,H*0.35,H*0.65),if(gt(mod(floor(N/pow(2,floor(X*12/W))),2),0),235,16),40+100*X/W)':cb=110:cr='100+60*Y/H'${extra}`;
/** Only the first picture is calculated. */
const held = (frames) => `trim=end_frame=1,loop=${frames - 1}:1:0,setpts=N/30/TB`;
const beep = (seconds, tone = 1000) => `aevalsrc='if(lt(mod(t,1),0.05),0.6*sin(2*PI*${tone}*t),0)':s=48000:d=${seconds}`;
const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p'];
const aac = ['-c:a', 'aac', '-b:a', '160k'];

export const FILES = {
  'coded30.mp4': ['-f', 'lavfi', '-i', coded(640, 360, 30, 8), '-f', 'lavfi', '-i', beep(8), ...x264, '-g', '60', ...aac],
  'coded25.mp4': ['-f', 'lavfi', '-i', coded(480, 270, 25, 6), '-f', 'lavfi', '-i', beep(6, 600), ...x264, ...aac],
  'coded60.mp4': ['-f', 'lavfi', '-i', coded(480, 270, 60, 5), ...x264],
  'coded2997.mov': ['-f', 'lavfi', '-i', coded(480, 270, '30000/1001', 6), '-f', 'lavfi', '-i', beep(6), ...x264, '-c:a', 'pcm_s16le'],
  'landscape.mp4': ['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=12', '-f', 'lavfi', '-i', 'sine=f=330:d=12:b=2,volume=0.7', ...x264, ...aac],
  'silent60.mp4': ['-f', 'lavfi', '-i', 'testsrc=s=1280x720:r=60:d=6', ...x264],
  'bars.mp4': ['-f', 'lavfi', '-i', 'smptehdbars=s=1280x720:r=30:d=4', '-vf', 'scale=in_color_matrix=bt709:out_color_matrix=bt709:out_range=tv,format=yuv420p', ...x264, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
  'bars.png': ['-f', 'lavfi', '-i', 'smptehdbars=s=1280x720', '-vf', 'scale=in_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=rgb24', '-frames:v', '1'],
  // Its colours tell which part of it is seen: red grows to the right and green to the bottom.
  'map.mp4': ['-f', 'lavfi', '-i', `nullsrc=s=1280x720:r=30,format=gbrp,geq=r='255*(X+0.5)/W':g='255*(Y+0.5)/H':b=90,${held(240)},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`, ...x264, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
  // Lines that are only seen in full size.
  'lines.mp4': ['-f', 'lavfi', '-i', `nullsrc=s=3840x2160:r=30,format=yuv420p,geq=lum='if(lt(mod(X,4),2),235,16)':cb=128:cr=128,${held(120)}`, ...x264, '-g', '60'],
  'uhd.mp4': ['-f', 'lavfi', '-i', 'testsrc2=s=3840x2160:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=220:d=4', ...x264, ...aac],
  'square.webm': ['-f', 'lavfi', '-i', 'testsrc2=s=600x600:r=24:d=4', '-f', 'lavfi', '-i', 'sine=f=500:d=4', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus'],
  'alpha.webm': ['-f', 'lavfi', '-i', "color=c=red:s=400x400:r=30:d=3,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lt(hypot(X-W/2,Y-H/2),150),255,0)'", '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0'],
  'old.avi': ['-f', 'lavfi', '-i', 'testsrc2=s=720x576:r=25:d=4', '-f', 'lavfi', '-i', 'sine=f=700:d=4', '-c:v', 'mpeg4', '-q:v', '4', '-c:a', 'libmp3lame'],
  'broadcast.ts': ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=50:d=5', '-f', 'lavfi', '-i', 'sine=f=440:d=5', ...x264, '-g', '100', ...aac],
  'anamorphic.mkv': ['-f', 'lavfi', '-i', 'testsrc2=s=720x576:r=25:d=3,setsar=64/45', ...x264],
  'hlg.mov': ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=3,format=yuv420p10le', '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-x265-params', 'log-level=none:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc'],
  'music.mp3': ['-f', 'lavfi', '-i', "aevalsrc='0.35*sin(2*PI*220*t)*exp(-6*mod(t,0.5))+0.25*sin(2*PI*110*t)|0.35*sin(2*PI*330*t)*exp(-6*mod(t,0.5))+0.25*sin(2*PI*110*t)':s=44100:d=20", '-c:a', 'libmp3lame', '-b:a', '192k'],
  'beeps.wav': ['-f', 'lavfi', '-i', beep(10), '-c:a', 'pcm_s16le'],
  'mono.m4a': ['-f', 'lavfi', '-i', 'sine=f=440:d=5:r=44100', '-ac', '1', ...aac],
  'song.flac': ['-f', 'lavfi', '-i', 'sine=f=523:d=6', '-ac', '2'],
  'talk.ogg': ['-f', 'lavfi', '-i', 'sine=f=300:d=5', '-c:a', 'libopus'],
  'photo.jpg': ['-f', 'lavfi', '-i', 'testsrc2=s=4000x3000:r=1:d=1', '-frames:v', '1', '-q:v', '3'],
  'logo.png': ['-f', 'lavfi', '-i', "color=c=blue:s=500x300,format=rgba,geq=r=255:g=180:b=40:a='if(lt(hypot(X-W/2,Y-H/2),120),255,0)'", '-frames:v', '1'],
  'picture.png': ['-f', 'lavfi', '-i', 'testsrc=s=800x500', '-frames:v', '1'],
  'moving.gif': ['-f', 'lavfi', '-i', 'testsrc=s=320x240:r=10:d=3'],
  'still.gif': ['-f', 'lavfi', '-i', 'testsrc=s=320x240', '-frames:v', '1'],
  'tiny.mp4': ['-f', 'lavfi', '-i', 'testsrc=s=64x48:r=10:d=1', ...x264],
};

/** A still scene with the kind of detail real pictures have, as a PPM image. */
function scene(w, h) {
  let seed = 7;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pixels = new Float32Array(w * h * 3).fill(110);
  for (let size = 256; size >= 4; size /= 2) {
    const columns = Math.ceil(w / size) + 2;
    const grid = Float32Array.from({ length: columns * (Math.ceil(h / size) + 2) * 3 }, () => (random() - 0.5) * 11 * size ** 0.3);
    const soft = (v) => v * v * (3 - 2 * v);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      const [u, v] = [soft((x / size) % 1), soft((y / size) % 1)];
      const i = (Math.floor(y / size) * columns + Math.floor(x / size)) * 3 + c;
      const down = columns * 3;
      pixels[(y * w + x) * 3 + c] += (grid[i] * (1 - u) + grid[i + 3] * u) * (1 - v) + (grid[i + down] * (1 - u) + grid[i + down + 3] * u) * v;
    }
  }
  for (let n = 0; n < 70; n++) {
    const [cx, cy, rx, ry, turn] = [random() * w, random() * h, (0.02 + random() * 0.06) * h, (0.02 + random() * 0.08) * h, random() * 3];
    const color = [random() * 220 + 20, random() * 220 + 20, random() * 220 + 20];
    for (let y = Math.max(0, Math.floor(cy - h * 0.15)); y < Math.min(h, cy + h * 0.15); y++) for (let x = Math.max(0, Math.floor(cx - h * 0.15)); x < Math.min(w, cx + h * 0.15); x++) {
      const [dx, dy] = [x - cx, y - cy];
      const cover = 0.85 * Math.min(1, Math.max(0, 0.5 - Math.max(Math.abs(Math.cos(turn) * dx + Math.sin(turn) * dy) - rx, Math.abs(Math.cos(turn) * dy - Math.sin(turn) * dx) - ry)));
      if (cover > 0) for (let c = 0; c < 3; c++) pixels[(y * w + x) * 3 + c] += (color[c] - pixels[(y * w + x) * 3 + c]) * cover;
    }
  }
  return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.from(Uint8ClampedArray.from(pixels))]);
}

/** Films a picture by hand: a slow pan, and a shake that moves, turns and zooms. */
function filmed(fps, seconds) {
  const wave = (hertz, start, size) => `${size}*sin(${(2 * Math.PI * hertz).toFixed(4)}*on/${fps}+${start})`;
  const x = `(W/2+H*(0.04*(on/${fps}-${seconds / 2})+${wave(0.9, 0.3, 0.012)}+${wave(2.3, 1.1, 0.008)}+${wave(5.2, 2.2, 0.004)}))`;
  const y = `(H/2+H*(${wave(1.1, 2, 0.013)}+${wave(2.9, 0.4, 0.007)}+${wave(6.1, 1.2, 0.003)}))`;
  const turn = `(${wave(0.8, 0.9, 0.01)}+${wave(2.1, 2.8, 0.005)})`;
  const part = `(0.6*(1+${wave(0.7, 0.2, 0.006)}))`;
  const corner = (i, a, b) => [`x${i}='${x}+(${a}*W/2*cos(${turn})-(${b})*H/2*sin(${turn}))*${part}'`, `y${i}='${y}+(${a}*W/2*sin(${turn})+(${b})*H/2*cos(${turn}))*${part}'`];
  return `format=yuv444p,perspective=${[corner(0, -1, -1), corner(1, 1, -1), corner(2, -1, 1), corner(3, 1, 1)].flat().join(':')}:interpolation=cubic:sense=source:eval=frame`;
}

/** An orange card with dark signs on it. Nothing else in the scene has this colour. */
function card(w, h) {
  const pixels = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [u, v] = [x / w, y / h];
    const sign = Math.hypot(u - 0.3, (v - 0.35) * 0.75) < 0.13 || (Math.abs(u - 0.72) < 0.1 && Math.abs(v - 0.4) < 0.22) || (Math.abs(v - 0.8) < 0.06 && u > 0.15 && u < 0.6);
    const shade = 1 - 0.18 * Math.sin(u * 9 + v * 5);
    [235, 120, 25].forEach((c, i) => { pixels[(y * w + x) * 3 + i] = sign ? [120, 45, 5][i] : Math.min(255, c * shade); });
  }
  return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), pixels]);
}

if (process.argv[1] === import.meta.filename) {
  await Promise.all(Object.entries(FILES).map(([name, args]) => make(name, args)));
  // A phone held upright stores a lying picture and a note to turn it.
  await make('phone.mov', ['-display_rotation', '90', '-i', 'landscape.mp4', '-c', 'copy', '-t', '6']);
  await make('variable.mp4', ['-i', 'coded30.mp4', '-vf', "select='not(mod(n,2))+lt(random(1),0.4)'", '-fps_mode', 'vfr', ...x264, ...aac]);
  // Large enough for the video decoder of a graphics chip.
  await make('codedhd.mp4', ['-i', 'coded30.mp4', '-vf', 'scale=1920:1080:flags=neighbor', ...x264, '-g', '60', ...aac]);
  await make('codeduhd.mov', ['-i', 'coded30.mp4', '-t', '4', '-an', '-vf', 'scale=3840:2160:flags=neighbor,format=yuv420p10le', '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-x265-params', 'log-level=none']);
  if (!existsSync(path.join(dir, 'damagedhd.mp4'))) {
    // Some bytes in the middle are wrong, like after an error on a memory card.
    const bytes = readFileSync(path.join(dir, 'codedhd.mp4'));
    for (let i = 0, at = Math.floor(bytes.length * 0.45); i < 3000; i++) bytes[at + i] = (i * 7919 + (i >> 3) * 31) & 255;
    writeFileSync(path.join(dir, 'damagedhd.mp4'), bytes);
  }
  await make('cover.mp3', ['-i', 'music.mp3', '-i', 'picture.png', '-map', '0:a', '-map', '1:v', '-c:a', 'copy', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic']);
  await make('faststart.mp4', ['-i', 'landscape.mp4', '-c', 'copy', '-movflags', '+faststart']);
  if (!existsSync(path.join(dir, 'picture.webp'))) {
    // This ffmpeg cannot write WebP, a browser can.
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    const data = await page.evaluate(async (png) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      return canvas.toDataURL('image/webp', 0.9).split(',')[1];
    }, readFileSync(path.join(dir, 'picture.png')).toString('base64'));
    await browser.close();
    writeFileSync(path.join(dir, 'picture.webp'), Buffer.from(data, 'base64'));
  }
  if (!existsSync(path.join(dir, 'shaky.mp4'))) {
    writeFileSync(path.join(dir, 'scene.ppm'), scene(1280, 720));
    await make('shaky.mp4', ['-loop', '1', '-framerate', '30', '-i', 'scene.ppm', '-t', '10', '-vf', `${filmed(30, 10)},scale=640:360:flags=area`, ...x264]);
  }
  if (!existsSync(path.join(dir, 'card.mp4'))) {
    if (!existsSync(path.join(dir, 'scene.ppm'))) writeFileSync(path.join(dir, 'scene.ppm'), scene(1280, 720));
    writeFileSync(path.join(dir, 'card.ppm'), card(480, 360));
    // Drawn four times as large, so that it can move by parts of a pixel. `cardAt` in tests/lib/card.ts knows its way.
    await make('card.mp4', ['-loop', '1', '-framerate', '30', '-i', 'scene.ppm', '-loop', '1', '-framerate', '30', '-i', 'card.ppm', '-t', '6', '-filter_complex',
      `[0:v]scale=2560:1440,hue=s=0.35,format=yuv444p[back];[1:v]format=yuv444p,scale=w='1440*0.22*(1+n/450)*4/3':h='1440*0.22*(1+n/450)':eval=frame[card];[back][card]overlay=format=yuv444:eval=frame:x='W*(0.24+0.085*t)-w/2':y='H*(0.5+0.17*sin(2*PI*t/4))-h/2',scale=640:360:flags=area`, ...x264]);
  }
  // The same moment, recorded by a camera and by a microphone that was started 2.345 seconds earlier.
  await make('moment.wav', ['-f', 'lavfi', '-i', "aevalsrc='(random(0)*2-1)*0.5*gt(sin(t*t*1.7+3*sin(t*2.3)),0.2)*(0.4+0.6*abs(sin(t*3.1)))':s=48000:d=30"]);
  await make('camera.mp4', ['-f', 'lavfi', '-i', coded(640, 360, 30, 15), '-ss', '5', '-t', '15', '-i', 'moment.wav', '-af', 'lowpass=f=4000,volume=0.3,aecho=0.8:0.5:31:0.3', ...x264, ...aac]);
  await make('recorder.m4a', ['-ss', '2.655', '-i', 'moment.wav', ...aac]);
  // Two more cameras: one was turned on 3 seconds after the first, the other one 3 seconds before it.
  await make('camera2.mp4', ['-f', 'lavfi', '-i', coded(480, 270, 25, 10, ',hue=h=120'), '-ss', '8', '-t', '10', '-i', 'moment.wav', '-af', 'highpass=f=200,volume=0.5', ...x264, ...aac]);
  await make('camera3.mp4', ['-f', 'lavfi', '-i', coded(640, 360, 30, 12, ',hue=h=230'), '-ss', '2', '-t', '12', '-i', 'moment.wav', '-af', 'lowpass=f=2500,volume=0.25', ...x264, ...aac]);
  // Only macOS can speak and write phone photos without extra tools.
  if (process.platform === 'darwin' && !existsSync(path.join(dir, 'speech.mp4'))) {
    const text = 'Hello and welcome to my workshop. Today we, um, build a small wooden box. [[slnc 1800]] First we cut the wood. Then we glue the parts together.';
    await new Promise((resolve) => spawn('say', ['-v', 'Daniel', '-o', 'speech.aiff', text], { cwd: dir, stdio: 'ignore' }).on('exit', resolve));
    if (existsSync(path.join(dir, 'speech.aiff'))) await make('speech.mp4', ['-f', 'lavfi', '-i', coded(640, 360, 30, 30), '-i', 'speech.aiff', '-shortest', ...x264, '-ar', '48000', ...aac]);
  }
  if (process.platform === 'darwin' && !existsSync(path.join(dir, 'iphone.heic'))) {
    await new Promise((resolve) => spawn('sips', ['-s', 'format', 'heic', 'photo.jpg', '--out', 'iphone.heic'], { cwd: dir, stdio: 'ignore' }).on('exit', resolve));
  }
  if (!existsSync(path.join(dir, 'turned.jpg'))) {
    // EXIF orientation 6: turn right to view.
    const jpeg = readFileSync(path.join(dir, 'photo.jpg'));
    const exif = Buffer.from('ffe1002245786966000049492a000800000001001201030001000000060000000000000000', 'hex');
    exif.writeUInt16BE(exif.length - 2, 2);
    writeFileSync(path.join(dir, 'turned.jpg'), Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]));
  }
  const cut = (from, to, share) => {
    if (existsSync(path.join(dir, to))) return;
    copyFileSync(path.join(dir, from), path.join(dir, to));
    truncateSync(path.join(dir, to), Math.floor(statSync(path.join(dir, to)).size * share));
  };
  cut('landscape.mp4', 'broken-noindex.mp4', 0.6);
  cut('faststart.mp4', 'broken-tail.mp4', 0.5);
  writeFileSync(path.join(dir, 'broken-noise.mp4'), Buffer.from(Array.from({ length: 200000 }, (_, i) => (i * 7919 + (i >> 3) * 31) & 255)));
  writeFileSync(path.join(dir, 'notes.txt'), 'Just some words.\n'.repeat(50));
  writeFileSync(path.join(dir, 'words.srt'), '1\n00:00:00,000 --> 00:00:02,000\nHello\n');
  writeFileSync(path.join(dir, 'list.m3u8'), '#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:5,\nlandscape.mp4\n#EXT-X-ENDLIST\n');
  writeFileSync(path.join(dir, 'empty.mp4'), '');
  console.log(`Test files are in ${dir}`);
}
