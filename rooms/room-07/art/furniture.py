"""Everything the keeper owned. Each piece is built at the origin and then carried to its place."""
import math

import bmesh
import bpy
from cloth import drape, pillow
from kit import *
from materials import *
from shell import DOME_Z, GLASS_R, HATCH, SILL_Z, dome_height

#: circles you cannot walk through: (x, y, radius)
OBSTACLES = [(0, 0, 1.30), (*polar(HATCH[0], HATCH[1]).xy, 0.80)]
#: named points the page needs: name -> (x, y, z)
ANCHORS = {}


def carry(objs, angle, r, z=0.0, turn=0.0, coll="static"):
    """Local +x points out of the room at `angle`; `turn` spins the piece first."""
    for o in objs:
        p = polar(r, angle, z)
        place(o, p, (0, 0, angle + turn), apply=o.users_collection[0].name != "moving")
    return objs


def carried(v, angle, r, z=0.0, turn=0.0):
    return Matrix.Translation(polar(r, angle, z)) @ Matrix.Rotation(rad(angle + turn), 4, "Z") @ Vector(v)


# ---------------------------------------------------------------- control stand

STAND = (-83.0, 1.78)  # angle, distance
CONSOLE_TILT = 24.0


def control_stand():
    """Where the keeper stood his watch: the lamp switch on the left, the horn on the right."""
    col = [(0.21, 0.0), (0.21, 0.02), (0.19, 0.035), (0.13, 0.05), (0.115, 0.075), (0.08, 0.10), (0.062, 0.14), (0.055, 0.22), (0.052, 0.60), (0.058, 0.78), (0.085, 0.84), (0.10, 0.86), (0.10, 0.885), (0.0, 0.885)]
    flute = lambda a, t: 1 - 0.055 * max(0, math.cos(a * 12)) if 0.42 < t < 0.80 else 1
    parts = [lathe("column", rounded(col, 0.008), PAINT_IRON, 72, ripple=flute)]
    for z, r in ((0.082, 0.112), (0.80, 0.072)):
        parts.append(lathe("band", rounded([(r - 0.02, z - 0.012), (r + 0.004, z - 0.007), (r + 0.004, z + 0.007), (r - 0.02, z + 0.012)], 0.003), BRASS, 48))
    # The console leans towards whoever stands in front of it (+x, out of the room's middle).
    w, d, h = 0.60, 0.40, 0.085
    tilt = lambda o: place(place(o, rot=(0, CONSOLE_TILT, 0)), (0.0, 0, 1.0))
    parts.append(tilt(box("console", (d, w, h), MAHOGANY, bevel=0.012, seg=3, grain=1)))
    parts.append(tilt(box("console_rim", (d - 0.03, w - 0.03, 0.010), BRASS, (0, 0, h / 2 + 0.003), bevel=0.003)))
    parts.append(tilt(box("console_face", (d - 0.06, w - 0.06, 0.008), PAINT_IRON, (0, 0, h / 2 + 0.0065), bevel=0.002)))
    top = h / 2 + 0.0105
    for y in (-1, 1):
        for x in (-1, 1):
            parts.append(tilt(lathe("screw", rounded([(0.009, 0), (0.009, 0.003), (0.0, 0.0045)], 0.001), BRASS, 14, loc=(x * (d / 2 - 0.022), y * (w / 2 - 0.022), h / 2 + 0.007))))
    parts.append(box("bracket", (0.10, 0.20, 0.09), PAINT_IRON, (0, 0, 0.93), bevel=0.02, seg=3))

    # Seen from the front the switch is on the left. The front looks along -x, so left is -y... of +x.
    ys, yb = -0.135, 0.135
    slab = tilt(box("switch_slab", (0.25, 0.125, 0.020), PORCELAIN, (0.0, ys, top + 0.010), bevel=0.006, seg=3))
    parts.append(slab)
    for x in (-0.085, 0.085):
        for y in (-0.028, 0.028):
            parts.append(tilt(box("clip", (0.030, 0.0035, 0.032), COPPER, (x, ys + y - 0.004, top + 0.034), bevel=0.001, seg=1)))
            parts.append(tilt(box("clip", (0.030, 0.0035, 0.032), COPPER, (x, ys + y + 0.004, top + 0.034), bevel=0.001, seg=1)))
            parts.append(tilt(box("clip_foot", (0.036, 0.020, 0.005), COPPER, (x, ys + y, top + 0.0215), bevel=0.001, seg=1)))
    for y in (-0.028, 0.028):
        parts.append(tilt(box("hinge", (0.020, 0.020, 0.030), COPPER, (0.0, ys + y, top + 0.032), bevel=0.003)))
    lever = []
    for y in (-0.028, 0.028):
        lever.append(box("blade", (0.105, 0.0045, 0.018), COPPER, (0.050, y, 0), bevel=0.001, seg=1, coll="moving"))
    lever.append(box("bridge", (0.018, 0.076, 0.014), EBONY, (0.108, 0, 0), bevel=0.003, coll="moving"))
    grip = lathe("grip", rounded([(0.0, 0.0), (0.011, 0.0), (0.0105, 0.012), (0.014, 0.022), (0.018, 0.045), (0.016, 0.066), (0.009, 0.078), (0.0, 0.080)], 0.004), EBONY, 24, coll="moving")
    lever.append(place(grip, (0.112, 0, 0.004)))
    lever = join("lever", lever, "moving")
    # Hinge: moving parts keep their own origin. The page turns them around local y.
    hinge = Matrix.Translation((0, 0, 1.0)) @ Matrix.Rotation(rad(CONSOLE_TILT), 4, "Y") @ Matrix.Translation((0, ys, top + 0.042))
    lever.matrix_basis = hinge

    parts.append(tilt(lathe("button_plate", rounded([(0.0, 0.0), (0.098, 0.0), (0.098, 0.006), (0.090, 0.011), (0.074, 0.012), (0.070, 0.022), (0.060, 0.024), (0.056, 0.012), (0.0, 0.012)], 0.003), BRASS, 64, loc=(0.010, yb, top))))
    for i in range(6):
        a = 60 * i + 30
        parts.append(tilt(lathe("bolt", rounded([(0.0055, 0), (0.0055, 0.004), (0, 0.0055)], 0.001), BRASS, 12, loc=(0.010 + 0.086 * math.cos(rad(a)), yb + 0.086 * math.sin(rad(a)), top + 0.010))))
    button = lathe("button", rounded([(0.053, -0.012), (0.053, 0.014), (0.050, 0.024), (0.036, 0.032), (0.018, 0.0355), (0.0, 0.0365)], 0.004), RED, 56, coll="moving")
    button.matrix_basis = Matrix.Translation((0, 0, 1.0)) @ Matrix.Rotation(rad(CONSOLE_TILT), 4, "Y") @ Matrix.Translation((0.010, yb, top + 0.012))

    # Engraved plates, read from the front: text up is towards -x.
    plates = [("plate_lamp", 0.150, 0.030, (0.156, ys)), ("plate_horn", 0.210, 0.045, (0.140, yb)), ("plate_light", 0.052, 0.020, (-0.150, ys))]
    for name, pw, ph, (x, y) in plates:
        if name == "plate_light":
            continue
        q = picture(name, pw, ph, PRINTED, PRINT[name])
        place(q, rot=(0, 0, 90))
        parts.append(tilt(place(q, (x, y, top + 0.0012))))
    jewel = lathe("jewel", rounded([(0.0, 0.0), (0.014, 0.0), (0.014, 0.006), (0.011, 0.007), (0.010, 0.014), (0.0, 0.018)], 0.002), RED, 24, loc=(-0.128, yb, top))
    parts.append(tilt(jewel))

    angle, r = STAND
    carry([join("stand", parts)], angle, r)
    carry([lever, button], angle, r)
    OBSTACLES.append((*polar(r, angle).xy, 0.34))
    ANCHORS["lever"] = carried((0.05, ys, 1.0 + 0.06), angle, r)
    ANCHORS["button"] = carried((0.02, yb, 1.0 + 0.055), angle, r)


# ---------------------------------------------------------------- bed


