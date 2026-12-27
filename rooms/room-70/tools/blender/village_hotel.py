"""The Grand Hotel around the suite: stucco, green shutters, a slate mansard, and the brass name on the roof edge.

The rectangle layout.FACADE_CUTOUT in the front stays open; the suite and its balcony are modelled elsewhere.
"""
from __future__ import annotations

import numpy as np

import village_layout as layout
from village_houses import BRASS, IRON, Scene, chimney, gable_roof, lettering, pane, plank_wall, wall_lantern, window
from village_kit import BULB, METAL, PAINT, SHINGLE, STONE, STUCCO, WOOD, normalised, rgb, shade

CREAM, PALE, GREEN, SLATE, TIMBER = rgb("#E6D8B8"), rgb("#F0E8D6"), rgb("#1E4A3E"), rgb("#43534E"), rgb("#4A2F1E")
WALL_TOP, EAVE, ROOF_TOP = 3.95, 4.45, 7.75
CUTOUT = [(-4.6, -0.35), (4.6, -0.35), (4.6, 3.65), (-4.6, 3.65)]
GROUND = layout.GROUND_Y


def moulding(b: Scene, profile, x0, x1, colour, layer=STUCCO):
    """A straight moulding along x; profile lists (z, y) from the lower wall edge outwards and up."""
    profile = np.asarray(profile, float)
    d = np.diff(profile, axis=0)
    out = normalised(np.stack([d[:, 1], -d[:, 0]], 1))
    position, normal, uv, index = [], [], [], []
    run = 0.0
    for k in range(len(d)):
        i = len(position)
        for x in (x0, x1):
            for q, s in ((k, run), (k + 1, run + np.hypot(*d[k]))):
                position.append((x, profile[q, 1], profile[q, 0]))
                normal.append((0, out[k, 1], out[k, 0]))
                uv.append((x / 2.4, s / 2.4))
        run += np.hypot(*d[k])
        index += [(i, i + 2, i + 3), (i, i + 3, i + 1)]
    b.add(position, normal, uv, index, colour, layer)


def big_window(b: Scene, w, h, lit, level=None, shutters=True):
    window(b, w, h, PALE, lit, (2, 4), GREEN if shutters else None, louvred=True, trim=shade(PALE, 0.97), level=level, head=True, fine=True)


