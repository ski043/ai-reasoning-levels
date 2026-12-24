"""A living adult sperm whale, 13 m, swimming towards -Y. Her left side is +X.

One watertight skin. It is lofted from cross-sections whose outline comes from the profile tables below:
the ring is split at the mouth line, so that ahead of the mouth corner the upper part carries on as the head
and the lower part as the separate, narrow jaw. Flippers, eyes and blowhole are let into holes in that grid.
"""
import math

import numpy as np
from mathutils import Matrix, Vector, noise

from lib import from_data, lathe, occlude, paint

SIDE, BACK, LOW = 12, 44, 20            # edges: mouth line to widest point, over the back, under the throat
UP = SIDE + BACK + SIDE
RING = UP + LOW
SNOUT, CORNER, STOCK, JAW_TIP = -6.5, -3.55, 4.95, -5.82   # stations on the Y axis
EYE = (-3.17, 6.4)                      # station and column of the left eye
SCAR_WIDTH = 0.011


# ---------------------------------------------------------------- curves

def curve(table, blur=0.14):
    """Smooth function through (x, value) pairs: monotone cubic, then slightly blurred so highlights run clean."""
    x, v = np.array(table, float).T
    h, d = np.diff(x), np.diff(v) / np.diff(x)
    m = np.concatenate([[d[0]], np.where(d[:-1] * d[1:] > 0, 2 * d[:-1] * d[1:] / np.where(d[:-1] + d[1:] == 0, 1, d[:-1] + d[1:]), 0), [d[-1]]])
    g = np.arange(x[0], x[-1] + 0.005, 0.01)
    i = np.clip(np.searchsorted(x, g, "right") - 1, 0, len(h) - 1)
    t = (g - x[i]) / h[i]
    y = v[i] * (1 + 2 * t) * (1 - t) ** 2 + m[i] * h[i] * t * (1 - t) ** 2 + v[i + 1] * t * t * (3 - 2 * t) + m[i + 1] * h[i] * t * t * (t - 1)
    if blur:
        n = int(3 * blur / 0.01)
        k = np.exp(-0.5 * (np.arange(-n, n + 1) * 0.01 / blur) ** 2)
        pad = np.concatenate([2 * y[0] - y[n:0:-1], y, 2 * y[-1] - y[-2:-n - 2:-1]])
        y = np.convolve(pad, k / k.sum(), "valid")
    return lambda q: np.interp(q, g, y)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


#            y     top    widest  bottom   half-width  squareness up/down   mouth line
PROFILE = [(-6.5,  0.96,  0.28,  -0.52,    0.66,       2.7, 1.9,            -0.36),
           (-5.8,  0.99,  0.27,  -0.60,    0.71,       2.7, 1.9,            -0.42),
           (-5.0,  1.02,  0.22,  -0.76,    0.77,       2.7, 1.9,            -0.50),
           (-4.2,  1.02,  0.12,  -0.97,    0.84,       2.6, 1.9,            -0.59),
           (-3.5,  0.99,  0.00,  -1.10,    0.91,       2.5, 2.0,            -0.60),
           (-2.7,  0.97, -0.06,  -1.17,    0.99,       2.3, 2.1,            -0.74),
           (-1.6,  1.05, -0.08,  -1.21,    1.08,       2.1, 2.2,            -0.86),
           (-0.3,  1.10, -0.06,  -1.15,    1.07,       2.0, 2.2,            -0.80),
           (0.8,   1.06, -0.02,  -0.99,    0.95,       1.9, 2.1,            -0.68),
           (1.7,   0.95,  0.02,  -0.82,    0.79,       1.8, 2.0,            -0.55),
           (2.6,   0.80,  0.04,  -0.65,    0.58,       1.7, 1.9,            -0.42),
           (3.6,   0.60,  0.05,  -0.49,    0.36,       1.7, 1.8,            -0.30),
           (4.5,   0.42,  0.05,  -0.34,    0.22,       1.8, 1.8,            -0.20),
           (5.1,   0.34,  0.04,  -0.27,    0.165,      1.9, 1.9,            -0.15)]
TOP, MID, BOTTOM, HALF, SQ_UP, SQ_LOW = (curve([(r[0], r[i]) for r in PROFILE]) for i in range(1, 7))
MOUTH = curve([(r[0], (r[2] - r[7]) / (r[2] - r[3])) for r in PROFILE])     # as a share of widest -> bottom


def dome(y, start, length, p):
    u = np.clip((y - start) / length, 0, 1)
    return (1 - (1 - u) ** p) ** (1 / p)


def outline(y, phi):
    """Point of the full cross-section (jaw and throat included) at station y and angle phi."""
    tip = 0.30
    up = dome(y, SNOUT, 0.80, 2.7)
    down = dome(y, SNOUT, 0.75, 2.3)
    mid = tip + (MID(y) - tip) * down
    top = tip + (TOP(y) - tip) * up
    bottom = tip + (BOTTOM(y) - tip) * down
    c, s = np.cos(phi), np.sin(phi)
    e = 2 / np.where(s >= 0, SQ_UP(y), SQ_LOW(y))
    x = HALF(y) * dome(y, SNOUT, 1.35, 2.5) * np.sign(c) * np.abs(c) ** e
    z = mid + np.where(s >= 0, top - mid, mid - bottom) * np.sign(s) * np.abs(s) ** e
    return np.stack([x, y, z], -1)


