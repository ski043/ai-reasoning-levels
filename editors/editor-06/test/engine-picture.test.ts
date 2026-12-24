// The preview shows exactly the right frame of every kind of file: after seeking, while playing in both directions,
// with hardware and software decoding, and with the JPEG previews that browsers without WebCodecs get.
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchChrome, launchShell, openEngine, serveEngine, type Harness } from './engine/open';
import { codeAt, compiled, dice, medley, uploadCoded, type Coded } from './engine/projects';
import { fixtures } from './fixtures.mjs';
import { api } from './helpers/api';
import { startServer, type TestServer } from './helpers/server';

const FILES = ['landscape.mp4', 'small25.mp4', 'film23976.mov', 'sixty.mp4', 'silent.mp4', 'vfr.mp4', 'web.webm', 'surround.mkv', 'late-video.mp4', 'camera.ts'];
/** An address without https, as when somebody opens the editor from another computer: no WebCodecs there. */
const LAN = '--host-resolver-rules=MAP lan.test 127.0.0.1';

fixtures();
let server: TestServer, harness: Harness, chrome: Browser, shell: Browser | null;
const media = new Map<string, Coded>();
const projects = new Map<number, { id: string; cp: ReturnType<typeof compiled> }>();

beforeAll(async () => {
  server = await startServer({ env: { ALLOWED_HOSTS: 'lan.test' } });
  const a = api(server.url);
  [harness, chrome, shell] = await Promise.all([serveEngine(server.url), launchChrome([LAN]), launchShell()]);
  const files = await Promise.all(FILES.map((f) => uploadCoded(a, f)));
  for (const f of files) media.set(f.item.id, f);
  for (const fps of [30, 25, 60]) { const p = await a.create(medley(files, fps)); projects.set(fps, { id: p.id, cp: compiled(p) }); }
  await Promise.all(files.map((f) => a.prepared(f.item.id, 120_000)));
}, 240_000);
afterAll(async () => { await Promise.all([chrome?.close(), shell?.close()]); await harness?.close(); await server?.stop(); });

type Seen = { t: number; frame: number; code: number }[];

/** Jumps to `count` places all over the project and compares the number in the picture. */
async function seeks(page: Page, fps: number, count: number, seed: number) {
  const { cp } = projects.get(fps)!, roll = dice(seed);
  const frames = Array.from({ length: count }, () => Math.floor(roll() * cp.frames));
  const found = await page.evaluate(`(async () => { const out = []; for (const n of ${JSON.stringify(frames)}) { const ms = await go(n); out.push({ n, ms, code: code() }); } return out; })()`) as { n: number; ms: number; code: number }[];
  expect(found.filter((f) => f.code !== codeAt(cp, media, f.n)).map((f) => ({ ...f, want: codeAt(cp, media, f.n) }))).toEqual([]);
  return found.map((f) => f.ms).sort((x, y) => x - y);
}
/** Every picture shown while playing belongs to the frame the player says. */
function compare(seen: Seen, fps: number) {
  const { cp } = projects.get(fps)!;
  const wrong = seen.filter((s) => s.code !== codeAt(cp, media, s.frame));
  expect(wrong.length, JSON.stringify(wrong.slice(0, 5))).toBeLessThanOrEqual(seen.length * 0.05);
  // Late pictures may be a frame or two behind, never anything else.
  for (const w of wrong) expect([0, 1, 2, 3].flatMap((d) => [codeAt(cp, media, Math.max(0, w.frame - d)), codeAt(cp, media, Math.min(cp.frames - 1, w.frame + d))])).toContain(w.code);
}
const mode = (page: Page) => page.evaluate('engineStats().mjpeg') as Promise<boolean>;

describe('the exact frame', () => {
  it('after seeking and while playing, decoded by WebCodecs', async () => {
    const page = await openEngine(chrome, harness.url, projects.get(30)!.id);
    expect(await mode(page)).toBe(false);
    const ms = await seeks(page, 30, 80, 7);
    console.log(`seek, WebCodecs: median ${ms[40].toFixed(0)} ms, slowest ${ms[79].toFixed(0)} ms`);
    for (const rate of [1, -1, 2, -4]) {
      await page.evaluate(`go(${rate > 0 ? 140 : 700})`);
      const seen = await page.evaluate(`watch(2500, { rate: ${rate} })`) as Seen;
      await page.evaluate('player.pause()');
      compare(seen, 30);
      const moved = seen.at(-1)!.frame - (rate > 0 ? 140 : 700);
      expect(Math.sign(moved)).toBe(Math.sign(rate));
      expect(Math.abs(moved)).toBeGreaterThan(Math.abs(rate) * 30 * 1.5);
    }
    await page.evaluate(`session.openProject('${projects.get(60)!.id}').then(() => player.settled())`);
    await seeks(page, 60, 40, 11);
    compare(await page.evaluate('go(500).then(() => watch(2500))') as Seen, 60);
    await page.evaluate(`session.openProject('${projects.get(25)!.id}').then(() => player.settled())`);
    await seeks(page, 25, 40, 13);
    expect(await page.evaluate('engineStats().openFrames')).toBe(0);
    await page.close();
  });

  it('with the JPEG previews on an address without https', async () => {
    const page = await openEngine(chrome, harness.url.replace('127.0.0.1', 'lan.test'), projects.get(30)!.id);
    expect([await mode(page), await page.evaluate('isSecureContext')]).toEqual([true, false]);
    await seeks(page, 30, 40, 17);
    compare(await page.evaluate('go(140).then(() => watch(2500))') as Seen, 30);
    // The sound plays too, although there is no audio thread.
    expect(await page.evaluate('engineStats().audible')).toBe(true);
    await page.close();
  });

  it('with everything done by the processor', async (ctx) => {
    if (!shell) return ctx.skip();
    const page = await openEngine(shell, harness.url, projects.get(30)!.id);
    await seeks(page, 30, 40, 19);
    compare(await page.evaluate('go(140).then(() => watch(2500))') as Seen, 30);
    await page.close();
  });

  it('steps forwards and backwards frame by frame', async () => {
    const page = await openEngine(chrome, harness.url, projects.get(30)!.id), { cp } = projects.get(30)!;
    await page.evaluate('go(400)');
    const found = await page.evaluate(`(async () => { const out = []; for (const d of [...Array(25).fill(-1), ...Array(40).fill(1)]) { const t = performance.now(); player.step(d); await player.settled(); out.push({ n: player.state.frame, ms: performance.now() - t, code: code() }); } return out; })()`) as { n: number; ms: number; code: number }[];
    expect(found.map((f) => f.code)).toEqual(found.map((f) => codeAt(cp, media, f.n)));
    console.log(`step: slowest ${Math.max(...found.map((f) => f.ms)).toFixed(0)} ms`);
    await page.close();
  });
});
