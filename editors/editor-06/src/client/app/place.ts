// Where the playhead was in each project, so that coming back continues there. In seconds, because the frame rate may change.
import { frameToTime, projectDuration, timeToFrame } from '@shared/timing';
import { player } from '../engine/player';
import { getProject } from '../state/store';

const KEY = 'rushes.playheads', MOST = 100, PAUSE = 400;
/** The project whose playhead the player shows. While another one is being loaded that is none. */
let owner: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Read every time: other tabs write here too. */
function places(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>; } catch { return {}; }
}
function keep(): void {
  clearTimeout(timer);
  timer = undefined;
  const p = getProject();
  if (!owner || p?.id !== owner) return;
  const { [owner]: _, ...others } = places(), time = frameToTime(player.state.frame, p.fps);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(others).slice(-MOST), [owner, time]]))); } catch { /* full or blocked: it starts at the beginning next time */ }
}

/** Before another project is opened. */
export function leavePlace(): void { keep(); owner = null; }
/** Puts the playhead where it was in the project that has just been opened. */
export function returnToPlace(): void {
  const p = getProject();
  if (!p) return;
  player.seek(timeToFrame(Math.min(places()[p.id] ?? 0, projectDuration(p)), p.fps));
  owner = p.id;
}
/** The open project goes on under another id. */
export function movePlace(id: string): void { if (owner) owner = id; }

export function watchPlace(): () => void {
  const off = new AbortController();
  const stop = player.subscribe(({ playing }) => {
    clearTimeout(timer);
    timer = playing ? undefined : setTimeout(keep, PAUSE);
  });
  window.addEventListener('pagehide', keep, { signal: off.signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); }, { signal: off.signal });
  return () => { off.abort(); stop(); clearTimeout(timer); };
}
