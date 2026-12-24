import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus } from './lib/focus';
import { Spinner } from './Progress';
import css from './Button.module.css';

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

/**
 * A button that is off stays reachable and keeps focus (aria-disabled instead of disabled): its tooltip can say why it
 * is off, and Undo pressed from the keyboard does not lose focus when nothing is left to undo.
 */
export function pressProps({ disabled, onClick, onMouseDown, onPointerDown, onKeyDown, ...rest }: Native): Native {
  const off = disabled || undefined;
  return {
    type: 'button',
    ...rest,
    'aria-disabled': off,
    onMouseDown: (e: MouseEvent<HTMLButtonElement>) => { onMouseDown?.(e); if (!e.defaultPrevented) pressWithoutFocus(e); },
    onClick: off ? (e: MouseEvent<HTMLButtonElement>) => { e.preventDefault(); e.stopPropagation(); } : onClick,
    onPointerDown: off ? undefined : onPointerDown,
    onKeyDown: off ? undefined : onKeyDown,
  };
}

export interface ButtonProps extends Native {
  /** `primary` once per view at most, `danger` only where something is lost. */
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  size?: 's' | 'm' | 'l';
  icon?: LucideIcon;
  iconEnd?: LucideIcon;
  /** Shows a spinner and ignores clicks. The width stays the same. */
  busy?: boolean;
  /** Fills the width. */
  wide?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant = 'secondary', size = 'm', icon: Icon, iconEnd: IconEnd, busy, wide, disabled, className, children, ref, ...rest }: ButtonProps) {
  return (
    <button
      ref={ref}
      {...pressProps({ ...rest, disabled: disabled || busy })}
      aria-busy={busy || undefined}
      className={cx(css.button, css[variant], css[size], wide && css.wide, busy && css.busy, className)}
    >
      {busy && <Spinner size={14} className={css.spinner} />}
      {Icon && <Icon size={size === 's' ? 14 : 16} aria-hidden />}
      <span className={css.label}>{children}{busy && <span className={css.spoken}>, please wait</span>}</span>
      {IconEnd && <IconEnd size={size === 's' ? 14 : 16} aria-hidden />}
    </button>
  );
}
