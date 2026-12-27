"""Every object in Room 74 and on its balcony."""
import math

import bpy
from mathutils import Vector, noise

from kit import (TAU, arch_points, box, catmull, cushion, cylinder, disc_uv, grid_surface, lathe,
                 mesh_obj, prism, quad_uv, rng, sphere, sweep_flat, to_b, tube)

# ---------------------------------------------------------------- dimensions
X0, X1 = -4.2, 4.2          # side walls
ZW, ZB = -3.6, 3.6          # window wall, back wall
H = 3.8                     # ceiling
WALL = 0.25
DOOR_HALF, DOOR_SPRING = 0.95, 2.45
WIN_CX, WIN_HALF, WIN_SILL = 2.5, 0.85, 0.5
BAL_Z = -6.0                # outer edge of the balcony


def dyn(objs, name, pivot):
    """Join parts into one movable object with its origin at `pivot`."""
    objs = objs if isinstance(objs, list) else [objs]
    for o in bpy.context.scene.collection.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    for o in objs:
        for m in list(o.modifiers):
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    bpy.context.scene.cursor.location = to_b(pivot)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    obj["keep"] = True
    return obj


# ---------------------------------------------------------------- shell
def shell():
    # floor and ceiling
    box("floor", (0, -0.1, 0), (X1 - X0, 0.2, ZB - ZW), "parquet")
    box("sill_floor", (0, -0.1, ZW - WALL / 2), (DOOR_HALF * 2, 0.2, WALL), "stone")
    box("ceil", (0, H + 0.1, 0), (X1 - X0, 0.2, ZB - ZW), "ceiling")
    # side and back walls
    for x in (X0 - WALL / 2, X1 + WALL / 2):
        box("wall_side", (x, H / 2, 0), (WALL, H, ZB - ZW + 2 * WALL), "wallpaper")
    box("wall_back", (0, H / 2, ZB + WALL / 2), (X1 - X0, H, WALL), "wallpaper")

    # window wall: piers, then the pieces below and above each arch
    z0, z1 = ZW - WALL, ZW
    openings = [(-WIN_CX, WIN_HALF, WIN_SILL), (0.0, DOOR_HALF, 0.0), (WIN_CX, WIN_HALF, WIN_SILL)]
    edges = [X0]
    for cx, half, _ in openings:
        edges += [cx - half, cx + half]
    edges.append(X1)
    for a, b in zip(edges[::2], edges[1::2]):
        prism("pier", [(a, 0), (b, 0), (b, H), (a, H)], z0, z1, "wallpaper")
    for cx, half, sill in openings:
        if sill > 0:
            prism("under", [(cx - half, 0), (cx + half, 0), (cx + half, sill), (cx - half, sill)], z0, z1,
                  "wallpaper")
        arc = arch_points(cx, DOOR_SPRING, half, 32)
        prism("over", arc + [(cx + half, H), (cx - half, H)], z0, z1, "wallpaper")

    # stone cladding on the balcony side
    zo = z0 - 0.035
    for a, b in zip(edges[::2], edges[1::2]):
        a, b = (a - 0.3 if a == X0 else a), (b + 0.3 if b == X1 else b)
        y = 0.0
        while y < H + 0.2:
            top = min(y + 0.42, H + 0.2)
            box("ashlar", ((a + b) / 2, (y + top) / 2, zo), (b - a - 0.008, top - y - 0.008, 0.07), "stone",
                bevel=0.012, seg=1)
            y += 0.42
    for cx, half, sill in openings:
        if sill > 0:
            prism("under_out", [(cx - half, 0), (cx + half, 0), (cx + half, sill), (cx - half, sill)], zo - 0.03, z0,
                  "stone")
            box("sill_out", (cx, sill - 0.01, zo - 0.04), (half * 2 + 0.16, 0.09, 0.12), "stone", bevel=0.02)
        arc = arch_points(cx, DOOR_SPRING, half, 32)
        prism("over_out", arc + [(cx + half, H + 0.2), (cx - half, H + 0.2)], zo - 0.035, z0, "stone")
        sweep_flat("arch_out", arch_points(cx, DOOR_SPRING, half + 0.08, 32), 0.16, zo - 0.07, z0, "stone")
    box("cornice_out", (0, H + 0.24, zo - 0.08), (X1 - X0 + 0.9, 0.14, 0.24), "stone", bevel=0.03)


def mouldings():
    """Wainscot panels, skirting, chair rail and crown moulding."""
    def run(axis, fixed, a, b, inward):
        length = b - a
        mid = (a + b) / 2

        def at(u, y, depth):
            off = fixed + inward * depth
            return (u, y, off) if axis == "x" else (off, y, u)

        def bar(u, y, lu, ly, d, mat, bevel=0.006):
            size = (lu, ly, d) if axis == "x" else (d, ly, lu)
            box("mould", at(u, y, d / 2), size, mat, bevel=bevel)

        bar(mid, 0.56, length, 1.12, 0.022, "wainscot", 0.0)
        bar(mid, 0.07, length, 0.14, 0.045, "trim", 0.012)
        bar(mid, 1.135, length, 0.07, 0.06, "trim", 0.015)
        bar(mid, 1.085, length, 0.03, 0.04, "trim", 0.008)
        count = max(1, round(length / 0.85))
        step = length / count
        for i in range(count):
            u = a + step * (i + 0.5)
            w, lo, hi = step - 0.2, 0.26, 0.98
            if w < 0.12:
                continue
            for y in (lo, hi):
                bar(u, y, w + 0.035, 0.035, 0.038, "trim", 0.01)
            for du in (-w / 2, w / 2):
                bar(u + du, (lo + hi) / 2, 0.035, hi - lo, 0.038, "trim", 0.01)

    run("z", X0, ZW, -1.47, 1)
    run("z", X0, 0.77, ZB, 1)
    run("z", X1, ZW, ZB, -1)
    run("x", ZB, X0, -1.55, -1)
    run("x", ZB, -0.25, X1, -1)
    for a, b in ((X0, -WIN_CX - WIN_HALF), (-WIN_CX + WIN_HALF, -DOOR_HALF), (DOOR_HALF, WIN_CX - WIN_HALF),
                 (WIN_CX + WIN_HALF, X1)):
        run("x", ZW, a, b, 1)
    # below the windows
    for cx in (-WIN_CX, WIN_CX):
        box("under_panel", (cx, 0.25, ZW + 0.011), (WIN_HALF * 2, 0.5, 0.022), "wainscot")
        box("under_skirt", (cx, 0.07, ZW + 0.022), (WIN_HALF * 2, 0.14, 0.045), "trim", bevel=0.012)

    # crown: two stacked steps with a gold bead
    for y, h, d, mat in ((H - 0.06, 0.12, 0.09, "trim"), (H - 0.16, 0.08, 0.05, "trim"),
                         (H - 0.215, 0.022, 0.035, "gold")):
        box("crown_n", (0, y, ZW + d / 2), (X1 - X0, h, d), mat, bevel=0.012)
        box("crown_s", (0, y, ZB - d / 2), (X1 - X0, h, d), mat, bevel=0.012)
        box("crown_w", (X0 + d / 2, y, 0), (d, h, ZB - ZW), mat, bevel=0.012)
        box("crown_e", (X1 - d / 2, y, 0), (d, h, ZB - ZW), mat, bevel=0.012)

    # ceiling medallion around the moon lamp
    for r, t, mat in ((0.78, 0.022, "trim"), (0.62, 0.012, "gold"), (0.36, 0.026, "trim"), (0.2, 0.03, "gold")):
        ring = [(r * math.cos(TAU * i / 72), H - 0.008, -0.3 + r * math.sin(TAU * i / 72)) for i in range(73)]
        tube("medal", ring, t, mat, sides=8, caps=False)
    for i in range(16):
        a = TAU * i / 16
        sphere("medal_dot", (0.7 * math.cos(a), H - 0.02, -0.3 + 0.7 * math.sin(a)), 0.028, "gold", sub=2)


# ---------------------------------------------------------------- windows & doors
def glazing(name, cx, half, sill, spring, z, parts):
    """Muntins, fan light and glass for one arched opening. Returns glass."""
    for x in (-half / 3, half / 3):
        parts.append(box(name + "_mv", (cx + x, (sill + spring) / 2, z), (0.028, spring - sill, 0.035), "trim",
                         bevel=0.006))
    rows = 3 if sill > 0 else 4
    for i in range(1, rows):
        y = sill + (spring - sill) * i / rows
        parts.append(box(name + "_mh", (cx, y, z), (half * 2, 0.028, 0.035), "trim", bevel=0.006))
    parts.append(box(name + "_transom", (cx, spring, z), (half * 2, 0.07, 0.06), "trim", bevel=0.01))
    parts.append(sweep_flat(name + "_fan", arch_points(cx, spring, half * 0.45, 20), 0.03, z - 0.018, z + 0.018,
                            "trim"))
    for k in range(1, 6):
        a = math.pi * k / 6
        parts.append(tube(name + "_ray", [(cx + half * 0.45 * math.cos(a), spring + half * 0.45 * math.sin(a), z),
                                          (cx + half * 0.99 * math.cos(a), spring + half * 0.99 * math.sin(a), z)],
                          0.015, "trim", sides=6))


