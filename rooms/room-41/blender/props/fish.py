"""Three visitors from the dark, each one object centred on the origin and swimming towards -Y.

Set LAYOUT=1 to spread them along X for a preview. The ray's wings are an even grid, so a shader can flap them by |x|.
"""
import math
import os
import random

import bpy
from mathutils import Vector

from lib import occlude
from props.reef import TAU, UP, Mesh, bezier, mix, ramp, smooth, wobble

BLUE_LIGHT = (0.10, 0.45, 1.0, 1.0)


def centred(ob):
    """Move the mesh so that its bounding box is centred on the origin."""
    size = [(min(v.co[i] for v in ob.data.vertices), max(v.co[i] for v in ob.data.vertices)) for i in range(3)]
    mid = Vector([(a + b) / 2 for a, b in size])
    for v in ob.data.vertices:
        v.co -= mid
    return ob


def fin(m, root, tip, thick, base, edge, bow=None):
    """A closed blade between two equally long rows of points, thick at the root and sharp at the rim.
    `bow` adds a middle row and pushes it sideways, so that a large fin is not a flat card."""
    n = len(root)
    root, tip = [Vector(p) for p in root], [Vector(p) for p in tip]
    across = (root[-1] - root[0]).cross(tip[n // 2] - root[n // 2]).normalized()
    left, right = [m.ring([p + across * thick for p in root], base)], [m.ring([p - across * thick for p in root], base)]
    if bow is not None:
        mids = [a.lerp(b, 0.5) + Vector(bow) for a, b in zip(root, tip)]
        left.append(m.ring([p + across * thick * 0.55 for p in mids], mix(base, edge, 0.5)))
        right.append(m.ring([p - across * thick * 0.55 for p in mids], mix(base, edge, 0.5)))
    rim = m.ring(tip, edge)
    left.append(rim); right.append(rim)
    for i in range(n - 1):
        for a, b in zip(left, left[1:]):
            m.face(a[i], a[i + 1], b[i + 1], b[i])
        for a, b in zip(right, right[1:]):
            m.face(a[i + 1], a[i], b[i], b[i + 1])
    for i in (0, n - 1):
        loop = [row[i] for row in left] + [row[i] for row in right[-2::-1]]
        m.face(*(loop[::-1] if i else loop))


def eye(m, at, out, size, iris, pupil=(0.004, 0.004, 0.008), sides=8):
    """A bulging eye: socket ring, iris and a dark lens."""
    q = Vector(out).to_track_quat("Z", "Y")
    rows = [(1.0, -0.25), (0.92, 0.22), (0.55, 0.46), (0, 0.55)]
    cols = [mix(iris, (0, 0, 0), 0.6), iris, pupil, pupil]
    m.skin([[Vector(at) + q @ Vector((math.cos(TAU * k / sides) * rr, math.sin(TAU * k / sides) * rr, z)) * size for k in range(sides)] if rr else [Vector(at) + q @ Vector((0, 0, z)) * size] for rr, z in rows], cols)


# ---------------------------------------------------------------- lanternfish, 0.16 m

def lantern():
    m = Mesh()
    # (y, half width, top, bottom): blunt head, deepest behind the gills, thin tail stalk.
    ribs = [(-0.0660, 0.0052, 0.0080, -0.0065), (-0.0530, 0.0098, 0.0140, -0.0135), (-0.0360, 0.0118, 0.0178, -0.0172), (-0.0170, 0.0112, 0.0182, -0.0168),
            (0.0040, 0.0088, 0.0152, -0.0130), (0.0250, 0.0058, 0.0110, -0.0090), (0.0440, 0.0032, 0.0074, -0.0060), (0.0560, 0.0022, 0.0066, -0.0056)]
    back, flank, belly = (0.018, 0.035, 0.060), (0.38, 0.52, 0.64), (0.46, 0.52, 0.55)
    n = 8
    rings, cols = [[Vector((0, -0.0700, 0.0005))]], [(0.10, 0.12, 0.14)]
    for y, w, top, low in ribs:
        ring, col = [], []
        for k in range(n):
            a = TAU * k / n + TAU / 16
            c, s = math.cos(a), math.sin(a)
            ring.append(Vector((c * w * 1.05, y, (top if s > 0 else -low) * s * 1.05)))
            col.append(ramp(s * 0.5 + 0.5, (0, belly), (0.40, flank), (0.66, mix(flank, (0.08, 0.20, 0.42), 0.55)), (0.95, back)))
        rings.append(ring); cols.append(col)
    rings.append([Vector((0, 0.0590, 0.0005))]); cols.append(back)
    # Rings run backwards along +Y; walk them the other way round to keep the faces outward.
    m.skin([ring[::-1] for ring in rings], [c[::-1] if isinstance(c, list) else c for c in cols])
    membrane, rim = (0.10, 0.13, 0.17), (0.22, 0.28, 0.34)
    # forked tail
    fin(m, [(0, 0.052, 0.0052), (0, 0.055, 0.0004), (0, 0.052, -0.0044)], [(0, 0.0895, 0.0215), (0, 0.0690, 0.0004), (0, 0.0880, -0.0195)], 0.0011, membrane, rim)
    fin(m, [(0, -0.013, 0.0170), (0, 0.004, 0.0140)], [(0, 0.004, 0.0335), (0, 0.014, 0.0205)], 0.0008, membrane, rim)           # dorsal
    fin(m, [(0, 0.004, -0.0120), (0, 0.027, -0.0072)], [(0, 0.016, -0.0255), (0, 0.033, -0.0130)], 0.0008, membrane, rim)       # anal
    for s in (-1, 1):
        fin(m, [(s * 0.0098, -0.029, -0.0070), (s * 0.0096, -0.024, -0.0110)][::s], [(s * 0.0215, -0.004, -0.0115), (s * 0.0165, -0.007, -0.0185)][::s], 0.0006, membrane, rim)
        eye(m, (s * 0.0078, -0.0545, 0.0036), (s, -0.25, 0.10), 0.0062, (0.20, 0.33, 0.42), sides=7)
        # Photophores: a string of pearls low on the flank, one lamp before the tail and one under the eye.
        spots = [(-0.0450 + 0.0112 * i, 0.70 - 0.10 * math.sin(i * 0.9)) for i in range(9)]
        for y, drop in spots:
            j = max(i for i, rib in enumerate(ribs) if rib[0] <= y)
            a, b = ribs[j], ribs[min(j + 1, len(ribs) - 1)]
            t = (y - a[0]) / max(1e-6, b[0] - a[0])
            w, low = a[1] + (b[1] - a[1]) * t, a[3] + (b[3] - a[3]) * t
            size = 0.0021 * (1.0 - 0.35 * smooth(0, 0.05, y))
            c = Vector((s * w * 0.80, y, low * drop))
            out = Vector((s * 0.75, 0, -0.66))
            up = Vector((s * 0.66, 0, 0.75))
            base = [c + Vector((0, size, 0)), c + up * size, c - Vector((0, size, 0)), c - up * size]
            ids = m.ring(base[::-1] if s < 0 else base, (*BLUE_LIGHT[:3], 0.7))
            m.bridge(ids, m.ring([c + out * size * 0.75], BLUE_LIGHT))
    return m


# ---------------------------------------------------------------- anglerfish, 0.55 m

def angler():
    r = random.Random(7)
    m = Mesh()
    n, rows = 24, 13
    skin, dark, pale = (0.060, 0.042, 0.036), (0.022, 0.017, 0.018), (0.150, 0.105, 0.080)

    def lip(a):
        """The gape seen from the front, its corners drawn far back so that the lower jaw juts out."""
        c, s = math.cos(a), math.sin(a)
        jut = -0.150 + 0.135 * abs(c) ** 1.7 + (0.030 if s > 0 else -0.030) * abs(s)
        return Vector((c * 0.108, jut, 0.030 + s * (0.088 if s > 0 else 0.118)))

    def trunk(t, a):
        """Body section: a heavy ball that runs out into a short tail stalk."""
        c, s = math.cos(a), math.sin(a)
        w = 0.030 + 0.125 * math.sin(math.pi * min(1, 0.36 + 0.62 * t)) ** 1.25 * (1 - 0.55 * smooth(0.45, 1, t))
        up, low = 0.032 + 0.125 * math.sin(math.pi * min(1, 0.36 + 0.60 * t)) ** 1.1 * (1 - 0.35 * smooth(0.45, 1, t)), 0.030 + 0.150 * math.sin(math.pi * min(1, 0.36 + 0.62 * t)) ** 1.2 * (1 - 0.55 * smooth(0.45, 1, t))
        return Vector((c * w, -0.120 + 0.315 * t, 0.012 + 0.012 * t + s * (up if s > 0 else low)))

    def surface(t, a):
        """The hide between lip (t = 0) and tail (t = 1): cheeks swell, warts stand out."""
        blend = smooth(0, 0.40, t)
        out = Vector((math.cos(a), 0, math.sin(a)))
        p = lip(a).lerp(trunk(t, a), blend) + out * math.sin(math.pi * blend) * 0.022
        wart = max(0.0, wobble(p, 34, 3)) * 0.020 * (1 - smooth(0.6, 1, t)) + 0.006 * wobble(p, 60, 5)
        return p + out * wart, wart

    rings, cols = [], []
    angles = [TAU * k / n for k in range(n)]
    # throat, gum, lip, then back over the head to the tail
    for depth, shrink, colour in ((0.150, 0.30, (0.010, 0.004, 0.005)), (0.085, 0.72, (0.045, 0.012, 0.014)), (0.010, 0.90, (0.110, 0.045, 0.042))):
        rings.append([Vector((lip(a).x * shrink, lip(a).y + depth, 0.030 + (lip(a).z - 0.030) * shrink)) for a in angles]); cols.append(colour)
    rings.append([lip(a) for a in angles]); cols.append(pale)
    for i in range(1, rows + 1):
        t = (i / rows) ** 1.05
        ring, col = [], []
        for k, a in enumerate(angles):
            p, wart = surface(t, a)
            ring.append(p)
            c = mix(skin, dark, 0.5 + 1.2 * wobble(p, 11, 2, 2))
            c = mix(c, pale, 0.55 * smooth(0.002, 0.010, wart) + 0.35 * smooth(0, -0.9, math.sin(a)))
            col.append(c)
        rings.append(ring); cols.append(col)
    rings.append([Vector((0, 0.200, 0.024))]); cols.append(dark)
    m.skin([ring[::-1] for ring in rings], [c[::-1] if isinstance(c, list) else c for c in cols])

    # Teeth: long uneven needles, raked back into the mouth.
    ivory = (0.62, 0.66, 0.60)
    for upper, count in ((True, 13), (False, 14)):
        for i in range(count):
            t = (i + 0.5) / count
            a = math.pi * (0.10 + 0.80 * t) if upper else math.pi * (1.09 + 0.82 * t)
            root = lip(a)
            inwards = Vector((-root.x * 0.25, 0.030, 0))
            grow = math.sin(math.pi * t) ** 0.5
            length = (0.034 + 0.040 * r.random() ** 1.3) * (0.55 + 0.45 * grow) * (0.85 if upper else 1.15) * (0.62 if i % 3 == 1 else 1)
            down = -1 if upper else 1
            foot = Vector((root.x * 0.95, root.y + 0.006, 0.030 + (root.z - 0.030) * 0.96))
            tip = foot + Vector((inwards.x * 0.5, 0.35 * length - 0.004, down * length))
            mid = foot.lerp(tip, 0.5) + Vector((0, -0.10 * length, 0))
            g = 0.0036 + 0.028 * length
            m.pipe([foot - Vector((0, 0, down * 0.006)), mid, tip], [g, g * 0.66, 0], [mix(ivory, (0.20, 0.12, 0.09), 0.5), ivory, (0.80, 0.86, 0.82)], 4)

    for s in (-1, 1):
        on_head = lambda t, deg: surface(t, math.radians(deg if s > 0 else 180 - deg))[0]
        eye(m, on_head(0.17, 50), (s * 0.80, -0.38, 0.46), 0.0120, (0.22, 0.36, 0.34), sides=9)
        # brow ridge above the eye
        lift = Vector((s * 0.002, 0, 0.004))
        m.pipe([on_head(0.08, 60), on_head(0.17, 63) + lift, on_head(0.28, 58) + lift, on_head(0.36, 50)], [0, 0.0105, 0.0090, 0], [skin, pale, skin, skin], 5)
        # pectoral fin on its little arm
        root = [Vector((s * (0.118 - 0.004 * j), 0.018 + 0.010 * j, 0.004 - 0.016 * j)) for j in range(5)]
        tip = [Vector((s * (0.176 - 0.004 * j), 0.074 + 0.004 * j - 0.010 * (j % 2), 0.050 - 0.030 * j)) for j in range(5)]
        fin(m, root[::s], tip[::s], 0.0050, skin, (0.17, 0.12, 0.10), (s * 0.010, 0, 0))

    # Prickles scattered over the hide.
    for _ in range(70):
        t, a = r.uniform(0.10, 0.80), r.uniform(0, TAU)
        p = surface(t, a)[0]
        out = Vector((math.cos(a), 0.35, math.sin(a))).normalized()
        across = out.cross(Vector((0, 1, 0))).normalized()
        g = r.uniform(0.0022, 0.0042)
        back = across.cross(out)
        ids = m.ring([p - out * g * 0.6 + (across * math.cos(q) + back * math.sin(q)) * g for q in (4.19, 2.09, 0)], skin)
        m.bridge(ids, m.ring([p + out * g * 2.0 + Vector((0, g, 0))], pale))

    # Ragged dorsal, anal and tail fins with rays standing out of the membrane.
    veil, ray = (0.075, 0.052, 0.046), (0.19, 0.135, 0.105)
    fin(m, [(0, 0.095 + 0.014 * j, 0.098 - 0.0145 * j) for j in range(5)], [(0.004 * (-1) ** j, 0.130 + 0.024 * j - 0.008 * (j % 2), 0.176 - 0.022 * j - 0.012 * (j % 2)) for j in range(5)], 0.0045, veil, ray, (0.003, 0, 0))
    fin(m, [(0, 0.100 + 0.014 * j, -0.070 + 0.0155 * j) for j in range(5)], [(0.004 * (-1) ** j, 0.142 + 0.022 * j - 0.008 * (j % 2), -0.128 + 0.021 * j + 0.012 * (j % 2)) for j in range(5)], 0.0045, veil, ray, (0.003, 0, 0))
    fin(m, [(0, 0.186, 0.052 - 0.0093 * j) for j in range(7)], [(0.006 * math.sin(j * 1.3), 0.285 + 0.020 * math.sin(math.pi * j / 6) - 0.016 * (j % 2), 0.112 - 0.030 * j) for j in range(7)], 0.0060, veil, ray, (0.006, 0, 0))

    # Fishing rod with its lamp.
    rod = bezier((0, -0.100, 0.138), (0, -0.150, 0.305), (0.012, -0.262, 0.232), 9)
    m.pipe(rod, [0.0075, 0.0056, 0.0048, 0.0044, 0.0040, 0.0036, 0.0033, 0.0031, 0.0030, 0.0032], [mix(skin, pale, j / 9) for j in range(9)] + [(0.10, 0.30, 0.30, 0.4)], 5)
    lamp = rod[-1] + Vector((0.001, -0.010, -0.012))
    m.blob(lamp, 0.0155, lambda t: ramp(t, (0, (0.45, 1.0, 0.86, 1.0)), (0.7, (0.30, 0.95, 0.80, 1.0)), (1, (0.10, 0.45, 0.40, 0.6))), 10, 6, 1.12)
    for i in range(4):
        a = TAU * i / 4 + 0.4
        d = Vector((math.cos(a), math.sin(a), 0))
        m.pipe([lamp - UP * 0.012 + d * 0.005, lamp + d * 0.014 - UP * 0.026, lamp + d * 0.017 - UP * r.uniform(0.040, 0.060)], [0.0022, 0.0015, 0], [(0.12, 0.40, 0.36, 0.4), (0.16, 0.6, 0.52, 0.6), (0.45, 1.0, 0.86, 1.0)], 3)
    # Skin filaments along the jaw line.
    for i in range(9):
        a = math.pi * (1.12 + 0.76 * i / 8)
        root = lip(a) + Vector((0, 0.022, -0.010))
        m.pipe([root, root + Vector((0.004 * math.cos(i * 2), 0.006, -0.020)), root + Vector((0.010 * math.cos(i * 2), 0.016, -r.uniform(0.032, 0.055)))], [0.0026, 0.0018, 0], [skin, pale, (0.20, 0.45, 0.42, 0.35)], 3)
    return m


# ---------------------------------------------------------------- manta, 2.2 m across

def ray():
    m = Mesh()
    half, across, along = 1.10, 14, 11      # `across` cells on each wing

    def front(u):
        """Leading edge: swept back in a long curve, square across the mouth."""
        return -0.46 + 0.030 * smooth(0.06, 0.20, u) + 0.66 * u ** 1.95 - 0.035 * math.sin(math.pi * u) ** 2

    def rear(u):
        """Trailing edge: hollow behind the wing, reaching back to the root of the tail."""
        return 0.44 - 0.22 * smooth(-0.04, 0.40, u) - 0.055 * math.sin(math.pi * smooth(0.25, 1.0, u)) + 0.035 * u

    def point(i, j, side):
        x = i / across
        u = abs(x)
        chord0, chord1 = front(u), rear(u)
        v = j / along
        y = chord0 + (chord1 - chord0) * v
        body = 0.120 * (1 - smooth(0.0, 0.40, u)) ** 1.3 + 0.046 * (1 - u) ** 0.85
        section = math.sin(math.pi * v ** 0.72) ** 0.80 if 0 < v < 1 else 0
        lift = 0.115 * u ** 2.1 - 0.02 * math.sin(math.pi * u)         # wings caught in the middle of a stroke
        thick = body * section * (1.0 if side > 0 else 0.62)
        if side < 0:
            thick *= 1 - 0.25 * math.exp(-(u / 0.08) ** 2)
        return Vector((x * half, y, lift + side * thick)), u, v

    ids = {}
    for side in (1, -1):
        for i in range(-across, across + 1):
            for j in range(along + 1):
                if side < 0 and (j in (0, along)):
                    ids[side, i, j] = ids[1, i, j]
                    continue
                p, u, v = point(i, j, side)
                if abs(i) == across:
                    p = point(i, j, 1)[0].lerp(point(i, j, -1)[0], 0.5)
                    if side < 0:
                        ids[side, i, j] = ids[1, i, j]
                        continue
                if side > 0:
                    c = mix((0.018, 0.026, 0.036), (0.050, 0.066, 0.078), 0.5 + 0.9 * wobble(p, 3.2, 2, 2))
                    hook = abs(v - 0.20 - 0.75 * (u - 0.10)) / (0.17 * max(0.05, 1 - (u - 0.08) / 0.42))
                    mark = smooth(0.06, 0.14, u) * smooth(0.48, 0.36, u) * smooth(1.25, 0.45, hook)
                    c = mix(c, (0.33, 0.38, 0.40), 0.75 * mark)                                        # pale shoulder bands
                    c = mix(c, (0.20, 0.25, 0.27), 0.55 * smooth(0.86, 1.0, v) + 0.4 * smooth(0.93, 1.0, u))
                else:
                    c = mix((0.62, 0.66, 0.66), (0.50, 0.55, 0.56), 0.5 + wobble(p, 4, 6))
                    c = mix(c, (0.055, 0.070, 0.080), 0.85 * smooth(0.74, 0.98, v) * smooth(0.12, 0.4, u) + 0.7 * smooth(0.86, 1.0, u))
                    spots = wobble(p, 17, 11)
                    c = mix(c, (0.06, 0.07, 0.08), 0.8 * smooth(0.28, 0.40, spots) * smooth(0.30, 0.05, u) * smooth(0.45, 0.6, v))
                ids[side, i, j] = m.ring([p], c)[0]
    rim = {ids[1, i, j] for i in range(-across, across + 1) for j in range(along + 1) if abs(i) == across or j in (0, along)}
    for side in (1, -1):
        for i in range(-across, across):
            for j in range(along):
                a, b, c, d = ids[side, i, j], ids[side, i + 1, j], ids[side, i + 1, j + 1], ids[side, i, j + 1]
                # Diagonals run outwards and back on both wings, along the pattern.
                for tri in (((a, b, c), (a, c, d)) if i >= 0 else ((a, b, d), (b, c, d))):
                    if side < 0 and rim.issuperset(tri):
                        continue        # both sides share these corners: one sheet is enough
                    m.face(*(tri if side > 0 else tri[::-1]))

    # Mouth: a wide dark slot in the leading edge with a pale lower lip.
    spots = [0.140 * math.sin(math.pi * (k / 8 - 0.5)) for k in range(9)]
    m.pipe([(x, front(abs(x) / half) + 0.010, -0.006) for x in spots], [0] + [0.0165] * 7 + [0], [(0.008, 0.010, 0.013)] * 9, 6, facing=UP, flat=0.85)
    m.pipe([(x * 1.06, front(abs(x) / half) + 0.018, -0.025) for x in spots], [0] + [0.0115] * 7 + [0], [(0.34, 0.37, 0.38)] * 9, 5, facing=UP, flat=0.8)
    for s in (-1, 1):
        # cephalic fins: half rolled paddles that steer water into the mouth
        path = [(s * 0.170, -0.330, 0.004), (s * 0.196, -0.465, 0.000), (s * 0.198, -0.545, -0.018), (s * 0.180, -0.620, -0.045), (s * 0.150, -0.672, -0.078)]
        m.pipe(path, [0.036, 0.056, 0.058, 0.042, 0], [(0.030, 0.040, 0.050), (0.034, 0.045, 0.055), (0.050, 0.064, 0.074), (0.13, 0.16, 0.17), (0.22, 0.26, 0.27)], 8, facing=(s * 0.75, 0, 0.66), flat=0.26)
        eye(m, (s * 0.232, -0.402, 0.010), (s, -0.35, 0.10), 0.019, (0.09, 0.11, 0.12), sides=7)
        # five gill slits, slightly raised lips
        for g in range(5):
            y = -0.255 + 0.052 * g
            inner, outer = Vector((s * (0.070 + 0.004 * g), y + 0.012, 0)), Vector((s * (0.165 - 0.012 * g), y - 0.010, 0))
            pts = []
            for q in (0, 0.5, 1):
                p = inner.lerp(outer, q)
                u = abs(p.x) / half
                v = (p.y - front(u)) / (rear(u) - front(u))
                p.z = point(u * across, v * along, -1)[0].z - 0.001
                pts.append(p)
            m.pipe(pts, [0, 0.0095, 0], [(0.05, 0.055, 0.06)] * 3, 4, facing=UP, flat=0.45)
    # small dorsal fin at the root of the tail, and the whip itself
    fin(m, [(0, 0.330, 0.050), (0, 0.375, 0.035), (0, 0.415, 0.022)], [(0, 0.405, 0.098), (0, 0.432, 0.088), (0, 0.448, 0.040)], 0.007, (0.030, 0.040, 0.050), (0.09, 0.11, 0.12))
    tail = [Vector((0, 0.395, 0.004)), Vector((0.004, 0.52, 0.004)), Vector((0.016, 0.68, 0.010)), Vector((0.030, 0.86, 0.022)), Vector((0.026, 1.03, 0.038)), Vector((0.010, 1.20, 0.052))]
    m.pipe(tail, [0.021, 0.013, 0.0095, 0.007, 0.005, 0], [(0.030, 0.040, 0.050)] * 5 + [(0.12, 0.14, 0.15)], 6)
    return m


def build():
    fish = [centred(lantern().object("fish_lantern", 50)), centred(angler().object("fish_angler", 62)), centred(ray().object("fish_ray", 80))]
    for ob, distance in zip(fish, (0.02, 0.10, 0.25)):
        occlude([ob], 0.6, distance)
    if os.environ.get("LAYOUT") == "1":
        for ob, x in zip(fish, (-0.45, 0.0, 1.45)):
            ob.location.x = x
        bpy.context.view_layer.update()
    return fish
