import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Clip, Project } from '../../shared/types.ts';
import { arr, clamp, clipDur, clipEnd, num, projectDuration, sorted, speedOf, trackState, transitions, fadeAt, sampleKeys } from '../../shared/timeline.ts';
import * as ops from './ops.ts';
import * as act from './actions.ts';
import { edit, gesture, get, isImage, lookup, mediaById, set, setPref, useStore, allKeys } from './store.ts';
import { player } from './player.ts';
import { Btn, drag, Icon, MOD, showMenu, timecode, type MenuItem } from './ui.tsx';

const HEAD = 116, RULER = 26, PAD = 14;
interface Row { key: string; list: ops.ListName; track: number; h: number; y: number; name: string }
const HEIGHT: Record<string, number> = { captions: 26, titles: 28, graphics: 28, overlays: 50, clips: 78, audio: 46 };
function rowsOf(p: Project): Row[] {
  const r: Omit<Row, 'y'>[] = [], top = (l: ops.ListName) => ops.items(p, l).reduce((m, x) => Math.max(m, ops.trackOf(l, x)), ops.baseTrack(l) - 1);
  const add = (l: ops.ListName, t: number, pre: string, name: string) => r.push({ key: pre + t, list: l, track: t, h: HEIGHT[l], name });
  if (arr(p.captions).length) r.push({ key: 'captions', list: 'captions', track: 0, h: HEIGHT.captions, name: 'Captions' });
  for (let t = top('titles'); t >= 0; t--) add('titles', t, 't', t ? `Text ${t + 1}` : 'Text');
  for (let t = top('graphics'); t >= 0; t--) add('graphics', t, 'g', t ? `Shapes ${t + 1}` : 'Shapes');
  for (let t = top('overlays'); t >= 1; t--) add('overlays', t, 'v', t > 1 ? `Overlay ${t}` : 'Overlay');
  r.push({ key: 'main', list: 'clips', track: 0, h: HEIGHT.clips, name: 'Main' });
  for (let t = 0; t <= Math.max(0, top('audio')); t++) add('audio', t, 'a', t ? `Sound ${t + 1}` : 'Sound');
  let y = RULER + 8; return r.map((x) => { const o = { ...x, y }; y += x.h + 5; return o; });
}

// ---- pictures and waves inside clips ------------------------------------
const sheets = new Map<string, HTMLImageElement>(), listeners = new Set<() => void>();
export function sheetOf(id: string) { let i = sheets.get(id); if (!i) { i = new Image(); i.src = `/api/media/${id}/thumbs`; i.onload = () => listeners.forEach((f) => f()); sheets.set(id, i); } return i; }
const ready = new Map<string, Uint8Array>(), asked = new Set<string>();
function peaks(id: string) { const r = ready.get(id); if (!r && !asked.has(id) && mediaById(id)?.info.peaks) { asked.add(id); act.peaksOf(id).then((p) => { ready.set(id, p); listeners.forEach((f) => f()); }).catch(() => asked.delete(id)); } return r; }

const Art = memo(function Art({ x, list, pps, h, a, b }: { x: Clip; list: ops.ListName; pps: number; h: number; a: number; b: number }) {
  const ref = useRef<HTMLCanvasElement>(null), [, tick] = useState(0), info = useStore((s) => s.library.find((m) => m.id === x.mediaId)?.info);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  useLayoutEffect(() => {
    const c = ref.current!, w = Math.max(1, b - a), d = Math.min(2, devicePixelRatio || 1), m = mediaById(x.mediaId); c.width = Math.round(w * d); c.height = Math.round(h * d); c.style.width = w + 'px'; c.style.height = h + 'px'; c.style.left = a + 'px';
    const g = c.getContext('2d')!; g.scale(d, d); g.translate(-a, 0); if (!m) return; const s = speedOf(x), dur = clipDur(x), wave = m.hasAudio, vh = list === 'audio' ? 0 : wave ? Math.round(h * 0.64) : h;
    if (vh && m.info.thumbs) {
      const T = m.info.thumbs, im = sheetOf(m.id), tw = (T.tw / T.th) * vh;
      if (im.complete && im.naturalWidth) for (let px = Math.floor(a / tw) * tw; px < b; px += tw) { const src = x.in + ((px + tw / 2) / pps) * s, i = m.type === 'image' ? 0 : clamp(Math.floor(src / T.interval), 0, T.count - 1), k = m.type === 'image' ? 2 : 1; g.drawImage(im, (i % T.cols) * T.tw * k, Math.floor(i / T.cols) * T.th * k, T.tw * k, T.th * k, px, 0, tw + 0.5, vh); }
    }
    if (wave) {
      const pk = peaks(m.id), top = vh, H = h - vh, mid = top + H, vol = Math.min(1.4, num(x.volume, 1)), vk = x.keyframes?.volume; if (vh) { g.fillStyle = '#17282e'; g.fillRect(a, top, w, H); }
      if (pk) { g.fillStyle = x.muted ? '#6a6a62' : list === 'audio' ? '#a5e3bd' : '#8fc3d2'; g.beginPath();
        for (let px = Math.floor(a); px < b; px += 2) { const t = px / pps, i0 = Math.floor((x.in + t * s) * 100), i1 = Math.max(i0 + 1, Math.floor((x.in + ((px + 2) / pps) * s) * 100)); let v = 0; const st = Math.max(1, Math.floor((i1 - i0) / 24)); for (let i = i0; i < i1; i += st) if (pk[i] > v) v = pk[i]; const y = Math.min(1, (v / 255) ** 1.4 * (vk?.length ? Math.min(1.4, sampleKeys(vk, t)) : vol) * fadeAt(t, dur, x.fadeIn, x.fadeOut)) * (H - 3); if (y > 0.4) g.rect(px, mid - y, 1.4, y); else g.rect(px, mid - 1, 1.4, 1); } g.fill(); }
    }
  }, [x, pps, h, a, b, info?.thumbs, info?.peaks, list, ready.size, sheets.get(x.mediaId)?.complete]);
  return <canvas ref={ref} className="art" />;
});

