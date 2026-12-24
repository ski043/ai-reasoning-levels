"""Builds Room 12 and bakes its lighting.

Everything is generated here from code: no model, texture or image is loaded.
Outputs public/room/room.glb and two lightmaps (the lamps, and the light that
comes in through the window). The app only needs those files; Blender is not
needed to build or run it.

    python blender/build_room.py --size 2048 --samples 768      (with the bpy module)
    blender -b -P blender/build_room.py -- --size 2048          (with Blender itself)

All coordinates below are the web app's: x right, y up, -z towards the window.
"""

import argparse
import math
import os
import random
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
parser = argparse.ArgumentParser()
parser.add_argument("--size", type=int, default=2048)
parser.add_argument("--samples", type=int, default=768)
parser.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "room"))
parser.add_argument("--no-bake", action="store_true")
args = parser.parse_args(argv)
os.makedirs(args.out, exist_ok=True)
random.seed(12)

TAU = math.tau
PI = math.pi


def V(x, y, z):
    return Vector((x, y, z))


def rot(rx=0.0, ry=0.0, rz=0.0):
    return (
        Matrix.Rotation(ry, 4, "Y")
        @ Matrix.Rotation(rx, 4, "X")
        @ Matrix.Rotation(rz, 4, "Z")
    )


def at(pos, rx=0.0, ry=0.0, rz=0.0):
    return Matrix.Translation(Vector(pos)) @ rot(rx, ry, rz)


# --------------------------------------------------------------------- builder


