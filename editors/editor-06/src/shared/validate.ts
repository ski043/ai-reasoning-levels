// What the API accepts as a project. Runs on the server for every save and can run in the browser before one.
//
// Base fields (SPEC.md) are strict and required. Extension fields are optional: known ones must have the right type and
// a sane range, so nothing saved can crash the renderer later; unknown ones are left alone.
import { itemEnd } from './timing';
import type {
  Anim, AnimProp, AudioFx, AudioItem, BlendMode, Clip, ColorAdjust, Ease, ExportFormat, ExportOptions, Fit, Keyframe, Marker, Mask, MediaItem,
  Overlay, PlaceBeforeSpeed, Project, Shape, ShapeType, SoundProps, Title, TitleStyle, TrackMeta, VisualProps,
} from './types';

export interface ProjectProblem {
  /** One sentence for people. */
  message: string;
  /** The clip, overlay, sound, title or marker it is about. */
  itemId?: string;
}
/** `deleted`: it is still known, but may not be used. */
export type MediaFacts = (id: string) => (Pick<MediaItem, 'name' | 'type' | 'duration' | 'hasAudio'> & { deleted?: boolean }) | undefined;

/** Nothing may lie further out than this on the timeline (100 hours). */
export const MAX_TIME = 360_000;
/** Neighbouring clips may overlap by this much through rounding. */
const OVERLAP_TOLERANCE = 0.001;
const OUT_TOLERANCE = 0.01;

class Invalid extends Error {
  constructor(message: string, readonly itemId?: string) { super(message); }
}

/** The first problem of a project, or null when it can be saved. */
export function checkProject(input: unknown, media: MediaFacts): ProjectProblem | null {
  try { checkAll(input, media); return null; } catch (e) {
    if (e instanceof Invalid) return { message: e.message, itemId: e.itemId };
    throw e;
  }
}

/** The first problem of the body of "start an export", or null. */
export function checkExportOptions(input: unknown): string | null {
  try {
    fields(input, exportFields, 'The export options');
    const range = (input as ExportOptions).range;
    if (range && range.end <= range.start) fail('The export range must end after it starts');
    return null;
  } catch (e) {
    if (e instanceof Invalid) return e.message;
    throw e;
  }
}

// ---------------------------------------------------------------- field checks

type Check = (value: unknown, where: string) => void;
type Fields<T> = { [K in keyof Required<T>]?: Check };

function fail(message: string, itemId?: string): never { throw new Invalid(message, itemId); }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const num = (min: number, max: number): Check => (v, where) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${where} must be a number`);
  if (v < min) fail(max === Infinity ? `${where} must be ${min} or more` : `${where} must be between ${min} and ${max}`);
  if (v > max) fail(`${where} must be between ${min} and ${max}`);
};
const whole = (min: number, max: number): Check => (v, where) => {
  if (!Number.isInteger(v)) fail(`${where} must be a whole number`);
  num(min, max)(v, where);
};
const text: Check = (v, where) => { if (typeof v !== 'string') fail(`${where} must be a string`); };
const id: Check = (v, where) => { if (typeof v !== 'string' || !v) fail(`${where} must be a string that is not empty`); };
const yesNo: Check = (v, where) => { if (typeof v !== 'boolean') fail(`${where} must be true or false`); };
const color: Check = (v, where) => {
  if (typeof v !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) fail(`${where} must be a colour like #ffcc00`);
};
/** The record form makes the compiler complain when types.ts gets a value that is missing here. */
const oneOf = <T extends string>(values: Record<T, true>): Check => (v, where) => {
  if (typeof v !== 'string' || !Object.hasOwn(values, v)) fail(`${where} must be one of: ${Object.keys(values).join(', ')}`);
};
const list = (item: Check): Check => (v, where) => {
  if (!Array.isArray(v)) fail(`${where} must be a list`);
  v.forEach((x, i) => item(x, `${where} ${i + 1}`));
};
const triple: Check = (v, where) => {
  if (!Array.isArray(v) || v.length !== 3) fail(`${where} must be a list of three numbers`);
  v.forEach((x) => num(-1, 1)(x, where));
};
/** Settings of effects and transitions. Which ones exist is up to the catalogue. */
const params: Check = (v, where) => {
  if (!isObject(v)) fail(`${where} must be an object`);
  for (const [k, x] of Object.entries(v)) if (typeof x !== 'string' && !(typeof x === 'number' && Number.isFinite(x))) fail(`${where}: ${k} must be a number or a string`);
};

