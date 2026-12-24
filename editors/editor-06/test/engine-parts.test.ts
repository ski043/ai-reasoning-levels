// The parts of the preview engine that work without a browser.
import { describe, expect, it } from 'vitest';
import { compileProject } from '@shared/timing';
import type { MediaItem, Project } from '@shared/types';
import { Mixer } from '@shared/audio';
import { h264Setup, splitH264, splitJpeg } from '../src/client/engine/bitstream';
import { FrameStore } from '../src/client/engine/frame-store';
import { PcmStore } from '../src/client/engine/pcm-store';
import { player } from '../src/client/engine/player';
import { AutoQuality } from '../src/client/engine/quality';
import { Run } from '../src/client/engine/run';
import { SoundMix, type RunOrder } from '../src/client/engine/sound-mix';
import { SoundWatcher } from '../src/client/engine/sound-project';
import { RATE, SoundQueue, type Block, type Delivery, type News } from '../src/client/engine/sound-queue';
import { fit } from '../src/client/engine/stage';
import { clip, difference, frequency, mediaOf, pcm, project, readerOf, sine, sound, type Files } from './audio-helpers';

/** Index of the first sample that differs, or -1. Comparing long arrays with toEqual would take minutes to explain a difference. */
const firstDifference = (a: Float32Array, b: Float32Array): number => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return i;
  return -1;
};

const steepest = (x: Float32Array): number => x.reduce((most, v, i) => (i ? Math.max(most, Math.abs(v - x[i - 1])) : 0), 0);

describe('preview segments', () => {
  const nal = (long: boolean, type: number, ...bytes: number[]) => [...(long ? [0] : []), 0, 0, 1, type, ...bytes];

  it('are cut at the access unit delimiters', () => {
    const first = [...nal(true, 9, 0x10), ...nal(true, 0x67, 0x64, 0, 0x1f, 0xac), ...nal(false, 0x68, 1), ...nal(false, 0x65, 5, 0, 0, 3, 1)], second = [...nal(true, 9, 0x30), ...nal(false, 0x41, 7, 7)];
    expect(splitH264(new Uint8Array([...first, ...second])).map((f) => [...f])).toEqual([first, second]);
    expect(h264Setup(new Uint8Array(first))?.codec).toBe('avc1.64001f');
    expect(h264Setup(new Uint8Array(second))).toBeNull();
    expect(splitH264(new Uint8Array(0))).toEqual([]);
  });
  it('of JPEG files are cut where the pictures end', () => {
    const picture = (...data: number[]) => [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0xff, 0xd9, 0xff, 0xda, 0, 3, 1, ...data, 0xff, 0xd9];
    const a = picture(1, 0xff, 0, 2, 0xff, 0xd3, 9), b = picture(4);
    expect(splitJpeg(new Uint8Array([...a, ...b])).map((f) => [...f])).toEqual([a, b]);
  });
});

describe('time', () => {
  const run = (rate: number, more: Partial<{ start: number; end: number; loop: boolean }> = {}, fps = 30) => new Run(10, rate, fps, { start: 0, end: 100, loop: false, ...more }, false, 0);

  it('turns seconds into frames in both directions and around the loop', () => {
    expect(run(1).frameAt(run(1).positionAt(1))).toBe(40);
    expect(run(-1).frameAt(run(-1).positionAt(0.1))).toBe(7);
    const loop = run(1, { start: 5, end: 25, loop: true });
    expect([0, 0.49, 0.5, 0.51, 1.2].map((s) => loop.frameAt(loop.positionAt(s)))).toEqual([10, 24, 5, 5, 6]);
    expect(run(1).isOver(run(1).positionAt(3.1))).toBe(true);
    expect(loop.isOver(loop.positionAt(1000))).toBe(false);
  });
  it('knows which frames come next', () => {
    expect(run(1, { start: 0, end: 13 }).following(10, 5)).toEqual([10, 11, 12]);
    expect(run(-1).following(2, 5)).toEqual([2, 1, 0]);
    expect(run(1, { start: 8, end: 12, loop: true }).following(10, 9)).toEqual([10, 11, 8, 9]);
    expect(run(8).following(16, 3)).toEqual([16, 24, 32]);
  });
  it('shows a frame a moment late rather than skipping it', () => {
    const r = run(1);
    r.shown = 20;
    expect(r.frameAt(22.2)).toBe(21);
    expect(r.frameAt(22.6)).toBe(22);
  });
  it('goes on from the same place when the limits change', () => {
    const r = run(1, { start: 0, end: 100, loop: true });
    const before = r.positionAt(1);
    r.setLimits({ start: 30, end: 60, loop: true }, 1);
    expect(r.positionAt(1)).toBe(before);
    expect(r.positionAt(2)).toBe(40);
  });
});

