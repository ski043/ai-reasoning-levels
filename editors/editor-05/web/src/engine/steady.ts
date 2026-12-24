import type { Clip, MediaItem, Project } from '../../../shared/model/types.ts';
import { compileProject, type PlacedClip } from '../../../shared/timeline/compile.ts';
import { isSteady, measurementsOf, MOTION_FRAMES, Steadier, type Correction } from '../../../shared/render/steady.ts';
import { shotAt } from '../../../shared/render/plan.ts';
import { Store } from '../lib/store.ts';
import { mediaUrl } from '../lib/api.ts';
import { clamp } from '../lib/util.ts';
import { store } from '../state/editor.ts';
import { cursor, player } from './index.ts';

/** Asks the server how the camera moved in stabilised shots, and hands it to the preview. */

/** Requests at once. The browser only allows six per server, and the pictures need theirs. */
const AT_ONCE = 2;
const TRIES = 4;

export const steadying = new Store<{ /** Part of each stabilised clip that is ready, 0..1. */ ready: ReadonlyMap<string, number>; problem: boolean }>({ ready: new Map(), problem: false });

const known = new Map<string, Float32Array>();
const failures = new Map<string, number>();
const loading = new Set<string>();
const steadier = new Steadier((id, piece) => known.get(`${id}/${piece}`) ?? null);
let wanted: { media: MediaItem; piece: number }[] = [];

/** How a picture of a stabilised clip was moved, if that is known already. */
export const correctionOf = (clip: PlacedClip, frame: number): Correction | null => steadier.at(clip.item, clip.media, frame);

const anySteady = (p: Project): boolean => p.clips.some((c) => c.steady) || !!p.overlays?.some((c) => c.steady);

function look(): void {
  const { doc, media } = store.get();
  if (!anySteady(doc)) {
    wanted = [];
    if (steadying.get().ready.size > 0) steadying.set({ ready: new Map(), problem: false });
    return;
  }
  const { main, overlays } = compileProject(doc, (id) => media.get(id));
  const clips = [...main, ...overlays].filter((c) => isSteady(c.item, c.media));
  const time = cursor.value;
  const away = (c: PlacedClip) => Math.max(0, c.start - time, time - c.end);
  clips.sort((a, b) => away(a) - away(b));
  wanted = [];
  const seen = new Set<string>();
  const ready = new Map<string, number>();
  let problem = false;
  for (const clip of clips) {
    const pieces = measurementsOf(clip);
    ready.set(clip.item.id, pieces.filter((n) => known.has(`${clip.media.id}/${n}`)).length / Math.max(1, pieces.length));
    // What is seen first is measured first.
    const now = shotAt(clip, clamp(time, clip.start, clip.end)).frame / MOTION_FRAMES;
    for (const piece of pieces.sort((a, b) => Math.abs(a + 0.5 - now) - Math.abs(b + 0.5 - now))) {
      const key = `${clip.media.id}/${piece}`;
      if (seen.has(key) || known.has(key)) continue;
      seen.add(key);
      if ((failures.get(key) ?? 0) >= TRIES) { problem = true; continue; }
      wanted.push({ media: clip.media, piece });
    }
  }
  steadying.set({ ready, problem });
  pump();
}

function pump(): void {
  while (loading.size < AT_ONCE) {
    const next = wanted.find((w) => !loading.has(`${w.media.id}/${w.piece}`));
    if (!next) return;
    void load(next.media.id, next.piece);
  }
}

async function load(id: string, piece: number): Promise<void> {
  const key = `${id}/${piece}`;
  loading.add(key);
  try {
    const res = await fetch(mediaUrl(id, `motion/${piece}`));
    if (!res.ok) throw new Error(String(res.status));
    const data = new Float32Array(await res.arrayBuffer());
    known.set(key, data);
    failures.delete(key);
    steadier.refresh();
    player.setMotion(id, piece, data);
  } catch {
    failures.set(key, (failures.get(key) ?? 0) + 1);
    await new Promise((resolve) => setTimeout(resolve, 1500));
  } finally {
    loading.delete(key);
    look();
  }
}

/** How much a shot gets enlarged to hide its borders, at most. Null until it was measured. */
export function largestZoom(clip: Clip, media: MediaItem): number | null {
  const fps = (media.details?.fpsNum ?? 30) / (media.details?.fpsDen ?? 1);
  let most = 1;
  for (let f = Math.floor(clip.in * fps); f <= clip.out * fps; f += Math.max(1, Math.round(fps / 3))) {
    const found = steadier.at(clip, media, f);
    if (!found) return null;
    most = Math.max(most, found.zoom);
  }
  return most;
}

let timer = 0;
let { doc, media } = store.get();
const soon = () => { timer ||= window.setTimeout(() => { timer = 0; look(); }, 80); };
store.subscribe(() => {
  const s = store.get();
  if (s.doc === doc && s.media === media) return;
  const before = doc;
  ({ doc, media } = s);
  if (anySteady(doc) || anySteady(before)) soon();
});
soon();