def windows():
    zf = ZW - 0.14
    for side, cx in (("L", -WIN_CX), ("R", WIN_CX)):
        parts = []
        path = ([(cx - WIN_HALF + 0.035, WIN_SILL)] + arch_points(cx, DOOR_SPRING, WIN_HALF - 0.035, 28)
                + [(cx + WIN_HALF - 0.035, WIN_SILL)])
        sweep_flat("wframe", path, 0.075, zf - 0.04, zf + 0.04, "trim")
        box("wbottom", (cx, WIN_SILL + 0.04, zf), (WIN_HALF * 2, 0.08, 0.08), "trim", bevel=0.01)
        glazing("win" + side, cx, WIN_HALF - 0.05, WIN_SILL + 0.06, DOOR_SPRING, zf, parts)
        glass = [(cx - WIN_HALF, WIN_SILL)] + arch_points(cx, DOOR_SPRING, WIN_HALF, 28) + [
            (cx + WIN_HALF, WIN_SILL)]
        mesh_obj("glass_win" + side, [(x, y, zf - 0.005) for x, y in glass], [tuple(range(len(glass)))],
                 "glass", smooth=False, recalc=False)
        # deep window seat with a cushion
        box("seat_board", (cx, WIN_SILL - 0.02, ZW + 0.11), (WIN_HALF * 2 + 0.16, 0.06, 0.34), "walnut",
            bevel=0.012)
        box("seat_base", (cx, (WIN_SILL - 0.05) / 2, ZW + 0.1), (WIN_HALF * 2 + 0.06, WIN_SILL - 0.05, 0.28),
            "wainscot", bevel=0.008)
        for dx in (-0.56, 0, 0.56):
            box("seat_front", (cx + dx, 0.24, ZW + 0.245), (0.46, 0.26, 0.016), "trim", bevel=0.007)
            sphere("seat_knob", (cx + dx, 0.24, ZW + 0.262), 0.016, "brass", sub=1)
        cushion("seat_pad", (cx, WIN_SILL + 0.06, ZW + 0.1), (WIN_HALF * 2 - 0.04, 0.13, 0.33), "velvet_blue",
                puff=1.6, pinch=10)
    # casing around all three arches
    for cx, half, sill in ((-WIN_CX, WIN_HALF, WIN_SILL), (0, DOOR_HALF, 0), (WIN_CX, WIN_HALF, WIN_SILL)):
        for extra, width, depth, mat in ((0.06, 0.11, 0.035, "trim"), (0.135, 0.022, 0.05, "gold")):
            path = ([(cx - half - extra, max(sill, 0.14))] + arch_points(cx, DOOR_SPRING, half + extra, 36)
                    + [(cx + half + extra, max(sill, 0.14))])
            sweep_flat("casing", path, width, ZW, ZW + depth, mat)
        box("keystone", (cx, DOOR_SPRING + half + 0.09, ZW + 0.04), (0.14, 0.24, 0.07), "gold", bevel=0.02)

    # the fixed fan light above the doors
    zd = ZW - 0.12
    sweep_flat("dframe", [(-DOOR_HALF + 0.035, 0)] + arch_points(0, DOOR_SPRING, DOOR_HALF - 0.035, 30)
               + [(DOOR_HALF - 0.035, 0)], 0.07, zd - 0.045, zd + 0.045, "trim")
    box("dtransom", (0, DOOR_SPRING + 0.02, zd), (DOOR_HALF * 2, 0.11, 0.1), "trim", bevel=0.012)
    sweep_flat("dfan", arch_points(0, DOOR_SPRING + 0.05, 0.42, 20), 0.032, zd - 0.02, zd + 0.02, "trim")
    for k in range(1, 8):
        a = math.pi * k / 8
        tube("dray", [(0.42 * math.cos(a), DOOR_SPRING + 0.05 + 0.42 * math.sin(a), zd),
                      (0.9 * math.cos(a), DOOR_SPRING + 0.05 + 0.86 * math.sin(a), zd)], 0.016, "trim", sides=6)
    glass = arch_points(0, DOOR_SPRING, DOOR_HALF - 0.03, 30)
    mesh_obj("glass_fan", [(x, y, zd) for x, y in glass], [tuple(range(len(glass)))], "glass", smooth=False,
             recalc=False)

    # the two door leaves
    for side, s in (("L", -1), ("R", 1)):
        hinge = s * (DOOR_HALF - 0.07)
        inner = s * 0.004
        lo, hi = sorted((hinge, inner))
        cx, w, top = (lo + hi) / 2, hi - lo, DOOR_SPRING - 0.04
        parts = []
        for x in (lo + 0.045, hi - 0.045):
            parts.append(box("stile", (x, top / 2 + 0.005, zd), (0.09, top - 0.01, 0.06), "trim", bevel=0.01))
        for y, hh in ((0.14, 0.26), (top - 0.05, 0.1), (0.95, 0.09)):
            parts.append(box("rail", (cx, y, zd), (w - 0.17, hh, 0.055), "trim", bevel=0.008))
        parts.append(box("panel", (cx, 0.58, zd), (w - 0.17, 0.66, 0.03), "wainscot"))
        parts.append(box("panel_in", (cx, 0.58, zd + 0.02), (w - 0.3, 0.5, 0.018), "trim", bevel=0.008))
        for x in (cx,):
            parts.append(box("dv", (x, (0.99 + top - 0.09) / 2, zd), (0.026, top - 1.08, 0.035), "trim",
                             bevel=0.005))
        for i in range(1, 3):
            y = 0.99 + (top - 1.08) * i / 3
            parts.append(box("dh", (cx, y, zd), (w - 0.17, 0.026, 0.035), "trim", bevel=0.005))
        knob_x = s * 0.075
        parts.append(box("plate", (knob_x, 1.12, zd + 0.037), (0.035, 0.2, 0.012), "brass", bevel=0.005))
        parts.append(sphere("knob", (knob_x, 1.14, zd + 0.085), 0.032, "brass", sub=2))
        parts.append(cylinder("knobstem", (knob_x, 1.14, zd + 0.06), 0.011, 0.045, "brass", seg=10, axis="z"))
        parts.append(sphere("knob_out", (knob_x, 1.14, zd - 0.07), 0.028, "brass", sub=2))
        glass = mesh_obj("glass_door", [(lo + 0.08, 0.98, zd), (hi - 0.08, 0.98, zd), (hi - 0.08, top - 0.08, zd),
                                        (lo + 0.08, top - 0.08, zd)], [(0, 1, 2, 3)], "glass", smooth=False,
                         recalc=False)
        leaf = dyn(parts, "door" + side, (hinge, 0, zd))
        pane = dyn(glass, "glass_door" + side, (hinge, 0, zd))
        pane.parent = leaf
        pane.matrix_parent_inverse = leaf.matrix_world.inverted()


def curtain(cx_top, width, side):
    """A heavy velvet curtain, tied back towards the wall."""
    top, tie = 3.46, 1.15

    def pos(u, v):
        y = top * (1 - v) + 0.02 * v
        # how much the cloth is gathered at this height
        g = math.exp(-((y - tie) / 0.55) ** 2)
        w = width * (1 - 0.5 * g)
        x = cx_top + side * (width - w) / 2 + (u - 0.5) * w
        folds = math.sin(u * TAU * 5.5 + noise.noise(Vector((u * 3, v * 2, side))) * 1.8)
        z = ZW + 0.16 + folds * (0.045 + 0.02 * v - 0.028 * g) + noise.noise(Vector((u * 8, v * 5, 0))) * 0.012
        return (x, y, z)

    grid_surface("curtain", 90, 50, pos, "velvet_red", thickness=0.008, sharp_deg=75)
    ring = [(cx_top + side * width * 0.25 + math.cos(TAU * i / 32) * width * 0.27, tie + 0.015 * math.sin(TAU * i / 32),
             ZW + 0.16 + math.sin(TAU * i / 32) * 0.075) for i in range(33)]
    tube("tieback", ring, 0.022, "gold", sides=8, caps=False)
    sphere("tassel_knot", (cx_top + side * width * 0.0, tie - 0.01, ZW + 0.25), 0.035, "gold", sub=2)
    lathe("tassel", [(0.012, 0), (0.03, -0.04), (0.042, -0.19), (0.0, -0.2)],
          (cx_top + side * width * 0.0, tie - 0.04, ZW + 0.25), "gold", seg=16)


def curtains():
    curtain(-3.68, 0.92, -1)
    curtain(3.68, 0.92, 1)
    cylinder("rod", (0, 3.52, ZW + 0.16), 0.022, X1 - X0 - 0.1, "brass", seg=16, axis="x")
    for x in (-4.1, -1.3, 1.3, 4.1):
        sphere("finial", (x, 3.52, ZW + 0.16), 0.045, "brass", sub=2)
        box("rod_arm", (x, 3.52, ZW + 0.08), (0.03, 0.03, 0.16), "brass")


