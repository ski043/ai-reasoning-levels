import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightToLine, Eye, EyeOff, Flag, Lock, LockOpen, Magnet, MousePointer2, Link2, Scissors, SquareSplitHorizontal, Trash2, Volume2, VolumeX, ZoomIn, ZoomOut, MoveHorizontal, Headphones, AudioLines, Maximize2 } from 'lucide-react';
import type { Clip, MediaInfo, Project } from '../../../shared/model.ts';
import { durOf, endOf, projectDuration, speedOf } from '../../../shared/model.ts';
import { TRANSITIONS } from '../../../shared/scene.ts';
import { graphicName } from '../presets.ts';
import * as O from '../ops.ts';
import * as A from '../actions.ts';
import { drag, edit, fpsOf, get, mediaOf, player, select, set, setUi, useStore } from '../store.ts';
import { Btn, cx, openMenu, short, Slider, timecode, useSize, type MenuItem } from './controls.tsx';

const HEAD = 132, H = { cap: 26, t: 30, v: 54, main: 76, a: 46 };
export interface Lane { key: string; kind: 'cap' | 't' | 'v' | 'main' | 'a'; n: number; y: number; h: number }

function lanesOf(p: Project, extra: { t?: number; v?: number; a?: number } = {}): { lanes: Lane[]; height: number } {
  const maxT = Math.max(-1, extra.t ?? -1, ...p.titles.map((t) => t.track ?? 0), ...(p.graphics ?? []).map((t) => t.track ?? 0)), maxV = Math.max(0, extra.v ?? 0, ...(p.overlays ?? []).map((t) => t.track ?? 1)), maxA = Math.max(0, extra.a ?? -1, ...p.audio.map((t) => t.track ?? 0));
  const out: Lane[] = []; let y = 26; const add = (key: string, kind: Lane['kind'], n: number, h: number) => { out.push({ key, kind, n, y, h }); y += h + 3; };
  if (p.captions?.items.length) add('cap', 'cap', 0, H.cap); for (let i = maxT; i >= 0; i--) add(`t${i}`, 't', i, H.t); for (let i = maxV; i >= 1; i--) add(`v${i}`, 'v', i, H.v); add('v0', 'main', 0, H.main); for (let i = 0; i <= maxA; i++) add(`a${i}`, 'a', i, H.a);
  return { lanes: out, height: y + 40 };
}

// ---------- pictures and waves inside the clips ----------
const sprites = new Map<string, HTMLImageElement>();
function sprite(url: string, done: () => void) { let i = sprites.get(url); if (!i) { i = new Image(); i.src = url; sprites.set(url, i); } if (!i.complete) i.addEventListener('load', done, { once: true }); return i.complete && i.naturalWidth ? i : null; }

const Film = memo(function Film({ c, m, w, h, x0, x1, zoom, kind }: { c: Clip; m: MediaInfo; w: number; h: number; x0: number; x1: number; zoom: number; kind: 'main' | 'v' | 'a' }) {
  const ref = useRef<HTMLCanvasElement>(null), [, again] = useState(0);
  const a = Math.max(0, Math.min(w, x0)), b = Math.max(a, Math.min(w, x1)), vw = Math.ceil(b - a);
  useEffect(() => {
    const cv = ref.current; if (!cv || vw < 1) return; let gone = false; const dpr = devicePixelRatio || 1; cv.width = Math.round(vw * dpr); cv.height = Math.round(h * dpr); const x = cv.getContext('2d')!; x.scale(dpr, dpr);
    const redo = () => { if (!gone) again((n) => n + 1); }, wave = m.hasAudio && !c.muted ? (kind === 'a' ? h : Math.round(h * 0.3)) : 0, pic = h - (kind === 'a' ? h : wave), sp = speedOf(c), srcAt = (px: number) => { const t = (px / zoom) * sp; return c.reverse ? c.out - t : c.in + t; };
    if (pic > 0) {
      if (m.type === 'image') { const i = sprite(`/api/media/${m.id}/poster`, redo); if (i) { const iw = (pic * i.naturalWidth) / i.naturalHeight; for (let k = Math.floor(a / iw); k * iw < b; k++) x.drawImage(i, k * iw - a, 0, iw, pic); } }
      else if (m.thumbs) { const t = m.thumbs, i = sprite(`/api/media/${m.id}/thumbs?r=${t.rev}`, redo), tw = (pic * t.w) / t.h; if (i) for (let k = Math.floor(a / tw); k * tw < b; k++) { const n = Math.max(0, Math.min(t.count - 1, Math.floor(srcAt(Math.min(w, (k + 0.5) * tw)) / t.interval))); x.drawImage(i, (n % t.cols) * t.w, Math.floor(n / t.cols) * t.h, t.w, t.h, k * tw - a, 0, tw + 0.5, pic); } }
      else { const i = sprite(`/api/media/${m.id}/poster`, redo); if (i) { const iw = (pic * i.naturalWidth) / i.naturalHeight; for (let k = Math.floor(a / iw); k * iw < b; k++) x.drawImage(i, k * iw - a, 0, iw, pic); } }
    }
    if (wave > 0) {
      if (pic > 0) { x.fillStyle = 'rgba(20,34,36,.92)'; x.fillRect(0, pic, vw, wave); }
      void A.peaks(m.id).then((d) => {
        if (gone) return; const mid = kind === 'a' ? wave / 2 + 5 : pic + wave - 2, amp = kind === 'a' ? wave / 2 - 9 : wave - 4, n = d.length / 2, dur = durOf(c);
        for (const [ch, col] of [[0, kind === 'a' ? 'rgba(214,236,196,.5)' : 'rgba(170,210,214,.5)'], [1, kind === 'a' ? '#e3f3d4' : '#c4e2e5']] as const) {
          x.fillStyle = col; x.beginPath();
          for (let px = 0; px < vw; px++) {
            const s0 = srcAt(a + px), s1 = srcAt(a + px + 1); let i0 = Math.floor(Math.min(s0, s1) * 100), i1 = Math.max(i0 + 1, Math.ceil(Math.max(s0, s1) * 100)), v = 0; for (let i = Math.max(0, i0); i < Math.min(n, i1); i++) v = Math.max(v, d[i * 2 + ch]);
            const t = (a + px) / zoom, fade = (c.fadeIn > 0 ? Math.min(1, t / c.fadeIn) : 1) * (c.fadeOut > 0 ? Math.min(1, (dur - t) / c.fadeOut) : 1), y = Math.min(1, (v / 255) ** 1.4 * c.volume * fade) * amp;
            if (kind === 'a') x.rect(px, mid - y, 1, Math.max(1, y * 2)); else x.rect(px, mid - y, 1, y + 1);
          } x.fill();
        }
      }).catch(() => {});
    }
    return () => { gone = true; };
  });
  return <canvas ref={ref} className="film" style={{ left: a, width: vw, height: h }} />;
}, (p, n) => p.c === n.c && p.m === n.m && p.w === n.w && p.x0 === n.x0 && p.x1 === n.x1 && p.zoom === n.zoom && p.h === n.h);

