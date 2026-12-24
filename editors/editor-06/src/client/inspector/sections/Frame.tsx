// The edges of a picture: crop, corners, border, shadow, and what fills the frame around it.
import type { AnyItem, Clip, Project } from '@shared/types';
import { findItem, setProps, type ItemPatch } from '../../edit/ops';
import { commit, getMedia, useEditor } from '../../state/store';
import { ColorField, Row, Segmented, Select, SliderField } from '../../ui';
import { useProjectColors } from '../model/colors';
import { gesture, inside, MIXED, prop, useScope, useShared, type Lens } from '../model/shared';
import { OptionalPart, Part } from '../parts/Part';
import { ColorRow, Note, NumberRow } from '../parts/rows';

// ---------------------------------------------------------------- crop

type Crop = NonNullable<Clip['crop']>;
type Side = keyof Crop;
const WHOLE: Crop = { l: 0, t: 0, r: 0, b: 0 }, OPPOSITE: Record<Side, Side> = { l: 'r', r: 'l', t: 'b', b: 't' }, MOST = 0.95;
const cropOf = (item: AnyItem): Crop => (item as Clip).crop ?? WHOLE;
const cropPatch = (c: Crop): ItemPatch => ({ crop: Object.values(c).some((v) => v > 0) ? c : undefined });
const cropSide = (side: Side): Lens<number> => ({
  initial: 0,
  get: (it) => cropOf(it)[side],
  set: (it, v) => { const c = cropOf(it); return cropPatch({ ...c, [side]: Math.max(0, Math.min(v, MOST - c[OPPOSITE[side]])) }); },
});
const SIDES = [{ label: 'Left', lens: cropSide('l') }, { label: 'Right', lens: cropSide('r') }, { label: 'Top', lens: cropSide('t') }, { label: 'Bottom', lens: cropSide('b') }];
const CROP_LENSES = SIDES.map((s) => s.lens);

const SHAPES = [{ value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }, { value: '1:1', label: '1:1' }, { value: '4:5', label: '4:5' }, { value: '4:3', label: '4:3' }, { value: '21:9', label: '21:9' }] as const;
const ratioOf = (shape: string) => { const [a, b] = shape.split(':').map(Number); return a / b; };

/** Cuts the sides so that what is left has this shape. */
function cropTo(ratio: number, item: AnyItem): ItemPatch {
  const m = getMedia((item as Clip).mediaId);
  if (!m?.width || !m.height) return {};
  const now = m.width / m.height, x = now > ratio ? (1 - ratio / now) / 2 : 0, y = now < ratio ? (1 - now / ratio) / 2 : 0;
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  return cropPatch({ l: round(x), r: round(x), t: round(y), b: round(y) });
}
const shapeOf = (item: AnyItem): string => {
  const m = getMedia((item as Clip).mediaId), c = cropOf(item);
  if (!m?.width || !m.height || c === WHOLE) return '';
  const now = (m.width * (1 - c.l - c.r)) / (m.height * (1 - c.t - c.b));
  return SHAPES.find((s) => Math.abs(ratioOf(s.value) / now - 1) < 0.005)?.value ?? '';
};

export function CropPart() {
  const { style } = useScope(), shape = useShared(shapeOf);
  return (
    <Part id="crop" title="Crop" defaultOpen={false} lenses={CROP_LENSES}>
      <Row label="Shape">
        <Select width="100%" value={shape === MIXED || !shape ? null : shape} placeholder="Any" options={SHAPES} onChange={(v) => { commit('Crop', (p) => setProps(p, style, (item) => cropTo(ratioOf(v), item))); }} />
      </Row>
      {SIDES.map((s) => <NumberRow key={s.label} lens={s.lens} label={s.label} what="crop" min={0} max={MOST} step={0.005} scale={100} precision={1} unit="%" />)}
    </Part>
  );
}

// ---------------------------------------------------------------- corners, border, shadow

const RADIUS = [prop('radius', 0)];
export function CornersPart() {
  return (
    <Part id="corners" title="Corners" defaultOpen={false} lenses={RADIUS}>
      <NumberRow lens={RADIUS[0]} label="Rounding" what="round corners" min={0} max={0.5} step={0.005} scale={200} precision={0} unit="%" />
    </Part>
  );
}

const BORDER: NonNullable<Clip['border']> = { width: 0.008, color: '#ffffff' };
const BORDER_WIDTH = inside('border', BORDER, 'width'), BORDER_COLOR = inside('border', BORDER, 'color');
export function BorderPart() {
  return (
    <OptionalPart id="border" title="Border" property="border" initial={BORDER}>
      <NumberRow lens={BORDER_WIDTH} label="Width" what="border" min={0} max={0.06} step={0.0005} scale={100} precision={2} unit="%" typedMax={0.3} />
      <ColorRow lens={BORDER_COLOR} label="Colour" what="border colour" />
    </OptionalPart>
  );
}

