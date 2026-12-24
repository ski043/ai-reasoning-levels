// Builds pixels-wasm.ts, the SIMD kernels behind ../pixels.ts. Only needed after changing the code below:
//   npx -y -p wabt@1.0.39 node src/shared/render/wasm/build.mjs
// The kernels work on straight-alpha RGBA bytes. Memory layout and tables are set up by ../pixels.ts.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const splat = (v) => `(v128.const f32x4 ${v} ${v} ${v} ${v})`;
const lerp = (a, b, f) => `(i16x8.add ${a} (i16x8.q15mulr_sat_s (i16x8.sub ${b} ${a}) ${f}))`;

/**
 * Table lookup of one pixel, blended along blue and green. Leaves [red floor | red ceil] in $c${i} and the red
 * fraction in $f${i}. Table entries are 4 x i16 with 6 fraction bits; $tab holds {address, fraction} per channel value.
 */
const cell = (i) => `
    (local.set $p (i32.load offset=${i * 4} (local.get $src)))
    (local.set $r (i32.add (local.get $tab) (i32.shl (i32.and (local.get $p) (i32.const 255)) (i32.const 3))))
    (local.set $g (i32.add (local.get $tab) (i32.and (i32.shr_u (local.get $p) (i32.const 5)) (i32.const 2040))))
    (local.set $b (i32.add (local.get $tab) (i32.and (i32.shr_u (local.get $p) (i32.const 13)) (i32.const 2040))))
    (local.set $at (i32.add (i32.add (i32.load (local.get $r)) (i32.load offset=2048 (local.get $g))) (i32.load offset=4096 (local.get $b))))
    (local.set $f${i} (v128.load16_splat offset=4 (local.get $r)))
    (local.set $fg (v128.load16_splat offset=2052 (local.get $g)))
    (local.set $fb (v128.load16_splat offset=4100 (local.get $b)))
    (local.set $v0 (v128.load (local.get $at)))
    (local.set $v1 (v128.load (i32.add (local.get $at) (local.get $sg))))
    (local.set $at (i32.add (local.get $at) (local.get $sb)))
    (local.set $v2 (v128.load (local.get $at)))
    (local.set $v3 (v128.load (i32.add (local.get $at) (local.get $sg))))
    (local.set $v0 ${lerp('(local.get $v0)', '(local.get $v2)', '(local.get $fb)')})
    (local.set $v1 ${lerp('(local.get $v1)', '(local.get $v3)', '(local.get $fb)')})
    (local.set $c${i} ${lerp('(local.get $v0)', '(local.get $v1)', '(local.get $fg)')})`;

