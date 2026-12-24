// Thumbnails and waveforms for the timeline, fetched once and redrawn as they arrive.

export interface Thumbs {
  interval: number;
  width: number;
  height: number;
  columns: number;
  rows: number;
  count: number;
}

const listeners = new Set<() => void>();
export function onAssets(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
let pending = 0;
function changed(): void {
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = 0;
    for (const fn of listeners) fn();
  });
}

const thumbInfo = new Map<string, Thumbs | null>();
const sheets = new Map<string, HTMLImageElement>();
const peaks = new Map<string, { data: Uint8Array; complete: boolean; at: number }>();
const stills = new Map<string, HTMLImageElement>();
const busy = new Set<string>();

export function thumbsOf(mediaId: string): Thumbs | null {
  const have = thumbInfo.get(mediaId);
  if (have !== undefined) return have;
  if (!busy.has(`t:${mediaId}`)) {
    busy.add(`t:${mediaId}`);
    void fetch(`/api/media/${mediaId}/thumbs`)
      .then((r) => r.json())
      .then((info) => {
        if (info.interval) {
          thumbInfo.set(mediaId, info as Thumbs);
          busy.delete(`t:${mediaId}`);
          changed();
        } else if (info.pending) setTimeout(() => busy.delete(`t:${mediaId}`), 700), setTimeout(changed, 750);
        else thumbInfo.set(mediaId, null);
      })
      .catch(() => setTimeout(() => busy.delete(`t:${mediaId}`), 2000));
  }
  return null;
}

export function sheet(mediaId: string, n: number): HTMLImageElement | null {
  const key = `${mediaId}/${n}`;
  let img = sheets.get(key);
  if (!img) {
    img = new Image();
    img.onload = changed;
    img.src = `/api/media/${mediaId}/thumbs/${n}`;
    sheets.set(key, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

export function still(mediaId: string): HTMLImageElement | null {
  let img = stills.get(mediaId);
  if (!img) {
    img = new Image();
    img.onload = changed;
    img.onerror = () => setTimeout(() => stills.delete(mediaId), 700);
    img.src = `/api/media/${mediaId}/thumbs/0`;
    stills.set(mediaId, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

export function peaksFor(mediaId: string): Uint8Array {
  const have = peaks.get(mediaId);
  if (have && (have.complete || performance.now() - have.at < 1000)) return have.data;
  if (!busy.has(`p:${mediaId}`)) {
    busy.add(`p:${mediaId}`);
    void fetch(`/api/media/${mediaId}/peaks`)
      .then(async (r) => {
        if (!r.ok) return;
        const data = new Uint8Array(await r.arrayBuffer());
        const complete = r.headers.get('x-complete') === '1';
        peaks.set(mediaId, { data, complete, at: performance.now() });
        if (!complete) setTimeout(changed, 1100);
        changed();
      })
      .catch(() => {})
      .finally(() => busy.delete(`p:${mediaId}`));
  }
  return have?.data ?? new Uint8Array(0);
}
