import { BEATS } from './beats.ts';
import { CALM } from './calm.ts';
import { CINEMATIC } from './cinematic.ts';
import { ELECTRONIC } from './electronic.ts';
import { FUN } from './fun.ts';
import { LOFI } from './lofi.ts';
import type { Piece } from './piece.ts';
import { ROCK } from './rock.ts';
import { UPBEAT } from './upbeat.ts';

/** The music that comes with the editor. Every piece is written out note by note and played by the instruments in synth.ts and drums.ts. */
export const PIECES: readonly Piece[] = [...UPBEAT, ...CALM, ...LOFI, ...ELECTRONIC, ...CINEMATIC, ...FUN, ...BEATS, ...ROCK];
