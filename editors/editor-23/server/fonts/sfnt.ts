// Reads just enough of a TrueType or OpenType file to tell that it is one, to name it and to
// know which characters it draws. Every offset is checked: the file may be anything.

/** its message is meant for the person who uploaded the file */
export class FontError extends Error {}

export interface SfntInfo {
  ext: 'ttf' | 'otf';
  /** name shown in the font menu; '' when the file does not say */
  name: string;
  /** height of a capital as a share of the em, from the OS/2 table; null when not stated */
  capHeight: number | null;
  /** characters the file draws (a sample of at most a few thousand) */
  codepoints: number[];
}

const BROKEN = 'This font file is damaged and cannot be used.';
const MAX_CODEPOINTS = 6000;

interface Table {
  offset: number;
  length: number;
}

function tables(data: Buffer): { ext: 'ttf' | 'otf'; table: Map<string, Table> } {
  if (data.length < 12) throw new FontError('This is not a TTF or OTF font.');
  const tag = data.toString('latin1', 0, 4);
  if (tag === 'ttcf') throw new FontError('This file holds a collection of fonts. Upload a single TTF or OTF font.');
  if (tag === 'wOFF' || tag === 'wOF2') throw new FontError('Web fonts (WOFF) cannot be used. Upload the TTF or OTF version of the font.');
  if (tag !== '\u0000\u0001\u0000\u0000' && tag !== 'OTTO' && tag !== 'true') throw new FontError('This is not a TTF or OTF font.');
  const count = data.readUInt16BE(4);
  if (count < 4 || count > 200 || data.length < 12 + count * 16) throw new FontError(BROKEN);
  const table = new Map<string, Table>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const offset = data.readUInt32BE(at + 8);
    const length = data.readUInt32BE(at + 12);
    if (offset < 12 + count * 16 || offset + length > data.length) throw new FontError(BROKEN);
    table.set(data.toString('latin1', at, at + 4), { offset, length });
  }
  return { ext: tag === 'OTTO' ? 'otf' : 'ttf', table };
}

function nameOf(t: Buffer): string {
  const count = t.readUInt16BE(2);
  const strings = t.readUInt16BE(4);
  const found = new Map<number, { rank: number; text: string }>();
  for (let i = 0; i < Math.min(count, 500); i++) {
    const at = 6 + i * 12;
    if (at + 12 > t.length) break;
    const platform = t.readUInt16BE(at);
    const language = t.readUInt16BE(at + 4);
    const id = t.readUInt16BE(at + 6);
    if (id !== 1 && id !== 2 && id !== 16 && id !== 17) continue;
    const length = t.readUInt16BE(at + 8);
    const start = strings + t.readUInt16BE(at + 10);
    if (start + length > t.length || length > 400) continue;
    const raw = t.subarray(start, start + length);
    // Windows and Unicode records are UTF-16; English first
    const rank = platform === 3 ? (language === 0x409 ? 3 : 2) : platform === 0 ? 2 : 1;
    let text: string;
    if (platform === 1) text = raw.toString('latin1');
    else text = Buffer.from(raw.subarray(0, length & ~1)).swap16().toString('utf16le');
    text = text.toWellFormed().replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (text && rank > (found.get(id)?.rank ?? 0)) found.set(id, { rank, text });
  }
  const family = (found.get(16) ?? found.get(1))?.text ?? '';
  const style = (found.get(17) ?? found.get(2))?.text ?? '';
  return family && style && !/^(regular|normal|book)$/i.test(style) ? `${family} ${style}` : family;
}

/** the characters of the best Unicode subtable */
function codepointsOf(t: Buffer): number[] {
  const count = t.readUInt16BE(2);
  let best: { offset: number; format: number; rank: number } | null = null;
  for (let i = 0; i < Math.min(count, 100); i++) {
    const at = 4 + i * 8;
    if (at + 8 > t.length) break;
    const platform = t.readUInt16BE(at);
    const offset = t.readUInt32BE(at + 4);
    if (offset + 4 > t.length) continue;
    const format = t.readUInt16BE(offset);
    const rank = format === 12 ? 3 : format === 4 ? 2 : format === 0 || format === 6 ? 1 : 0;
    if (rank && (platform === 0 || platform === 3 || platform === 1) && (!best || rank > best.rank)) best = { offset, format, rank };
  }
  if (!best) throw new FontError('This font has no usable character table.');
  const out: number[] = [];
  const add = (from: number, to: number) => {
    for (let c = from; c <= to && out.length < MAX_CODEPOINTS; c++) if (c >= 32 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff)) out.push(c);
  };
  const o = best.offset;
  if (best.format === 4) {
    const segments = t.readUInt16BE(o + 6) >> 1;
    const ends = o + 14, starts = ends + segments * 2 + 2;
    for (let i = 0; i < segments && out.length < MAX_CODEPOINTS; i++) {
      const start = t.readUInt16BE(starts + i * 2), end = t.readUInt16BE(ends + i * 2);
      if (start !== 0xffff && end >= start) add(start, Math.min(end, 0xfffe));
    }
  } else if (best.format === 12) {
    const groups = t.readUInt32BE(o + 12);
    for (let i = 0; i < Math.min(groups, 20000) && out.length < MAX_CODEPOINTS; i++) {
      const at = o + 16 + i * 12;
      add(t.readUInt32BE(at), t.readUInt32BE(at + 4));
    }
  } else if (best.format === 6) {
    add(t.readUInt16BE(o + 6), t.readUInt16BE(o + 6) + t.readUInt16BE(o + 8) - 1);
  } else {
    for (let c = 32; c < 256; c++) if (t[o + 6 + c]) out.push(c);
  }
  return out;
}

function read(data: Buffer): SfntInfo {
  const { ext, table } = tables(data);
  const need = (tag: string, length: number): Buffer => {
    const t = table.get(tag);
    if (!t || t.length < length) throw new FontError(BROKEN);
    return data.subarray(t.offset, t.offset + t.length);
  };
  const head = need('head', 54);
  if (head.readUInt32BE(12) !== 0x5f0f3cf5) throw new FontError(BROKEN);
  const em = head.readUInt16BE(18);
  if (em < 16 || em > 16384) throw new FontError(BROKEN);
  need('hhea', 36);
  need('hmtx', 4);
  if (!need('maxp', 6).readUInt16BE(4)) throw new FontError(BROKEN);
  if (!(table.has('glyf') && table.has('loca')) && !table.has('CFF ') && !table.has('CFF2')) {
    throw new FontError('This font has no outlines that can be drawn.');
  }
  const codepoints = codepointsOf(need('cmap', 4));
  if (!codepoints.length) throw new FontError('This font has no characters.');
  const os2 = table.get('OS/2');
  let capHeight: number | null = null;
  if (os2 && os2.length >= 90 && data.readUInt16BE(os2.offset) >= 2) {
    const cap = data.readInt16BE(os2.offset + 88) / em;
    if (cap > 0.3 && cap < 1.3) capHeight = cap;
  }
  return { ext, name: table.has('name') ? nameOf(need('name', 6)) : '', capHeight, codepoints };
}

export function readSfnt(data: Buffer): SfntInfo {
  try {
    return read(data);
  } catch (e) {
    if (e instanceof FontError) throw e;
    // a read past the end of a table
    throw new FontError(BROKEN);
  }
}
