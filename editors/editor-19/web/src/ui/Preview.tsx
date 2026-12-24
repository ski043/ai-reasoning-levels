// The picture, the transport bar, and direct manipulation on the picture.
import { useEffect, useRef, useState } from 'preact/hooks';
import * as actions from '../actions.ts';
import * as ops from '../ops.ts';
import { beginGesture, edit, emit, endGesture, mediaById, select, state, updateGesture, useStore } from '../store.ts';
import { attach, frameTime, invalidate, onRender, onTime, pause, player, seek, step, toggle } from '../engine/player.ts';
import { meter } from '../engine/audio.ts';
import { boxFor, type Box } from '../../../shared/render.ts';
import { activeAt, formatTime, placementAt, projectDuration } from '../../../shared/timeline.ts';
import { DEFAULT_CAPTION_STYLE, layoutText } from '../../../shared/text.ts';
import { fontCss } from '../../../shared/fonts.ts';
import { setPlacement } from './placement.ts';
import { Button } from './widgets.tsx';

interface Target extends Box {
  ref: ops.Ref;
}

const measure = document.createElement('canvas').getContext('2d')!;

/** Boxes of everything on the picture at time t, bottom first, in CSS pixels. */
function targets(W: number, H: number): Target[] {
  const p = state.project;
  if (!p) return [];
  const t = frameTime(player.time);
  if (t >= projectDuration(p)) return [];
  const out: Target[] = [];
  const s = activeAt(p, t);
  const clip = s.clip ?? s.transition?.to ?? null;
  const visual = (r: ops.Ref, it: any) => {
    const m = mediaById(it.mediaId);
    if (!m?.width) return;
    out.push({ ref: r, ...boxFor(it, placementAt(it, t - it.start), m.width, m.height!, W, H) });
  };
  if (clip) visual(ops.ref('clip', clip.id), clip);
  for (const o of s.overlays) {
    if ((o.kind ?? 'media') === 'media') visual(ops.ref('overlay', o.id), o);
    else {
      const place = placementAt(o, t - o.start);
      out.push({ ref: ops.ref('overlay', o.id), cx: place.x * W, cy: place.y * H, w: (o.w ?? 0.3) * W * place.scale, h: (o.h ?? 0.3) * H * place.scale, rotation: place.rotation });
    }
  }
  for (const title of p.titles) {
    if (t < title.start - 1e-6 || t >= title.end) continue;
    const L = layoutText(measure, title.text || ' ', title, title.size, W, H);
    const pad = title.bg ? L.px * 0.35 : L.px * 0.12;
    out.push({ ref: ops.ref('title', title.id), cx: title.x * W, cy: title.y * H, w: L.width + pad * 2, h: L.height + pad, rotation: title.rotation ?? 0 });
  }
  const style = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle };
  for (const c of p.captions ?? []) {
    if (t < c.start - 1e-6 || t >= c.end) continue;
    const L = layoutText(measure, c.text, style, style.size!, W, H);
    out.push({ ref: ops.ref('caption', c.id), cx: W / 2, cy: style.y! * H, w: L.width + L.px * 0.4, h: L.height, rotation: 0 });
  }
  return out;
}

function inside(b: Box, x: number, y: number) {
  const a = (-b.rotation * Math.PI) / 180;
  const dx = x - b.cx, dy = y - b.cy;
  const u = dx * Math.cos(a) - dy * Math.sin(a);
  const v = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(u) <= Math.max(8, b.w / 2) && Math.abs(v) <= Math.max(8, b.h / 2);
}

function Meter() {
  const l = useRef<HTMLElement>(null);
  const r = useRef<HTMLElement>(null);
  useEffect(() => {
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      const level = (v: number) => `${Math.max(0, 1 + (20 * Math.log10(v + 1e-6)) / 48) * 100}%`;
      if (l.current) l.current.style.width = level(meter.left);
      if (r.current) r.current.style.width = level(meter.right);
      if (!player.playing) meter.left = meter.right = 0;
    };
    draw();
    return () => cancelAnimationFrame(id);
  }, []);
  return <div class="meter" title="Output level"><span><i ref={l} /></span><span><i ref={r} /></span></div>;
}

