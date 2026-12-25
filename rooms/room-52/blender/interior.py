"""The room. Y is up, +z is towards the door end, the window is at -z.

Also fills ANCHORS: named places the engine needs (hotspots, things it draws
itself, colliders for walking).
"""

import math
import random

from mathutils import Matrix, Vector

import geo
from geo import (TAU, Needles, blob, box, cylinder, displace, extrude, fbm, lathe, make, poly,
                 rounded_box, set_tint, sphere, superellipsoid, surface, tube, xform, lin)

HW, HD = 3.2, 2.8            # half width (x) and depth (z)
H_EAVE, H_RIDGE = 2.55, 3.75
WAIN = 1.0                   # top of the wood panelling

WIN_X0, WIN_X1 = -1.25, 1.05
WIN_CX = (WIN_X0 + WIN_X1) / 2
WIN_HALF = (WIN_X1 - WIN_X0) / 2
WIN_SILL, WIN_SPRING, WIN_RISE = 0.72, 2.0, 0.62

OCULUS = (0.0, 3.02, 0.26)   # round attic window in the front gable

FIRE_Z = -0.1                # centre line of the fireplace
TABLE = (0.65, -0.1)         # the snow globe table
TABLE_TOP = 0.762
GLOBE_CENTRE = (TABLE[0], 1.09, TABLE[1])
GLOBE_RADIUS = 0.25

ANCHORS = {"hotspots": {}, "colliders": []}

rng = random.Random(52)


def roof_y(x):
    return H_RIDGE - abs(x) / HW * (H_RIDGE - H_EAVE)


def arch_y(x, grow=0.0):
    t = (x - WIN_CX) / (WIN_HALF + grow)
    return WIN_SPRING + (WIN_RISE + grow) * math.sqrt(max(0.0, 1 - t * t))


def hotspot(name, centre, size):
    ANCHORS["hotspots"][name] = {"c": list(centre), "s": list(size)}


def collider(x0, z0, x1, z1):
    ANCHORS["colliders"].append([x0, z0, x1, z1])


def linspace(a, b, n):
    return [a + (b - a) * i / (n - 1) for i in range(n)]


# ──────────────────────────────── shell ──────────────────────────────────────

def strip(name, xs, low, high, plane, *, facing, axis="z", mat, tex, group="shell"):
    """A wall slice between two curves, sampled along the wall."""
    verts, faces = [], []
    for x0, x1 in zip(xs, xs[1:]):
        a0, b0 = low(x0), high(x0)
        a1, b1 = low(x1), high(x1)
        if axis == "z":
            quad = [(x0, a0, plane), (x1, a1, plane), (x1, b1, plane), (x0, b0, plane)]
            if facing < 0:
                quad.reverse()
        else:
            quad = [(plane, a0, x0), (plane, a1, x1), (plane, b1, x1), (plane, b0, x0)]
            if facing > 0:
                quad.reverse()
        if max(b0 - a0, b1 - a1) < 1e-4:
            continue
        base = len(verts)
        verts += quad
        faces.append([base, base + 1, base + 2, base + 3])
    obj = poly(name, verts, faces, mat=mat, tex=tex, group=group)
    geo.weld(obj)
    return obj


def quad(name, points, towards, *, mat, tex, group="shell", rotate=False, **kw):
    """One flat face, wound so it looks at `towards`."""
    a, b, c = Vector(points[0]), Vector(points[1]), Vector(points[2])
    normal = (b - a).cross(c - a)
    centre = sum((Vector(p) for p in points), Vector()) / len(points)
    face = list(range(len(points)))
    if normal.dot(Vector(towards) - centre) < 0:
        face.reverse()
    return poly(name, points, [face], mat=mat, tex=tex, group=group, rotate=rotate, **kw)


def walls():
    # floor
    quad("floor", [(-HW, 0, -HD), (HW, 0, -HD), (HW, 0, HD), (-HW, 0, HD)], (0, 2, 0),
         mat="floor", tex=2.1, group="fixed")

    xl = linspace(-HW, WIN_X0, 9)
    xr = linspace(WIN_X1, HW, 10)
    xm = [WIN_CX - WIN_HALF * math.cos(math.pi * i / 40) for i in range(41)]
    if 0 not in xm:
        xm = sorted(xm + [0.0])
    z = -HD
    for tag, xs in (("l", xl), ("r", xr)):
        strip(f"back_wain_{tag}", xs, lambda x: 0, lambda x: WAIN, z, facing=1, mat="wainscot", tex=1.2)
        strip(f"back_paper_{tag}", xs, lambda x: WAIN, roof_y, z, facing=1, mat="wallpaper", tex=0.62)
    strip("back_under", xm, lambda x: 0, lambda x: WIN_SILL, z, facing=1, mat="wainscot", tex=1.2)
    strip("back_over", xm, arch_y, roof_y, z, facing=1, mat="wallpaper", tex=0.62)

    # front wall, with the round window
    ox, oy, orad = OCULUS
    xf = sorted(set(linspace(-HW, HW, 17) + [ox - orad * math.cos(math.pi * i / 16) for i in range(17)]))

    def half_chord(x):
        return math.sqrt(max(0.0, orad * orad - (x - ox) ** 2))

    strip("front_wain", [-HW, HW], lambda x: 0, lambda x: WAIN, HD, facing=-1, mat="wainscot", tex=1.2)
    strip("front_paper_low", xf, lambda x: WAIN, lambda x: oy - half_chord(x) if abs(x - ox) < orad else roof_y(x),
          HD, facing=-1, mat="wallpaper", tex=0.62)
    inner = [x for x in xf if ox - orad - 1e-6 <= x <= ox + orad + 1e-6]
    strip("front_paper_high", inner, lambda x: oy + half_chord(x), roof_y, HD, facing=-1, mat="wallpaper", tex=0.62)

    for side, x, facing in (("left", -HW, 1), ("right", HW, -1)):
        strip(f"{side}_wain", linspace(-HD, HD, 9), lambda z: 0, lambda z: WAIN, x, facing=facing, axis="x",
              mat="wainscot", tex=1.2)
        strip(f"{side}_paper", linspace(-HD, HD, 9), lambda z: WAIN, lambda z: H_EAVE, x, facing=facing, axis="x",
              mat="wallpaper", tex=0.62)

    # sloped ceiling of pale boards
    for sign in (-1, 1):
        quad(f"ceiling_{sign}", [(sign * HW, H_EAVE, -HD), (0, H_RIDGE, -HD), (0, H_RIDGE, HD), (sign * HW, H_EAVE, HD)],
             (0, 1, 0), mat="boards", tex=1.8, group="shell_roof")


def mouldings():
    def rail(name, a, b, y, height, depth, mat="walnut"):
        (x0, z0), (x1, z1) = a, b
        along_x = abs(x1 - x0) > abs(z1 - z0)
        length = abs(x1 - x0) if along_x else abs(z1 - z0)
        size = (length, height, depth) if along_x else (depth, height, length)
        box(name, size, ((x0 + x1) / 2, y, (z0 + z1) / 2), mat=mat, group="shell", tex=0.8,
            grain=along_x, radius=0.006, seg=1)

    for y, h, d in ((0.06, 0.12, 0.035), (WAIN, 0.055, 0.045)):
        o = d / 2
        if y > 0.5:
            rail("rail_back_l", (-HW, -HD + o), (WIN_X0 - 0.09, -HD + o), y, h, d)
            rail("rail_back_r", (WIN_X1 + 0.09, -HD + o), (HW, -HD + o), y, h, d)
        else:
            rail("base_back", (-HW, -HD + o), (HW, -HD + o), y, h, d)
        rail("rail_front", (-HW, HD - o), (HW, HD - o), y, h, d)
        rail("rail_left_a", (-HW + o, -HD), (-HW + o, 1.14), y, h, d)
        rail("rail_left_b", (-HW + o, 2.31), (-HW + o, HD), y, h, d)
        rail("rail_right_a", (HW - o, -HD), (HW - o, -1.05), y, h, d)
        rail("rail_right_b", (HW - o, 0.85), (HW - o, HD), y, h, d)


def timbers():
    box("ridge", (0.19, 0.2, 2 * HD), (0, H_RIDGE - 0.08, 0), mat="beam", group="shell_roof", tex=0.8, radius=0.02)
    for x in (-HW + 0.07, HW - 0.07):
        box(f"eave_{x}", (0.14, 0.17, 2 * HD), (x, H_EAVE - 0.01, 0), mat="beam", group="shell_roof", tex=0.8, radius=0.015)
    slope = math.atan2(H_RIDGE - H_EAVE, HW)
    length = HW / math.cos(slope)
    for z in (-HD + 0.07, -1.38, 1.38, HD - 0.07):
        for sign in (-1, 1):
            x = sign * HW / 2
            y = (H_EAVE + H_RIDGE) / 2 - 0.07
            box(f"rafter_{z}_{sign}", (length, 0.13, 0.12), (x, y, z), rot=(0, 0, -sign * slope), mat="beam",
                group="shell_roof", tex=0.8, grain=True, radius=0.012)
    for z in (-1.38, 1.38):
        box(f"tie_{z}", (2 * HW, 0.14, 0.13), (0, 2.66, z), mat="beam", group="shell_roof", tex=0.8, grain=True, radius=0.015)
        box(f"kingpost_{z}", (0.11, H_RIDGE - 2.82, 0.11), (0, (H_RIDGE + 2.66) / 2 - 0.05, z), mat="beam",
            group="shell_roof", tex=0.8, radius=0.012)
    for x in (-HW + 0.06, HW - 0.06):
        for z in (-HD + 0.06, HD - 0.06):
            box(f"post_{x}_{z}", (0.13, H_EAVE, 0.13), (x, H_EAVE / 2, z), mat="beam", group="shell", tex=0.8, radius=0.015)


# ─────────────────────────────── the window ──────────────────────────────────

def sweep_rect(name, path, width, depth, z, *, mat, group="shell", closed=False):
    """A flat moulding that follows a path in the x/y plane."""
    pts = [Vector((p[0], p[1], 0)) for p in path]
    n = len(pts)
    verts = []
    for i, p in enumerate(pts):
        prev = pts[(i - 1) % n] if (closed or i > 0) else p
        nxt = pts[(i + 1) % n] if (closed or i < n - 1) else p
        d1 = (p - prev).normalized() if (p - prev).length > 1e-6 else (nxt - p).normalized()
        d2 = (nxt - p).normalized() if (nxt - p).length > 1e-6 else d1
        t = (d1 + d2).normalized()
        side = Vector((-t.y, t.x, 0))
        miter = 1 / max(0.4, side.dot(Vector((-d1.y, d1.x, 0))))
        side *= width / 2 * miter
        verts += [(p.x - side.x, p.y - side.y, z + depth / 2), (p.x + side.x, p.y + side.y, z + depth / 2),
                  (p.x + side.x, p.y + side.y, z - depth / 2), (p.x - side.x, p.y - side.y, z - depth / 2)]
    faces = []
    spans = n if closed else n - 1
    for i in range(spans):
        j = (i + 1) % n
        for k in range(4):
            k2 = (k + 1) % 4
            faces.append([i * 4 + k, i * 4 + k2, j * 4 + k2, j * 4 + k])
    if not closed:
        faces.append([3, 2, 1, 0])
        faces.append([(n - 1) * 4 + k for k in range(4)])
    obj = poly(name, verts, faces, mat=mat, group=group, tex=0.6)
    _fix_normals(obj)
    return obj


