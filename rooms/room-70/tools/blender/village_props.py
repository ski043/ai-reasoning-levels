"""Street furniture, the snowman, the railway with its tunnel, and the two figures that move: train and skaters."""
from __future__ import annotations

import numpy as np

import village_layout as layout
from village_houses import BRASS, IRON, Scene, awning, lantern_head, pane
from village_kit import (BULB, METAL, PAINT, SNOW, STONE, WOOD, rgb, shade, smooth_noise, smoothstep)

TIMBER, OAK, RED = rgb("#4A2F1E"), rgb("#7A5232"), rgb("#A3201E")
LAMP_HEIGHT = 3.0


# ---- standing things -------------------------------------------------------------------------------------------------------

def street_lamp(b: Scene):
    green = rgb("#1B3A33")
    b.lathe([(0.17, -0.2), (0.17, 0.1), (0.12, 0.2), (0.09, 0.42), (0.052, 0.5)], green, METAL, 14)
    b.lathe([(0.052, 0.5), (0.042, LAMP_HEIGHT - 0.42), (0.075, LAMP_HEIGHT - 0.36), (0.03, LAMP_HEIGHT - 0.24)], green, METAL, 8)
    b.box((0, LAMP_HEIGHT - 0.7, 0), (0.5, 0.025, 0.025), shade(green, 0.35), METAL, 0)
    for x in (-0.25, 0.25):
        b.ball((x, LAMP_HEIGHT - 0.7, 0), 0.032, shade(BRASS, 0.6), METAL, 5, 3)
    with b.at(0, LAMP_HEIGHT, 0, ry=b.rng.uniform(0, 90)):
        lantern_head(b, 0.3, sides=14)
    b.light((0, LAMP_HEIGHT - 0.32, 0), 120, 0.12)  # just below the lantern, so that its floor throws no shadow
    b.halos.append([*b.world(0, LAMP_HEIGHT, 0), 1.0])


def light_pole(b: Scene, height):
    """A slim wooden mast that carries the strings of bulbs."""
    b.cylinder((0, -0.2, 0), (0, height, 0), 0.055, OAK, WOOD, 7, 0.04)
    b.cylinder((0, height - 0.32, 0), (0, height - 0.2, 0), 0.062, BRASS, METAL, 7)
    b.ball((0, height + 0.05, 0), 0.085, RED, PAINT, 7, 5)


def fence(b: Scene, line, ground):
    points = layout.spline(line, 1.05)
    p = np.column_stack([points[:, 0], ground.at(points[:, 0], points[:, 1]), points[:, 1]])
    for i, (x, y, z) in enumerate(p):
        with b.at(x, y, z, rz=b.rng.normal(0, 2.5), rx=b.rng.normal(0, 2.5), ry=b.rng.uniform(0, 90)):
            b.box((0, 0.3, 0), (0.1, 0.9, 0.1), shade(OAK, b.rng.uniform(0.7, 1.1)), WOOD, 0, skip="-y")
            b.snow_pad((0, 0.75, 0), (0.16, 0.16), 0.1, (5, 4))
        if i:
            for h in (0.3, 0.6):
                a, c = p[i - 1] + [0, h + b.rng.normal(0, 0.02), 0], p[i] + [0, h + b.rng.normal(0, 0.02), 0]
                b.cylinder(a - (c - a) * 0.08, c + (c - a) * 0.08, 0.035, shade(OAK, b.rng.uniform(0.75, 1.15)), WOOD, 4, caps=False)
            middle = (p[i - 1] + p[i]) / 2
            turn = -np.degrees(np.arctan2(p[i][2] - p[i - 1][2], p[i][0] - p[i - 1][0]))
            with b.at(middle[0], middle[1] + 0.625, middle[2], ry=turn, rz=np.degrees(np.arctan2(p[i][1] - p[i - 1][1], 1.05))):
                b.snow_pad((0, 0, 0), (0.98, 0.1), 0.075, (6, 3), 0.4)


