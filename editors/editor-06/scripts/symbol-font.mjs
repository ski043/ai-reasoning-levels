// Makes assets/fonts/symbols-all-wght-normal.woff2: arrows, check marks, stars, maths, shapes and playing symbols for
// titles in any font, so that the browser and the server never have to look for them in the fonts of the computer.
// Letters come from Inter, with all its weights; what Inter lacks comes from Noto. Only needed to change the list:
//   get Inter[opsz,wght].ttf, NotoSansMath-Regular.ttf, NotoSansSymbols[wght].ttf and NotoSansSymbols2-Regular.ttf
//   from https://github.com/google/fonts (folder ofl), all under the SIL Open Font License, then
//   node scripts/symbol-font.mjs <inter.ttf> <symbols.ttf> <symbols2.ttf> <math.ttf>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const files = process.argv.slice(2);
if (files.length !== 4) { console.error('Usage: node scripts/symbol-font.mjs <inter.ttf> <symbols.ttf> <symbols2.ttf> <math.ttf>'); process.exit(1); }

/** Blocks to take, from the first file that has the character. Emoji that are always in colour stay with the emoji font. */
const BLOCKS = [[0x2030, 0x205e], [0x2070, 0x209c], [0x20a0, 0x20bf], [0x2100, 0x214f], [0x2150, 0x2189], [0x2190, 0x21ff], [0x2200, 0x22ff], [0x2300, 0x23ff], [0x2460, 0x24ff], [0x25a0, 0x27bf], [0x2900, 0x297f], [0x2b00, 0x2bff]];
/** Inter has only some of the numbers and letters in circles; Noto has them all in one size. */
const INTER_LACKS = [[0x2460, 0x24ff], [0x2776, 0x2793]];
const within = (c, list) => list.some(([a, b]) => c >= a && c <= b);
const wanted = (c) => within(c, BLOCKS) && !/\p{Emoji_Presentation}/u.test(String.fromCodePoint(c));

const EM = 2048;

// ---------------------------------------------------------------- reading

function readFont(path) {
  const file = readFileSync(path), t = {};
  for (let i = 0; i < file.readUInt16BE(4); i++) {
    const o = 12 + i * 16, at = file.readUInt32BE(o + 8);
    t[file.toString('latin1', o, o + 4)] = file.subarray(at, at + file.readUInt32BE(o + 12));
  }
  const long = t.head.readInt16BE(50) === 1, metrics = t.hhea.readUInt16BE(34);
  const place = (g) => (long ? t.loca.readUInt32BE(g * 4) : t.loca.readUInt16BE(g * 2) * 2);
  return {
    t, scale: EM / t.head.readUInt16BE(18), chars: readCmap(t.cmap), axis: t.fvar ? axesOf(t).findIndex((a) => a.toString('latin1', 0, 4) === 'wght') : -1,
    glyph: (g) => t.glyf.subarray(place(g), place(g + 1)),
    metric: (g) => ({ advance: t.hmtx.readUInt16BE(Math.min(g, metrics - 1) * 4), left: g < metrics ? t.hmtx.readInt16BE(g * 4 + 2) : t.hmtx.readInt16BE(metrics * 4 + (g - metrics) * 2) }),
  };
}

function readCmap(c) {
  const map = new Map();
  for (let i = 0; i < c.readUInt16BE(2); i++) {
    const o = c.readUInt32BE(8 + i * 8);
    if (c.readUInt16BE(o) !== 12) continue;
    for (let k = 0; k < c.readUInt32BE(o + 12); k++) {
      const [from, to, first] = [0, 4, 8].map((d) => c.readUInt32BE(o + 16 + k * 12 + d));
      for (let char = from; char <= to; char++) map.set(char, first + char - from);
    }
  }
  if (!map.size) throw new Error('No character table of format 12');
  return map;
}

// ---------------------------------------------------------------- glyphs

const COMPOSITE = { words: 1, xy: 2, scale: 8, more: 32, two: 64, matrix: 128, instructions: 256 };

/** The outline in units of EM, without hints. `partOf` gives the new number of a glyph that it is made of. */
function convert(data, scale, partOf) {
  if (!data.length) return data;
  const count = data.readInt16BE(0), head = Buffer.alloc(10), s = (v) => Math.round(v * scale);
  head.writeInt16BE(count, 0);
  for (let i = 0; i < 4; i++) head.writeInt16BE(s(data.readInt16BE(2 + i * 2)), 2 + i * 2);
  return Buffer.concat([head, count >= 0 ? simple(data, count, s) : composite(data, s, partOf)]);
}