def _fix_normals(obj):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def window():
    arch = [(WIN_CX + WIN_HALF * math.cos(math.pi - math.pi * i / 32), arch_y(WIN_CX - WIN_HALF * math.cos(math.pi * i / 32)))
            for i in range(33)]
    outline = [(WIN_X0, WIN_SILL)] + arch + [(WIN_X1, WIN_SILL)]

    # the reveal: the thickness of the wall around the opening
    depth_in, depth_out = -HD, -HD - 0.2
    verts, faces = [], []
    ring = outline
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        base = len(verts)
        verts += [(a[0], a[1], depth_in), (b[0], b[1], depth_in), (b[0], b[1], depth_out), (a[0], a[1], depth_out)]
        faces.append([base, base + 1, base + 2, base + 3])
    obj = poly("reveal", verts, faces, mat="trim", group="shell", tex=1.0)
    geo.weld(obj)
    # wind the reveal so it faces into the opening
    mesh = obj.data
    centre = Vector((WIN_CX, 1.5, -HD - 0.1))
    if mesh.polygons[0].normal.dot(centre - mesh.polygons[0].center) < 0:
        mesh.flip_normals()

    z = -HD - 0.1
    sweep_rect("frame", outline, 0.1, 0.07, z, mat="trim", closed=True)
    sweep_rect("architrave", [(p[0] + (p[0] - WIN_CX) * 0.035, p[1] + 0.045 if p[1] > WIN_SILL else p[1]) for p in outline],
               0.085, 0.035, -HD + 0.015, mat="walnut")
    third = WIN_HALF * 2 / 3
    for x in (WIN_X0 + third, WIN_X1 - third):
        h = arch_y(x) - WIN_SILL
        box(f"mullion_{x:.2f}", (0.045, h, 0.045), (x, WIN_SILL + h / 2, z), mat="trim", group="shell", radius=0.008, seg=1)
    box("transom", (WIN_HALF * 2, 0.045, 0.045), (WIN_CX, WIN_SPRING - 0.02, z), mat="trim", group="shell", radius=0.008, seg=1)
    box("midbar", (WIN_HALF * 2, 0.028, 0.03), (WIN_CX, 1.36, z), mat="trim", group="shell", radius=0.006, seg=1)
    for angle in (50, 90, 130):
        a = math.radians(angle)
        end = (WIN_CX + WIN_HALF * math.cos(a), WIN_SPRING + WIN_RISE * math.sin(a))
        start = (WIN_CX + 0.16 * math.cos(a), WIN_SPRING + 0.16 * math.sin(a))
        sweep_rect(f"spoke_{angle}", [start, end], 0.035, 0.035, z, mat="trim")
    hub = [(WIN_CX + 0.16 * math.cos(math.pi * i / 16), WIN_SPRING + 0.16 * math.sin(math.pi * i / 16)) for i in range(17)]
    sweep_rect("hub", hub, 0.035, 0.035, z, mat="trim")
    box("sill", (WIN_HALF * 2 + 0.22, 0.05, 0.32), (WIN_CX, WIN_SILL - 0.015, -HD - 0.04), mat="oak", group="shell",
        radius=0.015, grain=True, tex=0.8)
    ANCHORS["window"] = {"x0": WIN_X0, "x1": WIN_X1, "sill": WIN_SILL, "spring": WIN_SPRING, "rise": WIN_RISE, "z": z}
    hotspot("window", (WIN_CX, 1.7, -HD - 0.05), (WIN_HALF * 2 - 0.3, 1.4, 0.1))

    # the round window in the front gable
    ox, oy, orad = OCULUS
    circle = [(ox + orad * math.cos(TAU * i / 40), oy + orad * math.sin(TAU * i / 40)) for i in range(40)]
    sweep_rect("oculus_in", circle, 0.09, 0.05, HD - 0.01, mat="walnut", closed=True)
    sweep_rect("oculus_bar_v", [(ox, oy - orad), (ox, oy + orad)], 0.035, 0.035, HD + 0.02, mat="walnut")
    sweep_rect("oculus_bar_h", [(ox - orad, oy), (ox + orad, oy)], 0.035, 0.035, HD + 0.02, mat="walnut")
    ANCHORS["oculus"] = {"x": ox, "y": oy, "r": orad, "z": HD + 0.04}


def window_seat():
    box("seat_box", (2.52, 0.4, 0.44), (WIN_CX, 0.2, -HD + 0.235), mat="walnut", tex=0.8, grain=True, radius=0.012)
    for i in range(3):
        x = WIN_CX + (i - 1) * 0.82
        box(f"seat_panel_{i}", (0.7, 0.24, 0.02), (x, 0.2, -HD + 0.46), mat="oak", tex=0.8, grain=True, radius=0.008)
        sphere(f"seat_knob_{i}", 0.018, (x, 0.2, -HD + 0.485), mat="brass", segments=10, rings=6, bake="vertex")
    superellipsoid("seat_cushion", (2.46, 0.11, 0.43), (WIN_CX, 0.455, -HD + 0.235), e1=0.45, e2=0.12, nu=64, nv=14,
                   mat="velvet_red", sag=0.008, tex=0.5)
    for i, (x, mat, turn, size) in enumerate(((-1.03, "velvet_green", 0.22, 0.36), (-0.74, "linen", -0.12, 0.3), (0.86, "velvet_gold", -0.25, 0.36))):
        superellipsoid(f"seat_pillow_{i}", (size, 0.14, size), (x, 0.66, -HD + 0.17 + 0.03 * i), e1=0.9, e2=0.35, nu=36, nv=16,
                       mat=mat, rot=(1.25, turn, 0), pinch=0.35, tex=0.5, group=f"loose:pillow{i}")
    collider(WIN_X0 - 0.15, -HD, WIN_X1 + 0.15, -HD + 0.52)


def curtains():
    rod_y = 2.8
    tube("rod", [(-1.88, rod_y, -HD + 0.11), (1.68, rod_y, -HD + 0.11)], 0.016, mat="brass", group="shell", bake="vertex")
    for x in (-1.9, 1.7):
        sphere(f"rod_end_{x}", 0.038, (x, rod_y, -HD + 0.11), mat="brass", group="shell", bake="vertex", segments=12, rings=8)
    for tag, cx, out in (("l", -1.5, -1), ("r", 1.3, 1)):
        def fn(u, v, cx=cx, out=out):
            y = rod_y - 0.02 - v * (rod_y - 0.06)
            tie = math.exp(-((y - 1.18) / 0.34) ** 2)
            width = 0.44 - 0.27 * tie - 0.07 * v
            centre = cx + out * 0.1 * tie + out * 0.02 * v
            x = centre + (u - 0.5) * width
            fold = math.sin(u * TAU * 4 + 0.6 * math.sin(v * 4)) * (0.045 - 0.03 * tie)
            return (x, y, -HD + 0.105 + fold)

        surface(f"curtain_{tag}", fn, 48, 40, uv=(2.2, 5.0), mat="velvet_red", group="shell", flip=True, sharp=80)
        ring = [(cx + out * 0.1 + 0.11 * math.cos(TAU * i / 20), 1.18 + 0.012 * math.sin(TAU * i / 10),
                 -HD + 0.11 + 0.055 * math.sin(TAU * i / 20)) for i in range(20)]
        tube(f"tieback_{tag}", ring, 0.012, closed=True, mat="ribbon_gold", group="shell", bake="vertex")


def window_garland():
    """A swag of spruce over the arch, with lights and bows."""
    n = Needles(random.Random(7))
    path = []
    for i in range(61):
        t = i / 60
        x = WIN_X0 - 0.14 + t * (WIN_HALF * 2 + 0.28)
        clamped = min(max(x, WIN_X0 - 0.13), WIN_X1 + 0.13)
        y = arch_y(clamped, grow=0.14) + 0.035 + math.sin(t * math.pi * 7) * 0.012
        path.append(Vector((x, y, -HD + 0.085)))
    greens = [lin("#1f4d2b"), lin("#2a5e34"), lin("#173f24")]
    for a, b in zip(path, path[1:]):
        n.twig(a, b, count=42, length=0.075, width=0.011, colors=greens, spread=1.25)
    tube("garland_core", path, 0.026, segments=6, mat="needles", group="shell", bake="vertex", tint=lin("#12301c"))
    n.build("garland_window", group="shell")
    for i in range(3, 60, 4):
        p = path[i]
        ANCHORS.setdefault("fairy", []).append([p.x, p.y - 0.045 + 0.03 * (i % 3), p.z + 0.055, "shell"])
    for i in (0, 30, 60):
        bow(f"bow_window_{i}", (path[i].x, path[i].y - 0.01, path[i].z + 0.07), 0.085, "ribbon_red", group="shell")


def bow(name, at, size, mat, *, group="fixed", rot=(0, 0, 0)):
    x, y, z = at
    base = Matrix.Translation(Vector(at)) @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    for side in (-1, 1):
        loop = []
        for i in range(17):
            a = TAU * i / 17
            p = Vector((side * size * 0.55 * (1 - math.cos(a)), size * 0.32 * math.sin(a), size * 0.1 * math.sin(a / 2)))
            loop.append(tuple(base @ p))
        tube(f"{name}_loop{side}", loop, size * 0.12, segments=6, closed=True, mat=mat, group=group, bake="vertex")
        tail = [tuple(base @ Vector((0, 0, 0))), tuple(base @ Vector((side * size * 0.35, -size * 0.55, size * 0.05))),
                tuple(base @ Vector((side * size * 0.55, -size * 1.15, 0)))]
        tube(f"{name}_tail{side}", tail, size * 0.09, segments=5, mat=mat, group=group, bake="vertex")
    sphere(f"{name}_knot", size * 0.17, at, mat=mat, group=group, bake="vertex", segments=10, rings=8)


def switch():
    x, y, z = -1.86, 1.2, -HD + 0.008
    box("switch_plate", (0.115, 0.18, 0.016), (x, y, z), mat="brass", group="shell", radius=0.006, bake="vertex")
    for dy in (-0.066, 0.066):
        sphere(f"screw_{dy}", 0.008, (x, y + dy, z + 0.009), mat="iron", group="shell", bake="vertex", segments=8, rings=5)
    cylinder("switch_boss", 0.022, 0.014, (x, y, z + 0.006), rot=(math.pi / 2, 0, 0), mat="iron", group="shell",
             bake="vertex", bevel=0.004)
    # the lever is its own group so the engine can flip it
    cylinder("lever_stem", 0.0085, 0.062, (x, y, z + 0.016), rot=(math.pi / 2, 0, 0), mat="brass", group="lever",
             bake="vertex", segments=10)
    sphere("lever_tip", 0.017, (x, y, z + 0.082), mat="ceramic", group="lever", bake="vertex", segments=14, rings=10)
    ANCHORS["switch"] = [x, y, z + 0.016]
    hotspot("switch", (x, y, z + 0.05), (0.24, 0.3, 0.16))


