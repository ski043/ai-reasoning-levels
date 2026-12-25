"""The world inside the glass: snow, spruces, a lamp, a visitor, and the cabin
seen from outside. All in the same coordinates as the room."""

import math
import random

from mathutils import Matrix, Vector

import geo
from geo import TAU, Needles, blob, box, cylinder, extrude, fbm, lathe, make, poly, sphere, surface, tube, lin
from interior import ANCHORS, HD, HW, H_EAVE, H_RIDGE, OCULUS, WIN_CX, WIN_HALF, WIN_RISE, WIN_SILL, WIN_SPRING, WIN_X0, WIN_X1, arch_y, roof_y

GLOBE_C = (0.0, 2.2, 0.0)   # centre of the glass, in room coordinates
GLOBE_R = 7.0
GROUND_R = math.sqrt(GLOBE_R ** 2 - GLOBE_C[1] ** 2)
WALL = 0.24                 # how far the logs stand out from the inner face

X = dict(atlas="ext")


def ground_height(x, z):
    """Gentle drifts, flat where the cabin stands."""
    cabin = max(abs(x) - (HW + 0.5), abs(z) - (HD + 0.5), 0.0)
    k = min(1.0, cabin / 1.4)
    edge = max(0.0, 1 - math.hypot(x, z) / GROUND_R)
    drift = (fbm((x * 0.55, z * 0.55, 1.7), 4) * 0.55 + 0.06) * k * min(1.0, edge * 5)
    return -0.06 + drift


def ground():
    rings, segments = 46, 132

    def top(u, v):
        a = u * TAU
        r = max(v, 0.0) * GROUND_R
        x, z = r * math.cos(a), -r * math.sin(a)
        return (x, ground_height(x, z), z)

    surface("ground", top, segments, rings, uv=(22, 6.5), wrap_u=True, mat="snow", group="ext", flip=False, **X)

    def under(u, v):
        a = u * TAU
        phi = v * math.pi / 2
        r = GROUND_R * math.cos(phi)
        y = -0.06 - math.sin(phi) * 1.9
        return (r * math.cos(a), y, -r * math.sin(a))

    surface("ground_under", under, segments, 10, uv=(22, 4), wrap_u=True, mat="snow", group="ext", flip=True, **X)


def log(name, a, b, radius=0.115, group="ext_shell", end_caps=True):
    tube(name, [a, b], radius, segments=12, caps=False, mat="logs", group=group, tex=1.0, **X)
    if end_caps:
        d = (Vector(b) - Vector(a)).normalized()
        for p, s in ((Vector(a), -1), (Vector(b), 1)):
            tube(f"{name}_end{s}", [tuple(p - d * 0.01 * s), tuple(p + d * 0.004 * s)], radius * 0.99, segments=12, mat="logend", group=group, **X)


