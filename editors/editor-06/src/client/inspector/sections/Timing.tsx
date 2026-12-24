// When something starts and how long it lasts.
import { frameToTime, timeToFrame } from '@shared/timing';
import type { AnyItem } from '@shared/types';
import { findItem, itemDuration, moveItems, trimEnd } from '../../edit/ops';
import { commit, useEditor } from '../../state/store';
import { Row, Section, TimecodeField } from '../../ui';
import { MIXED, useScope, useShared } from '../model/shared';
import { LengthMatch } from '../sound/Length';

const start = (item: AnyItem) => item.start;

/** `movable`: clips of the main track are not, they stand behind one another. `music`: offers to end with the video. `runs`: has a speed, which stays. */
export function TimingPart({ movable, music, runs }: { movable: boolean; music: boolean; runs: boolean }) {
  const { ids } = useScope(), fps = useEditor((s) => s.project?.fps ?? 30), begins = useShared(start), length = useShared(itemDuration);
  const list = [...ids], single = ids.length === 1;
  const move = (frame: number) => { commit('Move', (p, ctx) => moveItems(p, ctx, { ids: list, time: frameToTime(frame, fps) }).project); };
  const last = (frames: number) => {
    const wanted = frameToTime(Math.max(1, frames), fps);
    commit('Change length', (p, ctx) => ids.reduce((q, id) => { const x = findItem(q, id); return x ? trimEnd(q, ctx, id, x.start + wanted) : q; }, p));
  };
  return (
    <Section id="inspector.timing" title="Timing">
      {single && movable && begins !== MIXED && <Row label="Start"><TimecodeField size="s" frame={timeToFrame(begins, fps)} fps={fps} onCommit={move} /></Row>}
      <Row label="Length" hint={runs ? 'Cuts off the end or brings it back. The speed stays the same.' : undefined}><TimecodeField size="s" frame={length === MIXED ? null : timeToFrame(length, fps)} fps={fps} onCommit={last} /></Row>
      {single && movable && begins !== MIXED && length !== MIXED && (
        <Row label="End"><TimecodeField size="s" frame={timeToFrame(begins + length, fps)} fps={fps} onCommit={(f) => last(f - timeToFrame(begins, fps))} /></Row>
      )}
      {music && <LengthMatch />}
    </Section>
  );
}

