// The player's interface. UI code uses only this.
import { Engine } from './engine';

export interface PlayerState {
  /** Frame under the playhead: 0 up to the number of frames. At the very end, behind the last frame, that one stays on screen. */
  frame: number;
  playing: boolean;
  /** Playback speed and direction: 1 normal, -1 backwards, up to 8 either way. Back to 1 when playback stops. */
  rate: number;
  loop: boolean;
  /** 0..1, monitoring only, does not touch the project. */
  volume: number;
  muted: boolean;
  /** Waiting for pictures or sound. Playback goes on by itself; a paused picture is replaced as soon as the right one is there. */
  buffering: boolean;
  /**
   * Largest size of the picture while playing, relative to the project. `auto` finds what this computer can play
   * without losing frames. A paused picture is always sharp.
   */
  quality: 'auto' | 'full' | 'half' | 'quarter';
}

export interface Player {
  readonly state: PlayerState;
  /** Called after a change, at most once per animation frame while playing. */
  subscribe(fn: (s: PlayerState) => void): () => void;
  /** `scrub`: called rapidly while dragging; shows the nearest picture at once, then the exact one, with a short sound. */
  seek(frame: number, opts?: { scrub?: boolean }): void;
  step(frames: number): void;
  play(rate?: number): void;
  pause(): void;
  toggle(): void;
  /** Play only this part, then stop (or loop when `loop` is on). In frames, end exclusive. null clears it. */
  setRange(range: { start: number; end: number } | null): void;
  set(patch: Partial<Pick<PlayerState, 'loop' | 'volume' | 'muted' | 'quality'>>): void;
  /** Draws into this canvas from now on. Returns a detach function. The player sizes the canvas bitmap to its CSS size. */
  attach(canvas: HTMLCanvasElement): () => void;
  /** Current output level per channel, 0..1 peak and rms, for meters. */
  levels(): { peakL: number; peakR: number; rmsL: number; rmsR: number };
  /**
   * Shows these items in the paused picture as they are after their entrance, until the playhead moves or something else
   * is selected. For whoever takes hold of them. `still`: loops stop as well. Changes of selected items do this by themselves.
   */
  showWhole(ids: readonly string[], still?: boolean): void;
  /** Resolves when the picture for the current frame has been drawn exactly. Used by tests and frame grabs. */
  settled(): Promise<void>;
}

export const player: Player = new Engine();
