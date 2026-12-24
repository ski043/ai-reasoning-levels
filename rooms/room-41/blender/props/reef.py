"""The deep sea bed: basalt, a black smoker and the animals that live on it. Every piece is ONE object on z = 0.

Set LAYOUT=1 to spread the pieces along X for a preview; at run time they are instanced from the origin.
This file also holds the growth kit (Mesh and the creature functions) that the gallery and the fish use.
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

from lib import from_data, modify, occlude, paint, tris

TAU = math.tau
UP = Vector((0, 0, 1))


# ---------------------------------------------------------------- growth kit

def mix(a, b, t):
    """Blend two colours (r, g, b[, glow]); always returns four values."""
    a, b = (*a, 0.0)[:4], (*b, 0.0)[:4]
    t = min(1.0, max(0.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def ramp(t, *stops):
    """Colour at t from (position, colour) stops."""
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        if t <= p1:
            return mix(c0, c1, (t - p0) / max(1e-6, p1 - p0))
    return mix(stops[-1][1], stops[-1][1], 0)


def wobble(p, freq=1.0, seed=0.0, octaves=1):
    """Smooth noise around 0, roughly -1..1."""
    q = Vector(p) * freq + Vector((seed * 7.31, seed * 3.17, seed * 5.71))
    return noise.noise(q) if octaves == 1 else noise.fractal(q, 1.0, 2.0, octaves)


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def bezier(a, b, c, n):
    a, b, c = Vector(a), Vector(b), Vector(c)
    return [a * (1 - t) ** 2 + b * 2 * t * (1 - t) + c * t * t for t in [i / n for i in range(n + 1)]]


class Mesh:
    """Vertices, faces and painted colours under construction. Far quicker than joining hundreds of objects."""

    def __init__(self):
        self.v, self.f, self.c = [], [], []

    def add(self, other, matrix=None, tone=None):
        """Append another Mesh, moved by `matrix`; `tone` is an optional function colour -> colour."""
        base = len(self.v)
        self.v += [matrix @ p for p in other.v] if matrix else other.v
        self.f += [tuple(base + i for i in f) for f in other.f]
        self.c += [tone(c) for c in other.c] if tone else other.c
        return self

    def ring(self, points, colour):
        base = len(self.v)
        self.v += [Vector(p) for p in points]
        self.c += [(*c, 0.0)[:4] for c in (colour if isinstance(colour, list) else [colour] * len(points))]
        return list(range(base, len(self.v)))

    def face(self, *index):
        self.f.append(index)

    def bridge(self, a, b, closed=True):
        """Join two rings (counter-clockwise seen from b's side). A ring of one point makes a tip."""
        n = max(len(a), len(b))
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            if len(b) == 1:
                self.f.append((a[i], a[j], b[0]))
            elif len(a) == 1:
                self.f.append((a[0], b[j], b[i]))
            else:
                self.f.append((a[i], a[j], b[j], b[i]))

    def skin(self, rings, colours, closed=True):
        ids = [self.ring(r, c) for r, c in zip(rings, colours)]
        for a, b in zip(ids, ids[1:]):
            self.bridge(a, b, closed)
        return ids

    def pipe(self, path, radii, colours, sides=6, facing=None, flat=1.0, wave=None):
        """Skin along a path. Radius 0 closes an end. `flat` squashes the pipe along `facing`;
        `wave(i, k)` scales single points of the cross-section."""
        path = [Vector(p) for p in path]
        n = len(path)
        normal, rings = None, []
        for i, p in enumerate(path):
            t = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
            if normal is None:
                normal = Vector(facing) if facing else t.orthogonal()
            normal = (normal - t * normal.dot(t)).normalized()
            side = t.cross(normal)
            if radii[i] <= 0:
                rings.append([p])
                continue
            rings.append([p + (normal * math.cos(TAU * k / sides) * flat + side * math.sin(TAU * k / sides)) * radii[i] * (wave(i, k) if wave else 1)
                          for k in range(sides)])
        return self.skin(rings, colours)

    def turn(self, profile, colours, sides=12, wave=None):
        """Revolve [(radius, z), ...] from the outside bottom upwards; it may fold back inwards."""
        rings = [[Vector((0, 0, z))] if r <= 0 else
                 [Vector((math.cos(TAU * k / sides), math.sin(TAU * k / sides), 0)) * r * (wave(i, k) if wave else 1) + Vector((0, 0, z)) for k in range(sides)]
                 for i, (r, z) in enumerate(profile)]
        return self.skin(rings, colours)

    def blob(self, centre, radius, colour, sides=6, rows=3, squash=1.0, axis=UP):
        """A small closed ball."""
        q = Vector(axis).to_track_quat("Z", "Y")
        c = colour if callable(colour) else lambda t: colour
        rings, cols = [], []
        for i in range(rows + 1):
            a = math.pi * i / rows
            z, r = -math.cos(a) * squash * radius, math.sin(a) * radius
            rings.append([Vector(centre) + q @ Vector((r * math.cos(TAU * k / sides), r * math.sin(TAU * k / sides), z)) for k in range(sides)] if 0 < i < rows
                         else [Vector(centre) + q @ Vector((0, 0, z))])
            cols.append(c(i / rows))
        return self.skin(rings, cols)

    def object(self, name, angle=60, shade=None):
        """Make the Blender object. `shade(colour, position, normal)` may repaint it with the normals known."""
        used = sorted({i for f in self.f for i in f})
        index = {old: new for new, old in enumerate(used)}
        ob = from_data(name, [self.v[i] for i in used], [[index[i] for i in f] for f in self.f], "sea", smooth_angle=angle)
        colours = iter([self.c[i] for i in used])
        return paint(ob, lambda p, n: shade(next(colours), p, n) if shade else next(colours))


def frame(position, axis=UP, spin=0.0, scale=1.0):
    """Matrix that plants something built upright at `position` so that it grows along `axis`."""
    return Matrix.Translation(Vector(position)) @ Vector(axis).to_track_quat("Z", "Y").to_matrix().to_4x4() @ Matrix.Rotation(spin, 4, "Z") @ Matrix.Scale(scale, 4)


def ground_shade(ob, strength, distance):
    """Occlusion including the sea bed the piece stands on, so instances sit in their own soft shadow."""
    for v in ob.data.vertices:
        v.co.z = max(0.0, v.co.z)
    s = 4 * max(ob.dimensions)
    bed = from_data("bed", [(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [(0, 1, 2, 3)], "sea", uv=False)
    occlude([ob, bed], strength, distance)
    bpy.data.objects.remove(bed)
    return ob


# ---------------------------------------------------------------- rock

BASALT, BASALT_PALE, SILT, RUST = (0.040, 0.042, 0.046), (0.105, 0.105, 0.102), (0.27, 0.255, 0.21), (0.17, 0.075, 0.030)


def stone(seed, size, cuts, turn=0.0, lean=0.0, beds=0.0, detail=5):
    """One block of basalt as a dense bmesh: a rounded lump cut by three rough sets of joints and some chipped corners."""
    r = random.Random(seed)
    frame3 = Matrix.Rotation(r.uniform(0, TAU), 3, "Z") @ Matrix.Rotation(r.uniform(-0.25, 0.25), 3, "X")
    planes = []
    for axis in range(3):
        for sign in (-1, 1):
            n = Vector([sign if i == axis else r.gauss(0, 0.20) for i in range(3)]).normalized()
            planes.append((frame3 @ n, r.uniform(0.60, 0.80)))
    for _ in range(cuts):
        n = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0.25, 0.8))).normalized()
        planes.append((n, r.uniform(0.74, 0.93)))
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
    tilt = Matrix.Rotation(turn, 3, "Z") @ Matrix.Rotation(lean, 3, "Y")
    for v in bm.verts:
        p = v.co * (1.12 + 0.22 * wobble(v.co, 1.1, seed))
        for k, (n, d) in enumerate(planes):
            over = p.dot(n) - d - 0.045 * wobble(p, 2.3, seed + k, 3)
            if over > 0:
                p -= n * over
        # Conchoidal chips and a few open cracks.
        cell = noise.voronoi(p * 2.1 + Vector((seed, 0, 0)))[0]
        crack = smooth(0.07, 0.0, cell[1] - cell[0])
        p *= 1 - 0.055 * crack + 0.028 * wobble(p, 5.0, seed, 3)
        if beds:
            layer = p.z / beds + 0.35 * wobble(p, 1.6, seed)
            step = layer - math.floor(layer)
            ledge = 1 - 0.10 * smooth(0.55, 0.95, step) + 0.07 * wobble((0, 0, math.floor(layer)), 3.7, seed)
            p.x *= ledge; p.y *= ledge
        v.co = tilt @ Vector((p.x * size[0] / 2, p.y * size[1] / 2, p.z * size[2] / 2))
    return bm


