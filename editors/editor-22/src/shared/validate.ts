// Checks a project before it is saved. Unknown fields are kept as they are.
import type { MediaItem, ProjectData } from './model.ts';
import { clipDuration } from './time.ts';

export class ValidationError extends Error {}

type MediaLookup = (id: string) => Pick<MediaItem, 'type' | 'duration' | 'hasAudio' | 'name'> | undefined;

const MAX_SECONDS = 6 * 3600;
const MAX_ITEMS = 20000;
/** How far `out` may pass the reported duration (rounding of durations). */
const DURATION_SLACK = 0.05;
const OVERLAP_SLACK = 1e-3;

const NAMED_COLORS = new Set(
  ('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue ' +
    'chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen ' +
    'darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue ' +
    'darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick ' +
    'floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink ' +
    'indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue ' +
    'mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred ' +
    'midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
    'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue ' +
    'slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white ' +
    'whitesmoke yellow yellowgreen transparent').split(' '),
);

export function isColor(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const s = v.trim().toLowerCase();
  return (
    /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(s) ||
    /^(rgb|hsl)a?\(\s*[\d.%,\s/+-]+\)$/.test(s) ||
    NAMED_COLORS.has(s)
  );
}

function fail(msg: string): never {
  throw new ValidationError(msg);
}

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(o: Obj, key: string, where: string, min = -Infinity, max = Infinity): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${where}: "${key}" must be a number`);
  if (v < min || v > max) fail(`${where}: "${key}" must be between ${min} and ${max === Infinity ? 'any larger value' : max}`);
  return v;
}

function optNum(o: Obj, key: string, where: string, min = -Infinity, max = Infinity): void {
  if (o[key] !== undefined && o[key] !== null) num(o, key, where, min, max);
}

function str(o: Obj, key: string, where: string, max = 2000): string {
  const v = o[key];
  if (typeof v !== 'string') fail(`${where}: "${key}" must be text`);
  if (v.length > max) fail(`${where}: "${key}" is too long`);
  return v;
}

function optBool(o: Obj, key: string, where: string): void {
  if (o[key] !== undefined && o[key] !== null && typeof o[key] !== 'boolean') fail(`${where}: "${key}" must be true or false`);
}

function optObj(o: Obj, key: string, where: string): Obj | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  if (!isObj(v)) fail(`${where}: "${key}" must be an object`);
  return v;
}

function optColor(o: Obj, key: string, where: string): void {
  if (o[key] !== undefined && o[key] !== null && !isColor(o[key])) fail(`${where}: "${key}" must be a colour such as "#ffffff"`);
}

function array(o: Obj, key: string, required: boolean): Obj[] {
  const v = o[key];
  if (v === undefined && !required) return [];
  if (!Array.isArray(v)) fail(`"${key}" must be a list`);
  if (v.length > MAX_ITEMS) fail(`"${key}" has too many items`);
  v.forEach((item, i) => {
    if (!isObj(item)) fail(`${key}[${i}] must be an object`);
  });
  return v as Obj[];
}

function uniqueIds(items: Obj[], what: string, seen = new Set<string>()): void {
  items.forEach((it, i) => {
    const id = it.id;
    if (typeof id !== 'string' || !id) fail(`${what}[${i}]: "id" must be a non-empty text`);
    if (seen.has(id)) fail(`${what}[${i}]: the id "${id}" is used twice`);
    seen.add(id);
  });
}

function checkKeyframes(o: Obj, where: string): void {
  const k = optObj(o, 'keyframes', where);
  if (!k) return;
  for (const [prop, list] of Object.entries(k)) {
    if (!Array.isArray(list)) fail(`${where}: keyframes "${prop}" must be a list`);
    for (const f of list) {
      if (!isObj(f)) fail(`${where}: keyframes "${prop}" must contain objects`);
      num(f, 't', `${where} keyframe`);
      num(f, 'v', `${where} keyframe`);
    }
  }
}

function checkAnim(o: Obj, key: string, where: string): void {
  const a = optObj(o, key, where);
  if (!a) return;
  str(a, 'type', `${where} ${key}`, 40);
  num(a, 'duration', `${where} ${key}`, 0, 60);
}

function checkMediaItem(o: Obj, where: string, media: MediaLookup, kind: 'picture' | 'sound'): void {
  str(o, 'mediaId', where, 200);
  const m = media(o.mediaId as string);
  if (!m) fail(`${where}: the media "${o.mediaId}" does not exist`);
  if (kind === 'picture' && m.type === 'audio') fail(`${where}: "${m.name}" is a sound and cannot be used as a picture`);
  if (kind === 'sound') {
    if (m.type === 'image') fail(`${where}: "${m.name}" is an image and has no sound`);
    if (!m.hasAudio) fail(`${where}: "${m.name}" has no sound`);
  }
  num(o, 'start', where, 0, MAX_SECONDS);
  const vin = num(o, 'in', where, 0, MAX_SECONDS);
  const out = num(o, 'out', where, 0, MAX_SECONDS);
  num(o, 'volume', where, 0, 2);
  num(o, 'fadeIn', where, 0, MAX_SECONDS);
  num(o, 'fadeOut', where, 0, MAX_SECONDS);
  optNum(o, 'speed', where, 0.05, 20);
  if (out <= vin) fail(`${where}: "out" must be larger than "in"`);
  if (m.type === 'image') {
    if (vin > 1e-6) fail(`${where}: "in" must be 0 for an image`);
  } else if (m.duration != null && out > m.duration + DURATION_SLACK) {
    fail(`${where}: "out" (${out}) is past the end of "${m.name}" (${m.duration.toFixed(2)} s)`);
  }
  if (clipDuration(o as unknown as { in: number; out: number; speed?: number }) > MAX_SECONDS) fail(`${where}: is too long`);
  for (const key of ['reversed', 'preservePitch', 'muted', 'normalize', 'denoise', 'voice', 'duck']) optBool(o, key, where);
  optNum(o, 'pan', where, -1, 1);
  checkKeyframes(o, where);
}

function checkVisual(o: Obj, where: string): void {
  if (o.fit !== undefined && o.fit !== 'contain' && o.fit !== 'cover') fail(`${where}: "fit" must be "contain" or "cover"`);
  optNum(o, 'opacity', where, 0, 1);
  optNum(o, 'radius', where, 0, 0.5);
  optNum(o, 'shadow', where, 0, 1);
  const t = optObj(o, 'transform', where);
  if (t) {
    num(t, 'x', `${where} transform`, -10, 10);
    num(t, 'y', `${where} transform`, -10, 10);
    num(t, 'scale', `${where} transform`, 0, 50);
    num(t, 'rotation', `${where} transform`, -36000, 36000);
  }
  const c = optObj(o, 'crop', where);
  if (c) for (const k of ['left', 'top', 'right', 'bottom']) num(c, k, `${where} crop`, 0, 1);
  const color = optObj(o, 'color', where);
  if (color) for (const [k, v] of Object.entries(color)) if (v !== undefined && typeof v !== 'number') fail(`${where}: color "${k}" must be a number`);
  const look = optObj(o, 'look', where);
  if (look) {
    str(look, 'id', `${where} look`, 40);
    num(look, 'amount', `${where} look`, 0, 1);
  }
  const chroma = optObj(o, 'chroma', where);
  if (chroma) {
    optColor(chroma, 'color', `${where} chroma`);
    for (const k of ['similarity', 'smoothness', 'spill']) num(chroma, k, `${where} chroma`, 0, 1);
  }
  const tr = optObj(o, 'transition', where);
  if (tr) {
    str(tr, 'type', `${where} transition`, 40);
    num(tr, 'duration', `${where} transition`, 0, 30);
  }
  const border = optObj(o, 'border', where);
  if (border) {
    optColor(border, 'color', `${where} border`);
    num(border, 'width', `${where} border`, 0, 0.2);
  }
  checkAnim(o, 'animIn', where);
  checkAnim(o, 'animOut', where);
}

export function validateProject(input: unknown, media: MediaLookup): ProjectData {
  if (!isObj(input)) fail('The project must be a JSON object');
  const p = input;
  str(p, 'name', 'project', 300);
  const width = num(p, 'width', 'project', 16, 8192);
  const height = num(p, 'height', 'project', 16, 8192);
  if (!Number.isInteger(width) || !Number.isInteger(height)) fail('project: "width" and "height" must be whole numbers');
  if (width * height > 8192 * 4320) fail('project: the picture is too large');
  num(p, 'fps', 'project', 1, 240);

  const clips = array(p, 'clips', true);
  const audio = array(p, 'audio', true);
  const titles = array(p, 'titles', true);
  const overlays = array(p, 'overlays', false);
  const visualIds = new Set<string>();
  uniqueIds(clips, 'clips', visualIds);
  uniqueIds(overlays, 'overlays', visualIds);
  uniqueIds(audio, 'audio');
  uniqueIds(titles, 'titles');

  clips.forEach((c, i) => {
    checkMediaItem(c, `clips[${i}]`, media, 'picture');
    checkVisual(c, `clips[${i}]`);
  });
  overlays.forEach((c, i) => {
    checkMediaItem(c, `overlays[${i}]`, media, 'picture');
    checkVisual(c, `overlays[${i}]`);
    optNum(c, 'track', `overlays[${i}]`, 1, 100);
  });
  audio.forEach((a, i) => {
    checkMediaItem(a, `audio[${i}]`, media, 'sound');
    optNum(a, 'track', `audio[${i}]`, 0, 100);
  });

  const sorted = [...clips].sort((a, b) => (a.start as number) - (b.start as number));
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1] as unknown as { start: number; in: number; out: number; speed?: number; id: string };
    const cur = sorted[i] as unknown as { start: number; id: string };
    if (cur.start < prev.start + clipDuration(prev) - OVERLAP_SLACK) {
      fail(`Clips "${prev.id}" and "${cur.id}" overlap; clips on the main track must not overlap`);
    }
  }

  titles.forEach((t, i) => {
    const where = `titles[${i}]`;
    str(t, 'text', where, 5000);
    const start = num(t, 'start', where, 0, MAX_SECONDS);
    const end = num(t, 'end', where, 0, MAX_SECONDS);
    if (end <= start) fail(`${where}: "end" must be after "start"`);
    num(t, 'x', where, -10, 10);
    num(t, 'y', where, -10, 10);
    num(t, 'size', where, 0.001, 5);
    if (!isColor(t.color)) fail(`${where}: "color" must be a colour such as "#ffffff"`);
    optNum(t, 'track', where, 0, 100);
    optNum(t, 'weight', where, 100, 1000);
    optNum(t, 'letterSpacing', where, -1, 5);
    optNum(t, 'lineHeight', where, 0.3, 5);
    optNum(t, 'maxWidth', where, 0, 10);
    optNum(t, 'opacity', where, 0, 1);
    optNum(t, 'rotation', where, -36000, 36000);
    optNum(t, 'fadeIn', where, 0, MAX_SECONDS);
    optNum(t, 'fadeOut', where, 0, MAX_SECONDS);
    optColor(t, 'color2', where);
    if (t.font !== undefined) str(t, 'font', where, 100);
    const stroke = optObj(t, 'stroke', where);
    if (stroke) {
      optColor(stroke, 'color', `${where} stroke`);
      num(stroke, 'width', `${where} stroke`, 0, 2);
    }
    const shadow = optObj(t, 'shadow', where);
    if (shadow) {
      optColor(shadow, 'color', `${where} shadow`);
      for (const k of ['blur', 'x', 'y']) num(shadow, k, `${where} shadow`, -5, 5);
    }
    const box = optObj(t, 'box', where);
    if (box) {
      optColor(box, 'color', `${where} box`);
      num(box, 'padding', `${where} box`, 0, 5);
      num(box, 'radius', `${where} box`, 0, 10);
    }
    checkAnim(t, 'animIn', where);
    checkAnim(t, 'animOut', where);
    checkKeyframes(t, where);
    if (t.words !== undefined && t.words !== null) {
      if (!Array.isArray(t.words)) fail(`${where}: "words" must be a list`);
      for (const w of t.words) {
        if (!isObj(w)) fail(`${where}: "words" must contain objects`);
        str(w, 'text', `${where} word`, 200);
        num(w, 't', `${where} word`);
        num(w, 'd', `${where} word`);
      }
    }
    const hl = optObj(t, 'highlight', where);
    if (hl) optColor(hl, 'color', `${where} highlight`);
    const shape = optObj(t, 'shape', where);
    if (shape) {
      str(shape, 'type', `${where} shape`, 40);
      num(shape, 'width', `${where} shape`, 0, 5);
      num(shape, 'height', `${where} shape`, 0, 5);
      num(shape, 'strokeWidth', `${where} shape`, 0, 1);
      optColor(shape, 'fill', `${where} shape`);
      optColor(shape, 'stroke', `${where} shape`);
    }
  });

  if (p.background !== undefined && !isColor(p.background)) fail('project: "background" must be a colour');
  for (const m of Array.isArray(p.markers) ? p.markers : []) {
    if (!isObj(m)) fail('markers must contain objects');
    num(m, 'time', 'marker', 0, MAX_SECONDS);
  }
  const master = optObj(p, 'master', 'project');
  if (master) optNum(master, 'volume', 'master', 0, 4);
  optNum(p, 'duckAmount', 'project', 0, 1);

  return p as unknown as ProjectData;
}

/** Ids of all media a project refers to. */
export function usedMedia(p: ProjectData): Set<string> {
  const ids = new Set<string>();
  for (const list of [p.clips, p.overlays ?? [], p.audio]) for (const c of list) ids.add(c.mediaId);
  return ids;
}
