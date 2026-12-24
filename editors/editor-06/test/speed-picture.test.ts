// Clips with a speed curve and smooth slow motion as they are seen: each picture of the export against the plain formula,
// and the preview against the export. The fixtures carry their frame number as a barcode.
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { itemLength, partOf, type CurvePoint, type Played } from '@shared/timing';
import { launchChrome, openEngine, serveEngine, type Harness } from './engine/open';
import { project } from './helpers/api';
import { exporter, framesOf, type Frames } from './helpers/exports';
import { codesIn } from './helpers/frames';
import { startServer, type TestServer } from './helpers/server';

let server: TestServer, e: ReturnType<typeof exporter>, harness: Harness, chrome: Browser;
beforeAll(async () => { server = await startServer(); e = exporter(server.url); [harness, chrome] = await Promise.all([serveEngine(server.url), launchChrome()]); }, 240_000);
afterAll(async () => { e.clean(); await chrome?.close(); await harness?.close(); await server?.stop(); });

const points = (...p: [number, number][]): CurvePoint[] => p.map(([at, v]) => ({ at, v }));
const FPS = 30;

/** Seconds of the file that are over at each frame, found by adding up the speed in tiny steps instead of with the formula. */
function counted(curve: CurvePoint[], used: number, frames: number): number[] {
  const STEPS = 400, out: number[] = [];
  let played = 0;
  for (let n = 0; n < frames; n++) {
    out.push(played);
    for (let k = 0; k < STEPS; k++) {
      // Speed squared is a straight line over the file. Heun's method: with the speed at both ends of the step.
      const speed = (x: number) => { const i = Math.max(1, curve.findIndex((p) => p.at >= Math.min(1, x / used))), a = curve[i - 1], b = curve[i]; return Math.sqrt(a.v ** 2 + ((b.v ** 2 - a.v ** 2) * (Math.min(1, x / used) - a.at)) / (b.at - a.at)); };
      const dt = 1 / FPS / STEPS, v = speed(played);
      played += ((v + speed(played + v * dt)) / 2) * dt;
    }
  }
  return out;
}
/** Both neighbours count where a moment lies on the border between two pictures. */
const isAt = (code: number, exact: number) => code === Math.floor(exact + 0.03) || code === Math.floor(exact - 0.03);

interface Part extends Played { mediaId: string; start: number; slowMotion?: 'blend' }
const lay = (clips: Omit<Part, 'start'>[]): Part[] => {
  let frame = 0;
  return clips.map((c) => { const start = frame / FPS; frame += Math.round(itemLength(c) * FPS); return { ...c, start }; });
};

/** A little more or less of the file, so that it lasts whole frames. */
const whole = <T extends Played>(c: T): T => ({ ...c, out: c.in + ((c.out - c.in) * Math.round(itemLength(c) * FPS)) / FPS / itemLength(c) });

const into = points([0, 1], [0.35, 1], [0.65, 0.3], [1, 0.3]), fast = points([0, 1], [0.15, 1], [0.35, 5], [0.65, 5], [0.85, 1], [1, 1]), long = points([0, 0.5], [1, 2.5]);