def cabin_walls():
    r = random.Random(5)
    y = 0.09
    course = 0
    x_out, z_out = HW + WALL - 0.11, HD + WALL - 0.11
    while y < H_EAVE + 0.05:
        over = 0.34 + r.uniform(-0.05, 0.05)
        # back wall, leaving the window open
        if y + 0.1 < WIN_SILL - 0.06 or y - 0.1 > WIN_SPRING + WIN_RISE + 0.08:
            log(f"log_back_{course}", (-x_out - over, y, -z_out), (x_out + over, y, -z_out))
        else:
            reach = WIN_HALF + 0.12
            if y > WIN_SPRING:
                t = max(0.0, 1 - ((y - 0.1 - WIN_SPRING) / (WIN_RISE + 0.1)) ** 2)
                reach = (WIN_HALF + 0.12) * math.sqrt(t)
            log(f"log_back_l_{course}", (-x_out - over, y, -z_out), (WIN_CX - reach, y, -z_out))
            log(f"log_back_r_{course}", (WIN_CX + reach, y, -z_out), (x_out + over, y, -z_out))
        log(f"log_front_{course}", (-x_out - over, y, z_out), (x_out + over, y, z_out))
        y2 = y + 0.105
        log(f"log_left_{course}", (-x_out, y2, -z_out - over), (-x_out, y2, z_out + over))
        log(f"log_right_{course}", (x_out, y2, -z_out - over), (x_out, y2, z_out + over))
        y += 0.212
        course += 1
    # gables
    while y < H_RIDGE - 0.05:
        half = max(0.0, (H_RIDGE - y) / (H_RIDGE - H_EAVE) * HW) + 0.05
        if y > WIN_SPRING + WIN_RISE + 0.08 and half > 0.3:
            log(f"gable_back_{course}", (-half, y, -z_out), (half, y, -z_out), end_caps=False)
        ox, oy, orad = OCULUS
        if abs(y - oy) < orad + 0.1:
            reach = math.sqrt(max(0.0, (orad + 0.11) ** 2 - (y - oy) ** 2))
            if half > reach:
                log(f"gable_front_l_{course}", (-half, y, z_out), (ox - reach, y, z_out), end_caps=False)
                log(f"gable_front_r_{course}", (ox + reach, y, z_out), (half, y, z_out), end_caps=False)
        elif half > 0.15:
            log(f"gable_front_{course}", (-half, y, z_out), (half, y, z_out), end_caps=False)
        y += 0.212
        course += 1


def cabin_roof():
    slope = math.atan2(H_RIDGE - H_EAVE, HW)
    over_x, over_z = 0.5, 0.55
    z0, z1 = -HD - over_z, HD + over_z
    for sign in (-1, 1):
        def point(u, v, lift, sign=sign):
            # u: ridge → eave, v: along the ridge
            x = sign * u * (HW + over_x)
            y = H_RIDGE - u * (HW + over_x) * math.tan(slope) + 0.14 + lift
            return (x, y, z0 + v * (z1 - z0))

        def snow(u, v, sign=sign):
            lumps = fbm((u * 7 + sign * 3, v * 9, 0.4), 4) * 0.12
            rim = min(1.0, (1 - u) * 9, v * 14, (1 - v) * 14)
            droop = max(0.0, (u - 0.93) / 0.07) ** 2 * 0.09
            return point(u, v, 0.02 + 0.17 * max(0.0, rim) ** 0.45 + lumps * rim - droop, sign)

        surface(f"roof_snow_{sign}", snow, 30, 40, uv=(2, 3.2), mat="snow", group="ext_shell", flip=sign > 0, sharp=70, **X)
        surface(f"roof_under_{sign}", lambda u, v: point(u, v, -0.04), 8, 8, uv=(3, 5), mat="logs", group="ext_shell", flip=sign < 0, **X)
        eave = [point(1.0, i / 20, 0.0) for i in range(21)]
        tube(f"eave_board_{sign}", eave, 0.075, segments=8, mat="logs", group="ext_shell", **X)
        for end, z in (("a", z0), ("b", z1)):
            board = [point(i / 10, 0.0 if end == "a" else 1.0, 0.0) for i in range(11)]
            tube(f"gable_board_{sign}_{end}", board, 0.08, segments=8, mat="shutter", group="ext_shell", **X)
        # icicles
        r = random.Random(3 + sign)
        z = z0 + 0.1
        while z < z1 - 0.1:
            x, y, _ = point(1.0, 0.5, 0.0)
            length = r.uniform(0.05, 0.22)
            lathe(f"icicle_{sign}_{z:.2f}", [(0, -length), (0.008, -length * 0.55), (0.019, 0), (0, 0)], (x, y - 0.06, z), segments=6,
                  mat="ribbon_white", group="ext_shell", bake="vertex", atlas="ext")
            z += r.uniform(0.07, 0.2)

    # chimney above the fireplace
    r = random.Random(8)
    cx, cz = HW + 0.47, -0.1   # wholly outside the wall
    y = 0.0
    course = 0
    while y < 4.45:
        h = r.uniform(0.2, 0.27)
        for k, dz in enumerate((-0.2, 0.2)):
            shift = 0.06 if course % 2 else -0.06
            box(f"chimney_{course}_{k}", (0.52, h - 0.015, 0.4 + shift * (1 if k else -1)), (cx, y + h / 2, cz + dz + shift / 2),
                mat="stone", group="ext_shell", radius=0.035, tex=1.2, **X)
        y += h
        course += 1
    box("chimney_cap", (0.66, 0.1, 0.92), (cx, y + 0.05, cz), mat="stone", group="ext_shell", radius=0.03, tex=1.2, **X)
    geo.superellipsoid("chimney_snow", (0.62, 0.16, 0.86), (cx, y + 0.15, cz), e1=0.8, e2=0.35, nu=30, nv=12, mat="snow",
                       group="ext_shell", tex=0.8, **X)
    box("chimney_flue", (0.24, 0.24, 0.36), (cx, y + 0.24, cz), mat="brick", group="ext_shell", radius=0.02, tex=0.8, **X)
    ANCHORS["smoke"] = [cx, y + 0.38, cz]


