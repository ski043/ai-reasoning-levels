// Room on the disk that holds the data folder: who uses it, and making some when it gets short.
import { statfs } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { StorageInfo } from '@shared/types';
import type { AppContext, StorageManager } from './context';
import { diskFull } from './errors';
import { run } from './ffmpeg';

/** Files never take the last bit of the disk, so that the database can always write down what people do. */
const RESERVE = 64 * 1024 ** 2;
/** With less than this left the disk is simply full; with more, people want to know how much is missing. */
const NEARLY_NOTHING = 256 * 1024 ** 2;

/** Room that was promised to an upload whose bytes are still on their way. */
export interface Claim {
  /** False when the client did not say how much is coming. */
  announced: boolean;
  /** So many bytes have been written. */
  used(bytes: number): void;
  release(): void;
}

export class Storage implements StorageManager {
  private promised = 0;
  /** One at a time, or two that need room would empty the trash twice as far as necessary. */
  private last: Promise<void> = Promise.resolve();

  constructor(private readonly ctx: Pick<AppContext, 'dataDir' | 'media' | 'exports'>) {}

  need(bytes: number): Promise<void> { return this.queue(() => this.makeRoom(bytes, 'certain')); }
  needForDatabase(bytes: number): Promise<void> { return this.queue(() => this.makeRoom(bytes, 'database')); }
  /** What does not work out is found out by `need`. */
  prepareFor(bytes: number): Promise<void> { return this.queue(() => this.makeRoom(bytes, 'guess')).catch(() => {}); }

  /** Like `need`, and nobody else gets this room until it is released. */
  async claim(bytes: number): Promise<Claim> {
    let left = 0;
    const change = (to: number) => { this.promised += to - left; left = to; };
    await this.queue(async () => { await this.makeRoom(bytes, 'certain'); change(bytes); });
    return { announced: bytes > 0, used: (n) => change(Math.max(0, left - n)), release: () => change(0) };
  }

  private queue(job: () => Promise<void>): Promise<void> {
    const mine = this.last.then(job);
    this.last = mine.catch(() => {});
    return mine;
  }

  private async makeRoom(bytes: number, need: 'certain' | 'guess' | 'database'): Promise<void> {
    const { exports, media } = this.ctx, trash = need !== 'guess', { free } = await this.disk();
    // SQLite has just been told that the disk is full, whatever the system says is free. So only what is new counts.
    const look = async () => (await this.disk()).free - (need === 'database' ? free : this.promised + RESERVE);
    let left = await look();
    if (left >= bytes) return;
    // Nothing is deleted for something that does not fit even then.
    const most = left + (await exports.spareBytes()) + (trash ? await media.trashBytes() : 0);
    if (most >= bytes) {
      // First what can be made again, then what somebody may still want back.
      while (left < bytes && (await exports.dropSpare())) left = await look();
      while (left < bytes && trash && (await media.dropOldestDeleted())) left = await look();
    }
    if (left >= bytes) return;
    throw left < NEARLY_NOTHING ? diskFull() : diskFull(`There is not enough room on the disk: this needs ${gigabytes(bytes)}, and ${gigabytes(left)} can be used. Free some space and try again.`);
  }

  private async disk(): Promise<{ free: number; total: number }> {
    const s = await statfs(this.ctx.dataDir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  }

  async info(): Promise<StorageInfo> {
    const { dataDir } = this.ctx, [disk, folders, exports, spare] = await Promise.all([this.disk(), ...['media', 'exports', 'parts'].map((name) => sizesIn(join(dataDir, name)))]);
    const sum = (sizes: Map<string, number>) => [...sizes.values()].reduce((a, b) => a + b, 0);
    const info: StorageInfo = {
      ...disk, media: { bytes: 0, count: 0 }, trash: { bytes: 0, count: 0 },
      // Pieces of exports that make the next one faster are like previews: they come back by themselves.
      previews: { bytes: sum(spare) }, exports: { bytes: sum(exports), count: exports.size },
    };
    for (const { id, size, deleted } of this.ctx.media.originals()) {
      const all = Math.max(size, folders.get(id) ?? 0), kind = deleted ? info.trash : info.media;
      kind.count++;
      kind.bytes += deleted ? all : size;
      if (!deleted) info.previews.bytes += all - size;
    }
    return info;
  }
}

const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

/** Bytes on the disk of every folder in `parent`. `du` does it in one go, however many small files there are. */
async function sizesIn(parent: string): Promise<Map<string, number>> {
  const { stdout } = await run('du', ['-k', '-d', '1', parent], { timeout: 120_000 });
  const sizes = new Map<string, number>();
  for (const line of stdout.toString().split('\n')) {
    const [, kilobytes, path] = /^(\d+)\s+(.+)$/.exec(line) ?? [];
    if (path && path !== parent) sizes.set(basename(path), Number(kilobytes) * 1024);
  }
  return sizes;
}
