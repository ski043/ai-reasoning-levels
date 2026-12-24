/** The picture: preview, direct manipulation on top of it, and the transport controls. */
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize, Pause, Play, Repeat, ScanLine, SkipBack, SkipForward } from 'lucide-react';
import { commit, duration, edit, seek, select, store, transport, useEditor, dragKey } from '../store/editor.ts';
import * as ops from '../store/ops.ts';
import type { Ref } from '../store/ops.ts';
import { audio, player } from '../engine/player.ts';
import { IconButton, timecode } from './controls.tsx';
import { planScene, type MediaLayer } from '../../../shared/scene.ts';
import { layerGeometry } from '../../../shared/render.ts';
import { layoutTitle, defaultCaptionStyle } from '../../../shared/text.ts';
import { keyValue } from '../../../shared/timeline.ts';
import type { Project, Shape, Title } from '../../../shared/types.ts';

/** An item on the picture, in pixels of the displayed frame. */
interface Box { ref: Ref; cx: number; cy: number; w: number; h: number; rotation: number }

const measure = document.createElement('canvas').getContext('2d')!;

function boxesAt(project: Project, t: number, W: number, H: number): Box[] {
  const out: Box[] = [];
  const layers = planScene(project, (id) => store.state.media[id], t);
  for (const layer of layers) {
    const media = (l: MediaLayer) => {
      const g = layerGeometry(l, W, H);
      const kind = l.key.startsWith('o:') ? 'overlay' as const : 'clip' as const;
      out.push({ ref: { kind, id: l.item.id }, cx: g.cx, cy: g.cy, w: g.w, h: g.h, rotation: g.rotation });
    };
    if (layer.kind === 'media') media(layer);
    else if (layer.kind === 'transition') { const l = layer.p < 0.5 ? layer.a : layer.b; if (l) media(l); }
    else if (layer.kind === 'title') {
      const ti = layer.title;
      const L = layoutTitle(measure, ti, W, H);
      const pad = (ti.box?.padding ?? 0) * L.px;
      out.push({ ref: { kind: 'title', id: ti.id }, cx: ti.x * W, cy: ti.y * H, w: L.width + pad * 2 + 8, h: L.height + pad, rotation: ti.rotation ?? 0 });
    } else if (layer.kind === 'shape') {
      const s = layer.shape;
      out.push({ ref: { kind: 'shape', id: s.id }, cx: s.x * W, cy: s.y * H, w: s.w * W, h: Math.max(14, s.h * H), rotation: s.rotation ?? 0 });
    } else if (layer.kind === 'caption') {
      const style = project.captionStyle ?? defaultCaptionStyle();
      out.push({ ref: { kind: 'caption', id: layer.caption.id }, cx: W / 2, cy: style.y * H, w: W * 0.7, h: style.size * H * 1.6, rotation: 0 });
    }
  }
  return out;
}

const inside = (b: Box, x: number, y: number) => {
  const a = (-b.rotation * Math.PI) / 180;
  const dx = x - b.cx;
  const dy = y - b.cy;
  const u = dx * Math.cos(a) - dy * Math.sin(a);
  const v = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(u) <= b.w / 2 && Math.abs(v) <= b.h / 2;
};

type Drag = { mode: 'move' | 'scale' | 'rotate'; ref: Ref; startX: number; startY: number; box: Box; item: any; moved: boolean; key: string };

/** Change one property of a media item, following its keyframes if it has any. */
function setProp(item: any, prop: 'x' | 'y' | 'scale' | 'rotation', value: number): any {
  const local = transport.time - item.start;
  if (item.keyframes?.[prop]?.length) return ops.setKeyframe(item, prop, Math.max(0, local), value);
  return { ...item, transform: { ...item.transform, [prop]: value } };
}

