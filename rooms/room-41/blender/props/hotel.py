"""The other rooms of the hotel, seen across the valley: no two alike, strung along a rocky ridge and still lit."""
import math
import random

from mathutils import Euler, Matrix, Vector, noise

from lib import occlude

from .wreck import BURIED, SILT, UP, Sculpt, fbm, flat, mix, silted, smooth

IRON, BRONZE, STONE, NIGHT, PATINA = (0.055, 0.125, 0.112), (0.185, 0.112, 0.055), (0.36, 0.34, 0.285), (0.055, 0.085, 0.145), (0.13, 0.27, 0.225)
WARM, CANDLE, IVORY = (1.0, 0.56, 0.20), (1.0, 0.42, 0.11), (1.0, 0.78, 0.50)
COOL, TEAL, GREEN = (0.42, 0.74, 1.0), (0.24, 0.80, 0.78), (0.40, 0.88, 0.46)

LAMPS = []      # (position, colour, reach): light that falls on the rock and the walls nearby


def shift(x, y, z, turn=0.0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z")


def lit(colour_fn):
    """Adds the light of the nearest windows to a surface."""
    def f(p, n):
        c, total, tint = colour_fn(p, n), 0.0, Vector()
        for at, colour, reach in LAMPS:
            d = at - p
            away = d.length
            if away < reach:
                k = (1 - away / reach) ** 2 * (0.25 + 0.75 * max(0.0, n.dot(d / max(away, 1e-3))))
                total += k
                tint += Vector(colour) * k
        if not total:
            return c
        k = min(1.0, total)
        return (*mix(c, tuple(v / total * 0.7 for v in tint), 0.42 * k), 0.26 * k)
    return f


def painted(base, tone=1.0):
    def f(p, n):
        k = tone * (1 + 0.30 * fbm(p, 0.5))
        return silted(tuple(v * k for v in base), p, n, 0.55)
    return lit(f)


# ---------------------------------------------------------------- the ridge

CREST = ((-31.5, -1.2), (-29, 0.7), (-26, 1.9), (-22, 3.2), (-17, 3.6), (-13.5, 4.9), (-6.5, 5.6), (-2.5, 6.9), (3, 6.7), (7, 6.2), (10.5, 5.6), (13, 2.4), (15.2, 1.9), (17.5, 4.0), (21, 4.5), (24, 3.8), (27, 3.2), (29.2, 1.2), (31.5, -1.2))
PADS = []       # (x, y, z, radius): ground levelled for a building


def crest(x):
    for (a, h0), (b, h1) in zip(CREST, CREST[1:]):
        if a <= x <= b:
            return h0 + (h1 - h0) * smooth(a, b, x)
    return -1.2


def ground(x, y):
    p = Vector((x, y, 0))
    away = abs(y + 0.4 + 1.6 * noise.noise(Vector((x * 0.11, 2, 0)))) / (8.6 + 2.0 * noise.noise(Vector((x * 0.17, 9, 0))) if y < 0 else 7.0)
    h = (crest(x) + 0.9) * (1 - min(1.25, away) ** 1.7) - 0.7
    # Blocks: every cell of a cracked slab stands a little higher or lower than its neighbours.
    (near, far, *_), (middle, *_) = noise.voronoi(Vector((x * 0.42, y * 0.55, 0.3)) + noise.noise_vector(p * 0.5) * 0.22)
    solid = smooth(-0.5, 2.2, h)
    h += solid * (1.7 * noise.noise(middle * 3.1) - 0.75 * (1 - smooth(0.02, 0.22, far - near)) + 0.45)
    step = 1.25
    ledge = (math.floor(h / step) + smooth(0.35, 0.95, h / step - math.floor(h / step))) * step    # bedding planes
    h += (ledge - h) * 0.7 + 0.16 * noise.noise(p * 1.3)
    for px, py, pz, r in PADS:
        h += (pz - h) * (1 - smooth(r * 0.80, r * 1.30, math.hypot(x - px, y - py)))
    return h


def ridge():
    nx, ny, x0, x1, y0, y1 = 118, 32, -31.0, 31.0, -11.0, 8.5
    sc, verts, faces, rim = Sculpt(), [], [], set()
    for k in range(ny + 1):
        for i in range(nx + 1):
            x, y = x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * k / ny
            z = ground(x, y)
            away = noise.noise_vector(Vector((x, y, z)) * 0.6) * 0.34
            on_pad = any(math.hypot(x - px, y - py) < r * 1.1 for px, py, pz, r in PADS)
            verts.append((x + away.x, y + away.y, z if on_pad else z + away.z * 0.8))
    for k in range(ny):
        for i in range(nx):
            a = k * (nx + 1) + i
            quad = (a, a + 1, a + nx + 2, a + nx + 1)
            if max(verts[q][2] for q in quad) > -0.05:
                faces += [(quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])] if (i + k) % 2 else [(quad[0], quad[1], quad[3]), (quad[1], quad[2], quad[3])]
            else:
                rim.update(quad)
    verts = [(x, y, BURIED) if i in rim else (x, y, z) for i, (x, y, z) in enumerate(verts)]    # the outline dives into the sea bed

    def stone(p, n):
        bed = noise.noise(Vector((p.x * 0.10, p.y * 0.10, p.z * 1.7)))
        k = 0.85 + 0.6 * fbm(p, 0.45) + 0.5 * bed
        c = mix((0.042, 0.047, 0.054), (0.118, 0.120, 0.118), smooth(0.4, 1.5, k))
        return mix(c, SILT, 0.75 * smooth(0.72, 0.97, n.z + 0.10 * fbm(p, 0.8)))
    sc.add(verts, faces, lit(stone))
    return sc.build("hotel_ridge", 22, BURIED - 0.01, 0, closed=False)


