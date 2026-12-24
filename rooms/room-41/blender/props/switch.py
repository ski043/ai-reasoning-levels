"""The great lamp's switch: a double-pole knife switch on a slate board, hung on the wall (board back on y = 0).

The moving lever is three objects that share one origin on the hinge axis, one per material:
dyn_lever (copper blades, brass fittings), dyn_lever_bar (ebonite crossbar), dyn_lever_handle (walnut).
Turn all of them about local X: 0 = closed (ON), +100 degrees = open (OFF)."""
import math

from lib import apply, join, loft, tube, uv_box
from mathutils import Matrix, Vector
from props.console import bolts, curve, frame, label, lathe, moulding, ribbed, screws, seat

COPPER = (1.0, 0.78, 0.96)
AGED = (0.80, 0.76, 0.70)
DARK_CLOTH = (0.16, 0.15, 0.17)

WALL = frame((0, 0, 0), 90)         # local x right, y up the wall, z out into the room
FACE = 0.018                        # front of the slate
POLE_X = 0.045
HINGE_Y, CLIP_Y, BAR_Y = -0.090, 0.004, 0.036
AXIS = 0.051                        # hinge axis and blades, distance from the wall
PILOT_Y, LABEL_Y = 0.146, -0.1475
CONDUIT_X = 0.076


def inset(outline, d):
    """Offset a counter-clockwise outline inwards, mitred."""
    out = []
    n = len(outline)
    for i in range(n):
        a, b, c = (Vector(outline[j % n]) for j in (i - 1, i, i + 1))
        e, f = (b - a).normalized(), (c - b).normalized()
        n1, n2 = Vector((-e.y, e.x)), Vector((-f.y, f.x))
        out.append(tuple(b + (n1 + n2) * (d / (1 + n1.dot(n2)))))
    return out


def slab(name, outline, t, bevel, mat="brass", col=COPPER):
    """Plate cut to an outline, centred on z = 0, with broken edges."""
    small = inset(outline, bevel)
    layers = ((small, -t / 2), (outline, bevel - t / 2), (outline, t / 2 - bevel), (small, t / 2))
    return loft(name, [[(x, y, z) for x, y in o] for o, z in layers], mat, col, smooth_angle=35)


def spring(name, path, t, width, col=COPPER):
    """Bent strip: `path` in (x, z), `width` along y."""
    left, right = [], []
    for i, p in enumerate(path):
        a, b = Vector(path[max(0, i - 1)]), Vector(path[min(len(path) - 1, i + 1)])
        d = (b - a).normalized()
        n = Vector((-d.y, d.x)) * t / 2
        left.append(Vector(p) + n); right.append(Vector(p) - n)
    e = t * 0.3
    sections = []
    for l, r in zip(left, right):
        q = (r - l).normalized() * e
        sections.append([(l.x + q.x, -width / 2, l.y + q.y), (r.x - q.x, -width / 2, r.y - q.y), (r.x, e - width / 2, r.y), (r.x, width / 2 - e, r.y),
                         (r.x - q.x, width / 2, r.y - q.y), (l.x + q.x, width / 2, l.y + q.y), (l.x, width / 2 - e, l.y), (l.x, e - width / 2, l.y)])
    return loft(name, sections, "brass", col, smooth_angle=40)


def foot(x, y0, y1):
    """Contact block screwed to the slate."""
    ob = moulding("switch_foot", 0.030, y1 - y0, 0.003, [(0, FACE - 0.001), (0, FACE + 0.0062), (-0.0012, FACE + 0.0075)], col=COPPER, n=3, caps=True)
    ob.location = (x, (y0 + y1) / 2, 0)
    return ob


def terminal(x, y):
    """Stud with a washer and a knurled thumb nut."""
    z = FACE + 0.0075
    parts = [lathe("switch_washer", [(0.0088, -0.0005), (0.0088, 0.0012), (0.0080, 0.0018), (0.0050, 0.0018), (0.0050, 0.0040)], 20, col=AGED),
             ribbed("switch_thumb_nut", [(0.0066, 0.0035, 0), (0.0073, 0.0042, 0.0006), (0.0073, 0.0086, 0.0006), (0.0064, 0.0095, 0), (0.0036, 0.0097, 0)], 20, [(0, 0), (0.5, 1)], smooth_angle=20),
             lathe("switch_stud", [(0.0034, 0.0090), (0.0034, 0.0128), (0.0026, 0.0138), (0, 0.0138)], 14, col=AGED)]
    return seat(Matrix.Translation((x, y, z)), *parts)


