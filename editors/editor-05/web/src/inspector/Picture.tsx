import { useContext, useMemo, type ReactNode } from 'react';
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, Crop as CropIcon, FlipHorizontal2, FlipVertical2, Pipette, RotateCw, SquareDashedMousePointer } from 'lucide-react';
import type { BlendMode, Clip, Mask, Title } from '../../../shared/model/types.ts';
import { tied } from '../../../shared/render/follow.ts';
import { cursor, player } from '../engine/index.ts';
import { largestZoom, steadying } from '../engine/steady.ts';
import { mapItems, tidy, type Entry } from '../edit/model.ts';
import { closeness, withCloseness } from '../edit/ties.ts';
import { edit, mediaOf, store, toast, useEditor } from '../state/editor.ts';
import { useStore } from '../lib/store.ts';
import { framesOf, valueAt, withValue } from '../state/keys.ts';
import { Button, ColorField, IconButton, KeyButton, Progress, Row, Section, Segmented } from '../ui/kit.tsx';
import { fitRatio, NO_CROP, withPlace } from '../viewer/place.ts';
import { keysFor, Num, pixelsOf, Select, Selected, Toggle, useCursor, useEntries, useFirst, usePatch } from './parts.tsx';

/** Place, crop, edges, mask and background removal. */

const BLENDS: readonly { id: BlendMode; label: string; group?: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'multiply', label: 'Multiply', group: 'Darker' }, { id: 'darken', label: 'Darken', group: 'Darker' }, { id: 'colorburn', label: 'Colour burn', group: 'Darker' },
  { id: 'screen', label: 'Screen', group: 'Brighter' }, { id: 'lighten', label: 'Lighten', group: 'Brighter' }, { id: 'add', label: 'Add', group: 'Brighter' }, { id: 'colordodge', label: 'Colour dodge', group: 'Brighter' },
  { id: 'overlay', label: 'Overlay', group: 'More contrast' }, { id: 'softlight', label: 'Soft light', group: 'More contrast' }, { id: 'hardlight', label: 'Hard light', group: 'More contrast' },
  { id: 'difference', label: 'Difference', group: 'Special' }, { id: 'exclusion', label: 'Exclusion', group: 'Special' }, { id: 'color', label: 'Colour', group: 'Special' }, { id: 'luminosity', label: 'Brightness', group: 'Special' },
];

const POSE = ['x', 'y', 'scale', 'rotation'] as const;
const REST = [0.5, 0.5, 1, 0] as const;

/** Moves every selected item to an edge or the middle of the picture. */
function align(entries: readonly Entry[], side: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'): void {
  const time = cursor.value;
  const boxes = player.shown.value.boxes;
  const flat = side === 'left' || side === 'center' || side === 'right';
  if (!entries.some((e) => boxes.some((b) => b.id === e.id))) { toast('Move the playhead onto it first.'); return; }
  edit('Align', (p) => mapItems(p, new Set(entries.map((e) => e.id)), (e) => {
    const box = boxes.find((b) => b.id === e.id);
    if (!box) return e.item;
    const turned = Math.abs(Math.sin((box.rotation * Math.PI) / 180));
    const straight = Math.abs(Math.cos((box.rotation * Math.PI) / 180));
    const k = p.width / p.height;
    const half = flat ? (box.w * straight + (box.h / k) * turned) / 2 : (box.h * straight + box.w * k * turned) / 2;
    const to = side === 'left' || side === 'top' ? half : side === 'right' || side === 'bottom' ? 1 - half : 0.5;
    const [x, y] = tied(box.tie ?? null, valueAt(e, 'x', 0.5, time), valueAt(e, 'y', 0.5, time), k);
    return withPlace(e, box.tie, flat ? x + to - box.cx : x, flat ? y : y + to - box.cy, time);
  }));
}