# ---------------------------------------------------------------- windows

class Rooms:
    """Walls go into one mesh, everything that shines into another."""

    def __init__(self):
        self.wall, self.light, self.rnd = Sculpt(), Sculpt(), random.Random(41)

    def pane(self, corners, colours, glow=1.0):
        """One lit quad; corners run anticlockwise seen from outside. colours: one, or one per corner."""
        if isinstance(colours[0], (int, float)):
            colours = [colours] * len(corners)
        base = len(self.light.verts)
        for p, c in zip(corners, colours):
            self.light.add([p], [], flat(c[:3], c[3] if len(c) > 3 else glow))
        self.light.faces.append(list(range(base, base + len(corners))))

    def shade(self, palette):
        """Somebody is home behind most windows."""
        c, r = self.rnd.choice(palette), self.rnd.random()
        if r < 0.10:
            return (0.010, 0.014, 0.018, 0.0)
        dim = 0.30 if r < 0.24 else self.rnd.uniform(0.72, 1.0)
        return (*(v * dim for v in c), 1.0)

    def ring(self, at, r, z, count, w, h, palette, arched=False, phase=0.0, slope=0.0, everywhere=False):
        """A row of windows round a wall of radius r. `slope` leans them back, in radians."""
        for i in range(count):
            a = math.tau * (i + phase) / count
            out = Vector((math.cos(a), math.sin(a), 0))
            if not everywhere and (at.to_3x3() @ out).y > 0.35:
                continue
            side, up = Vector((-out.y, out.x, 0)) * w / 2, (UP * math.cos(slope) - out * math.sin(slope)) * h / 2
            c = out * (r + 0.07) + UP * z
            pts = [c - side - up, c + side - up, c + side + up, c - side + up]
            if arched:
                pts = [c - side - up, c + side - up, c + side + up * 0.55, c + up * 1.15, c - side + up * 0.55]
            self.pane([at @ p for p in pts], self.shade(palette))

    def porthole(self, at, out, centre, r, colour, sides=10):
        """A round window with a rim, at a point of a wall."""
        out = Vector(out).normalized()
        side = UP.cross(out).normalized()
        up = out.cross(side)
        ring = lambda q, d: [at @ (Vector(centre) + out * d + (side * math.cos(math.tau * k / sides) + up * math.sin(math.tau * k / sides)) * q) for k in range(sides)]
        self.wall.loft([ring(r * 1.32, -0.12), ring(r * 1.28, 0.10), ring(r * 1.0, 0.12), ring(r * 0.96, 0.04)], painted(BRONZE, 1.5))
        self.pane(ring(r * 0.97, 0.09), colour if len(colour) > 3 else (*colour, 1.0))

    def glaze(self, at, point, rows, cols, inside, inset=0.09, keep=lambda i, k: True):
        """Glass skin over point(u, v), one pane per cell. inside(world position) -> what shines through: (r, g, b, glow)."""
        for k in range(rows):
            for i in range(cols):
                if not keep(i, k):
                    continue
                quad = [Vector(point((i + a) / cols, (k + b) / rows)) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))]
                mid = sum(quad, Vector()) / 4
                n = (quad[2] - quad[0]).cross(quad[3] - quad[1]).normalized()
                pts, tone = [at @ (q.lerp(mid, inset) + n * 0.07) for q in quad], self.rnd.uniform(0.80, 1.0)
                self.pane(pts, [(*(v * tone for v in c[:3]), c[3]) for c in map(inside, pts)])

    def bulb(self, p, r, colour, glow=1.0):
        p = Vector(p)
        around = [p + Vector((r * math.cos(a), r * math.sin(a), 0)) for a in (0.4, 1.971, 3.542, 5.112)]
        self.light.add(around + [p + UP * r * 1.2, p - UP * r * 1.2], [(k, (k + 1) % 4, 4) for k in range(4)] + [((k + 1) % 4, k, 5) for k in range(4)], flat(colour, glow))


