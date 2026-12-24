import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { captionTitle, clipBox, layoutText, DEFAULT_CAPTION } from '../../../shared/render.ts';
import { itemEnd, keyed } from '../../../shared/timeline.ts';
import type { ProjectData, Title } from '../../../shared/types.ts';
import { begin, commit, edit, findItem, live, state, useStore, type Kind, type Ref } from '../store.ts';
import * as ops from '../ops.ts';
import { player } from '../engine/player.ts';
import { IconButton, clock, track } from './common.tsx';

/** A visible item's rectangle, in parts of the picture. */
interface Box { ref: Ref; cx: number; cy: number; w: number; h: number; rot: number }

const measure = document.createElement('canvas').getContext('2d')!;

/** Sets a property; if it is animated, the change goes into a keyframe at the current time. */
export function setProp(item: any, prop: string, value: number, localTime: number) {
  const list = item.keyframes?.[prop];
  if (list?.length) {
    const at = list.find((k: any) => Math.abs(k.t - localTime) < 0.04);
    if (at) at.v = value;
    else { list.push({ t: localTime, v: value }); list.sort((a: any, b: any) => a.t - b.t); }
  } else item[prop] = value;
}

function boxes(p: ProjectData, t: number): Box[] {
  const W = p.width, H = p.height;
  const out: Box[] = [];
  const active = (a: number, b: number) => t >= a - 1e-6 && t < b - 1e-6;
  const clipBoxes = (list: any[], kind: Kind) => {
    for (const c of list) {
      const m = state.media.get(c.mediaId);
      if (!m?.width || !active(c.start, itemEnd(c))) continue;
      const b = clipBox(c, m, W, H, t);
      out.push({ ref: { kind, id: c.id }, cx: b.cx / W, cy: b.cy / H, w: b.w / W, h: b.h / H, rot: b.rotation });
    }
  };
  clipBoxes(p.clips, 'clip');
  clipBoxes([...(p.overlays ?? [])].sort((a, b) => (a.lane ?? 1) - (b.lane ?? 1)), 'overlay');
  for (const e of p.effects ?? []) if (active(e.start, e.end) && e.type !== 'progress') out.push({ ref: { kind: 'effect', id: e.id }, cx: e.x, cy: e.y, w: e.w, h: e.h, rot: e.rotation ?? 0 });
  const text = (tt: Title, ref: Ref) => {
    const L = layoutText(measure, tt, W, H);
    const local = t - tt.start;
    const k = keyed(tt.keyframes?.scale, local, 1);
    const pad = (tt.bg?.pad ?? 0.08) * L.px * 2;
    out.push({ ref, cx: keyed(tt.keyframes?.x, local, tt.x), cy: keyed(tt.keyframes?.y, local, tt.y), w: ((L.width + pad) * k) / W, h: ((L.height + pad / 2) * k) / H, rot: keyed(tt.keyframes?.rotation, local, tt.rotation ?? 0) });
  };
  for (const tt of p.titles) if (active(tt.start, tt.end)) text(tt, { kind: 'title', id: tt.id });
  for (const c of p.captions ?? []) if (active(c.start, c.end)) text(captionTitle(c, p.captionStyle, p.width, p.height), { kind: 'caption', id: c.id });
  return out;
}

const inside = (b: Box, x: number, y: number, W: number, H: number) => {
  const a = (-b.rot * Math.PI) / 180;
  const dx = (x - b.cx) * W, dy = (y - b.cy) * H;
  const rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(rx) <= (b.w * W) / 2 && Math.abs(ry) <= (b.h * H) / 2;
};