def footbridge(b: Scene):
    """A humped wooden bridge along local z."""
    half, width, rise = 1.55, 1.15, 0.42
    arch = lambda z: 0.1 + rise * (1 - (z / half) ** 2)
    lean = lambda z: np.degrees(np.arctan(2 * rise * z / half ** 2))
    for i in range(17):
        z = (i - 8) / 8 * half
        with b.at(0, arch(z), z, rx=lean(z)):
            b.box((b.rng.normal(0, 0.012), 0, 0), (width, 0.05, 0.165), shade(OAK, b.rng.uniform(0.75, 1.15)), WOOD, 0.01, skip="-y")
    for x in (-1, 1):
        zs = np.linspace(-half, half, 9)
        b.tube([(x * width * 0.44, arch(z) - 0.1, z) for z in zs], 0.07, TIMBER, WOOD, 5)
        b.tube([(x * width * 0.5, arch(z) + 0.62, z) for z in zs], 0.036, TIMBER, WOOD, 5)
        b.tube([(x * width * 0.5, arch(z) + 0.32, z) for z in zs], 0.025, TIMBER, WOOD, 4)
        for z in np.linspace(-half * 0.95, half * 0.95, 5):
            b.box((x * width * 0.5, arch(z) + 0.3, z), (0.075, 0.76, 0.075), TIMBER, WOOD, 0, skip="-y")
        for z0, z1 in zip(zs[:-1], zs[1:]):
            z = (z0 + z1) / 2
            with b.at(x * width * 0.5, arch(z) + 0.65, z, rx=lean(z)):
                b.snow_pad((0, 0, 0), (0.1, 0.4), 0.08, (4, 5), 0.3)
    for z in (-0.95, 0.2, 1.0):
        with b.at(0.12, arch(z) + 0.02, z, rx=lean(z)):
            b.snow_pad((0, 0, 0), (0.8, 0.6), 0.09, (7, 6), 0.4)


def snowman(b: Scene):
    """Cast in two halves: a seam runs all the way over him."""
    balls = [(0.0, 0.5, 0.62), (0.03, 1.28, 0.44), (0.0, 1.86, 0.3)]
    white, coal = (1, 1, 1), rgb("#17181A")
    for x, y, r in balls:
        nu, nv = 29, 15
        a, h = np.meshgrid(np.linspace(0, 2 * np.pi, nu), np.linspace(-np.pi / 2, np.pi / 2, nv), indexing="ij")
        lump = 1 + 0.025 * smooth_noise(b.rng, (nu, nv), 2)
        lump[-1] = lump[0]
        p = np.stack([np.cos(h) * np.cos(a), np.sin(h) * 0.95, np.cos(h) * np.sin(a)], -1) * r * lump[..., None]
        b.surface(p + [x, y, 0], white, SNOW, wrap_u=True, flip=True)
        ring = np.linspace(-0.45 * np.pi, 1.45 * np.pi, 29)
        b.tube(np.stack([0.012 * np.sin(3 * ring) + x + (r + 0.004) * np.cos(ring), y + (r * 0.95 + 0.004) * np.sin(ring), 0 * ring - 0.02], 1), 0.014, white, SNOW, 4, cap=False)
    for x in (-0.1, 0.1):
        b.ball((x, 1.93, 0.275), 0.034, coal, PAINT, 9, 6)
    for x, y in ((-0.13, 1.79), (-0.07, 1.755), (0, 1.745), (0.07, 1.755), (0.13, 1.79)):
        b.ball((x, y, 0.275), 0.02, coal, PAINT, 7, 4)
    for y, z in ((1.44, 0.41), (1.27, 0.445), (1.08, 0.41)):
        b.ball((0.03, y, z), 0.036, coal, PAINT, 9, 6)
    b.cylinder((0, 1.855, 0.27), (0.02, 1.83, 0.6), 0.045, rgb("#E07A2C"), PAINT, 10, 0.006)
    scarf = rgb("#7E1F2A")
    a = np.linspace(0, 2 * np.pi, 15)
    b.tube(np.stack([0.27 * np.cos(a), 1.6 + 0.025 * np.sin(a), 0.26 * np.sin(a)], 1), 0.065, scarf, PAINT, 6, cap=False)
    b.tube([(0.12, 1.59, 0.26), (0.17, 1.46, 0.36), (0.2, 1.2, 0.42), (0.23, 0.98, 0.45)], [0.05, 0.055, 0.055, 0.06], scarf, PAINT, 5)
    with b.at(0, 2.08, -0.02, rz=-7, rx=-5):
        b.lathe([(0, 0), (0.33, 0.0), (0.335, 0.03), (0.215, 0.045), (0.2, 0.36), (0.215, 0.38), (0.0, 0.385)], coal, PAINT, 24)
        b.lathe([(0.221, 0.05), (0.219, 0.12)], RED, PAINT, 24)
        b.snow_pad((0.0, 0.388, 0), (0.42, 0.42), 0.11, (8, 8), heap=True)
    for side in (-1, 1):
        s = np.array([side, 1, 1])
        b.tube(np.array([(0.36, 1.4, 0.02), (0.62, 1.5, 0.08), (0.9, 1.72, 0.12)]) * s, [0.026, 0.02, 0.012], TIMBER, WOOD, 5)
        b.tube(np.array([(0.74, 1.6, 0.1), (0.86, 1.62, 0.17)]) * s, [0.014, 0.008], TIMBER, WOOD, 4)
        b.tube(np.array([(0.78, 1.63, 0.1), (0.8, 1.78, 0.09)]) * s, [0.014, 0.008], TIMBER, WOOD, 4)


