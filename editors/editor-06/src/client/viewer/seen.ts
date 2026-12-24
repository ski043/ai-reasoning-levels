// What is in the picture at a frame, and where.
import { itemBox, layoutTitle, measureContext, type RenderEnv, type TitleLayout } from '@shared/render';
import { compileProject, frameToTime, projectFrames, sceneAt, type ActiveItem } from '@shared/timing';
import type { Clip, Overlay, Project, Title } from '@shared/types';
import { findItem, isTrackLocked, type Kind } from '../edit/ops';
import { createBrowserEnv } from '../engine/browser-env';
import { player } from '../engine/player';
import { shownProject } from '../engine/whole';
import { getProject, mediaLookup, useEditor } from '../state/store';
import { contains, type Box, type Point } from './geometry';

export interface Seen {
  id: string;
  kind: Exclude<Kind, 'audio'>;
  item: Clip | Overlay | Title;
  track: string;
  /** Seconds since the item's start. */
  local: number;
  box: Box;
  locked: boolean;
}

/** Only measures text; nothing is ever drawn with it. */
let env: RenderEnv | null = null;
const measuring = () => (env ??= createBrowserEnv({ media: mediaLookup, picture: () => null }));
export const measure = (): CanvasRenderingContext2D => measureContext(measuring());

export const layoutOf = (t: Title, p: Pick<Project, 'width' | 'height'>): TitleLayout => layoutTitle(t, p, measure());
const boxAt = (p: Project, item: Clip | Overlay | Title, local: number): Box | null => itemBox(compileProject(p), item, local, measuring());

const isAdjust = (x: Seen) => x.kind === 'overlay' && (x.item as Overlay).kind === 'adjust';

/** From front to back. Inside a transition both clips are there. `shown` is the project as the player draws it. */
function seenAt(p: Project, shown: Project, frame: number): Seen[] {
  const scene = sceneAt(compileProject(shown), frame, mediaLookup), out: Seen[] = [];
  const add = (a: ActiveItem | null) => {
    const placed = a && findItem(p, a.item.id), box = a && boxAt(shown, a.item, a.local);
    if (placed && box && placed.kind !== 'audio') out.push({ id: placed.id, kind: placed.kind, item: placed.item as Seen['item'], track: placed.track, local: a.local, box, locked: isTrackLocked(p, placed.track) });
  };
  for (const u of [...scene.upper].reverse()) add(u.active);
  if (scene.main.type === 'clip') add(scene.main.clip);
  if (scene.main.type === 'transition') { add(scene.main.to); add(scene.main.from); }
  return out;
}
/** The frame on screen. At the very end the playhead stands behind the last frame, which stays visible. */
export const shownFrame = (p: Project): number => Math.max(0, Math.min(player.state.frame, projectFrames(p) - 1));

let last: { project: Project; shown: Project; frame: number; media: unknown; seen: Seen[] } | null = null;
/** What is in the picture right now. */
export function seenNow(): Seen[] {
  const project = getProject(), { media } = useEditor.getState();
  if (!project) return [];
  const frame = shownFrame(project), shown = player.state.playing ? project : shownProject(project);
  if (last?.project !== project || last.shown !== shown || last.frame !== frame || last.media !== media) last = { project, shown, frame, media, seen: seenAt(project, shown, frame) };
  return last.seen;
}

/** Small and thin things can still be hit when this many project pixels are given as `reach`. */
export function hitsAt(seen: Seen[], at: Point, reach: number): Seen[] {
  return seen.filter((x) => !x.locked && !isAdjust(x) && contains(x.box, at, Math.max(0, reach - Math.min(x.box.w, x.box.h) / 2)));
}

export function selectedNow(seen: Seen[] = seenNow()): Seen[] {
  const { ids } = useEditor.getState().selection;
  return seen.filter((x) => !x.locked && ids.includes(x.id));
}
/** The item the handles belong to. */
export function primaryNow(seen: Seen[] = seenNow()): Seen | null {
  const { primary } = useEditor.getState().selection;
  return seen.find((x) => !x.locked && x.id === primary) ?? null;
}

export const isMediaItem = (x: Seen): boolean => x.kind === 'clip' || (x.kind === 'overlay' && (x.item as Overlay).kind === 'media');
/** Has a width and a height of its own. */
export const isSized = (x: Seen): boolean => x.kind === 'overlay' && ['shape', 'blur'].includes((x.item as Overlay).kind);
export const timeNow = (): number => { const p = getProject(); return p ? frameToTime(shownFrame(p), p.fps) : 0; };

/** Boxes around titles are only right with their fonts. */
export const forgetSeen = (): void => { last = null; };