let ghost: { key: string; dx: number; dy: number } | null = null;
const locked = (p: Project, l: ops.ListName, x: any) => !!trackState(p, l === 'clips' ? 'main' : l === 'captions' ? 'captions' : { overlays: 'v', titles: 't', graphics: 'g', audio: 'a' }[l as 'audio'] + ops.trackOf(l, x)).locked;
export function snapPoints(p: Project, skip: Set<string>, playhead = true) { const s = [0]; if (playhead) s.push(player.time); for (const k of allKeys(p)) if (!skip.has(k)) { const { list } = ops.parseKey(k), x = ops.getItem(p, k); if (list !== 'captions') s.push(x.start, ops.endOf(list, x)); } for (const m of arr(p.markers)) s.push(m.t); return s; }
const setSnapLine = (t: number | null) => { const el = document.getElementById('snapline'); if (el) { el.style.display = t === null ? 'none' : ''; if (t !== null) el.style.transform = `translateX(${HEAD + PAD + t * get().pps}px)`; } };
/** Pull a time to the nearest interesting point. off lists offsets that may snap, e.g. start and end of a clip. */
function snapTo(t: number, pts: number[], off: number[] = [0], alt = false) { setSnapLine(null); if (!get().snap || alt) return t; let best = 8 / get().pps, r = t, hit: number | null = null; for (const o of off) for (const p of pts) { const d = Math.abs(t + o - p); if (d < best) { best = d; r = p - o; hit = p; } } setSnapLine(hit); return r; }

const label = (l: ops.ListName, x: any) => (l === 'titles' || l === 'captions' ? x.text.replace(/\n/g, ' ') : l === 'graphics' ? x.kind[0].toUpperCase() + x.kind.slice(1) : x.name || mediaById(x.mediaId)?.name || 'Missing file');
export function itemMenu(): MenuItem[] {
  const s = act.selectedItems(), one = s[0], m = one && ops.isMedia(one.list) ? mediaById(one.x.mediaId) : null, vid = m?.type === 'video';
  return [{ label: 'Split at playhead', run: () => act.split(), hint: 'S' }, { label: 'Duplicate', run: act.duplicate, hint: MOD + 'D' }, { label: 'Copy', run: () => act.copy(), hint: MOD + 'C' }, { label: 'Cut', run: act.cut, hint: MOD + 'X' }, { label: 'Paste', run: () => act.paste(), hint: MOD + 'V', off: !act.canPaste() }, { label: '', sep: true },
    { label: 'Copy settings', run: act.copyStyle }, { label: 'Paste settings', run: act.pasteStyle },
    ...(m ? [{ label: '', sep: true }, ...(m.hasAudio ? [{ label: 'Remove silent parts…', run: () => set({ dialog: { kind: 'silence', key: one.k } }) }, { label: 'Even out loudness', run: act.normalize }] : []), ...(one.list !== 'audio' && m.hasAudio ? [{ label: 'Detach sound', run: act.detachAudio }] : []), ...(vid && one.list !== 'audio' ? [{ label: 'Freeze frame at playhead', run: () => void act.freeze(), hint: '⇧F' }, { label: 'Play backwards', run: () => void act.reverse() }] : [])] : []),
    { label: '', sep: true }, { label: 'Delete', run: () => act.remove(), hint: '⌫', danger: true }, ...(one?.list === 'clips' ? [{ label: 'Delete and leave a gap', run: () => act.remove(false), hint: '⇧⌫', danger: true }] : [])];
}