def bed():
    """Local +x is the head. Brass bedstead, feather pillows, a quilt sewn from signal flags."""
    metal = []
    W, X = 0.80, 1.03
    for y in (-W, W):
        metal.append(box("bed_rail", (2.02, 0.030, 0.13), MAHOGANY, (0, y * 0.985, 0.335), bevel=0.005))
    for x, high, crown in ((X, 1.12, 0.20), (-X, 0.74, 0.10)):
        for y in (-W, W):
            prof = [(0.0, 0.0), (0.026, 0.0), (0.030, 0.02), (0.018, 0.05), (0.021, 0.08), (0.021, high - 0.03), (0.030, high - 0.015), (0.030, high), (0.018, high + 0.012), (0.014, high + 0.03), (0.0, high + 0.03)]
            metal.append(lathe("bed_post", rounded(prof, 0.006), BRASS, 24, loc=(x, y, 0)))
            metal.append(ball("bed_knob", 0.034, BRASS, (x, y, high + 0.055), 22))
            metal.append(lathe("bed_collar", rounded([(0.02, 0.30), (0.030, 0.305), (0.030, 0.365), (0.02, 0.37)], 0.004), BRASS, 20, loc=(x, y, 0)))
        rail = curve([(x, -W, high - 0.09), (x, -W * 0.72, high - 0.03), (x, -W * 0.36, high + crown * 0.75), (x, 0, high + crown), (x, W * 0.36, high + crown * 0.75), (x, W * 0.72, high - 0.03), (x, W, high - 0.09)], 8)
        metal.append(tube("bed_crown", rail, 0.0165, BRASS, 14, up=(1, 0, 0)))
        low = 0.40
        metal.append(tube("bed_low", [(x, -W, low), (x, W, low)], 0.0125, BRASS, 12, up=(1, 0, 0)))
        mid = high - 0.17
        metal.append(tube("bed_mid", [(x, -W, mid), (x, W, mid)], 0.0105, BRASS, 12, up=(1, 0, 0)))
        n = 9
        for i in range(1, n):
            y = -W + 2 * W * i / n
            top = min((p for p in rail), key=lambda p: abs(p.y - y)).z
            metal.append(tube("bed_rod", [(x, y, low), (x, y, top)], 0.0070, BRASS, 10, up=(1, 0, 0)))
            metal.append(ball("bed_bead", 0.0155, BRASS, (x, y, mid), 14))
        for y0 in (-0.267, 0.267, 0.0):  # scrolls in the crown
            ring = [(x, y0 + 0.062 * math.cos(TAU * i / 28), mid + (top_of(rail, y0) - mid) * 0.5 + 0.062 * math.sin(TAU * i / 28)) for i in range(28)]
            if top_of(rail, y0) - mid > 0.15:
                metal.append(sweep("bed_ring", ring, circle(0.006, 8), BRASS, up=(1, 0, 0), closed=True))
    metal = join("bedstead", metal)

    base = box("mattress_base", (1.98, 1.54, 0.14), LINEN, (0, 0, 0.36), bevel=0.03, seg=3, grain=0)
    mattress = box("mattress", (1.99, 1.55, 0.22), LINEN, (0, 0, 0.53), bevel=0.075, seg=5, grain=0)

    pillows = [
        pillow("pillow_a", 0.74, 0.50, 0.105, LINEN, (0.72, -0.37, 0.735), (0, -36, 4)),
        pillow("pillow_b", 0.74, 0.50, 0.105, LINEN, (0.72, 0.38, 0.735), (0, -34, -3)),
        pillow("pillow_c", 0.66, 0.46, 0.095, LINEN, (0.50, -0.34, 0.735), (2, -22, -8)),
        pillow("pillow_d", 0.40, 0.40, 0.085, WOOL_MUSTARD, (0.40, 0.30, 0.760), (0, -40, 12)),
    ]
    top = 0.645
    quilt = drape("quilt", 1.42, 2.26, 84, 132, QUILT, (-0.31, 0, top + 0.02), [mattress, base], puff=0.013, seed=3, shrink=-0.045)
    # The turned-down edge of the top sheet.
    fold = drape("sheet_fold", 0.34, 2.12, 24, 124, LINEN, (0.42 - 0.17, 0, top + 0.075), [quilt, mattress], puff=0.004, seed=8, shrink=-0.05, frames=40)
    throw = drape("throw", 0.62, 2.05, 40, 120, WOOL_NAVY, (-0.70, 0.02, top + 0.11), [quilt, mattress], puff=0.007, seed=5, shrink=-0.06, frames=46, turn=4)
    pieces = [metal, base, mattress, quilt, fold, throw, *pillows]
    angle, r = 180.0, 3.70
    carry(pieces, angle, r)
    for x in (-0.75, -0.25, 0.25, 0.75):
        for y in (-0.45, 0.45):
            OBSTACLES.append((*carried((x, y, 0), angle, r).xy, 0.52))
    ANCHORS["bed"] = carried((-0.1, 0, 0.8), angle, r)
    ANCHORS["cat"] = carried((-0.56, 0.34, top + 0.045), angle, r)


def carry_cat(parts):
    """Lets the cat down on the throw, with a little of his weight in it."""
    p = ANCHORS["cat"]
    quilt = bpy.data.objects["throw"]
    hit = max((v.co.z for v in quilt.data.vertices if (v.co.xy - p.xy).length < 0.13), default=p.z)
    for o in parts:
        place(o, (p.x, p.y, hit - 0.016), (0, 0, 118))
    flow = parts[0].data.attributes["Flow"].data  # turns with him
    r = Matrix.Rotation(rad(118), 3, "Z")
    for v in flow:
        v.vector = r @ v.vector
    ANCHORS["cat"] = Vector((p.x, p.y, hit + 0.07))


def top_of(rail, y):
    return min(rail, key=lambda p: abs(p.y - y)).z


def bedside():
    parts = [
        lathe("bt_top", rounded([(0.0, 0.625), (0.235, 0.625), (0.245, 0.635), (0.245, 0.648), (0.232, 0.655), (0.0, 0.655)], 0.004), MAHOGANY, 56),
        lathe("bt_leg", rounded([(0.03, 0.16), (0.048, 0.18), (0.034, 0.22), (0.026, 0.30), (0.036, 0.40), (0.024, 0.50), (0.030, 0.58), (0.060, 0.612), (0.060, 0.626)], 0.008), MAHOGANY, 28),
    ]
    for i in range(3):
        a = 120 * i + 30
        path = curve([(0.02, 0, 0.21), (0.10, 0, 0.19), (0.17, 0, 0.085), (0.225, 0, 0.018)], 6)
        leg = sweep("bt_foot", path, rounded_rect(-0.014, 0.014, -0.018, 0.018, 0.006), MAHOGANY, up=(0, 0, 1), radius=lambda t: 1.15 - 0.35 * t)
        parts.append(place(leg, rot=(0, 0, a)))
    parts += oil_lamp((0.045, 0.02, 0.655))
    parts.append(book((0.17, 0.115, 0.028), (-0.075, -0.075, 0.669), 24, 0.03))
    parts.append(book((0.15, 0.10, 0.020), (-0.070, -0.070, 0.693), 9, 0.47))
    angle, r = 209.0, 4.24
    carry([join("bedside", parts)], angle, r)
    OBSTACLES.append((*polar(r, angle).xy, 0.40))
    ANCHORS["bedside_flame"] = carried((0.045, 0.02, 0.655 + 0.205), angle, r)


def oil_lamp(p):
    x, y, z = p
    out = [
        lathe("ol_base", rounded([(0.0, 0.0), (0.062, 0.0), (0.064, 0.008), (0.050, 0.018), (0.026, 0.028), (0.022, 0.050), (0.034, 0.068), (0.054, 0.086), (0.060, 0.108), (0.052, 0.128), (0.030, 0.140), (0.030, 0.152), (0.036, 0.156), (0.036, 0.170), (0.012, 0.174), (0.012, 0.182), (0.0, 0.184)], 0.005), BRASS, 40, loc=p),
        lathe("ol_glass", [(0.026, 0.168), (0.030, 0.180), (0.043, 0.205), (0.044, 0.222), (0.034, 0.250), (0.024, 0.285), (0.022, 0.350), (0.023, 0.372)], GLASS_CLEAR, 32, loc=p, crease=None),
        lathe("ol_wheel", rounded([(0, -0.003), (0.011, -0.003), (0.011, 0.003), (0, 0.003)], 0.001), BRASS, 16, rot=(0, 90, 0), loc=(x + 0.052, y, z + 0.163)),
        tube("ol_stub", [(x + 0.03, y, z + 0.163), (x + 0.052, y, z + 0.163)], 0.0025, BRASS, 8),
    ]
    return out


SPINES = 16


def book(size, loc, turn=0.0, tone=None, upright=False):
    """Pages, boards and a spine. `size` is height, depth, thickness; it lies flat unless upright."""
    h, d, t = size
    tone = RNG.random() if tone is None else tone
    col = int(tone * SPINES) % SPINES
    u0, u1 = (col + 0.06) / SPINES, (col + 0.94) / SPINES
    verts, faces, uvs = [], [], []

    def slab(x0, x1, y0, y1, z0, z1, uvrect):
        b = len(verts)
        for z in (z0, z1):
            for x_, y_ in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
                verts.append((x_, y_, z))
        for q in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            faces.append([b + i for i in q])
            ua, va, ub, vb = uvrect
            uvs.extend([(ua, va), (ub, va), (ub, vb), (ua, vb)])

    cover = (u0 + 0.004, 0.02, u1 - 0.004, 0.10)
    board = 0.0028
    slab(-h / 2, h / 2, -d / 2, d / 2, -t / 2, -t / 2 + board, cover)
    slab(-h / 2, h / 2, -d / 2, d / 2, t / 2 - board, t / 2, cover)
    slab(-h / 2 + 0.004, h / 2 - 0.004, -d / 2 + 0.002, d / 2 - 0.005, -t / 2 + board, t / 2 - board, (0.02, 0.955, 0.98, 0.985))
    # A rounded spine along x at -d/2.
    n = 6
    b = len(verts)
    for i in range(n + 1):
        a = math.pi * i / n
        yy, zz = -d / 2 - math.sin(a) * min(0.006, t * 0.25), -t / 2 * math.cos(a)
        verts += [(-h / 2, yy, zz), (h / 2, yy, zz)]
    for i in range(n):
        q = b + 2 * i
        faces.append((q, q + 1, q + 3, q + 2))
        ua, ub = u1 - (u1 - u0) * i / n, u1 - (u1 - u0) * (i + 1) / n
        uvs.extend([(ua, 0.12), (ua, 0.93), (ub, 0.93), (ub, 0.12)])
    s = 1 - RNG.random() * 0.25
    o = raw("book", verts, faces, uvs, BOOKS, tint=(s, s, s), crease=30)
    if upright:
        place(o, rot=(0, -90, 0))
        place(o, rot=(0, 0, 90))
    return place(o, loc, (0, 0, turn))


# ---------------------------------------------------------------- desk