/** Checks the fields that are there; `required` ones have to be. */
function fields(v: unknown, checks: Record<string, Check | undefined>, where: string, required: readonly string[] = []) {
  if (!isObject(v)) fail(`${where} must be an object`);
  for (const key of required) if (!Object.hasOwn(v, key) || v[key] === undefined) fail(`${where}: ${key} is missing`);
  for (const [key, check] of Object.entries(checks)) if (Object.hasOwn(v, key) && v[key] !== undefined) check!(v[key], `${where}: ${key}`);
}
const object = <T>(checks: Fields<T>, required: readonly (keyof T & string)[] = []): Check => (v, where) => fields(v, checks as Record<string, Check>, where, required);

// ---------------------------------------------------------------- the known extension fields

const share = num(0, 1);
const position = num(-100, 100);
const seconds = num(0, MAX_TIME);
const hundred = num(-100, 100);

const ease = oneOf<Ease>({ linear: true, hold: true, easeIn: true, easeOut: true, easeInOut: true, backOut: true, elasticOut: true, bounceOut: true });
const blend = oneOf<BlendMode>({
  normal: true, multiply: true, screen: true, overlay: true, darken: true, lighten: true, 'color-dodge': true, 'color-burn': true,
  'hard-light': true, 'soft-light': true, difference: true, exclusion: true, hue: true, saturation: true, color: true, luminosity: true, add: true,
});
const keyframeList = list(object<Keyframe>({ t: num(-MAX_TIME, MAX_TIME), v: num(-1e6, 1e6), ease }, ['t', 'v']));
const keyframes = object<Record<AnimProp, unknown>>({
  x: keyframeList, y: keyframeList, scale: keyframeList, rotation: keyframeList, opacity: keyframeList, volume: keyframeList,
  pan: keyframeList, w: keyframeList, h: keyframeList, blur: keyframeList, size: keyframeList,
});
const anim = object<Anim>({ type: text, duration: seconds }, ['type', 'duration']);

const toneCurve: Check = (v, where) => {
  list((point, at) => { if (!Array.isArray(point) || point.length !== 2) fail(`${at} must be two numbers`); (point as unknown[]).forEach((n) => share(n, at)); })(v, where);
  (v as [number, number][]).forEach(([x], i, all) => { if (i && x <= all[i - 1][0]) fail(`${where} must go from dark to bright`); });
};
const speedCurve: Check = (v, where) => {
  list(object<{ at: number; v: number }>({ at: share, v: num(0.05, 100) }, ['at', 'v']))(v, where);
  const points = v as { at: number }[];
  if (points.length < 2 || points[0].at !== 0 || points[points.length - 1].at !== 1 || points.some((p, i) => i > 0 && p.at <= points[i - 1].at)) fail(`${where} must have rising points from 0 to 1`);
};

