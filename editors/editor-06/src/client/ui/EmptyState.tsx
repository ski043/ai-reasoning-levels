import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from './lib/cx';
import css from './EmptyState.module.css';

export interface EmptyStateProps {
  icon?: LucideIcon;
  /** What to do next, in one line: "Drop your footage here". */
  title: string;
  detail?: ReactNode;
  /** A Button. */
  action?: ReactNode;
  tone?: 'normal' | 'error';
  className?: string;
}

/** Stands in the middle of a panel that has nothing to show yet. */
export function EmptyState({ icon: Icon, title, detail, action, tone = 'normal', className }: EmptyStateProps) {
  return (
    <div className={cx(css.empty, tone === 'error' && css.error, className)} role={tone === 'error' ? 'alert' : undefined}>
      {Icon && <Icon size={20} className={css.icon} aria-hidden />}
      <p className={css.title}>{title}</p>
      {detail && <p className={css.detail}>{detail}</p>}
      {action && <div className={css.action}>{action}</div>}
    </div>
  );
}