# ---------------------------------------------------------------- buildings

def garden(bright, deep, floor, top, leaf=0.45):
    """Lamplight through leaves: strongest low down, broken up by the plants."""
    def f(p):
        k = smooth(floor, top, p.z) * 0.85 + leaf * (0.5 + 0.9 * noise.noise(p * 0.75))
        return (*mix(bright, deep, min(1.0, max(0.0, k))), 0.85 - 0.45 * min(1.0, max(0.0, k)))
    return f


def dome_point(r, squash=1.0, base=0.0, low=0.0, high=math.pi / 2 * 0.93, lift=0.05):
    def f(u, v):
        a, b = math.tau * u, low + (high - low) * v
        return ((r + lift) * math.cos(b) * math.cos(a), (r + lift) * math.cos(b) * math.sin(a), base + (r + lift) * math.sin(b) * squash)
    return f


def winter_garden(h, x, y, z):
    """The great dome: an arcade below, a glasshouse above."""
    at = shift(x, y, z)
    h.wall.lathe([(5.5, -2.2), (5.5, 0.15), (5.15, 0.25), (5.15, 2.0), (5.45, 2.1), (5.45, 2.35), (4.95, 2.45), (4.75, 2.5)], 36, painted(STONE), at)
    ribs = [(4.85 * math.cos(b), 2.4 + 4.85 * 0.92 * math.sin(b)) for b in (0.0, 0.22, 0.45, 0.68, 0.9, 1.12, 1.32, 1.46)]
    h.wall.lathe(ribs, 24, painted(IRON, 1.3), at)
    h.wall.lathe([(0.95, 6.75), (0.95, 7.0), (0.62, 7.05), (0.62, 7.75), (0.85, 7.8), (0.45, 8.15), (0.10, 8.35), (0.05, 9.3), (0.02, 9.32)], 12, painted(IRON, 1.3), at)
    h.ring(at, 5.15, 1.08, 30, 0.58, 1.35, (WARM, WARM, IVORY), True)
    h.glaze(at, dome_point(4.85, 0.92, 2.4), 7, 24, garden((0.62, 0.90, 0.46), (0.025, 0.150, 0.120), z + 2.4, z + 6.6))
    h.ring(at, 0.62, 7.4, 8, 0.32, 0.55, (IVORY,), everywhere=True)
    LAMPS.extend([(at @ Vector((dx, -7.2, 0.7)), WARM, 4.0) for dx in (-3.5, 0.5, 4.2)])


def drums(h, x, y, z):
    """Hat boxes: a stack that never quite lines up."""
    level = z
    for i, (r, tall, dx, dy, colour, palette, count) in enumerate(((3.8, 2.5, 0, 0, IRON, (WARM, WARM, CANDLE), 26), (3.1, 2.2, 0.55, -0.1, STONE, (WARM, IVORY), 20), (3.45, 2.0, -0.45, 0.15, BRONZE, (CANDLE, WARM), 24), (2.35, 2.3, 0.35, -0.15, NIGHT, (COOL, IVORY, COOL), 13))):
        at = shift(x + dx, y + dy, level)
        h.wall.lathe([(r * 0.90, -2.0 if i == 0 else -0.15), (r * 0.90, 0.10), (r, 0.16), (r, tall - 0.28), (r + 0.26, tall - 0.22), (r + 0.26, tall - 0.04), (r * 0.94, tall)], 28, painted(colour, 1.15), at)
        tall_windows = i in (1, 3)
        h.ring(at, r, tall * 0.50, count, 0.46 if tall_windows else 0.52, tall * (0.55 if tall_windows else 0.34), palette, i == 1, 0.5 * (i % 2))
        level += tall
    at = shift(x + 0.35, y - 0.15, level)
    h.wall.lathe([(2.45, -0.04), (2.45, 0.05), (1.5, 0.62), (0.5, 0.98), (0.18, 1.10), (0.10, 1.9), (0.02, 1.95)], 28, painted(PATINA, 1.0), at)
    h.bulb(at @ Vector((0, 0, 2.05)), 0.13, IVORY, 0.7)
    LAMPS.extend([(Vector((x + dx, y - 5.2, z + 0.7)), WARM, 3.6) for dx in (-2.2, 2.0)])


