"""The suite and its balcony.  room.py build | preview <n> | bake <A|B|C>"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit

WORK = os.environ["ART_WORK"]
CREAM = "trim"
roof = lambda x: 2.5 + (3.5 - abs(x)) * 1.7 / 3.5
SL = math.atan2(1.7, 3.5)


def shell():
    # floor and ceiling
    box("floor", (0, 0, -0.05), (7.2, 6.3, 0.1), bevel=0, grain="y")
    for s in (-1, 1):
        L = 3.75 / math.cos(SL)
        box("ceiling", (s * 1.80, 0, roof(1.80) + 0.055), (L, 6.4, 0.1), (0, s * SL, 0), bevel=0, grain="y")
        for y in (-2.9, -1.95, -0.05, 0.95, 1.95, 2.92):  # rafters
            box("beam", (s * 1.75, y, roof(1.75) - 0.05), (3.62 / math.cos(SL), 0.11, 0.12), (0, s * SL, 0), bevel=0.012)
    box("beam", (0, 0, 4.10), (0.16, 6.1, 0.22), bevel=0.012)
    for y in (-1.0, 1.15):  # trusses
        box("beam", (0, y, 2.60), (7.0, 0.16, 0.18), bevel=0.015)
        if y < 0: box("beam", (0, y, 3.38), (0.14, 0.13, 1.45), bevel=0.012)
        for s in (-1, 1):
            box("beam", (s * 1.75, y, roof(1.75) - 0.07), (3.7 / math.cos(SL), 0.15, 0.17), (0, s * SL, 0), bevel=0.012)
            if y < 0: box("beam", (s * 0.50, y, 3.03), (1.15, 0.11, 0.12), (0, s * 0.72, 0), bevel=0.012)

    # side walls: wallpaper above, painted panelling below
    for s in (-1, 1):
        box("paper", (s * 3.56, 0, 1.6), (0.12, 6.2, 2.0), bevel=0)
        wains(lambda u, w, z, d: ((s * (3.5 - d / 2), u, z), (d, w)), -3, 3, "x")
    gable = [(-3.6, 0.9), (3.6, 0.9), (3.6, 2.5), (0, 4.25), (-3.6, 2.5)]
    # south wall with the entrance door
    prism("paper", gable, -3.12, -3.0)
    wains(lambda u, w, z, d: ((u, -3 + d / 2, z), (w, d)), -3.5, 1.83, "y")
    wains(lambda u, w, z, d: ((u, -3 + d / 2, z), (w, d)), 2.97, 3.5, "y")
    box("walnut", (2.4, -2.985, 1.03), (0.94, 0.06, 2.06), bevel=0.004)
    for z, h in ((0.56, 0.72), (1.48, 0.86)):
        for x in (2.19, 2.61):
            box("walnut", (x, -2.95, z), (0.33, 0.025, h), bevel=0.012)
    for x in (1.88, 2.92): box(CREAM, (x, -2.965, 1.07), (0.10, 0.07, 2.14))
    box(CREAM, (2.4, -2.96, 2.19), (1.20, 0.09, 0.12))
    sphere("brass", (2.03, -2.885, 1.02), 0.032); cyl("brass", (2.03, -2.93, 1.02), 0.016, 0.07, rot=(math.pi / 2, 0, 0))
    cyl("brass", (2.03, -2.95, 1.02), 0.045, 0.012, rot=(math.pi / 2, 0, 0))

    # north wall, inside and outside skins with the same openings
    W, D = (-2.9, -0.7, 0.75, 2.35), (0.5, 2.2, -0.2, 2.35)
    tri = [(-2.45, 2.80), (2.45, 2.80), (0, 3.98)]

    def holes():
        r = [box("paper", ((a + b) / 2, 3.1, (c + d) / 2), (b - a, 1, d - c), bevel=0) for a, b, c, d in (W, D)]
        return r + [prism("paper", tri, 2.6, 3.6)]
    cut(prism("paper", [(-3.6, 0.9), (3.6, 0.9), (3.6, 2.5), (0, 4.25), (-3.6, 2.5)], 3.0, 3.06), holes())
    cut(prism(CREAM, [(-3.7, -0.1), (3.7, -0.1), (3.7, 2.5), (0, 4.3), (-3.7, 2.5)], 3.06, 3.20), holes())
    cut(prism("siding", [(-3.9, -0.4), (3.9, -0.4), (3.9, 2.5), (0, 4.4), (-3.9, 2.5)], 3.20, 3.26, grain="x"), holes())
    for a, b in ((-3.5, 0.42), (2.28, 3.5)):
        wains(lambda u, w, z, d: ((u, 3 - d / 2, z), (w, d)), a, b, "y", low=a < 0)

    # window
    wx = (W[0] + W[1]) / 2
    for y, t in ((2.975, 0.05), (3.275, 0.05)):
        for x in (W[0] - 0.045, W[1] + 0.045): box(CREAM, (x, y, 1.55), (0.10, t, 1.80))
        box(CREAM, (wx, y, 2.40), (2.44, t + 0.03, 0.12)); box(CREAM, (wx, y, 0.70), (2.44, t + 0.05, 0.07))
    box(CREAM, (wx, 2.93, 0.725), (2.40, 0.26, 0.04), bevel=0.012)
    for x in np.linspace(W[0], W[1], 4): box(CREAM, (x, 3.13, 1.55), (0.055, 0.06, 1.60))
    for z in (0.775, 1.75, 2.325): box(CREAM, (wx, 3.13, z), (2.20, 0.055, 0.05))
    box("glass", (wx, 3.13, 1.55), (2.2, 0.006, 1.6), bevel=0)
    # gable light
    for (a, b) in ((tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])):
        c, L = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), math.dist(a, b)
        an = -math.atan2(b[1] - a[1], b[0] - a[0])
        for y, t, w in ((2.97, 0.06, 0.12), (3.13, 0.07, 0.07), (3.28, 0.05, 0.12)):
            box(CREAM, (c[0], y, c[1]), (L + 0.08, t, w), (0, an, 0))
    for x in (-1.15, 0, 1.15): box(CREAM, (x, 3.13, (2.80 + 3.98 - abs(x) * 1.18 / 2.45) / 2), (0.05, 0.05, 1.18 - abs(x) * 1.18 / 2.45))
    o = prism("glass", tri, 3.128, 3.132)

    # door frame and two leaves that open on to the balcony
    for y, t in ((2.975, 0.05), (3.275, 0.05)):
        for x in (D[0] - 0.045, D[1] + 0.045): box(CREAM, (x, y, 1.18), (0.10, t, 2.46))
        box(CREAM, (1.35, y, 2.42), (1.94, t + 0.03, 0.13))
    box(CREAM, (1.35, 3.13, 2.325), (1.7, 0.10, 0.05)); box("walnut", (1.35, 3.13, 0.012), (1.7, 0.30, 0.024))
    for name, hx, s in (("door_l", 0.51, 1), ("door_r", 2.19, -1)):
        with group(name, pivot=(hx, 3.16, 0.03)):
            w = 0.835; cx = hx + s * w / 2
            for x in (hx + s * 0.05, hx + s * (w - 0.05)): box(CREAM, (x, 3.16, 1.165), (0.10, 0.05, 2.27))
            for z, h in ((0.28, 0.50), (2.255, 0.09)): box(CREAM, (cx, 3.16, z), (w - 0.04, 0.045, h))
            box(CREAM, (cx, 3.135, 0.29), (w - 0.30, 0.02, 0.32), bevel=0.008)
            for z in (1.09, 1.65): box(CREAM, (cx, 3.16, z), (w - 0.1, 0.035, 0.03))
            box(CREAM, (cx, 3.16, 1.37), (0.03, 0.030, 1.7))
            box("glass", (cx, 3.16, 1.37), (w - 0.16, 0.006, 1.7), bevel=0)
            hx2 = hx + s * (w - 0.05)
            box("brass", (hx2, 3.13, 1.02), (0.035, 0.012, 0.20)); cyl("brass", (hx2, 3.105, 1.04), 0.009, 0.05, rot=(math.pi / 2, 0, 0))
            box("brass", (hx2 - s * 0.05, 3.083, 1.04), (0.12, 0.014, 0.018))
    # skirting and dado rails are part of wains(); a crown strip hides the eaves joint
    for s in (-1, 1): box("beam", (s * 3.43, 0, 2.46), (0.14, 6.0, 0.14), bevel=0.012)


def wains(place, a, b, _axis, low=False):
    """Painted panelling between a and b along a wall."""
    top = 0.66 if low else 0.92
    def put(m, u, w, z, h, d, bev=0.006):
        c, s = place(u, w, z, d)
        sz = (s[0], w, h) if _axis == "x" else (w, s[1], h)
        box(m, c, sz, bevel=bev, grain=None)
    put("panel", (a + b) / 2, b - a, 0.46, 0.92, 0.02, 0)
    put("panel", (a + b) / 2, b - a, 0.08, 0.16, 0.045)
    put("panel", (a + b) / 2, b - a, 0.92, 0.05, 0.06, 0.012)
    n = max(1, round((b - a) / 0.62)); w = (b - a) / n
    for i in range(n + 1): put("panel", min(max(a + i * w, a + 0.04), b - 0.04), 0.08, 0.52, 0.76, 0.034)
    for i in range(n):
        if w > 0.3: put("panel", a + (i + 0.5) * w, w - 0.22, 0.52, 0.52, 0.030, 0.010)
    put("panel", (a + b) / 2, b - a, 0.20, 0.10, 0.038); put("panel", (a + b) / 2, b - a, 0.86, 0.09, 0.038)


def fireplace():
    y0, x0 = 0.2, 2.86
    ch = box("stone", (3.2, y0, 1.6), (0.68, 1.75, 3.2), bevel=0.02, grain=None)
    cut(ch, [box("ember", (3.05, y0, 0.50), (0.9, 1.02, 0.80), bevel=0)])
    # a round-topped lining
    box("ember", (3.47, y0, 0.5), (0.05, 1.1, 0.9), bevel=0)
    for s in (-1, 1): box("ember", (3.16, y0 + s * 0.505, 0.5), (0.56, 0.02, 0.8), bevel=0)
    box("slab", (2.70, y0, 0.05), (0.72, 1.95, 0.10), bevel=0.015)
    box("slab", (3.15, y0, 0.055), (0.6, 1.0, 0.11), bevel=0)
    for s in (-1, 1):
        box("stone", (2.80, y0 + s * 0.66, 0.60), (0.16, 0.26, 1.0), bevel=0.02)
        box("beam", (2.76, y0 + s * 0.66, 1.16), (0.22, 0.17, 0.14), bevel=0.02)
    box("beam", (2.74, y0, 1.285), (0.40, 2.05, 0.13), bevel=0.02)
    # grate and logs
    for i in range(6): box("iron", (3.10, y0 - 0.30 + i * 0.12, 0.19), (0.36, 0.022, 0.022), bevel=0.004)
    for y in (-0.34, 0.34):
        for x in (2.95, 3.26): box("iron", (x, y0 + y, 0.15), (0.025, 0.025, 0.12))
    box("iron", (2.93, y0, 0.20), (0.025, 0.72, 0.03))
    for (x, y, z, r, a, l) in ((3.02, 0, 0.26, 0.058, 0.08, 0.62), (3.16, 0.02, 0.265, 0.065, -0.10, 0.66), (3.09, -0.02, 0.37, 0.055, 0.32, 0.56)):
        cyl("bark", (x, y0 + y, z), r, l, seg=14, rot=(math.pi / 2, 0, a), bevel=0.006)
    # log basket and tools
    for i in range(9):
        cyl("bark", (2.62 + (i % 3) * 0.10, 1.34 + RNG.uniform(-.01, .01), 0.14 + (i // 3) * 0.095), 0.048, 0.36, seg=12, rot=(math.pi / 2, 0, 0))
    for x in (2.54, 2.90): tube("iron", [(x, 1.20, 0.03), (x, 1.20, 0.42), (x, 1.48, 0.42), (x, 1.48, 0.03)], 0.009)
    box("iron", (2.72, 1.34, 0.075), (0.38, 0.30, 0.014))
    for i, a in enumerate((-0.03, 0.03, 0.0)):
        tube("iron", [(2.62, -0.86 - i * 0.05, 0.12), (2.66, -0.86 - i * 0.05 + a, 0.80)], 0.007)
        sphere("brass", (2.66, -0.86 - i * 0.05 + a, 0.82), 0.018, 10, 8)
    cyl("iron", (2.63, -0.91, 0.02), 0.10, 0.03)
    # painting
    mesh("painting", [(2.835, y0 + 0.56, 1.62), (2.835, y0 - 0.56, 1.62), (2.835, y0 - 0.56, 2.40), (2.835, y0 + 0.56, 2.40)],
         [(0, 1, 2, 3)], uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    for (cy, cz, sy, sz) in ((0, 1.585, 1.26, 0.07), (0, 2.435, 1.26, 0.07), (-0.595, 2.01, 0.07, 0.9), (0.595, 2.01, 0.07, 0.9)):
        box("gold", (2.825, y0 + cy, cz), (0.05, sy, sz), bevel=0.016)
    # garland along the mantel
    pts = []
    for a, b in ((-0.98, -0.32), (-0.32, 0.36), (0.36, 1.0)):
        pts += catenary((2.55, y0 + a, 1.27), (2.55, y0 + b, 1.27), 0.13, 26)
    P = [p + Vector(RNG.normal(0, .012, 3)) for p in pts for _ in range(5)]
    twigs("fir", P, randdir(len(P)) * [0.5, 1, 1], 0.09, 11)
    for i in range(3, len(pts), 5): sphere("bulb", pts[i] + Vector((-0.045, 0, RNG.uniform(-.03, .03))), 0.0085, 8, 6)
    for i in range(6, len(pts), 11): sphere("red", pts[i] + Vector((-0.03, 0, -0.03)), 0.020, 12, 8)
    # candles
    for y, h in ((-0.86, 0.20), (-0.76, 0.13), (0.93, 0.17)):
        cyl("brass", (2.74, y0 + y, 1.362), 0.040, 0.022, bevel=0.005); cyl("china", (2.74, y0 + y, 1.37 + h / 2), 0.022, h, bevel=0.004)
        sphere("flame", (2.74, y0 + y, 1.37 + h + 0.026), (0.008, 0.008, 0.022), 8, 8)
    with group("m_globe"):  # look closely
        lathe("walnut", (2.74, y0 + 0.02, 1.35), [(0, 0), (0.085, 0), (0.088, 0.02), (0.070, 0.035), (0.066, 0.055), (0, 0.055)])
        sphere("glass", (2.74, y0 + 0.02, 1.463), 0.073, 28, 18)
        cyl("snow", (2.74, y0 + 0.02, 1.415), 0.052, 0.02, 0.040)
        box("redpaint", (2.74, y0 + 0.02, 1.445), (0.030, 0.036, 0.035), bevel=0.001)
        for s in (-1, 1): box("snow", (2.74, y0 + 0.02 + s * 0.012, 1.470), (0.036, 0.034, 0.005), (s * -0.75, 0, 0), bevel=0.001)
        for x, y in ((-0.022, 0.026), (0.02, -0.03), (-0.024, -0.024)):
            cyl("fir", (2.74 + x, y0 + 0.02 + y, 1.442), 0.010, 0.036, 0.001, seg=8)
        box("window", (2.7245, y0 + 0.02, 1.445), (0.001, 0.010, 0.010), bevel=0)
    with group("m_catfig"):
        x, y, z = 2.72, y0 + 0.23, 1.35
        sphere("greycat", (x, y + 0.045, z + 0.034), (0.045, 0.072, 0.046)); sphere("greycat", (x - 0.012, y - 0.030, z + 0.030), (0.036, 0.036, 0.032))
        for s in (-1, 1): cyl("greycat", (x - 0.012 + s * 0.018, y - 0.030, z + 0.064), 0.013, 0.026, 0.001, seg=8)
        tube("greycat", [(x + 0.03, y + 0.11, z + 0.012), (x - 0.04, y + 0.10, z + 0.012), (x - 0.052, y + 0.03, z + 0.012), (x - 0.045, y - 0.03, z + 0.011)], [0.012, 0.012, 0.011, 0.006])


def bed():
    x0, w = -1.35, 1.80
    box("walnut", (x0, -2.93, 0.72), (w + 0.16, 0.09, 1.44), bevel=0.02)
    for i in range(5): box("velvet", (x0 - 0.72 + i * 0.36, -2.875, 0.98), (0.345, 0.08, 0.70), bevel=0.035, seg=4)
    box("walnut", (x0, -2.92, 1.47), (w + 0.26, 0.15, 0.06), bevel=0.02)
    for s in (-1, 1):
        box("walnut", (x0 + s * (w / 2 + 0.02), -1.9, 0.30), (0.06, 2.0, 0.24), bevel=0.012)
        for y in (-2.86, -0.90): box("walnut", (x0 + s * (w / 2 + 0.01), y, 0.24 if y < -2 else 0.36), (0.10, 0.10, 0.48 if y < -2 else 0.72), bevel=0.015)
        sphere("walnut", (x0 + s * (w / 2 + 0.01), -0.90, 0.755), 0.052)
    box("walnut", (x0, -0.90, 0.42), (w, 0.05, 0.42), bevel=0.012)
    mat = box("linen", (x0, -1.90, 0.46), (w - 0.06, 1.94, 0.26), bevel=0.07, seg=4)
    foot = box("walnut", (x0, -0.9, 0.42), (w + 0.1, 0.09, 0.44), bevel=0.01)
    ground = box("floor", (x0, -1.5, -0.05), (5, 5, 0.1), bevel=0)
    puff = box("linen", (x0, -1.72, 0.565), (w - 0.10, 1.45, 0.13), bevel=0.06, seg=4)  # makes the duvet full
    duvet = drape("linen", (x0, -1.68, 0.78), (2.55, 1.50), 0.028, [mat, puff, ground], 42, 0.035, stiff=9, seedwave=0.016)
    drape("redknit", (x0 + 0.05, -1.24, 0.80), (2.75, 0.62), 0.028, [duvet, mat, ground], 42, 0.018, rot=0.05, stiff=5)
    for o in (foot, ground, puff):
        kit._parts.remove(o); bpy.data.objects.remove(o)
    for i, (m, x, y, z, s, r) in enumerate((
            ("linen", -0.44, -2.62, 0.82, (0.74, 0.50, 0.20), (0.95, 0, 0.03)), ("linen", 0.44, -2.62, 0.82, (0.74, 0.50, 0.20), (0.95, 0, -0.04)),
            ("velvet", -0.30, -2.38, 0.79, (0.50, 0.50, 0.19), (0.85, 0, 0.12)), ("mustard", 0.28, -2.34, 0.77, (0.46, 0.46, 0.18), (0.80, 0, -0.16)),
            ("rust", 0.02, -2.18, 0.72, (0.46, 0.27, 0.15), (0.75, 0, 0.05)))):
        with group(f"m_pillow{i}"): cushion(m, (x0 + x, y, z), s, r)
    # bedside tables with lamps
    for s in (-1, 1):
        x = x0 + s * 1.24
        box("walnut", (x, -2.74, 0.50), (0.44, 0.40, 0.04), bevel=0.012); box("walnut", (x, -2.75, 0.38), (0.38, 0.34, 0.20))
        box("walnut", (x, -2.572, 0.38), (0.33, 0.02, 0.15), bevel=0.008); sphere("brass", (x, -2.552, 0.38), 0.013, 10, 8)
        for a in (-1, 1):
            for b in (-1, 1): cyl("walnut", (x + a * 0.16, -2.75 + b * 0.14, 0.14), 0.014, 0.28, 0.022, seg=10)
        with group(f"m_lamp{'l' if s < 0 else 'r'}"):
            lathe("brass", (x, -2.78, 0.52), [(0, 0), (0.075, 0), (0.078, 0.012), (0.03, 0.03), (0.014, 0.06), (0.028, 0.12), (0.014, 0.18), (0.010, 0.27), (0, 0.27)], 24)
            lathe("shade", (x, -2.78, 0.75), [(0.150, 0), (0.085, 0.19), (0.083, 0.19), (0.148, 0)], 32)
            sphere("lampbulb", (x, -2.78, 0.83), 0.024, 12, 8)
    with group("m_book0"): book((x0 + 1.24, -2.63, 0.535), 0.3, "redpaint")
    with group("m_mug"):
        lathe("china", (x0 - 1.12, -2.62, 0.52), [(0, 0), (0.034, 0), (0.038, 0.006), (0.038, 0.085), (0.034, 0.085), (0.033, 0.01), (0, 0.01)], 20)
        tube("china", [(x0 - 1.12 + 0.036, -2.62, 0.59), (x0 - 1.12 + 0.066, -2.62, 0.58), (x0 - 1.12 + 0.064, -2.62, 0.55), (x0 - 1.12 + 0.036, -2.62, 0.54)], 0.006)
    for i, x in enumerate((-0.30, -0.18)):
        with group(f"m_slipper{i}"):
            sphere("rust", (x, -1.35 + i * 0.05, 0.018), (0.046, 0.125, 0.018)); sphere("rust", (x, -1.30 + i * 0.05, 0.038), (0.046, 0.068, 0.036))
            sphere("creamballoon", (x, -1.245 + i * 0.05, 0.072), 0.016, 10, 8)


def book(c, rot, mat, w=0.13, d=0.19, h=0.028):
    r = (0, 0, rot)
    for s in (-1, 1): box(mat, (c[0], c[1], c[2] + s * (h / 2 - 0.0015)), (w, d, 0.004), r, bevel=0.0015)
    box("paperwhite", c, (w - 0.012, d - 0.012, h - 0.006), r, bevel=0)
    v = Euler(r).to_matrix() @ Vector((-w / 2, 0, 0)); box(mat, Vector(c) + v, (0.005, d, h), r, bevel=0.002)


def desk():
    x, y = -3.18, 1.25
    box("walnut", (x, y, 0.745), (0.60, 1.36, 0.045), bevel=0.012); box("walnut", (x - 0.01, y, 0.665), (0.52, 1.26, 0.11))
    for i in (-1, 0, 1):
        box("walnut", (x + 0.255, y + i * 0.41, 0.665), (0.02, 0.38, 0.085), bevel=0.006); sphere("brass", (x + 0.275, y + i * 0.41, 0.665), 0.012, 10, 8)
    for a in (-1, 1):
        for b in (-1, 1): cyl("walnut", (x + a * 0.24, y + b * 0.61, 0.31), 0.017, 0.62, 0.032, seg=12)
    box("leather", (x + 0.02, y, 0.7695), (0.42, 0.74, 0.004), bevel=0.001)
    # the guest book, open
    with group("m_ledger", (x + 0.03, y - 0.02, 0.772), 0.0):
        box("redpaint", (0, 0, 0.005), (0.32, 0.47, 0.008), bevel=0.003)
        n = 12
        for s in (-1, 1):
            vs, fs = [], []
            for i in range(n + 1):
                u = i / n; yy = s * u * 0.222; zz = 0.012 + 0.030 * math.sin(min(u * 1.25, 1) * math.pi * 0.86 + 0.25) * (1 - u * 0.55)
                vs += [(-0.148, yy, zz), (0.148, yy, zz)]
            vs += [(-0.148, s * 0.222, 0.009), (0.148, s * 0.222, 0.009)]
            for i in range(n + 1): fs.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2)[:: s])
            mesh("paperwhite", vs, fs, angle=60)
        box("red", (0.17, 0.004, 0.012), (0.08, 0.012, 0.0015), bevel=0)
    with group("m_pen", (x + 0.13, y + 0.31, 0.777), 0.5):
        cyl("black", (0, 0, 0.004), 0.0055, 0.11, seg=12, rot=(math.pi / 2, 0, 0)); cyl("gold", (0, 0.064, 0.004), 0.004, 0.022, 0.0008, seg=10, rot=(-math.pi / 2, 0, 0))
    with group("m_ink"):
        lathe("bottle", (x - 0.14, y + 0.36, 0.768), [(0, 0), (0.030, 0), (0.032, 0.02), (0.026, 0.036), (0.012, 0.042), (0.012, 0.05), (0, 0.05)], 20)
        cyl("brass", (x - 0.14, y + 0.36, 0.824), 0.014, 0.012, bevel=0.002)
    with group("m_bell"):
        cyl("walnut", (x + 0.06, y - 0.45, 0.775), 0.048, 0.014, bevel=0.003)
        lathe("brass", (x + 0.06, y - 0.45, 0.784), [(0.043, 0), (0.043, 0.006), (0.036, 0.024), (0.018, 0.036), (0, 0.040)], 28)
        cyl("brass", (x + 0.06, y - 0.45, 0.83), 0.006, 0.014, seg=12)
    with group("m_desklamp"):
        bx, by = x - 0.16, y - 0.42
        lathe("brass", (bx, by, 0.768), [(0, 0), (0.075, 0), (0.075, 0.012), (0.02, 0.024), (0.009, 0.05), (0.009, 0.36), (0, 0.36)], 24)
        lathe("greenpaint", (bx, by, 1.07), [(0.135, 0), (0.115, 0.055), (0.045, 0.105), (0.020, 0.115), (0.018, 0.112), (0.043, 0.100), (0.111, 0.052), (0.131, 0)], 32)
        sphere("lampbulb", (bx, by, 1.10), 0.026, 12, 8)
    with group("m_chair", (-2.52, 1.22, 0), 0.12):
        cyl("walnut", (0, 0, 0.45), 0.22, 0.035, bevel=0.010, seg=28); cyl("velvet", (0, 0, 0.475), 0.20, 0.045, bevel=0.018, seg=28)
        for a in range(4):
            q = a * math.pi / 2 + math.pi / 4; c, s_ = math.cos(q), math.sin(q)
            tube("walnut", [(c * 0.16, s_ * 0.16, 0.44), (c * 0.215, s_ * 0.215, 0.0)], [0.018, 0.012])
        arc = [(0.19 * math.cos(t) + 0.02, 0.21 * math.sin(t), 0.45 + 0.42 * math.sin((t + 1.25) / 2.5 * math.pi) ** 0.55) for t in np.linspace(-1.25, 1.25, 20)]
        tube("walnut", arc, 0.013)
        for k in (4, 7, 10, 12, 15): tube("walnut", [(arc[k][0] - 0.02, arc[k][1] * 0.9, 0.46), arc[k]], 0.006)
    # board for the room keys; the keys themselves follow the booking system
    box("walnut", (-3.47, y, 1.62), (0.03, 1.30, 0.62), bevel=0.010)
    for z in (1.935, 1.305): box("walnut", (-3.462, y, z), (0.05, 1.36, 0.035), bevel=0.010)
    for r in range(2):
        for i in range(7):
            cyl("brass", (-3.435, y - 0.54 + i * 0.18, 1.80 - r * 0.29), 0.004, 0.05, seg=8, rot=(0, math.pi / 2, 0))


def bookcase():
    x, y0, y1, H = -3.33, -1.05, 0.38, 1.95
    for y in (y0, y1): box("walnut", (x, y, H / 2), (0.32, 0.035, H))
    box("walnut", (-3.48, (y0 + y1) / 2, H / 2), (0.02, y1 - y0, H), bevel=0)
    zs = [0.08, 0.46, 0.84, 1.20, 1.56, H]
    for z in zs: box("walnut", (x, (y0 + y1) / 2, z), (0.34 if z == H else 0.31, y1 - y0 + (0.08 if z == H else 0), 0.03))
    cols = ["redpaint", "bluepaint", "greenpaint", "ochre", "leather", "velvet", "rust", "creamballoon"]
    k = 1
    for sh in range(5):
        y = y0 + 0.03; hmax = zs[sh + 1] - zs[sh] - 0.05
        while y < y1 - 0.09:
            t = RNG.uniform(0.018, 0.045)
            if RNG.random() < 0.10 and sh in (1, 2, 3): y += RNG.uniform(0.06, 0.20); continue
            h, d = hmax * RNG.uniform(0.66, 0.95), RNG.uniform(0.15, 0.22)
            mv = RNG.random() < 0.16
            _ = group(f"m_book{k}") if mv else group("static")
            if mv: k += 1
            with _:
                m = cols[RNG.integers(len(cols))]
                box(m, (-3.46 + d / 2, y + t / 2, zs[sh] + 0.015 + h / 2), (d, t, h), bevel=0.004, grain=None)
                if RNG.random() < 0.6:
                    for f in (0.2, 0.8): box("gold", (-3.46 + d + 0.0004, y + t / 2, zs[sh] + 0.015 + h * f), (0.001, t * 0.96, 0.006), bevel=0)
            y += t + 0.0015
    # a model ship's lantern and a globe on top
    with group("m_vase"):
        lathe("china", (x, y0 + 0.25, H + 0.015), [(0, 0), (0.05, 0), (0.085, 0.07), (0.075, 0.14), (0.028, 0.20), (0.034, 0.24), (0.028, 0.24), (0.02, 0.20), (0, 0.19)], 26)
        P = [(x + RNG.normal(0, .05), y0 + 0.25 + RNG.normal(0, .06), H + 0.32 + RNG.uniform(-.06, .16)) for _ in range(46)]
        twigs("fir", P, randdir(46) * [1, 1, 0.6] + [0, 0, 0.6], 0.14, 12)
        for p in P[:14]: sphere("red", p, 0.011, 8, 6)


def seating():
    # rug
    w, h = 2.0, 3.0; cx, cy = 0.95, 0.15
    nx, ny = 2, 2
    mesh("rug", [(cx - w / 2, cy - h / 2, 0.012), (cx + w / 2, cy - h / 2, 0.012), (cx + w / 2, cy + h / 2, 0.012), (cx - w / 2, cy + h / 2, 0.012)], [(0, 1, 2, 3)], uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    box("linen", (cx, cy, 0.006), (w + 0.01, h + 0.01, 0.011), bevel=0.003)
    for s in (-1, 1):
        n = 60
        for i in range(n):
            fx = cx - w / 2 + (i + 0.5) * w / n
            box("linen", (fx, cy + s * (h / 2 + 0.035), 0.004), (0.012, 0.07, 0.004), (0, 0, RNG.normal(0, .2)), bevel=0)
    # wing chair, front is +y in its own space
    with group("m_armchair", (1.72, -0.98, 0), -0.72):
        L = "leather"
        box(L, (0, 0.03, 0.30), (0.66, 0.66, 0.20), bevel=0.04, seg=4); cushion(L, (0, 0.06, 0.45), (0.56, 0.62, 0.20), puff=0.28, pinch=0.02)
        box(L, (0, -0.31, 0.78), (0.64, 0.17, 0.86), (0.20, 0, 0), bevel=0.07, seg=5); cushion(L, (0, -0.22, 0.80), (0.54, 0.70, 0.16), (math.pi / 2 + 0.20, 0, 0), puff=0.3, pinch=0.02)
        for s in (-1, 1):
            box(L, (s * 0.355, 0.03, 0.42), (0.13, 0.68, 0.42), bevel=0.05, seg=5); cyl(L, (s * 0.365, 0.03, 0.62), 0.085, 0.70, seg=22, rot=(math.pi / 2, 0, 0), bevel=0.03)
            box(L, (s * 0.335, -0.20, 0.96), (0.10, 0.30, 0.46), (0.20, 0, s * 0.12), bevel=0.045, seg=5)
            for y in (-0.28, 0.32): lathe("walnut", (s * 0.29, y, 0), [(0, 0), (0.016, 0), (0.030, 0.15), (0.034, 0.21), (0, 0.21)], 12)
        for i in range(9): sphere("brass", (-0.29 + i * 0.0725, 0.365, 0.225), 0.008, 8, 6)
    with group("m_pillow5", (1.72, -0.98, 0), -0.72): cushion("mustard", (0.02, -0.08, 0.69), (0.40, 0.40, 0.15), (1.25, 0, 0.1))
    # gramophone table
    with group("m_sidetable"):
        cyl("walnut", (0.92, -1.16, 0.56), 0.26, 0.03, bevel=0.010, seg=36); lathe("walnut", (0.92, -1.16, 0.04), [(0.03, 0), (0.05, 0.06), (0.02, 0.14), (0.03, 0.28), (0.02, 0.42), (0.06, 0.51)], 18)
        for a in range(3):
            q = a * 2.094 + 0.4; tube("walnut", [(0.92, -1.16, 0.12), (0.92 + 0.12 * math.cos(q), -1.16 + 0.12 * math.sin(q), 0.08), (0.92 + 0.22 * math.cos(q), -1.16 + 0.22 * math.sin(q), 0.015)], [0.022, 0.019, 0.014])
    with group("m_gramophone", (0.92, -1.16, 0.575), 0.5):
        box("walnut", (0, 0, 0.055), (0.30, 0.30, 0.10), bevel=0.012); box("walnut", (0, 0, 0.008), (0.33, 0.33, 0.018), bevel=0.006)
        cyl("brass", (0, 0, 0.110), 0.125, 0.010, seg=36, bevel=0.003)
        tube("brass", [(-0.13, 0.13, 0.10), (-0.13, 0.13, 0.20), (-0.12, 0.12, 0.27), (-0.09, 0.10, 0.31)], [0.010, 0.012, 0.016, 0.020], 12)
        prof = [(0.018, 0), (0.022, 0.06), (0.032, 0.13), (0.055, 0.20), (0.098, 0.255), (0.165, 0.29), (0.172, 0.292), (0.160, 0.283), (0.092, 0.247), (0.048, 0.19), (0.016, 0)]
        lathe("gold", (-0.10, 0.11, 0.30), prof, 32, rot=(0.62, 0.62, 0), angle=70)
        tube("brass", [(-0.11, 0.115, 0.135), (-0.09, 0.03, 0.140), (-0.065, -0.03, 0.127)], 0.006); cyl("brass", (-0.065, -0.035, 0.125), 0.014, 0.012, seg=12)
        tube("brass", [(0.15, 0, 0.06), (0.20, 0, 0.06), (0.20, 0, 0.02), (0.24, 0, 0.02)], 0.005)
    with group("m_record", (0.92, -1.16, 0.575), 0.5):
        cyl("black", (0, 0, 0.1175), 0.115, 0.003, seg=40); cyl("red", (0.0, 0, 0.1195), 0.036, 0.001, seg=24); cyl("gold", (0.022, 0, 0.1201), 0.006, 0.001, seg=10); cyl("brass", (0, 0, 0.123), 0.003, 0.012, seg=8)
    # champagne for two
    tx, ty = -0.22, 1.42
    top = cyl("walnut", (tx, ty, 0.70), 0.33, 0.03, bevel=0.008, seg=40)
    cloth = drape("linen", (tx, ty, 0.74), (1.02, 1.02), 0.024, [top], 34, 0.004, rot=0.5, stiff=2, seedwave=0.004)
    lathe("walnut", (tx, ty, 0), [(0, 0), (0.17, 0), (0.17, 0.025), (0.04, 0.06), (0.03, 0.30), (0.04, 0.68)], 20)
    with group("m_champagne"):
        c = (tx - 0.06, ty + 0.06, 0.728)
        lathe("silver", c, [(0, 0), (0.070, 0), (0.072, 0.01), (0.095, 0.17), (0.104, 0.175), (0.104, 0.182), (0.092, 0.180), (0.069, 0.02), (0, 0.02)], 32)
        for s in (-1, 1): tube("silver", [(c[0] + s * 0.092, c[1], c[2] + 0.13), (c[0] + s * 0.125, c[1], c[2] + 0.13), (c[0] + s * 0.125, c[1], c[2] + 0.09), (c[0] + s * 0.088, c[1], c[2] + 0.09)], 0.005)
        for _ in range(26):
            a, r = RNG.uniform(0, 6.28), RNG.uniform(0.0, 0.078)
            box("ice", (c[0] + r * math.cos(a), c[1] + r * math.sin(a), c[2] + RNG.uniform(.145, .175)), (0.026,) * 3, RNG.uniform(0, 3, 3), bevel=0.004)
        bt = (c[0] + 0.012, c[1], c[2] + 0.05); rt = (0.10, 0.20, 0)
        lathe("bottle", bt, [(0, 0), (0.040, 0), (0.042, 0.01), (0.042, 0.15), (0.032, 0.19), (0.016, 0.225), (0.015, 0.27)], 24, rt)
        lathe("gold", bt, [(0.0175, 0.215), (0.0165, 0.285), (0.019, 0.29), (0.019, 0.305), (0, 0.312)], 20, rt)
    for i, (x, y) in enumerate(((0.12, -0.10), (0.02, -0.19))):
        with group(f"m_glass{i}"):
            c = (tx + x, ty + y, 0.722)
            lathe("glass", c, [(0, 0), (0.032, 0.001), (0.004, 0.006), (0.0035, 0.09), (0.018, 0.115), (0.024, 0.16), (0.020, 0.215)], 24)
            lathe("champagne", c, [(0, 0.10), (0.016, 0.116), (0.0222, 0.158), (0.0215, 0.185), (0, 0.185)], 20)
    for i, (x, y, m, m2) in enumerate(((-0.24, -0.12, "redpaint", "gold"), (-0.20, 0.24, "bluepaint", "gold"))):
        with group(f"m_hat{i}"): hat((tx + x, ty + y, 0.722), m, m2)
    # window seat
    box("trim", (-1.8, 2.76, 0.20), (2.24, 0.46, 0.40), bevel=0.012, grain="x")
    for i in range(3): box("trim", (-2.52 + i * 0.72, 2.525, 0.21), (0.62, 0.02, 0.28), bevel=0.008, grain="x")
    box("velvet", (-1.8, 2.76, 0.45), (2.20, 0.46, 0.11), bevel=0.04, seg=4)
    for i, (m, x, r) in enumerate((("rust", -2.66, 0.25), ("linen", -2.36, -0.15), ("mustard", -0.98, -0.2))):
        with group(f"m_pillow{6 + i}"): cushion(m, (x, 2.80, 0.69), (0.42, 0.42, 0.16), (1.22, 0, r))
    with group("m_book90"): book((-1.72, 2.70, 0.522), 0.4, "bluepaint", 0.15, 0.21, 0.032)


def hat(c, m, m2):
    cyl(m, (c[0], c[1], c[2] + 0.09), 0.055, 0.18, 0.002, seg=24)
    for k in range(5):
        z = 0.02 + k * 0.034; r = 0.0555 * (1 - z / 0.18)
        for a in range(max(3, 8 - k * 2)): sphere(m2, (c[0] + r * math.cos(a * 6.28 / max(3, 8 - k * 2) + k), c[1] + r * math.sin(a * 6.28 / max(3, 8 - k * 2) + k), c[2] + z), 0.006, 6, 5)
    sphere(m2, (c[0], c[1], c[2] + 0.185), 0.015, 10, 8)


def tree():
    c = Vector((2.78, -1.88, 0)); H = 2.0
    cyl("bark", c + Vector((0, 0, 0.25)), 0.035, 0.5, seg=10); cyl("redpaint", c + Vector((0, 0, 0.11)), 0.13, 0.22, 0.16, seg=24, bevel=0.01)
    P, D = [], []
    for i in range(1150):
        t = RNG.random() ** 0.62; z = 0.30 + (1 - t) * (H - 0.34)
        r = 0.56 * t * (0.82 + 0.18 * math.sin(z * 34)) * RNG.uniform(0.45, 1) ** 0.5
        a = RNG.uniform(0, 6.283)
        P.append(c + Vector((r * math.cos(a), r * math.sin(a), z))); D.append((math.cos(a), math.sin(a), -0.10 + RNG.normal(0, .3)))
    twigs("fir", P, D, 0.17, 14, 0.0045)
    for i in range(70):
        t = i / 70; a = i * 1.05; z = 0.36 + t * (H - 0.48); r = 0.60 * (1 - t) + 0.045
        sphere("bulb", c + Vector((r * math.cos(a), r * math.sin(a), z)), 0.010, 8, 6)
    cols = ["red", "gold", "silver", "gold", "red", "bluepaint"]
    for i in range(38):
        t = i / 38; a = i * 2.4 + 0.4; z = 0.40 + t * (H - 0.62); r = 0.57 * (1 - t) + 0.05; q = RNG.uniform(0.026, 0.042) * (1 - t * 0.35)
        p = c + Vector((r * math.cos(a), r * math.sin(a), z)); sphere(cols[i % 6], p, q, 16, 12); cyl("gold", p + Vector((0, 0, q + 0.004)), 0.006, 0.010, seg=8)
    vs = []
    for i in range(10):
        a = i * math.pi / 5 + math.pi / 2; r = 0.10 if i % 2 == 0 else 0.042; vs.append((r * math.cos(a), 0, r * math.sin(a)))
    vs += [(0, 0.022, 0), (0, -0.022, 0)]
    mesh("bulb", vs, [(i, (i + 1) % 10, 10) for i in range(10)] + [((i + 1) % 10, i, 11) for i in range(10)], c + Vector((0, 0, H + 0.07)), (0, 0, -0.7), smooth=False)
    for i, (x, y, s, m, m2, r) in enumerate(((-0.55, 0.32, (0.26, 0.22, 0.20), "velvet", "gold", 0.3), (-0.62, -0.10, (0.20, 0.30, 0.14), "redpaint", "creamballoon", -0.2),
                                           (-0.34, 0.60, (0.18, 0.18, 0.26), "ochre", "redpaint", 0.7), (-0.56, 0.31, (0.15, 0.13, 0.10), "redpaint", "gold", 0.8))):
        with group(f"m_gift{i}", (c.x + x, c.y + y, 0.20 if i == 3 else 0), r):
            z = s[2] / 2; box(m, (0, 0, z), s, bevel=0.004, grain=None)
            box(m2, (0, 0, z), (s[0] + 0.003, 0.024, s[2] + 0.003), bevel=0); box(m2, (0, 0, z), (0.024, s[1] + 0.003, s[2] + 0.003), bevel=0)
            for q in (-1, 1): tube(m2, [(0, 0, s[2]), (q * 0.03, 0.012, s[2] + 0.035), (q * 0.062, 0.02, s[2] + 0.025), (q * 0.04, 0.008, s[2] + 0.004), (0, 0, s[2])], 0.006, 6)


def lights_and_party():
    # chandelier: a brass ring with six lamps
    c = Vector((0.35, 0.08, 2.62))
    cyl("brass", c + Vector((0, 0, 0.74)), 0.008, 1.30, seg=10); cyl("brass", (c.x, c.y, 3.96), 0.06, 0.03, bevel=0.008)
    ring = [c + Vector((0.42 * math.cos(a), 0.42 * math.sin(a), 0)) for a in np.linspace(0, 2 * math.pi, 49)[:-1]]
    tube("brass", ring, 0.013, 10, True); sphere("brass", c + Vector((0, 0, 0.10)), 0.045)
    for i in range(6):
        a = i * math.pi / 3; d = Vector((math.cos(a), math.sin(a), 0)); p = c + d * 0.42
        tube("brass", [c + Vector((0, 0, 0.10)), c + d * 0.2 + Vector((0, 0, 0.02)), p], 0.007)
        cyl("brass", p + Vector((0, 0, 0.03)), 0.024, 0.05, 0.030, seg=16); sphere("lampbulb", p + Vector((0, 0, 0.10)), 0.050, 18, 12)
    # fairy lights along the trusses and around the gable window
    runs = []
    for y in (-1.10, 1.05):
        xs = np.linspace(-3.4, 3.4, 6)
        runs += [catenary((xs[i], y, 2.51), (xs[i + 1], y, 2.51), 0.14, 13) for i in range(5)]
    runs += [catenary((-2.5, 2.93, 2.72), (0, 2.93, 4.02), 0.03, 15), catenary((0, 2.93, 4.02), (2.5, 2.93, 2.72), 0.03, 15)]
    for r in runs:
        tube("black", r, 0.0028, 4)
        for p in r[1:-1]: sphere("bulb", p - Vector((0, 0, 0.016)), 0.0125, 8, 6)
    # paper pennants over the bed
    line = catenary((-3.3, -2.86, 2.18), (0.7, -2.86, 2.28), 0.18, 27); tube("creamballoon", line, 0.003, 4)
    for i, p in enumerate(line[1:-1]):
        m = ["redpaint", "ochre", "creamballoon", "velvet"][i % 4]
        mesh(m, [p + Vector((-0.055, 0, 0)), p + Vector((0.055, 0, 0)), p + Vector((0, 0.012, -0.15)), p + Vector((-0.055, -0.003, 0)), p + Vector((0.055, -0.003, 0)), p + Vector((0, 0.009, -0.15))], [(0, 1, 2), (5, 4, 3)], smooth=False)
    # balloons
    for i, (x, y, z, m) in enumerate(((-2.62, -0.55, 2.40, "goldballoon"), (-2.36, -0.30, 2.58, "creamballoon"), (-2.66, -0.12, 2.32, "pinkballoon"), (-2.28, -0.66, 2.66, "pinkballoon"), (2.52, 2.30, 2.30, "goldballoon"), (2.80, 2.05, 2.16, "creamballoon"))):
        with group(f"m_balloon{i}"):
            lathe(m, (x, y, z), [(0, -0.185), (0.016, -0.186), (0.010, -0.170), (0.05, -0.13), (0.10, -0.06), (0.128, 0.02), (0.118, 0.09), (0.075, 0.14), (0, 0.16)], 26, angle=180)
            tube("creamballoon", [(x, y, z - 0.18), (x + 0.02, y + 0.01, z - 0.45), (x - 0.015, y, z - 0.75), (x + 0.01, y - 0.01, z - 1.0)], 0.0016, 4)
    # switch plate and red button
    box("brass", (-0.10, 2.990, 1.22), (0.095, 0.012, 0.145), bevel=0.004)
    for z in (1.17, 1.27): cyl("brass", (-0.10, 2.982, z), 0.006, 0.006, seg=12, rot=(math.pi / 2, 0, 0))
    cyl("black", (-0.10, 2.984, 1.22), 0.017, 0.012, seg=20, rot=(math.pi / 2, 0, 0))
    with group("i_lever", pivot=(-0.10, 2.984, 1.22)):
        cyl("brass", (-0.10, 2.955, 1.22), 0.0065, 0.055, 0.009, seg=14, rot=(math.pi / 2, 0, 0)); sphere("brass", (-0.10, 2.926, 1.22), 0.0115, 12, 10)
    box("walnut", (2.86, 2.982, 1.36), (0.40, 0.03, 0.56), bevel=0.012); cyl("brass", (2.86, 2.955, 1.25), 0.092, 0.03, seg=40, rot=(math.pi / 2, 0, 0), bevel=0.008)
    cyl("black", (2.86, 2.938, 1.25), 0.070, 0.012, seg=36, rot=(math.pi / 2, 0, 0))
    with group("i_button"):
        lathe("red", (2.86, 2.940, 1.25), [(0.060, 0), (0.060, 0.022), (0.054, 0.034), (0.030, 0.042), (0, 0.044)], 36, rot=(math.pi / 2, 0, 0))
    # coat hooks and coats by the entrance
    box("walnut", (1.02, -2.965, 1.70), (0.80, 0.03, 0.09))
    for i in range(4):
        x = 0.74 + i * 0.19; tube("brass", [(x, -2.95, 1.70), (x, -2.90, 1.69), (x, -2.885, 1.72)], 0.006)
    with group("m_scarf"):
        tube("redknit", [(0.93, -2.90, 1.10), (0.925, -2.895, 1.45), (0.935, -2.885, 1.72), (0.955, -2.875, 1.40), (0.96, -2.87, 1.02)], [0.05, 0.045, 0.03, 0.045, 0.05], 10)
    with group("m_hatwool"):
        lathe("mustard", (1.31, -2.86, 1.58), [(0.10, 0), (0.108, 0.02), (0.100, 0.05), (0.09, 0.11), (0.05, 0.16), (0, 0.17)], 22); sphere("creamballoon", (1.31, -2.86, 1.775), 0.038, 12, 8)


def balcony():
    y0, y1, x0, x1 = 3.26, 5.00, -3.2, 3.3
    box("deck", ((x0 + x1) / 2, (y0 + y1) / 2, -0.05), (x1 - x0, y1 - y0, 0.07), bevel=0.004, grain="x")
    box("beam", ((x0 + x1) / 2, y1 - 0.02, -0.12), (x1 - x0 + 0.1, 0.12, 0.24), bevel=0.01)
    for x in np.linspace(x0 + 0.1, x1 - 0.1, 5): box("beam", (x, (y0 + y1) / 2, -0.16), (0.12, y1 - y0, 0.16))
    def rail(a, b):
        a, b = Vector(a), Vector(b); L = (b - a).length; an = math.atan2(b.y - a.y, b.x - a.x); m = (a + b) / 2; al = (0, 0, an)
        box("walnut", m + Vector((0, 0, 1.02)), (L, 0.12, 0.05), al, bevel=0.012); box("walnut", m + Vector((0, 0, 0.14)), (L, 0.06, 0.06), al)
        n = round(L / 0.135)
        for i in range(n):
            p = a.lerp(b, (i + 0.5) / n)
            lathe("walnut", (p.x, p.y, 0.16), [(0.020, 0), (0.020, 0.10), (0.012, 0.14), (0.028, 0.30), (0.030, 0.42), (0.013, 0.60), (0.012, 0.66), (0.020, 0.70), (0.020, 0.84)], 8)
        # snow lying on the handrail
        N = int(L / 0.05); vs, fs = [], []
        for i in range(N + 1):
            p = a.lerp(b, i / N); nrm = Vector((-math.sin(an), math.cos(an), 0)); h = 0.045 + 0.016 * math.sin(i * 0.37 + L) + 0.010 * math.sin(i * 0.9)
            for k in range(7):
                q = math.pi * k / 6; vs.append(p + nrm * math.cos(q) * 0.062 + Vector((0, 0, 1.043 + math.sin(q) ** 0.7 * h)))
        for i in range(N):
            for k in range(6): c = i * 7 + k; fs.append((c, c + 1, c + 8, c + 7))
        fs += [tuple(range(7)), tuple(N * 7 + k for k in range(7))]
        mesh("snow", vs, fs, angle=180)
    f = y1 - 0.06
    rail((x0 + 0.06, f, 0), (x1 - 0.06, f, 0)); rail((x0 + 0.06, y0, 0), (x0 + 0.06, f, 0)); rail((x1 - 0.06, y0, 0), (x1 - 0.06, f, 0))
    for x in (x0 + 0.06, 0.05, x1 - 0.06):
        box("walnut", (x, f, 0.56), (0.11, 0.11, 1.14), bevel=0.012); sphere("snow", (x, f, 1.13), (0.072, 0.072, 0.055), 14, 10)
    # drifts
    for (x, y, sx, sy, sz) in ((x0 + 0.35, f - 0.05, 0.75, 0.20, 0.10), (x1 - 0.35, f - 0.05, 0.6, 0.24, 0.13), (-0.8, f, 1.0, 0.13, 0.06), (1.2, f, 0.9, 0.12, 0.05), (x0 + 0.12, 3.9, 0.17, 0.6, 0.08), (x1 - 0.12, 3.8, 0.16, 0.5, 0.07)):
        sphere("snow", (x, y, -0.02), (sx, sy, sz), 24, 10)
    # fairy lights on the front rail
    r = []
    xs = np.linspace(x0 + 0.06, x1 - 0.06, 6)
    for i in range(5): r += catenary((xs[i], f - 0.075, 0.98), (xs[i + 1], f - 0.075, 0.98), 0.16, 12)
    tube("black", r, 0.003, 4)
    for p in r[::1]: sphere("bulb", p - Vector((0, 0, 0.016)), 0.0125, 8, 6)
    # eaves with snow and icicles
    for s in (-1, 1):
        L = 4.55 / math.cos(SL); cx = s * 2.05
        box("deck", (cx, 3.55, roof(2.05) + 0.17), (L, 1.0, 0.07), (0, s * SL, 0), grain="x"); box("snow", (cx, 3.50, roof(2.05) + 0.30), (L + 0.06, 1.06, 0.20), (0, s * SL, 0), bevel=0.07, seg=4)
        box("trim", (cx, 4.06, roof(2.05) + 0.15), (L, 0.05, 0.17), (0, s * SL, 0), bevel=0.012)
        for i in range(24):
            x = s * (0.12 + i * 0.185 + RNG.uniform(-.05, .05)); l = RNG.uniform(0.06, 0.30)
            cyl("ice", (x, 4.05 + RNG.uniform(-.02, .02), roof(x) + 0.07 - l / 2), 0.0015, l, 0.013, seg=7)
    # lantern, pots, bench with blanket
    for x in (2.92, -0.12):
        c = Vector((x, 4.62 if x > 0 else 3.42, -0.015))
        box("iron", c + Vector((0, 0, 0.015)), (0.17, 0.17, 0.03)); box("iron", c + Vector((0, 0, 0.30)), (0.17, 0.17, 0.02)); cyl("iron", c + Vector((0, 0, 0.355)), 0.115, 0.09, 0.02, seg=4, rot=(0, 0, math.pi / 4))
        for a in (-1, 1):
            for b in (-1, 1): box("iron", c + Vector((a * 0.072, b * 0.072, 0.16)), (0.012, 0.012, 0.28), bevel=0.002)
        cyl("china", c + Vector((0, 0, 0.09)), 0.032, 0.12, bevel=0.004); sphere("flame", c + Vector((0, 0, 0.178)), (0.011, 0.011, 0.028), 10, 8)
    for x, y in ((-2.82, 3.62), (2.86, 3.60)):
        cyl("leather", (x, y, 0.12), 0.13, 0.28, 0.17, seg=24, bevel=0.012)
        P, D = [], []
        for i in range(330):
            t = RNG.random() ** 0.6; a = RNG.uniform(0, 6.283); z = 0.28 + (1 - t) * 0.92; q = 0.27 * t * RNG.uniform(0.5, 1)
            P.append((x + q * math.cos(a), y + q * math.sin(a), z)); D.append((math.cos(a), math.sin(a), 0.1))
        twigs("fir", P, D, 0.12, 12, 0.004)
        for i in range(34):
            t = i / 34; a = i * 1.3; q = 0.31 * (1 - t) + 0.02; sphere("bulb", (x + q * math.cos(a), y + q * math.sin(a), 0.32 + t * 0.90), 0.010, 8, 6)
    # telescope aimed at the mountain
    with group("m_telescope", (-1.25, 4.35, -0.015)):
        for a in range(3):
            q = a * 2.094 + 0.52; tube("walnut", [(0.02 * math.cos(q), 0.02 * math.sin(q), 1.12), (0.30 * math.cos(q), 0.30 * math.sin(q), 0)], [0.018, 0.013])
        cyl("brass", (0, 0, 1.15), 0.035, 0.09, bevel=0.008)
        rt = (-math.pi / 2 + 0.20, 0, -0.16)
        q = Euler(rt).to_matrix() @ Vector((0, 0, 1)); m = Vector((0, 0, 1.24))
        lathe("brass", m, [(0, -0.42), (0.020, -0.42), (0.020, -0.34), (0.026, -0.34), (0.026, -0.20), (0.034, -0.20), (0.034, 0.02), (0.045, 0.03), (0.045, 0.45), (0.052, 0.46), (0.052, 0.52), (0.044, 0.52), (0.042, 0.46), (0, 0.45)], 24, rt)
        lathe("leather", m, [(0.0355, -0.18), (0.0355, 0.01)], 24, rt)


def build():
    start()
    for f in (shell, fireplace, bed, desk, bookcase, seating, tree, lights_and_party, balcony): f()
    objs = join_all()
    unwrap(objs, boost={"static_paper": 0.8, "static_ceiling": 0.7, "static_siding": 0.5, "static_panel": 0.8, "static_deck": 0.8, "static_fir": 0.25,
                        "static_black": 0.3, "static_floor": 1.25, "static_bark": 0.6, "static_ice": 0.3, "m_telescope": 0.7, "static_linen": 1.7, "m_balloon": 1.6, "m_pillow": 1.3, "m_ledger": 1.5})
    export("room", objs)
    write_materials()

    # --- lights. A: moon and sky, B: fire and fairy lights, C: the lamps on the switch
    for o in objs:
        o.visible_shadow = True
    for m in ("glass", "champagne", "bulb", "lampbulb", "flame"):
        o = bpy.data.objects.get(f"static_{m}")
        if o: o.visible_shadow = o.visible_diffuse = False
    # Glass inside movable objects is see-through for the bake.
    for m in ("glass", "lampbulb", "champagne"):
        nt = material(m).node_tree; t = nt.nodes.new("ShaderNodeBsdfTransparent"); nt.links.new(t.outputs[0], nt.nodes["Material Output"].inputs[0])
    d = Vector((-34, 176, 52)).normalized()
    light("SUN", (0, 0, 0), (0.62, 0.76, 1.0), 1.5, 0.03, "A", rot=d.to_track_quat("Z", "Y").to_euler())
    bpy.ops.mesh.primitive_plane_add(size=160, location=(0, 60, -4.5)); g = bpy.context.object; g.name = "bounce"; g.data.materials.append(material("snow"))
    light("POINT", (2.98, 0.2, 0.42), (1.0, 0.46, 0.14), 46, 0.10, "B"); light("POINT", (2.95, 0.02, 0.34), (1.0, 0.40, 0.10), 22, 0.07, "B"); light("POINT", (2.95, 0.40, 0.34), (1.0, 0.40, 0.10), 22, 0.07, "B")
    fairy = (1.0, 0.60, 0.26)
    for y in (-1.10, 1.05):
        for x in np.linspace(-3.0, 3.0, 11): light("POINT", (x, y, 2.40), fairy, 0.9, 0.05, "B")
    for x in np.linspace(-2.1, 2.1, 7): light("POINT", (x, 2.86, 3.98 - abs(x) * 0.5), fairy, 0.7, 0.05, "B")
    for i in range(14): a = i * 2.4; t = i / 14; light("POINT", (2.78 + (0.72 * (1 - t) + .06) * math.cos(a), -1.88 + (0.72 * (1 - t) + .06) * math.sin(a), 0.4 + t * 1.6), fairy, 0.8, 0.04, "B")
    for y in np.linspace(-0.7, 1.1, 7): light("POINT", (2.47, y, 1.18), fairy, 0.35, 0.04, "B")
    for y in (-0.66, -0.56, 1.13): light("POINT", (2.70, y, 1.60), (1, .6, .25), 0.9, 0.03, "B")
    for x in np.linspace(-3.0, 3.1, 13): light("POINT", (x, 4.80, 0.86), fairy, 0.7, 0.05, "B")
    for x, y in ((2.92, 4.62), (-0.12, 3.42)): light("POINT", (x, y, 0.17), (1, .58, .22), 3.0, 0.03, "B")
    for x, y in ((-2.82, 3.62), (2.86, 3.60)):
        for i in range(5): a = i * 2.5; light("POINT", (x + 0.36 * math.cos(a), y + 0.36 * math.sin(a), 0.4 + i * 0.16), fairy, 0.45, 0.04, "B")
    lamp = (1.0, 0.74, 0.44)
    for i in range(6): a = i * math.pi / 3; light("POINT", (0.35 + 0.42 * math.cos(a), 0.08 + 0.42 * math.sin(a), 2.72), lamp, 15, 0.05, "C")
    for s in (-1, 1): light("POINT", (-1.35 + s * 1.24, -2.78, 0.85), lamp, 11, 0.03, "C")
    light("POINT", (-3.34, 0.83, 1.09), lamp, 22, 0.03, "C")
    bpy.ops.wm.save_as_mainfile(filepath=f"{WORK}/room.blend")


def main():
    cmd = sys.argv[1]
    if cmd == "build": return build()
    bpy.ops.wm.open_mainfile(filepath=f"{WORK}/room.blend")
    if cmd == "bake":
        k = sys.argv[2]; size = int(sys.argv[3]); n = int(sys.argv[4])
        set_lights({k}, (0.020, 0.036, 0.085) if k == "A" else (0, 0, 0))
        bake(f"room_{k}", size, n, {"A": 1.2, "B": 3.0, "C": 3.0}[k])
    else:
        set_lights({"A", "B", "C"}, (0.02, 0.036, 0.085))
        V = {"0": ((0.55, -2.6, 1.6), (0.1, 3, 1.7)), "1": ((2.2, 2.4, 1.6), (-1.6, -2.4, 0.9)), "2": ((-1.6, 2.2, 1.6), (3, -0.6, 1.1)), "3": ((2.4, 4.3, 1.6), (-1.5, 3.8, 1.0)), "4": ((-1.2, 0.2, 1.5), (-3.4, 1.0, 1.1)), "5": ((0.2, 0.2, 1.6), (2.6, -1.5, 0.8))}
        preview(f"{WORK}/p{cmd}.png", *V[cmd], samples=32)


main()
