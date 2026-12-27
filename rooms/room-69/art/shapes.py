"""A small modelling kit on top of Blender's bmesh.

Everything is authored in the coordinates of the web page: metres, x to the right,
y up, z from the bed towards the window. Each call to `emit` adds one part to PARTS.
"""
import math
from contextlib import contextmanager

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.geometry import tessellate_polygon

TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
TAU = math.tau

PARTS = []
BONES = [{"name": "fixed", "pivot": (0, 0, 0)}]
STATE = {"bone": 0, "density": 1.0, "grain_scale": 1.0, "place": Matrix(), "layer": "solid", "zone": "room"}
MATERIALS = {}


@contextmanager
def group(**settings):
    """Applies settings to every part made inside: bone, density, layer, grain_scale, or a placement."""
    before = dict(STATE)
    place = settings.pop("place", None)
    STATE.update(settings)
    if place is not None:
        STATE["place"] = before["place"] @ place
    try:
        yield
    finally:
        STATE.clear()
        STATE.update(before)


def at(x=0.0, y=0.0, z=0.0, turn=0.0, tilt=0.0, roll=0.0, size=1.0):
    """Placement: size first, then roll (z), tilt (x) and turn (y) in degrees, then position."""
    rot = Euler((math.radians(tilt), math.radians(turn), math.radians(roll)), "ZXY").to_matrix().to_4x4()
    scale = Matrix.Diagonal((*(size if isinstance(size, (tuple, list)) else (size,) * 3), 1))
    return Matrix.Translation((x, y, z)) @ rot @ scale


def bone(name, pivot=None, **facts):
    """Registers something that moves. Without a pivot it turns around the middle of its parts."""
    BONES.append({"name": name, "pivot": pivot, **facts})
    return len(BONES) - 1


def loose(name, **settings):
    """A group for an object that floats off when the globe is shaken."""
    return group(bone=bone(name, free=True), **settings)


def material(name):
    if name not in MATERIALS:
        MATERIALS[name] = len(MATERIALS)
    return MATERIALS[name]


_shift = np.random.default_rng(7)


def _box_uv(bm, grain):
    """Projects metres straight onto each face; u always runs along the grain."""
    layer = bm.loops.layers.uv.verify()
    sides = bm.faces.layers.int["side"]
    axis = "xyz".index(grain)
    ou, ov = _shift.random(2) * 7
    scale = STATE["grain_scale"]
    for face in bm.faces:
        n = face.normal
        flat = max(range(3), key=lambda k: abs(n[k]))
        face[sides] = flat * 2 + (n[flat] > 0)
        rest = [k for k in range(3) if k != flat]
        if axis in rest:
            rest = [axis, rest[0] if rest[1] == axis else rest[1]]
        for loop in face.loops:
            co = loop.vert.co
            loop[layer].uv = (co[rest[0]] * scale + ou, co[rest[1]] * scale + ov)


def emit(bm, mat, tint=(1, 1, 1), place=None, grain="x", uv="box", closed=True, smooth=38, unrolled=False):
    """Finishes a part: texture coordinates, colour, position. `tint` may be a function of position."""
    bm.normal_update()
    if closed:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
    sides = bm.faces.layers.int.new("side")  # which way a face was projected, -1 where it was not
    if uv == "box":
        _box_uv(bm, grain)
    else:
        for face in bm.faces:
            face[sides] = -1
    given = bm.loops.layers.float_color.get("tint_in")  # colours already painted face by face
    colors = bm.loops.layers.float_color.new("tint")
    for face in bm.faces:
        for loop in face.loops:
            c = loop[given][:3] if tint == "layer" else tint(loop.vert.co) if callable(tint) else tint
            loop[colors] = (*c, 1)
    matrix = STATE["place"] @ (place or Matrix())
    if matrix.determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.transform(TO_BLENDER @ matrix)
    mesh = bpy.data.meshes.new(f"part{len(PARTS)}")
    bm.to_mesh(mesh)
    bm.free()
    mesh.uv_layers[0].name = "UVMap"
    obj = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj["mat"], obj["bone"], obj["density"], obj["smooth"] = material(mat), STATE["bone"], STATE["density"], smooth
    obj["layer"], obj["zone"] = STATE["layer"], STATE["zone"]
    obj["own"], obj["grain"] = unrolled, STATE["grain_scale"]
    PARTS.append(obj)
    return obj


