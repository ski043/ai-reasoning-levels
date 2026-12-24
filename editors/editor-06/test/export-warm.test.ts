// A render worker draws one state of a project after the other. Nothing it keeps from the one before may be seen in the
// next: whatever was changed, the picture has to be the one a server draws that has just been started.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaItem, Project } from '@shared/types';
import { project } from './helpers/api';
import { clip, exporter, framesOf, type Frames } from './helpers/exports';
import { startServer, type TestServer } from './helpers/server';

type Parts = NonNullable<Parameters<typeof project>[0]>;
type Fields = Record<string, unknown>;

let server: TestServer, e: ReturnType<typeof exporter>, photo: MediaItem, logo: MediaItem, video: MediaItem;
beforeAll(async () => {
  server = await startServer();
  e = exporter(server.url);
  [photo, logo, video] = await Promise.all(['photo.jpg', 'logo.png', 'small25.mp4'].map((n) => e.media(n)));
});
afterAll(async () => { e.clean(); await server.stop(); });

const table = (turn: number) => ({ name: 'T', size: 2, data: Buffer.from(Array.from({ length: 24 }, (_, i) => ((Math.floor(i / 3) >> ((i + turn) % 3)) & 1) * 255)).toString('base64') });
const words = { text: 'grüße aus der straße', start: 0, end: 4, size: 0.12 };
const mask = { type: 'ellipse', x: 0.5, y: 0.5, w: 0.5, h: 0.6, rotation: 0, feather: 0.1 };
const over = (m: MediaItem, more: object) => ({ kind: 'media', mediaId: m.id, track: 1, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...more });

/** What is there in any case, and the same thing in two states. */
const changes = (): [name: string, base: Parts, before: Parts, after: Parts][] => {
  const still = (more: Fields = {}): Parts => ({ clips: [clip(photo, 0, 0, 4, more)] }), film = (more: Fields = {}): Parts => ({ clips: [clip(video, 0, 0, 4, more)] });
  const pair = (more: Fields): Parts => ({ clips: [clip(photo, 0, 0, 2), clip(video, 2, 1, 3, more)] });
  const upper = (more: object): Parts => ({ ...film(), overlays: [over(logo, more)] });
  const text = (more: object): Parts => ({ ...still(), titles: [{ ...words, ...more }] });
  return [
    ['the scale of a picture', {}, still({ scale: 0.1 }), still()],
    ['the scale of an overlay', {}, upper({ scale: 0.05 }), upper({ scale: 1.2 })],
    ['a zoom', {}, still({ scale: 0.3 }), still({ keyframes: { scale: [{ t: 0, v: 0.3 }, { t: 2, v: 2.4 }] } })],
    ['a crop', {}, still(), still({ crop: { l: 0.4, t: 0.4, r: 0.3, b: 0.3 } })],
    ['how a picture fits', {}, still({ fit: 'contain' }), still({ fit: 'cover' })],
    ['a loop', {}, still(), still({ animLoop: { type: 'slow-zoom-in', duration: 5 } })],
    ['the scale of a video', {}, film({ scale: 0.2 }), film()],
    ['another file', {}, still({ scale: 0.5 }), { clips: [clip(logo, 0, 0, 4, { scale: 0.5 })] }],
    ['words', {}, text({}), text({ text: 'Something else' })],
    ['the size and font of words', {}, text({}), text({ size: 0.2, font: 'oswald', color: '#ffcc00' })],
    ['capital letters', {}, text({}), text({ uppercase: true })],
    ['a look', {}, still({ look: { id: 'teal-orange', amount: 1 } }), still({ look: { id: 'golden-400', amount: 0.6 } })],
    ['a table under the same name', still({ lut: { id: 'l', amount: 1 } }), { luts: { l: table(0) } }, { luts: { l: table(1) } }],
    ['curves', {}, still({ color: { curves: { rgb: [[0, 0], [1, 1]], r: [[0, 0.3], [1, 1]] } } }), still({ color: { curves: { rgb: [[0, 1], [1, 0]] } } })],
    ['a mask', {}, still({ mask }), still({ mask: { ...mask, type: 'star', invert: true, feather: 0 } })],
    ['the mask of an overlay', {}, upper({ mask, scale: 0.5 }), upper({ mask: { ...mask, w: 0.9 }, scale: 0.9 })],
    ['a green screen', {}, still({ chroma: { color: '#00ff00', similarity: 0.4, smoothness: 0.1, spill: 0 } }), still({ chroma: { color: '#ff0000', similarity: 0.3, smoothness: 0.2, spill: 0.5 } })],
    ['effects', {}, still({ effects: [{ id: 'e', type: 'blur', params: { amount: 0.8 } }] }), still({ effects: [{ id: 'e', type: 'grain' }] })],
    ['the backdrop', {}, still({ scale: 0.5, backdrop: { type: 'blur', amount: 0.5 } }), still({ scale: 0.6, backdrop: { type: 'color', color: '#335577' } })],
    ['a transition', {}, pair({ transition: { type: 'wipe', duration: 1 } }), pair({ transition: { type: 'dissolve', duration: 1.2 } })],
    ['the shape of the video', still({ scale: 1.5 }), { width: 320, height: 180 }, { width: 720, height: 1280 }],
    ['the background', still({ scale: 0.5 }), { background: '#112233' }, { background: '#aa5522' }],
  ];
};

