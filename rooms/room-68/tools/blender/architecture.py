"""The shell of the suite: walls, great clock, doors, balcony."""
import math
import random

import bmesh
from mathutils import Vector

from kit import (TAU, arch, box, circle, gear, grid, join, lathe, material, moulding, noise, place,
                 plate, prism, rect, tube)

HALF_W, HALF_D, HEIGHT = 5.0, 4.5, 5.6
WALL = 0.5
CLOCK_Z, CLOCK_R, CLOCK_Y = 2.8, 2.25, 4.75
DOOR_X, DOOR_HALF, DOOR_SPRING = 3.75, 0.75, 2.7
RAIL = 1.05  # height of the wainscot


def by_facing(obj, front, side):
    """Silk on the room side of a wall, plaster in its openings, nothing behind."""
    mesh = obj.data
    mesh.materials.clear()
    for name in (front, side):
        mesh.materials.append(material(name))
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y > 0.9], context="FACES")
    for face in bm.faces:
        face.material_index = 0 if face.normal.y < -0.9 else 1
    bm.to_mesh(mesh)
    bm.free()
    return obj


PANEL = [(0, 0), (0, 0.022), (0.012, 0.034), (0.03, 0.034), (0.038, 0.02), (0.055, 0.016), (0.055, 0)]
CASING = [(0, 0), (0, 0.045), (0.02, 0.06), (0.05, 0.06), (0.065, 0.045), (0.12, 0.04), (0.14, 0.025), (0.14, 0)]
# (out from the wall, down from the ceiling)
CORNICE = [(0.34, 0), (0.34, 0.05), (0.28, 0.07), (0.24, 0.13), (0.16, 0.17), (0.12, 0.22), (0.10, 0.30),
           (0.05, 0.32), (0.05, 0.36), (0, 0.36)]


def frame_on(name, wall, u0, z0, u1, z1, mat="lacquer", profile=PANEL):
    """A rectangular moulding on one of the four walls."""
    at, normal = {
        "front": (lambda u, z: (u, HALF_D, z), (0, -1, 0)),
        "back": (lambda u, z: (-u, -HALF_D, z), (0, 1, 0)),
        "left": (lambda u, z: (-HALF_W, u, z), (1, 0, 0)),
        "right": (lambda u, z: (HALF_W, -u, z), (-1, 0, 0)),
    }[wall]
    corners = [(u0, z0), (u1, z0), (u1, z1), (u0, z1)]
    return moulding(name, [at(*c) for c in corners], profile, normal, mat, "arch")


def shell():
    clock_hole = circle(0, CLOCK_Z, CLOCK_R + 0.02, 128)
    doors = [arch(side * DOOR_X, DOOR_HALF, DOOR_SPRING, -0.02) for side in (-1, 1)]
    wall = plate("wall_front", rect(-HALF_W, -0.03, HALF_W, HEIGHT + 0.01), [clock_hole, *doors],
                 HALF_D, HALF_D + WALL, "wallpaper", "arch")
    by_facing(wall, "wallpaper", "plaster")

    box("wall_left", (-HALF_W - 0.3, -HALF_D - 0.3, 0), (-HALF_W, HALF_D, HEIGHT), "wallpaper", "arch", 0)
    box("wall_right", (HALF_W, -HALF_D - 0.3, 0), (HALF_W + 0.3, HALF_D, HEIGHT), "wallpaper", "arch", 0)
    box("wall_back", (-HALF_W, -HALF_D - 0.3, 0), (HALF_W, -HALF_D, HEIGHT), "wallpaper", "arch", 0)
    box("floor", (-HALF_W, -HALF_D, -0.1), (HALF_W, HALF_D + 0.25, 0), "parquet", "arch", 0)
    box("ceiling", (-HALF_W, -HALF_D, HEIGHT), (HALF_W, HALF_D, HEIGHT + 0.2), "plaster", "arch", 0)
    for side in (-1, 1):
        box("sill", (side * DOOR_X - DOOR_HALF, HALF_D + 0.22, -0.05),
            (side * DOOR_X + DOOR_HALF, HALF_D + 0.30, 0.018), "brass", "arch", 0.006)
        box("sill_stone", (side * DOOR_X - DOOR_HALF, HALF_D + 0.26, -0.12),
            (side * DOOR_X + DOOR_HALF, HALF_D + WALL + 0.08, -0.002), "stone", "balcony", 0.006)

    corners = [(-HALF_W, HALF_D), (HALF_W, HALF_D), (HALF_W, -HALF_D), (-HALF_W, -HALF_D)]
    # Cornice and skirting run around the room; profile grows inwards from the wall.
    ring = [(x, y, HEIGHT) for x, y in corners]
    moulding("cornice", ring, CORNICE, (0, 0, -1), "plaster", "arch")
    moulding("cornice_line", [(x, y, HEIGHT - 0.42) for x, y in corners],
             [(0, 0), (0.018, 0), (0.024, 0.01), (0.018, 0.02), (0, 0.02)], (0, 0, -1), "brass", "arch")
    ceiling()
    wainscot()