def iron_balcony(b: Scene, w, depth=1.05):
    """A shallow stone balcony with a wrought-iron railing; the origin is on the wall at floor height."""
    b.box((0, -0.09, depth / 2), (w, 0.18, depth), rgb("#CFC4AE"), STUCCO, 0.03, skip="-z")
    b.box((0, -0.22, depth / 2 - 0.06), (w - 0.16, 0.1, depth - 0.12), rgb("#C4B89F"), STUCCO, 0.03, skip="-z,+y")
    for x in (-w * 0.36, w * 0.36):  # scrolled consoles
        s = np.linspace(0, 1, 7)
        lower = np.stack([depth * 0.78 * s ** 0.8, -0.27 - 0.62 * (1 - s) ** 1.6 + 0.05 * np.sin(s * np.pi * 2)], 1)
        outline = np.concatenate([[(0, -0.26)], [(depth * 0.78, -0.26)], lower[::-1]])
        with b.at(x + 0.08, 0, 0, ry=-90):
            b.plate(outline, 0.16, rgb("#D8CDB6"), STUCCO, 0.02)
    sides = [((-w / 2 + 0.06, depth - 0.06), (w / 2 - 0.06, depth - 0.06)), ((-w / 2 + 0.06, 0), (-w / 2 + 0.06, depth - 0.06)), ((w / 2 - 0.06, 0), (w / 2 - 0.06, depth - 0.06))]
    for k, (p, q) in enumerate(sides):
        p, q = np.array(p), np.array(q)
        long = np.linalg.norm(q - p)
        with b.at((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2, ry=0 if k == 0 else 90):
            b.box((0, 0.92, 0), (long + 0.06, 0.035, 0.06), IRON, METAL, 0.01)
            for y in (0.1, 0.74):
                b.box((0, y, 0), (long, 0.022, 0.022), IRON, METAL, 0)
            count = int(long / 0.13)
            for i in range(count + 1):
                x = -long / 2 + i * long / count
                b.box((x, 0.46, 0), (0.018, 0.92, 0.018), IRON, METAL, 0, skip="-y,+y")
                if i < count and i % 2 == 0:  # rings between the upper bars
                    a = np.linspace(0, 2 * np.pi, 9)
                    b.tube(np.stack([x + long / count / 2 + 0.05 * np.cos(a), 0.83 + 0.05 * np.sin(a), 0 * a], 1), 0.008, BRASS, METAL, 3, cap=False)
            b.snow_pad((0, 0.935, 0), (long + 0.08, 0.1), 0.085, (max(7, int(long * 6)), 5), 0.4)
    b.snow_pad((0.05, 0, depth * 0.5), (w * 0.86, depth * 0.72), 0.12, (13, 8), 0.3)


def dormer(b: Scene, w, h):
    """A little gabled dormer; the origin is the middle of its foot on the front plane."""
    b.box((0, h / 2, -1.0), (w, h, 2.0), PALE, STUCCO, 0.03, skip="-y,-z,+y")
    with b.at(0, 0, 0):
        b.plate([(-w / 2, h), (w / 2, h), (0, h + w / 2 * 0.84)], 0.0, PALE, STUCCO)
    with b.at(0, 0.14, 0):
        window(b, w * 0.6, h * 0.76, PALE, bool(b.rng.random() < 0.6), (2, 3), None, fine=True)
    with b.at(0, 0, -1.0):
        gable_roof(b, w, 2.0, h, 40, side=0.2, front=0.2, back=0, board=TIMBER, snow=0.2, grid=(19, 11))


def front(b: Scene):
    """Local frame: x runs along the wall, +z looks to the village."""
    outline = [(-11, GROUND - 0.3), (11, GROUND - 0.3), (11, WALL_TOP), (-11, WALL_TOP)]
    with b.at(0, 0, -0.3):
        b.plate(outline, 0.3, CREAM, STUCCO, holes=[CUTOUT])
    # plinth, string courses
    for x0, x1 in ((-11.1, -1.75), (1.75, 11.1)):
        b.box(((x0 + x1) / 2, GROUND + 0.35, 0.02), (x1 - x0, 1.1, 0.2), rgb("#8F877A"), STONE, 0.05, skip="-y,-z")
        b.snow_pad(((x0 + x1) / 2, GROUND + 0.9, 0.05), (x1 - x0 - 0.2, 0.14), 0.07, (25, 4), 0.5)
    band = [(0, 0), (0.07, 0.03), (0.09, 0.1), (0.16, 0.14), (0.16, 0.21), (0, 0.25)]
    for y, reach in ((-4.75, 11.02), (-0.68, 11.02)):
        moulding(b, np.array(band) + [0, y], -reach, reach, PALE)
        for k in range(8):
            x = (k + 0.5) * 22 / 8 - 11 + b.rng.normal(0, 0.2)
            if y < -1 or abs(x) > 3.4:
                b.snow_pad((x, y + 0.235, 0.09), (b.rng.uniform(1.4, 2.7), 0.14), 0.06, (15, 4), 0.5)
    for x in (-4.86, 4.86):  # pilasters beside the suite
        b.box((x, (GROUND + WALL_TOP) / 2, 0.03), (0.42, WALL_TOP - GROUND, 0.12), PALE, STUCCO, 0.025, skip="-z,-y,+y")
    for side in (-1, 1):  # corner stones
        for i, y in enumerate(np.arange(GROUND + 1.1, WALL_TOP - 0.3, 0.46)):
            wide = 0.58 if i % 2 else 0.38
            b.panel((side * (11.03 - wide / 2), y, 0.02), (wide, 0.4, 0.07), PALE, STUCCO, 0.02)

    lit = {(-8.95, 0): 1, (-6.25, 0): 1, (-3.3, 0): 1, (3.3, 0): 1, (6.25, 0): 1, (8.95, 0): 0, (-8.95, 1): 1, (-6.25, 1): 0, (-3.0, 1): 1, (0.0, 1): 1, (3.0, 1): 0, (6.25, 1): 1,
           (8.95, 1): 1, (-8.95, 2): 0, (-6.25, 2): 1, (6.25, 2): 1, (8.95, 2): 1}
    for (x, storey), on in lit.items():
        y, w, h = [(GROUND + 1.25, 1.2, 2.15), (-3.55, 1.12, 2.0), (0.62, 1.12, 1.95)][storey]
        door_like = (storey == 2 and abs(x) == 6.25) or (storey == 1 and abs(x) == 8.95)
        with b.at(x, y - (0.55 if door_like else 0), 0):
            big_window(b, w, h + (0.55 if door_like else 0), bool(on), level=None if storey else 0.95, shutters=(abs(x), storey) != (3.3, 0))
        if door_like:
            with b.at(x, y - 0.62, 0):
                iron_balcony(b, 2.5)
                b.box((0.86, 0.16, 0.72), (0.5, 0.3, 0.26), GREEN, PAINT, 0.03)
                b.snow_pad((0.86, 0.3, 0.72), (0.5, 0.27), 0.17, (8, 6), 0.4)
    for x, y in [(side * 4.86, y) for side in (-1, 1) for y in (GROUND + 2.7, -2.3, 1.75)]:
        with b.at(x, y, 0.13):
            wall_lantern(b, 1.7, watts=3.4 if y > 0 else 6)

    # timber eaves with a deep cornice; everything stays above the suite's balcony
    moulding(b, [(0, 3.72), (0.1, 3.75), (0.12, 3.84), (0.3, 3.92), (0.62, 3.95), (0.64, 4.1), (0.7, 4.16), (0.7, 4.32), (0.4, EAVE), (0, EAVE)], -11.55, 11.55, PALE)
    for x in np.arange(-10.9, 11, 0.838):
        b.box((x, 3.86, 0.31), (0.13, 0.17, 0.5), shade(TIMBER, b.rng.uniform(0.9, 1.15)), WOOD, 0.02, skip="+y,-z")
    b.tube([(-11.6, 4.2, 0.78), (-4, 4.19, 0.78), (4, 4.19, 0.78), (11.6, 4.2, 0.78)], 0.075, rgb("#6A5A3E"), METAL, 7)
    for x0, x1, most in ((-11.4, -3.0, 0.62), (-2.8, 2.8, 0.36), (3.0, 11.4, 0.7)):
        for _ in range(4 if most < 0.5 else 7):
            a = b.rng.uniform(x0, x1 - 0.8)
            b.icicles((a, 4.13, 0.79), (min(a + b.rng.uniform(0.5, 1.7), x1), 4.13, 0.79), 5 if most < 0.5 else 7, (0.08, most), 0.026, fine=abs(a) < 6)

    # the name of the house
    sign_y = EAVE + 0.38
    with b.at(0, sign_y, 0.52):
        width = lettering(b, "HOTEL MITZIHORN", 0.84, rgb("#D9A64E"), METAL, weight=0.2, thickness=0.11, bevel=0.022)
        for y in (0.16, 0.76):
            b.box((0, y, -0.05), (width + 0.5, 0.045, 0.045), IRON, METAL, 0.01)
        for x in np.linspace(-width / 2, width / 2, 9):
            b.box((x, 0.2, -0.09), (0.05, 1.1, 0.05), IRON, METAL, 0.01)
            b.cylinder((x, 0.7, -0.1), (x, -0.36, -0.55), 0.02, IRON, METAL, 4, caps=False)
        for x in np.linspace(-width / 2 + 0.55, width / 2 - 0.55, 8):  # little spotlights on goosenecks
            b.tube([(x, -0.3, 0.1), (x, -0.34, 0.34), (x, -0.2, 0.52)], 0.014, BRASS, METAL, 4)
            with b.at(x, -0.16, 0.5, rx=-38):
                b.lathe([(0.0, -0.066), (0.024, -0.06), (0.075, 0.05), (0.07, 0.05), (0.0, 0.02)], BRASS, METAL, 9)
                b.lathe([(0.0, 0.045), (0.06, 0.05)][::-1], (1.0, 0.8, 0.5), BULB, 7)
                b.light((0, 0.12, 0), 5, 0.05)
        for _ in range(26):  # a pinch of snow on the letters
            b.snow_pad((b.rng.uniform(-width / 2, width / 2), 0.9, 0.05), (b.rng.uniform(0.12, 0.3), 0.13), 0.06, (5, 4), 0.4)


def entrance(b: Scene):
    foot = GROUND + 0.42
    for i in range(3):
        b.box((0, GROUND + 0.07 + i * 0.14, 1.35 - i * 0.32), (4.0 - i * 0.36, 0.16, 1.6 - i * 0.1), rgb("#A79E90"), STONE, 0.03, skip="-y")
    b.box((0, GROUND + 0.375, 0.62), (1.5, 0.03, 1.25), rgb("#7A1B22"), PAINT, 0.01)
    for i in range(2):  # the red carpet runs down the steps
        b.box((0, GROUND + 0.235 - i * 0.14, 1.42 + i * 0.33), (1.5, 0.03, 0.36), rgb("#7A1B22"), PAINT, 0.01)
    b.box((0, foot + 1.5, 0.05), (3.4, 3.1, 0.3), PALE, STUCCO, 0.04, skip="-z")
    b.box((0, foot + 1.34, 0.17), (2.7, 2.7, 0.1), rgb("#3A2416"), WOOD, 0.03, skip="-z")
    for x in (-0.62, 0.62):
        with b.at(x, foot + 0.02, 0.225):
            pane(b, [(-0.5, 0.34), (0.5, 0.34), (0.5, 1.98), (-0.5, 1.98)], True, 1.0, z=0.0, room=8)
            for dx in (-0.53, 0.53):
                b.box((dx, 1.05, 0.02), (0.13, 2.1, 0.08), TIMBER, WOOD, 0.015, skip="-z")
            for y in (0.17, 2.03):
                b.box((0, y, 0.02), (1.1, 0.34 if y < 1 else 0.13, 0.08), TIMBER, WOOD, 0.015, skip="-z")
            b.cylinder((-np.sign(x) * 0.42, 0.75, 0.1), (-np.sign(x) * 0.42, 1.35, 0.1), 0.02, BRASS, METAL, 6)
    with b.at(0, foot + 2.2, 0.225):
        pane(b, [(-1.12, 0), (1.12, 0), (1.12, 0.4), (-1.12, 0.4)], True, 1.0, z=0.0, room=0)
        for x in (-0.56, 0, 0.56):
            b.box((x, 0.2, 0.02), (0.05, 0.4, 0.05), BRASS, METAL, 0.01)
    # canopy
    top, reach, half = GROUND + 3.75, 2.75, 2.35
    b.box((0, top, reach / 2), (2 * half, 0.1, reach), rgb("#26463C"), PAINT, 0.02, skip="-z")
    b.box((0, top + 0.02, reach), (2 * half + 0.12, 0.26, 0.1), BRASS, METAL, 0.025)
    for x in (-half, half):
        b.box((x, top + 0.02, reach / 2), (0.1, 0.26, reach), BRASS, METAL, 0.025)
        b.cylinder((x * 0.93, GROUND + 0.1, reach - 0.18), (x * 0.93, top, reach - 0.18), 0.065, rgb("#1F3B33"), METAL, 10)
        b.lathe([(0.15, 0), (0.15, 0.1), (0.1, 0.16), (0.09, 0.4), (0.065, 0.45)], BRASS, METAL, 10, (x * 0.93, GROUND + 0.1, reach - 0.18))
        b.tube([(x * 0.93, top + 0.06, reach - 0.5), (x * 0.93, top + 1.0, 0.04)], 0.018, BRASS, METAL, 5)
    b.snow_pad((0, top + 0.05, reach / 2 + 0.05), (2 * half + 0.1, reach + 0.05), 0.3, (21, 13), 0.16)
    b.icicles((-half, top - 0.1, reach + 0.05), (half, top - 0.1, reach + 0.05), 15, (0.08, 0.42), 0.022)
    for x in np.linspace(-half + 0.14, half - 0.14, 13):  # bulbs along the brass edge
        b.ball((x, top + 0.02, reach + 0.07), 0.042, (1.0, 0.72, 0.4), BULB, 6, 4)
    for x in np.linspace(-half + 0.6, half - 0.6, 3):
        b.lathe([(0.0, 0), (0.12, 0.02), (0.1, 0.06)], (1.0, 0.76, 0.45), BULB, 8, (x, top - 0.1, 1.5))
        b.light((x, top - 0.25, 1.5), 11, 0.1)
    for x in (-2.0, 2.0):
        with b.at(x, foot + 1.5, 0.12):
            wall_lantern(b, 1.5, watts=6)


def side_and_back(b: Scene):
    """Walls that only a guest outside the globe can see, plus the lid behind the suite."""
    deep = layout.HOTEL["back"] - layout.HOTEL["front"]
    for turn, reach, half in ((90, 11.0, deep / 2), (-90, 11.0, deep / 2), (0, deep / 2, 11.0)):
        wall = half if turn == 0 else half - 0.3  # between the front and the back wall
        with b.at(0, 0, (layout.HOTEL["back"] + layout.HOTEL["front"]) / 2, ry=turn):
            with b.at(0, 0, reach):
                with b.at(0, 0, -0.3):
                    b.plate([(-wall, GROUND - 0.3), (wall, GROUND - 0.3), (wall, WALL_TOP), (-wall, WALL_TOP)], 0.3, CREAM, STUCCO)
                b.box((0, GROUND + 0.35, 0.02), (2 * half + 0.2, 1.1, 0.2), rgb("#8F877A"), STONE, 0.05, skip="-y,-z")
                for y in (-4.75, -0.68):
                    moulding(b, np.array([(0, 0), (0.07, 0.03), (0.16, 0.14), (0.16, 0.21), (0, 0.25)]) + [0, y], -half, half, PALE)
                moulding(b, [(0, 3.72), (0.12, 3.84), (0.62, 3.95), (0.7, 4.16), (0.7, 4.32), (0.4, EAVE), (0, EAVE)], -half - 0.55, half + 0.55, PALE)
                for x in np.arange(-half + 1.75, half - 1, 2.9):
                    for y, h in ((GROUND + 1.25, 2.15), (-3.55, 2.0), (0.62, 1.95)):
                        with b.at(x, y, 0):
                            window(b, 1.12, h, PALE, bool(b.rng.random() < 0.4), (2, 4), GREEN)


def roof(b: Scene):
    z0, z1 = layout.HOTEL["front"] - 0.42, layout.HOTEL["back"] + 0.42
    x1 = 11.42
    inset = 1.62
    low = [(-x1, z0), (x1, z0), (x1, z1), (-x1, z1)]
    high = [(-x1 + inset, z0 + inset), (x1 - inset, z0 + inset), (x1 - inset, z1 - inset), (-x1 + inset, z1 - inset)]
    for i in range(4):
        p, q, r, s = np.array(low[i]), np.array(low[(i + 1) % 4]), np.array(high[(i + 1) % 4]), np.array(high[i])
        t = np.linspace(0, 1, 5)
        bell = -0.12 * np.sin(np.pi * t)  # the slope is slightly hollow
        points, uv = [], []
        along = (q - p) / np.linalg.norm(q - p)
        for k, a in ((p, s), (q, r)):
            row = k[None] + (a - k)[None] * t[:, None]
            points.append(np.column_stack([row[:, 0], EAVE + (ROOF_TOP - EAVE) * t + bell, row[:, 1]]))
            uv.append(np.column_stack([(row - p) @ along / 1.9, -t * 3.9 / 1.9]))
        b.surface(np.array(points), SLATE, SHINGLE, uv=np.array(uv), flip=True)
        # snow resting on the foot of the slope
        long = np.linalg.norm(q - p)
        middle = (p + q) / 2
        with b.at(middle[0], EAVE, middle[1], ry=[180, 90, 0, -90][i]):
            b.snow_pad((0, 0.0, 0.02), (long - 0.1, 0.72), 0.3, (61 if i == 0 else 21, 7), 0.35)
    b.box((0, ROOF_TOP + 0.02, (z0 + z1) / 2), (2 * (x1 - inset) + 0.3, 0.16, z1 - z0 - 2 * inset + 0.3), shade(PALE, 0.9), STUCCO, 0.04)
    for z, long in ((z0 + inset - 0.05, 2 * (x1 - inset)),):  # iron cresting towards the village
        for x in np.arange(-long / 2 + 0.2, long / 2, 0.4):
            b.box((x, ROOF_TOP + 0.36, z), (0.03, 0.52, 0.03), IRON, METAL, 0, skip="-y")
            b.ball((x, ROOF_TOP + 0.66, z), 0.045, BRASS, METAL, 5, 3)
        b.box((0, ROOF_TOP + 0.5, z), (long, 0.03, 0.03), IRON, METAL, 0)
    b.snow_pad((0, ROOF_TOP + 0.08, (z0 + z1) / 2 + 0.12), (2 * (x1 - inset) + 0.2, z1 - z0 - 2 * inset), 0.62, (31, 19), 0.3)
    for x, z in ((-7.2, 1.6), (6.8, 2.4), (-2.6, 5.2), (3.4, 5.6)):
        chimney(b, x, z, ROOF_TOP - 0.2, ROOF_TOP + 1.55, 0.9)
    with b.at(0, 0, layout.HOTEL["front"], ry=180):
        for x in (-9.0, -6.55, 6.55, 9.0):
            with b.at(x, EAVE + 0.52, 0.02):
                dormer(b, 1.35, 1.35)
        # central gable over the suite
        w, eave = 5.0, 1.7
        with b.at(0, EAVE, -1.6):
            b.box((0, eave / 2, 0), (w, eave + 0.1, 3.3), CREAM, STUCCO, 0.03, skip="-y,-z,+y")
            with b.at(0, 0, 1.64):
                b.plate([(-w / 2, eave), (w / 2, eave), (0, eave + w / 2 * np.tan(np.radians(40)))], 0.012, CREAM, STUCCO)
                with b.at(0, 0, 0.015):  # dark boards behind the brass letters
                    plank_wall(b, 0, eave - 0.05, lambda y: w / 2 - 0.06, shade(TIMBER, 0.75), board=0.2)
                with b.at(0, 2.42, 0.01):
                    ring = np.linspace(0, 2 * np.pi, 17)
                    pane(b, np.stack([0.42 * np.cos(ring[:-1]), 0.42 * np.sin(ring[:-1])], 1), True, 0.9)
                    b.tube(np.stack([0.45 * np.cos(ring), 0.45 * np.sin(ring), 0 * ring + 0.03], 1), 0.06, PALE, STUCCO, 6, cap=False)
                    b.box((0, 0, 0.035), (0.04, 0.84, 0.03), PALE, PAINT, 0)
                    b.box((0, 0, 0.035), (0.84, 0.04, 0.03), PALE, PAINT, 0)
                b.box((0, eave + 0.02, 0.03), (w - 0.1, 0.14, 0.1), TIMBER, WOOD, 0.02)
                for sign in (-1, 1):
                    b.cylinder((sign * 1.9, eave + 0.1, 0.05), (sign * 0.75, eave + 1.05, 0.05), 0.06, TIMBER, sides=5)
            gable_roof(b, w, 3.3, eave, 40, side=0.45, front=0.5, back=1.2, board=TIMBER, snow=0.36)


def build_hotel() -> dict[str, Scene]:
    scenes = {}
    for name, seed, make in (("front", 51, front), ("entrance", 52, entrance)):
        scenes[name] = Scene(seed)
        with scenes[name].at(0, 0, layout.HOTEL["front"], ry=180):
            make(scenes[name])
    for name, seed, make in (("walls", 53, side_and_back), ("roof", 54, roof)):
        scenes[name] = Scene(seed)
        make(scenes[name])
    return scenes
