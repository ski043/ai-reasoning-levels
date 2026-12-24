// The playhead line. It follows the player without React, and the tracks follow it.
import { frameToTime } from '@shared/timing';
import { player } from '../engine/player';
import { getProject, useEditor } from '../state/store';
import { formatTimecode, stored } from '../ui';
import { heldFrame, isPeeking, keepPeek, onHeld } from './peek';
import { hasJustReturned } from './remember';
import { isDragging } from './session';
import { view } from './view';

/** How the tracks follow while playing: page by page, or steadily under a playhead in the middle. */
export const followMode = stored<'page' | 'smooth'>('timeline.follow-mode', 'page');

/** Connects the elements of the playhead: they are placed with --t in seconds, and --frame is how long a picture lasts. `code` shows the time. */
export function installPlayhead(elements: HTMLElement[], code: HTMLElement): () => void {
  let frame = -1, fps = 0, away = false, wasPlaying = false;
  const draw = () => {
    const p = getProject(), now = heldFrame();
    if (!p || (now === frame && p.fps === fps)) return;
    frame = now;
    fps = p.fps;
    const t = String(frameToTime(now, p.fps)), length = String(frameToTime(1, p.fps));
    for (const el of elements) { el.style.setProperty('--t', t); el.style.setProperty('--frame', length); }
    code.textContent = formatTimecode(now, p.fps);
  };
  const onPlayer = () => {
    const before = frame, { playing } = player.state;
    if (playing) keepPeek();
    draw();
    if (playing && !wasPlaying) away = false;
    wasPlaying = playing;
    if (frame === before || isPeeking() || isDragging()) return;
    const p = getProject()!, t = frameToTime(frame, p.fps);
    if (!playing) { if (!hasJustReturned()) view.reveal(t); return; }
    if (!useEditor.getState().ui.follow) return;
    const x = view.xOf(t), seen = x >= 0 && x <= view.width;
    // Whoever scrolls somewhere else while playing wants to stay there, until the playhead comes by again.
    if (away && !seen) return;
    away = false;
    if (followMode.get() === 'smooth') { if (x > view.width / 2 || x < 0) view.scrollBy(x - view.width / 2); }
    else if (player.state.rate > 0 ? x > view.width - 24 || x < 0 : x < 24 || x > view.width) view.scrollBy(x - view.width * (player.state.rate > 0 ? 0.08 : 0.92));
  };
  draw();
  const off = [
    player.subscribe(onPlayer), onHeld(draw), useEditor.subscribe(draw),
    view.onScroll((byHand) => {
      if (!byHand || !player.state.playing) return;
      const p = getProject(), x = p ? view.xOf(frameToTime(player.state.frame, p.fps)) : 0;
      away = x < 0 || x > view.width;
    }),
  ];
  return () => off.forEach((f) => f());
}
