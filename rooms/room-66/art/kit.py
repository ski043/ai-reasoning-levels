"""Small modelling kit on top of bpy: parts are made in metres, x right, y north, z up."""
import json
import math
import os
from contextlib import contextmanager

import bpy  # must come before bmesh and mathutils
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "../public/room")
RNG = np.random.default_rng(7)

# name: texture, metres per tile, colour (linear), roughness, metalness, normal strength
MATS = {
    "floor": ("floor", 1.6, (1.0, 1.0, 1.0), 1.0, 0, 1.0),
    "paper": ("paper", 1.15, (1.35, 1.35, 1.35), 1.0, 0, 0),
    "panel": ("soft", 1.0, (0.055, 0.115, 0.098), 0.45, 0, 0.3),
    "trim": ("soft", 1.0, (0.80, 0.70, 0.54), 0.42, 0, 0.3),
    "ceiling": ("boards", 1.0, (0.62, 0.40, 0.23), 0.6, 0, 1.0),
    "beam": ("wood", 1.0, (0.34, 0.19, 0.10), 0.6, 0, 1.0),
    "walnut": ("wood", 0.8, (0.26, 0.125, 0.062), 0.38, 0, 0.6),
    "oak": ("wood", 0.8, (0.62, 0.38, 0.20), 0.45, 0, 0.6),
    "deck": ("boards", 1.0, (0.42, 0.31, 0.23), 0.8, 0, 1.0),
    "siding": ("boards", 1.0, (0.36, 0.17, 0.10), 0.75, 0, 1.0),
    "stone": ("stone", 1.7, (1.0, 1.0, 1.0), 0.9, 0, 1.2),
    "slab": ("soft", 1.0, (0.20, 0.20, 0.21), 0.35, 0, 0.4),
    "linen": ("linen", 0.5, (0.90, 0.85, 0.76), 0.95, 0, 0.6),
    "redknit": ("knit", 0.45, (0.52, 0.050, 0.045), 0.95, 0, 1.0),
    "mustard": ("soft", 0.4, (0.66, 0.36, 0.060), 0.85, 0, 0.8),
    "velvet": ("soft", 0.4, (0.045, 0.17, 0.155), 0.8, 0, 0.8),
    "rust": ("soft", 0.4, (0.45, 0.13, 0.050), 0.85, 0, 0.8),
    "leather": ("soft", 0.5, (0.20, 0.070, 0.030), 0.42, 0, 0.8),
    "rug": ("rug", 0, (1.0, 1.0, 1.0), 0.95, 0, 0),
    "painting": ("painting", 0, (1.0, 1.0, 1.0), 0.6, 0, 0),
    "snow": ("snow", 3.0, (0.95, 0.97, 1.0), 0.9, 0, 1.0),
    "pageL": (None, 1, (0.86, 0.79, 0.64), 0.9, 0, 0),
    "paperwhite": (None, 1, (0.85, 0.79, 0.66), 0.9, 0, 0),
    "brass": (None, 1, (0.83, 0.57, 0.24), 0.24, 1, 0),
    "gold": (None, 1, (0.95, 0.66, 0.27), 0.16, 1, 0),
    "silver": (None, 1, (0.80, 0.81, 0.83), 0.18, 1, 0),
    "iron": (None, 1, (0.030, 0.030, 0.034), 0.55, 0.3, 0),
    "black": (None, 1, (0.012, 0.012, 0.014), 0.25, 0, 0),
    "red": (None, 1, (0.62, 0.012, 0.010), 0.22, 0, 0),
    "redpaint": (None, 1, (0.36, 0.030, 0.026), 0.4, 0, 0),
    "bluepaint": (None, 1, (0.06, 0.12, 0.22), 0.4, 0, 0),
    "greenpaint": (None, 1, (0.05, 0.13, 0.08), 0.4, 0, 0),
    "ochre": (None, 1, (0.50, 0.28, 0.07), 0.5, 0, 0),
    "china": (None, 1, (0.88, 0.86, 0.82), 0.18, 0, 0),
    "greycat": (None, 1, (0.16, 0.17, 0.20), 0.25, 0, 0),
    "bottle": (None, 1, (0.010, 0.040, 0.016), 0.1, 0, 0),
    "pinkballoon": (None, 1, (0.80, 0.33, 0.27), 0.15, 0, 0),
    "creamballoon": (None, 1, (0.88, 0.80, 0.66), 0.15, 0, 0),
    "goldballoon": (None, 1, (0.90, 0.60, 0.22), 0.14, 1, 0),
    "fir": (None, 1, (0.050, 0.120, 0.055), 0.85, 0, 0),
    "bark": (None, 1, (0.10, 0.055, 0.032), 0.95, 0, 0),
    "ember": (None, 1, (0.02, 0.015, 0.012), 0.95, 0, 0),
    "ice": (None, 1, (0.60, 0.75, 0.88), 0.08, 0, 0),
    "glass": (None, 1, (1, 1, 1), 0.02, 0, 0),
    "champagne": (None, 1, (0.95, 0.66, 0.25), 0.05, 0, 0),
    "bulb": (None, 1, (1.0, 0.62, 0.26), 0.4, 0, 0),
    "lampbulb": (None, 1, (1.0, 0.80, 0.52), 0.4, 0, 0),
    "shade": ("linen", 0.3, (0.90, 0.74, 0.50), 0.95, 0, 0.4),
    "flame": (None, 1, (1.0, 0.7, 0.3), 0.4, 0, 0),
    # village
    "ground": ("snow", 9.0, (0.95, 0.97, 1.0), 0.95, 0, 1.0),
    "roofsnow": ("snow", 4.0, (0.95, 0.97, 1.0), 0.95, 0, 0.6),
    "wallred": ("boards", 2.0, (0.36, 0.085, 0.055), 0.8, 0, 0.7),
    "wallbrown": ("boards", 2.0, (0.33, 0.19, 0.11), 0.8, 0, 0.7),
    "wallcream": ("soft", 2.0, (0.72, 0.60, 0.43), 0.9, 0, 0.5),
    "wallgreen": ("boards", 2.0, (0.13, 0.22, 0.17), 0.8, 0, 0.7),
    "wallblue": ("boards", 2.0, (0.15, 0.22, 0.32), 0.8, 0, 0.7),
    "timber": ("wood", 2.0, (0.13, 0.070, 0.040), 0.8, 0, 0.6),
    "window": (None, 1, (1.0, 0.58, 0.22), 0.4, 0, 0),
    "pine": (None, 1, (0.040, 0.100, 0.065), 0.9, 0, 0),
    "pond": (None, 1, (0.30, 0.42, 0.52), 0.12, 0, 0),
    "skin": (None, 1, (0.70, 0.42, 0.28), 0.6, 0, 0),
    "lampglow": (None, 1, (1.0, 0.68, 0.34), 0.4, 0, 0),
    "treelight": (None, 1, (1.0, 0.5, 0.2), 0.4, 0, 0),
}
EMISSIVE = {"bulb": 6, "flame": 8, "window": 3.0, "lampglow": 6, "treelight": 6}

