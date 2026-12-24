// The place in the file that is shown large, counted in frames.
import type { MediaItem } from '@shared/types';
import type { LiveFrame } from '../../../ui';
import { frameAt, frameCount, insideOf, startOf } from '../frames';
import type { Transport } from './transport';

export interface Position extends LiveFrame {
  /** Stops there. */
  go(frame: number): void;
  step(by: number): void;
  toggle(): void;
  /** Plays up to the end of a frame and stops on it. */
  playUntil(frame: number): void;
  playing(): boolean;
}

export function positionOf(m: MediaItem, transport: { current: Transport | null }): Position {
  const last = frameCount(m) - 1, read = () => frameAt(m, transport.current?.time ?? 0);
  let until: number | null = null;
  const go = (frame: number) => {
    const t = transport.current, to = Math.min(last, Math.max(0, frame));
    until = null;
    t?.pause();
    // Pictures: the middle of the frame, because at its very edge browsers show the one before.
    t?.seek(m.type === 'video' ? insideOf(m, to) : startOf(m, to));
  };
  return {
    read, go,
    step: (by) => go(read() + by),
    toggle() {
      const t = transport.current;
      if (!t) return;
      until = null;
      if (t.playing) go(read()); else { if (read() >= last) t.seek(0); t.play(); }
    },
    playUntil(frame) { until = frame; transport.current?.play(); },
    playing: () => !!transport.current?.playing,
    subscribe(fn) {
      let raf = 0, shown = '';
      const look = () => {
        raf = requestAnimationFrame(look);
        if (until !== null && read() > until) go(until);
        const now = `${read()} ${!!transport.current?.playing}`;
        if (now !== shown) { shown = now; fn(); }
      };
      look();
      return () => cancelAnimationFrame(raf);
    },
  };
}
