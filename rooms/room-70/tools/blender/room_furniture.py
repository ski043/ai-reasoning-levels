"""Bed, desk, stove, seats, lamps: the large pieces."""
import math

import numpy as np

from kit import *
from room_shell import CENTRE, PANEL, face_towards

B = dict(atlas="B")


# ------------------------------------------------------------------ bed

def pillow(name, w, h, mat, pressure=4.0, res=26, **tags):
    """Two sewn sheets blown up by the cloth solver. Lies in the XZ plane, centred."""
    n, m = res, max(6, int(res * h / w))
    verts, faces, uvs = [], [], []
    for side in (1, -1):
        base = len(verts)
        for j in range(m + 1):
            for i in range(n + 1):
                u, v = i / n, j / m
                bulge = 0.02 * (math.sin(math.pi * u) * math.sin(math.pi * v)) ** 0.5
                verts.append(((u - 0.5) * w, side * bulge, (v - 0.5) * h))
                uvs.append((u * w + (0 if side > 0 else w), v * h))
        for j in range(m):
            for i in range(n):
                a = base + j * (n + 1) + i
                f = (a, a + n + 1, a + n + 2, a + 1)
                faces.append(f if side > 0 else f[::-1])
    obj = from_pydata(name, verts, faces, mat, uvs, **B, **tags)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(obj.data)
    bm.free()
    simulate_cloth(obj, [], frames=38, pressure=pressure, stiffness=14, bending=0.15, mass=0.25, shrink=-0.02, gravity=0.0, quality=8)
    subdivide(obj, 1)
    decimate(obj, 0.55)
    return obj


def tufted(name, w, h, depth, mat, nx, ny, **tags):
    """Deep-buttoned upholstery in the XY plane, front towards +Z."""
    def fn(u, v):
        x, y = u * nx, v * ny
        best = 9
        for j in range(int(y) - 1, int(y) + 3):
            off = 0.5 if j % 2 else 0.0
            for i in range(int(x) - 1, int(x) + 3):
                best = min(best, math.hypot((x - i - off), (y - j) * 0.85))
        d1 = abs(((x + y * 0.5) % 1.0) - 0.5)
        d2 = abs(((x - y * 0.5) % 1.0) - 0.5)
        crease = min(0.5 - d1, 0.5 - d2)
        z = depth * (0.35 + 0.65 * smoothstep(0, 0.55, best)) - 0.012 * math.exp(-(crease / 0.05) ** 2)
        e = min(u * w, (1 - u) * w, v * h, (1 - v) * h)
        z *= smoothstep(-0.004, 0.05, e) ** 0.6
        return ((u - 0.5) * w, v * h, z)

    o = surface(name, fn, nx * 14, ny * 14, mat, **B, **tags)
    face_towards(o, (0, h / 2, 5))
    buttons = []
    for j in range(1, ny):
        off = 0.5 if j % 2 else 0.0
        for i in range(0, nx + 1):
            x = (i + off) / nx
            if 0.02 < x < 0.98:
                buttons.append(lathe(f"{name}_btn{i}{j}", [(0.012, -0.004), (0.011, 0.003), (0.006, 0.0065), (0, 0.0072)], mat, 10, ((x - 0.5) * w, j / ny * h, depth * 0.36), axis="z", **B, **tags))
    return [o, *buttons]


