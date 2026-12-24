"""Builds Room 13, previews it, bakes its lighting and exports it.

    python blender/build_room.py preview          # Cycles stills into .tools/preview
    python blender/build_room.py bake             # lightmaps + public/room/room.glb

Run with a Python that has the `bpy` module installed (see README).
All positions are Three.js space: x right, y up, z toward the starting viewer.
"""

import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit  # noqa: E402
from kit import (  # noqa: E402
    between,
    box,
    cushion,
    cylinder,
    disc,
    extrude,
    lathe,
    material,
    mesh_object,
    piping,
    quad,
    rotation,
    surface,
    torus,
    tube,
    wall_with_hole,
)

random.seed(13)
PI = math.pi

# Room interior
X0, X1, Z0, Z1, H = -4.3, 4.3, -3.7, 3.7, 4.3
# Porthole
CY, PR = 2.25, 1.68
GLASS_Z = -4.12
# Skylight above the bed
SKY = (-3.0, 0.5)
SKY_R = 0.62

M = {}


def materials():
    def m(name, color, rough=0.6, metal=0.0, **kw):
        M[name] = material(name, color, rough, metal, **kw)

    m("floor", (0.085, 0.042, 0.020), 0.32)
    m("ceiling", (0.050, 0.036, 0.028), 0.7)
    m("beam", (0.045, 0.022, 0.011), 0.45)
    m("wood", (0.080, 0.036, 0.016), 0.36)
    m("wood_panel", (0.062, 0.028, 0.013), 0.42)
    m("wallpaper", (0.014, 0.070, 0.080), 0.75)
    m("reveal", (0.045, 0.085, 0.078), 0.55, 0.6)
    m("brass", (0.66, 0.47, 0.20), 0.28, 1.0)
    m("bronze", (0.20, 0.13, 0.062), 0.45, 1.0)
    m("copper", (0.55, 0.24, 0.13), 0.35, 1.0)
    m("iron", (0.035, 0.035, 0.038), 0.5, 0.8)
    m("velvet_green", (0.012, 0.085, 0.066), 0.95)
    m("velvet_red", (0.155, 0.012, 0.018), 0.95)
    m("linen", (0.70, 0.64, 0.53), 0.92)
    m("duvet", (0.56, 0.49, 0.38), 0.92)
    m("blanket", (0.035, 0.145, 0.160), 0.95)
    m("rug", (0.150, 0.052, 0.040), 0.95)
    m("paper", (0.62, 0.53, 0.36), 0.85)
    m("leather", (0.095, 0.032, 0.016), 0.55)
    m("ivory", (0.72, 0.64, 0.47), 0.35)
    m("button_red", (0.50, 0.008, 0.006), 0.22)
    m("black", (0.012, 0.011, 0.012), 0.4)
    m("porcelain", (0.66, 0.70, 0.74), 0.18)
    m("rope", (0.30, 0.20, 0.09), 0.9)
    for i, c in enumerate([(0.16, 0.02, 0.02), (0.02, 0.09, 0.05), (0.02, 0.04, 0.12), (0.22, 0.12, 0.03), (0.09, 0.06, 0.04)]):
        m(f"book{i}", c, 0.6)
    # emitters
    m("lamp_glass", (1.0, 0.72, 0.45), 0.4, emit=(1.0, 0.60, 0.28), emit_strength=1.3)
    m("lamp_shade", (0.80, 0.55, 0.30), 0.85, emit=(1.0, 0.56, 0.24), emit_strength=0.9)
    m("lamp_green", (0.015, 0.20, 0.10), 0.2, emit=(0.02, 0.35, 0.18), emit_strength=0.35)
    m("corridor", (0.02, 0.03, 0.04), 0.1, emit=(0.9, 0.55, 0.25), emit_strength=0.25)
    # flat artwork, painted by the browser
    for name in ("paint_hill", "chart", "photo", "plaque_button", "plaque_lamps", "plaque_door", "slate", "tidecal", "ledger_page", "clock_face", "gauge_face", "label"):
        m(name, (0.45, 0.38, 0.27), 0.7)
    m("glass", (0.6, 0.75, 0.8), 0.02, alpha=0.12)


def shade(mat_name):
    return M[mat_name]


# ---------------------------------------------------------------------------
# Shell: floor, ceiling, walls, panelling, mouldings
# ---------------------------------------------------------------------------

def shell():
    quad("floor", (X0, 0, Z1), (X1, 0, Z1), (X1, 0, Z0), (X0, 0, Z0), M["floor"],
         uv=((X0, -Z1), (X1, -Z1), (X1, -Z0), (X0, -Z0)))

    wall_with_hole("ceiling", (X0, H, Z0), (1, 0, 0), (0, 0, 1), X1 - X0, Z1 - Z0,
                   (SKY[0] - X0, SKY[1] - Z0), SKY_R, M["ceiling"])
    lathe("skylight_well", (SKY[0], 0, SKY[1]), [(SKY_R, H), (SKY_R, H + 0.34)], M["reveal"], segments=48, flip=True)
    torus("skylight_rim", (SKY[0], H - 0.012, SKY[1]), SKY_R + 0.035, 0.038, M["brass"], rot=(PI / 2, 0, 0))
    torus("skylight_rim2", (SKY[0], H + 0.3, SKY[1]), SKY_R - 0.02, 0.028, M["brass"], rot=(PI / 2, 0, 0))
    for i in range(12):
        a = i / 12 * math.tau
        p = (SKY[0] + math.cos(a) * (SKY_R + 0.035), H - 0.045, SKY[1] + math.sin(a) * (SKY_R + 0.035))
        cylinder("skylight_bolt", p, 0.018, 0.02, M["brass"], segments=6)
    disc("glass_skylight", (SKY[0], H + 0.32, SKY[1]), SKY_R, M["glass"], rot=(PI / 2, 0, 0), group="glass_skylight")

    # walls
    wall_with_hole("wall_north", (X0, 0, Z0), (1, 0, 0), (0, 1, 0), X1 - X0, H, (-X0, CY), PR, M["wallpaper"])
    low = 1.08  # everything below is hidden behind the wainscot
    quad("wall_south", (X1, low, Z1), (X0, low, Z1), (X0, H, Z1), (X1, H, Z1), M["wallpaper"], uv=((-X1, low), (-X0, low), (-X0, H), (-X1, H)))
    quad("wall_west", (X0, low, Z1), (X0, low, Z0), (X0, H, Z0), (X0, H, Z1), M["wallpaper"], uv=((-Z1, low), (-Z0, low), (-Z0, H), (-Z1, H)))
    quad("wall_east", (X1, low, Z0), (X1, low, Z1), (X1, H, Z1), (X1, H, Z0), M["wallpaper"], uv=((Z0, low), (Z1, low), (Z1, H), (Z0, H)))

    # panelled wainscot: (start point, direction along wall, inward normal, length)
    wainscot((X0, Z0), (1, 0), (0, 1), 2.2)            # north, left of window seat
    wainscot((2.1, Z0), (1, 0), (0, 1), 2.2)           # north, right of window seat
    wainscot((X0, Z1), (1, 0), (0, -1), -1.55 - X0)    # south, left of door
    wainscot((-0.3, Z1), (1, 0), (0, -1), X1 + 0.3)    # south, right of door
    wainscot((X0, Z0), (0, 1), (1, 0), Z1 - Z0)        # west
    wainscot((X1, Z0), (0, 1), (-1, 0), Z1 - Z0)       # east

    # crown moulding
    for start, direction, normal, length in (
        ((X0, Z0), (1, 0), (0, 1), X1 - X0),
        ((X0, Z1), (1, 0), (0, -1), X1 - X0),
        ((X0, Z0), (0, 1), (1, 0), Z1 - Z0),
        ((X1, Z0), (0, 1), (-1, 0), Z1 - Z0),
    ):
        strip("crown_a", start, direction, normal, length, H - 0.19, H, 0.075, M["wood"], bevel=0.016)
        strip("crown_b", start, direction, normal, length, H - 0.26, H - 0.19, 0.04, M["wood"], bevel=0.014)
        strip("crown_c", start, direction, normal, length, H - 0.285, H - 0.265, 0.052, M["brass"], bevel=0.006)

    # ceiling beams with brass rivets
    for z in (-1.9, 1.9):
        box("beam_x", (0, H - 0.09, z), (X1 - X0, 0.18, 0.24), M["beam"], bevel=0.018)
        for i in range(29):
            x = X0 + 0.15 + i * 0.3
            cylinder("rivet", (x, H - 0.184, z), 0.016, 0.012, M["brass"], segments=8)
    for x in (-1.55, 1.55):
        box("beam_z", (x, H - 0.075, 0), (0.2, 0.15, Z1 - Z0), M["beam"], bevel=0.018)
        for z in (-1.9, 1.9):
            box("strap", (x, H - 0.17, z), (0.34, 0.03, 0.36), M["bronze"], bevel=0.008)
            for dx in (-0.12, 0.12):
                for dz in (-0.13, 0.13):
                    cylinder("rivet", (x + dx, H - 0.19, z + dz), 0.018, 0.014, M["brass"], segments=8)


def strip(name, start, direction, normal, length, y0, y1, depth, mat, bevel=0.008, offset=0.0):
    """A board running along a wall."""
    sx, sz = start
    dx, dz = direction
    nx, nz = normal
    cx = sx + dx * length / 2 + nx * (depth / 2 + offset)
    cz = sz + dz * length / 2 + nz * (depth / 2 + offset)
    size = (abs(dx) * length + abs(nx) * depth, y1 - y0, abs(dz) * length + abs(nz) * depth)
    box(name, (cx, (y0 + y1) / 2, cz), size, mat, bevel=bevel)


def wainscot(start, direction, normal, length):
    strip("wainscot_back", start, direction, normal, length, 0.0, 1.12, 0.018, M["wood_panel"], bevel=0.002)
    strip("skirting", start, direction, normal, length, 0.0, 0.14, 0.038, M["wood"], bevel=0.01)
    strip("chair_rail", start, direction, normal, length, 1.11, 1.17, 0.055, M["wood"], bevel=0.016)
    count = max(1, int(round(length / 0.66)))
    step = length / count
    for i in range(count):
        a = i * step + 0.07
        w = step - 0.14
        s = (start[0] + direction[0] * a, start[1] + direction[1] * a)
        strip("panel_frame_b", s, direction, normal, w, 0.22, 0.25, 0.016, M["wood"], offset=0.018, bevel=0.006)
        strip("panel_frame_t", s, direction, normal, w, 1.0, 1.03, 0.016, M["wood"], offset=0.018, bevel=0.006)
        strip("panel_frame_l", s, direction, normal, 0.03, 0.25, 1.0, 0.016, M["wood"], offset=0.018, bevel=0.006)
        s2 = (s[0] + direction[0] * (w - 0.03), s[1] + direction[1] * (w - 0.03))
        strip("panel_frame_r", s2, direction, normal, 0.03, 0.25, 1.0, 0.016, M["wood"], offset=0.018, bevel=0.006)
        s3 = (s[0] + direction[0] * 0.08, s[1] + direction[1] * 0.08)
        strip("panel_raised", s3, direction, normal, w - 0.16, 0.30, 0.95, 0.014, M["wood_panel"], offset=0.016, bevel=0.012)


