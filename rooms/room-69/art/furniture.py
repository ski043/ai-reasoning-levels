"""Everything that stands, hangs or lies in the room."""
import math

import bmesh
import numpy as np
from mathutils import Matrix, Vector

from house import (BACK, CEILING, CREAM, FIR, FIR_LIGHT, FRONT, GOLD, INK, IRON, OCHRE, RED, SILVER, W, WHITE, board, cutout, picture,
                   print_uvs, srgb, wall_frame)
from shapes import (TAU, at, ball, bezier, bone, box, cushion, cylinder, emit, group, lathe, loaded, loose, polygon, prism, ring,
                    sheet, tube)

ROSE = srgb("#c9827c")
TEAL = srgb("#2f6573")
SKY = srgb("#7f9cc4")
TAN = srgb("#a56a3a")
ORANGE = srgb("#f08a24")
PIG = srgb("#f2a59c")
BLACK = srgb("#17181b")
WAX = srgb("#f6ecd6")
TABLE = (0.0, 1.35)  # where the globe stands
TABLE_TOP = 0.74
CLOTH = None  # folder with the simulated bedding


def turned_leg(height, thick, place, mat="walnut", tint=(1, 1, 1)):
    p = [(0, 0), (0.5, 0), (0.62, 0.03), (0.5, 0.07), (0.34, 0.10), (0.44, 0.35), (0.72, 0.62), (0.82, 0.76), (0.55, 0.84), (0.88, 0.88), (0.88, 1.0), (0, 1.0)]
    lathe([(r * thick, y * height) for r, y in p], mat, tint, place, sides=20)


def bed():
    arch = [(-1.06, 0.12), (1.06, 0.12), (1.06, 0.98)] + [(1.06 * math.cos(a), 0.98 + 0.27 * math.sin(a) ** 0.8) for a in np.linspace(0.12, math.pi - 0.12, 26)] + [(-1.06, 0.98)]
    prism(arch, 0.05, "walnut", place=at(0, 0, -2.955), bevel=0.012, grain="x")
    inner = [(-0.95, 0.5), (0.95, 0.5), (0.95, 0.93)] + [(0.95 * math.cos(a), 0.93 + 0.22 * math.sin(a) ** 0.8) for a in np.linspace(0.12, math.pi - 0.12, 26)] + [(-0.95, 0.93)]
    prism(inner, 0.07, "damask", OCHRE, at(0, 0, -2.925), bevel=0.022, grain="x")
    for x in np.linspace(-0.9, 0.9, 13):  # upholstery nails
        ball(0.008, "brass", GOLD, at(x, 0.52, -2.888), sides=10)
    for side in (-1, 1):
        box((0.045, 0.26, 2.2), "walnut", place=at(side * 0.985, 0.30, -1.82), bevel=0.008)
        turned_leg(0.70, 0.055, at(side * 0.985, 0, -0.695))
        ball(0.045, "walnut", place=at(side * 0.985, 0.735, -0.695), sides=20)
    foot = [(-0.96, 0.17), (0.96, 0.17), (0.96, 0.50)] + [(0.96 * math.cos(a), 0.50 + 0.10 * math.sin(a)) for a in np.linspace(0.05, math.pi - 0.05, 24)] + [(-0.96, 0.50)]
    prism(foot, 0.038, "walnut", place=at(0, 0, -0.695), bevel=0.009, grain="x")
    cushion((1.88, 0.24, 2.14), "linen", WHITE, at(0, 0.455, -1.82), puff=0.1, cuts=7, grain="z")
    with group(density=1.3):
        for name in ("pillow1", "pillow2"):
            with loose(name):
                loaded(CLOTH / f"{name}.npz", "linen", WHITE)
        for name, x, turn in (("pillow3", -0.36, 12), ("pillow4", 0.42, -9)):
            with loose(name):
                source = Matrix.Translation((x, 0.80, -2.30)) @ at(turn=turn, tilt=-8, size=0.66) @ Matrix.Translation((0.485, -0.86, 2.57))
                loaded(CLOTH / "pillow1.npz", "damask", ROSE if x < 0 else SKY, source)
        with loose("duvet"):
            loaded(CLOTH / "duvet.npz", "linen", WHITE)
        with loose("throw"):
            loaded(CLOTH / "throw.npz", "plaid", WHITE)


def table_lamp(place, base="porcelain", tint=TEAL, tall=0.36):
    with group(place=place):
        lathe([(0, 0), (0.062, 0), (0.066, 0.008), (0.060, 0.016), (0.030, 0.026), (0.026, 0.040), (0.050, 0.075), (0.058, 0.115), (0.044, 0.160), (0.018, 0.190), (0.014, 0.205), (0, 0.205)],
              base, tint, sides=32)
        cylinder(0.009, tall - 0.20, "brass", GOLD, at(0, 0.20), sides=14)
        ball(0.028, "bulb", (1.0, 0.78, 0.50), at(0, tall + 0.03), sides=16)
        y0, y1 = tall - 0.07, tall + 0.12
        profile = [(0.150, y0), (0.092, y1), (0.090, y1), (0.148, y0), (0.150, y0)]
        lathe(profile, "shade", (1.0, 0.80, 0.56), sides=40, smooth=60)
        for r, y in ((0.1495, y0), (0.0915, y1)):
            ring(r, 0.0032, "brass", GOLD, at(0, y), sides=40, tube_sides=8)


LAMPS = []  # positions of the lights inside the lamps


def nightstands():
    for side in (-1, 1):
        with group(place=at(side * 1.40, 0, -2.74)):
            box((0.48, 0.030, 0.42), "walnut", place=at(0, 0.61), bevel=0.010, segments=3)
            box((0.44, 0.30, 0.38), "walnut", place=at(0, 0.445), bevel=0.005)
            box((0.38, 0.20, 0.014), "walnut", place=at(0, 0.46, 0.193), bevel=0.006, grain="x")
            ball(0.016, "brass", GOLD, at(0, 0.46, 0.212), sides=16)
            for x in (-0.19, 0.19):
                for z in (-0.15, 0.15):
                    cylinder(0.013, 0.30, "walnut", place=at(x, 0, z), top=0.021, sides=14, grain="y")
        table_lamp(at(side * 1.42, 0.625, -2.80))
        LAMPS.append((side * 1.42, 0.625 + 0.39, -2.80))
    with loose("book_bed"):
        with group(place=at(1.29, 0.625, -2.64, turn=24)):
            book(0.125, 0.185, 0.026, "book3", srgb("#24406b"))
    with group(place=at(-1.28, 0.625, -2.63)):
        tumbler(0.031, 0.095)


def book(width, height, thick, cover, spine):
    """Lies on its back, cover upwards."""
    box((width, 0.0035, height), "leather", spine, at(0, 0.00175), bevel=0.0012)
    box((width - 0.006, thick - 0.007, height - 0.010), "paper", CREAM, at(0.001, thick / 2), bevel=0.0008)
    box((width, 0.0035, height), "leather", spine, at(0, thick - 0.00175), bevel=0.0012)
    box((0.004, thick, height), "leather", spine, at(-width / 2 + 0.001, thick / 2), bevel=0.0016)
    picture(width - 0.004, height - 0.004, cover, at(0.001, thick + 0.0004, 0, tilt=-90))


def tumbler(radius, height):
    with group(layer="glass"):
        t = 0.002
        lathe([(0, 0), (radius * 0.86, 0), (radius, height), (radius - t, height), (radius * 0.86 - t, 0.008), (0, 0.008)], "glass", (1, 1, 1), sides=28)
        lathe([(0, 0.0085), (radius * 0.86 - 2 * t, 0.0085), (radius * 0.95 - 2 * t, height * 0.7), (0, height * 0.7)], "glass", (0.92, 0.97, 1.0), sides=28)


