"""The wreck across the water: a composite (iron frames, wooden planks, coppered bottom) three-masted steamer.

The ship is modelled upright in her own frame (x = stern to bow, y = port positive, z = 0 at the keel) and then laid
on the sea bed by SHIP, heeling towards the viewer. Growth, ropes and debris hang in the world frame.
"""
import math
import random
from bisect import bisect_right

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

from lib import new_object, occlude, paint, shade, uv_box

HEEL, PITCH = math.radians(18), math.radians(3.5)
SHIP = Matrix.Translation((-2.1, 1.5, -0.25)) @ Matrix.Rotation(-PITCH, 4, "Y") @ Matrix.Rotation(HEEL, 4, "X")
BURIED = -0.4           # everything is cut off this far below the bed, so uneven ground still meets it
SKIN = 0.10             # planking thickness
DECK, RAIL, POOP = 18, 21, 24   # strake seams at deck level, top of the bulwark, top of the stern cabin
CABIN_X = -7.0          # front bulkhead of the stern cabin
UP = Vector((0, 0, 1))


# ---------------------------------------------------------------- colour

def smooth(a, b, x):
    k = min(1.0, max(0.0, (x - a) / (b - a)))
    return k * k * (3 - 2 * k)


def mix(a, b, k):
    return tuple(p + (q - p) * k for p, q in zip(a, b))


def fbm(p, freq):
    return noise.fractal(p * freq, 1.0, 2.0, 3)


SILT = (0.27, 0.255, 0.21)
RUST, RUST_DARK, RUST_LIT = (0.20, 0.070, 0.026), (0.050, 0.024, 0.016), (0.40, 0.165, 0.050)
VERDIGRIS, VERDIGRIS_LIT, COPPER_BARE = (0.105, 0.265, 0.215), (0.26, 0.47, 0.375), (0.13, 0.066, 0.040)
WARM = (1.0, 0.50, 0.14)


def silted(c, p, n, amount=1.0):
    """Ooze settles on whatever faces up."""
    k = smooth(0.45, 0.92, n.z) * (0.62 + 0.55 * fbm(p, 0.9)) * amount
    return mix(c, SILT, min(0.92, max(0.0, k)))


def wood(tone=1.0, silt=1.0, base=(0.215, 0.158, 0.112)):
    def f(p, n):
        k = tone * (1 + 0.40 * fbm(p, 1.7) + 0.40 * noise.noise(p * 5.3))
        c = mix(tuple(v * k for v in base), (0.13, 0.16, 0.115), smooth(0.05, 0.6, fbm(p + Vector((7, 3, 1)), 0.55)) * 0.6)
        return silted(c, p, n, silt)
    return f


def rust(tone=1.0, silt=0.7):
    def f(p, n):
        k = fbm(p, 1.3)
        c = mix(RUST, RUST_DARK, smooth(0.0, 0.6, k)) if k > 0 else mix(RUST, RUST_LIT, smooth(0.05, 0.6, -k))
        return silted(tuple(v * tone * (1 + 0.45 * noise.noise(p * 4.7)) for v in c), p, n, silt)
    return f


def copper(tone=1.0):
    def f(p, n):
        k = fbm(p, 0.8)
        c = mix(VERDIGRIS, VERDIGRIS_LIT, smooth(0.05, 0.55, k)) if k > 0 else mix(VERDIGRIS, COPPER_BARE, smooth(0.15, 0.6, -k))
        return silted(tuple(v * tone * (1 + 0.55 * noise.noise(p * 4.1)) for v in c), p, n, 0.8)
    return f


def flat(c, glow=0.0):
    return lambda p, n: (*c, glow)


def tipped(root, tip, low, high, glow=0.0, axis=UP):
    """Colour running from root to tip between two heights along `axis`; only the tips shine."""
    def f(p, n):
        k = smooth(low, high, p.dot(axis))
        return (*mix(root, tip, k), glow * k * k)
    return f


# ---------------------------------------------------------------- mesh collector

class Sculpt:
    """Collects many closed parts into one mesh. Every vertex remembers the colour function it is painted with."""

    def __init__(self, matrix=None):
        self.m = matrix or Matrix()
        self.verts, self.faces, self.owner, self.colours, self.hidden = [], [], [], [], set()

    def add(self, verts, faces, colour, at=None):
        base, m = len(self.verts), self.m @ at if at else self.m
        self.verts += [m @ Vector(v) for v in verts]
        self.faces += [[base + i for i in f] for f in faces]
        self.owner += [len(self.colours)] * len(verts)
        self.colours.append(colour)

    def loft(self, sections, colour, at=None, unseen=None):
        """Skin equally long point loops and cap both ends. unseen(section, side) marks faces nobody can ever see."""
        k, verts, faces = len(sections[0]), [p for s in sections for p in s], []
        for a in range(len(sections) - 1):
            for i in range(k):
                j = (i + 1) % k
                if unseen and unseen(a, i):
                    self.hidden.add(len(self.faces) + len(faces))
                faces.append((a * k + i, a * k + j, (a + 1) * k + j, (a + 1) * k + i))
        faces += [tuple(range(k))[::-1], tuple(range(len(verts) - k, len(verts)))]
        self.add(verts, faces, colour, at)

    def box(self, size, colour, loc=(0, 0, 0), rot=(0, 0, 0), at=None, taper=1.0):
        x, y, z = (s / 2 for s in size)
        m = Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4()
        self.loft([[(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z)],
                   [(-x * taper, -y * taper, z), (x * taper, -y * taper, z), (x * taper, y * taper, z), (-x * taper, y * taper, z)]],
                  colour, at @ m if at else m)

    def beam(self, a, b, w, h, colour, up=UP):
        """Rectangular bar from a to b."""
        a, b, d = Vector(a), Vector(b), (Vector(b) - Vector(a)).normalized()
        s = d.cross(up).normalized() * w / 2
        u = s.cross(d).normalized() * h / 2
        self.loft([[p - s - u, p + s - u, p + s + u, p - s + u] for p in (a, b)], colour)

    def tube(self, path, radii, colour, sides=6, at=None, squash=None):
        """Pipe through the given points; radii is one number or one per point."""
        path = [Vector(p) for p in path]
        if not isinstance(radii, (list, tuple)):
            radii = [radii] * len(path)
        tangents = [(path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized() for i in range(len(path))]
        normal, sections = tangents[0].orthogonal().normalized(), []
        for p, t, r in zip(path, tangents, radii):
            normal = (normal - t * normal.dot(t)).normalized()
            side = t.cross(normal)
            sections.append([p + (normal * math.cos(math.tau * k / sides) + side * math.sin(math.tau * k / sides)) * r for k in range(sides)])
        self.loft(sections, colour, at)

    def lathe(self, profile, sides, colour, at=None):
        """Revolve [(radius, z), ...]; the ends are capped, so start and finish with a small radius."""
        self.loft([[(r * math.cos(math.tau * k / sides), r * math.sin(math.tau * k / sides), z) for k in range(sides)] for r, z in profile], colour, at)

    def build(self, name, angle=40, floor=None, sag=1.0, closed=True):
        """angle: edges sharper than this stay hard; floor: cut off below this height; sag: how far age has bent things;
        closed: the parts are solids, so work out which way is outside (open sheets keep their winding)."""
        bm = bmesh.new()
        layer = bm.verts.layers.int.new("owner")
        made = []
        for v, o in zip(self.verts, self.owner):
            if sag:
                v = v + (noise.noise_vector(v * 0.42) * 0.055 + noise.noise_vector(v * 1.9) * 0.016) * sag
            made.append(bm.verts.new((v.x, v.y, v.z if floor is None else max(v.z, floor))))
            made[-1][layer] = o
        faces = [bm.faces.new([made[i] for i in f]) for f in self.faces]
        if closed:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        gone = [f for i, f in enumerate(faces) if i in self.hidden or floor is not None and all(v.co.z < floor + 1e-4 for v in f.verts)]
        bmesh.ops.delete(bm, geom=gone, context="FACES")
        # Split hard edges, so that silt and occlusion are worked out per face and do not bleed round corners.
        limit = math.radians(angle)
        bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > limit])
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        owners = [d.value for d in me.attributes["owner"].data]
        me.attributes.remove(me.attributes["owner"])
        ob = new_object(name, me, "sea")
        shade(ob, angle)
        uv_box(ob)
        order = iter(owners)
        return paint(ob, lambda p, n: self.colours[next(order)](p, n))   # paint() visits the vertices in mesh order


# ---------------------------------------------------------------- hull form

def deck_z(x):
    return 5.0 + (1.25 * ((x + 1) / 13) ** 2 if x > -1 else 0.45 * ((x + 1) / 11.5) ** 2)


def stem_x(z):
    return 9.2 - 1.3 * math.exp(-max(z, 0) / 0.6) + 3.0 * (max(z, 0) / 7.2) ** 2.2


def stern_x(z):
    return -10.2 - 1.9 * smooth(2.9, 5.5, z) - 0.15 * max(0, z - 5.5)


def hull_point(t, z):
    """Port side of the hull at t = 0 (stern) .. 1 (stem) and height z."""
    aft, fore = stern_x(z), stem_x(z)
    x = aft + (fore - aft) * t
    if t > 0.45:
        s = (t - 0.45) / 0.55
        fine, full = 1 - s ** 1.7, 1 - s ** 2.8
        y = fine + (full - fine) * smooth(1.5, 6.5, z)          # sharp entry below, flared deck above
    else:
        s = (0.45 - t) / 0.45
        q = 1 - min((x - aft) / 1.3, 1)
        run, counter = 1 - s ** 1.9, (1 - 0.24 * s ** 2.2) * (1 - q ** 2.6) ** (1 / 2.6)
        y = run + (counter - run) * smooth(2.7, 4.9, z)         # fine run to the rudder, broad rounded stern above
    bilge, k = 2.2 + 3.0 * s * s, 2.3 - 0.8 * s * s
    y *= 3.25 * (1 - (1 - min(z / bilge, 1)) ** k) ** (1 / k)
    return Vector((x, y * (1 - 0.010 * max(0, z - 3.8) ** 2), z))


STERN_T = [1.3 * (1 - math.cos(math.radians(a))) / 24 for a in (0, 5, 12, 22, 34, 46, 60, 75)]
TABLE_T = STERN_T + [0.052 + 0.948 * i / 80 for i in range(81)]
COLUMNS = STERN_T + [0.054 + 0.946 * i / 34 for i in range(35)]


