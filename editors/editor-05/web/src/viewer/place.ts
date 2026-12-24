import type { Clip, EffectInstance, Mask, Project, Shape, Title } from '../../../shared/model/types.ts';
import { clipSize, poseAt, type Box } from '../../../shared/render/geometry.ts';
import type { LayerBox } from '../../../shared/render/compositor.ts';
import { tied, untied, untiedMask, type Tie } from '../../../shared/render/follow.ts';
import { cursor } from '../engine/index.ts';
import { entryOf, groupOf, isLocked, mapItems, patchItem, type Entry } from '../edit/model.ts';
import { trackPointer } from '../lib/pointer.ts';
import { Store } from '../lib/store.ts';
import { clamp, round } from '../lib/util.ts';
import { beginDrag, cancelDrag, doc, drag, endDrag, mediaOf, select, store, toast } from '../state/editor.ts';
import { localTime, withValue } from '../state/keys.ts';

/** Moving, scaling and turning things directly in the picture. */

export interface Lines { x: number[]; y: number[] }
/** Guide lines in parts of the picture, while something snaps to them. */
export const lines = new Store<Lines & { note: string }>({ x: [], y: [], note: '' });
const clear = (): void => lines.set({ x: [], y: [], note: '' });

export interface View { left: number; top: number; width: number; height: number }

const rad = (deg: number): number => (deg * Math.PI) / 180;
export const turned = (x: number, y: number, deg: number): [number, number] => [x * Math.cos(rad(deg)) - y * Math.sin(rad(deg)), x * Math.sin(rad(deg)) + y * Math.cos(rad(deg))];

export function hits(b: LayerBox, x: number, y: number, v: View): boolean {
  const [dx, dy] = turned(x - v.left - b.cx * v.width, y - v.top - b.cy * v.height, -b.rotation);
  // Thin lines are still easy to catch.
  return Math.abs(dx) <= Math.max(9, (b.w * v.width) / 2) && Math.abs(dy) <= Math.max(9, (b.h * v.height) / 2);
}

const PLACED: ReadonlySet<string> = new Set(['clips', 'overlays', 'titles', 'shapes']);
const LISTS = { clip: 'clips', overlay: 'overlays', title: 'titles', shape: 'shapes', caption: 'cues' } as const;
export const movable = (b: LayerBox): boolean => b.kind in LISTS;

/** Half the size of the box around a turned box, in parts of the picture. */
function extent(b: LayerBox, v: View): { x: number; y: number } {
  const c = Math.abs(Math.cos(rad(b.rotation)));
  const s = Math.abs(Math.sin(rad(b.rotation)));
  const w = b.w * v.width;
  const h = b.h * v.height;
  return { x: (w * c + h * s) / 2 / v.width, y: (w * s + h * c) / 2 / v.height };
}