const visual: Fields<VisualProps> = {
  x: position, y: position, scale: num(0, 100), rotation: num(-1e6, 1e6), flipX: yesNo, flipY: yesNo, opacity: share,
  fit: oneOf<Fit>({ contain: true, cover: true, stretch: true }),
  crop: object<NonNullable<VisualProps['crop']>>({ l: num(0, 0.95), t: num(0, 0.95), r: num(0, 0.95), b: num(0, 0.95) }, ['l', 't', 'r', 'b']),
  radius: num(0, 0.5),
  border: object<NonNullable<VisualProps['border']>>({ width: share, color }, ['width', 'color']),
  shadow: object<NonNullable<VisualProps['shadow']>>({ blur: share, x: num(-2, 2), y: num(-2, 2), color, opacity: share }, ['blur', 'x', 'y', 'color', 'opacity']),
  blend,
  mask: object<Mask>({
    type: oneOf<Mask['type']>({ ellipse: true, rect: true, linear: true, heart: true, star: true }),
    x: position, y: position, w: num(0, 100), h: num(0, 100), rotation: num(-1e6, 1e6), feather: share, radius: share, invert: yesNo,
  }, ['type', 'x', 'y', 'w', 'h', 'rotation', 'feather']),
  color: object<ColorAdjust>({
    exposure: hundred, contrast: hundred, highlights: hundred, shadows: hundred, whites: hundred, blacks: hundred, temperature: hundred, tint: hundred,
    saturation: hundred, vibrance: hundred, hue: num(-180, 180), fade: num(0, 100), lift: triple, gamma: triple, gain: triple,
    curves: object<NonNullable<ColorAdjust['curves']>>({ rgb: toneCurve, r: toneCurve, g: toneCurve, b: toneCurve }),
  }),
  look: object<NonNullable<VisualProps['look']>>({ id: text, amount: share }, ['id', 'amount']),
  lut: object<NonNullable<VisualProps['lut']>>({ id: text, amount: share }, ['id', 'amount']),
  effects: list(object<NonNullable<VisualProps['effects']>[number]>({ id, type: text, enabled: yesNo, params }, ['id', 'type'])),
  chroma: object<NonNullable<VisualProps['chroma']>>({ color, similarity: share, smoothness: share, spill: share, edge: share }, ['color', 'similarity', 'smoothness', 'spill']),
  animIn: anim, animOut: anim, animLoop: anim, keyframes,
};

const placeBeforeSpeed = object<PlaceBeforeSpeed>({
  start: seconds, end: seconds, fadeIn: seconds, fadeOut: seconds, animIn: anim, animOut: anim, now: list(seconds),
  track: (v, where) => { list(whole(1, 1000))(v, where); if ((v as unknown[]).length !== 2) fail(`${where} must be two numbers`); },
}, ['start', 'now']);

const sound: Fields<SoundProps> = {
  volume: num(0, 2), fadeIn: seconds, fadeOut: seconds,
  muted: yesNo, pan: num(-1, 1), speed: num(0.05, 100), speedCurve, slowMotion: oneOf({ blend: true }), reverse: yesNo, keepPitch: yesNo,
  beforeSpeed: object<NonNullable<SoundProps['beforeSpeed']>>({
    in: seconds, out: seconds, speed: num(0.05, 100), speedCurve, fadeIn: seconds, fadeOut: seconds, animIn: anim, animOut: anim, keyframes,
    now: (v, where) => { list(seconds)(v, where); if ((v as unknown[]).length !== 2) fail(`${where} must be two times`); },
    over: (v, where) => { if (!isObject(v)) fail(`${where} must be an object`); for (const [key, x] of Object.entries(v)) placeBeforeSpeed(x, `${where}: ${key}`); },
  }, ['in', 'out', 'now']),
  audioFx: object<AudioFx>({
    voice: share, denoise: share, bass: num(-12, 12), mid: num(-12, 12), treble: num(-12, 12), compressor: share, reverb: share, echo: share,
    pitch: num(-12, 12), preset: text,
  }),
  beats: list(seconds),
  duck: object<NonNullable<SoundProps['duck']>>({ amount: num(0, 100), attack: num(0, 60), release: num(0, 60) }, ['amount', 'attack', 'release']),
  synced: object<NonNullable<SoundProps['synced']>>({ to: id, by: num(-MAX_TIME, MAX_TIME) }, ['to', 'by']),
};

