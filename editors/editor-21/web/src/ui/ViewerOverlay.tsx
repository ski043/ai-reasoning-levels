// Direct manipulation on the picture: select, move, resize and rotate what is visible, and type
// titles right where they are.

import { useEffect, useMemo, useRef, useState } from 'react';
import { type Layer, describeFrame, titleSpec } from '../../../shared/evaluate.ts';
import { type Clip, type KeyframeProp, type Project, clamp, frameCount } from '../../../shared/model.ts';
import * as ops from '../../../shared/ops.ts';
import { textEngine, onFontsLoaded } from '../engine/text.ts';
import { setAnimated } from '../keyframes.ts';
import { isSelected, useEditor } from '../state/editor.ts';
import { useTransport } from '../state/transport.ts';
import { useUi } from '../state/ui.ts';

interface Box {
  ref: ops.Ref;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
}

function boxes(project: Project, layers: Layer[]): Box[] {
  const out: Box[] = [];
  const overlay = new Set((project.overlays ?? []).map((c) => c.id));
  for (const layer of layers) {
    const media = layer.kind === 'transition' ? (layer.to ?? layer.from) : layer.kind === 'media' ? layer : null;
    if (media) out.push({ ref: { kind: overlay.has(media.key) ? 'overlay' : 'clip', id: media.key }, cx: media.cx, cy: media.cy, w: media.w, h: media.h, rotation: media.rotation });
    else if (layer.kind === 'text') {
      const size = textEngine.measure(layer.spec, layer.canvasW);
      if (!size) continue;
      const caption = layer.key.startsWith('caption:');
      out.push({
        ref: caption ? { kind: 'caption', id: layer.key.slice(8) } : { kind: 'title', id: layer.key },
        cx: layer.cx,
        cy: layer.cy,
        w: size.width * layer.scale,
        h: size.height * layer.scale,
        rotation: layer.rotation,
      });
    } else if (layer.kind === 'shape') {
      out.push({ ref: { kind: 'shape', id: layer.key }, cx: layer.cx, cy: layer.cy, w: layer.w, h: Math.max(layer.h, project.height * 0.02), rotation: layer.rotation });
    }
  }
  return out;
}

function inside(b: Box, x: number, y: number): boolean {
  const dx = x - b.cx;
  const dy = y - b.cy;
  const c = Math.cos(-b.rotation);
  const s = Math.sin(-b.rotation);
  return Math.abs(dx * c - dy * s) <= b.w / 2 && Math.abs(dx * s + dy * c) <= b.h / 2;
}

/** Change an item according to a drag that started from `from`. */
function transform(draft: Project, ref: ops.Ref, time: number, change: { dx?: number; dy?: number; scale?: number; scaleX?: number; scaleY?: number; rotate?: number }): void {
  const item = ops.findItem(draft, ref);
  if (!item) return;
  const W = draft.width;
  const H = draft.height;
  if (ref.kind === 'clip' || ref.kind === 'overlay') {
    const c = item as Clip;
    const rel = clamp(time - c.start, 0, (c.out - c.in) / (c.speed ?? 1));
    const move = (prop: KeyframeProp & ('x' | 'y' | 'scale' | 'rotation'), make: (v: number) => number, fallback: number) =>
      setAnimated(c, prop, rel, make, fallback, draft.fps);
    if (change.dx !== undefined) move('x', (v) => v + change.dx! / W, 0), move('y', (v) => v + change.dy! / H, 0);
    if (change.scale !== undefined) move('scale', (v) => clamp(v * change.scale!, 0.02, 20), 1);
    if (change.rotate !== undefined) move('rotation', (v) => snapAngle(v + change.rotate!), 0);
  } else if (ref.kind === 'title') {
    const t = item as Project['titles'][number];
    const rel = clamp(time - t.start, 0, t.end - t.start);
    const move = (prop: 'x' | 'y' | 'scale' | 'rotation', make: (v: number) => number, fallback: number) => setAnimated(t, prop, rel, make, fallback, draft.fps);
    if (change.dx !== undefined) move('x', (v) => v + change.dx! / W, t.x), move('y', (v) => v + change.dy! / H, t.y);
    if (change.scale !== undefined) {
      if (t.keyframes?.scale?.length) move('scale', (v) => clamp(v * change.scale!, 0.05, 20), 1);
      else t.size = clamp(t.size * change.scale, 0.012, 1.2);
    }
    if (change.rotate !== undefined) move('rotation', (v) => snapAngle(v + change.rotate!), t.rotation ?? 0);
  } else if (ref.kind === 'shape') {
    const s = item as NonNullable<Project['shapes']>[number];
    if (change.dx !== undefined) (s.x += change.dx / W), (s.y += change.dy! / H);
    if (change.scaleX !== undefined) (s.w = clamp(s.w * change.scaleX, 0.01, 2)), (s.h = clamp(s.h * change.scaleY!, 0.005, 2));
    if (change.rotate !== undefined) s.rotation = snapAngle((s.rotation ?? 0) + change.rotate);
  } else if (ref.kind === 'caption' && draft.captions && change.dy !== undefined) {
    draft.captions.style.y = clamp(draft.captions.style.y + change.dy / H, 0.04, 0.96);
  }
}

