"""The keeper's writing desk: nine drawers, a green leather top, and everything he left on it.

The sitter is at -Y. Heights: desk top 0.760, leather inset 0.759.
"""
import math
import random

import bmesh
from mathutils import Matrix, Vector

from lib import (apply, box, cyl, from_bmesh, from_data, join, lathe, loft, paint, rod, shade, sphere, torus, tube, uv_box)

W, D, H = 1.50, 0.72, 0.76
BORDER = 0.065                 # walnut frame around the leather
LEATHER = H - 0.001
BOOK_Y = -0.095
GREEN = (0.13, 0.62, 0.85)     # turns the brown hide into a deep bottle green
FRONT = Matrix.Rotation(math.pi / 2, 4, "X")    # local XY drawing, local Z towards the viewer


# ---------------------------------------------------------------- joinery

def mitred(name, w, d, profile, mat="walnut", col=(1, 1, 1), radius=0.0, matrix=None, smooth=35, tile=None):
    """A moulding run around a w x d rectangle in the XY plane, mitred so the grain turns at the corners.
    `profile` is a closed loop of (inset from the outer edge, z)."""
    sides = []
    for k in range(4):
        length, half = (w, d / 2) if k % 2 == 0 else (d, w / 2)
        rings = []
        for end in (-1, 1):
            steps = (45, 30, 15, 0) if radius else (45,)
            for deg in steps if end < 0 else reversed(steps):
                a = math.radians(deg)
                ring = []
                for inset, z in profile:
                    if inset < radius:
                        x = length / 2 - radius + (radius - inset) * math.sin(a)
                        y = -half + radius - (radius - inset) * math.cos(a)
                    else:
                        x, y = length / 2 - inset, -half + inset
                    ring.append((end * x, y, z))
                rings.append(ring)
        bm = bmesh.new()
        loops = [[bm.verts.new(p) for p in ring] for ring in rings]
        n = len(profile)
        for a, b in zip(loops, loops[1:]):
            for i in range(n):
                bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        side = from_bmesh(f"{name}_{k}", bm, mat, col, 0, uv=False)
        uv_box(side, tile=tile, grain=0)
        side.data.transform(Matrix.Rotation(k * math.pi / 2, 4, "Z"))
        sides.append(side)
    ob = join(sides, name)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data); bm.free()
    shade(ob, smooth)
    if matrix:
        ob.data.transform(matrix)
    return ob


def arc(cx, cz, rx, rz, a0, a1, n):
    """Points on an ellipse, degrees."""
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + rz * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


BEAD = [(0, -0.002), (0, 0.0014), (0.0007, 0.0027), (0.0020, 0.0032), (0.0033, 0.0027), (0.0040, 0.0014), (0.0040, -0.002)]


def panelled(name, w, h, matrix, stile=0.055, rail=0.055, thick=0.010):
    """Frame-and-panel face, drawn in local XZ facing -Y around (0, 0, 0) = bottom centre, standing `thick` proud."""
    y = -thick / 2 + 0.001
    t = thick + 0.002
    obs = [box(name + "_stile", (stile, t, h), (s * (w - stile) / 2, y, h / 2), bevel=0.0015, segments=1) for s in (-1, 1)]
    obs += [box(name + "_rail", (w - 2 * stile + 0.001, t - 0.0004, rail), (0, y, z), bevel=0.0015, segments=1) for z in (rail / 2, h - rail / 2)]
    iw, ih = w - 2 * stile, h - 2 * rail
    obs.append(mitred(name + "_bead", iw + 0.001, ih + 0.001, [(0, -0.001), (0, 0.0075), (0.002, 0.0085), (0.005, 0.0070), (0.0075, 0.0035), (0.0100, 0.0025), (0.0100, -0.001)],
                      matrix=Matrix.Translation((0, 0, h / 2)) @ FRONT))
    obs.append(box(name + "_field", (iw - 0.05, 0.008, ih - 0.05), (0, -0.001, h / 2), bevel=0.0038, segments=1, grain=2 if h > w * 0.6 else 0))
    for ob in obs:
        ob.matrix_world = matrix @ ob.matrix_world
    return obs


def pull(x, y, z, spread=0.088):
    """Bail handle: two turned roses and a drop bow."""
    obs = []
    for s in (-1, 1):
        at = (x + s * spread / 2, y, z)
        obs.append(lathe("dk_rose", [(0.0135, -0.001), (0.0135, 0.0012), (0.0115, 0.0028), (0.0090, 0.0030), (0.0072, 0.0052), (0.0042, 0.0070), (0.0036, 0.0125), (0.0052, 0.0150), (0.0045, 0.0178), (0, 0.0190)],
                         14, at, (math.pi / 2, 0, 0), smooth_angle=50))
    s, out = spread / 2, y - 0.0145
    path = [(-s + 0.002, out, 0), (-s - 0.0045, out, -0.003), (-s - 0.004, out + 0.001, -0.012), (-s + 0.007, out + 0.004, -0.022), (-s * 0.45, out + 0.005, -0.0262), (0, out + 0.005, -0.0268)]
    path += [(-p[0], p[1], p[2]) for p in reversed(path[:-1])]
    obs.append(tube("dk_bail", [(x + a, b, z + c) for a, b, c in path], 0.0024, sides=7, steps=3, taper=lambda t: 0.85 + 0.75 * math.sin(math.pi * t) ** 2))
    return obs


def drawer(cx, z0, z1, w, face_y, ajar=0.0):
    """Drawer front between z0 and z1, flush with the face frame at face_y unless ajar."""
    gap = 0.0015
    fw, fh, y = w - 2 * gap, z1 - z0 - 2 * gap, face_y - ajar
    zc = (z0 + z1) / 2
    obs = [box("dk_drawer", (fw, 0.018, fh), (cx, y + 0.009, zc), bevel=0.0012, segments=1),
           mitred("dk_cockbead", fw + 0.0004, fh + 0.0004, BEAD, matrix=Matrix.Translation((cx, y, zc)) @ FRONT, col=(0.72, 0.68, 0.66))]
    for x in (cx,) if w < 0.5 else (cx - w * 0.3, cx + w * 0.3):
        obs += pull(x, y, zc + 0.010)
    if ajar:
        for s in (-1, 1):
            obs.append(box("dk_drawer_side", (0.009, ajar + 0.012, fh - 0.022), (cx + s * (fw / 2 - 0.012), y + 0.018 + ajar / 2, zc - 0.002), bevel=0.001, segments=1, col=(0.8, 0.75, 0.7)))
    return obs


