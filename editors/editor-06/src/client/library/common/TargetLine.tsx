import type { ReactNode } from 'react';
import css from './TargetLine.module.css';

/** Says what a click on a tile will change, with actions for it at the end. */
export function TargetLine({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className={css.line}>
      <div className={css.words}>
        <span className={css.title} title={title}>{title}</span>
        {detail && <span className={css.detail} title={detail}>{detail}</span>}
      </div>
      {children && <div className={css.actions}>{children}</div>}
    </div>
  );
}
