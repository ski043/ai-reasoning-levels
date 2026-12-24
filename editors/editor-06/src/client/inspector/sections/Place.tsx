// Position, size, rotation and how an item mixes with what is below it.
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, FlipHorizontal2, FlipVertical2, type LucideIcon,
} from 'lucide-react';
import { BLEND_MODES } from '@shared/render';
import type { BlendMode, Clip, Fit, Overlay, Project, Title } from '@shared/types';
import { NAMES } from '../../app/words';
import { playhead } from '../../edit/actions';
import { findItem, itemDuration, setProps, setValue } from '../../edit/ops';
import { commit, useEditor } from '../../state/store';
import { AngleField, IconButton, NumberField, Row, ToggleGroup, type SelectGroup } from '../../ui';
import { resetAnimated, useAnimated, useKeyframes, type BoundAnimated } from '../model/animated';
import { prop, useLens, useScope } from '../model/shared';
import { AnimatedRow, SegmentRow, SelectRow } from '../parts/rows';
import { Part } from '../parts/Part';
import { boxOf } from '../stills/draw';
import css from './Place.module.css';

const FIT = prop<Fit>('fit', 'contain'), BLEND = prop<BlendMode>('blend', 'normal');
const FLIP_X = prop('flipX', false), FLIP_Y = prop('flipY', false);
const FITS: { value: Fit; label: string }[] = [{ value: 'contain', label: NAMES.whole }, { value: 'cover', label: NAMES.fill }, { value: 'stretch', label: NAMES.stretch }];

const blends: SelectGroup<BlendMode>[] = [...new Set(BLEND_MODES.map((b) => b.category))].map((category) => ({ label: category, options: BLEND_MODES.filter((b) => b.category === category).map((b) => ({ value: b.id, label: b.name })) }));

/** Which rows make sense for what is selected. */
interface PlaceParts { fit?: boolean; flip?: boolean; blend?: boolean; blur?: boolean; opacityOnly?: boolean }

export function Place({ fit, flip, blend, blur, opacityOnly }: PlaceParts) {
  const props = opacityOnly ? (['opacity'] as const) : (['x', 'y', 'scale', 'rotation', 'opacity', ...(blur ? (['blur'] as const) : [])] as const);
  return (
    <Part id="place" title={opacityOnly ? 'Strength' : 'Position and size'} props={props} lenses={[...(fit ? [FIT] : []), ...(flip ? [FLIP_X, FLIP_Y] : []), ...(blend ? [BLEND] : [])]}>
      {fit && <SegmentRow lens={FIT} label="Fit" options={FITS} />}
      {!opacityOnly && <PositionRow />}
      {!opacityOnly && <AlignRow />}
      {!opacityOnly && <AnimatedRow prop="scale" label="Size" min={0.1} max={4} step={0.01} curve="log" scale={100} unit="%" origin={0.1} defaultValue={1} snaps={[1]} typedMin={0} typedMax={20} />}
      {!opacityOnly && <RotationRow />}
      {flip && <FlipRow />}
      <AnimatedRow prop="opacity" label="Opacity" min={0} max={1} step={0.01} scale={100} unit="%" defaultValue={1} />
      {blur && <AnimatedRow prop="blur" label="Blur" min={0} max={1} step={0.01} scale={100} unit="%" defaultValue={0} hint="Blur always uses keyframes, so it can come and go. For the same blur all the time, one keyframe is enough." />}
      {blend && <SelectRow lens={BLEND} label="Blend" what="blend mode" options={blends} />}
    </Part>
  );
}

/** x and y in pixels from the middle of the picture; both share their keyframes. */
function PositionRow() {
  const x = useAnimated('x', 'position'), y = useAnimated('y', 'position'), keyframe = useKeyframes(['x', 'y'], 'position');
  const width = useEditor((s) => s.project?.width ?? 1920), height = useEditor((s) => s.project?.height ?? 1080);
  const { style } = useScope();
  return (
    <Row label="Position" changed={x.changed || y.changed} onReset={() => { commit('Reset position', (p) => resetAnimated(p, style, ['x', 'y'])); }} keyframe={keyframe}>
      <Offset prefix="X" label="Position X" full={width} bound={x} />
      <Offset prefix="Y" label="Position Y" full={height} bound={y} />
    </Row>
  );
}

