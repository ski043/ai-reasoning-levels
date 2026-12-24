// What someone would like to know before exporting: things that are easy to miss and annoying to find in the finished file.
import { anyEnd, compileProject, frameToTime, propAt, type CompiledProject } from '@shared/timing';
import { layoutTitle, type Ctx2D } from '@shared/render';
import { naturalSize, placeItem } from '@shared/render/placement';
import type { AnyItem, MediaItem, Overlay, Project, Title } from '@shared/types';
import { allItems, captionsOf, isEmptyProject, trackRows, type TrackRow } from '../../edit/ops';
import { rowName } from '../../timeline/layout';
import { formatDuration } from '../../ui';
import { NAMES, plural } from '../words';

export type FixId = 'close-gaps' | 'loudness' | 'unsolo' | 'show-tracks' | 'end' | 'tall' | 'gif-part' | 'storage' | 'fill' | 'lower';
export interface Finding {
  id: string;
  /** problem: the video will hardly be as wanted. note: worth a look. */
  tone: 'problem' | 'note';
  title: string;
  detail?: string;
  /** Where to look, in seconds, and what to select there. */
  at?: number;
  ids?: string[];
  fix?: { id: FixId; label: string };
}
export interface Range { start: number; end: number }
/** Findings about the picture mean nothing for a sound file. */
export const ABOUT_PICTURE = new Set(['gaps', 'tail', 'flash', 'outside', 'cut-off', 'strips', 'captions', 'hidden']);
interface Input {
  project: Project;
  media: (id: string) => MediaItem | undefined;
  /** For measuring text. */
  ctx: Ctx2D | null;
  range?: Range;
}

const quote = (text: string) => { const line = text.trim().replace(/\s+/g, ' '); return `“${line.length > 32 ? `${line.slice(0, 30)}…` : line}”`; };
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const inside = (r: Range, start: number, end: number) => end > r.start + 1e-6 && start < r.end - 1e-6;
/** "Titles", "Titles and 3 others" */
const names = (list: string[]) => (list.length < 3 ? list.join(' and ') : `${list[0]} and ${list.length - 1} others`);

export function findProblems({ project: p, media, ctx, range }: Input): Finding[] {
  if (isEmptyProject(p)) return [];
  const cp = compileProject(p), part = range ?? { start: 0, end: cp.duration };
  return [...files(p, media, part), ...tracks(p), ...gaps(cp, part), ...flashes(cp, part), ...titlesOutside(cp, ctx, part), ...picturesOnTop(cp, media, part), ...captions(p, part)];
}

// ---------------------------------------------------------------- files

const spanOf = (x: AnyItem): Range => ({ start: x.start, end: anyEnd(x) });

function files(p: Project, media: Input['media'], part: Range): Finding[] {
  const kinds: Record<'missing' | 'failed' | 'pending', AnyItem[]> = { missing: [], failed: [], pending: [] };
  for (const { item } of allItems(p)) {
    const { start, end } = spanOf(item), id = 'mediaId' in item ? item.mediaId : undefined;
    if (!id || item.disabled || !inside(part, start, end)) continue;
    const m = media(id);
    if (!m) kinds.missing.push(item);
    else if (m.derived.audio === 'failed' || m.derived.video === 'failed') kinds.failed.push(item);
    else if (m.derived.audio === 'pending') kinds.pending.push(item);
  }
  const nameOf = (x: AnyItem) => media(('mediaId' in x && x.mediaId) || '')?.name ?? x.name ?? 'a file';
  const files = (list: AnyItem[]) => names([...new Set(list.map(nameOf))]);
  const at = (list: AnyItem[]) => ({ at: list[0].start, ids: list.map((x) => x.id) });
  return [
    ...(kinds.missing.length ? [{ id: 'missing', tone: 'problem', title: `${plural(kinds.missing.length, 'item')} without a file`, detail: 'The file was deleted. These places stay empty in the video.', ...at(kinds.missing) } as const] : []),
    ...(kinds.failed.length ? [{ id: 'failed', tone: 'problem', title: `Part of ${files(kinds.failed)} could not be read`, detail: 'Look at that place before you export; importing the file again may help.', ...at(kinds.failed) } as const] : []),
    ...(kinds.pending.length ? [{ id: 'pending', tone: 'note', title: `${files(kinds.pending)} is still being prepared`, detail: 'The export waits for it and starts a little later.', ...at(kinds.pending) } as const] : []),
  ];
}

