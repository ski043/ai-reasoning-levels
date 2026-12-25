// What makes a project valid (ARCHITECTURE.md, "Project validation"). Known fields are
// checked, unknown fields are neither checked nor touched.
//
// There are limits no real video comes near, because one slip of the keyboard beyond them
// (a title that lasts 100 million seconds) would take the server down.
import { badRequest, isObject } from './http.ts';
import { clipEnd } from '../shared/timeline.ts';
import { ANIM_TYPES, BLEND_MODES, SHAPE_TYPES, TRANSITION_TYPES } from '../shared/types.ts';
import type { MediaType, ProjectData } from '../shared/types.ts';

export interface ProjectMedia {
  name: string;
  type: MediaType;
  duration: number | null;
  hasAudio: boolean;
}

/** nothing on a timeline may end later than this */
export const MAX_SECONDS = 24 * 3600;
/** nesting of lists and objects; a real project needs about six */
const MAX_DEPTH = 100;
const MAX_TEXT = 10_000;

type Obj = Record<string, unknown>;
type Check = (value: unknown, where: string) => void;

const fail = (where: string, problem: string): never => {
  throw badRequest(`${where} ${problem}.`);
};

// ---------------------------------------------------------------- value kinds

interface Bounds {
  min?: number;
  max?: number;
  /** strictly greater than */
  above?: number;
  integer?: boolean;
}

function numeric(value: unknown, where: string, b: Bounds = {}): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail(where, 'must be a number');
  if (b.integer && !Number.isInteger(value)) fail(where, 'must be a whole number');
  if (b.min !== undefined && value < b.min) fail(where, `must be at least ${b.min}`);
  if (b.max !== undefined && value > b.max) fail(where, `must be at most ${b.max}`);
  if (b.above !== undefined && value <= b.above) fail(where, `must be greater than ${b.above}`);
  return value;
}

const number = (b?: Bounds): Check => (v, w) => void numeric(v, w, b);
const string: Check = (v, w) => {
  if (typeof v !== 'string') fail(w, 'must be text');
};
const words: Check = (v, w) => {
  string(v, w);
  if ((v as string).length > MAX_TEXT) fail(w, `is longer than ${MAX_TEXT} characters`);
};

/** a time at or after the start of the video, and not absurdly far from it */
function moment(value: unknown, where: string): number {
  const t = numeric(value, where, { min: 0 });
  if (t > MAX_SECONDS) fail(where, 'is past the longest possible video (24 hours)');
  return t;
}
const boolean: Check = (v, w) => {
  if (typeof v !== 'boolean') fail(w, 'must be true or false');
};
const oneOf = (list: readonly string[]): Check => (v, w) => {
  if (typeof v !== 'string' || !list.includes(v)) fail(w, `must be one of ${list.join(', ')}`);
};

function object(value: unknown, where: string): Obj {
  if (!isObject(value)) return fail(where, 'must be an object');
  return value;
}

/** fields that may be left out; when present they must pass */
function optional(o: Obj, where: string, checks: Record<string, Check>): void {
  for (const key in checks) if (o[key] !== undefined) checks[key](o[key], `${where}: "${key}"`);
}

/** an object whose listed fields are optional except the `needed` ones */
const shape = (checks: Record<string, Check>, needed: string[] = []): Check => (v, w) => {
  const o = object(v, w);
  for (const key of needed) if (o[key] === undefined) fail(w, `is missing "${key}"`);
  optional(o, w, checks);
};

/** object-valued settings may also be null ("not set") */
const nullable = (check: Check): Check => (v, w) => {
  if (v !== null) check(v, w);
};

const list = (check: Check): Check => (v, w) => {
  if (!Array.isArray(v)) fail(w, 'must be a list');
  (v as unknown[]).forEach((x, i) => check(x, `${w}[${i}]`));
};

// ---------------------------------------------------------------- settings

const n = number();
const anim = nullable(shape({ type: oneOf(ANIM_TYPES), duration: number({ min: 0 }) }, ['type', 'duration']));
const keyframeList = list(shape({ t: n, v: n, ease: oneOf(['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']) }, ['t', 'v']));
const keyframes = nullable(shape({ x: keyframeList, y: keyframeList, scale: keyframeList, rotation: keyframeList, opacity: keyframeList, volume: keyframeList }));

const soundSettings: Record<string, Check> = {
  speed: number({ min: 0.1, max: 8 }),
  muted: boolean,
  label: string,
  audioFx: nullable(shape({ denoise: n, voice: boolean, eq: nullable(shape({ low: n, mid: n, high: n })) })),
  keyframes,
};

