"""Balcony: stone floor, drifted snow with a swept path, Art Deco ironwork
balustrade, brass telescope, bistro set, lantern, fir trees, fairy lights."""
import math
import numpy as np

from lib import (B, V, T, PI, TAU, rbox, box, grid, lathe, cyl, sphere, torus, tube, sweep, polygon,
                 extrude, quad, catmull, resample, vnoise, fbm, smoothstep, arc_pts, norm)
from arch import rect_frame, FRAME_P

ZN, ZS, XW = -6.8, -4.2, 5.0
PATH = [[(0.0, -4.2), (0.1, -5.0), (0.9, -5.55), (2.2, -5.75), (2.75, -5.9)],
        [(0.1, -5.0), (-0.9, -5.35), (-2.0, -5.35)]]


def _seg_dist(p, a, b_):
    ax, az = a
    bx, bz = b_
    dx, dz = bx - ax, bz - az
    t = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - az) * dz) / max(dx * dx + dz * dz, 1e-9)))
    return math.hypot(p[0] - ax - dx * t, p[1] - az - dz * t)


def path_dist(x, z):
    d = 1e9
    for line in PATH:
        for i in range(len(line) - 1):
            d = min(d, _seg_dist((x, z), line[i], line[i + 1]))
    return d


FOOTPRINTS = []
for i in range(6):
    t = i / 5
    FOOTPRINTS.append((-0.75 - 0.55 * t + (0.07 if i % 2 else -0.07), -5.6 - 0.9 * t, -28))


def snow_height(x, z):
    d = path_dist(x, z)
    k = smoothstep(0.3, 0.56, d + 0.06 * fbm(x * 3.1, z * 3.1))
    h = 0.03 + 0.022 * fbm(x * 1.7, z * 1.7, 2.0) + 0.008 * fbm(x * 6, z * 6)
    edge = max(smoothstep(-6.4, -6.72, z), smoothstep(4.62, 4.93, abs(x)), smoothstep(-4.4, -4.24, z) * smoothstep(1.5, 1.9, abs(x)))
    h += 0.06 * edge * (0.7 + 0.5 * vnoise(x * 3, z * 3))
    for fx, fz, a in FOOTPRINTS:
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        u, v = (x - fx) * ca - (z - fz) * sa, (x - fx) * sa + (z - fz) * ca
        q = (u / 0.075) ** 2 + (v / 0.14) ** 2
        if q < 1.6:
            # pressed down, never through: the stone under the snow is unlit in the bake
            h = max(h - 0.03 * smoothstep(1.6, 0.5, q), 0.009)
    # thin dusting left by the broom
    path_h = -0.006 + 0.0085 * max(0.0, vnoise(x * 9 + 3, z * 9)) + 0.004 * max(0.0, fbm(x * 23, z * 5))
    return path_h + (h - path_h) * k


def floor_and_snow():
    with B.ctx('balcony', 2, 1.0):
        quad('balcony_stone', (-5.2, 0, -4.2), (5.2, 0, -4.2), (5.2, 0, -6.95), (-5.2, 0, -6.95),
             uv=((-5.2, 4.2), (5.2, 4.2), (5.2, 6.95), (-5.2, 6.95)))
        sweep('facade', [(0, 0), (0.0, 0.06), (-0.05, 0.09), (-0.05, 0.2), (0, 0.22), (0, 0.3)],
              [(5.2, -0.3, -4.2), (5.2, -0.3, -6.95), (-5.2, -0.3, -6.95), (-5.2, -0.3, -4.2)], caps=False)
        quad('facade', (-5.2, -0.3, -6.95), (5.2, -0.3, -6.95), (5.2, -0.3, -4.2), (-5.2, -0.3, -4.2))
        # corbels under the slab
        for x in np.arange(-4.8, 4.81, 1.2):
            for j, (d, h) in enumerate(((0.5, 0.14), (0.32, 0.16), (0.16, 0.16))):
                y1 = -0.3 - sum((0.14, 0.16, 0.16)[:j])
                box('facade_trim', x - 0.11, x + 0.11, y1 - h, y1, -4.4 - d, -4.2, r=0.015)

    with B.ctx('balcony', 2, 0.9):
        def fn(u, v):
            x = -4.96 + 9.92 * u
            z = -4.205 - 2.55 * v
            return (x, snow_height(x, z), z)

        grid('snow', fn, 300, 90)


