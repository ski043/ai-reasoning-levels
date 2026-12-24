// What the server and its render and audio workers tell each other.
import type { MediaItem, Project } from '@shared/types';
import type { SourceInfo } from '../ffmpeg';

/** A file as an export needs it. Paths are absolute here and relative to the data folder in the database. */
export interface SourceFile {
  item: MediaItem;
  source: SourceInfo;
  /** The uploaded file; for images their upright version. */
  path: string;
}

export type Quality = 'draft' | 'standard' | 'high';

/** Everything that decides how an export looks and sounds. */
export interface Scenario {
  project: Project;
  media: Record<string, SourceFile>;
  /** Size of the finished picture. */
  width: number; height: number;
  /** Folder for generated HDR tables. */
  tables: string;
}

/** Frames of the timeline, end exclusive. */
export interface FrameRange { f0: number; f1: number }

/** How the frames become a video. Chunks can only be joined when they were all made in the same way. */
export interface ChunkStyle {
  /** 'hardware' is the one inside Macs. */
  encoder: 'x264' | 'hardware';
  quality: Quality;
  /** Only every so many frames. */
  step: number;
}

export interface ChunkTask extends FrameRange, ChunkStyle {
  /** File to write. It gets its final name once it is safely on the disk. */
  out: string;
  /** Threads for the encoder. */
  threads: number;
  /** Leave the hardware decoder alone. */
  software: boolean;
}

export type ToWorker =
  /** Scenarios are sent once and kept, because projects can be large. */
  | { type: 'open'; id: string; scenario: Scenario }
  | { type: 'close'; id: string }
  | { type: 'chunk'; id: string; task: ChunkTask }
  | { type: 'frame'; id: string; n: number }
  | { type: 'stop' };

export type FromWorker =
  | { type: 'ready' }
  /** Frames of the chunk that are done. Also sent when only a decoder has moved on, as a sign of life. */
  | { type: 'progress'; frames: number }
  | { type: 'done'; png?: Uint8Array }
  | { type: 'stopped' }
  | { type: 'failed'; error: WorkerError };

export interface WorkerError {
  /** For the log. */
  detail: string;
  /** For people, when the worker knows what is wrong. */
  message?: string;
  code?: string;
}

export interface SoundJob {
  scenario: Scenario;
  /** Decoded sound of each file that can be heard. */
  pcm: Record<string, string>;
  /** Samples at 48 kHz. */
  from: number; count: number;
  out: string;
  format: 'm4a' | 'mp3' | 'wav';
  quality: Quality;
  /** LUFS; null: as it was mixed. */
  loudness: number | null;
  /** Title and chapters for the file, as ffmpeg writes them. */
  info: string | null;
}
export type FromSoundWorker = { type: 'progress'; part: number } | { type: 'done' } | { type: 'failed'; error: WorkerError };
