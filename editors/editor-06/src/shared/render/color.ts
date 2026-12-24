// Colour: turns adjustments, looks and imported tables into one 33^3 table per item.
import type { ColorAdjust, Project } from '../types';
import type { Lut } from './env';
import { adjustFunction, clamp01, mix, type ColorFn, type Rgb } from './grading';
import { LOOK_FUNCTIONS } from './looks';

const LUT_SIZE = 33;
/** An eighth of the work. */
const DRAFT_SIZE = 17;

const cache = new Map<string, Lut>();
const CACHE_SIZE = 48;

/** Builds (or finds) the table for `key`. */
export function tableFor(key: string, fn: ColorFn, size = LUT_SIZE): Lut {
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const n = size, data = new Uint8Array(n ** 3 * 3);
  for (let b = 0, o = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const c = fn([r / (n - 1), g / (n - 1), b / (n - 1)]);
    for (let i = 0; i < 3; i++) data[o++] = Math.round(clamp01(c[i]) * 255);
  }
  const lut = { size: n, data, key };
  cache.set(key, lut);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return lut;
}

export interface Table { size: number; data: Uint8Array }

/** Reads a grid of rgb triples at any colour, blending between its entries. `unit` is the size of one step in `data`. */
function sampleGrid(size: number, data: ArrayLike<number>, unit: number, c: Rgb): Rgb {
  const m = size - 1;
  const R = clamp01(c[0]) * m, G = clamp01(c[1]) * m, B = clamp01(c[2]) * m;
  const r0 = Math.min(m - 1, Math.floor(R)), g0 = Math.min(m - 1, Math.floor(G)), b0 = Math.min(m - 1, Math.floor(B));
  const fr = R - r0, fg = G - g0, fb = B - b0;
  const out: Rgb = [0, 0, 0];
  for (let i = 0; i < 8; i++) {
    const w = (i & 1 ? fr : 1 - fr) * (i & 2 ? fg : 1 - fg) * (i & 4 ? fb : 1 - fb) * unit;
    if (!w) continue;
    const at = (r0 + (i & 1) + (g0 + ((i >> 1) & 1)) * size + (b0 + (i >> 2)) * size * size) * 3;
    out[0] += data[at] * w; out[1] += data[at + 1] * w; out[2] += data[at + 2] * w;
  }
  return out;
}
export const sampleTable = (t: Table, c: Rgb): Rgb => sampleGrid(t.size, t.data, 1 / 255, c);

const decoded = new WeakMap<object, Table | null>();
let tableIds = 0;
const tableKeys = new WeakMap<object, string>();

function projectTable(entry: { size: number; data: string } | undefined): Table | null {
  if (!entry) return null;
  let t = decoded.get(entry);
  if (t === undefined) {
    const bytes = Uint8Array.from(atob(entry.data), (c) => c.charCodeAt(0));
    t = entry.size >= 2 && bytes.length === entry.size ** 3 * 3 ? { size: entry.size, data: bytes } : null;
    decoded.set(entry, t);
    tableKeys.set(entry, `t${++tableIds}`);
  }
  return t;
}

/** One table for everything an item does to colour: imported table first, then the sliders, then the look. */
export function colorTable(item: { color?: ColorAdjust; look?: { id: string; amount: number }; lut?: { id: string; amount: number } }, project: Pick<Project, 'luts'>, draft = false): Lut | null {
  const entry = item.lut && item.lut.amount > 0 ? project.luts?.[item.lut.id] : undefined;
  const table = projectTable(entry);
  const adjust = adjustFunction(item.color);
  const look = item.look && item.look.amount > 0 ? LOOK_FUNCTIONS[item.look.id] : undefined;
  if (!table && !adjust && !look) return null;
  const key = (draft ? 'draft ' : '') + JSON.stringify([table && entry ? [tableKeys.get(entry), item.lut!.amount] : 0, adjust ? item.color : 0, look ? item.look : 0]);
  return tableFor(key, (input) => {
    let c = input;
    if (table) c = blend(c, sampleTable(table, c), item.lut!.amount);
    if (adjust) c = adjust(c);
    if (look) { c = c.map(clamp01) as Rgb; c = blend(c, look(c), item.look!.amount); }
    return c;
  }, draft ? DRAFT_SIZE : LUT_SIZE);
}