// ---------------------------------------------------------------- tracks

const trackName = (r: TrackRow) => (r.lane === 'main' && !r.meta.name ? 'the main track' : rowName(r));

function tracks(p: Project): Finding[] {
  const rows = trackRows(p), out: Finding[] = [], solo = rows.filter((r) => r.meta.solo);
  if (solo.length) out.push({ id: 'solo', tone: 'problem', title: `Only ${names(solo.map(trackName))} can be heard`, detail: 'Solo is on, so every other track is silent in the video.', fix: { id: 'unsolo', label: 'Turn solo off' } });
  const hidden = rows.filter((r) => r.meta.hidden && r.items.length > 0);
  if (hidden.length) out.push({ id: 'hidden', tone: 'note', title: `${upper(names(hidden.map(trackName)))} ${hidden.length > 1 ? 'are' : 'is'} hidden`, detail: 'What lies there will not be in the video.', fix: { id: 'show-tracks', label: 'Show again' } });
  return out;
}

// ---------------------------------------------------------------- empty and very short pictures

/** Stretches without a picture on the main track, in seconds. Title cards and pictures laid over a gap are on purpose. */
export function emptyParts(cp: CompiledProject): Range[] {
  if (!cp.main.length) return [];
  const out: Range[] = [], sorted = [...cp.main].sort((a, b) => a.f0 - b.f0);
  const covered = (a: number, b: number) => cp.upper.some((u) => u.f0 <= a && u.f1 >= b && !(u.item as Title).caption && (u.kind === 'title' || ['media', 'shape'].includes((u.item as { kind: string }).kind)));
  let end = 0;
  const add = (a: number, b: number) => { if (b > a && !covered(a, b)) out.push({ start: frameToTime(a, cp.project.fps), end: frameToTime(b, cp.project.fps) }); };
  for (const x of sorted) { add(end, x.f0); end = Math.max(end, x.f1); }
  add(end, cp.frames);
  return out;
}

function gaps(cp: CompiledProject, part: Range): Finding[] {
  const all = emptyParts(cp).filter((g) => inside(part, g.start, g.end));
  if (!all.length) return [];
  const last = all.at(-1)!, tail = last.end >= cp.duration - 1e-3 ? all.pop()! : null, out: Finding[] = [];
  const colour = (cp.project.background ?? '#000000').toLowerCase() === '#000000' ? 'black' : 'empty';
  if (all.length) {
    const [first] = all, length = all.reduce((n, g) => n + g.end - g.start, 0);
    out.push({
      id: 'gaps', tone: 'problem', at: first.start, fix: { id: 'close-gaps', label: all.length > 1 ? 'Close gaps' : 'Close gap' },
      title: all.length > 1 ? `${all.length} gaps between clips` : `A gap at ${formatDuration(first.start)}`, detail: `The picture is ${colour} there, for ${lengthOf(length)}${all.length > 1 ? ' in all' : ''}.`,
    });
  }
  if (tail) out.push({ id: 'tail', tone: 'note', at: tail.start, title: `The last ${lengthOf(tail.end - tail.start)} have no picture`, detail: 'Sound or titles go on after the last clip.', fix: { id: 'end', label: 'End with the video' } });
  return out;
}
const lengthOf = (s: number) => (s < 9.95 ? `${Number(s.toFixed(1))} seconds` : formatDuration(s));

/** Leftovers of a cut: clips so short that they look like a flicker. */
function flashes(cp: CompiledProject, part: Range): Finding[] {
  const { fps } = cp.project, short = cp.main.filter((x) => x.f1 - x.f0 <= Math.max(2, Math.round(fps * 0.08)) && inside(part, x.item.start, x.item.start + x.len));
  if (!short.length) return [];
  const frames = short[0].f1 - short[0].f0;
  return [{ id: 'flash', tone: 'note', at: short[0].item.start, ids: [short[0].item.id], title: `${short.length > 1 ? `${short.length} clips are` : 'A clip is'} very short`, detail: `At ${formatDuration(short[0].item.start)} one lasts only ${plural(frames, 'frame')}, perhaps left over from a cut.` }];
}