function Offset({ bound: b, full, prefix, label }: { bound: BoundAnimated; full: number; prefix: string; label: string }) {
  return (
    <NumberField
      wide prefix={prefix} label={label} value={b.value === null ? null : b.value - 0.5} scale={full} step={1 / full} precision={0} min={-3} max={3} defaultValue={0}
      onStart={b.onStart} onEnd={b.onEnd} onCancel={b.onCancel} onChange={(v) => b.onChange(v + 0.5)}
    />
  );
}

function RotationRow() {
  const { reset, changed, ...bound } = useAnimated('rotation', 'rotation'), keyframe = useKeyframes(['rotation'], 'rotation');
  return <Row label="Rotation" changed={changed} onReset={reset} keyframe={keyframe}><AngleField {...bound} /></Row>;
}

function FlipRow() {
  const x = useLens(FLIP_X, 'flip'), y = useLens(FLIP_Y, 'flip'), { style } = useScope();
  return (
    <Row label="Flip" changed={x.changed || y.changed} onReset={() => { commit('Reset flip', (p) => setProps(p, style, { flipX: undefined, flipY: undefined })); }}>
      <ToggleGroup<'x' | 'y'>
        value={[...(x.value ? (['x'] as const) : []), ...(y.value ? (['y'] as const) : [])]}
        options={[{ value: 'x', label: 'Flip sideways', icon: FlipVertical2 }, { value: 'y', label: 'Flip upside down', icon: FlipHorizontal2 }]}
        onChange={(on) => { if (on.includes('x') !== (x.value === true)) x.put(on.includes('x')); if (on.includes('y') !== (y.value === true)) y.put(on.includes('y')); }}
      />
    </Row>
  );
}

type Edge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
const EDGES: { id: Edge; label: string; icon: LucideIcon }[] = [
  { id: 'left', label: 'Left edge', icon: AlignStartVertical }, { id: 'center', label: 'Middle, sideways', icon: AlignCenterVertical }, { id: 'right', label: 'Right edge', icon: AlignEndVertical },
  { id: 'top', label: 'Top edge', icon: AlignStartHorizontal }, { id: 'middle', label: 'Middle, up and down', icon: AlignCenterHorizontal }, { id: 'bottom', label: 'Bottom edge', icon: AlignEndHorizontal },
];

/** Puts items on an edge of the picture, by the box around them. */
function alignTo(p: Project, ids: readonly string[], edge: Edge, time: number): Project {
  const sideways = edge === 'left' || edge === 'center' || edge === 'right';
  return ids.reduce((q, id) => {
    const item = findItem(q, id)?.item as Clip | Overlay | Title | undefined;
    const box = item && boxOf(q, item, Math.min(Math.max(0, time - item.start), itemDuration(item)));
    if (!box) return q;
    const a = (box.rotation * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
    const half = (sideways ? (box.w * cos + box.h * sin) / q.width : (box.w * sin + box.h * cos) / q.height) / 2;
    const to = edge === 'left' || edge === 'top' ? half : edge === 'right' || edge === 'bottom' ? 1 - half : 0.5;
    return setValue(q, [id], sideways ? 'x' : 'y', Math.round(to * 1e4) / 1e4, time);
  }, p);
}

function AlignRow() {
  const { style } = useScope();
  return (
    <Row label="Align">
      <div className={css.align}>
        {EDGES.map((e) => <IconButton key={e.id} icon={e.icon} size="s" label={e.label} onClick={() => { commit('Align', (p) => alignTo(p, style, e.id, playhead())); }} />)}
      </div>
    </Row>
  );
}
