"""Builds the Night Porter Suite and bakes its lighting.

    python blender/build_room.py            # full bake (GPU)
    python blender/build_room.py --draft    # quick bake for iterating
    python blender/build_room.py --preview  # path-traced stills only, no bake

Runs inside Blender or with the `bpy` module (Pillow and numpy required).
All coordinates below are written in three.js space (y up, the window wall at
negative z) and converted to Blender's z-up space when meshes are created.

Outputs into public/room/: room.glb, lm_lamps.webp, lm_window.webp, lm.json
"""

import json
import math
import os
import random
import sys

import bpy  # must come first: it provides bmesh and mathutils
import bmesh
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "room")
os.makedirs(OUT, exist_ok=True)

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
DRAFT = "--draft" in ARGS
PREVIEW = "--preview" in ARGS

random.seed(11)
PI = math.pi
TAU = math.tau

# Room dimensions (three.js space).
HW = 3.6  # half width
Z0, Z1 = -4.0, 4.2  # window wall, door wall
SPRING = 2.55  # where the vault starts
APEX = 3.85
WIN = Vector((0.0, 1.85, Z0))
WIN_R = 1.55

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def B(p):
    """three.js point -> Blender point."""
    return (p[0], -p[2], p[1])


# ---------------------------------------------------------------------------
# Materials (Blender side only approximates colour, for bounce light)
# ---------------------------------------------------------------------------

MATS = {}


def material(name, color, rough=0.8, metal=0.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    MATS[name] = m
    return m


material("floor", (0.11, 0.055, 0.028), 0.45)
material("wall", (0.035, 0.125, 0.125), 0.85)
material("ceiling", (0.022, 0.045, 0.085), 0.8)
material("walnut", (0.095, 0.04, 0.018), 0.45)
material("walnut_dark", (0.045, 0.02, 0.01), 0.4)
material("velvet_red", (0.17, 0.012, 0.022), 0.95)
material("velvet_teal", (0.012, 0.095, 0.1), 0.95)
material("linen", (0.62, 0.57, 0.47), 0.95)
material("blanket", (0.2, 0.035, 0.03), 0.95)
material("rug", (0.13, 0.05, 0.05), 1.0)
material("leather", (0.11, 0.045, 0.02), 0.6)
material("books", (0.12, 0.08, 0.06), 0.8)
material("paper", (0.72, 0.66, 0.5), 0.9)
material("brass", (0.78, 0.55, 0.22), 0.28, 1.0)
material("brass_dull", (0.45, 0.3, 0.12), 0.5, 1.0)
material("copper", (0.7, 0.3, 0.18), 0.35, 1.0)
material("iron", (0.06, 0.065, 0.07), 0.45, 1.0)
material("porcelain", (0.7, 0.72, 0.7), 0.15)
material("globe", (1.0, 0.75, 0.45), 0.4, 0.0, (1.0, 0.62, 0.3))
material("shade_cream", (0.8, 0.6, 0.38), 0.8, 0.0, (0.9, 0.55, 0.25))
material("shade_green", (0.02, 0.22, 0.12), 0.25, 0.0, (0.02, 0.2, 0.1))
material("lens", (0.02, 0.05, 0.06), 0.05, 0.6)
material("bottle", (0.3, 0.5, 0.5), 0.05)
for art in ("art_chart", "art_porter", "art_fish", "art_moon", "gauge", "clockface", "placard_bell", "placard_lamps"):
    material(art, (0.5, 0.45, 0.35), 0.7)

METALS = {"brass", "brass_dull", "copper", "iron", "lens"}
GLOWS = {"globe", "shade_cream", "shade_green"}

# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

OBJECTS = []  # (object, group)


def box_uv(points, normal):
    ax, ay, az = abs(normal.x), abs(normal.y), abs(normal.z)
    if ay >= ax and ay >= az:
        return [(p.x, -p.z) for p in points]
    if ax >= az:
        return [(p.z, p.y) for p in points]
    return [(p.x, p.y) for p in points]


def mesh(name, mat, verts, faces, uvs=None, smooth=False, group=None, recalc=True, color=None):
    """Creates an object from three.js-space vertices."""
    pts = [Vector(v) for v in verts]
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(p) for p in pts], [], faces)
    me.update()
    if recalc:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    layer = me.uv_layers.new(name="UVMap")
    for fi, poly in enumerate(me.polygons):
        ids = [me.loops[li].vertex_index for li in poly.loop_indices]
        if uvs is None:
            n = poly.normal
            three_n = Vector((n.x, n.z, -n.y))
            coords = box_uv([pts[i] for i in ids], three_n)
        else:
            by_vertex = dict(zip(faces[fi], uvs[fi]))
            coords = [by_vertex[i] for i in ids]
        for li, uv in zip(poly.loop_indices, coords):
            layer.data[li].uv = uv
    col = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    rgba = (*color, 1.0) if color else (1.0, 1.0, 1.0, 1.0)
    for item in col.data:
        item.color = rgba
    if smooth:
        for poly in me.polygons:
            poly.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(42))
    me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    if group is None:
        group = "metal" if mat in METALS else "glow" if mat in GLOWS else "lm"
    OBJECTS.append((ob, group))
    return ob


def rot_y(a):
    return Matrix.Rotation(a, 3, "Y")