def arc(y, a, start, end):
    """Points at the share a (by length) of the outline between two angles. All arguments are arrays of one length."""
    t = np.linspace(0, 1, 161)
    phi = start[:, None] + (end - start)[:, None] * t
    p = outline(np.repeat(y[:, None], len(t), 1), phi)
    run = np.concatenate([np.zeros((len(y), 1)), np.cumsum(np.linalg.norm(np.diff(p, axis=1), axis=2), 1)], 1)
    want = a * run[:, -1]
    i = np.clip((run < want[:, None]).sum(1) - 1, 0, len(t) - 2)
    r = np.arange(len(y))
    f = (want - run[r, i]) / np.maximum(run[r, i + 1] - run[r, i], 1e-9)
    return outline(y, phi[r, i] + f * (phi[r, i + 1] - phi[r, i]))


def mouth_angle(y):
    return np.arcsin(np.clip(MOUTH(y), 0, 0.98) ** (SQ_LOW(y) / 2))


def flank(y, k):
    """Skin above the mouth line. Column k = 0..UP runs from the left mouth line over the back to the right one."""
    m = mouth_angle(y)
    lo, hi = k < SIDE, k > SIDE + BACK
    a = np.where(lo, k / SIDE, np.where(hi, (k - SIDE - BACK) / SIDE, (k - SIDE) / BACK))
    start = np.where(lo, -m, np.where(hi, math.pi, 0))
    end = np.where(lo, 0, np.where(hi, math.pi + m, math.pi))
    return arc(y, a, start, end)


def throat(y, b):
    m = mouth_angle(y)
    return arc(y, b, math.pi + m, 2 * math.pi - m)


def palate(y, b):
    """Underside of the upper jaw: rounded lips and a shallow vault; the bare snout ahead of the jaw."""
    a, c = flank(y, np.full(len(y), UP)), flank(y, np.zeros(len(y)))
    q = a + (c - a) * b[:, None]
    e = np.abs(2 * b - 1)
    q[:, 2] += 0.05 * (1 - e ** 2) - 0.035 * np.sin(np.clip((1 - e) / 0.35, 0, 1) * math.pi)
    w = smooth(-6.15, -5.75, y)[:, None]
    return throat(y, b) * (1 - w) + q * w


def head(y, k):
    low = k > UP
    p = flank(y, np.where(low, 0, k).astype(float))
    if low.any():
        p[low] = palate(y[low], (k[low] - UP) / LOW)
    return p


JAW_HALF = curve([(-5.9, 0.125), (-5.55, 0.13), (-5.0, 0.115), (-4.6, 0.135), (-4.2, 0.24), (-3.5, 0.62)], 0.06)
JAW_DEEP = curve([(-5.9, 0.15), (-5.4, 0.18), (-4.8, 0.23), (-4.2, 0.32), (-3.5, 0.50)], 0.06)


def jaw(y, k):
    """Narrow rod of the lower jaw, a little open. Column 0..LOW passes under it, LOW..2*LOW back over it."""
    under = k <= LOW
    b = np.where(under, k / LOW, 2 - k / LOW)
    line = palate(y, np.full(len(y), 0.5))[:, 2] - 0.03
    r = dome(y, JAW_TIP, 0.30, 2.2)
    e = np.pi * b
    c, s = -np.cos(e), np.sin(e)
    depth = JAW_DEEP(y) * r
    rod = np.stack([JAW_HALF(y) * r * np.sign(c) * np.abs(c) ** 0.8, y,
                    line - JAW_DEEP(y) * 0.42 + np.where(under, -depth * 0.58, depth * 0.42) * s ** 0.85], -1)
    w = smooth(-4.75, CORNER, y)[:, None] ** 1.3
    body = np.where(under[:, None], throat(y, b), palate(y, b))
    p = rod * (1 - w) + body * w
    p[:, 2] -= 0.17 * (np.maximum(CORNER - y, 0) / 2.3) ** 1.25
    return p


# ---------------------------------------------------------------- mesh under construction

