"""Room 05, "Low Tide": models everything inside the room and saves .work/room.blend.

Blender axes: +Y is towards the window (north), +Z is up. The room is 8.4 x 10 m.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

random.seed(5)
np.random.seed(5)
reset()

MATS.update({
    "plaster": "#dd9c88", "vault": "#e6b3a0", "niche": "#8a3838", "floor": "#e6d8c6", "rib": "#b8604f",
    "trim": "#efdfca", "velvet": "#671523", "linen": "#efe6da", "throw": "#c4852c", "walnut": "#5a3420",
    "brass": "#b98a3c", "bronze": "#3a2a22", "tile": "#1d7480", "tilegold": "#d9a441", "rug": "#a8443a",
    "leaf": "#3f6b45", "pot": "#efdfca", "paper": "#f4ead6", "ink": "#22181a", "glow": "#fff1d8",
    "cream": "#f3e8d8", "boot": "#e0a51f", "shellpink": "#f0b9a4", "pearl": "#f4ece4", "plaque": "#f3e8d8",
})

HX, HY = 4.2, 5.0            # half width, half depth
SPRING, RISE = 2.7, 2.1      # barrel vault
WZ, WR = 2.35, 2.0           # window centre height, radius at the inner wall
BED_Y, NICHE_Y = -0.55, 0.2
PX, PY, PR = 0.0, 0.4, 1.45  # moon pool

# ------------------------------------------------------------------ the shell
def prism(name, outline, axis, a, b, scale_b=1.0, centre=(0, 0)):
    """Extrude a 2D outline along X or Y (or Z)."""
    n = len(outline)
    def put(p, d, s):
        u, w = centre[0] + (p[0] - centre[0]) * s, centre[1] + (p[1] - centre[1]) * s
        return {"x": (d, u, w), "y": (u, d, w), "z": (u, w, d)}[axis]
    v = [put(p, a, 1) for p in outline] + [put(p, b, scale_b) for p in outline]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return recalc(obj(name, v, f, None, "tmp", smooth=False))

def arch(c, half, spring, rise, z0=0.0, n=28):
    return [(c - half, z0), (c + half, z0)] + [(c + half * math.cos(t), spring + rise * math.sin(t)) for t in np.linspace(0, math.pi, n)]

def circle(cx, cz, r, n=96):
    return [(cx + r * math.cos(t), cz + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]

air = prism("air", arch(0, HX, SPRING, RISE, n=64), "y", -HY, HY)
for cutter in [
    prism("c1", circle(0, WZ, WR), "y", HY - 0.02, HY + 0.95, 0.94, (0, WZ)),
    prism("c2", arch(BED_Y, 1.6, 1.35, 1.15), "x", -HX - 1.5, -HX + 0.02),
    prism("c3", arch(NICHE_Y, 1.2, 1.25, 0.85), "x", HX - 0.02, HX + 0.75),
    prism("c4", arch(0, 0.62, 1.75, 0.62), "y", -HY - 0.28, -HY + 0.02),
    prism("c5", circle(PX, PY, PR), "z", -1.3, 0.02),
]:
    m = air.modifiers.new("u", "BOOLEAN")
    m.operation, m.object, m.solver = "UNION", cutter, "EXACT"
    apply_mods(air)
    bpy.data.objects.remove(cutter)
recalc(air)
bevel(air, 0.035, 4, 50)
recalc(air, inside=True)
air["group"] = "shell"
air.data.materials.clear()
for m in ("plaster", "vault", "floor", "niche", "tile"):
    air.data.materials.append(material(m))
for p in air.data.polygons:
    c, n = p.center, p.normal
    p.use_smooth = True
    if c.z < -0.05: k = 4
    elif c.z < 0.012 and n.z > 0.5: k = 2
    elif c.x < -HX - 0.04 or c.x > HX + 0.04: k = 3
    elif c.z > SPRING + 0.03 and abs(c.y) < HY - 0.036: k = 1
    else: k = 0
    p.material_index = k
air.name = "shell"
bm = bmesh.new(); bm.from_mesh(air.data)      # open the far end of the window
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().y > HY + 0.9], context="FACES")
bm.to_mesh(air.data); bm.free()
sharp(air, 38)

# ribbed wainscot ------------------------------------------------------------
def ribs(name, a, b, normal):
    a, b, normal = Vector(a), Vector(b), Vector(normal)
    length = (b - a).length
    n = max(1, round(length / 0.105))
    d = (b - a) / n
    prof = []
    for i in range(n):
        for k in range(9):
            t = math.pi * k / 8
            prof.append(a + d * (i + 0.5 - 0.5 * math.cos(t) * 0.97) + normal * (0.004 + 0.05 * math.sin(t)))
    rows = [0.0, 0.02, 0.5, 0.99, 1.0]
    o = grid(name, len(prof), len(rows), lambda u, v: prof[round(u * (len(prof) - 1))] + Vector((0, 0, rows[round(v * 4)] * 1.02)), "rib", "shell")
    if sum(p.normal.dot(normal) for p in o.data.polygons) < 0: o.data.flip_normals()
    sharp(o, 60)
    mid, L = (a + b) / 2 + normal * 0.035, length
    along_x = abs(normal.y) > 0.5
    box(name + "cap", mid.x, mid.y, 1.045, L if along_x else 0.1, 0.1 if along_x else L, 0.055, "trim", 0.018, 3, "shell")
    sk = (a + b) / 2 + normal * 0.03
    box(name + "skirt", sk.x, sk.y, 0.05, L if along_x else 0.085, 0.085 if along_x else L, 0.1, "trim", 0.015, 2, "shell")

ribs("w1", (-HX, -HY, 0), (-HX, BED_Y - 1.68, 0), (1, 0, 0))
ribs("w2", (-HX, BED_Y + 1.68, 0), (-HX, HY, 0), (1, 0, 0))
ribs("e1", (HX, -HY, 0), (HX, NICHE_Y - 1.28, 0), (-1, 0, 0))
ribs("e2", (HX, NICHE_Y + 1.28, 0), (HX, HY, 0), (-1, 0, 0))
ribs("n1", (-HX, HY, 0), (-1.72, HY, 0), (0, -1, 0))
ribs("n2", (1.72, HY, 0), (HX, HY, 0), (0, -1, 0))
ribs("s1", (-HX, -HY, 0), (-0.72, -HY, 0), (0, 1, 0))
ribs("s2", (0.72, -HY, 0), (HX, -HY, 0), (0, 1, 0))

# cornice with a hidden light strip -------------------------------------------
for s in (-1, 1):
    prof = [(0, 2.52), (0.03, 2.54), (0.05, 2.6), (0.12, 2.66), (0.17, 2.68), (0.17, 2.735), (0.14, 2.735), (0.13, 2.7), (0, 2.69)]
    pts = [(s * (HX - p[0]), p[1]) for p in prof]
    o = obj("cornice", [(x, y, z) for y in (-HY, HY) for x, z in pts], [(i, i + 1, len(pts) + i + 1, len(pts) + i) for i in range(len(pts) - 1)], "trim", "shell")
    recalc(o)
    if sum(p.normal.z * p.area for p in o.data.polygons if p.center.z > 2.69) < 0:
        o.data.flip_normals()
    sharp(o, 40)
    strip = box("strip", s * (HX - 0.075), 0, 2.706, 0.05, 2 * HY - 0.2, 0.008, "glow", 0, group="glow")

# window frame: two bronze rings that draw a crescent -------------------------
def ring(name, cx, cz, r, y, thick, mat="bronze"):
    return tube(name, [(cx + r * math.cos(t), y, cz + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 96, endpoint=False)], thick, mat, 12, closed=True)
ring("frame", 0, WZ, 1.885, HY + 0.86, 0.07)
ang = math.radians(-35)
off = 1.885 - 1.42
ring("crescent", off * math.cos(ang), WZ + off * math.sin(ang), 1.42, HY + 0.86, 0.032)
for t in np.linspace(0, 2 * math.pi, 20, endpoint=False):
    lathe("bolt", [(0, 0.03), (0.022, 0.026), (0.03, 0.01), (0.03, 0)], "brass", segs=10).data.transform(
        Matrix.Translation((1.885 * math.cos(t), HY + 0.79, WZ + 1.885 * math.sin(t))) @ Matrix.Rotation(math.pi / 2, 4, "X"))

# window seat ------------------------------------------------------------------
seat_z = WZ - WR + 0.34
def seat_half(z, r=1.93):
    return math.sqrt(max(0.01, r * r - (WZ - z) ** 2))
def seat(u, v):
    a = u * 2 * math.pi
    ex = 5.0
    c, s = math.cos(a), math.sin(a)
    k = (abs(c) ** ex + abs(s) ** ex) ** (-1 / ex)
    prof = [(0.0, -0.02), (0.96, -0.02), (1.0, 0.04), (1.0, 0.12), (0.97, 0.165), (0.9, 0.185), (0.5, 0.2), (0.0, 0.205)]
    r, z = prof[round(v * 7)]
    return Vector((c * k * r * 1.0, HY + 0.38 + s * k * r * 0.38, seat_z - 0.16 + z))
o = recalc(grid("seat", 96, 8, seat, "velvet", wrap_u=True)); sharp(o, 60)
# seat board beneath the cushion, cut to the circle
zz = np.linspace(WZ - WR + 0.02, seat_z - 0.17, 6)
v, f = [], []
for z in zz:
    h = seat_half(z, 1.97)
    v += [(-h, HY + 0.01, z), (h, HY + 0.01, z), (-h, HY + 0.78, z), (h, HY + 0.78, z)]
for i in range(5):
    a, b = i * 4, i * 4 + 4
    f += [(a, a + 1, b + 1, b), (a + 2, b + 2, b + 3, a + 3)]
f.append((20, 21, 23, 22))
sharp(recalc(obj("seatboard", v, f, "trim")))

# moon pool coping ---------------------------------------------------------------
lathe("coping", [(PR - 0.03, -0.16), (PR - 0.035, 0.02), (PR - 0.01, 0.05), (PR + 0.03, 0.062), (PR + 0.22, 0.062), (PR + 0.255, 0.05), (PR + 0.27, 0.02), (PR + 0.27, 0)], "trim", (PX, PY, 0), 128, "shell")
lathe("poolring", [(PR - 0.04, -0.27), (PR - 0.075, -0.28), (PR - 0.075, -0.31), (PR - 0.04, -0.32)], "brass", (PX, PY, 0), 96)
lathe("poolglow", [(PR - 0.03, -0.325), (PR - 0.07, -0.335)], "poolglow", (PX, PY, 0), 96, "poolglow")
# a golden moon on the bottom, seen best when the sea is gone
lathe("poolmoon", [(0, 0.02), (0.62, 0.02), (0.64, 0.0)], "tilegold", (PX, PY, -1.3), 64)
# ladder
for dx in (-0.2, 0.2):
    pts = [(dx, -0.33, 0.06), (dx, -0.33, 0.55), (dx, -0.28, 0.7), (dx, -0.16, 0.77), (dx, -0.02, 0.76), (dx, 0.08, 0.68), (dx, 0.11, 0.5), (dx, 0.11, -1.0)]
    a = math.radians(52)
    R = Matrix.Translation((PX, PY, 0)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0, -PR, 0))
    tube("ladder", smooth_path([R @ Vector(p) for p in pts]), 0.018, "brass", 12)
for z in (-0.15, -0.42, -0.69, -0.96):
    tube("rung", [R @ Vector((-0.2, 0.11, z)), R @ Vector((0.2, 0.11, z))], 0.014, "brass", 10)

# moon lamp ------------------------------------------------------------------------
lathe("globe", [(0.52 * math.sin(t), -0.52 * math.cos(t)) for t in np.linspace(0, math.pi, 32)], "glow", (PX, PY, 3.5), 48, "globe", 180)
tube("lamprod", [(PX, PY, 4.0), (PX, PY, 4.8)], 0.012, "brass", 10)
lathe("lampcap", [(0, 0.05), (0.1, 0.04), (0.17, 0.0), (0.19, -0.05), (0.18, -0.06)], "brass", (PX, PY, 4.02), 40)
lathe("rose", [(0.14, 0.0), (0.13, -0.03), (0.03, -0.05), (0, -0.05)], "brass", (PX, PY, 4.8), 40)

# the bed in its shell ------------------------------------------------------------------
BX0 = -HX - 1.42                               # headboard plane
LOBES = 11
def shell_pt(u, v):
    a = math.radians(-2 + 184 * u)
    lob = u * LOBES
    fr = abs((lob % 1.0) - 0.5) * 2              # 0 at the lobe's middle, 1 at the seam
    edge = 1.0 - 0.07 * fr ** 2.2
    R = 1.62 * edge * (1 - 0.1 * abs(math.cos(a)) ** 3)
    r = 0.12 + (R - 0.12) * v
    rim = min(1.0, (1 - v) / 0.085)
    puff = (0.05 + 0.115 * (r / 1.62)) * (1 - fr ** 2.6) ** 0.55 * (1 - (1 - rim) ** 2.2) ** 0.5
    lean = 0.05 + 0.05 * (r / 1.62)
    return Vector((BX0 + lean + puff, BED_Y - r * math.cos(a) * 0.98, 0.42 + r * math.sin(a)))
hb = grid("headboard", LOBES * 14 + 1, 30, shell_pt, "velvet")
m = hb.modifiers.new("t", "SOLIDIFY"); m.thickness = 0.05; m.offset = -1
apply_mods(hb); recalc(hb); sharp(hb, 75)
lathe("umbo", [(0, 0.11), (0.08, 0.1), (0.15, 0.05), (0.17, 0)], "velvet").data.transform(Matrix.Translation((BX0 + 0.1, BED_Y, 0.44)) @ Matrix.Rotation(math.pi / 2, 4, "Y"))

BL, BW = 2.12, 1.86
bx = BX0 + 0.22 + BL / 2
box("plinth", bx, BED_Y, 0.06, BL - 0.25, BW - 0.25, 0.12, "bronze", 0.01)
box("base", bx, BED_Y, 0.21, BL + 0.06, BW + 0.1, 0.2, "velvet", 0.07, 5)
box("mattress", bx, BED_Y, 0.44, BL, BW, 0.28, "linen", 0.09, 6)

def simulate(cloths, frames):
    s = bpy.context.scene
    s.frame_start, s.frame_end = 1, frames
    for c in cloths:
        c.modifiers["cloth"].point_cache.frame_end = frames
    for fr in range(1, frames + 1):
        s.frame_set(fr)
        bpy.context.view_layer.update()

def cloth(o, pressure=None, stiff=8, mass=0.35, gravity=1.0, bend=0.6, shrink=0.0):
    m = o.modifiers.new("cloth", "CLOTH")
    c = m.settings
    c.quality, c.mass, c.air_damping = 8, mass, 2.0
    c.tension_stiffness = c.compression_stiffness = stiff
    c.shear_stiffness, c.bending_stiffness = stiff * 0.5, bend
    c.effector_weights.gravity = gravity
    c.shrink_min = shrink
    if pressure:
        c.use_pressure, c.uniform_pressure_force = True, pressure
    m.collision_settings.collision_quality = 4
    m.collision_settings.distance_min = 0.012
    m.collision_settings.use_self_collision = not pressure
    m.collision_settings.self_distance_min = 0.01
    return o

def pillow(name, w, h, mat, pressure=6, seed=0):
    random.seed(seed)
    n, k = 26, int(26 * h / w)
    v, f = [], []
    for side in (0, 1):
        for j in range(k + 1):
            for i in range(n + 1):
                edge = i in (0, n) or j in (0, k)
                v.append(((i / n - 0.5) * w, (j / k - 0.5) * h, 0 if edge else (0.012 if side else -0.012) + random.uniform(-0.002, 0.002)))
    N = (n + 1) * (k + 1)
    for side in (0, 1):
        for j in range(k):
            for i in range(n):
                a = side * N + j * (n + 1) + i
                q = (a, a + 1, a + n + 2, a + n + 1)
                f.append(q if side else q[::-1])
    o = obj(name, v, f, mat)
    recalc(o)
    return cloth(o, pressure, stiff=12, gravity=0, bend=0.3, shrink=-0.02)

pillows = [pillow(f"pillow{i}", 0.78, 0.5, m, 5.5, i) for i, m in enumerate(["linen", "linen", "throw", "throw"])]
for i, p in enumerate(pillows):
    p.location.z = 20 + i * 3
simulate(pillows, 45)
for p in pillows:
    apply_mods(p); p.location.z = 0; subdiv(p, 1)
def set_pillow(p, x, y, z, tilt, yaw):
    p.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Rotation(math.radians(tilt), 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "Z"))
set_pillow(pillows[0], BX0 + 0.44, BED_Y + 0.45, 0.8, 58, 2)
set_pillow(pillows[1], BX0 + 0.44, BED_Y - 0.45, 0.8, 58, -3)
set_pillow(pillows[2], BX0 + 0.68, BED_Y + 0.42, 0.76, 50, 7)
set_pillow(pillows[3], BX0 + 0.68, BED_Y - 0.4, 0.76, 50, -6)
lathe("pearl", [(0.17 * math.sin(t), -0.165 * math.cos(t)) for t in np.linspace(0, math.pi, 24)], "pearl", (BX0 + 1.0, BED_Y + 0.02, 0.76), 40, deg=180)

# duvet: a real cloth simulation over the mattress
floor_c = box("cfloor", bx, BED_Y, -0.05, 6, 6, 0.1, None, group="tmp")
cbase = box("cbase", bx, BED_Y, 0.21, BL + 0.08, BW + 0.12, 0.22, None, 0.07, 4, "tmp")
cmat = box("cmat", bx, BED_Y, 0.44, BL + 0.01, BW + 0.01, 0.29, None, 0.09, 4, "tmp")
for c in (floor_c, cbase, cmat):
    c.modifiers.new("col", "COLLISION")
    c.collision.thickness_outer = 0.012
    c.collision.cloth_friction = 12
def sheet(name, x0, x1, half, z, mat, step=0.032, wob=0.012):
    nx, ny = int((x1 - x0) / step), int(2 * half / step)
    return grid(name, nx, ny, lambda u, v: Vector((x0 + (x1 - x0) * u, BED_Y + half * (2 * v - 1), z + wob * math.sin(u * 17 + v * 5) * math.cos(v * 13 + u * 3))), mat)
duvet = cloth(sheet("duvet", BX0 + 1.02, BX0 + 0.22 + BL + 0.2, 1.17, 0.64, "linen"), stiff=6, bend=1.2, mass=0.3)
simulate([duvet], 60)
apply_mods(duvet)
m = duvet.modifiers.new("t", "SOLIDIFY"); m.thickness = 0.035; m.offset = 1
apply_mods(duvet); subdiv(duvet, 1)
# folded-back band and a throw at the foot
duvet.modifiers.new("col", "COLLISION"); duvet.collision.thickness_outer = 0.008; duvet.collision.cloth_friction = 15
throw = cloth(sheet("throw", BX0 + 1.72, BX0 + 2.2, 1.12, 0.72, "throw", 0.026), stiff=5, bend=0.4, mass=0.25)
simulate([throw], 60)
apply_mods(throw)
m = throw.modifiers.new("t", "SOLIDIFY"); m.thickness = 0.014; m.offset = 1
apply_mods(throw); subdiv(throw, 1)
duvet.modifiers.clear()
for c in (floor_c, cbase, cmat):
    bpy.data.objects.remove(c)
def fold(u, v):
    a = u * 2 * math.pi
    y = BED_Y + (2 * v - 1) * 0.965
    lump = 0.006 * math.sin(v * 23) + 0.004 * math.sin(v * 51 + 1)
    end = (1 - abs(2 * v - 1) ** 14) ** 0.5
    return Vector((BX0 + 1.18 + 0.19 * math.copysign(abs(math.cos(a)) ** 0.75, math.cos(a)), y, 0.635 + lump + end * (0.034 + 0.004 * math.sin(v * 31)) * math.copysign(abs(math.sin(a)) ** 0.7, math.sin(a))))
sharp(recalc(grid("fold", 28, 60, fold, "linen", wrap_u=True)), 180)

# nightstands and mushroom lamps
for y in (BED_Y + 1.27, BED_Y - 1.27):
    x = -HX - 0.95
    lathe("stand", [(0, 0), (0.2, 0), (0.2, 0.03), (0.225, 0.05), (0.225, 0.47), (0.25, 0.48), (0.255, 0.5), (0.25, 0.52), (0, 0.52)], "walnut", (x, y, 0), 48)
    lathe("lbase", [(0, 0), (0.075, 0), (0.08, 0.015), (0.03, 0.035), (0.018, 0.06), (0.018, 0.2), (0.03, 0.21), (0, 0.21)], "brass", (x, y, 0.52), 32)
    lathe("shade", [(0.135 * math.cos(t), 0.19 + 0.13 * math.sin(t)) for t in np.linspace(0, math.pi / 2, 12)], "glow", (x, y, 0.52), 32, "glow", 180)
lathe("cup", [(0, 0.005), (0.03, 0.005), (0.036, 0.09), (0.039, 0.09), (0.034, 0), (0, 0)], "cream", (-HX - 0.82, BED_Y + 1.18, 0.52), 24)

# curtains
def drape(y_out, y_in, sign):
    def fn(u, v):
        z = 0.03 + v * 2.42
        tie = math.exp(-((z - 1.05) / 0.32) ** 2)
        low = max(0.0, 1 - z / 1.05)
        w = (y_in - y_out) * (1 - 0.55 * tie + 0.05 * low)
        folds = 8
        amp = 0.05 * (1 - 0.35 * tie)
        ph = u * folds * 2 * math.pi + 0.5 * math.sin(z * 1.7)
        return Vector((-HX + 0.115 + amp * math.sin(ph) + 0.012 * math.sin(ph * 2.3 + z * 3), y_out + w * u + 0.008 * math.sin(ph * 0.5 + z * 4), z))
    o = grid("drape", 180, 40, fn, "velvet")
    m = o.modifiers.new("t", "SOLIDIFY"); m.thickness = 0.008
    apply_mods(o); recalc(o); sharp(o, 80)
    yc = y_out + (y_in - y_out) * 0.225
    tube("tie", [(-HX + 0.115 + 0.075 * math.cos(t), yc + 0.125 * math.sin(t), 1.05 - 0.03 * math.cos(t)) for t in np.linspace(0, 2 * math.pi, 28, endpoint=False)], 0.013, "brass", 8, closed=True)
drape(BED_Y - 1.95, BED_Y - 1.4, 1)
drape(BED_Y + 1.95, BED_Y + 1.4, -1)
tube("rod", [(-HX + 0.115, BED_Y - 2.02, 2.47), (-HX + 0.115, BED_Y + 2.02, 2.47)], 0.016, "brass", 12)
for s in (-1, 1):
    lathe("finial", [(0.035 * math.sin(t), -0.035 * math.cos(t)) for t in np.linspace(0, math.pi, 12)], "brass", (-HX + 0.115, BED_Y + s * 2.04, 2.47), 20, deg=180)

# the desk with the ledger ------------------------------------------------------------------
DX = HX + 0.28
box("desk", DX - 0.12, NICHE_Y, 0.745, 1.16, 2.36, 0.05, "walnut", 0.018, 3)
box("deskdrawer", DX + 0.02, NICHE_Y, 0.66, 0.82, 1.5, 0.12, "walnut", 0.012, 2)
for y in (-0.36, 0.36):
    lathe("knob", [(0, 0.03), (0.018, 0.026), (0.02, 0.012), (0.01, 0)], "brass", segs=16).data.transform(Matrix.Translation((DX - 0.39, NICHE_Y + y, 0.66)) @ Matrix.Rotation(-math.pi / 2, 4, "Y"))
for y in (-1.02, 1.02):
    tube("leg", [(DX - 0.6, NICHE_Y + y, 0.725), (DX - 0.6, NICHE_Y + y * 0.97, 0.0)], [0.026, 0.016], "brass", 12)
# open book, facing the chair at -X
LX, LY, LZ = DX - 0.27, NICHE_Y - 0.02, 0.772
box("cover", LX, LY, LZ + 0.008, 0.38, 0.6, 0.012, "velvet", 0.004, 2)
for s in (-1, 1):
    def page(u, v, s=s):
        lift = 0.042 * math.sin(min(1, u * 1.25) * math.pi) ** 0.8 * (1 - 0.35 * u) + 0.012 * (1 - u) * min(1, u * 8)
        return Vector((LX + (v - 0.5) * 0.355, LY + s * u * 0.285, LZ + 0.016 + lift))
    o = grid("page", 24, 6, page, "ledger")
    recalc(o)
    if sum(p.normal.z for p in o.data.polygons) < 0: o.data.flip_normals()
    top = [page(u, 0) for u in np.linspace(0, 1, 24)]
    for v in (0, 1):
        e = [page(u, v) for u in np.linspace(0, 1, 24)]
        obj("edge", e + [Vector((p.x, p.y, LZ + 0.012)) for p in e], [(i, i + 1, 25 + i, 24 + i) for i in range(23)], "paper")
    box("fore", LX, LY + s * 0.285, LZ + 0.017, 0.355, 0.002, 0.012, "paper")
tube("ribbon", [(LX - 0.19, LY + 0.004, LZ + 0.03), (LX - 0.24, LY + 0.02, LZ + 0.004), (LX - 0.31, LY + 0.03, LZ + 0.004), (LX - 0.4, LY + 0.025, LZ - 0.03)], 0.004, "brass", 6)
tube("pen", [(LX - 0.1, LY - 0.4, LZ + 0.014), (LX + 0.02, LY - 0.42, LZ + 0.014), (LX + 0.045, LY - 0.424, LZ + 0.013)], [0.008, 0.008, 0.001], "ink", 12)
# banker's lamp
lx, ly = DX + 0.22, NICHE_Y + 0.62
lathe("dlbase", [(0, 0), (0.1, 0), (0.105, 0.015), (0.04, 0.035), (0.014, 0.05), (0.014, 0.36), (0, 0.36)], "brass", (lx, ly, LZ), 32)
lathe("dlshade", [(0.172 * math.cos(t), 0.33 + 0.157 * math.sin(t)) for t in np.linspace(0, math.pi / 2, 14)], "glow", (lx, ly, LZ), 40, "glow", 180)
# books and the conch
for i, (w, d, h, m) in enumerate([(0.3, 0.21, 0.04, "niche"), (0.27, 0.2, 0.032, "tile"), (0.25, 0.18, 0.036, "throw")]):
    b = box("book", 0, 0, 0, d, w, h, m, 0.004, 2); b2 = box("bookp", -0.006, 0, 0, d, w - 0.012, h - 0.01, "paper")
    for q in (b, b2): move(q, (DX + 0.18, NICHE_Y - 0.66, LZ + sum([0.04, 0.032, 0.036][:i]) + h / 2), (0, 0, [0.05, -0.12, 0.2][i]))
def conch(u, v):
    turns = 5.2
    a = v * turns * 2 * math.pi
    grow = math.exp(0.36 * (v - 1) * turns)
    R, rr = 0.075 * grow, 0.068 * grow
    t = u * 2 * math.pi
    knob = 1 + 0.16 * max(0, math.cos(a * 4)) ** 3 * max(0, math.cos(t - 0.7)) ** 2
    flare = 1 + 0.55 * max(0, (v - 0.9) / 0.1) ** 1.5 * (0.5 + 0.5 * math.cos(t + 0.5))
    x = (R + rr * knob * flare * math.cos(t))
    return Vector((x * math.cos(a), x * math.sin(a), 0.32 * (1 - grow) + rr * 1.5 * flare * math.sin(t)))
c = grid("conch", 28, 260, conch, "shellpink", wrap_u=True)
m = c.modifiers.new("t", "SOLIDIFY"); m.thickness = 0.003
apply_mods(c); recalc(c); sharp(c, 70)
move(c, (DX - 0.26, NICHE_Y - 0.74, LZ + 0.105), (math.radians(100), 0.2, math.radians(70)), 0.95)
# pouf
lathe("pouf", [(0, 0.05), (0.2, 0.05), (0.235, 0.09), (0.25, 0.18), (0.25, 0.32), (0.235, 0.4), (0.19, 0.44), (0.1, 0.452), (0, 0.45)], "velvet", (3.5, NICHE_Y - 0.02, 0), 56)
lathe("poufring", [(0.19, 0), (0.215, 0), (0.215, 0.05), (0.19, 0.05)], "brass", (3.5, NICHE_Y - 0.02, 0), 48)

# light switch plate (the lever itself moves, so it lives in the app) ---------------------------
box("plate", HX - 0.012, -2.2, 1.42, 0.024, 0.15, 0.23, "brass", 0.01, 3)
box("slot", HX - 0.026, -2.2, 1.42, 0.004, 0.03, 0.09, "ink")
for z in (1.33, 1.51):
    lathe("screw", [(0, 0.006), (0.008, 0.004), (0.01, 0)], "bronze", segs=12).data.transform(Matrix.Translation((HX - 0.024, -2.2, z)) @ Matrix.Rotation(-math.pi / 2, 4, "Y"))

# the red button's column --------------------------------------------------------------------------
CX, CY = 2.2, 3.15
nfl = 20
def flute(u, v):
    prof = [(0.17, 0.09), (0.165, 0.12), (0.15, 0.9), (0.158, 0.93)]
    r, z = prof[round(v * 3)]
    a = u * 2 * math.pi
    r *= 1 - 0.07 * abs(math.sin(a * nfl / 2)) ** 0.7
    return Vector((CX + r * math.cos(a), CY + r * math.sin(a), z))
sharp(recalc(grid("column", nfl * 12, 4, flute, "cream", wrap_u=True)), 60)
lathe("colbase", [(0, 0), (0.24, 0), (0.245, 0.02), (0.24, 0.05), (0.2, 0.065), (0.19, 0.09), (0.12, 0.09)], "cream", (CX, CY, 0), 48)
lathe("coltop", [(0.12, 0.92), (0.19, 0.93), (0.215, 0.95), (0.22, 0.98), (0.21, 1.0), (0.13, 1.005), (0.0, 1.005)], "cream", (CX, CY, 0), 48)
lathe("collar", [(0.075, 1.005), (0.13, 1.005), (0.135, 1.02), (0.125, 1.04), (0.1, 1.045), (0.09, 1.035), (0.088, 1.01)], "brass", (CX, CY, 0), 48)

# telescope --------------------------------------------------------------------------------------------
TX, TY, TZ = -2.0, 3.3, 1.42
for a in (90, 210, 330):
    a = math.radians(a + 14)
    e = Vector((TX + 0.46 * math.cos(a), TY + 0.46 * math.sin(a), 0.0))
    s = Vector((TX + 0.05 * math.cos(a), TY + 0.05 * math.sin(a), TZ - 0.12))
    tube("tleg", [s, s.lerp(e, 0.6), e], [0.022, 0.02, 0.013], "walnut", 10)
    tube("tfoot", [s.lerp(e, 0.93), e], [0.019, 0.017], "brass", 10)
lathe("thead", [(0, -0.16), (0.05, -0.15), (0.065, -0.12), (0.065, -0.1), (0.025, -0.08), (0.022, -0.02), (0, -0.02)], "brass", (TX, TY, TZ), 28)
lathe("tring", [(0.17, 0), (0.185, 0), (0.185, 0.012), (0.17, 0.012)], "brass", (TX, TY, 0.62), 36)
aim = Matrix.Translation((TX, TY, TZ + 0.03)) @ Matrix.Rotation(math.radians(-14), 4, "Z") @ Matrix.Rotation(math.radians(-(90 - 14)), 4, "X")
lathe("ttube", [(0, -0.5), (0.02, -0.5), (0.026, -0.49), (0.02, -0.46), (0.02, -0.4), (0.034, -0.395), (0.034, -0.18), (0.05, -0.175), (0.05, 0.16), (0.056, 0.165), (0.056, 0.5)], "brass", segs=36).data.transform(aim)
lathe("tleather", [(0.0505, -0.15), (0.053, -0.145), (0.053, 0.13), (0.0505, 0.135)], "velvet", segs=36).data.transform(aim)
lathe("thood", [(0.056, 0.5), (0.068, 0.5), (0.068, 0.66), (0.06, 0.66), (0.06, 0.52), (0, 0.52)], "bronze", segs=36).data.transform(aim)

# reading chair, side table, rug ---------------------------------------------------------------------------
AX, AY, AR = 2.55, -2.95, math.radians(-52)
def R(o):
    o.data.transform(Matrix.Translation((AX, AY, 0)) @ Matrix.Rotation(AR, 4, "Z"))
    return o
def tub(u, v):
    a = math.radians(-128 + 256 * u)
    h = 0.40 + 0.40 * (0.5 + 0.5 * math.cos(a * 0.9)) ** 1.1
    prof = [(0.33, 0.12), (0.45, 0.12), (0.49, 0.18), (0.51, 0.5), (0.53, 0.93), (0.50, 1.0), (0.45, 1.02), (0.39, 0.98), (0.37, 0.9), (0.35, 0.5), (0.33, 0.12)]
    k = v * 10; i = min(9, int(k)); t = k - i
    r = prof[i][0] * (1 - t) + prof[i + 1][0] * t
    z = prof[i][1] * (1 - t) + prof[i + 1][1] * t
    z = 0.1 + (z - 0.12) / 0.9 * h
    # channel tufting on the inside face
    if 7 <= k < 10: r -= 0.018 * (1 - abs(math.sin(a * 5)) ** 0.5) * -1
    return Vector((r * math.cos(a), r * math.sin(a), z))
t = grid("tub", 121, 41, tub, "velvet")
m = t.modifiers.new("e", "EDGE_SPLIT"); t.modifiers.clear()
bm = bmesh.new(); bm.from_mesh(t.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(t.data); bm.free()
R(sharp(t, 50))
R(lathe("cush", [(0, 0.2), (0.33, 0.2), (0.36, 0.24), (0.365, 0.33), (0.34, 0.395), (0.26, 0.42), (0, 0.43)], "velvet", segs=48))
R(lathe("chbase", [(0, 0), (0.34, 0), (0.34, 0.1), (0, 0.1)], "walnut", segs=48))
p5 = pillow("pillow5", 0.42, 0.42, "throw", 7, 9); p5.location.z = 40; simulate([p5], 40); apply_mods(p5); subdiv(p5, 1)
p5.data.transform(Matrix.Rotation(math.radians(66), 4, "Y") @ Matrix.Rotation(0.12, 4, "Z")); R(move(p5, (-0.02, 0, 0))); move(p5, (0, 0, 0))
p5.data.transform(Matrix.Translation(Matrix.Rotation(AR, 3, "Z") @ Vector((0.21, 0.02, 0.61))))
sx, sy = AX + 0.55, AY + 0.75
lathe("stable", [(0, 0), (0.16, 0), (0.165, 0.015), (0.04, 0.035), (0.018, 0.06), (0.018, 0.47), (0.05, 0.49), (0.22, 0.5), (0.225, 0.51), (0.22, 0.522), (0, 0.522)], "brass", (sx, sy, 0), 48)
lathe("coupe", [(0, 0.0), (0.035, 0.0), (0.036, 0.004), (0.005, 0.01), (0.005, 0.09), (0.03, 0.11), (0.05, 0.14), (0.052, 0.14), (0.034, 0.107), (0, 0.098)], "cream", (sx - 0.05, sy + 0.06, 0.522), 32)
for i, m in enumerate(["tile", "cream"]):
    move(box("bk", 0, 0, 0, 0.2, 0.14, 0.025, m, 0.003, 2), (sx + 0.04, sy - 0.07, 0.535 + i * 0.026), (0, 0, 0.4 + i * 0.5))
def rug(u, v):
    a = u * 2 * math.pi
    r = 1.28 * min(1, v * 1.02) + 0.004 * math.sin(a * 40) * v
    z = 0.022 if v < 0.97 else 0.012 if v < 1 else 0.0
    return Vector((AX - 0.15 + r * math.cos(a), AY + 0.15 + r * math.sin(a), z))
o = grid("rug", 128, 34, rug, "rug", wrap_u=True); recalc(o)
if sum(p.normal.z for p in o.data.polygons) < 0: o.data.flip_normals()

# door, umbrella stand, boots, pictures -----------------------------------------------------------------------
DYY = -HY - 0.25
door = prism("door", arch(0, 0.58, 1.75, 0.58), "y", DYY - 0.02, DYY + 0.05); door["group"] = "furn"; door.data.materials.append(material("walnut")); bevel(door, 0.012, 2); sharp(door)
for i in range(9):
    x = -0.48 + i * 0.12
    top = 1.75 + 0.58 * math.sqrt(max(0, 1 - (x / 0.58) ** 2)) - 0.09
    box("slat", x, DYY + 0.055, 0.06 + top / 2 - 0.03, 0.095, 0.02, top - 0.06, "walnut", 0.009, 3)
R2 = lambda o, x, z, y=DYY + 0.065: (o.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(-math.pi / 2, 4, "X")), o)[1]
R2(lathe("porthole", [(0.13, 0), (0.19, 0), (0.195, 0.02), (0.18, 0.035), (0.145, 0.035), (0.13, 0.02)], "brass", segs=40), 0, 1.62)
R2(lathe("portglass", [(0, 0.012), (0.135, 0.012)], "glow", segs=40, group="glow"), 0, 1.62)
R2(lathe("dknob", [(0, 0.085), (0.025, 0.08), (0.034, 0.06), (0.025, 0.04), (0.012, 0.03), (0.012, 0.01), (0.04, 0.008), (0.042, 0)], "brass", segs=28), 0.42, 1.02)
# wardrobe hooks and yellow boots: somebody insisted on being ready for rain
ux, uy = 1.25, -4.62
lathe("ustand", [(0, 0.02), (0.13, 0.02), (0.15, 0.55), (0.158, 0.56), (0.165, 0.55), (0.145, 0), (0, 0)], "brass", (ux, uy, 0), 36)
def umb(u, v):
    a = u * 2 * math.pi
    z = v
    r = (0.012 + 0.05 * math.sin(min(1, z * 1.1) * math.pi) ** 0.7) * (1 + 0.22 * math.cos(a * 8 + z * 2.4)) if v < 1 else 0.01
    return Vector((r * math.cos(a), r * math.sin(a), 0.1 + z * 0.62))
um = sharp(recalc(grid("umbrella", 64, 24, umb, "tile", wrap_u=True)), 80)
hk = tube("uhandle", smooth_path([(0, 0, 0.7), (0, 0, 0.95), (0.01, 0, 1.0), (0.04, 0, 1.04), (0.08, 0, 1.03), (0.1, 0, 0.99), (0.1, 0, 0.95)]), 0.011, "walnut", 10)
for q in (um, hk): move(q, (ux + 0.03, uy, 0), (0.09, -0.1, 0.6))
def boot(x, y, yaw):
    # lofted sections: toe -> heel -> shaft
    secs = []
    path = [((0.20, 0.035), 0.03, 0.028), ((0.185, 0.045), 0.05, 0.045), ((0.14, 0.055), 0.058, 0.055), ((0.07, 0.07), 0.055, 0.075), ((0.02, 0.105), 0.055, 0.09), ((0.0, 0.17), 0.058, 0.075), ((-0.005, 0.24), 0.062, 0.07), ((-0.005, 0.34), 0.068, 0.076)]
    dirs = [(1, 0), (1, 0), (1, 0), (0.9, 0.35), (0.55, 0.8), (0.1, 1), (0, 1), (0, 1)]
    v, f, n = [], [], 24
    for (px, pz), w, h in path:
        i = len(secs); d = Vector((dirs[i][0], 0, dirs[i][1])).normalized(); up = Vector((-d.z, 0, d.x))
        secs.append(1)
        for k in range(n):
            a = 2 * math.pi * k / n
            q = Vector((px, 0, pz)) + Vector((0, 1, 0)) * w * math.cos(a) + up * h * math.sin(a)
            q.z = max(0.018, q.z)
            v.append(q)
    for i in range(len(path) - 1):
        for k in range(n): f.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    f.append(tuple(range(n)))
    b = recalc(obj("boot", v, f, "boot")); subdiv(b, 1); sharp(b, 60)
    m = b.modifiers.new("t", "SOLIDIFY"); m.thickness = 0.006; apply_mods(b)
    s = box("sole", 0.085, 0, 0.012, 0.25, 0.095, 0.024, "ink", 0.012, 3)
    r = lathe("bootrim", [(0.066, 0.33), (0.075, 0.33), (0.075, 0.35), (0.066, 0.35)], "cream", segs=28)
    for q in (b, s, r): move(q, (x, y, 0), (0, 0, yaw))
boot(1.72, -4.5, math.radians(100)); boot(1.9, -4.52, math.radians(78))
for x, z, w, h, name in [(-2.45, 1.95, 1.5, 1.05, "chart"), (2.75, 1.95, 0.78, 1.05, "plan")]:
    y = -HY + 0.03
    for a, b, c, d in [(x, z + h / 2, w + 0.06, 0.05), (x, z - h / 2, w + 0.06, 0.05), (x - w / 2, z, 0.05, h), (x + w / 2, z, 0.05, h)]:
        box("fr", a, y, b, c, 0.05, d, "walnut", 0.008, 2)
    o = obj("art", [(x - w / 2, y + 0.004, z - h / 2), (x + w / 2, y + 0.004, z - h / 2), (x + w / 2, y + 0.004, z + h / 2), (x - w / 2, y + 0.004, z + h / 2)], [(1, 0, 3, 2)], "art_" + name)
# credenza
box("cred", -2.45, -4.66, 0.42, 1.9, 0.46, 0.6, "walnut", 0.03, 4)
for i in range(18):
    x = -2.45 - 0.86 + i * 1.72 / 17
    lathe("cr", [(0.034, 0.17), (0.034, 0.67)], "walnut", (x, -4.445, 0), 14)
for x in (-3.2, -1.7):
    for y in (-4.8, -4.52): tube("cleg", [(x, y, 0.14), (x, y, 0)], [0.022, 0.014], "brass", 10)
# vase with a dried sea fan
vx, vy = -2.95, -4.66
lathe("vase", [(0, 0), (0.06, 0), (0.1, 0.05), (0.115, 0.12), (0.09, 0.2), (0.04, 0.25), (0.035, 0.29), (0.05, 0.32), (0.044, 0.32), (0.028, 0.29), (0, 0.27)], "cream", (vx, vy, 0.72), 40)
def branch(p, d, r, n):
    if n == 0 or r < 0.0018: return
    q = p + d * random.uniform(0.05, 0.085)
    tube("fan", [p, q], [r, r * 0.86], "shellpink", 6, caps=n == 1)
    kids = 2 if n > 2 and random.random() < 0.72 else 1
    for k in range(kids):
        a = (0.42 if k else -0.42) * random.uniform(0.6, 1.2) if kids == 2 else random.uniform(-0.2, 0.2)
        branch(q, (Matrix.Rotation(a, 3, "Y") @ d).normalized(), r * (0.8 if kids == 2 else 0.93), n - 1)
random.seed(12)
for a in (-0.35, 0.05, 0.4): branch(Vector((vx, vy, 0.98)), Matrix.Rotation(a, 3, "Y") @ Vector((0, 0, 1)), 0.008, 8)
# gramophone-ish radio
rb = box("radio", -1.95, -4.66, 0.86, 0.42, 0.2, 0.26, "cream", 0.05, 5)
R3 = lambda o, x, z: (o.data.transform(Matrix.Translation((x, -4.56, z)) @ Matrix.Rotation(-math.pi / 2, 4, "X")), o)[1]
R3(lathe("grille", [(0, 0.004), (0.085, 0.004), (0.09, 0.012), (0.096, 0.004), (0.096, 0)], "brass", segs=40), -2.03, 0.86)
for z in (0.8, 0.91): R3(lathe("rkn", [(0, 0.022), (0.02, 0.02), (0.024, 0)], "bronze", segs=20), -1.83, z)

# palms -----------------------------------------------------------------------------------------------------------
def palm(x, y, seed, n=11, H=1.5):
    random.seed(seed)
    lathe("pot", [(0, 0), (0.17, 0), (0.2, 0.03), (0.25, 0.38), (0.26, 0.42), (0.235, 0.42), (0.225, 0.36), (0, 0.36)], "pot", (x, y, 0), 40)
    for i in range(n):
        a = i * 2.4 + random.uniform(-0.3, 0.3)
        reach = random.uniform(0.35, 0.72); h = H * random.uniform(0.62, 1.05)
        base = Vector((x, y, 0.36)); d = Vector((math.cos(a), math.sin(a), 0))
        spine = [base + d * reach * t ** 1.7 + Vector((0, 0, h * (1.25 * t - 0.42 * t ** 3))) for t in np.linspace(0, 1, 16)]
        for p in spine:                       # keep leaves out of the walls
            p.x = max(-HX + 0.1, min(HX - 0.1, p.x)); p.y = max(-HY + 0.1, min(HY - 0.1, p.y))
        tube("stem", spine, list(np.linspace(0.011, 0.003, 16)), "leaf", 6)
        v, f = [], []
        side = d.cross(Vector((0, 0, 1)))
        for k in range(26):
            t = 0.3 + 0.7 * k / 25
            q = t * 15; j = min(14, int(q)); p = spine[j].lerp(spine[j + 1], q - j); tan = (spine[j + 1] - spine[j]).normalized()
            L = 0.34 * math.sin(math.pi * (0.12 + 0.86 * (k / 25))) ** 0.8
            for s in (-1, 1):
                out = (side * s + tan * 0.75).normalized()
                pts = [p, p + out * L * 0.5 + Vector((0, 0, 0.015)), p + out * L + Vector((0, 0, -0.35 * L))]
                wv = tan * 0.016
                b = len(v)
                v += [pts[0] - wv * 0.4, pts[0] + wv * 0.4, pts[1] - wv, pts[1] + wv, pts[2]]
                f += [(b, b + 1, b + 3, b + 2), (b + 2, b + 3, b + 4)]
        obj("leaf", v, f, "leaf", smooth=False)
palm(-3.45, 4.2, 3, 13, 1.75)
palm(3.5, -4.25, 8, 12, 1.6)

for o in list(bpy.data.objects):
    if o.get("group") == "tmp": bpy.data.objects.remove(o)
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects for p in o.data.polygons)
print("objects", len(bpy.data.objects), "tris", tris)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, "room.blend"))