def cabin_windows():
    from interior import sweep_rect
    z = -HD - WALL - 0.02
    arch = [(WIN_CX + (WIN_HALF + 0.07) * math.cos(math.pi - math.pi * i / 32),
             arch_y(WIN_CX - WIN_HALF * math.cos(math.pi * i / 32)) + 0.07 * math.sin(math.pi * i / 32)) for i in range(33)]
    outline = [(WIN_X0 - 0.07, WIN_SILL - 0.06)] + arch + [(WIN_X1 + 0.07, WIN_SILL - 0.06)]
    frame = sweep_rect("ext_frame", outline, 0.13, 0.09, z, mat="trim", closed=True, group="ext_shell")
    frame["atlas"] = "ext"
    for side, x in (("l", WIN_X0 - 0.42), ("r", WIN_X1 + 0.42)):
        box(f"shutter_{side}", (0.46, 1.3, 0.045), (x, 1.37, z - 0.02), mat="shutter", group="ext_shell", radius=0.012, **X)
        for k in range(8):
            box(f"louvre_{side}_{k}", (0.36, 0.05, 0.02), (x, 0.86 + k * 0.145, z - 0.05), rot=(0.35, 0, 0), mat="shutter",
                group="ext_shell", radius=0.006, seg=1, **X)
    box("window_box", (2.5, 0.14, 0.2), (WIN_CX, WIN_SILL - 0.16, z - 0.07), mat="shutter", group="ext_shell", radius=0.02, **X)
    geo.superellipsoid("window_box_snow", (2.46, 0.09, 0.2), (WIN_CX, WIN_SILL - 0.08, z - 0.07), e1=0.9, e2=0.15, nu=60, nv=10,
                       mat="snow", group="ext_shell", tex=0.8, **X)

    # round window, from outside
    ox, oy, orad = OCULUS
    circle = [(ox + (orad + 0.05) * math.cos(TAU * i / 40), oy + (orad + 0.05) * math.sin(TAU * i / 40)) for i in range(40)]
    ring = sweep_rect("ext_oculus", circle, 0.11, 0.08, HD + WALL, mat="trim", closed=True, group="ext_shell")
    ring["atlas"] = "ext"

    # front door face on the left wall, with a lantern and a wreath
    x = -HW - WALL - 0.02
    za, zb = 1.22, 2.22
    for i in range(5):
        box(f"ext_door_{i}", (0.06, 2.1, (zb - za) / 5 - 0.008), (x, 1.05, za + (zb - za) / 5 * (i + 0.5)), mat="shutter",
            group="ext_shell", radius=0.01, **X)
    box("ext_lintel", (0.1, 0.12, zb - za + 0.3), (x - 0.01, 2.17, (za + zb) / 2), mat="trim", group="ext_shell", radius=0.02, **X)
    geo.superellipsoid("ext_step", (0.5, 0.16, 1.5), (x - 0.22, 0.02, (za + zb) / 2), e1=0.4, e2=0.2, nu=30, nv=10, mat="stone",
                       group="ext", tex=1.2, **X)
    cylinder("ext_knob", 0.03, 0.05, (x - 0.03, 1.02, za + 0.14), rot=(0, 0, math.pi / 2), mat="brass", group="ext_shell", bake="vertex", atlas="ext")
    lantern("door_lantern", (x - 0.16, 1.72, zb + 0.22), hang=True, group="ext_shell")
    ANCHORS["doorLantern"] = [x - 0.16, 1.72, zb + 0.22]