type Grab = 'move' | 'l' | 'r' | 'fl' | 'fr' | 'roll' | 'slip' | 'tl' | 'tr';

const ItemView = memo(function ItemView({ f, lane, zoom, sel, x0, x1, onGrab, floating }: { f: O.Found; lane: Lane; zoom: number; sel: boolean; x0: number; x1: number; onGrab: (e: React.PointerEvent, id: string, g: Grab) => void; floating?: boolean }) {
  const it = f.item, w = Math.max(3, O.itemDur(f) * zoom), left = it.start * zoom, m: MediaInfo | undefined = O.isMedia(f.kind) ? mediaOf(it.mediaId) : undefined, h = lane.h;
  const name = it.label ?? m?.name ?? it.text ?? it.kind, kf = it.kf ? [...new Set(Object.values(it.kf as Record<string, { t: number }[]>).flat().map((k) => Math.round(k.t * 1000)))] : [], state = m?.proxy?.state, wait = m && state !== 'ready' && state !== 'none' && !m.playable;
  return <div className={cx('item', f.kind, sel && 'sel', it.hidden && 'off', it.muted && f.kind === 'audio' && 'off', floating && 'floating')} data-id={it.id} style={{ transform: `translate(${left}px,${lane.y}px)`, width: w, height: h }} title={w < 60 ? name : undefined}
    onPointerDown={(e) => onGrab(e, it.id, 'move')}>
    {m && <Film c={it} m={m} w={w} h={h} x0={x0 - left} x1={x1 - left} zoom={zoom} kind={f.kind === 'clip' ? 'main' : f.kind === 'overlay' ? 'v' : 'a'} />}
    {!m && O.isMedia(f.kind) && <div className="lost">Media is missing</div>}
    {w > 26 && <div className="name"><span style={{ left: Math.max(6, x0 - left + 210) }}>{f.kind === 'graphic' ? (it.kind === 'emoji' ? it.text : graphicName(it)) : name}{it.speed && it.speed !== 1 ? <em>{+it.speed.toFixed(2)}×</em> : null}{it.reverse ? <em>◀</em> : null}{wait ? <em>preparing {Math.round((m!.proxy!.progress ?? 0) * 100)}%</em> : null}{state === 'failed' ? <em>no preview</em> : null}</span></div>}
    {O.isMedia(f.kind) && (it.fadeIn > 0 || it.fadeOut > 0) && <svg className="fades" width={w} height={h} preserveAspectRatio="none"><path d={`M0 0H${it.fadeIn * zoom}L0 ${h}Z`} /><path d={`M${w} 0H${w - it.fadeOut * zoom}L${w} ${h}Z`} /></svg>}
    {kf.length > 0 && <div className="kfs">{kf.map((k) => <i key={k} style={{ left: (k / 1000) * zoom }} />)}</div>}
    <div className="edge l" onPointerDown={(e) => onGrab(e, it.id, 'l')} /><div className="edge r" onPointerDown={(e) => onGrab(e, it.id, 'r')} />
    {O.isMedia(f.kind) && w > 46 && <><div className="fade l" style={{ left: Math.min(w - 12, it.fadeIn * zoom) }} title="Drag to fade in" onPointerDown={(e) => onGrab(e, it.id, 'fl')} /><div className="fade r" style={{ right: Math.min(w - 12, it.fadeOut * zoom) }} title="Drag to fade out" onPointerDown={(e) => onGrab(e, it.id, 'fr')} /></>}
  </div>;
});

