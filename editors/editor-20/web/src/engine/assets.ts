/** Loads and caches what the server prepared for each file: thumbnails, waveforms, fonts. */
import { fontFiles } from '../../../shared/fonts.ts';
import type { Media } from '../../../shared/types.ts';

const listeners = new Set<() => void>();
export function onAssets(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
let pending = false;
function changed(): void {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; for (const l of listeners) l(); });
}

/** Run `load` once per key; a failure may be tried again a little later. */
function cache<T>(load: (id: string) => Promise<T>) {
  const values = new Map<string, T>();
  const loading = new Set<string>();
  return (id: string): T | undefined => {
    const v = values.get(id);
    if (v !== undefined || loading.has(id)) return v;
    loading.add(id);
    load(id).then(
      (value) => { values.set(id, value); loading.delete(id); changed(); },
      () => setTimeout(() => loading.delete(id), 3000),
    );
    return undefined;
  };
}

async function get(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

export interface Thumbs { image: ImageBitmap; interval: number; count: number; cols: number; rows: number; width: number; height: number }

const thumbCache = cache<Thumbs>(async (id) => {
  const [meta, blob] = await Promise.all([
    get(`/api/media/${id}/thumbs.json`).then((r) => r.json()),
    get(`/api/media/${id}/thumbs`).then((r) => r.blob()),
  ]);
  return { ...meta, image: await createImageBitmap(blob) };
});
export const thumbsOf = (m: Media) => (m.type === 'video' && m.status === 'ready' ? thumbCache(m.id) : undefined);

const stillCache = cache<ImageBitmap>(async (id) => createImageBitmap(await (await get(`/api/media/${id}/thumbs`)).blob()));
export const stillThumbOf = (m: Media) => (m.type === 'image' && m.status === 'ready' ? stillCache(m.id) : undefined);

const pictureCache = cache<ImageBitmap>(async (id) => createImageBitmap(await (await get(`/api/media/${id}/proxy`)).blob()));
export const pictureOf = (m: Media) => (m.status === 'ready' ? pictureCache(m.id) : undefined);

const peakCache = cache<Uint8Array>(async (id) => new Uint8Array(await (await get(`/api/media/${id}/peaks`)).arrayBuffer()));
export const peaksOf = (m: Media) => (m.hasAudio && (m.status === 'ready' || m.progress >= 0.1) ? peakCache(m.id) : undefined);
export const peaksById = (id: string) => peakCache(id);

let fonts: Promise<void> | null = null;
/** Register the title fonts, the same files the server uses. */
export function loadFonts(): Promise<void> {
  fonts ??= Promise.all(fontFiles().map(async (f) => {
    const face = new FontFace(f.family, `url(${f.url})`, { weight: String(f.weight) });
    document.fonts.add(face);
    try { await face.load(); } catch { /* shown in a fallback font */ }
  })).then(() => { changed(); });
  return fonts;
}