# --- shapes -------------------------------------------------------------------


def box(size, mat, tint=(1, 1, 1), place=None, bevel=0.004, segments=2, grain=None, **kw):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    width = min(bevel, min(size) * 0.49)
    if width > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=width, segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True)
    grain = grain or "xyz"[max(range(3), key=lambda k: size[k])]
    return emit(bm, mat, tint, place, grain, **kw)


def cushion(size, mat, tint=(1, 1, 1), place=None, puff=0.35, cuts=5, grain="x", **kw):
    """An upholstered block: a box with bulging sides."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        c = np.array(v.co) * 2
        n = np.sum(np.abs(c) ** 5) ** (1 / 5)
        round_ = c / max(n, 1e-6) * np.max(np.abs(c))
        bulge = np.array([1 + puff * 0.18 * (1 - c[(k + 1) % 3] ** 2) * (1 - c[(k + 2) % 3] ** 2) for k in range(3)])
        v.co = Vector(round_ / 2 * bulge * np.array(size))
    return emit(bm, mat, tint, place, grain, smooth=80, **kw)


def lathe(profile, mat, tint=(1, 1, 1), place=None, sides=40, arc=TAU, squash=(1, 1), wave=None, **kw):
    """Turns a profile of (radius, height) points around the y axis."""
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    full = arc >= TAU - 1e-6
    columns = sides if full else sides + 1
    length = [0.0]
    for a, b in zip(profile, profile[1:]):
        length.append(length[-1] + math.dist(a, b))
    rings = []
    for r, y in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, y, 0))])
            continue
        ring = []
        for k in range(columns):
            t = k / sides * arc
            q = r * (wave(t, y) if wave else 1)
            ring.append(bm.verts.new((q * math.sin(t) * squash[0], y, q * math.cos(t) * squash[1])))
        rings.append(ring)
    scale = STATE["grain_scale"]
    width = max(r for r, _ in profile) * arc
    for i in range(len(rings) - 1):
        low, high = rings[i], rings[i + 1]
        for k in range(sides):
            k2 = (k + 1) % columns
            corners = [(low, k, i), (low, k2, i), (high, k2, i + 1), (high, k, i + 1)]
            seen, verts, uvs = set(), [], []
            for (ring, j, row), along in zip(corners, (k, k + 1, k + 1, k)):
                v = ring[0] if len(ring) == 1 else ring[j]
                if v in seen:
                    continue
                seen.add(v)
                verts.append(v)
                uvs.append((along / sides * width * scale, length[row] * scale))
            if len(verts) < 3:
                continue
            face = bm.faces.new(verts)
            for loop, value in zip(face.loops, uvs):
                loop[layer].uv = value
    return emit(bm, mat, tint, place, uv="keep", unrolled=True, **{"smooth": 50, "closed": full, **kw})


def cylinder(radius, height, mat, tint=(1, 1, 1), place=None, top=None, sides=32, bevel=0.003, **kw):
    """Stands on its base at y = 0."""
    top = radius if top is None else top
    b = min(bevel, height * 0.4, radius * 0.4, max(top, 1e-6) * 0.4 if top > 0 else bevel)
    profile = [(0, 0), (radius - b, 0), (radius, b), (top, height - b), (max(top - b, 0), height), (0, height)]
    return lathe(profile, mat, tint, place, sides, **kw)


def ball(radius, mat, tint=(1, 1, 1), place=None, sides=28, squash=1.0, **kw):
    rows = max(6, sides // 2)
    profile = [(radius * math.sin(math.pi * k / rows) if 0 < k < rows else 0, -radius * squash * math.cos(math.pi * k / rows)) for k in range(rows + 1)]
    return lathe(profile, mat, tint, place, sides, smooth=90, **kw)


def ring(radius, thickness, mat, tint=(1, 1, 1), place=None, sides=40, tube_sides=12, **kw):
    points = [(radius * math.sin(TAU * k / sides), 0, radius * math.cos(TAU * k / sides)) for k in range(sides)]
    return tube(points, thickness, mat, tint, place, tube_sides, closed_path=True, **kw)


def bezier(points, steps=12):
    """A smooth line through the points (Catmull-Rom)."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    line = []
    for i in range(1, len(p) - 2):
        for k in range(steps):
            t = k / steps
            a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
            line.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return [tuple(v) for v in line] + [tuple(p[-2])]


