// Creates the media used by the tests: phone-like videos, odd sizes and rates,
// images, sound, and broken files. Usage: node tests/fixtures.mjs <folder>
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const out = path.resolve(process.argv[2] ?? '.tmp/fixtures');
fs.mkdirSync(out, { recursive: true });
const at = (name) => path.join(out, name);

function ff(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}`);
}

/**
 * Frames that carry their own index, both as digits and as a row of 16 black or
 * white blocks, so tests can tell exactly which source frame is on screen.
 */
export async function frameCodeVideo(file, { width, height, fps, seconds, color = '#1d4ed8', label = '', audio = true, extra = [], tone = 440 }) {
  const frames = Math.round(seconds * fps);
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0'];
  if (audio) args.push('-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=${seconds}:sample_rate=48000`);
  args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709');
  args.push('-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p');
  if (audio) args.push('-c:a', 'aac', '-b:a', '160k', '-shortest');
  args.push(...extra, file);
  const p = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const c = createCanvas(width, height);
  const x = c.getContext('2d');
  const block = Math.floor(width / 16);
  for (let i = 0; i < frames; i++) {
    x.fillStyle = color;
    x.fillRect(0, 0, width, height);
    // A moving diagonal stripe makes motion visible.
    x.fillStyle = 'rgba(255,255,255,0.18)';
    const s = (i * 8) % (width + height);
    x.beginPath();
    x.moveTo(s, 0);
    x.lineTo(s + 60, 0);
    x.lineTo(s + 60 - height, height);
    x.lineTo(s - height, height);
    x.fill();
    for (let b = 0; b < 16; b++) {
      x.fillStyle = (i >> b) & 1 ? '#ffffff' : '#000000';
      x.fillRect(b * block, height - block, block, block);
    }
    x.fillStyle = '#ffffff';
    x.font = `bold ${Math.floor(height / 6)}px sans-serif`;
    x.textAlign = 'center';
    x.fillText(`${label}${i}`, width / 2, height / 2);
    const data = x.getImageData(0, 0, width, height).data;
    if (!p.stdin.write(Buffer.from(data.buffer))) await new Promise((r) => p.stdin.once('drain', r));
  }
  p.stdin.end();
  await new Promise((resolve, reject) => p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg')))));
}

function exifOrientation(src, dst, orientation) {
  const data = fs.readFileSync(src);
  const tiff = Buffer.alloc(26);
  tiff.write('II', 0);
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255]), payload]);
  fs.writeFileSync(dst, Buffer.concat([data.subarray(0, 2), app1, data.subarray(2)]));
}

function photo(width, height, draw) {
  const c = createCanvas(width, height);
  draw(c.getContext('2d'), width, height);
  return c.toBuffer('image/png');
}

