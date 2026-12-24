// Reads just enough of an MP4 to give WebCodecs the decoder configuration.
import fs from 'node:fs';

interface Box {
  type: string;
  start: number;
  /** Offset of the payload. */
  body: number;
  end: number;
}

function* boxes(buf: Buffer, from: number, to: number): Generator<Box> {
  let at = from;
  while (at + 8 <= to) {
    let size = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    let body = at + 8;
    if (size === 1) {
      size = Number(buf.readBigUInt64BE(at + 8));
      body = at + 16;
    } else if (size === 0) size = to - at;
    if (size < 8) return;
    yield { type, start: at, body, end: Math.min(to, at + size) };
    at += size;
  }
}

function child(buf: Buffer, parent: Box, type: string): Box | undefined {
  for (const b of boxes(buf, parent.body, parent.end)) if (b.type === type) return b;
  return undefined;
}

/** The `avcC` record of the first H.264 video track. */
export function readAvcC(file: string): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(16);
    let at = 0;
    while (at + 8 <= size) {
      fs.readSync(fd, head, 0, 16, at);
      let len = head.readUInt32BE(0);
      if (len === 1) len = Number(head.readBigUInt64BE(8));
      if (len < 8) break;
      if (head.toString('latin1', 4, 8) === 'moov') {
        const moov = Buffer.alloc(len);
        fs.readSync(fd, moov, 0, len, at);
        const root: Box = { type: 'moov', start: 0, body: 8, end: len };
        for (const trak of boxes(moov, root.body, root.end)) {
          if (trak.type !== 'trak') continue;
          const mdia = child(moov, trak, 'mdia');
          const minf = mdia && child(moov, mdia, 'minf');
          const stbl = minf && child(moov, minf, 'stbl');
          const stsd = stbl && child(moov, stbl, 'stsd');
          if (!stsd) continue;
          // stsd: 4 bytes version/flags, 4 bytes entry count, then sample entries.
          for (const entry of boxes(moov, stsd.body + 8, stsd.end)) {
            if (entry.type !== 'avc1' && entry.type !== 'avc3') continue;
            // A visual sample entry has 78 bytes of fields before its boxes.
            for (const b of boxes(moov, entry.body + 78, entry.end)) {
              if (b.type === 'avcC') return Buffer.from(moov.subarray(b.body, b.end));
            }
          }
        }
        break;
      }
      at += len;
    }
    throw new Error('No H.264 configuration found');
  } finally {
    fs.closeSync(fd);
  }
}

export function avcCodecString(avcC: Buffer): string {
  return `avc1.${[avcC[1], avcC[2], avcC[3]].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