def keyhole(x, y, z):
    """Oval escutcheon with a key left in the lock and a paper tag on a string."""
    esc = lathe("dk_escutcheon", [(0.0095, -0.001), (0.0095, 0.0010), (0.0080, 0.0020), (0.0060, 0.0016), (0.0035, 0.0014), (0, 0.0014)], 18, (x, y, z), (math.pi / 2, 0, 0))
    esc.data.transform(Matrix.Diagonal((1, 1.45, 1, 1)))
    obs = [esc, rod("dk_key_stem", (x, y, z), (x, y - 0.021, z), 0.0017, segments=8),
           lathe("dk_key_collar", [(0.0017, -0.001), (0.0030, 0), (0.0030, 0.0015), (0.0017, 0.0025)], 10, (x, y - 0.0165, z), (math.pi / 2, 0, 0))]
    bow = torus("dk_key_bow", 0.0068, 0.0014, (x, y - 0.0285, z), (0, math.pi / 2, 0), segments=18, sides=6)
    obs.append(bow)
    hang = (x, y - 0.0325, z - 0.0055)
    obs.append(tube("dk_key_string", [hang, (x + 0.002, hang[1] + 0.002, z - 0.018), (x + 0.001, hang[1] + 0.006, z - 0.032)], 0.0006, mat="rope", sides=5, steps=3))
    tag = box("dk_key_tag", (0.017, 0.0008, 0.032), (x + 0.001, y - 0.0255, z - 0.047), (0.06, 0.07, 0.5), mat="paper", col=(0.95, 0.86, 0.68), bevel=0.0003, segments=1)
    return obs + [tag]


def carcass():
    obs = []
    add = obs.extend
    # Top: mitred walnut frame with a thumbnail edge, leather let into it, a double line of gold tooling.
    edge = [(BORDER, LEATHER - 0.004), (BORDER, H - 0.0006), (BORDER - 0.0008, H), (0.0165, H), (0.0155, H - 0.0006), (0.0155, H - 0.0035)]
    edge += arc(0.0155, H - 0.0175, 0.0155, 0.0140, 90, 180, 6)[1:] + [(0, H - 0.0205), (0.0018, H - 0.0235), (0.0060, H - 0.0250), (BORDER, H - 0.0250)]
    obs.append(mitred("dk_top", W, D, edge, radius=0.014))
    nx, ny = 22, 9
    lw, ld = W - 2 * BORDER, D - 2 * BORDER
    leather = from_data("dk_leather", [(-lw / 2 + lw * i / nx, -ld / 2 + ld * j / ny, LEATHER) for j in range(ny + 1) for i in range(nx + 1)],
                        [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)], "leather")

    def wear(p, _):
        # Decades of forearms: paler where the sitter leans, darker towards the edges.
        rubbed = math.exp(-((abs(p.x) - 0.40) / 0.12) ** 2 - ((p.y + 0.22) / 0.10) ** 2)
        shade_ = 0.86 + 0.14 * min(1, (lw / 2 - abs(p.x)) / 0.12) * min(1, (ld / 2 - abs(p.y)) / 0.10)
        return tuple(min(1, c * shade_ * (1 + 0.55 * rubbed)) for c in GREEN)
    obs.append(paint(leather, wear))
    for inset, width in ((0.010, 0.0022), (0.0145, 0.0008)):
        obs.append(mitred("dk_tooling", lw - 2 * inset, ld - 2 * inset, [(0, LEATHER - 0.0002), (0, LEATHER + 0.0003), (width, LEATHER + 0.0003), (width, LEATHER - 0.0002)], "brass", (0.8, 0.8, 0.8)))

    # Cove under the top, then the frieze with three drawers.
    fw, fd, f0, f1 = 1.44, 0.65, 0.622, 0.724
    cove = [(0.0, H - 0.0245), (0.001, H - 0.0275)] + arc(0.0, f1 - 0.002, 0.0132, 0.0095, 70, 5, 4) + [(0.0134, f1 - 0.006), (0.022, f1 - 0.006), (0.022, H - 0.0245)]
    obs.append(mitred("dk_cove", fw + 0.029, fd + 0.029, cove))
    face, recess = -fd / 2, 0.018
    obs.append(box("dk_frieze_core", (fw - 0.02, fd - recess, f1 - f0 - 0.001), (0, recess / 2, (f0 + f1) / 2), bevel=0))
    for s in (-1, 1):
        obs.append(box("dk_frieze_side", (0.022, fd + 0.0006, f1 - f0), (s * (fw / 2 - 0.011), 0, (f0 + f1) / 2), bevel=0.0015, segments=1, grain=1))
        obs.append(box("dk_frieze_stile", (0.024, 0.0195, f1 - f0 - 0.024), (s * 0.317, face + 0.01015, (f0 + f1) / 2), bevel=0.001, segments=1))
    d0, d1 = f0 + 0.012, f1 - 0.013
    for z, t in ((f0 + 0.006, 0.012), (f1 - 0.0065, 0.013)):
        obs.append(box("dk_frieze_rail", (fw - 0.043, 0.0199, t), (0, face + 0.01025, z), bevel=0.001, segments=1))
    for s in (-1, 1):
        add(drawer(s * 0.5135, d0, d1, 0.369, face))
    add(drawer(0, d0, d1, 0.610, face))
    add(keyhole(0, face, (d0 + d1) / 2 + 0.004))

    # Pedestals.
    pw, pd, p0, p1 = 0.396, 0.636, 0.070, 0.612
    for s in (-1, 1):
        cx = s * 0.514
        pf = -pd / 2
        obs.append(box("dk_ped_core", (pw - 0.020, pd - recess - 0.010, p1 - 0.008), (cx, (recess - 0.010) / 2, p1 / 2), bevel=0, col=(0.92, 0.92, 0.92), grain=2))
        waist = [(0.0, f0 + 0.001), (0.0, f0 - 0.003), (0.0025, f0 - 0.0055), (0.006, f0 - 0.0065), (0.0075, f0 - 0.0095), (0.0085, f0 - 0.0125), (0.02, f0 - 0.0125), (0.02, f0 + 0.001)]
        obs.append(mitred("dk_waist", pw + 0.017, pd + 0.017, waist, matrix=Matrix.Translation((cx, 0, 0))))
        plinth = [(0, 0.001), (0, 0.058), (0.0012, 0.0592), (0.0030, 0.0600)] + arc(0.0030, 0.0695, 0.0085, 0.0095, -90, 0, 4)[1:] + [(0.0125, 0.0745), (0.022, 0.0745), (0.022, 0.001)]
        obs.append(mitred("dk_plinth", pw + 0.025, pd + 0.025, plinth, matrix=Matrix.Translation((cx, 0, 0))))
        for k in (-1, 1):
            obs.append(box("dk_ped_stile", (0.022, 0.0205, p1 - p0), (cx + k * (pw / 2 - 0.011), pf + 0.01025, (p0 + p1) / 2), bevel=0.0015, segments=1))
            turn = Matrix.Translation((cx + k * (pw / 2 - 0.010), 0.0105, p0)) @ Matrix.Rotation(k * math.pi / 2, 4, "Z")
            add(panelled("dk_ped_side", pd - 0.021, p1 - p0, turn, rail=0.060))
        add(panelled("dk_ped_back", pw - 0.0212, p1 - p0, Matrix.Translation((cx, pd / 2 - 0.010, p0)) @ Matrix.Rotation(math.pi, 4, "Z"), rail=0.060))
        rails = (p0 + 0.004, 0.012), (0.258, 0.014), (0.424, 0.014), (p1 - 0.006, 0.012)
        for z, t in rails:
            obs.append(box("dk_ped_rail", (pw - 0.043, 0.0199, t), (cx, pf + 0.01035, z), bevel=0.001, segments=1))
        for (za, ta), (zb, tb) in zip(rails, rails[1:]):
            ajar = 0.042 if s > 0 and zb > 0.6 else 0.0
            add(drawer(cx, za + ta / 2, zb - tb / 2, pw - 0.044, pf, ajar=ajar))
            if ajar:
                top = zb - tb / 2
                for i, (dx, col) in enumerate(((0.0, (0.85, 0.80, 0.70)), (0.012, (1, 0.95, 0.85)), (-0.008, (0.9, 0.82, 0.66)))):
                    obs.append(box("dk_papers", (0.24, ajar + 0.012, 0.012), (cx + dx, pf + 0.018 - ajar / 2 + 0.003, top - 0.066 + 0.0125 * i), (0, 0, 0.0), mat="paper", col=col, bevel=0.001, segments=1))
                obs.append(sheet("dk_loose_leaf", [(0, 0), (0.030, 0.004), (0.050, 0.008), (0.066, 0.0075), (0.078, 0.002), (0.084, -0.006)], 0.11, 0.0005,
                                 Matrix.Translation((cx - 0.075, pf + 0.014, top - 0.014)) @ Matrix.Rotation(math.pi + 0.16, 4, "Z"), "paper", (0.82, 0.74, 0.58)))

    # Modesty panel closing the kneehole.
    add(panelled("dk_modesty", 0.634, 0.50, Matrix.Translation((0, 0.200, 0.122)), stile=0.06, rail=0.06))
    add(panelled("dk_modesty_back", 0.634, 0.50, Matrix.Translation((0, 0.212, 0.122)) @ Matrix.Rotation(math.pi, 4, "Z"), stile=0.06, rail=0.06))
    obs.append(box("dk_modesty_core", (0.634, 0.012, 0.499), (0, 0.206, 0.372), bevel=0))
    return obs