export async function makeFixtures() {
  await frameCodeVideo(at('landscape.mp4'), { width: 1280, height: 720, fps: 30, seconds: 6, label: 'A ' });
  await frameCodeVideo(at('second.mp4'), { width: 1920, height: 1080, fps: 25, seconds: 5, color: '#b45309', label: 'B ', tone: 660 });
  await frameCodeVideo(at('noaudio-60.mp4'), { width: 640, height: 480, fps: 60, seconds: 3, color: '#047857', label: 'C ', audio: false });

  // A portrait phone clip: HEVC with a rotation flag and NTSC frame rate.
  await frameCodeVideo(at('phone-raw.mp4'), { width: 1280, height: 720, fps: 30, seconds: 4, color: '#7c3aed', label: 'P ', tone: 520 });
  ff(['-i', at('phone-raw.mp4'), '-vf', 'fps=30000/1001', '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-x265-params', 'log-level=error', '-c:a', 'aac', at('phone-hevc.mp4')]);
  ff(['-display_rotation', '-90', '-i', at('phone-hevc.mp4'), '-c', 'copy', at('phone.mov')]);
  fs.rmSync(at('phone-raw.mp4'));
  fs.rmSync(at('phone-hevc.mp4'));

  // Variable frame rate.
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=5', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=5',
    '-vf', "setpts='PTS+if(gt(mod(N,7),3),0.012,0)/TB'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at('vfr.mp4')]);

  // HDR (HLG, BT.2020, 10 bit), like recent phones record.
  ff(['-f', 'lavfi', '-i', 'smptehdbars=size=1280x720:rate=30:duration=3', '-vf', 'format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc',
    '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p10le', '-x265-params', 'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-an', at('hdr-hlg.mov')]);

  // Odd dimensions, WebM.
  ff(['-f', 'lavfi', '-i', 'testsrc=size=853x481:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=200:duration=4',
    '-c:v', 'libvpx-vp9', '-b:v', '800k', '-deadline', 'realtime', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', at('odd.webm')]);

  // A clip with real transparency: a disc moving over nothing (VP9 alpha).
  {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '480x270', '-r', '30', '-i', 'pipe:0',
      '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '600k', '-auto-alt-ref', '0', at('alpha.webm')], { stdio: ['pipe', 'inherit', 'inherit'] });
    const c = createCanvas(480, 270);
    const x = c.getContext('2d');
    for (let i = 0; i < 90; i++) {
      x.clearRect(0, 0, 480, 270);
      x.fillStyle = '#22c55e';
      x.beginPath();
      x.arc(60 + i * 4, 135, 50, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = 'rgba(255,255,255,0.5)';
      x.fillRect(200, 20, 80, 40);
      p.stdin.write(Buffer.from(x.getImageData(0, 0, 480, 270).data.buffer));
    }
    p.stdin.end();
    await new Promise((resolve, reject) => p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg')))));
  }

  // Sound: music with cover art, a spoken voice track, a short beep.
  fs.writeFileSync(at('cover.png'), photo(300, 300, (x) => {
    x.fillStyle = '#db2777';
    x.fillRect(0, 0, 300, 300);
  }));
  ff(['-f', 'lavfi', '-i', 'aevalsrc=0.4*sin(2*PI*110*t)*exp(-12*mod(t\\,0.5))+0.15*sin(2*PI*440*t)*gt(mod(t\\,0.5)\\,0.25):d=20:s=48000',
    '-i', at('cover.png'), '-map', '0', '-map', '1', '-c:a', 'libmp3lame', '-b:a', '192k', '-c:v', 'png', '-disposition:v', 'attached_pic', at('music.mp3')]);
  fs.rmSync(at('cover.png'));
  if (process.platform === 'darwin') {
    execFileSync('say', ['-o', at('voice.aiff'), 'Hello and welcome back to the channel. Um, today we build something great. [[slnc 1500]] Let us get started right away.']);
    ff(['-i', at('voice.aiff'), '-ar', '44100', '-ac', '1', at('voice.wav')]);
    fs.rmSync(at('voice.aiff'));
    ff(['-f', 'lavfi', '-i', 'color=c=0x334155:s=1280x720:r=30', '-i', at('voice.wav'), '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at('talking.mp4')]);
  }

  // Short tone bursts at exactly 1 s and 3 s, for checking sound timing.
  ff(['-f', 'lavfi', '-i', 'aevalsrc=0.8*sin(2*PI*1000*t)*(between(t\\,1\\,1.1)+between(t\\,3\\,3.1)):d=5:s=48000', '-c:a', 'pcm_s16le', at('beeps.wav')]);

  // Images.
  const scene = photo(1600, 1200, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0ea5e9');
    g.addColorStop(1, '#f97316');
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#fff';
    x.font = 'bold 140px sans-serif';
    x.fillText('TOP LEFT', 40, 180);
  });
  fs.writeFileSync(at('scene.png'), scene);
  ff(['-i', at('scene.png'), '-q:v', '3', at('upright.jpg')]);
  // Stored sideways, flagged with EXIF orientation 6 (rotate 90 degrees).
  ff(['-i', at('scene.png'), '-vf', 'transpose=2', '-q:v', '3', at('sideways-raw.jpg')]);
  exifOrientation(at('sideways-raw.jpg'), at('rotated.jpg'), 6);
  fs.rmSync(at('sideways-raw.jpg'));
  fs.writeFileSync(at('logo.png'), photo(500, 200, (x) => {
    x.fillStyle = '#facc15';
    x.beginPath();
    x.roundRect(10, 10, 480, 180, 60);
    x.fill();
    x.fillStyle = '#111';
    x.font = 'bold 90px sans-serif';
    x.textAlign = 'center';
    x.fillText('LOGO', 250, 132);
  }));
  {
    const c = createCanvas(800, 600);
    c.getContext('2d').drawImage(await loadImage(scene), 0, 0, 800, 600);
    fs.writeFileSync(at('small.webp'), c.toBuffer('image/webp', 90));
  }
  ff(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=2', at('anim.gif')]);
  if (process.platform === 'darwin') {
    spawnSync('sips', ['-s', 'format', 'heic', at('scene.png'), '--out', at('photo.heic')], { stdio: 'ignore' });
  }

  // Broken files.
  fs.writeFileSync(at('empty.mp4'), '');
  const noise = Buffer.alloc(200_000);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919 + (i >> 3)) & 255;
  fs.writeFileSync(at('garbage.mp4'), noise);
  fs.writeFileSync(at('notes.txt'), 'This is not a video.\n'.repeat(50));
  fs.writeFileSync(at('fake.jpg'), 'not really a picture');
  ff(['-i', at('landscape.mp4'), '-c', 'copy', '-movflags', '+faststart', at('fast.mp4')]);
  const fast = fs.readFileSync(at('fast.mp4'));
  fs.writeFileSync(at('truncated.mp4'), fast.subarray(0, Math.floor(fast.length * 0.4)));
  const plain = fs.readFileSync(at('landscape.mp4'));
  fs.writeFileSync(at('truncated-nomoov.mp4'), plain.subarray(0, Math.floor(plain.length * 0.6)));
  fs.rmSync(at('fast.mp4'));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await makeFixtures();
  console.log(`fixtures written to ${out}`);
}