def needle(h, x, y, z):
    """The tall one: a stem with three lens-shaped floors."""
    at = shift(x, y, z)
    h.wall.lathe([(2.1, -2.0), (1.7, 0.0), (0.92, 1.1), (0.62, 2.6), (0.50, 6.0), (0.44, 12.4), (0.30, 13.0), (0.12, 13.4), (0.05, 15.15), (0.02, 15.2)], 14, painted(STONE, 0.95), at)
    for i, (level, r, palette) in enumerate(((4.3, 2.15, (WARM, IVORY)), (8.0, 2.85, (IVORY, WARM, IVORY)), (11.6, 1.75, (COOL, IVORY)))):
        t = 0.62 + 0.10 * r
        h.wall.lathe([(0.45, level - 1.05 * t), (r * 0.55, level - 0.72 * t), (r * 0.94, level - 0.30), (r, level - 0.24), (r, level + 0.24), (r * 1.05, level + 0.30), (r * 0.98, level + 0.38), (r * 0.52, level + 0.80 * t), (0.42, level + 1.10 * t)], 28, painted((IRON, BRONZE, IRON)[i], 1.4), at)
        h.ring(at, r, level, int(r * 9), 0.50, 0.36, palette)
        LAMPS.append((at @ Vector((0, -r - 1.0, level - 0.9)), WARM if i < 2 else COOL, 2.4))
    for k in range(9):                                                         # stair windows winding up the stem
        level = 1.5 + 0.62 * k + (1.3 if k > 2 else 0) + (1.2 if k > 6 else 0)
        a = -math.pi / 2 + 0.5 * math.sin(k * 1.1)
        out = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-out.y, out.x, 0)) * 0.10
        c = out * (0.92 if level < 1.6 else 0.70 if level < 2.6 else 0.62) + UP * level
        if level < 7:
            h.pane([at @ p for p in (c - side - UP * 0.17, c + side - UP * 0.17, c + side + UP * 0.17, c - side + UP * 0.17)], (*WARM, 1.0))
    h.bulb(at @ Vector((0, 0, 15.1)), 0.16, CANDLE, 0.8)


def globe(h, x, y, z, foot):
    """A glass sphere, tipped over in its cradle like a globe on a desk."""
    r = 3.7
    at = Matrix.Translation((x, y, z)) @ Euler((math.radians(-10), math.radians(26), 0)).to_matrix().to_4x4()
    h.wall.lathe([(r * math.cos(b), r * math.sin(b)) for b in [math.radians(-86 + 172 * i / 12) for i in range(13)]], 24, painted(NIGHT, 1.2), at)
    whole = lambda u, v: ((r + 0.04) * math.cos(b := math.radians(-74 + 148 * v)) * math.cos(a := math.tau * u), (r + 0.04) * math.cos(b) * math.sin(a), (r + 0.04) * math.sin(b))
    def inside(p):
        """The floor stays level although the glass is tipped: dark below it, a lamp just above, dusk under the roof."""
        rise = p.z - (z - 1.3)
        k = smooth(0.2, 4.4, rise + 0.40 * abs(p.x - x + 0.8)) if rise > 0 else smooth(0.1, 1.5, -rise)
        return (*mix((0.78, 0.92, 1.0), (0.014, 0.070, 0.165) if rise > 0 else (0.010, 0.036, 0.075), k), 0.85 - 0.40 * k)
    h.glaze(at, whole, 10, 26, inside, 0.08, lambda i, k: (at.to_3x3() @ Vector(whole((i + 0.5) / 26, (k + 0.5) / 10))).y < 1.6)
    h.wall.lathe([(r + 0.02, -0.16), (r + 0.34, -0.12), (r + 0.34, 0.12), (r + 0.02, 0.16)], 36, painted(BRONZE, 1.6), at)
    for s in (-1, 1):
        h.wall.lathe([(0.95, 0), (0.95, 0.12), (0.45, 0.22), (0.16, 0.30), (0.12, 0.62), (0.03, 0.66)], 14, painted(BRONZE, 1.6), at @ Matrix.Translation((0, 0, s * (r - 0.13))) @ Matrix.Rotation(0 if s > 0 else math.pi, 4, "X"))
    # Cradle: a half ring from pole to pole and one stout foot.
    arc = [at @ Vector(((r + 0.62) * math.sin(q), 0, -(r + 0.62) * math.cos(q))) for q in [math.radians(180 * i / 14) for i in range(15)]]
    h.wall.tube(arc, [0.10 + 0.13 * math.sin(math.pi * i / 14) for i in range(15)], painted(BRONZE, 1.5), 7)
    low = min(arc, key=lambda p: p.z)
    h.wall.lathe([(1.9, -1.8), (1.7, 0.0), (1.0, 0.35), (0.42, 1.1), (0.30, low.z - foot - 0.1), (0.36, low.z - foot + 0.1)], 14, painted(BRONZE, 1.3), shift(low.x, low.y, foot))
    LAMPS.extend([(Vector((x - 0.5, y - 5.6, z - 5.0)), COOL, 5.6), (Vector((x, y - 4.6, z - 3.4)), COOL, 3.0)])