// ---------------------------------------------------------------- pictures on top

/** Parts of an item's length at which to look. What flies in or rolls through is outside for a while on purpose. */
const MOMENTS = [0.1, 0.3, 0.5, 0.7, 0.9];

/** Along one axis, as parts of the picture: how far something goes over the edge on either side, negative where it ends before it. */
const over = (centre: number, length: number, full: number): [number, number] => [(length / 2 - centre) / full, (centre + length / 2) / full - 1];
const covers = ([a, b]: [number, number]) => a > -0.01 && b > -0.01;

/** Videos and pictures that lie over the edge, or that are as large as they come and still leave strips of what is below. */
function picturesOnTop(cp: CompiledProject, media: Input['media'], part: Range): Finding[] {
  const { width: W, height: H } = cp.project, cutOff: Overlay[] = [], strips: Overlay[] = [];
  let beside = false;
  for (const u of cp.upper) {
    const o = u.item as Overlay, natural = u.kind === 'overlay' && o.kind === 'media' ? naturalSize(o, media) : null;
    // A mask decides by itself what is seen.
    if (!natural || o.mask || !inside(part, o.start, o.start + u.len)) continue;
    const edges = MOMENTS.map((m) => {
      const at = placeItem(o, u.len * m, natural, W, H), turn = (at.rotation * Math.PI) / 180, c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn));
      return { x: over(at.x, at.w * c + at.h * s, W), y: over(at.y, at.w * s + at.h * c, H), centred: Math.abs(at.x / W - 0.5) < 0.02 && Math.abs(at.y / H - 0.5) < 0.02 };
    });
    if (edges.every(({ x, y }) => [x, y].some((e) => !covers(e) && Math.max(...e) > 0.01))) cutOff.push(o);
    else if (!media(o.mediaId!)!.alpha && edges.every(({ x, y, centred }) => centred && covers(x) !== covers(y) && Math.min(...x, ...y) < -0.015)) {
      if (!strips.length) beside = covers(edges[0].y);
      strips.push(o);
    }
  }
  const words = (list: Overlay[]) => ({ at: list[0].start + 0.5 * anyLength(list[0]), ids: list.map((o) => o.id), name: quote(media(list[0].mediaId!)!.name), more: list.length - 1 });
  const out: Finding[] = [];
  if (cutOff.length) {
    const { name, more, ...where } = words(cutOff);
    out.push({ id: 'cut-off', tone: 'note', ...where, title: `${name} sticks out of the picture`, detail: more ? `So ${more > 1 ? 'do' : 'does'} ${plural(more, 'other item')} on top.` : 'Part of it is cut off at the edge.' });
  }
  if (strips.length) {
    const { name, more, ...where } = words(strips);
    out.push({ id: 'strips', tone: 'note', ...where, title: more ? `${strips.length} ${NAMES.uppers} do not fill the picture` : `${name} does not fill the picture`, detail: `What lies below shows ${beside ? 'on both sides' : 'above and below'}.`, fix: { id: 'fill', label: NAMES.fill } });
  }
  return out;
}
const anyLength = (x: AnyItem) => anyEnd(x) - x.start;

// ---------------------------------------------------------------- titles and captions

/** How far the title reaches over the edge of the picture, as a part of the picture, at `local` seconds. */
function overhang(cp: CompiledProject, t: Title, local: number, ctx: Ctx2D): number {
  const { width: W, height: H } = cp.project, at = (prop: 'x' | 'y' | 'scale' | 'rotation', fallback: number) => propAt(t, prop, local, fallback);
  const { box } = layoutTitle(t, cp.project, ctx), scale = at('scale', 1), turn = (at('rotation', 0) * Math.PI) / 180;
  const x = at('x', 0.5) * W, y = at('y', 0.5) * H, w = (box.w * scale) / 2, h = (box.h * scale) / 2;
  const reachX = Math.abs(w * Math.cos(turn)) + Math.abs(h * Math.sin(turn)), reachY = Math.abs(w * Math.sin(turn)) + Math.abs(h * Math.cos(turn));
  return Math.max((reachX - x) / W, (x + reachX - W) / W, (reachY - y) / H, (y + reachY - H) / H);
}