# ---------------------------------------------------------------------------
# The great window
# ---------------------------------------------------------------------------

def porthole():
    turn = (PI / 2, 0, 0)  # lathe axis y -> +z
    lathe("reveal", (0, CY, 0), [(PR, GLASS_Z - 0.06), (PR, Z0)], M["reveal"], segments=96, rot=turn, flip=True)

    # profile (radius, z) of the riveted brass surround
    frame = [
        (PR + 0.23, Z0), (PR + 0.23, Z0 + 0.04), (PR + 0.21, Z0 + 0.065), (PR + 0.175, Z0 + 0.075),
        (PR + 0.16, Z0 + 0.10), (PR + 0.06, Z0 + 0.10), (PR + 0.045, Z0 + 0.075), (PR + 0.012, Z0 + 0.07),
        (PR - 0.022, Z0 + 0.035), (PR - 0.022, Z0 - 0.03),
    ]
    lathe("frame", (0, CY, 0), frame, M["brass"], segments=128, rot=turn, sharp=50)
    for i in range(28):
        a = (i + 0.5) / 28 * math.tau
        p = (math.cos(a) * (PR + 0.11), CY + math.sin(a) * (PR + 0.11), Z0 + 0.108)
        cylinder("bolt", p, 0.034, 0.026, M["brass"], segments=6, rot=turn, bevel=0.006)
        cylinder("washer", (p[0], p[1], Z0 + 0.102), 0.048, 0.008, M["bronze"], segments=16, rot=turn, bevel=0.002)

    # inner collar holding the glass
    collar = [(PR, GLASS_Z + 0.09), (PR - 0.07, GLASS_Z + 0.07), (PR - 0.085, GLASS_Z + 0.02), (PR - 0.085, GLASS_Z - 0.06)]
    lathe("collar", (0, CY, 0), collar, M["bronze"], segments=128, rot=turn)
    for i in range(48):
        a = i / 48 * math.tau
        p = (math.cos(a) * (PR - 0.04), CY + math.sin(a) * (PR - 0.04), GLASS_Z + 0.09)
        cylinder("rivet_in", p, 0.016, 0.014, M["brass"], segments=8, rot=turn)
    torus("reveal_ring", (0, CY, (Z0 + GLASS_Z) / 2 + 0.03), PR - 0.008, 0.016, M["brass"], segments=128)

    disc("glass_window", (0, CY, GLASS_Z), PR - 0.05, M["glass"], segments=96, group="glass_window")


def window_seat():
    between("seat_base", (-2.06, 0.06, Z0), (2.06, 0.42, -3.16), M["wood_panel"], bevel=0.012)
    between("seat_plinth", (-2.02, 0.0, Z0), (2.02, 0.07, -3.19), M["black"], bevel=0.004)
    between("seat_lip", (-2.1, 0.40, Z0), (2.1, 0.445, -3.11), M["wood"], bevel=0.016)
    for cx in (-1.37, 0.0, 1.37):
        box("seat_panel_frame", (cx, 0.235, -3.158), (1.22, 0.26, 0.018), M["wood"], bevel=0.008)
        box("seat_panel", (cx, 0.235, -3.146), (1.08, 0.17, 0.016), M["wood_panel"], bevel=0.012)
    box("seat_cushion", (0, 0.492, -3.41), (3.96, 0.11, 0.53), M["velvet_green"], bevel=0.052, segments=5)
    for x in (-0.99, 0.99):
        tube("seam", [(x, 0.55, -3.665), (x, 0.55, -3.19), (x, 0.50, -3.147), (x, 0.455, -3.17)], 0.008, M["velvet_green"], sides=6, smooth_path=5)
    tube("seat_piping", [(-1.93, 0.535, -3.17), (1.93, 0.535, -3.17)], 0.011, M["rope"], sides=8)

    pillows = [
        (-1.62, 0.77, -3.50, (1.28, 0.0, 0.30), (0.50, 0.17, 0.46), "velvet_red"),
        (-1.19, 0.73, -3.55, (1.38, 0.0, -0.10), (0.42, 0.15, 0.40), "linen"),
        (1.60, 0.76, -3.50, (1.28, 0.0, -0.28), (0.50, 0.17, 0.46), "velvet_red"),
    ]
    for x, y, z, rot, size, mat in pillows:
        cushion("seat_pillow", (x, y, z), size, M[mat], rot=rot, seed=int(x * 7) + 20)
        piping("seat_pillow_cord", (x, y, z), size, M["rope"], rot=rot)


def curtains():
    for side in (-1, 1):
        def drape(u, v, side=side):
            y = 4.07 - v * 4.05
            tie = 0.67
            if v < tie:
                t = v / tie
                t = t * t * (3 - 2 * t)
                width = 0.78 + (0.27 - 0.78) * t ** 1.6
            else:
                t = (v - tie) / (1 - tie)
                t = t * t * (3 - 2 * t)
                width = 0.27 + (0.60 - 0.27) * t ** 0.7
            bump = math.exp(-((v - tie) / 0.17) ** 2)
            cx = side * (2.36 + 0.20 * bump)
            folds = 6.0
            amp = 0.070 - 0.022 * bump + 0.012 * v
            phase = u * math.tau * folds + 0.6 * math.sin(v * 6.0 + side)
            wobble = noise.noise(Vector((u * 5, v * 3, side * 2.0))) * 0.025
            z = -3.50 + amp * math.sin(phase) + wobble + 0.05 * max(0.0, v - 0.93) / 0.07
            x = cx + (u - 0.5) * width + 0.018 * math.cos(phase) * (1 - bump)
            return (x, y, z)

        surface("curtain", drape, 72, 60, M["velvet_red"], flip=True, sharp=80)
        cx, ty = side * 2.56, 1.355
        torus("tieback", (cx, ty, -3.50), 0.165, 0.022, M["rope"], segments=40, sides=8, rot=(PI / 2, 0.0, side * 0.12))
        tube("tie_hook", [(cx + side * 0.15, ty, -3.52), (cx + side * 0.27, ty + 0.03, -3.68)], 0.012, M["brass"])
        lathe("tassel", (cx - side * 0.15, ty - 0.2, -3.42), [(0.0, 0.0), (0.04, 0.015), (0.028, 0.10), (0.012, 0.125), (0.024, 0.15), (0.0, 0.175)], M["rope"], segments=14)
        for i in range(9):
            ring_x = side * (2.02 + i * 0.085)
            torus("curtain_ring", (ring_x, 4.10, -3.52), 0.033, 0.007, M["brass"], segments=16, sides=6, rot=(0, PI / 2, 0))

    tube("curtain_rod", [(-2.95, 4.10, -3.52), (2.95, 4.10, -3.52)], 0.022, M["brass"], sides=12)
    for side in (-1, 1):
        lathe("finial", (side * 2.95, 4.10, -3.52), [(0.0, -0.05), (0.035, -0.035), (0.05, 0.0), (0.035, 0.035), (0.012, 0.05), (0.0, 0.085)], M["brass"], segments=16, rot=(0, 0, -side * PI / 2))
        tube("rod_bracket", [(side * 2.8, 4.10, -3.52), (side * 2.8, 4.04, -3.70)], 0.014, M["brass"])


# ---------------------------------------------------------------------------
# The button, the switch, instruments
# ---------------------------------------------------------------------------

BUTTON = (2.98, -2.78)


def button_pedestal():
    x, z = BUTTON
    lathe("ped_foot", (x, 0, z), [(0.0, 0.0), (0.25, 0.0), (0.25, 0.035), (0.21, 0.055), (0.17, 0.07), (0.15, 0.10), (0.0, 0.10)], M["bronze"], segments=40)
    box("ped_column", (x, 0.50, z), (0.215, 0.80, 0.215), M["wood"], bevel=0.02)
    for y in (0.115, 0.885):
        box("ped_collar", (x, y, z), (0.245, 0.035, 0.245), M["brass"], bevel=0.008)
    lathe("ped_cap", (x, 0, z), [(0.0, 0.90), (0.14, 0.90), (0.18, 0.93), (0.205, 0.945), (0.205, 0.975), (0.185, 0.99), (0.0, 0.99)], M["brass"], segments=48)
    lathe("button_base", (x, 0.99, z), [(0.0, 0.0), (0.122, 0.0), (0.122, 0.012), (0.106, 0.026), (0.09, 0.03), (0.09, 0.044), (0.0, 0.044)], M["iron"], segments=48)
    for i in range(6):
        a = i / 6 * math.tau
        cylinder("button_screw", (x + 0.105 * math.cos(a), 1.018, z + 0.105 * math.sin(a)), 0.008, 0.01, M["brass"], segments=8)
    lathe("button_cap", (x, 1.034, z), [(0.0, 0.0), (0.068, 0.0), (0.068, 0.02), (0.082, 0.026), (0.084, 0.04), (0.072, 0.055), (0.045, 0.066), (0.0, 0.07)], M["button_red"], segments=48, group="button_cap")
    dome = [(0.155, 0.0), (0.155, 0.11)] + [(0.155 * math.cos(a), 0.11 + 0.11 * math.sin(a)) for a in [i / 10 * PI / 2 for i in range(1, 10)]] + [(0.0, 0.22)]
    lathe("button_dome", (x, 0.992, z), dome, M["glass"], segments=48, group="button_dome")
    torus("dome_rim", (x, 0.995, z), 0.157, 0.008, M["brass"], rot=(PI / 2, 0, 0), group="button_dome")
    lathe("dome_knob", (x, 1.21, z), [(0.0, 0.0), (0.018, 0.0), (0.012, 0.015), (0.026, 0.035), (0.0, 0.055)], M["brass"], segments=20, group="button_dome")
    box("plaque_backing", (x, 0.66, z + 0.112), (0.19, 0.125, 0.008), M["brass"], bevel=0.003)
    quad("plaque_button", (x - 0.085, 0.605, z + 0.117), (x + 0.085, 0.605, z + 0.117), (x + 0.085, 0.715, z + 0.117), (x - 0.085, 0.715, z + 0.117), M["plaque_button"], group="art_plaque_button")


SWITCH = (-3.02, 1.42, Z0)