describe('exported pictures', () => {
  it('follow the curve frame by frame, forwards and backwards', async () => {
    const l = await e.media('landscape.mp4'), used = 5;
    const curves = [into, fast, long], clips = lay([...curves.map((speedCurve) => ({ mediaId: l.id, in: 1, out: 1 + used, speedCurve })), { mediaId: l.id, in: 2, out: 2 + used, reverse: true, speedCurve: into }]);
    const codes = await codesIn(await e.file({ clips }));
    const wrong: string[] = [];
    clips.forEach((c, i) => {
      const from = Math.round(c.start * FPS), n = Math.round(itemLength(c) * FPS);
      counted(c.speedCurve!, used, n).forEach((played, k) => {
        // Backwards the picture that has just been left is shown.
        const exact = c.reverse ? (c.out - played) * FPS - 0.5 : (c.in + played) * FPS;
        if (!isAt(codes[from + k], exact)) wrong.push(`clip ${i}, frame ${k}: ${codes[from + k]} instead of ${exact.toFixed(2)}`);
      });
    });
    expect(wrong).toEqual([]);
    expect(codes.length).toBe(Math.round((clips.at(-1)!.start + itemLength(clips.at(-1)!)) * FPS));
  });

  it('are the same when the clip is split, also where pictures are mixed', async () => {
    const l = await e.media('landscape.mp4');
    const base = { mediaId: l.id, in: 1, out: 5, speedCurve: into, slowMotion: 'blend' as const }, len = Math.round(itemLength(base) * FPS) / FPS, all = { ...base, ...partOf(base, 0, len) };
    const cuts = [0, 37, 90, 91, 150].map((f) => f / FPS).concat(len), pieces = lay(cuts.slice(1).map((to, i) => clean({ ...base, ...partOf(all, cuts[i], to) })));
    const [a, b] = await Promise.all([e.file({ clips: lay([clean(all)]) }), e.file({ clips: pieces })].map(async (f) => framesOf(await f)));
    expect(b.count).toBe(a.count);
    for (let n = 0; n < a.count; n++) expect([n, bitOf(b, n)]).toEqual([n, expect.closeTo(bitOf(a, n), -1.2)]);
  });

  it('mix the two neighbours in smooth slow motion', async () => {
    const l = await e.media('landscape.mp4');
    const f = await framesOf(await e.file({ clips: [{ mediaId: l.id, start: 0, in: 1, out: 2, speed: 0.25, slowMotion: 'blend' }, { mediaId: l.id, start: 4, in: 1, out: 2, speed: 0.25 }] }));
    expect(f.count).toBe(240);
    for (let n = 0; n < 116; n++) {
      // The last bit of the number changes with every picture of the file, so it shows how much of the next one there is.
      const odd = Math.floor(n / 4) % 2, part = (n % 4) / 4, shown = bitOf(f, n) / 255;
      expect([n, shown]).toEqual([n, expect.closeTo(odd ? 1 - part : part, 0.9)]);
      expect([n, Math.round(bitOf(f, 120 + n) / 255)]).toEqual([n, odd]);
    }
  });
});

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
/** Brightness (0..255) of the lowest bit of the barcode. */
const bitOf = (f: Frames, n: number, bit = 0) => f.at(n, (bit + 0.5) / 16, 0.75)[1];
const BITS = [0, 1, 2, 3, 4];

describe('the preview', () => {
  it('shows what the export does, along curves and in smooth slow motion', async () => {
    const [l, s] = await Promise.all([e.media('landscape.mp4'), e.media('sixty.mp4')]);
    const parts: Omit<Part, 'start'>[] = [
      { mediaId: l.id, in: 1, out: 4, speedCurve: into, slowMotion: 'blend' }, { mediaId: s.id, in: 0.5, out: 3.5, speedCurve: points([0, 2], [0.5, 0.2], [1, 0.2]), slowMotion: 'blend' },
      { mediaId: l.id, in: 0, out: 9, speedCurve: fast }, { mediaId: l.id, in: 4, out: 6, reverse: true, speedCurve: into, slowMotion: 'blend' },
    ], clips = lay(parts.map(whole));
    // A mixed clip under a transition goes on moving there.
    const p = await e.create(project({ clips: clips.map((c, i) => (i === 1 ? { ...c, transition: { type: 'dissolve', duration: 0.5 } } : c)) }));
    const file = await framesOf(await e.download(await e.export(p.id)));
    await Promise.all([e.prepared(l.id, 120_000), e.prepared(s.id, 120_000)]);
    const page = await openEngine(chrome, harness.url, p.id);
    const frames = Array.from({ length: 70 }, (_, i) => Math.floor(((i + 0.5) * file.count) / 70));
    const seen = await page.evaluate(`(async () => { const out = []; for (const n of ${JSON.stringify(frames)}) { await go(n); out.push([${BITS}].map((b) => pixel((b + 0.5) / 16, 0.75)[1])); } return out; })()`) as number[][];
    const off = frames.map((n, i) => ({ n, export: BITS.map((b) => bitOf(file, n, b)), preview: seen[i] }));
    expect(off.filter((x) => BITS.some((b) => Math.abs(x.export[b] - x.preview[b]) > 12))).toEqual([]);
    // While playing, too: what is on screen belongs to the frame of the player, or one next to it.
    const played = await page.evaluate(`go(0).then(async () => { player.play(); const out = []; const end = performance.now() + 5000; while (performance.now() < end) { await frame(); await Promise.resolve(); out.push([player.state.frame, pixel(0.5 / 16, 0.75)[1]]); } player.pause(); return out; })`) as [number, number][];
    const late = played.filter(([n, v]) => ![0, -1, 1, -2].some((d) => Math.abs(bitOf(file, Math.max(0, Math.min(file.count - 1, n + d))) - v) < 30));
    expect(late.length, JSON.stringify(late.slice(0, 8))).toBeLessThan(played.length * 0.05);
    expect(await page.evaluate('engineStats().openFrames')).toBe(0);
    await page.close();
  });
});
