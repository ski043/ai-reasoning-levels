"""A small cast-iron ship's stove on a slate hearth: legs, fire door with mica panes, brass rail, kettle, flue to the
ceiling, a basket of driftwood and a poker.  The stove stands centred on x = 0, CY behind the origin."""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

from lib import box, cyl, from_bmesh, from_data, lathe, loft, paint, rod, sphere, text, torus, tube
from props.hatch import circle, facing, plate

FACE = (math.pi / 2, 0, 0)       # local +Z looks at the viewer
CY = 0.10                        # centre of the stove
FRONT = CY - 0.193               # front plate of the iron body
FLOOR = 0.04                     # top of the hearth
TOP = 0.930                      # cooking surface
FLUE = (0.0, CY + 0.125)
SLATE = (1.0, 0.52, 0.66)        # on "iron": the cast grain passes for honed stone
DRIFT = ((0.34, 0.33, 0.31), (0.30, 0.235, 0.165), (0.42, 0.40, 0.36), (0.20, 0.165, 0.125))  # bleached wood, on "paper"


def rounded(w, d, r, n=3, y=0.0):
    """Rounded rectangle, counter-clockwise from the front right corner."""
    pts = []
    for k, (sx, sy) in enumerate(((1, -1), (1, 1), (-1, 1), (-1, -1))):
        for i in range(n + 1):
            a = -math.pi / 2 + math.pi / 2 * (k + i / n)
            pts.append((sx * (w / 2 - r) + r * math.cos(a), y + sy * (d / 2 - r) + r * math.sin(a)))
    return pts


def stack(name, layers, mat="cast", col=(1, 1, 1), y=CY, n=3, angle=32):
    """A moulded casting: rounded rectangles (z, width, depth, corner radius) on top of each other."""
    return loft(name, [[(px, py, z) for px, py in rounded(w, d, r, n, y)] for z, w, d, r in layers], mat, col, smooth_angle=angle)


def arched(x0, x1, z0, z1, rise, n=10):
    """Outline of a panel whose top edge is a shallow (or, with rise = half width, a round) arch ending at height z1."""
    half, mid = (x1 - x0) / 2, (x0 + x1) / 2
    R = (half * half + rise * rise) / (2 * rise)
    a0 = math.asin(min(1, half / R))
    return [(x0, z0), (x1, z0)] + [(mid + R * math.sin(a0 - 2 * a0 * i / n), z1 - R + R * math.cos(a0 - 2 * a0 * i / n)) for i in range(n + 1)]


def leg(sx, sy):
    d = Vector((sx * 0.72, sy * 0.69, 0)).normalized()
    foot = Vector((sx * 0.212, CY + sy * 0.182, 0))
    line = ((-0.020, 0.178), (0.012, 0.168), (0.030, 0.145), (0.026, 0.112), (0.010, 0.084), (0.012, 0.062), (0.034, 0.0525))
    girth = (1.50, 1.65, 1.35, 0.95, 0.72, 0.70, 0.62)

    def taper(t):
        i = min(int(t * 6), 5)
        f = t * 6 - i
        return girth[i] * (1 - f) + girth[i + 1] * f

    curve = tube("stove_leg", [foot + d * a + Vector((0, 0, z)) for a, z in line], 0.0185, "cast", sides=9, steps=3, taper=taper)
    toe = foot + d * 0.036
    pad = lathe("stove_leg_foot", [(0, 0), (0.021, 0), (0.023, 0.003), (0.0235, 0.008), (0.019, 0.017), (0.009, 0.022), (0, 0.0225)], 14, (toe.x, toe.y, FLOOR), mat="cast", smooth_angle=60)
    return [curve, pad]


def chunk(bm, centre, r, rnd):
    """One angular lump of coal."""
    m = Matrix.Translation(centre) @ Matrix.Rotation(rnd.uniform(0, 6), 4, Vector((rnd.random(), rnd.random(), 1)).normalized())
    new = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r, matrix=m)["verts"]
    for v in new:
        v.co += (v.co - centre) * rnd.uniform(-0.28, 0.22)