def box(c, s, mat, ry=0.0, bevel=0.012, rx=0.0, rz=0.0, group=None, color=None):
    c = Vector(c)
    R = Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X") @ Matrix.Rotation(rz, 3, "Z")
    hx, hy, hz = (d / 2 for d in s)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * hx, v.co.y * hy, v.co.z * hz))
    b = min(bevel, hx * 0.8, hy * 0.8, hz * 0.8)
    if b > 0.0005:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=2, affect="EDGES", profile=0.6)
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    verts = [c + R @ v.co for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return mesh("box", mat, verts, faces, group=group, color=color, smooth=b > 0.0005)


def lathe(c, profile, mat, seg=32, axis="y", ry=0.0, group=None, smooth=True, rx=0.0, name="lathe"):
    """Surface of revolution. `profile` is a list of (radius, height)."""
    c = Vector(c)
    verts, faces, uvs = [], [], []
    for r, h in profile:
        for i in range(seg):
            a = TAU * i / seg
            p = Vector((math.cos(a) * r, h, math.sin(a) * r))
            if axis == "z":
                p = Vector((p.x, p.z, p.y))
            elif axis == "x":
                p = Vector((p.y, p.x, p.z))
            p = Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X") @ p
            verts.append(c + p)
    length = [0.0]
    for (r0, h0), (r1, h1) in zip(profile, profile[1:]):
        length.append(length[-1] + math.hypot(r1 - r0, h1 - h0))
    mean_r = max(0.05, sum(r for r, _ in profile) / len(profile))
    for j in range(len(profile) - 1):
        for i in range(seg):
            k = (i + 1) % seg
            faces.append([j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i])
            u0, u1 = TAU * mean_r * i / seg, TAU * mean_r * (i + 1) / seg
            uvs.append([(u0, length[j]), (u1, length[j]), (u1, length[j + 1]), (u0, length[j + 1])])
    return mesh(name, mat, verts, faces, uvs=uvs, smooth=smooth, group=group)


def cyl(c, r, h, mat, seg=24, axis="y", r2=None, group=None, ry=0.0, rx=0.0):
    r2 = r if r2 is None else r2
    b = min(0.006, r * 0.3, h * 0.2)
    profile = [(0.0001, -h / 2), (r - b, -h / 2), (r, -h / 2 + b), (r2, h / 2 - b), (r2 - b, h / 2), (0.0001, h / 2)]
    return lathe(c, profile, mat, seg=seg, axis=axis, group=group, ry=ry, rx=rx)


def sphere(c, r, mat, seg=24, scale=(1, 1, 1), group=None):
    c = Vector(c)
    rings = max(8, seg // 2)
    verts, faces = [], []
    for j in range(rings + 1):
        t = PI * j / rings - PI / 2
        rr = max(1e-4, math.cos(t))
        for i in range(seg):
            a = TAU * i / seg
            verts.append(c + Vector((math.cos(a) * rr * r * scale[0], math.sin(t) * r * scale[1], math.sin(a) * rr * r * scale[2])))
    for j in range(rings):
        for i in range(seg):
            k = (i + 1) % seg
            faces.append([j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i])
    return mesh("sphere", mat, verts, faces, smooth=True, group=group)


def tube(points, r, mat, seg=10, closed=False, group=None, square=False, depth=None):
    """Sweeps a circle (or a r x depth rectangle) along a polyline."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    tangents = []
    for i in range(n):
        a = pts[(i - 1) % n] if (closed or i > 0) else pts[i]
        b = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
        tangents.append((b - a).normalized())
    up = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
    normal = (up - tangents[0] * up.dot(tangents[0])).normalized()
    frames = []
    for i, t in enumerate(tangents):
        if i:
            q = tangents[i - 1].rotation_difference(t)
            normal = q @ normal
        normal = (normal - t * normal.dot(t)).normalized()
        frames.append((normal.copy(), t.cross(normal).normalized()))
    if square:
        d = depth or r
        ring = [(-r / 2, -d / 2), (r / 2, -d / 2), (r / 2, d / 2), (-r / 2, d / 2)]
        seg = 4
    else:
        ring = [(math.cos(TAU * k / seg) * r, math.sin(TAU * k / seg) * r) for k in range(seg)]
    verts = []
    for p, (nx, ny) in zip(pts, frames):
        verts += [p + nx * a + ny * b for a, b in ring]
    faces = []
    count = n if closed else n - 1
    for i in range(count):
        j = (i + 1) % n
        for k in range(seg):
            m = (k + 1) % seg
            faces.append([i * seg + k, i * seg + m, j * seg + m, j * seg + k])
    if not closed:
        faces.append(list(range(seg))[::-1])
        faces.append([(n - 1) * seg + k for k in range(seg)])
    return mesh("tube", mat, verts, faces, smooth=not square, group=group)


def sheet(fn, nu, nv, mat, smooth=True, group=None, flip=False, uvfn=None, recalc=False):
    """Parametric grid fn(u, v) -> point, with u, v in [0, 1]."""
    verts = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    faces, uvs = [], []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            quad = [a, a + 1, a + nu + 2, a + nu + 1]
            if flip:
                quad = quad[::-1]
            faces.append(quad)
            if uvfn:
                corners = {
                    a: uvfn(i / nu, j / nv),
                    a + 1: uvfn((i + 1) / nu, j / nv),
                    a + nu + 2: uvfn((i + 1) / nu, (j + 1) / nv),
                    a + nu + 1: uvfn(i / nu, (j + 1) / nv),
                }
                uvs.append([corners[k] for k in quad])
    return mesh("sheet", mat, verts, faces, uvs=uvs or None, smooth=smooth, group=group, recalc=recalc)


def quad(p0, p1, p2, p3, mat, uvs=((0, 0), (1, 0), (1, 1), (0, 1)), group=None):
    return mesh("quad", mat, [p0, p1, p2, p3], [[0, 1, 2, 3]], uvs=[list(uvs)], recalc=False, group=group)


def torus(c, R, r, mat, axis="z", seg=72, tseg=12, group=None):
    c = Vector(c)
    pts = []
    for i in range(seg):
        a = TAU * i / seg
        u, v = math.cos(a) * R, math.sin(a) * R
        p = {"z": Vector((u, v, 0)), "y": Vector((u, 0, v)), "x": Vector((0, v, u))}[axis]
        pts.append(c + p)
    return tube(pts, r, mat, seg=tseg, closed=True, group=group)


def studs(points, r, mat="brass", normal="z"):
    """Small rivet heads."""
    for p in points:
        sphere(p, r, mat, seg=8, scale=(1, 1, 0.6) if normal == "z" else (0.6, 1, 1) if normal == "x" else (1, 0.6, 1))


# ---------------------------------------------------------------------------
# Shell: floor, walls, vault, window wall, door
# ---------------------------------------------------------------------------


def vault_point(t, z, inset=0.0):
    """t in [0, pi] from the right wall over the top to the left wall."""
    x = math.cos(t) * (HW - inset)
    y = SPRING + math.sin(t) * (APEX - SPRING - inset)
    return Vector((x, y, z))


def wall_top(x):
    k = max(0.0, 1 - (x / HW) ** 2)
    return SPRING + (APEX - SPRING) * math.sqrt(k)


# Floor
sheet(lambda u, v: Vector((-HW + 2 * HW * u, 0, Z1 - (Z1 - Z0) * v)), 14, 16, "floor", smooth=False,
      uvfn=lambda u, v: (-HW + 2 * HW * u, -(Z1 - (Z1 - Z0) * v)))

# Side walls (painted upper part) and vault
for side in (-1, 1):
    x = side * HW
    a, b = (Vector((x, 1.0, Z0)), Vector((x, 1.0, Z1)))
    if side > 0:
        a, b = b, a
    quad(Vector((x, 1.0, b.z)), Vector((x, 1.0, a.z)), Vector((x, SPRING, a.z)), Vector((x, SPRING, b.z)), "wall",
         uvs=((b.z * -side, 1.0), (a.z * -side, 1.0), (a.z * -side, SPRING), (b.z * -side, SPRING)))
    quad(Vector((x, 0, b.z)), Vector((x, 0, a.z)), Vector((x, 1.0, a.z)), Vector((x, 1.0, b.z)), "walnut",
         uvs=((b.z, 0), (a.z, 0), (a.z, 1.0), (b.z, 1.0)))

sheet(lambda u, v: vault_point(PI * v, Z0 + (Z1 - Z0) * u), 24, 40, "ceiling",
      uvfn=lambda u, v: (Z0 + (Z1 - Z0) * u, v * 5.3))

# Window wall with a round hole, built as radial strips from the circle outward.


def ray_to_outline(a):
    """Distance from the window centre to the wall outline at angle a."""
    dx, dy = math.cos(a), math.sin(a)
    lo, hi = WIN_R, 12.0
    for _ in range(40):
        mid = (lo + hi) / 2
        x, y = WIN.x + dx * mid, WIN.y + dy * mid
        inside = abs(x) <= HW and y >= 0 and y <= wall_top(x)
        lo, hi = (mid, hi) if inside else (lo, mid)
    return lo


angles = [TAU * i / 144 for i in range(144)]
for cx, cy in ((-HW, 0), (HW, 0), (-HW, SPRING), (HW, SPRING)):
    angles.append(math.atan2(cy - WIN.y, cx - WIN.x) % TAU)
angles = sorted(set(angles))
radial = 8
verts = []
for j in range(radial + 1):
    for a in angles:
        d = WIN_R + (ray_to_outline(a) - WIN_R) * (j / radial)
        verts.append(Vector((WIN.x + math.cos(a) * d, WIN.y + math.sin(a) * d, Z0)))
n = len(angles)
faces = []
for j in range(radial):
    for i in range(n):
        k = (i + 1) % n
        faces.append([j * n + i, (j + 1) * n + i, (j + 1) * n + k, j * n + k])
mesh("window_wall", "wall", verts, faces, recalc=False)

# Window reveal: the thickness of the hull.
sheet(lambda u, v: Vector((WIN.x + math.cos(TAU * u) * WIN_R, WIN.y + math.sin(TAU * u) * WIN_R, Z0 - 0.46 * v)),
      96, 2, "brass_dull")
torus((WIN.x, WIN.y, Z0 + 0.015), WIN_R + 0.085, 0.095, "brass", seg=128, tseg=16)
torus((WIN.x, WIN.y, Z0 + 0.035), WIN_R + 0.235, 0.028, "copper", seg=128, tseg=10)
torus((WIN.x, WIN.y, Z0 - 0.22), WIN_R - 0.015, 0.03, "brass", seg=128, tseg=10)
torus((WIN.x, WIN.y, Z0 - 0.42), WIN_R - 0.02, 0.05, "iron", seg=128, tseg=12)
for i in range(36):
    a = TAU * (i + 0.5) / 36
    sphere((WIN.x + math.cos(a) * (WIN_R + 0.085), WIN.y + math.sin(a) * (WIN_R + 0.085), Z0 + 0.1), 0.028, "brass_dull", seg=10)

# Wainscot panels, dado rail and skirting on the window wall (below the window).
for x0, x1 in ((-HW, -1.72), (1.72, HW)):
    box(((x0 + x1) / 2, 0.5, Z0 + 0.012), (x1 - x0, 1.0, 0.024), "walnut", bevel=0.002)


def panels(axis, fixed, start, end, inward, y0=0.17, y1=0.88, pw=0.72):
    """Raised walnut panel frames along a wall."""
    count = max(1, int((end - start) / (pw + 0.12)))
    step = (end - start) / count
    for i in range(count):
        a = start + step * i + 0.07
        b = start + step * (i + 1) - 0.07
        mid, w = (a + b) / 2, b - a
        for y, h, off, ww in ((y0, 0.035, 0.0, w), (y1, 0.035, 0.0, w)):
            p = (fixed + inward * 0.018, y, mid) if axis == "x" else (mid, y, fixed + inward * 0.03)
            s = (0.03, h, ww) if axis == "x" else (ww, h, 0.03)
            box(p, s, "walnut_dark", bevel=0.008)
        for q in (a + 0.018, b - 0.018):
            p = (fixed + inward * 0.018, (y0 + y1) / 2, q) if axis == "x" else (q, (y0 + y1) / 2, fixed + inward * 0.03)
            s = (0.03, y1 - y0, 0.035) if axis == "x" else (0.035, y1 - y0, 0.03)
            box(p, s, "walnut_dark", bevel=0.008)
        p = (fixed + inward * 0.01, (y0 + y1) / 2, mid) if axis == "x" else (mid, (y0 + y1) / 2, fixed + inward * 0.022)
        s = (0.02, y1 - y0 - 0.16, w - 0.18) if axis == "x" else (w - 0.18, y1 - y0 - 0.16, 0.02)
        box(p, s, "walnut", bevel=0.01)


for side in (-1, 1):
    panels("x", side * HW, Z0 + 0.05, Z1 - 0.05, -side)
    box((side * (HW - 0.025), 0.06, (Z0 + Z1) / 2), (0.05, 0.12, Z1 - Z0), "walnut_dark")
    box((side * (HW - 0.03), 1.02, (Z0 + Z1) / 2), (0.06, 0.07, Z1 - Z0), "walnut_dark")
    tube([(side * (HW - 0.075), 1.02, Z0 + 0.02), (side * (HW - 0.075), 1.02, Z1 - 0.02)], 0.014, "brass")
for x0, x1 in ((-HW, -1.72), (1.72, HW)):
    panels("z", Z0, x0 + 0.05, x1 - 0.03, 1)
    box(((x0 + x1) / 2, 0.06, Z0 + 0.04), (x1 - x0, 0.12, 0.05), "walnut_dark")
    box(((x0 + x1) / 2, 1.02, Z0 + 0.045), (x1 - x0, 0.07, 0.06), "walnut_dark")
    tube([(x0, 1.02, Z0 + 0.09), (x1, 1.02, Z0 + 0.09)], 0.014, "brass")

# Door wall
top = [vault_point(PI * i / 40, Z1) for i in range(41)]
verts = ([Vector((HW, 0, Z1))] + top + [Vector((-HW, 0, Z1))])[::-1]
mesh("door_wall", "wall", verts, [list(range(len(verts)))], recalc=False,
     uvs=[[(-v.x, v.y) for v in verts]])
box((0, 0.5, Z1 - 0.012), (2 * HW, 1.0, 0.024), "walnut", bevel=0.002)
for x0, x1 in ((-HW, -1.35), (1.35, HW)):
    panels("z", Z1, x0 + 0.05, x1 - 0.05, -1)
    box(((x0 + x1) / 2, 1.02, Z1 - 0.045), (x1 - x0, 0.07, 0.06), "walnut_dark")

# The round hatch you came in through.
DOOR = (0.0, 1.16, Z1)
torus((DOOR[0], DOOR[1], Z1 - 0.05), 1.09, 0.09, "brass", seg=96, tseg=14)
lathe((DOOR[0], DOOR[1], Z1 - 0.045), [(0.0001, -0.055), (0.55, -0.045), (0.9, -0.02), (1.02, 0.0), (1.02, 0.04)],
      "iron", seg=64, axis="z")
torus((DOOR[0], DOOR[1], Z1 - 0.09), 0.8, 0.018, "brass_dull")
studs([(math.cos(TAU * i / 24) * 0.92, DOOR[1] + math.sin(TAU * i / 24) * 0.92, Z1 - 0.075) for i in range(24)], 0.026)
torus((0, DOOR[1], Z1 - 0.2), 0.3, 0.025, "brass")
for i in range(5):
    a = TAU * i / 5 + 0.3
    tube([(0, DOOR[1], Z1 - 0.2), (math.cos(a) * 0.3, DOOR[1] + math.sin(a) * 0.3, Z1 - 0.2)], 0.017, "brass")
cyl((0, DOOR[1], Z1 - 0.15), 0.07, 0.14, "brass", axis="z")

# Brass ribs holding back the sea.
for z in (Z0 + 0.09, -1.95, 0.12, 2.15, Z1 - 0.09):
    pts = [Vector((HW - 0.03, 1.06, z)), Vector((HW - 0.03, 1.8, z))]
    pts += [vault_point(PI * i / 48, z, 0.03) for i in range(49)]
    pts += [Vector((-HW + 0.03, 1.8, z)), Vector((-HW + 0.03, 1.06, z))]
    if z < Z0 + 0.2:
        pts = [p for p in pts if (Vector((p.x, p.y)) - Vector((WIN.x, WIN.y))).length > WIN_R + 0.3]
    tube(pts, 0.13, "brass_dull", square=True, depth=0.075)
    for i in range(1, 30):
        p = vault_point(PI * i / 30, z, 0.075)
        if not (z < Z0 + 0.2 and (Vector((p.x, p.y)) - Vector((WIN.x, WIN.y))).length < WIN_R + 0.3):
            sphere(p, 0.018, "brass", seg=8)

# Cornice and service pipes.
for side in (-1, 1):
    x = side * HW
    box((x - side * 0.05, SPRING, (Z0 + Z1) / 2), (0.1, 0.09, Z1 - Z0), "walnut_dark")
    tube([(x - side * 0.17, SPRING + 0.2, Z0), (x - side * 0.17, SPRING + 0.2, Z1)], 0.05, "copper", seg=14)
    tube([(x - side * 0.13, SPRING + 0.34, Z0), (x - side * 0.13, SPRING + 0.34, Z1)], 0.028, "brass_dull")
    for z in (-3.1, -0.9, 1.2, 3.2):
        torus((x - side * 0.17, SPRING + 0.2, z), 0.058, 0.016, "brass", axis="z", seg=24, tseg=8)
    vz = -0.45 if side > 0 else 2.6
    tube([(x - side * 0.17, SPRING + 0.2, vz), (x - side * 0.3, SPRING + 0.2, vz)], 0.018, "brass")
    torus((x - side * 0.31, SPRING + 0.2, vz), 0.085, 0.012, "velvet_red", axis="x", seg=28, tseg=8, group="lm")
    tube([(x - side * 0.31, SPRING + 0.115, vz), (x - side * 0.31, SPRING + 0.285, vz)], 0.008, "brass")

# ---------------------------------------------------------------------------
# Window seat
# ---------------------------------------------------------------------------
box((0, 0.1, Z0 + 0.24), (2.3, 0.2, 0.46), "walnut", bevel=0.02)
box((0, 0.015, Z0 + 0.26), (2.4, 0.03, 0.5), "walnut_dark")
box((0, 0.255, Z0 + 0.24), (2.22, 0.11, 0.44), "velvet_teal", bevel=0.05)
for i in range(7):
    sphere((-0.9 + 0.3 * i, 0.312, Z0 + 0.24), 0.018, "brass", seg=8, scale=(1, 0.5, 1))
tube([(-1.15, 0.19, Z0 + 0.485), (1.15, 0.19, Z0 + 0.485)], 0.012, "brass")

# ---------------------------------------------------------------------------
# Bed
# ---------------------------------------------------------------------------
BX0, BX1, BZ0, BZ1 = -2.92, -1.22, -0.72, 1.58
bx, bz = (BX0 + BX1) / 2, (BZ0 + BZ1) / 2
bw, bl = BX1 - BX0, BZ1 - BZ0
box((bx, 0.27, bz), (bw, 0.22, bl), "walnut", bevel=0.03)
box((bx, 0.17, bz), (bw - 0.1, 0.05, bl - 0.1), "walnut_dark")
for x in (BX0 + 0.07, BX1 - 0.07):
    for z in (BZ0 + 0.07, BZ1 - 0.02):
        lathe((x, 0, z), [(0.04, 0), (0.065, 0.02), (0.035, 0.07), (0.06, 0.16)], "brass", seg=16)
# Scalloped velvet headboard
box((bx, 0.68, BZ1 + 0.06), (bw + 0.12, 0.9, 0.1), "walnut", bevel=0.03)
for i in range(5):
    x = BX0 + 0.17 + i * (bw - 0.34) / 4
    h = 1.02 - abs(i - 2) * 0.09
    box((x, 0.34 + h / 2, BZ1 - 0.015), (0.31, h, 0.11), "velvet_red", bevel=0.052)
    torus((x, 0.34 + h + 0.012, BZ1 + 0.03), 0.06, 0.014, "brass", seg=20, tseg=8)
# Footboard rail
for x in (BX0 + 0.04, BX1 - 0.04):
    lathe((x, 0.3, BZ0 + 0.03), [(0.04, 0), (0.025, 0.1), (0.022, 0.32), (0.035, 0.34)], "brass", seg=14)
    sphere((x, 0.67, BZ0 + 0.03), 0.045, "brass", seg=16)
tube([(BX0 + 0.04, 0.58, BZ0 + 0.03), (BX1 - 0.04, 0.58, BZ0 + 0.03)], 0.018, "brass")
# Mattress
box((bx, 0.46, bz), (bw - 0.08, 0.18, bl - 0.1), "linen", bevel=0.06)


def folds(x, z, s=1.0):
    return s * (0.012 * math.sin(x * 9.1 + z * 3.3) + 0.009 * math.sin(z * 11.7 - x * 4.1) + 0.006 * math.sin(x * 23 + z * 17))


def duvet(u, v, zc0, zc1, top, drape, ripple):
    """A cloth that lies on the mattress and hangs over both sides."""
    half = (bw - 0.08) / 2
    s = (u - 0.5) * 2 * (half + drape)
    z = zc0 + (zc1 - zc0) * v
    over = abs(s) - half
    if over > 0:
        bend = min(1.0, over / 0.09)
        x = bx + math.copysign(half + 0.045 * math.sin(bend * PI / 2), s)
        y = top - max(0.0, over - 0.02) * (1 - 0.15 * math.sin(z * 8))
        x += math.copysign(0.018 * math.sin(z * 14) * min(1, over * 4), s)
    else:
        x = bx + s
        y = top + 0.035 * (1 - (abs(s) / half) ** 6)
    return Vector((x, y + folds(x, z, ripple), z))


sheet(lambda u, v: duvet(u, v, BZ0 + 0.06, 0.95, 0.585, 0.27, 1.0), 56, 44, "velvet_teal", flip=True)
sheet(lambda u, v: duvet(u, v, 0.78, 0.98, 0.615, 0.27, 0.5), 56, 6, "linen", flip=True)
sheet(lambda u, v: duvet(u, v, BZ0 + 0.16, BZ0 + 0.72, 0.625, 0.33, 1.3), 56, 14, "blanket", flip=True)


def pillow(c, w, h, d, ry, mat="linen", rx=0.0):
    c = Vector(c)
    R = Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X")

    def fn(sign):
        def f(u, v):
            a, b = u * 2 - 1, v * 2 - 1
            puff = max(0.0, (1 - a ** 4) * (1 - b ** 4)) ** 0.55
            p = Vector((a * w / 2 * (1 - 0.06 * b * b), sign * puff * h / 2, b * d / 2 * (1 - 0.08 * a * a)))
            p.y += 0.006 * math.sin(a * 7 + b * 5) * puff
            return c + R @ p

        return f

    sheet(fn(1), 18, 14, mat, flip=True)
    sheet(fn(-1), 18, 14, mat)


pillow((bx - 0.4, 0.66, 1.25), 0.7, 0.2, 0.44, 0.04, rx=-0.28)
pillow((bx + 0.4, 0.66, 1.26), 0.7, 0.2, 0.44, -0.07, rx=-0.3)
pillow((bx + 0.05, 0.68, 1.03), 0.42, 0.15, 0.3, 0.12, "velvet_red", rx=-0.45)

# Nightstand between bed and wall
NX, NZ = -3.28, 1.3
box((NX, 0.55, NZ), (0.5, 0.05, 0.46), "walnut_dark")
box((NX, 0.4, NZ), (0.44, 0.24, 0.4), "walnut")
box((NX + 0.222, 0.4, NZ), (0.012, 0.18, 0.32), "walnut_dark")
sphere((NX + 0.245, 0.4, NZ), 0.02, "brass", seg=10)
for dx in (-0.18, 0.18):
    for dz in (-0.16, 0.16):
        lathe((NX + dx, 0, NZ + dz), [(0.012, 0), (0.025, 0.28)], "walnut_dark", seg=10)
# Bedside lamp
BEDLAMP = (NX - 0.02, 0.98, NZ + 0.03)
lathe((BEDLAMP[0], 0.575, BEDLAMP[2]), [(0.0001, 0), (0.1, 0), (0.09, 0.03), (0.03, 0.06), (0.05, 0.14), (0.015, 0.2), (0.012, 0.4)], "brass", seg=20)
lathe((BEDLAMP[0], 0.9, BEDLAMP[2]), [(0.17, 0), (0.15, 0.07), (0.095, 0.17), (0.0001, 0.175)], "shade_cream", seg=32)

# ---------------------------------------------------------------------------
# Writing desk, chair, desk lamp
# ---------------------------------------------------------------------------
DX, DZ = 3.14, -0.25
box((DX, 0.775, DZ), (0.82, 0.05, 1.7), "walnut", bevel=0.015)
box((DX - 0.04, 0.804, DZ), (0.56, 0.008, 0.95), "leather", bevel=0.002)
for dz in (-0.58, 0.58):
    box((DX + 0.02, 0.62, DZ + dz), (0.72, 0.26, 0.46), "walnut")
    for k, y in enumerate((0.68, 0.56)):
        box((DX - 0.345, y, DZ + dz), (0.012, 0.09, 0.38), "walnut_dark")
        tube([(DX - 0.37, y, DZ + dz - 0.06), (DX - 0.37, y, DZ + dz + 0.06)], 0.01, "brass")
for dx in (-0.33, 0.33):
    for dz in (-0.76, -0.4, 0.4, 0.76):
        lathe((DX + dx, 0, DZ + dz), [(0.018, 0), (0.035, 0.04), (0.022, 0.1), (0.038, 0.45), (0.045, 0.5)], "walnut_dark", seg=14)
box((DX + 0.385, 0.95, DZ), (0.035, 0.3, 1.66), "walnut")
box((DX + 0.3, 1.1, DZ), (0.18, 0.025, 1.66), "walnut_dark")
# Things on the desk
DESKLAMP = (DX + 0.14, 1.19, DZ - 0.58)
lathe((DESKLAMP[0], 0.8, DESKLAMP[2]), [(0.0001, 0), (0.11, 0), (0.1, 0.02), (0.02, 0.05), (0.016, 0.3), (0.03, 0.33)], "brass", seg=20)
tube([(DESKLAMP[0], 1.12, DESKLAMP[2]), (DESKLAMP[0] - 0.06, 1.22, DESKLAMP[2]), (DESKLAMP[0] - 0.14, 1.24, DESKLAMP[2])], 0.013, "brass")
lathe((DESKLAMP[0] - 0.14, 1.155, DESKLAMP[2]), [(0.11, 0), (0.105, 0.05), (0.06, 0.1), (0.0001, 0.11)], "shade_green", seg=32)
torus((DESKLAMP[0] - 0.14, 1.156, DESKLAMP[2]), 0.11, 0.008, "brass", axis="y", seg=32, tseg=8)
# inkwell, pens, stacked books
cyl((DX + 0.16, 0.835, DZ + 0.55), 0.05, 0.07, "lens", seg=18)
cyl((DX + 0.16, 0.88, DZ + 0.55), 0.025, 0.025, "brass", seg=14)
tube([(DX + 0.16, 0.87, DZ + 0.55), (DX + 0.08, 1.04, DZ + 0.62)], 0.006, "iron", seg=6)
for k, (col, w) in enumerate((((0.3, 0.05, 0.04), 0.3), ((0.03, 0.12, 0.16), 0.27), ((0.16, 0.11, 0.03), 0.23))):
    box((DX + 0.2, 0.825 + 0.043 * k, DZ + 0.74), (w * 0.8, 0.04, w * 0.55), "books", ry=random.uniform(-0.3, 0.3), bevel=0.005, color=col)

# Chair, pulled out and turned a little
CX, CZ, CA = 2.42, -0.2, 0.35


def chair_pt(x, y, z):
    return Vector((CX, 0, CZ)) + rot_y(CA) @ Vector((x, y, z))


box(chair_pt(0, 0.46, 0), (0.46, 0.05, 0.48), "walnut", ry=CA)
box(chair_pt(0, 0.51, 0), (0.42, 0.06, 0.44), "velvet_red", ry=CA, bevel=0.028)
for x in (-0.19, 0.19):
    for z in (-0.2, 0.2):
        lathe(chair_pt(x, 0, z), [(0.016, 0), (0.028, 0.44)], "walnut_dark", seg=10)
for z in (-0.19, 0.19):
    tube([chair_pt(-0.21, 0.46, z), chair_pt(-0.24, 0.98, z)], 0.02, "walnut_dark", seg=10)
tube([chair_pt(-0.24, 0.98, -0.19), chair_pt(-0.27, 1.02, 0), chair_pt(-0.24, 0.98, 0.19)], 0.028, "walnut_dark")
box(chair_pt(-0.232, 0.8, 0), (0.045, 0.22, 0.34), "velvet_red", ry=CA, rz=0.06, bevel=0.02)

# ---------------------------------------------------------------------------
# Bookshelf
# ---------------------------------------------------------------------------
SX, SZ0, SZ1 = 3.36, 1.55, 3.45
sw, sz = SZ1 - SZ0, (SZ0 + SZ1) / 2
box((3.575, 1.15, sz), (0.04, 2.3, sw), "walnut_dark")
for z in (SZ0, SZ1):
    box((SX, 1.15, z), (0.42, 2.3, 0.06), "walnut")
box((SX, 2.32, sz), (0.48, 0.08, sw + 0.12), "walnut_dark", bevel=0.025)
box((SX, 0.08, sz), (0.46, 0.16, sw + 0.06), "walnut_dark")
SHELVES = (0.17, 0.62, 1.07, 1.52, 1.97)
for y in SHELVES:
    box((SX, y, sz), (0.42, 0.035, sw), "walnut")
palette = [(0.28, 0.03, 0.03), (0.02, 0.13, 0.15), (0.2, 0.13, 0.03), (0.04, 0.06, 0.16), (0.12, 0.1, 0.07),
           (0.05, 0.11, 0.05), (0.22, 0.09, 0.03), (0.02, 0.02, 0.025), (0.35, 0.28, 0.18)]
for shelf, y in enumerate(SHELVES):
    z = SZ0 + 0.07
    gap_at = SZ0 + random.uniform(0.6, 1.3)
    while z < SZ1 - 0.1:
        if z > gap_at and shelf in (1, 3):
            # leave room for a curiosity
            if shelf == 1:  # a jar with something in it
                lathe((SX - 0.02, y + 0.02, z + 0.17), [(0.0001, 0), (0.1, 0), (0.11, 0.04), (0.11, 0.22), (0.07, 0.27), (0.07, 0.3)], "lens", seg=20)
                cyl((SX - 0.02, y + 0.33, z + 0.17), 0.078, 0.04, "brass_dull", seg=20)
            else:  # a shell
                for k in range(9):
                    a = k * 0.75
                    r = 0.085 * (0.86 ** k)
                    sphere((SX - 0.03 + 0.02 * k * 0.3, y + 0.03 + r + 0.012 * math.sin(a) * k, z + 0.16 + 0.03 * math.cos(a) * (1 - k / 9)), r, "porcelain", seg=12)
            z += 0.36
            gap_at = 99
            continue
        t = random.uniform(0.028, 0.075)
        h = random.uniform(0.25, 0.39)
        d = random.uniform(0.2, 0.28)
        lean = random.uniform(-0.04, 0.04) if random.random() < 0.85 else random.uniform(0.1, 0.18)
        col = random.choice(palette)
        box((3.55 - d / 2, y + 0.02 + h / 2, z + t / 2 + max(0, lean) * h / 2), (d, h, t), "books", rx=lean, bevel=0.006, color=col)
        for band in (0.06, h - 0.06):
            box((3.55 - d - 0.001, y + 0.02 + band, z + t / 2 + max(0, lean) * h / 2 + math.sin(lean) * (band - h / 2)), (0.004, 0.012, t * 0.85), "brass", rx=lean, bevel=0)
        z += t + 0.004 + abs(math.sin(lean)) * h * 0.9
# Ship model in a bottle, on top
lathe((SX - 0.02, 2.53, sz - 0.55), [(0.0001, -0.34), (0.11, -0.33), (0.13, -0.25), (0.13, 0.12), (0.05, 0.22), (0.04, 0.33)], "bottle", axis="z", seg=28, group="glass")
cyl((SX - 0.02, 2.53, sz - 0.2), 0.042, 0.045, "walnut", axis="z", seg=16)
box((SX - 0.02, 2.45, sz - 0.62), (0.07, 0.05, 0.28), "walnut", bevel=0.022)
box((SX - 0.02, 2.425, sz - 0.62), (0.085, 0.012, 0.36), "velvet_teal", bevel=0.004)
for k, (dz, hh) in enumerate(((-0.08, 0.13), (0.02, 0.165), (0.1, 0.11))):
    tube([(SX - 0.02, 2.47, sz - 0.62 + dz), (SX - 0.02, 2.47 + hh, sz - 0.62 + dz)], 0.004, "walnut_dark", seg=6)
    for j in range(2):
        box((SX - 0.02, 2.505 + j * hh * 0.34, sz - 0.62 + dz), (0.06 - j * 0.018, hh * 0.22, 0.004), "linen", ry=1.15, bevel=0.0015)
for dz in (-0.2, 0.05):
    box((SX - 0.02, 2.385, sz - 0.55 + dz), (0.16, 0.045, 0.05), "walnut_dark")
# Globe
lathe((SX - 0.03, 2.36, sz + 0.5), [(0.0001, 0), (0.09, 0), (0.03, 0.04), (0.018, 0.09)], "walnut_dark", seg=16)
sphere((SX - 0.03, 2.6, sz + 0.5), 0.15, "velvet_teal", seg=28, group="lm")
torus((SX - 0.03, 2.6, sz + 0.5), 0.165, 0.008, "brass", axis="z", seg=40, tseg=8)

# ---------------------------------------------------------------------------
# Armchair by the window
# ---------------------------------------------------------------------------
AX, AZ, AA = -2.5, -2.35, 0.62  # turned towards the porthole


def arm_pt(x, y, z):
    return Vector((AX, 0, AZ)) + rot_y(AA) @ Vector((x, y, z))


box(arm_pt(0, 0.27, 0), (0.82, 0.24, 0.78), "velvet_red", ry=AA, bevel=0.07)
box(arm_pt(0, 0.45, -0.04), (0.58, 0.14, 0.64), "velvet_red", ry=AA, bevel=0.065)
box(arm_pt(0, 0.72, 0.33), (0.66, 0.72, 0.18), "velvet_red", ry=AA, rx=0.16, bevel=0.085)
for s in (-1, 1):
    box(arm_pt(s * 0.37, 0.5, -0.02), (0.17, 0.3, 0.76), "velvet_red", ry=AA, bevel=0.08)
    cyl(arm_pt(s * 0.37, 0.66, -0.02), 0.095, 0.74, "velvet_red", axis="z", ry=AA, group="lm")
    for z in (-0.33, 0.3):
        lathe(arm_pt(s * 0.33, 0, z), [(0.018, 0), (0.045, 0.15)], "walnut_dark", seg=10)
for i in range(3):
    for j in range(2):
        sphere(arm_pt(-0.18 + 0.18 * i, 0.7 + 0.2 * j, 0.228 + 0.045 * j), 0.016, "brass", seg=8)

# Gramophone on its cabinet
GX, GZ = -3.22, -1.3
box((GX, 0.36, GZ), (0.56, 0.62, 0.62), "walnut", bevel=0.02)
box((GX, 0.69, GZ), (0.62, 0.035, 0.68), "walnut_dark")
box((GX + 0.285, 0.36, GZ), (0.012, 0.48, 0.48), "walnut_dark")
for i in range(6):
    box((GX + 0.296, 0.36, GZ - 0.15 + 0.06 * i), (0.008, 0.36, 0.022), "brass_dull", bevel=0)
for dx in (-0.23, 0.23):
    for dz in (-0.26, 0.26):
        lathe((GX + dx, 0, GZ + dz), [(0.02, 0), (0.04, 0.05)], "brass", seg=10)
box((GX, 0.775, GZ), (0.42, 0.14, 0.44), "walnut_dark", bevel=0.02)
cyl((GX + 0.02, 0.858, GZ - 0.02), 0.165, 0.02, "brass_dull", seg=36)
# Horn
horn = [Vector((GX - 0.13, 0.86, GZ + 0.15)), Vector((GX - 0.17, 1.05, GZ + 0.16)), Vector((GX - 0.12, 1.19, GZ + 0.1)), Vector((GX - 0.02, 1.25, GZ + 0.02))]
tube(horn, 0.028, "brass", seg=14)
mouth_axis = Vector((0.82, 0.22, -0.53)).normalized()
q = Vector((0, 1, 0)).rotation_difference(mouth_axis).to_matrix()
prof = [(0.028, 0.0), (0.045, 0.09), (0.08, 0.17), (0.14, 0.24), (0.25, 0.3), (0.29, 0.31)]
verts, faces = [], []
seg = 40
for r, h in prof:
    for i in range(seg):
        a = TAU * i / seg
        petal = 1 + 0.07 * abs(math.sin(a * 4)) * (r / 0.29) ** 2
        verts.append(horn[-1] + q @ Vector((math.cos(a) * r * petal, h, math.sin(a) * r * petal)))
for j in range(len(prof) - 1):
    for i in range(seg):
        k = (i + 1) % seg
        faces.append([j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i])
mesh("horn", "brass", verts, faces, smooth=True, recalc=False)

# Diving helmet on a pedestal
HX, HZ = -3.05, -3.4
lathe((HX, 0, HZ), [(0.0001, 0), (0.24, 0), (0.22, 0.05), (0.1, 0.1), (0.07, 0.3), (0.1, 0.62), (0.2, 0.68), (0.2, 0.72), (0.0001, 0.72)], "walnut", seg=28)
lathe((HX, 0.72, HZ), [(0.24, 0), (0.25, 0.04), (0.19, 0.09), (0.15, 0.13)], "copper", seg=32)
sphere((HX, 1.04, HZ), 0.2, "copper", seg=36, scale=(1, 1.08, 1))
torus((HX, 0.73, HZ), 0.245, 0.018, "brass", axis="y", seg=40, tseg=8)
torus((HX, 0.85, HZ), 0.16, 0.02, "brass", axis="y", seg=40, tseg=8)
for ang, rad in ((0.75, 0.082), (-0.55, 0.052), (2.05, 0.052)):
    d = Vector((math.sin(ang), 0.02, math.cos(ang))).normalized()
    c = Vector((HX, 1.06, HZ)) + d * 0.2
    m = Vector((0, 0, 1)).rotation_difference(d).to_matrix()
    ring = [c + m @ Vector((math.cos(TAU * i / 32) * rad, math.sin(TAU * i / 32) * rad, 0)) for i in range(32)]
    tube(ring, 0.018, "brass", seg=10, closed=True)
    cap = [c + d * 0.008] + [c + m @ Vector((math.cos(TAU * i / 32) * rad, math.sin(TAU * i / 32) * rad, 0)) for i in range(32)]
    mesh("visor", "lens", cap, [[0, i + 1, (i + 1) % 32 + 1] for i in range(32)], recalc=False, smooth=True)
    for bar in (-0.33, 0.33):
        tube([c + m @ Vector((bar * rad * 1.6, -rad * 0.9, 0.03)), c + m @ Vector((bar * rad * 1.6, rad * 0.9, 0.03))], 0.006, "brass", seg=8)
cyl((HX, 1.27, HZ), 0.045, 0.05, "brass", seg=18)

# Porter's cap and umbrella by the door
tube([(1.75, 1.82, Z1 - 0.03), (1.75, 1.86, Z1 - 0.16)], 0.016, "brass")
sphere((1.75, 1.86, Z1 - 0.17), 0.028, "brass", seg=10)
lathe((1.75, 1.83, Z1 - 0.19), [(0.135, 0), (0.14, 0.11), (0.165, 0.155), (0.155, 0.18), (0.0001, 0.19)], "velvet_red", seg=32)
torus((1.75, 1.865, Z1 - 0.19), 0.14, 0.014, "brass", axis="y", seg=32, tseg=8)
torus((1.75, 1.93, Z1 - 0.19), 0.142, 0.006, "brass", axis="y", seg=32, tseg=6)
sheet(lambda u, v: Vector((1.75 + math.cos(PI + PI * u) * (0.135 + 0.085 * v), 1.837 - 0.035 * v, Z1 - 0.19 + math.sin(PI + PI * u) * (0.135 + 0.085 * v))), 20, 3, "walnut_dark", recalc=True)
sphere((1.75, 1.885, Z1 - 0.335), 0.026, "brass", seg=12)
lathe((-1.75, 0, Z1 - 0.3), [(0.0001, 0.0), (0.15, 0), (0.14, 0.04), (0.14, 0.55), (0.165, 0.58), (0.15, 0.6)], "copper", seg=24)
for k, (dx, dz) in enumerate(((-0.05, 0.03), (0.06, -0.02))):
    tube([(-1.75 + dx, 0.1, Z1 - 0.3 + dz), (-1.75 + dx * 2.4, 1.0, Z1 - 0.3 + dz * 2)], 0.016, "walnut_dark" if k else "iron", seg=8)

# ---------------------------------------------------------------------------
# Wall furniture: pictures, gauge, clock, placards, switch plate, pneumatic tube
# ---------------------------------------------------------------------------


def frame(center, w, h, wall, art):
    """A framed picture. wall: 'left', 'right' or 'back'."""
    c = Vector(center)
    u = {"left": Vector((0, 0, -1)), "right": Vector((0, 0, 1)), "back": Vector((-1, 0, 0)), "front": Vector((1, 0, 0))}[wall]
    n = {"left": Vector((1, 0, 0)), "right": Vector((-1, 0, 0)), "back": Vector((0, 0, -1)), "front": Vector((0, 0, 1))}[wall]
    up = Vector((0, 1, 0))
    c = c + n * 0.022
    quad(c - u * w / 2 - up * h / 2, c + u * w / 2 - up * h / 2, c + u * w / 2 + up * h / 2, c - u * w / 2 + up * h / 2, art)
    for off, length, axis in ((up * (h / 2 + 0.025), w + 0.1, u), (-up * (h / 2 + 0.025), w + 0.1, u), (u * (w / 2 + 0.025), h, up), (-u * (w / 2 + 0.025), h, up)):
        p = c + off
        size = [abs(axis[i]) * length + abs(off[i]) / max(off.length, 1e-6) * 0.05 + abs(n[i]) * 0.04 for i in range(3)]
        box(p, size, "brass_dull", bevel=0.012)


frame((-HW, 1.8, 1.14), 0.9, 0.64, "left", "art_chart")
frame((HW, 1.8, -0.52), 0.66, 0.84, "right", "art_porter")
frame((-2.1, 1.75, Z1), 0.6, 0.46, "back", "art_fish")
frame((2.55, 1.75, Z1), 0.46, 0.6, "back", "art_moon")


def dial(x, y, r, art):
    torus((x, y, Z0 + 0.07), r, 0.028, "brass", seg=48, tseg=10)
    lathe((x, y, Z0 + 0.035), [(r, -0.035), (r, 0.03)], "brass_dull", axis="z", seg=48)
    ring = [Vector((x, y, Z0 + 0.062))] + [Vector((x + math.cos(TAU * i / 48) * r, y + math.sin(TAU * i / 48) * r, Z0 + 0.062)) for i in range(48)]
    faces = [[0, i + 1, (i + 1) % 48 + 1] for i in range(48)]
    uvs = [[tuple(((ring[k].x - x) / (2 * r) + 0.5, (ring[k].y - y) / (2 * r) + 0.5)) for k in f] for f in faces]
    mesh("dial", art, ring, faces, uvs=uvs, recalc=False)


dial(-2.42, 2.05, 0.25, "gauge")
dial(2.42, 2.05, 0.25, "clockface")


def placard(x, y, w, h, art, z=Z0 + 0.05):
    box((x, y, z - 0.012), (w + 0.04, h + 0.04, 0.02), "brass", bevel=0.006)
    quad(Vector((x - w / 2, y - h / 2, z)), Vector((x + w / 2, y - h / 2, z)), Vector((x + w / 2, y + h / 2, z)), Vector((x - w / 2, y + h / 2, z)), art)


# Backplate for the lamp switch (the lever itself is animated in the browser).
box((-2.2, 1.38, Z0 + 0.04), (0.3, 0.44, 0.04), "brass_dull", bevel=0.02)
box((-2.2, 1.38, Z0 + 0.064), (0.07, 0.3, 0.012), "iron")
studs([(-2.2 + dx, 1.38 + dy, Z0 + 0.065) for dx in (-0.12, 0.12) for dy in (-0.18, 0.18)], 0.014)
placard(-2.2, 1.68, 0.3, 0.1, "placard_lamps", Z0 + 0.075)

# Pneumatic post: the Porter's deliveries arrive here.
PX = -1.86
path = [Vector((PX, 2.62, Z0 + 0.12)), Vector((PX, 1.15, Z0 + 0.12)), Vector((PX, 0.92, Z0 + 0.14)), Vector((PX, 0.82, Z0 + 0.2))]
tube(path, 0.052, "brass", seg=16)
for y in (1.2, 1.9, 2.45):
    torus((PX, y, Z0 + 0.12), 0.06, 0.014, "brass_dull", axis="y", seg=24, tseg=8)
tube([(PX, 2.62, Z0 + 0.12), (PX, 2.78, Z0 + 0.06), (PX, 2.8, Z0)], 0.052, "brass", seg=16)
torus((PX, 0.82, Z0 + 0.205), 0.062, 0.016, "brass_dull", axis="z", seg=24, tseg=8)
lathe((PX, 0.66, Z0 + 0.25), [(0.0001, 0), (0.05, 0), (0.12, 0.03), (0.155, 0.075), (0.165, 0.09), (0.152, 0.09), (0.11, 0.045), (0.0001, 0.02)], "brass", seg=32)
tube([(PX, 0.67, Z0 + 0.25), (PX, 0.6, Z0 + 0.04)], 0.018, "brass_dull")

# Bell pedestal (the red button is animated in the browser).
RX, RZ = 2.2, -3.12
lathe((RX, 0, RZ), [(0.0001, 0), (0.27, 0), (0.25, 0.05), (0.13, 0.09), (0.075, 0.18), (0.065, 0.78), (0.1, 0.84), (0.19, 0.9)], "brass", seg=36)
cyl((RX, 0.93, RZ), 0.21, 0.06, "walnut_dark", seg=40)
torus((RX, 0.962, RZ), 0.195, 0.014, "brass", axis="y", seg=48, tseg=8)
torus((RX, 0.5, RZ), 0.078, 0.02, "brass_dull", axis="y", seg=24, tseg=8)
# Its placard, tilted up towards whoever stands there
pc = Vector((RX - 0.1, 0.74, RZ + 0.17))
pa = -0.42
pn = Matrix.Rotation(pa, 3, "Y") @ Matrix.Rotation(-0.55, 3, "X") @ Vector((0, 0, 1))
pu = Matrix.Rotation(pa, 3, "Y") @ Vector((1, 0, 0))
pv = pn.cross(pu).normalized()
box(pc - pn * 0.014, (0.34, 0.15, 0.02), "brass_dull", ry=pa, rx=-0.55, bevel=0.005)
quad(pc - pu * 0.155 - pv * 0.062, pc + pu * 0.155 - pv * 0.062, pc + pu * 0.155 + pv * 0.062, pc - pu * 0.155 + pv * 0.062, "placard_bell")

# Telescope on a tripod, aimed out of the window
TP = Vector((1.55, 1.18, -2.2))
aim = (Vector((0.2, 1.95, -5.0)) - TP).normalized()
tube([TP - aim * 0.28, TP + aim * 0.12], 0.042, "brass", seg=18)
tube([TP + aim * 0.12, TP + aim * 0.46], 0.056, "brass", seg=18)
tube([TP + aim * 0.44, TP + aim * 0.48], 0.066, "brass_dull", seg=18)
tube([TP - aim * 0.36, TP - aim * 0.28], 0.026, "iron", seg=14)
sphere(TP - Vector((0, 0.07, 0)), 0.04, "brass_dull", seg=12)
for k in range(3):
    a = TAU * k / 3 + 0.5
    tube([TP - Vector((0, 0.08, 0)), Vector((TP.x + math.cos(a) * 0.3, 0.0, TP.z + math.sin(a) * 0.3))], 0.016, "walnut_dark", seg=8)

# Rug
sheet(lambda u, v: Vector((0.35 + math.cos(TAU * u) * 1.55 * v, 0.014 - 0.006 * max(0, v - 0.96) * 25, -1.15 + math.sin(TAU * u) * 1.55 * v)),
      96, 14, "rug", uvfn=lambda u, v: (0.5 + 0.5 * v * math.cos(TAU * u), 0.5 - 0.5 * v * math.sin(TAU * u)), flip=False, recalc=True)

# A small side table by the armchair with a teacup
TX, TZ = -1.62, -2.85
lathe((TX, 0, TZ), [(0.0001, 0), (0.19, 0), (0.17, 0.025), (0.025, 0.06), (0.02, 0.5), (0.04, 0.55), (0.25, 0.575), (0.25, 0.6), (0.0001, 0.6)], "walnut_dark", seg=32)
lathe((TX + 0.04, 0.6, TZ + 0.03), [(0.0001, 0.012), (0.085, 0.012), (0.095, 0.022), (0.04, 0.022), (0.03, 0.026), (0.048, 0.085), (0.044, 0.085), (0.026, 0.035), (0.0001, 0.035)], "porcelain", seg=28)
torus((TX + 0.095, 0.655, TZ + 0.03), 0.022, 0.006, "porcelain", axis="z", seg=16, tseg=8, group="lm")

# Chandelier: exported separately so it can swing when something knocks.
CH = Vector((0.0, 3.02, -0.7))
before = len(OBJECTS)
tube([(CH.x, APEX - 0.02, CH.z), (CH.x, CH.y + 0.3, CH.z)], 0.012, "brass", seg=8)
cyl((CH.x, APEX - 0.04, CH.z), 0.11, 0.05, "brass", seg=24)
torus((CH.x, CH.y, CH.z), 0.5, 0.022, "brass", axis="y", seg=64, tseg=10)
torus((CH.x, CH.y + 0.06, CH.z), 0.5, 0.008, "brass", axis="y", seg=64, tseg=8)
sphere((CH.x, CH.y + 0.3, CH.z), 0.055, "brass", seg=16)
GLOBES = []
for i in range(6):
    a = TAU * i / 6 + 0.26
    p = Vector((CH.x + math.cos(a) * 0.5, CH.y - 0.01, CH.z + math.sin(a) * 0.5))
    tube([(CH.x, CH.y + 0.3, CH.z), (CH.x + math.cos(a) * 0.27, CH.y + 0.12, CH.z + math.sin(a) * 0.27), p], 0.009, "brass", seg=8)
    cyl((p.x, p.y + 0.045, p.z), 0.04, 0.05, "brass", seg=16)
    sphere((p.x, p.y + 0.14, p.z), 0.075, "globe", seg=20)
    GLOBES.append(p + Vector((0, 0.14, 0)))
    tube([p, (p.x, p.y - 0.09, p.z)], 0.004, "brass", seg=6)
    sphere((p.x, p.y - 0.11, p.z), 0.022, "globe", seg=10)
chandelier_parts = [ob for ob, _ in OBJECTS[before:]]
OBJECTS[before:] = [(ob, "chand_glow" if g == "glow" else "chand_metal") for ob, g in OBJECTS[before:]]

# Wall sconces
SCONCES = []
for x, z in ((-HW, -2.95), (-HW, 2.75), (HW, -2.55), (HW, 0.9)):
    s = 1 if x < 0 else -1
    lathe((x + s * 0.02, 1.82, z), [(0.0001, -0.02), (0.09, -0.015), (0.07, 0.02), (0.0001, 0.03)], "brass", axis="x", seg=24)
    tube([(x + s * 0.03, 1.82, z), (x + s * 0.17, 1.8, z), (x + s * 0.21, 1.87, z)], 0.014, "brass")
    cyl((x + s * 0.21, 1.89, z), 0.05, 0.045, "brass", seg=18)
    sphere((x + s * 0.21, 1.99, z), 0.095, "globe", seg=24)
    SCONCES.append(Vector((x + s * 0.21, 1.99, z)))

# ---------------------------------------------------------------------------
# Lights
# ---------------------------------------------------------------------------
lamp_lights, window_lights = [], []


def point_light(bucket, p, power, color, radius=0.08):
    data = bpy.data.lights.new("L", "POINT")
    data.energy = power
    data.color = color
    data.shadow_soft_size = radius
    ob = bpy.data.objects.new("L", data)
    ob.location = B(p)
    scene.collection.objects.link(ob)
    bucket.append(ob)
    return ob


WARM = (1.0, 0.64, 0.34)
for p in GLOBES:
    point_light(lamp_lights, p, 16.0, WARM, 0.075)
for p in SCONCES:
    point_light(lamp_lights, p, 21.0, WARM, 0.095)
point_light(lamp_lights, (BEDLAMP[0], BEDLAMP[1] - 0.02, BEDLAMP[2]), 12.0, (1.0, 0.56, 0.26), 0.06)
point_light(lamp_lights, (DESKLAMP[0] - 0.14, 1.17, DESKLAMP[2]), 11.0, (1.0, 0.7, 0.4), 0.04)
point_light(lamp_lights, (0, 3.35, 2.2), 14.0, (1.0, 0.75, 0.55), 0.3)

# The sea, seen as a soft disc of blue light in the porthole.
data = bpy.data.lights.new("sea", "AREA")
data.shape = "DISK"
data.size = WIN_R * 1.9
data.energy = 34.0
data.color = (0.16, 0.52, 1.0)
data.spread = math.radians(150)
sea = bpy.data.objects.new("sea", data)
sea.location = B((0, WIN.y, Z0 - 0.02))
# An area light shines along its local -Z; point it into the room (Blender -Y).
sea.rotation_euler = (math.radians(-90), 0, 0)
scene.collection.objects.link(sea)
window_lights.append(sea)
point_light(window_lights, (0.4, 3.2, 0.8), 2.2, (0.2, 0.45, 1.0), 0.5)

for ob, g in OBJECTS:
    if g == "glass":
        ob.visible_shadow = False
        ob.visible_diffuse = False

# Glow meshes must not shadow the light inside them.
for ob, g in OBJECTS:
    if g in ("glow", "chand_glow"):
        ob.visible_shadow = False
        ob.visible_diffuse = False

# ---------------------------------------------------------------------------
# Render settings
# ---------------------------------------------------------------------------
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    scene.cycles.device = "GPU"
except Exception:
    scene.cycles.device = "CPU"
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.0, 0.01, 0.03, 1)
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.sample_clamp_indirect = 8.0


def set_lights(lamps, window):
    for ob in lamp_lights:
        ob.hide_render = not lamps
    for ob in window_lights:
        ob.hide_render = not window


if PREVIEW:
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 19
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 1280, 760
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    set_lights(True, True)
    out = os.path.join(ROOT, ".tmp")
    os.makedirs(out, exist_ok=True)
    for name, eye, look in (("front", (0.4, 1.65, 3.6), (-0.1, 1.45, -4)), ("back", (-0.3, 1.8, -3.3), (0, 1.2, 4)),
                            ("left", (2.4, 1.7, -1.0), (-3, 1.0, 0.3)), ("right", (-1.8, 1.7, -0.6), (3, 1.1, 0.6))):
        cam.location = B(eye)
        direction = Vector(B(look)) - Vector(B(eye))
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(out, f"preview_{name}.png")
        bpy.ops.render.render(write_still=True)
    raise SystemExit(0)

# ---------------------------------------------------------------------------
# Merge by group, unwrap the lightmap, bake, export
# ---------------------------------------------------------------------------


def join(group, name):
    obs = [ob for ob, g in OBJECTS if g == group]
    if not obs:
        return None
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    obs[0].name = name
    obs[0].data.name = name
    return obs[0]


lm = join("lm", "static_lm")
join("metal", "static_metal")
join("glow", "static_glow")
join("glass", "static_glass")
ch_metal = join("chand_metal", "chandelier_metal")
ch_glow = join("chand_glow", "chandelier_glow")
ch_glow.visible_shadow = False

# The chandelier pivots where its chain meets the ceiling.
pivot = Vector(B((CH.x, APEX - 0.02, CH.z)))
for ob in (ch_metal, ch_glow):
    ob.data.transform(Matrix.Translation(-pivot))
    ob.location = pivot

SIZE = 1024 if DRAFT else 4096
SAMPLES = 48 if DRAFT else 640

me = lm.data
uv = me.uv_layers.new(name="Lightmap")
me.uv_layers.active = uv
for o in bpy.context.selected_objects:
    o.select_set(False)
lm.select_set(True)
bpy.context.view_layer.objects.active = lm
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=2.5 / 2048, shape_method="AABB")
bpy.ops.object.mode_set(mode="OBJECT")

uvs = np.empty(len(me.loops) * 2, dtype=np.float32)
me.uv_layers["Lightmap"].data.foreach_get("uv", uvs)
area = 0.0
for poly in me.polygons:
    pts = uvs.reshape(-1, 2)[poly.loop_start : poly.loop_start + poly.loop_total]
    x, y = pts[:, 0], pts[:, 1]
    area += 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))
print(f"lightmap atlas coverage: {area:.1%}")

image = bpy.data.images.new("bake", SIZE, SIZE, alpha=False, float_buffer=True)
for slot in lm.material_slots:
    nodes = slot.material.node_tree.nodes
    node = nodes.new("ShaderNodeTexImage")
    node.image = image
    nodes.active = node

scene.cycles.samples = SAMPLES
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.01
scene.render.bake.margin = 6 if DRAFT else 12
scene.render.bake.margin_type = "EXTEND"


def bake_pass(lamps, window):
    set_lights(lamps, window)
    # Emissive glow meshes only contribute when the lamps are on.
    for name in GLOWS:
        MATS[name].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0.6 if lamps else 0.0
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="Lightmap", use_clear=True)
    buf = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    image.pixels.foreach_get(buf)
    return buf.reshape(SIZE, SIZE, 4)[..., :3].copy()


def smooth(img, passes):
    """Edge-aware à-trous filter that removes the remaining path-tracing grain."""
    out = img
    kernel = (1 / 4, 1 / 2, 1 / 4)
    for level in range(passes):
        step = 1 << level
        lum = out @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        acc = np.zeros_like(out)
        total = np.zeros(lum.shape, dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                shifted = np.roll(out, (dy * step, dx * step), axis=(0, 1))
                sl = np.roll(lum, (dy * step, dx * step), axis=(0, 1))
                w = kernel[dx + 1] * kernel[dy + 1] * np.exp(-((sl - lum) ** 2) / (2 * (0.22 * lum + 0.012) ** 2))
                acc += shifted * w[..., None]
                total += w
        out = acc / total[..., None]
    return out


from PIL import Image  # noqa: E402

meta = {}
for name, lamps, window in (("lamps", True, False), ("window", False, True)):
    print(f"baking {name} at {SIZE}px, {SAMPLES} samples", flush=True)
    data = bake_pass(lamps, window)
    data = smooth(data, 2 if not DRAFT else 1)
    if SIZE > 2048:
        data = data.reshape(SIZE // 2, 2, SIZE // 2, 2, 3).mean(axis=(1, 3))
    lit = data[data.sum(axis=2) > 1e-5]
    scale = float(np.percentile(lit.max(axis=1), 99.6))
    encoded = np.sqrt(np.clip(data / scale, 0, 1))
    # Blender images start at the bottom row; PNG-style files start at the top.
    pixels = (encoded[::-1] * 255 + np.random.uniform(-0.5, 0.5, encoded.shape) + 0.5).clip(0, 255).astype(np.uint8)
    Image.fromarray(pixels, "RGB").save(os.path.join(OUT, f"lm_{name}.webp"), quality=93, method=6)
    meta[name] = scale
    print(f"{name}: scale {scale:.3f}, median {float(np.median(lit.max(axis=1))):.3f}")

with open(os.path.join(OUT, "lm.json"), "w") as f:
    json.dump(meta, f)

# Positions the browser needs for its animated pieces.
for slot in lm.material_slots:
    nodes = slot.material.node_tree.nodes
    for node in [n for n in nodes if n.type == "TEX_IMAGE"]:
        nodes.remove(node)

for o in scene.collection.objects:
    o.select_set(o.type == "MESH")
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, "room.glb"),
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_vertex_color="ACTIVE",
    export_all_vertex_colors=False,
    export_active_vertex_color_when_no_material=True,
    export_animations=False,
    export_lights=False,
    export_cameras=False,
)
print("done")