def balustrade():
    with B.ctx('balcony', 2, 1.0):
        north = [(-5 + 1.25 * i, ZN) for i in range(9)]
        west = [(-XW, ZS - 0.1), (-XW, (ZS - 0.1 + ZN) / 2), (-XW, ZN)]
        east = [(XW, ZN), (XW, (ZS - 0.1 + ZN) / 2), (XW, ZS - 0.1)]
        posts = {p for p in north + west + east}
        for x, z in sorted(posts):
            post(x, z)
        for line, inward in ((north, V(0, 0, 1)), (west, V(1, 0, 0)), (east, V(-1, 0, 0))):
            for i in range(len(line) - 1):
                a = V(line[i][0], 0, line[i][1])
                b_ = V(line[i + 1][0], 0, line[i + 1][1])
                bay(a, b_, inward)


def post(x, z):
    box('facade_trim', x - 0.09, x + 0.09, 0.0, 0.16, z - 0.09, z + 0.09, r=0.012)
    box('facade_trim', x - 0.065, x + 0.065, 0.14, 1.04, z - 0.065, z + 0.065, r=0.01)
    for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        for k in (-0.025, 0.025):
            tube('facade_trim', [(x + dx * 0.066 + dz * k, 0.22, z + dz * 0.066 + dx * k), (x + dx * 0.066 + dz * k, 0.92, z + dz * 0.066 + dx * k)], 0.011, 5)
    box('facade_trim', x - 0.095, x + 0.095, 1.03, 1.09, z - 0.095, z + 0.095, r=0.012)
    lathe('brass', [(0, 1.09), (0.055, 1.09), (0.04, 1.115), (0.015, 1.13), (0.048, 1.165), (0.035, 1.21), (0, 1.235)], 24, pos=(x, 0, z))
    snow_cap(x, 1.228, z, 0.042, 0.04)


def snow_cap(x, y, z, r, h):
    lathe('snow', [(r * 1.02, -0.012), (r, 0.0), (r * 0.82, h * 0.6), (r * 0.45, h * 0.93), (0, h)], 18, pos=(x, y, z), crease=80)