def desk():
    cx, cz = -2.5, -HD + 0.32
    box("desk_top", (1.2, 0.045, 0.6), (cx, 0.762, cz), mat="walnut", tex=0.8, grain=True, radius=0.012)
    box("desk_apron", (1.08, 0.13, 0.5), (cx, 0.675, cz), mat="walnut", tex=0.8, grain=True, radius=0.008)
    box("desk_drawer", (0.5, 0.09, 0.02), (cx, 0.675, cz + 0.255), mat="oak", tex=0.8, grain=True, radius=0.006)
    sphere("desk_knob", 0.018, (cx, 0.675, cz + 0.28), mat="brass", segments=10, rings=8, bake="vertex")
    leg = [(0, 0), (0.028, 0), (0.038, 0.05), (0.022, 0.09), (0.032, 0.3), (0.024, 0.55), (0.04, 0.6), (0.038, 0.64), (0, 0.64)]
    for dx in (-0.53, 0.53):
        for dz in (-0.23, 0.23):
            lathe(f"desk_leg_{dx}_{dz}", leg, (cx + dx, 0, cz + dz), segments=12, mat="walnut", tex=0.8)
    collider(cx - 0.62, -HD, cx + 0.62, cz + 0.32)
    top = 0.785

    # the guest ledger, open
    bx, bz = -2.42, cz + 0.03
    box("ledger_cover", (0.5, 0.022, 0.34), (bx, top + 0.011, bz), mat="leather", group="loose:ledger", radius=0.008, bake="vertex")
    for side in (-1, 1):
        def page(u, v, side=side):
            x = bx + side * (0.008 + u * 0.222)
            lift = 0.026 * math.sin(min(u * 1.5, 1.0) * math.pi * 0.62) + 0.004
            return (x, top + 0.022 + lift * (1 - 0.12 * u), bz - 0.152 + v * 0.304)

        obj = surface(f"page_{side}", page, 20, 2, uv=(1, 1), mat="ledger", group="loose:ledger", bake="vertex",
                      flip=side > 0)
        # both pages share one painted sheet: left half and right half
        layer = obj.data.uv_layers["uv0"]
        for loop, data in zip(obj.data.loops, layer.data):
            co = obj.data.vertices[loop.vertex_index].co
            data.uv = ((co.x - (bx - 0.23)) / 0.46, 1 - (co.z - (bz - 0.152)) / 0.304)
    box("ledger_ribbon", (0.016, 0.004, 0.39), (bx + 0.004, top + 0.031, bz + 0.03), mat="ribbon_red",
        group="loose:ledger", bake="vertex", radius=0.001, seg=1)
    hotspot("ledger", (bx, top + 0.07, bz), (0.6, 0.18, 0.44))

    # brass reception bell
    lathe("bell_base", [(0, 0), (0.062, 0), (0.064, 0.012), (0, 0.012)], (-2.04, top, cz + 0.1), mat="walnut",
          group="loose:bell", bake="vertex", segments=20)
    lathe("bell_dome", [(0, 0.012), (0.056, 0.012), (0.054, 0.03), (0.043, 0.052), (0.022, 0.066), (0, 0.07)],
          (-2.04, top, cz + 0.1), mat="brass", group="loose:bell", bake="vertex", segments=24)
    sphere("bell_button", 0.01, (-2.04, top + 0.079, cz + 0.1), mat="brass", group="loose:bell", bake="vertex", segments=8, rings=6)
    hotspot("bell", (-2.04, top + 0.05, cz + 0.1), (0.16, 0.14, 0.16))

    # ink and quill
    lathe("inkwell", [(0, 0), (0.036, 0), (0.04, 0.04), (0.02, 0.055), (0.022, 0.068), (0.015, 0.068), (0, 0.05)],
          (-2.9, top, cz + 0.1), mat="black", group="loose:quill", bake="vertex", segments=18)
    quill_path = [(-2.9, top + 0.05, cz + 0.1), (-2.93, top + 0.17, cz + 0.08), (-2.98, top + 0.3, cz + 0.05)]
    tube("quill_stem", quill_path, 0.0035, segments=5, mat="ceramic", group="loose:quill", bake="vertex")
    feather = Needles(random.Random(3))
    for a, b in zip(quill_path[1:], quill_path[2:]):
        feather.twig(a, b, count=46, length=0.055, width=0.007, colors=[lin("#e9e2d2"), lin("#cdbfa5")], spread=0.55)
    obj = feather.build("quill_feather", mat="needles", group="loose:quill")

    # holders for the candles that burn while somebody holds the room
    ANCHORS["holdCandles"] = []
    for x, z in ((-2.86, cz - 0.17), (-2.68, cz - 0.2), (-2.05, cz - 0.16)):
        lathe(f"holder_{x}", [(0, 0), (0.055, 0), (0.062, 0.012), (0.05, 0.014), (0.024, 0.012), (0.022, 0.03), (0, 0.03)],
              (x, top, z), mat="brass", bake="vertex", segments=20)
        ANCHORS["holdCandles"].append([x, top + 0.03, z])

    # the board of nights above the desk
    w, h = 0.92, 0.7
    bx, by, bz = -2.5, 1.74, -HD + 0.022
    for dx, dy, sx, sy in ((0, h / 2 + 0.028, w + 0.11, 0.056), (0, -h / 2 - 0.028, w + 0.11, 0.056),
                           (-w / 2 - 0.028, 0, 0.056, h), (w / 2 + 0.028, 0, 0.056, h)):
        box(f"board_frame_{dx}_{dy}", (sx, sy, 0.036), (bx + dx, by + dy, bz), mat="walnut", group="shell", radius=0.01,
            grain=sx > sy, tex=0.8)
    ANCHORS["board"] = {"c": [bx, by, bz + 0.004], "w": w, "h": h}
    hotspot("board", (bx, by, bz + 0.03), (w + 0.1, h + 0.1, 0.08))


def desk_chair():
    at = Vector((-2.34, 0, -1.86))
    yaw = math.pi + 0.45  # facing the desk, pushed back a little askew
    parts = []

    def add(name, size, local, mat="oak", radius=0.012, **kw):
        verts, faces = rounded_box(size, radius, 2)
        uvs = geo.box_uvs(verts, faces, 0.8)
        world = xform(xform(verts, local), at, (0, yaw, 0))
        parts.append(make(name, world, faces, uvs, mat=mat, group="loose:chair", bake="vertex", **kw))

    add("chair_seat", (0.42, 0.04, 0.4), (0, 0.46, 0))
    add("chair_pad", (0.37, 0.035, 0.35), (0, 0.495, 0.005), mat="velvet_green", radius=0.015)
    for dx in (-0.17, 0.17):
        for dz in (-0.16, 0.16):
            add(f"chair_leg_{dx}_{dz}", (0.04, 0.45, 0.04), (dx, 0.225, dz))
        add(f"chair_post_{dx}", (0.04, 0.5, 0.035), (dx, 0.72, -0.18))
    add("chair_top", (0.42, 0.08, 0.03), (0, 0.93, -0.18))
    add("chair_slat", (0.36, 0.045, 0.02), (0, 0.75, -0.18))
    collider(-2.6, -2.1, -2.08, -1.62)


def nightstand():
    cx, cz = -2.93, -1.58
    box("night_body", (0.42, 0.4, 0.4), (cx, 0.33, cz), mat="walnut", tex=0.8, radius=0.012)
    box("night_top", (0.47, 0.035, 0.45), (cx, 0.548, cz), mat="walnut", tex=0.8, radius=0.01)
    box("night_drawer", (0.02, 0.13, 0.32), (cx + 0.213, 0.41, cz), mat="oak", tex=0.8, radius=0.006)
    sphere("night_knob", 0.016, (cx + 0.232, 0.41, cz), mat="brass", segments=10, rings=8, bake="vertex")
    for dx in (-0.17, 0.17):
        for dz in (-0.16, 0.16):
            cylinder(f"night_leg_{dx}_{dz}", 0.022, 0.13, (cx + dx, 0, cz + dz), top=0.03, mat="walnut", bake="vertex")
    top = 0.566
    # bedside lamp
    lx, lz = cx - 0.07, cz - 0.08
    lathe("lamp_base", [(0, 0), (0.075, 0), (0.07, 0.018), (0.022, 0.035), (0.03, 0.11), (0.012, 0.17), (0.01, 0.26), (0, 0.26)],
          (lx, top, lz), mat="brass", bake="vertex", segments=20)
    lathe("lamp_shade", [(0.135, 0.22), (0.092, 0.38)], (lx, top, lz), mat="shade", bake="none", segments=32)
    for ring_r, ring_y in ((0.136, 0.221), (0.093, 0.381)):
        tube(f"shade_ring_{ring_y}", [(lx + ring_r * math.cos(TAU * i / 32), top + ring_y, lz + ring_r * math.sin(TAU * i / 32)) for i in range(32)],
             0.004, segments=5, closed=True, mat="ribbon_gold", bake="vertex")
    ANCHORS["bedsideLamp"] = [lx, top + 0.3, lz]

    # the music box
    mx, mz = cx + 0.06, cz + 0.1
    box("mbox_base", (0.13, 0.065, 0.17), (mx, top + 0.033, mz), mat="walnut", tex=0.4, group="loose:musicbox", radius=0.01, bake="vertex")
    box("mbox_band", (0.136, 0.012, 0.176), (mx, top + 0.022, mz), mat="brass", group="loose:musicbox", radius=0.003, bake="vertex", seg=1)
    box("mbox_floor", (0.108, 0.004, 0.148), (mx, top + 0.067, mz), mat="velvet_red", group="loose:musicbox", radius=0.001, bake="vertex", seg=1)
    lid_angle = 1.25
    hinge = Vector((mx - 0.065, top + 0.068, mz))
    local = Vector((0.065, 0.006, 0))
    local.rotate(Matrix.Rotation(lid_angle, 3, "Z").to_euler())
    box("mbox_lid", (0.13, 0.014, 0.17), tuple(hinge + local), rot=(0, 0, lid_angle), mat="walnut", group="loose:musicbox",
        tex=0.4, radius=0.005, bake="vertex")
    ANCHORS["musicbox"] = [mx + 0.005, top + 0.07, mz]
    hotspot("musicbox", (mx, top + 0.09, mz), (0.2, 0.2, 0.24))
    collider(cx - 0.3, cz - 0.3, cx + 0.3, cz + 0.3)


