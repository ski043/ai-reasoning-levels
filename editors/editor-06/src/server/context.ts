// What the parts of the server offer each other.
import type { DatabaseSync } from 'node:sqlite';
import type { SpeechInfo, Transcript, TranscriptNews } from '@shared/speech';
import type { Subtitle } from '@shared/subtitles';
import type { ExportJob, ExportOptions, MediaItem, Project, StorageInfo } from '@shared/types';
import type { Events } from './events';
import type { SourceInfo } from './ffmpeg';

export interface AppContext {
  /** Absolute. Holds tmp/, tables/, media/ and exports/, all on one file system. */
  dataDir: string;
  db: DatabaseSync;
  events: Events;
  storage: StorageManager;
  media: MediaStore;
  projects: ProjectStore;
  exports: ExportManager;
  speech: SpeechManager;
}

export interface StorageManager {
  /**
   * Resolves when `bytes` more can be written and enough is left for the database. For that it deletes spare pieces of
   * earlier exports and then what lies in the trash, oldest first. When even that would not be enough it deletes nothing
   * and rejects with a 507 that `isDiskFull` recognises. Ask before anything large is written, and again now and then
   * while it is being written, but only for what is certain to be written: files from the trash are gone for good.
   */
  need(bytes: number): Promise<void>;
  /** For what people have changed, after the database has found the disk full: makes so much room, and may use the last bit of it. */
  needForDatabase(bytes: number): Promise<void>;
  /** For a guess. Only spare pieces go for it, and only if that is enough. Never rejects. */
  prepareFor(bytes: number): Promise<void>;
  info(): Promise<StorageInfo>;
}

export interface MediaStore {
  /** Items people can see. */
  get(id: string): MediaItem | undefined;
  /** All of those, oldest first. */
  list(): MediaItem[];
  /** Also deleted items whose files are still there. Exports must use this one. */
  getAny(id: string): MediaItem | undefined;
  sourceInfo(id: string): SourceInfo;
  /** Exactly the uploaded bytes. */
  originalPath(id: string): string;
  /** What ffmpeg reads for a video or a sound: the original, or its frames when ffmpeg does not know the format. */
  decodePath(id: string): string;
  /** Images only: the upright 8 bit version. */
  imagePath(id: string): string;
  /** Where the sound is once it has been decoded. */
  pcmPath(id: string): string;
  /** Decodes the sound now if that has not happened yet. s16le, 48 kHz, stereo, as long as the item. Rejects when the item has no sound. */
  ensurePcm(id: string): Promise<string>;
  /** The name of an item that is gone for good, for at least as long as a deleted project that used it can come back. */
  goneName(id: string): string | undefined;
  /** Brings a deleted item back. Throws a 404 when it is gone for good. */
  restore(id: string): MediaItem;
  /** Deletes the files of the item that has been in the trash for the longest time. False when nothing is left that may go. */
  dropOldestDeleted(): Promise<boolean>;
  /** The room that everything takes that dropOldestDeleted() would delete. */
  trashBytes(): Promise<number>;
  /** Bytes of the originals, by whether they are in the trash. */
  originals(): { id: string; size: number; deleted: boolean }[];
}

export interface ProjectStore {
  get(id: string): Project | undefined;
  /** Ids of all files that a kept version of any project uses. */
  mediaInVersions(): Promise<Set<string>>;
}

/** Built by src/server/export. The routes in routes.ts are written against this. */
export interface ExportManager {
  /** Called once when the server is ready: takes up unfinished work. */
  start(): void;
  /** Takes the project as it is right now. Throws HttpError(404) when it does not exist. */
  create(projectId: string, options: ExportOptions): ExportJob;
  get(id: string): ExportJob | undefined;
  /** Newest first. */
  list(projectId?: string): ExportJob[];
  /** The cancelled job, or null when it had already ended. */
  cancel(id: string): ExportJob | null;
  /** Takes an export that has ended out of the list and off the disk. False while it has not ended. */
  remove(id: string): Promise<boolean>;
  /** The finished file, or null while there is none. */
  filePath(id: string): string | null;
  /** The captions as they were in the exported project, in the time of the finished file. */
  captions(id: string): Subtitle[];
  /** One finished frame as PNG, `height` pixels high. */
  renderFrame(project: Project, t: number, height: number): Promise<Buffer>;
  /** An export that has not ended needs this item: its files must stay. */
  usesMedia(mediaId: string): boolean;
  /** Deletes some of the finished pieces that only make the next export faster. False when that gives no more room. */
  dropSpare(): Promise<boolean>;
  /** The room that dropSpare() can make. */
  spareBytes(): Promise<number>;
  /** The server is going down: stop children, keep unfinished jobs for the next start. */
  stop(): Promise<void>;
}

/** Built by src/server/speech. */
export interface SpeechManager {
  /** Called once when the server is ready: takes up unfinished work. */
  start(): void;
  info(): SpeechInfo;
  /** The newest transcript of a file. */
  get(mediaId: string): Transcript | undefined;
  /** The newest of every file that has one, without the words. */
  list(): TranscriptNews[];
  /**
   * `language` is a code or 'auto', which any transcript suits. `started` is false when there is one already, finished or
   * under way. `again` makes a finished one anew. Throws an HttpError when the file cannot have one.
   */
  request(mediaId: string, language: string, again: boolean): { transcript: Transcript; started: boolean };
  /** Removes the newest transcript, and stops it if it is not finished. False when there was none. */
  remove(mediaId: string): boolean;
  /** The server is going down. Unfinished work is kept for the next start. */
  stop(): void;
}