def ceiling():
    """A sunburst around the chandelier, one ray for each hour of the day."""
    centre = Vector((0, 0.4, HEIGHT))
    rings = []
    for r, w, h in ((0.55, 0.10, 0.07), (2.55, 0.05, 0.035), (2.85, 0.09, 0.05)):
        profile = [(r - w, 0), (r - w * 0.8, -h), (r + w * 0.3, -h), (r + w, 0)]
        rings.append(lathe("ceiling_ring", profile, "plaster", "arch", loc=centre, seg=96, smooth=30))
    lathe("ceiling_rose", [(0, -0.12), (0.12, -0.12), (0.18, -0.08), (0.42, -0.05), (0.46, 0)], "plaster", "arch",
          loc=centre, seg=48, ripple=lambda a, h: 1 + 0.05 * abs(math.sin(a * 12)))
    for i in range(24):
        a = TAU * i / 24
        long = i % 2 == 0
        r0, r1 = 0.72, 2.42 if long else 1.75
        w0, w1 = 0.012, 0.075 if long else 0.045
        d, s = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        ray = [centre + d * r0 - s * w0, centre + d * r1 - s * w1, centre + d * (r1 + w1), centre + d * r1 + s * w1,
               centre + d * r0 + s * w0]
        prism("ceiling_ray", ray, (0, 0, -0.018), "brass", "arch")
    for i in range(12):
        a = TAU * (i + 0.5) / 12
        lathe("ceiling_star", [(0, -0.02), (0.05, -0.012), (0.055, 0)], "brass", "arch",
              loc=centre + Vector((math.cos(a) * 2.7, math.sin(a) * 2.7, -0.045)), seg=8)


def wainscot():
    """Dark red lacquer panelling with a brass line along the top."""
    t = 0.03
    # Front wall: cut around the clock and between the doors.
    edge = DOOR_X - DOOR_HALF
    a = math.asin((CLOCK_Z - RAIL) / (CLOCK_R + 0.02))
    x_top = math.cos(a) * (CLOCK_R + 0.02)
    dip = circle(0, CLOCK_Z, CLOCK_R + 0.02, 48, math.pi + a, TAU - a)
    middle = [(-edge, 0), (edge, 0), (edge, RAIL), (x_top, RAIL), *list(reversed(dip))[1:-1], (-x_top, RAIL), (-edge, RAIL)]
    plate("wains_mid", middle, [], HALF_D - t, HALF_D + 0.001, "lacquer", "arch")
    for side in (-1, 1):
        outer = sorted((side * (DOOR_X + DOOR_HALF), side * HALF_W))
        plate("wains_side", rect(outer[0], 0, outer[1], RAIL), [], HALF_D - t, HALF_D + 0.001, "lacquer", "arch")

    def run(wall, u0, u1, panels):
        lo, hi = {
            "back": ((-u1, -HALF_D, 0), (-u0, -HALF_D + t, RAIL)),
            "left": ((-HALF_W, u0, 0), (-HALF_W + t, u1, RAIL)),
            "right": ((HALF_W - t, -u1, 0), (HALF_W, -u0, RAIL)),
        }[wall]
        box("wains", lo, hi, "lacquer", "arch", 0)
        rail_lo = [c for c in lo]
        rail_hi = [c for c in hi]
        rail_lo[2], rail_hi[2] = RAIL, RAIL + 0.035
        grow = {"back": (1, 0.03, "hi"), "left": (0, 0.03, "hi"), "right": (0, -0.03, "lo")}[wall]
        (rail_hi if grow[2] == "hi" else rail_lo)[grow[0]] += grow[1]
        box("wains_rail", rail_lo, rail_hi, "lacquer", "arch", 0.008)
        line_lo, line_hi = list(rail_lo), list(rail_hi)
        line_lo[2], line_hi[2] = RAIL + 0.035, RAIL + 0.045
        box("wains_line", line_lo, line_hi, "brass", "arch", 0.002, 1)
        skirt_lo, skirt_hi = list(lo), list(hi)
        skirt_hi[2] = 0.14
        (skirt_hi if grow[2] == "hi" else skirt_lo)[grow[0]] += grow[1] * 0.6
        box("skirting", skirt_lo, skirt_hi, "lacquer", "arch", 0.008)
        width = (u1 - u0) / panels
        for i in range(panels):
            frame = frame_on("panel", wall, u0 + width * i + 0.10, 0.24, u0 + width * (i + 1) - 0.10, RAIL - 0.10)
            shift = {"back": (0, t, 0), "left": (t, 0, 0), "right": (-t, 0, 0)}[wall]
            place(frame, shift)

    run("back", -HALF_W, 3.06, 10)
    run("back", 4.34, HALF_W, 1)
    run("left", -HALF_D, -1.2, 4)
    run("left", 1.2, HALF_D, 4)
    run("right", -HALF_D, HALF_D, 10)

    # Tall frames on the silk above.
    top = HEIGHT - 0.62
    for u0, u1 in ((-4.35, -2.75), (2.75, 4.35)):
        frame_on("silk_frame", "left", u0, 1.32, u1, top, "brass", [(0, 0), (0, 0.012), (0.014, 0.018), (0.028, 0.012), (0.028, 0)])
    for u0, u1 in ((-4.3, -2.75), (-2.5, 0.2), (0.45, 3.05), (3.3, 4.3)):
        frame_on("silk_frame", "right", u0, 1.32, u1, top, "brass", [(0, 0), (0, 0.012), (0.014, 0.018), (0.028, 0.012), (0.028, 0)])
    for u0, u1 in ((-4.7, -2.0), (-1.80, 1.80), (2.05, 2.95)):
        frame_on("silk_frame", "back", u0, 1.32, u1, top, "brass", [(0, 0), (0, 0.012), (0.014, 0.018), (0.028, 0.012), (0.028, 0)])