def rock(name, stones, budget):
    """Join stones [(bmesh, position), ...], cut them flat at the ground and reduce them to `budget` triangles."""
    verts, faces = [], []
    for bm, at in stones:
        low = min(v.co.z for v in bm.verts)
        drop = Vector((at[0], at[1], at[2] - low))
        bmesh.ops.translate(bm, vec=drop, verts=bm.verts)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True)
        edge = [e for e in bm.edges if e.is_boundary]
        if edge:
            bmesh.ops.triangle_fill(bm, edges=edge, use_beauty=True)
        bm.verts.index_update()
        base = len(verts)
        verts += [v.co.copy() for v in bm.verts]
        faces += [[base + v.index for v in f.verts] for f in bm.faces]
        bm.free()
    ob = from_data(name, verts, faces, "sea", uv=False)
    modify(ob, "DECIMATE", ratio=budget / tris([ob]))
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.dissolve_degenerate(bm, dist=0.0005, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    v = [x.co.copy() for x in bm.verts]
    f = [[x.index for x in p.verts] for p in bm.faces]
    bm.free()
    bpy.data.objects.remove(ob)
    ob = from_data(name, v, f, "sea", smooth_angle=24)

    def colour(p, n):
        grain = wobble(p, 6.0, 1, 3)
        c = mix(BASALT, BASALT_PALE, 0.35 + 0.8 * grain + 0.25 * n.z)
        c = mix(c, RUST, 0.5 * smooth(0.10, 0.6, wobble(p, 4.5, 9, 3)))
        dust = smooth(0.45, 0.95, n.z + 0.35 * wobble(p, 3.2, 4, 2))
        return mix(c, SILT, 0.85 * dust)
    paint(ob, colour)
    return ground_shade(ob, 0.85, 0.7)


def rock_a():
    return rock("reef_rock_a", [
        (stone(3, (1.35, 1.10, 1.55), 6, 0.3, 0.12), (-0.08, 0.05, -0.18)),
        (stone(12, (0.70, 0.62, 0.62), 5, 1.1, -0.15, detail=4), (0.66, -0.34, -0.08)),
        (stone(25, (0.34, 0.30, 0.24), 4, 0.2, 0.0, detail=3), (-0.66, -0.52, -0.03)),
    ], 900)


def rock_b():
    return rock("reef_rock_b", [
        (stone(41, (0.72, 0.58, 0.52), 5, 0.2, 0.2), (0.0, 0.10, -0.06)),
        (stone(57, (0.46, 0.40, 0.36), 5, 1.4, -0.1, detail=4), (-0.38, -0.20, -0.05)),
        (stone(63, (0.34, 0.30, 0.22), 4, 0.8, 0.0, detail=4), (0.36, -0.24, -0.03)),
        (stone(71, (0.17, 0.15, 0.12), 4, 0.3, 0.0, detail=3), (0.02, -0.40, -0.02)),
    ], 900)


def rock_c():
    return rock("reef_rock_c", [
        (stone(84, (2.25, 1.45, 0.52), 5, 0.1, -0.24, beds=0.42), (0.05, 0.0, -0.10)),
        (stone(92, (0.62, 0.52, 0.40), 5, 0.7, 0.1, detail=4), (0.72, -0.62, -0.08)),
        (stone(97, (0.30, 0.24, 0.20), 4, 0.1, 0.0, detail=3), (-0.86, -0.56, -0.03)),
    ], 900)


# ---------------------------------------------------------------- black smoker

EMBER = (1.0, 0.22, 0.025)


def chimney():
    r = random.Random(8)
    raw = Mesh()
    lump = (0, 0, 0)
    # (foot, top, foot radius, top radius, seed): the pipes the plumbing of the vent has built, thickest first.
    spires = [((0.0, 0.05, -0.2), (0.10, 0.02, 4.92), 0.60, 0.115, 1), ((0.38, 0.10, -0.2), (0.66, 0.20, 3.48), 0.42, 0.095, 2),
              ((-0.40, -0.12, -0.2), (-0.60, -0.20, 2.66), 0.38, 0.09, 3), ((0.16, -0.44, -0.2), (0.27, -0.60, 1.66), 0.32, 0.08, 4),
              ((0.0, 0.05, 2.05), (-0.33, 0.14, 4.02), 0.26, 0.08, 5), ((-0.60, 0.36, -0.2), (-0.84, 0.50, 1.20), 0.28, 0.07, 6)]
    # Dead pipes, long since clogged, that lean on the living ones.
    clogged = [((0.24, -0.22, -0.2), (0.25, -0.16, 3.05), 0.26, 0.085, 7), ((-0.24, -0.26, -0.2), (-0.15, -0.20, 3.55), 0.24, 0.07, 8),
               ((-0.22, 0.36, -0.2), (-0.12, 0.26, 2.70), 0.28, 0.10, 9), ((0.62, -0.18, -0.2), (0.86, -0.22, 1.72), 0.24, 0.07, 10),
               ((-0.62, -0.42, -0.2), (-0.88, -0.58, 0.92), 0.22, 0.08, 11), ((0.44, 0.44, -0.2), (0.52, 0.52, 1.95), 0.26, 0.08, 12)]
    paths = []
    for foot, top, r0, r1, seed in spires + clogged:
        foot, top = Vector(foot), Vector(top)
        n = 22
        path = []
        for i in range(n + 1):
            t = i / n
            p = foot.lerp(top, t)
            sway = 0.16 * math.sin(math.pi * t)
            path.append(p + Vector((wobble((0, 0, p.z), 0.9, seed), wobble((0, 0, p.z), 0.9, seed + 20), 0)) * sway)
        radii = [(r0 + (r1 - r0) * (i / n) ** 0.72) * (1 + 0.30 * wobble((0, 0, path[i].z), 2.6, seed + 40)) for i in range(n + 1)]
        radii[-1] = r1
        raw.pipe([path[0] - UP * 0.01] + path + [path[-1] + UP * 0.01], [0] + radii + [0], [lump] * (n + 3), 14)
        paths.append((path, radii))
        # Bulbs and shelf-like flanges where hot water once leaked out sideways.
        height = (top - foot).length
        for _ in range(int(height * 4.2)):
            i = r.randrange(2, n - 2)
            a, rr = r.uniform(0, TAU), radii[i]
            out = Vector((math.cos(a), math.sin(a), 0))
            if r.random() < 0.42:
                raw.blob(path[i] + out * rr * 0.75, rr * r.uniform(0.55, 0.85) + 0.035, lump, 10, 6, r.uniform(0.22, 0.34))
            else:
                raw.blob(path[i] + out * rr * 0.85, rr * r.uniform(0.28, 0.5) + 0.03, lump, 8, 6, r.uniform(0.9, 1.9))
    raw.blob((0, 0, -0.10), 1.15, lump, 20, 10, 0.55)
    for _ in range(16):
        a, d = r.uniform(0, TAU), r.uniform(0.75, 1.2)
        raw.blob((d * math.cos(a), d * math.sin(a), 0.0), r.uniform(0.12, 0.30), lump, 8, 6, r.uniform(0.7, 1.1))

    ob = raw.object("fused")
    modify(ob, "REMESH", mode="VOXEL", voxel_size=0.034)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    for _ in range(3):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    moves = []
    for v in bm.verts:
        p = v.co
        knob = 0.5 - min(0.5, noise.voronoi(Vector((p.x, p.y, p.z * 0.72)) * 7.5)[0][0])
        ledge = wobble((p.x * 0.8, p.y * 0.8, p.z * 5.5), 1, 3, 2)
        fine = smooth(4.95, 4.4, p.z)
        moves.append(v.normal * (0.085 * knob + 0.050 * ledge * fine + 0.03 * wobble(p, 9, 2, 2) - 0.02))
    for v, m in zip(bm.verts, moves):
        v.co += m
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True)
    bm.to_mesh(ob.data); bm.free()
    modify(ob, "DECIMATE", ratio=2900 / tris([ob]))

    m = Mesh()
    m.v = [v.co.copy() for v in ob.data.vertices]
    m.f = [tuple(p.vertices) for p in ob.data.polygons]
    m.c = [(0, 0, 0, 0)] * len(m.v)
    bpy.data.objects.remove(ob)

    def mouth(at, axis, radius, height, seed):
        """A crusty open pipe end with fire in its throat."""
        sides = 10
        crust = lambda i, k: 1 + 0.30 * wobble((math.cos(TAU * k / sides) * 1.6, math.sin(TAU * k / sides) * 1.6, i * 0.55), 1, seed)
        lip = [1 + 0.34 * wobble((math.cos(TAU * k / sides), math.sin(TAU * k / sides), seed), 0.9, 3) for k in range(sides)]
        prof = [(0.60, -0.42), (1.08, 0.10), (1.02, 0.50), (1.10, 0.90), (0.84, 1.0), (0.62, 0.80), (0.56, 0.60), (0, 0.56)]
        ash, hot = (0.20, 0.165, 0.13), (*EMBER, 1.0)
        cols = [(0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), ash, (0.50, 0.17, 0.05, 0.35), hot, hot, (1.0, 0.34, 0.05, 1.0)]
        part = Mesh()
        rings = []
        for i, (rr, z) in enumerate(prof):
            if rr == 0:
                rings.append([Vector((0, 0, z * height))])
                continue
            rings.append([Vector((math.cos(TAU * k / sides) * rr * radius * crust(i, k), math.sin(TAU * k / sides) * rr * radius * crust(i, k),
                                  z * height * (lip[k] if 0.7 < z else 1))) for k in range(sides)])
        part.skin(rings, cols)
        m.add(part, frame(at, axis))

    for (path, radii), (_, _, _, r1, seed) in zip(paths, spires):
        axis = (path[-1] - path[-4]).normalized()
        mouth(path[-1] - axis * 0.10, axis, r1 * 1.05, 0.20 + r1 * 0.5, seed)
    # Two young vents breaking out of the flanks.
    for which, step, a in ((0, 8, -1.9), (1, 10, -0.5)):
        path, radii = paths[which]
        out = Vector((math.cos(a), math.sin(a), 0.75)).normalized()
        mouth(path[step] + Vector((out.x, out.y, 0)) * radii[step] * 1.12, out, 0.075, 0.17, 30 + step)

    def colour(c, p, n):
        if c[3] > 0:
            return c
        base = mix((0.030, 0.027, 0.027), (0.085, 0.070, 0.058), 0.5 + 0.9 * wobble(p, 7, 1, 3))
        base = mix(base, (0.21, 0.080, 0.024), 0.75 * smooth(0.05, 0.5, wobble((p.x, p.y, p.z * 0.30), 4.6, 5, 2)))    # iron oxide runs downhill
        base = mix(base, (0.33, 0.25, 0.075), 0.55 * smooth(0.25, 0.6, wobble((p.x, p.y, p.z * 0.4), 5.5, 8, 2)))        # sulphur
        base = mix(base, (0.31, 0.30, 0.26), 0.7 * smooth(0.45, 1.0, n.z + 0.7 * wobble(p, 5, 6, 2)) * smooth(3.4, 0.2, p.z))  # bacterial mat, silt
        return mix(base, (*c[:3], 0), 1.0 if c[0] > 0.1 else 0.0)
    ob = m.object("reef_chimney", 75, colour)
    return ground_shade(ob, 0.9, 0.5)


