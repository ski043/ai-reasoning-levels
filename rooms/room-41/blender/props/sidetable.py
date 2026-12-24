"""Tripod side table: tea going cold, reading glasses on a book, a small storm lantern."""
import math

from mathutils import Matrix, Vector

import lib
from lib import box, cyl, lathe, loft, place, rod, sphere, text, torus, tube

TOP = 0.5565                              # the dished surface; the rim stands 3.5 mm proud
DARK = (0.80, 0.74, 0.70)
AGED = (0.86, 0.78, 0.66)
NAVY = (0.030, 0.055, 0.120)
GREEN = (0.17, 0.46, 0.50)                # turns the brown hide into bottle green


def moved(obs, loc, rot_z=0.0):
    lib.bpy.context.view_layer.update()
    return place(obs, loc, rot_z)


def facing(ob, way):
    """An open shell has no inside, so say which way it looks: way(centre of a face) -> direction."""
    if sum(p.normal.dot(Vector(way(p.center))) * p.area for p in ob.data.polygons) < 0:
        ob.data.flip_normals()
    return ob


def outward(c):
    return c.x, c.y, 0


def inward(c):
    return -c.x, -c.y, 0


def upward(c):
    return 0, 0, 1


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- table

def table(add):
    add(lathe("st_top", [(0.030, 0.5370), (0.188, 0.5370), (0.204, 0.5415), (0.2115, 0.5450), (0.2190, 0.5463), (0.2245, 0.5510),
                         (0.2250, 0.5560), (0.2220, 0.5595), (0.2170, 0.5600), (0.2125, 0.5572), (0.2085, TOP), (0, TOP)], 64, mat="walnut", smooth_angle=30))
    for s in (-1, 1):
        add(box("st_bearer", (0.300, 0.026, 0.016), (0, s * 0.034, 0.529), col=DARK, bevel=0.004, segments=1, grain=0))
    add(box("st_block", (0.094, 0.094, 0.014), (0, 0, 0.5145), col=DARK, bevel=0.003, segments=1))
    column = [(0.0, 0.128), (0.013, 0.128), (0.019, 0.133), (0.014, 0.140), (0.0285, 0.145), (0.0285, 0.207), (0.0205, 0.2160),
              (0.0270, 0.2215), (0.0280, 0.2260), (0.0205, 0.2320), (0.0172, 0.2370), (0.0225, 0.2600), (0.0300, 0.2920), (0.0312, 0.3140), (0.0275, 0.3380),
              (0.0190, 0.3630), (0.0158, 0.3785), (0.0216, 0.3820), (0.0216, 0.3890), (0.0152, 0.3925), (0.0142, 0.4150),
              (0.0172, 0.4720), (0.0205, 0.4860), (0.0252, 0.4900), (0.0252, 0.4980), (0.0330, 0.5050), (0.0335, 0.5085)]
    add(facing(lathe("st_column", column, 22, mat="walnut", col=(0.92, 0.86, 0.82), smooth_angle=42), outward))
    add(torus("st_collar", 0.0288, 0.0019, (0, 0, 0.2090), col=AGED, segments=24, sides=5))
    for k in range(3):
        leg(add, -math.pi / 2 + math.radians(18) + k * math.tau / 3)


