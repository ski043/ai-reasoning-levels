"""Walls, floor, ceiling, windows, doors, curtains, balcony: everything that is fixed to the house."""
import math
import random

import numpy as np

from kit import *

X0, X1, Z0, Z1, H = -3.6, 3.6, -3.4, 3.4, 3.3
DADO, PICTURE = 0.95, 3.02
OUT = -3.7  # outside face of the window wall
CENTRE = (0, 1.5, 0)

BASEBOARD = rounded([(0, 0), (0.022, 0), (0.022, 0.13), (0.014, 0.15), (0.012, 0.17), (0, 0.175)], 0.01, 4)
DADO_RAIL = rounded([(0, -0.06), (0.012, -0.055), (0.018, -0.03), (0.034, -0.012), (0.036, 0.008), (0.03, 0.02), (0, 0.022)], 0.008, 4)
CROWN = rounded([(0, 0), (0.02, 0), (0.024, 0.03), (0.05, 0.05), (0.075, 0.1), (0.125, 0.16), (0.16, 0.18), (0.165, 0.22), (0.2, 0.235), (0.205, 0.28)], 0.03, 5)
PANEL = rounded([(0, 0), (0.0, 0.004), (0.008, 0.014), (0.018, 0.012), (0.026, 0.004), (0.034, 0.0)], 0.006, 4)
CASING = rounded([(-0.0, 0.0), (0.0, 0.022), (0.02, 0.026), (0.03, 0.018), (0.085, 0.022), (0.095, 0.034), (0.112, 0.034), (0.112, 0.0)], 0.006, 4)


def face_towards(obj, point):
    """Make an open sheet show its front to a point."""
    p = Vector(point)
    s = sum(f.area * (1 if f.normal.dot(p - f.center) > 0 else -1) for f in obj.data.polygons)
    if s < 0:
        obj.data.flip_normals()
    return obj


def wall(name, origin, udir, width, ys, mat_of, openings=(), towards=CENTRE, tile=0.6):
    """Flat wall with rectangular openings (u0, u1, y0, y1); mat_of(y) chooses the surface by height."""
    o, d = np.array(origin, float), np.array(udir, float)
    us = sorted({0.0, float(width), *[float(v) for op in openings for v in op[:2]]})
    ys = sorted({*ys, *[float(v) for op in openings for v in op[2:4]]})
    parts = {}
    for u0, u1 in zip(us, us[1:]):
        for y0, y1 in zip(ys, ys[1:]):
            cu, cy = (u0 + u1) / 2, (y0 + y1) / 2
            if any(a < cu < b and c < cy < e for a, b, c, e in openings):
                continue
            v, f, uv = parts.setdefault(mat_of(cy), ([], [], []))
            b = len(v)
            for u, y in ((u0, y0), (u1, y0), (u1, y1), (u0, y1)):
                v.append(o + d * u + np.array([0, y, 0]))
                uv.append((u, y))
            f.append((b, b + 1, b + 2, b + 3))
    for mat, (v, f, uv) in parts.items():
        face_towards(from_pydata(f"{name}_{mat}", v, f, mat, uv, smooth=False, atlas="A"), towards)


def rail(name, origin, udir, spans, y, profile, mat):
    """Straight mouldings on a wall, pointing into the room."""
    inward = np.array(CENTRE) - np.array(origin)
    inward[1] = 0
    d = np.array(udir, float)
    inward = inward - d * inward.dot(d)
    inward /= np.linalg.norm(inward)
    for i, (a, b) in enumerate(spans):
        o = np.array(origin, float) + np.array([0, y, 0])
        s = sweep(f"{name}_{i}", [(a, 0), (b, 0)], profile, mat, origin=o, ux=d, uy=inward, un=(0, 1, 0), atlas="A")
        face_towards(s, CENTRE)


def panels(name, origin, udir, spans, y0, y1, mat, target=0.62, inset=0.09):
    """Raised frames that divide the wainscot into fields."""
    d = np.array(udir, float)
    n = np.array(CENTRE) - np.array(origin)
    n[1] = 0
    n = n - d * n.dot(d)
    n /= np.linalg.norm(n)
    for a, b in spans:
        k = max(1, round((b - a) / target))
        w = (b - a) / k
        for i in range(k):
            c = np.array(origin, float) + d * (a + w * (i + 0.5)) + np.array([0, (y0 + y1) / 2, 0]) + n * 0.0005
            f = sweep(f"{name}_{i}", rect_path(w - inset, y1 - y0 - inset), PANEL, mat, origin=c, ux=d, uy=(0, 1, 0), un=n, closed=True, atlas="A")
            face_towards(f, CENTRE)