# ---------------------------------------------------------------- fireplace
def fireplace():
    zc = -0.35
    face = -3.82
    # chimney breast around the firebox
    for z, d in ((zc - 0.825, 0.55), (zc + 0.825, 0.55)):
        box("breast_side", ((X0 + face) / 2, H / 2, z), (face - X0, H, d), "wallpaper")
    box("breast_top", ((X0 + face) / 2, (H + 0.95) / 2, zc), (face - X0, H - 0.95, 1.1), "wallpaper")
    box("firebox_back", (X0 + 0.02, 0.48, zc), (0.04, 0.96, 1.1), "firebrick")
    for z in (zc - 0.54, zc + 0.54):
        box("firebox_side", ((X0 + face) / 2, 0.48, z), (face - X0 - 0.01, 0.95, 0.02), "firebrick")
    box("firebox_floor", ((X0 + face) / 2, 0.012, zc), (face - X0, 0.025, 1.1), "black")
    for row in range(10):
        for col in range(5):
            bz = zc - 0.5 + col * 0.22 + (row % 2) * 0.11
            if bz > zc + 0.5:
                continue
            box("brick", (X0 + 0.05, 0.07 + row * 0.088, bz), (0.025, 0.08, 0.205), "firebrick", bevel=0.006)
    # marble surround
    for z in (zc - 0.7, zc + 0.7):
        box("pilaster", (face + 0.045, 0.58, z), (0.09, 1.16, 0.24), "marble", bevel=0.012)
        box("pil_base", (face + 0.06, 0.07, z), (0.12, 0.14, 0.28), "marble", bevel=0.012)
        box("pil_flute", (face + 0.095, 0.62, z - 0.05), (0.015, 0.82, 0.03), "marble", bevel=0.006)
        box("pil_flute", (face + 0.095, 0.62, z + 0.05), (0.015, 0.82, 0.03), "marble", bevel=0.006)
    box("lintel", (face + 0.05, 1.06, zc), (0.1, 0.22, 1.64), "marble", bevel=0.012)
    box("lintel_gem", (face + 0.11, 1.06, zc), (0.03, 0.15, 0.3), "gold", bevel=0.012)
    box("mantel", (face + 0.1, 1.215, zc), (0.26, 0.075, 1.92), "marble", bevel=0.018)
    box("mantel_lip", (face + 0.08, 1.168, zc), (0.19, 0.03, 1.82), "marble", bevel=0.01)
    box("hearth", (face + 0.26, 0.03, zc), (0.52, 0.06, 1.85), "marble", bevel=0.012)
    # grate, logs and fire irons
    for z in (zc - 0.34, zc - 0.17, zc, zc + 0.17, zc + 0.34):
        tube("grate", [(X0 + 0.08, 0.1, z), (face + 0.02, 0.1, z), (face + 0.04, 0.22, z)], 0.012, "iron", sides=6)
    r = rng(7)
    for i, (dx, y, ang, ln) in enumerate(((0.12, 0.16, 0.12, 0.72), (0.27, 0.16, -0.16, 0.66), (0.19, 0.27, 0.3, 0.6),
                                          (0.2, 0.19, -0.45, 0.5))):
        half = ln / 2
        a = (X0 + dx - math.sin(ang) * half * 0.35, y - 0.02 + r.random() * 0.03, zc - math.cos(ang) * half)
        b = (X0 + dx + math.sin(ang) * half * 0.35, y + r.random() * 0.03, zc + math.cos(ang) * half)
        mid = tuple((p + q) / 2 + (r.random() - 0.5) * 0.02 for p, q in zip(a, b))
        tube("log", [a, mid, b], 0.058 - i * 0.005, "log", sides=10)
    for i, z in enumerate((zc + 0.98, zc + 1.05)):
        tube("iron_tool", [(face + 0.12, 0.06, z), (face + 0.09, 0.72, z)], 0.009, "brass", sides=8)
        sphere("iron_knob", (face + 0.089, 0.745, z), 0.028, "brass", sub=2)
    cylinder("tool_base", (face + 0.12, 0.075, zc + 1.015), 0.1, 0.03, "brass", seg=20)

    # painting in a deep gold frame
    w, h, y = 1.5, 1.05, 2.32
    quad_uv("painting", [(face + 0.035, y - h / 2, zc + w / 2), (face + 0.035, y - h / 2, zc - w / 2),
                         (face + 0.035, y + h / 2, zc - w / 2), (face + 0.035, y + h / 2, zc + w / 2)], "painting")
    for dy in (-h / 2 - 0.045, h / 2 + 0.045):
        box("pframe", (face + 0.04, y + dy, zc), (0.08, 0.09, w + 0.18), "gold", bevel=0.028, seg=3)
    for dz in (-w / 2 - 0.045, w / 2 + 0.045):
        box("pframe", (face + 0.04, y, zc + dz), (0.08, h, 0.09), "gold", bevel=0.028, seg=3)
    box("pplaque", (face + 0.085, y - h / 2 - 0.045, zc), (0.012, 0.05, 0.3), "plaque", bevel=0.004)

    mantel_things(zc, face)


def mantel_things(zc, face):
    x = face + 0.1
    top = 1.253
    # the mantel clock: an arched walnut case
    outline = [(-0.17, 0), (0.17, 0), (0.17, 0.19)] + [(0.17 * math.cos(a), 0.19 + 0.17 * math.sin(a))
                                                       for a in [math.pi * i / 16 for i in range(1, 16)]] + [
        (-0.17, 0.19)]
    case = prism("clockcase", outline, -0.07, 0.07, "walnut", bevel=0.008)
    case.location = to_b((x, top + 0.03, zc))
    case.rotation_euler = (0, 0, math.pi / 2)
    box("clockbase", (x, top + 0.016, zc), (0.19, 0.032, 0.42), "walnut", bevel=0.008)
    disc_uv("clockface", (x + 0.072, top + 0.22, zc), 0.125, "+x", "clockface")
    ring = [(x + 0.074, top + 0.22 + 0.131 * math.sin(TAU * i / 40), zc + 0.131 * math.cos(TAU * i / 40))
            for i in range(41)]
    tube("clockrim", ring, 0.009, "brass", sides=8, caps=False)
    for name, length, width, dx in (("handHour", 0.066, 0.015, 0.0775), ("handMinute", 0.104, 0.009, 0.081)):
        hand = box(name, (x + dx, top + 0.22 + length / 2 - 0.012, zc), (0.0035, length, width), "black")
        dyn(hand, name, (x + dx, top + 0.22, zc))
    sphere("clockpin", (x + 0.084, top + 0.22, zc), 0.01, "brass", sub=2)
    sphere("clockfinial", (x, top + 0.43, zc), 0.022, "brass", sub=2)

    for z, hh in ((zc - 0.76, 0.3), (zc - 0.62, 0.2), (zc + 0.74, 0.26)):
        lathe("stick", [(0.055, 0), (0.05, 0.015), (0.015, 0.035), (0.01, hh * 0.45), (0.022, hh * 0.55),
                        (0.01, hh * 0.65), (0.012, hh - 0.015), (0.03, hh), (0.0, hh)], (x, top, z), "brass",
              seg=20)
        cylinder("candle", (x, top + hh + 0.075, z), 0.018, 0.15, "linen", seg=12)
        sphere("glow_flame", (x, top + hh + 0.183, z), 0.014, "glow_flame", sub=2, scale=(0.8, 2.0, 0.8))
    # a small photograph
    for dz, dy, lz, ly in ((0, 0.0, 0.17, 0.016), (0, 0.2, 0.17, 0.016), (-0.078, 0.1, 0.014, 0.2),
                           (0.078, 0.1, 0.014, 0.2)):
        box("phframe", (x, top + 0.008 + dy, zc + 0.43 + dz), (0.022, ly, lz), "brass", bevel=0.004)
    quad_uv("photo", [(x + 0.003, top + 0.016, zc + 0.5), (x + 0.003, top + 0.016, zc + 0.36),
                      (x + 0.003, top + 0.2, zc + 0.36), (x + 0.003, top + 0.2, zc + 0.5)], "photo")


