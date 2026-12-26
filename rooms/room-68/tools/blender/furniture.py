"""Everything that stands still in the room."""
import hashlib
import inspect
import json
import math
import random
import tempfile
from pathlib import Path

import bpy
from mathutils import Vector

from architecture import DOOR_X, HALF_D, HALF_W, HEIGHT
from kit import (TAU, add_box_uv, apply_modifiers, box, circle, grid, join, lathe, link, material, moulding, noise, place,
                 plate, prism, rect, tube)


def signed(value, power):
    return math.copysign(abs(value) ** power, value)


def pillow(name, loc, rot, size, mat):
    """A plump cushion with pinched corners."""
    w, d, h = size
    n = noise(sum(map(ord, name)))

    def fn(u, v):
        a, b = u * TAU, (v - 0.5) * math.pi
        x, y = signed(math.cos(a), 0.45) * signed(math.cos(b), 0.55), signed(math.sin(a), 0.45) * signed(math.cos(b), 0.55)
        edge = max(abs(x), abs(y))
        z = signed(math.sin(b), 0.9) * (1 - 0.55 * edge ** 5)
        crease = 1 + 0.10 * n(x * 2.2, y * 2.2)
        return (x * w / 2 * (1 - 0.05 * (1 - abs(y))), y * d / 2 * (1 - 0.05 * (1 - abs(x))), z * h / 2 * crease)

    return place(grid(name, 44, 18, fn, mat, "furn", close_u=True, smooth=180), loc, rot)


def settle_sheet():
    """Drapes a real sheet of cloth over the mattress and lets it settle."""
    scene = bpy.context.scene
    core = box("bed_core", (-0.985, -4.33, 0.30), (0.985, -2.20, 0.645), "linen", "hidden", 0.07, 4)
    core.modifiers.new("solid", "COLLISION")
    core.collision.thickness_outer = 0.012
    core.collision.cloth_friction = 12
    n = noise(12)
    sheet = grid("duvet", 116, 96, lambda u, v: (-1.36 + 2.72 * u, -3.72 + 1.90 * v, 0.70 + 0.02 * n(u * 9, v * 9)), "linen", "furn", smooth=180)
    cloth = sheet.modifiers.new("cloth", "CLOTH")
    s = cloth.settings
    s.quality = 7
    s.mass = 0.35
    s.tension_stiffness = s.compression_stiffness = 12
    s.shear_stiffness = 6
    s.bending_stiffness = 1.2
    s.air_damping = 2.5
    cloth.collision_settings.distance_min = 0.012
    cloth.collision_settings.use_self_collision = True
    cloth.collision_settings.self_distance_min = 0.010
    cloth.point_cache.frame_end = 60
    scene.frame_start, scene.frame_end = 1, 60
    for frame in range(1, 61):
        scene.frame_set(frame)
    return apply_modifiers(sheet)


def duvet():
    # The cloth takes longer than the rest of the room together, so keep it.
    recipe = hashlib.sha1(inspect.getsource(settle_sheet).encode()).hexdigest()[:12]
    kept = Path(tempfile.gettempdir()) / f"room68-duvet-{recipe}.json"
    if kept.exists():
        shape = json.loads(kept.read_text())
        mesh = bpy.data.meshes.new("duvet")
        mesh.from_pydata(shape["points"], [], shape["faces"])
        mesh.materials.append(material("linen"))
        sheet = link(bpy.data.objects.new("duvet", mesh), "furn")
    else:
        sheet = settle_sheet()
        kept.write_text(json.dumps({
            "points": [list(v.co) for v in sheet.data.vertices],
            "faces": [list(p.vertices) for p in sheet.data.polygons],
        }))
    thick = sheet.modifiers.new("thick", "SOLIDIFY")
    thick.thickness = 0.035
    thick.offset = 1
    round_ = sheet.modifiers.new("round", "SMOOTH")
    round_.iterations = 4
    apply_modifiers(sheet)
    add_box_uv(sheet)
    for polygon in sheet.data.polygons:
        polygon.use_smooth = True


