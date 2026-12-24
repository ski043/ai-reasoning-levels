// Checks a project before it is saved. Returns a message a person can understand, or null.

import { isColor } from './color.ts';
import type { MediaMap } from './evaluate.ts';
import { durationOf } from './model.ts';

const MAX_ITEMS = 20000;
/** Slack on the end of a file, for durations that were rounded. */
export const DURATION_SLACK = 0.051;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;

class Invalid extends Error {}
function fail(message: string): never {
  throw new Invalid(message);
}

function num(o: Obj, key: string, where: string, min: number, max: number): number {
  const v = o[key];
  if (!isNum(v)) fail(`${where}: "${key}" must be a number.`);
  if ((v as number) < min - 1e-9 || (v as number) > max + 1e-9) fail(`${where}: "${key}" must be between ${min} and ${max}.`);
  return v as number;
}
function optNum(o: Obj, key: string, where: string, min: number, max: number): void {
  if (o[key] !== undefined && o[key] !== null) num(o, key, where, min, max);
}
function optColor(o: Obj, key: string, where: string): void {
  if (o[key] !== undefined && o[key] !== null && !isColor(o[key])) fail(`${where}: "${key}" is not a colour.`);
}
function optObj(o: Obj, key: string, where: string): Obj | null {
  const v = o[key];
  if (v === undefined || v === null) return null;
  if (!isObj(v)) fail(`${where}: "${key}" must be an object.`);
  return v as Obj;
}

function list(project: Obj, key: string, required: boolean): Obj[] {
  const v = project[key];
  if (v === undefined || v === null) {
    if (required) fail(`The project needs a list called "${key}".`);
    return [];
  }
  if (!Array.isArray(v)) fail(`"${key}" must be a list.`);
  const arr = v as unknown[];
  if (arr.length > MAX_ITEMS) fail(`"${key}" has too many entries.`);
  const ids = new Set<string>();
  for (const item of arr) {
    if (!isObj(item)) fail(`Every entry in "${key}" must be an object.`);
    const id = (item as Obj).id;
    if (!isId(id)) fail(`Every entry in "${key}" needs an "id".`);
    if (ids.has(id as string)) fail(`"${key}" uses the id "${id}" twice.`);
    ids.add(id as string);
  }
  return arr as Obj[];
}

function keyframes(o: Obj, where: string): void {
  const k = optObj(o, 'keyframes', where);
  if (!k) return;
  for (const [prop, frames] of Object.entries(k)) {
    if (!Array.isArray(frames)) fail(`${where}: keyframes for "${prop}" must be a list.`);
    for (const f of frames as unknown[]) {
      if (!isObj(f) || !isNum(f.t) || !isNum(f.v)) fail(`${where}: each keyframe needs numbers "t" and "v".`);
    }
  }
}

function sourceItem(item: Obj, where: string, media: MediaMap, kind: 'picture' | 'sound'): void {
  if (!isId(item.mediaId)) fail(`${where}: "mediaId" is missing.`);
  const m = media.get(item.mediaId as string);
  if (!m) fail(`${where} uses a media file that does not exist.`);
  if (kind === 'picture' && m!.type === 'audio') fail(`${where}: a sound file cannot be placed on a video track.`);
  if (kind === 'sound' && !m!.hasAudio) fail(`${where}: this file has no sound.`);
  num(item, 'start', where, 0, 1e6);
  const tIn = num(item, 'in', where, 0, 1e6);
  const out = num(item, 'out', where, 0, 1e6);
  if (out - tIn <= 1e-6) fail(`${where}: "out" must be later than "in".`);
  if (m!.type === 'image') {
    if (tIn > 1e-6) fail(`${where}: "in" must be 0 for an image.`);
  } else if (m!.duration !== null && out > m!.duration + DURATION_SLACK) {
    fail(`${where} uses a part outside the file (it is ${+m!.duration.toFixed(3)} seconds long).`);
  }
  num(item, 'volume', where, 0, 2);
  num(item, 'fadeIn', where, 0, 1e6);
  num(item, 'fadeOut', where, 0, 1e6);
  optNum(item, 'speed', where, 0.1, 16);
  keyframes(item, where);
  const fx = optObj(item, 'fx', where);
  if (fx) optNum(fx, 'denoise', where, 0, 1);
}