class Skin:
    """Vertices with their surface coordinates (column, extra relief along the normal) and triangles."""

    def __init__(self):
        self.p, self.col, self.relief, self.faces = [], [], [], []

    def add(self, points, cols=None, relief=0.0):
        first = len(self.p)
        n = len(points)
        self.p += [np.asarray(q, float) for q in points]
        self.col += list(np.full(n, -1.0) if cols is None else np.asarray(cols, float))
        self.relief += list(np.broadcast_to(np.asarray(relief, float), n))
        return list(range(first, first + n))

    def strip(self, a, b, closed=True):
        """Quads between two loops of equal length; b lies further along +Y (or outwards, seen counter-clockwise)."""
        n = len(a)
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            self.faces.append((a[i], b[i], b[j], a[j]))

    def refine(self, border, loop):
        """Join a loop to the next one inwards, which has twice as many vertices."""
        for i, v in enumerate(border):
            u, a, b, c = border[(i + 1) % len(border)], loop[2 * i], loop[2 * i + 1], loop[(2 * i + 2) % len(loop)]
            self.faces += [(v, b, a), (v, u, b), (u, c, b)]

    def cap(self, ring, point):
        """Close a ring of 4 m vertices with concentric squares; point(share of radius, share of ring) -> position."""
        outer, m = ring, len(ring) // 4
        while m > 0:
            m -= 2
            rho = m / (len(ring) // 4)
            count = max(4 * m, 1)
            share = np.arange(count) / count
            inner = self.add(point(np.full(count, rho), share), share * RING if len(ring) == RING else None)
            for side in range(4):
                o = [outer[(side * (m + 2) + i) % len(outer)] for i in range(m + 3)]
                n = [inner[(side * m + i) % len(inner)] for i in range(m + 1)]
                self.faces += [(o[1], n[0], o[0]), (n[-1], o[-2], o[-1])]
                self.faces += [(o[i + 2], n[i + 1], n[i], o[i + 1]) for i in range(m)]
            outer = inner


def grid_hole(faces, rings, i0, i1, k0, k1):
    """Remove the quads of a rectangle in the ring grid and return its border, counter-clockwise from outside."""
    gone = {(rings[i][k], rings[i + 1][k]) for i in range(i0, i1) for k in range(k0, k1)}
    faces[:] = [f for f in faces if (f[0], f[1]) not in gone]
    ij = [(i, k0) for i in range(i0, i1)] + [(i1, k) for k in range(k0, k1)] + [(i, k1) for i in range(i1, i0, -1)] + [(i0, k) for k in range(k1, k0, -1)]
    return [rings[i][k] for i, k in ij]


def inset(skin, border, centre, size, loops, tilt=0.0, bend=0.0):
    """Fill a hole with fine loops shrinking on an almond-shaped opening, and close that at the bottom.
    size: half length and half height of the opening; loops: (distance from its rim, relief(angle)) from outside in."""
    y0, k0 = centre
    m, n = len(border), 2 * len(border)
    step = np.linalg.norm(np.subtract(*flank(np.array([y0, y0]), np.array([k0 + 0.5, k0 - 0.5]))))
    edge = np.array([(skin.p[v][1] - y0, (skin.col[v] - k0) * step) for v in border + border[:1]])
    edge = np.stack([np.interp(np.arange(n) / 2, np.arange(m + 1), edge[:, i]) for i in (0, 1)], -1)
    front = int(np.argmax(np.cos(np.arctan2(edge[:, 1], edge[:, 0]) - tilt)))
    angle = math.tau * (np.arange(n) - front) / n                 # measured from the long axis, so both rims pair up
    ca, sa = np.cos(angle), np.sin(angle)

    def almond(grow):
        x = np.sign(ca) * np.abs(ca) ** 0.92 * (size[0] + grow)
        z = np.sign(sa) * np.abs(sa) ** 1.15 * (size[1] + grow) + bend * np.sin(np.clip(x / size[0], -1, 1) * math.pi)
        return np.stack([x * math.cos(tilt) - z * math.sin(tilt), x * math.sin(tilt) + z * math.cos(tilt)], -1)

    room = np.linalg.norm(edge - almond(0), axis=1)
    far = max(d for d, _ in loops)
    previous = None
    for d, relief in loops:
        share = max(d, 0) / far
        q = almond(min(d, 0)) + (edge - almond(0)) * (max(d, 0) / room * (1 - share) + 0.86 * share * share)[:, None]
        k = k0 + q[:, 1] / step
        loop = skin.add(flank(y0 + q[:, 0], k), k, relief(angle))
        if previous is None:
            skin.refine(border, loop)
        else:
            skin.faces += [(previous[i], previous[(i + 1) % n], loop[(i + 1) % n], loop[i]) for i in range(n)]
        previous = loop
    for i in range(n // 2):                                       # zip the bottom shut from corner to corner
        a, b, c, d = (previous[(front + j) % n] for j in (i, i + 1, -i - 1, -i))
        skin.faces.append(tuple(dict.fromkeys((a, b, c, d))))


# ---------------------------------------------------------------- appendages

LEAD = curve([(0, 0.16), (0.12, 0.24), (0.3, 0.60), (0.5, 1.02), (0.7, 1.42), (0.86, 1.72), (0.95, 1.86), (1, 1.90)], 0)       # half span along the leading edge
LEAD_Y = curve([(0, STOCK), (0.12, 5.20), (0.3, 5.48), (0.5, 5.75), (0.7, 6.02), (0.86, 6.23), (0.95, 6.34), (1, 6.42)], 0)
TRAIL = curve([(0, 6.17), (0.05, 6.22), (0.14, 6.36), (0.35, 6.46), (0.8, 6.50), (1.3, 6.49), (1.7, 6.46), (1.9, 6.42)], 0)


def fluke_ring(t, base):
    """Cross-section t = 0..1 of the flukes, from the tail stock (its last ring is `base`) to the trailing edge."""
    half = float(HALF(STOCK))
    n = BACK
    q = np.linspace(-1, 1, 401)
    density = 1 / (0.30 + 1.0 * np.exp(-((np.abs(q) - 0.60) / 0.30) ** 2))       # more columns on the keel and the leading edge
    run = np.concatenate([[0], np.cumsum(density[1:] + density[:-1])])
    spread = -np.interp(np.linspace(0, run[-1], n + 1), run, q)
    upper = [(SIDE + j) % RING for j in range(n + 1)]
    lower = [(SIDE - j) % RING for j in range(n + 1)]
    span, y_edge = float(LEAD(t)), float(LEAD_Y(t))
    ring = np.zeros((RING, 3))
    mix = smooth(0, 0.35, t)
    for cols, sign in ((upper, 1), (lower, -1)):
        s = base[cols, 0] / half * (1 - mix) + spread * mix
        x = np.clip(s, -1, 1) * span
        y = y_edge + t * t * (TRAIL(np.abs(x) / span * 1.9) - 6.42)
        ax = np.abs(x)
        lead_y = np.interp(ax, LEAD(np.linspace(0, 1, 200)), LEAD_Y(np.linspace(0, 1, 200)))
        chord = np.maximum(TRAIL(ax) - lead_y, 0.02)
        xi = np.clip((y - lead_y) / chord, 0, 1)
        foil = 5 * (0.2969 * np.sqrt(xi) - 0.126 * xi - 0.3516 * xi ** 2 + 0.2843 * xi ** 3 - 0.1015 * xi ** 4)
        foil = foil * (0.034 + 0.13 * np.exp(-ax / 0.75)) + 0.005 * smooth(0, 0.2, xi)
        width = half * (1 + 2.2 * t)
        crest = (float(TOP(STOCK) - MID(STOCK)) if sign > 0 else float(MID(STOCK) - BOTTOM(STOCK))) * (1 - smooth(0.05, 1.0, t)) ** 1.15
        keel = crest * np.clip(1 - (ax / width) ** 2, 0, 1) ** (0.5 + 1.6 * smooth(0, 0.5, t))
        mid = float(MID(STOCK)) * (1 - t) + 0.03 * t - 0.07 * (ax / 1.9) ** 2 * t
        ring[cols] = np.stack([x, y, mid + sign * (keel ** 3 + foil ** 3) ** (1 / 3)], -1)
    return ring


def flipper(skin, border, side):
    root = np.array([skin.p[v] for v in border])
    root = np.stack([root, (root + np.roll(root, -1, 0)) / 2], 1).reshape(-1, 3)
    c0 = root.mean(0)
    axis = np.array([side * 0.62, 0.52, -0.58]); axis /= np.linalg.norm(axis)
    chord = np.array([0, -1, 0]) + axis * axis[1]; chord /= np.linalg.norm(chord)      # towards the leading edge
    thick = np.cross(axis, chord)
    u, v = (root - c0) @ chord, (root - c0) @ thick
    angle = np.arctan2(v / np.abs(v).max(), u / np.abs(u).max())
    wide = curve([(0, 0.60), (0.15, 0.55), (0.35, 0.60), (0.55, 0.62), (0.75, 0.55), (0.88, 0.42), (0.95, 0.29), (0.985, 0.17), (1, 0.08)], 0)
    deep = curve([(0, 0.26), (0.15, 0.19), (0.4, 0.135), (0.7, 0.085), (0.9, 0.05), (1, 0.02)], 0)
    previous = border
    for t in (0.06, 0.12, 0.19, 0.27, 0.36, 0.45, 0.54, 0.63, 0.72, 0.80, 0.87, 0.92, 0.96, 0.985, 1.0):
        c = np.cos(angle)
        across = np.sign(c) * np.abs(c) ** 0.85 * wide(t) / 2
        height = np.sin(angle) * deep(t) / 2 * (1 + 0.45 * c)                           # fuller towards the leading edge
        centre = c0 + axis * 1.36 * t + np.array([0, 0.26, 0.05]) * t * t
        p = centre + across[:, None] * chord + height[:, None] * thick
        w = smooth(0, 0.24, t)
        p = (root + axis * 1.36 * t * 0.9) * (1 - w) + p * w
        loop = skin.add(p)
        if previous is border:
            skin.refine(border, loop)
        else:
            skin.faces += [(previous[i], previous[(i + 1) % len(loop)], loop[(i + 1) % len(loop)], loop[i]) for i in range(len(loop))]
        previous = loop
    tip = skin.add([np.mean([skin.p[v] for v in previous], 0) + axis * 0.012])[0]
    skin.faces += [(previous[i], previous[(i + 1) % len(previous)], tip) for i in range(len(previous))]


# ---------------------------------------------------------------- relief and colour

def noise_at(p, scale, seed=0.0):
    return np.array([noise.noise(Vector((q[0] * scale + seed, q[1] * scale, q[2] * scale - seed))) for q in p])


def column_noise(k, y, scale, seed):
    """Independent ripple for every column of the grid: short wrinkles that run along the body."""
    lo = np.floor(k)
    f = k - lo
    v = [np.array([noise.noise(Vector((c * 7.31 + seed, q * scale, c * 3.17))) for c, q in zip(cols, y)]) for cols in (lo, lo + 1)]
    return v[0] * (1 - f) + v[1] * f


def wrinkles(p, col):
    """-1..1 prune-skin pattern and its strength."""
    y = p[:, 1]
    k = np.maximum(col, 0)
    w = 0.55 * np.cos(math.pi * k) * (0.6 + column_noise(np.round(k / 5), y, 0.9, 4)) + 1.5 * column_noise(k, y, 1.7, 0)
    strength = smooth(-3.2, -2.2, y) * (1 - smooth(3.6, 5.0, y)) * (col >= 0)
    strength = strength * (0.35 + 0.65 * smooth(-0.95, -0.2, p[:, 2])) * (0.75 + 0.25 * smooth(1.5, 0.9, np.abs(y + 0.8)))
    return np.clip(w, -1.2, 1.2), strength


KNUCKLES = [(1.72, 0.17, 0.42, 0.26), (2.35, 0.075, 0.17, 0.16), (2.78, 0.062, 0.15, 0.14), (3.18, 0.052, 0.13, 0.12), (3.55, 0.042, 0.12, 0.11), (3.90, 0.033, 0.11, 0.10), (4.23, 0.024, 0.10, 0.09)]


def relief(p, col):
    x, y, z = p.T
    w, strength = wrinkles(p, col)
    d = 0.021 * w * strength
    d += (0.018 * noise_at(p, 1.1, 3) + 0.009 * noise_at(p, 2.9, 8)) * (1 - smooth(4.4, 5.2, y))
    top = np.clip((z - MID(np.clip(y, -6.5, 5.1))) / 0.3, 0, 1)
    for at, high, long, wide in KNUCKLES:
        dy = (y - at) / np.where(y < at, long * 1.35, long * 0.8)
        d += high * np.exp(-dy ** 2 - (x / wide) ** 2) * top
    seam = np.minimum(np.abs(col), np.abs(col - UP))                                     # the mouth line fades out behind the corner
    d -= 0.030 * np.exp(-(seam / 0.8) ** 2) * (col >= 0) * smooth(-2.9, CORNER, y) * (y >= CORNER - 1e-6)
    folds = np.cos(p[:, 0] * math.tau / 0.23)
    d += 0.012 * folds * np.exp(-((y + 3.45) / 0.55) ** 2) * smooth(-0.85, -1.0, z) * smooth(0.6, 0.45, np.abs(x))        # throat grooves
    return d


def skin_colour(p, n, col, scar, eyes):
    x, y, z = p.T
    big, mid, fine = noise_at(p, 0.55, 1), noise_at(p, 1.7, 7), noise_at(p, 5.5, 2)
    streak = np.array([noise.noise(Vector((q[0] * 5, q[1] * 0.8, q[2] * 5 + 9))) for q in p])
    base = 0.066 + 0.020 * big + 0.022 * mid + 0.016 * fine + 0.018 * streak
    base = base + 0.018 * smooth(-0.3, -1.0, n[:, 2]) - 0.012 * smooth(0.2, 0.9, n[:, 2])
    w, strength = wrinkles(p, col)
    base = base * (1 + 0.42 * w * strength)
    rgb = base[:, None] * np.array([0.90, 1.00, 1.10])

    def over(colour, amount):
        nonlocal rgb
        amount = np.clip(amount, 0, 1)[:, None]
        rgb = rgb * (1 - amount) + np.array(colour) * amount

    worn = smooth(-3.6, -6.3, y) * smooth(-0.45, 0.65, mid + 0.35 * fine + 0.5 * streak)
    over((0.20, 0.21, 0.215), 0.78 * worn)
    line = MID(y) - MOUTH(y) * (MID(y) - BOTTOM(y))
    lips = smooth(0.20, 0.0, np.abs(z - line + 0.03) + 0.05 * fine + 0.10 * mid) * smooth(-3.20, -3.85, y) * smooth(-6.4, -5.9, y)
    over((0.60, 0.59, 0.54), 0.95 * lips)
    rod = smooth(-3.6, -4.3, y) * smooth(0.0, -0.06, z - line) * (np.abs(x) < 0.5)
    over((0.50, 0.50, 0.47), rod * np.clip(0.72 + 0.9 * mid + 0.5 * fine, 0, 1))
    belly = smooth(-0.45, -1.0, n[:, 2]) * np.exp(-((y - 1.9) / 0.75) ** 2) * smooth(-0.35, 0.55, mid + 0.5 * streak + 0.4 * fine)
    over((0.36, 0.37, 0.36), belly)
    around = np.min([np.linalg.norm(p - e, axis=1) for e in eyes], 0)
    over((0.150, 0.150, 0.145), 0.75 * smooth(0.26, 0.05, around + 0.05 * mid))
    over((0.44, 0.45, 0.44), scar)
    return np.clip(rgb, 0.012, 1)


# ---------------------------------------------------------------- scars

# side (+1 left), station, column counted from the mouth line, direction in degrees (0 = level, 90 = up),
# half length, curvature, brightness
SCARS = [(1, -6.02, 21, 24, 0.55, 0.20, 0.9), (1, -5.72, 17, 33, 0.38, 0.15, 0.6), (1, -5.35, 24, -38, 0.66, -0.22, 0.9), (1, -4.95, 8, 12, 0.55, 0.25, 0.7),
         (1, -4.50, 21, 63, 0.42, 0.3, 0.8), (1, -4.00, 14, -14, 0.45, 0.12, 0.5), (1, -5.78, 7, -52, 0.26, 0.4, 0.75), (1, -1.50, 14, 20, 0.45, 0.2, 0.45),
         (1, -5.18, 15, -72, 0.13, 0.5, 0.6), (1, -5.12, 15, -72, 0.16, 0.5, 0.8), (1, -5.06, 15, -72, 0.12, 0.5, 0.6),
         (1, -3.85, 10, 50, 0.10, 0.5, 0.5), (1, -3.79, 10, 50, 0.13, 0.5, 0.6), (1, 0.9, 20, -28, 0.38, 0.15, 0.4),
         (-1, -5.90, 17, -28, 0.60, 0.18, 0.9), (-1, -5.55, 23, 47, 0.50, -0.25, 0.7), (-1, -5.05, 10, -9, 0.62, -0.15, 0.8), (-1, -4.62, 19, 28, 0.46, 0.3, 0.6),
         (-1, -4.10, 22, -55, 0.36, 0.2, 0.7), (-1, -6.05, 9, 60, 0.24, 0.3, 0.7), (-1, -0.80, 17, -16, 0.50, 0.2, 0.45),
         (-1, -4.40, 11, 80, 0.13, 0.5, 0.6), (-1, -4.34, 11, 80, 0.16, 0.5, 0.8), (-1, -4.28, 11, 80, 0.11, 0.5, 0.6)]


def scratch(p, n, col, scar, tris, origin, facing, along, length, curl, bright):
    """Cut a hair-thin line into the triangles, so that it can be painted much finer than the grid.
    Returns the new triangles; the lists p, n, col and scar grow by the vertices on the cuts."""
    across = np.cross(facing, along)
    for level in (-1, 0, 1):
        r = np.array(p) - origin
        s = r @ along
        f = r @ across - curl * s * s - 0.012 * np.sin(s * 9 + length * 40) - level * SCAR_WIDTH
        near = (np.abs(f) < 0.5) & (np.array(n) @ facing > 0.3)
        a, b = tris, np.roll(tris, -1, 1)
        t = f[a] / np.where(f[a] == f[b], 1, f[a] - f[b])
        at = s[a] + t * (s[b] - s[a])
        hit = near[a] & near[b] & (f[a] * f[b] < 0) & (np.abs(at) < length) & (t > 0.01) & (t < 0.99)
        touched = hit.any(1)
        cut, out = {}, []
        for tri, h, ts, ss in zip(tris[touched].tolist(), hit[touched], t[touched], at[touched]):
            m = [None] * 3
            for i in range(3):
                if h[i]:
                    u, v, w = tri[i], tri[(i + 1) % 3], ts[i]
                    key = (min(u, v), max(u, v))
                    if key not in cut:
                        cut[key] = len(p)
                        p.append(p[u] * (1 - w) + p[v] * w)
                        n.append(n[u] * (1 - w) + n[v] * w)
                        col.append(col[u] * (1 - w) + col[v] * w)
                        scar.append(bright * (1 - (ss[i] / length) ** 2) * (0.72 + 0.28 * math.sin(ss[i] * 61)) if level == 0 else 0.0)
                    m[i] = cut[key]
            if sum(h) == 1:
                i = int(np.argmax(h))
                out += [(tri[i], m[i], tri[i - 1]), (m[i], tri[i - 2], tri[i - 1])]
            else:
                i = next(i for i in range(3) if h[i] and h[i - 1])          # the corner cut off by the line
                x, y, z, xy, zx = tri[i], tri[i - 2], tri[i - 1], m[i], m[i - 1]
                out += [(x, xy, zx), (xy, y, zx), (y, z, zx)]
        tris = np.concatenate([tris[~touched], np.array(out, int).reshape(-1, 3)])
    return tris


# ---------------------------------------------------------------- assembly

def normals(p, tris):
    p, t = np.asarray(p), np.asarray(tris)
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    n = np.zeros_like(p)
    for i in range(3):
        np.add.at(n, t[:, i], f)
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]


def triangulate(p, faces):
    out = []
    for f in faces:
        if len(f) == 3:
            out.append(f)
        elif np.linalg.norm(p[f[0]] - p[f[2]]) <= np.linalg.norm(p[f[1]] - p[f[3]]):
            out += [(f[0], f[1], f[2]), (f[0], f[2], f[3])]
        else:
            out += [(f[0], f[1], f[3]), (f[1], f[2], f[3])]
    return out


def relax(p, tris, weight, rounds):
    """Let the skin flow smoothly where a limb joins the body."""
    edges = np.unique(np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1), axis=0)
    edges = np.concatenate([edges, edges[:, ::-1]])
    count = np.bincount(edges[:, 0], minlength=len(p))[:, None]
    for _ in range(rounds):
        mean = np.zeros_like(p)
        np.add.at(mean, edges[:, 0], p[edges[:, 1]])
        p = p + (mean / count - p) * weight[:, None]
    return p