def tube(points, radius, mat, tint=(1, 1, 1), place=None, sides=12, closed_path=False, flat=1.0, caps=True, **kw):
    """A round (or flattened) bar along a path. `radius` may be a function of 0..1 along it."""
    path = [Vector(p) for p in points]
    n = len(path)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    tangents = []
    for i in range(n):
        a = path[(i - 1) % n] if closed_path or i > 0 else path[i]
        b = path[(i + 1) % n] if closed_path or i < n - 1 else path[i]
        tangents.append((b - a).normalized())
    normal = tangents[0].orthogonal().normalized()
    if abs(tangents[0].y) < 0.95:
        normal = (Vector((0, 1, 0)) - tangents[0] * tangents[0].y).normalized()
    rings, length = [], [0.0]
    for i in range(n):
        if i:
            length.append(length[-1] + (path[i] - path[i - 1]).length)
            normal = (normal - tangents[i] * normal.dot(tangents[i])).normalized()
        side = tangents[i].cross(normal)
        r = radius(i / (n - 1)) if callable(radius) else radius
        rings.append([bm.verts.new(path[i] + (normal * math.cos(TAU * k / sides) * flat + side * math.sin(TAU * k / sides)) * r) for k in range(sides)])
    r0 = radius(0.5) if callable(radius) else radius
    scale = STATE["grain_scale"]
    count = n if closed_path else n - 1
    for i in range(count):
        for k in range(sides):
            a, b = rings[i], rings[(i + 1) % n]
            face = bm.faces.new([a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]])
            u0, u1 = length[i], length[i + 1] if i + 1 < n else length[i] + (path[0] - path[i]).length
            v0, v1 = TAU * r0 * k / sides, TAU * r0 * (k + 1) / sides
            for loop, value in zip(face.loops, ((u0, v0), (u0, v1), (u1, v1), (u1, v0))):
                loop[layer].uv = (value[0] * scale, value[1] * scale)
    if caps and not closed_path:
        for r in (rings[0], rings[-1]):
            face = bm.faces.new(r)
            for loop in face.loops:
                loop[layer].uv = (loop.vert.co.x * scale, loop.vert.co.y * scale)
    return emit(bm, mat, tint, place, uv="keep", unrolled=True, **{"smooth": 60, **kw})