def build_bed():
    """Headboard on the left wall. Local frame: head towards -Z; then turned."""
    parts = []
    w, l = 1.86, 2.1
    # headboard: walnut frame with an arched, buttoned panel
    arch = lambda x: 1.18 + 0.2 * math.cos(x / (w / 2 + 0.06) * math.pi / 2) ** 0.8 if abs(x) < w / 2 + 0.06 else 1.18
    pts = [(-w / 2 - 0.05, 0.0)] + [(x, arch(x)) for x in np.linspace(-w / 2 - 0.05, w / 2 + 0.05, 40)] + [(w / 2 + 0.05, 0.0)]
    prof = [(0, 0), (0, 0.055), (-0.01, 0.07), (-0.03, 0.075), (-0.055, 0.066), (-0.07, 0.045), (-0.075, 0.0)]
    f = sweep("headboard_frame", pts, prof, "walnut", ux=(1, 0, 0), uy=(0, 1, 0), un=(0, 0, 1), **B)
    face_towards(f, (0, 0.8, 5))
    parts.append(f)
    # back plate
    v = [(x, y, 0.0) for x, y in pts]
    parts.append(from_pydata("headboard_back", [(p[0], p[1], 0.012) for p in v], [list(range(len(v)))[::-1]], "walnut", smooth=False, **B))
    face_towards(parts[-1], (0, 1, 5))
    top = tufted("headboard_tuft", w - 0.06, 1.0, 0.075, "velvet_red", 9, 5)
    for o in top:  # stretch the upper edge into the arch
        for vert in o.data.vertices:
            k = smoothstep(0.55, 1.0, vert.co.y)
            vert.co.y += (arch(vert.co.x) - 1.075 - 0.02) * k
        move(o, 0, 0.0 + 0.045, 0.012)
    parts += top
    for s in (-1, 1):
        parts.append(lathe(f"bed_finial{s}", [(0, 0), (0.03, 0), (0.03, 0.01), (0.015, 0.02), (0.034, 0.05), (0.034, 0.065), (0.02, 0.09), (0, 0.098)], "brass", 32, (s * (w / 2 + 0.012), 1.2, 0.036), soft=True))
    # frame and feet
    parts.append(box("bed_rail_l", (0.045, 0.2, l), (-w / 2 - 0.01, 0.27, l / 2 + 0.03), "walnut", 0.008, **B))
    parts.append(box("bed_rail_r", (0.045, 0.2, l), (w / 2 + 0.01, 0.27, l / 2 + 0.03), "walnut", 0.008, **B))
    parts.append(box("bed_foot", (w + 0.12, 0.42, 0.055), (0, 0.33, l + 0.05), "walnut", 0.012, **B))
    f = sweep("bed_foot_panel", rect_path(w - 0.1, 0.24), [(-o, t * 1.3) for o, t in PANEL], "walnut", origin=(0, 0.35, l + 0.078), ux=(1, 0, 0), uy=(0, 1, 0), un=(0, 0, 1), closed=True, **B)
    face_towards(f, (0, 0.3, 9))
    parts.append(f)
    for sx in (-1, 1):
        parts.append(lathe(f"bed_leg{sx}", [(0.0, 0.0), (0.022, 0.0), (0.03, 0.03), (0.02, 0.05), (0.036, 0.09), (0.036, 0.13)], "walnut", 28, (sx * (w / 2), 0, l + 0.05), **B, soft=True))
        parts.append(lathe(f"bed_post{sx}", [(0.034, 0.0), (0.034, 0.02), (0.022, 0.03), (0.04, 0.065), (0.03, 0.1), (0, 0.108)], "walnut", 36, (sx * (w / 2 + 0.03), 0.54, l + 0.05), **B, soft=True))

    mattress = box("mattress", (w - 0.04, 0.26, l - 0.04), (0, 0.44, l / 2 + 0.04), "linen", 0.06, 5, **B)
    parts.append(mattress)

    # the solver works in the local frame, floor at y = 0
    ground = box("tmp_floor", (6, 0.1, 6), (0, -0.05, 1), "linen", 0)
    OBJECTS.remove(ground)
    railbox = box("tmp_rails", (w + 0.075, 0.38, l + 0.02), (0, 0.19, l / 2 + 0.05), "linen", 0.02)
    OBJECTS.remove(railbox)
    footbox = box("tmp_foot", (w + 0.14, 0.56, 0.075), (0, 0.29, l + 0.05), "linen", 0.02)
    OBJECTS.remove(footbox)

    # duvet: two sheets with a little air between them
    nx, nz, dw, dl = 74, 50, 2.44, 1.52
    verts, faces, uvs = [], [], []
    for side in (1, -1):
        base = len(verts)
        for j in range(nz + 1):
            for i in range(nx + 1):
                u, v2 = i / nx, j / nz
                puff = 0.018 * min(1, 14 * min(u, 1 - u, v2, 1 - v2))
                verts.append(((u - 0.5) * dw, 0.66 + side * puff + 0.012 * noise3(u * 5, v2 * 5, 3), 0.56 + v2 * dl))
                uvs.append((u * dw, v2 * dl + (0 if side > 0 else dl)))
        for j in range(nz):
            for i in range(nx):
                a = base + j * (nx + 1) + i
                f = (a, a + nx + 1, a + nx + 2, a + 1)
                faces.append(f if side > 0 else f[::-1])
    duvet = from_pydata("duvet", verts, faces, "duvet", uvs, **B)
    bm = bmesh.new()
    bm.from_mesh(duvet.data)
    hidden = bm.faces.layers.int.new("hidden")
    bm.faces.ensure_lookup_table()
    for j in range(2, nz - 2):
        for i in range(2, nx - 2):
            bm.faces[nx * nz + j * nx + i][hidden] = 1
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(duvet.data)
    bm.free()
    simulate_cloth(duvet, [mattress, railbox, footbox, ground], frames=64, pressure=0.55, stiffness=9, bending=0.25, mass=0.35, thickness=0.012, shrink=-0.035, quality=9)
    # nobody sees the lower sheet except at the hem, and in some places it would come through the upper one
    bm = bmesh.new()
    bm.from_mesh(duvet.data)
    hidden = bm.faces.layers.int["hidden"]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[hidden]], context="FACES")
    bm.to_mesh(duvet.data)
    bm.free()
    subdivide(duvet, 1)
    decimate(duvet, 0.42)
    duvet["param_uv"] = 0  # the reduction leaves triangles across the seam of the two sheets
    parts.append(duvet)

    # a green wool throw across the foot
    n1, n2, tl = 110, 24, 0.58
    hang, half, high = 0.3, w / 2 + 0.09, 0.8

    def arc(u, v):  # from the left side over the bed to the right side, laid down not quite straight
        run = u * (2 * half + 2 * hang) + 0.05 * (v - 0.5)
        zz = 1.36 + v * tl + 0.09 * (u - 0.5) + 0.012 * math.sin(u * 9)
        if run < hang:
            return (-half, high - hang + run, zz)
        if run > hang + 2 * half:
            return (half, high - (run - hang - 2 * half), zz)
        return (run - hang - half, high + 0.05 * math.sin(math.pi * (run - hang) / (2 * half)), zz)

    throw = surface("throw", arc, n1, n2, "wool", **B)
    face_towards(throw, (0, 9, 1.5))
    m = throw.modifiers.new("hug", "SHRINKWRAP")
    m.target, m.wrap_method, m.wrap_mode, m.offset = duvet, "NEAREST_SURFACEPOINT", "OUTSIDE_SURFACE", 0.02
    m = throw.modifiers.new("relax", "SMOOTH")
    m.factor, m.iterations = 0.5, 6
    m = throw.modifiers.new("hug2", "SHRINKWRAP")
    m.target, m.wrap_method, m.wrap_mode, m.offset = duvet, "NEAREST_SURFACEPOINT", "OUTSIDE", 0.016
    apply_modifiers(throw)
    for vert in throw.data.vertices:  # soft folds of its own
        vert.co.y += 0.007 * noise3(vert.co.x * 7, vert.co.z * 9, 5) + 0.004 * math.sin(vert.co.z * 60 + 2 * noise3(vert.co.x * 4, 0, 2))
    edge = [v.co.copy() for v in throw.data.vertices]
    fringe = []
    for j in range(n2 + 1):  # fringe on both short ends
        for end in (0, n1):
            a, b = edge[j * (n1 + 1) + end], edge[j * (n1 + 1) + (1 if end == 0 else n1 - 1)]
            d = (a - b).normalized()
            for q in (-0.006, 0.006):
                o = Vector((0, 0, q))
                fringe.append(tube(f"fringe{j}{end}{q}", [a + o, a + o + d * 0.03 + Vector((0, -0.008, 0)), a + o + d * 0.045 + Vector((0, -0.045, q))], 0.0032, "wool", 5, **B))
    thicken(throw, 0.009, 0)
    parts += [throw, *fringe]
    for t in (ground, railbox, footbox):
        bpy.data.objects.remove(t)

    # pillows
    specs = [
        ("pillow_a", 0.78, 0.52, "linen", -0.46, 0.76, 0.27, -1.08, 0.03),
        ("pillow_b", 0.78, 0.52, "linen", 0.45, 0.755, 0.27, -1.06, -0.04),
        ("pillow_c", 0.66, 0.42, "duvet", -0.42, 0.74, 0.47, -0.92, -0.05),
        ("pillow_d", 0.66, 0.42, "duvet", 0.43, 0.735, 0.46, -0.94, 0.06),
        ("cushion", 0.42, 0.42, "velvet_green", 0.05, 0.745, 0.64, -0.86, 0.1),
    ]
    for name, pw, ph, mat, x, y, z, tilt, roll in specs:
        p = pillow(name, pw, ph, mat, pressure=5.0 if name != "cushion" else 6.5)
        p["node"], p["loose"] = name, 1
        move(p, x, y, z, rx=-tilt, rz=roll)
        parts.append(p)

    # an open book, face down, where somebody stopped reading
    book = [box("bed_book_spine", (0.02, 0.005, 0.2), (0, 0.0015, 0), "leather_red", 0.002, node="bed_book", loose=1, **B)]
    move(book[0], -0.35, 0.662, 1.02, ry=0.5)
    for s in (-1, 1):
        b = box(f"bed_book_cover{s}", (0.13, 0.004, 0.2), (s * 0.067, 0.0, 0), "leather_red", 0.0015, node="bed_book", loose=1, **B)
        q = box(f"bed_book_pages{s}", (0.12, 0.016, 0.19), (s * 0.064, -0.011, 0), "paper", 0.003, node="bed_book", loose=1, **B)
        for o in (b, q):
            move(o, rz=-s * 0.2)
            move(o, -0.35, 0.662, 1.02, ry=0.5)
            book.append(o)
    settle(book, duvet, 0.004)
    parts += book
    # head to the left wall (x = -3.6): local -Z -> world -X
    group(parts, ry=math.pi / 2)
    group(parts, x=-3.585, z=0.1)


