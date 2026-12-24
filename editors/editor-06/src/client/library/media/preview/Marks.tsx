import { ArrowLeftToLine, ArrowRightToLine, Play, X } from 'lucide-react';
import type { MediaItem } from '@shared/types';
import { Button, IconButton, TimecodeField, Tooltip } from '../../../ui';
import { frameCount, rateOf } from '../frames';
import { framesOf, markPart, setPart, type Part } from '../state';
import type { Position } from './position';
import css from './FilePreview.module.css';

/** Which part of the file is wanted, in numbers that can be typed. The last frame belongs to it. */
export function Marks({ media: m, part, position }: { media: MediaItem; part: Part | undefined; position: Position }) {
  const fps = rateOf(m), { first, last } = framesOf(m, part), end = frameCount(m) - 1;
  const mark = (side: 'in' | 'out', frame: number) => { const at = Math.min(end, Math.max(0, frame)); markPart(m, side, at); position.go(at); };
  return (
    <div className={css.marks} role="group" aria-label="Part to use">
      <div className={css.mark}>
        <Tooltip label="Start with the frame that is shown" shortcut="I"><Button size="s" icon={ArrowRightToLine} onClick={() => mark('in', position.read())}>Set in</Button></Tooltip>
        <TimecodeField size="s" label="In" frame={first} fps={fps} max={end} onCommit={(f) => mark('in', f)} />
      </div>
      <div className={css.mark}>
        <Tooltip label="End with the frame that is shown" shortcut="O"><Button size="s" icon={ArrowLeftToLine} onClick={() => mark('out', position.read())}>Set out</Button></Tooltip>
        <TimecodeField size="s" label="Out" frame={last} fps={fps} max={end} onCommit={(f) => mark('out', f)} />
      </div>
      <div className={css.mark}>
        <span className={css.name}>Length</span>
        <TimecodeField size="s" label="Length" frame={last - first + 1} fps={fps} max={end - first + 1} onCommit={(n) => { setPart(m, { first, last: first + Math.max(1, n) - 1 }); position.go(first + Math.max(1, n) - 1); }} />
        <IconButton icon={Play} size="s" label="Play only this part" shortcut="Shift+Space" onClick={() => playPart(m, position)} />
      </div>
      <Tooltip label="Forget in and out" shortcut="X"><Button size="s" variant="quiet" icon={X} className={css.whole} disabled={!part} onClick={() => setPart(m, null)}>Use the whole file</Button></Tooltip>
    </div>
  );
}

export function playPart(m: MediaItem, position: Position): void {
  const { first, last } = framesOf(m);
  position.go(first);
  position.playUntil(last);
}