def star(name, r, loc, turn):
    """Eight-pointed compass rose in relief, facing -Y before `turn` about Z."""
    verts, faces = [(0, -0.008, 0)], []
    for i in range(16):
        k = r if i % 4 == 0 else r * 0.62 if i % 2 == 0 else r * 0.24
        a = math.tau * i / 16 + math.pi / 2
        verts.append((k * math.cos(a), 0, k * math.sin(a)))
    faces = [(0, i + 1, (i + 1) % 16 + 1) for i in range(16)]
    ob = from_data(name, verts, faces, "cast", smooth_angle=0)
    ob.data.flip_normals() if ob.data.polygons[0].normal.y > 0 else None
    ob.location, ob.rotation_euler = loc, (0, 0, turn)
    return ob


def body():
    out = []
    add = lambda o: (out.append(o), o)[1]
    for sx in (-1, 1):
        for sy in (-1, 1):
            out += leg(sx, sy)
    add(stack("stove_base", [(0.158, .45, .39, .030), (0.158, .490, .430, .040), (0.164, .500, .440, .045), (0.178, .500, .440, .045), (0.184, .488, .428, .040),
                             (0.190, .468, .408, .034), (0.198, .456, .396, .030), (0.202, .442, .382, .026)]))
    # The fire box is a C in plan, open to the front, where the front plate closes it around the fire.
    ring = [(0.128, CY - 0.19)] + rounded(.44, .38, .026, 3, CY)[1:-1] + [(-0.128, CY - 0.19), (-0.128, CY + 0.04), (0.128, CY + 0.04)]
    add(loft("stove_firebox", [[(x, y, z) for x, y in ring] for z in (0.200, 0.854)], "cast", caps=False, smooth_angle=32))
    add(plate("stove_front", [[(-0.199, 0.201), (0.199, 0.201), (0.199, 0.853), (-0.199, 0.853)], [(-0.120, 0.362), (0.120, 0.362), (0.120, 0.700), (-0.120, 0.700)]], 0.003, (0, CY - 0.19, 0), "cast", bevel=0.001))
    add(box("stove_fire_floor", (0.25, 0.16, 0.012), (0, CY - 0.10, 0.352), mat="cast", bevel=0))
    add(stack("stove_crown", [(0.850, .440, .380, .026), (0.854, .450, .390, .028), (0.860, .454, .394, .030), (0.866, .454, .394, .030),
                              (0.872, .464, .404, .034), (0.884, .484, .424, .040), (0.898, .498, .438, .044),
                              (0.906, .512, .452, .046), (0.910, .520, .460, .050), (0.924, .520, .460, .050), (TOP, .510, .450, .046)], n=5))
    # Slim columns standing free at the front corners.
    prof = [(0.017, 0), (0.017, 0.008), (0.012, 0.014), (0.015, 0.022), (0.010, 0.030), (0.0092, 0.10), (0.0088, 0.306), (0.013, 0.313), (0.013, 0.323), (0.0088, 0.330),
            (0.0085, 0.61), (0.010, 0.618), (0.015, 0.626), (0.012, 0.632), (0.017, 0.640), (0.017, 0.652), (0, 0.652)]
    for sx in (-1, 1):
        add(lathe("stove_column", prof, 12, (sx * 0.209, FRONT + 0.004, 0.201), mat="cast", smooth_angle=50))
    # Ash shelf in front, on two brackets.
    shelf = rounded(.330, .150, .038, 4, FRONT - 0.028)
    add(plate("stove_apron", [shelf], 0.012, (0, 0, 0.190), "cast", bevel=0.004, segments=2, flat=True))
    lipc = [p for p in shelf if p[1] < FRONT + 0.01]
    left = sorted([p for p in lipc if p[0] < 0], key=lambda p: -p[1])
    right = sorted([p for p in lipc if p[0] > 0], key=lambda p: p[1])
    add(tube("stove_apron_lip", [(x * 0.975, y + 0.004, 0.204) for x, y in left + right], 0.0042, "cast", sides=6, steps=2))
    for sx in (-1, 1):
        prof = [(FRONT + 0.004, 0.192), (FRONT - 0.082, 0.192), (FRONT - 0.070, 0.184), (FRONT - 0.045, 0.178), (FRONT - 0.034, 0.166), (FRONT - 0.026, 0.160), (FRONT + 0.004, 0.160)]
        add(loft("stove_apron_bracket", [[(sx * 0.10 + dx, y, z) for y, z in prof] for dx in (-0.007, 0.007)], "cast", smooth_angle=30))
    # Sides: a framed field with a compass rose.
    for sx in (-1, 1):
        turn = sx * math.pi / 2
        fr = plate("stove_side_frame", [arched(-0.140, 0.140, 0.235, 0.820, 0.050), arched(-0.122, 0.122, 0.253, 0.802, 0.044)], 0.007, (sx * 0.2198, CY, 0), "cast", bevel=0.0025)
        fr.rotation_euler = (0, 0, turn)
        add(fr)
        fr = plate("stove_side_field", [arched(-0.108, 0.108, 0.267, 0.788, 0.038)], 0.004, (sx * 0.2198, CY, 0), "cast", bevel=0.003)
        fr.rotation_euler = (0, 0, turn)
        add(fr)
        rose = torus("stove_rose_ring", 0.074, 0.0042, (sx * 0.2238, CY, 0.555), (0, math.pi / 2, 0), "cast", segments=28, sides=5)
        add(rose)
        add(star("stove_rose", 0.068, (sx * 0.2239, CY, 0.555), turn))
    return out