def leg(add, angle):
    """Cabriole leg: out of the column, over the knee, down to a pad foot in a brass cup."""
    # distance from the column axis, height, half width, half depth
    stations = [(0.022, 0.176, 0.0115, 0.026), (0.043, 0.182, 0.0125, 0.0245), (0.062, 0.180, 0.0135, 0.0205), (0.084, 0.167, 0.0135, 0.0165), (0.104, 0.143, 0.0122, 0.0138), (0.120, 0.114, 0.0108, 0.0118),
                (0.134, 0.085, 0.0095, 0.0100), (0.149, 0.058, 0.0086, 0.0088), (0.167, 0.036, 0.0084, 0.0080), (0.186, 0.0215, 0.0100, 0.0072), (0.200, 0.0150, 0.0120, 0.0060)]
    sections = []
    for i, (r, z, w, h) in enumerate(stations):
        a, b = stations[max(0, i - 1)], stations[min(len(stations) - 1, i + 1)]
        t = Vector((b[0] - a[0], 0, b[1] - a[1])).normalized()
        n = Vector((-t.z, 0, t.x))
        ring = []
        for k in range(10):
            q = math.tau * (k + 0.5) / 10
            c, s = math.cos(q), math.sin(q)
            ridge = 1 + 0.10 * max(0, s) ** 3                                        # soft spine along the top of the leg
            ring.append(Vector((r, 0, z)) + Vector((0, 1, 0)) * w * math.copysign(abs(c) ** 0.8, c) + n * h * ridge * math.copysign(abs(s) ** 0.8, s))
        sections.append(ring)
    turn = Matrix.Rotation(angle, 3, "Z")
    add(loft("st_leg", [[turn @ p for p in ring] for ring in sections], "walnut", DARK, smooth_angle=60))
    foot = turn @ Vector((0.200, 0, 0))
    add(lathe("st_pad", [(0.0190, 0.0075), (0.0215, 0.0090), (0.0220, 0.0125), (0.0185, 0.0165), (0, 0.0210)], 16, foot, mat="walnut", col=DARK, smooth_angle=50))
    add(lathe("st_cup", [(0.0180, 0), (0.0208, 0.0025), (0.0212, 0.0085), (0.0190, 0.0090)], 16, foot, mat="brass", col=AGED, smooth_angle=50))


# ---------------------------------------------------------------- tea

def tea(add):
    obs = []
    put = lambda o: (obs.append(o), o)[1]
    put(lathe("st_saucer", [(0.0250, 0.0), (0.0275, 0.0), (0.0290, 0.0024), (0.0430, 0.0060), (0.0575, 0.0128)], 36, mat="enamel", smooth_angle=50))
    put(facing(lathe("st_saucer_top", [(0.0565, 0.0137), (0.0430, 0.0080), (0.0300, 0.0044), (0.0250, 0.0042), (0, 0.0042)], 36, mat="enamel", smooth_angle=50), upward))
    put(torus("st_saucer_rim", 0.0572, 0.0010, (0, 0, 0.0132), mat="enamel", col=NAVY, segments=36, sides=5))
    z = 0.0042
    wall = [(0.0238, 0.0), (0.0245, 0.0028), (0.0285, 0.0060), (0.0340, 0.0118), (0.0372, 0.0205), (0.0388, 0.0340), (0.0402, 0.0500)]
    put(facing(lathe("st_cup_wall", [(r, z + h) for r, h in wall], 36, mat="enamel", smooth_angle=60), outward))
    inner = [(0.0392, 0.0500), (0.0382, 0.0420), (0.0372, 0.0345)]
    put(facing(lathe("st_cup_inside", [(r, z + h) for r, h in inner], 36, mat="enamel", col=(0.94, 0.90, 0.82), smooth_angle=60), inward))
    rim = put(torus("st_cup_rim", 0.0397, 0.0011, (0, 0, z + 0.0502), mat="enamel", col=NAVY, segments=36, sides=5))
    chip(rim, math.radians(-62), 0.16)
    # The meniscus climbs the wall a little.
    put(facing(lathe("st_tea", [(0.0375, z + 0.0369), (0.0362, z + 0.0359), (0, z + 0.0358)], 36, mat="enamel", col=(0.105, 0.030, 0.007), smooth_angle=60), upward))
    ear = [(0.0372, 0.0405), (0.0470, 0.0440), (0.0585, 0.0415), (0.0625, 0.0315), (0.0575, 0.0205), (0.0465, 0.0135), (0.0345, 0.0125)]
    handle = tube("st_cup_handle", [(x, 0, h) for x, h in ear], 0.0040, "enamel", sides=8, steps=3, taper=lambda t: 1.0 - 0.18 * math.sin(math.pi * t))
    handle.data.transform(Matrix.Diagonal((1, 1.55, 1, 1)))
    lib.shade(handle, 50)
    handle.location, handle.rotation_euler = (0, 0, z), (0, 0, math.radians(-28))
    put(handle)
    spoon(put)
    moved(obs, (-0.085, -0.082, TOP))
    for o in obs:
        add(o)


