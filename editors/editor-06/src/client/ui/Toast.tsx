import { CircleCheck, CircleExclamationPoint, Info, TriangleExclamationPoint, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './lib/cx';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { ProgressBar } from './Progress';
import css from './Toast.module.css';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastOptions {
  /** What happened: "Export finished". */
  title: string;
  /** What it means or what to do. */
  detail?: ReactNode;
  tone?: ToastTone;
  /** "Undo", "Show file". Closes the toast. */
  action?: { label: string; onClick(): void };
  /** Shows a bar: 0..1, or null while the length is not known. */
  progress?: number | null;
  /** Milliseconds; Infinity stays until closed. Default 5 s, 10 s for errors, no end while there is a progress bar. */
  duration?: number;
  /** A toast with the same id is replaced instead of added. */
  id?: string;
}

interface Entry extends ToastOptions { id: string; open: boolean; /** Changes with every update, so the time starts again. */ turn: number }

const MOST = 4;
let entries: Entry[] = [];
let count = 0;
const subs = new Set<() => void>();
const put = (next: Entry[]) => {
  entries = next;
  subs.forEach((f) => f());
};

function show(options: ToastOptions): string {
  const id = options.id ?? `toast-${++count}`;
  const old = entries.find((e) => e.id === id && e.open);
  const entry: Entry = { ...options, id, open: true, turn: (old?.turn ?? 0) + 1 };
  const list = old ? entries.map((e) => (e === old ? entry : e)) : [...entries.filter((e) => e.id !== id), entry];
  const surplus = list.filter((e) => e.open).slice(0, -MOST);
  put(list.map((e) => (surplus.includes(e) ? { ...e, open: false } : e)));
  return id;
}

/**
 * A short message in the corner. Callable from anywhere:
 * `toast({ title: 'Clip deleted', action: { label: 'Undo', onClick: undo } })`.
 * Time stands still while the pointer is on the messages, while one has focus and while the window is in the
 * background. The command "Go to the messages" (F8) moves the focus there.
 */
export const toast = Object.assign(show, {
  dismiss(id?: string) { put(entries.map((e) => (id === undefined || e.id === id ? { ...e, open: false } : e))); },
  /** Changes a message that is still there, for example its progress. */
  update(id: string, patch: Partial<ToastOptions>) { put(entries.map((e) => (e.id === id && e.open ? { ...e, ...patch, id, turn: e.turn + (patch.title ? 1 : 0) } : e))); },
});

export const hasMessages = (): boolean => entries.some((e) => e.open);
/** Where the focus was before it went to the messages. */
let cameFrom: Element | null = null;
export function goToMessages(): void {
  const first = document.querySelector<HTMLElement>(`.${css.viewport} button`);
  if (!first) return;
  if (!first.closest(`.${css.viewport}`)!.contains(document.activeElement)) cameFrom = document.activeElement;
  first.focus();
}

const ICONS: Record<ToastTone, LucideIcon> = { info: Info, success: CircleCheck, warning: TriangleExclamationPoint, error: CircleExclamationPoint };

function durationOf(e: Entry): number {
  if (e.duration !== undefined) return e.duration;
  if (e.progress !== undefined) return Infinity;
  return e.tone === 'error' ? 10_000 : 5_000;
}

/** How long a message takes to go away. */
const LEAVING = 120;

/** For layers that close when something outside is pressed: a message is not outside. */
export const keepOpenForMessages = (e: Event & { detail?: { originalEvent?: Event } }): void => {
  const target = e.detail?.originalEvent?.target ?? e.target;
  if (target instanceof Element && target.closest('[data-messages]')) e.preventDefault();
};

/**
 * Part of UIProvider: shows the messages. They are not a layer like dialogs and menus: Escape and presses elsewhere
 * belong to what is open in front of the person.
 */
export function ToastHost() {
  const list = useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, () => entries);
  const region = useRef<HTMLOListElement>(null);
  const [pointed, setPointed] = useState(false), [focused, setFocused] = useState(false), [away, setAway] = useState(false);

  useEffect(() => {
    const off = new AbortController(), { signal } = off;
    window.addEventListener('blur', () => setAway(true), { signal });
    window.addEventListener('focus', () => setAway(false), { signal });
    // A window that is open fetches the focus back when it goes elsewhere. It listens at the document, so what goes to a
    // message ends here.
    const toMessage = (e: FocusEvent) => { if (region.current?.contains((e.type === 'focusin' ? e.target : e.relatedTarget) as Node | null)) e.stopPropagation(); };
    document.body.addEventListener('focusin', toMessage, { signal });
    document.body.addEventListener('focusout', toMessage, { signal });
    return () => off.abort();
  }, []);

  /** Whoever closed a message with the keyboard goes on with the next one, or where the focus was before. */
  const goOn = (gone: HTMLElement | null) => {
    if (!gone?.contains(document.activeElement)) return;
    const next = [...region.current!.querySelectorAll<HTMLElement>('li[data-state="open"]')].find((el) => el !== gone)?.querySelector('button') ?? cameFrom;
    if (next instanceof HTMLElement && next.isConnected) next.focus(); else (document.activeElement as HTMLElement).blur();
  };

  return createPortal(
    <ol
      ref={region} className={css.viewport} role="region" aria-label="Messages" aria-live="polite" data-messages
      onPointerEnter={() => setPointed(true)} onPointerLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
    >
      {list.map((e) => <Message key={`${e.id}/${e.turn}`} entry={e} held={pointed || focused || away} onLeave={goOn} />)}
    </ol>,
    document.body,
  );
}

function Message({ entry: e, held, onLeave }: { entry: Entry; held: boolean; onLeave(el: HTMLElement | null): void }) {
  const box = useRef<HTMLLIElement>(null), left = useRef(durationOf(e));
  const tone = e.tone ?? 'info', Icon = ICONS[tone];
  const close = () => { onLeave(box.current); toast.dismiss(e.id); };

  useEffect(() => {
    if (!e.open || held || left.current === Infinity) return;
    const since = Date.now(), timer = setTimeout(() => toast.dismiss(e.id), left.current);
    return () => { clearTimeout(timer); left.current = Math.max(500, left.current - (Date.now() - since)); };
  }, [e.id, e.open, held]);
  useEffect(() => {
    if (e.open) return;
    const timer = setTimeout(() => put(entries.filter((x) => x.id !== e.id || x.open)), LEAVING);
    return () => clearTimeout(timer);
  }, [e.id, e.open]);

  return (
    <li
      ref={box} className={cx(css.toast, css[tone])} data-state={e.open ? 'open' : 'closed'} role={tone === 'error' || tone === 'warning' ? 'alert' : undefined} aria-atomic
      onKeyDown={(k) => { if (k.key === 'Escape') { k.stopPropagation(); close(); } }}
    >
      <Icon size={16} className={css.icon} aria-hidden />
      <div className={css.words}>
        <div className={css.title}>{e.title}</div>
        {e.detail && <div className={css.detail}>{e.detail}</div>}
        {e.progress !== undefined && <ProgressBar value={e.progress} label={e.title} className={css.progress} />}
      </div>
      {e.action && <Button size="s" className={css.action} onClick={() => { close(); e.action!.onClick(); }}>{e.action.label}</Button>}
      <IconButton icon={X} size="s" label="Close" className={css.close} onClick={close} />
    </li>
  );
}