export function startPlace(e: React.PointerEvent, box: LayerBox, v: View, others: readonly LayerBox[], click: () => void): void {
  const base = doc();
  const entry = entryOf(base, box.id);
  if (box.kind !== 'caption' && !entry) return;
  if (entry && isLocked(base, entry.row)) { click(); toast('This track is locked.'); return; }
  const time = cursor.value;
  const aspect = base.width / base.height;
  /** Where an item is seen. If it follows something, that is not its own place. */
  const placeOf = (en: Entry) => {
    const tie = others.find((b) => b.id === en.id && movable(b))?.tie ?? null;
    const own = poseAt(en.item as Clip, localTime(en, time));
    const [x, y] = tied(tie, own.x, own.y, aspect);
    return { x, y, tie };
  };
  const from = box.kind === 'caption' ? { x: base.captions!.style.x, y: base.captions!.style.y, tie: null } : placeOf(entry!);
  const half = extent(box, v);
  // The place of a title may be one of its edges.
  const off = { x: box.cx - from.x, y: box.cy - from.y };
  const xs = [0.5, 0, 1, 0.05, 0.95];
  const ys = [0.5, 0, 1, 0.05, 0.95];
  for (const o of others) {
    if (o.id === box.id || (o.kind === 'clip' && o.w >= 0.99)) continue;
    const e2 = extent(o, v);
    xs.push(o.cx, o.cx - e2.x, o.cx + e2.x);
    ys.push(o.cy, o.cy - e2.y, o.cy + e2.y);
  }
  const near = (at: number, half1: number, points: readonly number[], size: number): { by: number; line: number } | null => {
    // The middle of the picture comes first, whatever else is near.
    if (Math.abs(0.5 - at) * size < 7) return { by: 0.5 - at, line: 0.5 };
    let best: { by: number; line: number } | null = null;
    for (const edge of [0, -half1, half1]) for (const p of points) {
      const by = p - (at + edge);
      if (Math.abs(by) * size < 7 && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line: p };
    }
    return best;
  };
  let together = new Map<string, { x: number; y: number; tie: Tie | null }>();
  trackPointer(e, {
    threshold: 3,
    cursor: 'move',
    start: () => {
      beginDrag();
      if (entry && !store.get().selection.has(box.id)) select(groupOf(base, box.id));
      const { selection } = store.get();
      together = entry && selection.size > 1 ? new Map([...selection].map((id) => entryOf(base, id)).filter((en): en is Entry => !!en && PLACED.has(en.list) && !isLocked(base, en.row)).map((en) => [en.id, placeOf(en)])) : new Map();
    },
    move: (m) => {
      let x = from.x + m.dx / v.width;
      let y = from.y + m.dy / v.height;
      if (m.shift) { if (Math.abs(m.dx) > Math.abs(m.dy)) y = from.y; else x = from.x; }
      const sx = m.mod ? null : near(x + off.x, half.x, xs, v.width);
      const sy = m.mod ? null : near(y + off.y, half.y, ys, v.height);
      x = round(x + (sx?.by ?? 0), 5);
      y = round(y + (sy?.by ?? 0), 5);
      lines.set({ x: sx ? [sx.line] : [], y: sy ? [sy.line] : [], note: '' });
      drag((p) => {
        if (box.kind === 'caption') return { ...p, captions: { ...p.captions!, style: { ...p.captions!.style, x, y } } };
        const by = { x: x - from.x, y: y - from.y };
        return mapItems(p, new Set([box.id, ...together.keys()]), (en) => {
          const was = together.get(en.id) ?? from;
          return withPlace(en, was.tie, was.x + by.x, was.y + by.y, time);
        });
      });
    },
    end: () => { endDrag('Move in the picture'); clear(); },
    cancel: () => { cancelDrag(); clear(); },
    click,
  });
}

/** Puts an item where it is seen at x, y. */
export function withPlace<T extends Clip | Title | Shape>(e: Entry, tie: Tie | null | undefined, x: number, y: number, time?: number): T {
  const { width, height } = doc();
  const [own, down] = untied(tie ?? null, x, y, width / height);
  const one = withValue<T>(e, 'x', round(own, 5), time);
  return withValue<T>({ ...e, item: one }, 'y', round(down, 5), time);
}

/** Corner handle: everything grows around its centre, like people expect from a photo. */
export function startScale(e: React.PointerEvent, box: LayerBox, v: View): void {
  e.stopPropagation();
  const base = doc();
  const time = cursor.value;
  const entry = entryOf(base, box.id);
  const cx = v.left + box.cx * v.width;
  const cy = v.top + box.cy * v.height;
  const reach = Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy));
  const caption = box.kind === 'caption' ? base.captions?.style : null;
  const item = entry?.item as (Clip & Title) | undefined;
  const byScale = !!item && (box.kind === 'clip' || box.kind === 'overlay' || !!item.keys?.scale);
  const first = caption ? caption.size : byScale ? poseAt(item!, localTime(entry!, time)).scale : item?.size ?? 0.1;
  // Whole picture sizes and the full frame are easy to find again.
  const full = byScale && item ? [1, coverScale(entry!)] : [];
  trackPointer(e, {
    threshold: 1,
    cursor: 'nwse-resize',
    start: beginDrag,
    move: (m) => {
      let value = first * (Math.hypot(m.x - cx, m.y - cy) / reach);
      if (!m.mod) for (const f of full) if (Math.abs(value / f - 1) < 0.025) value = f;
      value = round(clamp(value, 0.005, 50), 4);
      lines.set({ note: byScale ? `${Math.round(value * 100)} %` : `${Math.round(value * base.height)} px` });
      drag((p) => {
        if (caption) return { ...p, captions: { ...p.captions!, style: { ...p.captions!.style, size: value } } };
        if (byScale) return mapItems(p, new Set([box.id]), (en) => withValue(en, 'scale', value, time));
        const boxWidth = item?.boxWidth ? round((item.boxWidth * value) / first, 4) : undefined;
        return patchItem(p, box.id, { size: value, ...(boxWidth ? { boxWidth } : {}) });
      });
    },
    end: () => { endDrag('Scale'); clear(); },
    cancel: () => { cancelDrag(); clear(); },
  });
}

