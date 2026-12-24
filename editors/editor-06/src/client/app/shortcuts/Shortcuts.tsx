import { Printer } from 'lucide-react';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { commands, GROUPS, subscribeCommands, type Command } from '../../edit/commands';
import { chooseKeySet, hasOwnKeys, resetAllKeys, useKeySet } from '../../edit/keymap';
import { KEY_SETS } from '../../edit/key-sets';
import { Button, confirm, cx, Dialog, formatShortcut, isMac, Kbd, Popover, SearchField, Select } from '../../ui';
import { closeDialog, type DialogPartProps } from '../dialog-state';
import { match } from '../palette/fuzzy';
import { plural } from '../words';
import { EditKeys } from './EditKeys';
import { Keyboard, useHeldKeys } from './KeyboardPicture';
import { layerOf, parseKeys, type Mod } from './keyboard';
import css from './Shortcuts.module.css';

/** Every command with its keys, as a picture of the keyboard and as a list where they can be changed. */
export function Shortcuts({ open, onClose }: DialogPartProps) {
  const all = useSyncExternalStore(subscribeCommands, commands), [query, setQuery] = useState(''), [editing, setEditing] = useState<string | null>(null);
  const [pinned, setPinned] = useState<Mod[]>([]), [pointed, setPointed] = useState<string | null>(null), pressed = useHeldKeys(), search = useRef<HTMLInputElement>(null);
  const q = query.trim(), shown = useMemo(() => (q ? all.filter((c) => match(q, c.title, c.group) || c.keys.some((k) => formatShortcut(k).toLowerCase() === q.toLowerCase())) : all), [all, q]);
  const first = all.find((c) => c.id === (editing ?? pointed))?.keys[0];
  const layer = pressed.length || !first ? layerOf(pressed.length ? pressed : pinned) : parseKeys(first).layer;
  const toggle = (m: Mod) => setPinned((now) => (now.includes(m) ? now.filter((x) => x !== m) : [...now, m]));
  return (
    <Dialog
      open={open} onOpenChange={onClose} title="Keyboard shortcuts" size="xl" bare initialFocus={search}
      footerStart={<p className={css.tip}>Hold {isMac ? '⇧, ⌥, ⌃ or ⌘' : 'Shift, Alt or Ctrl'} to see what else the keys do. Click a line to change its keys.</p>}
      footer={<><Button size="l" icon={Printer} onClick={() => window.print()}>Print</Button><Button size="l" onClick={closeDialog}>Close</Button></>}
    >
      <div className={css.sheet}>
        <Keyboard all={all} layer={layer} found={q ? shown : null} pointed={editing ?? pointed} onPoint={setPointed} onMod={toggle} onChoose={setEditing} />
        <div className={css.tools}>
          <SearchField ref={search} className={css.search} value={query} onChange={setQuery} placeholder="Search shortcuts" />
          <KeySet />
        </div>
        <div className={css.list} tabIndex={0} aria-label="All shortcuts" role="region">
          {!shown.length && <p className={css.none}>Nothing found for “{q}”.</p>}
          <div className={css.columns}><Groups list={shown} pointed={editing ?? pointed} onPoint={setPointed} editing={editing} onEdit={setEditing} /></div>
        </div>
      </div>
      {createPortal(<div className={css.print} aria-hidden><h1>Rushes: keyboard shortcuts</h1><Groups list={all.filter((c) => c.keys.length)} /></div>, document.body)}
    </Dialog>
  );
}

/** Which program the keys are like, and the way back after changing some. */
function KeySet() {
  const { set, own } = useKeySet(), { label } = KEY_SETS.find((s) => s.id === set) ?? KEY_SETS[0];
  const reset = async () => {
    if (await confirm({ title: 'Take back your own keys?', detail: `${plural(own, 'command')} ${own === 1 ? 'gets' : 'get'} the keys of the set “${label}” again.`, action: 'Take back' })) resetAllKeys();
  };
  return (
    <div className={css.set}>
      {own > 0 && <Button size="m" variant="quiet" onClick={() => void reset()}>Take back my {plural(own, 'change')}</Button>}
      <span id="key-set">Keys as in</span>
      <Select size="m" width={150} label="Keys as in" value={set} options={KEY_SETS.map((s) => ({ value: s.id, label: s.label }))} onChange={chooseKeySet} />
    </div>
  );
}

/** All ways to press it, without those that look the same. */
const waysOf = (c: Command) => c.keys.filter((k, i) => c.keys.findIndex((x) => formatShortcut(x) === formatShortcut(k)) === i).slice(0, 2);

interface GroupsProps { list: readonly Command[]; pointed?: string | null; onPoint?(id: string | null): void; editing?: string | null; onEdit?(id: string | null): void }

function Groups({ list, onEdit, ...rest }: GroupsProps) {
  return GROUPS.map((group) => {
    const own = list.filter((c) => c.group === group);
    return own.length > 0 && (
      <section key={group} className={css.group}>
        <h3>{group}</h3>
        <ul>{own.map((c) => <li key={c.id}>{onEdit ? <Line command={c} onEdit={onEdit} {...rest} /> : <div className={css.line}><Words command={c} /></div>}</li>)}</ul>
      </section>
    );
  });
}

const Words = ({ command: c }: { command: Command }) => <><span className={css.what}>{c.title}</span><span className={css.keys}>{waysOf(c).map((k) => <Kbd key={k} keys={k} look="keys" />)}</span></>;

function Line({ command: c, pointed, onPoint, editing, onEdit }: Omit<GroupsProps, 'list'> & { command: Command }) {
  const line = (
    <button
      type="button" className={cx(css.line, css.press, pointed === c.id && css.pointed, hasOwnKeys(c.id) && css.own)} aria-label={`${c.title}, ${waysOf(c).map(formatShortcut).join(' or ') || 'no keys'}${hasOwnKeys(c.id) ? ', changed by you' : ''}`}
      onPointerEnter={() => onPoint?.(c.id)} onPointerLeave={() => onPoint?.(null)}
    >
      <Words command={c} />
    </button>
  );
  return <Popover title={`Keys for ${c.title}`} width={280} align="end" focus="first" open={editing === c.id} onOpenChange={(on) => onEdit?.(on ? c.id : null)} trigger={line}><EditKeys command={c} /></Popover>;
}
