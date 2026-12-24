import type { MediaItem } from '../../../shared/model/types.ts';
import { mediaUrl } from '../lib/api.ts';

/** Small pictures and sound waves for clips. Loaded when needed, a few at a time. */

const MOST_SHEETS = 160;
const AT_ONCE = 3;

interface Sheet { image: HTMLImageElement; ready: boolean; waiting: Set<() => void>; tries: number; used: number }
const sheets = new Map<string, Sheet>();
const queue: (() => Promise<void>)[] = [];
let busy = 0;
let clock = 0;

function next(): void {
  while (busy < AT_ONCE && queue.length > 0) {
    busy++;
    // The newest wish first: it is what the user looks at now.
    void queue.pop()!().finally(() => { busy--; next(); });
  }
}

function load(key: string, url: string): Sheet {
  const sheet: Sheet = { image: new Image(), ready: false, waiting: new Set(), tries: 0, used: ++clock };
  sheet.image.decoding = 'async';
  sheet.image.fetchPriority = 'low';
  const attempt = async (): Promise<void> => {
    if (!sheets.has(key)) return;
    try {
      await new Promise<void>((ok, no) => {
        sheet.image.onload = () => ok();
        sheet.image.onerror = () => no(new Error('failed'));
        sheet.image.src = sheet.tries ? `${url}?again=${sheet.tries}` : url;
      });
      sheet.ready = true;
      for (const redraw of sheet.waiting) redraw();
      sheet.waiting.clear();
    } catch {
      if (++sheet.tries < 6) setTimeout(() => { queue.push(attempt); next(); }, 1200 * sheet.tries);
    }
  };
  sheets.set(key, sheet);
  if (sheets.size > MOST_SHEETS) {
    const oldest = [...sheets].filter(([, s]) => s.ready).sort((a, b) => a[1].used - b[1].used)[0];
    if (oldest) sheets.delete(oldest[0]);
  }
  queue.push(attempt);
  next();
  return sheet;
}

/** The picture if it is there. Otherwise `redraw` is called once it is. */
export function picture(key: string, url: string, redraw: () => void): HTMLImageElement | null {
  const sheet = sheets.get(key) ?? load(key, url);
  sheet.used = ++clock;
  if (sheet.ready) return sheet.image;
  sheet.waiting.add(redraw);
  return null;
}

export interface Tile { image: HTMLImageElement; x: number; y: number; w: number; h: number }

/** The small picture of a video that is nearest to a moment. */
export function tileAt(media: MediaItem, time: number, redraw: () => void): Tile | null {
  if (media.type === 'image') {
    const image = picture(`${media.id}:thumb`, mediaUrl(media.id, 'thumb'), redraw);
    return image && { image, x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight };
  }
  const strip = media.details?.strip;
  if (!strip) return null;
  const index = Math.min(strip.count - 1, Math.max(0, Math.round(time / strip.interval)));
  const per = strip.columns * strip.rows;
  const number = Math.floor(index / per);
  const image = picture(`${media.id}:${number}`, mediaUrl(media.id, `strip/${number}`), redraw);
  if (!image) return null;
  const at = index % per;
  return { image, x: (at % strip.columns) * strip.width, y: Math.floor(at / strip.columns) * strip.height, w: strip.width, h: strip.height };
}

/** Width of one small picture in parts of its height. */
export const tileAspect = (media: MediaItem): number => {
  const strip = media.details?.strip;
  if (strip) return strip.width / strip.height;
  return Math.min(4, Math.max(0.25, (media.width ?? 16) / (media.height ?? 9)));
};

// ---- sound waves ---------------------------------------------------------------------------------

/** Peak and loudness, 200 times a second. */
export const WAVE_RATE = 200;
export interface Wave { data: Uint8Array; count: number; done: boolean }
interface Job extends Wave { waiting: Set<() => void> }
const waves = new Map<string, Job>();
const waveQueue: Job[] = [];

async function fetchWave(job: Job, id: string, variant: string): Promise<void> {
  let failures = 0;
  while (!job.done && failures < 8) {
    try {
      const res = await fetch(`${mediaUrl(id, 'peaks')}?from=${job.count}${variant ? `&v=${variant}` : ''}`, { priority: 'low' } as RequestInit);
      if (!res.ok) throw new Error(String(res.status));
      const part = new Uint8Array(await res.arrayBuffer());
      if ((job.count * 2) + part.length > job.data.length) {
        const bigger = new Uint8Array(Math.max(job.data.length * 2, job.count * 2 + part.length));
        bigger.set(job.data);
        job.data = bigger;
      }
      job.data.set(part, job.count * 2);
      job.count += part.length >> 1;
      job.done = res.headers.get('X-Done') === '1' || res.headers.get('X-Done') === 'true';
      failures = 0;
      for (const redraw of [...job.waiting]) redraw();
    } catch {
      failures++;
      await new Promise((r) => setTimeout(r, 1000 * failures));
    }
  }
}

let waveBusy = 0;
function nextWave(): void {
  while (waveBusy < 1 && waveQueue.length > 0) {
    const job = waveQueue.shift()! as Job & { start: () => Promise<void> };
    waveBusy++;
    void job.start().finally(() => { waveBusy--; nextWave(); });
  }
}

export function waveOf(media: MediaItem, clean: boolean): Wave & { listen: (redraw: () => void) => () => void } {
  const key = `${media.id}:${clean ? 'clean' : ''}`;
  let job = waves.get(key);
  if (!job) {
    job = { data: new Uint8Array(4096), count: 0, done: false, waiting: new Set() };
    Object.assign(job, { start: () => fetchWave(job!, media.id, clean ? 'clean' : '') });
    waves.set(key, job);
    waveQueue.push(job);
    nextWave();
  }
  const found = job;
  return Object.assign(found, {
    listen: (redraw: () => void) => {
      if (found.done) return () => undefined;
      found.waiting.add(redraw);
      return () => { found.waiting.delete(redraw); };
    },
  });
}
