import type { Project } from '../../../shared/model/types.ts';
import { entries, entryOf, isLocked, type Entry, type Row } from './model.ts';

/** What lies on a locked track stays as it is, whatever happens around it. */

/** The same item. Its track may have got another number. */
function untouched(old: Entry, now: Entry | undefined): boolean {
  if (!now || now.list !== old.list) return false;
  if (now.item === old.item) return true;
  const plain = (e: Entry): string => JSON.stringify({ ...e.item, lane: 0 });
  return plain(now) === plain(old);
}

/** The first locked track that an edit would change, or null if it touches none of them. */
export function touchedLock(before: Project, after: Project): Row | null {
  if (before === after || !before.tracks) return null;
  for (const row of Object.keys(before.tracks) as Row[]) {
    if (!isLocked(before, row)) continue;
    const mine = entries(before).filter((e) => e.row === row);
    const now = mine.map((e) => entryOf(after, e.id));
    if (mine.some((e, i) => !untouched(e, now[i]))) return row;
    const place = now[0]?.row ?? row;
    if (now.some((e) => e!.row !== place)) return row;
    // Nothing else may be put there either.
    if (isLocked(after, place) && entries(after).filter((e) => e.row === place).length > mine.length) return row;
  }
  return null;
}