def bed():
    x0, x1 = -3.16, -1.95
    z0, z1 = -1.3, 0.72
    cx, w = (x0 + x1) / 2, x1 - x0
    post = [(0, 0), (0.042, 0), (0.05, 0.05), (0.034, 0.1), (0.045, 0.45), (0.05, 0.5), (0.03, 0.54)]
    for x in (x0 + 0.02, x1 - 0.02):
        for z, height in ((z0, 1.18), (z1, 0.82)):
            profile = post + [(0.036, height - 0.09), (0.05, height - 0.055), (0.03, height - 0.03), (0.048, height + 0.01),
                              (0.03, height + 0.045), (0, height + 0.055)]
            lathe(f"post_{x}_{z}", profile, (x, 0, z), segments=14, mat="walnut", tex=0.8)

    def panel(name, z, base, height, rise):
        outline = [(x0 + 0.06, base), (x1 - 0.06, base)]
        for i in range(17):
            t = i / 16
            outline.append((x1 - 0.06 - t * (w - 0.12), height + rise * math.sin(t * math.pi) ** 1.5))
        extrude(name, outline, 0.055, (0, 0, z), mat="oak", tex=0.8, bevel=0.012)

    panel("headboard", z0, 0.42, 0.95, 0.24)
    panel("footboard", z1, 0.28, 0.64, 0.1)
    for x in (x0 + 0.03, x1 - 0.03):
        box(f"side_rail_{x}", (0.05, 0.17, z1 - z0), (x, 0.33, (z0 + z1) / 2), mat="walnut", tex=0.8, radius=0.012)
    box("mattress", (w - 0.08, 0.2, z1 - z0 - 0.06), (cx, 0.47, (z0 + z1) / 2), mat="linen", tex=0.4, radius=0.07, seg=3)

    for i, (dx, turn) in enumerate(((-0.26, 0.06), (0.27, -0.09))):
        superellipsoid(f"pillow_{i}", (0.54, 0.17, 0.36), (cx + dx, 0.655, z0 + 0.3), e1=0.8, e2=0.4, nu=40, nv=18,
                       mat="linen", rot=(0.3, turn, 0), pinch=0.45, sag=0.03, tex=0.4, group=f"loose:pillow{3 + i}")
    superellipsoid("pillow_red", (0.34, 0.12, 0.34), (cx + 0.02, 0.69, z0 + 0.54), e1=0.9, e2=0.3, nu=36, nv=14,
                   mat="velvet_red", rot=(0.72, 0.1, 0), pinch=0.4, tex=0.5, group="loose:pillow5")

    def drape(u, v, *, za, zb, lift, side_drop, foot_drop, wrinkle, seed):
        """Cloth over the mattress: u across (wall → room), v head → foot."""
        top = 0.578 + lift
        edge = x1 - 0.045
        radius = 0.06
        span = (edge - x0 - 0.02) + radius * math.pi / 2 + side_drop
        s = u * span
        flat = edge - x0 - 0.02
        z = za + v * (zb - za)
        n = fbm((u * 3 + seed, v * 4, 0.3), 4)
        if s <= flat:
            x, y = x0 + 0.02 + s, top + n * wrinkle
        else:
            a = min((s - flat) / radius, math.pi / 2)
            x = edge + radius * math.sin(a)
            y = top - radius * (1 - math.cos(a))
            hang = max(0.0, s - flat - radius * math.pi / 2)
            y -= hang
            fold = math.sin(z * 17 + seed) * 0.5 + math.sin(z * 7.3 + 2 * seed) * 0.5
            x += fold * 0.022 * min(1, hang * 7) + hang * 0.06 + n * wrinkle * 0.6
        if foot_drop and v > 0.9:
            y -= ((v - 0.9) / 0.1) ** 2 * foot_drop * (0.4 if s > flat else 1)
        return (x, y, z)

    surface("quilt", lambda u, v: drape(u, v, za=z0 + 0.62, zb=z1 - 0.035, lift=0.018, side_drop=0.25, foot_drop=0.09,
                                        wrinkle=0.03, seed=1.3), 56, 56, uv=(1.05, 1.0), mat="quilt", flip=True, sharp=70)
    surface("sheet_fold", lambda u, v: drape(u, v, za=z0 + 0.56, zb=z0 + 0.76, lift=0.036 + 0.01 * math.sin(v * math.pi),
                                             side_drop=0.22, foot_drop=0, wrinkle=0.018, seed=1.3),
            56, 8, uv=(3, 0.5), mat="linen", flip=True, sharp=70)
    surface("throw", lambda u, v: drape(u, v, za=z1 - 0.56, zb=z1 - 0.14, lift=0.044 + 0.012 * math.sin(v * 9),
                                        side_drop=0.36, foot_drop=0, wrinkle=0.04, seed=4.1),
            56, 20, uv=(2.1, 0.7), mat="tartan", flip=True, sharp=70)
    collider(-HW, z0 - 0.08, x1 + 0.1, z1 + 0.08)


def door():
    x = -HW + 0.035
    za, zb, h = 1.22, 2.22, 2.14
    plank = (zb - za) / 5
    for i in range(5):
        box(f"door_plank_{i}", (0.05, h - 0.02, plank - 0.006), (x, h / 2, za + plank * (i + 0.5)), mat="wainscot",
            group="shell", tex=1.2, radius=0.008)
    for name, size, at in (("jamb_a", (0.09, h + 0.06, 0.08), (x + 0.005, (h + 0.06) / 2, za - 0.045)),
                           ("jamb_b", (0.09, h + 0.06, 0.08), (x + 0.005, (h + 0.06) / 2, zb + 0.045)),
                           ("lintel", (0.1, 0.1, zb - za + 0.22), (x + 0.005, h + 0.075, (za + zb) / 2))):
        box(name, size, at, mat="trim", group="shell", radius=0.012)
    for y in (0.42, 1.74):
        box(f"hinge_{y}", (0.012, 0.055, 0.62), (x + 0.031, y, zb - 0.31), mat="iron", group="shell", radius=0.004, bake="vertex")
        for k in range(4):
            sphere(f"nail_{y}_{k}", 0.012, (x + 0.038, y, zb - 0.06 - k * 0.17), mat="iron", group="shell", bake="vertex", segments=8, rings=5)
    cylinder("knob_rose", 0.035, 0.012, (x + 0.028, 1.02, za + 0.12), rot=(0, 0, -math.pi / 2), mat="brass", group="shell", bake="vertex", bevel=0.003)
    sphere("knob", 0.034, (x + 0.075, 1.02, za + 0.12), mat="brass", group="shell", bake="vertex")
    # wreath
    wreath("door_wreath", (x + 0.07, 1.62, (za + zb) / 2), 0.21, facing="x", group="shell", seed=11)
    hotspot("door", (x + 0.06, 1.05, (za + zb) / 2), (0.14, 1.9, 0.9))


def wreath(name, at, radius, *, facing, group, seed):
    r = random.Random(seed)
    n = Needles(r)
    centre = Vector(at)
    u = Vector((0, 0, 1)) if facing == "x" else Vector((1, 0, 0))
    up = Vector((0, 1, 0))
    out = Vector((1, 0, 0)) if facing == "x" else Vector((0, 0, 1))
    if centre.x > 0:
        out = -out if facing == "x" else out
    ring = [centre + (u * math.cos(TAU * i / 44) + up * math.sin(TAU * i / 44)) * radius for i in range(45)]
    greens = [lin("#1f4d2b"), lin("#2c6338"), lin("#163b22"), lin("#35683a")]
    for a, b in zip(ring, ring[1:]):
        n.twig(a, b, count=52, length=radius * 0.36, width=0.01, colors=greens, spread=1.3)
    tube(f"{name}_core", ring[:-1], radius * 0.14, segments=6, closed=True, mat="needles", group=group, bake="vertex", tint=lin("#12301c"))
    n.build(name, group=group)
    for k in range(16):
        a = r.uniform(0, TAU)
        p = centre + (u * math.cos(a) + up * math.sin(a)) * (radius + r.uniform(-0.04, 0.04)) + out * r.uniform(0.035, 0.065)
        sphere(f"{name}_berry_{k}", 0.014, tuple(p), mat="berry", group=group, bake="vertex", segments=9, rings=6)
    bow(f"{name}_bow", tuple(centre - up * radius + out * 0.07), radius * 0.45, "ribbon_red", group=group,
        rot=(0, math.pi / 2 if facing == "x" else 0, 0))


def coat_hooks():
    z = HD - 0.03
    box("hook_rail", (0.9, 0.09, 0.035), (-2.2, 1.72, z), mat="walnut", group="shell", tex=0.8, grain=True)
    for x in (-2.52, -2.2, -1.88):
        tube(f"hook_{x}", [(x, 1.72, z - 0.01), (x, 1.69, z - 0.08), (x, 1.74, z - 0.1)], 0.011, segments=6, mat="brass", group="shell", bake="vertex")

    def coat(u, v):
        y = 1.66 - v * 0.92
        width = 0.2 + 0.22 * v ** 0.7
        a = (u - 0.5) * math.pi * 1.5
        return (-2.36 + math.sin(a) * width * 0.6, y, z - 0.07 - math.cos(a) * (0.07 + 0.03 * v) + 0.012 * math.sin(u * 30) * v)

    surface("coat", coat, 30, 24, uv=(2, 2), mat="velvet_red", group="shell", sharp=80)
    hem = [coat(i / 30, 1.0) for i in range(31)]
    tube("coat_hem", hem, 0.035, segments=8, mat="knit_white", group="shell", bake="vertex", tex=0.2)
    tube("coat_collar", [coat(i / 30, 0.04) for i in range(31)], 0.042, segments=8, mat="knit_white", group="shell", bake="vertex", tex=0.2)
    tube("coat_placket", [coat(0.5, 0.06 + i / 11) for i in range(11)], 0.028, segments=8, mat="knit_white", group="shell", bake="vertex", tex=0.2)
    lathe("hat", [(0.13, 0.0), (0.11, 0.05), (0.075, 0.16), (0.03, 0.25), (0, 0.27)], (-1.88, 1.5, z - 0.11),
          segments=18, rot=(0, 0, -0.35), mat="velvet_red", group="shell", bake="vertex")
    tube("hat_band", [(-1.88 + 0.13 * math.cos(TAU * i / 24), 1.5 - 0.044 * math.cos(TAU * i / 24), z - 0.11 + 0.13 * math.sin(TAU * i / 24)) for i in range(24)],
         0.028, segments=7, closed=True, mat="knit_white", group="shell", bake="vertex", tex=0.2)
    sphere("hat_pom", 0.045, (-1.79, 1.74, z - 0.11), mat="knit_white", group="shell", bake="vertex", tex=0.2)


def bookshelf():
    cx, z, w, h = 2.05, HD - 0.16, 1.3, 1.62
    for x in (cx - w / 2, cx + w / 2):
        box(f"shelf_side_{x}", (0.045, h, 0.28), (x, h / 2, z), mat="walnut", tex=0.8, radius=0.008)
    levels = (0.07, 0.5, 0.93, 1.36, h - 0.02)
    for y in levels:
        box(f"shelf_{y}", (w, 0.035, 0.28), (cx, y, z), mat="walnut", tex=0.8, grain=True, radius=0.006)
    box("shelf_back", (w, h, 0.015), (cx, h / 2, HD - 0.022), mat="walnut", tex=0.8, radius=0.003, seg=1)
    r = random.Random(9)
    colors = ["#7a1e24", "#1f4a38", "#23355c", "#8a5a1e", "#4a2a4f", "#2c2a28", "#96421f", "#c9b48a", "#40616b"]
    k = 0
    for level in levels[:-1]:
        x = cx - w / 2 + 0.05
        while x < cx + w / 2 - 0.09:
            if r.random() < 0.1:
                x += r.uniform(0.07, 0.14)
                continue
            bw, bh, bd = r.uniform(0.026, 0.058), r.uniform(0.23, 0.36), r.uniform(0.17, 0.22)
            lean = r.uniform(-0.04, 0.04) if r.random() < 0.85 else r.uniform(-0.2, 0.2)
            color = lin(colors[r.randrange(len(colors))])
            box(f"book_{k}", (bw, bh, bd), (x + bw / 2, level + 0.018 + bh / 2, z + 0.01), rot=(0, 0, lean), mat="book",
                radius=0.006, seg=1, tint=color, bake="vertex")
            box(f"band_{k}", (bw * 1.04, 0.012, bd * 1.02), (x + bw / 2 - math.sin(lean) * bh * 0.28, level + 0.018 + bh * 0.78, z + 0.01),
                rot=(0, 0, lean), mat="gold", radius=0.002, seg=1, bake="vertex")
            x += bw + 0.004 + (0.02 if abs(lean) > 0.08 else 0)
            k += 1
    collider(cx - w / 2 - 0.05, HD - 0.36, cx + w / 2 + 0.05, HD)


def painting():
    cx, cy, w, h = 0.05, 1.72, 0.9, 0.68
    z = HD - 0.025
    for dx, dy, sx, sy in ((0, h / 2 + 0.035, w + 0.14, 0.07), (0, -h / 2 - 0.035, w + 0.14, 0.07),
                           (-w / 2 - 0.035, 0, 0.07, h), (w / 2 + 0.035, 0, 0.07, h)):
        box(f"painting_frame_{dx}_{dy}", (sx, sy, 0.05), (cx + dx, cy + dy, z), mat="gold", group="shell", radius=0.022, seg=3, bake="vertex")
    ANCHORS["painting"] = {"c": [cx, cy, HD - 0.03], "w": w, "h": h}
    hotspot("painting", (cx, cy, z - 0.03), (w, h, 0.08))


