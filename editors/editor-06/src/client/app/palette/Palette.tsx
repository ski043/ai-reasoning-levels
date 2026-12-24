import { Check, CornerDownLeft, Search } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cx, Kbd, stored } from '../../ui';
import { RememberFocus, useFocusReturn } from '../../ui/lib/focus';
import type { DialogPartProps } from '../dialog-state';
import type { Entry } from './entry';
import { collect, otherProjects, overview, search, type Found } from './entries';
import css from './Palette.module.css';

/** Ids of what was used last, newest first. */
const recent = stored<string[]>('palette.recent', []);
const KEEP = 12;
/** Markers, titles, files and tracks come and go; only what stays is worth remembering. */
const PASSING = new Set(['Markers', 'Titles', 'Captions', 'Add to the timeline', 'Open project', 'Track']);
const isLasting = (e: Entry) => !PASSING.has(e.group) && e.id !== 'go-to-time';

/** Finds everything the editor can do, and places in the video. */
export function Palette({ open, onClose }: DialogPartProps) {
  const [query, setQuery] = useState(''), [at, setAt] = useState(0), [others, setOthers] = useState<Entry[]>([]);
  const [own] = useState(collect), used = useState(recent.get)[0];
  const back = useFocusReturn(), list = useRef<HTMLDivElement>(null);
  useEffect(() => { let on = true; void otherProjects().then((x) => { if (on) setOthers(x); }); return () => { on = false; }; }, []);
  const found = useMemo(() => (query.trim() ? search([...own, ...others], query, used) : overview(own, used)), [query, own, others, used]);
  const active = Math.min(at, found.length - 1);

  const choose = (e: Found | undefined) => {
    if (!e || e.disabled) return;
    if (isLasting(e)) recent.set((ids) => [e.id, ...ids.filter((id) => id !== e.id)].slice(0, KEEP));
    onClose();
    e.run();
  };
  const move = (to: number) => {
    const next = Math.max(0, Math.min(found.length - 1, to));
    setAt(next);
    list.current?.querySelector(`[data-at="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const page = 8, moves: Record<string, number> = { ArrowDown: active === found.length - 1 ? 0 : active + 1, ArrowUp: active === 0 ? found.length - 1 : active - 1, PageDown: active + page, PageUp: active - page };
    if (e.key in moves) { e.preventDefault(); move(moves[e.key]); }
    if (e.key === 'Enter') { e.preventDefault(); choose(found[active]); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); onClose(); }
  };
  return (
    <D.Root open={open} onOpenChange={onClose}>
      <D.Portal>
        <D.Overlay className={css.scrim} />
        <D.Content ref={back.layerRef} className={css.palette} aria-describedby={undefined} onKeyDown={onKeyDown} onCloseAutoFocus={back.onCloseAutoFocus}>
          <RememberFocus back={back} />
          <D.Title className={css.spoken}>Search commands</D.Title>
          <div className={css.head}>
            <Search size={16} aria-hidden />
            <input
              autoFocus
              value={query}
              placeholder="What do you want to do? Or type a time, like 1:20"
              role="combobox"
              aria-label="Search commands, effects, settings and files"
              aria-expanded
              aria-controls="palette-list"
              aria-activedescendant={found[active] ? `palette-${active}` : undefined}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => { setQuery(e.target.value); setAt(0); list.current?.scrollTo(0, 0); }}
            />
          </div>
          <div ref={list} id="palette-list" className={css.list} role="listbox" aria-label="Results">
            {found.map((e, i) => (
              <Fragment key={e.id}>
                {!query.trim() && e.group !== found[i - 1]?.group && <div className={css.group} role="presentation">{e.group}</div>}
                <Line entry={e} at={i} active={i === active} searching={!!query.trim()} onHover={() => setAt(i)} onChoose={() => choose(e)} />
              </Fragment>
            ))}
            {!found.length && <p className={css.none}>Nothing found for “{query.trim()}”. Try another word, for example cut, volume or blur.</p>}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function Line({ entry: e, at, active, searching, onHover, onChoose }: { entry: Found; at: number; active: boolean; searching: boolean; onHover(): void; onChoose(): void }) {
  return (
    <div
      id={`palette-${at}`}
      data-at={at}
      role="option"
      aria-selected={active}
      aria-disabled={e.disabled || undefined}
      className={cx(css.line, active && css.active, e.disabled && css.off)}
      onPointerMove={active ? undefined : onHover}
      onMouseDown={(x) => x.preventDefault()}
      onClick={onChoose}
    >
      <span className={css.icon}>{e.icon && <e.icon size={16} aria-hidden />}</span>
      <span className={css.label}><Marked text={e.label} marks={e.marks} /></span>
      {e.checked && <Check size={14} className={css.check} aria-label="On" />}
      {(e.detail || (e.disabled && e.needs) || searching) && <span className={css.detail}>{(e.disabled ? e.needs ?? 'Not possible right now' : e.detail ?? e.group)}</span>}
      {e.keys ? <Kbd keys={e.keys} className={css.keys} /> : <span className={css.keys}>{active && !e.disabled && <CornerDownLeft size={14} aria-hidden />}</span>}
    </div>
  );
}

/** The found letters stand out. */
function Marked({ text, marks }: { text: string; marks: number[] }) {
  if (!marks.length) return text;
  const hit = new Set(marks), out: ReactNode[] = [];
  for (let i = 0; i < text.length;) {
    const from = i, on = hit.has(i);
    while (i < text.length && hit.has(i) === on) i++;
    out.push(on ? <b key={from}>{text.slice(from, i)}</b> : text.slice(from, i));
  }
  return out;
}