# ---------------------------------------------------------------- bed
def bed():
    zc = -0.5
    head = 4.14
    foot = 2.02
    # frame
    box("bed_base", ((head + foot) / 2, 0.24, zc), (head - foot, 0.24, 2.12), "walnut", bevel=0.035, seg=3)
    for x in (foot + 0.1, head - 0.2):
        for z in (zc - 0.95, zc + 0.95):
            lathe("bed_leg", [(0.0, 0), (0.03, 0), (0.055, 0.06), (0.04, 0.13)], (x, 0, z), "brass", seg=16)
    box("foot_rail", (foot - 0.035, 0.36, zc), (0.07, 0.3, 2.16), "walnut", bevel=0.03, seg=3)
    box("foot_bead", (foot - 0.072, 0.42, zc), (0.012, 0.025, 1.9), "brass", bevel=0.005)
    box("mattress", ((head + foot) / 2, 0.47, zc), (head - foot - 0.06, 0.24, 2.02), "linen", bevel=0.09, seg=5)

    # channel-tufted headboard under an arch
    box("head_back", (head + 0.02, 0.8, zc), (0.06, 1.1, 2.3), "walnut", bevel=0.02)
    channels = 11
    cw = 2.16 / channels
    for i in range(channels):
        z = zc - 1.08 + cw * (i + 0.5)
        t = (z - zc) / 1.15
        h = 1.32 + 0.5 * math.sqrt(max(0.0, 1 - t * t))
        box("tuft", (head - 0.055, (0.5 + h) / 2, z), (0.14, h - 0.5, cw - 0.006), "velvet_blue",
            bevel=cw * 0.47, seg=5)
    arc = [(head - 0.02, 1.32 + 0.53 * math.sqrt(max(0.0, 1 - (t / 1.0) ** 2)), zc + t * 1.15)
           for t in [-1 + 2 * i / 40 for i in range(41)]]
    tube("head_trim", [(head - 0.02, 0.45, zc - 1.15)] + arc + [(head - 0.02, 0.45, zc + 1.15)], 0.022, "brass")

    # duvet: draped over the mattress and hanging down three sides
    top = 0.615
    x_fold, x_end = 3.42, foot - 0.14
    half = 1.01

    def drape(u, v):
        x = x_fold + (x_end - x_fold) * u
        z = -1.36 + 2.72 * v
        over_z = max(0.0, abs(z) - half)
        over_x = max(0.0, (foot + 0.02) - x)
        y = top + 0.055
        pz, px = z, x
        if over_z > 0:
            pz = math.copysign(half + min(over_z, 0.09) * 0.75, z)
            y -= max(0.0, over_z - 0.03) * 0.98
        if over_x > 0:
            px = foot + 0.02 - min(over_x, 0.09) * 0.9
            y -= max(0.0, over_x - 0.03) * 0.95
        hang = min(1.0, (over_z + over_x) * 3)
        fold = math.sin(u * 23 + noise.noise(Vector((u * 4, v * 4, 2))) * 3) * 0.022 * hang
        wr = noise.noise(Vector((px * 3.1, z * 3.1, 0.7))) * 0.03 + noise.noise(Vector((px * 9, z * 9, 3))) * 0.008
        puff = 0.05 * max(0.0, 1 - (z / half) ** 4) * (1 - hang)
        return (px - (fold if over_x > 0 else 0), y + wr * (1 - hang * 0.6) + puff,
                zc + pz + (fold * math.copysign(1, z) if over_z > 0 else 0))

    grid_surface("duvet", 80, 90, drape, "duvet", thickness=0.03)
    tube("fold_roll", [(x_fold + 0.02 + noise.noise(Vector((i * 0.3, 0, 0))) * 0.02, top + 0.075,
                        zc - 1.0 + 2.0 * i / 24) for i in range(25)], 0.055, "linen", sides=12)

    def throw(u, v):
        x = foot + 0.6 - u * 0.5
        z = -1.4 + 2.8 * v
        over = max(0.0, abs(z) - half - 0.02)
        pz = z if over == 0 else math.copysign(half + 0.02 + min(over, 0.1) * 0.85, z)
        y = top + 0.135 - max(0.0, over - 0.05) * 0.95 - (abs(z) / half) ** 6 * 0.035
        wr = noise.noise(Vector((x * 5, z * 5, 5))) * 0.022
        return (x + noise.noise(Vector((z * 2, u, 1))) * 0.06, y + wr, zc + pz)

    grid_surface("throw", 24, 90, throw, "velvet_red", thickness=0.018)
    for i in range(46):
        z = zc - 1.05 + 2.1 * i / 45
        tube("fringe", [(foot + 0.08, top + 0.1, z), (foot + 0.05 + 0.008 * math.sin(i * 7), top + 0.075, z + 0.004)],
             0.006, "gold", sides=4)

    for z in (zc - 0.52, zc + 0.52):
        cushion("pillow", (3.82, 0.84, z), (0.48, 0.24, 0.86), "linen", puff=1.1,
                rot=(0, math.radians(-30), 0))
    for z in (zc - 0.34, zc + 0.36):
        cushion("pillow_small", (3.58, 0.82, z), (0.3, 0.17, 0.56), "duvet" if z < zc else "velvet_blue",
                puff=1.2, rot=(0, math.radians(-42), math.radians(4 if z < zc else -5)))
    cushion("bolster", (3.4, 0.76, zc + 0.02), (0.2, 0.15, 0.62), "velvet_red", puff=1.8, rot=(0, math.radians(-12), 0))

    # nightstands and their lamps
    for z in (zc - 1.44, zc + 1.44):
        x = 3.88
        box("ns_body", (x, 0.38, z), (0.46, 0.44, 0.48), "walnut", bevel=0.02)
        box("ns_top", (x, 0.62, z), (0.52, 0.045, 0.54), "marble", bevel=0.012)
        for dx in (-0.18, 0.18):
            for dz in (-0.19, 0.19):
                cylinder("ns_leg", (x + dx, 0.08, z + dz), 0.014, 0.17, "brass", seg=10, radius_top=0.024)
        for y in (0.49, 0.28):
            box("ns_drawer", (x - 0.234, y, z), (0.012, 0.17, 0.4), "walnut", bevel=0.005)
            sphere("ns_pull", (x - 0.252, y, z), 0.016, "brass", sub=2)
        lamp((x + 0.04, 0.643, z))

    # three framed sketches over the bed
    for i, (z, y) in enumerate(((zc - 0.68, 2.32), (zc, 2.45), (zc + 0.68, 2.32))):
        w, h = 0.46, 0.58
        x = X1 - 0.03
        quad_uv(f"sketch{i}", [(x, y - h / 2, z - w / 2), (x, y - h / 2, z + w / 2), (x, y + h / 2, z + w / 2),
                               (x, y + h / 2, z - w / 2)], f"sketch{i}")
        for dy in (-h / 2, h / 2):
            box("sframe", (x - 0.008, y + dy, z), (0.035, 0.035, w + 0.035), "gold", bevel=0.01)
        for dz in (-w / 2, w / 2):
            box("sframe", (x - 0.008, y, z + dz), (0.035, h, 0.035), "gold", bevel=0.01)

    # slippers and two travel cases
    for dz in (0.0, 0.16):
        x, z = 2.35, 1.0 + dz
        sphere("slipper_sole", (x, 0.02, z), 0.05, "velvet_red", sub=2, scale=(2.4, 0.35, 1.1))
        sphere("slipper_top", (x - 0.045, 0.045, z), 0.05, "velvet_red", sub=2, scale=(1.3, 0.75, 1.1))
    for (y, w, h, d, turn, mat) in ((0.15, 0.82, 0.3, 0.52, 0.12, "leather"), (0.41, 0.66, 0.22, 0.42, -0.18, "book4")):
        cx, cz = 3.55, 1.95
        box("case", (cx, y, cz), (w, h, d), mat, bevel=0.035, seg=3, rot_y=turn)
        for off in (-w * 0.26, w * 0.26):
            box("strap", (cx + off * math.cos(turn), y, cz - off * math.sin(turn)), (0.05, h + 0.012, d + 0.012),
                "walnut", bevel=0.008, rot_y=turn)
    tube("case_handle", [(3.45, 0.52, 1.93), (3.47, 0.57, 1.935), (3.62, 0.57, 1.965), (3.64, 0.52, 1.97)], 0.013,
         "leather")

    # the old journal on the right-hand nightstand
    j = (3.78, 0.665, zc + 1.38)
    box("diary_cover", j, (0.2, 0.038, 0.27), "leather", bevel=0.008, rot_y=0.35)
    box("diary_pages", (j[0] - 0.004, j[1], j[2]), (0.19, 0.026, 0.255), "paper", rot_y=0.35)
    box("diary_band", (j[0] + 0.01, j[1] + 0.022, j[2]), (0.03, 0.004, 0.27), "velvet_red", rot_y=0.35)


def rug():
    cx, cz, w, d = -0.45, -0.15, 3.5, 2.5
    y = 0.012
    quad_uv("rug_top", [(cx - w / 2, y, cz + d / 2), (cx + w / 2, y, cz + d / 2), (cx + w / 2, y, cz - d / 2),
                        (cx - w / 2, y, cz - d / 2)], "rug")
    for z in (cz - d / 2, cz + d / 2):
        tube("rug_edge", [(cx - w / 2, 0.006, z), (cx + w / 2, 0.006, z)], 0.008, "velvet_red", sides=6)
    r = rng(5)
    for side in (-1, 1):
        for i in range(110):
            z = cz - d / 2 + d * (i + 0.5) / 110
            tube("rug_fringe", [(cx + side * w / 2, 0.009, z),
                                (cx + side * (w / 2 + 0.09), 0.004, z + (r.random() - 0.5) * 0.02)],
                 0.0045, "linen", sides=4)


def lamp(base):
    """A brass table lamp with a pleated shade."""
    x, y, z = base
    lathe("lamp_base", [(0.095, 0), (0.09, 0.022), (0.03, 0.04), (0.022, 0.09), (0.06, 0.14), (0.05, 0.19),
                        (0.014, 0.24), (0.012, 0.36), (0.0, 0.36)], base, "brass", seg=24)
    lathe("glow_shade", [(0.17, 0.27), (0.115, 0.5)], base, "glow_shade", seg=60,
          wobble=lambda a, i: 1 + 0.035 * math.sin(a * 30))
    for r, h in ((0.172, 0.27), (0.117, 0.5)):
        ring = [(x + r * math.cos(TAU * i / 40), y + h, z + r * math.sin(TAU * i / 40)) for i in range(41)]
        tube("shade_rim", ring, 0.006, "brass", sides=6, caps=False)
    sphere("lamp_finial", (x, y + 0.52, z), 0.012, "brass", sub=2)


# ---------------------------------------------------------------- seating & tables
def armchair():
    cx, cz, turn = -2.15, 0.98, math.radians(-112)
    ca, sa = math.cos(turn), math.sin(turn)

    def at(lx, y, lz):
        return (cx + lx * ca + lz * sa, y, cz - lx * sa + lz * ca)

    def part(name, lx, y, lz, size, mat="velvet_red", bevel=0.08, seg=5):
        return box(name, at(lx, y, lz), size, mat, bevel=bevel, seg=seg, rot_y=turn)

    part("ac_base", 0, 0.27, 0, (0.84, 0.22, 0.8), bevel=0.05)
    cushion("ac_seat", at(0, 0.45, 0.04), (0.62, 0.18, 0.68), "velvet_red", puff=2.2, rot_y=turn, pinch=8)
    for i in range(5):
        lx = -0.26 + i * 0.13
        h = 0.62 + 0.14 * math.cos(lx * 4.4)
        part("ac_back", lx, 0.38 + h / 2, -0.32, (0.14, h, 0.19), bevel=0.065)
    for s in (-1, 1):
        part("ac_arm", s * 0.39, 0.48, 0.02, (0.17, 0.3, 0.76), bevel=0.075)
        cylinder_pts = [at(s * 0.41, 0.63, -0.34), at(s * 0.41, 0.63, 0.39)]
        tube("ac_roll", cylinder_pts, 0.092, "velvet_red", sides=16)
        sphere("ac_button", at(s * 0.41, 0.63, 0.405), 0.028, "brass", sub=2)
        part("ac_wing", s * 0.38, 0.84, -0.27, (0.11, 0.42, 0.24), bevel=0.05)
    for lx in (-0.34, 0.34):
        for lz in (-0.32, 0.33):
            p = at(lx, 0.085, lz)
            cylinder("ac_leg", p, 0.018, 0.17, "walnut", seg=10, radius_top=0.035)
    cushion("ac_cushion", at(0.08, 0.64, -0.15), (0.38, 0.14, 0.36), "velvet_blue", puff=1.5,
            rot=(math.radians(70), 0, turn))

    # footstool
    fx, fz = -2.98, 0.72
    box("ottoman", (fx, 0.27, fz), (0.52, 0.16, 0.6), "velvet_red", bevel=0.07, seg=5, rot_y=0.18)
    for dx in (-0.2, 0.2):
        for dz in (-0.23, 0.23):
            cylinder("ot_leg", (fx + dx, 0.11, fz + dz), 0.016, 0.17, "walnut", seg=10, radius_top=0.03)