def sconces():
    ANCHORS["sconces"] = []
    for i, (x, y, z, dx, dz) in enumerate(((-HW + 0.14, 1.78, 0.98, 1, 0), (1.08, 1.82, HD - 0.14, 0, -1), (-1.0, 1.82, HD - 0.14, 0, -1))):
        wall = (x - dx * 0.13, y, z - dz * 0.13)
        tube(f"sconce_arm_{i}", [(wall[0], y - 0.14, wall[2]), (wall[0] + dx * 0.07, y - 0.17, wall[2] + dz * 0.07), (x, y - 0.1, z)],
             0.012, segments=6, mat="iron", group="shell", bake="vertex")
        cylinder(f"sconce_plate_{i}", 0.05, 0.014, (wall[0] - dx * 0.008, y - 0.14, wall[2] - dz * 0.008),
                 rot=(dz * math.pi / 2 * -1 if dz else 0, 0, -dx * math.pi / 2), mat="iron", group="shell", bake="vertex")
        cylinder(f"sconce_cup_{i}", 0.052, 0.022, (x, y - 0.11, z), top=0.062, mat="iron", group="shell", bake="vertex")
        cylinder(f"sconce_glass_{i}", 0.048, 0.13, (x, y - 0.088, z), top=0.058, mat="lamp_glass", group="shell", bake="none")
        lathe(f"sconce_cap_{i}", [(0.074, 0), (0.05, 0.026), (0.012, 0.05), (0, 0.075)], (x, y + 0.042, z), mat="iron", group="shell", bake="vertex", segments=16)
        ANCHORS["sconces"].append([x, y - 0.02, z])


def chandelier():
    cx, cy, cz = -0.28, 2.34, 0.08
    r = 0.34
    ring = [(cx + r * math.cos(TAU * i / 48), cy, cz + r * math.sin(TAU * i / 48)) for i in range(48)]
    tube("chand_ring", ring, 0.018, segments=8, closed=True, mat="iron", group="shell_roof", bake="vertex")
    inner = [(cx + r * 0.55 * math.cos(TAU * i / 32), cy - 0.05, cz + r * 0.55 * math.sin(TAU * i / 32)) for i in range(32)]
    tube("chand_inner", inner, 0.009, segments=6, closed=True, mat="brass", group="shell_roof", bake="vertex")
    hub = (cx, cy + 0.42, cz)
    ANCHORS.setdefault("candles", [])
    for i in range(6):
        a = TAU * i / 6 + 0.3
        px, pz = cx + r * math.cos(a), cz + r * math.sin(a)
        lathe(f"chand_cup_{i}", [(0, 0), (0.028, 0.008), (0.034, 0.03), (0.02, 0.028), (0, 0.022)], (px, cy + 0.008, pz), mat="brass",
              group="shell_roof", bake="vertex", segments=14)
        cylinder(f"chand_wax_{i}", 0.016, 0.085, (px, cy + 0.03, pz), mat="wax", group="shell_roof", bake="vertex", segments=10, bevel=0.003)
        ANCHORS["candles"].append([px, cy + 0.125, pz, 1.0, "lamps", "shell_roof"])
        tube(f"chand_spoke_{i}", [(cx, cy - 0.07, cz), (cx + r * 0.55 * math.cos(a), cy - 0.05, cz + r * 0.55 * math.sin(a)), (px, cy, pz)],
             0.007, segments=5, mat="iron", group="shell_roof", bake="vertex")
        if i % 2 == 0:
            tube(f"chand_chain_{i}", [(px, cy, pz), hub], 0.006, segments=5, mat="iron", group="shell_roof", bake="vertex")
    tube("chand_drop", [hub, (cx, roof_y(cx) - 0.02, cz)], 0.008, segments=6, mat="iron", group="shell_roof", bake="vertex")
    sphere("chand_finial", 0.035, (cx, cy - 0.09, cz), mat="brass", group="shell_roof", bake="vertex")
    ANCHORS["chandelier"] = [cx, cy, cz]


# ────────────────────────────── the fireplace ────────────────────────────────

def stone_block(name, size, at, seed, **kw):
    verts, faces = rounded_box(size, min(0.035, min(size) * 0.3), 3)
    uvs = geo.box_uvs(verts, faces, 1.2, False, ((seed * 0.137) % 1, (seed * 0.291) % 1))
    obj = make(name, xform(verts, at), faces, uvs, mat="stone", sharp=60, **kw)
    centre = Vector(at)
    displace(obj, lambda co, n: n * fbm((co.x + seed, co.y * 1.7, co.z), 3, 7.0) * 0.016)
    return obj


def fireplace():
    front, back = 2.74, HW
    z0, z1 = -1.02, 0.82
    open_z0, open_z1 = FIRE_Z - 0.5, FIRE_Z + 0.5
    hearth_top, open_top = 0.26, 1.08
    r = random.Random(17)

    # courses of stone up to the roof
    y = hearth_top
    course = 0
    while y < 2.69:
        h = r.uniform(0.17, 0.23)
        if y < open_top < y + h:
            h = open_top - y if open_top - y > 0.1 else h
        if y + h > 2.69:
            h = 2.69 - y
        if h < 0.05:
            break
        above_mantel = y > 1.45
        face = front + (0.05 if above_mantel else 0.0)
        a, b = (z0 + 0.1, z1 - 0.1) if above_mantel else (z0, z1)
        z = a
        while z < b - 0.01:
            width = min(r.uniform(0.24, 0.5), b - z)
            if b - z - width < 0.16:
                width = b - z
            zc0, zc1 = z, z + width
            z += width
            pieces = [(zc0, zc1)]
            if y < open_top - 0.01 and zc1 > open_z0 and zc0 < open_z1:
                pieces = []
                if open_z0 - zc0 > 0.07:
                    pieces.append((zc0, open_z0))
                if zc1 - open_z1 > 0.07:
                    pieces.append((open_z1, zc1))
            for k, (p0, p1) in enumerate(pieces):
                bulge = r.uniform(-0.012, 0.022)
                depth = back - face + bulge
                if y >= 2.5 - 0.02:
                    depth = min(depth, 0.4)
                stone_block(f"stone_{course}_{p0:.2f}_{k}", (depth, h - 0.012, p1 - p0 - 0.012),
                            (back - depth / 2, y + h / 2, (p0 + p1) / 2), course * 31 + int((p0 + 3) * 50))
        y += h
        course += 1
    # mortar behind the joints
    box("mortar_a", (0.3, 2.3, open_z0 - z0 - 0.04), (back - 0.16, 1.4, (z0 + open_z0) / 2), mat="soot", radius=0.002, seg=1)
    box("mortar_b", (0.3, 2.3, z1 - open_z1 - 0.04), (back - 0.16, 1.4, (z1 + open_z1) / 2), mat="soot", radius=0.002, seg=1)
    box("mortar_c", (0.3, 1.4, open_z1 - open_z0), (back - 0.16, 1.85, FIRE_Z), mat="soot", radius=0.002, seg=1)
    # lintel
    stone_block("lintel_stone", (0.3, 0.17, open_z1 - open_z0 + 0.2), (front + 0.11, open_top + 0.085, FIRE_Z), 5)

    # firebox
    bx = back - 0.04
    quad("fire_back", [(bx, hearth_top, open_z0), (bx, hearth_top, open_z1), (bx, open_top, open_z1), (bx, open_top, open_z0)],
         (0, 0.6, FIRE_Z), mat="brick", tex=0.8, group="fixed")
    for tag, z, toward in (("l", open_z0, open_z0 + 1), ("r", open_z1, open_z1 - 1)):
        quad(f"fire_side_{tag}", [(front, hearth_top, z), (bx, hearth_top, z), (bx, open_top, z), (front, open_top, z)],
             (2.9, 0.6, toward), mat="brick", tex=0.8, group="fixed")
    quad("fire_top", [(front, open_top, open_z0), (bx, open_top, open_z0), (bx, open_top, open_z1), (front, open_top, open_z1)],
         (2.9, -1, FIRE_Z), mat="soot", tex=0.8, group="fixed")
    quad("fire_floor", [(front, hearth_top + 0.002, open_z0), (bx, hearth_top + 0.002, open_z0), (bx, hearth_top + 0.002, open_z1),
                        (front, hearth_top + 0.002, open_z1)], (2.9, 2, FIRE_Z), mat="soot", tex=0.8, group="fixed")

    # raised hearth
    stone_block("hearth", (0.92, 0.22, 2.16), (back - 0.46, 0.11, FIRE_Z), 9)
    stone_block("hearth_lip", (0.96, 0.05, 2.22), (back - 0.48, 0.235, FIRE_Z), 12)

    # mantel
    box("mantel", (0.72, 0.1, 2.16), (back - 0.36, 1.47, FIRE_Z), mat="beam", tex=0.8, radius=0.022)
    box("mantel_trim", (0.66, 0.045, 2.06), (back - 0.33, 1.405, FIRE_Z), mat="walnut", tex=0.8, radius=0.012)
    for z in (FIRE_Z - 0.82, FIRE_Z + 0.82):
        extrude(f"corbel_{z}", [(2.6, 1.385), (2.75, 1.16), (2.75, 1.385)], 0.09, (0, 0, z), mat="walnut", tex=0.6, bevel=0.012)

    # grate, logs, embers
    for k in range(7):
        z = FIRE_Z - 0.3 + k * 0.1
        tube(f"grate_{k}", [(2.82, hearth_top + 0.09, z), (3.08, hearth_top + 0.07, z)], 0.011, segments=6, mat="iron", bake="vertex")
    for x in (2.84, 3.06):
        tube(f"grate_bar_{x}", [(x, hearth_top + 0.075, FIRE_Z - 0.34), (x, hearth_top + 0.075, FIRE_Z + 0.34)], 0.014, segments=6, mat="iron", bake="vertex")
    for k, (x, y, z, length, rad, yaw, tilt) in enumerate((
            (2.99, 0.4, -0.02, 0.62, 0.075, 0.05, 0.0), (2.89, 0.385, 0.03, 0.56, 0.058, -0.18, 0.04),
            (2.95, 0.5, -0.01, 0.5, 0.05, 0.32, 0.16), (2.93, 0.52, 0.0, 0.46, 0.042, -0.42, -0.2))):
        mid = Vector((x, y, FIRE_Z + z))
        axis = Vector((math.sin(yaw), math.sin(tilt), math.cos(yaw))).normalized()
        a, b = mid - axis * length / 2, mid + axis * length / 2
        tube(f"log_{k}", [tuple(a), tuple(mid + Vector((0.006, 0.01, 0))), tuple(b)], rad, segments=12, caps=False, mat="bark", bake="vertex", tex=0.3)
        for end, direction in ((a, -axis), (b, axis)):
            tube(f"logend_{k}_{direction.z:.1f}", [tuple(end - direction * 0.01), tuple(end + direction * 0.002)], rad * 0.985, segments=12, mat="logend", bake="vertex")
    for k in range(46):
        x, z = r.uniform(2.82, 3.08), FIRE_Z + r.uniform(-0.3, 0.3)
        s = r.uniform(0.018, 0.045)
        sphere(f"ember_{k}", s, (x, hearth_top + 0.01 + r.uniform(0, 0.02), z), scale=(1, 0.55, 1.3), rot=(0, r.uniform(0, 3), 0),
               mat="ember" if k % 2 == 0 else "soot", bake="none" if k % 2 == 0 else "vertex", segments=7, rings=5, group="fixed")
    ANCHORS["fire"] = {"c": [2.93, hearth_top + 0.14, FIRE_Z], "w": 0.66, "h": 0.6}
    hotspot("fireplace", (2.8, 0.66, FIRE_Z), (0.3, 0.8, 1.0))

    # tools
    for k, dz in enumerate((-0.06, 0.02, 0.1)):
        tube(f"tool_{k}", [(2.62, 0.1, 1.02 + dz), (2.66, 0.86, 1.04 + dz)], 0.009, segments=6, mat="iron", bake="vertex")
        sphere(f"tool_tip_{k}", 0.022, (2.661, 0.875, 1.04 + dz), mat="brass", bake="vertex", segments=10, rings=7)
    lathe("tool_stand", [(0, 0), (0.12, 0), (0.1, 0.03), (0.02, 0.05), (0.015, 0.6), (0, 0.6)], (2.66, 0, 1.04), mat="iron", bake="vertex")
    collider(2.3, -1.2, HW, 1.15)

    mantel_things()