DESK_ANGLE = 0.0
#: areas of the printed sheet (public/room/tex/printed): u0, v0, u1, v1
PRINT = {
    "plate_horn": (0.0, 0.875, 0.583, 1.0),
    "plate_lamp": (0.0, 0.7865, 0.4425, 0.875),
    "letter": (0.0, 0.0, 0.37, 0.50),
    "chart": (0.37, 0.0, 1.0, 0.46),
    "clock": (0.60, 0.76, 0.84, 1.0),
    "barometer": (0.60, 0.50, 0.84, 0.74),
    "portrait": (0.0, 0.52, 0.18, 0.77),
}


def desk():
    a0, a1 = -17.0, 17.0
    parts = [ring_slab("desk_top", 3.93, 4.602, 0.738, 0.775, a0, a1, MAHOGANY, 0.010, 24)]
    parts.append(ring_slab("desk_leather", 4.00, 4.54, 0.774, 0.7765, a0 + 1.6, a1 - 1.6, LEATHER_DARK, 0.001, 24))
    for s0, s1 in ((-16.4, -9.2), (9.2, 16.4)):
        parts.append(ring_slab("desk_ped", 4.02, 4.58, 0.075, 0.738, s0, s1, MAHOGANY, 0.006, 6))
        parts.append(ring_slab("desk_foot", 4.035, 4.56, 0.0, 0.080, s0 + 0.25, s1 - 0.25, EBONY, 0.006, 6))
        for i, (z0, z1) in enumerate(((0.10, 0.33), (0.345, 0.545), (0.56, 0.715))):
            parts.append(ring_slab("drawer", 4.006, 4.024, z0, z1, s0 + 0.45, s1 - 0.45, MAHOGANY, 0.005, 6, tint=shade(0.16)))
            m = (s0 + s1) / 2
            zc = (z0 + z1) / 2
            cup = lathe("cup", rounded([(0.0, 0.0), (0.030, 0.0), (0.028, 0.009), (0.018, 0.017), (0.0, 0.019)], 0.003), BRASS, 24)
            place(cup, scale=(0.62, 1.25, 1))
            place(cup, rot=(0, -90, 0))
            parts.append(place(place(cup, (4.007, 0, zc)), rot=(0, 0, m)))
    parts.append(ring_slab("desk_drawer", 4.008, 4.05, 0.64, 0.722, -8.4, 8.4, MAHOGANY, 0.005, 10))
    for m in (-5, 5):
        k = lathe("knob", rounded([(0.012, 0.0), (0.006, 0.004), (0.006, 0.012), (0.013, 0.020), (0.012, 0.026), (0.0, 0.029)], 0.003), BRASS, 20)
        parts.append(place(place(place(k, rot=(0, -90, 0)), (4.008, 0, 0.681)), rot=(0, 0, m)))
    join("desk", parts)
    for a in (-14, -7, 0, 7, 14):
        OBSTACLES.append((*polar(4.40, a).xy, 0.62))
    z = 0.7765
    logbook(z)
    desk_things(z)


def logbook(z):
    """An open book. The page paints the two leaves with the live calendar."""
    w, h = 0.30, 0.40  # one leaf
    spread = lambda s: 0.010 + 0.026 * (1 - math.exp(-s * 13)) * (1 - 0.62 * s**1.5)
    n = 18
    verts, faces, uvs = [], [], []
    xs = [-(1 - i / n) ** 1.6 for i in range(n)] + [(i / n) ** 1.6 for i in range(n + 1)]
    for s in xs:
        for r in (-h / 2, h / 2):
            verts.append((r, -s * w, spread(abs(s))))
    for i in range(len(xs) - 1):
        q = 2 * i
        faces.append((q, q + 2, q + 3, q + 1))
        ua, ub = 0.5 + xs[i] * 0.5, 0.5 + xs[i + 1] * 0.5
        uvs += [(ua, 0), (ub, 0), (ub, 1), (ua, 1)]
    leaves = raw("log_leaves", verts, faces, uvs, material("log_leaves", (0.72, 0.62, 0.44)), crease=None)
    fix_dir(leaves)
    # The cut edges of the paper, and the boards.
    ev, ef, eu = [], [], []
    border = [(x, y, z_) for (x, y, z_) in verts[0::2]] + [(x, y, z_) for (x, y, z_) in reversed(verts[1::2])]
    for x, y, z_ in border:
        ev += [(x, y, 0.006), (x, y, z_)]
    m = len(border)
    for i in range(m):
        j = (i + 1) % m
        ef.append((2 * i, 2 * j, 2 * j + 1, 2 * i + 1))
        eu += [(i * 0.02, 0), (i * 0.02 + 0.02, 0), (i * 0.02 + 0.02, 0.03), (i * 0.02, 0.03)]
    edge = raw("log_edges", ev, ef, eu, PAPER, tint=(0.82, 0.78, 0.70), crease=40)
    fix_winding(edge)
    cover = box("log_cover", (h + 0.022, 2 * w + 0.026, 0.007), LEATHER, (0, 0, 0.0035), bevel=0.003, grain=1)
    ribbon = sweep("ribbon", curve([(h / 2 - 0.01, 0.012, 0.030), (0.05, 0.014, 0.034), (-h / 2 + 0.03, 0.028, 0.033), (-h / 2 - 0.02, 0.034, 0.012), (-h / 2 - 0.09, 0.050, 0.002)], 8), [(-0.006, -0.0004), (0.006, -0.0004), (0.006, 0.0004), (-0.006, 0.0004)], RED, up=(0, 0, 1))
    r = 4.235
    carry([leaves, edge, cover, ribbon], DESK_ANGLE, r, z)
    ANCHORS["log"] = carried((0, 0, 0.03), DESK_ANGLE, r, z)


def fix_dir(obj):
    if sum(p.normal.z for p in obj.data.polygons) < 0:
        obj.data.flip_normals()


def desk_things(z):
    # Chart and letter, slightly curled.
    curl = lambda t: 0.0015 + 0.016 * max(0, abs(t - 0.5) * 2 - 0.62) ** 1.5 * 3
    chart = picture("chart", 0.62, 0.46, PRINTED, PRINT["chart"], bend=curl, n=20)
    place(chart, rot=(0, 0, -90 + 9))
    carry([chart], 7.6, 4.26, z)
    letter = picture("letter", 0.205, 0.28, PRINTED, PRINT["letter"], bend=lambda t: 0.0022 + 0.010 * max(0, t - 0.6) ** 2 * 5, n=12)
    place(letter, rot=(0, 0, -90 - 11))
    carry([letter], -6.4, 4.17, z)
    ANCHORS["letter"] = polar(4.17, -6.4, z + 0.01)

    # Emeralite desk lamp, patented 1909: brass, and a green glass shade over an opal inside.
    lamp = [lathe("dl_base", rounded([(0.0, 0.0), (0.082, 0.0), (0.084, 0.010), (0.070, 0.022), (0.030, 0.030), (0.014, 0.045), (0.011, 0.06)], 0.005), BRASS, 44)]
    lamp.append(tube("dl_stem", curve([(0, 0, 0.05), (0, 0, 0.17), (-0.015, 0, 0.27), (-0.07, 0, 0.315)], 8), 0.0085, BRASS, 14, up=(0, 1, 0)))
    lamp.append(ball("dl_knuckle", 0.015, BRASS, (-0.07, 0, 0.315), 16))
    sec = []
    for i in range(15):
        a = rad(200 - 165 * i / 14)
        sec.append((0.075 * math.cos(a), 0.062 * math.sin(a)))
    ln = 0.135
    verts, faces, uvs = [], [], []
    ys = [-1, -0.97, -0.88, -0.6, 0, 0.6, 0.88, 0.97, 1]
    k = [0.80, 0.93, 1, 1, 1, 1, 1, 0.93, 0.80]
    for y, kk in zip(ys, k):
        verts += [(x * kk, y * ln, zz * kk) for x, zz in sec]
    m = len(sec)
    for i in range(len(ys) - 1):
        for j in range(m - 1):
            faces.append((i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j))
            uvs += [(ys[i], j / m), (ys[i], (j + 1) / m), (ys[i + 1], (j + 1) / m), (ys[i + 1], j / m)]
    for i in (0, len(ys) - 1):
        faces.append(tuple(i * m + j for j in range(m)))
        uvs += [(0.5, j / m) for j in range(m)]
    shade_ = raw("dl_shade", verts, faces, uvs, GLASS_GREEN, crease=40)
    fix_winding(shade_)
    inner = copy(shade_, "dl_opal")
    inner.data.materials.clear()
    inner.data.materials.append(material("opal", (0.9, 0.85, 0.7)))
    place(inner, scale=0.965)
    inner.data.flip_normals()
    for o in (shade_, inner):
        place(place(o, rot=(0, -14, 0)), (-0.072, 0, 0.322))
    lamp += [shade_, inner]
    chain = [ball("bead", 0.0022, BRASS, (-0.10, 0.05, 0.305 - 0.0062 * i), 8) for i in range(11)]
    lamp += chain
    carry([join("desk_lamp", lamp)], 12.6, 4.43, z)
    ANCHORS["desk_lamp"] = carried((-0.075, 0, 0.30), 12.6, 4.43, z)

    # The candle that burns while a room is held.
    stick = [lathe("cs_dish", rounded([(0.0, 0.0), (0.048, 0.0), (0.066, 0.004), (0.075, 0.022), (0.072, 0.022), (0.062, 0.010), (0.045, 0.004), (0.0, 0.004)], 0.002), BRASS, 40)]
    stick.append(lathe("cs_socket", rounded([(0.020, 0.004), (0.013, 0.012), (0.0135, 0.042), (0.019, 0.046), (0.019, 0.050), (0.0125, 0.051), (0.0125, 0.03), (0.0, 0.03)], 0.002), BRASS, 28))
    loop = [(-0.074 - 0.020 + 0.022 * math.cos(TAU * i / 20), 0, 0.022 + 0.022 * math.sin(TAU * i / 20)) for i in range(20)]
    stick.append(sweep("cs_ring", loop, circle(0.0036, 8), BRASS, up=(0, 1, 0), closed=True))
    carry([join("candlestick", stick)], -10.9, 4.42, z)
    candle = lathe("candle", rounded([(0.0112, 0.0), (0.0112, 0.985), (0.0095, 1.0), (0.004, 0.99), (0.0, 0.988)], 0.0008), WAX, 24, coll="moving")
    carry([candle], -10.9, 4.42, z + 0.036)
    ANCHORS["candle"] = polar(4.42, -10.9, z + 0.036)

    ink = [box("ink_tray", (0.085, 0.17, 0.012), MAHOGANY, (0, 0, 0.006), bevel=0.004, grain=1)]
    for y in (-0.045, 0.045):
        ink.append(lathe("ink_pot", rounded([(0.0, 0.012), (0.024, 0.012), (0.026, 0.018), (0.026, 0.038), (0.016, 0.046), (0.016, 0.052), (0.018, 0.054), (0.018, 0.060), (0.0, 0.064)], 0.003), BRASS if y > 0 else PORCELAIN, 28, loc=(0.008, y, 0)))
    pen = sweep("pen", [(0, -0.095, 0), (0, -0.02, 0), (0, 0.075, 0)], circle(0.0038, 10), EBONY, radius=lambda t: 0.8 + 0.5 * t)
    ink.append(place(pen, (-0.028, 0.0, 0.0165)))
    carry([join("inkstand", ink)], 1.2, 4.505, z)

    pile = []
    zz = 0.0
    for i, (h, d, t, tone) in enumerate(((0.25, 0.185, 0.042, 0.05), (0.225, 0.165, 0.034, 0.52), (0.205, 0.145, 0.024, 0.83))):
        pile.append(book((h, d, t), (0, 0, zz + t / 2), 90 + (-7, 6, 15)[i], tone))
        zz += t
    pile.append(place(mug(), (0.0, 0.01, zz)))
    carry(pile, -14.6, 4.36, z)

    lens = lathe("mag_rim", rounded([(0.042, -0.004), (0.047, -0.004), (0.047, 0.004), (0.042, 0.004), (0.042, -0.004)], 0.0015), BRASS, 40)
    grip = place(lathe("mag_grip", rounded([(0.0, 0.0), (0.006, 0.002), (0.007, 0.02), (0.009, 0.06), (0.008, 0.095), (0.0, 0.10)], 0.003), EBONY, 16), (-0.05, 0, 0), (0, -90, 0))
    carry([join("magnifier", [lens, grip])], 5.6, 4.13, z + 0.012, turn=40)

    clock = [
        lathe("clock_case", rounded([(0.0, 0.0), (0.092, 0.0), (0.098, 0.008), (0.098, 0.048), (0.108, 0.054), (0.108, 0.062), (0.094, 0.070), (0.088, 0.064), (0.088, 0.058)], 0.004), BRASS, 56),
    ]
    face = picture("clock_face", 0.178, 0.178, PRINTED, PRINT["clock"])
    clock.append(place(face, (0, 0, 0.058), (0, 0, 90)))
    clock = join("clock", clock)
    place(clock, rot=(0, -78, 0))
    foot = box("clock_foot", (0.07, 0.15, 0.026), MAHOGANY, (0.015, 0, 0.013), bevel=0.006, grain=1)
    place(clock, (0.045, 0, 0.112))
    carry([clock, foot], 20.5, 4.80, SILL_Z)
    for name, ln_, w_ in (("clock_hour", 0.044, 0.0075), ("clock_minute", 0.066, 0.0050)):
        hand = box(name, (ln_, w_, 0.0012), EBONY, (ln_ / 2 - 0.008, 0, 0), bevel=0.0004, seg=1, coll="moving")
        hand.matrix_basis = Matrix.Translation((0.045, 0, 0.112)) @ Matrix.Rotation(rad(-78), 4, "Y") @ Matrix.Translation((0, 0, 0.0605 if name == "clock_hour" else 0.0625))
        carry([hand], 20.5, 4.80, SILL_Z)


