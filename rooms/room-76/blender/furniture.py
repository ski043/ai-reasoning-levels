"""Furniture and props. Loose objects (anything that floats when gravity lets go)
get their own root named loose_*; their tumble pivot is the bbox centre."""
import math
import numpy as np

from lib import (B, V, T, PI, TAU, Part, add, orient, rbox, box, grid, lathe, cyl, sphere, torus, tube,
                 sweep, polygon, extrude, quad, catmull, resample, vnoise, fbm, smoothstep, arc_pts, norm,
                 mat_scale, arclen)
from arch import FRAMES, rect_frame, FRAME_P, DADO, dado

FE = FRAMES['e']
FS = FRAMES['s']
FW = FRAMES['w']


def loose(name, atlas=1, weight=1.0, **extras):
    B.def_root('loose_' + name, None, 'static', extras)
    return B.ctx('loose_' + name, atlas, weight)


def P(M, x, y, z):
    return M[:3, :3] @ V(x, y, z) + M[:3, 3]


# --------------------------------------------------------------------- cushions
def cushion(mat, w, d, h, M, puff=0.45, n=28, pipe=None, seed=0.0, dent=0.0, tuft=False):
    """Pillow lying in XZ, thickness along Y; edges pulled in, corners poke out."""
    def outline(u, v):
        a, b_ = 2 * u - 1, 2 * v - 1
        x = a * w / 2 * (1 - 0.085 * (1 - b_ * b_))
        z = b_ * d / 2 * (1 - 0.085 * (1 - a * a))
        return x, z

    def height(u, v):
        a, b_ = 2 * u - 1, 2 * v - 1
        e = max(0.0, (1 - abs(a) ** 2.6)) * max(0.0, (1 - abs(b_) ** 2.6))
        return h / 2 * e ** puff

    def face(sgn):
        def fn(u, v):
            # denser samples towards the seam
            uu = 0.5 - 0.5 * math.cos(PI * u)
            vv = 0.5 - 0.5 * math.cos(PI * v)
            x, z = outline(uu, vv)
            y = sgn * height(uu, vv)
            wr = fbm(x * 11 + seed, z * 11, seed * 3 + sgn, 3)
            edge = 1 - min(1.0, height(uu, vv) / (h * 0.45 + 1e-6))
            y += sgn * wr * 0.022 * (0.35 + edge) * min(1.0, height(uu, vv) / 0.02)
            if dent and sgn > 0:
                y -= dent * math.exp(-((x / (w * 0.28)) ** 2 + (z / (d * 0.28)) ** 2))
            if tuft and sgn > 0:
                y -= 0.035 * math.exp(-((x * x + z * z) / 0.0016))
            return (x, y, z)
        return fn

    # u runs along +x and v along +z, so the grid's own normal points down
    grid(mat, face(1), n, n, M=M.copy(), flip=True)
    grid(mat, face(-1), n, n, M=M.copy())
    if pipe:
        ring = [outline(i / 40, 0) for i in range(40)] + [outline(1, i / 40) for i in range(40)] + \
               [outline(1 - i / 40, 1) for i in range(40)] + [outline(0, 1 - i / 40) for i in range(40)]
        ring.append(ring[0])
        tube(pipe, [(x, 0, z) for x, z in ring], 0.008, 6, M=M.copy(), closed=True)


# --------------------------------------------------------------------- bed
BED_C = -0.6  # world z of the bed centre (= s on the east wall)


def bed():
    M = FE  # s along wall, y up, z = distance from the wall
    with B.ctx('static', 1, 1.0):
        # platform
        rbox('walnut', (2.24, 0.26, 2.22), (BED_C, 0.25, 1.19), r=0.03, seg=3, M=M)
        rbox('brass', (2.26, 0.022, 2.24), (BED_C, 0.135, 1.19), r=0.008, M=M)
        rbox('brass', (2.255, 0.012, 2.235), (BED_C, 0.335, 1.19), r=0.005, M=M)
        for sx in (-1.0, 1.0):
            for zz in (0.22, 2.16):
                lathe('brass', [(0, 0), (0.028, 0), (0.052, 0.125), (0, 0.125)], 20, pos=(BED_C + sx, 0, zz), M=M)
        # footboard
        rbox('walnut', (2.3, 0.3, 0.07), (BED_C, 0.34, 2.33), r=0.03, seg=3, M=M)
        rbox('walnut_burl', (1.9, 0.18, 0.016), (BED_C, 0.34, 2.368), r=0.007, M=M)
        for i in range(9):
            a = PI * (i + 0.5) / 9
            tube('gold', [(BED_C + 0.04 * math.cos(a), 0.262 + 0.04 * math.sin(a), 2.379),
                          (BED_C + 0.15 * math.cos(a), 0.262 + 0.15 * math.sin(a), 2.379)], 0.0055, 6, M=M)
        rect_frame('gold', BED_C - 0.93, BED_C + 0.93, 0.255, 0.425, 2.368, [(p[0] * 0.4, p[1] * 0.4) for p in FRAME_P], M)
        # mattress
        rbox('linen', (2.08, 0.23, 2.0), (BED_C, 0.485, 1.12), r=0.09, seg=4, M=M)  # stays inside the duvet's folds
    headboard()
    duvet()
    pillows()


def headboard():
    M = FE
    cx, cy = BED_C, 0.66
    hw, side, top = 1.2, 1.34, 1.98

    def boundary(th):
        # distance from fan centre to the outline along angle th
        c, s = math.cos(th), math.sin(th)
        lo, hi = 0.0, 3.0
        for _ in range(40):
            mid = (lo + hi) / 2
            x, y = c * mid, cy + s * mid
            inside = abs(x) <= hw and (y <= side or (x / hw) ** 2 + ((y - side) / (top - side)) ** 2 <= 1)
            lo, hi = (mid, hi) if inside else (lo, mid)
        return lo

    n_ch = 11
    with B.ctx('static', 1, 1.1):
        def fn(u, v):
            th = PI * (1 - u)
            r0, r1 = 0.2, boundary(th) - 0.05
            r = r0 + (r1 - r0) * v
            k = (u * n_ch) % 1.0
            bulge = max(0.0, math.sin(PI * k)) ** 0.34
            ends = max(0.0, math.sin(PI * min(0.985, max(0.015, v)))) ** 0.22
            z = 0.06 + 0.075 * bulge * ends * (0.75 + 0.25 * min(1.0, r / 0.7))
            return (cx + r * math.cos(th), cy + r * math.sin(th), z)

        grid('velvet_oxblood', fn, n_ch * 12, 34, M=M)
        # lower part with upright channels
        def fl(u, v):
            x = cx - hw + 0.05 + (2 * hw - 0.1) * u
            y = 0.3 + (cy - 0.3) * v
            k = (u * 16) % 1.0
            return (x, y, 0.06 + 0.055 * max(0.0, math.sin(PI * k)) ** 0.34)

        grid('velvet_oxblood', fl, 16 * 10, 4, M=M)
        rbox('walnut', (2 * hw, 0.05, 0.14), (cx, cy, 0.07), r=0.012, M=M, skip=('-z',))
        # frame following the outline
        pts = [(cx + hw, 0.3, 0.02), (cx + hw, side, 0.02)]
        pts += [(cx + hw * math.cos(a), side + (top - side) * math.sin(a), 0.02) for a in np.linspace(0, PI, 48)[1:]]
        pts += [(cx - hw, 0.3, 0.02)]
        prof = [(-0.06, 0.0), (-0.06, 0.1), (-0.035, 0.125), (-0.01, 0.11), (0.0, 0.13), (0.035, 0.12), (0.045, 0.0)]
        sweep('gold', prof, pts, up=(0, 0, 1), M=M)
        sweep('walnut', [(0.045, 0.0), (0.05, 0.075), (0.09, 0.075), (0.095, 0.0)], pts, up=(0, 0, 1), M=M)
        # fan medallion at the centre
        for i in range(13):
            a = PI * i / 12
            tube('gold', [(cx, cy + 0.02, 0.14), (cx + 0.205 * math.cos(a), cy + 0.02 + 0.205 * math.sin(a), 0.14)],
                 lambda t: 0.004 + 0.009 * t, 6, M=M)
        tube('gold', [(cx + 0.215 * math.cos(a), cy + 0.02 + 0.215 * math.sin(a), 0.14) for a in np.linspace(0, PI, 32)], 0.014, 8, M=M)
        lathe('gold', [(0, 0), (0.075, 0), (0.06, 0.025), (0, 0.035)], 32, M=M @ T((cx, cy + 0.02, 0.14), rx=90))


DUVET_TOP = 0.655
DUVET_HALF = 1.11


def _drape(q, half, r=0.085):
    """Cross-section of cloth over an edge: q = arc length from the centre."""
    a = abs(q)
    flat = half - r
    if a <= flat:
        return q, 0.0, 0.0
    t = a - flat
    if t < r * PI / 2:
        ang = t / r
        return math.copysign(flat + r * math.sin(ang), q), -r * (1 - math.cos(ang)), ang / (PI / 2) * 0.4
    drop = t - r * PI / 2
    return math.copysign(half + drop * 0.07, q), -r - drop, 1.0


def duvet_surface(s, d, lift=0.0):
    """s: arc coordinate across (0 = centre), d: arc coordinate from wall."""
    x, dy1, f1 = _drape(s, DUVET_HALF)
    foot = 2.2
    flat_end = foot - 0.085
    if d <= flat_end:
        z, dy2, f2 = d, 0.0, 0.0
    else:
        zz, dy2, f2 = _drape(d - flat_end + (1.0 - 0.085), 1.0)
        z = flat_end + (zz - (1.0 - 0.085))
    y = DUVET_TOP + max(-0.46, dy1 + dy2)
    flatness = max(0.0, 1 - max(f1, f2))
    y += flatness * (0.03 * fbm(s * 2.6, d * 2.6, 1.0) + 0.016 * (1 - abs(fbm(s * 6.0 + d * 2.0, d * 3.5, 4.0))) ** 3
                     + 0.035 * math.exp(-((s / 0.8) ** 2)) * math.sin(min(1.0, max(0.0, (d - 0.7) / 1.5)) * PI))
    fold = f1 * (0.04 * math.sin(d * 13 + 3 * vnoise(d * 2.0, 0.5)) + 0.015 * vnoise(d * 9, s))
    fold2 = f2 * (0.035 * math.sin(s * 12 + 3 * vnoise(s * 2.0, 1.5)) + 0.015 * vnoise(s * 9, d))
    x += math.copysign(fold, s) if f1 else 0
    z += fold2
    return (BED_C + x, y + lift, z)


def duvet():
    M = FE
    smax = DUVET_HALF + 0.4
    d0, d1 = 0.8, 2.2 - 0.085 + 0.4
    with B.ctx('static', 1, 1.0):
        def fn(u, v):
            return duvet_surface(-smax + 2 * smax * u, d0 + (d1 - d0) * v, 0.012)

        grid('duvet', fn, 150, 100, M=M, flip=True)
        # turned-down sheet: a rolled fold at the head end
        def roll(u, v):
            s = -smax + 2 * smax * u
            d = 0.66 + 0.36 * v
            p = duvet_surface(s, d, 0.012)
            h = 0.062 * math.sin(PI * min(1, v * 1.05)) ** 0.55 if v < 0.95 else 0.004
            _, _, f = _drape(s, DUVET_HALF)
            h *= (1 - 0.75 * f)
            off = math.copysign(0.02 * f, s)
            return (p[0] + off, p[1] + h + 0.006 * vnoise(s * 7, v * 9), p[2] + 0.015 * vnoise(s * 4, 2.2))

        grid('linen', roll, 150, 16, M=M, flip=True)
        tube('gold_trim', [roll(u, 1.0) for u in np.linspace(0, 1, 160)], 0.007, 6, M=M)
        # fitted sheet under the pillows
        rbox('linen', (2.14, 0.03, 0.72), (BED_C, 0.605, 0.5), r=0.014, M=M)
        # hem of the duvet
        tube('gold_trim', [fn(0, v) for v in np.linspace(0, 1, 90)], 0.009, 6, M=M)
        tube('gold_trim', [fn(1, v) for v in np.linspace(0, 1, 90)], 0.009, 6, M=M)
        tube('gold_trim', [fn(u, 1) for u in np.linspace(0, 1, 120)], 0.009, 6, M=M)

        # velvet throw across the foot
        tmax = DUVET_HALF + 0.3

        def throw(u, v):
            s = -tmax + 2 * tmax * u
            d = 1.56 + 0.45 * v + 0.025 * vnoise(s * 2.5, v * 2)
            p = duvet_surface(s, d, 0.038)
            _, _, f = _drape(s, DUVET_HALF)
            wr = 0.014 * vnoise(s * 8 + 3, v * 5) + 0.01 * math.sin(v * 17 + s * 2) * (1 - f)
            return (p[0] + math.copysign(0.028 * f, s), p[1] + wr, p[2])

        grid('velvet_emerald', throw, 140, 22, M=M, flip=True)
        for u in (0.0, 1.0):
            for i in range(26):
                a = np.array(throw(u, i / 25))
                tube('gold_trim', [a, a + (vnoise(i, u) * 0.008, -0.075, vnoise(i * 2.0, u) * 0.01)], 0.0045, 4, M=M)
        for v in (0.06, 0.94):
            tube('gold', [throw(u, v) for u in np.linspace(0, 1, 140)], 0.005, 5, M=M)