def bay(a, b_, inward):
    d = b_ - a
    L = float(np.linalg.norm(d))
    t = d / L
    mid = (a + b_) / 2
    at = lambda s, y, off=0.0: a + t * s + V(0, y, 0) + inward * off
    tube('facade_trim', [at(0.07, 0.04), at(L - 0.07, 0.04)], 0.055, 4)
    for y, r in ((0.17, 0.016), (0.84, 0.012), (0.94, 0.016)):
        tube('iron', [at(0.06, y), at(L - 0.06, y)], r, 6)
    tube('brass', [at(0.0, 1.035), at(L, 1.035)], 0.03, 10, flat=1.3)
    # snow lying along the handrail
    n = max(8, int(L / 0.06))
    pts = [at(0.09 + (L - 0.18) * i / n, 1.066 + 0.006 * vnoise(i * 0.7 + a[0], a[2])) for i in range(n + 1)]
    tube('snow', pts, lambda u, ax=a[0] * 3.3: 0.008 + 0.026 * min(1.0, u * 9, (1 - u) * 9) * (0.85 + 0.45 * vnoise(u * 8 + ax, 1.0)), 10, flat=1.0)
    # end stiles
    for s in (0.09, L - 0.09):
        tube('iron', [at(s, 0.17), at(s, 0.94)], 0.011, 6)
    # sunburst fan from the bottom centre
    c = L / 2
    half = L / 2 - 0.09
    base = 0.17
    hmax = 0.84 - base
    for k in range(9):
        ang = PI * (k + 0.5) / 9 if False else PI * k / 8
        ex, ey = math.cos(ang), math.sin(ang)
        r_hit = min(half / abs(ex) if abs(ex) > 1e-4 else 9, hmax / ey if ey > 1e-4 else 9)
        r0 = 0.1
        if ey < 0.05:
            continue
        tube('iron', [at(c + ex * r0, base + ey * r0), at(c + ex * r_hit, base + ey * r_hit)], 0.0085, 5)
    for r, rr, mat in ((0.1, 0.012, 'brass'), (0.27, 0.0085, 'iron'), (0.44, 0.0085, 'iron')):
        rr_ = min(r, half - 0.02)
        pts = [at(c + rr_ * math.cos(q), base + min(r, hmax) * math.sin(q)) for q in np.linspace(0, PI, 28)]
        tube(mat, pts, rr, 6)
    # little brass ornaments on the outer arc
    for k in range(1, 8):
        q = PI * k / 8
        p = at(c + min(0.44, half - 0.02) * math.cos(q), base + 0.44 * math.sin(q))
        sphere('brass', 0.017, tuple(p), 8, 6)
    for k in range(int((L - 0.18) / 0.11) + 1):
        s = 0.09 + k * (L - 0.18) / max(1, int((L - 0.18) / 0.11))
        tube('iron', [at(s, 0.84), at(s, 0.94)], 0.006, 5)


def telescope():
    B.def_root('int_telescope', (3.0, 0, -6.1), 'static')
    with B.ctx('int_telescope', 2, 1.6):
        c = V(3.0, 1.34, -6.1)
        d = norm(V(0.42, 0.3, -0.86))
        hub = V(3.0, 1.19, -6.1)
        for k in range(3):
            a = TAU * k / 3 + 0.5
            foot = V(3.0 + 0.36 * math.cos(a), 0.03, -6.1 + 0.36 * math.sin(a))
            tube('walnut', [hub, foot], lambda t: 0.024 - 0.01 * t, 10)
            tube('brass', [foot + (hub - foot) * 0.09, foot], 0.017, 10)
            sphere('brass', 0.019, tuple(foot), 10, 8)
            m = hub + (foot - hub) * 0.52
            tube('brass', [m, V(3.0, m[1], -6.1)], 0.006, 6)
        lathe('brass', [(0, 1.15), (0.05, 1.16), (0.04, 1.2), (0.025, 1.23), (0.03, 1.27), (0, 1.28)], 24, pos=(3.0, 0, -6.1))
        side = norm(np.cross(d, V(0, 1, 0)))
        for sg in (-1, 1):
            tube('brass', [V(3.0, 1.27, -6.1) + side * sg * 0.03, c + side * sg * 0.072], 0.011, 8)
            sphere('brass', 0.022, tuple(c + side * sg * 0.075), 12, 8)

        def along(s0, s1, r0, r1, mat, sides=28):
            tube(mat, [c + d * s0, c + d * s1], lambda t: r0 + (r1 - r0) * t, sides, caps=False)

        along(-0.34, 0.42, 0.048, 0.062, 'brass')
        along(0.42, 0.56, 0.074, 0.074, 'brass')
        along(-0.47, -0.34, 0.033, 0.033, 'brass')
        along(-0.55, -0.47, 0.022, 0.022, 'black')
        for s, r in ((-0.34, 0.05), (-0.1, 0.0535), (0.22, 0.0595), (0.42, 0.075), (0.56, 0.075), (-0.47, 0.035), (-0.55, 0.024)):
            tube('gold', [c + d * (s - 0.008), c + d * (s + 0.008)], r + 0.002, 28, caps=False)
        along(0.0, 0.16, 0.0575, 0.0605, 'leather_ox')
        # lens and finder scope
        e1 = side
        e2 = np.cross(d, e1)
        ring = [c + d * 0.545 + (e1 * math.cos(a) + e2 * math.sin(a)) * 0.07 for a in np.linspace(0, TAU, 33)[:-1]]
        from lib import Part, add, orient
        for i in range(len(ring)):
            tri = np.array([c + d * 0.555, ring[i], ring[(i + 1) % len(ring)]])
            p = Part('glass_blue', tri, [(0, 1, 2)], [np.tile(d, (3, 1))], None, [np.array([(0, 0), (0.07, 0), (0.07, 0.014)])], [i])
            orient(p)
            add(p)
        up = V(0, 1, 0)
        tube('brass', [c + up * 0.11 - d * 0.18, c + up * 0.11 + d * 0.08], 0.017, 12)
        for s in (-0.13, 0.03):
            tube('brass', [c + d * s + up * 0.05, c + d * s + up * 0.11], 0.006, 6)