def build_nightstands():
    for s, z in ((-1, -1.18), (1, 1.38)):
        a = []
        a.append(box(f"ns_top{s}", (0.46, 0.028, 0.46), (0, 0.585, 0), "walnut", 0.008, **B))
        a.append(box(f"ns_body{s}", (0.42, 0.2, 0.41), (0, 0.47, 0), "walnut", 0.004, grain="z", **B))
        a.append(box(f"ns_drawer{s}", (0.012, 0.15, 0.36), (0.213, 0.47, 0), "walnut", 0.005, grain="z", **B))
        a.append(box(f"ns_shelf{s}", (0.4, 0.018, 0.39), (0, 0.17, 0), "walnut", 0.005, **B))
        a.append(lathe(f"ns_knob{s}", [(0, 0), (0.006, 0), (0.006, 0.01), (0.013, 0.018), (0.012, 0.026), (0, 0.03)], "brass", 26, (0.219, 0.47, 0), axis="x", soft=True))
        for sx in (-1, 1):
            for sz in (-1, 1):
                a.append(lathe(f"ns_leg{s}{sx}{sz}", [(0, 0), (0.012, 0), (0.02, 0.36), (0.021, 0.4)], "walnut", 14, (sx * 0.185, 0, sz * 0.18), **B, soft=True))
        # lamp: brass stem, pleated shade
        lx, lz = -0.03, -0.02 * s
        a.append(lathe(f"bl_foot{s}", [(0, 0), (0.075, 0), (0.078, 0.008), (0.066, 0.016), (0.03, 0.026), (0.014, 0.05), (0.02, 0.075), (0.03, 0.1), (0.02, 0.13), (0.009, 0.15), (0.009, 0.27), (0.016, 0.275), (0.016, 0.3), (0, 0.302)], "brass", 32, (lx, 0.599, lz), soft=True))

        def shade(u, v, lx=lx, lz=lz):
            ang = 2 * math.pi * u
            r = (0.165 - 0.07 * v) * (1 + 0.016 * math.cos(ang * 44))
            return (lx + r * math.cos(ang), 0.599 + 0.265 + 0.2 * v, lz - r * math.sin(ang))

        a.append(surface(f"bl_shade{s}", shade, 264, 4, "shade", light="lamps"))
        face_towards(a[-1], (lx, 0.95, lz))
        a[-1].data.flip_normals()
        for y, r in ((0.265, 0.1665), (0.465, 0.0965)):
            a.append(tube(f"bl_trim{s}{y}", [(lx + r * math.cos(t), 0.599 + y, lz + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 48, endpoint=False)], 0.004, "gold_cord", 6, closed=True, **B))
        a.append(lathe(f"bl_bulb{s}", [(0, 0), (0.012, 0), (0.028, 0.035), (0.026, 0.055), (0, 0.072)], "bulb", 16, (lx, 0.9, lz), light="lamps"))
        group(a, x=-3.35, z=z)


# ------------------------------------------------------------------ desk side