def seams(t):
    """Heights where the strakes meet, evenly spaced around the girth, then up the bulwark and the cabin side."""
    zd = deck_z(hull_point(t, 5.2).x)
    pts = [hull_point(t, zd * (i / 60) ** 1.7) for i in range(61)]
    run = [0.0]
    for a, b in zip(pts, pts[1:]):
        run.append(run[-1] + (b - a).length)
    zs = []
    for j in range(DECK + 1):
        want = run[-1] * j / DECK
        i = min(bisect_right(run, want), 60)
        k = (want - run[i - 1]) / (run[i] - run[i - 1])
        zs.append(pts[i - 1].z + (pts[i].z - pts[i - 1].z) * k)
    zs += [zd + 1.0 * j / (RAIL - DECK) for j in range(1, RAIL - DECK + 1)]
    zs += [zd + 1.0 + 1.0 * j / (POOP - RAIL) for j in range(1, POOP - RAIL + 1)]
    return [hull_point(t, z) for z in zs]


TABLE = [seams(t) for t in TABLE_T]


def skin(t, j, side=1):
    """Point on the outside of the hull; j counts strake seams from the keel, side is +1 port, -1 starboard."""
    t = min(1.0, max(0.0, t))
    a = min(max(bisect_right(TABLE_T, t) - 1, 0), len(TABLE_T) - 2)
    u = (t - TABLE_T[a]) / (TABLE_T[a + 1] - TABLE_T[a])
    b = min(int(j), POOP - 1)
    v = j - b
    p = TABLE[a][b].lerp(TABLE[a][b + 1], v).lerp(TABLE[a + 1][b].lerp(TABLE[a + 1][b + 1], v), u)
    return Vector((p.x, p.y * side, p.z))


def outward(t, j, side=1):
    t = min(0.985, max(0.0, t))
    along = skin(t + 0.012, j) - skin(max(0, t - 0.012 if t > 0.06 else t), j)
    rise = skin(t, min(j + 0.6, POOP)) - skin(t, max(j - 0.6, 0))
    n = rise.cross(along).normalized()
    return Vector((n.x, n.y * side, n.z))


def t_at(x, j):
    lo, hi = 0.0, 1.0
    for _ in range(18):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if skin(mid, j).x < x else (lo, mid)
    return lo


def half_width(x, j):
    return skin(t_at(x, j), j).y


def world(p):
    return SHIP @ Vector(p)


# ---------------------------------------------------------------- planking

def cut(x0, x1, holes):
    """The parts of x0..x1 that the holes leave over."""
    parts = [(x0, x1)]
    for a, b in holes:
        parts = [q for lo, hi in parts for q in ((lo, min(hi, a)), (max(lo, b), hi)) if q[1] - q[0] > 0.25]
    return parts


def strake(sc, side, j, x0, x1, colour, spring=(0, 0), proud=0.0, reach=1.9):
    """One run of hull planking between two x positions; `spring` lifts a loose end off the frames."""
    t0, t1 = t_at(x0, j + 0.5), t_at(x1, j + 0.5)
    ts = [t0] + [t for t in (COLUMNS if side < 0 or j >= DECK else COLUMNS[::2]) if (t0 + 0.017 if t0 > 0.01 else 0) < t < t1 - (0.017 if t1 < 0.97 else 0.008)] + [t1]
    rnd, sections = random.Random(j * 31 + side + x0), []
    ragged = [rnd.uniform(-0.013, 0.013) if 0.01 < t < 0.97 else 0 for t in (t0, t1)]
    for t in ts:
        x = skin(t, j + 0.5).x
        lift = proud + spring[0] * max(0, 1 - (x - x0) / reach) ** 2 + spring[1] * max(0, 1 - (x1 - x) / reach) ** 2
        slant = ragged[0] if t == t0 else ragged[1] if t == t1 else 0
        n = outward(t, j + 0.5, side)
        a, b = skin(t + slant, j, side), skin(t - slant, j + 1, side)
        sections.append([a + n * lift, b + n * lift, b + n * (lift - SKIN), a + n * (lift - SKIN)])
    inside = lambda x: x < CABIN_X - 0.6 if j >= DECK else x < -7.4
    sc.loft(sections, colour, unseen=lambda a, i: i == 2 and inside(sections[a][0].x) and inside(sections[a + 1][0].x))


def moulding(sc, j, x0, x1, side, w, h, colour, out=0.0, lift=0.0):
    """A rail, wale or trim following the hull: w across, h high."""
    t0, t1 = t_at(x0, j), t_at(x1, j)
    ts = [t0] + [t for t in COLUMNS if t0 + 0.008 < t < t1 - 0.008] + [t1]
    sections = []
    for t in ts:
        n = outward(t, j, side)
        n = Vector((n.x, n.y, 0)).normalized()
        c = skin(t, j, side) + n * out + UP * lift
        sections.append([c - n * w / 2 - UP * h / 2, c + n * w / 2 - UP * h / 2, c + n * w / 2 + UP * h / 2, c - n * w / 2 + UP * h / 2])
    sc.loft(sections, colour)


def deck_height(x, y):
    return deck_z(x) + 0.10 * (1 - (y / 3.25) ** 2)


def decking(sc, j, x0, x1, height, holes, seed, lit_below=lambda x: False):
    """Planks along the ship, trimmed to the hull outline at seam j. holes(y) -> gaps in that plank."""
    rnd = random.Random(seed)
    for k in range(18):
        y0 = -3.24 + 0.36 * k
        y1, colour = y0 + 0.345, wood(rnd.uniform(0.85, 1.45), 1.0, (0.235, 0.182, 0.134))
        for lo, hi in cut(x0, x1, holes(y0 + 0.18)):
            count = max(2, round((hi - lo) / 0.95) + 1)
            xs, run = [lo + (hi - lo) * i / (count - 1) for i in range(count)], []
            if lo < -12:
                xs[1:1] = [lo + 0.12, lo + 0.3, lo + 0.55]                      # follow the round of the stern
            for x in xs + [None]:
                w = half_width(x, j) - 0.09 if x is not None else -1
                a, b = max(y0, -w), min(y1, w)
                if b - a > 0.03:
                    run.append([(x, a, height(x, a)), (x, b, height(x, b)), (x, b, height(x, b) - 0.07), (x, a, height(x, a) - 0.07)])
                elif len(run) > 1:
                    sc.loft(run, colour, unseen=lambda a, i: i == 2 and not lit_below(run[a][0][0]))
                    run = []


GAPE = {4: 1.2, 5: 1.7, 6: 2.3, 7: 2.7, 8: 3.0, 9: 3.3, 10: 3.35, 11: 3.5, 12: 3.4, 13: 3.55, 14: 3.3, 15: 3.1, 16: 2.5, 17: 1.9, 18: 2.6, 19: 3.2, 20: 3.4}


def hull(ship):
    rnd = random.Random(41)
    for side in (-1, 1):
        for j in range(3 if side < 0 else 1, POOP):
            x_top = CABIN_X if j >= RAIL else stem_x(8)
            holes, punched = [], None
            if side < 0 and j in GAPE:
                c = 1.9 + 0.10 * (j - 10) + rnd.uniform(-0.35, 0.35)
                holes.append((c - GAPE[j] - rnd.uniform(0, 0.7), c + GAPE[j] + rnd.uniform(-0.3, 0.6)))
            q = (j + 0.5 - 12.6) / 3.1
            if side < 0 and abs(q) < 1:                                         # the hole that sank her
                r = 1.05 * math.sqrt(1 - q * q)
                punched = (8.75 - r - rnd.uniform(0, 0.4), 8.75 + r + rnd.uniform(0, 0.4))
                holes.append(punched)
            if side > 0 and DECK <= j < RAIL:
                holes.append((3.6 + rnd.uniform(-0.4, 0.4), 5.4 + rnd.uniform(-0.4, 0.8) + 0.4 * (j - DECK)))
            for lo, hi in cut(-13, x_top, holes):
                tone = rnd.uniform(0.78, 1.25)
                colour = copper(tone) if j < 12 else wood(tone * (0.75 if j < DECK else 1.0))
                loose, reach = [0, 0], 1.6
                for i, e in enumerate((lo, hi)):
                    if punched and e in punched:                                # stove in from outside
                        loose[i], reach = -rnd.uniform(0.12, 0.40), 0.8
                    elif side < 0 and 8 < j < RAIL and abs(e) < 6.5:            # sprung off the frames
                        loose[i] = rnd.choice((0, 0.04, 0.10, 0.18, 0.40) if j < 14 else (0, 0.03, 0.06, 0.14))
                strake(ship, side, j, lo, hi, colour, loose, 0.014 * (j % 2), reach)
    # Two lengths of plank still hang on to the frames across the gap.
    strake(ship, -1, 9, 1.9, 4.3, copper(1.1), (0.25, 0.0))
    strake(ship, -1, 15, -1.0, 1.6, wood(0.9), (0.0, 0.55))

    for side, x0, x1 in ((-1, -13, -0.6), (-1, 5.0, 12.4), (1, -13, 12.4)):     # wale
        moulding(ship, DECK - 0.4, x0, x1, side, 0.16, 0.24, wood(0.8), 0.05)
    for side, x0, x1 in ((-1, CABIN_X, -1.9), (-1, 6.3, 11.75), (1, CABIN_X, 3.2), (1, 6.6, 11.75)):   # rail cap
        moulding(ship, RAIL, x0, x1, side, 0.36, 0.10, wood(1.35), -0.04, 0.05)
    for side in (-1, 1):                                                       # trim around the stern cabin
        moulding(ship, POOP, -13, CABIN_X + 0.1, side, 0.30, 0.12, wood(1.3), 0.02, 0.06)
        moulding(ship, POOP, -13, CABIN_X + 0.1, side, 0.56, 0.05, wood(1.1), -0.27, 0.01)
        moulding(ship, DECK + 1.15, -13, CABIN_X, side, 0.14, 0.10, wood(1.7, 1, (0.21, 0.135, 0.060)), 0.06)
        moulding(ship, POOP - 0.75, -13, CABIN_X, side, 0.12, 0.09, wood(1.7, 1, (0.21, 0.135, 0.060)), 0.06)

    stem = [(stem_x(z) + 0.02, 0, z) for z in (0.0, 0.5, 1.2, 2.2, 3.4, 4.6, 5.8, 6.8, 7.35)]
    ship.loft([[(x - 0.20, -0.13, z), (x + 0.20, -0.09, z - 0.05), (x + 0.20, 0.09, z - 0.05), (x - 0.20, 0.13, z)] for x, _, z in stem], wood(0.9))
    ship.box((0.95, 0.16, 3.4), wood(0.8), (-10.75, 0, 1.9))                   # rudder
    ship.box((0.50, 0.46, 3.9), wood(0.8), (-10.10, 0, 1.6))                   # stern post


