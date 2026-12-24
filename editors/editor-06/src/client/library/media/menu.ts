import { Download, Eye, Pencil, Replace, Trash2, X } from 'lucide-react';
import type { Clip, MediaItem, Overlay } from '@shared/types';
import { itemName } from '../../edit/ops';
import { urls } from '../../state/api';
import { getMedia, getPrimaryItem } from '../../state/store';
import type { MenuEntry } from '../../ui';
import { addMedia } from '../add';
import { keyFor, placeFiles, WAYS, type Way } from './place';
import { askToDelete, openPreview, partOf, setPart, startRename } from './state';

/** The selected clip, when the file could take its place. */
function replaceable(m: MediaItem) {
  const x = getPrimaryItem();
  if (!x || x.kind === 'title' || (x.kind === 'overlay' && (x.item as Overlay).kind !== 'media')) return undefined;
  const sound = x.kind === 'audio';
  return (sound ? m.hasAudio : m.type !== 'audio') && (x.item as Clip).mediaId !== m.id ? x : undefined;
}

export function save(ids: string[]): void {
  for (const id of ids) { const a = document.createElement('a'); a.href = urls.mediaFile(id, true); a.download = getMedia(id)?.name ?? ''; a.click(); }
}

/** Everything that can be done with files. */
export function fileMenu(ids: string[]): MenuEntry[] {
  const [first] = ids, m = getMedia(first), one = ids.length === 1;
  if (!m) return [];
  const pictures = ids.some((id) => getMedia(id)?.type !== 'audio'), instead = one ? replaceable(m) : undefined;
  const put = (way: Way, label: string): MenuEntry => ({ label, icon: WAYS[way].icon, shortcut: keyFor(way), onSelect: () => { placeFiles(ids, way); } });
  return [
    put('append', pictures ? 'Append to the end' : 'Add at playhead'),
    pictures && put('insert', 'Insert at playhead'),
    pictures && put('overwrite', 'Overwrite from playhead'),
    pictures && put('connect', 'Put on top at playhead'),
    instead && { label: `Replace ${itemName(instead.item, getMedia)}`, icon: Replace, onSelect: () => { addMedia([first], { mode: 'replace', itemId: instead.id }); } },
    'separator',
    one && { label: 'Preview and details', icon: Eye, onSelect: () => openPreview(first) },
    one && !!partOf(first) && { label: 'Use the whole file', icon: X, onSelect: () => setPart(m, null) },
    one && { label: 'Rename', icon: Pencil, shortcut: 'F2', onSelect: () => startRename(first) },
    { label: one ? 'Download original' : `Download ${ids.length} originals`, icon: Download, onSelect: () => save(ids) },
    'separator',
    { label: one ? 'Delete file' : `Delete ${ids.length} files`, icon: Trash2, shortcut: 'Backspace', danger: true, onSelect: () => void askToDelete(ids) },
  ];
}
