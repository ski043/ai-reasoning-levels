"""A three-inch refractor on a walnut field tripod, looking out through the glass (+Y) and slightly down;
the eyepiece waits at -Y, 1.45 m above the floor."""
import math

from lib import box, loft, torus, tube, uv_box
from mathutils import Matrix, Vector
from props.console import OLD_BRASS, bolts, flip, lathe, moulding, ribbed, seat

DIP = 8                                         # degrees below the horizon
KNUCKLE = Vector((0, 0, 1.284))                 # tilting joint, above the middle of the tripod
DROP = 0.075                                    # from the optical axis to the joint
# Tube frame: local z runs along the optical axis towards the objective, local y points down.
TUBE = Matrix.Translation(KNUCKLE) @ Matrix.Rotation(math.radians(-90 - DIP), 4, "X") @ Matrix.Translation((0, -DROP, 0))
ACROSS = Matrix.Rotation(math.pi / 2, 4, "Y")   # turns a lathe's axis to local x
DOWN = Matrix.Rotation(-math.pi / 2, 4, "X")    # turns a lathe's axis to local y (down, in the tube frame)
UPWARD = Matrix.Rotation(math.pi / 2, 4, "X")

LEG_TOP, LEG_FOOT, FOOT_R = 1.188, 0.0, 0.52
HINGE_R = 0.060
LENS = (0.25, 0.32, 0.38)


def batten(name, stations, chamfer=0.003, mat="walnut", col=(1, 1, 1)):
    """Chamfered stick along z. stations: (z, x of the centre, width in x, depth in y)."""
    sections = []
    for i, (z, x, w, d) in enumerate(stations):
        c = chamfer
        ends = ((z, 0.0),) if 0 < i < len(stations) - 1 else ((z, c), (z + c, 0)) if i == 0 else ((z - c, 0), (z, c))
        for zz, s in ends:
            a, b = w / 2 - s, d / 2 - s
            sections.append([(x + px, py, zz) for px, py in ((a - c, -b), (a, c - b), (a, b - c), (a - c, b), (c - a, b), (-a, b - c), (-a, c - b), (c - a, -b))])
    return uv_box(loft(name, sections, mat, col, smooth_angle=50), tile=0.45, grain=2)


def knob(r, h, m, teeth=20, col=(1, 1, 1)):
    """Knurled thumb knob with a domed face, sitting on local z = 0 of `m`."""
    return seat(m,
                ribbed("tel_knob", [(r * 0.70, h * 0.16, 0), (r, h * 0.28, r * 0.08), (r, h * 0.80, r * 0.08), (r * 0.92, h * 0.90, 0)], teeth, [(0, 0), (0.5, 1)], col=col, smooth_angle=20),
                lathe("tel_knob_face", [(r * 0.92, h * 0.90), (r * 0.60, h * 0.99), (0, h * 1.02)], max(12, teeth), col=col, smooth_angle=40),
                flip(lathe("tel_knob_neck", [(r * 0.55, -0.001), (r * 0.55, h * 0.16), (r * 0.70, h * 0.16)], 8, col=col)))