def build_desk():
    """Right wall, z -1.55..0.25. Built facing +Z, then turned to face -X."""
    a = []
    W, D, HT = 1.8, 0.7, 0.76
    a.append(box("desk_top", (W, 0.034, D), (0, HT - 0.017, 0), "walnut", 0.009, 3, **B))
    a.append(box("desk_inset", (W - 0.34, 0.002, D - 0.22), (0, HT + 0.0006, 0.01), "leather_green", 0.0008, **B))
    f = sweep("desk_inset_gold", rect_path(W - 0.37, D - 0.25), [(0, 0), (0.0, 0.0012), (0.006, 0.0012), (0.006, 0)], "gold_leaf", origin=(0, HT + 0.0012, 0.01), ux=(1, 0, 0), uy=(0, 0, 1), un=(0, 1, 0), closed=True, **B)
    face_towards(f, (0, 9, 0))
    a.append(f)
    a.append(box("desk_apron", (W - 0.06, 0.13, D - 0.06), (0, HT - 0.1, 0), "walnut", 0.004, **B))
    for s in (-1, 1):
        a.append(box(f"desk_ped{s}", (0.4, 0.56, D - 0.07), (s * (W / 2 - 0.24), 0.36, 0), "walnut", 0.006, grain="y", **B))
        for k in range(3):
            y = 0.19 + 0.17 * k
            a.append(box(f"desk_drawer{s}{k}", (0.34, 0.15, 0.014), (s * (W / 2 - 0.24), y, D / 2 - 0.03), "walnut", 0.005, **B))
            x = s * (W / 2 - 0.24)
            a.append(tube(f"desk_pull{s}{k}", [(x - 0.035, y, D / 2 - 0.022), (x - 0.034, y - 0.002, D / 2), (x - 0.02, y - 0.012, D / 2 + 0.006), (x + 0.02, y - 0.012, D / 2 + 0.006), (x + 0.034, y - 0.002, D / 2), (x + 0.035, y, D / 2 - 0.022)], 0.0045, "brass", 8))
        for sz in (-1, 1):
            a.append(lathe(f"desk_leg{s}{sz}", [(0, 0), (0.014, 0), (0.024, 0.03), (0.016, 0.045), (0.026, 0.085)], "walnut", 18, (s * (W / 2 - 0.24) + 0.15 * s, 0, sz * (D / 2 - 0.09)), **B, soft=True))
            a.append(lathe(f"desk_leg2{s}{sz}", [(0, 0), (0.014, 0), (0.024, 0.03), (0.016, 0.045), (0.026, 0.085)], "walnut", 18, (s * (W / 2 - 0.24) - 0.15 * s, 0, sz * (D / 2 - 0.09)), **B, soft=True))
    a.append(box("desk_drawer_mid", (0.86, 0.085, 0.014), (0, HT - 0.1, D / 2 - 0.028), "walnut", 0.005, **B))
    a.append(lathe("desk_knob", [(0, 0), (0.007, 0), (0.007, 0.01), (0.014, 0.018), (0.013, 0.026), (0, 0.03)], "brass", 26, (0, HT - 0.1, D / 2 - 0.021), axis="z", soft=True))

    # banker's lamp, back left
    lx, lz = -0.62, -0.17
    a.append(lathe("dl_foot", [(0, 0), (0.095, 0), (0.098, 0.01), (0.085, 0.02), (0.05, 0.028), (0.02, 0.04), (0.012, 0.06), (0.012, 0.1), (0.02, 0.115), (0.012, 0.13), (0.01, 0.34), (0, 0.342)], "brass", 32, (lx, HT, lz), soft=True))
    a.append(tube("dl_arm", [(lx, HT + 0.33, lz), (lx, HT + 0.37, lz + 0.01), (lx, HT + 0.392, lz + 0.05), (lx, HT + 0.385, lz + 0.09)], 0.007, "brass", 10))

    def lampshade(u, v):
        t = math.pi * (0.06 + 0.9 * v)
        x = (u - 0.5) * 0.3
        e = 1 - 0.18 * abs(2 * u - 1) ** 6
        return (lx + x, HT + 0.33 + 0.062 * math.sin(t) * e, lz + 0.09 - 0.085 * math.cos(t) * e)

    a.append(surface("dl_shade", lampshade, 30, 18, "glass_green", light="desk"))
    face_towards(a[-1], (lx, HT + 2, lz + 0.09))
    a.append(tube("dl_bulb", [(lx - 0.1, HT + 0.35, lz + 0.09), (lx + 0.1, HT + 0.35, lz + 0.09)], 0.013, "bulb", 12, light="lamps"))
    a.append(tube("dl_chain", [(lx + 0.09, HT + 0.34, lz + 0.12), (lx + 0.09, HT + 0.26, lz + 0.12)], 0.0015, "brass", 5))
    a.append(lathe("dl_pull", [(0, 0), (0.006, 0.004), (0.006, 0.01), (0, 0.016)], "brass", 10, (lx + 0.09, HT + 0.245, lz + 0.12)))

    # guest ledger, open
    for s in (-1, 1):
        def page(u, v, s=s):
            x = u * 0.215
            y = 0.012 + 0.026 * math.sin(math.pi * min(1, u * 1.05)) ** 0.8 * (1 - 0.45 * u) + 0.006 * (1 - u)
            return (s * (x + 0.002), HT + 0.004 + y, (v - 0.5) * 0.3)

        n = 16
        pg = surface(f"ledger_page{s}", page, n, 6, "canvas_ledger", **{"node": "ledger", "atlas": "B"})
        face_towards(pg, (0, 9, 0))
        # picture coordinates across the double page
        uv = pg.data.uv_layers["UVMap"].data
        for li, loop in enumerate(pg.data.loops):
            co = pg.data.vertices[loop.vertex_index].co
            uv[li].uv = (0.5 + co.x / 0.434, 0.5 - co.z / 0.3)
        blk = box(f"ledger_block{s}", (0.212, 0.018, 0.296), (s * 0.108, HT + 0.0135, 0), "paper", 0.003, node="ledger", **B)
        a += [pg, blk]
    a.append(box("ledger_cover", (0.452, 0.006, 0.318), (0, HT + 0.0045, 0), "leather_red", 0.002, node="ledger", **B))
    a.append(tube("ledger_ribbon", [(0.004, HT + 0.028, -0.14), (0.01, HT + 0.03, 0.05), (0.02, HT + 0.024, 0.15), (0.03, HT + 0.004, 0.19), (0.028, HT + 0.003, 0.24)], 0.0028, "velvet_red", 4, node="ledger", **B))
    for o in a[-6:]:
        move(o, 0.08, 0, 0.05)
    # pen in its stand
    a.append(lathe("pen_stand", [(0, 0), (0.045, 0), (0.047, 0.006), (0.04, 0.012), (0.014, 0.018), (0.012, 0.034), (0, 0.036)], "brass", 28, (0.42, HT, -0.15), soft=True))
    a.append(lathe("pen", [(0, 0), (0.0025, 0.012), (0.005, 0.03), (0.0062, 0.05), (0.0062, 0.13), (0.004, 0.155), (0, 0.157)], "bakelite", 14, (0, 0, 0), node="pen", loose=1, **B))
    move(a[-1], 0.42, HT + 0.022, -0.15, rz=-0.5, rx=0.18)
    # service bell
    a.append(lathe("bell_base", [(0, 0), (0.05, 0), (0.052, 0.006), (0.046, 0.012), (0, 0.013)], "bakelite", 32, (0.68, HT, 0.16), node="desk_bell", **B))
    a.append(lathe("bell_dome", [(0.046, 0.013), (0.047, 0.018), (0.043, 0.034), (0.03, 0.046), (0.012, 0.051), (0.0, 0.052)], "brass", 36, (0.68, HT, 0.16), node="desk_bell"))
    a.append(lathe("bell_pin", [(0.004, 0.05), (0.004, 0.06), (0.009, 0.062), (0.009, 0.066), (0, 0.068)], "brass", 16, (0.68, HT, 0.16), node="desk_bell"))
    a += telephone(0.62, HT, -0.12)
    a += mini_globe(-0.26, HT, -0.19)
    # room key with its tassel
    key = [tube("key_shaft", [(0, 0.006, 0), (0.062, 0.006, 0)], 0.0032, "brass", 8),
           tube("key_bow", [(-0.013 + 0.013 * math.cos(t), 0.006, 0.013 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)], 0.0032, "brass", 6, closed=True),
           box("key_bit", (0.012, 0.004, 0.014), (0.054, 0.006, 0.008), "brass", 0.001),
           box("key_tag", (0.075, 0.004, 0.036), (-0.09, 0.004, 0.02), "leather_red", 0.0015, **B),
           tube("key_cord", [(-0.024, 0.006, 0), (-0.04, 0.004, 0.012), (-0.055, 0.004, 0.018)], 0.0018, "gold_cord", 5, **B)]
    for o in key:
        o["node"], o["loose"] = "room_key", 1
    group(key, x=-0.36, y=HT, z=0.2, ry=0.5)
    a += key
    # stand it against the right wall
    group(a, ry=-math.pi / 2)
    group(a, x=3.6 - D / 2 - 0.02, z=-0.65)


def telephone(x, y, z):
    a = []
    prof = [(0.0, 0.0), (0.088, 0.0), (0.09, 0.012), (0.082, 0.03), (0.06, 0.075), (0.045, 0.1), (0.04, 0.108), (0.0, 0.11)]
    body = lathe("tel_body", prof, "bakelite", 40, (0, 0, 0), **B)
    for v in body.data.vertices:
        v.co.x *= 1.05
    a.append(body)
    dial = lathe("tel_dial", [(0.0, 0.006), (0.02, 0.006), (0.022, 0.004), (0.04, 0.004), (0.043, 0.0)], "ivory", 36, (0, 0, 0), axis="z", **B)
    ring = lathe("tel_ring", [(0.038, 0.004), (0.041, 0.008), (0.045, 0.006), (0.046, 0.0)], "brass", 36, (0, 0, 0), axis="z")
    holes = [lathe(f"tel_hole{k}", [(0.0055, 0.0052), (0.0, 0.0052)], "bakelite", 12, (0.031 * math.cos(1.0 + k * 0.55), 0.031 * math.sin(1.0 + k * 0.55), 0), axis="z", **B) for k in range(10)]
    collar = lathe("tel_collar", [(0.052, -0.034), (0.049, -0.004), (0.046, 0.0)], "bakelite", 36, (0, 0, 0), axis="z", **B)
    for o in (collar, dial, ring, *holes):
        move(o, 0, 0.056, 0.076, rx=-0.46)
        a.append(o)
    for s in (-1, 1):
        a.append(box(f"tel_cradle{s}", (0.02, 0.035, 0.05), (s * 0.045, 0.118, 0), "bakelite", 0.006, **B))
        a.append(tube(f"tel_fork{s}", [(s * 0.045, 0.13, -0.03), (s * 0.05, 0.15, -0.032)], 0.005, "brass", 8))
    hand = [(-0.095, 0.142, 0), (-0.085, 0.165, 0), (-0.05, 0.178, 0), (0, 0.182, 0), (0.05, 0.178, 0), (0.085, 0.165, 0), (0.095, 0.142, 0)]
    a.append(tube("tel_handle", hand, 0.0135, "bakelite", 14, taper=lambda t: 0.85 + 0.35 * math.sin(math.pi * t), node="handset", loose=1, **B))
    for s in (-1, 1):
        a.append(lathe(f"tel_cup{s}", [(0, 0), (0.027, 0), (0.03, 0.01), (0.022, 0.026), (0.012, 0.034), (0, 0.035)], "bakelite", 24, (s * 0.097, 0.117, 0), node="handset", loose=1, **B))
    a.append(tube("tel_cord", [(-0.08, 0.02, -0.02)] + [(-0.1 - 0.05 * t + 0.008 * math.cos(t * 60), 0.012 + 0.008 * math.sin(t * 60), -0.02 - 0.12 * t) for t in np.linspace(0, 1, 90)], 0.0026, "bakelite", 5, **B))
    group(a, x=x, y=y, z=z, ry=0.35)
    return a


