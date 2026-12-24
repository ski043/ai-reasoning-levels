"""A small carpentry and metalwork kit on top of Blender.

Units are metres, z is up, +x is east, +y is north. Every mesh gets
  * UVMap - surface coordinates in metres, wood grain along u,
  * Col   - a tint per corner, so no two boards look alike.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

RNG = random.Random(1911)
TAU = math.tau


def rad(deg):
    return deg * math.pi / 180


def polar(r, deg, z=0.0):
    return Vector((r * math.cos(rad(deg)), r * math.sin(rad(deg)), z))


# ---------------------------------------------------------------- materials

#: name -> average colour, used while baking for the light that bounces off it
PALETTE = {}


def material(name, colour):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    PALETTE[name] = colour
    m.diffuse_color = (*colour, 1)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*colour, 1)
    bsdf.inputs["Roughness"].default_value = 0.7
    return m


# ---------------------------------------------------------------- meshes


def link(obj, collection):
    coll = bpy.data.collections.get(collection)
    if coll is None:
        coll = bpy.data.collections.new(collection)
        bpy.context.scene.collection.children.link(coll)
    coll.objects.link(obj)
    return obj


STRIP = 1.7  # longest piece of a strip in the light map, metres


def raw(name, verts, faces, uvs, mat, smooth=True, tint=None, coll="static", crease=None, lit=None):
    """A mesh from arrays. `uvs` is one (u, v) per face corner, in order.

    `lit` gives coordinates for the light map, if the shape has natural ones: strips
    unroll far better than any automatic unwrap. A jump in them starts a new island.
    """
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(int(i) for i in f) for f in faces])
    me.materials.append(mat)
    uv = me.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32).ravel())
    if lit is not None:
        me.uv_layers.new(name="LM").data.foreach_set("uv", np.asarray(lit, dtype=np.float32).ravel())
        me.attributes.new("kept", "INT", "FACE").data.foreach_set("value", [1] * len(me.polygons))
        me.uv_layers.active = me.uv_layers["UVMap"]
    set_tint(me, tint if tint is not None else (1, 1, 1))
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    if crease is not None:
        mark_sharp(me, crease)
    me.update()
    return link(bpy.data.objects.new(name, me), coll)


def set_tint(me, tint):
    attr = me.color_attributes.get("Col") or me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    n = len(me.loops)
    tint = np.asarray(tint, dtype=np.float32)
    rgba = np.ones((n, 4), dtype=np.float32)
    rgba[:, :3] = tint
    attr.data.foreach_set("color", rgba.ravel())


def mark_sharp(me, degrees):
    bm = bmesh.new()
    bm.from_mesh(me)
    limit = rad(degrees)
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) != 2 or e.calc_face_angle(0) > limit)
    bm.to_mesh(me)
    bm.free()


def apply_modifiers(obj):
    deps = bpy.context.evaluated_depsgraph_get()
    deps.update()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
    obj.modifiers.clear()
    old = obj.data
    obj.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def bake_transform(obj):
    obj.data.transform(obj.matrix_basis)
    if obj.matrix_basis.determinant() < 0:
        obj.data.flip_normals()
    obj.matrix_basis = Matrix()
    return obj


def place(obj, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), apply=True):
    """Rotations in degrees, applied x, then y, then z."""
    r = Matrix.Rotation(rad(rot[2]), 4, "Z") @ Matrix.Rotation(rad(rot[1]), 4, "Y") @ Matrix.Rotation(rad(rot[0]), 4, "X")
    s = Matrix.Diagonal((*((scale,) * 3 if np.isscalar(scale) else scale), 1))
    m = Matrix.Translation(Vector(loc)) @ r @ s
    if apply:
        obj.matrix_basis = m @ obj.matrix_basis
        bake_transform(obj)
    else:
        obj.matrix_basis = m @ obj.matrix_basis
    return obj


def join(name, objs, coll="static"):
    objs = [o for o in objs if o is not None]
    base = objs[0]
    with bpy.context.temp_override(active_object=base, object=base, selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.join()
    base.name = name
    base.data.name = name
    return base


def copy(obj, name=None):
    c = obj.copy()
    c.data = obj.data.copy()
    c.name = name or obj.name
    obj.users_collection[0].objects.link(c)
    return c


def box_uv(obj, grain=0, offset=None):
    """Projects every face along its dominant axis, grain direction along u."""
    me = obj.data
    n = len(me.loops)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    vi = np.empty(n, np.int32)
    me.loops.foreach_get("vertex_index", vi)
    normals = np.empty(len(me.polygons) * 3, np.float32)
    me.polygons.foreach_get("normal", normals)
    counts = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", counts)
    axis = np.repeat(np.abs(normals.reshape(-1, 3)).argmax(1), counts)
    p = co[vi]
    offset = offset if offset is not None else (RNG.random() * 7, RNG.random() * 7)
    uv = np.empty((n, 2), np.float32)
    for a in range(3):
        rest = [i for i in range(3) if i != a]
        if grain in rest:
            rest = [grain] + [i for i in rest if i != grain]
        pick = axis == a
        uv[pick] = p[pick][:, rest]
    uv += np.asarray(offset, np.float32)
    layer = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", uv.ravel())


def finish(obj, bevel=0.0, seg=2, grain=0, tint=None, angle=30, uv=True, subsurf=0):
    """Rounds the edges, shades them as rounded, and lays the grain."""
    me = obj.data
    if subsurf:
        mod = obj.modifiers.new("s", "SUBSURF")
        mod.levels = mod.render_levels = subsurf
    if bevel:
        mod = obj.modifiers.new("b", "BEVEL")
        mod.width = bevel
        mod.segments = seg
        mod.limit_method = "ANGLE"
        mod.angle_limit = rad(angle)
        mod.harden_normals = True
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if obj.modifiers:
        apply_modifiers(obj)
    if uv:
        box_uv(obj, grain)
    set_tint(obj.data, tint if tint is not None else shade())
    return obj


def shade(spread=0.10):
    s = 1 - RNG.random() * spread
    return (s, s * (1 - RNG.random() * 0.03), s * (1 - RNG.random() * 0.05))


def box(name, size, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.004, seg=2, grain=None, tint=None, taper=None, coll="static"):
    """`size` is x, y, z. The grain follows the longest side unless told otherwise."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if taper and v.co.z < 0:
            v.co.x *= taper
            v.co.y *= taper
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    obj = link(bpy.data.objects.new(name, me), coll)
    grain = int(np.argmax(size)) if grain is None else grain
    finish(obj, min(bevel, min(size) * 0.45), seg, grain, tint)
    return place(obj, loc, rot)