def log(length, radius, place, seed, mat="ember", tint=(0.12, 0.08, 0.06)):
    rng = np.random.default_rng(seed)
    a, b = rng.uniform(0, 6, 2)
    wave = lambda t, y: 1 + 0.10 * math.sin(3 * t + a) + 0.06 * math.sin(7 * t + b + y * 20)
    lathe([(radius, 0), (radius * 1.03, length * 0.3), (radius * 0.97, length * 0.7), (radius, length)], mat, tint, place, sides=18, wave=wave, closed=False, smooth=70)
    for y, flip in ((0.0, 1), (length, 0)):
        lathe([(radius * 1.0, 0), (0, 0.002)] if not flip else [(0, -0.002), (radius * 1.0, 0)], "maple" if mat != "ember" else mat, (0.9, 0.75, 0.6) if mat != "ember" else (0.25, 0.14, 0.09), place @ at(0, y), sides=18, wave=wave, closed=False)


def fireplace():
    marble = srgb("#e9e3da")
    with group(place=wall_frame("left") @ at(3.6)):
        for side in (-1, 1):
            box((0.30, 1.0, 0.20), "marble", marble, at(side * 0.61, 0.50, 0.10), bevel=0.008, grain="y")
            box((0.20, 0.66, 0.02), "marble", marble, at(side * 0.61, 0.50, 0.206), bevel=0.0095, segments=2, grain="y")
            box((0.33, 0.11, 0.23), "marble", marble, at(side * 0.61, 0.055, 0.115), bevel=0.010, segments=3)
            box((0.33, 0.09, 0.235), "marble", marble, at(side * 0.61, 0.955, 0.1175), bevel=0.014, segments=3)
            lathe([(0, 0), (0.055, 0), (0.05, 0.010), (0.03, 0.014), (0.022, 0.022), (0, 0.022)], "marble", marble, at(side * 0.61, 0.76, 0.214, tilt=90), sides=24)
        box((0.94, 0.26, 0.17), "marble", marble, at(0, 0.87, 0.085), bevel=0.008)
        box((0.80, 0.15, 0.02), "marble", marble, at(0, 0.88, 0.176), bevel=0.0095)
        box((1.72, 0.045, 0.32), "marble", marble, at(0, 1.022, 0.16), bevel=0.012, segments=3)
        box((1.60, 0.03, 0.27), "marble", marble, at(0, 0.990, 0.135), bevel=0.010, segments=3)
        box((1.76, 0.03, 0.62), "marble", marble, at(0, 0.015, 0.31), bevel=0.008)
        # the opening, going back into the chimney
        soot = (0.055, 0.045, 0.042)
        w, h, d, back, front = 0.47, 0.74, 0.28, 0.34, 0.03  # it begins inside the marble, whose edges are round
        with group(density=0.6):
            polygon([(-back, 0.03, -d), (back, 0.03, -d), (back, h + 0.2, -d + 0.12), (-back, h + 0.2, -d + 0.12)], "stucco", soot)
            polygon([(-w, 0.03, front), (-back, 0.03, -d), (-back, h + 0.2, -d + 0.12), (-w, h + 0.2, front)], "stucco", soot)
            polygon([(w, 0.03, front), (back, 0.03, -d), (back, h + 0.2, -d + 0.12), (w, h + 0.2, front)][::-1], "stucco", soot)
            polygon([(-w, 0.031, 0.012), (w, 0.031, 0.012), (back, 0.031, -d), (-back, 0.031, -d)], "stucco", (0.10, 0.08, 0.075))
            polygon([(-w, h + 0.2, front), (-back, h + 0.2, -d + 0.12), (back, h + 0.2, -d + 0.12), (w, h + 0.2, front)], "stucco", (0.02, 0.02, 0.02))
        for x in np.linspace(-0.24, 0.24, 7):
            tube([(x, 0.13, 0.02), (x, 0.125, -0.27)], 0.008, "iron", IRON, sides=8)
        for z in (0.015, -0.25):
            tube([(-0.28, 0.12, z), (0.28, 0.12, z)], 0.010, "iron", IRON, sides=8)
        for side in (-1, 1):
            tube([(side * 0.27, 0.03, 0.05), (side * 0.27, 0.13, 0.03), (side * 0.27, 0.36, 0.03)], 0.011, "iron", IRON, sides=10)
            lathe([(0, 0), (0.016, 0.002), (0.012, 0.012), (0.026, 0.030), (0.028, 0.045), (0.016, 0.065), (0.007, 0.078), (0, 0.082)], "brass", GOLD, at(side * 0.27, 0.355, 0.03), sides=20)
        for k, (x, y, z, yaw, roll, length, r) in enumerate([(-0.25, 0.185, -0.17, 92, 0, 0.50, 0.050), (-0.24, 0.180, -0.055, 86, 0, 0.47, 0.046), (-0.17, 0.262, -0.12, 78, 8, 0.38, 0.043), (0.16, 0.20, -0.02, -62, 42, 0.30, 0.034)]):
            log(length, r, at(x, y, z) @ at(turn=yaw - 90, roll=-90 + roll), k)
        for x in (-0.2, -0.05, 0.12, 0.2, 0.02, -0.12):
            ball(0.03, "ember", (0.3, 0.12, 0.06), at(x, 0.05, -0.12 + 0.3 * abs(x), size=(1, 0.6, 1)), sides=10)
        # on the mantelpiece
        for x in (-0.66, 0.70):
            candlestick(at(x, 1.045, 0.15))
        with loose("photo"):
            with group(place=at(0.36, 1.045, 0.11, turn=-9, tilt=-9)):
                board(0.115, 0.145, "photo", at(0, 0.088), frame=0.014, back="brass", tint=GOLD)
        with loose("hat_mantel"):
            party_hat(at(-0.34, 1.045, 0.15), (GOLD, srgb("#2b3f7a")))
        for k, (x, z) in enumerate([(-0.06, 0.16), (0.035, 0.19), (0.0, 0.10)]):
            with loose(f"tangerine{k + 1}"):
                tangerine(at(x, 1.045, z, turn=k * 80))
        # tools and firewood beside it
        with group(place=at(-1.05, 0.0, 0.18)):
            cylinder(0.085, 0.018, "iron", IRON, sides=24)
            tube([(0, 0.01, 0), (0, 0.62, 0)], 0.008, "iron", IRON, sides=10)
            ring(0.05, 0.006, "iron", IRON, at(0, 0.56), sides=20, tube_sides=8)
            ball(0.018, "brass", GOLD, at(0, 0.635), sides=16)
            for x, z in ((0.05, 0), (-0.05, 0), (0, 0.05)):
                tube([(x, 0.06, z), (x, 0.60, z)], 0.005, "iron", IRON, sides=8)
                ball(0.012, "brass", GOLD, at(x, 0.605, z), sides=12)
    FIRE.append((-W - 0.10, 0.34, -0.6))


FIRE = []
CANDLES = []


def candlestick(place, mat="brass", tint=GOLD):
    with group(place=place):
        lathe([(0, 0), (0.042, 0), (0.044, 0.006), (0.030, 0.014), (0.010, 0.022), (0.008, 0.060), (0.014, 0.070), (0.008, 0.080), (0.009, 0.115), (0.022, 0.122), (0.022, 0.128), (0.014, 0.130), (0, 0.130)], mat, tint, sides=24)
        cylinder(0.0105, 0.13, "porcelain", WAX, at(0, 0.128), sides=16)
        cylinder(0.0012, 0.010, "bakelite", BLACK, at(0, 0.257), sides=6)
    p = (place if isinstance(place, Matrix) else Matrix()) @ Vector((0, 0.27, 0))
    from shapes import STATE
    CANDLES.append(tuple(STATE["place"] @ p))


