"""Music cabinet with a morning-glory horn gramophone, playing."""
import math
import random

import bmesh
from mathutils import Matrix, Vector

import lib
from lib import box, cyl, from_bmesh, join, lathe, loft, rod, sphere, text, torus, tube

W, D, H = 0.62, 0.48, 0.78          # cabinet, over the top board
BOX = 0.36                          # turntable case, square body
DECK = 0.935                        # top of the turntable case
SPINDLE = Vector((0.0, -0.040, DECK))
RECORD_Z = DECK + 0.0225            # playing surface
PIVOT = Vector((0.0, 0.152, RECORD_Z + 0.052))
CRANK = Vector((BOX / 2 + 0.004, 0.015, 0.885))
PETALS = 10

DARK = (0.62, 0.58, 0.56)
WARM = (1.0, 0.95, 0.88)
AGED = (0.86, 0.80, 0.70)


# ---------------------------------------------------------------- joinery helpers

def rounded_rect(w, d, r, n=3):
    """Counter-clockwise loop of a rectangle with rounded corners."""
    r = min(max(r, 1e-4), w / 2 - 1e-4, d / 2 - 1e-4)
    loop = []
    for cx, cy, a in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
        for i in range(n + 1):
            t = math.pi / 2 * (a + i / n)
            loop.append((cx * (w / 2 - r) + r * math.cos(t), cy * (d / 2 - r) + r * math.sin(t)))
    return loop


def moulding(name, w, d, profile, loc=(0, 0, 0), r=0.004, mat="walnut", col=(1, 1, 1), angle=28):
    """A slab whose edge follows `profile` [(inset, z), ...] all the way round, mitred like a run moulding."""
    ob = loft(name, [[(x, y, z) for x, y in rounded_rect(w - 2 * i, d - 2 * i, r - i * 0.3)] for i, z in profile], mat, col, smooth_angle=angle)
    ob.location = loc
    return ob


def fielded(name, w, h, profile, loc, rot_z=0.0, col=(1, 1, 1), mat="walnut"):
    """Raised panel in the XZ plane, facing -Y. profile: [(inset from the edge, height towards the viewer), ...]."""
    loops = [[(sx * (w / 2 - i), -y, sz * (h / 2 - i)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for i, y in profile]
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in l] for l in loops]
    for a, b in zip(rings, rings[1:]):
        for i in range(4):
            bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
    bm.faces.new(rings[-1])
    # An open shell: recalculated normals would be a coin toss, so orient by the middle face.
    ob = from_bmesh(name, bm, mat, col, 28, grain=2 if h > w else 0)
    if ob.data.polygons[-1].normal.y > 0:
        ob.data.flip_normals()
    ob.location, ob.rotation_euler = loc, (0, 0, rot_z)
    return ob


def stringing(name, w, h, notch, loc, line=0.0024, raised=0.0004):
    """A thin inlaid brass line with hollowed corners, facing -Y."""
    def loop(e, y):
        pts = []
        for cx, cz, a in ((1, 1, math.pi), (-1, 1, 1.5 * math.pi), (-1, -1, 0), (1, -1, 0.5 * math.pi)):
            r = notch + e
            off = math.asin(e / r)
            for i in range(6):
                t = a + (math.pi / 2 - off) + (2 * off - math.pi / 2) * i / 5
                pts.append((cx * w / 2 + r * math.cos(t), y, cz * h / 2 + r * math.sin(t)))
        return pts
    ob = loft(name, [loop(0, 0.0005), loop(0, -raised), loop(line, -raised), loop(line, 0.0005)], "brass", caps=False, smooth_angle=30)
    ob.location = loc
    return ob


def board(name, outline, thickness, loc, rot_z=0.0, col=(1, 1, 1), mat="walnut", grain=0, bevel=0.002):
    """Extrude an XZ outline by `thickness` along Y (sawn-out board)."""
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new((x, -thickness / 2, z)) for x, z in outline])
    out = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, vec=(0, thickness, 0), verts=[v for v in out["geom"] if isinstance(v, bmesh.types.BMVert)])
    if bevel:
        rim = [e for e in bm.edges if abs(e.verts[0].co.y - e.verts[1].co.y) < 1e-6 and e.verts[0].co.y < 0]
        bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=1, affect="EDGES")
    ob = from_bmesh(name, bm, mat, col, 40, grain=grain)
    ob.location, ob.rotation_euler = loc, (0, 0, rot_z)
    return ob


# ---------------------------------------------------------------- cabinet