def board():
    frame_profile = [(0, 0), (0, 0.0195), *curve([(0, 0.0195), (-0.0018, 0.0232), (-0.0052, 0.0246), (-0.0084, 0.0232)], 3), (-0.0092, 0.0212), (-0.0112, 0.0208), (-0.0132, 0.0198), (-0.0140, 0.0170)]
    return [
        moulding("switch_board", 0.224, 0.344, 0.006, [(0, 0.012), (0, FACE)], "black", n=2, caps=True),
        moulding("switch_frame", 0.24, 0.36, 0.014, frame_profile, n=6),
        screws("switch_board_screws", 0.0058, [(sx * 0.0975, sy * 0.1575, FACE + 0.0016, sx * 0.7 + sy * 1.9) for sx in (-1, 1) for sy in (-1, 1)]),
        *(lathe("switch_screw_cup", [(0.0088, FACE - 0.0005), (0.0086, FACE + 0.0008), (0.0070, FACE + 0.0020), (0.0050, FACE + 0.0016)], 20, (sx * 0.0975, sy * 0.1575, 0), col=AGED) for sx in (-1, 1) for sy in (-1, 1)),
    ]


def poles():
    obs = []
    for x in (-POLE_X, POLE_X):
        # Hinge: two cheeks and a pin.
        obs.append(foot(x, HINGE_Y - 0.038, HINGE_Y + 0.013))
        base = FACE + 0.006
        arc = [(0.0112 * math.cos(a), AXIS + 0.0112 * math.sin(a)) for a in (math.pi * i / 10 for i in range(11))]
        cheek = [(-0.0112, base), (0.0112, base), *arc]
        for side in (-1, 1):
            plate = slab("switch_cheek", cheek, 0.0028, 0.0006)
            # Outline (u, v) stands on the slate: u along the wall's y, v outwards.
            obs += seat(Matrix.Translation((x + side * 0.0037, HINGE_Y, 0)) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), plate)
            m = Matrix.Translation((x + side * 0.0051, HINGE_Y, AXIS)) @ Matrix.Rotation(side * math.pi / 2, 4, "Y")
            obs.append(bolts("switch_pin", 0.0058, 0.0044, [(m, 0.4 * side)], col=AGED))
        obs += terminal(x, HINGE_Y - 0.0265)
        # Clip: two springy jaws, flared to catch the blade.
        obs.append(foot(x, CLIP_Y - 0.015, CLIP_Y + 0.034))
        for side in (-1, 1):
            path = [(0.0100, FACE + 0.0085), (0.0054, FACE + 0.0087), (0.0038, FACE + 0.0105), (0.0033, FACE + 0.0140), (0.0032, AXIS + 0.0070), (0.0040, AXIS + 0.0110), (0.0064, AXIS + 0.0148), (0.0084, AXIS + 0.0160)]
            jaw = spring("switch_jaw", [(px * side, pz) for px, pz in path], 0.0022, 0.024)
            jaw.location = (x, CLIP_Y, 0)
            obs.append(jaw)
        obs += terminal(x, CLIP_Y + 0.0235)
    return obs


def cables():
    obs = []
    for s in (-1, 1):
        x, y, z = s * POLE_X, HINGE_Y - 0.0265, FACE + 0.0118
        cx, cz = s * CONDUIT_X, FACE + 0.0098
        # Cloth-covered cable: eye round the stud, whipped end, easy bend into the bushing.
        points = [(x + s * 0.0125, y - 0.0015, z), (x + s * 0.0185, y - 0.0040, z + 0.0008), (x + s * 0.0275, y - 0.0125, z + 0.0008), (cx, y - 0.0270, cz + 0.0006), (cx, y - 0.0440, cz)]
        obs.append(tube("switch_cable", points, 0.0043, "rope", DARK_CLOTH, sides=10, steps=5))
        obs.append(tube("switch_whipping", [(x + s * 0.0065, y - 0.0005, z - 0.0008), points[0], (x + s * 0.0165, y - 0.0030, z + 0.0006)], 0.0049, "black", sides=10, steps=3, taper=lambda t: 0.55 + 0.45 * min(1, t * 3)))
        top = -0.1535
        obs.append(lathe("switch_bushing", [(0.0050, 0.0010), (0.0060, 0.0040), (0.0078, 0.0045), (0.0090, 0.0035), (0.0092, 0.0010), (0.0092, -0.0030)], 24, (cx, top, cz), (-math.pi / 2, 0, 0)))
        nut = bolts("switch_locknut", 0.0122, 0.0055, [((0, 0, 0), 0.52)], washer=False)
        obs += seat(Matrix.Translation((cx, top - 0.0085, cz)) @ Matrix.Rotation(-math.pi / 2, 4, "X"), nut)
        # Conduit drops below the board and turns into the wall.
        drop, r = -0.222, 0.024
        path = [(cx, top - 0.002, cz), (cx, -0.190, cz), (cx, drop, cz), *((cx, drop - r * math.sin(a), cz - r * (1 - math.cos(a))) for a in (math.radians(q) for q in (22, 45, 68, 90))), (cx, drop - r, 0.0003)]
        obs.append(tube("switch_conduit", path, 0.0080, sides=14, steps=2))
        obs.append(lathe("switch_flange", [(0.0185, 0), (0.0185, 0.0022), (0.0170, 0.0036), (0.0112, 0.0044), (0.0098, 0.0062), (0.0078, 0.0064)], 28, (cx, drop - r, 0), col=AGED))
        obs.append(screws("switch_flange_screws", 0.0026, [(cx + q * 0.0142, drop - r, 0.0037, 1.1 * q + s) for q in (-1, 1)], arc=5))
    return obs


