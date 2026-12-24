// Per-pixel work for the export, compiled to WebAssembly with SIMD. It mirrors
// the shader in web/src/engine/pixels.ts. Pixels are RGBA, not premultiplied.

export function alloc(size: usize): usize { return heap.alloc(size) }
export function release(p: usize): void { heap.free(p) }

@inline function vert(lut: usize, x: i32, y: i32, z: i32, n: i32): v128 { return v128.load(lut + <usize>((x + y * n + z * n * n) << 4)) }

/** lut: n³ entries of 4 floats, scaled to 0..255. */
export function applyCube(px: usize, count: i32, lut: usize, n: i32): void {
  const k: f32 = <f32>(n - 1) / 255.0
  const half = f32x4.splat(0.5), one = f32x4.splat(1.0)
  let last: u32 = 0, lastOut: u32 = 0, have = false
  for (let i = 0; i < count; i++) {
    const p = px + (<usize>i << 2)
    const c = load<u32>(p)
    if (have && c == last) { store<u32>(p, lastOut); continue }
    const x = <f32>(c & 255) * k, y = <f32>((c >> 8) & 255) * k, z = <f32>((c >> 16) & 255) * k
    let x0 = <i32>x, y0 = <i32>y, z0 = <i32>z
    if (x0 > n - 2) x0 = n - 2
    if (y0 > n - 2) y0 = n - 2
    if (z0 > n - 2) z0 = n - 2
    const fx = f32x4.splat(x - <f32>x0), fy = f32x4.splat(y - <f32>y0), fz = f32x4.splat(z - <f32>z0)
    const gx = f32x4.sub(one, fx), gy = f32x4.sub(one, fy), gz = f32x4.sub(one, fz)
    const a = f32x4.add(f32x4.mul(vert(lut, x0, y0, z0, n), gx), f32x4.mul(vert(lut, x0 + 1, y0, z0, n), fx))
    const b = f32x4.add(f32x4.mul(vert(lut, x0, y0 + 1, z0, n), gx), f32x4.mul(vert(lut, x0 + 1, y0 + 1, z0, n), fx))
    const d = f32x4.add(f32x4.mul(vert(lut, x0, y0, z0 + 1, n), gx), f32x4.mul(vert(lut, x0 + 1, y0, z0 + 1, n), fx))
    const e = f32x4.add(f32x4.mul(vert(lut, x0, y0 + 1, z0 + 1, n), gx), f32x4.mul(vert(lut, x0 + 1, y0 + 1, z0 + 1, n), fx))
    const v = f32x4.add(f32x4.mul(f32x4.add(f32x4.mul(a, gy), f32x4.mul(b, fy)), gz), f32x4.mul(f32x4.add(f32x4.mul(d, gy), f32x4.mul(e, fy)), fz))
    const q = i32x4.trunc_sat_f32x4_s(f32x4.add(v, half))
    const w = i16x8.narrow_i32x4_s(q, q), o = i8x16.narrow_i16x8_u(w, w)
    const out = (i32x4.extract_lane(o, 0) & 0xffffff) | (c & 0xff000000)
    store<u32>(p, out)
    last = c; lastOut = out; have = true
  }
}

/** Makes one colour see-through and takes its glow out of what is left. */
export function applyKey(px: usize, count: i32, ku: f32, kv: f32, sim: f32, smooth: f32, spill: f32, ch: i32): void {
  for (let i = 0; i < count; i++) {
    const p = px + (<usize>i << 2)
    let r = <f32>load<u8>(p) / 255.0, g = <f32>load<u8>(p, 1) / 255.0, b = <f32>load<u8>(p, 2) / 255.0
    const u: f32 = 0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b, v: f32 = 0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b
    const d = sqrt<f32>((u - ku) * (u - ku) + (v - kv) * (v - kv))
    let a = (d - sim) / smooth
    a = a < 0 ? 0 : a > 1 ? 1 : a
    a = a * a * (3.0 - 2.0 * a)
    if (spill > 0) {
      let s: f32 = 1.0 - (d - sim) / (smooth + 0.25)
      s = (s < 0 ? 0 : s > 1 ? 1 : s) * spill
      if (ch == 1) { const m: f32 = max<f32>(r, b); if (g > m) g = g + (m - g) * s }
      else if (ch == 2) { const m: f32 = max<f32>(r, g); if (b > m) b = b + (m - b) * s }
      else { const m: f32 = max<f32>(g, b); if (r > m) r = r + (m - r) * s }
      store<u8>(p, <u8>(r * 255.0 + 0.5)); store<u8>(p, <u8>(g * 255.0 + 0.5), 1); store<u8>(p, <u8>(b * 255.0 + 0.5), 2)
    }
    store<u8>(p, <u8>(<f32>load<u8>(p, 3) * a + 0.5), 3)
  }
}

