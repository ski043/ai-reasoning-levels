import { createContext, useContext, useId, type PointerEventHandler, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { Hint } from './Hint';
import { KeyframeButton, type KeyframeControl } from './Keyframe';
import css from './Row.module.css';

const RowLabel = createContext<string | undefined>(undefined);

/** Controls inside a Row or Field are named after it unless they have a label of their own. */
export const useControlLabel = (own?: string): string | undefined => {
  const row = useContext(RowLabel);
  return own ?? row;
};

export interface RowProps {
  label: string;
  /** The value differs from its default: shows the reset dot. */
  changed?: boolean;
  onReset?(): void;
  /** Adds the keyframe button. `null` keeps its place free, so numbers of neighbouring rows line up. */
  keyframe?: KeyframeControl | null;
  /** Explanation behind a small question mark. */
  hint?: ReactNode;
  /** Id of the control that a click on the label should operate. */
  htmlFor?: string;
  /** Makes the label a handle for dragging the value. */
  onLabelPointerDown?: PointerEventHandler<HTMLElement>;
  /** `top` for controls higher than one line. */
  align?: 'center' | 'top';
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}

/** One line of the inspector: reset dot, label, control, keyframe button. */
export function Row({ label, changed, onReset, keyframe, hint, htmlFor, onLabelPointerDown, align = 'center', disabled, className, children }: RowProps) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className={cx(css.row, align === 'top' && css.top, disabled && css.off, className)} role="group" aria-label={label}>
      {changed && onReset && !disabled && <ResetDot label={label} onReset={onReset} />}
      <span className={css.labelCell}>
        <Label className={cx(css.label, changed && css.changed, onLabelPointerDown && css.scrub)} htmlFor={htmlFor} onPointerDown={onLabelPointerDown} title={label}>
          {label}
        </Label>
        {hint && <Hint title={label}>{hint}</Hint>}
      </span>
      <div className={css.control}>
        <RowLabel value={label}>{children}</RowLabel>
      </div>
      {keyframe !== undefined && <span className={cx(css.key, keyframe?.nav && css.steps)}>{keyframe && <KeyframeButton label={label} disabled={disabled} {...keyframe} />}</span>}
    </div>
  );
}

function ResetDot({ label, onReset }: { label: string; onReset(): void }) {
  return (
    <button type="button" className={css.dot} aria-label={`Reset ${label}`} title={`Reset ${label.toLowerCase()}`} onMouseDown={(e) => e.preventDefault()} onClick={onReset} />
  );
}

export interface FieldProps {
  label: string;
  /** A line below the control. */
  help?: ReactNode;
  /** Replaces `help` and marks the field. */
  error?: ReactNode;
  className?: string;
  /** Gets the ids to connect: spread them on the control, or ignore them for controls that take `label`. */
  children: ReactNode | ((ids: { id: string; 'aria-describedby': string | undefined }) => ReactNode);
}

/** Label above the control, for dialogs and narrow panels. */
export function Field({ label, help, error, className, children }: FieldProps) {
  const id = useId();
  const note = error ?? help;
  const noteId = note ? `${id}-note` : undefined;
  return (
    <div className={cx(css.field, className)}>
      <label className={css.fieldLabel} htmlFor={typeof children === 'function' ? id : undefined}>{label}</label>
      <RowLabel value={label}>{typeof children === 'function' ? children({ id, 'aria-describedby': noteId }) : children}</RowLabel>
      {note && <p id={noteId} className={cx(css.note, !!error && css.error)} role={error ? 'alert' : undefined}>{note}</p>}
    </div>
  );
}