def bench(b: Scene):
    for y, z, tilt in ((0.4, 0.0, 0), (0.4, 0.15, 0), (0.62, -0.13, 78), (0.77, -0.16, 78)):
        with b.at(0, y, z, rx=tilt):
            b.box((0, 0, 0), (1.5, 0.035, 0.12), rgb("#8A5A32"), WOOD, 0.01)
    for x in (-0.6, 0.6):
        b.tube([(x, 0, 0.2), (x, 0.38, 0.18), (x, 0.38, -0.08), (x, 0.85, -0.18)], 0.02, IRON, METAL, 4)
    b.snow_pad((0.1, 0.42, 0.08), (1.2, 0.28), 0.12, (11, 6))
    b.snow_pad((0, 0.83, -0.17), (1.5, 0.05), 0.05, (9, 3))


def sledge(b: Scene):
    for x in (-0.17, 0.17):
        b.tube([(x, 0.04, -0.5), (x, 0.04, 0.4), (x, 0.12, 0.56), (x, 0.27, 0.6)], 0.018, OAK, WOOD, 5)
        for z in (-0.35, 0.28):
            b.box((x, 0.12, z), (0.03, 0.17, 0.04), OAK, WOOD, 0)
    for x in np.linspace(-0.17, 0.17, 4):
        b.box((x, 0.215, -0.05), (0.075, 0.025, 1.0), RED, PAINT, 0.006)
    b.snow_pad((0, 0.225, -0.2), (0.3, 0.5), 0.06, (5, 6))


def market_stall(b: Scene, goods):
    w, d = 2.1, 1.1
    for x in (-w / 2, w / 2):
        for z, h in ((-d / 2, 2.05), (d / 2, 1.75)):
            b.box((x, h / 2, z), (0.08, h, 0.08), OAK, WOOD, 0.012, skip="-y")
    b.box((0, 0.42, d * 0.36), (w, 0.8, 0.06), shade(OAK, 1.1), WOOD, 0.012)
    b.box((0, 0.86, d * 0.24), (w + 0.12, 0.06, d * 0.62), TIMBER, WOOD, 0.015)
    b.box((0, 1.0, -d / 2), (w, 2.0, 0.05), shade(OAK, 0.9), WOOD, 0.012)
    for k in range(11):
        x = -w / 2 + 0.17 + k * 0.176
        colour = rgb(goods[k % len(goods)])
        b.ball((x, 0.95 + 0.02 * (k % 2), d * 0.24 + 0.12 * (k % 3 - 1)), 0.07, colour, PAINT, 6, 4)
        b.ball((x, 1.42, -d / 2 + 0.09), 0.055, shade(colour, 1.1), METAL, 6, 4)
    with b.at(0, 1.72, d / 2 - 0.68):
        awning(b, w + 0.3, 0.38)
    b.snow_pad((0, 2.06, -d * 0.3), (w + 0.34, 0.6), 0.16, (13, 7))
    b.ball((0, 1.62, 0), 0.06, (1.0, 0.82, 0.55), BULB, 8, 5)
    b.light((0, 1.6, 0.02), 9, 0.06)


def star(b: Scene):
    """The brass star on the big tree of the square."""
    a = np.arange(10) * np.pi / 5 + np.pi / 2
    r = np.where(np.arange(10) % 2, 0.1, 0.25)
    for turn in (0, 180):
        with b.at(0, 0, 0, ry=turn):
            tip = np.stack([r * np.cos(a), r * np.sin(a), 0 * a], 1)
            for i in range(10):
                p, q, top = tip[i], tip[(i + 1) % 10], np.array([0, 0, 0.075])
                n = np.cross(q - p, top - p)
                b.add([p, q, top], np.tile(n, (3, 1)), np.zeros((3, 2)), [(0, 1, 2)], (0.92, 0.62, 0.26), BULB if i % 2 else METAL)


# ---- the railway --------------------------------------------------------------------------------------------------------------

