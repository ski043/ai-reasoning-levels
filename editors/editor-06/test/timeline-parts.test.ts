// The calculations of the timeline, without a browser.
import { beforeEach, describe, expect, it } from 'vitest';
import { addMedia, copyPart, detachAudio, edgePartners, itemsOn, rollCut } from '../src/client/edit/ops';
import * as s from '../src/client/state/store';
import { cutsOf, longestAt, SOUND_ONLY, tileOf, tileZone } from '../src/client/timeline/cuts';
import { describeItem } from '../src/client/timeline/facts';
import { fitInto } from '../src/client/timeline/fit';
import { gainBubble, gainLabel, gainToHeight, heightToGain, tidyGain } from '../src/client/timeline/gain';
import { zoneOf } from '../src/client/timeline/hit';
import { steadyIds } from '../src/client/timeline/ids';
import { layoutAround, layoutRows, partsOf, rowAt, rowName, ZONE } from '../src/client/timeline/layout';
import { buildWaveform, levelBetween } from '../src/client/timeline/peaks';
import { edgeSpeed } from '../src/client/timeline/session';
import { cutLength, silencesIn, thresholdFor } from '../src/client/timeline/silence';
import { clock, change, lasting, span } from '../src/client/timeline/text';
import { ticksFor } from '../src/client/timeline/ticks';
import { PEAKS_PER_SECOND } from '../src/shared/segments';
import { emptyProject, mediaItem } from './state-fake';
import type { Clip, Overlay, Project, Title } from '../src/shared/types';