def mantel_things():
    top = 1.52
    r = random.Random(23)
    # clock
    cz = FIRE_Z
    face_x = 2.6
    outline = [(-0.14, 0), (0.14, 0), (0.14, 0.04), (0.105, 0.055)]
    for i in range(13):
        a = math.pi * i / 12
        outline.append((0.105 * math.cos(a), 0.15 + 0.105 * math.sin(a)))
    outline += [(-0.105, 0.055), (-0.14, 0.04)]
    extrude("clock_body", outline, 0.1, (face_x + 0.05, top, cz), rot=(0, -math.pi / 2, 0), mat="walnut", tex=0.4, bevel=0.012,
            bake="vertex")
    rim = [(face_x - 0.004, top + 0.15 + 0.083 * math.sin(TAU * i / 36), cz + 0.083 * math.cos(TAU * i / 36)) for i in range(36)]
    tube("clock_rim", rim, 0.008, segments=7, closed=True, mat="brass", bake="vertex")
    ANCHORS["clock"] = {"c": [face_x - 0.006, top + 0.15, cz], "r": 0.079}

    for i, (z, h) in enumerate(((0.45, 0.17), (0.58, 0.24), (0.7, 0.13))):
        lathe(f"m_holder_{i}", [(0, 0), (0.042, 0), (0.046, 0.01), (0.016, 0.02), (0.013, 0.05), (0.028, 0.062), (0, 0.062)],
              (2.66, top, z), mat="brass", bake="vertex", segments=16)
        cylinder(f"m_wax_{i}", 0.022, h, (2.66, top + 0.06, z), mat="wax", bake="vertex", segments=14, bevel=0.004)
        ANCHORS.setdefault("candles", []).append([2.66, top + 0.06 + h + 0.012, z, 1.1, "always", "fixed"])

    # a little wooden nutcracker stands guard
    nx, nz = 2.66, FIRE_Z + 0.27
    for name, size, y, mat in (("boot_l", (0.035, 0.05, 0.026), 0.025, "black"), ("leg", (0.032, 0.07, 0.05), 0.085, "ribbon_white"),
                               ("coat", (0.05, 0.085, 0.066), 0.16, "ceramic_red"), ("belt", (0.054, 0.014, 0.07), 0.13, "gold"),
                               ("face", (0.042, 0.05, 0.046), 0.228, "logend"), ("beard", (0.012, 0.03, 0.044), 0.208, "ribbon_white"),
                               ("hat", (0.044, 0.065, 0.05), 0.284, "black"), ("plume", (0.02, 0.025, 0.02), 0.33, "ribbon_red"),
                               ("brim", (0.05, 0.01, 0.056), 0.256, "gold")):
        dx = -0.02 if name == "beard" else 0.0
        box(f"nut_{name}", size, (nx + dx, top + y, nz), mat=mat, radius=0.008, bake="vertex", seg=1)

    # garland along the front of the mantel
    n = Needles(random.Random(31))
    path = []
    for i in range(81):
        t = i / 80
        z = FIRE_Z - 1.1 + t * 2.2
        y = 1.47 - 0.018 - abs(math.sin(t * math.pi * 3)) * 0.035
        path.append(Vector((2.47, y, z)))
    greens = [lin("#1f4d2b"), lin("#2a5e34"), lin("#173f24")]
    for a, b in zip(path, path[1:]):
        n.twig(a, b, count=26, length=0.06, width=0.01, colors=greens, spread=1.25)
    for side in (0, -1):
        drop = [path[side] + Vector((0, -0.02 - k * 0.07, 0)) for k in range(5)]
        for a, b in zip(drop, drop[1:]):
            n.twig(a, b, count=34, length=0.06 * 1.0, width=0.01, colors=greens, spread=1.1)
    tube("mantel_garland_core", path, 0.022, segments=6, mat="needles", bake="vertex", tint=lin("#12301c"))
    n.build("garland_mantel")
    for i in range(4, 80, 5):
        p = path[i]
        ANCHORS.setdefault("fairy", []).append([p.x - 0.045, p.y - 0.028, p.z, "fixed"])
    for i in (27, 53):
        bow(f"bow_mantel_{i}", (2.43, path[i].y - 0.015, path[i].z), 0.07, "ribbon_red", rot=(0, -math.pi / 2, 0))

    # where the stockings hang (the engine knits in the names)
    ANCHORS["stockings"] = [[2.435, 1.405, FIRE_Z + dz] for dz in (-0.82, -0.44, 0.02, 0.47, 0.85)]
    for x, y, z in ANCHORS["stockings"]:
        sphere(f"hook_{z:.2f}", 0.014, (x + 0.02, y + 0.004, z), mat="brass", bake="vertex", segments=10, rings=7)

    wreath("mantel_wreath", (2.745, 2.04, FIRE_Z), 0.23, facing="x", group="fixed", seed=29)
    for a in range(0, 360, 36):
        x = 2.69
        ANCHORS.setdefault("fairy", []).append([x, 2.04 + 0.245 * math.sin(math.radians(a)), FIRE_Z + 0.245 * math.cos(math.radians(a)), "fixed"])


def stocking_prototype():
    """One stocking hanging from the origin; the engine copies it."""
    outline = [(-0.062, -0.07), (-0.066, -0.2), (-0.07, -0.27), (-0.096, -0.3), (-0.14, -0.325), (-0.152, -0.362),
               (-0.13, -0.395), (-0.085, -0.402), (-0.02, -0.392), (0.04, -0.365), (0.066, -0.325), (0.064, -0.23),
               (0.062, -0.07)]
    extrude("stocking_body", outline, 0.052, rot=(0, -math.pi / 2, 0), mat="knit_red", group="proto:stocking", bake="none", bevel=0.02, tex=0.16)
    box("stocking_cuff", (0.072, 0.078, 0.15), (0, -0.048, 0), mat="knit_white", group="proto:stocking", bake="none", radius=0.026, tex=0.16)
    tube("stocking_loop", [(0, -0.015, 0.02), (0, 0.012, 0.008), (0, 0.012, -0.008), (0, -0.015, -0.02)], 0.006, segments=5,
         mat="ribbon_gold", group="proto:stocking", bake="none")


# ───────────────────────────────── the cat ───────────────────────────────────

def cat():
    base = Vector((2.625, 1.52, FIRE_Z - 0.66))
    orange, dark, cream = lin("#c9762c"), lin("#8a4715"), lin("#f0dcb8")

    def at(x, y, z):
        return tuple(base + Vector((x, y, z)))

    def fur(co):
        p = co - base
        stripe = math.sin(p.z * 115 + fbm((p.x, p.y, p.z), 2, 14) * 5)
        color = Vector(orange)
        if stripe > 0.45 and p.y > 0.045:
            color = Vector(dark)
        if p.x < -0.055 and p.y < 0.085:
            color = Vector(cream)
        return tuple(color * (1 + fbm((p.x * 3, p.y * 3, p.z * 3), 3, 11) * 0.35))

    body = [
        (at(0.005, 0.07, -0.005), (0.092, 0.074, 0.14), (0, 0, 0)),
        (at(0.012, 0.078, -0.09), (0.096, 0.084, 0.092), (0, 0, 0)),
        (at(-0.005, 0.066, 0.075), (0.086, 0.068, 0.085), (0, 0, 0)),
        (at(-0.072, 0.024, 0.13), (0.034, 0.024, 0.062), (0, -0.25, 0)),
        (at(-0.07, 0.022, 0.075), (0.032, 0.022, 0.055), (0, 0.1, 0)),
        (at(-0.066, 0.028, -0.085), (0.038, 0.028, 0.07), (0, 0, 0)),
    ]
    tail = [(0.035, 0.05, -0.17), (-0.01, 0.038, -0.195), (-0.06, 0.03, -0.185), (-0.092, 0.027, -0.14), (-0.105, 0.026, -0.08),
            (-0.11, 0.026, -0.02), (-0.106, 0.027, 0.035)]
    for i, (x, y, z) in enumerate(tail):
        for k in range(3):
            if i + 1 < len(tail):
                nx, ny, nz = tail[i + 1]
                t = k / 3
                r = 0.031 - 0.0022 * (i + t)
                body.append((at(x + (nx - x) * t, y + (ny - y) * t, z + (nz - z) * t), (r, r, r), (0, 0, 0)))
    blob("cat_body", body, voxel=0.0075, smooth_iterations=5, decimate=0.5, mat="fur", group="cat_body", tint_fn=fur)

    hx, hy, hz = -0.03, 0.108, 0.15

    def head_fur(co):
        p = co - base
        color = Vector(orange)
        if p.x < hx - 0.038 and p.y < hy - 0.004:
            color = Vector(cream)
        elif p.y > hy + 0.025 and math.sin((p.z - hz) * 190) > 0.35:
            color = Vector(dark)
        return tuple(color * (1 + fbm((p.x * 4, p.y * 4, p.z * 4), 3, 11) * 0.3))

    head = [
        (at(hx, hy, hz), (0.064, 0.056, 0.064), (0, 0, 0)),
        (at(hx - 0.046, hy - 0.018, hz - 0.017), (0.027, 0.022, 0.024), (0, 0, 0)),
        (at(hx - 0.046, hy - 0.018, hz + 0.017), (0.027, 0.022, 0.024), (0, 0, 0)),
        (at(hx - 0.02, hy - 0.026, hz), (0.045, 0.028, 0.05), (0, 0, 0)),
    ]
    blob("cat_head", head, voxel=0.0055, smooth_iterations=4, decimate=0.6, mat="fur", group="cat_head", tint_fn=head_fur)
    for side in (-1, 1):
        ear_at = at(hx + 0.004, hy + 0.066, hz + side * 0.038)
        lathe(f"ear_{side}", [(0.03, -0.022), (0.02, 0.008), (0.008, 0.03), (0, 0.037)], ear_at, segments=10, rot=(side * 0.3, 0, 0),
              scale=(0.55, 1, 1), mat="fur", group="cat_head", bake="vertex", tint=orange)
        lathe(f"ear_in_{side}", [(0.02, -0.014), (0.012, 0.006), (0, 0.024)], (ear_at[0] - 0.013, ear_at[1], ear_at[2]), segments=8,
              rot=(side * 0.3, 0, 0), scale=(0.35, 1, 1), mat="pink", group="cat_head", bake="vertex")
        # shut eyes: two contented curves
        zc = hz + side * 0.026
        lid = [at(hx - 0.0615 + 0.002 * abs(k), hy + 0.01 - 0.006 * (1 - k * k), zc + k * 0.0135) for k in (-1, -0.5, 0, 0.5, 1)]
        tube(f"lid_{side}", lid, 0.0024, segments=5, mat="black", group="cat_lids", bake="vertex")
        sphere(f"eye_{side}", 0.012, at(hx - 0.0555, hy + 0.008, zc), scale=(0.6, 0.85, 1.05), mat="cateye", group="cat_eyes",
               bake="none", segments=14, rings=10)
        sphere(f"pupil_{side}", 0.008, at(hx - 0.0625, hy + 0.008, zc), scale=(0.3, 1.0, 0.28), mat="black", group="cat_eyes",
               bake="vertex", segments=10, rings=8)
        for k, dy in enumerate((0.004, -0.005, -0.014)):
            root = Vector(at(hx - 0.068, hy - 0.02 + dy * 0.4, hz + side * 0.016))
            tip = root + Vector((-0.012 + k * 0.004, dy, side * 0.062))
            tube(f"whisker_{side}_{k}", [tuple(root), tuple((root + tip) / 2 + Vector((-0.006, 0.002, 0))), tuple(tip)], 0.0008,
                 segments=3, caps=False, mat="whisker", group="cat_head", bake="vertex")
    sphere("cat_nose", 0.0085, at(hx - 0.072, hy - 0.008, hz), scale=(0.8, 0.7, 1.1), mat="pink", group="cat_head", bake="vertex", segments=10, rings=8)
    ANCHORS["cat"] = {"head": list(at(hx + 0.02, hy - 0.02, hz - 0.01)), "body": list(at(0, 0.06, 0)), "base": list(base)}
    hotspot("cat", at(-0.02, 0.09, 0.02), (0.3, 0.24, 0.48))