def rounded_rect(w, h, r, n=5):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def light_switch():
    x, y, z = SWITCH
    extrude("switch_wood", rounded_rect(0.26, 0.40, 0.05), 0.024, (x, y, z), M["wood"], bevel=0.006)
    extrude("switch_plate", rounded_rect(0.17, 0.29, 0.035), 0.016, (x, y, z + 0.024), M["brass"], bevel=0.004)
    lathe("switch_boss", (x, y, z + 0.04), [(0.0, 0.0), (0.045, 0.0), (0.04, 0.016), (0.022, 0.024), (0.0, 0.025)], M["brass"], segments=32, rot=(PI / 2, 0, 0))
    for dy in (0.115, -0.115):
        cylinder("switch_screw", (x, y + dy, z + 0.043), 0.012, 0.008, M["bronze"], segments=12, rot=(PI / 2, 0, 0))
    # lever, pivoting about the boss; modelled pointing up (lamps on)
    pivot = Vector((x, y, z + 0.052))
    direction = Vector((0, math.sin(0.62), math.cos(0.62)))
    tube("lever_stem", [pivot, pivot + direction * 0.085], [0.014, 0.010], M["brass"], sides=12, group="switch_lever")
    knob = pivot + direction * 0.098
    lathe("lever_knob", knob, [(0.0, -0.024), (0.018, -0.018), (0.025, 0.0), (0.018, 0.018), (0.0, 0.024)], M["ivory"], segments=20, group="switch_lever")
    box("label_backing", (x, y - 0.265, z + 0.008), (0.18, 0.06, 0.014), M["brass"], bevel=0.003)
    quad("plaque_lamps", (x - 0.082, y - 0.29, z + 0.0165), (x + 0.082, y - 0.29, z + 0.0165), (x + 0.082, y - 0.24, z + 0.0165), (x - 0.082, y - 0.24, z + 0.0165), M["plaque_lamps"], group="art_plaque_lamps")


def dial(name, center, radius, face_mat, group_needles):
    """A brass-rimmed instrument on the north wall."""
    x, y, z = center
    turn = (PI / 2, 0, 0)
    lathe(name + "_body", (x, y, z), [(0.0, 0.0), (radius + 0.055, 0.0), (radius + 0.055, 0.03), (radius + 0.035, 0.065), (radius + 0.012, 0.068), (radius, 0.045)], M["brass"], segments=64, rot=turn)
    disc(name + "_face", (x, y, z + 0.047), radius, M[face_mat], group="art_" + face_mat)
    for i in range(8):
        a = (i + 0.5) / 8 * math.tau
        cylinder(name + "_screw", (x + (radius + 0.033) * math.cos(a), y + (radius + 0.033) * math.sin(a), z + 0.064), 0.008, 0.01, M["bronze"], segments=8, rot=turn)
    for needle, length, width in group_needles:
        extrude(needle, [(-width, -length * 0.18), (width, -length * 0.18), (width * 0.4, length), (-width * 0.4, length)], 0.004, (x, y, z + 0.052 + 0.001 * len(needle) % 0.004), M["black"], group=needle)
    cylinder(name + "_pin", (x, y, z + 0.062), 0.012, 0.012, M["brass"], segments=12, rot=turn)


CLOCK = (-3.15, 3.02, Z0)
GAUGE = (3.15, 3.02, Z0)


def instruments():
    dial("clock", CLOCK, 0.19, "clock_face", [("clock_hour", 0.10, 0.009), ("clock_minute", 0.155, 0.006)])
    dial("gauge", GAUGE, 0.19, "gauge_face", [("gauge_needle", 0.15, 0.007)])
    # pipes with a valve wheel running up the north-east corner
    tube("pipe_a", [(4.21, 0.0, -3.45), (4.21, 3.7, -3.45), (4.21, 3.9, -3.3), (4.21, 3.92, 1.0)], 0.04, M["copper"], sides=12, smooth_path=6)
    tube("pipe_b", [(4.05, 0.0, -3.61), (4.05, 3.9, -3.61), (4.0, 4.05, -3.61), (2.4, 4.05, -3.61)], 0.028, M["bronze"], sides=10, smooth_path=6)
    for y in (0.6, 2.2, 3.4):
        torus("pipe_clamp", (4.21, y, -3.45), 0.045, 0.012, M["brass"], segments=20, sides=8, rot=(PI / 2, 0, 0))
    torus("valve", (4.08, 1.5, -3.45), 0.095, 0.014, M["button_red"], segments=32, sides=8, rot=(0, PI / 2, 0))
    for i in range(3):
        a = i / 3 * PI
        tube("valve_spoke", [(4.08, 1.5 + 0.09 * math.sin(a), -3.45 + 0.09 * math.cos(a)), (4.08, 1.5 - 0.09 * math.sin(a), -3.45 - 0.09 * math.cos(a))], 0.008, M["button_red"], sides=8)
    tube("valve_stem", [(4.09, 1.5, -3.45), (4.2, 1.5, -3.45)], 0.016, M["brass"], sides=8)


# ---------------------------------------------------------------------------
# Bed corner
# ---------------------------------------------------------------------------

def drape(name, x0, x1, z0, z1, top, mat, s0, s1, t0, t1, quilt=0.0, thick=0.0, seed=3, nu=90, nv=110, wrinkle=0.014):
    """Cloth lying on a box top (x0..x1, z0..z1) and falling over its sides and foot."""
    r = 0.07

    def fold(d):
        """Distance past an edge -> (sideways, down)."""
        quarter = r * PI / 2
        if d <= 0:
            return 0.0, 0.0
        if d < quarter:
            a = d / r
            return r * math.sin(a), r * (1 - math.cos(a))
        return r + 0.02 * min(1.0, (d - quarter) * 4), r + (d - quarter)

    def f(u, v):
        s = s0 + (s1 - s0) * u
        t = t0 + (t1 - t0) * v
        out_foot, down_foot = fold(s - x1)
        out_l, down_l = fold(z0 - t)
        out_r, down_r = fold(t - z1)
        x = min(s, x1) + out_foot
        z = min(max(t, z0), z1) - out_l + out_r
        down = max(down_foot, down_l, down_r)
        corner = min(down_foot, max(down_l, down_r))
        y = top + thick - down
        flat = max(0.0, 1 - down * 7)
        n1 = noise.noise(Vector((s * 2.3 + seed, t * 2.3, 0.3)))
        n2 = noise.noise(Vector((s * 6.5, t * 5.5 + seed, 1.7)))
        y += (n1 * wrinkle * 1.6 + n2 * wrinkle * 0.6) * (0.35 + 0.65 * flat)
        if quilt:
            q = abs(math.sin(PI * (s - x0) / 0.36) * math.sin(PI * (t - z0) / 0.36))
            y += quilt * (q ** 0.35) * flat
        hang = min(1.0, down * 3)
        ripple = math.sin(s * 17 + n1 * 3) * 0.022 * hang
        if down_l > down_foot and down_l > 0:
            z -= ripple + corner * 0.12
        elif down_r > down_foot and down_r > 0:
            z += ripple + corner * 0.12
        if down_foot > 0 and down_foot >= max(down_l, down_r):
            x += math.sin(t * 17 + n1 * 3) * 0.018 * min(1.0, down_foot * 3)
        return (x, max(y, 0.05), z)

    surface(name, f, nu, nv, M[mat], flip=True, sharp=80, uv_scale=(s1 - s0, t1 - t0))


def bed():
    zc = 0.5
    z0, z1 = zc - 0.92, zc + 0.92
    between("bed_frame", (-4.17, 0.17, z0), (-2.05, 0.40, z1), M["wood"], bevel=0.025)
    between("bed_frame_inlay", (-4.1, 0.24, z0 - 0.008), (-2.12, 0.33, z1 + 0.008), M["wood_panel"], bevel=0.012)
    for x in (-4.14, -2.07):
        for z in (z0 + 0.06, z1 - 0.06):
            lathe("bed_leg", (x, 0, z), [(0.0, 0.0), (0.04, 0.0), (0.055, 0.04), (0.035, 0.08), (0.06, 0.15), (0.065, 0.18), (0.0, 0.18)], M["wood"], segments=20)

    # arched headboard: outline in (along wall, height), turned to face +x
    half = 0.98
    outline = [(half, 0.18), (half, 1.32)]
    for i in range(1, 24):
        a = i / 24 * PI
        outline.append((half * math.cos(a), 1.32 + 0.38 * math.sin(a) ** 0.8))
    outline += [(-half, 1.32), (-half, 0.18)]
    extrude("headboard", outline, 0.10, (X0 + 0.02, 0, zc), M["wood"], rot=(0, PI / 2, 0), bevel=0.02)
    inner = [(x * 0.82, 0.6 + (y - 0.18) * 0.66) for x, y in outline]
    extrude("headboard_panel", inner, 0.022, (X0 + 0.12, 0, zc), M["velvet_green"], rot=(0, PI / 2, 0), bevel=0.01)
    for i in range(5):
        for j in range(2):
            z = zc - 0.56 + i * 0.28 + (0.14 if j else 0)
            if j and i == 4:
                continue
            lathe("tuft", (X0 + 0.143, 0.92 + j * 0.2, z), [(0.0, 0.0), (0.02, 0.0), (0.016, 0.008), (0.0, 0.012)], M["brass"], segments=12, rot=(0, 0, -PI / 2))
    for z in (zc - half - 0.02, zc + half + 0.02):
        cylinder("post", (X0 + 0.08, 0.72, z), 0.055, 1.44, M["wood"], segments=20)
        lathe("post_finial", (X0 + 0.08, 1.44, z), [(0.0, 0.0), (0.06, 0.0), (0.035, 0.03), (0.07, 0.08), (0.045, 0.14), (0.0, 0.17)], M["brass"], segments=24)

    between("footboard", (-2.08, 0.17, z0), (-1.99, 0.66, z1), M["wood"], bevel=0.028)
    between("footboard_panel", (-1.995, 0.28, z0 + 0.14), (-1.975, 0.56, z1 - 0.14), M["wood_panel"], bevel=0.008)
    tube("footboard_rail", [(-2.035, 0.69, z0 + 0.02), (-2.035, 0.69, z1 - 0.02)], 0.02, M["brass"], sides=12)

    between("mattress", (-4.14, 0.40, z0 + 0.04), (-2.09, 0.62, z1 - 0.04), M["linen"], bevel=0.085, segments=5)
    drape("duvet", -4.0, -2.1, z0 + 0.06, z1 - 0.06, 0.635, "duvet", -3.55, -1.93, z0 - 0.22, z1 + 0.22, quilt=0.028, thick=0.015, seed=3)
    # turned-down sheet along the top of the duvet
    drape("turndown", -4.0, -2.1, z0 + 0.06, z1 - 0.06, 0.672, "linen", -3.62, -3.34, z0 - 0.19, z1 + 0.19, thick=0.02, seed=8, nu=14, wrinkle=0.008)
    drape("throw", -4.0, -2.075, z0 + 0.04, z1 - 0.04, 0.688, "blanket", -2.66, -2.0, z0 - 0.34, z1 + 0.34, thick=0.02, seed=11, nu=34, wrinkle=0.012)

    lean = (0.0, 0.0, -1.02)
    for z, size_z, seed in ((zc - 0.44, 0.76, 4), (zc + 0.44, 0.76, 9)):
        cushion("pillow", (-3.93, 0.87, z), (0.50, 0.20, size_z), M["linen"], rot=lean, seed=seed, wrinkle=0.012)
    cushion("pillow_round", (-3.70, 0.83, zc - 0.05), (0.34, 0.16, 0.50), M["velvet_red"], rot=(0.0, 0.12, -0.95), seed=15)
    piping("pillow_round_cord", (-3.70, 0.83, zc - 0.05), (0.34, 0.16, 0.50), M["rope"], rot=(0.0, 0.12, -0.95))