def pillows():
    M = FE

    def place(name, s, y, d, tilt, ry=0.0, rz=0.0):
        return M @ T((s, y, d), ry=ry, rz=rz) @ T(rx=tilt)

    for i, (dx, ry) in enumerate(((-0.52, 3.0), (0.52, -4.0))):
        with loose(f'pillow{i}', 1, 1.0):
            cushion('linen', 0.92, 0.6, 0.25, place('p', BED_C + dx, 0.95, 0.3, 68, ry), pipe='linen', seed=i * 7.1)
    for i, (dx, ry) in enumerate(((-0.46, -6.0), (0.46, 7.0))):
        with loose(f'pillow{i + 2}', 1, 1.0):
            cushion('linen', 0.7, 0.46, 0.21, place('p', BED_C + dx, 0.87, 0.55, 58, ry), pipe='gold_trim', seed=12 + i * 3.3)
    with loose('cushion_bed', 1, 1.2):
        cushion('velvet_emerald', 0.46, 0.46, 0.18, place('p', BED_C + 0.02, 0.87, 0.77, 62, 2.0, 3.0), pipe='gold_trim', seed=31, tuft=True)
        sphere('gold', 0.02, (0, 0, 0), 12, 8, M=place('p', BED_C + 0.02, 0.87, 0.77, 62, 2.0, 3.0) @ T((0, 0.06, 0)))
    with loose('bolster', 1, 1.2):
        Mb = M @ T((BED_C - 0.02, 0.755, 0.98), ry=4)

        def fn(u, v):
            x = -0.34 + 0.68 * u
            a = TAU * v
            pinch = 1 - 0.55 * max(0.0, abs(2 * u - 1) - 0.82) / 0.18
            r = 0.093 * pinch * (1 + 0.035 * vnoise(u * 9, v * 6) - 0.05 * abs(math.sin(a * 12)) ** 8)
            return (x, r * math.sin(a), r * math.cos(a))

        grid('velvet_oxblood', fn, 40, 72, closed_v=True, M=Mb)
        for sx in (-1, 1):
            torus('gold_trim', 0.042, 0.011, (0, 0, 0), 24, 8, M=Mb @ T((sx * 0.342, 0, 0), rz=90))
            lathe('gold_trim', [(0, -0.01), (0.04, 0.0), (0.0, 0.028)], 20, M=Mb @ T((sx * 0.344, 0, 0), rz=-90 * sx))


def gift_and_slippers():
    M = FE
    with loose('gift', 1, 1.6):
        y = duvet_surface(-0.35, 1.42)[1] + 0.085
        g = M @ T((BED_C - 0.35, y, 1.42), ry=24)
        rbox('ivory', (0.28, 0.14, 0.28), (0, 0, 0), r=0.01, M=g)
        rbox('ivory', (0.3, 0.045, 0.3), (0, 0.075, 0), r=0.008, M=g)
        rbox('ribbon', (0.3045, 0.19, 0.04), (0, 0.006, 0), r=0.004, M=g)
        rbox('ribbon', (0.04, 0.19, 0.3045), (0, 0.006, 0), r=0.004, M=g)
        for sgn in (-1, 1):
            for tilt in (-1, 1):
                loop = catmull([(0, 0.1, 0), (sgn * 0.06, 0.15, tilt * 0.015), (sgn * 0.11, 0.135, tilt * 0.035),
                                (sgn * 0.075, 0.105, tilt * 0.035), (0, 0.102, 0)], 8)
                tube('ribbon', loop, 0.013, 8, M=g, flat=0.35)
            tube('ribbon', catmull([(0, 0.103, 0), (sgn * 0.08, 0.102, 0.09), (sgn * 0.12, 0.1, 0.13)], 8), 0.013, 8, M=g, flat=0.3)
        sphere('ribbon', 0.022, (0, 0.11, 0), 12, 8, M=g)
    with B.ctx('static', 1, 1.6):
        for i, (x, z, ry) in enumerate(((3.05, 0.78, -100), (3.08, 0.95, -84))):
            m = T((x, 0.012, z), ry=ry)

            def sole(u, v):
                zz = -0.13 + 0.26 * u
                wdt = 0.052 * (math.sin(PI * (0.08 + 0.84 * u)) ** 0.4) * (1.1 if u > 0.6 else 0.95)
                return (wdt * math.cos(TAU * v), 0.012 * math.sin(TAU * v), zz)

            grid('velvet_blue', sole, 24, 24, closed_v=True, M=m, flip=True)

            def upper(u, v):
                zz = 0.0 + 0.125 * u
                a = PI * v
                wdt = 0.056 * (1 - 0.45 * u ** 3)
                return (wdt * math.cos(a), 0.008 + 0.06 * math.sin(a) * (1 - 0.6 * u ** 4), zz)

            grid('velvet_blue', upper, 14, 20, M=m, flip=True)
            sphere('gold', 0.012, (0, 0.068, 0.05), 10, 8, M=m)


# --------------------------------------------------------------------- nightstands & lamps
def nightstand(s, name):
    M = FE
    with B.ctx('static', 1, 1.0):
        rbox('walnut', (0.54, 0.44, 0.44), (s, 0.36, 0.25), r=0.022, seg=3, M=M)
        rbox('marble_black', (0.58, 0.035, 0.48), (s, 0.598, 0.25), r=0.008, M=M)
        rbox('brass', (0.56, 0.012, 0.46), (s, 0.575, 0.25), r=0.004, M=M)
        for y in (0.465, 0.255):
            rbox('walnut_burl', (0.47, 0.17, 0.018), (s, y, 0.475), r=0.007, M=M)
            rect_frame('brass', s - 0.2, s + 0.2, y - 0.055, y + 0.055, 0.484, [(p[0] * 0.35, p[1] * 0.35) for p in FRAME_P], M)
            tube('brass', [(s - 0.06, y, 0.49), (s - 0.05, y, 0.512), (s + 0.05, y, 0.512), (s + 0.06, y, 0.49)], 0.007, 8, M=M)
        for dx in (-0.23, 0.23):
            for dz in (0.07, 0.43):
                lathe('brass', [(0, 0), (0.014, 0), (0.027, 0.14), (0, 0.14)], 14, pos=(s + dx, 0, dz), M=M)
    return M


def bedside_lamp(s, name):
    M = FE @ T((s + 0.05, 0.616, 0.22))
    with loose(name, 1, 1.2):
        lathe('marble_black', [(0, 0), (0.095, 0), (0.095, 0.02), (0.085, 0.028), (0, 0.028)], 8, M=M)
        lathe('brass', [(0, 0.028), (0.07, 0.028), (0.07, 0.055), (0.05, 0.06), (0.05, 0.095), (0.033, 0.1),
                        (0.033, 0.14), (0.018, 0.15), (0.014, 0.34), (0.022, 0.35), (0.014, 0.37), (0.008, 0.4), (0.006, 0.56)], 32, M=M)
        lathe('brass', [(0.02, 0.17), (0.042, 0.2), (0.047, 0.235), (0.03, 0.29), (0.015, 0.31)], 32, M=M, flute=(16, 0.16))

        def shade(u, v):
            a = TAU * u
            y = 0.33 + 0.22 * v
            r = 0.18 - 0.085 * v ** 0.85
            r *= 1 + 0.022 * (abs(math.sin(a * 18)) - 0.6)
            return (r * math.cos(a), y, -r * math.sin(a))

        grid('shade', shade, 216, 8, closed_u=True, M=M)
        for v, r in ((0.0, 0.181), (1.0, 0.096)):
            torus('brass', r, 0.0055, (0, 0.33 + 0.22 * v, 0), 72, 6, M=M)
        lathe('brass', [(0, 0.55), (0.02, 0.555), (0.008, 0.575), (0.017, 0.59), (0, 0.612)], 20, M=M)
        B.marker('light_bedlamp', P(M, 0, 0.44, 0))


def bedside_stuff():
    nightstand(-2.2, 'n1')
    nightstand(1.0, 'n2')
    bedside_lamp(-2.2, 'lamp_bed1')
    bedside_lamp(1.0, 'lamp_bed2')
    M = FE
    with B.ctx('static', 1, 1.5):
        # water carafe and glass
        lathe('glass_crystal', [(0, 0), (0.045, 0), (0.055, 0.02), (0.052, 0.07), (0.018, 0.13), (0.016, 0.17), (0.024, 0.19)],
              24, pos=(-2.36, 0.616, 0.34), M=M, flute=(14, 0.06))
        lathe('glass_crystal', [(0, 0), (0.03, 0), (0.036, 0.085)], 20, pos=(-2.24, 0.616, 0.4), M=M)
        # a framed photograph and a bud vase with roses
        m = M @ T((1.19, 0.616, 0.32), ry=-22)
        rbox('brass', (0.14, 0.18, 0.012), (0, 0.093, 0), r=0.005, M=m @ T(rx=-8))
        quad('photo', (-0.055, 0.02, 0.0072), (0.055, 0.02, 0.0072), (0.055, 0.166, 0.0072), (-0.055, 0.166, 0.0072), M=m @ T(rx=-8))
    roses(P(M, 0.82, 0.616, 0.36), 'vase', 'static', 1)
    for i, (mt, w) in enumerate((('velvet_emerald', 0.19), ('leather_ox', 0.17), ('leather_blue', 0.15))):
        with loose(f'nbook{i}', 1, 1.5):
            m = M @ T((-2.04, 0.632 + i * 0.033, 0.33), ry=8 - 11 * i)
            rbox(mt, (w, 0.03, w * 0.72), (0, 0, 0), r=0.006, M=m)
            rbox('paper', (w - 0.01, 0.022, w * 0.72 - 0.008), (0.006, 0, 0.001), r=0.002, M=m)


def roses(pos, name, root, atlas):
    with loose(name, atlas, 1.6):
        x, y, z = pos
        lathe('glass_green', [(0, 0), (0.035, 0), (0.048, 0.035), (0.04, 0.085), (0.016, 0.14), (0.014, 0.2), (0.022, 0.215)],
              32, pos=(x, y, z), flute=(16, 0.07))
        heads = [(0.0, 0.33, 0.0), (0.055, 0.29, 0.03), (-0.05, 0.3, -0.02), (0.01, 0.28, -0.06)]
        for i, (hx, hy, hz) in enumerate(heads):
            tube('foliage', catmull([(x, y + 0.06, z), (x + hx * 0.3, y + 0.2, z + hz * 0.3), (x + hx, y + hy - 0.02, z + hz)], 6), 0.0035, 5)
            base = V(x + hx, y + hy, z + hz)
            for ring, (cnt, r, hh, tilt) in enumerate(((3, 0.008, 0.026, 0.1), (5, 0.018, 0.028, 0.35), (6, 0.028, 0.024, 0.75))):
                for k in range(cnt):
                    a0 = TAU * k / cnt + ring * 0.7 + i

                    def petal(u, v, a0=a0, r=r, hh=hh, tilt=tilt, base=base, cnt=cnt):
                        a = a0 + (u - 0.5) * (TAU / cnt) * 1.35
                        rr = r * (0.35 + 0.65 * math.sin(v * PI / 2)) + tilt * 0.012 * v * v
                        yy = -0.016 + v * hh * (1 - 0.25 * (2 * u - 1) ** 2) - tilt * 0.008 * v ** 3
                        return tuple(base + V(rr * math.cos(a), yy, rr * math.sin(a)))

                    grid('rose', petal, 6, 5)
            for k in range(2):
                a = i * 2.3 + k * PI
                c = V(x + hx * 0.55, y + 0.215 + 0.02 * k, z + hz * 0.55)

                def leaf(u, v, a=a, c=c):
                    w = 0.022 * math.sin(PI * v) ** 0.8 * (u - 0.5) * 2
                    d = V(math.cos(a), 0.25, math.sin(a))
                    side = norm(np.cross(d, V(0, 1, 0)))
                    return tuple(c + d * v * 0.075 + side * w + V(0, -abs(u - 0.5) * 0.008 - v * v * 0.02, 0))

                grid('foliage', leaf, 4, 8)


