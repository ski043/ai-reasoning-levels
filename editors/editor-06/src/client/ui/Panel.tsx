import type { ReactNode } from 'react';
import { cx } from './lib/cx';
import css from './Panel.module.css';

export interface PanelProps {
  title: string;
  /** Buttons at the right end of the header. */
  actions?: ReactNode;
  /** Between header and content, does not scroll: search, filters. */
  bar?: ReactNode;
  /** The content scrolls (default) or takes care of that itself. */
  scroll?: boolean;
  className?: string;
  children: ReactNode;
}

/** Title line and content of one part of the shell. */
export function Panel({ title, actions, bar, scroll = true, className, children }: PanelProps) {
  return (
    <div className={cx(css.panel, className)}>
      <header className={css.head}>
        <h2 className={css.title}>{title}</h2>
        {actions && <div className={css.actions}>{actions}</div>}
      </header>
      {bar && <div className={css.bar}>{bar}</div>}
      <div className={cx(css.body, scroll && css.scroll)}>{children}</div>
    </div>
  );
}