function Overlay({ width, height }: { width: number; height: number }) {
  const { project, selection, playing, media } = useEditor((s) => ({ project: s.project!, selection: s.selection, playing: s.playing, media: s.media }));
  const [, setTick] = useState(0);
  const [guides, setGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [editing, setEditing] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = () => setTick((n) => n + 1);
    const off = transport.subscribe(update);
    player.onDraw.add(update);
    return () => { off(); player.onDraw.delete(update); };
  }, []);
  if (playing || !width) return null;
  const boxes = boxesAt(project, transport.time, width, height);
  const selected = boxes.filter((b) => ops.has(selection, b.ref.kind, b.ref.id));
  void media;

  const point = (e: React.PointerEvent | React.MouseEvent) => {
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hit = (x: number, y: number) => [...boxes].reverse().find((b) => inside(b, x, y));

  const begin = (e: React.PointerEvent, mode: Drag['mode'], box: Box) => {
    const p = point(e);
    const item = ops.find(store.state.project!, box.ref);
    if (!item) return;
    drag.current = { mode, ref: box.ref, startX: p.x, startY: p.y, box, item, moved: false, key: dragKey() };
    root.current!.setPointerCapture(e.pointerId);
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || editing) return;
    const handle = (e.target as HTMLElement).dataset.handle as Drag['mode'] | undefined;
    const p = point(e);
    if (handle && selected[0]) { begin(e, handle, selected[0]); e.preventDefault(); return; }
    // Keep the selection if the click is inside it, so that covered items can be moved.
    const target = selected.find((b) => inside(b, p.x, p.y)) && !e.altKey ? selected.find((b) => inside(b, p.x, p.y))! : hit(p.x, p.y);
    if (!target) { select([]); return; }
    if (!ops.has(selection, target.ref.kind, target.ref.id)) select([target.ref]);
    begin(e, 'move', target);
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    const dx = p.x - d.startX;
    const dy = p.y - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    d.moved = true;
    const { item, box, ref } = d;
    const isMedia = ref.kind === 'clip' || ref.kind === 'overlay';
    const local = transport.time - item.start;
    const current = (prop: 'x' | 'y' | 'scale' | 'rotation', fallback: number) =>
      isMedia ? keyValue(item.keyframes?.[prop], local, item.transform?.[prop] ?? fallback) : fallback;
    if (ref.kind === 'caption') {
      edit((pr) => ({ ...pr, captionStyle: { ...(pr.captionStyle ?? defaultCaptionStyle()), y: Math.max(0.08, Math.min(0.94, (box.cy + dy) / height)) } }), d.key);
      return;
    }
    if (d.mode === 'move') {
      const baseX = isMedia ? current('x', 0) + 0.5 : item.x;
      const baseY = isMedia ? current('y', 0) + 0.5 : item.y;
      let x = baseX + dx / width;
      let y = baseY + dy / height;
      const snapX = !e.metaKey && Math.abs(x - 0.5) * width < 7;
      const snapY = !e.metaKey && Math.abs(y - 0.5) * height < 7;
      if (snapX) x = 0.5;
      if (snapY) y = 0.5;
      setGuides({ x: snapX, y: snapY });
      edit((pr) => ops.patch(pr, ref, (i: any) => (isMedia ? setProp(setProp(i, 'x', x - 0.5), 'y', y - 0.5) : { ...i, x, y })), d.key);
    } else if (d.mode === 'scale') {
      const from = Math.hypot(d.startX - box.cx, d.startY - box.cy);
      const to = Math.hypot(p.x - box.cx, p.y - box.cy);
      const k = Math.max(0.05, to / Math.max(1, from));
      if (isMedia) {
        let scale = current('scale', 1) * k;
        if (Math.abs(scale - 1) < 0.025) scale = 1;
        edit((pr) => ops.patch(pr, ref, (i: any) => setProp(i, 'scale', scale)), d.key);
      } else if (ref.kind === 'title') {
        edit((pr) => ops.patch(pr, ref, { size: Math.max(0.01, Math.min(1, item.size * k)) }), d.key);
      } else {
        const a = (-box.rotation * Math.PI) / 180;
        const u = Math.abs((p.x - box.cx) * Math.cos(a) - (p.y - box.cy) * Math.sin(a));
        const v = Math.abs((p.x - box.cx) * Math.sin(a) + (p.y - box.cy) * Math.cos(a));
        edit((pr) => ops.patch(pr, ref, { w: Math.max(0.02, (u * 2) / width), h: Math.max(0.02, (v * 2) / height) }), d.key);
      }
    } else {
      let angle = (Math.atan2(p.y - box.cy, p.x - box.cx) * 180) / Math.PI + 90;
      if (angle > 180) angle -= 360;
      const step = Math.round(angle / 45) * 45;
      if (Math.abs(angle - step) < 4) angle = step;
      edit((pr) => ops.patch(pr, ref, (i: any) => (isMedia ? setProp(i, 'rotation', angle) : { ...i, rotation: angle })), d.key);
    }
  };

  const up = () => {
    if (drag.current?.moved) commit();
    drag.current = null;
    setGuides({ x: false, y: false });
  };

  const editingTitle = editing ? project.titles.find((t) => t.id === editing) : undefined;
  const handles = selected.length === 1 && selected[0]!.ref.kind !== 'caption' ? selected[0]! : null;
  return (
    <div className="overlay" ref={root} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="viewer-overlay"
      onDoubleClick={(e) => {
        const p = point(e);
        const b = hit(p.x, p.y);
        if (b?.ref.kind === 'title') { select([b.ref]); setEditing(b.ref.id); }
      }}>
      {guides.x && <div className="guide v" />}
      {guides.y && <div className="guide h" />}
      {selected.map((b) => (
        <div key={b.ref.id} className="sel-box" style={{ left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h, transform: `rotate(${b.rotation}deg)` }}>
          {handles === b && !editing && (
            <>
              {['tl', 'tr', 'bl', 'br'].map((c) => <i key={c} className={`handle ${c}`} data-handle="scale" />)}
              <i className="handle rot" data-handle="rotate" />
            </>
          )}
        </div>
      ))}
      {editingTitle && <InlineText title={editingTitle} width={width} height={height} onDone={() => setEditing(null)} />}
    </div>
  );
}