def mini_globe(x, y, z):
    """The souvenir on the desk: a snow globe with this very hotel in it. The glass is added at run time."""
    n = dict(node="mini_globe")
    a = [lathe("mg_base", [(0, 0), (0.062, 0), (0.064, 0.008), (0.058, 0.014), (0.056, 0.024), (0.05, 0.032), (0.048, 0.04), (0.0, 0.041)], "walnut", 40, **n, **B, soft=True),
         lathe("mg_ring", [(0.049, 0.036), (0.052, 0.038), (0.052, 0.044), (0.048, 0.047), (0.046, 0.047)], "brass", 40, **n),
         lathe("mg_snow", [(0.0, 0.052), (0.02, 0.0515), (0.04, 0.048), (0.0475, 0.044)], "snow", 32, **n, **B)]
    s = 0.0022
    a.append(box("mg_hotel", (22 * s * 0.7, 9.5 * s, 11 * s * 0.8), (0, 0.051 + 4.7 * s, -0.008), "stucco", 0.0008, **n, **B))
    roof = from_pydata("mg_roof", [(-0.019, 0, -0.012), (0.019, 0, -0.012), (0.019, 0, 0.012), (-0.019, 0, 0.012), (-0.014, 0.012, 0), (0.014, 0.012, 0)], [(3, 2, 5, 4), (1, 0, 4, 5), (0, 3, 4), (2, 1, 5)], "snow", smooth=False, **n, **B)
    move(roof, 0, 0.051 + 9.4 * s, -0.008)
    a.append(roof)
    for i in range(6):
        for j in range(3):
            if i in (2, 3) and j == 2:
                continue
            a.append(quad(f"mg_win{i}{j}", (-0.0145 + i * 0.0051, 0.0545 + j * 0.0062, 0.0009), (0.0026, 0, 0), (0, 0.0034, 0), "fairy", light="fire", **n))
    a.append(quad("mg_suite", (-0.0022, 0.0545 + 2 * 0.0062, 0.0009), (0.0044, 0, 0), (0, 0.004, 0), "fairy", light="fire", **n))
    for k, (tx, tz, h) in enumerate(((-0.03, 0.012, 0.02), (0.031, 0.008, 0.024), (0.024, 0.024, 0.014), (-0.022, 0.028, 0.012), (-0.033, -0.012, 0.022), (0.034, -0.012, 0.018), (0.006, 0.034, 0.01))):
        yb = 0.049
        a.append(lathe(f"mg_tree{k}", [(0.0, 0), (h * 0.36, 0.0), (h * 0.2, h * 0.36), (h * 0.28, h * 0.34), (h * 0.12, h * 0.7), (h * 0.19, h * 0.68), (0, h * 1.15)], "fir", 9, (tx, yb, tz), **n, **B))
    group(a, x=x, y=y, z=z, ry=0.12)
    return a


def build_chair():
    n = dict(node="chair", loose=2)
    a = []
    for sx in (-1, 1):
        a.append(tube(f"ch_front{sx}", [(sx * 0.19, 0, 0.2), (sx * 0.195, 0.2, 0.195), (sx * 0.19, 0.44, 0.185)], 0.017, "walnut", 12, taper=lambda t: 0.7 + 0.45 * t, **n, **B))
        a.append(tube(f"ch_back{sx}", [(sx * 0.18, 0, -0.24), (sx * 0.185, 0.25, -0.2), (sx * 0.19, 0.46, -0.19), (sx * 0.19, 0.7, -0.215), (sx * 0.17, 0.92, -0.27)], 0.018, "walnut", 12, taper=lambda t: 0.75 + 0.35 * math.sin(math.pi * t), **n, **B))
        a.append(tube(f"ch_side{sx}", [(sx * 0.19, 0.17, 0.19), (sx * 0.185, 0.17, -0.205)], 0.009, "walnut", 8, **n, **B))
    a.append(tube("ch_stretch", [(-0.187, 0.17, 0), (0.187, 0.17, 0)], 0.009, "walnut", 8, **n, **B))
    a.append(box("ch_seat_frame", (0.43, 0.05, 0.42), (0, 0.44, 0), "walnut", 0.01, **n, **B))

    def seat(u, v):
        x, zz = (u - 0.5) * 2, (v - 0.5) * 2
        e = (1 - abs(x) ** 5) ** 0.5 * (1 - abs(zz) ** 5) ** 0.5
        return (x * 0.208, 0.463 + 0.055 * e + 0.004 * noise3(u * 6, v * 6, 2) * e, zz * 0.203)

    a.append(surface("ch_seat", seat, 30, 30, "velvet_green", **n, **B))
    face_towards(a[-1], (0, 9, 0))
    top = [(x, 0.92 + 0.045 * math.cos(x / 0.18 * math.pi / 2), -0.272 - 0.012 * math.cos(x / 0.18 * math.pi / 2)) for x in np.linspace(-0.18, 0.18, 20)]
    a.append(tube("ch_crest", top, 0.02, "walnut", 12, **n, **B))

    def back(u, v):
        x, t = (u - 0.5) * 2, v
        yy = 0.56 + 0.35 * t + 0.03 * math.cos(x * math.pi / 2) * t
        e = (1 - abs(x) ** 6) ** 0.5 * (1 - abs(2 * t - 1) ** 6) ** 0.5
        zc = -0.195 - 0.075 * ((yy - 0.46) / 0.46) ** 1.6
        return (x * 0.165, yy, zc + 0.032 * e)

    a.append(surface("ch_backpad", back, 26, 26, "velvet_green", **n, **B))
    face_towards(a[-1], (0, 0.7, 5))
    b2 = surface("ch_backpad_rear", lambda u, v: tuple(np.array(back(u, v)) * [1, 1, 1] - np.array([0, 0, 2 * (back(u, v)[2] - (-0.195 - 0.075 * ((back(u, v)[1] - 0.46) / 0.46) ** 1.6))]) * 0.6), 26, 26, "velvet_green", **n, **B)
    face_towards(b2, (0, 0.7, -5))
    a.append(b2)
    group(a, x=2.42, z=-0.55, ry=math.pi / 2 + 0.38)


