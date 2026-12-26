"""The village inside the glass.  village.py build | preview <n> | bake <A|B>"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

WORK = os.environ["ART_WORK"]
G = -4.5                      # street level seen from the suite
C, R = (0.0, 18.0, 8.0), 60.0  # the globe
POND = (-9.0, 27.0, 7.5)
TREE = (7.0, 25.0)
RIM = math.sqrt(R * R - (G - C[2]) ** 2) - 0.6


def ground(x, y):
    d = math.hypot(x - C[0], y - C[1])
    h = 0.35 * math.sin(x * 0.13 + 1) * math.sin(y * 0.11) + 0.12 * math.sin(x * 0.4 + y * 0.31)
    flat = min(1, max(0, (d - 14) / 26))
    h = h * (0.25 + 0.75 * flat) + 3.6 * max(0, (d - 34) / 25) ** 1.7  # banks up against the glass
    p = math.hypot(x - POND[0], (y - POND[1]) * 1.25)
    if p < POND[2] + 2.5: h = h * max(0, (p - POND[2]) / 2.5) - 0.18 * max(0, 1 - max(0, p - POND[2]) / 1.2)
    return G + h


def terrain():
    vs, fs = [(C[0], C[1], ground(C[0], C[1]))], []
    rings, seg = 70, 128
    for j in range(1, rings + 1):
        r = RIM * j / rings
        for i in range(seg):
            a = 2 * math.pi * i / seg
            x, y = C[0] + r * math.cos(a), C[1] + r * math.sin(a)
            vs.append((x, y, ground(x, y)))
    for i in range(seg):
        fs.append((0, 1 + i, 1 + (i + 1) % seg))
        for j in range(rings - 1):
            a, b = 1 + j * seg + i, 1 + j * seg + (i + 1) % seg
            fs.append((a, a + seg, b + seg, b))
    mesh("ground", vs, fs, angle=180)
    n = 48
    mesh("pond", [(POND[0], POND[1], G - 0.07)] + [(POND[0] + (POND[2] + .3) * math.cos(a), POND[1] + (POND[2] + .3) * math.sin(a) / 1.25, G - 0.07) for a in np.linspace(0, 2 * math.pi, n + 1)[:-1]],
         [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)])


WALLS = ["wallred", "wallbrown", "wallcream", "wallgreen", "wallblue"]
glow = []


def house(x, y, rot, w=4.2, d=5.0, h=3.0, wall=None, floors=2, church=False):
    z = min(ground(x + a, y + b) for a in (-2, 0, 2) for b in (-2, 0, 2))
    wall = wall or WALLS[RNG.integers(5)]
    pitch = RNG.uniform(0.85, 1.15); rh = w / 2 * pitch
    M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, "Z")
    n0 = len(kit_parts())
    prism(wall, [(-w / 2, -0.6), (w / 2, -0.6), (w / 2, h), (0, h + rh), (-w / 2, h)], -d / 2, d / 2)
    L = math.hypot(w / 2, rh) + 0.45; an = math.atan2(rh, w / 2)
    for s in (-1, 1):
        cx = s * (w / 4 + 0.12); cz = h + rh / 2 - 0.10
        nx, nz = s * math.sin(an), math.cos(an)
        box("timber", (cx + nx * 0.05, 0, cz + nz * 0.05), (L, d + 0.7, 0.10), (0, s * an, 0), bevel=0)
        box("roofsnow", (cx + nx * 0.22, 0, cz + nz * 0.22), (L + 0.1, d + 0.85, 0.26), (0, s * an, 0), bevel=0.11, seg=3)
        for yy in (-d / 2, d / 2): box("timber", (s * (w / 2 - 0.03), yy, h / 2 - 0.2), (0.14, 0.14, h + 0.5), bevel=0)
    cy = RNG.uniform(-0.3, 0.3) * d; cxx = RNG.choice([-1, 1]) * w * 0.22
    ct = h + rh + 0.35
    if not church:
        box("stone", (cxx, cy, ct - 0.7), (0.55, 0.55, 1.6), bevel=0.02, grain=None); box("roofsnow", (cxx, cy, ct + 0.15), (0.66, 0.66, 0.16), bevel=0.06)
    # windows and doors on every side
    def win(px, py, pz, ax, ww=0.62, wh=0.86):
        lit = RNG.random() < 0.80
        s = (0.05, ww, wh) if ax else (ww, 0.05, wh)
        box("window" if lit else "black", (px, py, pz), s, bevel=0)
        t = 0.09
        for e in (-1, 1):
            box("trim", (px, py + e * (ww / 2 + .03), pz) if ax else (px + e * (ww / 2 + .03), py, pz), (0.10, t, wh + .16) if ax else (t, 0.10, wh + .16), bevel=0)
            box("trim", (px, py, pz + e * (wh / 2 + .03)), (0.11, ww + .1, t) if ax else (ww + .1, 0.11, t), bevel=0)
        box("trim", (px, py, pz), (0.07, 0.045, wh) if ax else (0.045, 0.07, wh), bevel=0); box("trim", (px, py, pz), (0.07, ww, 0.045) if ax else (ww, 0.07, 0.045), bevel=0)
        box("roofsnow", (px, py, pz - wh / 2 - 0.05), (0.26, ww + .2, .07) if ax else (ww + .2, 0.26, .07), bevel=0.02)
        if lit and RNG.random() < 0.55:
            o = 0.5 * (np.sign(px) if ax else np.sign(py)); p = M @ Vector((px + (o if ax else 0), py + (0 if ax else o), pz)); glow.append((p, 5.0))
    for fl in range(floors):
        pz = 1.15 + fl * 1.45
        if pz + 0.4 > h + (0.5 if fl else 0): continue
        for s in (-1, 1):
            for px in ((-w * .27, w * .27) if fl or s > 0 else (-w * .30, w * .30)): win(px, s * d / 2, pz, False)
            for py in np.linspace(-d * .3, d * .3, 3 if d > 4.6 else 2): win(s * w / 2, py, pz, True)
    for s in (-1, 1): win(0, s * d / 2, h + rh * 0.36, False, 0.5, 0.6)
    box("timber", (0, -d / 2 - 0.02, 0.85), (0.80, 0.10, 1.75), bevel=0.02); box("lampglow", (0.62, -d / 2 - 0.12, 1.75), (0.12, 0.12, 0.18), bevel=0); glow.append((M @ Vector((0.62, -d / 2 - 0.45, 1.7)), 6))
    box("roofsnow", (0, -d / 2 - 0.25, 1.92), (1.2, 0.6, 0.12), bevel=0.05)
    for o in kit_parts()[n0:]: o.data.transform(M)


def kit_parts():
    import kit
    return kit._parts


def church(x, y, rot):
    house(x, y, rot, 6.0, 9.5, 4.4, "wallcream", 2, church=True)
    z = ground(x, y); q = Matrix.Rotation(rot, 3, "Z") @ Vector((0, -5.6, 0)); tx, ty = x + q.x, y + q.y
    r = (0, 0, rot)
    box("wallcream", (tx, ty, z + 4.6), (2.7, 2.7, 10.0), r, bevel=0.05, grain=None)
    for e in (3.2, 6.6, 9.5): box("trim", (tx, ty, z + e), (2.9, 2.9, 0.16), r, bevel=0.03)
    cyl("roofsnow", (tx, ty, z + 12.2), 2.15, 5.4, 0.02, seg=4, rot=(0, 0, rot + math.pi / 4)); cyl("gold", (tx, ty, z + 15.4), 0.04, 1.4, seg=8); box("gold", (tx, ty, z + 15.6), (0.6, 0.08, 0.08), r)
    for a in range(4):
        d = Matrix.Rotation(rot + a * math.pi / 2, 3, "Z") @ Vector((0, -1.36, 0))
        box("window", (tx + d.x, ty + d.y, z + 8.1), (0.75, 0.08, 1.6), (0, 0, rot + a * math.pi / 2), bevel=0)
        glow.append((Vector((tx + d.x * 1.5, ty + d.y * 1.5, z + 8)), 8))
    box("window", (tx + (q.x / 5.6) * 1.37, ty + (q.y / 5.6) * 1.37, z + 5.0), (0.9, 0.08, 1.2), r, bevel=0)


def pine(x, y, h, z=None):
    z = ground(x, y) if z is None else z
    cyl("timber", (x, y, z + h * .06), h * .035, h * .2, seg=7, grain="z")
    n = 4 if h > 3 else 3
    for i in range(n):
        t = i / n; r = h * 0.27 * (1 - t * 0.72); zc = z + h * (0.12 + 0.70 * t); hh = h * (0.42 - 0.07 * t); seg = 11
        # skirts with a ragged, drooping hem; snow lies on top of each
        for m, k, dz in (("pine", 1.0, 0), ("roofsnow", 0.80, h * 0.022)):
            vs = [(x, y, zc + hh + dz)]
            for a in range(seg * 2):
                q = a * math.pi / seg + i; rr = r * k * (1.0 if a % 2 == 0 else (0.80 if m == "pine" else 0.66)) * RNG.uniform(0.92, 1.08)
                vs.append((x + rr * math.cos(q), y + rr * math.sin(q), zc + dz + (hh * (1 - k)) * 1.0 - (0.04 * h if a % 2 == 0 else 0)))
            fs = [(0, 1 + a, 1 + (a + 1) % (2 * seg)) for a in range(2 * seg)]
            if m == "pine": fs.append(tuple(range(2 * seg, 0, -1)))
            mesh(m, vs, fs, angle=35)


def streetlamp(x, y):
    z = ground(x, y)
    cyl("iron", (x, y, z + 1.35), 0.045, 2.7, 0.03, seg=8); cyl("iron", (x, y, z + 0.12), 0.10, 0.3, 0.06, seg=8); sphere("lampglow", (x, y, z + 2.85), 0.17, 12, 8)
    cyl("roofsnow", (x, y, z + 3.05), 0.20, 0.12, 0.05, seg=10); glow.append((Vector((x, y - 0.0, z + 2.55)), 26))


def person(x, y, a, c, z=None, hold=None):
    z = ground(x, y) if z is None else z
    lathe(c, (x, y, z), [(0, 0.02), (0.15, 0.02), (0.20, 0.10), (0.15, 0.55), (0.10, 0.72), (0, 0.74)], 12)
    sphere("skin", (x, y, z + 0.86), 0.12, 12, 8)
    k = ["redpaint", "ochre", "bluepaint", "creamballoon"][RNG.integers(4)]
    cyl(k, (x, y, z + 1.00), 0.118, 0.13, 0.05, seg=12); sphere("creamballoon", (x, y, z + 1.08), 0.04, 8, 6)
    tube(k, [(x + 0.11 * math.cos(q), y + 0.11 * math.sin(q), z + 0.73) for q in np.linspace(0, 6.28, 11)[:-1]], 0.035, 6, True)
    for s in (-1, 1):
        q = a + s * 1.2; up = 0.35 if hold else 0.0
        tube(c, [(x + 0.12 * math.cos(q), y + 0.12 * math.sin(q), z + 0.62), (x + 0.26 * math.cos(q - s * .4), y + 0.26 * math.sin(q - s * .4), z + 0.45 + up)], 0.04, 6)


def village():
    terrain()
    # houses around the square and up the slopes; the view of the mountain stays open
    H = [(-20, 17, 1.35), (-22, 25, 1.2), (-19, 34.5, 0.75), (-11.5, 38, 0.2), (-3.5, 40, -0.1), (4.5, 38.5, 0.0), (12.5, 35.5, -0.55), (18.5, 29.5, -1.1), (21, 21.5, -1.45), (20.5, 13, -1.6),
         (-31, 28, 1.1), (-28, 39, .7), (28, 36, -.8), (31, 25, -1.2), (20, 44.5, -.35), (9, 48, -.1), (-6, 50.5, .15), (-34, 17, 1.4), (34, 13, -1.6), (28, 48, -.5), (1, 59, 0)]
    for i, (x, y, r) in enumerate(H):
        k = RNG.uniform(0.92, 1.18); house(x, y, r + RNG.normal(0, .05), 4.3 * k, 5.2 * k, RNG.choice([2.6, 3.4]), WALLS[(i * 3 + i // 5) % 5])
    church(-18.5, 49, 0.35)
    n = 0
    while n < 150:
        a, r = RNG.uniform(0, 2 * math.pi), RIM * math.sqrt(RNG.uniform(0.10, 0.97)); x, y = C[0] + r * math.cos(a), C[1] + r * math.sin(a)
        if y < 9 and abs(x) < 9: continue
        if any(math.hypot(x - hx, y - hy) < 5.2 for hx, hy, _ in H) or math.hypot(x + 18.5, y - 47) < 9: continue
        if math.hypot(x - POND[0], y - POND[1]) < 10 or math.hypot(x - TREE[0], y - TREE[1]) < 8 or (abs(x) < 6 and y < 36) or (abs(x) < 15 and 8 < y < 33): continue
        pine(x, y, RNG.uniform(2.6, 6.2)); n += 1
    # the great tree on the square
    pine(TREE[0], TREE[1], 9.0); z = ground(*TREE)
    for i in range(110):
        t = i / 110; a = i * 1.18; r = 2.35 * (1 - t) + 0.12; sphere("treelight", (TREE[0] + r * math.cos(a), TREE[1] + r * math.sin(a), z + 1.3 + t * 7.6), 0.075, 7, 5)
    sphere("lampglow", (TREE[0], TREE[1], z + 9.4), 0.30, 10, 8)
    for i in range(12): a = i * 2.4; t = i / 12; glow.append((Vector((TREE[0] + (3.0 * (1 - t) + .3) * math.cos(a), TREE[1] + (3.0 * (1 - t) + .3) * math.sin(a), z + 1.0 + t * 7)), 14))
    for x, y in ((-3.2, 9.5), (3.4, 12.5), (-3.0, 17.5), (2.0, 21), (12.5, 22), (12, 29.5), (0.6, 31), (-16.5, 21.5), (-17, 31), (-6, 34.5), (15, 15), (-13, 14.5), (23, 32), (-25, 33)): streetlamp(x, y)
    coats = ["redpaint", "bluepaint", "greenpaint", "ochre", "rust", "velvet"]
    for i in range(22):
        a = i * 6.28 / 22 + RNG.normal(0, .08); r = RNG.uniform(4.0, 5.6); person(TREE[0] + r * math.cos(a), TREE[1] + r * math.sin(a), a + math.pi, coats[i % 6], hold=i % 3 == 0)
    for i, (x, y) in enumerate(((-1.6, 14), (-1.0, 14.3), (1.2, 18.5), (-2.4, 25.2), (3.0, 9.8))): person(x, y, i, coats[(i * 2) % 6])
    # market stalls
    for x, y, r, m in ((11.8, 19.0, -0.7, "redpaint"), (14.6, 24.8, -1.4, "greenpaint"), (3.2, 32.8, 0.1, "redpaint")):
        z = ground(x, y); q = Matrix.Rotation(r, 3, "Z"); at = lambda a, b, c: Vector((x, y, z)) + q @ Vector((a, b, c))
        box("timber", at(0, 0, 0.45), (2.2, 0.9, 0.9), (0, 0, r)); [cyl("timber", at(a, b, 1.1), 0.05, 2.2, seg=6) for a in (-1, 1) for b in (-.45, .6)]
        for i in range(6): box(m if i % 2 else "creamballoon", at(-1.0 + i * 0.4, -0.05, 2.25), (0.4, 1.7, 0.06), (0.25, 0, r), bevel=0)
        box("roofsnow", at(0, 0.05, 2.34), (2.3, 1.4, 0.12), (0.25, 0, r), bevel=0.05); sphere("lampglow", at(0, -0.3, 1.85), 0.09, 8, 6); glow.append((at(0, -0.55, 1.7), 14))
        for i in range(7): sphere(["gold", "red", "creamballoon"][i % 3], at(-0.8 + i * 0.27, -0.2, 0.98), 0.10, 8, 6)
    # a snowman, and skaters who circle the pond for ever
    x, y = -1.8, 11.2; z = ground(x, y)
    for r, h in ((0.42, 0.34), (0.30, 0.92), (0.21, 1.34)): sphere("snow", (x, y, z + h), r, 16, 12)
    cyl("black", (x, y, z + 1.52), 0.24, 0.03, seg=16); cyl("black", (x, y, z + 1.68), 0.15, 0.3, seg=16); cyl("ochre", (x + 0.02, y - 0.28, z + 1.34), 0.004, 0.2, 0.03, seg=8, rot=(-math.pi / 2, 0, 0))
    for sx in (-1, 1): sphere("black", (x + sx * .07, y - .19, z + 1.41), .025, 8, 6); tube("timber", [(x + sx * .25, y, z + 1.0), (x + sx * .62, y - .05, z + 1.28)], .018, 5)
    for g, rr, k in (("skaters_a", 5.6, 3), ("skaters_b", 3.4, 2)):
        with group(g, pivot=(POND[0], POND[1], G - 0.07)):
            for i in range(k):
                for j in (0, 1) if i == 0 else (0,):
                    a = i * 6.28 / k + j * 0.12 + (0.7 if k == 2 else 0); person(POND[0] + rr * math.cos(a), POND[1] + rr * math.sin(a) * 0.86, a, coats[(i * 2 + j) % 6], z=G - 0.07, hold=True)
    # footpaths of trodden snow: a trail of small dents reads well from above
    # the hotel below the suite
    box("siding", (0, 0, -2.6), (7.7, 6.4, 4.4), bevel=0, grain="x"); box("stone", (0, 0, -4.4), (7.9, 6.6, 0.9), bevel=0.03, grain=None)
    for x in (-2.4, -0.8, 0.8, 2.4): box("window", (x, 3.22, -2.2), (0.8, 0.05, 1.3), bevel=0); [box("trim", (x + a, 3.24, -2.2), (0.08, 0.08, 1.45), bevel=0) for a in (-.44, 0, .44)]; [box("trim", (x, 3.24, -2.2 + a), (0.95, 0.08, 0.08), bevel=0) for a in (-.69, .1, .69)]; glow.append((Vector((x, 3.75, -2.3)), 7))
    for s in (-1, 1): L = 4.7 / math.cos(0.4522); box("roofsnow", (s * 2.1, -0.2, 2.5 + (3.5 - 2.1) * 1.7 / 3.5 + 0.35), (L, 6.7, 0.24), (0, s * 0.4522, 0), bevel=0.08)
    for s in (-1, 1): box("siding", (s * 3.75, 0, 1.0), (0.16, 6.3, 3.2), bevel=0, grain="y")
    cyl("timber", (-2.9, 4.8, -2.4), 0.10, 4.4, seg=8); cyl("timber", (3.0, 4.8, -2.4), 0.10, 4.4, seg=8)


def build():
    start(); village()
    objs = join_all()
    unwrap(objs, margin=0.0012, boost={"static_ground": 1.1, "static_pine": 0.5, "static_stone": 0.6})
    export("village", objs); write_materials()
    for m in ("window", "lampglow", "treelight"):
        o = bpy.data.objects.get(f"static_{m}")
        if o: o.visible_shadow = o.visible_diffuse = False
    d = Vector((-34, 176, 52)).normalized()
    light("SUN", (0, 0, 0), (0.62, 0.76, 1.0), 1.1, 0.03, "A", rot=(Vector((-0.55, 0.45, 0.62))).to_track_quat("Z", "Y").to_euler())
    for p, w in glow: light("POINT", p, (1.0, 0.56, 0.22), w, 0.10, "B")
    print(len(glow), "lamps")
    bpy.ops.wm.save_as_mainfile(filepath=f"{WORK}/village.blend")


cmd = sys.argv[1]
if cmd == "build": build()
else:
    bpy.ops.wm.open_mainfile(filepath=f"{WORK}/village.blend")
    if cmd == "bake":
        k = sys.argv[2]; set_lights({k}, (0.030, 0.050, 0.110) if k == "A" else (0, 0, 0))
        bake(f"village_{k}", int(sys.argv[3]), int(sys.argv[4]), {"A": 1.0, "B": 4.0}[k])
    else:
        set_lights({"A", "B"}, (0.03, 0.05, 0.11))
        for m in EMISSIVE:
            if m in bpy.data.materials:
                b = bpy.data.materials[m].node_tree.nodes["Principled BSDF"]; b.inputs["Emission Color"].default_value = b.inputs["Base Color"].default_value; b.inputs["Emission Strength"].default_value = EMISSIVE[m]
        V = {"0": ((0, 4.6, 1.6), (0, 40, -4)), "1": ((-1.5, 4.6, 1.7), (4, 20, -4))}
        preview(f"{WORK}/v{cmd}.png", *V[cmd], samples=32)