def crease(depth, at, wide):
    return lambda d: depth * math.exp(-((d - at) / wide) ** 2)


def eyelids():
    """Rim, heavy upper lid and the folds of an old eye, as (distance from the opening, relief) from outside in."""
    folds = [crease(-0.013, 0.021, 0.006), crease(0.011, 0.034, 0.008), crease(-0.011, 0.050, 0.007), crease(0.007, 0.066, 0.009), crease(-0.008, 0.083, 0.008), crease(-0.005, 0.118, 0.010)]
    loops = []
    for d in (0.160, 0.120, 0.098, 0.082, 0.066, 0.050, 0.041, 0.032, 0.021, 0.011, 0.003, -0.002):
        def height(a, d=d):
            above, behind = np.clip(np.sin(a), 0, 1), np.clip(np.cos(a), 0, 1)
            h = 0.030 * math.exp(-(d / 0.085) ** 2)
            for i, f in enumerate(folds):
                h = h + f(d) * (0.36 + 0.64 * above + 0.42 * behind + 0.22 * np.sin(a * 3 + i * 2.1))
            return h + 0.010 * above * math.exp(-(d / 0.02) ** 2)
        loops.append((d, height))
    return loops + [(-0.006, lambda a: 0.010 + 0 * a), (-0.010, lambda a: -0.035 + 0 * a)]