function simple(data, count, s) {
  const ends = data.subarray(10, 10 + count * 2), points = count ? ends.readUInt16BE(count * 2 - 2) + 1 : 0;
  let at = 10 + count * 2 + 2 + data.readUInt16BE(10 + count * 2);
  const flags = [];
  while (flags.length < points) { const f = data[at++]; for (let n = f & 8 ? data[at++] + 1 : 1; n > 0; n--) flags.push(f); }
  const axis = (short, same) => {
    let v = 0;
    return flags.map((f) => {
      if (f & short) v += f & same ? data[at++] : -data[at++]; else if (!(f & same)) { v += data.readInt16BE(at); at += 2; }
      return s(v);
    });
  };
  const xs = axis(2, 16), ys = axis(4, 32), steps = (all) => { const b = Buffer.alloc(all.length * 2); all.forEach((v, i) => b.writeInt16BE(v - (i ? all[i - 1] : 0), i * 2)); return b; };
  // Long form of every coordinate: compression takes care of the size. Bit 6 says that contours overlap.
  return Buffer.concat([ends, Buffer.alloc(2), Buffer.from(flags.map((f) => f & 0x41)), steps(xs), steps(ys)]);
}

function composite(data, s, partOf) {
  const out = [];
  for (let at = 10, flags = COMPOSITE.more; flags & COMPOSITE.more;) {
    flags = data.readUInt16BE(at);
    const words = flags & COMPOSITE.words, moved = flags & COMPOSITE.xy, args = words ? [data.readInt16BE(at + 4), data.readInt16BE(at + 6)] : [data.readInt8(at + 4), data.readInt8(at + 5)];
    if (!moved) throw new Error('Parts that are joined at points are not supported');
    const extra = flags & COMPOSITE.scale ? 2 : flags & COMPOSITE.two ? 4 : flags & COMPOSITE.matrix ? 8 : 0, from = at + (words ? 8 : 6);
    const part = Buffer.alloc(8);
    part.writeUInt16BE((flags | COMPOSITE.words) & ~COMPOSITE.instructions, 0);
    part.writeUInt16BE(partOf(data.readUInt16BE(at + 2)), 2);
    args.forEach((v, i) => part.writeInt16BE(s(v), 4 + i * 2));
    out.push(part, data.subarray(from, from + extra));
    at = from + extra;
  }
  return Buffer.concat(out);
}

// ---------------------------------------------------------------- weights

const axesOf = (t) => Array.from({ length: t.fvar.readUInt16BE(8) }, (_, i) => t.fvar.subarray(t.fvar.readUInt16BE(4) + i * t.fvar.readUInt16BE(10)).subarray(0, 20));

/** Changes of one glyph along the weight axis only; other axes stay at their default. */
function weightChanges({ t: { gvar }, axis, scale }, g) {
  if (!gvar) return Buffer.alloc(0);
  const axes = gvar.readUInt16BE(4), shared = gvar.readUInt32BE(8), long = gvar.readUInt16BE(14) & 1, base = gvar.readUInt32BE(16);
  const place = (i) => base + (long ? gvar.readUInt32BE(20 + i * 4) : gvar.readUInt16BE(20 + i * 2) * 2), d = gvar.subarray(place(g), place(g + 1));
  if (!d.length) return d;
  const flags = d.readUInt16BE(0), kept = [];
  let at = 4, data = d.readUInt16BE(2);
  const points = flags & 0x8000 ? d.subarray(data, (data += pointsLength(d, data))) : Buffer.alloc(0);
  for (let i = 0; i < (flags & 0xfff); i++) {
    const size = d.readUInt16BE(at), index = d.readUInt16BE(at + 2);
    at += 4;
    const tuple = () => { const v = d.subarray(at, at + axes * 2); at += axes * 2; return v; };
    const peak = index & 0x8000 ? tuple() : gvar.subarray(shared + (index & 0xfff) * axes * 2, shared + ((index & 0xfff) + 1) * axes * 2);
    const between = index & 0x4000 ? [tuple(), tuple()] : [], one = (v) => v.subarray(axis * 2, axis * 2 + 2);
    if (Array.from({ length: axes }, (_, k) => k).every((k) => k === axis || peak.readInt16BE(k * 2) === 0)) {
      const body = scaled(d.subarray(data, data + size), index & 0x2000 ? pointsLength(d, data) : 0, scale), head = Buffer.alloc(4);
      head.writeUInt16BE(body.length, 0);
      head.writeUInt16BE(0x8000 | (index & 0x6000), 2);
      kept.push({ head: Buffer.concat([head, one(peak), ...between.map(one)]), body });
    }
    data += size;
  }
  if (!kept.length) return Buffer.alloc(0);
  const start = Buffer.alloc(4), heads = Buffer.concat(kept.map((k) => k.head));
  start.writeUInt16BE((flags & 0x8000) | kept.length, 0);
  start.writeUInt16BE(4 + heads.length, 2);
  return Buffer.concat([start, heads, points, ...kept.map((k) => k.body)]);
}