@inline function at(src: usize, w: i32, h: i32, x: i32, y: i32): usize {
  x = x < 0 ? 0 : x >= w ? w - 1 : x
  y = y < 0 ? 0 : y >= h ? h - 1 : y
  return src + (<usize>(y * w + x) << 2)
}

export function sharpen(src: usize, dst: usize, w: i32, h: i32, amount: f32, step: i32): void {
  const k: f32 = amount * 1.6
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = src + (<usize>(y * w + x) << 2), o = dst + (<usize>(y * w + x) << 2)
    const a = at(src, w, h, x - step, y), b = at(src, w, h, x + step, y), d = at(src, w, h, x, y - step), e = at(src, w, h, x, y + step)
    for (let i: usize = 0; i < 3; i++) {
      const v = <f32>load<u8>(c + i)
      const m = (<f32>load<u8>(a + i) + <f32>load<u8>(b + i) + <f32>load<u8>(d + i) + <f32>load<u8>(e + i)) * 0.25
      const r: f32 = v + (v - m) * k
      store<u8>(o + i, <u8>(r < 0 ? 0 : r > 255 ? 255 : r + 0.5))
    }
    store<u8>(o, load<u8>(c, 3), 3)
  }
}

/** Moves red to the left and blue to the right. */
export function split(src: usize, dst: usize, w: i32, h: i32, d: i32): void {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = dst + (<usize>(y * w + x) << 2), c = src + (<usize>(y * w + x) << 2)
    const a = at(src, w, h, x + d, y), b = at(src, w, h, x - d, y)
    store<u8>(o, load<u8>(a)); store<u8>(o, load<u8>(c, 1), 1); store<u8>(o, load<u8>(b, 2), 2)
    store<u8>(o, max<u8>(load<u8>(c, 3), max<u8>(load<u8>(a, 3), load<u8>(b, 3))), 3)
  }
}

/**
 * Planar 4:2:0 (limited range) to RGBA. Chroma is interpolated: samples sit on the
 * left column and between two rows, as H.264 and HEVC store them.
 * rv, gu, gv are half of the matrix factors in Q15, bu is half of its factor minus one.
 * `tmp` needs room for 2 × (w + 32) 16-bit values.
 */
