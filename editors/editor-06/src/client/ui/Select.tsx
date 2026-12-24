import { Check, ChevronDown, ChevronUp, ChevronsUpDown, type LucideIcon } from 'lucide-react';
import { Select as S } from 'radix-ui';
import type { CSSProperties, MouseEvent } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus, RememberFocus, useFocusReturn } from './lib/focus';
import { useControlLabel } from './Row';
import floating from './floating.module.css';
import css from './Select.module.css';

export interface SelectOption<T extends string | number = string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** Quiet text at the end of the line. */
  detail?: string;
  disabled?: boolean;
}
export interface SelectGroup<T extends string | number = string> { label: string; options: SelectOption<T>[] }

export interface SelectProps<T extends string | number> {
  /** null: nothing chosen, or several items with different values. */
  value: T | null;
  options: readonly (SelectOption<T> | SelectGroup<T>)[];
  onChange(value: NoInfer<T>): void;
  label?: string;
  /** Shown for null. Default "-". */
  placeholder?: string;
  size?: 's' | 'm' | 'l';
  /** `quiet` has no surface until touched. */
  variant?: 'solid' | 'quiet';
  width?: CSSProperties['width'];
  disabled?: boolean;
  id?: string;
  className?: string;
}

const isGroup = <T extends string | number>(o: SelectOption<T> | SelectGroup<T>): o is SelectGroup<T> => 'options' in o;

/** A choice from a short, fixed list. For long lists use Combobox, for two to five short words Segmented. */
export function Select<T extends string | number>({ value, options, onChange, label: own, placeholder = '-', size = 's', variant = 'solid', width, disabled, id, className }: SelectProps<T>) {
  const label = useControlLabel(own);
  const back = useFocusReturn();
  const all = options.flatMap((o) => (isGroup(o) ? o.options : [o]));
  const chosen = all.find((o) => o.value === value);
  return (
    <S.Root
      value={chosen ? String(chosen.value) : ''}
      disabled={disabled}
      onValueChange={(text) => {
        const next = all.find((o) => String(o.value) === text);
        if (next) onChange(next.value);
      }}
    >
      <S.Trigger id={id} className={cx(css.trigger, css[size], css[variant], className)} style={{ width }} aria-label={label} onMouseDown={(e: MouseEvent<HTMLElement>) => pressWithoutFocus(e)}>
        {chosen?.icon && <chosen.icon size={14} className={css.icon} aria-hidden />}
        <span className={css.value}><S.Value placeholder={placeholder}>{chosen?.label}</S.Value></span>
        <S.Icon asChild><ChevronsUpDown size={12} className={css.arrow} /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content ref={back.layerRef} className={cx(floating.surface, css.content)} position="popper" sideOffset={4} collisionPadding={8} onCloseAutoFocus={back.onCloseAutoFocus}>
          <RememberFocus back={back} />
          <S.ScrollUpButton className={floating.scroll}><ChevronUp size={14} /></S.ScrollUpButton>
          <S.Viewport className={floating.list}>
            {options.map((o) =>
              isGroup(o) ? (
                <S.Group key={o.label}>
                  <S.Label className={floating.heading}>{o.label}</S.Label>
                  {o.options.map((x) => <Option key={x.value} option={x} />)}
                </S.Group>
              ) : <Option key={o.value} option={o} />,
            )}
          </S.Viewport>
          <S.ScrollDownButton className={floating.scroll}><ChevronDown size={14} /></S.ScrollDownButton>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

function Option<T extends string | number>({ option: o }: { option: SelectOption<T> }) {
  return (
    <S.Item value={String(o.value)} disabled={o.disabled} className={floating.item}>
      <span className={floating.lead}><S.ItemIndicator><Check size={14} /></S.ItemIndicator></span>
      {o.icon && <o.icon size={14} aria-hidden />}
      <span className={floating.text}><S.ItemText>{o.label}</S.ItemText></span>
      {o.detail && <span className={floating.detail}>{o.detail}</span>}
    </S.Item>
  );
}
