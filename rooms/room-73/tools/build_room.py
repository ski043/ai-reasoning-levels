"""
Builds Room 73 from nothing and bakes its light.

    python tools/build_room.py            (needs the `bpy` module, Blender 5.x)
    python tools/build_room.py --draft    (quick, noisy bake)
    python tools/build_room.py --only=moon   (rebake one of lamps, fire, moon)
    add --cpu if the GPU is busy with other work and the bake comes out empty

Writes public/room/room.glb, three lightmaps and room.json.

All coordinates in this file are the ones the web page uses: metres, x to the right,
y up, z towards the back of the room. The great clock is in the wall at z = -3.6.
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
DRAFT = "--draft" in sys.argv
NO_BAKE = "--no-bake" in sys.argv
ONLY = next((a[7:] for a in sys.argv if a.startswith("--only=")), None)   # rebake one light group
rng = random.Random(73)

W, D, H = 4.5, 3.6, 4.4           # half width, half depth, ceiling height
T_WALL = 0.36
CLOCK_C, CLOCK_R = 2.35, 1.85      # height of the clock window's centre, its radius

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
collection = scene.collection

# --------------------------------------------------------------------------- materials
# Only the colour matters here (it decides the bounce light). The web page replaces
# every material by name with its own textured version.
COLORS = {
    "wallpaper": (0.035, 0.105, 0.115), "walnut": (0.085, 0.040, 0.020), "floor": (0.17, 0.085, 0.040),
    "ceiling": (0.020, 0.030, 0.065), "plaster": (0.55, 0.47, 0.36), "brass": (0.55, 0.36, 0.11),
    "iron": (0.020, 0.019, 0.020), "velvet": (0.22, 0.012, 0.022), "velvet_teal": (0.012, 0.085, 0.085),
    "linen": (0.72, 0.66, 0.55), "knit": (0.24, 0.020, 0.030), "stone": (0.27, 0.23, 0.19),
    "towerstone": (0.20, 0.20, 0.23), "soot": (0.012, 0.010, 0.009), "rug": (0.16, 0.040, 0.040),
    "paint": (0.8, 0.8, 0.8), "leather": (0.10, 0.028, 0.016), "snow": (0.80, 0.84, 0.92),
    "shade": (0.85, 0.66, 0.40), "greenglass": (0.02, 0.22, 0.10), "marble": (0.45, 0.42, 0.38),
    "lacquer": (0.010, 0.010, 0.012), "porcelain": (0.80, 0.78, 0.74), "bark": (0.060, 0.035, 0.020),
    "glass": (0.6, 0.7, 0.7), "bottle": (0.010, 0.060, 0.022), "gold": (0.80, 0.55, 0.16),
    "paper": (0.75, 0.68, 0.52), "dial": (0.80, 0.72, 0.55), "bulb": (0.9, 0.7, 0.45),
    "milkglass": (0.75, 0.68, 0.5),
}
materials = {}


def material(name):
    if name not in materials:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        bsdf = nodes["Principled BSDF"]
        attr = nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        mix = nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["A"].default_value = (*COLORS[name], 1)
        mat.node_tree.links.new(attr.outputs["Color"], mix.inputs["B"])
        mat.node_tree.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.85
        materials[name] = mat
    return materials[name]


# --------------------------------------------------------------------------- transforms
_stack = [Matrix.Identity(4)]


class at:
    """Everything built inside is placed at (x, y, z) and turned by `turn` about the vertical."""

    def __init__(self, x=0.0, y=0.0, z=0.0, turn=0.0, tilt=0.0, roll=0.0):
        self.m = (Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Y")
                  @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Rotation(roll, 4, "Z"))

    def __enter__(self):
        _stack.append(_stack[-1] @ self.m)

    def __exit__(self, *exc):
        _stack.pop()


def B(v):
    """Page coordinates to Blender coordinates."""
    return Vector((v[0], -v[2], v[1]))


def world(v):
    return _stack[-1] @ Vector(v)


static_objects = []
glow_objects = []
dynamic_objects = []
_group = None            # name of the dynamic object being collected
_group_parts = []
solids = []


def solid(x0, z0, x1, z1):
    """A rectangle the guest cannot walk into (in current local coordinates)."""
    pts = [world((x, 0, z)) for x in (x0, x1) for z in (z0, z1)]
    solids.append([round(min(p.x for p in pts), 3), round(min(p.z for p in pts), 3),
                   round(max(p.x for p in pts), 3), round(max(p.z for p in pts), 3)])


def mesh(verts, faces, mat, color=(1, 1, 1), smooth=False, sharp=40, mats=None, face_mats=None,
         colors=None, recalc=True, shadow=True):
    me = bpy.data.meshes.new("m")
    me.from_pydata([B(world(v)) for v in verts], [], faces)
    me.update()
    if recalc:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    for name in (mats or [mat]):
        me.materials.append(material(name))
    if face_mats:
        for poly, index in zip(me.polygons, face_mats):
            poly.material_index = index
    attr = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    for poly in me.polygons:
        c = colors[poly.index] if colors else color
        for li in poly.loop_indices:
            attr.data[li].color_srgb = (*[lin2srgb(k) for k in c], 1)
    me.color_attributes.active_color_index = 0
    for poly in me.polygons:
        poly.use_smooth = smooth
    if smooth:
        me.set_sharp_from_angle(angle=math.radians(sharp))
    ob = bpy.data.objects.new("o", me)
    collection.objects.link(ob)
    if _group:
        _group_parts.append(ob)
    elif not shadow:          # lamp shades and glass: not baked, and they must not block light
        glow_objects.append(ob)
    else:
        static_objects.append(ob)
    return ob


def lin2srgb(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


class dyn:
    """Collects what is built inside into one separately named object that the page can move."""

    def __init__(self, name, pivot=None):
        self.name, self.pivot = name, pivot

    def __enter__(self):
        global _group, _group_parts
        _group, _group_parts = self.name, []

    def __exit__(self, *exc):
        global _group
        ob = join(_group_parts, _group)
        pivot = self.pivot
        if pivot is None:
            co = np.array([v.co for v in ob.data.vertices])
            centre = Vector((co.max(0) + co.min(0)) / 2)
        else:
            centre = B(world(pivot))
        ob.data.transform(Matrix.Translation(-centre))
        ob.location = centre
        dynamic_objects.append(ob)
        _group = None


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


# --------------------------------------------------------------------------- shapes

def bm_to_mesh(bm, mat, **kw):
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    verts = [tuple(v.co) for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return mesh(verts, faces, mat, **kw)


def box(x, y, z, sx, sy, sz, mat, bevel=0.0, segments=2, turn=0.0, **kw):
    """A box centred on (x, y, z)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(sx, sy, sz) * 0.45),
                        segments=segments, profile=0.5, affect="EDGES")
    with at(x, y, z, turn):
        return bm_to_mesh(bm, mat, smooth=bevel > 0, sharp=50, **kw)


def span(x0, y0, z0, x1, y1, z1, mat, **kw):
    return box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat, **kw)


def lathe(profile, x, y, z, mat, segments=24, cap=True, **kw):
    """Spins a profile of (radius, height) pairs about the vertical axis."""
    verts, faces = [], []
    n = len(profile)
    for i in range(segments):
        a = math.tau * i / segments
        for r, h in profile:
            verts.append((x + r * math.cos(a), y + h, z + r * math.sin(a)))
    for i in range(segments):
        j = (i + 1) % segments
        for k in range(n - 1):
            faces.append([i * n + k, j * n + k, j * n + k + 1, i * n + k + 1])
    if cap:
        if profile[0][0] > 1e-4:
            faces.append([i * n for i in range(segments)])
        if profile[-1][0] > 1e-4:
            faces.append([i * n + n - 1 for i in range(segments)][::-1])
    kw.setdefault("smooth", True)
    return mesh(verts, faces, mat, **kw)


def cyl(x, y, z, r, h, mat, segments=20, **kw):
    return lathe([(r, 0), (r, h)], x, y, z, mat, segments, **kw)


def ball(x, y, z, r, mat, segments=24, rings=14, sy=1.0, **kw):
    profile = [(max(r * math.sin(math.pi * k / rings), 1e-5), -r * sy * math.cos(math.pi * k / rings))
               for k in range(rings + 1)]
    return lathe(profile, x, y, z, mat, segments, cap=False, **kw)


