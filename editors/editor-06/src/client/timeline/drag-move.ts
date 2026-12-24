// Moving items. The project itself shows at every moment what a drop would give; a picture of the item stays with the
// pointer while the place it falls into is somewhere else.
import type { Overlay, Project } from '@shared/types';
import { findItem, findItems, isTrackLocked, moveItems, type Edit, type Placed } from '../edit/ops';
import { begin, cancel, end, getProject, select, update, useEditor } from '../state/store';
import { fitInto, NEAR } from './fit';
import { nounOf } from './facts';
import { steadyIds } from './ids';
import { currentLayout, keepRows, layoutOf, rowAt, rowName, type Layout } from './layout';
import { makeGhost, showBubble, showGhost, showSnap } from './marks';
import { runSession, type Point } from './session';
import { makeSnapper } from './snapping';
import { change, clock } from './text';
import { elementOf } from './elements';
import { view } from './view';

/** Where the pointer wants an item to go, or why it cannot go there. */
export type Aim = { track?: string; newTrack?: boolean } | { no: string };

const NONE: ReadonlySet<string> = new Set();
/** Pixels between the pointer's place and the item's, from which on both are shown. */
const AWAY = 14;
/** Pixels that the pointer may slip off the item's own track onto one where it cannot go, while it moves sideways. */
const SLIPPED = 20;

const isPicture = (x: Pick<Placed, 'kind' | 'item'>) => x.kind === 'clip' || (x.kind === 'overlay' && (x.item as Overlay).kind === 'media');

/** Track for an item under a height in the content. `layout` is the one from before the drag. */
function aimAt(p: Project, x: Pick<Placed, 'kind' | 'item' | 'track'>, layout: Layout, y: number): Aim {
  const own = layout.rows.find((r) => r.key === x.track)!, aim = placeAt(p, x, layout, y);
  return 'no' in aim && y > own.top - SLIPPED && y < own.top + own.height + SLIPPED ? { track: x.track } : aim;
}
function placeAt(p: Project, x: Pick<Placed, 'kind' | 'item' | 'track'>, layout: Layout, y: number): Aim {
  const at = rowAt(layout, y), sound = x.kind === 'audio';
  if (at === 'above') return sound ? { no: 'Sounds go below the main track' } : { track: `v${layout.nextUpper}`, newTrack: true };
  if (at === 'below') return sound ? { track: `a${layout.nextSound}`, newTrack: true } : { no: 'Only sounds go here' };
  if (at.key === x.track) return { track: at.key };
  if (sound !== (at.lane === 'a')) return { no: sound ? 'Sounds go below the main track' : 'Only sounds go here' };
  if (at.lane === 'main' && !isPicture(x)) return { no: 'Only videos and pictures go on the main track' };
  if (isTrackLocked(p, at.key)) return { no: `${rowName(at)} is locked` };
  return { track: at.key };
}

const label = (n: number, x: Placed, copy: boolean) => `${copy ? 'Copy' : 'Move'} ${n === 1 ? nounOf(x.item, x.kind) : `${n} items`}`;

export function dragItems(down: PointerEvent, id: string, onClick: (p: Point) => void): void {
  let p0: Project, lead: Placed, ids: string[], layout: Layout, offset = 0, first: Point, moved: Edit | null = null;
  let snapper = makeSnapper(getProject()!), names = steadyIds(), copying = false;
  const setMode = (copy: boolean) => {
    copying = copy;
    names = steadyIds();
    snapper = makeSnapper(p0, copy ? [] : ids);
    useEditor.setState((s) => (s.gesture ? { gesture: { ...s.gesture, label: label(ids.length, lead, copy) } } : s));
  };
  runSession(down, {
    cursor: 'grabbing',
    scroll: 'both',
    start(at) {
      const s = useEditor.getState();
      if (!s.selection.ids.includes(id)) select([id], { linked: at.alt ? false : undefined });
      p0 = getProject()!;
      lead = findItem(p0, id)!;
      ids = useEditor.getState().selection.ids;
      // In the order in which moveItems returns them.
      ids = findItems(p0, [...new Set([id, ...ids])]).filter((x) => !isTrackLocked(p0, x.track)).sort((a, b) => a.start - b.start).map((x) => x.id);
      layout = layoutOf(p0);
      keepRows(true);
      offset = at.t - lead.start;
      first = at;
      const element = elementOf(id);
      if (element) makeGhost(element, at.x, at.y);
      begin(label(ids.length, lead, false));
      setMode(at.alt);
      view.element?.setAttribute('data-moving', '');
    },
    move(at) {
      if (at.alt !== copying) setMode(at.alt);
      const aim = aimAt(p0, lead, layout, at.row);
      // Where it cannot go, letting go changes nothing. So nothing else moves either.
      if ('no' in aim) {
        showSnap(null);
        update((p) => { moved = { project: p, select: ids }; return p; });
        show(at, at.t - offset, null, aim.no);
        return;
      }
      const place = aim;
      const onMain = (place.track ?? lead.track) === 'main', reorders = onMain && useEditor.getState().ui.magnet;
      // On the main track with the magnet clips go to the nearest cut; everywhere else edges stick to things. Shift keeps the time.
      const raw = at.shift ? lead.start : Math.max(0, at.t - offset), length = lead.end - lead.start;
      if (at.shift) showSnap(null);
      let time = reorders || at.shift ? raw : Math.max(0, snapper.edges(raw, [0, length], at.mod));
      if (!onMain && !place.newTrack) time = fitInto(p0, place.track ?? lead.track, copying ? NONE : new Set(ids), time, length, NEAR / view.pps);
      update((p, ctx) => (moved = names(moveItems(p, ctx, { ids, primary: id, time, ...place, copy: copying }), p)));
      show(at, raw, place.newTrack || onMain ? null : place.track ?? lead.track);
    },
    end() {
      finish();
      end();
      const row = currentLayout()!.rows.find((r) => r.key === findItem(getProject()!, moved?.select[ids.indexOf(id)] ?? id)?.track);
      if (row) view.revealRow(row.top, row.height);
    },
    cancel() { finish(); cancel(); },
    click: onClick,
  });

  /** `wanted`: the time under the pointer. `track`: where it should lie; without room there it goes to another one. */
  function show(at: Point, wanted: number, track: string | null, wrong?: string): void {
    const p = getProject()!, placed = moved && findItems(p, moved.select)[ids.indexOf(id)];
    const row = placed && currentLayout()!.rows.find((r) => r.key === placed.track);
    const away = !!placed && (Math.abs(placed.start - wanted) * view.pps > AWAY || !row || at.row < row.top - 6 || at.row > row.top + row.height + 6);
    showGhost(away ? at : null);
    document.documentElement.style.setProperty('--drag-cursor', wrong ? 'not-allowed' : copying ? 'copy' : 'grabbing');
    if (wrong) showBubble(at, { main: wrong, tone: 'no' });
    else if (placed) {
      const pinned = (placed.item as Overlay).pinned && !copying, elsewhere = track && placed.track !== track;
      showBubble({ x: at.x, y: Math.min(at.y, first.y + 200) }, { main: clock(placed.start), more: copying ? 'copy' : change(placed.start - lead.start), hint: elsewhere ? 'on a free track' : pinned ? 'pinned' : undefined });
    }
  }
  function finish(): void { view.element?.removeAttribute('data-moving'); keepRows(false); }
}