const clipSettings: Record<string, Check> = {
  ...soundSettings,
  transform: nullable(shape({
    x: n, y: n, scale: number({ min: -100, max: 100 }), rotation: n, opacity: n, flipH: boolean, flipV: boolean,
    fit: oneOf(['contain', 'cover', 'stretch']), crop: nullable(shape({ left: n, top: n, right: n, bottom: n })),
  })),
  color: nullable(shape({ exposure: n, contrast: n, saturation: n, vibrance: n, temperature: n, tint: n, highlights: n, shadows: n, fade: n, hue: n })),
  look: nullable(shape({ id: string, strength: n }, ['id'])),
  effects: nullable(shape({ blur: n, sharpen: n, vignette: n, grain: n, pixelate: n, chromatic: n, glitch: n, mirror: boolean })),
  chroma: nullable(shape({ color: string, similarity: n, smoothness: n, spill: n }, ['color'])),
  blend: oneOf(BLEND_MODES),
  mask: nullable(shape({ type: oneOf(['rounded', 'ellipse']), radius: n, feather: n }, ['type'])),
  border: nullable(shape({ width: number({ min: 0 }), color: string }, ['width', 'color'])),
  shadow: nullable(shape({ blur: number({ min: 0 }), dx: n, dy: n, color: string, opacity: n })),
  backdrop: nullable(shape({ type: oneOf(['blur', 'color']), amount: n, color: string }, ['type'])),
  animIn: anim,
  animOut: anim,
  transition: nullable(shape({ type: oneOf(TRANSITION_TYPES), duration: number({ min: 0 }) }, ['type', 'duration'])),
  punch: nullable(shape({ zoom: number({ min: 1, max: 8 }), x: n, y: n }, ['zoom', 'x', 'y'])),
};

const textStyle: Record<string, Check> = {
  font: string,
  align: oneOf(['left', 'center', 'right']),
  stroke: nullable(shape({ color: string, width: number({ min: 0 }) }, ['color', 'width'])),
  shadow: nullable(shape({ color: string, blur: number({ min: 0 }), x: n, y: n, opacity: n }, ['color'])),
  box: nullable(shape({ color: string, opacity: n, padding: n, radius: n }, ['color'])),
  letterSpacing: n,
  lineHeight: number({ above: 0 }),
  uppercase: boolean,
};

// ---------------------------------------------------------------- items

/** ids are unique over the whole timeline */
function claimId(o: Obj, where: string, ids: Set<string>): string {
  const id = o.id;
  if (typeof id !== 'string' || !id) return fail(where, 'needs an "id"');
  if (ids.has(id)) fail(where, `repeats the id "${id}"`);
  ids.add(id);
  return id;
}

function items(body: Obj, key: string, required: boolean): Obj[] {
  const value = body[key];
  if (value === undefined && !required) return [];
  if (!Array.isArray(value)) return fail(`"${key}"`, 'must be a list');
  return value.map((x, i) => object(x, `"${key}" item ${i + 1}`));
}

/** an item's sound taken from another file, which must exist and have sound */
function soundFrom(item: Obj, where: string, media: (id: string) => ProjectMedia | null): boolean {
  if (item.soundFrom === undefined || item.soundFrom === null) return false;
  const at = `${where}: "soundFrom"`;
  const from = object(item.soundFrom, at);
  if (typeof from.mediaId !== 'string' || !from.mediaId) fail(at, 'needs a "mediaId"');
  const m = media(from.mediaId as string) ?? fail(at, 'uses media that does not exist');
  if (!m.hasAudio) fail(at, `takes the sound of "${m.name}", which has none`);
  numeric(from.offset, `${at}: "offset"`, { min: -MAX_SECONDS, max: MAX_SECONDS });
  return true;
}

/** further sound tracks of a clip's file, each in a file of its own */
function extraSound(item: Obj, where: string, media: (id: string) => ProjectMedia | null): void {
  if (item.extraSound === undefined) return;
  const at = `${where}: "extraSound"`;
  if (!Array.isArray(item.extraSound) || item.extraSound.length > 16) fail(at, 'must be a list of at most 16 sounds');
  (item.extraSound as unknown[]).forEach((value, i) => {
    const sound = object(value, `${at} ${i + 1}`);
    required(sound, `${at} ${i + 1}`, { mediaId: string, volume: number({ min: 0, max: 2 }) });
    optional(sound, `${at} ${i + 1}`, { voice: boolean });
    const m = media(sound.mediaId as string) ?? fail(at, 'uses media that does not exist');
    if (!m.hasAudio) fail(at, `plays "${m.name}", which has no sound`);
  });
}

/** the logo over the whole video: a picture, and where it sits */
function watermark(value: unknown, where: string, media: (id: string) => ProjectMedia | null): void {
  const mark = object(value, where);
  required(mark, where, { mediaId: string, x: number({ min: -10, max: 10 }), y: number({ min: -10, max: 10 }), scale: number({ above: 0, max: 5 }), opacity: number({ min: 0, max: 1 }) });
  const m = media(mark.mediaId as string) ?? fail(where, 'uses media that does not exist');
  if (m.type !== 'image') fail(where, `cannot use "${m.name}": a watermark is a picture`);
}

