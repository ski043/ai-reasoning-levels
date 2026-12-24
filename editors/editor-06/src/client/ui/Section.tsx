import { ChevronRight, RotateCcw } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus } from './lib/focus';
import { stored } from './lib/stored';
import { Hint } from './Hint';
import { IconButton } from './IconButton';
import { Switch } from './Switch';
import css from './Section.module.css';

export interface SectionProps {
  /** Remembers under this name whether it is open. */
  id: string;
  title: string;
  defaultOpen?: boolean;
  /** Something in here differs from its default: shows the reset button. */
  changed?: boolean;
  onReset?(): void;
  /** For parts that can be switched on and off as a whole, such as a shadow. While it is off, the content is folded away and can only be looked at. */
  enabled?: boolean;
  onEnabledChange?(enabled: boolean): void;
  hint?: ReactNode;
  /** More buttons in the header. */
  action?: ReactNode;
  children: ReactNode;
}

/** A part of the inspector that folds away. */
export function Section({ id, title, defaultOpen = true, changed, onReset, enabled, onEnabledChange, hint, action, children }: SectionProps) {
  const memory = stored(`section.${id}`, defaultOpen);
  const wanted = memory.use();
  const body = useId();
  const off = enabled === false, [peek, setPeek] = useState(false), open = off ? peek : wanted;
  // Switching it off folds it away, however it was opened.
  useEffect(() => { if (!off) setPeek(false); }, [off]);
  return (
    <section className={css.section} aria-label={title}>
      <header className={css.head}>
        <h3 className={css.name}>
          <button type="button" className={css.toggle} aria-expanded={open} aria-controls={body} onMouseDown={pressWithoutFocus} onClick={() => { if (off) setPeek(!peek); else memory.set(!wanted); }}>
            <span className={cx(css.arrow, open && css.open)} aria-hidden><ChevronRight size={12} /></span>
            <span className={css.title}>{title}</span>
          </button>
        </h3>
        {hint && <Hint title={title}>{hint}</Hint>}
        <span className={css.space} />
        {changed && onReset && !off && <IconButton icon={RotateCcw} size="s" iconSize={13} label={`Reset ${title.toLowerCase()}`} onClick={onReset} />}
        {action}
        {enabled !== undefined && (
          <Switch
            className={css.switch}
            label={title}
            checked={enabled}
            onChange={(on) => {
              if (on) memory.set(true);
              onEnabledChange?.(on);
            }}
          />
        )}
      </header>
      {open && <div id={body} className={cx(css.body, off && css.off)} inert={off}>{children}</div>}
    </section>
  );
}
