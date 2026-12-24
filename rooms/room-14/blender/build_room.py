"""
Builds Room 14 and bakes its light.

Writes public/room/room.glb and two irradiance lightmaps (lamps, window) plus
their scales. The results are committed, so building the app never needs
Blender. To regenerate (Blender 5.x, or the `bpy` Python module):

    blender --background --factory-startup --python blender/build_room.py
    python blender/build_room.py                       # with `pip install bpy`

    Options after "--": --size 4096 --samples 1024 --no-bake

All coordinates below are written as three.js coordinates (x right, y up,
z towards the back wall) and converted by P().
"""

import json
import math
import os
import random
import sys

import bpy  # must come first when running from the `bpy` module
import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]


def arg(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default


SIZE = arg("--size", 4096)
SAMPLES = arg("--samples", 1024)
BAKE = "--no-bake" not in ARGS
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "room")

random.seed(14)

HALF_W, SPRING, APEX, HALF_L = 3.6, 2.6, 4.2, 4.0
WIN_C = (0.0, 1.85)
WIN_R = 1.65


def P(x, y, z):
    return Vector((x, -z, y))


# --------------------------------------------------------------------- scene

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = scene.collection


def srgb(hex_):
    def lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return tuple(lin(int(hex_[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


MATERIALS = {}
EMITTERS = {}


def material(name, color, rough=0.6, metal=0.0, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb(color)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        bsdf.inputs["Emission Color"].default_value = srgb(emit)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
        EMITTERS[name] = (bsdf, emit_strength)
    MATERIALS[name] = m
    return m


material("floor_a", "6b4429", 0.45)
material("floor_b", "5c3a23", 0.45)
material("floor_c", "775034", 0.45)
material("walnut", "4a2c1b", 0.4)
material("walnut_dark", "2e1b10", 0.4)
material("teal", "15474a", 0.85)
material("vault", "123843", 0.9)
material("brass", "c49a56", 0.28, 1.0)
material("brass_dark", "6e5630", 0.45, 1.0)
material("velvet_green", "11503f", 0.95)
material("velvet_coral", "a2412f", 0.95)
material("linen", "d9d0bf", 0.9)
material("cream", "cbb88f", 0.9)
material("leather", "5e2c1c", 0.55)
material("paper", "e4d9bd", 0.85)
material("lacquer", "14110f", 0.2)
material("red", "b81219", 0.18)
material("porcelain", "e8e4da", 0.15)
material("bottle", "1f5a4c", 0.08)
material("coral", "b4503c", 0.7)
material("shell", "c9a98a", 0.55)
material("dark", "07090b", 0.6)
material("rug", "4a1f24", 1.0)
material("art_chart", "c8b88f", 0.9)
material("art_drawing", "d8d0bc", 0.9)
material("art_plaque", "a8854a", 0.4)
material("art_lamps", "a8854a", 0.4)
material("art_ledger", "e4d9bd", 0.85)
material("art_gauge", "d8ceb0", 0.6)
material("art_number", "a8854a", 0.4)
material("glow_opal", "f4e6c8", 0.3, emit="ffc27a", emit_strength=3.2)
material("glow_bead", "f4e6c8", 0.2, emit="ffc98a", emit_strength=4.0)
material("glow_shade", "d8c49a", 0.8, emit="ffb45e", emit_strength=1.1)
material("glow_green", "145c40", 0.15, emit="1f8a5a", emit_strength=0.5)

# Objects that must stay separate from the static shell.
SEPARATE = {}


def make_object(name, bm, mat, smooth=40.0, group=None, uv=True):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    if uv:
        box_uv(bm)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(MATERIALS[mat])
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.set_sharp_from_angle(angle=math.radians(smooth))
    obj = bpy.data.objects.new(name, mesh)
    COLL.objects.link(obj)
    if group:
        SEPARATE.setdefault(group, []).append(obj)
    return obj


def box_uv(bm):
    """Tiling texture coordinates in metres, projected along the main axis."""
    layer = bm.loops.layers.uv.get("tex") or bm.loops.layers.uv.new("tex")
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.z), abs(n.y)  # three-space axes
        for loop in face.loops:
            c = loop.vert.co
            x, y, z = c.x, c.z, -c.y
            if ay >= ax and ay >= az:
                loop[layer].uv = (x, z)
            elif ax >= az:
                loop[layer].uv = (z, y)
            else:
                loop[layer].uv = (x, y)


def orient(bm, point):
    """Make every face look towards `point` (for surfaces seen from inside)."""
    target = P(*point)
    bm.normal_update()
    for face in bm.faces:
        if face.normal.dot(target - face.calc_center_median()) < 0:
            face.normal_flip()
    bm.normal_update()


def face_up(bm):
    """For cloth: keep the faces consistent and turn the whole sheet top side up.
    Turning them one by one would point the hanging sides into the bed."""
    bm.normal_update()
    if sum(face.normal.z * face.calc_area() for face in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    bm.normal_update()


def recalc(bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def xform(bm, matrix):
    bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)


def yaw(center, angle):
    """Rotation about the vertical axis through `center` (three.js sign)."""
    c = P(*center)
    return Matrix.Translation(c) @ Matrix.Rotation(angle, 4, "Z") @ Matrix.Translation(-c)


def box(name, center, size, mat, bevel=0.008, seg=2, group=None, turn=None, tilt=None, smooth=40.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    xform(bm, Matrix.Diagonal((size[0], size[2], size[1], 1)))
    if bevel > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=min(bevel, min(size) * 0.45),
            segments=seg,
            profile=0.5,
            affect="EDGES",
        )
    if tilt:  # (axis in three space, angle)
        axis, ang = tilt
        xform(bm, Matrix.Rotation(ang, 4, P(*axis)))
    xform(bm, Matrix.Translation(P(*center)))
    if turn:
        xform(bm, yaw(turn[0], turn[1]))
    return make_object(name, bm, mat, smooth, group)


def grid(rows, cols, fn):
    """A surface from fn(u, v) -> three-space point, u and v in [0, 1]."""
    bm = bmesh.new()
    verts = [[bm.verts.new(P(*fn(i / cols, j / rows))) for i in range(cols + 1)] for j in range(rows + 1)]
    for j in range(rows):
        for i in range(cols):
            quad = (verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i])
            if len({tuple(v.co) for v in quad}) >= 3:
                try:
                    bm.faces.new(quad)
                except ValueError:
                    pass
    return bm


def revolve(name, profile, origin, mat, seg=48, group=None, matrix=None, smooth=40.0, close=False):
    """Spin a list of (radius, height) points around the vertical axis."""
    bm = bmesh.new()
    rings = []
    for r, h in profile:
        rings.append(
            [
                bm.verts.new(P(r * math.cos(2 * math.pi * i / seg), h, r * math.sin(2 * math.pi * i / seg)))
                for i in range(seg)
            ]
        )
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if close else [])
    for a, b in pairs:
        for i in range(seg):
            j = (i + 1) % seg
            try:
                bm.faces.new((a[i], a[j], b[j], b[i]))
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    recalc(bm)
    if matrix:
        xform(bm, matrix)
    xform(bm, Matrix.Translation(P(*origin)))
    return make_object(name, bm, mat, smooth, group)


def disc(name, radius, y, origin, mat, seg=48, thickness=0.02, group=None):
    return revolve(
        name,
        [(0.0001, y), (radius - 0.006, y), (radius, y - 0.006), (radius, y - thickness), (0.0001, y - thickness)],
        origin,
        mat,
        seg,
        group,
    )


def tube(name, points, radius, mat, seg=10, group=None, taper=None, cap=True):
    """A round pipe along three-space points."""
    pts = [P(*p) for p in points]
    bm = bmesh.new()
    rings = []
    up = Vector((0, 0, 1))
    previous_side = None
    for i, p in enumerate(pts):
        tangent = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if previous_side is None:
            ref = up if abs(tangent.dot(up)) < 0.95 else Vector((1, 0, 0))
            side = tangent.cross(ref).normalized()
        else:
            side = (previous_side - tangent * previous_side.dot(tangent)).normalized()
        previous_side = side
        other = tangent.cross(side)
        r = radius * (taper(i / (len(pts) - 1)) if taper else 1.0)
        rings.append(
            [
                bm.verts.new(p + (side * math.cos(2 * math.pi * k / seg) + other * math.sin(2 * math.pi * k / seg)) * r)
                for k in range(seg)
            ]
        )
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((a[k], a[j], b[j], b[k]))
    if cap:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    recalc(bm)
    return make_object(name, bm, mat, 50.0, group)


def arc(center, radius, a0, a1, n, plane="xy"):
    out = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        c, s = math.cos(a) * radius, math.sin(a) * radius
        x, y, z = center
        out.append({"xy": (x + c, y + s, z), "xz": (x + c, y, z + s), "zy": (x, y + s, z + c)}[plane])
    return out


def sphere(name, center, radius, mat, sub=2, scale=(1, 1, 1), group=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=radius)
    xform(bm, Matrix.Diagonal((scale[0], scale[2], scale[1], 1)))
    xform(bm, Matrix.Translation(P(*center)))
    return make_object(name, bm, mat, 60.0, group)


def superellipsoid(name, center, half, mat, e1=0.5, e2=0.3, nu=40, nv=20, turn=None, tilt=None, bumps=0.0, group=None):
    """A soft cushion shape."""

    def pw(v, e):
        return math.copysign(abs(v) ** e, v)

    bm = bmesh.new()
    rings = []
    for j in range(nv + 1):
        lat = -math.pi / 2 + math.pi * j / nv
        ring = []
        for i in range(nu):
            lon = -math.pi + 2 * math.pi * i / nu
            x = half[0] * pw(math.cos(lat), e1) * pw(math.cos(lon), e2)
            z = half[2] * pw(math.cos(lat), e1) * pw(math.sin(lon), e2)
            y = half[1] * pw(math.sin(lat), e1)
            if bumps:
                y += bumps * noise.noise(Vector((x * 6, z * 6, lat * 2))) * math.cos(lat)
            ring.append(bm.verts.new(P(x, y, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(nu):
            j = (i + 1) % nu
            try:
                bm.faces.new((a[i], a[j], b[j], b[i]))
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    recalc(bm)
    if tilt:
        axis, ang = tilt
        xform(bm, Matrix.Rotation(ang, 4, P(*axis)))
    xform(bm, Matrix.Translation(P(*center)))
    if turn:
        xform(bm, yaw(turn[0], turn[1]))
    return make_object(name, bm, mat, 80.0, group)


def prism(name, outline, z0, z1, mat, group=None, bevel=0.01):
    """Extrude an outline of (x, y) points from z0 to z1."""
    bm = bmesh.new()
    front = [bm.verts.new(P(x, y, z0)) for x, y in outline]
    back = [bm.verts.new(P(x, y, z1)) for x, y in outline]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[j], front[i], back[i], back[j]))
    recalc(bm)
    if bevel:
        sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1.2]
        bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=2, profile=0.5, affect="EDGES")
    return make_object(name, bm, mat, 40.0, group)


def picture(name, center, width, height, normal, mat, group=None):
    """A flat card with texture coordinates 0..1, facing `normal`."""
    n = Vector(normal).normalized()
    up = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((0, 0, -1))
    right = up.cross(n).normalized()
    up = n.cross(right).normalized()
    c = Vector(center)
    corners = [(-1, -1, 0, 0), (1, -1, 1, 0), (1, 1, 1, 1), (-1, 1, 0, 1)]
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("tex")
    verts = [bm.verts.new(P(*(c + right * (sx * width / 2) + up * (sy * height / 2)))) for sx, sy, _, _ in corners]
    face = bm.faces.new(verts)
    bm.normal_update()
    if face.normal.dot(P(*n)) < 0:
        face.normal_flip()
    for loop in face.loops:
        _, _, u, v = corners[verts.index(loop.vert)]
        loop[layer].uv = (u, v)
    return make_object(name, bm, mat, 30.0, group, uv=False)


# --------------------------------------------------------------------- shell


def cross_section(inset=0.0, vault_steps=48):
    """The room's outline seen from the front: up one wall, over, down the other."""
    pts = [(-HALF_W + inset, 0.0), (-HALF_W + inset, SPRING * 0.5), (-HALF_W + inset, SPRING)]
    for i in range(1, vault_steps):
        t = math.pi - math.pi * i / vault_steps
        pts.append(((HALF_W - inset) * math.cos(t), SPRING + (APEX - SPRING - inset) * math.sin(t)))
    pts += [(HALF_W - inset, SPRING), (HALF_W - inset, SPRING * 0.5), (HALF_W - inset, 0.0)]
    return pts


def build_shell():
    # Floor: individual planks over a dark sub-floor.
    bm = grid(1, 1, lambda u, v: (-HALF_W + u * 2 * HALF_W, -0.016, -HALF_L + v * 2 * HALF_L))
    orient(bm, (0, 2, 0))
    make_object("subfloor", bm, "dark")
    width = 0.2
    columns = int(2 * HALF_W / width)
    for i in range(columns):
        x = -HALF_W + (i + 0.5) * width
        z = -HALF_L
        while z < HALF_L - 0.01:
            length = min(random.uniform(1.1, 2.6), HALF_L - z)
            if HALF_L - (z + length) < 0.35:
                length = HALF_L - z
            box(
                "plank",
                (x, -0.01, z + length / 2),
                (width - 0.006, 0.02, length - 0.006),
                random.choice(["floor_a", "floor_b", "floor_c"]),
                bevel=0.0035,
                seg=1,
            )
            z += length

    # Side walls.
    for side in (-1, 1):
        bm = grid(6, 24, lambda u, v: (side * HALF_W, v * SPRING, -HALF_L + u * 2 * HALF_L))
        orient(bm, (0, 1.5, 0))
        make_object("wall", bm, "teal")

    # Barrel vault.
    def vault(u, v):
        t = math.pi - math.pi * u
        return (HALF_W * math.cos(t), SPRING + (APEX - SPRING) * math.sin(t), -HALF_L + v * 2 * HALF_L)

    bm = grid(32, 56, vault)
    orient(bm, (0, 2.0, 0))
    bm.normal_update()
    make_object("vault", bm, "vault", smooth=60)

    # Back wall.
    bm = bmesh.new()
    outline = cross_section()
    verts = [bm.verts.new(P(x, y, HALF_L)) for x, y in outline]
    bm.faces.new(verts)
    orient(bm, (0, 2, 0))
    make_object("backwall", bm, "teal")

    # Window wall: everything between the round opening and the outline.
    cx, cy = WIN_C
    outline = cross_section(vault_steps=96)
    segments = list(zip(outline, outline[1:] + outline[:1]))

    def hit(angle):
        dx, dy = math.cos(angle), math.sin(angle)
        best = None
        for (ax, ay), (bx, by) in segments:
            ex, ey = bx - ax, by - ay
            den = dx * ey - dy * ex
            if abs(den) < 1e-9:
                continue
            t = ((ax - cx) * ey - (ay - cy) * ex) / den
            s = ((ax - cx) * dy - (ay - cy) * dx) / den
            if t > 0 and -1e-6 <= s <= 1 + 1e-6 and (best is None or t < best):
                best = t
        return (cx + dx * best, cy + dy * best)

    angles = [2 * math.pi * i / 192 for i in range(192)]
    for x, y in [(-HALF_W, 0), (HALF_W, 0), (-HALF_W, SPRING), (HALF_W, SPRING)]:
        angles.append(math.atan2(y - cy, x - cx) % (2 * math.pi))
    angles.sort()
    bm = bmesh.new()
    rings = []
    for a in angles:
        ox, oy = hit(a)
        ix, iy = cx + math.cos(a) * WIN_R, cy + math.sin(a) * WIN_R
        rings.append([bm.verts.new(P(ix + (ox - ix) * k / 3, iy + (oy - iy) * k / 3, -HALF_L)) for k in range(4)])
    for i in range(len(rings)):
        a, b = rings[i], rings[(i + 1) % len(rings)]
        for k in range(3):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    orient(bm, (0, 2, 0))
    make_object("windowwall", bm, "teal")


def ring_about_window(name, profile, mat, seg=160, inward=False):
    """Revolve (radius, depth) around the window's axis. depth > 0 is into the room."""
    cx, cy = WIN_C
    bm = bmesh.new()
    rings = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        rings.append([bm.verts.new(P(cx + math.cos(a) * r, cy + math.sin(a) * r, -HALF_L + d)) for r, d in profile])
    for i in range(seg):
        a, b = rings[i], rings[(i + 1) % seg]
        for k in range(len(profile) - 1):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    recalc(bm)
    bm.normal_update()
    sample = max(bm.faces, key=lambda f: f.calc_area())
    c = sample.calc_center_median()
    radial = Vector((c.x, 0, c.z - cy))
    want = (-radial).normalized() if inward else (Vector((0, -1, 0)) + radial.normalized() * 0.3)
    if sample.normal.dot(want) < 0:
        for f in bm.faces:
            f.normal_flip()
    return make_object(name, bm, mat, 35.0)


def build_window():
    cx, cy = WIN_C
    # The deep reveal through the hull.
    ring_about_window("reveal", [(WIN_R, 0.0), (WIN_R, -0.16), (WIN_R, -0.34), (WIN_R, -0.5)], "brass_dark", inward=True)
    for depth in (-0.12, -0.3):
        ring = [(cx + math.cos(a) * (WIN_R - 0.008), cy + math.sin(a) * (WIN_R - 0.008), -HALF_L + depth)
                for a in [2 * math.pi * i / 160 for i in range(161)]]
        tube("reveal_ring", ring, 0.016, "brass", seg=8, cap=False)
    # The great frame.
    ring_about_window(
        "frame",
        [(1.648, -0.02), (1.648, 0.07), (1.668, 0.1), (1.705, 0.105), (1.73, 0.07), (1.745, 0.062),
         (1.865, 0.062), (1.88, 0.1), (1.915, 0.095), (1.935, 0.05), (1.94, 0.0)],
        "brass",
    )
    for i in range(48):
        a = 2 * math.pi * (i + 0.5) / 48
        sphere("rivet", (cx + math.cos(a) * 1.805, cy + math.sin(a) * 1.805, -HALF_L + 0.062), 0.028, "brass", sub=2, scale=(1, 1, 0.6))


def build_ribs():
    path = cross_section(vault_steps=56)
    profile = [(0.0, -0.075), (0.05, -0.068), (0.072, -0.045), (0.078, -0.02), (0.1, -0.012),
               (0.1, 0.012), (0.078, 0.02), (0.072, 0.045), (0.05, 0.068), (0.0, 0.075)]
    for z in (-3.82, -1.6, 0.65, 2.9):
        bm = bmesh.new()
        rings = []
        for i, (x, y) in enumerate(path):
            ax, ay = path[max(i - 1, 0)]
            bx, by = path[min(i + 1, len(path) - 1)]
            tx, ty = bx - ax, by - ay
            length = math.hypot(tx, ty)
            nx, ny = ty / length, -tx / length  # towards the inside of the room
            rings.append([bm.verts.new(P(x + nx * d, max(y + ny * d, 0.0), z + dz)) for d, dz in profile])
        for a, b in zip(rings, rings[1:]):
            for k in range(len(profile) - 1):
                bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
        orient_from_axis(bm, z)
        make_object("rib", bm, "brass", 35.0)
        for side in (-1, 1):
            box("capital", (side * (HALF_W - 0.11), SPRING, z), (0.2, 0.13, 0.2), "brass", bevel=0.03, seg=3)
            box("plinth", (side * (HALF_W - 0.1), 0.07, z), (0.19, 0.14, 0.2), "brass_dark", bevel=0.02)
    for side in (-1, 1):
        box("cove", (side * (HALF_W - 0.09), SPRING - 0.02, 0), (0.18, 0.045, 2 * HALF_L - 0.02), "brass", bevel=0.014)
        box("cove_lip", (side * (HALF_W - 0.175), SPRING + 0.03, 0), (0.018, 0.06, 2 * HALF_L - 0.02), "brass", bevel=0.006)
    tube("ridge", [(0, APEX - 0.03, -HALF_L), (0, APEX - 0.03, 0), (0, APEX - 0.03, HALF_L)], 0.035, "brass")


def orient_from_axis(bm, z):
    bm.normal_update()
    for face in bm.faces:
        c = face.calc_center_median()
        toward = P(0, 1.8, z) - c
        lateral = Vector((0, -c.y - z, 0))  # zero in the rib's own plane
        want = Vector((toward.x, -((-c.y) - z) * -30, toward.z))
        # Faces of the moulding look into the room or sideways along the hall.
        side_offset = (-c.y) - z
        want = Vector((toward.x * 0.3, -side_offset * 40, toward.z * 0.3))
        if face.normal.dot(want) < 0:
            face.normal_flip()
    bm.normal_update()


def panelled_wall(axis, fixed, lo, hi, inward):
    """Walnut wainscot with raised frames. axis 'z' is a side wall, 'x' an end wall."""

    def place(name, along, y, depth, length, height, thick, mat, bevel=0.01):
        off = fixed + inward * depth
        if axis == "z":
            box(name, (off, y, along), (thick, height, length), mat, bevel=bevel)
        else:
            box(name, (along, y, off), (length, height, thick), mat, bevel=bevel)

    length = hi - lo
    mid = (lo + hi) / 2
    place("wainscot", mid, 0.53, 0.015, length, 1.06, 0.03, "walnut", 0.004)
    place("skirting", mid, 0.07, 0.045, length, 0.14, 0.05, "walnut_dark")
    place("chair_rail", mid, 1.09, 0.055, length, 0.06, 0.09, "walnut_dark", 0.018)
    place("rail_brass", mid, 1.128, 0.095, length, 0.014, 0.016, "brass", 0.004)
    count = max(1, round(length / 0.92))
    step = length / count
    for i in range(count):
        c = lo + (i + 0.5) * step
        w = step - 0.2
        for y in (0.27, 0.93):
            place("moulding", c, y, 0.042, w, 0.045, 0.03, "walnut_dark")
        for s in (-1, 1):
            place("moulding", c + s * (w / 2 - 0.022), 0.6, 0.042, 0.045, 0.66, 0.03, "walnut_dark")
        place("raised", c, 0.6, 0.038, w - 0.16, 0.5, 0.022, "walnut", 0.011)


def build_panels():
    panelled_wall("z", -HALF_W, -3.98, 3.98, 1)
    panelled_wall("z", HALF_W, -3.98, 3.98, -1)
    panelled_wall("x", HALF_L, -3.55, 1.34, -1)
    panelled_wall("x", HALF_L, 2.86, 3.55, -1)
    panelled_wall("x", -HALF_L, -3.55, -1.98, 1)
    panelled_wall("x", -HALF_L, 1.98, 3.55, 1)
    # A brass threshold and compass arc before the window.
    for r, w in ((1.55, 0.022), (1.75, 0.008)):
        tube("inlay", [(x, 0.0, z) for x, _, z in arc((0, 0, -HALF_L), r, 0.06, math.pi - 0.06, 72, "xz")], w, "brass", seg=6)
    for k in range(1, 8):
        a = math.pi * k / 8
        r0, r1 = 1.57, 1.73
        tube("tick", [(math.cos(a) * r0, 0.0, -HALF_L + math.sin(a) * r0), (math.cos(a) * r1, 0.0, -HALF_L + math.sin(a) * r1)], 0.006, "brass", seg=5)


# ----------------------------------------------------------------- furniture

BED_X = -1.55


def build_bed():
    cx = BED_X
    box("bed_base", (cx, 0.25, 2.83), (2.02, 0.22, 2.24), "walnut", bevel=0.03, seg=3)
    box("bed_band", (cx, 0.335, 2.83), (2.035, 0.018, 2.255), "brass", bevel=0.004)
    for sx in (-0.9, 0.9):
        for z in (1.8, 3.86):
            revolve("bed_foot", [(0.035, 0), (0.05, 0.03), (0.03, 0.08), (0.055, 0.15)], (cx + sx, 0, z), "brass", 20)
    box("mattress", (cx, 0.475, 2.82), (1.9, 0.24, 2.16), "linen", bevel=0.08, seg=5)

    # The duvet drapes over both sides and the foot.
    top = 0.66

    def drape(s):
        """s runs across the bed; returns (offset, height)."""
        a = abs(s)
        flat, radius = 0.88, 0.09
        sign = math.copysign(1, s)
        if a <= flat:
            return s, top
        arc_len = radius * math.pi / 2
        if a <= flat + arc_len:
            t = (a - flat) / radius
            return sign * (flat + radius * math.sin(t)), top - radius * (1 - math.cos(t))
        return sign * (flat + radius + (a - flat - arc_len) * 0.08), top - radius - (a - flat - arc_len)

    def hem(x, y, z):
        return max(y, 0.375 + 0.007 * math.sin(x * 23 + z * 17))

    def duvet(u, v):
        s = (u - 0.5) * 2 * 1.3
        x, y = drape(s)
        z0, z1 = 1.6, 3.12
        z = z0 + v * (z1 - z0)
        if z < 1.78:  # fall over the foot of the bed
            over = (1.78 - z) / 0.18
            y -= 0.3 * over**1.6
            z = 1.78 - 0.07 * math.sin(min(over, 1) * math.pi / 2)
        n = noise.noise(Vector((x * 2.6, z * 2.2, 0.3))) * 0.028 + noise.noise(Vector((x * 7, z * 6, 2.0))) * 0.01
        fold = 0.012 * math.sin(x * 9 + noise.noise(Vector((z * 3, x, 0))) * 4) if abs(s) > 0.9 else 0
        puff = 0.035 * max(0.0, 1 - (s / 0.95) ** 2)
        return (cx + x + fold, hem(x, y + n + puff, z), z + fold * 0.5)

    bm = grid(60, 90, duvet)
    face_up(bm)
    make_object("duvet", bm, "velvet_coral", smooth=75)

    def fold_band(u, v):
        s = (u - 0.5) * 2 * 1.2
        x, y = drape(s)
        z = 3.04 + v * 0.24
        n = noise.noise(Vector((x * 3, z * 9, 5.0))) * 0.012
        return (cx + x, y + 0.045 * math.sin(v * math.pi) + 0.012 + n, z)

    bm = grid(10, 70, fold_band)
    face_up(bm)
    make_object("sheet_fold", bm, "linen", smooth=75)

    def throw(u, v):
        s = (u - 0.5) * 2 * 1.36
        x, y = drape(s)
        z = 1.95 + v * 0.42 + 0.02 * math.sin(x * 4)
        n = noise.noise(Vector((x * 5, z * 5, 9.0))) * 0.014
        puff = 0.035 * max(0.0, 1 - (s / 0.95) ** 2)
        return (cx + x * 1.008, hem(x, y + puff + 0.035 + n, z), z)

    bm = grid(18, 80, throw)
    face_up(bm)
    make_object("throw", bm, "velvet_green", smooth=75)

    for i, sx in enumerate((-0.46, 0.46)):
        superellipsoid("pillow", (cx + sx, 0.71, 3.52), (0.41, 0.12, 0.27), "linen", 0.75, 0.45, 44, 20,
                       tilt=((1, 0, 0), -0.28), bumps=0.018)
    superellipsoid("bolster", (cx + 0.08, 0.73, 3.24), (0.3, 0.1, 0.13), "velvet_green", 0.8, 0.5, 36, 16,
                   tilt=((1, 0, 0), -0.45))

    # Art-deco headboard: an arched walnut fan with brass rays.
    outline = [(cx - 1.08, 0.2), (cx + 1.08, 0.2), (cx + 1.08, 0.9)]
    for i in range(1, 40):
        a = math.pi * i / 40
        outline.append((cx + 1.08 * math.cos(a), 0.9 + 0.72 * math.sin(a)))
    outline.append((cx - 1.08, 0.9))
    prism("headboard", outline, 3.9, 3.98, "walnut_dark", bevel=0.015)
    edge = [(cx + 1.04, 0.3, 3.89)] + [
        (cx + 1.04 * math.cos(a), 0.9 + 0.68 * math.sin(a), 3.89) for a in [math.pi * i / 48 for i in range(49)]
    ] + [(cx - 1.04, 0.3, 3.89)]
    tube("headboard_edge", edge, 0.018, "brass")
    for i in range(1, 12):
        a = math.pi * i / 12
        tube("ray", [(cx + 0.22 * math.cos(a), 0.78 + 0.18 * math.sin(a), 3.892),
                     (cx + 0.98 * math.cos(a), 0.9 + 0.62 * math.sin(a), 3.892)], 0.0075, "brass", seg=6,
             taper=lambda t: 0.7 + t * 0.9)
    tube("fan_hub", [(cx + 0.22 * math.cos(a), 0.78 + 0.18 * math.sin(a), 3.89) for a in [math.pi * i / 24 for i in range(25)]], 0.014, "brass")

    # Nightstands and their globe lamps.
    for x in (-2.96, -0.14):
        disc("stand_top", 0.29, 0.6, (x, 0, 3.6), "walnut", thickness=0.04)
        revolve("stand_stem", [(0.2, 0), (0.2, 0.025), (0.05, 0.05), (0.035, 0.3), (0.05, 0.54), (0.11, 0.56)],
                (x, 0, 3.6), "brass", 32)
        revolve("lamp_base", [(0.0, 0.6), (0.085, 0.6), (0.085, 0.62), (0.02, 0.64), (0.014, 0.74), (0.045, 0.765)],
                (x, 0, 3.7), "brass", 28)
        sphere("shade_globe", (x, 0.86, 3.7), 0.11, "glow_opal", sub=3, group="shades")

    # A leather trunk at the foot.
    box("trunk", (cx, 0.21, 1.3), (1.1, 0.36, 0.44), "leather", bevel=0.035, seg=3)
    box("trunk_lid_line", (cx, 0.3, 1.3), (1.108, 0.012, 0.448), "brass_dark", bevel=0.003)
    for sx in (-0.38, 0.38):
        box("strap", (cx + sx, 0.213, 1.3), (0.06, 0.374, 0.452), "walnut_dark", bevel=0.006)
        box("clasp", (cx + sx, 0.29, 1.07), (0.075, 0.08, 0.016), "brass", bevel=0.006)


def build_desk():
    z = 0.15
    box("desk_top", (3.15, 0.755, z), (0.8, 0.05, 1.56), "walnut", bevel=0.014, seg=3)
    box("desk_inlay", (3.12, 0.782, z), (0.56, 0.006, 1.2), "velvet_green", bevel=0.002)
    box("desk_apron", (3.5, 0.66, z), (0.04, 0.14, 1.42), "walnut_dark")
    for x in (2.82, 3.48):
        for dz in (-0.72, 0.72):
            revolve("desk_leg", [(0.018, 0), (0.022, 0.06), (0.028, 0.45), (0.045, 0.73)], (x, 0, z + dz), "walnut", 20)
            revolve("desk_shoe", [(0.023, 0), (0.028, 0.05), (0.022, 0.065)], (x, 0, z + dz), "brass", 20)
    box("drawers", (3.17, 0.65, z + 0.5), (0.68, 0.16, 0.44), "walnut", bevel=0.01)
    for dz in (0.39, 0.61):
        sphere("knob", (2.815, 0.65, z + dz), 0.022, "brass")

    # Chair, facing the desk.
    sx, sz = 2.42, 0.12
    box("chair_seat", (sx, 0.44, sz), (0.48, 0.05, 0.48), "walnut", bevel=0.015)
    superellipsoid("chair_pad", (sx + 0.01, 0.49, sz), (0.22, 0.045, 0.22), "velvet_green", 0.6, 0.35, 36, 12)
    for dx in (-0.2, 0.2):
        for dz in (-0.2, 0.2):
            tube("chair_leg", [(sx + dx * 1.12, 0.0, sz + dz * 1.1), (sx + dx, 0.43, sz + dz)], 0.022, "walnut",
                 taper=lambda t: 0.6 + 0.5 * t)
    for dz in (-0.2, 0.2):
        tube("chair_post", [(sx - 0.2, 0.44, sz + dz), (sx - 0.245, 0.75, sz + dz), (sx - 0.29, 0.98, sz + dz)], 0.022, "walnut")
    box("chair_top", (sx - 0.285, 0.93, sz), (0.04, 0.12, 0.46), "walnut", bevel=0.016, tilt=((0, 0, 1), 0.17))
    for dz in (-0.07, 0.07):
        tube("chair_slat", [(sx - 0.22, 0.46, sz + dz), (sx - 0.275, 0.9, sz + dz)], 0.012, "brass", seg=8)

    # The reservation ledger, lying open and facing the chair.
    lx, lz = 3.0, 0.08
    box("ledger_cover", (lx, 0.792, lz), (0.38, 0.016, 0.56), "leather", bevel=0.005)

    def page(side):
        def fn(u, v):
            across = u * 0.255
            lift = 0.032 * math.sin(min(u * 1.6, 1.0) * math.pi * 0.62) * (1 - 0.35 * u)
            return (lx - 0.17 + v * 0.34, 0.803 + lift, lz + side * (0.004 + across))

        bm = grid(2, 14, fn)
        orient(bm, (lx, 3, lz))
        layer = bm.loops.layers.uv.new("tex")
        for face in bm.faces:
            for loop in face.loops:
                c = loop.vert.co
                x, zz = c.x, -c.y
                loop[layer].uv = (0.5 + (zz - lz) / 0.53, (x - (lx - 0.17)) / 0.34)
        make_object("ledger_page", bm, "art_ledger", smooth=60, uv=False)

    page(-1)
    page(1)
    tube("ribbon", [(lx - 0.02, 0.84, lz), (lx - 0.17, 0.812, lz + 0.012), (lx - 0.22, 0.79, lz + 0.03)], 0.006, "velvet_coral", seg=6)

    # Banker's lamp.
    bx, bz = 3.33, -0.42
    revolve("bank_base", [(0.0, 0.78), (0.1, 0.78), (0.1, 0.8), (0.085, 0.815), (0.02, 0.825)], (bx, 0, bz), "brass", 36)
    tube("bank_stem", [(bx, 0.82, bz), (bx + 0.02, 0.96, bz), (bx, 1.08, bz), (bx - 0.07, 1.15, bz)], 0.012, "brass")

    def shade(u, v):
        a = math.pi * (0.04 + 0.92 * u)
        length = -0.21 + 0.42 * v
        dome = math.sqrt(max(0.0, 1 - (abs(length) / 0.215) ** 6))
        return (bx - 0.09 + 0.105 * math.cos(a) * dome, 1.13 + 0.085 * math.sin(a) * dome, bz + length)

    bm = grid(24, 20, shade)
    recalc(bm)
    make_object("bank_shade", bm, "glow_green", smooth=60)
    tube("bank_chain", [(bx - 0.18, 1.13, bz + 0.13), (bx - 0.18, 1.02, bz + 0.13)], 0.003, "brass", seg=5)
    sphere("bank_pull", (bx - 0.18, 1.01, bz + 0.13), 0.01, "brass")

    # Teacup and saucer, which will rattle.
    tx, tz = 2.93, 0.66
    revolve("saucer", [(0.0, 0.786), (0.04, 0.786), (0.072, 0.8), (0.074, 0.806), (0.045, 0.795), (0.0, 0.795)], (tx, 0, tz), "porcelain", 36, group="teacup")
    revolve("cup", [(0.0, 0.797), (0.024, 0.797), (0.038, 0.825), (0.045, 0.868), (0.0415, 0.868), (0.035, 0.826), (0.022, 0.808), (0.0, 0.808)], (tx, 0, tz), "porcelain", 36, group="teacup")
    disc("tea", 0.0395, 0.852, (tx, 0, tz), "leather", thickness=0.004, group="teacup")
    tube("cup_handle", [(tx - 0.038 - 0.026 * math.sin(a), 0.834 + 0.024 * math.cos(a), tz) for a in [math.pi * i / 12 for i in range(13)]], 0.0055, "porcelain", seg=8, group="teacup")

    # Books, inkwell and a brass spyglass.
    y = 0.78
    for i, (mat, w, d, h) in enumerate([("velvet_green", 0.2, 0.28, 0.045), ("leather", 0.18, 0.26, 0.038), ("velvet_coral", 0.15, 0.22, 0.032)]):
        a = random.uniform(-0.2, 0.2)
        box("book", (3.33, y + h / 2, 0.66), (w, h, d), mat, bevel=0.006, turn=((3.33, 0, 0.66), a))
        box("book_pages", (3.33, y + h / 2, 0.66), (w - 0.012, h - 0.012, d + 0.004), "paper", bevel=0.001, turn=((3.33, 0, 0.66), a))
        y += h
    revolve("inkwell", [(0.0, 0.78), (0.035, 0.78), (0.04, 0.82), (0.018, 0.835), (0.018, 0.85), (0.0, 0.85)], (3.34, 0, 0.34), "bottle", 24)
    tube("quill", [(3.34, 0.84, 0.34), (3.37, 0.93, 0.3), (3.42, 1.02, 0.25)], 0.006, "paper", seg=6, taper=lambda t: 0.4 + 2.2 * math.sin(t * math.pi))
    for r, a, b in ((0.022, -0.55, -0.42), (0.028, -0.42, -0.29), (0.033, -0.29, -0.2)):
        tube("spyglass", [(2.9, 0.815, a + 0.62 - 0.62), (2.9, 0.815, b + 0.62 - 0.62)], r, "brass", seg=20)


def round_picture(name, center, radius, normal, mat, seg=56):
    """A flat circular card whose texture fills the circle."""
    n = Vector(normal).normalized()
    up = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((0, 0, -1))
    right = up.cross(n).normalized()
    up = n.cross(right).normalized()
    c = Vector(center)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("tex")
    offsets = [(math.cos(2 * math.pi * i / seg), math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    verts = [bm.verts.new(P(*(c + right * (x * radius) + up * (y * radius)))) for x, y in offsets]
    face = bm.faces.new(verts)
    bm.normal_update()
    if face.normal.dot(P(*n)) < 0:
        face.normal_flip()
    for loop in face.loops:
        x, y = offsets[verts.index(loop.vert)]
        loop[layer].uv = (0.5 + x / 2, 0.5 + y / 2)
    return make_object(name, bm, mat, 30.0, uv=False)


def build_wall_things():
    # The survey chart over the desk.
    x, y, z = HALF_W - 0.03, 1.86, -0.18
    picture("chart", (x - 0.012, y, z), 1.12, 0.76, (-1, 0, 0), "art_chart")
    for dy in (-0.4, 0.4):
        box("frame_h", (x - 0.01, y + dy, z), (0.035, 0.05, 1.2), "brass_dark", bevel=0.012)
    for dz in (-0.58, 0.58):
        box("frame_v", (x - 0.01, y, z + dz), (0.035, 0.84, 0.05), "brass_dark", bevel=0.012)

    # Depth gauge. The needle is separate so it can swing.
    gx, gy, gz = HALF_W - 0.05, 1.8, 0.98
    side = Matrix.Rotation(math.radians(90), 4, "Y")  # spin axis now points along x
    revolve("gauge_ring", [(0.2, -0.04), (0.245, -0.035), (0.255, 0.0), (0.235, 0.022), (0.2, 0.018), (0.195, -0.005)],
            (gx, gy, gz), "brass", 56, matrix=side)
    round_picture("gauge_face", (gx + 0.006, gy, gz), 0.205, (-1, 0, 0), "art_gauge")
    box("needle", (gx - 0.006, gy + 0.065, gz), (0.006, 0.15, 0.012), "lacquer", bevel=0.002, group="needle")
    sphere("needle_hub", (gx - 0.008, gy, gz), 0.018, "brass")

    # Lamp switch by the way out, with its own little sign.
    sx, sy, sz = HALF_W - 0.075, 1.36, 2.25
    box("switch_plate", (sx + 0.028, sy, sz), (0.022, 0.24, 0.16), "brass", bevel=0.008)
    for dy in (-0.095, 0.095):
        sphere("screw", (sx + 0.016, sy + dy, sz), 0.009, "brass_dark")
    revolve("switch_boss", [(0.028, 0), (0.034, 0.006), (0.022, 0.014), (0.0, 0.016)], (sx + 0.018, sy, sz), "brass_dark", 24,
            matrix=Matrix.Rotation(math.radians(-90), 4, "Y"))
    tube("lever", [(sx + 0.01, sy, sz), (sx - 0.052, sy, sz)], 0.011, "brass", group="lever")
    sphere("lever_knob", (sx - 0.058, sy, sz), 0.022, "lacquer", sub=3, group="lever")
    picture("switch_sign", (sx + 0.012, sy + 0.19, sz), 0.2, 0.07, (-1, 0, 0), "art_lamps")
    box("sign_back", (sx + 0.028, sy + 0.19, sz), (0.02, 0.084, 0.214), "walnut_dark", bevel=0.006)

    # Shelf of finds on the left wall.
    lx = -HALF_W
    box("shelf", (lx + 0.14, 1.56, 1.45), (0.26, 0.045, 1.2), "walnut", bevel=0.01)
    for z in (1.0, 1.9):
        tube("bracket", [(lx + 0.02, 1.33, z), (lx + 0.08, 1.45, z), (lx + 0.22, 1.54, z)], 0.012, "brass")
    spiral = []
    taper_r = []
    for i in range(161):
        t = i / 160
        a = t * math.pi * 5.4
        r = 0.012 * math.exp(0.145 * a)
        spiral.append((lx + 0.17, 1.705 + math.sin(a) * r * 0.92, 1.12 + math.cos(a) * r))
        taper_r.append(r)
    top = max(taper_r)
    tube("ammonite", spiral, 0.048, "shell", seg=14, taper=lambda t: 0.08 + taper_r[min(160, int(t * 160))] / top)
    for z, s in ((1.5, 1.0), (1.68, 0.72)):
        revolve("bottle", [(0.0, 0), (0.06, 0.0), (0.065, 0.02), (0.065, 0.13), (0.022, 0.19), (0.018, 0.25), (0.025, 0.262), (0.0, 0.262)],
                (lx + 0.14, 1.583, z), "bottle", 28, matrix=Matrix.Scale(s, 4))
    revolve("globe_stand", [(0.06, 0), (0.065, 0.012), (0.012, 0.03), (0.012, 0.07)], (lx + 0.14, 1.583, 1.91), "brass", 24)
    sphere("globe", (lx + 0.14, 1.72, 1.91), 0.075, "bottle", sub=3)

    # A child's drawing of the neighbour, pinned up by an earlier guest.
    picture("drawing", (lx + 0.045, 1.88, -0.35), 0.58, 0.44, (1, 0, 0), "art_drawing")
    for dy in (-0.235, 0.235):
        box("draw_frame", (lx + 0.04, 1.88 + dy, -0.35), (0.03, 0.035, 0.66), "walnut_dark")
    for dz in (-0.31, 0.31):
        box("draw_frame", (lx + 0.04, 1.88, -0.35 + dz), (0.03, 0.5, 0.035), "walnut_dark")

    # A sea fan in a brass pot, back right.
    px, pz = 3.22, 3.55
    revolve("pot", [(0.0, 0), (0.13, 0), (0.19, 0.08), (0.21, 0.34), (0.23, 0.38), (0.2, 0.4), (0.17, 0.36), (0.0, 0.36)], (px, 0, pz), "brass", 40)
    rnd = random.Random(7)

    def branch(origin, angle, lean, length, radius, depth):
        ox, oy, oz = origin
        mx = ox + math.sin(angle) * length * 0.5 * 0.7
        end = (ox + math.sin(angle) * length * 0.7, oy + math.cos(angle) * length, oz + lean * length)
        mid = (mx + rnd.uniform(-0.02, 0.02), oy + math.cos(angle) * length * 0.55, oz + lean * length * 0.4)
        tube("fan", [origin, mid, end], radius, "coral", seg=6, taper=lambda t: 1 - 0.35 * t)
        if depth:
            for d in (-1, 1):
                branch(end, angle + d * rnd.uniform(0.3, 0.7), lean * 0.6 + rnd.uniform(-0.12, 0.08),
                       length * rnd.uniform(0.68, 0.82), radius * 0.68, depth - 1)

    for a in (-0.5, 0.05, 0.55):
        branch((px + a * 0.06, 0.36, pz), a * 0.7, -0.05, 0.36, 0.02, 3)


def build_armchair():
    cx, cz, ang = -2.4, -1.75, math.radians(-48)
    turn = ((cx, 0, cz), ang)

    def at(x, y, z):
        return (cx + x, y, cz + z)

    box("arm_base", at(0, 0.27, 0.02), (0.86, 0.22, 0.8), "velvet_green", bevel=0.07, seg=4, turn=turn)
    superellipsoid("arm_seat", at(0, 0.43, -0.05), (0.31, 0.085, 0.36), "velvet_green", 0.55, 0.3, 48, 18, turn=turn)
    superellipsoid("arm_back", at(0, 0.82, 0.36), (0.38, 0.47, 0.11), "velvet_green", 0.6, 0.45, 48, 20, turn=turn, tilt=((1, 0, 0), 0.2))
    superellipsoid("arm_cushion", at(0.02, 0.655, 0.125), (0.2, 0.18, 0.08), "velvet_coral", 0.75, 0.55, 36, 16, turn=turn, tilt=((1, 0, 0), 0.25))
    for s in (-1, 1):
        box("arm_side", at(s * 0.39, 0.45, 0.0), (0.13, 0.26, 0.76), "velvet_green", bevel=0.055, seg=4, turn=turn)
        obj = superellipsoid("arm_roll", at(s * 0.4, 0.6, -0.01), (0.1, 0.085, 0.4), "velvet_green", 0.85, 1.0, 32, 16, turn=turn)
        superellipsoid("arm_wing", at(s * 0.37, 0.93, 0.33), (0.065, 0.27, 0.15), "velvet_green", 0.75, 0.6, 28, 16, turn=turn, tilt=((1, 0, 0), 0.18))
        for k in range(7):
            sphere("stud", (cx + s * 0.458, 0.2, cz - 0.34 + k * 0.113), 0.012, "brass", sub=1).data.transform(yaw(turn[0], ang))
    for sx in (-0.34, 0.34):
        for sz in (-0.3, 0.34):
            obj = revolve("arm_foot", [(0.02, 0), (0.026, 0.04), (0.02, 0.08), (0.04, 0.17)], at(sx, 0, sz), "brass", 20)
            obj.data.transform(yaw(turn[0], ang))

    # Side table and gramophone.
    tx, tz = -3.02, -0.68
    disc("table_top", 0.34, 0.62, (tx, 0, tz), "walnut", thickness=0.035)
    revolve("table_stem", [(0.04, 0.2), (0.055, 0.3), (0.03, 0.4), (0.04, 0.6)], (tx, 0, tz), "walnut", 24)
    for k in range(3):
        a = 2 * math.pi * k / 3 + 0.5
        tube("table_leg", [(tx, 0.26, tz), (tx + math.cos(a) * 0.16, 0.16, tz + math.sin(a) * 0.16),
                           (tx + math.cos(a) * 0.28, 0.012, tz + math.sin(a) * 0.28)], 0.022, "walnut")
    box("gramo_case", (tx + 0.02, 0.7, tz), (0.38, 0.16, 0.38), "walnut_dark", bevel=0.02, seg=3)
    box("gramo_trim", (tx + 0.02, 0.775, tz), (0.39, 0.012, 0.39), "brass", bevel=0.003)
    disc("record", 0.165, 0.8, (tx + 0.04, 0, tz + 0.01), "lacquer", 64, 0.008, group="record")
    disc("label", 0.05, 0.802, (tx + 0.04, 0, tz + 0.01), "velvet_coral", 32, 0.003, group="record")
    disc("spindle", 0.006, 0.818, (tx + 0.04, 0, tz + 0.01), "brass", 12, 0.02, group="record")
    tube("tone_arm", [(tx - 0.13, 0.79, tz - 0.14), (tx - 0.14, 0.87, tz - 0.13), (tx - 0.03, 0.86, tz - 0.05), (tx + 0.02, 0.815, tz - 0.02)], 0.012, "brass")
    # The horn: a flower of brass turned toward the room.
    neck = [(tx - 0.13, 0.79, tz + 0.12), (tx - 0.16, 0.92, tz + 0.1), (tx - 0.14, 1.03, tz + 0.04), (tx - 0.06, 1.09, tz - 0.01)]
    tube("horn_neck", neck, 0.022, "brass", taper=lambda t: 0.8 + t * 0.7)
    axis = Vector((0.86, 0.36, -0.35)).normalized()
    rot = P(0, 1, 0).rotation_difference(P(*axis)).to_matrix().to_4x4()
    profile = []
    for i in range(22):
        t = i / 21
        profile.append((0.033 + 0.235 * t**2.6, t * 0.38))
    inner = [(r - 0.006, h) for r, h in reversed(profile)]
    revolve("horn", profile + [(0.272, 0.386)] + inner, (tx - 0.07, 1.087, tz - 0.01), "brass", 56, matrix=rot)

    # Standing lamp behind the chair.
    fx, fz = -3.13, -2.88
    revolve("floor_base", [(0.0, 0), (0.19, 0), (0.19, 0.025), (0.14, 0.04), (0.03, 0.07), (0.022, 0.12)], (fx, 0, fz), "brass", 40)
    stem = [(fx, 0.08, fz), (fx, 0.9, fz), (fx + 0.015, 1.5, fz + 0.02), (fx + 0.08, 1.82, fz + 0.1), (fx + 0.22, 1.95, fz + 0.23), (fx + 0.38, 1.9, fz + 0.36)]
    tube("floor_stem", stem, 0.018, "brass")
    hx, hy, hz = fx + 0.38, 1.66, fz + 0.36
    revolve("shade_floor", [(0.24, 0.0), (0.2, 0.08), (0.13, 0.17), (0.05, 0.22), (0.0, 0.23)], (hx, hy, hz), "glow_shade", 48, group="shades")
    tube("shade_rim", [(hx + 0.241 * math.cos(a), hy, hz + 0.241 * math.sin(a)) for a in [2 * math.pi * i / 48 for i in range(49)]], 0.008, "brass", seg=6)
    for k in range(40):
        a = 2 * math.pi * k / 40
        x, z = hx + 0.236 * math.cos(a), hz + 0.236 * math.sin(a)
        tube("fringe", [(x, hy, z), (x, hy - 0.055, z)], 0.0028, "brass", seg=4)


def build_button():
    x, z = 1.98, -2.72
    revolve("pedestal", [(0.0, 0), (0.29, 0), (0.29, 0.04), (0.25, 0.05), (0.24, 0.09), (0.11, 0.13), (0.08, 0.2),
                         (0.07, 0.5), (0.095, 0.53), (0.07, 0.56), (0.062, 0.86), (0.09, 0.93), (0.185, 0.97),
                         (0.2, 0.995), (0.2, 1.02), (0.18, 1.032), (0.0, 1.032)], (x, 0, z), "brass", 64)
    revolve("collar", [(0.0, 1.03), (0.16, 1.03), (0.16, 1.052), (0.142, 1.068), (0.118, 1.068), (0.115, 1.045), (0.0, 1.045)], (x, 0, z), "brass_dark", 48)
    revolve("cap", [(0.0, 1.045), (0.11, 1.045), (0.112, 1.08), (0.103, 1.107), (0.078, 1.128), (0.042, 1.14), (0.0, 1.143)], (x, 0, z), "red", 48, group="cap")
    for k in range(8):
        a = 2 * math.pi * k / 8
        sphere("bolt", (x + 0.178 * math.cos(a), 1.034, z + 0.178 * math.sin(a)), 0.011, "brass_dark")
    # An engraved plaque, angled toward the room.
    n = Vector((-0.45, 0.55, 0.7)).normalized()
    c = Vector((x, 0.82, z)) + Vector((-0.11, 0, 0.17))
    picture("plaque", tuple(c), 0.32, 0.12, tuple(n), "art_plaque")
    rot = P(0, 0, 1).rotation_difference(P(*n)).to_matrix().to_4x4()
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    xform(bm, Matrix.Diagonal((0.35, 0.018, 0.15, 1)))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.006, segments=2, profile=0.5, affect="EDGES")
    xform(bm, rot)
    xform(bm, Matrix.Translation(P(*(c - n * 0.012))))
    make_object("plaque_back", bm, "brass_dark")
    tube("plaque_arm", [(x, 0.76, z), tuple(c - n * 0.02)], 0.016, "brass")


def build_door():
    cx, z = 2.1, HALF_L
    w, spring = 0.6, 1.72

    def arch(r, n=28, base=0.02):
        pts = [(cx + r, base)]
        for i in range(n + 1):
            a = math.pi * i / n
            pts.append((cx + r * math.cos(a), spring + r * math.sin(a)))
        pts.append((cx - r, base))
        return pts

    prism("door", arch(w), z - 0.07, z, "walnut_dark", bevel=0.012)
    tube("door_frame", [(x, y, z - 0.075) for x, y in arch(w + 0.06)], 0.065, "brass", seg=14)
    tube("door_inner", [(x, y, z - 0.075) for x, y in arch(w - 0.09, base=0.14)], 0.012, "brass", seg=8)
    for x, y in arch(w + 0.06, 14, 0.3):
        sphere("door_rivet", (x, y, z - 0.142), 0.017, "brass_dark", sub=1)
    # A little porthole into the dry corridor.
    py = 1.72
    tube("port_ring", [(cx + 0.19 * math.cos(a), py + 0.19 * math.sin(a), z - 0.085) for a in [2 * math.pi * i / 40 for i in range(41)]], 0.035, "brass", seg=10, cap=False)
    picture("port_glass", (cx, py, z - 0.074), 0.34, 0.34, (0, 0, -1), "dark")
    # Hand wheel.
    wy = 1.08
    tube("wheel", [(cx + 0.19 * math.cos(a), wy + 0.19 * math.sin(a), z - 0.15) for a in [2 * math.pi * i / 40 for i in range(41)]], 0.022, "brass", seg=10, cap=False)
    for k in range(4):
        a = math.pi * k / 4
        tube("spoke", [(cx - 0.19 * math.cos(a), wy - 0.19 * math.sin(a), z - 0.15), (cx + 0.19 * math.cos(a), wy + 0.19 * math.sin(a), z - 0.15)], 0.012, "brass", seg=8)
    tube("axle", [(cx, wy, z - 0.07), (cx, wy, z - 0.17)], 0.035, "brass", seg=16)
    for y in (0.5, 1.6):
        box("hinge", (cx + w - 0.07, y, z - 0.085), (0.2, 0.07, 0.03), "brass_dark", bevel=0.01)


def build_reliefs():
    """A line drawing of the neighbour in brass wire, over the bed."""
    z = HALF_L - 0.03
    cx, cy = BED_X + 0.05, 2.45

    def spline(points, radius, taper=None, steps=12, mat="brass"):
        pts = []
        ext = [points[0]] + points + [points[-1]]
        for i in range(1, len(ext) - 2):
            p0, p1, p2, p3 = (Vector((*ext[i + k], 0)) for k in (-1, 0, 1, 2))
            for j in range(steps):
                t = j / steps
                v = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                           + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
                pts.append((cx - v.x, cy + v.y, z))
        pts.append((cx - points[-1][0], cy + points[-1][1], z))
        tube("relief", pts, radius, mat, seg=8, taper=taper)

    # back and belly, head to the left of a viewer facing the wall
    spline([(-1.45, -0.02), (-1.25, 0.3), (-0.75, 0.47), (-0.05, 0.38), (0.55, 0.14), (1.0, 0.1), (1.3, 0.3), (1.55, 0.55)], 0.017,
           lambda t: 1.0 - 0.6 * t)
    spline([(-1.45, -0.02), (-1.15, -0.2), (-0.6, -0.22), (0.0, -0.14), (0.55, -0.04), (1.0, 0.0), (1.35, 0.17), (1.55, 0.55)], 0.013,
           lambda t: 1.0 - 0.55 * t)
    spline([(1.55, 0.55), (1.38, 0.62), (1.24, 0.82)], 0.012, lambda t: 1 - 0.75 * t)
    spline([(1.55, 0.55), (1.75, 0.6), (1.93, 0.77)], 0.012, lambda t: 1 - 0.75 * t)
    spline([(-0.55, -0.12), (-0.38, -0.42), (-0.05, -0.55), (-0.17, -0.34), (-0.22, -0.16)], 0.009, lambda t: 1 - 0.3 * t)
    spline([(-1.4, -0.05), (-1.05, 0.02), (-0.72, -0.02), (-0.5, -0.07)], 0.008, lambda t: 1 - 0.5 * t)
    for k in range(4):
        x0 = -1.05 + k * 0.2
        spline([(x0, -0.1), (x0 + 0.35, -0.135 + 0.008 * k), (x0 + 0.7, -0.1 + 0.02 * k)], 0.0045, lambda t: math.sin(math.pi * (0.1 + 0.8 * t)))
    # her eye
    for r, w in ((0.095, 0.009), (0.052, 0.006)):
        tube("eye_ring", [(cx + 1.0 + r * math.cos(a), cy + 0.13 + r * 0.8 * math.sin(a), z) for a in [2 * math.pi * i / 32 for i in range(33)]], w, "brass", seg=8, cap=False)
    sphere("eye_pupil", (cx + 1.0, cy + 0.13, z + 0.008), 0.025, "brass", sub=2, scale=(1, 1, 0.5))
    for i in range(15):
        t = i / 14
        x = -0.75 + 1.9 * t
        y = 0.2 - 0.17 * t + 0.07 * math.sin(t * 5.5)
        sphere("lantern_dot", (cx - x, cy + y, z + 0.008), 0.014 - 0.006 * t, "brass", sub=1)
    # The room's number over the door.
    box("number_back", (2.1, 2.62, HALF_L - 0.02), (0.36, 0.24, 0.025), "brass", bevel=0.02, seg=3)
    picture("number", (2.1, 2.62, HALF_L - 0.034), 0.3, 0.19, (0, 0, -1), "art_number")


def build_chandelier():
    x, z = 0.0, -0.35
    y = 3.28
    tube("chain", [(x, APEX - 0.02, z), (x, y + 0.36, z)], 0.014, "brass", seg=10, group="chandelier")
    revolve("rose", [(0.0, APEX - 0.06), (0.1, APEX - 0.045), (0.14, APEX - 0.01)], (x, 0, z), "brass", 32, group="chandelier")
    revolve("crown", [(0.0, y + 0.37), (0.05, y + 0.36), (0.07, y + 0.3), (0.13, y + 0.27)], (x, 0, z), "brass", 32, group="chandelier")
    dome = [(0.13, y + 0.275)]
    for i in range(1, 13):
        a = math.radians(70) * (1 - i / 12)
        dome.append((0.44 * math.cos(a), y - 0.02 + 0.31 * math.sin(a)))
    revolve("shade_dome", dome, (x, 0, z), "glow_opal", 64, group="chandelier_glass")
    for k in range(8):
        a = 2 * math.pi * k / 8
        rib = [(x + (r + 0.006) * math.cos(a), h + 0.004, z + (r + 0.006) * math.sin(a)) for r, h in dome]
        tube("dome_rib", rib, 0.008, "brass", seg=6, group="chandelier")
    tube("dome_rim", [(x + 0.445 * math.cos(a), y - 0.02, z + 0.445 * math.sin(a)) for a in [2 * math.pi * i / 64 for i in range(65)]], 0.018, "brass", group="chandelier")
    rnd = random.Random(21)
    # Trailing tentacles of brass wire, each ending in a drop of light.
    for k in range(18):
        a = 2 * math.pi * k / 18
        r0 = 0.41 if k % 2 else 0.3
        length = rnd.uniform(0.34, 0.78) if k % 2 else rnd.uniform(0.55, 0.95)
        phase = rnd.uniform(0, 6.28)
        pts = []
        for i in range(17):
            t = i / 16
            r = r0 + 0.07 * math.sin(t * 5.2 + phase) * t + 0.05 * t
            swirl = a + 0.16 * math.sin(t * 4 + phase) * t
            pts.append((x + r * math.cos(swirl), y - 0.02 - length * t, z + r * math.sin(swirl)))
        tube("tentacle", pts, 0.0048, "brass", seg=5, group="chandelier", taper=lambda t: 1 - 0.55 * t)
        ex, ey, ez = pts[-1]
        sphere("shade_bead", (ex, ey - 0.02, ez), 0.022, "glow_bead", sub=2, scale=(1, 1.5, 1), group="chandelier_glass")
    sphere("shade_heart", (x, y - 0.06, z), 0.085, "glow_bead", sub=3, group="chandelier_glass")
    tube("heart_stem", [(x, y + 0.3, z), (x, y + 0.02, z)], 0.01, "brass", group="chandelier")


def build_small_things():
    # Slippers left beside the bed.
    for i, (x, z, a) in enumerate([(-0.33, 2.1, 0.2), (-0.12, 2.16, -0.12)]):
        superellipsoid("slipper", (x, 0.035, z), (0.058, 0.032, 0.135), "velvet_green", 0.8, 0.8, 24, 10, turn=((x, 0, z), a))
        superellipsoid("slipper_top", (x, 0.064, z - 0.045), (0.056, 0.028, 0.07), "velvet_coral", 0.9, 0.9, 24, 10, turn=((x, 0, z), a))
    # A guestbook on the nightstand.
    gx, gz = -0.17, 3.47
    turn = ((gx, 0, gz), -0.25)
    box("guest_cover", (gx, 0.628, gz), (0.21, 0.052, 0.27), "velvet_green", bevel=0.008, turn=turn)
    box("guest_pages", (gx + 0.008, 0.628, gz), (0.205, 0.038, 0.255), "paper", bevel=0.002, turn=turn)
    box("guest_band", (gx, 0.656, gz), (0.13, 0.004, 0.05), "brass", bevel=0.001, turn=turn)
    # The rug.
    disc("rug", 1.42, 0.011, (0.15, 0, -0.55), "rug", 128, 0.012)


# -------------------------------------------------------------------- lights


def light(name, kind, position, energy, color, size=0.1, size_y=None, aim=None, group="lamps"):
    data = bpy.data.lights.new(name, kind)
    data.energy = energy
    data.color = color
    if kind == "AREA":
        data.shape = "DISK" if size_y is None else "RECTANGLE"
        data.size = size
        if size_y is not None:
            data.size_y = size_y
    else:
        data.shadow_soft_size = size
    obj = bpy.data.objects.new(name, data)
    obj.location = P(*position)
    if aim:
        obj.rotation_euler = P(*aim).normalized().to_track_quat("-Z", "Y").to_euler()
    obj["group"] = group
    COLL.objects.link(obj)
    return obj


def build_lights():
    warm = (1.0, 0.6, 0.3)
    soft = (1.0, 0.7, 0.45)
    light("chandelier", "POINT", (0, 3.15, -0.35), 95, soft, 0.22)
    light("chandelier_up", "POINT", (0, 3.82, -0.35), 8, soft, 0.1)
    for x in (-2.96, -0.14):
        light("bedside", "POINT", (x, 0.86, 3.7), 9, warm, 0.11)
    light("banker", "AREA", (3.24, 1.115, -0.42), 4.5, (1.0, 0.72, 0.42), 0.38, 0.1, aim=(-0.25, -1, 0))
    light("floorlamp", "POINT", (-2.75, 1.7, -2.52), 30, warm, 0.07)
    for side in (-1, 1):
        light("cove", "AREA", (side * (HALF_W - 0.09), SPRING + 0.03, 0), 11, warm, 7.6, 0.05, aim=(-side * 0.55, 1, 0))
    light("button_spot", "AREA", (1.98, 2.7, -2.72), 3, soft, 0.18, aim=(0, -1, 0))
    light("window", "AREA", (0, WIN_C[1], -HALF_L - 0.45), 85, (0.16, 0.5, 1.0), 3.1, aim=(0, -0.12, 1), group="window")
    world = bpy.data.worlds.new("black")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)
    scene.world = world


# ----------------------------------------------------------- unwrap and bake


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    result = bpy.context.view_layer.objects.active
    result.name = name
    result.data.name = name
    return result


def assemble():
    grouped = {o.name for objs in SEPARATE.values() for o in objs}
    static = [o for o in COLL.objects if o.type == "MESH" and o.name not in grouped]
    parts = {name: join(objs, name) for name, objs in SEPARATE.items()}
    parts["room"] = join(static, "room")
    # Pivots, so the engine can move these parts naturally.
    pivots = {
        "cap": (1.98, 1.045, -2.72),
        "lever": (HALF_W - 0.06, 1.36, 2.25),
        "needle": (HALF_W - 0.056, 1.8, 0.98),
        "record": (-2.98, 0.8, -0.67),
        "teacup": (2.93, 0.79, 0.66),
        "chandelier": (0, APEX - 0.02, -0.35),
        "chandelier_glass": (0, APEX - 0.02, -0.35),
    }
    for name, point in pivots.items():
        obj = parts[name]
        offset = P(*point)
        obj.data.transform(Matrix.Translation(-offset))
        obj.location = offset
    # Lamp shades glow but must not trap the lamp inside them.
    for name in ("shades", "chandelier_glass"):
        parts[name].visible_shadow = False
    return parts


def needs_light(obj, poly):
    """Pure metals have no diffuse light to bake, and nobody sees under a plank."""
    name = obj.data.materials[poly.material_index].name
    if name in ("brass", "brass_dark"):
        return False
    if name.startswith("floor_") or name == "dark":
        world = obj.matrix_world @ poly.center
        if poly.normal.z < 0.5 and world.z < 0.001:
            return False
    return True


def unwrap(parts):
    objects = list(parts.values())
    for obj in objects:
        layers = obj.data.uv_layers
        layers.new(name="light")
        layers.active = layers["light"]

    def edit(faces):
        """Enter edit mode on every part with the chosen faces selected."""
        for obj in objects:
            mesh = obj.data
            chosen = [faces(obj, poly) for poly in mesh.polygons]
            mesh.vertices.foreach_set("select", [False] * len(mesh.vertices))
            mesh.edges.foreach_set("select", [False] * len(mesh.edges))
            mesh.polygons.foreach_set("select", chosen)
            for poly, on in zip(mesh.polygons, chosen):
                if on:
                    for index in poly.vertices:
                        mesh.vertices[index].select = True
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = parts["room"]
        bpy.context.tool_settings.mesh_select_mode = (False, False, True)
        bpy.ops.object.mode_set(mode="EDIT")

    edit(needs_light)
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, correct_aspect=True)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=2.5 / SIZE, margin_method="ADD", rotate=True, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")

    # Keep a small empty corner, and park every unlit face in it.
    for obj in objects:
        layer = obj.data.uv_layers["light"]
        coords = np.empty(len(obj.data.loops) * 2, dtype=np.float32)
        layer.uv.foreach_get("vector", coords)
        coords = coords.reshape(-1, 2) * 0.994 + 0.006
        for poly in obj.data.polygons:
            if not needs_light(obj, poly):
                coords[poly.loop_start : poly.loop_start + poly.loop_total] = (0.002, 0.002)
        layer.uv.foreach_set("vector", coords.ravel())


def bake(parts, group):
    for obj in COLL.objects:
        if obj.type == "LIGHT":
            obj.hide_render = obj["group"] != group
    for bsdf, strength in EMITTERS.values():
        bsdf.inputs["Emission Strength"].default_value = strength if group == "lamps" else 0.0

    image = bpy.data.images.new(f"bake_{group}", SIZE, SIZE, alpha=True, float_buffer=True)
    for m in MATERIALS.values():
        nodes = m.node_tree.nodes
        node = nodes.get("bake") or nodes.new("ShaderNodeTexImage")
        node.name = "bake"
        node.image = image
        nodes.active = node

    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts.values():
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts["room"]
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=0, use_clear=True)

    pixels = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(SIZE, SIZE, 4)


