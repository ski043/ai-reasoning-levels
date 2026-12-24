"""The neighbour: a creature that looks like a hill, and what grows on it.

    python blender/build_creature.py            # public/room/creature.glb + .json
    python blender/build_creature.py preview    # a still of the sleeping hill

Local space has the centre of the near eye at the origin, +x toward the snout,
+y up and +z out of the eye (Three.js axes).
"""

import json
import math
import os
import random
import sys

import bpy  # must come before bmesh when using the bpy module
import bmesh
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit  # noqa: E402

ROOT = os.path.dirname(HERE)
PUBLIC = os.path.join(ROOT, "public", "room")
random.seed(900)

EYE_R = 1.5
PI = math.pi

# (centre, radii, (rx, ry, rz)) - merged into one skin by voxel remeshing
BODY = [
    ((-2.0, 1.0, -4.0), (6.5, 4.5, 5.0), (0, 0, 0)),          # cranium
    ((3.4, -1.1, -3.8), (5.2, 2.7, 3.6), (0, 0, -0.12)),      # snout
    ((-3.4, 3.1, -5.0), (6.0, 3.9, 5.0), (0, 0, 0.05)),       # forehead dome
    ((-9.5, 1.6, -5.6), (7.0, 5.1, 5.6), (0, 0, 0)),          # hump
    ((-16.0, 0.0, -6.4), (6.2, 3.3, 3.8), (0, 0, 0.18)),      # flank toward the tail
    ((-22.0, -1.4, -6.0), (4.2, 1.7, 2.2), (0, 0.2, 0.2)),    # tail stock
    ((-26.0, -1.2, -5.2), (1.6, 0.45, 3.6), (0, 0.35, 0)),    # fluke
    ((0.9, -3.0, -3.5), (6.4, 1.9, 3.8), (0, 0, -0.04)),      # lower jaw
    ((0.0, 1.78, -0.55), (2.6, 0.80, 1.65), (0, 0, -0.10)),   # brow ridge
    ((0.15, -1.90, -0.45), (2.2, 0.62, 1.35), (0, 0, 0.06)),  # lower lid ridge
    ((-4.2, -3.6, -0.9), (3.4, 0.55, 1.5), (0.35, -0.3, 0.42)),  # flipper
    ((6.8, -1.3, -3.6), (2.3, 1.6, 2.4), (0, 0, -0.2)),       # nose
]

VOXEL = 0.165