def track(b: Scene):
    y = layout.TRACK_Y
    for a in np.arange(0, 360, 1.05):
        x, z = layout.on_track(a + b.rng.normal(0, 0.05))
        with b.at(x, y - 0.05, z, ry=-a + 90 + b.rng.normal(0, 1.2)):
            b.box((0, 0, 0), (1.25 + b.rng.normal(0, 0.03), 0.09, 0.2), shade(TIMBER, b.rng.uniform(0.7, 1.2)), WOOD, 0, skip="-y")
    angle = np.linspace(0, 360, 181)
    for side in (-0.36, 0.36):
        rows = []
        for r, h in ((-0.03, -0.01), (-0.028, 0.07), (0.028, 0.07), (0.03, -0.01)):
            x, z = layout.on_track(angle, layout.TRACK_RADIUS + side + r)
            rows.append(np.stack([x, np.full_like(x, y + h), z], 1))
        for k in range(3):
            n = np.array(rows[k:k + 2])
            b.surface(n, rgb("#9C8F80") if k == 1 else rgb("#4B3A30"), METAL, flip=True)
    for a0 in np.arange(2, 358, 7.0):  # wind-blown snow over the sleepers
        a = a0 + b.rng.uniform(-2.5, 2.5)
        if not layout.TUNNEL[0] < a < layout.TUNNEL[1]:
            x, z = layout.on_track(a, layout.TRACK_RADIUS + b.rng.choice([-0.62, 0.0, 0.62]))
            with b.at(x, y - 0.06, z, ry=-a):
                b.snow_pad((0, 0, 0), (b.rng.uniform(0.8, 2.4), b.rng.uniform(0.35, 0.6)), 0.085, (8, 5), 0.4)


def tunnel(b: Scene):
    """A little snowy hill over the track with a stone portal at each end."""
    a0, a1 = layout.TUNNEL
    base = layout.GROUND_Y - 0.35
    nu, nv = 37, 25
    along, across = np.linspace(a0, a1, nu), np.linspace(-1, 1, nv)
    A, T = np.meshgrid(along, across, indexing="ij")
    lump = smooth_noise(b.rng, (nu, nv), 2.6)
    end = smoothstep(0, 0.32, (A - a0) / (a1 - a0)) * smoothstep(0, 0.32, (a1 - A) / (a1 - a0))
    height = (2.9 + 1.5 * end) * (1 - np.abs(T) ** 2.6) ** 0.72 * (1 + 0.1 * lump * end) + 0.3 * end * lump
    radius = layout.TRACK_RADIUS - 0.35 + T * (3.5 + 0.9 * end)
    x, z = layout.on_track(A, radius)
    b.surface(np.stack([x, base + height, z], -1), (1, 1, 1), SNOW, flip=False)
    stone = rgb("#8B8378")
    for a, turn in ((a0, 0), (a1, 180)):
        x, z = layout.on_track(a, layout.TRACK_RADIUS)
        with b.at(x, layout.GROUND_Y, z, ry=-a - 90 + turn):
            arch = np.linspace(0, np.pi, 13)
            opening = np.concatenate([[(0.98, -0.3), (0.98, 1.2)], np.stack([0.98 * np.cos(arch[1:-1]), 1.2 + 0.98 * np.sin(arch[1:-1])], 1), [(-0.98, 1.2), (-0.98, -0.3)]])
            outer = [(-3.1, -0.3), (-3.1, 1.3), (-2.3, 2.1), (-1.7, 2.85), (1.7, 2.85), (2.3, 2.1), (3.1, 1.3), (3.1, -0.3)]
            with b.at(0, 0, -0.35):
                b.plate(np.concatenate([outer, opening]), 0.5, stone, STONE, 0.04)
            for k in range(11):  # voussoirs
                t = (k + 0.5) / 11 * np.pi
                with b.at(1.12 * np.cos(t), 1.2 + 1.12 * np.sin(t), 0.16, rz=np.degrees(t) - 90):
                    b.box((0, 0, 0), (0.29, 0.34 if k != 5 else 0.46, 0.14), shade(rgb("#A79E90"), b.rng.uniform(0.85, 1.1)), STONE, 0.02, skip="-z")
            b.box((0, 2.88, -0.05), (3.7, 0.14, 0.72), rgb("#A79E90"), STONE, 0.03)
            b.snow_pad((0, 2.94, -0.05), (3.7, 0.75), 0.28, (17, 7))
            b.icicles((-0.8, 2.0, 0.17), (0.8, 2.0, 0.17), 5, (0.1, 0.4), 0.022)
            bore = np.stack([[(px * 0.995, py, pz) for px, py in opening] for pz in (0.0, -3.0)])
            b.surface(bore, rgb("#2B2724"), STONE, flip=False)


# ---- things that move ---------------------------------------------------------------------------------------------------------
# Each piece stands at its own origin: y = 0 is the top of the rail or the ice, +x is forward.