const wat = `(module
  (memory (export "memory") 32)

  ;; Trilinear 3D table, two pixels at a time.
  (func (export "lut") (param $src i32) (param $dst i32) (param $end i32) (param $tab i32) (param $sg i32) (param $sb i32)
    (local $p i32) (local $r i32) (local $g i32) (local $b i32) (local $at i32)
    (local $f0 v128) (local $f1 v128) (local $fg v128) (local $fb v128) (local $c0 v128) (local $c1 v128)
    (local $v0 v128) (local $v1 v128) (local $v2 v128) (local $v3 v128)
    (block $done (loop $next
    (br_if $done (i32.ge_u (local.get $src) (local.get $end)))
    ${cell(0)}
    ${cell(1)}
    (local.set $v0 (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $c0) (local.get $c1)))
    (local.set $v1 (i8x16.shuffle 8 9 10 11 12 13 14 15 24 25 26 27 28 29 30 31 (local.get $c0) (local.get $c1)))
    (local.set $v2 (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23 (local.get $f0) (local.get $f1)))
    (local.set $v0 (i16x8.shr_s (i16x8.add ${lerp('(local.get $v0)', '(local.get $v1)', '(local.get $v2)')} (v128.const i16x8 32 32 32 32 32 32 32 32)) (i32.const 6)))
    (v128.store64_lane 0 (local.get $dst)
      (v128.bitselect (v128.load64_zero (local.get $src)) (i8x16.narrow_i16x8_u (local.get $v0) (local.get $v0)) (v128.const i32x4 0xff000000 0xff000000 0xff000000 0xff000000)))
    (local.set $src (i32.add (local.get $src) (i32.const 8)))
    (local.set $dst (i32.add (local.get $dst) (i32.const 8)))
    (br $next))))

  ;; One byte table per channel.
  (func (export "curve") (param $src i32) (param $dst i32) (param $end i32) (param $tab i32)
    (local $p i32)
    (block $done (loop $next
    (br_if $done (i32.ge_u (local.get $src) (local.get $end)))
    (local.set $p (i32.load (local.get $src)))
    (i32.store (local.get $dst) (i32.or (i32.or
      (i32.load8_u (i32.add (local.get $tab) (i32.and (local.get $p) (i32.const 255))))
      (i32.shl (i32.load8_u offset=256 (i32.add (local.get $tab) (i32.and (i32.shr_u (local.get $p) (i32.const 8)) (i32.const 255)))) (i32.const 8)))
      (i32.or
      (i32.shl (i32.load8_u offset=512 (i32.add (local.get $tab) (i32.and (i32.shr_u (local.get $p) (i32.const 16)) (i32.const 255)))) (i32.const 16))
      (i32.and (local.get $p) (i32.const 0xff000000)))))
    (local.set $src (i32.add (local.get $src) (i32.const 4)))
    (local.set $dst (i32.add (local.get $dst) (i32.const 4)))
    (br $next))))

  ;; Red comes from d0 bytes away, blue from d1, green stays; alpha is the largest of the three. One row.
  (func (export "split") (param $src i32) (param $dst i32) (param $end i32) (param $d0 i32) (param $d1 i32)
    (local $a v128) (local $b v128) (local $c v128)
    (block $done (loop $next
    (br_if $done (i32.ge_u (local.get $src) (local.get $end)))
    (local.set $a (v128.load (i32.add (local.get $src) (local.get $d0))))
    (local.set $b (v128.load (i32.add (local.get $src) (local.get $d1))))
    (local.set $c (v128.load (local.get $src)))
    (v128.store (local.get $dst) (v128.or (v128.or
      (v128.and (local.get $a) (v128.const i32x4 0xff 0xff 0xff 0xff))
      (v128.and (local.get $b) (v128.const i32x4 0xff0000 0xff0000 0xff0000 0xff0000)))
      (v128.or
      (v128.and (local.get $c) (v128.const i32x4 0xff00 0xff00 0xff00 0xff00))
      (v128.and (i8x16.max_u (local.get $c) (i8x16.max_u (local.get $a) (local.get $b))) (v128.const i32x4 0xff000000 0xff000000 0xff000000 0xff000000)))))
    (local.set $src (i32.add (local.get $src) (i32.const 16)))
    (local.set $dst (i32.add (local.get $dst) (i32.const 16)))
    (br $next))))

  ;; c + k * (c - average of the four neighbours). $k has 6 fraction bits. One row; the four offsets are in bytes.
  (func (export "sharpen") (param $src i32) (param $dst i32) (param $end i32) (param $n i32) (param $s i32) (param $w i32) (param $e i32) (param $k i32)
    (local $c v128) (local $m v128) (local $kv v128)
    (local.set $kv (i16x8.splat (local.get $k)))
    (block $done (loop $next
    (br_if $done (i32.ge_u (local.get $src) (local.get $end)))
    (local.set $c (v128.load (local.get $src)))
    (local.set $m (i8x16.avgr_u
      (i8x16.avgr_u (v128.load (i32.add (local.get $src) (local.get $n))) (v128.load (i32.add (local.get $src) (local.get $s))))
      (i8x16.avgr_u (v128.load (i32.add (local.get $src) (local.get $w))) (v128.load (i32.add (local.get $src) (local.get $e))))))
    (v128.store (local.get $dst) (v128.bitselect (local.get $c) (i8x16.narrow_i16x8_u
      (i16x8.add (i16x8.extend_low_i8x16_u (local.get $c)) (i16x8.shr_s (i16x8.add (i16x8.mul (local.get $kv)
        (i16x8.sub (i16x8.extend_low_i8x16_u (local.get $c)) (i16x8.extend_low_i8x16_u (local.get $m)))) (v128.const i16x8 32 32 32 32 32 32 32 32)) (i32.const 6)))
      (i16x8.add (i16x8.extend_high_i8x16_u (local.get $c)) (i16x8.shr_s (i16x8.add (i16x8.mul (local.get $kv)
        (i16x8.sub (i16x8.extend_high_i8x16_u (local.get $c)) (i16x8.extend_high_i8x16_u (local.get $m)))) (v128.const i16x8 32 32 32 32 32 32 32 32)) (i32.const 6))))
      (v128.const i32x4 0xff000000 0xff000000 0xff000000 0xff000000)))
    (local.set $src (i32.add (local.get $src) (i32.const 16)))
    (local.set $dst (i32.add (local.get $dst) (i32.const 16)))
    (br $next))))

  ;; Chroma key. The distance is measured on chroma smoothed over the neighbours, because video stores colour at half
  ;; size. Colour is 0..255, chroma centred on 0. ku,kv: key; du,dv: key direction; lo, inv: soft edge; spill.
  (func (export "chroma") (param $src i32) (param $dst i32) (param $end i32) (param $n i32) (param $s i32)
    (param $ku f32) (param $kv f32) (param $du f32) (param $dv f32) (param $lo f32) (param $inv f32) (param $spill f32)
    (local $c v128) (local $m v128) (local $r v128) (local $g v128) (local $b v128) (local $u v128) (local $v v128) (local $y v128) (local $a v128) (local $x v128) (local $k v128)
    (local.set $k (f32x4.splat (f32.max (f32.const 1) (f32.add (f32.mul (local.get $ku) (local.get $du)) (f32.mul (local.get $kv) (local.get $dv))))))
    (block $done (loop $next
    (br_if $done (i32.ge_u (local.get $src) (local.get $end)))
    (local.set $c (v128.load (local.get $src)))
    (local.set $m (i8x16.avgr_u (local.get $c) (i8x16.avgr_u
      (i8x16.avgr_u (v128.load (i32.add (local.get $src) (local.get $n))) (v128.load (i32.add (local.get $src) (local.get $s))))
      (i8x16.avgr_u (v128.load (i32.sub (local.get $src) (i32.const 4))) (v128.load offset=4 (local.get $src))))))
    ;; smoothed chroma
    (local.set $r (f32x4.convert_i32x4_u (v128.and (local.get $m) (v128.const i32x4 255 255 255 255))))
    (local.set $g (f32x4.convert_i32x4_u (v128.and (i32x4.shr_u (local.get $m) (i32.const 8)) (v128.const i32x4 255 255 255 255))))
    (local.set $b (f32x4.convert_i32x4_u (v128.and (i32x4.shr_u (local.get $m) (i32.const 16)) (v128.const i32x4 255 255 255 255))))
    (local.set $u (f32x4.sub (f32x4.add (f32x4.mul (local.get $r) ${splat(-0.1146)}) (f32x4.mul (local.get $b) ${splat(0.5)})) (f32x4.mul (local.get $g) ${splat(0.3854)})))
    (local.set $v (f32x4.sub (f32x4.sub (f32x4.mul (local.get $r) ${splat(0.5)}) (f32x4.mul (local.get $g) ${splat(0.4542)})) (f32x4.mul (local.get $b) ${splat(0.0458)})))
    ;; a brighter part of the screen has the same hue with more chroma: compare it at the strength of the key
    (local.set $x (f32x4.div (local.get $k) (f32x4.pmax (local.get $k) (f32x4.add (f32x4.mul (local.get $u) (f32x4.splat (local.get $du))) (f32x4.mul (local.get $v) (f32x4.splat (local.get $dv)))))))
    (local.set $u (f32x4.mul (local.get $u) (local.get $x)))
    (local.set $v (f32x4.mul (local.get $v) (local.get $x)))
    (local.set $u (f32x4.sub (local.get $u) (f32x4.splat (local.get $ku))))
    (local.set $v (f32x4.sub (local.get $v) (f32x4.splat (local.get $kv))))
    (local.set $a (f32x4.mul (f32x4.sub (f32x4.sqrt (f32x4.add (f32x4.mul (local.get $u) (local.get $u)) (f32x4.mul (local.get $v) (local.get $v)))) (f32x4.splat (local.get $lo))) (f32x4.splat (local.get $inv))))
    (local.set $a (f32x4.pmin (f32x4.pmax (local.get $a) ${splat(0)}) ${splat(1)}))
    (local.set $a (f32x4.mul (f32x4.mul (local.get $a) (local.get $a)) (f32x4.sub ${splat(3)} (f32x4.add (local.get $a) (local.get $a)))))
    ;; spill: take the part of the pixel's own chroma that points at the key colour away
    (local.set $r (f32x4.convert_i32x4_u (v128.and (local.get $c) (v128.const i32x4 255 255 255 255))))
    (local.set $g (f32x4.convert_i32x4_u (v128.and (i32x4.shr_u (local.get $c) (i32.const 8)) (v128.const i32x4 255 255 255 255))))
    (local.set $b (f32x4.convert_i32x4_u (v128.and (i32x4.shr_u (local.get $c) (i32.const 16)) (v128.const i32x4 255 255 255 255))))
    (local.set $u (f32x4.sub (f32x4.add (f32x4.mul (local.get $r) ${splat(-0.1146)}) (f32x4.mul (local.get $b) ${splat(0.5)})) (f32x4.mul (local.get $g) ${splat(0.3854)})))
    (local.set $v (f32x4.sub (f32x4.sub (f32x4.mul (local.get $r) ${splat(0.5)}) (f32x4.mul (local.get $g) ${splat(0.4542)})) (f32x4.mul (local.get $b) ${splat(0.0458)})))
    (local.set $x (f32x4.mul (f32x4.splat (local.get $spill)) (f32x4.pmax ${splat(0)} (f32x4.add (f32x4.mul (local.get $u) (f32x4.splat (local.get $du))) (f32x4.mul (local.get $v) (f32x4.splat (local.get $dv)))))))
    (local.set $u (f32x4.mul (local.get $x) (f32x4.splat (local.get $du))))
    (local.set $v (f32x4.mul (local.get $x) (f32x4.splat (local.get $dv))))
    (local.set $r (f32x4.sub (local.get $r) (f32x4.mul (local.get $v) ${splat(1.5748)})))
    (local.set $g (f32x4.add (local.get $g) (f32x4.add (f32x4.mul (local.get $u) ${splat(0.1873)}) (f32x4.mul (local.get $v) ${splat(0.4681)}))))
    (local.set $b (f32x4.sub (local.get $b) (f32x4.mul (local.get $u) ${splat(1.8556)})))
    (local.set $y (f32x4.mul (f32x4.convert_i32x4_u (i32x4.shr_u (local.get $c) (i32.const 24))) (local.get $a)))
    (v128.store (local.get $dst) (v128.or (v128.or
      (i32x4.trunc_sat_f32x4_u (f32x4.add ${splat(0.5)} (f32x4.pmin ${splat(255)} (f32x4.pmax ${splat(0)} (local.get $r)))))
      (i32x4.shl (i32x4.trunc_sat_f32x4_u (f32x4.add ${splat(0.5)} (f32x4.pmin ${splat(255)} (f32x4.pmax ${splat(0)} (local.get $g))))) (i32.const 8)))
      (v128.or
      (i32x4.shl (i32x4.trunc_sat_f32x4_u (f32x4.add ${splat(0.5)} (f32x4.pmin ${splat(255)} (f32x4.pmax ${splat(0)} (local.get $b))))) (i32.const 16))
      (i32x4.shl (i32x4.trunc_sat_f32x4_u (f32x4.add ${splat(0.5)} (local.get $y))) (i32.const 24)))))
    (local.set $src (i32.add (local.get $src) (i32.const 16)))
    (local.set $dst (i32.add (local.get $dst) (i32.const 16)))
    (br $next))))

  ;; Pulls the edge of the see-through part inwards and softens it. $at holds the byte offsets of the points around a
  ;; pixel whose opacity is averaged. One row.
  (func (export "matte") (param $src i32) (param $dst i32) (param $end i32) (param $at i32) (param $gain f32) (param $mix f32)
    (local $c v128) (local $a v128) (local $sum v128)
    (block $done (loop $next
    (br_if $done (i32.ge_u (local.get $src) (local.get $end)))
    (local.set $c (v128.load (local.get $src)))
    (local.set $a (f32x4.convert_i32x4_u (i32x4.shr_u (local.get $c) (i32.const 24))))
    (local.set $sum (v128.const i32x4 0 0 0 0))
${Array.from({ length: 16 }, (_, i) => `
    (local.set $sum (i32x4.add (local.get $sum) (i32x4.shr_u (v128.load (i32.add (local.get $src) (i32.load offset=${i * 4} (local.get $at)))) (i32.const 24))))`).join('')}
    (local.set $sum (f32x4.mul (f32x4.sub (f32x4.convert_i32x4_u (local.get $sum)) ${splat(2040)}) (f32x4.splat (local.get $gain))))
    (local.set $sum (f32x4.pmin (f32x4.pmax (local.get $sum) ${splat(0)}) (local.get $a)))
    (local.set $a (f32x4.add (local.get $a) (f32x4.mul (f32x4.splat (local.get $mix)) (f32x4.sub (local.get $sum) (local.get $a)))))
    (v128.store (local.get $dst) (v128.bitselect (local.get $c)
      (i32x4.shl (i32x4.trunc_sat_f32x4_u (f32x4.add ${splat(0.5)} (local.get $a))) (i32.const 24))
      (v128.const i32x4 0xffffff 0xffffff 0xffffff 0xffffff)))
    (local.set $src (i32.add (local.get $src) (i32.const 16)))
    (local.set $dst (i32.add (local.get $dst) (i32.const 16)))
    (br $next))))
)`;

const work = mkdtempSync(join(tmpdir(), 'rushes-wasm-'));
try {
  writeFileSync(join(work, 'pixels.wat'), wat);
  execFileSync('wat2wasm', [join(work, 'pixels.wat'), '-o', join(work, 'pixels.wasm')], { stdio: 'inherit' });
  const bytes = readFileSync(join(work, 'pixels.wasm'));
  const text = `// Generated by wasm/build.mjs. Do not edit.\nexport const PIXELS_WASM =\n  '${bytes.toString('base64')}';\n`;
  writeFileSync(new URL('./pixels-wasm.ts', import.meta.url), text);
  console.log(`pixels-wasm.ts: ${bytes.length} bytes`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
