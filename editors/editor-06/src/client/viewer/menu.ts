// The menu for a right click on the picture.
import { Layers, Layers2, Paintbrush, Type } from 'lucide-react';
import { copyStyle } from '../edit/actions';
import { commandTitle, getCommand } from '../edit/commands';
import { itemName } from '../edit/ops';
import { getMedia, getPrimaryItem, getSelectedItems, select } from '../state/store';
import type { MenuEntry, MenuItem } from '../ui';
import { isPicture, isPlaced } from './arrange';
import { startCrop } from './crop';
import type { Seen } from './seen';
import { startText } from './text';

/** A command as a menu item. */
export function commandItem(id: string, label?: string): MenuItem | null {
  const c = getCommand(id);
  return c ? { label: label ?? commandTitle(c), icon: c.icon, shortcut: c.keys, disabled: !c.enabled(), onSelect: () => c.run() } : null;
}
const nameOf = (x: Seen) => itemName(x.item, getMedia);

/** Remembers how the item looks, for "Paste look", without touching what was copied. */
function copyLook(): void {
  const x = getPrimaryItem();
  if (x) copyStyle(x);
}

/** `hits`: everything at the pointer, front to back. */
export function pictureMenu(hits: Seen[]): MenuEntry[] {
  const chosen = getSelectedItems(), x = getPrimaryItem(), title = x?.kind === 'title', picture = !!x && isPicture(x);
  const others = hits.filter((h) => h.id !== x?.id);
  if (!x || !isPlaced(x)) return [commandItem('play'), 'separator', commandItem('add-title'), commandItem('paste'), 'separator', commandItem('guides'), commandItem('viewer-fit'), commandItem('viewer-100'), commandItem('snapshot'), commandItem('full-screen')];
  return [
    title && chosen.length === 1 && { label: 'Edit text', icon: Type, shortcut: getCommand('edit-text')?.keys, onSelect: () => startText(x.id) },
    picture && chosen.length === 1 && { ...commandItem('crop')!, onSelect: () => startCrop(x.id) },
    picture && commandItem('fit-frame'), picture && commandItem('fill-frame'),
    x.kind !== 'title' && commandItem('flip-sideways'), x.kind !== 'title' && commandItem('flip-upside-down'), commandItem('quarter-turn'), commandItem('reset-placement'),
    'separator',
    x.kind !== 'clip' && { kind: 'sub', label: 'Order', icon: Layers, items: ['bring-front', 'bring-forward', 'send-backward', 'send-back'].map((id) => ({ ...commandItem(id)!, icon: undefined })) },
    others.length > 0 && { kind: 'sub', label: 'Select what is here', icon: Layers2, items: hits.map((h): MenuEntry => ({ label: nameOf(h), detail: h.id === x.id ? 'Selected' : undefined, onSelect: () => select([h.id], { linked: false }) })) },
    'separator',
    commandItem('copy'), commandItem('paste'),
    { label: 'Copy look', icon: Paintbrush, onSelect: copyLook }, commandItem('paste-attributes', 'Paste look'),
    'separator',
    commandItem('duplicate'), commandItem('split'), commandItem('toggle'), { ...commandItem('delete')!, danger: true },
  ];
}