def wheel(b: Scene, x, r, z=0.36):
    for side in (-1, 1):
        b.cylinder((x, r, side * (z - 0.03)), (x, r, side * (z + 0.05)), r, IRON, METAL, 14)
        b.cylinder((x, r, side * (z + 0.05)), (x, r, side * (z + 0.07)), r * 0.72, RED, PAINT, 12)
        b.cylinder((x, r, side * (z + 0.07)), (x, r, side * (z + 0.1)), r * 0.24, BRASS, METAL, 8)


def curved_roof(b: Scene, x0, x1, half, y, rise, colour, snow=0.1):
    t = np.linspace(-1, 1, 9)
    for lift, tint, layer, ins in ((0.0, colour, PAINT, 0.0), (snow, (1, 1, 1), SNOW, 0.05)):
        profile = np.stack([t * (half - ins), y + rise * (1 - t ** 2) + lift * (1 - t ** 4) - (0.02 if lift else 0)], 1)
        xs = np.array([x0 + ins, x0 + ins + 0.06, (x0 + x1) / 2, x1 - ins - 0.06, x1 - ins])
        drop = np.array([lift + 0.02, 0, 0, 0, lift + 0.02]) if lift else np.zeros(5)
        b.surface(np.array([[(x, max(h - k, y + rise * (1 - s ** 2) - 0.03) if lift else h, z) for (z, h), s in zip(profile, t)] for x, k in zip(xs, drop)]), tint, layer, flip=True)
    for x, sign in ((x0, -1), (x1, 1)):
        with b.at(x, 0, 0, ry=90 * sign):
            b.plate(np.stack([half * t, y + rise * (1 - t ** 2)], 1), 0.0, colour, PAINT)


def locomotive(b: Scene):
    black = rgb("#1C1E1E")
    b.box((0.1, 0.5, 0), (2.7, 0.14, 0.86), black, PAINT, 0.02)
    b.box((1.42, 0.52, 0), (0.1, 0.24, 1.0), RED, PAINT, 0.02)
    for z in (-0.32, 0.32):
        b.cylinder((1.47, 0.52, z), (1.6, 0.52, z), 0.035, IRON, METAL, 6)
        b.cylinder((1.6, 0.52, z), (1.63, 0.52, z), 0.09, BRASS, METAL, 10)
    for x in np.linspace(-0.38, 0.38, 6):  # cowcatcher
        b.tube([(1.44, 0.4, x), (1.68 - abs(x) * 0.35, 0.09, x * 0.9)], 0.02, RED, PAINT, 4)
    b.cylinder((-0.35, 1.04, 0), (1.02, 1.04, 0), 0.41, RED, PAINT, 16, caps=False)
    b.cylinder((1.0, 1.04, 0), (1.34, 1.04, 0), 0.425, black, PAINT, 16, chamfer=0.03)
    b.cylinder((1.34, 1.04, 0), (1.37, 1.04, 0), 0.3, black, PAINT, 12)
    for x in (-0.1, 0.3, 0.7, 1.0):
        a = np.linspace(0, 2 * np.pi, 17)
        b.tube(np.stack([0 * a + x, 1.04 + 0.415 * np.cos(a), 0.415 * np.sin(a)], 1), 0.018, BRASS, METAL, 4, cap=False)
    b.lathe([(0.12, 0), (0.1, 0.12), (0.1, 0.34), (0.17, 0.52), (0.19, 0.56), (0.15, 0.58), (0.1, 0.5)], black, PAINT, 12, (1.15, 1.4, 0))
    b.lathe([(0.16, 0), (0.15, 0.05), (0.14, 0.18), (0.1, 0.26), (0, 0.29)], BRASS, METAL, 12, (0.5, 1.4, 0), crease=60)
    b.lathe([(0.05, 0), (0.05, 0.14), (0.08, 0.16), (0.03, 0.26), (0, 0.27)], BRASS, METAL, 8, (0.1, 1.42, 0))
    b.cylinder((1.34, 1.5, 0), (1.5, 1.5, 0), 0.12, BRASS, METAL, 10)
    with b.at(1.505, 1.5, 0, ry=90):
        b.disc((0, 0, 0), 0.1, (1.0, 0.9, 0.7), BULB, 10)
    # cab
    b.box((-0.8, 0.95, 0), (0.92, 0.86, 0.98), RED, PAINT, 0.03)
    for x in (-1.22, -0.38):
        for z in (-0.45, 0.45):
            b.box((x, 1.62, z), (0.07, 0.52, 0.07), RED, PAINT, 0.01)
    for side in (0, 180):
        with b.at(-0.8, 1.38, 0, ry=side):
            pane(b, [(-0.38, 0), (0.38, 0), (0.38, 0.5), (-0.38, 0.5)], True, 0.9, z=0.44, room=8)
            b.box((0, 0.02, 0.48), (0.8, 0.05, 0.05), BRASS, METAL, 0.01)
    with b.at(-0.36, 1.38, 0, ry=90):
        pane(b, [(-0.4, 0), (0.4, 0), (0.4, 0.5), (-0.4, 0.5)], True, 0.8, z=0.0, room=0)
    curved_roof(b, -1.42, -0.2, 0.6, 1.88, 0.16, black)
    for x in (-0.85, 0.0, 0.8):
        wheel(b, x, 0.33)
    wheel(b, 1.2, 0.2)
    for z in (-0.47, 0.47):
        b.box((-0.02, 0.27, z), (1.75, 0.06, 0.03), BRASS, METAL, 0.008)
        b.cylinder((0.85, 0.5, z * 0.94), (1.3, 0.5, z * 0.94), 0.12, black, PAINT, 10)
    # the key that winds it up
    with b.at(0.42, 1.02, 0.41):
        b.cylinder((0, 0, 0), (0, 0, 0.22), 0.035, BRASS, METAL, 6)
        for side in (-1, 1):
            a = np.linspace(0, 2 * np.pi, 13)
            b.tube(np.stack([side * 0.14 + 0.1 * np.cos(a), 0.075 * np.sin(a), 0 * a + 0.22], 1), 0.028, BRASS, METAL, 5, cap=False)


