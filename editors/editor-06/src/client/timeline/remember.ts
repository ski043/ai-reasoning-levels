// Where the tracks were in each project: scale and place, so that coming back continues there. Kept in this browser.
import { isEmptyProject } from '../edit/ops';
import { getProject } from '../state/store';
import { PAD, view, type ViewPlace } from './view';

const KEY = 'rushes.views', MOST = 100, PAUSE = 400;
/** The project the view belongs to. While another one is being opened, that is none. */
let owner: string | null = null;
/** Where the tracks were when there was last something on them. */
let place: ViewPlace | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** ms of the last time a project came back to its place. */
let returned = 0;

/** Read every time: other tabs write here too. */
function places(): Record<string, ViewPlace> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, ViewPlace>; } catch { return {}; }
}
function keep(): void {
  clearTimeout(timer);
  timer = undefined;
  if (!owner || !place) return;
  const { [owner]: _, ...others } = places();
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(others).slice(1 - MOST), [owner, place]]))); } catch { /* full or blocked: next time the whole video is shown */ }
}
function note(): void {
  const p = getProject();
  if (!p || p.id !== owner || isEmptyProject(p)) return;
  place = { zoom: view.pps, t: (view.left - PAD) / view.pps, top: view.top };
  timer ??= setTimeout(keep, PAUSE);
}

/** From now on the view belongs to this project. */
export function ownView(id: string): void {
  owner = id;
  note();
}
/** Another project is about to be shown. */
export function leaveView(): void {
  if (timer) keep();
  owner = place = null;
}
/** Goes back to where the tracks were, also after everything was deleted and brought back. False when that is not known. */
export function returnToView(id: string): boolean {
  const back = id === owner ? place : places()[id];
  if (!back || ![back.zoom, back.t, back.top].every(Number.isFinite)) return false;
  view.show(back);
  returned = performance.now();
  return true;
}
/** The playhead comes back to its own place at the same moment. That does not move the tracks. */
export const hasJustReturned = (): boolean => { const now = performance.now() - returned < 1000; returned = 0; return now; };

export function watchView(): () => void {
  const off = new AbortController(), stops = [view.onScroll(note), view.onZoom(note)];
  window.addEventListener('pagehide', keep, { signal: off.signal });
  return () => { off.abort(); stops.forEach((f) => f()); leaveView(); };
}
