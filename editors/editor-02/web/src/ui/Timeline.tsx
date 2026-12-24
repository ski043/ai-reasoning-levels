import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import { AudioLines, Blend, Captions, Eye, EyeOff, Film, Flag, Lock, LockOpen, Magnet, Maximize2, MousePointer2, Scissors, Shapes, SplitSquareHorizontal, Trash2, Type, Volume2, VolumeX, ZoomIn, ZoomOut, AlignHorizontalJustifyCenter, Repeat } from 'lucide-react';
import type { Clip, Kind, Project } from '../../../shared/types.ts';
import { clamp, clipEnd, endOf, fadeAt, keyValue, num, projectDuration, speedOf, timecode } from '../../../shared/timing.ts';
import * as A from '../actions.ts';
import * as ops from '../ops.ts';
import { keyOf, kindOf, type ItemKey } from '../ops.ts';
import { drag, edit, get, picked, select, set, subscribe, use } from '../store.ts';
import { onArt, peaksOf, stripOf } from '../peaks.ts';
import { player } from '../engine/player.ts';
import { Btn, menuAt, mod } from './bits.tsx';
import { importFiles } from './Library.tsx';
import { TRANSITIONS } from '../../../shared/compose.ts';

const HEAD = 128, RULER = 26, PAD = 900;
interface Lane { id: string; h: number; y: number; ghost?: boolean }
export function layout(p: Project): { list: Lane[]; h: number } {
  const up = [...(p.overlays ?? []), ...p.titles, ...(p.shapes ?? [])], top = Math.max(0, ...up.map((x) => x.track ?? 1)), low = Math.max(0, ...p.audio.map((x) => x.track ?? 1)), film = new Set((p.overlays ?? []).map((x) => x.track ?? 1));
  const l: Omit<Lane, 'y'>[] = []; if (p.captions?.length) l.push({ id: 'cc', h: 26 }); l.push({ id: `v${top + 1}`, h: 22, ghost: true });
  for (let i = top; i > 0; i--) l.push({ id: `v${i}`, h: film.has(i) ? 48 : 28 }); l.push({ id: 'v0', h: 72 }); for (let i = 1; i <= low; i++) l.push({ id: `a${i}`, h: 46 }); l.push({ id: `a${low + 1}`, h: 30, ghost: true });
  let y = RULER + 4; const list = l.map((x) => { const r = { ...x, y }; y += x.h + 3; return r; }); return { list, h: y + 14 };
}

let art = 0; onArt(() => { art++; });
function useArt() { const [n, s] = useState(0); useEffect(() => onArt(() => s(art)), []); return n; }

/** Pictures and sound waves of the visible part of a clip. */
function paint(cv: HTMLCanvasElement, kind: Kind, c: Clip, x0: number, w: number, h: number, zoom: number) {
  const m = get().media.get(c.mediaId), dpr = Math.min(2, devicePixelRatio); if (!m || w < 1) return; const W = Math.round(w * dpr), H = Math.round(h * dpr); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const visual = kind !== 'audio', wave = m.hasAudio && !(visual && c.muted), wh = !visual ? h : wave ? Math.min(24, h * 0.36) : 0, fh = h - (visual ? wh : 0), sp = speedOf(c);
  if (visual) {
    const im = stripOf(c.mediaId, m.type === 'image'), s = get().info[c.mediaId]?.strip, asp = m.width! / m.height!, tw = Math.max(18, fh * clamp(asp, 0.5, 2.4)); g.fillStyle = '#20272a'; g.fillRect(0, 0, w, fh);
    if (im) for (let i = Math.floor(x0 / tw); i * tw < x0 + w; i++) {
      const x = i * tw - x0; let sx = 0, sy = 0, sw = im.naturalWidth, sh = im.naturalHeight; if (s && m.type === 'video') { const n = clamp(Math.floor((c.in + ((i * tw + tw * 0.3) / zoom) * sp) / s.interval), 0, s.count - 1); sx = (n % s.cols) * s.w; sy = Math.floor(n / s.cols) * s.h; sw = s.w; sh = s.h; }
      const k = Math.max(tw / sw, fh / sh), cw = tw / k, ch = fh / k; g.drawImage(im, sx + (sw - cw) / 2, sy + (sh - ch) / 2, cw, ch, x, 0, tw - 0.5, fh);
    }
  }
  if (wave) {
    const pk = peaksOf(c.mediaId); g.fillStyle = visual ? '#16201f' : 'transparent'; if (visual) g.fillRect(0, fh, w, wh); if (!pk) return; const len = (c.out - c.in) / sp, mid = visual ? h : h / 2 + 5, amp = visual ? wh - 2 : h / 2 - 7; g.fillStyle = visual ? '#76b3a5' : '#a7dccd';
    for (let x = 0; x < w; x += 1) {
      const t = (x + x0) / zoom, a = Math.floor((c.in + t * sp) * 100), b = Math.max(a + 1, Math.floor((c.in + ((x + 1 + x0) / zoom) * sp) * 100)); let v = 0; for (let i = a; i < b && i * 2 < pk.length; i += Math.max(1, (b - a) >> 4)) if (pk[i * 2] > v) v = pk[i * 2];
      const gain = num(c.volume, 1) * fadeAt(t, len, num(c.fadeIn, 0), num(c.fadeOut, 0)) * keyValue(c.volumeKeys, t, 1), y = Math.min(1, Math.sqrt((v / 255) * gain)) * amp; if (visual) g.fillRect(x, mid - y, 1, y); else g.fillRect(x, mid - y, 1, y * 2 + 0.5);
    }
  }
}
function Art({ kind, it, x0, x1, h, zoom }: { kind: Kind; it: Clip; x0: number; x1: number; h: number; zoom: number }) {
  const r = useRef<HTMLCanvasElement>(null), n = useArt(); useLayoutEffect(() => { if (r.current) paint(r.current, kind, it, x0, x1 - x0, h, zoom); }, [it, x0, x1, h, zoom, n]);
  return <canvas ref={r} className="art" style={{ left: x0, width: x1 - x0, height: h }} />;
}

