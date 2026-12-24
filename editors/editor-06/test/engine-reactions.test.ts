// The player looks after itself: it follows edits, survives bad connections, broken decoders and missing files, and
// keeps the last good picture on screen meanwhile.
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaItem, Project } from '@shared/types';
import { launchChrome, openEngine, serveEngine, type Harness } from './engine/open';
import { dir, fixtures } from './fixtures.mjs';
import { api, project } from './helpers/api';
import { startServer, type TestServer } from './helpers/server';

fixtures();
let server: TestServer, harness: Harness, chrome: Browser, page: Page;
let video: MediaItem, film: Project, other: Project;

beforeAll(async () => {
  server = await startServer();
  const a = api(server.url);
  [harness, chrome] = await Promise.all([serveEngine(server.url), launchChrome()]);
  const [landscape, small] = await Promise.all(['landscape.mp4', 'small25.mp4'].map((f) => a.upload(dir + f)));
  await Promise.all([landscape, small].map((m) => a.prepared(m.id, 120_000)));
  video = landscape;
  film = await a.create(project({ clips: [{ mediaId: landscape.id, start: 0, in: 0, out: 10 }] }));
  other = await a.create(project({ clips: [{ mediaId: small.id, start: 0, in: 2, out: 5 }], titles: [{ id: 't', text: 'Hello', start: 0, end: 3, x: 0.5, y: 0.3, size: 0.2, color: '#ffffff', style: { font: 'bebas-neue' } }] }));
  page = await openEngine(chrome, harness.url, film.id);
}, 240_000);
afterAll(async () => { await chrome?.close(); await harness?.close(); await server?.stop(); });

type Seen = { t: number; frame: number; code: number; buffering: boolean }[];
const state = (p = page) => p.evaluate('player.state') as Promise<{ frame: number; playing: boolean; rate: number; buffering: boolean }>;
const again = (p = page) => p.evaluate(`session.openProject('${film.id}').then(() => player.settled())`);
const PREVIEW = '**/api/media/*/preview/**';

describe('edits', () => {
  it('are on screen in the next refresh, also while playing', async () => {
    const seen = await page.evaluate(`(async () => {
      const out = [];
      const show = (fill) => store.commit('Add shape', (p) => ({ ...p, overlays: fill ? [{ id: 's', kind: 'shape', track: 1, start: 0, in: 0, out: 10, volume: 1, fadeIn: 0, fadeOut: 0, shape: { type: 'rect', w: 0.3, h: 0.3, fill } }] : [] }));
      const look = async (fill) => { show(fill); await frame(); await frame(); out.push(pixel(0.5, 0.5)); };
      await go(50); await wait(300);
      await look('#ff0000'); await look('#00ff00');
      player.play(); await wait(500);
      await look('#0000ff'); await wait(100); await look('#ff00ff');
      player.pause(); show(null); await player.settled();
      return out;
    })()`);
    expect(seen).toEqual([[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 0, 255]]);
  });

  it('that make the project shorter bring the playhead back', async () => {
    const r = await page.evaluate(`(async () => {
      await go(280);
      store.commit('Trim', (p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, out: 5 })) })); await player.settled();
      const out = [player.state.frame, code()];
      store.undo(); await player.settled();
      return out;
    })()`);
    expect(r).toEqual([150, 149]);
  });

  it('keep the time when the frame rate changes', async () => {
    const r = await page.evaluate(`(async () => {
      await go(90);
      store.commit('Frame rate', (p) => ({ ...p, fps: 60 })); await player.settled();
      const out = [player.state.frame, code()];
      store.undo(); await player.settled();
      return [...out, player.state.frame];
    })()`);
    expect(r).toEqual([180, 90, 90]);
  });
});