def carriage(b: Scene, number):
    cream, body, dark = rgb("#E6D6B0"), RED if number < 2 else rgb("#8E1C1C"), rgb("#2A2422")
    long = 3.05
    b.box((0, 0.5, 0), (long + 0.3, 0.12, 0.92), dark, PAINT, 0.02)
    b.box((0, 0.86, 0), (long, 0.62, 1.08), body, PAINT, 0.035)
    b.box((0, 1.6, 0), (long, 0.16, 1.08), body, PAINT, 0.025)
    b.box((0, 1.185, 0), (long + 0.02, 0.035, 1.11), BRASS, METAL, 0.008)
    b.box((0, 0.62, 0), (long + 0.02, 0.03, 1.105), cream, PAINT, 0.008)
    count = 6
    for side in (0, 180):
        with b.at(0, 0, 0, ry=side):
            for i in range(count):
                x = (i - (count - 1) / 2) * long / count
                with b.at(x, 1.2, 0.5):
                    pane(b, [(-0.2, 0.02), (0.2, 0.02), (0.2, 0.33), (-0.2, 0.33)], True, b.rng.uniform(0.8, 1.0), z=0.0)
                b.panel((x - long / count / 2, 1.36, 0.515), (0.1, 0.34, 0.05), cream, PAINT, 0.01)
            b.panel((long / 2 - 0.03, 1.36, 0.515), (0.08, 0.34, 0.05), cream, PAINT, 0.01)
    for sign in (-1, 1):
        with b.at(sign * long / 2, 0, 0, ry=sign * 90):
            b.panel((0, 1.36, -0.01), (1.06, 0.36, 0.05), cream, PAINT, 0.01)
            b.panel((0, 1.1, 0.02), (0.42, 0.9, 0.04), shade(body, 0.8), PAINT, 0.012)
        b.box((sign * (long / 2 + 0.24), 0.5, 0), (0.34, 0.05, 0.1), IRON, METAL, 0.01)
        for z in (-0.4, 0.4):
            b.tube([(sign * (long / 2 + 0.13), 0.56, z), (sign * (long / 2 + 0.13), 0.95, z), (sign * (long / 2 + 0.13), 0.95, z * 0.4)], 0.016, BRASS, METAL, 4)
    curved_roof(b, -long / 2 - 0.14, long / 2 + 0.14, 0.63, 1.67, 0.2, dark, 0.11)
    for x in (-1.05, -0.6, 0.6, 1.05):
        wheel(b, x, 0.2)
    for z in (-0.45, 0.45):
        for x in (-0.82, 0.82):
            b.box((x, 0.27, z), (0.74, 0.1, 0.05), IRON, METAL, 0.012)