def casing(name, cx, cy, w, h, z, inward, mat, bottom=True, extra=0.0):
    """Frame around an opening in the window wall. inward: +1 room side, -1 street side."""
    if bottom:
        path, closed = rect_path(w, h), True
    else:
        path, closed = [(-w / 2, -h / 2), (-w / 2, h / 2), (w / 2, h / 2), (w / 2, -h / 2)], False
    prof = [(-o, t + extra) if bottom else (o, t + extra) for o, t in CASING]
    s = sweep(name, path, prof, mat, origin=(cx, cy, z), ux=(1, 0, 0), uy=(0, 1, 0), un=(0, 0, inward), closed=closed, atlas="A")
    face_towards(s, (cx, cy, z + inward * 3))


def reveal(name, x0, x1, y0, y1, mat, floor=True):
    """The four inner faces of an opening through the window wall."""
    a, b = Z0, OUT
    faces = {
        "l": [(x0, y0, a), (x0, y0, b), (x0, y1, b), (x0, y1, a)],
        "r": [(x1, y0, a), (x1, y0, b), (x1, y1, b), (x1, y1, a)],
        "t": [(x0, y1, a), (x1, y1, a), (x1, y1, b), (x0, y1, b)],
        "b": [(x0, y0, a), (x1, y0, a), (x1, y0, b), (x0, y0, b)],
    }
    for k, v in faces.items():
        if k == "b" and not floor:
            continue
        face_towards(from_pydata(f"{name}_{k}", v, [(0, 1, 2, 3)], mat, smooth=False, atlas="A"), ((x0 + x1) / 2, (y0 + y1) / 2, (a + b) / 2))


def sash(name, x0, x1, y0, y1, z, cols, rows, stile=0.05, depth=0.045, muntin=0.02, bottom=None, node=None, pivot=None):
    """Glazed frame with muntins; every pane has UVs 0..1 for the frost shader."""
    t = dict(atlas="A")
    if node:
        t = dict(atlas="A", node=node, pivot=pivot)
    bottom = bottom if bottom is not None else stile
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    box(name + "_l", (stile, y1 - y0, depth), (x0 + stile / 2, cy, z), "ivory", 0.004, **t)
    box(name + "_r", (stile, y1 - y0, depth), (x1 - stile / 2, cy, z), "ivory", 0.004, **t)
    box(name + "_t", (x1 - x0 - 2 * stile, stile, depth), (cx, y1 - stile / 2, z), "ivory", 0.004, **t)
    box(name + "_b", (x1 - x0 - 2 * stile, bottom, depth), (cx, y0 + bottom / 2, z), "ivory", 0.004, **t)
    gx0, gx1, gy0, gy1 = x0 + stile, x1 - stile, y0 + bottom, y1 - stile
    for c in range(1, cols):
        x = gx0 + (gx1 - gx0) * c / cols
        box(f"{name}_v{c}", (muntin, gy1 - gy0, depth * 0.7), (x, (gy0 + gy1) / 2, z), "ivory", 0.004, **t)
    for r in range(1, rows):
        y = gy0 + (gy1 - gy0) * r / rows
        box(f"{name}_h{r}", (gx1 - gx0, muntin, depth * 0.7), ((gx0 + gx1) / 2, y, z), "ivory", 0.004, **t)
    g = {k: v for k, v in t.items() if k != "atlas"}
    for c in range(cols):
        for r in range(rows):
            w, h = (gx1 - gx0) / cols, (gy1 - gy0) / rows
            quad(f"{name}_g{c}{r}", (gx0 + w * c, gy0 + h * r, z), (w, 0, 0), (0, h, 0), "glass", **g)


