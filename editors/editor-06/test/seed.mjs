// Fills a running server with a busy example project: node test/seed.mjs http://localhost:4600  -> prints its address.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const dir = resolve('test/.fixtures/demo') + '/';
mkdirSync(dir, { recursive: true });
const ff = (name, ...a) => { if (!existsSync(dir + name)) execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a, dir + name]); return name; };
const speech = "aevalsrc='0.35*sin(2*PI*(150+20*sin(2*PI*0.7*t))*t)*(0.55+0.45*sin(2*PI*4.3*t))*gt(sin(2*PI*0.23*t)+0.75\\,0)+0.004*random(0)':s=48000";
const x = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac'];
const files = [
  ff('Interview take 3.mp4', '-f', 'lavfi', '-i', 'gradients=s=1920x1080:r=30:d=24:c0=0x1d3b4f:c1=0xd98d5f:c2=0x3c6e63:n=3:speed=0.02', '-f', 'lavfi', '-i', speech + ':d=24', '-shortest', ...x),
  ff('Harbour drone.mp4', '-f', 'lavfi', '-i', 'mandelbrot=s=1920x1080:r=30:start_scale=0.4:end_scale=0.02:end_pts=500:maxiter=400', '-t', '14', '-an', ...x),
  ff('Phone walk.mov', '-f', 'lavfi', '-i', 'gradients=s=1080x1920:r=30:d=10:c0=0x274b2e:c1=0xe6c36a:c2=0x5a85b8:n=3:speed=0.05:type=radial', '-f', 'lavfi', '-i', 'anoisesrc=color=brown:amplitude=0.25:d=10', '-shortest', ...x),
  ff('Theme.mp3', '-f', 'lavfi', '-i', "aevalsrc='0.22*(sin(2*PI*110*t)+0.6*sin(2*PI*165*t)+0.5*sin(2*PI*220*t))*(0.6+0.4*cos(2*PI*0.5*t))+0.5*sin(2*PI*55*mod(t\\,0.5))*exp(-10*mod(t\\,0.5))':d=48:s=44100", '-c:a', 'libmp3lame', '-q:a', '3'),
  ff('Cover photo.jpg', '-f', 'lavfi', '-i', 'gradients=s=2400x1600:c0=0xf2e3c6:c1=0xb3473a:c2=0x2c3e57:n=3:seed=4', '-frames:v', '1'),
];
const call = async (method, path, body) => { const r = await fetch(base + path, { method, body }); const j = await r.json(); if (!r.ok) throw new Error(`${path}: ${j.error}`); return j; };
const ids = [];
for (const f of files) ids.push((await call('POST', `/api/media?name=${encodeURIComponent(f)}`, readFileSync(dir + f))).id);
const [talk, drone, walk, song, photo] = ids;
let n = 0;
const clip = (mediaId, start, a, b, more = {}) => ({ id: `c${++n}`, mediaId, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const cap = (text, start, end) => ({ id: `k${++n}`, text, start, end, x: 0.5, y: 0.86, size: 0.055, color: '#ffffff', caption: true, track: 3, stroke: { color: '#000000', width: 0.12 }, weight: 700 });
const project = {
  name: 'Harbour diary, episode 4', width: 1920, height: 1080, fps: 30,
  clips: [
    clip(talk, 0, 0.5, 6.5, { fadeIn: 0.6 }), clip(drone, 6, 0, 5, { transition: { type: 'dissolve', duration: 0.8 }, look: { id: 'teal-orange', amount: 0.8 } }),
    clip(talk, 11, 7, 12), clip(talk, 16, 12.6, 17.6), clip(walk, 21, 1, 6, { backdrop: { type: 'blur', amount: 0.6 }, volume: 0.6 }), clip(photo, 26, 0, 4, { fadeOut: 1 }),
  ],
  overlays: [
    { ...clip(drone, 12.5, 6, 9), kind: 'media', track: 1, x: 0.78, y: 0.27, scale: 0.36, radius: 0.06, animIn: { type: 'pop', duration: 0.3 } },
    { ...clip(undefined, 17, 0, 3), mediaId: undefined, kind: 'shape', track: 1, x: 0.25, y: 0.4, shape: { type: 'arrow', w: 0.3, h: 0.12, stroke: '#ff6b35', strokeWidth: 0.02 } },
  ],
  titles: [
    { id: 't1', text: 'Harbour diary', start: 0.8, end: 4.5, x: 0.5, y: 0.5, size: 0.13, color: '#ffffff', track: 2, fadeIn: 0.3, fadeOut: 0.4 },
    { id: 't2', text: 'Mia Fischer\nBoat builder', start: 11.5, end: 15, x: 0.2, y: 0.78, size: 0.05, color: '#ffffff', track: 2, align: 'left', box: { color: '#111111', opacity: 0.8, padX: 0.5, padY: 0.3, radius: 0.1, mode: 'block' } },
    cap('We left before sunrise', 1, 3), cap('and the fog was already here', 3, 5.4), cap('Every boat has a story', 11.2, 13.6), cap('this one has three', 13.6, 15.6), cap('Listen to the ropes', 21.4, 24),
  ],
  audio: [
    { ...clip(song, 0, 0, 30, { volume: 0.35, fadeIn: 1, fadeOut: 2.5 }), track: 1 },
    { ...clip(walk, 6.2, 2, 7, { volume: 0.5, fadeIn: 0.4, fadeOut: 0.4 }), track: 2 },
  ],
  markers: [{ id: 'm1', t: 0, name: 'Intro', chapter: true }, { id: 'm2', t: 11, name: 'The boat builder', chapter: true }, { id: 'm3', t: 21, name: 'Old harbour', chapter: true }],
};
const saved = await call('POST', '/api/projects', JSON.stringify(project));
console.log(`${base}/?project=${saved.id}`);