export function Place({ size = true, children }: { size?: boolean; children?: ReactNode }) {
  const chosen = useContext(Selected);
  const { entries, lists } = chosen;
  const e = entries[0];
  const time = useCursor(framesOf(e, POSE).length > 0);
  const patch = usePatch<Clip>();
  const reset = () => patch('Reset position', 'pose', (c) => {
    const { x: _x, y: _y, scale: _scale, rotation: _rotation, opacity: _opacity, flipX: _flipX, flipY: _flipY, fit: _fit, keys, ...rest } = c;
    const left = Object.fromEntries(Object.entries(keys ?? {}).filter(([k]) => ![...POSE, 'opacity'].includes(k as never)));
    const base = 'text' in c || 'kind' in c ? { x: 0.5, y: 0.5 } : {};
    return { ...rest, ...base, keys: Object.keys(left).length ? left : undefined } as Clip;
  });
  const media = lists.includes('clips') || lists.includes('overlays');
  return (
    <Section title="Position" id="place" onReset={reset} extra={<KeyButton state={keysFor(chosen, POSE, REST, time)} label="position, size and angle" />}>
      {size && <Num prop="scale" label="Size" base={1} min={0.05} max={8} log scale={100} unit="%" />}
      <Num prop="x" label="Sideways" base={0.5} zero={0.5} min={-1.5} max={1.5} scale={100} digits={1} step={0.005} unit="%" />
      <Num prop="y" label="Up, down" base={0.5} zero={0.5} min={-1.5} max={1.5} scale={100} digits={1} step={0.005} unit="%" />
      <Num prop="rotation" label="Angle" base={0} min={-360} max={360} step={1} digits={1} unit="°" />
      <Num prop="opacity" label="Opacity" base={1} scale={100} unit="%" />
      <Row label="Align">
        <span className="iconrow">
          <IconButton small label="Left" onClick={() => align(entries, 'left')}><AlignStartVertical size={15} /></IconButton>
          <IconButton small label="Centre" onClick={() => align(entries, 'center')}><AlignCenterVertical size={15} /></IconButton>
          <IconButton small label="Right" onClick={() => align(entries, 'right')}><AlignEndVertical size={15} /></IconButton>
          <i className="gap" />
          <IconButton small label="Top" onClick={() => align(entries, 'top')}><AlignStartHorizontal size={15} /></IconButton>
          <IconButton small label="Middle" onClick={() => align(entries, 'middle')}><AlignCenterHorizontal size={15} /></IconButton>
          <IconButton small label="Bottom" onClick={() => align(entries, 'bottom')}><AlignEndHorizontal size={15} /></IconButton>
        </span>
      </Row>
      {media && <FitAndFlip />}
      {children}
    </Section>
  );
}

function FitAndFlip() {
  const c = useFirst<Clip>();
  const entries = useEntries();
  const patch = usePatch<Clip>();
  const time = cursor.value;
  return (
    <>
      <Row label="Fit" tip="How the picture fills the frame at 100 %">
        <Segmented label="Fit" value={c.fit ?? 'fit'} options={[{ id: 'fit', label: 'Whole' }, { id: 'fill', label: 'Fill' }, { id: 'stretch', label: 'Stretch' }]} onChange={(fit) => patch('Change fit', 'fit', (x) => ({ ...x, fit: fit === 'fit' ? undefined : fit }))} />
      </Row>
      <Row label="Mirror, turn">
        <span className="iconrow">
          <IconButton small label="Mirror left and right" on={!!c.flipX} onClick={() => patch('Mirror', 'flipX', (x) => ({ ...x, flipX: c.flipX ? undefined : true }))}><FlipHorizontal2 size={15} /></IconButton>
          <IconButton small label="Mirror top and bottom" on={!!c.flipY} onClick={() => patch('Mirror', 'flipY', (x) => ({ ...x, flipY: c.flipY ? undefined : true }))}><FlipVertical2 size={15} /></IconButton>
          <IconButton small label="Turn by 90°" onClick={() => edit('Turn', (p) => mapItems(p, new Set(entries.map((e) => e.id)), (e) => {
            const next = (valueAt(e, 'rotation', 0, time) + 90) % 360;
            return tidy(withValue(e, 'rotation', next > 180 ? next - 360 : next, time));
          }))}><RotateCw size={15} /></IconButton>
        </span>
      </Row>
    </>
  );
}

// ---- crop -------------------------------------------------------------------------------------