def bracket_foot_outline(width, height=0.085, foot=0.075):
    """Skirt board sawn out between two bracket feet."""
    half = width / 2
    curve = [(half - foot, 0.0), (half - foot - 0.006, 0.014), (half - foot - 0.016, 0.026), (half - foot - 0.022, 0.034),
             (half - foot - 0.024, 0.044), (half - foot - 0.036, 0.0535), (half - foot - 0.052, 0.056)]
    left = [(-x, z) for x, z in curve]
    return [(-half, height), (-half, 0)] + left + list(reversed(curve)) + [(half, 0), (half, height)]


def cabinet(add):
    cw, cd = 0.572, 0.432
    z0, z1 = 0.103, 0.738
    # Bracket feet, mitred skirt.
    add(board("gr_skirt", bracket_foot_outline(cw + 0.024), 0.018, (0, -cd / 2 - 0.003, 0), col=DARK))
    for s in (-1, 1):
        add(board("gr_skirt_side", bracket_foot_outline(cd + 0.0115), 0.018, (s * (cw / 2 + 0.0025), 0.0125, 0), s * math.pi / 2, col=DARK, grain=0))
    add(box("gr_skirt_back", (cw - 0.01, 0.014, 0.05), (0, cd / 2 + 0.0, 0.058), col=DARK, bevel=0))
    add(moulding("gr_base", cw + 0.044, cd + 0.044, [(0.012, 0.0845), (0.0, 0.0845), (0.0, 0.090), (0.002, 0.0935), (0.007, 0.096), (0.013, 0.098), (0.018, 0.102), (0.020, 0.106)], col=WARM))
    # Carcass: posts, rails, side panels.
    post = 0.034
    for sx in (-1, 1):
        for sy in (-1, 1):
            add(box("gr_post", (post, post, z1 - z0), (sx * (cw / 2 - post / 2), sy * (cd / 2 - post / 2), (z0 + z1) / 2), bevel=0.003))
        for z, h in ((z1 - 0.028, 0.056), (z0 + 0.03, 0.06)):
            add(box("gr_side_rail", (0.022, cd - 2 * post, h), (sx * (cw / 2 - 0.014), 0, z), bevel=0.0025))
        ph, pz = z1 - z0 - 0.116, (z0 + 0.06 + z1 - 0.056) / 2
        add(fielded("gr_side_panel", cd - 2 * post, ph, [(0, -0.002), (0.003, 0.0012), (0.007, 0.0012), (0.010, -0.005), (0.013, -0.005), (0.034, 0.0005), (0.035, 0.002)],
                    (sx * (cw / 2 - 0.006), 0, pz), sx * math.pi / 2, WARM))
    add(box("gr_back", (cw - 0.05, 0.010, z1 - z0), (0, cd / 2 - 0.012, (z0 + z1) / 2), bevel=0, col=DARK, grain=2))
    front = -cd / 2
    add(box("gr_frieze", (cw - 2 * post, 0.024, 0.040), (0, front + 0.014, z1 - 0.020), bevel=0.002, col=WARM))
    add(box("gr_sill", (cw - 2 * post, 0.024, 0.022), (0, front + 0.014, z0 + 0.011), bevel=0.002))
    # Cornice and top.
    add(moulding("gr_cornice", cw + 0.034, cd + 0.034, [(0.019, 0.730), (0.017, 0.7315), (0.0165, 0.735), (0.012, 0.738), (0.006, 0.742), (0.002, 0.748), (0.0, 0.7555), (0.004, 0.756)], col=DARK))
    add(moulding("gr_top", W, D, [(0.012, 0.7555), (0.004, 0.7555), (0.001, 0.758), (0.0, 0.7625), (0.001, 0.767), (0.0045, 0.7705), (0.0065, 0.7712), (0.007, 0.7735), (0.0095, 0.7775), (0.0145, H)], r=0.012, col=WARM))
    # Doors.
    dz0, dz1 = z0 + 0.0235, z1 - 0.0415
    dh, dw = dz1 - dz0, (cw - 2 * post) / 2 - 0.0025
    st = 0.044
    for s in (-1, 1):
        cx, cz, y = s * (dw / 2 + 0.001), (dz0 + dz1) / 2, front + 0.009
        for e in (-1, 1):
            add(box("gr_stile", (st, 0.022, dh), (cx + e * (dw - st) / 2, y, cz), bevel=0.0025))
            add(box("gr_rail", (dw - 2 * st + 0.001, 0.0216, st + 0.004), (cx, y, cz + e * (dh - st - 0.004) / 2), bevel=0.002))
        pw, ph = dw - 2 * st, dh - 2 * st - 0.008
        add(fielded("gr_door_panel", pw, ph, [(0, 0.006), (0.0015, 0.0125), (0.0045, 0.0145), (0.0075, 0.0125), (0.0085, 0.004), (0.011, 0.003), (0.030, 0.0085), (0.0305, 0.0105), (0.032, 0.0112)],
                    (cx, y, cz), col=(1.0, 0.92, 0.82)))
        add(stringing("gr_inlay", pw - 0.076, ph - 0.076, 0.016, (cx, y - 0.0112, cz)))
        # Butt hinges: a knuckled barrel with small finials on the outer edge.
        hx = s * (cw / 2 - post - 0.0005)
        for z in (dz0 + 0.075, dz1 - 0.075):
            prof = [(0, -0.030), (0.002, -0.0295), (0.0026, -0.0275), (0.0014, -0.0255), (0.0036, -0.0245)]
            for k in range(5):
                a = -0.0245 + 0.0098 * k
                prof += [(0.0040, a + 0.0006), (0.0040, a + 0.0088), (0.0034, a + 0.0094)]
            prof += [(0.0014, 0.0255), (0.0026, 0.0275), (0.002, 0.0295), (0, 0.030)]
            add(lathe("gr_hinge", prof, 8, (hx, front - 0.0035, z), mat="brass", col=AGED, smooth_angle=30))
            for e in (-1, 1):
                add(box("gr_leaf", (0.011, 0.0016, 0.048), (hx + e * 0.0075, front - 0.0022 + (0.0002 if e == s else 0), z), mat="brass", col=AGED, bevel=0.0006, segments=1))
        # Turned pull with a back plate on the meeting stile.
        kx, kz = s * (0.001 + st / 2), cz + 0.055
        add(lathe("gr_pull", [(0.013, 0), (0.0135, 0.001), (0.012, 0.0024), (0.006, 0.003), (0.0042, 0.006), (0.0042, 0.012), (0.0075, 0.0155), (0.0102, 0.019), (0.0105, 0.022), (0.0085, 0.0252), (0.0045, 0.0268), (0, 0.027)],
                  14, (kx, front - 0.0021, kz), (math.pi / 2, 0, 0), smooth_angle=50))
    # Keyhole on the right-hand door.
    kx, kz = 0.001 + st / 2, cz + 0.005
    add(moulding("gr_escutcheon", 0.014, 0.030, [(0, 0), (0, 0.0010), (0.0008, 0.0016)], (kx, front - 0.0019, kz), 0.0069, "brass", AGED)).rotation_euler = (math.pi / 2, 0, 0)
    add(cyl("gr_keyhole", 0.0021, 0.0004, (kx, front - 0.0034, kz + 0.003), (math.pi / 2, 0, 0), "black", segments=10, bevel=0.0001))
    add(box("gr_keyslot", (0.0020, 0.0004, 0.0085), (kx, front - 0.0036, kz - 0.002), mat="black", bevel=0))
    # Cock bead that closes the gap between the doors.
    add(box("gr_astragal", (0.009, 0.006, dh - 0.002), (0.0, front - 0.0035, (dz0 + dz1) / 2), bevel=0.0028, segments=3, col=DARK))