# --------------------------------------------------------------------- armchairs & table
def armchair(idx, x, z, yaw):
    M = T((x, 0, z), ry=yaw)
    with loose(f'armchair{idx}', 1, 1.0):
        W, zc, R = 0.37, -0.08, 0.37
        arm = 0.38
        L = 2 * arm + PI * R

        def path(s):
            d = s * L
            if d < arm:
                return V(W, 0, zc + arm - d), V(1, 0, 0), V(0, 0, -1)
            d -= arm
            if d < PI * R:
                a = d / R
                return V(R * math.cos(a), 0, zc - R * math.sin(a)), V(math.cos(a), 0, -math.sin(a)), V(-math.sin(a), 0, -math.cos(a))
            d -= PI * R
            return V(-W, 0, zc + d), V(-1, 0, 0), V(0, 0, 1)

        def height(s):
            k = smoothstep(0.1, 0.36, min(s, 1 - s))
            return 0.64 + 0.29 * k

        N = 15
        HT = 0.078

        def section(o_sign, t, s, bulge):
            """t in [0,1] from bottom of one side to the top centre."""
            H = height(s)
            r = HT
            straight = H - r - 0.19
            total = straight + r * PI / 2
            d = t * total
            thick = HT - (0.022 * (1 - bulge) if o_sign < 0 else 0.0)
            if d < straight:
                y = 0.19 + d
                o = o_sign * thick * (1 - 0.12 * max(0, 1 - d / 0.08))
            else:
                a = (d - straight) / r
                y = H - r + r * math.sin(a) + 0.012 * bulge * math.sin(a)
                o = o_sign * thick * math.cos(a)
            return o, y

        def fn(u, v):
            p, n, _ = path(u)
            bulge = max(0.0, math.sin(PI * ((u * N) % 1.0))) ** 0.32
            if v < 0.5:
                o, y = section(1, v * 2, u, 1.0)
            else:
                o, y = section(-1, (1 - v) * 2, u, bulge)
                if y < 0.8:
                    pass
            q = p + n * o
            return (q[0], y, q[2])

        grid('velvet_oxblood', fn, N * 12, 48, M=M)
        for u_end, dsign in ((0.0, -1), (1.0, 1)):
            p, n, tan = path(u_end)
            out = tan * dsign

            def cap(a, t, p=p, n=n, out=out, u_end=u_end):
                o, y = section(1, t, u_end, 1.0)
                phi = PI * a
                q = p + n * (o * math.cos(phi)) + out * (o * math.sin(phi) * 0.9)
                return (q[0], y, q[2])

            # the two arm ends are mirror images, so their grids wind opposite ways
            grid('velvet_oxblood', cap, 18, 24, M=M, flip=np.dot(np.cross(out, V(0, 1, 0)), n) < 0)
            tube('brass', [p + out * 0.075 + V(0, 0.22, 0), p + out * 0.075 + V(0, 0.55, 0)], 0.006, 6, M=M)
            sphere('brass', 0.013, tuple(p + out * 0.075 + V(0, 0.56, 0)), 10, 8, M=M)
        # piping along the crest
        crest = []
        for s in np.linspace(0, 1, 120):
            p, n, _ = path(s)
            crest.append(p + n * HT * 0.5 + V(0, height(s) - 0.01, 0))
        tube('gold_trim', crest, 0.006, 6, M=M)
        # base and seat
        rbox('velvet_oxblood', (0.73, 0.19, 0.72), (0, 0.27, -0.02), r=0.05, seg=4, M=M)
        base_path = []
        for s in np.linspace(0, 1, 60):
            p, n, _ = path(s)
            base_path.append(p + n * (HT - 0.004) + V(0, 0.19, 0))
        tube('brass', base_path, 0.013, 8, M=M)
        tube('brass', [(-0.44, 0.19, 0.335), (0.44, 0.19, 0.335)], 0.013, 8, M=M)
        cushion('velvet_oxblood', 0.63, 0.6, 0.2, M @ T((0, 0.44, 0.07)), puff=0.3, n=30, pipe='gold_trim', seed=idx * 5.0, dent=0.012)
        for dx in (-0.36, 0.36):
            for dz in (-0.34, 0.3):
                lathe('walnut', [(0, 0.04), (0.02, 0.04), (0.036, 0.19), (0, 0.19)], 16, pos=(dx, 0, dz), M=M)
                lathe('brass', [(0, 0), (0.016, 0), (0.022, 0.045), (0, 0.045)], 16, pos=(dx, 0, dz), M=M)
    with loose(f'cushion_chair{idx}', 1, 1.2):
        m = M @ T((0.05 if idx == 1 else -0.05, 0.69, -0.2), ry=(-8 if idx == 1 else 9)) @ T(rx=72)
        cushion('velvet_emerald' if idx == 1 else 'velvet_blue', 0.42, 0.42, 0.16, m, pipe='gold_trim', seed=40 + idx)


def round_table():
    M = T((-3.3, 0, -0.45))
    with loose('table', 1, 1.0):
        lathe('brass', [(0, 0), (0.27, 0), (0.27, 0.018), (0.22, 0.026), (0.22, 0.045), (0.15, 0.052), (0.15, 0.07), (0.06, 0.09)], 64, M=M)
        lathe('brass', [(0.05, 0.08), (0.042, 0.12), (0.042, 0.4), (0.055, 0.44), (0.1, 0.475), (0.16, 0.488), (0, 0.49)], 64, M=M, flute=(18, 0.12))
        lathe('marble_black', [(0, 0.488), (0.405, 0.488), (0.425, 0.5), (0.425, 0.52), (0.415, 0.53), (0, 0.53)], 72, M=M)
        torus('brass', 0.427, 0.009, (0, 0.509, 0), 72, 8, M=M)
    top = 0.531
    with loose('tray', 1, 1.8):
        m = M @ T((0.1, top, 0.17))
        lathe('brass', [(0, 0), (0.12, 0), (0.135, 0.014), (0.128, 0.018), (0.115, 0.008), (0, 0.008)], 40, M=m, flute=(32, 0.03))
        cols = ('macaron_rose', 'macaron_pist', 'macaron_cream')
        spots = [(-0.055, -0.03), (0.0, -0.055), (0.055, -0.025), (-0.045, 0.035), (0.012, 0.015), (0.06, 0.04), (0.0, 0.066)]
        for i, (dx, dz) in enumerate(spots):
            c = cols[i % 3]
            for j, y in enumerate((0.013, 0.031)):
                lathe(c, [(0, y - 0.008), (0.018, y - 0.008), (0.024, y - 0.003), (0.022, y + 0.004), (0.014, y + 0.008), (0, y + 0.009)], 18, pos=(dx, 0, dz), M=m)
            lathe('ivory', [(0, 0.017), (0.019, 0.02), (0.019, 0.025), (0, 0.027)], 16, pos=(dx, 0, dz), M=m)


def champagne():
    M = T((-3.3, 0, -0.45))
    top = 0.531
    bx, bz = -0.08, -0.12
    with loose('bucket', 1, 1.5):
        m = M @ T((bx, top, bz))
        lathe('silver', [(0, 0), (0.07, 0), (0.075, 0.012), (0.06, 0.025), (0.085, 0.035), (0.105, 0.12), (0.115, 0.2), (0.128, 0.215), (0.127, 0.226), (0.112, 0.222), (0.104, 0.2), (0.095, 0.1), (0, 0.06)], 56, M=m)
        lathe('silver', [(0.088, 0.045), (0.1, 0.07), (0.108, 0.13)], 56, M=m, flute=(28, 0.05))
        for sx in (-1, 1):
            torus('silver', 0.033, 0.006, (0, 0, 0), 32, 8, M=m @ T((sx * 0.127, 0.17, 0), rx=90))
            sphere('brass', 0.012, (sx * 0.118, 0.19, 0), 10, 8, M=m)
        rng = np.random.default_rng(5)
        for i in range(16):
            a = TAU * i / 16 + rng.random()
            r = 0.03 + 0.055 * rng.random()
            rbox('ice', (0.034, 0.03, 0.034), (0, 0, 0), r=0.008,
                 M=m @ T((r * math.cos(a), 0.175 + 0.025 * rng.random(), r * math.sin(a)), ry=rng.random() * 90, rx=rng.random() * 40, rz=rng.random() * 40))
    with loose('bottle', 1, 1.8):
        m = M @ T((bx + 0.012, top + 0.085, bz)) @ T(rz=-19)
        lathe('glass_bottle', [(0, 0.0), (0.035, 0.012), (0.05, 0.0), (0.056, 0.02), (0.056, 0.19), (0.05, 0.225), (0.028, 0.27), (0.02, 0.3), (0.019, 0.35), (0.0, 0.35)], 40, M=m)
        lathe('label', [(0.0568, 0.06), (0.0568, 0.165)], 48, M=m)
        lathe('foil_gold', [(0.0205, 0.29), (0.0205, 0.355), (0.024, 0.356), (0.024, 0.37), (0.019, 0.373), (0, 0.373)], 32, M=m)
        torus('foil_gold', 0.0575, 0.0018, (0, 0.058, 0), 48, 6, M=m)
        torus('foil_gold', 0.0575, 0.0018, (0, 0.167, 0), 48, 6, M=m)
        B.marker('m_cork', P(m, 0, 0.374, 0), quat_from=m)
    for i, (dx, dz) in enumerate(((0.19, -0.06), (-0.02, 0.2))):
        with loose(f'glass{i}', 1, 1.8):
            m = M @ T((dx, top, dz))
            lathe('glass_crystal', [(0, 0.004), (0.042, 0.0), (0.043, 0.004), (0.008, 0.012), (0.005, 0.02), (0.005, 0.085), (0.01, 0.095), (0.035, 0.108), (0.052, 0.128), (0.058, 0.152)], 40, M=m)
            torus('brass', 0.058, 0.0016, (0, 0.152, 0), 48, 6, M=m)
            lathe('champagne', [(0, 0.108), (0.031, 0.114), (0.047, 0.131), (0, 0.131)], 32, M=m)
            B.marker('m_glass', P(m, 0, 0.12, 0))


# --------------------------------------------------------------------- fireplace, mantel, mirror
FIRE_S = 0.5  # s on the west wall of the fireplace centre (world z = -0.5)