def optics():
    seg = 40
    obs = [
        uv_box(lathe("tel_barrel", [(0.0370, -0.150), (0.0370, 0.345)], seg, mat="walnut"), tile=0.45, grain=2),
        lathe("tel_leather", [(0.0365, 0.092), (0.0388, 0.0925), (0.0394, 0.0940), (0.0394, 0.2960), (0.0388, 0.2975), (0.0365, 0.298)], seg, mat="leather", col=(0.50, 0.46, 0.46)),
        # Objective cell and the dew hood that slides over it.
        flip(lathe("tel_cell", [(0.0365, 0.340), (0.0395, 0.340), (0.0403, 0.3412), (0.0403, 0.3505), (0.0396, 0.366), (0.0440, 0.3675), (0.0448, 0.3690)], seg)),
        ribbed("tel_cell_grip", [(0.0436, 0.3680, 0), (0.0454, 0.3695, 0.0010), (0.0454, 0.3785, 0.0010), (0.0440, 0.3800, 0)], 64, [(0, 0), (0.5, 1)], smooth_angle=20),
        lathe("tel_hood", [(0.0442, 0.3795), (0.0442, 0.5015), (0.0458, 0.5025), (0.0467, 0.5050), (0.0462, 0.5075), (0.0446, 0.5085), (0.0430, 0.5074), (0.0424, 0.5040)], seg),
        flip(lathe("tel_hood_inside", [(0.0426, 0.5045), (0.0424, 0.4180), (0.0395, 0.4170), (0.0395, 0.4100), (0, 0.4100)], 32, mat="black")),
        lathe("tel_objective", [(0.0394, 0.4140), *((0.0394 * math.cos(a), 0.4140 + 0.0070 * math.sin(a)) for a in (math.pi / 2 * i / 4 for i in range(1, 4))), (0, 0.4210)], 32, mat="glass", col=LENS, smooth_angle=60),
        # Barrel end ring, then three draw tubes, each in a beaded collar.
        lathe("tel_tail_ring", [(0.0365, -0.146), (0.0392, -0.146), (0.0400, -0.1472), (0.0400, -0.1540), (0.0390, -0.1552), (0.0390, -0.1720), (0.0374, -0.1768), (0.0340, -0.1792), (0.0300, -0.1800)], seg),
        lathe("tel_draw_1", [(0.0305, -0.172), (0.0305, -0.325)], 40),
        lathe("tel_draw_2", [(0.0258, -0.320), (0.0258, -0.440)], 36, col=OLD_BRASS),
        lathe("tel_draw_3", [(0.0212, -0.435), (0.0212, -0.538)], 32),
    ]
    for r, inner, z in ((0.0305, 0.0258, -0.320), (0.0258, 0.0212, -0.435)):
        obs.append(lathe("tel_collar_bead", [(r - 0.0003, z + 0.0125), (r + 0.0016, z + 0.0105), (r + 0.0016, z + 0.0065), (r + 0.0004, z + 0.0050), (r + 0.0006, z - 0.0002)], 32))
        obs.append(lathe("tel_collar", [(r + 0.0008, z), (r + 0.0014, z - 0.0030), (r + 0.0006, z - 0.0070), (inner + 0.0020, z - 0.0090), (inner - 0.0005, z - 0.0100)], 32))
    # Eyepiece: brass drum and a turned black eyecup with the eye lens at the bottom of its hollow.
    obs += [
        lathe("tel_eye_drum", [(0.0208, -0.5300), (0.0232, -0.5310), (0.0238, -0.5325), (0.0238, -0.5400), (0.0228, -0.5412), (0.0186, -0.5425), (0.0186, -0.5690), (0.0194, -0.5700), (0.0194, -0.5745), (0.0150, -0.5755)], 32),
        lathe("tel_eyecup", [(0.0170, -0.5750), (0.0178, -0.5790), (0.0205, -0.5860), (0.0228, -0.5945), (0.0229, -0.5985), (0.0210, -0.6005), (0.0188, -0.5985), (0.0120, -0.5900), (0.0078, -0.5870), (0, -0.5868)], 36, mat="black", smooth_angle=50),
        lathe("tel_eye_lens", [(0.0080, -0.5872), (0.0062, -0.5886), (0.0034, -0.5894), (0, -0.5897)], 16, mat="glass", col=LENS, smooth_angle=60),
    ]
    # Rack-and-pinion focuser under the tail ring.
    obs += seat(Matrix.Translation((0, 0.0430, -0.1640)), box("tel_pinion_box", (0.030, 0.016, 0.022), mat="brass", col=OLD_BRASS, bevel=0.003))
    obs += seat(Matrix.Translation((0, 0.0460, -0.1640)) @ ACROSS, lathe("tel_pinion", [(0.0036, -0.044), (0.0036, 0.044)], 12, col=OLD_BRASS))
    for s in (-1, 1):
        obs += knob(0.0145, 0.0150, Matrix.Translation((s * 0.0360, 0.0460, -0.1640)) @ Matrix.Rotation(s * math.pi / 2, 4, "Y"), teeth=26)
    return seat(TUBE, *obs)


def finder():
    obs = [lathe("tel_finder", [(0.0040, -0.1500), (0.0086, -0.1500), (0.0092, -0.1490), (0.0092, -0.1400), (0.0074, -0.1385), (0.0074, -0.1180), (0.0072, 0.0350), (0.0098, 0.0420), (0.0106, 0.0425), (0.0106, 0.0640), (0.0100, 0.0650), (0.0088, 0.0645), (0.0086, 0.0540)], 18, (0, -0.0630, 0)),
           lathe("tel_finder_glass", [(0.0088, 0.0530), (0.0050, 0.0552), (0, 0.0558)], 20, (0, -0.0630, 0), mat="glass", col=LENS, smooth_angle=60),
           lathe("tel_finder_dark", [(0.0088, 0.0520), (0, 0.0520)], 16, (0, -0.0630, 0), mat="black"),
           lathe("tel_finder_eye", [(0.0042, -0.1495), (0, -0.1493)], 12, (0, -0.0630, 0), mat="black")]
    for z in (-0.092, 0.004):
        obs.append(torus("tel_finder_ring", 0.0092, 0.0022, (0, -0.0630, z), segments=16, sides=5))
        obs += seat(Matrix.Translation((0, -0.0365, z)) @ UPWARD, lathe("tel_finder_post", [(0.0095, -0.0010), (0.0095, 0.0014), (0.0050, 0.0030), (0.0036, 0.0060), (0.0036, 0.0170)], 14))
    return seat(TUBE, *obs)


