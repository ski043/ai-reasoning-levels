import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronFirst, ChevronLast, Expand, Grid3x3, Pause, Play, Repeat, StepBack, StepForward, Volume2, VolumeX, X, BetweenHorizontalStart, ListEnd, Layers } from 'lucide-react';
import type { Clip, Graphic, Project, Title } from '../../../shared/model.ts';
import { clamp, frameAt, valueAt } from '../../../shared/model.ts';
import { clipBox, type Box } from '../../../shared/scene.ts';
import * as O from '../ops.ts';
import * as A from '../actions.ts';
import { setProp } from '../props.ts';
import { drag, edit, fail, fpsOf, get, mediaOf, player, projectId, ensureSaved, select, set, setUi, toast, useStore, blank } from '../store.ts';
import { Player } from '../player/player.ts';
import { Btn, cx, openMenu, Slider, timecode, useSize } from './controls.tsx';

/** Renders whenever another frame is shown. */
export function useFrame(pl: Player = player): number { const [n, set_] = useState(() => frameAt(pl.time, fpsOf())); useEffect(() => { const f = () => set_(frameAt(pl.time, fpsOf())); f(); return pl.on(f); }, [pl]); return n; }

function Timecode({ pl }: { pl: Player }) {
  const ref = useRef<HTMLSpanElement>(null), [typing, setTyping] = useState(false), fps = fpsOf(), dur = useStore((s) => (s.project ? O.projectDuration(s.project) : 0));
  useLayoutEffect(() => { const f = () => { if (ref.current) ref.current.textContent = timecode(pl.time, fps); }; f(); return pl.on(f); }, [pl, fps, typing]);
  if (typing) return <input className="tc" autoFocus defaultValue={timecode(pl.time, fps)} aria-label="Go to time" onFocus={(e) => e.target.select()} onBlur={() => setTyping(false)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setTyping(false); if (e.key === 'Enter') { const v = e.currentTarget.value.trim(), a = v.split(/[:.;,\s]+/).map(Number); if (a.every(Number.isFinite)) { const f = Math.round(fps); let t: number; if (a.length === 1) { const s = v.replace(/\D/g, '').padStart(4, '0'); t = +s.slice(0, -4) * 60 + +s.slice(-4, -2) + +s.slice(-2) / f; } else { const fr = a.pop()!; t = a.reduce((x, y) => x * 60 + y, 0) + fr / f; } pl.seek(t); } setTyping(false); } }} />;
  return <button className="tc" title="Click to type a time" onClick={() => setTyping(true)}><span ref={ref} /><small>{timecode(pl === player ? dur : pl.duration, fps)}</small></button>;
}

function Meter() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { let raf = 0, a = 0, b = 0; const tick = () => { raf = requestAnimationFrame(tick); const [l, r] = player.sound.meter(); a = Math.max(l, a * 0.9); b = Math.max(r, b * 0.9); const pc = (v: number) => `${Math.max(0, Math.min(100, ((20 * Math.log10(v + 1e-5) + 48) / 48) * 100))}%`; const el = ref.current; if (el) { el.style.setProperty('--l', pc(a)); el.style.setProperty('--r', pc(b)); el.classList.toggle('hot', Math.max(a, b) > 0.985); } }; tick(); return () => cancelAnimationFrame(raf); }, []);
  return <div className="meter" ref={ref} title="Loudness, from −48 dB to 0 dB"><i /><i /></div>;
}

type Handle = 'move' | 'rot' | 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w' | 'n' | 's';
interface Hit { f: O.Found; box: Box }
/** Everything that is on the picture at frame n, topmost first. */
function onPicture(p: Project, n: number): Hit[] {
  const fps = fpsOf(), t = n / fps, sc = player.scene; if (!sc) return []; const on = (f: O.Found) => Math.round(f.item.start * fps) <= n && n < Math.round(O.itemEnd(f) * fps) && !f.item.hidden && !p.tracks?.[O.trackKey(f)]?.hidden, ctx = player.scene!.env.surface('measure', 8, 8).ctx, out: Hit[] = [];
  for (const f of O.allItems(p)) { if (!on(f)) continue; const l = t - f.item.start; if (f.kind === 'title') out.push({ f, box: sc.titleBox(ctx, f.item, l) }); else if (f.kind === 'graphic') out.push({ f, box: sc.graphicBox(f.item, l) }); else if (f.kind === 'clip' || f.kind === 'overlay') { const m = mediaOf(f.item.mediaId); if (m) out.push({ f, box: clipBox(f.item, m, p.width, p.height, l) }); } }
  const rank = (h: Hit) => (h.f.kind === 'clip' ? 0 : h.f.kind === 'overlay' ? 100 + (h.f.item.track ?? 1) : 1000 + (h.f.item.track ?? 0)); return out.sort((a, b) => rank(b) - rank(a));
}
const inside = (b: Box, x: number, y: number, pad = 0) => { const a = (-b.rot * Math.PI) / 180, dx = x - b.cx, dy = y - b.cy, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= b.w / 2 + pad && Math.abs(v) <= b.h / 2 + pad; };