def lantern(name, at, *, hang=False, group="ext"):
    x, y, z = at
    cylinder(f"{name}_base", 0.07, 0.025, (x, y - 0.1, z), top=0.085, mat="iron", group=group, bake="vertex", atlas="ext")
    cylinder(f"{name}_glass", 0.068, 0.17, (x, y - 0.075, z), top=0.092, mat="lantern_glow", group=group, bake="none", atlas="ext")
    for k in range(4):
        a = TAU * k / 4 + 0.4
        tube(f"{name}_bar{k}", [(x + 0.072 * math.cos(a), y - 0.08, z + 0.072 * math.sin(a)), (x + 0.096 * math.cos(a), y + 0.095, z + 0.096 * math.sin(a))],
             0.006, segments=4, mat="iron", group=group, bake="vertex", atlas="ext")
    lathe(f"{name}_cap", [(0.125, 0), (0.08, 0.045), (0.02, 0.085), (0, 0.13)], (x, y + 0.095, z), segments=14, mat="iron",
          group=group, bake="vertex", atlas="ext")
    if hang:
        tube(f"{name}_arm", [(x + 0.16, y + 0.3, z), (x + 0.03, y + 0.3, z), (x, y + 0.21, z)], 0.012, segments=6, mat="iron",
             group=group, bake="vertex", atlas="ext")


def spruce(name, x, z, height, seed, group="ext"):
    """Stylised layered spruce with snow lying on every tier."""
    r = random.Random(seed)
    base = ground_height(x, z) - 0.02
    cylinder(f"{name}_trunk", 0.055 * height / 2, height * 0.22, (x, base, z), mat="bark", group=group, tex=0.4, segments=9, **X)
    tiers = 6
    for t in range(tiers):
        f = t / tiers
        y0 = base + height * (0.14 + 0.72 * f)
        radius = height * 0.26 * (1 - f * 0.82)
        tall = height * 0.3 * (1 - f * 0.35)
        teeth = 11
        turn = r.uniform(0, TAU)

        def cone(u, v, y0=y0, radius=radius, tall=tall, turn=turn, lift=0.0, shrink=1.0):
            a = u * TAU + turn
            jag = 1 + 0.16 * math.cos(a * teeth) + 0.07 * math.sin(a * 5 + y0 * 9)
            rr = radius * (1 - v) * (jag if v < 0.5 else 1 + (jag - 1) * (1 - v) * 2) * shrink
            y = y0 + tall * v - 0.09 * radius * math.cos(a * teeth) * (1 - v) + lift
            return (x + rr * math.cos(a), y, z - rr * math.sin(a))

        green = lin(("#173d27", "#1d4a2e", "#153621")[t % 3])
        surface(f"{name}_tier_{t}", cone, 44, 4, uv=(1, 1), wrap_u=True, mat="needles", group=group, sharp=50, tint=green, **X)
        surface(f"{name}_snow_{t}", lambda u, v, c=cone: c(u, 0.22 + v * 0.78, lift=0.035, shrink=1.02), 44, 4, uv=(2, 1),
                wrap_u=True, mat="snow", group=group, sharp=60, **X)