def fbm(p, octaves=4):
    return noise.fractal(Vector(p), 1.0, 2.0, octaves, noise_basis="PERLIN_ORIGINAL")


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make_mesh(name, verts, faces, colors=None, color_name="paint"):
    """verts in Three space; colors: one (r, g, b) per vertex."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([kit.to_blender(v) for v in verts], [], faces)
    mesh.validate()
    mesh.update()
    if colors is not None:
        attr = mesh.color_attributes.new(name=color_name, type="FLOAT_COLOR", domain="POINT")
        for i, c in enumerate(colors):
            attr.data[i].color = (c[0], c[1], c[2], 1)
        mesh.color_attributes.active_color = attr
    mesh.shade_smooth()
    obj = bpy.data.objects.new(name, mesh)
    link(obj)
    return obj


def body():
    verts, faces = [], []
    for centre, radii, rot in BODY:
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=5, radius=1.0)
        bm.verts.ensure_lookup_table()
        bm.verts.index_update()
        base = len(verts)
        m = kit.rotation(rot)
        for v in bm.verts:
            local = Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
            verts.append(m @ local + Vector(centre))
        faces.extend([[base + v.index for v in f.verts] for f in bm.faces])
        bm.free()
    obj = make_mesh("body_raw", verts, faces)
    mod = obj.modifiers.new("remesh", "REMESH")
    mod.mode = "VOXEL"
    mod.voxel_size = VOXEL
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
    bpy.data.objects.remove(obj)

    bm = bmesh.new()
    bm.from_mesh(mesh)
    for _ in range(14):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.55, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    moves = []
    for v in bm.verts:
        p = kit.from_blender(v.co)
        n = kit.from_blender(v.normal)
        eye = math.hypot(p.x * 0.8, p.y, (p.z - 0.3) * 0.8)
        calm = min(1.0, max(0.0, (eye - 2.2) / 1.6))  # keep the eye region clean
        d = fbm(p * 0.21, 3) * 0.55 * calm + fbm(p * 0.75 + Vector((7, 3, 1)), 4) * 0.17 * (0.35 + 0.65 * calm)
        # long furrows along the body, like old rock strata
        d += math.sin(p.y * 4.6 + fbm(p * 0.33) * 3.0) * 0.045 * calm
        # rings of wrinkles around the eye
        if 1.5 < eye < 3.6:
            d += math.sin(eye * 10.5 + fbm(p * 1.3) * 1.6) * 0.055 * min(1.0, (eye - 1.5) * 2) * (1 - (eye - 1.5) / 2.1)
        # the long mouth
        if -4.0 < p.x < 8.6 and p.z > -4.2:
            line = -2.45 + 0.011 * (p.x - 2.0) ** 2 - 0.05 * p.x
            d -= 0.32 * math.exp(-((p.y - line) / 0.17) ** 2) * min(1.0, (p.x + 4.0) / 2.0)
        moves.append(v.co + kit.to_blender(n * d))
    for v, co in zip(bm.verts, moves):
        v.co = co
    for _ in range(3):  # ease out folds where displaced skin crossed itself
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.shade_smooth()
    mesh.name = "body"
    obj = bpy.data.objects.new("body", mesh)
    link(obj)
    return obj


def check_eye(obj):
    """The skin must stay behind the eyeball wherever the lids will open."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(obj, depsgraph)
    worst = 0.0
    for i in range(-10, 11):
        for j in range(-10, 11):
            az = i / 10 * math.radians(52)
            el = j / 10 * math.radians(30) * (1 - (i / 11) ** 2)
            d = Vector((math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)))
            hit = tree.ray_cast(kit.to_blender((0, 0, 0)), kit.to_blender(d).normalized(), 40)
            if hit[0] is not None:
                worst = max(worst, hit[3])
    print(f"deepest skin inside the open eye: {worst:.2f} m (eyeball radius {EYE_R})")
    return worst


def bake_ao(obj):
    mesh = obj.data
    attr = mesh.color_attributes.new(name="paint", type="FLOAT_COLOR", domain="POINT")
    mesh.color_attributes.active_color = attr
    mat = bpy.data.materials.new("skin")
    mat.use_nodes = True
    mesh.materials.clear()
    mesh.materials.append(mat)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 96
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type != "CPU"
    scene.cycles.device = "GPU"
    world = bpy.data.worlds.new("ao")
    scene.world = world
    world.light_settings.distance = 2.8
    scene.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type="AO")


# ---------------------------------------------------------------------------
# Flora: vertex colour r = how much it sways, g = glow at tips, b = variation
# ---------------------------------------------------------------------------

class Buffer:
    def __init__(self):
        self.verts, self.faces, self.colors = [], [], []

    def tube(self, pts, radii, sides, colors):
        pts = [Vector(p) for p in pts]
        base = len(self.verts)
        ref = Vector((0, 1, 0)) if abs((pts[1] - pts[0]).normalized().y) < 0.9 else Vector((1, 0, 0))
        normal = (pts[1] - pts[0]).normalized().cross(ref).normalized()
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            normal = (normal - t * normal.dot(t)).normalized()
            binormal = t.cross(normal)
            for j in range(sides):
                a = math.tau * j / sides
                self.verts.append(p + (normal * math.cos(a) + binormal * math.sin(a)) * radii[i])
                self.colors.append(colors[i])
        for i in range(len(pts) - 1):
            for j in range(sides):
                k = (j + 1) % sides
                self.faces.append([base + i * sides + j, base + i * sides + k, base + (i + 1) * sides + k, base + (i + 1) * sides + j])
        tip = base + (len(pts) - 1) * sides
        self.faces.append([tip + j for j in range(sides)])

    def grid(self, func, nu, nv, colour, wrap=False):
        base = len(self.verts)
        cols = nu if wrap else nu + 1
        for j in range(nv + 1):
            for i in range(cols):
                u, v = i / nu, j / nv
                self.verts.append(Vector(func(u, v)))
                self.colors.append(colour(u, v))
        for j in range(nv):
            for i in range(nu):
                k = (i + 1) % cols
                self.faces.append([base + j * cols + i, base + j * cols + k, base + (j + 1) * cols + k, base + (j + 1) * cols + i])

    def blob(self, centre, radius, subdiv, shape, colour):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
        bm.verts.index_update()
        base = len(self.verts)
        for v in bm.verts:
            d = Vector((v.co.x, v.co.y, v.co.z)).normalized()
            self.verts.append(Vector(centre) + d * radius * shape(d))
            self.colors.append(colour(d))
        self.faces.extend([[base + v.index for v in f.verts] for f in bm.faces])
        bm.free()

    def object(self, name):
        return make_mesh(name, self.verts, self.faces, self.colors)