def cradle():
    """Two hinged rings on a bar, the bar on a tilting knuckle, the knuckle on a turning post."""
    obs = []
    for z in (-0.055, 0.055):
        obs.append(lathe("tel_ring", [(0.0368, z - 0.0080), (0.0398, z - 0.0080), (0.0406, z - 0.0068), (0.0406, z + 0.0068), (0.0398, z + 0.0080), (0.0368, z + 0.0080)], 32))
        # Split lugs with a clamping screw on the side.
        obs.append(box("tel_ring_lug", (0.011, 0.011, 0.0125), (0.0440, 0, z), mat="brass", bevel=0.0018))
        obs += seat(Matrix.Translation((0.0452, -0.0050, z)) @ UPWARD, *knob(0.0062, 0.0090, Matrix.Identity(4), teeth=10))
    obs.append(box("tel_saddle", (0.026, 0.0110, 0.150), (0, 0.0445, 0), mat="brass", col=OLD_BRASS, bevel=0.0025, grain=2))
    # Tongue: round at the joint, broad at the bar.
    r = 0.0175
    outline = [(-0.027, 0.048), *((-r * math.cos(a), DROP + r * math.sin(a)) for a in (math.pi * i / 12 for i in range(13))), (0.027, 0.048)]
    tongue = loft("tel_tongue", [[(x, y, z) for z, y in outline] for x in (-0.006, 0.006)], "brass", smooth_angle=35)
    obs.append(tongue)
    seat(TUBE, *obs)

    zb = 1.2300
    fork = [(-0.0185, zb), (0.0185, zb), *((r * math.cos(a), KNUCKLE.z + r * math.sin(a)) for a in (math.pi * i / 12 for i in range(13)))]
    for s in (-1, 1):
        x0, x1 = sorted((s * 0.0068, s * 0.0138))
        obs.append(loft("tel_fork", [[(x, y, z) for y, z in fork] for x in (x0, x1)], "brass", OLD_BRASS, smooth_angle=35))
    obs += knob(0.0155, 0.0170, Matrix.Translation(KNUCKLE + Vector((0.0136, 0, 0))) @ ACROSS, teeth=24)
    obs.append(bolts("tel_joint_bolt", 0.0085, 0.0065, [(Matrix.Translation(KNUCKLE - Vector((0.0136, 0, 0))) @ Matrix.Rotation(-math.pi / 2, 4, "Y"), 0.3)]))
    obs.append(lathe("tel_turntable", [(0, 1.2325), (0.0235, 1.2325), (0.0250, 1.2310), (0.0250, 1.2250), (0.0235, 1.2235), (0.0205, 1.2230), (0.0205, 1.2190)], 28))
    return obs


