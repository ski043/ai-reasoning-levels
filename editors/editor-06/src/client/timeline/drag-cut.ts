// Changing the length of a transition at one of its ends.
import { snapTime } from '@shared/timing';
import { setTransition } from '../edit/ops';
import { begin, cancel, end, getProject, selectTransition, update } from '../state/store';
import { clamp } from '../ui';
import { cutsOf, longestAt, type Cut } from './cuts';
import { showBubble } from './marks';
import { runSession } from './session';

export function dragTransition(down: PointerEvent, id: string, side: 'start' | 'end', onClick: () => void): void {
  let cut: Cut, offset = 0;
  runSession(down, {
    cursor: 'ew-resize', scroll: 'none', threshold: 2, click: onClick,
    start(at) {
      cut = cutsOf(getProject()!).find((c) => c.id === id)!;
      offset = at.t - (side === 'start' ? cut.start : cut.end);
      selectTransition(id);
      begin('Change transition length');
    },
    move(at) {
      const { fps } = getProject()!, t = at.t - offset;
      // It stays centred on the cut, so both ends move. From black it only has one that can.
      const wanted = cut.from ? 2 * (side === 'start' ? cut.at - t : t - cut.at) : t - cut.start;
      const duration = snapTime(clamp(wanted, 2 / fps, longestAt(cut)), fps);
      update((p) => setTransition(p, [id], { ...cut.transition!, duration }));
      const now = cutsOf(getProject()!).find((c) => c.id === id)!.transition!.duration;
      showBubble(at, { main: `${now.toFixed(2)} s`, more: `${Math.round(now * fps)} frames` });
    },
    end, cancel,
  });
}