def lathe(name, profile, mat, segs=48, start=0.0, sweep=360.0, crease=35, tint=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), coll="static", ripple=None):
    """Turns a list of (radius, height) around z. Outward faces when the profile runs upwards."""
    full = abs(sweep - 360) < 1e-6
    cols = segs if full else segs + 1
    ang = [rad(start + sweep * i / segs) for i in range(segs + 1)]
    pr = [(max(r, 0.0), z) for r, z in profile]
    length = [0.0]
    for (r0, z0), (r1, z1) in zip(pr, pr[1:]):
        length.append(length[-1] + math.hypot(r1 - r0, z1 - z0))
    mean_r = max(sum(r for r, _ in pr) / len(pr), 0.01)
    verts, index = [], []
    for j, (r, z) in enumerate(pr):
        if r < 1e-6:
            index.append([len(verts)] * (cols + 1))
            verts.append((0, 0, z))
            continue
        row = []
        for i in range(cols):
            k = ripple(ang[i], j / (len(pr) - 1)) if ripple else 1.0
            row.append(len(verts))
            verts.append((r * k * math.cos(ang[i]), r * k * math.sin(ang[i]), z))
        row.append(row[0] if full else row[-1])
        index.append(row)
    faces, uvs, lit = [], [], []
    sectors = max(1, min(segs, math.ceil(abs(rad(sweep)) * mean_r / STRIP)))
    for j in range(len(pr) - 1):
        for i in range(segs):
            i1 = (i + 1) % cols if full else i + 1
            jump = i * sectors // segs * 40.0
            a, b, c, d = index[j][i], index[j][i1], index[j + 1][i1], index[j + 1][i]
            quad = [(a, i, j), (b, i + 1, j), (c, i + 1, j + 1), (d, i, j + 1)]
            seen, face = set(), []
            for v, ui, vj in quad:
                if v not in seen:
                    seen.add(v)
                    face.append((v, ui, vj))
            if len(face) < 3:
                continue
            faces.append([f[0] for f in face])
            uvs += [(ang[f[1]] * mean_r, length[f[2]]) for f in face]
            lit += [(ang[f[1]] * mean_r + jump, length[f[2]]) for f in face]
    obj = raw(name, verts, faces, uvs, mat, tint=tint, coll=coll, crease=crease, lit=lit)
    return place(obj, loc, rot, scale)