const Item = memo(function Item({ list, x, row, pps, selected, view }: { list: ops.ListName; x: any; row: Row; pps: number; selected: boolean; view: [number, number] }) {
  const k = ops.keyOf(list, x.id), left = x.start * pps, dur = ops.lenOf(list, x), w = Math.max(2, dur * pps), med = ops.isMedia(list), g = ghost?.key === k ? ghost : null;
  const m = useStore((s) => (med ? s.library.find((q) => q.id === x.mediaId) : undefined)), a = clamp(Math.floor((view[0] - left) / 256) * 256, 0, w), b = clamp(Math.ceil((view[1] - left) / 256) * 256, 0, w), h = row.h;
  const start = (e: React.PointerEvent) => {
    if (e.button !== 0) return; e.stopPropagation(); (document.activeElement as HTMLElement)?.blur?.();
    const add = e.shiftKey || e.metaKey || e.ctrlKey, sel = get().sel, was = sel.includes(k); if (add) { set({ sel: was ? sel.filter((s) => s !== k) : [...sel, k] }); return; } if (!was) set({ sel: [k] });
    if (locked(get().project, list, x)) return; if (e.altKey && med && !isImage(x.mediaId)) return slipDrag(e); moveDrag(e, k, was && sel.length > 1);
  };
  const slipDrag = (e: React.PointerEvent) => { const G = gesture('Slip'); drag(e, (dx) => { const p = ops.slip(G.base, k, ops.q(G.base, -dx / pps), lookup); G.update(p); player.peek(x.start); player.redraw(); }, (ok) => { player.peek(null); ok ? G.commit() : G.cancel(); }); };
  const trim = (side: 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button !== 0) return; e.stopPropagation(); if (locked(get().project, list, x)) return; if (!get().sel.includes(k)) set({ sel: [k] });
    const G = gesture(side === 'l' ? 'Trim start' : 'Trim end'), base = G.base, edge = side === 'l' ? x.start : ops.endOf(list, x), pts = snapPoints(base, new Set([k])), rip = list === 'clips' && get().magnet;
    const nb = list === 'clips' && e.altKey ? sorted(base.clips).find((c) => c.id !== x.id && Math.abs(side === 'l' ? clipEnd(c) - x.start : c.start - clipEnd(x)) < 0.01) : null, tip = document.getElementById('tltip')!;
    drag(e, (dx, _dy, ev) => {
      const t = snapTo(edge + dx / get().pps, rip && side === 'l' ? pts.filter((v) => v < clipEnd(x)) : pts, [0], ev.metaKey), p = nb ? (side === 'l' ? ops.rollEdge(base, nb.id, x.id, t, lookup) : ops.rollEdge(base, x.id, nb.id, t, lookup)) : ops.trimEdge(base, k, side, t, lookup, get().magnet); G.update(p);
      const n = ops.getItem(p, k), d = ops.lenOf(list, n) - dur; player.peek(side === 'l' ? n.start : Math.max(n.start, ops.endOf(list, n) - 1 / p.fps)); tip.style.display = ''; tip.style.left = ev.clientX + 'px'; tip.style.top = ev.clientY - 34 + 'px'; tip.textContent = `${timecode(ops.lenOf(list, n), p.fps)}  ${d >= 0 ? '+' : '−'}${timecode(Math.abs(d), p.fps)}`;
    }, (ok) => { setSnapLine(null); tip.style.display = 'none'; player.peek(null); if (ok) { G.commit(); edit('Trim', ops.settleTracks, { merge: 'x' }); } else G.cancel(); });
  };
  const fade = (side: 'fadeIn' | 'fadeOut') => (e: React.PointerEvent) => { if (e.button !== 0) return; e.stopPropagation(); set({ sel: [k] }); if (locked(get().project, list, x)) return; const G = gesture('Fade'), v = num(x[side], 0); drag(e, (dx) => G.update(ops.patch(G.base, k, { [side]: Math.round(clamp(v + ((side === 'fadeIn' ? dx : -dx) / pps), 0, dur) * 100) / 100 })), (ok) => (ok ? G.commit() : G.cancel())); };
  const vh = list === 'audio' ? 0 : Math.round((h - 2) * 0.64), lh = h - 2 - vh, vol = num(x.volume, 1), volume = (e: React.PointerEvent) => { if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return; e.stopPropagation(); if (!get().sel.includes(k)) set({ sel: [k] }); if (locked(get().project, list, x)) return;
    // Up and down changes the volume; sideways moves the clip, as anywhere else on it.
    const off = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', off); }, m = (v: PointerEvent) => { const dx = Math.abs(v.clientX - e.clientX), dy = Math.abs(v.clientY - e.clientY); if (Math.max(dx, dy) < 3) return; off(); if (dx > dy) moveDrag(e, k, get().sel.length > 1); else level(e); }; addEventListener('pointermove', m); addEventListener('pointerup', off); };
  const level = (e: React.PointerEvent) => { const G = gesture('Volume'), tip = document.getElementById('tltip')!; drag(e, (_dx, dy, ev) => { let v = clamp(vol - (dy / lh) * 2, 0, 2); if (Math.abs(v - 1) < 0.06) v = 1; v = Math.round(v * 100) / 100; G.update(ops.patch(G.base, k, { volume: v })); tip.style.display = ''; tip.style.left = ev.clientX + 'px'; tip.style.top = ev.clientY - 34 + 'px'; tip.textContent = Math.round(v * 100) + ' %'; }, (ok) => { tip.style.display = 'none'; ok ? G.commit() : G.cancel(); }); };
  const keys = x.keyframes ? [...new Set(Object.values(x.keyframes as any).flatMap((l: any) => l.map((q: any) => q.t)) as number[])] : [];
  return <div className={`item ${list} ${selected ? 'sel' : ''} ${g ? 'ghost' : ''} ${med && !m ? 'lost' : ''} ${x.muted ? 'muted' : ''}`} data-key={k} data-start={x.start.toFixed(4)} data-end={(x.start + dur).toFixed(4)} role="button" tabIndex={-1} aria-label={`${label(list, x)}, ${timecode(x.start, get().project.fps)}, ${dur.toFixed(2)} s`} aria-pressed={selected}
    style={{ left, width: w, height: h, transform: g ? `translate(${g.dx}px, ${g.dy}px)` : undefined }} onPointerDown={start} onContextMenu={(e) => { if (!get().sel.includes(k)) set({ sel: [k] }); showMenu(e, itemMenu()); }}
    onDoubleClick={() => { if (list === 'titles') { set({ sel: [k], editingTitle: x.id }); if (player.time < x.start || player.time >= x.end) player.seek(x.start + Math.min(0.5, dur / 2)); } }}>
    {med && b > a && <Art x={x} list={list} pps={pps} h={h - 2} a={a} b={b} />}
    <span className="name" style={{ left: Math.max(0, view[0] - left - HEAD) }}>{x.muted && <Icon n="mute" s={12} />}{speedOf(x) !== 1 && med && <em>{speedOf(x)}×</em>}{x.pinned && <Icon n="pin" s={12} />}{label(list, x)}</span>
    {med && num(x.fadeIn, 0) > 0 && <svg className="fade l" width={Math.min(w, x.fadeIn * pps)} height={h - 2} preserveAspectRatio="none" viewBox="0 0 1 1"><path d="M0 0H1L0 1z" /></svg>}{med && num(x.fadeOut, 0) > 0 && <svg className="fade r" width={Math.min(w, x.fadeOut * pps)} height={h - 2} preserveAspectRatio="none" viewBox="0 0 1 1"><path d="M0 0H1V1z" /></svg>}
    {med && m?.hasAudio && !x.muted && !x.keyframes?.volume && w > 24 && <i className="vol" style={{ top: vh + lh * (1 - vol / 2) - 4 }} onPointerDown={volume} title="Volume" />}
    {w > 34 && med && <><i className="fh l" style={{ left: clamp(num(x.fadeIn, 0) * pps, 8, w - 8) }} onPointerDown={fade('fadeIn')} title="Fade in" /><i className="fh r" style={{ right: clamp(num(x.fadeOut, 0) * pps, 8, w - 8) }} onPointerDown={fade('fadeOut')} title="Fade out" /></>}
    {keys.map((t) => <i key={t} className="kf" style={{ left: t * pps }} />)}
    <i className="edge l" onPointerDown={trim('l')} /><i className="edge r" onPointerDown={trim('r')} /></div>;
});

