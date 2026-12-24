import type { ExportFormat, ExportQuality, MediaItem, Project } from '../../shared/model/types.ts';
import type { SourceInfo } from '../media/probe.ts';

/** Messages between the server and its render processes. */

export interface RenderMedia {
  item: MediaItem;
  source: SourceInfo;
  /** Video file that can be read from any position. */
  file: string;
  /** Decoded still. */
  image: string | null;
  /** 48 kHz samples as they are, and with less noise. */
  sound: string | null;
  clean: string | null;
  /** Folder with the measured movement of the camera, if a shot is stabilised. */
  motion: string | null;
}

export interface RenderJob {
  id: string;
  project: Project;
  media: RenderMedia[];
  /** Size of the finished picture. */
  width: number;
  height: number;
  /** First and last picture (exclusive) of the project that is exported. */
  from: number;
  to: number;
  format: ExportFormat;
  quality: ExportQuality;
  /** Folder for finished pieces. */
  dir: string;
}

export interface VideoTask {
  type: 'video';
  id: string;
  index: number;
  from: number;
  to: number;
}

export interface AudioTask {
  type: 'audio';
  id: string;
}

export type ToWorker = { type: 'job'; job: RenderJob } | VideoTask | AudioTask | { type: 'forget'; id: string };

export type FromWorker =
  | { type: 'ready' }
  /** Pictures made since the last message, or seconds of sound. */
  | { type: 'progress'; amount: number }
  | { type: 'done' }
  | { type: 'failed'; message: string };

export const isSoundOnly = (format: ExportFormat): boolean => format === 'mp3' || format === 'wav';
export const extensionOf = (format: ExportFormat): string => (format === 'hevc' ? 'mp4' : format === 'prores' ? 'mov' : format);
export const pieceName = (index: number, format: ExportFormat): string => `${String(index).padStart(5, '0')}.${format === 'prores' ? 'mov' : 'mp4'}`;
export const soundName = (format: ExportFormat): string => (format === 'mp3' ? 'sound.mp3' : format === 'wav' ? 'sound.wav' : format === 'prores' ? 'sound.mov' : 'sound.m4a');
