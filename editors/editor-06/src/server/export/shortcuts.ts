// Frames that need no drawing: those that look exactly like the one before, and those that are one untouched picture.
import { sourceFrameIndex, type ActiveItem, type CompiledProject, type MediaLookup, type Scene } from '@shared/timing';
import { mediaFrames } from '@shared/segments';
import { pictureSize } from '@shared/render/index';
import type { Clip, Keyframes, MediaItem } from '@shared/types';

/** The normalised source frame an item shows. */
export function sourceFrame(sourceTime: number, media: Pick<MediaItem, 'fps' | 'duration'>): number {
  return Math.min(sourceFrameIndex(sourceTime, media.fps!), mediaFrames(media.duration!, media.fps!) - 1);
}

/** Keyframes that change the picture. */
const movesPicture = (k: Keyframes | undefined) => !!k && Object.entries(k).some(([prop, list]) => prop !== 'volume' && prop !== 'pan' && list.length > 0);

/** Something in the item changes with every frame, apart from its picture and its fade. */
export function changes(a: ActiveItem, fps: number): boolean {
  const it = a.item, frame = 1 / fps;
  if (movesPicture(it.keyframes) || it.animLoop) return true;
  if (it.animIn && a.local < it.animIn.duration + frame) return true;
  if (it.animOut && a.local > a.len - it.animOut.duration - frame) return true;
  if ('text' in it) return !!it.highlight && it.highlight.mode !== 'none';
  return !!it.effects?.some((e) => e.enabled !== false) || ('shape' in it && it.shape?.type === 'progress');
}

/**
 * Two frames with the same key look the same. null: this frame has to be drawn in any case.
 */
export function sceneKey(scene: Scene, cp: CompiledProject, media: MediaLookup): string | null {
  if (scene.main.type === 'transition') return null;
  const items: ActiveItem[] = scene.upper.map((u) => u.active);
  if (scene.main.type === 'clip') items.unshift(scene.main.clip);
  let key = '';
  for (const a of items) {
    if (changes(a, cp.fps)) return null;
    const m = a.sourceTime !== null && 'mediaId' in a.item && a.item.mediaId ? media(a.item.mediaId) : undefined;
    key += `${a.item.id}|${a.fade}|${m ? sourceFrame(a.sourceTime!, m) : ''}${a.mix ? `+${a.mix.part}` : ''}\n`;
  }
  return key;
}

/** Fields of a clip that have nothing to do with what its picture looks like. */
const INVISIBLE = new Set<string>([
  'id', 'mediaId', 'start', 'in', 'out', 'volume', 'fadeIn', 'fadeOut', 'muted', 'pan', 'audioFx', 'beats', 'duck', 'speed', 'speedCurve', 'beforeSpeed', 'slowMotion', 'reverse', 'keepPitch',
  // Seen only around a picture that does not fill the frame, or in frames that are not a single clip.
  'transition', 'backdrop', 'name', 'group', 'disabled', 'fit',
] satisfies (keyof Clip)[]);
/** The value each other field has when it does nothing. Fields that are missing here always count as a change. */
const NEUTRAL: { [K in keyof Clip]?: (v: NonNullable<Clip[K]>) => boolean } = {
  x: (v) => v === 0.5, y: (v) => v === 0.5, scale: (v) => v === 1, rotation: (v) => v === 0, opacity: (v) => v === 1, flipX: (v) => !v, flipY: (v) => !v,
  crop: (v) => !v.l && !v.t && !v.r && !v.b, radius: (v) => v === 0, blend: () => true, look: (v) => !(v.amount > 0), lut: (v) => !(v.amount > 0),
  color: (v) => Object.values(v).flat().every((x) => !x), effects: (v) => v.every((e) => e.enabled === false), keyframes: (v) => !movesPicture(v),
  border: (v) => !(v.width > 0), shadow: (v) => !(v.opacity > 0),
};

function isUntouched(clip: Clip): boolean {
  return Object.entries(clip).every(([key, value]) => value == null || INVISIBLE.has(key) || (NEUTRAL as Record<string, ((v: unknown) => boolean) | undefined>)[key]?.(value));
}

/** By clip, and by what else decides it: the project as a whole and the size of the output. */
const untouched = new WeakMap<Clip, { cp: CompiledProject; width: number; height: number; plain: boolean }>();
/**
 * The clip whose decoded picture already is the finished frame, or null. That is what most frames of most videos are:
 * their pictures go from the decoder to the encoder without being converted or drawn.
 */
export function plainClip(scene: Scene, cp: CompiledProject, size: { width: number; height: number }, media: MediaLookup): ActiveItem<Clip> | null {
  if (scene.main.type !== 'clip' || scene.upper.length) return null;
  const a = scene.main.clip, m = media(a.item.mediaId) as MediaItem | undefined;
  if (m?.type !== 'video' || m.alpha || a.fade < 1 || (a.mix && a.mix.part < 1)) return null;
  let known = untouched.get(a.item);
  if (known?.cp !== cp || known.width !== size.width || known.height !== size.height) {
    const { width, height } = size, made = pictureSize(cp, a.item, size, media);
    known = { cp, width, height, plain: isUntouched(a.item) && made?.width === width && made.height === height };
    untouched.set(a.item, known);
  }
  return known.plain ? a : null;
}