/** Dragging items to a new place, with live results. */
function moveDrag(e: React.PointerEvent, k: string, multi: boolean) {
  const G = gesture('Move'), base = G.base, { list, id } = ops.parseKey(k), x = ops.getItem(base, k), ks = (multi ? get().sel : [k]).filter((q) => !q.startsWith('transition:')), set0 = new Set(ks), mains = ks.map(ops.parseKey).filter((q) => q.list === 'clips').map((q) => q.id);
  const sc = document.getElementById('tlscroll')!, x0 = sc.scrollLeft, y0 = sc.scrollTop, rows = rowsOf(base), box = sc.getBoundingClientRect(), pts = snapPoints(base, set0), len = ops.lenOf(list, x), pps = get().pps, grab = (e.clientX - box.left + x0 - HEAD - PAD) / pps;
  let raf = 0, last: PointerEvent | null = null; const auto = () => { if (last) { const v = last.clientX > box.right - 40 ? 12 : last.clientX < box.left + HEAD + 30 && sc.scrollLeft > 0 ? -12 : 0; if (v) { sc.scrollLeft += v; apply(last); } } raf = requestAnimationFrame(auto); }; raf = requestAnimationFrame(auto);
  const apply = (ev: PointerEvent) => {
    last = ev; const dx = ev.clientX - e.clientX + sc.scrollLeft - x0, dy = ev.clientY - e.clientY + sc.scrollTop - y0, py = ev.clientY - box.top + sc.scrollTop, main = rows.find((r) => r.list === 'clips')!, magnet = get().magnet, pt = grab + dx / pps, row = rows.find((r) => py >= r.y - 3 && py < r.y + r.h + 3);
    ghost = null;
    if (list === 'clips' && mains.length === ks.length) {
      if (!multi && py < main.y - 10 && dy < -14) { // lift it off the main track
        const p = ops.removeKeys(base, [k], magnet), t = ops.q(p, Math.max(0, snapTo(x.start + dx / pps, pts, [0, len]))), c = { ...x, start: t, transition: null, track: 1 }; c.track = ops.freeTrack(p, 'overlays', c, row?.list === 'overlays' ? row.track : 1); return G.update({ ...p, overlays: [...arr(p.overlays), c] }, ['overlays:' + id]);
      }
      if (magnet) { const p = ops.reorderMain(base, mains, x.start + dx / pps); const n = p.clips.find((c) => c.id === id)!; ghost = { key: k, dx: (x.start - n.start) * pps + dx, dy: clamp(dy, -20, 20) }; return G.update(p, ks); }
      const d = ops.q(base, Math.max(-Math.min(...mains.map((i) => base.clips.find((c) => c.id === i)!.start)), snapTo(x.start + dx / pps, pts, [0, len], ev.metaKey) - x.start)); let p: Project = { ...base, clips: base.clips.filter((c) => !mains.includes(c.id)) }; for (const i of mains) { const c = base.clips.find((q) => q.id === i)!; p = ops.overwriteMain(p, { ...c, start: c.start + d }); } return G.update(p, ks);
    }
    if (list === 'overlays' && !multi && row?.list === 'clips') { const p0 = { ...base, overlays: arr(base.overlays).filter((o) => o.id !== id) }, { track: _t, ...c } = x, p = ops.insertMain(p0, c, magnet ? ops.insertPoint(p0, pt) : ops.q(base, Math.max(0, x.start + dx / pps)), magnet); return G.update(p, ['clips:' + id]); }
    const min = Math.min(...ks.filter((q) => !(q.startsWith('clips:') && magnet)).map((q) => ops.getItem(base, q).start)), d = ops.q(base, Math.max(-min, snapTo(x.start + dx / pps, pts, [0, len], ev.metaKey) - x.start)); let p = base;
    for (const q of ks) { const l = ops.parseKey(q).list; if (l === 'clips') { if (!magnet) p = ops.overwriteMain(p, ops.shifted(l, ops.getItem(base, q), d)); continue; } let n = ops.shifted(l, ops.getItem(base, q), d);
      if (l !== 'captions') { const same = rows.filter((r) => r.list === l), first = same[0], end = same.at(-1); let want = ops.trackOf(l, n); if (!multi) { if (row?.list === l) want = row.track; else if (first && py < first.y) want = l === 'audio' ? 0 : first.track + 1; else if (end && py > end.y + end.h) want = l === 'audio' ? end.track + 1 : ops.baseTrack(l); } n = { ...n, track: ops.freeTrack(p, l, n, want, multi ? new Set(ks.map((z) => ops.parseKey(z).id)) : undefined) }; } p = ops.patch(p, q, n); }
    G.update(p, ks);
  };
  drag(e, (_a, _b, ev) => apply(ev), (ok) => { cancelAnimationFrame(raf); setSnapLine(null); ghost = null; if (ok) { G.commit(); edit('Move', ops.settleTracks); } else if (last) G.cancel(); set({}); });
}