def skater(b: Scene, coat, skirt, hat, pose):
    """A painted resin figure of about 1.3 m on a small magnet disc. Poses: 0 arabesque, 1 lady of the pair, 2 gentleman."""
    skin, fur = rgb("#E3B394"), rgb("#EFE7DA")
    b.cylinder((0, 0.0, 0), (0, 0.035, 0), 0.2, rgb("#7D8084"), METAL, 18, chamfer=0.01)
    lean = {0: 16, 1: 3, 2: 2}[pose]
    b.cylinder((0, 0.05, 0), (0, 0.52, 0), 0.036, rgb("#C9A48B") if pose < 2 else rgb("#23282A"), PAINT, 7, 0.05)  # standing leg
    b.box((0.03, 0.075, 0), (0.17, 0.06, 0.06), fur if pose < 2 else IRON, PAINT, 0.018)
    b.box((0.02, 0.04, 0), (0.24, 0.02, 0.014), rgb("#D5D8DA"), METAL, 0.003)
    if pose == 0:
        b.tube([(-0.02, 0.52, 0.03), (-0.26, 0.6, 0.05), (-0.52, 0.68, 0.05)], [0.055, 0.04, 0.03], rgb("#C9A48B"), PAINT, 7)
        with b.at(-0.57, 0.7, 0.05, rz=75):
            b.box((0, 0, 0), (0.17, 0.06, 0.06), fur, PAINT, 0.018)
            b.box((-0.01, -0.04, 0), (0.24, 0.02, 0.014), rgb("#D5D8DA"), METAL, 0.003)
    else:
        b.tube([(-0.02, 0.5, 0.06), (-0.1, 0.3, 0.09), (-0.24, 0.2, 0.1)], [0.05, 0.04, 0.034], rgb("#C9A48B") if pose < 2 else rgb("#23282A"), PAINT, 7)
        b.box((-0.27, 0.18, 0.1), (0.16, 0.06, 0.06), fur if pose < 2 else IRON, PAINT, 0.018)
    with b.at(0, 0.46, 0, rz=-lean):
        if pose < 2:  # a skirt with folds
            a = np.linspace(0, 2 * np.pi, 33)
            rows = []
            for r, y, wave in ((0.305, 0.03, 0.04), (0.26, 0.12, 0.03), (0.17, 0.25, 0.014), (0.105, 0.36, 0.0)):
                fold = r + wave * np.sin(8 * a)
                rows.append(np.stack([fold * np.cos(a) - 0.03 * (0.36 - y), y + 0.02 * np.sin(3 * a) * (r / 0.3), fold * np.sin(a)], 1))
            b.surface(np.array(rows).transpose(1, 0, 2), skirt, PAINT, wrap_u=True, flip=True)
            b.tube(rows[0] + [0, 0.005, 0], 0.024, fur, SNOW, 5, cap=False)
            b.lathe([(0.3, 0.05), (0.02, 0.09)][::-1], shade(skirt, 0.5), PAINT, 12)
        else:
            b.lathe([(0.17, -0.02), (0.19, 0.0), (0.15, 0.2), (0.125, 0.36)], coat, PAINT, 12, crease=70)
        b.lathe([(0.1, 0.34), (0.112, 0.42), (0.135, 0.54), (0.115, 0.62), (0.05, 0.665)], coat, PAINT, 12, crease=80)
        b.lathe([(0.1, 0.355), (0.115, 0.37), (0.1, 0.395)], fur if pose < 2 else BRASS, PAINT, 12)
        b.cylinder((0, 0.65, 0), (0, 0.72, 0), 0.034, skin, PAINT, 7)
        b.ball((0.01, 0.8, 0), 0.098, skin, PAINT, 12, 8, 1.08)
        b.ball((-0.022, 0.815, 0), 0.105, rgb("#4B2A18"), PAINT, 12, 8, 1.02)
        b.ball((0.105, 0.79, 0), 0.014, shade(skin, 0.94), PAINT, 5, 4)
        for z in (-0.036, 0.036):
            b.ball((0.094, 0.822, z), 0.011, rgb("#1C1A1A"), PAINT, 5, 4)
        if pose < 2:
            b.lathe([(0.1, 0.0), (0.122, 0.015), (0.118, 0.06), (0.09, 0.1), (0, 0.12)], hat, SNOW, 12, (-0.01, 0.85, 0), crease=80)
        else:
            b.lathe([(0, 0), (0.165, 0.0), (0.17, 0.015), (0.105, 0.025), (0.108, 0.2), (0, 0.205)], hat, PAINT, 12, (-0.01, 0.865, 0))
        a = np.linspace(0, 2 * np.pi, 11)
        scarf = rgb("#D8B25A") if pose != 2 else RED
        b.tube(np.stack([0.066 * np.cos(a), 0.675 + 0.012 * np.sin(a), 0.066 * np.sin(a)], 1), 0.03, scarf, PAINT, 5, cap=False)
        b.tube([(-0.06, 0.675, 0.02), (-0.2, 0.69, 0.05), (-0.36, 0.65, 0.07)], [0.028, 0.032, 0.03], scarf, PAINT, 5)
        if pose == 0:
            arms = [[(0.02, 0.58, 0.12), (0.12, 0.62, 0.28), (0.24, 0.72, 0.42)], [(0.0, 0.58, -0.12), (-0.08, 0.6, -0.3), (-0.12, 0.68, -0.46)]]
        else:
            arms = [[(0.02, 0.58, 0.12), (0.16, 0.5, 0.2), (0.33, 0.52, 0.16)], [(0.02, 0.58, -0.12), (0.16, 0.5, -0.2), (0.33, 0.52, -0.16)]]
        for arm in arms:
            b.tube(arm, [0.046, 0.04, 0.034], coat, PAINT, 7)
            b.ball(arm[-1], 0.044, fur if pose < 2 else IRON, PAINT, 7, 5)


