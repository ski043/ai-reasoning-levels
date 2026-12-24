// Whoever adds, moves or restyles something wants to see it, also while the playhead stands in its entrance, where it
// would be half or not at all visible. So the paused picture shows these items as they are once they have arrived.
// The project knows nothing of it; playing, stepping and selecting something else bring the real picture back.
import { findItem, setProps, type ItemPatch } from '../edit/ops';
import type { EditorState } from '../state/store';
import type { AnyItem, Project, Title } from '@shared/types';

type Loose = Record<string, unknown>;
const ENTRANCES = ['animIn', 'animOut', 'fadeIn', 'fadeOut'] as const;
/** Whoever changes these wants to see just what an entrance looks like at this moment, or works in the timeline. */
const TIMES = new Set<string>([...ENTRANCES, 'highlight', 'start', 'end', 'in', 'out', 'speed', 'speedCurve', 'track']);

interface Whole { ids: readonly string[]; /** Loops stand still as well, for writing. */ still: boolean }
let whole: Whole | null = null;

const isEqual = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const sameIds = (a: readonly string[], b: readonly string[]) => a === b || (a.length === b.length && a.every((id, i) => id === b[i]));

/** What was done to an item: `work` on how it looks or where it is, `time`, or nothing. */
function changeOf(was: AnyItem | undefined, now: AnyItem | undefined): 'work' | 'time' | null {
  if (!now || was === now) return null;
  if (!was) return 'work';
  const a = was as unknown as Loose, b = now as unknown as Loose, changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !isEqual(a[k], b[k]));
  return !changed.length ? null : changed.some((k) => TIMES.has(k)) ? 'time' : 'work';
}

/** Follows the store. Returns true when the picture has to be drawn again although the project is the same. */
export function followWork(s: EditorState, before: EditorState, paused: boolean): boolean {
  const kept = whole;
  if (!sameIds(s.selection.ids, before.selection.ids) || s.project?.id !== before.project?.id) whole = null;
  const p = s.project, old = before.project;
  if (p && old && p !== old && p.id === old.id && paused) {
    const changes = s.selection.ids.map((id) => [id, changeOf(findItem(old, id)?.item, findItem(p, id)?.item)] as const);
    const work = changes.filter(([, c]) => c === 'work').map(([id]) => id), time = new Set(changes.filter(([, c]) => c === 'time').map(([id]) => id));
    if (work.length || time.size) setWhole({ ids: [...new Set([...(whole?.ids ?? []), ...work])].filter((id) => !time.has(id)), still: whole?.still ?? false });
  }
  return kept !== whole;
}

function setWhole(next: Whole | null): boolean {
  const now = next?.ids.length ? next : null;
  if (now === whole || (now && whole && now.still === whole.still && sameIds(now.ids, whole.ids))) return false;
  whole = now;
  return true;
}
/** From now on these are shown whole. Returns true when that is news. */
export const showWhole = (ids: readonly string[], still = false): boolean => setWhole({ ids, still });
export const forgetWhole = (): boolean => setWhole(null);

const arrived = (item: AnyItem, still: boolean): ItemPatch => ({
  ...Object.fromEntries([...ENTRANCES, ...(still ? ['animLoop'] : [])].filter((k) => (item as unknown as Loose)[k] !== undefined).map((k) => [k, undefined])),
  ...((item as Title).highlight?.mode === 'reveal' ? { highlight: undefined } : {}),
});

let last: { from: Project; whole: Whole; to: Project } | null = null;
/** The project as the paused picture shows it. The same object when there is no difference. */
export function shownProject(p: Project): Project {
  if (!whole) return p;
  if (last?.from !== p || last.whole !== whole) {
    const { still } = whole, ids = whole.ids.filter((id) => { const x = findItem(p, id); return !!x && x.kind !== 'audio' && Object.keys(arrived(x.item, still)).length > 0; });
    last = { from: p, whole, to: ids.length ? setProps(p, ids, (item) => arrived(item, still)) : p };
  }
  return last.to;
}