# ---------------------------------------------------------------- turntable case

def turntable(add):
    b = BOX
    add(moulding("gr_case_base", b + 0.044, b + 0.044, [(0.0, H - 0.0005), (0.0, H + 0.009), (0.0015, H + 0.0115), (0.005, H + 0.0125), (0.007, H + 0.0155), (0.012, H + 0.019), (0.019, H + 0.021), (0.0225, H + 0.025)], r=0.006, col=DARK))
    z0, z1 = H + 0.023, DECK - 0.022
    n = 0.013                                     # corner rebate for the quarter columns
    for i in range(4):
        a = i * math.pi / 2
        x, y = (b / 2 - 0.006) * math.sin(a), -(b / 2 - 0.006) * math.cos(a)
        side = fielded("gr_case_side", b - 2 * n, z1 - z0, [(0, -0.008), (0, 0.004), (0.0015, 0.006), (0.0165, 0.006), (0.018, 0.0035), (0.0195, 0.0035), (0.021, 0.005)], (x, y, (z0 + z1) / 2), a, WARM)
        add(side)
        cx, cy = (b / 2 - 0.0085) * (1 if i in (0, 1) else -1), (b / 2 - 0.0085) * (-1 if i in (0, 3) else 1)
        h = z1 - z0
        add(lathe("gr_case_column", [(0.0115, 0), (0.0115, 0.006), (0.0095, 0.008), (0.0108, 0.0105), (0.0086, 0.013), (0.0086, 0.02), (0.0092, h / 2), (0.0082, h - 0.02), (0.0082, h - 0.013), (0.0106, h - 0.0105), (0.0092, h - 0.008), (0.0115, h - 0.006), (0.0115, h)],
                  8, (cx, cy, z0), mat="walnut", col=DARK, smooth_angle=40))
    add(moulding("gr_case_top", b + 0.032, b + 0.032, [(0.0175, DECK - 0.0225), (0.0145, DECK - 0.0215), (0.010, DECK - 0.0205), (0.006, DECK - 0.017), (0.0045, DECK - 0.013), (0.001, DECK - 0.012), (0.0, DECK - 0.0095), (0.0, DECK - 0.006), (0.002, DECK - 0.0025), (0.006, DECK)], r=0.008, col=WARM))
    # Maker's plate.
    front = -b / 2
    add(moulding("gr_plate", 0.086, 0.026, [(0, 0), (0, 0.0012), (0.0008, 0.0020), (0.0022, 0.0020), (0.0026, 0.0014)], (0, front + 0.0009, 0.857), 0.0128, "brass", (0.55, 0.47, 0.36))).rotation_euler = (math.pi / 2, 0, 0)
    add(text("gr_maker", "NEREID", 0.0135, (0, front - 0.0009, 0.857), (math.pi / 2, 0, 0), depth=0.0005, spacing=1.25))
    # Platter: brass rim, dark felt, spindle.
    x, y, z = SPINDLE
    add(lathe("gr_platter", [(0.105, 0.005), (0.118, 0.005), (0.121, 0.007), (0.1225, 0.0105), (0.1225, 0.0155), (0.121, 0.0175), (0.117, 0.018), (0.1165, 0.0185)], 48, (x, y, z), smooth_angle=40))
    add(lathe("gr_felt", [(0.117, 0.018), (0.116, 0.0195), (0.105, 0.0198)], 40, (x, y, z), mat="velvet"))
    add(lathe("gr_spindle", [(0.0034, 0.021), (0.0034, 0.0285), (0.0024, 0.0305), (0, 0.031)], 12, (x, y, z), mat="steel", smooth_angle=50))
    add(lathe("gr_motor_boss", [(0.030, 0), (0.030, 0.003), (0.012, 0.006), (0.012, 0.012)], 20, (x, y, z), mat="bronze"))
    # Speed regulator and brake on the motor board.
    rx, ry = 0.145, -0.148
    add(lathe("gr_dial", [(0.0165, 0), (0.0165, 0.0014), (0.0150, 0.0022), (0.0070, 0.0022), (0.0066, 0.0070), (0.0058, 0.0082), (0, 0.0085)], 24, (rx, ry, DECK), mat="brass", col=AGED, smooth_angle=30))
    add(box("gr_dial_hand", (0.0016, 0.011, 0.0008), (rx + 0.005, ry + 0.0095, DECK + 0.0027), (0, 0, -0.5), mat="black", bevel=0))
    bx, by = -0.146, -0.120
    add(cyl("gr_brake_post", 0.0062, 0.009, (bx, by, DECK), segments=16, bevel=0.0012))
    add(box("gr_brake", (0.008, 0.060, 0.0022), (bx + 0.004, by + 0.020, DECK + 0.0098), (0, 0, -0.16), mat="brass", col=AGED, bevel=0.001, segments=1))
    add(sphere("gr_brake_knob", 0.0052, (bx - 0.0005, by - 0.0085, DECK + 0.0132), segments=12))
    # Crank socket.
    add(lathe("gr_crank_plate", [(0.021, 0), (0.021, 0.0016), (0.0185, 0.0032), (0.0105, 0.0038), (0.0095, 0.009), (0.0062, 0.0098)], 24, (b / 2 - 0.0006, CRANK.y, CRANK.z), (0, math.pi / 2, 0), smooth_angle=40))
    # Needle tin and two worn needles beside the case.
    tx, ty = -0.254, -0.150
    add(lathe("gr_tin", [(0.0185, 0), (0.0195, 0.001), (0.0195, 0.0068), (0.0205, 0.0070), (0.0205, 0.0130), (0.0192, 0.0143), (0.0150, 0.0143), (0.0142, 0.0150), (0, 0.0150)], 28, (tx, ty, H), mat="brass", col=(0.62, 0.50, 0.40), smooth_angle=40))
    for i, (dx, dy, a) in enumerate(((0.030, -0.012, 0.6), (0.034, 0.004, 2.1))):
        v = Vector((math.cos(a), math.sin(a), 0)) * 0.008
        p = Vector((tx + dx, ty + dy, H + 0.0009))
        add(rod(f"gr_needle{i}", p - v, p + v, 0.0008, "steel", segments=6, bevel=0.0002))


