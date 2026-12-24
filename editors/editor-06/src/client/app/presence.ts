// Whether the open project is open somewhere else too, in another tab or on another computer.
import { create } from 'zustand';
import { newId } from '../edit/ops';
import { api } from '../state/api';
import { onPresence } from '../state/events';
import { useEditor } from '../state/store';

/** ms; the server forgets a window that has been silent for 90 s */
const BEAT = 20_000;
/** This window, until it is loaded again. */
const HERE = newId();

export const usePresence = create<{ others: number }>()(() => ({ others: 0 }));
const setOthers = (others: number) => { if (usePresence.getState().others !== others) usePresence.setState({ others }); };

let current: string | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

function beat(): void {
  const id = current;
  // Nothing depends on it: without an answer the next beat asks again.
  if (id) api.present(id, HERE).then((others) => { if (id === current) setOthers(others); }, () => {});
}
function follow(id: string | null): void {
  if (id === current) return;
  const left = current;
  current = id;
  setOthers(0);
  clearInterval(timer);
  if (left) api.leave(left, HERE).catch(() => {});
  if (id) { beat(); timer = setInterval(beat, BEAT); }
}
const openId = () => { const s = useEditor.getState(); return s.status === 'ready' && s.project ? s.project.id : null; };

export function watchPresence(): () => void {
  const off = new AbortController(), { signal } = off;
  const stops = [
    onPresence(({ projectId, count }) => { if (projectId === current) setOthers(Math.max(0, count - 1)); }),
    useEditor.subscribe((s, before) => {
      if (s.project?.id !== before.project?.id || s.status !== before.status) follow(openId());
      if (s.connected && !before.connected) beat();
    }),
  ];
  window.addEventListener('pagehide', () => follow(null), { signal });
  window.addEventListener('pageshow', () => follow(openId()), { signal });
  // Timers rest in the background, and so does the connection that brings the news.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) beat(); }, { signal });
  follow(openId());
  return () => { off.abort(); stops.forEach((stop) => stop()); follow(null); };
}