def cushion_box(name, size, centre, mat, bevel, bulge=0.02, **tags):
    """Upholstered block: strongly rounded and slightly swollen."""
    o = box(name, size, (0, 0, 0), mat, bevel, 6, **tags)
    subdivide(o, 1)
    hx, hy, hz = (s / 2 for s in size)
    for v in o.data.vertices:
        k = (1 - (v.co.x / hx) ** 2) * (1 - (v.co.z / hz) ** 2) if hy < min(hx, hz) else (1 - (v.co.x / hx) ** 2) * (1 - (v.co.y / hy) ** 2)
        k = max(0, k)
        n = noise3(v.co.x * 7, v.co.y * 7, v.co.z * 7 + len(name))
        if hy < min(hx, hz):
            v.co.y += math.copysign(bulge * k + 0.003 * n, v.co.y)
        else:
            v.co.z += math.copysign(bulge * k + 0.003 * n, v.co.z)
    box_uv(o)
    move(o, *centre)
    o.data.shade_smooth()
    return o


def build_armchair():
    """Winged chair by the left window, green velvet, turned to the view."""
    a, m = [], "velvet_green"
    a.append(cushion_box("ac_base", (0.7, 0.2, 0.68), (0, 0.27, 0), m, 0.04, 0.004, **B))
    a.append(cushion_box("ac_seat", (0.53, 0.17, 0.62), (0, 0.44, 0.05), m, 0.055, 0.022, **B))
    back = cushion_box("ac_back", (0.6, 0.78, 0.17), (0, 0.39, 0), m, 0.07, 0.02, **B)
    for v in back.data.vertices:
        v.co.y += 0.05 * math.cos(v.co.x / 0.3 * math.pi / 2) * smoothstep(0.3, 0.78, v.co.y)
    move(back, 0, 0.36, -0.27, rx=-0.17)
    a.append(back)
    for s in (-1, 1):
        a.append(cushion_box(f"ac_arm{s}", (0.13, 0.3, 0.6), (s * 0.33, 0.45, 0.02), m, 0.05, 0.0, **B))
        roll = tube(f"ac_roll{s}", [(s * 0.34, 0.61, z) for z in np.linspace(-0.26, 0.33, 14)], 0.078, m, 22, **B)
        a.append(roll)
        a.append(lathe(f"ac_scroll{s}", [(0.078, 0.0), (0.071, 0.007), (0.05, 0.0115), (0.03, 0.013), (0.0, 0.013)], m, 32, (s * 0.34, 0.61, 0.33), axis="z", **B))
        a.append(lathe(f"ac_scrollbtn{s}", [(0.012, 0.0), (0.011, 0.004), (0.006, 0.0075), (0.0, 0.0085)], "brass", 20, (s * 0.34, 0.61, 0.342), axis="z"))
        wing = cushion_box(f"ac_wing{s}", (0.085, 0.5, 0.26), (0, 0, 0), m, 0.04, 0.0, **B)
        for v in wing.data.vertices:
            v.co.z *= 0.55 + 0.45 * smoothstep(0.3, -0.2, v.co.y)
        move(wing, s * 0.315, 0.86, -0.22, rx=-0.17, ry=-s * 0.12)
        a.append(wing)
        for z in (-0.27, 0.28):
            a.append(lathe(f"ac_leg{s}{z}", [(0, 0), (0.014, 0), (0.024, 0.05), (0.018, 0.09), (0.03, 0.16), (0.03, 0.19)], "walnut", 24, (s * 0.29, 0, z), **B, soft=True))
    for j in range(2):
        for i in range(3 - j):
            x, y = (i - (2 - j) / 2) * 0.17, 0.78 + 0.15 * j
            a.append(lathe(f"ac_btn{i}{j}", [(0.014, 0.0), (0.012, 0.006), (0, 0.01)], m, 10, (x, y, -0.225 - (y - 0.36) * 0.17), axis="z", **B))
    group(a, x=-2.62, z=-2.25, ry=math.pi - 0.62)


# ------------------------------------------------------------------ stove, cabinet, chandelier

def build_stove():
    """Tiled stove in the back left corner; glowing behind a small iron door."""
    a = []
    W, D = 0.94, 0.66
    a.append(box("st_plinth", (W + 0.06, 0.12, D + 0.06), (0, 0.06, 0), "stone", 0.015, **B))
    a.append(box("st_core", (W - 0.05, 1.9, D - 0.05), (0, 1.0, 0), "grout", 0, **B))

    def tiles(cols, rows, w, h, y0, place, skip=(), relief=True, tag=""):
        tw, th = w / cols, h / rows
        for i in range(cols):
            for j in range(rows):
                if (i, j) in skip:
                    continue

                def tile(u, v, i=i, j=j):
                    x, y = (u - 0.5) * (tw - 0.006), (v - 0.5) * (th - 0.006)
                    ex, ey = min(u, 1 - u) * (tw - 0.006), min(v, 1 - v) * (th - 0.006)
                    e = min(ex, ey)
                    z = 0.02 * smoothstep(0, 0.012, e) ** 0.7 - 0.012 * smoothstep(0.018, 0.04, e)
                    if relief:
                        r = math.hypot(x / tw, y / th)
                        z += 0.013 * math.exp(-(r / 0.16) ** 2) + 0.004 * math.exp(-((r - 0.27) / 0.035) ** 2)
                    return (x, y, z)

                o = surface(f"tile{tag}{i}{j}", tile, 14, 14, "tile", **B)
                face_towards(o, (0, 0, 9))
                place(o, (i + 0.5) * tw - w / 2, y0 + (j + 0.5) * th)
                a.append(o)

    front = lambda o, x, y: move(o, x, y, D / 2 - 0.026)
    side = lambda o, x, y: move(o, -W / 2 + 0.026, y, x, ry=-math.pi / 2)
    tiles(4, 3, W, 0.69, 0.12, front, skip=[(1, 0), (2, 0), (1, 1), (2, 1)], tag="f")
    tiles(3, 3, D, 0.69, 0.12, side, tag="s")
    a.append(box("st_belt", (W + 0.05, 0.06, D + 0.05), (0, 0.84, 0), "tile", 0.024, 4, **B))
    tiles(4, 4, W, 0.92, 0.87, front, tag="F")
    tiles(3, 4, D, 0.92, 0.87, side, tag="S")
    crown = [(0, 0), (0.02, 0.0), (0.03, 0.03), (0.055, 0.045), (0.06, 0.085), (0.045, 0.1), (0.0, 0.12)]
    c = sweep("st_crown", rect_path(W, D), [(-o, h) for o, h in rounded(crown, 0.02)], "tile", origin=(0, 1.79, 0), ux=(1, 0, 0), uy=(0, 0, 1), un=(0, 1, 0), closed=True, **B)
    face_towards(c, (0, 1.6, 9))
    c.data.update()
    # outward orientation for all four sides
    bm = bmesh.new()
    bm.from_mesh(c.data)
    for f in bm.faces:
        ctr = f.calc_center_median()
        if f.normal.dot(Vector((ctr.x, 0.02, ctr.z * W / D))) < 0:
            f.normal_flip()
    bm.to_mesh(c.data)
    bm.free()
    a.append(c)
    a.append(box("st_lid", (W, 0.03, D), (0, 1.905, 0), "tile", 0.012, **B))
    # iron door with an ember window
    y, z = 0.35, D / 2 - 0.005
    a.append(box("st_frame", (0.44, 0.42, 0.03), (0, y, z), "iron", 0.008))
    a.append(box("st_door", (0.37, 0.35, 0.03), (0, y, z + 0.018), "iron", 0.012))
    a.append(quad("st_ember", (-0.12, y - 0.075, z + 0.0345), (0.24, 0, 0), (0, 0.17, 0), "ember", light="fire"))
    for k in range(5):
        x = -0.12 + 0.06 * k
        a.append(tube(f"st_grille{k}", [(x, y - 0.08, z + 0.04), (x, y + 0.1, z + 0.04)], 0.005, "iron", 8))
    for q in (-1, 1):
        a.append(tube(f"st_grille_h{q}", [(-0.13, y + 0.01 + q * 0.09, z + 0.04), (0.13, y + 0.01 + q * 0.09, z + 0.04)], 0.0065, "iron", 8))
        a.append(lathe(f"st_hinge{q}", [(0, 0), (0.01, 0), (0.01, 0.05), (0, 0.05)], "iron", 10, (-0.2, y - 0.02 + q * 0.12, z + 0.03)))
    a.append(tube("st_handle", [(0.165, y + 0.02, z + 0.035), (0.165, y + 0.02, z + 0.065), (0.165, y - 0.07, z + 0.07)], 0.007, "brass", 10))
    a.append(box("st_vent", (0.2, 0.03, 0.02), (0, y - 0.13, z + 0.03), "iron", 0.006))
    # firewood
    for k, (x, yy, zz, r) in enumerate(((-0.6, 0.05, 0.12, 0.05), (-0.7, 0.045, 0.1, 0.045), (-0.65, 0.135, 0.11, 0.05), (-0.81, 0.046, 0.04, 0.046), (-0.76, 0.128, 0.07, 0.042))):
        log = lathe(f"log{k}", [(0, 0), (r, 0.0), (r * 1.03, 0.1), (r * 0.98, 0.3), (0, 0.3)], "bark", 14, **B)
        for v in log.data.vertices:
            v.co.x *= 1 + 0.12 * noise3(v.co.x * 30, v.co.y * 6, k)
            v.co.z *= 1 + 0.12 * noise3(v.co.z * 30, v.co.y * 6, k + 5)
        move(log, x, yy, zz - 0.15 + 0.05, rx=math.pi / 2)
        a.append(log)
    group(a, x=-3.6 + W / 2 + 0.05, z=3.4 - D / 2 - 0.05, ry=math.pi)


