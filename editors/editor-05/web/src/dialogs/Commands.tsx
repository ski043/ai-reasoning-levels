import { useEffect, useMemo, useRef, useState } from 'react';
import { Blend, Command as CommandIcon, Palette, Sparkles, Type } from 'lucide-react';
import { EFFECTS } from '../../../shared/render/shaders/effects.ts';
import { LOOKS } from '../../../shared/render/looks.ts';
import { TRANSITIONS } from '../../../shared/render/shaders/transitions.ts';
import { cx, isMac } from '../lib/util.ts';
import { DESIGNS } from '../panels/designs.ts';
import { addDesign, applyEffect, applyLook, applyTransition } from '../state/actions.ts';
import { canRun, COMMANDS, showKeys, type CommandGroup } from '../state/commands.ts';
import { closeDialog, store } from '../state/editor.ts';
import { SearchField, Sheet } from '../ui/kit.tsx';

/** Finds every command, effect, look, transition and title by name, and lists all shortcuts. */

interface Found { id: string; label: string; group: string; also?: string; keys?: string; icon: React.ReactNode; off?: boolean; run: () => void }

const everything = (): Found[] => {
  const s = store.get();
  return [
    ...COMMANDS.filter((c) => c.id !== 'commands').map((c) => ({ id: c.id, label: c.label, group: c.group, also: c.also, keys: showKeys(c.keys?.[0]), icon: <CommandIcon size={14} />, off: !canRun(c, s), run: c.run })),
    ...EFFECTS.map((e) => ({ id: `fx:${e.id}`, label: e.label, group: 'Effect', icon: <Sparkles size={14} />, run: () => applyEffect(e.id) })),
    ...LOOKS.map((l) => ({ id: `look:${l.id}`, label: l.label, group: 'Look', icon: <Palette size={14} />, run: () => applyLook(l.id) })),
    ...TRANSITIONS.map((t) => ({ id: `t:${t.id}`, label: t.label, group: 'Transition', icon: <Blend size={14} />, run: () => applyTransition(t.id) })),
    ...DESIGNS.map((d) => ({ id: `d:${d.id}`, label: d.label, group: 'Title', icon: <Type size={14} />, run: () => { addDesign(d); } })),
  ];
};

/** Higher is better, 0 means it does not fit. Every word must be found. */
function fit(entry: Found, words: string[]): number {
  const label = entry.label.toLowerCase();
  const all = `${label} ${entry.group.toLowerCase()}`;
  let score = 0;
  for (const w of words) {
    const at = all.indexOf(w);
    if (at < 0 && ` ${entry.also ?? ''}`.includes(` ${w}`)) { score += 2; continue; }
    if (at < 0) return 0;
    score += at === 0 ? 8 : all[at - 1] === ' ' ? 5 : 1;
  }
  return score + (entry.off ? 0 : 2) + 6 / label.length;
}

const lately: string[] = (() => { try { return JSON.parse(localStorage.getItem('kerf:lately') ?? '[]') as string[]; } catch { return []; } })();
const remember = (id: string): void => {
  lately.splice(0, lately.length, ...[id, ...lately.filter((x) => x !== id)].slice(0, 8));
  try { localStorage.setItem('kerf:lately', JSON.stringify(lately)); } catch { /* private window */ }
};