def nightstand(z):
    x0, x1 = -4.22, -3.72
    between("stand_top", (x0, 0.58, z - 0.25), (x1 + 0.02, 0.62, z + 0.25), M["wood"], bevel=0.012)
    between("stand_body", (x0 + 0.02, 0.36, z - 0.22), (x1 - 0.02, 0.58, z + 0.22), M["wood_panel"], bevel=0.01)
    between("drawer", (x1 - 0.022, 0.40, z - 0.17), (x1 - 0.004, 0.54, z + 0.17), M["wood"], bevel=0.008)
    lathe("knob", (x1 - 0.004, 0.47, z), [(0.0, 0.0), (0.01, 0.0), (0.02, 0.018), (0.012, 0.028), (0.0, 0.03)], M["brass"], segments=16, rot=(0, 0, -PI / 2))
    for x in (x0 + 0.05, x1 - 0.05):
        for dz in (-0.18, 0.18):
            tube("stand_leg", [(x, 0.0, z + dz), (x, 0.36, z + dz)], [0.018, 0.03], M["wood"], sides=10)
    between("stand_shelf", (x0 + 0.03, 0.14, z - 0.2), (x1 - 0.03, 0.165, z + 0.2), M["wood"], bevel=0.006)


LAMP_BED = (-3.96, 1.02, -0.70)


def bedside():
    nightstand(-0.72)
    nightstand(1.72)
    x, _, z = LAMP_BED
    lathe("lamp_foot", (x, 0.62, z), [(0.0, 0.0), (0.11, 0.0), (0.10, 0.02), (0.05, 0.035), (0.03, 0.08), (0.055, 0.14), (0.03, 0.2), (0.012, 0.23), (0.0, 0.23)], M["brass"], segments=32)
    tube("lamp_stem", [(x, 0.84, z), (x, 1.02, z)], 0.008, M["brass"])
    lathe("lamp_shade_bed", (x, 0.92, z), [(0.17, 0.0), (0.155, 0.06), (0.125, 0.14), (0.10, 0.21)], M["lamp_shade"], segments=40)
    torus("shade_trim", (x, 0.92, z), 0.17, 0.007, M["brass"], segments=40, sides=6, rot=(PI / 2, 0, 0))
    torus("shade_trim2", (x, 1.13, z), 0.10, 0.006, M["brass"], segments=40, sides=6, rot=(PI / 2, 0, 0))
    # other stand: books, a glass of water, an alarm clock
    for i, (h, c, a) in enumerate([(0.045, "book2", 0.15), (0.035, "book0", -0.2), (0.03, "book3", 0.35)]):
        y = 0.62 + sum([0.045, 0.035, 0.03][:i])
        box("stack_book", (-3.98, y + h / 2, 1.66), (0.22, h, 0.16), M[c], rot=(0, a, 0), bevel=0.006)
        box("stack_pages", (-3.978, y + h / 2, 1.662), (0.212, h * 0.62, 0.162), M["paper"], rot=(0, a, 0), bevel=0.002)
    lathe("tumbler", (-3.86, 0.62, 1.87), [(0.0, 0.0), (0.034, 0.0), (0.04, 0.11), (0.036, 0.11), (0.031, 0.012), (0.0, 0.012)], M["glass"], segments=24, group="glass_tumbler")
    lathe("alarm", (-3.85, 0.685, 1.56), [(0.0, -0.025), (0.052, -0.025), (0.06, 0.0), (0.052, 0.025), (0.0, 0.025)], M["brass"], segments=32, rot=(0, 0, -PI / 2))
    disc("alarm_face", (-3.822, 0.685, 1.56), 0.045, M["ivory"], rot=(0, PI / 2, 0))
    for dz in (-0.033, 0.033):
        lathe("alarm_bell", (-3.855, 0.75, 1.56 + dz), [(0.0, -0.004), (0.026, -0.002), (0.022, 0.012), (0.0, 0.022)], M["brass"], segments=20, rot=(dz * 12, 0, 0))


def painting(center, width, height, mat, normal, frame_mat="brass", depth=0.05, border=0.07, group=None):
    """Framed picture hung flat on a wall; normal is +x, -x, +z or -z."""
    cx, cy, cz = center
    nx, nz = normal
    right = Vector((nz, 0, -nx))
    up = Vector((0, 1, 0))
    n = Vector((nx, 0, nz))
    c = Vector((cx, cy, cz))
    yaw = math.atan2(nx, nz)
    for dx, dy, w, h in (
        (0, height / 2 + border / 2, width + 2 * border, border),
        (0, -height / 2 - border / 2, width + 2 * border, border),
        (-width / 2 - border / 2, 0, border, height),
        (width / 2 + border / 2, 0, border, height),
    ):
        p = c + right * dx + up * dy + n * (depth / 2)
        box("frame_edge", p, (w, h, depth), M[frame_mat], bevel=0.018, rot=(0, yaw, 0))
        q = c + right * dx * 0.985 + up * dy * 0.985 + n * (depth * 0.95)
        box("frame_bead", q, (w * 0.96 if w > h else 0.02, 0.02 if w > h else h * 0.98, depth * 0.3), M["bronze"], bevel=0.008, rot=(0, yaw, 0))
    o = c + n * 0.02
    a = o - right * width / 2 - up * height / 2
    b = o + right * width / 2 - up * height / 2
    d = o - right * width / 2 + up * height / 2
    e = o + right * width / 2 + up * height / 2
    quad("art_" + mat, a, b, e, d, M[mat], group="art_" + mat)


# ---------------------------------------------------------------------------
# Desk corner, shelves, gramophone
# ---------------------------------------------------------------------------

LEDGER = (3.68, 0.83, -1.55)
DESK_LAMP = (4.04, 1.17, -1.08)
BELL = (3.66, 0.79, -0.98)


def desk():
    between("desk_top", (3.40, 0.745, -2.38), (4.28, 0.79, -0.72), M["wood"], bevel=0.014)
    between("desk_leather", (3.50, 0.789, -2.05), (3.98, 0.794, -1.05), M["leather"], bevel=0.002)
    between("desk_back", (4.20, 0.79, -2.34), (4.26, 0.93, -0.76), M["wood"], bevel=0.012)
    for z0, z1 in ((-2.34, -1.95), (-1.15, -0.76)):
        between("desk_ped", (3.52, 0.09, z0), (4.24, 0.745, z1), M["wood_panel"], bevel=0.012)
        between("desk_plinth", (3.50, 0.0, z0 - 0.02), (4.26, 0.09, z1 + 0.02), M["wood"], bevel=0.012)
        for y0 in (0.14, 0.34, 0.54):
            between("desk_drawer", (3.495, y0, z0 + 0.04), (3.53, y0 + 0.17, z1 - 0.04), M["wood"], bevel=0.008)
            tube("handle", [(3.482, y0 + 0.085, (z0 + z1) / 2 - 0.05), (3.466, y0 + 0.085, (z0 + z1) / 2), (3.482, y0 + 0.085, (z0 + z1) / 2 + 0.05)], 0.007, M["brass"], sides=8, smooth_path=4)
    between("desk_apron", (3.50, 0.66, -1.96), (3.56, 0.745, -1.14), M["wood"], bevel=0.008)

    # the guest ledger, open, its top edge away from the chair (+x)
    lx, ly, lz = LEDGER
    box("ledger_cover", (lx, 0.803, lz), (0.36, 0.022, 0.56), M["leather"], bevel=0.008, group="ledger")
    for side in (-1, 1):
        def page(u, v, side=side):
            z = lz + side * (0.006 + u * 0.255)
            x = lx - 0.165 + v * 0.33
            y = 0.816 + 0.028 * math.sin(min(1.0, u * 1.25) * PI) ** 0.7 * (1 - 0.55 * u) + 0.004 * (1 - u)
            return (x, y, z)

        # left page is the one toward -z when you sit facing +x
        def paged(u, v, page=page, side=side):
            return page(u if side > 0 else 1 - u, v)

        verts_uv = []
        nu, nv = 14, 6
        cols = nu + 1
        verts = [paged(i / nu, j / nv) for j in range(nv + 1) for i in range(cols)]
        faces, uvs = [], []
        for j in range(nv):
            for i in range(nu):
                face = [j * cols + i, j * cols + i + 1, (j + 1) * cols + i + 1, (j + 1) * cols + i]
                uv = []
                for idx in face:
                    col, row = idx % cols, idx // cols
                    u = col / nu * 0.5 + (0.5 if side > 0 else 0.0)
                    uv.append((u, row / nv))
                faces.append(face)
                uvs.append(uv)
        mesh_object("ledger_page", verts, faces, M["ledger_page"], uvs=uvs, sharp=70, group="art_ledger_page")
    box("ribbon", (lx - 0.21, 0.80, lz + 0.015), (0.09, 0.004, 0.022), M["velvet_red"], bevel=0.001)

    # ink, quill
    lathe("inkwell", (3.93, 0.79, -1.93), [(0.0, 0.0), (0.05, 0.0), (0.055, 0.035), (0.03, 0.06), (0.024, 0.075), (0.03, 0.082), (0.0, 0.082)], M["black"], segments=24)
    torus("ink_collar", (3.93, 0.868, -1.93), 0.026, 0.006, M["brass"], segments=24, sides=8, rot=(PI / 2, 0, 0))
    tube("quill_shaft", [(3.93, 0.86, -1.93), (3.86, 1.02, -1.97), (3.79, 1.13, -2.01)], 0.004, M["ivory"], sides=6, smooth_path=4)

    def feather(u, v):
        a = Vector((3.875, 0.99, -1.962))
        b = Vector((3.765, 1.17, -2.024))
        p = a.lerp(b, u)
        side = Vector((0.55, 0.3, -0.75)).normalized()
        width = 0.042 * math.sin(PI * min(1, u * 0.92 + 0.08)) ** 0.7
        return p + side * ((v - 0.5) * 2 * width) + Vector((0, 0.012 * math.sin(u * PI), 0))

    surface("feather", feather, 12, 4, M["linen"], sharp=80)

    # reception bell
    bx, by, bz = BELL
    lathe("bell_base", (bx, 0.79, bz), [(0.0, 0.0), (0.075, 0.0), (0.072, 0.014), (0.0, 0.016)], M["black"], segments=32)
    lathe("bell_dome", (bx, 0.806, bz), [(0.066, 0.0), (0.062, 0.022), (0.045, 0.045), (0.02, 0.055), (0.0, 0.057)], M["brass"], segments=40)
    lathe("bell_button", (bx, 0.86, bz), [(0.0, 0.0), (0.008, 0.0), (0.008, 0.016), (0.014, 0.02), (0.011, 0.028), (0.0, 0.03)], M["brass"], segments=16)

    # banker's lamp
    x, y, z = DESK_LAMP
    lathe("banker_base", (x, 0.79, z), [(0.0, 0.0), (0.10, 0.0), (0.095, 0.018), (0.045, 0.03), (0.018, 0.05), (0.0, 0.05)], M["brass"], segments=32)
    tube("banker_stem", [(x, 0.83, z), (x + 0.02, 1.02, z), (x, 1.19, z), (x - 0.05, 1.215, z)], 0.011, M["brass"], sides=10, smooth_path=6)
    half_len = 0.17

    def shade_top(u, v):
        a = -0.18 + u * (PI + 0.36)
        return (x - 0.07 + math.cos(a) * 0.082, y - 0.015 + math.sin(a) * 0.075, z - half_len + v * 2 * half_len)

    surface("banker_shade", shade_top, 20, 4, M["lamp_green"], sharp=60)
    for end in (-1, 1):
        pts = [(x - 0.07 + math.cos(-0.18 + i / 20 * (PI + 0.36)) * 0.082, y - 0.015 + math.sin(-0.18 + i / 20 * (PI + 0.36)) * 0.075, z + end * half_len) for i in range(21)]
        tube("banker_rim", pts, 0.008, M["brass"], sides=8)
    tube("banker_chain", [(x - 0.13, 1.13, z + 0.11), (x - 0.13, 1.03, z + 0.11)], 0.003, M["brass"], sides=6)
    lathe("banker_bead", (x - 0.13, 1.02, z + 0.11), [(0.0, -0.012), (0.011, 0.0), (0.0, 0.012)], M["brass"], segments=12)

    # letters and a tiny framed portrait
    for i in range(4):
        box("letter", (3.83 + 0.008 * i, 0.796 + i * 0.006, -2.16 - 0.004 * i), (0.19, 0.005, 0.27), M["paper"], rot=(0, 0.12 * i - 0.2, 0), bevel=0.001)
    box("twine", (3.855, 0.823, -2.168), (0.205, 0.003, 0.012), M["rope"], rot=(0, 0.16, 0), bevel=0.001)