def frames(iron):
    rnd = random.Random(97)

    def rib(side, x, j0, j1, bend=0.0, colour=None):
        js, sections = [j0 + (j1 - j0) * i / 9 for i in range(10)], []
        for i, j in enumerate(js):
            t = t_at(x, j)
            n = outward(t, j, side)
            along = Vector((1, 0, 0))
            c = skin(t, j, side) - n * (SKIN + 0.12) + n * bend * max(0, (i - 5) / 4) ** 2
            sections.append([c - along * 0.065 - n * 0.11, c + along * 0.065 - n * 0.11, c + along * 0.065 + n * 0.11, c - along * 0.065 + n * 0.11])
        iron.loft(sections, colour or rust(rnd.uniform(0.8, 1.3)))

    for i in range(15):                                                       # across the open side
        x = -2.6 + 0.62 * i
        broken = i in (5, 8, 12)
        rib(-1, x, 3, rnd.uniform(13.5, 15.5) if broken else rnd.uniform(DECK + 0.6, RAIL - 0.1), rnd.uniform(0.25, 0.7) if broken else rnd.uniform(-0.05, 0.16))
        rib(1, x, 2, DECK - 0.2)
    for x in (8.0, 8.65, 9.25):
        rib(-1, x, 6, DECK - 0.2)
    for side in (-1, 1):                                                      # bulwark stanchions
        for i in range(17):
            x = -6.3 + 1.1 * i
            t = t_at(x, DECK + 1.5)
            if x < 11.3 and not (side < 0 and -2.6 < x < 6.2):
                n = outward(t, DECK + 1.5, side)
                iron.beam(skin(t, DECK, side) - n * 0.17, skin(t, RAIL, side) - n * 0.17, 0.12, 0.14, wood(0.9), Vector((1, 0, 0)))

    for i in range(17):                                                       # deck beams, and the lower deck's
        x = -5.6 + 0.98 * i
        w = half_width(x, DECK) - 0.2
        short = 1.0 if not 0.2 < x < 3.9 else rnd.uniform(0.55, 1.0)
        ys = [w, w * 0.4, -w * 0.3, -w * short]
        droop = 0.0 if short == 1.0 else 0.22
        iron.loft([[(x - 0.08, y, z - 0.12), (x + 0.08, y, z - 0.12), (x + 0.08, y, z + 0.12), (x - 0.08, y, z + 0.12)]
                   for k, y in enumerate(ys) for z in [deck_height(x, y) - 0.21 - (droop if k == 3 else 0)]], rust(0.9))
        if -1 < x < 6:
            w = half_width(x, 13) - 0.2
            iron.beam((x, w, 2.75), (x, -w * rnd.uniform(0.75, 0.98), 2.72 - rnd.uniform(0, 0.2)), 0.12, 0.18, rust(0.8))
    for y in (2.4, 2.0, 1.6, 1.2, 0.5):                                       # what is left of the lower deck
        iron.box((rnd.uniform(3, 5.5), 0.36, 0.06), wood(1.0), (2.6 + rnd.uniform(-0.4, 0.4), y, 2.88))
    iron.box((13, 0.4, 0.5), rust(0.8), (0, 0, 0.45))                         # keelson

    # Boiler with its two furnace doors, seen through the gap.
    lying = Matrix.Translation((-3.8, 0.1, 2.15)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
    iron.lathe([(0.9, 0), (1.42, 0), (1.5, 0.08), (1.5, 1.0), (1.55, 1.02), (1.55, 1.14), (1.5, 1.16), (1.5, 2.1), (1.55, 2.12), (1.55, 2.24), (1.5, 2.26), (1.5, 2.95), (1.42, 3.04), (0.9, 3.04)], 24, rust(1.1), lying)
    face = Matrix.Translation((-0.76, 0.1, 2.15)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
    for y in (-0.62, 0.62):
        at = face @ Matrix.Translation((0.35, y, -0.02))
        iron.lathe([(0.10, 0), (0.44, 0), (0.44, 0.09), (0.36, 0.10), (0.34, 0.05), (0.05, 0.04)], 14, rust(0.7), at)
        iron.box((0.10, 0.62, 0.05), rust(1.3), (0, 0, 0.12), at=at)
    for k in range(10):
        a = math.tau * k / 10
        iron.box((0.09, 0.09, 0.06), rust(1.4), (1.2 * math.cos(a), 1.2 * math.sin(a), 0.02), at=face)


# ---------------------------------------------------------------- on deck

def broken_end(sc, at, r, colour, seed, length=0.9):
    """A spar torn off across the grain: a ragged shell with longer splinters inside. `at` has its Z along the grain."""
    rnd = random.Random(seed)
    torn = [length * (0.12 + 0.55 * rnd.random() ** 1.5 + 0.18 * (k % 2)) for k in range(12)]
    ring = lambda q, z: [(q * r * math.cos(math.tau * k / 12), q * r * math.sin(math.tau * k / 12), z(k)) for k in range(12)]
    sc.loft([ring(1.0, lambda k: -0.2), ring(1.01, lambda k: torn[k] * 0.5), ring(0.95, lambda k: torn[k]), ring(0.62, lambda k: torn[k] * 0.55), ring(0.1, lambda k: 0.10)], colour, at)
    for k in range(5):
        a, d, h, w = k * 2.4, r * 0.55 * math.sqrt((k + 0.5) / 5), length * rnd.uniform(0.55, 1.1), r * 0.24
        x, y = d * math.cos(a), d * math.sin(a)
        sc.loft([[(x + w * math.cos(b), y + w * math.sin(b), 0.05) for b in (0, 2.1, 4.2)],
                 [(x * 1.4 + 0.02 * math.cos(b), y * 1.4 + 0.02 * math.sin(b), h) for b in (0, 2.1, 4.2)]], colour, at)


def aim(a, b):
    d = Vector(b) - Vector(a)
    return Matrix.Translation(Vector(a)) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()


def spar(sc, a, b, radii, colour, sides=10, bands=0):
    a, b = Vector(a), Vector(b)
    k = len(radii) - 1
    sc.tube([a.lerp(b, i / k) for i in range(k + 1)], radii, colour, sides)
    at, length = aim(a, b), (b - a).length
    for i in range(bands):
        f = (i + 1) / (bands + 1)
        r = radii[min(int(f * k), k - 1)] * 1.03
        sc.lathe([(r * 0.8, -0.06), (r + 0.035, -0.05), (r + 0.035, 0.05), (r * 0.8, 0.06)], sides, rust(1.1), at @ Matrix.Translation((0, 0, length * f)))


def crossed_yard(sc, centre, length, r, brace, tilt, colour):
    d = Vector((math.sin(brace) * math.cos(tilt), -math.cos(brace) * math.cos(tilt), math.sin(tilt)))
    c = Vector(centre)
    spar(sc, c - d * length / 2, c + d * length / 2, [r * 0.42, r * 0.8, r, r, r * 0.8, r * 0.42], colour, 8, 2)
    return c - d * length / 2, c + d * length / 2


FORE = Vector((6.9, 0, 0))


def masts(ship, wreckage):
    """Returns points the ropes hang from, in world space."""
    pin = {}
    old = wood(1.2, 0.8, (0.225, 0.172, 0.122))
    d = deck_z(FORE.x)
    spar(ship, FORE + UP * (d - 0.6), FORE + UP * (d + 6.9), [0.29, 0.28, 0.25, 0.22], old, 12, 4)
    top = d + 5.9
    ship.loft([[(FORE.x + x, y, z) for x, y in ((-0.62, -0.95), (0.35, -0.95), (0.78, -0.45), (0.78, 0.45), (0.35, 0.95), (-0.62, 0.95))] for z in (top, top + 0.11)], old)
    for y in (-0.3, 0.3):
        ship.box((1.5, 0.13, 0.16), old, (FORE.x + 0.05, y, top - 0.09))
    mast2 = FORE + Vector((0.36, 0, 0))
    spar(ship, mast2 + UP * (d + 5.3), mast2 + UP * (d + 10.1), [0.18, 0.17, 0.15, 0.12], old, 9, 2)
    ship.box((0.95, 0.36, 0.14), rust(), (FORE.x + 0.17, 0, d + 6.8))
    for y in (-0.62, 0.62):
        ship.beam((mast2.x - 0.2, 0, d + 9.45), (mast2.x - 0.32, y * 1.2, d + 9.5), 0.09, 0.09, old)
    spar(ship, mast2 + Vector((0.22, 0, d + 9.2)), mast2 + Vector((0.14, 0, d + 12.25)), [0.11, 0.095, 0.05], old, 7)
    ship.lathe([(0.02, 0), (0.10, 0.03), (0.10, 0.08), (0.02, 0.11)], 8, old, Matrix.Translation(mast2 + Vector((0.14, 0, d + 12.22))))

    ends = {}
    for key, (z, length, r, brace, tilt) in dict(course=(5.15, 10.2, 0.155, 0.80, 0.05), topsail=(8.05, 8.0, 0.125, 0.62, -0.15), gallant=(10.8, 5.4, 0.09, 0.92, 0.30)).items():
        x = FORE.x + (0.42 if key == "course" else 0.68)
        ends[key] = crossed_yard(ship, (x, 0, d + z), length, r, brace, tilt, old)
        ship.box((0.34, 0.24, 0.20), rust(), (x - 0.18, 0, d + z))
    for key, (a, b) in ends.items():
        pin[key + "_port"], pin[key + "_star"] = world(a), world(b)
    pin["fore_top"], pin["fore_mid"], pin["fore_head"] = (world(FORE + UP * (d + h)) for h in (6.3, 9.7, 12.0))

    # Main mast: a stump, and the rest of it across the deck with its head on the sea bed.
    d = deck_z(0.9)
    spar(ship, (0.9, 0, 0.8), (0.9, 0, d + 1.9), [0.30, 0.30, 0.29], old, 12, 2)
    broken_end(ship, Matrix.Translation((0.9, 0, d + 1.9)), 0.28, wood(1.7, 0.3), 3)
    a, b = world((-2.0, 3.0, deck_z(-2) + 1.32)), Vector((5.6, -9.3, 0.12))
    fall = (b - a).normalized()
    spar(wreckage, a - fall * 0.9, b, [0.27, 0.27, 0.25, 0.23, 0.20, 0.17], old, 12, 4)
    broken_end(wreckage, aim(a - fall * 0.9, a - fall * 2), 0.25, wood(1.7, 0.3), 5)
    k = a.lerp(b, 0.84)                                                         # its top, tipped on edge
    side = fall.cross(UP).normalized()
    wreckage.beam(k - side * 0.95, k + side * 0.95, 0.14, 0.9, old, fall)
    wreckage.beam(k + fall * 0.5 - side * 2.9 + UP * 0.28, k + fall * 0.2 + side * 2.6 - UP * 0.32, 0.17, 0.17, old)
    pin["fallen"] = a.lerp(b, 0.38)

    # Mizzen: broken higher up, the boom swung out over the quarter.
    d = deck_z(-8.4) + 2.0
    spar(ship, (-8.4, 0, d - 0.4), (-8.4, 0, d + 4.3), [0.23, 0.22, 0.19], old, 10, 3)
    broken_end(ship, Matrix.Translation((-8.4, 0, d + 4.3)), 0.18, wood(1.7, 0.3), 9, 1.3)
    boom = Vector((-8.55, -0.1, d + 1.5)), Vector((-12.6, -3.2, d + 0.95))
    spar(ship, *boom, [0.09, 0.115, 0.115, 0.08], old, 8, 2)
    pin["mizzen"], pin["boom"] = world((-8.4, 0, d + 4.1)), world(boom[1])

    # Bowsprit, jib boom and the little spar below it.
    a, b, c = Vector((9.4, 0, 6.75)), Vector((14.3, 0, 8.35)), Vector((17.1, 0, 9.25))
    spar(ship, a, b, [0.24, 0.23, 0.19], old, 10, 3)
    spar(ship, b - (b - a).normalized() * 1.3 + UP * 0.24, c + UP * 0.24, [0.11, 0.10, 0.05], old, 8)
    ship.beam(b - Vector((0.15, 0, 0.1)), b + Vector((-0.45, 0, -1.55)), 0.09, 0.09, old, Vector((1, 0, 0)))
    pin["sprit"], pin["jib"], pin["striker"] = world(b), world(c + UP * 0.24), world(b + Vector((-0.45, 0, -1.5)))
    pin["stem"] = world((stem_x(4.6) + 0.1, 0, 4.6))
    # The knee under the bowsprit ends in a carved scroll; painted boards run back from it.
    gilt = wood(1.8, 0.6, (0.23, 0.145, 0.060))
    knee = []
    for i in range(7):
        f = i / 6
        z = 4.7 + 2.45 * f
        x0, x1 = stem_x(z) + 0.05, stem_x(z) + 0.22 + 0.62 * f ** 1.6
        knee.append([(x0, -0.09, z + 0.12), (x1, -0.07, z - 0.10 + 0.25 * f), (x1, 0.07, z - 0.10 + 0.25 * f), (x0, 0.09, z + 0.12)])
    ship.loft(knee, wood(0.9))
    edge = [((q[1][0] + q[2][0]) / 2, 0, q[1][2]) for q in knee[:5]]
    r0 = 0.46
    cx, cz = edge[-1][0] + 0.12 + r0, edge[-1][2] + 0.62
    curl = [(cx - r0 * 0.875 ** i * math.cos(0.52 * i), 0, cz + r0 * 0.875 ** i * math.sin(0.52 * i)) for i in range(17)]
    ship.tube(edge + curl, [0.07, 0.09, 0.11, 0.12, 0.125] + [0.125 * 0.935 ** i for i in range(17)], gilt, 6)
    ship.lathe([(0.03, -0.17), (0.09, -0.14), (0.09, 0.14), (0.03, 0.17)], 8, gilt, Matrix.Translation((cx, 0, cz)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    for side in (-1, 1):
        moulding(ship, DECK + 0.9, 8.6, 11.5, side, 0.10, 0.22, gilt, 0.05)
    return pin


def funnel(iron):
    """Tall and thin, buckled two thirds of the way up."""
    x, z = -3.5, deck_z(-3.5) + 1.0
    path = [(x, 0, z), (x - 0.30, 0.0, z + 2.0), (x - 0.62, -0.04, z + 4.0), (x - 0.76, -0.06, z + 4.75), (x - 0.97, -0.12, z + 5.12), (x - 1.36, -0.22, z + 5.42), (x - 2.45, -0.45, z + 6.20), (x - 3.40, -0.66, z + 6.95), (x - 3.55, -0.69, z + 7.07)]
    r, sections = 0.375, []
    flatten = [1, 1, 1, 0.92, 0.46, 0.80, 1, 1, 1]
    for i, p in enumerate(path):
        t = (Vector(path[min(i + 1, 8)]) - Vector(path[max(i - 1, 0)])).normalized()
        across = t.cross(Vector((0, 1, 0))).normalized()
        wide = across.cross(t).normalized()
        k = r * (1.10 if i == 8 else 1.0)
        sections.append([Vector(p) + (across * math.cos(math.tau * s / 20) * flatten[i] + wide * math.sin(math.tau * s / 20) * (1.6 - 0.6 * flatten[i])) * k for s in range(20)])
    rim, below = sections[-1], sections[-2]
    middle = sum(rim, Vector()) / 20
    sections.append([middle.lerp(v, 0.86) for v in rim])
    sections.append([(middle.lerp(v, 0.84)) + (b - v) * 3.2 for v, b in zip(rim, below)])
    soot, base, mouth = rust(1.0, 0.6), world((x, 0, z)), world(path[-1])

    def livery(p, n):
        """Black top, a faded cream band, rust where the paint has gone."""
        h = (p - base).length
        c = soot(p, n)
        worn = smooth(-0.25, 0.25, fbm(p, 1.6))
        if 2.7 < h < 4.1:
            c = mix(c, silted((0.42, 0.37, 0.27), p, n, 0.4), 0.30 + 0.6 * worn)
        elif h > 4.1:
            c = mix(c, (0.022, 0.022, 0.025), 0.75 * worn)
        return mix(c, (0.004, 0.004, 0.005), 1 - smooth(0.0, 0.42, (p - mouth).length)) if n.dot(mouth - base) < 0 and (p - mouth).length < 0.42 else c
    iron.loft(sections, livery)
    iron.lathe([(r * 0.9, -0.1), (r + 0.16, -0.08), (r + 0.13, 0.05), (r + 0.03, 0.16), (r * 0.9, 0.16)], 20, rust(1.0), Matrix.Translation((x, 0, z + 0.05)))
    for i in (0, 1, 2, 6):
        p, q = Vector(path[i]), Vector(path[i + 1])
        iron.lathe([(r * 0.9, -0.05), (r + 0.045, -0.045), (r + 0.045, 0.045), (r * 0.9, 0.05)], 20, rust(1.2), aim(p.lerp(q, 0.4), q))
    return [world(Vector(path[2]) + Vector((0, s * 0.45, 0.1))) for s in (-1, 1)]


def cowl_vent(sc, x, y, turn, colour, height=1.5):
    """Ship's ventilator: a pipe that turns forward and opens into a trumpet."""
    at = Matrix.Translation((x, y, deck_height(x, y))) @ Matrix.Rotation(turn, 4, "Z")
    path = [(0, 0, 0, 0.17, 0), (0, 0, height * 0.72, 0.17, 0), (0.03, 0, height * 0.86, 0.20, 25), (0.14, 0, height, 0.27, 55), (0.30, 0, height + 0.06, 0.36, 80), (0.42, 0, height + 0.06, 0.42, 90), (0.42, 0, height + 0.06, 0.37, 90), (0.16, 0, height + 0.02, 0.20, 80)]
    sections = []
    for px, py, pz, r, bend in path:
        b = math.radians(bend)
        u = Vector((math.cos(b), 0, -math.sin(b)))
        sections.append([Vector((px, py, pz)) + u * r * math.cos(math.tau * k / 12) + Vector((0, r * math.sin(math.tau * k / 12), 0)) for k in range(12)])
    sc.loft(sections, colour, at)


def window(sc, t, side, j, w, h, trim, dark=True):
    """A framed, six-paned window lying on the hull. Returns its matrix: x right, y up, z out."""
    c, n = skin(t, j, side), outward(t, j, side)
    up = (skin(t, j + 0.7, side) - skin(t, j - 0.7, side)).normalized()
    right = up.cross(n).normalized()
    m = Matrix((right, up, n)).transposed().to_4x4()
    m.translation = c + n * 0.02
    if dark:
        sc.box((w, h, 0.05), flat((0.012, 0.017, 0.020)), (0, 0, 0.02), at=m)
    for s in (-1, 1):
        sc.box((0.09, h + 0.18, 0.15), trim, (s * (w / 2 + 0.045), 0, 0.03), at=m)
        sc.box((0.030, h, 0.05), trim, (s * w / 6, 0, 0.045), at=m)
    sc.box((w, 0.09, 0.15), trim, (0, h / 2 + 0.045, 0.03), at=m)
    sc.box((w + 0.24, 0.08, 0.22), trim, (0, -h / 2 - 0.07, 0.05), at=m)
    sc.box((w + 0.22, 0.07, 0.19), trim, (0, h / 2 + 0.12, 0.05), at=m)
    sc.box((w, 0.030, 0.05), trim, (0, h * 0.08, 0.045), at=m)
    return m


def stern_cabin(ship):
    """The windowed stern. Returns the pane that is still lit."""
    j, w, h = DECK + 3.55, 0.60, 0.86
    trim = wood(1.7, 0.7, (0.20, 0.140, 0.075))
    lamp = Vector()

    def lit_trim(p, n):
        c, k = trim(p, n), max(0.0, 1 - (p - lamp).length / 0.75)
        return (*mix(c, WARM, 0.55 * k), 0.42 * k)

    lit = None
    # t runs round the stern: the first two sit flat on the back, the next turns the corner, the rest look out sideways.
    spots = [t_at_arc(0.44, j), t_at_arc(1.36, j), t_at_arc(2.52, j), t_at_arc(4.0, j), t_at_arc(5.1, j)]
    for side in (-1, 1):
        for i, t in enumerate(spots):
            burning = side < 0 and i == 2
            if burning:
                lamp = world(skin(t, j, side) + outward(t, j, side) * 0.05)
            m = window(ship, t, side, j, w, h, lit_trim if burning else trim, not burning)
            lit = m if burning else lit

    nx, ny = 6, 8                                                              # brightest around the flame, amber at the edges
    grid = [((i / nx - 0.5) * w, (k / ny - 0.5) * h, 0.03) for k in range(ny + 1) for i in range(nx + 1)]
    pane = Sculpt(SHIP @ lit)
    flame = SHIP @ lit @ Vector((0.05, -0.12, 0.03))
    pane.add(grid, [(k * (nx + 1) + i, k * (nx + 1) + i + 1, (k + 1) * (nx + 1) + i + 1, (k + 1) * (nx + 1) + i) for k in range(ny) for i in range(nx)],
             lambda p, n: (*mix((1.0, 0.56, 0.17), (0.34, 0.075, 0.010), smooth(0.04, 0.46, (p - flame).length)), 1.0))
    return pane


def t_at_arc(want, j):
    """Hull parameter at a distance along the outline from the middle of the stern."""
    run, last, t = 0.0, skin(0, j), 0.0
    while run < want:
        t += 0.0004
        p = skin(t, j)
        run += (p - last).length
        last = p
    return t


def on_deck(ship, iron):
    rnd = random.Random(7)

    lost = {1.98: (6.0, 7.4), 1.26: (-1.9, -0.7), 2.70: (0.3, 2.2), 0.90: (8.4, 9.6)}          # single planks that rotted through

    def main_holes(y):
        if y > 0.4:
            return [gap for k, gap in lost.items() if abs(k - y) < 0.1]
        reach = 0.5 + 0.62 * min(2.6, 0.4 - y)
        return [(1.5 - reach + rnd.uniform(-0.45, 0.3), 1.7 + reach + rnd.uniform(-0.3, 0.55))]

    decking(ship, DECK, CABIN_X - 0.1, 11.8, deck_height, main_holes, 1, lambda x: -6.5 < x < 11)
    decking(ship, POOP, -12.9, CABIN_X + 0.1, lambda x, y: deck_height(x, y) + 1.97, lambda y: [(-9.6, -8.9)] if abs(y - 1.26) < 0.1 else [(-8.3, -7.3)] if abs(y + 1.98) < 0.1 else [], 2, lambda x: True)
    ship.box((5.0, 4.6, 0.04), flat((0.008, 0.008, 0.008)), (-9.6, 0, deck_z(-9.6) + 1.80))       # darkness below the gaps

    # Front of the stern cabin: upright boards, a door left open, two windows, a ladder up to the wheel.
    w = half_width(CABIN_X, DECK + 3) - 0.03
    count = 16
    for k in range(count):
        y = -w + (k + 0.5) * 2 * w / count
        if k not in (9, 10):
            z0, z1 = deck_height(CABIN_X, y) - 0.05, deck_height(CABIN_X, y) + 1.92
            ship.box((0.09, 2 * w / count - 0.02, z1 - z0), wood(rnd.uniform(0.8, 1.2)), (CABIN_X - 0.02 * (k % 2), y, (z0 + z1) / 2))
    y, z = -w + 10 * 2 * w / count, deck_z(CABIN_X) + 0.1
    ship.box((0.06, 2.1 * w / count * 2, 1.75), flat((0.006, 0.007, 0.008)), (CABIN_X - 0.25, y, z + 0.95))
    ship.box((0.74, 0.06, 1.72), wood(1.25), (CABIN_X + 0.36, y + 0.44, z + 0.93), (0, 0, 0.35))
    for y in (-1.9, 2.1):
        ship.box((0.05, 0.56, 0.62), flat((0.012, 0.017, 0.020)), (CABIN_X + 0.05, y, z + 1.15))
        for dy, dz, a, b in ((0, 0.35, 0.72, 0.08), (0, -0.35, 0.72, 0.08), (0.32, 0, 0.08, 0.62), (-0.32, 0, 0.08, 0.62), (0, 0, 0.03, 0.62), (0, 0.04, 0.56, 0.03)):
            ship.box((0.12, a, b), wood(1.6), (CABIN_X + 0.06, y + dy, z + 1.15 + dz))
    for y in (-0.95, -0.35):
        ship.beam((CABIN_X + 0.95, y, z - 0.1), (CABIN_X + 0.12, y, z + 2.0), 0.06, 0.16, wood(1.3))
    for k in range(6):
        f = (k + 0.7) / 6.4
        ship.box((0.22, 0.56, 0.04), wood(1.5), (CABIN_X + 0.95 - 0.83 * f, -0.65, z - 0.1 + 2.1 * f))

    # Wheel, binnacle, and a stern lantern that went out long ago.
    z = deck_z(-10.2) + 2.03
    hub = Matrix.Translation((-10.2, 0, z + 0.86)) @ Matrix.Rotation(math.pi / 2, 4, "Y") @ Matrix.Rotation(0.3, 4, "Z")
    ship.box((0.34, 0.24, 0.86), wood(1.2), (-10.45, 0, z + 0.43), taper=0.8)
    ship.tube([(0.50 * math.cos(math.tau * k / 20), 0.50 * math.sin(math.tau * k / 20), 0) for k in range(21)], 0.042, wood(1.6), 5, hub)
    ship.lathe([(0.03, -0.24), (0.10, -0.2), (0.10, 0.05), (0.03, 0.08)], 8, rust(), hub)
    for k in range(8):
        a = math.tau * k / 8
        ship.tube([(r * math.cos(a), r * math.sin(a), 0) for r in (0.07, 0.52, 0.60, 0.72)], [0.024, 0.022, 0.032, 0.020], wood(1.5), 4, hub)
    ship.lathe([(0.16, 0), (0.17, 0.05), (0.12, 0.12), (0.12, 0.7), (0.17, 0.76), (0.17, 0.86), (0.13, 0.98), (0.03, 1.04)], 10, copper(1.1), Matrix.Translation((-9.55, 0, z)))
    post = Matrix.Translation((-12.0, 0, deck_z(-12) + 2.05))
    ship.lathe([(0.05, 0), (0.045, 1.15), (0.12, 1.19), (0.14, 1.22), (0.17, 1.55), (0.20, 1.57), (0.09, 1.71), (0.04, 1.74), (0.02, 1.86)], 6, copper(0.9), post)

    # Casing under the funnel with its skylight, and the house between the masts.
    z = deck_z(-3.6)
    ship.box((3.0, 1.9, 1.05), rust(1.0), (-3.6, 0, z + 0.55))
    ship.box((3.16, 2.06, 0.09), rust(1.2), (-3.6, 0, z + 1.12))
    for s in (-1, 1):
        ship.box((0.95, 0.74, 0.07), rust(1.1), (-4.52, s * 0.34, z + 1.38), (s * -0.62, 0, 0))
        for k in range(3):
            ship.box((0.21, 0.52, 0.02), flat((0.02, 0.03, 0.034)), (-4.52 + 0.29 * (k - 1), s * 0.365, z + 1.42), (s * -0.62, 0, 0))
    house = Matrix.Translation((4.15, 0.55, deck_z(4.15) + 0.08)) @ Euler((0.05, 0.0, 0.05)).to_matrix().to_4x4()
    for k in range(9):
        for s in (-1, 1):
            if not (s < 0 and k in (4, 5)):
                ship.box((0.27, 0.07, 1.72), wood(rnd.uniform(0.85, 1.25), 1, (0.25, 0.215, 0.17)), (-1.12 + 0.28 * k, s * 1.05, 0.86), at=house)
    for k in range(7):
        for s in (-1, 1):
            ship.box((0.07, 0.28, 1.72), wood(rnd.uniform(0.85, 1.25), 1, (0.25, 0.215, 0.17)), (s * 1.27, -0.87 + 0.29 * k, 0.86), at=house)
    ship.box((2.3, 1.95, 0.06), flat((0.012, 0.012, 0.012)), (0, 0, 0.05), at=house)
    for k in range(8):
        if k != 2:
            ship.box((2.86 if k != 1 else 1.7, 0.29, 0.06), wood(rnd.uniform(0.9, 1.4)), (0 if k != 1 else 0.5, -1.08 + 0.31 * k, 1.78 + 0.05 * math.sin(math.pi * k / 7)), at=house)
    for x in (-0.72, 0.85):
        ship.box((0.36, 0.05, 0.42), flat((0.012, 0.017, 0.020)), (x, -1.09, 1.12), at=house)
        ship.box((0.46, 0.08, 0.05), wood(1.6), (x, -1.10, 0.88), at=house)
        ship.box((0.46, 0.08, 0.05), wood(1.6), (x, -1.10, 1.36), at=house)

    cowl_vent(ship, -1.6, 1.35, 0.3, rust(1.15), 1.5)
    cowl_vent(ship, -5.6, 1.2, -0.5, rust(1.0), 1.35)
    cowl_vent(ship, -5.75, -1.3, 0.9, rust(1.25), 1.25)

    # Windlass for the anchor.
    z = deck_z(9.0) + 0.1
    ship.lathe([(0.10, -1.0), (0.24, -0.98), (0.24, -0.80), (0.15, -0.76), (0.15, -0.5), (0.27, -0.45), (0.21, 0), (0.27, 0.45), (0.15, 0.5), (0.15, 0.76), (0.24, 0.80), (0.24, 0.98), (0.10, 1.0)], 10, rust(1.1),
               Matrix.Translation((9.0, 0, z + 0.5)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    for y in (-0.62, 0.62):
        ship.box((0.34, 0.16, 0.95), wood(1.1), (9.0, y, z + 0.42))

    # Railing round the stern deck; part of it has gone over the side.
    for side in (-1, 1):
        gone = (-10.6, -9.2) if side < 0 else (-8.9, -8.3)
        for lo, hi in cut(-12.9, CABIN_X, [gone]):
            t0, t1 = t_at(lo, POOP), t_at(hi, POOP)
            ts = [t0] + [t for t in COLUMNS if t0 + 0.004 < t < t1 - 0.004] + [t1]
            feet = [skin(t, POOP, side) - outward(t, POOP, side) * 0.04 for t in ts]
            for h, r in ((0.88, 0.042), (0.48, 0.022)):
                ship.tube([p + UP * h for p in feet], r, rust(1.2), 5)
            for p in feet[1::1]:
                ship.tube([p, p + UP * 0.88], 0.024, rust(1.1), 4)

    # Two empty davits. Somebody got away.
    falls = []
    for x in (-5.3, -2.7):
        z = deck_z(x)
        w = half_width(x, RAIL)
        ship.tube([(x, -w + 0.22, z + 0.1), (x, -w + 0.20, z + 1.7), (x, -w + 0.05, z + 2.35), (x, -w - 0.38, z + 2.75), (x, -w - 0.95, z + 2.72), (x, -w - 1.2, z + 2.55)], [0.075, 0.075, 0.07, 0.065, 0.055, 0.045], rust(1.1), 7)
        falls.append(world((x, -w - 1.17, z + 2.52)))
    return falls


# ---------------------------------------------------------------- lines, chain, debris

def rope(sc, a, b, sag=0.0, r=0.03, colour=None, steps=8):
    a, b = Vector(a), Vector(b)
    sc.tube([a.lerp(b, i / steps) - UP * sag * 4 * (i / steps) * (1 - i / steps) for i in range(steps + 1)], r, colour or wood(0.9, 0.5), 4)


def rigging(lines, pin, stays, falls):
    rnd = random.Random(13)
    hemp = wood(1.0, 0.5, (0.21, 0.18, 0.13))
    top = pin["fore_top"]
    for side in (-1, 1):
        feet = []
        for x in (6.55, 5.75, 5.0) if side > 0 else (6.7, 6.2, 5.6):
            feet.append(world(skin(t_at(x, RAIL), RAIL, side) + Vector((0, side * 0.12, 0.05))))
        for f in feet:
            rope(lines, f, top, 0.10, 0.032, hemp, 5)
        for k in range(1, 12):
            f = k / 14
            if rnd.random() < 0.82:
                a, b = (p.lerp(top, f) - UP * 0.4 * f * (1 - f) for p in (feet[0], feet[2]))
                rope(lines, a, b, rnd.uniform(0.02, 0.09), 0.018, hemp, 3)
        rope(lines, world(FORE + Vector((0, side * 0.92, deck_z(FORE.x) + 5.95))), pin["fore_mid"], 0.06, 0.026, hemp, 4)
    rope(lines, pin["sprit"], top, 0.35, 0.036, hemp)
    rope(lines, pin["jib"], pin["fore_mid"], 0.75, 0.030, hemp, 10)
    rope(lines, pin["jib"], pin["striker"], 0.0, 0.026, hemp, 3)
    rope(lines, pin["striker"], pin["stem"], 0.12, 0.030, hemp, 5)
    for key in ("course", "topsail"):
        for side in ("_port", "_star"):
            rope(lines, pin[key + side], pin["fore_top"] if key == "course" else pin["fore_mid"], 0.10, 0.022, hemp, 5)
    # Parted lines hang straight down, whatever the ship does.
    for p, length, drift in ((pin["course_star"], 4.6, 0.3), (pin["course_port"], 3.2, -0.2), (pin["topsail_star"], 3.8, 0.35), (pin["gallant_port"], 4.4, -0.3), (pin["fore_head"], 3.1, -0.5),
                             (pin["jib"], 3.6, 0.2), (pin["mizzen"], 2.6, 0.25), (pin["boom"], 0.6, 0.05), (stays[0], 2.7, 0.25), (falls[0], 2.9, 0.1), (falls[1], 1.9, -0.1)):
        lines.tube([p + Vector((drift * (f + 0.55 * math.sin(4.2 * f + length)) - drift * 0.55 * math.sin(length), 0.10 * math.sin(3 * f + length) - 0.10 * math.sin(length), -length * f)) for f in (0, 0.17, 0.33, 0.5, 0.67, 0.84, 1)],
                   [0.028, 0.026, 0.026, 0.026, 0.024, 0.024, 0.034], hemp, 4)
    for p, length in ((falls[0], 2.9), (falls[1], 1.9)):
        lines.box((0.13, 0.20, 0.30), hemp, p + Vector((0.08 if length > 2 else -0.08, 0, -length - 0.1)))
    rope(lines, stays[1], world((-1.6, 3.0, deck_z(-1.6) + 1.0)), 0.5, 0.026, hemp)
    rope(lines, pin["mizzen"], world((-7.4, 2.9, deck_z(-7.4) + 2.1)), 0.25, 0.028, hemp)
    rope(lines, pin["mizzen"], pin["boom"], 0.5, 0.024, hemp)
    rope(lines, pin["fallen"], world((3.0, 2.7, deck_z(3) + 0.9)), 0.8, 0.028, hemp)


def chain(sc, path, colour, size=0.42):
    """Alternating oval links along a polyline."""
    path = [Vector(p) for p in path]
    pitch, left, k = size * 0.66, 0.0, 0
    for a, b in zip(path, path[1:]):
        length, d = (b - a).length, (b - a).normalized()
        s = left
        while s < length:
            at = aim(a + d * s, a + d * (s + 1)) @ Matrix.Rotation(math.pi / 2 * (k % 2) + 0.3, 4, "Z")
            oval = [(size * 0.30 * math.cos(math.tau * i / 8), 0, size * 0.5 * math.sin(math.tau * i / 8)) for i in range(8)]
            ring = [Vector(p) for p in oval]
            verts, faces = [], []
            for i, p in enumerate(ring):
                o = p.normalized()
                verts += [p + (o * math.cos(q) + Vector((0, 1, 0)) * math.sin(q)) * size * 0.105 for q in (0, 1.571, 3.142, 4.712)]
                n = (i + 1) % 8
                faces += [(i * 4 + q, i * 4 + (q + 1) % 4, n * 4 + (q + 1) % 4, n * 4 + q) for q in range(4)]
            sc.add(verts, faces, colour, at)
            s += pitch
            k += 1
        left = s - length


def ground_tackle(debris):
    """Admiralty anchor, one fluke dug in, its chain running back up to the hawse hole."""
    iron = rust(1.15, 0.8)
    at = Matrix.Translation((10.9, -6.0, 0.55)) @ Matrix.Rotation(0.75, 4, "Z") @ Matrix.Rotation(math.radians(-11), 4, "Y")
    debris.loft([[(x, -w, -h), (x, w, -h), (x, w, h), (x, -w, h)] for x, w, h in ((-1.35, 0.10, 0.12), (0.9, 0.075, 0.085), (1.35, 0.08, 0.08))], iron, at)
    arms = [(-1.42 + 0.95 * (1 - math.cos(a)), 0, 1.12 * math.sin(a)) for a in (-1.12, -0.8, -0.4, 0, 0.4, 0.8, 1.12)]
    debris.tube(arms, [0.045, 0.085, 0.11, 0.14, 0.11, 0.085, 0.045], iron, 6, at)
    for s in (-1, 1):
        palm = at @ Matrix.Translation((-1.42 + 0.95 * (1 - math.cos(0.92)) + 0.07, 0, s * 1.12 * math.sin(0.92))) @ Matrix.Rotation(-s * 0.75, 4, "Y")
        debris.loft([[(0.03 + x, -y, z * s) for x, y, z in ((0, 0.27, -0.24), (0, -0.27, -0.24), (0, 0, 0.36))], [(0.09, y, z * s) for y, z in ((-0.27, -0.24), (0.27, -0.24), (0, 0.36))]], iron, palm)
    debris.tube([(1.12, y, 0) for y in (-1.15, -0.6, 0, 0.6, 1.15)], [0.05, 0.075, 0.09, 0.075, 0.05], iron, 7, at)
    for y in (-1.18, 1.18):
        debris.lathe([(0.03, -0.09), (0.09, -0.05), (0.09, 0.05), (0.03, 0.09)], 7, iron, at @ Matrix.Translation((1.12, y, 0)))
    ring = at @ Vector((1.52, 0, 0))
    debris.tube([ring + at.to_3x3() @ Vector((0.17 * math.cos(math.tau * k / 10), 0, 0.17 * math.sin(math.tau * k / 10))) for k in range(11)], 0.035, iron, 5)

    t = t_at(10.9, DECK - 0.6)
    n = outward(t, DECK - 0.6, -1)
    hawse = world(skin(t, DECK - 0.6, -1) + n * 0.12)
    debris.lathe([(0.10, -0.1), (0.26, -0.08), (0.27, 0.06), (0.18, 0.09), (0.15, 0.0), (0.05, -0.02)], 12, rust(1.2), aim(hawse, hawse + SHIP.to_3x3() @ n))
    drop = Vector((hawse.x + 0.25, hawse.y - 0.75, 0.09))
    hang = [hawse.lerp(drop, f) - UP * 0.9 * f * (1 - f) + Vector((0, -0.25 * math.sin(math.pi * f), 0)) for f in (0, 0.25, 0.5, 0.75, 1)]
    chain(debris, hang + [drop + Vector((0.8, -0.8, 0)), drop + Vector((0.4, -1.7, 0.02)), drop.lerp(ring, 0.75) + Vector((0.5, 0.2, -0.05)), ring], iron)
    return hawse


def scattered(debris):
    rnd = random.Random(23)
    staves = [(0.20, 0), (0.24, 0.03), (0.25, 0.10), (0.30, 0.28), (0.315, 0.42), (0.30, 0.56), (0.25, 0.74), (0.24, 0.81), (0.20, 0.84)]
    for x, y, turn, tip, z in ((1.6, -5.3, 0.4, 1.45, 0.24), (2.5, -6.1, 1.9, 1.62, 0.20), (0.2, -5.9, 2.6, 0.22, -0.05), (3.4, -7.6, 0.9, 1.5, 0.12)):
        at = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tip, 4, "X")
        debris.lathe(staves, 10, wood(rnd.uniform(0.9, 1.3)), at)
        for h in (0.15, 0.69):
            debris.lathe([(0.2, h - 0.03), (0.283, h - 0.028), (0.283, h + 0.028), (0.2, h + 0.03)], 10, rust(1.2), at)
    for _ in range(15):                                                        # sprung planks and a few ribs
        x, y = rnd.uniform(-7.5, 7.5), rnd.uniform(-9.5, -4.6)
        debris.box((rnd.uniform(1.0, 3.0), rnd.uniform(0.2, 0.32), 0.08), wood(rnd.uniform(0.8, 1.4)), (x, y, rnd.uniform(0.0, 0.12)), (rnd.uniform(-0.1, 0.1), rnd.uniform(-0.12, 0.12), rnd.uniform(0, 3.1)))
    for x, y, turn in ((-3.6, -6.4, 0.5), (4.6, -5.9, 2.4), (-0.9, -7.6, 1.3)):
        arc = [Vector((x, y, -0.25)) + Matrix.Rotation(turn, 3, "Z") @ Vector((1.5 * math.cos(a), 0, 1.0 * math.sin(a))) for a in (0.1, 0.6, 1.1, 1.6, 2.1, 2.5)]
        debris.tube(arc, 0.085, rust(1.1), 4)
    # A sea chest that slid out, lid thrown back.
    at = Matrix.Translation((-1.5, -5.7, 0.17)) @ Euler((0.10, -0.08, 0.35)).to_matrix().to_4x4()
    debris.box((0.95, 0.5, 0.42), wood(1.15), at=at)
    debris.box((0.83, 0.38, 0.03), flat((0.03, 0.026, 0.02)), (0, 0, 0.215), at=at)
    debris.box((0.97, 0.07, 0.48), wood(1.3), (0, 0.36, 0.40), (-0.45, 0, 0), at=at)
    for x in (-0.3, 0.3):
        debris.box((0.05, 0.53, 0.45), rust(1.2), (x, 0, 0), at=at)


# ---------------------------------------------------------------- growth

def lie(p, up, turn=0.0):
    q = Vector(up).normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
    return Matrix.Translation(Vector(p)) @ q @ Matrix.Rotation(turn, 4, "Z")


def rusticle(sc, p, length, r, rnd):
    """Iron bleeding out of the hull: a knobbly icicle, dark at the root, ochre at the tip."""
    p, tone = Vector(p), rnd.uniform(0.8, 1.25)
    path, wander = [], Vector()
    for f in (-0.08, 0.16, 0.42, 0.72, 1):
        wander += Vector((rnd.uniform(-0.035, 0.035), rnd.uniform(-0.035, 0.035), 0)) * min(1, length)
        path.append(p + wander - UP * length * f)
    low, high = p.z - length, p.z
    colour = lambda q, n: tuple(v * tone for v in mix((0.34, 0.150, 0.045), (0.105, 0.036, 0.017), smooth(low, high - 0.25 * length, q.z + 0.12 * length * fbm(q, 5))))
    sc.tube(path, [r, r * rnd.uniform(0.7, 1.5), r * rnd.uniform(0.45, 1.0), r * rnd.uniform(0.3, 0.65), r * 0.10], colour, 4)


def anemone(sc, p, up, size, rnd, body, crown, glow=0.0):
    """Plumose anemone: a stout column under a ruffled head."""
    at = lie(p, up, rnd.uniform(0, 6))
    h, sides, phase = size * rnd.uniform(1.0, 1.8), 10, rnd.uniform(0, 6)
    profile = [(0.66, -0.05), (0.54, 0.22), (0.62, 0.52), (0.92, 0.70), (0.80, 0.92), (0.30, 0.98)]
    sections = []
    for i, (r, z) in enumerate(profile):
        frill = 0.20 if i > 2 else 0.03
        ring = [(size * r * (1 + frill * (-1) ** (k + i) + 0.06 * math.sin(k * 2.4 + phase)), z + 0.4 * frill * math.cos(k * 1.9 + phase)) for k in range(sides)]
        sections.append([(q * math.cos(math.tau * k / sides), q * math.sin(math.tau * k / sides), h * t) for k, (q, t) in enumerate(ring)])
    axis = Vector(up).normalized()
    foot = Vector(p).dot(axis)
    sc.loft(sections, tipped(body, crown, foot + 0.35 * h, foot + 0.85 * h, glow, axis), at)


def crust(sc, p, up, size, rnd, colour):
    """A low knob of cup corals, oysters, tube worms: whatever breaks up a straight edge."""
    ragged = [rnd.uniform(0.7, 1.3) for _ in range(5)]
    sc.loft([[(size * r * q * math.cos(math.tau * k / 5), size * r * q * math.sin(math.tau * k / 5), size * z) for k, q in enumerate(ragged)] for r, z in ((1.0, -0.15), (0.92, 0.20), (0.40, 0.48))],
            tipped(tuple(v * 0.45 for v in colour), colour, Vector(p).dot(Vector(up).normalized()), Vector(p).dot(Vector(up).normalized()) + size * 0.4, 0, Vector(up).normalized()), lie(p, up, rnd.uniform(0, 6)))


def beads(sc, points, rnd, colour, glow, size=0.036):
    """Tiny lit polyps, scattered in drifts so that they trace the ship when the beam has passed."""
    for p in points:
        if noise.noise(p * 0.7 + Vector((5, 1, 9))) > -0.08:
            r = size * rnd.uniform(0.6, 1.4)
            p = p + Vector((rnd.uniform(-0.12, 0.12), rnd.uniform(-0.12, 0.05), rnd.uniform(-0.03, 0.08)))
            around = [p + Vector((r * math.cos(a), r * math.sin(a), 0)) for a in (0, 1.571, 3.142, 4.712)]
            sc.add(around + [p + UP * r, p - UP * r], [(k, (k + 1) % 4, e) for k in range(4) for e in (4, 5)], flat(mix(colour, (0.8, 1.0, 0.95), rnd.uniform(0, 0.3)), glow * rnd.uniform(0.5, 1)))


def fan(sc, p, up, size, rnd, root, tip, glow=0.0):
    """Branching soft coral, spread roughly in one plane across the current."""
    axis = Vector(up).normalized()
    plane = axis.cross(Vector((math.cos(q := rnd.uniform(0, 6.3)), math.sin(q), 0.1))).normalized()
    foot = Vector(p).dot(axis)
    colour = tipped(root, tip, foot + size * 0.25, foot + size * 1.0, glow, axis)

    def grow(a, d, length, r, depth):
        b = a + d * length
        if depth > 1:
            sc.tube([a, a.lerp(b, 0.5) + plane * rnd.uniform(-0.09, 0.09) * length, b], [r, r * 0.8, r * 0.72], colour, 3)
        else:
            sc.tube([a, b], [r, r * (0.72 if depth else 0.45)], colour, 3)
        if depth:
            for s in (-1, 1):
                turn = s * rnd.uniform(0.28, 0.62)
                grow(b, (d + plane * turn + axis.cross(plane) * rnd.uniform(-0.18, 0.18)).normalized(), length * rnd.uniform(0.66, 0.86), r * 0.72, depth - 1)
    grow(Vector(p) - axis * 0.05, axis, size * 0.34, size * 0.045, 3)


def sponge(sc, p, up, size, rnd, colour_low, colour_high):
    """A clump of chimney sponges."""
    axis = Vector(up).normalized()
    for k in range(rnd.randint(2, 4)):
        a, h, r = rnd.uniform(0, 6.3), size * rnd.uniform(0.5, 1.1), size * rnd.uniform(0.14, 0.20)
        base = Vector(p) + (Matrix.Rotation(a, 3, "Z") @ Vector((size * 0.22 * (k > 0), 0, -0.04)))
        lean = (axis + Vector((math.cos(a), math.sin(a), 0)) * 0.22 * (k > 0)).normalized()
        foot = base.dot(axis)
        sc.lathe([(r * 0.7, 0), (r * 0.95, h * 0.35), (r * 1.15, h * 0.75), (r * 1.05, h), (r * 0.72, h * 1.01), (r * 0.5, h * 0.72)], 7, tipped(colour_low, colour_high, foot, foot + h, 0, axis), lie(base, lean))


def whip(sc, p, up, size, rnd, root, tip, glow):
    """Bamboo coral: one long curl, which shines when disturbed."""
    axis, a = Vector(up).normalized(), rnd.uniform(0, 6.3)
    drift = Vector((math.cos(a), math.sin(a), 0))
    foot = Vector(p).dot(axis)
    path = [Vector(p) + axis * size * f + drift * size * 0.38 * f * f * math.cos(f * 2.2) for f in (-0.03, 0.2, 0.4, 0.6, 0.8, 0.93, 1.0)]
    sc.tube(path, [0.022 * size ** 0.5, 0.019 * size ** 0.5, 0.017 * size ** 0.5, 0.015 * size ** 0.5, 0.015 * size ** 0.5, 0.020 * size ** 0.5, 0.006], tipped(root, tip, foot + size * 0.3, foot + size * 0.95, glow, axis), 4)


CYAN, FAINT_GREEN = (0.16, 0.78, 0.86), (0.36, 0.80, 0.42)


def growth(sc, drips, pin, hawse):
    rnd = random.Random(1897)
    pale, rose, amber, white = (0.52, 0.47, 0.40), (0.50, 0.20, 0.17), (0.50, 0.27, 0.08), (0.66, 0.64, 0.58)
    crusts = ((0.36, 0.30, 0.22), (0.33, 0.17, 0.13), (0.44, 0.40, 0.32), (0.22, 0.24, 0.16), (0.40, 0.27, 0.12))
    fallen = world((-2.0, 3.0, deck_z(-2) + 1.32)), Vector((5.6, -9.3, 0.12))
    out_of = lambda x, j, side: SHIP.to_3x3() @ outward(t_at(x, j), j, side)

    def settle(p, up, size, kind=None):
        kind = kind or rnd.choices(("anemone", "fan", "sponge", "whip"), (3.4, 5, 1.4, 2.6))[0]
        if kind == "anemone":                                                  # they grow in families of one colour
            crown, body = rnd.choice((white, white, pale, amber)), (0.30, 0.20, 0.13)
            for k in range(rnd.randint(1, 3)):
                off = Vector((rnd.uniform(-1, 1), rnd.uniform(-0.35, 0.35), -0.04)) * size * 0.5 * (k > 0)
                anemone(sc, p + off, up + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0)), size * rnd.uniform(0.15, 0.27) * (1 if k else 1.25), rnd, body, crown)
        elif kind == "fan":
            colour, glow = rnd.choice(((rose, 0), (amber, 0), (pale, 0), (CYAN, 0.55), (FAINT_GREEN, 0.35)))
            fan(sc, p, up, size * 1.25, rnd, tuple(v * 0.35 for v in colour) if glow else tuple(v * 0.55 for v in colour), colour, glow)
        elif kind == "sponge":
            sponge(sc, p, up, size * 0.95, rnd, (0.13, 0.11, 0.05), rnd.choice(((0.40, 0.33, 0.12), (0.42, 0.40, 0.33))))
        else:
            colour = rnd.choice((CYAN, CYAN, FAINT_GREEN))
            for k in range(rnd.randint(1, 3)):
                whip(sc, p + Vector((0.12 * k, 0.05 * k, 0)), up, size * rnd.uniform(1.0, 2.0), rnd, tuple(v * 0.18 for v in colour), colour, 0.8)

    def along(side, j, x0, x1, count, size, lift):
        """Colonies gather in clumps along an edge."""
        centres = [rnd.uniform(x0, x1) for _ in range(max(1, count // 4))]
        for k in range(count):
            x = min(x1, max(x0, rnd.gauss(centres[k % len(centres)], 0.6)))
            p = world(skin(t_at(x, j), j, side) + UP * lift)
            settle(p, UP * 0.8 + out_of(x, j, side) * 0.35 + Vector((rnd.uniform(-0.25, 0.25), rnd.uniform(-0.25, 0.25), 0)), size * rnd.uniform(0.55, 1.25))
            for _ in range(2):
                q = min(x1, max(x0, x + rnd.gauss(0, 0.35)))
                crust(sc, world(skin(t_at(q, j), j, side) + UP * lift), UP + out_of(q, j, side) * rnd.uniform(0, 0.8), rnd.uniform(0.07, 0.17), rnd, rnd.choice(crusts))

    along(-1, RAIL, -6.6, -2.2, 7, 0.62, 0.08)
    along(-1, RAIL, 6.6, 11.4, 8, 0.66, 0.08)
    along(1, RAIL, -6.6, 11.4, 8, 0.75, 0.08)
    along(-1, POOP, -11.6, -7.1, 6, 0.60, 0.10)
    along(1, POOP, -12.0, -7.1, 4, 0.60, 0.10)
    along(-1, DECK - 0.4, -4.4, -1.0, 3, 0.42, 0.12)
    along(-1, DECK - 0.4, 6.0, 10.6, 4, 0.42, 0.12)
    for _ in range(38):                                                        # knobs all over the side that faces the current
        x, j = rnd.choice((rnd.uniform(-11, -7.4), rnd.uniform(-4, -2), rnd.uniform(6.0, 7.2), rnd.uniform(10.2, 11.2))), rnd.uniform(11.5, RAIL)
        crust(sc, world(skin(t_at(x, j), j, -1)), out_of(x, j, -1), rnd.uniform(0.06, 0.17), rnd, rnd.choice(crusts))
    for x, y, h, size in ((5.0, 0.9, 1.92, 0.8), (3.3, 1.2, 1.92, 0.6), (-2.5, 0.75, 1.2, 0.65), (-2.4, -0.7, 1.2, 0.7), (8.2, -1.6, 0.1, 0.7), (7.7, 1.7, 0.1, 0.6), (-0.6, 1.9, 0.1, 0.8), (-6.3, -2.1, 0.1, 0.6)):
        settle(world((x, y, deck_height(x, y) + h)), UP, size)
    top = world(FORE + Vector((0.3, -0.75, deck_z(FORE.x) + 6.02)))
    settle(top, UP, 0.75, "anemone"); settle(top + Vector((-0.5, 0.4, 0.12)), UP, 0.8, "fan")
    for key, f, size in (("course", 0.12, 0.6), ("course", 0.30, 0.5), ("course", 0.86, 0.65), ("topsail", 0.2, 0.5), ("topsail", 0.75, 0.55)):
        p = pin[key + "_port"].lerp(pin[key + "_star"], f)
        settle(p + UP * 0.1, UP, size, rnd.choice(("fan", "anemone")))
    for f in (0.2, 0.55, 0.62, 0.9):
        settle(fallen[0].lerp(fallen[1], f) + UP * 0.2, UP, 0.62)
    for _ in range(18):
        f = rnd.uniform(0.1, 0.98)
        crust(sc, fallen[0].lerp(fallen[1], f) + UP * (0.24 - 0.08 * f), UP + Vector((rnd.uniform(-0.5, 0.5), -0.5, 0)), rnd.uniform(0.07, 0.16), rnd, rnd.choice(crusts))
    for _ in range(12):
        p = FORE + UP * (deck_z(FORE.x) + rnd.uniform(0.2, 5.5))
        side = Vector((rnd.uniform(-1, 1), -1, 0)).normalized()
        crust(sc, world(p + side * 0.26), SHIP.to_3x3() @ side, rnd.uniform(0.07, 0.14), rnd, rnd.choice(crusts))
    settle(pin["sprit"] + Vector((-0.6, 0, 0.15)), UP, 0.6, "fan")
    settle(world((-1.2, -0.3, 3.7)), UP, 0.55, "anemone"); settle(world((-2.2, -0.2, 3.72)), UP, 0.6, "sponge")
    for x, y, kind in ((0.2, 1.4, "whip"), (1.7, 1.9, "fan"), (3.1, 1.5, "whip"), (4.4, 1.2, "whip")):       # cold lights in the hold, behind the ribs
        colour = CYAN if x < 3 else FAINT_GREEN
        if kind == "fan":
            fan(sc, world((x, y, 2.9)), UP, 0.9, rnd, tuple(v * 0.3 for v in colour), colour, 0.8)
        else:
            whip(sc, world((x, y, 2.9)), UP, 1.3, rnd, tuple(v * 0.2 for v in colour), colour, 1.0)
            whip(sc, world((x + 0.2, y - 0.2, 2.9)), UP, 0.9, rnd, tuple(v * 0.2 for v in colour), colour, 1.0)
    for x, y in ((3.0, -6.6), (-2.6, -6.0), (6.6, -5.4), (-5.0, -5.2), (9.4, -4.4), (12.0, -5.4), (4.4, -8.4), (-8.6, -4.7)):
        settle(Vector((x, y, 0.02)), UP, rnd.uniform(0.6, 1.0))

    on_skin = lambda side, j, x0, x1, count: [world(skin(t_at(x, j), j, side) + UP * 0.12) for x in (rnd.uniform(x0, x1) for _ in range(count))]
    on_line = lambda a, b, count: [a.lerp(b, rnd.random()) + UP * 0.1 for _ in range(count)]
    beads(sc, on_skin(-1, RAIL, -6.8, -2.0, 16) + on_skin(-1, RAIL, 6.4, 11.6, 22) + on_skin(-1, POOP, -12.2, -7.1, 20), rnd, CYAN, 0.9)
    beads(sc, on_skin(1, RAIL, -6.8, 11.6, 26) + on_skin(-1, DECK - 0.3, -11, 10, 30), rnd, FAINT_GREEN, 0.6)
    beads(sc, on_line(pin["course_port"], pin["course_star"], 14) + on_line(pin["topsail_port"], pin["topsail_star"], 8) + on_line(*fallen, 16) + on_line(pin["sprit"], pin["jib"], 5), rnd, CYAN, 0.8)

    def icicles(points, longest, r):
        """A ragged fringe: long ones in the middle of each clump, short ones between."""
        for i, p in enumerate(points):
            k = 0.5 + 0.62 * noise.noise(Vector((p.x * 1.1, p.y * 1.1, 3.7)))
            if k < 0.34 and longest > 1:
                continue
            size = rnd.choice((0.35, 0.5, 0.8, 1.3))
            rusticle(drips, p + Vector((rnd.uniform(-0.05, 0.05), rnd.uniform(-0.05, 0.02), 0)), longest * (0.10 + k * k) * size, r * (0.7 + 0.6 * size), rnd)

    def edge(j, x0, x1, step, out, drop=0.0):
        n = int((x1 - x0) / step)
        ts = [t_at(x0 + (x1 - x0) * (i + rnd.uniform(-0.3, 0.3)) / n, j) for i in range(n + 1)]
        return [world(skin(t, j, -1) + outward(t, j, -1) * out - UP * drop) for t in ts]

    icicles(edge(DECK - 0.4, -11.4, -1.4, 0.16, 0.10, 0.10), 1.5, 0.050)
    icicles(edge(DECK - 0.4, 5.4, 11.6, 0.16, 0.10, 0.10), 1.7, 0.052)
    icicles(edge(RAIL, -6.6, -2.2, 0.22, 0.10), 0.6, 0.036)
    icicles(edge(RAIL, 6.6, 11.6, 0.22, 0.10), 0.7, 0.038)
    icicles(edge(POOP, -11.6, -7.2, 0.24, 0.12), 0.34, 0.032)
    icicles([hawse + Vector((rnd.uniform(-0.2, 0.2), -0.05, -0.2)) for _ in range(5)], 1.6, 0.06)
    icicles([pin["sprit"] + Vector((-0.28 * k, 0, -0.18 - 0.09 * k)) for k in range(9)], 0.7, 0.036)
    for x in (-1.05, -0.35, 0.3, 1.2, 2.2, 3.2, 4.2):                           # from the deck edge over the gap
        icicles([world((x, y, deck_height(x, y) - 0.33)) for y in (-1.2, -1.7, -2.3)], 0.8, 0.042)


def silt():
    """Drifts banked up against the hull. They dive under the bed at their edges."""
    nx, ny, x0, x1, y0, y1 = 44, 26, -17.5, 14.5, -8.5, 7.5

    def height(x, y):
        s = max(-1, min(1, (x + 2.6) / 11.5))
        half = 2.9 * (1 - abs(s) ** 2.4)
        away = math.hypot(max(0, abs(y + 0.35) - half), 1.5 * max(0, abs(x + 2.6) - 11.0))
        p = Vector((x, y, 0))
        bank = (0.50 + 0.38 * noise.noise(p * 0.35)) * math.exp(-(away / 1.25) ** 2)
        if -2 < x < 5.5 and y < 0:
            bank *= 0.55
        bank *= 1 + 0.75 * smooth(4.0, 8.0, x)                                  # she carries her bow a little high
        return bank + 0.05 * noise.noise(p * 1.1) - 0.13 - 0.10 * smooth(1.5, 4, away)
    sc, index, verts, faces, rim = Sculpt(), {}, [], [], set()
    hs = {(i, k): height(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * k / ny) for i in range(nx + 1) for k in range(ny + 1)}

    def v(i, k):
        if (i, k) not in index:
            index[i, k] = len(verts)
            verts.append((x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * k / ny, hs[i, k]))
        return index[i, k]
    for i in range(nx):
        for k in range(ny):
            if max(hs[a, b] for a in (i, i + 1) for b in (k, k + 1)) > -0.02:
                faces.append((v(i, k), v(i + 1, k), v(i + 1, k + 1), v(i, k + 1)))
            else:
                rim.update(((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)))
    for key in rim & index.keys():                                             # the outline is well below the bed, whatever its shape
        verts[index[key]] = (*verts[index[key]][:2], BURIED)
    sc.add(verts, faces, lambda p, n: tuple(c * (0.62 + 0.2 * fbm(p, 0.7)) for c in SILT))
    return sc.build("wreck_silt", 180, closed=False)


def drifted_silt(ship):
    """Ooze gathered against the low side of the deck."""
    for j, level, spans in ((DECK, 0.0, ((-6.8, -2.3), (5.9, 10.9))), (POOP, 1.97, ((-11.2, -8.6),))):
        for x0, x1 in spans:
            sections, count = [], 9
            for i in range(count + 1):
                x = x0 + (x1 - x0) * i / count
                k = math.sin(math.pi * (i + 0.15) / (count + 0.3)) ** 0.6 * (0.75 + 0.5 * noise.noise(Vector((x * 0.9, j, 0))))
                y = -half_width(x, j) + (0.16 if j == DECK else 0.25)
                z = deck_height(x, y) + level
                sections.append([(x, y, z - 0.05), (x, y + 1.35 * k + 0.05, z + 0.02), (x, y + 0.72 * k + 0.03, z + 0.17 * k), (x, y, z + (0.46 if j == DECK else 0.10) * k)])
            ship.loft(sections, lambda p, n: tuple(c * (0.85 + 0.25 * fbm(p, 1.2)) for c in SILT))


def build():
    noise.seed_set(1897)         # noise_vector() is seeded by the clock otherwise
    ship, iron, loose, lines, soft, drips = Sculpt(SHIP), Sculpt(SHIP), Sculpt(), Sculpt(), Sculpt(), Sculpt()
    hull(ship)
    frames(iron)
    pin = masts(ship, loose)
    stays = funnel(iron)
    falls = on_deck(ship, iron)
    drifted_silt(ship)
    pane = stern_cabin(ship)
    rigging(lines, pin, stays, falls)
    hawse = ground_tackle(loose)
    scattered(loose)
    growth(soft, drips, pin, hawse)
    obs = [ship.build("wreck_hull", 40, BURIED), iron.build("wreck_iron", 40, BURIED), loose.build("wreck_debris", 40, BURIED),
           lines.build("wreck_lines", 95), soft.build("wreck_growth", 75), drips.build("wreck_rusticles", 80, 0.0), silt()]
    occlude(obs, 0.85, 1.7)
    return obs + [pane.build("wreck_light", 0, closed=False)]