const SHADOW: NonNullable<Clip['shadow']> = { blur: 0.06, x: 0, y: 0.02, color: '#000000', opacity: 0.5 };
const shadow = { blur: inside('shadow', SHADOW, 'blur'), x: inside('shadow', SHADOW, 'x'), y: inside('shadow', SHADOW, 'y'), color: inside('shadow', SHADOW, 'color'), opacity: inside('shadow', SHADOW, 'opacity') };
export function ShadowPart() {
  return (
    <OptionalPart id="shadow" title="Shadow" property="shadow" initial={SHADOW}>
      <NumberRow lens={shadow.opacity} label="Strength" what="shadow" min={0} max={1} step={0.01} scale={100} unit="%" />
      <NumberRow lens={shadow.blur} label="Softness" what="shadow softness" min={0} max={0.3} step={0.002} scale={100} precision={1} unit="%" />
      <NumberRow lens={shadow.x} label="Sideways" what="shadow position" min={-0.2} max={0.2} step={0.002} origin={0} scale={100} precision={1} unit="%" signed />
      <NumberRow lens={shadow.y} label="Down" what="shadow position" min={-0.2} max={0.2} step={0.002} origin={0} scale={100} precision={1} unit="%" signed />
      <ColorRow lens={shadow.color} label="Colour" what="shadow colour" />
    </OptionalPart>
  );
}

// ---------------------------------------------------------------- around the picture

type Backdrop = Clip['backdrop'];
type Filling = 'plain' | 'blur' | 'color';
const fillingOf = (item: AnyItem): Filling => (item as Clip).backdrop?.type ?? 'plain';
const START: Record<Filling, Backdrop> = { plain: undefined, blur: { type: 'blur', amount: 0.6 }, color: { type: 'color', color: '#1f2a38' } };
const FILLING = { initial: undefined, get: (it: AnyItem) => (it as Clip).backdrop, set: (_: AnyItem, v: Backdrop): ItemPatch => ({ backdrop: v }) } satisfies Lens<Backdrop>;
const setBackdrop = (p: Project, ids: readonly string[], backdrop: Backdrop) => setProps(p, ids, { backdrop });

export function BackdropPart() {
  const { ids, style } = useScope(), kind = useShared(fillingOf);
  const amount = useShared((it) => { const b = (it as Clip).backdrop; return b?.type === 'blur' ? b.amount : 0.6; });
  const color = useShared((it) => { const b = (it as Clip).backdrop; return b?.type === 'color' ? b.color : '#1f2a38'; });
  const swatches = useProjectColors(), fills = useEditor((s) => !!s.project && ids.every((id) => fillsFrame(s.project!, id)));
  return (
    <Part id="backdrop" title="Around the picture" defaultOpen={false} lenses={[FILLING]} hint="Seen where the clip does not fill the whole frame, for instance an upright phone video in a wide one.">
      <Row label="Fill with">
        <Segmented<Filling> wide value={kind === MIXED ? null : kind} options={[{ value: 'plain', label: 'Plain' }, { value: 'blur', label: 'Blurred' }, { value: 'color', label: 'Colour' }]} onChange={(v) => { commit('Change background', (p) => setBackdrop(p, style, START[v])); }} />
      </Row>
      {kind === 'blur' && (
        <SliderField label="Blur" value={amount === MIXED ? null : amount} min={0} max={1} step={0.01} scale={100} unit="%" defaultValue={0.6} {...gesture<number>('Change background blur', (p, v) => setBackdrop(p, style, { type: 'blur', amount: v }))} />
      )}
      {kind === 'color' && <Row label="Colour"><ColorField value={color === MIXED ? null : color} swatches={swatches} {...gesture<string>('Change background colour', (p, v) => setBackdrop(p, style, { type: 'color', color: v }))} /></Row>}
      {fills && kind !== 'plain' && <Note>The picture fills the whole frame, so none of this can be seen right now.</Note>}
    </Part>
  );
}

/** Nothing of the background can be seen. */
function fillsFrame(p: Project, id: string): boolean {
  const it = findItem(p, id)?.item as Clip | undefined, m = it && getMedia(it.mediaId);
  if (!it || !m?.width || !m.height || it.keyframes || it.rotation || it.mask || it.radius || (it.scale ?? 1) < 1 || (it.x ?? 0.5) !== 0.5 || (it.y ?? 0.5) !== 0.5) return false;
  const c = cropOf(it), ratio = (m.width * (1 - c.l - c.r)) / (m.height * (1 - c.t - c.b));
  return !!it.fit && it.fit !== 'contain' || Math.abs(ratio / (p.width / p.height) - 1) < 0.003;
}
