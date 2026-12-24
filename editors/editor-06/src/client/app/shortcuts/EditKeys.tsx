import { X } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { commands, type Command } from '../../edit/commands';
import { hasOwnKeys, resetKeys, setKeys } from '../../edit/keymap';
import { isTaken, keysLabel, plainShortcut, shortcutOf } from '../../edit/keys';
import { Button, cx, IconButton, Kbd } from '../../ui';
import css from './EditKeys.module.css';

const same = (a: string, b: string) => plainShortcut(a) === plainShortcut(b);

/** What stands in the way of a key somebody pressed. */
type Trouble = { keys: string; owner: Command } | { keys: string; owner: null } | null;

/** The keys of one command: press new ones, take some away, or go back to those of the set. */
export function EditKeys({ command: c }: { command: Command }) {
  const [trouble, setTrouble] = useState<Trouble>(null), field = useRef<HTMLDivElement>(null);
  const add = (keys: string) => { setKeys(c.id, [keys, ...c.keys.filter((k) => !same(k, keys))]); setTrouble(null); };
  /** The button that was pressed goes away; the next keys are meant for the field again. */
  const settle = (keys?: string) => { if (keys) add(keys); else setTrouble(null); field.current?.focus(); };
  const onKeyDown = (e: KeyboardEvent) => {
    // Tab leaves the field and Escape closes the window, as everywhere.
    if (e.key === 'Tab' || e.key === 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    const keys = e.repeat ? null : shortcutOf(e.nativeEvent);
    if (!keys) return;
    const owner = commands().find((x) => x.id !== c.id && x.keys.some((k) => same(k, keys)));
    if (isTaken(keys)) setTrouble({ keys, owner: null }); else if (owner) setTrouble({ keys, owner }); else add(keys);
  };
  return (
    <div className={css.edit}>
      <h3>{c.title}</h3>
      <div ref={field} className={cx(css.catch, trouble && css.busy)} role="textbox" aria-readonly tabIndex={0} aria-label={`New keys for ${c.title}`} onKeyDown={onKeyDown}>
        {trouble ? <Kbd keys={trouble.keys} look="keys" /> : 'Press the new keys'}
      </div>
      <div role="status">
        {trouble && !trouble.owner && <p>The browser or the computer keeps {keysLabel(trouble.keys)} for itself. Press something else.</p>}
        {trouble?.owner && (
          <>
            <p>{keysLabel(trouble.keys)} is “{trouble.owner.title}” now.</p>
            <div className={css.actions}><Button size="s" onClick={() => settle(trouble.keys)}>Use it here instead</Button><Button size="s" variant="quiet" onClick={() => settle()}>Leave it</Button></div>
          </>
        )}
      </div>
      {c.keys.length > 0 && (
        <ul className={css.now} aria-label="Keys now">
          {c.keys.map((k) => <li key={k}><Kbd keys={k} look="keys" /><IconButton icon={X} size="s" label={`Remove ${keysLabel(k)}`} onClick={() => { setKeys(c.id, c.keys.filter((x) => x !== k)); settle(); }} /></li>)}
        </ul>
      )}
      {hasOwnKeys(c.id) && <Button size="s" variant="quiet" className={css.reset} onClick={() => { resetKeys(c.id); settle(); }}>Back to the keys of the set</Button>}
    </div>
  );
}