# ---------------------------------------------------------------- animals

def rubble(r, radius, count, size, colours=(BASALT, BASALT_PALE)):
    """A low heap of broken lumps to root something in; reads on any slope, unlike a flat plinth."""
    m = Mesh()
    for i in range(count):
        d = radius * math.sqrt((i + 0.3) / count)
        a, s = i * 2.39996, size * r.uniform(0.7, 1.25)
        lump = Mesh()
        lump.blob((0, 0, 0), s, lambda t: mix(colours[0], colours[1], t * 0.9), 7, 4, r.uniform(0.55, 0.8))
        seed = r.uniform(0, 50)
        lump.v = [p * (1 + 0.55 * wobble(p / s, 1.0, seed)) for p in lump.v]
        lump.v = [Vector((d * math.cos(a) + p.x, d * math.sin(a) + p.y, max(0.0, p.z + s * 0.12 * (1 - d / radius)))) for p in lump.v]
        # Faces squashed flat on the ground are never seen.
        lump.f = [f for f in lump.f if max(lump.v[i].z for i in f) > 0.001]
        m.add(lump)
    return m


def tubeworm(r, height, girth, lean, drift=(0.0, 0.0)):
    """Riftia: a crooked white tube and a loose plume of crimson gills that leans with the current (`drift`)."""
    m = Mesh()
    joints = 6
    a, bow = r.uniform(0, TAU), height * r.uniform(0.04, 0.13)
    side = Vector((math.cos(a), math.sin(a), 0)) * bow
    path = [Vector((lean[0] * t ** 1.5, lean[1] * t ** 1.5, height * t - 0.02)) + side * math.sin(TAU * t * 0.62) + side.yxz * 0.35 * math.sin(TAU * t * 1.3) for t in [i / joints for i in range(joints + 1)]]
    path = [p - side * math.sin(TAU * 0.62) * smooth(0.6, 1, i / joints) for i, p in enumerate(path)]
    chitin = lambda t: ramp(t, (0, (0.17, 0.14, 0.10)), (0.30, (0.46, 0.42, 0.34)), (0.65, (0.74, 0.71, 0.63)), (1, (0.88, 0.86, 0.80)))
    radii = [girth * (0.70 + 0.30 * i / joints + (0.07 if i % 2 else -0.05)) for i in range(joints)] + [girth * 1.10]
    axis = (path[-1] - path[-2]).normalized()
    lip = path[-1] - axis * girth * 0.8
    m.pipe(path + [lip], radii + [girth * 0.62], [mix(chitin(i / joints), (0.40, 0.33, 0.24), 0.35 * r.random()) for i in range(joints + 1)] + [(0.16, 0.02, 0.03)], 6)
    hue, length = r.random(), girth * r.uniform(5.6, 7.6)
    deep, bright = mix((0.20, 0.002, 0.006), (0.17, 0.002, 0.022), hue), mix((0.66, 0.012, 0.022), (0.62, 0.016, 0.17), hue)
    normal = axis.orthogonal().normalized()
    cross = axis.cross(normal)
    current = Vector((*drift, 0)) + Vector((r.uniform(-0.12, 0.12), r.uniform(-0.12, 0.12), 0))
    for ring, count, spread, reach in ((0, 8, 0.17, 0.86), (1, 5, 0.07, 1.05)):
        for i in range(count):
            a = TAU * (i + 0.5 * ring) / count + r.uniform(-0.25, 0.25)
            out = normal * math.cos(a) + cross * math.sin(a)
            l = length * reach * r.uniform(0.78, 1.12)
            pts = [lip + out * girth * 0.35, lip + out * (girth * 0.62 + l * spread) + axis * l * 0.46 + current * l * 0.10, lip + out * l * spread * 1.5 + axis * l * 1.10 + current * l * 0.62]
            wide = girth * r.uniform(0.44, 0.60)
            m.pipe(pts, [wide * 0.75, wide, 0], [deep, (*mix(deep, bright, 0.75)[:3], 0.30), (*mix(bright, (0.95, 0.16, 0.34), 0.6)[:3], 0.35)], 3, facing=-out, flat=0.6)
    return m