def tripod():
    obs = [
        lathe("tel_crown", [(0.0200, 1.2195), (0.0450, 1.2195), (0.0480, 1.2175), (0.0485, 1.2140), (0.0470, 1.2110), (0.0410, 1.2090), (0.0365, 1.2030), (0.0360, 1.1690), (0.0200, 1.1660), (0.0130, 1.1620), (0.0120, 1.1560), (0.0160, 1.1500), (0.0165, 1.1440), (0.0130, 1.1385), (0.0060, 1.1360), (0, 1.1355)], 28, col=OLD_BRASS),
    ]
    run, fall = FOOT_R - HINGE_R, LEG_TOP - LEG_FOOT
    length = math.hypot(run, fall)
    for k in range(3):
        around = Matrix.Rotation(math.pi / 2 + k * math.tau / 3, 4, "Z")
        # Leg frame: z down the leg, x across it, y outwards and up.
        z = Vector((run, 0, -fall)) / length
        x = Vector((0, 1, 0))
        y = z.cross(x)
        leg = around @ Matrix.Translation((HINGE_R, 0, LEG_TOP)) @ Matrix((x, y, z)).transposed().to_4x4()
        obs += seat(around, box("tel_lug", (0.040, 0.0350, 0.026), (0.0490, 0, LEG_TOP), mat="brass", col=OLD_BRASS, bevel=0.004))

        parts = []
        for s in (-1, 1):
            parts.append(batten("tel_stave", [(-0.022, s * 0.0265, 0.0150, 0.0280), (0.30, s * 0.0235, 0.0150, 0.0280), (0.720, s * 0.0185, 0.0140, 0.0260)]))
            parts += seat(Matrix.Translation((s * 0.0336, 0, 0)) @ Matrix.Rotation(s * math.pi / 2, 4, "Y"), bolts("tel_hinge_bolt", 0.0078, 0.0055, [((0, 0, 0), 0.2 * s + k)], washer=False))
        parts += seat(Matrix.Rotation(math.pi / 2, 4, "Y"), lathe("tel_hinge_pin", [(0.0040, -0.030), (0.0040, 0.030)], 10))
        parts.append(batten("tel_shin", [(0.470, 0, 0.0210, 0.0230), (1.190, 0, 0.0170, 0.0180)]))
        # Brass shoe that guides the top of the shin, sleeve with thumb screw that locks it.
        parts += seat(Matrix.Translation((0, 0, 0.470)), moulding("tel_guide", 0.0610, 0.0310, 0.004, [(-0.0008, 0), (0, 0.0008), (0, 0.0212), (-0.0008, 0.022)], n=2, caps=True, col=OLD_BRASS))
        parts += seat(Matrix.Translation((0, 0, 0.690)), moulding("tel_sleeve", 0.0560, 0.0310, 0.004, [(-0.0010, 0), (0, 0.0010), (0, 0.0370), (-0.0010, 0.038)], n=2, caps=True))
        parts += knob(0.0125, 0.0190, Matrix.Translation((0, 0.0150, 0.709)) @ DOWN, teeth=16)
        parts.append(lathe("tel_ferrule", [(0.0095, 1.140), (0.0145, 1.140), (0.0152, 1.1412), (0.0152, 1.150), (0.0142, 1.1512), (0.0138, 1.185), (0.0095, 1.232), (0.0106, 1.2350), (0.0106, 1.2395), (0.0068, 1.2420), (0.0046, length - 0.0080), (0.0028, length - 0.0018), (0, length - 0.0006)], 12))
        seat(leg, *parts)
        obs += parts

        # Spreader: a rod from each sleeve to a ring in the middle.
        z_at = 0.790
        shin = leg @ Vector((0, -0.0095, z_at))
        flat = Matrix.Rotation(-(math.pi / 2 + k * math.tau / 3), 4, "Z") @ shin
        inner = around @ Vector((0.0225, 0, flat.z - 0.030))
        obs.append(tube("tel_stay", [inner, shin], 0.0036, sides=8, steps=1, col=OLD_BRASS))
        obs += seat(leg, moulding("tel_stay_clip", 0.0238, 0.0245, 0.003, [(-0.0008, z_at - 0.0080), (0, z_at - 0.0072), (0, z_at + 0.0072), (-0.0008, z_at + 0.0080)], n=2, caps=True))
        hub_z = flat.z - 0.030
    obs.append(lathe("tel_stay_hub", [(0, hub_z + 0.0090), (0.0060, hub_z + 0.0088), (0.0080, hub_z + 0.0070), (0.0235, hub_z + 0.0065), (0.0250, hub_z + 0.0050), (0.0250, hub_z - 0.0050), (0.0235, hub_z - 0.0065), (0.0090, hub_z - 0.0070), (0.0070, hub_z - 0.0130), (0, hub_z - 0.0150)], 18))
    return obs


def lens_cap():
    """The lens cap, left dangling from the hood on its cord."""
    tie = TUBE @ Vector((0.0, 0.0445, 0.4025))
    top = tie - Vector((0.0, 0.0, 0.105))
    cap = lathe("tel_cap", [(0, 0.0130), (0.0100, 0.0128), (0.0110, 0.0118), (0.0400, 0.0112), (0.0452, 0.0100), (0.0468, 0.0075), (0.0468, -0.0060), (0.0455, -0.0060), (0.0450, 0.0070), (0, 0.0080)], 28, smooth_angle=30)
    hang = Matrix.Translation(top - Vector((0, 0, 0.0480))) @ Matrix.Rotation(math.radians(24), 4, "Z") @ Matrix.Rotation(math.radians(86), 4, "X")
    cord = [tie + Vector((0.0015, 0, 0.002)), tie - Vector((0.002, 0.001, 0.035)), tie - Vector((-0.0015, 0.0, 0.075)), top + Vector((0, 0, -0.004))]
    return [*seat(hang, cap), tube("tel_cord", cord, 0.0013, "leather", (0.5, 0.45, 0.4), sides=5, steps=4), *seat(TUBE, torus("tel_cord_loop", 0.0446, 0.0014, (0, 0, 0.4025), mat="leather", col=(0.5, 0.45, 0.4), segments=28, sides=4))]


def build():
    return optics() + finder() + cradle() + tripod() + lens_cap()
