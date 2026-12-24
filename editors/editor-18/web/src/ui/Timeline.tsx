import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { itemDuration, itemEnd, itemSpeed } from '../../../shared/timeline.ts';
import type { Clip, ProjectData } from '../../../shared/types.ts';
import { begin, commit, edit, findItem, importFiles, live, redo, set, state, toast, undo, useStore, type Kind, type Ref } from '../store.ts';
import * as ops from '../ops.ts';
import { player } from '../engine/player.ts';
import { ContextMenu, Icon, IconButton, clock, track, type MenuItem } from './common.tsx';
import { artVersion, drawItemArt } from './timelineArt.ts';

const HEAD = 118;
const PAD = 12; // space before time 0

interface Row { key: string; type: 'title' | 'caption' | 'fx' | 'overlay' | 'main' | 'audio'; lane: number; height: number; label: string; items: { kind: Kind; item: any }[] }

/** Puts overlapping titles or effects on separate rows. */
function pack(items: any[]): any[][] {
  const rows: any[][] = [];
  for (const it of [...items].sort((a, b) => a.start - b.start)) {
    let row = rows.find((r) => r[r.length - 1].end <= it.start + 1e-4);
    if (!row) rows.push((row = []));
    row.push(it);
  }
  return rows;
}

/**
 * There is always one empty track above the overlays and one below the sounds to drag into.
 * `base` is the project as it was when a drag began: the tracks stay as they were then, so
 * rows never shift under the pointer while something is being dragged.
 */
function buildRows(p: ProjectData, base: ProjectData = p): Row[] {
  const rows: Row[] = [];
  const small = (type: Row['type'], kind: Kind, label: string, list: any[]) => {
    pack(list).forEach((r, i) => rows.push({ key: `${type}${i}`, type, lane: i, height: 26, label: i ? '' : label, items: r.map((item) => ({ kind, item })) }));
  };
  small('title', 'title', 'Titles', p.titles);
  if (p.captions?.length) rows.push({ key: 'cap', type: 'caption', lane: 0, height: 26, label: 'Captions', items: p.captions.map((item) => ({ kind: 'caption', item })) });
  small('fx', 'effect', 'Effects', p.effects ?? []);
  const topOverlay = Math.max(0, ...(p.overlays ?? []).map((c) => c.lane ?? 1));
  const spareOverlay = 1 + Math.max(0, ...(base.overlays ?? []).map((c) => c.lane ?? 1));
  for (let lane = Math.max(topOverlay, spareOverlay); lane >= 1; lane--) {
    const items = (p.overlays ?? []).filter((c) => (c.lane ?? 1) === lane).map((item) => ({ kind: 'overlay' as Kind, item }));
    rows.push({ key: `v${lane + 1}`, type: 'overlay', lane, height: items.length ? 46 : 26, label: `V${lane + 1}`, items });
  }
  rows.push({ key: 'v1', type: 'main', lane: 0, height: 72, label: 'Main', items: p.clips.map((item) => ({ kind: 'clip', item })) });
  const topAudio = Math.max(-1, ...p.audio.map((c) => c.lane ?? 0));
  const spareAudio = 1 + Math.max(-1, ...base.audio.map((c) => c.lane ?? 0));
  for (let lane = 0; lane <= Math.max(topAudio, spareAudio); lane++) {
    const items = p.audio.filter((c) => (c.lane ?? 0) === lane).map((item) => ({ kind: 'audio' as Kind, item }));
    rows.push({ key: `a${lane + 1}`, type: 'audio', lane, height: items.length ? 40 : 26, label: `A${lane + 1}`, items });
  }
  return rows;
}

const snapPoints = (p: ProjectData, skip: Set<string>): number[] => {
  const out = [0, player.time];
  for (const [list, kind] of [[p.clips, 'clip'], [p.overlays ?? [], 'overlay'], [p.audio, 'audio'], [p.titles, 'title'], [p.captions ?? [], 'caption'], [p.effects ?? [], 'effect']] as [any[], Kind][]) {
    for (const it of list) if (!skip.has(`${kind}:${it.id}`)) out.push(it.start, ops.endOf(kind, it));
  }
  for (const m of p.markers ?? []) out.push(m.t);
  return out;
};