# --- The great clock ------------------------------------------------------------------


def outside(u, v):
    """The dial is made to be read from the city, so it is mirrored in here."""
    return -u, v


def stroke(u0, v0, u1, v1, w):
    d = Vector((u1 - u0, v1 - v0)).normalized()
    s = Vector((-d.y, d.x)) * w / 2
    return [(u0 - s.x, v0 - s.y), (u1 - s.x, v1 - s.y), (u1 + s.x, v1 + s.y), (u0 + s.x, v0 + s.y)]


def numeral(text, height):
    """Roman numerals from plain strokes: thick, thin, and a serif top and bottom."""
    thick, thin, h = 0.062, 0.024, height / 2
    strokes, x = [], 0.0
    for sign in text:
        width = {"I": 0.085, "V": 0.24, "X": 0.25}[sign]
        c = x + width / 2
        if sign == "I":
            strokes += [stroke(c, -h, c, h, thick)]
            serif = [(c, 0.085)]
        elif sign == "V":
            strokes += [stroke(c - 0.095, h, c, -h, thick), stroke(c + 0.095, h, c, -h, thin)]
            serif = [(c - 0.095, 0.09), (c + 0.095, 0.075)]
        else:
            strokes += [stroke(c - 0.09, h, c + 0.09, -h, thick), stroke(c + 0.09, h, c - 0.09, -h, thin)]
            serif = [(c - 0.09, 0.09), (c + 0.09, 0.075)]
        for sx, sw in serif:
            strokes += [stroke(sx - sw / 2, h - 0.009, sx + sw / 2, h - 0.009, 0.018)]
            if sign != "V":
                strokes += [stroke(sx - sw / 2, -h + 0.009, sx + sw / 2, -h + 0.009, 0.018)]
        x += width + 0.012
    shift = (x - 0.012) / 2
    return [[(u - shift, v) for u, v in s] for s in strokes]


def clock():
    y0, y1 = CLOCK_Y - 0.03, CLOCK_Y + 0.03

    def ring(name, r1, r0, a=y0, b=y1):
        plate(name, circle(0, CLOCK_Z, r1, 128), [circle(0, CLOCK_Z, r0, 128)], a, b, "iron", "arch")

    ring("dial_rim", CLOCK_R + 0.03, 2.165, y0 - 0.05, y1 + 0.05)
    ring("dial_minute", 2.045, 2.012)
    ring("dial_inner", 1.535, 1.485)
    ring("dial_hub", 0.31, 0.245)
    shapes = []
    for i in range(60):
        a = TAU * i / 60
        w = 0.05 if i % 5 == 0 else 0.018
        shapes.append(stroke(math.sin(a) * 2.03, math.cos(a) * 2.03, math.sin(a) * 2.18, math.cos(a) * 2.18, w))
    for i in range(12):
        a = TAU * (i + 0.5) / 12
        shapes.append(stroke(math.sin(a) * 0.29, math.cos(a) * 0.29, math.sin(a) * 1.5, math.cos(a) * 1.5, 0.022))
        shapes.append(stroke(math.sin(a) * 1.52, math.cos(a) * 1.52, math.sin(a) * 2.03, math.cos(a) * 2.03, 0.014))
    names = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"]
    for hour, text in enumerate(names):
        a = TAU * hour / 12
        for s in numeral(text, 0.44):
            turned = [
                (u * math.cos(a) + (v + 1.775) * math.sin(a), -u * math.sin(a) + (v + 1.775) * math.cos(a)) for u, v in s
            ]
            shapes.append(turned)
    parts = []
    for i, s in enumerate(shapes):
        world = [(outside(u, v)[0], v + CLOCK_Z) for u, v in s]
        parts.append(plate(f"dial_{i}", world, [], y0, y1, "iron", "arch"))
    join(parts, "dial_marks")

    # A stepped surround, inside and out.
    inner = [(2.23, 0.0), (2.23, 0.10), (2.27, 0.12), (2.33, 0.12), (2.35, 0.085), (2.40, 0.085), (2.42, 0.055), (2.50, 0.05), (2.52, 0)]
    lathe("dial_surround_in", inner, "brass", "arch", loc=(0, HALF_D, CLOCK_Z), rot=(math.pi / 2, 0, 0), seg=128, smooth=30)
    outer = [(2.23, 0.0), (2.23, 0.12), (2.30, 0.18), (2.42, 0.18), (2.46, 0.12), (2.62, 0.12), (2.66, 0.095), (2.80, 0.095), (2.82, 0.05)]
    lathe("dial_surround_out", outer, "stone", "balcony", loc=(0, HALF_D + WALL, CLOCK_Z), rot=(-math.pi / 2, 0, 0), seg=128, smooth=30)
    lathe("dial_glass", [(0, 0), (2.2, 0)], "glass.dial", "shine", loc=(0, CLOCK_Y, CLOCK_Z), rot=(math.pi / 2, 0, 0), seg=64)
    hands()
    movement()


