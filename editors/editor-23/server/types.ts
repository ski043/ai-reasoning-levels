// Contracts between the server modules.
import type { DatabaseSync } from 'node:sqlite';
import type { AudioAnalysis, ExportInfo, ExportOptions, MediaItem, Project } from '../shared/types.ts';
import type { MediaMeta } from './media/conform.ts';

/** A media item with everything the server knows about its files. */
export interface MediaRecord {
  item: MediaItem;
  /** absolute path of the folder holding this item's files */
  dir: string;
  /** absolute path of the uploaded original */
  file: string;
  /** for still images `video` holds the display size and `hasAlpha` */
  meta: MediaMeta;
}

/**
 * Files inside MediaRecord.dir:
 *   original.<ext>   the upload, untouched
 *   proxy.mp4        video preview (conform.proxyArgs)     } only one of these
 *   proxy.jpg|png    image preview, long side <= 2560      }
 *   index.json       FrameIndex of proxy.mp4
 *   audio.pcm        s16le stereo 48 kHz (conform.pcmArgs), only when hasAudio
 *   peaks.bin        uint8 peak per 10 ms (0..255), only when hasAudio
 *   analysis.json    AudioAnalysis, only when hasAudio
 *   thumb.jpg        poster, long side 320
 *   strip-<n>.jpg    filmstrip sheets described by item.filmstrip
 */

/** served at GET /api/media/{id}/index; sample positions inside proxy.mp4 */
export interface FrameIndex {
  codec: string; // WebCodecs codec string, e.g. "avc1.64001f"
  /** base64 of the avcC box contents (VideoDecoderConfig.description) */
  description: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  offsets: number[];
  sizes: number[];
  /** indexes of key frames, ascending */
  keys: number[];
}

/** a font somebody uploaded, as GET /api/fonts lists it */
export interface UserFont {
  /** "custom-<16 hex digits>", a print of the file's content; the value of TextStyle.font */
  key: string;
  name: string;
  /** height of a capital letter as a share of the text size */
  cap: number;
  ext: 'ttf' | 'otf';
  /** bytes */
  size: number;
  createdAt: string;
}

export interface ExportRequest {
  project: Project;
  /** every media item the project references */
  media: MediaRecord[];
  /** every uploaded font the project uses, with the absolute path of its file */
  fonts?: (UserFont & { file: string })[];
  options: ExportOptions;
}

export interface ExportManager {
  /** Snapshot the project and its files (before returning), queue the job. */
  create(req: ExportRequest): ExportInfo;
  get(id: string): ExportInfo | null;
  /** newest first */
  list(projectId?: string): ExportInfo[];
  /** 'ended' when it is already done, failed or cancelled */
  cancel(id: string): ExportInfo | 'ended' | null;
  file(id: string): { path: string; name: string } | 'not-done' | null;
  /** forget a finished export and delete its files */
  remove(id: string): boolean;
  /** re-queue everything that was queued or running when the server stopped */
  start(): void;
  /** stop work without changing any export's status */
  stop(): Promise<void>;
}

export interface ExportManagerDeps {
  db: DatabaseSync;
}

export interface TranscriptWord {
  text: string;
  /** seconds in the media file */
  start: number;
  end: number;
}

export interface TranscribeJob {
  id: string;
  mediaId: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  error: string | null;
  language?: string;
  words?: TranscriptWord[];
}

export interface Transcriber {
  /** false when the speech model is not installed */
  available(): boolean;
  /** returns the existing job when the same media and language are queued or done */
  start(mediaId: string, pcmPath: string, language?: string): TranscribeJob;
  get(jobId: string): TranscribeJob | null;
  stop(): Promise<void>;
}

/** things the server can make without an upload: POST /api/media/generate */
export type GenerateSpec =
  | { kind: 'sfx'; sound: string }
  | { kind: 'color'; color: string; color2?: string; angle?: number; width: number; height: number };

export interface GeneratedFile {
  path: string;
  /** file name shown in the library, with extension */
  name: string;
}

export type { AudioAnalysis };
