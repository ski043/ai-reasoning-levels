import { useEffect, useLayoutEffect, useRef } from 'react';
import { Bookmark } from 'lucide-react';
import type { Marker } from '../../../shared/model/types.ts';
import { exactFps, formatDuration, formatTimecode } from '../../../shared/timeline/time.ts';
import { look, projectLength, seek } from '../engine/index.ts';
import { onGrid } from '../edit/model.ts';
import { trackPointer } from '../lib/pointer.ts';
import { cx } from '../lib/util.ts';
import { addMarker, clearMarks, goTo } from '../state/actions.ts';
import { beginDrag, cancelDrag, doc, drag, edit, endDrag, store, useEditor } from '../state/editor.ts';
import { openMenu } from '../ui/float.tsx';
import { startScrub } from './gestures.ts';
import { LEAD_IN, timeAt } from './view.ts';

export const RULER = 27;
const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600];

/** The time scale. It is redrawn for the part on screen, however long the project is. */
export function Ruler({ zoom, fps, width }: { zoom: number; fps: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const range = useEditor((s) => s.range);

  useLayoutEffect(() => {
    const el = canvas.current!;
    const box = el.closest('.tl-scroll')!;
    const ratio = window.devicePixelRatio || 1;
    let request = 0;
    const draw = () => {
      request = 0;
      const left = box.scrollLeft - LEAD_IN;
      if (el.width !== Math.round(width * ratio)) { el.width = Math.round(width * ratio); el.height = Math.round(RULER * ratio); }
      const g = el.getContext('2d')!;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, RULER);
      const rate = exactFps(fps);
      const frames = [1, 2, 5, 10].map((n) => n / rate).filter((s) => s < 0.45);
      const big = [...frames, ...STEPS].find((s) => s * zoom >= 78) ?? 7200;
      const parts = big < 0.5 ? Math.max(1, Math.round(big * rate)) : big <= 1 ? (zoom / rate > 5 ? Math.round(big * rate) : 5) : big === 15 || big === 30 ? 3 : big === 60 ? 6 : 5;
      const small = big / parts;
      const from = Math.max(0, Math.floor(left / zoom / big));
      const end = projectLength();
      g.font = '500 10.5px "JetBrains Mono", monospace';
      g.textBaseline = 'middle';
      for (let i = from; i * big * zoom - left < width; i++) {
        const t = i * big;
        const x = Math.round(t * zoom - left) + 0.5;
        g.fillStyle = t <= end + 1e-6 ? '#9b978e' : '#54524d';
        g.fillText(big < 1 ? formatTimecode(t, fps).slice(3) : formatDuration(t, 0), x + 5, 9.5);
        g.fillStyle = '#4a5058';
        g.fillRect(x - 0.5, 4, 1, RULER - 4);
        g.fillStyle = '#333940';
        for (let k = 1; k < parts; k++) g.fillRect(Math.round((t + k * small) * zoom - left), RULER - 6, 1, 6);
      }
    };
    const soon = () => { request ||= requestAnimationFrame(draw); };
    draw();
    void document.fonts?.ready.then(soon);
    box.addEventListener('scroll', soon, { passive: true });
    return () => { box.removeEventListener('scroll', soon); cancelAnimationFrame(request); };
  }, [zoom, fps, width]);

  // The end of the project may move without a new scale.
  const length = useEditor((s) => s.doc);
  useEffect(() => { canvas.current?.closest('.tl-scroll')?.dispatchEvent(new Event('scroll')); }, [length]);

  const from = range.from ?? 0;
  const to = range.to ?? projectLength();
  const marked = range.from !== null || range.to !== null;
  return (
    <>
      <canvas ref={canvas} className="scale" style={{ width, height: RULER }} />
      <div className="ruler-hit" onPointerDown={(e) => { if (e.button === 0) startScrub(e); }}
        onContextMenu={(e) => {
          e.preventDefault();
          const t = timeAt(e.clientX);
          openMenu(e, [
            { label: 'Go here', run: () => goTo(t) },
            { label: 'Add marker here', run: () => { addMarker(t); } },
            { label: 'Add chapter here', run: () => { addMarker(t, true); } },
            '-',
            { label: 'Range starts here', run: () => store.set({ range: { ...range, from: onGrid(doc(), t) } }) },
            { label: 'Range ends here', run: () => store.set({ range: { ...range, to: onGrid(doc(), t) } }) },
            { label: 'Clear range', off: !marked, run: clearMarks },
          ]);
        }}
      />
      {marked && (
        <div className="range-band" style={{ left: LEAD_IN + from * zoom, width: Math.max(2, (to - from) * zoom) }}>
          <b onPointerDown={(e) => dragRange(e, 'from')} /><b onPointerDown={(e) => dragRange(e, 'to')} />
        </div>
      )}
    </>
  );
}