def rand_unit():
    while True:
        v = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
        if 0.1 < v.length < 1:
            return v.normalized()


def coral_branch():
    buf = Buffer()

    def grow(base, direction, length, radius, depth):
        bend = rand_unit() * length * 0.16
        mid = base + direction * length * 0.5 + bend
        end = base + direction * length + bend * 0.5
        h0, h1 = max(0, base.y), max(0, end.y)
        tip = 1.0 if depth == 0 else 0.0
        buf.tube([base, mid, end], [radius, radius * 0.86, radius * 0.72], 6,
                 [(h0 * 0.3, 0, 0.3), ((h0 + h1) * 0.15, tip * 0.3, 0.5), (h1 * 0.3, tip, 0.8)])
        if depth == 0:
            buf.blob(end, radius * 1.05, 1, lambda d: 1.0, lambda d, h=h1: (h * 0.3, 1.0, 1.0))
            return
        for _ in range(2 if depth < 3 else 3):
            side = rand_unit()
            d2 = (direction + side * 0.75 + Vector((0, 0.35, 0))).normalized()
            grow(end, d2, length * random.uniform(0.62, 0.8), radius * 0.68, depth - 1)

    grow(Vector((0, -0.05, 0)), Vector((0, 1, 0)), 0.42, 0.075, 3)
    return buf.object("flora_branch")


def sea_fan():
    buf = Buffer()

    def grow(base, angle, length, radius, depth):
        d = Vector((math.sin(angle), math.cos(angle), 0))
        bend = Vector((random.uniform(-0.03, 0.03), 0, random.uniform(-0.04, 0.04)))
        mid = base + d * length * 0.5 + bend
        end = base + d * length + bend
        buf.tube([base, mid, end], [radius, radius * 0.85, radius * 0.7], 4,
                 [(base.y * 0.5, 0, 0.3), (mid.y * 0.5, 0, 0.5), (end.y * 0.5, 1.0 if depth == 0 else 0.0, 0.7)])
        if depth > 0:
            spread = random.uniform(0.32, 0.55)
            for s in (-1, 0.15, 1):
                if s == 0.15 and random.random() < 0.4:
                    continue
                grow(end if s else mid, angle * 0.75 + s * spread, length * random.uniform(0.66, 0.82), radius * 0.66, depth - 1)

    for a in (-0.45, 0.0, 0.45):
        grow(Vector((0, -0.03, 0)), a, 0.45, 0.034, 3)
    return buf.object("flora_fan")


def tube_sponge():
    buf = Buffer()
    for k in range(7):
        a = k * 2.4
        r = 0.05 + 0.17 * (k / 7)
        base = Vector((math.cos(a) * r, -0.04, math.sin(a) * r))
        height = random.uniform(0.35, 0.95) * (1 - 0.35 * k / 7)
        lean = Vector((math.cos(a) * 0.22, 1, math.sin(a) * 0.22)).normalized()
        rad = random.uniform(0.055, 0.095)
        pts = [base + lean * height * t for t in (0, 0.25, 0.55, 0.85, 1.0, 1.01, 0.8, 0.45)]
        radii = [rad * 0.7, rad * 0.95, rad * 0.85, rad, rad * 1.28, rad * 0.95, rad * 0.62, rad * 0.45]
        sway = [0, 0.1, 0.25, 0.4, 0.5, 0.5, 0.4, 0.2]
        glow = [0, 0, 0, 0.1, 0.8, 1.0, 0.7, 0.3]
        buf.tube(pts, radii, 10, [(s * height, g, random.random()) for s, g in zip(sway, glow)])
    return buf.object("flora_sponge")


