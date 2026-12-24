import { Check, ChevronsUpDown } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus } from './lib/focus';
import { stored } from './lib/stored';
import { Popover } from './Popover';
import { useControlLabel } from './Row';
import { SearchField } from './TextField';
import floating from './floating.module.css';
import selectCss from './Select.module.css';
import css from './Combobox.module.css';

export interface ComboOption {
  value: string;
  label: string;
  /** Options with the same group stand together under this heading. Keep them next to each other in the list. */
  group?: string;
  /** Also found by these words. */
  keywords?: string;
  detail?: string;
  /** For the label, for example its own font. */
  style?: CSSProperties;
  disabled?: boolean;
}

export interface ComboboxProps {
  value: string | null;
  options: readonly ComboOption[];
  onChange(value: string): void;
  /** The option under the pointer or the arrow keys, null when the list closes. For showing it in the picture right away. */
  onPreview?(value: string | null): void;
  label?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  /** Text when nothing matches. */
  empty?: string;
  size?: 's' | 'm' | 'l';
  rowHeight?: number;
  listWidth?: number;
  disabled?: boolean;
  className?: string;
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Every typed word has to occur; names that start with the text come first. */
export function filterOptions(options: readonly ComboOption[], query: string): readonly ComboOption[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return options;
  const hits = options.filter((o) => {
    const text = plain(`${o.label} ${o.keywords ?? ''} ${o.group ?? ''}`);
    return words.every((w) => text.includes(w));
  });
  const starts = (o: ComboOption) => (plain(o.label).startsWith(words[0]) ? 0 : 1);
  return [...hits].sort((a, b) => starts(a) - starts(b));
}

/** A choice from a long list, with search. */
export function Combobox(props: ComboboxProps) {
  const { value, options, onChange, onPreview, placeholder = '-', size = 's', listWidth = 240, disabled, className } = props;
  const label = useControlLabel(props.label);
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  const change = (next: boolean) => {
    setOpen(next);
    if (!next) onPreview?.(null);
  };
  const trigger = (
    <button
      type="button"
      role="combobox"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      disabled={disabled}
      data-disabled={disabled ? '' : undefined}
      data-state={open ? 'open' : 'closed'}
      className={cx(selectCss.trigger, selectCss[size], selectCss.solid, className)}
      onMouseDown={pressWithoutFocus}
      onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setOpen(true); } }}
    >
      <span className={selectCss.value} style={chosen?.style}>{chosen?.label ?? placeholder}</span>
      <ChevronsUpDown size={12} className={selectCss.arrow} aria-hidden />
    </button>
  );
  return (
    <Popover title={label ?? 'Choose'} trigger={trigger} width={listWidth} bare focus="first" open={open && !disabled} onOpenChange={change}>
      <List {...props} name={label ?? 'Options'} pick={(v) => { change(false); onChange(v); }} />
    </Popover>
  );
}

