import type { AnimProp, AnyItem, Clip } from '@shared/types';
import { useEditor } from '../state/store';
import { cx, formatDuration } from '../ui';
import css from './Items.module.css';

const NAMES: Record<AnimProp, string> = {
  x: 'position', y: 'position', scale: 'size', rotation: 'rotation', opacity: 'opacity', volume: 'volume', pan: 'balance', w: 'width', h: 'height', blur: 'blur', size: 'text size',
};

export interface KeyTime { t: number; props: AnimProp[] }
/** Moments with keyframes. Volume has its own dots on the volume line. */
export function keyTimes(item: AnyItem): KeyTime[] {
  const out: KeyTime[] = [];
  for (const [prop, list] of Object.entries((item as Clip).keyframes ?? {}) as [AnimProp, { t: number }[]][]) {
    if (prop === 'volume') continue;
    for (const { t } of list) { const there = out.find((k) => Math.abs(k.t - t) < 1e-3); if (there) there.props.push(prop); else out.push({ t, props: [prop] }); }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Keyframes of the main selected item: click to select, drag to move them in time. With the keyboard they are reached in the inspector. */
export function Diamonds({ item }: { item: AnyItem }) {
  const chosen = useEditor((s) => (s.selection.keyframe?.itemId === item.id && s.selection.keyframe.prop !== 'volume' ? s.selection.keyframe.t : null));
  return keyTimes(item).map((k) => (
    <i
      key={k.t}
      aria-hidden
      title={`Keyframe at ${formatDuration(item.start + k.t, true)}: ${[...new Set(k.props.map((p) => NAMES[p]))].join(', ')}`}
      className={cx(css.diamond, chosen !== null && Math.abs(chosen - k.t) < 1e-3 && css.chosen)}
      data-key={k.t}
      style={{ left: `calc(var(--pps) * ${k.t}px)` }}
    />
  ));
}