def fireplace():
    M = FW
    s0, s1 = FIRE_S - 1.05, FIRE_S + 1.05
    o0, o1 = FIRE_S - 0.55, FIRE_S + 0.55
    oh, D = 0.86, 0.36
    with B.ctx('wall_w', 0, 1.0):
        # chimney breast, hollow around the firebox
        polygon('wallpaper', [[(s0, 1.27), (s1, 1.27), (s1, SOFFIT), (s0, SOFFIT)]], M=M, z=D)
        for a, b_ in ((s0, o0), (o1, s1)):
            polygon('walnut', [[(a, 0), (b_, 0), (b_, 1.27), (a, 1.27)]], M=M, z=D)
        polygon('walnut', [[(o0, oh), (o1, oh), (o1, 1.27), (o0, 1.27)]], M=M, z=D)
        # the cheeks of the breast carry the same wainscot, wallpaper and cornice as the walls
        for a, inset, turn, d0, d1 in ((s0, 0.006, -90, 0.0, D), (s1, -0.006, 90, -D, 0.0)):
            # the wainscot sits 6 mm proud of its frame, so inset the frame to meet the front flush
            side = M @ T((a + inset, 0, 0), ry=turn)
            polygon('wallpaper', [[(d0, DADO), (d1, DADO), (d1, SOFFIT), (d0, SOFFIT)]], M=side, z=0.006)
            dado(side, d0, d1)
        rect_frame('gold', s0 + 0.12, s1 - 0.12, 1.42, 3.26, D, FRAME_P, M)
        for a in (s0, s1):
            tube('brass', [(a, 1.3, D), (a, SOFFIT - 0.25, D)], 0.012, 8, M=M)
        sweep('ivory', [(0, 0), (0.022, 0.0), (0.022, 0.05), (0.052, 0.052), (0.075, 0.11), (0.11, 0.185), (0.15, 0.19), (0.15, 0.245), (0, 0.245)],
              [(s1, 3.375, 0.0), (s1, 3.375, D), (s0, 3.375, D), (s0, 3.375, 0.0)], M=M)
        # firebox lining
        t = 0.1
        quad('firebrick', (o0 + t, 0.06, 0.03), (o1 - t, 0.06, 0.03), (o1 - t, oh, 0.03), (o0 + t, oh, 0.03), M=M)
        quad('firebrick', (o0, 0.06, D), (o0 + t, 0.06, 0.03), (o0 + t, oh, 0.03), (o0, oh, D), M=M)
        quad('firebrick', (o1 - t, 0.06, 0.03), (o1, 0.06, D), (o1, oh, D), (o1 - t, oh, 0.03), M=M)
        quad('firebrick', (o0, oh, D), (o0 + t, oh, 0.03), (o1 - t, oh, 0.03), (o1, oh, D), M=M)
        quad('soot', (o0, 0.062, D), (o1, 0.062, D), (o1 - t, 0.062, 0.03), (o0 + t, 0.062, 0.03), M=M)
        # stepped marble surround
        for i, (w, z) in enumerate(((0.45, D + 0.045), (0.29, D + 0.09), (0.14, D + 0.13))):
            for side in (-1, 1):
                a = o0 - w if side < 0 else o1
                box('marble_black', a, a + w, 0.0, oh + 0.3 - i * 0.075, D, z, r=0.008, M=M)
                edge = o0 - w if side < 0 else o1 + w
                tube('gold', [(edge, 0.02, z), (edge, oh + 0.3 - i * 0.075, z)], 0.007, 6, M=M)
            box('marble_black', o0, o1, oh + i * 0.015, oh + 0.3 - i * 0.075, D, z - 0.004, r=0.008, M=M)
            tube('gold', [(o0 - w, oh + 0.3 - i * 0.075, z), (o1 + w, oh + 0.3 - i * 0.075, z)], 0.007, 6, M=M)
        tube('gold', [(o0, 0.06, D + 0.13), (o0, oh + 0.012, D + 0.13), (o1, oh + 0.012, D + 0.13), (o1, 0.06, D + 0.13)], 0.011, 8, M=M)
        # keystone sunburst on the lintel
        for i in range(11):
            a = PI * i / 10
            L = 0.135 if i % 2 == 0 else 0.1
            tube('gold', [(FIRE_S + 0.04 * math.cos(a), 0.925 + 0.04 * math.sin(a), D + 0.138),
                          (FIRE_S + L * math.cos(a), 0.925 + L * math.sin(a), D + 0.138)], lambda t: 0.003 + 0.007 * t, 6, M=M)
        lathe('gold', [(0, 0), (0.042, 0), (0.03, 0.022), (0, 0.028)], 24, M=M @ T((FIRE_S, 0.925, D + 0.128), rx=90))
        # mantel shelf
        box('marble_black', s0 + 0.06, s1 - 0.06, 1.155, 1.2, D, D + 0.2, r=0.01, M=M)
        box('marble_black', s0 - 0.03, s1 + 0.03, 1.2, 1.262, D - 0.03, D + 0.27, r=0.014, seg=3, M=M)
        tube('gold', [(s0 - 0.02, 1.2, D + 0.265), (s1 + 0.02, 1.2, D + 0.265)], 0.008, 6, M=M)
        # hearth and fender
        box('marble_black', s0 + 0.05, s1 - 0.05, 0.0, 0.06, D, D + 0.46, r=0.012, M=M)
        fender = [(o0 - 0.4, 0.14, D + 0.02), (o0 - 0.4, 0.14, D + 0.4), (o0 - 0.3, 0.14, D + 0.44), (o1 + 0.3, 0.14, D + 0.44), (o1 + 0.4, 0.14, D + 0.4), (o1 + 0.4, 0.14, D + 0.02)]
        tube('brass', resample(fender, 0.1), 0.017, 10, M=M)
        for p in (fender[1], fender[4], fender[0], fender[5], (FIRE_S, 0.14, D + 0.44)):
            tube('brass', [(p[0], 0.06, p[2]), (p[0], 0.17, p[2])], 0.013, 8, M=M)
            sphere('brass', 0.026, (p[0], 0.19, p[2]), 14, 10, M=M)
        # grate, logs, andirons
        for i in range(9):
            a = o0 + 0.2 + i * (o1 - o0 - 0.4) / 8
            tube('iron', [(a, 0.11, 0.08), (a, 0.11, 0.33), (a, 0.2, 0.36)], 0.009, 6, M=M)
        for z in (0.1, 0.3):
            tube('iron', [(o0 + 0.16, 0.1, z), (o1 - 0.16, 0.1, z)], 0.012, 6, M=M)
        logs = [((o0 + 0.19, 0.165, 0.14), (o1 - 0.2, 0.16, 0.17), 0.055), ((o0 + 0.23, 0.155, 0.28), (o1 - 0.17, 0.165, 0.24), 0.048),
                ((o0 + 0.24, 0.25, 0.22), (o1 - 0.3, 0.27, 0.19), 0.044), ((o0 + 0.42, 0.26, 0.27), (o1 - 0.2, 0.23, 0.13), 0.035)]
        for k, (a, b_, r) in enumerate(logs):
            pts = resample([a, b_], 0.05)
            pts += np.array([[0, 0.008 * vnoise(i * 0.7, k), 0.008 * vnoise(i * 0.7, k + 9)] for i in range(len(pts))])
            tube('logs', pts, lambda t, r=r, k=k: r * (1 + 0.16 * vnoise(t * 7, k * 3.0)), 14, M=M)
        for i in range(46):
            x = o0 + 0.22 + 0.66 * (0.5 + 0.5 * vnoise(i * 1.7, 0.3))
            z = 0.2 + 0.11 * vnoise(i * 2.3, 1.9)
            rbox('embers', (0.035, 0.02, 0.03), (0, 0, 0), r=0.008, M=M @ T((x, 0.075 + 0.012 * vnoise(i, 7.0), z), ry=i * 47, rz=i * 13 % 30))
        for side in (-1, 1):
            a = FIRE_S + side * 0.4
            tube('brass', [(a, 0.08, 0.34), (a, 0.33, 0.34)], 0.014, 10, M=M)
            sphere('brass', 0.033, (a, 0.36, 0.34), 16, 12, M=M)
            for dx in (-0.05, 0.05):
                tube('brass', [(a, 0.13, 0.34), (a + dx, 0.065, 0.36)], 0.01, 8, M=M)
        B.marker('m_fire', P(M, FIRE_S, 0.12, 0.2), 'wall_w', quat_from=M)
        B.marker('light_fire', P(M, FIRE_S, 0.3, 0.27), 'wall_w', quat_from=M)


SOFFIT = 3.62


def mantel_items():
    M = FW
    D = 0.36
    y = 1.262
    # clock
    with loose('mantelclock', 1, 1.6):
        m = M @ T((FIRE_S, y, D + 0.11))
        rbox('marble_black', (0.42, 0.035, 0.14), (0, 0.018, 0), r=0.006, M=m)
        rbox('brass', (0.36, 0.014, 0.12), (0, 0.042, 0), r=0.004, M=m)
        body = [(-0.12, 0.048), (0.12, 0.048), (0.12, 0.17)] + arc_pts(0, 0.17, 0.12, 0, PI, 30)[1:] + [(-0.12, 0.17)]
        extrude('walnut_burl', body, 0.1, M=m, z=-0.05, bevel=0.012)
        for side in (-1, 1):
            rbox('walnut_burl', (0.07, 0.11, 0.085), (side * 0.15, 0.1, 0), r=0.014, M=m)
            rbox('brass', (0.078, 0.014, 0.093), (side * 0.15, 0.16, 0), r=0.004, M=m)
        lathe('brass', [(0.082, 0.0), (0.098, 0.004), (0.098, 0.016), (0.088, 0.022), (0.082, 0.012)], 48, M=m @ T((0, 0.165, 0.048), rx=90))
        disc = arc_pts(0, 0.165, 0.084, 0, TAU, 48)[:-1]
        polygon('clockface', [disc], M=m, z=0.056, uvbox=(-0.084, 0.165 - 0.084, 0.084, 0.165 + 0.084))
        sphere('brass', 0.016, (0, 0.3, 0), 12, 8, M=m)
        B.marker('m_clock_mantel', P(m, 0, 0.165, 0.062), quat_from=m, radius=0.075)
    # candlesticks
    for i, (s, h, c) in enumerate(((FIRE_S - 0.72, 0.3, 0.2), (FIRE_S - 0.5, 0.22, 0.14), (FIRE_S + 0.5, 0.22, 0.17), (FIRE_S + 0.72, 0.3, 0.13))):
        with loose(f'cand{i}', 1, 1.6):
            candlestick(M @ T((s, y, D + 0.13)), h, c)
    # small snow globe next to the clock
    with loose('snowglobe', 1, 1.8):
        snow_globe(M @ T((FIRE_S + 0.93, y, D + 0.12)))


def snow_globe(m):
    """The city at midnight in a glass ball, with the Year Whale swimming past the
    clock tower. It faces local +z (into the room)."""
    lathe('walnut', [(0, 0), (0.07, 0), (0.07, 0.015), (0.055, 0.025), (0.06, 0.05), (0, 0.05)], 36, M=m)
    torus('brass', 0.062, 0.004, (0, 0.012, 0), 36, 6, M=m)
    # the cloche's glass: its soft reflection does not hide what is inside
    lathe('glass_cloche', [(0.045, 0.048)] + [(0.068 * math.cos(a), 0.11 + 0.068 * math.sin(a)) for a in np.linspace(-PI * 0.27, PI / 2, 20)], 36, M=m)
    lathe('snow', [(0, 0.05), (0.05, 0.052), (0.034, 0.064), (0, 0.068)], 24, M=m)

    def lit(x, yy, z):
        polygon('sconce_glass', [[(x - 0.0016, yy - 0.0022), (x + 0.0016, yy - 0.0022), (x + 0.0016, yy + 0.0022), (x - 0.0016, yy + 0.0022)]], M=m, z=z + 0.0004)

    # a low skyline behind: snow on every roof, a few windows still lit
    for mat, x, z, w, h in (('facade_trim', -0.037, -0.004, 0.015, 0.030), ('walnut_dark', -0.022, -0.028, 0.014, 0.048),
                            ('facade_trim', 0.008, -0.031, 0.016, 0.040), ('walnut_dark', 0.028, -0.016, 0.013, 0.031),
                            ('facade_trim', 0.042, 0.004, 0.011, 0.018)):
        top = 0.062 + h
        box(mat, x - w / 2, x + w / 2, 0.056, top, z - w / 2, z + w / 2, r=0.001, seg=1, M=m)
        box('snow', x - w / 2 - 0.001, x + w / 2 + 0.001, top, top + 0.0035, z - w / 2 - 0.001, z + w / 2 + 0.001, r=0.0017, seg=1, M=m)
        for k, yy in enumerate(np.arange(0.072, top - 0.005, 0.01)):
            lit(x + (0.003 if k % 2 else -0.003), yy, z + w / 2)

    # the clock tower: shaft, cornice, a face that reads five to midnight, gilt roof
    tx, tz = -0.012, -0.006
    box('ivory', tx - 0.010, tx + 0.010, 0.06, 0.122, tz - 0.009, tz + 0.009, r=0.0012, seg=1, M=m)
    box('gold', tx - 0.013, tx + 0.013, 0.122, 0.126, tz - 0.012, tz + 0.012, r=0.001, seg=1, M=m)
    box('ivory', tx - 0.011, tx + 0.011, 0.126, 0.148, tz - 0.010, tz + 0.010, r=0.0012, seg=1, M=m)
    box('gold', tx - 0.013, tx + 0.013, 0.148, 0.151, tz - 0.012, tz + 0.012, r=0.001, seg=1, M=m)
    lathe('gold', [(0, 0.151), (0.0165, 0.151), (0.002, 0.171), (0, 0.171)], 4, pos=(tx, 0, tz), M=m, crease=20, a0=PI / 4, a1=PI / 4 + TAU)
    sphere('gold', 0.0026, (tx, 0.173, tz), 8, 4, M=m)
    for yy in (0.078, 0.092, 0.106):
        lit(tx, yy, tz + 0.009)
    face = (tx, 0.137, tz + 0.0108)
    polygon('paper', [arc_pts(face[0], face[1], 0.0082, 0, TAU, 24)[:-1]], M=m, z=face[2])
    torus('gold', 0.0086, 0.0011, (0, 0, 0), 24, 5, M=m @ T(face, rx=90))
    for ang, long in ((90, 0.0068), (120, 0.0046)):  # minute hand at twelve, hour hand near it
        a = math.radians(ang)
        tube('black', [(face[0], face[1], face[2] + 0.0008), (face[0] + long * math.cos(a), face[1] + long * math.sin(a), face[2] + 0.0008)], 0.0007, 4, M=m)

    # the whale, pale and faintly glowing, nose up as it swims across the front of the tower;
    # turned a little towards the room, with a generous forked fluke and a spout so that it reads as a whale at a glance
    whale_figure(m @ T((0.011, 0.101, 0.028), ry=-16, rz=13, rx=22) @ mat_scale((1.0, 1.2, 1.15)), 0.062, 'whale_glow', fluke=1.8)
    for side in (-1, 1):
        tube('whale_glow', catmull([(0.022, 0.113, 0.031), (0.022, 0.122, 0.031), (0.022 + side * 0.004, 0.127, 0.031),
                                    (0.022 + side * 0.008, 0.123, 0.031)], 5), 0.0007, 4, M=m)
    # its stardust
    for x, yy, z in ((-0.034, 0.096, 0.026), (-0.045, 0.112, 0.012), (-0.038, 0.135, 0.014), (-0.018, 0.160, 0.016),
                     (0.014, 0.156, 0.008), (0.030, 0.140, -0.004), (0.046, 0.122, 0.010), (0.028, 0.083, 0.036),
                     (-0.006, 0.084, 0.044), (0.020, 0.168, -0.008), (-0.046, 0.134, -0.008), (0.044, 0.092, 0.024)):
        sphere('whale_glow', 0.0011, (x, yy, z), 6, 4, M=m)