def curtain(name, x_in, x_out, seed, z=-3.27):
    """Tied-back velvet; x_out is the side of the wall."""
    r = random.Random(seed)
    phase = [r.uniform(0, 6.28) for _ in range(4)]
    top, tie = 2.97, 1.12

    def fn(u, v):
        y = top * (1 - v) + 0.015 * v
        full, waist, foot = abs(x_in - x_out), 0.23, 0.46
        if y > tie:
            k = ((y - tie) / (top - tie))
            width = waist + (full - waist) * (k**0.62)
        else:
            k = 1 - y / tie
            width = waist + (foot - waist) * math.sin(min(1, k * 1.5) * math.pi / 2)
        s = 1 if x_in > x_out else -1
        x = x_out + s * width * u
        k2 = smoothstep(0.0, 0.5, abs(y - tie))
        folds = math.sin(u * 7.5 * 2 * math.pi + phase[0] + 0.7 * math.sin(v * 3 + phase[1]))
        depth = (0.03 + 0.035 * k2) * folds + 0.012 * math.sin(u * 19 * math.pi + phase[2] + v * 4)
        depth += 0.02 * noise3(u * 3, v * 5, seed) - 0.02 * math.exp(-((y - tie) / 0.09) ** 2)
        puddle = 0.05 * smoothstep(0.12, 0.0, y)
        return (x + s * 0.006 * math.sin(v * 9 + u * 30), y, z + depth + puddle)

    c = surface(name, fn, 120, 40, "velvet_red", atlas="B")
    face_towards(c, (x_in, 1.5, 3))
    s = 1 if x_in > x_out else -1
    ring = [(x_out + s * (0.115 + 0.135 * math.cos(a)), tie + 0.012 * math.sin(a * 2), z + 0.075 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 40, endpoint=False)]
    tube(name + "_tie", ring, 0.013, "gold_cord", 8, closed=True, atlas="B")
    for i, ox in enumerate((0.0, 0.05)):
        lathe(f"{name}_tassel{i}", [(0, 0), (0.022, 0.0), (0.02, 0.07), (0.012, 0.1), (0.016, 0.115), (0.014, 0.135), (0.0, 0.15)], "gold_cord", 14, (x_out + s * (0.17 + ox), tie - 0.2 - ox * 0.6, z + 0.085), atlas="B")
        tube(f"{name}_tcord{i}", [(x_out + s * (0.17 + ox), tie - 0.055 - ox * 0.6, z + 0.085), (x_out + s * (0.17 + ox * 0.6), tie, z + 0.07)], 0.004, "gold_cord", 6, atlas="B")