def chip(ob, angle, width):
    """Knocked-off enamel: a few faces show the dark iron underneath."""
    layer = ob.data.color_attributes["Col"]
    for p in ob.data.polygons:
        if abs(math.atan2(p.center.y, p.center.x) - angle) < width and p.center.z > -0.0004:
            for li in p.loop_indices:
                layer.data[li].color = (0.045, 0.028, 0.022, 1)


def spoon(put):
    """Teaspoon resting in the saucer, bowl down, handle over the edge."""
    stations = [(-0.0150, 0.0010, 0.0), (-0.0135, 0.0052, 0.0018), (-0.0100, 0.0080, 0.0034), (-0.0040, 0.0094, 0.0044), (0.0030, 0.0088, 0.0042), (0.0090, 0.0062, 0.0028), (0.0130, 0.0032, 0.0010), (0.0165, 0.0021, -0.0004),
                (0.0300, 0.0018, -0.0016), (0.0520, 0.0024, -0.0020), (0.0680, 0.0040, -0.0012), (0.0740, 0.0036, -0.0006), (0.0765, 0.0014, -0.0004)]
    sections = []
    for x, w, dip in stations:
        t = 0.0007
        sections.append([(x, y * w, z) for y, z in ((-1, -dip * 0.05), (-0.62, -dip * 0.62 + t), (0, -dip + t), (0.62, -dip * 0.62 + t), (1, -dip * 0.05), (0.62, -dip * 0.62 - t), (0, -dip - t * 1.3), (-0.62, -dip * 0.62 - t))])
    ob = loft("st_spoon", sections, "steel", (0.95, 0.92, 0.86), smooth_angle=70)
    # Laid tangentially beside the cup: bowl in the well, handle on the rim.
    ob.matrix_world = Matrix.Translation((-0.012, -0.0435, 0.0136)) @ Matrix.Rotation(math.radians(196), 4, "Z") @ Matrix.Rotation(math.radians(-4.5), 4, "Y")
    lib.apply(ob, location=True)
    put(ob)


# ---------------------------------------------------------------- book and glasses