function List({ value, options, onPreview, searchPlaceholder = 'Search', empty = 'Nothing found', rowHeight = 26, name, pick }: ComboboxProps & { name: string; pick(value: string): void }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const list = useMemo(() => filterOptions(options, query), [options, query]);
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)));
  const box = useRef<HTMLDivElement>(null);
  /** Only the keyboard scrolls the list; under the pointer it would run away. */
  const reveal = useRef<'center' | 'nearest' | null>('center');

  useLayoutEffect(() => {
    if (!reveal.current) return;
    box.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: reveal.current });
    reveal.current = null;
  }, [active, list]);

  const preview = useRef(onPreview);
  preview.current = onPreview;
  const shown = useRef<string | null>(null);
  const show = (next: string | null) => { shown.current = next; preview.current?.(next); };
  const go = (i: number, byKey = true) => {
    if (!list.length) return;
    const next = Math.min(list.length - 1, Math.max(0, i));
    if (byKey) reveal.current = 'nearest';
    setActive(next);
    show(list[next].value);
  };
  useEffect(() => { setActive((a) => Math.min(a, Math.max(0, list.length - 1))); }, [list]);

  const onKeyDown = (e: KeyboardEvent) => {
    const moves: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + 8, PageUp: active - 8 };
    if (e.key in moves) {
      e.preventDefault();
      go(moves[e.key]);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = list[active];
      if (hit && !hit.disabled) pick(hit.value);
    }
  };

  return (
    <div className={css.panel}>
      <SearchField
        className={css.search}
        value={query}
        placeholder={searchPlaceholder}
        role="combobox"
        aria-expanded
        aria-controls={id}
        aria-activedescendant={list.length ? `${id}-${active}` : undefined}
        onChange={(q) => { setQuery(q); setActive(0); reveal.current = 'nearest'; show(q ? filterOptions(options, q)[0]?.value ?? null : null); }}
        onKeyDown={onKeyDown}
      />
      <div ref={box} id={id} className={css.list} role="listbox" aria-label={name}>
        {list.length === 0 && <p className={css.empty}>{empty}</p>}
        {list.map((o, i) => (
          <OptionRow key={`${o.group ?? ''}/${o.value}`} heading={!query && o.group !== list[i - 1]?.group ? o.group : undefined}>
            <div
              role="option"
              id={`${id}-${i}`}
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              data-active={i === active}
              className={floating.item}
              style={{ height: rowHeight }}
              onPointerMove={() => { if (i !== active || shown.current !== o.value) go(i, false); }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { if (!o.disabled) pick(o.value); }}
            >
              <span className={floating.lead}>{o.value === value && <Check size={14} aria-hidden />}</span>
              <span className={floating.text} style={o.style}>{o.label}</span>
              {o.detail && <span className={floating.detail}>{o.detail}</span>}
            </div>
          </OptionRow>
        ))}
      </div>
      <p className={css.live} role="status">{query ? `${list.length} found` : ''}</p>
    </div>
  );
}

function OptionRow({ heading, children }: { heading?: string; children: ReactNode }) {
  return <>{heading && <div className={floating.heading} role="presentation">{heading}</div>}{children}</>;
}

export interface FontOption {
  id: string;
  /** Name people see. */
  name: string;
  /** CSS font-family value it is loaded under, such as `fontStack(id)`. Default: `name`. */
  family?: string;
  /** "Sans", "Serif", "Handwriting". */
  category?: string;
}

export interface FontSelectProps extends Omit<ComboboxProps, 'options' | 'rowHeight' | 'listWidth' | 'searchPlaceholder' | 'empty'> { fonts: readonly FontOption[] }

const RECENT_FONTS = 5;
const recentFonts = stored<string[]>('recentFonts', []);

/** Fonts, each shown in itself. The ones used last stand on top. */
export function FontSelect({ fonts, onChange, ...rest }: FontSelectProps) {
  const recent = recentFonts.use();
  const options = useMemo(() => {
    const option = (f: FontOption, group = f.category): ComboOption => ({
      value: f.id, label: f.name, group, keywords: f.category, style: { fontFamily: f.family ?? `"${f.name}", var(--font-ui)`, fontSize: 15, lineHeight: '24px' },
    });
    const used = recent.map((id) => fonts.find((f) => f.id === id)).filter((f): f is FontOption => !!f);
    const others = fonts.filter((f) => !used.includes(f));
    return used.length ? [...used.map((f) => option(f, 'Used last')), ...others.map((f) => option(f, f.category ?? 'All fonts'))] : fonts.map((f) => option(f));
  }, [fonts, recent]);
  const pick = (id: string) => {
    onChange(id);
    recentFonts.set((list) => [id, ...list.filter((x) => x !== id)].slice(0, RECENT_FONTS));
  };
  return <Combobox label="Font" {...rest} options={options} rowHeight={32} listWidth={260} searchPlaceholder="Search fonts" empty="No font with that name" onChange={pick} />;
}