def build_shell():
    # ---- floor: parquet laid diagonally
    v = [(X0, 0, Z0), (X1, 0, Z0), (X1, 0, Z1), (X0, 0, Z1)]
    c = math.sqrt(0.5)
    f = from_pydata("floor", v, [(0, 1, 2, 3)], "parquet", [((x + z) * c, (x - z) * c) for x, _, z in v], smooth=False, atlas="A")
    face_towards(f, CENTRE)
    box("threshold", (1.7, 0.03, 0.32), (0, 0.0, -3.555), "brass", 0.006)

    # ---- walls
    def mat_of(y):
        return "walnut_wall" if y < DADO else "wallpaper" if y < PICTURE else "cornice"

    ys = [0, DADO, PICTURE, H]
    wins = [(0.75, 2.05, 0.45, 2.75), (2.75, 4.45, 0, 2.75), (5.15, 6.45, 0.45, 2.75)]
    wall("window_wall", (X0, 0, Z0), (1, 0, 0), 7.2, ys, mat_of, wins)
    wall("back_wall", (X0, 0, Z1), (1, 0, 0), 7.2, ys, mat_of)
    wall("left_wall", (X0, 0, Z0), (0, 0, 1), 6.8, ys, mat_of)
    wall("right_wall", (X1, 0, Z0), (0, 0, 1), 6.8, ys, mat_of, [(5.15, 6.15, 0, 2.2)])
    face_towards(from_pydata("ceiling", [(X0, H, Z0), (X1, H, Z0), (X1, H, Z1), (X0, H, Z1)], [(0, 1, 2, 3)], "ceiling", smooth=False, atlas="A"), CENTRE)

    ring = [(X0, Z0), (X1, Z0), (X1, Z1), (X0, Z1)]
    face_towards(sweep("crown", ring, CROWN, "cornice", origin=(0, PICTURE, 0), closed=True, atlas="A"), CENTRE)
    for k, (w, h, y) in enumerate(((6.1, 5.7, 3.299), (5.86, 5.46, 3.299))):
        face_towards(sweep(f"ceiling_frame{k}", rect_path(w, h), [(0, 0), (0.0, 0.006), (0.012, 0.016), (0.03, 0.016), (0.042, 0.006), (0.042, 0)], "cornice", origin=(0, y, 0), un=(0, -1, 0), closed=True, atlas="A"), CENTRE)
    rose = [(0.0, 0.0), (0.07, 0.0), (0.09, 0.012), (0.12, 0.012), (0.16, 0.03), (0.2, 0.034), (0.23, 0.05), (0.33, 0.056), (0.36, 0.07), (0.4, 0.073), (0.43, 0.085)]
    lathe("ceiling_rose", [(r, H - 0.086 + h) for r, h in rose], "cornice", 64, (0, 0, -0.1), atlas="A")
    for k in range(16):
        a = 2 * math.pi * k / 16

        def petal(u, v, a=a):
            r = 0.22 + 0.12 * v
            w = (u - 0.5) * 0.105 * math.sin(math.pi * (0.12 + 0.88 * v * 0.94))
            h = 0.02 * math.sin(math.pi * v) * (1 - (2 * u - 1) ** 2) + 0.004
            return (math.cos(a) * r - math.sin(a) * w, H - 0.036 + 0.006 - h - 0.03 * (1 - v), -0.1 + math.sin(a) * r + math.cos(a) * w)

        face_towards(surface(f"rose_petal{k}", petal, 6, 8, "cornice", atlas="A"), (0, 0, 0))

    L, R, F, B = (X0, 0, Z0), (X1, 0, Z0), (X0, 0, Z0), (X0, 0, Z1)
    xd, zd = (1, 0, 0), (0, 0, 1)
    for nm, o, d, base, dado in (
        ("back", B, xd, [(0, 7.2)], [(0, 7.2)]),
        ("left", L, zd, [(0, 6.8)], [(0, 6.8)]),
        ("right", R, zd, [(0, 5.04), (6.26, 6.8)], [(0, 5.04), (6.26, 6.8)]),
        ("front", F, xd, [(0, 2.64), (4.56, 7.2)], [(0, 0.64), (2.16, 2.64), (4.56, 5.04), (6.56, 7.2)]),
    ):
        rail(nm + "_base", o, d, base, 0, BASEBOARD, "walnut")
        rail(nm + "_dado", o, d, dado, DADO, DADO_RAIL, "walnut")
        rail(nm + "_picture", o, d, [(0, 7.2 if d == xd else 6.8)], PICTURE - 0.03, [(0, 0), (0.012, 0.0), (0.018, 0.012), (0.012, 0.026), (0, 0.03)], "brass_paint")
    panels("p_back", B, xd, [(0.05, 7.15)], 0.19, 0.89, "walnut")
    panels("p_left", L, zd, [(0.05, 6.75)], 0.19, 0.89, "walnut")
    panels("p_right", R, zd, [(0.05, 5.0), (6.28, 6.75)], 0.19, 0.89, "walnut")
    panels("p_front", F, xd, [(0.05, 0.62), (2.18, 2.62), (4.58, 5.02), (6.58, 7.15)], 0.19, 0.89, "walnut")
    panels("p_sill", F, xd, [(0.66, 2.14), (5.06, 6.54)], 0.17, 0.44, "walnut", target=0.74)

    build_windows()
    build_entry_door()
    for s in (-1, 1):
        curtain(f"curtain{s}", s * 2.86, s * 3.52, 7 + s)

    # lambrequin with a scalloped, gold-trimmed edge
    def edge(x):
        k = (x + 3.5) / 7.0 * 10
        return 2.735 - 0.055 * abs(math.sin(k * math.pi)) ** 0.6

    def pelmet(u, v):
        x = -3.52 + 7.04 * u
        y = 3.0 * (1 - v) + edge(x) * v
        return (x, y, -3.215 + 0.012 * math.sin(u * 2 * math.pi * 40) * (0.4 + 0.6 * v) + 0.01 * noise3(u * 14, v * 2, 3))

    p = surface("pelmet", pelmet, 320, 5, "velvet_red", atlas="B")
    face_towards(p, CENTRE)
    tube("pelmet_trim", [(x, edge(x) + 0.004, -3.203 + 0.012 * math.sin((x + 3.52) / 7.04 * 2 * math.pi * 40)) for x in np.linspace(-3.52, 3.52, 280)], 0.0075, "gold_cord", 5, atlas="B")
    tube("curtain_rod", [(-3.56, 3.005, -3.2), (3.56, 3.005, -3.2)], 0.02, "brass", 14)
    build_balcony()