def party_hat(place, colors, height=0.19, radius=0.068):
    with group(place=place):
        bands = 7
        for k in range(bands):
            a, b = k / bands, (k + 1) / bands
            lathe([(radius * (1 - a), height * a), (radius * (1 - b) + 1e-7, height * b)], "porcelain", colors[k % 2], sides=36, closed=False)
        lathe([(radius * 0.97, 0.0), (0.0, height * 0.96)][::-1], "matte", CREAM, sides=24, closed=False)
        pompon(at(0, height), 0.017, colors[1])
        ring(radius, 0.003, "wool", CREAM, at(0, 0.002), sides=36, tube_sides=6)


def pompon(place, radius, tint):
    bm = bmesh.new()
    rng = np.random.default_rng(3)
    for _ in range(110):
        d = rng.normal(size=3)
        d = Vector(d / np.linalg.norm(d)) * radius * rng.uniform(0.85, 1.15)
        side = d.orthogonal().normalized() * radius * 0.11
        other = d.cross(side).normalized() * radius * 0.11
        a = [bm.verts.new(v) for v in (side, other - side, -other - side, d)]
        for f in ((0, 1, 3), (1, 2, 3), (2, 0, 3)):
            bm.faces.new([a[i] for i in f])
    emit(bm, "matte", tint, place, closed=False, smooth=5)


def tangerine(place, radius=0.031):
    with group(place=place @ at(0, radius * 0.86)):
        wave = lambda t, y: 1 + 0.012 * math.sin(9 * t)
        rows = 16
        profile = []
        for k in range(rows + 1):
            a = math.pi * k / rows
            dent = 0.12 * math.exp(-((math.pi - a) / 0.35) ** 2) + 0.06 * math.exp(-(a / 0.3) ** 2)
            profile.append((radius * math.sin(a) if 0 < k < rows else 0, -radius * 0.86 * math.cos(a) * (1 - dent)))
        lathe(profile, "leather", ORANGE, sides=28, wave=wave, smooth=90)
        cylinder(0.003, 0.003, "matte", srgb("#5b7a34"), at(0, radius * 0.75), sides=8)


def armchair():
    velvet = dict(mat="velvet", tint=ROSE)
    with loose("armchair", place=at(-1.98, 0, 0.62, turn=-128)):
        cushion((0.66, 0.24, 0.66), place=at(0, 0.29, 0.0), puff=0.2, **velvet)
        cushion((0.52, 0.16, 0.60), place=at(0, 0.455, 0.045), puff=0.9, **velvet)
        cushion((0.60, 0.80, 0.17), place=at(0, 0.76, -0.27, tilt=-11), puff=0.8, cuts=7, **velvet)
        lathe([(0, -0.30), (0.075, -0.298), (0.082, -0.28), (0.082, 0.28), (0.075, 0.298), (0, 0.30)], place=at(0, 1.13, -0.345, roll=90), sides=28, **velvet)
        for s in (-1, 1):
            cushion((0.12, 0.30, 0.62), place=at(s * 0.325, 0.42, 0.03), puff=0.3, **velvet)
            lathe([(0, -0.32), (0.070, -0.318), (0.078, -0.305), (0.078, 0.305), (0.070, 0.318), (0, 0.32)], place=at(s * 0.335, 0.585, 0.02, tilt=90), sides=28, **velvet)
            wing = [(-0.02, 0.55), (0.20, 0.58), (0.23, 0.72), (0.18, 0.92), (0.14, 1.08), (0.06, 1.15), (-0.05, 1.14)]
            prism([(p[0], p[1]) for p in bezier([(*p, 0) for p in wing], 5)], 0.09, place=at(s * 0.30, 0, -0.27, turn=-90 + s * 8), bevel=0.028, **velvet)
            for z in (-0.26, 0.27):
                turned_leg(0.19, 0.034, at(s * 0.27, 0, z))
        for x in np.linspace(-0.27, 0.27, 12):
            ball(0.006, "brass", GOLD, at(x, 0.21, 0.328), sides=8)
    with loose("footstool", place=at(-2.62, 0, -0.36, turn=-118)):
        cushion((0.46, 0.17, 0.34), place=at(0, 0.29), puff=0.9, **velvet)
        for x in (-0.17, 0.17):
            for z in (-0.11, 0.11):
                turned_leg(0.22, 0.028, at(x, 0, z))


def side_table():
    with group(place=at(-2.92, 0, 1.18)):
        cylinder(0.235, 0.022, "walnut", place=at(0, 0.53), bevel=0.008, sides=44)
        lathe([(0, 0), (0.12, 0), (0.125, 0.012), (0.05, 0.035), (0.020, 0.06), (0.018, 0.22), (0.030, 0.26), (0.018, 0.30), (0.020, 0.48), (0.055, 0.53), (0, 0.53)], "walnut", sides=28)
    with group(place=at(-2.95, 0.552, 1.14)):
        with loose("book1"):
            with group(place=at(0, 0, 0, turn=14)):
                book(0.15, 0.215, 0.034, "book1", srgb("#7c2f2a"))
        with loose("book2"):
            with group(place=at(0.006, 0.0345, 0.004, turn=-9)):
                book(0.135, 0.195, 0.027, "book2", srgb("#2e5c4e"))
        with loose("hat_books"):
            party_hat(at(0.0, 0.062, 0.0, turn=40, roll=7), (ROSE, WHITE), 0.17, 0.062)


def gramophone():
    with group(place=at(-3.20, 0, 2.28, turn=52)):
        box((0.60, 0.62, 0.46), "walnut", place=at(0, 0.37, 0), bevel=0.008, grain="y")
        box((0.64, 0.028, 0.50), "walnut", place=at(0, 0.694, 0), bevel=0.010, segments=3)
        for x in (-0.145, 0.145):
            box((0.26, 0.50, 0.014), "walnut", place=at(x, 0.38, 0.234), bevel=0.006, grain="y")
            ball(0.012, "brass", GOLD, at(x * 0.24, 0.40, 0.25), sides=14)
        for x in (-0.26, 0.26):
            for z in (-0.19, 0.19):
                turned_leg(0.07, 0.03, at(x, 0, z))
        with group(place=at(0, 0.708, 0)):
            box((0.37, 0.13, 0.37), "walnut", place=at(0, 0.075, 0), bevel=0.010, segments=3)
            box((0.40, 0.022, 0.40), "walnut", place=at(0, 0.011, 0), bevel=0.008)
            picture(0.075, 0.075, "record", at(0, 0.08, 0.1862), "gloss_print")
            cylinder(0.142, 0.010, "velvet", srgb("#254a3f"), at(0, 0.142, 0.0), sides=44)
            tube(bezier([(0.185, 0.07, 0.02), (0.225, 0.07, 0.02), (0.232, 0.05, 0.02), (0.232, -0.02, 0.02), (0.262, -0.025, 0.02)], 5), 0.0055, "brass", GOLD, sides=8)
            with group(bone=bone("record", tuple(at(-3.20, 0, 2.28) @ Vector((0, 0.865, 0))))):
                lathe([(0, 0), (0.127, 0), (0.1285, 0.0012), (0.127, 0.0024), (0.048, 0.0024), (0.047, 0.0018), (0, 0.0018)], "bakelite", BLACK, at(0, 0.153), sides=56)
                points = [(0.046 * math.cos(a), 0.046 * math.sin(a)) for a in np.linspace(0, TAU, 33)[:-1]]
                uv = print_uvs("record")
                u0, v0, u1, v1 = *uv[0], *uv[2]
                polygon([(x, 0.1551, -y) for x, y in points], "gloss_print", uvs=[(u0 + (u1 - u0) * (0.5 + x / 0.092), v0 + (v1 - v0) * (0.5 + y / 0.092)) for x, y in points])
            # sound arm and flower horn
            tube(bezier([(0.15, 0.14, -0.15), (0.15, 0.235, -0.15), (0.12, 0.25, -0.10), (0.095, 0.235, -0.02), (0.075, 0.185, 0.035)], 7), 0.010, "brass", GOLD, sides=12)
            cylinder(0.024, 0.014, "brass", GOLD, at(0.078, 0.172, 0.035, tilt=70), sides=22)
            petals = 9
            def horn(u, v):
                a = u * TAU
                along = v**1.0
                r = 0.012 + 0.030 * along + 0.215 * along**4.2
                r *= 1 + 0.10 * along**3 * abs(math.sin(a * petals / 2)) ** 0.7 - 0.05 * along**3
                path = Vector((0.15, 0.24, -0.15)) + Vector((-0.02, 0.36, 0.10)) * along + Vector((-0.10, 0.14, 0.24)) * along**2.2
                axis = (Vector((-0.02, 0.36, 0.10)) + Vector((-0.22, 0.31, 0.53)) * along**1.2).normalized()
                side = axis.cross(Vector((0, 0, 1))).normalized()
                up = side.cross(axis)
                lip = axis * (0.018 * along**5 * abs(math.sin(a * petals / 2)))
                return tuple(path + (side * math.cos(a) + up * math.sin(a)) * r + lip)
            sheet(horn, 90, 26, "brass", lambda co: mixed(srgb("#e3b04b"), srgb("#a8372c"), min(1, max(0, (co.y - 0.42) / 0.3))), size=(0.8, 0.6), wrap_u=True, thickness=0.0025)