def book(add):
    obs = []
    put = lambda o: (obs.append(o), o)[1]
    length, th = 0.176, 0.031
    spine = [(-0.0540 - 0.0085 * math.sin(math.pi * k / 8) ** 0.8, th / 2 - (th / 2) * math.cos(math.pi * k / 8)) for k in range(9)]
    outline = [(0.0620, 0.0003), (-0.0480, 0.0003), (-0.0505, 0.0010)] + spine[1:-1] + [(-0.0505, th - 0.0010), (-0.0480, th), (0.0620, th), (0.0632, th - 0.0012), (0.0620, th - 0.0026), (-0.0520, th - 0.0026), (-0.0550, th / 2), (-0.0520, 0.0026), (0.0620, 0.0026), (0.0632, 0.0012)]
    cover = loft("st_book_cover", [[(x, y, z) for y, z in outline] for x in (-length / 2, length / 2)], "leather", GREEN, smooth_angle=38)
    put(lib.uv_box(cover, tile=0.13))          # finer grain than furniture hide
    pages = [(-0.0535, 0.0027), (0.0585, 0.0027), (0.0572, 0.0095), (0.0570, th / 2), (0.0575, 0.0220), (0.0588, th - 0.0027), (-0.0535, th - 0.0027)]
    block = loft("st_book_pages", [[(x, y, z) for y, z in pages] for x in (-length / 2 + 0.0035, length / 2 - 0.0035)], "paper", (0.92, 0.84, 0.70), smooth_angle=50)
    put(block)
    for x in (-0.066, -0.030, 0.030, 0.066):
        put(tube("st_book_band", [(x, y - 0.0002, z) for y, z in spine[1:-1]], 0.0019, "leather", GREEN, sides=5, steps=1))
    for x in (-0.0615, -0.0345, 0.0345, 0.0615):
        put(tube("st_book_gilt", [(x, y + 0.0002, z) for y, z in spine[1:-1]], 0.00050, "brass", sides=4, steps=1))
    title = text("st_book_title", "TIDES", 0.0125, (0, -0.0626, th / 2), (math.pi / 2, 0, 0), depth=0.0004, spacing=1.2)
    put(title)
    # Blind frame on the board, picked out in gold.
    x1, y0, y1 = length / 2 - 0.009, -0.040, 0.054
    for s in (-1, 1):
        put(box("st_book_line", (0.0011, y1 - y0, 0.0006), (s * x1, (y0 + y1) / 2, th + 0.0001), mat="brass", bevel=0))
    for y in (y0, y1):
        put(box("st_book_line", (2 * x1 + 0.0011, 0.0011, 0.0006), (0, y, th + 0.0001), mat="brass", bevel=0))
    ribbon = [(length / 2 - 0.012, 0.0166), (length / 2 - 0.002, 0.0166), (length / 2 + 0.005, 0.0150), (length / 2 + 0.0105, 0.0085), (length / 2 + 0.0145, 0.0022), (length / 2 + 0.0240, 0.0009), (length / 2 + 0.0320, 0.0009)]
    put(loft("st_ribbon", [[(x, -0.012 - i * 0.0008 + sy * 0.0026, z + sz * 0.00035) for sy, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for i, (x, z) in enumerate(ribbon)], "velvet", smooth_angle=40))
    glasses(put, th)
    moved(obs, (0.088, 0.022, TOP), math.radians(17))
    for o in obs:
        add(o)


def glasses(put, z0):
    """Round wire spectacles, folded, lying on their temples."""
    obs = []
    keep = lambda o: (obs.append(o), o)[1]
    R, half, z = 0.0205, 0.0315, 0.0092
    for s in (-1, 1):
        keep(torus("st_specs_rim", R, 0.0011, (s * half, 0, z), segments=30, sides=4))
        keep(facing(lathe("st_specs_lens", [(R - 0.0006, 0.0002), (0.013, 0.0010), (0, 0.0014)], 20, (s * half, 0, z), mat="glass", col=(0.45, 0.45, 0.45), smooth_angle=60), upward))
        # Hinge lug, then the temple folded flat underneath with its curled end.
        ex = half + R
        keep(tube("st_specs_lug", [(s * (ex - 0.0004), 0.0045, z), (s * (ex + 0.0035), 0.0050, z - 0.0004), (s * (ex + 0.0042), 0.0052, z - 0.0036)], 0.0012, sides=6, steps=2))
        drop = 0.0028 if s > 0 else 0.0048
        keep(tube("st_specs_temple", [(s * (ex + 0.0042), 0.0052, z - 0.0034), (s * (ex + 0.0030), 0.0054, z - drop - 0.0012), (s * 0.020, 0.0085 + 0.002 * s, z - drop - 0.0022), (-s * 0.024, 0.0095 + 0.004 * s, z - drop - 0.0030),
                                      (-s * 0.046, 0.0060 + 0.004 * s, z - drop - 0.0032), (-s * 0.0575, -0.0060 + 0.004 * s, z - drop - 0.0034), (-s * 0.0600, -0.0180, z - drop - 0.0034)],
                  0.00105, sides=5, steps=2, taper=lambda t: 1 + 0.35 * smooth(0.62, 0.8, t)))
        keep(sphere("st_specs_pad", 0.0030, (s * 0.0085, -0.0062, z - 0.0030), "glass", segments=6, squash=(0.6, 1.2, 0.8)))
        keep(tube("st_specs_arm", [(s * 0.0118, -0.0030, z), (s * 0.0092, -0.0050, z - 0.0020), (s * 0.0086, -0.0060, z - 0.0028)], 0.0006, sides=4, steps=1))
    keep(tube("st_specs_bridge", [(-0.0118, 0.0050, z), (-0.0070, 0.0088, z + 0.0012), (0, 0.0104, z + 0.0018), (0.0070, 0.0088, z + 0.0012), (0.0118, 0.0050, z)], 0.0011, sides=6, steps=3))
    moved(obs, (0.010, 0.010, z0 - 0.0002), math.radians(-24))
    for o in obs:
        put(o)


# ---------------------------------------------------------------- storm lantern

LANTERN = Vector((-0.074, 0.088, TOP))
LIGHT = LANTERN + Vector((0, 0, 0.0885))    # middle of the glowing glass, for whoever places the lamp


def lantern(add):
    obs = []
    put = lambda o: (obs.append(o), o)[1]
    # Oil tank with rolled seams.
    put(lathe("st_lantern_tank", [(0.0440, 0), (0.0456, 0.0018), (0.0450, 0.0042), (0.0468, 0.0062), (0.0470, 0.0235), (0.0480, 0.0258), (0.0465, 0.0285), (0.0300, 0.0345), (0.0220, 0.0372),
                                  (0.0215, 0.0420), (0.0272, 0.0436), (0.0268, 0.0466), (0.0190, 0.0478)], 30, mat="brass", col=AGED, smooth_angle=38))
    put(lathe("st_lantern_filler", [(0.0075, 0), (0.0075, 0.0052), (0.0062, 0.0068), (0, 0.0072)], 10, (0.0330, -0.0135, 0.0290), (math.radians(8), math.radians(14), 0), smooth_angle=40))
    globe = [(0.0190, 0.0474), (0.0240, 0.0530), (0.0300, 0.0625), (0.0334, 0.0740), (0.0338, 0.0860), (0.0310, 0.1000), (0.0262, 0.1140), (0.0228, 0.1280)]
    put(facing(lathe("st_lantern_glass", globe, 28, mat="glow", smooth_angle=180), outward))
    # Hood: a collar that grips the glass, ventilated drum, cap and ring.
    put(lathe("st_lantern_hood", [(0.0225, 0.1262), (0.0292, 0.1268), (0.0296, 0.1298), (0.0205, 0.1360), (0.0205, 0.1500), (0.0338, 0.1530), (0.0350, 0.1546), (0.0250, 0.1626),
                                  (0.0095, 0.1725), (0.0088, 0.1762), (0, 0.1772)], 26, mat="brass", smooth_angle=38))
    for k in range(10):
        a = math.tau * (k + 0.5) / 10
        put(facing(lathe("st_lantern_vent", [(0.0030, 0), (0, 0.0003)], 7, (0.0204 * math.cos(a), 0.0201 * math.sin(a), 0.1432), (0, math.pi / 2, a), "black"), upward))
    # Side tubes that carry the air down, and the wire cage.
    for s in (-1, 1):
        put(tube("st_lantern_tube", [(s * 0.0200, 0, 0.1462), (s * 0.0330, 0, 0.1470), (s * 0.0440, 0, 0.1400), (s * 0.0480, 0, 0.1250), (s * 0.0480, 0, 0.0850), (s * 0.0470, 0, 0.0480), (s * 0.0420, 0, 0.0330), (s * 0.0360, 0, 0.0290)], 0.0044, "brass", AGED, sides=8, steps=2))
        put(cyl("st_lantern_ear", 0.0050, 0.0050, (s * 0.0465, 0, 0.1385), (0, s * math.pi / 2, 0), segments=8, bevel=0.0012))
    for z, r in ((0.0700, 0.0372), (0.1000, 0.0352)):
        put(torus("st_lantern_wire", r, 0.0011, (0, 0, z), segments=28, sides=4))
        for s in (-1, 1):
            put(rod("st_lantern_stay", (s * r, 0, z), (s * 0.0470, 0, z), 0.0011, segments=4, bevel=0.0002))
    for k in range(4):
        a = math.radians(45 + 90 * k)
        put(tube("st_lantern_guard", [(r * math.cos(a), r * math.sin(a), z) for r, z in ((0.0268, 0.0462), (0.0335, 0.0560), (0.0378, 0.0700), (0.0386, 0.0840), (0.0364, 0.1000), (0.0318, 0.1160), (0.0288, 0.1275))], 0.0011, sides=4, steps=1))
    # Bail handle, fallen to the back.
    lean = math.radians(48)
    bail = [(0.0520 * math.cos(math.pi * k / 10), 0.0600 * math.sin(math.pi * k / 10)) for k in range(11)]
    put(tube("st_lantern_bail", [(x, h * math.sin(lean), 0.1385 + h * math.cos(lean)) for x, h in bail], 0.0013, sides=4, steps=2))
    moved(obs, LANTERN, math.radians(24))
    for o in obs:
        add(o)


def build():
    obs = []
    add = lambda o: (obs.append(o), o)[1]
    table(add)
    tea(add)
    book(add)
    lantern(add)
    return obs
