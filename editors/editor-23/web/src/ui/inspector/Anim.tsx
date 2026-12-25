// Entrance and exit animations.
import { ANIM_TYPES } from '../../../../shared/types.ts';
import type { Anim, AnimType } from '../../../../shared/types.ts';
import type { Found } from '../../state/ops.ts';
import { Section, Segmented } from '../common/fields.tsx';
import { secs } from '../common/Slider.tsx';
import { useState } from 'react';
import { ItemSlider, editItems, idsOf, shared } from './common.tsx';

export const ANIM_LABELS: Record<AnimType, string> = {
  fade: 'Fade', slideLeft: 'Slide left', slideRight: 'Slide right', slideUp: 'Slide up', slideDown: 'Slide down',
  zoomIn: 'Zoom in', zoomOut: 'Zoom out', pop: 'Pop', spin: 'Spin', blur: 'Blur', wipe: 'Wipe', rise: 'Rise', typewriter: 'Type',
};

type Animated = { animIn?: Anim | null; animOut?: Anim | null };

export function AnimSection({ items, text }: { items: Found[]; text?: boolean }) {
  const [which, setWhich] = useState<'animIn' | 'animOut'>('animIn');
  const ids = idsOf(items);
  const current = shared(items, (f) => (f.item as Animated)[which]?.type ?? null);
  const has = items.some((f) => (f.item as Animated).animIn || (f.item as Animated).animOut);
  const types = ANIM_TYPES.filter((t) => text || t !== 'typewriter');
  const pick = (type: AnimType | null) =>
    editItems<Animated>(type ? 'Animation' : 'Remove animation', ids, (item) => {
      item[which] = type ? { type, duration: item[which]?.duration ?? (type === 'typewriter' ? 1.2 : 0.4) } : null;
    });
  return (
    <Section
      title="Animation"
      modified={has}
      onReset={() => editItems<Animated>('Remove animations', ids, (item) => ((item.animIn = null), (item.animOut = null)))}
    >
      <Segmented
        className="wide"
        label="Which animation"
        value={which}
        onChange={setWhich}
        options={[
          { value: 'animIn', label: 'Entrance' },
          { value: 'animOut', label: 'Exit' },
        ]}
      />
      <div className="anim-grid" role="radiogroup" aria-label={which === 'animIn' ? 'Entrance animation' : 'Exit animation'}>
        <button role="radio" aria-checked={!current.mixed && current.value === null} className={!current.mixed && current.value === null ? 'on' : ''} onClick={() => pick(null)}>
          <b className="anim-demo">–</b>
          <span>None</span>
        </button>
        {types.map((t) => (
          <button key={t} role="radio" aria-checked={!current.mixed && current.value === t} className={!current.mixed && current.value === t ? 'on' : ''} onClick={() => pick(t)}>
            <b className={`anim-demo ${which === 'animOut' ? 'out' : ''} a-${t}`}>Aa</b>
            <span>{ANIM_LABELS[t]}</span>
          </button>
        ))}
      </div>
      {(current.value !== null || current.mixed) && (
        <ItemSlider<Animated>
          items={items}
          label="Length"
          min={0.1}
          max={3}
          step={0.05}
          def={0.4}
          get={(i) => i[which]?.duration ?? 0.4}
          set={(i, v) => void (i[which] && (i[which] = { ...i[which]!, duration: v }))}
          {...secs}
        />
      )}
    </Section>
  );
}