function Ruler({ zoom, left, width, fps, marks, range, onDown }: { zoom: number; left: number; width: number; fps: number; marks: Project['markers']; range: [number, number] | null; onDown: (e: React.PointerEvent) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current!; const dpr = devicePixelRatio || 1; c.width = width * dpr; c.height = 24 * dpr; const x = c.getContext('2d')!; x.scale(dpr, dpr); x.font = '10px "JetBrains Mono", monospace'; x.textBaseline = 'middle';
    const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600], big = steps.find((s) => s * zoom >= 74) ?? 7200, small = steps.filter((s) => s < big && s * zoom >= 7 && Math.abs(big / s - Math.round(big / s)) < 1e-6)[0] ?? big;
    for (let i = Math.floor(left / zoom / small); i * small * zoom < left + width; i++) { const t = i * small, px = Math.round(t * zoom - left) + 0.5, main = Math.abs(t / big - Math.round(t / big)) < 1e-6; x.strokeStyle = main ? '#6e6859' : '#3f3c34'; x.beginPath(); x.moveTo(px, main ? 13 : 18); x.lineTo(px, 24); x.stroke(); if (main && t >= 0) { x.fillStyle = '#a49d8d'; x.fillText(timecode(t, fps, big < 1), px + 4, 9); } }
  }, [zoom, left, width, fps]);
  return <div className="ruler" style={{ width: '100%' }} onPointerDown={onDown}><canvas ref={ref} style={{ width, height: 24, transform: `translateX(${left}px)` }} />{range && <div className="range" style={{ left: range[0] * zoom, width: (range[1] - range[0]) * zoom }} />}{marks?.map((m) => <Mark key={m.id} m={m} zoom={zoom} />)}</div>;
}
function Mark({ m, zoom }: { m: NonNullable<Project['markers']>[0]; zoom: number }) {
  const rename = () => set({ editing: `marker:${m.id}` }), editing = useStore((s) => s.editing === `marker:${m.id}`);
  return <div className="mark" style={{ transform: `translateX(${m.t * zoom}px)`, color: m.color }} title={m.name} onPointerDown={(e) => { e.stopPropagation(); if (e.button) return; const x = e.clientX, t = m.t; let moved = false; drag.begin(); const mv = (v: PointerEvent) => { if (Math.abs(v.clientX - x) > 3) moved = true; if (moved) drag.move((p) => { p.markers!.find((k) => k.id === m.id)!.t = O.q(p, t + (v.clientX - x) / zoom); }); }, up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); drag.end('Move marker'); if (!moved) player.seek(t); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); }}
    onDoubleClick={rename} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu(e.clientX, e.clientY, [{ label: 'Rename', run: rename }, ...(['#f2c230', '#ff5a3c', '#7fb069', '#6fa8b5', '#b08bd0'].map((c, i) => ({ label: ['Yellow', 'Red', 'Green', 'Blue', 'Purple'][i], on: m.color === c, run: () => edit('Marker color', (p) => { p.markers!.find((k) => k.id === m.id)!.color = c; }) }))), { line: true }, { label: 'Delete marker', danger: true, run: () => edit('Delete marker', (p) => { p.markers = p.markers!.filter((k) => k.id !== m.id); }) }]); }}>
    <Flag size={11} fill="currentColor" />{editing ? <input autoFocus defaultValue={m.name} onPointerDown={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = m.name; e.currentTarget.blur(); } }} onBlur={(e) => { const v = e.target.value.trim(); set({ editing: null }); if (v && v !== m.name) edit('Rename marker', (p) => { p.markers!.find((k) => k.id === m.id)!.name = v; }); }} /> : <span>{m.name}</span>}</div>;
}