const RATIOS: readonly { label: string; k: number | null }[] = [{ label: 'All', k: null }, { label: '16:9', k: 16 / 9 }, { label: '9:16', k: 9 / 16 }, { label: '1:1', k: 1 }, { label: '4:5', k: 4 / 5 }, { label: '4:3', k: 4 / 3 }, { label: '21:9', k: 21 / 9 }];

export function CropBox() {
  const c = useFirst<Clip>();
  const entries = useEntries();
  const patch = usePatch<Clip>();
  const cropping = useEditor((s) => s.handles === 'crop');
  const media = mediaOf(c.mediaId);
  const crop = c.crop ?? NO_CROP;
  const own = (media?.width ?? 16) / (media?.height ?? 9);
  const now = (own * (1 - crop.l - crop.r)) / (1 - crop.t - crop.b);
  const none = !c.crop;
  const held = !!c.hold;
  return (
    <Section title="Crop" id="crop" open={false} onReset={none || held ? undefined : () => patch('Reset crop', 'crop', (x) => ({ ...x, crop: undefined }))}>
      {entries.length === 1 && <Button small className={cropping ? 'on' : ''} aria-pressed={cropping} onClick={() => store.set({ handles: cropping ? 'box' : 'crop' })}><CropIcon size={14} />{cropping ? 'Done' : 'Crop in the picture'}</Button>}
      <div className="chips tight" role="group" aria-label="Format of the crop">
        {RATIOS.filter(({ k }) => k !== null || !held).map(({ label, k }) => (
          <button key={label} type="button" className="chip" aria-pressed={k === null ? none : !none && Math.abs(now / k - 1) < 0.01} onClick={() => patch('Crop', 'crop', (x) => {
            if (k === null) return { ...x, crop: undefined };
            const m = mediaOf(x.mediaId);
            const box = { ...NO_CROP };
            // `fitRatio` works with parts of the picture, so its own shape is taken out first.
            fitRatio(box, k / ((m?.width ?? 16) / (m?.height ?? 9)), 0, 0);
            // There has to be room for the camera to move.
            if (x.hold) return withCloseness({ ...x, crop: box }, closeness(x));
            return { ...x, crop: Object.values(box).every((v) => v < 1e-4) ? undefined : box };
          })}>{label}</button>
        ))}
      </div>
      {held ? <p className="hint">The camera follows an object, so this part moves. How close it is can be changed under “Camera follows”.</p> : (['l', 'r', 't', 'b'] as const).map((side) => (
        <Num key={side} prop={`crop:${side}`} keyed={false} label={{ l: 'Left', r: 'Right', t: 'Top', b: 'Bottom' }[side]} base={0} max={Math.max(0.01, 0.96 - crop[({ l: 'r', r: 'l', t: 'b', b: 't' } as const)[side]])} scale={100} digits={1} unit="%" />
      ))}
    </Section>
  );
}

// ---- stabiliser ------------------------------------------------------------------------------------

export function Stabilise() {
  const c = useFirst<Clip>();
  const entries = useEntries();
  const patch = usePatch<Clip>();
  const { ready, problem } = useStore(steadying, (s) => s);
  const on = entries.filter((e) => (e.item as Clip).steady);
  const part = on.length === 0 ? 1 : on.reduce((sum, e) => sum + (ready.get(e.id) ?? 0), 0) / on.length;
  const media = mediaOf(c.mediaId);
  const zoom = useMemo(() => (c.steady && part === 1 && media ? largestZoom(c, media) : null), [c, media, part]);
  return (
    <Section title="Stabilise" id="steady" open={!!c.steady} onReset={c.steady ? () => patch('Remove stabiliser', 'steady', (x) => ({ ...x, steady: undefined })) : undefined}>
      <Toggle label="Take out the shake" value={!!c.steady} onChange={(v) => patch(v ? 'Stabilise' : 'Remove stabiliser', 'steady', (x) => ({ ...x, steady: v ? 0.5 : undefined }))} />
      {c.steady ? (
        <>
          <Num prop="steady" keyed={false} label="Smoothness" base={0.5} min={0.05} scale={100} unit="%" />
          {part < 1
            ? <><p className="hint" role="status">{problem ? 'The movement of the camera could not be measured in all of the shot.' : `Looking at how the camera moved: ${Math.round(part * 100)} %`}</p>{!problem && <Progress value={part} />}</>
            : zoom !== null && <p className="hint">{zoom < 1.005 ? 'This shot is steady already.' : `Enlarged by ${zoom < 1.095 ? (zoom * 100 - 100).toFixed(1).replace(/\.0$/, '') : Math.round(zoom * 100 - 100)} % at most, so that no border shows.`}</p>}
        </>
      ) : <p className="hint">Calms a shot that was filmed by hand. It moves as if the camera was on a rail.</p>}
    </Section>
  );
}