def bed():
    y0, y1 = -4.36, -2.16
    box("bed_base", (-1.0, y0, 0.12), (1.0, y1, 0.36), "walnut", "furn", 0.03, 3)
    box("bed_plinth", (-0.88, y0 + 0.05, 0.0), (0.88, y1 - 0.12, 0.13), "bakelite", "furn", 0.01)
    box("bed_line", (-1.006, y0, 0.325), (1.006, y1 - 0.006 + 0.012, 0.345), "brass", "furn", 0.004)
    box("mattress", (-0.97, y0 + 0.02, 0.36), (0.97, y1 - 0.03, 0.635), "linen", "furn", 0.06, 4)

    # Headboard: a velvet fan, eleven padded rays like the numbers left on a clock.
    rays, cz = 11, 0.40
    def pad(u, v):
        a = math.pi * u
        r = 0.16 + v * 1.30
        s = u * rays
        groove = abs(math.sin(math.pi * s)) ** 0.42
        shell = 1 - 0.045 * (1 - abs(math.sin(math.pi * s)) ** 0.6) * v
        rim = min(1, (1 - v) / 0.05) ** 0.5
        depth = 0.03 + 0.105 * groove * (0.35 + 0.65 * v) * rim
        return (-math.cos(a) * r * shell * 1.06, -4.47 + depth, cz + math.sin(a) * r * shell)
    grid("headboard", rays * 14, 26, pad, "velvet", "furn", smooth=70)
    edge = [(-math.cos(math.pi * i / 176) * 1.06 * 1.475 * (1 - 0.040 * (1 - abs(math.sin(math.pi * i / 16)) ** 0.6)), -4.455,
             cz + math.sin(math.pi * i / 176) * 1.475 * (1 - 0.040 * (1 - abs(math.sin(math.pi * i / 16)) ** 0.6))) for i in range(177)]
    tube("headboard_rim", edge, 0.020, "brass", "furn", 8)
    lathe("headboard_hub", [(0, 0.09), (0.13, 0.075), (0.17, 0.04), (0.175, 0)], "brass", "furn", loc=(0, -4.45, cz), rot=(-math.pi / 2, 0, 0), seg=40)

    duvet()
    lean = math.radians(-52)
    pillow("pillow_a", (-0.47, -4.10, 0.86), (-lean, 0, 0.03), (0.86, 0.56, 0.24), "linen")
    pillow("pillow_b", (0.47, -4.10, 0.86), (-lean, 0, -0.04), (0.86, 0.56, 0.24), "linen")
    pillow("pillow_c", (-0.44, -3.92, 0.80), (-lean * 0.75, 0, -0.05), (0.72, 0.50, 0.20), "linen")
    pillow("pillow_d", (0.45, -3.93, 0.80), (-lean * 0.75, 0, 0.06), (0.72, 0.50, 0.20), "linen")
    pillow("cushion", (0.02, -3.74, 0.79), (math.radians(48), 0, 0.10), (0.44, 0.40, 0.16), "wine")

    for side in (-1, 1):
        x = side * 1.50
        lathe("stand", [(0, 0), (0.25, 0), (0.25, 0.04), (0.235, 0.05), (0.235, 0.50), (0.25, 0.52), (0.25, 0.54), (0, 0.54)], "walnut", "furn",
              loc=(x, -4.16, 0), seg=96, smooth=30, ripple=lambda a, h: 1 - (0.022 * abs(math.cos(a * 14)) if 0.045 < h < 0.51 else 0))
        lathe("stand_top", [(0, 0.54), (0.265, 0.54), (0.275, 0.55), (0.275, 0.565), (0.265, 0.575), (0, 0.575)], "nero", "furn", loc=(x, -4.16, 0), seg=64)
        lathe("stand_ring", [(0.247, 0.045), (0.257, 0.05), (0.257, 0.06), (0.24, 0.065)], "brass", "furn", loc=(x, -4.16, 0), seg=64)
        # Mushroom lamp.
        lathe("lamp_foot", [(0, 0.575), (0.085, 0.575), (0.09, 0.583), (0.08, 0.595), (0.025, 0.605), (0.014, 0.63), (0.014, 0.86), (0.03, 0.87), (0, 0.88)], "brass", "furn", loc=(x, -4.16, 0), seg=40)
        lathe("lamp_shade", [(0.175, 0.80), (0.178, 0.808), (0.165, 0.87), (0.125, 0.93), (0.06, 0.965), (0, 0.972)], "glow.lamp", "furn", loc=(x, -4.16, 0), seg=48, smooth=80)
        lathe("lamp_finial", [(0.0, 0.965), (0.02, 0.972), (0.008, 0.985), (0.014, 1.0), (0, 1.012)], "brass", "furn", loc=(x, -4.16, 0), seg=16)
    # On the left stand: a glass of water and a folded party hat. On the right: a watch.
    lathe("watch", [(0, 0), (0.026, 0), (0.028, 0.004), (0.026, 0.009), (0, 0.010)], "brass", "furn", loc=(1.36, -4.02, 0.575), seg=28)
    chain = [(1.36 - 0.03 - 0.012 * i, -4.02 + 0.03 * math.sin(i * 0.9), 0.578) for i in range(12)]
    tube("watch_chain", chain, 0.0025, "brass", "furn", 6)


def rug():
    lathe("rug", [(0, 0.016), (2.10, 0.016), (2.125, 0.012), (2.13, 0)], "rug", "furn", loc=(0, 0.65, 0), seg=128)


