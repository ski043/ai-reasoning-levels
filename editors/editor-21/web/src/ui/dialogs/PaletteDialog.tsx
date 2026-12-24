// Type what you want: every command, style, transition and look, found by name.

import { useMemo, useState } from 'react';
import { LOOKS } from '../../../../shared/looks.ts';
import { TITLE_PRESETS } from '../../../../shared/presets.ts';
import { addShape, addTitle, applyLook, applyToAllCuts, applyTransition } from '../../actions.ts';
import { COMMANDS, keyLabel } from '../../commands.ts';
import { useEditor } from '../../state/editor.ts';
import { useUi } from '../../state/ui.ts';
import { TRANSITIONS } from '../library/TransitionsTab.tsx';

interface Entry {
  name: string;
  group: string;
  hint?: string;
  run: () => void;
}

function entries(): Entry[] {
  const tabs = [
    ['media', 'Media library'],
    ['audio', 'Music and sound effects'],
    ['text', 'Titles'],
    ['elements', 'Shapes and stickers'],
    ['transitions', 'Transitions'],
    ['looks', 'Looks'],
    ['captions', 'Captions'],
  ] as const;
  return [
    ...COMMANDS.filter((c) => c.id !== 'palette').map((c) => ({ name: c.label, group: c.group, hint: keyLabel(c.keys[0]!), run: c.run })),
    ...TITLE_PRESETS.map((p) => ({ name: `Title: ${p.name}`, group: 'Text', run: () => addTitle(p.id) })),
    ...TRANSITIONS.map((t) => ({ name: `Transition: ${t.name}`, group: 'Transitions', run: () => applyTransition(t.type) })),
    ...TRANSITIONS.map((t) => ({ name: `Transition on every cut: ${t.name}`, group: 'Transitions', run: () => applyToAllCuts(t.type) })),
    { name: 'Remove all transitions', group: 'Transitions', run: () => applyToAllCuts(null) },
    ...LOOKS.map((l) => ({ name: `Look: ${l.name}`, group: 'Looks', run: () => applyLook(l.id) })),
    { name: 'Remove look', group: 'Looks', run: () => applyLook(null) },
    { name: 'Blur an area (hide a face or number)', group: 'Elements', run: () => addShape('blur') },
    { name: 'Arrow', group: 'Elements', run: () => addShape('arrow') },
    { name: 'Progress bar', group: 'Elements', run: () => addShape('progress') },
    { name: 'Spotlight', group: 'Elements', run: () => addShape('spotlight') },
    { name: 'Remove silences from the selected clip', group: 'Editing', run: () => useUi.getState().open('silence') },
    { name: 'Record a voice-over', group: 'Editing', run: () => useUi.getState().open('record') },
    ...tabs.map(([tab, name]) => ({ name: `Show ${name.toLowerCase()}`, group: 'View', run: () => useEditor.getState().setView({ tab }) })),
  ];
}

export function PaletteDialog() {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const all = useMemo(entries, []);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((e) => words.every((w) => `${e.name} ${e.group}`.toLowerCase().includes(w))).slice(0, 40);
  const close = () => useUi.getState().close();
  const run = (e: Entry | undefined) => {
    if (!e) return;
    close();
    e.run();
  };

  return (
    <div className="veil top" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal palette" role="dialog" aria-modal="true" aria-label="Command search">
        <input
          autoFocus
          placeholder="Search commands, transitions, looks, titles…"
          value={query}
          aria-label="Search commands"
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next = Math.max(0, Math.min(found.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
              setIndex(next);
              document.querySelector(`[data-palette="${next}"]`)?.scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(found[index]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              close();
            }
          }}
        />
        <div className="palette-list">
          {found.map((e, i) => (
            <button key={e.name} data-palette={i} className={i === index ? 'on' : ''} onClick={() => run(e)} onPointerMove={() => setIndex(i)}>
              <span>{e.name}</span>
              <em>{e.group}</em>
              {e.hint && <kbd>{e.hint}</kbd>}
            </button>
          ))}
          {!found.length && <p className="hint pad">Nothing matches.</p>}
        </div>
      </div>
    </div>
  );
}