def lever():
    """Built around the hinge axis, standing up along +Z, facing -Y."""
    reach = BAR_Y - HINGE_Y
    w = 0.0098
    outline = [(w, 0), (w, reach), (-w, reach), (-w, 0), *((-w * math.cos(a), -w * math.sin(a)) for a in (math.pi * i / 8 for i in range(1, 8)))]
    on_edge = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    metal = []
    for x in (-POLE_X, POLE_X):
        metal += seat(Matrix.Translation((x, 0, 0)) @ on_edge, slab("blade", outline, 0.0042, 0.0007))

    half = [(0.0108, 0.0620), (0.0120, 0.0605), (0.0120, 0.0570), (0.0100, 0.0548), (0.0104, 0.0530), (0.0132, 0.0510), (0.0132, 0.0390), (0.0106, 0.0360), (0.0102, 0.0310), (0.0116, 0.0210), (0.0140, 0.0115), (0.0146, 0)]
    profile = [(0, 0.0620), *half]
    bar = lathe("dyn_lever_bar", [(r, -z) for r, z in profile] + [(r, z) for r, z in reversed(profile[:-1])], 28, (0, 0, reach), (0, math.pi / 2, 0), mat="black", smooth_angle=40)

    # The handle leans out of the board so that fingers fit behind it.
    lean = Matrix.Translation((0, 0, reach)) @ Matrix.Rotation(math.radians(42), 4, "X")
    metal += seat(lean, lathe("ferrule", [(0.0116, 0.0080), (0.0116, 0.0150), (0.0106, 0.0165), (0.0086, 0.0172), (0.0086, 0.0225), (0.0100, 0.0232), (0.0104, 0.0245), (0.0100, 0.0258), (0.0070, 0.0262)], 28),
                  lathe("end_pin", [(0.0055, 0.1065), (0.0055, 0.1086), (0.0048, 0.1097), (0.0028, 0.1105), (0, 0.1108)], 18, smooth_angle=45))
    grip = seat(lean, lathe("dyn_lever_handle", [*curve([(0.0088, 0.0255), (0.0098, 0.0300), (0.0131, 0.0420), (0.0150, 0.0550), (0.0146, 0.0680), (0.0122, 0.0800), (0.0106, 0.0860)], 2),
                                                 (0.0106, 0.0875), (0.0122, 0.0885), *curve([(0.0122, 0.0885), (0.0148, 0.0930), (0.0150, 0.0990), (0.0126, 0.1050), (0.0070, 0.1078)], 2), (0.0040, 0.1080)], 28, mat="walnut"))[0]
    blades = join([apply(o, location=True) for o in metal], "dyn_lever")
    uv_box(blades)
    parts = [blades, apply(bar, location=True), apply(grip, location=True)]
    # The walnut figure should follow the leaning handle, not the world axes.
    unlean = lean.inverted()
    grip.data.transform(unlean); uv_box(grip, tile=0.35, grain=2); grip.data.transform(lean)
    hinge = WALL @ Vector((0, HINGE_Y, AXIS))
    return seat(Matrix.Translation(hinge), *parts)


def pilot():
    lamp = Matrix.Translation((0, PILOT_Y, FACE))
    bezel = [lathe("switch_pilot_base", [(0.0200, -0.0005), (0.0200, 0.0020), (0.0185, 0.0036), (0.0150, 0.0042)], 36, col=AGED),
             ribbed("switch_pilot_ring", [(0.0152, 0.0040, 0), (0.0160, 0.0050, 0.0008), (0.0160, 0.0092, 0.0008), (0.0150, 0.0104, 0), (0.0128, 0.0112, 0), (0.0112, 0.0104, 0), (0.0108, 0.0080, 0)], 36, [(0, 0), (0.5, 1)], smooth_angle=25)]
    jewel = lathe("dyn_pilot", [(0.0110, 0), (0.0110, 0.0030), (0.0092, 0.0072), (0.0055, 0.0100), (0, 0.0108)], 10, (0, 0, 0.0085), mat="glow", smooth_angle=5)
    return seat(lamp, *bezel, jewel)


def build():
    plate = label("dyn_label", 0.12, 0.03, 0.0022, "enamel", r=0.0035)
    plate.location = (0, LABEL_Y, FACE)
    tags = [plate, screws("switch_label_screws", 0.0024, [(s * 0.0555, LABEL_Y, FACE + 0.0023, 0.9 * s + 0.4) for s in (-1, 1)], arc=5)]
    return seat(WALL, *board(), *poles(), *cables(), *pilot(), *tags) + lever()
