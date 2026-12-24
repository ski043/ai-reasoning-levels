import { url } from './api.ts';
import { get, subscribe } from './store.ts';
const peaks = new Map<string, Uint8Array | 'loading'>(), strips = new Map<string, HTMLImageElement | 'loading'>(), subs = new Set<() => void>();
const done = () => subs.forEach((f) => f());
export const onArt = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** Pairs of peak and average, 100 per second. */
export function peaksOf(id: string): Uint8Array | null {
  const p = peaks.get(id); if (p) return p === 'loading' ? null : p; if (!get().info[id]?.peaks) return null;
  peaks.set(id, 'loading'); void loadPeaks(id).catch(() => peaks.delete(id)).finally(done); return null;
}
async function loadPeaks(id: string) { const r = await fetch(url.peaks(id)); if (!r.ok) throw new Error('No waveform'); const a = new Uint8Array(await r.arrayBuffer()); peaks.set(id, a); return a; }
export async function needPeaks(id: string): Promise<Uint8Array> { const p = peaks.get(id); if (p && p !== 'loading') return p; for (let i = 0; i < 240 && !get().info[id]?.peaks; i++) await new Promise((r) => setTimeout(r, 250)); return loadPeaks(id); }
export function stripOf(id: string, poster: boolean): HTMLImageElement | null {
  const s = strips.get(id); if (s) return s === 'loading' ? null : s; const i = get().info[id]; if (poster ? !i?.poster : !i?.strip) return null;
  strips.set(id, 'loading'); const e = new Image(); e.onload = () => { strips.set(id, e); done(); }; e.onerror = () => { strips.delete(id); }; e.src = poster ? url.poster(id) : url.strip(id); return null;
}
subscribe(done);