def movers() -> Scene:
    """Everything the page moves, numbered in _PART: locomotive 0, carriages 1-3, single skater 4, pair 5."""
    b = Scene(90)
    for part, make in enumerate([lambda: locomotive(b), lambda: carriage(b, 0), lambda: carriage(b, 1), lambda: carriage(b, 2)]):
        b.part = part
        make()
    b.part = 4
    skater(b, rgb("#8E1F2B"), rgb("#A32634"), rgb("#EFE7DA"), 0)
    b.part = 5
    with b.at(-0.37, 0, 0):
        skater(b, rgb("#1F4B40"), rgb("#2B6151"), rgb("#EFE7DA"), 1)
    with b.at(0.37, 0, 0, ry=180, scale=1.1):
        skater(b, rgb("#2A3440"), rgb("#2A3440"), rgb("#17181A"), 2)
    return b


# ---- all together ---------------------------------------------------------------------------------------------------------------

def light_strings(ground):
    """Strings of bulbs as [ax, ay, az, bx, by, bz, sag]."""
    top = lambda p, h: (p[0], ground.at(*p) + h, p[1])
    rink = [top(p, 3.35) for p in layout.RINK_POLES]
    square = [top(p, 4.1) for p in layout.SQUARE_POLES]
    bakery = (7.82, layout.GROUND_Y + 5.05, -27.66)  # the ridge beam
    pairs = list(zip(rink[:-1], rink[1:])) + [(square[0], rink[3]), (square[0], bakery), (square[1], bakery), (square[2], square[0]), (rink[4], square[2])]
    strings = []
    for a, c in pairs:
        long = np.linalg.norm(np.subtract(a, c))
        strings.append([round(float(v), 3) for v in (*a, *c, 0.09 * long + 0.12)])
    return strings


def build_props(ground: layout.Ground) -> dict[str, Scene]:
    b = Scene(60)
    for x, z in layout.STREET_LAMPS:
        with b.at(x, ground.at(x, z), z, rz=b.rng.normal(0, 0.8), rx=b.rng.normal(0, 0.8)):
            street_lamp(b)
    for x, z in layout.RINK_POLES:
        with b.at(x, ground.at(x, z), z):
            light_pole(b, 3.35)
    for x, z in layout.SQUARE_POLES:
        with b.at(x, ground.at(x, z), z):
            light_pole(b, 4.1)
    for line in layout.FENCES:
        fence(b, line, ground)
    x, z, turn = layout.BRIDGE
    with b.at(x, layout.GROUND_Y - 0.02, z, ry=turn):
        footbridge(b)
    x, z, turn = layout.SNOWMAN
    with b.at(x, ground.at(x, z) - 0.14, z, ry=turn):
        snowman(b)
    for x, z, turn in ((-9.7, -19.0, 90), (-1.0, -25.3, 0), (3.2, -18.9, -80)):
        with b.at(x, ground.at(x, z), z, ry=turn):
            bench(b)
    for x, z, turn in ((3.0, -14.9, 150), (-21.9, -20.6, 20)):
        with b.at(x, ground.at(x, z) + 0.03, z, ry=turn):
            sledge(b)
    for x, z, turn, goods in ((5.9, -25.0, 2, ["#A32634", "#D8B25A", "#1F4B40"]), (9.3, -23.9, -38, ["#C96A2B", "#E6D6B0", "#A32634"])):
        with b.at(x, ground.at(x, z), z, ry=turn):
            market_stall(b, goods)
    x, z, height = layout.CHRISTMAS_TREE
    with b.at(x, layout.GROUND_Y + height + 0.12, z, ry=-15):
        star(b)
        b.light((0, 0, 0), 4, 0.12, halo=0.5)
    rails = Scene(61)
    track(rails)
    hill = Scene(62)
    tunnel(hill)
    return {"props": b, "track": rails, "tunnel": hill}