describe('playing', () => {
  it('stops at the last frame and then starts over', async () => {
    await page.evaluate('go(285).then(() => watch(2000))');
    expect(await state()).toMatchObject({ frame: 299, playing: false, rate: 1 });
    expect(await page.evaluate('code()')).toBe(299);
    const seen = await page.evaluate('watch(400)') as Seen;
    expect(seen[0].frame).toBe(0);
    expect(await state()).toMatchObject({ playing: true });
    await page.evaluate('player.pause()');
  });

  it('keeps its speed at every rate', async () => {
    for (const [rate, from] of [[8, 0], [-8, 299], [4, 20], [-2, 200], [0.5, 10]]) {
      const seen = await page.evaluate(`go(${from}).then(() => wait(200)).then(() => watch(1000, { rate: ${rate} }))`) as Seen, moving = seen.filter((s) => s.frame !== seen[0].frame);
      const speed = (moving.at(-1)!.frame - moving[0].frame) / ((moving.at(-1)!.t - moving[0].t) / 1000) / 30;
      expect(speed / rate, `rate ${rate}: ${speed}`).toBeGreaterThan(0.9);
      expect(speed / rate, `rate ${rate}: ${speed}`).toBeLessThan(1.1);
      await page.evaluate('player.pause()');
    }
  });

  it('stays inside a range and around the loop', async () => {
    const seen = await page.evaluate(`(async () => { player.set({ loop: true }); player.setRange({ start: 100, end: 120 }); await go(100); const s = await watch(1800); player.pause(); player.set({ loop: false }); player.setRange(null); return s; })()`) as Seen;
    expect([Math.min(...seen.map((s) => s.frame)), Math.max(...seen.map((s) => s.frame))]).toEqual([100, 119]);
    expect(seen.filter((s, i) => i && s.frame < seen[i - 1].frame).length).toBeGreaterThanOrEqual(2);
    expect(seen.filter((s) => s.code !== s.frame).length).toBeLessThan(seen.length * 0.05);
  });

  it('stops when another project is opened', async () => {
    await page.evaluate(`go(60).then(() => { player.play(); return wait(300); }).then(() => session.openProject('${other.id}')).then(() => player.settled())`);
    expect(await state()).toMatchObject({ frame: 0, playing: false });
    // The picture is only called finished once the font of the title is there.
    const same = await page.evaluate(`(async () => { const shot = () => canvas.toDataURL(); const a = shot(); await wait(700); return [a === shot(), document.fonts.check('20px "Bebas Neue"')]; })()`);
    expect(same).toEqual([true, true]);
    await again();
  });
});

describe('scrubbing', () => {
  it('shows something close at once and the exact frame in the end', async () => {
    const r = await page.evaluate(`(async () => {
      await go(150); await wait(500);
      const off = [];
      for (let i = 0; i < 90; i++) { const n = Math.round(150 + 60 * Math.sin(i / 9)); player.seek(n, { scrub: true }); await frame(); await Promise.resolve(); off.push(Math.abs(code() - n)); }
      await player.settled();
      return { off, frame: player.state.frame, code: code() };
    })()`) as { off: number[]; frame: number; code: number };
    expect(r.code).toBe(r.frame);
    const sorted = r.off.sort((a, b) => a - b);
    expect(sorted[45]).toBeLessThanOrEqual(3);
    expect(sorted[89]).toBeLessThanOrEqual(60);
  });
});

describe('trouble', () => {
  it('with a slow connection: says so, waits, and goes on by itself without a black picture', async () => {
    // The first two seconds are there, everything after that takes longer than those two seconds last.
    const p = await openEngine(chrome, harness.url, film.id, undefined, (q) => q.route(PREVIEW, async (r) => {
      if (!r.request().url().endsWith('/0')) await new Promise((d) => setTimeout(d, 3200));
      await r.continue().catch(() => {});
    }));
    const seen = await p.evaluate('watch(6000)') as Seen;
    expect(seen.some((s) => s.buffering)).toBe(true);
    expect(seen.at(-1)!.frame).toBeGreaterThan(70);
    // The number in the picture is that of the frame: 0 would be black.
    for (const s of seen) expect(Math.abs(s.code - s.frame), JSON.stringify(s)).toBeLessThanOrEqual(5);
    await p.close();
  });

  it('with a server that is away for a moment: picks up again', async () => {
    const p = await openEngine(chrome, harness.url, film.id);
    await p.evaluate('go(5)');
    // Nobody answers, or a proxy in between says so.
    let away = true, asked = 0;
    await p.route(PREVIEW, (r) => (!away ? r.continue() : ++asked % 2 ? r.abort() : r.fulfill({ status: 502, body: '' })));
    await p.evaluate('window.jump = go(250).then(() => code()), 0');
    await p.waitForFunction('player.state.buffering');
    expect(await p.evaluate('code()')).not.toBe(0);
    await new Promise((d) => setTimeout(d, 2500));
    away = false;
    expect(await p.evaluate('jump')).toBe(250);
    expect((await state(p)).buffering).toBe(false);
    await p.close();
  });

  it('with a font that cannot be had at first: draws the title again as soon as it arrives', async () => {
    let away = true;
    const p = await openEngine(chrome, harness.url, undefined, undefined, (q) => q.route('**/fonts/**', (r) => (away ? r.abort() : r.continue())));
    const shot = () => p.evaluate('canvas.toDataURL()');
    await p.evaluate(`session.openProject('${other.id}').then(() => player.settled())`);
    const without = await shot();
    away = false;
    await expect.poll(shot, { timeout: 40_000 }).not.toBe(without);
    expect(await p.evaluate(`document.fonts.check('20px "Bebas Neue"')`)).toBe(true);
    await p.close();
  }, 90_000);

  for (const [name, broken] of [['the graphics card', 'c.hardwareAcceleration !== "prefer-software"'], ['every decoder', 'true']] as const) {
    it(`with ${name}: finds another way to the exact picture`, async () => {
      const p = await openEngine(chrome, harness.url, film.id, undefined, (q) => q.addInitScript(`{
        const Real = VideoDecoder;
        window.VideoDecoder = class extends Real {
          #bad = false; #fail;
          constructor(o) { super(o); this.#fail = o.error; }
          configure(c) { this.#bad = ${broken}; super.configure(c); }
          decode(x) { if (this.#bad) { this.close(); setTimeout(() => this.#fail(new DOMException('Broken', 'EncodingError'))); } else super.decode(x); }
        };
      }`));
      expect(await p.evaluate('(async () => { const out = []; for (const n of [0, 77, 250, 131]) { await go(n); out.push(code()); } return out; })()')).toEqual([0, 77, 250, 131]);
      const seen = await p.evaluate('watch(1200)') as Seen;
      expect(seen.at(-1)!.frame).toBeGreaterThan(145);
      await p.close();
    });
  }

  it('with files that are gone or damaged: shows a calm message instead', async () => {
    const p = await openEngine(chrome, harness.url, film.id);
    await p.evaluate(`store.dropMedia(['${video.id}']); 0`);
    await p.evaluate('go(40)');
    expect(await p.evaluate('pixel(0.02, 0.02)')).not.toEqual([0, 0, 0]);
    expect((await p.evaluate('watch(500)') as Seen).at(-1)!.frame).toBeGreaterThan(45);
    await p.route(PREVIEW, (r) => r.fulfill({ status: 500, body: '' }));
    await p.evaluate(`player.pause(); fetch('/api/media/${video.id}').then((r) => r.json()).then((m) => { store.putMedia(m); return go(200); })`);
    expect((await state(p)).buffering).toBe(false);
    await p.close();
  });
});