function Transport() {
  const time = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(player.loop);
  const [rate, setRate] = useState(1);
  const s = useStore();
  const p = s.project;
  useEffect(() => onTime(() => {
    setPlaying(player.playing);
    setRate(player.rate);
    if (time.current && state.project) time.current.textContent = formatTime(player.time, state.project.fps);
  }), []);
  return (
    <div class="transport">
      <div class="timecode">
        <span ref={time} data-testid="time">{p ? formatTime(player.time, p.fps) : '00:00:00'}</span>
        <span class="muted">/ {p ? formatTime(projectDuration(p), p.fps) : '00:00:00'}</span>
        {rate !== 1 && <span class="rate">{rate}×</span>}
      </div>
      <div class="controls">
        <Button icon="start" title="Go to start (Home)" onClick={() => seek(0)} />
        <Button icon="back" title="Back one frame (←)" onClick={() => step(-1)} />
        <Button icon={playing ? 'pause' : 'play'} title={playing ? 'Pause (Space)' : 'Play (Space)'} kind="play" testid="play" onClick={toggle} />
        <Button icon="forward" title="Forward one frame (→)" onClick={() => step(1)} />
        <Button icon="end" title="Go to end (End)" onClick={() => seek(projectDuration(state.project!))} />
      </div>
      <div class="controls right">
        <Meter />
        <Button icon="loop" title="Loop playback" active={loop} onClick={() => { player.loop = !player.loop; setLoop(player.loop); }} />
        <select aria-label="Preview quality" title="Preview quality (export is always full quality)" defaultValue={String(player.quality)} onChange={(e) => { player.quality = Number(e.currentTarget.value); invalidate(); }}>
          <option value="1">Best</option><option value="0.5">Half</option><option value="0.33">Fast</option>
        </select>
        <Button icon="camera" title="Save this frame as an image (for thumbnails)" onClick={() => void actions.saveFrame().catch(() => {})} />
        <Button icon="full" title="Full screen (F)" onClick={() => toggleFullscreen()} />
      </div>
    </div>
  );
}

export function toggleFullscreen() {
  const el = document.querySelector('.viewer') as HTMLElement;
  if (document.fullscreenElement) void document.exitFullscreen();
  else void el.requestFullscreen();
}