def champagne_table():
    cx, cz = -2.05, -1.55
    lathe("table", [(0.0, 0), (0.22, 0.0), (0.21, 0.025), (0.05, 0.06), (0.032, 0.12), (0.05, 0.3), (0.028, 0.56),
                    (0.06, 0.6), (0.0, 0.6)], (cx, 0, cz), "walnut", seg=32)
    cylinder("tabletop", (cx, 0.615, cz), 0.36, 0.035, "marble", seg=56, bevel=0.01)
    ring = [(cx + 0.362 * math.cos(TAU * i / 64), 0.615, cz + 0.362 * math.sin(TAU * i / 64)) for i in range(65)]
    tube("table_rim", ring, 0.012, "brass", sides=8, caps=False)
    top = 0.633
    bx, bz = cx - 0.1, cz - 0.08
    lathe("bucket", [(0.0, 0), (0.09, 0), (0.095, 0.01), (0.125, 0.21), (0.138, 0.22), (0.126, 0.228), (0.115, 0.2),
                     (0.088, 0.02), (0.0, 0.02)], (bx, top, bz), "silver", seg=40)
    r = rng(3)
    for _ in range(22):
        a, d = r.random() * TAU, r.random() * 0.085
        box("ice", (bx + math.cos(a) * d, top + 0.17 + r.random() * 0.03, bz + math.sin(a) * d), (0.038, 0.035, 0.036),
            "silver", bevel=0.01, rot=(r.random(), r.random(), r.random()))
    lathe("bottle", [(0.0, 0.0), (0.052, 0.0), (0.055, 0.02), (0.055, 0.2), (0.045, 0.245), (0.02, 0.285),
                     (0.017, 0.335), (0.022, 0.34), (0.022, 0.355), (0.0, 0.355)], (bx + 0.012, top + 0.055, bz),
          "bottle", seg=32)
    lathe("bottle_foil", [(0.021, 0.285), (0.0185, 0.337), (0.0235, 0.343), (0.0235, 0.356), (0.0, 0.357)],
          (bx + 0.012, top + 0.055, bz), "foil", seg=20)
    cylinder("bottle_label", (bx + 0.012, top + 0.19, bz), 0.0565, 0.08, "paper", seg=32)
    cork = lathe("cork", [(0.0, 0), (0.014, 0), (0.014, 0.022), (0.022, 0.028), (0.02, 0.046), (0.0, 0.05)],
                 (bx + 0.012, top + 0.41, bz), "log", seg=16)
    dyn(cork, "cork", (bx + 0.012, top + 0.41, bz))
    for dx, dz in ((0.14, 0.03), (0.1, 0.17)):
        x, z = cx + dx, cz + dz
        flute = lathe("glass_flute", [(0.033, 0.001), (0.004, 0.006), (0.0035, 0.09), (0.018, 0.11), (0.028, 0.16),
                                      (0.026, 0.215)], (x, top, z), "glass", seg=24)
        flute["keep"] = True
    # a plate of chocolate-covered somethings
    cylinder("plate", (cx - 0.05, top + 0.006, cz + 0.19), 0.1, 0.012, "linen", seg=32, bevel=0.004)
    for i in range(6):
        a = i * TAU / 6
        sphere("truffle", (cx - 0.05 + 0.05 * math.cos(a), top + 0.032, cz + 0.19 + 0.05 * math.sin(a)), 0.022,
               "leather", sub=2)


def floor_lamp():
    x, z = -3.55, 1.62
    cylinder("fl_base", (x, 0.02, z), 0.17, 0.04, "brass", seg=32, bevel=0.01)
    tube("fl_pole", [(x, 0.03, z), (x, 1.55, z)], 0.015, "brass", sides=10)
    lathe("glow_shade", [(0.27, 1.45), (0.17, 1.8)], (x, 0, z), "glow_shade", seg=72,
          wobble=lambda a, i: 1 + 0.025 * math.sin(a * 36))
    for r, h in ((0.272, 1.45), (0.172, 1.8)):
        tube("fl_rim", [(x + r * math.cos(TAU * i / 48), h, z + r * math.sin(TAU * i / 48)) for i in range(49)],
             0.008, "brass", sides=6, caps=False)


def moon_lamp():
    y, z, r = 2.98, -0.3, 0.33
    sphere("glow_moon", (0, y, z), r, "glow_moon", sub=5)
    tube("moon_chain", [(0, y + r, z), (0, H - 0.02, z)], 0.007, "brass", sides=6)
    cylinder("moon_cap", (0, y + r + 0.012, z), 0.055, 0.035, "brass", seg=24)
    cylinder("moon_rose", (0, H - 0.02, z), 0.085, 0.04, "brass", seg=24)
    # a thin brass orbit ring around the moon
    orbit = [(0.47 * math.cos(TAU * i / 96), y + 0.14 * math.cos(TAU * i / 96),
              z + 0.45 * math.sin(TAU * i / 96)) for i in range(97)]
    tube("orbit", orbit, 0.007, "brass", sides=6, caps=False)


def sconces():
    for x in (-1.3, 1.3):
        y = 2.18
        cylinder("sc_plate", (x, y - 0.06, ZW + 0.015), 0.065, 0.03, "brass", seg=24, axis="z", bevel=0.008)
        tube("sc_arm", catmull([(x, y - 0.08, ZW + 0.03), (x, y - 0.14, ZW + 0.11), (x, y - 0.07, ZW + 0.17),
                                (x, y, ZW + 0.17)], 6), 0.01, "brass")
        cylinder("sc_cup", (x, y + 0.008, ZW + 0.17), 0.035, 0.022, "brass", seg=16)
        lathe("glow_shade", [(0.085, 0.04), (0.05, 0.18)], (x, y, ZW + 0.17), "glow_shade", seg=32)


# ---------------------------------------------------------------- back wall
def entry_door():
    x = -0.9
    z = ZB
    box("edoor", (x, 1.2, z - 0.025), (1.06, 2.4, 0.05), "walnut", bevel=0.006)
    for y, h in ((0.55, 0.72), (1.55, 1.02), (2.2, 0.1)):
        for sx in (-0.23, 0.23):
            if h < 0.2:
                continue
            box("epanel", (x + sx, y, z - 0.054), (0.34, h, 0.022), "walnut", bevel=0.01)
            box("epanel_in", (x + sx, y, z - 0.069), (0.24, h - 0.1, 0.014), "walnut", bevel=0.006)
    for sx in (-0.6, 0.6):
        box("ecasing", (x + sx, 1.25, z - 0.035), (0.13, 2.5, 0.07), "trim", bevel=0.015)
    box("ecasing_top", (x, 2.53, z - 0.035), (1.45, 0.16, 0.08), "trim", bevel=0.02)
    box("ecornice", (x, 2.64, z - 0.05), (1.55, 0.06, 0.11), "trim", bevel=0.015)
    sphere("eknob", (x - 0.4, 1.05, z - 0.11), 0.038, "brass", sub=2)
    cylinder("eknob_stem", (x - 0.4, 1.05, z - 0.075), 0.015, 0.05, "brass", seg=10, axis="z")
    cylinder("erose", (x - 0.4, 1.05, z - 0.055), 0.048, 0.012, "brass", seg=24, axis="z")
    quad_uv("key74", [(x + 0.11, 1.98, z - 0.062), (x - 0.11, 1.98, z - 0.062), (x - 0.11, 2.14, z - 0.062),
                      (x + 0.11, 2.14, z - 0.062)], "key74")
    # light switch to the side of the door
    sx = 0.0
    box("sw_plate", (sx, 1.3, z - 0.012), (0.11, 0.17, 0.014), "brass", bevel=0.006)
    cylinder("sw_boss", (sx, 1.3, z - 0.024), 0.024, 0.014, "brass", seg=20, axis="z")
    lever = [tube("sw_stem", [(sx, 1.3, z - 0.028), (sx, 1.3, z - 0.072)], 0.008, "silver", sides=10),
             sphere("sw_tip", (sx, 1.3, z - 0.077), 0.013, "silver", sub=2)]
    dyn(lever, "switchLever", (sx, 1.3, z - 0.028))
    for dy in (-0.065, 0.065):
        sphere("sw_screw", (sx, 1.3 + dy, z - 0.02), 0.008, "brass", sub=1)


def bookshelf():
    x0, x1 = -3.95, -2.25
    z = ZB - 0.17
    for x in (x0, x1):
        box("bs_side", (x, 1.15, z), (0.05, 2.3, 0.34), "walnut", bevel=0.008)
    for y in (0.06, 0.56, 1.02, 1.48, 1.94, 2.3):
        box("bs_shelf", ((x0 + x1) / 2, y, z), (x1 - x0, 0.04, 0.34), "walnut", bevel=0.006)
    box("bs_back", ((x0 + x1) / 2, 1.18, ZB - 0.015), (x1 - x0, 2.28, 0.02), "walnut")
    box("bs_crown", ((x0 + x1) / 2, 2.35, z - 0.02), (x1 - x0 + 0.14, 0.07, 0.4), "walnut", bevel=0.02)
    r = rng(11)
    for shelf, y in enumerate((0.08, 0.58, 1.04, 1.5, 1.96)):
        x = x0 + 0.05
        while x < x1 - 0.08:
            if shelf == 2 and -3.35 < x < -2.9:
                x = -2.88
                continue
            w = 0.025 + r.random() * 0.045
            h = 0.24 + r.random() * 0.13
            d = 0.18 + r.random() * 0.08
            mat = f"book{r.randrange(5)}"
            lean = 0.0
            if r.random() < 0.06 and x < x1 - 0.3:
                x += 0.06
                lean = 0.22
            box("book", (x + w / 2, y + h / 2, z - 0.02), (w - 0.003, h, d), mat, bevel=0.004, rot=(0, lean, 0))
            if r.random() < 0.55:
                box("bookband", (x + w / 2, y + h * 0.8, z - 0.02 - d / 2), (w - 0.006, 0.012, 0.004), "gold",
                    rot=(0, lean, 0))
            x += w + (0.04 if lean else 0.0)
            if r.random() < 0.07:
                x += 0.09
    # a little brass whale on the middle shelf
    wx, wy = -3.12, 1.04
    body = catmull([(wx - 0.16, wy + 0.1, z), (wx - 0.08, wy + 0.13, z), (wx + 0.03, wy + 0.1, z),
                    (wx + 0.13, wy + 0.09, z), (wx + 0.18, wy + 0.16, z)], 6)
    n = len(body)
    tube("whalet_body", body, 0.05, "brass", sides=16,
         radii=[0.012 + 0.06 * math.sin(math.pi * min(1.0, (i / (n - 1)) * 1.15 + 0.08)) ** 1.0 *
                (1 - 0.6 * (i / (n - 1))) for i in range(n)])
    for dz in (-0.045, 0.045):
        sphere("whalet_fluke", (wx + 0.2, wy + 0.17, z + dz), 0.03, "brass", sub=2, scale=(1.2, 0.3, 1.7))
    cylinder("whalet_stand", (wx - 0.02, wy + 0.035, z), 0.007, 0.07, "brass", seg=8)
    cylinder("whalet_base", (wx - 0.02, wy + 0.012, z), 0.06, 0.018, "walnut", seg=20)


