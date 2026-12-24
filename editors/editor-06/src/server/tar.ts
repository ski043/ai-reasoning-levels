// The container of project packages: a plain tar file, written and read as a stream, so size does not matter and any
// computer can look inside.

const BLOCK = 512;
/** Larger sizes do not fit into the eleven octal digits of the classic header. */
const OCTAL_LIMIT = 8 ** 11;

const padding = (size: number) => (BLOCK - (size % BLOCK)) % BLOCK;

/** How long a tar file with entries of these sizes is. */
export const tarSize = (sizes: number[]) => sizes.reduce((sum, s) => sum + BLOCK + s + padding(s), 2 * BLOCK);

/** `name`: at most 100 ASCII characters. */
export function tarHeader(name: string, size: number, modified: Date): Buffer {
  const b = Buffer.alloc(BLOCK), octal = (n: number, at: number, length: number) => b.write(n.toString(8).padStart(length - 1, '0'), at, 'latin1');
  b.write(name, 0, 100, 'latin1');
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  if (size < OCTAL_LIMIT) octal(size, 124, 12);
  else { b[124] = 0x80; b.writeBigUInt64BE(BigInt(size), 128); }
  octal(Math.floor(modified.getTime() / 1000), 136, 12);
  b.write('0', 156, 'latin1');
  b.write('ustar\x0000', 257, 'latin1');
  b.write(`${checksum(b).toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return b;
}
export const tarPadding = (size: number) => Buffer.alloc(padding(size));
export const tarEnd = () => Buffer.alloc(2 * BLOCK);

/** The sum of all bytes, with the field of the checksum itself as spaces. */
function checksum(b: Buffer): number {
  let sum = 8 * 32;
  for (let i = 0; i < BLOCK; i++) if (i < 148 || i >= 156) sum += b[i];
  return sum;
}

export class BrokenTar extends Error {}

export interface TarEntry { name: string; size: number; /** The content. What is not read of it is skipped. */ data: AsyncGenerator<Buffer> }

/** The files of a tar stream, one after the other. Directories and special entries are left out. Trusts nothing it reads. */
export async function* readTar(chunks: AsyncIterable<Buffer>): AsyncGenerator<TarEntry> {
  const source = chunks[Symbol.asyncIterator]();
  let rest: Buffer = Buffer.alloc(0);
  /** Up to `most` bytes, as they come. */
  const some = async (most: number): Promise<Buffer> => {
    while (!rest.length) {
      const next = await source.next();
      if (next.done) throw new BrokenTar('it ends too early');
      rest = next.value;
    }
    const part = rest.subarray(0, most);
    rest = rest.subarray(part.length);
    return part;
  };
  const block = async () => {
    const parts: Buffer[] = [];
    for (let left = BLOCK; left > 0;) { const p = await some(left); parts.push(p); left -= p.length; }
    return Buffer.concat(parts);
  };
  try {
    for (;;) {
      const header = await block();
      // The end is marked by empty blocks. Whatever follows is read, so that the sender can finish.
      if (header.every((v) => v === 0)) { while (!(await source.next()).done) { /* nothing of interest */ } return; }
      const text = (at: number, length: number) => header.toString('latin1', at, at + length).split('\0')[0].trim();
      if (parseInt(text(148, 8), 8) !== checksum(header)) throw new BrokenTar('a header is damaged');
      const size = header[124] & 0x80 ? Number(header.readBigUInt64BE(128)) : parseInt(text(124, 12) || '0', 8);
      if (!Number.isSafeInteger(size) || size < 0) throw new BrokenTar('a size makes no sense');
      let left = size;
      const data = (async function* () { while (left > 0) { const p = await some(left); left -= p.length; yield p; } })();
      const type = text(156, 1), prefix = text(257, 5) === 'ustar' ? text(345, 155) : '';
      if (type === '' || type === '0') yield { name: prefix ? `${prefix}/${text(0, 100)}` : text(0, 100), size, data };
      while (left > 0) left -= (await some(left)).length;
      for (let skip = padding(size); skip > 0;) skip -= (await some(skip)).length;
    }
  } finally { await source.return?.(undefined); }
}
