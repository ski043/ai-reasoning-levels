// Titles, shapes and stickers, transitions and looks, all previewed with the
// same compositor that renders the video.
import { useEffect, useRef, useState } from 'react';
import { Ban, CopyPlus, Plus, Sparkles } from 'lucide-react';
import type { Clip, ProjectData, Shape, Title, TransitionType } from '../../../shared/model.ts';
import { drawTitle, type Ctx, type Surface } from '../../../shared/text.ts';
import { renderFrame, type RenderEnv } from '../../../shared/render.ts';
import { TITLE_PRESETS, TRANSITIONS, type TitlePreset } from '../../../shared/presets.ts';
import { gradePixel, LOOKS } from '../../../shared/color.ts';
import { findRef, newId, snapFrame, freeTrack } from '../../../shared/ops.ts';
import { frameCount, sortByStart } from '../../../shared/time.ts';
import { edit, get, toast, useStore } from '../../store.ts';
import { addShape, addTitle, addTransitionsEverywhere, applyTransition, clipAt, playhead } from '../../actions.ts';
import { loadFonts } from '../../engine/preview.ts';
import { poster } from '../../timeline/assets.ts';
import { startDrag } from '../../timeline/dnd.ts';
import { transport } from '../../engine/transport.ts';
import { Button, Slider } from '../controls.tsx';
import { useAssets } from './MediaPanel.tsx';

const W = 320;
const H = 180;

function scratch(): () => Surface {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  return () => ({ canvas, ctx: ctx as unknown as Ctx });
}

function useFonts(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void loadFonts().then(() => setReady(true));
  }, []);
  return ready;
}

