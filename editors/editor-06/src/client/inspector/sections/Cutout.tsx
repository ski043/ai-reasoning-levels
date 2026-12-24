// Showing only part of a picture: a mask with a shape, and removing a colour such as a green screen.
import { Circle, Heart, Pipette, Scan, Square, SquareSplitVertical, Star, WandSparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MASKS } from '@shared/render';
import type { ChromaKey, Mask } from '@shared/types';
import { setProps } from '../../edit/ops';
import { commit, notify, useEditor } from '../../state/store';
import { Button, Row, Segmented } from '../../ui';
import { inside, MIXED, useScope, useShared } from '../model/shared';
import { OptionalPart } from '../parts/Part';
import { Actions, AngleRow, ColorRow, NumberRow, SwitchedRow } from '../parts/rows';
import { pictureOf } from '../stills/pictures';
import { useItemPicture } from '../stills/hooks';
import { screenColor } from '../model/screen-color';
import { useOnlyItem } from '../model/only';

const MASK = MASKS[0].mask;
const mask = {
  x: inside('mask', MASK, 'x'), y: inside('mask', MASK, 'y'), w: inside('mask', MASK, 'w'), h: inside('mask', MASK, 'h'), rotation: inside('mask', MASK, 'rotation'),
  feather: inside('mask', MASK, 'feather'), radius: inside('mask', MASK, 'radius', 0), invert: inside('mask', MASK, 'invert', false),
};
const ICONS: Record<Mask['type'], typeof Circle> = { ellipse: Circle, rect: Square, linear: SquareSplitVertical, heart: Heart, star: Star };
const typeOf = (item: object) => (item as { mask?: Mask }).mask?.type ?? null;
const share = { min: 0, max: 1, step: 0.01, scale: 100, unit: '%' };

/** Shows or hides the handles of the mask in the viewer. */
const editMask = (id: string | null) => window.dispatchEvent(new CustomEvent('rushes:edit-mask', { detail: { id } }));

export function MaskPart() {
  const { style } = useScope(), type = useShared(typeOf);
  return (
    <OptionalPart id="mask" title="Mask" property="mask" initial={MASK}>
      <Row label="Shape">
        <Segmented<Mask['type']>
          wide value={type === MIXED ? null : type} options={MASKS.map((m) => ({ value: m.id, label: m.name, icon: ICONS[m.id] }))}
          onChange={(v) => { commit('Change mask shape', (p) => setProps(p, style, (item) => { const now = (item as { mask?: Mask }).mask; return { mask: { ...MASKS.find((m) => m.id === v)!.mask, ...(now ? { ...now, type: v } : {}) } }; })); }}
        />
      </Row>
      <MaskHandles />
      <NumberRow lens={mask.x} label="Sideways" what="mask position" {...share} origin={0.5} />
      <NumberRow lens={mask.y} label="Down" what="mask position" {...share} origin={0.5} />
      {type !== 'linear' && <NumberRow lens={mask.w} label="Width" what="mask size" {...share} min={0.02} max={2} />}
      {type !== 'linear' && <NumberRow lens={mask.h} label="Height" what="mask size" {...share} min={0.02} max={2} />}
      <AngleRow lens={mask.rotation} label="Rotation" what="mask rotation" />
      <NumberRow lens={mask.feather} label="Soft edge" what="mask edge" {...share} />
      {type === 'rect' && <NumberRow lens={mask.radius} label="Rounding" what="mask corners" {...share} />}
      <SwitchedRow lens={mask.invert} label="Inside out" what="mask direction" />
    </OptionalPart>
  );
}

/** Handles only make sense for a single item. They go when the section or the selection goes. */
function MaskHandles() {
  const only = useOnlyItem(), id = only?.id ?? null;
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); }, [id]);
  useEffect(() => {
    if (!on || !id) return;
    editMask(id);
    return () => { editMask(null); };
  }, [on, id]);
  if (!id) return null;
  return <Actions><Button icon={Scan} size="s" aria-pressed={on} variant={on ? 'primary' : 'secondary'} onClick={() => setOn(!on)}>{on ? 'Done' : 'Adjust in the picture'}</Button></Actions>;
}

// ---------------------------------------------------------------- green screen

const GREEN: ChromaKey = { color: '#00b140', similarity: 0.35, smoothness: 0.12, spill: 0.5, edge: 0 };
const chroma = { color: inside('chroma', GREEN, 'color'), similarity: inside('chroma', GREEN, 'similarity'), smoothness: inside('chroma', GREEN, 'smoothness'), spill: inside('chroma', GREEN, 'spill'), edge: inside('chroma', GREEN, 'edge') };

export function ChromaPart() {
  const { style } = useScope(), only = useOnlyItem(), project = useEditor((s) => s.project), picture = useItemPicture(project, only?.item);
  const setColor = (label: string, color: string) => { commit(label, (p) => setProps(p, style, (item) => ({ chroma: { ...GREEN, ...(item as { chroma?: ChromaKey }).chroma, color } }))); };
  const pick = () => window.dispatchEvent(new CustomEvent('rushes:pick-colour', { detail: { label: 'Click the background you want to remove', raw: true, onPick: (hex: string) => setColor('Pick background colour', hex) } }));
  const find = () => {
    const p = picture && pictureOf(picture), color = p && screenColor(p);
    if (color) setColor('Find background colour', color);
    else notify({ kind: 'info', key: 'chroma', text: 'No even background was found at the edges of the picture. Pick the colour in the picture instead.' });
  };
  return (
    <OptionalPart
      id="chroma" title="Green screen" property="chroma" initial={GREEN}
      hint="Makes one colour see-through. Film in front of an evenly lit green or blue wall, then put a picture or video on a track below."
    >
      <ColorRow lens={chroma.color} label="Colour" what="background colour" />
      <Actions>
        <Button icon={Pipette} size="s" onClick={pick}>Pick in the picture</Button>
        {only && <Button icon={WandSparkles} size="s" disabled={!picture} onClick={find}>Find it</Button>}
      </Actions>
      <NumberRow lens={chroma.similarity} label="Range" what="background range" {...share} />
      <NumberRow lens={chroma.smoothness} label="Soft edge" what="background edge" {...share} />
      <NumberRow lens={chroma.edge} label="Trim edge" what="background trim" {...share} hint="Moves the edge inwards and softens it, when a thin line of the background is left." />
      <NumberRow lens={chroma.spill} label="Colour cast" what="colour cast" {...share} hint="Takes the green shimmer off hair and shoulders." />
    </OptionalPart>
  );
}