def candlestick(m, h, ch):
    lathe('brass', [(0, 0), (0.058, 0), (0.058, 0.008), (0.04, 0.016), (0.018, 0.026), (0.012, 0.05), (0.022, 0.07), (0.012, 0.09),
                    (0.009, h - 0.06), (0.018, h - 0.035), (0.01, h - 0.02), (0.03, h - 0.008), (0.033, h), (0.013, h + 0.002), (0, h + 0.002)], 32, M=m)
    lathe('wax', [(0, h), (0.0125, h), (0.012, h + ch), (0.008, h + ch + 0.004), (0, h + ch - 0.003)], 20, M=m)
    tube('black', [(0, h + ch - 0.004, 0), (0.002, h + ch + 0.012, 0)], 0.0016, 5, M=m)
    for k in range(3):
        a = k * 2.2 + h * 9
        tube('wax', [(0.012 * math.cos(a), h + ch - 0.002, 0.012 * math.sin(a)), (0.0125 * math.cos(a), h + ch - 0.035 - 0.015 * k, 0.0125 * math.sin(a))],
             lambda t: 0.0028 + 0.0015 * t, 6, M=m)
    B.marker('m_flame', P(m, 0, h + ch + 0.014, 0), size=1.0)


def sunburst_mirror():
    M = FW @ T((FIRE_S, 2.34, 0.36 + 0.012))
    with B.ctx('wall_w', 0, 1.2):
        for i in range(36):
            a = TAU * i / 36 + PI / 2
            long = i % 2 == 0
            r0, r1 = 0.33, (0.8 if long else 0.6) if i % 4 != 2 else 0.7
            w = 0.033 if long else 0.02
            pts = [(r0, -w * 0.35), (r1, -w * 0.6), (r1 + 0.035 if long else r1 + 0.012, 0), (r1, w * 0.6), (r0, w * 0.35)]
            ca, sa = math.cos(a), math.sin(a)
            extrude('gold', [(x * ca - y * sa, x * sa + y * ca) for x, y in pts], 0.012 if long else 0.008, M=M, bevel=0.005, back=False)
            tube('brass', [(r0 * ca, r0 * sa, 0.016), ((r1 - 0.03) * ca, (r1 - 0.03) * sa, 0.016)], 0.0035, 5, M=M)
        lathe('gold', [(0.3, 0.0), (0.385, 0.0), (0.385, 0.025), (0.365, 0.045), (0.34, 0.03), (0.325, 0.045), (0.305, 0.032), (0.3, 0.012)], 72, M=M @ T(rx=90))
        polygon('mirror', [arc_pts(0, 0, 0.306, 0, TAU, 64)[:-1]], M=M, z=0.014)
        for i in range(36):
            a = TAU * i / 36
            sphere('gold', 0.009, (0.352 * math.cos(a), 0.352 * math.sin(a), 0.038), 8, 6, M=M)


# --------------------------------------------------------------------- painting
def painting():
    M = FE
    cx, cy, w, h = BED_C, 2.66, 1.84, 1.1
    with B.ctx('wall_e', 0, 1.5):
        quad('painting', (cx - w / 2, cy - h / 2, 0.035), (cx + w / 2, cy - h / 2, 0.035),
             (cx + w / 2, cy + h / 2, 0.035), (cx - w / 2, cy + h / 2, 0.035), M=M)
        prof = [(0.008, 0.0), (0.008, 0.04), (-0.008, 0.052), (-0.022, 0.044), (-0.03, 0.064), (-0.07, 0.072), (-0.082, 0.05), (-0.094, 0.052), (-0.11, 0.022), (-0.11, 0.0)]
        rect = [(cx - w / 2, cy - h / 2, 0), (cx + w / 2, cy - h / 2, 0), (cx + w / 2, cy + h / 2, 0), (cx - w / 2, cy + h / 2, 0)]
        sweep('gold', prof, rect, up=(0, 0, 1), closed=True, M=M)
        for sx in (-1, 1):
            for sy in (-1, 1):
                c = V(cx + sx * (w / 2 + 0.06), cy + sy * (h / 2 + 0.06), 0.07)
                for k, L in enumerate((0.1, 0.08, 0.1)):
                    d = V(-sx, 0, 0) if k == 0 else (V(0, -sy, 0) if k == 2 else V(-sx * 0.7, -sy * 0.7, 0))
                    tube('gold', [c, c + d * L], 0.008, 6, M=M)
                sphere('gold', 0.02, tuple(c), 12, 8, M=M)
        # picture light
        yl = cy + h / 2 + 0.17
        tube('brass', [(cx, yl - 0.06, 0.02), (cx, yl + 0.04, 0.09), (cx, yl + 0.02, 0.18)], 0.012, 8, M=M)
        tube('brass', [(cx - 0.36, yl + 0.02, 0.19), (cx + 0.36, yl + 0.02, 0.19)], 0.028, 14, M=M)
        tube('bulb_dim', [(cx - 0.33, yl - 0.008, 0.185), (cx + 0.33, yl - 0.008, 0.185)], 0.008, 6, M=M)
        B.marker('light_picture', P(M, cx, yl - 0.035, 0.18), 'wall_e')


# --------------------------------------------------------------------- writing desk
def desk():
    M = FS  # s = -x, z = distance from the south wall
    c = 2.8
    with B.ctx('static', 1, 1.1):
        rbox('walnut', (1.62, 0.045, 0.72), (c, 0.748, 0.43), r=0.014, seg=3, M=M)
        rbox('leather_green', (1.24, 0.006, 0.52), (c, 0.7722, 0.44), r=0.002, M=M)
        rect_frame_h('brass', c - 0.64, c + 0.64, 0.17, 0.71, 0.775, M)
        rbox('walnut', (1.5, 0.12, 0.62), (c, 0.665, 0.41), r=0.012, M=M)
        for dx in (-0.5, 0.0, 0.5):
            rbox('walnut_burl', (0.44, 0.085, 0.014), (c + dx, 0.665, 0.726), r=0.006, M=M)
            tube('brass', [(c + dx - 0.05, 0.665, 0.733), (c + dx - 0.035, 0.665, 0.754), (c + dx + 0.035, 0.665, 0.754), (c + dx + 0.05, 0.665, 0.733)], 0.006, 8, M=M)
        rbox('brass', (1.52, 0.01, 0.64), (c, 0.602, 0.41), r=0.003, M=M)
        for dx in (-0.71, 0.71):
            for dz in (0.14, 0.68):
                lathe('walnut', [(0, 0.05), (0.02, 0.05), (0.042, 0.62), (0, 0.62)], 8, pos=(c + dx, 0, dz), M=M)
                lathe('brass', [(0, 0), (0.013, 0), (0.022, 0.06), (0, 0.06)], 8, pos=(c + dx, 0, dz), M=M)
                lathe('brass', [(0.038, 0.55), (0.046, 0.57), (0.044, 0.6)], 8, pos=(c + dx, 0, dz), M=M)
    ledger()
    telephone()
    banker_lamp()
    guest_card()
    with loose('inkwell', 1, 2.0):
        m = M @ T((2.42, 0.775, 0.22))
        lathe('glass_blue', [(0, 0), (0.035, 0), (0.04, 0.02), (0.035, 0.045), (0.015, 0.055), (0.018, 0.064)], 8, M=m)
        lathe('brass', [(0.02, 0.062), (0.022, 0.075), (0.01, 0.082), (0, 0.09)], 16, M=m)
    with loose('pen', 1, 2.0):
        m = M @ T((2.5, 0.784, 0.45), ry=28)
        tube('black', [(-0.075, 0, 0), (0.06, 0, 0)], 0.008, 10, M=m)
        tube('gold', [(0.06, 0, 0), (0.098, 0, 0)], lambda t: 0.007 * (1 - t) + 0.0008, 8, M=m)
        torus('gold', 0.0085, 0.0018, (0, 0, 0), 16, 6, M=m @ T((-0.015, 0, 0), rz=90))
    with loose('letters', 1, 2.0):
        for i in range(3):
            m = M @ T((3.02, 0.778 + i * 0.006, 0.6), ry=-14 + i * 9)
            rbox('paper', (0.2, 0.005, 0.13), (0, 0, 0), r=0.001, M=m)
        sphere('ribbon', 0.018, (0, 0.009, 0), 12, 6, M=m, sy=0.3)


def rect_frame_h(mat, x0, x1, z0, z1, y, M):
    pts = [(x0, y, z0), (x0, y, z1), (x1, y, z1), (x1, y, z0)]
    sweep(mat, [(-0.007, 0), (-0.007, 0.003), (0.007, 0.003), (0.007, 0)], pts, closed=True, M=M)


def ledger():
    # open book, readable by someone standing north of the desk looking south
    M = FS @ T((2.62, 0.776, 0.55))  # local x = viewer's right, -z = away (towards the wall)
    with loose('ledger', 1, 1.8):
        rbox('leather_ox', (0.54, 0.012, 0.38), (0, 0.006, 0), r=0.005, M=M)
        for sx in (-1, 1):
            rbox('brass', (0.03, 0.015, 0.03), (sx * 0.255, 0.006, -0.175), r=0.004, M=M)
            rbox('brass', (0.03, 0.015, 0.03), (sx * 0.255, 0.006, 0.175), r=0.004, M=M)
        for side in (-1, 1):
            def page(u, v, side=side):
                x = side * (0.004 + 0.245 * u)
                z = 0.172 - 0.344 * v
                y = 0.0135 + 0.03 * math.sin(min(1.0, u * 1.15) * PI * 0.62) ** 0.8 * (1 - 0.25 * u * u)
                return (x, y, z)

            def uvf(u, v, side=side):
                return (0.5 + side * 0.5 * u, v)

            grid('ledger_page', page, 24, 6, M=M, uvfn=uvf, flip=side < 0)
            for v in (0.0, 1.0):
                pts = [page(u, v) for u in np.linspace(0, 1, 20)]
                # page block edge
                for i in range(19):
                    a, b_ = pts[i], pts[i + 1]
                    q = [(a[0], 0.012, a[2]), (b_[0], 0.012, b_[2]), b_, a]
                    if (v == 0.0) != (side > 0):
                        q = q[::-1]
                    quad('paper_edge', *q, M=M)
            e = page(1.0, 0.0)[1]
            quad('paper_edge', (side * 0.249, 0.012, 0.172 if side > 0 else -0.172), (side * 0.249, 0.012, -0.172 if side > 0 else 0.172),
                 (side * 0.249, e, -0.172 if side > 0 else 0.172), (side * 0.249, e, 0.172 if side > 0 else -0.172), M=M)
        tube('ribbon', catmull([(0.002, 0.02, -0.17), (0.01, 0.024, 0.06), (0.03, 0.015, 0.19), (0.04, 0.002, 0.22)], 8), 0.006, 6, M=M, flat=0.25)


def telephone():
    # candlestick-free rotary "cradle" telephone in black bakelite with brass
    M = FS @ T((2.15, 0.776, 0.33), ry=12)
    with loose('phone', 1, 1.9):
        lathe('black', [(0, 0), (0.115, 0), (0.118, 0.012), (0.1, 0.04), (0.072, 0.095), (0.055, 0.105), (0, 0.108)], 40, M=M, squareness=4.0)
        torus('brass', 0.116, 0.004, (0, 0.014, 0), 40, 6, M=M) if False else None
        dial = M @ T((0, 0.066, 0.083), rx=-57)
        lathe('brass', [(0, 0), (0.052, 0), (0.052, 0.006), (0.047, 0.01), (0, 0.01)], 36, M=dial)
        polygon('dial', [arc_pts(0, 0, 0.046, 0, TAU, 36)[:-1]], M=dial @ T((0, 0.0105, 0), rx=-90), uvbox=(-0.046, -0.046, 0.046, 0.046))
        sphere('brass', 0.008, (0, 0.012, 0), 10, 8, M=dial)
        for sx in (-1, 1):
            tube('brass', [(sx * 0.05, 0.095, -0.01), (sx * 0.062, 0.135, -0.012)], 0.009, 8, M=M)
            tube('brass', [(sx * 0.062, 0.133, -0.012), (sx * 0.085, 0.152, -0.012)], 0.006, 8, M=M)
            tube('brass', [(sx * 0.062, 0.133, -0.012), (sx * 0.039, 0.152, -0.012)], 0.006, 8, M=M)
        grip = catmull([(-0.1, 0.165, -0.012), (-0.06, 0.188, -0.012), (0, 0.194, -0.012), (0.06, 0.188, -0.012), (0.1, 0.165, -0.012)], 8)
        tube('black', grip, 0.0145, 12, M=M)
        for sx in (-1, 1):
            m = M @ T((sx * 0.1, 0.163, -0.012), rz=sx * 24)
            lathe('black', [(0, 0.022), (0.022, 0.018), (0.02, -0.004), (0.036, -0.018), (0.034, -0.028), (0, -0.026)], 24, M=m)
            torus('brass', 0.035, 0.0028, (0, -0.021, 0), 24, 6, M=m)
        # coiled cord
        base = catmull([(-0.118, 0.14, -0.012), (-0.19, 0.04, 0.01), (-0.14, 0.012, -0.09), (-0.05, 0.02, -0.11)], 30)
        pts = []
        L = arclen(base)
        for i in range(len(base)):
            tng = norm(base[min(i + 1, len(base) - 1)] - base[max(i - 1, 0)])
            a = norm(np.cross(tng, V(0, 1, 0)))
            b_ = np.cross(tng, a)
            sub = 6
            nxt = base[min(i + 1, len(base) - 1)]
            for k in range(sub):
                f = k / sub
                p = base[i] * (1 - f) + nxt * f
                th = (L[i] + f * np.linalg.norm(nxt - base[i])) * 600
                pts.append(p + (a * math.cos(th) + b_ * math.sin(th)) * 0.009)
        tube('black', pts, 0.0028, 5, M=M)