def build_windows():
    for s in (-1, 1):
        cx = s * 2.2
        x0, x1 = cx - 0.65, cx + 0.65
        reveal(f"w{s}", x0, x1, 0.45, 2.75, "ivory")
        casing(f"casing_in{s}", cx, 1.6, 1.3, 2.3, Z0, 1, "ivory")
        casing(f"casing_out{s}", cx, 1.6, 1.3, 2.3, OUT, -1, "stone")
        box(f"sill_in{s}", (1.62, 0.035, 0.19), (cx, 0.448, -3.335), "ivory", 0.01, atlas="A")
        box(f"sill_out{s}", (1.6, 0.06, 0.2), (cx, 0.42, -3.76), "stone", 0.012, atlas="A")
        z = -3.6
        box(f"wf_l{s}", (0.035, 2.3, 0.08), (x0 + 0.0175, 1.6, z), "ivory", 0.004, atlas="A")
        box(f"wf_r{s}", (0.035, 2.3, 0.08), (x1 - 0.0175, 1.6, z), "ivory", 0.004, atlas="A")
        box(f"wf_t{s}", (1.23, 0.035, 0.08), (cx, 2.7325, z), "ivory", 0.004, atlas="A")
        box(f"wf_b{s}", (1.23, 0.045, 0.09), (cx, 0.4725, z), "ivory", 0.004, atlas="A")
        sash(f"sash_l{s}", x0 + 0.035, cx, 0.495, 2.715, z + 0.01, 1, 4)
        sash(f"sash_r{s}", cx, x1 - 0.035, 0.495, 2.715, z + 0.01, 1, 4)
        box(f"astragal{s}", (0.03, 2.2, 0.02), (cx, 1.605, z + 0.04), "ivory", 0.006, atlas="A")
        lathe(f"handle{s}", [(0, 0), (0.018, 0), (0.018, 0.006), (0.008, 0.01), (0.008, 0.03), (0, 0.031)], "brass", 14, (cx, 1.35, z + 0.048), axis="z")
        tube(f"handle_lever{s}", [(cx, 1.355, z + 0.075), (cx, 1.3, z + 0.078), (cx, 1.24, z + 0.075)], 0.007, "brass", 8, taper=lambda t: 1.1 - 0.35 * t)
        # snow on the outer sill
        def drift(u, v, cx=cx, s=s):
            x = cx - 0.78 + 1.56 * u
            e = math.sin(math.pi * u) ** 0.4 * math.sin(math.pi * v) ** 0.5
            return (x, 0.452 + e * (0.06 + 0.02 * noise3(u * 5, v * 2, s)), -3.655 - 0.19 * v)

        face_towards(surface(f"sill_snow{s}", drift, 40, 10, "snow", atlas="A"), (cx, 5, -4))

    # French door
    reveal("door_reveal", -0.85, 0.85, 0, 2.75, "ivory", floor=False)
    casing("door_casing_in", 0, 1.375, 1.7, 2.75, Z0, 1, "ivory", bottom=False)
    casing("door_casing_out", 0, 1.375, 1.7, 2.75, OUT, -1, "stone", bottom=False)
    z = -3.6
    for s in (-1, 1):
        box(f"jamb{s}", (0.04, 2.75, 0.09), (s * 0.83, 1.375, z), "ivory", 0.004, atlas="A")
    box("lintel", (1.62, 0.04, 0.09), (0, 2.73, z), "ivory", 0.004, atlas="A")
    box("transom_bar", (1.62, 0.06, 0.1), (0, 2.26, z), "ivory", 0.006, atlas="A")
    sash("transom", -0.81, 0.81, 2.29, 2.71, z + 0.005, 4, 1, stile=0.035)
    for s in (-1, 1):
        name = "door_left" if s < 0 else "door_right"
        piv = (s * 0.808, 0.0, z - 0.02)
        a, b = sorted((s * 0.81, s * 0.003))
        t = dict(node=name, pivot=piv)
        sash(name, a, b, 0.018, 2.228, z + 0.005, 2, 4, stile=0.075, depth=0.045, bottom=0.42, node=name, pivot=piv)
        cx = (a + b) / 2
        for side in (1, -1):
            f = sweep(f"{name}_panel{side}", rect_path(0.6, 0.27), PANEL, "ivory", origin=(cx, 0.245, z + 0.005 + side * 0.0228), ux=(1, 0, 0), uy=(0, 1, 0), un=(0, 0, side), closed=True, atlas="A", **t)
            face_towards(f, (cx, 0.245, z + side * 3))
        hx = s * 0.04
        for side in (1, -1):
            zz = z + 0.005 + side * 0.0225
            box(f"{name}_plate{side}", (0.032, 0.2, 0.004), (hx, 1.04, zz), "brass", 0.0018, **t)
            tube(f"{name}_neck{side}", [(hx, 1.07, zz), (hx, 1.07, zz + side * 0.045)], 0.008, "brass", 10, **t)
            tube(f"{name}_lever{side}", [(hx, 1.07, zz + side * 0.045), (hx + s * 0.05, 1.074, zz + side * 0.048), (hx + s * 0.115, 1.066, zz + side * 0.04)], 0.0085, "brass", 10, taper=lambda t: 1.1 - 0.3 * t, **t)