export function Preview() {
  const s = useStore();
  const p = s.project!;
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const timeEl = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLElement>(null);
  const scrub = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ w: 640, h: 360 });
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [guide, setGuide] = useState<{ x?: boolean; y?: boolean }>({});
  const [full, setFull] = useState(false);

  useLayoutEffect(() => {
    const fit = () => {
      const r = area.current!.getBoundingClientRect();
      const k = Math.min((r.width - 24) / p.width, (r.height - 16) / p.height);
      setSize({ w: Math.max(10, Math.floor(p.width * k)), h: Math.max(10, Math.floor(p.height * k)) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(area.current!);
    return () => ro.disconnect();
  }, [p.width, p.height]);

  useLayoutEffect(() => {
    const c = canvas.current!;
    const dpr = devicePixelRatio || 1;
    // enough for the screen, never more than the video itself
    const k = Math.min(1, (size.w * dpr) / p.width, 1280 / Math.max(p.width, p.height));
    c.width = Math.round(p.width * k);
    c.height = Math.round(p.height * k);
    player.canvas = c;
    player.invalidate();
  }, [size.w, size.h, p.width, p.height]);

  useEffect(() => {
    let last = 0;
    const off = player.onTime((t) => {
      if (timeEl.current) timeEl.current.textContent = clock(t, state.project?.fps);
      if (scrub.current) scrub.current.value = String(t);
      setPlaying(player.playing);
      // the handles only need to follow while standing still
      if (!player.playing) { setTime(t); last = t; }
      else if (Math.abs(t - last) > 0.5) { setTime(t); last = t; }
    });
    player.onDraw = () => {
      const lv = player.audio.level();
      if (meter.current) meter.current.style.width = `${Math.min(100, Math.sqrt(lv) * 100)}%`;
    };
    const fs = () => setFull(!!document.fullscreenElement);
    addEventListener('fullscreenchange', fs);
    return () => { off(); removeEventListener('fullscreenchange', fs); };
  }, []);

  const t = Math.floor(time * p.fps + 0.01) / p.fps + 0.0005;
  const all = boxes(p, Math.min(t, Math.max(0, player.duration() - 0.5 / p.fps)));
  const sel = s.selection.length === 1 ? all.find((b) => b.ref.id === s.selection[0].id && b.ref.kind === s.selection[0].kind) : undefined;

  const point = (e: PointerEvent | MouseEvent) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, r };
  };
  const hit = (e: PointerEvent | MouseEvent) => {
    const { x, y } = point(e);
    for (let i = all.length - 1; i >= 0; i--) if (inside(all[i], x, y, p.width, p.height)) return all[i];
    return null;
  };

  const localTime = (item: any) => Math.max(0, player.time - item.start);

  const dragMove = (e: PointerEvent, ref: Ref) => {
    const base = state.project!;
    const item = findItem(base, ref);
    const box = all.find((b) => b.ref.id === ref.id && b.ref.kind === ref.kind)!;
    const r = stage.current!.getBoundingClientRect();
    const lt = localTime(item);
    begin();
    track(e, (ev, dx, dy) => {
      let cx = box.cx + dx / r.width, cy = box.cy + dy / r.height;
      const g: { x?: boolean; y?: boolean } = {};
      if (!ev.shiftKey && Math.abs(cx - 0.5) * r.width < 7) { cx = 0.5; g.x = true; }
      if (!ev.shiftKey && Math.abs(cy - 0.5) * r.height < 7) { cy = 0.5; g.y = true; }
      setGuide(g);
      live((d) => {
        if (ref.kind === 'caption') { d.captionStyle = { ...DEFAULT_CAPTION, ...d.captionStyle, x: cx, y: cy }; return; }
        const it = findItem(d, ref);
        const offset = ref.kind === 'clip' || ref.kind === 'overlay';
        setProp(it, 'x', offset ? cx - 0.5 : cx, lt);
        setProp(it, 'y', offset ? cy - 0.5 : cy, lt);
      });
    }, () => { setGuide({}); commit(); });
  };

  const dragScale = (e: PointerEvent) => {
    e.stopPropagation();
    const box = sel!;
    const ref = box.ref;
    const item = findItem(state.project!, ref);
    const r = stage.current!.getBoundingClientRect();
    const cx = r.left + box.cx * r.width, cy = r.top + box.cy * r.height;
    const d0 = Math.max(10, Math.hypot(e.clientX - cx, e.clientY - cy));
    const lt = localTime(item);
    begin();
    track(e, (ev) => {
      const k = Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0;
      live((d) => {
        if (ref.kind === 'caption') { d.captionStyle = { ...DEFAULT_CAPTION, ...d.captionStyle, size: Math.min(1, Math.max(0.01, (d.captionStyle?.size ?? DEFAULT_CAPTION.size) * k)) }; return; }
        const it = findItem(d, ref);
        if (ref.kind === 'title') {
          if (it.keyframes?.scale?.length) setProp(it, 'scale', Math.max(0.05, keyed(item.keyframes.scale, lt, 1) * k), lt);
          else it.size = Math.min(1.5, Math.max(0.01, item.size * k));
        } else if (ref.kind === 'effect') {
          const a = (-(item.rotation ?? 0) * Math.PI) / 180;
          const dx = ev.clientX - cx, dy = ev.clientY - cy;
          it.w = Math.min(1.5, Math.max(0.02, (Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) * 2) / r.width));
          it.h = Math.min(1.5, Math.max(0.01, (Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) * 2) / r.height));
          if (it.type === 'zoom') it.h = it.w = Math.min(1, it.w);
        } else setProp(it, 'scale', Math.min(20, Math.max(0.02, keyed(item.keyframes?.scale, lt, item.scale ?? 1) * k)), lt);
      });
    }, () => commit(), 1);
  };

  const dragRotate = (e: PointerEvent) => {
    e.stopPropagation();
    const box = sel!;
    const ref = box.ref;
    const item = findItem(state.project!, ref);
    const r = stage.current!.getBoundingClientRect();
    const cx = r.left + box.cx * r.width, cy = r.top + box.cy * r.height;
    const a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
    const lt = localTime(item);
    begin();
    track(e, (ev) => {
      let deg = box.rot + ((Math.atan2(ev.clientY - cy, ev.clientX - cx) - a0) * 180) / Math.PI;
      const snap = Math.round(deg / 45) * 45;
      if (!ev.shiftKey && Math.abs(deg - snap) < 4) deg = snap;
      live((d) => {
        if (ref.kind === 'caption') return;
        setProp(findItem(d, ref), 'rotation', Math.round(deg * 10) / 10, lt);
      });
    }, () => commit(), 1);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || editing) return;
    player.pause();
    setTime(player.time);
    // keep dragging the selected item even if something lies on top of it
    const { x, y } = point(e);
    const b = sel && sel.ref.kind !== 'clip' && inside(sel, x, y, p.width, p.height) ? sel : hit(e);
    if (!b) return ops.select([]);
    ops.select([b.ref]);
    dragMove(e, b.ref);
  };
  const onDouble = (e: MouseEvent) => {
    const b = hit(e);
    if (b && (b.ref.kind === 'title' || b.ref.kind === 'caption')) { ops.select([b.ref]); setEditing(`${b.ref.kind}:${b.ref.id}`); }
  };

  useEffect(() => {
    const h = () => {
      const r = state.selection[0];
      if (r && (r.kind === 'title' || r.kind === 'caption')) {
        const it = findItem(state.project!, r);
        if (player.time < it.start || player.time >= it.end) player.seek(it.start + Math.min(0.6, (it.end - it.start) / 2));
        setEditing(`${r.kind}:${r.id}`);
      }
    };
    addEventListener('cr:edittext', h);
    return () => removeEventListener('cr:edittext', h);
  }, []);

  const editBox = editing ? all.find((b) => `${b.ref.kind}:${b.ref.id}` === editing) : undefined;
  const editItem = editBox ? findItem(p, editBox.ref) : null;
  useEffect(() => { if (editing && !s.selection.some((r) => `${r.kind}:${r.id}` === editing)) setEditing(null); }, [s.selection, editing]);

  const bounds = ops.boundaries();
  return (
    <section class="preview" aria-label="Preview">
      <div class="stage-area" ref={area} onPointerDown={(e) => e.target === e.currentTarget && ops.select([])}>
        <div class="stage" ref={stage} style={{ width: size.w, height: size.h }} onPointerDown={onDown} onDblClick={onDouble}>
          <canvas ref={canvas} style={{ width: size.w, height: size.h }} />
          {!player.duration() && <div class="empty">Import media and add it to the timeline to start</div>}
          {s.guides && <div class="safe"><i /><i /></div>}
          {guide.x && <div class="guide v" />}
          {guide.y && <div class="guide h" />}
          {sel && !playing && !editing && (
            <div class={`handles ${sel.ref.kind}`} style={{ left: (sel.cx - sel.w / 2) * size.w, top: (sel.cy - sel.h / 2) * size.h, width: sel.w * size.w, height: sel.h * size.h, transform: `rotate(${sel.rot}deg)` }}>
              {['tl', 'tr', 'bl', 'br'].map((c) => <i class={c} onPointerDown={dragScale} />)}
              {sel.ref.kind !== 'caption' && <b title="Rotate" onPointerDown={dragRotate} />}
            </div>
          )}
          {editBox && editItem && (
            <textarea class="inline-text" autofocus value={editItem.text}
              ref={(el) => { if (el && document.activeElement !== el) { el.focus(); el.select(); } }}
              style={{ left: editBox.cx * size.w, top: Math.min(size.h - 40, (editBox.cy + editBox.h / 2) * size.h + 8), width: Math.max(220, editBox.w * size.w) }}
              onPointerDown={(e) => e.stopPropagation()}
              onInput={(e) => { const v = e.currentTarget.value; edit((d) => { findItem(d, editBox.ref).text = v; }, `text:${editBox.ref.id}`); }}
              onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); setEditing(null); } e.stopPropagation(); }}
              onBlur={() => setEditing(null)} />
          )}
        </div>
      </div>
      <input ref={scrub} class="scrubbar" type="range" aria-label="Position" min="0" max={Math.max(0.001, player.duration())} step={1 / p.fps}
        onInput={(e) => { player.pause(); player.seek(Number(e.currentTarget.value)); player.ensureVisible(); }} onChange={(e) => e.currentTarget.blur()} />
      <div class="transport">
        <div class="times"><span ref={timeEl} class="now">00:00:00</span><span class="total"> / {clock(player.duration(), p.fps)}</span></div>
        <div class="controls">
          <IconButton n="prev" title="Previous cut (↑)" onClick={() => { player.pause(); player.seek([...bounds].reverse().find((b) => b < player.time - 0.01) ?? 0); player.ensureVisible(); }} />
          <IconButton n="stepb" title="One frame back (←)" onClick={() => player.step(-1)} />
          <button class="play" title="Play or pause (Space)" aria-label={playing ? 'Pause' : 'Play'} onClick={(e) => { player.toggle(); e.currentTarget.blur(); }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d={playing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5v14l11-7z'} /></svg>
          </button>
          <IconButton n="stepf" title="One frame forward (→)" onClick={() => player.step(1)} />
          <IconButton n="next" title="Next cut (↓)" onClick={() => { player.pause(); player.seek(bounds.find((b) => b > player.time + 0.01) ?? player.duration()); player.ensureVisible(); }} />
        </div>
        <div class="extras">
          <div class="meter" title="Sound level"><i ref={meter} /></div>
          <IconButton n="loop" title="Loop playback" active={player.loop} onClick={() => { player.loop = !player.loop; setTime(player.time); ops.emit(); }} />
          <IconButton n="guides" title="Safe area guides" active={s.guides} onClick={() => { state.guides = !state.guides; ops.emit(); }} />
          <IconButton n="camera" title="Save this frame as a picture (for thumbnails)" onClick={() => dispatchEvent(new Event('cr:still'))} />
          <IconButton n="full" title="Full screen (F)" active={full} onClick={() => dispatchEvent(new Event('cr:fullscreen'))} />
        </div>
      </div>
    </section>
  );
}