def fireplace():
    """Left wall. The chimney breast, a stepped surround, a sunburst mirror."""
    x0, x1, half = -HALF_W, -4.58, 1.2
    ow, oh = 0.50, 0.82  # half width and height of the opening
    for s in (-1, 1):
        lo, hi = sorted((s * ow, s * half))
        box("breast", (x0, lo, 0), (x1, hi, HEIGHT), "wallpaper", "arch", 0)
    box("breast_top", (x0, -ow, oh), (x1, ow, HEIGHT), "wallpaper", "arch", 0)
    box("firebox_back", (x0 + 0.02, -ow, 0), (x0 + 0.04, ow, oh), "soot", "furn", 0)
    for s in (-1, 1):
        prism("firebox_side", [(x1, s * ow, 0), (x0 + 0.03, s * (ow - 0.14), 0), (x0 + 0.03, s * (ow - 0.14), oh), (x1, s * ow, oh)], (0, s * -0.005, 0), "soot", "furn")
    box("firebox_floor", (x0, -ow, 0), (x1 + 0.02, ow, 0.03), "soot", "furn", 0)
    box("firebox_roof", (x0, -ow, oh - 0.02), (x1, ow, oh), "soot", "furn", 0)
    # Stepped marble, three layers deep.
    for i, (w, h, t) in enumerate(((1.12, 1.22, 0.07), (0.96, 1.08, 0.12), (0.80, 0.95, 0.17))):
        for s in (-1, 1):
            lo, hi = sorted((s * ow, s * w))
            box("surround", (x1, lo, 0), (x1 + t, hi, h), "nero", "furn", 0.006)
        box("surround_top", (x1, -ow, oh), (x1 + t, ow, h), "nero", "furn", 0.006)
        line = [(x1 + t + 0.001, -w + 0.02, 0), (x1 + t + 0.001, -w + 0.02, h - 0.02), (x1 + t + 0.001, w - 0.02, h - 0.02), (x1 + t + 0.001, w - 0.02, 0)]
        if i < 2:
            moulding("surround_line", line, [(0, 0), (0, 0.004), (0.010, 0.004), (0.010, 0)], (1, 0, 0), "brass", "furn", closed=False)
    box("mantel", (x1 - 0.01, -1.24, 1.22), (x1 + 0.30, 1.24, 1.275), "nero", "furn", 0.012)
    box("mantel_line", (x1 - 0.01, -1.20, 1.205), (x1 + 0.27, 1.20, 1.222), "brass", "furn", 0.003)
    box("hearth", (x1 + 0.0, -1.15, 0.0), (x1 + 0.62, 1.15, 0.03), "nero", "furn", 0.008)
    # Grate, logs.
    for s in (-1, 1):
        tube("grate", [(x1 - 0.30, s * 0.26, 0.09), (x1 - 0.02, s * 0.26, 0.09), (x1 - 0.0, s * 0.26, 0.24)], 0.010, "iron", "furn", 8)
        tube("grate_foot", [(x1 - 0.05, s * 0.26, 0.09), (x1 - 0.05, s * 0.26, 0.03)], 0.010, "iron", "furn", 8)
        lathe("firedog", [(0, 0.24), (0.022, 0.25), (0.028, 0.27), (0.018, 0.295), (0, 0.305)], "brass", "furn", loc=(x1, s * 0.26, 0), seg=16)
    rnd = random.Random(5)
    for i, (y, z, x, tilt, r) in enumerate(((0.0, 0.135, x1 - 0.21, 0.04, 0.045), (0.02, 0.135, x1 - 0.10, -0.06, 0.040), (-0.02, 0.21, x1 - 0.16, 0.10, 0.042), (0.05, 0.27, x1 - 0.14, -0.25, 0.032))):
        d = Vector((math.sin(tilt), math.cos(tilt), 0.12 * tilt))
        pts = [Vector((x, y, z)) + d * (0.60 * (k / 8 - 0.5)) for k in range(9)]
        tube("log", pts, [r * rnd.uniform(0.88, 1.12) for _ in pts], "bark", "furn", 9)
    # Sunburst mirror.
    mz, mx = 2.55, x1 + 0.01
    lathe("mirror", [(0, 0.035), (0.30, 0.030), (0.40, 0.022)], "mirror", "furn", loc=(mx, 0, mz), rot=(0, math.pi / 2, 0), seg=64)
    lathe("mirror_ring", [(0.385, 0), (0.385, 0.045), (0.40, 0.055), (0.425, 0.055), (0.435, 0.04), (0.45, 0.035), (0.455, 0)], "brass", "furn", loc=(mx, 0, mz), rot=(0, math.pi / 2, 0), seg=72)
    for i in range(48):
        a = TAU * i / 48
        r1 = (0.88, 0.62, 0.74, 0.62)[i % 4]
        w = 0.016 if i % 2 == 0 else 0.011
        d, s = Vector((0, math.cos(a), math.sin(a))), Vector((0, -math.sin(a), math.cos(a)))
        o = Vector((mx + 0.008, 0, mz))
        prism("mirror_ray", [o + d * 0.44 - s * w, o + d * r1 - s * 0.002, o + d * r1 + s * 0.002, o + d * 0.44 + s * w], (0.012, 0, 0), "brass", "furn")
    # Candles on the mantel.
    for y, tall in ((-0.98, 0.30), (-0.80, 0.20), (-0.88, 0.13), (0.98, 0.26), (0.82, 0.16)):
        lathe("candlestick", [(0, 0), (0.042, 0), (0.044, 0.008), (0.014, 0.022), (0.011, 0.05), (0.020, 0.062), (0.024, 0.07), (0, 0.07)], "brass", "furn", loc=(x1 + 0.15, y, 1.275), seg=24)
        lathe("candle", [(0.0, 0.07), (0.0115, 0.07), (0.0115, 0.07 + tall), (0.008, 0.075 + tall), (0, 0.070 + tall)], "wax", "furn", loc=(x1 + 0.15, y, 1.275), seg=14)
    # A framed photograph of the clock keeper.
    grid("screen_photo", 1, 1, lambda u, v: (x1 + 0.135 - 0.05 * v, 0.10 - 0.20 * (u - 0.5) + 0.12, 1.30 + 0.245 * v), "screen", "moving", uv="keep")
    f = [(x1 + 0.139, 0.34, 1.285), (x1 + 0.139, 0.10, 1.285), (x1 + 0.083, 0.10, 1.56), (x1 + 0.083, 0.34, 1.56)]
    nrm = Vector((0.275, 0, 0.056)).normalized()
    moulding("photo_frame", list(reversed(f)), [(0, 0), (0, 0.012), (0.012, 0.012), (0.020, 0.004)], nrm, "brass", "furn")


def tub_chair(loc, turn):
    """A low deco armchair with a channelled back."""
    parts = []
    parts.append(lathe("c1", [(0, 0.10), (0.40, 0.10), (0.415, 0.12), (0.415, 0.36), (0.39, 0.385), (0, 0.385)], "velvet", "furn", seg=64))
    parts.append(lathe("c2", [(0, 0.375), (0.325, 0.375), (0.355, 0.40), (0.36, 0.44), (0.335, 0.475), (0.20, 0.49), (0, 0.495)], "velvet", "furn", seg=56, smooth=80))
    open_ = math.radians(118)
    channels = 13

    def back(u, v):
        a = math.pi / 2 + open_ / 2 + u * (TAU - open_)
        side = math.cos(a - (3 * math.pi / 2))
        top = 0.60 + 0.20 * (0.5 + 0.5 * side) ** 1.2
        ends = min(1, min(u, 1 - u) * 26) ** 0.5
        bump = abs(math.sin(math.pi * u * channels)) ** 0.5
        t = v * TAU
        # A rounded slab: inside face, over the top, down the outside.
        cx, cz = math.cos(t), math.sin(t)
        thick = 0.062 * ends
        r = 0.425 + signed(cx, 0.6) * thick - (0.016 * (1 - bump) * -1 if cx < 0 else 0)
        z = 0.12 + (top - 0.12) * (0.5 + 0.5 * signed(cz, 0.35) * (0.96 + 0.04 * bump))
        return (math.cos(a) * r, math.sin(a) * r, z)

    parts.append(grid("c3", channels * 10, 22, back, "velvet", "furn", close_v=True, smooth=75))
    parts.append(lathe("c4", [(0.36, 0.05), (0.40, 0.05), (0.405, 0.06), (0.405, 0.095), (0.36, 0.10)], "brass", "furn", seg=64))
    parts.append(lathe("c5", [(0, 0), (0.33, 0), (0.33, 0.10), (0, 0.10)], "bakelite", "furn", seg=48))
    for p in parts:
        place(p, loc, (0, 0, turn))