def build_entry_door():
    """Walnut door to the corridor, right wall, z 1.75..2.75."""
    x, zc = X1, 2.25
    for zz in (1.75, 2.75):
        face_towards(from_pydata(f"entry_reveal{zz}", [(x, 0, zz), (x + 0.1, 0, zz), (x + 0.1, 2.2, zz), (x, 2.2, zz)], [(0, 1, 2, 3)], "walnut", smooth=False, atlas="A"), (x, 1, zc))
    face_towards(from_pydata("entry_reveal_top", [(x, 2.2, 1.75), (x + 0.1, 2.2, 1.75), (x + 0.1, 2.2, 2.75), (x, 2.2, 2.75)], [(0, 1, 2, 3)], "walnut", smooth=False, atlas="A"), (x, 1, zc))
    c = sweep("entry_casing", [(-0.5, -1.1), (-0.5, 1.1), (0.5, 1.1), (0.5, -1.1)], [(o, t) for o, t in CASING], "walnut", origin=(x, 1.1, zc), ux=(0, 0, 1), uy=(0, 1, 0), un=(-1, 0, 0), atlas="A")
    face_towards(c, CENTRE)
    # the corridor is dark, and the door shuts on a sill
    face_towards(from_pydata("entry_dark", [(x + 0.099, 0, 1.75), (x + 0.099, 0, 2.75), (x + 0.099, 2.2, 2.75), (x + 0.099, 2.2, 1.75)], [(0, 1, 2, 3)], "bakelite", smooth=False, atlas="A"), (x, 1, zc))
    box("entry_sill", (0.12, 0.014, 0.996), (x + 0.045, 0.004, zc), "walnut", 0.003, grain="z", atlas="A")
    box("entry_leaf", (0.045, 2.18, 0.98), (x + 0.045, 1.1, zc), "walnut", 0.003, grain="y", atlas="A")
    for y, h in ((0.45, 0.62), (1.45, 1.1)):
        for k in (-1, 1):
            f = sweep(f"entry_panel{y}{k}", rect_path(0.34, h), [(-o, t * 1.4) for o, t in PANEL], "walnut", origin=(x + 0.0225, y, zc + k * 0.215), ux=(0, 0, 1), uy=(0, 1, 0), un=(-1, 0, 0), closed=True, atlas="A")
            face_towards(f, CENTRE)
    hz = 1.84
    box("entry_plate", (0.006, 0.26, 0.05), (x + 0.02, 1.04, hz), "brass", 0.002)
    tube("entry_knob_neck", [(x + 0.02, 1.08, hz), (x - 0.045, 1.08, hz)], 0.009, "brass", 10)
    lathe("entry_knob", [(0, 0), (0.014, 0.0), (0.026, 0.012), (0.029, 0.026), (0.022, 0.041), (0, 0.047)], "brass", 24, (x - 0.082, 1.08, hz), axis="x")
    lathe("peephole", [(0.0, 0.0), (0.012, 0), (0.012, 0.006), (0.005, 0.008), (0, 0.006)], "brass", 16, (x + 0.016, 1.52, zc), axis="x")
    box("door_plan_frame", (0.03, 0.336, 0.256), (x + 0.01, 1.435, zc), "walnut", 0.004, atlas="B")
    quad("door_plan", (x - 0.0055, 1.28, zc - 0.115), (0, 0, 0.23), (0, 0.31, 0), "canvas_plan", atlas="B")
    # the hanger on the knob
    quad("door_hanger", (x - 0.03, 0.869, hz - 0.045), (0.004, 0, 0.09), (0.0, 0.235, 0), "canvas_hanger", atlas="B")