def tubeworms():
    r = random.Random(5)
    m = Mesh()
    spots, tries = [], 0
    while len(spots) < 22 and tries < 6000:
        tries += 1
        a, d = r.uniform(0, TAU), 0.25 * math.sqrt(r.random())
        x, y = d * math.cos(a) * 1.2, d * math.sin(a) * 0.9
        if all(math.hypot(x - u, y - w) > 0.066 for u, w, _ in spots):
            spots.append((x, y, d / 0.25))
    for x, y, edge in spots:
        h = (1.03 - 0.52 * edge ** 1.5) * r.uniform(0.78, 1.0)
        lean = (x * r.uniform(0.3, 1.1) + r.uniform(-0.09, 0.09), y * r.uniform(0.3, 1.1) + r.uniform(-0.09, 0.09))
        m.add(tubeworm(r, h, r.uniform(0.022, 0.033), lean, (0.30, -0.10)), Matrix.Translation((x, y, 0.02)))
    # The knuckle of rock and dead tubes they are rooted in.
    m.add(rubble(r, 0.30, 11, 0.13))
    for _ in range(12):
        a, d = r.uniform(0, TAU), r.uniform(0.22, 0.34)
        foot = Vector((d * 1.1 * math.cos(a), d * 0.9 * math.sin(a), 0.02))
        tip = foot * r.uniform(1.0, 1.35) + UP * r.uniform(0.09, 0.24)
        g = r.uniform(0.013, 0.022)
        m.pipe([foot, tip, tip - UP * 0.03], [g, g * 1.1, g * 0.6], [(0.17, 0.14, 0.10), (0.55, 0.51, 0.43), (0.05, 0.03, 0.03)], 5)
    return ground_shade(m.object("reef_tubeworms", 75), 0.8, 0.30)