def hands():
    """Each hand points at twelve; the browser turns them. Seen from the city."""
    def spade(length, width, tail):
        w = width
        return [(-w * 0.35, -tail), (w * 0.35, -tail), (w * 0.5, 0), (w * 0.42, length * 0.62), (w * 0.95, length * 0.70),
                (w * 1.05, length * 0.78), (w * 0.55, length * 0.86), (0, length), (-w * 0.55, length * 0.86),
                (-w * 1.05, length * 0.78), (-w * 0.95, length * 0.70), (-w * 0.42, length * 0.62), (-w * 0.5, 0)]

    def minute(length, width, tail):
        w = width
        return [(-w * 0.4, -tail), (w * 0.4, -tail), (w * 0.5, 0), (w * 0.36, length * 0.82), (w * 0.75, length * 0.86),
                (0, length), (-w * 0.75, length * 0.86), (-w * 0.36, length * 0.82), (-w * 0.5, 0)]

    plate("hand_hour", spade(1.32, 0.15, 0.32), [circle(0, 1.32 * 0.775, 0.075, 20)], -0.014, 0.014, "iron", "moving")
    plate("hand_minute", minute(1.96, 0.105, 0.42), [], -0.012, 0.012, "iron", "moving")
    second = plate("s1", [(-0.016, -0.55), (0.016, -0.55), (0.006, 2.02), (-0.006, 2.02)], [], -0.007, 0.007, "brass", "moving")
    weight = plate("s2", circle(0, -0.52, 0.085, 32), [circle(0, -0.52, 0.05, 24)], -0.009, 0.009, "brass", "moving")
    drop = plate("s3", circle(0, 1.52, 0.05, 24), [circle(0, 1.52, 0.032, 20)], -0.009, 0.009, "brass", "moving")
    join([second, weight, drop], "hand_second")


def movement():
    """The works of the clock on a slender stand, with the pendulum between."""
    y = 4.12
    for side in (-1, 1):
        x = side * 0.40
        lathe("stand_foot", [(0, 0), (0.085, 0), (0.085, 0.03), (0.05, 0.06), (0.032, 0.12), (0.022, 0.16)], "brass", "shine", loc=(x, y, 0), seg=24)
        tube("stand_post", [(x, y, 0.1), (x, y, 3.18)], 0.019, "brass", "shine", 14)
        lathe("stand_cap", [(0.019, 0), (0.035, 0.01), (0.035, 0.03), (0.022, 0.05), (0.034, 0.09), (0.02, 0.13), (0, 0.15)], "brass", "shine", loc=(x, y, 3.14), seg=20)
        lathe("stand_collar", [(0.019, 0), (0.03, 0.006), (0.03, 0.03), (0.019, 0.036)], "brass", "shine", loc=(x, y, 1.18), seg=20)
    for z in (2.40, 3.12):
        tube("stand_bar", [(-0.40, y, z), (0.40, y, z)], 0.015, "brass", "shine", 12)
    plate("stand_plate", [(-0.40, 2.40), (0.40, 2.40), (0.40, 2.46), (0.12, 2.62), (0.10, 2.96), (0.40, 3.08), (0.40, 3.13), (-0.40, 3.13), (-0.40, 3.08), (-0.10, 2.96), (-0.12, 2.62), (-0.40, 2.46)],
          [circle(0, CLOCK_Z, 0.07, 24)], y - 0.035, y - 0.022, "brass", "shine", 0.002)
    tube("arbor", [(0, y - 0.09, CLOCK_Z), (0, CLOCK_Y - 0.2, CLOCK_Z)], 0.016, "iron", "shine", 14)
    lathe("arbor_nut", [(0, 0), (0.03, 0), (0.034, 0.012), (0.02, 0.03), (0, 0.034)], "brass", "shine", loc=(0, y - 0.09, CLOCK_Z), rot=(math.pi / 2, 0, 0), seg=20)
    # (name, radius, teeth, x, z, y): turned by the browser, meshing in pairs.
    gear("gear_centre", 0.250, 40, 0.012, "brass", "moving", 6)
    gear("gear_third", 0.150, 24, 0.012, "brass", "moving", 5)
    gear("gear_escape", 0.100, 16, 0.010, "brass", "moving", 4, tooth=0.026)
    # The pendulum hangs from the origin and swings below the works.
    rod = tube("p1", [(0, 0, 0), (0, 0, -1.18)], 0.0075, "brass", "moving", 10)
    bob = lathe("p2", [(0, 0.026), (0.07, 0.022), (0.118, 0.006), (0.124, 0), (0.118, -0.006), (0.07, -0.022), (0, -0.026)], "brass", "moving", loc=(0, 0, -1.22), rot=(math.pi / 2, 0, 0), seg=48)
    nut = lathe("p3", [(0, 0), (0.014, 0), (0.014, 0.03), (0, 0.03)], "brass", "moving", loc=(0, 0, -1.39), seg=12)
    join([rod, bob, nut], "pendulum")