def build_balcony():
    a = dict(atlas="A")
    # ---- near part of the hotel front
    outside = (0, 1.5, -9)

    def mat_of(y):
        return "stucco"

    ops = [(1.75, 3.05, 0.45, 2.75), (3.75, 5.45, -0.02, 2.75), (6.15, 7.45, 0.45, 2.75)]
    wall("front", (-4.6, 0, OUT), (1, 0, 0), 9.2, [-0.35, 3.65], mat_of, ops, towards=outside)
    for k, y in enumerate((-0.35, 3.45)):
        box(f"string_course{k}", (9.3, 0.2, 0.12), (0, y + 0.1 - (0.1 if k == 0 else 0), OUT - 0.03), "stone", 0.02, **a)
    for s in (-1, 1):
        for k in range(8):
            w = 0.42 if k % 2 else 0.3
            box(f"quoin{s}{k}", (w, 0.42, 0.1), (s * (4.6 - w / 2 + 0.02), 0.02 + 0.45 * k, OUT - 0.02), "stone", 0.018, **a)
        # louvred shutters, folded open
        cx = s * 3.3
        for zz, hh, ww in ((0, 2.3, 0.62),):
            for q in (-1, 1):
                box(f"shutter_stile{s}{q}", (0.06, hh, 0.035), (cx + q * (ww / 2 - 0.03), 1.6, OUT - 0.035), "shutter", 0.004, **a)
            for y in (0.48, 1.6, 2.72):
                box(f"shutter_rail{s}{y}", (ww - 0.12, 0.07, 0.035), (cx, y, OUT - 0.035), "shutter", 0.004, **a)
            for k in range(34):
                y = 0.55 + k * 0.0645
                if abs(y - 1.6) < 0.05:
                    continue
                o = box(f"louvre{s}{k}", (ww - 0.12, 0.048, 0.008), (0, 0, 0), "shutter", 0, **a)
                move(o, cx, y, OUT - 0.035, rx=-0.6)
        # wall lanterns either side of the door
        lantern(f"wall_lantern{s}", s * 1.2, 1.98, OUT - 0.17, 0.85, bracket=True)

    # ---- slab, corbels, snow
    box("slab", (5.2, 0.22, 1.92), (0, -0.135, -4.65), "stone", 0.03, **a)
    for x in (-2.1, -0.7, 0.7, 2.1):
        def corbel(u, v, x=x):
            t = u
            zz = OUT - 1.3 * t
            y = -0.245 - 0.6 * (1 - t) ** 1.6 * v
            return (x, y, zz)
        for q in (-1, 1):
            c = surface(f"corbel{x}{q}", lambda u, v, q=q, x=x: (x + q * 0.09, corbel(u, v)[1], corbel(u, v)[2]), 16, 4, "stone", **a)
            face_towards(c, (x + q * 5, -0.4, -4.4))
        c = surface(f"corbel_b{x}", lambda u, v, x=x: (x - 0.09 + 0.18 * v, -0.245 - 0.6 * (1 - u) ** 1.6, OUT - 1.3 * u), 16, 2, "stone", **a)
        face_towards(c, (x, -5, -6))

    def snow(u, v):
        x, zz = -2.58 + 5.16 * u, OUT - 0.02 - 1.84 * v
        path = math.exp(-((x + 0.1 * math.sin(zz * 3)) / 0.55) ** 2) * smoothstep(-5.45, -4.7, zz)
        path = max(path, 0.85 * math.exp(-((zz + 4.95) / 0.42) ** 2) * smoothstep(2.5, 1.9, abs(x)))
        deep = 0.075 + 0.03 * noise3(x * 2.1, zz * 2.1, 1) + 0.012 * noise3(x * 9, zz * 9, 2)
        wallside = 0.10 * math.exp(-(zz + 3.72) ** 2 / 0.02) * smoothstep(0.7, 1.1, abs(x)) + 0.12 * smoothstep(2.25, 2.58, abs(x))
        y = (deep + wallside) * (1 - 0.86 * path) + 0.006 * noise3(x * 16, zz * 16, 5) * (1 + path)
        e = min(u, 1 - u) * 5.16
        f = min(v * 1.84, (1 - v) * 1.84)
        return (x, -0.024 + max(0.003, y) * smoothstep(0, 0.05, min(e, f) + 0.004), zz)

    face_towards(surface("balcony_snow", snow, 130, 56, "snow", **a), (0, 9, -4.6))
    build_railing()


