"""The view through the window of Room 51: a hotel lobby on Christmas Eve, seen from a mouse hole at floor level.

This is not a prop. It builds a big scene, path-traces it as an equirectangular panorama from the point C and writes
the result to public/assets, plus a very low-poly proxy model that the runtime projects the panorama onto.

tools/bl tools/blender/lobby.py -- look  [--cam x,y,z --at x,y,z --fov 50 | --view lon0,lon1,lat0,lat1] [--width 1024]
                                         [--samples 64] [--cat none|asleep|awake] [--near 1] [--out name] [--nodof]
tools/bl tools/blender/lobby.py -- final [--width 4096] [--samples 104] [--only outer,inner,near,asleep,awake]
tools/bl tools/blender/lobby.py -- encode          (EXR files in .dev/lobby -> public/assets)
tools/bl tools/blender/lobby.py -- proxy           (writes public/assets/lobby_proxy.glb)
tools/bl tools/blender/lobby.py -- verify [--cam x,y,z --at x,y,z --fov 50] [--cat asleep] [--out name]
"""
import argparse, json, math, os, random, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, Euler, Quaternion
from mathutils.bvhtree import BVHTree
import kit, lights
from kit import ROOT, arc_pts, ball, box, lathe, lib, mat, mesh, modify, outline, rgb, sheet, tube

C = Vector((0.0, 3.7, 1.7))
LON, LAT = (-90.0, 90.0), (-50.0, 60.0)
FOCUS, APERTURE = 12.5, 0.100          # focus distance and lens radius in world units
WORK = os.path.join(ROOT, ".dev", "lobby")
ASSETS = os.path.join(ROOT, "public", "assets")
GROUPS = ("tree", "fire", "night")
UP = Vector((0, 0, 1))

# where things stand
TREE = Vector((-19.0, 37.0, 0.0)); TREE_R, TREE_H = 14.0, 62.0
FIRE = Vector((9.5, 66.0, 0.0))        # centre of the hearth opening, on the front of the chimney block
CAT = Vector((2.3, 44.6, 0.55))
BAUBLE = Vector((1.2, 12.6, 0.72))
WIN_X, WIN_W, WIN_Z0, WIN_Z1, FAR_Y = 58.0, 15.0, 4.0, 58.0, 114.0

COL = bpy.context.scene.collection
rng = np.random.default_rng(51)

# ================================================================ small helpers


def lightgroup(o, g):
    o.lightgroup = g
    return o


def lamp(name, kind, loc, color, energy, group, size=0.2, at=None, **kw):
    d = bpy.data.lights.new(name, kind)
    d.color, d.energy = color, energy
    if kind in ("POINT", "SPOT"):
        d.shadow_soft_size = size
    elif kind == "SUN":
        d.angle = size
    else:
        d.shape = "RECTANGLE"
        d.size, d.size_y = size if isinstance(size, tuple) else (size, size)
    for k, v in kw.items():
        setattr(d, k, v)
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    if at is not None:
        o.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False
    return lightgroup(o, group)


def seen_by_camera_only(o, glossy=False):
    o.visible_diffuse = o.visible_shadow = o.visible_transmission = False
    o.visible_glossy = glossy
    return o


class Nodes:
    """A few lines of sugar to write shader graphs as expressions."""

    def __init__(self, m):
        self.m, self.t = m, m.node_tree
        self.bsdf = self.t.nodes.get("Principled BSDF")

    def set(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, sock)
        elif v is not None:
            if isinstance(v, str):
                v = rgb(v)
            sock.default_value = v

    def n(self, kind, ins=None, **props):
        node = self.t.nodes.new("ShaderNode" + kind)
        for k, v in props.items():
            setattr(node, k, v)
        for k, v in (ins or {}).items():
            self.set(node.inputs[k], v)
        return node

    def f(self, op, a, b=0.0, c=0.0):
        return self.n("Math", {0: a, 1: b, 2: c}, operation=op).outputs[0]

    def pos(self):
        return self.n("NewGeometry").outputs["Position"]

    def obj(self):
        return self.n("TexCoord").outputs["Object"]

    def uv(self):
        return self.n("TexCoord").outputs["UV"]

    def xyz(self, v):
        s = self.n("SeparateXYZ", {0: v})
        return s.outputs[0], s.outputs[1], s.outputs[2]

    def vec(self, x, y, z=0.0):
        return self.n("CombineXYZ", {0: x, 1: y, 2: z}).outputs[0]

    def scale(self, v, s):
        s = s if isinstance(s, (tuple, list)) else (s, s, s)
        return self.n("VectorMath", {0: v, 1: s}, operation="MULTIPLY").outputs[0]

    def add(self, a, b):
        return self.n("VectorMath", {0: a, 1: b}, operation="ADD").outputs[0]

    def noise(self, v, scale=1.0, detail=3.0, rough=0.5, distort=0.0):
        return self.n("TexNoise", {"Vector": v, "Scale": scale, "Detail": detail, "Roughness": rough, "Distortion": distort}).outputs[0]

    def white(self, v):
        n = self.n("TexWhiteNoise", {"Vector": v}, noise_dimensions="3D")
        return n.outputs["Value"], n.outputs["Color"]

    def map(self, v, a, b, c=0.0, d=1.0, smooth=True):
        return self.n("MapRange", {0: v, 1: a, 2: b, 3: c, 4: d}, interpolation_type="SMOOTHSTEP" if smooth else "LINEAR").outputs[0]

    def mix(self, f, a, b, blend="MIX"):
        n = self.n("Mix", data_type="RGBA", blend_type=blend)
        self.set(n.inputs[0], f); self.set(n.inputs[6], a); self.set(n.inputs[7], b)
        return n.outputs[2]

    def ramp(self, f, *stops, constant=False):
        n = self.n("ValToRGB", {0: f})
        cr = n.color_ramp
        cr.interpolation = "CONSTANT" if constant else "LINEAR"
        while len(cr.elements) < len(stops):
            cr.elements.new(0.5)
        for e, (p, c) in zip(cr.elements, stops):
            e.position = p
            e.color = rgb(c)
        return n.outputs[0]

    def image(self, name, v=None, data=False):
        n = self.n("TexImage", {0: v} if v is not None else None)
        n.image = kit._image(name, data)
        return n

    def bump(self, h, strength=0.5, distance=0.1):
        return self.n("Bump", {"Height": h, "Strength": strength, "Distance": distance}).outputs[0]

    def out(self, **ins):
        for k, v in ins.items():
            self.set(self.bsdf.inputs[k.replace("_", " ")], v)
        return self.m


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m


