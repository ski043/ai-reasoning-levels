// A command for buttons and menu items: `const split = useCommand('split')`.
import { useMemo, useSyncExternalStore } from 'react';
import type { LucideIcon } from 'lucide-react';
import { player } from '../engine/player';
import { useEditor } from '../state/store';
import { commandTitle, getCommand, runCommand, subscribeCommands } from './commands';
import { keysLabel } from './keys';

export interface CommandView {
  /** For the present state: "Undo split". */
  title: string;
  /** The shortcuts as written in the command, for `keys` of buttons, tooltips and menus. */
  keys: string[];
  /** "⌘Z", empty without a shortcut. */
  shortcut: string;
  icon: LucideIcon | undefined;
  enabled: boolean;
  checked: boolean;
  run(): void;
}

function subscribe(fn: () => void): () => void {
  const off = [useEditor.subscribe(fn), player.subscribe(fn), subscribeCommands(fn)];
  return () => off.forEach((f) => f());
}
/** Whatever can change about a command, as text, so that nothing is drawn again without a reason. */
const look = (id: string) => { const c = getCommand(id); return c ? `${+c.enabled()}${+!!c.checked?.()}${c.keys.join(' ')}\n${commandTitle(c)}` : ''; };

/** The command as it is right now; a button for it stays up to date by itself. */
export function useCommand(id: string): CommandView {
  const now = useSyncExternalStore(subscribe, () => look(id));
  return useMemo(() => {
    const c = getCommand(id);
    return { title: now.slice(now.indexOf('\n') + 1), keys: c?.keys ?? [], shortcut: keysLabel(c?.keys ?? []), icon: c?.icon, enabled: now[0] === '1', checked: now[1] === '1', run: () => { runCommand(id); } };
  }, [id, now]);
}