class Builder:
    """Collects polygons for one object."""

    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.mats = []
        self.uvs = []
        self.smooth = []

    def add(self, verts, faces, mat, matrix=None, uvs=None, smooth=True):
        base = len(self.verts)
        if matrix is None:
            self.verts.extend(Vector(v) for v in verts)
        else:
            self.verts.extend(matrix @ Vector(v) for v in verts)
        for i, face in enumerate(faces):
            self.faces.append([base + k for k in face])
            self.mats.append(mat)
            self.smooth.append(smooth)
            self.uvs.append(None if uvs is None else uvs[i])

    # -- primitives ---------------------------------------------------------

    def quad(self, p0, p1, p2, p3, mat, uv=None):
        self.add([p0, p1, p2, p3], [[0, 1, 2, 3]], mat, uvs=None if uv is None else [uv], smooth=False)

    def panel(self, center, width, height, mat, ry=0.0, rx=0.0):
        """A flat picture facing +z (before rotation), with 0..1 texture coordinates."""
        m = at(center, rx=rx, ry=ry)
        w, h = width / 2, height / 2
        self.add(
            [(-w, -h, 0), (w, -h, 0), (w, h, 0), (-w, h, 0)],
            [[0, 1, 2, 3]],
            mat,
            matrix=m,
            uvs=[[(0, 0), (1, 0), (1, 1), (0, 1)]],
            smooth=False,
        )

    def box(self, center, size, mat, r=0.0, seg=2, ry=0.0, rx=0.0, rz=0.0):
        """A box with rounded edges of radius r."""
        hx, hy, hz = (s / 2 for s in size)
        r = max(0.0, min(r, hx * 0.98, hy * 0.98, hz * 0.98))
        m = at(center, rx, ry, rz)

        def axis(h):
            if r <= 0:
                return [-h, h]
            inner = h - r
            arc = [r * math.tan(PI / 4 * i / seg) for i in range(seg + 1)]
            return [-inner - a for a in reversed(arc)] + [inner + a for a in arc]

        ax, ay, az = axis(hx), axis(hy), axis(hz)

        def round_point(p):
            if r <= 0:
                return p
            q = Vector(
                (
                    max(-(hx - r), min(hx - r, p.x)),
                    max(-(hy - r), min(hy - r, p.y)),
                    max(-(hz - r), min(hz - r, p.z)),
                )
            )
            d = p - q
            return q + d.normalized() * r if d.length > 1e-9 else p

        index = {}
        verts = []
        faces = []

        def vid(p):
            p = round_point(p)
            key = (round(p.x, 5), round(p.y, 5), round(p.z, 5))
            if key not in index:
                index[key] = len(verts)
                verts.append(p)
            return index[key]

        sides = [
            (ax, ay, lambda u, v: Vector((u, v, hz)), False),
            (ax, ay, lambda u, v: Vector((u, v, -hz)), True),
            (az, ay, lambda u, v: Vector((hx, v, u)), True),
            (az, ay, lambda u, v: Vector((-hx, v, u)), False),
            (ax, az, lambda u, v: Vector((u, hy, v)), True),
            (ax, az, lambda u, v: Vector((u, -hy, v)), False),
        ]
        for us, vs, point, flip in sides:
            for i in range(len(us) - 1):
                for j in range(len(vs) - 1):
                    ids = [
                        vid(point(us[i], vs[j])),
                        vid(point(us[i + 1], vs[j])),
                        vid(point(us[i + 1], vs[j + 1])),
                        vid(point(us[i], vs[j + 1])),
                    ]
                    if flip:
                        ids.reverse()
                    unique = list(dict.fromkeys(ids))
                    if len(unique) >= 3:
                        faces.append(unique)
        self.add(verts, faces, mat, matrix=m, smooth=r > 0)

    def grid(self, fn, nu, nv, mat, flip=False, wrap_u=False, uv=False, matrix=None, smooth=True):
        """A surface from fn(u, v) with u, v in 0..1. Its front faces du x dv."""
        columns = nu if wrap_u else nu + 1
        verts = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(columns)]
        faces, uvs = [], []
        for j in range(nv):
            for i in range(nu):
                i1 = (i + 1) % columns if wrap_u else i + 1
                face = [j * columns + i, j * columns + i1, (j + 1) * columns + i1, (j + 1) * columns + i]
                coords = [(i / nu, j / nv), ((i + 1) / nu, j / nv), ((i + 1) / nu, (j + 1) / nv), (i / nu, (j + 1) / nv)]
                if flip:
                    face.reverse()
                    coords.reverse()
                faces.append(face)
                uvs.append(coords)
        self.add(verts, faces, mat, matrix=matrix, uvs=uvs if uv else None, smooth=smooth)

    def lathe(self, origin, profile, mat, n=32, rx=0.0, ry=0.0, rz=0.0, sweep=TAU, matrix=None):
        """Turns a profile of (radius, height) pairs around the vertical axis."""
        m = matrix if matrix is not None else at(origin, rx, ry, rz)
        closed = abs(sweep - TAU) < 1e-6
        columns = n if closed else n + 1
        verts = []
        for radius, height in profile:
            for i in range(columns):
                a = sweep * i / n
                verts.append(Vector((radius * math.cos(a), height, radius * math.sin(a))))
        faces = []
        for j in range(len(profile) - 1):
            for i in range(n):
                i1 = (i + 1) % columns if closed else i + 1
                faces.append([j * columns + i, (j + 1) * columns + i, (j + 1) * columns + i1, j * columns + i1])
        self.add(verts, faces, mat, matrix=m, smooth=True)

    def cylinder(self, p0, p1, r0, r1, mat, n=20, caps=True):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        length = d.length
        if length < 1e-6:
            return
        m = Matrix.Translation(p0) @ Vector((0, 1, 0)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        profile = [(r0, 0), (r1, length)]
        if caps:
            profile = [(0.0001, 0), (r0, 0), (r0, 0), (r1, length), (r1, length), (0.0001, length)]
        self.lathe((0, 0, 0), profile, mat, n=n, matrix=m)

    def tube(self, points, radius, mat, n=8):
        pts = [Vector(p) for p in points]
        radii = radius if isinstance(radius, (list, tuple)) else [radius] * len(pts)
        tangents = []
        for i in range(len(pts)):
            a = pts[max(i - 1, 0)]
            b = pts[min(i + 1, len(pts) - 1)]
            tangents.append((b - a).normalized())
        normal = tangents[0].orthogonal().normalized()
        verts = []
        for i, p in enumerate(pts):
            t = tangents[i]
            normal = (normal - t * normal.dot(t)).normalized()
            binormal = t.cross(normal)
            for k in range(n):
                a = TAU * k / n
                verts.append(p + (normal * math.cos(a) + binormal * math.sin(a)) * radii[i])
        faces = []
        for i in range(len(pts) - 1):
            for k in range(n):
                k1 = (k + 1) % n
                faces.append([i * n + k, i * n + k1, (i + 1) * n + k1, (i + 1) * n + k])
        faces.append([k for k in reversed(range(n))])
        faces.append([(len(pts) - 1) * n + k for k in range(n)])
        self.add(verts, faces, mat)

    def torus(self, center, big, small, mat, normal=(0, 0, 1), n=64, m=10):
        axis = Vector(normal).normalized()
        mat4 = Matrix.Translation(Vector(center)) @ Vector((0, 1, 0)).rotation_difference(axis).to_matrix().to_4x4()
        profile = []
        for j in range(m + 1):
            a = -TAU * j / m
            profile.append((big + small * math.cos(a), -small * math.sin(a)))
        self.lathe((0, 0, 0), profile[::1], mat, n=n, matrix=mat4)

    def ball(self, center, radii, mat, nu=20, nv=14, ry=0.0, rx=0.0, rz=0.0):
        if not isinstance(radii, (tuple, list)):
            radii = (radii, radii, radii)
        a, b, c = radii
        profile = []
        for j in range(nv + 1):
            t = -PI / 2 + PI * j / nv
            profile.append((max(math.cos(t), 0.0005), math.sin(t)))
        m = at(center, rx, ry, rz) @ Matrix.Diagonal((a, b, c, 1))
        self.lathe((0, 0, 0), profile, mat, n=nu, matrix=m)

    # -- output -------------------------------------------------------------

    def build(self, materials, pivot=(0, 0, 0)):
        pivot = Vector(pivot)

        def to_blender(v):
            return Vector((v.x, -v.z, v.y))

        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([to_blender(v - pivot) for v in self.verts], [], self.faces)
        names = list(dict.fromkeys(self.mats))
        for name in names:
            mesh.materials.append(materials[name])
        for i, poly in enumerate(mesh.polygons):
            poly.material_index = names.index(self.mats[i])
            poly.use_smooth = self.smooth[i]
        uv = mesh.uv_layers.new(name="UVMap")
        for i, poly in enumerate(mesh.polygons):
            coords = self.uvs[i]
            if coords is None:
                # Box projection in metres, so tiled textures keep one scale everywhere.
                pts = [self.verts[k] for k in self.faces[i]]
                n = Vector((0, 0, 0))
                for a, b in zip(pts, pts[1:] + pts[:1]):
                    n.x += (a.y - b.y) * (a.z + b.z)
                    n.y += (a.z - b.z) * (a.x + b.x)
                    n.z += (a.x - b.x) * (a.y + b.y)
                ax = max(range(3), key=lambda k: abs(n[k]))
                if ax == 1:
                    coords = [(p.x, p.z) for p in pts]
                elif ax == 0:
                    coords = [(p.z, p.y) for p in pts]
                else:
                    coords = [(p.x, p.y) for p in pts]
            for loop, co in zip(poly.loop_indices, coords):
                uv.data[loop].uv = co
        mesh.validate(clean_customdata=False)
        mesh.set_sharp_from_angle(angle=math.radians(42))
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = to_blender(pivot)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# ------------------------------------------------------------------- materials

# name: (albedo, metallic, roughness, emission strength in the lamps bake)
MATERIALS = {
    "floor": ((0.17, 0.085, 0.035), 0, 0.45, 0),
    "walnut": ((0.095, 0.042, 0.02), 0, 0.45, 0),
    "walnut_dark": ((0.045, 0.02, 0.011), 0, 0.5, 0),
    "teal": ((0.022, 0.095, 0.105), 0, 0.85, 0),
    "ceiling": ((0.018, 0.035, 0.065), 0, 0.9, 0),
    "velvet_red": ((0.2, 0.012, 0.022), 0, 0.9, 0),
    "velvet_teal": ((0.012, 0.085, 0.09), 0, 0.9, 0),
    "linen": ((0.62, 0.55, 0.43), 0, 0.95, 0),
    "paper": ((0.65, 0.56, 0.38), 0, 0.9, 0),
    "leather": ((0.13, 0.05, 0.02), 0, 0.6, 0),
    "rug": ((0.12, 0.055, 0.05), 0, 1.0, 0),
    "ceramic": ((0.6, 0.62, 0.62), 0, 0.2, 0),
    "plant": ((0.025, 0.12, 0.045), 0, 0.7, 0),
    "black": ((0.012, 0.012, 0.015), 0, 0.35, 0),
    "book_red": ((0.16, 0.02, 0.02), 0, 0.6, 0),
    "book_green": ((0.02, 0.09, 0.05), 0, 0.6, 0),
    "book_blue": ((0.02, 0.04, 0.13), 0, 0.6, 0),
    "book_tan": ((0.28, 0.16, 0.06), 0, 0.6, 0),
    "brass": ((0.72, 0.5, 0.21), 1, 0.3, 0),
    "brass_dark": ((0.3, 0.2, 0.09), 1, 0.45, 0),
    "iron": ((0.09, 0.09, 0.1), 0.8, 0.5, 0),
    "red_lacquer": ((0.55, 0.006, 0.006), 0, 0.12, 0),
    "shade": ((0.9, 0.6, 0.3), 0, 0.7, 3.0),
    "bulb": ((1.0, 0.75, 0.45), 0, 0.5, 7.0),
    "green_glass": ((0.01, 0.16, 0.08), 0, 0.1, 0.25),
    "lantern_glass": ((1.0, 0.72, 0.4), 0, 0.2, 2.0),
    "hall_glass": ((0.12, 0.01, 0.008), 0, 0.1, 0.4),
    # pictures, drawn by the app
    "art_rules": ((0.6, 0.52, 0.36), 0, 0.9, 0),
    "art_postcard": ((0.6, 0.52, 0.36), 0, 0.9, 0),
    "art_card": ((0.7, 0.64, 0.5), 0, 0.9, 0),
    "art_eye": ((0.55, 0.48, 0.34), 0, 0.9, 0),
    "art_body": ((0.55, 0.48, 0.34), 0, 0.9, 0),
    "art_chart": ((0.5, 0.45, 0.3), 0, 0.9, 0),
    "art_gauge": ((0.6, 0.55, 0.4), 0, 0.5, 0),
    "art_clock": ((0.65, 0.6, 0.45), 0, 0.5, 0),
    "art_plaque": ((0.4, 0.28, 0.1), 0, 0.5, 0),
    "art_switch": ((0.4, 0.28, 0.1), 0, 0.5, 0),
    "art_number": ((0.4, 0.28, 0.1), 0, 0.5, 0),
    "art_ledger": ((0.65, 0.57, 0.4), 0, 0.9, 0),
    "art_globe": ((0.3, 0.26, 0.16), 0, 0.5, 0),
    "art_rug": ((0.14, 0.07, 0.06), 0, 1.0, 0),
}


def make_materials():
    result = {}
    for name, (color, metallic, roughness, emission) in MATERIALS.items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (*color, 1)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if emission:
            bsdf.inputs["Emission Color"].default_value = (1.0, 0.68, 0.36, 1) if name != "green_glass" else (0.1, 0.9, 0.45, 1)
            bsdf.inputs["Emission Strength"].default_value = emission
        result[name] = mat
    return result


static = Builder("static")
metal = Builder("metal")
glow = Builder("glow")

# ------------------------------------------------------------------ room shell

PLAN = [(-2.6, -3.2), (2.6, -3.2), (3.6, -2.2), (3.6, 2.4), (2.6, 3.4), (-2.6, 3.4), (-3.6, 2.4), (-3.6, -2.2)]
CENTER = (0.0, 0.1)
H = 3.5
COVE_RISE = 0.78
COVE_INSET = 1.35
HOLE = (0.0, 1.9)
HOLE_R = 1.35
RAIL = 1.1


def wall_frame(i):
    """Start point, unit direction, inward normal and length of wall i."""
    a = Vector((PLAN[i][0], 0, PLAN[i][1]))
    b = Vector((PLAN[(i + 1) % 8][0], 0, PLAN[(i + 1) % 8][1]))
    d = b - a
    length = d.length
    d.normalize()
    n = d.cross(Vector((0, 1, 0)))
    return a, d, n, length


def on_wall(i, s, y, out=0.0):
    a, d, n, _ = wall_frame(i)
    return a + d * s + n * out + Vector((0, y, 0))


def wall_yaw(i):
    _, _, n, _ = wall_frame(i)
    return math.atan2(n.x, n.z)


def shell():
    # floor, facing up
    static.add([(x, 0, z) for x, z in PLAN], [list(reversed(range(8)))], "floor", smooth=False)

    for i in range(1, 8):
        a, d, n, length = wall_frame(i)
        up = Vector((0, 1, 0))
        b = a + d * length
        static.quad(a, b, b + up * RAIL, a + up * RAIL, "walnut")
        static.quad(a + up * RAIL, b + up * RAIL, b + up * H, a + up * H, "teal")
        # raised wooden panels
        count = max(1, round(length / 0.78))
        width = length / count
        for k in range(count):
            center = on_wall(i, width * (k + 0.5), 0.6, 0.012)
            static.box(center, (width - 0.16, 0.74, 0.024), "walnut_dark", r=0.01, ry=wall_yaw(i))
            static.box(center + n * 0.016, (width - 0.28, 0.62, 0.012), "walnut", r=0.005, ry=wall_yaw(i))

    # the window wall: a ring of quads from the round opening out to the wall edges
    x0, x1, y0, y1 = -2.6, 2.6, 0.0, H
    cx, cy = HOLE
    angles = {TAU * k / 128 for k in range(128)}
    for corner in [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]:
        angles.add(math.atan2(corner[1] - cy, corner[0] - cx) % TAU)
    angles = sorted(angles)

    def edge(a):
        dx, dy = math.cos(a), math.sin(a)
        t = 1e9
        if dx > 1e-9:
            t = min(t, (x1 - cx) / dx)
        if dx < -1e-9:
            t = min(t, (x0 - cx) / dx)
        if dy > 1e-9:
            t = min(t, (y1 - cy) / dy)
        if dy < -1e-9:
            t = min(t, (y0 - cy) / dy)
        return (cx + dx * t, cy + dy * t)

    for k, a in enumerate(angles):
        b = angles[(k + 1) % len(angles)]
        i0 = (cx + HOLE_R * math.cos(a), cy + HOLE_R * math.sin(a))
        i1 = (cx + HOLE_R * math.cos(b), cy + HOLE_R * math.sin(b))
        o0, o1 = edge(a), edge(b)
        static.quad((*i0, -3.2), (*o0, -3.2), (*o1, -3.2), (*i1, -3.2), "walnut")

    # deep brass reveal of the porthole
    def reveal(u, v):
        a = TAU * u
        return Vector((cx + HOLE_R * math.cos(a), cy + HOLE_R * math.sin(a), -3.2 - 0.36 * v))

    metal.grid(reveal, 128, 2, "brass_dark", wrap_u=True)
    metal.torus((cx, cy, -3.19), HOLE_R + 0.035, 0.055, "brass", n=128, m=12)
    metal.torus((cx, cy, -3.47), HOLE_R - 0.01, 0.045, "brass_dark", n=128)

    def flange(u, v):
        a = TAU * u
        r = HOLE_R + 0.06 + 0.2 * v
        return Vector((cx + r * math.cos(a), cy + r * math.sin(a), -3.165))

    metal.grid(flange, 128, 1, "brass", flip=True, wrap_u=True)
    metal.torus((cx, cy, -3.17), HOLE_R + 0.27, 0.035, "brass", n=128)
    for k in range(32):
        a = TAU * (k + 0.5) / 32
        r = HOLE_R + 0.17
        metal.ball((cx + r * math.cos(a), cy + r * math.sin(a), -3.162), (0.028, 0.028, 0.022), "brass", nu=10, nv=6)
    for k in range(4):
        a = PI / 4 + PI / 2 * k
        r = HOLE_R + 0.3
        p = Vector((cx + r * math.cos(a), cy + r * math.sin(a), -3.13))
        metal.cylinder(p + V(0, 0, -0.07), p + V(0, 0, 0.02), 0.05, 0.05, "brass_dark", n=12)
        tangent = V(-math.sin(a), math.cos(a), 0)
        metal.cylinder(p - tangent * 0.11, p + tangent * 0.11, 0.018, 0.018, "brass", n=8)
        metal.ball(p - tangent * 0.11, 0.028, "brass", nu=10, nv=8)
        metal.ball(p + tangent * 0.11, 0.028, "brass", nu=10, nv=8)


def ceiling():
    def ring(t):
        inset = COVE_INSET * (1 - math.cos(t * PI / 2))
        y = H + COVE_RISE * math.sin(t * PI / 2)
        sx = 1 - inset / 3.6
        sz = 1 - inset / 3.3
        return [Vector((CENTER[0] + (x - CENTER[0]) * sx, y, CENTER[1] + (z - CENTER[1]) * sz)) for x, z in PLAN]

    steps = 10
    rings = [ring(k / steps) for k in range(steps + 1)]
    verts = [p for r in rings for p in r]
    faces = []
    for k in range(steps):
        for i in range(8):
            j = (i + 1) % 8
            faces.append([k * 8 + i, k * 8 + j, (k + 1) * 8 + j, (k + 1) * 8 + i])
    faces.append([steps * 8 + i for i in range(8)])
    static.add(verts, faces, "ceiling", smooth=False)

    top = H + COVE_RISE
    hub = Vector((CENTER[0], top - 0.03, CENTER[1]))
    metal.torus(hub, 0.42, 0.04, "brass", normal=(0, 1, 0))
    metal.torus(hub, 0.3, 0.015, "brass", normal=(0, 1, 0))
    metal.cylinder(hub + V(0, 0.03, 0), hub + V(0, -0.02, 0), 0.14, 0.11, "brass_dark")
    for i in range(8):
        points = [r[i] + (hub - r[i]).normalized() * 0.02 + V(0, -0.02, 0) for r in rings]
        end = points[-1]
        inner = hub + (end - hub).normalized() * 0.42
        points += [end.lerp(inner, f) for f in (0.5, 1.0)]
        metal.tube(points, 0.032, "brass_dark", n=8)
    # cornice and the brass pipe that runs around the room
    for i in range(8):
        a, d, n, length = wall_frame(i)
        yaw = wall_yaw(i)
        static.box(on_wall(i, length / 2, H - 0.06, 0.035), (length + 0.03, 0.12, 0.07), "walnut_dark", r=0.015, ry=yaw)
        metal.tube([on_wall(i, s, H - 0.135, 0.02) for s in (0, length)], 0.009, "brass")
        metal.tube([on_wall(i, s, H - 0.25, 0.09) for s in (0.04, length - 0.04)], 0.03, "brass_dark", n=10)
        for s in (0.25, length - 0.25):
            p = on_wall(i, s, H - 0.25, 0.09)
            metal.cylinder(p - d * 0.025, p + d * 0.025, 0.046, 0.046, "brass", n=14)
        if i:
            metal.tube([on_wall(i, s, RAIL, 0.02) for s in (0.0, length)], 0.018, "brass")
            static.box(on_wall(i, length / 2, 0.06, 0.022), (length, 0.12, 0.045), "walnut_dark", r=0.008, ry=yaw)
    # the rail and two tall panels either side of the porthole
    for s0, s1 in ((0.0, 0.92), (4.28, 5.2)):
        metal.tube([on_wall(0, s0, RAIL, 0.02), on_wall(0, s1, RAIL, 0.02)], 0.018, "brass")
    for x in (-2.18, 2.18):
        for y, h in ((0.6, 0.74), (2.12, 1.7)):
            static.box((x, y, -3.188), (0.6, h, 0.024), "walnut_dark", r=0.01)
            static.box((x, y, -3.172), (0.46, h - 0.14, 0.012), "walnut", r=0.005)


def valve(center, normal):
    n = Vector(normal).normalized()
    c = Vector(center)
    metal.torus(c, 0.1, 0.014, "red_lacquer", normal=n, n=32)
    side = n.orthogonal().normalized()
    other = n.cross(side)
    for v in (side, other):
        metal.cylinder(c - v * 0.1, c + v * 0.1, 0.008, 0.008, "red_lacquer", n=8)
    metal.cylinder(c, c - n * 0.1, 0.022, 0.022, "brass", n=12)


# ------------------------------------------------------------------- furniture


def turned_leg(b, x, z, height, radius, mat="walnut_dark"):
    profile = [
        (0.001, 0),
        (radius * 0.55, 0.0),
        (radius * 0.75, height * 0.06),
        (radius * 0.45, height * 0.14),
        (radius * 0.6, height * 0.4),
        (radius * 1.0, height * 0.68),
        (radius * 0.7, height * 0.78),
        (radius * 1.0, height * 0.86),
        (radius * 1.0, height),
        (0.001, height),
    ]
    b.lathe((x, 0, z), profile, mat, n=14)


def pillow(center, size, mat, ry=0.0, rz=0.0, rx=0.0, seed=0):
    sx, sy, sz = (s / 2 for s in size)
    m = at(center, rx, ry, rz)

    def sign_pow(v, e):
        return math.copysign(abs(v) ** e, v)

    def fn(u, v):
        a = TAU * u
        t = -PI / 2 + PI * v
        x = sx * sign_pow(math.cos(t), 0.6) * sign_pow(math.cos(a), 0.45)
        z = sz * sign_pow(math.cos(t), 0.6) * sign_pow(math.sin(a), 0.45)
        pinch = 1 - 0.55 * (abs(x / sx) ** 6 + abs(z / sz) ** 6) / 2
        y = sy * sign_pow(math.sin(t), 0.9) * pinch
        y += noise.noise(Vector((x * 7 + seed, z * 7, t))) * 0.012
        return m @ Vector((x, y, z))

    static.grid(fn, 40, 18, mat, flip=True, wrap_u=True)


def window_seat():
    static.box((0, 0.17, -2.92), (3.5, 0.34, 0.56), "walnut", r=0.02)
    for k in range(4):
        static.box((-1.29 + k * 0.86, 0.17, -2.63), (0.7, 0.22, 0.02), "walnut_dark", r=0.008)
    for k in range(3):
        static.box((-1.14 + k * 1.14, 0.405, -2.91), (1.12, 0.13, 0.55), "velvet_teal", r=0.055, seg=3)
    for x in (-1.62, 1.62):
        static.lathe((x, 0.585, -3.14), [(0.001, 0), (0.1, 0.0), (0.12, 0.04), (0.12, 0.48), (0.1, 0.52), (0.001, 0.52)], "velvet_red", rx=PI / 2)
    pillow((-1.2, 0.62, -3.0), (0.42, 0.13, 0.38), "velvet_red", rx=1.15, seed=3)
    pillow((1.17, 0.61, -3.02), (0.4, 0.12, 0.36), "linen", rx=1.2, ry=-0.15, seed=9)


BED = dict(x0=-3.5, x1=-1.3, z0=-1.5, z1=0.3)


def bed():
    x0, x1, z0, z1 = BED["x0"], BED["x1"], BED["z0"], BED["z1"]
    zc = (z0 + z1) / 2
    static.box(((x0 + x1) / 2, 0.29, zc), (x1 - x0, 0.2, z1 - z0), "walnut", r=0.025)
    for x in (x0 + 0.06, x1 - 0.06):
        for z in (z0 + 0.06, z1 - 0.06):
            turned_leg(static, x, z, 0.2, 0.06)
            metal.cylinder((x, 0.38, z), (x, 2.42, z), 0.024, 0.024, "brass", n=12)
            metal.ball((x, 2.47, z), 0.055, "brass", nu=14, nv=10)
    for z in (z0 + 0.06, z1 - 0.06):
        metal.cylinder((x0 + 0.06, 2.42, z), (x1 - 0.06, 2.42, z), 0.018, 0.018, "brass", n=10)
    for x in (x0 + 0.06, x1 - 0.06):
        metal.cylinder((x, 2.42, z0 + 0.06), (x, 2.42, z1 - 0.06), 0.018, 0.018, "brass", n=10)
    static.box(((x0 + x1) / 2 + 0.02, 0.48, zc), (x1 - x0 - 0.12, 0.2, z1 - z0 - 0.1), "linen", r=0.075, seg=3)

    # buttoned headboard with an arched top
    width = z1 - z0 - 0.12

    def head(u, v):
        z = zc - width / 2 + width * u
        s = (u - 0.5) * 2
        top = 1.45 + 0.22 * math.cos(s * PI / 2) ** 0.7
        y = 0.45 + (top - 0.45) * v
        cell_u = (u * 6 + (0.5 if int(v * 4) % 2 else 0)) % 1
        cell_v = (v * 4) % 1
        puff = (math.sin(PI * cell_u) * math.sin(PI * cell_v)) ** 0.45
        border = min(1.0, min(u, 1 - u) * 14, min(v, 1 - v) * 10)
        x = x0 + 0.05 + border * (0.035 + 0.045 * puff)
        return Vector((x, y, z))

    static.grid(head, 72, 48, "velvet_red", flip=True)
    for row in range(1, 4):
        for k in range(1, 6):
            z = zc - width / 2 + width * (k + (0.5 if row % 2 else 0)) / 6
            if z < zc + width / 2 - 0.05:
                static.ball((x0 + 0.092, 0.45 + 1.1 * row / 4, z), 0.021, "velvet_red", nu=8, nv=6)
    arch = []
    for k in range(33):
        u = k / 32
        s = (u - 0.5) * 2
        top = 1.45 + 0.22 * math.cos(s * PI / 2) ** 0.7
        arch.append((x0 + 0.07, top + 0.02, zc - width / 2 + width * u))
    static.tube([(x0 + 0.07, 0.4, arch[0][2])] + arch + [(x0 + 0.07, 0.4, arch[-1][2])], 0.042, "walnut", n=10)
    static.box((x1 - 0.02, 0.5, zc), (0.07, 0.3, z1 - z0), "walnut", r=0.025)

    # the quilt, draped over the mattress
    qx0, qx1 = x0 + 0.68, x1 - 0.04
    half = (z1 - z0) / 2 - 0.05

    def quilt(u, v):
        x = qx0 + (qx1 - qx0) * u
        s = (v - 0.5) * 2
        reach = half + 0.24
        d = abs(s) * reach
        sgn = 1 if s > 0 else -1
        if d <= half - 0.05:
            z, y = zc + sgn * d, 0.63
        else:
            over = d - (half - 0.05)
            bend = min(over / 0.09, 1.0)
            z = zc + sgn * (half - 0.05 + 0.085 * math.sin(bend * PI / 2) + 0.015 * max(over - 0.09, 0))
            y = 0.63 - 0.075 * (1 - math.cos(bend * PI / 2)) - max(over - 0.09, 0) * 0.95
        fold = noise.noise(Vector((x * 2.4, s * 2.2, 0.3))) * 0.035 + noise.noise(Vector((x * 7, s * 6, 1.7))) * 0.012
        y += fold * (1.0 if d <= half else 0.4)
        z += sgn * (noise.noise(Vector((x * 9, y * 3, 5.0))) * 0.022 if d > half else 0)
        return Vector((x, y, z))

    static.grid(quilt, 70, 70, "velvet_red", flip=True)
    static.box((qx0 + 0.02, 0.645, zc), (0.19, 0.045, z1 - z0 - 0.08), "linen", r=0.02)
    pillow((x0 + 0.38, 0.68, zc - 0.4), (0.42, 0.2, 0.66), "linen", rz=0.28, seed=1)
    pillow((x0 + 0.38, 0.68, zc + 0.4), (0.42, 0.2, 0.66), "linen", rz=0.28, seed=5)
    pillow((x0 + 0.6, 0.72, zc + 0.05), (0.2, 0.13, 0.46), "velvet_teal", rz=0.6, seed=7)
    # a folded blanket at the foot
    static.box((x1 - 0.34, 0.665, zc), (0.34, 0.05, z1 - z0 - 0.04), "velvet_teal", r=0.022)

    # curtains gathered at the head posts, and a short valance
    def curtain(cz, direction):
        def fn(u, v):
            y = 0.32 + 2.08 * v
            tie = math.exp(-((y - 1.15) ** 2) / 0.05)
            spread = 0.34 * (1 - 0.62 * tie) * (1.0 - 0.15 * (1 - v))
            z = cz + direction * spread * u
            x = x0 + 0.1 + 0.045 * math.sin(u * PI * 7) * (1 - 0.5 * tie) + 0.02 * u
            return Vector((x, y, z))

        static.grid(fn, 42, 36, "velvet_red", flip=direction > 0)
        static.grid(lambda u, v: fn(u, v) + V(-0.008, 0, 0), 42, 36, "velvet_red", flip=direction < 0)
        metal.torus((x0 + 0.13, 1.15, cz + direction * 0.07), 0.075, 0.012, "brass", normal=(0.15, 1, 0))

    curtain(z0 + 0.09, 1)
    curtain(z1 - 0.09, -1)
    for z, face in ((z1 - 0.045, 1), (z0 + 0.045, -1)):
        def valance(u, v, z=z, face=face):
            x = x0 + 0.08 + (x1 - x0 - 0.16) * u
            drop = 0.17 + 0.07 * abs(math.sin(u * PI * 5))
            return Vector((x, 2.42 - drop * (1 - v), z + face * 0.018 * math.sin(u * PI * 34)))

        static.grid(valance, 100, 6, "velvet_red", flip=face < 0)

    # the reservation card
    static.box((-2.42, 0.69, -0.6), (0.02, 0.012, 0.36), "brass_dark", r=0.002)
    static.panel((-2.425, 0.805, -0.6), 0.34, 0.23, "art_card", ry=PI / 2, rx=-0.28)
    static.panel((-2.43, 0.805, -0.6), 0.34, 0.23, "paper", ry=-PI / 2, rx=0.28)


def nightstand():
    x, z = -3.25, 0.75
    static.box((x, 0.6, z), (0.52, 0.06, 0.52), "walnut", r=0.015)
    static.box((x, 0.49, z), (0.44, 0.16, 0.44), "walnut_dark", r=0.01)
    metal.ball((x + 0.232, 0.49, z), 0.022, "brass")
    for dx in (-0.2, 0.2):
        for dz in (-0.2, 0.2):
            turned_leg(static, x + dx, z + dz, 0.46, 0.032)
    metal.lathe((x - 0.08, 0.63, z - 0.02), [(0.001, 0), (0.11, 0), (0.1, 0.02), (0.035, 0.05), (0.018, 0.12), (0.035, 0.18), (0.012, 0.24), (0.012, 0.36), (0.001, 0.36)], "brass")
    glow.lathe((x - 0.08, 0.92, z - 0.02), [(0.17, 0), (0.168, 0.01), (0.105, 0.2), (0.103, 0.21)], "shade", n=36)
    metal.torus((x - 0.08, 0.92, z - 0.02), 0.17, 0.007, "brass", normal=(0, 1, 0), n=36)
    metal.torus((x - 0.08, 1.125, z - 0.02), 0.105, 0.006, "brass", normal=(0, 1, 0), n=36)
    glow.ball((x - 0.08, 1.0, z - 0.02), 0.035, "bulb", nu=10, nv=8)
    static.panel((x + 0.1, 0.632, z + 0.08), 0.24, 0.16, "art_postcard", rx=-PI / 2, ry=0.35)
    static.box((x + 0.1, 0.645, z - 0.14), (0.14, 0.03, 0.19), "book_blue", r=0.006, ry=0.4)


def bonsai():
    x, z = -3.0, -2.1
    static.lathe((x, 0, z), [(0.001, 0), (0.22, 0), (0.21, 0.04), (0.06, 0.08), (0.045, 0.4), (0.07, 0.62), (0.25, 0.66), (0.26, 0.7), (0.001, 0.7)], "walnut")
    static.lathe((x, 0.7, z), [(0.001, 0), (0.1, 0), (0.135, 0.07), (0.14, 0.085), (0.12, 0.08), (0.001, 0.07)], "ceramic")
    trunk = [(x, 0.77, z), (x + 0.03, 0.86, z), (x - 0.035, 0.94, z + 0.02), (x + 0.01, 1.02, z), (x + 0.05, 1.07, z - 0.01)]
    static.tube(trunk, [0.035, 0.027, 0.02, 0.013, 0.008], "walnut_dark")
    static.tube([(x - 0.02, 0.92, z), (x - 0.1, 0.96, z + 0.03)], [0.012, 0.006], "walnut_dark")
    for cx, cy, cz, r in [(0.05, 1.09, -0.01, 0.085), (-0.1, 0.98, 0.04, 0.07), (0.1, 1.0, 0.03, 0.055), (-0.02, 1.13, 0.01, 0.06)]:
        for _ in range(46):
            a, b = random.uniform(0, TAU), random.uniform(-1, 1)
            s = r * random.random() ** 0.4
            p = (x + cx + s * math.cos(a) * math.sqrt(1 - b * b), cy + s * b * 0.45, z + cz + s * math.sin(a) * math.sqrt(1 - b * b))
            static.ball(p, (0.022, 0.009, 0.022), "plant", nu=6, nv=4, ry=random.uniform(0, 3), rx=random.uniform(-0.4, 0.4))


def desk():
    static.box((3.19, 0.765, -0.45), (0.72, 0.055, 1.64), "walnut", r=0.012)
    for x in (2.89, 3.49):
        for z in (-1.2, 0.3):
            turned_leg(static, x, z, 0.74, 0.04)
    static.box((3.21, 0.67, -0.45), (0.6, 0.13, 1.5), "walnut_dark", r=0.01)
    for z in (-0.9, 0.0):
        static.box((2.9, 0.67, z), (0.02, 0.09, 0.56), "walnut", r=0.006)
        metal.ball((2.875, 0.67, z), 0.022, "brass")
    static.box((3.1, 0.795, -0.45), (0.5, 0.008, 0.86), "leather", r=0.003)

    # the guest ledger, open
    cx, cy, cz = 3.08, 0.805, -0.45
    static.box((cx, cy, cz), (0.37, 0.016, 0.56), "book_red", r=0.005)
    metal.box((cx - 0.17, cy + 0.008, cz - 0.265), (0.035, 0.006, 0.035), "brass", r=0.002)
    metal.box((cx - 0.17, cy + 0.008, cz + 0.265), (0.035, 0.006, 0.035), "brass", r=0.002)
    for side in (-1, 1):
        def page(u, v, side=side):
            z = cz + side * 0.262 * u
            y = cy + 0.011 + 0.028 * math.sin(min(u * 1.7, 1) * PI / 2) * (1 - 0.55 * u) + 0.004
            x = cx - 0.17 + 0.34 * v
            return Vector((x, y, z))

        verts, faces, uvs = [], [], []
        nu, nv = 14, 2
        for j in range(nv + 1):
            for i in range(nu + 1):
                verts.append(page(i / nu, j / nv))
        for j in range(nv):
            for i in range(nu):
                face = [j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i]
                co = []
                for k in face:
                    jj, ii = divmod(k, nu + 1)
                    # read from the chair: left page is the -z one
                    s = 0.5 + side * 0.5 * (ii / nu)
                    co.append((s, jj / nv))
                if side < 0:
                    face.reverse()
                    co.reverse()
                faces.append(face)
                uvs.append(co)
        static.add(verts, faces, "art_ledger", uvs=uvs)
        static.box((cx, cy + 0.014, cz + side * 0.133), (0.34, 0.012, 0.256), "paper", r=0.002)

    # banker's lamp
    lx, lz = 3.36, -1.06
    metal.lathe((lx, 0.79, lz), [(0.001, 0), (0.1, 0), (0.095, 0.022), (0.02, 0.04), (0.014, 0.3), (0.001, 0.3)], "brass")
    metal.tube([(lx, 1.07, lz), (lx - 0.05, 1.13, lz), (lx - 0.11, 1.14, lz)], 0.01, "brass")

    def shade(u, v):
        a = PI * u
        z = lz - 0.17 + 0.34 * v
        return Vector((lx - 0.14 - 0.085 * math.cos(a), 1.09 + 0.075 * math.sin(a), z))

    glow.grid(shade, 20, 2, "green_glass", flip=True)
    glow.grid(lambda u, v: shade(u, v) + V(0, -0.006, 0), 20, 2, "shade")
    for v in (0.0, 1.0):
        pts = [shade(k / 20, v) for k in range(21)]
        metal.tube(pts, 0.008, "brass")
        static.add([*pts], [list(range(20, -1, -1)) if v else list(range(21))], "green_glass", smooth=False)
    glow.cylinder((lx - 0.14, 1.1, lz - 0.12), (lx - 0.14, 1.1, lz + 0.12), 0.018, 0.018, "bulb", n=10)

    # ink, quill, letters, cup
    static.lathe((3.34, 0.79, 0.02), [(0.001, 0), (0.05, 0), (0.055, 0.04), (0.028, 0.065), (0.028, 0.085), (0.02, 0.085), (0.001, 0.075)], "black")
    static.tube([(3.34, 0.86, 0.02), (3.36, 0.98, 0.05), (3.41, 1.1, 0.11)], [0.004, 0.003, 0.001], "linen", n=6)
    static.add([(3.35, 0.93, 0.035), (3.355, 1.02, 0.02), (3.41, 1.1, 0.11), (3.37, 1.0, 0.09)], [[0, 1, 2, 3], [3, 2, 1, 0]], "linen", smooth=False)
    for k in range(3):
        static.box((3.3 - 0.008 * k, 0.797 + 0.007 * k, 0.24), (0.19, 0.006, 0.13), "paper", r=0.001, ry=random.uniform(-0.3, 0.3))
    static.lathe((2.99, 0.79, 0.14), [(0.001, 0), (0.05, 0), (0.092, 0.014), (0.09, 0.02), (0.05, 0.012), (0.001, 0.012)], "ceramic")
    static.lathe((2.99, 0.802, 0.14), [(0.001, 0), (0.028, 0), (0.042, 0.02), (0.05, 0.065), (0.047, 0.066), (0.038, 0.022), (0.001, 0.014)], "ceramic")
    metal.torus((2.99, 0.838, 0.195), 0.022, 0.006, "brass", normal=(1, 0, 0), n=24, m=8)


def chair():
    x, z = 2.38, -0.42
    for dx in (-0.2, 0.2):
        for dz in (-0.2, 0.2):
            turned_leg(static, x + dx, z + dz, 0.45, 0.032)
    static.box((x, 0.46, z), (0.48, 0.06, 0.48), "walnut", r=0.015)
    static.box((x + 0.01, 0.515, z), (0.42, 0.07, 0.42), "velvet_red", r=0.032, seg=3)
    for dz in (-0.2, 0.2):
        static.tube([(x - 0.2, 0.46, z + dz), (x - 0.23, 0.75, z + dz), (x - 0.27, 1.06, z + dz)], 0.028, "walnut_dark")
    static.tube([(x - 0.265, 1.02, z - 0.23), (x - 0.29, 1.07, z), (x - 0.265, 1.02, z + 0.23)], 0.038, "walnut")
    static.box((x - 0.245, 0.8, z), (0.03, 0.34, 0.2), "velvet_red", r=0.012, rz=0.12)
    metal.tube([(x - 0.2, 0.18, z - 0.2), (x - 0.2, 0.18, z + 0.2)], 0.01, "brass_dark")


def bookshelf():
    x0, x1, z0, z1 = 3.2, 3.585, 0.78, 2.18
    zc = (z0 + z1) / 2
    for z in (z0, z1):
        static.box(((x0 + x1) / 2, 1.14, z), (x1 - x0, 2.28, 0.05), "walnut", r=0.008)
    static.box((x1 - 0.01, 1.14, zc), (0.02, 2.28, z1 - z0), "walnut_dark", r=0.003)
    static.box(((x0 + x1) / 2 - 0.02, 2.31, zc), (x1 - x0 + 0.06, 0.08, z1 - z0 + 0.12), "walnut", r=0.02)
    shelves = [0.08, 0.57, 1.08, 1.59, 2.08]
    for y in shelves:
        static.box(((x0 + x1) / 2, y, zc), (x1 - x0, 0.035, z1 - z0), "walnut", r=0.005)
    colors = ["book_red", "book_green", "book_blue", "book_tan"]
    gaps = {0: [], 1: [(1.45, 1.85)], 2: [(0.82, 1.3)], 3: [(1.4, 1.9)]}
    for level, y in enumerate(shelves[:-1]):
        z = z0 + 0.05
        while z < z1 - 0.06:
            thick = random.uniform(0.025, 0.065)
            if any(a - thick < z < b for a, b in gaps.get(level, [])):
                z += 0.02
                continue
            height = random.uniform(0.27, 0.43)
            depth = random.uniform(0.2, 0.27)
            lean = random.uniform(-0.04, 0.04) if random.random() < 0.85 else random.uniform(-0.2, 0.2)
            mat = random.choice(colors)
            bx = x0 + 0.05 + depth / 2 + random.uniform(0, 0.03)
            static.box((bx, y + 0.02 + height / 2, z + thick / 2), (depth, height, thick - 0.004), mat, r=0.006, seg=1, rx=lean)
            for band in (0.3, -0.3):
                metal.box((bx - depth / 2 - 0.0015, y + 0.02 + height * (0.5 + band), z + thick / 2), (0.002, 0.008, thick - 0.012), "brass", rx=lean)
            z += thick + (0.004 if abs(lean) < 0.05 else 0.05)

    # a globe on shelf two
    g = V(3.37, 0.79, 1.66)
    verts_fn = lambda u, v: g + Vector((0.14 * math.cos(-PI / 2 + PI * v) * math.cos(TAU * u), 0.14 * math.sin(-PI / 2 + PI * v), -0.14 * math.cos(-PI / 2 + PI * v) * math.sin(TAU * u)))
    static.grid(verts_fn, 32, 18, "art_globe", uv=True)
    metal.torus(g, 0.155, 0.006, "brass", normal=(0.35, 0, 1), n=48, m=8)
    metal.lathe((g.x, 0.59, g.z), [(0.001, 0), (0.08, 0), (0.07, 0.015), (0.012, 0.03), (0.012, 0.055), (0.001, 0.055)], "brass")

    # the music box on shelf three
    static.box((3.36, 1.165, 1.06), (0.2, 0.13, 0.3), "walnut_dark", r=0.015)
    static.box((3.36, 1.245, 1.06), (0.22, 0.03, 0.32), "walnut", r=0.012)
    metal.ball((3.36, 1.285, 1.06), 0.028, "brass")
    metal.tube([(3.36, 1.16, 1.21), (3.36, 1.16, 1.25), (3.36, 1.21, 1.25)], 0.009, "brass")
    metal.ball((3.36, 1.215, 1.25), 0.018, "brass")
    for z in (0.95, 1.17):
        metal.box((3.257, 1.165, z), (0.004, 0.11, 0.02), "brass")

    # a small brass helmet on shelf four
    c = V(3.37, 1.76, 1.65)
    metal.ball(c, 0.12, "brass", nu=28, nv=18)
    metal.lathe((c.x, 1.61, c.z), [(0.001, 0), (0.12, 0), (0.11, 0.03), (0.08, 0.06), (0.001, 0.06)], "brass_dark")
    metal.torus(c + V(-0.112, 0, 0), 0.055, 0.012, "brass_dark", normal=(1, 0, 0), n=32)
    static.ball(c + V(-0.098, 0, 0), (0.02, 0.05, 0.05), "black")


def gramophone():
    x, z = 2.72, 2.62
    static.lathe((x, 0, z), [(0.001, 0), (0.2, 0), (0.19, 0.035), (0.05, 0.07), (0.035, 0.55), (0.07, 0.6), (0.32, 0.61), (0.32, 0.645), (0.001, 0.645)], "walnut")
    static.box((x, 0.72, z), (0.4, 0.14, 0.4), "walnut_dark", r=0.018, ry=0.5)
    metal.lathe((x, 0.79, z), [(0.001, 0), (0.175, 0), (0.172, 0.012), (0.001, 0.012)], "brass_dark")
    path = [(x + 0.14, 0.8, z + 0.13), (x + 0.2, 0.95, z + 0.17), (x + 0.18, 1.08, z + 0.15), (x + 0.1, 1.16, z + 0.08)]
    metal.tube(path, [0.018, 0.024, 0.03, 0.036], "brass", n=12)
    throat = V(x + 0.1, 1.16, z + 0.08)
    direction = V(-0.85, 0.52, 0.1).normalized()
    m = Matrix.Translation(throat) @ Vector((0, 1, 0)).rotation_difference(direction).to_matrix().to_4x4()
    flare = [(0.036, 0.0), (0.05, 0.1), (0.075, 0.2), (0.125, 0.3), (0.2, 0.38), (0.29, 0.43), (0.31, 0.435)]
    metal.lathe((0, 0, 0), flare, "brass", n=48, matrix=m)
    metal.lathe((0, 0, 0), [(r * 0.96, h + 0.006) for r, h in reversed(flare)], "brass_dark", n=48, matrix=m)
    # a bright lip and eight seams, so that it reads as a horn and not a shadow
    metal.torus(m @ Vector((0, 0.437, 0)), 0.31, 0.012, "brass", normal=direction, n=64, m=8)
    for k in range(8):
        a = TAU * k / 8
        metal.tube([m @ Vector((r * 1.01 * math.cos(a), h, r * 1.01 * math.sin(a))) for r, h in flare], 0.006, "brass", n=5)


def door_wall():
    z = 3.4
    x = -1.05
    static.box((x, 1.17, z - 0.03), (1.06, 2.34, 0.06), "walnut", r=0.012)
    for dx in (-0.6, 0.6):
        static.box((x + dx, 1.22, z - 0.05), (0.13, 2.46, 0.1), "walnut_dark", r=0.02)
    static.box((x, 2.44, z - 0.05), (1.34, 0.14, 0.1), "walnut_dark", r=0.02)
    for y, h in ((0.55, 0.75), (1.25, 0.42)):
        static.box((x, y, z - 0.065), (0.76, h, 0.02), "walnut_dark", r=0.008)
        static.box((x, y, z - 0.078), (0.62, h - 0.14, 0.012), "walnut", r=0.005)
    metal.torus((x, 1.82, z - 0.068), 0.21, 0.035, "brass", n=48)
    for k in range(8):
        a = TAU * k / 8
        metal.ball((x + 0.21 * math.cos(a), 1.82 + 0.21 * math.sin(a), z - 0.105), 0.014, "brass_dark", nu=8, nv=6)
    glow.add(
        [(x + 0.2 * math.cos(-TAU * k / 32), 1.82 + 0.2 * math.sin(-TAU * k / 32), z - 0.064) for k in range(32)],
        [list(range(32))],
        "hall_glass",
        smooth=False,
    )
    metal.cylinder((x + 0.4, 1.02, z - 0.06), (x + 0.4, 1.02, z - 0.13), 0.022, 0.022, "brass")
    metal.tube([(x + 0.4, 1.02, z - 0.125), (x + 0.26, 1.02, z - 0.125)], 0.018, "brass")
    static.panel((x, 2.6, z - 0.012), 0.4, 0.13, "art_number", ry=PI)

    # light switch: a brass plate with a label; the lever is separate so it can move
    sx, sy = 0.02, 1.43
    static.box((sx, sy, z - 0.015), (0.27, 0.36, 0.03), "walnut_dark", r=0.012)
    metal.box((sx, sy, z - 0.035), (0.2, 0.29, 0.012), "brass", r=0.005)
    metal.torus((sx, sy + 0.01, z - 0.042), 0.045, 0.012, "brass_dark")
    for dx in (-0.075, 0.075):
        for dy in (-0.12, 0.12):
            metal.ball((sx + dx, sy + dy, z - 0.043), 0.011, "brass_dark", nu=8, nv=6)
    static.panel((sx, sy - 0.255, z - 0.012), 0.24, 0.075, "art_switch", ry=PI)
    metal.tube([(sx, sy + 0.18, z - 0.015), (sx, 3.2, z - 0.015)], 0.012, "brass_dark")

    # house rules
    static.box((1.05, 1.68, z - 0.02), (0.68, 0.86, 0.04), "walnut_dark", r=0.015)
    static.panel((1.05, 1.68, z - 0.045), 0.56, 0.74, "art_rules", ry=PI)

    # depth gauge
    g = V(1.9, 1.85, z - 0.05)
    metal.lathe((g.x, g.y, z), [(0.001, 0), (0.23, 0), (0.23, 0.05), (0.2, 0.07), (0.19, 0.05), (0.001, 0.05)], "brass", rx=-PI / 2, n=48)
    static.add(
        [(g.x + 0.185 * math.cos(-TAU * k / 48), g.y + 0.185 * math.sin(-TAU * k / 48), z - 0.053) for k in range(48)],
        [list(range(48))],
        "art_gauge",
        uvs=[[(0.5 - 0.5 * math.cos(-TAU * k / 48), 0.5 + 0.5 * math.sin(-TAU * k / 48)) for k in range(48)]],
        smooth=False,
    )

    # a diving helmet on a pedestal
    px, pz = -2.35, 2.82
    static.lathe((px, 0, pz), [(0.001, 0), (0.28, 0), (0.27, 0.05), (0.14, 0.1), (0.12, 0.78), (0.24, 0.84), (0.25, 0.9), (0.001, 0.9)], "walnut")
    c = V(px, 1.25, pz)
    metal.ball(c, 0.23, "brass", nu=36, nv=24)
    metal.lathe((px, 0.9, pz), [(0.001, 0), (0.25, 0), (0.24, 0.05), (0.17, 0.12), (0.17, 0.16), (0.001, 0.16)], "brass_dark", n=36)
    forward = V(0.55, -0.05, -0.83).normalized()
    side = forward.cross(V(0, 1, 0)).normalized()
    for d, r in ((forward, 0.095), ((side + forward * 0.15).normalized(), 0.06), ((-side + forward * 0.15).normalized(), 0.06)):
        metal.torus(c + d * 0.22, r, 0.018, "brass_dark", normal=d, n=36)
        metal.torus(c + d * 0.215, r * 0.5, 0.005, "brass_dark", normal=d, n=20, m=6)
        m = Matrix.Translation(c + d * 0.2) @ Vector((0, 1, 0)).rotation_difference(d).to_matrix().to_4x4()
        static.lathe((0, 0, 0), [(r, 0.0), (r * 0.7, 0.025), (0.001, 0.032)], "black", matrix=m, n=24)
    for k in range(10):
        a = TAU * k / 10
        metal.ball((px + 0.225 * math.cos(a), 0.965, pz + 0.225 * math.sin(a)), 0.018, "brass", nu=8, nv=6)

    # speaking tube
    tx = -2.0
    metal.tube([(tx, 3.3, z - 0.06), (tx, 1.62, z - 0.06), (tx, 1.5, z - 0.1), (tx, 1.46, z - 0.17)], 0.028, "brass", n=12)
    metal.lathe((tx, 1.45, z - 0.19), [(0.03, 0), (0.05, 0.035), (0.085, 0.06)], "brass", rx=-2.0)


def trunk():
    x, z, yaw = -2.35, 0.95, 0.12
    static.box((x, 0.22, z), (0.82, 0.4, 0.45), "leather", r=0.035, ry=yaw)
    m = rot(ry=yaw)
    for dx in (-0.26, 0.26):
        p = Vector((x, 0.22, z)) + m @ Vector((dx, 0, 0))
        static.box(p, (0.06, 0.41, 0.462), "walnut_dark", r=0.004, ry=yaw)
    for dx in (-0.39, 0.39):
        for dy in (-0.175, 0.175):
            for dz in (-0.205, 0.205):
                p = Vector((x, 0.22 + dy, z)) + m @ Vector((dx, 0, dz))
                metal.box(p, (0.07, 0.07, 0.07), "brass_dark", r=0.015, ry=yaw)
    metal.box(Vector((x, 0.31, z)) + m @ Vector((0, 0, 0.228)), (0.07, 0.09, 0.015), "brass", r=0.004, ry=yaw)


def telescope():
    base = V(-1.95, 0, -2.3)
    hub = base + V(0, 1.02, 0)
    for k in range(3):
        a = TAU * k / 3 + 0.4
        foot = base + V(0.3 * math.cos(a), 0, 0.3 * math.sin(a))
        static.cylinder(foot, hub, 0.014, 0.022, "walnut", n=8)
        metal.ball(foot + V(0, 0.012, 0), 0.02, "brass", nu=8, nv=6)
    metal.ball(hub, 0.04, "brass")
    d = V(0.78, 0.12, -0.6).normalized()
    c = hub + V(0, 0.08, 0)
    metal.cylinder(hub, c, 0.015, 0.015, "brass_dark", n=8)
    metal.cylinder(c - d * 0.25, c + d * 0.3, 0.038, 0.052, "brass", n=20)
    metal.cylinder(c + d * 0.28, c + d * 0.36, 0.062, 0.062, "brass_dark", n=20)
    metal.cylinder(c - d * 0.36, c - d * 0.25, 0.022, 0.022, "brass_dark", n=12)
    static.ball(c + d * 0.357, (0.004, 0.052, 0.052), "black", ry=math.atan2(-d.z, d.x))


def button_pedestal():
    x, z = 1.92, -2.32
    static.lathe((x, 0, z), [(0.001, 0), (0.24, 0), (0.23, 0.045), (0.1, 0.09), (0.001, 0.09)], "walnut")
    metal.lathe((x, 0.08, z), [(0.001, 0), (0.09, 0), (0.055, 0.06), (0.045, 0.45), (0.062, 0.5), (0.042, 0.56), (0.05, 0.8), (0.11, 0.86), (0.001, 0.86)], "brass")
    static.lathe((x, 0.93, z), [(0.001, 0), (0.18, 0), (0.2, 0.02), (0.2, 0.05), (0.185, 0.065), (0.001, 0.065)], "walnut_dark", n=48)
    metal.torus((x, 0.975, z), 0.198, 0.008, "brass", normal=(0, 1, 0), n=48)
    metal.lathe((x, 0.994, z), [(0.001, 0), (0.095, 0), (0.092, 0.016), (0.072, 0.022), (0.068, 0.01), (0.001, 0.01)], "brass", n=40)
    # the warning, facing the room
    yaw = math.atan2(-x, 1.2 - z)
    d = rot(ry=yaw) @ Vector((0, 0, 1))
    c = Vector((x, 0.76, z)) + d * 0.135
    static.panel(c, 0.3, 0.12, "art_plaque", ry=yaw, rx=-0.25)
    metal.cylinder((x, 0.74, z), c - d * 0.012, 0.01, 0.01, "brass_dark", n=8)


def frames_and_clock():
    # two studies of the neighbour on the west wall
    for z, y, w, h, mat in ((1.02, 1.93, 0.5, 0.62, "art_eye"), (1.82, 1.86, 0.78, 0.52, "art_body")):
        static.box((-3.575, y, z), (0.05, h + 0.11, w + 0.11), "walnut_dark", r=0.012)
        static.panel((-3.545, y, z), w, h, mat, ry=PI / 2)
        metal.torus((-3.56, y + h / 2 + 0.11, z), 0.02, 0.005, "brass", normal=(1, 0, 0), n=16, m=6)
    # sea chart on the north-west corner wall
    _, _, n, length = wall_frame(7)
    yaw = wall_yaw(7)
    c = on_wall(7, length / 2, 1.95, 0.025)
    static.box(c, (1.0, 0.72, 0.04), "walnut_dark", r=0.012, ry=yaw)
    static.panel(c + n * 0.025, 0.9, 0.62, "art_chart", ry=yaw)
    # clock on the north-east corner wall
    _, _, n, length = wall_frame(1)
    yaw = wall_yaw(1)
    c = on_wall(1, length / 2, 2.0, 0.0)
    q = Vector((0, 1, 0)).rotation_difference(n).to_matrix().to_4x4()
    metal.lathe((0, 0, 0), [(0.001, 0), (0.27, 0), (0.27, 0.05), (0.235, 0.075), (0.22, 0.055), (0.001, 0.055)], "brass", n=48, matrix=Matrix.Translation(c) @ q)
    m = at(c + n * 0.058, ry=yaw)
    static.add(
        [m @ Vector((0.215 * math.cos(TAU * k / 48), 0.215 * math.sin(TAU * k / 48), 0)) for k in range(48)],
        [list(range(48))],
        "art_clock",
        uvs=[[(0.5 + 0.5 * math.cos(TAU * k / 48), 0.5 + 0.5 * math.sin(TAU * k / 48)) for k in range(48)]],
        smooth=False,
    )


SCONCES = []


def sconces():
    for wall, s, y in ((7, 0.22, 2.55), (1, 1.19, 2.55), (3, 0.71, 2.55), (5, 0.71, 2.55), (6, 4.0, 2.35)):
        a, d, n, length = wall_frame(wall)
        base = on_wall(wall, s, y, 0.0)
        metal.lathe((0, 0, 0), [(0.001, 0), (0.07, 0), (0.05, 0.02), (0.001, 0.02)], "brass", n=20, matrix=Matrix.Translation(base) @ Vector((0, 1, 0)).rotation_difference(n).to_matrix().to_4x4())
        tip = base + n * 0.17 + V(0, 0.03, 0)
        metal.tube([base + n * 0.01, base + n * 0.1 + V(0, -0.05, 0), tip + V(0, -0.05, 0), tip], 0.012, "brass")
        metal.lathe((tip.x, tip.y, tip.z), [(0.001, 0), (0.05, 0.005), (0.055, 0.03), (0.001, 0.03)], "brass_dark", n=20)
        glow.ball(tip + V(0, 0.085, 0), (0.065, 0.075, 0.065), "shade", nu=20, nv=14)
        SCONCES.append(tip + V(0, 0.085, 0) + n * 0.06)


def rug():
    cx, cz, r = 0.05, 0.25, 1.55
    n = 96
    verts = [(cx + r * math.cos(-TAU * k / n), 0.012, cz + r * math.sin(-TAU * k / n)) for k in range(n)]
    uv = [[(0.5 + 0.5 * math.cos(-TAU * k / n), 0.5 - 0.5 * math.sin(-TAU * k / n)) for k in range(n)]]
    static.add(verts, [list(range(n))], "art_rug", uvs=uv, smooth=False)
    static.torus((cx, 0.006, cz), r, 0.009, "rug", normal=(0, 1, 0), n=96, m=6)


# ------------------------------------------------------------- moving objects


def moving_objects():
    objects = []

    lever = Builder("switch_lever")
    pivot = V(0.02, 1.44, 3.355)
    lever.cylinder(pivot, pivot + V(0, 0, -0.1), 0.018, 0.012, "brass", n=12)
    lever.ball(pivot + V(0, 0, -0.11), 0.028, "red_lacquer", nu=16, nv=12)
    lever.ball(pivot, 0.034, "brass_dark", nu=16, nv=12)
    objects.append((lever, pivot))

    cap = Builder("button_cap")
    pivot = V(1.92, 1.012, -2.32)
    cap.lathe(pivot, [(0.001, 0), (0.064, 0), (0.064, 0.018), (0.056, 0.034), (0.035, 0.046), (0.001, 0.05)], "red_lacquer", n=40)
    objects.append((cap, pivot))

    lantern = Builder("lantern")
    pivot = V(CENTER[0], H + COVE_RISE - 0.05, CENTER[1])
    y = 3.05
    x, z = CENTER
    for k in range(10):
        lantern.torus((x, pivot.y - 0.05 - k * 0.075, z), 0.032, 0.007, "brass_dark", normal=(0, 0, 1) if k % 2 else (1, 0, 0), n=16, m=6)
    lantern.lathe((x, y, z), [(0.001, 0.5), (0.03, 0.48), (0.05, 0.42), (0.19, 0.34), (0.21, 0.3), (0.001, 0.3)][::-1], "brass", n=36)
    lantern.lathe((x, y, z), [(0.001, -0.14), (0.02, -0.11), (0.05, -0.08), (0.04, -0.05), (0.14, -0.02), (0.17, 0.02), (0.001, 0.02)], "brass", n=36)
    lantern.lathe((x, y, z), [(0.12, 0.02), (0.165, 0.09), (0.165, 0.22), (0.13, 0.3)], "lantern_glass", n=36)
    for k in range(6):
        a = TAU * k / 6
        d = V(math.cos(a), 0, math.sin(a))
        base = V(x, y, z)
        lantern.tube([base + d * 0.13 + V(0, 0.01, 0), base + d * 0.178 + V(0, 0.09, 0), base + d * 0.178 + V(0, 0.22, 0), base + d * 0.14 + V(0, 0.31, 0)], 0.009, "brass", n=8)
    lantern.torus((x, y + 0.155, z), 0.175, 0.008, "brass", normal=(0, 1, 0), n=36)
    objects.append((lantern, pivot))
    return objects


# -------------------------------------------------------------------- assembly


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


reset_scene()
materials = make_materials()
shell()
ceiling()
window_seat()
bed()
nightstand()
bonsai()
desk()
chair()
bookshelf()
gramophone()
door_wall()
trunk()
telescope()
button_pedestal()
frames_and_clock()
sconces()
rug()
valve((3.47, H - 0.25, -1.2), (-1, 0, 0))
valve((-3.47, H - 0.25, 1.75), (1, 0, 0))

static_obj = static.build(materials)
metal_obj = metal.build(materials)
glow_obj = glow.build(materials)
moving = [(b.build(materials, pivot), b) for b, pivot in moving_objects()]
print("triangles:", sum(len(f) - 2 for b in [static, metal, glow] for f in b.faces))

# ----------------------------------------------------------- lightmap unwrap


def select_only(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def unwrap(obj):
    started = time.time()
    lm = obj.data.uv_layers.new(name="lm")
    obj.data.uv_layers.active = lm
    select_only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin_method="ADD", margin=2.2 / args.size)
    bpy.ops.object.mode_set(mode="OBJECT")
    print("unwrapped in %.1fs" % (time.time() - started))


unwrap(static_obj)

# ---------------------------------------------------------------------- lights


def to_blender(p):
    return (p[0], -p[2], p[1])


def point_light(name, pos, power, color, radius):
    data = bpy.data.lights.new(name, "POINT")
    data.energy = power
    data.color = color
    data.shadow_soft_size = radius
    obj = bpy.data.objects.new(name, data)
    obj.location = to_blender(pos)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def area_light(name, pos, direction, size, power, color, shape="SQUARE"):
    data = bpy.data.lights.new(name, "AREA")
    data.shape = shape
    data.size = size
    data.energy = power
    data.color = color
    obj = bpy.data.objects.new(name, data)
    obj.location = to_blender(pos)
    obj.rotation_euler = Vector(to_blender(direction)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)
    return obj


WARM = (1.0, 0.66, 0.36)
lamps = [
    point_light("lantern", (CENTER[0], 3.2, CENTER[1]), 95, (1.0, 0.7, 0.42), 0.14),
    point_light("night", (-3.33, 1.03, 0.73), 9, WARM, 0.05),
    area_light("desk", (3.22, 1.085, -1.06), (-0.1, -1, 0), 0.14, 5, (1.0, 0.75, 0.45)),
    *[point_light("sconce%d" % i, tuple(p), 6.5, WARM, 0.07) for i, p in enumerate(SCONCES)],
]
window = [
    area_light("window", (0, 1.9, -3.5), (0, -0.08, 1), 2.6, 48, (0.2, 0.62, 1.0), "DISK"),
    # a breath of blue so corners are never pure black with the lamps off
    point_light("deep", (0.3, 3.9, 0.6), 4.0, (0.16, 0.4, 0.8), 0.8),
]

world = bpy.data.worlds.new("dark")
bpy.context.scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)

