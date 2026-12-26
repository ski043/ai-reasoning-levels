"""
Models the suite, bakes its light, and exports public/room/room.glb plus lightmaps.

  python art/room.py [--no-bake] [--samples N]

Blender axes: x right, y towards the stern (view), z up. glTF turns that into x, z, -y.
"""
import math, os, random, sys
from math import cos, pi, sin, sqrt, radians
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "public", "room")
WORK = os.environ.get("BAKE_DIR", os.path.join(HERE, "work"))
BAKE = "--no-bake" not in sys.argv
SAMPLES = int(sys.argv[sys.argv.index("--samples") + 1]) if "--samples" in sys.argv else 1024
random.seed(65)

W, Y0, Y1, SPRING, RISE = 4.2, -3.4, 3.0, 2.3, 2.5
WIN_Z, WIN_R = 2.42, 1.9
DOOR_X = 3.05
RIBS = [Y0 + 0.08, -2.12, -0.84, 0.44, 1.72, Y1 - 0.08]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ------------------------------------------------------------------ materials
# name: (bake colour, surface class). Class decides which mesh group it lands in.
MATS = {
    "walnut": ((0.24, 0.13, 0.075), "lit"), "walnut_dark": ((0.07, 0.035, 0.02), "lit"),
    "parquet": ((0.27, 0.15, 0.075), "lit"), "wallpaper": ((0.09, 0.16, 0.14), "lit"),
    "canvas": ((0.62, 0.53, 0.40), "lit"), "rug": ((0.08, 0.075, 0.08), "lit"),
    "chart": ((0.35, 0.3, 0.2), "lit"), "plaque": ((0.06, 0.05, 0.04), "lit"), "ledger": ((0.7, 0.62, 0.48), "lit"),
    "velvet_coral": ((0.40, 0.085, 0.045), "lit"), "velvet_teal": ((0.03, 0.14, 0.15), "lit"),
    "linen": ((0.74, 0.69, 0.60), "lit"), "wool": ((0.60, 0.33, 0.07), "lit"),
    "marble": ((0.05, 0.09, 0.08), "lit"), "leather": ((0.20, 0.08, 0.035), "lit"),
    "paper_gold": ((0.70, 0.45, 0.14), "lit"), "paper_red": ((0.40, 0.09, 0.05), "lit"), "paper_cream": ((0.78, 0.70, 0.54), "lit"),
    "iron": ((0.03, 0.03, 0.035), "lit"), "teak": ((0.33, 0.19, 0.10), "lit"),
    "balloon_gold": ((0.7, 0.45, 0.15), "lit"), "balloon_cream": ((0.75, 0.68, 0.55), "lit"), "balloon_ink": ((0.03, 0.07, 0.14), "lit"),
    "brass": ((0.60, 0.40, 0.17), "metal"), "brass_dark": ((0.20, 0.13, 0.06), "metal"), "silver": ((0.6, 0.6, 0.6), "metal"),
    "red": ((0.6, 0.01, 0.01), "metal"),
    "glass": ((1, 1, 1), "glass"), "bottle": ((0.02, 0.08, 0.03), "glass"),
    "bulb": ((1, 0.8, 0.5), "glow"), "opal": ((0.9, 0.8, 0.6), "glow"), "ember": ((1, 0.3, 0.05), "glow"), "board": ((0.03, 0.03, 0.03), "glow"),
    "hull": ((0.5, 0.5, 0.5), "ext"), "hull_trim": ((0.3, 0.2, 0.1), "ext"), "nav": ((1, 1, 1), "ext"),
}
M = {}
for key, (rgb, _) in MATS.items():
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    dif = nt.nodes.new("ShaderNodeBsdfDiffuse")
    dif.inputs["Color"].default_value = (*rgb, 1)
    nt.links.new(dif.outputs[0], out.inputs[0])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.name = "BAKE"
    nt.nodes.active = tex
    m.diffuse_color = (*rgb, 1)
    M[key] = m

# ------------------------------------------------------------------ mesh kit
PARTS = {}  # node name -> list of objects
PIVOT = {}  # node name -> origin


def obj_from(verts, faces, mat, smooth=False):
    me = bpy.data.meshes.new("m")
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(M[mat])
    me.uv_layers.new(name="UV0")
    o = bpy.data.objects.new("o", me)
    scene.collection.objects.link(o)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    return o


def select(objs):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def apply_mods(o):
    if not o.modifiers:
        return
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    o.data = me


def box_uv(o, grain=None):
    """Metre-scaled box projection with the grain (v) along the longest side."""
    me = o.data
    co = np.array([v.co for v in me.vertices])
    dims = np.ptp(co, axis=0)
    off = (random.random() * 3, random.random() * 3)
    uv = (me.uv_layers.get("UV0") or me.uv_layers.new(name="UV0")).data
    for p in me.polygons:
        a = max(range(3), key=lambda q: abs(p.normal[q]))
        u, v = [q for q in range(3) if q != a]
        if (grain is None and dims[u] > dims[v]) or grain == u:
            u, v = v, u
        for li in p.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co
            uv[li].uv = (c[u] + off[0], c[v] + off[1])