def mug():
    body = lathe("mug", rounded([(0.0, 0.004), (0.030, 0.004), (0.033, 0.0), (0.037, 0.004), (0.038, 0.080), (0.036, 0.082), (0.034, 0.078), (0.033, 0.066), (0.0, 0.066)], 0.002), PORCELAIN, 36)
    handle = tube("mug_ear", curve([(0.036, 0, 0.066), (0.060, 0, 0.064), (0.064, 0, 0.040), (0.050, 0, 0.018), (0.036, 0, 0.018)], 6), 0.0048, PORCELAIN, 10, up=(0, 1, 0))
    tea = lathe("tea", [(0.0, 0.0675), (0.0335, 0.0675)], LEATHER_DARK, 28)
    fix_dir(tea)
    return join("mug", [body, handle, tea])


def chair():
    """A captain's chair, pushed back as if he had just stood up. Local +x is forward."""
    parts = []
    seat = [(0.0, 0.445), (0.10, 0.443), (0.19, 0.452), (0.212, 0.458), (0.222, 0.450), (0.222, 0.430), (0.205, 0.420), (0.0, 0.420)]
    s = lathe("seat", list(reversed(rounded(seat, 0.006))), MAHOGANY, 48)
    fix_winding(s)
    place(s, scale=(1.0, 1.05, 1))
    parts.append(s)
    for a in (42, 138, 222, 318):
        top, foot = polar(0.145, a, 0.43), polar(0.245, a, 0.0)
        parts.append(tube("leg", [top.lerp(foot, t) for t in (0, 0.12, 0.3, 0.5, 0.52, 0.56, 0.58, 0.8, 1)], 0.017, MAHOGANY, 14, radius=lambda t: 0.82 + 0.35 * math.sin(math.pi * min(1, t * 1.25)) + (0.28 if 0.47 < t < 0.66 else 0), up=(0.3, 0.2, 1)))
    for a, b in ((42, 318), (138, 222)):
        parts.append(tube("stretcher", [polar(0.205, a, 0.17), polar(0.205, b, 0.17)], 0.010, MAHOGANY, 10, up=(0, 0, 1)))
    parts.append(tube("stretcher", [polar(0.205, 42, 0.17).lerp(polar(0.205, 318, 0.17), 0.5), polar(0.205, 138, 0.17).lerp(polar(0.205, 222, 0.17), 0.5)], 0.010, MAHOGANY, 10, up=(0, 0, 1)))
    rail = [Vector((0.262 * math.cos(rad(a)) - 0.01, 0.272 * math.sin(rad(a)), 0.695 + 0.035 * max(0, -math.cos(rad(a))))) for a in range(38, 323, 9)]
    parts.append(sweep("arm_rail", rail, rounded_rect(-0.030, 0.030, -0.011, 0.011, 0.006), MAHOGANY, up=(0, 0, 1)))
    crest = [Vector((0.262 * math.cos(rad(a)) - 0.022, 0.272 * math.sin(rad(a)), 0.78)) for a in range(128, 233, 7)]
    parts.append(sweep("crest", crest, rounded_rect(-0.009, 0.009, -0.052, 0.042, 0.007), MAHOGANY, up=(0, 0, 1)))
    for a in range(48, 313, 24):
        b = polar(0.19, a, 0.445)
        t = Vector((0.262 * math.cos(rad(a)) - 0.01, 0.272 * math.sin(rad(a)), 0.695 + 0.03 * max(0, -math.cos(rad(a)))))
        parts.append(tube("spindle", [b.lerp(t, k / 6) for k in range(7)], 0.0085, MAHOGANY, 10, radius=lambda t: 0.8 + 0.6 * math.sin(math.pi * t) ** 2))
    angle, r = -4.0, 3.36
    carry([join("chair", parts)], angle, r, turn=-24)
    OBSTACLES.append((*polar(r, angle).xy, 0.36))


# ---------------------------------------------------------------- stove corner


