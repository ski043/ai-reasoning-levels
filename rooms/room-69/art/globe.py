"""The world outside the room: the little house in the snow, its balcony, the wooden base and the red button.

All of it stands inside a glass dome. The base is modelled in the same metres as the room, although it is only
ever seen forty-five times smaller, on the table.
"""
import math

import bmesh
import numpy as np
from mathutils import Matrix, Vector

from furniture import BLACK, CANDLES, ROSE, SKY, TAN, TEAL, champagne, coupe, mixed, party_hat
from house import CREAM, EAVE, FIR, FIR_LIGHT, FRONT, GOLD, INK, IRON, OCHRE, RED, SLOPE, SLOPE_TILT, WHITE, picture, print_uvs, srgb
from shapes import (STATE, TAU, at, ball, bezier, bone, box, cushion, cylinder, emit, group, lathe, loose, polygon, prism, ring,
                    sheet, tube)

GROUND = -2.8
DOME = {"center": (0.0, 0.6, 0.85), "radius": 9.5}
RIM = math.sqrt(DOME["radius"] ** 2 - (DOME["center"][1] - GROUND) ** 2)  # radius of the dome where it meets the snow
SCALE = 45
PLASTER = srgb("#ecd3bd")
STONE = srgb("#a9a6a4")
SNOW = srgb("#f7f9ff")
GLOW = (1.0, 0.66, 0.30)
SIDE, REAR, FACE = 3.9, -3.3, 3.3  # outer faces of the walls
RIDGE_Z, RIDGE_Y = -1.05, 5.2
ALONG = 4.868  # from the eave line up to the ridge, measured on the roof


class Soft:
    """Smooth random hills for snow."""

    def __init__(self, seed):
        self.grid = np.random.default_rng(seed).uniform(-1, 1, (64, 64))

    def __call__(self, x, y):
        i, j = math.floor(x), math.floor(y)
        u, v = x - i, y - j
        i, j = i % 64, j % 64
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        g = self.grid
        i2, j2 = (i + 1) % 64, (j + 1) % 64
        return float((g[i, j] * (1 - u) + g[i2, j] * u) * (1 - v) + (g[i, j2] * (1 - u) + g[i2, j2] * u) * v)


def blanket(rect, thick, place, holes=(), seed=1, step=0.28, wavy=0.05, lumps=1.0, tint=SNOW):
    """Snow lying on a flat board: rounded, slightly overhanging rims, soft hills. Local x/y is the board, z is up."""
    x0, y0, x1, y1 = rect
    r = thick / 2
    soft = Soft(seed)
    rim = [r * k * 0.3 for k in range(6)]

    def lines(a, b, cuts):
        found = {a + q for q in rim} | {b - q for q in rim}
        for low, high in cuts:
            found |= {low - q for q in rim} | {high + q for q in rim}
        n = max(1, round((b - a) / step))
        found |= {a + (b - a) * k / n for k in range(1, n)}
        found = sorted(q for q in found if a - 1e-9 <= q <= b + 1e-9)
        kept = [found[0]]
        exact = {a, b} | {q for cut in cuts for q in cut}
        for q in found[1:]:
            if q - kept[-1] < r * 0.2:
                if any(abs(q - e) < 1e-9 for e in exact):
                    kept[-1] = q
                continue
            kept.append(q)
        return kept

    xs = lines(x0, x1, [(h[0], h[2]) for h in holes])
    ys = lines(y0, y1, [(h[1], h[3]) for h in holes])

    def border(x, y):
        """Distance to the nearest rim and the direction that leads out over it."""
        best = min((x - x0, (-1, 0)), (x1 - x, (1, 0)), (y - y0, (0, -1)), (y1 - y, (0, 1)))
        for a, b, c, d in holes:
            dx, dy = max(a - x, 0, x - c), max(b - y, 0, y - d)
            far = math.hypot(dx, dy)
            if far < best[0]:
                out = (math.copysign(dx, (a + c) / 2 - x), math.copysign(dy, (b + d) / 2 - y))
                n = math.hypot(*out)
                best = (far, (out[0] / n, out[1] / n) if n > 1e-9 else ((1, 0) if min(abs(x - a), abs(x - c)) < 1e-6 and x < a + 1e-6 else (-1, 0) if abs(x - c) < 1e-6 else (0, 1) if abs(y - b) < 1e-6 else (0, -1)))
        return best

    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    verts = {}

    def vertex(i, j):
        if (i, j) not in verts:
            x, y = xs[i], ys[j]
            d, out = border(x, y)
            angle = math.radians(-62 + 152 * min(1, max(0, d) / (1.5 * r)))
            slide = d - (r - r * math.cos(angle)) if d < 1.5 * r else 0
            wave = wavy * soft(x * 1.7 + 9, y * 1.7) * max(0, 1 - d / (3 * r))
            lift = (r + r * math.sin(angle)) * (1 + 0.32 * soft(x * 0.9 * lumps, y * 0.9 * lumps + 31) + 0.12 * lumps * soft(x * 2.6 * lumps + 5, y * 2.6 * lumps))
            verts[i, j] = bm.verts.new((x + out[0] * (slide + wave), y + out[1] * (slide + wave), lift))
        return verts[i, j]

    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            mx, my = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if any(a < mx < c and b < my < d for a, b, c, d in holes):
                continue
            face = bm.faces.new([vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)])
            for loop in face.loops:
                loop[layer].uv = (loop.vert.co.x, loop.vert.co.y)
    return emit(bm, "snow", tint, place, uv="keep", closed=False, smooth=80)


def cap(width, depth, thick, place, seed=1, wavy=0.03, step=0.13):
    """Snow on something level."""
    blanket((-width / 2, -depth / 2, width / 2, depth / 2), thick, place @ at(tilt=-90), seed=seed, step=step, wavy=wavy, lumps=1.6)


def loaf(length, width, thick, place, seed=1):
    """Snow on a rail or a sill: a long soft roll along x that bulges a little over both sides."""
    soft = Soft(seed)
    n = max(8, round(length / 0.035))

    def surface(u, v):
        x = (0.5 - 0.5 * math.cos(math.pi * u)) * 0.35 + u * 0.65  # closer together towards the ends
        x = (x - 0.5) * length
        end = min(1, (length / 2 - abs(x)) / (thick * (1.5 + 0.6 * soft(3 + seed, math.copysign(5, x)))))
        end = math.sqrt(max(0, 1 - (1 - end) ** 2))
        angle = math.radians(-52 + 284 * v)
        high = thick * (0.80 + 0.30 * soft(x * 2.3, 11) + 0.12 * soft(x * 7.0, 23)) * end
        wide = width / 2 * (1.04 + 0.13 * soft(x * 3.1 + 7, 2.0 + v)) * end**0.6
        bump = 1 + 0.07 * soft(x * 11, v * 6 + 40)
        return x, high * (0.42 + 0.60 * math.sin(angle) * bump), wide * math.cos(angle) * bump

    sheet(surface, n, 14, "snow", SNOW, place, size=(length, width + 2 * thick), smooth=80)


