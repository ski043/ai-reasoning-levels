// The look of titles: ready-made styles, and every part of it on its own.
import { Check } from 'lucide-react';
import { useMemo } from 'react';
import { DEFAULT_FONT, TITLE_PRESETS, type TitlePreset } from '@shared/render';
import type { AnyItem, Project, Title, TitleStyle } from '@shared/types';
import { defaultTitleStyle, makeDefaultTitle } from '../../edit/title-default';
import { findItem, setProps } from '../../edit/ops';
import { captionsFitted } from '../../library/captions/state';
import { ownStyles, styleFor } from '../../library/catalogue/title-styles';
import { commit, getProject } from '../../state/store';
import { Button, toast } from '../../ui';
import { useOnlyItem } from '../model/only';
import { inside, useScope, useShared } from '../model/shared';
import { anchored } from '../model/titles';
import { LiveTiles, type Choice } from '../parts/LiveTiles';
import { OptionalPart, Part } from '../parts/Part';
import { Actions, AngleRow, ColorRow, NumberRow, SegmentRow, SelectRow } from '../parts/rows';
import { forTile } from '../sections/Motion';
import { TILE_FPS, tileProject } from '../stills/draw';
import { useCalmProject, useFonts } from '../stills/hooks';

// ---------------------------------------------------------------- ready-made

type Preset = Pick<TitlePreset, 'name' | 'text' | 'style'> & { id: string; category: string };
/** Place, words and times stay as they are. */
const LOOK = ['size', 'color', 'font', 'weight', 'italic', 'underline', 'uppercase', 'align', 'lineHeight', 'letterSpacing', 'width', 'gradient', 'stroke', 'shadow', 'glow', 'box', 'highlight',
  'rotation', 'opacity', 'blend', 'animIn', 'animOut', 'animLoop'] as const satisfies readonly (keyof Title)[];
const lookOf = (preset: Preset, p: Project): Partial<Title> => { const style = styleFor(preset, p); return Object.fromEntries(LOOK.map((k) => [k, style[k]])); };

