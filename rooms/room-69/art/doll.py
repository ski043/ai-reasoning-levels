"""The guest: a turned and painted wooden doll. It looks towards -z, its eyes are where the camera is.

The same doll is seen forty-five times larger outside the windows and forty-five times smaller in the globe.
"""
import math

import bmesh
import numpy as np
from mathutils import Vector

from furniture import BLACK, mixed, party_hat
from house import CREAM, GOLD, INK, WHITE, print_uvs, srgb
from shapes import TAU, at, ball, bezier, bone, box, cushion, cylinder, emit, group, lathe, ring, sheet, tube

COAT = srgb("#c0261c")
SKIN = srgb("#eac39c")
HAIR = srgb("#3a2116")
WOOL = srgb("#f3e9d6")
BLUE = srgb("#3c6d8c")
EYES = 1.62
UPPER, LOWER = 0.27, 0.25  # lengths of the two arm segments
SHOULDER = (0.215, 1.265, 0.0)


def head():
    r, y = 0.168, EYES - 0.012
    with group(bone=bone("head", (0, EYES - 0.13, 0.01))):
        ball(r, "lacquer", SKIN, at(0, y, 0.01, size=(0.94, 1.0, 0.94)), sides=44)
        # the painted face lies on the ball like a decal
        uv = print_uvs("face")
        def face(u, v):
            a, b = (u - 0.5) * 2.1, (v - 0.5) * 1.9
            q = r * 1.004
            return -0.94 * q * math.sin(a) * math.cos(b), y + q * math.sin(b), 0.01 - 0.94 * q * math.cos(a) * math.cos(b)
        bm = bmesh.new()
        layer = bm.loops.layers.uv.verify()
        n = 16
        grid = [[bm.verts.new(face(i / n, j / n)) for i in range(n + 1)] for j in range(n + 1)]
        for j in range(n):
            for i in range(n):
                f = bm.faces.new([grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]])
                for loop, (p, q) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    loop[layer].uv = (uv[0][0] + (uv[2][0] - uv[0][0]) * p / n, uv[0][1] + (uv[2][1] - uv[0][1]) * q / n)
        emit(bm, "gloss_print", uv="keep", closed=False, smooth=80)
        ball(0.021, "lacquer", srgb("#e39c7c"), at(0, y - 0.030, -0.150), sides=16)
        for x in (-1, 1):
            ball(0.030, "lacquer", SKIN, at(x * 0.157, y - 0.015, 0.015, size=(0.55, 1, 0.8)), sides=14)
        # hair with a parting and a bun
        rows, columns = 16, 40
        def hair(u, v):
            a = u * TAU
            front = max(0.0, math.cos(a - math.pi)) ** 1.5
            low = -0.62 + 1.30 * front
            b = low + (math.pi / 2 - low) * v
            q = r * (1.055 + 0.018 * math.sin(a * 15) * (1 - v) ** 0.5)
            return 0.94 * q * math.sin(a) * math.cos(b), y + q * math.sin(b), 0.01 + 0.94 * q * math.cos(a) * math.cos(b)
        sheet(hair, columns, rows, "lacquer", HAIR, size=(1, 0.3), wrap_u=True, smooth=80)
        ball(0.062, "lacquer", HAIR, at(0, y + 0.02, 0.200), sides=20)
        with group(place=at(0.045, y + 0.150, 0.015, roll=-13, tilt=6)):
            party_hat(at(), (GOLD, srgb("#2b3f7a")), 0.27, 0.088)
    with group(bone=bone("eyes", (0, EYES, -0.14))):
        for x in (-1, 1):
            a = x * 0.40
            q = r * 0.945
            ball(0.0155, "bakelite", BLACK, at(q * math.sin(a), EYES, 0.01 - q * math.cos(a), turn=-math.degrees(a), size=(1, 1.35, 0.42)), sides=18)
            ball(0.0044, "porcelain", WHITE, at(q * math.sin(a) + 0.005, EYES + 0.0095, 0.004 - q * math.cos(a)), sides=8)


def body():
    with group(bone=bone("body", (0, 0.45, 0))):
        lathe([(0, 0.36), (0.235, 0.36), (0.262, 0.375), (0.268, 0.40), (0.250, 0.52), (0.215, 0.72), (0.190, 0.90), (0.192, 1.02), (0.206, 1.14), (0.205, 1.24), (0.176, 1.32), (0.115, 1.375), (0.075, 1.395), (0, 1.40)],
              "lacquer", COAT, sides=48, squash=(1.0, 0.80), smooth=70)
        ring(0.258, 0.030, "wool", WOOL, at(0, 0.395, 0, size=(1, 1, 0.80)), sides=44, tube_sides=12)
        for k in range(4):
            y = 0.62 + k * 0.155
            z = -0.80 * np.interp(y, [0.52, 0.72, 0.90, 1.02, 1.14], [0.250, 0.215, 0.190, 0.192, 0.206])
            ball(0.017, "brass", GOLD, at(0, y, z, size=(1, 1, 0.6)), sides=14)
        lathe([(0.196, -0.024), (0.203, -0.018), (0.203, 0.018), (0.196, 0.024)], "leather", srgb("#3b2418"), at(0, 0.93, 0), sides=44, squash=(1.0, 0.80), closed=False)
        box((0.052, 0.046, 0.010), "brass", GOLD, at(0, 0.93, -0.164), bevel=0.004)
        cylinder(0.052, 0.16, "maple", place=at(0, 1.36), sides=24)
        ring(0.098, 0.040, "wool", WOOL, at(0, 1.415, 0.0, tilt=-4), sides=36, tube_sides=12)
        ring(0.090, 0.034, "wool", BLUE, at(0, 1.462, 0.004, tilt=5), sides=36, tube_sides=12)
        for s in (-1, 1):
            ball(0.050, "maple", place=at(s * SHOULDER[0], SHOULDER[1], SHOULDER[2]), sides=20)
    with group(bone=bone("scarf", (0.055, 1.40, -0.115))):
        def tail(u, v):
            y = 1.41 - 0.44 * v
            return 0.055 + 0.055 * (0.5 - u) * 1.7 + 0.02 * v, y, -0.128 - 0.055 * math.sin(v * 1.9) - 0.006 * math.sin(v * 9)
        sheet(tail, 6, 16, "wool", lambda co: WOOL if int((1.41 - co.y) / 0.063) % 2 else BLUE, size=(0.1, 0.44), thickness=0.016)
        for k in range(7):
            x = 0.055 + 0.055 * (0.5 - k / 6) * 1.7 + 0.02
            tube([(x, 0.975, -0.183), (x + 0.004, 0.925, -0.186)], 0.0055, "wool", WOOL, sides=6)


