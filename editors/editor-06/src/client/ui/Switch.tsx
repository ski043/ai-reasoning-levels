import { Check, Minus } from 'lucide-react';
import { Checkbox as C, Switch as S } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus } from './lib/focus';
import { Row, useControlLabel, type RowProps } from './Row';
import css from './Switch.module.css';

export interface SwitchProps {
  checked: boolean;
  onChange(checked: boolean): void;
  label?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

/** On or off, takes effect at once. */
export function Switch({ checked, onChange, label: own, id, disabled, className }: SwitchProps) {
  const label = useControlLabel(own);
  return (
    <S.Root id={id} className={cx(css.switch, className)} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} onMouseDown={pressWithoutFocus}>
      <S.Thumb className={css.thumb} />
    </S.Root>
  );
}

export interface SwitchRowProps extends Omit<SwitchProps, 'id' | 'className'>, Pick<RowProps, 'hint' | 'changed' | 'onReset' | 'keyframe'> { label: string }

/** A switch as a line of the inspector. The label can be clicked too. */
export function SwitchRow({ label, checked, onChange, disabled, ...row }: SwitchRowProps) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id} disabled={disabled} className={css.row} {...row}>
      <Switch id={id} checked={checked} onChange={onChange} disabled={disabled} />
    </Row>
  );
}

export interface CheckboxProps {
  /** 'mixed' when only some of the selected items have it. */
  checked: boolean | 'mixed';
  onChange(checked: boolean): void;
  disabled?: boolean;
  /** Second line. */
  detail?: ReactNode;
  className?: string;
  /** The label. */
  children: ReactNode;
}

export function Checkbox({ checked, onChange, disabled, detail, className, children }: CheckboxProps) {
  const id = useId();
  return (
    <div className={cx(css.check, disabled && css.off, className)}>
      <C.Root
        id={id}
        className={css.box}
        checked={checked === 'mixed' ? 'indeterminate' : checked}
        onCheckedChange={(next) => onChange(next === true)}
        disabled={disabled}
        aria-describedby={detail ? `${id}-detail` : undefined}
        onMouseDown={pressWithoutFocus}
      >
        <C.Indicator className={css.mark}>{checked === 'mixed' ? <Minus size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}</C.Indicator>
      </C.Root>
      <div className={css.words}>
        <label htmlFor={id}>{children}</label>
        {detail && <p id={`${id}-detail`} className={css.detail}>{detail}</p>}
      </div>
    </div>
  );
}
