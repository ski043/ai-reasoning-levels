// Builds yuv-wasm.ts, the SIMD kernels behind ../yuv.ts. Only needed after changing the code below:
//   npx -y -p wabt@1.0.39 node src/server/export/wasm/build.mjs
// All kernels work on one row. They read and write whole blocks, so rows need some room behind them.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const i16 = (v) => `(v128.const i16x8 ${Array(8).fill(v).join(' ')})`;
const i32 = (v) => `(v128.const i32x4 ${Array(4).fill(v).join(' ')})`;
const get = (n) => `(local.get $${n})`;
const set = (n, v) => `(local.set $${n} ${v})`;
const mul = (a, k) => `(i16x8.q15mulr_sat_s ${a} ${i16(k)})`;
const q15 = (x) => Math.round(x * 32768);

// BT.709, limited range.
const LUMA = [q15(0.182586), q15(0.614231), q15(0.062007)];
const CB = [q15(-0.100644), q15(-0.338572), q15(0.439216)];
const CR = [q15(0.439216), q15(-0.398942), q15(-0.040274)];
const weights = ([r, g, b]) => `(v128.const i16x8 ${r} ${g} ${b} 0 ${r} ${g} ${b} 0)`;

/** From two vectors of [r+g | b | r+g | b] sums to four totals. */
const total = (a, b) => `(i32x4.add
      (i8x16.shuffle 0 1 2 3 8 9 10 11 16 17 18 19 24 25 26 27 ${a} ${b})
      (i8x16.shuffle 4 5 6 7 12 13 14 15 20 21 22 23 28 29 30 31 ${a} ${b}))`;

// ---- YUV to RGB. Chroma arrives 8 times as large (see "upright"), luma as bytes; the sums have 6 fraction bits.
const toRgbHalf = (n, half) => `
    ${set('l', mul(`(i16x8.shl (i16x8.sub (i16x8.extend_${half}_i8x16_u ${get('y')}) ${i16(16)}) (i32.const 7))`, q15(1.164384 / 2)))}
    ${set('cu', `(i16x8.shl (i16x8.sub ${get(`u${n}`)} ${i16(1024)}) (i32.const 5))`)}
    ${set('cv', `(i16x8.shl (i16x8.sub ${get(`v${n}`)} ${i16(1024)}) (i32.const 5))`)}
    ${set(`r${n}`, `(i16x8.shr_s (i16x8.add_sat_s (i16x8.add_sat_s ${get('l')} ${mul(get('cv'), q15(1.792741 / 4))}) ${i16(32)}) (i32.const 6))`)}
    ${set(`g${n}`, `(i16x8.shr_s (i16x8.add_sat_s (i16x8.sub_sat_s (i16x8.sub_sat_s ${get('l')} ${mul(get('cu'), q15(0.213249 / 4))}) ${mul(get('cv'), q15(0.532909 / 4))}) ${i16(32)}) (i32.const 6))`)}
    ${set(`b${n}`, `(i16x8.shr_s (i16x8.add_sat_s (i16x8.add_sat_s ${get('l')} ${mul(get('cu'), q15(2.112402 / 4))}) ${i16(32)}) (i32.const 6))`)}`;
const zip8 = (half, a, b) => `(i8x16.shuffle ${Array.from({ length: 8 }, (_, i) => `${i + half * 8} ${i + half * 8 + 16}`).join(' ')} ${a} ${b})`;
const zip16 = (half, a, b) => `(i8x16.shuffle ${Array.from({ length: 4 }, (_, i) => { const o = (i + half * 4) * 2; return `${o} ${o + 1} ${o + 16} ${o + 17}`; }).join(' ')} ${a} ${b})`;

// ---- RGB to chroma: [1 2 1] across, both rows, for samples that sit on the even pixels.
/** Pixels 0 and 2 (or 1 and 3) of a load, as 16 bit. */
const pick = (first, v) => `(i8x16.shuffle ${[first, first + 2].flatMap((p) => [0, 1, 2, 3].flatMap((c) => [p * 4 + c, 16])).join(' ')} ${v} ${i32(0)})`;
const pairSum = (into, offset) => `
    ${set('a', `(v128.load offset=${offset} (i32.sub ${get('r0')} (i32.const 4)))`)}
    ${set('b', `(v128.load offset=${offset} (i32.sub ${get('r1')} (i32.const 4)))`)}
    ${set('s', `(i16x8.add ${pick(0, get('a'))} ${pick(0, get('b'))})`)}
    ${set('m', `(i16x8.add ${pick(1, get('a'))} ${pick(1, get('b'))})`)}
    ${set('a', `(v128.load offset=${offset + 4} ${get('r0')})`)}
    ${set('b', `(v128.load offset=${offset + 4} ${get('r1')})`)}
    ${set(into, `(i16x8.add (i16x8.add ${get('s')} (i16x8.shl ${get('m')} (i32.const 1))) (i16x8.add ${pick(0, get('a'))} ${pick(0, get('b'))}))`)}`;
const chroma = (k) => `(i32x4.shr_s (i32x4.add ${total(`(i32x4.dot_i16x8_s ${get('p')} ${weights(k)})`, `(i32x4.dot_i16x8_s ${get('q')} ${weights(k)})`)} ${i32(128.5 * 2 ** 18)}) (i32.const 18))`;
const narrow = (v) => `(i8x16.narrow_i16x8_u (i16x8.narrow_i32x4_s ${v} ${v}) ${i32(0)})`;