# ──────────────────────────────── furniture ──────────────────────────────────

def armchair():
    at = (1.82, 0, 1.3)
    yaw = math.atan2(0.62, -0.78)

    def world(local):
        return xform([local], at, (0, yaw, 0))[0]

    def part(name, size, local, mat="velvet_gold", radius=0.05, seg=3, tilt=0.0, tex=0.5):
        verts, faces = rounded_box(size, radius, seg)
        uvs = geo.box_uvs(verts, faces, tex)
        placed = xform(xform(verts, local, (tilt, 0, 0)), at, (0, yaw, 0))
        make(name, placed, faces, uvs, mat=mat, group="loose:armchair", bake="map", sharp=60)

    def soft(name, size, local, tilt=0.0, **kw):
        obj = superellipsoid(name, size, (0, 0, 0), mat="velvet_gold", group="loose:armchair", nu=40, nv=18, tex=0.5, **kw)
        for v in obj.data.vertices:
            p = xform(xform([tuple(v.co)], local, (tilt, 0, 0)), at, (0, yaw, 0))[0]
            v.co = p

    part("chair_base", (0.82, 0.24, 0.72), (0, 0.25, 0))
    soft("chair_cushion", (0.56, 0.16, 0.6), (0, 0.43, 0.06), e1=0.55, e2=0.3, sag=0.02)
    part("chair_back", (0.8, 0.74, 0.17), (0, 0.74, -0.32), radius=0.08, tilt=-0.13)
    soft("chair_back_cushion", (0.55, 0.52, 0.17), (0, 0.76, -0.22), tilt=-0.13, e1=0.55, e2=0.55)
    for side in (-1, 1):
        part(f"chair_arm_{side}", (0.15, 0.26, 0.7), (side * 0.36, 0.49, 0.0), radius=0.06)
        roll = [world((side * 0.37, 0.615, -0.34)), world((side * 0.37, 0.615, 0.34))]
        tube(f"chair_roll_{side}", roll, 0.095, segments=16, mat="velvet_gold", group="loose:armchair", tex=0.5)
        part(f"chair_wing_{side}", (0.1, 0.34, 0.24), (side * 0.37, 0.95, -0.27), radius=0.05, tilt=-0.13)
        for dz in (-0.29, 0.29):
            lathe(f"chair_foot_{side}_{dz}", [(0, 0), (0.022, 0), (0.035, 0.09), (0.04, 0.13), (0, 0.13)], world((side * 0.33, 0, dz)),
                  mat="walnut", group="loose:armchair", bake="vertex", segments=10)

    def blanket(u, v):
        s = (u - 0.5) * 0.62
        half = 0.105
        if abs(s) <= half:
            x, y = 0.37 + s, 0.722 - (s / half) ** 2 * 0.02
        else:
            d = abs(s) - half
            x = 0.37 + math.copysign(half + min(d, 0.02), s)
            y = 0.702 - d
        z = -0.2 + v * 0.38 + 0.02 * math.sin(u * 9 + v * 4)
        x += 0.012 * math.sin(v * 21 + u * 5)
        return world((x, y, z))

    surface("blanket", blanket, 40, 16, uv=(1.1, 0.7), mat="tartan", group="loose:armchair", flip=True, sharp=70, bake="map")
    collider(1.34, 0.84, 2.32, 1.78)


def side_table():
    x, z = 2.62, 1.82
    top = 0.6
    lathe("side_top", [(0, -0.015), (0.25, -0.015), (0.27, 0.0), (0.25, 0.015), (0, 0.015)], (x, top, z), mat="walnut", segments=32)
    lathe("side_stem", [(0, 0), (0.17, 0), (0.16, 0.03), (0.035, 0.07), (0.028, 0.3), (0.045, 0.36), (0.025, 0.42), (0.03, 0.57), (0, 0.585)],
          (x, 0, z), mat="walnut", segments=20)
    y = top + 0.015
    lathe("mug", [(0, 0.002), (0.038, 0), (0.042, 0.01), (0.042, 0.095), (0.036, 0.097), (0.035, 0.08), (0, 0.08)], (x - 0.09, y, z - 0.06),
          mat="ceramic_red", group="loose:mug", bake="vertex", segments=28)
    handle = [(x - 0.09 - 0.04, y + 0.075, z - 0.06), (x - 0.09 - 0.072, y + 0.07, z - 0.06), (x - 0.09 - 0.072, y + 0.035, z - 0.06),
              (x - 0.09 - 0.04, y + 0.028, z - 0.06)]
    tube("mug_handle", handle, 0.008, segments=8, mat="ceramic_red", group="loose:mug", bake="vertex")
    cylinder("cocoa", 0.035, 0.004, (x - 0.09, y + 0.079, z - 0.06), mat="cocoa", group="loose:mug", bake="vertex", segments=24)
    for k, (dx, dz) in enumerate(((-0.008, 0.004), (0.01, -0.008), (0.006, 0.014))):
        box(f"mallow_{k}", (0.017, 0.013, 0.017), (x - 0.09 + dx, y + 0.086, z - 0.06 + dz), rot=(0.2, k, 0.1), mat="ribbon_white",
            group="loose:mug", bake="vertex", radius=0.005, seg=1)
    ANCHORS["steam"] = [x - 0.09, y + 0.1, z - 0.06]
    lathe("plate", [(0, 0.004), (0.07, 0.004), (0.11, 0.018), (0.105, 0.022), (0.068, 0.01), (0, 0.01)], (x + 0.07, y, z + 0.06),
          mat="ceramic", group="loose:cookies", bake="vertex", segments=32)
    r = random.Random(41)
    for k, (dx, dz, dy) in enumerate(((-0.035, -0.015, 0.02), (0.035, -0.02, 0.02), (0.005, 0.04, 0.02), (0.002, 0.004, 0.034))):
        lathe(f"cookie_{k}", [(0, 0), (0.036, 0.001), (0.04, 0.008), (0.03, 0.015), (0, 0.017)], (x + 0.07 + dx, y + dy - 0.008, z + 0.06 + dz),
              mat="cookie", group="loose:cookies", bake="vertex", segments=16)
        for c in range(5):
            a, d = r.uniform(0, TAU), r.uniform(0, 0.026)
            sphere(f"chip_{k}_{c}", 0.0055, (x + 0.07 + dx + d * math.cos(a), y + dy + 0.006, z + 0.06 + dz + d * math.sin(a)),
                   mat="choc", group="loose:cookies", bake="vertex", segments=6, rings=4)
    collider(x - 0.32, z - 0.32, x + 0.32, z + 0.32)


def globe_table():
    x, z = TABLE
    lathe("table_foot", [(0, 0), (0.3, 0), (0.29, 0.035), (0.09, 0.075), (0.055, 0.14), (0.075, 0.24), (0.04, 0.32), (0.035, 0.55),
                         (0.07, 0.66), (0.14, 0.715), (0, 0.715)], (x, 0, z), mat="walnut", segments=32)
    cylinder("table_top", 0.41, 0.03, (x, 0.715, z), mat="walnut", segments=64, bevel=0.01)

    top_r = 0.425

    def cloth(u, v):
        a = u * TAU
        span = top_r + 0.33
        s = v * span
        if s <= top_r:
            r, y = s, TABLE_TOP - 0.012
        else:
            d = s - top_r
            bend = 0.035
            t = min(d / bend, math.pi / 2)
            r = top_r + bend * math.sin(t)
            y = TABLE_TOP - 0.012 - bend * (1 - math.cos(t)) - max(0.0, d - bend * math.pi / 2)
            flare = min(1.0, d / 0.2)
            r += (0.02 + 0.03 * math.sin(a * 11 + math.sin(a * 3))) * flare * (d / 0.33)
        return (x + r * math.cos(a), y, z - r * math.sin(a))

    surface("tablecloth", cloth, 144, 26, uv=(8, 2.5), wrap_u=True, mat="velvet_red", sharp=75, flip=False)
    hem = [cloth(i / 144, 1.0) for i in range(144)]
    tube("cloth_hem", hem, 0.009, segments=6, closed=True, mat="ribbon_gold", bake="vertex")
    cylinder("runner", 0.3, 0.004, (x, TABLE_TOP - 0.0115, z), mat="linen", segments=64, tex=0.4)
    ring = [(x + 0.292 * math.cos(TAU * i / 72), TABLE_TOP - 0.0068, z + 0.292 * math.sin(TAU * i / 72)) for i in range(72)]
    tube("runner_hem", ring, 0.0035, segments=5, closed=True, mat="ribbon_gold", bake="vertex")

    # base of the globe
    y = TABLE_TOP - 0.008
    lathe("globe_base", [(0, 0), (0.2, 0), (0.207, 0.014), (0.188, 0.022), (0.178, 0.05), (0.19, 0.062), (0.172, 0.075),
                         (0.152, 0.1), (0.162, 0.112), (0.15, 0.122), (0, 0.122)], (x, y, z), mat="walnut", segments=64)
    for ry, rr in ((0.015, 0.209), (0.112, 0.163)):
        tube(f"base_band_{ry}", [(x + rr * math.cos(TAU * i / 64), y + ry, z + rr * math.sin(TAU * i / 64)) for i in range(64)],
             0.0055, segments=6, closed=True, mat="brass", bake="vertex")
    ANCHORS["plaque"] = {"c": [x, y + 0.044, z], "r": 0.1815}
    ANCHORS["globe"] = {"c": list(GLOBE_CENTRE), "r": GLOBE_RADIUS, "base": y + 0.122}
    hotspot("globe", GLOBE_CENTRE, (0.46, 0.46, 0.46))

    # the button nobody is supposed to press
    bx, bz = x - 0.3, z + 0.215
    lathe("button_base", [(0, 0), (0.078, 0), (0.08, 0.012), (0.07, 0.016), (0.066, 0.03), (0.056, 0.034), (0, 0.034)], (bx, y, bz),
          mat="brass", segments=36, bake="vertex")
    ANCHORS["button"] = [bx, y + 0.034, bz]
    hotspot("button", (bx, y + 0.06, bz), (0.17, 0.12, 0.17))
    ANCHORS["sign"] = [x + 0.3, TABLE_TOP - 0.008, z + 0.21]
    ANCHORS["letter"] = [x + 0.02, TABLE_TOP - 0.005, z + 0.305]
    hotspot("letter", (x + 0.02, TABLE_TOP + 0.02, z + 0.31), (0.2, 0.08, 0.16))
    collider(x - 0.47, z - 0.47, x + 0.47, z + 0.47)