def fire_door():
    out = []
    add = lambda o: (out.append(o), o)[1]
    y0 = FRONT
    add(plate("stove_door_frame", [arched(-0.172, 0.172, 0.326, 0.772, 0.070, 16), arched(-0.146, 0.146, 0.350, 0.748, 0.059, 16)], 0.010, (0, y0, 0), "cast", bevel=0.0035, segments=2))
    # Door leaf: two arched mica windows over an open grate.
    windows = [arched(x - 0.047, x + 0.047, 0.478, 0.688 if x else 0, 0.047, 12) for x in (-0.060, 0.060)]
    grate = [(-0.107, 0.376), (0.107, 0.376), (0.107, 0.450), (-0.107, 0.450)]
    leaf_y = y0 - 0.002
    add(plate("stove_door", [arched(-0.142, 0.142, 0.354, 0.744, 0.057, 16)] + windows + [grate], 0.018, (0, leaf_y, 0), "cast", bevel=0.004, segments=2))
    for x in (-0.060, 0.060):
        add(plate("stove_window_bead", [arched(x - 0.054, x + 0.054, 0.471, 0.695, 0.054, 12), arched(x - 0.046, x + 0.046, 0.479, 0.687, 0.046, 12)], 0.004, (0, leaf_y - 0.018, 0), "cast", bevel=0.0018))
        pane = from_data("stove_mica", *pane_mesh(x, leaf_y - 0.005), "ember", smooth_angle=0)
        # Hottest at the coals, sooty towards the top and the corners.
        add(paint(pane, lambda p, n, x=x: [c * k for c, k in zip((1, 1 - 1.4 * (p.z - 0.47), 1 - 2 * (p.z - 0.47)), [1.0 - 2.1 * max(0, p.z - 0.50) - 5.0 * max(0, abs(p.x - x) - 0.025)] * 3)]))
        for z in (0.548, 0.618):
            add(rod("stove_bar", (x - 0.049, leaf_y - 0.012, z), (x + 0.049, leaf_y - 0.012, z), 0.0033, "cast", segments=6, bevel=0))
        for dx in (-0.016, 0.016):
            add(rod("stove_bar", (x + dx, leaf_y - 0.012, 0.474), (x + dx, leaf_y - 0.012, 0.688 - 0.004), 0.0033, "cast", segments=6, bevel=0))
    for z in (0.391, 0.4065, 0.422, 0.4375):
        add(rod("stove_grate_bar", (-0.110, leaf_y - 0.010, z), (0.110, leaf_y - 0.010, z), 0.0042, "cast", segments=8, bevel=0))
    # The fire: glowing coals between dead ones.
    rnd = random.Random(4)
    hot, dead = bmesh.new(), bmesh.new()
    for i in range(34):
        x, row = -0.108 + 0.216 * (i % 12) / 11 + rnd.uniform(-0.006, 0.006), i // 12
        c = Vector((x, FRONT + 0.026 + 0.026 * row + rnd.uniform(-0.004, 0.006), 0.352 + 0.030 * row + rnd.uniform(0, 0.022)))
        chunk(hot if rnd.random() < 0.62 else dead, c, rnd.uniform(0.013, 0.020), rnd)
    add(from_bmesh("stove_coals_hot", hot, "ember", smooth_angle=0))
    add(from_bmesh("stove_coals_dead", dead, "cast", (0.5, 0.5, 0.5), smooth_angle=0))
    # Hinges left, sprung brass handle right.
    for z in (0.430, 0.660):
        add(cyl("stove_hinge", 0.0085, 0.052, (-0.151, y0 - 0.017, z - 0.026), mat="cast", segments=12, bevel=0.002))
        for e in (0, 1):
            add(sphere("stove_hinge_ball", 0.0075, (-0.151, y0 - 0.017, z - 0.027 + 0.054 * e), "brass", segments=8))
    add(cyl("stove_latch_boss", 0.015, 0.012, (0.126, leaf_y - 0.017, 0.548), FACE, "cast", segments=16))
    add(rod("stove_latch_arm", (0.126, leaf_y - 0.034, 0.548), (0.166, leaf_y - 0.026, 0.548), 0.0052, "cast", segments=8))
    grip = [(0, 0), (0.005, 0)] + [(0.0068 + 0.0022 * (0.5 - 0.5 * math.cos(math.tau * i / 2)) + 0.0014 * math.sin(math.pi * i / 22), 0.004 + 0.0030 * i) for i in range(23)] + [(0.0055, 0.073), (0.0085, 0.078), (0.0085, 0.083), (0.004, 0.088), (0, 0.089)]
    add(lathe("stove_handle", grip, 12, (0.126, leaf_y - 0.029, 0.548), (math.radians(158), 0, 0), "brass", smooth_angle=60))
    # Ash door with a spinning draught wheel.
    add(plate("stove_ash_door", [rounded(0.250, 0.092, 0.010, 2, 0.262)], 0.010, (0, y0, 0), "cast", bevel=0.0035, segments=2))
    drops = [[(math.cos(a + da) * r, 0.262 + math.sin(a + da) * r) for r, da in ((0.0125, 0), (0.018, 0.17), (0.0255, 0.21), (0.0285, 0.0), (0.0255, -0.21), (0.018, -0.17))] for a in [math.tau * i / 6 + math.pi / 2 for i in range(6)]]
    add(plate("stove_draught", [circle(0.0345, 28, 0, 0.262)] + drops, 0.005, (0, y0 - 0.0115, 0), "brass", (0.80, 0.74, 0.66), bevel=0.0012))
    add(lathe("stove_draught_dark", [(0.032, 0.0), (0, 0.0)], 20, (0, y0 - 0.0110, 0.262), FACE, "black"))
    add(lathe("stove_draught_knob", [(0.008, 0), (0.005, 0.006), (0.0085, 0.011), (0.0085, 0.016), (0.005, 0.019), (0, 0.0195)], 14, (0, y0 - 0.016, 0.262), FACE, "brass", smooth_angle=50))
    for sx in (-1, 1):
        add(sphere("stove_ash_stud", 0.0065, (sx * 0.104, y0 - 0.010, 0.262), "cast", segments=10))
    add(text("stove_name", "POLARIS", 0.040, (0, y0 - 0.0015, 0.812), FACE, "bronze", (1, 0.95, 0.85), depth=0.0022, spacing=1.35))
    return out