def turned_leg(name, x, z, height, mat="wood", top=0.035):
    lathe(name, (x, 0, z), [(0.0, 0.0), (top * 0.55, 0.0), (top * 0.7, height * 0.08), (top * 0.5, height * 0.14), (top, height * 0.62), (top * 0.65, height * 0.7), (top * 1.05, height * 0.8), (top * 1.05, height), (0.0, height)], M[mat], segments=16)


def chair():
    cx, cz = 3.02, -1.55
    for dx in (-0.2, 0.2):
        for dz in (-0.2, 0.2):
            turned_leg("chair_leg", cx + dx, cz + dz, 0.43, top=0.028)
    box("chair_frame", (cx, 0.45, cz), (0.48, 0.055, 0.48), M["wood"], bevel=0.012)
    box("chair_seat", (cx, 0.497, cz), (0.43, 0.07, 0.43), M["velvet_red"], bevel=0.032, segments=4)
    for dz in (-0.2, 0.2):
        tube("chair_post", [(cx - 0.2, 0.47, cz + dz), (cx - 0.235, 0.78, cz + dz), (cx - 0.27, 1.05, cz + dz * 1.04)], 0.021, M["wood"], sides=10, smooth_path=6)
    rail = [(cx - 0.265 - 0.035 * math.sin(i / 10 * PI), 1.03 + 0.055 * math.sin(i / 10 * PI), cz - 0.225 + 0.45 * i / 10) for i in range(11)]
    tube("chair_top_rail", rail, 0.028, M["wood"], sides=10)
    tube("chair_mid_rail", [(cx - 0.228, 0.72, cz - 0.2), (cx - 0.25, 0.73, cz), (cx - 0.228, 0.72, cz + 0.2)], 0.016, M["wood"], sides=8, smooth_path=5)
    box("chair_splat", (cx - 0.252, 0.875, cz), (0.018, 0.29, 0.13), M["wood"], rot=(0, 0, 0.14), bevel=0.008)


GRAMOPHONE = (3.98, 0.90, -0.10)


def gramophone():
    x0, x1, z0, z1 = 3.70, 4.26, -0.40, 0.24
    between("cabinet", (x0, 0.08, z0), (x1, 0.68, z1), M["wood_panel"], bevel=0.015)
    between("cabinet_top", (x0 - 0.02, 0.68, z0 - 0.02), (x1 + 0.01, 0.72, z1 + 0.02), M["wood"], bevel=0.012)
    for z in (-0.24, 0.08):
        between("cabinet_door", (x0 - 0.016, 0.16, z - 0.13), (x0 + 0.01, 0.62, z + 0.13), M["wood"], bevel=0.008)
        lathe("cabinet_knob", (x0 - 0.016, 0.40, z + (0.10 if z < 0 else -0.10)), [(0.0, 0.0), (0.012, 0.004), (0.014, 0.014), (0.0, 0.022)], M["brass"], segments=12, rot=(0, 0, PI / 2))
    for x in (x0 + 0.05, x1 - 0.05):
        for z in (z0 + 0.05, z1 - 0.05):
            turned_leg("cabinet_leg", x, z, 0.09, top=0.03)

    gx, gy, gz = GRAMOPHONE
    box("gram_box", (gx - 0.04, 0.80, gz + 0.02), (0.42, 0.15, 0.42), M["wood"], bevel=0.016)
    box("gram_box_trim", (gx - 0.04, 0.735, gz + 0.02), (0.45, 0.022, 0.45), M["brass"], bevel=0.006)
    lathe("platter", (gx - 0.09, 0.875, gz + 0.04), [(0.0, 0.0), (0.158, 0.0), (0.162, 0.012), (0.0, 0.012)], M["brass"], segments=48)
    lathe("record", (gx - 0.09, 0.888, gz + 0.04), [(0.0, 0.0), (0.150, 0.0), (0.150, 0.006), (0.056, 0.007), (0.0, 0.007)], M["black"], segments=64, group="gramophone_disc")
    lathe("record_label", (gx - 0.09, 0.896, gz + 0.04), [(0.0, 0.0), (0.05, 0.0), (0.0, 0.001)], M["velvet_red"], segments=32, group="gramophone_disc")
    box("record_mark", (gx - 0.09 + 0.028, 0.8975, gz + 0.04), (0.03, 0.001, 0.008), M["ivory"], bevel=0, group="gramophone_disc")
    cylinder("spindle", (gx - 0.09, 0.905, gz + 0.04), 0.006, 0.02, M["brass"], segments=8)
    tube("tone_arm", [(gx + 0.12, 0.89, gz + 0.19), (gx + 0.11, 0.945, gz + 0.17), (gx + 0.02, 0.945, gz + 0.11), (gx - 0.03, 0.905, gz + 0.09)], 0.009, M["brass"], sides=8, smooth_path=6)
    tube("crank", [(gx - 0.04, 0.80, gz + 0.23), (gx - 0.04, 0.80, gz + 0.29), (gx - 0.04, 0.73, gz + 0.29), (gx - 0.04, 0.73, gz + 0.34)], 0.007, M["brass"], sides=8)

    # flared horn: a curved centre line with a growing radius
    control = [Vector((gx + 0.13, 0.89, gz - 0.10)), Vector((gx + 0.19, 1.22, gz - 0.11)), Vector((gx + 0.02, 1.45, gz - 0.05)), Vector((gx - 0.30, 1.50, gz + 0.09))]

    def centre(t):
        a, b, c, d = control
        s = 1 - t
        return a * s ** 3 + b * 3 * s * s * t + c * 3 * s * t * t + d * t ** 3

    def horn(u, v, shrink=0.0):
        p = centre(v)
        tangent = (centre(min(1, v + 0.01)) - centre(max(0, v - 0.01))).normalized()
        side = tangent.cross(Vector((0, 1, 0))).normalized()
        up = side.cross(tangent).normalized()
        a = u * math.tau
        radius = 0.018 + 0.040 * v + 0.235 * v ** 5
        radius *= 1 + 0.055 * (v ** 6) * math.cos(a * 9)
        return p + (side * math.cos(a) + up * math.sin(a)) * (radius - shrink)

    surface("horn", horn, 54, 30, M["brass"], wrap_u=True, sharp=60)
    lip = [horn(i / 54, 1.0) for i in range(55)]
    tube("horn_lip", lip, 0.007, M["brass"], sides=8, caps=False)


def bookshelf():
    x0, x1, z0, z1 = 3.90, 4.29, 0.62, 2.72
    for z in (z0, z1):
        between("shelf_side", (x0, 0.0, z - 0.03), (x1, 2.52, z + 0.03), M["wood"], bevel=0.012)
    between("shelf_back", (x1 - 0.025, 0.0, z0), (x1, 2.52, z1), M["wood_panel"], bevel=0.002)
    between("shelf_crown", (x0 - 0.04, 2.50, z0 - 0.07), (x1, 2.62, z1 + 0.07), M["wood"], bevel=0.022)
    between("shelf_base", (x0 - 0.02, 0.0, z0 - 0.04), (x1, 0.12, z1 + 0.04), M["wood"], bevel=0.012)
    levels = [0.12, 0.60, 1.08, 1.56, 2.04]
    for y in levels:
        between("shelf_board", (x0, y - 0.028, z0), (x1 - 0.02, y + 0.005, z1), M["wood"], bevel=0.006)
        tube("shelf_edge", [(x0 - 0.004, y - 0.012, z0 + 0.03), (x0 - 0.004, y - 0.012, z1 - 0.03)], 0.006, M["brass"], sides=8)

    gaps = {(1, 2): 0.34, (2, 0): 0.46, (3, 3): 0.36, (4, 1): 0.5}
    for level, y in enumerate(levels):
        z = z0 + 0.06
        slot = 0
        while z < z1 - 0.09:
            key = (level, int((z - z0) / 0.45))
            if key in gaps and gaps[key] > 0:
                curio(level, y, z + gaps[key] / 2)
                z += gaps[key]
                gaps[key] = 0
                continue
            w = random.uniform(0.028, 0.062)
            h = random.uniform(0.25, 0.39)
            d = random.uniform(0.19, 0.27)
            lean = -0.22 if random.random() < 0.05 else 0.0
            colour = f"book{random.randrange(5)}"
            cx = x0 + 0.04 + d / 2
            box("book", (cx, y + h / 2 + 0.004, z + w / 2), (d, h, w * 0.92), M[colour], rot=(lean, 0, 0), bevel=0.008)
            if random.random() < 0.7:
                for dy in (0.3, -0.32):
                    box("book_band", (cx - d / 2 - 0.0015, y + h / 2 + dy * h + 0.004, z + w / 2), (0.003, 0.012, w * 0.8), M["brass"], rot=(lean, 0, 0), bevel=0)
            z += w + (0.02 if lean else 0.001)
            slot += 1
    # globe on top
    gx, gy, gz = 4.07, 2.86, 2.25
    lathe("globe_stand", (gx, 2.62, gz), [(0.0, 0.0), (0.11, 0.0), (0.09, 0.025), (0.025, 0.04), (0.02, 0.08), (0.0, 0.08)], M["wood"], segments=24)
    lathe("globe", (gx, gy, gz), [(0.0, -0.17)] + [(0.17 * math.cos(a), 0.17 * math.sin(a)) for a in [(-0.5 + i / 16) * PI for i in range(1, 16)]] + [(0.0, 0.17)], M["paper"], segments=40)
    torus("globe_meridian", (gx, gy, gz), 0.19, 0.008, M["brass"], segments=48, sides=8, rot=(0, PI / 2, 0))
    # rolled charts on top
    for i, dz in enumerate((-0.05, 0.05, 0.0)):
        tube("chart_roll", [(3.95, 2.655 + (0.055 if i == 2 else 0), 1.0 + dz), (4.24, 2.655 + (0.055 if i == 2 else 0), 1.12 + dz)], 0.032, M["paper"], sides=12)


