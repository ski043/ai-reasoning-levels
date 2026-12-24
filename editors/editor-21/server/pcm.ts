import fs from 'node:fs';
import type { AudioSegment, SampleReader } from '../shared/audio.ts';

/** Feeds the mixer from PCM files on disk. */
export function pcmReader(pathOf: (segment: AudioSegment) => string | undefined): { read: SampleReader; close(): void } {
  const files = new Map<string, { fd: number; size: number }>();
  return {
    read(segment, start, count, out) {
      const file = pathOf(segment);
      if (!file) return;
      let entry = files.get(file);
      if (!entry) {
        const fd = fs.openSync(file, 'r');
        entry = { fd, size: fs.fstatSync(fd).size };
        files.set(file, entry);
      }
      const skip = Math.max(0, -start);
      const at = (start + skip) * 4;
      const want = Math.min((count - skip) * 4, entry.size - at);
      if (want > 0) fs.readSync(entry.fd, new Uint8Array(out.buffer, out.byteOffset + skip * 4, want), 0, want, at);
    },
    close() {
      for (const f of files.values()) fs.closeSync(f.fd);
      files.clear();
    },
  };
}