def record():
    rnd = random.Random(41)
    prof = [(0.112, 0.0), (0.1262, 0.0), (0.1274, 0.0010), (0.1268, 0.0021), (0.1255, 0.0026), (0.1220, 0.0026)]
    r, up = 0.1210, 0
    while r > 0.0540:                             # each step is a bundle of grooves; the alternating slopes catch the light like shellac
        prof.append((r, 0.0025 - up * (0.00012 + 0.00022 * rnd.random())))
        up = 1 - up
        r -= 0.0022 * rnd.uniform(0.7, 1.3)
    prof += [(0.0530, 0.0024), (0.0445, 0.0024), (0.0430, 0.0027), (0.0400, 0.0027)]
    at = Vector((SPINDLE.x, SPINDLE.y, RECORD_Z - 0.0025))
    disc = lathe("dyn_record", prof, 60, at, mat="black", smooth_angle=3)
    label = lathe("dyn_record_label", [(0.0410, 0.0026), (0.0408, 0.00295), (0.0365, 0.0030), (0.0361, 0.0030), (0.0350, 0.0030), (0.0038, 0.0030), (0.0036, 0.0024)], 40, mat="paper", col=(0.92, 0.56, 0.17), smooth_angle=40)
    layer = label.data.color_attributes["Col"]
    ink = (0.10, 0.035, 0.02, 1)
    for p in label.data.polygons:                 # printed ring near the edge
        if 0.0350 < math.hypot(p.center.x, p.center.y) < 0.0362:
            for li in p.loop_indices:
                layer.data[li].color = ink
    parts = [label]
    word = "DEEP WATER WALTZ"
    for i, ch in enumerate(word):                 # title set on an arc
        if ch != " ":
            a = math.radians(152 - 124 * i / (len(word) - 1))
            parts.append(text("t", ch, 0.0066, (0.0275 * math.cos(a), 0.0275 * math.sin(a), 0.00302), (0, 0, a - math.pi / 2), "paper", ink, 0))
    parts.append(text("t", "No. 41", 0.0058, (0, -0.0165, 0.00302), (0, 0, 0), "paper", ink, 0))
    parts.append(text("t", "NEREID", 0.0072, (0, -0.0265, 0.00302), (0, 0, 0), "paper", ink, 0))
    label = join(parts, "dyn_record_label")
    label.location = at
    return [disc, label]