def pines():
    for i, (x, z, h) in enumerate((
            (-2.75, -4.75, 2.9), (-0.55, -5.85, 1.5), (2.3, -5.0, 3.0), (3.85, -3.65, 2.2), (-4.55, -3.0, 3.3), (1.2, -6.1, 1.1),
            (-1.9, -5.95, 1.3), (-5.35, -0.3, 2.4), (-4.9, 3.0, 2.0), (-2.6, 5.2, 2.5), (1.6, 5.6, 1.7), (3.6, 4.4, 3.1),
            (5.15, 1.7, 2.3), (5.2, -1.6, 2.8), (4.45, 3.1, 1.2), (-5.7, 1.6, 1.4))):
        spruce(f"spruce_{i}", x, z, h, 100 + i)


def lamp_post():
    x, z = -1.5, -4.15
    base = ground_height(x, z)
    lathe("post", [(0, 0), (0.13, 0), (0.11, 0.08), (0.045, 0.16), (0.038, 0.9), (0.052, 0.95), (0.03, 1.0), (0.028, 1.66), (0.06, 1.7), (0, 1.7)],
          (x, base, z), segments=14, mat="iron", group="ext", bake="vertex", atlas="ext")
    lantern("post_lantern", (x, base + 1.82, z))
    geo.superellipsoid("post_snow", (0.18, 0.06, 0.18), (x, base + 2.05, z), e1=0.9, e2=1.0, nu=18, nv=8, mat="snow", group="ext", tex=0.5, **X)
    ANCHORS["lampPost"] = [x, base + 1.82, z]
    ring = [(x + 0.06 * math.cos(TAU * i / 16), base + 1.52, z + 0.06 * math.sin(TAU * i / 16)) for i in range(16)]
    tube("post_wreath", ring, 0.03, segments=6, closed=True, mat="needles", group="ext", bake="vertex", atlas="ext", tint=lin("#1d4a2a"))
    sphere("post_bow", 0.035, (x, base + 1.46, z + 0.07), mat="ribbon_red", group="ext", bake="vertex", atlas="ext", segments=10, rings=7)