def pm(name, color="#808080", rough=0.5, metal=0.0, **ins):
    """Plain principled material; extra inputs with underscores for spaces."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    return Nodes(new_mat(name)).out(Base_Color=color, Roughness=rough, Metallic=metal, **ins)


def glow_mat(name, color, strength, sample=False):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = new_mat(name)
    g = Nodes(m)
    e = g.n("Emission", {"Color": color, "Strength": strength})
    m.node_tree.links.new(e.outputs[0], m.node_tree.nodes["Material Output"].inputs["Surface"])
    m.cycles.emission_sampling = "AUTO" if sample else "NONE"
    return m


def npmesh(name, V, F, *mats, attrs=None, smooth=False, uv=None, link=True, mat_index=None):
    """Mesh from numpy arrays. All faces have the same number of corners. attrs: {name: per-vertex floats}."""
    V, F = np.asarray(V, "f"), np.asarray(F, "i")
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(V)); me.vertices.foreach_set("co", V.ravel())
    me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.ravel())
    me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", np.arange(0, F.size, F.shape[1], dtype="i"))
    if mat_index is not None:
        me.polygons.foreach_set("material_index", np.asarray(mat_index, "i"))
    me.update(calc_edges=True)
    for k, v in (attrs or {}).items():
        me.attributes.new(k, "FLOAT", "POINT").data.foreach_set("value", np.asarray(v, "f"))
    if uv is not None:
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.asarray(uv, "f")[F.ravel()].ravel())
    if smooth:
        me.shade_smooth()
    for m in mats:
        me.materials.append(m)
    if not link:
        return me
    return kit.obj(name, me)


def inst(name, me, loc, rot=(0, 0, 0), scale=1.0):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    if isinstance(rot, (Matrix, Quaternion)):
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = rot if isinstance(rot, Quaternion) else rot.to_quaternion()
    else:
        o.rotation_euler = rot
    o.scale = scale if isinstance(scale, (tuple, list)) else (scale,) * 3
    return o


def hair(name, P, radius, m, attrs=None):
    """P: strands x points x 3. radius: per point (K,) or (N, K)."""
    N, K, _ = P.shape
    h = bpy.data.hair_curves.new(name)
    h.add_curves([K] * N)
    h.position_data.foreach_set("vector", P.astype("f").ravel())
    r = np.broadcast_to(np.asarray(radius, "f"), (N, K))
    a = h.attributes.get("radius") or h.attributes.new("radius", "FLOAT", "POINT")
    a.data.foreach_set("value", r.astype("f").ravel())
    for k, v in (attrs or {}).items():
        h.attributes.new(k, "FLOAT", "CURVE").data.foreach_set("value", np.asarray(v, "f"))
    h.materials.append(m)
    o = bpy.data.objects.new(name, h)
    bpy.context.scene.collection.objects.link(o)
    return o


def ribbon_strip(name, path, widthdir, width, m, thick=0.012, uvscale=1.0):
    """A flat band that follows `path`; widthdir: one vector or one per point; width: number or per point."""
    P = np.asarray(path, "f"); n = len(P)
    W = np.broadcast_to(np.asarray(widthdir, "f"), (n, 3))
    w = np.broadcast_to(np.asarray(width, "f"), (n,))[:, None]
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    Nn = np.cross(T, W); Nn /= np.linalg.norm(Nn, axis=1, keepdims=True) + 1e-9
    k = 5
    s = np.linspace(-0.5, 0.5, k)
    rings = []
    for sgn in (1, -1):
        for x in (s if sgn > 0 else s[::-1]):
            rings.append(P + W * w * x + Nn * sgn * thick * 0.5 * (1.0 - 0.7 * (abs(x) > 0.45)))
    R = np.stack(rings, 1)                       # n x 2k x 3
    m2 = 2 * k
    F, uv = [], np.zeros((n * m2, 2), "f")
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    for j in range(m2):
        uv[j::m2, 0] = (s if j < k else s[::-1])[j % k] + 0.5
        uv[j::m2, 1] = d * uvscale
    i = np.arange(n - 1)[:, None] * m2
    j = np.arange(m2)[None]
    a, b = i + j, i + (j + 1) % m2
    F = np.stack([a, b, b + m2, a + m2], -1).reshape(-1, 4)
    return npmesh(name, R.reshape(-1, 3), F, m, smooth=True, uv=uv)


def join(name, objs, origin=(0, 0, 0)):
    """Like kit.join, but without updating the whole scene each time (there are thousands of objects here)."""
    import bmesh
    mats, bm = [], bmesh.new()
    bm.loops.layers.uv.new("UVMap")
    for o in objs:
        me = o.data.copy(); me.transform(o.matrix_basis)
        if o.matrix_basis.determinant() < 0:
            me.flip_normals()
        remap = []
        for m in o.data.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        if remap != list(range(len(remap))) or len(remap) > 1:
            idx = np.empty(len(me.polygons), "i"); me.polygons.foreach_get("material_index", idx)
            me.polygons.foreach_set("material_index", np.asarray(remap or [0], "i")[idx])
        if me.uv_layers:
            me.uv_layers[0].name = "UVMap"
        bm.from_mesh(me)
        old = o.data
        bpy.data.meshes.remove(me); bpy.data.objects.remove(o)
        if old.users == 0:
            bpy.data.meshes.remove(old)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    return kit.obj(name, me, *mats, loc=origin)


def catmull(pts, n):
    """n smooth samples along a polyline of control points."""
    p = np.asarray(pts, float)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, len(p) - 1 - 1e-6, n)
    i = t.astype(int); u = (t - i)[:, None]
    a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
    return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3)


# ================================================================ materials


def marble_floor():
    m = new_mat("marble_floor"); g = Nodes(m)
    p = g.pos()
    x, y, z = g.xyz(p)
    s = 4.7
    r2 = math.sqrt(0.5) / s
    u = g.f("ADD", g.f("MULTIPLY", g.f("ADD", x, y), r2), 0.27)
    v = g.f("ADD", g.f("MULTIPLY", g.f("SUBTRACT", y, x), r2), 0.13)
    iu, iv = g.f("FLOOR", u), g.f("FLOOR", v)
    fu, fv = g.f("SUBTRACT", u, iu), g.f("SUBTRACT", v, iv)
    check = g.f("FLOORED_MODULO", g.f("ADD", iu, iv), 2.0)
    val, colr = g.white(g.vec(iu, iv, 3.0))
    # veins: every tile is cut from another part of the block
    q = g.add(p, g.scale(colr, 40.0))
    warp = g.noise(q, 0.5, 5, 0.6, 0.6)
    n1 = g.noise(g.add(g.scale(q, (0.35, 0.7, 1)), g.vec(warp, warp, 0)), 1.0, 7, 0.62, 1.4)
    vein = g.map(g.f("ABSOLUTE", g.f("SUBTRACT", n1, 0.5)), 0.0, 0.032, 1.0, 0.0)
    n2 = g.noise(q, 2.6, 6, 0.6, 2.2)
    fine = g.map(g.f("ABSOLUTE", g.f("SUBTRACT", n2, 0.5)), 0.0, 0.025, 1.0, 0.0)
    cloud = g.noise(q, 0.9, 5, 0.6)
    black = g.mix(g.f("MULTIPLY", vein, 0.55), g.mix(cloud, "#0b0a0c", "#1a171a"), "#8d8378")
    black = g.mix(g.f("MULTIPLY", fine, 0.12), black, "#c0b29c")
    cream = g.mix(cloud, "#cdb994", "#e8dabd")
    cream = g.mix(g.f("MULTIPLY", vein, 0.62), cream, "#8c6c48")
    cream = g.mix(g.f("MULTIPLY", fine, 0.30), cream, "#7a6a58")
    cream = g.mix(g.f("MULTIPLY", val, 0.22), cream, "#a48d68")
    base = g.mix(check, black, cream)
    # joints: a hair-thin brass strip
    e = g.f("MINIMUM", g.f("MINIMUM", fu, g.f("SUBTRACT", 1.0, fu)), g.f("MINIMUM", fv, g.f("SUBTRACT", 1.0, fv)))
    joint = g.map(e, 0.0055, 0.0085, 1.0, 0.0)
    groove = g.map(e, 0.0, 0.016, 1.0, 0.0)
    base = g.mix(joint, base, "#8a6428")
    # polish: soft smears, a little dust, slow waviness, every tile laid a tiny bit askew
    smear = g.noise(g.scale(p, (0.10, 0.26, 1)), 1.0, 5, 0.65, 1.0)
    spots = g.map(g.noise(p, 2.4, 4, 0.7), 0.56, 0.78)
    rough = g.f("ADD", g.map(smear, 0.35, 0.75, 0.035, 0.12), g.f("MULTIPLY", spots, 0.07))
    rough = g.f("ADD", rough, g.f("MULTIPLY", joint, 0.25))
    r, gg, b = g.xyz(colr)
    tilt = g.f("ADD", g.f("MULTIPLY", g.f("SUBTRACT", r, 0.5), fu), g.f("MULTIPLY", g.f("SUBTRACT", gg, 0.5), fv))
    wave = g.noise(p, 0.16, 2, 0.4)
    h = g.f("ADD", g.f("MULTIPLY", tilt, 0.030), g.f("MULTIPLY", wave, 0.050))
    h = g.f("SUBTRACT", h, g.f("MULTIPLY", groove, 0.030))
    return g.out(Base_Color=base, Roughness=rough, Metallic=g.f("MULTIPLY", joint, 0.8), Normal=g.bump(h, 1.0, 1.0),
                 Coat_Weight=0.35, Coat_Roughness=0.03)


def carpet_mat(W, D):
    """Cranberry carpet with gold and green borders; object space, origin in the middle."""
    m = new_mat("carpet"); g = Nodes(m)
    p = g.obj()
    x, y, z = g.xyz(p)
    dx = g.f("SUBTRACT", W / 2, g.f("ABSOLUTE", x)); dy = g.f("SUBTRACT", D / 2, g.f("ABSOLUTE", y))
    d = g.f("DIVIDE", g.f("MINIMUM", dx, dy), 8.0)
    band = g.ramp(d, (0.0, "#b07a20"), (0.05, "#931219"), (0.30, "#c98f2c"), (0.40, "#931219"), (0.55, "#c98f2c"), (0.62, "#14402a"), (0.80, "#c98f2c"), (0.85, "#931219"), constant=True)
    # medallions in the green border and lozenges in the field
    def lattice(sx, r, soft):
        u = g.f("PINGPONG", g.f("ADD", x, 100.0), sx); v = g.f("PINGPONG", g.f("ADD", y, 100.0), sx)
        dd = g.f("ADD", g.f("ABSOLUTE", g.f("SUBTRACT", u, sx / 2)), g.f("ABSOLUTE", g.f("SUBTRACT", v, sx / 2)))
        return g.map(dd, r, r + soft, 1.0, 0.0)
    field = g.f("MULTIPLY", g.map(d, 0.92, 0.93), lattice(3.0, 0.55, 0.1))
    border = g.f("MULTIPLY", g.f("MULTIPLY", g.map(d, 0.62, 0.63), g.map(d, 0.79, 0.80, 1.0, 0.0)), lattice(2.4, 0.75, 0.1))
    c = g.mix(field, band, "#b98a35")
    c = g.mix(border, c, "#a2262a")
    pile = g.noise(p, 9.0, 3, 0.7)
    c = g.mix(g.map(pile, 0.3, 0.75), g.mix(0.45, c, "#000000"), c)
    return g.out(Base_Color=c, Roughness=0.95, Sheen_Weight=0.5, Sheen_Roughness=0.45, Sheen_Tint=(1.0, 0.7, 0.5, 1), Normal=g.bump(pile, 0.7, 0.25))


def wood(name, dark="#241009", light="#5a2d14", rough=0.28, scale=0.35, axis=2, coat=0.4):
    m = new_mat(name); g = Nodes(m)
    p = g.obj()
    st = [2.6, 2.6, 2.6]; st[axis] = 0.22
    n = g.noise(g.scale(p, tuple(st)), scale * 2, 6, 0.65, 1.2)
    grain = g.noise(g.scale(p, tuple(v * 9 for v in st)), scale * 2, 3, 0.6)
    c = g.mix(g.map(n, 0.3, 0.7), dark, light)
    c = g.mix(g.f("MULTIPLY", grain, 0.35), c, dark)
    return g.out(Base_Color=c, Roughness=rough, Coat_Weight=coat, Coat_Roughness=0.12, Normal=g.bump(grain, 0.15, 0.03))


def wallpaper():
    """Dark green damask."""
    m = new_mat("wallpaper"); g = Nodes(m)
    x, y, z = g.xyz(g.pos())
    s = g.f("ADD", x, y)
    # half-drop medallions with an eye and a leaf between them
    w = g.f("MULTIPLY", g.f("COSINE", g.f("MULTIPLY", s, 0.62)), g.f("COSINE", g.f("MULTIPLY", z, 0.40)))
    leaf = g.f("MULTIPLY", g.f("COSINE", g.f("MULTIPLY", s, 1.86)), g.f("COSINE", g.f("MULTIPLY", z, 1.20)))
    w = g.f("ADD", g.f("ABSOLUTE", w), g.f("MULTIPLY", leaf, 0.22))
    f = g.f("SUBTRACT", g.map(w, 0.42, 0.50), g.f("MULTIPLY", g.map(w, 0.74, 0.82), 0.7))
    return g.out(Base_Color=g.mix(f, "#0d2a1d", "#1d4d35"), Roughness=g.map(f, 0, 1, 0.75, 0.42), Sheen_Weight=0.2)


def pale_marble():
    m = new_mat("pale_marble"); g = Nodes(m)
    p = g.pos()
    n = g.noise(p, 0.22, 7, 0.6, 1.8)
    v = g.map(g.f("ABSOLUTE", g.f("SUBTRACT", n, 0.5)), 0, 0.05, 1, 0)
    c = g.mix(g.f("MULTIPLY", v, 0.5), g.mix(g.noise(p, 0.15, 4), "#c9b797", "#e5d8bf"), "#75624a")
    return g.out(Base_Color=c, Roughness=0.24, Coat_Weight=0.2)


def velvet(name, color, tint=(1, 0.6, 0.5, 1)):
    m = new_mat(name); g = Nodes(m)
    n = g.noise(g.obj(), 1.3, 4, 0.6)
    c = g.mix(g.map(n, 0.3, 0.7), g.mix(0.35, color, "#000000"), color)
    return g.out(Base_Color=c, Roughness=0.8, Sheen_Weight=1.0, Sheen_Roughness=0.3, Sheen_Tint=tint)


def paper_mat(name, tex, scale, color="#ffffff", rough=0.32, gold=False):
    """Printed gift wrap, box mapped through the UV map. Slightly shiny, with soft creases."""
    m = new_mat(name); g = Nodes(m)
    uv = g.uv()
    c = g.image(tex, g.scale(uv, scale)).outputs[0]
    if color != "#ffffff":
        c = g.mix(1.0, c, color, "MULTIPLY")
    o = g.obj()
    cr = g.noise(o, 0.8, 3, 0.55, 0.8)
    fine = g.noise(o, 5.0, 3, 0.6)
    h = g.f("ADD", cr, g.f("MULTIPLY", fine, 0.06))
    ins = {}
    if gold:   # the yellow ink is metallic
        r, gg, b = g.n("SeparateColor", {0: c}).outputs[:3]
        k = g.map(g.f("SUBTRACT", gg, b), 0.18, 0.32)
        k = g.f("MULTIPLY", k, g.map(r, 0.35, 0.5))
        ins = dict(Metallic=g.f("MULTIPLY", k, 0.85))
        rough = g.f("SUBTRACT", rough, g.f("MULTIPLY", k, 0.06))
    return g.out(Base_Color=c, Roughness=rough, Normal=g.bump(h, 0.22, 0.3), Coat_Weight=0.25, Coat_Roughness=0.18, **ins)


def kraft_mat():
    m = new_mat("kraft"); g = Nodes(m)
    o = g.obj()
    n = g.noise(o, 7.0, 3, 0.6)
    sp = g.noise(o, 16.0, 2, 0.6)
    c = g.mix(g.map(n, 0.3, 0.7), "#a97b4d", "#b68a59")
    c = g.mix(g.map(sp, 0.66, 0.74), c, "#8f6840")
    return g.out(Base_Color=c, Roughness=0.62, Normal=g.bump(g.noise(o, 0.55, 2, 0.4), 0.10, 0.3))


def satin(name, color, rough=0.26):
    m = new_mat(name); g = Nodes(m)
    u, v, _ = g.xyz(g.uv())
    rib = g.noise(g.vec(g.f("MULTIPLY", u, 60.0), g.f("MULTIPLY", v, 1.0)), 1.0, 2)
    return g.out(Base_Color=g.mix(g.map(rib, 0.3, 0.7), g.mix(0.25, color, "#000000"), color), Roughness=rough, Anisotropic=0.6,
                 Sheen_Weight=0.35, Sheen_Tint=(1, 0.85, 0.8, 1), Specular_IOR_Level=0.8, Normal=g.bump(rib, 0.08, 0.02))


def needle_mat(name="needles", deep="#0c2415", tip="#2f6338"):
    m = new_mat(name); g = Nodes(m)
    r = g.n("Attribute", attribute_name="rnd").outputs["Fac"]
    oi = g.n("ObjectInfo").outputs["Random"]
    c = g.mix(r, deep, tip)
    c = g.mix(g.f("MULTIPLY", oi, 0.35), c, "#16382a")
    return g.out(Base_Color=c, Roughness=0.38, Specular_IOR_Level=0.6, Sheen_Weight=0.15)


def bauble_mat(name, color, rough=0.03, metal=1.0):
    return pm(name, color, rough, metal, Coat_Weight=1.0, Coat_Roughness=0.015)


BRASS = lambda: pm("lobby_brass", "#c08a35", 0.24, 1.0)
GOLD = lambda: pm("lobby_gold", "#d9a441", 0.2, 1.0)

# ================================================================ the fir: shoots covered in needles


def needles_on(paths, density, length, seed, comb=True):
    """Folded little blades along polylines. paths: list of (points Nx3, scale). Returns V, F, rnd."""
    r = np.random.default_rng(seed)
    VV, FF, RR, base = [], [], [], 0
    for P, sc in paths:
        seg = np.diff(P, axis=0); sl = np.linalg.norm(seg, axis=1); cum = np.concatenate([[0], np.cumsum(sl)])
        L = cum[-1]
        n = max(4, int(L * density))
        s = np.sort(r.random(n)) * L
        i = np.clip(np.searchsorted(cum, s) - 1, 0, len(sl) - 1)
        t = seg[i] / sl[i][:, None]
        o = P[i] + t * (s - cum[i])[:, None]
        side = np.cross(t, (0, 0, 1.0)); side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-6
        up = np.cross(side, t)
        th = (r.random(n) * 220 - 20) if comb else r.random(n) * 360
        th = np.radians(th)
        rad = side * np.cos(th)[:, None] + up * np.sin(th)[:, None]
        fwd = np.radians(48 + 22 * r.random(n) - 25 * np.clip(s / L, 0, 1) ** 6)
        d = t * np.cos(fwd)[:, None] + rad * np.sin(fwd)[:, None]
        d += r.normal(0, 0.09, (n, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True)
        ln = length * sc * (0.75 + 0.4 * r.random(n)) * (1 - 0.35 * np.clip(s / L, 0, 1) ** 5)
        w = np.cross(d, rad); w /= np.linalg.norm(w, axis=1, keepdims=True) + 1e-6
        nn = np.cross(w, d)
        hw = 0.025 * (0.8 + 0.4 * r.random(n))
        a = o; b = o + d * ln[:, None]
        mid = o + d * (ln * 0.5)[:, None] - nn * (hw * 0.5)[:, None]
        l, rr = mid - w * hw[:, None], mid + w * hw[:, None]
        V = np.stack([a, rr, b, l], 1).reshape(-1, 3)
        k = np.arange(n)[:, None] * 4 + base
        F = np.concatenate([k + (0, 1, 2), k + (0, 2, 3)])
        c = np.clip(0.25 + 0.45 * r.random(n) + 0.35 * (s / L) ** 3, 0, 1)
        VV.append(V); FF.append(F); RR.append(np.repeat(c, 4)); base += n * 4
    return np.concatenate(VV), np.concatenate(FF), np.concatenate(RR)


def twigs_mesh(paths, r0, r1):
    """Four-sided sticks along polylines."""
    VV, FF, base = [], [], 0
    for P, sc in paths:
        n = len(P)
        t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
        s = np.cross(t, (0, 0, 1.0)); s /= np.linalg.norm(s, axis=1, keepdims=True) + 1e-6
        u = np.cross(s, t)
        rad = (np.linspace(r0, r1, n) * sc)[:, None]
        V = np.stack([P + s * rad, P + u * rad, P - s * rad, P - u * rad], 1).reshape(-1, 3)
        i = np.arange(n - 1)[:, None] * 4 + base; j = np.arange(4)[None]
        a, b = i + j, i + (j + 1) % 4
        FF.append(np.concatenate([np.stack([a, b, b + 4], -1).reshape(-1, 3), np.stack([a, b + 4, a + 4], -1).reshape(-1, 3)]))
        VV.append(V); base += len(V)
    return np.concatenate(VV), np.concatenate(FF)


def bough(name, L, seed, density=40, side_l=0.42, droop=1.0):
    """A fir bough along +X. Returns (mesh, anchors): anchors are good places for lights and ornaments."""
    r = np.random.default_rng(seed)
    t = np.linspace(0, 1, 16)
    main = np.stack([L * t, 0.35 * np.sin(t * 5 + seed) * t, L * droop * (-0.24 * t + 0.20 * t ** 2.6)], 1)
    paths = [(main, 1.0)]
    anchors = []
    n = int(L * 2.3)
    for k in range(n):
        tk = 0.10 + 0.88 * (k + r.random() * 0.6) / n
        i = min(int(tk * 15), 14); o = main[i] + (main[i + 1] - main[i]) * (tk * 15 - i)
        tg = main[i + 1] - main[i]; tg /= np.linalg.norm(tg)
        sg = 1 if k % 2 else -1
        a = math.radians(58 - 20 * tk + r.normal(0, 5))
        d = tg * math.cos(a) + np.array((0, sg, 0)) * math.sin(a) + np.array((0, 0, r.normal(0.02, 0.09)))
        l = L * side_l * (1 - tk) ** 0.75 * (0.8 + 0.35 * r.random()) + 0.9
        u = np.linspace(0, 1, 9)[:, None]
        P = o + d * l * u + np.array((0.10 * l, 0, 0)) * u ** 2 + np.array((0, 0, 1.0)) * l * droop * (-0.20 * u + 0.17 * u ** 2.5)
        paths.append((P, 1.0))
        anchors += [(P[-1], 1.0), (P[5], 0.6), (P[2], 0.25)]
        m = int(l * 1.5)
        for q in range(m):
            tq = 0.18 + 0.75 * (q + r.random() * 0.5) / max(m, 1)
            j = min(int(tq * 8), 7); oo = P[j] + (P[j + 1] - P[j]) * (tq * 8 - j)
            dd = P[j + 1] - P[j]; dd /= np.linalg.norm(dd)
            sd = np.cross(dd, (0, 0, 1.0)) * (1 if q % 2 else -1)
            b = math.radians(50 + r.normal(0, 6))
            e = dd * math.cos(b) + sd * math.sin(b) + np.array((0, 0, r.normal(0.03, 0.10)))
            ll = l * 0.36 * (1 - tq) + 0.55 + 0.3 * r.random()
            uu = np.linspace(0, 1, 5)[:, None]
            paths.append((oo + e * ll * uu + np.array((0, 0, 1.0)) * ll * (-0.12 * uu + 0.10 * uu ** 2), 0.92))
    V, F, R = needles_on(paths, density, 0.56, seed + 100)
    V2, F2 = twigs_mesh(paths, 0.085, 0.03)
    me = npmesh(name, np.concatenate([V, V2]), np.concatenate([F, F2 + len(V)]), needle_mat_, bark_, attrs={"rnd": np.concatenate([R, np.zeros(len(V2))])},
                link=False, mat_index=np.concatenate([np.zeros(len(F)), np.ones(len(F2))]))
    anchors.append((main[-1], 1.0))
    return me, anchors


def sprig(name, seed):
    """A bushy little fir sprig along +X for garlands."""
    r = np.random.default_rng(seed)
    paths = []
    for k in range(7):
        a, b = r.normal(0, 0.5), r.normal(0.15, 0.4)
        d = np.array((math.cos(a) * math.cos(b), math.sin(a) * math.cos(b), math.sin(b)))
        u = np.linspace(0, 1, 6)[:, None]
        paths.append((np.array((k * 0.10 - 0.3, 0, 0)) + d * 1.9 * u + np.array((0, 0, -0.35)) * u ** 2, 1.0))
    V, F, R = needles_on(paths, 34, 0.6, seed)
    return npmesh(name, V, F, needle_mat_, attrs={"rnd": R}, link=False)


# ---------------------------------------------------------------- fairy lights


BULB = []       # (position, brightness) collected from tree and garlands
WARM = np.array([(1.0, 0.60, 0.27), (1.0, 0.66, 0.33), (1.0, 0.55, 0.22)])


def add_bulbs():
    """Every bulb is a visible glowing ball for the camera plus a small sphere lamp for the light and the reflections."""
    me = bpy.data.meshes.new("bulb")
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0); bm.to_mesh(me); bm.free()
    mats = [glow_mat(f"bulb{i}", (*c, 1), 1.0) for i, c in enumerate(WARM)]
    lampdata = {}
    for i, (p, b) in enumerate(BULB):
        k = i % 3
        r = 0.17
        if (k, round(b, 1)) not in lampdata:
            L = 34.0 * b
            mm = me.copy(); mm.materials.append(glow_mat(f"bulb{k}_{round(b, 1)}", (*(WARM[k] ** 1.7), 1), L * 0.5))
            d = bpy.data.lights.new("bulb", "POINT"); d.color = WARM[k]; d.shadow_soft_size = r
            d.energy = L * 4 * math.pi ** 2 * r * r * 4.2
            lampdata[k, round(b, 1)] = (mm, d)
        mm, d = lampdata[k, round(b, 1)]
        o = seen_by_camera_only(lightgroup(inst("bulb", mm, p, scale=r), "tree"))
        l = bpy.data.objects.new("bulb_lamp", d); bpy.context.scene.collection.objects.link(l)
        l.location = p; l.visible_camera = False; lightgroup(l, "tree")
    print("  bulbs", len(BULB))


# ================================================================ builders


def build_shell():
    fl = kit.mesh("floor", [(-70, 3.0, 0), (70, 3.0, 0), (70, 118, 0), (-70, 118, 0)], [(0, 1, 2, 3)], marble_floor())
    wp, dk = wallpaper(), wood("dark_wood")
    B = lambda n, s, l, m, b=0.0: box(n, s, m, loc=l, bevel=b, seg=2)
    # south wall behind the camera, with the skirting board and the lit mouse hole; only seen in reflections
    B("south", (134, 0.6, 65), (0, 2.9, 32.5), wp)
    sk = B("skirting", (134, 0.3, 5.2), (0, 3.25, 2.6), pm("skirting", "#d9cbb0", 0.35))
    pts = [(-1.4, 0.7), (1.4, 0.7), (1.4, 1.75)] + [(1.4 * math.cos(a), 1.75 + 1.15 * math.sin(a)) for a in np.linspace(0, math.pi, 14)[1:-1]] + [(-1.4, 1.75)]
    hole = mesh("hole", [(x, 3.42, z) for x, z in pts], [tuple(range(len(pts)))[::-1]], glow_mat("hole", (1.0, 0.62, 0.32, 1), 11.0, sample=True))
    lightgroup(hole, "night"); hole.visible_camera = False
    # far wall in pieces around the tall window
    x0, x1 = WIN_X - WIN_W / 2, WIN_X + WIN_W / 2
    B("far_l", (66 + x0, 1, 65), ((x0 - 66) / 2, FAR_Y + 0.5, 32.5), wp)
    B("far_r", (70 - x1, 1, 65), ((70 + x1) / 2, FAR_Y + 0.5, 32.5), wp)
    B("far_b", (WIN_W, 1, WIN_Z0), (WIN_X, FAR_Y + 0.5, WIN_Z0 / 2), dk)
    zc = WIN_Z1 - WIN_W / 2
    arch = [(x0, 65), (x0, zc)] + [(WIN_X - WIN_W / 2 * math.cos(a), zc + WIN_W / 2 * math.sin(a)) for a in np.linspace(0, math.pi, 24)[1:-1]] + [(x1, zc), (x1, 65)]
    outline("far_t", arch, 1.0, wp, loc=(0, FAR_Y, 0))
    B("west", (1, 120, 65), (-66.5, 58, 32.5), wp); B("east", (1, 120, 65), (66.5, 58, 32.5), wp)
    # wainscot, rails, cornice
    for nm, sx, sy, px, py in (("w", 0.8, 112, -65.8, 58), ("e", 0.8, 112, 65.8, 58)):
        B("wain_" + nm, (sx, sy, 17), (px, py, 8.5), dk)
        for z, h, d in ((17.4, 0.9, 1.6), (0.9, 1.8, 1.4), (61, 3, 3.0)):
            B("rail_" + nm, (d, sy, h), (px, py, z), dk, 0.2)
        for k in range(12):
            y = 8 + k * 9.2
            B("panel_" + nm, (sx + 0.7, 7.0, 11), (px, y, 9.3), dk, 0.3)
    for a, b in ((-66, x0 - 1.5), (x1 + 1.5, 66)):
        if b > a:
            B("wain_f", (b - a, 0.8, 17), ((a + b) / 2, FAR_Y - 0.2, 8.5), dk)
            for z, h, d in ((17.4, 0.9, 1.6), (0.9, 1.8, 1.4)):
                B("rail_f", (b - a, d, h), ((a + b) / 2, FAR_Y - 0.4, z), dk, 0.2)
            for k in range(int((b - a) / 9.2)):
                B("panel_f", (7, 1.5, 11), (a + 5 + k * 9.2, FAR_Y - 0.2, 9.3), dk, 0.3)
    B("cornice_f", (132, 3, 3), (0, FAR_Y - 1, 61), dk, 0.3)
    # coffered ceiling
    B("ceiling", (140, 120, 1), (0, 58, 65.5), pm("ceiling", "#1a100a", 0.5))
    gold = GOLD()
    for i in range(9):
        B("beam_x", (2.2, 116, 2.6), (-64 + i * 16, 58, 63.7), dk, 0.25)
    for j in range(8):
        B("beam_y", (134, 2.2, 2.6), (0, 6 + j * 15, 63.8), dk, 0.25)
    for i in range(8):
        for j in range(7):
            lathe("rose", [(0, -1.0), (0.8, -0.9), (1.4, -0.5), (2.1, -0.4), (2.4, 0)], gold, seg=16, loc=(-56 + i * 16, 13.5 + j * 15, 65.0))


def build_window():
    """Tall arched window, moonlit roofs and snowy firs behind it, velvet curtains."""
    white = pm("window_paint", "#cfc6b2", 0.4)
    x0, x1, zc = WIN_X - WIN_W / 2, WIN_X + WIN_W / 2, WIN_Z1 - WIN_W / 2
    y = FAR_Y + 0.4
    for x in (x0 + 0.4, x1 - 0.4):
        box("jamb", (0.9, 1.4, zc - WIN_Z0), white, loc=(x, y, (zc + WIN_Z0) / 2), bevel=0.15)
    for x in (WIN_X - WIN_W / 6, WIN_X + WIN_W / 6):
        box("mull", (0.42, 0.7, zc - WIN_Z0), white, loc=(x, y, (zc + WIN_Z0) / 2), bevel=0.1)
    for k in range(8):
        z = WIN_Z0 + (zc - WIN_Z0) * k / 7
        box("bar", (WIN_W, 0.7 if k not in (0, 4) else 1.6, 0.42 if k not in (0, 4) else 0.9), white, loc=(WIN_X, y, z), bevel=0.1)
    pts = [(WIN_X - WIN_W / 2 * math.cos(a), y, zc + WIN_W / 2 * math.sin(a)) for a in np.linspace(0, math.pi, 28)]
    tube("arch", pts, 0.7, white, seg=8)
    for a in (45, 90, 135):
        tube("ray", [(WIN_X, y, zc), (WIN_X - WIN_W / 2 * math.cos(math.radians(a)), y, zc + WIN_W / 2 * math.sin(math.radians(a)))], 0.22, white, seg=6)
    tube("fan", [(WIN_X - 3 * math.cos(a), y, zc + 3 * math.sin(a)) for a in np.linspace(0, math.pi, 14)], 0.22, white, seg=6)
    box("sill", (WIN_W + 4, 4, 0.9), white, loc=(WIN_X, FAR_Y - 1.2, WIN_Z0 - 0.4), bevel=0.2)
    # snow on the glazing bars outside
    snow = glow_mat("snow_edge", (0.36, 0.52, 0.95, 1), 0.28)
    for k in range(7):
        z = WIN_Z0 + (zc - WIN_Z0) * k / 7 + 0.35
        for s in (-1, 0, 1):
            o = ball("drift", 1.0, snow, loc=(WIN_X + s * WIN_W / 3 + (0.9 if s == 0 else s * -0.7), y + 0.7, z), seg=16, rings=8, scale=(2.2, 0.35, 0.5 if k else 1.3))
            outside(o)
    # curtains
    red = velvet("curtain", "#6e0f14")
    for s in (-1, 1):
        n, h = 90, 50
        U, W = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, h))
        tie = 0.30
        width = 7.5 * (1 - 0.62 * np.exp(-((W - tie) / 0.10) ** 2)) * (0.92 + 0.1 * W)
        xx = WIN_X + s * (WIN_W / 2 + 4.6 - U * width)
        yy = FAR_Y - 2.4 + 0.55 * np.sin(U * 34 + 0.6 * np.sin(W * 5)) * (0.4 + 0.6 * W)
        zz = 0.5 + W * 58
        F = (np.arange(h - 1)[:, None] * n + np.arange(n - 1)[None]).ravel()[:, None] + (0, 1, n + 1, n)
        npmesh("curtain", np.stack([xx, yy, zz], -1).reshape(-1, 3), F, red, smooth=True)
        lathe("tieback", [(1.9, -0.5), (2.2, 0), (1.9, 0.5)], GOLD(), seg=24, loc=(WIN_X + s * (WIN_W / 2 + 3.0), FAR_Y - 2.4, 18.0))
    box("pelmet", (WIN_W + 13, 3.4, 6), red, loc=(WIN_X, FAR_Y - 2.4, 59), bevel=0.6)
    # night sky
    m = new_mat("sky"); g = Nodes(m)
    x, yy, z = g.xyz(g.pos())
    t = g.map(z, 0, 95, 0, 1, smooth=False)
    sky = g.ramp(t, (0.0, "#4c6b9c"), (0.25, "#27457c"), (0.6, "#10224c"), (1.0, "#070f2a"))
    mx, mz = MOON[0], MOON[2]
    d = g.f("SQRT", g.f("ADD", g.f("POWER", g.f("SUBTRACT", x, mx), 2.0), g.f("POWER", g.f("SUBTRACT", z, mz), 2.0)))
    halo = g.f("POWER", g.f("DIVIDE", 1.0, g.f("ADD", 1.0, g.f("DIVIDE", d, 7.0))), 2.6)
    disc = g.map(d, 3.9, 4.15, 1, 0)
    sea = g.map(g.noise(g.pos(), 0.42, 4, 0.55), 0.42, 0.62)
    st = g.n("TexVoronoi", {"Vector": g.pos(), "Scale": 0.22}, feature="F1").outputs["Distance"]
    stars = g.map(st, 0.05, 0.085, 1, 0)
    col = g.mix(1.0, sky, g.mix(halo, "#000000", "#b9cdf5"), "ADD")
    col = g.mix(stars, col, (3.0, 3.3, 4.2, 1))
    col = g.mix(disc, col, g.mix(sea, (6.0, 6.3, 6.6, 1), (3.4, 3.8, 4.6, 1)))
    e = g.n("Emission", {"Color": col, "Strength": 1.0})
    m.node_tree.links.new(e.outputs[0], m.node_tree.nodes["Material Output"].inputs["Surface"])
    m.cycles.emission_sampling = "NONE"
    outside(mesh("sky", [(-60, 190, -30), (220, 190, -30), (220, 190, 150), (-60, 190, 150)], [(0, 1, 2, 3)], m))
    # roofs under snow, a few lit windows, firs
    def flat(name, top, bot):
        k = new_mat(name); g = Nodes(k)
        nz = g.xyz(g.n("NewGeometry").outputs["Normal"])[2]
        px = g.xyz(g.n("NewGeometry").outputs["Normal"])[0]
        c = g.mix(g.map(nz, 0.15, 0.7), bot, top)
        c = g.mix(g.map(px, 0.2, 0.9, 0.0, 0.35), c, "#000000")
        e = g.n("Emission", {"Color": c, "Strength": 1.0})
        k.node_tree.links.new(e.outputs[0], k.node_tree.nodes["Material Output"].inputs["Surface"])
        k.cycles.emission_sampling = "NONE"
        return k
    house = flat("house", "#a9c2ee", "#0d1730")
    lit = glow_mat("lit_window", (1.0, 0.55, 0.2, 1), 2.6)
    r = random.Random(7)
    for i, (hx, w, hz, yy) in enumerate(((66, 16, 7, 150), (84, 20, 10, 160), (103, 15, 6, 150), (76, 11, 13, 172), (95, 12, 12, 176), (118, 18, 9, 165))):
        rf = w * 0.55
        v = [(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, 0, hz), (0, 0, hz + rf * 0.9), (-w / 2, 0, hz), (-w / 2, 9, 0), (w / 2, 9, 0), (w / 2, 9, hz), (0, 9, hz + rf * 0.9), (-w / 2, 9, hz)]
        outside(mesh("house", [(hx + a, yy + b, c) for a, b, c in v], [(0, 1, 2, 3, 4), (1, 6, 7, 2), (0, 4, 9, 5)], house, smooth=0))
        for s in (-1, 1):   # snow slabs on the gables
            o = box("snowroof", (math.hypot(w / 2 + 1, rf * 0.9 + 0.8) + 0.4, 11, 1.0), glow_mat("snowroof", (0.42, 0.58, 1.0, 1), 0.62), loc=(hx + s * (w / 4), yy + 4, hz + rf * 0.45 + 0.6), rot=(0, s * math.atan2(rf * 0.9, w / 2), 0), bevel=0.4)
            outside(o)
        for a in (-0.22, 0.22):
            outside(box("litw", (1.5, 0.2, 2.2), lit, loc=(hx + a * w, yy - 0.2, hz * 0.55 + 0.6), bevel=0))
        outside(box("chimney", (1.8, 1.8, 5), house, loc=(hx + w * 0.22, yy + 5, hz + rf * 0.9), bevel=0))
        outside(box("chimneycap", (2.4, 2.4, 0.8), glow_mat("snowroof", (0.42, 0.58, 1.0, 1), 0.62), loc=(hx + w * 0.22, yy + 5, hz + rf * 0.9 + 2.8), bevel=0.2))
    fir = flat("outside_fir", "#8fb0ea", "#07101f")
    for i in range(11):
        fx, fy = r.uniform(52, 100), r.uniform(126, 142)
        h = r.uniform(9, 17)
        for k in range(6):
            q = k / 6
            outside(lathe("ofir", [(h * 0.27 * (1 - q) + 0.2, h * (0.10 + 0.8 * q)), (h * 0.10 * (1 - q), h * (0.10 + 0.8 * q) + h * 0.2)], fir, seg=9, loc=(fx, fy, -1), smooth=0,
                          wobble=lambda t, R, z: R * (1 + 0.18 * math.sin(t * 4 + z))))
    outside(mesh("snowground", [(20, 116, 1.5), (140, 116, 1.5), (140, 180, 5), (20, 180, 5)], [(0, 1, 2, 3)], glow_mat("snowground", (0.30, 0.44, 0.85, 1), 0.38)))


MOON = (0, 0, 0)


def outside(o):
    o.visible_shadow = o.visible_diffuse = False
    return lightgroup(o, "night")


def garland(path, density=2.4, seed=1, lights=0.0, r=0.5, sprigs=None, bows=0, scale=1.0):
    """Fir garland along a polyline, with bulbs (per unit) and a few baubles."""
    q = np.random.default_rng(seed)
    P = np.asarray(path, float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    n = int(d[-1] * density)
    at = lambda s: np.array([np.interp(s, d, P[:, k]) for k in range(3)])
    for i in range(n):
        s = d[-1] * (i + q.random()) / n
        p, t = at(s), Vector(at(min(s + 0.3, d[-1])) - at(max(s - 0.3, 0))).normalized()
        a = q.random() * 2 * math.pi
        side = t.orthogonal().normalized()
        out = Quaternion(t, a) @ side
        dirn = (t * (1 if q.random() < 0.5 else -1) * 0.9 + out * 0.75).normalized()
        inst("sprig", SPRIGS[i % len(SPRIGS)], p, dirn.to_track_quat("X", "Z"), 0.75 * scale * (0.8 + 0.4 * q.random()))
    m = int(d[-1] * lights)
    for i in range(m):
        s = d[-1] * (i + 0.5) / m
        o = Quaternion(Vector((0, 1, 0)), 0) @ Vector(q.normal(0, 1, 3)); o.normalize(); o.y = -abs(o.y)
        BULB.append((Vector(at(s)) + o * r * scale * 1.35, 0.7))
    return at, d[-1]


def build_tree():
    global TREE_PTS
    r = np.random.default_rng(12)
    variants = [bough(f"bough{i}", 11.0, i + 1) for i in range(6)]
    base = TREE
    lathe("trunk", [(1.5, 0), (1.3, 6), (0.9, 30), (0.25, 60)], bark_, seg=14, loc=base)
    # stand: a big brass-banded tub
    lathe("tub", [(3.4, 0.0), (4.0, 3.2), (4.15, 3.3), (4.15, 3.6), (3.5, 3.6)], wood("tubwood"), seg=36, loc=base)
    tips = []
    z, k = 4.6, 0
    while z < TREE_H - 2.5:
        q = (z - 3) / (TREE_H - 3)
        R = TREE_R * (1 - q) ** 0.88 + 0.8
        n = max(4, int(5 + 10 * (1 - q) ** 0.8))
        for i in range(n):
            a = 2 * math.pi * (i + 0.5 * (k % 2) + r.normal(0, 0.10)) / n
            L = R * (0.90 + 0.22 * r.random())
            if k % 3 == 2:
                L *= 0.80
            s = L / 11.0
            me, anc = variants[r.integers(6)]
            pitch = -0.02 - 0.55 * q ** 1.4 + r.normal(0, 0.05)      # upper boughs point upwards
            rot = Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(pitch, 4, "Y") @ Matrix.Rotation(r.normal(0, 0.12), 4, "X")
            p = base + Vector((0.3 * math.cos(a), 0.3 * math.sin(a), z + r.normal(0, 0.35)))
            s3 = Vector((s, max(s, 0.45), max(s, 0.45)))
            o = inst("bough", me, p, rot.to_quaternion(), tuple(s3))
            for v, w in anc:
                wp = p + rot.to_3x3() @ Vector((v[0] * s3.x, v[1] * s3.y, v[2] * s3.z))
                tips.append((wp, w, q))
        z += (3.05 - 1.7 * q) * (0.62)
        k += 1
    front = lambda p: (p.y - TREE.y) / max(1e-3, math.hypot(p.x - TREE.x, p.y - TREE.y)) < 0.45
    # lights: spread evenly by rejection, denser towards the outside and the front
    r.shuffle(tips)
    chosen = []
    cell = {}
    for p, w, q in tips:
        rad = math.hypot(p.x - TREE.x, p.y - TREE.y)
        if p.z < 1.6 or not front(p):
            continue
        need = 1.95 if w > 0.5 else 2.7
        key = tuple(int(math.floor(c / 3)) for c in p)
        near = [c for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1) for c in cell.get((key[0] + dx, key[1] + dy, key[2] + dz), ())]
        if all((c - p).length > need for c in near):
            cell.setdefault(key, []).append(p); chosen.append(p)
    for p in chosen:
        BULB.append((p + Vector((0, 0, 0.22)), 1.0 if r.random() < 0.7 else 0.6))
    # baubles hang from the outer tips
    kinds = [("red", "#a80d14", 0.05, 0.92), ("gold", "#c78a2a", 0.10, 1.0), ("cream", "#e0d2b4", 0.12, 0.25), ("green", "#1d7a4c", 0.06, 0.9), ("matte_red", "#7a0c12", 0.38, 0.3), ("red2", "#b5151e", 0.09, 0.85)]
    hung = []
    for p, w, q in tips:
        rad = math.hypot(p.x - TREE.x, p.y - TREE.y)
        if w < 1 or not front(p) or p.z < 3.8:
            continue
        rb = (1.35 if r.random() < 0.3 else 1.0 if r.random() < 0.6 else 0.72) * (1 - 0.35 * q)
        c = p + Vector((0, 0, -rb - 0.35))
        if any((c - h).length < 3.6 - 1.2 * q for h, _ in hung):
            continue
        hung.append((c, rb))
        nm, colr, ro, me = kinds[r.integers(len(kinds))]
        bauble("orn", c, rb, bauble_mat("bauble_" + nm, colr, ro, me), Quaternion((1, 0, 0), r.normal(0, 0.12)))
        if len(hung) > 150:
            break
    print("  tree lights", len(chosen), "baubles", len(hung))
    # velvet bows and straw stars
    bowm = satin("tree_bow", "#8d1016")
    n = 0
    for p, w, q in tips:
        if w < 1 or p.y > TREE.y - 3 or not 4 < p.z < 40 or any((p - h).length < 2.2 for h, _ in hung):
            continue
        hung.append((p, 1))
        if n % 2:
            bow("tbow", p + Vector((0, -0.2, 0.1)), 0.9, bowm, width=0.55, up=Vector((0, -1, 0.15)), seed=n, tails=1.6)
        else:
            star(p + Vector((0, -0.25, -1.0)), 1.05, n)
        n += 1
        if n > 26:
            break
    # gold bead garland in swags around the cone
    bead = bpy.data.meshes.new("bead")
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0); bm.to_mesh(bead); bm.free(); bead.shade_smooth()
    bead.materials.append(bauble_mat("bead", "#d39a35", 0.12))
    turns, zz = 9, []
    N = 1500
    for i in range(N):
        t = i / N
        z = 5.2 + 50 * t ** 1.25
        q = (z - 3) / (TREE_H - 3)
        a = t * turns * 2 * math.pi
        sag = abs(math.sin(a * 3.5)) * 1.3 * (1 - q)
        R = TREE_R * (1 - q) ** 0.88 * 0.90 + 0.3 - 0.25 * sag
        p = TREE + Vector((R * math.cos(a), R * math.sin(a), z - 1.1 + sag))
        if front(p):
            inst("bead", bead, p, scale=0.17)
    star(TREE + Vector((0, 0, TREE_H + 1.5)), 3.4, 1, gold=True)


def star(p, r, seed, gold=False):
    """Straw star: crossed flat straws; or a gold one for the top."""
    m = GOLD() if gold else pm("straw", "#c9a35c", 0.45)
    parts = []
    for k in range(6 if not gold else 5):
        a = math.pi * k / (6 if not gold else 5)
        parts.append(box("ray", (2 * r, 0.05, 0.14 if not gold else 0.5), m, loc=p, rot=(0, a, seed * 0.7), bevel=0.015, seg=1))
    return join("star", parts)


def bauble(name, c, r, m, rot=None, seg=40):
    """Glass ball with a crimped brass cap and a wire loop."""
    o = ball(name, r, m, seg=seg, rings=seg // 2 + 2)
    cap = lathe(name + "_cap", [(0.30 * r, 0.945 * r), (0.31 * r, 0.96 * r), (0.275 * r, 1.0 * r), (0.27 * r, 1.13 * r), (0.24 * r, 1.17 * r), (0, 1.17 * r)], BRASS(), seg=40,
                wobble=lambda t, R, z: R * (1 + (0.05 * math.sin(20 * t) if z < 0.99 * r else 0.02 * math.sin(20 * t))))
    loop = tube(name + "_loop", [(0.13 * r * math.cos(a), 0, 1.27 * r + 0.13 * r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 17)[:-1]], 0.022 * r, BRASS(), seg=6, closed=True)
    j = join(name, [o, cap, loop])
    j.data.shade_smooth()
    j.location = c
    if rot is not None:
        j.rotation_mode = "QUATERNION"; j.rotation_quaternion = rot
    return j


def bow(name, p, r, m, width=0.5, up=UP, seed=0, tails=0.0, loops=4, flat=0.55):
    """A tied ribbon bow. r = length of a loop; tails = length of the two ends."""
    q = random.Random(seed)
    up = Vector(up).normalized()
    e1 = up.orthogonal().normalized()
    if abs(up.z) < 0.9:
        e1 = up.cross(UP).normalized()
    e2 = up.cross(e1)
    parts = []
    a0 = q.random() * 0.3 if abs(up.z) < 0.9 else q.random() * 3
    for k in range(loops):
        a = a0 + (math.pi * k if loops == 2 else 2 * math.pi * k / loops + q.uniform(-0.15, 0.15))
        d = e1 * math.cos(a) + e2 * math.sin(a)
        w = up.cross(d)
        L = r * q.uniform(0.92, 1.08)
        pts = []
        for i in range(29):
            t = 2 * math.pi * i / 28
            x = L * (0.5 - 0.5 * math.cos(t))
            h = L * flat * math.sin(t) * (0.35 + 0.65 * math.sin(t / 2) ** 1.5) * (0.62 if math.sin(t) < 0 else 1.0)
            pts.append(Vector(p) + d * x + up * (h + 0.30 * L * (x / L) + 0.04 * r))
        ww = [width * (0.34 + 0.66 * min(1, math.sin(math.pi * i / 28) * 1.7)) for i in range(29)]
        parts.append(ribbon_strip(name, pts, w, ww, m, thick=0.03 * r))
    for s in range(2 if tails else 0):
        a = a0 + math.pi * (s + 0.45) + q.uniform(-0.2, 0.2)
        d = e1 * math.cos(a) + e2 * math.sin(a)
        if abs(up.z) < 0.9:
            d = (Vector((0.45 * (1 if s else -1), 0, -1))).normalized()
        w = up.cross(d).normalized()
        n = 24
        pts = [Vector(p) + d * tails * i / n + up * (0.05 * r + 0.16 * r * math.sin(i / n * 7 + s) * (i / n) + (0.10 * r * (1 - i / n))) for i in range(n + 1)]
        parts.append(ribbon_strip(name, pts, w, [width * (0.4 + 0.6 * min(1, i / n * 5)) for i in range(n + 1)], m, thick=0.03 * r))
    knot = ball(name, width * 0.42, m, loc=Vector(p) + up * 0.09 * r, seg=16, rings=10, scale=(1.0, 0.9, 0.8))
    parts.append(knot)
    o = join(name, parts)
    o.data.shade_smooth()
    return o


def gift(name, size, loc, rz, paper, ribbon, rw=0.45, bow_r=1.2, seed=0, flap=True, tag=None, bow_loops=6, tails=1.4, twine=False):
    """A wrapped present standing at loc (centre of its underside), with folded paper ends, crossed ribbon and a bow."""
    sx, sy, sz = size
    parts = []
    b = box(name, size, paper, loc=(0, 0, sz / 2), bevel=0.07, seg=3)
    kit.box_uv(b, 1.0, 0, offset=(0.13 * seed, 0.31 * seed))
    kit.jitter(b, 0.03, 2.5, seed)
    parts.append(b)
    if flap:   # envelope folds on the end that faces -Y
        y = -sy / 2 - 0.012
        a = 0.46 * min(sx, sz)
        fl = outline(name + "_flap", [(-sx / 2 + 0.07, sz * 0.03), (sx / 2 - 0.07, sz * 0.03), (sx / 2 - a, sz * 0.56), (-sx / 2 + a, sz * 0.56)], 0.02, paper, loc=(0, y - 0.012, 0), bevel=0.008, seg=1)
        for s in (-1, 1):
            parts.append(outline(name + "_side", [(s * (sx / 2 - 0.05), sz * 0.05), (s * (sx / 2 - 0.05), sz * 0.95), (s * (sx / 2 - a * 0.9), sz * 0.5)][::s], 0.016, paper, loc=(0, y, 0), bevel=0.006, seg=1))
        parts.append(fl)
        parts.append(box(name + "_tape", (0.62, 0.006, 0.30), pm("tape", "#cfc3a0", 0.15), loc=(sx * 0.13, y - 0.034, sz * 0.55), rot=(0, 0.06, 0), bevel=0))
    t = 0.022
    if not twine:
        def band(a, b, w):   # ribbon around the box in the plane spanned by axis a and Z
            h = size[a] / 2 + 0.03
            P = [(-h, 0), (-h, sz), (h, sz), (h, 0)]
            path = []
            for (x0, z0), (x1, z1) in zip(P, P[1:]):
                for i in range(12):
                    path.append((x0 + (x1 - x0) * i / 12, z0 + (z1 - z0) * i / 12))
            path.append(P[-1])
            pts = [((x, 0, z + (0.03 if z > sz - 1e-6 else 0)) if a == 0 else (0, x, z + (0.03 if z > sz - 1e-6 else 0))) for x, z in path]
            return ribbon_strip(name + "_band", pts, (0, 1, 0) if a == 0 else (1, 0, 0), w, ribbon, thick=t)
        off = 0.0
        parts += [band(0, 1, rw), band(1, 0, rw)]
        parts.append(bow(name + "_bow", (0, 0, sz + 0.05), bow_r, ribbon, width=rw * 1.25, seed=seed, tails=tails, loops=bow_loops))
    else:
        for off in (-0.045, 0.045):
            for a in (0, 1):
                h = size[a] / 2 + 0.045
                pts = [(-h, 0), (-h, sz + 0.045), (h, sz + 0.045), (h, 0)]
                P3 = [((x, off, z) if a == 0 else (off, x, z)) for x, z in pts]
                parts.append(tube(name + "_twine", P3, 0.045, ribbon, seg=8))
        for k in range(4):
            a = 0.6 + k * math.pi / 2 + 0.3 * (k % 2)
            d = Vector((math.cos(a), math.sin(a), 0)); L = bow_r * (1 if k % 2 else 0.85)
            pts = [Vector((0, 0, sz + 0.09)) + d * L * (0.5 - 0.5 * math.cos(u)) + (d.cross(UP)) * L * 0.30 * math.sin(u) + UP * 0.35 * L * math.sin(u / 2) for u in np.linspace(0, 2 * math.pi, 20)] if k < 2 else \
                  [Vector((0, 0, sz + 0.09)) + d * L * u + d.cross(UP) * 0.18 * math.sin(u * 6) + UP * (0.12 * math.sin(u * 3.1)) for u in np.linspace(0, 1, 14)]
            parts.append(tube(name + "_twb", pts, 0.05, ribbon, seg=8))
        parts.append(ball(name + "_knot", 0.13, ribbon, loc=(0, 0, sz + 0.10), seg=12, rings=8))
    o = join(name, parts)
    o.location = loc; o.rotation_euler = (0, 0, rz)
    made = [o]
    if tag:
        tex, at, ry, w = tag
        g = tag_card(name + "_tag", tex, w)
        bpy.context.view_layer.update()
        mw = Matrix.Translation(loc) @ Matrix.Rotation(rz, 4, "Z")
        g.matrix_world = mw @ Matrix.Translation(at) @ Matrix.Rotation(math.radians(-6), 4, "X") @ Matrix.Rotation(ry, 4, "Y")
        hole = g.matrix_world @ Vector((-0.414 * w, -0.02, 0))
        knot = mw @ Vector((0.0 if not twine else 0.05, -0.1, sz + 0.1))
        edge = mw @ Vector((at[0] * 0.35, -sy / 2 - 0.05, sz + 0.03))
        s = tube(name + "_string", [knot, (knot + edge) / 2 + UP * 0.08, edge, (edge + hole) / 2 + Vector((-0.03, -0.02, 0)), hole], 0.022, pm("string", "#b98d3c", 0.5), seg=6, smooth_steps=6)
        made += [g, s]
    return made


def tag_card(name, tex, w):
    h = w * 420 / 720
    k = lambda x, y: ((x / 720 - 0.5) * w, (0.5 - y / 420) * h)
    pts = [k(96, 414), k(690, 414), k(714, 390), k(714, 30), k(690, 6), k(96, 6), k(8, 120), k(8, 300)]
    m = new_mat("card_" + tex); g = Nodes(m)
    g.out(Base_Color=g.image(tex, g.uv()).outputs[0], Roughness=0.62)
    m2 = pm("card_edge", "#d9c9a5", 0.7)
    o = outline(name, pts, 0.035, m, bevel=0.006, seg=1, face_uv=(-w / 2, -h / 2, w / 2, h / 2))
    return o


NEAR = []        # objects that stand so close to the window that they get their own layer


def build_near():
    """The lost bauble and the presents that stand nearest."""
    global NEAR
    gold = satin("ribbon_gold", "#c08a35", 0.22)
    red = satin("ribbon_red", "#8f1016")
    cream = satin("ribbon_cream", "#d9c39a")
    green = paper_mat("wrap_green", "lobby_wrap_green", 0.24, gold=True)
    creamp = paper_mat("wrap_cream", "lobby_wrap_cream", 0.23, rough=0.4)
    kr = kraft_mat()
    tw = new_mat("twine"); g = Nodes(tw)
    u, v, _ = g.xyz(g.uv())
    tw = g.out(Base_Color=g.mix(g.map(g.f("FRACT", g.f("ADD", g.f("MULTIPLY", u, 3.0), v)), 0.45, 0.55), "#e9dcc0", "#a3161c"), Roughness=0.8)
    a = gift("near_green", (5.4, 4.6, 4.2), (-8.2, 17.8, 0), 0.30, green, red, 0.62, 1.75, seed=2, tag=("lobby_tag_porter", (1.55, -2.52, 2.75), 0.16, 2.3), bow_loops=6, tails=2.3)
    b = gift("near_kraft", (3.0, 2.5, 1.9), (-3.95, 16.4, 0), -0.22, kr, tw, 0.2, 0.85, seed=5, tag=("lobby_tag_cat", (0.35, -1.42, 0.98), -0.10, 1.95), twine=True)
    # a sprig of fir under the twine
    sp = inst("near_sprig", SPRIGS[0], (-3.9, 16.25, 2.02), (0.1, 0.05, 2.6), 0.55)
    c = gift("near_cream", (3.3, 3.0, 5.6), (-11.6, 20.6, 0), -0.35, creamp, gold, 0.5, 1.4, seed=3, bow_loops=6, tails=1.8)
    m = bauble_mat("lost_bauble", "#c01019", 0.018)
    g = Nodes(m); o = g.obj()       # fingerprints and dust on the glass
    dust = g.map(g.noise(o, 7.0, 5, 0.7), 0.5, 0.8)
    g.out(Coat_Roughness=g.f("ADD", 0.012, g.f("MULTIPLY", dust, 0.10)), Roughness=g.f("ADD", 0.02, g.f("MULTIPLY", dust, 0.05)))
    q = Vector((0.62, 0.25, 0.60)).normalized().to_track_quat("Z", "Y")
    d = bauble("near_bauble", BAUBLE, 0.72, m, q, seg=128)
    top = BAUBLE + q @ Vector((0, 0, 0.72 * 1.36))
    # its hanger of red thread, fallen beside it
    th = tube("near_thread", [top, top + Vector((0.12, -0.02, 0.10)), top + Vector((0.45, -0.10, -0.35)), Vector((2.75, 12.2, 0.03)), Vector((3.2, 11.7, 0.03)), Vector((2.9, 11.2, 0.03)), Vector((2.45, 11.6, 0.035)), Vector((2.7, 12.2, 0.05)), top + Vector((0.42, -0.14, -0.38)), top], 0.016, pm("thread", "#c99a45", 0.4, 0.6), seg=6, smooth_steps=10)
    NEAR = a + b + [sp, d, th]
    return NEAR


PILE = [      # ribbon, size, x, y, angle, height it stands on, paper. Low ones on the right, so that the first view shows the tree
    ("cream", (8.5, 6, 6.5), -17.5, 24.0, 0.08, 0, "red"), ("gold", (5, 5, 8.5), -12.4, 26.4, -0.2, 0, "stripe"), ("red", (4.4, 4.0, 2.3), -7.6, 27.6, 0.3, 0, "cream"),
    ("green", (5.5, 5, 5.5), -24.5, 24.0, 0.3, 0, "cream"), ("red", (9, 6, 4.5), -31.5, 27.0, -0.2, 0, "green"), ("red", (4.5, 4.5, 3.0), -20.6, 20.4, -0.35, 0, "kraft"),
    ("gold", (3.0, 3.0, 2.8), -6.0, 32.6, 0.6, 0, "red"), ("green", (6, 6, 9), -26, 29.5, 0.1, 0, "stripe"), ("gold", (3.6, 3.2, 2.3), -14.6, 20.2, 0.45, 0, "stripe"), ("gold", (4, 3.4, 2.6), -20.4, 20.3, 0.1, 3.05, "green")]
HATBOX = (-28.6, 21.2)


def build_presents():
    """The rest of the pile under the tree."""
    gold, red, cream = (bpy.data.materials[n] for n in ("ribbon_gold", "ribbon_red", "ribbon_cream"))
    green = satin("ribbon_green", "#174d33")
    P = dict(green=bpy.data.materials["wrap_green"], cream=bpy.data.materials["wrap_cream"], stripe=paper_mat("wrap_stripe", "lobby_wrap_stripe", 0.2, gold=True), red=paper_mat("wrap_red", "lobby_wrap_red", 0.22, gold=True), kraft=bpy.data.materials["kraft"])
    ribbons = dict(gold=gold, red=red, cream=cream, green=green)
    for i, (r, s, x, y, a, z, p) in enumerate((k[0], *k[1:6], k[6]) for k in PILE):
        r = ribbons[r]
        gift(f"present{i}", s, (x, y, z), a, P[p], r, rw=0.13 * min(s[0], s[1]) + 0.08, bow_r=0.30 * min(s[0], s[1]) + 0.35, seed=i + 7, bow_loops=6, tails=0.34 * s[0])
    # a round hat box
    hb = lathe("hatbox", [(0, 0), (3.0, 0), (3.05, 0.06), (3.05, 3.1), (3.25, 3.12), (3.28, 3.2), (3.28, 4.3), (3.2, 4.4), (0, 4.45)], P["cream"], seg=64, loc=(*HATBOX, 0), uv=(19, 1.0))
    bow("hatbow", (*HATBOX, 4.5), 1.7, red, width=0.85, seed=3, tails=2.4, loops=6)
    ribbon_strip("hatband", [(HATBOX[0] + 3.31 * math.cos(a), HATBOX[1] + 3.31 * math.sin(a), 3.75) for a in np.linspace(0, 2 * math.pi, 65)], (0, 0, 1), 0.7, red, thick=0.03)


def build_carpet():
    W, D = 42.0, 34.0
    o = box("carpet", (W, D, 0.22), carpet_mat(W, D), loc=(13.0, 42.5, 0.11), bevel=0.08, seg=2)
    r = np.random.default_rng(3)
    N = 9000
    x = r.random(N) * W - W / 2
    x = np.round(x / 0.42) * 0.42 + r.normal(0, 0.12, N)       # knotted into tassels
    P = np.zeros((N, 5, 3))
    for k in range(5):
        t = k / 4
        P[:, k, 0] = 13 + x + r.normal(0, 0.05, N) * t * 2 + 0.12 * np.sin(x * 3) * t
        P[:, k, 1] = 42.5 - D / 2 - 1.5 * t + r.normal(0, 0.04, N)
        P[:, k, 2] = 0.14 * (1 - t) ** 1.5 + 0.03 + r.random(N) * 0.05
    hair("fringe", P, 0.022, pm("fringe", "#c98a1c", 0.5, Sheen_Weight=0.4))


RUG = Vector((2.7, 44.4, 0.22)); RUG_R = (10.6, 7.6)


def rug_height(x, y):
    """A deep sheepskin; the cat has slept a dent into it."""
    e = np.sqrt((x / RUG_R[0]) ** 2 + (y / RUG_R[1]) ** 2)
    d = np.sqrt(((x + 0.3) / 7.2) ** 2 + ((y - 0.2) / 5.0) ** 2)
    edge = np.clip((1 - e) / 0.22, 0, 1)
    return edge ** 0.6 * (0.30 + 0.26 * np.clip((d - 0.55) / 0.5, 0, 1) ** 1.3)


def build_rug():
    r = np.random.default_rng(9)
    n, k = 72, 24
    A, Rr = np.meshgrid(np.linspace(0, 2 * math.pi, n, endpoint=False), np.linspace(0, 1, k))
    wob = 1 + 0.05 * np.sin(3 * A + 1) + 0.035 * np.sin(7 * A)
    x, y = Rr * wob * RUG_R[0] * np.cos(A), Rr * wob * RUG_R[1] * np.sin(A)
    z = rug_height(x, y)
    V = np.stack([x + RUG.x, y + RUG.y, z + RUG.z], -1).reshape(-1, 3)
    i = (np.arange(k - 1)[:, None] * n + np.arange(n)[None]).ravel(); j = (np.arange(k - 1)[:, None] * n + (np.arange(n)[None] + 1) % n).ravel()
    npmesh("rug_skin", V, np.stack([i, i + n, j + n, j], -1), pm("rug_skin", "#8f7c5e", 0.9), smooth=True)
    N = 260000
    a, q = r.random(N) * 2 * math.pi, np.sqrt(r.random(N))
    wob = 1 + 0.05 * np.sin(3 * a + 1) + 0.035 * np.sin(7 * a)
    x, y = q * wob * RUG_R[0] * np.cos(a), q * wob * RUG_R[1] * np.sin(a)
    z = rug_height(x, y)
    # locks: neighbouring hairs lean the same way; in the dent they lie flat, swirling
    from mathutils import noise as mn
    gx = np.array([[mn.noise_vector(Vector((i * 0.18, j * 0.18, 0))) for i in range(151)] for j in range(121)])
    lean = gx[np.clip(np.round((y + 9) / 0.2 + r.normal(0, 0.35, N)), 0, 120).astype(int), np.clip(np.round((x + 13) / 0.2 + r.normal(0, 0.35, N)), 0, 150).astype(int)]
    d = np.sqrt(((x + 0.3) / 7.2) ** 2 + ((y - 0.2) / 5.0) ** 2)
    inn = np.clip(1.15 - d, 0, 1)[:, None]
    out = np.stack([np.cos(a), np.sin(a), np.zeros(N)], -1) * (q ** 3)[:, None]
    sw = np.stack([-(y - 0.2) / 5, (x + 0.3) / 7.2, np.zeros(N)], -1)
    D = lean * 1.1 + out * 0.9 + sw * inn * 1.6 + np.array((0, 0, 1.0)) * (0.95 - 0.70 * inn)
    D /= np.linalg.norm(D, axis=1, keepdims=True)
    ln = (0.62 + 0.32 * r.random(N)) * (1 - 0.25 * inn[:, 0])
    ln = ln * np.clip(0.95 + 1.5 * lean[:, 0] * (1 - 0.7 * inn[:, 0]), 0.45, 1.9)      # shaggy locks
    P = np.zeros((N, 6, 3))
    curl = r.random(N) * 6.28
    for m in range(6):
        t = m / 5
        P[:, m] = np.stack([x + RUG.x, y + RUG.y, z + RUG.z], -1) + D * (ln * t)[:, None]
        P[:, m, 0] += 0.05 * np.sin(curl + t * 7) * t; P[:, m, 1] += 0.05 * np.cos(curl + t * 7) * t
        P[:, m, 2] -= 0.28 * t * t * ln
    m = new_mat("sheepskin"); g = Nodes(m)
    v = g.n("Attribute", attribute_name="tint").outputs["Fac"]
    g.out(Base_Color=g.mix(v, "#a78d66", "#e6d5b2"), Roughness=0.6, Sheen_Weight=0.4)
    hair("sheepskin", P, np.linspace(0.017, 0.005, 6), m, attrs={"tint": np.clip(0.35 + 0.35 * r.random(N) + lean[:, 2] * 0.5, 0, 1)})
    # black cat hairs left behind
    N = 260
    a, q = r.random(N) * 6.28, np.sqrt(r.random(N))
    x, y = -0.3 + q * 6.4 * np.cos(a), 0.2 + q * 4.4 * np.sin(a)
    base = np.stack([x + RUG.x, y + RUG.y, rug_height(x, y) + RUG.z + 0.42 + 0.12 * r.random(N)], -1)
    th = r.random(N) * 6.28
    P = np.stack([base + np.stack([np.cos(th + 0.9 * t) * 1.0 * t, np.sin(th + 0.9 * t) * 1.0 * t, 0.15 * np.sin(t * 3 + th)], -1) for t in np.linspace(0, 1, 6)], 1)
    hair("cat_hairs", P, 0.016, pm("cat_hair", "#0b0908", 0.4))


def flame_image(seed, n=320):
    """A tongue-shaped blaze as linear RGB, from domain-warped noise."""
    from mathutils import noise as mn
    r = random.Random(seed * 7 + 3)
    N = n // 4
    off = seed * 17.3
    def field(f, oct_, sx, sy, dz):     # coarse noise grid, interpolated
        m = 64
        g = np.array([[mn.fractal(Vector((x / m * sx + off, y / m * sy + off, dz)), 1.0, 2.0, oct_) for x in range(m + 1)] for y in range(m + 1)], "f")
        yy, xx = np.meshgrid(np.linspace(0, m - 1e-3, n), np.linspace(0, m - 1e-3, n), indexing="ij")
        a, b = yy.astype(int), xx.astype(int); fy, fx = yy - a, xx - b
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        return (g[a, b] * (1 - fx) + g[a, b + 1] * fx) * (1 - fy) + (g[a + 1, b] * (1 - fx) + g[a + 1, b + 1] * fx) * fy
    v, u = np.meshgrid(np.linspace(0, 1, n), np.linspace(-1, 1, n), indexing="ij")
    w1, w2 = field(1, 3, 3.0, 2.2, 1.7), field(1, 5, 7.0, 3.0, 5.1)
    uu = u + 0.42 * w1 * v ** 0.8 + 0.20 * w2 * v ** 0.7
    H = np.zeros((n, n), "f")
    for k in range(9):                   # separate tongues
        c = -0.78 + 1.56 * k / 8 + r.uniform(-0.07, 0.07)
        hgt = (0.42 + 0.55 * math.exp(-(c / 0.45) ** 2)) * r.uniform(0.62, 1.02)
        wd = 0.17 * r.uniform(0.75, 1.3)
        t = np.clip(v / hgt, 0, 1)
        half = wd * (0.55 + 0.9 * np.sin(np.pi * np.clip(t, 0, 1) ** 0.6)) * (1 - t) ** 0.65 + 1e-4
        d = np.abs(uu - c * (1 - 0.25 * t)) / half
        H = np.maximum(H, np.clip(1 - d, 0, 1) ** 0.7 * (1 - t ** 2) * (v < hgt))
    w3 = field(1, 6, 12.0, 4.0, 9.3)
    H = np.clip(H * np.clip(0.85 + 0.9 * w2 + 0.5 * w3, 0.0, 1.4), 0, 1) ** 1.25
    H *= np.clip(v / 0.04, 0, 1)
    H = np.clip(H, 0, 1)
    ramp = np.array([(0, 0, 0), (0.26, 0.055, 0.001), (0.72, 0.27, 0.006), (1.00, 0.58, 0.030), (1.12, 0.92, 0.16)])
    x = np.linspace(0, 1, 5)
    rgb_ = np.stack([np.interp(H, x, ramp[:, k]) for k in range(3)], -1)
    im = bpy.data.images.new(f"flame{seed}", n, n, float_buffer=True); im.colorspace_settings.name = "Linear Rec.709"
    b = np.ones((n, n, 4), "f"); b[..., :3] = rgb_
    im.pixels.foreach_set(b.ravel()); im.update()
    return im


def build_fireplace():
    pal = pale_marble()
    dk = bpy.data.materials["dark_wood"]
    fx, fy = FIRE.x, FIRE.y
    X0, X1 = -5.0, 23.5
    B = lambda n, s, l, m, b=0.12, **k: box(n, s, m, loc=l, bevel=b, seg=3, **k)
    ow, oh = 16.0, 14.5            # opening
    wp = bpy.data.materials["wallpaper"]
    # chimney block, with a hole for the hearth
    B("block_l", (fx - ow / 2 - X0, 12, 65), ((X0 + fx - ow / 2) / 2, fy + 6, 32.5), wp, 0.0)
    B("block_r", (X1 - fx - ow / 2, 12, 65), ((X1 + fx + ow / 2) / 2, fy + 6, 32.5), wp, 0.0)
    B("block_t", (ow, 12, 65 - oh), (fx, fy + 6, oh + (65 - oh) / 2), wp, 0.0)
    for x in (X0 + 1.0, X1 - 1.0):     # corner pilasters up to the ceiling
        B("pilaster", (2.6, 1.6, 60), (x, fy - 0.6, 30), dk, 0.25)
        for z, w in ((1.2, 3.4), (22, 3.2), (57, 3.6), (59, 4.2)):
            B("pilaster_ring", (w, 2.4, 1.4), (x, fy - 0.8, z), dk, 0.3)
    B("block_wain", (X1 - X0, 0.8, 1.6), ((X0 + X1) / 2, fy - 0.2, 0.8), dk, 0.2)
    B("block_cornice", (X1 - X0 + 3, 4, 3), ((X0 + X1) / 2, fy + 0.2, 61.5), dk, 0.5)
    # firebox
    br = new_mat("sooty_brick"); g = Nodes(br); px, py, pz = g.xyz(g.pos())
    bt = g.n("TexBrick", {"Vector": g.vec(g.f("ADD", px, py), pz), "Color1": "#5a3524", "Color2": "#3e2318", "Mortar": "#4c443a", "Scale": 1.0, "Mortar Size": 0.09, "Mortar Smooth": 0.3, "Brick Width": 2.7, "Row Height": 1.15})
    n = g.noise(g.pos(), 1.7, 5, 0.65)
    soot = g.f("ADD", g.map(pz, 2.0, 15.0), g.f("MULTIPLY", g.f("SUBTRACT", g.noise(g.pos(), 0.3, 4), 0.5), 0.9))
    g.out(Base_Color=g.mix(g.map(soot, 0.05, 0.85, 0.15, 0.96), g.mix(g.f("MULTIPLY", n, 0.5), bt.outputs[0], "#2a100a"), "#080504"), Roughness=0.9, Normal=g.bump(g.f("ADD", g.f("SUBTRACT", 1.0, bt.outputs[1]), g.f("MULTIPLY", n, 0.4)), 0.8, 0.15))
    kw = dict(uv=5.0)
    B("fb_back", (ow + 1, 0.4, oh + 1), (fx, fy + 7.4, oh / 2), br, 0.0, **kw)
    for s in (-1, 1):
        o = B("fb_side", (0.4, 8.2, oh + 1), (fx + s * (ow / 2 + 0.1) - s * 0.9, fy + 4, oh / 2), br, 0.0, **kw)
        o.rotation_euler = (0, 0, s * 0.22)
    B("fb_floor", (ow, 8, 0.4), (fx, fy + 4, 0.75), br, 0.0, **kw)
    B("fb_top", (ow, 9, 0.4), (fx, fy + 4.6, oh - 0.12), pm("soot", "#0c0908", 0.9), 0.0)
    # surround
    B("hearth", (25, 6.5, 0.9), (fx, fy - 2.6, 0.45), pal, 0.2)
    for s in (-1, 1):
        x = fx + s * (ow / 2 + 2.0)
        B("leg", (3.8, 2.6, 16.7), (x, fy - 1.0, 9.1), pal, 0.2)
        B("leg_in", (2.4, 0.8, 11), (x, fy - 2.45, 9.1), pal, 0.35)
        B("leg_foot", (4.6, 3.4, 1.8), (x, fy - 1.2, 1.7), pal, 0.3)
        B("leg_cap", (4.4, 3.2, 1.0), (x, fy - 1.1, 16.1), pal, 0.3)
        lathe("rosette", [(1.25, 0), (1.3, 0.2), (0.9, 0.35), (0.75, 0.2), (0.4, 0.45), (0, 0.55)], pal, seg=32, loc=(x, fy - 2.4, 17.9), rot=(math.pi / 2, 0, 0), wobble=lambda t, R, z: R * (1 + 0.10 * math.sin(8 * t) * (R > 0.6)))
        for k in range(4):
            tube("flute", [(x - 0.75 + 0.5 * k, fy - 2.92, 4.4), (x - 0.75 + 0.5 * k, fy - 2.92, 13.9)], 0.16, pal, seg=8)
    B("lintel", (ow + 8, 2.6, 4.2), (fx, fy - 1.0, oh + 2.5), pal, 0.2)
    B("frieze", (ow - 1.5, 0.7, 2.2), (fx, fy - 2.45, oh + 2.6), pal, 0.3)
    B("arch_trim", (ow + 0.8, 0.8, 0.7), (fx, fy - 2.35, oh + 0.35), pal, 0.2)
    B("shelf_a", (ow + 9.4, 4.0, 0.8), (fx, fy - 1.5, 19.5), pal, 0.3)
    B("shelf_b", (ow + 11, 5.0, 0.8), (fx, fy - 1.9, 20.3), pal, 0.25)
    # overmantel mirror in a gold frame
    zc, mw, mh = 38.5, 15.0, 25.0
    G = GOLD()
    pts = [(-mw / 2, -mh / 2), (mw / 2, -mh / 2), (mw / 2, mh / 2 - 4)] + [(mw / 2 * math.cos(a), mh / 2 - 4 + 4 * math.sin(a)) for a in np.linspace(0, math.pi, 18)[1:-1]] + [(-mw / 2, mh / 2 - 4)]
    outline("mirror", pts, 0.2, pm("mirror", "#c9cdd0", 0.02, 1.0), loc=(fx, fy - 0.5, zc))
    loop = [(fx + x, fy - 0.7, zc + z) for x, z in pts]
    dense = []
    for a, b in zip(loop, loop[1:] + loop[:1]):
        m = max(1, int(math.dist(a, b) / 0.8))
        dense += [tuple(a[i] + (b[i] - a[i]) * k / m for i in range(3)) for k in range(m)]
    tube("frame", dense, 0.75, G, seg=10, closed=True)
    tube("frame2", [(p[0], p[1] - 0.35, p[2]) for p in dense], 0.35, G, seg=8, closed=True)
    ball("crest", 1.6, G, loc=(fx, fy - 0.9, zc + mh / 2 + 0.8), scale=(1.6, 0.5, 0.9))
    for s in (-1, 1):
        ball("crest2", 1.0, G, loc=(fx + s * 2.6, fy - 0.8, zc + mh / 2 + 0.1), scale=(1.5, 0.5, 0.7))
    # fire basket and logs
    iron = pm("iron", "#141210", 0.5, 0.8)
    for k in range(9):
        tube("grate", [(fx - 5 + k * 1.25, fy + 1.0, 1.0), (fx - 5 + k * 1.25, fy + 1.0, 3.2)], 0.14, iron, seg=6)
    for z in (1.4, 3.0):
        tube("grate_h", [(fx - 5.5, fy + 1.0, z), (fx + 5.5, fy + 1.0, z)], 0.17, iron, seg=6)
    for s in (-1, 1):
        lathe("andiron", [(0.7, 0.9), (0.3, 1.4), (0.28, 4.2), (0.5, 4.5), (0.75, 5.1), (0.5, 5.8), (0, 6.0)], BRASS(), seg=20, loc=(fx + s * 6.0, fy + 0.2, 0))
    log = new_mat("log"); g = Nodes(log)
    o = g.obj(); n = g.noise(g.scale(o, (0.4, 2, 2)), 1.6, 5, 0.65, 0.6)
    crack = g.map(g.noise(g.scale(o, (1, 1, 0.3)), 1.6, 5, 0.75, 0.2), 0.52, 0.66)
    e = g.mix(crack, "#000000", (1.0, 0.26, 0.02, 1))
    g.out(Base_Color=g.mix(n, "#0d0806", "#3a2416"), Roughness=0.9, Emission_Color=e, Emission_Strength=3.0, Normal=g.bump(n, 0.8, 0.3))
    log.cycles.emission_sampling = "NONE"
    for (x, y, z, l, r, rz, ry) in ((0, 3.2, 2.0, 10, 1.05, 0.06, 0.0), (-1.0, 5.0, 2.2, 9, 1.1, -0.1, 0.03), (0.4, 4.0, 3.9, 9, 0.95, 0.24, -0.10), (1.4, 4.2, 5.2, 6.5, 0.75, -0.5, 0.30)):
        o = lathe("log", [(0, -l / 2), (r * 0.9, -l / 2), (r, -l / 2 + 0.15), (r, 0), (r * 0.95, l / 2 - 0.15), (r * 0.85, l / 2), (0, l / 2)], log, seg=18, loc=(fx + x, fy + y, z), rot=(0, math.pi / 2 + ry, rz), wobble=lambda t, R, z: R * (1 + 0.06 * math.sin(3 * t + z)))
        lightgroup(o, "fire")
    lightgroup(ball("embers", 1.0, log, loc=(fx, fy + 4, 1.1), scale=(5.5, 2.8, 0.5)), "fire")
    # flames: painted from turbulent noise, five sheets deep, each one adds its light
    for k, (y, w, h, e) in enumerate(((1.9, 13.0, 9.5, 0.9), (2.9, 14.5, 13.5, 1.5), (3.9, 15.0, 15.5, 1.9), (5.0, 14.5, 14.5, 1.7))):
        im = flame_image(k)
        fm = new_mat(f"flame{k}"); g = Nodes(fm)
        t = g.n("TexImage", {0: g.uv()}); t.image = im; t.extension = "CLIP"
        em = g.n("Emission", {"Color": t.outputs[0], "Strength": e}); ad = g.n("AddShader", {0: g.n("BsdfTransparent").outputs[0], 1: em.outputs[0]})
        fm.node_tree.links.new(ad.outputs[0], fm.node_tree.nodes["Material Output"].inputs["Surface"])
        fm.cycles.emission_sampling = "NONE"
        o = sheet("flame", w, h, fm, loc=(fx + (-0.4, 0.5, -0.2, 0.6)[k], fy + y, 1.9 + h / 2 + 0.35 * k), nx=1, ny=1)
        o.visible_shadow = o.visible_diffuse = False
        lightgroup(o, "fire")
    for x, z, e in ((-3.6, 4.6, 9000), (0.6, 6.8, 15000), (4.2, 4.4, 8500)):
        lamp("fire_lamp", "POINT", (fx + x, fy + 2.2, z), (1.0, 0.50, 0.155), e, "fire", size=1.6).visible_glossy = False     # the floor mirrors the flames, not the lamps
    # mantel shelf: garland, candles, stockings
    sy, zs = fy - 3.4, 20.7
    path = [(fx - 13.4, sy, zs + 0.3), (fx - 10, sy - 0.5, zs + 0.7), (fx - 6, sy - 0.8, zs + 0.4), (fx, sy - 0.8, zs + 0.8), (fx + 6, sy - 0.8, zs + 0.4), (fx + 10, sy - 0.5, zs + 0.7), (fx + 13.4, sy, zs + 0.3)]
    garland(catmull(path, 60), density=4.2, seed=3, lights=0.9, r=0.8, scale=1.25)
    for s in (-1, 1):
        garland(catmull([(fx + s * 13.2, sy - 0.1, zs + 0.2), (fx + s * 14.0, sy, 17.8), (fx + s * 13.9, sy + 0.4, 13.0), (fx + s * 14.1, sy + 0.4, 8.5)], 30), density=4.0, seed=5 + s, lights=0.8, r=0.7, scale=1.0)
        bow("mbow", (fx + s * 13.2, sy - 1.3, zs - 0.2), 1.9, bpy.data.materials["ribbon_red"], width=1.0, up=(0, -1, 0.1), loops=4, tails=4.0, seed=8 + s)
    for x, k in ((-8, "red"), (-3.8, "gold"), (0.3, "red"), (4.2, "cream"), (8.2, "red")):
        bauble("mb", (fx + x, sy - 1.5, zs + 0.1), 0.75, bauble_mat("mb_" + k, {"red": "#8e0a10", "gold": "#c78a2a", "cream": "#e0d2b4"}[k], 0.05))
    for x, h in ((-10.2, 4.2), (-8.2, 5.6), (8.0, 5.4), (10.0, 4.0)):
        candle((fx + x, fy - 1.6, zs), h, stick=2.2)
    cols = [("knit_red", "knit_cream"), ("knit_green", "knit_cream"), ("knit_cream", "knit_red"), ("knit_red", "knit_cream")]
    for k, x in enumerate((-6.2, -2.1, 2.1, 6.2)):
        stocking((fx + x, fy - 4.75, 19.7), *cols[k], seed=k, s=1.0 if k != 2 else 0.72)


def stocking(p, body, cuff, seed=0, s=1.0):
    a, b = lib(body), lib(cuff)
    leg = tube("stocking", [(0, 0, -0.6), (0.02, 0, -2.2), (0.0, 0, -3.8), (-0.12, 0, -4.9), (-0.75, 0, -5.8), (-1.75, 0, -6.05), (-2.55, 0, -6.0)], lambda t: 1.08 - 0.10 * math.sin(t * 6) - (0.55 * max(0, (t - 0.86) / 0.14) ** 2), a, seg=24, smooth_steps=6, uv=2.4)
    for l in leg.data.uv_layers[0].data:
        l.uv = (l.uv[1] * 3, l.uv[0])
    cf = lathe("stocking_cuff", [(1.05, -1.9), (1.28, -1.8), (1.34, -1.0), (1.30, -0.1), (1.15, 0.08), (0.95, 0.0)], b, seg=28, uv=(3, 2.4))
    lp = tube("stocking_loop", [(0.7, 0, 0), (0.75, 0, 0.7), (0.95, 0, 0.75), (0.95, 0, 0)], 0.1, a, seg=6, smooth_steps=5)
    o = join("stocking", [leg, cf, lp])
    o.data.transform(Matrix.Diagonal((s, s * 0.62, s, 1)))
    o.location = p
    o.rotation_euler = (0.03, 0.05 * math.sin(seed * 3), 0.12 * math.cos(seed * 5))
    return o


def candle(p, h, r=0.42, stick=0.0, energy=26, group="fire"):
    p = Vector(p)
    if stick:
        lathe("candlestick", [(1.1, 0), (1.1, 0.15), (0.35, 0.35), (0.22, 0.9), (0.4, 1.1), (0.2, 1.4), (0.25, stick - 0.3), (0.75, stick - 0.15), (0.75, stick), (0.4, stick)], BRASS(), seg=20, loc=p)
    p = p + UP * stick
    wax = pm("wax", "#e6d3a8", 0.45, Subsurface_Weight=0.4, Subsurface_Scale=0.4, Emission_Color="#ff9a40", Emission_Strength=0.0)
    lathe("candle", [(r, 0), (r, h - 0.1), (r * 0.9, h), (r * 0.5, h - 0.15), (0, h - 0.2)], wax, seg=18, loc=p)
    fm = glow_mat("candle_flame", (1.0, 0.56, 0.18, 1), 26.0)
    f = lathe("candle_flame", [(0.05, 0), (0.17, 0.2), (0.22, 0.42), (0.15, 0.75), (0.05, 1.1), (0, 1.25)], fm, seg=12, loc=p + UP * (h - 0.02), smooth=180)
    seen_by_camera_only(lightgroup(f, group), glossy=True)
    if energy:
        lamp("candle_lamp", "POINT", p + UP * (h + 0.55), (1.0, 0.50, 0.18), energy, group, size=0.2)


def build_furniture():
    dk = bpy.data.materials["dark_wood"]
    mah = wood("mahogany", "#2a0f08", "#6a3016", 0.22, axis=0)
    B = lambda n, s, l, m, b=0.12, **k: box(n, s, m, loc=l, bevel=b, seg=3, **k)
    # ---- grandfather clock
    cx, cy = 46.2, FAR_Y - 3.6
    B("clock_base", (9, 5, 9), (cx, cy, 4.5), mah, 0.3); B("clock_plinth", (10, 6, 1.6), (cx, cy, 0.8), mah, 0.3)
    B("clock_trunk", (6.6, 4, 20), (cx, cy, 19), mah, 0.3); B("clock_hood", (9.4, 5, 11), (cx, cy, 34.2), mah, 0.4)
    B("clock_glass", (4, 0.3, 15), (cx, cy - 2.1, 19), pm("clock_dark", "#060403", 0.05), 0.1)
    B("clock_cap", (10.6, 6, 1.0), (cx, cy, 40), mah, 0.3)
    for s in (-1, 1):
        ball("clock_horn", 1.6, mah, loc=(cx + s * 2.6, cy - 1.5, 41.5), scale=(1.5, 0.6, 0.8), rot=(0, s * 0.5, 0))
        ball("clock_fin", 0.7, BRASS(), loc=(cx + s * 4.4, cy - 1.5, 41.4)); tube("clock_col", [(cx + s * 4.2, cy - 2.7, 29.5), (cx + s * 4.2, cy - 2.7, 39)], 0.42, BRASS(), seg=10)
    ball("clock_fin", 1.0, BRASS(), loc=(cx, cy - 1.5, 43))
    dm = new_mat("dial"); g = Nodes(dm); im = g.image("lobby_dial", g.uv()).outputs[0]
    g.out(Base_Color=im, Roughness=0.4)
    disc = [(4.0 * math.cos(a), 4.0 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 48, endpoint=False)]
    outline("dial", disc, 0.2, dm, loc=(cx, cy - 2.75, 34.4), face_uv=(-4, -4, 4, 4))
    lathe("pendulum", [(0, -0.2), (1.35, -0.1), (1.4, 0.1), (0, 0.25)], BRASS(), seg=32, loc=(cx + 0.6, cy - 2.35, 14.5), rot=(math.pi / 2, 0, 0))
    tube("pendulum_rod", [(cx + 0.6, cy - 2.35, 15), (cx, cy - 2.35, 26)], 0.12, BRASS(), seg=6)
    lamp("clock_light", "SPOT", (cx - 5, cy - 16, 27), (1.0, 0.62, 0.32), 5000, "fire", size=0.5, at=(cx, cy, 34), spot_size=0.75, spot_blend=1.0)
    # ---- reception desk along the east wall, with bell, book, lamp; key rack behind it
    dx, y0, y1 = 53.0, 60.0, 90.0
    L = y1 - y0; ym = (y0 + y1) / 2
    B("desk", (6, L, 19), (dx, ym, 9.5), mah, 0.3); B("desk_top", (8, L + 2, 1.1), (dx, ym, 19.6), mah, 0.35)
    B("desk_foot", (6.8, L + 0.8, 1.8), (dx, ym, 0.9), mah, 0.3)
    for k in range(5):
        B("desk_panel", (0.8, L / 5 - 1.4, 12), (dx - 3.0, y0 + L / 10 + k * L / 5, 10.2), mah, 0.35)
    B("desk_end", (4.4, 0.8, 12), (dx, y0 - 0.1, 10.2), mah, 0.35)
    tube("desk_rail", [(dx - 4.4, y0, 3.2), (dx - 4.4, y1, 3.2)], 0.3, BRASS(), seg=10)
    br = BRASS()
    lathe("bell", [(1.9, 0), (2.0, 0.35), (1.8, 0.5), (1.75, 0.8), (1.65, 1.3), (1.2, 1.95), (0.5, 2.25), (0.25, 2.3), (0.25, 2.6), (0.4, 2.75), (0.25, 2.95), (0, 3.0)], br, seg=40, loc=(dx - 1.6, 65.0, 20.1)).scale = (1.5,) * 3
    B("ledger", (4, 5.5, 0.8), (dx - 0.4, 71.5, 20.6), pm("ledger", "#5c1015", 0.5), 0.12); B("ledger_p", (3.7, 5.2, 0.5), (dx - 0.4, 71.5, 21.1), pm("pages", "#dccca6", 0.7), 0.1)
    # brass lamp with a green glass shade; its light belongs to the "fire" group
    ly = 78.0
    lathe("desklamp", [(1.6, 0), (1.6, 0.4), (0.4, 0.8), (0.3, 5.2), (0.5, 5.4), (0, 5.5)], br, seg=20, loc=(dx, ly, 20.1))
    shade_m = pm("greenglass", "#0f5a38", 0.12, Emission_Color="#1f9a5c", Emission_Strength=0.55); shade_m.cycles.emission_sampling = "NONE"
    lightgroup(lathe("desklamp_shade", [(3.0, 0), (2.7, 1.0), (1.8, 1.9), (0.6, 2.3)], shade_m, seg=32, loc=(dx, ly, 24.6)), "fire")
    lamp("desk_lamp", "POINT", (dx, ly, 24.9), (1.0, 0.66, 0.34), 1500, "fire", size=0.5)
    # rack: pigeonholes with brass keys and tags
    rx = 64.9
    B("rack", (1.0, 24, 17), (rx, 76, 30.5), dk, 0.2)
    B("rack_top", (2.4, 26, 1.4), (rx - 0.4, 76, 39.6), mah, 0.3); B("rack_bot", (2.4, 25, 1.0), (rx - 0.4, 76, 21.8), mah, 0.2)
    q = random.Random(3)
    for i in range(9):
        B("rack_v", (1.9, 0.35, 17), (rx - 0.7, 64.4 + i * 2.9, 30.5), mah, 0.05)
    for j in range(5):
        z = 22.6 + j * 3.5
        B("rack_h", (1.9, 24, 0.3), (rx - 0.7, 76, z), mah, 0.05)
        for i in range(8):
            if q.random() < 0.8:
                y = 65.85 + i * 2.9
                tube("key", [(rx - 1.5, y, z + 2.7), (rx - 1.5, y, z + 1.2)], 0.12, br, seg=6)
                lathe("keybow", [(0.25, -0.08), (0.48, 0), (0.25, 0.08)], br, seg=14, loc=(rx - 1.5, y, z + 1.0), rot=(0, math.pi / 2, 0))
                ball("keytag", 0.45, pm("keytag", "#8d1016", 0.4), loc=(rx - 1.45, y + 0.15, z + 0.55), scale=(0.3, 0.7, 1.2), seg=10, rings=8)
    lamp("rack_light", "SPOT", (44, 66, 44), (1.0, 0.62, 0.30), 26000, "fire", size=1.0, at=(65, 76, 29), spot_size=0.95, spot_blend=1.0).visible_glossy = False
    lamp("desk_light", "SPOT", (36, 48, 36), (1.0, 0.62, 0.30), 26000, "fire", size=1.0, at=(51, 72, 17), spot_size=0.70, spot_blend=1.0).visible_glossy = False
    # ---- wing chair by the fire
    v = velvet("chair", "#7d1519")
    ch = []
    def cush(n, s, l, rot=(0, 0, 0), b=0.9):
        o = box(n, s, v, loc=l, rot=rot, bevel=b, seg=5)
        ch.append(o); return o
    cush("seat", (11, 10, 3.0), (0, 0, 7.0)); cush("seat_b", (12.6, 11, 3.6), (0, 0.3, 4.4), b=0.6)
    cush("back", (11.4, 2.8, 14.5), (0, 5.2, 13.4), (-0.13, 0, 0), b=1.3)
    for s in (-1, 1):
        cush("arm", (2.4, 10.5, 6.4), (s * 6.3, -0.2, 7.4), b=1.0)
        a = lathe("armroll", [(0, -5.3), (1.3, -5.2), (1.5, -4.9), (1.5, 4.9), (0, 5.0)], v, seg=20, loc=(s * 6.4, -0.3, 10.6), rot=(math.pi / 2, 0, 0)); ch.append(a)
        cush("wing", (1.8, 5.2, 9.0), (s * 5.9, 3.3, 15.4), (-0.13, 0, s * 0.18), b=0.85)
        for y in (-4.6, 5.0):
            ch.append(lathe("foot", [(0.45, 0), (0.7, 1.6), (0.9, 2.8)], mah, seg=12, loc=(s * 5.3, y, 0)))
    ch.append(ball("pillow", 3.0, lib("nordic"), loc=(0.6, 1.8, 11.2), scale=(1.15, 0.45, 1.0), rot=(-0.25, 0.2, 0.1), uv=(4, 2)))
    o = join("wingchair", ch); o.location = (50.0, 42.0, 0.0); o.rotation_euler = (0, 0, math.radians(-38)); o.scale = (0.85,) * 3
    kit.shade(o, 60)
    # wall sconces: far, small, warm
    for p in ((-6.0, 72.0, 30), (-30, FAR_Y - 2, 27), (-52, FAR_Y - 2, 27), (28, FAR_Y - 2, 27), (64, 98, 30), (64, 50, 30), (64, 26, 30), (-64, 30, 30)):
        p = Vector(p)
        lathe("sconce", [(0.2, -2.4), (0.9, -1.2), (0.3, -0.8), (1.0, 0), (0.9, 0.2)], br, seg=16, loc=p)
        candle(p + UP * 0.1, 2.4, r=0.45, energy=150)


def build_stairs():
    """Staircase along the west wall and a gallery across the far end, both with a lit garland."""
    dk = bpy.data.materials["dark_wood"]; mah = bpy.data.materials["mahogany"]
    red = bpy.data.materials["curtain"]
    n, y0, y1, z1 = 18, 22.0, 64.0, 34.0
    x0, x1 = -65.0, -47.0
    for k in range(n):
        y = y0 + (y1 - y0) * k / n; h = z1 * (k + 1) / n
        box("step", (x1 - x0, (y1 - y0) / n + 0.4, h), mah, loc=((x0 + x1) / 2, y + (y1 - y0) / n / 2, h / 2), bevel=0.15, uv=6)
        box("runner", (9, (y1 - y0) / n + 0.5, 0.2), red, loc=((x0 + x1) / 2, y + (y1 - y0) / n / 2, h + 0.1), bevel=0.05)
    prof = [(0.35, 0), (0.6, 0.3), (0.35, 0.8), (0.5, 2.2), (0.62, 3.0), (0.32, 5.2), (0.5, 6.6), (0.35, 7.4)]
    bal = lathe("baluster", prof, dk, seg=12).data
    bpy.data.objects.remove(bpy.data.objects["baluster"])
    for k in range(n * 2):
        t = (k + 0.5) / (n * 2)
        inst("baluster", bal, (x1 - 0.8, y0 + (y1 - y0) * t, z1 * (math.floor(t * n) + 1) / n))
    lathe("newel", [(1.5, 0), (1.5, 2), (1.0, 2.6), (1.0, 9), (1.4, 9.6), (0.9, 10.4), (1.5, 11.6), (0.9, 12.9), (0, 13.2)], mah, seg=24, loc=(x1 - 0.8, y0 - 1, 0))
    rail = [(x1 - 0.8, y0 - 1, 10.2), (x1 - 0.8, y1, z1 + 8.6)]
    tube("handrail", rail, 0.7, mah, seg=10)
    pts = []
    for k in range(6):
        for t in np.linspace(0, 1, 8, endpoint=False):
            s = (k + t) / 6
            pts.append((x1 - 0.2, y0 + (y1 - y0) * s, 10.4 + (z1 - 1.8) * s - 5.0 * t * (1 - t)))
    garland(pts, density=1.9, seed=11, lights=0.75, scale=1.4, r=0.9)
    box("landing", (18.4, 44, 2.4), dk, loc=((x0 + x1) / 2, y1 + 21, z1 - 1.2), bevel=0.3)
    for k in range(17):
        inst("baluster", bal, (x1 - 0.8, y1 + 1.5 + k * 1.95, z1))
    tube("landing_rail", [(x1 - 0.8, y1, z1 + 8.6), (x1 - 0.8, y1 + 34, z1 + 8.0)], 0.7, mah, seg=10)
    # gallery
    gx0, gx1, gy = -66.0, -4.0, 98.0
    box("gallery", (gx1 - gx0, 18, 2.4), dk, loc=((gx0 + gx1) / 2, gy + 8, z1 - 1.2), bevel=0.3)
    m = int((gx1 + 47) / 1.9)
    for k in range(m):
        inst("baluster", bal, (-46 + k * 1.9, gy + 0.2, z1))
    tube("gallery_rail", [(-47, gy + 0.2, z1 + 7.8), (gx1, gy + 0.2, z1 + 7.8)], 0.7, mah, seg=10)
    pts = []
    for k in range(5):
        for t in np.linspace(0, 1, 9, endpoint=False):
            pts.append((-46 + (gx1 + 46) * (k + t) / 5, gy - 0.7, z1 + 7.6 - 13 * t * (1 - t)))
    garland(pts, density=1.7, seed=12, lights=0.7, scale=1.5, r=0.9)
    for x in (gx1 - 1.5, -25):
        lathe("column", [(2.6, 0), (2.6, 1.2), (2.0, 1.8), (1.7, 3), (1.55, 28), (1.9, 29), (2.6, 30.5), (2.7, 31.6)], bpy.data.materials["pale_marble"], seg=32, loc=(x, gy + 1.2, 0))


def build_chandelier():
    """Hangs dark in the middle of the lobby; only its crystals catch the tree lights."""
    c = Vector((13.0, 50.0, 0)); z0 = 40.0
    br = BRASS()
    tube("ch_chain", [(c.x, c.y, 65), (c.x, c.y, z0 + 13)], 0.25, br, seg=8)
    lathe("ch_stem", [(0, -3.6), (0.8, -3.0), (0.5, -2.0), (1.4, -0.6), (0.7, 0.8), (0.6, 4), (1.2, 5), (0.5, 6.5), (0.4, 12), (0.8, 13)], br, seg=24, loc=(c.x, c.y, z0))
    gl = pm("crystal", "#e8eef2", 0.04, 0.35, Coat_Weight=1.0, Coat_Roughness=0.02, Specular_IOR_Level=1.0)
    me = lathe("crystal", [(0, -0.62), (0.30, 0.0), (0.18, 0.30), (0, 0.36)], gl, seg=6, smooth=0).data
    bpy.data.objects.remove(bpy.data.objects["crystal"])
    q = random.Random(2)
    for R, n, z in ((9.0, 12, 1.0), (5.5, 8, 6.0)):
        tube("ch_ring", [(c.x + R * math.cos(a), c.y + R * math.sin(a), z0 + z - 0.6) for a in np.linspace(0, 2 * math.pi, 49)[:-1]], 0.18, br, seg=6, closed=True)
        for i in range(n):
            a = 2 * math.pi * i / n
            d = Vector((math.cos(a), math.sin(a), 0)); e = Vector((c.x, c.y, z0 + z))
            tube("ch_arm", [e, e + d * R * 0.35 + UP * -2.2, e + d * R * 0.75 + UP * -1.8, e + d * R], 0.2, br, seg=8, smooth_steps=5)
            lathe("ch_cup", [(0.3, -0.4), (0.9, 0), (0.8, 0.2), (0.35, 0.2), (0.35, 2.4), (0, 2.5)], br, seg=12, loc=e + d * R)
            for k in range(7):
                inst("crystal", me, e + d * R * (0.98 + 0.0 * k) + Vector((q.uniform(-0.6, 0.6), q.uniform(-0.6, 0.6), -0.9 - 0.75 * k % 2.4)), (0, 0, q.random() * 6), 0.8)
            for k in range(1, 9):     # swags to the next arm
                t = k / 9; b = a + 2 * math.pi * t / n
                inst("crystal", me, (c.x + R * math.cos(b), c.y + R * math.sin(b), z0 + z - 1.0 - 7.5 * t * (1 - t)), (0, 0, q.random() * 6), 0.62)
                rr = 0.6 + (R - 0.6) * t
                inst("crystal", me, (c.x + rr * math.cos(a), c.y + rr * math.sin(a), z0 + z + 6.0 * (1 - t) ** 2 - 1.0 * t), (0, 0, q.random() * 6), 0.55)
    for i in range(30):
        a, r = q.random() * 6.28, q.random() * 2.4
        inst("crystal", me, (c.x + r * math.cos(a), c.y + r * math.sin(a), z0 - 2.4 - q.random() * 1.6 - (2.4 - r) * 0.5), (0, 0, a), 0.9)


def build_foreground():
    """Small things on the marble right in front of the mouse hole."""
    r = np.random.default_rng(21)
    # fallen needles: folded blades lying on the floor
    N = 150
    paths = []
    for i in range(N):
        if i < 34:
            x, y = r.normal(-0.6, 2.4), 6.6 + abs(r.normal(0, 3.2))
        else:
            y = r.uniform(12, 27); x = r.normal(-9 - 0.25 * y, 5.0)
            if x > 2:
                continue
        a = r.random() * 6.28
        paths.append((x, y, a))
    VV, FF = [], []
    for x, y, a in paths:
        d, w, l = np.array((math.cos(a), math.sin(a), 0)), np.array((-math.sin(a), math.cos(a), 0)), r.uniform(0.42, 0.6)
        k = 7
        for i in range(k):
            t = i / (k - 1); hw = 0.026 * (math.sin(math.pi * min(0.93, 0.10 + 0.85 * t)) ** 0.5)
            p = np.array((x, y, 0.012)) + d * l * (t - 0.5) + w * 0.05 * math.sin(t * 3) + np.array((0, 0, 0.05 * t * t))
            VV += [p - w * hw, p + np.array((0, 0, 0.018)), p + w * hw]
        b = len(VV) - 3 * k
        for i in range(k - 1):
            for j in (0, 1):
                q = b + i * 3 + j
                FF += [(q, q + 1, q + 4), (q, q + 4, q + 3)]
    npmesh("fallen_needles", VV, FF, pm("fallen", "#2f5a2b", 0.35, Coat_Weight=0.3), smooth=True)
    # pistachio shells
    sh = new_mat("shell"); g = Nodes(sh); o = g.obj()
    n = g.noise(g.scale(o, (1, 6, 6)), 3.0, 4, 0.6)
    g.out(Base_Color=g.mix(n, "#c4a477", "#e9d7b2"), Roughness=0.42, Normal=g.bump(n, 0.15, 0.05))
    inn = pm("shell_in", "#d9c49c", 0.55); nut = pm("nut", "#6f7d2c", 0.6)
    def shell(loc, rz, tilt, s=1.0, kernel=False):
        out, ins = [], []
        nu, nv = 28, 14
        V = np.zeros((nv, nu, 3))
        for j in range(nv):
            for i in range(nu):
                a = math.pi * 2 * i / nu; q = j / (nv - 1) * math.pi / 2
                rr = math.sin(q)
                V[j, i] = (0.46 * rr * math.cos(a) * (1 + 0.12 * math.cos(a)), 0.27 * rr * math.sin(a), -0.24 * math.cos(q))
        F = np.array([(j * nu + i, j * nu + (i + 1) % nu, (j + 1) * nu + (i + 1) % nu, (j + 1) * nu + i) for j in range(nv - 1) for i in range(nu)])
        o = npmesh("shell", V.reshape(-1, 3) * s, F, sh, inn, smooth=True)
        o.modifiers.new("s", "SOLIDIFY").thickness = 0.035 * s
        o.modifiers["s"].material_offset = 1
        parts = [o]
        o.location = loc; o.rotation_euler = (tilt, 0.08, rz)
        if kernel:
            ball("kernel", 0.21 * s, nut, loc=Vector(loc) + Vector((0.03, 0, 0.0)), scale=(1.6, 0.95, 0.85), rot=(tilt, 0, rz))
    shell((-1.35, 9.1, 0.245), 0.7, 0.12, kernel=True)
    shell((-0.55, 9.75, 0.20), -0.5, math.pi - 0.10)
    shell((3.4, 8.0, 0.24), 2.2, -0.2)
    # gingerbread crumbs
    cr = new_mat("crumb"); g = Nodes(cr); o = g.obj(); n = g.noise(o, 9, 4, 0.7)
    g.out(Base_Color=g.mix(n, "#4a2810", "#8f5c2c"), Roughness=0.9, Normal=g.bump(n, 1.0, 0.08))
    for i in range(16):
        s = 0.022 + 0.12 * r.random() ** 4
        x, y = r.normal(-2.6, 0.55), r.normal(7.9, 0.5)
        c = ball("crumb", s, cr, loc=(x, y, s * 0.62), seg=14, rings=10, scale=(1.2, 0.9, 0.75)); kit.jitter(c, s * 0.45, s * 0.55, i); kit.jitter(c, s * 0.2, s * 0.2, i + 50)
    # tinsel: a curling silver strand
    path = catmull([(2.3, 7.6, 0.16), (3.0, 8.5, 0.3), (4.1, 8.7, 0.18), (5.0, 9.6, 0.35), (4.5, 10.6, 0.2), (5.6, 11.4, 0.25), (6.9, 11.0, 0.16)], 420)
    T = np.gradient(path, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = 2600
    i = r.integers(0, 420, N); t = T[i]
    rnd = r.normal(0, 1, (N, 3)); rnd -= t * (rnd * t).sum(1, keepdims=True); rnd /= np.linalg.norm(rnd, axis=1, keepdims=True)
    w = np.cross(t, rnd) * 0.014 + r.normal(0, 0.004, (N, 3))
    e = path[i] + (rnd * 0.9 + t * 0.35) * (0.24 + 0.14 * r.random(N))[:, None]
    m = path[i] + (rnd * 0.6 + t * 0.1) * 0.15
    e[:, 2] = np.maximum(e[:, 2], 0.012); m[:, 2] = np.maximum(m[:, 2], 0.012)
    V = np.stack([path[i] - w, path[i] + w, m + w, m - w, e + w * 0.8, e - w * 0.8], 1).reshape(-1, 3)
    k = np.arange(N)[:, None] * 6
    npmesh("tinsel", V, np.concatenate([k + (0, 1, 2, 3), k + (3, 2, 4, 5)]), pm("tinsel", "#d5d2c8", 0.16, 1.0))
    # three gold confetti stars
    for (x, y, a) in ((0.55, 9.3, 0.4), (4.1, 14.2, 2.0)):
        pts = [((0.24 if i % 2 == 0 else 0.10) * math.cos(math.pi * i / 5 + a), (0.24 if i % 2 == 0 else 0.10) * math.sin(math.pi * i / 5 + a)) for i in range(10)]
        s = outline("confetti", pts, 0.012, pm("confetti", "#d8a03a", 0.14, 1.0)); s.location = (x, y, 0.03); s.rotation_euler = (-math.pi / 2 + 0.10, 0.05, 0)


# ================================================================ the cat


def build_cat(state):
    """Curled up on the rug, facing the mouse hole. state: 'asleep' or 'awake'. Built from soft blobs, then covered in fur."""
    awake = state == "awake"
    blobs = []                         # (centre, radii, rotation, colour) colour 1 = white
    def E(c, r, white=0.0, rot=(0, 0, 0)):
        blobs.append((Vector(c), Vector(r if isinstance(r, tuple) else (r, r, r)), Euler(rot).to_matrix(), white))
    def chain(pts, white=0.0, n=14):
        p = catmull([q[:3] for q in pts], n * (len(pts) - 1)); r = np.interp(np.linspace(0, len(pts) - 1, len(p)), range(len(pts)), [q[3] for q in pts])
        for a, b in zip(p, r):
            E(a, float(b), white)
    # body, a crescent around the back
    chain([(-3.0, -0.6, 2.5, 1.75), (-2.5, 0.9, 2.9, 2.35), (-0.4, 2.0, 3.15, 2.75), (2.2, 1.9, 3.15, 2.95), (4.2, 0.5, 2.85, 2.75), (4.9, -0.9, 2.3, 2.1)], n=5)
    E((0.6, -0.2, 1.9), (3.4, 2.6, 1.9)); E((-2.4, -1.3, 1.7), 1.7)
    E((3.7, -2.0, 2.05), (2.0, 1.55, 2.0), rot=(0, 0.35, 0.2))                                    # haunch
    chain([(6.0, -1.3, 1.5, 0.85), (6.1, -2.9, 0.95, 0.70), (4.6, -4.4, 0.72, 0.64), (2.4, -5.1, 0.66, 0.60), (0.4, -5.35, 0.62, 0.52), (-0.8, -5.3, 0.6, 0.30)], n=8)   # tail
    # front paws under the chin
    chain([(-4.5, -1.2, 1.1, 0.95), (-4.75, -2.6, 0.75, 0.78)], n=4); chain([(-4.7, -3.0, 0.7, 0.76), (-4.55, -4.35, 0.62, 0.74)], 1.0, n=3)
    chain([(-1.9, -1.4, 1.0, 0.95), (-1.6, -2.8, 0.75, 0.78)], n=4); chain([(-1.65, -3.1, 0.7, 0.76), (-1.9, -4.5, 0.62, 0.74)], 1.0, n=3)
    if awake:
        H = Vector((-3.0, -2.3, 6.55))
        chain([(-2.7, -0.4, 3.4, 1.9), (-2.9, -1.1, 4.6, 1.5), (-3.0, -1.7, 5.6, 1.35)], n=5)
        chain([(-3.0, -2.15, 2.1, 1.05), (-3.0, -2.25, 3.2, 1.05), (-3.0, -2.35, 4.3, 0.82)], 1.0, n=5)              # bib
        d = (C - (CAT + H)); d.normalize()
        q = (d.to_track_quat("-Y", "Z")).to_matrix() @ Euler((0, 0.05, 0)).to_matrix()
    else:
        H = Vector((-3.05, -3.25, 2.62))
        E((-3.0, -2.0, 1.5), (1.5, 1.1, 1.2), 1.0)
        q = Euler((0.10, 0.13, 0.10)).to_matrix()
    # head, in its own space: face towards -Y
    hb = len(blobs)
    def HE(c, r, white=0.0, rot=(0, 0, 0)):
        blobs.append((H + q @ Vector(c), Vector(r if isinstance(r, tuple) else (r, r, r)), q @ Euler(rot).to_matrix(), white))
    HE((0, 0.15, 0.12), (1.82, 1.55, 1.50)); HE((0, -0.55, 0.55), (1.25, 1.0, 0.95))
    for s in (-1, 1):
        HE((s * 1.02, -0.55, -0.42), (0.86, 0.85, 0.80))
        HE((s * 0.40, -1.45, -0.52), (0.56, 0.50, 0.42), 1.0)                                     # whisker pads
    HE((0, -1.32, -0.88), (0.46, 0.42, 0.34), 1.0); HE((0, -1.35, -0.12), (0.34, 0.45, 0.50), 1.0); HE((0, -1.15, 0.45), (0.20, 0.42, 0.62), 1.0)
    parts = []
    import bmesh
    bm = bmesh.new()
    for c, r, m, w in blobs:
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0, matrix=Matrix.Translation(c) @ m.to_4x4() @ Matrix.Diagonal((*r, 1)))
    # ears
    for s in (-1, 1):
        n = 9
        base = H + q @ Vector((s * 1.20, 0.12, 0.95)); tip = H + q @ Vector((s * 1.98, -0.05, 2.90))
        ax = (tip - base)
        fw = q @ Vector((s * 0.25, -1, 0)).normalized(); sd = ax.cross(fw).normalized()
        for k in range(n):
            t = k / (n - 1); p = base + ax * t * 0.96; w = 0.95 * (1 - t) ** 0.75 + 0.07
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=Matrix.Translation(p + fw * 0.12) @ Matrix((sd, fw, ax.normalized())).transposed().to_4x4() @ Matrix.Diagonal((w, 0.30 * (1 - 0.4 * t), 0.24, 1)))
    o = kit.from_bm("cat_skin", bm, pm("cat_skin", "#0a0807", 0.5))
    modify(o, "REMESH", mode="VOXEL", voxel_size=0.13)
    modify(o, "SMOOTH", factor=0.5, iterations=5)
    o.data.shade_smooth()
    # colour: the blob whose surface is nearest decides
    me = o.data
    r = np.random.default_rng(4)
    me.calc_loop_triangles()
    V = np.empty(len(me.vertices) * 3, "f"); me.vertices.foreach_get("co", V); V = V.reshape(-1, 3)
    T = np.empty(len(me.loop_triangles) * 3, "i"); me.loop_triangles.foreach_get("vertices", T); T = T.reshape(-1, 3)
    Nn = np.empty(len(me.vertices) * 3, "f"); me.vertices.foreach_get("normal", Nn); Nn = Nn.reshape(-1, 3)
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    ar = np.linalg.norm(np.cross(b - a, c - a), axis=1); N = 420000
    ti = r.choice(len(T), N, p=ar / ar.sum())
    u, v = r.random(N), r.random(N); f = u + v > 1; u[f], v[f] = 1 - u[f], 1 - v[f]
    bary = np.stack([1 - u - v, u, v], -1)[..., None]
    P0 = (V[T[ti]] * bary).sum(1); NN = (Nn[T[ti]] * bary).sum(1); NN /= np.linalg.norm(NN, axis=1, keepdims=True)
    best, white = np.full(N, 1e9), np.zeros(N)
    for cc, rr, mm, w in blobs:
        l = (P0 - np.array(cc)) @ np.array(mm)
        d = np.linalg.norm(l / np.array(rr), axis=1); d = (d - 1) * min(rr) + (0.10 if w == 0 else -0.06)
        k = d < best; best[k] = d[k]; white[k] = w
    Hh, Q = np.array(H), np.array(q)
    vb, vw = np.full(len(V), 1e9), np.zeros(len(V))
    for cc, rr, mm, w in blobs:
        d = (np.linalg.norm(((V - np.array(cc)) @ np.array(mm)) / np.array(rr), axis=1) - 1) * min(rr) + (0.10 if w == 0 else -0.06)
        k = d < vb; vb[k] = d[k]; vw[k] = w
    vl_ = (V - Hh) @ Q
    vw[(vl_[:, 2] > 1.02) & (np.abs(vl_[:, 0]) < 3) & (vl_[:, 2] < 3.6) & (np.abs(vl_[:, 1]) < 1.6)] = 0
    me.attributes.new("white", "FLOAT", "POINT").data.foreach_set("value", vw.astype("f"))
    sk = bpy.data.materials["cat_skin"]; g = Nodes(sk)
    g.out(Base_Color=g.mix(g.n("Attribute", attribute_name="white").outputs["Fac"], "#0a0706", "#d8c6b0"))
    hl = (P0 - Hh) @ Q                                            # head-local position
    white[(hl[:, 2] > 1.02) & (np.abs(hl[:, 0]) < 3) & (hl[:, 2] < 3.6) & (np.abs(hl[:, 1]) < 1.6)] = 0.0       # ears and crown stay black
    ear = (hl[:, 2] > 1.25) & (np.abs(hl[:, 0]) < 3) & (hl[:, 2] < 3.6) & (np.abs(hl[:, 1]) < 1.6)
    head = ((np.linalg.norm(hl / (2.3, 2.3, 2.1), axis=1) < 1) & ((P0[:, 2] > 1.4) | awake)) | ear
    # flow: on the head away from the nose, on the body from neck to tail
    nose = np.array((0, -2.0, -0.3))
    fl = (hl - nose) @ Q.T
    ang = np.arctan2(P0[:, 1] + 0.6, P0[:, 0] - 0.8)
    body = np.stack([np.sin(ang), -np.cos(ang), np.full(N, -0.35)], -1)
    fl = np.where(ear[:, None], np.array((0, 0, 1.0)) @ Q.T, fl)
    flow = np.where(head[:, None], fl / (np.linalg.norm(fl, axis=1, keepdims=True) + 1e-6), body)
    flow -= NN * (flow * NN).sum(1, keepdims=True); flow /= np.linalg.norm(flow, axis=1, keepdims=True) + 1e-6
    from mathutils import noise as mn
    jig = r.normal(0, 0.10, (N, 3))
    clump = 0.30 * np.sin(P0[:, [1, 2, 0]] * 5.1 + 2.0 * np.sin(P0[:, [2, 0, 1]] * 3.3)) * np.where(head, 0.4, 1.0)[:, None]
    jig = jig + clump
    ln = np.where(head, 0.26, 0.66) * (0.7 + 0.6 * r.random(N) ** 2)
    ln = np.where(P0[:, 2] < 1.4, np.minimum(ln, 0.36), ln)
    face = np.linalg.norm(hl - (0, -1.7, -0.2), axis=1) < 1.35
    ln = np.where(face, ln * 0.55, ln)
    ln = np.where(ear, 0.15, ln)
    if awake:       # the bib is smooth where the tag lies
        ln = np.where(np.linalg.norm(P0 - (-2.93, -3.2, 3.7), axis=1) < 1.15, 0.22, ln)
    ln = np.where(ear & ((NN @ Q)[:, 1] < -0.45) & (hl[:, 2] < 2.7), 0.03, ln)
    D = NN * 0.42 + flow * 1.0 + jig; D /= np.linalg.norm(D, axis=1, keepdims=True)
    S = np.zeros((N, 5, 3))
    for k in range(5):
        t = k / 4
        S[:, k] = P0 + D * (ln * t)[:, None] + flow * (0.35 * ln * t * t)[:, None]
    S[..., 2] = np.maximum(S[..., 2], 0.02)
    fur = new_mat("fur_" + state); g = Nodes(fur)
    w = g.n("Attribute", attribute_name="white").outputs["Fac"]; j = g.n("Attribute", attribute_name="jit").outputs["Fac"]
    col = g.mix(w, g.mix(j, "#0d0907", "#241812"), g.mix(j, "#d9ccb4", "#fbf6ea"))
    hb_ = g.n("BsdfHairPrincipled", {"Color": col, "Roughness": 0.36, "Radial Roughness": 0.42, "Coat": 0.0}, parametrization="COLOR")
    g.out(Base_Color=g.mix(w, "#33261d", "#f4ecdd"), Roughness=0.42, Specular_IOR_Level=0.55, Sheen_Weight=0.5, Sheen_Roughness=0.35, Sheen_Tint=(1, 0.86, 0.74, 1), Emission_Color="#000000")
    mx = g.n("MixShader", {0: g.map(w, 0, 1, 0.5, 0.85), 1: hb_.outputs[0], 2: g.bsdf.outputs[0]})
    fur.node_tree.links.new(mx.outputs[0], fur.node_tree.nodes["Material Output"].inputs["Surface"])
    h = hair("cat_fur", S, np.linspace(0.0135, 0.003, 5), fur, attrs={"white": white, "jit": r.random(N)})
    out = [o, h]
    # skin colour under the white fur
    X = lambda p: H + q @ Vector(p)
    # inner ears, nose
    pink = pm("cat_pink", "#8a5148", 0.6)
    for s in (-1, 1):
        base, tip = Vector((s * 1.20, 0.12, 0.95)), Vector((s * 1.98, -0.05, 2.90))
        ax = tip - base; fw = Vector((s * 0.25, -1, 0)).normalized(); sd = ax.cross(fw).normalized()
        L = ax.length
        pts = [base + fw * 0.46 + sd * x + ax * z for x, z in ((-0.50, 0.12), (0.50, 0.12), (0.30, 0.55), (0.0, 0.84), (-0.30, 0.55))]
        out.append(mesh("cat_ear", [X(p) for p in pts], [(0, 1, 2, 3, 4)], pink))
    out.append(ball("cat_nose", 0.20, pm("cat_nose", "#c4766c", 0.35), loc=X((0, -1.98, -0.24)), scale=(1.15, 0.7, 0.75), rot=q.to_euler(), seg=16, rings=10))
    mouth = pm("cat_line", "#1a0f0c", 0.6)
    for s in (-1, 1):
        out.append(tube("cat_mouth", [X((0, -2.02, -0.45)), X((0, -1.99, -0.66)), X((s * 0.18, -1.96, -0.80)), X((s * 0.40, -1.86, -0.76))], 0.030, mouth, seg=6, smooth_steps=5))
        for k in range(4):
            a = 0.16 * (k - 1.4)
            w0 = Vector((s * 0.55, -1.75, -0.50 + 0.10 * k))
            out.append(tube("cat_whisker", [X(w0 + Vector((s * 2.6 * t, -0.25 * t + 0.5 * t * t, 2.4 * t * a - 0.45 * t * t))) for t in np.linspace(0, 1, 9)], lambda t: 0.018 * (1 - 0.8 * t), pm("cat_whisker", "#efe8da", 0.4), seg=5))
    if awake:
        iris = new_mat("cat_eye"); g = Nodes(iris)
        x, y, z = g.xyz(g.uv())
        d = g.f("SQRT", g.f("ADD", g.f("MULTIPLY", x, x), g.f("MULTIPLY", z, z)))
        slit = g.f("SQRT", g.f("ADD", g.f("POWER", g.f("DIVIDE", x, 0.15), 2.0), g.f("POWER", g.f("DIVIDE", y, 0.44), 2.0)))
        d = g.f("SQRT", g.f("ADD", g.f("MULTIPLY", x, x), g.f("MULTIPLY", y, y)))
        c = g.ramp(d, (0.0, "#a9d624"), (0.5, "#cfae12"), (0.86, "#a86004"), (0.97, "#1a0d02"))
        c = g.mix(g.map(slit, 0.8, 1.1, 1.0, 0.0), c, "#020202")
        g.out(Base_Color=g.mix(0.6, c, "#000000"), Roughness=0.03, Coat_Weight=1.0, Coat_Roughness=0.0, Emission_Color=c, Emission_Strength=4.8)
        iris.cycles.emission_sampling = "NONE"
        for s in (-1, 1):
            e = ball("cat_eyeball", 0.60, iris, seg=40, rings=24)
            uvl = e.data.uv_layers[0].data
            for li, l in enumerate(e.data.loops):
                p = e.data.vertices[l.vertex_index].co / 0.60
                uvl[li].uv = (p.x, p.z) if p.y < 0 else (2, 2)
            e.matrix_world = Matrix.Translation(X((s * 0.80, -1.02, 0.36))) @ q.to_4x4() @ Matrix.Rotation(s * 0.10, 4, "Z")
            lightgroup(e, "tree"); out.append(e)
            lid = lathe("cat_upperlid", [(0.64 * math.sin(a), 0.64 * math.cos(a)) for a in np.linspace(math.radians(62), 0, 12)], pm("cat_lidskin", "#0d0908", 0.6), seg=32, smooth=180)
            lid.matrix_world = Matrix.Translation(X((s * 0.80, -1.02, 0.36))) @ q.to_4x4() @ Matrix.Rotation(-s * 0.30, 4, "Y") @ Matrix.Rotation(0.22, 4, "X"); out.append(lid)
    else:
        lash = pm("cat_lid", "#8a725a", 0.5)
        for s in (-1, 1):
            out.append(tube("cat_lid", [X((s * (0.80 + 0.46 * math.cos(a)), -1.56 - 0.10 * math.sin(a) + 0.30 * abs(math.cos(a)) ** 2, 0.26 - 0.20 * math.sin(a) + 0.07 * math.cos(a))) for a in np.linspace(0, math.pi, 13)], lambda t: 0.042 * math.sin(math.pi * min(max(t, 0.06), 0.94)) + 0.01, lash, seg=6))
    # red bellhop hat
    hr, gd = velvet("hat_red" + state, "#b8161e"), pm("braid", "#e0a640", 0.32, 0.55)
    hq = q @ Euler((0.10, 0.13 if awake else 0.26, 0)).to_matrix()
    hp = X((0.05 if awake else 0.16, -0.10, 1.50 if awake else 1.46))
    hat = [lathe("hat", [(1.02, 0), (1.06, 0.1), (1.0, 0.95), (0.93, 1.08), (0.6, 1.13), (0, 1.15)], hr, seg=40),
           lathe("hat_b", [(1.05, 0.02), (1.12, 0.08), (1.12, 0.24), (1.05, 0.30)], gd, seg=40), lathe("hat_t", [(0.99, 0.86), (1.05, 0.92), (1.03, 1.04), (0.95, 1.10)], gd, seg=40),
           ball("hat_k", 0.17, gd, loc=(0, 0, 1.2), seg=16, rings=10)]
    for k in (-1, 0, 1):
        hat.append(ball("hat_btn", 0.11, gd, loc=(0.45 * k, -math.sqrt(1.05 ** 2 - (0.45 * k) ** 2), 0.58), seg=12, rings=8))
    ho = join("cat_hat", hat); ho.matrix_world = Matrix.Translation(hp) @ hq.to_4x4() @ Matrix.Scale(0.88, 4); out.append(ho)
    strap = [X((s_ * 1.0, y, z)) for s_, y, z in ((0.98, -0.25, 1.55), (1.52, -0.75, 0.6), (1.40, -1.05, -0.5), (0.7, -1.35, -1.15), (-0.7, -1.35, -1.15), (-1.40, -1.05, -0.5), (-1.52, -0.75, 0.6), (-0.98, -0.25, 1.55))]
    # collar and brass tag
    if awake:
        cc, cr, cz = Vector((-2.98, -1.62, 5.05)), 1.62, Euler((0.45, 0, 0))
        ring = [cc + cz.to_matrix() @ Vector((cr * math.cos(a), cr * 0.98 * math.sin(a), 0)) for a in np.linspace(0, 2 * math.pi, 49)[:-1]]
        tp = cc + cz.to_matrix() @ Vector((0.05, -cr * 1.06, 0)) + Vector((0, -0.62, -0.70))
    else:
        ring = [Vector(p) for p in ((-4.55, -2.0, 1.75), (-3.9, -3.2, 1.18), (-3.0, -3.55, 1.02), (-2.0, -3.15, 1.15), (-1.35, -2.0, 1.7), (-1.6, -0.9, 2.6), (-3.0, -0.4, 3.4), (-4.4, -0.9, 2.7))]
        tp = Vector((-3.15, -3.75, 1.12))
    # lay the tag on the fur: look from the front where the chest is
    hits = [BVHTree.FromPolygons([Vector(v) for v in V], [tuple(t) for t in T]).ray_cast(Vector((tp.x + a, -20, tp.z + b)), Vector((0, 1, 0)))[0] for a, b in ((0, 0), (0, -0.5), (-0.4, 0), (0.4, 0))]
    tp.y = min([h.y for h in hits if h] or [tp.y]) - 0.34
    cl = tube("cat_collar", ring, 0.20, pm("collar", "#a3141b", 0.4), seg=10, closed=True, smooth_steps=0 if awake else 6); out.append(cl)
    tg = lathe("cat_tag", [(0, -0.06), (0.62, -0.06), (0.70, 0), (0.62, 0.06), (0.52, 0.03), (0, 0.03)], gd, seg=36, loc=tp, rot=(math.pi / 2 + (0.05 if awake else -0.15), 0, 0.1)); out.append(tg)
    out.append(tube("cat_tagring", [tp + Vector((0.13 * math.cos(a), 0, 0.76 + 0.13 * math.sin(a))) for a in np.linspace(0, 6.28, 13)[:-1]], 0.035, BRASS(), seg=6, closed=True))
    par = bpy.data.objects.new("cat_root", None); COL_().objects.link(par)
    s = 1.0
    M = Matrix.Translation(CAT + Vector((0, 0, 0.35))) @ Matrix.Scale(s, 4)
    for ob in out:
        ob.matrix_world = M @ ob.matrix_basis
    bpy.data.objects.remove(par)
    return out


def COL_():
    return bpy.context.scene.collection


# ================================================================ light that is not a visible lamp


def build_light():
    # moon through the window; the beam reaches the marble in front of the mouse hole
    top = Vector((WIN_X, FAR_Y, WIN_Z1)); hit = Vector((2.0, 1.0, 0.0))
    d = hit - top
    # the tree is a big lamp: a little more of its light for the cat's face
    k = lamp("cat_key", "SPOT", (-7.0, 22.0, 13.0), (1.0, 0.66, 0.36), 26000, "tree", size=2.5, at=CAT + Vector((-1.5, -2, 2.5)), spot_size=0.62, spot_blend=1.0)
    k.visible_glossy = False
    lamp("moon", "SUN", top, (0.38, 0.57, 1.0), 8.0, "night", size=0.011, at=hit).visible_glossy = False
    # sky light entering through the window
    w = lamp("window_sky", "AREA", (WIN_X, FAR_Y - 0.6, 31), (0.32, 0.50, 1.0), 2600, "night", size=(WIN_W, 52), at=(WIN_X, 40, 20))
    w.visible_glossy = False
    # the faintest fill, so that nothing drops to pure black
    f = lamp("fill", "AREA", (0, 45, 63), (0.55, 0.66, 1.0), 5000, "night", size=(110, 95), at=(0, 45, 0))
    f.visible_glossy = False


# ================================================================ assembling and rendering


def build(cat="none", skip=()):
    global needle_mat_, bark_, SPRIGS, MOON
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(51)
    MOON = (WIN_X + (190 - FAR_Y) * 0.52 - 2.2, 190, 56.0)
    needle_mat_ = needle_mat(); bark_ = pm("bark", "#2a1a10", 0.9)
    BULB.clear()
    t = time.time()
    SPRIGS = [sprig(f"sprig{i}", 40 + i) for i in range(4)]
    for f in (build_shell, build_window, build_near, build_presents, build_carpet, build_rug, build_fireplace, build_furniture,
              build_stairs, build_chandelier, build_foreground, build_tree, add_bulbs, build_light):
        if f.__name__.split("_")[1] not in skip:
            t1 = time.time(); f(); print(f"    {f.__name__:18s} {time.time() - t1:.1f} s")
    t1 = time.time()
    cats = build_cat(cat) if cat != "none" else []
    print(f"    cat {time.time() - t1:.1f} s")
    print(f"  built in {time.time() - t:.1f} s, {len(bpy.context.scene.objects)} objects")
    return cats


def pano_camera(view, width, dof=True, aperture=APERTURE):
    """view = (lon0, lon1, lat0, lat1) in degrees; width in pixels of that view."""
    sc = bpy.context.scene
    c = bpy.data.cameras.new("pano"); co = bpy.data.objects.new("pano", c); sc.collection.objects.link(co); sc.camera = co
    co.location = C; co.rotation_euler = (math.pi / 2, 0, 0)
    c.type, c.panorama_type = "PANO", "EQUIRECTANGULAR"
    c.longitude_min, c.longitude_max, c.latitude_min, c.latitude_max = (math.radians(v) for v in view)
    c.clip_start = 0.02
    c.lens = 1000
    c.dof.use_dof = dof
    c.dof.focus_distance = FOCUS
    c.dof.aperture_fstop = 1.0 / (2 * aperture)
    sc.render.resolution_x = width
    sc.render.resolution_y = round(width * (view[3] - view[2]) / (view[1] - view[0]))
    return co


def persp_camera(cam, at, fov, size, dof=False):
    sc = bpy.context.scene
    c = bpy.data.cameras.new("cam"); co = bpy.data.objects.new("cam", c); sc.collection.objects.link(co); sc.camera = co
    c.angle = math.radians(fov); c.clip_start = 0.02; c.clip_end = 500
    co.location = cam; co.rotation_euler = (Vector(at) - Vector(cam)).to_track_quat("-Z", "Y").to_euler()
    sc.render.resolution_x, sc.render.resolution_y = size


def render_groups(name, samples, transparent=False):
    """Renders the scene and writes one denoised float EXR per light group to WORK (plus alpha). Returns the files."""
    sc = bpy.context.scene
    lights.cycles(samples)
    cy = sc.cycles
    cy.use_denoising = False
    cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transparent_max_bounces, cy.transmission_bounces = 7, 4, 5, 24, 2
    cy.sample_clamp_indirect, cy.sample_clamp_direct = 6, 40
    cy.blur_glossy = 0.3
    cy.use_light_tree = True
    cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.012; cy.adaptive_min_samples = min(48, samples)
    cy.caustics_reflective = cy.caustics_refractive = False
    cy.seed = 5
    cy.debug_use_compact_bvh = False
    sc.cycles_curves.shape = "RIBBONS"; sc.cycles_curves.subdivisions = 2
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.0
    sc.render.use_persistent_data = False
    sc.render.film_transparent = transparent
    vl = sc.view_layers[0]
    for g in GROUPS:
        if g not in [x.name for x in vl.lightgroups]:
            vl.lightgroups.add(name=g)
    vl.cycles.denoising_store_passes = True
    t = bpy.data.node_groups.new("comp", "CompositorNodeTree"); sc.compositing_node_group = t
    rl = t.nodes.new("CompositorNodeRLayers")
    f = t.nodes.new("CompositorNodeOutputFile")
    os.makedirs(WORK, exist_ok=True)
    f.directory, f.file_name = WORK, name + "_"
    f.format.media_type = "IMAGE"; f.format.file_format = "OPEN_EXR"; f.format.color_depth = "16"; f.format.color_mode = "RGBA"
    for g in GROUPS:
        f.file_output_items.new("RGBA", g)
        dn = t.nodes.new("CompositorNodeDenoise")
        for a, b in (("Combined_" + g, "Image"), ("Denoising Albedo", "Albedo"), ("Denoising Normal", "Normal")):
            t.links.new(rl.outputs[a], dn.inputs[b])
        t.links.new(dn.outputs[0], f.inputs[g])
    if transparent:
        f.file_output_items.new("RGBA", "alpha")
        t.links.new(rl.outputs["Alpha"], f.inputs["alpha"])
    t0 = time.time()
    bpy.ops.render.render()
    print(f"  rendered {name} {sc.render.resolution_x}x{sc.render.resolution_y} at {samples} samples in {time.time() - t0:.0f} s")
    return [os.path.join(WORK, f"{name}_{g}.exr") for g in GROUPS]


def load(path):
    im = bpy.data.images.load(path, check_existing=False)
    w, h = im.size
    b = np.empty(w * h * 4, "f"); im.pixels.foreach_get(b)
    bpy.data.images.remove(im)
    return b.reshape(h, w, 4)            # row 0 is the bottom


def save_view(a, path, exposure=0.0):
    """Tone-maps linear pixels with AgX, as the runtime does, and writes a PNG."""
    sc = bpy.data.scenes.new("save")
    sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "None"; sc.view_settings.exposure = exposure
    sc.render.image_settings.file_format = "PNG"
    h, w = a.shape[:2]
    im = bpy.data.images.new("o", w, h, float_buffer=True); im.colorspace_settings.name = "Linear Rec.709"
    b = np.ones((h, w, 4), "f"); b[..., :3] = a[..., :3]
    im.pixels.foreach_set(b.ravel()); im.save_render(path, scene=sc)
    bpy.data.images.remove(im); bpy.data.scenes.remove(sc)
    print("saved", path)


def set_near(visible):
    for o in NEAR:
        o.visible_camera = visible


def cmd_look(a):
    cats = build(a.cat, a.skip.split(","))
    set_near(bool(a.near))
    if a.cam:
        persp_camera([float(v) for v in a.cam.split(",")], [float(v) for v in a.at.split(",")], a.fov, (a.width, round(a.width * 0.72)))
    else:
        pano_camera([float(v) for v in a.view.split(",")] if a.view else (*LON, *LAT), a.width, dof=not a.nodof)
    fs = render_groups("look_" + a.out, a.samples)
    A = [load(f) for f in fs]
    for g, x in zip(GROUPS, A):
        print(f"  {g:6s} max {x[..., :3].max():.2f}  p99.9 {np.percentile(x[..., :3].max(-1), 99.9):.2f}  mean {x[..., :3].mean():.4f}")
    save_view(sum(A), os.path.join(ROOT, ".dev", "previews", a.out + ".png"))
    if a.split:
        for g, x in zip(GROUPS, A):
            save_view(x, os.path.join(ROOT, ".dev", "previews", f"{a.out}_{g}.png"))


# ================================================================ final pictures

W4, H4 = 4096, 2503
SCALE = {"tree": 6.5, "fire": 6.5, "night": 4.0}
GAIN = {"tree": 1.3, "fire": 1.75, "night": 1.4}          # final balance of the light groups, applied to all pictures alike
CAT_SCALE = 6.5


def px_rect(view):
    """Snaps (lon0, lon1, lat0, lat1) to whole pixels of the full panorama: (x0, x1, y0, y1), y from the bottom."""
    fx = lambda l: int(round((l - LON[0]) / (LON[1] - LON[0]) * W4)); fy = lambda l: int(round((l - LAT[0]) / (LAT[1] - LAT[0]) * H4))
    return fx(view[0]), fx(view[1]), fy(view[2]), fy(view[3])


def rect_view(r):
    lon = lambda x: LON[0] + (LON[1] - LON[0]) * x / W4; lat = lambda y: LAT[0] + (LAT[1] - LAT[0]) * y / H4
    return lon(r[0]), lon(r[1]), lat(r[2]), lat(r[3])


def set_size(width):
    """Full panorama size and the pixel rectangles of the parts."""
    global W4, H4, INNER, NEAR_R, CAT_R
    W4, H4 = width, round(width * (LAT[1] - LAT[0]) / (LON[1] - LON[0]))
    INNER = px_rect((-47, 35, -15, 34))      # rendered at full resolution; the rest is out of focus and rendered at half
    NEAR_R = px_rect((-42, 27, -14.5, 18))   # presents and bauble that have their own layer
    CAT_R = px_rect((-9.5, 20, -14.5, 14.5))


def angles(p):
    d = Vector(p) - C
    return math.degrees(math.atan2(d.x, d.y)), math.degrees(math.asin(d.z / d.length))


def render_rect(name, r, samples, aperture=APERTURE, transparent=False, div=1):
    co = pano_camera(rect_view(r), (r[1] - r[0]) // div, aperture=aperture)
    bpy.context.scene.render.resolution_y = (r[3] - r[2]) // div
    return render_groups(name, samples, transparent)


def cmd_final(a):
    only = a.only.split(",") if a.only else ["outer", "inner", "near", "asleep", "awake"]
    t0 = time.time()
    k = a.samples / 128
    if {"outer", "inner", "near"} & set(only):
        build("none")
        set_near(False)
        if "outer" in only:
            render_rect("outer", (0, W4, 0, H4), int(64 * k), div=2)
        if "inner" in only:
            render_rect("inner", INNER, int(128 * k))
        if "near" in only:
            set_near(True)
            for o in bpy.context.scene.objects:
                if o not in NEAR and o.type != "LIGHT":
                    o.is_holdout = True
            render_rect("near", NEAR_R, int(160 * k), transparent=True)
    for st in ("asleep", "awake"):
        if st in only:
            build(st); set_near(False)
            render_rect("cat_" + st, CAT_R, int(160 * k), aperture=APERTURE * 0.66)
    print(f"  all done in {(time.time() - t0) / 60:.1f} min")


def resize(a, w, h):
    """Bilinear, pixel centres aligned."""
    H, W = a.shape[:2]
    y = np.clip((np.arange(h) + 0.5) * H / h - 0.5, 0, H - 1); x = np.clip((np.arange(w) + 0.5) * W / w - 0.5, 0, W - 1)
    y0 = np.minimum(y.astype(int), H - 2); x0 = np.minimum(x.astype(int), W - 2)
    fy = (y - y0)[:, None, None].astype("f"); fx = (x - x0)[None, :, None].astype("f")
    t = a[y0] * (1 - fy) + a[y0 + 1] * fy
    return t[:, x0] * (1 - fx) + t[:, x0 + 1] * fx


def feather(h, w, n):
    """1 inside, smoothly 0 at the border."""
    r = lambda k: np.clip((np.minimum(np.arange(k), np.arange(k)[::-1]) + 0.5) / n, 0, 1)
    m = r(h)[:, None] * r(w)[None]
    return (m * m * (3 - 2 * m)).astype("f")


def encode(rgb_, scale):
    """Linear -> value / scale -> sRGB 8 bit, keeping the hue of clipped highlights, with a little dither."""
    x = np.maximum(rgb_, 0) / scale
    x = x / np.maximum(1.0, x.max(-1, keepdims=True))
    y = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - 0.055)
    d = np.random.default_rng(1).random(y.shape[:2])[..., None] - 0.5
    return np.clip(y * 255 + 0.5 + d * 0.7, 0, 255).astype(np.uint8)


def write_webp(files, quality=97):
    """files: {path: uint8 array, row 0 at the bottom}. PNG first, then sharp."""
    import struct, zlib
    jobs = []
    for path, a in files.items():
        a = a[::-1]; h, w, c = a.shape
        png = os.path.join(WORK, os.path.basename(path).replace(".webp", ".png"))
        raw = np.concatenate([np.zeros((h, 1), np.uint8), a.reshape(h, -1)], 1).tobytes()
        ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
        open(png, "wb").write(b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6 if c == 4 else 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw, 3)) + ch(b"IEND", b""))
        jobs.append([png, path])
    js = ("import{createRequire}from'node:module';const s=createRequire(process.argv[1]+'/.dev/')('sharp');"
          "for(const[a,b]of JSON.parse(process.argv[2])){const i=await s(a).webp({quality:%d,alphaQuality:100,effort:5,smartSubsample:true,smartDeblock:true,exact:true}).toFile(b);console.log('  '+b.split('/').pop(),i.width+'x'+i.height,Math.round(i.size/1024)+' KB')}" % quality)
    subprocess.run(["node", "--input-type=module", "-e", js, ROOT, json.dumps(jobs)], check=True)


def layers():
    """Reads the renders and puts them together. Returns (clean, near, near_alpha, full) per light group."""
    clean, near, full = {}, {}, {}
    r, n = INNER, NEAR_R
    al = np.clip(load(os.path.join(WORK, "near_alpha.exr"))[..., :1], 0, 1)
    al = np.where(al < 0.004, 0, np.where(al > 0.996, 1, al))
    m = feather(r[3] - r[2], r[1] - r[0], 48)[..., None]
    for g in GROUPS:
        o = resize(load(os.path.join(WORK, f"outer_{g}.exr"))[..., :3], W4, H4)
        o[r[2]:r[3], r[0]:r[1]] = o[r[2]:r[3], r[0]:r[1]] * (1 - m) + load(os.path.join(WORK, f"inner_{g}.exr"))[..., :3] * m
        o = o * GAIN[g]
        clean[g] = o
        near[g] = load(os.path.join(WORK, f"near_{g}.exr"))[..., :3] * (al > 0) * GAIN[g]
        f = o.copy(); f[n[2]:n[3], n[0]:n[1]] = f[n[2]:n[3], n[0]:n[1]] * (1 - al) + near[g]
        full[g] = f
    return clean, near, al, full


def grow(rgb_, al, steps=24):
    """Straight colour from premultiplied, spread outwards below the transparent pixels."""
    c = rgb_ / np.maximum(al, 0.02); w = (al > 0.02).astype("f"); c = c * w
    for _ in range(steps):
        cs, ws = c * w, w.copy()
        for ax in (0, 1):
            for d in (1, -1):
                cs = cs + np.roll(c * w, d, ax); ws = ws + np.roll(w, d, ax)
        fill = cs / np.maximum(ws, 1e-6)
        c = np.where(w > 0, c, fill); w = np.maximum(w, (ws > 0).astype("f"))
    return c


def uv_of(r):
    return [round(r[0] / W4, 8), round(r[2] / H4, 8), round(r[1] / W4, 8), round(r[3] / H4, 8)]


def cmd_encode(a):
    clean, near, al, full = layers()
    n, c = NEAR_R, CAT_R
    os.makedirs(ASSETS, exist_ok=True)
    A = lambda f: os.path.join(ASSETS, f)
    out = {}
    for g in GROUPS:
        print(f"  {g}: max {full[g].max():.2f}, share above scale {(full[g].max(-1) > SCALE[g]).mean():.5f}")
        out[A(f"lobby_{g}.webp")] = encode(full[g], SCALE[g])
        out[A(f"lobby_clean_{g}.webp")] = encode(clean[g][n[2]:n[3], n[0]:n[1]], SCALE[g])
        rgb8 = encode(grow(near[g], al), SCALE[g])
        out[A(f"lobby_near_{g}.webp")] = np.concatenate([rgb8, (al * 255 + 0.5).astype(np.uint8)], -1)
    # cat crops: alpha fades at the border. Two sets: complete (presents and bauble in front, like the panorama) and clean
    na, npx = np.zeros((H4, W4, 1), "f"), np.zeros((H4, W4, 3), "f")
    na[n[2]:n[3], n[0]:n[1]] = al; npx[n[2]:n[3], n[0]:n[1]] = sum(near.values())
    na, npx = na[c[2]:c[3], c[0]:c[1]], npx[c[2]:c[3], c[0]:c[1]]
    fa = feather(c[3] - c[2], c[1] - c[0], 60)[..., None]
    cats = {}
    for st in ("asleep", "awake"):
        x = sum(load(os.path.join(WORK, f"cat_{st}_{g}.exr"))[..., :3] * GAIN[g] for g in GROUPS)
        cats[st] = npx + x * (1 - na)
        a8 = (fa * 255 + 0.5).astype(np.uint8)
        out[A(f"lobby_cat_{st}.webp")] = np.concatenate([encode(cats[st], CAT_SCALE), a8], -1)
        out[A(f"lobby_clean_cat_{st}.webp")] = np.concatenate([encode(x, CAT_SCALE), a8], -1)
    write_webp(out)
    cc = CAT + Vector((0, 0, 3.2))
    J = {"center": list(C.to_tuple(3)), "lon": list(LON), "lat": list(LAT), "scale": SCALE,
         "cat": {"uv": uv_of(c), "scale": CAT_SCALE, "center": [round(v, 3) for v in cc], "distance": round((cc - C).length, 2),
                 "eyes": [round(v, 3) for v in (CAT + Vector((-3.0, -3.3, 7.2)))], "files": {"asleep": "lobby_cat_asleep.webp", "awake": "lobby_cat_awake.webp"},
                 "clean": {"asleep": "lobby_clean_cat_asleep.webp", "awake": "lobby_clean_cat_awake.webp"}},
         "near": {"uv": uv_of(n), "meshes": ["near_presents", "near_bauble"], "clean": {g: f"lobby_clean_{g}.webp" for g in GROUPS}, "layer": {g: f"lobby_near_{g}.webp" for g in GROUPS}}}
    json.dump(J, open(A("lobby.json"), "w"), indent=1)
    print(json.dumps(J))
    # what the guest sees, tone-mapped, for people
    P = os.path.join(ROOT, ".dev", "previews")
    tot = sum(full.values())
    save_view(tot, os.path.join(P, "lobby_full.png"))
    for st in ("asleep", "awake"):
        t = tot.copy(); t[c[2]:c[3], c[0]:c[1]] = t[c[2]:c[3], c[0]:c[1]] * (1 - fa) + cats[st] * fa
        i = px_rect((-34, 34, -14, 30)); save_view(t[i[2]:i[3], i[0]:i[1]], os.path.join(P, f"lobby_{st}.png"))


# ================================================================ proxy model


class Proxy:
    """Collects quads that face C."""

    def __init__(self, name):
        self.name, self.V, self.F = name, [], []

    def face(self, *pts, force=False):
        P = [Vector(p) for p in pts]
        c = sum(P, Vector()) / len(P)
        n = Vector()
        for a, b in zip(P, P[1:] + P[:1]):
            n += (a - c).cross(b - c)
        if n.length < 1e-9:
            return
        if n.dot(C - c) < 0:
            P.reverse()
        k = len(self.V)
        self.V += P; self.F.append(tuple(range(k, k + len(P))))

    def grid(self, fn, nu, nv, keep=None):
        """Surface fn(u, v) -> point; keep(centre) filters cells."""
        for i in range(nu):
            for j in range(nv):
                q = [Vector(fn((i + a) / nu, (j + b) / nv)) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))]
                if keep is None or keep(q):
                    self.face(*q)

    def box(self, loc, size, rz=0.0, cos_min=0.10):
        """Only the sides of a box (centre of its underside) that C sees well."""
        M = Matrix.Translation(loc) @ Matrix.Rotation(rz, 4, "Z"); x, y, z = size[0] / 2, size[1] / 2, size[2]
        for q in (((-x, -y, 0), (x, -y, 0), (x, -y, z), (-x, -y, z)), ((x, -y, 0), (x, y, 0), (x, y, z), (x, -y, z)), ((-x, -y, 0), (-x, y, 0), (-x, y, z), (-x, -y, z)), ((x, y, 0), (-x, y, 0), (-x, y, z), (x, y, z)),
                  ((-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)), ((-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0))):
            P = [M @ Vector(p) for p in q]
            n = (P[1] - P[0]).cross(P[2] - P[0]).normalized(); c = sum(P, Vector()) / 4
            ctr = M @ Vector((0, 0, z / 2))
            if n.dot(c - ctr) < 0:
                n = -n
            if n.dot((C - c).normalized()) > cos_min:
                self.face(*P)

    def object(self):
        import bmesh
        bm = bmesh.new()
        vs = [bm.verts.new(v) for v in self.V]
        for f in self.F:
            bm.faces.new([vs[i] for i in f])
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        # merging may have joined faces: make sure every triangle still faces C
        bm.normal_update()
        flip = [f for f in bm.faces if f.normal.dot(C - f.calc_center_median()) < 0]
        if flip:
            bmesh.ops.reverse_faces(bm, faces=flip)
        me = bpy.data.meshes.new(self.name); bm.to_mesh(me); bm.free()
        o = kit.obj(self.name, me)
        o["layer"] = "near" if self.name.startswith("near") else "back"
        return o


def build_proxy(near_meshes):
    """near_meshes: world-space (verts, tris) of the near objects, for the relief."""
    out = []
    x0, x1 = -65.6, 65.6
    fl = Proxy("lobby_floor")
    fl.face((x0, C.y - 3, 0), (x1, C.y - 3, 0), (x1, FAR_Y, 0), (x0, FAR_Y, 0))
    out.append(fl)
    r = Proxy("lobby_room")
    top = 64.5
    r.face((x0, C.y - 1, 0), (x0, FAR_Y, 0), (x0, FAR_Y, top), (x0, C.y - 1, top))
    r.face((x1, C.y - 1, 0), (x1, FAR_Y, 0), (x1, FAR_Y, top), (x1, C.y - 1, top))
    r.face((x0, C.y - 1, top), (x1, C.y - 1, top), (x1, FAR_Y, top), (x0, FAR_Y, top))
    w0, w1 = WIN_X - WIN_W / 2 + 0.3, WIN_X + WIN_W / 2 - 0.3
    y = FAR_Y - 0.5
    r.face((x0, y, 0), (w0, y, 0), (w0, y, top), (x0, y, top)); r.face((w1, y, 0), (x1, y, 0), (x1, y, top), (w1, y, top))
    r.face((w0, y, 0), (w1, y, 0), (w1, y, WIN_Z0), (w0, y, WIN_Z0)); r.face((w0, y, WIN_Z1), (w1, y, WIN_Z1), (w1, y, top), (w0, y, top))
    # what lies outside the window: just far enough for a hint of parallax
    k = (150 - C.y) / (y - C.y)
    far = lambda x, z: (C.x + (x - C.x) * k, 150, C.z + (z - C.z) * k)
    r.face(far(w0 - 4, WIN_Z0 - 2), far(w1 + 4, WIN_Z0 - 2), far(w1 + 4, WIN_Z1 + 3), far(w0 - 4, WIN_Z1 + 3))
    out.append(r)
    f = Proxy("lobby_fireplace")
    bx0, bx1, fy = -5.0, 23.5, FIRE.y
    ox0, ox1, oh = FIRE.x - 8, FIRE.x + 8, 14.4
    m0, m1, my, mz = FIRE.x - 13.6, FIRE.x + 13.6, fy - 3.2, 21.0
    f.face((bx0, fy - 0.8, mz), (bx1, fy - 0.8, mz), (bx1, fy - 0.8, top), (bx0, fy - 0.8, top))
    f.face((m0, my, 0), (ox0, my, 0), (ox0, my, mz + 1.5), (m0, my, mz + 1.5)); f.face((ox1, my, 0), (m1, my, 0), (m1, my, mz + 1.5), (ox1, my, mz + 1.5))
    f.face((ox0, my, oh), (ox1, my, oh), (ox1, my, mz + 1.5), (ox0, my, mz + 1.5))
    by = fy + 3.2
    f.face((ox0, by, 0), (ox1, by, 0), (ox1, by, oh), (ox0, by, oh)); f.face((ox1, my, 0), (ox1, by, 0), (ox1, by, oh), (ox1, my, oh)); f.face((ox0, my, oh), (ox1, my, oh), (ox1, by, oh), (ox0, by, oh))
    out.append(f)
    # the tree: a cone, a little flattened towards us so that its rim is not seen edge-on
    t = Proxy("lobby_tree")
    dirc = Vector((C.x - TREE.x, C.y - TREE.y, 0)).normalized(); side = Vector((dirc.y, -dirc.x, 0))
    if side.x < 0:
        side = -side
    prof = [(2.2, 0.80), (4.2, 1.0), (9, 0.94), (16, 0.82), (24, 0.68), (33, 0.52), (42, 0.37), (51, 0.21), (58, 0.09), (66, 0.03)]
    def cone(u, v):
        i = min(int(v * (len(prof) - 1)), len(prof) - 2); a = v * (len(prof) - 1) - i
        z = prof[i][0] * (1 - a) + prof[i + 1][0] * a; R = (prof[i][1] * (1 - a) + prof[i + 1][1] * a) * (TREE_R + 1.6)
        th = (u - 0.5) * math.radians(170)
        return TREE + side * (R * math.sin(th)) + dirc * (R * 0.72 * math.cos(th)) + UP * z
    t.grid(cone, 16, len(prof) - 1)
    out.append(t)
    # everything that stands on the floor
    b = Proxy("lobby_things")
    for nm, sz, x, yy, a, z in PRESENTS:
        b.box((x, yy, z), sz, a)
        rb = 0.30 * min(sz[0], sz[1]) + 0.35
        b.box((x, yy, z + sz[2]), (2.1 * rb, 0.8 * rb, 1.15 * rb), 0.0)
    b.box((*HATBOX, 0), (6.2, 5.0, 4.45), 0.9); b.box((*HATBOX, 4.4), (4.0, 1.4, 1.7))
    # carpet edge, rug, cat: the cat's surface is a soft hump that also carries the empty rug
    b.face((-8, 25.4, 0), (34, 25.4, 0), (34, 25.4, 0.22), (-8, 25.4, 0.22))
    b.box((RUG.x, RUG.y - 1.5, 0), (19.5, 10, 1.35))
    d0 = CAT.y - 2.2
    def hump(u, v):
        x = CAT.x - 6.8 + 14.4 * u; yy = d0 + 2.6 * (2 * u - 0.9) ** 2 * (1 if u > 0.45 else 0.6) + 1.5 * v
        return (x, yy, 1.2 + v * 9.6)
    CATP = Proxy("lobby_cat"); CATP.grid(hump, 8, 3); 
    out.append(CATP)
    b.box((53.0, 75.0, 0), (7.5, 31, 20.2)); b.box((53, 78, 20.2), (6.0, 1.0, 7.0)); b.box((51.4, 65, 20.2), (5.5, 1.0, 4.6))      # desk, lamp, bell
    b.box((50.0, 42.0, 0), (12.5, 10, 16.8), math.radians(-38))                                                                  # wing chair
    b.box((46.2, FAR_Y - 3.6, 0), (9.6, 5, 43)); b.box((WIN_X - 12, FAR_Y - 2.4, 0), (8.5, 1.5, 60)); b.box((WIN_X + 9.8, FAR_Y - 2.4, 0), (6.0, 1.5, 60))   # clock, curtains
    b.box((64.9, 76, 21.5), (2.0, 25, 19))                                                                                       # key rack
    # staircase: sloped side, landing, gallery
    b.face((-47.2, 21, 0), (-47.2, 64, 0), (-47.2, 64, 44), (-47.2, 21, 11.5)); b.box((-47.2, 21, 0), (3, 3, 13.4))
    b.face((-47.2, 64, 31.6), (-47.2, 98, 31.6), (-47.2, 98, 43), (-47.2, 64, 43)); b.face((-47.2, 97, 31.6), (-4, 97, 31.6), (-4, 97, 43), (-47.2, 97, 43)); b.face((-47.2, 97, 31.6), (-4, 97, 31.6), (-4, FAR_Y, 31.6), (-47.2, FAR_Y, 31.6))
    b.face((-6.9, 98, 0), (-3.5, 98, 0), (-3.5, 98, 32), (-6.9, 98, 32))
    out.append(b)
    # chandelier: a shallow bowl
    ch = Proxy("lobby_chandelier")
    ch.grid(lambda u, v: (13 + 10.2 * math.sin((u - 0.5) * 2.7), 50 - 6.0 * math.cos((u - 0.5) * 2.7), 36.5 + 17.0 * v), 8, 1)
    ch.face((3.6, 48, 36.5), (22.4, 48, 36.5), (18, 44.4, 36.5), (8, 44.4, 36.5))
    out.append(ch)
    objs = [out[0].object(), dome(out[1:])]
    # near layer: reliefs in directions seen from C
    objs.append(relief("near_presents", near_meshes["presents"], 2.0, 1.9))
    objs.append(relief("near_bauble", near_meshes["bauble"], 1.9, 1.7))
    return objs


PRESENTS = [(k[6], *k[1:6]) for k in PILE] + [("cream", (3.3, 3.0, 5.6), -11.6, 20.6, -0.35, 0)]


def ray_dir(lo, la):
    lo, la = math.radians(lo), math.radians(la)
    return Vector((math.sin(lo) * math.cos(la), math.cos(lo) * math.cos(la), math.sin(la)))


def dome(parts):
    """One closed sheet over all directions, pushed out to where the simple shapes in `parts` stand. A closed sheet has no holes
    and shows no doubles when the camera moves; between a near edge and the far background it only stretches a little blur."""
    V, F = [], []
    for p in parts:
        F += [tuple(i + len(V) for i in f) for f in p.F]; V += p.V
    bvh = BVHTree.FromPolygons(V, F)
    def cast(lo, la):
        h = bvh.ray_cast(C, ray_dir(lo, la))
        d = h[3] if h[0] is not None else 200.0
        z = math.sin(math.radians(la))
        return min(d, C.z / -z) if z < -1e-4 else d
    def line(*spans):
        out = []
        for a, b, n in spans:
            out += list(np.linspace(a, b, n, endpoint=False))
        return out + [spans[-1][1]]
    lon = line((-91.5, -48, 7), (-48, 22, 30), (22, 48, 9), (48, 91.5, 6))
    lat = line((-6.0, -1.5, 3), (-1.5, 22, 10), (22, 42, 5), (42, 72, 3))
    q = [(a, b) for a in (-0.8, 0, 0.8) for b in (-0.7, 0, 0.7)]
    pt = [[C + ray_dir(lo, la) * min(cast(lo + a, la + b) for a, b in (q if -48 < lo < 48 and la > -1.4 else [(0, 0)])) for la in lat] for lo in lon]
    d = Proxy("lobby_dome")
    for i in range(len(lon) - 1):
        for j in range(len(lat) - 1):
            d.face(pt[i][j], pt[i + 1][j], pt[i + 1][j + 1], pt[i][j + 1])
    return d.object()


def relief(name, geo, step, margin):
    """A grid over the directions from C in which the object is seen, pushed out to its true distance."""
    V, T = geo
    bvh = BVHTree.FromPolygons([Vector(v) for v in V], [tuple(t) for t in T])
    A = np.array([angles(v) for v in V])
    a0, b0 = A.min(0) - margin; a1, b1 = A.max(0) + margin
    na, nb = int(math.ceil((a1 - a0) / step)), int(math.ceil((b1 - b0) / step))
    ray = ray_dir
    lon = np.linspace(a0, a1, na + 1); lat = np.linspace(b0, b1, nb + 1)
    fine = 5
    L, B = np.meshgrid(np.linspace(a0, a1, na * fine + 1), np.linspace(b0, b1, nb * fine + 1), indexing="ij")
    D = np.full(L.shape, np.nan)
    for i in range(L.shape[0]):
        for j in range(L.shape[1]):
            h = bvh.ray_cast(C, ray(L[i, j], B[i, j]))
            if h[0] is not None:
                D[i, j] = h[3]
    hit = ~np.isnan(D)
    H = np.argwhere(hit); dv = D[hit]
    dist = np.zeros((na + 1, nb + 1)); near = np.zeros((na + 1, nb + 1), bool)
    for i in range(na + 1):
        for j in range(nb + 1):
            q = np.hypot(H[:, 0] - i * fine, H[:, 1] - j * fine)
            k = np.argsort(q)[:6]
            near[i, j] = q[k[0]] * step / fine < margin
            dist[i, j] = np.average(dv[k], weights=1 / (q[k] + 0.5))
    pr = Proxy(name)
    pt = lambda i, j: C + ray(lon[i], lat[j]) * dist[i, j]
    for i in range(na):
        for j in range(nb):
            if near[i, j] or near[i + 1, j] or near[i, j + 1] or near[i + 1, j + 1]:
                pr.face(pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1))
    return pr.object()


def near_geometry():
    """World-space triangles of the near objects."""
    def grab(objs):
        VV, TT, n = [], [], 0
        for o in objs:
            me = o.data; me.calc_loop_triangles()
            v = np.empty(len(me.vertices) * 3, "f"); me.vertices.foreach_get("co", v); v = v.reshape(-1, 3)
            t = np.empty(len(me.loop_triangles) * 3, "i"); me.loop_triangles.foreach_get("vertices", t)
            M = np.array(o.matrix_world); VV.append(v @ M[:3, :3].T + M[:3, 3]); TT.append(t.reshape(-1, 3) + n); n += len(v)
        return np.concatenate(VV), np.concatenate(TT)
    bpy.context.view_layer.update()
    return {"presents": grab([o for o in NEAR if "bauble" not in o.name and "thread" not in o.name]), "bauble": grab([o for o in NEAR if "bauble" in o.name or "thread" in o.name])}


def cmd_proxy(a):
    global SPRIGS, needle_mat_, bark_
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(51)
    needle_mat_ = needle_mat(); bark_ = pm("bark", "#2a1a10", 0.9)
    SPRIGS = [sprig(f"sprig{i}", 40 + i) for i in range(4)]
    build_near()
    geo = near_geometry()
    for v in geo.values():
        print("  near angles", np.min([angles(p) for p in v[0]], 0).round(1), np.max([angles(p) for p in v[0]], 0).round(1))
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    objs = build_proxy(geo)
    total = 0
    for o in objs:
        n = len(o.data.polygons); total += n
        print(f"    {o.name:18s} {n:5d} tris  layer={o['layer']}")
    print(f"  PROXY TOTAL {total} tris")
    os.makedirs(ASSETS, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(ASSETS, "lobby_proxy.glb"), export_format="GLB", export_yup=True, export_extras=True, export_materials="NONE", export_normals=False, export_texcoords=False, export_apply=False)
    return objs


def projector(name, kind, cat):
    """The runtime's shader rebuilt in nodes: sample the pictures in the direction from C to the surface."""
    J = json.load(open(os.path.join(ASSETS, "lobby.json")))
    m = new_mat(name); g = Nodes(m)
    d = g.n("VectorMath", {0: g.pos(), 1: tuple(C)}, operation="SUBTRACT").outputs[0]
    d = g.n("VectorMath", {0: d}, operation="NORMALIZE").outputs[0]
    x, y, z = g.xyz(d)
    u = g.f("DIVIDE", g.f("ADD", g.f("DEGREES", g.f("ARCTAN2", x, y)), 90.0), 180.0)
    v = g.f("DIVIDE", g.f("ADD", g.f("DEGREES", g.f("ARCSINE", z)), 50.0), 110.0)
    def tex(f, uv=None):
        t = g.n("TexImage"); im = bpy.data.images.load(os.path.join(ASSETS, f), check_existing=True); im.alpha_mode = "CHANNEL_PACKED"
        t.image = im; t.extension = "EXTEND" if uv is None else "CLIP"
        if uv is None:
            g.set(t.inputs[0], g.vec(u, v))
        else:
            g.set(t.inputs[0], g.vec(g.f("DIVIDE", g.f("SUBTRACT", u, uv[0]), uv[2] - uv[0]), g.f("DIVIDE", g.f("SUBTRACT", v, uv[1]), uv[3] - uv[1])))
        return t
    def inside(uv):
        q = 1e-5
        t = [g.f("GREATER_THAN", u, uv[0] + q), g.f("LESS_THAN", u, uv[2] - q), g.f("GREATER_THAN", v, uv[1] + q), g.f("LESS_THAN", v, uv[3] - q)]
        return g.f("MULTIPLY", g.f("MULTIPLY", t[0], t[1]), g.f("MULTIPLY", t[2], t[3]))
    tot, alpha = None, 1.0
    for k in GROUPS:
        if kind == "near":
            t = tex(J["near"]["layer"][k], J["near"]["uv"]); c = t.outputs[0]; alpha = t.outputs[1]
        else:
            c = tex(f"lobby_{k}.webp").outputs[0]
            if kind == "back":
                c = g.mix(inside(J["near"]["uv"]), c, tex(J["near"]["clean"][k], J["near"]["uv"]).outputs[0])
        s_ = J["scale"][k]
        c = g.n("VectorMath", {0: c, 1: (s_, s_, s_)}, operation="MULTIPLY").outputs[0]
        tot = c if tot is None else g.add(tot, c)
    if cat != "none" and kind != "near":
        t = tex(J["cat"]["clean" if kind == "back" else "files"][cat], J["cat"]["uv"]); s_ = J["cat"]["scale"]
        tot = g.mix(t.outputs[1], tot, g.n("VectorMath", {0: t.outputs[0], 1: (s_,) * 3}, operation="MULTIPLY").outputs[0])
    e = g.n("Emission", {"Color": tot}); mx = g.n("MixShader", {0: alpha, 1: g.n("BsdfTransparent").outputs[0], 2: e.outputs[0]})
    bk = g.n("NewGeometry").outputs["Backfacing"]          # single-sided
    m2 = g.n("MixShader", {0: bk, 1: mx.outputs[0], 2: g.n("BsdfTransparent").outputs[0]})
    m.node_tree.links.new(m2.outputs[0], m.node_tree.nodes["Material Output"].inputs["Surface"])
    m.cycles.emission_sampling = "NONE"
    return m