def sheet(surface, nu, nv, mat, tint=(1, 1, 1), place=None, size=(1, 1), thickness=0.0, wrap_u=False, **kw):
    """A grid bent by `surface(u, v) -> (x, y, z)` with u, v in 0..1. Seen from the side where u x v points."""
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    columns = nu if wrap_u else nu + 1
    grid = [[bm.verts.new(surface(i / nu, j / nv)) for i in range(columns)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            i2 = (i + 1) % columns
            face = bm.faces.new([grid[j][i], grid[j][i2], grid[j + 1][i2], grid[j + 1][i]])
            for loop, (a, b) in zip(face.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[layer].uv = (a / nu * size[0], b / nv * size[1])
    if thickness:
        bm.normal_update()
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thickness)
    return emit(bm, mat, tint, place, uv="keep", closed=bool(thickness), unrolled=not thickness, **{"smooth": 60, **kw})


def prism(outline, depth, mat, tint=(1, 1, 1), place=None, holes=(), bevel=0.0, **kw):
    """A flat board cut from an outline in x/y (with holes), `depth` thick along z, centred on z = 0."""
    loops = [list(outline)] + [list(h) for h in holes]
    flat = [p for loop in loops for p in loop]
    triangles = tessellate_polygon([[Vector((x, y, 0)) for x, y in loop] for loop in loops])
    bm = bmesh.new()
    front = [bm.verts.new((x, y, depth / 2)) for x, y in flat]
    back = [bm.verts.new((x, y, -depth / 2)) for x, y in flat]
    for a, b, c in triangles:
        for verts in ((front[a], front[b], front[c]), (back[c], back[b], back[a])):
            try:
                bm.faces.new(verts)
            except ValueError:
                pass
    start = 0
    for loop in loops:
        n = len(loop)
        for k in range(n):
            a, b = start + k, start + (k + 1) % n
            bm.faces.new((front[a], front[b], back[b], back[a]))
        start += n
    bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts[:], edges=bm.edges[:])
    if bevel:
        bm.normal_update()
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        rim = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 0.9 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
        bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    return emit(bm, mat, tint, place, **{"grain": "y", **kw})


def moulding(profile, path, mat, tint=(1, 1, 1), closed_path=False, **kw):
    """Sweeps a profile of (out, up) points along a floor-plan path of (x, z) points with mitred corners.

    `out` points to the left of the walking direction.
    """
    pts = [Vector((x, z)) for x, z in path]
    n = len(pts)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    rings, along = [], [0.0]
    for i in range(n):
        if i:
            along.append(along[-1] + (pts[i] - pts[i - 1]).length)
        dirs = []
        if closed_path or i > 0:
            dirs.append((pts[i] - pts[(i - 1) % n]).normalized())
        if closed_path or i < n - 1:
            dirs.append((pts[(i + 1) % n] - pts[i]).normalized())
        outs = [Vector((d.y, -d.x)) for d in dirs]
        out = sum(outs, Vector((0, 0))).normalized()
        out = out / max(out.dot(outs[0]), 0.2)
        rings.append([bm.verts.new((pts[i].x + out.x * a, b, pts[i].y + out.y * a)) for a, b in profile])
    around = [0.0]
    for a, b in zip(profile, profile[1:]):
        around.append(around[-1] + math.dist(a, b))
    for i in range(n if closed_path else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        u0, u1 = along[i], along[i + 1] if i + 1 < n else along[i] + (pts[0] - pts[i]).length
        for k in range(len(profile) - 1):
            face = bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
            for loop, value in zip(face.loops, ((u0, around[k]), (u0, around[k + 1]), (u1, around[k + 1]), (u1, around[k]))):
                loop[layer].uv = value
    if not closed_path:
        for r in (rings[0], rings[-1]):
            if len(r) > 2:
                face = bm.faces.new(r)
                for loop in face.loops:
                    loop[layer].uv = (loop.vert.co.x + loop.vert.co.z, loop.vert.co.y)
    return emit(bm, mat, tint, uv="keep", **{"closed": False, **kw})


def polygon(points, mat, tint=(1, 1, 1), uvs=None, place=None, **kw):
    """One flat face; counter-clockwise seen from its visible side."""
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in points]
    face = bm.faces.new(verts)
    if uvs is not None:
        layer = bm.loops.layers.uv.verify()
        for loop, value in zip(face.loops, uvs):
            loop[layer].uv = value
    return emit(bm, mat, tint, place, uv="keep" if uvs is not None else "box", closed=False, **kw)


def loaded(path, mat, tint=(1, 1, 1), place=None, **kw):
    """A mesh saved by cloth.py."""
    data = np.load(path)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    verts = [bm.verts.new(v) for v in data["verts"]]
    for quad, uv in zip(data["faces"], data["uvs"]):
        face = bm.faces.new([verts[i] for i in quad])
        for loop, value in zip(face.loops, uv):
            loop[layer].uv = value
    return emit(bm, mat, tint, place, uv="keep", unrolled=True, **{"smooth": 75, **kw})