def drift(points, high, seed):
    """Loose snow blown into a corner: a low heap that runs out to nothing. `points` are (x, y, z, radius) blobs."""
    soft = Soft(seed)
    cell = 0.05
    x0, z0 = (min(p[k] - p[3] for p in points) - 3 * cell for k in (0, 2))
    x1, z1 = (max(p[k] + p[3] for p in points) + 3 * cell for k in (0, 2))
    nx, nz = round((x1 - x0) / cell), round((z1 - z0) / cell)

    def level(x, z):
        """Above zero where snow lies."""
        most = math.log(sum(math.exp(9 * max(-1.5, 1 - ((x - px) ** 2 + (z - pz) ** 2) / r**2)) for px, _, pz, r in points)) / 9
        return most - 0.13 + 0.16 * soft(x * 3.1, z * 3.1) + 0.07 * soft(x * 8.3 + 5, z * 8.3)

    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    verts, lies = {}, {}
    for i in range(nx + 1):
        for j in range(nz + 1):
            x, z = sx, sz = x0 + i * cell, z0 + j * cell
            f = level(x, z)
            lies[i, j] = f > 0
            for _ in range(5 if f <= 0 else 0):  # what lies just outside moves to the edge of the snow
                gx, gz = (level(x + 0.004, z) - f) / 0.004, (level(x, z + 0.004) - f) / 0.004
                k = -f / max(gx * gx + gz * gz, 1e-3)
                x, z = x + gx * k, z + gz * k
                f = level(x, z)
            if not lies[i, j] and math.hypot(x - sx, z - sz) > 1.6 * cell:
                x, z = sx, sz
            y = high * f**0.7 * (1 + 0.4 * soft(x * 4.3, z * 4.3 + 9)) if lies[i, j] else 0
            verts[i, j] = bm.verts.new((x, points[0][1] + 0.002 + y, z))
    for i in range(nx):
        for j in range(nz):
            corners = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
            if any(lies[c] for c in corners):
                face = bm.faces.new([verts[c] for c in corners])
                for loop in face.loops:
                    loop[layer].uv = (loop.vert.co.x, loop.vert.co.z)
    for vert in [v for v in bm.verts if not v.link_faces]:
        bm.verts.remove(vert)
    emit(bm, "snow", SNOW, uv="keep", closed=False, smooth=80, unrolled=True)


SURFACE = Soft(5)


def ground_height(x, z):
    """Fresh snow: soft hills, banked up against the house, trodden down where somebody walked."""
    dx, dz = max(abs(x) - SIDE, 0), max(z - FACE, REAR - z, 0)
    d = math.hypot(dx, dz)
    far = math.hypot(x, z - DOME["center"][2])
    under = math.exp(-((x / 2.9) ** 4)) * math.exp(-(((z - 4.1) / 1.3) ** 4))  # sheltered by the balcony
    y = GROUND + 0.16 * SURFACE(x * 0.42 + 3, z * 0.42) + 0.06 * SURFACE(x * 1.1, z * 1.1 + 17)
    y += 0.95 * math.exp(-d / 0.75) * (1 - 0.85 * under) - 0.10 * under
    y += 0.30 * max(0, (far - 6.8) / 2.0) ** 2
    path = math.exp(-(((x - path_x(z)) / 0.42) ** 2)) * (1 if z > FACE else 0)
    return y - 0.13 * path


def path_x(z):
    return 0.55 * math.sin((z - FACE) * 0.75)


def ground():
    cx, cz = DOME["center"][0], DOME["center"][2]
    nu, nv = 132, 46
    edge = RIM - 0.10

    def height(u, v):
        a, r = -u * TAU, edge * v**0.92
        x, z = cx + r * math.sin(a), cz + r * math.cos(a)
        return x, ground_height(x, z), z

    bm = bmesh.new()
    layer = bm.loops.layers.uv.verify()
    rows = [[bm.verts.new(height(0, 0))]] + [[bm.verts.new(height(i / nu, j / nv)) for i in range(nu)] for j in range(1, nv + 1)]
    for j in range(nv):
        for i in range(nu):
            k = (i + 1) % nu
            quad = [rows[j + 1][i], rows[j + 1][k], rows[j][k], rows[j][i]] if j else [rows[1][i], rows[1][k], rows[0][0]]
            x = sum(v.co.x for v in quad) / len(quad)
            z = sum(v.co.z for v in quad) / len(quad)
            if abs(x) < SIDE - 0.25 and REAR + 0.25 < z < FACE - 0.25:
                continue  # under the house
            face = bm.faces.new(quad[::-1])
            for loop in face.loops:
                loop[layer].uv = (loop.vert.co.x, loop.vert.co.z)
    bm.normal_update()
    for face in bm.faces:
        if face.normal.y < 0:
            face.normal_flip()
    emit(bm, "snow", SNOW, uv="keep", closed=False, smooth=80)
    # footprints that lead from the door to the glass, and stop there
    side, z = 1, 3.75
    while z < 9.15:
        slope = path_x(z + 0.05) - path_x(z - 0.05)
        x = path_x(z) + side * 0.10
        turn = math.degrees(math.atan2(slope, 0.1)) + side * 5
        y = max(ground_height(x + a, z + b) for a in (-0.05, 0.05) for b in (-0.13, 0, 0.13)) + 0.004
        sole = [(0.052 * math.sin(t) * (1 if math.cos(t) > 0 else 0.86), 0.15 * math.cos(t)) for t in np.linspace(0, TAU, 19)[:-1]]
        polygon([(p[0], 0, p[1]) for p in sole], "snow", srgb("#8fa4d6"), place=at(x, y, z, turn=turn))
        side, z = -side, z + 0.33


# --- the house ----------------------------------------------------------------


def slope_frame():
    """On the front roof: x sideways, y up along the slope, z away from it."""
    return at(0, EAVE, FRONT, tilt=SLOPE_TILT)


def back_frame():
    tilt = math.degrees(math.atan2(RIDGE_Z - REAR, RIDGE_Y - 4.15))
    return at(0, RIDGE_Y, RIDGE_Z, turn=180) @ at(tilt=-tilt) @ at(roll=180)


