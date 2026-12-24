// The file under the pointer or with the keyboard focus. I and O mean the frame of it that is shown right now.
import type { MediaItem } from '@shared/types';

export interface Pointed { media: MediaItem; frame: number; /** Shows another frame of it. */ show(frame: number): void }

let now: Pointed | null = null;
export const pointed = (): Pointed | null => now;
export const point = (at: Pointed): void => { now = at; };
/** Another file may have taken its place already. */
export const unpoint = (id: string): void => { if (now?.media.id === id) now = null; };