export function Preview() {
  const s = useStore();
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const [boxes, setBoxes] = useState<{ list: Target[]; w: number; h: number; left: number; top: number }>({ list: [], w: 0, h: 0, left: 0, top: 0 });
  const [guides, setGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;

  useEffect(() => {
    attach(canvas.current!);
    let last = '';
    const off = onRender(() => {
      const c = canvas.current!;
      const w = c.clientWidth, h = c.clientHeight;
      const list = player.playing ? [] : targets(w, h);
      const next = { list, w, h, left: c.offsetLeft, top: c.offsetTop };
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setBoxes(next);
      }
    });
    const ro = new ResizeObserver(() => invalidate());
    ro.observe(canvas.current!.parentElement!);
    return () => { off(); ro.disconnect(); };
  }, []);

  const local = (e: PointerEvent | MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const drag = (e: PointerEvent, box: Target, mode: 'move' | 'scale' | 'rotate') => {
    e.preventDefault();
    e.stopPropagation();
    const p0 = local(e);
    const { w: W, h: H } = boxesRef.current;
    const { kind } = ops.splitRef(box.ref);
    const original = ops.find(state.project!, box.ref);
    const t = frameTime(player.time);
    const itemLocal = t - (original.start ?? 0);
    const place = kind === 'clip' || kind === 'overlay' ? placementAt(original, itemLocal) : null;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const p1 = local(ev);
      const dx = p1.x - p0.x, dy = p1.y - p0.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved) {
        moved = true;
        beginGesture(mode === 'move' ? 'Move on picture' : mode === 'scale' ? 'Resize on picture' : 'Rotate');
      }
      updateGesture((p) => {
        const it = kind === 'caption' ? null : ops.find(p, box.ref);
        const set = (values: Record<string, number>) => {
          if (kind === 'title') Object.assign(it, values);
          else setPlacement(it, itemLocal, values, p.fps);
        };
        if (mode === 'move') {
          if (kind === 'caption') {
            p.captionStyle = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle, y: Math.min(0.96, Math.max(0.04, (box.cy + dy) / H)) };
            return;
          }
          let x = (place?.x ?? original.x) + dx / W;
          let y = (place?.y ?? original.y) + dy / H;
          const snap = state.snapping && !ev.metaKey;
          const sx = snap && Math.abs(x - 0.5) < 6 / W;
          const sy = snap && Math.abs(y - 0.5) < 6 / H;
          if (sx) x = 0.5;
          if (sy) y = 0.5;
          setGuides({ x: sx, y: sy });
          set({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
        } else if (mode === 'rotate') {
          const a0 = Math.atan2(p0.y - box.cy, p0.x - box.cx);
          const a1 = Math.atan2(p1.y - box.cy, p1.x - box.cx);
          let r = (place?.rotation ?? original.rotation ?? 0) + ((a1 - a0) * 180) / Math.PI;
          r = ((r + 540) % 360) - 180;
          if (!ev.metaKey && Math.abs(r - Math.round(r / 45) * 45) < 4) r = Math.round(r / 45) * 45;
          set({ rotation: Math.round(r * 10) / 10 });
        } else {
          const k = Math.hypot(p1.x - box.cx, p1.y - box.cy) / Math.max(1, Math.hypot(p0.x - box.cx, p0.y - box.cy));
          if (kind === 'title') it.size = Math.min(0.8, Math.max(0.015, original.size * k));
          else if (kind === 'caption') p.captionStyle = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle, size: Math.min(0.2, Math.max(0.02, (p.captionStyle?.size ?? DEFAULT_CAPTION_STYLE.size!) * k)) };
          else if (it.kind && it.kind !== 'media') {
            // Shapes stretch freely.
            const a = (-box.rotation * Math.PI) / 180;
            const ux = Math.abs((p1.x - box.cx) * Math.cos(a) - (p1.y - box.cy) * Math.sin(a));
            const uy = Math.abs((p1.x - box.cx) * Math.sin(a) + (p1.y - box.cy) * Math.cos(a));
            it.w = Math.max(0.02, (ux * 2) / W / (place!.scale || 1));
            it.h = Math.max(0.02, (uy * 2) / H / (place!.scale || 1));
          } else {
            let scale = Math.max(0.05, place!.scale * k);
            if (!ev.metaKey && Math.abs(scale - 1) < 0.03) scale = 1;
            set({ scale: Math.round(scale * 1000) / 1000 });
          }
        }
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setGuides({ x: false, y: false });
      if (moved) endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const hit = (e: MouseEvent) => {
    const { x, y } = local(e);
    return [...boxesRef.current.list].reverse().find((b) => inside(b, x, y));
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || state.editingText) return;
    if (player.playing) return pause();
    const found = hit(e);
    if (!found) return select([]);
    if (!state.selection.has(found.ref) || e.shiftKey) select([found.ref], e.shiftKey);
    drag(e, found, 'move');
  };

  const startTyping = (ref: ops.Ref) => {
    pause();
    state.editingText = ops.splitRef(ref).id;
    select([ref]);
  };

  const selected = boxes.list.filter((b) => s.selection.has(b.ref));
  const editing = s.editingText && s.project?.titles.find((t) => t.id === s.editingText);
  const finish = () => {
    state.editingText = null;
    emit();
  };

  return (
    <main class="viewer">
      <div class="stage" data-testid="stage">
        <canvas ref={canvas} data-testid="preview" />
        <svg ref={overlay} class="handles" style={{ left: boxes.left, top: boxes.top, width: boxes.w, height: boxes.h }} onPointerDown={down}
          onDblClick={(e) => { const f = hit(e); if (f?.ref.startsWith('title:')) startTyping(f.ref); }}>
          {guides.x && <line class="guide" x1={boxes.w / 2} x2={boxes.w / 2} y1={0} y2={boxes.h} />}
          {guides.y && <line class="guide" y1={boxes.h / 2} y2={boxes.h / 2} x1={0} x2={boxes.w} />}
          {!editing && selected.map((b) => (
            <g transform={`translate(${b.cx} ${b.cy}) rotate(${b.rotation})`} key={b.ref}>
              <rect class="outline" x={-b.w / 2} y={-b.h / 2} width={b.w} height={b.h} />
              {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => (
                <rect class={`handle ${x * y > 0 ? 'nwse' : 'nesw'}`} x={(x * b.w) / 2 - 5} y={(y * b.h) / 2 - 5} width={10} height={10} onPointerDown={(e) => drag(e, b, 'scale')} />
              ))}
              {!b.ref.startsWith('caption:') && (
                <>
                  <line class="stem" x1={0} x2={0} y1={-b.h / 2} y2={-b.h / 2 - 22} />
                  <circle class="handle rotate" cx={0} cy={-b.h / 2 - 22} r={6} onPointerDown={(e) => drag(e, b, 'rotate')} />
                </>
              )}
            </g>
          ))}
        </svg>
        {editing && (
          <textarea class="type-on" data-testid="type-on" autoFocus value={editing.text} spellcheck={false}
            ref={(el) => { if (el && document.activeElement !== el) { el.focus(); el.select(); } }}
            style={{
              left: boxes.left + (editing.x - 0.5) * boxes.w, top: boxes.top + (editing.y - 0.5) * boxes.h,
              width: Math.max(160, boxes.w * (editing.maxWidth ?? 0.92)),
              height: Math.max(1, editing.text.split('\n').length) * editing.size * boxes.h * 1.2 + 8,
              font: fontCss(editing.font, editing.size * boxes.h), lineHeight: 1.2, color: editing.color,
              textAlign: editing.align ?? 'center', textTransform: editing.uppercase ? 'uppercase' : 'none',
              transform: `translate(-50%, -50%) rotate(${editing.rotation ?? 0}deg)`,
            }}
            onInput={(e) => { const text = e.currentTarget.value; edit('Edit text', (p) => { const t = p.titles.find((x) => x.id === editing.id); if (t) t.text = text; }, 'type' + editing.id); }}
            onBlur={finish}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) finish(); }} />
        )}
        {s.project && !s.project.clips.length && !s.project.titles.length && !(s.project.overlays?.length) && !s.project.audio.length && (
          <div class="viewer-empty">
            <strong>Start your video</strong>
            <span>Drop files anywhere, or double-click media in the library.</span>
          </div>
        )}
      </div>
      <Transport />
    </main>
  );
}