def bell(h, x, y, z):
    """A diving bell the size of a chapel, standing on short legs over its own pool of light."""
    at = shift(x, y, z)
    profile = [(3.0, 0.75), (3.42, 0.70), (3.50, 0.95), (3.22, 1.35), (2.78, 2.1), (2.48, 3.1), (2.30, 4.2), (2.12, 5.0), (1.72, 5.6), (1.05, 5.95), (0.42, 6.05), (0.30, 6.3)]
    h.wall.lathe(profile, 32, painted(PATINA, 1.0), at)
    h.wall.lathe([(3.2, 1.36), (3.36, 1.40), (3.30, 1.56), (3.1, 1.58)], 32, painted(BRONZE, 1.6), at)
    h.wall.lathe([(2.26, 4.45), (2.40, 4.50), (2.36, 4.66), (2.2, 4.70)], 32, painted(BRONZE, 1.6), at)
    for turn in (0.3, 0.3 + math.pi / 2):
        h.wall.tube([(0.62 * math.cos(q), 0, 6.15 + 0.85 * math.sin(q)) for q in [math.pi * i / 8 for i in range(9)]], 0.13, painted(BRONZE, 1.5), 6, at @ Matrix.Rotation(turn, 4, "Z"))
    for k in range(6):
        a = math.tau * (k + 0.5) / 6
        h.wall.tube([(3.05 * math.cos(a), 3.05 * math.sin(a), 0.95), (3.5 * math.cos(a), 3.5 * math.sin(a), -0.9)], 0.17, painted(IRON, 1.2), 6, at)
    pool = [Vector((2.9 * math.cos(math.tau * k / 20), 2.9 * math.sin(math.tau * k / 20), 0.72)) for k in range(20)]
    h.pane([at @ p for p in reversed(pool)], (*TEAL, 1.0))
    for k in range(7):
        a = -math.pi / 2 + (k - 3) * 0.52
        out = Vector((math.cos(a), math.sin(a), 0.16))
        h.porthole(at, out, (2.60 * math.cos(a), 2.60 * math.sin(a), 2.62), 0.36, h.shade((WARM, WARM, IVORY)))
    h.ring(at, 2.33, 4.0, 18, 0.24, 0.42, (WARM, CANDLE), slope=0.16, phase=0.5)
    LAMPS.extend([(at @ Vector((dx, dy, 0.55)), TEAL, 5.2) for dx, dy in ((-1.8, -2.6), (1.8, -2.6))])


def carousel(h, x, y, z):
    """A ring of rooms on a single stem."""
    lean = shift(x, y, z) @ Euler((math.radians(7), math.radians(-6), 0)).to_matrix().to_4x4()
    h.wall.lathe([(1.8, -1.8), (1.5, 0.0), (0.75, 0.6), (0.50, 1.6), (0.46, 3.7), (0.95, 4.2), (0.95, 5.0), (0.60, 5.35), (0.12, 5.6), (0.07, 7.0), (0.02, 7.05)], 14, painted(IRON, 1.4), shift(x, y, z))
    level, big, small = 4.6, 2.9, 0.82
    n = 12
    loop = [[lean @ Vector(((big + small * math.cos(math.tau * k / n)) * math.cos(a), (big + small * math.cos(math.tau * k / n)) * math.sin(a), level + small * 0.86 * math.sin(math.tau * k / n))) for k in range(n)] for a in [math.tau * i / 32 for i in range(32)]]
    verts = [p for ring in loop for p in ring]
    h.wall.add(verts, [(i * n + k, ((i + 1) % 32) * n + k, ((i + 1) % 32) * n + (k + 1) % n, i * n + (k + 1) % n) for i in range(32) for k in range(n)], painted(STONE, 1.05))
    for k in range(4):
        a = math.tau * k / 4 + 0.4
        h.wall.tube([lean @ Vector((q * math.cos(a), q * math.sin(a), level)) for q in (0.5, 2.3)], 0.20, painted(IRON, 1.2), 6)
    h.ring(lean @ Matrix.Translation((0, 0, level)), big + small, 0.0, 28, 0.50, 0.44, (COOL, IVORY, COOL, TEAL))
    LAMPS.append((Vector((x, y - 3.4, z + 1.2)), COOL, 4.4))