function Handles({ k, w, h }: { k: number; w: number; h: number }) {
  const p = useStore((s) => s.project)!, selection = useStore((s) => s.selection), editing = useStore((s) => s.editing), cropping = useStore((s) => s.cropping), guides = useStore((s) => s.ui.guides), n = useFrame(), [lines, setLines] = useState<{ x?: number; y?: number }>({}), root = useRef<HTMLDivElement>(null);
  const playing = player.playing, hits = useMemo(() => (playing ? [] : onPicture(p, n)), [p, n, w, playing]), sel = hits.filter((x) => selection.includes(x.f.item.id) && !O.locked(p, x.f)), ed = editing && hits.find((x) => x.f.item.id === editing && x.f.kind === 'title');

  const begin = (e: React.PointerEvent, x: Hit, handle: Handle) => {
    e.stopPropagation(); e.preventDefault(); if (e.button || O.locked(p, x.f)) return; const { f, box } = x, id = f.item.id, r = root.current!.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, base = { ...f.item }, local = n / fpsOf() - f.item.start, W = p.width, H = p.height, centre = f.kind === 'title' || f.kind === 'graphic' ? 0 : 0.5;
    const val = (pr: string, d: number) => valueAt(f.item, pr, local, f.item[pr] ?? d); const x0 = val('x', 0), y0 = val('y', 0), s0 = val('scale', 1), r0 = val('rotation', 0); let label = 'Move'; if (player.playing) player.pause(); drag.begin();
    const mv = (v: PointerEvent) => {
      const dx = (v.clientX - sx) / k, dy = (v.clientY - sy) / k, cxp = r.left + box.cx * k, cyp = r.top + box.cy * k; if (Math.hypot(v.clientX - sx, v.clientY - sy) < 2) return;
      drag.move((d) => {
        const it = O.find(d, id)!.item; const put = (pr: string, vv: number) => setProp(it, pr, vv, local);
        if (handle === 'move') {
          let ddx = v.shiftKey && Math.abs(dx) < Math.abs(dy) ? 0 : dx, ddy = v.shiftKey && Math.abs(dy) <= Math.abs(dx) ? 0 : dy; const l: { x?: number; y?: number } = {};
          if (!v.ctrlKey && !v.metaKey) { const th = 7 / k; for (const [c, at] of [[0, W / 2], [-box.w / 2, 0], [box.w / 2, W], [-box.w / 2, W * 0.05], [box.w / 2, W * 0.95]]) if (Math.abs(box.cx + ddx + c - at) < th) { ddx = at - c - box.cx; l.x = at; break; } for (const [c, at] of [[0, H / 2], [-box.h / 2, 0], [box.h / 2, H], [-box.h / 2, H * 0.05], [box.h / 2, H * 0.95]]) if (Math.abs(box.cy + ddy + c - at) < th) { ddy = at - c - box.cy; l.y = at; break; } } setLines(l);
          put('x', x0 + ddx / W); put('y', y0 + ddy / H);
        } else if (handle === 'rot') { label = 'Rotate'; let a = (Math.atan2(v.clientY - cyp, v.clientX - cxp) * 180) / Math.PI + 90; a = ((a + 540) % 360) - 180; const st = Math.round(a / 45) * 45; if (v.shiftKey) a = Math.round(a / 15) * 15; else if (Math.abs(a - st) < 3) a = st; put('rotation', Math.round(a * 10) / 10); }
        else {
          label = 'Resize'; const d0 = Math.hypot(sx - cxp, sy - cyp), d1 = Math.hypot(v.clientX - cxp, v.clientY - cyp), q = Math.max(0.02, d1 / Math.max(1, d0)), a = (-box.rot * Math.PI) / 180, u = dx * Math.cos(a) - dy * Math.sin(a), vv = dx * Math.sin(a) + dy * Math.cos(a);
          if (f.kind === 'title') { if (handle === 'e' || handle === 'w') it.width = clamp((base.width ?? 0.96) + ((handle === 'e' ? 1 : -1) * 2 * u) / W, 0.05, 2); else it.size = clamp(base.size * q, 0.01, 2); }
          else if (f.kind === 'graphic') { const free = handle.length === 1 || (!['emoji', 'heart', 'star', 'check', 'cross'].includes(f.item.kind) && !v.shiftKey); if (!free) { it.w = base.w * q; it.h = base.h * q; } else { if (/e|w/.test(handle)) it.w = Math.max(0.005, base.w + ((handle.includes('e') ? 1 : -1) * 2 * u) / W / s0); if (/n|s/.test(handle)) it.h = Math.max(0.005, base.h + ((handle.includes('s') ? 1 : -1) * 2 * vv) / H / s0); } }
          else { let s = s0 * q; if (Math.abs(s - 1) < 0.02 && !v.ctrlKey) s = 1; put('scale', clamp(s, 0.02, 20)); }
        }
      }); void centre;
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setLines({}); drag.end(label); }; addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  const down = (e: React.PointerEvent) => { if (e.button === 2) return; if (player.playing) { player.pause(); return; } const r = root.current!.getBoundingClientRect(), x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k; if (editing) (document.activeElement as HTMLElement)?.blur(); const own = sel.find((h) => inside(h.box, x, y)), top = hits.find((h) => inside(h.box, x, y, h.f.kind === 'title' ? 8 / k : 0) && !O.locked(p, h.f)); const hit = own && (!top || top.f.kind === own.f.kind || own.f.kind !== 'clip') ? own : top; if (!hit) return select([]); if (!selection.includes(hit.f.item.id)) select([hit.f.item.id]); begin(e, hit, 'move'); };
  const dbl = (e: React.MouseEvent) => { const r = root.current!.getBoundingClientRect(), x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k, hit = hits.find((h) => h.f.kind === 'title' && inside(h.box, x, y, 8 / k)); if (hit) { select([hit.f.item.id]); set({ editing: hit.f.item.id }); } };
  const st = (b: Box, pad = 0) => ({ left: b.cx * k, top: b.cy * k, width: b.w * k + pad * 2, height: b.h * k + pad * 2, transform: `translate(-50%,-50%) rotate(${b.rot}deg)` });
  return <div className="handles" ref={root} style={{ width: w, height: h }} onPointerDown={down} onDoubleClick={dbl} onContextMenu={(e) => { e.preventDefault(); const f = A.selected()[0]; if (f) openMenu(e.clientX, e.clientY, [{ label: 'Centre on the picture', run: () => edit('Centre', (d) => { const it = O.find(d, f.item.id)!.item, c = f.kind === 'title' || f.kind === 'graphic' ? 0.5 : 0; it.x = c; it.y = c; if (it.kf) { delete it.kf.x; delete it.kf.y; } }) }, { label: 'Duplicate', run: A.duplicate }, { label: 'Delete', danger: true, run: () => A.remove() }]); }}>
    {guides && <><div className="safe" style={{ inset: '5%' }} /><div className="safe" style={{ inset: '10%' }} />{[1, 2].map((i) => <div key={i} className="third" style={{ left: `${(i * 100) / 3}%`, top: 0, bottom: 0 }} />)}{[1, 2].map((i) => <div key={-i} className="third" style={{ top: `${(i * 100) / 3}%`, left: 0, right: 0 }} />)}</>}
    {lines.x !== undefined && <div className="gline" style={{ left: lines.x * k, top: 0, bottom: 0, width: 1 }} />}{lines.y !== undefined && <div className="gline" style={{ top: lines.y * k, left: 0, right: 0, height: 1 }} />}
    {!playing && !cropping && sel.map((x) => { const pad = x.f.kind === 'title' ? 7 : 0, ks: Handle[] = x.f.kind === 'title' ? ['nw', 'ne', 'sw', 'se', 'e', 'w'] : x.f.kind === 'graphic' && !['emoji'].includes(x.f.item.kind) ? ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] : ['nw', 'ne', 'sw', 'se']; return <div key={x.f.item.id} className={cx('hbox', x.f.kind)} style={st(x.box, pad)}>{ks.map((c) => <i key={c} className={c} onPointerDown={(e) => begin(e, x, c)} />)}<i className="rot" title="Turn" onPointerDown={(e) => begin(e, x, 'rot')} /></div>; })}
    {cropping && <CropEdit key={cropping} id={cropping} k={k} />}
    {ed && <TitleEdit key={ed.f.item.id} t={ed.f.item} box={ed.box} k={k} />}
  </div>;
}
/** The whole clip with the cut away parts darkened; the edges and corners can be dragged. */
function CropEdit({ id, k }: { id: string; k: number }) {
  const p = useStore((s) => s.project)!, f = O.find(p, id); useEffect(() => { player.uncrop = id; player.reload(); return () => { player.uncrop = null; player.reload(); }; }, [id]);
  const m = f && mediaOf(f.item.mediaId); if (!f || !m) return null; const s = Math.min(p.width / (m.width ?? 1), p.height / (m.height ?? 1)), W = (m.width ?? 1) * s * k, H = (m.height ?? 1) * s * k, c = f.item.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const grab = (e: React.PointerEvent, h: string) => { e.stopPropagation(); e.preventDefault(); const sx = e.clientX, sy = e.clientY, b = { ...c }; drag.begin(); const mv = (v: PointerEvent) => { const dx = (v.clientX - sx) / W, dy = (v.clientY - sy) / H, n = { ...b }; if (h === 'm') { const x = clamp(dx, -b.l, b.r), y = clamp(dy, -b.t, b.b); n.l = b.l + x; n.r = b.r - x; n.t = b.t + y; n.b = b.b - y; } if (h.includes('w')) n.l = clamp(b.l + dx, 0, 0.97 - b.r); if (h.includes('e')) n.r = clamp(b.r - dx, 0, 0.97 - b.l); if (h.includes('n')) n.t = clamp(b.t + dy, 0, 0.97 - b.b); if (h.includes('s')) n.b = clamp(b.b - dy, 0, 0.97 - b.t); for (const q of ['l', 't', 'r', 'b'] as const) if (n[q] < 0.004) n[q] = 0; drag.move((d) => { const it = O.find(d, id)!.item; if (n.l || n.r || n.t || n.b) it.crop = n; else delete it.crop; }); }, up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); drag.end('Crop'); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); };
  return <div className="cropper" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={() => set({ cropping: null })}><div className="whole" style={{ width: W, height: H }}><div className="hbox crop" style={{ left: c.l * W, top: c.t * H, width: (1 - c.l - c.r) * W, height: (1 - c.t - c.b) * H }} onPointerDown={(e) => grab(e, 'm')}>{['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'].map((h) => <i key={h} className={h} onPointerDown={(e) => grab(e, h)} />)}</div></div><Btn kind="main" onClick={() => set({ cropping: null })}>Done</Btn></div>;
}
function TitleEdit({ t, box, k }: { t: Title; box: Box; k: number }) {
  const ref = useRef<HTMLTextAreaElement>(null), first = useRef(t.text); useEffect(() => { ref.current!.focus(); ref.current!.select(); }, []);
  return <textarea ref={ref} className="tedit" value={t.text} aria-label="Title text" spellCheck={false} style={{ left: box.cx * k, top: box.cy * k + (box.h * k) / 2 + 16, textAlign: t.align ?? 'center' }} rows={Math.max(1, t.text.split('\n').length)} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => edit('Edit text', (p) => { p.titles.find((x) => x.id === t.id)!.text = e.target.value; }, `text:${t.id}`)} onBlur={() => { set({ editing: null }); if (!t.text.trim()) edit('Edit text', (p) => { p.titles.find((x) => x.id === t.id)!.text = first.current || 'Title'; }); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) e.currentTarget.blur(); }} />;
}