function visualExtras(c: Obj, where: string): void {
  const t = optObj(c, 'transform', where);
  if (t) {
    optNum(t, 'x', where, -20, 20);
    optNum(t, 'y', where, -20, 20);
    optNum(t, 'scale', where, 0, 50);
    optNum(t, 'rotation', where, -36000, 36000);
    optNum(t, 'opacity', where, 0, 1);
  }
  const crop = optObj(c, 'crop', where);
  if (crop) for (const k of ['left', 'top', 'right', 'bottom']) optNum(crop, k, where, 0, 1);
  const color = optObj(c, 'color', where);
  if (color) for (const k of Object.keys(color)) optNum(color, k, where, -1, 1);
  const tr = optObj(c, 'transition', where);
  if (tr) {
    num(tr, 'duration', where, 0, 30);
    if (typeof tr.type !== 'string') fail(`${where}: a transition needs a "type".`);
  }
  const look = optObj(c, 'look', where);
  if (look) num(look, 'amount', where, 0, 1);
  const key = optObj(c, 'chromaKey', where);
  if (key) {
    optColor(key, 'color', where);
    for (const k of ['similarity', 'smoothness', 'spill']) num(key, k, where, 0, 1);
  }
  const border = optObj(c, 'border', where);
  if (border) {
    num(border, 'width', where, 0, 0.5);
    optColor(border, 'color', where);
  }
  optNum(c, 'cornerRadius', where, 0, 0.5);
  optNum(c, 'shadow', where, 0, 1);
  if (c.backdrop !== undefined && c.backdrop !== null && c.backdrop !== 'black' && c.backdrop !== 'blur') optColor(c, 'backdrop', where);
}

function noOverlap(items: Obj[], what: string): void {
  const sorted = items
    .map((c) => c as unknown as { start: number; in: number; out: number; speed?: number })
    .sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    if (sorted[i]!.start < prev.start + durationOf(prev) - 0.002) fail(`${what} must not overlap.`);
  }
}

function textStyle(t: Obj, where: string): void {
  optColor(t, 'color', where);
  optColor(t, 'highlight', where);
  optNum(t, 'weight', where, 100, 900);
  optNum(t, 'letterSpacing', where, -0.5, 3);
  optNum(t, 'lineHeight', where, 0.5, 4);
  optNum(t, 'maxWidth', where, 0.02, 4);
  const stroke = optObj(t, 'stroke', where);
  if (stroke) {
    num(stroke, 'width', where, 0, 1);
    optColor(stroke, 'color', where);
  }
  const shadow = optObj(t, 'shadow', where);
  if (shadow) {
    num(shadow, 'blur', where, 0, 3);
    num(shadow, 'x', where, -3, 3);
    num(shadow, 'y', where, -3, 3);
    optColor(shadow, 'color', where);
  }
  const bg = optObj(t, 'background', where);
  if (bg) {
    num(bg, 'opacity', where, 0, 1);
    num(bg, 'padding', where, 0, 3);
    num(bg, 'radius', where, 0, 3);
    optColor(bg, 'color', where);
  }
}