/** Scale at which a clip fills the picture without borders. */
export function coverScale(entry: Entry): number {
  const media = mediaOf((entry.item as Clip).mediaId);
  if (!media) return 1;
  const { width, height } = doc();
  const size = clipSize(entry.item as Clip, media, width, height);
  return Math.max(width / size.w, height / size.h);
}

/** Side handle of a title: where its lines break. */
export function startWrap(e: React.PointerEvent, box: LayerBox, v: View): void {
  e.stopPropagation();
  const cx = v.left + box.cx * v.width;
  const cy = v.top + box.cy * v.height;
  const caption = box.kind === 'caption';
  const held = caption ? undefined : (entryOf(doc(), box.id)?.item as Title | undefined)?.anchor;
  const anchor = held === 'left' ? 1 : held === 'right' ? -1 : 0;
  trackPointer(e, {
    threshold: 1,
    cursor: 'ew-resize',
    start: beginDrag,
    move: (m) => {
      const [dx] = turned(m.x - cx, m.y - cy, -box.rotation);
      const scale = caption ? 1 : (((entryOf(doc(), box.id)?.item as Title | undefined)?.scale ?? 1) || 1) * (box.tie?.scale ?? 1);
      const boxWidth = round(clamp((anchor ? Math.abs(anchor * dx + (box.w * v.width) / 2) : Math.abs(dx) * 2) / v.width / scale, 0.04, 3), 4);
      drag((p) => (caption ? { ...p, captions: { ...p.captions!, style: { ...p.captions!.style, boxWidth } } } : patchItem(p, box.id, { boxWidth })));
    },
    end: () => { endDrag('Text width'); clear(); },
    cancel: () => { cancelDrag(); clear(); },
  });
}

/** Any handle of a shape. The opposite side stays in place. */
export function startResize(e: React.PointerEvent, box: LayerBox, v: View, hx: -1 | 0 | 1, hy: -1 | 0 | 1): void {
  e.stopPropagation();
  const w0 = box.w * v.width;
  const h0 = box.h * v.height;
  const [ax, ay] = turned((-hx * w0) / 2, (-hy * h0) / 2, box.rotation);
  const anchor = { x: v.left + box.cx * v.width + ax, y: v.top + box.cy * v.height + ay };
  const scale = ((entryOf(doc(), box.id)?.item as Shape | undefined)?.scale ?? 1) * (box.tie?.scale ?? 1);
  const time = cursor.value;
  trackPointer(e, {
    threshold: 1,
    cursor: hx && hy ? 'nwse-resize' : hx ? 'ew-resize' : 'ns-resize',
    start: beginDrag,
    move: (m) => {
      const [px, py] = turned(m.x - anchor.x, m.y - anchor.y, -box.rotation);
      let w = hx ? Math.max(4, px * hx) : w0;
      let h = hy ? Math.max(4, py * hy) : h0;
      if (m.shift && hx && hy) { const k = Math.max(w / w0, h / h0); w = w0 * k; h = h0 * k; }
      const [ox, oy] = turned((hx * w) / 2, (hy * h) / 2, box.rotation);
      const x = (anchor.x + ox - v.left) / v.width;
      const y = (anchor.y + oy - v.top) / v.height;
      drag((p) => mapItems(p, new Set([box.id]), (en) => {
        const sized = { ...(en.item as Shape), w: round(w / v.height / scale, 4), h: round(h / v.height / scale, 4) };
        return withPlace<Shape>({ ...en, item: sized }, box.tie, x, y, time);
      }));
      lines.set({ note: `${Math.round((w / v.height) * doc().height)} × ${Math.round((h / v.height) * doc().height)}` });
    },
    end: () => { endDrag('Resize'); clear(); },
    cancel: () => { cancelDrag(); clear(); },
  });
}

