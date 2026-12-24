import { useEffect, useRef, useState } from 'react';
import { LOOKS, type Look } from '../../../../shared/looks.ts';
import { sourceTimeAt } from '../../../../shared/model.ts';
import * as ops from '../../../../shared/ops.ts';
import { applyLook, targetClips } from '../../actions.ts';
import { useEditor } from '../../state/editor.ts';
import { useTransport } from '../../state/transport.ts';
import { onAssets, sheet, still, thumbsOf } from '../timeline/assets.ts';

const W = 112;
const H = 63;

/** The same arithmetic as the shader, for a small preview. */
function apply(data: Uint8ClampedArray, look: Look): void {
  const m = look.matrix;
  const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  for (let i = 0; i < data.length; i += 4) {
    const c = [data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255] as const;
    let o = [0, 1, 2].map((k) => m[k * 3]! * c[0] + m[k * 3 + 1]! * c[1] + m[k * 3 + 2]! * c[2] + look.offset[k]!);
    const y = luma(o[0]!, o[1]!, o[2]!);
    o = o.map((v) => (y + (v - y) * look.saturation - 0.5) * look.contrast + 0.5);
    const l = Math.min(1, Math.max(0, luma(o[0]!, o[1]!, o[2]!)));
    o = o.map((v, k) => v + look.shadows[k]! * (1 - l) * (1 - l) + look.highlights[k]! * l * l);
    for (let k = 0; k < 3; k++) data[i + k] = (look.lift + o[k]! * (1 - look.lift)) * 255;
  }
}

/** A frame of the clip the look would go on, or a stand-in scene. */
function useSample(): HTMLCanvasElement {
  const project = useEditor((s) => s.project!);
  const media = useEditor((s) => s.mediaMap);
  const selection = useEditor((s) => s.selection);
  const time = useTransport((s) => (s.playing ? -1 : Math.round(s.time)));
  const [assets, setAssets] = useState(0);
  const canvas = useRef(document.createElement('canvas'));
  const [, redraw] = useState(0);
  useEffect(() => {
    const off = onAssets(() => setAssets((n) => n + 1));
    return () => void off();
  }, []);
  useEffect(() => {
    const c = canvas.current;
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#5b8fd1');
    sky.addColorStop(0.62, '#f1c9a0');
    sky.addColorStop(0.63, '#4d6b45');
    sky.addColorStop(1, '#1f2a1c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.arc(78, 28, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c4806a';
    ctx.beginPath();
    ctx.arc(34, 40, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8e3b46';
    ctx.fillRect(20, 50, 28, 13);

    const ref = targetClips()[0];
    const clip = ref && (ops.findItem(project, ref) as { mediaId: string; start: number; in: number; out: number } | undefined);
    const m = clip && media.get(clip.mediaId);
    if (clip && m) {
      if (m.type === 'image') {
        const img = still(clip.mediaId);
        if (img) ctx.drawImage(img, 0, 0, W, H);
      } else {
        const info = thumbsOf(clip.mediaId);
        const t = sourceTimeAt(clip, Math.max(clip.start, useTransport.getState().time));
        const index = info && Math.max(0, Math.min(info.count - 1, Math.round(Math.min(clip.out, t) / info.interval)));
        const img = info && sheet(clip.mediaId, Math.floor(index! / (info.columns * info.rows)));
        if (info && img) {
          const cell = index! % (info.columns * info.rows);
          ctx.drawImage(img, (cell % info.columns) * info.width, Math.floor(cell / info.columns) * info.height, info.width, info.height, 0, 0, W, H);
        }
      }
    }
    redraw((n) => n + 1);
  }, [project, media, selection, time, assets]);
  return canvas.current;
}

function Swatch({ sample, look }: { sample: HTMLCanvasElement; look: Look | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d', { willReadFrequently: true })!;
    if (!sample.width) return;
    ctx.drawImage(sample, 0, 0);
    if (look) {
      const data = ctx.getImageData(0, 0, W, H);
      apply(data.data, look);
      ctx.putImageData(data, 0, 0);
    }
  });
  return <canvas ref={ref} width={W} height={H} />;
}

export function LooksTab() {
  const sample = useSample();
  const selection = useEditor((s) => s.selection);
  const project = useEditor((s) => s.project!);
  const ref = targetClips()[0];
  const clip = ref && (ops.findItem(project, ref) as { look?: { id: string; amount: number } } | undefined);
  const current = clip?.look?.id ?? null;
  return (
    <div className="panel" data-selected={selection.length}>
      <div className="looks">
        <button className={current === null ? 'look on' : 'look'} onClick={() => applyLook(null)}>
          <Swatch sample={sample} look={null} />
          <span>Original</span>
        </button>
        {LOOKS.map((l) => (
          <button key={l.id} className={current === l.id ? 'look on' : 'look'} onClick={() => applyLook(l.id)} data-look={l.id}>
            <Swatch sample={sample} look={l} />
            <span>{l.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">A look goes on the selected clips, or the clip under the playhead. Its strength is in the inspector under Color.</p>
      {current && (
        <div className="row">
          <button className="wide" onClick={() => applyLook(current, true)}>
            Use on every clip
          </button>
          <button className="wide" onClick={() => applyLook(null, true)}>
            Clear all looks
          </button>
        </div>
      )}
    </div>
  );
}