def curio(level, y, z):
    x = 4.04
    if level == 1:  # spiral shell
        pts, radii = [], []
        for i in range(60):
            t = i / 59
            a = t * 5.2 * PI
            r = 0.012 + 0.085 * t ** 1.4
            pts.append((x - 0.02 + r * math.cos(a) * 0.5, y + 0.035 + t * 0.02 + r * 0.55 * (1 + math.sin(a)) * 0.9, z + r * math.cos(a) * 0.85))
            radii.append(0.004 + 0.045 * t ** 1.5)
        tube("shell", pts, radii, M["ivory"], sides=12)
    elif level == 2:  # ship model
        def hull(u, v):
            s = u * 2 - 1
            a = v * PI
            beam = 0.062 * max(0.0, 1 - abs(s) ** 2.4) ** 0.6
            return (x + math.cos(a) * beam, y + 0.085 - math.sin(a) * 0.05 * max(0.2, 1 - s * s) + 0.018 * s * s, z + s * 0.17)

        surface("ship_hull", hull, 24, 10, M["wood"], sharp=60)
        box("ship_deck", (x, y + 0.084, z), (0.085, 0.008, 0.26), M["wood_panel"], bevel=0.002)
        for dz, hgt in ((-0.08, 0.19), (0.01, 0.24), (0.095, 0.17)):
            tube("mast", [(x, y + 0.08, z + dz), (x, y + 0.08 + hgt, z + dz)], 0.004, M["wood"], sides=6)
            for frac, width in ((0.85, 0.09), (0.55, 0.11)):
                def sail(u, v, dz=dz, hgt=hgt, frac=frac, width=width):
                    return (x + (u - 0.5) * width, y + 0.08 + hgt * frac - v * hgt * 0.22, z + dz + 0.028 * math.sin(u * PI) * math.sin(v * PI * 0.8 + 0.2))

                surface("sail", sail, 6, 4, M["linen"], sharp=80)
        for dz in (-0.1, 0.1):
            box("ship_stand", (x, y + 0.02, z + dz), (0.05, 0.04, 0.02), M["brass"], bevel=0.004)
    elif level == 3:  # ship's lantern
        lathe("lantern_base", (x, y, z), [(0.0, 0.0), (0.075, 0.0), (0.07, 0.035), (0.0, 0.035)], M["brass"], segments=24)
        lathe("lantern_glass", (x, y + 0.035, z), [(0.052, 0.0), (0.066, 0.07), (0.052, 0.14)], M["lamp_glass"], segments=24)
        for i in range(4):
            a = i / 4 * math.tau + 0.4
            tube("lantern_bar", [(x + 0.064 * math.cos(a), y + 0.035, z + 0.064 * math.sin(a)), (x + 0.074 * math.cos(a), y + 0.105, z + 0.074 * math.sin(a)), (x + 0.064 * math.cos(a), y + 0.175, z + 0.064 * math.sin(a))], 0.005, M["brass"], sides=6)
        lathe("lantern_cap", (x, y + 0.175, z), [(0.068, 0.0), (0.05, 0.03), (0.02, 0.05), (0.0, 0.052)], M["brass"], segments=24)
        torus("lantern_ring", (x, y + 0.255, z), 0.028, 0.006, M["brass"], segments=20, sides=6, rot=(0, PI / 2, 0))
    else:  # amphora
        lathe("amphora", (x, y, z), [(0.0, 0.0), (0.035, 0.0), (0.05, 0.02), (0.105, 0.12), (0.095, 0.19), (0.035, 0.25), (0.032, 0.31), (0.052, 0.335), (0.04, 0.335), (0.025, 0.31), (0.0, 0.31)], M["copper"], segments=32)
        for s in (-1, 1):
            tube("handle_amph", [(x, y + 0.31, z + s * 0.033), (x, y + 0.30, z + s * 0.10), (x, y + 0.20, z + s * 0.092)], 0.009, M["copper"], sides=8, smooth_path=6)


# ---------------------------------------------------------------------------
# Armchair, tea table, door, south wall
# ---------------------------------------------------------------------------

ARMCHAIR = (-3.02, 2.55)
ARM_YAW = math.radians(133)


def armchair():
    cx, cz = ARMCHAIR
    R = rotation((0, ARM_YAW, 0))

    def w(x, y, z):
        return R @ Vector((x, y, z)) + Vector((cx, 0, cz))

    def part(name, p, size, mat, tilt=(0, 0, 0), **kw):
        rot_m = R @ rotation(tilt)
        eul = rot_m.to_euler("ZXY")  # matches kit's Ry @ Rx @ Rz order
        box(name, w(*p), size, M[mat], rot=(eul.x, eul.y, eul.z), **kw)

    part("chair_base", (0, 0.27, 0.0), (0.84, 0.18, 0.78), "velvet_green", bevel=0.05, segments=4)
    part("chair_cushion", (0, 0.43, 0.05), (0.62, 0.15, 0.66), "velvet_green", bevel=0.07, segments=5)
    part("chair_back", (0, 0.83, -0.33), (0.78, 0.84, 0.17), "velvet_green", tilt=(-0.13, 0, 0), bevel=0.08, segments=5)
    for s in (-1, 1):
        part("chair_wing", (s * 0.385, 0.98, -0.24), (0.11, 0.46, 0.26), "velvet_green", tilt=(-0.1, -s * 0.2, 0), bevel=0.05, segments=4)
        part("chair_arm_side", (s * 0.385, 0.46, 0.01), (0.13, 0.26, 0.74), "velvet_green", bevel=0.05, segments=4)
        tube("chair_arm_roll", [w(s * 0.40, 0.60, -0.30), w(s * 0.40, 0.60, 0.40)], 0.088, M["velvet_green"], sides=20)
        lathe_at = w(s * 0.40, 0.60, 0.41)
        lathe("arm_button", lathe_at, [(0.0, 0.0), (0.055, 0.0), (0.04, 0.012), (0.0, 0.016)], M["brass"], segments=20, rot=(PI / 2, ARM_YAW, 0))
        for z in (-0.32, 0.32):
            leg = w(s * 0.34, 0.0, z)
            turned_leg("armchair_leg", leg.x, leg.z, 0.19, top=0.038)
    for row, ys in enumerate((0.72, 0.89, 1.06)):
        for i in range(4 - (row % 2)):
            x = -0.24 + i * 0.16 + (0.08 if row % 2 else 0)
            p = w(x, ys, -0.243 - (ys - 0.83) * 0.13)
            lathe("tuft_chair", p, [(0.0, -0.004), (0.017, -0.002), (0.012, 0.008), (0.0, 0.011)], M["bronze"], segments=10, rot=(PI / 2 - 0.13, ARM_YAW, 0))
    pillow_at = w(0.02, 0.66, -0.17)
    rm = R @ rotation((1.33, 0, 0.06))
    e = rm.to_euler("ZXY")
    cushion("armchair_pillow", pillow_at, (0.40, 0.14, 0.36), M["linen"], rot=(e.x, e.y, e.z), seed=31)
    piping("armchair_pillow_cord", pillow_at, (0.40, 0.14, 0.36), M["rope"], rot=(e.x, e.y, e.z))


TABLE = (-2.08, 3.08)


def tea_table():
    x, z = TABLE
    lathe("table_foot", (x, 0, z), [(0.0, 0.0), (0.19, 0.0), (0.18, 0.02), (0.06, 0.05), (0.028, 0.12), (0.022, 0.40), (0.045, 0.50), (0.025, 0.56), (0.05, 0.60), (0.0, 0.60)], M["bronze"], segments=32)
    lathe("table_top", (x, 0.60, z), [(0.0, 0.0), (0.30, 0.0), (0.315, 0.015), (0.30, 0.03), (0.0, 0.03)], M["wood"], segments=56)
    torus("table_rim", (x, 0.622, z), 0.31, 0.008, M["brass"], segments=56, sides=6, rot=(PI / 2, 0, 0))
    y = 0.63
    lathe("teapot", (x - 0.06, y, z - 0.02), [(0.0, 0.0), (0.05, 0.0), (0.095, 0.035), (0.105, 0.07), (0.085, 0.115), (0.045, 0.135), (0.05, 0.145), (0.02, 0.16), (0.012, 0.18), (0.022, 0.195), (0.0, 0.205)], M["porcelain"], segments=36)
    tube("spout", [(x + 0.025, y + 0.05, z - 0.02), (x + 0.085, y + 0.09, z - 0.02), (x + 0.12, y + 0.155, z - 0.02)], [0.024, 0.016, 0.010], M["porcelain"], sides=12, smooth_path=8)
    tube("pot_handle", [(x - 0.145, y + 0.11, z - 0.02), (x - 0.21, y + 0.10, z - 0.02), (x - 0.20, y + 0.04, z - 0.02), (x - 0.135, y + 0.035, z - 0.02)], 0.011, M["porcelain"], sides=10, smooth_path=8)
    lathe("saucer", (x + 0.14, y, z + 0.14), [(0.0, 0.004), (0.04, 0.0), (0.075, 0.012), (0.07, 0.016), (0.0, 0.01)], M["porcelain"], segments=32)
    lathe("cup", (x + 0.14, y + 0.012, z + 0.14), [(0.0, 0.0), (0.024, 0.0), (0.04, 0.03), (0.044, 0.062), (0.038, 0.062), (0.022, 0.012), (0.0, 0.012)], M["porcelain"], segments=28)
    torus("cup_handle", (x + 0.185, y + 0.045, z + 0.14), 0.018, 0.005, M["porcelain"], segments=20, sides=8)