def mixed(a, b, t):
    return tuple(x * (1 - t) + y * t for x, y in zip(a, b))


def desk():
    with group(place=wall_frame("right") @ at(4.05)):
        box((1.36, 0.034, 0.64), "walnut", place=at(0, 0.758, 0.34), bevel=0.010, segments=3)
        box((0.92, 0.004, 0.46), "leather", srgb("#24483f"), at(0, 0.7755, 0.36), bevel=0.0015)
        box((1.28, 0.12, 0.56), "walnut", place=at(0, 0.683, 0.33), bevel=0.004)
        for x, w in ((-0.44, 0.36), (0, 0.46), (0.44, 0.36)):
            box((w, 0.088, 0.014), "walnut", place=at(x, 0.683, 0.612), bevel=0.006, grain="x")
            ball(0.011, "brass", GOLD, at(x, 0.683, 0.628), sides=14)
        for x in (-0.61, 0.61):
            for z in (0.09, 0.57):
                cylinder(0.014, 0.63, "walnut", place=at(x, 0, z), top=0.027, sides=16)
        table = 0.7775
        with loose("register"):
            with group(place=at(-0.03, table, 0.37), density=2.0):
                box((0.47, 0.007, 0.315), "leather", srgb("#7c2f2a"), at(0, 0.0035), bevel=0.0025)
                for x in (-1, 1):
                    page = lambda u, v, s=x: (s * (0.004 + 0.222 * (u if s > 0 else 1 - u)), 0.009 + 0.017 * math.sin(math.pi * min(1, 0.16 + 0.84 * (1 - (u if s > 0 else 1 - u)))) , 0.150 - 0.300 * v)
                    a, b = print_uvs("register")[0], print_uvs("register")[2]
                    bm = bmesh.new()
                    layer = bm.loops.layers.uv.verify()
                    n = 14
                    grid = [[bm.verts.new(page(i / n, j)) for i in range(n + 1)] for j in (0, 1)]
                    for i in range(n):
                        f = bm.faces.new([grid[0][i], grid[0][i + 1], grid[1][i + 1], grid[1][i]])
                        for loop, (p, q) in zip(f.loops, ((i, 0), (i + 1, 0), (i + 1, 1), (i, 1))):
                            half = p / n / 2 + (0.5 if x > 0 else 0)
                            loop[layer].uv = (a[0] + (b[0] - a[0]) * half, a[1] + (b[1] - a[1]) * q)
                    emit(bm, "print", uv="keep", closed=False, smooth=60)
                    box((0.222, 0.011, 0.302), "paper", CREAM, at(x * 0.114, 0.0105), bevel=0.001)
        with loose("pen"):
            tube([(-0.10, table + 0.036, 0.43), (0.05, table + 0.041, 0.385)], lambda t: 0.0048 if 0.12 < t < 0.97 else 0.0022, "bakelite", srgb("#1f3b6b"), sides=12)
            tube([(0.0, table + 0.0393, 0.40), (0.004, table + 0.0394, 0.3988)], 0.0053, "brass", GOLD, sides=12)
        with loose("bell"):
            with group(place=at(0.34, table, 0.45)):
                cylinder(0.044, 0.010, "walnut", sides=32)
                lathe([(0, 0.016), (0.0385, 0.016), (0.040, 0.019), (0.0385, 0.030), (0.030, 0.043), (0.016, 0.050), (0, 0.0515)], "brass", GOLD, sides=36, smooth=70)
                cylinder(0.0035, 0.008, "brass", GOLD, at(0, 0.051), sides=10)
                ball(0.0065, "brass", GOLD, at(0, 0.062, size=(1, 0.6, 1)), sides=14)
        telephone(at(-0.47, table, 0.26, turn=16))
        with loose("letter"):
            with group(density=2.0):
                picture(0.148, 0.207, "letter", at(0.315, table + 0.0012, 0.235, turn=9) @ at(tilt=-90))
                picture(0.162, 0.104, "envelope", at(0.47, table + 0.0008, 0.22, turn=-17) @ at(tilt=-90))
        with group(place=at(0.565, table, 0.14)):  # banker's lamp
            lathe([(0, 0), (0.070, 0), (0.072, 0.008), (0.045, 0.018), (0.012, 0.026), (0.009, 0.05), (0.009, 0.24), (0, 0.25)], "brass", GOLD, sides=30)
            tube(bezier([(0, 0.235, 0), (0, 0.285, 0.01), (-0.03, 0.30, 0.035), (-0.05, 0.285, 0.05)], 6), 0.006, "brass", GOLD, sides=10)
            glass = srgb("#1f7a52")
            shell = [(0.058 * math.cos(a), 0.052 * math.sin(a)) for a in np.linspace(math.radians(8), math.radians(172), 16)]
            def shade(u, v):
                x, y = shell[round(u * 15)]
                return (v - 0.5) * 0.235 - 0.05, y + 0.235, x + 0.05
            sheet(shade, 15, 6, "porcelain", glass, size=(0.16, 0.24), thickness=0.003)
            tube([(-0.14, 0.25, 0.05), (0.04, 0.25, 0.05)], 0.011, "bulb", (1.0, 0.80, 0.52), sides=12)
        with group(place=at(0, 0, 0)):
            board(0.135, 0.193, "calendar", at(-0.02, 1.44, 0.0), frame=0.022, back="painted", tint=FIR_LIGHT, thickness=0.012)
    LAMPS.append(tuple(wall_frame("right") @ at(4.05) @ Vector((0.515, 0.7775 + 0.24, 0.19))))