describe('the last step before the loudspeaker', () => {
  const ramp = (from: number, size = 1024): Float32Array => Float32Array.from({ length: size }, (_, i) => (from + i) / 1e6);
  const block = (run: number, from: number, last = false, size = 1024): Block => ({ type: 'block', run, left: ramp(from, size), right: ramp(from, size), last });
  function open() {
    const news: News[] = [], queue = new SoundQueue((n) => news.push(n), () => {});
    let time = 0;
    const pull = (count: number) => {
      const out = new Float32Array(count * 128);
      for (let i = 0; i < count; i++, time += 128 / RATE) queue.pull(out.subarray(i * 128, i * 128 + 128), new Float32Array(128), time);
      return out;
    };
    return { news, queue, pull };
  }

  it('waits for the start, then plays blocks without a seam', () => {
    const { news, queue, pull } = open();
    for (let i = 0; i < 5; i++) queue.deliver(block(1, i * 1024));
    expect(news).toEqual([{ type: 'ready', run: 1 }]);
    expect(pull(4).every((v) => v === 0)).toBe(true);
    queue.order({ type: 'go', run: 1 });
    const out = pull(30);
    expect(news[1]).toMatchObject({ type: 'started', played: 0, time: (4 * 128) / RATE });
    expect(firstDifference(out.subarray(96), ramp(0, 30 * 128).subarray(96))).toBe(-1);
    expect(out[10]).toBeLessThan(10 / 1e6);
  });
  it('stops softly when nothing follows and goes on where it stopped', () => {
    const { news, queue, pull } = open();
    for (let i = 0; i < 3; i++) queue.deliver(block(1, 500_000 + i * 1024));
    queue.order({ type: 'go', run: 1 });
    const out = pull(30);
    expect(news.map((n) => n.type)).toEqual(['ready', 'started', 'starved']);
    expect(steepest(out)).toBeLessThan(0.02);
    for (let i = 3; i < 8; i++) queue.deliver(block(1, 500_000 + i * 1024));
    expect(news.at(-1)!.type).toBe('ready');
    queue.order({ type: 'go', run: 1 });
    pull(8);
    const again = news.at(-1)!;
    expect(again.type === 'started' && again.played).toBeGreaterThan(2048);
  });
  it('forgets what belongs to an older run', () => {
    const { queue, pull, news } = open();
    for (let i = 0; i < 4; i++) queue.deliver(block(1, 0));
    queue.order({ type: 'stop', run: 1 });
    queue.deliver(block(1, 0));
    queue.order({ type: 'go', run: 1 });
    expect(pull(4).every((v) => v === 0)).toBe(true);
    queue.deliver(block(2, 0, true, 300));
    queue.order({ type: 'go', run: 1 });
    expect(pull(1).every((v) => v === 0)).toBe(true);
    queue.order({ type: 'go', run: 2 });
    expect(pull(4)[200]).toBeCloseTo(200 / 1e6, 9);
    expect(news.map((n) => n.run)).toEqual([1, 2, 2]);
  });
});

