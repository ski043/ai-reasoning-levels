"""Where everything stands in the village, and the shape of the snow. three.js frame: metres, Y up, view to -Z.

Keep the view to -Z open: within about 18 degrees of the middle nothing may rise above y = -3 (the "mountain").
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates

from village_kit import smoothstep

GROUND_Y = -9.0
CENTRE = np.array([0.0, -10.0])  # x, z of the globe axis
SNOW_RADIUS = 34.6  # the snow ends here, at the glass; only a hidden rim goes on to the brass ring
TRACK_RADIUS = 30.0
TRACK_Y = GROUND_Y + 0.1
TUNNEL = (99.0, 127.0)  # degrees along the track, 0 = far edge (-Z), 90 = right (+X)

POND = (-3.4, -19.2, 5.0)  # x, z, radius
ICE_Y = GROUND_Y - 0.16
BROOK = [(-6.6, -22.6), (-9.2, -24.4), (-12.6, -24.9), (-16.4, -24.3), (-20.2, -24.3), (-23.6, -25.4), (-25.6, -26.6)]
BRIDGE = (-12.5, -24.9, 4.0)  # x, z, turn in degrees
SQUARE = (6.2, -21.6, 4.6)


@dataclass(frozen=True)
class House:
    name: str
    x: float
    z: float
    turn: float  # degrees; 0 looks to +Z, the hotel
    width: float
    depth: float
    storey: float  # height of the plastered ground floor
    upper: float  # height of the timber floor up to the eaves
    pitch: float
    walls: str
    timber: str
    shutters: str
    seed: int


CREAM, WHITE, OCHRE, ROSE = "#E2D5BA", "#E6E0D2", "#D0AE76", "#CFA48F"
DARK, WALNUT, HONEY, GREY = "#4A2F1E", "#5E3A22", "#8A5A32", "#5C5248"
PINE, RED, BLUE, OLIVE = "#1F4B40", "#7E1F22", "#33505E", "#58603A"

HOUSES = [
    House("inn", 13.2, -21.8, -50, 7.0, 6.4, 2.5, 2.3, 27, CREAM, WALNUT, RED, 11),
    House("bakery", 8.7, -30.4, -18, 5.2, 5.0, 2.3, 1.5, 32, OCHRE, DARK, PINE, 12),
    House("weaver", 2.6, -33.2, 6, 4.8, 4.8, 1.9, 1.25, 31, WHITE, HONEY, RED, 13),
    House("baker's sister", -4.6, -32.6, 14, 4.4, 4.6, 1.8, 1.2, 33, ROSE, DARK, OLIVE, 14),
    House("clockmaker", -16.6, -19.8, 54, 5.4, 5.6, 2.1, 1.9, 29, WHITE, DARK, PINE, 15),
    House("postman", -20.4, -11.2, 74, 5.6, 5.4, 2.1, 1.9, 30, CREAM, HONEY, BLUE, 16),
    House("doctor", 20.6, -10.8, -72, 5.6, 5.6, 2.2, 2.0, 28, WHITE, WALNUT, PINE, 17),
    House("woodcutter", 17.2, -28.4, -34, 4.2, 4.6, 1.7, 1.3, 34, CREAM, GREY, RED, 18),
    House("piste keeper", -17.6, -28.9, 34, 4.2, 4.4, 1.7, 1.3, 34, WHITE, DARK, BLUE, 19),
]
CHURCH = (-10.4, -28.8, 20.0)
HOTEL = dict(min_x=-11.0, max_x=11.0, front=-3.7, back=8.0)

# Trodden paths: width, then points.
PATHS = [
    (2.0, [(0, -5), (0.9, -10), (3.2, -14.6), (5.8, -18.6), (6.2, -21)]),
    (1.5, [(-0.5, -8), (-5.4, -10.4), (-10.4, -11.4), (-13.4, -14.2), (-13.6, -18.2)]),
    (1.2, [(-10.6, -11.5), (-14, -11.2), (-17.4, -12.0)]),
    (1.5, [(0.6, -8), (6, -10.4), (12.4, -11.2), (17.4, -11.8)]),
    (1.6, [(6.2, -21), (10.3, -20.2)]),
    (1.5, [(6.4, -22), (7.6, -24.6), (8.0, -27.6)]),
    (1.4, [(5.6, -22.4), (3.2, -26.4), (2.9, -30.4)]),
    (1.4, [(3.2, -26.2), (-1.6, -26.6), (-6.2, -27.0), (-9.4, -26.9)]),
    (1.1, [(-3.6, -26.8), (-4.0, -29.8)]),
    (1.2, [(-9.6, -26.9), (-12.2, -26.6), (-12.6, -23.4), (-13.0, -21.0), (-13.6, -18.2)]),
    (1.1, [(9.2, -26.8), (12.4, -26.2), (15.6, -26.3)]),
    (1.0, [(-12.2, -26.7), (-14.2, -27.2), (-16.2, -27.2)]),
]
STREET_LAMPS = [(-2.9, -8.4), (3.1, -8.8), (2.4, -12.4), (-7.6, -9.9), (-12.1, -17.0), (9.6, -10.0), (16.0, -13.0),
                (2.5, -20.2), (7.7, -19.7), (6.1, -27.0), (1.4, -27.8), (-7.0, -25.8), (-11.3, -22.6), (13.2, -27.2), (-14.6, -10.2)]
RINK_POLES = [(-8.9, -16.4), (-9.2, -21.4), (-4.6, -25.2), (0.9, -23.6), (2.3, -17.2)]
SQUARE_POLES = [(3.4, -24.8), (10.6, -24.9), (11.6, -15.9)]
CHRISTMAS_TREE = (4.2, -22.5, 5.2)
SNOWMAN = (1.1, -13.9, -10.0)

FENCES = [
    [(-17.2, -8.2), (-14.8, -9.6), (-14.6, -11.4)], [(-17.6, -15.4), (-19.4, -15.6), (-22.4, -14.8)],
    [(17.0, -7.6), (15.2, -9.0), (14.9, -10.4)], [(15.4, -14.4), (17.6, -15.6), (20.6, -15.6)],
    [(-0.6, -29.6), (0.2, -31.2), (-0.4, -35.4)], [(-7.4, -30.0), (-7.9, -33.0), (-6.6, -35.4)],
    [(5.3, -31.4), (5.7, -33.6), (5.0, -35.6)], [(-13.8, -33.8), (-15.6, -31.2), (-15.4, -28.9)],
]


@dataclass(frozen=True)
class Tree:
    x: float
    z: float
    height: float
    frost: float  # 0 dark green .. 1 white
    hue: float  # -1 bluish .. 1 olive


def on_track(degrees, radius=TRACK_RADIUS):
    a = np.radians(degrees)
    return CENTRE[0] + radius * np.sin(a), CENTRE[1] - radius * np.cos(a)


def spline(points, step=0.12) -> np.ndarray:
    """Catmull-Rom curve through points of any dimension, sampled about every `step` metres."""
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        n = max(2, int(np.linalg.norm(p[i + 1] - p[i]) / step))
        t = np.arange(n)[:, None] / n
        out.append(0.5 * (2 * p[i] + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t ** 2
                          + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return np.vstack(out + [p[-2:-1]])


def distance_to_line(x, z, line) -> np.ndarray:
    from scipy.spatial import cKDTree
    return cKDTree(np.asarray(line)).query(np.stack([np.ravel(x), np.ravel(z)], 1))[0].reshape(np.shape(x))


def box_distance(x, z, cx, cz, turn, width, depth):
    """Signed distance to a turned rectangle on the ground."""
    a = np.radians(turn)
    dx, dz = x - cx, z - cz
    lx, lz = dx * np.cos(a) - dz * np.sin(a), dx * np.sin(a) + dz * np.cos(a)
    qx, qz = np.abs(lx) - width / 2, np.abs(lz) - depth / 2
    return np.hypot(np.maximum(qx, 0), np.maximum(qz, 0)) + np.minimum(np.maximum(qx, qz), 0)


def footprints():
    """All buildings as (x, z, turn, width, depth)."""
    boxes = [(h.x, h.z, h.turn, h.width, h.depth) for h in HOUSES]
    cx, cz, turn = CHURCH
    a = np.radians(turn)
    boxes += [(cx, cz, turn, 2.6, 2.6), (cx - np.sin(a) * 3.5, cz - np.cos(a) * 3.5, turn, 3.8, 4.6)]
    boxes.append((0, (HOTEL["front"] + HOTEL["back"]) / 2, 0, 22.0, HOTEL["back"] - HOTEL["front"]))
    return boxes


class Ground:
    """The snow as a height map over the square [-35, 35] around the globe axis; also its wear (paths) mask."""

    HALF = 35.0

    def __init__(self, resolution=2048):
        self.n = resolution
        rng = np.random.default_rng(7)
        texel = 2 * self.HALF / resolution
        axis = (np.arange(resolution) + 0.5) * texel - self.HALF
        self.x, self.z = np.meshgrid(axis + CENTRE[0], axis + CENTRE[1])  # row = z, column = x
        x, z = self.x, self.z

        def soft(sigma_metres):
            f = gaussian_filter(rng.normal(size=(resolution, resolution)), sigma_metres / texel)
            return f / f.std()

        r = np.hypot(x - CENTRE[0], z - CENTRE[1])
        path_lines = [spline(p) for _, p in PATHS]
        path = np.zeros_like(x)
        for (width, _), line in zip(PATHS, path_lines):
            d = distance_to_line(x, z, line)
            path = np.maximum(path, smoothstep(width / 2 + 0.28, width / 2 - 0.25, d))
        square = smoothstep(SQUARE[2] + 0.8, SQUARE[2] - 0.6, np.hypot(x - SQUARE[0], z - SQUARE[1]) + 0.35 * soft(0.9))
        path = np.maximum(path, square)
        houses = np.min([box_distance(x, z, *b) for b in footprints()], axis=0)
        track = np.abs(r - TRACK_RADIUS)

        mounds = 0.46 * soft(3.0) + 0.12 * soft(1.1)
        calm = smoothstep(0.4, 3.2, houses) * smoothstep(1.0, 3.0, track) * (1 - 0.75 * gaussian_filter(path, 0.5 / texel))
        height = mounds * calm + 0.024 * soft(0.3) + 0.007 * soft(0.09)
        height += 0.32 * np.exp(-np.maximum(houses, 0) / 0.5) * (0.75 + 0.35 * soft(0.8)).clip(0.1, 1.6) * (1 - path)
        height *= 1 - 0.85 * smoothstep(31.6, 33.6, r)
        height += 0.55 * smoothstep(31.4, 34.0, r) + 0.14 * np.exp(-((track - 1.35) / 0.45) ** 2)  # against the glass; ploughed beside the rails
        height += 0.10 * np.exp(-((path - 0.35) / 0.2) ** 2) * (1 + 0.5 * soft(0.5))  # berm along the paths
        height -= 0.16 * path
        height = height * smoothstep(0.75, 1.3, track) + 0.03 * (1 - smoothstep(0.75, 1.3, track))
        for tx, tz, lift, size in ((-11.4, -14.8, 0.8, 2.6), (12.6, -15.0, 0.8, 2.6), (24.5, -19, 0.7, 3), (-24.5, -17, 0.8, 3)):
            height += lift * np.exp(-(((x - tx) ** 2 + (z - tz) ** 2) / size ** 2)) * (1 - 0.8 * path) * smoothstep(0.2, 2, houses)

        heap = 0.36 + 0.05 * soft(0.4)
        for px, pz in STREET_LAMPS + RINK_POLES + SQUARE_POLES:  # snow left around every post
            height += 0.17 * np.exp(-((np.hypot(x - px, z - pz) / heap) ** 2))
        height += 0.3 * np.exp(-((np.hypot(x - SNOWMAN[0], z - SNOWMAN[1]) / (2.2 * heap)) ** 2))

        for line, (width, _) in zip(path_lines, PATHS):
            for _ in range(3 if width > 1.3 else 2):
                self._walk(height, line, rng.uniform(-0.32, 0.32) * width, rng, rng.random() < 0.5)
        for a, b, bend in (((2.2, -14.6), (1.2, -13.0), 0.3), ((-12.9, -14.4), (-9.6, -18.4), -0.8), ((14.4, -12.2), (11.3, -17.2), -0.9),
                           ((-8.8, -27.6), (-6.4, -30.6), 0.5), ((17.8, -14.0), (22.6, -20.6), 1.4), ((6.8, -10.6), (4.4, -15.6), -0.7)):
            mid = (np.array(a) + b) / 2 + bend * np.array([b[1] - a[1], a[0] - b[0]]) / np.hypot(b[0] - a[0], b[1] - a[1])
            self._walk(height, spline([a, mid, b]), 0, rng, False, depth=0.09)
        self._sledge(height, spline([(17.0, -13.4), (12.8, -13.2), (8.2, -14.4), (6.6, -17.2)]))
        self._sledge(height, spline([(-22.6, -14.8), (-20.8, -18.6), (-22.4, -20.8)]))

        water = np.maximum(POND[2] + 0.22 * soft(1.6) * 0.8 - np.hypot(x - POND[0], z - POND[1]),
                           0.5 + 0.1 * soft(0.9) - distance_to_line(x, z, spline(BROOK)))
        shore = smoothstep(-2.0, -0.7, water)  # paths must not sink to the level of the ice before they reach it
        height += shore * (np.maximum(height, 0.02 + 0.03 * soft(0.8)) - height)
        bank = smoothstep(-0.55, 0.75, water)
        self.open_water = water
        height = height * (1 - bank) + (ICE_Y - GROUND_Y - 0.9) * bank
        height = np.where(houses < -0.25, np.minimum(height, 0.02), height)
        self.height = GROUND_Y + height
        self.wear = np.clip(path * (0.8 + 0.25 * soft(0.35)), 0, 1) * (1 - bank)

    def _walk(self, height, line, offset, rng, reverse, depth=0.055):
        """Presses a trail of footprints into the snow along a line."""
        if reverse:
            line = line[::-1]
        steps = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        for k, s in enumerate(np.arange(0.2, steps[-1], 0.34)):
            s += rng.normal(0, 0.03)
            p = np.array([np.interp(s, steps, line[:, i]) for i in (0, 1)])
            q = np.array([np.interp(s + 0.1, steps, line[:, i]) for i in (0, 1)])
            ahead = (q - p) / max(np.hypot(*(q - p)), 1e-6)
            side = np.array([-ahead[1], ahead[0]])
            p = p + side * (offset + (0.11 if k % 2 else -0.11) + rng.normal(0, 0.02))
            self._stamp(height, p, ahead, side, 0.15, 0.068, depth * rng.uniform(0.7, 1.2))

    def _sledge(self, height, line):
        for a, b in zip(line[:-1], line[1:]):
            ahead = (b - a) / np.hypot(*(b - a))
            side = np.array([-ahead[1], ahead[0]])
            for k in (-0.24, 0.24):
                self._stamp(height, a + side * k, ahead, side, 0.12, 0.045, 0.02)

    def _stamp(self, height, p, ahead, side, long, wide, depth):
        texel = 2 * self.HALF / self.n
        column, row = ((p - CENTRE + self.HALF) / texel).astype(int)
        m = int(long * 1.9 / texel) + 2
        area = np.s_[max(row - m, 0):row + m + 1, max(column - m, 0):column + m + 1]
        dx, dz = self.x[area] - p[0], self.z[area] - p[1]
        e = np.sqrt(((dx * ahead[0] + dz * ahead[1]) / long) ** 2 + ((dx * side[0] + dz * side[1]) / wide) ** 2)
        height[area] += depth * (0.28 * np.exp(-((e - 1.35) / 0.28) ** 2) - smoothstep(1.15, 0.7, e))

    def at(self, x, z):
        """Height of the snow (or of the ice) at a place."""
        scale = self.n / (2 * self.HALF)
        column, row = (np.asarray(x) - CENTRE[0] + self.HALF) * scale - 0.5, (np.asarray(z) - CENTRE[1] + self.HALF) * scale - 0.5
        value = map_coordinates(self.height, [np.atleast_1d(row), np.atleast_1d(column)], order=1, mode="nearest")
        frozen = map_coordinates(self.open_water, [np.atleast_1d(row), np.atleast_1d(column)], order=1, mode="nearest") > -0.6
        value = np.where(frozen, np.maximum(value, ICE_Y), value)
        return value if np.ndim(x) else float(value[0])


def plant_trees() -> list[Tree]:
    """Hero trees by hand, the forest at the edge by chance (but always the same chance)."""
    trees = [
        Tree(-10.3, -14.8, 10.6, 0.42, -0.3), Tree(-16.2, -14.9, 7.6, 0.6, 0.2), Tree(-7.9, -13.4, 4.4, 0.75, 0.0),
        Tree(12.4, -14.8, 10.2, 0.5, 0.1), Tree(14.6, -16.6, 7.4, 0.35, -0.5), Tree(10.4, -13.2, 5.0, 0.7, 0.4),
        Tree(-20.6, -17.2, 7.8, 0.45, 0.0), Tree(-22.8, -19.6, 6.4, 0.7, -0.4), Tree(-9.2, -8.6, 3.2, 0.95, 0.0),
        Tree(20.8, -17.4, 8.0, 0.4, 0.3), Tree(23.4, -20.4, 6.6, 0.55, -0.2), Tree(18.2, -21.2, 5.6, 0.8, 0.0),
        Tree(-1.2, -28.9, 2.7, 0.8, 0.0), Tree(4.6, -29.0, 3.1, 0.6, 0.5), Tree(-7.6, -36.0, 3.6, 0.55, 0.0),
        Tree(-15.6, -33.8, 6.0, 0.5, 0.2), Tree(13.6, -33.4, 5.4, 0.45, -0.3), Tree(-1.4, -36.0, 3.1, 0.75, -0.2),
        Tree(6.0, -36.4, 3.4, 0.5, 0.3), Tree(-20.4, -22.3, 4.2, 0.65, 0.0), Tree(-14.6, -8.0, 6.8, 0.4, 0.4), Tree(14.2, -7.6, 6.4, 0.6, -0.2),
    ]
    rng = np.random.default_rng(21)
    boxes, lines = footprints(), np.vstack([spline(p) for _, p in PATHS])
    brook = spline(BROOK)
    for zone, wanted in ((0, 20), (1, 9), (2, 9)):
        found = 0
        for _ in range(6000):
            if found == wanted:
                break
            angle = rng.uniform(-180, 180)
            radius = {0: rng.uniform(22, 27.6), 1: rng.uniform(31.9, 33.0), 2: rng.uniform(16, 27.4)}[zone]
            x, z = on_track(angle, radius)
            if zone == 2 and z < 9 or zone == 0 and z > 2:
                continue
            middle = abs(np.degrees(np.arctan2(x, -5 - z))) < 19 and z < -5
            height = {0: rng.uniform(3.6, 8.0), 1: rng.uniform(2.3, 3.3), 2: rng.uniform(4, 8)}[zone]
            if middle:
                height = min(height, rng.uniform(2.6, 4.4))
            reach = 0.17 * height + 0.35
            if min(box_distance(x, z, *b) for b in boxes) < reach + 0.5 or distance_to_line(x, z, lines) < reach + 0.7:
                continue
            if distance_to_line(x, z, brook) < reach + 0.5 or any(np.hypot(x - t.x, z - t.z) < 0.17 * (height + t.height) + 0.2 for t in trees):
                continue
            if TRACK_RADIUS - 1.5 - reach < radius < TRACK_RADIUS + 1.4 or (TUNNEL[0] - 6 < angle < TUNNEL[1] + 6 and radius > 25):
                continue
            trees.append(Tree(round(x, 3), round(z, 3), round(height, 2), round(float(rng.beta(2, 2)), 2), round(rng.uniform(-0.6, 0.6), 2)))
            found += 1
    return trees