def legs():
    for name, s in (("leg_left", -1), ("leg_right", 1)):
        with group(bone=bone(name, (s * 0.095, 0.46, 0))):
            lathe([(0, 0.13), (0.040, 0.13), (0.046, 0.20), (0.052, 0.30), (0.058, 0.44), (0, 0.46)], "maple", sides=20, place=at(s * 0.095))
            lathe([(0, 0), (0.056, 0), (0.060, 0.010), (0.055, 0.06), (0.050, 0.12), (0.054, 0.165), (0.056, 0.175), (0.040, 0.180), (0, 0.18)], "lacquer", BLACK, at(s * 0.095, 0, 0.0), sides=22)
            ball(0.062, "lacquer", BLACK, at(s * 0.095, 0.038, -0.050, size=(0.92, 0.62, 1.25)), sides=20)
            box((0.105, 0.018, 0.20), "leather", srgb("#3b2418"), at(s * 0.095, 0.008, -0.030), bevel=0.008)


def mitten(side):
    """Hangs from the wrist at the origin, fingers down, thumb to the front, palm towards the body."""
    lathe([(0.036, 0.055), (0.046, 0.050), (0.049, 0.036), (0.045, 0.028), (0.049, 0.018), (0.045, 0.008), (0.048, -0.002), (0.042, -0.012)], "wool", BLUE, sides=36, closed=False)
    stripes = ((-0.105, -0.092), (-0.135, -0.122))
    rows = 22  # closer together towards the tip, which is seen right before the eyes
    heights = {-0.005 - 0.205 * math.sin(k / rows * math.pi / 2) for k in range(rows + 1)}
    heights |= {edge + d for stripe in stripes for edge in stripe for d in (-0.0005, 0.0005)}
    def width(y):
        t = (-0.005 - y) / 0.205
        full = 0.040 + 0.024 * math.sin(math.pi * min(1, t * 1.25) * 0.72)
        return full * math.sqrt(max(0.0, 1 - max(0.0, (t - 0.60) / 0.40) ** 2.4))
    lathe([(width(y), y) for y in sorted(heights)], "wool", lambda co: BLUE if any(low < co.y < high for low, high in stripes) else WOOL,
          sides=40, squash=(0.62, 1.0), closed=False, smooth=80)
    with group(place=at(-side * 0.004, -0.055, -0.040, tilt=38, roll=side * 6)):
        tip = [(0.026 * math.sin(k / 8 * math.pi / 2), -0.055 - 0.043 * math.cos(k / 8 * math.pi / 2)) for k in range(9)]
        lathe([*tip, (0.027, -0.025), (0.029, 0.01), (0.020, 0.03)], "wool", WOOL, sides=28, squash=(0.85, 1.0), closed=False, smooth=80)


def arms():
    for name, s in (("left", -1), ("right", 1)):
        x, y, z = s * (SHOULDER[0] + 0.045), SHOULDER[1], SHOULDER[2]
        with group(bone=bone(f"arm_{name}", (x, y, z)), place=at(x, y, z)):
            lathe([(0, -UPPER), (0.044, -UPPER + 0.004), (0.050, -UPPER + 0.03), (0.056, -0.10), (0.062, -0.02), (0.058, 0.025), (0.036, 0.050), (0, 0.058)], "lacquer", COAT, sides=26, smooth=70)
            ball(0.045, "maple", place=at(0, -UPPER - 0.012), sides=18)
        y -= UPPER + 0.012
        with group(bone=bone(f"fore_{name}", (x, y, z)), place=at(x, y, z)):
            lathe([(0, -LOWER + 0.03), (0.050, -LOWER + 0.032), (0.058, -LOWER + 0.05), (0.052, -0.09), (0.047, -0.03), (0.040, -0.018), (0, -0.016)], "lacquer", COAT, sides=40, smooth=70)
            ring(0.050, 0.014, "wool", WOOL, at(0, -LOWER + 0.036), sides=36, tube_sides=14)
        y -= LOWER
        with group(bone=bone(f"hand_{name}", (x, y, z)), place=at(x, y, z)):
            mitten(s)


def build():
    with group(layer="doll", zone="doll"):
        body()
        head()
        legs()
        arms()