def blow_lips():
    rim = {0.110: 0.0, 0.085: 0.004, 0.060: 0.011, 0.040: 0.019, 0.022: 0.022, 0.008: 0.014, 0.0: -0.002}
    return [(d, lambda a, h=h: h + 0 * a) for d, h in rim.items()] + [(-0.010, lambda a: -0.05 + 0 * a)]


def body():
    skin = Skin()
    # Stations: dense on the round of the snout, even behind it.
    rho = np.array([0.72, 0.79, 0.86, 0.92, 0.965, 0.992])
    radius = lambda r: SNOUT + 0.9 * (1 - (1 - r ** 2.5) ** 0.4)
    front = list(radius(rho))
    front += list(np.linspace(front[-1], CORNER, 28)[1:])
    behind = list(np.linspace(CORNER, -2.75, 11)[1:]) + list(np.linspace(-2.75, 1.3, 26)[1:]) + list(np.linspace(1.3, STOCK, 31)[1:])

    cols = np.arange(RING, dtype=float)
    rings = [skin.add(head(np.full(RING, y), cols), cols) for y in front]
    skin.cap(rings[0], lambda r, s: head(radius(r * 0.72), s * RING))
    for a, b in zip(rings, rings[1:]):
        skin.strip(a, b)
    # Lower jaw: it shares the mouth corner ring's palate and closes the throat.
    corner = rings[-1]
    tip = JAW_TIP + 0.05
    stations = [tip, tip + 0.05, tip + 0.12] + list(np.linspace(tip + 0.22, CORNER, 18)[:-1])
    jcols = np.arange(2 * LOW, dtype=float)
    jaw_rings = [skin.add(jaw(np.full(2 * LOW, y), jcols)) for y in stations]
    skin.cap(jaw_rings[0], lambda r, s: jaw(JAW_TIP + 0.05 * r ** 2.2, s * 2 * LOW))
    for a, b in zip(jaw_rings, jaw_rings[1:]):
        skin.faces += [(a[i], a[(i + 1) % len(a)], b[(i + 1) % len(a)], b[i])[::-1] for i in range(len(a))]
    under = skin.add(throat(np.full(LOW - 1, CORNER), np.arange(1, LOW) / LOW), np.arange(UP + 1, RING))
    top = [corner[(UP + i) % RING] for i in range(LOW + 1)]
    last = [top[0]] + under + [top[-1]] + top[-2:0:-1]
    skin.faces += [(jaw_rings[-1][i], last[i], last[(i + 1) % len(last)], jaw_rings[-1][(i + 1) % len(last)]) for i in range(len(last))]
    # Trunk.
    first = corner[:UP + 1] + under
    rings.append(first)
    start = len(rings) - 1
    for y in behind:
        k = np.arange(RING, dtype=float)
        up = flank(np.full(UP + 1, y), k[:UP + 1])
        low = throat(np.full(LOW - 1, y), np.arange(1, LOW) / LOW)
        rings.append(skin.add(np.concatenate([up, low]), k))
        skin.strip(rings[-2], rings[-1])
    # Flukes.
    base = np.array([skin.p[v] for v in rings[-1]])
    stock = rings[-1]
    for t in (0.05, 0.11, 0.19, 0.28, 0.38, 0.48, 0.59, 0.70, 0.79, 0.87, 0.94, 0.98, 1.0):
        ring = skin.add(fluke_ring(t, base))
        skin.strip(stock, ring)
        stock = ring
    for j in range(BACK):
        a, b, c, d = (stock[i % RING] for i in (SIDE + j, SIDE + j + 1, SIDE - j - 1, SIDE - j))
        skin.faces.append(tuple(dict.fromkeys((a, d, c, b))))

    # Openings in the grid.
    station = lambda y: min(range(start, len(rings)), key=lambda i: abs(skin.p[rings[i][10]][1] - y))
    e = station(EYE[0])
    eye_y = skin.p[rings[e][10]][1]
    shoulders = []
    for side in (1, -1):
        cols_ = (2, 11) if side > 0 else (UP - 11, UP - 2)
        hole = grid_hole(skin.faces, rings, e - 3, e + 3, *cols_)
        k = EYE[1] if side > 0 else UP - EYE[1]
        inset(skin, hole, (eye_y, k), (0.062, 0.035), mirrored(eyelids(), side), tilt=side * 0.20)
        f = station(-2.05)
        shoulders.append(grid_hole(skin.faces, rings, f - 2, f + 2, *((1, 5) if side > 0 else (UP - 5, UP - 1))))
        flipper(skin, shoulders[-1], side)
    b = min(range(start), key=lambda i: abs(skin.p[rings[i][30]][1] + 5.86))
    hole = grid_hole(skin.faces, rings, b - 3, b + 3, 25, 31)
    inset(skin, hole, (skin.p[rings[b][30]][1], 28.0), (0.150, 0.014), blow_lips(), tilt=0.32, bend=0.016)

    used = np.unique(np.concatenate([np.array(f) for f in skin.faces]))       # drops the vertices inside the holes
    index = np.zeros(len(skin.p), int)
    index[used] = np.arange(len(used))
    faces = [tuple(index[list(f)]) for f in skin.faces]
    p, col, extra = np.array(skin.p)[used], np.array(skin.col)[used], np.array(skin.relief)[used]
    pits = [np.mean([skin.p[v] for v in border], 0) for border in shoulders]
    near = np.min([np.linalg.norm(p - c, axis=1) for c in pits], 0)
    p = relax(p, np.array(triangulate(p, faces)), 0.6 * smooth(0.62, 0.30, near), 14)
    n = normals(p, triangulate(p, faces))
    p = p + n * (relief(p, col) + extra)[:, None]
    tris = triangulate(p, faces)
    n = normals(p, tris)

    P, N, C, S = list(p), list(n), list(col), [0.0] * len(p)
    tris = np.array(tris)
    skinned = [i for i in range(len(P)) if C[i] >= 0]
    where = np.array([P[i] for i in skinned])
    for side, y, k, angle, length, curl, bright in SCARS:
        target = flank(np.array([y]), np.array([float(k if side > 0 else UP - k)]))[0]
        c = skinned[int(np.argmin(np.linalg.norm(where - target, axis=1)))]
        # Project the exact spot onto the skin, otherwise neighbouring rakes would snap to one vertex.
        spot = target + N[c] * ((P[c] - target) @ N[c])
        level = np.array([0, 1.0, 0]) - N[c] * N[c][1]
        level /= np.linalg.norm(level)
        up = np.cross(N[c], level) * side
        a = math.radians(angle)
        tris = scratch(P, N, C, S, tris, spot, N[c], level * math.cos(a) + up * math.sin(a), length, curl * side, bright)
    return P, N, C, S, tris.tolist(), eye_y