function useCanvas(pl: Player, W: number, H: number, reserve: number) {
  const [box, size] = useSize<HTMLDivElement>(), cv = useRef<HTMLCanvasElement>(null), k = Math.max(0.01, Math.min((size.w - 24) / W, (size.h - reserve) / H)), w = Math.max(16, Math.round(W * k)), h = Math.max(9, Math.round(H * k)), quality = useStore((s) => s.ui.quality);
  useLayoutEffect(() => { pl.attach(cv.current); return () => pl.attach(null); }, [pl]); useLayoutEffect(() => { pl.quality = quality; const d = Math.min(2, devicePixelRatio || 1); pl.view(w * d, h * d); }, [pl, w, h, quality, W, H]); return { box, cv, k, w, h };
}

export function Viewer() {
  const p = useStore((s) => s.project)!, loop = useStore((s) => s.ui.loop), vol = useStore((s) => s.ui.volume), guides = useStore((s) => s.ui.guides), quality = useStore((s) => s.ui.quality), media = useStore((s) => s.media), { box, cv, k, w, h } = useCanvas(player, p.width, p.height, 24), [playing, setPlaying] = useState(false), [busy, setBusy] = useState(false), full = useRef<HTMLDivElement>(null); useEffect(() => player.on((_t, on) => setPlaying(on)), []);
  const preparing = useMemo(() => [...p.clips, ...(p.overlays ?? [])].map((c) => media[c.mediaId]).find((m) => m && m.type === 'video' && m.proxy?.state !== 'ready' && !m.playable && m.proxy?.state !== 'failed'), [p, media]), empty = !O.projectDuration(p), fr = 1 / fpsOf();
  const still = async () => { setBusy(true); try { await ensureSaved(); const r = await fetch(`/api/projects/${projectId()}/frame?t=${player.time}`); if (!r.ok) throw new Error('The picture could not be made.'); A.download(await r.blob(), `${p.name} ${timecode(player.time, fpsOf()).replace(/:/g, '-')}.png`); toast('Picture saved in full size.', 'good'); } catch (e) { fail(e); } setBusy(false); };
  return <div className="viewer" ref={full}>
    <div className="stage" ref={box} onPointerDown={(e) => { if (e.target === e.currentTarget) select([]); }}>
      <div className="screen" style={{ width: w, height: h }}><canvas ref={cv} aria-label="Preview" style={{ width: w, height: h }} /><Handles k={k} w={w} h={h} />{empty && <div className="blank"><b>Nothing on the timeline yet</b><span>Import a video, or drop files anywhere in this window.</span><Btn kind="main" onClick={() => A.chooseFiles({ where: 'end', t: 0 })}>Import media</Btn></div>}{preparing && <div className="prep">Preparing “{preparing.name}” for playback, {Math.round((preparing.proxy?.progress ?? 0) * 100)}%</div>}</div>
    </div>
    <div className="transport"><Timecode pl={player} /><span className="space" />
      <Btn kind="quiet" title="Go to the start (Home)" onClick={() => player.seek(0)}><ChevronFirst size={17} /></Btn><Btn kind="quiet" title="One frame back (←)" onClick={() => { player.pause(); player.seek(player.time - fr); }}><StepBack size={15} /></Btn>
      <button className="play" title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'} onClick={() => player.toggle()}>{playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button>
      <Btn kind="quiet" title="One frame forward (→)" onClick={() => { player.pause(); player.seek(player.time + fr); }}><StepForward size={15} /></Btn><Btn kind="quiet" title="Go to the end (End)" onClick={() => player.seek(player.duration)}><ChevronLast size={17} /></Btn><Btn kind="quiet" title="Loop (⇧L)" on={loop} onClick={() => setUi({ loop: !loop })}><Repeat size={15} /></Btn>
      <span className="space" /><Meter /><Btn kind="quiet" title={vol ? 'Mute the preview' : 'Unmute the preview'} onClick={() => setUi({ volume: vol ? 0 : 1 })}>{vol ? <Volume2 size={15} /> : <VolumeX size={15} />}</Btn><span className="vol"><Slider label="Preview volume" value={vol} min={0} max={1} step={0.01} onChange={(v) => setUi({ volume: v })} /></span>
      <Btn kind="quiet" title="Guides and safe areas" on={guides} onClick={() => setUi({ guides: !guides })}><Grid3x3 size={15} /></Btn><Btn kind="quiet" title="Save this picture as PNG, for a thumbnail" disabled={busy || empty} onClick={() => void still()}><Camera size={15} /></Btn>
      <button className="chip" title="Preview quality" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.top - 110, [[1, 'Full'], [0.5, 'Half'], [0.25, 'Quarter']].map(([q, l]) => ({ label: `${l} quality`, on: quality === q, run: () => setUi({ quality: q as number }) }))); }}>{quality === 1 ? 'Full' : quality === 0.5 ? '1/2' : '1/4'}</button>
      <Btn kind="quiet" title="Full screen (⇧⌘F)" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void full.current?.requestFullscreen())}><Expand size={15} /></Btn></div>
  </div>;
}

