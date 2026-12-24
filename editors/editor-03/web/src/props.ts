import type { Key } from '../../shared/model.ts';
import { valueAt } from '../../shared/model.ts';
import * as O from './ops.ts';
import { edit, fpsOf, get, player } from './store.ts';

export const ANIMATABLE: Record<string, number> = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, volume: 1 };
const near = (a: number, b: number) => Math.abs(a - b) < 0.5 / fpsOf();

/** Sets a value: as a keyframe when the property is animated, otherwise for the whole item. */
export function setProp(it: any, prop: string, v: number, local: number) {
  const ks: Key[] | undefined = it.kf?.[prop]; if (!ks?.length) { it[prop] = v; return; }
  const t = Math.max(0, local), k = ks.find((x) => near(x.t, t)); if (k) k.v = v; else { ks.push({ t, v }); ks.sort((a, b) => a.t - b.t); }
}
export const localTime = (it: { start: number }) => { const f = fpsOf(); return Math.max(0, Math.floor(player.time * f + 1e-3) / f - it.start); };
export const current = (f: O.Found, prop: string, d: number) => valueAt(f.item, prop, localTime(f.item), f.item[prop] ?? d);
export function change(ids: string[], label: string, prop: string, v: number) { edit(label, (p) => { for (const i of ids) { const f = O.find(p, i); if (f) setProp(f.item, prop, v, localTime(f.item)); } }, `${prop}:${ids.join()}`); }
export function toggleKey(ids: string[], prop: string, d: number) {
  edit('Keyframe', (p) => { for (const i of ids) { const f = O.find(p, i); if (!f) continue; const it = f.item, t = localTime(it), now = valueAt(it, prop, t, it[prop] ?? d), ks: Key[] = ((it.kf ??= {})[prop] ??= []), k = ks.findIndex((x) => near(x.t, t)); if (k >= 0) ks.splice(k, 1); else { ks.push({ t, v: now }); ks.sort((a, b) => a.t - b.t); } if (!ks.length) { it[prop] = now; delete it.kf[prop]; if (!Object.keys(it.kf).length) delete it.kf; } } });
}
export function keyState(f: O.Found, prop: string) { const ks: Key[] = f.item.kf?.[prop] ?? [], t = localTime(f.item); return { on: ks.length > 0, here: ks.some((x) => near(x.t, t)) }; }
/** Jumps to the next or previous keyframe of the selection. */
export function stepKey(dir: 1 | -1) { const s = get(), ts: number[] = []; for (const i of s.selection) { const f = s.project && O.find(s.project, i); if (f?.item.kf) for (const ks of Object.values(f.item.kf as Record<string, Key[]>)) for (const k of ks) ts.push(f.item.start + k.t); } const c = ts.filter((t) => (dir > 0 ? t > player.time + 1e-3 : t < player.time - 1e-3)).sort((a, b) => (a - b) * dir); if (c.length) player.seek(c[0]); return c.length > 0; }