def telephone(place):
    with loose("telephone", place=place):
        lathe([(0, 0), (0.088, 0), (0.090, 0.006), (0.084, 0.016), (0.062, 0.050), (0.048, 0.088), (0.040, 0.100), (0, 0.104)], "bakelite", BLACK, sides=32, squash=(1.0, 0.92))
        with group(place=at(0, 0.052, 0.058, tilt=52)):
            points = [(0.037 * math.cos(a), 0.037 * math.sin(a)) for a in np.linspace(0, TAU, 33)[:-1]]
            uv = print_uvs("dial")
            cylinder(0.041, 0.006, "brass", SILVER, at(0, -0.002), sides=32)
            polygon([(x, 0.0046, -y) for x, y in points], "gloss_print", uvs=[(uv[0][0] + (uv[2][0] - uv[0][0]) * (0.5 + x / 0.074), uv[0][1] + (uv[2][1] - uv[0][1]) * (0.5 + y / 0.074)) for x, y in points])
        for x in (-0.034, 0.034):
            tube([(x, 0.098, -0.022), (x, 0.122, -0.026)], 0.006, "bakelite", BLACK, sides=8)
            tube([(x, 0.098, 0.018), (x, 0.122, 0.022)], 0.006, "bakelite", BLACK, sides=8)
        tube(bezier([(-0.088, 0.118, 0), (-0.055, 0.134, 0), (0, 0.140, 0), (0.055, 0.134, 0), (0.088, 0.118, 0)], 5), 0.0125, "bakelite", BLACK, sides=14)
        for x in (-0.09, 0.09):
            lathe([(0, 0), (0.024, 0), (0.026, 0.006), (0.018, 0.022), (0.010, 0.030), (0, 0.032)], "bakelite", BLACK, at(x, 0.096, 0), sides=22)


def desk_chair():
    with loose("desk_chair", place=at(2.60, 0, 1.12, turn=82)):
        lathe([(0, 0.455), (0.188, 0.455), (0.200, 0.462), (0.200, 0.474), (0.188, 0.481), (0, 0.476)], "walnut", sides=40)
        ring(0.165, 0.010, "walnut", place=at(0, 0.28), sides=40)
        for a in (45, 135):
            for s in (-1, 1):
                x, z = s * 0.150 * math.sin(math.radians(a)), 0.150 * math.cos(math.radians(a))
                if z > 0:
                    tube(bezier([(x, 0.46, z), (x * 1.08, 0.28, z * 1.08), (x * 1.32, 0.0, z * 1.32)], 6), 0.013, "walnut", sides=12)
        for r, top, inner in ((0.185, 0.93, 0.0), (0.115, 0.80, 0.0)):
            leg = 0.0 if r > 0.15 else 0.47
            points = [(-r * 1.02, leg, -0.20 if leg == 0 else -0.155), (-r, 0.46, -0.165), (-r * 1.02, top - 0.14, -0.215), (-r * 0.62, top - 0.015, -0.235), (0, top, -0.24),
                      (r * 0.62, top - 0.015, -0.235), (r * 1.02, top - 0.14, -0.215), (r, 0.46, -0.165), (r * 1.02, leg, -0.20 if leg == 0 else -0.155)]
            tube(bezier(points, 7), 0.0125 if leg == 0 else 0.0095, "walnut", sides=12)


def wardrobe():
    blue = srgb("#54789b")
    with group(place=wall_frame("left") @ at(5.23)):
        w, h, d = 1.18, 1.98, 0.52
        box((w, h - 0.12, d), "painted", blue, at(0, h / 2 + 0.04, d / 2), bevel=0.008)
        box((w + 0.05, 0.13, d + 0.03), "painted", blue, at(0, 0.075, d / 2 + 0.005), bevel=0.012, segments=3)
        box((w + 0.10, 0.05, d + 0.06), "painted", CREAM, at(0, h + 0.005, d / 2 + 0.015), bevel=0.018, segments=3)
        box((w + 0.05, 0.04, d + 0.03), "painted", OCHRE, at(0, h - 0.04, d / 2 + 0.008), bevel=0.012, segments=3)
        for side, name in ((-1, "wardrobe"), (1, "wardrobe2")):
            x = side * 0.285
            box((0.55, 1.68, 0.024), "painted", blue, at(x, 1.03, d + 0.010), bevel=0.007)
            with group(density=1.4):
                picture(0.43, 1.147, name, at(x, 1.12, d + 0.0232), "gloss_print")
            for px in (-0.222, 0.222):
                box((0.018, 1.18, 0.010), "painted", OCHRE, at(x + px, 1.12, d + 0.024), bevel=0.004)
            for py in (0.533, 1.707):
                box((0.462, 0.018, 0.010), "painted", OCHRE, at(x, py, d + 0.024), bevel=0.004)
            box((0.43, 0.24, 0.012), "painted", CREAM, at(x, 0.36, d + 0.022), bevel=0.0055)
            ball(0.014, "brass", GOLD, at(side * 0.040, 1.05, d + 0.034), sides=14)
        with loose("hatbox"):
            with group(place=at(-0.28, h + 0.03, 0.27)):
                cylinder(0.18, 0.17, "paper", srgb("#d9a9a4"), sides=44, bevel=0.004)
                cylinder(0.186, 0.05, "paper", srgb("#f0e6d8"), at(0, 0.135), sides=44, bevel=0.004)
                tube([(-0.186, 0.10, 0), (-0.187, 0.187, 0), (0, 0.189, 0), (0.187, 0.187, 0), (0.186, 0.10, 0)], 0.006, "velvet", TEAL, sides=6)
        with loose("parcel"):
            with group(place=at(0.27, h + 0.03, 0.27, turn=12)):
                box((0.36, 0.15, 0.25), "paper", srgb("#33507d"), at(0, 0.075), bevel=0.004)
                box((0.032, 0.153, 0.253), "velvet", GOLD, at(0, 0.0755), bevel=0.001)
                box((0.363, 0.153, 0.032), "velvet", GOLD, at(0, 0.0755), bevel=0.001)
                for a in (35, 145, 215, 325):
                    tube(bezier([(0, 0.155, 0), (0.05, 0.20, 0.0), (0.095, 0.18, 0), (0.06, 0.157, 0), (0, 0.157, 0)], 5), 0.010, "velvet", GOLD, at(turn=a), sides=6, flat=0.25)


def suitcase():
    with loose("suitcase", place=at(3.44, 0, -0.42, turn=-90, tilt=-4)):
        w, h, d = 0.66, 0.44, 0.19
        box((w, h, d), "leather", TAN, at(0, h / 2), bevel=0.022, segments=4)
        for z in (-0.0, ):
            box((w + 0.004, h + 0.004, 0.010), "brass", GOLD, at(0, h / 2, 0.012), bevel=0.002)
        for x in (-0.19, 0.19):
            box((0.036, h + 0.010, d + 0.010), "leather", srgb("#5e381f"), at(x, h / 2), bevel=0.005)
            box((0.044, 0.030, 0.012), "brass", GOLD, at(x, h - 0.08, d / 2 + 0.006), bevel=0.003)
        for x in (-1, 1):
            for y in (0, 1):
                for z in (-1, 1):
                    ball(0.026, "leather", srgb("#5e381f"), at(x * (w / 2 - 0.018), y * h + (1 - 2 * y) * 0.018, z * (d / 2 - 0.018)), sides=14)
        tube(bezier([(-0.085, h, 0.012), (-0.07, h + 0.034, 0.012), (0, h + 0.042, 0.012), (0.07, h + 0.034, 0.012), (0.085, h, 0.012)], 6), 0.010, "leather", srgb("#5e381f"), sides=10)
        # four stickers, each cut out of the same sheet
        def sticker(x, y, turn, points):
            c, s = math.cos(turn), math.sin(turn)
            cutout(0.30, 0.15, "stickers", [(x + a * c - b * s, y + a * s + b * c) for a, b in points], at(0.02, 0.20, d / 2 + 0.0008), "gloss_print")

        oval = lambda rx, ry: [(rx * math.cos(k / 40 * TAU), ry * math.sin(k / 40 * TAU)) for k in range(40)]
        sticker(112, 104, -0.12, oval(94.5, 68.5))
        sticker(292, 86, 0.08, [(-77, -57), (77, -57), (77, 57), (-77, 57)])
        sticker(432, 128, -0.06, oval(64.5, 64.5))
        end = lambda side: [(side * (76 + 27 * math.sin(a)), -side * 27 * math.cos(a)) for a in np.linspace(0, math.pi, 10)]
        sticker(238, 204, 0.03, end(1) + end(-1))