export function validateProject(input: unknown, media: MediaMap): string | null {
  try {
    if (!isObj(input)) fail('The project must be a JSON object.');
    const p = input as Obj;
    if (typeof p.name !== 'string') fail('The project needs a "name".');
    if ((p.name as string).length > 300) fail('The project name is too long.');
    const width = num(p, 'width', 'Project', 16, 7680);
    const height = num(p, 'height', 'Project', 16, 7680);
    if (!Number.isInteger(width) || !Number.isInteger(height)) fail('Width and height must be whole numbers.');
    if (width % 2 || height % 2) fail('Width and height must be even numbers (the video format needs it).');
    if (width * height > 7680 * 4320) fail('The picture size is too large.');
    num(p, 'fps', 'Project', 1, 120);
    optColor(p, 'background', 'Project');
    optNum(p, 'masterVolume', 'Project', 0, 4);

    const clips = list(p, 'clips', true);
    clips.forEach((c, i) => {
      sourceItem(c, `Clip ${i + 1}`, media, 'picture');
      visualExtras(c, `Clip ${i + 1}`);
    });
    noOverlap(clips, 'Clips');

    const overlays = list(p, 'overlays', false);
    const byTrack = new Map<number, Obj[]>();
    overlays.forEach((c, i) => {
      const where = `Overlay ${i + 1}`;
      sourceItem(c, where, media, 'picture');
      visualExtras(c, where);
      const track = num(c, 'track', where, 1, 64);
      byTrack.set(track, [...(byTrack.get(track) ?? []), c]);
    });
    for (const items of byTrack.values()) noOverlap(items, 'Clips on one track');

    list(p, 'audio', true).forEach((a, i) => {
      sourceItem(a, `Sound ${i + 1}`, media, 'sound');
      optNum(a, 'duck', `Sound ${i + 1}`, 0, 1);
      optNum(a, 'pan', `Sound ${i + 1}`, -1, 1);
    });

    list(p, 'titles', true).forEach((t, i) => {
      const where = `Title ${i + 1}`;
      if (typeof t.text !== 'string') fail(`${where}: "text" is missing.`);
      if ((t.text as string).length > 5000) fail(`${where}: the text is too long.`);
      const start = num(t, 'start', where, 0, 1e6);
      const end = num(t, 'end', where, 0, 1e6);
      if (end - start <= 1e-6) fail(`${where}: "end" must be later than "start".`);
      num(t, 'x', where, -5, 5);
      num(t, 'y', where, -5, 5);
      const size = num(t, 'size', where, 0, 3);
      if (size <= 0) fail(`${where}: "size" must be greater than 0.`);
      if (!isColor(t.color)) fail(`${where}: "color" must be a colour such as #ffffff.`);
      textStyle(t, where);
      keyframes(t, where);
    });

    list(p, 'shapes', false).forEach((s, i) => {
      const where = `Shape ${i + 1}`;
      const start = num(s, 'start', where, 0, 1e6);
      const end = num(s, 'end', where, 0, 1e6);
      if (end - start <= 1e-6) fail(`${where}: "end" must be later than "start".`);
      for (const k of ['x', 'y']) num(s, k, where, -5, 5);
      for (const k of ['w', 'h']) num(s, k, where, 0, 5);
      optColor(s, 'color', where);
    });

    const captions = optObj(p, 'captions', 'Project');
    if (captions) {
      const style = optObj(captions, 'style', 'Captions');
      if (!style) fail('Captions need a "style".');
      num(style!, 'size', 'Captions', 0.005, 1);
      num(style!, 'y', 'Captions', -1, 2);
      textStyle(style!, 'Captions');
      list(captions, 'items', true).forEach((c, i) => {
        const where = `Caption ${i + 1}`;
        if (typeof c.text !== 'string') fail(`${where}: "text" is missing.`);
        const start = num(c, 'start', where, 0, 1e6);
        const end = num(c, 'end', where, 0, 1e6);
        if (end - start <= 1e-6) fail(`${where}: "end" must be later than "start".`);
      });
    }
    list(p, 'markers', false).forEach((m, i) => num(m, 't', `Marker ${i + 1}`, 0, 1e6));
    return null;
  } catch (e) {
    if (e instanceof Invalid) return e.message;
    throw e;
  }
}