def vault(h, x, y, z, length=7.6, r=1.95):
    """A long palm house along the foot of the ridge."""
    at = shift(x, y, z, 0.07)
    profile = [(r * math.cos(b), r * 1.12 * math.sin(b)) for b in [math.pi * i / 10 for i in range(11)]]
    section = lambda px: [(px, py, 0.5 + pz) for py, pz in profile] + [(px, -r, -1.2), (px, r, -1.2)]
    h.wall.loft([section(-length / 2), section(length / 2)], painted(IRON, 1.3), at)
    h.wall.box((length + 1.2, 2 * r + 1.2, 3.0), painted(STONE, 0.75), (0, 0, -1.1), at=at, taper=0.95)
    for i in range(7):                                                         # buttresses of the terrace wall
        h.wall.box((0.34, 0.5, 2.7), painted(STONE, 0.95), ((i - 3) * 1.32, -r - 0.62, -1.2), at=at, taper=0.8)
        if i < 6:
            c = Vector(((i - 2.5) * 1.32, -r - 0.68, -0.75))
            h.pane([at @ (c + Vector(q)) for q in ((-0.17, 0, -0.30), (0.17, 0, -0.30), (0.17, 0.02, 0.16), (0, 0.02, 0.34), (-0.17, 0.02, 0.16))], h.shade((WARM, CANDLE)))
    skin = lambda u, v: ((u - 0.5) * length * 0.98, -(r + 0.03) * math.cos(math.pi * 0.62 * v), 0.52 + (r + 0.03) * 1.12 * math.sin(math.pi * 0.62 * v))
    h.glaze(at, skin, 5, 14, garden((0.80, 0.92, 0.38), (0.030, 0.150, 0.075), z + 0.4, z + 2.9))
    for s in (-1, 0, 1):
        px = s * (length / 2 + 0.02)
        h.wall.loft([[(px + e, py * 1.06, 0.5 + pz * 1.06) for py, pz in profile] + [(px + e, -r * 0.9, 0.35), (px + e, r * 0.9, 0.35)] for e in (-0.10, 0.10)], painted(STONE, 0.9), at)
    LAMPS.extend([(at @ Vector((dx, -3.6, 0.8)), GREEN, 3.6) for dx in (-2.4, 0.4, 2.8)])


def cottage(h, x, y, z):
    """An ordinary little house, kept under a bell jar."""
    at = shift(x, y, z, -0.22)
    w, d, tall, peak = 1.35, 0.95, 1.5, 2.55
    gable = lambda px: [(px, -d, -0.3), (px, d, -0.3), (px, d, tall), (px, 0, peak), (px, -d, tall)]
    h.wall.loft([gable(-w), gable(w)], painted(STONE, 1.1), at)
    for s in (-1, 1):
        h.wall.loft([[(px, s * (d + 0.22), tall - 0.20), (px, s * (d + 0.22), tall - 0.08), (px, 0, peak + 0.14), (px, 0, peak + 0.02)] for px in (-w - 0.18, w + 0.18)], painted(BRONZE, 0.9), at)
    h.wall.box((0.34, 0.34, 1.0), painted(STONE, 0.8), (0.75, 0.25, 2.55), at=at)
    for px in (-0.78, 0.78):
        for dx in (-0.13, 0.13):
            for dz in (0.72, 1.02):
                c = Vector((px + dx, -d - 0.07, dz))
                h.pane([at @ (c + Vector(q)) for q in ((-0.115, 0, -0.135), (0.115, 0, -0.135), (0.115, 0, 0.135), (-0.115, 0, 0.135))], (*CANDLE, 1.0))
    h.wall.box((0.44, 0.10, 1.05), painted(BRONZE, 0.8), (0, -d - 0.02, 0.40), at=at)
    h.wall.lathe([(2.35, -1.4), (2.35, 0.02), (2.2, 0.12), (1.9, 0.12)], 24, painted(BRONZE, 1.2), at)
    for k in range(5):
        turn = Matrix.Rotation(math.pi * k / 5 + 0.2, 4, "Z")
        h.wall.tube([(2.2 * math.cos(q) * (1.0 if math.sin(q) < 0.5 else 0.98), 0, 0.1 + 3.55 * math.sin(q) ** 0.85) for q in [math.pi * i / 14 for i in range(15)]], 0.035, painted(PATINA, 1.6), 4, at @ turn)
    h.wall.lathe([(0.24, 3.58), (0.26, 3.72), (0.10, 3.82), (0.16, 4.02), (0.04, 4.14)], 8, painted(PATINA, 1.4), at)
    LAMPS.append((at @ Vector((0, -2.2, 0.7)), CANDLE, 3.2))


def igloo(h, x, y, z, r, colour, light):
    at = shift(x, y, z)
    h.wall.lathe([(r * 1.10, -1.4), (r * 1.10, 0.10), (r, 0.16)] + [(r * math.cos(b), 0.2 + r * 0.9 * math.sin(b)) for b in (0.2, 0.5, 0.8, 1.1, 1.35, 1.52)], 20, painted(colour, 1.1), at)
    h.porthole(at, (0.18, -1, 0.35), (0.16 * r, -0.90 * r, 0.2 + 0.36 * r), r * 0.26, light)
    h.ring(at, r * 0.985, 0.2 + r * 0.17, 14, 0.20, 0.24, (light,), slope=0.18, phase=0.5)
    LAMPS.append((at @ Vector((0, -r - 0.8, 0.4)), light, 2.6))