const named = { name: text, group: text, disabled: yesNo };
const track = whole(1, 1000);

const clipFields: Fields<Clip> = {
  ...visual, ...sound, ...named,
  id, mediaId: id, start: seconds, in: seconds, out: seconds,
  transition: object<NonNullable<Clip['transition']>>({ type: text, duration: seconds, params }, ['type', 'duration']),
  backdrop: (v, where) => {
    const type = isObject(v) ? v.type : undefined;
    if (type === 'blur') fields(v, { amount: share }, where, ['amount']);
    else if (type === 'color') fields(v, { color }, where, ['color']);
    else fail(`${where} must be a blur or a colour`);
  },
};

const overlayFields: Fields<Overlay> = {
  ...visual, ...sound, ...named, pinned: yesNo,
  id, start: seconds, in: seconds, out: seconds, track, mediaId: id,
  kind: oneOf<Overlay['kind']>({ media: true, shape: true, adjust: true, blur: true }),
  shape: object<Shape>({
    type: oneOf<ShapeType>({
      rect: true, ellipse: true, triangle: true, star: true, heart: true, line: true, arrow: true, curvedArrow: true, bubble: true, ring: true,
      check: true, cross: true, burst: true, underline: true, progress: true,
    }),
    w: num(0, 100), h: num(0, 100), fill: color, stroke: color, strokeWidth: share, radius: num(0, 0.5),
  }, ['type', 'w', 'h']),
  blur: object<NonNullable<Overlay['blur']>>({
    style: oneOf({ blur: true, pixelate: true }), amount: share, shape: oneOf({ rect: true, ellipse: true }), w: num(0, 100), h: num(0, 100),
  }, ['style', 'amount', 'shape', 'w', 'h']),
};

const audioFields: Fields<AudioItem> = { ...sound, ...named, pinned: yesNo, id, mediaId: id, start: seconds, in: seconds, out: seconds, track, keyframes };

const titleStyle: Fields<TitleStyle> = {
  font: text, weight: num(1, 1000), italic: yesNo, underline: yesNo, uppercase: yesNo,
  align: oneOf({ left: true, center: true, right: true }),
  lineHeight: num(0.1, 10), letterSpacing: num(-1, 10), width: num(0.001, 10),
  gradient: object<NonNullable<TitleStyle['gradient']>>({ from: color, to: color, angle: num(-1e6, 1e6) }, ['from', 'to', 'angle']),
  stroke: object<NonNullable<TitleStyle['stroke']>>({ color, width: num(0, 10) }, ['color', 'width']),
  shadow: object<NonNullable<TitleStyle['shadow']>>({ color, opacity: share, blur: num(0, 10), x: num(-10, 10), y: num(-10, 10) }, ['color', 'opacity', 'blur', 'x', 'y']),
  glow: object<NonNullable<TitleStyle['glow']>>({ color, amount: num(0, 10) }, ['color', 'amount']),
  box: object<NonNullable<TitleStyle['box']>>({
    color, opacity: share, padX: num(0, 10), padY: num(0, 10), radius: num(0, 10), mode: oneOf({ block: true, line: true }),
  }, ['color', 'opacity', 'padX', 'padY', 'radius', 'mode']),
  highlight: object<NonNullable<TitleStyle['highlight']>>({
    mode: oneOf({ none: true, color: true, box: true, pop: true, reveal: true }), color,
  }, ['mode', 'color']),
};

const titleFields: Fields<Title> = {
  ...titleStyle, ...named, pinned: yesNo,
  id, text, start: seconds, end: seconds, x: num(-2, 3), y: num(-2, 3), color,
  size: (v, where) => { num(0, 2)(v, where); if (v === 0) fail(`${where} must be more than 0`); },
  track, rotation: num(-1e6, 1e6), opacity: share, scale: num(0, 100), blend, fadeIn: seconds, fadeOut: seconds,
  animIn: anim, animOut: anim, animLoop: anim, keyframes, caption: yesNo,
  // Below 0: words before the start of a title that was made shorter there.
  wordTimes: list(num(-MAX_TIME, MAX_TIME)),
  broken: object<NonNullable<Title['broken']>>({ maxChars: whole(1, 1000), maxLines: whole(1, 100), doubled: yesNo }, ['maxChars', 'maxLines']),
};