LAMP_FLOOR = (-3.92, 1.66, 3.28)


def floor_lamp():
    x, y, z = LAMP_FLOOR
    lathe("floor_lamp_foot", (x, 0, z), [(0.0, 0.0), (0.18, 0.0), (0.17, 0.025), (0.06, 0.05), (0.025, 0.09), (0.0, 0.09)], M["brass"], segments=32)
    tube("floor_lamp_pole", [(x, 0.08, z), (x, 1.58, z)], 0.014, M["brass"], sides=12)
    for h in (0.5, 1.0):
        lathe("pole_knuckle", (x, h, z), [(0.0, -0.03), (0.026, 0.0), (0.0, 0.03)], M["brass"], segments=16)
    lathe("floor_shade", (x, 1.50, z), [(0.25, 0.0), (0.22, 0.09), (0.17, 0.21), (0.12, 0.30)], M["lamp_shade"], segments=48)
    torus("floor_shade_trim", (x, 1.50, z), 0.25, 0.008, M["brass"], segments=48, sides=6, rot=(PI / 2, 0, 0))
    torus("floor_shade_trim2", (x, 1.80, z), 0.12, 0.007, M["brass"], segments=48, sides=6, rot=(PI / 2, 0, 0))


def door():
    x0, x1, top = -1.50, -0.36, 2.56
    cx = (x0 + x1) / 2
    z = Z1
    between("door_leaf", (x0 + 0.06, 0.0, z - 0.05), (x1 - 0.06, top - 0.08, z), M["wood_panel"], bevel=0.008)
    for x in (x0 + 0.02, x1 - 0.02):
        between("door_jamb", (x - 0.055, 0.0, z - 0.085), (x + 0.055, top, z), M["wood"], bevel=0.018)
    between("door_head", (x0 - 0.07, top - 0.09, z - 0.10), (x1 + 0.07, top + 0.05, z), M["wood"], bevel=0.022)
    between("door_head2", (x0 - 0.1, top + 0.05, z - 0.12), (x1 + 0.1, top + 0.09, z), M["wood"], bevel=0.014)
    for y0, y1 in ((0.18, 0.78), (0.90, 1.34)):
        between("door_panel", (x0 + 0.2, y0, z - 0.068), (x1 - 0.2, y1, z - 0.048), M["wood"], bevel=0.012)
        between("door_panel_in", (x0 + 0.27, y0 + 0.07, z - 0.078), (x1 - 0.27, y1 - 0.07, z - 0.062), M["wood_panel"], bevel=0.01)
    between("kick", (x0 + 0.09, 0.015, z - 0.058), (x1 - 0.09, 0.13, z - 0.046), M["brass"], bevel=0.004)
    torus("door_port_rim", (cx, 1.80, z - 0.062), 0.19, 0.034, M["brass"], segments=56, sides=12)
    disc("door_port_glass", (cx, 1.80, z - 0.056), 0.175, M["corridor"], rot=(0, PI, 0), group="glow_corridor")
    for i in range(8):
        a = i / 8 * math.tau
        cylinder("door_bolt", (cx + 0.19 * math.cos(a), 1.80 + 0.19 * math.sin(a), z - 0.1), 0.014, 0.014, M["brass"], segments=6, rot=(PI / 2, 0, 0))
    lathe("door_knob", (x1 - 0.17, 1.10, z - 0.05), [(0.0, 0.0), (0.045, 0.0), (0.04, 0.012), (0.018, 0.025), (0.016, 0.05), (0.038, 0.065), (0.036, 0.09), (0.0, 0.10)], M["brass"], segments=24, rot=(-PI / 2, 0, 0))
    box("number_plate", (cx, 2.25, z - 0.058), (0.34, 0.18, 0.012), M["brass"], bevel=0.005)
    quad("plaque_door", (cx + 0.155, 2.175, z - 0.066), (cx - 0.155, 2.175, z - 0.066), (cx - 0.155, 2.325, z - 0.066), (cx + 0.155, 2.325, z - 0.066), M["plaque_door"], group="art_plaque_door")


def board(name, cx, cy, w, h, mat, frame="wood"):
    """A framed board on the south wall, facing -z."""
    z = Z1
    painting((cx, cy, z - 0.004), w, h, mat, (0, -1), frame_mat=frame, depth=0.045, border=0.055)


def south_wall():
    board("slate", 0.24, 1.66, 0.62, 0.46, "slate")
    box("chalk_ledge", (0.24, 1.36, Z1 - 0.06), (0.6, 0.025, 0.07), M["wood"], bevel=0.006)
    cylinder("chalk", (0.14, 1.382, Z1 - 0.065), 0.008, 0.07, M["ivory"], rot=(0, 0, PI / 2), segments=8)
    board("tidecal", 1.98, 1.82, 1.36, 1.02, "tidecal", frame="brass")
    painting((-2.55, 2.12, Z1 - 0.004), 0.92, 0.66, "chart", (0, -1), border=0.06)
    painting((3.62, 1.95, Z1 - 0.004), 0.40, 0.52, "photo", (0, -1), border=0.05)
    # a diving helmet on a stool
    hx, hz = 3.45, 3.22
    for i in range(3):
        a = i / 3 * math.tau
        tube("stool_leg", [(hx + 0.18 * math.cos(a), 0.0, hz + 0.18 * math.sin(a)), (hx + 0.08 * math.cos(a), 0.62, hz + 0.08 * math.sin(a))], 0.022, M["wood"], sides=10)
    lathe("stool_top", (hx, 0.62, hz), [(0.0, 0.0), (0.20, 0.0), (0.21, 0.035), (0.0, 0.04)], M["wood"], segments=32)
    lathe("helmet_collar", (hx, 0.66, hz), [(0.0, 0.0), (0.22, 0.0), (0.215, 0.025), (0.15, 0.09), (0.125, 0.12), (0.0, 0.12)], M["copper"], segments=40)
    lathe("helmet_dome", (hx, 0.90, hz), [(0.0, -0.15)] + [(0.165 * math.cos(a), 0.165 * math.sin(a)) for a in [(-0.34 + i / 14 * 0.84) * PI for i in range(0, 14)]] + [(0.0, 0.165)], M["copper"], segments=40)
    for yaw, r in ((PI, 0.075), (PI / 2 + 0.25, 0.05), (-PI / 2 - 0.25, 0.05)):
        d = Vector((math.sin(yaw), 0, math.cos(yaw)))
        p = Vector((hx, 0.91, hz)) + d * 0.16
        torus("helmet_port", p, r, 0.016, M["brass"], segments=32, sides=8, rot=(0, yaw, 0))
        disc("helmet_glass", p - d * 0.004, r, M["black"], rot=(0, yaw, 0))
    for i in range(10):
        a = i / 10 * math.tau
        cylinder("helmet_bolt", (hx + 0.20 * math.cos(a), 0.69, hz + 0.20 * math.sin(a)), 0.014, 0.022, M["brass"], segments=8)
    # umbrella stand with a brass telescope by the door
    lathe("stand_pot", (-0.06, 0, 3.52), [(0.0, 0.0), (0.11, 0.0), (0.13, 0.48), (0.11, 0.48), (0.0, 0.05)], M["bronze"], segments=28)
    tube("umbrella", [(-0.06, 0.1, 3.52), (-0.02, 0.92, 3.56)], [0.03, 0.012], M["velvet_green"], sides=10)
    tube("umbrella_handle", [(-0.02, 0.92, 3.56), (-0.015, 1.0, 3.57), (-0.06, 1.03, 3.56), (-0.10, 0.99, 3.55)], 0.012, M["wood"], sides=8, smooth_path=6)


# ---------------------------------------------------------------------------
# Jellyfish chandelier, sconces, rug
# ---------------------------------------------------------------------------

CHANDELIER = (0.0, -0.35)
JELLIES = []


def jellyfish(center, radius, seed):
    cx, cy, cz = center
    bell = []
    for i in range(11):
        t = i / 10
        a = t * PI / 2
        bell.append((radius * math.cos(a) * (1.0 if i else 0.93), radius * 0.86 * math.sin(a)))
    bell[0] = (radius * 0.93, -0.02)
    bell[1] = (radius * 1.02, radius * 0.1)
    bell[-1] = (0.0, radius * 0.86)

    lathe("jelly_bell", center, bell, M["lamp_glass"], segments=40, group="chandelier")
    rim = [(cx + radius * 0.94 * (1 + 0.04 * math.cos(16 * a)) * math.cos(a), cy - 0.018 - 0.012 * abs(math.sin(8 * a)), cz + radius * 0.94 * (1 + 0.04 * math.cos(16 * a)) * math.sin(a)) for a in [i / 96 * math.tau for i in range(97)]]
    tube("jelly_rim", rim, 0.008, M["brass"], sides=6, caps=False, group="chandelier")
    for k in range(8):
        a = k / 8 * math.tau + seed
        length = random.uniform(0.26, 0.46)
        pts = []
        for i in range(9):
            t = i / 8
            sway = math.sin(t * 7 + k + seed) * 0.026 * t
            r = radius * (0.72 - 0.25 * t) + sway
            pts.append((cx + r * math.cos(a), cy - 0.02 - t * length, cz + r * math.sin(a)))
        tube("tentacle", pts, [0.0045 * (1 - 0.6 * i / 8) for i in range(9)], M["brass"], sides=5, group="chandelier")
        lathe("bead", pts[-1], [(0.0, -0.016), (0.011, 0.0), (0.0, 0.014)], M["lamp_glass"], segments=10, group="chandelier")
    tube("oral_arm", [(cx + 0.02 * math.sin(i * 1.7 + seed), cy - i * 0.055, cz + 0.02 * math.cos(i * 1.3 + seed)) for i in range(7)], [0.02, 0.022, 0.016, 0.018, 0.012, 0.01, 0.004], M["lamp_glass"], sides=8, group="chandelier")