def reindeer():
    """He has come to look in at the window."""
    x, z = 0.62, -4.0
    base = ground_height(x, z)
    brown, dark, cream = lin("#7a4f30"), lin("#4a2e1c"), lin("#dcc6a2")
    yaw = -0.38
    m = Matrix.Translation(Vector((x, base, z))) @ Matrix.Rotation(yaw, 4, "Y")

    def at(px, py, pz):
        return tuple(m @ Vector((px, py, pz)))

    def coat(co):
        local = m.inverted() @ co
        color = Vector(brown)
        if local.y < 0.14:
            color = Vector(dark)
        elif (local.z > 0.3 and local.y < 0.86 and abs(local.x) < 0.11) or (local.z > 0.74 and local.y < 1.29) or (local.z < -0.45 and local.y > 0.72):
            color = Vector(cream)
        return tuple(color * (1 + fbm((co.x * 2, co.y * 2, co.z * 2), 3, 6) * 0.3))

    parts = [(at(0, 0.82, -0.08), (0.23, 0.24, 0.45), (0, yaw, 0)), (at(0, 0.86, 0.2), (0.21, 0.23, 0.22), (0, yaw, 0)),
             (at(0, 1.05, 0.38), (0.12, 0.24, 0.12), (0.55, yaw, 0)), (at(0, 1.22, 0.48), (0.1, 0.17, 0.1), (0.6, yaw, 0)),
             (at(0, 1.38, 0.57), (0.125, 0.12, 0.15), (0, yaw, 0)), (at(0, 1.32, 0.72), (0.075, 0.072, 0.13), (0.2, yaw, 0)),
             (at(0, 0.93, -0.52), (0.06, 0.1, 0.07), (0, yaw, 0))]
    for sx in (-0.14, 0.14):
        for sz, bend in ((0.24, 0.0), (-0.36, -0.12)):
            parts.append((at(sx, 0.56, sz + bend * 0.3), (0.065, 0.24, 0.085), (0, yaw, 0)))
            parts.append((at(sx, 0.24, sz + bend), (0.04, 0.24, 0.042), (0, yaw, 0)))
            parts.append((at(sx, 0.04, sz + bend), (0.055, 0.05, 0.065), (0, yaw, 0)))
    blob("reindeer_body", parts, voxel=0.028, smooth_iterations=5, decimate=0.55, mat="fur", group="ext", atlas="ext", tint_fn=coat)
    for side in (-1, 1):
        lathe(f"deer_ear_{side}", [(0.035, -0.03), (0.032, 0.02), (0.012, 0.075), (0, 0.085)], at(side * 0.13, 1.46, 0.5), segments=9,
              rot=(0, yaw, -side * 0.9), scale=(1, 1, 0.45), mat="fur", group="ext", bake="vertex", atlas="ext", tint=brown)
        sphere(f"deer_eye_{side}", 0.022, at(side * 0.092, 1.415, 0.67), mat="black", group="ext", bake="vertex", atlas="ext", segments=10, rings=7)
        beam = [at(side * 0.06, 1.47, 0.55), at(side * 0.16, 1.66, 0.48), at(side * 0.3, 1.82, 0.46), at(side * 0.4, 1.98, 0.52)]
        tube(f"antler_{side}", beam, lambda s: 0.024 * (1 - s) + 0.008, segments=7, mat="antler", group="ext", bake="vertex", atlas="ext")
        for k, (start, end) in enumerate(((1, (0.14, 1.83, 0.62)), (2, (0.26, 2.02, 0.38)), (0, (0.07, 1.62, 0.7)))):
            a = beam[start]
            b = at(side * end[0], end[1], end[2])
            mid = tuple((Vector(a) + Vector(b)) / 2 + Vector((0, 0.03, 0)))
            tube(f"tine_{side}_{k}", [a, mid, b], lambda s: 0.016 * (1 - s) + 0.006, segments=6, mat="antler", group="ext", bake="vertex", atlas="ext")
    sphere("deer_nose", 0.038, at(0, 1.325, 0.85), mat="nose", group="ext", bake="none", atlas="ext", segments=14, rings=10)
    ANCHORS["deerNose"] = list(at(0, 1.325, 0.87))
    collar = [at(0.12 * math.cos(TAU * i / 24), 1.05 + 0.075 * math.sin(TAU * i / 24), 0.38 + 0.115 * math.sin(TAU * i / 24)) for i in range(24)]
    tube("deer_collar", collar, 0.018, segments=7, closed=True, mat="ribbon_red", group="ext", bake="vertex", atlas="ext")
    sphere("deer_bell", 0.038, at(0, 0.945, 0.51), mat="brass", group="ext", bake="vertex", atlas="ext", segments=14, rings=10)


def snowman():
    x, z = -4.55, 4.0
    base = ground_height(x, z)
    for i, (y, r) in enumerate(((0.3, 0.38), (0.82, 0.27), (1.2, 0.19))):
        sphere(f"snowman_{i}", r, (x, base + y, z), mat="snow", group="ext", segments=28, rings=18, tex=0.8, **X)
    lathe("snowman_nose", [(0.03, 0), (0, 0.19)], (x + 0.16, base + 1.21, z - 0.09), segments=9, rot=(-0.4, 0, -1.55), mat="carrot", group="ext", bake="vertex", atlas="ext")
    for dy, dz in ((1.27, -0.14), (1.27, -0.0)):
        sphere(f"snowman_eye_{dz}", 0.022, (x + 0.165, base + dy, z + dz), mat="coal", group="ext", bake="vertex", atlas="ext", segments=8, rings=6)
    cylinder("snowman_hat_brim", 0.2, 0.025, (x, base + 1.34, z), mat="coal", group="ext", bake="vertex", atlas="ext", segments=24)
    cylinder("snowman_hat", 0.125, 0.2, (x, base + 1.36, z), mat="coal", group="ext", bake="vertex", atlas="ext", segments=24, bevel=0.01)
    scarf = [(x + 0.2 * math.cos(TAU * i / 24), base + 1.04, z + 0.2 * math.sin(TAU * i / 24)) for i in range(24)]
    tube("snowman_scarf", scarf, 0.045, segments=8, closed=True, mat="ribbon_red", group="ext", bake="vertex", atlas="ext")
    for side in (-1, 1):
        tube(f"snowman_arm_{side}", [(x, base + 0.88, z + side * 0.24), (x + 0.05, base + 1.02, z + side * 0.52), (x + 0.03, base + 1.2, z + side * 0.66)],
             0.016, segments=5, mat="bark", group="ext", bake="vertex", atlas="ext")