def tube(points, r, mat, sides=8, closed=False, **kw):
    """A round bar through a list of points."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    verts, faces = [], []
    up = Vector((0, 1, 0))
    prev_side = None
    for i, p in enumerate(pts):
        if closed:
            tangent = (pts[(i + 1) % n] - pts[i - 1]).normalized()
        else:
            tangent = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        if prev_side is None:
            ref = up if abs(tangent.dot(up)) < 0.9 else Vector((1, 0, 0))
            side = tangent.cross(ref).normalized()
        else:
            side = (prev_side - tangent * prev_side.dot(tangent)).normalized()
        prev_side = side
        other = tangent.cross(side)
        for k in range(sides):
            a = math.tau * k / sides
            verts.append(tuple(p + (side * math.cos(a) + other * math.sin(a)) * r))
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        for k in range(sides):
            l = (k + 1) % sides
            faces.append([i * sides + k, j * sides + k, j * sides + l, i * sides + l])
    if not closed:
        faces.append(list(range(sides))[::-1])
        faces.append([(n - 1) * sides + k for k in range(sides)])
    kw.setdefault("smooth", True)
    return mesh(verts, faces, mat, **kw)


def circle_points(cx, cy, cz, r, n=64, plane="xy", a0=0.0, a1=math.tau):
    count = n if a1 - a0 >= math.tau - 1e-6 else n + 1
    out = []
    for i in range(count):
        a = a0 + (a1 - a0) * i / n
        c, s = math.cos(a) * r, math.sin(a) * r
        out.append((cx + c, cy + s, cz) if plane == "xy" else
                   (cx + c, cy, cz + s) if plane == "xz" else (cx, cy + s, cz + c))
    return out


def pillow(x, y, z, rx, ry, rz, mat, e1=0.6, e2=0.35, nu=20, nv=40, sag=0.0, **kw):
    """A superellipsoid: soft like a cushion."""
    def f(c, e):
        return math.copysign(abs(c) ** e, c)
    verts, faces = [], []
    for i in range(nu + 1):
        u = -math.pi / 2 + math.pi * i / nu
        for j in range(nv):
            v = math.tau * j / nv
            px = rx * f(math.cos(u), e1) * f(math.cos(v), e2)
            py = ry * f(math.sin(u), e1)
            pz = rz * f(math.cos(u), e1) * f(math.sin(v), e2)
            if sag:
                d = max(0, 1 - (px / rx) ** 2) * max(0, 1 - (pz / rz) ** 2)
                py -= sag * d if py > 0 else 0
            verts.append((x + px, y + py, z + pz))
    for i in range(nu):
        for j in range(nv):
            k = (j + 1) % nv
            faces.append([i * nv + j, (i + 1) * nv + j, (i + 1) * nv + k, i * nv + k])
    return mesh(verts, faces, mat, smooth=True, sharp=180, **kw)


def drift(x, z, rx, rz, h, rings=10, around=40):
    """A low heap of snow with a ragged edge that thins to nothing."""
    phase = [rng.uniform(0, math.tau) for _ in range(5)]
    verts, faces = [(x, h, z)], []
    for i in range(1, rings + 1):
        r = i / rings
        for j in range(around):
            a = math.tau * j / around
            edge = 1 + 0.16 * math.sin(3 * a + phase[0]) + 0.11 * math.sin(5 * a + phase[1]) + 0.06 * math.sin(11 * a + phase[2])
            px, pz = rx * r * edge * math.cos(a), rz * r * edge * math.sin(a)
            lump = 1 + 0.22 * math.sin(px * 19 + phase[3]) * math.sin(pz * 17 + phase[4])
            verts.append((x + px, 0.001 + h * (1 - r * r) ** 1.4 * lump, z + pz))
    for j in range(around):
        faces.append([0, 1 + j, 1 + (j + 1) % around])
    for i in range(rings - 1):
        for j in range(around):
            a, b = 1 + i * around + j, 1 + i * around + (j + 1) % around
            faces.append([a, a + around, b + around, b])
    return mesh(verts, faces, "snow", smooth=True, sharp=180)


def sheet(nu, nv, fn, mat, thickness=0.0, double=False, **kw):
    """A surface fn(u, v) for u, v in [0, 1]."""
    verts, faces = [], []
    for i in range(nu + 1):
        for j in range(nv + 1):
            verts.append(fn(i / nu, j / nv))
    for i in range(nu):
        for j in range(nv):
            a = i * (nv + 1) + j
            faces.append([a, a + nv + 1, a + nv + 2, a + 1])
    kw.setdefault("smooth", True)
    return mesh(verts, faces, mat, sharp=180, recalc=False, **kw)


def prism(outline, y0, y1, mat, **kw):
    """Extrudes an (x, z) outline upwards."""
    n = len(outline)
    verts = [(x, y0, z) for x, z in outline] + [(x, y1, z) for x, z in outline]
    faces = [list(range(n)), list(range(n, 2 * n))[::-1]]
    for i in range(n):
        j = (i + 1) % n
        faces.append([i, j, j + n, i + n])
    return mesh(verts, faces, mat, **kw)


anchors = {}


def anchor(name, x, y, z):
    p = world((x, y, z))
    anchors[name] = [round(p.x, 3), round(p.y, 3), round(p.z, 3)]


lights = {"lamps": [], "fire": [], "moon": []}


def light(group, kind, pos, energy, color, size=0.05, rot=None, **kw):
    data = bpy.data.lights.new("l", kind)
    data.energy = energy
    data.color = color
    if kind == "POINT":
        data.shadow_soft_size = size
    elif kind == "AREA":
        data.size = size
    elif kind == "SUN":
        data.angle = size
    for k, v in kw.items():
        setattr(data, k, v)
    ob = bpy.data.objects.new("l", data)
    ob.location = B(world(pos))
    if rot is not None:          # direction the light shines, in page coordinates
        ob.rotation_mode = "QUATERNION"
        ob.rotation_quaternion = B(rot).normalized().to_track_quat("-Z", "Y")
    collection.objects.link(ob)
    lights[group].append(ob)
    return ob


WARM = (1.0, 0.60, 0.30)

# =========================================================================== shell
def shell():
    # floor and ceiling
    mesh([(-W, 0, -D), (-W, 0, D), (W, 0, D), (W, 0, -D)], [[0, 1, 2, 3]], "floor", recalc=False)
    mesh([(-W, H, -D), (W, H, -D), (W, H, D), (-W, H, D)], [[0, 1, 2, 3]], "ceiling", recalc=False)

    # ---- front wall with the round opening
    xl, xr, yb, yt = -W - T_WALL, W + T_WALL, 0.0, H + 0.2
    cx, cy, r = 0.0, CLOCK_C, CLOCK_R
    angles = {math.tau * i / 96 for i in range(96)}
    for px, py in [(-W, 0), (W, 0), (W, H), (-W, H), (xl, yb), (xr, yb), (xr, yt), (xl, yt)]:
        angles.add(math.atan2(py - cy, px - cx) % math.tau)
    angles = sorted(angles)

    def rim(a, x0, x1, y0, y1):
        dx, dy = math.cos(a), math.sin(a)
        ts = []
        if dx > 1e-9: ts.append((x1 - cx) / dx)
        if dx < -1e-9: ts.append((x0 - cx) / dx)
        if dy > 1e-9: ts.append((y1 - cy) / dy)
        if dy < -1e-9: ts.append((y0 - cy) / dy)
        t = min(ts)
        return (cx + dx * t, cy + dy * t)

    def face_ring(z, mat, bounds, flip):
        verts, faces = [], []
        for a in angles:
            ix, iy = cx + r * math.cos(a), cy + r * math.sin(a)
            ox, oy = rim(a, *bounds)
            verts += [(ix, iy, z), (ox, oy, z)]
        n = len(angles)
        for i in range(n):
            j = (i + 1) % n
            f = [2 * i, 2 * i + 1, 2 * j + 1, 2 * j]
            faces.append(f[::-1] if flip else f)
        mesh(verts, faces, mat, recalc=False)

    face_ring(-D, "wallpaper", (-W, W, 0, H), False)
    face_ring(-D - T_WALL, "towerstone", (xl, xr, yb - 0.3, yt), True)
    reveal, faces = [], []
    n = len(angles)
    for a in angles:
        x, y = cx + r * math.cos(a), cy + r * math.sin(a)
        reveal += [(x, y, -D), (x, y, -D - T_WALL)]
    for i in range(n):
        j = (i + 1) % n
        faces.append([2 * i, 2 * j, 2 * j + 1, 2 * i + 1])
    mesh(reveal, faces, "plaster", smooth=True, sharp=180, recalc=False)

    # brass rings around the opening, inside and out
    for z, rr, th in [(-D + 0.02, r + 0.04, 0.055), (-D + 0.025, r + 0.17, 0.022),
                      (-D - T_WALL - 0.02, r + 0.07, 0.085), (-D - T_WALL - 0.03, r + 0.27, 0.03)]:
        tube(circle_points(cx, cy, z, rr, 96), th, "brass", closed=True)
    # sunburst of gilt rays above and around the inner frame
    for i in range(48):
        a = math.tau * i / 48
        if math.sin(a) < -0.45:
            continue
        r0, r1 = r + 0.2, r + (0.55 if i % 2 == 0 else 0.36)
        x1, y1 = cx + math.cos(a) * r1, cy + math.sin(a) * r1
        if y1 > H - 0.14:
            r1 = (H - 0.14 - cy) / math.sin(a)
        tube([(cx + math.cos(a) * r0, cy + math.sin(a) * r0, -D + 0.012),
              (cx + math.cos(a) * r1, cy + math.sin(a) * r1, -D + 0.012)], 0.011, "gold", sides=5)

    # ---- back wall
    span(-W - T_WALL, 0, D + 0.1, W + T_WALL, H + 0.2, D + T_WALL, "towerstone")
    mesh([(-W, 0, D), (-W, H, D), (W, H, D), (W, 0, D)], [[0, 1, 2, 3]], "wallpaper", recalc=False)
    # ---- left wall
    span(-W - T_WALL, 0, -D, -W - 0.1, H + 0.2, D, "towerstone")
    mesh([(-W, 0, -D), (-W, H, -D), (-W, H, D), (-W, 0, D)], [[0, 1, 2, 3]], "wallpaper", recalc=False)
    # ---- right wall with the balcony door (z from -1.9 to 0.1, 2.9 high)
    for z0, z1, y0 in [(-D, -1.9, 0), (0.1, D, 0), (-1.9, 0.1, 2.9)]:
        mesh([(W, y0, z0), (W, y0, z1), (W, H, z1), (W, H, z0)], [[0, 1, 2, 3]], "wallpaper", recalc=False)
        span(W + 0.02, y0, z0, W + T_WALL, H + 0.2 if z1 != D else H + 0.2, z1, "towerstone")
    # reveal of the doorway
    for z in (-1.9, 0.1):
        span(W - 0.001, 0, z - 0.012, W + 0.03, 2.9, z + 0.012, "plaster")
    span(W - 0.001, 2.888, -1.9, W + 0.03, 2.912, 0.1, "plaster")
    span(W, -0.12, -1.9, W + T_WALL, 0.004, 0.1, "walnut")  # threshold
    # roof slab, so no sky light leaks in
    span(-W - T_WALL, H + 0.06, -D - T_WALL, W + T_WALL, H + 0.3, D + T_WALL, "towerstone")
    span(-W - T_WALL, -0.45, -D - T_WALL, W + T_WALL, -0.02, D + T_WALL, "towerstone")


def trim():
    """Wainscot panelling, rails, cornice and ceiling beams."""
    runs = [  # (x0, z0, x1, z1) of each wall segment, walking with the room on the left
        (-W, -D, W, -D), (W, -D, W, -1.98), (W, 0.18, W, D), (W, D, -0.92, D), (-2.18, D, -W, D),
        (-W, D, -W, 0.66), (-W, -1.86, -W, -D)]
    for x0, z0, x1, z1 in runs:
        dx, dz = x1 - x0, z1 - z0
        length = math.hypot(dx, dz)
        ux, uz = dx / length, dz / length
        nx, nz = -uz, ux                      # points into the room
        turn = math.atan2(-uz, ux)

        def bar(along, ln, y, h, depth, mat, **kw):
            m = along + ln / 2
            box(x0 + ux * m + nx * depth / 2, y, z0 + uz * m + nz * depth / 2, ln, h, depth, mat, turn=turn, **kw)

        front = z0 == -D and z1 == -D
        if not front:
            bar(0, length, 0.52, 1.04, 0.03, "walnut")
            bar(0, length, 1.07, 0.06, 0.07, "walnut", bevel=0.012)
            bar(0, length, 1.115, 0.018, 0.045, "brass")
            count = max(1, int(length / 0.72))
            step = length / count
            for i in range(count):
                bar(i * step + 0.09, step - 0.18, 0.56, 0.66, 0.048, "walnut", bevel=0.016)
        bar(0, length, 0.075, 0.15, 0.055, "walnut", bevel=0.012)
    # cornice all round
    for x0, z0, x1, z1 in [(-W, -D, W, -D), (W, -D, W, D), (W, D, -W, D), (-W, D, -W, -D)]:
        dx, dz = x1 - x0, z1 - z0
        length = math.hypot(dx, dz)
        nx, nz = -dz / length, dx / length
        turn = math.atan2(-dz / length, dx / length)
        for y, h, depth, mat in [(H - 0.07, 0.14, 0.09, "walnut"), (H - 0.17, 0.03, 0.11, "brass"),
                                 (H - 0.23, 0.07, 0.05, "walnut")]:
            box((x0 + x1) / 2 + nx * depth / 2, y, (z0 + z1) / 2 + nz * depth / 2, length, h, depth, mat,
                turn=turn, bevel=0.01)
    for x in (-3.0, -1.0, 1.0, 3.0):
        box(x, H - 0.11, 0, 0.2, 0.22, 2 * D, "walnut", bevel=0.02)
        for z in (-2.4, 0, 2.4):
            box(x, H - 0.225, z, 0.25, 0.03, 0.09, "brass", bevel=0.008)
    box(0, H - 0.07, 0.1, 2 * W, 0.12, 0.16, "walnut", bevel=0.02)


def clock_face():
    z = -D - T_WALL * 0.55
    cy, r = CLOCK_C, CLOCK_R
    for rr, th in [(r - 0.03, 0.05), (r - 0.42, 0.028), (r - 0.49, 0.014), (0.42, 0.022), (0.13, 0.028)]:
        tube(circle_points(0, cy, z, rr, 96), th, "iron", sides=8, closed=True)
    for i in range(60):   # minute ticks
        a = math.tau * i / 60
        r0, r1 = r - 0.12, r - 0.05
        tube([(math.cos(a) * r0, cy + math.sin(a) * r0, z), (math.cos(a) * r1, cy + math.sin(a) * r1, z)],
             0.014 if i % 5 == 0 else 0.007, "iron", sides=5)
    for i in range(12):   # slender tracery
        a = math.tau * (i + 0.5) / 12
        tube([(math.cos(a) * 0.42, cy + math.sin(a) * 0.42, z),
              (math.cos(a) * (r - 0.49), cy + math.sin(a) * (r - 0.49), z)], 0.012, "iron", sides=6)
    for i in range(4):
        a = math.tau * i / 4
        tube([(math.cos(a) * 0.13, cy + math.sin(a) * 0.13, z),
              (math.cos(a) * 0.42, cy + math.sin(a) * 0.42, z)], 0.016, "iron", sides=6)
    # Roman numerals, the right way round for someone outside - so mirrored from the bed.
    numerals = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"]
    height, rr = 0.25, r - 0.265
    for h, text in enumerate(numerals):
        th = math.tau * h / 12
        up = Vector((-math.sin(th), math.cos(th), 0))
        right = Vector((-math.cos(th), -math.sin(th), 0))
        centre = Vector((0, cy, z)) + up * rr
        widths = {"I": 0.045, "V": 0.11, "X": 0.11}
        gap = 0.016
        total = sum(widths[c] for c in text) + gap * (len(text) - 1)
        u = -total / 2

        def stroke(u0, v0, u1, v1, wd):
            a = centre + right * u0 + up * v0
            b = centre + right * u1 + up * v1
            tube([tuple(a), tuple(b)], wd, "iron", sides=6)

        for c in text:
            wdt, hh = widths[c], height / 2
            if c == "I":
                stroke(u + wdt / 2, -hh, u + wdt / 2, hh, 0.016)
            elif c == "V":
                stroke(u, hh, u + wdt / 2, -hh, 0.017)
                stroke(u + wdt / 2, -hh, u + wdt, hh, 0.009)
            else:
                stroke(u, hh, u + wdt, -hh, 0.017)
                stroke(u, -hh, u + wdt, hh, 0.009)
            u += wdt + gap
        for v in (-height / 2, height / 2):
            stroke(-total / 2 - 0.012, v, total / 2 + 0.012, v, 0.007)
    anchor("clock", 0, cy, z)


def clock_hands():
    z_in, z_out = -D - T_WALL * 0.55 + 0.09, -D - T_WALL * 0.55 - 0.09
    cy = CLOCK_C
    for side, z in (("in", z_in), ("out", z_out)):
        for name, length, width in (("minute", 1.55, 0.05), ("hour", 1.05, 0.085)):
            with dyn(f"hand_{name}_{side}", pivot=(0, cy, z)):
                t = 0.012
                pts = [(0, -0.32), (width * 0.7, -0.24), (width * 0.3, -0.12), (width, 0.0),
                       (width * 0.45, length * 0.62), (width * 1.1, length * 0.72), (0, length),
                       (-width * 1.1, length * 0.72), (-width * 0.45, length * 0.62), (-width, 0.0),
                       (-width * 0.3, -0.12), (-width * 0.7, -0.24)]
                n = len(pts)
                verts = [(x, cy + y, z - t) for x, y in pts] + [(x, cy + y, z + t) for x, y in pts]
                faces = [list(range(n))[::-1], list(range(n, 2 * n))]
                faces += [[i, (i + 1) % n, (i + 1) % n + n, i + n] for i in range(n)]
                mesh(verts, faces, "iron")
                tube(circle_points(0, cy, z, 0.07, 24), 0.022, "gold", closed=True)
        with dyn(f"hub_{side}"):
            d = 0.03 if side == "in" else -0.03
            ball(0, cy, z + d, 0.055, "gold")


# =========================================================================== furnishings
def window_seat():
    z = -D + 0.3
    for x in (-1.45, -0.485, 0.485, 1.45):
        box(x, 0.19, z, 0.94, 0.36, 0.52, "walnut", bevel=0.02)
        box(x, 0.19, z + 0.265, 0.74, 0.22, 0.015, "walnut", bevel=0.01)
        ball(x, 0.19, z + 0.285, 0.022, "brass")
    box(0, 0.39, z + 0.02, 3.92, 0.04, 0.6, "walnut", bevel=0.012)
    for x in (-0.98, 0.98):
        pillow(x, 0.462, z + 0.02, 0.96, 0.062, 0.28, "velvet_teal", e1=0.5, e2=0.18)
    solid(-1.98, -D, 1.98, -D + 0.62)
    for i, (x, turn, mat) in enumerate([(-1.45, 0.25, "velvet"), (-1.08, -0.15, "linen"), (1.42, -0.3, "velvet")]):
        with dyn(f"float_cushion{i}"):
            with at(x, 0.70, z - 0.1, turn, tilt=-0.28):
                pillow(0, 0, 0, 0.23, 0.2, 0.085, mat, e1=0.9, e2=0.45)
    with dyn("float_book_seat"):
        book(0.55, 0.535, z + 0.05, 0.19, 0.045, 0.26, (0.05, 0.09, 0.22), turn=0.5)


def book(x, y, z, w, h, d, color, turn=0.0):
    """A closed book lying flat, its underside at y."""
    with at(x, y, z, turn):
        box(0, h / 2, 0, w - 0.012, h - 0.014, d - 0.014, "paper")
        box(0, 0.0045, 0, w, 0.009, d, "paint", color=color)
        box(0, h - 0.0045, 0, w, 0.009, d, "paint", color=color)
        box(-w / 2 + 0.006, h / 2, 0, 0.012, h, d, "paint", color=color)
        box(-w / 2, h / 2, 0, 0.004, h * 0.55, d * 0.5, "gold")


def coupe(x, y, z):
    lathe([(0.0005, 0.0), (0.045, 0.004), (0.046, 0.008), (0.008, 0.014), (0.006, 0.09), (0.03, 0.105),
           (0.062, 0.125), (0.068, 0.155), (0.065, 0.155), (0.058, 0.128), (0.026, 0.11), (0.001, 0.103)],
          x, y, z, "glass", segments=20, cap=False, shadow=False)


def flute(x, y, z):
    lathe([(0.0005, 0), (0.038, 0.003), (0.006, 0.012), (0.005, 0.085), (0.02, 0.105), (0.033, 0.16),
           (0.03, 0.235), (0.027, 0.235), (0.03, 0.16), (0.017, 0.11), (0.001, 0.1)],
          x, y, z, "glass", segments=18, cap=False, shadow=False)


def champagne(x, y, z):
    lathe([(0.001, 0.0), (0.05, 0.002), (0.055, 0.02), (0.055, 0.17), (0.048, 0.215), (0.019, 0.27),
           (0.017, 0.33), (0.02, 0.335), (0.02, 0.35)], x, y, z, "bottle", segments=24, cap=False)
    lathe([(0.0195, 0.285), (0.0215, 0.34), (0.022, 0.35), (0.012, 0.362), (0.001, 0.364)],
          x, y, z, "gold", segments=20, cap=False)
    lathe([(0.0562, 0.07), (0.0562, 0.15)], x, y, z, "paper", segments=24, cap=False)
    lathe([(0.0568, 0.1), (0.0568, 0.118)], x, y, z, "gold", segments=24, cap=False)


def desk():
    with at(-3.45, 0, -2.72, turn=0.62):
        box(0, 0.76, 0, 1.45, 0.05, 0.72, "walnut", bevel=0.012)
        box(0, 0.787, 0.02, 1.05, 0.006, 0.5, "leather")
        for sx in (-1, 1):
            box(sx * 0.52, 0.56, -0.01, 0.34, 0.34, 0.64, "walnut", bevel=0.012)
            for yy in (0.48, 0.65):
                box(sx * 0.52, yy, 0.312, 0.28, 0.14, 0.014, "walnut", bevel=0.01)
                tube([(sx * 0.52 - 0.05, yy, 0.335), (sx * 0.52 + 0.05, yy, 0.335)], 0.009, "brass")
            for sz in (-0.29, 0.29):
                lathe([(0.018, 0), (0.028, 0.06), (0.02, 0.1), (0.033, 0.39)], sx * 0.66, 0, sz, "walnut", 12)
        box(0, 0.69, -0.3, 0.7, 0.12, 0.03, "walnut")
        solid(-0.74, -0.38, 0.74, 0.38)
        # banker's lamp
        lx, lz = -0.48, -0.14
        lathe([(0.11, 0), (0.1, 0.02), (0.02, 0.035)], lx, 0.79, lz, "brass")
        tube([(lx, 0.81, lz), (lx, 1.08, lz), (lx + 0.02, 1.13, lz + 0.04)], 0.012, "brass")
        def shade(u, v):
            a = math.pi * (v * 1.1 - 0.05)
            x = lx - 0.15 + 0.34 * u
            return (x, 1.12 + math.sin(a) * 0.085, lz + 0.05 - math.cos(a) * 0.1)
        sheet(2, 14, shade, "greenglass", shadow=False)
        for x in (lx - 0.15, lx + 0.19):      # end caps
            arc = [(x, 1.12 + math.sin(math.pi * i / 10) * 0.085, lz + 0.05 - math.cos(math.pi * i / 10) * 0.1) for i in range(11)]
            mesh(arc, [list(range(11))], "brass", shadow=False, recalc=False)
        tube([(lx - 0.15, 1.12, lz - 0.05), (lx + 0.19, 1.12, lz - 0.05)], 0.008, "brass", shadow=False)
        tube([(lx - 0.15, 1.12, lz + 0.15), (lx + 0.19, 1.12, lz + 0.15)], 0.008, "brass", shadow=False)
        light("lamps", "AREA", (lx + 0.02, 1.155, lz + 0.05), 9, WARM, size=0.22, rot=(0.15, -1, 0.3))
        anchor("lamp_desk", lx + 0.02, 1.15, lz + 0.05)
        # inkwell and pen
        lathe([(0.035, 0), (0.04, 0.05), (0.018, 0.06), (0.018, 0.075)], 0.5, 0.79, -0.16, "bottle", 16)
        tube([(0.5, 0.85, -0.16), (0.58, 1.02, -0.2)], 0.006, "linen")
        # the guest ledger
        with dyn("ledger"):
            with at(0.05, 0.79, 0.05):
                box(0, 0.008, 0, 0.6, 0.016, 0.4, "leather", bevel=0.005)
                for sx in (-1, 1):
                    def page(u, v, sx=sx):
                        x = sx * (0.004 + u * 0.275)
                        y = 0.02 + 0.028 * math.sin(math.pi * min(1, u * 1.15)) ** 0.7 * (1 - u * 0.5) + 0.004
                        return (x, y, (v - 0.5) * 0.37 * (sx))
                    sheet(14, 1, page, "paper")
                    box(sx * 0.14, 0.016, 0, 0.272, 0.016, 0.368, "paper")
                tube([(0.0, 0.035, -0.19), (0.01, 0.045, 0.0), (0.03, 0.02, 0.2), (0.05, 0.0, 0.23)], 0.006, "velvet")
        anchor("ledger", 0.05, 0.84, 0.05)
        with dyn("float_teacup"):
            lathe([(0.03, 0), (0.07, 0.008), (0.072, 0.012), (0.03, 0.012)], 0.5, 0.79, 0.16, "porcelain")
            lathe([(0.02, 0.012), (0.036, 0.03), (0.042, 0.075), (0.039, 0.075), (0.033, 0.035), (0.002, 0.022)],
                  0.5, 0.79, 0.16, "porcelain", cap=False)
            tube(circle_points(0.545, 0.838, 0.16, 0.019, 12, "xy", -1.6, 1.6), 0.005, "porcelain")
        with dyn("float_book_desk"):
            book(-0.42, 0.79, 0.2, 0.2, 0.04, 0.27, (0.32, 0.03, 0.03), turn=-0.3)
    # desk chair
    with at(-2.93, 0, -2.02, turn=0.62 + math.pi + 0.15):
        chair_frame()


def chair_frame():
    box(0, 0.46, 0, 0.46, 0.05, 0.44, "walnut", bevel=0.015)
    pillow(0, 0.505, 0, 0.21, 0.035, 0.2, "leather", e1=0.6, e2=0.3)
    for sx in (-1, 1):
        for sz in (-1, 1):
            tube([(sx * 0.2, 0.45, sz * 0.19), (sx * 0.23, 0.0, sz * 0.23)], 0.022, "walnut")
        tube([(sx * 0.2, 0.46, -0.2), (sx * 0.21, 0.98, -0.25)], 0.022, "walnut")
    tube([(-0.21, 0.98, -0.25), (-0.1, 1.04, -0.262), (0.1, 1.04, -0.262), (0.21, 0.98, -0.25)], 0.028, "walnut")
    for x in (-0.08, 0, 0.08):
        tube([(x, 0.5, -0.21), (x * 1.5, 1.01, -0.255)], 0.012, "brass")
    solid(-0.25, -0.27, 0.25, 0.24)


def fireplace():
    cz = -0.6
    fx = -W + 0.46
    # chimney breast around the firebox
    span(-W, 0, cz - 1.15, fx - 0.04, H, cz - 0.62, "soot")
    span(-W, 0, cz + 0.62, fx - 0.04, H, cz + 1.15, "soot")
    span(-W, 1.12, cz - 0.62, fx - 0.04, H, cz + 0.62, "soot")
    span(-W, 0, cz - 0.62, -W + 0.04, 1.12, cz + 0.62, "soot")
    span(-W, 0, cz - 0.62, fx - 0.04, 0.09, cz + 0.62, "soot")

    def block_wall(z0, z1, y0, y1, depth=0.06, course=0.2):
        y, row = y0, 0
        while y < y1 - 0.02:
            h = min(course, y1 - y)
            z = z0
            first = True
            while z < z1 - 0.02:
                ln = rng.uniform(0.26, 0.46) * (0.6 if first and row % 2 else 1)
                if z1 - z - ln < 0.14:
                    ln = z1 - z
                v = rng.uniform(0.72, 1.12)
                d = depth + rng.uniform(-0.012, 0.014)
                span(fx - 0.04, y + 0.005, z + 0.005, fx - 0.04 + d, y + h - 0.005, z + ln - 0.005, "stone",
                     color=(v, v * rng.uniform(0.96, 1), v * rng.uniform(0.92, 1)), bevel=0.018, segments=1)
                z += ln
                first = False
            y += h
            row += 1

    block_wall(cz - 1.15, cz - 0.62, 0, 1.33)
    block_wall(cz + 0.62, cz + 1.15, 0, 1.33)
    block_wall(cz - 0.62, cz + 0.62, 1.12, 1.33)
    block_wall(cz - 1.15, cz + 1.15, 1.42, H - 0.24, course=0.3)
    # sides of the breast
    for z in (cz - 1.15, cz + 1.15):
        span(-W, 0, z - 0.02, fx - 0.04, H, z + 0.02, "stone")
    # mantel shelf, hearth, brass trim of the opening
    box(fx + 0.02, 1.375, cz, 0.42, 0.085, 2.55, "walnut", bevel=0.02)
    box(fx + 0.02, 1.315, cz, 0.34, 0.035, 2.4, "walnut", bevel=0.012)
    span(-W, 0, cz - 1.25, fx + 0.42, 0.075, cz + 1.25, "marble", bevel=0.015)
    for p in [[(fx + 0.05, 0.09, cz - 0.62), (fx + 0.05, 1.12, cz - 0.62)],
              [(fx + 0.05, 0.09, cz + 0.62), (fx + 0.05, 1.12, cz + 0.62)],
              [(fx + 0.05, 1.12, cz - 0.63), (fx + 0.05, 1.12, cz + 0.63)]]:
        tube(p, 0.022, "brass")
    # fender
    tube([(fx + 0.06, 0.2, cz - 0.9), (fx + 0.36, 0.2, cz - 0.9), (fx + 0.36, 0.2, cz + 0.9),
          (fx + 0.06, 0.2, cz + 0.9)], 0.018, "brass")
    for z in (cz - 0.9, cz - 0.45, cz, cz + 0.45, cz + 0.9):
        tube([(fx + 0.36, 0.07, z), (fx + 0.36, 0.2, z)], 0.012, "brass")
        ball(fx + 0.36, 0.215, z, 0.024, "brass")
    # grate and logs
    for z in (cz - 0.34, cz - 0.11, cz + 0.11, cz + 0.34):
        tube([(-W + 0.08, 0.2, z), (fx - 0.06, 0.2, z), (fx - 0.04, 0.34, z)], 0.014, "iron")
        tube([(fx - 0.1, 0.09, z), (fx - 0.1, 0.2, z)], 0.012, "iron")
    for (x, y, z, ln, turn, r) in [(-W + 0.2, 0.27, cz - 0.02, 0.8, 0.06, 0.062), (-W + 0.33, 0.265, cz + 0.05, 0.66, -0.16, 0.052),
                                   (-W + 0.25, 0.365, cz - 0.05, 0.62, 0.3, 0.048)]:
        with at(x, y, z, turn):
            tube([(0, 0, -ln / 2), (0.01, 0.008, 0), (0, 0, ln / 2)], r, "bark", sides=10)
    light("fire", "AREA", (fx - 0.12, 0.5, cz), 34, (1.0, 0.36, 0.08), size=0.55, rot=(1, -0.12, 0))
    light("fire", "POINT", (-W + 0.2, 0.55, cz), 16, (1.0, 0.30, 0.05), size=0.18)
    light("fire", "POINT", (fx + 0.22, 0.45, cz), 5, (1.0, 0.45, 0.12), size=0.25)
    anchor("fire", -W + 0.27, 0.3, cz)
    solid(-W, cz - 1.25, fx + 0.42, cz + 1.25)

    # sunburst above the mantel
    sx, sy = fx + 0.055, 2.55
    for i in range(36):
        a = math.tau * i / 36
        r1 = 0.78 if i % 3 == 0 else 0.55 if i % 3 == 1 else 0.66
        tube([(sx, sy + math.sin(a) * 0.34, cz + math.cos(a) * 0.34),
              (sx, sy + math.sin(a) * r1, cz + math.cos(a) * r1)], 0.012, "gold", sides=5)
    tube(circle_points(sx + 0.01, sy, cz, 0.34, 48, "zy"), 0.035, "brass", closed=True)
    tube(circle_points(sx + 0.01, sy, cz, 0.27, 48, "zy"), 0.012, "gold", closed=True)
    disc = circle_points(sx - 0.02, sy, cz, 0.33, 48, "zy")
    mesh([(sx - 0.02, sy, cz)] + disc, [[0, 1 + i, 1 + (i + 1) % 48] for i in range(48)], "lacquer")

    # mantel clock (turns the night back)
    with at(fx + 0.04, 1.418, cz):
        with dyn("mantel_clock"):
            box(0, 0.035, 0, 0.2, 0.07, 0.46, "walnut", bevel=0.015)
            arch = [(0.19 * math.cos(math.pi * i / 16), 0.07 + 0.2 * math.sin(math.pi * i / 16)) for i in range(17)]
            n = len(arch)
            verts = [(-0.07, y, z) for z, y in arch] + [(0.07, y, z) for z, y in arch]
            faces = [list(range(n)), list(range(n, 2 * n))[::-1]]
            faces += [[i, (i + 1) % n, (i + 1) % n + n, i + n] for i in range(n)]
            mesh(verts, faces, "walnut")
            dial = circle_points(0.075, 0.155, 0, 0.098, 32, "zy")
            mesh([(0.077, 0.155, 0)] + dial, [[0, 1 + i, 1 + (i + 1) % 32] for i in range(32)], "dial")
            tube(dial, 0.012, "brass", closed=True)
            for i in range(12):
                a = math.tau * i / 12
                tube([(0.08, 0.155 + math.sin(a) * 0.07, math.cos(a) * 0.07),
                      (0.08, 0.155 + math.sin(a) * 0.084, math.cos(a) * 0.084)], 0.003, "iron", sides=4)
            tube([(0.084, 0.155, 0), (0.084, 0.215, 0.006)], 0.004, "iron", sides=4)
            tube([(0.087, 0.155, 0), (0.087, 0.198, -0.012)], 0.005, "iron", sides=4)
            ball(0, 0.29, 0, 0.028, "brass")
        anchor("mantel_clock", 0.06, 0.16, 0)
    # candlesticks and a picture on the mantel
    for i, z in enumerate((cz - 0.95, cz + 0.95)):
        with dyn(f"float_candle{i}"):
            lathe([(0.06, 0), (0.055, 0.015), (0.014, 0.03), (0.022, 0.09), (0.012, 0.19), (0.028, 0.2), (0.028, 0.21)],
                  fx + 0.04, 1.418, z, "brass", 16)
            cyl(fx + 0.04, 1.628, z, 0.015, 0.14, "linen", 10)
        anchor(f"candle{i}", fx + 0.04, 1.79, z)
    with dyn("float_globe"):
        lathe([(0.075, 0), (0.07, 0.03), (0.045, 0.045), (0.045, 0.055)], fx + 0.04, 1.418, cz + 0.55, "walnut", 24)
        ball(fx + 0.04, 1.418 + 0.135, cz + 0.55, 0.088, "glass", shadow=False)
        cyl(fx + 0.04, 1.475, cz + 0.55, 0.062, 0.015, "snow", 20)
        lathe([(0.026, 0), (0.001, 0.09)], fx + 0.04, 1.49, cz + 0.55, "velvet_teal", 10, cap=False)
    with dyn("float_hourglass"):
        for yy in (1.418, 1.64):
            cyl(fx + 0.04, yy, cz - 0.58, 0.055, 0.016, "walnut", 16)
        lathe([(0.04, 0), (0.042, 0.03), (0.006, 0.1), (0.042, 0.172), (0.04, 0.2)], fx + 0.04, 1.437, cz - 0.58, "glass", 16, cap=False, shadow=False)
        lathe([(0.034, 0.008), (0.001, 0.065)], fx + 0.04, 1.437, cz - 0.58, "gold", 12, cap=False)
        for a in (0, 2.1, 4.2):
            tube([(fx + 0.04 + math.cos(a) * 0.048, 1.43, cz - 0.58 + math.sin(a) * 0.048),
                  (fx + 0.04 + math.cos(a) * 0.048, 1.645, cz - 0.58 + math.sin(a) * 0.048)], 0.005, "brass", sides=5)


def armchair():
    with at(-2.55, 0, 0.95, turn=-math.pi / 2 - 0.62):
        for sx in (-1, 1):
            for sz in (-1, 1):
                lathe([(0.018, 0), (0.03, 0.09), (0.036, 0.13)], sx * 0.33, 0, sz * 0.3, "walnut", 12)
        box(0, 0.25, 0.01, 0.86, 0.24, 0.8, "velvet", bevel=0.08, segments=4)
        pillow(0, 0.43, 0.08, 0.3, 0.095, 0.34, "velvet", e1=0.55, e2=0.28, sag=0.03)
        with at(0, 0.82, -0.31, tilt=-0.13):
            pillow(0, 0, 0, 0.36, 0.46, 0.11, "velvet", e1=0.55, e2=0.55)
            for i in range(-2, 3):       # channel tufting
                tube([(i * 0.12, -0.3, 0.105), (i * 0.13, 0.05, 0.112), (i * 0.13, 0.34 - abs(i) * 0.05, 0.09)],
                     0.008, "velvet", sides=6)
        for sx in (-1, 1):
            box(sx * 0.39, 0.48, 0.0, 0.17, 0.26, 0.76, "velvet", bevel=0.075, segments=4)
            tube([(sx * 0.39, 0.615, -0.34), (sx * 0.39, 0.615, 0.36)], 0.082, "velvet", sides=16)
            ball(sx * 0.39, 0.615, 0.38, 0.05, "brass", sy=1)
        solid(-0.49, -0.45, 0.49, 0.45)
        with dyn("float_cushion_chair"):
            with at(0.06, 0.68, -0.1, 0.1, tilt=-0.3):
                pillow(0, 0, 0, 0.2, 0.17, 0.075, "velvet_teal", e1=0.9, e2=0.45)
    # side table with the champagne
    tx, tz = -2.0, 0.25
    lathe([(0.21, 0), (0.2, 0.02), (0.035, 0.05), (0.028, 0.3), (0.045, 0.33), (0.025, 0.56), (0.06, 0.585)], tx, 0, tz, "walnut")
    cyl(tx, 0.585, tz, 0.3, 0.035, "marble", 40)
    tube(circle_points(tx, 0.602, tz, 0.303, 40, "xz"), 0.014, "brass", closed=True)
    solid(tx - 0.28, tz - 0.28, tx + 0.28, tz + 0.28)
    with dyn("float_bucket"):
        lathe([(0.07, 0), (0.085, 0.01), (0.1, 0.19), (0.108, 0.2), (0.098, 0.2), (0.093, 0.19), (0.08, 0.02), (0.001, 0.02)],
              tx - 0.07, 0.62, tz - 0.06, "brass", 28, cap=False)
    with dyn("float_bottle"):
        with at(tx - 0.07, 0.65, tz - 0.06, tilt=0.22, roll=-0.16):
            champagne(0, 0, 0)
    anchor("bottle", tx - 0.03, 1.02, tz)
    for i, (dx, dz) in enumerate(((0.13, 0.06), (0.05, 0.17))):
        with dyn(f"float_coupe{i}"):
            coupe(tx + dx, 0.62, tz + dz)


def floor_lamp():
    x, z = -3.6, 1.75
    lathe([(0.19, 0), (0.17, 0.03), (0.03, 0.05)], x, 0, z, "brass")
    tube([(x, 0.04, z), (x, 1.55, z)], 0.018, "brass")
    for y in (0.5, 1.0):
        ball(x, y, z, 0.035, "brass")
    lathe([(0.27, 1.5), (0.16, 1.82)], x, 0, z, "shade", 32, cap=False, shadow=False)
    lathe([(0.272, 1.495), (0.274, 1.515)], x, 0, z, "brass", 32, cap=False, shadow=False)
    ball(x, 1.84, z, 0.025, "brass")
    light("lamps", "POINT", (x, 1.63, z), 34, WARM, size=0.09)
    anchor("lamp_floor", x, 1.63, z)
    solid(x - 0.2, z - 0.2, x + 0.2, z + 0.2)


def bed():
    cx, zh = 1.95, D - 0.1        # centre line and head end
    wdt, ln = 1.9, 2.15
    z0 = zh - ln
    span(cx - wdt / 2, 0.22, z0, cx + wdt / 2, 0.4, zh, "walnut", bevel=0.03)
    box(cx, 0.5, (z0 + zh) / 2, wdt - 0.06, 0.24, ln - 0.06, "linen", bevel=0.09, segments=4)
    for sx in (-1, 1):
        for z in (z0 + 0.02, zh):
            px = cx + sx * (wdt / 2 + 0.01)
            tall = 1.62 if z == zh else 0.98
            tube([(px, 0, z), (px, tall, z)], 0.032, "brass", sides=12)
            ball(px, tall + 0.045, z, 0.055, "brass")
            for y in (0.42, tall - 0.12):
                ball(px, y, z, 0.043, "brass")
    for z, base, arch in ((zh, 1.2, 0.34), (z0 + 0.02, 0.76, 0.16)):
        top = [(cx - wdt / 2 + wdt * i / 24, base + arch * math.sin(math.pi * i / 24), z) for i in range(25)]
        tube(top, 0.024, "brass")
        tube([(cx - wdt / 2, 0.55, z), (cx + wdt / 2, 0.55, z)], 0.018, "brass")
        for i in range(1, 12):
            x = cx - wdt / 2 + wdt * i / 12
            tube([(x, 0.55, z), (x, base + arch * math.sin(math.pi * i / 12), z)], 0.011, "brass", sides=8)

    def duvet(u, v):
        z = z0 + 0.04 + v * (ln - 0.66)
        x = -1.1 + 2.2 * u
        edge = wdt / 2 - 0.05
        over = max(0.0, abs(x) - edge)
        px = math.copysign(min(abs(x), edge + 0.07 * min(1, over * 7)), x)
        y = 0.665 - min(0.36, over * 2.6)
        y += 0.022 * math.sin(x * 4.3 + z * 2.1) * math.sin(z * 5.1 - x * 1.7) + 0.01 * math.sin(x * 13 + z * 7)
        y += 0.04 * math.exp(-((x - 0.3) ** 2 + (z - z0 - 0.8) ** 2) * 5)
        if over > 0:
            px += math.copysign(0.02 * math.sin(z * 17) * min(1, over * 6), x)
        if v > 0.97:
            y -= (v - 0.97) * 1.5
        return (cx + px, y, z)

    sheet(48, 44, duvet, "linen")

    def foot(u, v):
        z = z0 - 0.02 + v * 0.2
        x = -1.0 + 2.0 * u
        return (cx + math.copysign(min(abs(x), 0.99), x), 0.68 - min(0.4, max(0, (0.2 - z + z0) * 3.0)) - max(0, abs(x) - 0.93) * 2.5, z - 0.0)

    def knit(u, v):
        x = -1.08 + 2.16 * u
        z = z0 + 0.3 + v * 0.55 + 0.02 * math.sin(x * 6)
        edge = wdt / 2 - 0.03
        over = max(0.0, abs(x) - edge)
        px = math.copysign(min(abs(x), edge + 0.08 * min(1, over * 8)), x)
        y = 0.705 - min(0.42, over * 2.8) + 0.014 * math.sin(x * 9 + v * 14) * math.sin(v * 9)
        return (cx + px, y, z)

    sheet(48, 14, foot, "linen")
    sheet(48, 20, knit, "knit")
    for sx in (-1, 1):
        with at(cx + sx * 0.45, 0.76, zh - 0.3, sx * 0.06, tilt=0.42):
            pillow(0, 0, 0, 0.4, 0.13, 0.24, "linen", e1=0.8, e2=0.4, sag=0.035)
        with at(cx + sx * 0.43, 0.74, zh - 0.62, -sx * 0.08, tilt=0.2):
            pillow(0, 0, 0, 0.34, 0.1, 0.19, "linen", e1=0.85, e2=0.4, sag=0.03)
    with dyn("float_cushion_bed"):
        with at(cx + 0.05, 0.84, zh - 0.87, 0.2, tilt=0.3):
            pillow(0, 0, 0, 0.23, 0.085, 0.16, "velvet", e1=0.85, e2=0.45)
    with dyn("float_tophat"):
        with at(cx - 0.45, 0.71, z0 + 0.65, 0.3, roll=0.12):
            lathe([(0.175, 0), (0.18, 0.012), (0.105, 0.016), (0.1, 0.17), (0.001, 0.175)], 0, 0, 0, "lacquer", 28, cap=False)
            lathe([(0.108, 0.02), (0.106, 0.052)], 0, 0, 0, "velvet", 28, cap=False)
    solid(cx - wdt / 2 - 0.06, z0 - 0.06, cx + wdt / 2 + 0.06, D)

    # nightstands with lamps
    for i, x in enumerate((cx - 1.34, cx + 1.34)):
        z = D - 0.34
        box(x, 0.42, z, 0.54, 0.36, 0.44, "walnut", bevel=0.02)
        box(x, 0.625, z, 0.6, 0.035, 0.5, "walnut", bevel=0.012)
        box(x, 0.45, z - 0.228, 0.44, 0.2, 0.016, "walnut", bevel=0.01)
        ball(x, 0.45, z - 0.248, 0.022, "brass")
        for sx in (-1, 1):
            for sz in (-1, 1):
                tube([(x + sx * 0.23, 0.26, z + sz * 0.18), (x + sx * 0.25, 0, z + sz * 0.2)], 0.018, "walnut")
        lathe([(0.09, 0), (0.08, 0.02), (0.025, 0.04), (0.055, 0.1), (0.06, 0.17), (0.02, 0.23), (0.014, 0.3)],
              x, 0.643, z + 0.04, "brass", 24)
        lathe([(0.19, 0.9), (0.11, 1.14)], x, 0.0, z + 0.04, "shade", 28, cap=False, shadow=False)
        light("lamps", "POINT", (x, 1.03, z + 0.04), 16, WARM, size=0.07)
        anchor(f"lamp_bed{i}", x, 1.03, z + 0.04)
        solid(x - 0.3, z - 0.25, x + 0.3, D)
    with dyn("float_book_bed"):
        book(cx + 1.38, 0.643, D - 0.48, 0.17, 0.035, 0.23, (0.02, 0.14, 0.09), turn=0.3)
    with dyn("float_book_bed2"):
        book(cx - 1.34, 0.643, D - 0.48, 0.18, 0.045, 0.24, (0.25, 0.12, 0.02), turn=-0.2)


def bookshelf():
    x0, x1 = -W + 0.02, -2.55
    z1, z0 = D, D - 0.36
    span(x0, 0, z0, x0 + 0.05, 2.9, z1, "walnut")
    span(x1 - 0.05, 0, z0, x1, 2.9, z1, "walnut")
    span(x0, 0, z1 - 0.03, x1, 2.9, z1 - 0.005, "walnut")
    span(x0 - 0.01, 2.9, z0 - 0.03, x1 + 0.02, 3.0, z1, "walnut", bevel=0.02)
    shelves = [0.08, 0.52, 1.0, 1.48, 1.96, 2.44]
    for y in shelves:
        span(x0, y - 0.035, z0, x1, y, z1, "walnut", bevel=0.006)
    palette = [(0.20, 0.02, 0.02), (0.02, 0.07, 0.16), (0.02, 0.12, 0.08), (0.22, 0.12, 0.02), (0.07, 0.03, 0.02),
               (0.35, 0.28, 0.16), (0.10, 0.02, 0.08), (0.03, 0.03, 0.035)]
    for i, y in enumerate(shelves):
        x = x0 + 0.07
        while x < x1 - 0.1:
            if rng.random() < 0.07:
                x += rng.uniform(0.06, 0.2)
                continue
            wd = rng.uniform(0.028, 0.065)
            if x + wd > x1 - 0.07:
                break
            h = rng.uniform(0.26, 0.4)
            dp = rng.uniform(0.2, 0.27)
            c = rng.choice(palette)
            lean = 0.14 if rng.random() < 0.05 else 0
            with at(x + wd / 2, y, z0 + 0.04 + dp / 2, roll=lean):
                box(0, h / 2, 0, wd - 0.004, h, dp, "paint", color=c, bevel=0.008, segments=1)
                for band in (0.18, 0.78):
                    box(0, h * band, -dp / 2 - 0.001, wd - 0.01, 0.012, 0.003, "gold")
            x += wd + (0.03 if lean else 0.0015)
    solid(x0, z0 - 0.04, x1 + 0.02, D)
    with dyn("float_skyglobe"):
        gx = (x0 + x1) / 2
        lathe([(0.1, 0), (0.09, 0.02), (0.015, 0.04), (0.012, 0.09)], gx, 3.0, z0 + 0.18, "brass")
        ball(gx, 3.24, z0 + 0.18, 0.15, "velvet_teal")
        tube(circle_points(gx, 3.24, z0 + 0.18, 0.168, 32, "xy", -1.9, 1.9), 0.008, "brass")


def entrance():
    x, z = -1.55, D
    box(x, 1.25, z - 0.02, 1.1, 2.5, 0.04, "walnut")
    for sx in (-1, 1):
        box(x + sx * 0.6, 1.28, z - 0.035, 0.12, 2.56, 0.07, "walnut", bevel=0.02)
    box(x, 2.6, z - 0.035, 1.34, 0.13, 0.07, "walnut", bevel=0.02)
    for y, h in ((0.55, 0.7), (1.55, 1.0)):
        box(x, y, z - 0.05, 0.78, h, 0.025, "walnut", bevel=0.02)
        for p in ([(-0.33, -h / 2 + 0.06), (0.33, -h / 2 + 0.06), (0.33, h / 2 - 0.06), (-0.33, h / 2 - 0.06), (-0.33, -h / 2 + 0.06)],):
            tube([(x + a, y + b, z - 0.066) for a, b in p], 0.007, "brass", sides=6)
    ball(x - 0.42, 1.1, z - 0.085, 0.038, "brass")
    cyl(x - 0.42, 1.08, z - 0.06, 0.02, 0.02, "brass")
    anchor("door", x, 1.5, z - 0.07)
    # fanlight sunburst above the door
    for i in range(13):
        a = math.pi * i / 12
        tube([(x + math.cos(a) * 0.14, 2.72 + math.sin(a) * 0.14, z - 0.03),
              (x + math.cos(a) * (0.5 if i % 2 else 0.62), 2.72 + math.sin(a) * (0.5 if i % 2 else 0.62), z - 0.03)],
             0.012, "gold", sides=5)
    tube(circle_points(x, 2.72, z - 0.03, 0.14, 16, "xy", 0, math.pi), 0.02, "brass")
    # the light switch
    sx, sy = -0.63, 1.3
    box(sx, sy, z - 0.014, 0.17, 0.25, 0.022, "brass", bevel=0.008)
    cyl(sx, sy - 0.098, z - 0.032, 0.008, 0.006, "gold", 8)
    cyl(sx, sy + 0.092, z - 0.032, 0.008, 0.006, "gold", 8)
    with dyn("switch_lever", pivot=(sx, sy, z - 0.03)):
        tube([(sx, sy, z - 0.03), (sx, sy + 0.01, z - 0.092)], 0.011, "porcelain", sides=10)
        ball(sx, sy + 0.011, z - 0.096, 0.02, "porcelain")
    anchor("switch", sx, sy, z - 0.05)


def button_stand():
    x, z = 1.55, -1.3
    lathe([(0.3, 0), (0.3, 0.03), (0.26, 0.06), (0.1, 0.1), (0.075, 0.2), (0.11, 0.3), (0.06, 0.42), (0.055, 0.8),
           (0.1, 0.88), (0.07, 0.92), (0.19, 0.96)], x, 0, z, "walnut", 32)
    for y, r in ((0.105, 0.102), (0.305, 0.112), (0.81, 0.062), (0.885, 0.103)):
        tube(circle_points(x, y, z, r, 32, "xz"), 0.012, "brass", closed=True)
    cyl(x, 0.96, z, 0.215, 0.05, "marble", 40)
    tube(circle_points(x, 1.012, z, 0.215, 40, "xz"), 0.016, "brass", closed=True)
    lathe([(0.125, 0), (0.12, 0.025), (0.098, 0.04), (0.098, 0.05)], x, 1.01, z, "brass", 40)
    with dyn("button", pivot=(x, 1.06, z)):
        lathe([(0.082, 0.0), (0.082, 0.028), (0.072, 0.048), (0.045, 0.062), (0.001, 0.067)], x, 1.058, z, "velvet", 40, cap=False)
    anchor("button", x, 1.09, z)
    with dyn("button_plate", pivot=(x, 0.72, z + 0.09)):
        box(x, 0.72, z + 0.085, 0.3, 0.1, 0.016, "brass", bevel=0.006)
    anchor("button_plate", x, 0.72, z + 0.0945)
    solid(x - 0.29, z - 0.29, x + 0.29, z + 0.29)


def gramophone():
    x, z = 3.55, -2.9
    with at(x, 0, z, turn=-0.7):
        box(0, 0.4, 0, 0.82, 0.56, 0.52, "walnut", bevel=0.02)
        box(0, 0.695, 0, 0.9, 0.035, 0.58, "walnut", bevel=0.012)
        for sx in (-1, 1):
            box(sx * 0.2, 0.4, 0.266, 0.34, 0.42, 0.014, "walnut", bevel=0.012)
            ball(sx * 0.04, 0.42, 0.285, 0.018, "brass")
            for sz in (-1, 1):
                tube([(sx * 0.34, 0.13, sz * 0.2), (sx * 0.38, 0, sz * 0.23)], 0.024, "walnut")
        box(0.02, 0.775, 0, 0.44, 0.12, 0.4, "lacquer", bevel=0.02)
        with dyn("record", pivot=(-0.02, 0.85, 0.01)):
            cyl(-0.02, 0.84, 0.01, 0.17, 0.012, "lacquer", 40)
            cyl(-0.02, 0.852, 0.01, 0.052, 0.003, "velvet", 24)
            box(0.0, 0.857, 0.025, 0.02, 0.001, 0.008, "paper")
        # arm
        tube([(0.18, 0.86, -0.12), (0.2, 0.93, -0.1), (0.07, 0.875, 0.06)], 0.009, "brass")
        # the horn
        pts = [(0.14, 0.84, -0.14), (0.2, 1.0, -0.17), (0.17, 1.17, -0.14), (0.06, 1.26, -0.05)]
        tube(pts, 0.022, "brass", sides=12)
        axis = Vector((-0.5, 0.42, 0.75)).normalized()
        base = Vector((0.06, 1.26, -0.05))
        side = axis.cross(Vector((0, 1, 0))).normalized()
        other = side.cross(axis)

        def horn(u, v):
            d = u * 0.36
            r = 0.024 + 0.24 * u ** 3 + 0.02 * u
            a = v * math.tau
            petal = 1 + 0.045 * u * u * math.cos(a * 8)
            return tuple(base + axis * d + (side * math.cos(a) + other * math.sin(a)) * r * petal)

        sheet(16, 48, horn, "gold")
        anchor("gramophone", 0, 0.95, 0)
        solid(-0.46, -0.32, 0.46, 0.32)


def pendulum():
    x, z = W - 0.12, -2.75
    box(W - 0.04, 2.35, z, 0.06, 2.9, 0.78, "lacquer")
    for sz in (-0.42, 0.42):
        box(W - 0.09, 2.35, z + sz, 0.14, 3.0, 0.08, "walnut", bevel=0.02)
    for y in (0.84, 3.86):
        box(W - 0.1, y, z, 0.18, 0.11, 1.0, "walnut", bevel=0.025)
    with dyn("pendulum", pivot=(x, 3.75, z)):
        tube([(x, 3.75, z), (x, 1.55, z)], 0.012, "brass", sides=8)
        for i in range(2):
            tube([(x, 3.0 - i * 0.7, z - 0.07), (x, 3.0 - i * 0.7, z + 0.07)], 0.01, "gold")
        with at(x, 1.42, z, roll=math.pi / 2):
            lathe([(0.001, -0.045), (0.12, -0.032), (0.19, -0.012), (0.2, 0), (0.19, 0.012), (0.12, 0.032), (0.001, 0.045)],
                  0, 0, 0, "brass", 40, cap=False)
            tube(circle_points(0, 0.05, 0, 0.09, 32, "xz"), 0.008, "gold", closed=True)
    solid(W - 0.24, z - 0.5, W, z + 0.5)


def gear(name, x, y, z, r, teeth, spokes=6, plane="xy", th=0.05, mat="brass"):
    """A cog. plane 'xy' faces the front/back walls, 'zy' the side walls."""
    with dyn(name, pivot=(x, y, z)):
        outline = []
        tooth = min(0.07, r * 0.16)
        for i in range(teeth):
            for frac, rr in ((0.0, r - tooth), (0.18, r), (0.5, r), (0.68, r - tooth)):
                a = math.tau * (i + frac) / teeth
                outline.append((math.cos(a) * rr, math.sin(a) * rr))
        n = len(outline)
        inner_r = r * 0.74
        inner = []
        for k in range(n):
            a = math.atan2(outline[k][1], outline[k][0])
            inner.append((math.cos(a) * inner_r, math.sin(a) * inner_r))

        def p(u, v, d):
            return (x + u, y + v, z + d) if plane == "xy" else (x + d, y + v, z + u)

        verts = [p(u, v, -th / 2) for u, v in outline] + [p(u, v, -th / 2) for u, v in inner]
        verts += [p(u, v, th / 2) for u, v in outline] + [p(u, v, th / 2) for u, v in inner]
        faces = []
        for i in range(n):
            j = (i + 1) % n
            faces.append([i, j, n + j, n + i])
            faces.append([2 * n + i, 3 * n + i, 3 * n + j, 2 * n + j])
            faces.append([i, 2 * n + i, 2 * n + j, j])
            faces.append([n + i, n + j, 3 * n + j, 3 * n + i])
        mesh(verts, faces, mat)
        for s in range(spokes):
            a = math.tau * s / spokes
            tube([p(math.cos(a) * r * 0.1, math.sin(a) * r * 0.1, 0), p(math.cos(a) * inner_r, math.sin(a) * inner_r, 0)],
                 r * 0.05, mat, sides=6)
        tube([p(math.cos(math.tau * i / 24) * r * 0.15, math.sin(math.tau * i / 24) * r * 0.15, 0) for i in range(24)],
             r * 0.055, mat, closed=True, sides=8)
        tube([p(0, 0, -th), p(0, 0, th)], r * 0.055, "iron")


def clockworks():
    # the movement of the great clock, in the upper corners of the front wall
    zf = -D + 0.1
    gear("gear_a", -3.3, 3.25, zf, 0.62, 36, 6)
    gear("gear_b", -2.5, 3.75, zf + 0.02, 0.36, 21, 5, mat="gold")
    gear("gear_c", -3.95, 2.55, zf + 0.05, 0.3, 18, 4, mat="iron")
    gear("gear_d", 3.25, 3.3, zf, 0.55, 32, 6)
    gear("gear_e", 3.98, 2.72, zf + 0.04, 0.27, 16, 4, mat="gold")
    gear("gear_f", 2.55, 3.78, zf + 0.06, 0.3, 18, 5, mat="iron")
    gear("gear_g", -W + 0.1, 3.45, -2.6, 0.5, 30, 6, plane="zy")
    gear("gear_h", -W + 0.12, 2.85, -2.05, 0.24, 14, 4, plane="zy", mat="gold")
    # the arbor that drives the hands
    tube([(-2.7, 3.3, -D + 0.05), (-2.05, 3.0, -D + 0.05)], 0.02, "iron")
    tube([(2.65, 3.3, -D + 0.05), (2.05, 3.0, -D + 0.05)], 0.02, "iron")


def sconces():
    for i, x in enumerate((-2.55, 2.55)):
        y, z = 2.0, -D
        box(x, y, z + 0.012, 0.13, 0.42, 0.024, "brass", bevel=0.01)
        tube([(x, y - 0.1, z + 0.03), (x, y - 0.1, z + 0.14), (x, y + 0.0, z + 0.16)], 0.012, "brass")
        lathe([(0.02, 0), (0.075, 0.05), (0.11, 0.16)], x, y, z + 0.16, "shade", 24, cap=False, shadow=False)
        for k in range(7):
            a = math.pi * (k / 6)
            tube([(x, y + 0.02, z + 0.02), (x + math.cos(a) * 0.27, y + 0.02 + math.sin(a) * 0.27, z + 0.02)], 0.007, "gold", sides=4)
        light("lamps", "POINT", (x, y + 0.13, z + 0.18), 13, WARM, size=0.05)
        anchor(f"lamp_sconce{i}", x, y + 0.12, z + 0.16)


def orrery():
    """The chandelier: a small brass solar system that lights the room."""
    x, y, z = 0.0, 3.42, 0.15
    lathe([(0.001, H - 0.06), (0.14, H - 0.06), (0.1, H - 0.02), (0.1, H)], x, 0, z, "brass", cap=False)
    tube([(x, H - 0.05, z), (x, y + 0.2, z)], 0.014, "brass")
    with dyn("orrery_sun"):
        ball(x, y, z, 0.17, "bulb", shadow=False)
    for k in range(3):
        tube(circle_points(x, y, z, 0.215, 40, "xy" if k == 0 else "zy" if k == 1 else "xz"), 0.008, "brass", closed=True, shadow=False)
    light("lamps", "POINT", (x, y - 0.05, z), 80, (1.0, 0.66, 0.38), size=0.17)
    anchor("orrery", x, y, z)
    planets = [(0.42, 0.03, "stone", -0.08), (0.6, 0.048, "velvet", 0.05), (0.8, 0.055, "velvet_teal", -0.02),
               (1.02, 0.04, "knit", 0.08), (1.3, 0.1, "leather", -0.05), (1.6, 0.082, "gold", 0.04)]
    for i, (r, pr, mat, dy) in enumerate(planets):
        with dyn(f"orrery_arm{i}", pivot=(x, y, z)):
            a = i * 2.4
            px, pz = x + math.cos(a) * r, z + math.sin(a) * r
            yy = y - 0.24 - i * 0.022
            tube([(x, yy, z), (x + math.cos(a) * r * 0.5, yy - 0.02, z + math.sin(a) * r * 0.5), (px, yy, pz), (px, y + dy, pz)],
                 0.007, "brass", sides=6)
            ball(px, y + dy, pz, pr, mat)
            if i == 5:
                tube(circle_points(px, y + dy, pz, pr * 1.75, 32, "xz"), 0.008, "brass", closed=True)
            cyl(x, yy - 0.012, z, 0.035, 0.024, "brass")
        with at(0, 0, 0):
            tube(circle_points(x, y - 0.24 - i * 0.022, z, 0.03, 16, "xz"), 0.006, "brass", closed=True)


def rug():
    # a little above the floor, with a fringe
    x0, x1, z0, z1 = -2.3, 2.3, -1.85, 1.55
    mesh([(x0, 0.012, z0), (x0, 0.012, z1), (x1, 0.012, z1), (x1, 0.012, z0)], [[0, 1, 2, 3]], "rug", recalc=False)
    for x, sgn in ((x0, -1), (x1, 1)):
        for i in range(56):
            z = z0 + 0.03 + i * (z1 - z0 - 0.06) / 55
            tube([(x, 0.01, z), (x + sgn * rng.uniform(0.07, 0.11), 0.006, z + rng.uniform(-0.012, 0.012))], 0.004, "linen", sides=3)
    anchor("rug", (x0 + x1) / 2, 0.012, (z0 + z1) / 2)
    anchors["rug_size"] = [x1 - x0, z1 - z0, 0]


def curtain(x, z0, z1, y0, y1, gather, side, mat="velvet"):
    """A hanging curtain in the plane x, from z0 to z1, pulled back to one side."""
    def fn(u, v):
        y = y1 + (y0 - y1) * v
        pinch = 1 - gather * math.exp(-((y - 1.1) / 0.55) ** 2)
        anchor_z = z0 if side < 0 else z1
        z = anchor_z + (z0 + (z1 - z0) * u - anchor_z) * pinch
        fold = math.sin(u * math.tau * 6 + 0.5 * math.sin(v * 4)) * (0.035 + 0.02 * v)
        return (x + fold, y, z)

    sheet(72, 30, fn, mat)


def balcony_doors():
    for sz, z in ((-1, -1.9), (1, 0.1)):
        # leaves stand open, swung out onto the balcony
        with at(W + T_WALL, 0, z, turn=-sz * 1.72 if sz < 0 else -sz * 1.72):
            w = 0.98
            d = -sz * 1
            for off in (0.04, w - 0.04):
                box(0, 1.44, d * off, 0.05, 2.84, 0.08, "walnut", bevel=0.01)
            for y in (0.06, 0.62, 1.38, 2.14, 2.82):
                box(0, y, d * w / 2, 0.05, 0.09 if y in (0.06, 2.82) else 0.05, w - 0.08, "walnut", bevel=0.008)
            box(0, 0.34, d * w / 2, 0.03, 0.5, w - 0.14, "walnut")
            box(0, 1.73, d * w / 2, 0.025, 2.2, 0.03, "walnut")
            ball(-0.05, 1.15, d * (w - 0.08), 0.028, "brass")
    # doorway frame on the inside
    for z in (-1.97, 0.17):
        box(W - 0.035, 1.47, z, 0.07, 2.94, 0.13, "walnut", bevel=0.02)
    box(W - 0.035, 2.98, -0.9, 0.08, 0.13, 2.28, "walnut", bevel=0.02)
    tube([(W - 0.16, 3.14, -2.5), (W - 0.16, 3.14, 0.72)], 0.025, "brass")
    for z in (-2.52, 0.74):
        ball(W - 0.16, 3.14, z, 0.055, "brass")
    curtain(W - 0.17, -2.36, -1.8, 0.03, 3.13, 0.42, -1)
    curtain(W - 0.17, 0.0, 0.68, 0.03, 3.13, 0.45, 1)
    for z in (-2.25, 0.55):
        tube(circle_points(W - 0.18, 1.1, z, 0.12, 24, "xz"), 0.018, "gold", closed=True)


def balcony():
    x_in, x_out = W + T_WALL, 7.0
    z_front, z_back = -5.6, 1.9
    z_in = -D - T_WALL
    xl = -3.4
    # slabs
    span(x_in, -0.32, z_front, x_out, -0.02, z_back, "towerstone")
    span(xl, -0.32, z_front, x_in, -0.02, z_in, "towerstone")
    # flagstones
    for gx0, gx1, gz0, gz1 in ((x_in, x_out, z_in, z_back), (xl, x_out, z_front, z_in)):
        nx, nz = max(1, round((gx1 - gx0) / 0.62)), max(1, round((gz1 - gz0) / 0.62))
        for i in range(nx):
            for j in range(nz):
                v = rng.uniform(0.75, 1.15)
                span(gx0 + i * (gx1 - gx0) / nx + 0.008, -0.03, gz0 + j * (gz1 - gz0) / nz + 0.008,
                     gx0 + (i + 1) * (gx1 - gx0) / nx - 0.008, 0.0, gz0 + (j + 1) * (gz1 - gz0) / nz - 0.008,
                     "towerstone", color=(v, v, v * 1.04), bevel=0.008, segments=1)
    # corbels below
    for z in (-5.0, -3.4, -1.8, -0.2, 1.4):
        for k in range(3):
            span(x_in, -0.52 - k * 0.2, z - 0.14, x_in + (x_out - x_in - 0.25) * (1 - k * 0.3), -0.32 - k * 0.2, z + 0.14, "towerstone", bevel=0.03)
    for x in (-2.8, -0.9, 0.9, 2.8):
        for k in range(3):
            span(x - 0.14, -0.52 - k * 0.2, z_in - (z_in - z_front - 0.25) * (1 - k * 0.3), x + 0.14, -0.32 - k * 0.2, z_in, "towerstone", bevel=0.03)
    # iron railing with a brass handrail
    path = [(x_in + 0.02, z_back - 0.07), (x_out - 0.08, z_back - 0.07), (x_out - 0.08, z_front + 0.08),
            (xl + 0.08, z_front + 0.08), (xl + 0.08, z_in - 0.02)]
    for (ax, az), (bx, bz) in zip(path, path[1:]):
        ln = math.hypot(bx - ax, bz - az)
        tube([(ax, 1.06, az), (bx, 1.06, bz)], 0.032, "brass", sides=10)
        tube([(ax, 0.93, az), (bx, 0.93, bz)], 0.012, "iron")
        tube([(ax, 0.12, az), (bx, 0.12, bz)], 0.015, "iron")
        n = int(ln / 0.14)
        for i in range(n + 1):
            x, z = ax + (bx - ax) * i / n, az + (bz - az) * i / n
            tube([(x, 0.0, z), (x, 1.04, z)], 0.009, "iron", sides=5)
            if i % 2 == 0 and i < n:
                mx, mz = x + (bx - ax) / n, z + (bz - az) / n
                turn = math.atan2(-(bz - az), bx - ax)
                with at(mx, 0.93, mz, turn):
                    tube(circle_points(0, -0.14, 0, 0.1, 10, "xy"), 0.007, "iron", sides=4, closed=True)
        # snow lying on the handrail
        n = max(2, int(ln / 0.25))
        tube([(ax + (bx - ax) * i / n, 1.094 + 0.008 * math.sin(i * 2.3), az + (bz - az) * i / n) for i in range(n + 1)],
             0.018, "snow", sides=6)
    for x, z in path:
        box(x, 0.6, z, 0.11, 1.2, 0.11, "iron", bevel=0.02)
        ball(x, 1.25, z, 0.065, "brass")
    anchors["balcony"] = [xl, z_front, x_out]
    # drifts of snow blown into the corners
    for x, z, rx, rz, h in [(6.6, -5.2, 0.46, 0.42, 0.11), (6.25, -5.38, 0.36, 0.2, 0.06), (6.7, -4.72, 0.18, 0.34, 0.05),
                            (-3.02, -5.22, 0.34, 0.34, 0.09), (-2.6, -5.36, 0.38, 0.2, 0.05), (6.62, 1.55, 0.34, 0.32, 0.1),
                            (6.72, 1.1, 0.17, 0.3, 0.045), (1.0, -5.38, 0.34, 0.17, 0.035), (2.1, -5.42, 0.22, 0.13, 0.028),
                            (6.74, -2.6, 0.13, 0.38, 0.035), (-3.08, -4.35, 0.24, 0.3, 0.05)]:
        drift(x, z, rx, rz, h)

    # telescope
    tx, tz = 6.3, -4.9
    with at(tx, 0, tz, turn=0.0):
        for a in (0.3, 2.4, 4.5):
            tube([(0, 1.0, 0), (math.cos(a) * 0.36, 0.0, math.sin(a) * 0.36)], 0.022, "walnut")
        ball(0, 1.02, 0, 0.055, "brass")
    with dyn("telescope", pivot=(tx, 1.12, tz)):
        axis = Vector((0.45, 0.28, -0.85)).normalized()
        c = Vector((tx, 1.14, tz))
        def seg(a, b, r):
            tube([tuple(c + axis * a), tuple(c + axis * b)], r, "brass", sides=16)
        seg(-0.42, 0.14, 0.05)
        seg(0.14, 0.52, 0.066)
        seg(-0.52, -0.42, 0.028)
        for d, r in ((-0.42, 0.052), (0.14, 0.069), (0.52, 0.072)):
            seg(d - 0.014, d + 0.014, r)
    anchor("telescope", tx, 1.14, tz)
    solid(tx - 0.3, tz - 0.3, tx + 0.3, tz + 0.3)

    # a little table set for two
    bx, bz = -1.9, -4.95
    cyl(bx, 0.0, bz, 0.18, 0.025, "iron")
    tube([(bx, 0.0, bz), (bx, 0.7, bz)], 0.022, "iron")
    cyl(bx, 0.7, bz, 0.3, 0.025, "marble", 32)
    solid(bx - 0.3, bz - 0.3, bx + 0.3, bz + 0.3)
    for i, dx in enumerate((-0.11, 0.11)):
        with dyn(f"float_flute{i}"):
            flute(bx + dx, 0.725, bz + 0.03)
    with dyn("float_bottle2"):
        champagne(bx, 0.725, bz - 0.14)

    # lanterns beside the door
    for i, z in enumerate((-2.55, 0.75)):
        x, y = x_in + 0.14, 2.2
        tube([(x_in, y + 0.36, z), (x, y + 0.36, z), (x, y + 0.24, z)], 0.014, "iron")
        for dx in (-0.08, 0.08):
            for dz in (-0.08, 0.08):
                tube([(x + dx, y - 0.14, z + dz), (x + dx, y + 0.14, z + dz)], 0.008, "iron", shadow=False)
        lathe([(0.14, 0.14), (0.02, 0.25)], x, y, z, "iron", 4, cap=False)
        cyl(x, y - 0.17, z, 0.11, 0.03, "iron", 4, shadow=False)
        with dyn(f"lantern{i}"):
            ball(x, y, z, 0.055, "bulb", sy=1.5, shadow=False)
        light("moon", "POINT", (x + 0.02, y, z), 9, (1.0, 0.55, 0.22), size=0.06)
        anchor(f"lantern{i}", x, y, z)
    # fairy lights strung under the handrail (the bulbs are drawn by the page)
    bulbs = []
    for (ax, az), (bx_, bz_) in zip(path, path[1:]):
        ln = math.hypot(bx_ - ax, bz_ - az)
        n = int(ln / 0.17)
        for i in range(n):
            t = (i + 0.5) / n
            sag = abs(math.sin(t * ln / 1.1 * math.pi)) * 0.09
            bulbs.append([round(ax + (bx_ - ax) * t, 3), round(1.01 - sag, 3), round(az + (bz_ - az) * t, 3)])
    anchors["fairy"] = bulbs
    for p in bulbs[5::11]:
        light("moon", "POINT", (p[0], p[1] - 0.04, p[2]), 0.9, (1.0, 0.6, 0.25), size=0.02)


def moonlight():
    # The sun lamp stands in for a very bright winter moon. It comes through the clock
    # face at an angle that lays the numerals across the rug.
    light("moon", "SUN", (2, 8, -9), 3.6, (0.42, 0.56, 1.0), size=math.radians(0.7), rot=(-0.17, -0.57, 0.80))
    anchor("moon_dir", 0.17, 0.57, -0.80)
    # soft sky light coming in at the openings
    light("moon", "AREA", (0, CLOCK_C, -D - T_WALL - 0.25), 22, (0.30, 0.45, 1.0), size=3.2, rot=(0, -0.15, 1))
    light("moon", "AREA", (W + T_WALL + 0.3, 1.6, -0.9), 10, (0.30, 0.45, 1.0), size=1.8, rot=(-1, -0.1, 0))


def main():
    shell()
    trim()
    clock_face()
    clock_hands()
    window_seat()
    desk()
    fireplace()
    armchair()
    floor_lamp()
    bed()
    bookshelf()
    entrance()
    button_stand()
    gramophone()
    pendulum()
    clockworks()
    sconces()
    orrery()
    rug()
    balcony_doors()
    balcony()
    moonlight()
    anchor("spawn", -1.0, 1.62, 2.55)


main()

# =========================================================================== finish meshes
print("static parts:", len(static_objects), "dynamic:", len(dynamic_objects))
room = join(static_objects, "room")
glow = join(glow_objects, "glow")
dynamic_objects.append(glow)


def box_uv(ob):
    me = ob.data
    layer = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    mw = Matrix.Translation(ob.location)
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            p = mw @ me.vertices[me.loops[li].vertex_index].co
            # back to page coordinates
            x, y, z = p.x, p.z, -p.y
            if ax == 2:      # Blender z = page up: floors and ceilings
                uv = (x, -z)
            elif ax == 1:    # faces looking front/back
                uv = (x, y)
            else:            # faces looking left/right
                uv = (z, y)
            layer.data[li].uv = uv


for ob in [room] + dynamic_objects:
    box_uv(ob)

me = room.data
lm = me.uv_layers.new(name="Lightmap")
me.uv_layers.active = lm
bpy.ops.object.select_all(action="DESELECT")
room.select_set(True)
bpy.context.view_layer.objects.active = room
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, area_weight=0.0, correct_aspect=True,
                         scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(margin=0.0011, margin_method="FRACTION", rotate=True)
bpy.ops.object.mode_set(mode="OBJECT")
tris = sum(len(p.vertices) - 2 for p in me.polygons)
dtris = sum(len(p.vertices) - 2 for o in dynamic_objects for p in o.data.polygons)
print("triangles: static", tris, "dynamic", dtris)

# =========================================================================== bake
os.makedirs(OUT, exist_ok=True)
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    if "--cpu" in sys.argv:
        raise RuntimeError("asked for the CPU")
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type != "CPU"
    scene.cycles.device = "GPU"
except Exception as e:  # --cpu, or a machine without Metal
    print("no GPU:", e)
SIZE = 1024 if DRAFT else 2048
scene.cycles.samples = 48 if DRAFT else 512 if "--cpu" in sys.argv else 900
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.sample_clamp_indirect = 6.0
scene.cycles.use_adaptive_sampling = False

wd = bpy.data.worlds.new("sky")
scene.world = wd
wd.use_nodes = True
bg = wd.node_tree.nodes["Background"]

for ob in dynamic_objects:
    ob.hide_render = True

image = bpy.data.images.new("bake", SIZE, SIZE, alpha=False, float_buffer=True)
for mat in room.data.materials:
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    mat.node_tree.nodes.active = node


def dilate_denoise(a, coverage):
    """Edge-aware smoothing inside each lightmap island, then a few pixels of bleed around them."""
    lum = a @ np.array([0.2126, 0.7152, 0.0722])
    for step in (1, 2, 4):
        acc = a * coverage[..., None]
        weight = coverage.astype(np.float32).copy()
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sh = np.roll(a, (dy * step, dx * step), (0, 1))
            sc = np.roll(coverage, (dy * step, dx * step), (0, 1))
            sl = np.roll(lum, (dy * step, dx * step), (0, 1))
            sigma = 0.10 * np.maximum(lum, 0.02) + 0.004
            w = np.exp(-((sl - lum) / sigma) ** 2 / 2) * sc * (0.7 if dy and dx else 1.0)
            acc += sh * w[..., None]
            weight += w
        a = np.where(coverage[..., None], acc / np.maximum(weight, 1e-6)[..., None], a)
        lum = a @ np.array([0.2126, 0.7152, 0.0722])
    filled = coverage.copy()
    for _ in range(8):
        acc = np.zeros_like(a)
        n = np.zeros(coverage.shape, np.float32)
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            sc = np.roll(filled, (dy, dx), (0, 1))
            acc += np.roll(a, (dy, dx), (0, 1)) * sc[..., None]
            n += sc
        grow = (~filled) & (n > 0)
        a[grow] = acc[grow] / n[grow][..., None]
        filled |= grow
    return a


def coverage_mask():
    """Which lightmap pixels belong to some triangle."""
    me = room.data
    uv = np.zeros(len(me.loops) * 2)
    me.uv_layers["Lightmap"].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) * SIZE
    mask = np.zeros((SIZE, SIZE), bool)
    me.calc_loop_triangles()
    for tri in me.loop_triangles:
        p = uv[list(tri.loops)]
        x0, y0 = np.floor(p.min(0)).astype(int)
        x1, y1 = np.ceil(p.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, SIZE), min(y1, SIZE)
        if x1 <= x0 or y1 <= y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = p
        area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(area) < 1e-9:
            continue
        e0 = ((bx - ax) * (gy - ay) - (by - ay) * (gx - ax)) / area
        e1 = ((cx - bx) * (gy - by) - (cy - by) * (gx - bx)) / area
        e2 = ((ax - cx) * (gy - cy) - (ay - cy) * (gx - cx)) / area
        mask[y0:y1, x0:x1] |= (e0 >= -0.02) & (e1 >= -0.02) & (e2 >= -0.02)
    return mask


manifest = {"solids": solids, "anchors": anchors, "lightmaps": {}}

if not NO_BAKE:
    mask = coverage_mask()
    print("lightmap coverage: %.0f%%" % (mask.mean() * 100))
    if ONLY:
        with open(os.path.join(OUT, "room.json")) as f:
            manifest["lightmaps"] = json.load(f)["lightmaps"]
    for group in (ONLY,) if ONLY else ("lamps", "fire", "moon"):
        for g, obs in lights.items():
            for ob in obs:
                ob.hide_render = g != group
        sky = (0.010, 0.017, 0.045) if group == "moon" else (0, 0, 0)
        bg.inputs["Color"].default_value = (*sky, 1)
        bg.inputs["Strength"].default_value = 1.0
        print("baking", group, flush=True)
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=0, use_clear=True)
        px = np.empty(SIZE * SIZE * 4, np.float32)
        image.pixels.foreach_get(px)
        a = px.reshape(SIZE, SIZE, 4)[..., :3].copy()
        # a GPU reset does not raise: Cycles carries on and hands back a black image
        if a[mask].mean() < 1e-3:
            sys.exit(f"the {group} bake came out empty; run again with --only={group} and nothing else using the GPU")
        a = dilate_denoise(a, mask)
        scale = max(0.25, float(np.percentile(a[mask], 99.3)) * 1.6)
        enc = np.clip(a / scale, 0, 1) ** (1 / 2.2)
        print(group, "max %.2f p99.5 %.2f mean %.3f" % (a.max(), np.percentile(a[mask], 99.5), a[mask].mean()))
        out = bpy.data.images.new("out_" + group, SIZE, SIZE, alpha=True)
        out.colorspace_settings.name = "Non-Color"
        rgba = np.ones((SIZE, SIZE, 4), np.float32)
        rgba[..., :3] = enc
        out.pixels.foreach_set(rgba.ravel())
        path = os.path.join(OUT, f"light_{group}.webp")
        out.file_format = "WEBP"
        out.save(filepath=path, quality=94)
        manifest["lightmaps"][group] = round(scale, 4)
        bpy.data.images.remove(out)
else:
    old = os.path.join(OUT, "room.json")
    if os.path.exists(old):
        manifest["lightmaps"] = json.load(open(old))["lightmaps"]

# =========================================================================== export
for mat in bpy.data.materials:
    for node in [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE"]:
        mat.node_tree.nodes.remove(node)
me.uv_layers.active = me.uv_layers["UVMap"]
bpy.ops.object.select_all(action="DESELECT")
for ob in [room] + dynamic_objects:
    ob.hide_render = False
    ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "room.glb"), export_format="GLB", use_selection=True,
                          export_yup=True, export_texcoords=True, export_normals=True, export_materials="EXPORT",
                          export_vertex_color="ACTIVE", export_image_format="NONE", export_apply=False)
with open(os.path.join(OUT, "room.json"), "w") as f:
    json.dump(manifest, f)
print("done")