const Block = memo(function Block({ kind, it, lane, zoom, sel, view, name, locked, missing }: { kind: Kind; it: any; lane: Lane; zoom: number; sel: boolean; view: [number, number]; name: string; locked: boolean; missing: boolean }) {
  const len = endOf(it) - it.start, x = it.start * zoom, w = Math.max(3, len * zoom), a = Math.max(0, view[0] - x), b = Math.min(w, view[1] - x), media = ops.isMedia(kind), h = lane.h - 2;
  const fi = num(it.fadeIn, 0), fo = num(it.fadeOut, 0), kt = [...new Set(Object.values(it.keys ?? {}).flatMap((k: any) => k.map((q: any) => +q.t.toFixed(3))))] as number[], hasSound = media && (kind === 'audio' || !it.muted) && get().media.get(it.mediaId)?.hasAudio, vy = kind === 'audio' ? h * (1 - num(it.volume, 1) / 2) : 0;
  return <div className={`block ${kind} ${sel ? 'sel' : ''} ${locked ? 'locked' : ''} ${missing ? 'missing' : ''} ${it.hidden || (kind === 'audio' && it.muted) ? 'dim' : ''}`} data-key={keyOf(kind, it)} style={{ left: x, width: w, top: lane.y, height: h, ...(it.label ? { '--tag': it.label } : {}) } as any}>
    {media && b > a && <Art kind={kind} it={it} x0={a} x1={b} h={h} zoom={zoom} />}
    {w > 22 && <span className="name" style={{ paddingLeft: Math.min(Math.max(0, a), Math.max(0, w - 60)) }}>{it.label && <u />}{name}{media && speedOf(it) !== 1 && <em>{+speedOf(it).toFixed(2)}×</em>}{media && (it.look || it.color || it.fx || it.chroma) && <em>fx</em>}</span>}
    {(fi > 0 || fo > 0) && <svg className="fades" width={w} height={h} preserveAspectRatio="none">{fi > 0 && <path d={`M0 0H${fi * zoom}L0 ${h}Z`} />}{fo > 0 && <path d={`M${w} 0H${w - fo * zoom}L${w} ${h}Z`} />}</svg>}
    {hasSound && kind === 'audio' && w > 24 && <div className="vol" data-part="vol" style={{ top: vy - 4 }} title={`Volume ${Math.round(it.volume * 100)}%`} />}
    {kind === 'audio' && it.volumeKeys && <svg className="curve" width={w} height={h}><polyline points={[{ t: 0, v: keyValue(it.volumeKeys, 0, 1) }, ...it.volumeKeys.filter((k: any) => k.t > 0 && k.t < len), { t: len, v: keyValue(it.volumeKeys, len, 1) }].map((k: any) => `${k.t * zoom},${h - (h / 2) * it.volume * k.v}`).join(' ')} /></svg>}
    {(sel || kind === 'audio') && w > 40 && (media || kind === 'title' || kind === 'shape') && <><i className="fade in" data-part="fadeIn" style={{ left: clamp(fi * zoom, 4, w - 8) }} title="Drag to fade in" /><i className="fade out" data-part="fadeOut" style={{ left: clamp(w - fo * zoom, 8, w - 4) }} title="Drag to fade out" /></>}
    {sel && kt.map((t) => t >= -1e-3 && t <= len + 1e-3 && <i key={t} className="kf" data-part="kf" data-t={t} style={{ left: t * zoom }} title="Keyframe. Drag to move." />)}
    <i className="edge l" data-part="start" /><i className="edge r" data-part="end" />
  </div>;
});

