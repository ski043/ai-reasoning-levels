// A click on a title style: the title is there, and the next thing people do is write.
import type { Title } from '@shared/types';
import { playhead } from '../../edit/actions';
import { findItem, isTrackLocked } from '../../edit/ops';
import { getProject } from '../../state/store';
import { writeNewTitle, type NewTitle } from '../../viewer/text';
import { findTitleStyle, wholeStyle } from '../catalogue/title-styles';

/** The title that was added last from here, and the words it came with. */
let fresh: (NewTitle & { text: string }) | null = null;

/** Nobody has written in it yet and it can be seen: whoever chooses another style then wants to see that one instead. */
function unwritten(): NewTitle | undefined {
  const p = getProject(), x = fresh && p ? findItem(p, fresh.id) : undefined, now = playhead();
  return fresh && p && x && (x.item as Title).text === fresh.text && x.start <= now && x.end > now && !isTrackLocked(p, x.track) ? fresh : undefined;
}

/** Adds a title in this style and starts writing in it, with its words marked. */
export function writeInStyle(id: string): void {
  const preset = findTitleStyle(id), p = getProject();
  if (!preset || !p) return;
  const title = writeNewTitle({ ...wholeStyle(preset, p), text: preset.text }, `Add title ${preset.name}`, unwritten());
  fresh = title && { ...title, text: preset.text };
}