function Heads({ lanes, p, top }: { lanes: Lane[]; p: Project; top: number }) {
  const flip = (k: string, f: 'muted' | 'hidden' | 'locked' | 'solo') => edit(`Track ${f}`, (d) => { const t = ((d.tracks ??= {})[k] ??= {}); if (t[f]) delete t[f]; else t[f] = true; });
  return <div className="heads" style={{ width: HEAD }}><div style={{ transform: `translateY(${-top}px)` }}>{lanes.map((l) => {
    const t = p.tracks?.[l.key] ?? {}, name = l.kind === 'cap' ? 'Captions' : l.kind === 't' ? `Titles ${l.n + 1}` : l.kind === 'v' ? `Video ${l.n + 1}` : l.kind === 'main' ? 'Main' : `Audio ${l.n + 1}`, sound = l.kind === 'v' || l.kind === 'main' || l.kind === 'a';
    return <div key={l.key} className={cx('head', l.kind)} style={{ top: l.y, height: l.h }}><b>{name}</b><span>
      {l.kind !== 'a' && <button className={cx(t.hidden && 'act')} title={t.hidden ? 'Show track' : 'Hide track'} onClick={() => flip(l.key, 'hidden')}>{t.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>}
      {sound && <button className={cx(t.muted && 'act')} title={t.muted ? 'Unmute track' : 'Mute track'} onClick={() => flip(l.key, 'muted')}>{t.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}</button>}
      {sound && <button className={cx(t.solo && 'act')} title="Listen to this track only" onClick={() => flip(l.key, 'solo')}><Headphones size={13} /></button>}
      <button className={cx(t.locked && 'act')} title={t.locked ? 'Unlock track' : 'Lock track'} onClick={() => flip(l.key, 'locked')}>{t.locked ? <Lock size={12} /> : <LockOpen size={12} />}</button></span></div>;
  })}</div></div>;
}

export const DND = 'application/x-offcut'; export let dragging: { media?: string[]; transition?: string } | null = null; export const setDragging = (d: typeof dragging) => { dragging = d; };

function itemMenu(id: string | null): MenuItem[] {
  const fs = A.selected(), one = fs[0], ui = get().ui, media = fs.some((f) => O.isMedia(f.kind)), vis = fs.some((f) => f.kind === 'clip' || f.kind === 'overlay'), p = get().project!;
  if (!id) return [{ label: 'Paste', keys: '⌘V', run: A.paste }, { label: 'Add marker', keys: 'M', run: () => A.addMarker() }, { label: 'Add title', run: () => A.addTitle() }, { line: true }, { label: 'Close all gaps', off: !p.clips.length, run: () => edit('Close gaps', (d) => O.closeGaps(d, ui.attached)) }, { label: 'Select all', keys: '⌘A', run: A.selectAll }];
  return [{ label: 'Split at playhead', keys: 'S', run: () => A.splitAtPlayhead() }, { label: 'Cut', keys: '⌘X', run: A.cut }, { label: 'Copy', keys: '⌘C', run: () => A.copy() }, { label: 'Duplicate', keys: '⌘D', run: A.duplicate }, { label: 'Paste attributes', keys: '⇧⌘V', run: A.pasteAttributes }, { line: true },
    ...(vis ? [{ label: 'Detach audio', off: !fs.some((f) => mediaOf(f.item.mediaId)?.hasAudio && !f.item.muted), run: A.detachAudio }, { label: 'Freeze frame', keys: '⇧F', run: () => void A.freezeFrame() }, { label: one.item.hidden ? 'Show clip' : 'Hide clip', keys: 'V', run: toggleHidden }] : []),
    ...(one.kind === 'clip' ? [{ label: 'Lift to upper track', run: () => lift(fs.map((f) => f.item.id)) }, { label: 'Add transition', keys: '⇧T', run: () => void A.toggleTransition() }] : []), ...(one.kind === 'overlay' ? [{ label: 'Move to main track', run: () => sink(fs.map((f) => f.item.id)) }] : []),
    ...(media ? [{ label: 'Remove silences', run: () => void A.removeSilence() }, { label: 'Match loudness', run: () => A.matchLoudness() }, { label: 'Reverse', run: () => edit('Reverse', (d) => { for (const f of fs) { const x = O.find(d, f.item.id)!.item; if (O.isMedia(f.kind)) { if (x.reverse) delete x.reverse; else x.reverse = true; } } }) }] : []), { line: true }, { label: 'Delete', keys: '⌫', danger: true, run: () => A.remove() }, ...(one.kind === 'clip' ? [{ label: 'Delete and leave a gap', keys: '⇧⌫', danger: true, run: () => A.remove(true) }] : [])];
}
export function toggleHidden() { const { selection } = get(); edit('Show or hide', (p) => { for (const i of selection) { const x = O.find(p, i)?.item; if (x) { if (x.hidden || x.muted === true && !('hidden' in x) && O.find(p, i)!.kind === 'audio') { delete x.hidden; if (O.find(p, i)!.kind === 'audio') delete x.muted; } else if (O.find(p, i)!.kind === 'audio') x.muted = true; else x.hidden = true; } } }); }
function lift(ids: string[]) { const { attached, magnetic } = get().ui; edit('Lift clip', (p) => { const cs = p.clips.filter((c) => ids.includes(c.id)).map((c) => ({ ...c })); O.removeItems(p, ids, magnetic, attached); for (const c of cs) { delete c.transition; c.track = O.freeOverlayTrack(p, c.start, endOf(c)); (p.overlays ??= []).push(c); } }); }
function sink(ids: string[]) { edit('Move to main track', (p) => { const cs = (p.overlays ?? []).filter((c) => ids.includes(c.id)).map((c) => ({ ...c })); for (const c of cs) { O.removeId(p, c.id); delete c.track; O.insertMain(p, [c], O.insertPoint(p, c.start), get().ui.attached); } }); }

export function Timeline() {
  const p = useStore((s) => s.project)!, selection = useStore((s) => s.selection), ui = useStore((s) => s.ui), media = useStore((s) => s.media), range = useStore((s) => s.range), trans = useStore((s) => s.transition), { zoom } = ui;
  const scroll = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), skimRef = useRef<HTMLDivElement>(null), [box, size] = useSize<HTMLDivElement>(); const [view, setView] = useState({ x: 0, y: 0 }), [hint, setHint] = useState<{ x: number; y: number; text: string } | null>(null), [snapX, setSnapX] = useState<number | null>(null), [insert, setInsert] = useState<number | null>(null), [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null), [float, setFloat] = useState<{ ids: string[]; dx: number; dy: number } | null>(null), [extra, setExtra] = useState<{ t?: number; v?: number; a?: number }>({}), [over, setOver] = useState<{ t: number; lane: string } | null>(null);
  const { lanes, height } = useMemo(() => lanesOf(p, extra), [p, extra]), dur = projectDuration(p), fps = fpsOf(), W = Math.max(0, size.w - HEAD), content = Math.max(W, (dur + 5) * zoom + W * 0.4), sel = useMemo(() => new Set(selection), [selection]);
  const qx = Math.floor(view.x / 300) * 300, x0 = qx - 300, x1 = qx + W + 600, laneOf = useCallback((k: string) => lanes.find((l) => l.key === k), [lanes]);

  // The playhead moves without React.
  const place = useCallback(() => { const el = head.current; if (el) el.style.transform = `translateX(${player.time * get().ui.zoom}px)`; }, []);
  useLayoutEffect(place, [zoom, place, p]);
  useEffect(() => player.on((t, playing) => { place(); const s = scroll.current; if (!s || !playing) return; const x = t * get().ui.zoom - s.scrollLeft, w = s.clientWidth; if (x > w * 0.92 || x < 0) s.scrollLeft = Math.max(0, t * get().ui.zoom - w * 0.12); }), [place]);

  const zoomTo = useCallback((z: number, anchorX?: number) => { const s = scroll.current!, old = get().ui.zoom, maxZ = fpsOf() * 26; z = Math.max(0.5, Math.min(maxZ, z)); const ph = player.time * old - s.scrollLeft, ax = anchorX ?? (ph >= 0 && ph <= s.clientWidth ? ph : s.clientWidth / 2), t = (s.scrollLeft + ax) / old; setUi({ zoom: z }); requestAnimationFrame(() => { s.scrollLeft = Math.max(0, t * z - ax); }); }, []);
  const fit = useCallback(() => { const s = scroll.current!; const d = projectDuration(get().project!) || 10; setUi({ zoom: Math.max(0.5, Math.min(400, (s.clientWidth - 40) / d)) }); requestAnimationFrame(() => { s.scrollLeft = 0; }); }, []);
  useEffect(() => { const f = (e: Event) => { const d = (e as CustomEvent).detail; if (d === 'fit') fit(); else if (d === 'in') zoomTo(get().ui.zoom * 1.35); else if (d === 'out') zoomTo(get().ui.zoom / 1.35); else if (d === 'show') { const s = scroll.current!, x = player.time * get().ui.zoom; if (x < s.scrollLeft || x > s.scrollLeft + s.clientWidth - 30) s.scrollLeft = Math.max(0, x - s.clientWidth * 0.3); } }; addEventListener('offcut:timeline', f); return () => removeEventListener('offcut:timeline', f); }, [fit, zoomTo]);
  useEffect(() => { const s = scroll.current!; const w = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(get().ui.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.006)), e.clientX - s.getBoundingClientRect().left); } else if (e.shiftKey && !e.deltaX) { e.preventDefault(); s.scrollLeft += e.deltaY; } }; s.addEventListener('wheel', w, { passive: false }); return () => s.removeEventListener('wheel', w); }, [zoomTo]);

  const timeAt = (cx: number) => { const s = scroll.current!; return Math.max(0, (cx - s.getBoundingClientRect().left + s.scrollLeft) / get().ui.zoom); }, yAt = (cy: number) => { const s = scroll.current!; return cy - s.getBoundingClientRect().top + s.scrollTop; };
  /** Pointer drag with scrolling at the borders. */
  const track = (e: React.PointerEvent, move: (v: { x: number; y: number; e: PointerEvent | React.PointerEvent }) => void, up: (moved: boolean) => void) => {
    const s = scroll.current!, sx = e.clientX, sy = e.clientY, sl = s.scrollLeft; let last: PointerEvent | React.PointerEvent = e, moved = false, raf = 0;
    const fire = () => { if (!moved && Math.hypot(last.clientX - sx, last.clientY - sy) < 3) return; moved = true; move({ x: last.clientX - sx + s.scrollLeft - sl, y: last.clientY - sy, e: last }); };
    const edge = () => { raf = requestAnimationFrame(edge); if (!moved) return; const r = s.getBoundingClientRect(), d = last.clientX < r.left + 24 ? last.clientX - r.left - 24 : last.clientX > r.right - 24 ? last.clientX - r.right + 24 : 0; if (d) { s.scrollLeft += Math.max(-24, Math.min(24, d * 0.5)); fire(); } }; raf = requestAnimationFrame(edge);
    const mv = (v: PointerEvent) => { last = v; fire(); }, done = () => { cancelAnimationFrame(raf); removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', esc, true); setHint(null); setSnapX(null); }, end = () => { done(); up(moved); }, esc = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); done(); drag.cancel(); setFloat(null); setInsert(null); setExtra({}); } };
    addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('keydown', esc, true);
  };
  /** Pulls one of the given times to the nearest snap point; returns the correction. */
  const snapping = (times: number[], pts: number[], off: boolean): number => { if (!get().ui.snap || off) { setSnapX(null); return 0; } let best = 8 / get().ui.zoom, d = 0, at: number | null = null; for (const t of times) for (const s of pts) if (Math.abs(s - t) < best) { best = Math.abs(s - t); d = s - t; at = s; } setSnapX(at); return d; };

  const scrub = (e: React.PointerEvent) => { if (e.button) return; const go = (cx: number, off: boolean) => { let t = timeAt(cx); if (off) { const pts = O.snapPoints(get().project!, new Set(), -1); const k = pts.find((s) => Math.abs(s - t) < 6 / get().ui.zoom); if (k !== undefined) t = k; } player.seek(O.q(get().project!, t)); }; if (player.playing) player.pause(); go(e.clientX, e.shiftKey); const s = scroll.current!; track(e, (v) => go(v.e.clientX, v.e.shiftKey), () => {}); void s; };

  const onGrab = useCallback((e: React.PointerEvent, id: string, g: Grab) => {
    if (e.button === 1) return; e.stopPropagation(); const st = get(), proj = st.project!, f = O.find(proj, id); if (!f) return; const tool = st.ui.tool, meta = e.metaKey || e.ctrlKey;
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (tool === 'blade' && e.button === 0) { const t = timeAt(e.clientX), d = snapping([t], [player.time], e.altKey); setSnapX(null); edit('Split', (d2) => { O.splitItem(d2, id, t + d); }); return; }
    if (g === 'move') { if (e.shiftKey && st.selection.length && e.button === 0) { const sib = O.allItems(proj).filter((x) => O.trackKey(x) === O.trackKey(f)).sort((a, b) => a.item.start - b.item.start), i = sib.findIndex((x) => x.item.id === id), j = sib.findIndex((x) => st.selection.includes(x.item.id)); if (j >= 0) { select([...new Set([...st.selection, ...sib.slice(Math.min(i, j), Math.max(i, j) + 1).map((x) => x.item.id)])]); return; } } if (meta && e.button === 0) { select(st.selection.includes(id) ? st.selection.filter((x) => x !== id) : [...st.selection, id]); return; } }
    if (!st.selection.includes(id)) select([id]); else if (st.transition) set({ transition: null });
    if (e.button === 2 || O.locked(proj, f)) return; const { magnetic, attached } = st.ui, it = f.item, start = it.start, end = O.itemEnd(f), tcp = (t: number) => timecode(Math.abs(t), fpsOf());
    const tell = (v: PointerEvent | React.PointerEvent, text: string) => { const r = box.current!.getBoundingClientRect(); setHint({ x: v.clientX - r.left + 12, y: v.clientY - r.top - 30, text }); };

    if (g === 'fl' || g === 'fr') { drag.begin(); track(e, ({ x, e: v }) => { const d = (g === 'fl' ? x : -x) / get().ui.zoom, k = g === 'fl' ? 'fadeIn' : 'fadeOut', val = Math.max(0, Math.min(O.itemDur(f), it[k] + d)); drag.move((p) => { const c = O.find(p, id)!.item; c[k] = val < 0.02 ? 0 : val; }); tell(v, `Fade ${val.toFixed(2)}s`); }, () => drag.end('Fade')); return; }
    if (g === 'l' || g === 'r') {
      const cs = [...proj.clips].sort((a, b) => a.start - b.start), i = cs.findIndex((c) => c.id === id), nb = f.kind === 'clip' ? (g === 'l' ? cs[i - 1] : cs[i + 1]) : undefined, joined = nb && Math.abs(g === 'l' ? endOf(nb) - start : nb.start - end) < 0.01, roll = joined && (tool === 'trim' || e.altKey), pts = O.snapPoints(proj, new Set(st.selection), player.time), from = g === 'l' ? start : end; drag.begin();
      track(e, ({ x, e: v }) => { let d = x / get().ui.zoom; d += snapping([from + d], pts, v.ctrlKey || v.metaKey); let real = d; if (roll) drag.move((p) => O.rollCut(p, g === 'l' ? nb!.id : id, g === 'l' ? id : nb!.id, d, mediaOf)); else drag.move((p) => { real = O.trimEdge(p, id, g, d, mediaOf, magnetic, attached); }); const now = O.find(get().project!, id)!; tell(v, `${roll ? 'Roll ' : ''}${real < 0 ? '−' : '+'}${tcp(real)}   ${tcp(O.itemDur(now))}`); player.peek(g === 'l' ? now.item.start : Math.max(0, O.itemEnd(now) - 1 / fpsOf())); }, () => { player.peek(null); drag.end(roll ? 'Roll edit' : 'Trim'); }); return;
    }
    if (tool === 'trim' && O.isMedia(f.kind)) { drag.begin(); track(e, ({ x, e: v }) => { const d = x / get().ui.zoom; drag.move((p) => O.slip(p, id, d, mediaOf)); tell(v, `Slip ${d < 0 ? '−' : '+'}${tcp(d)}`); player.peek(O.find(get().project!, id)!.item.start); }, () => { player.peek(null); drag.end('Slip'); }); return; }

    // ----- moving -----
    let ids = get().selection.filter((x) => { const y = O.find(proj, x); return y && !O.locked(proj, y); }); const copyDrag = e.altKey; let begun = false, plan: ((d: Project) => void) | null = null;
    const fs = () => ids.map((x) => O.find(drag.base!, x)!), kinds = new Set(ids.map((x) => O.find(proj, x)!.kind)), onlyMain = kinds.size === 1 && kinds.has('clip'), pts = O.snapPoints(proj, new Set(copyDrag ? [] : ids), player.time), y0 = yAt(e.clientY), base = lanesOf(proj).lanes;
    track(e, ({ x, y, e: v }) => {
      if (!begun) { begun = true; if (copyDrag) { const l = O.copyItems(proj, ids), t0 = Math.min(...ids.map((i) => O.find(proj, i)!.item.start)); drag.begin(); let nu: string[] = []; if (!onlyMain) { drag.rebase((p) => { nu = O.pasteItems(p, l, t0, { magnetic, attached }); }); ids = nu; } set({ selection: ids }); } else drag.begin(); }
      const z = get().ui.zoom; let d = x / z; const list = fs(), first = Math.min(...list.map((k) => k.item.start)), last = Math.max(...list.map(O.itemEnd)); const cy = y0 + y, lane = base.find((l) => cy >= l.y && cy < l.y + l.h + 3) ?? (cy < base[0].y ? base[0] : base.at(-1)!), cur = O.find(drag.base!, id) ?? list[0], isVis = [...kinds].every((k) => k === 'clip' || k === 'overlay');
      const toMain = lane.kind === 'main' && isVis, reorder = toMain && (magnetic || !onlyMain);
      if (reorder) { // the storyline makes room at the nearest cut
        const at = timeAt(v.clientX), rest = copyDrag && onlyMain ? [] : ids; setFloat({ ids, dx: x, dy: y }); const ins = O.insertPoint(drag.base!, at, rest); setInsert(ins); setSnapX(null); drag.move(() => {});
        plan = (p) => { const mine = p.clips.filter((c) => ids.includes(c.id)); if (copyDrag && onlyMain) { const cp = mine.map((c) => ({ ...JSON.parse(JSON.stringify(c)), id: O.uid('c') })); O.insertMain(p, cp, ins, attached); return; } const up = (p.overlays ?? []).filter((c) => ids.includes(c.id)).map((c) => { const n = { ...c }; delete n.track; return n; }); for (const c of up) O.removeId(p, c.id); if (up.length) O.insertMain(p, up, ins, attached); else O.reorderMain(p, ids, ins, attached); }; return;
      }
      setInsert(null); d = Math.max(d, -first); d += snapping([first + d, last + d], pts, v.ctrlKey || v.metaKey); d = O.q(drag.base!, Math.max(0, first + d)) - first; const dn = lane.kind === ({ clip: 'v', overlay: 'v', audio: 'a', title: 't', graphic: 't', caption: 'cap' } as any)[cur.kind] ? lane.n - (cur.kind === 'clip' ? lane.n : (cur.item.track ?? (cur.kind === 'overlay' ? 1 : 0))) : 0;
      const top = base[0], above = cy < (base.find((l) => l.kind === (cur.kind === 'title' || cur.kind === 'graphic' ? 't' : cur.kind === 'audio' ? 'a' : 'v')) ?? top).y - 4, below = cur.kind === 'audio' && cy > base.at(-1)!.y + base.at(-1)!.h + 4, up = cur.kind === 'title' || cur.kind === 'graphic' ? Math.max(0, ...proj.titles.map((t) => t.track ?? 0), ...(proj.graphics ?? []).map((t) => t.track ?? 0)) + 1 : Math.max(0, ...(proj.overlays ?? []).map((t) => t.track ?? 1)) + 1, step = below ? Math.max(0, ...proj.audio.map((a) => a.track ?? 0)) + 1 - (cur.item.track ?? 0) : above && cur.kind !== 'audio' && cur.kind !== 'caption' && cur.kind !== 'clip' ? up - (cur.item.track ?? (cur.kind === 'overlay' ? 1 : 0)) : dn;
      const liftMain = onlyMain && magnetic; if (liftMain) { setFloat({ ids, dx: x, dy: y }); const t = lane.kind === 'v' ? lane.n : above || cy < base.find((l) => l.kind === 'main')!.y ? up : 0; if (cy > base.find((l) => l.kind === 'main')!.y) { plan = null; return; } plan = (p) => { const cs = p.clips.filter((c) => ids.includes(c.id)).map((c) => ({ ...c })); O.removeItems(p, ids, true, false); for (const c of cs) { c.start += d; delete c.transition; c.track = O.freeOverlayTrack(p, c.start, endOf(c), Math.max(1, t)); (p.overlays ??= []).push(c); } }; drag.move(() => {}); return; }
      setFloat(null); plan = null; if (step) setExtra(cur.kind === 'audio' ? { a: (cur.item.track ?? 0) + step } : cur.kind === 'overlay' ? { v: (cur.item.track ?? 1) + step } : { t: (cur.item.track ?? 0) + step });
      drag.move((p) => { for (const k of ids) { const o = O.find(p, k); if (!o) continue; o.item.start += d; if ('end' in o.item) o.item.end += d; if (o.kind === 'overlay') o.item.track = Math.max(1, (o.item.track ?? 1) + step); else if (o.kind === 'audio' || o.kind === 'title' || o.kind === 'graphic') o.item.track = Math.max(0, (o.item.track ?? 0) + step); } }); tell(v, tcp(first + d));
    }, (moved) => { setFloat(null); setInsert(null); setExtra({}); if (!begun) { if (!moved && e.detail < 2 && get().selection.length > 1 && !meta && !e.shiftKey) select([id]); return; } if (plan) drag.move(plan); drag.end(copyDrag ? 'Duplicate' : 'Move'); });
  }, []);

  const onBack = (e: React.PointerEvent) => {
    if (e.button === 2) { select([]); return; } if (e.button) return; (document.activeElement as HTMLElement | null)?.blur?.(); const bx = scroll.current!.getBoundingClientRect(), ax = e.clientX - bx.left + scroll.current!.scrollLeft, ay = yAt(e.clientY), keep = e.shiftKey || e.metaKey ? get().selection : []; let live = false;
    track(e, ({ e: v }) => { live = true; const cxp = v.clientX - bx.left + scroll.current!.scrollLeft, cyp = yAt(v.clientY), r = { x: Math.min(ax, cxp), y: Math.min(ay, cyp), w: Math.abs(cxp - ax), h: Math.abs(cyp - ay) }; setMarquee(r); const z = get().ui.zoom, pr = get().project!, ls = lanesOf(pr).lanes; select([...new Set([...keep, ...O.allItems(pr).filter((f) => { const l = ls.find((k) => k.key === O.trackKey(f)); return l && f.item.start * z < r.x + r.w && O.itemEnd(f) * z > r.x && l.y < r.y + r.h && l.y + l.h > r.y; }).map((f) => f.item.id)])]); }, () => { setMarquee(null); if (!live) { select(keep); player.seek(O.q(get().project!, timeAt(e.clientX))); } });
  };

  const dropAt = (e: React.DragEvent): { place: A.Place; lane: string } => { const t = timeAt(e.clientX), y = yAt(e.clientY), l = lanes.find((k) => y >= k.y && y < k.y + k.h + 3), main = lanes.find((k) => k.kind === 'main')!; if (l?.kind === 'a' || y > main.y + main.h) return { place: { where: 'audio', t, track: l?.n ?? 0 }, lane: l?.key ?? 'a0' }; if (l?.kind === 'main') return { place: { where: 'main', t, free: true }, lane: 'v0' }; return p.clips.length ? { place: { where: 'overlay', t, track: l?.kind === 'v' ? l.n : 1 }, lane: l?.kind === 'v' ? l.key : 'v1' } : { place: { where: 'main', t: 0 }, lane: 'v0' }; };
  const onDragOver = (e: React.DragEvent) => { const ok = e.dataTransfer.types.includes('Files') || dragging; if (!ok) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; if (dragging?.transition) { setInsert(O.insertPoint(p, timeAt(e.clientX))); return; } const d = dropAt(e); setInsert(d.place.where === 'main' ? (ui.magnetic ? O.insertPoint(p, d.place.t) : O.q(p, d.place.t)) : null); setOver(d.place.where === 'main' ? null : { t: d.place.t, lane: d.lane }); };
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setInsert(null); setOver(null); const d = dropAt(e); if (e.dataTransfer.files.length) { void A.importFiles(e.dataTransfer.files, d.place); return; } if (dragging?.media) A.addMedia(dragging.media.map((i) => mediaOf(i)).filter((m): m is MediaInfo => !!m), d.place); if (dragging?.transition) { const at = O.insertPoint(p, timeAt(e.clientX)), type = dragging.transition, c = p.clips.find((k) => Math.abs(k.start - at) < 0.01); if (c) { set({ transition: c.id, selection: [] }); A.toggleTransition(type); } } setDragging(null); };

  const items = useMemo(() => O.allItems(p), [p]), main = lanes.find((l) => l.kind === 'main')!, sorted = useMemo(() => [...p.clips].sort((a, b) => a.start - b.start), [p.clips]);
  const joins = sorted.flatMap((c, i) => (i && Math.abs(endOf(sorted[i - 1]) - c.start) < 0.01 ? [c] : [])), gaps = sorted.flatMap((c, i) => { const a = i ? endOf(sorted[i - 1]) : 0; return c.start - a > 0.02 ? [{ a, b: c.start, id: c.id }] : []; });
  void media;
  return <div className="timeline" ref={box}>
    <div className="bar">
      <div className="grp">{([['select', <MousePointer2 size={15} />, 'Select (A)'], ['blade', <Scissors size={15} />, 'Blade: click to cut (B)'], ['trim', <MoveHorizontal size={15} />, 'Trim: drag a clip to slip it, drag a cut to roll it (T)']] as const).map(([t, i, l]) => <Btn key={t} kind="quiet" title={l} on={ui.tool === t} onClick={() => setUi({ tool: t })}>{i}</Btn>)}</div>
      <div className="grp"><Btn kind="quiet" title="Split at the playhead (S)" onClick={() => A.splitAtPlayhead()}><SquareSplitHorizontal size={15} /></Btn><Btn kind="quiet" title="Delete (⌫)" disabled={!selection.length && !trans} onClick={() => A.remove()}><Trash2 size={15} /></Btn><Btn kind="quiet" title="Add marker (M)" onClick={() => A.addMarker()}><Flag size={15} /></Btn><Btn kind="quiet" title="Remove silent parts from the selected clip" disabled={!selection.length} onClick={() => setUi({ dialog: 'silence' })}><AudioLines size={15} /></Btn></div>
      <div className="grp"><Btn kind="quiet" title="Snapping (N)" on={ui.snap} onClick={() => setUi({ snap: !ui.snap })}><ArrowRightToLine size={15} /></Btn><Btn kind="quiet" title="Magnetic storyline: clips close gaps and make room by themselves (P)" on={ui.magnetic} onClick={() => setUi({ magnetic: !ui.magnetic })}><Magnet size={15} /></Btn><Btn kind="quiet" title="Titles, music and upper clips move along with the clip below them" on={ui.attached} onClick={() => setUi({ attached: !ui.attached })}><Link2 size={15} /></Btn><Btn kind="quiet" title="Skimming: hover to preview (⇧S)" on={ui.skim} onClick={() => setUi({ skim: !ui.skim })}><Eye size={15} /></Btn></div>
      <span className="space" />{range && <button className="chip" title="Clear the range (X)" onClick={() => { set({ range: null }); player.range = null; }}>In–out {short(range[1] - range[0])} ✕</button>}
      <div className="grp zoom"><Btn kind="quiet" title="Zoom out (⌘−)" onClick={() => zoomTo(zoom / 1.35)}><ZoomOut size={15} /></Btn><Slider label="Zoom" value={Math.log2(zoom)} min={-1} max={9.6} step={0.05} onChange={(v) => zoomTo(2 ** v)} /><Btn kind="quiet" title="Zoom in (⌘+)" onClick={() => zoomTo(zoom * 1.35)}><ZoomIn size={15} /></Btn><Btn kind="quiet" title="Show everything (⇧Z)" onClick={fit}><Maximize2 size={14} /></Btn></div>
    </div>
    <div className="tracks"><Heads lanes={lanes} p={p} top={view.y} /><div className="corner" style={{ width: HEAD }}></div>
      <div className={cx('scroll', 'tool-' + ui.tool)} ref={scroll} onScroll={(e) => { const s = e.currentTarget; if (Math.floor(s.scrollLeft / 40) !== Math.floor(view.x / 40) || s.scrollTop !== view.y) setView({ x: s.scrollLeft, y: s.scrollTop }); else if (s.scrollLeft !== view.x) setView({ x: s.scrollLeft, y: s.scrollTop }); }} onDragOver={onDragOver} onDragLeave={() => { setInsert(null); setOver(null); }} onDrop={onDrop}
        onPointerMove={(e) => { if (e.buttons) return; if (skimRef.current) skimRef.current.style.transform = `translateX(${timeAt(e.clientX) * zoom}px)`; if (ui.skim && !player.playing) player.peek(timeAt(e.clientX)); }} onPointerLeave={() => { if (ui.skim) player.peek(null); }}
        onContextMenu={(e) => { e.preventDefault(); const id = (e.target as HTMLElement).closest<HTMLElement>('.item')?.dataset.id ?? null; openMenu(e.clientX, e.clientY, itemMenu(id)); }}>
        <div ref={inner} className="inner" style={{ width: content, height: Math.max(height, size.h - 42) }} onPointerDown={onBack}>
          <Ruler zoom={zoom} left={view.x} width={W} fps={fps} marks={p.markers} range={range} onDown={(e) => { e.stopPropagation(); scrub(e); }} />
          {lanes.map((l) => <div key={l.key} className={cx('lane', l.kind, p.tracks?.[l.key]?.locked && 'locked', p.tracks?.[l.key]?.hidden && 'dim', p.tracks?.[l.key]?.muted && l.kind === 'a' && 'dim')} style={{ top: l.y, height: l.h }} />)}
          {!p.clips.length && !insert && <div className="empty" style={{ top: main.y, height: main.h, width: Math.min(W, 640) }}>Drop videos and pictures here. This is your main storyline.</div>}
          {gaps.map((g) => <div key={g.id} className="gap" title="Gap, black and silent. Double-click to close it." style={{ left: g.a * zoom, width: (g.b - g.a) * zoom, top: main.y, height: main.h }} onDoubleClick={() => edit('Close gap', (d) => O.withAttached(d, ui.attached, () => { for (const c of d.clips) if (c.start >= g.b - 1e-3) c.start -= g.b - g.a; }))} />)}
          {items.map((f) => { if (float?.ids.includes(f.item.id)) return null; const l = laneOf(O.trackKey(f)); if (!l || f.item.start * zoom > x1 || O.itemEnd(f) * zoom < x0) return null; return <ItemView key={f.item.id} f={f} lane={l} zoom={zoom} sel={sel.has(f.item.id)} x0={x0} x1={x1} onGrab={onGrab} />; })}
          {joins.map((c) => c.start * zoom < x0 || c.start * zoom > x1 ? null : <button key={c.id} className={cx('join', c.transition && 'has', trans === c.id && 'sel')} title={c.transition ? `${TRANSITIONS.find((t) => t.id === c.transition!.type)?.name ?? 'Transition'}, ${c.transition.duration.toFixed(1)}s` : 'Add a transition'} style={{ left: c.start * zoom, top: main.y + main.h - 20, ...(c.transition ? { width: Math.max(18, c.transition.duration * zoom) } : {}) }} onPointerDown={(e) => e.stopPropagation()} onClick={() => { if (c.transition) set({ transition: c.id, selection: [] }); else { set({ transition: c.id, selection: [] }); A.toggleTransition(); } }}>{c.transition ? '⧓' : '+'}</button>)}
          {float && items.filter((f) => float.ids.includes(f.item.id)).map((f) => <div key={f.item.id} className="floatwrap" style={{ transform: `translate(${float.dx}px,${float.dy}px)` }}><ItemView f={f} lane={laneOf(O.trackKey(f))!} zoom={zoom} sel x0={x0} x1={x1} onGrab={onGrab} floating /></div>)}
          {insert !== null && <div className="insert" style={{ left: insert * zoom, top: main.y - 5, height: main.h + 10 }} />}
          {over && laneOf(over.lane) && <div className="insert thin" style={{ left: over.t * zoom, top: laneOf(over.lane)!.y, height: laneOf(over.lane)!.h }} />}
          {snapX !== null && <div className="snapline" style={{ left: snapX * zoom }} />}{marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
          {ui.skim && <div className="skimline" ref={skimRef} />}<div className="playhead" ref={head}><i onPointerDown={(e) => { e.stopPropagation(); scrub(e); }} /></div>
        </div>
      </div>
    </div>
    {hint && <div className="hint" style={{ left: hint.x, top: hint.y }}>{hint.text}</div>}
  </div>;
}
