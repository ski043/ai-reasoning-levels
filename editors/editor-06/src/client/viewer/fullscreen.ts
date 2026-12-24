// Watching the video on the whole screen.
import { player } from '../engine/player';
import { applyCrop } from './crop';
import { endPick } from './pick';
import { finishText } from './text';
import { setViewer, viewer } from './view';

/** The whole page goes full screen, not only the viewer, so menus and messages can still be seen. */
export async function toggleFullScreen(): Promise<void> {
  if (viewer().full) { leave(); return; }
  finishText();
  applyCrop();
  endPick();
  setViewer({ full: true, zoom: 'fit', pan: { x: 0, y: 0 } });
  // Where the browser does not allow it, the video fills the window.
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { /* stays in the window */ }
}
function leave(): void {
  setViewer({ full: false });
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

/** Escape and the browser's own controls end it, too. */
export function watchFullScreen(): () => void {
  const off = new AbortController(), { signal } = off;
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && viewer().full) leave(); }, { signal });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !viewer().full || e.defaultPrevented || document.querySelector('[data-ui-layer]:not([data-state="closed"])')) return;
    e.preventDefault();
    e.stopPropagation();
    leave();
  }, { signal, capture: true });
  return () => { off.abort(); if (viewer().full) leave(); };
}

const IDLE = 2500;
/** True once the mouse has rested for a while during playback. */
export function watchIdle(root: HTMLElement, tell: (idle: boolean) => void): () => void {
  const off = new AbortController(), { signal } = off;
  let timer: ReturnType<typeof setTimeout> | undefined, at = '';
  const awake = () => {
    tell(false);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const busy = !player.state.playing || !!root.querySelector('[data-bar]:hover') || !!document.querySelector('[data-ui-layer]:not([data-state="closed"])');
      if (busy) awake(); else tell(true);
    }, IDLE);
  };
  // Browsers report a move when something changes below a resting pointer.
  root.addEventListener('pointermove', (e) => { const now = `${e.screenX},${e.screenY}`; if (now !== at) { at = now; awake(); } }, { signal });
  for (const type of ['pointerdown', 'keydown', 'focusin'] as const) window.addEventListener(type, awake, { signal, capture: true });
  const stop = player.subscribe((s) => { if (!s.playing) awake(); });
  awake();
  return () => { off.abort(); clearTimeout(timer); stop(); };
}