export function yuvToRgba(src: usize, dst: usize, w: i32, h: i32, rv: i32, gu: i32, gv: i32, bu: i32, tmp: usize): void {
  const cw = (w + 1) >> 1, ch = (h + 1) >> 1
  const up = src + <usize>(w * h), vp = up + <usize>(cw * ch)
  const tu = tmp, tv = tmp + (<usize>(w + 32) << 1)
  const c16 = i16x8.splat(16), ky = i16x8.splat(19077), k32 = i16x8.splat(32), a255 = i8x16.splat(-1)
  const krv = i16x8.splat(<i16>rv), kgu = i16x8.splat(<i16>gu), kgv = i16x8.splat(<i16>gv), kbu = i16x8.splat(<i16>bu)
  for (let y = 0; y < h; y++) {
    const cy = y >> 1
    let other = (y & 1) ? cy + 1 : cy - 1
    if (other < 0) other = 0
    if (other >= ch) other = ch - 1
    for (let p = 0; p < 2; p++) {
      const plane = p ? vp : up, out = p ? tv : tu
      const r0 = plane + <usize>(cy * cw), r1 = plane + <usize>(other * cw)
      let x = 0
      const three = i16x8.splat(3), bias = i16x8.splat(1024)
      // eight chroma samples give sixteen pixels
      for (; x + 9 <= cw; x += 8) {
        const a = i16x8.add(i16x8.mul(v128.load8x8_u(r0 + x), three), v128.load8x8_u(r1 + x))
        const b = i16x8.add(i16x8.mul(v128.load8x8_u(r0 + x + 1), three), v128.load8x8_u(r1 + x + 1))
        const even = i16x8.shl(i16x8.sub(i16x8.shl(a, 1), bias), 4), odd = i16x8.shl(i16x8.sub(i16x8.add(a, b), bias), 4)
        v128.store(out + (<usize>x << 2), v128.shuffle<i16>(even, odd, 0, 8, 1, 9, 2, 10, 3, 11))
        v128.store(out + (<usize>x << 2) + 16, v128.shuffle<i16>(even, odd, 4, 12, 5, 13, 6, 14, 7, 15))
      }
      for (; x < cw; x++) {
        const n = x + 1 < cw ? x + 1 : x
        const a = <i32>load<u8>(r0 + x) * 3 + <i32>load<u8>(r1 + x), b = <i32>load<u8>(r0 + n) * 3 + <i32>load<u8>(r1 + n)
        store<i16>(out + (<usize>x << 2), <i16>((a * 2 - 1024) << 4))
        store<i16>(out + (<usize>x << 2) + 2, <i16>((a + b - 1024) << 4))
      }
    }
    const ys = src + <usize>(y * w)
    let o = dst + (<usize>(y * w) << 2)
    let x = 0
    for (; x < w; x += 8, o += 32) {
      let yv: v128
      if (x + 8 <= w) yv = v128.load8x8_u(ys + x)
      else {                              // the last few pixels of a row
        let t = i16x8.splat(16)
        store<u64>(tmp + (<usize>(w + 32) << 2), 0)
        for (let i = x; i < w; i++) store<u8>(tmp + (<usize>(w + 32) << 2) + (i - x), load<u8>(ys + i))
        t = v128.load8x8_u(tmp + (<usize>(w + 32) << 2)); yv = t
      }
      const l = i16x8.q15mulr_sat_s(i16x8.shl(i16x8.sub(yv, c16), 7), ky)
      const u = v128.load(tu + (<usize>x << 1)), v = v128.load(tv + (<usize>x << 1))
      const r = i16x8.shr_s(i16x8.add_sat_s(i16x8.add_sat_s(l, i16x8.q15mulr_sat_s(v, krv)), k32), 6)
      const g = i16x8.shr_s(i16x8.add_sat_s(i16x8.add_sat_s(i16x8.add_sat_s(l, i16x8.q15mulr_sat_s(u, kgu)), i16x8.q15mulr_sat_s(v, kgv)), k32), 6)
      const b = i16x8.shr_s(i16x8.add_sat_s(i16x8.add_sat_s(i16x8.add_sat_s(l, u), i16x8.q15mulr_sat_s(u, kbu)), k32), 6)
      const rg = i8x16.narrow_i16x8_u(r, g), ba = v128.shuffle<i8>(i8x16.narrow_i16x8_u(b, b), a255, 0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 18, 19, 20, 21, 22, 23)
      const p0 = v128.shuffle<i8>(rg, ba, 0, 8, 16, 24, 1, 9, 17, 25, 2, 10, 18, 26, 3, 11, 19, 27)
      const p1 = v128.shuffle<i8>(rg, ba, 4, 12, 20, 28, 5, 13, 21, 29, 6, 14, 22, 30, 7, 15, 23, 31)
      if (x + 8 <= w) { v128.store(o, p0); v128.store(o, p1, 16) } else {
        const e = tmp + (<usize>(w + 32) << 2) + 16
        v128.store(e, p0); v128.store(e, p1, 16)
        for (let i = 0; i < w - x; i++) store<u32>(o + (<usize>i << 2), load<u32>(e + (<usize>i << 2)))
      }
    }
  }
}