// ---- edges ----------------------------------------------------------------------------------------

export function Edges() {
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const reset = () => patch('Reset frame', 'edges', (x) => ({ ...x, blend: undefined, radius: undefined, border: undefined, shadow: undefined }));
  return (
    <Section title="Frame and blending" id="edges" open={false} onReset={c.blend || c.radius || c.border || c.shadow ? reset : undefined}>
      <Blend />
      <Num prop="radius" keyed={false} label="Rounding" base={0} max={0.5} scale={200} unit="%" />
      <Row label="Border"><ColorField label="Colour of the border" value={c.border?.color} onChange={(color) => patch('Change border', 'border', (x) => ({ ...x, border: { width: x.border?.width ?? 0.012, color } }))} onClear={() => patch('Remove border', 'border', (x) => ({ ...x, border: undefined }))} /></Row>
      {c.border && <Num prop="border:width" keyed={false} label="Border width" base={0.012} max={0.1} scale={100} digits={1} step={0.001} unit="%" />}
      <Toggle label="Shadow" value={!!c.shadow} onChange={(on) => patch('Change shadow', 'shadow', (x) => ({ ...x, shadow: on ? { size: 0.06, opacity: 0.55 } : undefined }))} />
      {c.shadow && <><Num prop="shadow:size" keyed={false} label="Shadow size" base={0.06} min={0.005} max={0.3} scale={100} unit="%" /><Num prop="shadow:opacity" keyed={false} label="Strength" base={0.55} scale={100} unit="%" /></>}
    </Section>
  );
}

export function Blend() {
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  return <Select label="Blending" value={c.blend ?? 'normal'} options={BLENDS} tip="How it mixes with what is below" onChange={(blend) => patch('Change blending', 'blend', (x) => ({ ...x, blend: blend === 'normal' ? undefined : blend }))} />;
}

// ---- what is beside the picture ------------------------------------------------------------------------

export function Beside() {
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const kind = c.backdrop?.kind ?? 'none';
  return (
    <Section title="Empty space" id="beside" open={!!c.backdrop} extra={c.backdrop && <Button small kind="plain" onClick={() => edit('Change empty space', (p) => ({ ...p, clips: p.clips.map((x) => ({ ...x, backdrop: c.backdrop })) }))}>Use for all</Button>}>
      <p className="hint">Fills the space beside a picture that is narrower or smaller than the video.</p>
      <Segmented label="Empty space" value={kind} options={[{ id: 'none', label: 'Black' }, { id: 'blur', label: 'Blurred' }, { id: 'color', label: 'Colour' }]}
        onChange={(k) => patch('Change empty space', 'backdrop', (x) => ({ ...x, backdrop: k === 'none' ? undefined : k === 'blur' ? { kind: 'blur', amount: x.backdrop?.amount ?? 0.6 } : { kind: 'color', color: x.backdrop?.color ?? '#1c2733' } }))} />
      {kind === 'blur' && <Num prop="backdrop:amount" keyed={false} label="Blur" base={0.6} min={0.05} scale={100} unit="%" />}
      {kind === 'color' && <Row label="Colour"><ColorField label="Colour of the empty space" value={c.backdrop?.color} onChange={(color) => patch('Change empty space', 'backdrop', (x) => ({ ...x, backdrop: { kind: 'color', color } }))} /></Row>}
    </Section>
  );
}

// ---- mask -------------------------------------------------------------------------------------------------

