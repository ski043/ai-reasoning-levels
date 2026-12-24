"""Small modelling toolkit shared by the room and the sea floor."""
import math, os, random
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, ".work"); os.makedirs(WORK, exist_ok=True)
OUT = os.path.join(ROOT, "public", "room")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hexcol(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (1.0,)


MATS = {}


def material(name, color="#cccccc"):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes.get("Principled BSDF")
        b.inputs["Base Color"].default_value = hexcol(MATS.get(name, color))
        b.inputs["Roughness"].default_value = 0.7
        m.diffuse_color = hexcol(MATS.get(name, color))
    return m


def obj(name, verts, faces, mat=None, group="furn", smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.validate()
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if mat:
        me.materials.append(material(mat))
    o["group"] = group
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return o


def select(*obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def apply_mods(o):
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    old = o.data
    o.modifiers.clear()
    o.data = me
    bpy.data.meshes.remove(old)
    return o


def recalc(o, inside=False):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if inside:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    return o


def sharp(o, deg=35):
    """Smooth shading that keeps hard corners hard."""
    select(o)
    o.data.set_sharp_from_angle(angle=math.radians(deg))
    return o


def bevel(o, width, segs=3, angle=30):
    m = o.modifiers.new("b", "BEVEL")
    m.width, m.segments = width, segs
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    return apply_mods(o)


def subdiv(o, n=2):
    m = o.modifiers.new("s", "SUBSURF")
    m.levels = m.render_levels = n
    return apply_mods(o)


def box(name, cx, cy, cz, sx, sy, sz, mat, r=0.0, segs=3, group="furn"):
    x, y, z = sx / 2, sy / 2, sz / 2
    v = [(cx + a * x, cy + b * y, cz + c * z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = recalc(obj(name, v, f, mat, group))
    if r:
        bevel(o, r, segs)
    return sharp(o)


def lathe(name, profile, mat, at=(0, 0, 0), segs=48, group="furn", deg=35):
    """Spin (radius, z) points around Z. Radius 0 closes the shape."""
    verts, faces, rings = [], [], []
    for r, z in profile:
        if r < 1e-6:
            rings.append([len(verts)])
            verts.append((at[0], at[1], at[2] + z))
        else:
            rings.append(list(range(len(verts), len(verts) + segs)))
            verts += [(at[0] + r * math.cos(2 * math.pi * i / segs), at[1] + r * math.sin(2 * math.pi * i / segs), at[2] + z) for i in range(segs)]
    for a, b in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                faces.append((a[0], b[j], b[i]))
            elif len(b) == 1:
                faces.append((a[i], a[j], b[0]))
            else:
                faces.append((a[i], a[j], b[j], b[i]))
    return sharp(recalc(obj(name, verts, faces, mat, group)), deg)


def smooth_path(pts, k=6):
    """Catmull-Rom through the points."""
    p = [Vector(q) for q in pts]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1:i + 3]
        for j in range(k):
            t = j / k
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [p[-2]]


def tube(name, pts, radius, mat, segs=10, group="furn", closed=False, caps=True):
    pts = [Vector(p) for p in pts]
    n = len(pts)
    rad = radius if hasattr(radius, "__len__") else [radius] * n
    verts, faces = [], []
    prev = None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i > 0 else pts[i]
        b = pts[(i + 1) % n] if closed or i < n - 1 else pts[i]
        t = (b - a).normalized()
        if prev is None:
            u = t.orthogonal().normalized()
        else:
            u = (prev - t * prev.dot(t)).normalized()
        prev = u
        w = t.cross(u)
        for k in range(segs):
            ang = 2 * math.pi * k / segs
            verts.append(p + (u * math.cos(ang) + w * math.sin(ang)) * rad[i])
    rng = range(n) if closed else range(n - 1)
    shift = 0
    if closed:  # line up the seam
        first = verts[0]
        shift = min(range(segs), key=lambda k: (verts[(n - 1) * segs + k] - first).length)
    for i in rng:
        j = (i + 1) % n
        s = shift if closed and j == 0 else 0
        for k in range(segs):
            l = (k + 1) % segs
            faces.append((i * segs + (k + s) % segs, i * segs + (l + s) % segs, j * segs + l, j * segs + k))
    if caps and not closed:
        faces.append(tuple(range(segs))[::-1])
        faces.append(tuple(range((n - 1) * segs, n * segs)))
    return sharp(recalc(obj(name, verts, faces, mat, group)), 50)


def grid(name, nu, nv, fn, mat, group="furn", wrap_u=False):
    """fn(u, v) -> point, for u and v in 0..1."""
    verts = [fn(i / (nu - 1 if not wrap_u else nu), j / (nv - 1)) for j in range(nv) for i in range(nu)]
    faces = []
    for j in range(nv - 1):
        for i in range(nu if wrap_u else nu - 1):
            k = (i + 1) % nu
            faces.append((j * nu + i, j * nu + k, (j + 1) * nu + k, (j + 1) * nu + i))
    return obj(name, verts, faces, mat, group)


def move(o, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    from mathutils import Euler
    s = scale if hasattr(scale, "__len__") else (scale,) * 3
    m = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*s, 1))
    o.data.transform(m)
    o.data.update()
    return o


def gpu(samples):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    s.cycles.device = "GPU"
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = False
    return s
