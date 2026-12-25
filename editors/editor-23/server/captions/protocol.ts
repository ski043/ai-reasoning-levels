// What the server thread and the speech worker say to each other.

export interface WorkerData {
  modelDir: string;
  threads: number;
  /** shared memory with two numbers, at ABORT and BUSY */
  flags: SharedArrayBuffer;
}

/** set by the server: give up as soon as possible */
export const ABORT = 0;
/** what the worker still has to finish (a job, unloading): the server counts up, the worker down */
export const BUSY = 1;

export type ToWorker = { type: 'job'; id: string; pcmPath: string; language: string | null } | { type: 'close' };

export type FromWorker =
  | { type: 'progress'; id: string; progress: number; language?: string }
  | { type: 'done'; id: string; language?: string; words: { text: string; start: number; end: number }[] }
  | { type: 'error'; id: string; message: string }
  | { type: 'closed' };