def gallery():
    """Low brass fiddle rail: turned posts, one rail, returning a hand's width along the sides."""
    obs = []
    x, y, h = W / 2 - 0.032, D / 2 - 0.032, 0.046
    side = 0.145
    spots = [(-x + 2 * x * i / 14, y) for i in range(1, 14)]
    spots += [(s * x, v) for s in (-1, 1) for v in (side + 0.004, (side + y) / 2)] + [(s * (x - 0.0066), y - 0.0066) for s in (-1, 1)]
    for px, py in spots:
        obs.append(lathe("dk_gallery_post", [(0.0075, -0.0005), (0.0075, 0.0015), (0.0045, 0.0035), (0.0028, 0.0075), (0.0026, 0.012), (0.0050, 0.021), (0.0026, 0.031), (0.0024, 0.036), (0.0042, 0.039), (0.0036, h - 0.001)], 10, (px, py, H), smooth_angle=50))
    r = 0.022
    pts = [(-x, side, h), (-x, (side + y) / 2, h), (-x, y - r, h), (-x + r * 0.3, y - r * 0.3, h), (-x + r, y, h), (-0.4, y, h), (0, y, h)]
    pts += [(-a, b, c) for a, b, c in reversed(pts[:-1])]
    obs.append(tube("dk_gallery_rail", [(a, b, H + c) for a, b, c in pts], 0.0042, sides=8, steps=4))
    for s in (-1, 1):
        obs.append(sphere("dk_gallery_ball", 0.0072, (s * x, side - 0.003, H + h), segments=12))
    return obs


# ---------------------------------------------------------------- paper things

def sheet(name, profile, width, thick, matrix, mat, col=(1, 1, 1), smooth=60):
    """Bent strip with real thickness. `profile` is a (y, z) polyline, extruded `width` along X."""
    pts = [Vector(p) for p in profile]
    rows = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        n = Vector((-t.y, t.x)) * thick / 2
        w = width / 2
        rows.append([(-w, p.x - n.x, p.y - n.y), (w, p.x - n.x, p.y - n.y), (w, p.x + n.x, p.y + n.y), (-w, p.x + n.x, p.y + n.y)])
    ob = loft(name, rows, mat, col, smooth_angle=smooth)
    ob.data.transform(matrix)
    return ob