describe('the same worker', () => {
  it('draws every state like a new one', async () => {
    const at = 1.9, cases = changes().map(([name, base, before, after], n) => {
      // Within a case the items keep their ids, and no two cases have the same.
      const named = (parts: Parts) => {
        const all = project({ width: 640, height: 360, ...base, ...parts }), own = <T extends object>(list: T[] | undefined, kind: string) => list?.map((x, i) => ({ ...x, id: `${kind}${n}-${i}` }));
        return { ...all, clips: own(all.clips, 'c'), titles: own(all.titles, 't'), ...(all.overlays ? { overlays: own(all.overlays, 'o') } : {}) } as Project;
      };
      return { name, before: named(before), after: named(after), id: '', first: Buffer.alloc(0), second: Buffer.alloc(0) };
    });
    const draw = async (id: string, height = '') => { const r = await fetch(`${server.url}/api/projects/${id}/frame?t=${at}${height}`); expect(r.status).toBe(200); return Buffer.from(await r.arrayBuffer()); };
    const save = async (id: string, state: Project) => {
      const { body: { version } } = await e.get<Project>(`/api/projects/${id}`), r = await e.put(`/api/projects/${id}`, { ...state, version });
      expect(r.status, r.body.error).toBe(200);
    };
    for (const c of cases) {
      c.id = (await e.create(c.before)).id;
      c.first = await draw(c.id);
      await save(c.id, c.after);
      c.second = await draw(c.id);
      // Without a difference the case would prove nothing.
      expect([c.name, c.first.equals(c.second)]).toEqual([c.name, false]);
      await save(c.id, c.before);
      expect([c.name, (await draw(c.id)).equals(c.first)]).toEqual([c.name, true]);
    }
    const tall = cases[0], small = await draw(tall.id, '&h=90');
    await save(tall.id, tall.after);
    const large = await draw(tall.id, '&h=1080');
    for (const c of cases) await save(c.id, c.after);

    server = await server.restart();
    // The other way round, so that what stays behind is not the same either.
    const wrong: string[] = [];
    if (!(await draw(tall.id, '&h=1080')).equals(large)) wrong.push('another height');
    expect(small.equals(large)).toBe(false);
    for (const c of cases.reverse()) if (!(await draw(c.id)).equals(c.second)) wrong.push(c.name);
    expect(wrong).toEqual([]);
  });

  it('exports every state like a new one, and keeps no wrong pieces', async () => {
    const state = (scale: number, more: Fields = {}): Parts => ({
      width: 640, height: 360, clips: [clip(photo, 0, 0, 3, { scale }), clip(logo, 3, 0, 3, { scale, ...more })], overlays: [{ ...over(logo, { scale: scale / 2, x: 0.8, y: 0.8, out: 6 }), id: 'o' }],
    });
    const options = { quality: 'draft' }, pictures = async (id: string) => framesOf(await e.download(await e.export(id, options)), 640, 360);
    const p = await e.create(project(state(0.1)));
    const small = await pictures(p.id);
    const later = project(state(1, { keyframes: { scale: [{ t: 0, v: 1 }, { t: 3, v: 2 }] } }));
    expect((await e.put(`/api/projects/${p.id}`, { ...later, version: p.version })).status).toBe(200);
    const warm = await pictures(p.id);
    server = await server.restart();
    const again = await pictures(p.id);
    rmSync(join(server.dataDir, 'parts'), { recursive: true });
    const fresh = await pictures(p.id);
    const difference = (a: Frames, b: Frames) => {
      let most = 0;
      for (const n of [10, 80, 100, 170]) {
        let sum = 0, count = 0;
        for (let y = 0.05; y < 1; y += 0.02) for (let x = 0.05; x < 1; x += 0.01) for (const [i, v] of a.at(n, x, y).entries()) { sum += Math.abs(v - b.at(n, x, y)[i]); count++; }
        most = Math.max(most, sum / count);
      }
      return most;
    };
    expect(fresh.count).toBe(180);
    expect(difference(small, fresh)).toBeGreaterThan(20);
    expect(difference(warm, fresh)).toBeLessThan(1);
    expect(difference(again, fresh)).toBeLessThan(1);
  });
});