def pedestal():
    """The red button."""
    c = (0, 3.72, 0)
    lathe("pedestal", [(0, 0), (0.24, 0), (0.24, 0.05), (0.215, 0.07), (0.205, 0.10), (0.16, 0.14), (0.15, 0.16), (0.135, 0.86), (0.15, 0.88), (0.19, 0.92), (0.20, 0.95), (0, 0.95)],
          "nero", "furn", loc=c, seg=64, smooth=30, ripple=lambda a, h: 1 - (0.045 * abs(math.sin(a * 8)) if 0.15 < h < 0.87 else 0))
    for z, r in ((0.145, 0.166), (0.872, 0.158)):
        lathe("pedestal_ring", [(r - 0.02, -0.012), (r, -0.008), (r, 0.008), (r - 0.02, 0.012)], "brass", "furn", loc=(c[0], c[1], z), seg=64)
    # A sloped brass top facing the room.
    tilt = math.radians(24)
    top = lathe("pedestal_top", [(0, 0), (0.185, 0), (0.195, 0.01), (0.195, 0.028), (0.185, 0.038), (0.115, 0.038), (0.11, 0.046), (0.092, 0.046), (0.086, 0.034), (0, 0.034)], "brass", "furn", seg=72, smooth=30)
    place(top, (c[0], c[1], 1.005), (tilt, 0, 0))
    lathe("pedestal_neck", [(0.16, 0.93), (0.13, 0.96), (0.125, 1.03), (0, 1.03)], "brass", "furn", loc=c, seg=48)
    lathe("button", [(0.080, -0.02), (0.080, 0.016), (0.074, 0.030), (0.055, 0.043), (0.028, 0.050), (0, 0.052)], "button", "moving", seg=48, smooth=80)
    grid("screen_button", 1, 1, lambda u, v: (c[0] + 0.21 * (u - 0.5), c[1] - 0.158, 0.74 + 0.105 * (v - 0.5)), "screen", "moving", uv="keep")


# --- Doors ---------------------------------------------------------------------------


def balcony_doors():
    y0, y1 = HALF_D + 0.18, HALF_D + 0.235
    for side in (-1, 1):
        cx = side * DOOR_X
        path = [(cx - DOOR_HALF, HALF_D, 0), *[(x, HALF_D, z) for x, z in reversed(circle(cx, DOOR_SPRING, DOOR_HALF, 40, 0, math.pi))], (cx + DOOR_HALF, HALF_D, 0)]
        moulding("door_casing", path, [(d - 0.0, h) for d, h in CASING], (0, -1, 0), "lacquer", "arch", closed=False)
        stone = [(p[0], HALF_D + WALL, p[2]) for p in path]
        moulding("door_stone", list(reversed(stone)), [(d * 1.3 + 0.006, h * 1.6 + 0.004) for d, h in CASING], (0, 1, 0), "stone", "balcony", closed=False)
        # Fan light: fixed glass above the leaves.
        inner = circle(cx, DOOR_SPRING + 0.05, DOOR_HALF - 0.07, 32, 0, math.pi)
        plate("fanlight", [(cx - DOOR_HALF, DOOR_SPRING - 0.03), (cx + DOOR_HALF, DOOR_SPRING - 0.03), *circle(cx, DOOR_SPRING, DOOR_HALF, 40, 0, math.pi)],
              [inner], y0, y1, "lacquer", "arch", 0.004)
        for i in range(1, 6):
            a = math.pi * i / 6
            tube("fan_bar", [(cx + math.cos(a) * r, HALF_D + 0.207, DOOR_SPRING + 0.05 + math.sin(a) * r) for r in (0.17, DOOR_HALF - 0.06)], 0.010, "brass", "arch", 8)
        tube("fan_arc", [(x, HALF_D + 0.207, z) for x, z in circle(cx, DOOR_SPRING + 0.05, 0.17, 16, 0, math.pi)], 0.012, "brass", "arch", 8)
    # One leaf, hinged at the origin; the browser hangs four of them.
    w, h = 0.742, DOOR_SPRING - 0.045
    panes = [rect(0.10, 0.62 + i * 0.665, w - 0.10, 0.62 + i * 0.665 + 0.615) for i in range(3)]
    leaf = plate("l1", rect(0.004, 0.012, w, h), panes, -0.024, 0.024, "lacquer", "moving", 0.004)
    knob = lathe("l3", [(0, 0), (0.008, 0), (0.008, 0.03), (0.024, 0.036), (0.030, 0.05), (0.024, 0.064), (0, 0.07)], "brass", "moving", loc=(w - 0.05, -0.024, 1.05), rot=(math.pi / 2, 0, 0), seg=20)
    knob2 = lathe("l4", [(0, 0), (0.008, 0), (0.008, 0.03), (0.024, 0.036), (0.030, 0.05), (0.024, 0.064), (0, 0.07)], "brass", "moving", loc=(w - 0.05, 0.024, 1.05), rot=(-math.pi / 2, 0, 0), seg=20)
    kick = box("l5", (0.12, -0.027, 0.10), (w - 0.10, 0.027, 0.42), "brass", "moving", 0.003)
    join([leaf, knob, knob2, kick], "door_leaf")
    plate("door_glass", rect(0.09, 0.6, w - 0.09, h - 0.09), [], -0.003, 0.003, "glass.pane", "moving")