_parts = []
_group = ["static"]
_random = {}


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    tex, _, col, rough, metal, _ = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*[min(c, 1) for c in col], 1)
    b.inputs["Roughness"].default_value = min(rough, 1)
    b.inputs["Metallic"].default_value = metal
    if tex:
        im = nt.nodes.new("ShaderNodeTexImage")
        im.image = bpy.data.images.load(f"{OUT}/tex/{tex}.webp", check_existing=True)
        uv = nt.nodes.new("ShaderNodeUVMap"); uv.uv_map = "UVMap"
        nt.links.new(uv.outputs[0], im.inputs[0])
        mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"
        mx.inputs[0].default_value = 1
        mx.inputs[7].default_value = (*col, 1)
        nt.links.new(im.outputs[0], mx.inputs[6])
        nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    if name in ("shade", "goldballoon", "gold"):
        b.inputs["Metallic"].default_value = 0
    if name == "shade":
        nt.nodes.remove(b)
        d = nt.nodes.new("ShaderNodeBsdfDiffuse"); t = nt.nodes.new("ShaderNodeBsdfTranslucent")
        a = nt.nodes.new("ShaderNodeMixShader"); a.inputs[0].default_value = 0.6
        for n in (d, t): n.inputs[0].default_value = (0.9, 0.72, 0.48, 1)
        nt.links.new(d.outputs[0], a.inputs[1]); nt.links.new(t.outputs[0], a.inputs[2])
        nt.links.new(a.outputs[0], nt.nodes["Material Output"].inputs[0])
    return m


