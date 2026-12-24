import { ChevronDown } from 'lucide-react';
import { commandTitle, getCommand, runCommand } from '../../edit/commands';
import { Logo, Menu, type MenuEntry } from '../../ui';
import css from '../TopBar.module.css';

/** A menu line for a command, as it is when the menu opens. */
function line(id: string): MenuEntry {
  const c = getCommand(id);
  return c && { label: commandTitle(c), icon: c.icon, shortcut: c.keys, disabled: !c.enabled(), onSelect: () => { runCommand(id); } };
}
const items = (): MenuEntry[] => [
  line('projects'), line('new-project'), line('duplicate-project'), line('save-as-file'), line('open-file'), 'separator',
  line('import'), line('export'), line('exports'), 'separator',
  line('project-settings'), line('versions'), 'separator',
  line('commands'), line('shortcuts'), line('preferences'), line('storage'), 'separator',
  line('help'), line('about'),
];

export function MainMenu() {
  return (
    <Menu
      items={items}
      trigger={<button type="button" className={css.menu} aria-label="Menu" onMouseDown={(e) => e.preventDefault()}><Logo /><ChevronDown size={12} aria-hidden /></button>}
    />
  );
}