/** Looks at one file and picks a part of it before it goes on the timeline. */
export let sourcePlayer: Player | null = null;
/** Puts the marked part of the open file on the timeline. */
export function sourcePut(place: A.Place) { const s = get().source, m = s && mediaOf(s.id); if (!m) return; sourcePlayer?.pause(); A.addMedia([m], place, m.type === 'image' ? undefined : { in: s.in, out: s.out }); set({ source: null }); }
export function SourceView() {
  const src = useStore((s) => s.source)!, m = useStore((s) => s.media[src.id]), pl = useMemo(() => new Player(), []), dur = m?.duration ?? 4, W = m?.width ?? 1280, H = m?.height ?? 720, bar = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), [playing, setPlaying] = useState(false);
  const doc = useMemo(() => { const k = Math.min(1, 1920 / Math.max(W, H)), ev = (v: number) => Math.max(16, Math.round((v * k) / 2) * 2), c = m && O.newClip(m, 0); return blank({ width: ev(W), height: ev(H), fps: get().project!.fps, clips: c && m.type !== 'audio' ? [c] : [], audio: c && m.type === 'audio' ? [c as any] : [] }); }, [m, W, H]), { box, cv, w, h } = useCanvas(pl, doc.width, doc.height, 24);
  useEffect(() => { sourcePlayer = pl; player.pause(); const off = pl.on((t, on) => { setPlaying(on); if (head.current) head.current.style.left = `${(t / dur) * 100}%`; }); return () => { off(); sourcePlayer = null; pl.destroy(); }; }, [pl, dur]); useEffect(() => { pl.load(doc, mediaOf); }, [doc, pl]);
  if (!m) return null; const put = sourcePut, mark = (k: 'in' | 'out') => { const t = pl.time; set({ source: k === 'in' ? { ...src, in: t, out: src.out > t + 0.04 ? src.out : dur } : { ...src, out: Math.max(t, 0.04), in: src.in < t - 0.04 ? src.in : 0 } }); };
  const go = (e: React.PointerEvent) => { const f = (x: number) => { const r = bar.current!.getBoundingClientRect(); pl.seek(clamp((x - r.left) / r.width, 0, 1) * dur); }; f(e.clientX); const mv = (v: PointerEvent) => f(v.clientX), up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); };
  return <div className="viewer source"><div className="srchead"><b>{m.name}</b><span>{m.width ? `${m.width} × ${m.height}` : 'Sound'}{m.fps ? ` · ${m.fps} fps` : ''}</span><Btn kind="quiet" title="Back to the timeline (Esc)" onClick={() => set({ source: null })}><X size={15} /></Btn></div>
    <div className="stage" ref={box}><div className="screen" style={{ width: w, height: h }}><canvas ref={cv} style={{ width: w, height: h }} />{m.type === 'audio' && <div className="blank"><b>♪</b><span>{m.name}</span></div>}</div></div>
    {m.type !== 'image' && <div className="srcbar" ref={bar} onPointerDown={go}><div className="part" style={{ left: `${(src.in / dur) * 100}%`, right: `${100 - (src.out / dur) * 100}%` }} /><div className="ph" ref={head} /></div>}
    <div className="transport"><Timecode pl={pl} /><span className="space" />{m.type !== 'image' && <><Btn title="Mark the start (I)" onClick={() => mark('in')}>Mark in</Btn><button className="play" aria-label="Play" onClick={() => pl.toggle()}>{playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button><Btn title="Mark the end (O)" onClick={() => mark('out')}>Mark out</Btn></>}<span className="space" />
      {m.type === 'audio' ? <Btn kind="main" onClick={() => put({ where: 'audio', t: player.time })}>Add at playhead</Btn> : <><Btn title="Insert at the playhead" onClick={() => put({ where: 'main', t: player.time, free: true })}><BetweenHorizontalStart size={15} /> Insert</Btn><Btn title="Put on the track above" onClick={() => put({ where: 'overlay', t: player.time })}><Layers size={15} /> On top</Btn><Btn kind="main" title="Add at the end (E)" onClick={() => put({ where: 'end', t: 0 })}><ListEnd size={15} /> Append</Btn></>}</div></div>;
}
export function sourceMark(k: 'in' | 'out') { const s = get().source, pl = sourcePlayer; if (!s || !pl) return; const dur = pl.duration, t = pl.time; set({ source: k === 'in' ? { ...s, in: t, out: s.out > t + 0.04 ? s.out : dur } : { ...s, out: Math.max(t, 0.04), in: s.in < t - 0.04 ? s.in : 0 } }); }
export type { Clip, Graphic };