@contextmanager
def group(name, at=(0, 0, 0), rot=0.0, pivot=None):
    """Everything made inside becomes one object that the app can move by name."""
    _group.append(name)
    start = len(_parts)
    yield
    _group.pop()
    m = Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z")
    for o in _parts[start:]:
        o.data.transform(m)
        if pivot is not None:
            o["pivot"] = tuple(m @ Vector(pivot))


def _finish(me, mat, loc, rot, grain, uv, smooth=True, angle=40):
    tex, tile = MATS[mat][:2]
    if uv is None:
        lay = me.uv_layers.new(name="UVMap")
        n = len(me.loops)
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
        vi = np.empty(n, int); me.loops.foreach_get("vertex_index", vi)
        fn = np.empty(len(me.polygons) * 3); me.polygons.foreach_get("normal", fn); fn = fn.reshape(-1, 3)
        tot = np.empty(len(me.polygons), int); me.polygons.foreach_get("loop_total", tot)
        ax = np.repeat(np.abs(fn).argmax(1), tot)
        p = co[vi]
        g = "xyz".index(grain) if grain else 0
        axes = np.array([[(a + 1) % 3, (a + 2) % 3] if g == a else [g, 3 - a - g] for a in range(3)])[ax]
        if grain is None:  # upright textures: v goes up on walls
            axes = np.array([[1, 2], [0, 2], [0, 1]])[ax]
        out = np.stack([p[np.arange(n), axes[:, 0]], p[np.arange(n), axes[:, 1]]], 1) / (tile or 1)
        if grain:
            out += RNG.random(2)
        lay.data.foreach_set("uv", out.ravel())
    me.transform(Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4())
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    if smooth:
        me.set_sharp_from_angle(angle=math.radians(angle))
    me.materials.append(material(mat))
    o = bpy.data.objects.new(_group[-1], me)
    o["grp"] = _group[-1]
    bpy.context.collection.objects.link(o)
    _parts.append(o)
    return o


def _bm(bm, mat, loc, rot, grain=None, smooth=True, angle=40):
    me = bpy.data.meshes.new(mat)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    return _finish(me, mat, loc, rot, grain, None, smooth, angle)


def box(mat, c, s, rot=(0, 0, 0), bevel=0.006, grain="auto", seg=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=s, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(s) * 0.45), segments=seg, affect="EDGES", profile=0.5)
    if grain == "auto":
        grain = "xyz"[int(np.argmax(s))] if MATS[mat][0] in ("wood", "boards") else None
    return _bm(bm, mat, c, rot, grain)


