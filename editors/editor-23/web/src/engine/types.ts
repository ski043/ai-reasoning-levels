// Contract between the editor UI and the playback engine.
import type { FramePlan } from '../../../shared/plan.ts';
import type { MediaItem, ProjectData } from '../../../shared/types.ts';

export interface PlayerState {
  playing: boolean;
  /** seconds */
  time: number;
  rate: number;
  /** waiting for frames or sound */
  buffering: boolean;
}

export interface Player {
  /** the canvas the picture is drawn into; the engine owns its width/height attributes */
  attach(canvas: HTMLCanvasElement | null): void;
  /** call on every project or media change; cheap when nothing relevant changed */
  setProject(project: ProjectData | null, media: Record<string, MediaItem>): void;
  /** show this instant; safe to call on every mouse move */
  seek(time: number): void;
  play(): void;
  pause(): void;
  toggle(): void;
  /** playback speed; negative plays backwards (silently) */
  setRate(rate: number): void;
  setVolume(volume: number): void; // 0..1, monitoring only
  setLoop(range: { start: number; end: number } | null): void;
  /** largest preview height in pixels */
  setQuality(maxHeight: number): void;
  subscribe(listener: (state: PlayerState) => void): () => void;
  getState(): PlayerState;
  /** plan of the picture on screen, in its own pixel units (plan.width x plan.height) */
  getPlan(): FramePlan | null;
  /** notified after each picture is drawn */
  onFrame(listener: (plan: FramePlan) => void): () => void;
  /** peak level of what is playing, 0..1 per channel */
  getLevels(): { l: number; r: number };
  /** render a still of the given time (default: now) */
  snapshot(time?: number, maxHeight?: number): Promise<Blob | null>;
  destroy(): void;
}

// web/src/engine/player.ts exports: createPlayer(): Player