function dragRange(e: React.PointerEvent, side: 'from' | 'to'): void {
  e.stopPropagation();
  trackPointer(e, {
    threshold: 1, cursor: 'ew-resize',
    move: (m) => {
      const { range } = store.get();
      const t = Math.min(projectLength(), onGrid(doc(), timeAt(m.x)));
      const next = { from: range.from ?? 0, to: range.to ?? projectLength(), [side]: t };
      if (next.to > next.from) { store.set({ range: next }); look(side === 'to' ? Math.max(next.from, t - 1 / exactFps(doc().fps)) : t); }
    },
    end: () => look(null),
    cancel: () => look(null),
  });
}

export const MARKER_COLORS = ['#ffb224', '#ff7566', '#e07ad1', '#8a8cff', '#4bb4ff', '#3fd0b0', '#7ed957', '#ece9e2'];

export function MarkerFlag({ marker, zoom, shift }: { marker: Marker; zoom: number; shift: number }) {
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    trackPointer(e, {
      cursor: 'ew-resize',
      start: beginDrag,
      move: (m) => {
        const t = Math.max(0, onGrid(doc(), marker.t + m.dx / store.get().zoom));
        drag((p) => ({ ...p, markers: p.markers?.map((x) => (x.id === marker.id ? { ...x, t } : x)).sort((a, b) => a.t - b.t) }));
        look(t);
      },
      end: () => { endDrag('Move marker'); look(null); },
      cancel: () => { cancelDrag(); look(null); },
      click: () => seek(marker.t + 1e-4),
    });
  };
  const patch = (label: string, change: Partial<Marker> | null) => edit(label, (p) => ({ ...p, markers: change ? p.markers?.map((x) => (x.id === marker.id ? { ...x, ...change } : x)) : p.markers?.filter((x) => x.id !== marker.id) }));
  return (
    <button
      type="button" data-marker={marker.id} className={cx('marker', marker.chapter && 'chapter')} style={{ left: LEAD_IN + marker.t * zoom + shift, '--c': marker.color ?? MARKER_COLORS[0] } as React.CSSProperties}
      aria-label={`${marker.chapter ? 'Chapter' : 'Marker'} ${marker.name}`} data-tip={marker.name || undefined} onPointerDown={down}
      onDoubleClick={() => window.dispatchEvent(new CustomEvent('kerf:marker', { detail: marker.id }))}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(e, [
          { label: 'Name and colour…', run: () => window.dispatchEvent(new CustomEvent('kerf:marker', { detail: marker.id })) },
          { label: marker.chapter ? 'Turn into a marker' : 'Turn into a chapter', run: () => patch('Change marker', marker.chapter ? { chapter: undefined } : { chapter: true, on: undefined }) },
          { label: 'Delete', bad: true, run: () => patch('Delete marker', null) },
        ]);
      }}
    >
      {marker.chapter ? <Bookmark size={11} fill="currentColor" /> : <i />}
      {marker.name && <span>{marker.name}</span>}
    </button>
  );
}
