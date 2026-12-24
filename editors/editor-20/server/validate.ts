/** Checks a project before it is saved. Messages are meant to be read by people. */
import { bad } from './util.ts';
import { getRecord, type MediaRecord } from './store.ts';
import type { ProjectData } from '../shared/types.ts';

const SLACK = 0.05; // rounding room when comparing with a file's length

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function num(value: unknown, what: string, min = -1e9, max = 1e9): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw bad(`${what} must be a number`);
  if (value < min || value > max) throw bad(`${what} must be between ${min} and ${max}`);
  return value;
}

function optNum(value: unknown, what: string, min?: number, max?: number): void {
  if (value !== undefined && value !== null) num(value, what, min, max);
}

function str(value: unknown, what: string, max = 20000): string {
  if (typeof value !== 'string') throw bad(`${what} must be text`);
  if (value.length > max) throw bad(`${what} is too long`);
  return value;
}

const COLOR = /^(#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+|(rgb|hsl)a?\([\d\s.,%/+-]+\))$/i;
function color(value: unknown, what: string): void {
  if (!COLOR.test(str(value, what, 64))) throw bad(`${what} must be a colour such as #ffffff`);
}

function list(value: unknown, what: string, required: boolean): Record<string, unknown>[] {
  if (value === undefined && !required) return [];
  if (!Array.isArray(value)) throw bad(`"${what}" must be a list`);
  if (value.length > 20000) throw bad(`"${what}" has too many entries`);
  const ids = new Set<string>();
  value.forEach((item, i) => {
    if (!isObject(item)) throw bad(`Entry ${i + 1} of "${what}" must be an object`);
    const id = str(item.id, `The id of an entry in "${what}"`, 200);
    if (!id) throw bad(`Every entry in "${what}" needs an id`);
    if (ids.has(id)) throw bad(`Two entries in "${what}" have the id "${id}"`);
    ids.add(id);
  });
  return value as Record<string, unknown>[];
}

type Lookup = (id: string) => MediaRecord | undefined;

function transformOk(item: Record<string, unknown>, what: string): void {
  const t = item.transform;
  if (t === undefined || t === null) return;
  if (!isObject(t)) throw bad(`${what}: transform must be an object`);
  for (const k of ['x', 'y', 'scale', 'rotation', 'opacity']) optNum(t[k], `${what}: transform ${k}`, -1000, 1000);
  if (t.crop !== undefined && t.crop !== null) {
    if (!isObject(t.crop)) throw bad(`${what}: crop must be an object`);
    for (const k of ['left', 'top', 'right', 'bottom']) num(t.crop[k], `${what}: crop ${k}`, 0, 0.99);
  }
}

function keyframesOk(item: Record<string, unknown>, what: string): void {
  const all = item.keyframes;
  if (all === undefined || all === null) return;
  if (!isObject(all)) throw bad(`${what}: keyframes must be an object`);
  for (const [prop, frames] of Object.entries(all)) {
    if (!Array.isArray(frames)) throw bad(`${what}: keyframes for ${prop} must be a list`);
    let last = -Infinity;
    for (const k of frames) {
      if (!isObject(k)) throw bad(`${what}: keyframes for ${prop} are invalid`);
      const t = num(k.t, `${what}: keyframe time`);
      num(k.v, `${what}: keyframe value`, -1000, 1000);
      if (t < last) throw bad(`${what}: keyframes must be in order of time`);
      last = t;
    }
  }
}

function mediaEntry(item: Record<string, unknown>, what: string, kind: 'visual' | 'sound', media: Lookup): void {
  const mediaId = str(item.mediaId, `${what}: mediaId`, 200);
  const rec = media(mediaId);
  if (!rec) throw bad(`${what} uses media that does not exist`);
  if (kind === 'visual' && rec.type === 'audio') throw bad(`${what}: a sound file cannot be used as a picture`);
  if (kind === 'sound' && (rec.type === 'image' || !rec.info.hasAudio)) throw bad(`${what}: "${rec.name}" has no sound`);
  num(item.start, `${what}: start`, 0, 86400);
  const inn = num(item.in, `${what}: in`, 0, 86400);
  const out = num(item.out, `${what}: out`, 0, 86400);
  if (!(out > inn)) throw bad(`${what}: out must be after in`);
  if (rec.type === 'image') {
    if (inn > 1e-6) throw bad(`${what}: "in" must be 0 for a picture`);
  } else {
    const max = rec.info.maxDuration ?? rec.info.duration ?? 0;
    if (out > max + SLACK) throw bad(`${what} uses a part outside the file "${rec.name}" (it is ${max} seconds long)`);
  }
  num(item.volume, `${what}: volume`, 0, 2);
  num(item.fadeIn, `${what}: fadeIn`, 0, 86400);
  num(item.fadeOut, `${what}: fadeOut`, 0, 86400);
  optNum(item.speed, `${what}: speed`, 0.1, 10);
  optNum(item.pan, `${what}: pan`, -1, 1);
  optNum(item.track, `${what}: track`, 0, 100);
  keyframesOk(item, what);
  if (kind === 'visual') {
    transformOk(item, what);
    if (item.color !== undefined && item.color !== null && !isObject(item.color)) throw bad(`${what}: color must be an object`);
    if (isObject(item.chroma)) {
      color(item.chroma.color, `${what}: green screen colour`);
      for (const k of ['similarity', 'smoothness', 'spill']) num(item.chroma[k], `${what}: green screen ${k}`, 0, 1);
    }
  }
}

function timed(item: Record<string, unknown>, what: string): void {
  const start = num(item.start, `${what}: start`, 0, 86400);
  const end = num(item.end, `${what}: end`, 0, 86400);
  if (!(end > start)) throw bad(`${what}: end must be after start`);
}

export function validateProject(body: unknown, lookup: Lookup = (id) => getRecord(id)): ProjectData {
  if (!isObject(body)) throw bad('The project must be an object');
  const cache = new Map<string, MediaRecord | undefined>();
  const media: Lookup = (id) => {
    if (!cache.has(id)) cache.set(id, lookup(id));
    return cache.get(id);
  };
  str(body.name, 'name', 500);
  for (const key of ['width', 'height'] as const) {
    const v = num(body[key], key, 16, 8192);
    if (!Number.isInteger(v)) throw bad(`${key} must be a whole number`);
  }
  if ((body.width as number) * (body.height as number) > 8192 * 4320) throw bad('The picture size is too large');
  num(body.fps, 'fps', 1, 120);

  const clips = list(body.clips, 'clips', true);
  clips.forEach((c, i) => {
    mediaEntry(c, `Clip ${i + 1}`, 'visual', media);
    if (isObject(c.transition)) { str(c.transition.type, 'transition type', 40); num(c.transition.duration, 'transition duration', 0, 30); }
  });
  const spans = clips
    .map((c) => ({ start: c.start as number, end: (c.start as number) + ((c.out as number) - (c.in as number)) / ((c.speed as number) || 1) }))
    .sort((a, b) => a.start - b.start);
  for (let i = 1; i < spans.length; i++) {
    if (spans[i]!.start < spans[i - 1]!.end - 0.001) throw bad('Clips on the main track must not overlap');
  }
  list(body.audio, 'audio', true).forEach((a, i) => mediaEntry(a, `Sound ${i + 1}`, 'sound', media));
  list(body.overlays, 'overlays', false).forEach((c, i) => mediaEntry(c, `Overlay ${i + 1}`, 'visual', media));

  list(body.titles, 'titles', true).forEach((t, i) => {
    const what = `Title ${i + 1}`;
    str(t.text, `${what}: text`, 5000);
    timed(t, what);
    num(t.x, `${what}: x`, -10, 10);
    num(t.y, `${what}: y`, -10, 10);
    const size = num(t.size, `${what}: size`, 0, 2);
    if (size <= 0) throw bad(`${what}: size must be greater than 0`);
    color(t.color, `${what}: color`);
  });
  list(body.shapes, 'shapes', false).forEach((s, i) => {
    const what = `Shape ${i + 1}`;
    timed(s, what);
    for (const k of ['x', 'y']) num(s[k], `${what}: ${k}`, -10, 10);
    for (const k of ['w', 'h']) num(s[k], `${what}: ${k}`, 0, 10);
    num(s.strokeWidth, `${what}: line width`, 0, 1);
    color(s.color, `${what}: color`);
    str(s.type, `${what}: type`, 20);
  });
  list(body.captions, 'captions', false).forEach((c, i) => {
    const what = `Caption ${i + 1}`;
    str(c.text, `${what}: text`, 2000);
    timed(c, what);
    if (c.words !== undefined && !Array.isArray(c.words)) throw bad(`${what}: words must be a list`);
  });
  list(body.markers, 'markers', false).forEach((m) => num(m.t, 'marker time', 0, 86400));
  if (body.captionStyle !== undefined && body.captionStyle !== null) {
    const s = body.captionStyle;
    if (!isObject(s)) throw bad('captionStyle must be an object');
    num(s.size, 'caption size', 0.005, 0.5);
    num(s.y, 'caption position', -1, 2);
    color(s.color, 'caption colour');
    color(s.highlight, 'caption highlight colour');
  }
  if (body.background !== undefined && body.background !== null) color(body.background, 'background');
  optNum(body.masterVolume, 'masterVolume', 0, 4);
  return body as unknown as ProjectData;
}