def entry_door():
    """The way back to the corridor, on the bed side."""
    cx, half, h, y = -3.7, 0.5, 2.35, -HALF_D
    path = [(cx + half, y, 0), (cx + half, y, h), (cx - half, y, h), (cx - half, y, 0)]
    moulding("entry_casing", path, CASING, (0, 1, 0), "lacquer", "arch", closed=False)
    box("entry_door", (cx - half, y, 0.01), (cx + half, y + 0.022, h), "walnut", "arch", 0.003)
    for z0, z1 in ((0.18, 0.98), (1.14, 2.18)):
        for s in (-1, 1):
            c = cx + s * 0.225
            corners = [(c + 0.17, y + 0.022, z0), (c - 0.17, y + 0.022, z0), (c - 0.17, y + 0.022, z1), (c + 0.17, y + 0.022, z1)]
            moulding("entry_panel", corners, [(a * 0.7, b * 0.6) for a, b in PANEL], (0, 1, 0), "walnut", "arch")
    lathe("entry_knob", [(0, 0), (0.035, 0), (0.035, 0.006), (0.012, 0.012), (0.012, 0.04), (0.030, 0.05), (0.034, 0.066), (0.024, 0.082), (0, 0.086)], "brass", "arch", loc=(cx + 0.42, y + 0.022, 1.04), rot=(-math.pi / 2, 0, 0), seg=28)
    lathe("peephole", [(0, 0), (0.014, 0), (0.014, 0.006), (0.006, 0.008), (0, 0.006)], "brass", "arch", loc=(cx, y + 0.022, 1.58), rot=(-math.pi / 2, 0, 0), seg=16)
    grid("screen_sign", 1, 1, lambda u, v: (cx + 0.42 - 0.075 * (2 * u - 1), y + 0.075, 0.70 + 0.32 * v), "screen", "moving", uv="keep")


def switch(name, loc, rot):
    plate_ = box("sw1", (-0.05, -0.008, -0.075), (0.05, 0.004, 0.075), "brass", "shine", 0.004)
    ring = lathe("sw2", [(0.030, 0), (0.030, 0.006), (0.024, 0.010), (0.016, 0.006)], "brass", "shine", loc=(0, -0.008, 0), rot=(math.pi / 2, 0, 0), seg=28)
    screws = [lathe("sw3", [(0, 0.003), (0.005, 0.002), (0.006, 0)], "brass", "shine", loc=(0, -0.008, z), rot=(math.pi / 2, 0, 0), seg=10) for z in (-0.058, 0.058)]
    place(join([plate_, ring, *screws], name), loc, rot)


# --- Outside -------------------------------------------------------------------------


def balcony():
    y0, y1, w = HALF_D + WALL, 7.35, 5.75
    box("balcony_slab", (-w - 0.1, y0, -0.30), (w + 0.1, y1 + 0.12, -0.03), "stone", "balcony", 0.02)
    hole = [circle(0, CLOCK_Z, CLOCK_R + 0.02, 96)] + [arch(s * DOOR_X, DOOR_HALF, DOOR_SPRING, -0.02) for s in (-1, 1)]
    # The front of the tower. It continues the room wall sideways and up.
    plate("facade", rect(-7.2, -3.0, 7.2, 9.4), hole, y0, y0 + 0.06, "stone.block", "balcony")
    for s in (-1, 1):
        box("pilaster", (s * 6.6 - 0.45, y0, -3), (s * 6.6 + 0.45, y0 + 0.30, 7.2), "stone.block", "balcony", 0.03)
        box("pilaster_cap", (s * 6.6 - 0.58, y0, 7.2), (s * 6.6 + 0.58, y0 + 0.42, 7.5), "stone", "balcony", 0.04)
    ledge = [(0, 0), (0, 0.12), (0.10, 0.16), (0.10, 0.30), (0.22, 0.42), (0.22, 0.50), (0.34, 0.50), (0.34, 0)]
    moulding("facade_cornice", [(7.4, y0, 5.85), (-7.4, y0, 5.85)], [(d, h) for d, h in ledge], (0, 1, 0), "stone", "balcony", closed=False)
    for i in range(-3, 4):
        box("corbel", (i * 1.8 - 0.14, y0, -0.95), (i * 1.8 + 0.14, y0 + 1.1, -0.30), "stone", "balcony", 0.05)
    # Balustrade with piers.
    rail_y = y1 - 0.13
    piers = [-w + 0.05, -3.45, -1.15, 1.15, 3.45, w - 0.05]
    box("balustrade_foot", (-w - 0.05, rail_y - 0.13, -0.03), (w + 0.05, rail_y + 0.13, 0.10), "stone", "balcony", 0.012)
    box("balustrade_rail", (-w - 0.05, rail_y - 0.15, 0.92), (w + 0.05, rail_y + 0.15, 1.04), "stone", "balcony", 0.02)
    for s in (-1, 1):
        box("side_foot", (s * (w - 0.08) - 0.13, y0, -0.03), (s * (w - 0.08) + 0.13, rail_y, 0.10), "stone", "balcony", 0.012)
        box("side_rail", (s * (w - 0.08) - 0.15, y0, 0.92), (s * (w - 0.08) + 0.15, rail_y, 1.04), "stone", "balcony", 0.02)
    baluster = [(0.055, 0.10), (0.055, 0.15), (0.035, 0.17), (0.045, 0.22), (0.075, 0.34), (0.070, 0.42), (0.036, 0.60), (0.032, 0.72), (0.045, 0.76), (0.036, 0.80), (0.055, 0.86), (0.055, 0.92)]
    posts = []
    for a, b in zip(piers, piers[1:]):
        n = round((b - a - 0.32) / 0.235)
        for i in range(n):
            posts.append(lathe("bal", baluster, "stone", "balcony", loc=(a + 0.16 + (b - a - 0.32) * (i + 0.5) / n, rail_y, 0), seg=10, smooth=50))
    for s in (-1, 1):
        for i in range(7):
            posts.append(lathe("bal", baluster, "stone", "balcony", loc=(s * (w - 0.08), y0 + 0.2 + i * 0.27, 0), seg=10, smooth=50))
    join(posts, "balusters")
    for x in piers:
        box("pier", (x - 0.16, rail_y - 0.17, -0.03), (x + 0.16, rail_y + 0.17, 1.10), "stone", "balcony", 0.015)
    for x in (piers[1], piers[4]):
        lantern(x, rail_y)
    for x in (piers[0], piers[5]):
        lathe("urn_ball", [(0, 0), (0.09, 0), (0.09, 0.03), (0.05, 0.06), (0.12, 0.12), (0.16, 0.22), (0.12, 0.33), (0.05, 0.39), (0, 0.40)], "stone", "balcony", loc=(x, rail_y, 1.10), seg=24, smooth=50)
        lathe("urn_snow", [(0.125, 0.33), (0.135, 0.345), (0.09, 0.40), (0.04, 0.43), (0, 0.44)], "snow", "balcony", loc=(x, rail_y, 1.10), seg=20)
    snow(y0, y1, w, rail_y, piers)
    terrace_furniture()


