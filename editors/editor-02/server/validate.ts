import type { Media, Project } from '../shared/types.ts';
import { clipEnd } from '../shared/timing.ts';

export class Invalid extends Error {}
const bad = (m: string): never => { throw new Invalid(m); };
const EPS = 0.002;
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Checks a project from outside. Returns the ids of the media it uses. */
export function validateProject(p: any, media: (id: string) => Media | undefined): Set<string> {
  if (!p || typeof p !== 'object' || Array.isArray(p)) bad('The project must be a JSON object.');
  const used = new Set<string>();
  const n = (o: any, k: string, what: string, lo = -1e7, hi = 1e7): number => {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${what}: "${k}" must be a number.`);
    if (v < lo || v > hi) bad(`${what}: "${k}" must be between ${lo} and ${hi}.`);
    return v;
  };
  const opt = (o: any, k: string, what: string, lo: number, hi: number) => { if (o[k] != null) n(o, k, what, lo, hi); };
  if (typeof p.name !== 'string') bad('"name" must be text.');
  if (p.name.length > 1000) bad('"name" is too long.');
  for (const k of ['width', 'height']) {
    n(p, k, 'The project', 16, 8192);
    if (!Number.isInteger(p[k]) || p[k] % 2) bad(`"${k}" must be a whole, even number. MP4 video cannot have odd sizes.`);
  }
  n(p, 'fps', 'The project', 1, 240);
  const list = (k: string, need: boolean): any[] => {
    if (p[k] == null && !need) return [];
    if (!Array.isArray(p[k])) bad(`"${k}" must be a list.`);
    if (p[k].length > 20000) bad(`"${k}" has too many entries.`);
    const ids = new Set();
    for (const it of p[k]) {
      if (!it || typeof it !== 'object' || Array.isArray(it)) bad(`"${k}" may only hold objects.`);
      if (typeof it.id !== 'string' || !it.id) bad(`Every entry in "${k}" needs an "id".`);
      if (ids.has(it.id)) bad(`The id "${it.id}" is used twice in "${k}".`);
      ids.add(it.id);
    }
    return p[k];
  };
  const clip = (c: any, kind: 'clips' | 'audio' | 'overlays') => {
    const w = `${kind} "${c.id}"`;
    if (typeof c.mediaId !== 'string') bad(`${w}: "mediaId" is missing.`);
    const m = media(c.mediaId);
    if (!m) return bad(`${w} uses media that does not exist.`);
    used.add(m.id);
    n(c, 'start', w, 0); n(c, 'in', w, 0); n(c, 'out', w, 0);
    if (c.out <= c.in) bad(`${w}: "out" must be after "in".`);
    if (m.type === 'image') { if (c.in !== 0) bad(`${w}: "in" must be 0 for an image.`); }
    else if (c.out > (m.duration ?? 0) + EPS) bad(`${w} uses a part outside the file, which is ${m.duration} seconds long.`);
    if (kind === 'audio') { if (m.type === 'image' || !m.hasAudio) bad(`${w} uses a file without sound.`); }
    else if (m.type === 'audio') bad(`${w} uses a sound where a video or image is needed.`);
    n(c, 'volume', w, 0, 2); n(c, 'fadeIn', w, 0); n(c, 'fadeOut', w, 0);
    opt(c, 'speed', w, 0.05, 32); opt(c, 'track', w, 0, 10000);
    keys(c, w);
  };
  const keys = (c: any, w: string) => {
    const one = (k: any) => { if (!Array.isArray(k) || k.some((q: any) => !q || !Number.isFinite(q.t) || !Number.isFinite(q.v))) bad(`${w} has damaged keyframes.`); };
    if (c.volumeKeys != null) one(c.volumeKeys);
    if (c.keys != null) { if (typeof c.keys !== 'object') bad(`${w} has damaged keyframes.`); for (const k of Object.values(c.keys)) if (k != null) one(k); }
  };
  const clips = list('clips', true);
  for (const c of clips) clip(c, 'clips');
  const s = [...clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < s.length; i++) if (s[i].start < clipEnd(s[i - 1]) - EPS) bad(`Clips "${s[i - 1].id}" and "${s[i].id}" overlap.`);
  for (const c of list('audio', true)) clip(c, 'audio');
  for (const c of list('overlays', false)) clip(c, 'overlays');
  const span = (t: any, w: string) => { n(t, 'start', w, 0); n(t, 'end', w, 0); if (t.end <= t.start) bad(`${w}: "end" must be after "start".`); };
  for (const t of list('titles', true)) {
    const w = `titles "${t.id}"`;
    if (typeof t.text !== 'string') bad(`${w}: "text" must be text.`);
    if (t.text.length > 20000) bad(`${w}: the text is too long.`);
    span(t, w); n(t, 'x', w, -100, 100); n(t, 'y', w, -100, 100); n(t, 'size', w, 0, 10);
    if (t.size <= 0) bad(`${w}: "size" must be more than 0.`);
    if (typeof t.color !== 'string' || !HEX.test(t.color)) bad(`${w}: "color" must be a colour like #ffffff.`);
    opt(t, 'track', w, 0, 10000); keys(t, w);
  }
  for (const t of list('shapes', false)) {
    const w = `shapes "${t.id}"`;
    span(t, w); for (const k of ['x', 'y', 'w', 'h']) n(t, k, w, -100, 100); if (typeof t.type !== 'string') bad(`${w}: "type" is missing.`); keys(t, w);
  }
  for (const t of list('captions', false)) { const w = `captions "${t.id}"`; span(t, w); if (typeof t.text !== 'string') bad(`${w}: "text" must be text.`); }
  for (const t of list('markers', false)) n(t, 'time', `markers "${t.id}"`, 0);
  for (const k of ['lanes', 'captionStyle']) if (p[k] != null && (typeof p[k] !== 'object' || Array.isArray(p[k]))) bad(`"${k}" must be an object.`);
  if (p.luts != null) for (const l of list('luts', false)) if (typeof l.data !== 'string') bad('A colour table is damaged.');
  opt(p, 'masterVolume', 'The project', 0, 2);
  let end = 0;
  for (const c of [...clips, ...p.audio, ...(p.overlays ?? [])]) end = Math.max(end, clipEnd(c));
  for (const c of [...p.titles, ...(p.shapes ?? []), ...(p.captions ?? [])]) end = Math.max(end, c.end);
  if (end > 86400) bad('A project can be at most 24 hours long.');
  return used;
}
