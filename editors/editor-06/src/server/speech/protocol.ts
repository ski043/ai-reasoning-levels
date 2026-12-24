// What the server and the speech worker say to each other.
import type { SpokenWord } from '@shared/speech';
import type { Model } from './model';

export interface SpeechJob {
  model: Model;
  /** s16le, 48 kHz, stereo. */
  pcm: string;
  /** Goes on here, in seconds: everything before has been done already. */
  from: number;
  /** null: find out. */
  language: string | null;
}

export type FromSpeechWorker =
  | { type: 'language'; language: string }
  /** The words up to `until` (seconds of the file) are complete. */
  | { type: 'heard'; until: number; words: SpokenWord[] }
  | { type: 'done' }
  | { type: 'failed'; detail: string };