def anemone():
    buf = Buffer()
    buf.grid(lambda u, v: ((0.17 - 0.05 * math.sin(v * PI)) * math.cos(u * math.tau), v * 0.2 - 0.03, (0.17 - 0.05 * math.sin(v * PI)) * math.sin(u * math.tau)),
             18, 6, lambda u, v: (0, 0, v * 0.4), wrap=True)
    for k in range(38):
        ring = math.sqrt((k + 0.5) / 38)
        a = k * 2.399963
        base = Vector((math.cos(a) * ring * 0.15, 0.16, math.sin(a) * ring * 0.15))
        out = Vector((math.cos(a) * ring, 1.25 - ring * 0.65, math.sin(a) * ring)).normalized()
        length = random.uniform(0.2, 0.34)
        pts = []
        for i in range(5):
            t = i / 4
            pts.append(base + out * length * t + Vector((math.cos(a), -0.35, math.sin(a))) * (t * t * 0.09))
        buf.tube(pts, [0.022, 0.019, 0.016, 0.012, 0.008], 4, [(0.05 + 0.5 * (i / 4) ** 1.6, (i / 4) ** 3, random.random()) for i in range(5)])
    return buf.object("flora_anemone")


def brain_coral():
    buf = Buffer()

    def shape(d):
        ripple = math.sin(fbm(d * 2.6, 2) * 22.0)
        squash = 1.0 if d.y > 0 else max(0.35, 1 + d.y)
        return squash * (1.0 + 0.055 * ripple)

    buf.blob((0, 0.05, 0), 0.36, 4, shape, lambda d: (0, 0.6 * max(0, math.sin(fbm(d * 2.6, 2) * 22.0)), max(0, d.y)))
    return buf.object("flora_brain")


def barnacles():
    buf = Buffer()
    for _ in range(15):
        x, z = random.gauss(0, 0.17), random.gauss(0, 0.17)
        r = random.uniform(0.03, 0.085)
        h = r * random.uniform(0.8, 1.3)
        buf.grid(lambda u, v, x=x, z=z, r=r, h=h: (
            x + math.cos(u * math.tau) * r * [1.0, 0.82, 0.58, 0.36, 0.22][round(v * 4)] * (1 + 0.14 * math.cos(u * math.tau * 6) * (1 - v)),
            -0.02 + h * [0.0, 0.55, 1.0, 0.95, 0.45][round(v * 4)],
            z + math.sin(u * math.tau) * r * [1.0, 0.82, 0.58, 0.36, 0.22][round(v * 4)] * (1 + 0.14 * math.cos(u * math.tau * 6) * (1 - v)),
        ), 9, 4, lambda u, v: (0, 0, 0.4 + 0.6 * v), wrap=True)
    return buf.object("flora_barnacle")


def kelp():
    buf = Buffer()
    for k in range(4):
        x, z = random.uniform(-0.14, 0.14), random.uniform(-0.14, 0.14)
        height = random.uniform(1.2, 2.4)
        phase = random.uniform(0, 6)
        twist = random.uniform(0, 3)

        def blade(u, v, x=x, z=z, height=height, phase=phase, twist=twist):
            width = 0.085 * math.sin(PI * min(1.0, v * 0.93 + 0.05)) ** 0.6 * (1 + 0.25 * math.sin(v * 24 + phase))
            a = twist + v * 1.9
            side = (u - 0.5) * 2 * width
            return (x + math.cos(a) * side + math.sin(v * 3 + phase) * 0.09 * v, -0.03 + v * height, z + math.sin(a) * side + math.cos(v * 4 + phase) * 0.07 * v)

        buf.grid(blade, 2, 22, lambda u, v: (v * height * 0.55, max(0, v - 0.8) * 3, abs(u - 0.5)))
    return buf.object("flora_kelp")