export function Timeline() {
  const s = useStore();
  const p = s.project!;
  const pps = s.zoom;
  const scroller = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 1200 });
  const [dragBase, setDragBase] = useState<ProjectData | null>(null);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [drop, setDrop] = useState<{ row: string; t: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | null)[] } | null>(null);
  const rows = buildRows(p, dragBase ?? p);
  const duration = player.duration();
  const width = Math.max(view.width - HEAD, (duration + 10) * pps + PAD);
  const x = (t: number) => PAD + t * pps;
  const timeAt = (clientX: number) => {
    const r = scroller.current!.getBoundingClientRect();
    return Math.max(0, (clientX - r.left + scroller.current!.scrollLeft - HEAD - PAD) / pps);
  };
  const frame = 1 / p.fps;
  const toFrame = (t: number) => Math.round(t / frame) * frame;

  const snap = (t: number, points: number[]): number | null => {
    if (!state.snapping) return null;
    let best: number | null = null;
    for (const q of points) if (Math.abs(q - t) * pps < 8 && (best === null || Math.abs(q - t) < Math.abs(best - t))) best = q;
    return best;
  };

  // ---- view size, scrolling and zoom ----
  useLayoutEffect(() => {
    const el = scroller.current!;
    const update = () => setView({ left: el.scrollLeft, width: el.clientWidth });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    let raf = 0;
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };
    el.addEventListener('scroll', onScroll);
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const t = timeAt(e.clientX);
      const z = Math.min(400, Math.max(1, state.zoom * Math.exp(-e.deltaY * 0.008)));
      const at = e.clientX - el.getBoundingClientRect().left - HEAD - PAD;
      set({ zoom: z });
      requestAnimationFrame(() => { el.scrollLeft = t * z - at; });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('scroll', onScroll); el.removeEventListener('wheel', onWheel); };
  }, []);

  // the playhead moves without re-rendering the timeline
  useEffect(() => {
    const off = player.onTime((t) => {
      const el = head.current, sc = scroller.current;
      if (!el || !sc) return;
      const px = PAD + t * state.zoom;
      el.style.transform = `translateX(${px}px)`;
      if (player.playing) {
        const visible = sc.clientWidth - HEAD;
        if (px - sc.scrollLeft > visible - 30 || px < sc.scrollLeft) sc.scrollLeft = px - 80;
      }
    });
    player.ensureVisible = () => {
      const sc = scroller.current!;
      const px = PAD + player.time * state.zoom, visible = sc.clientWidth - HEAD;
      if (px - sc.scrollLeft > visible - 40 || px - sc.scrollLeft < 0) sc.scrollLeft = px - visible / 3;
    };
    return () => { off(); };
  }, [pps]);

  const fit = () => {
    const d = player.duration() || 10;
    set({ zoom: Math.min(400, Math.max(1, (scroller.current!.clientWidth - HEAD - PAD - 60) / d)) });
    scroller.current!.scrollLeft = 0;
  };
  useEffect(() => {
    const h = () => fit();
    addEventListener('cr:fit', h);
    return () => removeEventListener('cr:fit', h);
  }, []);
  useEffect(() => { if (duration > 0) requestAnimationFrame(() => { if (player.duration() * state.zoom > scroller.current!.clientWidth - HEAD) fit(); }); }, [p.id]);

  const scrub = (e: PointerEvent) => {
    player.pause();
    const go = (ev: PointerEvent) => {
      let t = timeAt(ev.clientX);
      const sn = ev.shiftKey ? null : snap(t, snapPoints(state.project!, new Set()).filter((q) => q !== player.time));
      if (sn !== null) t = sn;
      player.seek(t);
    };
    go(e);
    track(e, go, undefined, 1);
  };

  // ---- moving items ----
  const startMove = (e: PointerEvent, ref: Ref) => {
    const base = state.project!;
    const refs = state.selection;
    const primary = findItem(base, ref);
    if (base.tracks?.[ops.trackKey(ref.kind, primary)]?.locked) return;
    const grab = timeAt(e.clientX) - primary.start;
    const points = snapPoints(base, new Set(refs.map((r) => `${r.kind}:${r.id}`)));
    const minStart = Math.min(...refs.map((r) => findItem(base, r)?.start ?? Infinity));
    let started = false;
    track(e, (ev) => {
      if (!started) { started = true; begin(); setDragBase(base); player.pause(); }
      let start = timeAt(ev.clientX) - grab;
      const len = ops.endOf(ref.kind, primary) - primary.start;
      let line: number | null = null;
      const a = snap(start, points), b = snap(start + len, points);
      if (a !== null && (b === null || Math.abs(a - start) <= Math.abs(b - start - len))) { start = a; line = a; }
      else if (b !== null) { start = b - len; line = b; }
      start = Math.max(0, toFrame(start));
      setSnapLine(line);
      const rowEl = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => (el as HTMLElement).dataset?.row) as HTMLElement | undefined;
      const rowType = rowEl?.dataset.type, lane = Number(rowEl?.dataset.lane ?? 0);
      live((d) => {
        const it = findItem(d, ref);
        if (refs.length > 1) {
          const dt = Math.max(-minStart, start - primary.start);
          for (const r of refs) {
            const o = findItem(d, r);
            if (!o) continue;
            const l = o.end !== undefined ? o.end - o.start : 0;
            o.start += dt;
            if (o.end !== undefined) o.end = o.start + l;
          }
          return;
        }
        if (ref.kind === 'clip' || ref.kind === 'overlay') {
          const toMain = rowType === 'main' ? true : rowType === 'overlay' ? false : ref.kind === 'clip';
          const list = ref.kind === 'clip' ? d.clips : d.overlays!;
          if (ref.kind === 'clip' && toMain && !state.magnetic) { list.splice(list.indexOf(it), 1); }
          else if (ref.kind === 'clip') { list.splice(list.indexOf(it), 1); if (state.magnetic) ops.ripple(d, ops.endOf('clip', it), -itemDuration(it)); }
          else list.splice(list.indexOf(it), 1);
          if (toMain) {
            delete it.lane;
            if (ref.kind === 'overlay') { delete it.scale; delete it.x; delete it.y; delete it.animIn; delete it.animOut; delete it.radius; delete it.border; delete it.shadow; }
            const end = d.clips.reduce((m, c) => Math.max(m, itemEnd(c)), 0);
            let at = start;
            if (state.magnetic) {
              // drop between the clips, by where the middle of the dragged clip is
              const mid = start + len / 2;
              const after = [...d.clips].sort((q, w) => q.start - w.start).find((c) => mid < c.start + itemDuration(c) / 2);
              at = after ? after.start : end;
            }
            delete it.transition;
            if (ref.kind === 'clip' && primary.transition && Math.abs(at - primary.start) < 1e-3) it.transition = primary.transition;
            ops.insertMain(d, it, at);
          } else {
            const overlays = (d.overlays ??= []);
            delete it.transition;
            it.start = start;
            it.lane = ops.freeLane(overlays, start, start + len, rowType === 'overlay' ? lane : (it.lane ?? 1), 'overlay');
            overlays.push(it);
          }
          return;
        }
        it.start = start;
        if (it.end !== undefined) it.end = start + len;
        if (ref.kind === 'audio') it.lane = ops.freeLane(d.audio, start, start + len, rowType === 'audio' ? lane : (it.lane ?? 0), 'audio', it);
      });
      // an item that changed rows is now of another kind
      if ((ref.kind === 'clip' && state.project!.overlays?.some((o) => o.id === ref.id)) || (ref.kind === 'overlay' && state.project!.clips.some((o) => o.id === ref.id))) {
        const kind = state.project!.clips.some((o) => o.id === ref.id) ? 'clip' : 'overlay';
        state.selection = [{ kind, id: ref.id }];
      } else state.selection = refs;
    }, () => {
      setSnapLine(null);
      setDragBase(null);
      if (started) commit();
      else if (!e.shiftKey && !e.metaKey) ops.select([ref]);
    });
  };

  // ---- trimming ----
  const startTrim = (e: PointerEvent, ref: Ref, side: 'l' | 'r') => {
    e.stopPropagation();
    player.pause();
    ops.select([ref]);
    const base = state.project!;
    const orig = findItem(base, ref);
    if (base.tracks?.[ops.trackKey(ref.kind, orig)]?.locked) return;
    const t0 = timeAt(e.clientX);
    const points = snapPoints(base, new Set([`${ref.kind}:${ref.id}`]));
    begin();
    track(e, (ev) => {
      let dt = timeAt(ev.clientX) - t0;
      const end = ops.endOf(ref.kind, orig);
      const edge = side === 'l' ? orig.start : end;
      const sn = snap(edge + dt, points);
      setSnapLine(sn);
      dt = (sn ?? toFrame(edge + dt)) - edge;
      let show = edge;
      live((d) => {
        const it = findItem(d, ref);
        if (!ops.isMediaKind(ref.kind)) {
          if (side === 'l') show = it.start = Math.max(0, Math.min(orig.end - 0.1, orig.start + dt));
          else { it.end = Math.max(orig.start + 0.1, orig.end + dt); show = it.end - frame; }
          return;
        }
        const m = state.media.get(it.mediaId);
        const still = m?.type === 'image' || it.freezeAt != null;
        const speed = still ? 1 : itemSpeed(orig);
        const len = itemDuration(orig);
        const ripples = ref.kind === 'clip' && state.magnetic;
        const others = d.clips.filter((c) => c.id !== it.id);
        if (side === 'r') {
          let max = still ? 3600 : ((m?.duration ?? orig.out) - orig.in) / speed;
          if (ref.kind === 'clip' && !ripples) max = Math.min(max, ...others.filter((c) => c.start >= end - 1e-3).map((c) => c.start - orig.start));
          const next = Math.max(0.1, Math.min(max, len + dt));
          it.out = orig.in + next * speed;
          if (ripples) ops.ripple(d, end, next - len, new Set([it]));
          show = orig.start + next - frame;
        } else {
          let min = still ? -3600 : -orig.in / speed;
          if (!ripples) min = Math.max(min, -orig.start);
          if (ref.kind === 'clip' && !ripples) min = Math.max(min, ...others.filter((c) => itemEnd(c) <= orig.start + 1e-3).map((c) => itemEnd(c) - orig.start));
          const cut = Math.max(min, Math.min(len - 0.1, dt));
          if (still) it.out = orig.out - cut;
          else it.in = orig.in + cut * speed;
          if (ripples) { ops.ripple(d, end, -cut, new Set([it])); show = orig.start; }
          else show = it.start = orig.start + cut;
        }
      });
      player.seek(Math.max(0, show));
    }, () => { setSnapLine(null); commit(); }, 2);
  };

  const onItemDown = (e: PointerEvent, ref: Ref) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (state.tool === 'blade') return ops.splitAt(toFrame(snap(timeAt(e.clientX), [player.time]) ?? timeAt(e.clientX)), [ref]);
    const has = state.selection.some((r) => r.kind === ref.kind && r.id === ref.id);
    if (e.shiftKey || e.metaKey) {
      ops.select(has ? state.selection.filter((r) => !(r.kind === ref.kind && r.id === ref.id)) : [...state.selection, ref]);
      if (has) return;
    } else if (!has) ops.select([ref]);
    startMove(e, ref);
  };

  const onLaneDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const content = scroller.current!.querySelector('.tl-content') as HTMLElement;
    const origin = content.getBoundingClientRect();
    const sx = e.clientX - origin.left, sy = e.clientY - origin.top;
    const keep = e.shiftKey || e.metaKey ? [...state.selection] : [];
    if (!keep.length) ops.select([]);
    track(e, (ev) => {
      const o = content.getBoundingClientRect();
      const ex = ev.clientX - o.left, ey = ev.clientY - o.top;
      const box = { x: Math.min(sx, ex), y: Math.min(sy, ey), w: Math.abs(ex - sx), h: Math.abs(ey - sy) };
      setMarquee(box);
      const hits: Ref[] = [...keep];
      for (const el of content.querySelectorAll<HTMLElement>('.item')) {
        const r = el.getBoundingClientRect();
        if (r.right - o.left > box.x && r.left - o.left < box.x + box.w && r.bottom - o.top > box.y && r.top - o.top < box.y + box.h) {
          const [kind, id] = el.dataset.ref!.split(':');
          if (!hits.some((h) => h.id === id && h.kind === kind)) hits.push({ kind: kind as Kind, id });
        }
      }
      ops.select(hits);
    }, (_ev, moved) => {
      setMarquee(null);
      if (!moved) { player.pause(); player.seek(timeAt(e.clientX)); }
    });
  };

  const context = (e: MouseEvent, ref: Ref | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (ref && !state.selection.some((r) => r.id === ref.id && r.kind === ref.kind)) ops.select([ref]);
    const t = toFrame(timeAt(e.clientX));
    const item = ref ? findItem(state.project!, ref) : null;
    const m = item?.mediaId ? state.media.get(item.mediaId) : null;
    const items: (MenuItem | null)[] = ref ? [
      { label: 'Split at playhead', key: 'S', run: () => ops.splitAt(player.time, state.selection) },
      { label: 'Copy', key: '⌘C', run: ops.copy },
      { label: 'Cut', key: '⌘X', run: ops.cut },
      { label: 'Paste at playhead', key: '⌘V', run: () => ops.paste() },
      { label: 'Duplicate', key: '⌘D', run: ops.duplicate },
      null,
    ] : [{ label: 'Paste here', key: '⌘V', run: () => ops.paste(t) }, { label: 'Add marker here', key: 'M', run: () => ops.addMarker(t) }, { label: 'Undo', key: '⌘Z', run: undo }, { label: 'Redo', key: '⇧⌘Z', run: redo }];
    if (ref && (ref.kind === 'clip' || ref.kind === 'overlay') && m?.type === 'video') {
      items.push({ label: 'Detach sound', disabled: !m.hasAudio || item.muted, run: () => ops.detachAudio(ref) });
      if (ref.kind === 'clip') items.push({ label: 'Hold frame at playhead', key: 'H', run: ops.freezeFrame });
    }
    if (ref) items.push({ label: 'Delete and close gap', key: '⌫', run: () => ops.remove(state.selection, true) }, { label: 'Delete, leave gap', key: '⇧⌫', run: () => ops.remove(state.selection, false) });
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  // ---- dropping from the library or the desktop ----
  const dragTarget = (e: DragEvent) => {
    const row = (e.target as HTMLElement).closest?.('[data-row]') as HTMLElement | null;
    let t = toFrame(timeAt(e.clientX));
    t = snap(t, snapPoints(state.project!, new Set())) ?? t;
    return { row: row?.dataset.row ?? 'v1', type: row?.dataset.type ?? 'main', lane: Number(row?.dataset.lane ?? 0), t };
  };
  const onDragOver = (e: DragEvent) => {
    const types = e.dataTransfer!.types;
    if (!types.includes('application/x-media') && !types.includes('Files')) return;
    e.preventDefault();
    const d = dragTarget(e);
    setDrop({ row: d.row, t: d.t });
  };
  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDrop(null);
    dispatchEvent(new Event('cr:dropdone'));
    const d = dragTarget(e);
    const target: ops.Target = { kind: d.type === 'overlay' ? 'overlay' : d.type === 'audio' ? 'audio' : 'main', lane: d.type === 'overlay' || d.type === 'audio' ? d.lane : undefined, at: d.t };
    if (d.type === 'title' || d.type === 'fx' || d.type === 'caption') { target.kind = 'overlay'; target.lane = 1; }
    const id = e.dataTransfer!.getData('application/x-media');
    if (id) return ops.addMedia(id, target);
    let at = d.t;
    for (const m of await importFiles([...e.dataTransfer!.files])) {
      ops.addMedia(m.id, { ...target, at });
      at += ops.mediaLength(m.id);
    }
  };

  // ---- drawing ----
  const step = [1 / p.fps, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((v) => v * pps >= 70) ?? 1200;
  const ticks: number[] = [];
  for (let t = Math.floor(Math.max(0, view.left - PAD) / pps / step) * step; t * pps < view.left + view.width; t += step) ticks.push(t);

  const sorted = [...p.clips].sort((a, b) => a.start - b.start);
  const joins = sorted.filter((c, i) => i > 0 && Math.abs(itemEnd(sorted[i - 1]) - c.start) < 0.002);
  const selected = new Set(s.selection.map((r) => `${r.kind}:${r.id}`));
  const sel = s.selection.length > 0;

  const renderItem = (row: Row, { kind, item }: { kind: Kind; item: any }) => {
    const start = item.start, end = ops.endOf(kind, item);
    const left = x(start), w = Math.max(2, (end - start) * pps);
    if (left + w < view.left - 200 || left > view.left + view.width + 200) return null;
    const ref = { kind, id: item.id };
    const key = `${kind}:${item.id}`;
    const media = ops.isMediaKind(kind) ? s.media.get(item.mediaId) : null;
    const label = media ? media.name : kind === 'title' || kind === 'caption' ? item.text : effectName(item.type);
    return (
      <div key={key} data-ref={key} class={`item ${kind}${selected.has(key) ? ' sel' : ''}${media ? '' : ' plain'}${media?.type === 'image' ? ' image' : ''}`}
        style={{ left, width: w, height: row.height - 4 }} title={label}
        onPointerDown={(e) => onItemDown(e, ref)} onContextMenu={(e) => context(e, ref)}
        onDblClick={() => { player.pause(); if (player.time < start || player.time >= end) player.seek(start + Math.min(0.6, (end - start) / 2)); }}>
        {media && <ItemArt item={item} kind={kind} left={left} width={w} height={row.height - 6} pps={pps} view={view} />}
        <span class="label">
          {label}
          {media && item.speed && item.speed !== 1 ? <em>{item.speed}×</em> : null}
          {item.freezeAt != null ? <em>hold</em> : null}
          {media?.status === 'processing' ? <em>preparing {Math.round(media.progress * 100)}%</em> : null}
          {media && item.muted ? <Icon n="mute" size={11} /> : null}
          {!media && ops.isMediaKind(kind) ? <em>missing file</em> : null}
        </span>
        {media && (item.fadeIn > 0 || item.fadeOut > 0 || selected.has(key)) && (
          <Fades item={item} kind={kind} pps={pps} width={w} height={row.height - 4} selected={selected.has(key)} />
        )}
        <div class="trim l" onPointerDown={(e) => e.button === 0 && startTrim(e, ref, 'l')} />
        <div class="trim r" onPointerDown={(e) => e.button === 0 && startTrim(e, ref, 'r')} />
      </div>
    );
  };

  const trackToggle = (key: string, prop: 'muted' | 'hidden' | 'locked') => edit((d) => {
    const t = ((d.tracks ??= {})[key] ??= {});
    if (t[prop]) delete t[prop]; else t[prop] = true;
  });

  return (
    <section class="timeline" aria-label="Timeline">
      <div class="tl-bar">
        <div class="group">
          <IconButton n="cursor" title="Select tool (A)" active={s.tool === 'select'} onClick={() => set({ tool: 'select' })} />
          <IconButton n="blade" title="Blade tool (B)" active={s.tool === 'blade'} onClick={() => set({ tool: 'blade' })} />
        </div>
        <div class="group">
          <IconButton n="split" title="Split at playhead (S)" onClick={() => ops.splitAt(player.time, state.selection)} />
          <IconButton n="trimL" title="Trim start to playhead (Q)" onClick={() => ops.trimToPlayhead('start')} />
          <IconButton n="trimR" title="Trim end to playhead (W)" onClick={() => ops.trimToPlayhead('end')} />
          <IconButton n="trash" title="Delete (⌫)" disabled={!sel} onClick={() => ops.remove()} />
          <IconButton n="copy" title="Duplicate (⌘D)" disabled={!sel} onClick={ops.duplicate} />
          <IconButton n="camera" title="Hold frame at playhead (H)" onClick={ops.freezeFrame} />
          <IconButton n="marker" title="Add or remove marker (M)" onClick={() => ops.addMarker()} />
        </div>
        <div class="spacer" />
        <div class="group">
          <IconButton n="magnet" label="Ripple" title="Ripple editing: deleting and trimming on the main track closes and opens gaps by itself" active={s.magnetic} onClick={() => { set({ magnetic: !s.magnetic }); toast(state.magnetic ? 'Ripple editing on' : 'Ripple editing off'); }} />
          <IconButton n="snap" label="Snap" title="Snapping (N)" active={s.snapping} onClick={() => set({ snapping: !s.snapping })} />
        </div>
        <div class="group zoom">
          <Icon n="zoomIn" />
          <input type="range" aria-label="Timeline zoom" min="0" max="1" step="0.001" value={Math.log(pps) / Math.log(400)} onInput={(e) => {
            const z = Math.exp(Number(e.currentTarget.value) * Math.log(400));
            const sc = scroller.current!, mid = (sc.scrollLeft + (sc.clientWidth - HEAD) / 2 - PAD) / state.zoom;
            const anchor = player.time * state.zoom >= sc.scrollLeft && player.time * state.zoom <= sc.scrollLeft + sc.clientWidth - HEAD ? player.time : mid;
            const off = anchor * state.zoom - sc.scrollLeft;
            set({ zoom: z });
            requestAnimationFrame(() => { sc.scrollLeft = anchor * z - off; });
          }} />
          <IconButton n="fit" title="Fit the whole video (⇧Z)" onClick={fit} />
        </div>
      </div>
      <div class="tl-scroll" ref={scroller} onDragOver={onDragOver} onDragLeave={(e) => { if (!scroller.current!.contains(e.relatedTarget as Node)) setDrop(null); }} onDrop={onDrop}>
        <div class={`tl-content tool-${s.tool}`} style={{ width: width + HEAD }}>
          <div class="ruler-row">
            <div class="corner">{clock(duration)}</div>
            <div class="ruler" style={{ width }} onPointerDown={(e) => e.button === 0 && scrub(e)} onContextMenu={(e) => context(e, null)}>
              {ticks.map((t) => <div class="tick" style={{ left: x(t) }}><span>{step < 1 ? clock(t, p.fps) : clock(t)}</span></div>)}
              {(p.markers ?? []).map((m) => (
                <button class="marker" style={{ left: x(m.t) }} title={m.label || `Marker at ${clock(m.t, p.fps)}`}
                  onPointerDown={(e) => { e.stopPropagation(); player.pause(); player.seek(m.t); }}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); edit((d) => { d.markers = d.markers!.filter((q) => q.id !== m.id); }); }} />
              ))}
              <div class="end-flag" style={{ left: x(duration) }} />
            </div>
          </div>
          {rows.map((row) => {
            const state_ = p.tracks?.[row.type === 'main' ? 'v1' : row.type === 'title' ? 'titles' : row.type === 'caption' ? 'captions' : row.type === 'fx' ? 'fx' : row.key] ?? {};
            const key = row.type === 'main' ? 'v1' : row.type === 'title' ? 'titles' : row.type === 'caption' ? 'captions' : row.type === 'fx' ? 'fx' : row.key;
            return (
              <div class={`row ${row.type}${state_.hidden || state_.muted ? ' off' : ''}${state_.locked ? ' locked' : ''}`} key={row.key} style={{ height: row.height }}>
                <div class="head">
                  <span>{row.label}</span>
                  {row.label && (
                    <span class="toggles">
                      {row.type !== 'audio' && <IconButton size={12} n={state_.hidden ? 'eyeOff' : 'eye'} title="Show or hide this track" active={state_.hidden} onClick={() => trackToggle(key, 'hidden')} />}
                      {(row.type === 'audio' || row.type === 'main' || row.type === 'overlay') && <IconButton size={12} n={state_.muted ? 'mute' : 'vol'} title="Mute this track" active={state_.muted} onClick={() => trackToggle(key, 'muted')} />}
                      <IconButton size={12} n={state_.locked ? 'lock' : 'unlock'} title="Lock this track" active={state_.locked} onClick={() => trackToggle(key, 'locked')} />
                    </span>
                  )}
                </div>
                <div class="lane" data-row={row.key} data-type={row.type} data-lane={row.lane} style={{ width }} onPointerDown={onLaneDown} onContextMenu={(e) => context(e, null)}>
                  {row.items.map((i) => renderItem(row, i))}
                  {row.type === 'main' && !row.items.length && <div class="hint" style={{ left: view.left + 24 }}>Drag videos and pictures here, or double-click them in the library</div>}
                  {row.type === 'main' && joins.map((c) => (
                    <button key={c.id} class={`join${c.transition ? ' has' : ''}`} style={{ left: x(c.start) }} title={c.transition ? `Transition: ${c.transition.type}` : 'Add a transition'}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => { if (!c.transition) ops.setTransition(c.id, 'dissolve'); else ops.select([{ kind: 'clip', id: c.id }]); set({ panel: 'transitions' }); }}>
                      <Icon n="transition" size={11} />
                    </button>
                  ))}
                  {row.type === 'main' && joins.filter((c) => c.transition).map((c) => <div class="trspan" style={{ left: x(c.start - c.transition!.duration / 2), width: c.transition!.duration * pps }} />)}
                  {drop?.row === row.key && <div class="dropline" style={{ left: x(drop.t) }} />}
                </div>
              </div>
            );
          })}
          <div class="tl-rest" onPointerDown={onLaneDown}><div class="head" /></div>
          {snapLine !== null && <div class="snapline" style={{ left: HEAD + x(snapLine) }} />}
          <div class="playhead" ref={head} style={{ left: HEAD }}><i onPointerDown={(e) => { e.stopPropagation(); scrub(e); }} /></div>
          {marquee && <div class="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        </div>
      </div>
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </section>
  );
}

