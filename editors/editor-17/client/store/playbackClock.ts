export interface PlaybackSnapshot {
  currentTime: number;
  isPlaying: boolean;
  shuttleRate: number;
  loop: boolean;
  monitorVolume: number;
  monitorMuted: boolean;
}

type TimeListener = (time: number) => void;
type StateListener = (state: PlaybackSnapshot) => void;

class PlaybackClock {
  private currentTime = 0;
  private isPlaying = false;
  private shuttleRate = 1;
  private loop = false;
  private monitorVolume = 1;
  private monitorMuted = false;
  private duration = 0;
  private fps = 30;
  private lastRafMs: number | null = null;
  private rafId: number | null = null;

  private timeListeners = new Set<TimeListener>();
  private stateListeners = new Set<StateListener>();

  getSnapshot(): PlaybackSnapshot {
    return {
      currentTime: this.currentTime,
      isPlaying: this.isPlaying,
      shuttleRate: this.shuttleRate,
      loop: this.loop,
      monitorVolume: this.monitorVolume,
      monitorMuted: this.monitorMuted,
    };
  }

  getTime(): number {
    return this.currentTime;
  }

  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  getShuttleRate(): number {
    return this.shuttleRate;
  }

  setTimelineBounds(duration: number, fps: number): void {
    this.duration = Math.max(0, duration);
    this.fps = Math.max(1, fps);
  }

  subscribeTime(cb: TimeListener): () => void {
    this.timeListeners.add(cb);
    return () => this.timeListeners.delete(cb);
  }

  subscribeState(cb: StateListener): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  private emitTime(): void {
    for (const cb of this.timeListeners) cb(this.currentTime);
  }

  private emitState(): void {
    const snap = this.getSnapshot();
    for (const cb of this.stateListeners) cb(snap);
  }

  seek(time: number): void {
    const clamped = Math.max(0, Number.isFinite(time) ? time : 0);
    this.currentTime = clamped;
    this.lastRafMs = performance.now();
    this.emitTime();
  }

  stepFrames(deltaFrames: number): void {
    this.pause();
    const frameDur = 1 / this.fps;
    const target = Math.max(0, Math.round(this.currentTime * this.fps + deltaFrames) * frameDur);
    this.seek(target);
  }

  play(rate = 1): void {
    if (this.duration <= 0) return;
    if (rate > 0 && this.currentTime >= this.duration - 0.01) {
      this.currentTime = 0;
    }
    this.shuttleRate = rate;
    this.isPlaying = true;
    this.lastRafMs = performance.now();
    this.emitState();
    this.ensureRaf();
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.shuttleRate = 1;
    this.lastRafMs = null;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.emitState();
  }

  togglePlay(): void {
    if (this.isPlaying) this.pause();
    else this.play(1);
  }

  shuttleForward(): void {
    if (!this.isPlaying || this.shuttleRate < 0) {
      this.play(1);
    } else if (this.shuttleRate === 1) {
      this.play(2);
    } else if (this.shuttleRate === 2) {
      this.play(4);
    }
  }

  shuttleReverse(): void {
    if (!this.isPlaying || this.shuttleRate > 0) {
      this.play(-1);
    } else if (this.shuttleRate === -1) {
      this.play(-2);
    } else if (this.shuttleRate === -2) {
      this.play(-4);
    }
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    this.emitState();
  }

  setMonitorVolume(vol: number): void {
    this.monitorVolume = Math.max(0, Math.min(1, vol));
    if (this.monitorVolume > 0 && this.monitorMuted) {
      this.monitorMuted = false;
    }
    this.emitState();
  }

  toggleMonitorMute(): void {
    this.monitorMuted = !this.monitorMuted;
    this.emitState();
  }

  private ensureRaf(): void {
    if (this.rafId !== null) return;
    const tick = (nowMs: number) => {
      this.rafId = null;
      if (!this.isPlaying) return;

      const dtSec = this.lastRafMs !== null ? Math.min(0.1, (nowMs - this.lastRafMs) / 1000) : 0;
      this.lastRafMs = nowMs;

      let next = this.currentTime + dtSec * this.shuttleRate;

      if (this.shuttleRate > 0 && this.duration > 0 && next >= this.duration) {
        if (this.loop) {
          next = 0;
        } else {
          this.currentTime = this.duration;
          this.emitTime();
          this.pause();
          return;
        }
      } else if (this.shuttleRate < 0 && next <= 0) {
        this.currentTime = 0;
        this.emitTime();
        this.pause();
        return;
      }

      this.currentTime = Math.max(0, next);
      this.emitTime();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}

export const playbackClock = new PlaybackClock();