def stove():
    """Local +x is the door. It faces the middle of the room."""
    body = [(0.0, 0.165), (0.225, 0.165), (0.240, 0.175), (0.240, 0.195), (0.212, 0.215), (0.205, 0.29), (0.215, 0.325), (0.258, 0.42), (0.276, 0.52), (0.268, 0.62), (0.228, 0.735), (0.205, 0.775), (0.212, 0.800), (0.240, 0.812), (0.246, 0.828), (0.240, 0.845), (0.0, 0.845)]
    ribs = lambda a, t: 1 + 0.012 * abs(math.cos(a * 9)) if 0.36 < t < 0.72 else 1
    parts = [lathe("stove", rounded(body, 0.010), IRON, 72, ripple=ribs)]
    for z, r in ((0.306, 0.218), (0.752, 0.226)):
        parts.append(lathe("stove_band", rounded([(r - 0.02, z - 0.013), (r + 0.004, z - 0.008), (r + 0.004, z + 0.008), (r - 0.02, z + 0.013)], 0.004), BRASS, 64))
    for a in (45, 135, 225, 315):
        path = curve([(0.16, 0, 0.19), (0.235, 0, 0.155), (0.225, 0, 0.075), (0.265, 0, 0.018)], 7)
        leg = sweep("stove_leg", path, rounded_rect(-0.017, 0.017, -0.013, 0.013, 0.007), IRON, up=(0, 1, 0), radius=lambda t: 1.35 - 0.6 * t + (0.35 if t > 0.92 else 0))
        parts.append(place(leg, rot=(0, 0, a)))
    # The door: an iron frame around a mica window with the fire behind it.
    r = 0.292
    frame = []
    for a0, a1, z0, z1 in ((-27, 27, 0.605, 0.640), (-27, 27, 0.415, 0.450), (-27, -20, 0.45, 0.605), (20, 27, 0.45, 0.605), (-7.4, -4.6, 0.45, 0.605), (4.6, 7.4, 0.45, 0.605)):
        frame.append(ring_slab("door", r - 0.020, r + 0.012, z0, z1, a0, a1, IRON, 0.004, 8))
    parts += frame
    parts.append(ring_slab("fire_window", r - 0.012, r - 0.004, 0.448, 0.607, -21, 21, EMBER, 0.001, 10))
    for a in range(-16, 17, 8):
        parts.append(ring_slab("ash_slot", 0.2135, 0.2165, 0.245, 0.275, a - 2.4, a + 2.4, EMBER, 0.001, 2))
    knob = lathe("door_knob", rounded([(0.006, 0.0), (0.006, 0.022), (0.014, 0.028), (0.017, 0.042), (0.012, 0.054), (0.0, 0.058)], 0.004), BRASS, 24)
    parts.append(place(place(place(knob, rot=(0, 90, 0)), (r + 0.008, 0, 0.525)), rot=(0, 0, 23.5)))
    parts.append(lathe("lid", rounded([(0.0, 0.845), (0.088, 0.845), (0.088, 0.851), (0.082, 0.853), (0.0, 0.853)], 0.002), IRON, 40, loc=(0.075, 0, 0)))
    # The flue goes straight up and out through the dome.
    angle, dist = 47.0, 3.92
    fx = -0.085
    top = dome_height(dist + 0.085) + 0.05
    flue = [lathe("flue", [(0.066, 0.84), (0.066, top)], IRON, 32, loc=(fx, 0, 0))]
    for z in (0.86, 1.62, 2.55, 3.48, 4.41):
        flue.append(lathe("flue_ring", rounded([(0.064, z - 0.020), (0.0725, z - 0.016), (0.0725, z + 0.016), (0.064, z + 0.020)], 0.003), IRON, 32, loc=(fx, 0, 0)))
    damper = tube("damper", [(fx + 0.06, 0, 1.35), (fx + 0.112, 0, 1.35)], 0.004, BRASS, 10)
    flue.append(damper)
    flue.append(ball("damper_knob", 0.012, BRASS, (fx + 0.116, 0, 1.35), 14))
    slope = math.degrees(math.atan2(dome_height(dist - 0.1) - dome_height(dist + 0.1), 0.2))
    collar = lathe("flue_collar", rounded([(0.060, 0.0), (0.135, 0.0), (0.135, 0.008), (0.090, 0.016), (0.075, 0.045), (0.060, 0.05)], 0.004), COPPER, 40)
    fix_winding(collar)
    place(collar, rot=(180, 0, 0))
    place(collar, (fx, 0, dome_height(dist + 0.085) + 0.012), (0, -slope, 0))
    kettle_ = kettle((0.075, 0.0, 0.853))
    carry([join("stove", parts + flue + kettle_)], angle, dist, turn=180)
    carry([collar], angle, dist, turn=180)
    OBSTACLES.append((*polar(dist, angle).xy, 0.52))
    ANCHORS["stove"] = carried((0.30, 0, 0.52), angle, dist, turn=180)
    ANCHORS["kettle"] = carried((0.075 + 0.14, 0.05, 1.03), angle, dist, turn=180)
    hearth = ring_slab("hearth", 3.38, 4.72, 0.0, 0.030, angle - 9.5, angle + 9.5, STONE, 0.008, 10)

    scuttle = [lathe("scuttle", rounded([(0.0, 0.012), (0.095, 0.012), (0.10, 0.0), (0.105, 0.012), (0.118, 0.10), (0.150, 0.255), (0.158, 0.262), (0.152, 0.268), (0.143, 0.258), (0.113, 0.11), (0.0, 0.05)], 0.004), COPPER, 40)]
    scuttle.append(tube("bail", curve([(0, -0.150, 0.25), (0, -0.13, 0.36), (0, 0, 0.41), (0, 0.13, 0.36), (0, 0.150, 0.25)], 7), 0.0048, IRON, 10, up=(1, 0, 0)))
    for i in range(34):
        a, rr = RNG.random() * TAU, 0.118 * math.sqrt(RNG.random())
        c = ball("coal", 0.024 + RNG.random() * 0.016, EBONY, segs=7)
        place(c, (rr * math.cos(a), rr * math.sin(a), 0.225 + RNG.random() * 0.035 + 0.03 * (1 - rr / 0.12)), (RNG.random() * 360, RNG.random() * 360, 0), (1, 0.8, 0.7))
        mark_sharp(c.data, 5)
        scuttle.append(c)
    carry([join("scuttle", scuttle)], 34.5, 4.24, turn=30)
    OBSTACLES.append((*polar(4.24, 34.5).xy, 0.32))


def kettle(p):
    body = [(0.0, 0.0), (0.082, 0.0), (0.092, 0.010), (0.096, 0.045), (0.082, 0.092), (0.050, 0.118), (0.046, 0.122), (0.044, 0.128), (0.020, 0.136), (0.0, 0.138)]
    out = [lathe("kettle", rounded(body, 0.006), COPPER, 48, loc=p), ball("kettle_knob", 0.011, EBONY, (p[0], p[1], p[2] + 0.148), 14)]
    spout = tube("spout", curve([(0.080, 0, 0.040), (0.120, 0, 0.060), (0.132, 0, 0.105), (0.158, 0, 0.128)], 7), 0.015, COPPER, 14, up=(0, 1, 0), radius=lambda t: 1.15 - 0.55 * t)
    handle = tube("kettle_bail", curve([(0, -0.052, 0.112), (0, -0.062, 0.180), (0, 0, 0.222), (0, 0.062, 0.180), (0, 0.052, 0.112)], 7), 0.0055, COPPER, 12, up=(1, 0, 0))
    grip = tube("kettle_grip", curve([(0, -0.036, 0.209), (0, 0, 0.222), (0, 0.036, 0.209)], 6), 0.0095, EBONY, 12, up=(1, 0, 0))
    for o in (spout, handle, grip):
        out.append(place(place(o, rot=(0, 0, 20)), p))
    return out


STONE = material("stone", (0.10, 0.10, 0.10))


def armchair():
    """An oxblood club chair. Local +x is forward."""

    def cushion(name, size, loc, rot=(0, 0, 0), round_=0.42, dimple=None, mat=LEATHER, puff=0.0, res=5):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=2)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=2**res // 2 - 1, use_grid_fill=True)
        hx, hy, hz = (s / 2 for s in size)
        lim = round_ * min(hx, hy, hz) * 2
        for v in bm.verts:
            p = Vector((v.co.x * hx, v.co.y * hy, v.co.z * hz))
            core = Vector((max(-hx + lim, min(hx - lim, p.x)), max(-hy + lim, min(hy - lim, p.y)), max(-hz + lim, min(hz - lim, p.z))))
            d = p - core
            q = core + (d.normalized() * lim if d.length > lim else d)
            if puff:
                k = (1 - (p.x / hx) ** 2) * (1 - (p.y / hy) ** 2)
                q.z += math.copysign(puff * k, p.z) if abs(p.z) > hz * 0.3 else 0
            if dimple:
                q += dimple(p, hx, hy, hz)
            v.co = q
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        o = link(bpy.data.objects.new(name, me), "static")
        finish(o, 0, tint=(1, 1, 1))
        return place(o, loc, rot)

    def tufts(p, hx, hy, hz):
        if p.x < hx * 0.3:
            return Vector((0, 0, 0))
        out = 0
        for row in range(4):
            for col in range(6):
                y = (col - 2.5 + 0.5 * (row % 2)) * 0.118
                z = -0.15 + row * 0.115
                d2 = (p.y - y) ** 2 + (p.z - z) ** 2
                out -= 0.030 * math.exp(-d2 / 0.00055) + 0.014 * math.exp(-d2 / 0.0035)
        return Vector((out, 0, 0))

    parts = [
        cushion("ac_base", (0.70, 0.74, 0.26), (0.0, 0, 0.255), round_=0.16, res=4),
        cushion("ac_seat", (0.60, 0.50, 0.15), (0.055, 0, 0.435), round_=0.36, puff=0.024),
        cushion("ac_back", (0.20, 0.64, 0.66), (-0.300, 0, 0.690), (0, -11, 0), round_=0.34, dimple=tufts, res=6),
    ]
    for s in (-1, 1):
        parts.append(cushion("ac_arm", (0.66, 0.135, 0.36), (0.0, s * 0.318, 0.46), round_=0.22, res=4))
        roll = lathe("ac_roll", rounded([(0.0, -0.335), (0.082, -0.335), (0.092, -0.320), (0.094, -0.20), (0.094, 0.24), (0.090, 0.30), (0.0, 0.32)], 0.016), LEATHER, 36)
        place(roll, rot=(0, -90, 0))
        parts.append(place(roll, (0.0, s * 0.325, 0.635)))
        for i in range(12):
            a = TAU * i / 12
            parts.append(ball("stud", 0.0052, BRASS, (0.336, s * 0.325 + 0.072 * math.cos(a), 0.635 + 0.072 * math.sin(a)), 8))
        for x in (-0.27, 0.27):
            parts.append(lathe("ac_foot", rounded([(0.0, 0.0), (0.020, 0.0), (0.022, 0.02), (0.034, 0.05), (0.038, 0.10), (0.030, 0.13), (0.0, 0.13)], 0.006), EBONY, 20, loc=(x, s * 0.28, 0)))
    for i in range(24):
        parts.append(ball("stud", 0.0052, BRASS, (0.350, -0.30 + 0.60 * i / 23, 0.175), 8))
    chair_ = join("armchair", parts)
    blanket = drape("blanket", 0.50, 1.25, 38, 92, WOOL_MUSTARD, (0.02, 0.36, 0.86), [chair_], puff=0.006, seed=12, shrink=-0.05, frames=60, turn=8)
    angle, r = 76.0, 3.42
    carry([chair_, blanket], angle, r, turn=180 + 32)
    OBSTACLES.append((*polar(r, angle).xy, 0.60))
    ANCHORS["armchair"] = carried((0, 0, 0.8), angle, r)