type Track = 'clips' | 'overlays' | 'audio';
const TRACK_NAME: Record<Track, string> = { clips: 'Clip', overlays: 'Overlay', audio: 'Sound' };

function timed(item: Obj, track: Track, index: number, ids: Set<string>, media: (id: string) => ProjectMedia | null): void {
  let where = `${TRACK_NAME[track]} ${index + 1}`;
  where = `${TRACK_NAME[track]} "${claimId(item, where, ids)}"`;
  if (typeof item.mediaId !== 'string' || !item.mediaId) fail(where, 'needs a "mediaId"');
  const m = media(item.mediaId as string) ?? fail(where, 'uses media that does not exist');
  const title = `"${m.name}"`;
  const start = moment(item.start, `${where}: "start"`);
  const from = numeric(item.in, `${where}: "in"`, { min: 0 });
  const to = numeric(item.out, `${where}: "out"`);
  if (to <= from) fail(where, 'must have "out" after "in"');
  numeric(item.volume, `${where}: "volume"`, { min: 0, max: 2 });
  numeric(item.fadeIn, `${where}: "fadeIn"`, { min: 0 });
  numeric(item.fadeOut, `${where}: "fadeOut"`, { min: 0 });
  const borrowed = soundFrom(item, where, media);
  if (track === 'audio') {
    if (m.type === 'image') fail(where, `cannot play ${title}: a picture has no sound`);
    if (m.type === 'video' && !m.hasAudio && !borrowed) fail(where, `cannot play ${title}: that video has no sound`);
  } else if (m.type === 'audio') fail(where, `cannot show ${title}: it is a sound and belongs on an audio track`);
  if (m.type === 'image') {
    if (from !== 0) fail(where, 'must start at "in": 0 because it is a picture');
  } else if (to > (m.duration ?? 0) + 0.05) fail(where, `reaches past the end of ${title} (${(m.duration ?? 0).toFixed(2)} s long)`);

  if (track === 'audio') {
    optional(item, where, { ...soundSettings, role: oneOf(['music', 'voice', 'sfx']), follows: boolean, track: number({ min: 0, integer: true }) });
  } else {
    optional(item, where, clipSettings);
    extraSound(item, where, media);
    if (track === 'overlays') numeric(item.track, `${where}: "track"`, { min: 1, integer: true });
  }
  // (a sound that could not be processed is still usable: the export reads the original file)
  if (clipEnd({ start, in: from, out: to, speed: item.speed as number | undefined }) > MAX_SECONDS) {
    fail(where, 'ends past the longest possible video (24 hours)');
  }
}

/** titles, captions and shapes: something shown from `start` to `end` */
function span(item: Obj, where: string): void {
  const start = moment(item.start, `${where}: "start"`);
  const end = numeric(item.end, `${where}: "end"`);
  if (end <= start) fail(where, 'must end after it starts');
  if (end > MAX_SECONDS) fail(where, 'ends past the longest possible video (24 hours)');
}

function required(item: Obj, where: string, checks: Record<string, Check>): void {
  for (const key in checks) {
    if (item[key] === undefined) fail(where, `is missing "${key}"`);
    checks[key](item[key], `${where}: "${key}"`);
  }
}

// ---------------------------------------------------------------- the project

/** looks without recursion, so that no nesting can overflow the stack */
function tooDeep(value: unknown): boolean {
  const open: [unknown, number][] = [[value, 1]];
  while (open.length) {
    const [v, depth] = open.pop()!;
    if (typeof v !== 'object' || v === null) continue;
    if (depth > MAX_DEPTH) return true;
    for (const x of Object.values(v)) if (typeof x === 'object') open.push([x, depth + 1]);
  }
  return false;
}

/**
 * A state for the version history. It only has to be readable again: files it uses may be
 * gone, so it is not held to what saving it as the project would ask.
 */
export function wellFormed(input: unknown): ProjectData {
  if (!isObject(input) || tooDeep(input)) throw badRequest('This is not a project.');
  if (typeof input.name !== 'string') fail('"name"', 'must be text');
  for (const key of ['width', 'height', 'fps']) numeric(input[key], `"${key}"`, { above: 0 });
  for (const key of ['clips', 'audio', 'titles']) items(input, key, true);
  for (const key of ['overlays', 'captions', 'shapes']) items(input, key, false);
  const { id: _id, version: _version, ...data } = input;
  return data as unknown as ProjectData;
}