def mirrored(loops, side):
    """The right-hand patch runs the other way up."""
    return [(d, (lambda a, f=f: f(a if side > 0 else -a))) for d, f in loops]


def eyeball(name, side, y):
    k = EYE[1] if side > 0 else UP - EYE[1]
    q = flank(np.array([y, y + 0.05, y, y - 0.05, y]), np.array([k, k, k + 0.5, k, k - 0.5]))
    out = np.cross(q[1] - q[3], q[2] - q[4])
    out = Vector(out).normalized()
    if out.x * side < 0:
        out.negate()
    gaze = (out + Vector((0, -0.16, 0.02))).normalized()
    r = 0.067
    profile = [(r * math.sin(a), r * math.cos(a)) for a in np.linspace(1.75, 0, 13)]
    ob = lathe(name, [(0, profile[0][1])] + [(max(a, 0), b) for a, b in profile[:-1]] + [(0, r)], 28, mat="sea", smooth_angle=180)
    centre = Vector(q[0]) + out * (0.030 - r + 0.014)
    ob.data.transform(gaze.to_track_quat("Z", "Y").to_matrix().to_4x4())
    ob.data.transform(Matrix.Translation(centre))
    glint = (gaze + Vector((0, -0.30, 0.34))).normalized()

    def colour(p, n):
        d = (p - centre).normalized()
        a = d.angle(gaze)
        shine = 0.45 * math.exp(-(d.angle(glint) / 0.13) ** 2) + 0.03 * max(0, d.z) ** 2
        rim = smooth(0.72, 1.05, a) * 0.11
        iris = 0.012 * smooth(0.34, 0.42, a) * (1 - smooth(0.60, 0.74, a))
        return (0.004 + iris * 1.3 + rim + shine, 0.004 + iris * 0.9 + rim + shine, 0.005 + iris * 0.6 + rim * 1.05 + shine)
    return paint(ob, colour)


def build():
    p, n, col, scar, tris, eye_y = body()
    skin = from_data("whale_body", p, tris, "sea", smooth_angle=180)
    p, n, col, scar = (np.array(a) for a in (p, n, col, scar))
    # The scar cuts add slivers that would dent the shading: keep the normals of the uncut skin.
    skin.data.normals_split_custom_set_from_vertices([tuple(v) for v in n])
    colours = iter(skin_colour(p, n, col, scar, [flank(np.array([eye_y]), np.array([k]))[0] for k in (EYE[1], UP - EYE[1])]))
    paint(skin, lambda *_: next(colours))        # paint() visits the vertices in index order
    eyes = [eyeball("whale_eye_l", 1, eye_y), eyeball("whale_eye_r", -1, eye_y)]
    return occlude([skin], strength=0.85, distance=0.55) + eyes