def lantern(x, y):
    z = 1.10
    lathe("lantern_base", [(0, 0), (0.10, 0), (0.10, 0.02), (0.035, 0.05), (0.03, 0.10), (0.09, 0.13), (0.09, 0.145), (0, 0.145)], "iron", "balcony", loc=(x, y, z), seg=8, smooth=20)
    lathe("lantern_glow", [(0, 0.15), (0.07, 0.15), (0.085, 0.38), (0, 0.38)], "glow.lantern", "balcony", loc=(x, y, z), seg=8, smooth=0)
    for i in range(8):
        a = TAU * i / 8
        tube("lantern_bar", [(x + math.cos(a) * 0.075, y + math.sin(a) * 0.075, z + 0.14), (x + math.cos(a) * 0.09, y + math.sin(a) * 0.09, z + 0.39)], 0.006, "iron", "balcony", 5)
    lathe("lantern_top", [(0.11, 0.38), (0.11, 0.40), (0.05, 0.47), (0.03, 0.53), (0.03, 0.55), (0, 0.57)], "iron", "balcony", loc=(x, y, z), seg=8, smooth=20)
    lathe("lantern_snow", [(0.112, 0.402), (0.10, 0.43), (0.05, 0.49), (0, 0.50)], "snow", "balcony", loc=(x, y, z), seg=8, smooth=60)


def snow(y0, y1, w, rail_y, piers):
    """Fresh snow, trodden thin by the doors and lying thick on the rail."""
    n1, n2 = noise(4), noise(9)

    def ground(u, v):
        x, y = -w + 0.05 + u * (2 * w - 0.1), y0 + 0.02 + v * (rail_y - 0.13 - y0)
        h = 0.055 + 0.030 * n1(x * 1.3, y * 1.6) + 0.010 * n2(x * 7, y * 7)
        for d in (-DOOR_X, DOOR_X):
            path = math.hypot((x - d) / 0.9, (y - y0) / 1.0)
            h -= 0.085 * max(0, 1 - path)
        h += 0.10 * max(0, 1 - (rail_y - 0.13 - y) / 0.35) ** 2 + 0.06 * max(0, 1 - (y - y0) / 0.3) ** 2 * (1 if abs(abs(x) - DOOR_X) > 0.8 else 0)
        return (x, y, -0.03 + max(h, -0.02))

    grid("snow_ground", 170, 36, ground, "snow", "balcony", smooth=80)

    def strip(name, x0, x1, y, z, half, height, seed, along="x"):
        s = noise(seed)
        length = x1 - x0
        count = max(6, int(length / 0.06))

        def fn(u, v):
            t = x0 + length * u
            a = math.pi * v
            taper = min(1, min(u, 1 - u) * length / 0.08) ** 0.5
            wide = half * (1 + 0.10 * s(t * 4, 1)) * (0.9 + 0.1 * taper)
            high = height * (1 + 0.35 * s(t * 2.2, 7)) * taper
            off = -math.cos(a) * wide
            up = z + max(0, math.sin(a)) ** 0.7 * high
            return (t, y + off, up) if along == "x" else (y - off, t, up)

        grid(name, count, 10, fn, "snow", "balcony", smooth=80)

    for i, (a, b) in enumerate(zip(piers, piers[1:])):
        strip("snow_rail", a + 0.16, b - 0.16, rail_y, 1.035, 0.135, 0.075, 20 + i)
    for i, x in enumerate(piers[2:4]):
        strip("snow_pier", x - 0.15, x + 0.15, rail_y, 1.095, 0.15, 0.08, 30 + i)
    for s in (-1, 1):
        strip("snow_side", y0 + 0.06, rail_y - 0.17, s * (w - 0.08), 1.035, 0.135, 0.07, 40 + s, "y")
    strip("snow_ledge", -7.35, 7.35, y0 + 0.26, 6.18, 0.24, 0.13, 50)


