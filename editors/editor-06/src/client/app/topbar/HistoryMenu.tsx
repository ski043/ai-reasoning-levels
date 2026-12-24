import { ChevronDown } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { jumpTo, useEditor } from '../../state/store';
import { cx, IconButton, Popover, useRovingFocus } from '../../ui';
import { clockTime } from '../words';
import css from './HistoryMenu.module.css';

/** Every step since the project was opened, the newest on top. Choosing one goes there. */
export function HistoryMenu() {
  const any = useEditor((s) => s.history.length > 1);
  return (
    <Popover title="Steps" bare width={280} trigger={<IconButton icon={ChevronDown} iconSize={14} label="Steps so far" disabled={!any} className={css.open} />}>
      <Steps />
    </Popover>
  );
}

function Steps() {
  const history = useEditor((s) => s.history), at = useEditor((s) => s.historyIndex);
  const list = useRef<HTMLDivElement>(null);
  useRovingFocus(list);
  useLayoutEffect(() => {
    const now = list.current?.querySelector<HTMLElement>('[aria-current]');
    now?.scrollIntoView({ block: 'center' });
    list.current?.querySelectorAll<HTMLElement>('[data-roving]').forEach((el) => { el.tabIndex = el === now ? 0 : -1; });
  }, []);
  return (
    <div ref={list} className={css.list} role="group" aria-label="Steps">
      {history.map((h, i) => ({ h, i })).reverse().map(({ h, i }) => (
        <button key={i} type="button" data-roving="" tabIndex={-1} aria-current={i === at ? 'step' : undefined} className={cx(css.step, i > at && css.undone)} onMouseDown={(e) => e.preventDefault()} onClick={() => jumpTo(i)}>
          <span className={css.mark} aria-hidden />
          <span className={css.label}>{h.label}</span>
          <span className={css.time}>{clockTime(h.at)}</span>
        </button>
      ))}
    </div>
  );
}