def banker_lamp():
    M = FS @ T((3.36, 0.775, 0.33), ry=-14)
    with loose('lamp_desk', 1, 1.8):
        lathe('brass', [(0, 0), (0.11, 0), (0.11, 0.012), (0.09, 0.024), (0.03, 0.035), (0, 0.035)], 48, M=M, scale_xz=(1.15, 0.8))
        for sx in (-1, 1):
            tube('brass', catmull([(sx * 0.035, 0.03, -0.02), (sx * 0.075, 0.16, -0.05), (sx * 0.15, 0.3, -0.005)], 10), 0.0085, 10, M=M)
            sphere('brass', 0.016, (sx * 0.15, 0.3, -0.005), 12, 8, M=M)

        def shade(u, v):
            x = -0.145 + 0.29 * u
            a = PI * (0.02 + 0.96 * v)
            r = 0.072
            return (x, 0.292 + r * math.sin(a) * 0.95, 0.008 + r * math.cos(a))

        grid('shade_green', shade, 8, 28, M=M)
        for u in (0.0, 1.0):
            tube('brass', [shade(u, v) for v in np.linspace(0, 1, 24)], 0.005, 6, M=M)
            x = shade(u, 0)[0]
            disc = [(x, shade(u, v)[1], shade(u, v)[2]) for v in np.linspace(0, 1, 24)]
            polygon_x('shade_green', disc, M)
        for v in (0.0, 1.0):
            tube('brass', [shade(u, v) for u in np.linspace(0, 1, 4)], 0.0045, 6, M=M)
        tube('bulb', [(-0.09, 0.31, 0.008), (0.09, 0.31, 0.008)], 0.014, 10, M=M)
        tube('brass', [(0.11, 0.29, 0.04), (0.11, 0.2, 0.06)], 0.0016, 4, M=M)
        sphere('brass', 0.007, (0.11, 0.196, 0.06), 8, 6, M=M)
        B.marker('light_desk', P(M, 0, 0.27, 0.02))


def polygon_x(mat, pts, M):
    """Planar fan in a plane of constant x."""
    n = len(pts)
    c = np.mean(np.array(pts), axis=0)
    sgn = 1 if pts[0][0] > 0 else -1
    for i in range(n - 1):
        tri = [c, np.array(pts[i]), np.array(pts[i + 1])]
        nr = V(sgn, 0, 0)
        p = Part(mat, np.array(tri), [(0, 1, 2)], [np.tile(nr, (3, 1))], None,
                 [np.array([(q[2], q[1]) for q in tri])], [0])
        orient(p)
        add(p, M.copy())


def guest_card():
    # a tented card facing north (the reader), leaning back towards the wall
    M = FS @ T((3.04, 0.776, 0.6), ry=10)
    with loose('guestcard', 1, 2.6):
        w, h = 0.25, 0.175
        tilt = math.radians(30)
        top = V(0, h * math.cos(tilt), -h * math.sin(tilt))
        nrm = V(0, math.sin(tilt), math.cos(tilt))
        a, b_ = V(-w / 2, 0.004, 0.02), V(w / 2, 0.004, 0.02)
        off = nrm * 0.0012
        quad('guestcard', a + off, b_ + off, b_ + top + off, a + top + off, M=M)
        quad('paper', b_ - off, a - off, a + top - off, b_ + top - off, M=M)
        back = V(0, h * math.cos(tilt), h * math.sin(tilt))
        foot = V(0, 0.004, 0.02) + top - back
        quad('paper', V(-w / 2, 0.004, foot[2]), V(w / 2, 0.004, foot[2]), b_ + top - off * 2, a + top - off * 2, M=M)
        quad('paper', a + top - off * 2, b_ + top - off * 2, V(w / 2, 0.004, foot[2]), V(-w / 2, 0.004, foot[2]), M=M)


def desk_chair():
    M = T((-2.82, 0, 2.72), ry=6)
    with loose('desk_chair', 1, 1.0):
        cushion('velvet_emerald', 0.47, 0.45, 0.11, M @ T((0, 0.475, 0)), puff=0.28, pipe='gold_trim', seed=55)
        rbox('walnut', (0.48, 0.07, 0.46), (0, 0.41, 0), r=0.02, seg=3, M=M)
        rbox('brass', (0.49, 0.01, 0.47), (0, 0.38, 0), r=0.003, M=M)
        for dx in (-0.21, 0.21):
            lathe('walnut', [(0, 0.04), (0.015, 0.04), (0.028, 0.39), (0, 0.39)], 12, pos=(dx, 0, 0.19), M=M)
            lathe('brass', [(0, 0), (0.012, 0), (0.016, 0.045), (0, 0.045)], 12, pos=(dx, 0, 0.19), M=M)
            tube('walnut', catmull([(dx * 1.03, 0.0, -0.27), (dx, 0.2, -0.2), (dx * 0.98, 0.45, -0.2), (dx * 0.95, 0.72, -0.24), (dx * 0.86, 0.95, -0.28)], 8), 0.023, 10, M=M, flat=0.75)
        crest = catmull([(-0.2, 0.93, -0.275), (-0.1, 0.985, -0.29), (0, 1.0, -0.295), (0.1, 0.985, -0.29), (0.2, 0.93, -0.275)], 8)
        tube('walnut', crest, 0.032, 12, M=M, flat=0.6)
        tube('walnut', [(-0.2, 0.62, -0.225), (0.2, 0.62, -0.225)], 0.018, 8, M=M)
        for i in range(7):
            a = math.radians(-36 + i * 12)
            tube('gold', [(0, 0.64, -0.232), (0.3 * math.sin(a), 0.64 + 0.32 * math.cos(a), -0.268 - 0.02 * math.cos(a))],
                 lambda t: 0.006 + 0.008 * t, 8, M=M, flat=0.5)
        lathe('gold', [(0, 0), (0.05, 0), (0.035, 0.016), (0, 0.02)], 24, M=M @ T((0, 0.645, -0.222), rx=90))


# --------------------------------------------------------------------- grandfather clock
def grandfather_clock():
    B.def_root('int_clock', (-4.5, 0, 3.6), 'static')
    M = T((-4.5, 0, 3.6), ry=135)
    with B.ctx('int_clock', 1, 1.0):
        rbox('walnut', (0.6, 0.09, 0.36), (0, 0.045, 0), r=0.015, M=M)
        rbox('walnut', (0.52, 0.34, 0.31), (0, 0.26, 0), r=0.015, M=M)
        rbox('walnut_burl', (0.38, 0.22, 0.012), (0, 0.26, 0.157), r=0.005, M=M)
        rect_frame('brass', -0.19, 0.19, 0.15, 0.37, 0.165, [(p[0] * 0.5, p[1] * 0.5) for p in FRAME_P], M)
        for y in (0.44, 1.66):
            rbox('walnut', (0.56, 0.05, 0.34), (0, y, 0), r=0.02, seg=3, M=M)
            rbox('brass', (0.565, 0.01, 0.345), (0, y - 0.03 if y < 1 else y + 0.03, 0), r=0.003, M=M)
        # trunk: sides, back, front frame around the glazed door
        for sx in (-1, 1):
            rbox('walnut', (0.06, 1.2, 0.25), (sx * 0.185, 1.05, -0.005), r=0.01, M=M)
            for k in (-1, 0, 1):
                tube('walnut_burl', [(sx * 0.185 + k * 0.016, 0.52, 0.12), (sx * 0.185 + k * 0.016, 1.58, 0.12)], 0.007, 6, M=M)
        rbox('walnut_dark', (0.32, 1.2, 0.02), (0, 1.05, -0.12), r=0.003, M=M)
        rbox('walnut', (0.32, 0.09, 0.03), (0, 0.51, 0.105), r=0.008, M=M)
        rbox('walnut', (0.32, 0.09, 0.03), (0, 1.585, 0.105), r=0.008, M=M)
        arch = [(-0.135, 0.56, 0.122), (0.135, 0.56, 0.122), (0.135, 1.41, 0.122)] + [(0.135 * math.cos(a), 1.41 + 0.13 * math.sin(a), 0.122) for a in np.linspace(0, PI, 24)[1:]]
        sweep('brass', [(-0.008, 0), (-0.008, 0.008), (0.008, 0.008), (0.008, 0)], arch, up=(0, 0, 1), closed=True, M=M)
        polygon('glass_cloche', [[(p[0], p[1]) for p in arch]], M=M, z=0.118, uvbox=(-0.14, 0.56, 0.14, 1.54))
        # chains and weights
        for sx in (-0.085, 0.085):
            tube('brass', [(sx, 1.6, -0.06), (sx, 0.95 - sx, -0.06)], 0.003, 5, M=M)
            lathe('brass', [(0, 0), (0.028, 0.012), (0.028, 0.19), (0.012, 0.21), (0, 0.22)], 20, pos=(sx, 0.74 - sx, -0.06), M=M)
        # hood
        rbox('walnut', (0.56, 0.54, 0.33), (0, 1.97, 0), r=0.016, M=M)
        for sx in (-1, 1):
            lathe('brass', [(0, 0), (0.032, 0), (0.032, 0.03), (0.02, 0.05), (0.018, 0.41), (0.03, 0.44), (0.03, 0.47), (0, 0.47)], 16, pos=(sx * 0.245, 1.725, 0.15), M=M, flute=(12, 0.15))
        lathe('brass', [(0.19, 0), (0.228, 0.006), (0.228, 0.022), (0.205, 0.03), (0.19, 0.016)], 64, M=M @ T((0, 1.97, 0.165), rx=90))
        polygon('clockface_grand', [arc_pts(0, 1.97, 0.194, 0, TAU, 64)[:-1]], M=M, z=0.178, uvbox=(-0.194, 1.776, 0.194, 2.164))
        B.marker('m_clock_grand', P(M, 0, 1.97, 0.19), 'int_clock', quat_from=M, radius=0.17)
        # stepped Deco crown with sunburst
        for j, (w, y, h) in enumerate(((0.62, 2.27, 0.06), (0.48, 2.33, 0.055), (0.34, 2.385, 0.05))):
            rbox('walnut', (w, h, 0.37 - j * 0.03), (0, y, 0), r=0.012, M=M)
            rbox('brass', (w + 0.008, 0.01, 0.378 - j * 0.03), (0, y + h / 2, 0), r=0.003, M=M)
        for i in range(11):
            a = PI * i / 10
            tube('gold', [(0.05 * math.cos(a), 2.415 + 0.05 * math.sin(a), 0.11), (0.165 * math.cos(a), 2.415 + 0.15 * math.sin(a), 0.11)],
                 lambda t: 0.005 + 0.01 * t, 6, M=M, flat=0.5)
        lathe('gold', [(0, 0), (0.055, 0), (0.04, 0.02), (0, 0.025)], 24, M=M @ T((0, 2.415, 0.11), rx=90))
    B.def_root('pendulum', P(M, 0, 1.5, 0.04), 'int_clock', {'quat': [0, math.sin(math.radians(135) / 2), 0, math.cos(math.radians(135) / 2)]})
    with B.ctx('pendulum', 1, 1.0):
        tube('brass', [(0, 1.5, 0.04), (0, 0.84, 0.04)], 0.006, 8, M=M)
        lathe('brass', [(0, -0.018), (0.07, -0.01), (0.082, 0.0), (0.07, 0.01), (0, 0.018)], 40, M=M @ T((0, 0.82, 0.04), rx=90))
        lathe('gold', [(0, 0), (0.045, 0.002), (0.03, 0.016), (0, 0.02)], 32, M=M @ T((0, 0.82, 0.048), rx=90))