const MASKS: readonly { id: Mask['shape']; label: string; path: string }[] = [
  { id: 'rect', label: 'Rectangle', path: 'M3 5h18v14H3z' },
  { id: 'ellipse', label: 'Ellipse', path: 'M12 4a9 8 0 1 0 .01 0z' },
  { id: 'linear', label: 'Half', path: 'M2 12h20v8H2z' },
  { id: 'mirror', label: 'Band', path: 'M2 8h20v8H2z' },
  { id: 'heart', label: 'Heart', path: 'M12 20.5C5 15 3 12 3 8.600a4.700 4.700 0 0 1 9-2 4.700 4.700 0 0 1 9 2c0 3.400-2 6.400-9 11.900z' },
  { id: 'star', label: 'Star', path: 'm12 3 2.700 6 6.300.700-4.700 4.300 1.300 6.300L12 17.100 6.400 20.300l1.300-6.300L3 9.700 9.300 9z' },
];

export function ShapeTiles({ label, value, onChange, none }: { label: string; value: Mask['shape'] | undefined; onChange: (shape: Mask['shape']) => void; none?: () => void }) {
  return (
    <div className="shapes" role="group" aria-label={label}>
      {none && <button type="button" className="tile" aria-label="None" data-tip="None" aria-pressed={!value} onClick={none}><svg viewBox="0 0 24 24"><path d="M5 5l14 14" stroke="currentColor" strokeWidth="1.600" /></svg></button>}
      {MASKS.map((m) => <button key={m.id} type="button" className="tile" aria-label={m.label} data-tip={m.label} aria-pressed={value === m.id} onClick={() => onChange(m.id)}><svg viewBox="0 0 24 24"><path d={m.path} fill="currentColor" /></svg></button>)}
    </div>
  );
}

/** The same controls for the mask of a clip and for the area of an adjustment. */
export function MaskBox({ field, title, hint }: { field: 'mask' | 'region'; title: string; hint: string }) {
  const item = useFirst<Clip>() as unknown as { mask?: Mask; region?: Mask };
  const entries = useEntries();
  const patch = usePatch<Clip>();
  const shown = useEditor((s) => s.handles === 'mask');
  const mask = item[field];
  const set = (next: (m: Mask | undefined) => Mask | undefined) => patch(`Change ${title.toLowerCase()}`, field, (x) => {
    const value = next((x as unknown as { mask?: Mask; region?: Mask })[field]);
    const keys = value ? x.keys : Object.fromEntries(Object.entries(x.keys ?? {}).filter(([k]) => !k.startsWith('mask:')));
    return { ...x, [field]: value, keys: keys && Object.keys(keys).length ? keys : undefined, ...(field === 'region' && !value ? { follow: undefined } : {}) } as Clip;
  });
  const flat = mask?.shape === 'linear' || mask?.shape === 'mirror';
  return (
    <Section title={title} id={field} open={!!mask} onReset={mask ? () => { set(() => undefined); store.set({ handles: 'box' }); } : undefined}>
      <p className="hint">{hint}</p>
      <ShapeTiles label={title} value={mask?.shape} none={() => { set(() => undefined); store.set({ handles: 'box' }); }} onChange={(shape) => {
        const band = shape === 'linear' || shape === 'mirror';
        set((x) => (x ? { ...x, shape } : { shape, x: 0.5, y: 0.5, w: shape === 'rect' ? 1 : 0.7, h: shape === 'mirror' ? 0.35 : 0.7, feather: field === 'region' ? 0.12 : band ? 0.05 : 0.01 }));
        if (entries.length === 1) store.set({ handles: 'mask' });
      }} />
      {mask && (
        <>
          {entries.length === 1 && <Button small className={shown ? 'on' : ''} aria-pressed={shown} onClick={() => store.set({ handles: shown ? 'box' : 'mask' })}><SquareDashedMousePointer size={14} />{shown ? 'Hide the handles' : 'Change it in the picture'}</Button>}
          <Num prop="mask:feather" label="Soft edge" base={0} max={1} scale={100} unit="%" />
          <Num prop="mask:x" label="Sideways" base={0.5} zero={0.5} min={-1} max={1} scale={100} digits={1} unit="%" />
          <Num prop="mask:y" label="Up, down" base={0.5} zero={0.5} min={-1} max={1} scale={100} digits={1} unit="%" />
          {!flat && <Num prop="mask:w" label="Width" base={0.7} min={0.01} max={4} scale={100} unit="%" />}
          {mask.shape !== 'linear' && <Num prop="mask:h" label="Height" base={0.7} min={0.01} max={3} scale={100} unit="%" />}
          <Num prop="mask:rotation" label="Angle" base={0} min={-180} max={180} step={1} unit="°" />
          {mask.shape === 'rect' && <Num prop={`${field}:radius`} keyed={false} label="Rounding" base={0} max={0.5} scale={200} unit="%" />}
          <Toggle label="Inside out" value={!!mask.invert} onChange={(on) => set((x) => x && tidy({ ...x, invert: on || undefined }))} />
        </>
      )}
    </Section>
  );
}

