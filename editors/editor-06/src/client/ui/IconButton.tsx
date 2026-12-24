import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { pressProps } from './Button';
import { cx } from './lib/cx';
import type { Keys } from './lib/shortcut';
import { Tooltip, type TooltipProps } from './Tooltip';
import css from './IconButton.module.css';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: LucideIcon;
  /** What it does. Used as tooltip and as the name for screen readers. */
  label: string;
  shortcut?: Keys;
  /** Second line of the tooltip, for example why the button is off. */
  detail?: ReactNode;
  /** For buttons that stay on, such as a tool or a mode. */
  pressed?: boolean;
  /** s 24 px, m 28 px, l 34 px */
  size?: 's' | 'm' | 'l';
  /** `solid` has a visible surface, for buttons that stand alone. */
  variant?: 'quiet' | 'solid' | 'danger';
  iconSize?: number;
  /** Fills the shape of the icon, for play and record. */
  filled?: boolean;
  tooltipSide?: TooltipProps['side'];
  ref?: Ref<HTMLButtonElement>;
}

/** A button with an icon only. Always has a tooltip. Works as the trigger of a menu or popover. */
export function IconButton({ icon: Icon, label, shortcut, detail, pressed, size = 'm', variant = 'quiet', iconSize, filled, tooltipSide, className, ref, ...rest }: IconButtonProps) {
  return (
    <Tooltip label={label} shortcut={shortcut} detail={detail} side={tooltipSide}>
      <button
        ref={ref}
        aria-label={label}
        aria-pressed={pressed}
        {...pressProps(rest)}
        className={cx(css.button, css[size], css[variant], filled && css.filled, className)}
      >
        <Icon size={iconSize ?? (size === 's' ? 14 : size === 'l' ? 18 : 16)} aria-hidden />
      </button>
    </Tooltip>
  );
}
