import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Clip, Graphic, Project, Title } from '../../shared/types.ts';
import { activeAt, animated, arr, clamp, clipEnd, mainAt, num, overlaysAt, projectDuration, trackState } from '../../shared/timeline.ts';
import { placeClip } from '../../shared/compose.ts';
import { layoutTitle } from '../../shared/text.ts';
import { fontCss } from '../../shared/fonts.ts';
import * as ops from './ops.ts';
import * as act from './actions.ts';
import { edit, gesture, mediaById, set, setPref, useStore, get } from './store.ts';
import { player } from './player.ts';
import { Btn, drag, showMenu, timecode } from './ui.tsx';
import { itemMenu } from './Timeline.tsx';

interface Box { k: string; list: ops.ListName; cx: number; cy: number; w: number; h: number; rot: number }
const mctx = document.createElement('canvas').getContext('2d')!;
/** Boxes of everything visible, bottom to top, in picture pixels. */
function boxesAt(p: Project, t: number, W: number, H: number): Box[] {
  const out: Box[] = [], clip = (c: Clip, list: ops.ListName) => { const m = mediaById(c.mediaId); if (!m?.width) return; const b = placeClip(c, m.width, m.height!, t, W, H); out.push({ k: ops.keyOf(list, c.id), list, cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rot }); };
  const m = mainAt(p, t), main = m.b && (m.p >= 0.5 || !m.a) ? m.b : m.a; if (main && !trackState(p, 'main').hidden) clip(main, 'clips'); for (const c of overlaysAt(p, t)) clip(c, 'overlays');
  for (const g of activeAt(p.graphics, t)) { const r = t - g.start, s = animated(g, 'scale', r, 1); out.push({ k: 'graphics:' + g.id, list: 'graphics', cx: animated(g, 'x', r, g.x) * W, cy: animated(g, 'y', r, g.y) * H, w: g.w * W * s, h: Math.max(g.h * H * s, 8), rot: animated(g, 'rotation', r, num(g.rotation, 0)) }); }
  for (const x of [...activeAt(p.titles, t)].sort((a, b) => num(a.track, 0) - num(b.track, 0))) { const r = t - x.start, L = layoutTitle(mctx, x.text ? x : { ...x, text: ' ' }, W, H), s = animated(x, 'scale', r, 1); out.push({ k: 'titles:' + x.id, list: 'titles', cx: animated(x, 'x', r, x.x) * W, cy: animated(x, 'y', r, x.y) * H, w: (L.w + L.pad * 2) * s, h: (L.h + L.pad) * s, rot: animated(x, 'rotation', r, num(x.rotation, 0)) }); }
  return out;
}
const inside = (b: Box, x: number, y: number, pad = 0) => { const a = (-b.rot * Math.PI) / 180, dx = x - b.cx, dy = y - b.cy, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= b.w / 2 + pad && Math.abs(v) <= b.h / 2 + pad; };
/** Write geometry, going through keyframes where there are some. */
function place(p: Project, k: string, o: Record<string, number>, t: number): Project {
  return ops.patch(p, k, (x: any) => { const r: any = {}; let kf = x.keyframes; for (const [n, v] of Object.entries(o)) { if (kf?.[n]?.length) { const rel = clamp(t - x.start, 0, 1e9); kf = { ...kf, [n]: [...kf[n].filter((q: any) => Math.abs(q.t - rel) > 0.5 / p.fps), { t: rel, v }].sort((a: any, b: any) => a.t - b.t) }; } else r[n] = v; } if (kf) r.keyframes = kf; return r; });
}