def gramophone():
    cx, cz = -3.78, 2.45
    box("gc_body", (cx, 0.36, cz), (0.6, 0.6, 0.72), "walnut", bevel=0.025)
    box("gc_top", (cx, 0.675, cz), (0.66, 0.04, 0.78), "walnut", bevel=0.012)
    for dx in (-0.24, 0.24):
        for dz in (-0.3, 0.3):
            cylinder("gc_leg", (cx + dx, 0.04, cz + dz), 0.02, 0.09, "brass", seg=10, radius_top=0.032)
    for dz in (-0.17, 0.17):
        box("gc_door", (cx + 0.302, 0.36, cz + dz), (0.014, 0.46, 0.3), "walnut", bevel=0.008)
        sphere("gc_pull", (cx + 0.322, 0.36, cz + dz * 0.25), 0.015, "brass", sub=2)
    top = 0.697
    box("gr_box", (cx, top + 0.075, cz), (0.44, 0.15, 0.44), "walnut", bevel=0.02)
    box("gr_band", (cx, top + 0.02, cz), (0.455, 0.022, 0.455), "brass", bevel=0.006)
    cylinder("gr_platter", (cx + 0.02, top + 0.165, cz), 0.175, 0.016, "silver", seg=48, bevel=0.004)
    record = [cylinder("record", (cx + 0.02, top + 0.178, cz), 0.168, 0.008, "black", seg=64),
              cylinder("label", (cx + 0.02, top + 0.183, cz), 0.055, 0.004, "velvet_red", seg=32),
              box("label_mark", (cx + 0.02, top + 0.186, cz + 0.03), (0.012, 0.002, 0.022), "paper")]
    dyn(record, "record", (cx + 0.02, top + 0.178, cz))
    cylinder("spindle", (cx + 0.02, top + 0.2, cz), 0.006, 0.035, "brass", seg=10)
    # arm and flaring horn
    tube("tonearm", catmull([(cx - 0.16, top + 0.17, cz - 0.17), (cx - 0.15, top + 0.25, cz - 0.16),
                             (cx - 0.06, top + 0.24, cz - 0.1), (cx - 0.01, top + 0.195, cz - 0.07)], 6), 0.01,
         "brass")
    path = catmull([(cx - 0.17, top + 0.16, cz + 0.14), (cx - 0.21, top + 0.42, cz + 0.17),
                    (cx - 0.13, top + 0.66, cz + 0.14), (cx + 0.05, top + 0.79, cz + 0.06),
                    (cx + 0.27, top + 0.84, cz - 0.04)], 10)
    n = len(path)
    tube("horn_neck", path, 0.02, "brass", sides=20, caps=False,
         radii=[0.018 + 0.05 * (i / (n - 1)) ** 2 for i in range(n)])
    # the bell, built along +y then tipped to face into the room
    profile = [(0.064, 0), (0.072, 0.1), (0.092, 0.2), (0.128, 0.29), (0.19, 0.355), (0.27, 0.39), (0.305, 0.388)]
    bell = lathe("bell", profile, (cx + 0.27, top + 0.84, cz - 0.04), "brass", seg=64,
                 wobble=lambda a, i: 1 + 0.035 * (i / 6) ** 2 * math.cos(a * 8))
    d = Vector(to_b((0.22, 0.05, -0.1))).normalized()
    bell.rotation_euler = Vector((0, 0, 1)).rotation_difference(d).to_euler()
    aim = Vector((0.22, 0.05, -0.1)).normalized()
    mouth = Vector((cx + 0.27, top + 0.84, cz - 0.04))
    throat = cylinder("bell_throat", tuple(mouth + aim * 0.13), 0.075, 0.004, "black", seg=32)
    throat.rotation_euler = bell.rotation_euler


def desk():
    cx, cz = 2.5, 3.22
    box("desk_top", (cx, 0.77, cz), (1.8, 0.055, 0.72), "walnut", bevel=0.016)
    box("desk_leather", (cx, 0.8, cz - 0.01), (1.3, 0.006, 0.52), "shade_green", bevel=0.002)
    for sx in (-0.68, 0.68):
        box("desk_ped", (cx + sx, 0.53, cz + 0.02), (0.36, 0.42, 0.62), "walnut", bevel=0.014)
        for y in (0.62, 0.45):
            box("desk_drawer", (cx + sx, y, cz - 0.3), (0.3, 0.14, 0.016), "walnut", bevel=0.006)
            sphere("desk_pull", (cx + sx, y, cz - 0.32), 0.017, "brass", sub=2)
        for dx in (-0.14, 0.14):
            for dz in (-0.25, 0.27):
                cylinder("desk_leg", (cx + sx + dx, 0.16, cz + dz), 0.015, 0.33, "walnut", seg=10, radius_top=0.03)
    # ledger, lying open
    lx, lz = 2.45, 3.08
    box("ledger_cover", (lx, 0.812, lz), (0.6, 0.018, 0.4), "leather", bevel=0.006)
    for s in (-1, 1):
        def page(u, v, s=s):
            return (lx + s * (0.008 + u * 0.27), 0.824 + 0.028 * math.sin(min(1.0, u * 1.25) * math.pi) * (1 - u * 0.5)
                    + 0.008 * (1 - u), lz + (v - 0.5) * 0.36)
        grid_surface("ledger_page", 14, 2, page, "paper", thickness=0.006)
    tube("ledger_ribbon", [(lx, 0.836, lz + 0.18), (lx + 0.01, 0.822, lz - 0.2), (lx + 0.03, 0.8, lz - 0.23)],
         0.006, "velvet_red", sides=4)
    # candlestick telephone
    tx, tz = 3.12, 3.12
    lathe("tel_body", [(0.085, 0), (0.08, 0.022), (0.035, 0.045), (0.015, 0.09), (0.013, 0.25), (0.026, 0.27),
                       (0.026, 0.3), (0.0, 0.3)], (tx, 0.797, tz), "black", seg=28)
    tube("tel_neck", [(tx, 1.085, tz), (tx, 1.11, tz - 0.035)], 0.012, "brass")
    d = Vector((0, 0.35, -1)).normalized()
    mouth = lathe("tel_mouth", [(0.016, 0), (0.018, 0.035), (0.042, 0.065), (0.046, 0.07), (0.0, 0.055)],
                  (tx, 1.11, tz - 0.03), "black", seg=24)
    mouth.rotation_euler = Vector((0, 0, 1)).rotation_difference(Vector(to_b(d))).to_euler()
    tube("tel_hook", [(tx, 1.03, tz), (tx - 0.06, 1.035, tz), (tx - 0.075, 1.06, tz)], 0.007, "brass")
    tube("tel_ear", [(tx - 0.085, 0.95, tz), (tx - 0.085, 1.08, tz)], 0.018, "black", sides=12)
    lathe("tel_cup", [(0.018, 0), (0.036, -0.03), (0.0, -0.032)], (tx - 0.085, 0.965, tz), "black", seg=20)
    tube("tel_cord", catmull([(tx - 0.085, 0.93, tz), (tx - 0.14, 0.82, tz - 0.03), (tx - 0.04, 0.81, tz - 0.09),
                              (tx + 0.02, 0.82, tz - 0.06)], 10), 0.005, "black", sides=5)
    sphere("tel_dial", (tx, 0.83, tz - 0.075), 0.022, "brass", sub=2, scale=(1, 1, 0.4))
    # banker's lamp
    bx, bz = 1.83, 3.3
    cylinder("bl_base", (bx, 0.81, bz), 0.1, 0.022, "brass", seg=32, bevel=0.008)
    tube("bl_stem", catmull([(bx, 0.82, bz), (bx, 0.98, bz + 0.03), (bx, 1.12, bz), (bx, 1.14, bz - 0.04)], 8),
         0.011, "brass")

    def shade(u, v):
        a = math.pi * (0.08 + 0.84 * v)
        endw = 1 - (abs(u - 0.5) * 2) ** 6 * 0.35
        return (bx + (u - 0.5) * 0.34, 1.075 + math.sin(a) * 0.075 * endw, bz - 0.06 - math.cos(a) * 0.085 * endw)

    grid_surface("bl_shade", 20, 14, shade, "shade_green", thickness=0.008)
    cylinder("glow_bulb", (bx, 1.1, bz - 0.06), 0.02, 0.22, "glow_bulb", seg=12, axis="x")
    # inkwell, pen, a stack of letters
    cylinder("ink", (2.02, 0.828, 3.0), 0.038, 0.05, "bottle", seg=20, bevel=0.008)
    tube("pen", [(1.9, 0.812, 2.98), (2.03, 0.815, 3.13)], 0.008, "black", sides=8)
    for i, (dx, turn) in enumerate(((0, 0.05), (0.01, -0.08), (-0.005, 0.14))):
        box("letter", (2.93 + dx, 0.803 + i * 0.006, 2.98), (0.2, 0.004, 0.13), "paper", rot_y=turn)

    # desk chair, pushed back a little
    chx, chz = 2.5, 2.52
    box("ch_seat", (chx, 0.47, chz), (0.5, 0.07, 0.48), "velvet_blue", bevel=0.032, seg=3)
    box("ch_frame", (chx, 0.43, chz), (0.52, 0.045, 0.5), "walnut", bevel=0.01)
    for dx in (-0.22, 0.22):
        tube("ch_fleg", [(chx + dx, 0.42, chz + 0.2), (chx + dx * 1.05, 0.0, chz + 0.21)], 0.022, "walnut")
        tube("ch_bleg", [(chx + dx * 1.07, 0.0, chz - 0.27), (chx + dx, 0.44, chz - 0.21),
                         (chx + dx, 0.95, chz - 0.27)], 0.024, "walnut")
    arc = [(chx + 0.22 * math.cos(a), 0.95 + 0.07 * math.sin(a), chz - 0.27)
           for a in [math.pi - math.pi * i / 16 for i in range(17)]]
    tube("ch_crest", arc, 0.028, "walnut")
    box("ch_splat", (chx, 0.76, chz - 0.255), (0.13, 0.46, 0.022), "walnut", bevel=0.01)

    # availability board above the desk: a brass-framed cabinet
    bw, bh, by = 1.56, 0.98, 2.12
    box("board_back", (cx, by, ZB - 0.035), (bw, bh, 0.05), "black", bevel=0.006)
    for dy in (-bh / 2 - 0.02, bh / 2 + 0.02):
        box("board_frame", (cx, by + dy, ZB - 0.06), (bw + 0.1, 0.055, 0.09), "brass", bevel=0.018)
    for dx in (-bw / 2 - 0.02, bw / 2 + 0.02):
        box("board_frame", (cx + dx, by, ZB - 0.06), (0.055, bh, 0.09), "brass", bevel=0.018)
    box("board_crest", (cx, by + bh / 2 + 0.085, ZB - 0.06), (0.5, 0.07, 0.07), "brass", bevel=0.03)


