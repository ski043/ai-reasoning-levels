// Project validation. Returns a readable message, or null when the project is fine.
import type { MediaInfo, MediaLookup } from './types.ts';
import { itemDuration, speedOf } from './timeline.ts';
import { LOOKS } from './grade.ts';

/** Room for rounding in file durations and timeline positions. */
const SLACK = 0.051;
const OVERLAP = 0.001;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

class Invalid extends Error {}
const need = (ok: boolean, message: string) => {
  if (!ok) throw new Invalid(message);
};

function list(p: any, key: string, required: boolean): any[] {
  const v = p[key];
  if (v === undefined && !required) return [];
  need(Array.isArray(v), `"${key}" must be a list`);
  need(v.length <= 20000, `"${key}" has too many entries`);
  const ids = new Set<string>();
  for (const item of v) {
    need(isObj(item), `Every entry of "${key}" must be an object`);
    need(typeof item.id === 'string' && item.id.length > 0, `Every entry of "${key}" needs an "id"`);
    need(!ids.has(item.id), `"${key}" uses the id "${item.id}" twice`);
    ids.add(item.id);
  }
  return v;
}

function optNum(o: any, key: string, lo: number, hi: number, where: string) {
  if (o[key] === undefined || o[key] === null) return;
  need(isNum(o[key]) && o[key] >= lo && o[key] <= hi, `${where}: "${key}" must be a number from ${lo} to ${hi}`);
}

function visual(o: any, where: string) {
  for (const k of ['x', 'y']) optNum(o, k, -10, 10, where);
  optNum(o, 'scale', 0, 50, where);
  optNum(o, 'rotation', -36000, 36000, where);
  optNum(o, 'opacity', 0, 1, where);
  optNum(o, 'blur', 0, 1, where);
  optNum(o, 'lookAmount', 0, 2, where);
  if (o.look !== undefined) need(typeof o.look === 'string' && Object.hasOwn(LOOKS, o.look), `${where}: unknown look`);
  if (o.crop != null) {
    need(isObj(o.crop), `${where}: "crop" must be an object`);
    for (const k of ['l', 't', 'r', 'b']) need(isNum(o.crop[k]) && o.crop[k] >= 0 && o.crop[k] < 1, `${where}: crop values must be from 0 to 1`);
    need(o.crop.l + o.crop.r < 0.99 && o.crop.t + o.crop.b < 0.99, `${where}: the crop leaves nothing to see`);
  }
  if (o.color != null) {
    need(isObj(o.color), `${where}: "color" must be an object`);
    for (const k of Object.keys(o.color)) need(isNum(o.color[k]) && Math.abs(o.color[k]) <= 4, `${where}: bad colour value "${k}"`);
  }
  if (o.chroma != null) need(isObj(o.chroma) && typeof o.chroma.color === 'string' && isNum(o.chroma.tolerance) && isNum(o.chroma.softness), `${where}: bad green screen settings`);
  if (o.keyframes !== undefined) {
    need(Array.isArray(o.keyframes) && o.keyframes.length <= 1000, `${where}: "keyframes" must be a list`);
    for (const k of o.keyframes) {
      need(isObj(k) && isNum(k.t), `${where}: every keyframe needs a time "t"`);
      for (const key of ['x', 'y', 'scale', 'rotation', 'opacity']) optNum(k, key, -36000, 36000, where);
    }
  }
}

function timed(it: any, where: string, media: MediaLookup, kind: 'clip' | 'audio' | 'overlay') {
  for (const k of ['start', 'in', 'out', 'volume', 'fadeIn', 'fadeOut']) need(isNum(it[k]), `${where}: "${k}" must be a number`);
  need(it.start >= 0 && it.start <= 86400, `${where}: "start" must be on the timeline (0 or later)`);
  need(it.in >= 0, `${where}: "in" cannot be negative`);
  need(it.out > it.in, `${where}: "out" must be after "in"`);
  need(it.volume >= 0 && it.volume <= 2, `${where}: "volume" goes from 0 to 2`);
  need(it.fadeIn >= 0 && it.fadeOut >= 0, `${where}: fades cannot be negative`);
  optNum(it, 'speed', 0.1, 10, where);
  optNum(it, 'pan', -1, 1, where);
  let m: MediaInfo | undefined;
  if (kind !== 'overlay' || (it.kind ?? 'media') === 'media') {
    need(typeof it.mediaId === 'string', `${where}: "mediaId" is missing`);
    m = media(it.mediaId);
    need(!!m, `${where}: the media it uses does not exist`);
    if (kind === 'audio') need(m!.hasAudio, `${where}: "${m!.name}" has no sound`);
    else need(m!.type !== 'audio', `${where}: "${m!.name}" is a sound and has no picture`);
    if (m!.type !== 'image' && m!.duration != null) need(it.out <= m!.duration + SLACK, `${where}: the part used ends after the end of "${m!.name}"`);
    if (m!.type === 'image') need(it.out <= 86400, `${where}: shown for too long`);
  } else need(it.out <= 86400, `${where}: too long`);
  need(itemDuration(it as any) <= 86400 && speedOf(it) > 0, `${where}: too long`);
}