def pane_mesh(x, y):
    """Mica pane as a grid, so that the glow can be shaded."""
    verts, faces, cols, rows = [], [], 6, 9
    for j in range(rows + 1):
        t = j / rows
        z = 0.474 + t * 0.218
        half = 0.050 if z < 0.641 else math.sqrt(max(0.0, 0.051 ** 2 - (z - 0.641) ** 2))
        verts += [(x + half * (2 * i / cols - 1), y, z) for i in range(cols + 1)]
    for j in range(rows):
        for i in range(cols):
            a = j * (cols + 1) + i
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    return verts, faces


def top():
    out = []
    add = lambda o: (out.append(o), o)[1]
    def rings(r, steps):
        prof = [(r, 0), (r - 0.0015, 0.0025)]
        for s in steps:
            prof += [(s + 0.0016, 0.0025), (s + 0.0008, 0.0006), (s - 0.0008, 0.0006), (s - 0.0016, 0.0025)]
        return prof + [(0.012, 0.0025), (0, 0.0025)]
    add(lathe("stove_rings", rings(0.104, (0.079, 0.048)), 36, (-0.118, CY - 0.070, TOP), mat="cast", smooth_angle=30))
    add(lathe("stove_rings", rings(0.080, (0.058, 0.032)), 32, (0.128, CY - 0.070, TOP), mat="cast", smooth_angle=30))
    # Rail on three sides, so that a pan stays put.
    x, yf, yb, z = 0.238, CY - 0.208, CY + 0.196, TOP + 0.040
    r = 0.030
    bend = lambda sx: [(sx * (x - r + r * math.sin(a)), yf + r - r * math.cos(a), z) for a in [math.pi / 2 * i / 4 for i in range(5)]]
    path = [(-x, yb, z)] + bend(-1)[::-1] + bend(1) + [(x, yb, z)]
    add(tube("stove_rail", path, 0.0050, sides=10, steps=1))
    post = [(0.0105, -0.002), (0.0105, 0.004), (0.006, 0.008), (0.0045, 0.016), (0.0045, 0.028), (0.0080, 0.034), (0.0080, 0.046), (0.004, 0.050), (0.0055, 0.055), (0, 0.059)]
    for px, py in ((-x, yb), (x, yb), (-x, CY + 0.0), (x, CY + 0.0), (-0.118, yf), (0.118, yf)):
        add(lathe("stove_rail_post", post, 10, (px, py, TOP), smooth_angle=50))
    # Flue, one piece of moulded pipe up to the ceiling.
    p = 0.065
    prof = [(0.094, TOP - 0.001), (0.094, TOP + 0.006), (0.088, TOP + 0.010), (0.078, TOP + 0.014), (0.073, TOP + 0.024), (0.073, TOP + 0.052), (0.070, TOP + 0.056), (p, TOP + 0.057)]
    for c in (1.55, 2.45, 3.35):
        prof += [(p, c), (0.0705, c + 0.003), (0.0705, c + 0.010), (0.0685, c + 0.013), (0.0685, c + 0.050), (0.0705, c + 0.053), (0.0705, c + 0.060), (p, c + 0.063)]
    prof += [(p, 4.170), (0.074, 4.172), (0.078, 4.178), (0.078, 4.190), (0.090, 4.215), (0.108, 4.240), (0.110, 4.25)]
    add(facing(lathe("stove_flue", prof, 28, (*FLUE, 0), mat="cast", smooth_angle=30)))
    add(torus("stove_flue_band", 0.0735, 0.0045, (*FLUE, TOP + 0.038), segments=32, sides=6))
    # Damper key through the pipe.
    dz = 1.300
    add(rod("stove_damper_pin", (FLUE[0] + 0.060, FLUE[1], dz), (FLUE[0] + 0.100, FLUE[1], dz), 0.004, "cast", segments=8))
    add(cyl("stove_damper_boss", 0.013, 0.008, (FLUE[0] + 0.0635, FLUE[1], dz), (0, math.pi / 2, 0), "cast", segments=14))
    add(tube("stove_damper_key", [(FLUE[0] + 0.100, FLUE[1] + dy, dz + h) for dy, h in ((0, 0), (0.018, 0.016), (0.030, 0.0), (0.018, -0.016), (0.0, 0.0), (-0.018, 0.016), (-0.030, 0.0), (-0.018, -0.016), (0, 0))], 0.0032, "brass", sides=6, steps=3))
    return out


