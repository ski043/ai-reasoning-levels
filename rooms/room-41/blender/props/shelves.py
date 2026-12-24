"""The keeper's bookcase: walnut, built like ship's furniture with a brass fiddle rail on every shelf, and filled with
what a keeper collects.  Two columns of five shelves; the shelves of the columns are staggered.

Depths: back plane y = +0.16, back boards 0.144, shelf fronts -0.112, posts -0.130, counter and cornice -0.16.
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

from lib import box, cyl, from_bmesh, from_data, join, lathe, loft, paint, rod, sphere, text, torus, tube, uv_box
from props.hatch import facing, plate

FACE = (math.pi / 2, 0, 0)       # local +Z looks at the viewer
BOARD = 0.022
Y_BACK, Y_SHELF, Y_POST = 0.144, -0.112, -0.130
LEFT = [0.735, 1.127, 1.459, 1.781, 2.113]      # top faces of the shelves, bottom to top
RIGHT = [0.735, 1.067, 1.389, 1.831, 2.133]
CEILING = 2.390
COPPER = (0.86, 0.50, 0.50)      # on "brass"
OLD_BRASS = (0.80, 0.74, 0.66)
GILT = (1.0, 0.88, 0.66)


FINE = {"linen": 0.055, "leather": 0.15}         # book cloth and calf have a finer grain than upholstery


class Batch:
    """Collects many small pieces and turns them into one object per material."""

    def __init__(self):
        self.data = {}

    def add(self, mat, verts, faces, matrix=Matrix(), col=(1, 1, 1)):
        vs, fs, cs = self.data.setdefault(mat, ([], [], []))
        base = len(vs)
        vs += [matrix @ Vector(v) for v in verts]
        fs += [[base + i for i in f] for f in faces]
        cs += [col] * len(faces)

    def objects(self, name, smooth_angle=35):
        out = []
        for mat, (verts, faces, cols) in self.data.items():
            ob = from_data(f"{name}_{mat}", verts, faces, mat, smooth_angle=smooth_angle)
            if mat in FINE:
                uv_box(ob, tile=FINE[mat])
            layer = ob.data.color_attributes["Col"].data
            for p, c in zip(ob.data.polygons, cols):
                for li in p.loop_indices:
                    layer[li].color = (*[min(1.0, x) for x in c], 1)
            out.append(ob)
        return out


# ---------------------------------------------------------------- the case

def sweep_u(name, profile, x=0.78, front=Y_POST, back=0.16, mat="walnut", col=(1, 1, 1)):
    """Run a moulding profile [(outwards, z), ...] along the left side, the front and the right side, with mitred corners."""
    stations = (lambda o: (-x - o, back), lambda o: (-x - o, front - o), lambda o: (x + o, front - o), lambda o: (x + o, back))
    return loft(name, [[(*s(o), z) for o, z in profile] for s in stations], mat, col, smooth_angle=30)


def door(side):
    """Framed cupboard door with two raised panels."""
    out = []
    add = lambda o: (out.append(o), o)[1]
    x0, x1, z0, z1, y = 0.0255, 0.732, 0.128, 0.672, -0.1385
    w, h, mid = x1 - x0, z1 - z0, side * (x0 + x1) / 2
    stile, rail = 0.070, 0.078
    for dx in (-1, 1):
        add(box("case_door_stile", (stile, 0.022, h), (mid + dx * (w - stile) / 2, y, (z0 + z1) / 2), bevel=0.003, segments=1, grain=2))
    add(box("case_door_stile", (0.060, 0.021, h - 2 * rail + 0.004), (mid, y, (z0 + z1) / 2), bevel=0.003, segments=1, grain=2))
    for dz in (-1, 1):
        add(box("case_door_rail", (w - 2 * stile + 0.004, 0.0215, rail), (mid, y, (z0 + z1) / 2 + dz * (h - rail) / 2), bevel=0.003, segments=1))
    pw, ph = (w - 2 * stile - 0.060) / 2, h - 2 * rail
    for dx in (-1, 1):
        cx = mid + dx * (pw + 0.060) / 2
        # Field raised out of a wide chamfer, with a small step where they meet.
        rings = [(0.004, 0.0140), (0.0, 0.0125), (-0.007, 0.008), (-0.040, 0.0015), (-0.040, -0.0015), (-0.046, -0.0035)]
        sections = [[(cx + sx * (pw / 2 + o), y + dy, (z0 + z1) / 2 + sz * (ph / 2 + o)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for o, dy in rings]
        add(facing(loft("case_door_panel", sections, smooth_angle=12)))
    # Two brass hinges on the outside, knob and lock towards the middle.
    for z in (z0 + 0.075, z1 - 0.075):
        add(cyl("case_hinge", 0.0052, 0.062, (side * (x1 + 0.0005), y - 0.0125, z - 0.031), mat="brass", col=OLD_BRASS, segments=10))
        for e in (-0.034, 0.034):
            add(sphere("case_hinge_tip", 0.0050, (side * (x1 + 0.0005), y - 0.0125, z + e), "brass", OLD_BRASS, segments=8))
    kx = side * (x0 + 0.036)
    add(lathe("case_knob", [(0.017, 0), (0.017, 0.002), (0.012, 0.004), (0.0065, 0.006), (0.0055, 0.013), (0.011, 0.018), (0.0145, 0.023), (0.0140, 0.028), (0.008, 0.031), (0, 0.0315)], 20, (kx, y - 0.011, 0.425), FACE, "brass", smooth_angle=50))
    add(plate("case_escutcheon", [[(kx + 0.0095 * math.cos(a), 0.363 + 0.0165 * math.sin(a)) for a in [math.tau * i / 18 for i in range(18)]]], 0.0022, (0, y - 0.011, 0), "brass", OLD_BRASS, bevel=0.0008))
    if side < 0:
        add(cyl("case_keyhole", 0.0034, 0.0008, (kx, y - 0.0131, 0.365), FACE, "black", segments=10, bevel=0))
    else:
        # The key is in this one, on a loop of tarred twine.
        add(rod("case_key_stem", (kx, y - 0.012, 0.364), (kx, y - 0.034, 0.364), 0.0024, "bronze", segments=8))
        add(torus("case_key_bow", 0.0088, 0.0020, (kx, y - 0.042, 0.364), (0, math.pi / 2, 0.35), "bronze", segments=18, sides=6))
        add(tube("case_key_twine", [(kx, y - 0.044, 0.357), (kx + 0.006, y - 0.040, 0.330), (kx + 0.005, y - 0.026, 0.300), (kx - 0.001, y - 0.022, 0.289), (kx - 0.006, y - 0.026, 0.302), (kx - 0.004, y - 0.039, 0.332)], 0.0014, "rope", (0.45, 0.38, 0.30), sides=5, closed=True, steps=3))
    return out


def case():
    out = []
    add = lambda o: (out.append(o), o)[1]
    # Plinth, cupboard, counter
    add(sweep_u("case_plinth", [(0.012, 0.0), (0.015, 0.003), (0.015, 0.072), (0.012, 0.078), (0.005, 0.086), (0.002, 0.095), (-0.02, 0.095), (-0.02, 0.0)], front=-0.143))
    for sx in (-1, 1):
        add(box("case_side_low", (0.028, 0.300, 0.612), (sx * 0.766, 0.010, 0.399), bevel=0.002, segments=1, grain=2))
        add(box("case_post_low", (0.046, 0.024, 0.612), (sx * 0.757, -0.133, 0.399), bevel=0.003, segments=1, grain=2))
    add(box("case_post_low", (0.048, 0.024, 0.560), (0, -0.133, 0.400), bevel=0.003, segments=1, grain=2))
    for z, h in ((0.109, 0.034), (0.690, 0.032)):
        add(box("case_rail_low", (1.470, 0.0235, h), (0, -0.133, z), bevel=0.002, segments=1))
    add(box("case_dark", (1.47, 0.004, 0.57), (0, -0.115, 0.40), mat="black", bevel=0))
    for sx in (-1, 1):
        out.extend(door(sx))
    add(sweep_u("case_counter", [(-0.02, 0.705), (0.018, 0.705), (0.022, 0.711), (0.026, 0.713), (0.030, 0.719), (0.030, 0.729), (0.026, 0.7345), (0.018, 0.735), (-0.02, 0.735)]))
    add(box("case_counter_top", (1.555, 0.280, 0.024), (0, 0.020, 0.7228), bevel=0))
    # Upper case
    for sx in (-1, 1):
        add(box("case_side", (0.026, 0.272, 1.670), (sx * 0.767, 0.024, 1.565), bevel=0.002, segments=1, grain=2))
    add(box("case_divider", (0.024, 0.255, 1.670), (0, 0.0165, 1.565), bevel=0.002, segments=1, grain=2))
    for sx in (-1, 0, 1):
        add(box("case_post", (0.046, 0.022, 1.670), (sx * 0.757, -0.119, 1.565), bevel=0.003, segments=1, grain=2))
        for dx in (-0.0105, 0.0, 0.0105):
            add(cyl("case_reed", 0.0040, 1.44, (sx * 0.757 + dx, -0.1296, 0.840), mat="walnut", segments=8, bevel=0.003))
        for z, h in ((0.772, 0.074), (2.352, 0.062)):
            add(box("case_post_block", (0.052, 0.010, h), (sx * 0.757, -0.130, z), bevel=0.003, segments=1, grain=2))
    for sx in (-1, 1):
        for i in range(6):
            w = 0.754 / 6
            add(box("case_back_board", (w, 0.014, 1.66), (sx * w * (i + 0.5), Y_BACK + 0.007, 1.565), bevel=0.003, segments=1, grain=2, col=[1 - 0.05 * ((i * 7 + sx) % 4)] * 3))
        for z in (LEFT if sx < 0 else RIGHT)[1:]:
            add(box("case_shelf", (0.7435, 0.256, BOARD), (sx * 0.3830, 0.016, z - BOARD / 2), bevel=0.005, segments=2))
        # Fiddle rails: a brass rod on little posts keeps the books in when the sea gets up.
        for z in (LEFT if sx < 0 else RIGHT):
            y, zr = -0.1035, z + 0.034
            add(rod("case_fiddle", (sx * 0.0225, y, zr), (sx * 0.7345, y, zr), 0.0028, "brass", OLD_BRASS, 8))
            for x in (0.030, 0.3785, 0.727):
                add(lathe("case_fiddle_post", [(0.0055, 0), (0.0055, 0.002), (0.0024, 0.005), (0.0024, 0.029), (0.0046, 0.034), (0, 0.040)], 7, (sx * x, y, z), mat="brass", col=OLD_BRASS, smooth_angle=50))
    # Entablature
    add(sweep_u("case_cornice", [(-0.02, 2.383), (0.002, 2.383), (0.006, 2.386), (0.006, 2.391), (0.001, 2.394), (0.001, 2.448), (0.007, 2.451), (0.009, 2.456), (0.007, 2.461), (0.004, 2.463),
                                 (0.006, 2.475), (0.012, 2.487), (0.020, 2.496), (0.024, 2.498), (0.024, 2.512), (0.026, 2.514), (0.030, 2.521), (0.030, 2.540), (0.026, 2.546), (0.020, 2.550), (-0.02, 2.550)]))
    add(box("case_lid", (1.53, 0.27, 0.016), (0, 0.022, 2.541), bevel=0))
    add(box("case_soffit", (1.50, 0.27, 0.010), (0, 0.022, CEILING), bevel=0))
    # Motto of the Northern lighthouse keepers, "for the safety of all", in worn gilt.
    add(text("case_motto", "IN SALUTEM OMNIUM", 0.036, (0, Y_POST - 0.0010, 2.4205), FACE, "brass", (1.0, 0.92, 0.78), depth=0.0014, spacing=1.45))
    return out


# ---------------------------------------------------------------- books

# cover material, tint, how often, does it get gilt
COVERS = [
    ("leather", (0.62, 0.52, 0.46), 6, True), ("leather", (0.92, 0.84, 0.78), 4, True), ("leather", (0.32, 0.28, 0.30), 5, True),
    ("leather", (0.26, 0.56, 0.66), 4, True), ("leather", (0.30, 0.19, 0.20), 2, True), ("leather", (0.14, 0.30, 0.60), 3, True),
    ("linen", (0.040, 0.062, 0.090), 3, True), ("linen", (0.060, 0.105, 0.090), 3, True), ("linen", (0.36, 0.27, 0.150), 2, False),
    ("linen", (0.17, 0.10, 0.050), 3, True), ("linen", (0.085, 0.074, 0.068), 3, True), ("linen", (0.46, 0.40, 0.29), 1, False),
]


def book(batch, m, t, h, d, mat, col, bands=0, gilt=(), label=None, lying=False, tag=None):
    """Local space: spine towards -Y at y = 0, thickness along X centred, standing on z = 0.
    bands: raised cords; gilt: heights of gilt lines (0..1); label: tint of a leather title patch; tag: paper label."""
    b, n, sq = min(0.008, 0.26 * t), 5, 0.0032
    arc = [(-t / 2 + t * k / n, b * (2 * k / n - 1) ** 2) for k in range(n + 1)]
    r, i = t / 2 + 0.0006, t / 2 - 0.0024
    right = [(t / 2 - 0.0012, b + 0.0035), (r, b + 0.0075), (r, d), (i, d), (i, b + 0.002)]
    outline = arc + right + [(-x, y) for x, y in reversed(right)]
    k = len(outline)
    verts = [(x, y, 0) for x, y in outline] + [(x, y, h) for x, y in outline]
    faces = [(a, (a + 1) % k, k + (a + 1) % k, k + a) for a in range(k)]
    s = n + 1                                      # index of the first point of the right board
    caps = [(s + 1, s + 2, s + 3, s + 4), (s + 5, s + 6, s + 7, s + 8), tuple(range(0, s + 1)) + (s + 1, s + 4, s + 5, s + 8, s + 9)]
    faces += [tuple(k + a for a in c) for c in caps]
    if lying:
        faces += [tuple(reversed(c)) for c in caps]
    batch.add(mat, verts, faces, m, col)
    # Page block: only the edges one can see.
    page = [(-i, b + 0.002), (i, b + 0.002), (i, d - sq), (-i, d - sq)]
    tone = 0.50 + 0.32 * ((h * 977) % 1)
    lo, hi = sq, h - sq
    pv = [(x, y, lo) for x, y in page] + [(x, y, hi) for x, y in page]
    batch.add("paper", pv, [(4, 5, 6, 7)] + ([(3, 2, 1, 0)] if lying else []), m, (tone, tone * 0.95, tone * 0.82))

    def strip(z0, z1, out, across=1.0):
        pts = [(x * across, y - out) for x, y in arc]
        return [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts], [(a, a + 1, s + a + 1, s + a) for a in range(n)]

    for c in range(bands):
        z = h * (0.15 + 0.68 * c / max(1, bands - 1))
        rows = [(z - 0.0030, 0.0), (z - 0.0012, 0.0015), (z + 0.0012, 0.0015), (z + 0.0030, 0.0)]
        v = [(x, y - o, zz) for zz, o in rows for x, y in arc]
        f = [(q * s + a, q * s + a + 1, (q + 1) * s + a + 1, (q + 1) * s + a) for q in range(3) for a in range(n)]
        batch.add(mat, v, f, m, [min(1, x * 1.12) for x in col])
    for z in gilt:
        batch.add("brass", *strip(z * h - 0.0007, z * h + 0.0007, 0.0004), m, GILT)
    if label:
        z0, z1 = h * 0.685, h * 0.685 + min(0.034, h * 0.15)
        batch.add("leather", *strip(z0, z1, 0.0005), m, label)
        for z in (z0 + 0.0025, z1 - 0.0025):
            batch.add("brass", *strip(z - 0.0005, z + 0.0005, 0.0009), m, GILT)
        for z, wide in ((z0 + (z1 - z0) * 0.62, 0.62), (z0 + (z1 - z0) * 0.36, 0.40)):
            v, f = strip(z - 0.0016, z + 0.0016, 0.0009, wide)
            batch.add("brass", [(x, b * (2 * x / t) ** 2 - 0.0009, zz) for x, y, zz in v], f, m, GILT)
    if tag:
        z0, z1 = tag
        batch.add("paper", *strip(z0, z1, 0.0005), m, (0.80, 0.78, 0.72))
        for q in (0.35, 0.62):
            z = z0 + (z1 - z0) * q
            v, f = strip(z0 + 0.008, z1 - 0.008, 0.0009, 0.10)
            batch.add("black", [(x + (q - 0.48) * t * 0.9, b * (2 * (x + (q - 0.48) * t * 0.9) / t) ** 2 - 0.0008, zz) for x, y, zz in v], f, m)


def design(rnd, h):
    """Pick a binding."""
    pool = [c for c in COVERS for _ in range(c[2])]
    mat, col, _, gilded = rnd.choice(pool)
    k = rnd.uniform(0.78, 1.12)
    look = dict(mat=mat, col=tuple(min(1, x * k * rnd.uniform(0.94, 1.06)) for x in col), bands=0, gilt=(), label=None)
    p = rnd.random()
    if mat == "leather":
        if p < 0.55:
            look["bands"] = rnd.choice((3, 4, 4, 5))
            look["label"] = rnd.choice((None, (0.25, 0.10, 0.12), (0.12, 0.13, 0.16), (0.14, 0.40, 0.40)))
        if gilded and p > 0.25:
            look["gilt"] = rnd.choice(((0.05, 0.95), (0.05, 0.075, 0.925, 0.95), (0.05, 0.60, 0.95), (0.06, 0.30, 0.94)))
    elif gilded and p < 0.6:
        look["gilt"] = rnd.choice(((0.06, 0.94), (0.72, 0.84), (0.06, 0.70, 0.86, 0.94)))
    return look


def row(batch, rnd, x0, x1, z, hmax, lean=0, y=-0.092, hmin=0.165, thick=(0.016, 0.050)):
    """Books from x0 to at most x1, left to right; the last `lean` of them have slumped against their neighbours."""
    x = x0
    run, look, size = 0, None, None
    specs = []
    while True:
        if run <= 0:
            h = min(hmax, max(hmin, rnd.gauss((hmin + hmax) / 2, (hmax - hmin) / 3.2)))
            size = [rnd.uniform(*thick), h, min(0.222, h * rnd.uniform(0.66, 0.78))]
            look = design(rnd, h)
            run = rnd.choice((1,) * 11 + (2, 2, 3, 4))         # now and then several volumes of one work
        t, h, d = size
        if x + t > x1:
            break
        specs.append((t, h, d, look))
        x += t + 0.0022
        run -= 1
        size = [t * rnd.uniform(0.9, 1.1), h, d]
    upright = specs[:len(specs) - lean]
    x = x0
    for t, h, d, look in upright:
        m = Matrix.Translation((x + t / 2 + 0.0006, y + rnd.uniform(0, 0.014), z)) @ Matrix.Rotation(rnd.uniform(-0.012, 0.012), 4, "Z")
        book(batch, m, t, h, d, **look)
        x += t + 0.0022
    if lean:
        slumped = specs[len(specs) - lean:]
        first = min(slumped[0][1], (upright[-1][1] if upright else 1) - 0.002)
        a = rnd.uniform(0.15, 0.21)
        x += first * math.sin(a) + 0.0015
        for t, h, d, look in slumped:
            m = Matrix.Translation((x, y + rnd.uniform(0, 0.014), z + 0.0008)) @ Matrix.Rotation(-a, 4, "Y") @ Matrix.Translation((t / 2 + 0.0006, 0, 0))
            book(batch, m, t, h, d, lying=True, **look)
            x += (t + 0.0030) / math.cos(a)
            a += 0.010
    return x


def lying(batch, x, y, z, t, h, d, turn=0.0, **look):
    """A book flat on its side, spine to the front, centred on x. Returns the height of its upper face."""
    m = Matrix.Translation((x, y, z + t / 2 + 0.0008)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "Y") @ Matrix.Translation((0, 0, -h / 2))
    book(batch, m, t, h, d, lying=True, **look)
    return z + t + 0.0014


# ---------------------------------------------------------------- treasures

def move(obs, loc, turn=0.0):
    m = Matrix.Translation(loc) @ Matrix.Rotation(turn, 4, "Z")
    for o in obs:
        o.matrix_world = m @ o.matrix_world
    return obs


def aim(origin, direction, dist):
    """Location and rotation of a fitting whose local +Z points along `direction` out of a dome."""
    d = Vector(direction).normalized()
    return Vector(origin) + d * dist, d.to_track_quat("Z", "Y").to_euler()


def helmet():
    """Three-bolt diving helmet: spun copper bonnet and corselet, brass fittings."""
    out = []
    add = lambda o: (out.append(o), o)[1]
    n = 48

    def ring(ax, ay, z, lift, k=1.0):
        return [(ax * math.cos(a) * k, ay * math.sin(a) * k, z + lift * math.cos(a) ** 2) for a in [math.tau * i / n for i in range(n)]]
    # Corselet: rises over the shoulders, a brass band along its edge.
    sections = [ring(.003, .002, .030, 0), ring(.150, .102, .022, .034), ring(.160, .112, .003, .034), ring(.1655, .1165, .0025, .034), ring(.166, .117, .012, .034), ring(.160, .113, .017, .034), ring(.155, .109, .035, .026),
                ring(.142, .102, .060, .014), ring(.121, .095, .080, .006), ring(.104, .091, .091, .002), ring(.0985, .0925, .098, 0)]
    corselet = loft("helmet_corselet", sections, "brass", COPPER, caps=False, smooth_angle=50)
    add(paint(corselet, lambda p, nn: [c * (0.62 + 0.38 * min(1, max(0, (p.z - 0.01) / 0.05))) * (0.25 if nn.z < -0.2 else 1) for c in COPPER]))
    add(tube("helmet_edge", [Vector(v) for v in ring(.166, .117, .0085, .034)][::2], 0.0040, "brass", OLD_BRASS, sides=6, closed=True, steps=2))
    # Neck ring with its three bolts.
    add(lathe("helmet_neck", [(0.090, 0.094), (0.1065, 0.094), (0.1090, 0.097), (0.1090, 0.1035), (0.1065, 0.106), (0.1030, 0.1065), (0.1030, 0.1105), (0.1060, 0.112), (0.1060, 0.1175), (0.1020, 0.1205), (0.092, 0.1215)], 48, mat="brass", col=(0.92, 0.88, 0.80), smooth_angle=30))
    for a in (math.radians(222), math.radians(318), math.radians(90)):
        x, y = 0.1085 * math.cos(a), 0.1085 * math.sin(a)
        add(cyl("helmet_lug", 0.0135, 0.0265, (x, y, 0.0930), mat="brass", col=(0.92, 0.88, 0.80), segments=14, bevel=0.003))
        add(lathe("helmet_bolt", [(0.0098, 0.1195), (0.0098, 0.1195), (0.0098, 0.1275), (0.0098, 0.1275), (0.0075, 0.1295), (0.0045, 0.1295), (0.0045, 0.1370), (0.003, 0.1385), (0, 0.1385)], 6, (x, y, 0), mat="brass", smooth_angle=25))
    # Bonnet.
    c = Vector((0, 0, 0.204))
    r = 0.1215
    prof = [(0.0905, 0.118), (0.0915, 0.128)]
    for i in range(1, 17):
        a = -0.62 + (math.pi / 2 + 0.62) * i / 16
        prof.append((max(0, r * math.cos(a)), c.z + r * 1.04 * math.sin(a)))
    prof[-1] = (0, prof[-1][1])
    add(lathe("helmet_bonnet", prof, 48, mat="brass", col=COPPER, smooth_angle=60))
    # Lights: front, two sides, one above; all but the front behind guard bars.
    front = (math.radians(270), 0.0, 0.043, 0)
    sides = [(math.radians(270 + s * 70), 0.02, 0.033, 4) for s in (-1, 1)]
    for a, up, size, bars in [front, *sides, (math.radians(270), 0.95, 0.029, 3)]:
        d = (math.cos(a) * math.cos(up), math.sin(a) * math.cos(up), math.sin(up))
        base = math.sqrt(r * r - (size + 0.010) ** 2) - 0.004
        loc, rot = aim(c, d, base)
        k = size
        add(lathe("helmet_light", [(k + 0.0125, -0.004), (k + 0.0125, 0.006), (k + 0.0095, 0.009), (k + 0.0095, 0.009), (k + 0.0095, 0.020), (k + 0.0075, 0.0225), (k + 0.0015, 0.0225), (k - 0.0005, 0.020), (k - 0.0005, 0.020), (k - 0.0005, 0.009)], 32, loc, rot, "brass", smooth_angle=35))
        add(lathe("helmet_dark", [(k, 0.0085), (0, 0.0085)], 24, loc, rot, "black"))
        add(lathe("helmet_glass", [(k, 0.0135), (k * 0.6, 0.0155), (0, 0.0165)], 24, loc, rot, "glass", (0.10, 0.17, 0.18), 180))
        m = Matrix.Translation(loc) @ rot.to_matrix().to_4x4()
        if bars:
            for i in range(bars):
                q = (i - (bars - 1) / 2) * 2 * k / bars
                half = math.sqrt((k + 0.004) ** 2 - q * q)
                add(tube("helmet_guard", [m @ Vector(v) for v in ((q, -half, 0.020), (q, -half * 0.8, 0.027), (q, 0, 0.0295), (q, half * 0.8, 0.027), (q, half, 0.020))], 0.0021, sides=6, steps=2))
        else:
            # The front light screws in by its lugs.
            for i in range(8):
                b = math.tau * i / 8 + 0.2
                add(rod("helmet_light_lug", m @ Vector(((k + 0.008) * math.cos(b), (k + 0.008) * math.sin(b), 0.0155)), m @ Vector(((k + 0.0165) * math.cos(b), (k + 0.0165) * math.sin(b), 0.0155)), 0.0036, segments=8))
    # Exhaust valve, air pipe and telephone gland.
    loc, rot = aim(c, (0.80, 0.05, -0.42), r - 0.006)
    add(lathe("helmet_valve", [(0.015, 0), (0.015, 0.008), (0.011, 0.010), (0.011, 0.018), (0.0165, 0.020), (0.0165, 0.029), (0.013, 0.032), (0, 0.032)], 18, loc, rot, "brass", smooth_angle=30))
    for sx in (-1, 1):
        d = Vector((sx * 0.62, 0.62, 0.42)).normalized()
        p = c + d * (r - 0.004)
        add(tube("helmet_gooseneck", [p, p + d * 0.018, p + d * 0.030 + Vector((0, 0, -0.010)), p + d * 0.034 + Vector((0, 0, -0.030))], 0.0088, "brass", (0.9, 0.85, 0.78), sides=10, steps=3))
    # Maker's plate on the chest.
    add(plate("helmet_plate", [[(0.027 * math.cos(a), 0.0115 * math.sin(a)) for a in [math.tau * i / 20 for i in range(20)]]], 0.002, (0, 0, 0), "brass", bevel=0.0007))
    out[-1].location, out[-1].rotation_euler = (0, -0.1040, 0.050), (math.radians(-17), 0, 0)
    bpy.context.view_layer.update()
    return out


def coil(name, turns, growth, steps, sides, section, mat="enamel", inside=0.9, mouth=(0.80, 0.52, 0.42), colour=None, bump=None):
    """Shell surface. section(s) gives, for a size s (1 at the mouth), centre radius, centre height, half width across the
    axis and half width along it. The last part of the whorl is lined, so that the mouth is open."""
    rows, tags = [], []
    back = turns
    while back > 1e-6:                             # finer steps on the last whorl, where one looks
        rows.append((back, 1.0)); tags.append(back)
        back -= 1 / steps if back < 1.15 else 1.8 / steps
    rows.append((0.0, 1.0)); tags.append(0.0)
    for i in range(8):
        rows.append((0.036 * i, inside * (1 - 0.018 * i))); tags.append(-1.0)
    verts, cols = [], []
    for (back, k), tag in zip(rows, tags):
        s = growth ** -back
        R, Z, A, B = section(s)
        th = -math.tau * back
        for j in range(sides):
            f = math.tau * j / sides
            kk = k * (1 + (bump(back, f) if bump else 0))
            rad = R + A * kk * math.cos(f)
            verts.append((rad * math.cos(th), rad * math.sin(th), Z + B * kk * math.sin(f)))
            cols.append(mouth if tag < 0 else colour(back, f))
    faces = [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j) for i in range(len(rows) - 1) for j in range(sides)]
    faces += [tuple(range(sides))[::-1], tuple((len(rows) - 1) * sides + j for j in range(sides))]
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        bm.faces.new([vs[a] for a in f])
    ob = from_bmesh(name, bm, mat, smooth_angle=75)
    layer = ob.data.color_attributes["Col"].data
    for i, loop in enumerate(ob.data.loops):
        layer[i].color = (*cols[loop.vertex_index], 1)
    return ob


def nautilus():
    """Tiger-striped nautilus on a brass stand; diameter 0.18."""
    W = 3.0

    def section(s):
        outer, inner = 0.102 * s, 0.013 * s        # every whorl wraps the one before
        return (outer + inner) / 2, 0.0, (outer - inner) / 2, 0.041 * s

    def colour(back, f):
        cream, rust = Vector((0.78, 0.69, 0.54)), Vector((0.235, 0.080, 0.030))
        flame = math.sin(back * math.tau * 9 + 1.5 * math.cos(f) + 0.8 * math.sin(5 * f))
        outside = min(1, max(0, 0.75 + 0.75 * math.cos(f)))
        return cream.lerp(rust, min(1, max(0, flame * 2.2 + 0.1)) * outside * min(1, max(0, (back - 0.24) * 7)))

    shell = coil("nautilus", 2.0, W, 46, 16, section, colour=colour, mouth=(0.66, 0.52, 0.42), inside=0.93)
    # Stand the spiral upright, mouth to the upper right.
    shell.data.transform(Matrix.Rotation(math.radians(-20), 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "X"))
    low = min(v.co.z for v in shell.data.vertices)
    shell.data.transform(Matrix.Translation((0, 0, 0.030 - low)))
    out = [shell]
    out.append(lathe("nautilus_base", [(0, 0), (0.046, 0), (0.048, 0.003), (0.048, 0.008), (0.044, 0.012), (0.018, 0.015), (0, 0.015)], 28, mat="walnut"))
    out.append(cyl("nautilus_stem", 0.004, 0.018, (0, 0, 0.014), mat="brass", segments=10))
    for a in (0.6, 2.54, 3.74, 5.68):
        d = Vector((math.cos(a), math.sin(a), 0))
        out.append(tube("nautilus_claw", [Vector((0, 0, 0.026)), d * 0.014 + Vector((0, 0, 0.027)), d * 0.028 + Vector((0, 0, 0.034)), d * 0.034 + Vector((0, 0, 0.044))], 0.0022, sides=6, steps=2, taper=lambda t: 1.1 - 0.4 * t))
    return out


def triton():
    """Large spiral shell lying on its side, length about 0.25."""
    W = 1.52

    def section(s):
        return 0.029 * s, -0.150 * s, 0.036 * s, 0.056 * s

    def bump(back, f):
        lip = 0.26 * max(0, 1 - back / 0.16) ** 2
        return lip + 0.050 * max(0, math.sin(back * math.tau * 5)) * max(0, math.cos(f - 0.5)) + 0.022 * math.cos(6 * f)

    def colour(back, f):
        cream, brown = Vector((0.76, 0.60, 0.42)), Vector((0.24, 0.095, 0.040))
        patch = math.sin(back * math.tau * 6 + 1.6 * math.sin(2 * f)) + 0.55 * math.sin(4 * f + 1)
        return cream.lerp(brown, min(1, max(0, patch * 1.2 - 0.1)) * 0.9 * min(1, back * 9))

    shell = coil("triton", 5.5, W, 28, 16, section, colour=colour, bump=bump, mouth=(0.84, 0.46, 0.30), inside=0.83)
    shell.data.transform(Matrix.Rotation(math.radians(165), 4, "Z"))               # mouth towards the viewer
    shell.data.transform(Matrix.Rotation(math.radians(98), 4, "Y"))
    v = [p.co for p in shell.data.vertices]
    shell.data.transform(Matrix.Translation((-(min(p.x for p in v) + max(p.x for p in v)) / 2, 0, -min(p.z for p in v))))
    return [shell]


def float_ball(r, tone, rnd):
    """Blown fishing float in a net of tarred twine, standing on z = 0."""
    c = Vector((0, 0, r + 0.002))
    out = [sphere("float_glass", r, c, "glass", tone, segments=20)]
    out.append(lathe("float_seal", [(0.20 * r, 0.955 * r), (0.19 * r, 1.03 * r), (0.10 * r, 1.075 * r), (0, 1.08 * r)], 12, c, (0.5, 0.35, 0), "glass", tone, 60))
    n, twist, twine = 7, 1.45, (0.40, 0.31, 0.21)
    R = r + 0.0016
    pts = lambda k, s: [c + Vector((R * math.sin(p) * math.cos(k + s * twist * p), R * math.sin(p) * math.sin(k + s * twist * p), -R * math.cos(p))) for p in [0.16 + (math.pi - 0.32) * i / 9 for i in range(10)]]
    for k in range(n):
        for s in (-1, 1):
            out.append(tube("float_net", pts(math.tau * k / n, s), 0.0020, "rope", twine, sides=3, steps=2))
    # Drawstring ring and a loose end.
    out.append(torus("float_ring", R * 0.17, 0.0035, c + Vector((0, 0, R * 0.985)), (0, 0, 0), "rope", twine, segments=16, sides=6))
    a = rnd.uniform(3.6, 5.6)
    d = Vector((math.cos(a), math.sin(a), 0))
    tail = [c + Vector((0, 0, R * 1.0)) + d * R * 0.17, c + d * R * 0.55 + Vector((0, 0, R * 0.90)), c + d * R * 0.95 + Vector((0, 0, R * 0.45)), c + d * R * 1.06 + Vector((0, 0, R * 0.05))]
    out.append(tube("float_tail", tail, 0.0026, "rope", twine, sides=5, steps=4))
    nets = [o for o in out if o.name.startswith("float_") and o.data.materials[0].name == "rope"]
    return [o for o in out if o not in nets] + [join(nets, "float_net")]


def ship_in_bottle():
    out = []
    add = lambda o: (out.append(o), o)[1]
    zc = 0.078
    lay = (0, math.pi / 2, 0)
    glass = [(0, 0.012), (0.028, 0.008), (0.044, 0.0005), (0.052, 0.004), (0.056, 0.014), (0.056, 0.030), (0.056, 0.130), (0.056, 0.222), (0.0535, 0.240), (0.044, 0.262), (0.028, 0.281), (0.019, 0.294), (0.0162, 0.308), (0.0150, 0.350), (0.0185, 0.352), (0.0195, 0.358), (0.0185, 0.366), (0.0150, 0.368)]
    x0 = -0.190
    add(lathe("bottle_glass", glass, 32, (x0, 0, zc), lay, "glass", (0.13, 0.30, 0.25), 60))
    add(lathe("bottle_cork", [(0, 0.338), (0.0135, 0.338), (0.0142, 0.366), (0.0150, 0.384), (0.0135, 0.387), (0, 0.387)], 16, (x0, 0, zc), lay, "paper", (0.42, 0.26, 0.14)))
    for i in range(4):
        add(torus("bottle_twine", 0.0172 - 0.0003 * i, 0.0023, (x0 + 0.306 + 0.0042 * i, 0, zc), lay, "rope", (0.62, 0.52, 0.40), segments=18, sides=5))
    # Painted putty sea with a swell running along the bottle.
    level, cols, rows = -0.020, 28, 8
    walls = [(z, w) for w, z in glass[3:12]]

    def inner(z):
        (za, wa), (zb, wb) = next(((a, b) for a, b in zip(walls, walls[1:]) if a[0] <= z <= b[0]), (walls[-2], walls[-1]))
        return wa + (wb - wa) * (z - za) / (zb - za) - 0.0032

    verts, faces = [], []
    for i in range(cols + 1):
        along = 0.009 + 0.266 * i / cols
        x, wall = x0 + along, inner(along)
        half = math.sqrt(wall * wall - level * level)
        for j in range(rows + 1):
            y = half * (2 * j / rows - 1)
            edge = 1 - abs(2 * j / rows - 1) ** 3
            verts.append((x, y, zc + level + edge * (0.0036 * math.sin(i * 1.35 + 0.8 * math.sin(j * 1.1)) + 0.0016 * math.sin(i * 2.9 + j * 1.7))))
        for j in range(1, rows):
            a = math.atan2(level, half)
            b = a + (-math.pi - 2 * a) * j / rows
            verts.append((x, wall * math.cos(b), zc + wall * math.sin(b)))
    n = 2 * rows
    for i in range(cols):
        faces += [(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for j in range(n)]
    faces += [tuple(range(n)), tuple(cols * n + j for j in reversed(range(n)))]
    bm = bmesh.new(); vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        bm.faces.new([vs[a] for a in f])
    sea = from_bmesh("bottle_sea", bm, "enamel", smooth_angle=60)
    add(paint(sea, lambda p, nn: Vector((0.018, 0.085, 0.115)).lerp(Vector((0.55, 0.70, 0.68)), min(1, max(0, (p.z - zc - level - 0.0026) / 0.0022)))))
    # Three-masted barque on it.
    sx, deck = x0 + 0.125, zc + level + 0.0155
    hull = []
    for t, half, top, keel in ((-0.056, 0.0050, 0.0050, -0.004), (-0.050, 0.0078, 0.0040, -0.010), (-0.030, 0.0105, 0.0015, -0.015), (0.005, 0.0110, 0.0005, -0.016), (0.032, 0.0092, 0.0020, -0.016), (0.050, 0.0050, 0.0042, -0.014), (0.062, 0.0008, 0.0068, -0.004)):
        hull.append([(sx + t, y, deck + z) for y, z in ((-half, top), (-half * 0.98, top - 0.004), (-half * 0.75, keel * 0.7), (0, keel), (half * 0.75, keel * 0.7), (half * 0.98, top - 0.004), (half, top), (half * 0.8, top - 0.0006), (-half * 0.8, top - 0.0006))])
    body = loft("ship_hull", hull, "enamel", smooth_angle=45)
    add(paint(body, lambda p, nn: (0.35, 0.20, 0.10) if nn.z > 0.7 else (0.80, 0.76, 0.66) if p.z > deck - 0.0010 else (0.020, 0.024, 0.030)))
    canvas, rig = Batch(), []
    for mx, tall in ((-0.036, 0.050), (-0.002, 0.0625), (0.032, 0.056)):
        foot = Vector((sx + mx, 0, deck))
        rig.append(rod("ship_mast", foot, foot + Vector((-0.002, 0, tall)), 0.0010, "walnut", segments=6, bevel=0))
        z = 0.012
        brace = Matrix.Translation(foot) @ Matrix.Rotation(math.radians(38), 4, "Z") @ Matrix.Translation(-foot)
        for k, (sail_h, wide) in enumerate(((0.0165, 0.0170), (0.0135, 0.0145), (0.0100, 0.0112))):
            sail_h, wide = sail_h * tall / 0.060, wide * tall / 0.060
            v, cols3, rows3 = [], 4, 3
            for face in (0, 1):
                for j in range(rows3 + 1):
                    for i in range(cols3 + 1):
                        u, w = 2 * i / cols3 - 1, j / rows3
                        belly = 0.0058 * (1 - u * u * 0.75) * math.sin(math.pi * (0.12 + 0.80 * (1 - w))) + (0.0006 if face == 0 else 0)
                        v.append((foot.x + 0.0012 + belly, u * wide * (1.0 - 0.14 * w), foot.z + z + sail_h * w))
            g, q = cols3 + 1, (cols3 + 1) * (rows3 + 1)
            f = [(j * g + i, j * g + i + 1, (j + 1) * g + i + 1, (j + 1) * g + i) for j in range(rows3) for i in range(cols3)]
            f += [tuple(q + a for a in reversed(p)) for p in f]
            canvas.add("paper", v, f, brace, (0.98, 0.95, 0.88))
            top = foot + Vector((0.0004, 0, z + sail_h + 0.0004))
            rig.append(rod("ship_yard", brace @ (top - Vector((0, wide * 0.92, 0))), brace @ (top + Vector((0, wide * 0.92, 0))), 0.0007, "walnut", segments=5, bevel=0))
            z += sail_h + 0.0016
    spanker = [(sx + a, 0, deck + b) for a, b in ((-0.040, 0.009), (-0.064, 0.0105), (-0.058, 0.032), (-0.040, 0.026))]
    canvas.add("paper", spanker, [(0, 1, 2, 3), (3, 2, 1, 0)], col=(0.98, 0.95, 0.88))
    bow = Vector((sx + 0.060, 0, deck + 0.0055))
    rig.append(rod("ship_bowsprit", bow, bow + Vector((0.024, 0, 0.006)), 0.0009, "walnut", segments=6, bevel=0))
    for k, (a, b, c) in enumerate((((0.082, 0.0110), (0.036, 0.046), (0.044, 0.0165)), ((0.072, 0.0095), (0.034, 0.034), (0.040, 0.0110)))):
        tri = [(sx + p[0], (0.0015 if i == 2 else 0) + 0.0008 * k, deck + p[1]) for i, p in enumerate((a, b, c))]
        canvas.add("paper", tri, [(0, 1, 2), (2, 1, 0)], col=(0.98, 0.95, 0.88))
    for a, b in (((0.084, 0.0112), (0.030, 0.056)), ((0.030, 0.056), (-0.004, 0.0625)), ((-0.004, 0.0625), (-0.038, 0.050)), ((-0.038, 0.050), (-0.055, 0.005))):
        rig.append(rod("ship_stay", (sx + a[0], 0, deck + a[1]), (sx + b[0], 0, deck + b[1]), 0.00035, "walnut", segments=3, bevel=0))
    out += canvas.objects("ship_sails", 60)
    add(join(rig, "ship_rigging"))
    # Cradle: two saddles on a small board.
    add(box("bottle_board", (0.225, 0.078, 0.010), (x0 + 0.126, 0, 0.005), bevel=0.003))
    for x in (x0 + 0.050, x0 + 0.200):
        saddle = [(-0.034, 0.009), (0.034, 0.009), (0.036, 0.045)] + [(0.0572 * math.sin(a), zc - 0.0572 * math.cos(a)) for a in [0.62 - 1.24 * i / 10 for i in range(11)]] + [(-0.036, 0.045)]
        add(loft("bottle_saddle", [[(x + dx, y, z) for y, z in saddle] for dx in (-0.006, 0.006)], smooth_angle=30))
    add(box("bottle_label", (0.060, 0.0012, 0.006), (x0 + 0.126, -0.0392, 0.0052), mat="brass", bevel=0.0004, segments=1))
    return out


def clock():
    """Brass drum clock between two scrolls on a black plinth: 0.21 wide, 0.235 high."""
    out = []
    add = lambda o: (out.append(o), o)[1]
    add(box("clock_plinth", (0.205, 0.100, 0.018), (0, 0, 0.017), mat="black", bevel=0.004))
    add(box("clock_board", (0.180, 0.082, 0.007), (0, 0, 0.0285), bevel=0.002, segments=1))
    for sx in (-1, 1):
        for sy in (-1, 1):
            add(sphere("clock_foot", 0.0075, (sx * 0.086, sy * 0.036, 0.0055), segments=10, squash=(1, 1, 0.75)))
    zc, y = 0.126, 0
    drum = [(0, -0.036), (0.066, -0.036), (0.076, -0.032), (0.0785, -0.024), (0.0785, 0.020), (0.0815, 0.022), (0.0830, 0.026), (0.0830, 0.031), (0.0800, 0.035), (0.0740, 0.0375), (0.0680, 0.0365), (0.0640, 0.0330), (0.0620, 0.0330), (0.0605, 0.0290), (0.0605, 0.0290), (0.0605, 0.0240)]
    add(lathe("clock_drum", drum, 48, (0, y, zc), FACE, "brass", smooth_angle=35))
    face = from_data("dyn_clock", [(0, 0, 0)] + [(0.060 * math.cos(math.tau * i / 48), 0, 0.060 * math.sin(math.tau * i / 48)) for i in range(48)], [(0, i + 1, (i + 1) % 48 + 1) for i in range(48)], "enamel", smooth_angle=0)
    layer = face.data.uv_layers["UVMap"].data
    for i, loop in enumerate(face.data.loops):
        p = face.data.vertices[loop.vertex_index].co
        layer[i].uv = (p.x / 0.12 + 0.5, p.z / 0.12 + 0.5)
    face.location = (0, y - 0.0262, zc)
    add(face)
    # Saddle under the drum and a scroll on either side.
    saddle = [(-0.040, 0.031), (0.040, 0.031), (0.034, 0.036), (0.030, 0.044), (0.034, 0.056)] + [(0.079 * math.sin(a), zc - 0.079 * math.cos(a)) for a in [0.42 - 0.84 * i / 8 for i in range(9)]] + [(-0.034, 0.056), (-0.030, 0.044), (-0.034, 0.036)]
    add(loft("clock_saddle", [[(x, dy, z) for x, z in saddle] for dy in (-0.022, 0.022)], "brass", (0.92, 0.88, 0.80), smooth_angle=30))
    for sx in (-1, 1):
        curl = [(sx * a, 0, z) for a, z in ((0.0765, 0.104), (0.0885, 0.092), (0.0905, 0.074), (0.0800, 0.060), (0.0690, 0.050), (0.0690, 0.038), (0.0790, 0.034), (0.0865, 0.040), (0.0835, 0.047), (0.0775, 0.0445))]
        add(tube("clock_scroll", curl, 0.0052, sides=8, steps=3, taper=lambda t: 0.75 + 0.55 * math.sin(math.pi * min(1, t * 1.25)) ** 2))
    add(lathe("clock_finial", [(0.010, 0), (0.010, 0.003), (0.005, 0.006), (0.0045, 0.010), (0.009, 0.015), (0.009, 0.019), (0.004, 0.024), (0, 0.025)], 14, (0, 0, zc + 0.077), smooth_angle=50))
    return out


def whale():
    """Sperm whale carved from pale wood, 0.25 long, on a stand."""
    out = []
    n = 14
    spec = ((-0.120, .012, .010, .006), (-0.119, .024, .017, .004), (-0.112, .029, .021, .003), (-0.085, .032, .024, .002), (-0.050, .0335, .0255, 0), (-0.015, .033, .025, -.001), (0.020, .028, .0215, 0),
            (0.052, .020, .015, .004), (0.080, .0125, .0090, .010), (0.100, .0080, .0055, .016), (0.112, .0055, .0045, .021))
    sections = []
    for x, hz, wy, zc in spec:
        ring = []
        for k in range(n):
            a = math.tau * k / n
            c, s = math.cos(a), math.sin(a)
            jaw = 0.72 if s < -0.3 and x < -0.03 else 1.0             # narrow lower jaw under the square head
            box_ish = 1.10 if x < -0.02 and abs(abs(s) - 0.6) < 0.35 else 1.0
            ring.append((x, wy * c * jaw * box_ish, zc + hz * s * (0.94 if s < 0 else 1)))
        sections.append(ring)
    wood = (0.31, 0.185, 0.100)
    trunk = loft("whale_body", sections, "paper", wood, smooth_angle=60)
    rnd = random.Random(3)
    shade = [rnd.uniform(0.70, 1.12) for _ in range(n)]
    layer = trunk.data.color_attributes["Col"].data
    for p in trunk.data.polygons:
        for li in p.loop_indices:
            layer[li].color = (*[c * shade[p.index % n] for c in wood], 1)
    out.append(trunk)
    # Flukes, flippers, hump: little wedges.
    for s in (-1, 1):
        fl = [(0.106, 0.000), (0.118, s * 0.010), (0.128, s * 0.030), (0.142, s * 0.046), (0.138, s * 0.026), (0.134, s * 0.010), (0.130, 0.0)]
        mid = lambda x, y: 0.0215 + (x - 0.106) * 0.35 + abs(y) * 0.10
        th = lambda x, y: 0.0038 * max(0.15, 1 - abs(y) / 0.048) * max(0.35, 1 - (x - 0.106) / 0.05)
        out.append(loft("whale_fluke", [[(x, y, mid(x, y) - th(x, y)) for x, y in fl], [(x, y, mid(x, y) + th(x, y)) for x, y in fl]], "paper", [c * 0.95 for c in wood], smooth_angle=50))
        fin = [(-0.050, 0.020, -0.014), (-0.030, 0.021, -0.016), (-0.018, 0.040, -0.030), (-0.026, 0.044, -0.034)]
        out.append(loft("whale_fin", [[(x, s * y, z - 0.002) for x, y, z in fin], [(x, s * y, z + 0.002) for x, y, z in fin]], "paper", [c * 0.9 for c in wood], smooth_angle=50))
        out.append(sphere("whale_eye", 0.0022, (-0.066, s * 0.0235, -0.006), "black", segments=8))
        out.append(tube("whale_mouth", [(-0.116, s * 0.0130, -0.0140), (-0.095, s * 0.0205, -0.0150), (-0.070, s * 0.0215, -0.0130)], 0.0011, "black", sides=4, steps=3))
    out.append(loft("whale_hump", [[(0.018, dy, 0.024), (0.034, dy * 0.3, 0.0325), (0.050, dy, 0.0205)] for dy in (-0.004, 0.004)], "paper", [c * 0.95 for c in wood]))
    for o in out:
        o.matrix_world = Matrix.Translation((0, 0, 0.078)) @ o.matrix_world
    out.append(box("whale_base", (0.150, 0.052, 0.014), (-0.015, 0, 0.007), bevel=0.004))
    for x in (-0.060, 0.030):
        out.append(rod("whale_pin", (x, 0, 0.012), (x, 0, 0.052), 0.0022, segments=8))
    return out


def sea_glass():
    """Preserving jar filled with sea glass, 0.15 high."""
    out = [lathe("jar_glass", [(0, 0.002), (0.040, 0.0), (0.045, 0.004), (0.046, 0.012), (0.046, 0.096), (0.043, 0.108), (0.036, 0.115), (0.036, 0.122), (0.039, 0.124), (0.039, 0.128), (0.036, 0.130)], 28, mat="glass", col=(0.24, 0.34, 0.32), smooth_angle=50)]
    out.append(lathe("jar_lid", [(0, 0.127), (0.0355, 0.127), (0.0405, 0.129), (0.0405, 0.137), (0.037, 0.141), (0.010, 0.143), (0.007, 0.147), (0.0095, 0.152), (0.007, 0.157), (0, 0.158)], 28, mat="brass", col=OLD_BRASS))
    rnd, bits = random.Random(8), Batch()
    tones = ((0.10, 0.42, 0.33), (0.10, 0.42, 0.33), (0.30, 0.62, 0.58), (0.72, 0.80, 0.76), (0.36, 0.17, 0.035), (0.035, 0.10, 0.36), (0.22, 0.45, 0.18), (0.62, 0.72, 0.62))
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1)
    base, faces = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    for i in range(64):
        a, k = i * 2.399, math.sqrt(rnd.uniform(0.30, 1.0))
        size = rnd.uniform(0.0075, 0.0125)
        z = 0.012 + 0.074 * (i / 64) + rnd.uniform(-0.003, 0.003)
        m = Matrix.Translation(((0.0440 - size) * k * math.cos(a), (0.0440 - size) * k * math.sin(a), z)) @ Matrix.Rotation(rnd.uniform(0, 6), 4, Vector((rnd.random(), rnd.random(), rnd.random())).normalized()) @ Matrix.Diagonal((size, size * rnd.uniform(0.6, 0.95), size * rnd.uniform(0.35, 0.6), 1))
        bits.add("enamel", base, faces, m, rnd.choice(tones))
    return out + bits.objects("sea_glass", 180)


def spectacles():
    """Wire glasses, folded, lying on their rims."""
    out = []
    for s in (-1, 1):
        out.append(torus("specs_rim", 0.0185, 0.0010, (s * 0.0245, 0, 0.0195), (math.radians(82), 0, 0), segments=24, sides=5))
        out.append(lathe("specs_lens", [(0.0182, 0), (0, 0.0006)], 18, (s * 0.0245, 0, 0.0195), (math.radians(82), 0, 0), "glass", smooth_angle=180))
        out.append(tube("specs_arm", [(s * 0.0435, 0.0005, 0.021), (s * 0.0450, 0.004, 0.020), (s * 0.030, 0.008 + 0.002 * s, 0.013), (-s * 0.020, 0.012 + 0.002 * s, 0.007), (-s * 0.040, 0.014 + 0.002 * s, 0.002)], 0.0009, sides=5, steps=3))
    out.append(tube("specs_bridge", [(-0.0065, 0, 0.022), (-0.003, -0.001, 0.0262), (0.003, -0.001, 0.0262), (0.0065, 0, 0.022)], 0.0010, sides=5, steps=3))
    return out


def charts(x, y, z):
    """Rolled sea charts tied with twine, lying along the shelf."""
    out = []
    rolls = ((0.000, 0.000, 0.021, 0.50, 0.00), (0.004, 0.045, 0.023, 0.46, 0.02), (-0.020, 0.091, 0.022, 0.52, -0.015), (0.014, 0.0225, 0.019, 0.44, 0.01), (-0.008, 0.068, 0.020, 0.41, -0.02))
    for i, (dx, dy, r, length, turn) in enumerate(rolls):
        low = r if i < 3 else 0.0565
        tone = (0.74, 0.66, 0.58, 0.80, 0.62)[i]
        prof = [(r * 0.55, 0.012), (r * 0.60, 0.0), (r * 0.80, 0.001), (r * 0.82, 0.0045), (r * 0.94, 0.0045), (r, 0.0), (r, 0.0), (r * 0.985, length * 0.5), (r, length), (r, length), (r * 0.94, length - 0.004), (r * 0.80, length - 0.001), (r * 0.60, length), (r * 0.55, length - 0.012)]
        loc = (x + dx - length / 2, y + dy, z + low + 0.0005)
        out.append(lathe("chart_roll", prof, 14, loc, (0, math.pi / 2, turn), "paper", (tone, tone * 0.93, tone * 0.80), 40))
        for e in (0.012, length - 0.012):
            out.append(lathe("chart_core", [(r * 0.56, 0), (0, 0)] if e < 0.1 else [(0, 0), (r * 0.56, 0)], 10, Vector(loc) + Vector((e, turn * e, 0)), (0, -math.pi / 2 if e < 0.1 else math.pi / 2, turn), "black"))
        out.append(torus("chart_twine", r + 0.0009, 0.0016, Vector(loc) + Vector((length * (0.5 + 0.07 * (i - 2)), turn * length * 0.5, 0)), (0, math.pi / 2, turn), "rope", (0.45, 0.34, 0.24), segments=14, sides=4))
    return out


# ---------------------------------------------------------------- filling the shelves

def fill():
    out = []
    navy = dict(mat="linen", col=(0.040, 0.062, 0.100))

    def cell(name, seed, work):
        batch, rnd = Batch(), random.Random(seed)
        work(batch, rnd)
        out.extend(batch.objects("books_" + name))

    L, R = LEFT, RIGHT

    def l1(b, rnd):
        row(b, rnd, -0.730, -0.395, L[0], 0.345, hmin=0.285, thick=(0.026, 0.055), lean=1)
        out.extend(move(float_ball(0.084, (0.07, 0.34, 0.25), rnd), (-0.135, 0.030, L[0]), 0.4))
        out.extend(move(float_ball(0.055, (0.12, 0.40, 0.42), rnd), (-0.268, -0.022, L[0]), 1.9))
        out.extend(move(float_ball(0.047, (0.24, 0.34, 0.08), rnd), (-0.262, 0.088, L[0]), 0.9))
    cell("l1", 5, l1)

    def l2(b, rnd):
        row(b, rnd, -0.730, -0.330, L[1], 0.275, lean=2)
        z = lying(b, -0.165, -0.082, L[1], 0.036, 0.245, 0.175, 0.03, mat="leather", col=(0.55, 0.45, 0.42), bands=4, gilt=(0.05, 0.95))
        z = lying(b, -0.160, -0.076, z, 0.024, 0.220, 0.160, -0.05, mat="linen", col=(0.10, 0.16, 0.14))
        out.extend(move(whale(), (-0.160, 0.000, z), -0.10))
    cell("l2", 21, l2)

    def l3(b, rnd):
        row(b, rnd, -0.730, -0.520, L[2], 0.262)
        out.extend(move(clock(), (-0.396, -0.025, L[2])))
        row(b, rnd, -0.270, -0.050, L[2], 0.270, lean=1)
    cell("l3", 33, l3)

    def l4(b, rnd):
        row(b, rnd, -0.730, -0.360, L[3], 0.280, lean=1)
        out.extend(move(nautilus(), (-0.258, 0.005, L[3]), 0.12))
        row(b, rnd, -0.150, -0.028, L[3], 0.255)
    cell("l4", 47, l4)

    def l5(b, rnd):
        row(b, rnd, -0.730, -0.235, L[4], 0.245, lean=3)
        z = lying(b, -0.128, -0.080, L[4], 0.040, 0.190, 0.150, 0.06, mat="leather", col=(0.32, 0.60, 0.70), bands=3)
        z = lying(b, -0.124, -0.078, z, 0.022, 0.185, 0.140, -0.04, mat="linen", col=(0.50, 0.41, 0.26))
        lying(b, -0.130, -0.074, z, 0.030, 0.170, 0.135, 0.10, mat="leather", col=(0.60, 0.50, 0.45), gilt=(0.06, 0.94))
    cell("l5", 58, l5)

    def r1(b, rnd):
        row(b, rnd, 0.030, 0.430, R[0], 0.280, lean=2)
        out.extend(move(triton(), (0.590, 0.010, R[0]), 0.22))
    cell("r1", 64, r1)

    def r2(b, rnd):
        row(b, rnd, 0.030, 0.095, R[1], 0.225)
        out.extend(move(ship_in_bottle(), (0.310, -0.010, R[1])))
        row(b, rnd, 0.530, 0.732, R[1], 0.262)
    cell("r2", 71, r2)

    def r3(b, rnd):
        out.extend(move(helmet(), (0.225, 0.012, R[2]), 0.16))
        z = R[2]
        for i, (dx, turn) in enumerate(((0, 0.0), (0.004, 0.02), (-0.006, -0.035), (0.003, 0.015))):
            z = lying(b, 0.560 + dx, -0.086 + 0.004 * (i % 2), z, 0.034, 0.285, 0.205, turn, **navy, gilt=(0.10, 0.90), tag=(0.108, 0.178))
        out.extend(move(sea_glass(), (0.510, 0.020, z)))
        out.extend(move(spectacles(), (0.632, -0.030, z), 0.35))
    cell("r3", 80, r3)

    def r4(b, rnd):
        x = row(b, rnd, 0.030, 0.400, R[3], 0.255, lean=2)
        row(b, rnd, x + 0.030, 0.732, R[3], 0.250)
    cell("r4", 92, r4)

    def r5(b, rnd):
        out.extend(charts(0.300, -0.062, R[4]))
        row(b, rnd, 0.595, 0.732, R[4], 0.225, hmin=0.175)
    cell("r5", 103, r5)
    return out


def build():
    obs = case() + fill()
    bpy.context.view_layer.update()
    return obs