def tone_arm():
    reach, groove = 0.205, 0.090
    c = PIVOT.y - SPINDLE.y
    back = (reach ** 2 - groove ** 2 + c * c) / (2 * c)                      # where the needle circle meets the groove circle
    needle = Vector((math.sqrt(reach ** 2 - back ** 2), PIVOT.y - back, RECORD_Z))
    ahead = Vector((needle.x - PIVOT.x, needle.y - PIVOT.y, 0)).normalized()
    frame = Matrix((ahead, Vector((0, 0, 1)).cross(ahead), Vector((0, 0, 1)))).transposed().to_4x4()   # x along the arm, -y towards the viewer
    lift = -(PIVOT.z - RECORD_Z)
    parts = []
    add = lambda o: (parts.append(o), o)[1]
    add(tube("a", [(0, 0, 0.020), (0.0005, 0, 0.006), (0.010, 0, -0.003), (0.030, 0, -0.004), (0.090, 0.003, -0.004), (0.134, 0.013, -0.006), (0.160, 0.026, -0.010), (0.178, 0.027, -0.014), (0.187, 0.018, -0.0165), (0.188, 0.006, -0.017)],
             0.0112, sides=14, steps=3, taper=lambda t: 1 - 0.36 * min(1, t * 1.15)))
    add(lathe("a", [(0.0112, 0.0), (0.0150, 0.001), (0.0158, 0.003), (0.0158, 0.010), (0.0145, 0.0115), (0.0145, 0.014), (0.0158, 0.0155), (0.0158, 0.0195), (0.0105, 0.0200)], 20, (0, 0, 0.0025), smooth_angle=40))
    for x, r in ((0.040, 0.0118), (0.128, 0.0100)):
        add(torus("a", r - 0.0006, 0.0014, (x, 0.0005 if x < 0.1 else 0.0115, -0.0040 if x < 0.1 else -0.0058), (0, math.pi / 2, 0 if x < 0.1 else 0.3), segments=18, sides=6))
    # Sound box: a drum on edge, mica diaphragm towards the viewer.
    sx, sz = 0.188, lift + 0.0355
    turn = (math.pi / 2, 0, 0)
    add(lathe("a", [(0, -0.0085), (0.0075, -0.0085), (0.0085, -0.0050), (0.0235, -0.0040), (0.0262, -0.0020), (0.0268, 0.0005), (0.0268, 0.0050), (0.0255, 0.0072), (0.0225, 0.0078), (0.0215, 0.0072), (0.0210, 0.0045)],
              28, (sx, 0, sz), turn, col=(0.95, 0.90, 0.80), smooth_angle=40))
    add(lathe("a", [(0.0212, 0.0046), (0.0140, 0.0042), (0.0045, 0.0046), (0.0040, 0.0064), (0, 0.0068)], 24, (sx, 0, sz), turn, col=(0.40, 0.42, 0.55), smooth_angle=40))
    for k in range(3):
        a = math.tau * k / 3 + 0.5
        add(cyl("a", 0.0015, 0.0016, (sx + 0.0240 * math.cos(a), -0.0070, sz + 0.0240 * math.sin(a)), turn, segments=8, bevel=0.0004, col=(0.5, 0.45, 0.4)))
    add(tube("a", [(sx, -0.0078, sz), (sx + 0.0015, -0.0088, sz - 0.012), (sx + 0.0045, -0.0072, sz - 0.0235), (sx + 0.0070, -0.0012, sz - 0.0262)], 0.0016, sides=6, steps=3, col=(0.8, 0.75, 0.65)))
    chuck, tip = Vector((sx + 0.0050, 0, sz - 0.0235)), Vector((reach, 0, lift + 0.0002))
    fall = (tip - chuck)
    add(rod("a", chuck, chuck + fall * 0.42, 0.0033, segments=12, bevel=0.0008))
    add(rod("a", chuck + fall * 0.25 + Vector((0, -0.0030, 0)), chuck + fall * 0.25 + Vector((0, -0.0085, 0)), 0.0021, segments=8, bevel=0.0006))
    point = fall.length * 0.60
    add(lathe("a", [(0.0009, 0), (0.0009, point * 0.7), (0.0001, point)], 6, chuck + fall * 0.40, fall.to_track_quat("Z", "Y").to_euler(), col=(0.7, 0.75, 0.9)))
    arm = join(parts, "dyn_arm")
    lib.bpy.context.view_layer.update()
    lib.apply(arm, location=True)
    arm.data.transform(frame)
    arm.location = PIVOT
    return arm