def kettle(x, y, z, turn):
    """Sea-green enamel kettle; the spout points along local +X before `turn`."""
    out = []
    add = lambda o: (out.append(o), o)[1]
    green = (0.040, 0.135, 0.118)
    prof = [(0, 0), (0.070, 0), (0.078, 0.002), (0.083, 0.008), (0.0865, 0.020), (0.0870, 0.034), (0.0845, 0.052), (0.078, 0.070), (0.067, 0.086), (0.054, 0.096), (0.0505, 0.098), (0.0505, 0.102), (0.047, 0.103)]
    add(lathe("kettle_body", prof, 36, mat="enamel", col=green, smooth_angle=50))
    add(torus("kettle_rim", 0.0500, 0.0022, (0, 0, 0.1025), mat="black", segments=32, sides=5))
    add(lathe("kettle_lid", [(0.0475, 0.1030), (0.046, 0.1055), (0.036, 0.1105), (0.020, 0.1145), (0.008, 0.1155), (0.006, 0.116)], 36, mat="enamel", col=green, smooth_angle=60))
    add(lathe("kettle_knob", [(0.007, 0.1150), (0.0045, 0.119), (0.0055, 0.123), (0.0105, 0.128), (0.0110, 0.133), (0.0075, 0.138), (0, 0.1395)], 16, mat="black", smooth_angle=60))
    path = [(0.070, 0, 0.026), (0.094, 0, 0.036), (0.112, 0, 0.058), (0.122, 0, 0.083), (0.140, 0, 0.104), (0.152, 0, 0.110)]
    add(tube("kettle_spout", path, 0.020, "enamel", green, sides=14, steps=3, taper=lambda t: 1.15 - 0.95 * t + 0.36 * t * t))
    # Rolled lip and a dark mouth.
    end, aim = Vector(path[-1]), (Vector(path[-1]) - Vector(path[-2])).normalized()
    rot = aim.to_track_quat("Z", "Y").to_euler()
    add(torus("kettle_lip", 0.0112, 0.0020, end, rot, "black", segments=16, sides=6))
    add(lathe("kettle_mouth", [(0.0108, 0), (0, 0)], 14, end + aim * 0.0008, rot, "black"))
    # Wire bail in two ears, with a turned wooden grip.
    for sx in (-1, 1):
        add(sphere("kettle_ear", 0.0085, (sx * 0.064, 0, 0.0905), "enamel", green, segments=10, squash=(1, 0.8, 1)))
    arc = [(0.064, 0, 0.092), (0.074, 0, 0.112), (0.071, 0, 0.142), (0.052, 0, 0.168), (0.030, 0, 0.180), (0.0, 0, 0.183)]
    add(tube("kettle_bail", arc + [(-a, 0, c) for a, _, c in arc[-2::-1]], 0.0024, "steel", (0.55, 0.53, 0.50), sides=7, steps=3))
    add(lathe("kettle_grip", [(0, -0.034), (0.0055, -0.034), (0.0075, -0.030), (0.0090, -0.012), (0.0092, 0.0), (0.0090, 0.012), (0.0075, 0.030), (0.0055, 0.034), (0, 0.034)], 14, (0, 0, 0.1825), (0, math.pi / 2, 0), "walnut", smooth_angle=60))
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z")
    for o in out:
        o.matrix_world = m @ o.matrix_world
    return out


