"""The descent control: a cast-iron pedestal after a ship's engine-order telegraph, with a tilted brass
instrument head (depth dial) and a lectern below it that carries THE button.

Also holds the small hardware (slotted screws, hex bolts, knurls, mouldings) shared with switch.py and telescope.py."""
import math

import bmesh
import bpy
import lib
from lib import apply, from_bmesh, from_data, join, loft, uv_box
from mathutils import Matrix, Vector

TAU = math.tau
OLD_BRASS = (0.74, 0.70, 0.64)      # less handled than the rest


# ---------------------------------------------------------------- hardware

def frame(origin, tilt):
    """Local frame at `origin`, turned about X by `tilt` degrees: local Z looks up and towards the viewer."""
    return Matrix.Translation(Vector(origin)) @ Matrix.Rotation(math.radians(tilt), 4, "X")


def seat(m, *obs):
    bpy.context.view_layer.update()
    for ob in obs:
        ob.matrix_world = m @ ob.matrix_world
    return list(obs)


def curve(points, steps=4):
    """Smooth profile through 2D points (Catmull-Rom)."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for s in range(steps):
            t = s / steps
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)))
    return out + [tuple(p[-2])]


def lathe(name, profile, *args, **kwargs):
    """lib.lathe without the zero-width rings that curve() leaves where it meets its neighbours."""
    clean = [q for i, q in enumerate(profile) if i == 0 or math.dist(q, profile[i - 1]) > 1e-6]
    return lib.lathe(name, clean, *args, **kwargs)


def flip(ob):
    """Turn a shell inside out: Blender's guess of "outside" is wrong for some open shells."""
    ob.data.flip_normals()
    return ob