function pointsLength(d, from) {
  let at = from, count = d[at++];
  if (count & 0x80) count = ((count & 0x7f) << 8) | d[at++];
  while (count > 0) { const run = d[at++], n = (run & 0x7f) + 1; at += run & 0x80 ? 2 * n : n; count -= n; }
  return at - from;
}

/** The same changes for an outline that was enlarged. The first `skip` bytes say which points are meant. */
function scaled(body, skip, scale) {
  if (scale === 1) return body;
  const out = [body.subarray(0, skip)];
  for (let at = skip; at < body.length;) {
    const control = body[at++], n = (control & 0x3f) + 1, words = control & 0x40;
    if (control & 0x80) { out.push(Buffer.from([control])); continue; }
    const run = Buffer.alloc(1 + n * 2);
    run[0] = 0x40 | (n - 1);
    for (let i = 0; i < n; i++) { run.writeInt16BE(Math.round((words ? body.readInt16BE(at) : body.readInt8(at)) * scale), 1 + i * 2); at += words ? 2 : 1; }
    out.push(run);
  }
  return Buffer.concat(out);
}

// ---------------------------------------------------------------- collecting

const fonts = files.map(readFont), [inter] = fonts, { axis } = inter;
const glyphs = [], numbers = new Map(), chars = [];
function take(font, g) {
  const key = `${fonts.indexOf(font)}/${g}`;
  if (numbers.has(key)) return numbers.get(key);
  const n = glyphs.length, m = font.metric(g), glyph = { data: null, advance: Math.round(m.advance * font.scale), left: Math.round(m.left * font.scale), changes: weightChanges(font, g) };
  numbers.set(key, n);
  glyphs.push(glyph);
  glyph.data = convert(font.glyph(g), font.scale, (part) => take(font, part));
  return n;
}
take(inter, 0);
for (const [from, to] of BLOCKS) for (let c = from; c <= to; c++) {
  const font = wanted(c) && fonts.find((f) => f.chars.has(c) && !(f === inter && within(c, INTER_LACKS)));
  if (font) chars.push([c, take(font, font.chars.get(c))]);
}

// ---------------------------------------------------------------- writing

const u16 = (...v) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16BE(x & 0xffff, i * 2)); return b; };
const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
const pad = (b, n) => (b.length % n ? Buffer.concat([b, Buffer.alloc(n - (b.length % n))]) : b);
const changed = (b, edit) => { const c = Buffer.from(b); edit(c); return c; };
/** Parts one after another, and where each begins. */
const chain = (parts, align) => { let at = 0; const starts = [0]; const all = parts.map((p) => { const b = pad(p, align); starts.push((at += b.length)); return b; }); return { data: Buffer.concat(all), starts }; };

function cmapTable() {
  const runs = [];
  for (const [c, g] of chars) { const r = runs.at(-1); if (r && c === r.to + 1 && g === r.glyph + c - r.from) r.to = c; else runs.push({ from: c, to: c, glyph: g }); }
  const ends = [...runs, { from: 0xffff, to: 0xffff, glyph: 0 }], n = ends.length, power = 2 ** Math.floor(Math.log2(n));
  const four = Buffer.concat([u16(4, 16 + n * 8, 0, n * 2, power * 2, Math.log2(power), (n - power) * 2), u16(...ends.map((r) => r.to)), u16(0), u16(...ends.map((r) => r.from)), u16(...ends.map((r) => (r.from === 0xffff ? 1 : r.glyph - r.from))), u16(...ends.map(() => 0))]);
  const twelve = Buffer.concat([u16(12, 0), u32(16 + runs.length * 12, 0, runs.length), ...runs.map((r) => u32(r.from, r.to, r.glyph))]);
  return Buffer.concat([u16(0, 2, 3, 1), u32(20), u16(3, 10), u32(20 + four.length), four, twelve]);
}