def egg(h, x, y, foot):
    """A single room on three legs, standing in the gap."""
    z, r, tall = foot + 5.0, 1.45, 2.1
    at = shift(x, y, z)
    h.wall.lathe([(r * math.cos(b) * (1 - 0.13 * math.sin(b)), tall * math.sin(b)) for b in [math.radians(-87 + 174 * i / 12) for i in range(13)]], 20, painted(STONE, 1.15), at)
    h.wall.lathe([(r * 0.99, -0.52), (r * 1.06, -0.48), (r * 1.06, -0.36), (r * 0.99, -0.32)], 20, painted(BRONZE, 1.5), at)
    h.porthole(at, (-0.15, -1, 0.05), (-0.2, -r * 0.96, 0.32), 0.56, WARM, 14)
    for k in range(3):
        a = -math.pi / 2 + 0.5 + math.tau * k / 3
        h.wall.tube([(q * math.cos(a), q * math.sin(a), pz) for q, pz in ((1.10, -1.0), (1.45, -2.4), (1.9, -5.9))], [0.10, 0.09, 0.12], painted(IRON, 1.3), 6, at)
    LAMPS.append((Vector((x, y - 1.6, foot + 0.8)), WARM, 2.4))


# ---------------------------------------------------------------- the ways between them

def curve(points, steps=6):
    """Catmull-Rom through the points."""
    pts, out = [Vector(p) for p in points], []
    ext = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    for p0, p1, p2, p3 in zip(ext, ext[1:], ext[2:], ext[3:]):
        for s in range(steps):
            t = s / steps
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return out + [pts[-1]]


def corridor(h, points, r=0.50, props=(), colour=IVORY):
    """A glazed tube with iron hoops; every bay shows a light."""
    path = curve(points)
    h.wall.tube(path, r, painted(IRON, 1.25), 9)
    left, spacing = 0.4, 0.95
    for a, b in zip(path, path[1:]):
        d, length = (b - a).normalized(), (b - a).length
        s = left
        while s < length:
            c = a + d * s
            q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
            h.wall.lathe([(r + 0.11, -0.06), (r + 0.11, 0.06)], 9, painted(BRONZE, 1.4), Matrix.Translation(c) @ q)
            front = d.cross(UP).normalized()
            front = -front if front.y > 0 else front
            up = front.cross(d).normalized()
            up = -up if up.z < 0 else up
            m, along = c + d * spacing * 0.5 + front * (r + 0.07) + up * 0.05, d * spacing * 0.33
            pts = [m - along - up * 0.17, m + along - up * 0.17, m + along + up * 0.17, m - along + up * 0.17]
            if (pts[1] - pts[0]).cross(pts[2] - pts[0]).dot(front) < 0:
                pts.reverse()
            h.pane(pts, h.shade((colour,)))
            s += spacing
        left = s - length
    for x, y, top in props:
        base = ground(x, y) - 0.6
        h.wall.tube([(x, y, base), (x, y, top)], [0.20, 0.13], painted(IRON, 1.1), 6)
        h.wall.box((0.5, 0.9, 0.14), painted(IRON, 1.2), (x, y, top))


def footbridge(h, a, b, sag, lamps):
    """Suspended walkway: a deck, two cables, lamps hung between."""
    a, b, n = Vector(a), Vector(b), 14
    across = (b - a).cross(UP).normalized() * 0.55
    at = lambda f, s: a.lerp(b, f) - UP * s * 4 * f * (1 - f)
    h.wall.loft([[at(i / n, sag) - across, at(i / n, sag) + across, at(i / n, sag) + across + UP * 0.12, at(i / n, sag) - across + UP * 0.12] for i in range(n + 1)], painted(BRONZE, 1.2))
    for s in (-1, 1):
        h.wall.tube([at(i / n, sag * 2.1) + across * s * 1.05 + UP * 2.1 for i in range(n + 1)], 0.055, painted(IRON, 1.4), 4)
        for i in range(1, n):
            h.wall.tube([at(i / n, sag) + across * s, at(i / n, sag * 2.1) + across * s * 1.05 + UP * 2.1], 0.028, painted(IRON, 1.4), 3)
        for f in (0, 1):
            h.wall.tube([at(f, 0) + across * s * 1.05 - UP * 1.6, at(f, 0) + across * s * 1.05 + UP * 2.35], 0.12, painted(IRON, 1.3), 5)
    for i in range(1, lamps + 1):
        f = i / (lamps + 1)
        h.bulb(at(f, sag * 2.1) - across * 1.05 + UP * 1.9, 0.095, WARM, 0.9)