const clip = (id: string, start: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId: 'A', start, in: 1, out: 5, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const over = (id: string, start: number, track: number, o: Partial<Overlay> = {}): Overlay => ({ ...clip(id, start), kind: 'media', track, ...o }) as Overlay;
const title = (id: string, start: number, end: number, track: number): Title => ({ id, text: id, start, end, track, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' });
/** a 0–4, b 4–8, a hole, c 10–14; a picture above, titles above that, two sounds. */
const project = (): Project => emptyProject({
  clips: [clip('a', 0), clip('b', 4), clip('c', 10)], overlays: [over('o', 2, 1)], titles: [title('t', 1, 3, 2), title('u', 8, 10, 2)],
  audio: [{ ...clip('m', 0), track: 1 }, { ...clip('v', 5), track: 2 }],
});

beforeEach(() => { s.resetEditor(); s.setMedia([mediaItem('A')]); s.loadProject(project()); });

describe('tracks', () => {
  it('lie on top of each other without holes, the main track in the middle', () => {
    const l = layoutRows(project(), 'm', 400);
    expect(l.rows.map((r) => r.key)).toEqual(['v2', 'v1', 'main', 'a1', 'a2']);
    l.rows.slice(1).forEach((r, i) => expect(r.top).toBe(l.rows[i].top + l.rows[i].height + 2));
    expect([l.nextUpper, l.nextSound, l.height]).toEqual([3, 3, 400]);
    // Titles need less room than pictures.
    expect(l.rows[0].height).toBeLessThan(l.rows[1].height);
    expect(l.main.height).toBeGreaterThan(l.rows[1].height);
  });
  it('keep the main track in place when others come and go', () => {
    const p = project(), top = layoutRows(p, 'm', 460).main.top;
    expect(layoutRows({ ...p, titles: [] }, 'm', 460).main.top).toBe(top);
    expect(layoutRows({ ...p, audio: [] }, 'm', 460).main.top).toBe(top);
  });
  it('always leave free zones for new tracks', () => {
    for (const height of [60, 200, 900]) {
      const l = layoutRows(project(), 'l', height), last = l.rows.at(-1)!;
      expect(l.rows[0].top).toBeGreaterThanOrEqual(ZONE);
      expect(l.height).toBeGreaterThanOrEqual(last.top + last.height + ZONE);
      expect(rowAt(l, l.rows[0].top - 1)).toBe('above');
      expect(rowAt(l, l.height - 1)).toBe('below');
      for (const r of l.rows) expect(rowAt(l, r.top + r.height / 2)).toBe(r);
    }
  });
  it('stay where they are during a drag, whatever comes and goes; new ones fit into the free zones', () => {
    const p = project(), places = (l: ReturnType<typeof layoutRows>) => l.rows.map((r) => [r.key, r.top, r.height]);
    for (const height of [60, 200, 900]) {
      const before = layoutRows(p, 'm', height), old = places(before);
      const more = layoutAround({ ...p, overlays: [...p.overlays!, over('x', 0, 3), over('y', 0, 4)], audio: [...p.audio, { ...clip('z', 0), track: 3 }] }, 'm', before);
      expect(places(more).slice(2, -1), `${height}`).toEqual(old);
      expect(more.rows.map(rowName)).toEqual(['Layer 4', 'Layer 3', 'Layer 2', 'Layer 1', 'Main', 'Sound 1', 'Sound 2', 'Sound 3']);
      const [top, next, first] = more.rows, last = more.rows.at(-1)!;
      expect([top.top >= 0, top.top + top.height < next.top, next.top + next.height < first.top, top.height > 0, last.height > 0]).toEqual([true, true, true, true, true]);
      expect([last.top + last.height <= more.height, more.height, more.nextUpper, more.nextSound]).toEqual([true, before.height, 5, 4]);
      // The title is lifted off its track: the row waits for it.
      expect(places(layoutAround({ ...p, titles: [] }, 'm', before))).toEqual(old);
      expect(places(layoutAround(p, 'm', before))).toEqual(old);
    }
    // With enough room a new one is as high as it will be.
    const wide = layoutRows(p, 'm', 900);
    expect(layoutAround({ ...p, overlays: [...p.overlays!, over('x', 0, 3)] }, 'm', wide).rows[0].height).toBe(wide.rows[1].height);
  });
  it('have names that count from the main track', () => {
    const l = layoutRows({ ...project(), overlays: [], tracks: { a1: { name: 'Music' } } }, 'm', 400);
    expect(l.rows.map(rowName)).toEqual(['Layer 1', 'Main', 'Music', 'Sound 2']);
  });
  it('divide items into name, pictures and sound', () => {
    expect(partsOf(23, true, true)).toEqual({ name: 23, film: null, wave: null });
    expect(partsOf(46, true, true)).toEqual({ name: 15, film: [15, 31], wave: null });
    const { film, wave } = partsOf(74, true, true);
    expect(film![0] + film![1]).toBe(wave![0]);
    expect(wave![0] + wave![1]).toBe(74);
  });
});

describe('places on an item', () => {
  const zone = (id: string, x: number, y: number, o: Partial<Clip> = {}) => {
    const p = project();
    p.clips = p.clips.map((c) => (c.id === id ? { ...c, ...o } : c));
    return zoneOf(p, itemsOn(p, 'main').find((i) => i.id === id)!, { height: 74 }, { x: x < 0 ? 200 + x : x, y, width: 200, pps: 50 });
  };
  it('are edges, cuts and the body', () => {
    expect(zone('a', 1, 60)).toEqual({ part: 'start' });
    expect(zone('a', -6, 60)).toEqual({ part: 'end' });
    // Between two clips the middle belongs to both.
    expect(zone('a', -1, 60)).toEqual({ part: 'cut', later: 'b' });
    expect(zone('b', 1, 60)).toEqual({ part: 'cut', later: 'b' });
    expect(zone('c', 1, 60)).toEqual({ part: 'start' });
    expect(zone('a', 100, 5)).toEqual({ part: 'body' });
  });
  it('are fade handles where the fade ends', () => {
    expect(zone('a', 13, 21)).toEqual({ part: 'fadeIn' });
    expect(zone('a', 50, 21, { fadeIn: 1 })).toEqual({ part: 'fadeIn' });
    expect(zone('a', 13, 21, { fadeIn: 1 })).toEqual({ part: 'body' });
    expect(zone('a', -50, 21, { fadeOut: 1 })).toEqual({ part: 'fadeOut' });
  });
  it('are the volume line and the points on it', () => {
    const wave = partsOf(74, true, true).wave!, y = wave[0] + 2 + (1 - gainToHeight(1)) * (wave[1] - 4);
    expect(zone('a', 100, y)).toEqual({ part: 'volume' });
    expect(zone('a', 100, y, { muted: true } as Partial<Clip>)).toEqual({ part: 'body' });
    const key = { t: 2, v: 1 };
    expect(zone('a', 100, y, { keyframes: { volume: [key] } } as Partial<Clip>)).toEqual({ part: 'volumeKey', key });
  });
});

describe('cuts', () => {
  it('are where two clips touch, or a transition starts from black', () => {
    expect(cutsOf(project()).map((c) => [c.id, c.at])).toEqual([['b', 4]]);
    const p = project();
    p.clips[2] = { ...p.clips[2], transition: { type: 'dissolve', duration: 1 } };
    expect(cutsOf(p).at(-1)).toMatchObject({ id: 'c', from: null, start: 10, end: 11 });
  });
  it('know the longest transition that fits', () => {
    const [cut] = cutsOf(project());
    expect(longestAt(cut)).toBeGreaterThan(0.5);
    expect(longestAt(cut)).toBeLessThanOrEqual(4);
  });
  it('show a transition as a tile with places to take, and as a line when there is no room', () => {
    const cutWith = (type: string, duration: number) => cutsOf({ ...project(), clips: [clip('a', 0), clip('b', 4, { transition: { type, duration } })] })[0];
    const cut = cutWith('dissolve', 1), at = (x: number) => tileZone(cut, 50, x);
    expect(tileOf(cut, 50)).toEqual({ width: 50, thin: false });
    expect([-24, -10, 0, 10, 24].map(at)).toEqual(['start', 'cut', 'cut', 'cut', 'end']);
    expect(tileOf(cut, 5)).toEqual({ width: 3, thin: true });
    expect(tileZone(cut, 5, 1)).toBe('cut');
    // At every cut there can be one that only blends the sound.
    expect([50, 100].map((pps) => tileOf(cutWith(SOUND_ONLY, 0.2), pps).thin)).toEqual([true, false]);
  });
  it('take detached sound along, also when only one of the clips has some', () => {
    const p = detachAudio(emptyProject({ clips: [clip('a', 0), clip('b', 4)] }), s.editCtx(), ['a']).project, [sound] = p.audio;
    expect(edgePartners(p, s.editCtx(), { id: 'b', edge: 'cut' })).toEqual([sound.id]);
    const parts = (q: Project) => [q.clips[0].out, q.clips[1].in, q.audio[0].out].map((v) => +v.toFixed(3));
    expect(parts(rollCut(p, s.editCtx(), 'b', 4.5))).toEqual([5.5, 1.5, 5.5]);
    expect(parts(rollCut(p, s.editCtx(), 'b', 3.5))).toEqual([4.5, 0.5, 4.5]);
    expect(parts(rollCut(p, s.editCtx(), 'b', 4.5, { swap: true }))).toEqual([5.5, 1.5, 5]);
    // Not over what comes next on its track.
    const next = { ...p, audio: [...p.audio, { ...clip('n', 4.2), track: sound.track }] };
    expect(parts(rollCut(next, s.editCtx(), 'b', 4.5))).toEqual([5.2, 1.2, 5.2]);
  });
});

describe('the part between in and out point', () => {
  it('is copied from all tracks, cut off at both ends, without those that are locked', () => {
    const board = copyPart({ ...project(), tracks: { a2: { locked: true } } }, s.editCtx(), 2, 5)!;
    expect(board.start).toBe(2);
    const part = (x: Partial<Clip & Title>) => (x.end === undefined ? [x.start, x.in, x.out] : [x.start, x.end]).map((v) => +v!.toFixed(3));
    const of = (kind: string) => board.items.filter((x) => x.kind === kind).map((x) => part(x.item as Partial<Clip & Title>));
    expect([of('clip'), of('overlay'), of('title'), of('audio')]).toEqual([[[2, 3, 5], [4, 1, 2]], [[2, 1, 4]], [[2, 3]], [[2, 3, 5]]]);
    expect(copyPart(project(), s.editCtx(), 20, 25)).toBeNull();
  });
});

describe('free places', () => {
  const at = (time: number, length: number, without: string[] = [], reach = 0.5) => fitInto(project(), 'v2', new Set(without), time, length, reach);
  it('are taken when they are close', () => {
    expect(at(4, 2)).toBe(4);
    expect(at(2.5, 2)).toBe(3);
    expect(at(6.5, 2)).toBe(6);
    expect(at(1.2, 2, ['t'])).toBe(1.2);
  });
  it('are left alone when they are far away or too small', () => {
    expect(at(1.5, 2)).toBe(1.5);
    expect(at(3.5, 6)).toBe(3.5);
    expect(at(2.5, 2, [], 0.2)).toBe(2.5);
  });
});

describe('the ruler', () => {
  const numbers = (from: number, to: number, pps: number, fps = 30) => ticksFor(from, to, pps, fps).filter((t) => t.label);
  it('has room for its numbers at every scale', () => {
    for (let pps = s.MIN_ZOOM; pps < 3000; pps *= 1.37) {
      const n = numbers(0, 1400 / pps, pps), gaps = n.slice(1).map((t, i) => (t.t - n[i].t) * pps);
      expect(Math.min(...gaps), `at ${pps}`).toBeGreaterThan(66);
      expect(ticksFor(0, 1400 / pps, pps, 30).length).toBeLessThan(300);
    }
  });
  it('shows whole frames when zoomed in, also at 29.97', () => {
    for (const fps of [25, 29.97, 59.94]) {
      const rate = fps === 25 ? 25 : Math.round(fps) * 1000 / 1001;
      for (const t of ticksFor(100, 102, 1200, fps)) expect(Math.abs(t.t * rate - Math.round(t.t * rate))).toBeLessThan(1e-6);
    }
  });
});

describe('volume', () => {
  it('goes to a height and back', () => {
    for (const v of [0, 0.01, 0.25, 0.5, 1, 1.4, 2]) expect(heightToGain(gainToHeight(v))).toBeCloseTo(v, 9);
    expect([heightToGain(-1), heightToGain(3)]).toEqual([0, 2]);
  });
  it('is called what people know', () => {
    expect([gainLabel(1), gainLabel(0.5), gainLabel(2), gainLabel(0)]).toEqual(['0.0 dB', '−6.0 dB', '+6.0 dB', 'Silent']);
    expect(gainBubble(0.5)).toBe('−6.0 dB · 50 %');
    expect(gainLabel(tidyGain(0.7))).toBe(gainLabel(0.7));
  });
});

describe('while dragging', () => {
  it('new items keep their ids from step to step', () => {
    const p = project(), names = steadyIds(), add = (time: number) => names(addMedia(p, s.editCtx(), { mediaIds: ['A'], track: 'v3', time }), p);
    const first = add(1), second = add(4);
    expect(second.select).toEqual(first.select);
    expect(second.project.overlays!.map((o) => o.id)).toEqual(first.project.overlays!.map((o) => o.id));
    expect(second.project.overlays!.find((o) => o.id === second.select[0])!.start).toBe(4);
  });
  it('the tracks scroll faster the further the pointer is outside', () => {
    expect(edgeSpeed(500, 0, 1000)).toBe(0);
    expect(edgeSpeed(5, 0, 1000)).toBeLessThan(0);
    expect(edgeSpeed(990, 0, 1000)).toBeGreaterThan(0);
    expect(edgeSpeed(1060, 0, 1000)).toBeGreaterThan(edgeSpeed(1000, 0, 1000));
    // No room to rest the pointer: better none at all.
    expect(edgeSpeed(5, 0, 100)).toBe(0);
  });
});

describe('sound', () => {
  /** Like the server: for every bucket the loudest peak and the mean level, 0..255. */
  const sound = (...parts: [seconds: number, level: number][]) => Uint8Array.from(parts.flatMap(([n, v]) => Array.from({ length: Math.round(n * PEAKS_PER_SECOND) }, () => [v, v * 0.7]).flat()));
  it('finds the pauses inside the part that is used', () => {
    const peaks = sound([2, 180], [2, 0], [2, 180], [2, 0]), at = { threshold: -40, minimum: 0.5, padding: 0.1 };
    const [first, ...more] = silencesIn({ in: 1, out: 6 }, peaks, at);
    expect(more).toEqual([]);
    expect(first.start).toBeCloseTo(2.1, 1);
    expect(first.end).toBeCloseTo(3.9, 1);
    expect(silencesIn({ in: 1, out: 6 }, peaks, { ...at, minimum: 3 })).toEqual([]);
    // Cut out of a clip at double speed, half the time goes.
    expect(cutLength(clip('x', 0, { speed: 2 }), [first])).toBeCloseTo((first.end - first.start) / 2, 6);
  });
  it('is careful with the quietest speaker', () => {
    const loud = sound([1, 200], [1, 12]), quiet = sound([1, 40], [1, 2]);
    expect(thresholdFor([loud, quiet])).toBe(Math.min(thresholdFor([loud]), thresholdFor([quiet])));
  });
  it('is drawn with its peaks at every scale', () => {
    const raw = sound([100, 8]), click = 50;
    raw[2 * click * PEAKS_PER_SECOND] = 255;
    const wave = buildWaveform(raw), out: [number, number] = [0, 0];
    for (const step of [0.01, 0.1, 1, 7, 40]) {
      levelBetween(wave, click - step / 2, click + step / 2, out);
      expect(out[0], `${step} s in one line`).toBe(1);
      expect(out[1]).toBeLessThan(0.05);
      levelBetween(wave, 0, step / 2, out);
      expect(out[0]).toBeLessThan(0.05);
    }
  });
});

describe('words', () => {
  it('say when and how long', () => {
    expect([clock(4.4), clock(3604), change(-0.5), change(1), change(-1.5), span(65.1)]).toEqual(['0:04 12f', '1:00:04', '−15f', '+1s', '−1s 15f', '1:05 3f']);
    expect([lasting(5.24), lasting(65.2)]).toEqual(['5.2 s', '1:05.2']);
    expect(describeItem(project().clips[1], 'clip', 4, 8)).toBe('Clip A.mp4, 0:04 to 0:08');
  });
});