def basket(height, girth, around, rows, lean=(0, 0), pale=(0.72, 0.88, 0.92, 0.16)):
    """Venus' flower basket: a curved vase of glass threads woven in diamonds, open all the way through."""
    m = Mesh()
    bend = Vector((lean[0], lean[1], 0))
    outline = lambda t: girth * (0.40 + 0.64 * smooth(0, 0.55, t) - 0.12 * smooth(0.55, 0.92, t) + 0.24 * smooth(0.86, 1.0, t))
    thick = girth * 0.055

    def at(row, k, offset):
        t = row / rows
        a = TAU * k / around + 0.35 * t
        rr = outline(t) * (1 + 0.05 * math.sin(3 * a + 5 * t) + 0.05 * math.sin(9 * t + girth * 90)) + offset
        return Vector((math.cos(a) * rr, math.sin(a) * rr, height * t)) + bend * t * t

    tone = lambda t: mix((0.40, 0.42, 0.38), pale, 0.10 + 1.15 * t)
    shade = (0.16, 0.26, 0.30, 0.06)
    outer, inner = [], []
    for i in range(rows + 1):
        # Odd rows sit half a step further round, which turns the squares into diamonds.
        edge = 0.6 if i in (0, rows) else 1.0
        outer.append(m.ring([at(i, k + 0.5 * (i % 2), thick * edge) for k in range(around)], tone(i / rows)))
        inner.append(m.ring([at(i, k + 0.5 * (i % 2), -thick * edge) for k in range(around)], mix(tone(i / rows), shade, 0.5)))
    for i in range(rows - 1):
        for k in range(around):
            right = (k + i % 2) % around
            corners = ((i, k), (i + 1, right), (i + 2, k), (i + 1, (right - 1) % around))
            mid = k + 0.5 * (i % 2)
            hole = m.ring([at(i + 0.40, mid, 0), at(i + 1, mid + 0.335, 0), at(i + 1.60, mid, 0), at(i + 1, mid - 0.335, 0)], mix(tone(i / rows), shade, 0.25))
            for ring, flip in ((outer, False), (inner, True)):
                c = [ring[row][n] for row, n in corners]
                for q in range(4):
                    quad = (c[q], c[(q + 1) % 4], hole[(q + 1) % 4], hole[q])
                    m.face(*(reversed(quad) if flip else quad))
    # Close the zigzag rims between the outer and the inner threads.
    for k in range(around):
        for low, high, flip in ((0, 1, False), (rows, rows - 1, True)):
            right = (k + low % 2) % around
            for n, turn in ((right, flip), ((right - 1) % around, not flip)):
                quad = (outer[low][k], outer[high][n], inner[high][n], inner[low][k])
                m.face(*(quad if turn else reversed(quad)))
    return m