def denoise(rgb, mask):
    """A gentle edge-preserving filter that never mixes separate UV islands."""
    log = np.log1p(rgb * 8.0)
    total = np.zeros_like(rgb)
    weight = np.zeros(mask.shape, dtype=np.float32)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            shifted = np.roll(rgb, (dy, dx), (0, 1))
            guide = np.roll(log, (dy, dx), (0, 1))
            w = np.exp(-(dx * dx + dy * dy) / 4.5) * np.exp(-np.sum((guide - log) ** 2, axis=2) / 0.035)
            w = w * np.roll(mask, (dy, dx), (0, 1))
            total += shifted * w[..., None]
            weight += w
    out = total / np.maximum(weight, 1e-6)[..., None]
    return np.where(mask[..., None] > 0, out, rgb)


def dilate(rgb, mask, steps):
    """Grow each island's edge into the empty texels around it, so filtering never
    reaches black. Blender's own margin is applied object by object and paints over
    the neighbouring islands of other objects, so it is done here, once."""
    out = rgb.copy()
    filled = mask > 0
    around = [(dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx]
    for _ in range(steps):
        total = np.zeros_like(out)
        count = np.zeros(filled.shape, dtype=np.float32)
        for shift in around:
            near = np.roll(filled, shift, (0, 1))
            total += np.roll(out, shift, (0, 1)) * near[..., None]
            count += near
        grow = ~filled & (count > 0)
        out[grow] = total[grow] / count[grow][:, None]
        filled |= grow
    return out


def save_lightmap(pixels, group):
    mask = (pixels[..., 3] > 0.5).astype(np.float32)
    rgb = denoise(np.nan_to_num(pixels[..., :3]), mask)
    used = rgb[mask > 0]
    scale = float(max(np.percentile(used, 99.7), 0.05))
    encoded = np.clip(dilate(rgb, mask, 6) / scale, 0, 1)
    encoded = np.where(encoded <= 0.0031308, encoded * 12.92, 1.055 * np.power(encoded, 1 / 2.4) - 0.055)
    dither = np.random.default_rng(1).uniform(-0.5, 0.5, encoded.shape[:2])[..., None] / 255
    encoded = np.clip(encoded + dither, 0, 1)

    rgba = np.ones((SIZE, SIZE, 4), dtype=np.float32)
    rgba[..., :3] = encoded
    out = bpy.data.images.new(f"out_{group}", SIZE, SIZE, alpha=False)
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = os.path.join(OUT, f"{group}.webp")
    out.file_format = "WEBP"
    out.save(quality=90)
    bpy.data.images.remove(out)
    print(f"LIGHTMAP {group}: scale={scale:.3f} mean={used.mean():.3f} max={used.max():.2f} coverage={mask.mean():.2f}")
    return scale


def export(parts):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts.values():
        obj.select_set(True)
    for m in MATERIALS.values():
        node = m.node_tree.nodes.get("bake")
        if node:
            m.node_tree.nodes.remove(node)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, "room.glb"),
        export_format="GLB",
        use_selection=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_yup=True,
        export_apply=True,
        export_animations=False,
    )


def main():
    os.makedirs(OUT, exist_ok=True)
    build_shell()
    build_window()
    build_ribs()
    build_panels()
    build_bed()
    build_desk()
    build_wall_things()
    build_armchair()
    build_button()
    build_door()
    build_reliefs()
    build_chandelier()
    build_small_things()
    build_lights()
    parts = assemble()
    unwrap(parts)
    triangles = sum(len(p.vertices) - 2 for o in parts.values() for p in o.data.polygons)
    print(f"TRIANGLES {triangles}")
    if not BAKE:
        export(parts)
        return

    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
        except TypeError:
            continue
        prefs.get_devices()
        if any(d.type == backend for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = "GPU"
            break
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.sample_clamp_indirect = 4.0

    scales = {}
    for group in ("lamps", "window"):
        print(f"BAKING {group}", flush=True)
        scales[group] = save_lightmap(bake(parts, group), group)
    # Written together at the end: the geometry's UVs and the maps must match.
    export(parts)
    with open(os.path.join(OUT, "lightmaps.json"), "w") as handle:
        json.dump(scales, handle)
    print("DONE")


main()