def plant():
    x, z = 3.72, 2.88
    lathe("pot", [(0.0, 0), (0.17, 0), (0.24, 0.36), (0.27, 0.38), (0.26, 0.43), (0.22, 0.43), (0.21, 0.39),
                  (0.0, 0.39)], (x, 0, z), "terracotta", seg=32)
    tube("pot_band", [(x + 0.247 * math.cos(TAU * i / 40), 0.33, z + 0.247 * math.sin(TAU * i / 40))
                      for i in range(41)], 0.012, "brass", caps=False)
    r = rng(23)
    for i in range(13):
        a = TAU * i / 13 + r.random() * 0.3
        reach = 0.4 + r.random() * 0.28
        height = 1.0 + r.random() * 0.75
        stem = [(x, 0.38, z), (x + math.cos(a) * reach * 0.3, height * 0.8, z + math.sin(a) * reach * 0.3),
                (x + math.cos(a) * reach * 0.75, height, z + math.sin(a) * reach * 0.75),
                (x + math.cos(a) * reach * 1.15, height - 0.22 - r.random() * 0.2,
                 z + math.sin(a) * reach * 1.15)]
        path = catmull(stem, 8)
        tube("frond_stem", path, 0.007, "leaf", sides=5)
        for k in range(8, len(path) - 1, 1):
            p, q = Vector(path[k]), Vector(path[k + 1])
            d = (q - p).normalized()
            side = d.cross(Vector((0, 1, 0))).normalized()
            size = 0.17 * math.sin(math.pi * (k - 6) / (len(path) - 6)) + 0.04
            for s in (-1, 1):
                tip = p + side * s * size + d * size * 0.7 + Vector((0, -size * 0.35, 0))
                tip.x = min(tip.x, 4.14)
                tip.z = min(tip.z, 3.54)
                mid = p.lerp(tip, 0.45) + d * 0.025
                mesh_obj("leaflet", [tuple(p), tuple(mid), tuple(tip), tuple(p.lerp(tip, 0.45) - d * 0.012)],
                         [(0, 1, 2, 3)], "leaf", smooth=False, recalc=False)


def button_stand():
    """The red button, on a fluted pedestal beside the balcony doors."""
    x, z = 1.38, -2.72
    lathe("ped", [(0.0, 0), (0.23, 0), (0.23, 0.04), (0.19, 0.055), (0.16, 0.09), (0.105, 0.14), (0.095, 0.82),
                  (0.12, 0.86), (0.17, 0.9), (0.2, 0.93), (0.205, 0.975), (0.0, 0.975)], (x, 0, z), "walnut",
          seg=48)
    for k in range(12):
        a = TAU * k / 12
        tube("flute", [(x + 0.102 * math.cos(a), 0.18, z + 0.102 * math.sin(a)),
                       (x + 0.096 * math.cos(a), 0.78, z + 0.096 * math.sin(a))], 0.012, "walnut", sides=6)
    for r, y, t in ((0.207, 0.952, 0.012), (0.232, 0.04, 0.01), (0.112, 0.84, 0.012)):
        tube("ped_ring", [(x + r * math.cos(TAU * i / 56), y, z + r * math.sin(TAU * i / 56)) for i in range(57)], t,
             "brass", sides=8, caps=False)
    cylinder("btn_plate", (x, 0.985, z), 0.165, 0.02, "brass", seg=56, bevel=0.006)
    lathe("btn_collar", [(0.115, 0), (0.112, 0.035), (0.092, 0.045), (0.086, 0.01)], (x, 0.995, z), "brass", seg=48)
    cap = lathe("button", [(0.082, 0.0), (0.082, 0.032), (0.075, 0.052), (0.055, 0.066), (0.03, 0.073), (0.0, 0.075)],
                (x, 1.012, z), "button_red", seg=48, sharp_deg=55)
    dyn(cap, "button", (x, 1.012, z))
    # sign on a little brass arm, tilted towards the room
    quad_uv("plaque_call", [(x - 0.16, 0.73, z + 0.185), (x + 0.16, 0.73, z + 0.185), (x + 0.16, 0.85, z + 0.145),
                            (x - 0.16, 0.85, z + 0.145)], "plaque")
    box("plaque_back", (x, 0.79, z + 0.155), (0.34, 0.135, 0.012), "brass", bevel=0.004,
        rot=(math.radians(-18), 0, 0))
    box("plaque_arm", (x, 0.79, z + 0.12), (0.04, 0.03, 0.07), "brass")
    # the wire that runs from the button out to the horn on the balcony
    tube("wire", catmull([(x + 0.19, 0.03, z), (x + 0.34, 0.015, z - 0.2), (x + 0.2, 0.015, z - 0.62),
                          (0.99, 0.06, ZW + 0.04), (0.99, 0.02, ZW - 0.32), (1.75, 0.02, -4.6),
                          (2.02, 0.02, -5.6), (2.05, 0.5, -5.77), (2.05, 1.1, -5.83)], 8), 0.008, "black", sides=5)


# ---------------------------------------------------------------- balcony
def balcony():
    zf = ZW - WALL
    box("bal_floor", (0, -0.12, (zf + BAL_Z) / 2), (9.0, 0.24, zf - BAL_Z), "stone", bevel=0.02)
    for x in range(-4, 5):
        box("bal_joint", (x * 0.9, 0.002, (zf + BAL_Z) / 2), (0.012, 0.004, zf - BAL_Z - 0.3), "iron")
    baluster = [(0.0, 0), (0.075, 0), (0.075, 0.07), (0.035, 0.11), (0.05, 0.2), (0.088, 0.32), (0.065, 0.45),
                (0.028, 0.64), (0.042, 0.79), (0.07, 0.83), (0.07, 0.9), (0.0, 0.9)]
    zr = BAL_Z + 0.16
    xs = 4.35

    def run(a, b, fixed_axis, fixed):
        length = b - a
        n = int(length / 0.27)
        for i in range(n + 1):
            u = a + length * i / n
            p = (u, 0.06, fixed) if fixed_axis == "z" else (fixed, 0.06, u)
            lathe("baluster", baluster, p, "stone", seg=14)

    run(-xs + 0.3, xs - 0.3, "z", zr)
    run(zr + 0.3, zf - 0.15, "x", -xs)
    run(zr + 0.3, zf - 0.15, "x", xs)
    box("bal_plinth_f", (0, 0.035, zr), (2 * xs + 0.2, 0.07, 0.24), "stone", bevel=0.012)
    box("bal_rail_f", (0, 1.01, zr), (2 * xs + 0.28, 0.11, 0.28), "stone", bevel=0.035, seg=3)
    for s in (-1, 1):
        box("bal_plinth_s", (s * xs, 0.035, (zr + zf) / 2), (0.24, 0.07, zf - zr), "stone", bevel=0.012)
        box("bal_rail_s", (s * xs, 1.01, (zr + zf) / 2), (0.28, 0.11, zf - zr), "stone", bevel=0.035, seg=3)
    for x in (-xs, 0, xs):
        if x != 0:
            box("bal_post", (x, 0.56, zr), (0.3, 1.0, 0.3), "stone", bevel=0.025)
            sphere("bal_ball", (x, 1.17, zr), 0.13, "stone", sub=3)

    snow_on_balcony(zf, zr, xs)
    telescope()
    bistro()
    horn()
    firs(xs)
    lanterns()
    string_lights()


def snow_strip(name, x0, x1, z, depth, y, height, seed, axis="x"):
    def pos(u, v):
        a = x0 + (x1 - x0) * u
        b = (0.5 - v if axis == "x" else v - 0.5) * depth  # keeps the front face up
        edge = math.sin(math.pi * v) ** 0.45
        ends = min(1.0, min(u, 1 - u) * (x1 - x0) / 0.12) ** 0.5
        h = height * (0.65 + 0.7 * noise.noise(Vector((a * 2.3, b * 6, seed)))) * edge * ends
        px = (a, y + h, z + b) if axis == "x" else (z + b, y + h, a)
        return px

    grid_surface(name, int(max(8, (x1 - x0) * 12)), 6, pos, "snow", sharp_deg=80, recalc=False)