def fringe(r, radius, height, count, colour, width=0.004):
    """Glass threads that anchor a sponge in the mud."""
    m = Mesh()
    for i in range(count):
        a = TAU * i / count + r.uniform(-0.15, 0.15)
        d = Vector((math.cos(a), math.sin(a), 0))
        m.pipe([d * radius * 0.86 + UP * height, d * radius * 1.0 + UP * height * 0.45, d * radius * r.uniform(1.3, 1.9)], [width * 1.6, width * 1.4, width * 0.5], [colour, colour, mix(colour, SILT, 0.6)], 3)
    return m


def sponge():
    r = random.Random(12)
    m = Mesh()
    for (x, y), h, g, around, rows, lean, foot in (((0.02, 0.05), 0.82, 0.122, 11, 12, (0.13, 0.03), 0.08), ((-0.17, -0.05), 0.52, 0.086, 9, 8, (-0.12, -0.03), 0.06),
                                                   ((0.15, -0.13), 0.31, 0.064, 7, 5, (0.06, -0.06), 0.05)):
        m.add(basket(h, g, around, rows, lean), Matrix.Translation((x, y, foot)))
        m.add(fringe(r, g * 0.44, foot + 0.02, around, (0.62, 0.66, 0.62)), Matrix.Translation((x, y, 0)))
    # The pair of shrimps that move in when small and stay for life.
    for p, tilt in (((0.055, 0.045, 0.50), 0.6), ((0.03, 0.075, 0.44), -0.5)):
        m.pipe(bezier(Vector(p) + Vector((-0.022, 0, 0)), Vector(p) + Vector((0, 0, 0.018 * tilt + 0.008)), Vector(p) + Vector((0.022, 0, -0.006)), 3), [0, 0.0075, 0.0065, 0], [(1.0, 0.45, 0.25, 0.8)] * 4, 4)
    m.add(rubble(r, 0.19, 5, 0.066, (BASALT, SILT)))
    return ground_shade(m.object("reef_sponge", 80), 0.55, 0.12)


def seapen():
    """A sea pen: a fleshy quill standing in the mud, two rows of curved leaves with a comb of glowing polyps."""
    m = Mesh()
    r = random.Random(3)
    height, rows = 1.0, 14
    spine = lambda t: Vector((0.085 * math.sin(2.4 * t + 0.2) - 0.015, 0.05 * math.sin(1.5 * t) - 0.02, height * 0.985 * t))
    girth = lambda t: 0.034 + 0.05 * t if t < 0.10 else 0.039 - 0.019 * smooth(0.10, 0.26, t) if t < 0.26 else 0.020 - 0.015 * (t - 0.26) / 0.74
    flesh = lambda t: ramp(t, (0, (0.26, 0.17, 0.11)), (0.25, (0.56, 0.40, 0.27)), (0.5, (0.40, 0.42, 0.30, 0.10)), (1, (0.12, 0.62, 0.46, 0.45)))
    ts = [i / rows for i in range(rows + 1)]
    m.pipe([spine(t) for t in ts] + [spine(1.0) + UP * 0.015], [girth(t) for t in ts] + [0], [flesh(t) for t in ts] + [flesh(1)], 7)
    pairs, joints = 17, 7
    polyps, face, keel = (0.07, 1.0, 0.62, 0.9), (0.012, 0.30, 0.23, 0.35), (0.10, 0.16, 0.11, 0.05)
    for i in range(pairs):
        t = 0.27 + 0.70 * i / (pairs - 1)
        reach = 0.215 * math.sin(math.pi * (0.10 + 0.82 * (i / (pairs - 1)) ** 1.05)) ** 0.8 + 0.012
        for s in (-1, 1):
            a = r.uniform(-0.16, 0.16) + (-0.50 if s < 0 else math.pi + 0.50)
            out = Vector((math.cos(a), math.sin(a), 0))
            root = spine(t + (0.012 if s < 0 else 0)) + out * girth(t) * 0.7
            tip = root + out * reach + UP * reach * r.uniform(0.62, 0.82)
            path = bezier(root, root + out * reach * 0.70 - UP * reach * 0.10, tip, joints)
            across = Vector((-out.y, out.x, 0))
            rings, cols = [], []
            for j, p in enumerate(path[:-1]):
                u = j / joints
                rise = (path[j + 1] - path[max(0, j - 1)]).normalized().cross(across)
                rise = rise if rise.z > 0 else -rise
                wide = 0.034 * (0.35 + 0.75 * math.sin(math.pi * min(1, u * 0.85 + 0.12))) * (0.45 + 0.55 * reach / 0.22)
                comb = 1.12 if j % 2 else 0.74
                thin = 0.0050 + 0.004 * (1 - u)
                # Going round: upper edge, one flat side, keel, the other side.
                ring = [p + rise * wide * comb, p + across * thin * s, p - rise * wide * 0.40, p - across * thin * s]
                rings.append(ring if s < 0 else ring[:1] + ring[:0:-1])
                cols.append([mix(face, polyps, 0.35 + 0.65 * (j % 2)), face, keel, face])
            m.skin(rings + [[path[-1]]], cols + [polyps])
    m.turn([(0.080, 0.0), (0.055, 0.018), (0.026, 0.028)], [SILT, SILT, mix(SILT, BASALT, 0.3)], 9, lambda i, k: 1 + 0.10 * math.sin(k * 2.1 + i))
    return ground_shade(m.object("reef_seapen", 95), 0.55, 0.10)