# -------------------------------------------------------------------- baking


def setup_cycles():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except KeyError:
        import addon_utils

        addon_utils.enable("cycles")
        prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == backend]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = "GPU"
            print("baking on", backend)
            break
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.sample_clamp_indirect = 3.0
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.blur_glossy = 1.0


def bake(kind, samples, **kwargs):
    image = bpy.data.images.new(kind, args.size, args.size, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    nodes = []
    for mat in static_obj.data.materials:
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        mat.node_tree.nodes.active = node
        nodes.append((mat, node))
    bpy.context.scene.cycles.samples = samples
    select_only(static_obj)
    static_obj.data.uv_layers.active = static_obj.data.uv_layers["lm"]
    started = time.time()
    bpy.ops.object.bake(type=kind_type[kind], margin=6, margin_type="EXTEND", use_clear=True, uv_layer="lm", **kwargs)
    print("baked %s in %.1fs" % (kind, time.time() - started))
    pixels = np.empty(args.size * args.size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    for mat, node in nodes:
        mat.node_tree.nodes.remove(node)
    bpy.data.images.remove(image)
    return pixels.reshape(args.size, args.size, 4)[:, :, :3].copy()


kind_type = {"lamps": "DIFFUSE", "window": "DIFFUSE", "position": "POSITION", "normal": "NORMAL"}


def denoise(color, position, normal, texel):
    """An edge-aware a-trous filter that only mixes texels lying close together in the room."""
    result = color
    kernel = {-2: 1 / 16, -1: 1 / 4, 0: 3 / 8, 1: 1 / 4, 2: 1 / 16}
    for step in (1, 2, 4):
        total = np.zeros_like(result)
        weight = np.zeros(result.shape[:2], dtype=np.float32)
        lum = result @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        for dy, ky in kernel.items():
            for dx, kx in kernel.items():
                shift = (dy * step, dx * step)
                c = np.roll(result, shift, (0, 1))
                p = np.roll(position, shift, (0, 1))
                n = np.roll(normal, shift, (0, 1))
                dist = np.sum((p - position) ** 2, axis=2)
                flat = np.abs(np.sum((p - position) * (normal * 2 - 1), axis=2))
                nd = np.clip(np.sum((n * 2 - 1) * (normal * 2 - 1), axis=2), 0, 1)
                l2 = np.abs(np.roll(lum, shift, (0, 1)) - lum)
                w = (
                    ky * kx
                    * np.exp(-dist / (2 * (texel * step * 2.5) ** 2))
                    * np.exp(-flat / (texel * 0.8))
                    * nd ** 32
                    * np.exp(-l2 / (0.35 * lum + 0.03))
                ).astype(np.float32)
                total += c * w[:, :, None]
                weight += w
        result = np.where(weight[:, :, None] > 1e-5, total / np.maximum(weight, 1e-5)[:, :, None], result)
    return result


def save_lightmap(name, data, scale):
    """Stores sqrt(light / scale) in 8 bits, which keeps detail in the shadows."""
    encoded = np.sqrt(np.clip(data / scale, 0, 1))
    dither = (np.random.default_rng(1).random(encoded.shape) - 0.5) / 255
    encoded = np.clip(encoded + dither, 0, 1)
    rgba = np.ones((args.size, args.size, 4), dtype=np.float32)
    rgba[:, :, :3] = encoded
    image = bpy.data.images.new(name, args.size, args.size, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(rgba.ravel())
    path = os.path.join(args.out, name + ".webp")
    image.file_format = "WEBP"
    image.filepath_raw = path
    image.save(quality=94)
    bpy.data.images.remove(image)
    print("saved", path, os.path.getsize(path) // 1024, "KiB; clipped texels: %.3f%%" % (100 * np.mean(data.max(axis=2) > scale)))


if not args.no_bake:
    setup_cycles()
    moving_names = {obj.name for obj, _ in moving}
    for obj, _ in moving:
        obj.hide_render = True
    glow_obj.visible_shadow = False

    emission = {name: materials[name].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value for name in materials}

    position = bake("position", 1)
    normal = bake("normal", 1, normal_space="OBJECT")
    covered = np.any(normal > 0, axis=2)
    area = sum(p.area for p in static_obj.data.polygons)
    texel = math.sqrt(area / max(covered.sum(), 1))
    print("texel size: %.1f mm" % (texel * 1000))

    for l in window:
        l.hide_render = True
    lit = bake("lamps", args.samples, pass_filter={"DIRECT", "INDIRECT"})
    save_lightmap("light_lamps", denoise(lit, position, normal, texel), 1.6)

    for l in window:
        l.hide_render = False
    for l in lamps:
        l.hide_render = True
    for name in materials:
        materials[name].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0
    lit = bake("window", args.samples, pass_filter={"DIRECT", "INDIRECT"})
    save_lightmap("light_window", denoise(lit, position, normal, texel), 1.0)
    for name, value in emission.items():
        materials[name].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = value

# -------------------------------------------------------------------- export

for obj, _ in moving:
    obj.hide_render = False
bpy.ops.object.select_all(action="DESELECT")
for obj in [static_obj, metal_obj, glow_obj] + [o for o, _ in moving]:
    obj.select_set(True)
static_obj.data.uv_layers.active = static_obj.data.uv_layers[0]
path = os.path.join(args.out, "room.glb")
bpy.ops.export_scene.gltf(
    filepath=path,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_animations=False,
    export_cameras=False,
    export_lights=False,
)
print("exported", path, os.path.getsize(path) // 1024, "KiB")