export function Viewer() {
  const p = useStore((s) => s.project), sel = useStore((s) => s.sel), editing = useStore((s) => s.editingTitle), safe = useStore((s) => s.safe), quality = useStore((s) => s.quality), lib = useStore((s) => s.library);
  const wrap = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), [size, setSize] = useState({ w: 640, h: 360 }), [t, setT] = useState(0), [playing, setPlaying] = useState(false), [guides, setGuides] = useState<{ x?: number; y?: number }>({}), [missing, setMissing] = useState(false), [full, setFull] = useState(false);
  useLayoutEffect(() => { const el = wrap.current!, f = () => { const pad = document.fullscreenElement ? 0 : 20, W = el.clientWidth - pad, H = el.clientHeight - pad, k = Math.min(W / p.width, H / p.height); setSize({ w: Math.max(40, Math.round(p.width * k)), h: Math.max(40, Math.round(p.height * k)) }); }; f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect(); }, [p.width, p.height, full]);
  useEffect(() => { player.attach(cv.current); return () => player.attach(null); }, []);
  useEffect(() => { const c = cv.current!, k = Math.min(1, ((size.w * (devicePixelRatio || 1)) / p.width) * quality), w = Math.max(16, Math.round((p.width * k) / 2) * 2), h = Math.max(16, Math.round((p.height * k) / 2) * 2); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; player.redraw(); } }, [size, p.width, p.height, quality]);
  useEffect(() => { let lastT = -1; const a = player.onTime((v) => { if (!player.playing && v !== lastT) { lastT = v; setT(v); } setMissing(player.missing); }), b = player.onPlay(() => { setPlaying(player.playing); if (!player.playing) setT(player.time); }); return () => { a(); b(); }; }, []);
  useEffect(() => { const f = () => setFull(document.fullscreenElement === wrap.current?.parentElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  useEffect(() => { const i = setInterval(() => setMissing(player.missing), 500); return () => clearInterval(i); }, []);
  const dur = projectDuration(p), tt = Math.min(t, Math.max(0, dur - 1 / p.fps)), W = size.w, H = size.h, boxes = useMemo(() => (playing ? [] : boxesAt(p, tt, W, H)), [p, tt, W, H, playing, lib]);
  const cur = sel.length === 1 ? boxes.find((b) => b.k === sel[0]) : undefined, title = editing ? p.titles.find((x) => x.id === editing) : undefined;
  const pos = (e: { clientX: number; clientY: number }) => { const r = cv.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return; if (editing) { set({ editingTitle: null }); return; } if (playing) { player.pause(); return; } (document.activeElement as HTMLElement)?.blur?.();
    const [x, y] = pos(e), hit = cur && inside(cur, x, y) && cur.list !== 'clips' ? cur : [...boxes].reverse().find((b) => inside(b, x, y, b.list === 'titles' ? 6 : 0)); if (!hit) { set({ sel: [] }); return; }
    if (sel[0] !== hit.k || sel.length > 1) set({ sel: [hit.k] }); const G = gesture('Move on screen');
    drag(e, (dx, dy, v) => { let cx = hit.cx + dx, cy = hit.cy + dy; const g: { x?: number; y?: number } = {}; if (v.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) cy = hit.cy; else cx = hit.cx; }
      if (!v.metaKey) { const xs: [number, number][] = [[W / 2, 0], ...(hit.rot ? [] : ([[0, -hit.w / 2], [W, hit.w / 2], [W * 0.05, -hit.w / 2], [W * 0.95, hit.w / 2]] as [number, number][]))], ys: [number, number][] = [[H / 2, 0], ...(hit.rot ? [] : ([[0, -hit.h / 2], [H, hit.h / 2], [H * 0.05, -hit.h / 2], [H * 0.95, hit.h / 2]] as [number, number][]))]; for (const [l, o] of xs) if (Math.abs(cx + o - l) < 6) { cx = l - o; g.x = l; break; } for (const [l, o] of ys) if (Math.abs(cy + o - l) < 6) { cy = l - o; g.y = l; break; } }
      setGuides(g); G.update(place(G.base, hit.k, { x: +(cx / W).toFixed(5), y: +(cy / H).toFixed(5) }, tt)); }, (ok) => { setGuides({}); ok ? G.commit() : G.cancel(); });
  };
  const resize = (sx: number, sy: number) => (e: React.PointerEvent) => {
    e.stopPropagation(); if (e.button !== 0 || !cur) return; const G = gesture('Resize'), b = cur, x = ops.getItem(p, b.k), [px, py] = pos(e), d0 = Math.hypot(px - b.cx, py - b.cy) || 1, s0 = animated(x, 'scale', tt - x.start, num(x.scale, 1));
    drag(e, (_x, _y, v) => { const [mx, my] = pos(v); if (b.list === 'graphics') { const a = (-b.rot * Math.PI) / 180, dx = mx - px, dy = my - py, u = dx * Math.cos(a) - dy * Math.sin(a), w = dx * Math.sin(a) + dy * Math.cos(a); let nw = Math.max(6, b.w + u * sx * 2), nh = Math.max(4, b.h + w * sy * 2); if (v.shiftKey && sx && sy) { const k = Math.max(nw / b.w, nh / b.h); nw = b.w * k; nh = b.h * k; } G.update(ops.patch(G.base, b.k, { w: sx ? nw / W : x.w, h: sy ? nh / H : x.h })); return; }
      const k = Math.max(0.02, Math.hypot(mx - b.cx, my - b.cy) / d0); G.update(b.list === 'titles' ? ops.patch(G.base, b.k, { size: clamp(+(x.size * k).toFixed(4), 0.01, 2) }) : place(G.base, b.k, { scale: clamp(+(Math.abs(s0 * k - 1) < 0.02 ? 1 : s0 * k).toFixed(4), 0.02, 10) }, tt)); }, (ok) => (ok ? G.commit() : G.cancel()));
  };
  const wrapText = (side: number) => (e: React.PointerEvent) => { e.stopPropagation(); if (e.button !== 0 || !cur) return; const G = gesture('Text width'), b = cur; drag(e, (dx) => G.update(ops.patch(G.base, b.k, { width: clamp(+((b.w + dx * side * 2) / W).toFixed(3), 0.05, 1.5) })), (ok) => (ok ? G.commit() : G.cancel())); };
  const rotate = (e: React.PointerEvent) => { e.stopPropagation(); if (e.button !== 0 || !cur) return; const G = gesture('Rotate'), b = cur; drag(e, (_x, _y, v) => { const [mx, my] = pos(v); let a = (Math.atan2(my - b.cy, mx - b.cx) * 180) / Math.PI + 90; if (a > 180) a -= 360; const n = Math.round(a / 45) * 45; if (Math.abs(a - n) < 4) a = n; if (v.shiftKey) a = Math.round(a / 15) * 15; G.update(place(G.base, b.k, { rotation: Math.round(a * 10) / 10 }, tt)); }, (ok) => (ok ? G.commit() : G.cancel())); };
  const eBox = title && boxes.find((b) => b.k === 'titles:' + title.id);
  return <div className={`viewer ${full ? 'full' : ''}`}><div className="stage" ref={wrap}>
    <div className="screen" style={{ width: W, height: H }} onPointerDown={down} onDoubleClick={(e) => { const [x, y] = pos(e), h = [...boxes].reverse().find((b) => b.list === 'titles' && inside(b, x, y, 6)); if (h) set({ editingTitle: ops.parseKey(h.k).id, sel: [h.k] }); }} onContextMenu={(e) => { const [x, y] = pos(e), h = [...boxes].reverse().find((b) => inside(b, x, y)); if (h) { set({ sel: [h.k] }); showMenu(e, itemMenu()); } }}>
      <canvas ref={cv} aria-label="Preview" role="img" />{safe && <div className="safe"><i /><i /></div>}{guides.x !== undefined && <div className="gv" style={{ left: guides.x }} />}{guides.y !== undefined && <div className="gh2" style={{ top: guides.y }} />}
      {cur && !title && <div className={`xform ${cur.list}`} style={{ left: cur.cx - cur.w / 2, top: cur.cy - cur.h / 2, width: cur.w, height: cur.h, transform: `rotate(${cur.rot}deg)` }}>{[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => <i key={x + ',' + y} className="c" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x * y > 0 ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={resize(x, y)} />)}{cur.list === 'graphics' && [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([x, y]) => <i key={x + ',' + y} className="s" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x ? 'ew-resize' : 'ns-resize' }} onPointerDown={resize(x, y)} />)}{cur.list === 'titles' && [-1, 1].map((x) => <i key={x} className="s w" title="Text width" style={{ left: `${(x + 1) * 50}%`, top: '50%', cursor: 'ew-resize' }} onPointerDown={wrapText(x)} />)}<b onPointerDown={rotate} title="Rotate" /></div>}
      {title && eBox && <TitleEditor key={title.id} x={title} b={eBox} H={H} />}
      {!dur && <div className="start"><h2>Start with your footage</h2><p>Drop videos, music and pictures anywhere in this window, or choose them from your computer.</p><Btn kind="primary" icon="upload" text label="Choose files" onClick={() => void act.pickFiles()} /></div>}
      {missing && <div className="prep">Preparing this clip for playback…</div>}</div></div>
    <Transport playing={playing} dur={dur} fps={p.fps} safe={safe} quality={quality} /></div>;
}