export const effectName = (t: string) => ({ blur: 'Blur area', pixelate: 'Pixelate area', spotlight: 'Spotlight', zoom: 'Zoom in', rect: 'Box', ellipse: 'Circle', arrow: 'Arrow', highlight: 'Highlighter', progress: 'Progress bar' } as any)[t] ?? t;

function ItemArt({ item, kind, left, width, height, pps, view }: { item: Clip; kind: Kind; left: number; width: number; height: number; pps: number; view: { left: number; width: number } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const s = useStore();
  // only the part that is on screen is drawn, in steps so that scrolling is cheap
  const offset = Math.max(0, Math.floor((view.left - left - 200) / 200) * 200);
  const w = Math.min(width - offset, view.width + 600);
  const m = s.media.get(item.mediaId);
  useLayoutEffect(() => {
    if (ref.current && w > 0) drawItemArt(ref.current, item, offset, w, height, pps, kind);
  }, [item.mediaId, item.in, item.out, item.speed, item.volume, item.muted, item.freezeAt, item.denoise, item.enhance, offset, w, height, pps, m?.status, artVersion]);
  return <canvas ref={ref} style={{ left: offset, width: Math.max(0, w), height }} />;
}

/** Fade handles at the top corners of a clip. */
function Fades({ item, kind, pps, width, height, selected }: { item: any; kind: Kind; pps: number; width: number; height: number; selected: boolean }) {
  const a = item.fadeIn * pps, b = item.fadeOut * pps;
  const drag = (e: PointerEvent, side: 'fadeIn' | 'fadeOut') => {
    e.stopPropagation();
    if (e.button !== 0) return;
    begin();
    const ref = { kind, id: item.id };
    track(e, (_ev, dx) => {
      live((d) => {
        const it = findItem(d, ref);
        it[side] = Math.max(0, Math.min(itemDuration(it), item[side] + (side === 'fadeIn' ? dx : -dx) / pps));
      });
    }, () => commit(), 2);
  };
  return (
    <>
      <svg class="fadeshape" width={width} height={height}>
        {a > 0 && <path d={`M0 0H${a}L0 ${height}Z`} />}
        {b > 0 && <path d={`M${width} 0H${width - b}L${width} ${height}Z`} />}
      </svg>
      {selected && width > 30 && <b class="fadegrip" style={{ left: Math.min(Math.max(a, 9), width - 9) }} title="Fade in" onPointerDown={(e) => drag(e, 'fadeIn')} />}
      {selected && width > 30 && <b class="fadegrip" style={{ left: Math.max(Math.min(width - b, width - 9), 9) }} title="Fade out" onPointerDown={(e) => drag(e, 'fadeOut')} />}
    </>
  );
}