def cyl(mat, c, r, h, r2=None, seg=20, rot=(0, 0, 0), bevel=0.0, grain=None):
    """Upright by default, c is the centre."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if bevel:
        es = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
        bmesh.ops.bevel(bm, geom=es, offset=bevel, segments=2, affect="EDGES", profile=0.5)
    return _bm(bm, mat, c, rot, grain or ("z" if MATS[mat][0] == "wood" else None))


def lathe(mat, c, profile, seg=28, rot=(0, 0, 0), angle=50):
    vs, fs = [], []
    for r, z in profile:
        for i in range(seg):
            a = 2 * math.pi * i / seg
            vs.append((max(r, 1e-4) * math.cos(a), max(r, 1e-4) * math.sin(a), z))
    for j in range(len(profile) - 1):
        for i in range(seg):
            k = (i + 1) % seg
            fs.append((j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i))
    return mesh(mat, vs, fs, c, rot, angle=angle)


def mesh(mat, vs, fs, c=(0, 0, 0), rot=(0, 0, 0), smooth=True, angle=50, grain=None, uvs=None):
    me = bpy.data.meshes.new(mat)
    me.from_pydata([tuple(v) for v in vs], [], fs); me.update()
    if uvs is not None:
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", np.array([uvs[l.vertex_index] for l in me.loops], float).ravel())
    return _finish(me, mat, c, rot, grain, uvs, smooth, angle)


def sphere(mat, c, r, seg=20, rings=12, rot=(0, 0, 0)):
    r = (r, r, r) if isinstance(r, (int, float)) else r
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1)
    bmesh.ops.scale(bm, vec=r, verts=bm.verts)
    return _bm(bm, mat, c, rot, angle=180)


def tube(mat, pts, r, seg=8, closed=False):
    pts = [Vector(p) for p in pts]
    n = len(pts); vs, fs = [], []
    up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        a, b = pts[(i - 1) % n] if closed or i else p, pts[(i + 1) % n] if closed or i < n - 1 else p
        t = (b - a).normalized()
        s = t.cross(up)
        s = s.normalized() if s.length > 1e-3 else Vector((1, 0, 0))
        w = s.cross(t)
        rr = r[i] if isinstance(r, (list, tuple)) else r
        for k in range(seg):
            q = 2 * math.pi * k / seg
            vs.append(p + (s * math.cos(q) + w * math.sin(q)) * rr)
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        for k in range(seg):
            l = (k + 1) % seg
            fs.append((i * seg + k, i * seg + l, j * seg + l, j * seg + k))
    if not closed:
        fs += [tuple(range(seg))[::-1], tuple((n - 1) * seg + k for k in range(seg))]
    o = mesh(mat, vs, fs)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    return o


def cushion(mat, c, s, rot=(0, 0, 0), puff=0.5, seg=14, pinch=0.10):
    """A stuffed pillow: s is its full size, z the thickness."""
    vs, fs = [], []
    for side in (1, -1):
        for j in range(seg + 1):
            for i in range(seg + 1):
                u, v = math.sin((i / seg - 0.5) * math.pi), math.sin((j / seg - 0.5) * math.pi)
                h = ((1 - u ** 4) * (1 - v ** 4)) ** puff
                k = 1 - pinch * (u * u * (1 - v * v) + v * v * (1 - u * u)) * 0 - pinch * (1 - (u * v) ** 2) * max(abs(u), abs(v)) ** 6
                w = 0.05 * math.sin(7 * u + 3 * v) * math.sin(5 * v - 2 * u) * h
                vs.append((u * s[0] / 2 * k, v * s[1] / 2 * k, side * (h + w) * s[2] / 2))
        o = 0 if side == 1 else (seg + 1) ** 2
        for j in range(seg):
            for i in range(seg):
                a = o + j * (seg + 1) + i
                q = (a, a + 1, a + seg + 2, a + seg + 1)
                fs.append(q if side == 1 else q[::-1])
    o = mesh(mat, vs, fs, c, rot, angle=180)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data); bm.free()
    return o


def drape(mat, c, size, res, colliders, frames=45, thick=0.012, rot=0.0, stiff=6, uvscale=None, seedwave=0.012, subdiv=0):
    """Drops a real cloth onto the colliders and keeps the result."""
    nx, ny = int(size[0] / res), int(size[1] / res)
    bm = bmesh.new()
    vs = []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = (i / nx - 0.5) * size[0], (j / ny - 0.5) * size[1]
            vs.append(bm.verts.new((x, y, seedwave * (math.sin(x * 9 + y * 4) + math.sin(y * 11 - x * 5)))))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            bm.faces.new((vs[a], vs[a + 1], vs[a + nx + 2], vs[a + nx + 1]))
    o = _bm(bm, mat, c, (0, 0, rot), angle=180)
    cm = o.modifiers.new("c", "CLOTH")
    st = cm.settings
    st.quality = 8; st.mass = 0.35
    st.tension_stiffness = st.compression_stiffness = 25; st.shear_stiffness = 10; st.bending_stiffness = stiff
    cm.collision_settings.distance_min = 0.008
    cm.collision_settings.use_self_collision = False
    made = []
    for k in colliders:
        if not k.modifiers.get("col"):
            k.modifiers.new("col", "COLLISION"); k.collision.thickness_outer = 0.01; k.collision.cloth_friction = 40
            made.append(k)
    sc = bpy.context.scene
    cm.point_cache.frame_end = frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear(); o.data = me
    for k in made: k.modifiers.clear()
    s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = thick; s.offset = 0
    if subdiv:
        d = o.modifiers.new("d", "SUBSURF"); d.levels = subdiv
    apply(o)
    me = o.data
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    sc.frame_set(1)
    return o


def apply(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear(); o.data = me


def cut(o, cutters):
    """Boolean difference; cutters are consumed."""
    for c in cutters:
        m = o.modifiers.new("b", "BOOLEAN"); m.object = c; m.solver = "EXACT"
    bpy.context.view_layer.update()
    apply(o)
    for c in cutters:
        if c in _parts: _parts.remove(c)
        bpy.data.objects.remove(c)
    return o


def prism(mat, outline, y0, y1, grain=None):
    """Extrudes an x/z outline from y0 to y1."""
    n = len(outline)
    vs = [(x, y0, z) for x, z in outline] + [(x, y1, z) for x, z in outline]
    fs = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]
    o = mesh(mat, vs, fs, smooth=False, grain=grain)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    return o


def twigs(mat, points, dirs, length, needles=12, width=0.0035, spread=0.9):
    """Fir twigs as thin triangles."""
    vs, fs = [], []
    for p, d in zip(points, dirs):
        p, d = Vector(p), Vector(d).normalized()
        L = length * RNG.uniform(0.7, 1.25)
        s = d.orthogonal().normalized(); t = d.cross(s)
        for k in range(needles):
            f = k / needles
            q = RNG.uniform(0, 2 * math.pi)
            side = s * math.cos(q) + t * math.sin(q)
            b = p + d * L * f
            tip = b + (d * 0.75 + side * spread).normalized() * L * 0.42 * (1.15 - f * 0.6)
            w = side.cross(d) * width
            i = len(vs); vs += [b - w, b + w, tip]; fs.append((i, i + 1, i + 2))
    return mesh(mat, vs, fs, smooth=False)


def randdir(n):
    v = RNG.standard_normal((n, 3))
    return v / np.linalg.norm(v, axis=1, keepdims=True)


def catenary(a, b, sag, n=16):
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, t) - Vector((0, 0, sag * 4 * t * (1 - t))) for t in np.linspace(0, 1, n)]


# ----------------------------------------------------------------- finishing

def join_all():
    """One object per movable group; fixed parts are merged per material."""
    sets = {}
    for o in _parts:
        g = o["grp"]
        sets.setdefault(g if g != "static" else f"static_{o.data.materials[0].name}", []).append(o)
    objs = []
    for name, os_ in sets.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in os_: o.select_set(True)
        bpy.context.view_layer.objects.active = os_[0]
        if len(os_) > 1: bpy.ops.object.join()
        o = os_[0]; o.name = o.data.name = name
        if not name.startswith("static"):
            p = o.get("pivot")
            if p is None:
                c = np.array([v.co[:] for v in o.data.vertices])
                p = (c.min(0) + c.max(0)) / 2
            o.data.transform(Matrix.Translation(-Vector(p))); o.location = p
        objs.append(o)
    _parts.clear()
    return objs


NO_LIGHTMAP = {"fir", "glass", "champagne", "bulb", "lampbulb", "flame", "window", "lampglow", "treelight"}


def unwrap(objs, margin=0.0015, boost=None):
    """A second UV layer with room for the baked light. boost: name -> extra resolution."""
    for o in objs:
        o.data.uv_layers.new(name="LM")
        o.data.uv_layers.active = o.data.uv_layers["LM"]
        o.data.uv_layers["UVMap"].active_render = True
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0, area_weight=0.2, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        k = next((v for n, v in (boost or {}).items() if o.name.startswith(n)), 1)
        lay = o.data.uv_layers["LM"].data
        a = np.empty(len(lay) * 2); lay.foreach_get("uv", a); a = a.reshape(-1, 2)
        a *= k
        # Things that glow need no baked light.
        mats = [m.name for m in o.data.materials]
        dark = np.repeat([mats[p.material_index] in NO_LIGHTMAP for p in o.data.polygons], [p.loop_total for p in o.data.polygons])
        a[dark] = a[dark] * 0.02
        lay.foreach_set("uv", a.ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", margin_method="FRACTION", margin=margin, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")


def light(kind, loc, color, power, size=0.05, tag="B", rot=None, **kw):
    l = bpy.data.lights.new(tag, kind)
    l.color = color; l.energy = power
    if kind == "SUN": l.angle = size
    elif kind == "AREA": l.size = size
    else: l.shadow_soft_size = size
    for k, v in kw.items(): setattr(l, k, v)
    o = bpy.data.objects.new(f"L_{tag}", l); o["tag"] = tag
    o.location = loc
    if rot is not None: o.rotation_euler = rot
    bpy.context.collection.objects.link(o)
    return o


def start():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.world = bpy.data.worlds.new("w")


def cycles(samples, gpu=True):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"; p.get_devices()
    for d in p.devices: d.use = d.type == "METAL"
    sc.cycles.device = "GPU" if gpu else "CPU"
    sc.cycles.samples = samples
    sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 5
    sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
    sc.cycles.sample_clamp_indirect = 4
    sc.view_settings.view_transform = "Standard"


def set_lights(tags, world=(0, 0, 0)):
    for o in bpy.context.scene.objects:
        if o.type == "LIGHT": o.hide_render = o["tag"] not in tags
    w = bpy.context.scene.world; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (*world, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 1


def denoise(px, size):
    """Runs Intel's denoiser over a baked image through a tiny compositor graph."""
    im = bpy.data.images.new("raw", size, size, float_buffer=True); im.pixels.foreach_set(px)
    sc = bpy.data.scenes.new("dn"); sc.use_nodes = True
    sc.render.resolution_x = sc.render.resolution_y = size; sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "Raw"
    nt = sc.node_tree; nt.nodes.clear()
    a = nt.nodes.new("CompositorNodeImage"); a.image = im
    d = nt.nodes.new("CompositorNodeDenoise"); d.prefilter = "NONE"
    v = nt.nodes.new("CompositorNodeViewer"); c = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(a.outputs[0], d.inputs[0]); nt.links.new(d.outputs[0], c.inputs[0]); nt.links.new(d.outputs[0], v.inputs[0])
    path = f"/tmp/small_hours_{os.getpid()}.exr"
    sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_depth = "32"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=sc.name)
    r = bpy.data.images.load(path); r.colorspace_settings.name = "Non-Color"
    out = np.empty(size * size * 4, np.float32); r.pixels.foreach_get(out)
    os.remove(path)
    return out


