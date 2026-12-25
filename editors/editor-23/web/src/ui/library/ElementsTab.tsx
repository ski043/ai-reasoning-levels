import { LoaderCircle, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.ts';
import { useEditor } from '../../state/store.ts';
import { shapeRaster } from '../../../../shared/raster.ts';
import type { MediaItem, Shape } from '../../../../shared/types.ts';
import { ColorField } from '../common/ColorField.tsx';
import { Slider, degrees } from '../common/Slider.tsx';
import { addMediaToTimeline, addShape, addTitle } from '../edit.ts';
import { loadPref, savePref } from '../prefs.ts';
import { waitForMedia } from '../upload.ts';
import { startDrag } from './drag.ts';
import { ANNOTATIONS, GRADIENTS, PROGRESS, SHAPES, SOLIDS, STICKERS } from './elementPresets.ts';
import { addToLibrary } from './projectFiles.ts';
import type { ShapePreset } from './elementPresets.ts';

function ShapeThumb({ shape }: { shape: Partial<Shape> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const W = 160, H = 90;
    const ctx = ref.current!.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    // show full-width things whole and small things large enough to see
    const k = Math.min(1.7, 0.84 / Math.max(shape.w ?? 0.3, 0.01), 0.8 / Math.max(shape.h ?? 0.3, 0.01));
    const full: Shape = { type: 'rect', fill: '#ffffff', ...shape, id: 'p', start: 0, end: 1, x: 0.5, y: 0.5, w: (shape.w ?? 0.3) * k, h: (shape.h ?? 0.3) * k };
    if (full.strokeWidth) full.strokeWidth = Math.max(full.strokeWidth * k, 0.028);
    if (full.type === 'line') full.strokeWidth = 0.04;
    const raster = shapeRaster(full, W, H, 0.65);
    ctx.save();
    ctx.translate((W - raster.width) / 2, (H - raster.height) / 2);
    raster.draw(ctx);
    ctx.restore();
  }, [shape]);
  return <canvas ref={ref} width={160} height={90} />;
}

function ShapeGrid({ items }: { items: ShapePreset[] }) {
  return (
    <div className="shape-grid">
      {items.map((s) => (
        <button key={s.name} className="shape-card" draggable onDragStart={(e) => startDrag(e, { kind: 'shape', shape: s.shape })} onClick={() => addShape(s.shape)} data-tip={`Add ${s.name.toLowerCase()}`}>
          <ShapeThumb shape={s.shape} />
          <span>{s.name}</span>
        </button>
      ))}
    </div>
  );
}

const sticker = (emoji: string) => ({
  text: emoji,
  size: 0.2,
  color: '#ffffff',
  font: 'Inter-800',
  x: 0.5,
  y: 0.5,
  shadow: { color: '#000000', blur: 0.15, x: 0, y: 0.04, opacity: 0.4 },
  stroke: null,
  box: null,
  animIn: { type: 'pop' as const, duration: 0.4 },
});

/** the file made for these colours at this size before, so that another click does not make a copy of it */
function madeBefore(key: string, solid: string | null, width: number, height: number): MediaItem | undefined {
  const { media, mediaOrder } = useEditor.getState();
  const usable = (m: MediaItem | undefined) => !!m && m.status !== 'failed';
  const known = media[loadPref<Record<string, string>>('backgroundMedia', {})[key]];
  if (usable(known)) return known;
  // one made in another browser: the name of a plain colour says all there is to say
  if (!solid) return undefined;
  const name = `Color ${solid}.png`.toLowerCase();
  return mediaOrder.map((id) => media[id]).find((m) => usable(m) && m.name.toLowerCase() === name && m.width === width && m.height === height);
}

async function addBackground(color: string, color2?: string, angle?: number): Promise<void> {
  const { project, toast } = useEditor.getState();
  if (!project) return;
  const { width, height } = project;
  const key = [color, color2 ?? '', color2 ? angle : '', width, height].join(' ').toLowerCase();
  try {
    let item = madeBefore(key, color2 ? null : color, width, height);
    if (!item) {
      item = await api.generate({ kind: 'color', color, color2, angle, width, height });
      useEditor.getState().addMediaItem(item);
    }
    savePref('backgroundMedia', { ...loadPref('backgroundMedia', {}), [key]: item.id });
    addToLibrary(project.id, [item.id]);
    if (item.status === 'processing') item = await waitForMedia(item.id);
    addMediaToTimeline(item.id, { time: useEditor.getState().playhead });
  } catch (e) {
    toast(e instanceof Error ? e.message : 'The background could not be made.', 'error');
  }
}

function Backgrounds() {
  const [color, setColor] = useState('#3b2c85');
  const [color2, setColor2] = useState('#ff6a4d');
  const [angle, setAngle] = useState(120);
  const [busy, setBusy] = useState<string | null>(null);
  const make = async (key: string, a: string, b?: string, deg?: number) => {
    if (busy) return;
    setBusy(key);
    await addBackground(a, b, deg);
    setBusy(null);
  };
  return (
    <section>
      <h3 className="caps">Colour backgrounds</h3>
      <div className="swatch-grid">
        {SOLIDS.map((c) => (
          <button key={c} style={{ background: c }} aria-label={`Add ${c} background`} data-tip={`Add ${c} background at the playhead`} onClick={() => void make(c, c)}>
            {busy === c && <LoaderCircle size={14} className="spin" />}
          </button>
        ))}
      </div>
      <h3 className="caps">Gradients</h3>
      <div className="swatch-grid wide">
        {GRADIENTS.map((g) => (
          <button key={g.name} style={{ background: `linear-gradient(${g.angle + 90}deg, ${g.color}, ${g.color2})` }} data-tip={`Add ${g.name.toLowerCase()} background`} onClick={() => void make(g.name, g.color, g.color2, g.angle)}>
            {busy === g.name ? <LoaderCircle size={14} className="spin" /> : <span>{g.name}</span>}
          </button>
        ))}
      </div>
      <h3 className="caps">Your own gradient</h3>
      <div className="own-gradient">
        <div className="gradient-preview" style={{ background: `linear-gradient(${angle + 90}deg, ${color}, ${color2})` }} />
        <ColorField label="From" value={color} onChange={setColor} swatches={false} />
        <ColorField label="To" value={color2} onChange={setColor2} swatches={false} />
        <Slider label="Angle" value={angle} min={0} max={360} step={1} def={120} onChange={setAngle} {...degrees} />
        <button className="btn wide-button" disabled={!!busy} onClick={() => void make('own', color, color2, angle)}>
          {busy === 'own' ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />} Add at playhead
        </button>
      </div>
    </section>
  );
}

export function ElementsTab() {
  return (
    <>
      <header className="panel-head">
        <h2>Elements</h2>
      </header>
      <div className="panel-scroll">
        <h3 className="caps">Shapes</h3>
        <ShapeGrid items={SHAPES} />
        <h3 className="caps">Point things out</h3>
        <ShapeGrid items={ANNOTATIONS} />
        <h3 className="caps">Progress bars</h3>
        <ShapeGrid items={PROGRESS} />
        <h3 className="caps">Stickers</h3>
        <div className="sticker-grid">
          {STICKERS.map((s) => (
            <button key={s} draggable onDragStart={(e) => startDrag(e, { kind: 'title', title: sticker(s) })} onClick={() => addTitle(sticker(s))} aria-label={`Add sticker ${s}`}>
              {s}
            </button>
          ))}
        </div>
        <Backgrounds />
      </div>
    </>
  );
}