def rug():
    cx, cz, w, d = 0.72, 0.02, 3.0, 2.25
    y = 0.011

    def top(u, v):
        return (cx - w / 2 + u * w, y + 0.0015 * fbm((u * 9, v * 7, 0), 3), cz + d / 2 - v * d)

    obj = surface("rug", top, 40, 30, uv=(1, 1), mat="rug")
    layer = obj.data.uv_layers["uv0"]
    for loop, data in zip(obj.data.loops, layer.data):
        co = obj.data.vertices[loop.vertex_index].co
        data.uv = ((co.z - (cz - d / 2)) / d, (co.x - (cx - w / 2)) / w)
    edge = [(cx - w / 2, y - 0.004, cz - d / 2), (cx + w / 2, y - 0.004, cz - d / 2), (cx + w / 2, y - 0.004, cz + d / 2),
            (cx - w / 2, y - 0.004, cz + d / 2)]
    for a, b in zip(edge, edge[1:] + edge[:1]):
        tube(f"rug_edge_{a[0]}_{a[2]}_{b[0]}_{b[2]}", [a, b], 0.008, segments=6, mat="ribbon_red", bake="vertex")
    fringe = Needles(random.Random(77))
    r = random.Random(78)
    for x, direction in ((cx - w / 2, -1), (cx + w / 2, 1)):
        z = cz - d / 2 + 0.015
        while z < cz + d / 2 - 0.01:
            fringe.add((x, y - 0.006, z), (direction, -0.02, r.uniform(-0.16, 0.16)), r.uniform(0.055, 0.085), 0.012, lin("#d8c8a0"))
            z += 0.017
    fringe.build("rug_fringe")


# ────────────────────────────────── the tree ─────────────────────────────────

TREE = (2.34, -2.04)


def tree():
    x, z = TREE
    r = random.Random(1224)
    lathe("pot", [(0, 0), (0.17, 0), (0.2, 0.03), (0.245, 0.3), (0.265, 0.31), (0.265, 0.345), (0.23, 0.35), (0.22, 0.32), (0, 0.32)],
          (x, 0, z), mat="pot", segments=36)
    for ry, rr in ((0.08, 0.212), (0.27, 0.243)):
        tube(f"pot_band_{ry}", [(x + rr * math.cos(TAU * i / 48), ry, z + rr * math.sin(TAU * i / 48)) for i in range(48)], 0.009,
             segments=6, closed=True, mat="ribbon_gold", bake="vertex")
    cylinder("trunk", 0.065, 1.5, (x, 0.3, z), top=0.02, mat="bark", segments=10, tex=0.3, bake="vertex")
    # dark heart so the tree doesn't look see-through
    lathe("tree_heart", [(0, 0.55), (0.27, 0.62), (0.2, 1.0), (0.21, 1.02), (0.13, 1.5), (0.14, 1.52), (0.05, 2.05), (0, 2.2)], (x, 0, z),
          mat="needles", segments=18, tint=lin("#0d2415"), bake="vertex")

    greens = [lin("#1d4a2a"), lin("#245a33"), lin("#2d6b3c"), lin("#17402a"), lin("#2a6340")]
    needles = Needles(r)
    ornaments = []
    colors = ["#b5121f", "#d9a63a", "#c9d0d8", "#1d4a8c", "#b5121f", "#d9a63a"]
    tiers = 11
    for t in range(tiers):
        f = t / (tiers - 1)
        y = 0.56 + f ** 0.95 * 1.62
        radius = 0.76 * (1 - f) ** 0.82 + 0.11
        count = 10 if f < 0.55 else 7
        offset = r.uniform(0, TAU)
        for b in range(count):
            a = offset + TAU * b / count + r.uniform(-0.18, 0.18)
            out = Vector((math.cos(a), 0, math.sin(a)))
            side = Vector((-math.sin(a), 0, math.cos(a)))
            length = radius * r.uniform(0.82, 1.08)
            start = Vector((x, y + r.uniform(-0.04, 0.04), z))
            mid = start + out * length * 0.55 + Vector((0, -0.05 - 0.05 * (1 - f), 0))
            end = start + out * length + Vector((0, -0.075 * (1 - f) + 0.02, 0))
            pts = [start, mid, end]
            # keep branches off the two walls behind the tree
            for p in pts[1:]:
                p.x = min(p.x, HW - 0.09)
                p.z = max(p.z, -HD + 0.09)
            tube(f"branch_{t}_{b}", [tuple(p) for p in pts], lambda s: 0.011 * (1 - s) + 0.003, segments=4, caps=False,
                 mat="bark", bake="vertex", tex=0.3)
            needles.twig(mid, end, count=42, length=0.062, width=0.0105, colors=greens, spread=1.05)
            needles.twig(start.lerp(mid, 0.4), mid, count=24, length=0.06, width=0.0105, colors=greens, spread=1.1)
            twigs = 6 if length > 0.4 else 4
            for k in range(twigs):
                s = 0.3 + 0.66 * (k + 0.5) / twigs
                base = start.lerp(mid, s * 2) if s < 0.5 else mid.lerp(end, s * 2 - 1)
                for sgn in (-1, 1):
                    if r.random() < 0.18:
                        continue
                    reach = (0.17 * (1 - s) + 0.07) * r.uniform(0.8, 1.2) * (0.6 + 0.4 * (1 - f))
                    tip = base + side * sgn * reach + out * reach * 0.6 + Vector((0, r.uniform(-0.05, 0.02), 0))
                    tip.x = min(tip.x, HW - 0.06)
                    tip.z = max(tip.z, -HD + 0.06)
                    needles.twig(base, tip, count=22, length=0.054, width=0.0095, colors=greens, spread=1.0)
            visible = not (end.x > HW - 0.2 or end.z < -HD + 0.2)
            if visible and (t * 3 + b) % 3 == 0 and t < tiers - 1:
                size = 0.047 - 0.018 * f
                p = end + Vector((0, -0.05 - size * 0.6, 0)) - out * 0.04
                ornaments.append([p.x, p.y, p.z, size, colors[(t + b) % len(colors)]])
                tube(f"hanger_{t}_{b}", [tuple(p + Vector((0, size, 0))), tuple(p + Vector((0, size + 0.045, 0)))], 0.0018, segments=3, caps=False,
                     mat="gold", bake="vertex")
    # leader shoot
    needles.twig((x, 2.06, z), (x, 2.36, z), count=150, length=0.07, width=0.01, colors=greens, spread=0.9)
    needles.build("tree_needles")
    ANCHORS["ornaments"] = ornaments

    for i in range(150):
        f = (i + 0.5) / 150
        a = f * TAU * 8.6 + r.uniform(-0.15, 0.15)
        y = 0.62 + f * 1.62 + r.uniform(-0.02, 0.02)
        level = max(0.0, min(1.0, (y - 0.56) / 1.62))
        radius = (0.76 * (1 - level) ** 0.82 + 0.11) * 0.9
        px, pz = x + radius * math.cos(a), z + radius * math.sin(a)
        if px > HW - 0.1 or pz < -HD + 0.1:
            continue
        ANCHORS.setdefault("fairy", []).append([px, y - 0.04, pz, "tree"])
    # tinsel
    path = []
    for i in range(240):
        f = i / 239
        a = -f * TAU * 5.2 + 1.0
        y = 0.72 + f * 1.4 - abs(math.sin(a * 3.5)) * 0.045
        level = max(0.0, min(1.0, (y - 0.56) / 1.62))
        radius = (0.76 * (1 - level) ** 0.82 + 0.11) * 0.97
        path.append((min(x + radius * math.cos(a), HW - 0.08), y, max(z + radius * math.sin(a), -HD + 0.08)))
    tube("tinsel", path, 0.0065, segments=5, mat="ribbon_gold", bake="vertex")

    # star
    points = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        rr = 0.14 if i % 2 == 0 else 0.062
        points.append((rr * math.cos(a), rr * math.sin(a)))
    extrude("tree_star", points, 0.035, (x, 2.45, z), rot=(0, -0.75, 0), mat="star", bevel=0.012, bake="none")
    ANCHORS["star"] = [x, 2.45, z]
    hotspot("tree", (x, 1.3, z + 0.1), (1.1, 1.7, 1.1))
    collider(x - 0.82, -HD, HW, z + 0.82)

    # toy train track
    track_r = 0.66
    for off in (-0.028, 0.028):
        rr = track_r + off
        pts = [(x + rr * math.cos(TAU * i / 96), 0.022, z + rr * math.sin(TAU * i / 96)) for i in range(96)]
        tube(f"rail_{off}", pts, 0.0055, segments=5, closed=True, mat="iron", bake="vertex")
    for i in range(48):
        a = TAU * i / 48
        box(f"sleeper_{i}", (0.1, 0.012, 0.025), (x + track_r * math.cos(a), 0.01, z + track_r * math.sin(a)), rot=(0, -a, 0),
            mat="oak", radius=0.003, seg=1, bake="vertex")
    ANCHORS["track"] = {"c": [x, 0.03, z], "r": track_r}


def present(name, size, at, yaw, paper, ribbon, group):
    quadrant = paper % 4
    verts, faces = rounded_box(size, 0.012, 2)
    uvs = geo.box_uvs(verts, faces, 0.5)
    lo_u = [min(u for u, _ in uvs), min(v for _, v in uvs)]
    span = max(max(u for u, _ in uvs) - lo_u[0], max(v for _, v in uvs) - lo_u[1])
    du, dv = (quadrant % 2) * 0.5, 0.5 - (quadrant // 2) * 0.5
    uvs = [(du + 0.01 + (u - lo_u[0]) / span * 0.48, dv + 0.01 + (v - lo_u[1]) / span * 0.48) for u, v in uvs]
    make(name, xform(verts, at, (0, yaw, 0)), faces, uvs, mat="wrap", group=group, bake="map")
    w, h, d = size
    for tag, s in (("a", (w * 0.13, h + 0.008, d + 0.008)), ("b", (w + 0.008, h + 0.008, d * 0.13))):
        box(f"{name}_ribbon_{tag}", s, at, rot=(0, yaw, 0), mat=ribbon, radius=0.004, seg=1, group=group, bake="vertex")
    bow(f"{name}_bow", (at[0], at[1] + h / 2 + 0.018, at[2]), min(w, d) * 0.28, ribbon, group=group, rot=(-0.35, yaw, 0))


def presents():
    x, z = TREE
    present("gift_a", (0.3, 0.22, 0.28), (x - 0.42, 0.11, z + 0.2), 0.35, 0, "ribbon_gold", "loose:gift0")
    present("gift_b", (0.2, 0.3, 0.2), (x + 0.36, 0.15, z + 0.3), -0.3, 1, "ribbon_red", "loose:gift1")
    present("gift_c", (0.34, 0.13, 0.24), (x - 0.02, 0.065, z + 0.46), 0.1, 2, "ribbon_red", "loose:gift2")
    present("gift_d", (0.22, 0.16, 0.22), (x - 0.45, 0.08, z - 0.3), -0.5, 3, "ribbon_white", "loose:gift3")
    present("gift_e", (0.15, 0.11, 0.15), (x - 0.4, 0.275, z + 0.18), -0.2, 3, "ribbon_white", "loose:gift4")
    # where the waiting list leaves its parcels
    ANCHORS["waiting"] = [[1.38, 0.0, -1.55], [1.5, 0.0, -1.12], [1.86, 0.0, -0.98], [2.34, 0.0, -1.06], [1.14, 0.0, -1.95], [2.8, 0.0, -1.12]]


def build():
    walls()
    mouldings()
    timbers()
    window()
    window_seat()
    curtains()
    window_garland()
    switch()
    desk()
    desk_chair()
    nightstand()
    bed()
    door()
    coat_hooks()
    bookshelf()
    painting()
    sconces()
    chandelier()
    fireplace()
    stocking_prototype()
    cat()
    armchair()
    side_table()
    globe_table()
    rug()
    tree()
    presents()
    ANCHORS["room"] = {"hw": HW, "hd": HD, "eave": H_EAVE, "ridge": H_RIDGE}
