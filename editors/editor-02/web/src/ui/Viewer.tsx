import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Camera, ChevronFirst, ChevronLast, Expand, Grid3x3, Pause, Play, Repeat, StepBack, StepForward, Volume1, Volume2, VolumeX, X } from 'lucide-react';
import type { Clip, Project, Title } from '../../../shared/types.ts';
import { clamp, compile, num, projectDuration, propAt, timecode, type Entry } from '../../../shared/timing.ts';
import { clipBox, titleBox, titleSize } from '../../../shared/compose.ts';
import { cssFont } from '../../../shared/fonts.ts';
import * as A from '../actions.ts';
import * as ops from '../ops.ts';
import { keyOf, type ItemKey } from '../ops.ts';
import { drag, edit, get, select, set, setPref, use } from '../store.ts';
import { player } from '../engine/player.ts';
import { Btn, Num } from './bits.tsx';

const measure = document.createElement('canvas').getContext('2d')!;
interface B { cx: number; cy: number; w: number; h: number; rot: number }
/** Outline of an item in the picture, as parts of its width and height. */
export function boxOf(p: Project, key: ItemKey, t: number): B | null {
  const r = ops.find(p, key); if (!r || r.kind === 'audio' || r.kind === 'caption') return null; const W = p.width, H = p.height;
  if (r.kind === 'clip' || r.kind === 'overlay') {
    const c = compile(p, get().media), e = [...c.main, ...c.upper].find((x) => x.item === r.it); if (!e) return null; const it = r.it as Clip, plain = { ...e, item: { ...it, animIn: undefined, animOut: undefined, motion: undefined } } as Entry, b = clipBox(plain, Math.round(t * c.fps), c.fps, W, H); return { cx: b.cx / W, cy: b.cy / H, w: b.w / W, h: b.h / H, rot: b.rot };
  }
  const q = t - r.it.start, s = propAt(r.it, 'scale', q), base = { cx: propAt(r.it, 'x', q), cy: propAt(r.it, 'y', q), rot: propAt(r.it, 'rotation', q) };
  if (r.kind === 'title') { const b = titleBox(measure, r.it, W, H); return { ...base, w: (b.w * s) / W, h: (b.h * s) / H }; } return { ...base, w: r.it.w * s, h: r.it.h * s };
}
const inside = (b: B, x: number, y: number, W: number, H: number) => { const a = (-b.rot * Math.PI) / 180, dx = (x - b.cx) * W, dy = (y - b.cy) * H, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= (b.w * W) / 2 + 4 && Math.abs(v) <= (b.h * H) / 2 + 4; };

function useTime() { const [t, s] = useState(player.time); useEffect(() => player.on(() => s(player.time)), []); return t; }

