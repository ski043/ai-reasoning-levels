// "Export again only what changed": a finished chunk may be used again only if every picture in it would come out the same.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compileProject, frameRequests, sceneAt, type MediaLookup } from '@shared/timing';
import type { Clip, ExportJob, MediaItem, Project, StorageInfo } from '@shared/types';
import { createNodeEnv, RawPicture } from '../src/server/export/canvas-env';
import { Fingerprints } from '../src/server/export/fingerprint';
import { load } from '../src/server/export/loaded';
import type { SourceFile } from '../src/server/export/protocol';
import { sourceFrame } from '../src/server/export/shortcuts';
import { SpareChunks } from '../src/server/export/spare';
import { project, until } from './helpers/api';
import { clip, exporter, framesOf, infoOf } from './helpers/exports';
import { startServer } from './helpers/server';
import { drawInNode } from './render/node';
import { MEDIA, picture } from './render/pictures';
import { media as sceneMedia, SCENES, type Scene } from './render/scenes';

mkdirSync('.tmp', { recursive: true });
const temp = mkdtempSync('.tmp/export-reuse-');
afterAll(() => rmSync(temp, { recursive: true, force: true }));

describe('fingerprints', () => {
  const W = 96, H = 54, STYLE = { encoder: 'x264', quality: 'standard', step: 1 } as const;
  // Every media file as a video whose pictures all differ, so that a wrong moment of the file is seen.
  const files = (kind: 'video' | 'image'): MediaLookup => (id) => { const m = sceneMedia(id); return m && { ...m, type: kind, duration: kind === 'video' ? 60 : null, fps: kind === 'video' ? 30 : null }; };
  const known = new Map<string, RawPicture>();
  const envFor = (media: MediaLookup) => createNodeEnv({
    media,
    picture: (req) => {
      const { kind, width, height } = MEDIA[req.mediaId], m = media(req.mediaId)!, k = req.type === 'video' ? sourceFrame(req.sourceTime, m as MediaItem) : 0, key = `${req.mediaId} ${k % 40}`;
      if (!known.has(key)) known.set(key, new RawPicture(width, height).set(picture(kind, width, height).map((v, i) => (i % 4 === 3 ? v : (v + 6 * (k % 40)) & 255))));
      return known.get(key)!;
    },
  });
  const kinds = (['video', 'image'] as const).map((kind) => ({ media: files(kind), env: envFor(files(kind)) }));
  type Kind = (typeof kinds)[number];

  const print = (p: Project, n: number, { media }: Kind) => {
    const all = Object.fromEntries(Object.keys(MEDIA).map((id): [string, SourceFile] => [id, { item: media(id) as MediaItem, source: {} as SourceFile['source'], path: id }]));
    const prints = new Fingerprints(load({ project: p, media: all, width: W, height: H, tables: '' }), STYLE, 'v');
    return prints.of({ f0: n, f1: n + 1 });
  };
  const draw = (scene: Scene, { env }: Kind) => Buffer.from(drawInNode(scene, W, H, env).data());
  const moved = (p: Project, by: number): Project => {
    const t = by / p.fps, move = <T extends { start: number }>(list: T[] | undefined) => list?.map((x) => ({ ...x, start: x.start + t, ...('end' in x ? { end: (x.end as number) + t } : {}) }));
    return { ...p, clips: move(p.clips)!, titles: move(p.titles)!, overlays: move(p.overlays) };
  };

  it('stay the same when everything is moved, and so do the pictures', () => {
    const wrong: string[] = [];
    for (const s of SCENES) {
      const by = 7 + (s.frame % 50), later = { ...s, project: moved(s.project, by), frame: s.frame + by }, [video] = kinds;
      if (print(s.project, s.frame, video) !== print(later.project, later.frame, video)) wrong.push(`${s.name}: fingerprint`);
      if (Buffer.compare(draw(s, video), draw(later, video))) wrong.push(`${s.name}: picture`);
    }
    expect(wrong).toEqual([]);
  });

  it('are different for frames that look different', () => {
    const wrong: string[] = [];
    let same = 0;
    for (const kind of kinds) for (const s of SCENES) {
      if (print(s.project, s.frame, kind) !== print(s.project, s.frame + 1, kind)) continue;
      same++;
      if (Buffer.compare(draw(s, kind), draw({ ...s, frame: s.frame + 1 }, kind))) wrong.push(s.name);
    }
    expect(wrong).toEqual([]);
    expect(same).toBeGreaterThan(50);
  });

  /** One of each field that scenes do not use. */
  const MORE: Record<'clips' | 'overlays' | 'titles', object> = {
    clips: { name: 'n', group: 'g', fadeIn: 3, fadeOut: 3, in: 1, out: 3.7, speed: 2, reverse: true, slowMotion: 'blend', speedCurve: [{ at: 0, v: 1 }, { at: 1, v: 3 }], volume: 0.3, muted: true, pan: 1, keepPitch: true, duck: { amount: 1 }, audioFx: { bass: 3 }, beats: [1], disabled: true, fit: 'cover', opacity: 0.5, x: 0.2, y: 0.7, scale: 0.8, rotation: 30, flipX: true, flipY: true, backdrop: { type: 'color', color: '#ff0000' }, start: 0.2, id: 'other', mediaId: 'red', lut: { id: 'l', amount: 1 }, animIn: { type: 'fade', duration: 3 }, animOut: { type: 'fade', duration: 3 }, transition: { type: 'dissolve', duration: 3.9 }, keyframes: { opacity: [{ t: 0, v: 0 }, { t: 9, v: 1 }], volume: [{ t: 0, v: 0 }] }, chroma: { color: '#4080ce', similarity: 0.4, smoothness: 0.1, spill: 0 } },
    overlays: { name: 'n', fadeIn: 3, fadeOut: 3, in: 1, out: 3.7, speed: 2, track: 7, pinned: true, disabled: true, opacity: 0.5, x: 0.2, y: 0.7, scale: 1.3, rotation: 30, blend: 'screen', start: 0.2, id: 'other', lut: { id: 'l', amount: 1 }, animIn: { type: 'zoom', duration: 3 }, animOut: { type: 'fade', duration: 3 }, animLoop: { type: 'pulse', duration: 1 } },
    titles: { name: 'n', caption: true, fadeIn: 3, fadeOut: 3, track: 1, pinned: true, disabled: true, opacity: 0.5, x: 0.2, y: 0.7, scale: 1.3, rotation: 30, blend: 'difference', start: 0.2, end: 3.7, id: 'other', wordTimes: [0, 0.2, 0.9, 1.9, 2.2, 3], animOut: { type: 'fade', duration: 3 }, font: 'oswald', weight: 300, letterSpacing: 0.3 },
  };
  const LUTS = (invert: boolean) => ({ l: { name: 'L', size: 2, data: Buffer.from(Array.from({ length: 24 }, (_, i) => { const on = (i / 3 >> (i % 3)) & 1; return (on === 1) !== invert ? 255 : 0; })).toString('base64') } });

  /** Every project that differs from `p` in one place, with a name for the place. */
  function* changed(p: Project): Generator<[string, Project]> {
    const at = (o: unknown, path: (string | number)[], change: (v: unknown) => unknown): unknown => {
      if (!path.length) return change(o);
      const [key, ...rest] = path, copy = Array.isArray(o) ? [...o] : { ...(o as object) };
      (copy as Record<string | number, unknown>)[key] = at((o as Record<string | number, unknown>)[key], rest, change);
      return copy;
    };
    function* leaves(o: unknown, path: (string | number)[], name: string): Generator<[string, Project]> {
      if (o && typeof o === 'object') {
        const type = (o as { type?: string }).type;
        for (const [k, v] of Object.entries(o)) yield* leaves(v, [...path, Array.isArray(o) ? Number(k) : k], `${name}${Array.isArray(o) ? '' : `.${k}`}${type && k !== 'type' ? `(${type})` : ''}`);
        return;
      }
      const put = (v: unknown) => at(p, path, () => v) as Project;
      if (typeof o === 'number') { yield [name, put(o * 0.6 + 0.013)]; yield [`${name} +`, put(o + 1)]; }
      if (typeof o === 'boolean') yield [name, put(!o)];
      if (typeof o === 'string' && /^#/.test(o)) yield [name, put(o === '#12d6a0' ? '#a012d6' : '#12d6a0')];
      if (typeof o === 'string' && path.at(-1) === 'text') yield [name, put(`${o} x`)];
    }
    yield* leaves({ clips: p.clips, overlays: p.overlays, titles: p.titles }, [], '');
    for (const list of ['clips', 'overlays', 'titles'] as const) for (const i of (p[list] ?? []).keys()) {
      for (const [field, value] of Object.entries(MORE[list])) yield [`${list}+${field}`, at(p, [list, i, field], () => value) as Project];
      yield [`${list} gone`, { ...p, [list]: p[list]!.filter((_, k) => k !== i) }];
    }
    yield ['background', { ...p, background: '#335577' }];
    yield ['tracks', { ...p, tracks: { main: { hidden: true }, v1: { hidden: false, name: 'x', height: 3 } } }];
    yield ['upper track hidden', { ...p, tracks: { v1: { hidden: true } } }];
    yield ['luts', { ...p, luts: LUTS(false) }];
    yield ['sounds', { ...p, name: 'x', version: 9, markers: [{ id: 'm', t: 0, name: 'M' }], master: { volume: 2 } }];
  }

  it('change with everything that changes a picture', () => {
    const seen = new Set<string>(), wrong: string[] = [], noNeed = new Map<string, number>();
    let visible = 0;
    for (const s of SCENES) for (const [place, p] of changed(s.project)) {
      const name = `${s.group === 'text' || s.group === 'preset' ? s.name : ''}${place}`;
      // Whatever can be changed is tried in a few of the scenes that have it.
      const times = [0, 1, 2].find((i) => !seen.has(`${name} ${i}`));
      if (times === undefined) continue;
      seen.add(`${name} ${times}`);
      const kind = kinds[times % 2];
      let before: Buffer, after: Buffer, prints: string[];
      try {
        if (compileProject(p).frames <= s.frame) continue;
        [before, after] = [draw(s, kind), draw({ ...s, project: p }, kind)];
        prints = [s.project, p].map((x) => print(x, s.frame, kind));
      } catch { continue; }
      const differs = Buffer.compare(before, after) !== 0;
      if (differs) visible++;
      if (differs && prints[0] === prints[1]) wrong.push(`${s.name}: ${place}`);
      if (!differs && prints[0] !== prints[1]) noNeed.set(place, (noNeed.get(place) ?? 0) + 1);
    }
    expect(wrong).toEqual([]);
    expect(visible).toBeGreaterThan(500);
    // These must not make anything anew.
    for (const place of ['sounds', 'clips+name', 'clips+group', 'clips+volume', 'clips+muted', 'clips+pan', 'clips+audioFx', 'clips+duck', 'clips+beats', 'titles+caption', 'titles+pinned', 'overlays+pinned', 'luts']) expect([place, noNeed.get(place) ?? 0]).toEqual([place, 0]);
  }, 600_000);

  it('look inside LUTs, smooth slow motion, hidden parts and neighbours', () => {
    const base = { id: 'p', version: 1, ...project({ clips: [
      { id: 'a', mediaId: 'photo', out: 4, speed: 0.4, slowMotion: 'blend' }, { id: 'b', mediaId: 'photo', start: 10, in: 4, out: 8, lut: { id: 'l', amount: 1 }, transition: { type: 'slide', duration: 1 } },
    ], luts: LUTS(true) }) } as Project, [video] = kinds;
    const check = (change: (p: Project) => Project, frames: number[]) => frames.map((n) => {
      const p = change(base), same = !Buffer.compare(draw({ name: '', group: '', project: base, frame: n }, video), draw({ name: '', group: '', project: p, frame: n }, video));
      return [same, print(base, n, video) === print(p, n, video)];
    });
    const patch = (i: number, c: Partial<Clip>) => (p: Project) => ({ ...p, clips: p.clips.map((x, k) => (k === i ? { ...x, ...c } : x)) });
    const YES = [true, true], NO = [false, false];
    expect(check((p) => ({ ...p, luts: LUTS(false) }), [41, 330])).toEqual([YES, NO]);
    expect(check(patch(0, { slowMotion: undefined }), [41, 330])).toEqual([NO, YES]);
    // The transition belongs to both clips, and so does the end of the first one.
    expect(check(patch(1, { transition: { type: 'dissolve', duration: 1 } }), [41, 290, 310, 330])).toEqual([YES, NO, NO, YES]);
    expect(check(patch(1, { in: 5, out: 9 }), [41, 290, 330])).toEqual([YES, NO, NO]);
    // A split in the middle changes nothing at all.
    const halves = (p: Project): Project => ({ ...p, clips: [{ ...p.clips[0], out: 2 }, { ...p.clips[0], id: 'c', start: 5, in: 2 }, p.clips[1]] });
    expect(check(halves, [41, 149, 150, 151, 260])).toEqual([YES, YES, YES, YES, YES]);
  });
});

describe('spare chunks', () => {
  it('are kept until there are too many, and go when there is no room', async () => {
    const root = mkdtempSync(join(temp, 'spare-')), spare = new SpareChunks(root), file = (name: string, size: number) => { writeFileSync(join(root, name), Buffer.alloc(size)); return join(root, name); };
    for (const [i, key] of ['a', 'b', 'c'].entries()) {
      const f = file(`${key}.mp4`, 1000);
      await spare.keep(key === 'c' ? 'p2' : 'p1', key, f);
      utimesSync(f, 1000 + i, 1000 + i);
    }
    expect(await spare.take('p1', 'x', join(root, 'no.mp4'))).toBe(false);
    expect(await spare.take('p2', 'a', join(root, 'no.mp4'))).toBe(false);
    expect(await spare.take('p1', 'a', join(root, 'again.mp4'))).toBe(true);
    expect(statSync(join(root, 'again.mp4')).size).toBe(1000);
    // `a` has just been used, so `b` is the oldest one now.
    await spare.trim(2500);
    const left = () => ['p1', 'p2'].flatMap((p) => (existsSync(join(root, 'parts', p)) ? readdirSync(join(root, 'parts', p)) : []));
    expect(left()).toEqual(['a.mp4', 'c.mp4']);
    await spare.forget('p2');
    expect(left()).toEqual(['a.mp4']);
    // What is damaged is replaced by the one that was made anew.
    await spare.keep('p1', 'a', file('a2.mp4', 5));
    expect(statSync(join(root, 'parts/p1/a.mp4')).size).toBe(5);
    // While its export runs, it is the same file as the piece there: deleting it would make no room.
    expect([await spare.bytes(), await spare.drop(), left()]).toEqual([0, false, ['a.mp4']]);
    rmSync(join(root, 'a2.mp4'));
    expect([await spare.bytes(), await spare.drop(), left()]).toEqual([5, true, []]);
    expect(await spare.drop()).toBe(false);
  });
});

describe('an export after a change', () => {
  it('is the same as one from scratch, whatever was changed', async () => {
    const server = await startServer(), e = exporter(server.url);
    try {
      const [l, s, photo, wav] = await Promise.all(['landscape.mp4', 'small25.mp4', 'photo.jpg', 'tone.wav'].map((n) => e.media(n)));
      const start: Parameters<typeof project>[0] = {
        width: 640, height: 360, audio: [clip(wav, 0, 0, 8, { volume: 0.3 })],
        clips: [clip(l, 0, 0, 5), clip(l, 5, 7, 11, { look: { id: 'teal-orange', amount: 0.9 } }), clip(s, 9, 1, 5, { transition: { type: 'wipe', duration: 1 } }), clip(photo, 13, 0, 4, { effects: [{ id: 'g', type: 'grain' }] })],
        titles: [{ start: 1, end: 3, text: 'Hello', caption: true }, { start: 14, end: 16, text: 'Bye', color: '#ff2200', animIn: { type: 'fade', duration: 0.5 } }],
        overlays: [{ id: 'o', kind: 'shape', track: 1, start: 6, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, shape: { type: 'rect', w: 0.3, h: 0.3, fill: '#00ff88' } }],
      };
      let p = await e.create(project(start));
      const parts = () => readdirSync(join(server.dataDir, 'parts', p.id));
      const pictures = async (job: ExportJob) => { const file = await e.download(job), i = await infoOf(file); expect(i).toMatchObject({ even: true }); return { i, f: await framesOf(file, 160, 90) }; };
      const options = { quality: 'draft' };
      await e.export(p.id, options);
      const all = parts().length;
      expect(all).toBeGreaterThan(6);
      const edit = (list: 'clips' | 'titles' | 'overlays', i: number, change: object) => (x: Project): Project => ({ ...x, [list]: x[list]!.map((it, k) => (k === i ? { ...it, ...change } : it)) });
      const later = (from: number, by: number) => (x: Project): Project => {
        const move = <T extends { start: number; end?: number }>(it: T): T => (it.start >= from ? { ...it, start: it.start + by, ...(it.end ? { end: it.end + by } : {}) } : it);
        return { ...x, clips: x.clips.map(move), titles: x.titles.map(move), overlays: x.overlays!.map(move) };
      };
      /** Each goes on from the one before. How many chunks may have to be made, at least and at most. */
      const steps: [string, (x: Project) => Project, number, number, object?][] = [
        ['nothing', (x) => x, 0, 0],
        ['names, sounds and markers', (x) => ({ ...edit('clips', 0, { name: 'A', volume: 0.1, pan: 1, fadeOut: 0 })(x), name: 'Other', audio: [], markers: [{ id: 'm', t: 2, name: 'M', chapter: true }] }), 0, 0],
        ['a word in a title', edit('titles', 0, { text: 'Hallo' }), 1, 3],
        ['the place of a shape', edit('overlays', 0, { x: 0.2 }), 1, 3],
        ['the look of a clip', edit('clips', 1, { look: { id: 'golden-400', amount: 1 } }), 1, 5],
        ['the kind of transition', edit('clips', 2, { transition: { type: 'dissolve', duration: 1 } }), 1, 2],
        ['another part of the file', edit('clips', 3, { mediaId: l.id, out: 4, effects: [] }), 1, 3],
        ['a split', (x) => ({ ...x, clips: [{ ...x.clips[0], out: 2 }, { ...x.clips[0], id: 'new', start: 2, in: 2 }, ...x.clips.slice(1)] }), 0, 2],
        ['a cut near the beginning', (x) => later(2, -0.7)({ ...x, clips: x.clips.map((c, i) => (i === 0 ? { ...c, out: 1.3 } : c)) }), 1, 4],
        ['the background and a hidden track', (x) => ({ ...edit('clips', 0, { scale: 0.5 })(x), background: '#204080', tracks: { v1: { hidden: true } } }), 1, 99],
        ['a part', (x) => x, 0, 2, { range: { start: 1, end: 9 } }],
        ['another quality', (x) => x, 6, 99, { quality: 'high' }],
      ];
      for (const [name, change, least, most, extra] of steps) {
        const before = new Set(parts()), saved = await e.put<Project>(`/api/projects/${p.id}`, change(p));
        expect([name, saved.status, saved.body]).toMatchObject([name, 200, {}]);
        p = saved.body;
        const again = await pictures(await e.export(p.id, { ...options, ...extra })), made = parts().filter((x) => !before.has(x)).length;
        expect([name, made >= least && made <= most ? 'as expected' : `${made} of ${parts().length} made`]).toEqual([name, 'as expected']);
        const { id: _, version: __, ...copy } = p, fresh = await pictures(await e.export((await e.create(copy)).id, { ...options, ...extra }));
        expect([name, again.i.frames, again.i.video, again.i.audio]).toEqual([name, fresh.i.frames, fresh.i.video, fresh.i.audio]);
        for (let n = 0; n < again.f.count; n++) for (const [x, y] of [[0.1, 0.1], [0.3, 0.4], [0.5, 0.5], [0.72, 0.8], [0.9, 0.2]]) {
          const [a, b] = [again.f.at(n, x, y), fresh.f.at(n, x, y)];
          if (a.some((v, i) => Math.abs(v - b[i]) > 24)) throw new Error(`${name}: picture ${n} is not the same at ${x}, ${y}: ${a} instead of ${b}`);
        }
      }
      // It counts as something that comes back by itself, and goes with the project.
      const storage = (await e.get<StorageInfo>('/api/storage')).body;
      expect(storage.previews.bytes).toBeGreaterThan(100_000);
      expect((await e.del(`/api/projects/${p.id}`)).status).toBe(204);
      await until(async () => (existsSync(join(server.dataDir, 'parts', p.id)) ? undefined : true));

      // A damaged piece is noticed and made again, and does not stay.
      const q = await e.create(project({ width: 640, height: 360, clips: [clip(l, 0, 0, 6)] }));
      await e.export(q.id, options);
      const folder = join(server.dataDir, 'parts', q.id), names = readdirSync(folder);
      writeFileSync(join(folder, names[1]), 'broken');
      expect(await infoOf(await e.download(await e.export(q.id, options)))).toMatchObject({ frames: 180, even: true });
      expect(statSync(join(folder, names[1])).size).toBeGreaterThan(1000);
    } finally {
      e.clean();
      await server.stop();
    }
  });
});