def fence_and_sled():
    pts = [(-5.6, -1.9), (-4.85, -3.45), (-3.65, -4.6), (-2.1, -5.35)]
    for i, (x, z) in enumerate(pts):
        base = ground_height(x, z)
        box(f"fence_post_{i}", (0.09, 0.66, 0.09), (x, base + 0.3, z), mat="logs", group="ext", radius=0.02, **X)
        geo.superellipsoid(f"fence_cap_{i}", (0.13, 0.07, 0.13), (x, base + 0.66, z), e1=0.9, e2=0.6, nu=14, nv=8, mat="snow", group="ext", tex=0.5, **X)
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        for y in (0.26, 0.48):
            log_a = (x0, ground_height(x0, z0) + y, z0)
            log_b = (x1, ground_height(x1, z1) + y, z1)
            tube(f"fence_rail_{x0}_{y}", [log_a, log_b], 0.03, segments=8, mat="logs", group="ext", **X)
    # sled by the front of the cabin
    x, z = -1.9, 4.3
    base = ground_height(x, z) + 0.02
    for side in (-0.19, 0.19):
        runner = [(x - 0.5, base + 0.02, z + side), (x + 0.3, base + 0.02, z + side), (x + 0.48, base + 0.08, z + side),
                  (x + 0.52, base + 0.2, z + side), (x + 0.44, base + 0.25, z + side)]
        tube(f"runner_{side}", runner, 0.022, segments=8, mat="ribbon_red", group="ext", bake="vertex", atlas="ext")
        for dx in (-0.32, 0.18):
            tube(f"strut_{side}_{dx}", [(x + dx, base + 0.02, z + side), (x + dx, base + 0.19, z + side)], 0.016, segments=6, mat="iron", group="ext", bake="vertex", atlas="ext")
    for k in range(4):
        box(f"sled_slat_{k}", (0.82, 0.025, 0.085), (x - 0.08, base + 0.2, z - 0.15 + k * 0.1), mat="logs", group="ext", radius=0.008, **X)
    present("sled_gift", (0.26, 0.22, 0.26), (x - 0.2, base + 0.32, z), 0.3, 0, "ribbon_gold")
    present("sled_gift2", (0.2, 0.16, 0.2), (x + 0.14, base + 0.29, z), -0.2, 1, "ribbon_red")


def present(name, size, at, yaw, paper, ribbon):
    from interior import present as indoor
    before = len(geo.OBJECTS)
    indoor(name, size, at, yaw, paper, ribbon, "ext")
    for obj in geo.OBJECTS[before:]:
        obj["atlas"] = "ext"
        if obj["mat"] == "wrap":
            obj["bake"] = "vertex"


def footprints():
    """Somebody walked from the path to the window, and not away again."""
    spots = []
    r = random.Random(66)
    px, pz = -5.6, 2.2
    x, z = -3.75, 1.72
    for i in range(14):
        t = i / 13
        fx = x + (px - x) * t
        fz = z + (pz - z) * t + (0.09 if i % 2 else -0.09)
        spots.append([fx, ground_height(fx, fz) + 0.012, fz, 1.62 + r.uniform(-0.1, 0.1)])
    ANCHORS["footprints"] = spots


def build():
    ground()
    cabin_walls()
    cabin_roof()
    cabin_windows()
    pines()
    lamp_post()
    reindeer()
    snowman()
    fence_and_sled()
    footprints()
    ANCHORS["shell_globe"] = {"c": list(GLOBE_C), "r": GLOBE_R, "ground": GROUND_R}