# --------------------------------------------------------------------- gramophone
def gramophone_cabinet():
    M = T((2.6, 0, 3.55), ry=180)
    with B.ctx('static', 1, 1.0):
        rbox('walnut', (0.98, 0.56, 0.5), (0, 0.42, 0), r=0.035, seg=3, M=M)
        rbox('marble_black', (1.02, 0.035, 0.53), (0, 0.718, 0), r=0.008, M=M)
        rbox('brass', (1.0, 0.012, 0.51), (0, 0.694, 0), r=0.004, M=M)
        rbox('brass', (1.0, 0.014, 0.51), (0, 0.145, 0), r=0.004, M=M)
        for sx in (-1, 1):
            rbox('walnut_burl', (0.43, 0.48, 0.016), (sx * 0.23, 0.42, 0.252), r=0.007, M=M)
            for i in range(9):
                a = PI * (0.02 + 0.48 * i / 8)
                tube('brass', [(sx * 0.05, 0.215, 0.263), (sx * (0.05 + 0.32 * math.cos(a)), 0.215 + 0.38 * math.sin(a) ** 0.9, 0.263)], 0.004, 5, M=M)
            tube('brass', [(sx * 0.035, 0.36, 0.264), (sx * 0.035, 0.5, 0.264), ], 0.009, 8, M=M)
            for dz in (-0.19, 0.19):
                lathe('brass', [(0, 0), (0.016, 0), (0.032, 0.14), (0, 0.14)], 14, pos=(sx * 0.42, 0, dz), M=M)


def gramophone():
    M = T((2.55, 0.736, 3.53), ry=180)
    with loose('gramophone', 1, 1.6):
        rbox('walnut_burl', (0.44, 0.14, 0.44), (0, 0.082, 0), r=0.02, seg=3, M=M)
        rbox('walnut', (0.47, 0.025, 0.47), (0, 0.012, 0), r=0.008, M=M)
        rbox('brass', (0.452, 0.012, 0.452), (0, 0.146, 0), r=0.004, M=M)
        rect_frame('brass', -0.17, 0.17, 0.035, 0.125, 0.222, [(p[0] * 0.5, p[1] * 0.5) for p in FRAME_P], M)
        lathe('brass', [(0, 0.152), (0.175, 0.152), (0.175, 0.162), (0, 0.164)], 64, M=M @ T((-0.02, 0, 0.025)))
        cyl('brass', 0.004, 0.164, 0.19, 10, M=M @ T((-0.02, 0, 0.025)))
        # crank
        tube('brass', [(0.22, 0.08, 0.02), (0.27, 0.08, 0.02), (0.29, 0.08, 0.02), (0.29, 0.035, 0.07)], 0.008, 8, M=M)
        tube('walnut_dark', [(0.29, 0.035, 0.07), (0.34, 0.035, 0.07)], 0.015, 10, M=M)
        # horn: elbow from the back of the box, flaring towards the room
        path = catmull([(-0.02, 0.17, -0.17), (-0.02, 0.28, -0.2), (-0.01, 0.4, -0.17), (0.0, 0.48, -0.07), (0.02, 0.54, 0.07), (0.04, 0.585, 0.22)], 14)
        L = arclen(path)
        total = L[-1]
        tang = np.gradient(path, axis=0)
        tang = norm(tang)

        def horn(u, v):
            d = v * total
            p = np.array([np.interp(d, L, path[:, k]) for k in range(3)])
            t = norm(np.array([np.interp(d, L, tang[:, k]) for k in range(3)]))
            r = 0.014 + 0.03 * v + 0.245 * v ** 4.2
            e1 = norm(np.cross(t, V(1, 0, 0)))
            e2 = np.cross(t, e1)
            a = TAU * u
            r *= 1 + 0.07 * v ** 4 * abs(math.sin(a * 4.5)) - 0.03 * v ** 4
            q = p + (e1 * math.cos(a) + e2 * math.sin(a)) * r + t * (0.03 * v ** 8 * abs(math.sin(a * 4.5)))
            return tuple(q)

        grid('brass_horn', horn, 108, 44, closed_u=True, M=M)
        tube('brass', [horn(u, 1.0) for u in np.linspace(0, 1, 120)], 0.0065, 6, M=M, closed=True)
        for k in range(12):
            tube('brass', [horn(k / 12 + 1 / 24, v) for v in np.linspace(0.1, 1, 30)], 0.0028, 4, M=M)
        cyl('brass', 0.03, 0.14, 0.19, 20, M=M @ T((-0.02, 0, -0.17)))
        B.marker('m_horn', P(M, 0.04, 0.585, 0.22))
    rec_c = P(M, -0.02, 0.1665, 0.025)
    B.def_root('record', rec_c, 'loose_gramophone')
    with B.ctx('record', 1, 1.6):
        m = M @ T((-0.02, 0.1668, 0.025))
        disc = arc_pts(0, 0, 0.165, 0, TAU, 72)[:-1]
        polygon('record', [disc], M=m @ T(rx=-90), uvbox=(-0.165, -0.165, 0.165, 0.165))
        torus('black', 0.165, 0.0022, (0, -0.001, 0), 72, 6, M=m)
    arm_p = P(M, 0.165, 0.19, -0.1)
    B.def_root('tonearm', arm_p, 'loose_gramophone')
    with B.ctx('tonearm', 1, 1.6):
        cyl('brass', 0.022, 0.15, 0.2, 20, pos=(0.165, 0, -0.1), M=M)
        sphere('brass', 0.017, (0.165, 0.205, -0.1), 14, 10, M=M)
        tube('silver', catmull([(0.165, 0.205, -0.1), (0.182, 0.206, -0.02), (0.168, 0.2, 0.06), (0.15, 0.19, 0.105)], 10), 0.0065, 8, M=M)
        lathe('brass', [(0, -0.012), (0.02, -0.008), (0.022, 0.01), (0, 0.016)], 20, M=M @ T((0.148, 0.187, 0.108)))


# --------------------------------------------------------------------- bookshelf
SPINES = 24


def book(M, s, y, depth_front, th, h, d, spine, lean=0.0, horiz=False):
    """Book standing on a shelf; local +z is the spine facing the room."""
    u0 = spine / SPINES
    du = 1 / SPINES
    plain = (u0 + du * 0.3, 0.012, u0 + du * 0.7, 0.03)
    uv = {'+z': (u0 + du * 0.04, 0.05, u0 + du * 0.96, 0.99), '-z': plain, '+x': plain, '-x': plain, '+y': plain, '-y': plain}
    if horiz:
        m = M @ T((s, y + th / 2, depth_front - d / 2), rz=90)
    else:
        m = M @ T((s, y, depth_front - d / 2), rz=lean) @ T((0, h / 2, 0))
    rbox('books', (th, h, d), (0, 0, 0), r=min(0.007, th * 0.28), seg=1, M=m, uv=uv)
    rbox('paper_edge', (th - 0.006, 0.003, d - 0.012), (0, h / 2 - 0.0006, -0.004), r=0.001, seg=1, M=m, skip=('-y',))


def bookshelf():
    M = FE  # s = world z
    s0, s1 = 1.76, 3.78
    depth, H = 0.36, 2.72
    shelves = [0.12, 0.62, 1.12, 1.62, 2.12]
    with B.ctx('static', 1, 0.8):
        for s in (s0 + 0.02, s1 - 0.02, (s0 + s1) / 2):
            rbox('walnut', (0.045, H, depth), (s, H / 2, depth / 2), r=0.008, M=M)
        rbox('walnut_dark', (s1 - s0, H, 0.015), ((s0 + s1) / 2, H / 2, 0.012), r=0.003, M=M)
        for y in shelves + [2.6]:
            rbox('walnut', (s1 - s0, 0.035, depth - 0.01), ((s0 + s1) / 2, y - 0.018, depth / 2), r=0.006, M=M)
            tube('brass', [(s0 + 0.04, y - 0.02, depth - 0.003), (s1 - 0.04, y - 0.02, depth - 0.003)], 0.006, 6, M=M)
        rbox('walnut', (s1 - s0 + 0.06, 0.1, depth + 0.03), ((s0 + s1) / 2, 0.05, depth / 2), r=0.012, M=M)
        for j, (ex, y, h) in enumerate(((0.08, H + 0.0, 0.07), (-0.2, H + 0.065, 0.06), (-0.55, H + 0.12, 0.05))):
            rbox('walnut', (s1 - s0 + ex, h, depth + 0.04 - j * 0.03), ((s0 + s1) / 2, y, depth / 2), r=0.012, M=M)
            rbox('brass', (s1 - s0 + ex + 0.006, 0.01, depth + 0.047 - j * 0.03), ((s0 + s1) / 2, y + h / 2, depth / 2), r=0.003, M=M)
        for s in (s0 + 0.02, s1 - 0.02, (s0 + s1) / 2):
            for k in (-1, 1):
                tube('brass', [(s + k * 0.012, 0.14, depth + 0.001), (s + k * 0.012, H - 0.14, depth + 0.001)], 0.004, 5, M=M)

    rng = np.random.default_rng(1923)
    floaters = 0
    mid = (s0 + s1) / 2
    # ornaments replace a stretch of books: (shelf index, bay, offset, kind)
    ornaments = {(2, 0): 'globe', (3, 1): 'whale', (1, 1): 'vase', (4, 0): 'ship', (3, 0): 'stack', (0, 1): 'stack', (2, 1): 'bookend'}
    for si, y in enumerate(shelves):
        for bay, (a, b_) in enumerate(((s0 + 0.05, mid - 0.03), (mid + 0.03, s1 - 0.05))):
            orn = ornaments.get((si, bay))
            x = a
            end = b_
            if orn and orn != 'stack':
                end = b_ - 0.33
                with B.ctx('static', 1, 1.6):
                    ornament(orn, M @ T((b_ - 0.17, y, depth - 0.14)))
            if orn == 'stack':
                end = b_ - 0.3
                yy = y
                for k in range(int(rng.integers(3, 5))):
                    th = 0.03 + 0.025 * rng.random()
                    w = 0.26 - k * 0.025 + 0.02 * rng.random()
                    with B.ctx('static', 1, 0.9):
                        book(M, b_ - 0.15, yy, depth - 0.04 - 0.01 * rng.random(), th, w, 0.2, int(rng.integers(0, SPINES)), horiz=True)
                    yy += th
            while True:
                th = 0.022 + 0.036 * rng.random() ** 1.4
                h = 0.24 + 0.15 * rng.random()
                d = 0.19 + 0.07 * rng.random()
                if x + th > end:
                    break
                spine = int(rng.integers(0, SPINES))
                lean = 0.0
                last = x + th + 0.07 > end
                if last and rng.random() < 0.8:
                    lean = 11.0 + 6 * rng.random()
                    x += h * math.sin(math.radians(lean)) * 0.75
                    if x + th / 2 > end + 0.04:
                        break
                is_float = floaters < 18 and rng.random() < 0.13 and 1 <= si <= 3 and lean == 0
                front = depth - 0.025 - 0.02 * rng.random()
                if is_float:
                    with loose(f'book{floaters}', 1, 1.0):
                        book(M, x + th / 2, y, front, th, h, d, spine)
                    floaters += 1
                else:
                    with B.ctx('static', 1, 0.75):
                        book(M, x + th / 2, y, front, th, h, d, spine, -lean if lean else 0.0)
                x += th + 0.0025
    with B.ctx('static', 1, 1.0):
        # lower cupboard stack and top ornaments
        for k, dx in enumerate((-0.55, 0.0, 0.55)):
            lathe('glass_blue' if k == 1 else 'brass', [(0, 0), (0.04, 0), (0.09, 0.07), (0.08, 0.14), (0.03, 0.19), (0.028, 0.23), (0.045, 0.25)],
                  32, pos=(mid + dx, H + 0.145 if k == 1 else H + 0.1, depth / 2), M=M, flute=(20, 0.08))
        B.marker('light_shelf', P(M, mid - 0.5, 2.55, depth - 0.02), 'static')
        B.marker('light_shelf', P(M, mid + 0.5, 2.55, depth - 0.02), 'static')


