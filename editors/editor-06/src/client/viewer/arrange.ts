// Placing pictures with one click: whole, filled, turned, mirrored, and back to how they came.
import type { Clip, Overlay, Project, Title } from '@shared/types';
import { fixedValue, mapItems, setProps, type Placed } from '../edit/ops';
import { commit, getMedia, getSelectedItems } from '../state/store';
import { targets } from '../edit/actions';
import { tidy, wrapAngle } from './geometry';

const PLACE = ['x', 'y', 'scale', 'rotation'] as const;
export const isPicture = (x: Placed): boolean => x.kind === 'clip' || (x.kind === 'overlay' && (x.item as Overlay).kind === 'media');
export const isPlaced = (x: Placed): boolean => x.kind !== 'audio' && !(x.kind === 'overlay' && (x.item as Overlay).kind === 'adjust');
export const pictures = (): string[] => targets().filter(isPicture).map((x) => x.id);
export const placed = (): string[] => getSelectedItems().filter(isPlaced).map((x) => x.id);

function withoutPath(item: Clip | Overlay | Title, keys: readonly string[]) {
  const { keyframes, ...rest } = item, left = Object.fromEntries(Object.entries(keyframes ?? {}).filter(([k]) => !keys.includes(k)));
  return (Object.keys(left).length ? { ...rest, keyframes: left } : rest) as typeof item;
}

/** Scale at which a turned picture is whole or fills the frame. */
function turnedScale(p: Project, it: Clip | Overlay, how: 'contain' | 'cover', rotation: number): number {
  const m = getMedia(it.mediaId ?? '');
  if (!(rotation % 180) || !m?.width || !m.height) return 1;
  const c = it.crop ?? { l: 0, t: 0, r: 0, b: 0 }, w = m.width * (1 - c.l - c.r), h = m.height * (1 - c.t - c.b);
  const k = how === 'cover' ? Math.max(p.width / w, p.height / h) : Math.min(p.width / w, p.height / h), a = (rotation * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  if (how === 'contain') return tidy(Math.min(p.width / (w * k * cos + h * k * sin), p.height / (w * k * sin + h * k * cos)));
  return tidy(Math.max((p.width * cos + p.height * sin) / (w * k), (p.width * sin + p.height * cos) / (h * k)));
}

/** Middle of the frame, as large as possible: whole (`contain`) or without borders (`cover`). */
export const fitted = (p: Project, ids: string[], how: 'contain' | 'cover', turn = 0): Project => mapItems(p, ids, (item) => {
  const it = withoutPath(item as Clip, ['x', 'y', 'scale']) as Clip, rotation = wrapAngle(fixedValue(it, 'rotation') + turn), scale = turnedScale(p, it, how, rotation);
  return { ...it, fit: how, x: 0.5, y: 0.5, scale, ...(turn || it.rotation ? { rotation } : {}) };
});
export const WHOLE = 'Whole picture in the frame', FILL = 'Fill the frame';
export const fitPictures = (how: 'contain' | 'cover'): void => { commit(how === 'cover' ? FILL : WHOLE, (p) => fitted(p, pictures(), how)); };

/** A quarter turn. A picture nobody has moved is fitted again, so a clip filmed on its side comes out right. */
export function quarterTurn(): void {
  commit('Rotate by 90°', (p) => mapItems(p, placed().length ? placed() : pictures(), (item, kind) => {
    const it = item as Clip, own = kind === 'clip' || (item as Overlay).kind === 'media';
    const whole = own && it.fit !== 'stretch' && Math.abs(fixedValue(it, 'x') - 0.5) < 1e-6 && Math.abs(fixedValue(it, 'y') - 0.5) < 1e-6 && !PLACE.some((k) => it.keyframes?.[k]?.length);
    const from = fixedValue(it, 'rotation'), how = it.fit === 'cover' ? 'cover' : 'contain';
    const rotation = wrapAngle(from + 90), before = whole ? turnedScale(p, it, how, from) : 1, after = whole ? turnedScale(p, it, how, rotation) : 1;
    if (it.keyframes?.rotation?.length) return { ...it, keyframes: { ...it.keyframes, rotation: it.keyframes.rotation.map((k) => ({ ...k, v: k.v + 90 })) } };
    return { ...it, rotation, ...(whole && Math.abs(before - after) > 1e-6 ? { scale: tidy(fixedValue(it, 'scale') * (after / before)) } : {}) };
  }));
}

/** Back to the place and the size it had when it was added. */
export const resetPlacement = (): void => {
  commit('Reset position and size', (p) => mapItems(p, placed(), (item, kind) => {
    const { x, y, scale, rotation, flipX, flipY, ...rest } = withoutPath(item as Clip, PLACE) as Clip;
    return (kind === 'title' ? { ...rest, x: 0.5, y: 0.5 } : rest) as Clip;
  }));
};

export const flip = (axis: 'flipX' | 'flipY'): void => {
  const ids = placed().length ? placed() : pictures();
  commit(axis === 'flipX' ? 'Flip sideways' : 'Flip upside down', (p) => setProps(p, ids, (item) => ({ [axis]: (item as Clip)[axis] ? undefined : true }), { kinds: ['clip', 'overlay'] }));
};