def build_cabinet():
    """Low walnut cabinet with the gramophone, back wall."""
    a = []
    W, D, HT = 1.36, 0.44, 0.82
    a.append(box("cb_top", (W, 0.03, D), (0, HT - 0.015, 0), "walnut", 0.009, 3, **B))
    a.append(box("cb_body", (W - 0.06, 0.58, D - 0.04), (0, 0.5, 0), "walnut", 0.005, **B))
    for s in (-1, 1):
        a.append(box(f"cb_door{s}", (W / 2 - 0.05, 0.52, 0.018), (s * (W / 4 - 0.012), 0.5, D / 2 - 0.018), "walnut", 0.005, grain="y", **B))
        f = sweep(f"cb_panel{s}", rect_path(W / 2 - 0.16, 0.4), [(-o, t * 1.2) for o, t in PANEL], "walnut", origin=(s * (W / 4 - 0.012), 0.5, D / 2 - 0.009), ux=(1, 0, 0), uy=(0, 1, 0), un=(0, 0, 1), closed=True, **B)
        face_towards(f, (0, 0.5, 9))
        a.append(f)
        a.append(lathe(f"cb_knob{s}", [(0, 0), (0.006, 0), (0.006, 0.01), (0.014, 0.018), (0.013, 0.026), (0, 0.03)], "brass", 18, (s * 0.035, 0.53, D / 2 - 0.009), axis="z"))
        for z in (-1, 1):
            a.append(lathe(f"cb_leg{s}{z}", [(0, 0), (0.014, 0), (0.026, 0.05), (0.018, 0.08), (0.032, 0.16), (0.032, 0.22)], "walnut", 18, (s * (W / 2 - 0.08), 0, z * (D / 2 - 0.07)), **B))
    a += gramophone(-0.24, HT, 0.0)
    # a row of records and a small plant pot with a fir twig
    for k in range(9):
        o = box(f"sleeve{k}", (0.006, 0.31, 0.31), (0, 0, 0), ["paper", "leather_red", "leather_green", "card"][k % 4], 0.001, **B)
        move(o, 0.34 + k * 0.0085, HT + 0.156, -0.02, rz=-0.1 - 0.006 * k)
        a.append(o)
    a.append(box("bookend", (0.05, 0.13, 0.16), (0.5, HT + 0.065, -0.02), "brass", 0.01))
    group(a, x=-0.68, z=3.4 - D / 2 - 0.02, ry=math.pi)


