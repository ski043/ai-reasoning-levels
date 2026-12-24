// Dropping things from the library, or files, onto a place of the picture.
import type { Project } from '@shared/types';
import { playhead, importTo } from '../edit/actions';
import { clipAt, isEmptyProject } from '../edit/ops';
import { applyDrop, currentDrag, describeDrag, readDrag, type DropTarget, type LibraryDrag } from '../library/drag';
import { messageOf } from '../state/api';
import { quiet } from '../state/elsewhere';
import { getMedia, getProject, moment, notify } from '../state/store';
import { filesFromDrop } from '../state/uploads';
import { clamp, type Box, type Point } from './geometry';
import { live, show } from './live';
import { hitsAt, isMediaItem, seenNow } from './seen';
import { surfaceBox } from './surface';
import { pictureRect, toPicture } from './view';

const NEAR = 10;
const stagePoint = (e: DragEvent): Point => { const b = surfaceBox(); return { x: e.clientX - (b?.left ?? 0), y: e.clientY - (b?.top ?? 0) }; };
const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files');

/** The size a dropped file gets, see INSET in library/add.ts. */
function mediaBox(id: string | undefined, at: Point): Box | null {
  const p = getProject(), m = id ? getMedia(id) : undefined;
  if (!p || !m?.width || !m.height) return null;
  const k = Math.min(p.width / m.width, p.height / m.height) * 0.5;
  return { cx: at.x, cy: at.y, w: m.width * k, h: m.height * k, rotation: 0 };
}

const wholeFrame = (p: Project): Box => ({ cx: p.width / 2, cy: p.height / 2, w: p.width, h: p.height, rotation: 0 });

/** `at` is null when it does not matter where in the picture something is dropped. */
interface Plan { target: DropTarget; label: string; box: Box | null; at: Point | null }
/** What a drop at this place would do; null when it makes no sense here. */
function plan(drag: LibraryDrag, stage: Point): Plan | null {
  const p = getProject(), info = describeDrag(drag);
  if (!p || !info) return null;
  const point = toPicture(pictureRect(p), stage), at = { x: clamp(point.x, 0, p.width), y: clamp(point.y, 0, p.height) }, time = playhead();
  const place = { x: at.x / p.width, y: at.y / p.height }, hits = hitsAt(seenNow(), point, NEAR);
  const onto = (x: (typeof hits)[number] | undefined, label: string): Plan => ({ target: x ? { itemId: x.id } : {}, label, box: x?.box ?? null, at });
  // Everything in a template has its place in the picture already.
  if (drag.type === 'template') return { target: { time }, label: `Add ${info.label} at the playhead`, box: null, at: null };
  switch (info.lane) {
    // The first picture belongs on the main track. Everything after it is put on top, where it was dropped.
    case 'clip': return isEmptyProject(p) || !clipAt(p, time) ? { target: { time }, label: `Add ${info.label}`, box: wholeFrame(p), at } : { target: { time, ...place }, label: `Add ${info.label} on top`, box: drag.type === 'media' ? mediaBox(drag.ids[0], at) : null, at };
    case 'sound': return { target: { time }, label: `Add ${info.label} at the playhead`, box: null, at: null };
    case 'upper': {
      const title = drag.type === 'title' && !drag.preset.startsWith('emoji:') ? hits.find((x) => x.kind === 'title') : undefined;
      return title ? onto(title, `Use the style ${info.label}`) : { target: { time, ...place }, label: `Add ${info.label}`, box: null, at };
    }
    case 'cut': return { target: { time }, label: `${info.label} at the nearest cut`, box: null, at: null };
    case 'style': { const x = hits.find((h) => isMediaItem(h) || h.kind === 'overlay'); return x ? onto(x, `Apply ${info.label}`) : null; }
  }
}

export function dragOver(e: DragEvent): void {
  const drag = currentDrag(e), stage = stagePoint(e);
  const p = getProject(), next = drag ? plan(drag, stage) : hasFiles(e) && p ? { label: isEmptyProject(p) ? 'Start the video with these files' : 'Add on top at the playhead', box: isEmptyProject(p) ? wholeFrame(p) : null, at: toPicture(pictureRect(p), stage) } : null;
  if (!next) { if (live.drop) show({ drop: null, readout: null }); if (drag) { e.preventDefault(); e.dataTransfer!.dropEffect = 'none'; } return; }
  e.preventDefault();
  e.dataTransfer!.dropEffect = 'copy';
  show({ drop: { label: next.label, at: next.at, box: next.box }, readout: { text: next.label, at: stage } });
}
export const dragLeave = (): void => { if (live.drop) show({ drop: null, readout: null }); };

export async function drop(e: DragEvent): Promise<void> {
  const drag = readDrag(e), stage = stagePoint(e);
  dragLeave();
  const p = getProject();
  if (!p) return;
  if (drag) {
    e.preventDefault();
    const next = plan(drag, stage);
    if (next) await applyDrop(drag, next.target);
    return;
  }
  if (!hasFiles(e)) return;
  e.preventDefault();
  const first = isEmptyProject(p), time = playhead(), point = toPicture(pictureRect(p), stage), late = moment();
  try {
    const files = await filesFromDrop(e.dataTransfer!), media = await importTo(files, first ? { time: 0 } : undefined, late);
    await quiet();
    if (!first && media.length && getProject()?.id === p.id) await applyDrop({ type: 'media', ids: media.map((m) => m.id) }, { time, x: clamp(point.x / p.width, 0, 1), y: clamp(point.y / p.height, 0, 1), late });
  } catch (x) { notify({ kind: 'error', text: messageOf(x) }); }
}