def rounded(points, radius=0.004, steps=3):
    """Rounds the corners of a (r, z) profile, so a lathe catches the light along its edges."""
    out = [points[0]]
    for a, b, c in zip(points, points[1:], points[2:]):
        a, b, c = Vector(a), Vector(b), Vector(c)
        ba, bc = a - b, c - b
        r = min(radius, ba.length * 0.45, bc.length * 0.45)
        if r < 1e-5 or ba.angle(bc) > rad(170):
            out.append(tuple(b))
            continue
        p, q = b + ba.normalized() * r, b + bc.normalized() * r
        for i in range(steps + 1):
            t = i / steps
            out.append(tuple(p * (1 - t) ** 2 + b * 2 * t * (1 - t) + q * t**2))
    out.append(points[-1])
    return out


def circle(r, n=10, squash=1.0):
    return [(r * math.cos(TAU * i / n), r * squash * math.sin(TAU * i / n)) for i in range(n)]


def sweep(name, path, section, mat, up=None, closed=False, caps=True, radius=None, tint=None, coll="static", crease=40, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Drags a (side, up) section along a path.

    `up` is a vector, or a function of the point, or None for a frame that does not twist.
    `radius` scales the section along the way: a function of 0..1.
    """
    p = [Vector(q) for q in path]
    n = len(p)
    tangents = []
    for i in range(n):
        a = p[(i - 1) % n] if closed or i > 0 else p[i]
        b = p[(i + 1) % n] if closed or i < n - 1 else p[i]
        tangents.append((b - a).normalized())
    frames = []
    ref = None
    for i in range(n):
        t = tangents[i]
        if up is None:
            if ref is None:
                ref = t.orthogonal().normalized()
            ref = (ref - t * ref.dot(t)).normalized()
            u = ref
        else:
            u = Vector(up(p[i]) if callable(up) else up)
            u = (u - t * u.dot(t)).normalized()
        frames.append((t.cross(u).normalized(), u))
    m = len(section)
    dist = [0.0]
    for a, b in zip(p, p[1:] + ([p[0]] if closed else [])):
        dist.append(dist[-1] + (b - a).length)
    around = [0.0]
    for a, b in zip(section, section[1:] + section[:1]):
        around.append(around[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    verts = []
    for i in range(n):
        s, u = frames[i]
        k = radius(i / max(n - 1, 1)) if radius else 1.0
        verts += [p[i] + s * (x * k) + u * (y * k) for x, y in section]
    faces, uvs, lit = [], [], []
    for i in range(n if closed else n - 1):
        i1 = (i + 1) % n
        jump = int(dist[i] / STRIP) * 40.0
        for j in range(m):
            j1 = (j + 1) % m
            faces.append((i * m + j, i * m + j1, i1 * m + j1, i1 * m + j))
            uvs += [(dist[i], around[j]), (dist[i], around[j + 1]), (dist[i + 1], around[j + 1]), (dist[i + 1], around[j])]
            lit += [(u + jump, v) for u, v in uvs[-4:]]
    if caps and not closed:
        faces.append(tuple(reversed(range(m))))
        uvs += [section[j] for j in reversed(range(m))]
        lit += [(x - 9, y) for x, y in uvs[-m:]]
        faces.append(tuple((n - 1) * m + j for j in range(m)))
        uvs += list(section)
        lit += [(x - 18, y) for x, y in uvs[-m:]]
    obj = raw(name, verts, faces, uvs, mat, tint=tint, coll=coll, crease=crease, lit=lit)
    fix_winding(obj)
    return place(obj, loc, rot)


def fix_winding(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def tube(name, path, r, mat, sides=10, **kw):
    return sweep(name, path, circle(r, sides), mat, **kw)


def arc(r, a0, a1, z, n=24):
    return [polar(r, a0 + (a1 - a0) * i / n, z) for i in range(n + 1)]


def curve(points, n=12):
    """A Catmull-Rom curve through the points."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for k in range(n):
            t = k / n
            a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    out.append(p[-2])
    return out


def ball(name, r, mat, loc=(0, 0, 0), segs=24, squash=1.0, **kw):
    prof = [(r * math.sin(math.pi * i / (segs // 2)), -r * squash * math.cos(math.pi * i / (segs // 2))) for i in range(segs // 2 + 1)]
    return lathe(name, prof, mat, segs, loc=loc, crease=None, **kw)


def ring_slab(name, r0, r1, z0, z1, a0, a1, mat, bevel=0.006, segs=None, tint=None, coll="static"):
    """A slab that follows the round wall: a curved shelf, table top or bench."""
    segs = segs or max(4, int(abs(a1 - a0) / 3))
    section = rounded_rect(r0, r1, z0, z1, bevel)
    m = len(section)
    verts, faces, uvs = [], [], []
    for i in range(segs + 1):
        a = rad(a0 + (a1 - a0) * i / segs)
        verts += [(r * math.cos(a), r * math.sin(a), z) for r, z in section]
    mid = (r0 + r1) / 2
    round_ = [0.0]
    for a, b in zip(section, section[1:] + section[:1]):
        round_.append(round_[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    ou, ov = RNG.random() * 5, RNG.random() * 5
    lit = []
    for i in range(segs):
        jump = int(i * abs(rad(a1 - a0)) * mid / segs / STRIP) * 40.0
        u0, u1 = rad(a0 + (a1 - a0) * i / segs) * mid + ou, rad(a0 + (a1 - a0) * (i + 1) / segs) * mid + ou
        for j in range(m):
            j1 = (j + 1) % m
            faces.append((i * m + j, (i + 1) * m + j, (i + 1) * m + j1, i * m + j1))
            uvs += [(u0, round_[j] + ov), (u1, round_[j] + ov), (u1, round_[j + 1] + ov), (u0, round_[j + 1] + ov)]
            lit += [(u + jump, v) for u, v in uvs[-4:]]
    faces.append(tuple(range(m)))
    uvs += [(z + ou, r + ov) for r, z in section]
    lit += [(z - 9, r) for r, z in section]
    faces.append(tuple(segs * m + j for j in reversed(range(m))))
    uvs += [(z + ou, r + ov) for r, z in reversed(section)]
    lit += [(z - 18, r) for r, z in reversed(section)]
    obj = raw(name, verts, faces, uvs, mat, tint=tint if tint is not None else shade(), coll=coll, crease=35, lit=lit)
    fix_winding(obj)
    return obj


def rounded_rect(x0, x1, y0, y1, r=0.005, steps=2):
    r = min(r, (x1 - x0) * 0.45, (y1 - y0) * 0.45)
    out = []
    for cx, cy, a in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        for i in range(steps + 1):
            t = rad(a + 90 * i / steps)
            out.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return out


def picture(name, w, h, mat, rect, loc=(0, 0, 0), rot=(0, 0, 0), coll="static", bend=None, n=1):
    """A flat (or bent) sheet lying in xy that shows the part `rect` = (u0, v0, u1, v1) of its texture."""
    u0, v0, u1, v1 = rect
    verts, faces, uvs = [], [], []
    for i in range(n + 1):
        x = (i / n - 0.5) * w
        z = bend(i / n) if bend else 0
        verts += [(x, -h / 2, z), (x, h / 2, z)]
    for i in range(n):
        a = i * 2
        faces.append((a, a + 2, a + 3, a + 1))
        ua, ub = u0 + (u1 - u0) * i / n, u0 + (u1 - u0) * (i + 1) / n
        uvs += [(ua, v0), (ub, v0), (ub, v1), (ua, v1)]
    lit = [(verts[k][0], verts[k][1]) for f in faces for k in f]
    return place(raw(name, verts, faces, uvs, mat, coll=coll, lit=lit), loc, rot)