def gramophone(x, y, z):
    a = []
    a.append(box("gr_base", (0.42, 0.03, 0.42), (0, 0.015, 0), "walnut", 0.01, 3, **B))
    a.append(box("gr_box", (0.38, 0.13, 0.38), (0, 0.095, 0), "walnut", 0.006, **B))
    a.append(box("gr_lid", (0.41, 0.022, 0.41), (0, 0.17, 0), "walnut", 0.009, 3, **B))
    a.append(lathe("gr_platter", [(0, 0), (0.15, 0), (0.152, 0.008), (0.148, 0.012), (0, 0.012)], "brass", 48, (-0.01, 0.183, 0.015)))
    grooves = [(0.004, 0.0165), (0.004, 0.0145), (0.05, 0.0145)] + [(0.05 + 0.095 * t, 0.0145 + 0.00035 * (k % 2)) for k, t in enumerate(np.linspace(0, 1, 34))] + [(0.148, 0.0135), (0.148, 0.012)]
    a.append(lathe("gr_record", grooves[::-1], "record", 64, (-0.01, 0.184, 0.015), node="record", **B))
    a.append(lathe("gr_label", [(0.048, 0.0149), (0.0, 0.0152)], "canvas_label", 32, (-0.01, 0.184, 0.015), node="record", **B))
    uv = a[-1].data.uv_layers["UVMap"].data
    for li, loop in enumerate(a[-1].data.loops):
        co = a[-1].data.vertices[loop.vertex_index].co
        uv[li].uv = (0.5 + (co.x + 0.01) / 0.098, 0.5 - (co.z - 0.015) / 0.098)
    a.append(lathe("gr_spindle", [(0, 0), (0.003, 0.0), (0.003, 0.03), (0, 0.032)], "brass", 10, (-0.01, 0.184, 0.015)))
    # crank
    a.append(tube("gr_crank", [(0.19, 0.09, 0.05), (0.235, 0.09, 0.05), (0.24, 0.085, 0.05), (0.243, 0.03, 0.05), (0.248, 0.022, 0.05), (0.275, 0.022, 0.05)], 0.005, "brass", 8))
    a.append(lathe("gr_grip", [(0, 0), (0.008, 0), (0.011, 0.015), (0.009, 0.035), (0, 0.037)], "bakelite", 14, (0.262, 0.022, 0.05), axis="x", **B))
    # elbow and flower horn
    elbow = [(0.13, 0.18, -0.15), (0.13, 0.27, -0.15), (0.125, 0.33, -0.15), (0.09, 0.365, -0.14), (0.05, 0.36, -0.11)]
    a.append(tube("gr_bracket", [(0.13, 0.17, -0.17), (0.13, 0.22, -0.185), (0.13, 0.29, -0.175)], 0.01, "brass", 10))
    a.append(tube("gr_elbow", elbow, 0.016, "brass", 16))
    a.append(tube("gr_tonearm", [(0.05, 0.36, -0.11), (0.045, 0.31, -0.07), (0.06, 0.25, 0.0), (0.075, 0.225, 0.05)], 0.0085, "brass", 12, taper=lambda t: 1.3 - 0.5 * t))
    head = lathe("gr_soundbox", [(0, 0), (0.028, 0), (0.031, 0.006), (0.031, 0.014), (0.024, 0.02), (0, 0.021)], "brass", 28)
    a.append(move(head, 0.078, 0.216, 0.055, rz=1.35, ry=0.6))
    p0, d0 = np.array([0.125, 0.33, -0.15]), None
    path = [np.array(q, float) for q in ((0.125, 0.33, -0.15), (0.12, 0.42, -0.165), (0.09, 0.5, -0.15), (0.05, 0.555, -0.09), (0.01, 0.59, 0.0), (-0.03, 0.615, 0.1), (-0.055, 0.63, 0.19))]
    n = len(path)

    def curve(t):  # Catmull-Rom
        s = t * (n - 1)
        i = min(int(s), n - 2)
        f = s - i
        p = [path[max(0, i - 1)], path[i], path[i + 1], path[min(n - 1, i + 2)]]
        return 0.5 * ((2 * p[1]) + (-p[0] + p[2]) * f + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * f * f + (-p[0] + 3 * p[1] - 3 * p[2] + p[3]) * f**3)

    def horn(u, v):
        t = v
        c = curve(t)
        d = curve(min(1, t + 0.01)) - curve(max(0, t - 0.01))
        d /= np.linalg.norm(d)
        s1 = np.cross(d, [0, 1, 0.001])
        s1 /= np.linalg.norm(s1)
        s2 = np.cross(s1, d)
        r = 0.013 + 0.055 * t**1.6 + 0.2 * t**7
        a2 = 2 * math.pi * u
        k = smoothstep(0.45, 1.0, t)
        petal = abs(math.cos(a2 * 4)) ** 0.55
        r *= 1 + k * (0.13 * petal - 0.07)
        fwd = 0.02 * k * (petal - 0.5) * t
        lip = 0.022 * smoothstep(0.93, 1.0, t)
        return tuple(c + (s1 * math.cos(a2) + s2 * math.sin(a2)) * r + d * (fwd - lip))

    h = surface("gr_horn", horn, 96, 34, "brass_horn", node="horn")
    face_towards(h, (-0.055, 0.63, 0.6))
    a.append(h)
    group(a, x=x, y=y, z=z, ry=-0.25)
    return a


def build_chandelier():
    """Hangs from the rose at (0, 3.3, -0.1); its own node so that it can swing."""
    n = dict(node="chandelier", pivot=(0, 3.22, -0.1))
    c = (0, 0, -0.1)
    lathe("cl_canopy", [(0, 3.17), (0.02, 3.172), (0.05, 3.19), (0.075, 3.215), (0.078, 3.225)], "brass", 32, c, **n)
    tube("cl_rod", [(0, 3.18, -0.1), (0, 2.72, -0.1)], 0.008, "brass", 12, **n)
    for k, y in enumerate((3.08, 2.92)):
        lathe(f"cl_knop{k}", [(0.008, 0), (0.018, 0.012), (0.018, 0.022), (0.008, 0.034)], "brass", 20, (0, y, -0.1), **n)
    lathe("cl_hub", [(0, 2.5), (0.012, 2.505), (0.02, 2.53), (0.012, 2.555), (0.03, 2.58), (0.055, 2.62), (0.058, 2.65), (0.04, 2.69), (0.018, 2.71), (0.012, 2.74), (0, 2.745)], "brass", 36, c, **n)
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.26
        ca, sa = math.cos(a), math.sin(a)
        p = lambda r, y: (ca * r, y, sa * r - 0.1)
        arm = [p(0.045, 2.63), p(0.12, 2.575), p(0.2, 2.55), p(0.29, 2.555), p(0.345, 2.59), p(0.355, 2.64)]
        tube(f"cl_arm{k}", smooth_path(arm, 24), 0.008, "brass", 10, **n)
        curl = [p(0.17 + 0.028 * math.cos(t) * (1 - t / 9), 2.578 + 0.028 * math.sin(t) * (1 - t / 9)) for t in np.linspace(-1.6, 4.5, 24)]
        tube(f"cl_curl{k}", curl, 0.004, "brass", 6, **n)
        lathe(f"cl_cup{k}", [(0, 0), (0.016, 0.0), (0.03, 0.014), (0.038, 0.03), (0.04, 0.034), (0.03, 0.036), (0, 0.036)], "brass", 24, p(0.355, 2.635), **n)
        lathe(f"cl_globe{k}", [(0.0, 0.0)] + [(0.066 * math.sin(t), 0.062 - 0.066 * math.cos(t)) for t in np.linspace(0.45, math.pi, 18)], "globe_light", 28, p(0.355, 2.668), light="lamps", **n)


def smooth_path(pts, count):
    """Catmull-Rom through the points."""
    p = [np.array(q, float) for q in pts]
    out = []
    for t in np.linspace(0, len(p) - 1.0001, count):
        i = int(t)
        f = t - i
        a, b, c, d = p[max(0, i - 1)], p[i], p[min(len(p) - 1, i + 1)], p[min(len(p) - 1, i + 2)]
        out.append(0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f**3))
    return out


def build_sconces():
    """Two beside the balcony door, two on the back wall, one by the corridor door."""
    for k, (x, z, turn) in enumerate(((-1.2, -3.4, 0), (1.2, -3.4, 0), (-1.55, 3.4, math.pi), (1.72, 3.4, math.pi), (3.6, 3.1, -math.pi / 2))):
        group([
            lathe(f"sc_plate{k}", [(0, 0), (0.05, 0), (0.052, 0.006), (0.036, 0.014), (0.015, 0.02), (0, 0.022)], "brass", 28, axis="z"),
            tube(f"sc_arm{k}", smooth_path([(0, 0, 0.015), (0, -0.035, 0.05), (0, -0.03, 0.1), (0, 0.02, 0.115)], 16), 0.007, "brass", 10),
            lathe(f"sc_cup{k}", [(0, 0), (0.014, 0.0), (0.028, 0.014), (0.034, 0.028), (0, 0.03)], "brass", 24, (0, 0.015, 0.115)),
            lathe(f"sc_globe{k}", [(0.0, 0.0)] + [(0.052 * math.sin(t), 0.049 - 0.052 * math.cos(t)) for t in np.linspace(0.45, math.pi, 16)], "globe_light", 24, (0, 0.042, 0.115), light="lamps"),
        ], ry=turn, x=x, y=2.02, z=z)