export function CommandSheet() {
  const [find, setFind] = useState('');
  const [at, setAt] = useState(0);
  const all = useMemo(everything, []);
  const list = useRef<HTMLDivElement>(null);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    if (words.length === 0) return [...lately.flatMap((id) => all.filter((x) => x.id === id)), ...all.filter((x) => !lately.includes(x.id) && x.icon && !x.id.includes(':'))].slice(0, 60);
    return all.map((x) => ({ x, score: fit(x, words) })).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 60).map((r) => r.x);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [find, all]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at, shown]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); closeDialog(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const use = (entry: Found | undefined) => {
    if (!entry || entry.off) return;
    closeDialog();
    remember(entry.id);
    // The window has to be gone first, because some commands open one themselves.
    setTimeout(entry.run, 0);
  };
  return (
    <div className="veil top" onPointerDown={(e) => { if (e.target === e.currentTarget) closeDialog(); }}>
      {/* The field keeps the keys, wherever somebody clicks. */}
      <div className="sheet palette" role="dialog" aria-modal="true" aria-label="Find a command" onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }}>
        <input autoFocus value={find} placeholder="Find a command, effect, look, title…" role="combobox" aria-expanded aria-controls="found" aria-activedescendant={shown[at] ? `found-${at}` : undefined}
          onChange={(e) => { setFind(e.target.value); setAt(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); use(shown[at]); }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length)); }
          }} />
        <div ref={list} id="found" className="scroll" role="listbox" aria-label="Results">
          {shown.map((x, i) => (
            <button key={x.id} id={`found-${i}`} type="button" role="option" tabIndex={-1} aria-selected={i === at} aria-disabled={x.off} className={cx(x.off && 'off')} onPointerMove={() => setAt(i)} onClick={() => use(x)}>
              {x.icon}<span className="grow cutoff">{x.label}</span><em>{x.group}</em>{x.keys && <kbd>{x.keys}</kbd>}
            </button>
          ))}
          {shown.length === 0 && <div className="empty">Nothing with this name.</div>}
        </div>
      </div>
    </div>
  );
}

const GROUPS: readonly CommandGroup[] = ['Play', 'Cut', 'Edit', 'Clip', 'Add', 'Timeline', 'Project'];
/** What the pointer can do. It is not in the list of commands. */
const POINTER: readonly [string, string][] = [
  [isMac ? '⌥ drag' : 'Alt drag', 'Copy a clip'], [isMac ? '⌥ drop' : 'Alt drop', 'Replace the file of a clip'], [isMac ? '⌘ drag' : 'Ctrl drag', 'Move without snapping'], ['⇧ click', 'Select several'],
  [isMac ? '⌘ scroll' : 'Ctrl scroll', 'Zoom the timeline'], ['Double-click', 'Edit a title'], ['Trim tool', 'Roll a cut, slip a clip'],
];

/** Keys that only mean something in a scene with several cameras. */
const CAMERAS: readonly [string, string][] = [['1 – 9', 'Cut to another camera of the scene'], [`${isMac ? '⌥' : 'Alt+'}1 – 9`, 'Show another camera for the whole part']];

export function ShortcutSheet() {
  const [find, setFind] = useState('');
  const f = find.trim().toLowerCase();
  const fits = (label: string, keys: string) => !f || label.toLowerCase().includes(f) || keys.toLowerCase() === f;
  return (
    <Sheet title="Keyboard shortcuts" width={980} className="shortcuts" onClose={closeDialog} extra={<div style={{ width: 220 }}><SearchField value={find} onChange={setFind} placeholder="Search shortcuts" /></div>}>
      <div className="keygrid">
        {GROUPS.map((g) => {
          const mine = COMMANDS.filter((c) => c.group === g && c.keys && c.keys.some((k) => fits(c.label, showKeys(k)!)));
          const more = g === 'Cut' ? CAMERAS.filter(([keys, what]) => fits(what, keys)) : [];
          return mine.length + more.length > 0 && (
            <section key={g}><h4>{g}</h4><dl>{mine.map((c) => <div key={c.id}><dt>{c.label}</dt><dd>{c.keys!.slice(0, 2).map((k) => <kbd key={k}>{showKeys(k)}</kbd>)}</dd></div>)}{more.map(([keys, what]) => <div key={keys}><dt>{what}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl></section>
          );
        })}
        {!f && <section><h4>Pointer</h4><dl>{POINTER.map(([keys, what]) => <div key={keys}><dt>{what}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl></section>}
      </div>
    </Sheet>
  );
}