function snapAngle(a: number): number {
  const near = Math.round(a / 45) * 45;
  return Math.abs(a - near) < 3 ? near : Math.round(a * 10) / 10;
}

function InlineEditor({ box, k }: { box: Box; k: number }) {
  const title = useEditor((s) => s.project!.titles.find((t) => t.id === box.ref.id));
  const height = useEditor((s) => s.project!.height);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  if (!title) return null;
  const spec = titleSpec(title, title.size * height);
  const lines = title.text.split('\n').length;
  return (
    <textarea
      ref={ref}
      className="inline-title"
      data-testid="inline-title"
      value={title.text}
      rows={lines}
      style={{
        left: box.cx * k,
        top: box.cy * k,
        minWidth: Math.max(box.w * k + 24, 160),
        fontSize: clamp(spec.px * k, 12, 160),
        textAlign: title.align ?? 'center',
        transform: `translate(-50%, -50%) rotate(${box.rotation}rad)`,
      }}
      onChange={(e) =>
        useEditor.getState().edit(
          'Edit title text',
          (p) => {
            const t = p.titles.find((x) => x.id === title.id);
            if (t) t.text = e.target.value;
          },
          `text:${title.id}`,
        )
      }
      onBlur={() => useUi.getState().editTitle(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          useUi.getState().editTitle(null);
        }
        e.stopPropagation();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    />
  );
}

export function ViewerOverlay({ width, height }: { width: number; height: number }) {
  const project = useEditor((s) => s.project!);
  const media = useEditor((s) => s.mediaMap);
  const selection = useEditor((s) => s.selection);
  const time = useTransport((s) => s.time);
  const editing = useUi((s) => s.editingTitle);
  const [, setFonts] = useState(0);
  const [guides, setGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = onFontsLoaded(() => setFonts((n) => n + 1));
    return () => void off();
  }, []);

  const k = width / project.width;
  const at = Math.min(Math.floor(time * project.fps + 1e-4), Math.max(0, frameCount(project) - 1)) / project.fps;
  const layers = useMemo(() => describeFrame(project, at, media).layers, [project, at, media]);
  const list = boxes(project, layers);
  const hidden = (b: Box) => {
    const key = b.ref.kind === 'clip' ? 'main' : b.ref.kind === 'title' ? 'titles' : b.ref.kind === 'shape' ? 'shapes' : b.ref.kind === 'caption' ? 'captions' : null;
    return !!key && !!project.tracks?.[key]?.locked;
  };

  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };

  const drag = (label: string, e: React.PointerEvent, apply: (draft: Project, p: { x: number; y: number }, shift: boolean) => void) => {
    e.stopPropagation();
    e.preventDefault();
    let moved = false;
    const start = { x: e.clientX, y: e.clientY };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 3) return;
      if (!moved) useEditor.getState().gestureStart(label);
      moved = true;
      useEditor.getState().gestureUpdate((draft) => apply(draft, local(ev), ev.shiftKey));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', escape, true);
      setGuides({ x: false, y: false });
      useEditor.getState().gestureEnd();
    };
    const escape = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      useEditor.getState().gestureCancel();
      up();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', escape, true);
  };

  const moveDrag = (box: Box, e: React.PointerEvent) => {
    const origin = local(e);
    drag('Move on picture', e, (draft, p, shift) => {
      let dx = p.x - origin.x;
      let dy = p.y - origin.y;
      if (shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      const snap = 7 / k;
      const sx = Math.abs(box.cx + dx - project.width / 2) < snap;
      const sy = Math.abs(box.cy + dy - project.height / 2) < snap;
      if (sx) dx = project.width / 2 - box.cx;
      if (sy) dy = project.height / 2 - box.cy;
      setGuides({ x: sx, y: sy });
      transform(draft, box.ref, at, { dx, dy });
    });
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = local(e);
    const hits = list.filter((b) => !hidden(b) && inside(b, p.x, p.y)).reverse();
    const current = hits.find((b) => isSelected(selection, b.ref.kind, b.ref.id));
    const hit = current ?? hits[0];
    if (!hit) return useEditor.getState().select([]);
    if (e.shiftKey || e.metaKey) useEditor.getState().toggleSelect(hit.ref);
    else if (!current) useEditor.getState().select([hit.ref]);
    moveDrag(hit, e);
  };

  const double = (e: React.MouseEvent) => {
    const p = local(e);
    const hit = list.filter((b) => b.ref.kind === 'title' && inside(b, p.x, p.y)).pop();
    if (hit) useUi.getState().editTitle(hit.ref.id);
  };

  const chosen = list.filter((b) => isSelected(selection, b.ref.kind, b.ref.id));
  const single = chosen.length === 1 && !hidden(chosen[0]!) ? chosen[0]! : null;
  const editingBox = editing ? list.find((b) => b.ref.kind === 'title' && b.ref.id === editing) : null;

  return (
    <div className="overlay" ref={root} style={{ width, height }} onPointerDown={down} onDoubleClick={double} data-testid="viewer-overlay">
      {guides.x && <div className="guide-x" />}
      {guides.y && <div className="guide-y" />}
      {chosen.map((b) =>
        editing === b.ref.id ? null : (
          <div
            key={b.ref.id}
            className="handles"
            data-box={b.ref.id}
            style={{ left: (b.cx - b.w / 2) * k, top: (b.cy - b.h / 2) * k, width: b.w * k, height: b.h * k, transform: `rotate(${b.rotation}rad)` }}
          >
            {single === b && b.ref.kind !== 'caption' && (
              <>
                {['nw', 'ne', 'sw', 'se'].map((corner) => (
                  <i
                    key={corner}
                    className={`handle ${corner}`}
                    onPointerDown={(e) => {
                      const origin = local(e);
                      const c = Math.cos(-b.rotation);
                      const s = Math.sin(-b.rotation);
                      const axis = (p: { x: number; y: number }) => ({ x: Math.abs((p.x - b.cx) * c - (p.y - b.cy) * s), y: Math.abs((p.x - b.cx) * s + (p.y - b.cy) * c) });
                      const d0 = Math.hypot(origin.x - b.cx, origin.y - b.cy) || 1;
                      const a0 = axis(origin);
                      drag('Resize', e, (draft, p, shift) => {
                        const scale = Math.hypot(p.x - b.cx, p.y - b.cy) / d0;
                        const a = axis(p);
                        const free = b.ref.kind === 'shape' && !shift;
                        transform(draft, b.ref, at, { scale, scaleX: free ? a.x / Math.max(1, a0.x) : scale, scaleY: free ? a.y / Math.max(1, a0.y) : scale });
                      });
                    }}
                  />
                ))}
                <i
                  className="handle rotate"
                  onPointerDown={(e) => {
                    const origin = local(e);
                    const a0 = Math.atan2(origin.y - b.cy, origin.x - b.cx);
                    drag('Rotate', e, (draft, p) => transform(draft, b.ref, at, { rotate: ((Math.atan2(p.y - b.cy, p.x - b.cx) - a0) * 180) / Math.PI }));
                  }}
                />
              </>
            )}
          </div>
        ),
      )}
      {editingBox && <InlineEditor box={editingBox} k={k} />}
    </div>
  );
}