export function Viewer() {
  const p = use((s) => s.project), sel = use((s) => s.sel), source = use((s) => s.source), editing = use((s) => s.editing), safe = use((s) => s.safe), quality = use((s) => s.quality), media = use((s) => s.media);
  const area = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), [size, setSize] = useState({ w: 640, h: 360 }), [guides, setGuides] = useState<{ x?: number; y?: number }>({}); const time = useTime();
  const src = source && media.get(source.id), shown = useMemo<Project>(() => { if (!src) return p; const len = src.duration ?? 5, c = { id: 'source', mediaId: src.id, start: 0, in: 0, out: len, volume: 1, fadeIn: 0, fadeOut: 0 }, k = Math.min(1, 1920 / Math.max(src.width ?? 0, src.height ?? 0, 1)); return { id: 'source', version: 0, name: src.name, width: Math.max(16, Math.round((src.width ?? 1280) * k)), height: Math.max(16, Math.round((src.height ?? 720) * k)), fps: p.fps, clips: src.type === 'audio' ? [] : [c], audio: src.type === 'audio' ? [c] : [], titles: [] }; }, [src, p.fps, src ? 0 : p]);
  const back = useRef(0); useEffect(() => { if (src) { back.current = player.time; player.show(shown); return () => { player.show(null); player.seek(back.current); }; } }, [src?.id]);
  useLayoutEffect(() => { const f = () => { const r = area.current!.getBoundingClientRect(), k = Math.min((r.width - 32) / shown.width, (r.height - 24) / shown.height); setSize({ w: Math.max(40, Math.round(shown.width * k)), h: Math.max(24, Math.round(shown.height * k)) }); }; f(); const o = new ResizeObserver(f); o.observe(area.current!); return () => o.disconnect(); }, [shown.width, shown.height]);
  useLayoutEffect(() => { const c = cv.current!, k = Math.min(devicePixelRatio * quality, shown.width / size.w); const w = Math.max(2, Math.min(shown.width, Math.round(size.w * k))), h = Math.max(2, Math.round((w * shown.height) / shown.width)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } player.attach(c); return () => player.attach(null); }, [size, quality, shown.width, shown.height]);

  const one = !source && sel.length === 1 ? sel[0] : null, ref = one ? ops.find(p, one) : undefined, live = ref && time >= ref.it.start - 1e-4 && time < (ref.it.end ?? Infinity) + 1e-4 && time <= (ops.isMedia(ref.kind) ? ref.it.start + (ref.it.out - ref.it.in) / (ref.it.speed ?? 1) : Infinity) + 1e-4, box = ref && live && !player.playing ? boxOf(p, one!, time) : null;
  const pos = (e: { clientX: number; clientY: number }) => { const r = cv.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const hit = (x: number, y: number): ItemKey | null => { const c = compile(p, media), f = Math.floor(time * c.fps + 0.01); const l = [...c.main, ...c.upper].filter((e) => f >= e.s0 && f < e.s1 && e.kind !== 'caption'); for (const e of l.reverse()) { const k = keyOf(e.kind, e.item); if (e.kind === 'shape' && e.item.type === 'spotlight') continue; if (A.isLocked(p, { kind: e.kind, it: e.item })) continue; const b = boxOf(p, k, time); if (b && inside(b, x, y, p.width, p.height)) return k; } return null; };
  const track = (e: PE, mv: (q: PointerEvent) => void, up?: (moved: boolean) => void) => { e.preventDefault(); let moved = false; const m = (q: PointerEvent) => { if (!moved && Math.hypot(q.clientX - e.clientX, q.clientY - e.clientY) < 3) return; moved = true; mv(q); }, u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); setGuides({}); up?.(moved); }; addEventListener('pointermove', m); addEventListener('pointerup', u); };
  const down = (e: PE) => {
    if (e.button || source) return; if (editing) { set({ editing: null }); } const a = pos(e); let k = one && box && inside(box, a.x, a.y, p.width, p.height) ? one : hit(a.x, a.y); (document.activeElement as HTMLElement)?.blur?.();
    if (player.playing) player.pause(); if (!k) return select([]); if (k !== one) select([k]); const r0 = ops.find(p, k)!, b0 = boxOf(p, k, time)!, d = drag('Move in picture'), t = time - r0.it.start, x0 = propAt(r0.it, 'x', t), y0 = propAt(r0.it, 'y', t);
    track(e, (q) => {
      const n = pos(q); let dx = n.x - a.x, dy = n.y - a.y; if (q.shiftKey) { if (Math.abs(dx * p.width) > Math.abs(dy * p.height)) dy = 0; else dx = 0; } const g: any = {}, tol = 7;
      if (!q.altKey) { const c = [[b0.cx, 0.5], [b0.cx - b0.w / 2, 0], [b0.cx + b0.w / 2, 1], [b0.cx - b0.w / 2, 0.05], [b0.cx + b0.w / 2, 0.95]], v = [[b0.cy, 0.5], [b0.cy - b0.h / 2, 0], [b0.cy + b0.h / 2, 1], [b0.cy - b0.h / 2, 0.05], [b0.cy + b0.h / 2, 0.95]]; for (const [s, to] of c) if (Math.abs(s + dx - to) * size.w < tol) { dx = to - s; g.x = to; break; } for (const [s, to] of v) if (Math.abs(s + dy - to) * size.h < tol) { dy = to - s; g.y = to; break; } }
      setGuides(g); d.step(ops.patch(d.p0, k!, (i) => ops.setProp(ops.setProp(i, 'x', +(x0 + dx).toFixed(4), t), 'y', +(y0 + dy).toFixed(4), t)));
    });
  };
  const resize = (e: PE, hx: number, hy: number) => {
    e.stopPropagation(); if (!box || !ref) return; const d = drag('Resize'), it = ref.it, t = time - it.start, r = cv.current!.getBoundingClientRect(), C = { x: r.left + box.cx * r.width, y: r.top + box.cy * r.height }, d0 = Math.hypot(e.clientX - C.x, e.clientY - C.y), a = (-box.rot * Math.PI) / 180, s0 = propAt(it, 'scale', t);
    track(e, (q) => {
      const u = (q.clientX - C.x) * Math.cos(a) - (q.clientY - C.y) * Math.sin(a), v = (q.clientX - C.x) * Math.sin(a) + (q.clientY - C.y) * Math.cos(a), k = Math.max(0.02, Math.hypot(q.clientX - C.x, q.clientY - C.y) / Math.max(4, d0));
      d.step(ops.patch(d.p0, one!, (i) => {
        if (ref.kind === 'shape' && !i.keys?.scale) { const w = Math.max(0.005, (Math.abs(u) * 2) / r.width / s0), h = Math.max(0.005, (Math.abs(v) * 2) / r.height / s0); return hx && hy ? (q.shiftKey ? { ...i, w, h } : { ...i, w: it.w * k, h: it.h * k }) : hx ? { ...i, w } : { ...i, h }; }
        if (ref.kind === 'title') { if (hx && !hy) return { ...i, width: clamp((Math.abs(u) * 2) / r.width / s0, 0.03, 1.5) }; if (!i.keys?.scale) return { ...i, size: +clamp(it.size * k, 0.005, 2).toFixed(4), ...(it.width ? { width: +(it.width * k).toFixed(4) } : {}) }; }
        return ops.setProp(i, 'scale', +clamp(s0 * k, 0.02, 20).toFixed(3), t);
      }));
    });
  };
  const spin = (e: PE) => { e.stopPropagation(); if (!box || !ref) return; const d = drag('Rotate'), r = cv.current!.getBoundingClientRect(), C = { x: r.left + box.cx * r.width, y: r.top + box.cy * r.height }; track(e, (q) => { let a = (Math.atan2(q.clientY - C.y, q.clientX - C.x) * 180) / Math.PI + 90; if (a > 180) a -= 360; const s = q.shiftKey ? 15 : 90, n = Math.round(a / s) * s; if (Math.abs(a - n) < (q.shiftKey ? 8 : 3)) a = n; d.step(ops.patch(d.p0, one!, (i) => ops.setProp(i, 'rotation', Math.round(a * 10) / 10, time - ref.it.start))); }); };
  const dur = projectDuration(shown), ed = editing ? (ops.find(p, editing)?.it as Title | undefined) : undefined, full = () => { const el = area.current!; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen(); };
  const sm = source && { ...source }; const setIO = (o: any) => set({ source: { ...source!, ...o } });
  return <div className="viewer">
    {src && <div className="sourcebar"><b>{src.name}</b><span>Choose a part, then add it.</span><Btn kind="tiny primary" onClick={() => { const s = source!; set({ source: null }); requestAnimationFrame(() => A.addToTimeline([{ m: src, from: s.from, to: s.to }], 'end')); }}>Add to end</Btn><Btn kind="tiny" onClick={() => { const s = source!; set({ source: null }); requestAnimationFrame(() => A.addToTimeline([{ m: src, from: s.from, to: s.to }], 'insert')); }}>Insert at playhead</Btn>{src.type !== 'audio' && <Btn kind="tiny" onClick={() => { const s = source!; set({ source: null }); requestAnimationFrame(() => A.addToTimeline([{ m: src, from: s.from, to: s.to }], 'overlay')); }}>Add as layer</Btn>}<Btn icon={<X size={14} />} tip="Back to the project (Esc)" onClick={() => set({ source: null })} /></div>}
    <div className="stage" ref={area} onPointerDown={(e) => { if (e.target === e.currentTarget) select([]); }}>
      <div className="frame" style={{ width: size.w, height: size.h }}>
        <canvas ref={cv} id="preview" data-testid="preview" onPointerDown={down} onDoubleClick={(e) => { const a = pos(e), k = hit(a.x, a.y); if (k?.startsWith('title:')) set({ editing: k, sel: [k] }); }} onContextMenu={(e) => e.preventDefault()} />
        {!source && !projectDuration(p) && <div className="empty">Import something, or drop files anywhere, to begin.</div>}
        {src?.type === 'audio' && <div className="empty">{src.name}</div>}
        {safe && <div className="safe"><i /><i /></div>}
        {guides.x != null && <div className="g v" style={{ left: `${guides.x * 100}%` }} />}{guides.y != null && <div className="g h" style={{ top: `${guides.y * 100}%` }} />}
        {box && !ed && <div className="box" style={{ left: `${box.cx * 100}%`, top: `${box.cy * 100}%`, width: box.w * size.w, height: box.h * size.h, transform: `translate(-50%,-50%) rotate(${box.rot}deg)` }}>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1], ...(ref!.kind === 'shape' ? [[-1, 0], [1, 0], [0, -1], [0, 1]] : ref!.kind === 'title' ? [[-1, 0], [1, 0]] : [])].map(([x, y]) => <i key={`${x}${y}`} className={`h ${x && y ? (x === y ? 'nw' : 'ne') : x ? 'ew' : 'ns'}`} style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%` }} onPointerDown={(e) => resize(e, x, y)} />)}<i className="spin" onPointerDown={spin} title="Rotate" /></div>}
        {ed && <TitleEditor key={editing} t={ed} k={editing!} p={p} size={size} time={time} />}
      </div>
    </div>
    {src && src.duration && <SourceBar s={sm!} dur={src.duration} time={time} onChange={setIO} />}
    <div className="transport">
      <span className="time"><b data-testid="time">{timecode(time, shown.fps)}</b><i>/ {timecode(dur, shown.fps)}</i></span>
      <span className="keys"><Btn icon={<ChevronFirst size={16} />} tip="Previous cut (↑)" onClick={() => (source ? player.seek(0) : A.jump(-1))} /><Btn icon={<StepBack size={15} />} tip="One frame back (←)" onClick={() => A.stepFrames(-1)} /><PlayBtn /><Btn icon={<StepForward size={15} />} tip="One frame on (→)" onClick={() => A.stepFrames(1)} /><Btn icon={<ChevronLast size={16} />} tip="Next cut (↓)" onClick={() => (source ? player.seek(dur) : A.jump(1))} /></span>
      <span className="right"><Meter /><Volume /><Btn icon={<Grid3x3 size={15} />} on={safe} tip="Safe areas and thirds" onClick={() => set({ safe: !safe })} /><Btn icon={<Camera size={15} />} tip="Save this picture as PNG" off={!dur || !!source} onClick={A.saveFrame} /><select aria-label="Preview quality" title="Preview quality" value={quality} onChange={(e) => { set({ quality: +e.target.value }); setPref('quality', +e.target.value); }}><option value={1}>Full</option><option value={0.5}>Half</option><option value={0.25}>Quarter</option></select><Btn icon={<Expand size={15} />} tip="Full screen (⇧F)" onClick={full} id="fullscreen" /></span>
    </div>
  </div>;
}
function PlayBtn() { const [, s] = useState(0); useEffect(() => { let a = ''; return player.on(() => { const b = `${player.playing}${player.waiting}${player.rate}`; if (b !== a) { a = b; s((n) => n + 1); } }); }, []); return <button type="button" className={`play ${player.waiting ? 'waiting' : ''}`} onClick={() => player.toggle()} title="Play (space)" aria-label={player.playing ? 'Pause' : 'Play'}>{player.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}{player.playing && player.rate !== 1 && <em>{player.rate}×</em>}</button>; }
function Volume() { const [v, s] = useState(player.volume); const go = (n: number) => { player.setVolume(n); s(n); }; return <span className="volume"><Btn icon={v === 0 ? <VolumeX size={15} /> : v < 0.5 ? <Volume1 size={15} /> : <Volume2 size={15} />} tip="Listening volume. Does not change the video." onClick={() => go(v ? 0 : 1)} /><input type="range" aria-label="Listening volume" min={0} max={1} step={0.01} value={v} onChange={(e) => go(+e.target.value)} /></span>; }
function Meter() {
  const r = useRef<HTMLCanvasElement>(null); useEffect(() => { let id = 0, l = 0, q = 0, pl = 0, pr = 0; const f = () => { id = requestAnimationFrame(f); const v = player.playing ? player.level() : { l: 0, r: 0 }, g = r.current?.getContext('2d'); if (!g) return; const db = (x: number) => clamp(1 + (20 * Math.log10(Math.max(1e-5, x))) / 48, 0, 1); l = Math.max(db(v.l), l - 0.03); q = Math.max(db(v.r), q - 0.03); if (l === pl && q === pr) return; pl = l; pr = q; g.clearRect(0, 0, 84, 12); [l, q].forEach((x, i) => { g.fillStyle = '#2b302d'; g.fillRect(0, i * 6, 84, 4); const w = x * 84; g.fillStyle = '#5fae9a'; g.fillRect(0, i * 6, Math.min(w, 63), 4); if (w > 63) { g.fillStyle = '#e5b93c'; g.fillRect(63, i * 6, Math.min(w, 79) - 63, 4); } if (w > 79) { g.fillStyle = '#e0564a'; g.fillRect(79, i * 6, w - 79, 4); } }); }; f(); return () => cancelAnimationFrame(id); }, []);
  return <canvas ref={r} className="meter" width={84} height={12} title="Level" />;
}
function SourceBar({ s, dur, time, onChange }: { s: { from: number; to: number }; dur: number; time: number; onChange: (o: any) => void }) {
  const r = useRef<HTMLDivElement>(null), go = (e: PE, f: (t: number) => void) => { e.stopPropagation(); const t = (q: { clientX: number }) => { const b = r.current!.getBoundingClientRect(); return clamp((q.clientX - b.left) / b.width, 0, 1) * dur; }; f(t(e)); const m = (q: PointerEvent) => f(t(q)), u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); }; addEventListener('pointermove', m); addEventListener('pointerup', u); };
  return <div className="sourcetrim"><Btn icon={<ArrowLeftToLine size={14} />} tip="Start here (I)" onClick={() => onChange({ from: Math.min(time, s.to - 0.05) })} /><div className="bar" ref={r} onPointerDown={(e) => go(e, (t) => player.seek(t))}><i className="part" style={{ left: `${(s.from / dur) * 100}%`, width: `${((s.to - s.from) / dur) * 100}%` }} /><b className="a" style={{ left: `${(s.from / dur) * 100}%` }} onPointerDown={(e) => go(e, (t) => { onChange({ from: Math.min(t, s.to - 0.05) }); player.seek(t); })} /><b className="z" style={{ left: `${(s.to / dur) * 100}%` }} onPointerDown={(e) => go(e, (t) => { onChange({ to: Math.max(t, s.from + 0.05) }); player.seek(t); })} /><u style={{ left: `${(time / dur) * 100}%` }} /></div><Btn icon={<ArrowRightToLine size={14} />} tip="End here (O)" onClick={() => onChange({ to: Math.max(time, s.from + 0.05) })} /><span>{(s.to - s.from).toFixed(2)} s</span></div>;
}
/** The real title stays visible; this lays an invisible text field with the same metrics on top. */
function TitleEditor({ t, k, p, size, time }: { t: Title; k: ItemKey; p: Project; size: { w: number; h: number }; time: number }) {
  const r = useRef<HTMLTextAreaElement>(null), q = time - t.start, s = propAt(t, 'scale', q), px = titleSize(t, size.h), b = boxOf(p, k, time)!; useEffect(() => { r.current!.focus(); r.current!.select(); }, []);
  const lh = px * num(t.lineHeight, 1.18), lines = Math.max(1, Math.round((b.h * size.h) / s / lh + 0.3)), W = t.width ? t.width * size.w : Math.max((b.w * size.w) / s + px * 2, 60), H = Math.max(lines, t.text.split('\n').length) * lh;
  return <textarea ref={r} className="titleedit" spellCheck={false} aria-label="Title text" value={t.text} onChange={(e) => edit('Edit text', (x) => ops.patch(x, k, (i) => ({ ...i, text: e.target.value })), { group: 'text' + k })} onPointerDown={(e) => e.stopPropagation()}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { set({ editing: null }); } }} onBlur={() => { if (get().editing === k) set({ editing: null }); }}
    style={{ left: `${propAt(t, 'x', q) * 100}%`, top: `${propAt(t, 'y', q) * 100}%`, width: W, height: H + 2, font: cssFont(t.font, num(t.weight, 700), px), lineHeight: `${lh}px`, letterSpacing: num(t.letterSpacing, 0) * px, textAlign: t.align ?? 'center', textTransform: t.uppercase ? 'uppercase' : 'none', fontStyle: t.italic ? 'italic' : 'normal', whiteSpace: t.width ? 'pre-wrap' : 'pre', transform: `translate(-50%,-50%) rotate(${propAt(t, 'rotation', q)}deg) scale(${s})` }} />;
}