// ---- background removal --------------------------------------------------------------------------------------

/** Finds the colour that covers most of the border of the picture. */
function backgroundOf(image: ImageData): string {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const { data, width, height } = image;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (x > width * 0.16 && x < width * 0.84 && y > height * 0.2) continue;
    const i = (y * width + x) * 4;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    // Strong colours are far more likely to be a studio wall than grey ones.
    const weight = 0.15 + spread / 255;
    bin.n += weight; bin.r += r * weight; bin.g += g * weight; bin.b += b * weight;
    bins.set(key, bin);
  }
  const best = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  return `#${[best.r, best.g, best.b].map((v) => Math.round(v / best.n).toString(16).padStart(2, '0')).join('')}`;
}

export function Cutout() {
  const c = useFirst<Clip>();
  const entries = useEntries();
  const patch = usePatch<Clip>();
  const picking = useEditor((s) => s.picking);
  const start = async () => {
    const image = await pixelsOf(entries[0]);
    const color = image ? backgroundOf(image) : '#00c040';
    patch('Remove background colour', 'chroma', (x) => ({ ...x, chroma: { color, similarity: 0.24, smoothness: 0.22, spill: 0.7 } }));
  };
  return (
    <Section title="Green screen" id="chroma" open={!!c.chroma} onReset={c.chroma ? () => patch('Keep background', 'chroma', (x) => ({ ...x, chroma: undefined })) : undefined}>
      <Toggle label="Remove a colour" value={!!c.chroma} onChange={(on) => (on ? void start() : patch('Keep background', 'chroma', (x) => ({ ...x, chroma: undefined })))} />
      {c.chroma ? (
        <>
          <Row label="Colour">
            {entries.length === 1 && <IconButton label="Pick the colour in the picture" on={picking === entries[0].id} onClick={() => store.set({ picking: picking ? null : entries[0].id, handles: 'box' })}><Pipette size={14} /></IconButton>}
            <ColorField label="Colour to remove" value={c.chroma.color} onChange={(color) => patch('Change colour to remove', 'chroma', (x) => ({ ...x, chroma: x.chroma && { ...x.chroma, color } }))} />
          </Row>
          {picking && <p className="hint">Click on the background in the picture.</p>}
          <Num prop="chroma:similarity" keyed={false} label="Range" base={0.24} scale={100} unit="%" />
          <Num prop="chroma:smoothness" keyed={false} label="Soft edge" base={0.22} scale={100} unit="%" />
          <Num prop="chroma:spill" keyed={false} label="Clean colour" base={0.7} scale={100} unit="%" />
        </>
      ) : <p className="hint">Makes a green, blue or any other plain background see-through. What lies below becomes visible.</p>}
    </Section>
  );
}

// ---- fades ------------------------------------------------------------------------------------------------------

export function Fades({ hint }: { hint?: string }) {
  const entries = useEntries();
  const length = Math.min(...entries.map((e) => e.end - e.start));
  const c = useFirst<Title>();
  const patch = usePatch<Title>();
  return (
    <Section title="Fades" id="fades" onReset={c.fadeIn || c.fadeOut ? () => patch('Remove fades', 'fades', (x) => ({ ...x, fadeIn: 0, fadeOut: 0 })) : undefined}>
      {hint && <p className="hint">{hint}</p>}
      <Num prop="fadeIn" keyed={false} label="Fade in" base={0} max={Math.max(0.1, Math.min(10, length))} digits={2} step={0.05} unit="s" />
      <Num prop="fadeOut" keyed={false} label="Fade out" base={0} max={Math.max(0.1, Math.min(10, length))} digits={2} step={0.05} unit="s" />
    </Section>
  );
}