def snow_on_balcony(zf, zr, xs):
    snow_strip("snow_rail", -xs + 0.18, 1.55, zr, 0.29, 1.064, 0.07, 1)
    snow_strip("snow_rail", 2.6, xs - 0.18, zr, 0.29, 1.064, 0.07, 2)
    for s in (-1, 1):
        snow_strip("snow_side", zr + 0.2, zf - 0.02, s * xs, 0.29, 1.064, 0.065, 3 + s, axis="z")

    # drifts over the floor, thinner along the path from the door
    def floor_snow(u, v):
        x = -4.2 + 8.4 * u
        z = zf - 0.02 - (zf - 0.02 - BAL_Z - 0.3) * v
        path = math.exp(-((x / 0.9) ** 2)) * math.exp(-((z + 4.3) / 1.0) ** 2)
        wall = math.exp(-((z - (BAL_Z + 0.3)) / 0.35) ** 2) * 0.05 + math.exp(-((abs(x) - 4.2) / 0.5) ** 2) * 0.05
        n = noise.noise(Vector((x * 1.4, z * 1.4, 4))) * 0.5 + noise.noise(Vector((x * 5, z * 5, 9))) * 0.2
        h = (0.02 + wall + n * 0.03) * (1 - path * 0.75)
        return (x, max(0.004, h), z)

    grid_surface("snow_floor", 130, 36, floor_snow, "snow", sharp_deg=80, recalc=False)


def telescope():
    x, z = 3.25, -5.15
    apex = (x, 1.12, z)
    for a in (0.5, 0.5 + TAU / 3, 0.5 + 2 * TAU / 3):
        tube("tri_leg", [apex, (x + math.cos(a) * 0.38, 0.02, z + math.sin(a) * 0.38)], 0.02, "walnut")
        sphere("tri_foot", (x + math.cos(a) * 0.38, 0.03, z + math.sin(a) * 0.38), 0.025, "brass", sub=2)
    sphere("tri_head", apex, 0.055, "brass", sub=2)
    d = Vector((-0.45, 0.3, -1)).normalized()
    c = Vector((x, 1.23, z))
    a, b = c - d * 0.36, c + d * 0.46
    tube("scope", [tuple(a), tuple(b)], 0.055, "brass", sides=24, radii=[0.042, 0.062])
    for t, r in ((0.0, 0.05), (0.42, 0.06), (0.98, 0.07)):
        p = a.lerp(b, t)
        tube("scope_ring", [tuple(p - d * 0.018), tuple(p + d * 0.018)], r, "walnut", sides=24)
    tube("eyepiece", [tuple(a - d * 0.09), tuple(a)], 0.022, "black", sides=16)


def bistro():
    cx, cz = -3.05, -4.95
    cylinder("bt_top", (cx, 0.72, cz), 0.3, 0.025, "iron", seg=40, bevel=0.008)
    tube("bt_stem", [(cx, 0.03, cz), (cx, 0.71, cz)], 0.022, "iron")
    for k in range(3):
        a = TAU * k / 3
        tube("bt_foot", catmull([(cx, 0.24, cz), (cx + math.cos(a) * 0.14, 0.09, cz + math.sin(a) * 0.14),
                                 (cx + math.cos(a) * 0.27, 0.02, cz + math.sin(a) * 0.27)], 6), 0.015, "iron")
    # a cup of something hot
    lathe("cup", [(0.0, 0), (0.03, 0), (0.042, 0.075), (0.037, 0.075), (0.028, 0.012), (0.0, 0.012)],
          (cx + 0.08, 0.733, cz + 0.05), "linen", seg=20)
    cylinder("saucer", (cx + 0.08, 0.737, cz + 0.05), 0.065, 0.008, "linen", seg=28)
    for chx, chz, turn in ((-3.72, -4.75, 1.2), (-2.4, -5.0, -1.3)):
        ca, sa = math.cos(turn), math.sin(turn)

        def at(lx, y, lz):
            return (chx + lx * ca + lz * sa, y, chz - lx * sa + lz * ca)

        cylinder("ic_seat", at(0, 0.45, 0), 0.21, 0.025, "iron", seg=32, bevel=0.008)
        cushion("ic_pad", at(0, 0.485, 0), (0.34, 0.07, 0.34), "velvet_blue", puff=2.0, rot_y=turn, pinch=5)
        for lx in (-0.15, 0.15):
            tube("ic_fleg", [at(lx, 0.44, 0.13), at(lx * 1.2, 0.01, 0.18)], 0.012, "iron")
            tube("ic_bleg", [at(lx * 1.2, 0.01, -0.2), at(lx, 0.45, -0.15), at(lx, 0.9, -0.2)], 0.012, "iron")
        tube("ic_back", [at(0.15 * math.cos(a), 0.9 + 0.09 * math.sin(a), -0.2)
                         for a in [math.pi - math.pi * i / 14 for i in range(15)]], 0.012, "iron")
        for s in (-1, 1):
            tube("ic_curl", [at(s * (0.065 - 0.05 * math.cos(t)), 0.72 + 0.05 * math.sin(t) * (1 - t / 14), -0.19)
                             for t in [i * 0.45 for i in range(14)]], 0.007, "iron", sides=5)
            tube("ic_scroll", [at(s * 0.015, 0.5, -0.17), at(s * 0.03, 0.72, -0.19), at(s * 0.015, 0.94, -0.2)],
                 0.007, "iron", sides=5)


def horn():
    """The brass whale-horn mounted on the balustrade, pointed at the sky."""
    x, z = 2.07, -5.84
    cylinder("horn_base", (x, 1.1, z), 0.1, 0.07, "iron", seg=24, bevel=0.012)
    path = catmull([(x, 1.12, z), (x, 1.34, z), (x - 0.03, 1.47, z - 0.08), (x - 0.09, 1.56, z - 0.24)], 10)
    n = len(path)
    tube("horn_pipe", path, 0.035, "brass", sides=20, caps=False,
         radii=[0.033 + 0.05 * (i / (n - 1)) ** 2 for i in range(n)])
    profile = [(0.08, 0), (0.1, 0.1), (0.135, 0.2), (0.19, 0.29), (0.28, 0.36), (0.36, 0.385), (0.375, 0.395)]
    bell = lathe("horn_bell", profile, (x - 0.09, 1.56, z - 0.24), "brass", seg=48)
    d = Vector((-0.24, 0.55, -0.8)).normalized()
    bell.rotation_euler = Vector((0, 0, 1)).rotation_difference(Vector(to_b(d))).to_euler()
    for t in (0.35, 0.65):
        k = int(t * (n - 1))
        tube("horn_ring", [path[k - 1], path[k + 1]], 0.052, "brass", sides=20)


def firs(xs):
    r = rng(31)
    for x, z, s in ((-4.02, -5.5, 1.0), (4.0, -4.15, 0.85), (-4.05, -4.1, 0.7)):
        lathe("tub", [(0.0, 0), (0.14, 0), (0.19, 0.28), (0.2, 0.3), (0.0, 0.29)], (x, 0.0, z), "terracotta", seg=24)
        cylinder("trunk", (x, 0.36, z), 0.03 * s, 0.14, "log", seg=10)
        layers = 6
        for i in range(layers):
            y = 0.36 + i * 0.17 * s
            rad = (0.34 - i * 0.045) * s
            h = 0.3 * s
            phase = r.random() * TAU
            lathe("fir", [(rad, y), (rad * 0.55, y + h * 0.45), (0.015, y + h)], (x, 0, z), "pine", seg=28,
                  wobble=lambda a, k, p=phase: 1 + 0.16 * math.sin(a * 11 + p) + 0.05 * math.sin(a * 23), sharp_deg=60)
            lathe("fir_snow", [(rad * 0.62, y + h * 0.43), (rad * 0.3, y + h * 0.75), (0.012, y + h * 1.03)],
                  (x, 0, z), "snow", seg=28, wobble=lambda a, k, p=phase: 1 + 0.2 * math.sin(a * 7 + p))
        for i in range(34):
            t = i / 34
            a = t * TAU * 4.3
            y = 0.42 + t * 0.95 * s
            rad = (0.33 - t * 0.27) * s
            sphere("glow_fairy", (x + rad * math.cos(a), y, z + rad * math.sin(a)), 0.011, "glow_fairy", sub=1)


def lantern(x, y, z, s=1.0):
    box("ln_base", (x, y + 0.015 * s, z), (0.17 * s, 0.03 * s, 0.17 * s), "iron", bevel=0.005)
    for dx in (-0.07, 0.07):
        for dz in (-0.07, 0.07):
            box("ln_post", (x + dx * s, y + 0.14 * s, z + dz * s), (0.014 * s, 0.23 * s, 0.014 * s), "iron")
    lathe("ln_roof", [(0.135 * s, 0.25 * s), (0.04 * s, 0.33 * s), (0.015 * s, 0.34 * s), (0.0, 0.34 * s)],
          (x, y, z), "iron", seg=4)
    ring = [(x + 0.035 * s * math.cos(TAU * i / 20), y + 0.365 * s + 0.035 * s * math.sin(TAU * i / 20), z)
            for i in range(21)]
    tube("ln_ring", ring, 0.005 * s, "iron", sides=5, caps=False)
    cylinder("ln_candle", (x, y + 0.075 * s, z), 0.028 * s, 0.09 * s, "linen", seg=14)
    sphere("glow_flame", (x, y + 0.14 * s, z), 0.015 * s, "glow_flame", sub=2, scale=(0.8, 1.9, 0.8))


def lanterns():
    lantern(-1.25, 0.02, -4.08)
    lantern(1.3, 0.02, -4.1, 0.8)
    lantern(-4.35, 1.14, -5.05, 0.9)


def string_lights():
    zf = ZW - WALL - 0.06
    spans = ((-4.4, -1.5), (-1.5, 1.5), (1.5, 4.4))
    for a, b in spans:
        pts = [(a + (b - a) * t, 3.62 - math.sin(math.pi * t) * 0.24, zf - 0.04) for t in [i / 16 for i in range(17)]]
        tube("cable", pts, 0.006, "black", sides=4)
        for i in range(1, 16, 2):
            x, y, z = pts[i]
            cylinder("socket", (x, y - 0.02, z), 0.012, 0.035, "black", seg=8)
            sphere("glow_fairy", (x, y - 0.062, z), 0.027, "glow_fairy", sub=2, scale=(1, 1.25, 1))


def build():
    shell()
    mouldings()
    windows()
    curtains()
    fireplace()
    rug()
    bed()
    armchair()
    champagne_table()
    floor_lamp()
    moon_lamp()
    sconces()
    entry_door()
    bookshelf()
    gramophone()
    desk()
    plant()
    button_stand()
    balcony()