def streaks(ob, sides, tone, rnd):
    """Grain along a tube: every long strip of its faces gets its own shade."""
    shade = [rnd.choice((0.45, 0.68, 0.9, 1.1)) * rnd.uniform(0.9, 1.1) for _ in range(sides)]
    colours = ob.data.color_attributes["Col"].data
    for p in ob.data.polygons:
        for li in p.loop_indices:
            colours[li].color = (*[min(1, c * shade[p.index % sides]) for c in tone], 1)
    return ob


def basket(x, y):
    """Willow basket with driftwood."""
    out = []
    add = lambda o: (out.append(o), o)[1]
    height, n, rows = 0.190, 44, 12
    radius = lambda t: 0.090 + 0.032 * math.sin(t * math.pi / 2) ** 0.9
    sections = []
    for i in range(2 * rows + 1):
        t = i / (2 * rows)
        ring = []
        for k in range(n):
            a = math.tau * k / n
            swell = 0.0028 + 0.0038 * math.sin(11 * a + math.pi * (i // 2)) if i % 2 else -0.0030
            ring.append(((radius(t) + swell) * math.cos(a), (radius(t) + swell) * math.sin(a), 0.001 + t * height))
        sections.append(ring)
    willow = (0.44, 0.35, 0.28)
    weave = loft("basket_weave", sections, "rope", willow, caps=False, smooth_angle=70)
    # Dark between the strands and where a strand dives behind a stake.
    colours = weave.data.color_attributes["Col"].data
    for i, loop in enumerate(weave.data.loops):
        row, k = divmod(loop.vertex_index, n)
        over = 0.5 + 0.5 * math.sin(11 * math.tau * k / n + math.pi * (row // 2))
        shade = random.Random(row).uniform(0.75, 1.2) * (0.50 + 0.65 * over) if row % 2 else 0.22
        colours[i].color = (*[min(1, c * shade) for c in willow], 1)
    add(weave)
    add(facing(lathe("basket_inside", [(radius(1) - 0.006, 0.004 + height), (radius(0.6) - 0.007, 0.6 * height), (0.080, 0.05), (0, 0.05)], 24, mat="rope", col=(0.16, 0.12, 0.09), smooth_angle=60), outwards=False))
    for phase in (0, math.pi):
        rim = [((radius(1) + 0.0055 * math.cos(13 * a + phase)) * math.cos(a), (radius(1) + 0.0055 * math.cos(13 * a + phase)) * math.sin(a), 0.004 + height + 0.0055 * math.sin(13 * a + phase)) for a in [math.tau * k / 78 for k in range(78)]]
        add(tube("basket_rim", rim, 0.0056, "rope", (0.50, 0.40, 0.31), sides=4, closed=True, steps=1))
    for sx in (-1, 1):
        ear = [(sx * (radius(1) + out_by) * math.cos(a), (radius(1) + out_by) * math.sin(a), z) for a, z, out_by in
               ((-0.44, 0.158, -0.008), (-0.38, 0.190, 0.006), (-0.24, 0.232, 0.008), (0.24, 0.232, 0.008), (0.38, 0.190, 0.006), (0.44, 0.158, -0.008))]
        add(tube("basket_ear", ear, 0.0062, "rope", (0.50, 0.40, 0.31), sides=6, steps=3))
    # Split logs in the middle, bent grey sticks around them, all leaning on the rim.
    rnd = random.Random(23)

    def lean(a, length, reach, r):
        b = a + rnd.uniform(1.6, 2.6)
        base = Vector((0.050 * math.cos(b), 0.050 * math.sin(b), 0.030 + rnd.uniform(0, 0.02)))
        rim_at = Vector((math.cos(a), math.sin(a), 0)) * (radius(1) - 0.008 - r) * reach + Vector((0, 0, height))
        return base, (rim_at - base).normalized() * length

    for a, length, r, reach in ((0.4, 0.235, 0.034, 0.75), (1.9, 0.225, 0.036, 0.70), (3.4, 0.250, 0.032, 0.80), (4.7, 0.215, 0.037, 0.78), (5.9, 0.260, 0.026, 0.30)):
        base, d = lean(a, length, reach, r)
        turn, q = rnd.uniform(0, 6), d.to_track_quat("Z", "Y")
        # A wedge: two split faces and a barky back.
        wedge = [(math.cos(turn + w) * k * r, math.sin(turn + w) * k * r) for w, k in ((0, 0.75), (1.75, 0.80), (2.35, 0.95), (3.14, 1.0), (3.93, 0.95), (4.53, 0.80))]
        slant = rnd.uniform(-0.2, 0.2)
        sections = [[base + d * t + q @ Vector((u * k, v * k, u * slant * (t == 1))) for u, v in wedge] for t, k in ((0, 1.0), (0.5, 1.04), (0.985, 0.97), (1, 0.90))]
        add(loft("firewood", sections, "walnut", (1.0, 0.92, 0.80), smooth_angle=35))
    sticks = ((0.05, 0.300, 0.0095), (0.8, 0.345, 0.0085), (1.5, 0.240, 0.012), (2.45, 0.265, 0.010), (3.0, 0.350, 0.0085), (3.9, 0.285, 0.011), (4.3, 0.330, 0.008), (5.3, 0.300, 0.012))
    for i, (a, length, r) in enumerate(sticks):
        base, d = lean(a, length, 1.0, r)
        side = d.cross(Vector((0, 0, 1))).normalized()
        bend = rnd.uniform(-0.014, 0.014)
        pts = [base + d * t + side * (bend * math.sin(t * 5) + rnd.uniform(-0.004, 0.004)) for t in (0, 0.45, 0.62, 0.8, 1)]
        seed, tone = rnd.random() * 9, [c * rnd.uniform(0.85, 1.0) for c in DRIFT[i % 4]]
        add(streaks(tube("driftwood", pts, r, "paper", tone, sides=7, steps=3, taper=lambda t, s=seed: 1.05 - 0.22 * t + 0.16 * math.sin(23 * t + s) ** 3 - (0.45 if t > 0.98 else 0)), 7, tone, rnd))
        if length > 0.32:
            q, e = base + d * 0.68, d.normalized()
            add(tube("driftwood_twig", [q, q + e * 0.026 + side * 0.016, q + e * 0.052 + side * 0.024, q + e * 0.066 + side * 0.040], r * 0.55, "paper", tone, sides=5, steps=2, taper=lambda t: 1.2 - 0.75 * t))
    m = Matrix.Translation((x, y, FLOOR)) @ Matrix.Rotation(0.5, 4, "Z")
    for o in out:
        o.matrix_world = m @ o.matrix_world
    return out


def poker():
    """Hangs from the rail on a brass hook, clear of the hot side."""
    x, y, z = 0.281, CY - 0.055, TOP + 0.002
    hook = [(0.2385, z + 0.0445), (0.250, z + 0.0455), (0.272, z + 0.042), (0.282, z + 0.028), (0.284, z + 0.012), (0.292, z + 0.005), (0.300, z + 0.012)]
    out = [tube("poker_hook", [(px, y, pz) for px, pz in hook], 0.0028, sides=6, steps=2)]
    ring = z - 0.012
    out.append(torus("poker_ring", 0.0165, 0.0032, (x + 0.007, y, ring), (math.pi / 2, 0, 0), "brass", segments=20, sides=6))
    out.append(lathe("poker_grip", [(0, 0), (0.0045, 0), (0.0060, 0.006), (0.0082, 0.030), (0.0070, 0.075), (0.0055, 0.090), (0.0085, 0.094), (0.0085, 0.099), (0.004, 0.104), (0, 0.105)], 12, (x + 0.007, y, ring - 0.0165 - 0.103), mat="brass", smooth_angle=50))
    foot = 0.330
    # Square bar, twisted for a hand's width in the middle.
    sections, zs, head = [], [0.0] + [0.18 + 0.30 * i / 27 for i in range(28)] + [1.0], ring - 0.118
    for t in zs:
        a = math.tau * 1.5 * min(1, max(0, (t - 0.18) / 0.30)) + math.pi / 4
        sections.append([(x + 0.007 + 0.0060 * math.cos(a + math.pi / 2 * k), y + 0.0060 * math.sin(a + math.pi / 2 * k), head + (foot - head) * t) for k in range(4)])
    out.append(facing(loft("poker_bar", sections, "cast", smooth_angle=30)))
    out.append(tube("poker_tip", [(x + 0.007, y, foot + 0.004), (x + 0.007, y, foot - 0.022), (x + 0.007, y - 0.012, foot - 0.040), (x + 0.007, y - 0.032, foot - 0.040)], 0.0052, "cast", sides=7, steps=3, taper=lambda t: 1.0 - 0.7 * t))
    return out


def hearth():
    out = []
    rim = [rounded(0.95, 0.80, 0.006, 1), rounded(0.934, 0.784, 0.004, 1)]
    out.append(plate("hearth_edge", rim, 0.0405, (0, 0, 0), "brass", (0.82, 0.76, 0.68), bevel=0.0018, segments=2, flat=True))
    rnd = random.Random(7)
    w, d = 0.934 / 3, 0.784 / 2
    for i in range(3):
        for j in range(2):
            k = rnd.uniform(0.70, 0.98)
            tone = (SLATE[0] * k * rnd.uniform(0.92, 1.08), SLATE[1] * k, SLATE[2] * k * rnd.uniform(0.92, 1.08))
            out.append(box("hearth_slate", (w - 0.003, d - 0.003, 0.030), ((i - 1) * w, (j - 0.5) * d, 0.0245), (0, 0, 0), "iron", tone, bevel=0.0022, segments=1))
    out.append(box("hearth_bed", (0.93, 0.78, 0.030), (0, 0, 0.0155), mat="black", bevel=0))
    return out


def build():
    obs = hearth() + body() + fire_door() + top() + kettle(-0.118, CY - 0.070, TOP + 0.0028, math.radians(200)) + basket(0.322, -0.232) + poker()
    bpy.context.view_layer.update()
    return obs