def ornament(kind, m):
    if kind == 'globe':
        lathe('brass', [(0, 0), (0.07, 0), (0.07, 0.012), (0.015, 0.03), (0.012, 0.075)], 32, M=m)
        sphere('globe', 0.105, (0, 0.185, 0), 40, 24, M=m)
        torus('brass', 0.117, 0.005, (0, 0, 0), 48, 8, M=m @ T((0, 0.185, 0), rx=90, rz=23), arc=PI)
    elif kind == 'whale':
        rbox('marble_black', (0.22, 0.03, 0.09), (0, 0.015, 0), r=0.005, M=m)
        tube('brass', [(0.0, 0.03, 0), (0.0, 0.08, 0)], 0.006, 8, M=m)
        whale_figure(m @ T((0, 0.135, 0)), 0.3, 'gold')
    elif kind == 'vase':
        lathe('jade', [(0, 0), (0.05, 0), (0.085, 0.05), (0.095, 0.11), (0.06, 0.2), (0.032, 0.25), (0.035, 0.29), (0.052, 0.31)], 48, M=m, flute=(24, 0.07))
        torus('brass', 0.052, 0.005, (0, 0.31, 0), 48, 8, M=m)
    elif kind == 'ship':
        rbox('walnut', (0.24, 0.025, 0.08), (0, 0.012, 0), r=0.004, M=m)

        def hull(u, v):
            x = -0.11 + 0.22 * u
            w = 0.032 * math.sin(PI * min(1, 0.08 + u * 0.9)) ** 0.6
            a = PI + PI * v
            return (x, 0.07 + 0.038 * math.sin(a) + 0.02 * (2 * u - 1) ** 4, w * math.cos(a))

        grid('walnut_burl', hull, 20, 10, M=m)
        for x, hh in ((-0.05, 0.14), (0.02, 0.18), (0.075, 0.11)):
            tube('brass', [(x, 0.06, 0), (x, 0.06 + hh, 0)], 0.0025, 5, M=m)
            def sail(u, v, x=x, hh=hh):
                return (x + 0.012 * math.sin(PI * u) * (1 - v * 0.6), 0.09 + (hh - 0.04) * v, (u - 0.5) * 0.085 * (1 - 0.5 * v))
            grid('paper', sail, 6, 6, M=m)
    elif kind == 'bookend':
        for x in (-0.06, 0.08):
            lathe('marble_black', [(0, 0), (0.05, 0), (0.05, 0.02), (0.035, 0.03), (0, 0.03)], 8, pos=(x, 0, 0), M=m)
            sphere('brass', 0.045, (x, 0.075, 0), 24, 16, M=m)


def whale_figure(m, length, mat, fluke=1.0):
    L = length

    def body(u, v):
        x = L * (0.5 - u)
        r = L * 0.17 * max(0.0, math.sin(PI * min(1.0, 0.04 + u * 0.93))) ** 0.6 * (1 - 0.72 * u ** 2.4)
        y = L * (0.02 + 0.1 * u ** 3.2)
        a = TAU * v
        return (x, y + r * math.sin(a) * (0.9 if math.sin(a) > 0 else 0.8), r * math.cos(a) * 0.85)

    grid(mat, body, 36, 24, closed_v=True, M=m, flip=True)
    tail = body(1.0, 0)
    for side in (-1, 1):
        def blade(u, v, side=side):
            sp = u * L * 0.19 * fluke
            ch = L * 0.085 * fluke * (1 - u) ** 0.6 + 0.001
            return (-L * 0.5 - sp * 0.45 - (v - 0.3) * ch, L * 0.12 + sp * 0.25 + 0.002 * math.sin(PI * v), side * sp)

        grid(mat, blade, 8, 6, M=m)

        def fin(u, v, side=side):
            sp = u * L * 0.22
            ch = L * 0.075 * math.sin(PI * (0.15 + 0.82 * (1 - u))) ** 0.8
            return (L * 0.17 - sp * 0.6 - (v - 0.5) * ch, -L * 0.07 - sp * 0.35, side * (L * 0.13 + sp * 0.6))

        grid(mat, fin, 8, 6, M=m)
        sphere('black', L * 0.012, (L * 0.36, L * 0.03, side * L * 0.108), 8, 6, M=m)


# --------------------------------------------------------------------- red button
def button_pedestal():
    B.def_root('int_button', (1.55, 0, -2.6), 'static')
    M = T((1.55, 0, -2.6))
    with B.ctx('int_button', 1, 1.4):
        lathe('marble_black', [(0, 0), (0.3, 0), (0.3, 0.06), (0.245, 0.065), (0.245, 0.12), (0.19, 0.125), (0.19, 0.17), (0, 0.17)], 8, M=M, crease=20, a0=PI / 8, a1=PI / 8 + TAU)
        torus('brass', 0.175, 0.012, (0, 0.172, 0), 48, 8, M=M)
        lathe('marble_black', [(0.135, 0.17), (0.115, 0.22), (0.105, 0.8), (0.125, 0.86)], 72, M=M, flute=(18, 0.1))
        for k in range(18):
            a = TAU * k / 18
            tube('brass', [(0.138 * math.cos(a), 0.18, 0.138 * math.sin(a)), (0.116 * math.cos(a), 0.23, 0.116 * math.sin(a)),
                           (0.107 * math.cos(a), 0.79, 0.107 * math.sin(a)), (0.127 * math.cos(a), 0.86, 0.127 * math.sin(a))], 0.0045, 5, M=M)
        lathe('brass', [(0.125, 0.855), (0.145, 0.865), (0.135, 0.885), (0.17, 0.91), (0.2, 0.925), (0.2, 0.935), (0, 0.935)], 64, M=M)
        lathe('plate_text', [(0.213, 0.935), (0.213, 0.982)], 96, M=M)
        lathe('marble_black', [(0, 0.93), (0.21, 0.93), (0.212, 0.937)], 64, M=M)
        lathe('brass', [(0.214, 0.98), (0.22, 0.988), (0.214, 0.998), (0.19, 1.0), (0, 1.0)], 64, M=M)
        lathe('velvet_oxblood', [(0, 1.0), (0.155, 1.0), (0.15, 1.01), (0, 1.012)], 48, M=M)
        lathe('brass', [(0.062, 1.008), (0.095, 1.01), (0.095, 1.03), (0.082, 1.045), (0.066, 1.047), (0.062, 1.035)], 48, M=M)
    B.def_root('button_cap', (1.55, 1.04, -2.6), 'int_button')
    with B.ctx('button_cap', 1, 1.4):
        lathe('button_red', [(0.06, 1.0), (0.06, 1.055), (0.055, 1.07), (0.04, 1.082), (0.02, 1.089), (0, 1.091)], 48, M=M)
    B.def_root('cloche', (1.55, 1.0, -2.6), 'int_button')
    with B.ctx('cloche', 1, 1.0):
        dome = [(0.162, 1.012), (0.162, 1.14)] + [(0.162 * math.cos(a), 1.14 + 0.15 * math.sin(a)) for a in np.linspace(0, PI / 2, 18)[1:]]
        dome[-1] = (0.001, dome[-1][1])
        lathe('glass_cloche', dome, 64, M=M, crease=60)
        torus('brass', 0.163, 0.008, (0, 1.014, 0), 64, 8, M=M)
        lathe('brass', [(0, 1.287), (0.028, 1.29), (0.012, 1.305), (0.009, 1.318), (0.024, 1.335), (0.02, 1.352), (0, 1.362)], 24, M=M)


# --------------------------------------------------------------------- rugs
def rugs():
    x0, x1, z0, z1 = -2.15, 2.25, -1.85, 1.75
    with B.ctx('static', 0, 1.25):
        quad('rug', (x0, 0.014, z1), (x1, 0.014, z1), (x1, 0.014, z0), (x0, 0.014, z0))
        for p0, p1 in (((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x1, z1), (x0, z1)), ((x0, z1), (x0, z0))):
            quad('rug_edge', (p1[0], 0.0, p1[1]), (p0[0], 0.0, p0[1]), (p0[0], 0.014, p0[1]), (p1[0], 0.014, p1[1]))
        n = 150
        for i in range(n):
            z = z0 + 0.02 + (z1 - z0 - 0.04) * i / (n - 1)
            for x, d in ((x0, -1), (x1, 1)):
                tube('rug_fringe', [(x, 0.008, z), (x + d * 0.04, 0.006, z + 0.006 * vnoise(i, d)), (x + d * (0.085 + 0.012 * vnoise(i * 3.0, d)), 0.004, z + 0.014 * vnoise(i * 1.3, d * 2))],
                     0.0038, 3, caps=False)
        cx, cz, r = -3.32, -0.45, 1.16
        ring = arc_pts(0, 0, r, 0, TAU, 96)[:-1]
        polygon('rug_round', [ring], M=T((cx, 0.008, cz), rx=-90), uvbox=(-r, -r, r, r))
        torus('rug_edge', r, 0.008, (cx, 0.004, cz), 120, 6)


# --------------------------------------------------------------------- chandelier
CHAND_RINGS = [(0.68, 2.84), (0.46, 3.13), (0.25, 3.40)]


def chandelier():
    with B.ctx('ceiling', 0, 1.0):
        lathe('brass', [(0, 3.72), (0.05, 3.72), (0.1, 3.75), (0.17, 3.79), (0.21, 3.815), (0, 3.83)], 48, flute=(24, 0.08))
        tube('brass', [(0, 3.74, 0), (0, 2.66, 0)], 0.014, 10)
        lathe('brass', [(0, 3.5), (0.045, 3.53), (0.03, 3.57), (0.055, 3.6), (0.02, 3.66), (0, 3.67)], 32)
        lathe('brass', [(0, 2.62), (0.06, 2.66), (0.03, 2.7), (0.09, 2.745), (0.1, 2.77), (0.05, 2.8), (0.03, 2.86), (0.055, 2.93), (0.02, 3.0), (0.014, 3.02)], 40, flute=(16, 0.08))
        lathe('brass', [(0, 2.52), (0.012, 2.535), (0.02, 2.57), (0.008, 2.6), (0.015, 2.625), (0, 2.63)], 20)
        for r, y in CHAND_RINGS:
            torus('brass', r, 0.013, (0, y, 0), 96, 8)
            torus('gold', r, 0.006, (0, y - 0.028, 0), 96, 6)
            n = int(round(r * 34))
            for i in range(n):
                a = TAU * i / n
                tube('gold', [(r * math.cos(a), y, r * math.sin(a)), (r * math.cos(a), y - 0.028, r * math.sin(a))], 0.0035, 5, caps=False)
                sphere('gold', 0.008, (r * math.cos(a), y + 0.016, r * math.sin(a)), 8, 5)
        # suspension chains
        for k in range(5):
            a = TAU * k / 5 + 0.3
            for (r, y), yt in zip(CHAND_RINGS, (3.55, 3.58, 3.62)):
                tube('brass', [(r * math.cos(a), y, r * math.sin(a)), (0.03 * math.cos(a), yt, 0.03 * math.sin(a))], 0.0035, 5)
        # lower arms with candle bulbs
        r, y = CHAND_RINGS[0]
        for k in range(10):
            a = TAU * k / 10
            ca, sa = math.cos(a), math.sin(a)
            pts = [(0.05, 2.77), (0.22, 2.7), (0.42, 2.72), (0.58, 2.8), (r + 0.02, 2.845), (r + 0.075, 2.87), (r + 0.08, 2.9)]
            path = catmull([(q * ca, h, q * sa) for q, h in pts], 8)
            tube('brass', path, 0.0095, 8)
            tube('gold', catmull([(0.24 * ca, 2.705, 0.24 * sa), (0.3 * ca, 2.77, 0.3 * sa), (0.26 * ca, 2.8, 0.26 * sa), (0.23 * ca, 2.77, 0.23 * sa)], 8), 0.005, 6)
            bx, bz = (r + 0.08) * ca, (r + 0.08) * sa
            candle_bulb(bx, 2.9, bz)
        r, y = CHAND_RINGS[1]
        for k in range(6):
            a = TAU * k / 6 + PI / 6
            ca, sa = math.cos(a), math.sin(a)
            tube('brass', catmull([(0.03 * ca, 3.05, 0.03 * sa), (0.25 * ca, 3.04, 0.25 * sa), (0.47 * ca, 3.14, 0.47 * sa), (0.5 * ca, 3.18, 0.5 * sa)], 8), 0.008, 8)
            candle_bulb(0.5 * ca, 3.18, 0.5 * sa)
        B.marker('light_chand_core', (0, 2.98, 0), 'ceiling')
        B.marker('m_chandelier', (0, 3.0, 0), 'ceiling', rings=CHAND_RINGS)


def candle_bulb(x, y, z):
    lathe('brass', [(0, 0), (0.02, 0.0), (0.036, 0.016), (0.03, 0.022), (0, 0.022)], 20, pos=(x, y, z))
    lathe('wax', [(0, 0.022), (0.012, 0.022), (0.012, 0.105), (0, 0.107)], 12, pos=(x, y, z))
    lathe('bulb', [(0, 0.104), (0.01, 0.112), (0.017, 0.135), (0.012, 0.162), (0.003, 0.185), (0, 0.192)], 12, pos=(x, y, z))
    B.marker('light_chand', (x, y + 0.14, z), 'ceiling')


def build_furniture():
    rugs()
    bed()
    gift_and_slippers()
    bedside_stuff()
    armchair(1, -2.98, -1.74, -62)
    armchair(2, -2.98, 0.86, -118)
    round_table()
    champagne()
    fireplace()
    mantel_items()
    sunburst_mirror()
    painting()
    desk()
    desk_chair()
    grandfather_clock()
    gramophone_cabinet()
    gramophone()
    bookshelf()
    button_pedestal()
    chandelier()