function Ruler({ width, pps, fps, view }: { width: number; pps: number; fps: number; view: [number, number] }) {
  const ref = useRef<HTMLCanvasElement>(null), a = Math.max(0, Math.floor(view[0] / 512) * 512 - 512), w = Math.min(width, view[1] - view[0] + 1600) + PAD;
  useLayoutEffect(() => { const c = ref.current!, d = devicePixelRatio || 1; c.width = w * d; c.height = RULER * d; c.style.width = w + 'px'; c.style.left = a + 'px'; const g = c.getContext('2d')!; g.scale(d, d); g.translate(PAD - a, 0);
    const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600], major = steps.find((s) => s * pps >= 78) || 7200, i = steps.indexOf(major), minor = steps.slice(0, Math.max(0, i)).reverse().find((s) => s * pps >= 7 && Math.abs(major / s - Math.round(major / s)) < 1e-6) || major; g.font = '10.5px "Instrument Sans"'; g.fillStyle = '#9b9a8f'; g.strokeStyle = '#46473f'; g.beginPath();
    for (let n = Math.max(0, Math.floor(a / pps / minor)); n * minor * pps < a + w; n++) { const t = n * minor, X = Math.round(t * pps) + 0.5, big = Math.abs(t / major - Math.round(t / major)) < 1e-4; g.moveTo(X, big ? 14 : 20); g.lineTo(X, RULER); if (big) g.fillText(timecode(t, fps).slice(0, major < 1 ? 12 : -3), X + 4, 11); } g.stroke(); }, [a, w, pps, fps]);
  return <canvas ref={ref} />;
}