const nice = [1 / 30, 1 / 15, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
function Ruler({ zoom, view, fps }: { zoom: number; view: [number, number]; fps: number }) {
  const r = useRef<HTMLCanvasElement>(null), w = view[1] - view[0];
  useLayoutEffect(() => {
    const cv = r.current!, d = devicePixelRatio; cv.width = w * d; cv.height = RULER * d; const g = cv.getContext('2d')!; g.scale(d, d); g.font = '10.5px "OC Hanken Grotesk"'; const step = nice.find((s) => s * zoom >= 74) ?? 3600, sub = step / (step === 0.5 || step === 5 || step === 10 ? 5 : 4);
    for (let i = Math.floor(view[0] / zoom / sub); i * sub * zoom < view[1]; i++) { const t = i * sub, x = Math.round(t * zoom - view[0]) + 0.5, big = Math.abs(t / step - Math.round(t / step)) < 1e-3; g.fillStyle = big ? '#7d847e' : '#434944'; g.fillRect(x, big ? 14 : 20, 1, 12); if (big && t >= 0) { g.fillStyle = '#a3a9a2'; const s = Math.round(t * 1000) / 1000; g.fillText(step < 1 ? timecode(s, fps).slice(3) : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, x + 4, 12); } }
  }, [zoom, view[0], view[1], fps]); return <canvas ref={r} style={{ left: view[0], width: w, height: RULER }} />;
}

const names: Record<string, any> = { cc: Captions, v0: Film };
function Head({ lane, p }: { lane: Lane; p: Project }) {
  const s = p.lanes?.[lane.id] ?? {}, audio = lane.id[0] === 'a', titles = !audio && !(p.overlays ?? []).some((o) => `v${o.track}` === lane.id), I = names[lane.id] ?? (audio ? AudioLines : titles ? (p.titles.some((t) => `v${t.track}` === lane.id) ? Type : Shapes) : Film), label = lane.id === 'cc' ? 'Captions' : lane.id === 'v0' ? 'Main' : audio ? `Sound ${lane.id.slice(1)}` : `Layer ${lane.id.slice(1)}`;
  const flip = (k: 'muted' | 'hidden' | 'locked') => edit(k === 'locked' ? 'Lock lane' : k === 'hidden' ? 'Hide lane' : 'Mute lane', (q) => ({ ...q, lanes: { ...q.lanes, [lane.id]: { ...q.lanes?.[lane.id], [k]: !q.lanes?.[lane.id]?.[k] } } }));
  if (lane.ghost) return <div className="head ghost" style={{ top: lane.y, height: lane.h }} />;
  return <div className="head" style={{ top: lane.y, height: lane.h - 2 }}><I size={13} /><span>{label}</span><Btn icon={s.locked ? <Lock size={12} /> : <LockOpen size={12} />} on={s.locked} tip={s.locked ? 'Unlock' : 'Lock'} onClick={() => flip('locked')} />
    {(audio || lane.id === 'v0' || !titles) && lane.id !== 'cc' && <Btn icon={s.muted ? <VolumeX size={12} /> : <Volume2 size={12} />} on={s.muted} tip={s.muted ? 'Sound on' : 'Mute'} onClick={() => flip('muted')} />}{!audio && <Btn icon={s.hidden ? <EyeOff size={12} /> : <Eye size={12} />} on={s.hidden} tip={s.hidden ? 'Show' : 'Hide'} onClick={() => flip('hidden')} />}</div>;
}

export let revealed: (() => void) | null = null;
export const dnd: { items: { id: string; from?: number; to?: number }[] | null; transition?: string; sfx?: string } = { items: null };

export function Timeline() {
  const p = use((s) => s.project), sel = use((s) => s.sel), zoom = use((s) => s.zoom), tool = use((s) => s.tool), media = use((s) => s.media), range = use((s) => s.range), snap = use((s) => s.snap), magnet = use((s) => s.magnet);
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null), [view, setView] = useState<[number, number]>([0, 1600]), [guide, setGuide] = useState<number | null>(null), [lasso, setLasso] = useState<any>(null), [over, setOver] = useState<{ x: number; lane: string } | null>(null), [ghost, setGhost] = useState<{ x: number; y: number; w: number; name: string } | null>(null);
  const L = useMemo(() => layout(p), [p]), dur = projectDuration(p), width = Math.max(dur * zoom + PAD, view[1]), selSet = useMemo(() => new Set(sel), [sel]);
  const see = useCallback(() => { const b = box.current; if (!b) return; const w = b.clientWidth - HEAD, a = Math.floor(b.scrollLeft / 400) * 400; setView((v) => { const n: [number, number] = [Math.max(0, a - 200), a + w + 800]; return v[0] === n[0] && v[1] === n[1] ? v : n; }); }, []);
  useEffect(() => { see(); const o = new ResizeObserver(see); o.observe(box.current!); return () => o.disconnect(); }, []);
  // the playhead moves without React
  useEffect(() => {
    const place = () => { const t = player.time, z = get().zoom; if (get().source) return; const x = t * z; if (line.current) line.current.style.transform = `translateX(${x}px)`; const b = box.current; if (b && player.playing && !player.waiting) { const w = b.clientWidth - HEAD; if (x > b.scrollLeft + w - 40 || x < b.scrollLeft) b.scrollLeft = x - 60; } };
    place(); const a = player.on(place), c = subscribe(place); revealed = () => { const b = box.current; if (!b) return; const x = player.time * get().zoom, w = b.clientWidth - HEAD; if (x < b.scrollLeft + 10 || x > b.scrollLeft + w - 30) b.scrollLeft = x - w / 2; }; return () => { a(); c(); };
  }, []);
  const zoomTo = useCallback((z: number, at?: number) => { const b = box.current!, d = projectDuration(get().project), o = get().zoom, w = b.clientWidth - HEAD; z = clamp(z, Math.min(2, w / Math.max(1, d) / 1.5), 1600); const x = at ?? (() => { const q = player.time * o - b.scrollLeft; return q > 0 && q < w ? q : w / 2; })(), t = (b.scrollLeft + x) / o; set({ zoom: z }); requestAnimationFrame(() => { b.scrollLeft = t * z - x; see(); }); }, []);
  const fit = useCallback(() => { const b = box.current!, d = projectDuration(get().project); set({ zoom: clamp((b.clientWidth - HEAD - 60) / Math.max(1, d), 0.05, 400) }); b.scrollLeft = 0; requestAnimationFrame(see); }, []);
  useEffect(() => { zoomApi.to = zoomTo; zoomApi.fit = fit; const b = box.current!, wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); zoomTo(get().zoom * Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 30 ? 0.012 : 0.003)), e.clientX - b.getBoundingClientRect().left - HEAD); } }; b.addEventListener('wheel', wheel, { passive: false }); return () => b.removeEventListener('wheel', wheel); }, []);
  const first = useRef(''); useEffect(() => { if (first.current !== p.id + (dur > 0)) { const was = first.current; first.current = p.id + (dur > 0); if (dur > 0 && !(was && was.endsWith('false') && was.slice(0, -5) && dur < 1)) fit(); } }, [p.id, dur > 0]);

  const at = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(), x = e.clientX - r.left - HEAD + box.current!.scrollLeft, y = e.clientY - r.top + box.current!.scrollTop; let lane = L.list[0]; for (const l of L.list) if (y >= l.y - 2) lane = l; return { x, y, t: x / get().zoom, lane }; };
  /** Pulls a time to something nearby. */
  const catcher = (skip: Set<ItemKey>) => {
    const q = get().project, pts = [0, player.time, ...(q.markers ?? []).map((m) => m.time), ...(get().range ? [get().range!.from, get().range!.to] : []), ...ops.refs(q).filter((r) => !skip.has(r.key)).flatMap((r) => [r.it.start, endOf(r.it)])].sort((a, b) => a - b);
    return (ts: number[], e: { shiftKey?: boolean; altKey?: boolean }) => { if (!get().snap) { setGuide(null); return 0; } let best = 8 / get().zoom, d = 0, g: number | null = null; for (const t of ts) for (const s of pts) if (Math.abs(s - t) < best) { best = Math.abs(s - t); d = s - t; g = s; } setGuide(g); return d; };
  };
  const track = (e: PE, onMove: (e: PointerEvent) => void, onUp?: (e: PointerEvent, moved: boolean) => void, cancel?: () => void) => {
    const x = e.clientX, y = e.clientY; let moved = false, last: PointerEvent | null = null, raf = 0;
    const run = () => { const b = box.current!, r = b.getBoundingClientRect(); if (last && moved) { const dx = last.clientX > r.right - 30 ? 14 : last.clientX < r.left + HEAD + 20 ? -14 : 0; if (dx) { const s = b.scrollLeft; b.scrollLeft += dx; if (b.scrollLeft !== s) onMove(last); } } raf = requestAnimationFrame(run); }; raf = requestAnimationFrame(run);
    const mv = (q: PointerEvent) => { last = q; if (!moved && Math.hypot(q.clientX - x, q.clientY - y) < 3) return; moved = true; onMove(q); }, end = () => { cancelAnimationFrame(raf); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('keydown', esc, true); setGuide(null); setGhost(null); }, up = (q: PointerEvent) => { end(); onUp?.(q, moved); }, esc = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); cancel?.(); end(); } };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('keydown', esc, true);
  };
  const scrub = (e: PE) => { if (get().source) set({ source: null }); const go = (q: { clientX: number; clientY: number; shiftKey?: boolean }) => { let t = at(q).t; if (q.shiftKey) t += catcher(new Set())([t], {}); player.seek(Math.max(0, t)); }; go(e); track(e, go); };

  const down = (e: PE) => {
    if (e.button !== 0) return; const el = (e.target as HTMLElement).closest('[data-key]') as HTMLElement | null, part = (e.target as HTMLElement).dataset.part, pos = at(e); if (pos.x < 0 && !el) return; (document.activeElement as HTMLElement)?.blur?.();
    if ((e.target as HTMLElement).closest('.junction,.head,.marker')) return;
    if (pos.y - box.current!.scrollTop < RULER) return scrub(e);
    if (!el) { // empty space: move the playhead, or draw a selection
      const x0 = pos.x, y0 = pos.y, keep = e.shiftKey ? sel : []; track(e, (q) => { const n = at(q), r = { x: Math.min(x0, n.x), y: Math.min(y0, n.y), w: Math.abs(n.x - x0), h: Math.abs(n.y - y0) }; setLasso(r); const z = get().zoom; select([...new Set([...keep, ...ops.refs(get().project).filter((i) => { const l = L.list.find((k) => k.id === A.laneOf(i)); return l && !A.isLocked(get().project, i) && l.y < r.y + r.h && l.y + l.h > r.y && i.it.start * z < r.x + r.w && endOf(i.it) * z > r.x; }).map((i) => i.key)])]); }, (_q, moved) => { setLasso(null); if (!moved) { select([]); if (get().source) set({ source: null }); player.seek(Math.max(0, pos.t)); } }); return;
    }
    const key = el.dataset.key!, r = ops.find(p, key)!; if (get().source) set({ source: null }); if (A.isLocked(p, r)) { select([]); return; }
    if (tool === 'blade') { const d = catcher(new Set())([pos.t], e); setGuide(null); A.splitHere(pos.t + d, [key]); return; }
    let keys = sel; if (e.shiftKey || e.metaKey || e.ctrlKey) { keys = selSet.has(key) ? sel.filter((k) => k !== key) : [...sel, key]; select(keys); if (!keys.includes(key)) return; } else if (!selSet.has(key)) { keys = [key]; select(keys); }
    const D = drag('Move'), z = get().zoom, c = r.it, len = endOf(c) - c.start, near = catcher(new Set(keys));
    if (part === 'start' || part === 'end') {
      const o = part === 'start' ? c.start : endOf(c), X = pos.x, ripple = magnet && r.kind === 'clip', t = drag('Trim'), was = player.time;
      return track(e, (q) => { let to = o + (at(q).x - X) / z; if (!(ripple && part === 'start')) to += near([to], q); const n = ops.trim(t.p0, key, part, to, media, { ripple, roll: q.altKey }); t.step(n); const f = ops.find(n, key)!.it; if (!player.playing) player.seek(part === 'start' ? f.start : endOf(f) - ops.oneFrame(n)); }, () => { player.seek(was); }, () => { t.cancel(); player.seek(was); });
    }
    if (part === 'fadeIn' || part === 'fadeOut') { const t = drag('Fade'), v0 = num(c[part], 0), X = e.clientX; return track(e, (q) => { const v = clamp(v0 + ((q.clientX - X) / z) * (part === 'fadeIn' ? 1 : -1), 0, len); t.step(ops.patch(t.p0, key, (x) => ({ ...x, [part]: Math.round(v * 100) / 100 }))); }, undefined, t.cancel); }
    if (part === 'vol') { const t = drag('Volume'), Y = e.clientY, lh = el.clientHeight; return track(e, (q) => { let v = clamp(c.volume - ((q.clientY - Y) / lh) * 2, 0, 2); if (Math.abs(v - 1) < 0.04) v = 1; t.step(ops.patch(t.p0, key, (x) => ({ ...x, volume: Math.round(v * 100) / 100 }))); }, undefined, t.cancel); }
    if (part === 'kf') { const t = drag('Move keyframe'), k0 = +(e.target as HTMLElement).dataset.t!, X = e.clientX; return track(e, (q) => { const n = clamp(ops.frameTime(p, k0 + (q.clientX - X) / z), 0, len); t.step(ops.patch(t.p0, key, (x) => ({ ...x, keys: Object.fromEntries(Object.entries(x.keys).map(([a, k]: any) => [a, k.map((y: any) => (Math.abs(y.t - k0) < 2e-3 ? { ...y, t: n } : y)).sort((a: any, b: any) => a.t - b.t)])) }))); }, (_q, m) => { if (!m) player.seek(c.start + k0); }, t.cancel); }
    if (e.altKey && ops.isMedia(r.kind)) { const t = drag('Slip'); const X = e.clientX; return track(e, (q) => t.step(ops.slip(t.p0, key, -(q.clientX - X) / z, media)), undefined, t.cancel); }
    const X = pos.x, grabY = pos.y - (L.list.find((l) => l.id === A.laneOf(r))?.y ?? 0);
    track(e, (q) => {
      const n = at(q), raw = c.start + (n.x - X) / z, main = r.kind === 'clip' && magnet && n.lane.id === 'v0'; const start = main ? raw : raw + near([raw, raw + len], q);
      const m = ops.move(D.p0, keys, key, { start, lane: n.lane.id, ripple: magnet, pointer: n.t, media }); D.step(m.p, m.sel); if (main) setGhost({ x: raw * z, y: n.y - grabY, w: Math.max(12, len * z), name: label(r.kind, c) }); else setGhost(null);
    }, (_q, moved) => { if (!moved && !e.shiftKey && !e.metaKey && !e.ctrlKey) { select([key]); } }, D.cancel);
  };
  const label = (kind: Kind, it: any) => (ops.isMedia(kind) ? media.get(it.mediaId)?.name ?? 'Missing file' : kind === 'shape' ? it.type : (it.text || 'Empty').replace(/\n/g, ' '));
  const context = (e: any) => {
    const el = (e.target as HTMLElement).closest('[data-key]') as HTMLElement | null, t = at(e).t; if (!el) return menuAt(e, [{ label: 'Paste', key: mod + 'V', run: A.paste }, { label: 'Add marker here', key: 'M', run: () => A.addMarker(t) }, null, { label: 'Select everything', key: mod + 'A', run: () => select(ops.refs(p).map((r) => r.key)) }, { label: 'Zoom to fit', key: '⇧Z', run: fit }]);
    const key = el.dataset.key!, r = ops.find(p, key)!; if (!selSet.has(key)) select([key]); const isM = ops.isMedia(r.kind), m = isM ? media.get(r.it.mediaId) : undefined, visual = isM && r.kind !== 'audio';
    const tags = [['None', undefined], ['Red', '#e0564a'], ['Yellow', '#e5b93c'], ['Green', '#6bb35a'], ['Blue', '#4b8fd6']] as const;
    menuAt(e, [{ label: 'Split at playhead', key: 'S', run: () => A.splitHere() }, { label: 'Copy', key: mod + 'C', run: A.copy }, { label: 'Cut', key: mod + 'X', run: A.cut }, { label: 'Duplicate', key: mod + 'D', run: A.duplicate }, { label: 'Paste look', key: '⇧' + mod + 'V', run: A.pasteLook }, null,
      ...(isM && m?.type !== 'image' ? [{ label: 'Play backwards', run: () => A.reverseClip(key) }] : []), ...(m?.type === 'video' ? [{ label: 'Freeze frame at playhead', key: 'F', run: () => A.freezeHere(key) }] : []), ...(visual && m?.hasAudio && !r.it.muted ? [{ label: 'Detach sound', run: () => edit('Detach sound', (q) => ops.detach(q, key)) }] : []), ...(m?.hasAudio ? [{ label: 'Even out loudness', run: A.normalize }, { label: 'Mark beats', run: A.beats }] : []), ...(r.kind === 'audio' ? [{ label: 'Duck under speech', run: () => A.duck() }] : []), ...(r.kind === 'clip' && m?.hasAudio ? [{ label: 'Remove pauses…', run: () => set({ dialog: 'silence' }) }] : []),
      ...(isM ? [null, ...tags.map(([n, c]) => ({ label: `Tag: ${n}`, run: () => edit('Tag', (q) => get().sel.reduce((a, k) => ops.patch(a, k, (x) => ({ ...x, label: c })), q)) }))] : []), null, { label: r.kind === 'audio' ? (r.it.muted ? 'Unmute' : 'Mute') : r.it.hidden ? 'Show' : 'Hide', key: 'V', run: () => A2.hide() }, { label: magnet ? 'Delete and close gap' : 'Delete', key: '⌫', bad: true, run: () => A.del() }, ...(magnet && r.kind === 'clip' ? [{ label: 'Delete and leave a gap', key: '⇧⌫', bad: true, run: () => A.del(false) }] : [])]);
  };
  // dropping things from the library or the desktop
  const dragOver = (e: React.DragEvent) => { if (dnd.transition) { e.preventDefault(); return; } if (!dnd.items && !dnd.sfx && !e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; const q = at(e); let x = q.x; const audio = dnd.sfx || dnd.items?.every((i) => media.get(i.id)?.type === 'audio'), lane = audio && q.lane.id[0] !== 'a' ? 'a1' : q.lane.id; if (lane === 'v0' && magnet) { const s = ops.sortedClips(p), i = s.find((c) => q.t < (c.start + clipEnd(c)) / 2); x = (i ? i.start : ops.mainEnd(p)) * zoom; } else x += catcher(new Set())([q.t], {}) * zoom; setOver({ x: Math.max(0, x), lane }); };
  const drop = async (e: React.DragEvent) => { const o = over; setOver(null); setGuide(null); if (dnd.transition) { e.preventDefault(); const q = at(e), s = ops.sortedClips(p), c = s.slice(1).sort((a, b) => Math.abs(a.start - q.t) - Math.abs(b.start - q.t))[0]; if (c) A.setTransition(dnd.transition, 0.6, [keyOf('clip', c)]); return; } if (!o) return; e.preventDefault(); e.stopPropagation(); const where = { t: Math.max(0, ops.frameTime(p, o.x / zoom)), lane: o.lane }; if (dnd.sfx) return A.addSfx(dnd.sfx, where); if (dnd.items) return A.addToTimeline(dnd.items.map((i) => ({ m: media.get(i.id)!, from: i.from, to: i.to })), where); const files = [...e.dataTransfer.files]; let t = where.t; importFiles(files, (m) => { A.addToTimeline([{ m }], { ...where, t }); t += m.duration ?? 4; }); };

  const all = useMemo(() => ops.refs(p), [p]), shown = all.filter((r) => endOf(r.it) * zoom > view[0] - 100 && r.it.start * zoom < view[1] + 100), junctions = useMemo(() => { const s = ops.sortedClips(p); return s.slice(1).map((c, i) => ({ a: s[i], c })).filter(({ a, c }) => Math.abs(clipEnd(a) - c.start) < 0.02); }, [p]), v0 = L.list.find((l) => l.id === 'v0')!;
  return <div className="timeline">
    <div className="tools"><Btn icon={<MousePointer2 size={15} />} on={tool === 'select'} tip="Select (A)" onClick={() => set({ tool: 'select' })} /><Btn icon={<Scissors size={15} />} on={tool === 'blade'} tip="Blade (B)" onClick={() => set({ tool: 'blade' })} /><hr />
      <Btn icon={<SplitSquareHorizontal size={15} />} tip="Split at playhead (S)" onClick={() => A.splitHere()} /><Btn icon={<span className="trimicon">⇤</span>} tip="Trim start to playhead (Q)" onClick={() => A.trimHere('start')} /><Btn icon={<span className="trimicon">⇥</span>} tip="Trim end to playhead (W)" onClick={() => A.trimHere('end')} /><Btn icon={<Trash2 size={15} />} tip="Delete (⌫)" off={!sel.length} onClick={() => A.del()} /><Btn icon={<Flag size={15} />} tip="Marker (M)" onClick={() => A.addMarker()} /><hr />
      <Btn icon={<Magnet size={15} />} on={magnet} tip="Magnetic main track: clips close gaps and move aside (G)" onClick={() => A.toggle('magnet')} /><Btn icon={<AlignHorizontalJustifyCenter size={15} />} on={snap} tip="Snapping (N)" onClick={() => A.toggle('snap')} />
      {range && <span className="rangeinfo">Range {timecode(range.to - range.from, p.fps).slice(3)}<Btn kind="tiny" onClick={() => A.cutRange()}>Cut out</Btn><Btn kind="tiny" icon={<Repeat size={11} />} on={player.loop} onClick={() => { player.loop = !player.loop; set({ range: { ...range } }); }}>Loop</Btn><Btn kind="tiny" onClick={() => { player.loop = false; set({ range: null }); }}>Clear</Btn></span>}
      <span className="grow" /><Btn icon={<ZoomOut size={15} />} tip={`Zoom out (${mod}−)`} onClick={() => zoomTo(zoom / 1.5)} /><input type="range" className="zoom" aria-label="Zoom" min={0} max={1} step={0.001} value={Math.log(zoom / 0.5) / Math.log(3200)} onChange={(e) => zoomTo(0.5 * 3200 ** +e.target.value)} /><Btn icon={<ZoomIn size={15} />} tip={`Zoom in (${mod}+)`} onClick={() => zoomTo(zoom * 1.5)} /><Btn icon={<Maximize2 size={14} />} tip="Fit (⇧Z)" onClick={fit} /></div>
    <div className={`scroll ${tool === 'blade' ? 'blade' : ''}`} ref={box} onScroll={see} onPointerDown={down} onContextMenu={context} onDragOver={dragOver} onDragLeave={() => { setOver(null); setGuide(null); }} onDrop={drop}
      onDoubleClick={(e) => { const k = (e.target as HTMLElement).closest('[data-key]')?.getAttribute('data-key'); if (k && kindOf(k) === 'title') { const r = ops.find(p, k)!; if (player.time < r.it.start || player.time >= r.it.end) player.seek((r.it.start + r.it.end) / 2); set({ editing: k, sel: [k] }); } if (k && kindOf(k) === 'caption') set({ tab: 'captions' }); }}>
      <div className="heads" ref={head} style={{ height: L.h }}><div className="corner" />{L.list.map((l) => <Head key={l.id} lane={l} p={p} />)}</div>
      <div className="content" style={{ width, height: L.h }}>
        <div className="ruler"><Ruler zoom={zoom} view={view} fps={p.fps} />{range && <div className="range" style={{ left: range.from * zoom, width: (range.to - range.from) * zoom }} />}
          {p.markers?.map((m) => m.time * zoom > view[0] && m.time * zoom < view[1] && <button key={m.id} type="button" className="marker" style={{ left: m.time * zoom, color: m.color ?? '#ffd23f' }} title={m.text || 'Marker'} onClick={() => player.seek(m.time)} onDoubleClick={() => set({ dialog: 'markers' })}><Flag size={11} fill="currentColor" />{m.text && <span>{m.text}</span>}</button>)}</div>
        {L.list.map((l) => <div key={l.id} className={`lane ${l.id === 'v0' ? 'main' : ''} ${l.ghost ? 'ghost' : ''} ${over?.lane === l.id ? 'over' : ''}`} style={{ top: l.y, height: l.h - 2 }} />)}
        {!all.length && <div className="hint" style={{ top: v0.y, height: v0.h - 2 }}>Drop videos, pictures or sounds here</div>}
        {shown.map((r) => { const id = A.laneOf(r), l = L.list.find((x) => x.id === id); return l && <Block key={r.key} kind={r.kind} it={r.it} lane={l} zoom={zoom} sel={selSet.has(r.key)} view={view} name={label(r.kind, r.it)} locked={!!p.lanes?.[id]?.locked} missing={ops.isMedia(r.kind) && !media.has(r.it.mediaId)} />; })}
        {junctions.map(({ c }) => { const tr = c.transition, x = c.start * zoom; if (x < view[0] || x > view[1]) return null; const w = tr ? Math.max(18, tr.duration * zoom) : 16; return <button key={c.id} type="button" className={`junction ${tr ? 'on' : ''}`} style={{ left: x - w / 2, width: w, top: v0.y + (tr ? 0 : v0.h / 2 - 10), height: tr ? 17 : 17 }} title={tr ? `${TRANSITIONS[tr.type] ?? tr.type}, ${tr.duration} s` : 'Add a transition'} onClick={() => { select([keyOf('clip', c)]); if (tr) set({ itab: 'motion' }); else { set({ tab: 'transitions' }); } }}><Blend size={11} /></button>; })}
        {ghost && <div className="ghostclip" style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: v0.h - 2 }}>{ghost.name}</div>}
        {over && <div className="insert" style={{ left: over.x, top: L.list.find((l) => l.id === over.lane)?.y, height: L.list.find((l) => l.id === over.lane)?.h }} />}
        {guide != null && <div className="guide" style={{ left: guide * zoom }} />}{lasso && <div className="lasso" style={{ left: lasso.x, top: lasso.y, width: lasso.w, height: lasso.h }} />}
        <div className="playhead" ref={line}><i onPointerDown={(e) => { e.stopPropagation(); scrub(e); }} /></div>
      </div>
    </div>
  </div>;
}
export const zoomApi: { to: (z: number) => void; fit: () => void } = { to() {}, fit() {} };
const A2 = { hide() { const f = (k: ItemKey) => (kindOf(k) === 'audio' ? 'muted' : 'hidden'), on = picked().every((r) => r.it[f(r.key)]); edit(on ? 'Show' : 'Hide', (p) => get().sel.reduce((q, k) => ops.patch(q, k, (x) => ({ ...x, [f(k)]: on ? undefined : true })), p)); } };
export const hide = A2.hide;