def seating():
    tub_chair((-3.02, 1.42, 0), math.radians(118))
    tub_chair((-3.05, -1.35, 0), math.radians(62))
    # Side table: a glass has just gone over its edge.
    x, y = -3.18, 0.62
    lathe("side_top", [(0, 0.53), (0.235, 0.53), (0.245, 0.54), (0.245, 0.552), (0.235, 0.56), (0, 0.56)], "marble", "furn", loc=(x, y, 0), seg=56)
    lathe("side_leg", [(0, 0), (0.16, 0), (0.165, 0.012), (0.14, 0.022), (0.03, 0.035), (0.016, 0.06), (0.016, 0.47), (0.03, 0.50), (0.12, 0.53), (0, 0.53)], "brass", "furn", loc=(x, y, 0), seg=40)
    # Chaise by the right wall.
    cx0, cx1, y0, y1 = 4.02, 4.86, 0.55, 2.35
    box("chaise_seat", (cx0, y0, 0.20), (cx1, y1, 0.44), "wine", "furn", 0.075, 5)
    box("chaise_base", (cx0 + 0.05, y0 + 0.06, 0.12), (cx1 - 0.05, y1 - 0.06, 0.24), "walnut", "furn", 0.02)
    for x in (cx0 + 0.12, cx1 - 0.12):
        for y in (y0 + 0.14, y1 - 0.14):
            lathe("chaise_foot", [(0, 0), (0.016, 0), (0.024, 0.13), (0, 0.13)], "brass", "furn", loc=(x, y, 0), seg=14)

    def roll(u, v):
        # The scrolled end, in channels.
        t = v * TAU
        x = cx0 + 0.02 + (cx1 - cx0 - 0.04) * u
        bump = 1 - 0.05 * (1 - abs(math.sin(math.pi * u * 7)) ** 0.5)
        ends = min(1, min(u, 1 - u) * 18) ** 0.5
        ox, oz = math.cos(t) * 0.17 * bump * ends, math.sin(t) * 0.17 * bump * ends
        lean = 0.10 * max(0, -math.sin(t))
        return (x, y1 - 0.09 + ox - lean, 0.56 + oz - (0.14 if math.sin(t) < 0 else 0) * -math.sin(t))
    grid("chaise_roll", 70, 26, roll, "wine", "furn", close_v=True, smooth=75)
    pillow("chaise_pillow", (4.42, 1.92, 0.60), (math.radians(62), 0, 0.12), (0.52, 0.36, 0.15), "velvet")


def champagne_table():
    x, y = -2.30, 2.62
    lathe("table_top", [(0, 0.74), (0.47, 0.74), (0.485, 0.752), (0.485, 0.768), (0.47, 0.78), (0, 0.78)], "marble", "furn", loc=(x, y, 0), seg=80)
    lathe("table_leg", [(0, 0), (0.25, 0), (0.255, 0.015), (0.22, 0.03), (0.075, 0.06), (0.05, 0.10), (0.045, 0.40), (0.06, 0.55), (0.11, 0.66), (0.24, 0.735), (0, 0.74)], "brass", "furn", loc=(x, y, 0), seg=64,
          ripple=lambda a, h: 1 - (0.10 * abs(math.sin(a * 6)) if 0.07 < h < 0.70 else 0))


def desk():
    """Right wall: guest book, telephone, lamp, and the night board above."""
    x0, x1, y0, y1 = 4.22, 4.96, -2.55, -0.95
    box("desk_top", (x0, y0, 0.735), (x1, y1, 0.775), "walnut", "furn", 0.008)
    box("desk_leather", (x0 + 0.05, y0 + 0.42, 0.773), (x1 - 0.18, y1 - 0.42, 0.778), "wine", "furn", 0.002, 1)
    for a, b in ((y0 + 0.02, y0 + 0.40), (y1 - 0.40, y1 - 0.02)):
        box("desk_drawers", (x0 + 0.04, a, 0.08), (x1 - 0.02, b, 0.735), "walnut", "furn", 0.03, 4)
        box("desk_plinth", (x0 + 0.08, a + 0.04, 0.0), (x1 - 0.02, b - 0.04, 0.08), "bakelite", "furn", 0.004)
        for i in range(3):
            z = 0.12 + i * 0.20
            box("drawer", (x0 + 0.030, a + 0.025, z), (x0 + 0.05, b - 0.025, z + 0.185), "walnut", "furn", 0.006)
            tube("drawer_pull", [(x0 + 0.02, (a + b) / 2 - 0.05, z + 0.10), (x0 + 0.012, (a + b) / 2, z + 0.10), (x0 + 0.02, (a + b) / 2 + 0.05, z + 0.10)], 0.006, "brass", "furn", 8)
    box("desk_line", (x0 - 0.001, y0, 0.728), (x1, y1, 0.736), "brass", "furn", 0.002, 1)
    book()
    telephone((4.62, -2.32, 0.775), math.radians(100))
    bankers_lamp((4.78, -1.22, 0.775))
    # Night board: a walnut case with a glass front, drawn by the browser.
    by, bz, bw, bh, bx = -1.75, 2.12, 0.66, 0.48, HALF_W - 0.002
    corners = [(bx, by + bw, bz - bh), (bx, by - bw, bz - bh), (bx, by - bw, bz + bh), (bx, by + bw, bz + bh)]
    moulding("board_frame", corners, [(-0.07, 0), (-0.07, 0.05), (-0.055, 0.075), (-0.02, 0.075), (-0.008, 0.055), (0, 0.05), (0, 0.02)], (-1, 0, 0), "walnut", "furn")
    moulding("board_line", [(c[0] - 0.05, c[1], c[2]) for c in corners], [(-0.008, 0.003), (-0.004, 0.008), (0.006, 0.006), (0.008, 0)], (-1, 0, 0), "brass", "furn")
    grid("screen_board", 1, 1, lambda u, v: (bx - 0.022, by + bw - 2 * bw * u, bz - bh + 2 * bh * v), "screen", "moving", uv="keep")
    for s in (-1, 1):
        lathe("board_finial", [(0, 0), (0.02, 0), (0.024, 0.012), (0.012, 0.024), (0.02, 0.04), (0, 0.055)], "brass", "furn", loc=(bx - 0.035, by + s * (bw + 0.02), bz + bh + 0.07), seg=16)
    chair()