def chandelier():
    cx, cz = CHANDELIER
    ring_y = 3.52
    lathe("ceiling_rose", (cx, H - 0.10, cz), [(0.0, 0.0), (0.05, 0.0), (0.19, 0.06), (0.21, 0.10), (0.0, 0.10)], M["brass"], segments=40, group="chandelier")
    for i in range(10):
        torus("link", (cx, H - 0.13 - i * 0.055, cz), 0.034, 0.008, M["brass"], segments=16, sides=6, rot=(0, (i % 2) * PI / 2, 0), group="chandelier")
    torus("chand_ring", (cx, ring_y, cz), 0.56, 0.026, M["brass"], segments=80, sides=12, rot=(PI / 2, 0, 0), group="chandelier")
    torus("chand_ring_in", (cx, ring_y + 0.015, cz), 0.30, 0.012, M["brass"], segments=56, sides=8, rot=(PI / 2, 0, 0), group="chandelier")
    hub = Vector((cx, H - 0.66, cz))
    for i in range(3):
        a = i / 3 * math.tau + PI / 2
        end = Vector((cx + 0.56 * math.cos(a), ring_y, cz + 0.56 * math.sin(a)))
        mid = hub.lerp(end, 0.5) + Vector((0, -0.09, 0))
        tube("spoke", [hub, mid, end], 0.012, M["brass"], sides=8, smooth_path=8, group="chandelier")
    lathe("hub", hub, [(0.0, -0.06), (0.035, -0.03), (0.05, 0.0), (0.02, 0.05), (0.0, 0.06)], M["brass"], segments=24, group="chandelier")
    spots = [(PI / 2, 3.06, 0.17), (PI / 2 + math.tau / 3, 2.92, 0.15), (PI / 2 + 2 * math.tau / 3, 3.14, 0.14)]
    for i, (a, y, r) in enumerate(spots):
        px, pz = cx + 0.56 * math.cos(a), cz + 0.56 * math.sin(a)
        tube("drop", [(px, ring_y, pz), (px, y + r * 0.86, pz)], 0.005, M["brass"], sides=6, group="chandelier")
        lathe("crown_cap", (px, y + r * 0.84, pz), [(0.04, 0.0), (0.03, 0.025), (0.008, 0.045), (0.0, 0.048)], M["brass"], segments=16, group="chandelier")
        jellyfish((px, y, pz), r, i * 2.1)
        JELLIES.append((px, y, pz, r))
    tube("drop_mid", [(cx, H - 0.72, cz), (cx, 3.02 + 0.2, cz)], 0.006, M["brass"], sides=6, group="chandelier")
    lathe("crown_cap_mid", (cx, 3.02 + 0.19, cz), [(0.05, 0.0), (0.035, 0.03), (0.01, 0.055), (0.0, 0.058)], M["brass"], segments=16, group="chandelier")
    jellyfish((cx, 3.02, cz), 0.23, 5.0)
    JELLIES.append((cx, 3.02, cz, 0.23))


SCONCES = [(-3.82, 2.32, Z0), (3.82, 2.32, Z0)]


def sconces():
    for x, y, z in SCONCES:
        lathe("sconce_back", (x, y - 0.08, z), [(0.0, 0.0), (0.08, 0.0), (0.075, 0.02), (0.03, 0.035), (0.0, 0.036)], M["brass"], segments=32, rot=(PI / 2, 0, 0))
        tube("sconce_arm", [(x, y - 0.09, z + 0.03), (x, y - 0.13, z + 0.12), (x, y - 0.04, z + 0.17)], 0.011, M["brass"], sides=8, smooth_path=8)

        def shell_shade(u, v, x=x, y=y, z=z):
            a = -1.15 + u * 2.3
            r = v * 0.20 * (1 + 0.05 * abs(math.sin(u * PI * 9)))
            ridge = 0.016 * abs(math.sin(u * PI * 9)) * v
            return (x + r * math.sin(a), y - 0.035 + r * math.cos(a), z + 0.175 + 0.09 * v * v + ridge)

        surface("sconce_shell", shell_shade, 54, 10, M["lamp_shade"], sharp=50)
        rim = [shell_shade(i / 54, 1.0) for i in range(55)]
        tube("sconce_rim", rim, 0.007, M["brass"], sides=6)
        lathe("sconce_bulb", (x, y - 0.015, z + 0.15), [(0.0, -0.03), (0.026, -0.015), (0.03, 0.01), (0.015, 0.035), (0.0, 0.04)], M["lamp_glass"], segments=16)
        lathe("sconce_cup", (x, y - 0.06, z + 0.165), [(0.0, 0.0), (0.04, 0.0), (0.045, 0.03), (0.0, 0.03)], M["brass"], segments=20)


def rug():
    x0, x1, z0, z1 = -1.62, 1.62, -2.05, 0.95
    nx, nz = 48, 44

    def f(u, v):
        x = x0 + u * (x1 - x0)
        z = z1 - v * (z1 - z0)
        edge = min(u, 1 - u, v, 1 - v)
        y = 0.004 + 0.008 * min(1.0, edge * 30) + 0.0015 * noise.noise(Vector((x * 2.4, z * 2.4, 0)))
        return (x, y, z)

    verts = [f(i / nx, j / nz) for j in range(nz + 1) for i in range(nx + 1)]
    faces, uvs = [], []
    cols = nx + 1
    for j in range(nz):
        for i in range(nx):
            face = [j * cols + i, j * cols + i + 1, (j + 1) * cols + i + 1, (j + 1) * cols + i]
            faces.append(face)
            uvs.append([((idx % cols) / nx, (idx // cols) / nz) for idx in face])
    mesh_object("rug", verts, faces, M["rug"], uvs=uvs, sharp=60)
    for side, x in ((-1, x0), (1, x1)):
        n = 80
        for i in range(n):
            z = z0 + 0.02 + (z1 - z0 - 0.04) * i / (n - 1)
            tip = (x + side * random.uniform(0.06, 0.085), 0.003, z + random.uniform(-0.012, 0.012))
            tube("fringe", [(x - side * 0.004, 0.008, z), tip], 0.0038, M["rope"], sides=4, caps=False)


# ---------------------------------------------------------------------------
# Lights
# ---------------------------------------------------------------------------

LIGHTS = {"lamps": [], "window": []}

# (x, y, z, wall normal x, wall normal z, width)
PICTURE_LAMPS = [
    (X0, 3.10, 0.5, 1, 0, 1.0),
    (1.98, 2.52, Z1, 0, -1, 1.0),
    (-2.55, 2.64, Z1, 0, -1, 0.7),
]


def picture_lamps():
    for x, y, z, nx, nz, width in PICTURE_LAMPS:
        right = Vector((nz, 0, -nx))
        n = Vector((nx, 0, nz))
        p = Vector((x, y, z))
        a = p + n * 0.17 - right * width * 0.28
        b = p + n * 0.17 + right * width * 0.28
        tube("picture_lamp_shade", [a, b], 0.032, M["brass"], sides=14)
        tube("picture_lamp_glow", [a + Vector((0, -0.026, 0)), b + Vector((0, -0.026, 0))], 0.012, M["lamp_glass"], sides=8)
        for s in (-1, 1):
            foot = p + right * width * 0.18 * s + Vector((0, -0.06, 0))
            tube("picture_lamp_arm", [foot, foot + n * 0.09 + Vector((0, 0.07, 0)), p + n * 0.165 + right * width * 0.18 * s], 0.008, M["brass"], sides=8, smooth_path=6)

WARM = (1.0, 0.60, 0.30)
COOL = (0.22, 0.55, 0.92)


def point_light(group, pos, power, color, radius=0.06):
    data = bpy.data.lights.new("p", "POINT")
    data.energy = power
    data.color = color
    data.shadow_soft_size = radius
    obj = bpy.data.objects.new("light", data)
    obj.location = kit.to_blender(pos)
    bpy.context.scene.collection.objects.link(obj)
    obj["lightgroup"] = group
    LIGHTS[group].append(obj)
    return obj


def area_light(group, pos, direction, size, power, color, shape="DISK", spread=None):
    data = bpy.data.lights.new("a", "AREA")
    data.energy = power
    data.color = color
    data.shape = shape
    data.size = size
    if spread is not None:
        data.spread = spread
    obj = bpy.data.objects.new("light", data)
    obj.location = kit.to_blender(pos)
    obj.rotation_euler = kit.to_blender(direction).normalized().to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)
    obj["lightgroup"] = group
    LIGHTS[group].append(obj)
    return obj


def lights():
    for i, (x, y, z, r) in enumerate(JELLIES):
        power = 46 if r > 0.2 else 24
        point_light("lamps", (x, y + 0.02, z), power, WARM, radius=r * 0.55)
    x, y, z = LAMP_BED
    point_light("lamps", (x, 1.02, z), 30, WARM, radius=0.05)
    x, y, z = LAMP_FLOOR
    point_light("lamps", (x, 1.64, z), 38, WARM, radius=0.06)
    x, y, z = DESK_LAMP
    area_light("lamps", (x - 0.07, y - 0.03, z), (-0.15, -1, 0), 0.14, 14, (1.0, 0.70, 0.40))
    for x, y, z in SCONCES:
        point_light("lamps", (x, y + 0.03, z + 0.13), 13, WARM, radius=0.03)
    point_light("lamps", (4.0, 1.66, 2.05), 2.2, WARM, radius=0.03)  # ship's lantern on the shelf

    # picture lamps over the three framed things that matter
    for x, y, z, nx, nz, width in PICTURE_LAMPS:
        p = (x + nx * 0.17, y - 0.02, z + nz * 0.17)
        area_light("lamps", p, (-nx * 0.55, -1, -nz * 0.55), width * 0.5, 7 * width, (1.0, 0.68, 0.38))
    # a little warm air under the ceiling so the far corners never go black
    area_light("lamps", (0, H - 0.45, 1.2), (0, -1, 0), 3.0, 14, (1.0, 0.72, 0.48))
    # the one thing in the room with a spotlight of its own, and a softer one by the switch
    area_light("lamps", (2.62, 2.75, -2.25), (0.36, -1.72, -0.53), 0.22, 9, (1.0, 0.66, 0.36), spread=math.radians(70))
    area_light("lamps", (-2.72, 2.45, -3.0), (-0.3, -1.03, -0.63), 0.18, 4, (1.0, 0.66, 0.36), spread=math.radians(80))

    # the sea: through the great window, and from above through the skylight
    area_light("window", (0, CY + 0.15, GLASS_Z - 0.75), (0, -0.10, 1), PR * 2.3, 250, COOL)
    area_light("window", (SKY[0], H + 0.30, SKY[1]), (0, -1, 0), SKY_R * 1.7, 22, (0.30, 0.62, 0.95))


def lamp_emitters_dont_block_light():
    names = ("jelly_bell", "bead", "oral_arm", "sconce_bulb", "lantern_glass", "picture_lamp_glow", "glass_window", "glass_skylight", "button_dome", "tumbler")
    for obj in kit.registry:
        if obj.name.startswith(names):
            obj.visible_shadow = False


# ---------------------------------------------------------------------------
# Assembly
# ---------------------------------------------------------------------------

def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials()
    shell()
    porthole()
    window_seat()
    curtains()
    button_pedestal()
    light_switch()
    instruments()
    bed()
    bedside()
    painting((X0 + 0.0, 2.42, 0.5), 1.42, 0.92, "paint_hill", (1, 0), border=0.085)
    desk()
    chair()
    gramophone()
    bookshelf()
    armchair()
    tea_table()
    floor_lamp()
    door()
    south_wall()
    chandelier()
    sconces()
    picture_lamps()
    rug()
    lights()
    lamp_emitters_dont_block_light()


if __name__ == "__main__":
    import render

    command = sys.argv[1] if len(sys.argv) > 1 else "preview"
    build()
    if command == "preview":
        render.previews(sys.argv[2:])
    elif command == "bake":
        import bake

        bake.run(LIGHTS)