const markerFields: Fields<Marker> = { id, t: seconds, name: text, color, chapter: yesNo };
const trackFields: Fields<TrackMeta> = { name: text, muted: yesNo, solo: yesNo, hidden: yesNo, locked: yesNo, volume: num(0, 2), height: num(0, 10_000) };

const exportFields: Record<string, Check> = {
  quality: oneOf<NonNullable<ExportOptions['quality']>>({ draft: true, standard: true, high: true }),
  range: object<NonNullable<ExportOptions['range']>>({ start: seconds, end: seconds }, ['start', 'end']),
  height: whole(16, 7680),
  name: text,
  format: oneOf<ExportFormat>({ mp4: true, mp3: true, wav: true, gif: true }),
  loudness: num(-40, -5),
};

const dimension: Check = (v, where) => { whole(16, 7680)(v, where); if ((v as number) % 2) fail(`${where} must be an even number`); };
const eachValue = (check: Check): Check => (v, where) => {
  if (!isObject(v)) fail(`${where} must be an object`);
  for (const [k, x] of Object.entries(v)) check(x, `${where} ${k}`);
};
const lutTable: Check = (v, where) => {
  fields(v, { name: text, size: whole(2, 129), data: text }, where, ['name', 'size', 'data']);
  const { size, data } = v as { size: number; data: string };
  if (data.length !== 4 * size ** 3 || !/^[A-Za-z0-9+/]*$/.test(data)) fail(`${where} is damaged`);
};

const projectFields: Fields<Project> = {
  name: text, width: dimension, height: dimension, fps: num(1, 120),
  tracks: eachValue(object(trackFields)),
  background: color,
  master: object<NonNullable<Project['master']>>({ volume: num(0, 2) }),
  luts: eachValue(lutTable),
  blank: yesNo,
};

// ---------------------------------------------------------------- whole items

/** "Clip 2", or 'Title 1 ("Hello")': how people find the item again. */
const label = (kind: string, i: number, item: unknown) => {
  const words = isObject(item) && typeof item.text === 'string' ? item.text.trim().replace(/\s+/g, ' ') : '';
  return `${kind} ${i + 1}${words ? ` ("${words.length > 30 ? `${words.slice(0, 29)}…` : words}")` : ''}`;
};

function eachItem(value: unknown, listName: string, kind: string, check: (item: Record<string, unknown>, where: string) => void) {
  if (!Array.isArray(value)) fail(`"${listName}" must be a list`);
  const seen = new Set<unknown>();
  value.forEach((item, i) => {
    const where = label(kind, i, item);
    const itemId = isObject(item) && typeof item.id === 'string' ? item.id : undefined;
    try {
      if (!isObject(item)) fail(`${where} must be an object`);
      check(item, where);
      if (seen.has(item.id)) fail(`${where} has the same id as another one in "${listName}"`);
      seen.add(item.id);
    } catch (e) {
      throw e instanceof Invalid ? new Invalid(e.message, itemId) : e;
    }
  });
}

type Timed = Pick<Clip, 'mediaId' | 'start' | 'in' | 'out' | 'speed' | 'speedCurve'>;

function checkSpan(it: Omit<Timed, 'mediaId'>, where: string) {
  if (it.out <= it.in) fail(`${where} must end after it starts ("out" must be more than "in")`);
  if (itemEnd(it) > MAX_TIME) fail(`${where} ends too late: a video can be at most ${MAX_TIME / 3600} hours long`);
}

