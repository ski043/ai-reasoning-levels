import { AudioLines, Blend } from 'lucide-react';
import { TRANSITIONS } from '@shared/render';
import type { Project } from '@shared/types';
import { useEditor } from '../state/store';
import { cx } from '../ui';
import { cutsOf, SOUND_ONLY, TILE, TILE_HEIGHT, tileOf } from './cuts';
import type { RowBox } from './layout';
import { useSpan, view } from './view';
import css from './Items.module.css';

const transitionName = (type: string): string => TRANSITIONS.find((t) => t.id === type)?.name ?? 'Transition';

/**
 * A tile on every cut that has a transition, as wide as the transition is long. It lies on the upper part of the clips;
 * below it only a veil shows how far it reaches, and the edges of the clips can be taken there.
 */
export function Transitions({ project, main }: { project: Project; main: RowBox }) {
  const span = useSpan(), chosen = useEditor((s) => s.selection.transition);
  return cutsOf(project).map((c) => {
    if (!c.transition || c.start > span.to || c.end < span.from) return null;
    const { width, thin } = tileOf(c, view.pps), name = transitionName(c.transition.type), Icon = c.transition.type === SOUND_ONLY ? AudioLines : Blend;
    return (
      <div
        key={c.id}
        role="button"
        aria-pressed={chosen === c.id}
        aria-label={`Transition ${name}, ${c.transition.duration.toFixed(1)} seconds`}
        tabIndex={chosen === c.id ? 0 : -1}
        data-transition={c.id}
        className={cx(css.transition, thin && css.thin, chosen === c.id && css.selected)}
        style={{ left: `calc(var(--pps) * ${(c.start + c.end) / 2}px)`, width: thin ? width : `max(${TILE}px, calc(var(--pps) * ${c.end - c.start}px))`, top: main.top, height: main.height }}
      >
        <span className={css.face} style={{ height: `${TILE_HEIGHT * 100}%` }}>
          {!thin && main.height > 30 && <Icon size={12} aria-hidden />}
          {width > 76 && <span className={css.name}>{name}</span>}
        </span>
      </div>
    );
  });
}