# ---------------------------------------------------------------- the rest


def bookcase():
    a0, a1 = 91.0, 117.0
    parts = [
        ring_slab("bc_top", 4.44, 4.85, 0.700, 0.722, a0, a1, MAHOGANY, 0.005, 14),
        ring_slab("bc_mid", 4.47, 4.85, 0.375, 0.395, a0 + 0.3, a1 - 0.3, MAHOGANY, 0.004, 14),
        ring_slab("bc_low", 4.46, 4.85, 0.045, 0.070, a0 + 0.2, a1 - 0.2, MAHOGANY, 0.004, 14),
        ring_slab("bc_kick", 4.49, 4.85, 0.0, 0.05, a0 + 0.5, a1 - 0.5, EBONY, 0.004, 14),
        ring_slab("bc_back", 4.835, 4.85, 0.05, 0.71, a0 + 0.3, a1 - 0.3, MAHOGANY, 0.002, 14),
    ]
    for a in (a0, (a0 + a1) / 2 - 0.15, a1 - 0.32):
        parts.append(ring_slab("bc_side", 4.455, 4.85, 0.0, 0.705, a, a + 0.32, MAHOGANY, 0.003, 1))
    join("bookcase", parts)
    books = []
    for z, tall in ((0.070, 0.27), (0.395, 0.275)):
        for s0, s1 in ((a0 + 0.55, (a0 + a1) / 2 - 0.35), ((a0 + a1) / 2 + 0.35, a1 - 0.55)):
            a = s0
            while True:
                t = RNG.uniform(0.018, 0.048)
                da = math.degrees(t / 4.58)
                if a + da > s1:
                    break
                if RNG.random() < 0.06:
                    a += da * 1.5
                    continue
                h, d = RNG.uniform(0.66, 0.97) * tall, RNG.uniform(0.13, 0.19)
                b = book((h, d, t * 0.97), (0, 0, 0), 0, None, upright=True)
                # Upright books stand along z with their spines towards the room.
                place(b, rot=(0, 0, 180))
                lean = RNG.uniform(-1, 1) if RNG.random() < 0.8 else RNG.uniform(4, 7)
                place(b, rot=(lean, 0, 0))
                place(b, (4.53 + d / 2 + RNG.random() * 0.02, 0, z + h / 2 + 0.001))
                books.append(place(b, rot=(0, 0, a + da / 2)))
                a += da + 0.02
    join("books", books)
    # On the shelf below the glass: a conch, a ship in a bottle, a lantern.
    OBSTACLES.extend([(*polar(4.62, a).xy, 0.42) for a in (94, 100, 106, 112, 116)])


def telescope():
    """Local +x points out through the glass."""
    parts = []
    hub = Vector((0, 0, 1.30))
    for a in (0, 120, 240):
        foot = polar(0.44, a + 60)
        top = hub + polar(0.045, a + 60) + Vector((0, 0, -0.06))
        side = polar(1, a + 150)
        for s in (-1, 1):
            parts.append(sweep("tp_leg", [top + side * 0.020 * s, top.lerp(foot, 0.62) + side * 0.030 * s], rounded_rect(-0.010, 0.010, -0.014, 0.014, 0.004), OAK, up=side))
        parts.append(sweep("tp_leg_low", [top.lerp(foot, 0.42), foot + Vector((0, 0, 0.03))], rounded_rect(-0.013, 0.013, -0.013, 0.013, 0.004), OAK, up=side))
        for t in (0.44, 0.61):
            c = box("tp_clamp", (0.040, 0.090, 0.030), BRASS, bevel=0.004)
            m = top.lerp(foot, t)
            d = (foot - top).normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
            c.matrix_basis = Matrix.Translation(m) @ Matrix.Rotation(rad(a + 60), 4, "Z") @ Matrix.Rotation(rad(180 - math.degrees(math.atan2(0.40, 1.2))), 4, "Y")
            parts.append(bake_transform(c))
        parts.append(lathe("tp_spike", rounded([(0.0, 0.0), (0.004, 0.0), (0.014, 0.03), (0.016, 0.05), (0.0, 0.055)], 0.002), BRASS, 14, loc=foot))
        parts.append(tube("tp_brace", [top.lerp(foot, 0.52), Vector((0, 0, 0.66))], 0.005, BRASS, 8, up=(0, 0, 1)))
    parts.append(lathe("tp_ring", rounded([(0.0, 0.645), (0.030, 0.645), (0.030, 0.675), (0.0, 0.675)], 0.004), BRASS, 24))
    parts.append(lathe("tp_head", rounded([(0.0, 1.20), (0.070, 1.20), (0.074, 1.21), (0.074, 1.245), (0.050, 1.258), (0.024, 1.27), (0.020, 1.31), (0.032, 1.325), (0.032, 1.345), (0.0, 1.35)], 0.005), BRASS, 40))
    for y in (-0.062, 0.062):
        parts.append(box("tp_fork", (0.030, 0.010, 0.120), BRASS, (0, y, 1.395), bevel=0.004))
    parts.append(box("tp_yoke", (0.034, 0.134, 0.014), BRASS, (0, 0, 1.342), bevel=0.004))
    prof = [(0.0, -0.60), (0.018, -0.60), (0.022, -0.592), (0.022, -0.555), (0.015, -0.545), (0.015, -0.47), (0.027, -0.462), (0.027, -0.25), (0.036, -0.244), (0.036, -0.215), (0.033, -0.21), (0.044, -0.200), (0.046, -0.17), (0.044, -0.165), (0.044, 0.52), (0.056, 0.528), (0.058, 0.54), (0.058, 0.60), (0.054, 0.606), (0.050, 0.600), (0.050, 0.585), (0.0, 0.585)]
    scope = lathe("telescope", rounded(prof, 0.0035), BRASS, 48, coll="moving")
    place(scope, rot=(0, 90, 0))
    skin_ = lathe("scope_wrap", rounded([(0.0445, -0.10), (0.0475, -0.095), (0.0475, 0.36), (0.0445, 0.365)], 0.002), LEATHER_DARK, 40, coll="moving")
    place(skin_, rot=(0, 90, 0))
    trunnion = tube("trunnion", [(0, -0.075, 0), (0, 0.075, 0)], 0.010, BRASS, 14, coll="moving")
    finder = place(lathe("finder", rounded([(0.0, -0.20), (0.009, -0.20), (0.009, -0.12), (0.013, -0.115), (0.013, 0.10), (0.016, 0.105), (0.016, 0.13), (0.0, 0.128)], 0.002), BRASS, 24, coll="moving"), (-0.10, 0, 0.072), (0, 90, 0))
    scope = join("telescope", [scope, skin_, trunnion, finder], "moving")
    scope.matrix_basis = Matrix.Translation((0, 0, 1.425))
    angle, r = 128.0, 3.88
    carry([join("tripod", parts)], angle, r)
    carry([scope], angle, r)
    OBSTACLES.append((*polar(r, angle).xy, 0.52))
    ANCHORS["telescope"] = polar(r - 0.60, angle, 1.46)
    ANCHORS["telescope_pivot"] = polar(r, angle, 1.425)


