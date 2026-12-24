"""Everything outside the window: whale, wreck, corals, fish, rocks and the neighbours' rooms.
Each object is exported once, by name; the app places and animates them. Forward is -Y (glTF +Z)."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
random.seed(11); np.random.seed(11)
reset()
MATS.update({"whale": "#6b7f90", "whalebelly": "#c9cdc8", "eye": "#0a0a0c", "hull": "#4a3a30", "wood": "#5b4636", "rock": "#5d6470",
             "c_red": "#c2443a", "c_pink": "#e08a92", "c_gold": "#d8a03c", "c_violet": "#7d5a9c", "c_bone": "#e6dccb", "fish": "#c9d6dc",
             "podwall": "#cbbfae", "podwin": "#ffcf8a", "podtrim": "#8a5a3a"})

def join(name, obs):
    select(*obs)
    if len(obs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o

def decimate(o, tris):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > tris:
        m = o.modifiers.new("d", "DECIMATE"); m.ratio = tris / n; apply_mods(o)
    for p in o.data.polygons: p.use_smooth = True
    return o

# ---- the whale: a humpback, 15 m, nose towards -Y -------------------------------------------------
# station: y, half width, top z, bottom z
S = [(-7.5, 0.08, 0.05, -0.22), (-7.2, 0.62, 0.2, -0.62), (-6.4, 1.02, 0.42, -1.02), (-5.2, 1.32, 0.66, -1.42), (-3.8, 1.58, 0.95, -1.72), (-2.2, 1.72, 1.2, -1.82),
     (-0.4, 1.68, 1.32, -1.7), (1.4, 1.42, 1.25, -1.35), (3.0, 1.02, 1.02, -0.9), (4.4, 0.62, 0.72, -0.5), (5.6, 0.34, 0.46, -0.2), (6.6, 0.17, 0.27, -0.02), (7.2, 0.1, 0.19, 0.05)]
ys = [s[0] for s in S]
def lerp(y, k):
    # smooth interpolation between the stations
    i = max(0, min(len(S) - 2, next((j for j in range(len(S) - 1) if y <= ys[j + 1]), len(S) - 2)))
    p = [S[max(0, i - 1)], S[i], S[i + 1], S[min(len(S) - 1, i + 2)]]
    t = (y - p[1][0]) / (p[2][0] - p[1][0])
    a, b, c, d = (q[k] for q in p)
    return 0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
def body(u, v):
    y = -7.5 + 14.7 * v
    a = u * 2 * math.pi
    w, top, bot = max(0.02, lerp(y, 1)), lerp(y, 2), lerp(y, 3)
    mid = (top + bot) / 2 + (0.1 if y < -3 else 0)
    c, s = math.cos(a), math.sin(a)
    x = w * math.copysign(abs(c) ** 0.9, c)
    z = mid + ((top - mid) if s > 0 else (mid - bot)) * math.copysign(abs(s) ** 0.95, s)
    if s < 0.1 and y < 0.8:                             # throat pleats
        k = min(1, (0.8 - y) / 1.5) * min(1, (0.1 - s) / 0.3) * min(1, (y + 7.4) / 0.8)
        r = 1 - 0.032 * k * (0.5 + 0.5 * math.cos(a * 44))
        x *= r; z = mid + (z - mid) * r
    if y > 3: x += 0
    return Vector((x, y, z))
b = recalc(grid("body", 176, 110, body, "whale", wrap_u=True))
bm = bmesh.new(); bm.from_mesh(b.data); bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(b.data); bm.free()
b.data.materials.append(material("whalebelly"))
for p in b.data.polygons:
    c = p.center
    mid = (lerp(max(-7.49, min(7.1, c.y)), 2) + lerp(max(-7.49, min(7.1, c.y)), 3)) / 2
    if c.z < mid - 0.28 - 0.12 * math.sin(c.y * 2.1) and c.y < 2.4 + 0.5 * math.sin(c.x * 4): p.material_index = 1
def fin(root, tip, chord0, chord1, sweep, thick, mat, bumps=0, bend=0.0, up=(0, 0, 1)):
    root, tip, up = Vector(root), Vector(tip), Vector(up)
    d = tip - root; back = Vector((0, 1, 0))
    n = 26; m = 14; v, f = [], []
    for i in range(n):
        t = i / (n - 1)
        ch = (chord0 * (1 - t) + chord1 * t) * (1 - t ** 5) ** 0.5 + 0.02
        o = root + d * t + back * sweep * t ** 1.6 + up * bend * t * t
        for k in range(m):
            a = 2 * math.pi * k / m
            lead = 1 + (0.09 * math.sin(t * 26) * bumps if math.cos(a) < 0 else 0)
            v.append(o + back * ch * 0.5 * math.cos(a) * lead + up * thick * (1 - 0.8 * t) * math.sin(a) * (0.6 + 0.4 * -math.cos(a)))
    for i in range(n - 1):
        for k in range(m): f.append((i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k))
    f += [tuple(range(m)), tuple(range((n - 1) * m, n * m))]
    return recalc(obj("fin", v, f, mat))
parts = [b]
for s in (-1, 1):
    parts.append(fin((s * 1.35, -3.5, -0.75), (s * 4.6, -2.0, -1.75), 1.15, 0.5, 1.3, 0.16, "whale", 1, 0.25))
    parts.append(fin((s * 0.02, 6.85, 0.12), (s * 2.25, 7.25, 0.18), 1.25, 0.25, 0.75, 0.1, "whale", 0, 0.12))
    parts.append(lathe("eye", [(0, 0.07), (0.05, 0.055), (0.075, 0.02), (0.08, 0)], "eye", segs=14)); parts[-1].data.transform(Matrix.Translation((s * 1.17, -5.35, -0.42)) @ Matrix.Rotation(s * math.pi / 2, 4, "Y"))
parts.append(fin((0, 2.3, 1.05), (0, 3.1, 1.62), 1.15, 0.25, 0.35, 0.1, "whale", 0, 0, (1, 0, 0)))
random.seed(4)
for i in range(46):                                     # knobs and barnacles on the head
    y = random.uniform(-7.2, -4.6); a = random.choice([random.uniform(0.15, 1.2), random.uniform(1.94, 3.0)])
    p = body(a / (2 * math.pi), (y + 7.5) / 14.7); r = random.uniform(0.03, 0.075)
    k = lathe("knob", [(0, r * 0.7), (r * 0.7, r * 0.5), (r, 0)], random.choice(["whale", "whalebelly"]), p, 8)
    parts.append(k)
join("whale", parts)

# ---- the wreck ----------------------------------------------------------------------------------------
random.seed(21)
L = 22
def hull(u, v):
    t = u * 2 - 1                                       # -1 stern .. 1 bow
    beam = 3.1 * (1 - max(0, t) ** 2.4) ** 0.8 * (1 - 0.35 * max(0, -t) ** 3)
    sheer = 3.3 + 1.6 * t * t + (0.7 if t < -0.7 else 0)
    a = v * math.pi
    c = math.cos(a)
    x = beam * math.copysign(abs(c) ** 0.7, c)
    z = sheer * (1 - math.sin(a) ** 0.75)
    y = t * L / 2 + 1.6 * max(0, t) ** 3 * (z / 4)
    return Vector((x, y, z))
nu, nv = 74, 34
h = grid("hull", nu, nv, hull, "hull")
bm = bmesh.new(); bm.from_mesh(h.data)
kill = []
for f in bm.faces:
    c = f.calc_center_median(); t = c.y / (L / 2)
    hole = (t > -0.12 and t < 0.22 and c.z > 0.7 + 0.8 * math.sin(c.y * 3) ) or (c.x > 0 and (c.y + 6.4) ** 2 + (c.z - 1.9) ** 2 < 1.5 + 0.7 * math.sin(c.y * 7))
    if hole or random.random() < 0.035 + (0.1 if c.z > 2.8 else 0): kill.append(f)
bmesh.ops.delete(bm, geom=kill, context="FACES"); bm.to_mesh(h.data); bm.free()
m = h.modifiers.new("t", "SOLIDIFY"); m.thickness = 0.13; apply_mods(h); sharp(h, 30)
W = [h]
for i in range(19):                                     # ribs
    u = 0.05 + 0.9 * i / 18
    pts = [hull(u, v) for v in np.linspace(0.0, 1.0, 26)]
    pts = [Vector((p.x * 0.95, p.y, p.z * 0.97 + 0.12)) for p in pts]
    W.append(tube("rib", pts, 0.11, "wood", 6))
for z in (0.95, 0.99):
    for vside in (0.012, 0.988): W.append(tube("rail", [hull(u, vside) + Vector((0, 0, 0.05)) for u in np.linspace(0.02, 0.36 if vside < 0.5 else 0.42, 20)], 0.1, "wood", 6)); W.append(tube("rail", [hull(u, vside) + Vector((0, 0, 0.05)) for u in np.linspace(0.64, 0.97, 16)], 0.1, "wood", 6))
for i in range(30):                                     # what is left of the deck
    y = -9.5 + i * 0.34
    if random.random() < 0.3: continue
    w = 2.5 - max(0, abs(y) - 6) * 0.3
    q = box("deck", random.uniform(-0.2, 0.2), y, 2.75, w * 2 * random.uniform(0.6, 1), 0.28, 0.07, "wood"); q.data.transform(Matrix.Rotation(random.uniform(-0.04, 0.04), 4, "X")); W.append(q)
W.append(tube("mast", [(0, -3.6, 0.3), (0.15, -3.9, 5), (0.5, -4.5, 9.6)], [0.24, 0.2, 0.12], "wood", 10))
W.append(tube("yard", [(-2.6, -4.1, 6.4), (0.3, -4.05, 7.0), (3.0, -4.2, 7.5)], [0.07, 0.12, 0.06], "wood", 8))
W.append(tube("mast2", [(0.2, 4.6, 0.4), (-1.4, 5.1, 4.2)], [0.22, 0.17], "wood", 10))
W.append(tube("bowsprit", [(0, 9.6, 4.2), (0, 14.6, 6.4)], [0.2, 0.09], "wood", 8))
for a, b2 in [((0.5, -4.5, 9.5), (2.4, -9, 4.2)), ((0.5, -4.5, 9.5), (-2.4, -9, 4.2)), ((0.45, -4.4, 9), (0, 9.8, 4.6)), ((0.3, -4.2, 7), (2.8, 0.2, 3.2))]:
    a, b2 = Vector(a), Vector(b2)
    W.append(tube("rope", [a.lerp(b2, t) - Vector((0, 0, 1.4 * math.sin(t * math.pi))) for t in np.linspace(0, 1, 14)], 0.025, "hull", 4))
w = join("wreck", W)
move(w, (0, 0, -0.9), (0.0, math.radians(17), 0))

# ---- corals ------------------------------------------------------------------------------------------------
def staghorn(name, mat, seed, spread=0.6, depth=5, r0=0.055, seg=0.22):
    random.seed(seed); parts = []
    def go(p, d, r, n):
        k = 4; pts = [p]; q = p
        for i in range(k):
            d = (d + Vector((random.uniform(-.16, .16), random.uniform(-.16, .16), 0.07))).normalized(); q = q + d * seg / k * (0.8 + 0.1 * n); pts.append(q)
        end = n == 0
        parts.append(tube("t", pts + ([q + d * r * 0.7] if end else []), list(np.linspace(r, r * 0.8, k + 1)) + ([r * 0.25] if end else []), mat, 7))
        if n:
            for i in range(random.choice([2, 2, 3])):
                a = random.uniform(0, 6.28); ax = Vector((math.cos(a), math.sin(a), 0.15))
                go(q, (d + ax * spread).normalized(), r * 0.78, n - 1)
    for i in range(3):
        a = i * 2.1 + 0.4; go(Vector((0, 0, -0.05)), Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 0.9)).normalized(), r0, depth - 1)
    return decimate(join(name, parts), 4200)
staghorn("coral_stag", "c_red", 2)
def fanc(name, mat, seed):
    random.seed(seed); parts = []
    def go(p, a, r, n):
        q = p + Vector((math.sin(a), 0.03 * math.sin(n * 2), math.cos(a))) * random.uniform(0.09, 0.14)
        parts.append(tube("t", [p, q], [r, r * 0.88], mat, 5, caps=n == 0))
        if n:
            if random.random() < 0.78:
                go(q, a - random.uniform(0.18, 0.5), r * 0.83, n - 1); go(q, a + random.uniform(0.18, 0.5), r * 0.83, n - 1)
            else: go(q, a * 0.9 + random.uniform(-0.15, 0.15), r * 0.92, n - 1)
    for a in (-0.7, -0.1, 0.6): go(Vector((0, 0, -0.03)), a, 0.03, 8)
    return decimate(join(name, parts), 4500)
fanc("coral_fan", "c_violet", 5)
def brain(name, mat):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=5, radius=0.5)
    for v in bm.verts:
        n = v.co.normalized(); p = n * 5
        w = math.sin(p.x * 3 + 2.2 * math.sin(p.y * 1.7 + p.z)) * math.sin(p.y * 3 + 2 * math.sin(p.z * 1.9 + p.x))
        v.co = n * (0.5 + 0.022 * max(-0.6, min(0.6, w * 2))); v.co.z = max(-0.12, v.co.z * 0.78)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); me.materials.append(material(mat))
    return decimate(o, 5000)
brain("coral_brain", "c_gold")
random.seed(8); T = []
for i in range(11):                                     # tube sponges
    a, r = random.uniform(0, 6.28), random.uniform(0.02, 0.24); hgt = random.uniform(0.35, 0.95) * (1.15 - r * 2); w0 = random.uniform(0.05, 0.085)
    x, y = r * math.cos(a), r * math.sin(a)
    q = lathe("sp", [(w0 * 0.7, -0.05), (w0, hgt * 0.4), (w0 * 1.12, hgt * 0.92), (w0 * 1.05, hgt), (w0 * 0.75, hgt * 0.98), (w0 * 0.6, hgt * 0.7), (0, hgt * 0.6)], "c_pink", segs=14)
    q.data.transform(Matrix.Translation((x, y, 0)) @ Matrix.Rotation(r * 1.1, 4, Vector((-math.sin(a), math.cos(a), 0)))); T.append(q)
join("coral_tube", T)
T = []
for i, (r, z, x, y) in enumerate([(0.62, 0.42, 0, 0), (0.46, 0.68, 0.16, 0.1), (0.3, 0.86, -0.06, -0.1)]):   # table coral
    o = lathe("tb", [(0.04, z - 0.42 if i == 0 else z - 0.2), (0.05, z - 0.1), (r * 0.6, z - 0.035), (r, z), (r * 1.01, z + 0.012), (r * 0.6, z - 0.005), (0, z - 0.02)], "c_bone", (x, y, 0), 40)
    for v in o.data.vertices:
        a = math.atan2(v.co.y - y, v.co.x - x); d = math.hypot(v.co.x - x, v.co.y - y) / r
        k = 1 + 0.1 * d * math.sin(a * 5 + i) + 0.04 * d * math.sin(a * 13); v.co.x = x + (v.co.x - x) * k; v.co.y = y + (v.co.y - y) * k; v.co.z += 0.03 * d * math.sin(a * 3 + i)
    T.append(o)
join("coral_table", T)
for i in range(3):                                      # rocks
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1)
    from mathutils import noise
    for v in bm.verts:
        n = v.co.copy(); q = n * 1.1 + Vector((i * 7, 0, 0))
        v.co = n * (0.85 + 0.4 * noise.noise(q) + 0.16 * noise.noise(q * 2.7) + 0.06 * noise.noise(q * 7)); v.co.z *= 0.72
    me = bpy.data.meshes.new("rock"); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(f"rock_{i}", me); bpy.context.scene.collection.objects.link(o); me.materials.append(material("rock")); decimate(o, 1400); sharp(o, 42)

# ---- fish (nose towards -Y, 1 unit long) -----------------------------------------------------------------------
def fbody(u, v):
    a = u * 2 * math.pi; y = -0.5 + 0.8 * v
    h = 0.19 * (math.sin(math.pi * min(1, v * 0.93 + 0.03)) ** 0.75) * (1 - 0.25 * v) + 0.012; w = h * 0.42
    return Vector((w * math.cos(a), y, h * math.sin(a)))
fb = recalc(grid("fb", 10, 12, fbody, "fish", wrap_u=True))
tail = obj("tail", [(0, 0.27, 0.02), (0, 0.27, -0.02), (0, 0.5, 0.17), (0, 0.42, 0), (0, 0.5, -0.17)], [(0, 3, 2), (0, 1, 3), (1, 4, 3)], "fish")
dor = obj("dor", [(0, -0.12, 0.165), (0, 0.02, 0.25), (0, 0.16, 0.12)], [(0, 1, 2)], "fish")
join("fish", [fb, tail, dor])

# ---- the neighbours: other rooms of the hotel ---------------------------------------------------------------------
P = [lathe("pod", [(0, 6.0), (1.3, 5.75), (2.5, 5.0), (3.3, 3.8), (3.6, 2.4), (3.6, 0.6), (3.75, 0.4), (3.75, -1.2)], "podwall", segs=40)]
for i in range(8):
    a = i * math.pi / 4
    P.append(tube("prib", [Vector((r * math.cos(a), r * math.sin(a), z)) for r, z in [(3.72, -1), (3.68, 0.6), (3.68, 2.4), (3.4, 3.8), (2.6, 5.05), (1.35, 5.85), (0.2, 6.1)]], 0.11, "podtrim", 6))
def win(a, z, r, tilt=0):
    M = Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((3.55, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
    g = lathe("pw", [(0, 0.06), (r, 0.06)], "podwin", segs=28); t = lathe("pt", [(r, 0), (r, 0.16), (r + 0.13, 0.16), (r + 0.16, 0)], "podtrim", segs=28)
    for q in (g, t): q.data.transform(M); P.append(q)
for i in range(8):
    win(i * math.pi / 4 + math.pi / 8, 2.0, 0.95 if i % 2 == 0 else 0.5)
P.append(lathe("lantern", [(0, 6.9), (0.3, 6.75), (0.36, 6.45), (0.2, 6.1)], "podwin", segs=20))
join("pod", P)
C = [tube("corr", [(0, -6, 0), (0, 6, 0)], 1.15, "podwall", 20)]
for y in range(-5, 6, 2): C.append(tube("cr", [(1.2 * math.cos(t), y, 1.2 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)], 0.08, "podtrim", 6, closed=True))
for y in range(-4, 5, 2):
    for s in (-1, 1):
        g = lathe("cw", [(0, 0.03), (0.34, 0.03)], "podwin", segs=18); g.data.transform(Matrix.Translation((s * 1.13, y, 0.1)) @ Matrix.Rotation(s * math.pi / 2, 4, "Y")); C.append(g)
join("corridor", C)

for o in bpy.data.objects:
    while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
print({o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects})
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, "sea.blend"))
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(WORK, "sea_raw.glb"), use_selection=True, export_format="GLB", export_texcoords=False, export_animations=False)

# contact sheet
if "--look" in sys.argv:
    s = gpu(24); s.cycles.use_denoising = True
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.5, .7, .9, 1)
    l = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); l.data.energy = 3; l.rotation_euler = (0.6, 0.4, 0); s.collection.objects.link(l)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); s.collection.objects.link(cam); s.camera = cam
    s.render.resolution_x, s.render.resolution_y = 640, 420
    spots = {"whale": (0, 0), "wreck": (60, 0), "pod": (120, 0), "corridor": (150, 0)}
    for i, n in enumerate(["coral_stag", "coral_fan", "coral_brain", "coral_tube", "coral_table", "rock_0", "fish"]): spots[n] = (200 + i * 1.5, 0)
    for n, (x, y) in spots.items(): bpy.data.objects[n].location = (x, y, 0)
    for n, a, b, lens in [("whale", (-13, -12, 3), (0, 0, 0), 40), ("wreck", (78, -14, 9), (60, 0, 2), 40), ("pod", (108, -10, 5), (121, 0, 2.5), 40), ("bits", (203, -8, 2.2), (204.4, 0, 0.3), 36)]:
        cam.location = a; cam.rotation_euler = (Vector(b) - Vector(a)).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = lens
        s.render.filepath = os.path.join(WORK, f"sea_{n}.png"); bpy.ops.render.render(write_still=True)