def ledger():
    """The log book, open near the middle. Heights are measured from the desk top."""
    obs = []
    base = H + 0.0003
    half, depth, board = 0.310, 0.400, 0.0045
    page_w, page_d = 0.2935, 0.380
    gutter = 0.0075
    ts = [0, 0.010, 0.028, 0.055, 0.092, 0.14, 0.20, 0.28, 0.38, 0.50, 0.64, 0.82, 1.0]   # 12 columns, denser in the gutter

    def height(t, thick):
        rise = 1 - (1 - min(t / 0.24, 1)) ** 2
        belly = 0.0022 * math.sin(math.pi * min(1, max(0, (t - 0.05) / 0.95)))
        return gutter + (thick - gutter) * rise ** 0.62 + belly - 0.0025 * t * t

    for s, side, thick in ((-1, "left", 0.026), (1, "right", 0.034)):
        rnd = random.Random(side)
        # Cover board and its worn brass corners.
        obs.append(box("dk_book_board", (half - 0.013, depth, board), (s * (half + 0.013) / 2, BOOK_Y, base + board / 2), mat="leather", col=(0.42, 0.40, 0.50), bevel=0.0018))
        for k in (-1, 1):
            cx, cy, leg, o = s * (half + 0.0006), BOOK_Y + k * (depth / 2 + 0.0006), 0.034, 0.0005
            tri = [(cx, cy), (cx - s * leg, cy), (cx, cy - k * leg)]
            verts = [(x, y, base - 0.0002) for x, y in tri] + [(x, y, base + board + o) for x, y in tri]
            bm = bmesh.new()
            vs = [bm.verts.new(v) for v in verts]
            for f in ((0, 1, 2), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)):
                bm.faces.new([vs[i] for i in f])
            bmesh.ops.bevel(bm, geom=[e for e in bm.edges if all(v.co.z > base + board for v in e.verts) or abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-4 and all(abs(v.co.x - cx) < 1e-6 and abs(v.co.y - cy) < 1e-6 for v in e.verts)],
                            offset=0.0009, segments=2, affect="EDGES")
            bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
            obs.append(from_bmesh("dk_book_corner", bm, "brass", (0.85, 0.8, 0.75)))

        # Page block: head, tail and fore-edge are striped per vertex so the leaves read as leaves.
        rows = 24
        jag = [rnd.uniform(-0.00008, 0.00008) for _ in range(rows + 1)]
        bottom = base + board

        def point(i, j, y_side):
            t, f = ts[i], j / rows
            x = t * (page_w + 0.007 * (1 - f) ** 1.3 + jag[j] * (t > 0.9))
            return (s * x, BOOK_Y + y_side * (page_d / 2 + jag[j] * 0.8), bottom + height(t, thick) * f)

        n = len(ts)
        bm = bmesh.new()
        tail = [[bm.verts.new(point(i, j, -1)) for i in range(n)] for j in range(rows + 1)]
        fore = [bm.verts.new(point(n - 1, j, 1)) for j in range(rows + 1)]
        # The head faces away from the reader: whole columns instead of leaves.
        low = [bm.verts.new(point(i, 0, 1)) for i in range(n - 1)] + [fore[0]]
        high = [bm.verts.new(point(i, rows, 1)) for i in range(n - 1)] + [fore[-1]]
        for j in range(rows):
            for i in range(n - 1):
                bm.faces.new((tail[j][i], tail[j][i + 1], tail[j + 1][i + 1], tail[j + 1][i]))
            bm.faces.new((tail[j][-1], fore[j], fore[j + 1], tail[j + 1][-1]))
        for i in range(n - 1):
            bm.faces.new((low[i], low[i + 1], high[i + 1], high[i]) if i < n - 2 else (low[i], *fore, high[i]))
            bm.faces.new((tail[-1][i], tail[-1][i + 1], high[i + 1], high[i]))
        bm.faces.new((tail[0][0], tail[0][-1], low[-1], low[0]))
        block = from_bmesh("dk_book_block", bm, "paper", smooth_angle=60)
        # Mostly pale leaves, here and there the dark gap between two gatherings.
        tones = [rnd.uniform(0.76, 1.0) if rnd.random() < 0.78 else rnd.uniform(0.45, 0.62) for _ in range(rows)] + [1.0]

        def leaves(p, _):
            t = min(1, abs(p.x) / page_w)
            f = (p.z - bottom) / max(1e-5, height(t, thick))
            tone = tones[min(rows, max(0, round(f * rows)))]
            return (tone * 0.95, tone * 0.86, tone * 0.70)
        obs.append(paint(block, leaves))

        # The visible page: arc length drives u, so lines of text are not stretched on the curve.
        lift = 0.0004
        prof = [(t * page_w, height(t, thick) + lift) for t in ts]
        run = [0.0]
        for a, b in zip(prof, prof[1:]):
            run.append(run[-1] + math.dist(a, b))
        origin = Vector((0, BOOK_Y, bottom + gutter))
        verts = [(s * x, k * page_d / 2, z - gutter) for x, z in prof for k in (-1, 1)]
        faces = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) if s > 0 else (2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n - 1)]
        page = from_data(f"dyn_page_{side}", verts, faces, "paper", smooth_angle=180, uv=False)
        uv = page.data.uv_layers.new(name="UVMap")
        for li, loop in enumerate(page.data.loops):
            i, k = divmod(loop.vertex_index, 2)
            u = run[i] / run[-1]
            uv.data[li].uv = (u if s > 0 else 1 - u, k)
        page.location = origin
        obs.append(page)

    # Spine: a shallow leather trough between the boards, with the head band showing.
    spine = [(-0.0165, 0.0042), (-0.010, 0.0020), (0, 0.0012), (0.010, 0.0020), (0.0165, 0.0042)]
    obs.append(sheet("dk_book_spine", spine, depth - 0.002, 0.0022, Matrix.Translation((0, BOOK_Y, base)) @ Matrix.Rotation(math.pi / 2, 4, "Z"), "leather", (0.36, 0.34, 0.42)))
    for k in (-1, 1):
        obs.append(tube("dk_book_headband", [(-0.012, BOOK_Y + k * page_d / 2, base + 0.0055), (0, BOOK_Y + k * (page_d / 2 + 0.0008), base + 0.0068), (0.012, BOOK_Y + k * page_d / 2, base + 0.0055)], 0.0017, mat="linen", col=(0.10, 0.20, 0.20), sides=6, steps=3))

    # Ribbon marking another page: slips out of the tail, crosses the frame and hangs over the desk edge.
    tail_y = BOOK_Y - page_d / 2
    path = [(tail_y + 0.012, 0.0245), (tail_y - 0.001, 0.0240), (tail_y - 0.008, 0.0180), (tail_y - 0.0130, 0.0070), (tail_y - 0.019, 0.0018), (tail_y - 0.030, 0.0009), (-0.333, 0.0009), (-0.3465, 0.0008), (-0.3530, -0.0028), (-0.3595, -0.0095), (-0.3625, -0.0190), (-0.3630, -0.035), (-0.3610, -0.052), (-0.3625, -0.068)]
    ribbon = sheet("dk_ribbon", path, 0.0085, 0.0006, Matrix.Translation((0.088, 0, H)), "velvet", (1, 1, 1))
    for v in ribbon.data.vertices:
        v.co.x += 0.010 * math.sin((v.co.y - tail_y) * 16) - 0.10 * max(0, H - 0.01 - v.co.z)
        if v.co.z < H - 0.066:
            v.co.z += 0.006 if v.co.x < 0.0805 else 0
    obs.append(ribbon)
    # A slip of paper keeping somebody's place.
    head_y = BOOK_Y + page_d / 2
    obs.append(sheet("dk_book_slip", [(head_y - 0.01, 0.0235), (head_y + 0.004, 0.0236), (head_y + 0.016, 0.0225), (head_y + 0.027, 0.0195)], 0.022, 0.0005, Matrix.Translation((0.205, 0, H)), "paper", (0.80, 0.86, 0.80)))
    return obs