def gramophone():
    """Local +x is away from the listener, towards the glass."""
    parts = [
        box("gc_body", (0.44, 0.52, 0.56), MAHOGANY, (0, 0, 0.36), bevel=0.006, grain=2),
        box("gc_top", (0.50, 0.58, 0.026), MAHOGANY, (0, 0, 0.652), bevel=0.008, grain=1),
        box("gc_plinth", (0.47, 0.55, 0.07), MAHOGANY, (0, 0, 0.045), bevel=0.008, grain=1),
    ]
    for y in (-0.128, 0.128):
        parts.append(box("gc_door", (0.016, 0.240, 0.50), MAHOGANY, (-0.225, y, 0.365), bevel=0.005, grain=2, tint=shade(0.2)))
        parts.append(box("gc_panel", (0.012, 0.165, 0.41), MAHOGANY, (-0.232, y, 0.365), bevel=0.008, seg=3, grain=2, tint=shade(0.3)))
        parts.append(ball("gc_knob", 0.010, BRASS, (-0.246, y * 0.12, 0.38), 14))
    z = 0.665
    parts += [
        box("gr_box", (0.34, 0.34, 0.125), MAHOGANY, (0.02, 0, z + 0.0725), bevel=0.008, seg=3, grain=1),
        box("gr_foot", (0.37, 0.37, 0.022), MAHOGANY, (0.02, 0, z + 0.011), bevel=0.007, grain=1),
        box("gr_lip", (0.355, 0.355, 0.012), MAHOGANY, (0.02, 0, z + 0.140), bevel=0.005, grain=1),
    ]
    deck = z + 0.146
    crank = [tube("gr_crank", curve([(0.02, -0.17, z + 0.075), (0.02, -0.235, z + 0.075), (0.02, -0.245, z + 0.070), (0.02, -0.250, z + 0.005), (0.02, -0.262, z - 0.010), (0.02, -0.285, z - 0.012)], 5), 0.0055, BRASS, 10, up=(1, 0, 0)), place(lathe("gr_grip", rounded([(0.0, 0.0), (0.010, 0.002), (0.013, 0.025), (0.010, 0.055), (0.0, 0.057)], 0.003), EBONY, 18), (0.02, -0.280, z - 0.012), (90, 0, 0))]
    parts += crank
    disc = lathe("disc", rounded([(0.0, 0.0), (0.127, 0.0), (0.127, 0.008), (0.1265, 0.0105), (0.044, 0.0100), (0.043, 0.0108), (0.004, 0.0108), (0.004, 0.018), (0.0, 0.019)], 0.0006, 1), EBONY, 72, coll="moving")
    label = lathe("disc_label", [(0.0, 0.0113), (0.042, 0.0113)], LEATHER, 40, coll="moving")
    fix_dir(label)
    dot = box("disc_dot", (0.016, 0.004, 0.0006), BRASS, (0.025, 0, 0.0117), bevel=0.0001, seg=1, coll="moving")
    disc = join("disc", [disc, label, dot], "moving")
    disc.matrix_basis = Matrix.Translation((-0.012, 0, deck))
    # Tone arm and the great brass horn above it.
    elbow = Vector((0.155, 0.0, deck + 0.085))
    parts.append(lathe("gr_bracket", rounded([(0.0, 0.0), (0.026, 0.0), (0.026, 0.01), (0.014, 0.018), (0.013, 0.07), (0.018, 0.075), (0.018, 0.090), (0.0, 0.095)], 0.004), BRASS, 24, loc=(0.155, 0, deck)))
    parts.append(tube("gr_arm", curve([elbow, elbow + Vector((-0.06, 0.028, 0.004)), elbow + Vector((-0.13, 0.055, -0.018)), elbow + Vector((-0.165, 0.060, -0.045))], 7), 0.0085, BRASS, 14, up=(0, 0, 1), radius=lambda t: 1.2 - 0.45 * t))
    parts.append(place(lathe("gr_box_s", rounded([(0.0, -0.008), (0.024, -0.008), (0.026, 0.0), (0.024, 0.008), (0.0, 0.008)], 0.002), BRASS, 28), elbow + Vector((-0.168, 0.060, -0.052)), (90, 0, 14)))
    path = curve([elbow, elbow + Vector((0.055, 0, 0.055)), elbow + Vector((0.075, 0, 0.17)), elbow + Vector((0.020, 0, 0.300)), elbow + Vector((-0.110, 0, 0.375)), elbow + Vector((-0.235, 0, 0.400))], 9)
    n, sides = len(path), 72
    verts, faces, uvs = [], [], []
    for i, p in enumerate(path):
        t = i / (n - 1)
        d = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        s = Vector((0, 1, 0))
        u = d.cross(s).normalized()
        rr = 0.011 + 0.045 * t + 0.235 * t**5.0
        for j in range(sides):
            a = TAU * j / sides
            petal = 1 + 0.085 * t**6 * (abs(math.cos(a * 4.5)) ** 0.6 - 0.5) * 2
            verts.append(p + (s * math.cos(a) + u * math.sin(a)) * rr * petal - d * 0.030 * t**8 * abs(math.sin(a * 4.5)))
    for i in range(n - 1):
        for j in range(sides):
            k = (j + 1) % sides
            faces.append((i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j))
            uvs += [(i * 0.03, j * 0.01), (i * 0.03, j * 0.01 + 0.01), (i * 0.03 + 0.03, j * 0.01 + 0.01), (i * 0.03 + 0.03, j * 0.01)]
    horn = raw("gr_horn", verts, faces, uvs, BRASS, crease=None)
    sol = horn.modifiers.new("t", "SOLIDIFY")
    sol.thickness = 0.0016
    apply_modifiers(horn)
    fix_winding(horn)
    parts.append(horn)
    angle, r = 151.5, 4.34
    carry([join("gramophone", parts)], angle, r)
    carry([disc], angle, r)
    OBSTACLES.append((*polar(r, angle).xy, 0.48))
    ANCHORS["gramophone"] = carried((-0.02, 0, deck + 0.02), angle, r)
    ANCHORS["horn_mouth"] = carried(path[-1], angle, r)


def sea_chest():
    """A chest with a diver's helmet on it. Local +x is the wall side."""
    L, D, H = 0.92, 0.46, 0.30
    parts = [box("ch_body", (D, L, H), OAK, (0, 0, H / 2 + 0.03), bevel=0.006, grain=1)]
    lid = []
    for i in range(9):
        a = math.pi * (0.5 + i) / 9
        x, z = -math.cos(a) * D / 2 * 0.96, H + 0.03 + math.sin(a) * 0.112
        s = box("ch_stave", (0.070, L + 0.012, 0.022), OAK, bevel=0.004, grain=1)
        lean = math.degrees(math.atan2(-math.cos(a) / (D / 2), math.sin(a) / 0.112))
        place(s, rot=(0, lean, 0))
        lid.append(place(s, (x, 0, z)))
    for y in (-L / 2 + 0.02, L / 2 - 0.02):
        lid.append(place(lathe("ch_end", [(0.0, -0.012), (0.222, -0.012), (0.222, 0.012), (0.0, 0.012)], OAK, 36, start=0, sweep=180), rot=(90, 0, 0), scale=(1, 1, 1)))
        place(lid[-1], scale=(1, 1, 0.5))
        place(lid[-1], (0, y, H + 0.03))
    parts += lid
    for y in (-0.30, 0.30):
        band = [(-D / 2 - 0.004, y, 0.03)] + [(-D / 2 - 0.004, y, H + 0.03)] + [(-math.cos(math.pi * i / 12) * (D / 2 + 0.006), y, H + 0.03 + math.sin(math.pi * i / 12) * 0.130) for i in range(1, 12)] + [(D / 2 + 0.004, y, H + 0.03), (D / 2 + 0.004, y, 0.03)]
        parts.append(sweep("ch_band", band, rounded_rect(-0.022, 0.022, -0.002, 0.003, 0.001), IRON, up=lambda p: Vector((p.x, 0, max(p.z - H - 0.03, 0.0001) * 1.6))))
    parts.append(box("ch_lock", (0.010, 0.075, 0.095), BRASS, (-D / 2 - 0.004, 0, H - 0.01), bevel=0.004))
    for s in (-1, 1):
        y = s * (L / 2 + 0.004)
        rope = curve([(-0.085, y, H * 0.80), (-0.075, y + s * 0.045, H * 0.62), (0, y + s * 0.060, H * 0.54), (0.075, y + s * 0.045, H * 0.62), (0.085, y, H * 0.80)], 7)
        parts.append(tube("ch_rope", rope, 0.011, ROPE, 10, up=(1, 0, 0)))
    chest = join("chest", parts)

    c = Vector((0.0, 0.02, H + 0.03 + 0.128))
    m = [lathe("dh_collar", rounded([(0.205, 0.0), (0.215, 0.008), (0.205, 0.022), (0.175, 0.060), (0.140, 0.088), (0.130, 0.100), (0.130, 0.112)], 0.006), COPPER, 64)]
    place(m[0], scale=(0.86, 1.08, 1))
    m.append(lathe("dh_ring", rounded([(0.120, 0.098), (0.152, 0.100), (0.158, 0.108), (0.158, 0.122), (0.150, 0.130), (0.120, 0.132)], 0.004), BRASS, 64))
    for i in range(12):
        a = 30 * i + 15
        m.append(lathe("dh_nut", rounded([(0.009, 0.0), (0.009, 0.012), (0.005, 0.016), (0.0, 0.017)], 0.002), BRASS, 8, loc=polar(0.143, a, 0.128)))
    m.append(lathe("dh_dome", [(0.142 * math.cos(math.pi * i / 40) ** 0.82 if i < 20 else 0.0, 0.128 + 0.045 + 0.150 * math.sin(math.pi * i / 40) - 0.045 * (1 - min(1, i / 3))) for i in range(21)], COPPER, 72, crease=None))
    m.append(lathe("dh_valve", rounded([(0.0, 0.318), (0.018, 0.318), (0.018, 0.334), (0.010, 0.340), (0.0, 0.342)], 0.003), BRASS, 20))
    glass = []
    for a, tilt_, size, z in ((180, 0, 0.060, 0.212), (90, 0, 0.044, 0.212), (270, 0, 0.044, 0.212), (180, 52, 0.040, 0.292)):
        prof = rounded([(size * 0.78, -0.022), (size * 1.0, -0.020), (size * 1.16, -0.004), (size * 1.16, 0.012), (size * 1.0, 0.020), (size * 0.80, 0.020), (size * 0.78, 0.010)], 0.003)
        port = lathe("dh_port", prof, BRASS, 40)
        pane = lathe("dh_pane", [(0.0, 0.009), (size * 0.5, 0.0085), (size * 0.79, 0.006)], VOID, 32)
        fix_dir(pane)
        group = [port, pane]
        if size > 0.05:
            for j in range(-1, 2):
                group.append(tube("dh_bar", [(-size * 0.98, j * size * 0.44, 0.024), (size * 0.98, j * size * 0.44, 0.024)], 0.0032, BRASS, 8))
        for j in range(6):
            group.append(lathe("dh_bolt", rounded([(0.0045, 0), (0.0045, 0.004), (0, 0.005)], 0.001), BRASS, 8, loc=polar(size * 1.06, 60 * j, 0.016)))
        g = join("dh_port", group)
        place(g, rot=(0, 90, 0))
        reach = 0.138 if tilt_ == 0 else 0.128
        place(g, (reach, 0, 0))
        place(g, rot=(0, -tilt_, 0))
        place(g, rot=(0, 0, a))
        m.append(place(g, (0, 0, z if tilt_ == 0 else 0.196)))
    helmet = join("helmet", m)
    place(helmet, c)
    angle, r = 234.0, 4.26
    carry([chest, helmet], angle, r)
    OBSTACLES.extend([(*carried((0, y, 0), angle, r).xy, 0.42) for y in (-0.28, 0.28)])
    ANCHORS["helmet"] = carried(c + Vector((-0.10, 0, 0.21)), angle, r)
    ANCHORS["helmet_inside"] = carried(c + Vector((-0.02, 0, 0.212)), angle, r)