def cmd_verify(a):
    """Looks at the proxy from inside the room, through the window opening. kind 'pano' uses the plain panorama on everything."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, "lobby_proxy.glb"))
    back, near = projector("p_back", "pano" if a.plain else "back", a.cat), projector("p_near", "pano" if a.plain else "near", a.cat)
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            o.data.materials.clear(); o.data.materials.append(near if o.name.startswith("near") else back)
    wall = pm("roomwall", "#000000", 1.0, Emission_Color="#0d1f16", Emission_Strength=0.6)
    hole = [(x, z) for x, z in [(-1.4, 0.7), (1.4, 0.7), (1.4, 1.75)] + [(1.4 * math.cos(t), 1.75 + 1.15 * math.sin(t)) for t in np.linspace(0, math.pi, 20)[1:-1]] + [(-1.4, 1.75)]]
    if not a.nowall:
        outline("wall", [(-9, -4), (9, -4), (9, 9), (-9, 9)], 0.5, wall, loc=(0, 3.2, 0), holes=[hole])
    persp_camera([float(v) for v in a.cam.split(",")], [float(v) for v in a.at.split(",")], a.fov, (a.width, round(a.width * 0.72)))
    sc = bpy.context.scene
    lights.cycles(12); sc.cycles.use_denoising = False; sc.cycles.transparent_max_bounces = 24
    sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "None"
    sc.render.filepath = os.path.join(ROOT, ".dev", "previews", a.out + ".png")
    bpy.ops.render.render(write_still=True)
    print("saved", sc.render.filepath)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd")
    ap.add_argument("--cam"); ap.add_argument("--at", default="0,40,5"); ap.add_argument("--fov", type=float, default=50)
    ap.add_argument("--view"); ap.add_argument("--width", type=int, default=0); ap.add_argument("--samples", type=int, default=64)
    ap.add_argument("--cat", default="none"); ap.add_argument("--near", type=int, default=1); ap.add_argument("--out", default="lobby")
    ap.add_argument("--nodof", action="store_true"); ap.add_argument("--plain", action="store_true"); ap.add_argument("--nowall", action="store_true"); ap.add_argument("--split", action="store_true"); ap.add_argument("--skip", default=""); ap.add_argument("--only", default="")
    a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    set_size(a.width if a.width and a.cmd in ("final", "encode") else 4096)
    if a.cmd == "final":
        cmd_final(a)
    if a.cmd == "proxy":
        cmd_proxy(a)
    if a.cmd == "verify":
        a.width = a.width or 960
        cmd_verify(a)
    if a.cmd == "encode":
        bpy.ops.wm.read_factory_settings(use_empty=True); cmd_encode(a)
    if a.cmd == "look":
        a.width = a.width or 1024
        cmd_look(a)