BACK_LENGTH = math.hypot(RIDGE_Z - REAR, RIDGE_Y - 4.15) + 0.42


def shell():
    y0 = GROUND - 0.15
    with group(density=0.55):
        eave = 2.36
        front_y = lambda z: RIDGE_Y + (RIDGE_Z - z) * (3.9 - 2.5) / 2.1
        for s in (-1, 1):
            line = [(FACE, y0), (REAR, y0), (REAR, 4.12), (RIDGE_Z, RIDGE_Y - 0.03), (FACE, front_y(FACE) + 0.02)]
            points = [(s * SIDE, y, z) for z, y in line]
            polygon(points if s > 0 else points[::-1], "stucco", PLASTER)
        polygon([(SIDE, y0, REAR), (-SIDE, y0, REAR), (-SIDE, 4.12, REAR), (SIDE, 4.12, REAR)], "stucco", PLASTER)
        polygon([(-SIDE, y0, FACE), (SIDE, y0, FACE), (SIDE, 0.02, FACE), (-SIDE, 0.02, FACE)], "stucco", PLASTER)
        for s in (-1, 1):  # beside the glazed front of the room
            box((0.29, EAVE + 0.02, 0.30), "stucco", PLASTER, at(s * 3.745, EAVE / 2, 3.15), bevel=0, grain="y")
    # stone corners and a wooden belt between the storeys
    for sx in (-1, 1):
        for z in (REAR, FACE):
            for k in range(7):
                long = 0.42 if k % 2 else 0.28
                box((long, 0.34, 0.70 - long), "stucco", STONE, at(sx * (SIDE + 0.03 - long / 2 + 0.02), GROUND + 0.25 + k * 0.36, z + math.copysign(0.05 - (0.70 - long) / 2, z)), bevel=0.02)
    for s in (-1, 1):
        box((0.10, 0.22, 6.76), "walnut", place=at(s * (SIDE + 0.03), -0.10, 0), bevel=0.012)
        for z in np.linspace(-3.0, 3.0, 9):
            box((0.16, 0.14, 0.12), "walnut", place=at(s * (SIDE + 0.06), -0.27, z), bevel=0.012)
    box((7.96, 0.22, 0.10), "walnut", place=at(0, -0.10, REAR - 0.03), bevel=0.012)
    box((7.96, 0.24, 0.12), "walnut", place=at(0, -0.10, FACE + 0.04), bevel=0.012)


def roof():
    with group(density=0.6):
        with group(place=slope_frame()):
            low = -0.62
            for s in (-1, 1):
                box((0.98, ALONG - low, 0.12), "shingles", srgb("#8d7d72"), at(s * 3.80, (ALONG + low) / 2, 0.12), bevel=0.01, grain="x")
                box((0.05, ALONG - low, 0.26), "painted", FIR, at(s * 4.30, (ALONG + low) / 2, 0.09), bevel=0.008)
            box((6.7, ALONG - SLOPE - 0.04, 0.12), "shingles", srgb("#8d7d72"), at(0, (ALONG + SLOPE + 0.04) / 2, 0.12), bevel=0.01, grain="x")
            box((8.62, 0.05, 0.20), "painted", FIR, at(0, low, 0.10), bevel=0.008)
            box((6.62, 0.62, 0.05), "painted", FIR_LIGHT, at(0, -0.31, 0.055), bevel=0.008)
            blanket((-4.36, low - 0.05, 4.36, ALONG + 0.10), 0.30, at(0, 0, 0.16), holes=[(-3.22, 0.10, 3.22, SLOPE - 0.02)], seed=11)
        with group(place=back_frame()):
            length = BACK_LENGTH
            box((8.60, length, 0.12), "shingles", srgb("#8d7d72"), at(0, length / 2, 0.05), bevel=0.01, grain="x")
            for s in (-1, 1):
                box((0.05, length, 0.26), "painted", FIR, at(s * 4.30, length / 2, 0.02), bevel=0.008)
            box((8.62, 0.05, 0.20), "painted", FIR, at(0, length, 0.03), bevel=0.008)
            blanket((-4.36, -0.10, 4.36, length + 0.06), 0.30, at(0, 0, 0.09), seed=12)
        lathe([(0, -4.4), (0.17, -4.39), (0.20, -4.25), (0.20, 4.25), (0.17, 4.39), (0, 4.4)], "snow", SNOW, at(0, RIDGE_Y + 0.33, RIDGE_Z, roll=90),
              sides=14, wave=lambda t, y: 1 + 0.18 * SURFACE(y * 1.3 + 40, t * 0.6), smooth=80)
    rng = np.random.default_rng(4)
    with group(layer="glass"):  # icicles along the eaves
        for s in range(44):
            x = rng.uniform(-4.2, 4.2)
            y, z = 2.50 - 0.62 * 0.555, FRONT + 0.62 * 0.832 + 0.02
            long = rng.uniform(0.07, 0.30) * (1 if rng.random() > 0.3 else 1.6)
            thick, phase = rng.uniform(0.75, 1.3), rng.uniform(0, 6)
            line = [(0, -long)] + [((0.003 + 0.017 * (1 - t) ** 1.25) * thick * (1 + 0.13 * math.sin(phase + t * long * 95)), -long * t) for t in np.linspace(0.985, 0, 13)] + [(0.026 * thick, 0.045), (0, 0.05)]
            lathe(line, "glass", srgb("#cfe2ff"), at(x, y - 0.02, z), sides=9, smooth=80)


def chimney():
    with group(density=0.5):
        x, z = -4.02, -0.6
        # the lower half is slimmer on the inside, which leaves room for the hearth
        box((0.44, 4.55, 1.10), "stucco", STONE, at(x - 0.09, -0.725, z), bevel=0.03, grain="y")
        box((0.62, 4.45, 1.10), "stucco", STONE, at(x, 3.775, z), bevel=0.03, grain="y")
        box((0.70, 0.10, 1.18), "stucco", STONE, at(x, 1.55, z), bevel=0.02)
        box((0.80, 0.12, 1.28), "stucco", STONE, at(x, 6.28, z), bevel=0.03)
        box((0.72, 0.16, 1.20), "stucco", STONE, at(x, 6.12, z), bevel=0.03)
        for dz in (-0.27, 0.27):
            lathe([(0, 0), (0.13, 0), (0.11, 0.34), (0.14, 0.37), (0.14, 0.42), (0.09, 0.42), (0.085, 0.2), (0, 0.2)], "stucco", srgb("#b9694a"), at(x, 6.33, z + dz), sides=18)
        cap(0.84, 0.42, 0.16, at(x, 6.33, z), 21)