def screws(name, r, spots, h=None, mat="brass", col=(0.92, 0.88, 0.82), arc=6):
    """Slotted screw heads, all in one object. spots: (x, y, z, angle of the slot)."""
    h = h or r * 0.45
    s = r * 0.17
    bm = bmesh.new()
    floors = []
    for x, y, z, turn in spots:
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z")
        for flip in (0, math.pi):
            half = m @ Matrix.Rotation(flip, 4, "Z")
            rings = []
            for rr, zz in ((r, -h * 0.2), (r, h * 0.5), (r * 0.82, h * 0.88), (r * 0.5, h)):
                a0 = math.asin(s / rr)
                rings.append([bm.verts.new(half @ Vector((rr * math.cos(a), rr * math.sin(a), zz)))
                              for a in (a0 + (math.pi - 2 * a0) * i / arc for i in range(arc + 1))])
            for a, b in zip(rings, rings[1:]):
                for i in range(arc + 1):
                    j = (i + 1) % (arc + 1)
                    bm.faces.new((a[i], a[j], b[j], b[i]))
            bm.faces.new(rings[-1])
        lo = [bm.verts.new(m @ Vector((a * r * 0.95, b * s, -h * 0.2))) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        hi = [bm.verts.new(m @ Vector((a * r * 0.95, b * s, h * 0.25))) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        floors += [bm.faces.new((lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i])) for i in range(4)] + [bm.faces.new(hi)]
    bm.faces.index_update()
    dark = [f.index for f in floors]
    ob = from_bmesh(name, bm, mat, col, 30)
    layer = ob.data.color_attributes["Col"]
    for i in dark:
        for li in ob.data.polygons[i].loop_indices:
            layer.data[li].color = (0.05, 0.045, 0.04, 1)
    return ob


def bolts(name, r, h, spots, mat="brass", col=(0.92, 0.88, 0.82), washer=True):
    """Chamfered hexagon bolt heads on washers, in one object. spots: (matrix or (x, y, z), turn)."""
    parts = []
    for where, turn in spots:
        m = where if isinstance(where, Matrix) else Matrix.Translation(where)
        z = 0
        if washer:
            z = h * 0.22
            parts += seat(m, lathe("w", [(r * 1.35, -0.001), (r * 1.35, z * 0.6), (r * 1.25, z), (r * 0.8, z)], 16, mat=mat, col=col))
        parts += seat(m @ Matrix.Rotation(turn, 4, "Z"), lathe("h", [*([] if washer else [(r * 0.6, z)]), (r, z), (r, z + h * 0.78), (r * 0.84, z + h), (0, z + h * 1.03)], 6, mat=mat, col=col, smooth_angle=20))
    ob = join([apply(p, location=True) for p in parts], name)
    return uv_box(ob)


def ribbed(name, rows, count, shape, mat="brass", col=(1, 1, 1), smooth_angle=30):
    """Lathe whose radius dips `count` times around: flutes, knurls. rows: (r, z, depth); shape: (u, 0..1) within one rib."""
    rings = []
    for r, z, depth in rows:
        rings.append([((r - depth * d) * math.cos(a), (r - depth * d) * math.sin(a), z)
                      for k in range(count) for a, d in ((TAU * (k + u) / count, d) for u, d in shape)])
    ob = loft(name, rings, mat, col, caps=False, smooth_angle=smooth_angle)
    # Wrap the texture around: a box projection would change direction inside every flute.
    layer, verts = ob.data.uv_layers["UVMap"], ob.data.vertices
    tile = lib.PALETTE[mat]["tile"]
    for face in ob.data.polygons:
        mid = math.atan2(face.center.y, face.center.x)
        for li in face.loop_indices:
            co = verts[ob.data.loops[li].vertex_index].co
            a = mid + math.remainder(math.atan2(co.y, co.x) - mid, TAU)
            layer.data[li].uv = (co.z / tile, a * rows[0][0] / tile)
    return ob


def rrect(w, h, r, n=5):
    """Rounded rectangle, counter-clockwise, 4 * (n + 1) points."""
    r = min(r, w / 2, h / 2)
    pts = []
    for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for k in range(n + 1):
            a = (i + k / n) * math.pi / 2
            pts.append((sx * (w / 2 - r) + r * math.cos(a), sy * (h / 2 - r) + r * math.sin(a)))
    return pts


def moulding(name, w, h, r, profile, mat="brass", col=(1, 1, 1), n=5, caps=False, smooth_angle=35):
    """Run a profile [(offset outwards, z), ...] around a rounded rectangle."""
    rings = [[(x, y, z) for x, y in rrect(w + 2 * o, h + 2 * o, max(r + o, 0.0004), n)] for o, z in profile]
    return loft(name, rings, mat, col, caps=caps, smooth_angle=smooth_angle)


def label(name, w, h, t, mat, col=(1, 1, 1), r=0.003, bevel=0.0008):
    """A thin plate on z = 0 with rounded corners, UV 0..1 over its outline (u right, v up)."""
    ob = moulding(name, w, h, r, [(0, 0), (0, t - bevel), (-bevel, t)], mat, col, 4, caps=True)
    layer = ob.data.uv_layers["UVMap"]
    for loop in ob.data.loops:
        co = ob.data.vertices[loop.vertex_index].co
        layer.data[loop.index].uv = (co.x / w + 0.5, co.y / h + 0.5)
    return ob


# ---------------------------------------------------------------- the console

HEAD = frame((0, 0, 1.072), 70)             # dial plane: tilted back 20 degrees
DESK = frame((0, -0.2565, 0.8254), 35)
BUTTON_Y = 0.037                            # button centre and plate centre, up the slope of the desk
PLATE_Y = -0.0765
DRUM_R = 0.204
STRAP_R = 0.2115


def pedestal():
    obs = [
        lathe("console_plinth", [(0.224, 0), (0.230, 0.005), (0.230, 0.019), (0.2285, 0.0245), (0.224, 0.0275), (0.216, 0.0285), (0.172, 0.0285)], 72, mat="iron"),
        lathe("console_base_ring", curve([(0.177, 0.028), (0.1815, 0.034), (0.178, 0.0415), (0.170, 0.0445), (0.162, 0.0435)], 2), 64),
        lathe("console_bell", curve([(0.166, 0.042), (0.163, 0.050), (0.150, 0.0575), (0.128, 0.069), (0.109, 0.090), (0.098, 0.120), (0.092, 0.158)], 3), 56, mat="iron"),
        bolts("console_base_bolts", 0.0122, 0.0105, [((0.201 * math.cos(a), 0.201 * math.sin(a), 0.0285), 1.7 * k) for k in range(8) for a in (TAU * (k + 0.5) / 8,)]),
        lathe("console_lower_collar", [(0.088, 0.153), (0.097, 0.153), (0.0985, 0.155), (0.0985, 0.161), (0.097, 0.163), (0.0915, 0.164), *curve([(0.0915, 0.164), (0.096, 0.170), (0.0955, 0.178), (0.0885, 0.183)], 3), (0.0865, 0.184), (0.0865, 0.190), (0.0855, 0.1915), (0.074, 0.192)], 56),
    ]
    # Column: 16 flutes that run out in round ends, slight entasis.
    z0, z1 = 0.188, 0.535
    flute = [(0.09, 0), (0.15, 0.42), (0.27, 0.80), (0.42, 0.98), (0.58, 0.98), (0.73, 0.80), (0.85, 0.42), (0.91, 0)]
    rows = []
    for z in [z0, z0 + 0.014, *(z0 + 0.014 + d for d in (0.002, 0.005, 0.009, 0.014)), 0.30, 0.40, *(z1 - 0.014 - d for d in (0.014, 0.009, 0.005, 0.002)), z1 - 0.014, z1]:
        t = (z - z0) / (z1 - z0)
        end = min(1, max(0, min(z - z0, z1 - z) - 0.014) / 0.014)
        rows.append((0.080 - 0.020 * t + 0.0025 * math.sin(math.pi * t), z, 0.0075 * (1 - 0.2 * t) * math.sqrt(1 - (1 - end) ** 2)))
    obs.append(ribbed("console_column", rows, 16, flute, "iron"))
    obs.append(lathe("console_upper_collar", [(0.052, 0.531), (0.0635, 0.531), (0.0645, 0.532), (0.0645, 0.537), (0.063, 0.5385), *curve([(0.063, 0.5385), (0.0685, 0.545), (0.0675, 0.554), (0.060, 0.558)], 3), (0.058, 0.559), (0.058, 0.565), (0.0565, 0.567), (0.046, 0.567)], 48))
    return obs


def strap_z(x, y):
    """Height of the saddle strap's underside above the floor at (x, y)."""
    v = -math.sqrt(STRAP_R ** 2 - x * x)
    s, c = math.sin(math.radians(20)), math.cos(math.radians(20))
    t = (HEAD.translation.y + s * v - y) / c
    return HEAD.translation.z + s * t + c * v


def castings():
    """Neck with the saddle that holds the drum, and the bracket that swells into the desk."""
    n = 48
    rings = [[(0.048 * math.cos(TAU * i / n), 0.048 * math.sin(TAU * i / n), 0.56) for i in range(n)]]
    for k in range(8):
        a = math.pi / 2 * k / 7
        ring = []
        for i in range(n):
            c, s = math.cos(TAU * i / n), math.sin(TAU * i / n)
            x, y = (0.048 + 0.042 * (1 - math.cos(a))) * c, (0.048 + 0.002 * (1 - math.cos(a))) * s
            ring.append((x, y, 0.775 + (strap_z(x, y) + 0.001 - 0.775) * math.sin(a)))
        rings.append(ring)
    neck = flip(loft("console_neck", rings, "iron", caps=False))

    corner = 11
    count = 4 * (corner + 1)
    w, h = 0.300, 0.260
    top = rrect(w, h, 0.030, corner)
    round_ = [(0.046 * math.cos(math.atan2(y, x)), 0.046 * math.sin(math.atan2(y, x))) for x, y in rrect(1, 1, 0.45, corner)]
    back = DESK @ Vector((0, 0, -0.040))
    normal = DESK.to_3x3() @ Vector((0, 0, 1))
    p = [Vector((0, 0, 0.575)), Vector((0, 0, 0.690)), back - normal * 0.085, back]
    sections = []
    steps = 14
    for k in range(steps + 1):
        t = k / steps
        pos = p[0] * (1 - t) ** 3 + p[1] * 3 * t * (1 - t) ** 2 + p[2] * 3 * t * t * (1 - t) + p[3] * t ** 3
        turn = Matrix.Rotation(math.radians(35) * (3 * t * t - 2 * t ** 3), 3, "X")
        grow = 0.12 * t + 0.88 * t ** 2.6
        sections.append([pos + turn @ Vector((a[0] + (b[0] * 0.985 - a[0]) * grow, a[1] + (b[1] * 0.985 - a[1]) * grow, 0)) for a, b in zip(round_, top)])
    for inset, z in ((0.0, -0.036), (0.0, -0.006), (-0.004, 0.0)):
        sections.append([DESK @ Vector((x, y, z)) for x, y in rrect(w + 2 * inset, h + 2 * inset, 0.030 + inset, corner)])
    assert len(sections[0]) == count
    bracket = loft("console_bracket", sections, "iron", smooth_angle=40)
    for ob in (neck, bracket):
        uv_box(ob, tile=0.16)      # finer grain than the room's big castings: seen from 50 cm
    return [neck, bracket]


def desk():
    rim = moulding("console_desk_rim", 0.300, 0.260, 0.030, [(-0.0135, -0.001), (-0.0135, 0.0035), (-0.0115, 0.0048), (-0.0100, 0.0050), (-0.0085, 0.0075), (-0.0045, 0.0100), (0.0000, 0.0095), (0.0032, 0.0062), (0.0040, 0.0020), (0.0040, -0.0110), (0.0030, -0.0125), (-0.001, -0.0130)], n=8)
    plate = label("dyn_plate", 0.20, 0.055, 0.0028, "brass", (0.95, 0.93, 0.90), r=0.004)
    plate.location = (0, PLATE_Y, 0.0002)
    plate_screws = screws("console_plate_screws", 0.0034, [(sx * 0.0935, PLATE_Y + sy * 0.0210, 0.003, 0.5 + sx + 2.3 * sy) for sx in (-1, 1) for sy in (-1, 1)])

    y = BUTTON_Y
    collar = lathe("console_collar", [(0.0800, -0.001), (0.0800, 0.0030), (0.0785, 0.0048), (0.0765, 0.0055), (0.0640, 0.0055)], 72, (0, y, 0))
    knurl = ribbed("console_knurl", [(0.0650, 0.0050, 0), (0.0650, 0.0062, 0), (0.0668, 0.0074, 0.0013), (0.0668, 0.0136, 0.0013), (0.0650, 0.0148, 0), (0.0575, 0.0152, 0)], 96, [(0, 0), (0.5, 1)], smooth_angle=25)
    guard = lathe("console_guard", [(0.0590, 0.0145), (0.0590, 0.0172), (0.0580, 0.0190), (0.0560, 0.0198), (0.0538, 0.0195), (0.0522, 0.0182), (0.0516, 0.0160), (0.0516, 0.0052), (0.0325, 0.0052), (0.0325, 0.0002)], 72, col=OLD_BRASS)
    for ob in (knurl, guard):
        ob.location = (0, y, 0)
    collar_screws = screws("console_collar_screws", 0.0033, [(0.0728 * math.cos(a), y + 0.0728 * math.sin(a), 0.0055, a * 1.9 + 0.4) for a in (TAU * (k + 0.5) / 6 for k in range(6))], h=0.0012)

    dome = [(0.0475 * math.cos(a), 0.0170 + 0.0190 * math.sin(a)) for a in (math.pi / 2 * i / 14 for i in range(1, 14))]
    button = lathe("dyn_button", [(0, 0), (0.0305, 0), (0.0305, 0.0112), (0.0415, 0.0116), (0.0455, 0.0126), (0.0472, 0.0146), (0.0475, 0.0170), *dome, (0, 0.0360)], 72, (0, y, 0.0054), mat="red", smooth_angle=50)
    return seat(DESK, rim, plate, plate_screws, collar, knurl, guard, collar_screws, button)


def needle():
    """Black lance hand with a raised spine, a hub and a round counterweight."""
    z = 0.0052
    spine = [(-0.052, 0.0018), (-0.010, 0.0034), (0.012, 0.0042), (0.104, 0.0017), (0.109, 0.0020), (0.118, 0.0064), (0.125, 0.0058), (0.165, 0.0003)]
    sections = [[(-w, y, z), (-w, y, z + 0.0006), (0, y, z + 0.0006 + min(0.0016, w * 0.6)), (w, y, z + 0.0006), (w, y, z)] for y, w in spine]
    hand = loft("dyn_needle", sections, "black", smooth_angle=15)
    hub = lathe("hub", [(0.0130, z - 0.0006), (0.0130, z + 0.0014), (0.0120, z + 0.0026), (0.0085, z + 0.0032), (0, z + 0.0034)], 32, mat="black")
    weight = lathe("weight", [(0.0100, z - 0.0004), (0.0100, z + 0.0014), (0.0092, z + 0.0024), (0.0060, z + 0.0032), (0, z + 0.0035)], 28, (0, -0.052, 0), mat="black")
    return uv_box(join([hand, apply(hub, location=True), apply(weight, location=True)], "dyn_needle"))


def head():
    n, r = 96, 0.1905
    dial = from_data("dyn_dial", [(r * math.cos(TAU * i / n), r * math.sin(TAU * i / n), 0) for i in range(n)], [list(range(n))], "enamel")
    layer = dial.data.uv_layers["UVMap"]
    for loop in dial.data.loops:
        co = dial.data.vertices[loop.vertex_index].co
        layer.data[loop.index].uv = (co.x / (2 * r) + 0.5, co.y / (2 * r) + 0.5)

    bezel = lathe("console_bezel", [(0.1898, -0.002), (0.1898, 0.0110), (0.1922, 0.0118), (0.1922, 0.0165), (0.1932, 0.0180), *curve([(0.1932, 0.0180), (0.1945, 0.0225), (0.1975, 0.0258), (0.1990, 0.0262)], 2), (0.1995, 0.0252), (0.2110, 0.0252), (0.2115, 0.0258), *curve([(0.2115, 0.0258), (0.2170, 0.0245), (0.2210, 0.0195), (0.2222, 0.0125)], 3), (0.2222, -0.0080), (0.2212, -0.0100), (0.2150, -0.0110), (0.2140, -0.0120), (0.2140, -0.0170), (0.2125, -0.0190), (DRUM_R - 0.001, -0.0195)], 96)
    bezel_screws = screws("console_bezel_screws", 0.0052, [(0.2053 * math.cos(a), 0.2053 * math.sin(a), 0.0252, a * 2.7 + 0.3) for a in (TAU * (k + 0.5) / 12 for k in range(12))])
    glass = lathe("console_glass", [(0, 0.0128), (0.1920, 0.0128), (0.1920, 0.0145), *[(0.1915 * math.cos(a), 0.0145 + 0.0028 * math.sin(a)) for a in (math.pi / 2 * i / 5 for i in range(1, 5))], (0, 0.0173)], 64, mat="glass", col=(0.35, 0.40, 0.42), smooth_angle=60)   # dark, or it veils the dial
    pin = lathe("console_pin", [(0.0048, 0.0080), (0.0048, 0.0098), (0.0036, 0.0110), (0, 0.0114)], 20)

    drum = lathe("console_drum", [(DRUM_R, -0.018), (DRUM_R, -0.131), *curve([(DRUM_R, -0.131), (0.2085, -0.1335), (0.2085, -0.1385), (DRUM_R, -0.141)], 2), (DRUM_R, -0.149)], 80, col=OLD_BRASS)
    back = lathe("console_back", [(DRUM_R - 0.001, -0.149), (0.2125, -0.149), (0.2140, -0.1505), (0.2140, -0.1565), (0.2125, -0.158), (0.1850, -0.158), *curve([(0.1850, -0.158), (0.1780, -0.1655), (0.1400, -0.1795), (0.0750, -0.1890), (0.0300, -0.1905)], 2), (0.0300, -0.195), (0.0285, -0.1965), (0, -0.1965)], 72, col=OLD_BRASS)
    turn_over = Matrix.Translation((0, 0, -0.158)) @ Matrix.Rotation(math.pi, 4, "X")
    back_screws = screws("console_back_screws", 0.0042, [(0.199 * math.cos(a), 0.199 * math.sin(a), 0, a * 3.1) for a in (TAU * (k + 0.5) / 10 for k in range(10))])
    seat(turn_over, back_screws)

    obs = [dial, needle(), bezel, bezel_screws, glass, pin, drum, back, back_screws]
    # Saddle strap under the drum, bolted at its corners.
    span = math.radians(37)
    sections = []
    for i in range(21):
        a = -math.pi / 2 + span * (i / 10 - 1)
        sections.append([(q * math.cos(a), q * math.sin(a), z) for q, z in ((0.2030, -0.0260), (0.2100, -0.0260), (STRAP_R, -0.0275), (STRAP_R, -0.1265), (0.2100, -0.1280), (0.2030, -0.1280))])
    obs.append(loft("console_strap", sections, "iron", smooth_angle=30))
    spots = []
    for a in (-1, 1):
        for z in (-0.043, -0.111):
            spots.append((Matrix.Rotation(-math.pi / 2 + a * math.radians(31.5), 4, "Z") @ Matrix.Translation((STRAP_R, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, "Y"), a + z * 40))
    obs.append(bolts("console_strap_bolts", 0.0068, 0.006, spots))
    # Shaft caps on both sides, as on a telegraph head.
    for sx in (-1, 1):
        m = Matrix.Translation((sx * (DRUM_R - 0.004), 0, -0.078)) @ Matrix.Rotation(sx * math.pi / 2, 4, "Y")
        obs += seat(m, lathe("console_boss", [(0.036, 0), (0.036, 0.0065), (0.0345, 0.0080), (0.0255, 0.0085), *curve([(0.0255, 0.0085), (0.0245, 0.0150), (0.0200, 0.0190), (0.0125, 0.0205)], 2), (0.0125, 0.0215), (0, 0.0215)], 36))
        obs += seat(m, bolts("console_boss_nut", 0.0095, 0.0085, [((0, 0, 0.0205), 0.3 * sx)], washer=False))
    # Vent of the little lamp that lights the dial from behind.
    vent = Matrix.Translation((0, DRUM_R - 0.003, -0.082)) @ Matrix.Rotation(-math.pi / 2, 4, "X")
    obs += seat(vent, lathe("console_vent", [(0.031, 0), (0.031, 0.0050), (0.0295, 0.0065), (0.0190, 0.0075), (0.0180, 0.0085), (0.0180, 0.0230), (0.0140, 0.0235)], 32),
                lathe("console_vent_cap", [(0.0140, 0.0200), (0.0140, 0.0265), (0.0255, 0.0262), (0.0270, 0.0270), (0.0268, 0.0285), *curve([(0.0268, 0.0285), (0.0225, 0.0325), (0.0120, 0.0365), (0.0055, 0.0375)], 2), (0.0055, 0.0400), (0.0035, 0.0425), (0, 0.0430)], 32))
    return seat(HEAD, *obs)


def build():
    return pedestal() + castings() + desk() + head()
