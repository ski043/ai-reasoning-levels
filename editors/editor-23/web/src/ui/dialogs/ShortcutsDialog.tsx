// The keyboard map, searchable.
import { useState } from 'react';
import { SHORTCUTS } from '../../shortcuts.ts';
import { Modal } from '../common/Modal.tsx';
import { closeDialog } from '../uiStore.ts';

const PICTURE = [
  { keys: 'Click', label: 'Select what you see under the pointer' },
  { keys: 'Drag', label: 'Move it; it snaps to the centre, thirds and edges' },
  { keys: 'Corner handles', label: 'Resize' },
  { keys: 'Round handle', label: 'Rotate (snaps every 45°)' },
  { keys: 'Double-click', label: 'Type directly into a title' },
  { keys: 'Arrow keys', label: 'Nudge, with Shift in bigger steps (after clicking the picture)' },
].map((s) => ({ ...s, group: 'On the picture' }));

export function ShortcutsDialog() {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const list = [...SHORTCUTS, ...PICTURE].filter((s) => !q || `${s.label} ${s.keys} ${s.group}`.toLowerCase().includes(q));
  const groups = [...new Set(list.map((s) => s.group))];
  return (
    <Modal title="Keyboard shortcuts" onClose={closeDialog} width={860} className="shortcuts">
      <input data-autofocus autoFocus className="input shortcut-search" placeholder="Search shortcuts" aria-label="Search shortcuts" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="shortcut-columns">
        {groups.map((g) => (
          <section key={g}>
            <h3>{g}</h3>
            <dl>
              {list
                .filter((s) => s.group === g)
                .map((s) => (
                  <div key={s.keys + s.label}>
                    <dt>{s.label}</dt>
                    <dd>
                      <kbd>{s.keys}</kbd>
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
        {!list.length && <p className="empty-note">No shortcut matches “{query}”.</p>}
      </div>
    </Modal>
  );
}