def book():
    """The guest book, open. Its pages are drawn by the browser."""
    cx, cy, z = 4.47, -1.75, 0.778
    box("book_cover", (cx - 0.185, cy - 0.27, z), (cx + 0.185, cy + 0.27, z + 0.008), "leather", "furn", 0.003)

    def leaf(s, lift):
        def fn(u, v):
            # u runs across the page towards the reader's right, v up the page.
            across = -0.255 + 0.51 * u
            t = abs(across) / 0.255
            bulge = 0.030 * math.sin(min(1, t * 1.15 + 0.02) * math.pi * 0.62) ** 0.8 * (1 - 0.45 * t)
            return (cx - 0.165 + 0.33 * v, cy - across * s, z + 0.010 + lift + bulge)
        return fn
    grid("book_pages", 40, 2, leaf(1, 0.0), "paper", "furn", smooth=80)
    grid("screen_book", 40, 2, leaf(1, 0.0015), "screen", "moving", smooth=80, uv="keep")
    for s in (-1, 1):
        edge = [(cx - 0.165 + 0.33 * v, cy + s * 0.254, z + 0.012) for v in (0, 1)]
        tube("book_edge", edge, 0.006, "paper", "furn", 6)
    # A pen, put down for just a second.
    pen = lathe("pen", [(0, 0), (0.001, 0.0), (0.004, 0.022), (0.0055, 0.03), (0.006, 0.09), (0.0065, 0.092), (0.0065, 0.10), (0.006, 0.102), (0.0055, 0.15), (0, 0.155)], "bakelite", "furn", seg=14)
    place(pen, (cx - 0.05, cy - 0.17, z + 0.048), (math.radians(90), 0, math.radians(24)))
    lathe("ink", [(0, 0), (0.034, 0), (0.036, 0.004), (0.034, 0.03), (0.018, 0.036), (0.018, 0.045), (0.023, 0.047), (0.023, 0.058), (0, 0.06)], "bakelite", "furn", loc=(cx + 0.25, cy + 0.26, z - 0.003), seg=24)


def telephone(loc, turn):
    parts = [
        lathe("t1", [(0, 0), (0.105, 0), (0.11, 0.01), (0.105, 0.025), (0.07, 0.055), (0.05, 0.10), (0.045, 0.12), (0, 0.125)], "bakelite", "furn", seg=40, ripple=lambda a, h: 1 + 0.14 * abs(math.cos(a)) * (1 - h / 0.125)),
        lathe("t2", [(0, 0), (0.044, 0), (0.046, 0.004), (0.042, 0.008), (0, 0.008)], "brass", "furn", loc=(0, -0.078, 0.062), rot=(math.radians(52), 0, 0), seg=32),
        tube("t3", [(-0.11, 0, 0.165), (-0.085, 0, 0.185), (0, 0, 0.195), (0.085, 0, 0.185), (0.11, 0, 0.165)], [0.014, 0.013, 0.011, 0.013, 0.014], "bakelite", "furn", 12),
    ]
    for s in (-1, 1):
        parts.append(lathe("t4", [(0, 0), (0.030, 0), (0.033, 0.006), (0.028, 0.026), (0.012, 0.035), (0, 0.035)], "bakelite", "furn", loc=(s * 0.112, -0.004, 0.137), seg=22))
        parts.append(tube("t5", [(s * 0.035, 0, 0.12), (s * 0.05, 0, 0.165), (s * 0.05, 0.02, 0.185)], 0.007, "brass", "furn", 8))
    cord = [(0.03 + 0.012 * math.cos(i * 0.9) + 0.14 * i / 90, 0.11 + 0.012 * math.sin(i * 0.9) + 0.03 * math.sin(i / 14), 0.012) for i in range(90)]
    parts.append(tube("t6", cord, 0.0035, "bakelite", "furn", 5))
    for p in parts:
        place(p, loc, (0, 0, turn - math.pi))


def bankers_lamp(loc):
    parts = [
        lathe("b1", [(0, 0), (0.085, 0), (0.09, 0.008), (0.08, 0.02), (0.02, 0.03), (0.012, 0.05), (0.012, 0.30), (0, 0.30)], "brass", "furn", seg=40),
        tube("b2", [(0, 0, 0.29), (-0.03, 0, 0.345), (-0.10, 0, 0.36)], 0.007, "brass", "furn", 8),
    ]

    def shade(u, v):
        a = math.radians(-8 + 196 * v)
        y = -0.15 + 0.30 * u
        r = 0.062
        return (-0.10 + math.cos(a) * r, y, 0.325 + math.sin(a) * r * 0.85)
    parts.append(grid("b3", 12, 18, shade, "glow.banker", "furn", smooth=80))
    for s in (-1, 1):
        parts.append(lathe("b4", [(0, 0), (0.012, 0), (0.014, 0.01), (0, 0.022)], "brass", "furn", loc=(-0.10, s * 0.15, 0.36), rot=(-s * math.pi / 2, 0, 0), seg=14))
    for p in parts:
        place(p, loc)