def pendant():
    """A gilded sun with an opal lamp for a heart. From inside the globe it is the sun."""
    y, z = 2.70, -0.45
    LAMPS.append((0, y, z))
    with group(bone=bone("pendant", (0, CEILING, z)), place=at(0, y, z)):
        ball(0.150, "bulb", (1.0, 0.80, 0.52), sides=44)
        ring(0.158, 0.012, "brass", GOLD, at(tilt=90), sides=60, tube_sides=12)
        ring(0.196, 0.005, "brass", GOLD, at(tilt=90), sides=60, tube_sides=8)
        rays = 32
        for k in range(rays):
            long = 0.385 if k % 4 == 0 else 0.315 if k % 2 == 0 else 0.262
            half = 0.0165 if k % 2 == 0 else 0.0095
            prism([(-half, 0.165), (half, 0.165), (0, long)], 0.007, "brass", GOLD, at(roll=360 * k / rays), bevel=0.0015)
        for a in (-0.15, 0.15):
            tube([(a * 0.5, 0.19, 0), (0, 0.44, 0)], 0.0035, "brass", GOLD, sides=8)
        links = 34
        for k in range(links):
            q = 0.44 + (CEILING - y - 0.50) * (k + 0.5) / links
            ring(0.011, 0.0026, "brass", GOLD, at(0, q, 0, turn=90 * (k % 2)) @ at(tilt=90, size=(1, 1, 1.55)), sides=14, tube_sides=6)
        lathe([(0, 0), (0.012, 0), (0.016, 0.012), (0.050, 0.035), (0.062, 0.055), (0.062, 0.062), (0, 0.062)], "brass", GOLD, at(0, CEILING - y - 0.062), sides=32)
        for k, (tint, a, length, turns) in enumerate([(ROSE, 20, 0.95, 9), (SKY, 140, 1.15, 11), (GOLD, 260, 0.80, 8)]):
            streamer(at(0.24 * math.sin(math.radians(a)), -0.16 - 0.02 * k, 0.03 * math.cos(math.radians(a))), tint, length, turns, k)


def streamer(place, tint, length, turns, seed=0, radius=0.022, width=0.011):
    """A curl of coloured paper hanging down."""
    def curl(u, v):
        a = u * turns * TAU + seed
        r = radius * (0.7 + 0.5 * u)
        sway = 0.03 * math.sin(u * 4 + seed)
        return r * math.sin(a) + sway, -u * length + width * (v - 0.5), r * math.cos(a)
    sheet(curl, int(turns * 16), 1, "matte", tint, place, size=(length, width), thickness=0.0006)


def globe_table():
    x, z = TABLE
    with group(place=at(x, 0, z)):
        with group(density=1.6):
            lathe([(0, 0.700), (0.575, 0.700), (0.600, 0.706), (0.618, 0.716), (0.622, 0.726), (0.616, 0.737), (0.606, TABLE_TOP), (0, TABLE_TOP)], "walnut", sides=96, smooth=40)
        lathe([(0, 0.10), (0.050, 0.10), (0.062, 0.13), (0.075, 0.17), (0.055, 0.22), (0.036, 0.26), (0.040, 0.36), (0.058, 0.44), (0.066, 0.50), (0.048, 0.56), (0.055, 0.60), (0.10, 0.66), (0.16, 0.70), (0, 0.70)], "walnut", sides=36)
        for k in range(3):
            tube(bezier([(0, 0.20, 0.03), (0, 0.205, 0.12), (0, 0.13, 0.25), (0, 0.035, 0.34), (0, 0.028, 0.40)], 6), lambda t: 0.034 - 0.016 * t, "walnut", place=at(turn=60 + 120 * k), sides=14)
            ball(0.026, "brass", GOLD, at(0.395 * math.sin(math.radians(60 + 120 * k)), 0.024, 0.395 * math.cos(math.radians(60 + 120 * k))), sides=16)
        with group(place=at(0, TABLE_TOP, 0)):
            with loose("pig"):
                marzipan_pig(at(0.365, 0, -0.215, turn=205))
            with loose("coupe1"):
                coupe(at(-0.375, 0, -0.165), 0.55)
            with loose("coupe2"):
                coupe(at(-0.435, 0, 0.045), 0.32)
            with loose("key"):
                room_key(at(0.115, 0.0, -0.405, turn=-28))
            with loose("cork"):
                lathe([(0, 0), (0.0095, 0), (0.0100, 0.003), (0.0095, 0.020), (0.0145, 0.026), (0.0150, 0.036), (0.011, 0.041), (0, 0.042)], "maple", (0.95, 0.80, 0.62), at(-0.20, 0.0125, -0.42, turn=35) @ at(tilt=90), sides=20)
            with loose("matchbox"):
                with group(place=at(0.47, 0, 0.10, turn=-38)):
                    box((0.055, 0.014, 0.036), "paper", srgb("#23406f"), at(0, 0.007), bevel=0.0008)
                    picture(0.054, 0.0347, "matchbox", at(0, 0.0145) @ at(tilt=-90))
            with loose("tangerine4"):
                tangerine(at(-0.33, 0, 0.29, turn=50), 0.033)
            streamer(at(-0.12, 0.020, -0.47) @ at(roll=90, turn=20), srgb("#d8574a"), 0.26, 6, 1, 0.018, 0.010)
            streamer(at(0.52, 0.020, -0.06) @ at(roll=90, turn=80), SKY, 0.20, 5, 2, 0.018, 0.010)


def coupe(place, level):
    """A champagne saucer; the wine inside reaches up to `level` of the bowl."""
    with group(layer="glass", place=place, density=2):
        bowl = [(0.004, 0.083), (0.018, 0.086), (0.034, 0.096), (0.0425, 0.112), (0.0445, 0.128)]
        inside = [(r - 0.0012, y + 0.0012) for r, y in reversed(bowl)] 
        lathe([(0, 0), (0.033, 0), (0.0335, 0.0015), (0.020, 0.0035), (0.0055, 0.010), (0.0032, 0.022), (0.0030, 0.070)] + bowl + inside + [(0, 0.0845)], "glass", (1, 1, 1), sides=48, smooth=60)
        top = 0.0855 + (0.128 - 0.0855) * level
        r = float(np.interp(top, [p[1] for p in bowl], [p[0] for p in bowl])) - 0.0016
        lathe([(0, 0.0850), (0.016, 0.0875), (0.030 if level > 0.35 else 0.024, 0.0950 if level > 0.35 else 0.0905), (r, top), (0, top)], "glass", (1.0, 0.80, 0.36), sides=48, smooth=60)