describe('mixing ahead', () => {
  const files: Files = { a: pcm(6, sine(440)), b: pcm(6, (t) => 0.2 * Math.sin(2 * Math.PI * 90 * t * t)) };
  const song = project({ audio: [sound({ mediaId: 'a', out: 5, fadeIn: 0.5 }), sound({ id: 'b', mediaId: 'b', start: 1, out: 4, volume: 0.6, pan: -0.5 })] });
  const media = ['a', 'b'].map((id) => ({ ...mediaOf(files)(id)!, width: null, height: null, ready: true }));
  const load = async (id: string, start: number, count: number) => readerOf(files).get(id, start, count)!.slice();

  /** Plays through a run: takes blocks as soon as they are there. */
  async function play(order: Partial<RunOrder>, samples: number, during?: (made: number, mix: SoundMix) => void) {
    const parts: Block[] = [];
    const mix = new SoundMix(new PcmStore(load), (d: Delivery) => { if (d.type === 'block') parts.push(d); });
    mix.setProject({ project: song, media });
    mix.start({ run: 1, from: 0, rate: 1, start: 0, end: 5 * RATE, loop: false, ...order });
    let made = 0, seen = 0;
    while (made < samples) {
      // Messages between threads arrive one by one, never in the middle of other work.
      await new Promise((r) => setImmediate(r));
      if (seen === parts.length) continue;
      for (; seen < parts.length; seen++) { made += parts[seen].left.length; during?.(made, mix); }
      mix.played(1, made - 1000);
      if (parts.at(-1)!.last) break;
    }
    const left = new Float32Array(made);
    let at = 0;
    for (const p of parts.slice(0, seen)) { left.set(p.left, at); at += p.left.length; }
    return left;
  }
  const direct = (stretches: [number, number][]) => {
    const mixer = new Mixer(compileProject(song), mediaOf(files)), all = stretches.map(([from, count]) => {
      const l = new Float32Array(count);
      mixer.render(from, count, readerOf(files), l, new Float32Array(count));
      return l;
    });
    return Float32Array.from(all.flatMap((l) => [...l]));
  };

  it('gives exactly what the export gives', async () => {
    const out = await play({ from: 12_345 }, 100_000);
    expect(firstDifference(out.subarray(0, 100_000), direct([[12_345, 100_000]]))).toBe(-1);
  });
  it('goes around the loop without a gap', async () => {
    const out = await play({ from: 20_000, start: 10_000, end: 40_000, loop: true }, 80_000);
    expect(firstDifference(out.subarray(0, 80_000), direct([[20_000, 20_000], [10_000, 30_000], [10_000, 30_000]]))).toBe(-1);
  });
  it('ends with the project', async () => {
    const out = await play({ from: 235_200, end: 5 * RATE }, 1e6);
    expect(out.length).toBeLessThan(0.1 * RATE + 1024);
  });
  it('plays faster and slower', async () => {
    const fast = await play({ from: 2 * RATE, rate: 2, end: 8 * RATE }, 48_000), slow = await play({ from: 0, rate: 0.5 }, 20_000);
    expect(fast.length).toBeGreaterThan(40_000);
    // Only the tone of file a goes on to the end; b is below it. Measured where a stands alone.
    const alone = await play({ from: 0, rate: 2, end: RATE }, 20_000);
    expect(frequency(alone, 6000, 20_000)).toBeCloseTo(880, 0);
    expect(frequency(slow, 6000, 20_000)).toBeCloseTo(220, 0);
  });
  it('takes over a change within its reserve and without a jump', async () => {
    let changed = 0;
    const quiet = project({ ...song, audio: song.audio.map((a) => ({ ...a, volume: 0.1 })) });
    const out = await play({ from: 2 * RATE }, 60_000, (made, mix) => { if (!changed && made > 20_000) { changed = made; mix.setProject({ project: quiet, media }); } });
    expect(difference(out, direct([[2 * RATE, 60_000]]), 0, changed)).toBeLessThan(-100);
    // 120 ms are mixed already, then it takes one block and a short glide.
    const tail = out.subarray(changed + 5760 + 1024 + 512, 60_000);
    expect(Math.max(...tail)).toBeLessThan(0.07);
    expect(steepest(out.subarray(0, 60_000))).toBeLessThan(0.05);
  });
  it('is silent about files that are not ready, and tries again after errors', async () => {
    let calls = 0;
    const store = new PcmStore(async (id, start, count) => { if (++calls < 3) throw new Error('away'); return load(id, start, count); });
    store.setSilent(['b']);
    expect(store.prepare([{ mediaId: 'b', start: 0, count: 100 }])).toBeNull();
    expect(store.get('b', 0, 100)).toBeNull();
    const need = [{ mediaId: 'a', start: 95_990, count: 20 }];
    for (let wait = store.prepare(need); wait; wait = store.prepare(need)) await wait;
    expect([...store.get('a', 95_990, 20)!]).toEqual([...files.a.subarray(95_990 * 2, 96_010 * 2)]);
  });
});