def chair():
    """Pushed back, as if someone meant to return at once."""
    parts = [
        lathe("ch1", [(0, 0.43), (0.205, 0.43), (0.215, 0.445), (0.205, 0.475), (0.12, 0.49), (0, 0.492)], "wine", "furn", seg=44, smooth=80),
        lathe("ch2", [(0, 0.40), (0.215, 0.40), (0.22, 0.41), (0.22, 0.435), (0, 0.435)], "walnut", "furn", seg=44),
    ]
    for a in (0.75, 2.4, 3.9, 5.5):
        parts.append(tube("ch3", [(math.cos(a) * 0.18, math.sin(a) * 0.18, 0.41), (math.cos(a) * 0.21, math.sin(a) * 0.21, 0.2), (math.cos(a) * 0.25, math.sin(a) * 0.25, 0)], [0.018, 0.015, 0.011], "walnut", "furn", 10))

    def back(u, v):
        a = math.radians(-62 + 124 * u)
        z = 0.52 + 0.36 * v + 0.05 * math.cos(a * 1.4) * v
        r = 0.215 + 0.05 * v
        return (-math.cos(a) * r, math.sin(a) * r, z)
    sheet = grid("ch4", 30, 10, back, "walnut", "furn", smooth=80)
    thick = sheet.modifiers.new("t", "SOLIDIFY")
    thick.thickness = 0.018
    apply_modifiers(sheet)
    add_box_uv(sheet)
    parts.append(sheet)
    for a in (-0.8, 0.8):
        parts.append(tube("ch5", [(-math.cos(a) * 0.20, math.sin(a) * 0.20, 0.42), (-math.cos(a) * 0.228, math.sin(a) * 0.228, 0.62)], 0.013, "walnut", "furn", 8))
    for p in parts:
        place(p, (3.72, -1.62, 0), (0, 0, math.radians(20)))


def gramophone():
    """Right of the bed, with its record still going round, or about to."""
    x0, x1, y0, y1 = 2.62, 3.92, -4.46, -4.02
    box("console_top", (x0, y0, 0.80), (x1, y1, 0.835), "nero", "furn", 0.008)
    box("console_body", (x0 + 0.04, y0 + 0.01, 0.16), (x1 - 0.04, y1 - 0.03, 0.80), "walnut", "furn", 0.05, 4)
    for i in range(3):
        a = x0 + 0.06 + i * (x1 - x0 - 0.12) / 3
        b = a + (x1 - x0 - 0.12) / 3
        corners = [(b - 0.02, y1 - 0.03, 0.22), (a + 0.02, y1 - 0.03, 0.22), (a + 0.02, y1 - 0.03, 0.74), (b - 0.02, y1 - 0.03, 0.74)]
        moulding("console_panel", corners, [(0, 0), (0, 0.008), (0.014, 0.010), (0.024, 0)], (0, 1, 0), "brass", "furn")
    for x in (x0 + 0.12, x1 - 0.12):
        for y in (y0 + 0.08, y1 - 0.10):
            lathe("console_foot", [(0, 0), (0.018, 0), (0.030, 0.16), (0, 0.16)], "brass", "furn", loc=(x, y, 0), seg=16)
    gx, gy, gz = 3.38, -4.22, 0.835
    box("gram_box", (gx - 0.20, gy - 0.18, gz), (gx + 0.20, gy + 0.18, gz + 0.13), "walnut", "furn", 0.012, 3)
    box("gram_foot", (gx - 0.215, gy - 0.195, gz), (gx + 0.215, gy + 0.195, gz + 0.022), "walnut", "furn", 0.006)
    lathe("gram_plate", [(0, 0.130), (0.15, 0.130), (0.152, 0.136), (0, 0.136)], "brass", "furn", loc=(gx, gy, gz), seg=56)
    lathe("record", [(0, 0), (0.148, 0), (0.149, 0.002), (0.148, 0.004), (0, 0.004)], "bakelite.record", "moving", seg=72)
    tube("gram_crank", [(gx + 0.20, gy + 0.05, gz + 0.07), (gx + 0.25, gy + 0.05, gz + 0.07), (gx + 0.255, gy + 0.05, gz + 0.0), (gx + 0.30, gy + 0.05, gz + 0.0)], 0.006, "brass", "furn", 8)
    # The horn: a morning glory of brass.
    path = [(gx - 0.02, gy - 0.17, gz + 0.10), (gx - 0.02, gy - 0.20, gz + 0.22), (gx - 0.03, gy - 0.15, gz + 0.33), (gx - 0.05, gy - 0.04, gz + 0.37)]
    tube("horn_neck", path, [0.016, 0.019, 0.024, 0.032], "brass", "furn", 16)
    petals = 9

    def horn(u, v):
        a = TAU * u
        flare = 0.030 + 0.20 * v ** 2.6 + 0.045 * v ** 9
        lobes = 1 - 0.10 * v ** 3 * (1 - abs(math.sin(a * petals / 2)) ** 0.55)
        r = flare * lobes
        return (math.cos(a) * r, math.sin(a) * r, 0.42 * v - 0.03 * v ** 8)
    place(grid("horn", petals * 12, 26, horn, "brass", "furn", close_u=True, smooth=60), (gx - 0.05, gy - 0.04, gz + 0.37), (math.radians(-62), 0, math.radians(38)))
    arm = [(gx - 0.02, gy - 0.16, gz + 0.12), (gx - 0.03, gy - 0.14, gz + 0.175), (gx - 0.06, gy - 0.02, gz + 0.17), (gx - 0.055, gy + 0.05, gz + 0.155)]
    tube("tonearm", arm, [0.010, 0.010, 0.008, 0.007], "brass", "furn", 10)
    lathe("soundbox", [(0, 0), (0.024, 0), (0.026, 0.005), (0.024, 0.012), (0, 0.014)], "brass", "furn", loc=(gx - 0.056, gy + 0.055, gz + 0.158), rot=(0, math.radians(90), 0), seg=24)
    # A stack of records, leaning.
    for i in range(6):
        sleeve = box("sleeve", (-0.155, -0.004, 0), (0.155, 0.004, 0.31), "paper" if i % 2 else "wine", "furn", 0.001, 1)
        place(sleeve, (2.88 + i * 0.004, -4.40 + i * 0.013, 0.836), (math.radians(-9 - i), 0, math.radians(i * 1.3)))