/** throws a 400 with a readable message; returns the project without `id` and `version` */
export function validateProject(input: unknown, media: (id: string) => ProjectMedia | null): ProjectData {
  if (!isObject(input)) throw badRequest('A project must be a JSON object.');
  const body = input;
  if (tooDeep(body)) throw badRequest('This project is nested too deeply.');
  if (typeof body.name !== 'string') fail('"name"', 'must be text');
  numeric(body.width, '"width"', { min: 16, max: 7680, integer: true });
  numeric(body.height, '"height"', { min: 16, max: 7680, integer: true });
  numeric(body.fps, '"fps"', { min: 1, max: 240 });

  const ids = new Set<string>();
  const clips = items(body, 'clips', true);
  clips.forEach((c, i) => timed(c, 'clips', i, ids, media));
  items(body, 'audio', true).forEach((c, i) => timed(c, 'audio', i, ids, media));
  items(body, 'overlays', false).forEach((c, i) => timed(c, 'overlays', i, ids, media));

  // the main track holds one thing at a time
  const ordered = (clips as unknown as { id: string; start: number; in: number; out: number; speed?: number }[])
    .slice().sort((a, b) => a.start - b.start);
  let end = 0;
  for (const c of ordered) {
    if (c.start < end - 0.001 - 1e-9) fail(`Clip "${c.id}"`, 'overlaps the clip before it');
    end = Math.max(end, clipEnd(c));
  }

  items(body, 'titles', true).forEach((t, i) => {
    const where = `Title "${claimId(t, `Title ${i + 1}`, ids)}"`;
    span(t, where);
    // "size" is a part of the picture's height: 5 is already far larger than the picture
    required(t, where, { text: words, x: n, y: n, size: number({ above: 0, max: 5 }), color: string });
    optional(t, where, { ...textStyle, rotation: n, opacity: n, maxWidth: number({ above: 0, max: 10 }), animIn: anim, animOut: anim, keyframes });
  });

  items(body, 'captions', false).forEach((c, i) => {
    const where = `Caption "${claimId(c, `Caption ${i + 1}`, ids)}"`;
    span(c, where);
    required(c, where, { text: words });
    optional(c, where, { words: list(shape({ text: words, start: n, end: n }, ['text', 'start', 'end'])) });
  });

  items(body, 'shapes', false).forEach((s, i) => {
    const where = `Shape "${claimId(s, `Shape ${i + 1}`, ids)}"`;
    span(s, where);
    required(s, where, { type: oneOf(SHAPE_TYPES), x: n, y: n, w: number({ max: 5 }), h: number({ max: 5 }), fill: nullable(string) });
    optional(s, where, { stroke: nullable(string), strokeWidth: number({ min: 0, max: 1 }), radius: number({ min: 0 }), rotation: n, opacity: n, animIn: anim, animOut: anim, keyframes });
  });

  const markerIds = new Set<string>();
  items(body, 'markers', false).forEach((m, i) => {
    const where = `Marker ${i + 1}`;
    claimId(m, where, markerIds);
    required(m, where, { t: n });
    optional(m, where, { label: string, color: string });
  });

  optional(body, 'The project', {
    captionStyle: nullable(shape({ ...textStyle, size: number({ above: 0, max: 5 }), color: string, highlight: string, y: n, mode: oneOf(['block', 'highlight', 'word', 'build']) })),
    tracks: (v, w) => {
      for (const [key, flags] of Object.entries(object(v, w))) shape({ muted: boolean, hidden: boolean, locked: boolean })(flags, `${w}: "${key}"`);
    },
    background: string,
    ducking: nullable(shape({ enabled: boolean, amount: number({ min: 0, max: 1 }) }, ['enabled', 'amount'])),
    masterVolume: number({ min: 0, max: 2 }),
    // a note for the library, not a use of the files: ids that no longer exist are fine
    library: list(string),
    loudness: nullable(shape({ target: n, gain: number({ min: 0, max: 32 }) }, ['target', 'gain'])),
    watermark: nullable((v, w) => watermark(v, w, media)),
  });

  const { id: _id, version: _version, ...data } = body;
  return data as unknown as ProjectData;
}

/** every value of a text field of this name, at any depth (without recursion, see tooDeep) */
function referenced(value: unknown, field: string): Set<string> {
  const out = new Set<string>();
  const open: unknown[] = [value];
  while (open.length) {
    const v = open.pop();
    if (Array.isArray(v)) for (const x of v) open.push(x);
    else if (isObject(v)) {
      for (const [key, x] of Object.entries(v)) {
        if (key === field && typeof x === 'string') out.add(x);
        else open.push(x);
      }
    }
  }
  return out;
}

/** every media item the project uses: clips, sounds, borrowed sound, watermark */
export const referencedMedia = (value: unknown): Set<string> => referenced(value, 'mediaId');

/** every font its titles and captions are set in */
export const referencedFonts = (value: unknown): Set<string> => referenced(value, 'font');