def tube_worms():
    buf = Buffer()
    for k in range(11):
        a = k * 2.4
        r = 0.04 + 0.2 * (k / 11)
        base = Vector((math.cos(a) * r, -0.04, math.sin(a) * r))
        height = random.uniform(0.35, 0.8)
        lean = Vector((math.cos(a) * 0.18 + random.uniform(-0.1, 0.1), 1, math.sin(a) * 0.18 + random.uniform(-0.1, 0.1))).normalized()
        pts = [base, base + lean * height * 0.5, base + lean * height]
        buf.tube(pts, [0.028, 0.024, 0.026], 7, [(0, 0, 0.1), (height * 0.1, 0, 0.1), (height * 0.2, 0, 0.1)])
        top = pts[-1]
        for j in range(6):
            b = j / 6 * math.tau
            d = (lean * 1.6 + Vector((math.cos(b), 0, math.sin(b)))).normalized()
            buf.tube([top, top + d * 0.07, top + d * 0.11 + Vector((0, -0.015, 0))], [0.008, 0.006, 0.002], 4,
                     [(height * 0.25, 0.3, 1.0), (height * 0.3, 0.8, 1.0), (height * 0.35, 1.0, 1.0)])
    return buf.object("flora_worms")


def rock(name, seed):
    buf = Buffer()

    def shape(d):
        return 1.0 + 0.45 * fbm(d * 1.3 + Vector((seed, 0, 0)), 3) + 0.12 * fbm(d * 4 + Vector((0, seed, 0)), 3)

    buf.blob((0, 0, 0), 1.0, 4, shape, lambda d: (0, 0, max(0.0, d.y)))
    return buf.object(name)


FLORA = [coral_branch, sea_fan, tube_sponge, anemone, brain_coral, barnacles, kelp, tube_worms]
# relative frequency of each flora type on the back of the hill
WEIGHTS = [16, 9, 11, 17, 10, 22, 10, 7]


def scatter(obj, count=620):
    mesh = obj.data
    spots, areas = [], []
    for poly in mesh.polygons:
        n = kit.from_blender(poly.normal)
        c = kit.from_blender(poly.center)
        eye = (c - Vector((0, 0, 0.6))).length
        # upper surfaces, thinned out on the face so the sleeping eye stays quiet
        if n.y < 0.42 or eye < 3.3 or c.y < -1.5:
            continue
        w = poly.area * (n.y - 0.42) * (0.35 if eye < 5.5 else 1.0) * (1.6 if c.z > -5 else 0.8)
        spots.append(poly.index)
        areas.append(w)
    chosen = random.choices(spots, weights=areas, k=count * 3)
    placed, out = [], []
    for index in chosen:
        poly = mesh.polygons[index]
        verts = [kit.from_blender(mesh.vertices[i].co) for i in poly.vertices]
        a, b = random.random(), random.random()
        p = verts[0].lerp(verts[1], a).lerp(verts[-1], b)
        kind = random.choices(range(len(FLORA)), weights=WEIGHTS)[0]
        clump = noise.noise(p * 0.28)
        if clump < -0.18 and random.random() < 0.8:
            continue
        space = 0.33 if kind in (3, 5) else 0.46
        if any((p - q).length < space for q in placed):
            continue
        placed.append(p)
        n = kit.from_blender(poly.normal)
        scale = random.uniform(0.6, 1.25) * (1.25 if clump > 0.2 else 0.9)
        if kind == 6 and c_distance(p) < 6:
            scale *= 0.6
        out.append([kind, round(p.x, 3), round(p.y, 3), round(p.z, 3), round(n.x, 3), round(n.y, 3), round(n.z, 3), round(scale, 3), round(random.uniform(0, 6.28), 2)])
        if len(out) >= count:
            break
    return out


def c_distance(p):
    return (p - Vector((0, 0, 0.6))).length


