import type { Player, Voice } from "./player";

const LOOKAHEAD = 0.6; // seconds; longer than the longest hiccup we expect between two frames

/** Ticks on every whole second of performance.now(), in step with the second hand that is drawn. */
export class WallClock {
  private enabled = true;
  private lastSecond = -1;
  private readonly scheduled: { until: number; voice: Voice }[] = [];

  constructor(
    private readonly context: BaseAudioContext,
    private readonly player: Player,
  ) {}

  /** Call every frame. Plans the next tick shortly before it is due. */
  update(gain: number) {
    if (!this.enabled) return;
    const { context } = this;
    const offset = this.performanceOffset();
    const second = Math.ceil(context.currentTime + offset);
    const when = second - offset;
    if (second === this.lastSecond || when - context.currentTime > LOOKAHEAD) return;
    this.lastSecond = second;
    const voice = this.player.play(second % 2 ? "tick" : "tock", { when, gain });
    while (this.scheduled.length && this.scheduled[0].until < context.currentTime) this.scheduled.shift();
    if (voice) this.scheduled.push({ until: when + 0.4, voice });
  }

  /** Stops at once, including a tick that is already planned. */
  setEnabled(enabled: boolean) {
    if (!enabled && this.enabled) for (const { voice } of this.scheduled.splice(0)) voice.release(0.01);
    this.enabled = enabled;
  }

  /** performance.now() in seconds minus the context time that is audible at that moment. */
  private performanceOffset() {
    const { context } = this;
    if (!(context instanceof AudioContext)) return 0; // offline renderings have their own time
    const stamp = context.getOutputTimestamp?.();
    if (stamp?.performanceTime && stamp.contextTime) return stamp.performanceTime / 1000 - stamp.contextTime;
    return performance.now() / 1000 - context.currentTime + (context.outputLatency || context.baseLatency || 0);
  }
}
