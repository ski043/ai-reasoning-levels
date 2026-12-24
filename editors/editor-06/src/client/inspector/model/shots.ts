// Shots to compare: everything on the timeline that shows a video or a picture, and the colours in it.
import { colorTable, sampleTable, type Picture } from '@shared/render';
import type { Rgb } from '@shared/render/grading';
import type { Clip, ColorAdjust, MediaItem, Overlay, Project } from '@shared/types';
import { findItem, itemDuration, setProps } from '../../edit/ops';
import { commit, getMedia, getProject, notify } from '../../state/store';
import { pictureFor } from '../stills/pictures';
import { matchColor } from './match-color';

export type Shot = Clip | Overlay;
const MOST = 12;

/** One of each file and way it is coloured, the ones nearest in time first. The same as `own` is not among them. */
export function otherShots(p: Project, own: Shot, media: Record<string, MediaItem>): Shot[] {
  const kindOf = (x: Shot) => JSON.stringify([x.mediaId, x.color, x.look, x.lut]), seen = new Set([kindOf(own)]);
  return [...p.clips, ...(p.overlays ?? [])]
    .filter((x) => x.id !== own.id && isShot(x, media)).sort((a, b) => Math.abs(a.start - own.start) - Math.abs(b.start - own.start))
    .filter((x) => { const kind = kindOf(x); return !seen.has(kind) && !!seen.add(kind); }).slice(0, MOST);
}
export const isShot = (x: Shot, media: Record<string, MediaItem>): boolean => { const type = media[x.mediaId ?? '']?.type; return type === 'video' || type === 'image'; };

// ---------------------------------------------------------------- colours

const WIDTH = 40, HEIGHT = 24;
/** Where in a shot its pictures are taken from. */
const MOMENTS = [0.1, 0.3, 0.5, 0.7, 0.9];

function colorsIn({ image, width, height }: Picture, crop: Shot['crop']): Rgb[] {
  const { l, t, r, b } = crop ?? { l: 0, t: 0, r: 0, b: 0 }, canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, l * width, t * height, (1 - l - r) * width, (1 - t - b) * height, 0, 0, WIDTH, HEIGHT);
  const { data } = ctx.getImageData(0, 0, WIDTH, HEIGHT), out: Rgb[] = [];
  // What can be seen through belongs to another picture.
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 127) out.push([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]);
  return out;
}

/** Colours of a few pictures of the shot, as they are in the file. */
async function colorsOf(x: Shot): Promise<Rgb[]> {
  const length = itemDuration(x), wanted = new Map(MOMENTS.map((at) => { const p = pictureFor(x, getMedia(x.mediaId ?? ''), x.start + at * length); return [p?.id, p] as const; }));
  const pictures = await Promise.all([...wanted.values()].map((p) => p?.load()));
  return pictures.flatMap((p) => (p ? colorsIn(p, x.crop) : []));
}

/** Changes light and colour of one shot so that it looks like another one. */
export async function matchShot(ownId: string, otherId: string): Promise<void> {
  const p = getProject()!, own = findItem(p, ownId)?.item as Shot | undefined, other = findItem(p, otherId)?.item as Shot | undefined;
  if (!own || !other) return;
  const [mine, theirs] = await Promise.all([colorsOf(own), colorsOf(other)]);
  if (!mine.length || !theirs.length) { notify({ kind: 'error', key: 'match', text: 'The pictures of these shots are not ready yet. Try again in a moment.' }); return; }
  if (getProject()?.id !== p.id) return;
  const through = (x: Pick<Shot, 'color' | 'look' | 'lut'>) => { const table = colorTable(x, p); return (c: Rgb): Rgb => (table ? sampleTable(table, c) : c); };
  const found = matchColor(mine.map(through({ lut: own.lut })), theirs.map(through(other)), own.color, through({ look: own.look }));
  if (!commit('Match to another shot', (q) => setProps(q, [ownId], (item) => ({ color: withColor((item as Shot).color, found) })))) notify({ kind: 'info', key: 'match', text: 'The colours of these shots already match.' });
}

/** Colour settings with some of them replaced. What is not set is left out. */
export function withColor(now: ColorAdjust | undefined, patch: ColorAdjust): ColorAdjust | undefined {
  const next = Object.fromEntries(Object.entries({ ...now, ...patch }).filter(([, v]) => v !== undefined));
  return Object.keys(next).length ? next : undefined;
}