/** A small canvas drawn by `paint(ctx, progress)`; animates while hovered. */
function Art({ paint, seconds, still, version }: { paint: (ctx: CanvasRenderingContext2D, progress: number) => void; seconds: number; still: number; version?: unknown }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    if (!hover) {
      paint(ctx, still);
      return;
    }
    let raf = 0;
    const started = performance.now();
    const loop = () => {
      paint(ctx, ((performance.now() - started) / 1000 / seconds) % 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [hover, version]);
  return (
    <div className="art" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
      <canvas ref={ref} width={W} height={H} />
    </div>
  );
}

// ---------------------------------------------------------------- titles

function TitleTile({ preset, ready }: { preset: TitlePreset; ready: boolean }) {
  const surface = useRef(scratch());
  const title: Title = {
    ...preset.style,
    id: preset.id,
    text: preset.sample,
    start: 0,
    end: preset.duration,
    x: 0.5,
    y: 0.5,
    size: Math.max(preset.style.size, preset.style.size < 0.07 ? 0.11 : 0.14),
  };
  return (
    <div
      className="tile"
      role="button"
      tabIndex={0}
      draggable
      data-testid={`title-${preset.id}`}
      onDragStart={(e) => startDrag(e, { kind: 'title', preset: preset.id })}
      onClick={() => addTitle(preset)}
      onKeyDown={(e) => e.key === 'Enter' && addTitle(preset)}
      title={`Add "${preset.name}" at the playhead, or drag it onto the timeline`}
    >
      <Art
        seconds={preset.duration}
        still={0.55}
        version={ready}
        paint={(ctx, p) => {
          ctx.clearRect(0, 0, W, H);
          drawTitle(ctx as unknown as Ctx, title, p * preset.duration, preset.duration, W, H, surface.current);
        }}
      />
      <span>{preset.name}</span>
    </div>
  );
}

export function TextPanel() {
  const ready = useFonts();
  return (
    <>
      <div className="panel-header">
        <h3>Titles</h3>
        <Button variant="primary" icon={Plus} onClick={() => addTitle()}>
          Add title
        </Button>
      </div>
      <div className="panel-body">
        <p className="panel-note">Click to add at the playhead. Then type, drag and resize it right on the picture.</p>
        <div className="tile-grid">
          {TITLE_PRESETS.map((p) => (
            <TitleTile key={p.id} preset={p} ready={ready} />
          ))}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- elements

interface ElementPreset {
  id: string;
  name: string;
  shape: Shape;
  color?: string;
  /** Place and length different from the defaults. */
  place?: 'progress';
}

function shapes(width: number, height: number): ElementPreset[] {
  const square = (w: number) => ({ width: w, height: Math.round(((w * width) / height) * 1000) / 1000 });
  return [
    { id: 'rect', name: 'Rectangle', shape: { type: 'rect', width: 0.3, height: 0.22, fill: '#ff7a45', stroke: null, strokeWidth: 0, radius: 0.12 } },
    { id: 'frame', name: 'Highlight box', shape: { type: 'rect', width: 0.34, height: 0.28, fill: null, stroke: '#ffd60a', strokeWidth: 0.012, radius: 0.1 } },
    { id: 'circle', name: 'Circle', shape: { type: 'ellipse', ...square(0.14), fill: '#4fd1a5', stroke: null, strokeWidth: 0 } },
    { id: 'ring', name: 'Ring marker', shape: { type: 'ellipse', ...square(0.16), fill: null, stroke: '#ff3b30', strokeWidth: 0.012 } },
    { id: 'arrow', name: 'Arrow', shape: { type: 'arrow', width: 0.24, height: 0.12, fill: '#ff3b30', stroke: '#ffffff', strokeWidth: 0.006 } },
    { id: 'line', name: 'Line', shape: { type: 'line', width: 0.4, height: 0.01, fill: '#ffffff', stroke: null, strokeWidth: 0 } },
    { id: 'star', name: 'Star', shape: { type: 'star', ...square(0.12), fill: '#ffd60a', stroke: null, strokeWidth: 0 } },
    { id: 'progress', name: 'Progress bar', shape: { type: 'progress', width: 0.9, height: 0.018, fill: '#ff7a45', stroke: 'rgba(255,255,255,0.3)', strokeWidth: 0, radius: 0.5 }, place: 'progress' },
    { id: 'dim', name: 'Darken picture', shape: { type: 'rect', width: 1, height: 1, fill: 'rgba(0,0,0,0.5)', stroke: null, strokeWidth: 0 } },
    { id: 'band', name: 'Colour band', shape: { type: 'rect', width: 1, height: 0.2, fill: 'rgba(12,14,18,0.82)', stroke: null, strokeWidth: 0 } },
  ];
}

const STICKERS = ['👍', '🔥', '⭐', '❤️', '😂', '🎉', '✅', '❌', '⚠️', '💡', '👉', '👇', '💯', '📌', '🚀', '👀', '🤯', '💰'];

function addElement(el: ElementPreset): void {
  if (el.place !== 'progress') return addShape(el.shape);
  const d = get().data!;
  const id = newId('s');
  const end = frameCount(d) / d.fps || 10;
  edit('Add progress bar', (p) => {
    const track = freeTrack(p.titles, 0, end, 0);
    p.titles.push({ id, text: '', start: 0, end: snapFrame(end, p.fps), x: 0.5, y: 0.965, size: 0.05, color: '#ff7a45', track, shape: el.shape });
  }, { selection: [id] });
  toast('The progress bar spans the whole video.');
}

export function addSticker(emoji: string): void {
  const d = get().data!;
  const id = newId('t');
  const start = playhead();
  const end = snapFrame(start + 2.5, d.fps);
  edit('Add sticker', (p) => {
    const track = freeTrack(p.titles, start, end, 0);
    p.titles.push({ id, text: emoji, start, end, x: 0.5, y: 0.5, size: 0.2, color: '#ffffff', font: 'inter', weight: 700, track, animIn: { type: 'pop', duration: 0.4 }, animOut: { type: 'fade', duration: 0.2 } });
  }, { selection: [id] });
  transport.pause();
  transport.seek(start + 0.5);
}

function ElementTile({ el }: { el: ElementPreset }) {
  const surface = useRef(scratch());
  const d = useStore((s) => s.data)!;
  const k = Math.min(1, el.shape.type === 'progress' || el.shape.width >= 1 ? 1 : 2);
  const title: Title = {
    id: el.id,
    text: '',
    start: 0,
    end: 2,
    x: 0.5,
    y: 0.5,
    size: 0.1,
    color: '#fff',
    shape: { ...el.shape, width: Math.min(0.94, el.shape.width * k), height: Math.min(0.94, ((el.shape.height * d.height) / d.width) * (W / H) * k), strokeWidth: el.shape.strokeWidth * 2 },
  };
  return (
    <div className="tile" role="button" tabIndex={0} data-testid={`element-${el.id}`} onClick={() => addElement(el)} onKeyDown={(e) => e.key === 'Enter' && addElement(el)}>
      <Art
        seconds={2}
        still={0.6}
        paint={(ctx, p) => {
          ctx.clearRect(0, 0, W, H);
          drawTitle(ctx as unknown as Ctx, title, p * 2, 2, W, H, surface.current);
        }}
      />
      <span>{el.name}</span>
    </div>
  );
}

export function ElementsPanel() {
  const data = useStore((s) => s.data)!;
  return (
    <>
      <div className="panel-header">
        <h3>Elements</h3>
      </div>
      <div className="panel-body">
        <div className="group-title">Shapes</div>
        <div className="tile-grid">
          {shapes(data.width, data.height).map((el) => (
            <ElementTile key={el.id} el={el} />
          ))}
        </div>
        <div className="group-title">Stickers</div>
        <div className="tile-grid three">
          {STICKERS.map((s) => (
            <button key={s} type="button" className="tile" aria-label={`Sticker ${s}`} onClick={() => addSticker(s)}>
              <div className="art" style={{ fontSize: 30 }}>
                {s}
              </div>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- transitions

function sampleFrame(letter: string, from: string, to: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '900 84px Inter, system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, W / 2, H / 2 + 4);
  return c;
}

let samples: [HTMLCanvasElement, HTMLCanvasElement] | null = null;
const surfaces = new Map<string, Surface>();

const sampleEnv: RenderEnv = {
  W,
  H,
  source: (layer) => {
    samples ??= [sampleFrame('A', '#31407a', '#5a2a6e'), sampleFrame('B', '#c4632c', '#d99a2b')];
    return { image: samples[layer.clip.id === 'a' ? 0 : 1], width: W, height: H };
  },
  surface: (name, width, height) => {
    let s = surfaces.get(name);
    if (!s) {
      const canvas = document.createElement('canvas');
      s = { canvas, ctx: canvas.getContext('2d') as unknown as Ctx };
      surfaces.set(name, s);
    }
    const canvas = s.canvas as HTMLCanvasElement;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return s;
  },
};

function sampleProject(type: TransitionType): ProjectData {
  const clip = (id: string, start: number): Clip => ({ id, mediaId: id, start, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0 });
  return { name: '', width: W, height: H, fps: 30, clips: [clip('a', 0), { ...clip('b', 1), transition: { type, duration: 0.8 } }], audio: [], titles: [] };
}

function TransitionTile({ type, name, active }: { type: TransitionType; name: string; active: boolean }) {
  const project = useRef(sampleProject(type));
  return (
    <div
      className={`tile ${active ? 'on' : ''}`}
      role="button"
      tabIndex={0}
      draggable
      data-testid={`transition-${type}`}
      onDragStart={(e) => startDrag(e, { kind: 'transition', type })}
      onClick={() => applyTransition(type)}
      onKeyDown={(e) => e.key === 'Enter' && applyTransition(type)}
    >
      <Art seconds={1.4} still={0.5} paint={(ctx, p) => renderFrame(ctx as unknown as Ctx, project.current, Math.round(16 + p * 28), sampleEnv)} />
      <span>{name}</span>
    </div>
  );
}

export function TransitionsPanel() {
  const data = useStore((s) => s.data)!;
  const selected = useStore((s) => s.transitionSelected);
  const clip = data.clips.find((c) => c.id === selected);
  const current = clip?.transition;
  return (
    <>
      <div className="panel-header">
        <h3>Transitions</h3>
      </div>
      <div className="panel-body">
        <p className="panel-note">Click to use on the selected clip or the nearest cut, or drag onto a cut.</p>
        {current && (
          <div className="button-row">
            <Button icon={CopyPlus} onClick={() => addTransitionsEverywhere(current.type, current.duration)}>
              Use on every cut
            </Button>
          </div>
        )}
        <div className="tile-grid">
          {TRANSITIONS.map((t) => (
            <TransitionTile key={t.type} type={t.type} name={t.name} active={current?.type === t.type} />
          ))}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- looks

/** Clips a look applies to: the selection, or what is under the playhead. */
function lookTargets(): Clip[] {
  const s = get();
  const d = s.data!;
  const chosen = s.selection.map((id) => findRef(d, id)).filter((r) => r && (r.kind === 'clip' || r.kind === 'overlay')).map((r) => r!.item as Clip);
  if (chosen.length) return chosen;
  const under = clipAt(playhead());
  return under ? [under] : [];
}

function setLook(id: string | null, amount = 1, key?: string): void {
  const ids = new Set(lookTargets().map((c) => c.id));
  if (!ids.size) {
    toast('Select a clip first, or move the playhead onto one.');
    return;
  }
  edit(id ? 'Look' : 'Remove look', (p) => {
    for (const c of [...p.clips, ...(p.overlays ?? [])]) {
      if (!ids.has(c.id)) continue;
      if (id) c.look = { id, amount };
      else delete c.look;
    }
  }, key ? { merge: key } : {});
}

function source(data: ProjectData, selection: string[]): { image: CanvasImageSource; width: number; height: number } | null {
  const clips = sortByStart(data.clips);
  const clip = clips.find((c) => selection.includes(c.id)) ?? clipAt(playhead()) ?? clips[0];
  const media = clip && get().media[clip.mediaId];
  const image = media?.ready?.poster ? poster(media.id) : null;
  return image ? { image, width: image.width, height: image.height } : null;
}

function paintLook(ctx: CanvasRenderingContext2D, look: string | null, src: ReturnType<typeof source>): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  if (src) {
    const k = Math.max(w / src.width, h / src.height);
    ctx.drawImage(src.image, (w - src.width * k) / 2, (h - src.height * k) / 2, src.width * k, src.height * k);
  } else {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#2b5876');
    g.addColorStop(0.5, '#d9a066');
    g.addColorStop(1, '#4e4376');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  if (!look) return;
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const value = { id: look, amount: 1 };
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = gradePixel(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, undefined, value);
    px[i] = r * 255;
    px[i + 1] = g * 255;
    px[i + 2] = b * 255;
  }
  ctx.putImageData(image, 0, 0);
}

function LookTile({ id, name, on, src, version }: { id: string | null; name: string; on: boolean; src: ReturnType<typeof source>; version: unknown }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    paintLook(ref.current!.getContext('2d', { willReadFrequently: true })!, id, src);
  }, [id, src?.image, version]);
  return (
    <button type="button" className={`tile ${on ? 'on' : ''}`} data-testid={`look-${id ?? 'none'}`} onClick={() => setLook(id)}>
      <div className="art">
        <canvas ref={ref} width={144} height={81} />
        {!id && <Ban size={20} style={{ position: 'absolute' }} />}
      </div>
      <span>{name}</span>
    </button>
  );
}

export function LooksPanel() {
  const data = useStore((s) => s.data)!;
  const selection = useStore((s) => s.selection);
  const version = useAssets();
  const src = source(data, selection);
  const target = lookTargets()[0];
  const current = target?.look;
  return (
    <>
      <div className="panel-header">
        <h3>Looks</h3>
        {current && (
          <Button
            variant="ghost"
            icon={Sparkles}
            onClick={() => {
              const look = current;
              edit('Look on all clips', (p) => {
                for (const c of p.clips) c.look = { ...look };
              });
            }}
          >
            Apply to all
          </Button>
        )}
      </div>
      <div className="panel-body">
        {current && (
          <Slider label="Intensity" value={current.amount} min={0} max={1} scale={100} suffix="%" reset={1} onChange={(v, gesture) => setLook(current.id, v, gesture)} />
        )}
        <div className="tile-grid">
          <LookTile id={null} name="Original" on={!current} src={src} version={version} />
          {LOOKS.map((l) => (
            <LookTile key={l.id} id={l.id} name={l.name} on={current?.id === l.id} src={src} version={version} />
          ))}
        </div>
      </div>
    </>
  );
}