export function validateProject(p: unknown, media: MediaLookup): string | null {
  try {
    need(isObj(p), 'The project must be an object');
    const o = p as Record<string, any>;
    need(typeof o.name === 'string', 'The project needs a "name"');
    need(o.name.length <= 500, 'The name is too long');
    need(Number.isInteger(o.width) && o.width >= 16 && o.width <= 7680, '"width" must be a whole number from 16 to 7680');
    need(Number.isInteger(o.height) && o.height >= 16 && o.height <= 7680, '"height" must be a whole number from 16 to 7680');
    need(o.width * o.height <= 7680 * 4320, 'The picture is too large');
    need(isNum(o.fps) && o.fps >= 1 && o.fps <= 240, '"fps" must be a number from 1 to 240');
    for (const c of list(o, 'clips', true)) {
      const where = `Clip "${c.id}"`;
      timed(c, where, media, 'clip');
      visual(c, where);
      if (c.transition != null) need(isObj(c.transition) && typeof c.transition.type === 'string' && isNum(c.transition.duration) && c.transition.duration >= 0 && c.transition.duration <= 10, `${where}: bad transition`);
      if (c.background !== undefined) need(typeof c.background === 'string', `${where}: bad background`);
    }
    const clips = [...o.clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < clips.length; i++) {
      const prev = clips[i - 1];
      need(clips[i].start >= prev.start + itemDuration(prev) - OVERLAP, `Clips "${prev.id}" and "${clips[i].id}" overlap`);
    }
    for (const a of list(o, 'audio', true)) {
      timed(a, `Sound "${a.id}"`, media, 'audio');
      optNum(a, 'duck', 0, 1, `Sound "${a.id}"`);
    }
    for (const t of list(o, 'titles', true)) {
      const where = `Title "${t.id}"`;
      need(typeof t.text === 'string' && t.text.length <= 5000, `${where}: "text" must be text`);
      for (const k of ['start', 'end', 'x', 'y', 'size']) need(isNum(t[k]), `${where}: "${k}" must be a number`);
      need(typeof t.color === 'string', `${where}: "color" is missing`);
      need(t.start >= 0 && t.end > t.start && t.end <= 86400, `${where}: it must end after it starts`);
      need(t.size > 0 && t.size <= 2, `${where}: "size" must be above 0 and at most 2`);
    }
    for (const v of list(o, 'overlays', false)) {
      const where = `Overlay "${v.id}"`;
      need(v.kind === undefined || ['media', 'rect', 'ellipse', 'arrow', 'blur', 'pixelate'].includes(v.kind), `${where}: unknown kind`);
      timed(v, where, media, 'overlay');
      visual(v, where);
      for (const k of ['w', 'h']) optNum(v, k, 0, 10, where);
      for (const k of ['amount', 'radius', 'shadow']) optNum(v, k, 0, 1, where);
      optNum(v, 'borderWidth', 0, 0.2, where);
    }
    for (const c of list(o, 'captions', false)) {
      need(typeof c.text === 'string' && isNum(c.start) && isNum(c.end) && c.start >= 0 && c.end > c.start && c.end <= 86400, `Caption "${c.id}" is not valid`);
      if (c.words !== undefined) need(Array.isArray(c.words) && c.words.every((w: any) => isObj(w) && isNum(w.s) && isNum(w.e)), `Caption "${c.id}" has bad word timings`);
    }
    if (o.captionStyle !== undefined) {
      need(isObj(o.captionStyle), '"captionStyle" must be an object');
      optNum(o.captionStyle, 'size', 0.005, 0.5, 'Caption style');
      optNum(o.captionStyle, 'y', 0, 1, 'Caption style');
    }
    list(o, 'markers', false);
    optNum(o, 'masterVolume', 0, 2, 'Project');
    return null;
  } catch (e) {
    if (e instanceof Invalid) return e.message;
    return 'The project is not valid';
  }
}

export function usedMedia(p: any): Set<string> {
  const ids = new Set<string>();
  for (const key of ['clips', 'audio', 'overlays']) for (const it of p?.[key] ?? []) if (typeof it?.mediaId === 'string') ids.add(it.mediaId);
  return ids;
}
