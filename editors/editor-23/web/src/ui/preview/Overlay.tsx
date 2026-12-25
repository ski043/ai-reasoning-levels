// Direct manipulation on the picture: click to select, drag to move, handles to resize
// and rotate, with guides that snap.
import { useEffect, useRef, useState } from 'react';
import { findItem, isLocked } from '../../state/ops.ts';
import { player, useEditor } from '../../state/store.ts';
import { DEFAULT_CAPTION_STYLE } from '../../../../shared/plan.ts';
import type { Clip, ClipKeyProp } from '../../../../shared/types.ts';
import { sourceFrame } from '../frames.ts';
import { hasMod } from '../platform.ts';
import { localTime, keysOf, readProp, writeProp } from '../props.ts';
import { useUi } from '../uiStore.ts';
import { bounds, boxesOf, contains, hitTest, snapAxis, toLocal } from './geometry.ts';
import type { Box } from './geometry.ts';

type Mode = 'move' | 'scale' | 'rotate' | 'width' | 'height';

interface Target {
  id: string;
  t: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  size: number;
  w: number;
  h: number;
  maxWidth: number;
}

interface Drag {
  mode: Mode;
  x: number;
  y: number;
  box: Box;
  targets: Target[];
  moved: boolean;
  /** dragging chooses which part of a larger picture shows */
  framing: boolean;
}

export function startTextEditing(id: string): void {
  const { project, playhead, seek, select } = useEditor.getState();
  const title = project?.titles.find((t) => t.id === id);
  if (!title || project!.tracks?.titles?.locked) return;
  select([id]);
  // the title must be on screen and at rest to be typed into
  const rest = Math.min(title.end - 1 / project!.fps, title.start + Math.min(title.animIn?.duration ?? 0, (title.end - title.start) / 2));
  const late = title.end - Math.min(title.animOut?.duration ?? 0, (title.end - title.start) / 2);
  if (playhead < rest || playhead >= Math.min(late, title.end - 1e-4)) seek(rest);
  player.pause();
  useUi.getState().set({ textEditing: id });
}

/** footage that covers the whole frame and more: dragging it chooses the part that shows */
export function isFramed(box: Box, plan: { width: number; height: number }): boolean {
  return (box.kind === 'clip' || box.kind === 'overlay') && !box.rotation
    && box.w >= plan.width - 2 && box.h >= plan.height - 2 && (box.w > plan.width + 3 || box.h > plan.height + 3);
}

/** current plan and boxes, refreshed after every picture */
export function usePicture() {
  const [, setTick] = useState(0);
  useEffect(() => {
    setTick((n) => n + 1);
    return player.onFrame(() => setTick((n) => n + 1));
  }, []);
  const project = useEditor((s) => s.project);
  const plan = player.getPlan();
  return { project, plan, boxes: project && plan ? boxesOf(project, plan) : [] };
}

