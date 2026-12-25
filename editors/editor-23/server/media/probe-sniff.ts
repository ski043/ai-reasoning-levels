// What a file is, judged by its bytes, and whether all of it is there. ffmpeg happily opens
// text files, playlists and half a picture, so both questions are answered here first.
import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';

export type Kind =
  | 'jpeg' | 'png' | 'gif' | 'webp' | 'bmp' | 'tiff' | 'isobmff' | 'matroska' | 'avi' | 'wav' | 'aiff'
  | 'caf' | 'ogg' | 'flac' | 'mp3' | 'aac' | 'mpegts' | 'mpegps' | 'flv' | 'asf' | 'amr';

export interface Sniffed {
  kind: Kind;
  /** the file stops in the middle of its own structure */
  truncated: boolean;
  /** its structure turns into nonsense halfway */
  damaged: boolean;
  /** isobmff: major and compatible brands */
  brands: string[];
  /** isobmff: a `meta` box and no movie: a still picture (HEIC, AVIF) */
  heifStill: boolean;
  /** webp: number of animation frames, 0 for a still picture */
  webpFrames: number;
  fileSize: number;
  /** bytes of an ID3 tag in front of the sound */
  tagSize: number;
}

/** random access to a file through a small cache, for parsers that jump around */
class Reader {
  handle: FileHandle;
  size: number;
  private at = 0;
  private window = Buffer.alloc(0);
  constructor(handle: FileHandle, size: number) {
    this.handle = handle;
    this.size = size;
  }
  /** up to `n` bytes at `pos` (fewer at the end of the file) */
  async get(pos: number, n: number): Promise<Buffer> {
    if (pos < this.at || pos + n > this.at + this.window.length) {
      const want = Math.max(n, 64 * 1024);
      const buf = Buffer.alloc(Math.max(0, Math.min(want, this.size - pos)));
      let got = 0;
      while (got < buf.length) {
        const { bytesRead } = await this.handle.read(buf, got, buf.length - got, pos + got);
        if (!bytesRead) break;
        got += bytesRead;
      }
      this.at = pos;
      this.window = buf.subarray(0, got);
    }
    return this.window.subarray(pos - this.at, pos - this.at + n);
  }
}

const ascii = (b: Buffer, at: number, n: number) => b.toString('latin1', at, at + n);

// ---------------------------------------------------------------- raw MPEG audio