export function startTurn(e: React.PointerEvent, box: LayerBox, v: View): void {
  e.stopPropagation();
  const cx = v.left + box.cx * v.width;
  const cy = v.top + box.cy * v.height;
  const zero = Math.atan2(e.clientY - cy, e.clientX - cx);
  const time = cursor.value;
  trackPointer(e, {
    threshold: 1,
    cursor: 'grabbing',
    start: beginDrag,
    move: (m) => {
      let by = ((Math.atan2(m.y - cy, m.x - cx) - zero) * 180) / Math.PI;
      by = ((by + 540) % 360) - 180;
      let deg = box.rotation + by;
      if (m.shift) deg = Math.round(deg / 15) * 15;
      else for (const stop of [-360, -315, -270, -225, -180, -135, -90, -45, 0, 45, 90, 135, 180, 225, 270, 315, 360]) if (Math.abs(deg - stop) < 2.5) deg = stop;
      deg = round(deg, 1);
      lines.set({ note: `${deg}°` });
      drag((p) => mapItems(p, new Set([box.id]), (en) => withValue(en, 'rotation', round(deg - (box.tie?.turn ?? 0), 1), time)));
    },
    end: () => { endDrag('Turn'); clear(); },
    cancel: () => { cancelDrag(); clear(); },
  });
}

// ---- masks and areas --------------------------------------------------------------------------------

/** Something with the shape of a mask: the mask of a clip, the area of an adjustment, or where an effect works. */
export interface Zone {
  /** As it is seen now. */
  mask: Mask;
  /** What it lies in, in parts of the picture, and the shape of that. */
  within: Box;
  aspect: number;
  tie: Tie | null;
  /** Takes over some of its own values. */
  write: (patch: Partial<Mask>) => (p: Project) => Project;
}

export const maskWriter = (id: string, time = cursor.value) => (patch: Partial<Mask>) => (p: Project): Project =>
  mapItems(p, new Set([id]), (e) => Object.entries(patch).reduce((item, [key, value]) => withValue({ ...e, item }, `mask:${key}`, value as number, time), e.item));
export const areaWriter = (id: string, effect: string) => (patch: Partial<Mask>) => (p: Project): Project =>
  mapItems(p, new Set([id]), (e) => ({ ...e.item, effects: (e.item as Clip).effects?.map((f: EffectInstance) => (f.id === effect && f.area ? { ...f, area: { ...f.area, ...patch } } : f)) }) as Clip);

export function startMask(e: React.PointerEvent, zone: Zone, v: View, what: 'move' | 'size' | 'turn', hx: -1 | 0 | 1 = 0, hy: -1 | 0 | 1 = 0): void {
  e.stopPropagation();
  const { mask, within, tie, aspect } = zone;
  const w = within.w * v.width;
  const h = within.h * v.height;
  // Centre of the mask on the screen.
  const [mx, my] = turned((mask.x - 0.5) * w, (mask.y - 0.5) * h, within.rotation);
  const cx = v.left + within.cx * v.width + mx;
  const cy = v.top + within.cy * v.height + my;
  const turn = within.rotation + (mask.rotation ?? 0);
  const zero = Math.atan2(e.clientY - cy, e.clientX - cx);
  const put = (keys: readonly (keyof Mask)[], patch: Partial<Mask>) => {
    const own = untiedMask(tie, { ...mask, ...patch }, aspect);
    drag(zone.write(Object.fromEntries(keys.map((key) => [key, round(own[key] as number, key === 'rotation' ? 1 : 4)]))));
  };
  trackPointer(e, {
    threshold: 1,
    cursor: what === 'move' ? 'move' : what === 'turn' ? 'grabbing' : 'nwse-resize',
    start: beginDrag,
    move: (m) => {
      if (what === 'move') {
        const [dx, dy] = turned(m.dx, m.dy, -within.rotation);
        put(['x', 'y'], { x: mask.x + dx / w, y: mask.y + dy / h });
      } else if (what === 'turn') {
        let deg = (mask.rotation ?? 0) + ((Math.atan2(m.y - cy, m.x - cx) - zero) * 180) / Math.PI;
        if (m.shift) deg = Math.round(deg / 15) * 15;
        else if (Math.abs(Math.round(deg / 45) * 45 - deg) < 2.5) deg = Math.round(deg / 45) * 45;
        put(['rotation'], { rotation: deg });
      } else {
        const [px, py] = turned(m.x - cx, m.y - cy, -turn);
        const size: Partial<Mask> = {};
        if (hx) size.w = Math.max(0.01, (Math.abs(px) * 2 * aspect) / w);
        if (hy) size.h = Math.max(0.01, (Math.abs(py) * 2) / h);
        if (hx && hy && m.shift) { const k = Math.max(size.w! / mask.w, size.h! / mask.h); size.w = mask.w * k; size.h = mask.h * k; }
        put(hx && hy ? ['w', 'h'] : hx ? ['w'] : ['h'], size);
      }
    },
    end: () => endDrag('Change area'),
    cancel: cancelDrag,
  });
}

