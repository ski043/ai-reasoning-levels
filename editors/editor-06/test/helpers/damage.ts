// Files whose sound is damaged in a stretch, as after a bad copy or a failing card.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

/** Writes a copy of `from` whose sound packets between two times hold random bytes. The container stays whole. The same `seed` gives the same bytes. */
export function damageSound(from: string, to: string, start: number, end: number, seed = 1): string {
  const packets = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'packet=pts_time,size,pos', '-of', 'csv=p=0', from]).toString().trim().split('\n').map((l) => l.split(',').map(Number));
  const data = readFileSync(from);
  let state = seed;
  // mulberry32
  const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) & 0xff; };
  for (const [at, size, pos] of packets) if (at >= start && at < end) for (let i = pos; i < pos + size; i++) data[i] = random();
  writeFileSync(to, data);
  return to;
}