def chandelier():
    """Three tiers of glass rods, one ring for hours, minutes and seconds."""
    x, y = 0, 0.4
    lathe("ch_canopy", [(0, 5.48), (0.10, 5.48), (0.12, 5.50), (0.05, 5.42), (0.02, 5.36)], "brass", "furn", loc=(x, y, 0), seg=32)
    tube("ch_rod", [(x, y, 5.45), (x, y, 4.18)], 0.014, "brass", "furn", 12)
    rods = []
    for r, z, h, n in ((0.78, 4.86, 0.44, 60), (0.54, 4.66, 0.42, 42), (0.30, 4.46, 0.40, 24)):
        lathe("ch_ring", [(r - 0.022, -0.012), (r + 0.022, -0.012), (r + 0.026, 0), (r + 0.022, 0.012), (r - 0.022, 0.012), (r - 0.022, -0.012)], "brass", "furn", loc=(x, y, z), seg=96)
        lathe("ch_ring2", [(r - 0.010, -0.006), (r + 0.010, -0.006), (r + 0.010, 0.006), (r - 0.010, 0.006), (r - 0.010, -0.006)], "brass", "furn", loc=(x, y, z - h * 0.8), seg=96)
        for i in range(6):
            a = TAU * i / 6
            tube("ch_arm", [(x, y, z + 0.09), (x + math.cos(a) * r * 0.5, y + math.sin(a) * r * 0.5, z + 0.06), (x + math.cos(a) * r, y + math.sin(a) * r, z)], 0.007, "brass", "furn", 6)
        for i in range(n):
            a = TAU * i / n
            rods.append(lathe("rod", [(0, -h), (0.009, -h + 0.012), (0.011, -h + 0.03), (0.011, -0.01), (0, -0.01)], "glow.chandelier", "furn", loc=(x + math.cos(a) * r, y + math.sin(a) * r, z), seg=6, smooth=60))
    join(rods, "ch_rods")
    lathe("ch_drop", [(0, 3.98), (0.02, 4.0), (0.05, 4.05), (0.03, 4.11), (0.02, 4.13), (0.035, 4.16), (0.02, 4.19), (0, 4.19)], "brass", "furn", loc=(x, y, 0), seg=20)


def sconces():
    """Alabaster fans on the side walls."""
    for x, y in ((-HALF_W, 3.55), (-HALF_W, -3.55), (HALF_W, 3.52), (HALF_W, -3.80)):
        s = 1 if x < 0 else -1

        def shell(u, v, s=s, x=x, y=y):
            a = math.pi * (0.14 + 0.72 * u)
            r = 0.02 + 0.27 * v
            groove = 1 - 0.05 * v * (1 - abs(math.sin(math.pi * u * 7)) ** 0.5)
            out = 0.035 + 0.085 * math.sin(u * math.pi) ** 0.6 * v ** 0.7
            return (x + s * out, y - s * math.cos(a) * r * groove, 2.20 + math.sin(a) * r * groove)
        grid("sconce_shell", 70, 12, shell, "glow.sconce", "furn", smooth=70)
        lathe("sconce_base", [(0, 0), (0.05, 0), (0.055, 0.02), (0.035, 0.05), (0, 0.06)], "brass", "furn", loc=(x, y, 2.20), rot=(0, s * math.pi / 2, 0), seg=28)
        tube("sconce_tail", [(x + s * 0.03, y, 2.20), (x + s * 0.035, y, 2.12), (x + s * 0.02, y, 2.03)], [0.022, 0.014, 0.004], "brass", "furn", 10)


def drapes():
    """Velvet on both sides of each balcony door, tied back."""
    for side in (-1, 1):
        cx = side * DOOR_X
        y = HALF_D - 0.13
        a, b = sorted((side * 2.62, side * 4.94))
        tube("rail", [(a, y, 3.72), (b, y, 3.72)], 0.018, "brass", "furn", 12)
        for x in (a, b):
            lathe("rail_end", [(0, -0.03), (0.03, -0.02), (0.036, 0), (0.03, 0.02), (0, 0.03)], "brass", "furn", loc=(x, y, 3.72), rot=(0, math.pi / 2, 0), seg=18)
        for hand in (-1, 1):
            wall_edge = cx + hand * 1.17
            n = noise(int(200 + side * 10 + hand))

            def cloth(u, v, hand=hand, wall_edge=wall_edge, n=n):
                z = 0.015 + 3.70 * v
                tie = math.exp(-((z - 1.28) / 0.30) ** 2)
                low = max(0, 1 - z / 1.28)
                width = 0.50 - 0.30 * tie + 0.04 * low
                if z > 1.28:
                    width += 0.24 * min(1, (z - 1.28) / 2.4) ** 1.6
                folds = 7
                depth = 0.050 - 0.018 * tie
                p = u * folds * TAU + 0.5 * n(z * 1.2, u)
                x = wall_edge - hand * u * width
                return (x + 0.012 * math.sin(p * 0.5), y - 0.02 + math.sin(p) * depth - 0.05 * tie * math.sin(u * math.pi), z)
            grid("drape", 84, 60, cloth, "drape", "furn", smooth=80)
            tie = []
            for i in range(15):
                t = i / 14
                tie.append((wall_edge - hand * (0.215 * t - 0.005), y - 0.03 - 0.085 * math.sin(math.pi * t) , 1.27 + 0.05 * math.cos(math.pi * t) - 0.05))
            tube("tieback", tie, 0.013, "brass", "furn", 8)
        # A shallow pelmet above.
        def swag(u, v):
            t = u * 2 % 1
            sag = 0.22 * math.sin(math.pi * t) ** 0.8
            x = a + (b - a) * u
            fold = math.sin(v * math.pi * 5) * 0.018 * math.sin(math.pi * t)
            return (x, y - 0.075 - 0.05 * math.sin(math.pi * v) - fold, 3.74 - v * (0.10 + sag))
        grid("swag", 60, 24, swag, "drape", "furn", smooth=80)