function InlineText({ title, width, height, onDone }: { title: Title; width: number; height: number; onDone: () => void }) {
  const px = title.size * height;
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current!.focus(); ref.current!.select(); }, []);
  const lines = title.text.split('\n').length;
  return (
    <textarea ref={ref} className="inline-text" aria-label="Title text" value={title.text}
      style={{ left: title.x * width - width * 0.45, top: title.y * height - (lines * px * 1.2) / 2 - 4, width: width * 0.9, height: lines * px * 1.2 + 12, fontSize: Math.max(12, px), lineHeight: 1.2 }}
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => edit((p) => ops.patch(p, { kind: 'title', id: title.id }, { text: e.target.value }), `inline:${title.id}`)}
      onBlur={() => { commit(); onDone(); }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) e.currentTarget.blur(); }} />
  );
}

export function Timecode() {
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const ref = useRef<HTMLSpanElement>(null);
  const total = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const draw = () => {
      if (ref.current) ref.current.textContent = timecode(transport.skim ?? transport.time, fps);
      if (total.current) total.current.textContent = timecode(duration(), fps);
    };
    draw();
    const a = transport.subscribe(draw);
    const b = store.subscribe(draw);
    return () => { a(); b(); };
  }, [fps]);
  return <div className="timecode" data-testid="timecode"><span ref={ref} /> <em>/</em> <span ref={total} /></div>;
}