function titlesOutside(cp: CompiledProject, ctx: Ctx2D | null, part: Range): Finding[] {
  if (!ctx) return [];
  const out = cp.upper.filter((u) => u.kind === 'title' && inside(part, u.item.start, (u.item as Title).end) && MOMENTS.every((x) => overhang(cp, u.item as Title, u.len * x, ctx) > 0.005)).map((u) => u.item as Title);
  if (!out.length) return [];
  out.sort((a, b) => a.start - b.start);
  const more = out.length - 1;
  return [{ id: 'outside', tone: 'problem', at: (out[0].start + out[0].end) / 2, ids: [out[0].id], title: `${quote(out[0].text)} sticks out of the picture`, detail: more ? `So ${more > 1 ? 'do' : 'does'} ${plural(more, 'other title')}.` : 'Part of the text is cut off at the edge.' }];
}

function captions(p: Project, part: Range): Finding[] {
  const list = captionsOf(p).filter((c) => !c.disabled && inside(part, c.start, c.end)), frame = 1 / p.fps;
  const double = list.filter((c, i) => i > 0 && c.start < list[i - 1].end - frame);
  if (!double.length) return [];
  return [{ id: 'captions', tone: 'problem', at: double[0].start, ids: [double[0].id], title: `${plural(double.length, 'caption')} start${double.length === 1 ? 's' : ''} before the one before has ended`, detail: `The first is ${quote(double[0].text)} at ${formatDuration(double[0].start)}.` }];
}

// ---------------------------------------------------------------- loudness

/** `ids`: music that is to be lowered while people speak, but is not where they do. */
export function loweringFinding(p: Project, ids: readonly string[], media: Input['media'], range?: Range): Finding | null {
  const list = p.audio.filter((a) => ids.includes(a.id) && (!range || inside(range, a.start, anyEnd(a))));
  if (!list.length) return null;
  const name = quote(media(list[0].mediaId)?.name ?? 'The music');
  return { id: 'lowering', tone: 'note', ids: list.map((a) => a.id), at: list[0].start, title: `${list.length > 1 ? 'Music is' : `${name} is`} loud while people speak`, detail: '“Lower while people speak” is on, but the volume line no longer fits what is said.', fix: { id: 'lower', label: 'Update' } };
}

/** YouTube plays everything at about this level, but only ever turns videos down. */
export function loudnessFinding(lufs: number | null, target: number): Finding | null {
  if (lufs === null) return null;
  const off = lufs - target;
  if (off < -5) return { id: 'loudness', tone: 'problem', title: 'The sound is quiet', detail: `It is ${Math.round(-off)} dB below what is usual on YouTube, and YouTube does not turn it up.`, fix: { id: 'loudness', label: NAMES.loudness } };
  if (off > 4) return { id: 'loudness', tone: 'note', title: 'The sound is very loud', detail: `YouTube will turn it down by about ${Math.round(off)} dB.`, fix: { id: 'loudness', label: NAMES.loudness } };
  return null;
}

// ---------------------------------------------------------------- what was chosen in the window

const SHORT = 180;
/** Shorts have to be tall and at most three minutes long. */
export function shortsFindings(p: Pick<Project, 'width' | 'height'>, length: number): Finding[] {
  return [
    ...(p.height > p.width ? [] : [{ id: 'shape', tone: 'problem', title: 'Shorts are tall, this video is not', detail: 'It would be shown small, or as an ordinary video.', fix: { id: 'tall', label: 'Change to 9:16' } } as const]),
    ...(length <= SHORT ? [] : [{ id: 'long', tone: 'problem', title: 'Shorts are at most 3 minutes long', detail: `This is ${formatDuration(length)}, so YouTube shows it as an ordinary video.` } as const]),
  ];
}