def bistro():
    with B.ctx('balcony', 2, 1.4):
        M = T((-2.8, 0, -5.5))
        lathe('marble_black', [(0, 0.715), (0.34, 0.715), (0.36, 0.73), (0.36, 0.74), (0.35, 0.748), (0, 0.748)], 56, M=M)
        torus('brass', 0.362, 0.01, (0, 0.73, 0), 56, 8, M=M)
        tube('iron', [(0, 0.1, 0), (0, 0.72, 0)], 0.026, 12, M=M)
        lathe('brass', [(0.028, 0.3), (0.05, 0.33), (0.028, 0.36)], 20, M=M)
        for k in range(3):
            a = TAU * k / 3 + 0.4
            path = catmull([(0, 0.2, 0), (0.1 * math.cos(a), 0.12, 0.1 * math.sin(a)), (0.22 * math.cos(a), 0.03, 0.22 * math.sin(a)), (0.29 * math.cos(a), 0.06, 0.29 * math.sin(a))], 8)
            tube('iron', path, 0.016, 8, M=M)
        # snow on the far half of the table and a cup of chocolate
        # snow the wind has left in a thin crescent along the far rim
        def cap(u, v):
            a = PI * (1.06 + 0.88 * u)
            taper = max(0.0, math.sin(PI * u)) ** 0.6
            r = 0.347 - (0.012 + 0.105 * taper * (1 + 0.16 * vnoise(u * 7, 2.0))) * v
            x, z = r * math.cos(a), r * math.sin(a)
            h = 0.016 * taper * max(0.0, math.sin(PI * v)) ** 0.6 * (1 + 0.3 * vnoise(x * 26, z * 26))
            return (x, 0.7475 + h, z)

        grid('snow', cap, 64, 10, M=M, flip=True)
        cm = M @ T((0.19, 0.748, 0.1))
        lathe('ivory', [(0, 0), (0.05, 0.0), (0.062, 0.008), (0, 0.008)], 28, M=cm)
        lathe('ivory', [(0, 0.008), (0.025, 0.008), (0.038, 0.03), (0.04, 0.075), (0.036, 0.074), (0.034, 0.064), (0, 0.064)], 28, M=cm)
        polygon('chocolate', [arc_pts(0, 0, 0.0352, 0, TAU, 28)[:-1]], M=cm @ T((0, 0.067, 0), rx=-90))
        torus('ivory', 0.016, 0.004, (0, 0, 0), 20, 6, M=cm @ T((0.045, 0.045, 0), rx=90))
        lantern(M @ T((-0.02, 0.748, 0.16)))
        chair(T((-3.55, 0, -5.42), ry=84), blanket=True)
        chair(T((-2.1, 0, -5.72), ry=-70), blanket=False)


