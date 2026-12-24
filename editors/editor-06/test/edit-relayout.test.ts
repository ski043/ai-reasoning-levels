// The picture gets another shape: what filled it fills the new one, everything else keeps its look and stays inside.
import { describe, expect, it } from 'vitest';
import { naturalSize, placeItem } from '@shared/render/placement';
import type { MediaItem, Overlay, Project, Title } from '@shared/types';
import * as ops from '../src/client/edit/ops';
import { problemsOf } from '../src/client/edit/check';
import { clip, get, media as known, over, project, title } from './edit-kit';

const valid = (p: Project) => { expect(problemsOf(p, media)).toEqual([]); return p; };
const picture = (id: string, width: number, height: number, alpha = false): MediaItem => ({ ...known.P, id, name: `${id}.png`, width, height, alpha });
const extra: Record<string, MediaItem> = { logo: picture('logo', 400, 400, true), photo: picture('photo', 800, 600), upright: { ...known.B, id: 'upright' } };
const media = (id: string) => extra[id] ?? known[id];
const shape = (id: string, x: number, y: number, w: number, h: number, o: Partial<Overlay> = {}): Overlay => ({ id, kind: 'shape', track: 1, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, x, y, shape: { type: 'rect', w, h, fill: '#000000' }, ...o });
const base = (o: Partial<Project>) => project({ clips: [clip('c', 0, 10)], ...o });
/** Edges in pixels. */
const box = (p: Project, id: string, at = 0) => {
  const o = get<Overlay>(p, id), b = placeItem(o, at, naturalSize(o, media), p.width, p.height);
  return { left: Math.round(b.x - b.w / 2), right: Math.round(b.x + b.w / 2), top: Math.round(b.y - b.h / 2), bottom: Math.round(b.y + b.h / 2), w: Math.round(b.w), h: Math.round(b.h) };
};
const inside = (p: Project, id: string) => { const b = box(p, id); expect([b.left >= 0, b.top >= 0, b.right <= p.width, b.bottom <= p.height], `${id} ${JSON.stringify(b)}`).toEqual([true, true, true, true]); };
const tall = (p: Project, mode: ops.ReframeMode = 'fill') => valid(ops.reframe(p, 1080, 1920, media, mode));

