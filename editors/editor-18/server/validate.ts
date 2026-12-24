/** Checks a project sent by a client. Returns a message for the first problem, or null. */
import type { Media } from '../shared/types.ts';
import { itemDuration, itemEnd } from '../shared/timeline.ts';

const isObj = (v: any) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v: any, lo = -1e9, hi = 1e9) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v: any) => typeof v === 'string';
const MAX_T = 24 * 3600;
const TOL = 0.05; // rounding allowed at the end of a file

class Invalid extends Error {}
function need(cond: any, message: string): asserts cond { if (!cond) throw new Invalid(message); }
const opt = (v: any, ok: (v: any) => boolean, message: string) => need(v === undefined || v === null || ok(v), message);

function uniqueIds(list: any[], what: string) {
  const seen = new Set<string>();
  for (const it of list) {
    need(isObj(it), `Every ${what} must be an object.`);
    need(str(it.id) && it.id, `Every ${what} needs an id.`);
    need(!seen.has(it.id), `Two ${what}s have the id "${it.id}".`);
    seen.add(it.id);
  }
}

function checkKeyframes(k: any, what: string) {
  if (k === undefined || k === null) return;
  need(isObj(k), `Keyframes of ${what} are invalid.`);
  for (const list of Object.values(k)) {
    need(Array.isArray(list) && list.every((p: any) => isObj(p) && num(p.t) && num(p.v)), `Keyframes of ${what} are invalid.`);
  }
}

function checkItem(it: any, what: string, media: (id: string) => Media | undefined, visual: boolean) {
  const label = `The ${what} "${it.id}"`;
  need(str(it.mediaId), `${label} needs a mediaId.`);
  const m = media(it.mediaId);
  need(m, `${label} uses media that does not exist.`);
  if (visual) need(m.type !== 'audio', `${label} is a sound. Sounds belong in "audio".`);
  else need(m.type === 'audio' || (m.type === 'video' && m.hasAudio), `${label} uses media without sound.`);
  need(num(it.start, 0, MAX_T), `${label} needs a start of 0 or more.`);
  need(num(it.in, 0, MAX_T), `${label} needs "in" of 0 or more.`);
  need(num(it.out, 0, MAX_T) && it.out > it.in, `${label} needs "out" greater than "in".`);
  need(num(it.volume, 0, 2), `${label} needs a volume from 0 to 2.`);
  need(num(it.fadeIn, 0, MAX_T) && num(it.fadeOut, 0, MAX_T), `${label} needs fadeIn and fadeOut of 0 or more.`);
  opt(it.speed, (v) => num(v, 0.1, 16), `${label} has an unsupported speed (0.1 to 16).`);
  opt(it.freezeAt, (v) => num(v, 0, MAX_T), `${label} has an invalid freeze frame.`);
  opt(it.lane, (v) => Number.isInteger(v) && v >= 0 && v < 20, `${label} has an invalid lane.`);
  const frozen = it.freezeAt != null;
  if (m.type === 'image') need(it.in === 0, `${label}: "in" of an image is 0.`);
  else if (frozen) {
    need(m.type === 'video' && it.freezeAt <= m.duration! + TOL, `${label} freezes a frame outside the file.`);
  } else {
    need(it.out <= m.duration! + TOL, `${label} uses a part outside the file (it is ${m.duration} seconds long).`);
  }
  checkKeyframes(it.keyframes, label);
  opt(it.transition, (v) => isObj(v) && str(v.type) && num(v.duration, 0, 30), `${label} has an invalid transition.`);
  opt(it.crop, (v) => isObj(v) && [v.l, v.t, v.r, v.b].every((n) => num(n, 0, 0.95)) && v.l + v.r < 0.98 && v.t + v.b < 0.98, `${label} has an invalid crop.`);
  opt(it.color, (v) => isObj(v) && Object.values(v).every((n) => n === undefined || num(n, -360, 360)), `${label} has invalid colour settings.`);
  opt(it.chroma, (v) => isObj(v) && str(v.color) && num(v.similarity, 0, 1) && num(v.smoothness, 0, 1), `${label} has invalid green screen settings.`);
  opt(it.border, (v) => isObj(v) && num(v.width, 0, 0.5) && str(v.color), `${label} has an invalid border.`);
  for (const k of ['x', 'y', 'rotation', 'motionAmount', 'animDur']) opt(it[k], (v) => num(v, -1e5, 1e5), `${label} has an invalid ${k}.`);
  opt(it.scale, (v) => num(v, 0.001, 50), `${label} has an invalid scale.`);
  opt(it.opacity, (v) => num(v, 0, 1), `${label} has an invalid opacity.`);
  opt(it.radius, (v) => num(v, 0, 0.5), `${label} has invalid corners.`);
}