def luggage():
    x, y = -4.62, -2.55
    for (w, d, h), z, t, mat in (((0.36, 0.62, 0.22), 0.0, 0.06, "leather"), ((0.32, 0.52, 0.18), 0.222, -0.08, "wine"), ((0.24, 0.34, 0.14), 0.404, 0.14, "leather")):
        parts = [box("case", (-w / 2, -d / 2, 0), (w / 2, d / 2, h), mat, "furn", 0.022, 4)]
        for s in (-1, 1):
            parts.append(box("strap", (-w / 2 - 0.003, s * d * 0.30 - 0.016, -0.0), (w / 2 + 0.003, s * d * 0.30 + 0.016, h + 0.003), "bakelite", "furn", 0.004, 1))
            parts.append(box("clasp", (w / 2 - 0.002, s * d * 0.30 - 0.022, h * 0.5), (w / 2 + 0.010, s * d * 0.30 + 0.022, h * 0.5 + 0.045), "brass", "furn", 0.003, 1))
        parts.append(tube("grip", [(w / 2, -0.06, h * 0.62), (w / 2 + 0.03, -0.045, h * 0.60), (w / 2 + 0.03, 0.045, h * 0.60), (w / 2, 0.06, h * 0.62)], 0.008, "bakelite", "furn", 8))
        for p in parts:
            place(p, (x, y, z), (0, 0, t))
    # An umbrella stand would be too much. A palm is exactly enough.
    px, py = -4.52, 3.30
    rnd = random.Random(3)
    lathe("palm_pot", [(0, 0), (0.17, 0), (0.18, 0.015), (0.21, 0.32), (0.225, 0.33), (0.225, 0.355), (0.205, 0.36), (0.195, 0.31), (0, 0.31)], "brass", "furn", loc=(px, py, 0), seg=48, ripple=lambda a, h: 1 - 0.02 * abs(math.sin(a * 12)))
    fronds = []
    for i in range(11):
        a = TAU * i / 11 + rnd.uniform(-0.2, 0.2)
        if math.cos(a) < -0.55:
            a += math.pi * 0.8
        length = rnd.uniform(0.75, 1.15)
        rise = rnd.uniform(0.75, 1.15)
        stem = []
        for k in range(10):
            t = k / 9
            stem.append(Vector((px + math.cos(a) * length * 0.62 * t ** 1.4, py + math.sin(a) * length * 0.62 * t ** 1.4, 0.32 + rise * (t * 1.7 - 0.62 * t ** 2.6))))
        stem = [Vector((max(p.x, -HALF_W + 0.05), min(p.y, HALF_D - 0.2), p.z)) for p in stem]
        fronds.append(tube("stem", stem, [0.008 - 0.0006 * k for k in range(10)], "leaf", "furn", 5))
        for k in range(3, 10):
            base = stem[k]
            t = k / 9
            along = (stem[k] - stem[k - 1]).normalized()
            for s in (-1, 1):
                out = along.cross(Vector((0, 0, 1))).normalized() * s
                tip = base + (out * 0.75 + along * 0.65 - Vector((0, 0, 0.35))) * 0.30 * (1 - 0.45 * abs(t - 0.6))
                mid = (base + tip) / 2 + Vector((0, 0, 0.035))
                w = along * 0.016
                fronds.append(prism("leaflet", [base - w * 0.3, mid - w, tip, mid + w, base + w * 0.3], (0, 0, 0.0008), "leaf", "furn"))
    join(fronds, "palm")


def wall_clocks():
    """Nine clocks above the chaise. They all agree."""
    for i, (y, z, r) in enumerate(((1.42, 2.42, 0.30), (0.78, 2.72, 0.17), (0.86, 2.10, 0.21), (1.98, 2.78, 0.19), (2.06, 2.12, 0.23),
                                   (1.44, 3.06, 0.15), (1.40, 1.80, 0.13), (0.40, 2.36, 0.12), (2.44, 2.50, 0.11))):
        x = HALF_W - 0.004
        rim = [(r * 0.90, 0.018), (r * 0.92, 0.040), (r * 0.97, 0.048), (r * 1.03, 0.040), (r * 1.06, 0.020), (r * 1.06, 0)]
        lathe("wallclock_rim", rim, ("brass", "walnut", "nero")[(i * 2) % 3], "furn", loc=(x, y, z), rot=(0, -math.pi / 2, 0), seg=56)
        grid(f"screen_dial{i}", 1, 1, lambda u, v, y=y, z=z, r=r: (x - 0.017, y + r * 0.93 * (1 - 2 * u), z + r * 0.93 * (2 * v - 1)), "screen.dial", "moving", uv="keep")


def mural():
    """A wide painting over the bed; the browser paints it."""
    y, z0, z1, w = -HALF_D + 0.004, 2.18, 3.98, 1.52
    grid("screen_mural", 1, 1, lambda u, v: (w - 2 * w * u, y + 0.018, z0 + (z1 - z0) * v), "screen.mural", "moving", uv="keep")
    corners = [(w, y, z0), (-w, y, z0), (-w, y, z1), (w, y, z1)]
    moulding("mural_frame", corners, [(-0.075, 0), (-0.075, 0.03), (-0.055, 0.05), (-0.03, 0.05), (-0.015, 0.036), (0, 0.032), (0, 0.016)], (0, 1, 0), "walnut", "furn")
    moulding("mural_line", corners, [(-0.012, 0.036), (-0.008, 0.042), (0.004, 0.040), (0.006, 0.016)], (0, 1, 0), "brass", "furn")


def build():
    wall_clocks()
    mural()
    rug()
    fireplace()
    seating()
    champagne_table()
    desk()
    gramophone()
    chandelier()
    sconces()
    drapes()
    luggage()
    bed()