const blend = (a: Rgb, b: Rgb, t: number): Rgb => (t >= 1 ? b : [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]);

/**
 * Reads a .cube file. Some hold two tables, as DaVinci Resolve writes them: first a one-dimensional one, the shaper, and
 * then the three-dimensional one that goes on with its result. Throws an Error with a message for people when the file
 * cannot be used.
 */
export function parseCube(text: string): Table & { title: string } {
  let size = 0, one = 0, title = '';
  /** What the inputs of a table go from and to. DOMAIN_MIN and DOMAIN_MAX are about the first table of the file. */
  const domain: Range = { min: [0, 0, 0], max: [1, 1, 1] };
  let range1: Range | null = null, range3: Range | null = null;
  const values: number[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const words = line.split(/\s+/), head = words[0].toUpperCase(), numbers = () => words.slice(1).map(Number) as Rgb;
    const range = (): Range => { const [a, b] = numbers(); return { min: [a, a, a], max: [b, b, b] }; };
    if (head === 'TITLE') title = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (head === 'LUT_3D_SIZE') size = Number(words[1]);
    else if (head === 'LUT_1D_SIZE') one = Number(words[1]);
    else if (head === 'DOMAIN_MIN') domain.min = numbers();
    else if (head === 'DOMAIN_MAX') domain.max = numbers();
    else if (head === 'LUT_3D_INPUT_RANGE') range3 = range();
    else if (head === 'LUT_1D_INPUT_RANGE') range1 = range();
    else if (/^[-+.\d]/.test(head)) for (const w of words) values.push(Number(w));
  }
  const valid = (n: number, limit: number) => n === 0 || (Number.isInteger(n) && n >= 2 && n <= limit);
  if (!(size || one) || !valid(size, 129) || !valid(one, 65536)) throw new Error('This is not a .cube colour table.');
  const count = one + (size && size ** 3);
  if (values.length < count * 3 || values.some((v) => !Number.isFinite(v))) throw new Error('This .cube file is incomplete or damaged.');
  const in1 = range1 ?? domain, in3 = range3 ?? (one ? UNIT : domain);
  const simple = size && !one && size <= LUT_SIZE && in3.min.every((v) => v === 0) && in3.max.every((v) => v === 1);
  if (simple) return { title, size, data: Uint8Array.from(values.slice(0, count * 3), (v) => Math.round(clamp01(v) * 255)) };

  // Everything else is brought to the usual form.
  const n = LUT_SIZE, data = new Uint8Array(n ** 3 * 3), grid = one ? values.slice(one * 3) : values;
  const at = ({ min, max }: Range, v: number, c: number) => clamp01((v - min[c]) / (max[c] - min[c] || 1));
  const curve = (v: number, c: number) => {
    const p = at(in1, v, c) * (one - 1), i = Math.min(one - 2, Math.floor(p));
    return mix(values[i * 3 + c], values[(i + 1) * 3 + c], p - i);
  };
  for (let b = 0, o = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    let c: Rgb = [r / (n - 1), g / (n - 1), b / (n - 1)];
    if (one) c = c.map(curve) as Rgb;
    if (size) c = sampleGrid(size, grid, 1, c.map((v, i) => at(in3, v, i)) as Rgb);
    for (let i = 0; i < 3; i++) data[o++] = Math.round(clamp01(c[i]) * 255);
  }
  return { title, size: n, data };
}
interface Range { min: Rgb; max: Rgb }
const UNIT: Range = { min: [0, 0, 0], max: [1, 1, 1] };

/** The bytes of a table as text for `project.luts`. */
export function encodeTable(t: Table): { size: number; data: string } {
  let s = '';
  for (let i = 0; i < t.data.length; i += 8192) s += String.fromCharCode(...t.data.subarray(i, i + 8192));
  return { size: t.size, data: btoa(s) };
}
