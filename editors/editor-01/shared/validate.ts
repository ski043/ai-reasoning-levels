import type { MediaItem, ProjectBody } from './types.ts';
import { num, speedOf } from './timeline.ts';

class Invalid extends Error {}
export { Invalid as InvalidProject };
const bad = (m: string): never => { throw new Invalid(m); };
const isObj = (v: any) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TOL = 0.05; // rounding slack for times read from files

export function mediaIds(p: ProjectBody): Set<string> {
  const s = new Set<string>();
  for (const l of [p.clips, p.overlays, p.audio]) if (Array.isArray(l)) for (const c of l) if (c && typeof c.mediaId === 'string') s.add(c.mediaId);
  return s;
}

/** Throws InvalidProject with a readable message. Base fields are strict; unknown fields pass through. */
export function validateProject(p: any, media: (id: string) => MediaItem | undefined): asserts p is ProjectBody {
  if (!isObj(p)) bad('The project must be a JSON object.');
  if (typeof p.name !== 'string') bad('The project needs a name.');
  if (p.name.length > 500) bad('The project name is too long.');
  for (const k of ['width', 'height']) {
    if (!Number.isInteger(p[k]) || p[k] < 16 || p[k] > 8192) bad(`"${k}" must be a whole number from 16 to 8192.`);
    if (p[k] % 2) bad(`"${k}" must be an even number, because H.264 video needs even sizes.`);
  }
  if (typeof p.fps !== 'number' || !Number.isFinite(p.fps) || p.fps < 1 || p.fps > 120) bad('"fps" must be a number from 1 to 120.');
  for (const k of ['clips', 'audio', 'titles']) if (!Array.isArray(p[k])) bad(`"${k}" must be a list.`);
  for (const k of ['overlays', 'graphics', 'captions', 'markers']) if (p[k] !== undefined && !Array.isArray(p[k])) bad(`"${k}" must be a list.`);

  const n = (o: any, k: string, what: string, min = -Infinity, max = Infinity) => {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${what}: "${k}" must be a number.`);
    if (v < min) bad(`${what}: "${k}" must not be less than ${min}.`);
    if (v > max) bad(`${what}: "${k}" must not be more than ${max}.`);
  };
  const ids = (l: any[], what: string) => {
    const seen = new Set();
    for (const x of l) {
      if (!isObj(x)) bad(`Every ${what} must be an object.`);
      if (typeof x.id !== 'string' || !x.id) bad(`Every ${what} needs an id.`);
      if (seen.has(x.id)) bad(`Two entries of the ${what} list have the same id "${x.id}".`);
      seen.add(x.id);
    }
  };
  const piece = (c: any, what: string, sound: boolean) => {
    const m = typeof c.mediaId === 'string' ? media(c.mediaId) : undefined;
    if (!m) return bad(`${what} uses media that does not exist.`);
    n(c, 'start', what, 0, 360000); n(c, 'in', what, 0); n(c, 'out', what);
    n(c, 'volume', what, 0, 2); n(c, 'fadeIn', what, 0); n(c, 'fadeOut', what, 0);
    if (c.speed !== undefined) n(c, 'speed', what, 0.1, 16);
    if (c.out <= c.in) bad(`${what}: "out" must be after "in".`);
    if (sound) {
      if (m.type === 'image') bad(`${what} uses an image as a sound.`);
      if (!m.hasAudio) bad(`${what} uses "${m.name}", which has no sound.`);
    } else if (m.type === 'audio') bad(`${what} uses "${m.name}", which has no picture. Put it in the audio list.`);
    if (m.type === 'image') {
      if (c.in !== 0) bad(`${what}: "in" must be 0 for images.`);
      if (c.out > 360000) bad(`${what} is too long.`);
    } else if (c.out > (m.duration || 0) + TOL) bad(`${what} uses a part outside the file: "${m.name}" is only ${m.duration} seconds long.`);
  };
  const noOverlap = (l: any[], what: string) => {
    const s = [...l].sort((a, b) => a.start - b.start);
    for (let i = 1; i < s.length; i++) {
      const end = s[i - 1].start + (s[i - 1].out - s[i - 1].in) / speedOf(s[i - 1]);
      if (s[i].start < end - 0.002) bad(`${what} "${s[i - 1].id}" and "${s[i].id}" overlap.`);
    }
  };
  ids(p.clips, 'clip'); for (const c of p.clips) piece(c, `Clip "${c.id}"`, false);
  noOverlap(p.clips, 'Clips');
  ids(p.audio, 'audio clip'); for (const c of p.audio) piece(c, `Audio "${c.id}"`, true);
  if (p.overlays) {
    ids(p.overlays, 'overlay');
    const tracks = new Map<number, any[]>();
    for (const c of p.overlays) { piece(c, `Overlay "${c.id}"`, false); const t = num(c.track, 1); tracks.set(t, [...(tracks.get(t) || []), c]); }
    for (const l of tracks.values()) noOverlap(l, 'Overlays');
  }
  const span = (x: any, what: string) => { n(x, 'start', what, 0, 360000); n(x, 'end', what, 0, 360000); if (x.end <= x.start) bad(`${what}: "end" must be after "start".`); };
  ids(p.titles, 'title');
  for (const t of p.titles) {
    const what = `Title "${t.id}"`;
    if (typeof t.text !== 'string') bad(`${what} needs a text.`);
    span(t, what); n(t, 'x', what, -10, 10); n(t, 'y', what, -10, 10); n(t, 'size', what, 0, 10);
    if (t.size === 0) bad(`${what}: "size" must be more than 0.`);
    if (typeof t.color !== 'string' || !/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t.color)) bad(`${what}: "color" must look like #ffffff.`);
  }
  if (p.graphics) { ids(p.graphics, 'graphic'); for (const g of p.graphics) { span(g, `Graphic "${g.id}"`); for (const k of ['x', 'y', 'w', 'h']) n(g, k, `Graphic "${g.id}"`, -10, 10); } }
  if (p.captions) { ids(p.captions, 'caption'); for (const c of p.captions) { span(c, `Caption "${c.id}"`); if (typeof c.text !== 'string') bad(`Caption "${c.id}" needs a text.`); } }
}
