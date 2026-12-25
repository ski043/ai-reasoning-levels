// Search for any action and run it, from the keyboard.
import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../common/Modal.tsx';
import { loadPref, savePref } from '../prefs.ts';
import { closeDialog } from '../uiStore.ts';
import { commands, score } from './commands.ts';
import type { Command } from './commands.ts';

export function CommandPalette() {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const all = useMemo(commands, []);
  const recent = useMemo(() => loadPref('recentCommands', [] as string[]), []);

  const results = useMemo(() => {
    if (!query.trim()) {
      const used = recent.map((id) => all.find((c) => c.id === id)).filter(Boolean) as Command[];
      return [...used.map((c) => ({ ...c, group: 'Recent' })), ...all.filter((c) => !c.deep && !recent.includes(c.id))];
    }
    return all
      .map((c) => ({ c, s: score(c, query) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 60)
      .map((x) => x.c);
  }, [query, all, recent]);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, results]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    savePref('recentCommands', [c.id, ...recent.filter((id) => id !== c.id)].slice(0, 5));
    closeDialog();
    // let the dialog leave first, so the action sees the editor without it
    setTimeout(() => void c.run(), 0);
  };

  let group = '';
  return (
    <Modal onClose={closeDialog} width={560} className="palette">
      <div className="palette-input">
        <Search size={16} />
        <input
          data-autofocus
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-label="Search actions"
          placeholder="What do you want to do?"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setIndex((i) => Math.min(results.length - 1, i + 1));
            else if (e.key === 'ArrowUp') setIndex((i) => Math.max(0, i - 1));
            else if (e.key === 'Enter') run(results[index]);
            else return;
            e.preventDefault();
          }}
        />
        <kbd>Esc</kbd>
      </div>
      <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {results.map((c, i) => {
          const heading = !query.trim() && c.group !== group ? (group = c.group) : null;
          return (
            <div key={c.id}>
              {heading && <p className="menu-heading">{heading}</p>}
              <button role="option" aria-selected={i === index} tabIndex={-1} onPointerMove={() => setIndex(i)} onClick={() => run(c)}>
                <span>{c.label}</span>
                {query.trim() !== '' && <small>{c.group}</small>}
                {c.keys && <kbd>{c.keys}</kbd>}
              </button>
            </div>
          );
        })}
        {!results.length && <p className="empty-note">No action matches “{query}”.</p>}
      </div>
    </Modal>
  );
}