function nameTable() {
  const texts = [[0, 'Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter). Copyright 2022 The Noto Project Authors (https://github.com/notofonts).'], [1, 'Rushes Symbols'], [2, 'Regular'], [3, 'Rushes Symbols 1.0'], [4, 'Rushes Symbols'], [5, 'Version 1.000'], [6, 'RushesSymbols'],
    [13, 'This Font Software is licensed under the SIL Open Font License, Version 1.1.'], [14, 'https://openfontlicense.org'], [256, 'Weight']];
  const { data, starts } = chain(texts.map(([, s]) => Buffer.from(s, 'utf16le').swap16()), 1);
  return Buffer.concat([u16(0, texts.length, 6 + texts.length * 12), ...texts.map(([id], i) => u16(3, 1, 0x409, id, starts[i + 1] - starts[i], starts[i])), data]);
}

function avarTable() {
  let at = 8;
  const maps = axesOf(inter.t).map(() => { const n = inter.t.avar.readUInt16BE(at); return inter.t.avar.subarray(at, (at += 2 + n * 4)); });
  return Buffer.concat([u16(1, 0, 0, 1), maps[axis]]);
}

function gvarTable() {
  const { data, starts } = chain(glyphs.map((g) => g.changes), 2), head = 20 + starts.length * 4;
  return Buffer.concat([u16(1, 0, 1, 0), u32(head), u16(glyphs.length, 1), u32(head), u32(...starts), data]);
}

const outlines = chain(glyphs.map((g) => g.data), 4), { t } = inter, most = (at) => Math.max(...fonts.map((f) => f.t.maxp.readUInt16BE(at)));
const tables = [
  ['OS/2', t['OS/2']], ['avar', avarTable()], ['cmap', cmapTable()],
  ['fvar', Buffer.concat([u16(1, 0, 16, 2, 1, 20, 0, 8), changed(axesOf(t)[axis], (b) => b.writeUInt16BE(256, 18))])],
  ['glyf', outlines.data], ['loca', u32(...outlines.starts)], ['gvar', gvarTable()],
  ['head', changed(t.head, (b) => { b.writeUInt32BE(0, 8); b.writeInt16BE(1, 50); })],
  ['hhea', changed(t.hhea, (b) => b.writeUInt16BE(glyphs.length, 34))],
  ['hmtx', Buffer.concat(glyphs.map((g) => u16(g.advance, g.left)))],
  ['maxp', changed(t.maxp, (b) => { b.writeUInt16BE(glyphs.length, 4); for (let at = 6; at < 14; at += 2) b.writeUInt16BE(most(at), at); for (let at = 14; at < 28; at += 2) b.writeUInt16BE(0, at); b.writeUInt16BE(1, 14); b.writeUInt16BE(most(28), 28); b.writeUInt16BE(most(30), 30); })],
  ['name', nameTable()], ['post', Buffer.concat([u32(0x30000), t.post.subarray(4, 32)])],
];

/** WOFF2 with untouched tables; outlines and their places would allow a shorter form (3 = left as they are). */
function woff2() {
  const base128 = (n) => { const b = [n & 127]; while ((n = Math.floor(n / 128))) b.unshift((n & 127) | 128); return Buffer.from(b); };
  const list = Buffer.concat(tables.flatMap(([tag, b]) => [Buffer.from([63 | (tag === 'glyf' || tag === 'loca' ? 0xc0 : 0)]), Buffer.from(tag, 'latin1'), base128(b.length)]));
  const plain = Buffer.concat(tables.map(([, b]) => b)), packed = brotliCompressSync(plain, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT, [constants.BROTLI_PARAM_SIZE_HINT]: plain.length } });
  const size = 12 + tables.length * 16 + tables.reduce((sum, [, b]) => sum + pad(b, 4).length, 0), length = pad(Buffer.concat([Buffer.alloc(48), list, packed]), 4).length;
  return pad(Buffer.concat([Buffer.from('wOF2', 'latin1'), u32(0x10000, length), u16(tables.length, 0), u32(size, packed.length), u16(1, 0), u32(0, 0, 0, 0, 0), list, packed]), 4);
}

const out = fileURLToPath(new URL('../assets/fonts/symbols-all-wght-normal.woff2', import.meta.url)), bytes = woff2();
writeFileSync(out, bytes);
console.log(`${chars.length} characters, ${glyphs.length} glyphs, ${(bytes.length / 1024).toFixed(0)} KB`);
