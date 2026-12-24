import { CircleQuestionMark } from 'lucide-react';
import type { ReactNode } from 'react';
import { Popover } from './Popover';
import css from './Hint.module.css';

export interface HintProps {
  /** What is explained. */
  title: string;
  /** A few plain sentences. */
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
}

/** Help where it is needed: a small question mark that opens an explanation. */
export function Hint({ title, children, side = 'bottom' }: HintProps) {
  return (
    <Popover
      title={title}
      heading
      width={248}
      side={side}
      focus="panel"
      trigger={
        <button type="button" className={css.mark} aria-label={`About ${title.toLowerCase()}`} onMouseDown={(e) => e.preventDefault()}>
          <CircleQuestionMark size={13} aria-hidden />
        </button>
      }
    >
      <div className={css.text}>{children}</div>
    </Popover>
  );
}