def footpath(h, points, spacing):
    """Lamps on posts beside the path that comes down into the valley."""
    path = curve(points, 8)
    left = 0.0
    for a, b in zip(path, path[1:]):
        length = (b - a).length
        s = left
        while s < length:
            p = a.lerp(b, s / length)
            z = max(0.0, ground(p.x, p.y))
            h.wall.tube([(p.x, p.y, z - 0.5), (p.x, p.y, z + 0.95)], [0.055, 0.035], painted(IRON, 1.5), 4)
            h.bulb((p.x, p.y, z + 1.08), 0.105, WARM, 0.85)
            LAMPS.append((Vector((p.x, p.y - 0.1, z + 1.0)), WARM, 1.7))
            s += spacing
        left = s - length


def build():
    LAMPS.clear(); PADS.clear()
    noise.seed_set(41)
    PADS.extend([(-20.5, -0.4, 3.3, 4.3), (-10.2, -0.6, 5.0, 5.9), (-0.8, 0.2, 6.9, 2.3), (9.0, -0.6, 5.7, 2.4), (18.4, -0.8, 4.2, 4.0), (25.8, -0.2, 3.3, 2.2),
                 (2.6, -5.3, 2.4, 2.3), (5.0, -5.3, 2.4, 2.3), (7.6, -5.1, 2.4, 2.3), (-15.6, -5.6, 2.4, 2.6), (-26.6, -1.0, 1.7, 2.0), (-28.7, -2.4, 0.7, 1.4), (-25.0, -4.2, 0.9, 1.4)])
    h = Rooms()
    igloo(h, -26.6, -1.0, 1.7, 1.75, PATINA, WARM)
    igloo(h, -28.7, -2.4, 0.7, 1.15, IRON, COOL)
    igloo(h, -25.0, -4.2, 0.9, 1.05, BRONZE, CANDLE)
    drums(h, -20.5, -0.4, 3.3)
    cottage(h, -15.6, -5.6, 2.4)
    winter_garden(h, -10.2, -0.6, 5.0)
    needle(h, -0.8, 0.2, 6.8)
    vault(h, 5.0, -6.1, 2.6)
    globe(h, 8.6, -0.8, 12.3, 5.7)
    egg(h, 13.2, -2.2, 1.9)
    bell(h, 18.4, -0.8, 4.2)
    carousel(h, 25.8, -0.2, 3.3)

    corridor(h, [(-25.0, -1.0, 2.5), (-24.2, -1.0, 2.9), (-23.5, -0.9, 4.0)], 0.42, (), WARM)
    corridor(h, [(-17.0, -0.6, 6.6), (-16.0, -0.8, 7.2), (-14.8, -0.8, 6.6)], 0.5, ((-16.0, -0.8, 6.8),), IVORY)
    corridor(h, [(-5.2, -0.8, 6.3), (-3.6, -1.1, 7.4), (-2.2, -0.6, 7.7)], 0.5, ((-3.6, -1.0, 7.0),), IVORY)
    corridor(h, [(1.7, 0.0, 14.8), (3.4, -0.4, 15.0), (4.7, -0.8, 14.2), (5.3, -0.9, 13.4)], 0.42, (), COOL)
    corridor(h, [(0.4, -0.6, 7.6), (2.6, -2.4, 7.4), (4.2, -4.0, 5.6), (4.9, -5.0, 4.4)], 0.45, ((2.6, -2.4, 7.0),), GREEN)
    corridor(h, [(21.0, -0.9, 6.4), (22.4, -1.1, 6.9), (23.6, -0.8, 7.9)], 0.45, ((22.3, -1.1, 6.5),), COOL)
    footbridge(h, (10.6, -1.6, 6.3), (15.4, -1.7, 5.9), 0.35, 5)
    footpath(h, [(0.9, -1.8, 0), (-0.8, -3.4, 0), (-3.8, -5.2, 0), (-2.2, -7.2, 0), (1.2, -8.6, 0), (-0.6, -10.4, 0)], 1.75)
    for p, colour in (((-30.2, -1.5, 1.6), GREEN), ((29.6, -1.0, 2.6), CANDLE), ((12.4, 1.0, 4.6), IVORY)):              # navigation marks
        z = ground(p[0], p[1])
        h.wall.tube([(p[0], p[1], z - 0.6), (p[0], p[1], p[2] + 0.6)], [0.09, 0.05], painted(IRON, 1.3), 5)
        h.bulb((p[0], p[1], p[2] + 0.75), 0.15, colour, 0.6)

    rock = ridge()
    walls = h.wall.build("hotel_rooms", 38, BURIED, 0)
    occlude([rock, walls], 0.75, 2.2)
    return [rock, walls, h.light.build("hotel_lights", 0, None, 0, closed=False)]