const luma4 = (offset) => `(i32x4.shr_u (i32x4.add ${total(
  `(i32x4.dot_i16x8_s (v128.load8x8_u offset=${offset} ${get('src')}) ${weights(LUMA)})`,
  `(i32x4.dot_i16x8_s (v128.load8x8_u offset=${offset + 8} ${get('src')}) ${weights(LUMA)})`)} ${i32(16.5 * 2 ** 15)}) (i32.const 15))`;

const step = (n, by) => set(n, `(i32.add ${get(n)} (i32.const ${by}))`);
const loop = (counter, end, body) => `(block $done (loop $next (br_if $done (i32.ge_u ${get(counter)} ${get(end)})) ${body} (br $next)))`;

const wat = `(module
  (memory (export "memory") 1)

  ;; Three parts of the nearer chroma row and one of the other: where a luma row lies between them. Results are 16 bit.
  (func (export "upright") (param $near i32) (param $far i32) (param $dst i32) (param $end i32)
    (local $a v128) (local $b v128)
    ${loop('dst', 'end', `
    ${set('a', `(v128.load8x8_u ${get('near')})`)}
    ${set('b', `(v128.load8x8_u ${get('far')})`)}
    (v128.store ${get('dst')} (i16x8.add (i16x8.add ${get('a')} (i16x8.shl ${get('a')} (i32.const 1))) ${get('b')}))
    ${step('near', 8)} ${step('far', 8)} ${step('dst', 16)}`)})

  ;; 16 pixels at a time. Chroma samples sit on the even pixels; odd ones are the mean of their neighbours.
  (func (export "toRgba") (param $py i32) (param $pu i32) (param $pv i32) (param $dst i32) (param $end i32)
    (local $y v128) (local $a v128) (local $b v128) (local $l v128) (local $cu v128) (local $cv v128)
    ${['u0', 'u1', 'v0', 'v1', 'r0', 'r1', 'g0', 'g1', 'b0', 'b1', 'rg', 'ba'].map((n) => `(local $${n} v128)`).join(' ')}
    ${loop('dst', 'end', `
    ${set('y', `(v128.load ${get('py')})`)}
    ${['u', 'v'].map((c) => `
    ${set('a', `(v128.load ${get(`p${c}`)})`)}
    ${set('b', `(i16x8.add ${get('a')} (v128.load offset=2 ${get(`p${c}`)}))`)}
    ${set('a', `(i16x8.shl ${get('a')} (i32.const 1))`)}
    ${set(`${c}0`, zip16(0, get('a'), get('b')))}
    ${set(`${c}1`, zip16(1, get('a'), get('b')))}`).join('')}
    ${toRgbHalf(0, 'low')}
    ${toRgbHalf(1, 'high')}
    ${set('r0', `(i8x16.narrow_i16x8_u ${get('r0')} ${get('r1')})`)}
    ${set('g0', `(i8x16.narrow_i16x8_u ${get('g0')} ${get('g1')})`)}
    ${set('b0', `(i8x16.narrow_i16x8_u ${get('b0')} ${get('b1')})`)}
    ${[0, 1].map((h) => `
    ${set('rg', zip8(h, get('r0'), get('g0')))}
    ${set('ba', zip8(h, get('b0'), i32(-1)))}
    (v128.store offset=${h * 32} ${get('dst')} ${zip16(0, get('rg'), get('ba'))})
    (v128.store offset=${h * 32 + 16} ${get('dst')} ${zip16(1, get('rg'), get('ba'))})`).join('')}
    ${step('py', 16)} ${step('pu', 16)} ${step('pv', 16)} ${step('dst', 64)}`)})

  ;; 16 pixels at a time.
  (func (export "luma") (param $src i32) (param $dst i32) (param $end i32)
    ${loop('dst', 'end', `
    (v128.store ${get('dst')} (i8x16.narrow_i16x8_u
      (i16x8.narrow_i32x4_s ${luma4(0)} ${luma4(16)})
      (i16x8.narrow_i32x4_s ${luma4(32)} ${luma4(48)})))
    ${step('src', 64)} ${step('dst', 16)}`)})

  ;; Four samples at a time, from two rows of pixels. Reads one pixel before the row.
  (func (export "chroma") (param $r0 i32) (param $r1 i32) (param $du i32) (param $dv i32) (param $end i32)
    (local $a v128) (local $b v128) (local $s v128) (local $m v128) (local $p v128) (local $q v128) (local $c v128)
    ${loop('du', 'end', `
    ${pairSum('p', 0)}
    ${pairSum('q', 16)}
    ${set('c', chroma(CB))}
    (v128.store32_lane 0 ${get('du')} ${narrow(get('c'))})
    ${set('c', chroma(CR))}
    (v128.store32_lane 0 ${get('dv')} ${narrow(get('c'))})
    ${step('r0', 32)} ${step('r1', 32)} ${step('du', 4)} ${step('dv', 4)}`)})
)`;

const work = mkdtempSync(join(tmpdir(), 'rushes-wasm-'));
try {
  writeFileSync(join(work, 'yuv.wat'), wat);
  execFileSync('wat2wasm', [join(work, 'yuv.wat'), '-o', join(work, 'yuv.wasm')], { stdio: 'inherit' });
  const bytes = readFileSync(join(work, 'yuv.wasm'));
  writeFileSync(new URL('./yuv-wasm.ts', import.meta.url), `// Generated by wasm/build.mjs. Do not edit.\nexport const YUV_WASM =\n  '${bytes.toString('base64')}';\n`);
  console.log(`yuv-wasm.ts: ${bytes.length} bytes`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