def inkstand(x, y):
    """Walnut standish: square cut-glass well with a brass cap, a nib cup, and the pen on its rests."""
    obs = []
    w, d = 0.215, 0.105
    z = H
    foot = [(0.004, 0), (0.0, 0.002), (0.0, 0.006), (0.0025, 0.0085), (0.0040, 0.0090), (0.0050, 0.0120), (0.0075, 0.0135), (0.05, 0.0135), (0.05, 0)]
    m = Matrix.Translation((x, y, z))
    obs.append(mitred("dk_stand_frame", w, d, foot, radius=0.004, matrix=m, col=(0.75, 0.72, 0.7), tile=0.42))
    obs.append(box("dk_stand_top", (w - 0.098, d - 0.098, 0.004), (x, y, z + 0.0117), bevel=0, col=(0.75, 0.72, 0.7)))
    top = z + 0.0135
    # Well.
    wx, wy = x + 0.045, y + 0.016
    obs.append(box("dk_ink_glass", (0.046, 0.046, 0.034), (wx, wy, top + 0.017), mat="glass", col=(0.12, 0.24, 0.22), bevel=0.005, segments=2))
    obs.append(lathe("dk_ink", [(0, 0.004), (0.015, 0.004), (0.017, 0.007), (0.017, 0.023), (0, 0.023)], 20, (wx, wy, top), mat="black", col=(0.5, 0.7, 1)))
    obs.append(lathe("dk_ink_cap", [(0.0165, 0.0335), (0.0175, 0.0345), (0.0175, 0.0385), (0.0190, 0.0395), (0.0190, 0.0425), (0.0165, 0.0460), (0.0100, 0.0490), (0.0050, 0.0500), (0.0035, 0.0515), (0.0050, 0.0545), (0.0035, 0.0575), (0, 0.0585)], 24, (wx, wy, top)))
    obs.append(rod("dk_ink_hinge", (wx - 0.006, wy + 0.0195, top + 0.0395), (wx + 0.006, wy + 0.0195, top + 0.0395), 0.0022, segments=8))
    # Cup with spare nibs in it.
    cx = x - 0.048
    obs.append(lathe("dk_nib_cup", [(0.0130, 0), (0.0150, 0.0010), (0.0150, 0.0030), (0.0120, 0.0050), (0.0150, 0.0110), (0.0185, 0.0170), (0.0200, 0.0240), (0.0212, 0.0250), (0.0200, 0.0258), (0.0186, 0.0240), (0.0165, 0.0170), (0.0120, 0.0110), (0, 0.0090)], 24, (cx, wy, top)))
    for i, (a, tilt) in enumerate(((0.3, 0.5), (2.2, 0.4), (4.0, 0.6))):
        c = Vector((cx, wy, top + 0.012)); d_ = Vector((math.cos(a) * math.sin(tilt), math.sin(a) * math.sin(tilt), math.cos(tilt)))
        obs.append(cyl("dk_nib", 0.0026, 0.024, c - d_ * 0.001, d_.to_track_quat("Z", "Y").to_euler(), "steel", segments=6, bevel=0.0002, r2=0.0004))
    # Pen on two notched rests along the front of the stand.
    py, pz = y - 0.034, top + 0.0098
    for k in (-1, 1):
        obs.append(sheet("dk_pen_rest", [(-0.0085, 0.0095), (-0.0050, 0.0088), (-0.0022, 0.0056), (0, 0.0046), (0.0022, 0.0056), (0.0050, 0.0088), (0.0085, 0.0095)], 0.0030, 0.0018, Matrix.Translation((x + k * 0.066, py, top)), "brass"))
        obs.append(rod("dk_pen_rest_leg", (x + k * 0.066, py, top - 0.001), (x + k * 0.066, py, top + 0.0042), 0.0024, segments=8))
    turn = (0, math.pi / 2, 0)
    obs.append(lathe("dk_pen_holder", [(0, 0), (0.0018, 0.0006), (0.0026, 0.004), (0.0030, 0.030), (0.0042, 0.095), (0.0046, 0.122), (0.0040, 0.132), (0, 0.132)], 12, (x - 0.095, py, pz), turn, "black", (1, 0.8, 0.7)))
    obs.append(lathe("dk_pen_ferrule", [(0.0041, 0.130), (0.0045, 0.131), (0.0045, 0.134), (0.0040, 0.135), (0.0036, 0.150), (0.0028, 0.1515), (0, 0.1515)], 12, (x - 0.095, py, pz), turn))
    nib = [(0.148, 0.0025, 0.5), (0.158, 0.0030, 0.6), (0.166, 0.0024, 0.7), (0.174, 0.0009, 0.5), (0.1785, 0.0002, 0.1)]
    ring = lambda a, r, f: [(x - 0.095 + a, py + r * math.cos(t), pz + r * f * math.sin(t) - 0.0004) for t in (math.pi * q / 6 for q in range(7))] + [(x - 0.095 + a, py + r * 0.8 * math.cos(t), pz + r * f * 0.6 * math.sin(t) - 0.0007) for t in (math.pi * q / 6 for q in range(6, -1, -1))]
    obs.append(loft("dk_pen_nib", [ring(*n) for n in nib], "steel", (0.9, 0.8, 0.7)))
    return obs


