"""A whale fall: the clean skeleton of a great baleen whale on the sea bed (z = 0), skull towards -Y.

She came to rest on her back, so the ribs stand up from the spine like the ribs of a chapel. The skull has rolled
upright, and behind the rib cage the spine twists onto its side, which shows the long processes of the vertebrae.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

from lib import from_bmesh, modify, occlude, paint, shade, tint, uv_box

BONE = np.array([0.55, 0.52, 0.44])
SKULL_FACES = 7600
CYAN, MAGENTA = (0.16, 0.80, 0.86), (0.80, 0.22, 0.62)


# ---------------------------------------------------------------- building blocks

class Bones:
    """Collects many closed lofts into one mesh."""

    def __init__(self):
        self.bm = bmesh.new()

    def loft(self, rings, matrix=None, dent=(0.0, 0.0)):
        """Skin a list of equal loops; `dent` pushes the end faces in (or out, when negative) along the axis."""
        rings = np.asarray(rings, float)
        loops = [[self.bm.verts.new(matrix @ Vector(p) if matrix else p) for p in r] for r in rings]
        k = len(loops[0])
        for a, b in zip(loops, loops[1:]):
            for i in range(k):
                self.bm.faces.new((a[i], a[(i + 1) % k], b[(i + 1) % k], b[i]))
        for loop, ring, inner, d in ((loops[0], rings[0], rings[1], dent[0]), (loops[-1], rings[-1], rings[-2], dent[1])):
            axis = inner.mean(0) - ring.mean(0)
            c = ring.mean(0) + axis / max(np.linalg.norm(axis), 1e-6) * d
            c = self.bm.verts.new(matrix @ Vector(c) if matrix else c)
            for i in range(k):
                self.bm.faces.new((loop[i], loop[(i + 1) % k], c))

    def fuse(self, voxel, rounds, count):
        """Melt overlapping lofts into one softened bone of about `count` triangles."""
        ob = modify(from_bmesh("fused", self.bm, "sea", uv=False), "REMESH", mode="VOXEL", voxel_size=voxel)
        ob = modify(ob, "SMOOTH", factor=0.5, iterations=rounds)
        ob = modify(ob, "DECIMATE", ratio=min(1, count / (2 * len(ob.data.polygons))))
        mesh = ob.data
        bpy.data.objects.remove(ob)
        return mesh

    def finish(self, name, rough=0.006, angle=55):
        for v in self.bm.verts:
            v.co += Vector(noise.noise_vector(v.co * 4.0)) * rough + Vector(noise.noise_vector(v.co * 1.3)) * rough
            v.co.z = max(v.co.z, -0.5)                              # nothing deeper than the sea bed's skirt
        return from_bmesh(name, self.bm, "sea", smooth_angle=angle)


def spline(points, n):
    """n points at equal distances on a smooth curve through `points`, and the tangents there."""
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, 1, 16, endpoint=False)[:, None]
    fine = [0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3) for a, b, c, d in zip(p, p[1:], p[2:], p[3:])]
    fine = np.vstack(fine + [p[-2:-1]])
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(fine, axis=0), axis=1))])
    q = np.stack([np.interp(np.linspace(0, run[-1], n), run, fine[:, i]) for i in range(3)], -1)
    tangent = np.gradient(q, axis=0)
    return q, tangent / np.linalg.norm(tangent, axis=1)[:, None]


def table(*pairs):
    x, v = zip(*pairs)
    return lambda t: float(np.interp(t, x, v))


def sweep(path, tangent, side, wide, thick, sides=8, square=0.8, blunt=(False, False)):
    """Oval sections along a path. `side` is the direction of the wide axis; wide and thick are half sizes over 0..1.
    `blunt` rounds off the first and the last end."""
    rings = []
    for i, (p, t) in enumerate(zip(path, tangent)):
        s = np.asarray(side, float) - t * np.dot(side, t)
        s /= np.linalg.norm(s)
        u = np.cross(t, s)
        f = i / (len(path) - 1)
        a = np.arange(sides) / sides * math.tau
        c, z = np.cos(a), np.sin(a)
        rings.append(p + np.outer(np.sign(c) * np.abs(c) ** square * wide(f), s) + np.outer(np.sign(z) * np.abs(z) ** square * thick(f), u))
    if blunt[0]:
        rings.insert(0, path[0] + (rings[0] - path[0]) * 0.55 - tangent[0] * 0.6 * thick(0))
    if blunt[1]:
        rings.append(path[-1] + (rings[-1] - path[-1]) * 0.55 + tangent[-1] * 0.6 * thick(1))
    return rings


def splinter(ring, axis, rnd, size=0.05):
    """Jagged fracture instead of a clean end."""
    return ring + np.outer([rnd.uniform(-size, size) for _ in ring], axis)


# ---------------------------------------------------------------- skull and jaws

def skull():
    """Modelled bone by bone, then fused and softened: in an old animal the sutures have grown together."""
    b = Bones()
    place = Matrix.Translation((0.05, 0, -0.17)) @ Matrix.Rotation(math.radians(5), 4, "Y") @ Matrix.Rotation(math.radians(-1.5), 4, "X")
    crown = table((0, 0.17), (0.15, 0.27), (0.35, 0.43), (0.6, 0.62), (0.85, 0.82), (1, 0.93))      # top of the snout, tip to brow
    reach = table((0, 0.10), (0.1, 0.19), (0.3, 0.33), (0.55, 0.50), (0.8, 0.69), (0.93, 0.84), (1, 0.80))
    gap = table((0, 0.045), (0.3, 0.05), (0.6, 0.075), (0.8, 0.125), (0.92, 0.14), (1, 0.06))         # half width of the central groove
    station = lambda t: -7.45 + 2.80 * t
    for s in (-1, 1):
        rings = []
        for t in np.linspace(0, 1, 22):                         # maxilla: a long triangular plate, thick inside, thin outside
            x0, x1, z = gap(t) + 0.05, reach(t), crown(t) - 0.03
            v = np.linspace(0, 1, 7)
            fall = (0.05 + 0.24 * t) * v ** 1.5 - 0.035 * np.sin(v * math.pi) * t
            deep = (0.10 + 0.07 * t) * (1 - v) ** 0.8 + 0.028
            x = x0 + (x1 - x0) * v
            y = station(t) + 0.10 * t * v ** 2
            top = np.stack([s * x, y, z - fall], -1)
            low = np.stack([s * x, y, z - fall - deep], -1)
            rings.append(np.vstack([top, low[::-1]]))
        b.loft(rings, place)
        # Premaxilla: a slender bar beside the open groove, bowing out around the nostrils.
        q, t = spline([(s * (gap(f) + 0.045), station(f), crown(f) + 0.015) for f in (0, 0.12, 0.3, 0.5, 0.7, 0.82, 0.92, 1.03)] , 24)
        b.loft(sweep(q, t, (0, 0, 1), table((0, 0.04), (0.1, 0.065), (0.8, 0.075), (1, 0.05)), table((0, 0.035), (0.15, 0.05), (0.7, 0.062), (1, 0.035)), 8), place)
        # Brow: the shelf of the frontal bone, dropping outwards to the arch over the eye.
        rings = []
        for f in np.linspace(0, 1.03, 12):
            x, y, z = 0.20 + 0.88 * f, -4.56 + 0.16 * f ** 2, 0.97 - 0.46 * f ** 1.5
            end = 1 if f < 0.98 else 0.6
            half, th = (0.33 - 0.17 * f + 0.05 * f ** 8) * end, (0.085 - 0.035 * f + 0.05 * f ** 6) * end
            a = np.arange(12) / 12 * math.tau
            c, z_ = np.cos(a), np.sin(a)
            arch = 0.10 * math.exp(-((f - 0.80) / 0.13) ** 2) * (z_ < 0) * np.abs(z_)
            rings.append(np.stack([np.full(12, s * x), y + np.sign(c) * np.abs(c) ** 0.8 * half, z + z_ * th + arch], -1))
        b.loft(rings, place)
        # Cheek: heavy squamosal, its horn reaching forward to the eye.
        q, t = spline([(s * 0.25, -4.05, 0.56), (s * 0.62, -3.97, 0.52), (s * 0.95, -4.02, 0.42), (s * 1.13, -4.22, 0.36), (s * 1.12, -4.48, 0.37)], 18)
        b.loft(sweep(q, t, (0, 0, 1), table((0, 0.24), (0.35, 0.25), (0.6, 0.20), (0.85, 0.10), (1, 0.06)), table((0, 0.22), (0.4, 0.16), (0.7, 0.105), (1, 0.045)), 12, 0.9, (False, True)), place)
        # Nasal bone, and the condyle that carried the neck.
        q, t = spline([(s * 0.055, -4.86, 0.98), (s * 0.055, -4.70, 1.045), (s * 0.05, -4.48, 1.06)], 5)
        b.loft(sweep(q, t, (1, 0, 0), table((0, 0.035), (1, 0.05)), table((0, 0.022), (1, 0.05)), 8), place)
        q, t = spline([(s * 0.12, -3.86, 0.44), (s * 0.10, -3.72, 0.42), (s * 0.085, -3.62, 0.40)], 5)
        b.loft(sweep(q, t, (0, 0, 1), table((0, 0.16), (1, 0.12)), table((0, 0.085), (1, 0.06)), 10, 0.9, (False, True)), place)
    # Braincase: rises to the vertex, then the triangular shield of the occiput slopes back to the neck.
    rings = []
    for y, half, low, high, n in ((-4.80, 0.17, 0.60, 0.93, 2.4), (-4.68, 0.25, 0.46, 1.02, 2.4), (-4.52, 0.36, 0.34, 1.09, 2.2), (-4.36, 0.47, 0.27, 1.11, 1.9),
                                  (-4.20, 0.57, 0.23, 1.05, 1.7), (-4.05, 0.63, 0.21, 0.96, 1.7), (-3.92, 0.60, 0.21, 0.86, 1.8), (-3.82, 0.48, 0.23, 0.76, 1.9), (-3.74, 0.30, 0.27, 0.66, 2.0)):
        a = np.arange(26) / 26 * math.tau + math.pi / 2
        c, s = np.cos(a), np.sin(a)
        mid = low + (high - low) * 0.45
        ridge = 0.05 * np.exp(-(c / 0.10) ** 2) * (s > 0) * (y > -4.4)                            # crest down the middle of the shield
        z = mid + np.where(s > 0, high - mid, mid - low) * np.sign(s) * np.abs(s) ** (2 / n) + ridge
        rings.append(np.stack([half * np.sign(c) * np.abs(c) ** (2 / n), np.full(26, y), z], -1))
    b.loft(rings, place)
    q, t = spline([(0, -7.30, 0.10), (0, -6.3, 0.32), (0, -5.4, 0.52), (0, -4.75, 0.62)], 10)       # vomer, deep in the groove
    b.loft(sweep(q, t, (1, 0, 0), table((0, 0.03), (1, 0.13)), table((0, 0.03), (1, 0.07)), 6), place)
    ob = bpy.data.objects.new("whalefall_skull", b.fuse(0.021, 5, SKULL_FACES))
    bpy.context.collection.objects.link(ob)
    hollow = place @ Vector((0, -3.70, 0.60))                    # where the spinal cord came out
    normals = [v.normal.copy() for v in ob.data.vertices]        # read first: moving a vertex recalculates them all
    for v, n in zip(ob.data.vertices, normals):
        r = (v.co - hollow).length
        v.co += Vector((0, -0.16, 0.0)) * math.exp(-(r / 0.075) ** 2)
        v.co += n * (0.012 * noise.noise(v.co * 3.0) + 0.006 * noise.noise(v.co * 9.0))
    tint(ob, (1, 1, 1))
    shade(ob, 180)
    return uv_box(ob)


def jaws():
    """Two great bows. The left one still leans in place, the right one has dropped outwards into the sand."""
    b = Bones()
    height = table((0, 0.055), (0.04, 0.095), (0.3, 0.125), (0.7, 0.135), (0.78, 0.165), (0.82, 0.215), (0.86, 0.15), (0.93, 0.14), (0.97, 0.16), (1, 0.09))
    girth = table((0, 0.04), (0.05, 0.065), (0.3, 0.085), (0.8, 0.075), (0.93, 0.095), (0.97, 0.125), (1, 0.07))
    left = [(0.12, -7.48, 0.02), (0.62, -7.12, 0.08), (1.22, -6.35, 0.22), (1.56, -5.45, 0.29), (1.62, -4.65, 0.25), (1.52, -3.98, 0.15)]
    right = [(-0.42, -7.42, 0.03), (-1.02, -7.08, 0.05), (-1.72, -6.35, 0.09), (-2.08, -5.45, 0.11), (-2.02, -4.55, 0.10), (-1.72, -3.75, 0.04)]
    for points, up in ((left, (-0.25, 0, 1)), (right, (0.95, 0.1, 0.45))):
        q, t = spline(points, 34)
        b.loft(sweep(q, t, up, height, girth, 12, 0.9, (True, True)))
    return b.finish("whalefall_jaws", 0.009, 60)


# ---------------------------------------------------------------- spine

def spine_x(y):
    return 0.30 * math.sin((y + 3.3) * 0.40) - 0.42 * max(0.0, (y - 3.0) / 4.4) ** 2


def vertebrae():
    """(kind, station, length, radius, spinous length, transverse length, roll in degrees) from the neck to the tail."""
    out, y = [], -3.42
    for i in range(7):
        out.append(("neck", y, 0.055, 0.150, 0.06, 0.12, 180))
        y += 0.078
    for i in range(14):
        f = i / 13
        out.append(("chest", y + 0.12, 0.19 + 0.05 * f, 0.135 + 0.02 * f, 0.0, 0.26 + 0.08 * f, 180))
        y += 0.232 + 0.055 * f
    for i in range(13):
        f = i / 12
        out.append(("loin", y + 0.14, 0.255 + 0.02 * f, 0.160 + 0.012 * math.sin(f * 3), 0.50 + 0.08 * math.sin(f * math.pi), 0.40 - 0.08 * f, 172 - 88 * min(1, f * 1.5) ** 1.2))
        y += 0.300 + 0.018 * f
    for i in range(15):
        f = i / 14
        length = 0.255 - 0.185 * f ** 1.1
        out.append(("tail", y + length / 2, length, 0.160 * (1 - f) ** 0.8 + 0.035, 0.44 * max(0, 1 - f * 1.55), 0.27 * max(0, 1 - f * 1.9), 84 + 10 * f))
        y += length + 0.03 - 0.012 * f
    return out


STREWN = {39: (0.10, 0.05, 25, 30), 43: (-0.16, 0.0, 70, 80), 46: (0.22, 0.05, -60, 20)}      # tail bones that rolled away: dx, dy, yaw, pitch


def spine():
    out = Bones()
    rnd = random.Random(41)
    for i, (kind, y, length, r, high, wide, roll) in enumerate(vertebrae()):
        x = spine_x(y)
        yaw = math.atan(-(spine_x(y + 0.1) - spine_x(y - 0.1)) / 0.2) + rnd.uniform(-0.05, 0.05)
        z = {"neck": 0.13, "chest": 0.10, "loin": 0.12, "tail": 0.09}[kind] * min(1, r / 0.10) + rnd.uniform(-0.02, 0.015)
        roll = math.radians(roll + rnd.uniform(-7, 7))
        pitch = rnd.uniform(-0.04, 0.04)
        if i in STREWN:
            dx, dy, a, p = STREWN[i]
            x, y, yaw, pitch = x + dx, y + dy, yaw + math.radians(a), math.radians(p)
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pitch, 4, "X") @ Matrix.Rotation(roll, 4, "Y")
        b = Bones()
        n = 14
        a = np.arange(n) / n * math.tau
        body = np.stack([np.cos(a) * 1.06, np.zeros(n), np.sin(a) * (0.94 - 0.10 * np.exp(-((a - math.pi / 2) / 0.4) ** 2))], -1)      # flat on top, where the cord ran
        h = length / 2
        steps = [(-h, 0.80), (-h + 0.012, 0.98), (-h * 0.55, 0.90), (0, 0.82), (h * 0.55, 0.90), (h - 0.012, 0.98), (h, 0.80)]
        if kind == "neck" or r < 0.07:
            steps = [(-h, 0.82), (-h * 0.6, 1.0), (h * 0.6, 1.0), (h, 0.82)]
        b.loft([body * (r * k) + np.array([0, at, 0]) for at, k in steps], dent=(0.012, 0.012))
        if high > 0.05 and kind != "chest":
            lean = 0.22 if kind == "loin" else 0.30
            a6 = np.arange(6) / 6 * math.tau + 0.5
            for s in (-1, 1):                                  # the two feet of the neural arch
                q = [np.stack([s * r * w + np.sin(a6) * r * t, np.cos(a6) * h * d + lean * 0.1, np.full(6, r * z0)], -1)
                     for w, t, d, z0 in ((0.50, 0.17, 0.62, 0.70), (0.47, 0.13, 0.46, 1.05), (0.16, 0.17, 0.56, 1.62))]
                b.loft(q)
            blade = []
            for f, w, t in ((0, 0.62, 0.042), (0.18, 0.50, 0.032), (0.55, 0.46, 0.027), (0.86, 0.60, 0.030), (0.97, 0.56, 0.034), (1.0, 0.40, 0.020)):
                a8 = np.arange(8) / 8 * math.tau
                blade.append(np.stack([np.sin(a8) * t, np.sign(np.cos(a8)) * np.abs(np.cos(a8)) ** 0.8 * h * w * 1.15 + high * f * lean, np.full(8, r * 1.30 + high * f)], -1))
            b.loft(blade, dent=(0, -0.01))
        if wide > 0.05:
            for s in (-1, 1):
                wing = []
                drop = -0.10 if kind == "loin" else 0.10
                length_ = wide * (1 + rnd.uniform(-0.08, 0.05))
                cut = rnd.random() < 0.10
                for f, w, t in ((0, 0.80, 0.055), (0.2, 0.56, 0.036), (0.6, 0.60, 0.027), (0.9, 0.82, 0.029), (1.0, 0.60, 0.018)):
                    f = min(f, 0.6 + f * 0.1) if cut else f
                    a8 = np.arange(8) / 8 * math.tau
                    wing.append(np.stack([np.full(8, s * (r * 0.72 + length_ * f)), np.sign(np.cos(a8)) * np.abs(np.cos(a8)) ** 0.8 * h * w - 0.05 * f, np.sin(a8) * t + r * 0.15 + drop * length_ * f], -1))
                b.loft(wing, dent=(0, -0.008))
        mesh = b.fuse(max(0.009, r * 0.085), 3, {"neck": 130, "chest": 250, "loin": 400, "tail": 90 + 330 * r / 0.16}[kind])
        mesh.transform(m)
        out.bm.from_mesh(mesh)
    return out.finish("whalefall_spine", 0.007, 180)


# ---------------------------------------------------------------- ribs

HEIGHT = (1.50, 1.98, 2.32, 2.55, 2.68, 2.74, 2.72, 2.64, 2.52, 2.34, 2.10, 1.78, 1.35)
SPREAD = (0.86, 1.04, 1.18, 1.30, 1.38, 1.42, 1.42, 1.40, 1.35, 1.28, 1.18, 1.04, 0.88)
ARCH = ((0.17, 0.060), (0.42, 0.030), (0.72, 0.085), (0.93, 0.25), (1.00, 0.46), (0.965, 0.66), (0.84, 0.84), (0.65, 0.96), (0.47, 1.02))
RINGS = 25
BROKEN = {(1, 2): 0.52, (-1, 7): 0.74, (1, 10): 0.36, (-1, 11): 0.60}      # (side, rib): share that still stands
GONE = {(-1, 3), (1, 8)}                                                     # lies in the sand instead
FALLEN = [((-2.05, -1.95, 0.05), 12, 2.55, 1.0), ((2.15, 0.95, 0.04), -24, 2.3, -1.0), ((1.95, -1.70, 0.04), 40, 1.15, 1.0), ((-1.75, 1.95, 0.03), 64, 0.95, -1.0)]


def rib_section(high):
    wide = table((0, 0.045), (0.06, 0.052), (0.14, 0.068), (0.4, 0.074), (0.8, 0.064), (0.93, 0.055), (1, 0.030))
    thick = table((0, 0.036), (0.08, 0.040), (0.3, 0.047), (0.8, 0.034), (1, 0.013))
    k = 0.75 + 0.25 * high / 2.7
    return (lambda f: wide(f) * k), (lambda f: thick(f) * k)


def ribs():
    """Returns the mesh and the centre lines of the standing ribs (for the creatures that settle on them)."""
    b = Bones()
    rnd = random.Random(7)
    chest = [v for v in vertebrae() if v[0] == "chest"]
    lines = {}
    for i, (high, spread) in enumerate(zip(HEIGHT, SPREAD)):
        y0 = chest[i][1] + 0.02
        for s in (-1, 1):
            h, w = high * rnd.uniform(0.96, 1.01), spread * rnd.uniform(0.95, 1.05)
            back = 0.10 + 0.045 * i * 0.5 + rnd.uniform(-0.07, 0.07)
            turn = rnd.uniform(-0.07, 0.07)
            lean = rnd.uniform(-0.05, 0.05) + (0.16 if (s, i) == (-1, 12) else 0)
            points = []
            for u, v in ARCH:
                x, z = w * u + lean * v * h, h * v + 0.02
                points.append((spine_x(y0) + s * x, y0 + back * (v * 1.6 - 0.25 * u) * h * 0.55 + turn * x * 1.5, z))
            if (s, i) in GONE:
                continue
            q, t = spline(points, RINGS)
            wide, thick = rib_section(high)
            rings = sweep(q, t, (0.0, 1.0, 0.12), wide, thick, 8, 0.85, (True, (s, i) not in BROKEN))
            keep = BROKEN.get((s, i))
            if keep:
                n = max(6, int(RINGS * keep))
                rings, q = rings[:n], q[:n]
                rings[-1] = splinter(rings[-1], t[n - 1], rnd)
            b.loft(rings, dent=(0.0, 0.03 if keep else 0.0))
            lines[s, i] = q
    for at, angle, size, s in FALLEN:                            # bows lying flat, half swallowed by the sand
        a = math.radians(angle)
        pts = []
        for u, v in ARCH[1:] if size > 1.5 else ARCH[4:]:
            x, y = (u - 0.7) * 0.5 * size * s, (v - 0.55) * size
            pts.append((at[0] + x * math.cos(a) - y * math.sin(a), at[1] + x * math.sin(a) + y * math.cos(a), at[2] + 0.05 * math.sin(v * 5) - 0.02))
        q, t = spline(pts, 22 if size > 1.5 else 13)
        wide, thick = rib_section(size)
        rings = sweep(q, t, (0.3, 0.1, 1.0) if size > 1.5 else (1, 0, 0.3), wide, thick, 8, 0.85)
        if size < 1.5:
            rings[0] = splinter(rings[0], t[0], rnd)
        b.loft(rings, dent=(0.02 if size < 1.5 else 0, 0))
    return b.finish("whalefall_ribs", 0.009, 60), lines


# ---------------------------------------------------------------- life

class Colony(Bones):
    """Soft creatures; every vertex remembers its colour and glow."""

    def __init__(self):
        super().__init__()
        self.layer = self.bm.verts.layers.float_vector.new("hue")
        self.shine = self.bm.verts.layers.float.new("shine")

    def soft(self, rings, colours, tip=0.0):
        """Loft whose rings carry (r, g, b, glow)."""
        first = len(self.bm.verts)
        self.loft(rings, dent=(0, -tip))
        self.bm.verts.ensure_lookup_table()
        k = len(rings[0])
        for j in range(len(rings) * k + 2):
            c = colours[min(j // k, len(rings) - 1)] if j < len(rings) * k else colours[0 if j == len(rings) * k else -1]
            v = self.bm.verts[first + j]
            v[self.layer], v[self.shine] = c[:3], c[3]


def frame(normal):
    n = np.asarray(normal, float) / np.linalg.norm(normal)
    a = np.cross(n, (0.3, 0.9, 0.2))
    a /= np.linalg.norm(a)
    return n, a, np.cross(n, a)


def ring(centre, a, b, r, sides, phase=0.0):
    t = np.arange(sides) / sides * math.tau + phase
    return centre + np.outer(np.cos(t) * r, a) + np.outer(np.sin(t) * r, b)


def worms(c, at, normal, count, tall, hue, rnd):
    """A tuft of pale tubes, each with a glowing plume."""
    n, a, b = frame(normal)
    grow = n * 0.6 + np.array([0, 0, 0.8])
    grow /= np.linalg.norm(grow)
    for i in range(count):
        turn, away = rnd.uniform(0, math.tau), math.sqrt(rnd.random()) * 0.045 * math.sqrt(count / 8)
        out = a * math.cos(turn) + b * math.sin(turn)
        root = at + out * away - n * 0.015
        h = tall * rnd.uniform(0.45, 1.0)
        tip = root + grow * h + out * (away * 0.9 + 0.05 * h) + np.array([rnd.uniform(-0.02, 0.02), rnd.uniform(-0.02, 0.02), 0])
        q, t = spline([root, root + grow * h * 0.5 + out * rnd.uniform(-0.02, 0.02), tip], 4)
        _, u, v = frame(t[-1])
        r = 0.0055 + 0.003 * rnd.random()
        stem = [ring(p, u, v, r * k, 3) for p, k in zip(q, (1.3, 1.0, 1.0, 1.2))]
        c.soft(stem, [(0.16, 0.14, 0.11, 0), (0.36, 0.33, 0.27, 0), (0.50, 0.47, 0.40, 0.03), (*hue, 0.4)])
        axis = t[-1]
        plume = [ring(q[-1] + axis * d * r, u, v, r * k, 4, 0.8) for d, k in ((-0.2, 0.8), (1.8, 1.6), (5.5, 1.35))]
        c.soft(plume, [(*hue, 0.5), (*hue, 0.9), (*[min(1, x * 1.15 + 0.08) for x in hue], 1.0)], r * 1.1)


def anemone(c, at, normal, size, hue, rnd, arms=10):
    n, a, b = frame(normal)
    dark = tuple(x * 0.35 for x in hue)
    top = at + n * size * 0.75
    c.soft([ring(at - n * 0.012, a, b, size * 0.52, 9), ring(at + n * size * 0.10, a, b, size * 0.42, 9), ring(at + n * size * 0.55, a, b, size * 0.36, 9), ring(top, a, b, size * 0.50, 9), ring(top + n * size * 0.06, a, b, size * 0.34, 9)],
           [(*dark, 0.05), (*dark, 0.12), (*[x * 0.6 for x in hue], 0.3), (*hue, 0.6), (*dark, 0.5)], -size * 0.10)
    for i in range(arms):
        t = (i + rnd.uniform(-0.25, 0.25)) / arms * math.tau
        out = a * math.cos(t) + b * math.sin(t)
        reach, lift = size * rnd.uniform(0.65, 0.95), size * rnd.uniform(0.5, 0.95)
        q, d = spline([top + out * size * 0.36, top + out * reach * 0.85 + n * lift * 0.55, top + out * reach * 1.15 + n * lift + a * rnd.uniform(-0.15, 0.15) * size], 3)
        rings = [ring(p, *frame(e)[1:], size * k, 3) for p, e, k in zip(q, d, (0.095, 0.075, 0.04))]
        c.soft(rings, [(*hue, 0.5), (*hue, 0.7), (*[min(1, x + 0.2) for x in hue], 1.0)], size * 0.05)


def bead(c, at, normal, size, hue):
    """A closed polyp: one tiny light."""
    n, a, b = frame(normal)
    c.soft([ring(at - n * size * 0.3, a, b, size, 5), ring(at + n * size * 1.1, a, b, size * 0.7, 5)], [(*hue, 0.5), (*[min(1, x + 0.15) for x in hue], 1.0)], size * 0.3)


def life(bones, lines):
    c = Colony()
    rnd = random.Random(1897)
    verts, faces = [], []
    for ob in bones:
        base = len(verts)
        verts += [v.co for v in ob.data.vertices]
        faces += [[base + i for i in p.vertices] for p in ob.data.polygons]
    tree = BVHTree.FromPolygons(verts, faces)

    def settle(point):
        at, normal, _, _ = tree.find_nearest(Vector(point))
        return np.array(at), np.array(normal)

    pale = tuple(0.5 * a + 0.5 * b for a, b in zip(CYAN, MAGENTA))
    for point, count, tall, hue in (((0.42, -6.05, 0.9), 13, 0.20, MAGENTA), ((-0.80, -4.40, 1.1), 17, 0.25, CYAN), ((0.42, -4.05, 1.5), 9, 0.15, CYAN), ((-0.35, -2.1, 0.5), 11, 0.20, MAGENTA),
                                    ((0.50, 1.05, 0.5), 14, 0.24, CYAN), ((0.35, 3.4, 0.7), 9, 0.17, MAGENTA), ((1.70, -5.20, 0.8), 11, 0.18, CYAN)):
        at, normal = settle(point)
        worms(c, at, normal, count, tall, hue, rnd)
    for point, size, hue in (((-0.45, -5.55, 1.0), 0.085, CYAN), ((-0.30, -5.75, 0.9), 0.060, CYAN), ((1.05, -4.55, 1.0), 0.080, MAGENTA), ((0.10, -4.35, 1.6), 0.070, CYAN), ((-2.0, -5.75, 0.6), 0.085, MAGENTA),
                             ((0.25, -0.6, 0.6), 0.080, CYAN), ((0.02, 0.2, 0.6), 0.060, MAGENTA), ((0.45, 2.2, 0.8), 0.075, CYAN), ((0.0, 4.6, 0.6), 0.070, CYAN), ((-0.3, 5.9, 0.5), 0.055, MAGENTA)):
        at, normal = settle(point)
        anemone(c, at, normal, size, hue, rnd)
    # Rows of small lights up the ribs, like candles.
    for (s, i), q in lines.items():
        for f in sorted(rnd.uniform(0.18, 0.97) for _ in range(rnd.choice((2, 3, 4, 5)))):
            p = q[int(f * (len(q) - 1))]
            inward = np.array([-s * rnd.uniform(-0.4, 1.0), rnd.uniform(-0.8, -0.1), 0.35])
            at, normal = settle(p + inward * 0.12)
            bead(c, at, normal, rnd.uniform(0.008, 0.016), rnd.choice((CYAN, CYAN, CYAN, MAGENTA, pale)))
    for s, i, f, size, hue in ((1, 4, 0.72, 0.065, CYAN), (-1, 5, 0.58, 0.070, MAGENTA), (1, 6, 0.30, 0.075, CYAN), (-1, 9, 0.70, 0.060, CYAN)):
        q = lines[s, i]
        at, normal = settle(q[int(f * (len(q) - 1))] + np.array([-s * 0.03, -0.2, 0.05]))
        anemone(c, at, normal, size, hue, rnd, 8)
    hues = [(*v[c.layer], v[c.shine]) for v in c.bm.verts]
    ob = from_bmesh("whalefall_life", c.bm, "sea", smooth_angle=70)
    colours = iter(hues)
    return paint(ob, lambda *_: next(colours))                   # paint() visits the vertices in index order


# ---------------------------------------------------------------- colour

def weathered(p, n):
    """Pale bone, stained by the mud it stands in, dusted from above, with glowing films of bacteria."""
    big, mid, fine = noise.noise(p * 0.9), noise.noise(p * 3.1), noise.noise(p * 11)
    grain = noise.noise(Vector((p.x * 14, p.y * 3, p.z * 3)))
    own = noise.noise(Vector((math.copysign(5, p.x), p.y * 3.6, p.z * 0.5)))          # no two bones aged alike
    c = BONE * (1 + 0.26 * own) * (1 + 0.22 * mid + 0.24 * fine + 0.18 * grain)
    stain = min(1, max(0, 1 - (p.z - 0.02 + 0.22 * mid) / 0.85)) ** 1.5
    c = c * (1 - 0.72 * stain * np.array([0.92, 1.0, 1.10]))
    old = min(1, max(0, big * 1.5 + mid * 1.1 + 0.5 * grain - 0.02))
    c = c * (1 - 0.52 * old * np.array([0.8, 1.0, 1.2]))
    dust = max(0, n.z - 0.55) / 0.45 * (0.45 + 0.5 * mid)
    c = c * (1 - 0.5 * max(0, dust)) + np.array([0.23, 0.22, 0.19]) * 0.5 * max(0, dust)
    film = noise.noise(p * 1.7 + Vector((9, 4, 2))) + 0.35 * fine + 0.15 * mid
    film = min(1, max(0, (film - 0.44) / 0.20)) * min(1, max(0.0, 1.5 - p.z / 1.5))
    c = c * (1 - 0.65 * film) + np.array([0.16, 0.52, 0.54]) * 0.65 * film
    return (*c, 0.40 * film)


def build():
    rib_mesh, lines = ribs()
    bones = [skull(), jaws(), spine(), rib_mesh]
    creatures = life(bones, lines)
    for ob in bones:
        paint(ob, weathered)
        if ob.name != "whalefall_skull":
            modify(ob, "WEIGHTED_NORMAL", weight=60, keep_sharp=True)    # keeps the broad faces of the long bones firm
    return occlude(bones + [creatures], strength=0.85, distance=0.7)