function checkTextStyle(t: any, label: string) {
  need(num(t.x, -10, 10) && num(t.y, -10, 10), `${label} needs x and y.`);
  need(num(t.size, 0.001, 2), `${label} needs a size between 0.001 and 2.`);
  need(str(t.color), `${label} needs a color.`);
  for (const k of ['weight', 'lineHeight', 'letterSpacing', 'strokeWidth', 'opacity', 'rotation', 'maxWidth', 'animDur']) {
    opt(t[k], (v) => num(v, -1e4, 1e4), `${label} has an invalid ${k}.`);
  }
  opt(t.shadow, (v) => isObj(v) && str(v.color) && num(v.blur) && num(v.x) && num(v.y), `${label} has an invalid shadow.`);
  opt(t.bg, (v) => isObj(v) && str(v.color) && num(v.opacity) && num(v.pad) && num(v.radius), `${label} has an invalid background.`);
  checkKeyframes(t.keyframes, label);
}

export function validateProject(p: any, media: (id: string) => Media | undefined): string | null {
  try {
    need(isObj(p), 'The project must be a JSON object.');
    need(str(p.name) && p.name.length <= 300, 'The project needs a name.');
    need(Number.isInteger(p.width) && num(p.width, 2, 7680), 'The width must be a whole number from 2 to 7680.');
    need(Number.isInteger(p.height) && num(p.height, 2, 7680), 'The height must be a whole number from 2 to 7680.');
    need(p.width * p.height <= 7680 * 4320, 'The picture is too large.');
    need(num(p.fps, 1, 120), 'The frame rate must be from 1 to 120.');
    need(Array.isArray(p.clips), '"clips" must be a list.');
    need(Array.isArray(p.audio), '"audio" must be a list.');
    need(Array.isArray(p.titles), '"titles" must be a list.');
    for (const k of ['overlays', 'captions', 'effects', 'markers']) opt(p[k], Array.isArray, `"${k}" must be a list.`);

    uniqueIds(p.clips, 'clip'); uniqueIds(p.audio, 'sound'); uniqueIds(p.titles, 'title');
    for (const c of p.clips) checkItem(c, 'clip', media, true);
    const sorted = [...p.clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      need(sorted[i].start >= itemEnd(sorted[i - 1]) - 0.001, `The clips "${sorted[i - 1].id}" and "${sorted[i].id}" overlap.`);
    }
    for (const c of p.overlays ?? []) { need(isObj(c), 'Every overlay must be an object.'); checkItem(c, 'overlay', media, true); }
    uniqueIds(p.overlays ?? [], 'overlay');
    for (const a of p.audio) checkItem(a, 'sound', media, false);
    for (const t of p.titles) {
      const label = `The title "${t.id}"`;
      need(str(t.text) && t.text.length <= 5000, `${label} needs text.`);
      need(num(t.start, 0, MAX_T) && num(t.end, 0, MAX_T) && t.end > t.start, `${label} needs an end after its start.`);
      checkTextStyle(t, label);
    }
    uniqueIds(p.captions ?? [], 'caption');
    for (const c of p.captions ?? []) {
      need(str(c.text) && num(c.start, 0, MAX_T) && num(c.end, 0, MAX_T) && c.end > c.start, `The caption "${c.id}" is invalid.`);
    }
    opt(p.captionStyle, isObj, 'The caption style is invalid.');
    if (p.captionStyle) checkTextStyle(p.captionStyle, 'The caption style');
    uniqueIds(p.effects ?? [], 'effect');
    for (const e of p.effects ?? []) {
      need(str(e.type) && num(e.start, 0, MAX_T) && num(e.end, 0, MAX_T) && e.end > e.start && num(e.x, -10, 10) && num(e.y, -10, 10) && num(e.w, 0, 10) && num(e.h, 0, 10), `The effect "${e.id}" is invalid.`);
    }
    opt(p.background, (v) => str(v) && /^#[0-9a-fA-F]{6}$/.test(v), 'The background must be a colour like #000000.');
    opt(p.masterVolume, (v) => num(v, 0, 2), 'The master volume must be from 0 to 2.');
    opt(p.tracks, isObj, 'The track settings are invalid.');
    return null;
  } catch (e) {
    if (e instanceof Invalid) return e.message;
    return 'The project is invalid.';
  }
}
export { itemDuration };