def lamp(x, y):
    """Counterbalanced brass lamp: the arm slides through a clamp on the post and reaches over the book."""
    obs = []
    z = LEATHER
    obs.append(lathe("dk_lamp_foot", [(0, 0), (0.072, 0), (0.076, 0.002), (0.0775, 0.006), (0.0765, 0.010), (0.0725, 0.0122), (0.0700, 0.0125), (0.0690, 0.0150), (0.0640, 0.0185), (0.0480, 0.0225), (0.0300, 0.0265), (0.0210, 0.0320), (0.0165, 0.0400), (0.0150, 0.0410), (0.0150, 0.0450), (0.0128, 0.0465), (0.0100, 0.0560), (0.0082, 0.0720), (0, 0.0720)], 48, (x, y, z)))
    joint = Vector((x, y, z + 0.335))
    obs.append(lathe("dk_lamp_post", [(0.0072, 0.070), (0.0072, 0.296), (0.0098, 0.299), (0.0104, 0.303), (0.0098, 0.307), (0.0080, 0.309), (0.0080, 0.3165)], 16, (x, y, z)))
    head = Vector((-0.165, 0.045, z + 0.415))
    along = (head - joint).normalized()
    side = along.cross(Vector((0, 0, 1))).normalized()
    if side.y > 0:
        side = -side
    aim = lambda d: d.to_track_quat("Z", "Y").to_euler()
    # Clamp: a barrel around the arm, a cross bolt and a milled thumb nut towards the sitter.
    obs.append(lathe("dk_lamp_clamp", [(0.0050, -0.021), (0.0118, -0.021), (0.0128, -0.0195), (0.0128, -0.0160), (0.0116, -0.0145), (0.0116, 0.0145), (0.0128, 0.0160), (0.0128, 0.0195), (0.0118, 0.021), (0.0050, 0.021)], 20, joint, aim(along)))
    obs.append(sphere("dk_lamp_knuckle", 0.0125, joint - Vector((0, 0, 0.0125)), segments=16))
    obs.append(rod("dk_lamp_bolt", joint, joint + side * 0.026, 0.0040, segments=10))
    knurl = []
    for h_, r in ((0.0, 0.0085), (0.0008, 0.0098), (0.0072, 0.0098), (0.0080, 0.0085)):
        knurl.append([(r * (1 + 0.07 * (-1) ** i) * math.cos(math.tau * i / 32), r * (1 + 0.07 * (-1) ** i) * math.sin(math.tau * i / 32), h_) for i in range(32)])
    nut = loft("dk_lamp_nut", knurl, "brass", smooth_angle=25)
    nut.location, nut.rotation_euler = joint + side * 0.022, aim(side)
    obs.append(nut)
    # Arm and counterweight.
    back = joint - along * 0.150
    obs.append(rod("dk_lamp_arm", back, head - along * 0.004, 0.0052, segments=12))
    obs.append(lathe("dk_lamp_weight", [(0, -0.046), (0.0050, -0.0455), (0.0070, -0.0425), (0.0050, -0.0390), (0.0060, -0.0375), (0.0190, -0.0310), (0.0232, -0.0220), (0.0240, -0.0100), (0.0232, 0.0020), (0.0190, 0.0110), (0.0100, 0.0150), (0.0080, 0.0220), (0.0052, 0.0235)], 28, back, aim(along)))
    # Shade: swivel, gallery, spun brass bell with white enamel inside.
    down = Vector((0.26, -0.20, -0.95)).normalized()
    turn = aim(down)
    obs.append(sphere("dk_lamp_swivel", 0.0115, head, segments=16))
    obs.append(lathe("dk_lamp_socket", [(0.0062, 0.006), (0.0062, 0.016), (0.0130, 0.018), (0.0165, 0.021), (0.0170, 0.026), (0.0160, 0.028), (0.0160, 0.044), (0.0175, 0.046), (0.0200, 0.0475), (0.0200, 0.051), (0.0165, 0.052)], 24, head, turn))
    outer = [(0.0195, 0.0500), (0.0240, 0.0510), (0.0330, 0.0560), (0.0415, 0.0650), (0.0475, 0.0770), (0.0520, 0.0920), (0.0575, 0.1060), (0.0660, 0.1180), (0.0715, 0.1230)]
    rim = [(0.0728, 0.1236), (0.0737, 0.1250), (0.0728, 0.1264), (0.0712, 0.1258)]
    obs.append(lathe("dk_lamp_shade", outer + rim, 48, head, turn, smooth_angle=60))
    obs.append(lathe("dk_lamp_shade_inside", [(r - 0.0014, h_ + 0.0012) for r, h_ in outer] + [(0.0716, 0.1252)], 40, head, turn, "enamel", smooth_angle=60))
    obs.append(lathe("dk_lamp_holder", [(0.0165, 0.050), (0.0140, 0.052), (0.0140, 0.066), (0, 0.066)], 16, head, turn, "black"))
    bulb = [(0.0100, 0.064), (0.0110, 0.069), (0.0170, 0.080), (0.0225, 0.092), (0.0240, 0.102), (0.0215, 0.113), (0.0145, 0.121), (0.0060, 0.1245), (0, 0.125)]
    obs.append(lathe("dk_lamp_bulb", bulb, 24, head, turn, "glow", smooth_angle=180))
    # Cloth-covered flex from the foot into a grommet in the desk top.
    gx, gy = x - 0.126, y + 0.090
    obs.append(tube("dk_lamp_flex", [(x - 0.066, y + 0.020, z + 0.0070), (x - 0.090, y + 0.024, z + 0.0032), (x - 0.116, y + 0.040, z + 0.0032), (x - 0.128, y + 0.066, z + 0.0055), (gx, gy - 0.004, z + 0.0075), (gx, gy, z - 0.002)], 0.0027, mat="linen", col=(0.10, 0.09, 0.08), sides=8, steps=5))
    obs.append(lathe("dk_grommet", [(0.0125, -0.0005), (0.0125, 0.0010), (0.0110, 0.0022), (0.0075, 0.0022), (0.0060, 0.0008)], 20, (gx, gy, z)))
    obs.append(cyl("dk_grommet_hole", 0.0066, 0.0008, (gx, gy, z - 0.0002), mat="black", segments=16, bevel=0.0002))
    return obs


def bell(x, y):
    """Ship's bell on a crook. dyn_bell hangs from its pivot; it swings freely about X."""
    obs = []
    z = LEATHER
    obs.append(lathe("dk_bell_foot", [(0, 0), (0.0640, 0), (0.0665, 0.002), (0.0670, 0.007), (0.0650, 0.0095), (0.0620, 0.0100), (0.0612, 0.0135), (0.0595, 0.0168), (0.0555, 0.0185), (0, 0.0185)], 40, (x, y, z), mat="walnut"))
    px = x + 0.0430
    top = z + 0.0165
    obs.append(lathe("dk_bell_collar", [(0.0105, 0), (0.0105, 0.0020), (0.0080, 0.0035), (0.0062, 0.0075), (0.0070, 0.0095), (0.0050, 0.0115), (0.0037, 0.0118)], 16, (px, y, top - 0.001)))
    pivot = Vector((px - 0.0555, y, z + 0.1300))
    crook = [(px, y, top), (px, y, z + 0.060), (px, y, z + 0.110), (px - 0.002, y, z + 0.137), (px - 0.016, y, z + 0.1575), (px - 0.038, y, z + 0.1610), (pivot.x + 0.001, y, z + 0.1500), (pivot.x - 0.0005, y, z + 0.139)]
    obs.append(tube("dk_bell_crook", crook, 0.0038, sides=10, steps=5, taper=lambda t: 1.05 - 0.35 * t))
    obs.append(torus("dk_bell_hook", 0.0062, 0.0017, pivot + Vector((0, 0, 0.0035)), (0, math.pi / 2, math.pi / 2), segments=18, sides=8))
    # The bell, about its hanger.
    ring = torus("dk_bell_ring", 0.0058, 0.0019, (0, 0, -0.0035), (0, math.pi / 2, 0), segments=18, sides=8)
    apply(ring, location=True)
    body = lathe("dk_bell_body", [
        (0, -0.0080), (0.0055, -0.0085), (0.0070, -0.0105), (0.0060, -0.0130), (0.0072, -0.0145), (0.0155, -0.0160), (0.0215, -0.0190), (0.0243, -0.0235), (0.0250, -0.0285),
        (0.0262, -0.0290), (0.0264, -0.0308), (0.0254, -0.0315), (0.0262, -0.0400), (0.0278, -0.0500), (0.0302, -0.0600), (0.0318, -0.0645),
        (0.0332, -0.0650), (0.0336, -0.0668), (0.0329, -0.0675), (0.0362, -0.0745), (0.0412, -0.0815), (0.0452, -0.0850), (0.0460, -0.0868), (0.0452, -0.0885), (0.0430, -0.0888),
        (0.0390, -0.0830), (0.0325, -0.0720), (0.0270, -0.0560), (0.0238, -0.0400), (0.0220, -0.0280), (0.0140, -0.0205), (0, -0.0190)], 44, smooth_angle=50)
    clapper = lathe("dk_bell_clapper", [(0.0014, -0.018), (0.0014, -0.074), (0.0050, -0.0765), (0.0070, -0.0815), (0.0050, -0.0870), (0.0018, -0.0885), (0.0018, -0.0950), (0, -0.0955)], 12)
    whole = join([body, ring, clapper], "dyn_bell")
    whole.location = pivot
    obs.append(whole)
    return obs