export function Timeline() {
  const p = useStore((s) => s.project), sel = useStore((s) => s.sel), pps = useStore((s) => s.pps), snap = useStore((s) => s.snap), magnet = useStore((s) => s.magnet), loop = useStore((s) => s.loop), rows = useMemo(() => rowsOf(p), [p]), selSet = new Set(sel);
  const scroll = useRef<HTMLDivElement>(null), headRef = useRef<HTMLDivElement>(null), [view, setView] = useState<[number, number]>([0, 1600]), [drop, setDrop] = useState<{ t: number; y: number; h: number } | null>(null), [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const dur = projectDuration(p), width = Math.max(dur * pps + 600, view[1]), last = rows.at(-1)!, height = last.y + last.h + 40, zoomFix = useRef<{ t: number; x: number } | null>(null);
  const measure = useCallback(() => { const s = scroll.current; if (s) setView([Math.floor(s.scrollLeft / 64) * 64, Math.ceil((s.scrollLeft + s.clientWidth) / 64) * 64]); }, []);
  useEffect(() => { measure(); const o = new ResizeObserver(measure); o.observe(scroll.current!); return () => o.disconnect(); }, [measure]);
  const zoom = useCallback((v: number, cx?: number) => { const s = scroll.current!, old = get().pps, n = clamp(v, 1.5, 1600); const at = cx ?? clamp(HEAD + PAD + player.time * old - s.scrollLeft, HEAD, s.clientWidth); zoomFix.current = { t: (s.scrollLeft + at - HEAD - PAD) / old, x: at }; set({ pps: n }); }, []);
  const fit = useCallback((max = 400) => { const s = scroll.current!, d = projectDuration(get().project) || 10; zoomFix.current = { t: 0, x: HEAD + PAD }; set({ pps: clamp((s.clientWidth - HEAD - 60) / d, 1.5, max) }); }, []);
  useLayoutEffect(() => { const z = zoomFix.current; if (z) { scroll.current!.scrollLeft = z.t * pps + HEAD + PAD - z.x; zoomFix.current = null; measure(); } }, [pps, measure]);
  useEffect(() => { const s = scroll.current!, w = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(get().pps * Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.012 : 0.003)), e.clientX - s.getBoundingClientRect().left); } else if (e.shiftKey && !e.deltaX) { e.preventDefault(); s.scrollLeft += e.deltaY; } }; s.addEventListener('wheel', w, { passive: false }); return () => s.removeEventListener('wheel', w); }, [zoom]);
  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent).detail; d === 'fit' ? fit() : d === 'start' ? fit(60) : zoom(get().pps * d); }; addEventListener('offcut-zoom', h); return () => removeEventListener('offcut-zoom', h); }, [fit, zoom]);
  useEffect(() => player.onTime((t) => { const s = scroll.current, x = PAD + HEAD + t * get().pps; if (headRef.current) headRef.current.style.transform = `translateX(${x}px)`; if (s && player.playing && (x > s.scrollLeft + s.clientWidth - 40 || x < s.scrollLeft + HEAD)) s.scrollLeft = x - HEAD - 80; else if (s && !player.playing && !document.body.classList.contains('dragging') && s.clientWidth && (x > s.scrollLeft + s.clientWidth - 10 || x < s.scrollLeft + HEAD)) s.scrollLeft = x - (s.clientWidth + HEAD) / 2; }), []);
  const tAt = (cx: number) => Math.max(0, (cx - scroll.current!.getBoundingClientRect().left + scroll.current!.scrollLeft - HEAD - PAD) / get().pps);
  const scrub = (e: React.PointerEvent) => { if (e.button !== 0) return; e.stopPropagation(); (document.activeElement as HTMLElement)?.blur?.(); const was = player.playing; if (was) player.pause(); const pts = snapPoints(get().project, new Set(), false), go = (v: { clientX: number; metaKey: boolean }) => { const t = tAt(v.clientX), near = pts.reduce((b, q) => (Math.abs(q - t) < Math.abs(b - t) ? q : b), pts[0]); player.seek(get().snap && !v.metaKey && Math.abs(near - t) < 5 / get().pps ? near : t); }; go(e); drag(e, (_x, _y, v) => go(v), () => { if (was) player.play(); }); };
  const empty = (e: React.PointerEvent) => { if (e.button !== 0) return; (document.activeElement as HTMLElement)?.blur?.(); const s = scroll.current!, r = s.getBoundingClientRect(), sx = e.clientX - r.left + s.scrollLeft, sy = e.clientY - r.top + s.scrollTop, keep = e.shiftKey ? get().sel : [];
    drag(e, (dx, dy) => { const b = { x: Math.min(sx, sx + dx), y: Math.min(sy, sy + dy), w: Math.abs(dx), h: Math.abs(dy) }; setBox(b); const a = (b.x - HEAD - PAD) / get().pps, z = (b.x + b.w - HEAD - PAD) / get().pps, hit = rowsOf(get().project).filter((q) => q.y < b.y + b.h && q.y + q.h > b.y).flatMap((q) => ops.items(get().project, q.list).filter((x) => ops.trackOf(q.list, x) === q.track && x.start < z && ops.endOf(q.list, x) > a).map((x) => ops.keyOf(q.list, x.id))); set({ sel: [...new Set([...keep, ...hit])] }); }, (moved) => { setBox(null); if (!moved) { set({ sel: [] }); player.seek(tAt(e.clientX)); } }); };
  // Files and library things dropped from outside.
  const target = (e: React.DragEvent) => { const s = scroll.current!, y = e.clientY - s.getBoundingClientRect().top + s.scrollTop, main = rows.find((r) => r.list === 'clips')!, row = rows.find((r) => y >= r.y - 3 && y < r.y + r.h + 3), list = (y < main.y - 6 ? 'overlays' : y > main.y + main.h + 2 ? 'audio' : 'clips') as 'clips'; let t = tAt(e.clientX); const p = get().project; if (list === 'clips' && get().magnet) t = ops.insertPoint(p, t); else { t = snapTo(t, snapPoints(p, new Set())); setSnapLine(null); } return { t: ops.q(p, t), list: list as 'clips' | 'overlays' | 'audio', track: (row?.list as string) === list ? row!.track : undefined, y: row ? row.y : (list as string) === 'audio' ? last.y : main.y - 20, h: row ? row.h : 16 }; };
  const over = (e: React.DragEvent) => { if (!e.dataTransfer.types.some((t) => t === 'Files' || t === 'application/x-offcut')) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; const g = target(e); setDrop({ t: g.t, y: g.y, h: g.h }); };
  const dropped = (e: React.DragEvent) => { (document.activeElement as HTMLElement)?.blur?.(); e.preventDefault(); e.stopPropagation(); setDrop(null); const g = target(e), raw = e.dataTransfer.getData('application/x-offcut'); document.body.classList.remove('filedrag');
    if (e.dataTransfer.files.length) { void act.importFiles([...e.dataTransfer.files].map((f) => ({ blob: f, name: f.name })), { t: g.t, list: g.list, track: g.track }); return; } if (!raw) return; const d = JSON.parse(raw);
    if (d.media) act.addMedia(d.media.map(mediaById).filter(Boolean), { t: g.t, list: g.list, track: g.track }); if (d.sound) void act.addSound(d.sound, { t: g.t, track: g.track }); if (d.title !== undefined) act.addTitle(act.TITLE_PRESETS[d.title], tAt(e.clientX)); if (d.graphic) act.addGraphic(d.graphic, tAt(e.clientX)); if (d.emoji) act.addTitle({ name: '', text: d.emoji, o: { size: 0.25 } }, tAt(e.clientX));
    if (d.transition) { const t = tAt(e.clientX), c = sorted(get().project.clips).reduce<Clip | null>((b, c) => (!b || Math.abs(c.start - t) < Math.abs(b.start - t) ? c : b), null); if (c) act.addTransition(d.transition, c.id); } if (d.look) { const c = get().project.clips.find((c) => tAt(e.clientX) >= c.start && tAt(e.clientX) < clipEnd(c)); if (c) edit('Look', (p) => ops.patch(p, 'clips:' + c.id, { color: { ...c.color, look: d.look, lookAmount: 1 } }), { sel: ['clips:' + c.id] }); } };
  const setTrack = (key: string, o: object) => edit('Track', (p) => ({ ...p, tracks: { ...p.tracks, [key]: { ...trackState(p, key), ...o } } }));
  const vis = (l: ops.ListName, x: any) => x.start * pps < view[1] + 300 && ops.endOf(l, x) * pps > view[0] - 300;
  return <section className="timeline" aria-label="Timeline">
    <div className="tools"><Btn icon="split" label="Split" hint="S" onClick={() => act.split()} text /><Btn icon="trash" label="Delete" hint="⌫" onClick={() => act.remove()} disabled={!sel.length} /><span className="gap" />
      <Btn icon="magnet" label="Magnet: clips stay together" hint="P" active={magnet} onClick={() => { set({ magnet: !magnet }); setPref('magnet', !magnet); }} /><Btn icon="snap" label="Snap to edges" hint="N" active={snap} onClick={() => { set({ snap: !snap }); setPref('snap', !snap); }} /><Btn icon="loop" label="Repeat playback" active={loop} onClick={() => set({ loop: !loop })} /><Btn icon="marker" label="Marker" hint="M" onClick={act.addMarker} />
      <span className="grow" />{sel.length > 1 && <span className="muted">{sel.length} selected</span>}<Btn icon="minus" label="Zoom out" hint="−" onClick={() => zoom(pps / 1.4)} /><input type="range" aria-label="Timeline zoom" min={0} max={1} step={0.001} value={Math.log(pps / 1.5) / Math.log(1600 / 1.5)} onChange={(e) => zoom(1.5 * Math.pow(1600 / 1.5, +e.target.value))} /><Btn icon="plus" label="Zoom in" hint="+" onClick={() => zoom(pps * 1.4)} /><Btn icon="fit" label="Show everything" hint="⇧Z" onClick={() => fit()} /></div>
    <div className="scroll" id="tlscroll" ref={scroll} onScroll={measure} onDragOver={over} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null); }} onDrop={dropped}>
      <div className="inner" style={{ width: width + HEAD + PAD, height }} onPointerDown={empty}>
        <div className="ruler" onPointerDown={scrub}><div className="corner" /><div className="ticks" style={{ left: HEAD }}><Ruler width={width} pps={pps} fps={p.fps} view={view} />{arr(p.markers).map((m) => <button type="button" key={m.id} className="mark" title={m.label || 'Marker'} aria-label={`Marker ${m.label || ''}`} style={{ left: PAD + m.t * pps, color: m.color }} onPointerDown={(e) => { e.stopPropagation(); const G = gesture('Move marker'); drag(e, (dx) => G.update(ops.moveMarker(G.base, m.id, Math.max(0, ops.q(p, m.t + dx / pps)))), (ok) => { if (ok) G.commit(); else player.seek(m.t); }); }} onContextMenu={(e) => showMenu(e, [{ label: 'Rename…', run: () => set({ dialog: { kind: 'marker', id: m.id } }) }, { label: 'Remove', danger: true, run: () => edit('Remove marker', (p) => ({ ...p, markers: p.markers!.filter((x) => x.id !== m.id) })) }])} onDoubleClick={() => set({ dialog: { kind: 'marker', id: m.id } })}><Icon n="marker" s={14} fill />{m.label && <span>{m.label}</span>}</button>)}</div></div>
        {rows.map((r) => { const ts = trackState(p, r.key), sound = r.list === 'clips' || r.list === 'overlays' || r.list === 'audio'; return <div key={r.key} className={`track ${r.list} ${ts.locked ? 'locked' : ''} ${ts.hidden || (r.list === 'audio' && ts.muted) ? 'off' : ''}`} style={{ top: r.y, height: r.h }}>
          <div className="th" onPointerDown={(e) => e.stopPropagation()}><span>{r.name}</span><div>{sound && <Btn icon={ts.muted ? 'mute' : 'sound'} kind="tiny" label={`${ts.muted ? 'Unmute' : 'Mute'} ${r.name}`} active={!!ts.muted} onClick={() => setTrack(r.key, { muted: !ts.muted })} />}{r.list !== 'audio' && <Btn icon={ts.hidden ? 'eyeoff' : 'eye'} kind="tiny" label={`${ts.hidden ? 'Show' : 'Hide'} ${r.name}`} active={!!ts.hidden} onClick={() => setTrack(r.key, { hidden: !ts.hidden })} />}{r.h > 27 && <Btn icon={ts.locked ? 'lock' : 'unlock'} kind="tiny" label={`${ts.locked ? 'Unlock' : 'Lock'} ${r.name}`} active={!!ts.locked} onClick={() => setTrack(r.key, { locked: !ts.locked })} />}</div></div>
          <div className="lane" style={{ left: HEAD + PAD }}>{ops.items(p, r.list).filter((x) => (r.list === 'clips' || r.list === 'captions' || ops.trackOf(r.list, x) === r.track) && vis(r.list, x)).map((x) => <Item key={x.id} list={r.list} x={x} row={r} pps={pps} selected={selSet.has(ops.keyOf(r.list, x.id))} view={view} {...(ghost?.key === ops.keyOf(r.list, x.id) ? { g: ghost.dx } : {})} />)}
            {r.list === 'clips' && transitions(p).map((w) => { const k = 'transition:' + w.to.id; return <button type="button" key={k} className={`tr ${selSet.has(k) ? 'sel' : ''}`} aria-label={`Transition ${w.type}`} title="Transition" style={{ left: w.start * pps, width: Math.max(16, (w.end - w.start) * pps) }} onPointerDown={(e) => { e.stopPropagation(); set({ sel: [k] }); }} onContextMenu={(e) => showMenu(e, [{ label: 'Remove transition', danger: true, run: () => edit('Remove transition', (p) => ops.patch(p, 'clips:' + w.to.id, { transition: null })) }])}><Icon n="transitions" s={13} /></button>; })}
            {r.list === 'clips' && !p.clips.length && <div className="hint">Drop videos and pictures here</div>}{r.key === 'a0' && !p.audio.length && <div className="hint">Drop music and sounds here</div>}</div></div>; })}
        {drop && <div className="drop" style={{ left: HEAD + PAD + drop.t * pps, top: drop.y, height: drop.h }} />}{box && <div className="marquee" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}<div id="snapline" style={{ display: 'none', height }} /><div className="playhead" ref={headRef} style={{ height }}><i onPointerDown={scrub} /></div>
      </div></div><div id="tltip" className="tip" style={{ display: 'none' }} /></section>;
}
