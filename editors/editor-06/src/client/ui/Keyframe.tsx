import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react';
import { cx } from './lib/cx';
import { ContextMenu, type MenuEntry } from './Menu';
import { IconButton } from './IconButton';
import css from './Keyframe.module.css';

export interface KeyframeControl {
  /** `off`: the value does not change over time. `on`: it does. `here`: there is a keyframe at the playhead. */
  state: 'off' | 'on' | 'here';
  /** Sets a keyframe at the playhead, or removes the one that is there. */
  onToggle(): void;
  /** Right-click menu: easing, previous and next keyframe, remove all. */
  menu?: MenuEntry[];
  /** Arrows to the neighbouring keyframes on both sides of the diamond. They take their room also when there is nothing to go to. */
  nav?: Pick<KeyframeNavProps, 'onPrevious' | 'onNext'>;
}

export interface KeyframeButtonProps extends KeyframeControl { /** The property. */ label: string; disabled?: boolean }

/** The diamond at the end of a row. */
export function KeyframeButton({ state, onToggle, menu, nav, label, disabled }: KeyframeButtonProps) {
  const button = (
    <IconButton
      icon={Diamond}
      iconSize={12}
      size="s"
      label={state === 'here' ? `Remove keyframe: ${label}` : `Add keyframe: ${label}`}
      detail={menu?.length ? 'Right-click for more' : undefined}
      className={cx(css.diamond, css[state])}
      disabled={disabled}
      onClick={onToggle}
    />
  );
  const diamond = menu?.length ? <ContextMenu items={menu}><span className={css.wrap}>{button}</span></ContextMenu> : button;
  if (!nav) return diamond;
  return (
    <span className={css.steps}>
      {state === 'off' ? <i /> : <IconButton icon={ChevronLeft} size="s" iconSize={12} label={`Previous keyframe: ${label}`} disabled={!nav.onPrevious} onClick={nav.onPrevious} />}
      {diamond}
      {state === 'off' ? <i /> : <IconButton icon={ChevronRight} size="s" iconSize={12} label={`Next keyframe: ${label}`} disabled={!nav.onNext} onClick={nav.onNext} />}
    </span>
  );
}

export interface KeyframeNavProps {
  /** Missing: there is none in that direction. */
  onPrevious?: () => void;
  onNext?: () => void;
  className?: string;
}

/** Jumps from keyframe to keyframe. For a section header. */
export function KeyframeNav({ onPrevious, onNext, className }: KeyframeNavProps) {
  return (
    <span className={cx(css.nav, className)} role="group" aria-label="Keyframes">
      <IconButton icon={ChevronLeft} size="s" label="Previous keyframe" disabled={!onPrevious} onClick={onPrevious} />
      <Diamond size={10} aria-hidden />
      <IconButton icon={ChevronRight} size="s" label="Next keyframe" disabled={!onNext} onClick={onNext} />
    </span>
  );
}