def photograph(x, y, yaw):
    """Framed photograph leaning back on its strut. The picture itself is dyn_photo."""
    pw, ph, m, lean = 0.130, 0.170, 0.019, 0.20
    stand = Matrix.Translation((x, y, H)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(math.pi / 2 - lean, 4, "X") @ Matrix.Translation((0, ph / 2 + m, 0))
    prof = [(m, -0.004), (m, 0.0020), (m - 0.0015, 0.0035), (m - 0.0040, 0.0040), (m - 0.0055, 0.0058), (m - 0.0100, 0.0085), (0.0045, 0.0105), (0.0018, 0.0100), (0, 0.0078), (0, -0.004)]
    obs = [mitred("dk_photo_frame", pw + 2 * m - 0.001, ph + 2 * m - 0.001, prof, matrix=stand, col=(0.8, 0.76, 0.74), tile=0.42)]
    obs.append(mitred("dk_photo_slip", pw + 0.0002, ph + 0.0002, [(0, -0.001), (0, 0.0024), (0.0010, 0.0030), (0.0022, 0.0020), (0.0022, -0.001)], "brass", matrix=stand))
    backing = box("dk_photo_back", (pw + 2 * m - 0.006, ph + 2 * m - 0.006, 0.003), (0, 0, -0.0045), mat="black", col=(1, 0.8, 0.6), bevel=0.0005, segments=1)
    strut = box("dk_photo_strut", (0.042, 0.126, 0.003), (0, 0, 0), mat="black", col=(1, 0.8, 0.6), bevel=0.0005, segments=1)
    strut.data.transform(Matrix.Translation((0, 0.020, -0.006)) @ Matrix.Rotation(0.50, 4, "X") @ Matrix.Translation((0, -0.063, 0)))
    for ob in (backing, strut):
        apply(ob, location=True)
        ob.data.transform(stand)
        obs.append(ob)
    pic = from_data("dyn_photo", [(-pw / 2, -ph / 2, 0), (pw / 2, -ph / 2, 0), (pw / 2, ph / 2, 0), (-pw / 2, ph / 2, 0)], [(0, 1, 2, 3)], "paper", uv=False)
    uv = pic.data.uv_layers.new(name="UVMap")
    for li, co in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[li].uv = co
    pic.matrix_world = stand
    apply(pic)
    obs.append(pic)
    return obs


def charts():
    """Rolled charts along the back rail, tied with twine."""
    obs = []

    def roll(name, a, b, r, turns, col, spin):
        a, b = Vector(a), Vector(b)
        steps = int(turns * 18)
        thick, pitch = 0.0005, 0.0017
        ring = []
        for off in (0, -thick):
            pts = []
            for i in range(steps + 1):
                t = math.tau * i / 18 + spin
                q = r - pitch * i / 18 + off + (0.0016 * max(0, 1 - i / 5) if off == 0 or i else 0)
                pts.append((q * math.cos(t), q * math.sin(t)))
            ring += pts if off == 0 else pts[::-1]
        n = len(ring)
        length = (b - a).length
        bm = bmesh.new()
        ends = [[bm.verts.new((x, y, z)) for x, y in ring] for z in (0, length)]
        for i in range(n):
            bm.faces.new((ends[0][i], ends[0][(i + 1) % n], ends[1][(i + 1) % n], ends[1][i]))
        for e in ends:
            for i in range(steps):
                bm.faces.new((e[i], e[i + 1], e[n - 2 - i], e[n - 1 - i]))
        ob = from_bmesh(name, bm, "paper", col, 50)
        ob.location, ob.rotation_euler = a, (b - a).to_track_quat("Z", "Y").to_euler()
        obs.append(ob)
        d = (b - a).normalized()
        for k in (0.46, 0.475):
            obs.append(torus("dk_chart_twine", r + 0.0012, 0.0011, a + d * length * k, ob.rotation_euler, "rope", segments=20, sides=5))

    y = 0.262
    roll("dk_chart", (-0.640, y + 0.030, H + 0.0235), (-0.075, y + 0.034, H + 0.0235), 0.0205, 2.6, (1, 0.95, 0.85), 0.6)
    roll("dk_chart", (-0.590, y - 0.016, H + 0.0205), (-0.060, y - 0.020, H + 0.0205), 0.0175, 2.4, (0.88, 0.80, 0.66), 2.6)
    roll("dk_chart", (-0.665, y + 0.004, H + 0.0560), (-0.150, y + 0.010, H + 0.0550), 0.0165, 2.4, (0.95, 0.88, 0.74), 4.4)
    return obs


def letter(x, y, yaw):
    """A letter unfolded once too often, its opened envelope, and the keeper's spectacles on top."""
    obs = []
    env = Matrix.Translation((x + 0.030, y + 0.030, LEATHER + 0.0008)) @ Matrix.Rotation(yaw - 0.38, 4, "Z")
    obs.append(sheet("dk_envelope", [(-0.055, 0), (0, 0.0006), (0.055, 0)], 0.175, 0.0012, env, "paper", (0.80, 0.74, 0.62)))
    place_ = Matrix.Translation((x, y, LEATHER + 0.0024)) @ Matrix.Rotation(yaw, 4, "Z")
    third = 0.084
    prof = [(-1.5 * third, 0.0135), (-1.17 * third, 0.0085), (-0.83 * third, 0.0040), (-0.5 * third, 0.0002), (0, 0.0046), (0.5 * third, 0.0096), (0.83 * third, 0.0215), (1.17 * third, 0.0325), (1.5 * third, 0.0425)]
    obs.append(sheet("dk_letter", prof, 0.190, 0.0004, place_, "paper", (1, 0.97, 0.90), smooth=10))

    def on_sheet(v):
        for (a, za), (b, zb) in zip(prof, prof[1:]):
            if v <= b:
                return za + (zb - za) * (v - a) / (b - a)
        return prof[-1][1]
    rnd = random.Random(41)
    verts, faces = [], []
    lines = [(0.105, 0.2, 0.45), (0.082, -0.45, 0.10)] + [(0.062 - 0.0165 * i, -0.45, 0.45 if i % 5 != 4 else 0.12) for i in range(9)] + [(-0.103, 0.12, 0.40)]
    for v0, u0, u1 in lines:
        u = u0 * 0.165
        while u < u1 * 0.165:
            end = min(u1 * 0.165, u + rnd.uniform(0.010, 0.026))
            steps = max(2, int((end - u) / 0.0018))
            base = len(verts)
            for i in range(steps + 1):
                uu = u + (end - u) * i / steps
                vv = v0 + (rnd.choice((0.0010, 0.0012, 0.0013, 0.0014, 0.0011, 0.0036)) if i % 2 else rnd.choice((-0.0006, -0.0007, -0.0008, -0.0007, -0.0008, -0.0006, -0.0028)))
                for o in (-0.00032, 0.00032):
                    verts.append((uu + 0.45 * (vv - v0) + o, vv + o * 0.4, on_sheet(vv) + 0.00045))
            for i in range(base, base + 2 * steps, 2):
                quad = (i, i + 2, i + 3, i + 1)
                a, b, c = (Vector(verts[q][:2]) for q in quad[:3])
                faces.append(quad if (b - a).cross(c - a) > 0 else quad[::-1])
            u = end + 0.0045
    ink = from_data("dk_letter_ink", verts, faces, "black", (0.9, 0.9, 1), 0)
    ink.data.transform(place_)
    obs.append(ink)

    # Spectacles, folded, resting on the letter.
    spec = Matrix.Translation((x + 0.018, y - 0.020, LEATHER + 0.0145)) @ Matrix.Rotation(yaw + 0.35, 4, "Z") @ Matrix.Rotation(0.08, 4, "X")
    parts = []
    for s in (-1, 1):
        rim = [(s * 0.0315 + 0.0205 * math.cos(math.tau * i / 12), 0.0172 * math.sin(math.tau * i / 12), 0) for i in range(12)]
        parts.append(tube("dk_specs_rim", rim, 0.00085, sides=6, closed=True, steps=3))
        parts.append(box("dk_specs_hinge", (0.0030, 0.0040, 0.0026), (s * 0.0530, 0.004, -0.0008), mat="brass", bevel=0.0005, segments=1))
        parts.append(tube("dk_specs_temple", [(s * 0.0535, 0.004, -0.0025), (s * 0.030, 0.0045 + s * 0.0015, -0.0042 - s * 0.0009), (-s * 0.030, 0.0045 + s * 0.003, -0.0050 - s * 0.0009), (-s * 0.0440, 0.0015 + s * 0.002, -0.0052 - s * 0.0009), (-s * 0.0520, -0.0085, -0.0054 - s * 0.0009), (-s * 0.0525, -0.0190, -0.0056 - s * 0.0009)], 0.0008, sides=6, steps=3))
        lens = lathe("dk_specs_lens", [(0, 0.0012), (0.012, 0.0008), (0.0203, 0.0), (0.012, -0.0004), (0, -0.0002)], 20, mat="glass")
        lens.data.transform(Matrix.Translation((s * 0.0315, 0, 0)) @ Matrix.Diagonal((1, 0.0172 / 0.0205, 1, 1)))
        parts.append(lens)
    parts.append(tube("dk_specs_bridge", [(-0.0115, 0.003, 0), (-0.007, 0.0075, 0.0012), (0, 0.0092, 0.0018), (0.007, 0.0075, 0.0012), (0.0115, 0.003, 0)], 0.0010, sides=6, steps=3))
    for ob in parts:
        apply(ob, location=True)
        ob.data.transform(spec)
    return obs + parts


def dividers(x, y, yaw):
    """Chart dividers lying open on the leather."""
    m = Matrix.Translation((x, y, LEATHER + 0.0032)) @ Matrix.Rotation(yaw, 4, "Z")
    parts = [cyl("dk_div_head", 0.0085, 0.0056, (0, 0, -0.0028), segments=20, bevel=0.0008), lathe("dk_div_stem", [(0.0034, 0.007), (0.0034, 0.010), (0.0046, 0.012), (0.0046, 0.021), (0.0036, 0.0235), (0, 0.0235)], 14, rot=(-math.pi / 2, 0, 0)),
             cyl("dk_div_screw", 0.0040, 0.0018, (0, 0, 0.0024), segments=12, bevel=0.0004, mat="steel")]
    for s in (-1, 1):
        a = s * 0.19
        d, n = Vector((math.sin(a), -math.cos(a), 0)), Vector((math.cos(a), math.sin(a), 0))
        half_lap = 1 if s > 0 else 0.86        # the legs cross under the head without sharing a plane
        rings = lambda spec: [[tuple(d * l + n * (u * w) + Vector((0, 0, v * t * half_lap))) for u, v in ((-1, -0.6), (-0.6, -1), (0.6, -1), (1, -0.6), (1, 0.6), (0.6, 1), (-0.6, 1), (-1, 0.6))] for l, w, t in spec]
        parts.append(loft("dk_div_leg", rings([(0.004, 0.0045, 0.0022), (0.030, 0.0036, 0.0022), (0.060, 0.0028, 0.0021), (0.092, 0.0025, 0.0020), (0.095, 0.0030, 0.0024), (0.100, 0.0030, 0.0024), (0.102, 0.0022, 0.0019)]), "brass"))
        parts.append(loft("dk_div_point", rings([(0.101, 0.0016, 0.0015), (0.120, 0.0013, 0.0012), (0.150, 0.0002, 0.0002)]), "steel"))
    for ob in parts:
        apply(ob, location=True)
        ob.data.transform(m)
    return parts


def build():
    obs = carcass() + gallery() + ledger() + inkstand(0.105, 0.195) + lamp(-0.520, 0.120) + bell(0.560, 0.060)
    obs += photograph(0.375, 0.235, -0.34) + charts() + letter(0.500, -0.165, 0.16) + dividers(-0.500, -0.120, 0.7)
    return obs