def bake(name, size, samples, peak):
    """Bakes incoming light (without surface colour) and stores sqrt(value / peak)."""
    from PIL import Image
    img = bpy.data.images.new(name, size, size, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and "LM" in o.data.uv_layers]
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img
        m.node_tree.nodes.active = n
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True); o.data.uv_layers.active = o.data.uv_layers["LM"]
    bpy.context.view_layer.objects.active = objs[0]
    cycles(samples)
    b = bpy.context.scene.render.bake
    b.use_pass_direct = b.use_pass_indirect = True; b.use_pass_color = False
    b.margin = 6; b.margin_type = "EXTEND"
    bpy.ops.object.bake(type="DIFFUSE", use_clear=True)
    px = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(px)
    px = np.nan_to_num(px)
    px = denoise(px, size).reshape(size, size, 4)[::-1, :, :3]
    print(name, "p50/p99/max", np.percentile(px, 50), np.percentile(px, 99), px.max())
    e = np.sqrt(np.clip(px / peak, 0, 1)) * 255 + RNG.random(px.shape) - 0.0
    Image.fromarray(np.clip(e, 0, 255).astype(np.uint8)).save(f"{OUT}/{name}.webp", quality=93, method=6)


def export(name, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", use_selection=True, export_format="GLB",
                              export_image_format="NONE", export_animations=False, export_vertex_color="ACTIVE", export_yup=True, export_apply=True)
    tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
    print("exported", name, len(objs), "objects", tris, "triangles", os.path.getsize(f"{OUT}/{name}.glb") // 1024, "KB")


def write_materials():
    json.dump({k: dict(tex=v[0], color=v[2], rough=v[3], metal=v[4], normal=v[5]) for k, v in MATS.items()},
              open(f"{OUT}/materials.json", "w"))


def preview(path, cam, target, fov=75, size=(960, 600), samples=48):
    sc = bpy.context.scene
    c = bpy.data.cameras.new("c"); c.angle = math.radians(fov); c.clip_end = 1000
    o = bpy.data.objects.new("cam", c); sc.collection.objects.link(o)
    o.location = cam
    o.rotation_euler = (Vector(target) - Vector(cam)).to_track_quat("-Z", "Y").to_euler()
    sc.camera = o
    cycles(samples); sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.image_settings.file_format = "PNG"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