function checkMedia(it: Timed, where: string, media: MediaFacts, use: 'picture' | 'sound') {
  const m = media(it.mediaId);
  if (!m) fail(`${where} uses media that does not exist (${it.mediaId})`);
  if (m.deleted) fail(`${where} uses ${m.name}, which has been deleted`);
  if (use === 'picture' && m.type === 'audio') fail(`${where} needs a video or an image, but ${m.name} is a sound`);
  if (use === 'sound' && !m.hasAudio) fail(`${where} needs a file with sound, but ${m.name} has none`);
  if (m.type === 'image') {
    if (it.in !== 0) fail(`${where} shows the image ${m.name}, so "in" must be 0`);
  } else if (m.duration != null && it.out > m.duration + OUT_TOLERANCE) {
    fail(`${where} uses a part after the end of ${m.name}, which is ${m.duration} seconds long`);
  }
}

const TIMED = ['id', 'mediaId', 'start', 'in', 'out', 'volume', 'fadeIn', 'fadeOut'];
const as = <T>(item: Record<string, unknown>) => item as unknown as T;

function checkAll(input: unknown, media: MediaFacts) {
  if (!isObject(input)) fail('A project must be a JSON object');
  fields(input, projectFields as Record<string, Check>, 'The project', ['name', 'width', 'height', 'fps', 'clips', 'audio', 'titles']);

  eachItem(input.clips, 'clips', 'Clip', (item, where) => {
    fields(item, clipFields as Record<string, Check>, where, TIMED);
    checkMedia(as<Clip>(item), where, media, 'picture');
    checkSpan(as<Clip>(item), where);
  });
  checkOverlaps(input.clips as Clip[]);

  eachItem(input.audio, 'audio', 'Sound', (item, where) => {
    fields(item, audioFields as Record<string, Check>, where, TIMED);
    checkMedia(as<AudioItem>(item), where, media, 'sound');
    checkSpan(as<AudioItem>(item), where);
  });

  eachItem(input.titles, 'titles', 'Title', (item, where) => {
    fields(item, titleFields as Record<string, Check>, where, ['id', 'text', 'start', 'end', 'x', 'y', 'size', 'color']);
    const t = as<Title>(item);
    if (t.end <= t.start) fail(`${where} must end after it starts`);
  });

  if (input.overlays !== undefined) {
    const clipIds = new Set((input.clips as Clip[]).map((c) => c.id));
    eachItem(input.overlays, 'overlays', 'Overlay', (item, where) => {
      fields(item, overlayFields as Record<string, Check>, where, ['id', 'kind', 'track', 'start', 'in', 'out', 'volume', 'fadeIn', 'fadeOut']);
      const o = as<Overlay>(item);
      if (o.kind === 'media' && o.mediaId === undefined) fail(`${where}: mediaId is missing`);
      if (o.kind === 'shape' && !o.shape) fail(`${where}: shape is missing`);
      if (o.kind === 'blur' && !o.blur) fail(`${where}: blur is missing`);
      if (o.mediaId !== undefined) checkMedia(as<Timed>(item), where, media, 'picture');
      checkSpan(o, where);
      // The renderer keeps one decoder per item id for clips and overlays together.
      if (clipIds.has(o.id)) fail(`${where} has the same id as a clip`);
    });
  }
  if (input.markers !== undefined) eachItem(input.markers, 'markers', 'Marker', (item, where) => fields(item, markerFields as Record<string, Check>, where, ['id', 't', 'name']));
}

function checkOverlaps(clips: Clip[]) {
  const order = clips.map((clip, i) => ({ clip, i })).sort((a, b) => a.clip.start - b.clip.start);
  for (let k = 1; k < order.length; k++) {
    const a = order[k - 1], b = order[k];
    if (itemEnd(a.clip) > b.clip.start + OVERLAP_TOLERANCE) fail(`Clip ${a.i + 1} and clip ${b.i + 1} overlap`, b.clip.id);
  }
}