def marzipan_pig(place):
    """The lucky pig every table here needs on New Year's Eve."""
    with group(place=place @ at(size=1.18), density=2.2):
        kw = dict(sides=30)
        skin = lambda co: mixed(PIG, srgb("#fbc9bd"), max(0, min(1, 0.5 + co.y * 14)))
        body = [(0, -0.055), (0.018, -0.053), (0.032, -0.044), (0.0395, -0.022), (0.041, 0.0), (0.039, 0.022), (0.030, 0.042), (0.016, 0.053), (0, 0.056)]
        lathe(body, "matte", PIG, at(0, 0.052, 0, tilt=90), smooth=90, **kw)
        ball(0.0315, "matte", PIG, at(0, 0.071, 0.046), **kw)
        lathe([(0, 0), (0.0135, 0), (0.0145, 0.004), (0.0132, 0.014), (0.0120, 0.0165), (0, 0.0165)], "matte", srgb("#ee8f88"), at(0, 0.066, 0.0665, tilt=84), sides=24)
        for x in (-1, 1):
            cylinder(0.0024, 0.0012, "matte", srgb("#8c3b3b"), at(x * 0.0047, 0.0655, 0.0826, tilt=84), sides=10)
            ball(0.0036, "bakelite", BLACK, at(x * 0.0135, 0.0835, 0.0725), sides=14)
            prism([(-0.012, 0), (0.012, 0), (0.0045, 0.019), (0, 0.022), (-0.0045, 0.019)], 0.005, "matte", srgb("#ee8f88"), at(x * 0.0185, 0.0945, 0.050, turn=x * 26, tilt=30, roll=-x * 18), bevel=0.0018)
            for z in (-0.028, 0.028):
                lathe([(0, 0), (0.0105, 0), (0.0115, 0.003), (0.0125, 0.030), (0, 0.034)], "matte", PIG, at(x * 0.0205, 0, z), sides=18)
        coil = [(0.0065 * math.cos(t), 0.060 + 0.0065 * math.sin(t), -0.055 - 0.0022 * t) for t in np.linspace(0, 4.2 * math.pi, 40)]
        tube(coil, 0.0022, "matte", srgb("#ee8f88"), sides=8)
        # a four-leaf clover in its mouth
        tube(bezier([(0.004, 0.0575, 0.080), (0.016, 0.056, 0.090), (0.028, 0.062, 0.092)], 5), 0.0011, "matte", srgb("#3f8a3a"), sides=6)
        for a in (0, 90, 180, 270):
            lathe([(0, 0), (0.0072, 0.0004), (0.0070, 0.0012), (0, 0.0014)], "matte", srgb("#4da446"), at(0.030, 0.063, 0.0925, tilt=66, roll=20) @ at(turn=a) @ at(0, 0, 0.0074), sides=14)
        ring(0.0275, 0.0024, "velvet", RED, at(0, 0.0635, 0.0285, tilt=66), sides=36, tube_sides=8)


def room_key(place):
    with group(place=place, density=2.5):
        ring(0.012, 0.0024, "brass", GOLD, at(-0.030, 0.0026, 0), sides=26, tube_sides=8)
        tube([(-0.018, 0.0028, 0), (0.030, 0.0028, 0)], 0.0027, "brass", GOLD, sides=10)
        for x, l in ((0.018, 0.010), (0.0245, 0.013)):
            box((0.0042, 0.0026, l), "brass", GOLD, at(x, 0.0028, l / 2), bevel=0.0006)
        tube(bezier([(-0.041, 0.0035, 0), (-0.055, 0.004, 0.006), (-0.066, 0.0035, 0.010)], 5), 0.0011, "brass", GOLD, sides=6)
        with group(place=at(-0.095, 0, 0.018, turn=14)):
            lathe([(0, 0), (0.030, 0), (0.031, 0.0012), (0.031, 0.0045), (0.030, 0.0057), (0, 0.0057)], "brass", GOLD, sides=36, squash=(1.0, 0.62))
            picture(0.021, 0.042, "keytag", at(0, 0.0062, 0, turn=90) @ at(tilt=-90), "gloss_print")


def ice_bucket():
    x, z = 2.42, 2.26
    with group(place=at(x, 0, z)):
        for k in range(3):
            a = 30 + 120 * k
            tube(bezier([(0.105, 0.63, 0), (0.095, 0.40, 0), (0.12, 0.14, 0), (0.19, 0.012, 0)], 6), 0.008, "brass", SILVER, at(turn=a), sides=10)
        ring(0.112, 0.008, "brass", SILVER, at(0, 0.63), sides=44)
        ring(0.105, 0.005, "brass", SILVER, at(0, 0.24), sides=40, tube_sides=8)
        lathe([(0, 0.45), (0.072, 0.45), (0.082, 0.458), (0.104, 0.62), (0.116, 0.672), (0.122, 0.680), (0.118, 0.686), (0.110, 0.680), (0.098, 0.62), (0.077, 0.47), (0, 0.47)], "brass", SILVER, sides=48, smooth=50)
        rng = np.random.default_rng(8)
        for _ in range(26):
            a, r = rng.uniform(0, TAU), 0.084 * math.sqrt(rng.uniform(0.1, 1))
            box((0.030, 0.026, 0.030), "porcelain", (0.80, 0.90, 0.98), at(r * math.sin(a), 0.652 + rng.uniform(-0.01, 0.014), r * math.cos(a), turn=rng.uniform(0, 90), tilt=rng.uniform(-30, 30), roll=rng.uniform(-30, 30)), bevel=0.006)
        with loose("bottle"):
            champagne(at(0.018, 0.50, 0.0, roll=-15, turn=-60))


def champagne(place):
    with group(place=place, density=1.6):
        green = srgb("#1f4a32")
        lathe([(0, 0.004), (0.036, 0), (0.042, 0.004), (0.0435, 0.015), (0.0435, 0.150), (0.040, 0.175), (0.026, 0.212), (0.0165, 0.240), (0.0148, 0.262), (0, 0.262)], "bakelite", green, sides=40, smooth=60)
        lathe([(0.0268, 0.210), (0.0172, 0.239), (0.0158, 0.262), (0.0168, 0.284), (0.0150, 0.303), (0.0105, 0.311), (0, 0.312)], "brass", GOLD, sides=36, closed=False, smooth=60)
        a, b = print_uvs("champagne")[0], print_uvs("champagne")[2]
        bm = bmesh.new()
        layer = bm.loops.layers.uv.verify()
        n = 24
        rows = [[bm.verts.new((0.0438 * math.sin(t), y, 0.0438 * math.cos(t))) for t in np.linspace(-1.35, 1.35, n + 1)] for y in (0.045, 0.128)]
        for i in range(n):
            f = bm.faces.new([rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]])
            for loop, (p, q) in zip(f.loops, ((i, 0), (i + 1, 0), (i + 1, 1), (i, 1))):
                loop[layer].uv = (a[0] + (b[0] - a[0]) * p / n, a[1] + (b[1] - a[1]) * q)
        emit(bm, "print", uv="keep", closed=False, smooth=60)


def balloons():
    colors = [(GOLD, "brass"), (srgb("#26356b"), "bakelite"), (srgb("#f4efe6"), "bakelite"), (GOLD, "brass"), (ROSE, "bakelite"), (srgb("#26356b"), "bakelite")]
    spots = [(2.66, 2.02, 2.38), (2.24, 2.22, 2.30), (2.52, 2.46, 2.02), (2.92, 2.40, 2.10), (2.14, 1.86, 2.52), (2.84, 1.80, 2.56)]
    knot = Vector((2.42, 0.70, 2.26))
    for k, ((tint, mat), p) in enumerate(zip(colors, spots)):
        with loose(f"balloon{k + 1}", balloon=True):
            r = 0.150 if k % 2 == 0 else 0.135
            profile = [(0, -1.16 * r), (0.10 * r, -1.15 * r), (0.30 * r, -1.04 * r), (0.62 * r, -0.78 * r), (0.90 * r, -0.36 * r), (1.0 * r, 0.10 * r), (0.93 * r, 0.50 * r), (0.70 * r, 0.83 * r), (0.38 * r, 1.02 * r), (0, 1.09 * r)]
            lathe([(max(q[0], 0), q[1]) for q in bezier([(a, b, 0) for a, b in profile], 3)][:-1] + [(0, 1.09 * r)], mat, tint, at(*p), sides=36, smooth=90)
            lathe([(0, 0.012), (0.004, 0.008), (0.012, 0), (0, 0.001)], mat, tint, at(p[0], p[1] - 1.20 * r, p[2]), sides=14)
            start = Vector((p[0], p[1] - 1.20 * r, p[2]))
            line = [start.lerp(knot, t) + Vector((0.02 * math.sin(7 * t + k), 0, 0.02 * math.cos(5 * t + k))) * math.sin(math.pi * t) for t in np.linspace(0, 1, 16)]
            tube([tuple(v) for v in line], 0.0011, "matte", CREAM, sides=4)