def crank():
    down = math.radians(-34)                      # resting angle of the handle, towards the viewer
    reach = 0.080
    end = Vector((0.050, -reach * math.cos(down), reach * math.sin(down)))
    parts = [
        rod("c", (-0.012, 0, 0), (0.040, 0, 0), 0.0052, segments=14, bevel=0.0008),
        tube("c", [(0.036, 0, 0), (0.0465, 0, 0), (0.050, end.y * 0.14, end.z * 0.14), (0.050, end.y * 0.5, end.z * 0.5), (0.050, end.y * 0.94, end.z * 0.94)], 0.0052, sides=10, steps=4),
        lathe("c", [(0, -0.0065), (0.0075, -0.0060), (0.0085, -0.0045), (0.0085, 0.0045), (0.0075, 0.0060), (0.0040, 0.0062), (0.0036, 0.010)], 16, end, (0, math.pi / 2, 0), smooth_angle=40),
        lathe("c", [(0.0036, 0.0085), (0.0082, 0.0090), (0.0090, 0.0110), (0.0072, 0.0150), (0.0088, 0.0230), (0.0112, 0.0360), (0.0116, 0.0450), (0.0104, 0.0540), (0.0076, 0.0590), (0.0040, 0.0605)], 16, end, (0, math.pi / 2, 0), col=(0.085, 0.050, 0.055), smooth_angle=50),
        lathe("c", [(0.0046, 0.0600), (0.0044, 0.0622), (0, 0.0632)], 12, end, (0, math.pi / 2, 0), smooth_angle=50),
    ]
    ob = join(parts, "dyn_crank")
    lib.bpy.context.view_layer.update()
    lib.apply(ob, location=True)
    ob.location = CRANK
    return ob


# ---------------------------------------------------------------- horn