def terrace_furniture():
    """A small iron table for two, a telescope, and two glasses left on the rail."""
    x, y = -1.9, 6.15
    lathe("cafe_top", [(0, 0.71), (0.33, 0.71), (0.34, 0.72), (0.33, 0.735), (0, 0.735)], "iron", "balcony", loc=(x, y, 0), seg=40)
    n = noise(77)
    lathe("cafe_snow", [(0.325, 0.735), (0.33, 0.755), (0.30, 0.785), (0.2, 0.80), (0, 0.805)], "snow", "balcony", loc=(x, y, 0), seg=36, ripple=lambda a, h: 1 + 0.03 * n(math.cos(a) * 3, math.sin(a) * 3))
    tube("cafe_post", [(x, y, 0.05), (x, y, 0.71)], 0.02, "iron", "balcony", 12)
    for i in range(3):
        a = TAU * i / 3 + 0.4
        tube("cafe_leg", [(x + math.cos(a) * r, y + math.sin(a) * r, z) for r, z in ((0.0, 0.28), (0.12, 0.22), (0.22, 0.06), (0.29, 0.01))], 0.012, "iron", "balcony", 8)
    for k, (cx, cy, turn) in enumerate(((-2.55, 6.35, 0.3), (-1.3, 6.30, math.pi - 0.35))):
        chair = []
        chair.append(lathe("c", [(0, 0.44), (0.19, 0.44), (0.20, 0.45), (0.19, 0.46), (0, 0.46)], "iron", "balcony", seg=28))
        chair.append(lathe("c_snow", [(0.185, 0.46), (0.19, 0.48), (0.16, 0.505), (0, 0.515)], "snow", "balcony", seg=24))
        for a in (0.6, 2.5, 3.8, 5.6):
            chair.append(tube("c", [(math.cos(a) * 0.17, math.sin(a) * 0.17, 0.44), (math.cos(a) * 0.23, math.sin(a) * 0.23, 0.0)], 0.009, "iron", "balcony", 6))
        hoop = [(-0.19 - 0.05 * math.sin(math.pi * i / 16), math.cos(math.pi * i / 16) * 0.19, 0.44 + 0.46 * math.sin(math.pi * i / 16) ** 0.6) for i in range(17)]
        chair.append(tube("c", hoop, 0.010, "iron", "balcony", 6))
        for off in (-0.08, 0, 0.08):
            chair.append(tube("c", [(-0.19, off, 0.45), (-0.235, off, 0.87 - abs(off) * 0.6)], 0.006, "iron", "balcony", 5))
        for o in chair:
            place(o, (cx, cy, 0), (0, 0, turn))
    # The telescope, on a tripod, aimed over the river.
    tx, ty, tz = 1.75, 6.45, 1.28
    for i in range(3):
        a = TAU * i / 3 + 0.5
        tube("tele_leg", [(tx, ty, tz - 0.1), (tx + math.cos(a) * 0.36, ty + math.sin(a) * 0.30, 0)], [0.016, 0.012], "walnut", "balcony", 8)
    lathe("tele_head", [(0, 0), (0.035, 0), (0.035, 0.05), (0.02, 0.07), (0.02, 0.11), (0, 0.11)], "brass", "balcony", loc=(tx, ty, tz - 0.13), seg=20)
    body = lathe("telescope", [(0, -0.36), (0.022, -0.36), (0.026, -0.35), (0.026, -0.29), (0.020, -0.285), (0.020, -0.16), (0.030, -0.15), (0.030, 0.10), (0.036, 0.11), (0.036, 0.13), (0.032, 0.14), (0.032, 0.42), (0.043, 0.44), (0.043, 0.55), (0.036, 0.55), (0.036, 0.50), (0, 0.50)], "brass", "balcony", seg=32, smooth=30)
    place(body, (tx, ty, tz + 0.02), (math.radians(-78), 0, math.radians(-16)))


def build():
    shell()
    clock()
    pedestal()
    balcony_doors()
    entry_door()
    switch("switch_back", (-2.72, -HALF_D - 0.002, 1.28), (0, 0, math.pi))
    switch("switch_front", (4.80, HALF_D - 0.002, 1.28), (0, 0, 0))
    tube("switch_lever", [(0, 0, 0), (0, -0.012, 0), (0, -0.042, 0)], [0.0075, 0.0065, 0.0090], "brass", "moving", 12)
    balcony()
    random.seed(68)