function TitleEditor({ x, b, H }: { x: Title; b: Box; H: number }) {
  const ref = useRef<HTMLTextAreaElement>(null), px = x.size * H; useEffect(() => { ref.current!.focus(); ref.current!.select(); }, []);
  return <textarea ref={ref} className="tedit" aria-label="Title text" value={x.text} spellCheck={false} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => edit('Edit text', (p) => ops.patch(p, 'titles:' + x.id, { text: e.target.value }), { merge: 'text' + x.id })} onBlur={() => set({ editingTitle: null })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) set({ editingTitle: null }); }}
    style={{ left: b.cx, top: b.cy, width: Math.max(b.w + px, 80), height: b.h + px * 0.4, font: fontCss(px, x.font, x.weight, x.italic), lineHeight: num(x.lineHeight, 1.15), letterSpacing: num(x.letterSpacing, 0) * px, textAlign: x.align || 'center', textTransform: x.uppercase ? 'uppercase' : 'none', transform: `translate(-50%,-50%) rotate(${b.rot}deg)`, padding: `${px * 0.2}px ${px * 0.4}px` }} />;
}

function Transport({ playing, dur, fps, safe, quality }: { playing: boolean; dur: number; fps: number; safe: boolean; quality: number }) {
  const tc = useRef<HTMLInputElement>(null), m = useRef<HTMLDivElement>(null);
  useEffect(() => { let hold = [0, 0], raf = 0; const off = player.onTime((t) => { if (tc.current && document.activeElement !== tc.current) tc.current.value = timecode(t, fps); }); const f = () => { if (m.current) [0, 1].forEach((i) => { hold[i] = Math.max(player.levels[i], hold[i] * 0.9); const db = 20 * Math.log10(Math.max(1e-4, hold[i])), v = clamp((db + 48) / 48, 0, 1); (m.current!.children[i] as HTMLElement).style.setProperty('--v', String(v)); }); raf = requestAnimationFrame(f); }; f(); return () => { off(); cancelAnimationFrame(raf); }; }, [fps]);
  const go = (s: string) => { const n = s.split(/[:;]/).map(Number); if (n.some((x) => !Number.isFinite(x))) return; const f = n.length > 2 ? n.pop()! : 0; player.seek(n.reduce((a, b) => a * 60 + b, 0) + f / Math.round(fps)); };
  return <div className="transport"><div className="l"><input ref={tc} className="tc" aria-label="Playhead time" defaultValue="00:00:00" onFocus={(e) => e.target.select()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { go(e.currentTarget.value); e.currentTarget.blur(); } if (e.key === 'Escape') e.currentTarget.blur(); }} /><span className="muted">/ {timecode(dur, fps)}</span></div>
    <div className="c"><Btn icon="start" label="Go to start" hint="Home" onClick={() => player.seek(0)} /><Btn icon="back" label="Previous edit" hint="↑" onClick={() => act.jump(-1)} /><Btn icon={playing ? 'pause' : 'play'} kind="playbtn" label={playing ? 'Pause' : 'Play'} hint="Space" onClick={() => player.toggle()} /><Btn icon="next" label="Next edit" hint="↓" onClick={() => act.jump(1)} /><Btn icon="end" label="Go to end" hint="End" onClick={() => player.seek(1e9)} /></div>
    <div className="r"><div className="meter" ref={m} title="Sound level"><i /><i /></div><Btn icon="safe" label="Safe area guides" active={safe} onClick={() => set({ safe: !safe })} /><select aria-label="Preview quality" title="Preview quality. The export is always full quality." value={quality} onChange={(e) => { set({ quality: +e.target.value }); setPref('quality', +e.target.value); }}><option value={1}>Full</option><option value={0.5}>Half</option><option value={0.25}>Quarter</option></select><Btn icon="photo" label="Save this frame as a picture" onClick={() => void act.snapshot()} /><Btn icon="full" label="Full screen" hint="F" onClick={toggleFull} /></div></div>;
}
export const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.querySelector('.viewer')?.requestFullscreen(); };
void arr; void clipEnd; void get; export type { Graphic };