describe('another shape of the picture', () => {
  it('fills it with what filled it, and lets that follow the main clips', () => {
    const p = base({ overlays: [over('broll', 0, 2, 1, { mediaId: 'S', in: 0, out: 2 }), over('photo', 4, 2, 1, { mediaId: 'photo', in: 0, out: 2 }), over('zoom', 6, 2, 1, { scale: 1.2, keyframes: { scale: [{ t: 0, v: 1 }, { t: 2, v: 1.2 }] } })] });
    for (const id of ['broll', 'photo', 'zoom']) {
      expect(get<Overlay>(tall(p), id).fit).toBe('cover');
      const b = box(tall(p), id);
      expect([b.left <= 0, b.top <= 0, b.right >= 1080, b.bottom >= 1920]).toEqual([true, true, true, true]);
      expect(get<Overlay>(tall(p, 'fit'), id).fit).toBeUndefined();
    }
    expect(get<Overlay>(tall(p), 'zoom').keyframes).toEqual(get<Overlay>(p, 'zoom').keyframes);
  });
  it('keeps small pictures as large as they are, as far from the nearest edges, and inside', () => {
    for (const [x, y] of [[0.95, 0.09], [0.05, 0.09], [0.95, 0.91], [0.05, 0.91]]) {
      const p = base({ overlays: [over('logo', 0, 4, 1, { mediaId: 'logo', in: 0, out: 4, scale: 0.15, x, y })] }), q = tall(p), a = box(p, 'logo'), b = box(q, 'logo');
      expect([b.w, b.h]).toEqual([a.w, a.h]);
      expect(Math.min(b.left, 1080 - b.right)).toBe(Math.min(a.left, 1920 - a.right));
      expect(Math.min(b.top, 1920 - b.bottom)).toBe(Math.min(a.top, 1080 - a.bottom));
      expect([b.left < 540, b.top < 960]).toEqual([a.left < 960, a.top < 540]);
      const back = ops.reframe(q, 1920, 1080, media);
      expect(box(back, 'logo')).toEqual(a);
    }
  });
  it('does not blow up a see-through picture that only stood in the middle', () => {
    const q = tall(base({ overlays: [over('logo', 0, 4, 1, { mediaId: 'logo', in: 0, out: 4 })] }));
    expect(box(q, 'logo')).toMatchObject({ w: 1080, h: 1080, left: 0, top: 420 });
  });
  it('makes a picture in the picture smaller when it would stick out', () => {
    const q = tall(base({ overlays: [over('pip', 0, 4, 1, { scale: 0.6, x: 0.68, y: 0.68 })] }));
    inside(q, 'pip');
    expect(box(q, 'pip').w / box(q, 'pip').h).toBeCloseTo(16 / 9, 1);
  });

  it('keeps a lower third in one piece: one line of text on its bar, inside the picture', () => {
    const p = base({ overlays: [shape('bar', 0.25, 0.8, 0.8, 0.14)], titles: [title('name', 0, 4, 2, { text: 'Maria Schneider', size: 0.06, x: 0.25, y: 0.8, width: 0.4 })] });
    for (const to of [[1080, 1920], [1080, 1080], [1080, 1350]]) {
      const q = valid(ops.reframe(p, to[0], to[1], media)), t = get<Title>(q, 'name'), b = box(q, 'bar');
      inside(q, 'bar');
      // The lines may be as long as before, in letters.
      expect((t.width! * to[0]) / (t.size * to[1])).toBeCloseTo((0.4 * 1920) / (0.06 * 1080));
      expect(t.x * to[0]).toBeCloseTo((b.left + b.right) / 2, 0);
      expect(t.y * to[1]).toBeCloseTo((b.top + b.bottom) / 2, 0);
      expect(b.w / (t.size * to[1])).toBeCloseTo((0.8 * 1080) / (0.06 * 1080), 1);
      expect(Math.abs(to[1] - b.bottom - (1080 - box(p, 'bar').bottom))).toBeLessThan(20);
    }
  });
  it('keeps bars from edge to edge, and what stands on them', () => {
    const p = base({ overlays: [shape('band', 0.5, 0.9, 1920 / 1080, 0.2), shape('all', 0.5, 0.5, 2, 1, { start: 5, track: 2 })], titles: [title('t', 0, 4, 2, { text: 'Now', size: 0.08, x: 0.1, y: 0.88 })] });
    const q = tall(p), band = box(q, 'band');
    expect([band.left, band.right, band.bottom, band.h]).toEqual([0, 1080, 1920, 216]);
    expect(1920 - get<Title>(q, 't').y * 1920).toBeCloseTo(0.12 * 1080);
    expect(box(q, 'all')).toMatchObject({ top: 0, bottom: 1920 });
    expect([box(q, 'all').left <= 0, box(q, 'all').right >= 1080]).toEqual([true, true]);
  });
  it('does not let things run into each other that stood side by side', () => {
    const p = base({ overlays: [shape('left', 0.25, 0.8, 0.7, 0.1), shape('right', 0.75, 0.8, 0.7, 0.1, { track: 2 })] }), q = tall(p);
    inside(q, 'left'); inside(q, 'right');
    expect(box(q, 'left').right).toBeLessThan(box(q, 'right').left);
    expect(box(q, 'left').h).toBe(box(q, 'right').h);
  });
  it('lets a long title on its own break its lines anew', () => {
    const q = tall(base({ titles: [title('t', 0, 4, 1, { text: 'Seven things nobody told me about coffee', size: 0.1 })] })), t = get<Title>(q, 't');
    expect([t.size * 1920, t.x, t.y, t.width]).toEqual([108, 0.5, 0.5, undefined]);
  });
  it('keeps the path of what moves', () => {
    const q = tall(base({ overlays: [over('logo', 0, 4, 1, { mediaId: 'logo', in: 0, out: 4, scale: 0.15, y: 0.9, keyframes: { x: [{ t: 0, v: 0.05 }, { t: 2, v: 0.95 }] } })] }));
    expect([box(q, 'logo', 0).left >= 0, box(q, 'logo', 2).right <= 1080, box(q, 'logo', 2).left > 540]).toEqual([true, true, true]);
  });

  it('keeps a hidden area on what it hides', () => {
    const blur: Overlay = { id: 'blur', kind: 'blur', track: 1, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, x: 0.6, y: 0.3, blur: { style: 'blur', amount: 1, shape: 'rect', w: 0.1, h: 0.2 }, keyframes: { x: [{ t: 0, v: 0.6 }, { t: 1, v: 0.55 }] } };
    const p = base({ overlays: [blur] });
    /** Where the area lies on the picture of the main clip, in parts of that picture. */
    const on = (q: Project, at: number) => { const c = q.clips[0], m = placeItem(c, 0, naturalSize(c, media), q.width, q.height), b = placeItem(get<Overlay>(q, 'blur'), at, null, q.width, q.height); return [(b.x - m.x) / m.w, (b.y - m.y) / m.h, b.w / m.w, b.h / m.h]; };
    for (const mode of ['fill', 'blur', 'fit'] as const) for (const at of [0, 1]) on(tall(p, mode), at).forEach((v, i) => expect(v).toBeCloseTo(on(p, at)[i]));
    const refitted = ops.fitClips(tall(p, 'fit'), 'fill', media);
    on(refitted, 0).forEach((v, i) => expect(v).toBeCloseTo(on(p, 0)[i]));
  });
  it('leaves everything alone in a picture of the same shape', () => {
    const p = base({ overlays: [shape('bar', 0.25, 0.8, 0.8, 0.14)], titles: [title('t', 0, 4)] }), q = ops.setProjectSize(p, 3840, 2160, media);
    expect([q.titles, q.overlays]).toEqual([p.titles, p.overlays]);
  });
  it('keeps clear of the captions what was clear of them', () => {
    const p = base({
      overlays: [shape('bar', 0.24, 0.82, 0.4, 0.11), shape('low', 0.5, 0.985, 0.3, 0.02, { start: 5, out: 2 })],
      titles: [title('name', 0, 4, 2, { text: 'Mia Fischer', size: 0.06, x: 0.24, y: 0.82 }), title('say', 0, 9, 3, { caption: true, text: 'A caption at the bottom', y: 0.92, size: 0.05 }), title('on', 5, 2, 4, { text: 'On top of it', y: 0.92, size: 0.05 })],
    });
    const q = tall(p), a = box(p, 'bar'), b = box(q, 'bar'), caption = (r: Project) => get<Title>(r, 'say').y * r.height, half = 0.05 * 1080 * 0.6;
    expect(caption(q)).toBeCloseTo(0.92 * 1920);
    expect(b.bottom).toBeLessThan(caption(q) - half);
    inside(q, 'bar'); inside(q, 'low');
    // The name goes along with its bar, and what lay on the caption before may do so again.
    expect(get<Title>(q, 'name').y * 1920).toBeCloseTo((b.top + b.bottom) / 2, -1);
    expect([b.w, b.h]).toEqual([a.w, a.h]);
    expect(box(q, 'low').top).toBeGreaterThan(caption(q));
    // Without captions it is about as near to the edge as before.
    expect(1920 - box(tall({ ...p, titles: p.titles.filter((t) => !t.caption) }), 'bar').bottom).toBeLessThan(1080 - a.bottom + 10);
  });
  it('changes captions only in their size', () => {
    const q = tall(base({ titles: [title('t', 0, 4, 1, { caption: true, y: 0.87, width: 0.8, size: 0.055 })] })), t = get<Title>(q, 't');
    expect([t.x, t.y, t.width, Math.round(t.size * 1920)]).toEqual([0.5, 0.87, 0.8, Math.round(0.055 * 1080)]);
  });
});