const SECONDS = 2.4;
export function PresetPart() {
  const { ids, style } = useScope(), calm = useCalmProject(), own = ownStyles.use(), item = calm ? findItem(calm, ids.at(-1) ?? '')?.item as Title | undefined : undefined;
  const presets = useMemo<Preset[]>(() => [...own.map((s) => ({ ...s, category: 'My styles' })), ...TITLE_PRESETS], [own]);
  const word = item?.text.trim().split(/\s+/)[0] ?? '', width = calm?.width, height = calm?.height, fonts = useFonts(presets.map((x) => x.style.font ?? DEFAULT_FONT));
  const choices = useMemo<Choice[]>(() => presets.map((preset) => {
    if (!calm) return { id: preset.id, name: preset.name, category: preset.category, scene: null };
    const look = { ...lookOf(preset, calm), text: word } as unknown as AnyItem, small = forTile(calm, { ...look, id: 'tile', start: 0, end: SECONDS, x: 0.5, y: 0.5 } as AnyItem);
    const { animIn, animOut } = look as Title;
    const project = tileProject(calm, { ...small, animIn, animOut } as AnyItem, null, SECONDS), frame = Math.round((animIn?.duration ?? 0) * TILE_FPS) + 4;
    return { id: preset.id, name: preset.name, category: preset.category, scene: { project, frame: Math.min(frame, SECONDS * TILE_FPS - 10), ...(animIn || animOut ? { play: { from: 0, to: SECONDS * TILE_FPS } } : {}) } };
    // Only the first word and the shape of the picture show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [presets, word, width, height, fonts]);
  const pick = (id: string) => { const preset = presets.find((x) => x.id === id)!; commit(`Apply style ${preset.name}`, (p) => { const look = lookOf(preset, p); return captionsFitted(setProps(p, style, (it) => anchored(p, it, look)), p, true); }); };
  return (
    <Part id="title-preset" title="Ready-made styles">
      <LiveTiles id="title-preset" label="Styles" many="styles" few={6} choices={choices} value={null} onPick={pick} />
      <DefaultRow />
    </Part>
  );
}

function DefaultRow() {
  const only = useOnlyItem<Title>(), present = defaultTitleStyle.use();
  if (!only) return null;
  const save = () => {
    const p = getProject(), before = defaultTitleStyle.get();
    if (!p) return;
    makeDefaultTitle(only.item, p);
    toast({ id: 'default-title', title: 'New titles start with this look', detail: 'In all projects in this browser.', tone: 'success', action: { label: 'Undo', onClick: () => defaultTitleStyle.set(before) } });
  };
  return (
    <Actions>
      <Button size="s" icon={Check} onClick={save}>Use for new titles</Button>
      {present && <Button size="s" variant="quiet" onClick={() => defaultTitleStyle.set(null)}>Forget</Button>}
    </Actions>
  );
}

// ---------------------------------------------------------------- the parts

type Of<K extends keyof TitleStyle> = NonNullable<TitleStyle[K]>;
const share = { min: 0, max: 1, step: 0.01, scale: 100, unit: '%' };
/** Widths and distances of titles are parts of the text size. */
const em = { step: 0.005, scale: 100, precision: 1, unit: '%' };

const GRADIENT: Of<'gradient'> = { from: '#ffffff', to: '#ff9d5c', angle: 90 };
const FROM = inside('gradient', GRADIENT, 'from'), TO = inside('gradient', GRADIENT, 'to'), ANGLE = inside('gradient', GRADIENT, 'angle');
export const GradientPart = () => (
  <OptionalPart id="gradient" title="Colour gradient" property="gradient" initial={GRADIENT}>
    <ColorRow lens={FROM} label="From" what="gradient" />
    <ColorRow lens={TO} label="To" what="gradient" />
    <AngleRow lens={ANGLE} label="Direction" what="gradient" />
  </OptionalPart>
);

const STROKE: Of<'stroke'> = { color: '#000000', width: 0.08 };
const STROKE_COLOR = inside('stroke', STROKE, 'color'), STROKE_WIDTH = inside('stroke', STROKE, 'width');
export const OutlinePart = () => (
  <OptionalPart id="outline" title="Outline" property="stroke" initial={STROKE}>
    <ColorRow lens={STROKE_COLOR} label="Colour" what="outline colour" />
    <NumberRow lens={STROKE_WIDTH} label="Width" what="outline width" min={0} max={0.3} typedMax={1} {...em} />
  </OptionalPart>
);

const SHADOW: Of<'shadow'> = { color: '#000000', opacity: 0.6, blur: 0.25, x: 0, y: 0.05 };
const SH = { color: inside('shadow', SHADOW, 'color'), opacity: inside('shadow', SHADOW, 'opacity'), blur: inside('shadow', SHADOW, 'blur'), x: inside('shadow', SHADOW, 'x'), y: inside('shadow', SHADOW, 'y') };
export const TextShadowPart = () => (
  <OptionalPart id="text-shadow" title="Shadow" property="shadow" initial={SHADOW}>
    <ColorRow lens={SH.color} label="Colour" what="shadow colour" />
    <NumberRow lens={SH.opacity} label="Opacity" what="shadow opacity" {...share} />
    <NumberRow lens={SH.blur} label="Softness" what="shadow softness" min={0} max={1} typedMax={4} {...em} />
    <NumberRow lens={SH.x} label="Sideways" what="shadow place" min={-0.4} max={0.4} typedMin={-4} typedMax={4} origin={0} snaps={[0]} signed {...em} />
    <NumberRow lens={SH.y} label="Down" what="shadow place" min={-0.4} max={0.4} typedMin={-4} typedMax={4} origin={0} snaps={[0]} signed {...em} />
  </OptionalPart>
);

const GLOW: Of<'glow'> = { color: '#ff6b35', amount: 0.6 };
const GLOW_COLOR = inside('glow', GLOW, 'color'), GLOW_AMOUNT = inside('glow', GLOW, 'amount');
export const GlowPart = () => (
  <OptionalPart id="glow" title="Glow" property="glow" initial={GLOW}>
    <ColorRow lens={GLOW_COLOR} label="Colour" what="glow colour" />
    <NumberRow lens={GLOW_AMOUNT} label="Strength" what="glow strength" {...share} />
  </OptionalPart>
);

const BOX: Of<'box'> = { color: '#101317', opacity: 0.8, padX: 0.5, padY: 0.35, radius: 0.15, mode: 'block' };
const BX = { color: inside('box', BOX, 'color'), opacity: inside('box', BOX, 'opacity'), padX: inside('box', BOX, 'padX'), padY: inside('box', BOX, 'padY'), radius: inside('box', BOX, 'radius'), mode: inside('box', BOX, 'mode') };
export const BoxPart = () => (
  <OptionalPart id="text-box" title="Box behind the text" property="box" initial={BOX}>
    <SegmentRow lens={BX.mode} label="Around" what="box" options={[{ value: 'block', label: 'All text' }, { value: 'line', label: 'Each line' }]} />
    <ColorRow lens={BX.color} label="Colour" what="box colour" />
    <NumberRow lens={BX.opacity} label="Opacity" what="box opacity" {...share} />
    <NumberRow lens={BX.padX} label="Space beside" what="box size" min={0} max={2} typedMax={10} {...em} precision={0} step={0.01} />
    <NumberRow lens={BX.padY} label="Space above" what="box size" min={0} max={2} typedMax={10} {...em} precision={0} step={0.01} />
    <NumberRow lens={BX.radius} label="Corners" what="box corners" min={0} max={1} typedMax={10} {...em} precision={0} step={0.01} />
  </OptionalPart>
);

type Highlight = Of<'highlight'>;
const HIGHLIGHT: Highlight = { mode: 'color', color: '#ffd60a' };
const HL_MODE = inside('highlight', HIGHLIGHT, 'mode'), HL_COLOR = inside('highlight', HIGHLIGHT, 'color');
const MODES: { value: Highlight['mode']; label: string }[] = [{ value: 'color', label: 'Another colour' }, { value: 'box', label: 'A box behind it' }, { value: 'pop', label: 'Grows and changes colour' }, { value: 'reveal', label: 'Words appear one by one' }];
const isLit = (v: Highlight | undefined) => !!v && v.mode !== 'none';
export function HighlightPart() {
  const mode = useShared(HL_MODE.get);
  return (
    <OptionalPart id="highlight" title="Spoken word" property="highlight" initial={HIGHLIGHT} isOn={isLit} hint="Marks one word after the other over the length of the title, as if it were spoken.">
      <SelectRow lens={HL_MODE} label="Shown by" what="spoken word" options={MODES} />
      {mode !== 'reveal' && <ColorRow lens={HL_COLOR} label="Colour" what="spoken word colour" />}
    </OptionalPart>
  );
}
