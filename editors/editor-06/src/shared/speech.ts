// Speech recognition: what the server hears in a media file, and how the editor gets it.
// A transcript belongs to a media file, in seconds of that file (like `in` and `out`), so cuts never make it wrong.

export interface SpokenWord {
  /** As it is written, with its punctuation and without spaces around it: "Hello," */
  text: string;
  start: number;
  end: number;
}

export type TranscriptStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Transcript {
  mediaId: string;
  status: TranscriptStatus;
  /** 0..1, never goes down while it runs. */
  progress: number;
  /** Two-letter code. While 'auto' was asked for and it is not known yet: null. */
  language: string | null;
  error: string | null;
  /** In order, not overlapping. While it runs: the words found so far, from the beginning of the file. */
  words: SpokenWord[];
}
/** Sent as the server-sent event `transcript`, without the words: fetch them when needed. */
export type TranscriptNews = Omit<Transcript, 'words'> & { wordCount: number };

/** GET /api/speech */
export interface SpeechInfo {
  /** False when the model is missing. The editor then shows nothing that needs it. */
  available: boolean;
  /** For people, such as "Whisper base". */
  model: string | null;
  languages: { code: string; name: string }[];
}