def spline(points, steps):
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1:i + 3]
        for s in range(steps):
            t = s / steps
            out.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return out + [pts[-2]]


class Axis:
    """The bent centre line of the horn, all in the YZ plane, addressed by arc length."""

    def __init__(self, points):
        self.p = spline(points, 24)
        self.s = [0.0]
        for a, b in zip(self.p, self.p[1:]):
            self.s.append(self.s[-1] + (b - a).length)
        self.length = self.s[-1]

    def at(self, s):
        i = max(0, min(len(self.p) - 2, next((k for k, v in enumerate(self.s) if v > s), len(self.s)) - 1))
        d = (self.p[i + 1] - self.p[i])
        return self.p[i] + d * ((s - self.s[i]) / d.length)

    def frame(self, s):
        t = (self.at(min(s, self.length) + 0.012) - self.at(max(0.0, min(s, self.length) - 0.012))).normalized()
        x = Vector((1, 0, 0))
        return self.at(s), x, t.cross(x).normalized(), t


def horn_skin(name, rings, shape, per, mat, tile, inward):
    """One side of the horn's sheet metal. The narrow neck uses half as many sides as the bell."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    sides = len(rings[0])
    coarse = next(i for i, (s, r) in enumerate(shape) if r > 0.060)
    verts = [[bm.verts.new(p) if i >= coarse or k % 2 == 0 else None for k, p in enumerate(ring)] for i, ring in enumerate(rings)]
    # Texture runs round the horn like the marks of a spinning lathe; whole repeats, so it closes without a seam.
    around = max(1, round(1.0 / tile))
    along = [0.0]
    for (s0, r0), (s1, r1) in zip(shape, shape[1:]):
        along.append(along[-1] + math.hypot(s1 - s0, r1 - r0) / tile)

    def face(*corners):
        if inward:
            corners = corners[::-1]
        f = bm.faces.new([verts[i][k % sides] for i, k in corners])
        f.smooth = True
        for loop, (i, k) in zip(f.loops, corners):
            loop[uv].uv = (k / sides * around, along[i])

    for i in range(len(rings) - 1):
        if i + 1 < coarse:
            for k in range(0, sides, 2):
                face((i, k), (i, k + 2), (i + 1, k + 2), (i + 1, k))
        elif i + 1 == coarse:
            for k in range(0, sides, 2):
                face((i, k), (i, k + 2), (i + 1, k + 1))
                face((i, k), (i + 1, k + 1), (i + 1, k))
                face((i, k + 2), (i + 1, k + 2), (i + 1, k + 1))
        else:
            for k in range(sides):
                face((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k))
    # Soldered seams between the petals stay crisp out to the edge.
    for i in range(coarse + 2, len(rings) - 1):
        for k in range(0, sides, per):
            bm.edges.get((verts[i][k], verts[i + 1][k])).smooth = False
    me = lib.bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return lib.new_object(name, me, mat)


def horn(add):
    axis = Axis([(0, 0.152, 1.034), (0, 0.158, 1.070), (0, 0.182, 1.125), (0, 0.192, 1.180), (0, 0.172, 1.236), (0, 0.120, 1.284), (0, 0.040, 1.322), (0, -0.060, 1.362), (0, -0.165, 1.404)])
    L = axis.length
    # (distance back from the mouth plane, radius)
    bell = [(L - 0.045, 0.0150), (0.545, 0.0160), (0.475, 0.0174), (0.405, 0.0197), (0.335, 0.0244), (0.265, 0.0333), (0.20, 0.0460), (0.140, 0.0650), (0.098, 0.0880), (0.064, 0.1190), (0.036, 0.1570), (0.014, 0.2000), (0.001, 0.2420), (0.000, 0.2660), (0.0055, 0.2790)]
    shape = [(L - p.x, p.y) for p in spline([(d, r, 0) for d, r in bell], 3)]
    per = 10
    sides = PETALS * per

    def surface(offset, first=0):
        rings = []
        for i in range(first, len(shape)):
            (s0, r0), (s1, r1) = shape[max(0, i - 1)], shape[min(len(shape) - 1, i + 1)]
            ds, dr = s1 - s0, r1 - r0
            n = math.hypot(ds, dr)
            ns, nr = -dr / n, ds / n                         # outward normal of the profile
            s, r = shape[i]
            grow = min(1.0, max(0.0, (r - 0.020) / 0.22))
            edge = max(0.0, (r - 0.15) / 0.13) ** 1.6
            ring = []
            for k in range(sides):
                u = (k % per) / per
                petal = math.sin(math.pi * u) ** 0.8
                swell = 0.021 * grow ** 0.9 * (petal - 0.55)
                rr = r * (1 + 0.085 * edge * (petal - 0.80)) + max(nr, 0) * swell + nr * offset
                a = math.tau * (k / sides) + math.pi / 2 + math.pi / PETALS
                c, x, y, t = axis.frame(s + ns * (swell + offset))
                ring.append(c + x * (rr * math.cos(a)) + y * (rr * math.sin(a)))
            rings.append(ring)
        return rings

    first = next(i for i, (s, r) in enumerate(shape) if r > 0.029)
    outer, inner = surface(0.0), surface(-0.0016, first)
    add(horn_skin("gr_horn", outer, shape, per, "iron", 0.09, False))
    add(horn_skin("gr_horn_inside", inner, shape[first:], per, "brass", 0.5, True))
    # The throat ends in the dark.
    c, x, y, t = axis.frame(shape[first][0] + 0.002)
    add(cyl("gr_throat", shape[first][1] - 0.0010, 0.001, c, t.to_track_quat("Z", "Y").to_euler(), "black", (0.3, 0.3, 0.3), segments=16, bevel=0.0002))
    # Rolled rim.
    edge = [(a + b) / 2 for a, b in zip(outer[-1], inner[-1])]
    add(tube("gr_horn_rim", edge, 0.0034, "brass", sides=5, closed=True, steps=1))
    # The horn plugs into a tapered elbow with a slim ferrule.
    c, x, y, t = axis.frame(0.050)
    q = t.to_track_quat("Z", "Y").to_euler()
    add(lathe("gr_ferrule", [(0.0150, -0.0075), (0.0182, -0.0070), (0.0192, -0.0055), (0.0182, -0.0040), (0.0176, 0.0030), (0.0186, 0.0045), (0.0186, 0.0060), (0.0172, 0.0072), (0.0150, 0.0074)], 24, c, q, smooth_angle=45))
    add(tube("gr_elbow", [axis.at(s) for s in (0.0, 0.016, 0.032, 0.046)], 0.0172, "brass", AGED, sides=18, steps=2, taper=lambda t: 1.0 - 0.10 * math.sin(math.pi * t)))
    # Carrying bracket: a flat cast bar from the back of the case to the swivel collar.
    path = spline([(0, 0.193, 0.842), (0, 0.196, 0.880), (0, 0.206, 0.935), (0, 0.213, 0.985), (0, 0.205, 1.022), (0, 0.187, 1.037), (0, 0.166, 1.0405)], 4)
    sections = []
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        n = d.cross(Vector((1, 0, 0)))
        k = i / (len(path) - 1)
        w, th = 0.017 - 0.006 * math.sin(math.pi * k) - 0.002 * k, 0.0055
        sections.append([p + Vector((sx * w * wx, 0, 0)) + n * th * wy for sx, wx, wy in ((-1, 0.8, -1), (1, 0.8, -1), (1, 1, -0.45), (1, 1, 0.45), (1, 0.8, 1), (-1, 0.8, 1), (-1, 1, 0.45), (-1, 1, -0.45))])
    add(loft("gr_bracket", sections, "bronze", smooth_angle=40))
    add(box("gr_bracket_foot", (0.056, 0.008, 0.050), (0, 0.187, 0.856), mat="bronze", bevel=0.003))
    for s in (-1, 1):
        add(sphere("gr_bracket_screw", 0.0042, (s * 0.021, 0.191, 0.856), segments=10, squash=(1, 0.6, 1)))
    neck = add(lathe("gr_swivel", [(0.0135, 0), (0.0135, 0.007)], 16, (PIVOT.x, PIVOT.y, PIVOT.z + 0.019), mat="bronze"))
    if neck.data.polygons[0].normal.dot(neck.data.polygons[0].center * Vector((1, 1, 0))) < 0:
        neck.data.flip_normals()
    add(lathe("gr_collar", [(0.0150, 0.0105), (0.0200, 0.0110), (0.0212, 0.0125), (0.0212, 0.0215), (0.0200, 0.0230), (0.0180, 0.0236), (0.0168, 0.0270), (0.0150, 0.0272)], 28, (PIVOT.x, PIVOT.y, PIVOT.z + 0.013), mat="bronze", smooth_angle=40))


def build():
    obs = []
    add = lambda o: (obs.append(o), o)[1]
    cabinet(add)
    turntable(add)
    horn(add)
    obs += record() + [tone_arm(), crank()]
    return obs