function Meter() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const data = new Float32Array(1024);
    let held = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current!;
      const ctx = c.getContext('2d')!;
      let peak = 0;
      if (audio.analyser && store.state.playing) {
        audio.analyser.getFloatTimeDomainData(data);
        for (const v of data) peak = Math.max(peak, Math.abs(v));
      }
      held = Math.max(peak, held * 0.9);
      const level = held > 0.001 ? Math.max(0, 1 + (20 * Math.log10(held)) / 48) : 0;
      ctx.fillStyle = '#26262e';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = level > 0.96 ? '#ff5252' : level > 0.82 ? '#ffc542' : '#3ecf9a';
      ctx.fillRect(0, 0, c.width * Math.min(1, level), c.height);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="meter" width={90} height={6} title="Output level" />;
}

export function Viewer() {
  const { width, height, playing, loop, safe, ready, empty } = useEditor((s) => ({
    width: s.project?.width ?? 16, height: s.project?.height ?? 9, playing: s.playing, loop: s.loop, safe: s.safeZones, ready: !!s.project,
    empty: !s.project || (!s.project.clips.length && !s.project.titles.length && !s.project.overlays?.length && !s.project.shapes?.length && !s.project.audio.length && !s.project.captions?.length),
  }));
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const fit = () => {
      const r = stage.current!.getBoundingClientRect();
      const k = Math.min((r.width - 24) / width, (r.height - 24) / height);
      setSize({ w: Math.max(0, Math.floor(width * k)), h: Math.max(0, Math.floor(height * k)) });
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(stage.current!);
    return () => o.disconnect();
  }, [width, height]);
  useEffect(() => { player.attach(canvas.current); return () => player.attach(null); }, []);
  useEffect(() => { player.invalidate(); }, [size.w, size.h]);
  const step = (frames: number) => {
    player.pause();
    const fps = store.state.project?.fps ?? 30;
    seek(transport.time + frames / fps);
  };
  return (
    <main className="viewer">
      <div className="stage" ref={stage} onPointerDown={(e) => { if (e.target === e.currentTarget) select([]); }}>
        <div className="frame" ref={frame} style={{ width: size.w, height: size.h }}>
          <canvas ref={canvas} data-testid="preview" style={{ width: size.w, height: size.h }} />
          {safe && (
            <div className={`safe ${height > width ? 'tall' : ''}`} aria-hidden="true">
              <div className="action" /><div className="title-safe" />
              {height > width && <><div className="ui-zone bottom">App controls</div><div className="ui-zone right" /></>}
            </div>
          )}
          {ready && <Overlay width={size.w} height={size.h} />}
          {empty && <div className="viewer-empty">Import a video, then press <strong>+</strong> on it to start your edit.</div>}
        </div>
      </div>
      <div className="transport">
        <Timecode />
        <div className="buttons">
          <IconButton title="Go to start (Home)" onClick={() => { player.pause(); seek(0); }}><SkipBack size={16} /></IconButton>
          <IconButton title="Back one frame (←)" onClick={() => step(-1)} testId="prev-frame"><ChevronLeft size={18} /></IconButton>
          <button type="button" className="play" title="Play or pause (Space)" aria-label={playing ? 'Pause' : 'Play'} onClick={() => player.toggle()} data-testid="play">
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <IconButton title="Forward one frame (→)" onClick={() => step(1)} testId="next-frame"><ChevronRight size={18} /></IconButton>
          <IconButton title="Go to end (End)" onClick={() => { player.pause(); seek(duration()); }}><SkipForward size={16} /></IconButton>
        </div>
        <div className="right">
          <Meter />
          <IconButton title="Loop playback" active={loop} onClick={() => store.set({ loop: !loop })}><Repeat size={15} /></IconButton>
          <IconButton title="Show safe areas" active={safe} onClick={() => store.set({ safeZones: !safe })}><ScanLine size={15} /></IconButton>
          <IconButton title="Full screen" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : stage.current!.requestFullscreen())}><Maximize size={15} /></IconButton>
        </div>
      </div>
    </main>
  );
}
