// Tells whether a chunk would come out exactly like one that was made before. For that, everything the renderer looks at
// is written down for each frame, and nothing else: neither the time nor the names of things. What is not known to be
// without effect always counts, so a new field of the project makes chunks anew rather than wrong.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { release } from 'node:os';
import { join, relative } from 'node:path';
import { setImmediate as breathe } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { requestsOf, sceneAt, type ActiveItem } from '@shared/timing';
import type { AudioItem, Clip, Overlay, Project, Title } from '@shared/types';
import { run } from '../ffmpeg';
import { appRoot } from '../static';
import type { Loaded } from './loaded';
import type { ChunkStyle, FrameRange } from './protocol';
import { changes, plainClip, sourceFrame } from './shortcuts';

type Item = Clip | Overlay | Title;

/** Fields of items that are only heard or only for people, and those that decide when, where in the file and how strong. What they lead to is written down for each frame. */
const RESOLVED = new Set<string>([
  'id', 'start', 'end', 'in', 'out', 'speed', 'speedCurve', 'beforeSpeed', 'slowMotion', 'reverse', 'fadeIn', 'fadeOut', 'track', 'disabled', 'transition',
  'volume', 'pan', 'muted', 'duck', 'audioFx', 'keepPitch', 'beats', 'name', 'group', 'pinned', 'caption', 'mediaId', 'lut',
] satisfies (keyof Clip | keyof Overlay | keyof Title | keyof AudioItem)[]);
/** Parts of the project whose effect is written down for each frame, and those that do not change any picture. */
const ELSEWHERE = new Set<string>(['id', 'version', 'name', 'clips', 'audio', 'titles', 'overlays', 'markers', 'tracks', 'master', 'luts'] satisfies (keyof Project)[]);

const without = (o: object, fields: Set<string>) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && !fields.has(k)));
/** Times come out of sums that differ in the last digits when an item has been moved. */
const num = (x: number) => Math.round(x * 1e9) / 1e9;

export class Fingerprints {
  /** By item and by media id. */
  readonly #looks = new WeakMap<Item, string>();
  readonly #files = new Map<string, string>();
  readonly #base: string;

  /** `version`: see rendererVersion(). */
  constructor(private readonly p: Loaded, private readonly style: ChunkStyle, version: string) {
    const { project, width, height } = p.scenario;
    this.#base = JSON.stringify([version, width, height, style, without(project, ELSEWHERE)]);
  }

  /** The same text means the same pictures. */
  of({ f0, f1 }: FrameRange): string {
    const hash = createHash('sha256').update(this.#base);
    for (let n = f0; n < f1; n += this.style.step) hash.update('\n').update(this.frame(n));
    return hash.digest('hex').slice(0, 32);
  }

  /** What frame `n` shows. */
  frame(n: number): string {
    const { cp, media, scenario } = this.p, scene = sceneAt(cp, n, media), { main } = scene;
    const upper = scene.upper.map((u) => this.#item(u.active, false));
    if (main.type === 'empty') return JSON.stringify(['empty', upper]);
    if (main.type === 'clip') {
      const plain = plainClip({ ...scene, upper: [] }, cp, scenario, media);
      return JSON.stringify([plain ? this.#picture(plain) : this.#item(main.clip, false), upper]);
    }
    const window = cp.transitions.find((t) => t.to === main.to.item)!;
    return JSON.stringify([main.transition, n - window.f0, num(main.progress), main.from && this.#item(main.from, true), this.#item(main.to, true), upper]);
  }

  /** `always`: count the time in the item even if nothing seems to change with it. */
  #item(a: ActiveItem<Item>, always: boolean): unknown[] {
    const { cp } = this.p, { item } = a, cut = (side: 'from' | 'to') => cp.transitions.some((t) => t[side] === item);
    const time = always || changes(a, cp.fps) ? [item.id, num(a.local), num(a.len), cut('from'), cut('to')] : null;
    return [this.#look(item), this.#picture(a), num(a.fade), time];
  }

  #look(item: Item): string {
    let look = this.#looks.get(item);
    if (look === undefined) {
      const { luts } = this.p.scenario.project, lut = 'lut' in item && item.lut ? [item.lut.amount, luts?.[item.lut.id]] : null;
      const { volume, pan, ...keyframes } = (item.keyframes ?? {}) as Record<string, unknown>;
      look = short(JSON.stringify([{ ...without(item, RESOLVED), keyframes }, lut]));
      this.#looks.set(item, look);
    }
    return look;
  }

  /** The file, and which pictures of it. */
  #picture(a: ActiveItem<Item>): unknown {
    if (!('mediaId' in a.item) || !a.item.mediaId) return null;
    const m = this.p.media(a.item.mediaId), file = this.#file(a.item.mediaId);
    if (m?.type !== 'video') return file;
    return [file, ...requestsOf(a as ActiveItem<Clip | Overlay>, 'video').map((r) => [sourceFrame(r.sourceTime, m), r.mix === undefined ? null : num(r.mix)])];
  }

  #file(id: string): string {
    let file = this.#files.get(id);
    if (file === undefined) {
      const { media, tables } = this.p.scenario, m = media[id];
      // An uploaded file never changes under its id.
      file = m ? short(JSON.stringify([id, relative(tables, m.path), m.item.type, m.item.width, m.item.height, m.item.duration, m.item.fps, m.item.alpha, m.source])) : 'missing';
      this.#files.set(id, file);
    }
    return file;
  }
}

const short = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32);

export async function fingerprintsOf(p: Loaded, chunks: FrameRange[], style: ChunkStyle): Promise<string[]> {
  const all = new Fingerprints(p, style, await rendererVersion()), out: string[] = [];
  for (const c of chunks) {
    out.push(all.of(c));
    // The server has other things to do in between.
    await breathe();
  }
  return out;
}

/**
 * Raise this when pieces that were made before must not be used again although nothing below has changed. Pieces of the
 * first version can hold still pictures that were enlarged from a small copy.
 */
const REVISION = 2;

let program: string | undefined;
/** Everything besides the project that has a say in what a frame looks like. */
async function rendererVersion(): Promise<string> {
  // ffmpeg can be replaced while the server runs.
  const { stdout } = await run('ffmpeg', ['-version'], { timeout: 60_000 });
  return short(`${program ??= await programVersion()}\n${stdout.toString()}`);
}
async function programVersion(): Promise<string> {
  const hash = createHash('sha256'), fonts = join(appRoot, 'assets/fonts');
  const canvas = createRequire(import.meta.url)('@napi-rs/canvas/package.json') as { version: string };
  hash.update(JSON.stringify([REVISION, canvas.version, process.version, process.arch, release()]));
  hash.update(await readFile(fileURLToPath(new URL('./render-worker.js', import.meta.url))));
  for (const name of (await readdir(fonts)).sort()) hash.update(name).update(await readFile(join(fonts, name)));
  return hash.digest('hex');
}