def photophores(obj):
    """Rows of lights along the near flank, and a halo around the eye."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(obj, depsgraph)

    def cast(origin, target):
        o, t = kit.to_blender(origin), kit.to_blender(target)
        hit = tree.ray_cast(o, (t - o).normalized(), (t - o).length + 20)
        if hit[0] is None:
            return None
        return kit.from_blender(hit[0]), kit.from_blender(hit[1])

    lights = []
    rows = [(-0.62, 0.9, 62), (-0.05, 0.7, 54), (0.42, 1.0, 46), (0.86, 0.75, 34)]
    for row, (elevation, size, count) in enumerate(rows):
        for i in range(count):
            t = i / (count - 1)
            x = -24.0 + t * 31.5
            elev = elevation + 0.13 * math.sin(x * 0.55 + row * 2.0)
            axis = Vector((x, 0.1, -5.2))
            out = Vector((0, math.sin(elev), math.cos(elev)))
            found = cast(axis + out * 22, axis)
            if not found:
                continue
            p, n = found
            if (p - Vector((0, 0, 0.8))).length < 3.0:
                continue
            p = p + n * 0.03
            s = size * (0.055 + 0.035 * abs(math.sin(i * 1.7 + row))) * (0.6 + 0.4 * min(1, (x + 24) / 12))
            lights.append([round(v, 3) for v in (p.x, p.y, p.z, n.x, n.y, n.z, s, t, row)])
    for i in range(34):
        a = i / 34 * math.tau
        ring = Vector((math.cos(a) * 2.55, math.sin(a) * 2.05, 0))
        found = cast(ring + Vector((ring.x * 0.25, ring.y * 0.25, 16)), ring * 0.9 + Vector((0, 0, -2)))
        if not found:
            continue
        p, n = found
        p = p + n * 0.03
        lights.append([round(v, 3) for v in (p.x, p.y, p.z, n.x, n.y, n.z, 0.048 if i % 2 else 0.075, 1.0, 4)])
    return lights


def export(body_obj, others):
    os.makedirs(PUBLIC, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [body_obj] + others:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(PUBLIC, "creature.glb"),
        export_format="GLB",
        use_selection=True,
        export_normals=True,
        export_texcoords=False,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_meshopt_compression_enable=True,
        export_meshopt_extension="EXT_meshopt_compression",
    )


def preview(body_obj):
    import render

    for obj in bpy.context.scene.collection.objects:
        if obj.type == "MESH" and obj is not body_obj:
            obj.hide_render = True

    scene = render.setup_cycles(48)
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    mat = body_obj.data.materials[0]
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    attr = mat.node_tree.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "paint"
    mat.node_tree.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    sun = bpy.data.lights.new("s", "SUN")
    sun.energy = 2.5
    s = bpy.data.objects.new("sun", sun)
    s.rotation_euler = (0.7, 0.3, 0.2)
    link(s)
    world = scene.world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.01, 0.05, 0.09, 1)
    cam_data = bpy.data.cameras.new("c")
    cam = bpy.data.objects.new("cam", cam_data)
    link(cam)
    scene.camera = cam
    for name, pos, target, lens in (("hill", (-3, 4, 26), (-6, 1, -4), 35), ("eye", (0.6, 0.4, 9), (0, 0, 0), 45), ("top", (-8, 30, 8), (-8, 0, -5), 35)):
        cam_data.lens = lens
        cam.location = kit.to_blender(pos)
        cam.rotation_euler = (kit.to_blender(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(ROOT, ".tools", "preview", f"creature_{name}.png")
        bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body_obj = body()
    print("body triangles:", sum(len(p.vertices) - 2 for p in body_obj.data.polygons))
    check_eye(body_obj)
    bake_ao(body_obj)
    flora = [make() for make in FLORA]
    rocks = [rock(f"rock_{i}", i * 7.3 + 2) for i in range(3)]
    data = {"eyeRadius": EYE_R, "flora": scatter(body_obj), "floraNames": [f.name for f in flora], "photophores": photophores(body_obj)}
    print("flora:", len(data["flora"]), "photophores:", len(data["photophores"]))
    for obj in flora + rocks:
        print(obj.name, "triangles:", sum(len(p.vertices) - 2 for p in obj.data.polygons))
    export(body_obj, flora + rocks)
    with open(os.path.join(PUBLIC, "creature.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    if "preview" in sys.argv:
        preview(body_obj)


if __name__ == "__main__":
    main()