// ---- crop ---------------------------------------------------------------------------------------------

export type Crop = NonNullable<Clip['crop']>;
export const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 };

/** What is cut away when the picture is seen as in a mirror. */
export const mirrored = (c: Crop, { flipX, flipY }: Pick<Clip, 'flipX' | 'flipY'>): Crop => ({ l: flipX ? c.r : c.l, r: flipX ? c.l : c.r, t: flipY ? c.b : c.t, b: flipY ? c.t : c.b });

export interface CropOptions {
  /** Smallest size in parts of the picture. */
  least?: number;
  /** Always keeps this shape: so many times as wide as high, in parts of the picture. */
  shape?: number;
  label?: string;
}

/** `size` is the whole picture on the screen, `crop` what is seen to be cut away. */
export function startCrop(e: React.PointerEvent, crop: Crop, size: { w: number; h: number }, hx: -1 | 0 | 1, hy: -1 | 0 | 1, write: (c: Crop) => (p: Project) => Project, { least = 0.03, shape, label = 'Crop' }: CropOptions = {}): void {
  e.stopPropagation();
  trackPointer(e, {
    threshold: 1,
    cursor: hx || hy ? undefined : 'move',
    start: beginDrag,
    move: (m) => {
      const dx = m.dx / size.w;
      const dy = m.dy / size.h;
      const c = { ...crop };
      if (!hx && !hy) {
        const x = clamp(dx, -crop.l, crop.r);
        const y = clamp(dy, -crop.t, crop.b);
        c.l += x; c.r -= x; c.t += y; c.b -= y;
      } else {
        if (hx < 0) c.l = clamp(crop.l + dx, 0, 1 - crop.r - least);
        if (hx > 0) c.r = clamp(crop.r - dx, 0, 1 - crop.l - least);
        if (hy < 0) c.t = clamp(crop.t + dy, 0, 1 - crop.b - least);
        if (hy > 0) c.b = clamp(crop.b - dy, 0, 1 - crop.t - least);
        if (shape ?? m.shift) fitRatio(c, shape ?? (1 - crop.l - crop.r) / (1 - crop.t - crop.b), hx, hy);
      }
      drag(write({ l: round(c.l, 4), t: round(c.t, 4), r: round(c.r, 4), b: round(c.b, 4) }));
    },
    end: () => endDrag(label),
    cancel: cancelDrag,
  });
}

/** Makes the selection `k` times as wide as high (in parts of the picture), inside of what is left. */
export function fitRatio(c: Crop, k: number, hx: number, hy: number): void {
  let w = 1 - c.l - c.r;
  let h = 1 - c.t - c.b;
  if (hx && !hy) h = w / k;
  else if (hy && !hx) w = h * k;
  else if (w / h > k) w = h * k;
  else h = w / k;
  if (h > 1) { h = 1; w = k; }
  if (w > 1) { w = 1; h = 1 / k; }
  const mx = hx < 0 ? 1 - c.r - w : hx > 0 ? c.l : (c.l + 1 - c.r - w) / 2;
  const my = hy < 0 ? 1 - c.b - h : hy > 0 ? c.t : (c.t + 1 - c.b - h) / 2;
  c.l = clamp(mx, 0, 1 - w);
  c.t = clamp(my, 0, 1 - h);
  c.r = Math.max(0, 1 - c.l - w);
  c.b = Math.max(0, 1 - c.t - h);
}