def outer_window(place, width, height, lit=True, shutters=0, tint=GLOW, sill=True):
    """`shutters`: 0 none, 1 open, 2 closed."""
    with group(place=place):
        frame = 0.07
        for x in (-1, 1):
            box((frame, height + 2 * frame, 0.10), "painted", CREAM, at(x * (width + frame) / 2, 0, 0.03), bevel=0.01)
            box((width + 2 * frame, frame, 0.10), "painted", CREAM, at(0, x * (height + frame) / 2, 0.03), bevel=0.01)
        if shutters < 2:
            points = [(-width / 2, -height / 2, 0.012), (width / 2, -height / 2, 0.012), (width / 2, height / 2, 0.012), (-width / 2, height / 2, 0.012)]
            polygon(points, "window" if lit else "bakelite", tint if lit else (0.02, 0.03, 0.06), uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
            box((0.035, height, 0.05), "painted", FIR, at(0, 0, 0.03), bevel=0.006)
            for y in (-height / 6, height / 6):
                box((width, 0.03, 0.045), "painted", FIR, at(0, y, 0.03), bevel=0.006)
        if shutters:
            for x in (-1, 1):
                w = width / 2 - 0.01
                centre = x * (width / 2 + frame + 0.02 + w / 2) if shutters == 1 else x * (w / 2 + 0.005)
                with group(place=at(centre, 0, 0.05)):
                    heart = [(p[0] * 0.055, 0.22 * height + p[1] * 0.055) for p in heart_line(14)]
                    prism([(-w / 2, -height / 2), (w / 2, -height / 2), (w / 2, height / 2), (-w / 2, height / 2)], 0.035, "painted", FIR_LIGHT, holes=[heart], bevel=0.006)
                    for y in (-0.36, 0.0, 0.40):
                        box((w - 0.05, 0.05, 0.02), "painted", FIR_LIGHT, at(0, y * height, 0.024), bevel=0.006)
        if sill:
            box((width + 0.30, 0.06, 0.20), "stucco", STONE, at(0, -height / 2 - 0.10, 0.10), bevel=0.012)
            loaf(width + 0.28, 0.19, 0.10, at(0, -height / 2 - 0.072, 0.105), seed=int(abs(width * 100)) % 50)


def heart_line(n):
    """A heart about two units wide, counter-clockwise from its tip."""
    points = []
    for k in range(n):
        t = math.pi + TAU * k / n
        points.append((-(16 * math.sin(t) ** 3) / 16, (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 16))
    return points


def facade():
    with group(density=0.7):
        for x in (-2.35, 2.35):
            outer_window(at(x, -1.35, FACE), 0.95, 1.05, shutters=1)
        for s in (-1, 1):
            turn = 90 * s
            for z in (1.7,) if s < 0 else (-1.7, 1.2):
                outer_window(at(s * SIDE, -1.30, z, turn=turn), 0.85, 1.0, shutters=1)
            for z in ((1.6, -2.2) if s < 0 else (0.2, 1.75)):
                outer_window(at(s * SIDE, 1.45, z, turn=turn), 0.85, 1.25, shutters=2)
        for x in (-2.2, 0, 2.2):
            outer_window(at(x, -1.30, REAR, turn=180), 0.85, 1.0, shutters=1)
            outer_window(at(x, 1.65, REAR, turn=180), 0.85, 1.25, shutters=2)
        outer_window(at(-3.9, 3.55, -1.05 + 1.35, turn=-90), 0.5, 0.5, tint=(1.0, 0.55, 0.22), sill=False)
        outer_window(at(3.9, 3.95, -1.05, turn=90), 0.55, 0.55, tint=(1.0, 0.60, 0.26), sill=False)
        # the front door under the balcony
        with group(place=at(0, GROUND + 0.02, FACE)):
            box((1.25, 2.35, 0.10), "stucco", STONE, at(0, 1.12, 0.03), bevel=0.02, grain="y")
            box((0.98, 2.08, 0.08), "walnut", place=at(0, 1.02, 0.07), bevel=0.01, grain="y")
            for x in (-0.24, 0.24):
                box((0.36, 0.72, 0.03), "walnut", place=at(x, 0.50, 0.115), bevel=0.014, segments=1)
                polygon([(x - 0.17, 1.02, 0.114), (x + 0.17, 1.02, 0.114), (x + 0.17, 1.86, 0.114), (x - 0.17, 1.86, 0.114)], "window", GLOW, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
                for px in (-0.18, 0.18):
                    box((0.03, 0.90, 0.03), "walnut", place=at(x + px, 1.44, 0.12), bevel=0.006)
            ball(0.035, "brass", GOLD, at(0.40, 1.0, 0.15), sides=16)
            ring(0.17, 0.045, "matte", srgb("#2f6b3c"), at(0, 1.46, 0.17, tilt=90), sides=26, tube_sides=8)
            for a in range(0, 360, 45):
                ball(0.017, "lacquer", srgb("#b8443a"), at(0.17 * math.sin(math.radians(a)), 1.46 + 0.17 * math.cos(math.radians(a)), 0.215), sides=8)
        # the door to the corridor, seen from the other side: it leads nowhere
        with group(place=at(SIDE, 0, -2.0, turn=90)):
            for x in (-0.5, 0.5):
                box((0.10, 2.16, 0.10), "painted", CREAM, at(x, 1.08, 0.03), bevel=0.012)
            box((1.16, 0.12, 0.12), "painted", CREAM, at(0, 2.14, 0.04), bevel=0.012)
            box((0.90, 2.06, 0.06), "painted", FIR, at(0, 1.03, 0.02), bevel=0.006, grain="y")
            for x in (-0.2, 0.2):
                for y, t in ((0.54, 0.62), (1.42, 0.86)):
                    box((0.28, t, 0.02), "painted", FIR, at(x, y, 0.052), bevel=0.0095, segments=1)
            ball(0.03, "brass", GOLD, at(0.37, 1.0, 0.09), sides=16)
            box((1.0, 0.05, 0.22), "walnut", place=at(0, -0.02, 0.11), bevel=0.01)
            loaf(0.98, 0.2, 0.09, at(0, 0.003, 0.11), 33)
            wall_lamp(at(0.78, 1.75, 0))
        wall_lamp(at(-0.92, -0.95, FACE))
        wall_lamp(at(0.92, -0.95, FACE))


LANTERNS = []


def wall_lamp(place):
    with group(place=place):
        box((0.10, 0.18, 0.03), "iron", IRON, at(0, 0, 0.015), bevel=0.008)
        tube(bezier([(0, 0.03, 0.03), (0, 0.10, 0.10), (0, 0.10, 0.19), (0, 0.04, 0.21)], 5), 0.010, "iron", IRON, sides=8)
        lantern(at(0, -0.21, 0.21, size=0.8))


def lantern(place):
    with group(place=place):
        ball(0.055, "fairy", (1.0, 0.66, 0.30), at(0, 0.135), sides=14)
        for a in range(4):
            x, z = 0.085 * math.sin(TAU * (a + 0.5) / 4), 0.085 * math.cos(TAU * (a + 0.5) / 4)
            tube([(x * 0.85, 0.02, z * 0.85), (x * 1.15, 0.25, z * 1.15)], 0.006, "iron", IRON, sides=6)
        lathe([(0, 0), (0.085, 0), (0.085, 0.022), (0, 0.025)], "iron", IRON, at(turn=45), sides=4, smooth=20)
        lathe([(0, 0.24), (0.125, 0.24), (0.120, 0.262), (0.04, 0.325), (0, 0.33)], "iron", IRON, at(turn=45), sides=4, smooth=20)
        ring(0.02, 0.004, "iron", IRON, at(0, 0.35, 0, tilt=90), sides=14, tube_sides=6)
        LANTERNS.append(tuple(STATE["place"] @ Vector((0, 0.135, 0))))


def letters():
    """HOTEL, in bulbs, up on the ridge."""
    y0, high, wide, bar = RIDGE_Y + 0.62, 0.92, 0.60, 0.15
    z = RIDGE_Z
    glyphs = {
        "H": [((0, 0), (0, 1)), ((1, 0), (1, 1)), ((0, 0.5), (1, 0.5))],
        "T": [((0, 1), (1, 1)), ((0.5, 0), (0.5, 1))],
        "E": [((0, 0), (0, 1)), ((0, 1), (1, 1)), ((0, 0.5), (0.85, 0.5)), ((0, 0), (1, 0))],
        "L": [((0, 0), (0, 1)), ((0, 0), (1, 0))],
    }
    step = 1.0
    with group(density=0.4):
        for k, letter in enumerate("HOTEL"):
            left = (k - 2) * step - wide / 2
            if letter == "O":
                outer = [((wide + bar) / 2 * math.sin(-t), (high + bar) / 2 * math.cos(t)) for t in np.linspace(0, TAU, 37)[:-1]]
                inner = [((wide - bar) / 2 * math.sin(-t), (high - bar) / 2 * math.cos(t)) for t in np.linspace(0, TAU, 37)[:-1]]
                prism(outer, 0.12, "painted", INK, at(left + wide / 2, y0 + high / 2, z), holes=[inner], bevel=0.008)
                points = [(left + wide / 2 + wide / 2 * math.sin(t), y0 + high / 2 + high / 2 * math.cos(t)) for t in np.linspace(0, TAU, 19)[:-1]]
            else:
                points = []
                for (ax, ay), (bx, by) in glyphs[letter]:
                    a, b = Vector((left + ax * wide, y0 + ay * high)), Vector((left + bx * wide, y0 + by * high))
                    long = (b - a).length + bar
                    angle = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
                    box((long, bar, 0.12), "painted", INK, at((a.x + b.x) / 2, (a.y + b.y) / 2, z, roll=angle), bevel=0.008)
                    n = max(2, round((b - a).length / 0.155))
                    points += [tuple(a.lerp(b, i / n)) for i in range(n + 1)]
            seen = []
            for x, y in points:
                if all(math.hypot(x - p, y - q) > 0.09 for p, q in seen):
                    seen.append((x, y))
                    for face in (-1, 1):
                        ball(0.042, "fairy", (1.0, 0.74, 0.36), at(x, y, z + face * 0.072), sides=8)
            if letter in "TE":
                loaf(wide, 0.13, 0.09, at(left + wide / 2, y0 + high + bar / 2 - 0.006, z), 40 + k)
        for y in (y0 - 0.14, y0 + 0.46):
            tube([(-2.45, y, z - 0.09), (2.45, y, z - 0.09)], 0.018, "iron", IRON, sides=8)
        for x in np.linspace(-2.4, 2.4, 7):
            tube([(x, RIDGE_Y, z - 0.09), (x, y0 + 0.5, z - 0.09)], 0.016, "iron", IRON, sides=8)
            tube([(x, RIDGE_Y - 0.05, z - 0.75), (x, y0 + 0.4, z - 0.10)], 0.012, "iron", IRON, sides=6)


# --- the balcony ---------------------------------------------------------------

FLOOR, OUT, HALF = -0.04, 4.9, 2.5


def balcony():
    with group(density=1.0):
        for k in range(12):
            z = FACE + 0.066 + k * 0.1325
            box((2 * HALF + 0.10, 0.045, 0.125), "walnut", srgb("#d8c8b8"), at(0, FLOOR - 0.0225, z), bevel=0.006)
        box((2 * HALF + 0.2, 0.18, 0.10), "walnut", place=at(0, FLOOR - 0.12, OUT), bevel=0.012)
        for x in (-2.35, -0.8, 0.8, 2.35):
            box((0.12, 0.16, OUT - FACE), "walnut", place=at(x, FLOOR - 0.13, (OUT + FACE) / 2), bevel=0.012)
        for x in (-2.35, 2.35):
            box((0.14, 2.75, 0.14), "walnut", place=at(x, FLOOR - 1.42, OUT - 0.16), bevel=0.014)
            for d in (-1, 1):
                if abs(x + d * 0.35) < 2.36:
                    tube([(x, FLOOR - 0.75, OUT - 0.16), (x + d * 0.5, FLOOR - 0.2, OUT - 0.16)], 0.045, "walnut", sides=8)
    heart = [(p[0] * 0.075, 0.30 + p[1] * 0.075) for p in heart_line(18)]
    def slat(place, w):
        outline = [(-w / 2, -0.38), (w / 2, -0.38), (w / 2, 0.36), (w / 2 - 0.05, 0.40), (-w / 2 + 0.05, 0.40), (-w / 2, 0.36)]
        neck = [(-w / 2, -0.38), (w / 2, -0.38), (w / 2, -0.12), (w / 2 - 0.045, -0.04), (w / 2 - 0.045, 0.04), (w / 2, 0.12), (w / 2, 0.40), (-w / 2, 0.40), (-w / 2, 0.12), (-w / 2 + 0.045, 0.04), (-w / 2 + 0.045, -0.04), (-w / 2, -0.12)]
        prism(neck, 0.026, "painted", FIR_LIGHT, place, holes=[[(x, y - 0.06) for x, y in heart]], bevel=0.005)
    n = 17
    for k in range(n):
        x = -HALF + 0.10 + (2 * HALF - 0.20) * (k + 0.5) / n
        slat(at(x, FLOOR + 0.52, OUT - 0.02), (2 * HALF - 0.20) / n - 0.022)
    for s in (-1, 1):
        for k in range(5):
            z = FACE + 0.06 + 1.44 * (k + 0.5) / 5
            slat(at(s * (HALF - 0.02), FLOOR + 0.52, z, turn=90 * s), 0.262)
    # posts, rails, handrail with snow
    for x, z in ((-HALF, OUT), (HALF, OUT), (-HALF + 0.02, FACE + 0.06), (HALF - 0.02, FACE + 0.06), (0, OUT)):
        box((0.10, 1.12 if x else 0.98, 0.10), "painted", FIR, at(x, FLOOR + (0.54 if x else 0.47), z - 0.02), bevel=0.012, grain="y")
        if z == OUT and x:
            ball(0.075, "painted", FIR, at(x, FLOOR + 1.15, z - 0.02), sides=18)
    for y, t in ((0.13, 0.055), (0.90, 0.055)):
        box((2 * HALF, t, 0.05), "painted", FIR, at(0, FLOOR + y, OUT - 0.055), bevel=0.01)
        for s in (-1, 1):
            box((0.05, t, OUT - FACE), "painted", FIR, at(s * (HALF - 0.055), FLOOR + y, (OUT + FACE) / 2), bevel=0.01)
    box((2 * HALF + 0.12, 0.05, 0.15), "walnut", place=at(0, FLOOR + 1.0, OUT - 0.02), bevel=0.016, segments=3)
    for s in (-1, 1):
        box((0.15, 0.05, OUT - FACE), "walnut", place=at(s * (HALF - 0.02), FLOOR + 1.0, (OUT + FACE) / 2 - 0.02), bevel=0.016, segments=3)
        loaf(OUT - FACE - 0.16, 0.140, 0.085, at(s * (HALF - 0.02), FLOOR + 1.024, (OUT + FACE) / 2 - 0.04, turn=90), 50 + s)
        x0, x1 = (0.33, HALF - 0.10) if s > 0 else (-HALF + 0.10, -0.33)  # left clear where hands lean
        loaf(x1 - x0, 0.140, 0.095, at((x0 + x1) / 2, FLOOR + 1.024, OUT - 0.02), 54 + s)
        drift([(s * 0.95, FLOOR, OUT - 0.10, 0.34), (s * 1.35, FLOOR, OUT - 0.18, 0.46), (s * 1.85, FLOOR, OUT - 0.20, 0.52), (s * 2.28, FLOOR, OUT - 0.25, 0.56),
               (s * 2.36, FLOOR, 4.25, 0.42), (s * 2.36, FLOOR, 3.85, 0.33)], 0.15, 60 + s)
    # a bench for two with a sheepskin of snow, a bottle left to cool, a sledge
    with loose("ice_bottle"):
        champagne(at(-1.42, FLOOR + 0.13, OUT - 0.34, tilt=11, roll=-13, turn=30))
    for name, x, z, level in (("glass_out1", -1.10, OUT - 0.34, 0.6), ("glass_out2", -1.00, OUT - 0.46, 0.3)):
        with loose(name):
            coupe(at(x, FLOOR + 0.15, z), level)
    with loose("lantern"):
        lantern(at(1.45, FLOOR + 0.16, OUT - 0.34, turn=20))
    sledge(at(2.12, FLOOR + 0.06, 3.60, turn=-90, tilt=-74))
    # fairy lights along the rail and the eave
    garland([(-HALF, FLOOR + 0.98, OUT + 0.075), (HALF, FLOOR + 0.98, OUT + 0.075)], 9, 0.085)
    for s in (-1, 1):
        garland([(s * (HALF + 0.075), FLOOR + 0.98, FACE + 0.1), (s * (HALF + 0.075), FLOOR + 0.98, OUT)], 3, 0.085)
    y, z = 2.50 - 0.66 * 0.555, FRONT + 0.66 * 0.832 + 0.05
    garland([(-4.25, y, z), (4.25, y, z)], 13, 0.11)


def garland(ends, sags, drop):
    a, b = Vector(ends[0]), Vector(ends[1])
    points = []
    for k in range(sags):
        for i in range(6):
            t = (k + i / 6) / sags
            points.append(a.lerp(b, t) + Vector((0, -drop * math.sin(math.pi * i / 6), 0)))
    points.append(b)
    tube([tuple(p) for p in points], 0.0045, "bakelite", (0.01, 0.03, 0.02), sides=5, caps=False)
    for k, p in enumerate(points):
        if k % 2 == 0:
            lathe([(0, -0.036), (0.012, -0.030), (0.0165, -0.018), (0.010, -0.002), (0.0, 0.0)], "fairy", (1.0, 0.68, 0.32), at(p.x, p.y, p.z), sides=8, smooth=80)


def sledge(place):
    with group(place=place):
        for s in (-1, 1):
            tube(bezier([(s * 0.16, 0.03, -0.46), (s * 0.16, 0.02, 0.0), (s * 0.16, 0.02, 0.34), (s * 0.16, 0.10, 0.50), (s * 0.16, 0.22, 0.50), (s * 0.16, 0.26, 0.42)], 5), 0.014, "maple", sides=8)
            for z in (-0.30, 0.20):
                tube([(s * 0.16, 0.02, z), (s * 0.13, 0.20, z)], 0.012, "maple", sides=8)
        for k in range(5):
            box((0.05, 0.014, 0.86), "maple", place=at(-0.13 + k * 0.065, 0.215, 0.0), bevel=0.004)
        for z in (-0.30, 0.20):
            box((0.34, 0.03, 0.03), "maple", place=at(0, 0.195, z), bevel=0.006)


# --- the garden ----------------------------------------------------------------

PROXIES = []


def tree(x, z, high, seed):
    """A bottle-brush tree. The bristles borrow their light from a plain cone (`proxy`) that is only used for baking."""
    rng = np.random.default_rng(seed)
    y = ground_height(x, z) - 0.05
    radius = high * 0.27
    with group(place=at(x, y, z, turn=float(rng.uniform(0, 360)), tilt=float(rng.uniform(-2, 2)))):
        cylinder(0.035 * high / 2, high * 0.16, "walnut", place=at(0, 0), sides=10)
        cylinder(radius * 0.42, 0.07, "maple", srgb("#c8a27a"), at(0, 0.0), sides=18)
        base = high * 0.12
        profile = lambda t: radius * (1 - t) ** 0.86 * (0.93 + 0.07 * math.cos(t * 34))
        with group(layer="proxy", density=0.35):
            proxy = lathe([(profile(t) * 0.92 + 0.004, base + (high - base) * t) for t in np.linspace(0, 0.985, 12)], "matte", srgb("#355f4c"), sides=16, closed=False, smooth=80)
        name = f"tree{seed}"
        proxy["proxy"] = name
        bm = bmesh.new()
        layer = bm.loops.layers.uv.verify()
        color = bm.loops.layers.float_color.new("tint_in")
        dark, green, frost = srgb("#16362b"), srgb("#3d7560"), srgb("#eef4ff")
        rows, bristles = int(26 + high * 11), []
        for j in range(rows):
            t = (j + 0.5) / rows
            r = profile(t)
            count = int(12 + 42 * r / radius)
            for i in range(count):
                a = TAU * (i + rng.random()) / count
                length = r * rng.uniform(0.80, 1.10)
                h = base + (high - base) * t + rng.uniform(-0.5, 0.5) * high / rows
                sag = -0.22 * length + rng.uniform(-0.03, 0.03) * high * 0.3
                w = 0.017 * high**0.5 * rng.uniform(0.7, 1.3)
                out, side = Vector((math.sin(a), 0, math.cos(a))), Vector((math.cos(a), 0, -math.sin(a)))
                root = out * length * 0.12 + Vector((0, h, 0))
                tip = out * length + Vector((0, h + sag, 0))
                spin = rng.uniform(-1.1, 1.1)
                lift = side * w * math.cos(spin) + Vector((0, w * math.sin(spin), 0))
                white = max(0.0, min(1.0, 0.35 + 0.75 * SURFACE(a * 2.2 + seed * 3, t * 9))) * (0.55 + 0.45 * t)
                bristles.append((root - lift, root + lift, tip, mixed(green, frost, white), a / TAU, t))
        rng.shuffle(bristles)  # so that drawing only the first few still makes a tree
        for low, high_, tip, bright, u, v in bristles:
            face = bm.faces.new([bm.verts.new(low), bm.verts.new(high_), bm.verts.new(tip)])
            for loop, c in zip(face.loops, (dark, dark, bright)):
                loop[color] = (*c, 1)
                loop[layer].uv = (u, v)  # where on the cone this bristle takes its light from
        brush = emit(bm, "matte", "layer", uv="keep", closed=False, smooth=5)
        brush["lit_by"] = name
        ball(0.03 * high**0.5, "fairy", (1.0, 0.78, 0.40), at(0, high + 0.02 * high**0.5), sides=10)
    PROXIES.append(name)


def garden():
    spots = [(-6.3, 3.9, 3.3), (-7.4, 1.6, 2.6), (-5.4, 6.0, 2.1), (6.2, 3.2, 3.0), (7.5, 0.8, 3.5), (5.3, 5.2, 1.9), (-5.9, -3.2, 3.8), (6.0, -3.0, 3.2),
             (-3.1, -5.6, 3.0), (0.4, -6.2, 3.6), (3.4, -5.5, 2.5), (-7.6, -1.0, 3.1), (4.2, 7.5, 1.5), (-4.0, 8.0, 1.7), (7.3, -1.9, 2.3)]
    for k, (x, z, h) in enumerate(spots):
        tree(x, z, h, k + 1)
    snowman(at(3.35, ground_height(3.35, 6.35) - 0.06, 6.35, turn=205))
    # lamp post
    x, z = -3.2, 6.55
    with group(place=at(x, ground_height(x, z) - 0.05, z)):
        lathe([(0, 0), (0.13, 0), (0.13, 0.06), (0.07, 0.14), (0.055, 0.3), (0.038, 0.34), (0.034, 2.1), (0.055, 2.14), (0.03, 2.18), (0, 2.2)], "iron", IRON, sides=16)
        lantern(at(0, 2.17, 0, size=1.5))
        cap(0.36, 0.36, 0.12, at(0, 2.60, 0), 71)
        LAMP_POST.append(LANTERNS[-1])
    # a letterbox nobody has emptied
    x, z = 1.55, 5.75
    with group(place=at(x, ground_height(x, z) - 0.05, z, turn=-20)):
        box((0.07, 1.0, 0.07), "walnut", place=at(0, 0.5), bevel=0.01)
        box((0.30, 0.26, 0.22), "painted", OCHRE, at(0, 1.08), bevel=0.02, segments=3)
        box((0.18, 0.018, 0.01), "bakelite", BLACK, at(0, 1.14, 0.112), bevel=0.002)
        polygon([(-0.055, 1.03, 0.1118), (0.075, 1.03, 0.1118), (0.075, 1.11, 0.1118), (-0.055, 1.11, 0.1118)], "print", uvs=print_uvs("envelope"), place=at(0.02, -0.02, 0.0012, roll=8))
        cap(0.33, 0.25, 0.14, at(0, 1.205), 72)


LAMP_POST = []


def snowman(place):
    with group(place=place, density=1.0):
        lump = lambda t, y: 1 + 0.03 * SURFACE(t * 1.3, y * 3 + 7)
        for y, r in ((0.40, 0.46), (1.02, 0.33), (1.50, 0.235)):
            rows = 14
            lathe([(r * math.sin(math.pi * k / rows) if 0 < k < rows else 0, y - r * 0.92 * math.cos(math.pi * k / rows)) for k in range(rows + 1)], "snow", SNOW, sides=26, wave=lump, smooth=90)
        lathe([(0.030, 0), (0.019, 0.10), (0.0, 0.21)], "matte", srgb("#f07a22"), at(0, 1.50, 0.215, tilt=84), sides=10, closed=False)
        for x in (-0.075, 0.075):
            ball(0.022, "bakelite", BLACK, at(x, 1.565, 0.208), sides=10)
        for k in range(5):
            a = (k - 2) * 0.32
            ball(0.012, "bakelite", BLACK, at(0.115 * math.sin(a), 1.425 - 0.028 * math.cos(a * 1.4) + 0.012, 0.222 * math.cos(a * 0.6)), sides=8)
        for y in (0.95, 1.12):
            ball(0.022, "bakelite", BLACK, at(0, y, 0.33), sides=10)
        for s in (-1, 1):
            tube(bezier([(s * 0.28, 1.08, 0), (s * 0.52, 1.24, 0.05), (s * 0.70, 1.46, 0.03)], 4), 0.014, "walnut", sides=6)
            tube([(s * 0.60, 1.33, 0.045), (s * 0.74, 1.36, 0.08)], 0.009, "walnut", sides=5)
        ring(0.205, 0.052, "wool", srgb("#3c6d8c"), at(0, 1.275, 0.01, size=(1, 0.8, 1)), sides=30, tube_sides=10)
        box((0.10, 0.36, 0.03), "wool", srgb("#3c6d8c"), at(0.11, 1.10, 0.235, tilt=-14, roll=8), bevel=0.012)
        with loose("snowman_hat"):
            party_hat(at(0.02, 1.695, 0.0, roll=-9, tilt=-5), (GOLD, srgb("#2b3f7a")), 0.36, 0.125)


# --- the base ------------------------------------------------------------------


def base():
    cx, cz = DOME["center"][0], DOME["center"][2]
    y = GROUND
    with group(place=at(cx, 0, cz), density=1 / 26, grain_scale=1 / SCALE):
        lathe([(RIM - 0.22, y - 0.05), (RIM - 0.22, y + 0.10), (RIM - 0.05, y + 0.26), (RIM + 0.20, y + 0.30), (RIM + 0.42, y + 0.16), (RIM + 0.46, y - 0.16), (RIM + 0.30, y - 0.34), (RIM + 0.05, y - 0.40)],
              "brass", GOLD, sides=128, closed=False, smooth=50)
        r = RIM
        lathe([(r - 0.3, y - 0.30), (r + 0.10, y - 0.36), (r + 0.42, y - 0.52), (r + 0.62, y - 0.86), (r + 0.66, y - 1.20), (r + 0.50, y - 1.42), (r + 0.52, y - 1.62), (r + 0.86, y - 1.80), (r + 0.98, y - 2.05),
               (r + 1.16, y - 4.20), (r + 1.18, y - 4.45), (r + 1.36, y - 4.62), (r + 1.62, y - 4.86), (r + 1.70, y - 5.25), (r + 1.62, y - 5.62), (r + 1.40, y - 5.80), (r + 1.40, y - 6.05), (0, y - 6.05)][::-1],
              "walnut", (1, 1, 1), sides=128, smooth=36)
        for dy, out in ((-1.50, 0.56), (-4.52, 1.30)):
            ring(r + out, 0.09, "brass", GOLD, at(0, y + dy), sides=128, tube_sides=10)
        front = r + 1.07
        with group(density=1 / 14):
            with group(place=at(0, y - 3.12, front, tilt=-5)):  # the button, in its brass collar
                lathe([(0.98, -0.25), (1.52, -0.25), (1.56, -0.02), (1.50, 0.12), (1.30, 0.22), (1.10, 0.24), (1.02, 0.16), (1.00, -0.05)], "brass", GOLD, at(tilt=90), sides=64, closed=False, smooth=50)
                for k in range(6):
                    ball(0.06, "brass", GOLD, at(1.40 * math.sin(TAU * k / 6), 1.40 * math.cos(TAU * k / 6), 0.17, size=(1, 1, 0.5)), sides=12)
                with group(bone=bone("button", tuple(at(cx, 0, cz) @ Vector((0, y - 3.12, front))))):
                    lathe([(0.97, -0.25), (0.97, 0.30), (0.93, 0.42), (0.80, 0.52), (0.55, 0.58), (0, 0.60)], "lacquer", srgb("#e0190f"), at(tilt=90), sides=64, closed=False, smooth=60)
            def on_base(angle, dy):
                a = math.radians(angle)
                return at(front * math.sin(a), y + dy, front * math.cos(a), turn=angle, tilt=-5)
            with group(place=on_base(23.5, -3.10)):
                box((4.10, 0.86, 0.08), "brass", GOLD, at(0, 0, 0.10), bevel=0.03)
                with group(density=1 / 8):
                    picture(3.95, 0.66, "plaque", at(0, 0, 0.145), "gloss_print")
                for x in (-1.93, 1.93):
                    ball(0.05, "brass", GOLD, at(x, 0, 0.15), sides=10)
            with group(place=on_base(-16, -2.30)):
                ball(0.13, "brass", GOLD, at(0, 0, 0.16), sides=18)
                pivot = STATE["place"] @ Vector((0, 0, 0.12))
                with group(bone=bone("hanger", tuple(pivot), swings=True), place=at(0, 0.02, 0.10, tilt=-7, roll=-4), density=1 / 7):
                    w, h = 1.30, 2.95
                    hole = [(0.24 * math.cos(t), -0.05 + 0.24 * math.sin(t)) for t in np.linspace(0, TAU, 21)[:-1]]
                    top, low = 0.42, 0.42 - h
                    prism([(-w / 2, low), (w / 2, low), (w / 2, top - 0.18), (w / 2 - 0.18, top), (-w / 2 + 0.18, top), (-w / 2, top - 0.18)], 0.035, "paper", CREAM, holes=[hole], bevel=0)
                    flat = [(-w / 2, low), (w / 2, low), (w / 2, top - 0.30), (-w / 2, top - 0.30)]
                    uv = print_uvs("hanger")
                    span = (top - 0.30 - low) / h
                    polygon([(*p, 0.019) for p in flat], "print", uvs=[uv[0], uv[1], (uv[1][0], uv[0][1] + (uv[2][1] - uv[0][1]) * span), (uv[0][0], uv[0][1] + (uv[2][1] - uv[0][1]) * span)])
            with group(place=on_base(90, -3.05), bone=bone("wind", tuple(at(cx, 0, cz) @ Vector((front, y - 3.05, 0))))):  # the key of its music box
                cylinder(0.16, 1.2, "brass", GOLD, at(0, 0, -0.1, tilt=90), sides=20)
                for s in (-1, 1):
                    outline = [(0.05 * s, -0.10), (0.05 * s, 0.10)] + [(s * (0.62 + 0.52 * math.cos(t)), 0.46 * math.sin(t)) for t in np.linspace(2.9, -2.9, 20)]
                    outline = outline if s < 0 else outline[::-1]
                    hole = [(s * (0.70 + 0.20 * math.cos(t)), 0.20 * math.sin(t)) for t in np.linspace(0, TAU, 15)[:-1]]
                    prism(outline, 0.14, "brass", GOLD, at(0, 0, 1.05), holes=[hole], bevel=0.03)


def build():
    for zone, steps in (("outside", (ground, shell, roof, chimney, facade, letters)), ("balcony", (balcony,)), ("garden", (garden,)), ("base", (base,))):
        with group(zone=zone):
            for step in steps:
                step()
