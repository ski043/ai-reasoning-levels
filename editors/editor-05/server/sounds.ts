import { readFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { notFound } from './errors.ts';

/** Music and effects that come with the editor. scripts/sounds made them. */

export interface BuiltInSound {
  id: string;
  name: string;
  kind: 'music' | 'effect';
  group: string;
  duration: number;
  bpm?: number;
  /** Beats in a bar of music. */
  bar?: number;
  /** When its parts begin, in seconds. From the end of any part the music can go on with any other. */
  parts?: number[];
  /** Loudness over time, for the small picture in the list. */
  wave?: number[];
}

let known: BuiltInSound[] | null = null;

export function soundList(): BuiltInSound[] {
  if (!known) {
    try { known = JSON.parse(readFileSync(path.join(config.soundsDir, 'index.json'), 'utf8')) as BuiltInSound[]; } catch { known = []; }
  }
  return known;
}

export function soundFile(id: string): { file: string; name: string } {
  const sound = soundList().find((s) => s.id === id);
  if (!sound) throw notFound('sound');
  return { file: path.join(config.soundsDir, `${sound.id}.m4a`), name: `${sound.name}.m4a` };
}
