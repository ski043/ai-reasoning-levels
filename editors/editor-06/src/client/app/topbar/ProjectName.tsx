import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { setProject } from '../../edit/ops';
import { commit, getProject, undo, useEditor } from '../../state/store';
import { useLeavingPage } from '../../ui';
import css from '../TopBar.module.css';

/** ms without a key after which the name is saved */
const PAUSE = 700;
/** From entering the field to leaving it: the name before, and the key that makes one step of all that is saved meanwhile. */
interface Visit { name: string; key: string }

function rename(name: string, visit: Visit): void {
  if (name === getProject()?.name) return;
  const { history, historyIndex } = useEditor.getState();
  if (name === visit.name && history[historyIndex].coalesce === visit.key) undo();
  else commit('Rename project', (p) => setProject(p, { name }), { coalesce: visit.key, within: Infinity });
}

/** The name of the project, changed right where it stands. It is saved in every pause; Escape brings the old one back. */
export function ProjectName() {
  const name = useEditor((s) => s.project?.name ?? '');
  /** null: nothing was typed yet, so the field shows what the project is called, whoever changes it. */
  const [draft, setDraft] = useState<string | null>(null), wanted = draft?.trim();
  const visit = useRef<Visit>({ name: '', key: '' }), dropped = useRef(false);
  const save = wanted && wanted !== name ? () => rename(wanted, visit.current) : undefined;
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    const pause = setTimeout(() => latest.current?.(), PAUSE);
    return () => clearTimeout(pause);
  }, [draft]);
  useLeavingPage(save);

  const onBlur = () => {
    if (draft !== null && (dropped.current || !wanted)) rename(visit.current.name, visit.current); else save?.();
    dropped.current = false;
    setDraft(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    e.preventDefault();
    dropped.current = e.key === 'Escape';
    e.currentTarget.blur();
  };
  const shown = draft ?? name;
  return (
    <span className={css.name} data-text={shown || 'Untitled'}>
      <input
        size={1}
        aria-label="Project name"
        title={draft === null ? `${name || 'Untitled'}. Click to rename.` : undefined}
        value={shown}
        placeholder="Untitled"
        maxLength={200}
        spellCheck={false}
        autoComplete="off"
        onFocus={(e) => { visit.current = { name, key: `rename-${Date.now()}` }; e.currentTarget.select(); }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    </span>
  );
}
