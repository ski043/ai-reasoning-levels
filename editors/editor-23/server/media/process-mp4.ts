// The H.264 decoder setup (avcC box) of a proxy file, for the FrameIndex.
import { open } from 'node:fs/promises';

export interface AvcConfig {
  /** contents of the avcC box */
  description: Buffer;
  /** e.g. "avc1.64001f" */
  codec: string;
  width: number;
  height: number;
}

interface Box {
  type: string;
  body: Buffer;
}

function boxes(b: Buffer): Box[] {
  const out: Box[] = [];
  for (let pos = 0; pos + 8 <= b.length;) {
    let size = b.readUInt32BE(pos);
    let head = 8;
    if (size === 1) {
      size = Number(b.readBigUInt64BE(pos + 8));
      head = 16;
    } else if (size === 0) size = b.length - pos;
    if (size < head) break;
    out.push({ type: b.toString('latin1', pos + 4, pos + 8), body: b.subarray(pos + head, pos + size) });
    pos += size;
  }
  return out;
}

const child = (b: Buffer, type: string) => boxes(b).find((x) => x.type === type)?.body;

/** reads only the movie header, wherever it is in the file */
async function movieBox(file: string): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(16);
    for (let pos = 0; pos + 8 <= size;) {
      await handle.read(head, 0, 16, pos);
      let length = head.readUInt32BE(0);
      let skip = 8;
      if (length === 1) {
        length = Number(head.readBigUInt64BE(8));
        skip = 16;
      } else if (length === 0) length = size - pos;
      if (length < skip) break;
      if (head.toString('latin1', 4, 8) === 'moov') {
        const body = Buffer.alloc(length - skip);
        await handle.read(body, 0, body.length, pos + skip);
        return body;
      }
      pos += length;
    }
    throw new Error('the preview file has no movie header');
  } finally {
    await handle.close();
  }
}

export async function readAvcConfig(file: string): Promise<AvcConfig> {
  const moov = await movieBox(file);
  for (const trak of boxes(moov).filter((b) => b.type === 'trak')) {
    const mdia = child(trak.body, 'mdia');
    const minf = mdia && child(mdia, 'minf');
    const stbl = minf && child(minf, 'stbl');
    const stsd = stbl && child(stbl, 'stsd');
    // stsd: version/flags, entry count, then sample entries
    const entry = stsd && child(stsd.subarray(8), 'avc1');
    if (!entry) continue;
    // a visual sample entry has 78 bytes of fixed fields before its child boxes
    const description = child(entry.subarray(78), 'avcC');
    if (!description) continue;
    const hex = (n: number) => n.toString(16).padStart(2, '0');
    return {
      description: Buffer.from(description),
      codec: `avc1.${hex(description[1])}${hex(description[2])}${hex(description[3])}`,
      width: entry.readUInt16BE(24),
      height: entry.readUInt16BE(26),
    };
  }
  throw new Error('the preview file has no H.264 track');
}