function targetFor(id: string): Target | null {
  const { project, playhead } = useEditor.getState();
  if (!project) return null;
  const f = findItem(project, id);
  if (!f || f.kind === 'audio' || isLocked(project, f)) return null;
  const t = localTime(project, f, playhead);
  const style = { ...DEFAULT_CAPTION_STYLE, ...project.captionStyle };
  if (f.kind === 'caption') return { id, t, x: 0.5, y: style.y, scale: 1, rotation: 0, size: style.size, w: 0, h: 0, maxWidth: 0 };
  return {
    id,
    t,
    x: readProp(f, 'x', t),
    y: readProp(f, 'y', t),
    scale: readProp(f, 'scale', t),
    rotation: readProp(f, 'rotation', t),
    size: f.kind === 'title' ? f.item.size : 0,
    w: f.kind === 'shape' ? f.item.w : 0,
    h: f.kind === 'shape' ? f.item.h : 0,
    maxWidth: f.kind === 'title' ? (f.item.maxWidth ?? 0.94) : 0,
  };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round = (v: number) => Math.round(v * 10000) / 10000;

async function sampleColor(itemId: string, x: number, y: number): Promise<string | null> {
  const plan = player.getPlan();
  if (!plan) return null;
  const layers = [...plan.base.layers, ...(plan.transition?.to.layers ?? []), ...plan.layers];
  const layer = layers.find((l) => l.kind === 'media' && l.itemId === itemId && l.role !== 'backdrop');
  if (!layer || layer.kind !== 'media') return null;
  const q = toLocal(layer, x, y);
  let u = q.x / layer.w + 0.5, v = q.y / layer.h + 0.5;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
  if (layer.flipH) u = 1 - u;
  if (layer.flipV) v = 1 - v;
  const item = useEditor.getState().media[layer.mediaId];
  if (!item) return null;
  const frame = await sourceFrame(item, layer.sourceTime);
  const sx = Math.round((layer.src.x + u * layer.src.w) * frame.width), sy = Math.round((layer.src.y + v * layer.src.h) * frame.height);
  const data = frame.getContext('2d', { willReadFrequently: true })!.getImageData(clamp(sx - 2, 0, frame.width - 5), clamp(sy - 2, 0, frame.height - 5), 5, 5).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  return '#' + sum.map((s) => Math.round(s / (data.length / 4)).toString(16).padStart(2, '0')).join('');
}

export function Overlay({ width, height, stage }: { width: number; height: number; stage: React.RefObject<HTMLDivElement | null> }) {
  const { project, plan, boxes } = usePicture();
  const selection = useEditor((s) => s.selection);
  const playing = useEditor((s) => s.playing);
  const safe = useUi((s) => s.safeAreas);
  const editing = useUi((s) => s.textEditing);
  const pick = useUi((s) => s.pick);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [hover, setHover] = useState<string | null>(null);

  const k = plan ? width / plan.width : 1;
  const chosen = boxes.filter((b) => selection.includes(b.id));
  const single = chosen.length === 1 && selection.length === 1 && !chosen[0].locked ? chosen[0] : null;

  const point = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };

  // arrow keys move the selection while the picture has the keyboard
  useEffect(() => {
    const nudge = (e: KeyboardEvent) => {
      if (document.activeElement !== stage.current || !e.key.startsWith('Arrow') || e.metaKey || e.ctrlKey || e.altKey) return;
      const { project, selection, apply, endGesture } = useEditor.getState();
      if (!project) return;
      const targets = selection.map(targetFor).filter((t): t is Target => !!t);
      if (!targets.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const step = e.shiftKey ? 10 : 1;
      const dx = (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0) / project.width;
      const dy = (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) / project.height;
      apply(
        'Nudge',
        (d) => {
          for (const t of targets) {
            const f = findItem(d, t.id);
            if (!f) continue;
            if (f.kind === 'caption') d.captionStyle = { ...d.captionStyle, y: round(t.y + dy) };
            else {
              if (dx) writeProp(d, f, 'x', round(t.x + dx), t.t);
              if (dy) writeProp(d, f, 'y', round(t.y + dy), t.t);
            }
          }
        },
        'nudge:' + selection.join(),
      );
      if (!e.repeat) setTimeout(endGesture, 900);
    };
    addEventListener('keydown', nudge, true);
    return () => removeEventListener('keydown', nudge, true);
  }, [stage]);

  useEffect(() => {
    if (!pick) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      useUi.getState().set({ pick: null });
    };
    addEventListener('keydown', cancel, true);
    return () => removeEventListener('keydown', cancel, true);
  }, [pick]);

  if (!project || !plan) return null;

  const onPointerDown = async (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stage.current?.focus({ preventScroll: true });
    const p = point(e);
    if (pick) {
      useUi.getState().set({ pick: null });
      const color = await sampleColor(pick.itemId, p.x, p.y).catch(() => null);
      if (color) pick.done(color);
      else useEditor.getState().toast('Click on the clip itself to pick its colour.');
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur?.();
    stage.current?.focus({ preventScroll: true });
    const { select } = useEditor.getState();
    const handle = (e.target as Element).getAttribute('data-handle') as Mode | null;
    let box = handle ? single : null;
    let ids = selection;
    if (!box) {
      // inside a selected item keeps hold of it, even when something lies above
      box = chosen.find((b) => !b.locked && contains(b, p.x, p.y) && !e.shiftKey) ?? hitTest(boxes, p.x, p.y, 8 / k);
      if (!box) {
        if (!e.shiftKey) select([]);
        return;
      }
      if (e.shiftKey) {
        select(selection.includes(box.id) ? selection.filter((i) => i !== box!.id) : [...selection, box.id]);
        return;
      }
      if (!selection.includes(box.id)) {
        ids = [box.id];
        select(ids);
      }
    }
    const mode: Mode = handle ?? 'move';
    const targets = (mode === 'move' ? ids : [box.id]).map(targetFor).filter((t): t is Target => !!t);
    targets.sort((a) => (a.id === box!.id ? -1 : 1));
    if (!targets.length) return;
    player.pause();
    e.currentTarget.setPointerCapture(e.pointerId);
    // only footage set to fill that shows no edge now: one that was moved aside stays free
    const first = findItem(useEditor.getState().project!, targets[0].id);
    const framing = mode === 'move' && isFramed(box, plan) && (first?.item as Clip).transform?.fit === 'cover'
      && Math.abs(targets[0].x - 0.5) * plan.width <= (box.w - plan.width) / 2 + 3
      && Math.abs(targets[0].y - 0.5) * plan.height <= (box.h - plan.height) / 2 + 3;
    drag.current = { mode, x: p.x, y: p.y, box, targets, moved: false, framing };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const p = point(e);
    if (!d) {
      setHover(pick ? null : (hitTest(boxes, p.x, p.y, 8 / k)?.id ?? null));
      return;
    }
    if (!d.moved && Math.hypot((p.x - d.x) * k, (p.y - d.y) * k) < 3) return;
    d.moved = true;
    const free = hasMod(e);
    const primary = d.targets[0];
    const merge = `${d.mode}:${d.targets.map((t) => t.id).join()}`;
    const { apply } = useEditor.getState();

    if (d.mode === 'move') {
      let dx = (p.x - d.x) / plan.width, dy = (p.y - d.y) / plan.height;
      if (e.shiftKey) Math.abs(p.x - d.x) > Math.abs(p.y - d.y) ? (dy = 0) : (dx = 0);
      let guideX: number | null = null, guideY: number | null = null;
      if (!free && d.framing) {
        // the picture is being framed: no edge of it ever comes into view
        const hold = (from: number, delta: number, size: number, frame: number) => {
          const room = Math.max(0, (size / frame - 1) / 2);
          const v = clamp(from + delta, 0.5 - room, 0.5 + room);
          return Math.abs(v - 0.5) < 7 / k / frame ? 0.5 : v;
        };
        const x = hold(primary.x, dx, d.box.w, plan.width), y = hold(primary.y, dy, d.box.h, plan.height);
        if (x === 0.5 && d.box.w > plan.width + 3) guideX = 0.5;
        dx = x - primary.x;
        dy = y - primary.y;
      } else if (!free) {
        const size = bounds(d.box);
        const sx = snapAxis(primary.x + dx, size.w / plan.width, 7 / k / plan.width);
        const sy = snapAxis(primary.y + dy, size.h / plan.height, 7 / k / plan.height);
        if (sx.guide !== null && d.box.kind !== 'caption' && !(e.shiftKey && dx === 0)) {
          dx = sx.value - primary.x;
          guideX = sx.guide;
        }
        if (sy.guide !== null && !(e.shiftKey && dy === 0)) {
          dy = sy.value - primary.y;
          guideY = sy.guide;
        }
      }
      setGuides({ x: guideX, y: guideY });
      apply(
        'Move',
        (draft) => {
          for (const t of d.targets) {
            const f = findItem(draft, t.id);
            if (!f) continue;
            if (f.kind === 'caption') draft.captionStyle = { ...draft.captionStyle, y: round(clamp(t.y + dy, 0, 1)) };
            else {
              writeProp(draft, f, 'x', round(t.x + dx), t.t);
              writeProp(draft, f, 'y', round(t.y + dy), t.t);
            }
          }
        },
        merge,
      );
      return;
    }

    const q = toLocal(d.box, p.x, p.y), q0 = toLocal(d.box, d.x, d.y);
    const factor = Math.hypot(q.x, q.y) / Math.max(4, Math.hypot(q0.x, q0.y));
    apply(
      d.mode === 'rotate' ? 'Rotate' : 'Resize',
      (draft) => {
        const f = findItem(draft, primary.id);
        if (!f) return;
        const set = (prop: ClipKeyProp, v: number) => writeProp(draft, f, prop, round(v), primary.t);
        if (d.mode === 'rotate') {
          const from = Math.atan2(d.y - d.box.cy, d.x - d.box.cx), to = Math.atan2(p.y - d.box.cy, p.x - d.box.cx);
          let angle = primary.rotation + ((to - from) * 180) / Math.PI;
          if (e.shiftKey) angle = Math.round(angle / 15) * 15;
          else if (!free && Math.abs(angle - Math.round(angle / 45) * 45) < 4) angle = Math.round(angle / 45) * 45;
          set('rotation', ((((angle + 180) % 360) + 360) % 360) - 180);
        } else if (f.kind === 'caption') {
          draft.captionStyle = { ...draft.captionStyle, size: round(clamp(primary.size * factor, 0.02, 0.2)) };
        } else if (f.kind === 'title') {
          if (d.mode === 'width') f.item.maxWidth = round(clamp((Math.abs(q.x) * 2) / plan.width / d.box.scale, 0.08, 1.5));
          else if (keysOf(f, 'scale')) set('scale', clamp(primary.scale * factor, 0.05, 20));
          else f.item.size = round(clamp(primary.size * factor, 0.012, 1.2));
        } else if (f.kind === 'shape') {
          if (keysOf(f, 'scale') && d.mode === 'scale') return set('scale', clamp(primary.scale * factor, 0.05, 20));
          const fx = e.shiftKey ? factor : Math.abs(q.x) / Math.max(4, Math.abs(q0.x));
          const fy = e.shiftKey ? factor : Math.abs(q.y) / Math.max(4, Math.abs(q0.y));
          if (d.mode !== 'height') f.item.w = round(clamp(primary.w * fx, 0.004, 3));
          if (d.mode !== 'width') f.item.h = round(clamp(primary.h * fy, 0.004, 3));
        } else {
          let scale = clamp(primary.scale * factor, 0.05, 10);
          if (!free && Math.abs(scale - 1) < 0.025) scale = 1;
          set('scale', scale);
        }
      },
      merge,
    );
  };

  // pointer events carry no click count, so typing starts on the double-click itself
  const onDoubleClick = (e: React.MouseEvent) => {
    const p = point(e);
    const box = chosen.find((b) => b.kind === 'title' && !b.locked && contains(b, p.x, p.y)) ?? hitTest(boxes, p.x, p.y, 8 / k);
    if (box?.kind === 'title') startTextEditing(box.id);
  };

  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    setGuides({ x: null, y: null });
    useEditor.getState().endGesture();
  };

  const outline = (b: Box, className: string, handles: boolean) => {
    const w = b.w * k, h = b.h * k;
    const corners: [number, number, string][] = [[-w / 2, -h / 2, 'nwse'], [w / 2, -h / 2, 'nesw'], [w / 2, h / 2, 'nwse'], [-w / 2, h / 2, 'nesw']];
    // the rotate handle sits above the box, else below it, else (a full frame) inside
    const above = b.cy * k - h / 2 > 30;
    const inside = !above && b.cy * k + h / 2 > height - 30;
    const from = above || inside ? -h / 2 : h / 2;
    const to = above ? -h / 2 - 24 : inside ? -h / 2 + 26 : h / 2 + 24;
    return (
      <g key={b.id + className} transform={`translate(${b.cx * k} ${b.cy * k}) rotate(${b.rotation})`} className={className}>
        <rect x={-w / 2} y={-h / 2} width={w} height={h} />
        {handles && (
          <>
            {b.kind !== 'caption' && (
              <>
                <line x1={0} y1={from} x2={0} y2={to + (to > from ? -5 : 5)} />
                <circle className="handle rotate" data-handle="rotate" cx={0} cy={to} r={5.5} />
              </>
            )}
            {(b.kind === 'title' || b.kind === 'shape') && (
              <>
                <rect className="handle edge ew" data-handle="width" x={-w / 2 - 3} y={-7} width={6} height={14} rx={3} />
                <rect className="handle edge ew" data-handle="width" x={w / 2 - 3} y={-7} width={6} height={14} rx={3} />
              </>
            )}
            {b.kind === 'shape' && (
              <>
                <rect className="handle edge ns" data-handle="height" x={-7} y={-h / 2 - 3} width={14} height={6} rx={3} />
                <rect className="handle edge ns" data-handle="height" x={-7} y={h / 2 - 3} width={14} height={6} rx={3} />
              </>
            )}
            {corners.map(([x, y, dir], i) => (
              <rect key={i} className={`handle corner ${dir}`} data-handle="scale" x={x - 4.5} y={y - 4.5} width={9} height={9} rx={2} />
            ))}
          </>
        )}
      </g>
    );
  };

  const hovered = hover && !selection.includes(hover) ? boxes.find((b) => b.id === hover) : undefined;
  return (
    <svg
      ref={svg}
      className={`overlay${pick ? ' picking' : ''}${hover ? ' movable' : ''}`}
      width={width}
      height={height}
      onPointerDown={(e) => void onPointerDown(e)}
      onPointerMove={onPointerMove}
      onDoubleClick={onDoubleClick}
      onLostPointerCapture={end}
      onPointerLeave={() => setHover(null)}
    >
      {safe && (
        <g className="safe">
          <rect x={width * 0.035} y={height * 0.035} width={width * 0.93} height={height * 0.93} />
          <rect x={width * 0.05} y={height * 0.05} width={width * 0.9} height={height * 0.9} className="title-safe" />
          {[1 / 3, 2 / 3].map((f) => (
            <g key={f} className="thirds">
              <line x1={width * f} y1={0} x2={width * f} y2={height} />
              <line x1={0} y1={height * f} x2={width} y2={height * f} />
            </g>
          ))}
        </g>
      )}
      {!playing && hovered && !drag.current && outline(hovered, 'hovered', false)}
      {!playing && !editing && chosen.map((b) => outline(b, b.locked ? 'selected locked' : 'selected', b === single))}
      {guides.x !== null && <line className="guide" x1={guides.x * width} y1={0} x2={guides.x * width} y2={height} />}
      {guides.y !== null && <line className="guide" x1={0} y1={guides.y * height} x2={width} y2={guides.y * height} />}
    </svg>
  );
}