def rug():
    """One long runner, woven as a ring around the lens."""
    r0, r1, n, m = 1.46, 2.72, 180, 7
    verts, faces, uvs, lit = [], [], [], []
    for i in range(n):
        a = TAU * i / n
        for j in range(m + 1):
            t = j / m
            edge = min(t, 1 - t)
            verts.append((*(polar(r0 + (r1 - r0) * t, 0).x * Vector((math.cos(a), math.sin(a)))), 0.0045 + 0.007 * min(1, edge * 14) + 0.0015 * math.sin(a * 23 + j) * math.sin(a * 7)))
    for i in range(n):
        k = (i + 1) % n
        for j in range(m):
            faces.append((i * (m + 1) + j, i * (m + 1) + j + 1, k * (m + 1) + j + 1, k * (m + 1) + j))
            u0, u1 = i / n * 12, (i + 1) / n * 12
            uvs += [(u0, j / m), (u0, (j + 1) / m), (u1, (j + 1) / m), (u1, j / m)]
            lit += [(u * 1.1 + i * 10 // n * 40.0, v * 1.26) for u, v in uvs[-4:]]
    o = raw("rug", verts, faces, uvs, RUG, crease=None, lit=lit)
    fix_dir(o)


def sill_things():
    """Small finds along the window shelf."""
    z = SILL_Z
    # Ship in a bottle.
    bottle = lathe("bottle", rounded([(0.0, -0.150), (0.050, -0.150), (0.064, -0.140), (0.067, -0.05), (0.066, 0.055), (0.052, 0.095), (0.022, 0.125), (0.018, 0.140), (0.018, 0.190), (0.021, 0.194), (0.021, 0.206), (0.015, 0.208)], 0.010), GLASS_CLEAR, 48, crease=None)
    cork = lathe("cork", rounded([(0.0, 0.19), (0.0145, 0.19), (0.016, 0.222), (0.0, 0.224)], 0.002), ROPE, 18)
    for o in (bottle, cork):
        place(o, rot=(90, 0, 0))
        place(o, (0, 0, 0.098))
    ship = []
    hull = []
    for i in range(9):
        t = i / 8
        y = -0.085 + 0.17 * t
        w = 0.017 * math.sin(math.pi * min(1, t * 1.15 + 0.12)) ** 0.7 if t < 0.95 else 0.002
        hull.append((y, w, 0.004 + 0.010 * (2 * t - 1) ** 2))
    v, f, uv = [], [], []
    for y, w, s in hull:
        v += [(-w, y, 0.018 + s), (-w * 0.75, y, 0.006), (0, y, 0.0), (w * 0.75, y, 0.006), (w, y, 0.018 + s)]
    for i in range(8):
        for j in range(4):
            f.append((i * 5 + j, i * 5 + j + 1, i * 5 + j + 6, i * 5 + j + 5))
            uv += [(0, 0), (0.01, 0), (0.01, 0.01), (0, 0.01)]
        f.append((i * 5 + 4, i * 5, i * 5 + 5, i * 5 + 9))
        uv += [(0, 0), (0.01, 0), (0.01, 0.01), (0, 0.01)]
    h = raw("hull", v, f, uv, EBONY, crease=40)
    fix_winding(h)
    ship.append(h)
    for y, tall in ((-0.045, 0.060), (0.0, 0.072), (0.042, 0.062)):
        ship.append(tube("mast", [(0, y, 0.015), (0, y, 0.020 + tall)], 0.0011, MAHOGANY, 6))
        for k in range(3):
            sw, sh = 0.030 - 0.006 * k, tall * 0.26
            sz = 0.030 + k * tall * 0.29
            q = picture("sail", sw * 2, sh, LINEN, (0, 0, 0.1, 0.1), bend=lambda t: 0.006 * math.sin(math.pi * t), n=5)
            back = copy(q, "sail_b")
            back.data.flip_normals()
            for qq in (q, back):
                place(qq, rot=(90, 0, 0))
                ship.append(place(qq, (0, y + 0.004, sz + sh / 2)))
    ship = join("ship", ship)
    place(ship, (0, -0.02, 0.060))
    cradle = [box("cradle", (0.10, 0.012, 0.045), MAHOGANY, (0, y, 0.0225), bevel=0.003, grain=0) for y in (-0.085, 0.06)]
    cradle.append(box("cradle", (0.020, 0.16, 0.010), MAHOGANY, (0, -0.012, 0.008), bevel=0.002))
    carry([bottle, cork, ship, *cradle], 103.0, 4.77, z)

    def conch(scale):
        v, f, uv = [], [], []
        turns, per, sec = 5.5, 22, 12
        n = int(turns * per)
        for i in range(n + 1):
            t = i / n
            g = math.exp(2.9 * (t - 1))
            a = t * turns * TAU
            R, Z = 0.055 * g, 0.115 * (1 - g)
            for j in range(sec):
                b = TAU * j / sec
                rr = 0.044 * g * (1 + 0.16 * max(0, math.cos(b)) * abs(math.sin(a * 4)) ** 3)
                v.append(((R + rr * math.cos(b)) * math.cos(a), (R + rr * math.cos(b)) * math.sin(a), Z + rr * 1.25 * math.sin(b)))
        for i in range(n):
            for j in range(sec):
                k = (j + 1) % sec
                f.append((i * sec + j, (i + 1) * sec + j, (i + 1) * sec + k, i * sec + k))
                uv += [(i * 0.01, j * 0.03), (i * 0.01 + 0.01, j * 0.03), (i * 0.01 + 0.01, j * 0.03 + 0.03), (i * 0.01, j * 0.03 + 0.03)]
        o = raw("conch", v, f, uv, SHELLS, crease=60)
        fix_winding(o)
        return place(o, scale=scale)

    carry([place(conch(1.15), (0, 0, 0.055), (76, 0, 40))], -31, 4.78, z)
    carry([place(conch(0.55), (0, 0, 0.028), (100, 20, 190))], 137, 4.78, z)

    def starfish(r):
        v, f, uv = [(0, 0, 0.022 * r / 0.08)], [], []
        n = 50
        for ring, (k, zf) in enumerate(((0.35, 0.95), (0.7, 0.62), (1.0, 0.0))):
            for i in range(n):
                a = TAU * i / n
                s = 0.36 + 0.64 * (0.5 + 0.5 * math.cos(5 * a)) ** 2.2
                v.append((r * k * s * math.cos(a), r * k * s * math.sin(a), 0.022 * r / 0.08 * zf))
        for i in range(n):
            j = (i + 1) % n
            f.append((0, 1 + i, 1 + j))
            uv += [(0, 0), (0.1, 0), (0.1, 0.1)]
            for k in range(2):
                b = 1 + k * n
                f.append((b + i, b + n + i, b + n + j, b + j))
                uv += [(0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1)]
        return raw("starfish", v, f, uv, SHELLS, tint=(1.0, 0.48, 0.30), crease=None)

    carry([place(starfish(0.085), rot=(0, 0, 20))], -27.4, 4.74, z)
    carry([place(starfish(0.055), rot=(0, 0, 60))], 199, 4.76, z)

    # A signal lantern, kept trimmed.
    lan = [
        lathe("ln_base", rounded([(0.0, 0.0), (0.070, 0.0), (0.074, 0.010), (0.074, 0.050), (0.056, 0.060), (0.0, 0.060)], 0.005), BRASS, 40),
        lathe("ln_glass", [(0.050, 0.060), (0.061, 0.085), (0.064, 0.125), (0.061, 0.165), (0.050, 0.190)], GLASS_CLEAR, 36, crease=None),
        lathe("ln_top", rounded([(0.052, 0.188), (0.070, 0.192), (0.066, 0.206), (0.040, 0.232), (0.036, 0.256), (0.046, 0.260), (0.044, 0.274), (0.0, 0.290)], 0.006), BRASS, 40),
    ]
    for i in range(6):
        a = 60 * i
        lan.append(tube("ln_wire", curve([polar(0.066, a, 0.056), polar(0.074, a, 0.125), polar(0.066, a, 0.194)], 6), 0.0024, BRASS, 8))
    lan.append(tube("ln_bail", curve([(0, -0.040, 0.24), (0, -0.078, 0.31), (0, 0, 0.375), (0, 0.078, 0.31), (0, 0.040, 0.24)], 7), 0.0032, BRASS, 8, up=(1, 0, 0)))
    carry([join("lantern", lan)], 219.5, 4.79, z)
    ANCHORS["lantern"] = polar(4.79, 219.5, z + 0.12)
    # Bottles that washed in.
    for i, (a, s, hh, tint) in enumerate(((-37.5, 0.9, 1.0, (0.35, 0.75, 0.55)), (-39.2, 0.75, 1.25, (0.8, 0.55, 0.25)), (165, 0.8, 1.1, (0.4, 0.7, 0.75)))):
        b = lathe("vial", rounded([(0.0, 0.0), (0.034, 0.0), (0.037, 0.008), (0.037, 0.085), (0.026, 0.110), (0.012, 0.125), (0.012, 0.158), (0.016, 0.160), (0.016, 0.170), (0.010, 0.171)], 0.005), GLASS_CLEAR, 32, tint=tint, crease=None)
        place(b, scale=(s, s, s * hh))
        carry([b], a, 4.80, z)


def build_furniture():
    rug()
    control_stand()
    desk()
    chair()
    stove()
    bookcase()
    telescope()
    gramophone()
    sea_chest()
    bedside()
    sill_things()
    armchair()
    bed()