def slippers():
    for k, (x, z, turn) in enumerate([(1.27, -0.80, 14), (1.42, -0.86, -3)]):
        with loose(f"slipper{k + 1}", place=at(x, 0, z, turn=turn)):
            outline = [(0.0, -0.13), (0.034, -0.115), (0.036, -0.05), (0.043, 0.03), (0.040, 0.095), (0.018, 0.13), (-0.012, 0.128), (-0.040, 0.085), (-0.040, 0.02), (-0.033, -0.05), (-0.034, -0.11)]
            points = [(p[0], p[1]) for p in bezier([(*q, 0) for q in outline + outline[:1]], 5)][:-1]
            prism(points, 0.014, "leather", TAN, at(0, 0.009, 0, tilt=90), bevel=0.004)
            def upper(u, v):
                a = math.pi * u
                z0 = 0.125 - 0.155 * v
                w = 0.043 * (1 - 0.75 * (1 - v) ** 4) + 0.004
                h = 0.050 * (0.28 + 0.72 * v**0.6)
                return w * math.cos(a), 0.012 + h * math.sin(a) ** 0.8, z0
            sheet(upper, 18, 12, "plaid", WHITE, size=(0.14, 0.15), thickness=0.007)
            tube([(0.043 * math.cos(a) + 0.0, 0.014 + 0.050 * math.sin(a) ** 0.8, -0.030) for a in np.linspace(0, math.pi, 15)], 0.007, "wool", CREAM, sides=8)


CONFETTI = [srgb(c) for c in ("#e8b65c", "#c9827c", "#7f9cc4", "#f4efe6", "#d8574a", "#3f7f74", "#e8b65c")]


def confetti():
    """Paper dots on the floor, the table and the bed's end."""
    rng = np.random.default_rng(31)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    colors = {}
    def drop(x, y, z, r):
        a = rng.uniform(0, TAU)
        lift = [y + rng.uniform(0.0008, 0.0035) for _ in range(5)]
        verts = [bm.verts.new((x + r * math.cos(a + TAU * k / 5), lift[k], z - r * math.sin(a + TAU * k / 5))) for k in range(5)]
        face = bm.faces.new(verts)
        colors[face] = CONFETTI[rng.integers(len(CONFETTI))]
        for loop in face.loops:
            loop[layer].uv = (loop.vert.co.x, loop.vert.co.z)
    count = 0
    while count < 420:
        x, z = rng.normal(0.1, 1.15), rng.normal(0.95, 0.95)
        if abs(x) > 3.4 or not -0.62 < z < 2.9:
            continue
        on_rug = abs(x) < 1.69 and -0.29 < z < 2.19
        drop(x, 0.013 if on_rug else 0.001, z, rng.uniform(0.005, 0.0085))
        count += 1
    for _ in range(70):
        a, r = rng.uniform(0, TAU), 0.56 * math.sqrt(rng.uniform(0.16, 1))
        drop(TABLE[0] + r * math.cos(a), TABLE_TOP + 0.0005, TABLE[1] + r * math.sin(a), rng.uniform(0.0045, 0.007))
    tints = bm.loops.layers.float_color.new("tint_in")
    for face, c in colors.items():
        for loop in face.loops:
            loop[tints] = (*c, 1)
    with group(density=0.8):
        emit(bm, "matte", "layer", uv="keep", closed=False, smooth=5)


def rug():
    with group(place=at(0, 0, 0.95)):
        w, d = 3.4, 2.5
        polygon([(-w / 2, 0.012, d / 2), (w / 2, 0.012, d / 2), (w / 2, 0.012, -d / 2), (-w / 2, 0.012, -d / 2)], "rug", uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
        box((w, 0.0115, d), "matte", srgb("#c9b894"), at(0, 0.0058), bevel=0.002)
        bm = bmesh.new()
        rng = np.random.default_rng(2)
        for side in (-1, 1):
            for k in range(125):
                z = -d / 2 + d * (k + 0.5) / 125
                x, tip, lean = side * w / 2, side * (w / 2 + rng.uniform(0.045, 0.062)), rng.uniform(-0.012, 0.012)
                pts = [(x, 0.009, z - 0.005), (x, 0.009, z + 0.005), (tip, 0.003, z + lean + 0.004), (tip, 0.003, z + lean - 0.004)]
                verts = [bm.verts.new(p) for p in (pts if side > 0 else pts[::-1])]
                bm.faces.new(verts[::-1] if False else verts)
        for f in bm.faces:
            f.normal_update()
            if f.normal.y < 0:
                f.normal_flip()
        emit(bm, "matte", srgb("#e6dabd"), closed=False)


def moon():
    """The clock over the bed is the moon of the painted sky. It glows when the lamps are off."""
    x, y, z, r = 0.0, 2.55, BACK, 0.42
    with group(place=at(x, y, z)):
        lathe([(0, 0), (r + 0.012, 0), (r + 0.020, 0.012), (r + 0.016, 0.035), (r + 0.004, 0.042), (r - 0.004, 0.036), (r - 0.006, 0.030)], "brass", GOLD, at(tilt=90), sides=96, closed=False, smooth=50)
        n = 72
        points = [((r - 0.004) * math.cos(TAU * k / n), (r - 0.004) * math.sin(TAU * k / n)) for k in range(n)]
        uv = print_uvs("moon")
        with group(density=0.7):
            polygon([(a, b, 0.030) for a, b in points], "moon", uvs=[(uv[0][0] + (uv[2][0] - uv[0][0]) * (0.5 + a / (2 * r)), uv[0][1] + (uv[2][1] - uv[0][1]) * (0.5 + b / (2 * r))) for a, b in points])
        dark = srgb("#1b2442")
        def hand(name, length, width, depth, tail):
            with group(bone=bone(name, (x, y, z + depth))):
                outline = [(-width * 0.5, -tail), (width * 0.5, -tail), (width * 0.62, 0), (width, length * 0.62), (0, length), (-width, length * 0.62), (-width * 0.62, 0)]
                prism(outline, 0.004, "brass", dark, at(0, 0, depth), bevel=0.0012)
        hand("hour", 0.225, 0.017, 0.040, 0.05)
        hand("minute", 0.345, 0.012, 0.047, 0.07)
        with group(bone=bone("second", (x, y, z + 0.053))):
            box((0.0035, 0.43, 0.002), "brass", RED, at(0, 0.135, 0.053), bevel=0.0006)
            cylinder(0.011, 0.004, "brass", RED, at(0, 0, 0.051, tilt=90), sides=18)
        cylinder(0.016, 0.014, "brass", GOLD, at(0, 0, 0.046, tilt=90), sides=22)


def build():
    rug()
    bed()
    nightstands()
    fireplace()
    armchair()
    side_table()
    gramophone()
    desk()
    desk_chair()
    wardrobe()
    suitcase()
    globe_table()
    ice_bucket()
    balloons()
    slippers()
    pendant()
    moon()
    confetti()