BONE, NODE, BLUE = (0.74, 0.71, 0.62), (0.055, 0.030, 0.018), (0.06, 0.34, 1.0, 1.0)


def bamboo(r, height, radius, depth=5, spread=0.62, flat=0.45, glow=BLUE, bone=BONE, sides=6, prune=0.12):
    """Bamboo coral: chalky joints parted by dark horn, forking in two again and again like a candelabrum, every tip alight."""
    m = Mesh()
    joints = [1, 1] + [2] * (depth - 1)
    joint = height / (sum(joints) * 0.90 + 0.15)
    queue = [(Vector((0, 0, -0.01)), Vector((r.uniform(-0.12, 0.12), 0, 1)).normalized(), radius, 0)]
    while queue:
        at, d, girth, level = queue.pop(0)
        ring = max(4, sides - (level + 1) // 2)
        last_level = level == depth or (level > 2 and r.random() < prune)
        path, radii, cols = [at], [girth * 0.9], [NODE if level else bone]
        for i in range(joints[level]):
            u = (level + (i + 1) / joints[level]) / (depth + 1)
            g = max(radius * (1 - 0.86 * u ** 0.8), height * 0.0036)
            d = (d + UP * 0.26 + Vector((r.gauss(0, 0.10), r.gauss(0, 0.12 * flat), 0))).normalized()
            end = at + d * joint * r.uniform(0.80, 1.20)
            tint = mix(bone, (0.42, 0.58, 0.72), 0.7 * u)
            gap = min(0.10 * joint, girth * 0.9)
            path += [at + d * gap, end - d * gap]
            radii += [g * 1.12, g * 0.96]
            tip = last_level and i == joints[level] - 1
            cols += [tint, (*mix(tint, glow, 0.6)[:3], 0.45) if tip else tint]
            if tip:
                bulb = max(g * 1.55, height * 0.0066)
                path += [end, end + d * bulb * 1.3, end + d * bulb * 2.0]
                radii += [bulb, bulb * 0.85, 0]
                cols += [glow, glow, (*mix(glow, (0.8, 0.95, 1), 0.5)[:3], glow[3])]
            else:
                path.append(end); radii.append(g * 0.82); cols.append(NODE)
            for _ in range(1 if level > 1 else 0):
                # A polyp hugging the joint, a bead of light.
                a = r.uniform(0, TAU)
                n = (d.orthogonal().normalized() * math.cos(a) + d.cross(d.orthogonal().normalized()) * math.sin(a))
                m.blob(at.lerp(end, r.uniform(0.25, 0.75)) + n * g, height * 0.0068, (*glow[:3], 0.75 * glow[3]), 4, 2, 1.4, d)
            at = end
        m.pipe(path, radii, cols, ring)
        if not last_level:
            angle = spread * (1 - 0.11 * level)
            for s in (-1, 1):
                bend = Vector((s * math.tan(angle * r.uniform(0.75, 1.2)), r.uniform(-1, 1) * flat, 0))
                queue.append((at - d * g * 0.3, (d + bend).normalized(), g * 0.92, level + 1))
    return m


def coral():
    r = random.Random(27)
    m = bamboo(r, 1.38, 0.030, sides=7)
    m.turn([(0.125, 0.0), (0.085, 0.022), (0.046, 0.05), (0.025, 0.11)], [mix(BONE, SILT, 0.7), mix(BONE, SILT, 0.5), BONE, BONE], 10, lambda i, k: 1 + 0.16 * math.sin(k * 2.4) * (1 - i / 3))
    return ground_shade(m.object("reef_coral", 125), 0.5, 0.15)


def anemone(r, size, tentacles=(13, 13, 11), skin=(0.24, 0.085, 0.26), glow=(0.50, 0.16, 1.0), power=0.5, sides=14, joints=5):
    """Sea anemone of overall height `size`: a fleshy column, an oral disc and rings of curling tentacles."""
    m = Mesh()
    pale = mix(skin, (0.80, 0.66, 0.74), 0.30)
    seed = r.uniform(0, 50)
    body = [(0.345, 0.0), (0.30, 0.035), (0.235, 0.13), (0.225, 0.27), (0.265, 0.40), (0.325, 0.475), (0.305, 0.52), (0.14, 0.485), (0.055, 0.51), (0, 0.44)]
    cols = [mix(skin, SILT, 0.5), skin, mix(skin, pale, 0.4), pale, skin, mix(pale, glow, 0.35), (*mix(skin, glow, 0.5)[:3], 0.18), (*mix(skin, glow, 0.35)[:3], 0.10), pale, (0.05, 0.01, 0.05)]
    fold = lambda i, k: 1 + (0.045 * math.cos(k * math.pi) if 1 < i < 5 else 0) + 0.30 * wobble((math.cos(TAU * k / sides), math.sin(TAU * k / sides), seed), 1.2) * max(0, 1 - i / 4)
    m.turn([(a * size, b * size) for a, b in body], cols, sides, fold)
    base = mix(skin, glow, 0.55)
    for ring, count in enumerate(tentacles):
        for i in range(count):
            a = TAU * (i + 0.5 * (ring % 2)) / count + r.uniform(-0.12, 0.12)
            out = Vector((math.cos(a), math.sin(a), 0))
            swirl = Vector((-out.y, out.x, 0)) * r.uniform(-0.30, 0.42)
            length = size * (0.50, 0.55, 0.46)[ring] * r.uniform(0.80, 1.15)
            root = out * size * (0.300, 0.235, 0.150)[ring] + UP * size * (0.495, 0.495, 0.475)[ring]
            # Outer arms arch over and hang, the middle ones wave, the inner ones stand and curl inwards.
            rise, reach = ((0.10, 0.92), (0.52, 0.66), (0.84, 0.10))[ring]
            rise += r.uniform(-0.16, 0.16)
            elbow = root + (out * (0.55 * reach + 0.12) + UP * (0.55 + 0.35 * rise) + swirl * 0.2) * length * 0.75
            tip = root + (out * reach + UP * rise + swirl) * length
            path = bezier(root, elbow, tip, joints)
            thick = size * (0.026, 0.029, 0.026)[ring]
            rad = [thick * (1.05 - 0.55 * (j / joints) ** 1.4) for j in range(joints)] + [thick * 0.56, 0]
            path.append(path[-1] + (path[-1] - path[-2]).normalized() * thick * 0.55)
            shades = [(*mix(base, glow, j / joints)[:3], power * (0.25 + 0.75 * j / joints)) for j in range(joints)] + [(*mix(glow, (1, 0.72, 1), 0.35)[:3], min(1, power * 1.6))] * 2
            m.pipe(path, rad, shades, 4 if joints > 3 else 3)
    return m


def reef_anemone():
    r = random.Random(4)
    return ground_shade(anemone(r, 0.35, (15, 14, 11)).object("reef_anemone", 125), 0.6, 0.10)


def polyp(r, size, colour=(0.05, 0.80, 0.72), power=0.7, sides=6):
    """One button of an encrusting coral: a short cup with a glowing lip around a dark mouth."""
    m = Mesh()
    dark = mix(colour, (0.05, 0.05, 0.06), 0.8)
    m.turn([(0.66 * size, 0), (1.0 * size, 0.62 * size), (0.62 * size, 0.80 * size), (0, 0.42 * size)],
           [dark, (*colour[:3], power * 0.75), (*mix(colour, (0.7, 1.0, 0.95), 0.35)[:3], power), (*mix(colour, (0, 0.03, 0.05), 0.8)[:3], power * 0.15)], sides, lambda i, k: r.uniform(0.86, 1.14))
    return m


def mat():
    """An encrusting colony: a thin leathery skin draped over the rock, buttoned with clusters of polyps."""
    r = random.Random(15)
    m = Mesh()
    around, rings = 34, 6
    border = lambda a: 0.49 + 0.26 * wobble((math.cos(a) * 1.5, math.sin(a) * 1.5, 0), 1.0, 4) + 0.05 * wobble((math.cos(a) * 3, math.sin(a) * 3, 3), 1.0, 9)

    def top(x, y):
        a, d = math.atan2(y, x), math.hypot(x, y)
        u = min(1.0, d / border(a))
        lumps = 0.45 + 1.0 * wobble((x, y, 0), 4.6, 3) + 0.4 * wobble((x, y, 0), 10, 7)
        return (1 - u ** 5) * (0.020 + 0.100 * max(0.0, lumps) * (1 - u ** 2.2)), u

    ids = []
    for i in range(rings, 0, -1):
        pts, cols = [], []
        for k in range(around):
            a = TAU * (k + 0.5 * (i % 2)) / around
            d = border(a) * (i / rings) ** 0.80
            x, y = d * math.cos(a), d * math.sin(a)
            z, u = top(x, y)
            pts.append((x, y, z if i < rings else 0))
            c = mix((0.030, 0.095, 0.105), (0.15, 0.090, 0.12), 0.5 + 1.4 * wobble((x, y, 0), 4.2, 6))
            cols.append((*mix(c, (0.40, 0.36, 0.40), 0.5 * smooth(0.70, 0.90, u))[:3], 0.04))
        ids.append(m.ring(pts, cols))
        if len(ids) > 1:
            m.bridge(ids[-2], ids[-1])
    m.bridge(ids[-1], m.ring([(0, 0, top(0, 0)[0])], (0.06, 0.10, 0.12)))
    spots, tries = [], 0
    while len(spots) < 50 and tries < 12000:
        tries += 1
        a, u = r.uniform(0, TAU), math.sqrt(r.random()) * 0.90
        x, y = math.cos(a) * u * border(a), math.sin(a) * u * border(a)
        if wobble((x, y, 0), 3.4, 12) < 0.10:      # they crowd in some places and leave others bare
            continue
        size = r.uniform(0.013, 0.034)
        if all(math.hypot(x - q[0], y - q[1]) > (size + q[2]) * 1.02 for q in spots):
            spots.append((x, y, size))
    for x, y, size in spots:
        e = 0.03
        n = Vector((top(x - e, y)[0] - top(x + e, y)[0], top(x, y - e)[0] - top(x, y + e)[0], 2 * e)).normalized()
        hue = mix((0.02, 0.80, 0.66), (0.03, 0.52, 0.90), r.random())
        m.add(polyp(r, size, hue[:3]), frame(Vector((x, y, top(x, y)[0] - size * 0.12)), n, r.uniform(0, TAU)))
    return ground_shade(m.object("reef_mat", 75), 0.65, 0.06)


def build():
    pieces = [rock_a(), rock_b(), rock_c(), chimney(), tubeworms(), sponge(), seapen(), coral(), reef_anemone(), mat()]
    if os.environ.get("LAYOUT") == "1":
        x = 0.0
        for ob in pieces:
            half = max(abs(c[0]) for c in ob.bound_box)
            ob.location.x = x + half
            x += half * 2 + 0.25
        bpy.context.view_layer.update()
    return pieces