describe('what the mixer is told', () => {
  const item = (more: Partial<MediaItem> = {}) => ({ id: 'a', type: 'video', duration: 5, hasAudio: true, fps: 30, derived: { audio: 'pending', video: 'ready', progress: 0 }, ...more }) as MediaItem;
  const p: Project = project({ clips: [clip({ mediaId: 'a', out: 3 })] });

  it('is only what can be heard', () => {
    const w = new SoundWatcher(), table = { a: item() };
    expect(w.changed(p, table)?.media[0].ready).toBe(false);
    expect(w.changed(p, table)).toBeNull();
    expect(w.changed({ ...p, clips: p.clips.map((c) => ({ ...c, scale: 2, color: { exposure: 5 } })) }, table)).toBeNull();
    expect(w.changed({ ...p, name: 'Other', titles: [] }, { ...table })).toBeNull();
    expect(w.changed({ ...p, clips: p.clips.map((c) => ({ ...c, volume: 0.5 })) }, table)?.project.clips[0].volume).toBe(0.5);
    expect(w.changed({ ...p, master: { volume: 0.4 } } as Project, table)).not.toBeNull();
    expect(w.changed({ ...p, master: { volume: 0.4 } } as Project, { a: item({ derived: { audio: 'ready', video: 'ready', progress: 1 } }) })?.media[0].ready).toBe(true);
  });
});

describe('memory and quality', () => {
  it('keeps the pictures used last and closes each one once', () => {
    const closed: number[] = [], store = new FrameStore(4 * 100);
    const image = (id: number) => ({ width: 10, height: 10 / 4, close: () => closed.push(id) }) as unknown as ImageBitmap;
    for (let i = 0; i < 4; i++) store.add('v', i, image(i));
    store.get('v', 0);
    store.add('v', 9, image(9));
    store.add('v', 9, image(10));
    expect(closed).toEqual([1, 10]);
    expect([store.has('v', 0), store.has('v', 1), store.bytes]).toEqual([true, false, 400]);
    expect(store.nearest('v', 5, 3)).toBe(store.get('v', 3));
    expect(store.nearest('v', 50, 3)).toBeUndefined();
    store.clear();
    expect([closed.length, store.bytes, store.size]).toEqual([6, 0, 0]);
  });
  it('lowers the resolution while drawing takes too long, and tries again later', () => {
    const q = new AutoQuality(), note = (n: number, cost: number) => { for (let i = 0; i < n; i++) q.note(cost, 16, 0); };
    note(24, 4);
    expect(q.level).toBe(1);
    note(24, 14);
    expect(q.level).toBeCloseTo(0.7);
    note(24 * 5, 2);
    expect(q.level).toBe(1);
    note(10, 60);
    expect(q.level).toBeCloseTo(0.34);
    q.reset();
    note(24 * 40, 20);
    expect(q.level).toBeCloseTo(0.34);
  });
  it('gives the resolution back when frames get lost for other reasons', () => {
    const q = new AutoQuality(), lose = (n: number, share: number) => { for (let i = 0; i < n; i++) q.note(3, 16, i % 10 < share * 10 ? 1 : 0); };
    lose(24, 0.4);
    expect(q.level).toBeCloseTo(0.7);
    lose(24, 0.4);
    expect(q.level).toBe(1);
    lose(240, 0.4);
    expect(q.level).toBe(1);
  });
  it('draws at the size of the canvas but never larger than the project', () => {
    const project = { width: 1920, height: 1080 }, full = { part: 1, limit: 1 };
    expect(fit({ width: 960, height: 540 }, project, full)).toEqual({ width: 960, height: 540 });
    expect(fit({ width: 961, height: 540 }, project, full)).toEqual({ width: 961, height: 540 });
    expect(fit({ width: 3840, height: 2160 }, project, full)).toEqual(project);
    expect(fit({ width: 3840, height: 2160 }, project, { part: 1, limit: 0.5 })).toEqual({ width: 960, height: 540 });
    expect(fit({ width: 1000, height: 1000 }, project, full)).toEqual({ width: 1000, height: 563 });
  });
});

it('without a page the player still keeps its state', async () => {
  player.set({ volume: 0.5, loop: true });
  player.seek(10);
  player.play();
  expect(player.state).toMatchObject({ volume: 0.5, loop: true, frame: 0, playing: false });
  await player.settled();
  player.set({ volume: 1, loop: false });
});