def build_railing():
    """Wrought iron with scrolls, a brass-capped post at each corner and a cushion of snow on the rail."""
    x1, z0, z1 = 2.52, -5.52, -3.72
    top = 1.05
    front = [(-x1, z0), (x1, z0)]
    sides = [[(-x1, z1), (-x1, z0)], [(x1, z1), (x1, z0)]]
    for k, (p, q) in enumerate([front, *sides]):
        p, q = np.array([p[0], 0, p[1]]), np.array([q[0], 0, q[1]])
        d = (q - p) / np.linalg.norm(q - p)
        L = np.linalg.norm(q - p)
        for y, r in ((top, 0.021), (0.93, 0.009), (0.12, 0.012)):
            tube(f"rail{k}{y}", [p + [0, y, 0], q + [0, y, 0]], r, "iron", 10)
        n = int(round(L / 0.135))
        for i in range(1, n):
            c = p + d * (L * i / n)
            tube(f"bar{k}{i}", [c + [0, 0.12, 0], c + [0, 0.93, 0]], 0.0065, "iron", 6)
            if i % 2 == 1:
                lathe(f"collar{k}{i}", [(0.007, 0), (0.014, 0.008), (0.014, 0.018), (0.007, 0.026)], "iron", 8, tuple(c + [0, 0.52, 0]))
        m = n // 4
        for i in range(m):
            c = p + d * (L * (i + 0.5) / m)
            for q2 in (-1, 1):
                pts = []
                for t in np.linspace(0, 1, 24):
                    a = q2 * (-math.pi / 2 + t * 3.4 * math.pi)
                    r = 0.062 * (1 - t) ** 0.8 + 0.006
                    pts.append(c + d * (q2 * 0.066 + math.cos(a) * r * 1.0) + np.array([0, 0.855 - 0.0 - 0.055 + math.sin(abs(a)) * r * 0, 0]) + np.array([0, math.sin(a) * r * q2, 0]))
                tube(f"scroll{k}{i}{q2}", pts, 0.0055, "iron", 5, taper=lambda t: 1.1 - 0.4 * t)
        # snow cushion
        def cap(u, v, p=p, d=d, L=L, k=k):
            s = L * u
            nn = np.array([-d[2], 0, d[0]])
            a = math.pi * v
            h = 0.036 + 0.012 * noise3(s * 3, k * 7.0, 1) + 0.007 * noise3(s * 11, k, 2)
            gap = 1 - 0.95 * smoothstep(0.35, 0.6, noise3(s * 1.3 + 9, k * 3.0, 4))
            w = 0.036 * (0.75 + 0.25 * gap)
            return tuple(p + d * s + nn * math.cos(a) * w + np.array([0, top + 0.012 + math.sin(a) ** 0.8 * h * 1.5 * gap, 0]))

        face_towards(surface(f"rail_snow{k}", cap, int(L * 40), 8, "snow", atlas="A"), tuple((p + q) / 2 + np.array([0, 8, 0])))
    for x in (-x1, x1):
        for z in (z0, z1 + 0.02):
            box(f"post{x}{z}", (0.05, 1.12, 0.05), (x, 0.55, z), "iron", 0.006)
            lathe(f"finial{x}{z}", [(0, 0), (0.03, 0.0), (0.03, 0.012), (0.014, 0.022), (0.02, 0.035), (0.032, 0.058), (0.026, 0.085), (0.008, 0.1), (0, 0.112)], "brass", 20, (x, 1.11, z))


def lantern(name, x, y, z, s=1.0, bracket=False, mat="iron"):
    """Six-sided lantern with a candle; y is its foot."""
    w = 0.085 * s
    for k in range(6):
        a = math.pi / 3 * k
        p = (x + math.cos(a) * w, y, z + math.sin(a) * w)
        tube(f"{name}_bar{k}", [p, (x + math.cos(a) * w * 1.12, y + 0.23 * s, z + math.sin(a) * w * 1.12)], 0.005 * s, mat, 6)
    lathe(name + "_foot", [(0, 0), (w * 1.12, 0.0), (w * 1.12, 0.014 * s), (w * 0.95, 0.02 * s), (0, 0.022 * s)], mat, 6, (x, y - 0.01 * s, z))
    lathe(name + "_roof", [(w * 1.3, 0.0), (w * 1.32, 0.012 * s), (w * 0.8, 0.055 * s), (w * 0.35, 0.085 * s), (w * 0.3, 0.1 * s), (0.0, 0.112 * s)], mat, 6, (x, y + 0.228 * s, z))
    lathe(name + "_candle", [(0, 0), (0.024 * s, 0), (0.024 * s, 0.075 * s), (0.018 * s, 0.079 * s), (0, 0.074 * s)], "wax", 14, (x, y + 0.012 * s, z))
    lathe(name + "_flame", [(0, 0), (0.007 * s, 0.008 * s), (0.0085 * s, 0.018 * s), (0.005 * s, 0.034 * s), (0, 0.05 * s)], "flame", 10, (x, y + 0.096 * s, z), light="fire")
    if bracket:
        tube(name + "_arm", [(x, y + 0.34 * s, z), (x, y + 0.4 * s, z), (x, y + 0.42 * s, z + 0.05), (x, y + 0.38 * s, OUT - 0.02)], 0.009, mat, 8)
        lathe(name + "_rose", [(0, 0), (0.045, 0), (0.045, 0.008), (0.03, 0.016), (0, 0.018)], mat, 18, (x, y + 0.37 * s, OUT - 0.0), axis="z")