describe('canvases', () => {
  it('get as many pixels as they show, and several show the same', async () => {
    const r = await page.evaluate(`(async () => {
      await go(33); await frame();
      const size = (c) => [c.width, c.height], out = [size(canvas)];
      canvas.style.width = '640px'; canvas.style.height = '360px'; await wait(100); await player.settled(); out.push(size(canvas), code());
      canvas.style.width = '2560px'; canvas.style.height = '1440px'; await wait(100); await player.settled(); out.push(size(canvas), code());
      const second = document.createElement('canvas'); second.style.cssText = 'width:320px;height:180px'; document.body.append(second);
      const off = player.attach(second); await player.settled(); out.push(size(second));
      const at = second.getContext('2d').getImageData(160, 20, 1, 1).data; out.push(at[0] + at[1] + at[2] > 0);
      off(); second.remove(); canvas.style.width = '960px'; canvas.style.height = '540px'; await wait(100); await player.settled();
      return out;
    })()`);
    expect(r).toEqual([[960, 540], [640, 360], 33, [1280, 720], 33, [320, 180], true]);
  });

  it('are sharp on dense screens', async () => {
    const p = await openEngine(chrome, harness.url, film.id, { width: 1280, height: 800, density: 2 });
    expect(await p.evaluate(`(async () => { canvas.style.width = '600px'; canvas.style.height = '338px'; await wait(100); await go(33); return [canvas.width, canvas.height, code()]; })()`)).toEqual([1200, 676, 33]);
    await p.close();
  });

  it('can be used for stills of anything, and the frame can be saved', async () => {
    const r = await page.evaluate(`(async () => {
      await go(120);
      const still = document.createElement('canvas'); still.width = 320; still.height = 180;
      const p = { ...store.getProject(), titles: [], overlays: [], clips: store.getProject().clips };
      await drawStill(still, p, 200);
      const own = document.createElement('canvas'); own.width = 160; own.height = 90;
      const paint = document.createElement('canvas'); paint.width = 16; paint.height = 9; paint.getContext('2d').fillStyle = '#00f'; paint.getContext('2d').fillRect(0, 0, 16, 9);
      await drawStill(own, { ...p, clips: [{ ...p.clips[0], mediaId: 'sample' }] }, 0, { pictures: { sample: { image: paint, width: 16, height: 9 } } });
      const read = (c) => { const g = document.createElement('canvas').getContext('2d'); g.canvas.width = 64; g.drawImage(c, 0, c.height * 0.7, c.width, 2, 0, 0, 64, 2); const d = g.getImageData(0, 0, 64, 1).data; let n = 0; for (let i = 0; i < 16; i++) if (d[(i * 4 + 2) * 4] > 128) n |= 1 << i; return n; };
      const file = await grabFrame(), image = await createImageBitmap(file);
      return { still: read(still), own: [...own.getContext('2d').getImageData(80, 45, 1, 1).data], type: file.type, size: [image.width, image.height], grabbed: read(image), player: [player.state.frame, code()] };
    })()`);
    expect(r).toEqual({ still: 200, own: [0, 0, 255, 255], type: 'image/png', size: [1280, 720], grabbed: 120, player: [120, 120] });
  });
});
