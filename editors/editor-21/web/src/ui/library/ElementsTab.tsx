import { ArrowUpRight, Circle, Droplets, Grid3x3, Lamp, Minus, Square, Loader } from 'lucide-react';
import type { ShapeType } from '../../../../shared/model.ts';
import { STICKERS } from '../../../../shared/presets.ts';
import { addShape, addTitle, importFiles } from '../../actions.ts';
import { toast } from '../../state/toasts.ts';
import { draggable } from './Library.tsx';

const SHAPES: { type: ShapeType; name: string; icon: typeof Square }[] = [
  { type: 'arrow', name: 'Arrow', icon: ArrowUpRight },
  { type: 'rect', name: 'Box', icon: Square },
  { type: 'ellipse', name: 'Circle', icon: Circle },
  { type: 'line', name: 'Line', icon: Minus },
  { type: 'blur', name: 'Blur area', icon: Droplets },
  { type: 'pixelate', name: 'Pixelate', icon: Grid3x3 },
  { type: 'spotlight', name: 'Spotlight', icon: Lamp },
  { type: 'progress', name: 'Progress bar', icon: Loader },
];

const CARDS = [
  { name: 'Black', colors: ['#000000'] },
  { name: 'White', colors: ['#ffffff'] },
  { name: 'Ink', colors: ['#17181c'] },
  { name: 'Ember', colors: ['#ff7a45', '#b3244c'] },
  { name: 'Lagoon', colors: ['#0f766e', '#1e3a8a'] },
  { name: 'Grape', colors: ['#6d28d9', '#0f172a'] },
  { name: 'Sand', colors: ['#f4e9d8', '#d9b98c'] },
  { name: 'Meadow', colors: ['#bef264', '#15803d'] },
];

/** A background card is simply a picture, drawn here and uploaded. */
function addCard(card: (typeof CARDS)[number]): void {
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d')!;
  if (card.colors.length > 1) {
    const g = ctx.createLinearGradient(0, 0, 1920, 1080);
    g.addColorStop(0, card.colors[0]!);
    g.addColorStop(1, card.colors[1]!);
    ctx.fillStyle = g;
  } else ctx.fillStyle = card.colors[0]!;
  ctx.fillRect(0, 0, 1920, 1080);
  canvas.toBlob((blob) => {
    if (!blob) return toast('The card could not be made.', 'error');
    importFiles([new File([blob], `${card.name} background.png`, { type: 'image/png' })], { where: { kind: 'main' } });
  }, 'image/png');
}

export function ElementsTab() {
  return (
    <div className="panel">
      <h3>Point, hide and highlight</h3>
      <div className="tiles">
        {SHAPES.map((s) => (
          <button key={s.type} className="tile" onClick={() => addShape(s.type)} {...draggable('shape', s.type)} data-shape={s.type}>
            <s.icon size={22} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      <h3>Stickers</h3>
      <div className="stickers">
        {STICKERS.map((s) => (
          <button
            key={s}
            onClick={() => addTitle({ text: s, x: 0.5, y: 0.45, size: 0.16, color: '#ffffff', animIn: 'pop', animDuration: 0.3 })}
            aria-label={`Sticker ${s}`}
          >
            {s}
          </button>
        ))}
      </div>
      <h3>Background cards</h3>
      <div className="swatches">
        {CARDS.map((c) => (
          <button key={c.name} style={{ background: c.colors.length > 1 ? `linear-gradient(135deg, ${c.colors.join(', ')})` : c.colors[0] }} onClick={() => addCard(c)} title={c.name} aria-label={`${c.name} background`} />
        ))}
      </div>
    </div>
  );
}
