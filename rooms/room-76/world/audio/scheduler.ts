// Lookahead scheduling on the audio clock. A plain timer feeds it, so music
// stays steady even when frames are slow or the tab is in the background.

/** Schedule everything due before `until`. Return false once finished. */
export type Task = (until: number, now: number) => boolean;

export class Scheduler {
  private tasks = new Set<Task>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly onVisibility = () => this.tick();

  constructor(private ctx: BaseAudioContext, private live: boolean) {
    if (!live) return;
    this.timer = setInterval(() => this.tick(), 45);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
  }

  add(task: Task): () => void {
    this.tasks.add(task);
    this.tick();
    return () => {
      this.tasks.delete(task);
    };
  }

  tick(): void {
    if (this.live && this.ctx.state !== 'running') return;
    const hidden = typeof document !== 'undefined' && document.hidden;
    // background tabs only get one timer call a second
    this.runTo(this.ctx.currentTime + (hidden ? 2.4 : 0.6));
  }

  /** Also used to lay out a whole piece ahead of an offline render. */
  runTo(until: number): void {
    const now = this.ctx.currentTime;
    for (const task of this.tasks) {
      if (!task(until, now)) this.tasks.delete(task);
    }
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.live && typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.tasks.clear();
  }
}

export interface Timed {
  /** Seconds from the start of the piece. */
  t: number;
}

/**
 * Plays a time-ordered list. With a loop, everything from `loop.from` on
 * repeats every `loop.length` seconds. Events that are already well past (the
 * main thread stalled) are dropped, so they never arrive all at once.
 */
export function sequence<E extends Timed>(
  events: E[],
  start: number,
  play: (event: E, when: number) => void,
  loop?: { from: number; length: number },
): Task {
  let i = 0;
  let offset = 0;
  return (until, now) => {
    while (i < events.length) {
      const when = start + offset + events[i].t;
      if (when > until) return true;
      if (when > now - 0.08) play(events[i], Math.max(when, now));
      i++;
      if (i === events.length && loop) {
        i = loop.from;
        offset += loop.length;
      }
    }
    return false;
  };
}

/** Calls `spawn` again and again, at whatever interval it returns. */
export function repeat(start: number, spawn: (when: number) => number): Task {
  let next = start;
  return (until, now) => {
    if (next < now - 0.5) next = now;
    while (next <= until) next += Math.max(0.05, spawn(Math.max(next, now)));
    return true;
  };
}