def lantern(m):
    for dx in (-1, 1):
        for dz in (-1, 1):
            rbox('brass', (0.012, 0.2, 0.012), (dx * 0.058, 0.12, dz * 0.058), r=0.003, M=m)
    rbox('brass', (0.14, 0.022, 0.14), (0, 0.011, 0), r=0.006, M=m)
    rbox('brass', (0.14, 0.018, 0.14), (0, 0.224, 0), r=0.006, M=m)
    lathe('brass', [(0, 0.23), (0.085, 0.232), (0.045, 0.28), (0.018, 0.29), (0, 0.3)], 4, M=m @ T(ry=45), crease=20)
    torus('brass', 0.026, 0.005, (0, 0, 0), 20, 6, M=m @ T((0, 0.318, 0), rx=90))
    for k in range(4):
        mm = m @ T(ry=90 * k)
        quad('glass_window', (-0.053, 0.024, 0.059), (0.053, 0.024, 0.059), (0.053, 0.215, 0.059), (-0.053, 0.215, 0.059), M=mm)
    lathe('wax', [(0, 0.022), (0.022, 0.022), (0.022, 0.085), (0, 0.088)], 16, M=m)
    p = m[:3, :3] @ V(0, 0.104, 0) + m[:3, 3]
    B.marker('m_flame', p, 'balcony', size=1.2)
    B.marker('light_lantern', p, 'balcony')


def chair(M, blanket):
    lathe('iron', [(0, 0.445), (0.2, 0.445), (0.205, 0.46), (0, 0.46)], 36, M=M)
    lathe('velvet_blue', [(0, 0.458), (0.185, 0.46), (0.19, 0.475), (0.165, 0.495), (0, 0.505)], 36, M=M)
    for k in range(4):
        a = TAU * k / 4 + PI / 4
        ca, sa = math.cos(a), math.sin(a)
        tube('iron', catmull([(0.16 * ca, 0.45, 0.16 * sa), (0.17 * ca, 0.24, 0.17 * sa), (0.21 * ca, 0.02, 0.21 * sa)], 8), 0.012, 8, M=M)
    torus('iron', 0.165, 0.008, (0, 0.2, 0), 36, 6, M=M)
    # back (towards local -z)
    for sx in (-1, 1):
        tube('iron', catmull([(sx * 0.15, 0.45, -0.13), (sx * 0.155, 0.68, -0.19), (sx * 0.13, 0.86, -0.215), (0, 0.94, -0.23)], 10), 0.012, 8, M=M)
        curl = [(sx * (0.012 + 0.05 * math.sin(t * PI * 1.5) * (1 - 0.3 * t)), 0.62 + 0.24 * t, -0.19 - 0.035 * t) for t in np.linspace(0, 1, 30)]
        tube('iron', curl, 0.008, 6, M=M)
    tube('iron', [(-0.15, 0.6, -0.17), (0.15, 0.6, -0.17)], 0.01, 6, M=M)
    sphere('brass', 0.022, (0, 0.945, -0.23), 12, 8, M=M)
    if blanket:
        def fn(u, v):
            x = -0.14 + 0.28 * u
            # hangs over the back rail: v 0..1 from behind to the seat
            if v < 0.35:
                k = v / 0.35
                y, z = 0.62 + 0.3 * k, -0.245 - 0.0 * k
            elif v < 0.5:
                a = PI * (v - 0.35) / 0.15
                y, z = 0.92 + 0.03 * math.sin(a), -0.215 - 0.03 * math.cos(a)
            else:
                k = (v - 0.5) / 0.5
                y, z = 0.92 - 0.4 * k, -0.185 + 0.1 * k * k
            wr = 0.014 * math.sin(u * 17 + v * 3) + 0.008 * vnoise(u * 9, v * 9)
            return (x + 0.02 * vnoise(v * 5, u), y, z + wr)

        grid('velvet_oxblood', fn, 30, 40, M=M, flip=True)
        for i in range(18):
            u = i / 17
            a = np.array(fn(u, 1.0))
            tube('gold_trim', [a, a + (0, -0.06, 0.012)], 0.004, 4, M=M)


