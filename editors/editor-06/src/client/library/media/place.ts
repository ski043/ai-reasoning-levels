// Files onto the timeline without a dialog: what a double-click, the menu, the keys and the large preview do.
import { ArrowDownToLine, ArrowRightToLine, Layers, ListEnd, type LucideIcon } from 'lucide-react';
import { addToTimeline, playhead, seekTo } from '../../edit/actions';
import { getCommand, type NewCommand } from '../../edit/commands';
import type { AddMedia } from '../../edit/ops';
import { getMedia, getProject, getSelectedItems } from '../../state/store';
import { pointed } from './pointed';
import { partsOf, useMediaState } from './state';

export type Way = NonNullable<AddMedia['mode']>;

/**
 * Puts the marked parts of files, or the whole files, one behind the other. Sounds always go to the playhead.
 * After inserting and overwriting the playhead stands behind them, so the next ones follow.
 */
export function placeFiles(ids: string[], way: Way): boolean {
  if (!ids.length || !addToTimeline(ids, { mode: way, time: playhead(), cut: way === 'insert', parts: partsOf(ids) })) return false;
  const pictures = getSelectedItems().filter((x) => x.kind !== 'audio');
  if ((way === 'insert' || way === 'overwrite') && pictures.length) seekTo(Math.max(...pictures.map((x) => x.end)));
  return true;
}

let onScreen = false;
/** Files that cannot be seen are not meant by any key. */
export const showsFiles = (shown: boolean): void => { onScreen = shown; };

/** The file under the pointer or with the keyboard focus, together with the selected ones if it is one of them; else the selected ones. */
export function chosenFiles(): string[] {
  const at = pointed()?.media.id, selected = useMediaState.getState().selected.filter((id) => getMedia(id));
  if (!onScreen) return [];
  return at && !selected.includes(at) ? [at] : [...selected];
}

export const WAYS: Record<Way, { label: string; key: string; icon: LucideIcon; title: string; words: string }> = {
  append: { label: 'Append', key: 'E', icon: ListEnd, title: 'Append files to the end', words: 'append end add clip source three-point media library' },
  insert: { label: 'Insert', key: 'Shift+I', icon: ArrowRightToLine, title: 'Insert files at the playhead', words: 'insert splice ripple push source three-point media library' },
  overwrite: { label: 'Overwrite', key: 'Shift+O', icon: ArrowDownToLine, title: 'Overwrite with files at the playhead', words: 'overwrite replace overlay source three-point media library' },
  connect: { label: 'On top', key: 'P', icon: Layers, title: 'Put files on top at the playhead', words: 'connect b-roll broll cutaway overlay above picture in picture source three-point media library' },
};

/** The key that does it at present. */
export const keyFor = (way: Way): string | undefined => getCommand(`media-${way}`)?.keys[0];

/** `order`: the files in the order in which they go onto the timeline. */
export const placeCommands = (order: (ids: string[]) => string[]): NewCommand[] => (Object.keys(WAYS) as Way[]).map((way) => ({
  id: `media-${way}`, title: WAYS[way].title, words: WAYS[way].words, group: 'Add', keys: [WAYS[way].key], icon: WAYS[way].icon,
  enabled: () => !!getProject() && chosenFiles().length > 0, run: () => { placeFiles(order(chosenFiles()), way); },
}));
