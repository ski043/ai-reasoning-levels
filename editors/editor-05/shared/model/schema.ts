import { clipLength, MAX_SPEED, MIN_SPEED } from '../timeline/clip.ts';
import { isColor } from './colors.ts';
import type { AudioItem, Clip, MediaItem, Project, ProjectBody, Title } from './types.ts';

/**
 * Two jobs that belong together:
 *
 * `checkProject` decides whether a project may be saved. It looks closely at
 * the fields every editor shares. Other fields never make a project invalid.
 *
 * `cleanProject` prepares a saved project for the editor and the renderer.
 * Extensions with unusable values are left out there, so nothing that anybody
 * stored can break them. Fields this editor does not know are kept as they are.
 */

export const MAX_SIDE = 8192;
export const MAX_FPS = 240;
export const MAX_LENGTH = 24 * 3600;
export const LARGEST_ZOOM = 10;
/** Containers round their length, so the end may be missed by a little. */
const END_SLACK = 0.05;
const TOUCH_SLACK = 0.002;

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// ---- cleaning ------------------------------------------------------------------

/** Returns the usable value, or undefined to leave it out. */
type Clean = (v: unknown) => unknown;

const num = (lo: number, hi: number): Clean => (v) => (isNumber(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const whole = (lo: number, hi: number): Clean => (v) => (isNumber(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : undefined);
const flag: Clean = (v) => (typeof v === 'boolean' ? v : undefined);
const text = (max = 400): Clean => (v) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const color: Clean = (v) => (isColor(v) ? v : undefined);
const oneOf = (...options: string[]): Clean => (v) => (typeof v === 'string' && options.includes(v) ? v : undefined);
const orNull = (check: Clean): Clean => (v) => (v === null ? null : check(v));
const list = (check: Clean, max = 100000): Clean => (v) => (Array.isArray(v) ? v.slice(0, max).map(check).filter((x) => x !== undefined) : undefined);
const tuple = (length: number, check: Clean): Clean => (v) => {
  if (!Array.isArray(v) || v.length !== length) return undefined;
  const all = v.map(check);
  return all.includes(undefined) ? undefined : all;
};
const record = (check: Clean): Clean => (v) => {
  if (!isDict(v)) return undefined;
  const all: Dict = {};
  for (const [k, value] of Object.entries(v)) {
    const good = check(value);
    if (good !== undefined) all[k] = good;
  }
  return all;
};
/** Known keys are checked, others stay. Without a required key the whole object goes. */
const shape = (fields: Record<string, Clean>, required: string[] = []): Clean => (v) => {
  if (!isDict(v)) return undefined;
  const all: Dict = { ...v };
  for (const [key, check] of Object.entries(fields)) {
    if (!(key in all)) continue;
    const good = check(all[key]);
    if (good === undefined) delete all[key];
    else all[key] = good;
  }
  return required.every((key) => all[key] !== undefined) ? all : undefined;
};

const amount = num(-1, 1);
const part = num(0, 1);
const seconds = num(0, MAX_LENGTH);
const place = num(-50, 50);

const ease = oneOf('linear', 'hold', 'in', 'out', 'inOut', 'back', 'bounce', 'expo');
const keyframes: Clean = (v) => {
  const all = record(list(shape({ t: num(-MAX_LENGTH, MAX_LENGTH), v: num(-1e5, 1e5), e: ease }, ['t', 'v'])))(v) as Record<string, { t: number }[]> | undefined;
  if (!all) return undefined;
  for (const [k, points] of Object.entries(all)) {
    if (points.length === 0) delete all[k];
    else points.sort((a, b) => a.t - b.t);
  }
  return all;
};
const motion = shape({ type: text(40), duration: num(0.01, 60), amount: num(0, 5), by: oneOf('block', 'line', 'word', 'char') }, ['type', 'duration']);
const anim = shape({ in: motion, out: motion, loop: motion });
const blend = oneOf('normal', 'multiply', 'screen', 'overlay', 'softlight', 'hardlight', 'darken', 'lighten', 'add', 'difference', 'exclusion', 'colordodge', 'colorburn', 'luminosity', 'color');

/** The way of a thing: rows of five numbers, the first ones in order. */
const path: Clean = (v) => {
  const all = list(num(-1e7, 1e7), 5_000_000)(v) as number[] | undefined;
  if (!all || all.length === 0 || all.length !== (v as unknown[]).length || all.length % 5 !== 0) return undefined;
  for (let i = 0; i < all.length; i += 5) if ((i > 0 && all[i] <= all[i - 5]) || all[i + 3] <= 0) return undefined;
  return all;
};
const follow: Clean = (v) => {
  const good = shape({ thing: text(80), at: tuple(4, num(-1e5, 1e5)), grow: flag, turn: flag }, ['thing', 'at'])(v) as { at: number[] } | undefined;
  return good && good.at[2] > 0 ? good : undefined;
};

const item = { lane: whole(1, 100000), name: text(), disabled: flag, group: text(80) };
const visual = { scale: num(0, 100), rotation: num(-36000, 36000), opacity: part, blend, anim, keys: keyframes, follow };

const curve = list(tuple(2, part), 32);
const wheel = tuple(3, amount);
const grade = shape({
  exposure: amount, contrast: amount, highlights: amount, shadows: amount, whites: amount, blacks: amount, temperature: amount, tint: amount,
  saturation: amount, vibrance: amount, hue: amount, fade: amount, sharpen: amount, lift: wheel, gamma: wheel, gain: wheel,
  curves: shape({ m: curve, r: curve, g: curve, b: curve }),
});
const look = shape({ id: text(80), amount: part }, ['id', 'amount']);
const mask = shape({
  shape: oneOf('rect', 'ellipse', 'linear', 'mirror', 'heart', 'star'), x: place, y: place, w: num(0, 50), h: num(0, 50), rotation: num(-36000, 36000), feather: part, radius: part, invert: flag,
}, ['shape', 'x', 'y', 'w', 'h']);
const effects = list(shape({
  id: text(80), type: text(40), off: flag, p: record((v) => (isNumber(v) || typeof v === 'boolean' || typeof v === 'string' ? v : undefined)), area: mask, follow, by: text(80),
}, ['id', 'type', 'p']), 40);

const audio = shape({
  pan: amount, pitch: num(-24, 24), low: amount, mid: amount, high: amount, denoise: flag, enhance: flag, effect: text(40), effectAmount: part, duck: flag, role: oneOf('voice', 'music', 'effect'),
});
const use = {
  speed: num(MIN_SPEED, MAX_SPEED), ramp: list(shape({ p: part, v: num(MIN_SPEED, MAX_SPEED) }, ['p', 'v']), 64), reverse: flag, keepPitch: flag, muted: flag, audio,
};
const crop: Clean = (v) => {
  const c = shape({ l: num(0, 0.98), t: num(0, 0.98), r: num(0, 0.98), b: num(0, 0.98) }, ['l', 't', 'r', 'b'])(v) as { l: number; t: number; r: number; b: number } | undefined;
  return c && c.l + c.r < 0.99 && c.t + c.b < 0.99 ? c : undefined;
};
const take = shape({ mediaId: text(200), shift: num(-1e6, 1e6) }, ['mediaId', 'shift']);
const softShadow = shape({ size: part, opacity: part }, ['size', 'opacity']);

const clipFields = {
  ...item, ...visual, ...use, x: place, y: place, fit: oneOf('fit', 'fill', 'stretch'), crop, flipX: flag, flipY: flag, radius: part,
  border: shape({ width: num(0, 1), color }, ['width', 'color']), shadow: softShadow, backdrop: shape({ kind: oneOf('blur', 'color'), amount: part, color }, ['kind']),
  color: grade, look, effects, chroma: shape({ color, similarity: part, smoothness: part, spill: part }, ['color', 'similarity', 'smoothness', 'spill']), mask, steady: part,
  hold: shape({ thing: text(80), x: part, y: part, calm: part }, ['thing']),
  transition: shape({ type: text(40), duration: num(0, 60) }, ['type', 'duration']), sound: take, takes: list(take, 64),
};
const base = { id: text(200), mediaId: text(200), start: seconds, in: seconds, out: num(0, 1e7), volume: num(0, 2), fadeIn: num(0, 1e6), fadeOut: num(0, 1e6) };
const baseKeys = ['id', 'mediaId', 'start', 'in', 'out'];

const defaults = (values: Dict, check: Clean): Clean => (v) => check(isDict(v) ? { ...values, ...v } : v);
const mediaDefaults = { volume: 1, fadeIn: 0, fadeOut: 0 };
const overlay = defaults(mediaDefaults, shape({ ...base, ...clipFields }, baseKeys));
const longer = (check: Clean): Clean => (v) => {
  const good = check(v) as { start: number; end: number } | undefined;
  return good && good.end > good.start ? good : undefined;
};

const textStyle = {
  font: text(80), weight: num(100, 900), italic: flag, underline: flag, upper: flag, align: oneOf('left', 'center', 'right'), tracking: num(-0.5, 5), leading: num(0.3, 5),
  gradient: shape({ from: color, to: color, angle: num(-3600, 3600) }, ['from', 'to', 'angle']), stroke: shape({ color, width: num(0, 1) }, ['color', 'width']),
  shadow: shape({ color, x: num(-5, 5), y: num(-5, 5), blur: num(0, 5), opacity: part }, ['color', 'x', 'y', 'blur', 'opacity']), glow: shape({ color, size: num(0, 5) }, ['color', 'size']),
  box: shape({ color, opacity: part, padX: num(0, 5), padY: num(0, 5), radius: num(0, 5), perLine: flag }, ['color', 'opacity', 'padX', 'padY', 'radius']),
};
const fades = { fadeIn: num(0, 1e6), fadeOut: num(0, 1e6) };
const titleFields = { ...item, ...visual, ...textStyle, ...fades, x: place, y: place, boxWidth: num(0.01, 20), anchor: oneOf('left', 'right') };
const shapeItem = longer(shape({
  ...item, ...visual, ...fades, id: text(200), start: seconds, end: seconds, x: place, y: place, w: num(0, 50), h: num(0, 50),
  kind: oneOf('rect', 'ellipse', 'triangle', 'star', 'heart', 'polygon', 'line', 'arrow', 'curvedArrow', 'bubble', 'check', 'cross', 'burst', 'frame', 'underline', 'circleHand', 'progress'),
  fill: orNull(color), fillOpacity: part, stroke: orNull(shape({ color, width: num(0, 1) }, ['color', 'width'])), radius: part, points: whole(3, 60), shadow: softShadow,
}, ['id', 'start', 'end', 'x', 'y', 'w', 'h', 'kind']));
const adjustment = longer(shape({
  ...item, ...fades, id: text(200), start: seconds, end: seconds, color: grade, look, effects, opacity: part, region: mask, keys: keyframes, follow,
  zoom: shape({ x: part, y: part, by: num(1, LARGEST_ZOOM), move: oneOf('soft', 'quick', 'even'), calm: part }, ['x', 'y', 'by']),
}, ['id', 'start', 'end']));
const cue = longer(shape({
  id: text(200), start: seconds, end: seconds, text: text(4000), words: list(shape({ s: seconds, e: seconds, w: text(200) }, ['s', 'e', 'w'])),
}, ['id', 'start', 'end', 'text']));
const captionStyle = shape({
  ...textStyle, x: place, y: place, size: num(0.001, 5), color, boxWidth: num(0.01, 20), highlight: shape({ mode: oneOf('none', 'color', 'box', 'pop', 'reveal'), color }, ['mode', 'color']),
}, ['x', 'y', 'size', 'color']);
const lut: Clean = (v) => {
  const good = shape({ id: text(80), name: text(), size: whole(2, 65), data: text(2_000_000) }, ['id', 'name', 'size', 'data'])(v) as { size: number; data: string } | undefined;
  return good && Math.floor((good.data.replace(/=+$/, '').length * 3) / 4) >= good.size ** 3 * 3 ? good : undefined;
};

const extensions: Record<string, Clean> = {
  overlays: list(overlay), shapes: list(shapeItem), adjustments: list(adjustment),
  captions: shape({ cues: list(cue), style: captionStyle, hidden: flag }, ['cues', 'style']),
  markers: list(shape({ id: text(200), t: seconds, name: text(), color, chapter: flag, on: text(200) }, ['id', 't', 'name'])),
  tracks: record(shape({ muted: flag, solo: flag, hidden: flag, locked: flag, volume: num(0, 2) })),
  background: color, master: shape({ volume: num(0, 2), duckAmount: part }), luts: list(lut, 60),
  things: list(shape({ id: text(80), mediaId: text(200), name: text(), path, marks: list(num(0, 1e7), 1000), ratio: num(0.01, 100) }, ['id', 'mediaId', 'path']), 2000),
};

const clipItem = shape(clipFields);
const audioItem = shape({ ...item, ...use, keys: keyframes, beats: list(seconds) });
const titleItem = shape(titleFields);

/** Later lists point at items by their id, so every id may appear only once. */
function uniqueIds(items: { id: string }[], seen: Set<string>): void {
  for (const one of items) {
    if (seen.has(one.id)) {
      let n = 2;
      while (seen.has(`${one.id}~${n}`)) n++;
      one.id = `${one.id}~${n}`;
    }
    seen.add(one.id);
  }
}

export function cleanProject<T extends ProjectBody>(raw: T): T {
  const p: Dict = { ...(raw as unknown as Dict) };
  p.clips = raw.clips.map((c) => clipItem(c));
  p.audio = raw.audio.map((a) => audioItem(a));
  p.titles = raw.titles.map((t) => titleItem(t));
  for (const [key, check] of Object.entries(extensions)) {
    if (!(key in p)) continue;
    const good = check(p[key]);
    if (good === undefined) delete p[key];
    else p[key] = good;
  }
  const project = p as unknown as T;
  const seen = new Set<string>();
  for (const items of [project.clips, project.audio, project.titles, project.overlays, project.shapes, project.adjustments, project.captions?.cues, project.markers]) if (items) uniqueIds(items, seen);
  return project;
}

// ---- checking ------------------------------------------------------------------

class Problem extends Error {}
const fail = (message: string): never => { throw new Problem(message); };

function need(o: Dict, key: string, where: string, lo = -Infinity, hi = Infinity): number {
  const v = o[key];
  if (v === undefined) return fail(`${where}: “${key}” is missing.`);
  if (!isNumber(v)) return fail(`${where}: “${key}” must be a number.`);
  if (v < lo || v > hi) return fail(`${where}: “${key}” must be ${hi === Infinity ? `${lo} or more` : `from ${lo} to ${hi}`}, but it is ${v}.`);
  return v;
}

function needText(o: Dict, key: string, where: string, empty: boolean): string {
  const v = o[key];
  if (v === undefined) return fail(`${where}: “${key}” is missing.`);
  if (typeof v !== 'string') return fail(`${where}: “${key}” must be a text.`);
  if (!empty && !v) return fail(`${where}: “${key}” must not be empty.`);
  return v;
}

function needList(o: Dict, key: string): Dict[] {
  const v = o[key];
  if (v === undefined) return fail(`“${key}” is missing.`);
  if (!Array.isArray(v)) return fail(`“${key}” must be a list.`);
  v.forEach((one, i) => { if (!isDict(one)) fail(`“${key}”, item ${i + 1} must be an object.`); });
  return v as Dict[];
}

export type FindMedia = (id: string) => Pick<MediaItem, 'name' | 'type' | 'duration' | 'hasAudio'> | undefined;

/** The part of a file an item uses has to exist. */
function checkUse(o: Dict, where: string, find: FindMedia, sound: boolean): void {
  const media = find(needText(o, 'mediaId', where, false)) ?? fail(`${where} uses a file that does not exist.`);
  need(o, 'start', where, 0);
  const from = need(o, 'in', where, 0);
  const to = need(o, 'out', where, 0);
  need(o, 'volume', where, 0, 2);
  need(o, 'fadeIn', where, 0);
  need(o, 'fadeOut', where, 0);
  if (to <= from) fail(`${where}: “out” must be after “in”.`);
  if (sound) {
    if (!media.hasAudio) fail(`${where}: “${media.name}” has no sound.`);
  } else if (media.type === 'audio') fail(`${where}: “${media.name}” is a sound. It belongs into “audio”.`);
  if (media.type === 'image') {
    if (from !== 0) fail(`${where}: “in” must be 0 for an image.`);
  } else if (to > (media.duration ?? 0) + END_SLACK) {
    fail(`${where} uses a part outside the file: “${media.name}” is ${(media.duration ?? 0).toFixed(2)} s long, but “out” is ${to}.`);
  }
}

/** Says in words what is wrong with a project, or null if it can be saved. */
export function checkProject(raw: unknown, find: FindMedia): string | null {
  try {
    if (!isDict(raw)) return 'The project must be a JSON object.';
    needText(raw, 'name', 'Project', true);
    for (const key of ['width', 'height']) if (!Number.isInteger(need(raw, key, 'Project', 2, MAX_SIDE))) return `Project: “${key}” must be a whole number.`;
    need(raw, 'fps', 'Project', 1, MAX_FPS);
    const clips = needList(raw, 'clips');
    const sounds = needList(raw, 'audio');
    const titles = needList(raw, 'titles');
    const called = (kind: string, o: Dict, i: number) => `${kind} ${i + 1}${typeof o.id === 'string' && o.id ? ` (${o.id.slice(0, 40)})` : ''}`;
    clips.forEach((o, i) => { needText(o, 'id', called('Clip', o, i), false); checkUse(o, called('Clip', o, i), find, false); });
    sounds.forEach((o, i) => { needText(o, 'id', called('Audio', o, i), false); checkUse(o, called('Audio', o, i), find, true); });
    titles.forEach((o, i) => {
      const where = called('Title', o, i);
      needText(o, 'id', where, false);
      needText(o, 'text', where, true);
      const start = need(o, 'start', where, 0);
      if (need(o, 'end', where, 0) <= start) fail(`${where}: “end” must be after “start”.`);
      need(o, 'x', where);
      need(o, 'y', where);
      if (need(o, 'size', where, 0, 20) === 0) fail(`${where}: “size” must be more than 0.`);
      if (!isColor(o.color)) fail(o.color === undefined ? `${where}: “color” is missing.` : `${where}: “color” must be a colour like #ffffff.`);
    });

    // From here on only usable extensions count, exactly like in the export.
    const project = cleanProject(raw as unknown as Project);
    project.overlays?.forEach((o, i) => checkUse(o as unknown as Dict, called('Overlay', o as unknown as Dict, i), find, false));
    for (const c of [...project.clips, ...(project.overlays ?? [])]) for (const other of recordingsOf(c)) if (!find(other)) fail(`Clip “${c.id}” knows a recording that does not exist.`);
    const sorted = project.clips.map((clip) => ({ clip, start: clip.start, end: clip.start + clipLength(clip) })).sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].start < sorted[i - 1].end - TOUCH_SLACK) return `The clips “${sorted[i - 1].clip.id}” and “${sorted[i].clip.id}” overlap.`;
    }
    const end = Math.max(0, ...lastEnds(project));
    if (end > MAX_LENGTH) return 'A project can be at most 24 hours long.';
    return null;
  } catch (error) {
    if (error instanceof Problem) return error.message;
    throw error;
  }
}

function* lastEnds(p: Project): Generator<number> {
  for (const c of [...p.clips, ...(p.overlays ?? []), ...p.audio] as (Clip | AudioItem)[]) yield c.start + clipLength(c);
  for (const t of [...p.titles, ...(p.shapes ?? []), ...(p.adjustments ?? [])] as Title[]) yield t.end;
}

/** Other recordings a clip can show, or takes its sound from. */
const recordingsOf = (c: Clip): string[] => [...(c.sound ? [c.sound] : []), ...(c.takes ?? [])].map((t) => t.mediaId);

/** Every file a project uses. */
export function mediaOf(project: ProjectBody): Set<string> {
  const ids = new Set<string>();
  for (const items of [project.clips, project.audio, project.overlays ?? []]) for (const one of items) ids.add(one.mediaId);
  for (const clips of [project.clips, project.overlays ?? []]) for (const one of clips) for (const id of recordingsOf(one)) ids.add(id);
  return ids;
}