def fir_tree(x, z, seed):
    rng = np.random.default_rng(seed)
    with B.ctx('balcony', 2, 1.0):
        M = T((x, 0, z))
        lathe('facade_trim', [(0, 0), (0.18, 0), (0.2, 0.03), (0.19, 0.05), (0.25, 0.4), (0.28, 0.42), (0.28, 0.47), (0.24, 0.48), (0, 0.46)],
              4, M=M @ T(ry=45), crease=20)
        for y, r in ((0.09, 0.268), (0.36, 0.342)):
            path = [(-r * 0.707, y, -r * 0.707), (-r * 0.707, y, r * 0.707), (r * 0.707, y, r * 0.707), (r * 0.707, y, -r * 0.707)]
            sweep('brass', [(-0.006, 0), (-0.008, 0.02), (0.0, 0.024), (0.006, 0)], path, closed=True, M=M)
        for i in range(9):
            a = PI * i / 8
            tube('brass', [(0, 0.11, 0.178), (0.13 * math.cos(a), 0.11 + 0.2 * math.sin(a), 0.195 + 0.035 * math.sin(a))], 0.006, 5, M=M)
        lathe('snow', [(0.235, 0.462), (0.22, 0.48), (0.12, 0.505), (0, 0.51)], 24, M=M, crease=80)
    with B.ctx('balcony', -1, 1.0):
        M = T((x, 0, z))
        tube('logs', [(0, 0.44, 0), (0, 1.85, 0)], lambda t: 0.04 * (1 - t) + 0.008, 8, M=M)
        tiers = 17
        for i in range(tiers):
            f = i / (tiers - 1)
            y = 0.62 + 1.22 * f
            R = 0.46 * (1 - f) ** 0.9 + 0.07
            n = int(11 - 5 * f)
            for k in range(n):
                a = TAU * (k + 0.5 * (i % 2) + 0.35 * rng.random()) / n
                Ln = R * (0.82 + 0.33 * rng.random())
                branch(M @ T((0, y + 0.03 * (rng.random() - 0.5), 0), ry=math.degrees(a)), Ln, 0.085 * (1 - 0.45 * f), rng.random(), snow=rng.random() < 0.72)
        lathe('foliage', [(0.07, 1.8), (0.045, 1.9), (0.012, 2.0), (0, 2.04)], 10, M=M)
        lathe('gold', [(0, 2.02), (0.02, 2.035), (0.008, 2.06), (0, 2.12)], 8, M=M)
        for k in range(5):
            a = TAU * k / 5
            tube('gold', [(0, 2.055, 0), (0.06 * math.cos(a), 2.055 + 0.06 * math.sin(a), 0)], lambda t: 0.01 * (1 - t) + 0.001, 6, M=M)
        # baubles
        for i in range(16):
            f = (i + 0.5) / 16
            a = i * 2.4
            r = (0.46 * (1 - f) ** 0.9 + 0.07) * 0.82
            sphere('gold' if i % 3 else 'button_red', 0.028, (r * math.cos(a), 0.62 + 1.22 * f - 0.1, r * math.sin(a)), 14, 10, M=M)
    pts = []
    for i in range(46):
        f = i / 45
        a = f * TAU * 4.3 + seed
        r = (0.46 * (1 - f) ** 0.9 + 0.075) * 1.0
        pts.append((round(x + r * math.cos(a), 3), round(0.6 + 1.24 * f - 0.04, 3), round(z + r * math.sin(a), 3)))
    B.marker('fairy_tree', (x, 1.2, z), 'balcony', points=pts)


def branch(M, L, W, r, snow):
    def fn(u, v):
        s = 2 * v - 1
        w = W * math.sin(PI * min(0.98, 0.1 + u * 0.86)) ** 0.7
        jag = 1 + 0.55 * abs(math.sin(u * 26 + r * 9)) - 0.25
        x = u * L + 0.025 * abs(s) * jag
        y = -0.32 * L * u * u + 0.14 * L * u ** 5 - 0.03 * s * s - 0.012 * abs(math.sin(u * 26 + r * 9)) * abs(s)
        return (x, y, s * w * jag)

    grid('foliage', fn, 14, 4, M=M)
    if snow:
        def top(u, v):
            uu = 0.3 + 0.62 * u
            s = 2 * v - 1
            w = W * 0.66 * math.sin(PI * u) ** 0.5 + 0.001
            y = -0.32 * L * uu * uu + 0.14 * L * uu ** 5 + 0.004 + 0.028 * math.sin(PI * u) ** 0.6 * (1 - s * s) * (0.6 + 0.6 * r)
            return (uu * L, y, s * w)

        grid('snow_tree', top, 8, 4, M=M)