def add(o, node="room", at=None, rot=None, uv="box", grain=None, bevel=0, seg=2, smooth_angle=None):
    if bevel:
        b = o.modifiers.new("b", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = bevel, seg, "ANGLE", radians(35)
        b.harden_normals = False
    apply_mods(o)
    if uv == "box":
        box_uv(o, grain)
    if smooth_angle is not None or bevel:
        select([o])
        bpy.ops.object.shade_smooth_by_angle(angle=radians(smooth_angle or 32))
        apply_mods(o)
    mtx = Matrix.Translation(at or (0, 0, 0))
    if rot:
        mtx = mtx @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    o.data.transform(mtx)
    PARTS.setdefault(node, []).append(o)
    return o


def box(at, size, mat, node="room", bevel=0.006, rot=None, **k):
    x, y, z = (s / 2 for s in size)
    v = [(sx * x, sy * y, sz * z) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return add(obj_from(v, f, mat), node, at, rot, bevel=min(bevel, min(size) * 0.45), **k)


def lathe(profile, mat, at=(0, 0, 0), node="room", seg=32, rot=None, smooth=40, **k):
    """profile: list of (r, z)"""
    v, f = [], []
    n = len(profile)
    for i in range(seg):
        a = 2 * pi * i / seg
        v += [(max(r, 1e-4) * cos(a), max(r, 1e-4) * sin(a), z) for r, z in profile]
    for i in range(seg):
        for j in range(n - 1):
            a, b = i * n + j, ((i + 1) % seg) * n + j
            f.append((a, b, b + 1, a + 1))
    o = obj_from(v, f, mat)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    return add(o, node, at, rot, smooth_angle=smooth, **k)


def cyl(at, r, h, mat, node="room", seg=24, rot=None, bevel=0.004, **k):
    b = min(bevel, r * 0.4, h * 0.4)
    return lathe([(0, -h / 2), (r - b, -h / 2), (r, -h / 2 + b), (r, h / 2 - b), (r - b, h / 2), (0, h / 2)], mat, at, node, seg, rot, **k)


def ball(at, r, mat, node="room", seg=20, squash=1, **k):
    m = seg // 2
    return lathe([(r * sin(pi * i / m), -r * squash * cos(pi * i / m)) for i in range(m + 1)], mat, at, node, seg, **k)


def tube(pts, r, mat, node="room", closed=False, seg=8, at=None, rot=None):
    pts = [Vector(p) for p in pts]
    n = len(pts)
    v, f = [], []
    up = None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i else p
        b = pts[(i + 1) % n] if closed or i < n - 1 else p
        t = (b - a).normalized()
        if up is None:
            up = t.orthogonal().normalized()
        up = (up - t * up.dot(t)).normalized()
        s = t.cross(up)
        rr = r[i] if isinstance(r, (list, tuple)) else r
        v += [p + (up * cos(2 * pi * q / seg) + s * sin(2 * pi * q / seg)) * rr for q in range(seg)]
    for i in range(n if closed else n - 1):
        for q in range(seg):
            a, b = i * seg + q, ((i + 1) % n) * seg + q
            q2 = (q + 1) % seg - q
            f.append((a, b, b + q2, a + q2))
    if not closed:
        f += [tuple(range(seg))[::-1], tuple((n - 1) * seg + q for q in range(seg))]
    return add(obj_from(v, f, mat), node, at, rot, smooth_angle=50)


def circle(r, z=0, n=64, axis="z", c=(0, 0, 0)):
    out = []
    for i in range(n):
        a = 2 * pi * i / n
        p = (r * cos(a), r * sin(a), z) if axis == "z" else (r * cos(a), z, r * sin(a))
        out.append((p[0] + c[0], p[1] + c[1], p[2] + c[2]))
    return out


def prism(outline, y0, y1, mat, holes=(), node="room", bevel=0, at=None, rot=None, **k):
    """Extrudes an x/z outline along y, cutting holes given as outlines."""
    def solid(pts, a, b):
        n = len(pts)
        v = [(x, a, z) for x, z in pts] + [(x, b, z) for x, z in pts]
        f = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
        return obj_from(v, f, mat)

    o = solid(outline, y0, y1)
    cutters = [solid(h, y0 - 0.2, y1 + 0.2) for h in holes]
    for c in cutters:
        b = o.modifiers.new("cut", "BOOLEAN")
        b.object, b.operation, b.solver = c, "DIFFERENCE", "EXACT"
    apply_mods(o)
    for c in cutters:
        bpy.data.objects.remove(c)
    return add(o, node, at, rot, bevel=bevel, **k)


def quad(at, size, normal, mat, node="room", rot=0, node_uv=(0, 0, 1, 1)):
    """A picture-mapped rectangle. normal: '+x' '-x' '+y' '-y' '+z'"""
    w, h = size[0] / 2, size[1] / 2
    r, u = {"+x": ((0, 1, 0), (0, 0, 1)), "-x": ((0, -1, 0), (0, 0, 1)), "+y": ((-1, 0, 0), (0, 0, 1)),
            "-y": ((1, 0, 0), (0, 0, 1)), "+z": ((1, 0, 0), (0, 1, 0))}[normal]
    r, u = Vector(r), Vector(u)
    o = obj_from([-r * w - u * h, r * w - u * h, r * w + u * h, -r * w + u * h], [(0, 1, 2, 3)], mat)
    nrm = r.cross(u)
    if o.data.polygons[0].normal.dot(nrm) < 0:
        o.data.flip_normals()
    for li in o.data.loops:
        o.data.uv_layers["UV0"].data[li.index].uv = [(0, 0), (1, 0), (1, 1), (0, 1)][li.vertex_index]
    return add(o, node, at, (0, 0, rot) if rot else None, uv=None)


def disc(at, r, mat, node="room", seg=64, rot=None, axis="z"):
    v = [(0, 0, 0)] + circle(r, 0, seg)
    o = obj_from(v, [(0, 1 + i, 1 + (i + 1) % seg) for i in range(seg)], mat)
    if o.data.polygons[0].normal.z < 0:
        o.data.flip_normals()
    for li in o.data.loops:
        c = o.data.vertices[li.vertex_index].co
        o.data.uv_layers["UV0"].data[li.index].uv = (c.x / r / 2 + 0.5, c.y / r / 2 + 0.5)
    return add(o, node, at, rot, uv=None)


def text(s, size, depth, mat, at, rot, node="room", fontfile="Bodoni 72 Smallcaps Book.ttf"):
    cu = bpy.data.curves.new("t", "FONT")
    cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y = s, size, depth, "CENTER", "CENTER"
    cu.resolution_u = 4
    try:
        cu.font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/" + fontfile)
    except RuntimeError:
        pass
    t = bpy.data.objects.new("t", cu)
    scene.collection.objects.link(t)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(t.evaluated_get(dg))
    bpy.data.objects.remove(t)
    me.materials.clear()
    me.materials.append(M[mat])
    for l in list(me.uv_layers):
        me.uv_layers.remove(l)
    me.uv_layers.new(name="UV0")
    o = bpy.data.objects.new("o", me)
    scene.collection.objects.link(o)
    return add(o, node, at, rot)


def soft_box(size, mat, node="room", at=(0, 0, 0), rot=None, n=20, puff=0.5, wrinkle=0.006, seed=0, pinch=0.06, uv_scale=1):
    """A stuffed cushion: seam all around, fat in the middle, pulled corners."""
    a, b, h = (s / 2 for s in size)
    v, f = [], []
    for side in (1, -1):
        for j in range(n + 1):
            for i in range(n + 1):
                u, w = i / n * 2 - 1, j / n * 2 - 1
                e = (max(0, 1 - abs(u) ** 2.6) * max(0, 1 - abs(w) ** 2.6)) ** puff
                pin = 1 - pinch * (1 - e) * (abs(u) * abs(w) - 0.35) * -1.2
                nz = noise.noise(Vector((u * 2.4 + seed, w * 2.4, side * 3))) * wrinkle * 3
                edge = noise.noise(Vector((u * 5 + seed, w * 5, 9 * side))) * wrinkle
                v.append((a * u * pin, b * w * pin, side * h * e + (nz + edge) * e))
    m = (n + 1) ** 2
    for side in range(2):
        for j in range(n):
            for i in range(n):
                q = side * m + j * (n + 1) + i
                f.append((q, q + 1, q + n + 2, q + n + 1))
    o = obj_from(v, f, mat)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    return add(o, node, at, rot, smooth_angle=80)


def pivot(node, at):
    PIVOT[node] = Vector(at)


# ------------------------------------------------------------------ shell
def arc(n=48, inset=0.0):
    return [((W - inset) * cos(pi * i / n), SPRING + (RISE - inset) * sin(pi * i / n)) for i in range(n + 1)]


def profile(inset=0.0):
    return [(-(W - inset), 0), ((W - inset), 0)] + arc(48, inset)


def vault_z(x):
    return SPRING + RISE * sqrt(max(0, 1 - (x / W) ** 2))


def door_outline(x, half=0.5, top=2.0, base=0.02, n=14):
    return [(x - half, base), (x + half, base)] + [(x + half * cos(pi * i / n), top + half * sin(pi * i / n)) for i in range(n + 1)]


def round_outline(r, z=WIN_Z, n=96):
    return [(r * cos(2 * pi * i / n), z + r * sin(2 * pi * i / n)) for i in range(n)]


# floor
o = obj_from([(-W, Y0, 0), (W, Y0, 0), (W, Y1 + 0.2, 0), (-W, Y1 + 0.2, 0)], [(0, 1, 2, 3)], "parquet")
if o.data.polygons[0].normal.z < 0:
    o.data.flip_normals()
add(o, "shell", grain=1)

# end and back walls
prism(profile(), Y1, Y1 + 0.2, "walnut", [round_outline(WIN_R), door_outline(DOOR_X), door_outline(-DOOR_X)], "shell", grain=2)
prism(profile(), Y0 - 0.1, Y0, "wallpaper", node="shell", grain=2)

# vault: quilted canvas between the ribs
def vault():
    v, f = [], []
    nt, ny = 96, 60
    for j in range(ny + 1):
        y = Y0 + (Y1 - Y0) * j / ny
        cell = next((i for i in range(5) if y <= RIBS[i + 1]), 4)
        s = min(max((y - RIBS[cell]) / (RIBS[cell + 1] - RIBS[cell]), 0), 1)
        for i in range(nt + 1):
            t = pi * i / nt
            puff = 0.055 * (sin(pi * s) ** 0.6) * abs(sin(8 * t)) ** 0.6
            v.append(((W - puff) * cos(t), y, SPRING + (RISE - puff) * sin(t)))
    for j in range(ny):
        for i in range(nt):
            q = j * (nt + 1) + i
            f.append((q, q + 1, q + nt + 2, q + nt + 1))
    o = obj_from(v, f, "canvas", True)
    if o.data.polygons[nt // 2].normal.z > 0:
        o.data.flip_normals()
    add(o, "shell")
vault()

def rib(y, width, depth, mat, node):
    pts = [(W, 0)] + arc(40) + [(-W, 0)]
    v, f = [], []
    n = len(pts)
    for i, (x, z) in enumerate(pts):
        if z <= SPRING + 1e-6:
            nx, nz = (-1 if x > 0 else 1), 0
        else:
            nx, nz = -x / W**2, -(z - SPRING) / RISE**2
            l = math.hypot(nx, nz)
            nx, nz = nx / l, nz / l
        for dy, d in ((-width / 2, 0), (-width / 2, depth), (width / 2, depth), (width / 2, 0)):
            v.append((x + nx * d, y + dy, z + nz * d))
    for i in range(n - 1):
        for q in range(3):
            a, b = i * 4 + q, (i + 1) * 4 + q
            f.append((a, b, b + 1, a + 1))
    add(obj_from(v, f, mat), node, bevel=0.012 if depth > 0.1 else 0, grain=2, smooth_angle=30)

for y in RIBS:
    rib(y, 0.16, 0.13, "walnut", "shell")
    rib(y, 0.028, 0.142, "brass", "room")
for k in range(1, 8):
    t = pi * k / 8
    tube([((W - 0.03) * cos(t), Y0, SPRING + (RISE - 0.03) * sin(t)), ((W - 0.03) * cos(t), Y1, SPRING + (RISE - 0.03) * sin(t))], 0.014, "brass")

# side walls
for s in (-1, 1):
    o = obj_from([(s * W, Y0, 0), (s * W, Y1, 0), (s * W, Y1, SPRING), (s * W, Y0, SPRING)], [(0, 1, 2, 3)], "wallpaper")
    if o.data.polygons[0].normal.x * s > 0:
        o.data.flip_normals()
    add(o, "shell", grain=2)
    box((s * (W - 0.02), (Y0 + Y1) / 2, 0.475), (0.04, Y1 - Y0, 0.95), "walnut", "shell", grain=2, bevel=0)
    box((s * (W - 0.05), (Y0 + Y1) / 2, 0.97), (0.10, Y1 - Y0, 0.05), "walnut", "shell", bevel=0.012)
    box((s * (W - 0.055), (Y0 + Y1) / 2, 0.935), (0.09, Y1 - Y0, 0.014), "brass")
    box((s * (W - 0.035), (Y0 + Y1) / 2, 0.08), (0.07, Y1 - Y0, 0.16), "walnut_dark", "shell", bevel=0.012)
    box((s * (W - 0.09), (Y0 + Y1) / 2, SPRING), (0.18, Y1 - Y0, 0.10), "walnut", "shell", bevel=0.02)
    box((s * (W - 0.185), (Y0 + Y1) / 2, SPRING), (0.012, Y1 - Y0, 0.03), "brass")
    for a, b in zip(RIBS, RIBS[1:]):
        mid, wd = (a + b) / 2, b - a - 0.34
        box((s * (W - 0.05), mid, 0.54), (0.03, wd, 0.58), "walnut", "shell", bevel=0.014, grain=2)
        for dz, h in ((0.54 + 0.33, 0.02), (0.54 - 0.33, 0.02)):
            box((s * (W - 0.05), mid, dz), (0.024, wd + 0.09, h), "walnut_dark", "shell")
box((0, Y0 + 0.02, 0.475), (2 * W, 0.04, 0.95), "walnut", "shell", grain=2, bevel=0)
box((0, Y0 + 0.05, 0.97), (2 * W, 0.10, 0.05), "walnut", "shell", bevel=0.012)
box((0, Y0 + 0.035, 0.08), (2 * W, 0.07, 0.16), "walnut_dark", "shell", bevel=0.012)

# sunburst inlay on the end wall
for deg in range(0, 181, 9):
    a = radians(deg)
    r0, r = 2.13, 2.13
    while r < 6:
        x, z = r * cos(a), WIN_Z + r * sin(a)
        if z > vault_z(x) - 0.16 or abs(x) > W - 0.16 or (abs(abs(x) - DOOR_X) < 0.62 and z < 2.72):
            break
        r += 0.02
    if r - r0 > 0.12:
        c = (r + r0) / 2
        box((c * cos(a), Y1 - 0.004, WIN_Z + c * sin(a)), (r - r0, 0.012, 0.016), "brass", rot=(0, -a, 0), bevel=0.003)
for s in (-1, 1):
    for z in (0.35, 0.60, 0.85, 1.10, 1.35, 1.60):
        x0 = sqrt(max(0, 2.13**2 - (z - WIN_Z) ** 2)) if abs(z - WIN_Z) < 2.13 else 0
        x1 = DOOR_X - 0.62
        if s > 0 and z in (1.10, 1.35):
            continue
        if x1 - x0 > 0.1:
            box((s * (x0 + x1) / 2, Y1 - 0.004, z), (x1 - x0, 0.012, 0.016), "brass", bevel=0.003)

# ------------------------------------------------------------------ clock window
def ring_y(profile_pts, mat, node="room", seg=96, y=0, z=WIN_Z):
    """profile (r, y)"""
    lathe([(r, -yy) for r, yy in profile_pts], mat, (0, y, z), node, seg, (pi / 2, 0, 0))

ring_y([(1.86, 0.24), (1.86, -0.04), (1.90, -0.09), (1.98, -0.10), (2.05, -0.06), (2.08, 0.0), (2.08, 0.04)], "brass", y=Y1)
ring_y([(1.86, 0.02), (1.50, 0.02), (1.50, 0.05), (1.86, 0.05), (1.86, 0.02)], "opal", "dial", y=Y1)
ring_y([(1.525, 0.0), (1.52, -0.02), (1.49, -0.03), (1.46, -0.02), (1.455, 0.08), (1.525, 0.08)], "brass", y=Y1)
disc((0, Y1 + 0.06, WIN_Z), 1.48, "glass", "window_glass", 72, (pi / 2, 0, 0))
for k, s in enumerate(["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"]):
    a = pi / 2 - k * pi / 6
    text(s, 0.30, 0.006, "brass_dark", (1.68 * cos(a), Y1 - 0.0, WIN_Z + 1.68 * sin(a)), (pi / 2, -(a - pi / 2), 0))
for k in range(60):
    a = k * pi / 30
    l = 0.075 if k % 5 == 0 else 0.035
    r = 1.45 - l / 2
    box((r * cos(a), Y1 + 0.04, WIN_Z + r * sin(a)), (l, 0.012, 0.022 if k % 5 == 0 else 0.008), "brass_dark", rot=(0, -a, 0), bevel=0.001)
for a in (45, 135, 225, 315):  # slim glazing bars
    a = radians(a)
    tube([(0.33 * cos(a), Y1 + 0.07, WIN_Z + 0.33 * sin(a)), (1.47 * cos(a), Y1 + 0.07, WIN_Z + 1.47 * sin(a))], 0.012, "brass_dark")
tube(circle(0.33, Y1 + 0.07, 48, "y", (0, 0, WIN_Z)), 0.012, "brass_dark", closed=True)

def hand(node, length, width, tail, y, mat="brass"):
    pivot(node, (0, y, WIN_Z))
    pts = [(-width * 0.35, -tail), (width * 0.35, -tail), (width * 0.3, 0), (width, length * 0.62), (0, length), (-width, length * 0.62), (-width * 0.3, 0)]
    prism([(x, z + WIN_Z) for x, z in pts], y - 0.006, y + 0.006, mat, node=node, bevel=0.003)
hand("hand_hour", 0.88, 0.075, 0.2, Y1 - 0.02)
hand("hand_minute", 1.36, 0.052, 0.28, Y1 - 0.045)
pivot("hand_second", (0, Y1 - 0.065, WIN_Z))
box((0, Y1 - 0.065, WIN_Z + 0.5), (0.012, 0.006, 1.75), "red", "hand_second", bevel=0.001)
cyl((0, Y1 - 0.065, WIN_Z - 0.28), 0.045, 0.008, "red", "hand_second", rot=(pi / 2, 0, 0))
cyl((0, Y1 - 0.05, WIN_Z), 0.06, 0.09, "brass", rot=(pi / 2, 0, 0))

# ------------------------------------------------------------------ balcony doors
for s, node in ((1, "door_right"), (-1, "door_left")):
    x = s * DOOR_X
    prism(door_outline(x, 0.60, 2.0, 0.0), Y1 - 0.05, Y1 + 0.0, "brass", [door_outline(x, 0.50, 2.0, -0.1)], bevel=0.012)
    pivot(node, (x + s * 0.49, Y1 + 0.15, 0))
    prism(door_outline(x, 0.485, 2.0, 0.03), Y1 + 0.12, Y1 + 0.17, "walnut", [door_outline(x, 0.40, 2.0, 0.62)], node, bevel=0.008, grain=2)
    prism(door_outline(x, 0.41, 2.0, 0.61), Y1 + 0.112, Y1 + 0.178, "brass", [door_outline(x, 0.385, 2.0, 0.635)], node, bevel=0.003)
    prism(door_outline(x, 0.40, 2.0, 0.62), Y1 + 0.143, Y1 + 0.147, "glass", node=node)
    box((x, Y1 + 0.145, 2.0), (0.80, 0.03, 0.022), "brass", node)
    for a in (45, 90, 135):
        a = radians(a)
        box((x + 0.2 * cos(a), Y1 + 0.145, 2.0 + 0.2 * sin(a)), (0.40, 0.024, 0.014), "brass", node, rot=(0, -a, 0))
    for yy in (0.09, 0.20):
        tube([(x - s * 0.44, Y1 + yy, 0.95), (x - s * 0.44, Y1 + yy, 1.35)], 0.012, "brass", node)
    box((x, Y1 + 0.1, 0.012), (1.0, 0.24, 0.024), "brass")

# ------------------------------------------------------------------ light switch
SW = (2.24, Y1 - 0.02, 1.23)
prism([(SW[0] + 0.085 * cos(a), SW[2] + 0.13 * sin(a)) for a in [2 * pi * i / 40 for i in range(40)]], Y1 - 0.03, Y1, "brass", bevel=0.008)
box((SW[0], Y1 - 0.034, SW[2]), (0.03, 0.012, 0.11), "brass_dark")
pivot("switch_lever", (SW[0], Y1 - 0.03, SW[2]))
tube([(SW[0], Y1 - 0.03, SW[2]), (SW[0], Y1 - 0.125, SW[2])], [0.009, 0.013], "brass", "switch_lever")
ball((SW[0], Y1 - 0.135, SW[2]), 0.024, "red", "switch_lever")

# ------------------------------------------------------------------ balcony
A, B, BY = 4.7, 2.9, Y1 + 0.2
for i in range(-32, 33):
    x = i * 0.146
    if abs(x) < A - 0.05:
        l = B * sqrt(1 - (x / A) ** 2)
        if l > 0.1:
            box((x, BY + l / 2, -0.045), (0.138, l, 0.05), "teak", "shell", bevel=0.005, grain=1)
def rail(t, a=A - 0.08, b=B - 0.08):
    return a * cos(t), BY + b * sin(t)
def sweep_rail(z, r, mat, node="room", a=A - 0.08, b=B - 0.08):
    tube([(*rail(pi * i / 72, a, b), z) for i in range(73)], r, mat, node, seg=10)
sweep_rail(-0.09, 0.10, "brass_dark", a=A, b=B)
sweep_rail(1.06, 0.036, "walnut", "shell")
sweep_rail(0.99, 0.012, "brass")
for z in (0.16, 0.36, 0.56, 0.76):
    sweep_rail(z, 0.007, "brass")
for i in range(19):
    t = pi * (i / 18 * 0.985 + 0.0075)
    x, y = rail(t)
    cyl((x, y, 0.5), 0.017, 1.05, "brass", seg=12)
    ball((x, y, 1.115), 0.026, "brass", seg=12)

# deck lanterns
for t in (0.27, 0.73):
    x, y = rail(pi * t)
    lathe([(0.0, 0), (0.05, 0), (0.05, 0.02), (0.012, 0.035)], "brass", (x, y, 1.13), seg=16)
    lathe([(0.03, 0.03), (0.052, 0.07), (0.052, 0.15), (0.03, 0.18)], "bulb", (x, y, 1.13), "bulbs", seg=16)
    lathe([(0.06, 0.175), (0.055, 0.19), (0.015, 0.235), (0, 0.24)], "brass", (x, y, 1.13), seg=16)
    for q in range(6):
        a = q * pi / 3
        tube([(x + 0.056 * cos(a), y + 0.056 * sin(a), 1.15), (x + 0.056 * cos(a), y + 0.056 * sin(a), 1.31)], 0.0035, "brass", seg=6)

# telescope
TX, TY = 1.75, 4.95
for q in range(3):
    a = q * 2 * pi / 3 + 0.5
    tube([(TX, TY, 1.12), (TX + 0.36 * cos(a), TY + 0.36 * sin(a), 0)], [0.018, 0.012], "walnut", "shell")
ball((TX, TY, 1.15), 0.05, "brass")
def scope(p0, p1, r, mat="brass"):
    d = Vector((-0.22, 1, 0.16)).normalized()
    base = Vector((TX, TY, 1.24))
    tube([base + d * p0, base + d * p1], r, mat, seg=20)
scope(-0.42, -0.34, 0.024, "brass_dark"); scope(-0.36, -0.08, 0.030); scope(-0.10, 0.46, 0.042, "leather"); scope(-0.11, -0.07, 0.047); scope(0.44, 0.62, 0.052)

# steamer chair with a blanket
def deck_chair(cx, cy, rot):
    L = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(rot, 4, "Z")
    def P(x, y, z):
        return tuple(L @ Vector((x, y, z)))
    seat = [(-0.62, 1.02), (-0.18, 0.40), (0.0, 0.33), (0.45, 0.38), (0.95, 0.20)]
    for s in (-0.29, 0.29):
        tube([P(u, s, z) for u, z in seat], 0.02, "teak", "shell")
        tube([P(-0.38, s, 0), P(0.25, s, 0.62), P(0.33, s, 0.62)], 0.018, "teak", "shell")
        tube([P(0.55, s, 0), P(0.05, s, 0.62), P(-0.2, s, 0.62)], 0.018, "teak", "shell")
        tube([P(-0.38, s * 1.12, 0.625), P(0.36, s * 1.12, 0.625)], 0.022, "teak", "shell")
    for (u0, z0), (u1, z1) in zip(seat, seat[1:]):
        n = max(2, int(math.hypot(u1 - u0, z1 - z0) / 0.075))
        for q in range(n):
            f = (q + 0.5) / n
            u, z = u0 + (u1 - u0) * f, z0 + (z1 - z0) * f
            box(P(u, 0, z + 0.015), (0.055, 0.58, 0.014), "teak", "shell", rot=(0, -math.atan2(z1 - z0, u1 - u0), rot), bevel=0.004)
    v, f = [], []
    for i in range(25):
        for j in range(17):
            u = -0.1 + i / 24 * 0.95
            w = (j / 16 - 0.5) * 0.92
            z = np.interp(u, [p[0] for p in seat], [p[1] for p in seat]) + 0.045
            over = max(0, abs(w) - 0.30)
            z -= over * 1.7 + 0
            z += 0.012 * noise.noise(Vector((u * 6, w * 6, cx)))
            v.append(P(u, w * (1 - over * 0.8) + 0.012 * sin(u * 20) * over * 4, z))
    for i in range(24):
        for j in range(16):
            q = i * 17 + j
            f.append((q, q + 1, q + 18, q + 17))
    o = obj_from(v, f, "wool", True)
    m = o.modifiers.new("s", "SOLIDIFY"); m.thickness = 0.018
    add(o, "shell", smooth_angle=60)
deck_chair(-1.9, 4.65, pi / 2 - 0.12)

# ------------------------------------------------------------------ red button pedestal
PX, PY = 0.0, 1.95
lathe([(0, 0), (0.26, 0), (0.26, 0.03), (0.22, 0.05), (0.20, 0.09), (0.10, 0.13), (0.075, 0.20), (0.065, 0.55), (0.075, 0.70), (0.11, 0.76), (0.12, 0.80), (0.0, 0.80)], "brass", (PX, PY, 0), seg=40)
TILT = radians(24)
def on_top(h):
    return (PX, PY - sin(TILT) * h, 0.88 + cos(TILT) * h)
lathe([(0, -0.09), (0.12, -0.09), (0.19, -0.03), (0.205, 0.0), (0.205, 0.022), (0.188, 0.03), (0.182, 0.022), (0, 0.022)], "brass", on_top(0), seg=48, rot=(TILT, 0, 0))
disc(on_top(0.0235), 0.182, "plaque", rot=(TILT, 0, 0))
lathe([(0.066, 0.022), (0.066, 0.05), (0.078, 0.055), (0.090, 0.05), (0.094, 0.022)], "brass", on_top(0), seg=40, rot=(TILT, 0, 0))
pivot("red_button", on_top(0.02))
lathe([(0, 0), (0.063, 0), (0.063, 0.045), (0.058, 0.062), (0.040, 0.076), (0.018, 0.082), (0, 0.083)], "red", on_top(0.02), "red_button", 40, (TILT, 0, 0))

# rug
disc((0, 0.1, 0.012), 1.65, "rug", seg=96)
lathe([(1.65, 0.0), (1.652, 0.008), (1.645, 0.012)], "wool", (0, 0.1, 0), seg=96)

# ------------------------------------------------------------------ bed
BX, BYC = -3.05, -0.62
box((BX - 0.02, BYC, 0.27), (2.16, 1.98, 0.22), "walnut", bevel=0.03, seg=3)
box((BX - 0.02, BYC, 0.385), (2.175, 1.995, 0.02), "brass", bevel=0.006)
for sx in (-0.92, 0.92):
    for sy in (-0.85, 0.85):
        cyl((BX + sx, BYC + sy, 0.08), 0.03, 0.17, "brass", seg=16)
box((BX, BYC, 0.50), (2.04, 1.88, 0.25), "linen", bevel=0.07, seg=4)
nch = 13
for i in range(nch):  # fan-shaped channel headboard
    f = (i + 0.5) / nch * 2 - 1
    h = 0.62 + 0.52 * sqrt(max(0, 1 - (abs(f) ** 2.2)))
    w = 2.15 / nch
    box((-4.06, BYC + f * 1.075, 0.35 + h / 2), (0.13, w * 0.985, h), "velvet_coral", bevel=0.062, seg=5)
pts = []
for i in range(41):
    f = i / 40 * 2 - 1
    pts.append((-4.07, BYC + f * 1.10, 0.36 + 0.62 + 0.52 * sqrt(max(0, 1 - abs(f) ** 2.2)) + 0.012))
tube([(-4.07, BYC - 1.10, 0.1)] + pts + [(-4.07, BYC + 1.10, 0.1)], 0.018, "brass")
for i, (px, py, rz, tilt, m) in enumerate(((-3.80, -1.08, 0.03, 0.95, "linen"), (-3.80, -0.14, -0.05, 0.95, "linen"), (-3.57, -1.04, -0.05, 0.72, "linen"), (-3.58, -0.20, 0.06, 0.72, "linen"))):
    soft_box((0.50, 0.82, 0.24), m, at=(px, py, 0.80), rot=(0, tilt, rz), seed=i * 7, wrinkle=0.011)
pivot("float_cushion", (-3.30, -0.62, 0.79))
soft_box((0.40, 0.40, 0.18), "velvet_teal", "float_cushion", (-3.30, -0.62, 0.79), (0, 0.70, 0.12), seed=3, wrinkle=0.005)

def cloth(nx, ny, size, at, mat, frames=55, thick=0.03, colliders=(), stiff=0.6):
    v = [((i / nx - 0.5) * size[0], (j / ny - 0.5) * size[1], 0.012 * noise.noise(Vector((i * 0.25, j * 0.25, at[0])))) for j in range(ny + 1) for i in range(nx + 1)]
    f = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    o = obj_from(v, f, mat, True)
    o.location = at
    c = o.modifiers.new("c", "CLOTH")
    s = c.settings
    s.quality, s.mass, s.bending_stiffness, s.tension_stiffness, s.compression_stiffness = 8, 0.35, stiff, 12, 12
    s.air_damping = 2
    c.collision_settings.distance_min = 0.012
    c.collision_settings.use_self_collision = True
    c.collision_settings.self_distance_min = 0.01
    c.point_cache.frame_end = frames
    cols = []
    for ca, cs in colliders:
        x, y, z = (q / 2 for q in cs)
        vv = [(sx * x, sy * y, sz * z) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        ff = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        co = obj_from(vv, ff, mat)
        co.location = ca
        b = co.modifiers.new("b", "BEVEL"); b.width, b.segments = min(0.06, min(cs) * 0.4), 3
        k = co.modifiers.new("k", "COLLISION")
        co.collision.thickness_outer = 0.01
        co.collision.cloth_friction = 12
        cols.append(co)
    for fr in range(1, frames + 1):
        scene.frame_set(fr)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    o.data = me
    o.location = (0, 0, 0)
    me.transform(Matrix.Translation(at))
    for co in cols:
        bpy.data.objects.remove(co)
    uv = me.uv_layers["UV0"].data
    for li in me.loops:
        i, j = li.vertex_index % (nx + 1), li.vertex_index // (nx + 1)
        uv[li.index].uv = (i / nx * size[0], j / ny * size[1])
    so = o.modifiers.new("s", "SOLIDIFY"); so.thickness, so.offset = thick, 1
    su = o.modifiers.new("u", "SUBSURF"); su.levels = 1
    scene.frame_set(1)
    return add(o, "room", uv=None, smooth_angle=80)

bed_col = [((BX, BYC, 0.50), (2.06, 1.90, 0.26)), ((BX - 0.02, BYC, 0.2), (2.18, 2.0, 0.4))]
cloth(62, 80, (1.62, 2.50), (-2.72, BYC, 0.72), "linen", 60, 0.045, bed_col, 1.4)
cloth(26, 84, (0.62, 2.50), (-2.38, BYC, 0.80), "wool", 60, 0.012, [((BX, BYC, 0.525), (2.12, 1.99, 0.33)), ((BX - 0.02, BYC, 0.2), (2.27, 2.12, 0.4))], 0.5)

def globe_lamp(x, y, z, r=0.085):
    lathe([(0, 0), (0.075, 0), (0.075, 0.012), (0.03, 0.03), (0.014, 0.06), (0.012, 0.17), (0.035, 0.19), (0.045, 0.205), (0, 0.205)], "brass", (x, y, z), seg=28)
    ball((x, y, z + 0.20 + r * 0.95), r, "bulb", "bulbs", 28)
for y in (-1.97, 0.73):
    box((-3.90, y, 0.30), (0.46, 0.46, 0.52), "walnut", bevel=0.02, seg=3)
    box((-3.90, y, 0.575), (0.50, 0.50, 0.03), "marble", bevel=0.01)
    for z in (0.20, 0.41):
        box((-3.665, y, z), (0.02, 0.40, 0.18), "walnut_dark", bevel=0.006)
        ball((-3.645, y, z), 0.014, "brass", seg=12)
    globe_lamp(-3.95, y, 0.59)
pivot("float_book", (-3.78, 0.86, 0.615))
box((-3.78, 0.86, 0.608), (0.15, 0.21, 0.032), "paper_cream", "float_book", rot=(0, 0, 0.4), bevel=0.002)
for dz in (-0.018, 0.018):
    box((-3.78, 0.86, 0.608 + dz), (0.16, 0.22, 0.004), "leather", "float_book", rot=(0, 0, 0.4), bevel=0.001)
for k, dy in enumerate((0, 0.13)):
    n = f"float_slipper{k}"
    pivot(n, (-1.72, -0.2 + dy, 0.04))
    lathe([(0, 0), (0.045, 0), (0.05, 0.008), (0.045, 0.016), (0, 0.016)], "leather", (-1.72, -0.2 + dy, 0.02), n, 20)
    o = PARTS[n][-1]; o.data.transform(Matrix.Translation((-1.72, -0.2 + dy, 0)) @ Matrix.Diagonal((2.5, 1, 1, 1)) @ Matrix.Translation((1.72, 0.2 - dy, 0)))
    soft_box((0.13, 0.11, 0.09), "velvet_coral", n, (-1.665, -0.2 + dy, 0.05), n=8, puff=0.4, wrinkle=0)

# ------------------------------------------------------------------ stove
SX, SY = -3.72, 1.95
lathe([(0, 0.14), (0.20, 0.14), (0.23, 0.17), (0.23, 0.22), (0.205, 0.24), (0.205, 0.66), (0.235, 0.68), (0.235, 0.71), (0.17, 0.76), (0.07, 0.80), (0.07, 0.86), (0, 0.86)], "iron", (SX, SY, 0), seg=32)
for q in range(4):
    a = pi / 4 + q * pi / 2
    tube([(SX + 0.16 * cos(a), SY + 0.16 * sin(a), 0.16), (SX + 0.21 * cos(a), SY + 0.21 * sin(a), 0.0)], [0.022, 0.012], "brass")
tube([(SX, SY, 0.8), (SX, SY, vault_z(SX) + 0.02)], 0.055, "iron", seg=20)
for z in (0.70, 0.225, 1.2):
    tube(circle(0.237 if z < 1 else 0.06, z, 40, "z", (SX, SY, 0)), 0.008, "brass", closed=True)
STA = -0.55
sd = Vector((cos(STA), sin(STA), 0))
stp = Vector((SX, SY, 0.45)) + sd * 0.20
box(stp, (0.03, 0.27, 0.25), "brass", rot=(0, 0, STA), bevel=0.012)
box(stp + sd * 0.012, (0.012, 0.21, 0.19), "ember", "embers", rot=(0, 0, STA), bevel=0.002)
for q in range(-2, 3):
    p = stp + sd * 0.022 + Vector((-sd.y, sd.x, 0)) * q * 0.035
    tube([p + Vector((0, 0, -0.10)), p + Vector((0, 0, 0.10))], 0.005, "iron", seg=6)
cyl((SX, SY, 0.012), 0.42, 0.024, "marble", seg=48)

# ------------------------------------------------------------------ desk: the ledger and the board
DX, DY = 3.78, 0.42
box((DX, DY, 0.755), (0.74, 1.70, 0.045), "walnut", bevel=0.016, seg=3)
box((DX - 0.02, DY, 0.779), (0.56, 1.30, 0.004), "leather", bevel=0.001)
box((DX, DY, 0.728), (0.745, 1.705, 0.012), "brass", bevel=0.003)
for s in (-1, 1):
    box((DX + 0.02, DY + s * 0.64, 0.40), (0.62, 0.36, 0.66), "walnut", bevel=0.02, seg=3)
    for z in (0.20, 0.40, 0.60):
        box((DX - 0.295, DY + s * 0.64, z), (0.016, 0.31, 0.17), "walnut_dark", bevel=0.005)
        tube([(DX - 0.315, DY + s * 0.64 - 0.05, z), (DX - 0.33, DY + s * 0.64, z), (DX - 0.315, DY + s * 0.64 + 0.05, z)], 0.006, "brass", seg=6)
pivot("ledger", (DX - 0.08, DY, 0.80))
box((DX - 0.08, DY, 0.789), (0.40, 0.58, 0.014), "leather", "ledger", bevel=0.004)
box((DX - 0.08, DY, 0.806), (0.37, 0.55, 0.026), "paper_cream", "ledger", bevel=0.004)
quad((DX - 0.08, DY, 0.8205), (0.54, 0.365), "+z", "ledger", "ledger", rot=-pi / 2)
tube([(DX - 0.06, DY - 0.20, 0.832), (DX + 0.06, DY + 0.02, 0.834)], [0.003, 0.007], "brass", "ledger")
lathe([(0, 0), (0.04, 0), (0.042, 0.02), (0.022, 0.05), (0.026, 0.056), (0, 0.056)], "bottle", (DX + 0.2, DY - 0.36, 0.78), "bottles", seg=20)
# banker's lamp
LX, LY = DX + 0.16, DY + 0.62
lathe([(0, 0), (0.085, 0), (0.085, 0.015), (0.03, 0.03), (0.012, 0.05), (0.012, 0.32)], "brass", (LX, LY, 0.778), seg=28)
tube([(LX, LY, 1.09), (LX - 0.05, LY, 1.13), (LX - 0.12, LY, 1.12)], 0.009, "brass")
lathe([(0.03, 0.05), (0.07, 0.045), (0.115, 0.01), (0.13, -0.035), (0.126, -0.035), (0.11, 0.005), (0.065, 0.038), (0.03, 0.044)], "brass", (LX - 0.12, LY, 1.09), seg=32)
ball((LX - 0.12, LY, 1.085), 0.035, "bulb", "bulbs", 16)
# departures-style board
box((W - 0.09, DY, 1.72), (0.18, 1.86, 0.98), "walnut_dark", bevel=0.02, seg=3)
box((W - 0.182, DY, 1.72), (0.02, 1.78, 0.90), "brass", bevel=0.008)
quad((W - 0.194, DY, 1.72), (1.70, 0.82), "-x", "board", "board")
for s in (-1, 1):
    tube([(W - 0.09, DY + s * 0.6, 2.2), (W - 0.24, DY + s * 0.6, 2.26), (W - 0.30, DY + s * 0.6, 2.24)], 0.008, "brass")

# desk chair
CX, CY = 3.02, 0.42
soft_box((0.46, 0.46, 0.13), "velvet_teal", at=(CX, CY, 0.49), n=14, puff=0.28, wrinkle=0.002, seed=5)
box((CX, CY, 0.435), (0.44, 0.44, 0.03), "walnut", bevel=0.012)
for i in range(7):
    a = pi + (i / 6 - 0.5) * 1.5
    box((CX + 0.05 + 0.27 * cos(a), CY + 0.27 * sin(a), 0.72), (0.06, 0.066, 0.36), "velvet_teal", rot=(0, 0, a), bevel=0.028, seg=4)
tube([(CX + 0.05 + 0.31 * cos(pi + (i / 12 - 0.5) * 1.75), CY + 0.31 * sin(pi + (i / 12 - 0.5) * 1.75), 0.66) for i in range(13)], 0.011, "brass")
cyl((CX, CY, 0.24), 0.022, 0.38, "brass", seg=16)
for q in range(5):
    a = q * 2 * pi / 5
    tube([(CX, CY, 0.09), (CX + 0.27 * cos(a), CY + 0.27 * sin(a), 0.03)], [0.018, 0.011], "brass")
    ball((CX + 0.27 * cos(a), CY + 0.27 * sin(a), 0.022), 0.022, "iron", seg=10)

# ------------------------------------------------------------------ bar with gramophone
QX, QY = 3.86, -2.02
box((QX, QY, 0.50), (0.56, 1.44, 0.92), "walnut", bevel=0.025, seg=3)
box((QX - 0.01, QY, 0.98), (0.62, 1.50, 0.04), "marble", bevel=0.012)
for i in range(16):
    y = QY - 0.66 + i * 0.088
    cyl((QX - 0.285, y, 0.51), 0.036, 0.74, "walnut_dark", seg=12, bevel=0.01)
for z in (0.12, 0.90):
    box((QX - 0.29, QY, z), (0.05, 1.46, 0.02), "brass")
box((W - 0.09, QY, 1.62), (0.14, 1.20, 0.03), "walnut", bevel=0.008)
for i in range(7):
    y = QY - 0.5 + i * 0.165
    h = random.uniform(0.22, 0.30)
    r = random.uniform(0.032, 0.042)
    lathe([(0, 0), (r, 0), (r, h * 0.6), (r * 0.35, h * 0.78), (r * 0.35, h), (0, h)], "bottle" if i % 3 else "glass", (W - 0.09, y, 1.635), "bottles", seg=18)
    ball((W - 0.09, y, 1.635 + h + 0.01), 0.018, "brass", seg=10)
GX, GY = 3.86, -2.36
box((GX, GY, 1.07), (0.36, 0.36, 0.13), "walnut", bevel=0.015, seg=3)
box((GX, GY, 1.015), (0.39, 0.39, 0.02), "brass", bevel=0.006)
pivot("record", (GX, GY, 1.145))
cyl((GX, GY, 1.145), 0.15, 0.006, "iron", "record", 40, bevel=0.001)
cyl((GX, GY, 1.149), 0.05, 0.003, "velvet_coral", "record", 24, bevel=0.0005)
HB = Vector((GX + 0.12, GY - 0.10, 1.13))
path = [HB, HB + Vector((0.02, -0.01, 0.16)), HB + Vector((-0.0, 0.01, 0.28)), HB + Vector((-0.08, 0.07, 0.36))]
tube(path, [0.012, 0.016, 0.022, 0.03], "brass", "horn", seg=16)
def horn():
    ax = Vector((-0.75, 0.55, 0.45)).normalized()
    q = Vector((0, 0, 1)).rotation_difference(ax).to_euler()
    v, f = [], []
    seg, n = 48, 18
    for i in range(n):
        t = i / (n - 1)
        for k in range(seg):
            a = 2 * pi * k / seg
            r = 0.028 + 0.25 * t**2.6
            r *= 1 + 0.07 * t**3 * abs(cos(4 * a))
            v.append((r * cos(a), r * sin(a), 0.40 * t - 0.06 * t**6))
    for i in range(n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            f.append((a, b, b + seg, a + seg))
    o = obj_from(v, f, "brass", True)
    m = o.modifiers.new("s", "SOLIDIFY"); m.thickness = 0.004
    add(o, "horn", tuple(path[-1]), tuple(q), smooth_angle=60)
pivot("horn", HB)
horn()
# champagne
CB = (3.80, -1.62, 1.0)
lathe([(0, 0), (0.07, 0), (0.075, 0.01), (0.10, 0.19), (0.108, 0.20), (0.102, 0.205), (0.094, 0.19), (0.07, 0.015), (0, 0.015)], "silver", CB, seg=32)
pivot("float_champagne", (CB[0], CB[1], CB[2] + 0.2))
lathe([(0, 0), (0.042, 0), (0.044, 0.01), (0.044, 0.17), (0.036, 0.21), (0.016, 0.26), (0.0155, 0.31)], "bottle", (CB[0] - 0.02, CB[1], CB[2] + 0.02), "float_champagne", 24, (0.16, -0.12, 0))
lathe([(0.0175, 0.25), (0.018, 0.33), (0.012, 0.345), (0, 0.345)], "paper_gold", (CB[0] - 0.02, CB[1], CB[2] + 0.02), "float_champagne", 20, (0.16, -0.12, 0))
lathe([(0.0448, 0.07), (0.0448, 0.15)], "paper_cream", (CB[0] - 0.02, CB[1], CB[2] + 0.02), "float_champagne", 24, (0.16, -0.12, 0))
for k, (x, y) in enumerate(((3.66, -1.45), (3.70, -1.80))):
    n = f"float_coupe{k}"
    pivot(n, (x, y, 1.08))
    lathe([(0, 0), (0.035, 0.001), (0.006, 0.008), (0.005, 0.09), (0.02, 0.10), (0.045, 0.118), (0.05, 0.135), (0.048, 0.135), (0.043, 0.12), (0.018, 0.104), (0, 0.102)], "glass", (x, y, 1.001), n, 28)
    lathe([(0, 0.116), (0.040, 0.1165)], "paper_gold", (x, y, 1.001), n, 24)

# ------------------------------------------------------------------ reading corner, chart, hall door
AX, AY, AR = 2.05, -2.62, pi / 2 + 0.38
def L(x, y, z, r=AR):
    p = Matrix.Rotation(r, 3, "Z") @ Vector((x, y, 0))
    return (AX + p.x, AY + p.y, z)
soft_box((0.62, 0.62, 0.22), "velvet_coral", at=L(0.03, 0, 0.42), rot=(0, 0, AR), n=16, puff=0.25, wrinkle=0.003, seed=9)
box(L(0, 0, 0.27), (0.66, 0.70, 0.16), "velvet_coral", rot=(0, 0, AR), bevel=0.05, seg=4)
for i in range(13):
    a = pi + (i / 12 - 0.5) * 3.5
    back = max(0, cos((i / 12 - 0.5) * 3.5 * 0.62))
    h = 0.40 + 0.45 * back**1.5
    box(L(0.02 + 0.38 * cos(a), 0.40 * sin(a), 0.20 + h / 2), (0.10, 0.125, h), "velvet_coral", rot=(0, 0, AR + a), bevel=0.045, seg=4)
tube([L(0.02 + 0.40 * cos(pi + (i / 24 - 0.5) * 3.6), 0.42 * sin(pi + (i / 24 - 0.5) * 3.6), 0.17) for i in range(25)], 0.012, "brass")
for x, y in ((0.25, 0.27), (0.25, -0.27), (-0.25, 0.25), (-0.25, -0.25)):
    cyl(L(x, y, 0.09), 0.018, 0.19, "brass", seg=12)
pivot("float_hat0", (AX - 0.02, AY + 0.05, 0.55))
def party_hat(node, at, m1, m2, s=1):
    lathe([(0.075 * s, 0), (0.0, 0.20 * s)], m1, at, node, 28)
    for q in range(3):
        r = 0.077 * s * (1 - (q * 0.055 + 0.02) / 0.20)
        tube(circle(r, (q * 0.055 + 0.018) * s, 28, "z", at), 0.004, m2, node, True, 6)
    ball((at[0], at[1], at[2] + 0.2 * s), 0.018, m2, node, 10)
party_hat("float_hat0", (AX - 0.02, AY + 0.05, 0.535), "paper_red", "paper_gold")
pivot("float_hat1", (3.62, 1.02, 0.86))
party_hat("float_hat1", (3.62, 1.02, 0.78), "paper_gold", "paper_cream")
pivot("float_hat2", (-2.55, -1.15, 0.86))
party_hat("float_hat2", (-2.55, -1.15, 0.735), "paper_cream", "paper_red")
# floor lamp
FX, FY = 2.98, -3.0
lathe([(0, 0), (0.15, 0), (0.15, 0.015), (0.04, 0.035), (0.012, 0.06), (0.012, 1.50)], "brass", (FX, FY, 0), seg=32)
lathe([(0.10, 0.20), (0.23, 0.0)], "bulb", (FX, FY, 1.42), "bulbs", 36)
# chart on the back wall
disc((1.55, Y0 + 0.035, 2.35), 0.92, "chart", rot=(pi / 2, 0, pi), seg=96)
lathe([(0.915, 0), (0.915, 0.05), (0.94, 0.065), (0.985, 0.05), (0.995, 0.0)], "brass", (1.55, Y0, 2.35), seg=96, rot=(-pi / 2, 0, 0))
pivot("chart_ship", (1.55, Y0 + 0.055, 2.35))
tube([(1.55, Y0 + 0.055, 2.35), (1.55, Y0 + 0.055, 2.35 + 0.92 * 0.80 * 0.25)], 0.005, "brass", "chart_ship", seg=6)
o = ball((0, 0, 0), 0.028, "brass", "chart_ship", 16)
o.data.transform(Matrix.Translation((1.55, Y0 + 0.06, 2.35 + 0.184)) @ Matrix.Diagonal((2.2, 0.6, 0.8, 1)))
# door to the hotel corridor
HX = -1.25
box((HX, Y0 + 0.05, 1.08), (1.22, 0.10, 2.26), "walnut_dark", bevel=0.02)
box((HX, Y0 + 0.085, 1.06), (0.98, 0.08, 2.10), "walnut", bevel=0.012, grain=2)
for z, h in ((0.50, 0.70), (1.52, 0.96)):
    box((HX, Y0 + 0.128, z), (0.72, 0.022, h), "walnut", bevel=0.014, grain=2)
    for dz in (-h / 2 - 0.03, h / 2 + 0.03):
        box((HX, Y0 + 0.127, z + dz), (0.80, 0.012, 0.012), "brass")
    for dx in (-0.40, 0.40):
        box((HX + dx, Y0 + 0.127, z), (0.012, 0.012, h + 0.06), "brass")
text("65", 0.34, 0.008, "brass", (HX, Y0 + 0.146, 1.60), (pi / 2, 0, pi))
ball((HX - 0.40, Y0 + 0.17, 1.02), 0.035, "brass", seg=16)
cyl((HX - 0.40, Y0 + 0.13, 1.02), 0.045, 0.02, "brass", rot=(pi / 2, 0, 0))
# luggage
def case(at, size, mat, rot, node="room"):
    box(at, size, mat, node, bevel=0.03, seg=3, rot=(0, 0, rot))
    L2 = Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z")
    for sx in (-0.28, 0.28):
        box(tuple(L2 @ Vector((sx * size[0], 0, 0))), (0.035, size[1] + 0.012, size[2] + 0.012), "walnut_dark", node, rot=(0, 0, rot), bevel=0.004)
    for sx in (-0.42, 0.42):
        box(tuple(L2 @ Vector((sx * size[0], size[1] / 2 + 0.003, 0))), (0.03, 0.012, 0.05), "brass", node, rot=(0, 0, rot))
    tube([tuple(L2 @ Vector((x, size[1] / 2 + dy, 0))) for x, dy in ((-0.07, 0), (-0.06, 0.035), (0.06, 0.035), (0.07, 0))], 0.009, "leather", node)
case((-3.45, -2.95, 0.17), (0.86, 0.50, 0.30), "leather", 0.08)
case((-3.42, -2.96, 0.43), (0.70, 0.44, 0.20), "velvet_teal", -0.10)
pivot("float_hatbox", (-3.45, -2.95, 0.63))
lathe([(0, 0), (0.17, 0), (0.17, 0.15), (0.178, 0.15), (0.178, 0.20), (0.17, 0.208), (0, 0.208)], "paper_cream", (-3.45, -2.95, 0.532), "float_hatbox", 36)
tube(circle(0.180, 0.68, 36, "z", (-3.45, -2.95, 0)), 0.005, "paper_red", "float_hatbox", True, 6)

# ------------------------------------------------------------------ chandelier: a propeller with its ring of lights
KX, KY, KZ = 0.0, -0.35, 3.62
cyl((KX, KY, (KZ + 4.8) / 2), 0.014, 4.8 - KZ, "brass", seg=12)
lathe([(0, 0.12), (0.10, 0.10), (0.12, 0.05), (0.03, 0.0)], "brass", (KX, KY, 4.66), seg=28)
lathe([(0, -0.13), (0.05, -0.10), (0.085, -0.03), (0.09, 0.04), (0.05, 0.10), (0, 0.12)], "brass", (KX, KY, KZ), seg=28)
pivot("propeller", (KX, KY, KZ))
for b in range(3):
    v, f = [], []
    n = 20
    for i in range(n + 1):
        t = i / n
        r = 0.05 + 1.10 * t
        c = 0.045 + 0.085 * sin(pi * min(1, t * 1.02) ** 0.8) * (1 if t < 0.97 else 0.6)
        tw = 0.75 * (1 - t) + 0.18
        for (u, h) in ((-1, 0), (-0.4, 0.014), (0.5, 0.012), (1, 0), (0.5, -0.006), (-0.4, -0.006)):
            v.append((r, u * c * cos(tw) - h * sin(tw), u * c * sin(tw) + h * cos(tw)))
    for i in range(n):
        for q in range(6):
            f.append((i * 6 + q, i * 6 + (q + 1) % 6, (i + 1) * 6 + (q + 1) % 6, (i + 1) * 6 + q))
    f.append(tuple(n * 6 + q for q in range(6)))
    add(obj_from(v, f, "walnut", True), "propeller", (KX, KY, KZ), (0, 0, b * 2 * pi / 3), smooth_angle=40, grain=0)
RR = 0.80
tube(circle(RR, KZ - 0.24, 72, "z", (KX, KY, 0)), 0.016, "brass", closed=True)
for q in range(6):
    a = q * pi / 3
    tube([(KX, KY, KZ + 0.35), (KX + RR * cos(a), KY + RR * sin(a), KZ - 0.24)], 0.005, "brass", seg=6)
for q in range(12):
    a = q * pi / 6
    x, y = KX + RR * cos(a), KY + RR * sin(a)
    lathe([(0.012, 0.05), (0.022, 0.03), (0.030, 0.0), (0, 0)], "brass", (x, y, KZ - 0.27), seg=16)
    ball((x, y, KZ - 0.325), 0.055, "bulb", "bulbs", 20)

# wall sconces along the cornice, one per rib
SCONCES = [(s * (W - 0.24), y, 2.02) for s in (-1, 1) for y in RIBS[1:5] if not (s > 0 and y == 0.44)]
for x, y, z in SCONCES:
    s = 1 if x > 0 else -1
    tube([(s * (W - 0.13), y, z - 0.06), (x, y, z - 0.09), (x, y, z - 0.03)], 0.008, "brass")
    lathe([(0.0, -0.03), (0.02, -0.02), (0.035, 0.0), (0, 0.0)], "brass", (x, y, z), seg=14)
    ball((x, y, z + 0.04), 0.042, "bulb", "bulbs", 16, 1.15)

# ------------------------------------------------------------------ party
def star(at, r, mat, node, rot):
    v = [(0, 0, r * 0.22), (0, 0, -r * 0.22)]
    for i in range(12):
        a = i * pi / 6
        q = r if i % 2 == 0 else r * 0.42
        v.append((q * cos(a), q * sin(a), 0))
    f = []
    for i in range(12):
        a, b = 2 + i, 2 + (i + 1) % 12
        f += [(0, a, b), (1, b, a)]
    add(obj_from(v, f, mat), node, at, rot)
for i, (x, y, z, r, m) in enumerate(((-1.75, 1.35, 3.15, 0.20, "paper_gold"), (-1.05, 1.75, 3.62, 0.13, "paper_cream"), (1.55, 1.45, 3.35, 0.17, "paper_cream"), (2.25, 1.15, 2.95, 0.14, "paper_gold"), (-2.45, 0.75, 2.90, 0.12, "paper_cream"), (0.95, 1.95, 3.80, 0.11, "paper_gold"))):
    n = f"star{i}"
    top = vault_z(x) - 0.03
    pivot(n, (x, y, top))
    star((x, y, z), r, m, n, (pi / 2, 0, random.uniform(-0.6, 0.6)))
    tube([(x, y, z + r * 0.95), (x, y, top)], 0.002, "brass", n, seg=4)
for i in range(14):
    side = -1 if i % 2 else 1
    x = side * random.uniform(1.1, 2.9)
    y = random.uniform(-3.0, -0.9) if i < 9 else random.uniform(0.2, 1.4)
    r = random.uniform(0.145, 0.185)
    z = min(vault_z(x) - 0.13, vault_z(abs(x) + r * 0.8)) - r * 1.1 - 0.05
    n = f"balloon{i}"
    pivot(n, (x, y, z))
    lathe([(r * sin(pi * q / 14) * (1 - 0.16 * (1 + cos(pi * q / 14)) / 2), -r * 1.16 * cos(pi * q / 14)) for q in range(15)], ("balloon_gold", "balloon_cream", "balloon_ink")[i % 3], (x, y, z), n, 24)
    lathe([(0.001, 0), (0.018, -0.022)], ("balloon_gold", "balloon_cream", "balloon_ink")[i % 3], (x, y, z - r * 1.155), n, 10)
    ph = random.random() * 6
    tube([(x + 0.02 * sin(q * 0.8 + ph), y + 0.02 * cos(q * 0.7 + ph), z - r * 1.17 - q * 0.07) for q in range(11)], 0.0022, "paper_cream", n, seg=4)

# ------------------------------------------------------------------ the airship outside
def hull():
    lathe([(11 * sin(pi * i / 40) ** 0.72, -46 * cos(pi * i / 40)) for i in range(41)], "hull", (0, -27, 24.5), "ship", 24, (-pi / 2, 0, 0), smooth=20)
hull()
for q in range(4):
    a = pi / 4 + q * pi / 2
    v = [(1.5, -18, 0), (7.5, -5, 0), (14, 2, 0), (14, 7, 0), (8, 9, 0), (0.8, 18.5, 0)]
    vv = [(x, y, z) for z in (-0.12, 0.12) for x, y, _ in v]
    n = 6
    f = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    add(obj_from(vv, f, "hull"), "ship", (0, 0, 24.5), (0, -a, 0))
    ball((13.6 * cos(a), 7, 24.5 + 13.6 * sin(a)), 0.25, "nav", "ship", 8)
for s in (-1, 1):
    ex, ey, ez = s * 9.5, 1.5, 3.4
    n = f"engine_{'r' if s > 0 else 'l'}"
    lathe([(0, -2.2), (0.35, -2.1), (0.72, -1.3), (0.80, 0), (0.70, 1.4), (0.42, 2.1), (0, 2.2)], "hull_trim", (ex, ey, ez), "ship", 24, (-pi / 2, 0, 0))
    for z0, x0 in ((15.2, s * 6.0), (15.4, s * 9.6)):
        tube([(ex, ey, ez + 0.6), (x0, ey, z0)], 0.09, "hull", "ship")
    tube([(ex - s * 0.7, ey, ez), (s * 4.3, ey, 2.4)], 0.07, "hull", "ship")
    pivot(n, (ex, ey + 2.35, ez))
    lathe([(0, 0.45), (0.16, 0.3), (0.24, 0), (0, 0)], "hull_trim", (ex, ey + 2.25, ez), n, 16, (-pi / 2, 0, 0))
    for b in range(3):
        a = b * 2 * pi / 3
        box((ex + 1.0 * cos(a), ey + 2.35, ez + 1.0 * sin(a)), (1.9, 0.05, 0.24), "hull_trim", n, rot=(0.5, -a, 0), bevel=0.02)

# ------------------------------------------------------------------ join into nodes
cls = {k: c for k, (_, c) in MATS.items()}
NODES = {}
def join(objs, name, origin=(0, 0, 0)):
    select(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    o.data.transform(Matrix.Translation(-Vector(origin)))
    o.location = origin
    NODES[name] = o
    return o

for node, objs in PARTS.items():
    if node in ("room", "shell"):
        lit = [o for o in objs if cls[o.data.materials[0].name] == "lit"]
        rest = [o for o in objs if o not in lit]
        if lit:
            join(lit, node)
        if rest:
            NODES.setdefault("_metal", []).extend(rest)
    else:
        join(objs, node, PIVOT.get(node, (0, 0, 0)))
join(NODES.pop("_metal"), "metalwork")
bpy.context.view_layer.update()

lit_nodes = {"a": ["shell"], "b": []}
for name, o in NODES.items():
    if name != "shell" and any(cls[m.name] == "lit" for m in o.data.materials):
        lit_nodes["b"].append(name)
for name, o in NODES.items():
    if name in lit_nodes["b"] or name == "shell":
        o.data.uv_layers.new(name="UV1")
        o.data.uv_layers.active = o.data.uv_layers["UV1"]
for key, margin in (("a", 0.0012), ("b", 0.0012)):
    objs = [NODES[n] for n in lit_nodes[key]]
    select(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=0, area_weight=0.2, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    if key == "b":  # the far, plain back sides of small things do not deserve texels; the bed does
        pass
    bpy.ops.uv.pack_islands(margin=margin, rotate=True, margin_method="FRACTION")
    bpy.ops.object.mode_set(mode="OBJECT")
print("tris", {n: sum(len(p.vertices) - 2 for p in o.data.polygons) for n, o in NODES.items() if len(o.data.polygons) > 800})

# ------------------------------------------------------------------ bake
def light(kind, at, energy, color=(1, 1, 1), size=0.05, rot=None, **k):
    l = bpy.data.lights.new("l", kind)
    l.energy, l.color = energy, color
    if kind == "POINT":
        l.shadow_soft_size = size
    for a, b in k.items():
        setattr(l, a, b)
    o = bpy.data.objects.new("l", l)
    o.location = at
    if rot:
        o.rotation_euler = rot
    scene.collection.objects.link(o)
    return o

def bake():
    os.makedirs(WORK, exist_ok=True)
    bpy.ops.preferences.addon_enable(module="cycles")
    scene.render.engine = "CYCLES"
    c = scene.cycles
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    c.device = "GPU"
    c.max_bounces = c.diffuse_bounces = 8
    c.sample_clamp_indirect = 3
    c.samples = SAMPLES
    scene.render.bake.margin = 6
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    scene.world = world
    for n in ("bulbs", "window_glass", "embers", "board", "ship", "engine_l", "engine_r", "bottles", "dial"):
        NODES[n].hide_render = True
    # glass panes in the doors must let light through
    for n in ("glass", "bottle"):
        nt = M[n].node_tree
        t = nt.nodes.new("ShaderNodeBsdfTransparent")
        nt.links.new(t.outputs[0], [q for q in nt.nodes if q.type == "OUTPUT_MATERIAL"][0].inputs[0])

    warm = (1.0, 0.73, 0.45)
    def lamps():
        ls = [light("POINT", (KX + RR * cos(q * pi / 6), KY + RR * sin(q * pi / 6), KZ - 0.325), 7.5, warm) for q in range(12)]
        ls += [light("POINT", (x, y, z + 0.04), 2.6, warm, 0.04) for x, y, z in SCONCES]
        ls += [light("POINT", (-3.95, y, 0.875), 7, warm, 0.085) for y in (-1.97, 0.73)]
        ls += [light("POINT", (LX - 0.12, LY, 1.06), 6, warm, 0.03), light("POINT", (FX, FY, 1.50), 16, warm, 0.10)]
        for t in (0.27, 0.73):
            x, y = rail(pi * t)
            ls.append(light("POINT", (x, y, 1.23), 5, warm, 0.05))
        for q in range(12):  # glow of the opal dial
            a = q * pi / 6
            ls.append(light("POINT", (1.68 * cos(a), Y1 - 0.12, WIN_Z + 1.68 * sin(a)), 1.1, (1, 0.72, 0.42), 0.1))
        return ls
    def moon():
        d = Vector((0.42, 1.0, 0.44))
        return [light("SUN", (0, 0, 0), 3.0, rot=d.to_track_quat("Z", "Y").to_euler(), angle=radians(1.2))]
    def ember():
        q = stp + sd * 0.10
        return [light("AREA", q, 18, size=0.2, rot=(-sd).to_track_quat("Z", "Y").to_euler())]
    passes = {"lamps": (lamps, 0), "moon": (moon, 0), "sky": (lambda: [], 1.0), "ember": (ember, 0)}
    for pname, (make, sky) in passes.items():
        ls = make()
        bg.inputs[0].default_value = (1, 1, 1, 1)
        bg.inputs[1].default_value = sky
        for key in ("a", "b"):
            img = bpy.data.images.new(f"{pname}_{key}", 2048, 2048, float_buffer=True, alpha=False)
            for m in M.values():
                m.node_tree.nodes["BAKE"].image = img
            select([NODES[n] for n in lit_nodes[key]])
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=6)
            arr = np.empty(2048 * 2048 * 4, np.float32)
            img.pixels.foreach_get(arr)
            np.save(os.path.join(WORK, f"{pname}_{key}.npy"), arr.reshape(2048, 2048, 4)[::-1, :, :3].astype(np.float16))
            print("baked", pname, key, float(arr.mean()), flush=True)
        for l in ls:
            bpy.data.objects.remove(l)

if BAKE:
    bake()

# ------------------------------------------------------------------ export
for m in M.values():
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    pb = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(pb.outputs[0], out.inputs[0])
select(list(NODES.values()))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, "room.glb"), export_format="GLB", use_selection=True, export_apply=True,
    export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT", export_animations=False,
    export_yup=True, export_attributes=False, export_draco_mesh_compression_enable=False,
)
print("exported", os.path.getsize(os.path.join(OUT, "room.glb")) / 1e6, "MB")