const BITRATES: Record<string, number[]> = {
  '1-1': [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  '1-2': [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  '1-3': [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  '2-1': [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  '2-2': [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  '2-3': [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

/** length in bytes of the MPEG audio frame starting at `b[at]`, or 0 if there is none */
function mpegFrame(b: Buffer, at: number): number {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return 0;
  const version = (b[at + 1] >> 3) & 3; // 0: 2.5, 2: 2, 3: 1
  const layer = 4 - ((b[at + 1] >> 1) & 3);
  const bitrate = b[at + 2] >> 4;
  const rateIndex = (b[at + 2] >> 2) & 3;
  if (version === 1 || layer === 4 || bitrate === 0 || bitrate === 15 || rateIndex === 3) return 0;
  const v1 = version === 3;
  const br = BITRATES[`${v1 ? 1 : 2}-${layer}`][bitrate - 1] * 1000;
  const sr = [44100, 48000, 32000][rateIndex] / (v1 ? 1 : version === 2 ? 2 : 4);
  const pad = (b[at + 2] >> 1) & 1;
  if (layer === 1) return (Math.floor((12 * br) / sr) + pad) * 4;
  return Math.floor(((layer === 3 && !v1 ? 72 : 144) * br) / sr) + pad;
}

function adtsFrame(b: Buffer, at: number): number {
  if (at + 7 > b.length || b[at] !== 0xff || (b[at + 1] & 0xf6) !== 0xf0) return 0;
  if (((b[at + 2] >> 2) & 15) > 12) return 0;
  const n = ((b[at + 3] & 3) << 11) | (b[at + 4] << 3) | (b[at + 5] >> 5);
  return n >= 7 ? n : 0;
}

/** three frames in a row (or frames up to the end of the data) make it believable */
function framesAt(b: Buffer, at: number, frame: (b: Buffer, at: number) => number): boolean {
  let pos = at;
  for (let i = 0; i < 3; i++) {
    const n = frame(b, pos);
    if (!n) return i > 0 && pos >= b.length - 8;
    pos += n;
  }
  return true;
}

function rawAudio(head: Buffer): Kind | null {
  if (framesAt(head, 0, adtsFrame)) return 'aac';
  // some files start with padding or the tail of a cut frame
  for (let at = 0; at < Math.min(head.length - 4, 4096); at++) {
    if (head[at] === 0xff && framesAt(head, at, mpegFrame)) return 'mp3';
  }
  return null;
}

// ---------------------------------------------------------------- per container

async function isoBoxes(r: Reader): Promise<{ truncated: boolean; types: Set<string> }> {
  const types = new Set<string>();
  let pos = 0;
  for (let i = 0; i < 100_000 && pos + 8 <= r.size; i++) {
    const h = await r.get(pos, 16);
    let size = h.readUInt32BE(0);
    const type = ascii(h, 4, 4);
    if (!/^[\x20-\x7e]{4}$/.test(type)) break; // junk after the last box
    let header = 8;
    if (size === 1) {
      if (h.length < 16) return { truncated: true, types };
      size = Number(h.readBigUInt64BE(8));
      header = 16;
    } else if (size === 0) size = r.size - pos;
    if (size < header) break;
    types.add(type);
    if (pos + size > r.size) {
      const essential = ['mdat', 'moov', 'moof', 'meta', 'ftyp'].includes(type);
      return { truncated: essential, types };
    }
    pos += size;
  }
  return { truncated: false, types };
}

async function matroskaTruncated(r: Reader): Promise<boolean> {
  /** EBML variable length number; `keep` keeps the marker bit (element ids) */
  const vint = async (pos: number, keep: boolean): Promise<{ value: number; length: number; unknown: boolean } | null> => {
    const b = await r.get(pos, 8);
    if (!b.length || b[0] === 0) return null;
    let length = 1;
    while (!(b[0] & (0x80 >> (length - 1)))) length++;
    if (b.length < length) return null;
    let value = keep ? b[0] : b[0] & (0xff >> length);
    let ones = !keep && value === 0xff >> length;
    for (let i = 1; i < length; i++) {
      value = value * 256 + b[i];
      ones &&= b[i] === 0xff;
    }
    return { value, length, unknown: ones };
  };
  let pos = 0;
  for (let i = 0; i < 4 && pos < r.size; i++) {
    const id = await vint(pos, true);
    if (!id) return false;
    const size = await vint(pos + id.length, false);
    if (!size) return true;
    if (size.unknown) return false; // streamed (MediaRecorder): no size to check against
    const end = pos + id.length + size.length + size.value;
    if (end > r.size) return true;
    if (id.value === 0x18538067) return false;
    pos = end;
  }
  return false;
}

async function pngTruncated(r: Reader): Promise<boolean> {
  let pos = 8;
  for (let i = 0; i < 1_000_000; i++) {
    const h = await r.get(pos, 8);
    if (h.length < 8) return true;
    const length = h.readUInt32BE(0);
    if (pos + 12 + length > r.size) return true;
    if (ascii(h, 4, 4) === 'IEND') return false;
    pos += 12 + length;
  }
  return true;
}

async function jpegTruncated(r: Reader): Promise<boolean> {
  let pos = 2;
  while (pos + 2 <= r.size) {
    const h = await r.get(pos, 4);
    if (h[0] !== 0xff) {
      pos++; // stray bytes between segments are tolerated by every decoder
      continue;
    }
    const marker = h[1];
    if (marker === 0xff) {
      pos++;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9) || marker === 0x00) {
      pos += 2;
      continue;
    }
    if (h.length < 4) return true;
    const length = h.readUInt16BE(2);
    if (pos + 2 + length > r.size) return true;
    pos += 2 + length;
    if (marker === 0xda) break; // the picture data starts
  }
  // inside picture data FF D9 only occurs as the end marker
  let carry = false;
  while (pos < r.size) {
    const b = await r.get(pos, 1 << 20);
    if (!b.length) break;
    if (carry && b[0] === 0xd9) return false;
    if (b.indexOf(Buffer.from([0xff, 0xd9])) >= 0) return false;
    carry = b[b.length - 1] === 0xff;
    pos += b.length;
  }
  return true;
}

async function gifCheck(r: Reader): Promise<'truncated' | 'damaged' | null> {
  const head = await r.get(0, 13);
  if (head.length < 13) return 'truncated';
  const table = (flags: number) => (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0);
  let pos = 13 + table(head[10]);
  const subBlocks = async (): Promise<boolean> => {
    for (;;) {
      const n = await r.get(pos, 1);
      if (!n.length) return false;
      pos += 1 + n[0];
      if (pos > r.size) return false;
      if (n[0] === 0) return true;
    }
  };
  for (let i = 0; i < 10_000_000; i++) {
    const b = await r.get(pos, 11);
    if (!b.length) return null; // whole blocks but no trailer: harmless
    if (b[0] === 0x21) {
      pos += 2;
      if (!(await subBlocks())) return 'truncated';
    } else if (b[0] === 0x2c) {
      if (b.length < 11) return 'truncated';
      pos += 10 + table(b[9]) + 1;
      if (!(await subBlocks())) return 'truncated';
    } else if (b[0] === 0x00) pos++; // stray terminators occur
    else if (b[0] === 0x3b || r.size - pos < 4096) return null; // trailer, or a little junk
    else return 'damaged';
  }
  return null;
}

async function webpInfo(r: Reader): Promise<{ truncated: boolean; frames: number }> {
  const head = await r.get(0, 12);
  if (head.readUInt32LE(4) + 8 > r.size + 1) return { truncated: true, frames: 0 };
  let pos = 12;
  let frames = 0;
  while (pos + 8 <= r.size && frames < 100_000) {
    const h = await r.get(pos, 8);
    const length = h.readUInt32LE(4);
    if (ascii(h, 0, 4) === 'ANMF') frames++;
    pos += 8 + length + (length & 1);
  }
  return { truncated: false, frames };
}

async function bmpTruncated(r: Reader): Promise<boolean> {
  const h = await r.get(0, 34);
  if (h.length < 34) return true;
  if (h.readUInt32LE(14) < 40) return false; // old header: leave it to the decoder
  const width = Math.abs(h.readInt32LE(18)), height = Math.abs(h.readInt32LE(22));
  const bits = h.readUInt16LE(28), compression = h.readUInt32LE(30);
  if (compression !== 0 && compression !== 3) return false;
  return r.size < h.readUInt32LE(10) + Math.floor((bits * width + 31) / 32) * 4 * height;
}

async function tiffTruncated(r: Reader): Promise<boolean> {
  const h = await r.get(0, 8);
  if (h.length < 8) return true;
  const le = h[0] === 0x49;
  const u16 = (b: Buffer, at: number) => (le ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (b: Buffer, at: number) => (le ? b.readUInt32LE(at) : b.readUInt32BE(at));
  if (u16(h, 2) !== 42) return false; // BigTIFF and friends: leave it to the decoder
  const ifd = u32(h, 4);
  if (ifd + 2 > r.size) return true;
  const count = u16(await r.get(ifd, 2), 0);
  const entries = Buffer.from(await r.get(ifd + 2, count * 12));
  if (entries.length < count * 12) return true;
  const values = async (at: number): Promise<number[] | null> => {
    const type = u16(entries, at + 2), n = u32(entries, at + 4);
    const size = type === 3 ? 2 : type === 4 ? 4 : 0;
    if (!size || n > 1_000_000) return [];
    let data = entries.subarray(at + 8, at + 12);
    if (n * size > 4) {
      data = Buffer.from(await r.get(u32(entries, at + 8), n * size));
      if (data.length < n * size) return null;
    }
    return Array.from({ length: n }, (_, i) => (size === 2 ? u16(data, i * 2) : u32(data, i * 4)));
  };
  let offsets: number[] = [], lengths: number[] = [];
  for (let at = 0; at < count * 12; at += 12) {
    const tag = u16(entries, at);
    if (tag !== 273 && tag !== 279 && tag !== 324 && tag !== 325) continue;
    const v = await values(at);
    if (!v) return true;
    if (tag === 273 || tag === 324) offsets = v;
    else lengths = v;
  }
  return offsets.some((o, i) => o + (lengths[i] ?? 0) > r.size);
}

// ---------------------------------------------------------------- the whole question

function kindOf(head: Buffer): Kind | null {
  const at = (s: string, pos = 0) => ascii(head, pos, s.length) === s;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (at('\x89PNG\r\n\x1a\n')) return 'png';
  if (at('GIF87a') || at('GIF89a')) return 'gif';
  if (at('RIFF') && at('WEBP', 8)) return 'webp';
  if (at('RIFF') && at('AVI ', 8)) return 'avi';
  if ((at('RIFF') || at('RF64') || at('BW64')) && at('WAVE', 8)) return 'wav';
  if (at('FORM') && (at('AIFF', 8) || at('AIFC', 8))) return 'aiff';
  if (at('caff')) return 'caf';
  if (at('BM') && head.length > 30 && head.readUInt32LE(6) === 0 && [12, 40, 52, 56, 64, 108, 124].includes(head.readUInt32LE(14))) return 'bmp';
  if (at('II*\0') || at('MM\0*') || at('II+\0') || at('MM\0+')) return 'tiff';
  if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].some((t) => at(t, 4))) return 'isobmff';
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return 'matroska';
  if (at('OggS')) return 'ogg';
  if (at('fLaC')) return 'flac';
  if (head.length >= 4 && head.readUInt32BE(0) === 0x000001ba) return 'mpegps';
  if (at('FLV\x01')) return 'flv';
  if (head.length >= 8 && head.readUInt32BE(0) === 0x3026b275 && head.readUInt32BE(4) === 0x8e66cf11) return 'asf';
  if (at('#!AMR')) return 'amr';
  // transport streams: a sync byte every 188 bytes (192 with timestamps, as cameras write)
  for (const [first, step] of [[0, 188], [4, 192]]) {
    if ([0, 1, 2, 3, 4].every((i) => head[first + i * step] === 0x47)) return 'mpegts';
  }
  return null;
}

/** null when the bytes are not those of any picture, film or sound format we read */
export async function sniff(file: string): Promise<Sniffed | null> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const r = new Reader(handle, size);
    let head = Buffer.from(await r.get(0, 64 * 1024));
    if (head.length < 12) return null;
    let kind = kindOf(head);
    let tagSize = 0;
    if (!kind && ascii(head, 0, 3) === 'ID3' && head.length >= 10) {
      // an ID3 tag (often with a large cover picture) before the sound itself
      const tag = 10 + ((head[6] & 127) << 21 | (head[7] & 127) << 14 | (head[8] & 127) << 7 | (head[9] & 127)) + (head[5] & 16 ? 10 : 0);
      if (tag < size - 4) {
        tagSize = tag;
        head = Buffer.from(await r.get(tag, 64 * 1024));
        kind = ascii(head, 0, 4) === 'fLaC' ? 'flac' : framesAt(head, 0, adtsFrame) ? 'aac' : 'mp3';
      }
    }
    kind ??= rawAudio(head);
    if (!kind) return null;

    const out: Sniffed = { kind, truncated: false, damaged: false, brands: [], heifStill: false, webpFrames: 0, fileSize: size, tagSize };
    if (kind === 'isobmff') {
      if (ascii(head, 4, 4) === 'ftyp') {
        const n = Math.min(head.readUInt32BE(0), head.length);
        for (let at = 8; at + 4 <= n; at += at === 8 ? 8 : 4) out.brands.push(ascii(head, at, 4));
      }
      const boxes = await isoBoxes(r);
      out.truncated = boxes.truncated;
      out.heifStill = boxes.types.has('meta') && !boxes.types.has('moov');
    } else if (kind === 'matroska') out.truncated = await matroskaTruncated(r);
    else if (kind === 'png') out.truncated = await pngTruncated(r);
    else if (kind === 'jpeg') out.truncated = await jpegTruncated(r);
    else if (kind === 'gif') {
      const found = await gifCheck(r);
      out.truncated = found === 'truncated';
      out.damaged = found === 'damaged';
    }
    else if (kind === 'bmp') out.truncated = await bmpTruncated(r);
    else if (kind === 'tiff') out.truncated = await tiffTruncated(r);
    else if (kind === 'webp') {
      const w = await webpInfo(r);
      out.truncated = w.truncated;
      out.webpFrames = w.frames;
    } else if (kind === 'avi') {
      // the first RIFF chunk says how long it is; writers that did not know write 0 or -1
      const n = head.readUInt32LE(4);
      out.truncated = n !== 0 && n !== 0xffffffff && n + 8 > size + 4096;
    }
    return out;
  } finally {
    await handle.close();
  }
}