def snowman():
    with B.ctx('balcony', 2, 2.5):
        M = T((-1.25, 1.228, -6.8), ry=8)
        sphere('snow', 0.066, (0, 0.055, 0), 24, 16, M=M, sy=0.9)
        sphere('snow', 0.047, (0, 0.14, 0), 20, 14, M=M)
        sphere('snow', 0.033, (0, 0.208, 0), 18, 12, M=M)
        for sx in (-0.012, 0.012):
            sphere('black', 0.0052, (sx, 0.217, 0.029), 8, 6, M=M)
        tube('carrot', [(0, 0.207, 0.031), (0.004, 0.205, 0.062)], lambda t: 0.0065 * (1 - t) + 0.0008, 8, M=M)
        torus('button_red', 0.032, 0.009, (0, 0.178, 0), 28, 8, M=M)
        tube('button_red', [(0.028, 0.176, 0.018), (0.045, 0.14, 0.035), (0.048, 0.1, 0.05)], 0.008, 6, M=M, flat=0.4)
        lathe('black', [(0, 0.23), (0.036, 0.232), (0.036, 0.237), (0.022, 0.238), (0.022, 0.275), (0, 0.277)], 24, M=M)
        torus('button_red', 0.0222, 0.004, (0, 0.243, 0), 24, 6, M=M)
        for sx in (-1, 1):
            tube('logs', [(sx * 0.04, 0.15, 0), (sx * 0.085, 0.175, 0.01), (sx * 0.11, 0.21, 0.012)], 0.0035, 5, M=M)
        for y in (0.125, 0.15):
            sphere('black', 0.006, (0, y, 0.046), 8, 6, M=M)


def fairy_strings():
    def swag(p0, p1, sag, n):
        p0, p1 = np.array(p0, float), np.array(p1, float)
        return [tuple(np.round(p0 + (p1 - p0) * t + (0, -sag * 4 * t * (1 - t), 0), 3)) for t in np.linspace(0, 1, n)]

    with B.ctx('balcony', 2, 1.0):
        # balustrade garland
        lines = []
        for i in range(8):
            x0 = -5 + 1.25 * i
            lines.append(swag((x0 + 0.02, 0.99, ZN + 0.075), (x0 + 1.23, 0.99, ZN + 0.075), 0.13, 13))
        for sx in (-1, 1):
            for i in range(2):
                z0 = ZN + i * 1.25
                lines.append(swag((sx * (XW - 0.075), 0.99, z0 + 0.03), (sx * (XW - 0.075), 0.99, z0 + 1.22), 0.13, 13))
        for k, pts in enumerate(lines):
            B.marker('fairy_rail', pts[0], 'balcony', points=[list(map(float, p)) for p in pts])
    for side, root in ((-1, 'wall_nw'), (1, 'wall_ne')):
        xs = [0.0, 1.73, 3.2, 4.75]
        for i in range(len(xs) - 1):
            a, b_ = xs[i] * side, xs[i + 1] * side
            pts = swag((a, 3.66, -4.31), (b_, 3.66, -4.31), 0.14 if i else 0.1, 17)
            B.marker('fairy_wall', pts[0], root, points=[list(map(float, p)) for p in pts])


def build_balcony():
    floor_and_snow()
    balustrade()
    telescope()
    bistro()
    fir_tree(-4.45, -6.25, 3)
    fir_tree(4.45, -6.25, 8)
    snowman()
    fairy_strings()
