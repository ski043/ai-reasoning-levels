"""The textiles: sardine-tin bed, matchbox window seat, handkerchief curtains, crocheted rug, postage stamps.

Textures: tools/textures/labels/bed_{prints,tin,lace}.html and tools/textures/make_bed.py.
The blanket is a cloth simulation. Its result is kept in bed_cloth.json next to this file; it is made again when the sizes change.
"""
import json
from mathutils.geometry import delaunay_2d_cdt
from kit import *

HERE = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- materials


def M(k):
    return {
        "steel": lambda: lib("tin"),
        "brass": lambda: lib("brass"),
        "cork": lambda: lib("cork"),
        "litho": lambda: mat("bed_litho", tex="bed_tin", rough=0.34, metal=0.35),
        "print": lambda: label("bed_prints", rough=0.74),
        "linen": lambda: lib("linen", two_sided=True),
        "sheet": lambda: mat("bed_sheet", tex="bed_sheet_c", normal_tex="linen_n", normal=0.6, rough=0.9, two_sided=True),
        "cloth": lambda: lib("linen", "#b4252f", two_sided=True),
        "ribbon": lambda: mat("bed_ribbon", "#b0141d", rough=0.52, normal_tex="linen_n", normal=0.9, two_sided=True),
        "lace": lambda: mat("bed_lace", tex="bed_lace", rough=0.9, cutout=True, two_sided=True),
        "nordic": lambda: lib("nordic"),
        "cream": lambda: lib("knit_cream"),
        "red": lambda: lib("knit_red"),
        "gingham": lambda: lib("gingham"),
        "felt": lambda: lib("felt", "#d8323a", two_sided=True),
        "green": lambda: lib("felt", "#3f8262", two_sided=True),
        "rug": lambda: mat("bed_rug", tex="bed_rug_c", normal_tex="bed_rug_n", rough=0.95),
    }[k]()


# Rectangles in the 2048 x 2048 atlas of paper prints: x, y (from the top), width, height
PRINT = {"hotel": (0, 0, 640, 500), "mouse": (660, 0, 500, 620), "aurora": (1180, 0, 420, 560), "deer": (1620, 0, 420, 540), "cat": (0, 640, 600, 480),
         "sweet": (620, 640, 330, 370), "good": (970, 640, 330, 370), "tea": (1330, 640, 460, 560), "match": (0, 1220, 2048, 319), "matchtop": (0, 1560, 2048, 300),
         "tray": (0, 1890, 560, 150), "card": (610, 1900, 180, 130), "white": (840, 1900, 180, 130), "crimson": (1070, 1900, 180, 130)}


def pr(name, u, v):
    """0..1 inside a printed rectangle -> atlas UV (v upwards)."""
    x, y, w, h = PRINT[name]
    return ((x + u * w) / 2048, 1 - (y + (1 - v) * h) / 2048)


def tin_uv(x, y):
    return (x / 2048, 1 - y / 1024)


CHIP = {"pearl": 0, "red": 1, "blue": 2, "green": 3, "gold": 4, "black": 5}


def paint(o, uv):
    """Gives every corner of an object the same spot of a texture."""
    lay = o.data.uv_layers["UVMap"]
    for d in lay.data:
        d.uv = uv
    return o


def chip(o, colour):
    return paint(o, tin_uv(1980, 330 + CHIP[colour] * 122))


# ---------------------------------------------------------------- geometry helpers


def lerp(a, b, t):
    return a + (b - a) * t


def step(x, a, b):
    t = min(max((x - a) / (b - a), 0), 1)
    return t * t * (3 - 2 * t)


def curve(x, *pts):
    """Smooth interpolation through [(x, y), ...]."""
    if x <= pts[0][0]:
        return pts[0][1]
    for (a, ya), (b, yb) in zip(pts, pts[1:]):
        if x <= b:
            return lerp(ya, yb, step(x, a, b))
    return pts[-1][1]


def n3(x, y=0.0, z=0.0):
    return mnoise.noise(Vector((x, y, z)))


def skin(name, rows, mats, uv=None, closed=False, pick=None, keep=None, flip=False, smooth=60, caps=()):
    """A surface through rows[j][i]. uv(i, j) and pick(i, j) -> material index get unwrapped indices; closed joins the ends of each row.

    Looking at the front, i runs to the right and j runs up. caps: rows to close with a fan (0 and/or -1).
    """
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    n = len(rows[0])
    vs = [[bm.verts.new(p) for p in row] for row in rows]
    uv = uv or (lambda i, j: (i / n, j / len(rows)))
    for j in range(len(rows) - 1):
        for i in range(n if closed else n - 1):
            if keep and not keep(i, j):
                continue
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if flip:
                q.reverse()
            f = bm.faces.new([vs[b][a % n] for a, b in q])
            f.material_index = pick(i, j) if pick else 0
            for loop, (a, b) in zip(f.loops, q):
                loop[lay].uv = uv(a, b)
    for c in caps:
        row = vs[c]
        j = len(rows) - 1 if c == -1 else c
        mid = bm.verts.new(sum((v.co for v in row), Vector()) / n)
        us = [uv(i, j) for i in range(n)]
        mu = (sum(u[0] for u in us) / n, sum(u[1] for u in us) / n)
        for i in range(n):
            tri = [(row[i], us[i]), (row[(i + 1) % n], us[(i + 1) % n]), (mid, mu)]
            if (c == 0) != flip:
                tri.reverse()
            f = bm.faces.new([t[0] for t in tri])
            f.material_index = pick(0, max(0, j - 1)) if pick else 0
            for loop, t in zip(f.loops, tri):
                loop[lay].uv = t[1]
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    return from_bm(name, bm, *mats, smooth=smooth)


def rrect(cx, cy, hx, hy, r, nc=7, nx=5, ny=3):
    """Points round a rounded rectangle, counter-clockwise from the west end of the south side: (x, y, normal x, normal y, distance)."""
    out = []
    for (sx, sy, a0, horizontal) in ((1, -1, -90, True), (1, 1, 0, False), (-1, 1, 90, True), (-1, -1, 180, False)):
        ex, ey = cx + sx * (hx - r), cy + sy * (hy - r)
        a = math.radians(a0)
        nrm = (math.cos(a), math.sin(a))
        run = 2 * (hx - r) if horizontal else 2 * (hy - r)
        k = nx if horizontal else ny
        tx, ty = -nrm[1], nrm[0]
        for i in range(k):
            back = run * (1 - i / k)
            out.append((ex + nrm[0] * r - tx * back, ey + nrm[1] * r - ty * back, *nrm))
        for i in range(nc):
            b = a + math.pi / 2 * i / nc
            out.append((ex + math.cos(b) * r, ey + math.sin(b) * r, math.cos(b), math.sin(b)))
    d, res = 0.0, []
    for i, p in enumerate(out):
        if i:
            d += math.dist(p[:2], out[i - 1][:2])
        res.append((*p, d))
    return res, d + math.dist(out[-1][:2], out[0][:2])


def strip(name, pts, widths, dirs, m, thick=0.006, uv=1.0):
    """A ribbon: centre points, half widths and width directions. It has two sides and a real edge."""
    pts = [Vector(p) for p in pts]
    rows, d = [], [0.0]
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        w = Vector(dirs(i) if callable(dirs) else dirs).normalized()
        n = t.cross(w).normalized() * thick / 2
        h = widths(i / (len(pts) - 1)) if callable(widths) else widths
        rows.append([p - w * h - n, p + w * h - n, p + w * h + n, p - w * h + n])
        if i:
            d.append(d[-1] + (p - pts[i - 1]).length)
    side = (0, 1, 1, 0, 0)
    return skin(name, rows, [m], uv=lambda i, j: (d[j] / uv, side[i] * 0.1 / uv), closed=True, smooth=40, caps=(0, -1))


def yarn(name, pts, r, m, seg=6, steps=4, uv=0.35):
    return tube(name, pts, r, m, seg=seg, smooth_steps=steps, uv=uv)


def twisted(name, pts, r, m, pitch=0.030, uv=0.3):
    """Three-ply yarn: a three-lobed section that turns along the path; one step of `pitch` is a sixth of a turn."""
    fine = smooth_path(pts, 24)
    path, left = [fine[0]], pitch
    for a, b in zip(fine, fine[1:]):
        l = (b - a).length
        while l > 1e-9 and left <= l:
            a = a.lerp(b, left / l)
            l = (b - a).length
            path.append(a)
            left = pitch
        left -= l
    side, rows = Vector((1, 0, 0)), []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        side = (side - t * side.dot(t)).normalized()
        o = t.cross(side)
        rows.append([p + (side * math.cos(q) + o * math.sin(q)) * r * (1.16 if k % 2 else 0.72) for k in range(6) for q in (math.pi / 3 * (k + i),)])
    return skin(name, rows, [m], uv=lambda i, j: (j * pitch / uv, i * 0.02), closed=True, smooth=75, caps=(0, -1))


def button(name, loc, r, m, normal=(0, 0, 1), seg=12):
    """A covered upholstery button."""
    o = lathe(name, [(r * 0.8, -0.01), (r, 0.002), (r * 0.86, r * 0.34), (r * 0.45, r * 0.52), (0, r * 0.55)], m, seg=seg, uv=(0.2, 0.4))
    o.rotation_euler = Vector(normal).to_track_quat("Z", "Y").to_euler()
    o.location = loc
    return o


def pin(name, tip, head, r_head, colour, shaft=0.006):
    """A dressmaker's pin: steel shaft and a glass or pearl head."""
    return [tube(name, [tip, head], shaft, M("steel"), seg=5), chip(ball(name, r_head, M("litho"), loc=head, seg=12, rings=8), colour)]


# ---------------------------------------------------------------- the bed

BX, BY, HX, HY, R = -2.75, 1.90, 1.17, 0.82, 0.40  # tin: centre, half sizes to the side wall, corner radius
RIM = 0.66


def tin():
    ring, total = rrect(BX, BY, HX, HY, R)
    k = len(ring) - 8  # start on the west side, against the wall, where nobody sees the seam of the print
    ring = [(*q[:4], q[4] - (total if i >= k else 0)) for i, q in enumerate(ring)]
    ring = ring[k:] + ring[:k]
    curl = [(0.010 + 0.027 * math.cos(math.radians(a)), 0.635 + 0.027 * math.sin(math.radians(a))) for a in (-115, -70, -30, 10, 50, 90, 130, 175)]
    prof = [(-0.25, 0.172), (-0.02, 0.166), (0.010, 0.171), (0.021, 0.186), (0.016, 0.203), (0.0, 0.212)]
    lo = len(prof) - 1
    prof += [(0.0, 0.226), (0.010, 0.234), (0.015, 0.245), (0.010, 0.256), (0.0, 0.264), (0.0, 0.34), (0.0, 0.41), (0.0, 0.48), (0.0, 0.554), (0.010, 0.562), (0.015, 0.573), (0.010, 0.584), (0.0, 0.592), (0.0, 0.606)]
    hi = len(prof) - 1
    prof += curl + [(-0.018, 0.60), (-0.02, 0.50)]
    rows = []
    for o, z in prof:
        body = step(z, 0.2, 0.3) * step(0.64, z, z + 0.08) if z < 0.64 else 0
        rows.append([(x + nx * (o + body * 0.012 * n3(x * 2.1, y * 2.1, z * 3)), y + ny * (o + body * 0.012 * n3(x * 2.1, y * 2.1, z * 3)), z) for x, y, nx, ny, _ in ring])
    # One panel of the printed band is 1.145 long: the brand sits at x = -3.2 on the south side and in the middle of the foot end.
    dist = [p[4] for p in ring] + [ring[0][4] + total]
    start = (-3.265 - (BX - HX + R)) / 1.145 * (2048 / 3)

    def uv(i, j):
        px = 426 + dist[i] / 1.145 * (2048 / 3) - start
        o, z = prof[j]
        if lo <= j <= hi:
            return (px / 2048, 1 - (256 * (1 - (z - 0.212) / (0.606 - 0.212))) / 1024)
        return (dist[i] / 1.6, (z + o) * 1.2)

    parts = [skin("tin", rows, [M("steel"), M("litho")], uv=uv, closed=True, pick=lambda i, j: 1 if lo <= j < hi else 0, smooth=50)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            h, r = 0.17, 0.2
            c = lathe("foot", [(0, -0.012), (r * 0.93, -0.012), (r, 0.0), (r * 1.02, h * 0.5), (r * 0.985, h - 0.012), (r * 0.95, h), (0, h)], M("cork"), seg=22, uv=(1.3, 1.0), smooth=50, rot=(0, 0, random.random() * 6))
            c.location = (BX + sx * 0.87, BY + sy * 0.54, 0)
            parts.append(c)
    return parts


ROLL = (-3.705, 1.595)  # centre of the rolled-up lid


def lid():
    """The lid stands up at the west end and is rolled round its key."""
    path = [(-3.905, 0.60), (-3.912, 0.70), (-3.922, 0.86), (-3.926, 1.02), (-3.920, 1.18), (-3.905, 1.32), (-3.886, 1.44)]
    face = len(path)
    turns, r0, r1, n = 1.85, 0.158, 0.072, 38
    for i in range(n + 1):
        t = i / n
        a = math.radians(200 - 360 * turns * t)
        r = lerp(r0 + 0.022 * (1 - t) ** 6, r1, t ** 0.9)
        path.append((ROLL[0] + math.cos(a) * r, ROLL[1] + math.sin(a) * r))
    path = [Vector((x, 0, z)) for x, z in path]
    d = [0.0]
    for a, b in zip(path, path[1:]):
        d.append(d[-1] + (b - a).length)
    cols = [0, 0.03, 0.045, 0.062, 0.080, 0.30, 0.75, 1.20, 1.420, 1.438, 1.455, 1.47, 1.5]
    bead = {3: 0.012, 2: 0.006, 4: 0.006, 9: 0.012, 8: 0.006, 10: 0.006}
    th = 0.007
    y0 = BY - 0.75

    def rows(side):
        out = []
        for j, p in enumerate(path):
            t = (path[min(j + 1, len(path) - 1)] - path[max(j - 1, 0)]).normalized()
            nrm = Vector((t.z, 0, -t.x))  # points into the room on the upright part
            row = []
            for i, c in enumerate(cols):
                wob = 0.012 * n3(c * 2.0, d[j] * 1.6, 5) * step(d[j], 0, 0.5)
                row.append(p + Vector((0, y0 + c, 0)) + nrm * (side * th + bead.get(i, 0) + wob))
            out.append(row)
        return out

    top = 1.470  # height at which the printed picture starts

    def uv_in(i, j):
        z = path[j].z if j < face else 9
        return tin_uv(cols[i] / 1.5 * 940, 270 + max(3, (top - z) * 627))

    def uv_out(i, j):
        s = d[j] - d[face - 1] + 0.05
        return tin_uv(960 + cols[i] / 1.5 * 940, 270 + min(max(s * 627, 4), 730))

    a, b = rows(1), rows(-1)
    lit = [M("litho"), M("steel")]
    edge = []
    for i in (0, len(cols) - 1):
        r = [[p[i], q[i]] for p, q in zip(a, b)]
        edge.append(skin("lidedge", r, [M("steel")], uv=lambda i, j: (d[j], i * 0.02), flip=(i != 0), smooth=0))
    # the shaft and bow of the key, bent from one piece of steel wire
    x, z = ROLL
    loop = [(x, 1.16, z), (x, 1.05, z)]
    cy, ry, rz = 0.905, 0.125, 0.165
    for k in range(17):
        a_ = math.radians(28 + (360 - 56) * k / 16)
        loop.append((x + 0.012 * math.sin(a_), cy + ry * math.cos(a_) * (1 - 0.18 * math.cos(a_)), z + rz * math.sin(a_)))
    loop += [(x, 1.05, z - 0.012), (x - 0.012, 1.15, z - 0.014)]
    key = [tube("key", [(x, 1.12, z), (x, 2.0, z), (x, 2.735, z)], 0.036, M("steel"), seg=12), tube("bow", loop, 0.026, M("steel"), seg=8, smooth_steps=2)]
    for k in range(3):
        key.append(tube("wrap", [(x + 0.046 * math.cos(t), 1.075 - k * 0.034 + 0.006 * math.sin(t), z - 0.004 + 0.05 * math.sin(t)) for t in [2 * math.pi * q / 12 for q in range(12)]], 0.0165, M("steel"), seg=6, closed=True))
    return [skin("lid", a, lit, uv=uv_in, smooth=50), skin("lidout", b, lit, uv=uv_out, flip=True, smooth=50)] + edge + key


MATT = [(-0.05, 0.52), (-0.045, 0.62), (-0.025, 0.67), (-0.004, 0.715), (-0.010, 0.765), (-0.045, 0.806)]


def mattress():
    ring, total = rrect(BX, BY, HX, HY, R, nc=9, nx=12, ny=6)
    n = len(ring)
    rows = []
    for k, (o, z) in enumerate(MATT):
        row = []
        for i, (x, y, nx, ny, _) in enumerate(ring):
            tuft = -0.026 if i % 3 == 0 and k in (3, 4) else 0.004
            row.append((x + nx * (o + tuft), y + ny * (o + tuft), z + 0.006 * n3(x * 3, y * 3)))
        rows.append(row)
    for f, z in ((0.94, 0.822), (0.86, 0.838), (0.72, 0.848), (0.5, 0.855), (0.25, 0.858)):
        rows.append([(BX + (x + nx * -0.045 - BX) * f, BY + (y + ny * -0.045 - BY) * f, z + 0.012 * n3(x * f * 3, y * f * 3, 2)) for x, y, nx, ny, _ in ring])
    d = [p[4] for p in ring] + [total]

    parts = [skin("mattress", rows[:6], [M("linen")], uv=lambda i, j: (d[i] / 0.9, MATT[j][1] / 0.9), closed=True, smooth=70)]
    parts.append(skin("mattresstop", rows[5:], [M("linen")], uv=lambda i, j: tuple(q / 0.9 for q in rows[5 + j][i % n][:2]), closed=True, smooth=70, caps=(-1,)))
    parts.append(tube("piping", [(x + nx * -0.035, y + ny * -0.035, 0.812) for x, y, nx, ny, _ in ring], 0.017, M("cloth"), seg=6, closed=True, uv=0.5))
    for i in range(0, n, 3):
        x, y, nx, ny, _ = ring[i]
        if y < 2.4:
            parts.append(button("tuft", (x - nx * 0.03, y - ny * 0.03, 0.742), 0.018, M("cloth"), normal=(nx, ny, 0), seg=8))
    return parts


# The blanket: NA x NB cells of cloth, a = 0 at the head edge, b = 0 at the hem that hangs over the south side.
NA, NB, LA, LB = 34, 66, 1.2, 2.50
THICK = 0.062


def drape():
    """Lets the blanket fall on the bed. Returns the points of the cloth, [j][i].

    A small position-based cloth solver: the tin and its mattress are a rounded rectangle with a profile (distance from the side wall, height),
    so every point can be pushed out of them exactly. The cloth is a little too big for its place, which gives it folds.
    """
    path = os.path.join(HERE, "bed_cloth.json")
    tight = 0.87  # the cloth is pushed together sideways before it falls
    key = [NA, NB, LA, LB, BX, BY, HX, HY, R, tight, 1]  # count up the last number after changing the solver
    if os.path.exists(path):
        saved = json.load(open(path))
        if isinstance(saved, dict) and saved["key"] == key:
            return [[Vector(p) for p in row] for row in saved["points"]]
    import numpy as np

    prof = np.array([(0.012, 0.0), (0.012, 0.60), (0.046, 0.628), (0.046, 0.655), (0.016, 0.69), (0.010, 0.74), (-0.004, 0.785), (-0.04, 0.826), (-0.12, 0.842), (-0.30, 0.856), (-0.60, 0.866), (-0.95, 0.868)])

    def collide(q, before):
        x, y, z = q[..., 0] - BX, q[..., 1] - BY, q[..., 2]
        ax, ay = np.abs(x) - (HX - R), np.abs(y) - (HY - R)
        ox, oy = np.maximum(ax, 0), np.maximum(ay, 0)
        ln = np.hypot(ox, oy)
        d = ln + np.minimum(np.maximum(ax, ay), 0) - R
        corner = ln > 1e-9
        gx = np.where(corner, ox / np.maximum(ln, 1e-9), (ax > ay) * 1.0) * np.sign(x)
        gy = np.where(corner, oy / np.maximum(ln, 1e-9), (ax <= ay) * 1.0) * np.sign(y)
        best, px, pz = np.full(z.shape, 1e9), np.zeros(z.shape), np.zeros(z.shape)
        top = np.interp(-d, -prof[2:, 0], prof[2:, 1])
        side = np.interp(z, prof[:7, 1], prof[:7, 0])
        inside = (z < top) & (d < side)
        for (d0, z0), (d1, z1) in zip(prof, prof[1:]):
            ex, ez = d1 - d0, z1 - z0
            t = np.clip(((d - d0) * ex + (z - z0) * ez) / (ex * ex + ez * ez), 0, 1)
            cx, cz = d0 + ex * t, z0 + ez * t
            dd = (d - cx) ** 2 + (z - cz) ** 2
            m = dd < best
            best, px, pz = np.where(m, dd, best), np.where(m, cx, px), np.where(m, cz, pz)
        out = q.copy()
        out[..., 0] += np.where(inside, (px - d) * gx, 0)
        out[..., 1] += np.where(inside, (px - d) * gy, 0)
        out[..., 2] = np.where(inside, pz, z)
        # friction: on top a touching point keeps its place, on the side it can slide down
        push = out - q
        nrm = push / (np.linalg.norm(push, axis=-1, keepdims=True) + 1e-9)
        move = out - before
        dn = (move * nrm).sum(-1, keepdims=True) * nrm
        grip = np.where(nrm[..., 2:] > 0.5, 0.04, 0.55)
        return np.where(inside[..., None], before + dn + (move - dn) * grip, out)

    j, i = np.mgrid[0 : NB + 1, 0 : NA + 1].astype(float)
    u, v = i / NA, j / NB
    q = np.zeros((NB + 1, NA + 1, 3))
    q[..., 0] = -3.0 + 0.06 + LA * u * tight + 0.10 * (0.5 - v) + 0.012 * np.sin(v * 9)
    q[..., 1] = 0.565 + LB * v * 0.985
    wave = np.sin(u * 2 * np.pi * 2.6 + 0.8 + 1.6 * np.sin(v * 3.1)) * 0.6 + np.sin(u * 2 * np.pi * 4.3 + v * 5) * 0.4
    q[..., 2] = 0.935 + 0.062 * wave * (0.62 + 0.38 * np.cos(v * 5)) + 0.02 * np.sin(v * 21 + u * 4)
    old = q.copy()
    hx, hy = LA / NA, LB / NB
    links = []  # (slices of the two ends, rest length, stiffness)
    A = lambda dj, di: (slice(0, NB + 1 - dj), slice(0, NA + 1 - di) if di >= 0 else slice(-di, NA + 1))
    B = lambda dj, di: (slice(dj, NB + 1), slice(di, NA + 1) if di >= 0 else slice(0, NA + 1 + di))
    for dj, di, k in ((0, 1, 0.9), (1, 0, 0.9), (1, 1, 0.35), (1, -1, 0.35), (0, 2, 0.30), (2, 0, 0.30), (0, 4, 0.12), (4, 0, 0.12)):
        links.append((A(dj, di), B(dj, di), math.hypot(dj * hy, di * hx), k * 0.5))
    n = (NA + 1) * (NB + 1)
    far = (np.abs(i.reshape(-1, 1) - i.reshape(1, -1)) + np.abs(j.reshape(-1, 1) - j.reshape(1, -1))) > 4
    for f in range(520):
        vel = (q - old) * (0.985 if f < 400 else 0.90)
        old = q.copy()
        q = q + vel
        q[..., 2] -= 9.8 / 60 / 60 * 0.45
        for it in range(14):
            for a_, b_, rest, k in links:
                d = q[b_] - q[a_]
                l = np.linalg.norm(d, axis=-1, keepdims=True) + 1e-9
                c = d * (1 - rest / l) * k
                w = np.zeros_like(q)
                w[a_] += c
                w[b_] -= c
                q = q + w * 0.62
            if it % 4 == 3:
                q = collide(q, old)
        if f % 8 == 0:
            fl = q.reshape(-1, 3)
            d2 = ((fl[:, None] - fl[None]) ** 2).sum(-1)
            hit = far & (d2 < 0.055 ** 2)
            for x_, y_ in np.argwhere(hit):
                e = fl[x_] - fl[y_]
                l = math.sqrt(d2[x_, y_]) + 1e-6
                fl[x_] += e / l * (0.055 - l) * 0.25
            q = fl.reshape(q.shape)
        q = collide(q, old)
    json.dump({"key": key, "points": [[[round(float(c), 4) for c in p] for p in row] for row in q]}, open(path, "w"))
    return [[Vector(p) for p in row] for row in q.tolist()]


class Cloth:
    """The draped blanket as a surface that other things can lie on: at(a, b, h) with a, b in room units along the cloth."""

    def __init__(self):
        self.p = drape()
        for _ in range(2):  # iron out the grid of the simulation
            q = self.p
            self.p = [[(q[j][i] * 2 + q[max(j - 1, 0)][i] + q[min(j + 1, NB)][i] + q[j][max(i - 1, 0)] + q[j][min(i + 1, NA)]) / 6 if 0 < i < NA and 0 < j < NB else q[j][i] for i in range(NA + 1)] for j in range(NB + 1)]
        self._normals()
        self.p = [[self.p[j][i] + self.n[j][i] * self.fold(i * LA / NA, j * LB / NB) for i in range(NA + 1)] for j in range(NB + 1)]
        self._normals()

    @staticmethod
    def fold(a, b):
        """The big soft folds, sculpted on top of the simulation: waves in the hanging part and ridges pulled across the bed."""
        hang = 1 - step(b, 0.30, 0.86)
        wave = 0.5 + 0.5 * math.cos(2 * math.pi * (a / 0.43 + 0.10 * math.sin(b * 4 + 1) + 0.40))
        h = hang * (0.030 + 0.034 * (1 - min(b / 0.6, 1))) * wave ** 1.2
        for a0, b0, a1, b1, w, k in ((0.42, 0.56, 0.60, 1.30, 0.050, 0.050), (0.74, 0.55, 0.62, 1.06, 0.045, 0.042), (1.06, 0.55, 0.84, 1.10, 0.050, 0.045), (0.40, 1.42, 0.74, 1.70, 0.055, 0.040), (0.42, 2.02, 0.72, 1.84, 0.050, 0.036), (0.36, 1.12, 0.46, 1.62, 0.045, 0.030), (1.10, 1.3, 0.8, 1.55, 0.05, 0.03)):
            l2 = (a1 - a0) ** 2 + (b1 - b0) ** 2
            t = min(max(((a - a0) * (a1 - a0) + (b - b0) * (b1 - b0)) / l2, 0), 1)
            d = math.hypot(a - lerp(a0, a1, t) - 0.03 * math.sin(t * 5), b - lerp(b0, b1, t))
            h = max(h, k * math.exp(-((d / w) ** 2)) * math.sin(math.pi * (0.12 + 0.86 * t)) ** 0.7) + 0.25 * min(h, k * math.exp(-((d / w) ** 2)))
        free = 1 - step(a, 0.68, 0.78) * step(b, 0.62, 0.74) * (1 - step(b, 2.16, 2.28))  # the folded throw presses it flat
        return (h + 0.014 * (0.5 + 0.5 * n3(a * 4, b * 4, 6)) * (1 - hang * 0.5)) * free

    def _normals(self):
        self.n = [[((self.p[j][min(i + 1, NA)] - self.p[j][max(i - 1, 0)]).cross(self.p[min(j + 1, NB)][i] - self.p[max(j - 1, 0)][i])).normalized() for i in range(NA + 1)] for j in range(NB + 1)]

    def _mix(self, g, a, b):
        x, y = min(max(a / LA * NA, 0), NA), min(max(b / LB * NB, 0), NB)
        i, j = min(int(x), NA - 1), min(int(y), NB - 1)
        u, v = x - i, y - j
        return g[j][i].lerp(g[j][i + 1], u).lerp(g[j + 1][i].lerp(g[j + 1][i + 1], u), v)

    def at(self, a, b, h=0.0):
        return self._mix(self.p, a, b) + self._mix(self.n, a, b).normalized() * h

    def normal(self, a, b):
        return self._mix(self.n, a, b).normalized()


def blanket(c):
    hem = 4  # rows of cream ribbing at the hanging end

    def h(i, j):
        if j <= hem:
            return THICK * 0.86 + (0.014 if i % 2 else -0.013) * (1 if j < hem else 0.3)
        return THICK + 0.006 * n3(i * 0.45, j * 0.45)

    top = [[c.p[j][i] + c.n[j][i] * h(i, j) for i in range(NA + 1)] for j in range(NB + 1)]
    low = [[c.p[j][i] + c.n[j][i] * 0.004 for i in range(NA + 1)] for j in range(NB + 1)]
    uv = lambda i, j: (5.6 / 48 + i * LA / NA / 1.5, 0.27 + (j * LB / NB - 0.17) / 1.5)
    rib = lambda i, j: ((i + 0.5) / 24, j * LB / NB / 0.95)  # one stitch per column, so that every second one stands up
    both = lambda i, j: rib(i, j) if j <= hem else uv(i, j)
    mats = [M("nordic"), M("cream")]
    parts = [skin("blanket", top[hem:], mats, uv=lambda i, j: uv(i, j + hem), smooth=0), skin("hem", top[: hem + 1], mats[1:], uv=rib, smooth=0)]
    parts.append(skin("back", low, mats, uv=both, flip=True, pick=lambda i, j: 1 if j < hem else 0, keep=lambda i, j: i > NA - 4 or (j < 7 and i > 2), smooth=0))
    # rounded edges
    loop = [(i, 0) for i in range(NA)] + [(NA, j) for j in range(NB)] + [(i, NB) for i in range(NA, 0, -1)] + [(0, j) for j in range(NB, 0, -1)]
    rows = [[], [], [], []]
    for i, j in loop:
        ia, ja = min(max(i, 1), NA - 1), min(max(j, 1), NB - 1)
        out = (c.p[j][i] - c.p[ja][ia]).normalized()
        lo, hi = low[j][i], top[j][i]
        rows[0].append(lo)
        rows[1].append(lo.lerp(hi, 0.20) + out * 0.022)
        rows[2].append(lo.lerp(hi, 0.74) + out * 0.024)
        rows[3].append(hi)
    parts.append(skin("edge", rows, mats, uv=lambda i, j: both(*loop[i % len(loop)]) if not j else tuple(a + b * j * 0.012 for a, b in zip(both(*loop[i % len(loop)]), (0.7, 1))), closed=True, pick=lambda i, j: 1 if loop[i][1] < hem else 0, smooth=0))
    o = join("blanket", parts)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0004)
    bm.to_mesh(o.data)
    bm.free()
    o.data.shade_smooth()
    # a stitch has come loose at the hem and trails over the floor
    p = c.at(1.02, 0.0, THICK * 0.5)
    x, y, z = p
    tail = [p + Vector((0, 0.01, 0.03)), p, (x + 0.02, y - 0.02, z - 0.07), (x + 0.05, y - 0.015, z * 0.55), (x + 0.03, y - 0.03, 0.07), (x + 0.07, y - 0.09, 0.016), (x + 0.20, y - 0.15, 0.014), (x + 0.30, y - 0.10, 0.014), (x + 0.27, y - 0.01, 0.014), (x + 0.17, y - 0.03, 0.030), (x + 0.19, y - 0.17, 0.020), (x + 0.31, y - 0.26, 0.013), (x + 0.42, y - 0.21, 0.013), (x + 0.47, y - 0.29, 0.013), (x + 0.41, y - 0.38, 0.013)]
    return [o, twisted("stitch", tail, 0.018, M("cream"), pitch=0.034)]


def turndown(c):
    """The top sheet, folded back over the blanket, with a lace edge."""
    nb, t = 52, THICK + 0.014
    b0, b1 = 0.10, LB - 0.1
    reach = lambda b: 0.30 + 0.07 * step(b, 1.4, 0.2) + 0.018 * math.sin(b * 5.2)
    arc = 5
    cols = arc + 6
    rows = []
    for k in range(nb + 1):
        b = lerp(b0, b1, k / nb)
        n = c.normal(0, b)
        out = (c.at(0, b) - c.at(0.06, b)).normalized()
        mid = c.at(0, b, t / 2)
        row = []
        for q in range(arc):
            a = math.radians(-95 + 170 * q / (arc - 1))
            row.append(mid + out * (math.cos(a) * (t / 2 + 0.014)) + n * (math.sin(a) * (t / 2 + 0.006)))
        for q in range(1, cols - arc + 1):
            a = reach(b) * q / (cols - arc)
            puff = 0.012 * math.sin(math.pi * q / (cols - arc)) + 0.020 * abs(n3(a * 5 + b * 2.5, b * 6.5, 8)) + 0.006 * n3(a * 9, b * 13, 2)
            row.append(c.at(a, b, t + 0.004 + puff))
        rows.append(row)
    uv = lambda i, j: (i * 0.05 / 0.6, lerp(b0, b1, j / nb) / 0.6)
    parts = [skin("sheet", rows, [M("sheet")], uv=uv, smooth=80)]
    lace = []
    for k in range(nb + 1):
        b = lerp(b0, b1, k / nb)
        lace.append([c.at(reach(b) - 0.012 + 0.10 * q / 2, b, t + 0.013 - 0.004 * q) for q in range(3)])
    parts.append(skin("sheetlace", lace, [M("lace")], uv=lambda i, j: (lerp(b0, b1, j / nb) / 0.24, 1 - i / 2), smooth=80))
    return parts


def throw(c):
    """The spare blanket: cream knitting folded in three, lying across the foot end."""
    w, hh, th = 0.35, 0.052, 0.046
    mid = []
    for a in range(5):
        mid.append((0.0 + w * a / 4, 0.0))
    mid += [(w + math.cos(math.radians(q)) * hh / 2, hh / 2 + math.sin(math.radians(q)) * hh / 2) for q in (-50, 0, 50)]
    for a in range(5):
        mid.append((w - (w - 0.01) * a / 4, hh))
    mid += [(0.01 - math.cos(math.radians(q)) * hh / 2, hh * 1.5 + math.sin(math.radians(q)) * hh / 2) for q in (-50, 0, 50)]
    for a in range(5):
        mid.append((0.01 + (w - 0.03) * a / 4, hh * 2))
    left, right, d = [], [], [0.0]
    for i, p in enumerate(mid):
        a, b = mid[max(i - 1, 0)], mid[min(i + 1, len(mid) - 1)]
        l = math.dist(a, b)
        tx, ty = (b[0] - a[0]) / l, (b[1] - a[1]) / l
        left.append((p[0] - ty * th / 2, p[1] + tx * th / 2))
        right.append((p[0] + ty * th / 2, p[1] - tx * th / 2))
        if i:
            d.append(d[-1] + math.dist(p, mid[i - 1]))
    e = mid[-1]
    prof = right + [(e[0] + th * 0.42, e[1] - 0.008), (e[0] + th * 0.42, e[1] + 0.008)] + left[::-1] + [(-th * 0.42, 0.008), (-th * 0.42, -0.008)]
    dist = d + [d[-1] + 0.03, d[-1] + 0.05] + d[::-1] + [-0.03, -0.05, 0]
    def bed_top(a, b, h):
        p = sum((c.at(a + da, b + db, THICK) for da in (-0.07, 0, 0.07) for db in (-0.09, 0, 0.09)), Vector()) / 9
        q = c.at(a, b, THICK)
        return Vector((q.x, q.y, max(p.z, q.z) + h))

    # lies on the blanket: start 0.70 from its head edge, across the bed
    nb = 20
    rows = []
    for k in range(nb + 1):
        t = k / nb
        end = min(k, nb - k)
        tuck = {0: 0.62, 1: 0.95}.get(end, 1.0)
        b = lerp(0.70, 2.20, t) + (0.016 if k == 1 else -0.016 if k == nb - 1 else 0)
        row = []
        for a, h in prof:
            lay = round((h) / hh)
            sq = (h - lay * hh) * tuck + lay * hh
            aa = 0.775 + a * (1 + 0.03 * math.sin(t * 5 + lay)) + 0.020 * math.sin(t * 4.1 + 1) + 0.012 * n3(t * 5, lay * 3.0)
            shift = (0.02 * n3(a * 5, lay * 4.0) + (0.018, -0.012, 0.008)[min(max(lay, 0), 2)]) * (1 if k > nb / 2 else -1) * (end < 2)
            row.append(bed_top(aa, b + shift, 0.018 + sq + 0.012 * n3(t * 5, a * 4, lay * 0.4)))
        rows.append(row)
    m = len(prof)
    o = skin("throw", rows, [M("cream")], uv=lambda i, j: (j * 1.5 / nb / 1.1, dist[i] / 1.1), closed=True, flip=True, smooth=80)
    # the ends, between the two sides of each layer
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    k = len(mid)
    for r, rev in ((rows[0], False), (rows[-1], True)):
        for i in range(k - 1):
            q = [r[i], r[i + 1], r[2 * k + 1 - (i + 1)], r[2 * k + 1 - i]]
            f = bm.faces.new([bm.verts.new(p) for p in (q[::-1] if rev else q)])
            for loop, u in zip(f.loops, ((0, 0), (0.05, 0), (0.05, 0.04), (0, 0.04))):
                loop[lay].uv = (u[0] + i * 0.05, u[1])
    return [o, from_bm("throwend", bm, M("cream"), smooth=80)]


def teabag(at, yaw, seed, pitch=5):
    """One tea bag, filled, lying with its folded top against the headboard. Returns parts and a function (u, v, h) -> world."""
    w, body, flap = 0.72, 0.60, 0.17
    nu, nv, nf = 20, 17, 4
    frame = Matrix.Translation(at) @ Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Rotation(math.radians(pitch), 4, "Y") @ Matrix.Rotation(math.radians(90), 4, "Z")

    # local: x across the bag, y from the bottom seam (0) up to the flap, z = thickness
    def shape(u, v, side):
        s, t = 2 * u - 1, v
        if t <= 1:
            pinch = 0.035 * math.sin(math.pi * t) ** 0.7 * abs(s) ** 3
            x = s * (w / 2 - pinch)
            full = max(0, 1 - abs(s) ** 3.2) ** 0.62 * max(0, 1 - abs(2 * t - 1) ** 3.6) ** 0.6 * (1.10 - 0.32 * t)
            z = side * (0.125 if side > 0 else 0.070) * full
            seam = (1 - full) * full * 4
            z += side * (0.020 * n3(s * 3.4, t * 3.4, seed) * full + 0.020 * math.sin((s * 17 if abs(2 * t - 1) > abs(s) else t * 26) + seed) * seam * 0.45 + 0.012 * n3(s * 11, t * 11, seed + 3) * seam)
            return Vector((x, (t - 0.5) * body, z + 0.0012 * side))
        q = t - 1
        return Vector((s * (w / 2) * (1 - 0.48 * step(q, 0.15, 1.05)), body * 0.5 + q * flap, 0.05 * q ** 1.4 + 0.012 * n3(s * 3, q * 2, seed) + 0.0012 * side))

    vs = [i / nv for i in range(nv + 1)] + [1 + (i + 1) / nf for i in range(nf)]
    parts = []
    for side in (1, -1):
        rows = [[frame @ shape(i / nu, v, side) for i in range(nu + 1)] for v in vs]
        uv = lambda i, j: pr("tea", lerp(0.012, 0.988, i / nu), 0.008 + (0.765 * vs[j] if vs[j] <= 1 else 0.765 + 0.21 * (vs[j] - 1)))
        parts.append(skin("bag", rows, [M("print")], uv=uv, flip=side < 0, smooth=70, keep=None if side > 0 else (lambda i, j: j > nv - 1 or j < 2 or i < 2 or i > nu - 3)))
    edge = lambda v, u: [frame @ shape(u, v, 1), frame @ shape(u, v, -1)]
    # folded top edge
    rows = [edge(vs[-1], i / nu) for i in range(nu + 1)]
    parts.append(skin("bagtop", rows, [M("print")], uv=lambda i, j: pr("tea", j / nu, 0.99), smooth=0, flip=True))
    # staple across the flap
    p = [frame @ (shape(u, 1.62, 1) + Vector((0, 0, 0.006))) for u in (0.45, 0.5, 0.55)]
    parts.append(tube("staple", p, 0.007, M("steel"), seg=5))
    return parts, lambda u, v, h=0.0: frame @ (shape(u, v, 1) + Vector((0, 0, h)))


def tag(name, frame, w=0.36, h=0.404):
    """A paper tag with a slight curl; the string goes in at its top."""
    nx, ny = 4, 6
    bend = lambda u, v: 0.020 * (1 - v) ** 2 + 0.010 * (2 * u - 1) ** 2
    rows = [[frame @ Vector(((i / nx - 0.5) * w, -bend(i / nx, j / ny), (j / ny - 1) * h)) for i in range(nx + 1)] for j in range(ny + 1)]
    back = [[p + (frame.to_3x3() @ Vector((0, 0.009, 0))) for p in row] for row in rows]
    uv = lambda i, j: pr(name, i / nx, j / ny)
    blank = lambda i, j: pr("white", i / nx, j / ny)
    parts = [skin("tag", rows, [M("print")], uv=uv), skin("tagback", back, [M("print")], uv=blank, flip=True)]
    ring = [(i, 0) for i in range(nx)] + [(nx, j) for j in range(ny)] + [(i, ny) for i in range(nx, 0, -1)] + [(0, j) for j in range(ny, 0, -1)]
    parts.append(skin("tagedge", [[back[j][i] for i, j in ring], [rows[j][i] for i, j in ring]], [M("print")], uv=lambda i, j: pr("white", 0.5, 0.5 + j * 0.01), closed=True, smooth=0))
    return parts


def pillows():
    a, fa = teabag((-3.43, 1.50, 0.945), -4, 1)
    b, fb = teabag((-3.41, 2.29, 0.945), 6, 9)
    parts = a + b
    cotton = M("linen")
    # the first string runs over the edge of the bed; its tag hangs down the side
    top = Vector((-3.70, 0.975, 0.565))
    s = [fa(0.5, 1.62, 0.012), fa(0.42, 1.30, 0.03), fa(0.24, 0.98, 0.02), fa(0.05, 0.84, 0.03), (-3.665, 1.08, 0.855), (-3.685, 1.015, 0.80), (-3.697, 0.985, 0.70), (-3.70, 0.978, 0.62), top]
    parts.append(yarn("string", s, 0.0075, cotton, seg=5, steps=5))
    parts += tag("sweet", Matrix.Translation(top + Vector((0, 0, 0.022))) @ Matrix.Rotation(math.radians(-4), 4, "Y") @ Matrix.Rotation(math.radians(10), 4, "Z"))
    # the second one lies on its pillow
    o = fb(0.46, 0.80, 0.010)
    ex = (fb(0.62, 0.6) - fb(0.30, 0.6)).normalized()
    ey = (fb(0.45, 0.82) - fb(0.45, 0.20)).normalized()
    ex, ey = (ex + ey * 0.10).normalized(), (ey - ex * 0.10)
    ey = (ey - ex * ey.dot(ex)).normalized()
    m = Matrix((ex, -(ex.cross(ey)), ey)).transposed().to_4x4()
    m.translation = o + ex.cross(ey) * 0.024
    parts += tag("good", m, 0.30, 0.336)
    s = [fb(0.5, 1.62, 0.012), fb(0.60, 1.25, 0.03), fb(0.74, 1.0, 0.02), fb(0.78, 0.86, 0.014), fb(0.64, 0.84, 0.014), fb(0.52, 0.86, 0.018), m @ Vector((0, 0.0, -0.03))]
    parts.append(yarn("string", s, 0.0075, cotton, seg=5, steps=5))
    return parts


def cap():
    """The night watchman's stocking cap, pulled over the north end of the roll."""
    x, z = ROLL
    path = [Vector(p) for p in ((x, 2.30, z), (x, 2.40, z), (x, 2.52, z + 0.004), (x + 0.005, 2.64, z + 0.006), (x + 0.03, 2.75, z - 0.02), (x + 0.075, 2.83, z - 0.09), (x + 0.115, 2.865, z - 0.19), (x + 0.135, 2.87, z - 0.30), (x + 0.145, 2.865, z - 0.41), (x + 0.15, 2.86, z - 0.48))]
    rad = [0.205, 0.212, 0.213, 0.204, 0.172, 0.135, 0.105, 0.080, 0.052, 0.026]
    # finer
    fine, fr = [], []
    for i in range(len(path) - 1):
        p0, p1, p2, p3 = (path[min(max(i + k, 0), len(path) - 1)] for k in (-1, 0, 1, 2))
        for s in range(2):
            t = s / 2
            fine.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
            fr.append(lerp(rad[i], rad[i + 1], t))
    fine.append(path[-1])
    fr.append(rad[-1])
    seg = 24
    side = Vector((1, 0, 0))

    def ring(p, t, r, j, ribs=0.0):
        s = (side - t * side.dot(t)).normalized()
        u = t.cross(s)
        out = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            wr = 1 + 0.07 * step(j, 5, 12) * math.sin(a * 3 + j * 0.8) + 0.05 * n3(math.cos(a) * 1.5, math.sin(a) * 1.5, j * 0.35)
            out.append(p + (s * math.cos(a) + u * math.sin(a)) * (r * wr + (ribs if k % 2 else -ribs)))
        return out

    tan = [(fine[min(i + 1, len(fine) - 1)] - fine[max(i - 1, 0)]).normalized() for i in range(len(fine))]
    rows = [ring(p, t, r, j) for j, (p, t, r) in enumerate(zip(fine, tan, fr))]
    d = [0.0]
    for a, b in zip(fine, fine[1:]):
        d.append(d[-1] + (b - a).length)
    parts = [skin("cap", rows[1:], [M("red")], uv=lambda i, j: (i / seg * 1.2, d[j] / 1.1), closed=True, flip=False, smooth=80)]
    # turned-up brim, ribbed
    y = Vector((0, 1, 0))
    brim = [(2.300, 0.186, 0), (2.288, 0.205, 0.004), (2.292, 0.226, 0.009), (2.33, 0.242, 0.010), (2.40, 0.243, 0.010), (2.455, 0.238, 0.009), (2.478, 0.224, 0.005), (2.474, 0.208, 0)]
    rows = [ring(Vector((x, yy, z)), y, r, 0, rib) for yy, r, rib in brim]
    parts.append(skin("brim", rows, [M("cream")], uv=lambda i, j: (i / seg * 1.2, j * 0.04), closed=True, smooth=80))
    # pompom: a core and a few hundred cut ends of yarn
    c0 = fine[-1] + Vector((0.004, 0, -0.050))
    pom = [ball("pom", 0.074, M("sheet"), loc=c0, seg=12, rings=8)]
    rng = random.Random(4)
    verts, faces, uvs = [], [], []
    for k in range(330):
        y_ = 1 - 2 * (k + 0.5) / 330
        q = k * 2.399963
        d = Vector((math.sqrt(1 - y_ * y_) * math.cos(q), y_, math.sqrt(1 - y_ * y_) * math.sin(q)))
        d = (d + Vector([rng.uniform(-0.16, 0.16) for _ in range(3)])).normalized()
        s1 = d.orthogonal().normalized()
        s2 = d.cross(s1)
        n0, tone = len(verts), rng.random()
        for w in range(3):
            g = 2 * math.pi * w / 3 + k
            verts.append(c0 + d * 0.066 + (s1 * math.cos(g) + s2 * math.sin(g)) * 0.0155)
        verts.append(c0 + d * rng.uniform(0.102, 0.124) + Vector((0, 0, -0.004)))
        faces += [(n0 + w, n0 + (w + 1) % 3, n0 + 3) for w in range(3)]
        uvs += [(tone, 0.0)] * 3 + [(tone + 0.02, 0.06)]
    pom.append(mesh("pomyarn", verts, faces, M("sheet"), uvs=uvs, smooth=180))
    dynamic(join("D_pompom", pom, origin=fine[-1]), hit="bed", lit="probe")  # hundreds of loose ends: too fine for a lightmap
    return parts


def bed():
    c = Cloth()
    parts = tin() + lid() + mattress() + blanket(c) + turndown(c) + throw(c) + pillows() + cap()
    static(join("S_bed", parts), hit="bed")


# ---------------------------------------------------------------- the window seat


def pad(name, hx, hy, up, down, m, nx, ny, frame, uv=0.8, square=(7, 5), dimples=(), depth=0.05, dr=0.09, wrinkle=0.012, seed=0, low=True, turn=0.0):
    """A stuffed cushion, 2hx x 2hy, bulging `up` and `down` from its seam. Returns the cushion and the points of its seam."""

    def outline(u, v):
        # square grid -> rounded outline with slightly hollow sides
        x, y = u * hx, v * hy
        k = max(abs(u), abs(v)) ** 6
        corner = (abs(u) * abs(v)) ** 5
        x *= 1 - 0.10 * corner - 0.020 * k * (1 - abs(v) ** 3) * (hy / hx)
        y *= 1 - 0.10 * corner * hx / max(hx, hy) - 0.030 * k * (1 - abs(u) ** 3)
        return x, y

    def z(u, v, side):
        full = max(0, 1 - abs(u) ** square[0]) ** 0.55 * max(0, 1 - abs(v) ** square[1]) ** 0.55
        x, y = u * hx, v * hy
        h = full * (up if side > 0 else down)
        if side > 0:
            for dx, dy in dimples:
                r = math.hypot(x - dx, y - dy)
                a = math.atan2(y - dy, x - dx)
                h -= depth * math.exp(-((r / dr) ** 2)) * (1 + 0.14 * math.sin(a * 6))
        seam = min(1, 4 * (1 - full)) * full
        return side * h + wrinkle * full * n3(x * 5, y * 5, seed) + wrinkle * 0.8 * seam * n3(x * 16, y * 16, seed + 4)

    grid = lambda n, p: [math.copysign(1 - (1 - abs(t)) ** p, t) for t in (2 * i / n - 1 for i in range(n + 1))]
    us, vs = grid(nx, 1.25), grid(ny, 1.3)
    ca, sa = math.cos(turn), math.sin(turn)
    parts = []
    for side in (1, -1) if low else (1,):
        rows = [[frame @ Vector((*outline(u, v), z(u, v, side))) for u in us] for v in vs]
        parts.append(skin(name, rows, [m], uv=lambda i, j: ((us[i] * hx * ca - vs[j] * hy * sa) / uv, (us[i] * hx * sa + vs[j] * hy * ca) / uv), flip=side < 0, smooth=80))
    rim = [(u, -1) for u in us[:-1]] + [(1, v) for v in vs[:-1]] + [(u, 1) for u in us[:0:-1]] + [(-1, v) for v in vs[:0:-1]]
    return parts, [frame @ Vector((*outline(u, v), 0)) for u, v in rim], lambda x, y: frame @ Vector((x, y, z(x / hx, y / hy, 1)))


def matchbox():
    x0, x1, y0, y1, h = -1.35, 1.275, 2.490, 3.150, 0.415
    r = 0.014
    corner = lambda y, z, a: [(y + r * math.cos(math.radians(a + q)), z + r * math.sin(math.radians(a + q))) for q in (0, 30, 60, 90)]
    prof = corner(y0 + r, r - 0.012, 180) + corner(y1 - r, r - 0.012, 270) + corner(y1 - r, h - r, 0) + corner(y0 + r, h - r, 90)  # counter-clockwise seen from the west... south, bottom, north, top
    xs = [x0, x0 + 0.01] + [lerp(x0, x1, i / 8) for i in range(1, 8)] + [x1 - 0.01, x1]
    bow = lambda x, z: 0.006 * math.sin(math.pi * (x - x0) / (x1 - x0)) * math.sin(math.pi * z / h)  # old card is never quite flat
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rows = [[bm.verts.new((x, y - (bow(x, z) if y < 2.6 else 0), z)) for y, z in prof] for x in xs]
    n = len(prof)
    for j in range(len(xs) - 1):
        for i in range(n):
            f = bm.faces.new([rows[j][i], rows[j][(i + 1) % n], rows[j + 1][(i + 1) % n], rows[j + 1][i]])
            m = f.calc_center_median()
            for loop in f.loops:
                x, y, z = loop.vert.co
                u = (x - x0) / (x1 - x0)
                south = m.y < y0 + 0.012
                loop[lay].uv = pr("match", u, 0.02 + 0.96 * max(z, 0) / h) if south else pr("matchtop", u, min(max((y - y0) / (y1 - y0), 0.01), 0.99))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    sleeve = from_bm("sleeve", bm, M("print"), smooth=45)
    parts = [sleeve]
    # open ends of the sleeve: the thickness of the card, then the tray
    t = 0.024
    for x, s in ((x0, -1), (x1, 1)):
        ring = [(y0, -0.012), (y1, -0.012), (y1, h), (y0, h)]
        inner = [(y0 + t, t), (y1 - t, t), (y1 - t, h - t), (y0 + t, h - t)]
        rr = [[(x, y, z) for y, z in ring], [(x, y, z) for y, z in inner], [(x - s * 0.12, y, z) for y, z in inner]]
        rr[0] = [(x, y + (r * 0.3 if y == y0 else -r * 0.3), z + (r * 0.3 if z < 0 else -r * 0.3)) for y, z in ring]
        parts.append(skin("sleeveend", rr, [M("print")], uv=lambda i, j: pr("card", 0.2 + 0.15 * (i % 4), 0.2 + 0.2 * j), closed=True, flip=s < 0, smooth=0))
    ty0, ty1, tz1 = y0 + t + 0.008, y1 - t - 0.008, h - t - 0.012
    for x, s in ((1.348, 1), (x0 + 0.055, -1)):
        o = box("tray", (0.02, ty1 - ty0, tz1 - t - 0.003), M("print"), loc=(x - s * 0.01, (ty0 + ty1) / 2, (tz1 + t + 0.003) / 2), bevel=0.006, seg=2)
        layer = o.data.uv_layers["UVMap"]
        for p in o.data.polygons:
            for li in p.loop_indices:
                co = o.data.vertices[o.data.loops[li].vertex_index].co
                layer.data[li].uv = pr("tray", 0.5 + s * co.y / (ty1 - ty0) * 0.98, 0.5 + co.z / (tz1 - t) * 0.96) if abs(p.normal.x) > 0.5 else pr("card", 0.5, 0.5)
        parts.append(o)
    for y in (ty0 + 0.01, ty1 - 0.01):
        o = box("trayside", (0.12, 0.02, tz1 - t - 0.003), M("print"), loc=(1.28, y, (tz1 + t + 0.003) / 2), bevel=0.005, seg=1)
        parts.append(paint(o, pr("card", 0.5, 0.5)))
    rng = random.Random(2)
    n = 13
    for k in range(n):
        y = lerp(ty0 + 0.045, ty1 - 0.045, k / (n - 1)) + rng.uniform(-0.004, 0.004)
        x, z = 1.302 + rng.uniform(-0.012, 0.010), 0.318 + rng.uniform(-0.010, 0.006)
        parts.append(chip(ball("head", 0.021, M("litho"), loc=(x, y, z), seg=8, rings=5, scale=(1.35, 1, 1)), "red" if k != 8 else "black"))
        o = box("stick", (0.10, 0.028, 0.028), M("print"), loc=(x - 0.06, y, z), rot=(rng.uniform(-0.4, 0.4), 0, 0), bevel=0)
        parts.append(paint(o, pr("card", 0.5, 0.5)))
    return parts


def slipper(at, turn, m, trim):
    """A felt slipper, 0.27 long, toe towards -Y before turning."""
    frame = Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    half = lambda t: 0.058 * (1 - abs(2 * t - 1) ** 2.6) ** 0.5 * (1.10 - 0.24 * step(t, 0.35, 0.75) + 0.08 * step(t, 0.75, 1))  # t: 0 toe, 1 heel
    L = 0.27
    ts = [0.012, 0.05, 0.12, 0.22, 0.34, 0.46, 0.56, 0.66, 0.78, 0.89, 0.96, 0.988]
    seg = 12
    # how far round the foot each cross-section reaches (1 = closed over the top) and how high it is
    reach = lambda t: curve(t, (0.44, 1.0), (0.58, 0.62), (0.75, 0.52), (1.0, 0.50))
    high = lambda t: curve(t, (0.0, 0.035), (0.10, 0.060), (0.36, 0.088), (0.50, 0.092), (0.75, 0.080), (1.0, 0.078))
    out, inn = [], []
    for t in ts:
        ro, ri = [], []
        for i in range(seg + 1):
            q = i / seg
            lim = math.pi / 2 * reach(t)
            a = lim * q * 2 if q <= 0.5 else math.pi - lim * (2 - q * 2)
            for lst, k in ((ro, 0.0), (ri, 0.011)):
                w, h = max(half(t) - k, 0.003), max(high(t) - k, 0.004)
                lst.append(frame @ Vector((-math.cos(a) * w * (1 + 0.10 * math.sin(a)), (t - 0.5) * L, 0.016 + abs(math.sin(a)) ** 0.8 * h)))
        out.append(ro)
        inn.append(ri)
    openfrom = 5
    uv = lambda i, j: (i * 0.07, ts[min(j, len(ts) - 1)] * L * 2.4)

    def half_skin(rows, flip, cols):
        return skin("slipper", [r[cols] for r in rows], [m], uv=uv, flip=flip, smooth=80, caps=(0,) if len(rows) == openfrom + 1 and not flip else ())

    h = seg // 2
    parts = [half_skin(out[: openfrom + 1], False, slice(0, seg + 1)), half_skin(inn[: openfrom + 1], True, slice(0, seg + 1))]
    for cols in (slice(0, h + 1), slice(h, seg + 1)):
        parts += [half_skin(out[openfrom:], False, cols), half_skin(inn[openfrom:], True, cols)]
    # back of the heel
    a = out[-1]
    parts.append(skin("heel", [[a[i] for i in range(h + 1)], [a[seg - i] for i in range(h + 1)]], [m], uv=uv, flip=True, smooth=80))
    parts.append(skin("heelin", [[inn[-1][i] for i in range(h + 1)], [inn[-1][seg - i] for i in range(h + 1)]], [m], uv=uv, smooth=80))
    # cream binding round the opening
    pts_l = [frame @ Vector((-math.cos(math.pi / 2 * reach(ts[j])) * (half(ts[j]) - 0.005) * (1 + 0.10 * math.sin(math.pi / 2 * reach(ts[j]))), (ts[j] - 0.5) * L, 0.016 + math.sin(math.pi / 2 * reach(ts[j])) ** 0.8 * (high(ts[j]) - 0.003))) for j in range(openfrom, len(ts))]
    pts_r = [frame @ Vector((math.cos(math.pi / 2 * reach(ts[j])) * (half(ts[j]) - 0.005) * (1 + 0.10 * math.sin(math.pi / 2 * reach(ts[j]))), (ts[j] - 0.5) * L, 0.016 + math.sin(math.pi / 2 * reach(ts[j])) ** 0.8 * (high(ts[j]) - 0.003))) for j in range(openfrom + 1, len(ts))]
    parts.append(tube("binding", pts_l + pts_r[::-1], 0.0085, trim, seg=5, closed=True, uv=0.3))
    # sole
    ol = [(-half(t) - 0.006, (t - 0.5) * L) for t in ts] + [(half(t) + 0.006, (t - 0.5) * L) for t in ts[::-1]]
    ol[0] = (ol[0][0] * 0.8, ol[0][1] - 0.006)
    ol[-1] = (ol[-1][0] * 0.8, ol[-1][1] - 0.006)
    ol.append((0, ol[0][1] - 0.003))
    rows = [[frame @ Vector((x * k, y * k, z)) for x, y in ol] for k, z in ((0.97, -0.010), (1.0, -0.004), (1.0, 0.014), (0.96, 0.019))]
    parts.append(skin("sole", rows, [trim], uv=lambda i, j: (i * 0.03, j * 0.02), closed=True, flip=False, smooth=50, caps=(-1,)))
    return parts


def window_seat():
    parts = matchbox()
    base = 0.415
    hx, hy = 1.29, 0.325
    knots = [(x, y) for x in (-0.92, -0.46, 0.0, 0.46, 0.92) for y in (0.0,)]
    f = Matrix.Translation((-0.04, 2.815, base + 0.092))
    c, seam, at = pad("cushion", hx, hy, 0.112, 0.090, M("gingham"), 46, 13, f, uv=0.72, square=(16, 5), dimples=knots, depth=0.062, dr=0.085, seed=3)
    parts += c + [tube("piping", seam, 0.0145, M("cloth"), seg=5, closed=True, uv=0.5)]
    parts += [button("button", at(x, y) + Vector((0, 0, 0.004)), 0.036, M("cloth"), seg=14) for x, y in knots]
    # knitted cushion at the west end, leaning against the sill
    f = Matrix.Translation((-1.07, 2.945, 0.708)) @ Matrix.Rotation(math.radians(14), 4, "Z") @ Matrix.Rotation(math.radians(38), 4, "X")
    c, seam, at = pad("small", 0.175, 0.165, 0.062, 0.058, M("green"), 12, 12, f, uv=0.6, square=(4, 4), dimples=[(0, 0)], depth=0.030, dr=0.05, wrinkle=0.014, seed=11)
    parts += c + [tube("piping", seam, 0.010, M("cream"), seg=5, closed=True, uv=0.4), button("button", at(0, 0), 0.024, M("felt"), normal=f.to_3x3() @ Vector((0, 0, 1)))]
    # tomato pincushion at the east end
    tx, ty, tz = 1.05, 2.915, 0.598
    lobes = lambda t, r, z: r * (1 - 0.085 * abs(math.cos(t * 4)) ** 14 * step(r, 0.01, 0.10))
    parts.append(lathe("tomato", [(0.0, 0.0), (0.085, 0.004), (0.122, 0.022), (0.146, 0.049), (0.159, 0.083), (0.157, 0.116), (0.139, 0.148), (0.103, 0.174), (0.055, 0.182), (0.0, 0.168)], M("felt"), seg=40, loc=(tx, ty, tz), uv=(3, 0.36), wobble=lobes, smooth=80))
    for k in range(8):
        a = k * math.pi / 4
        prof = [(0.03, 0.177), (0.055, 0.183), (0.108, 0.170), (0.146, 0.133), (0.152, 0.085), (0.128, 0.037)]
        parts.append(tube("thread", [(tx + math.cos(a) * r * 0.955, ty + math.sin(a) * r * 0.955, tz + z) for r, z in prof], 0.0042, M("green"), seg=4, smooth_steps=2))
    leaf = [(0, 0.012), (0.03, 0.022), (0.06, 0.018), (0.092, 0.0)]
    for k in range(5):
        a = k * 2 * math.pi / 5 + 0.3
        d, s = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        rows = [[Vector((tx, ty, tz + 0.176 + z)) + d * r + s * w * q for q in (-1, 0, 1)] for (r, z), w in zip(leaf, (0.012, 0.021, 0.016, 0.001))]
        parts.append(skin("leaf", rows, [M("green")], uv=lambda i, j: (i * 0.03, j * 0.03), flip=True))
    for (dx, dy, dz), (hx_, hy_, hz), col_ in (((0.05, -0.06, 0.16), (0.15, -0.17, 0.31), "blue"), ((-0.05, -0.05, 0.165), (-0.13, -0.10, 0.35), "pearl"), ((0.02, 0.05, 0.17), (0.02, 0.06, 0.37), "gold")):
        parts += pin("pin", (tx + dx, ty + dy, tz + dz), (tx + hx_, ty + hy_, tz + hz), 0.026, col_)
    # three slippers: a pair, and one that nobody has come back for
    for x, y, t, m in ((-1.258, 2.320, 2, "felt"), (-1.043, 2.315, -3, "felt"), (-0.83, 2.330, 9, "green")):
        parts += slipper((x, y, 0), t, M(m), M("linen"))
    static(join("S_window_seat", parts), hit="seat")


# ---------------------------------------------------------------- the curtains

ROD_Y, ROD_Z = 3.115, 2.985
TIE = 1.36


def curtain(s, seed):
    """s = -1 for the west curtain, 1 for the east one."""
    top, bottom = 2.885, 0.17
    N = 4.55
    inner = lambda z: curve(z, (0.0, 1.475), (0.55, 1.490), (0.80, 1.500), (1.18, 1.53), (TIE, 1.560), (1.47, 1.515), (1.68, 1.425), (1.95, 1.375), (2.4, 1.362), (2.9, 1.375))
    outer = lambda z: curve(z, (0.0, 1.870), (0.7, 1.850), (1.18, 1.795), (TIE, 1.765), (1.50, 1.782), (1.85, 1.800), (2.3, 1.832), (2.9, 1.835))
    deep = lambda z: curve(z, (0.0, 0.082), (0.7, 0.074), (1.16, 0.042), (TIE, 0.024), (1.54, 0.050), (1.9, 0.070), (2.5, 0.066), (2.8, 0.048), (2.9, 0.040))
    us = [0, 0.012, 0.024, 0.034, 0.046, 0.054]
    m = 52
    us += [lerp(0.054, 1, i / m) for i in range(1, m + 1)]
    zs = [top, top - 0.04]
    z = top - 0.04
    while z > bottom + 0.12:
        dz = lerp(0.045, 0.105, step(abs(z - TIE), 0.05, 0.40))
        z -= dz
        zs.append(max(z, bottom + 0.1))
    zs = [q for q in zs if q > bottom + 0.105] + [bottom + 0.09, bottom + 0.075, bottom + 0.055, bottom + 0.045, bottom]

    # how far back the cloth may go: the wall, the planks below the sill, the end of the sill
    wall = lambda x, z: 3.172 if z > 0.85 else lerp(3.092, 3.148, step(x, 1.485, 1.55))

    def at(u, z):
        low = 1 - step(z, 1.2, 1.55)  # below the ribbon the cloth falls open in its own way
        w = 0.085 * n3(u * 1.7, 5 + low * 9, seed) + 0.050 * n3(u * 2.2, z * 0.55, seed + 7)
        ph = 2 * math.pi * N * (u + w * math.sin(math.pi * u)) + 0.5
        big = 0.62 + 0.62 * (0.5 + 0.8 * n3(u * 3.1, z * 0.42 + low * 4, seed + 3))
        a = deep(z) * min(max(big, 0.45), 1.18)
        width = outer(z) - inner(z)
        x = lerp(inner(z), outer(z), u) + math.sin(2 * ph) * width / N * 0.125 * min(1, a / 0.05) * math.sin(math.pi * min(max(u, 0.02), 0.98)) ** 0.3
        round_ = math.sqrt(max(0, 1 - (2 * u - 1) ** 2))
        bunch = math.exp(-(((z - TIE) / 0.17) ** 2))
        y = 3.080 - bunch * 0.060 * (round_ - 0.45) + math.cos(ph) * a - 0.12 * a * math.cos(3 * ph)
        blouse = 0.045 * math.exp(-(((z - 1.60) / 0.15) ** 2)) * round_
        crease = 0.010 * n3(u * 9 + z * 2.2, z * 1.6, seed + 11) * step(a, 0.02, 0.05)
        return Vector((s * x, min(y - blouse + crease, wall(x, z)), z))

    rows = [[at(u, z) for u in us] for z in zs]
    n, k = len(us), len(zs)
    wide = 1.45  # the cloth is this wide when it is laid flat
    red, cream = 0, 1
    pick = lambda i, j: cream if (i in (2, 4) and j < k - 3) or j in (k - 4, k - 2) and i > 1 else red
    parts = [skin("curtain", rows, [M("cloth"), M("linen")], uv=lambda i, j: (us[i] * wide / 0.8, zs[j] / 0.8), flip=s > 0, pick=pick, smooth=80)]
    # lace down the leading edge and along the hem, sewn on under the cloth
    e = []
    for z in zs:
        p, q = at(0, z), at(0.03, z)
        out = Vector((p.x - q.x, p.y - q.y, 0))
        out = (out.normalized() * 0.35 + Vector((-s, -0.1, 0))).normalized()
        wav = 0.016 * math.sin(z * 21 + seed) + 0.01 * math.sin(z * 9)
        if z < 0.85:
            p = Vector((p.x, min(p.y, 3.080), p.z))
        e.append([p - out * 0.012 + Vector((0, 0.004, 0)), p + out * 0.045 + Vector((0, wav * 0.6, 0)), p + out * 0.10 + Vector((0, wav, 0))])
    parts.append(skin("lace", e, [M("lace")], uv=lambda i, j: (zs[j] / 0.22, 1 - i / 2), flip=s < 0, smooth=80))
    hem = [[Vector(at(u, bottom)) + Vector((0, 0.004, dz)) for u in us] for dz in (0.012, -0.045, -0.105)]
    parts.append(skin("hemlace", hem, [M("lace")], uv=lambda i, j: (us[i] * wide / 0.22, 1 - j / 2), flip=s > 0, smooth=80))
    # rings: round the needle and through the top of every fold
    for q in range(7):
        u = (q + 0.42) / 7
        u = min(max(u, 0.015), 0.985)
        p = at(u, top - 0.012)
        c = Vector((p.x, (p.y + ROD_Y) / 2, (p.z + ROD_Z + 0.045) / 2))
        rz = (ROD_Z + 0.045 - p.z) / 2 + 0.006
        tilt = 0.18 * math.sin(q * 2.3 + seed)
        parts.append(tube("ring", [c + Vector((math.sin(t) * tilt * 0.05 + 0.004 * math.cos(t), math.cos(t) * 0.056, math.sin(t) * rz)) for t in [2 * math.pi * k_ / 14 for k_ in range(14)]], 0.0085, M("brass"), seg=5, closed=True))
    # the ribbon: round the bundle, off to a tack in the wall, and a bow in front
    rib = M("ribbon")
    cx, cy = s * 1.662, 3.070
    loop = []
    for k_ in range(27):
        t = 2 * math.pi * k_ / 26 + math.pi / 2
        loop.append((cx + math.cos(t) * 0.128, cy + math.sin(t) * 0.090, TIE + s * 0.028 * math.cos(t) + 0.006 * math.sin(3 * t)))
    parts.append(strip("tie", loop, 0.036, (0, 0, 1), rib, thick=0.007, uv=0.5))
    k0 = Vector((cx - s * 0.02, cy - 0.100, TIE - 0.004))
    for d in (-1, 1):
        path = [(0, 0, 0), (0.028, -0.022, 0.014), (0.068, -0.056, 0.024), (0.112, -0.064, 0.018), (0.146, -0.044, 0.004), (0.152, -0.012, -0.010), (0.126, 0.008, -0.018), (0.07, 0.006, -0.010), (0, 0.004, 0)]
        pts = [k0 + Vector((d * x, y, z + 0.02 - abs(x) * (0.26 if d > 0 else 0.42))) for x, y, z in path]
        parts.append(strip("loop", smooth_path(pts, 3), lambda t: 0.013 + 0.036 * math.sin(math.pi * t) ** 1.1, (0.30 * d, -0.1, 1), rib, thick=0.006, uv=0.35))
        lean = 0.06 if d < 0 else 0.10
        tail = [k0 + Vector((d * (0.005 + lean * t ** 0.8 + 0.012 * math.sin(t * 7)), -0.012 - 0.022 * math.sin(t * 5 + d) * t, -0.30 * t * (1.0 if d > 0 else 0.82))) for t in [q / 36 for q in range(37)]]
        parts.append(strip("tail", tail, lambda t: 0.017 + 0.019 * step(t, 0, 0.3), lambda i: (1, 0.35 * math.sin(i * 0.2 + d), 0.10 * d), rib, thick=0.006, uv=0.35))
    parts.append(ball("knot", 0.030, rib, loc=k0 + Vector((0, -0.010, 0.004)), seg=12, rings=8, scale=(0.95, 0.75, 1.0)))
    return parts


def smooth_path(pts, steps):
    out, n = [], len(pts)
    for i in range(n - 1):
        p0, p1, p2, p3 = (Vector(pts[min(max(i + k, 0), n - 1)]) for k in (-1, 0, 1, 2))
        for q in range(steps):
            t = q / steps
            out.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return out + [Vector(pts[-1])]


def safety_pin(x, s):
    """Hangs from a nail; the needle rests in its coil."""
    m = M("steel")
    turn = Matrix.Translation((x, ROD_Y, ROD_Z)) @ Matrix.Rotation(math.radians(52 * s), 4, "Z")
    at = lambda a, b, c=0.0: turn @ Vector((c, a, b))  # plane of the pin: a sideways, b up
    r = 0.056
    wire = [at(0.052, 0.30), at(0.050, 0.20), at(0.050, 0.10)]
    wire += [at(math.cos(t) * r, math.sin(t) * r, -0.010 + 0.022 * k / 18) for k, t in ((k, math.radians(20 - 400 * k / 18)) for k in range(19))]
    wire += [at(-0.050, 0.10, 0.012), at(-0.046, 0.20, 0.006), at(-0.036, 0.315, 0.0)]
    parts = [tube("safety", smooth_path(wire, 2), 0.0105, m, seg=6)]
    head = [at(0.066, 0.285), at(0.060, 0.325), at(0.025, 0.350), at(-0.025, 0.350), at(-0.060, 0.325), at(-0.062, 0.300)]
    parts.append(strip("clasp", smooth_path(head, 3), 0.024, turn.to_3x3() @ Vector((1, 0, 0)), m, thick=0.012))
    parts.append(tube("nail", [(x, 3.2, ROD_Z + 0.335), (x, ROD_Y - 0.055, ROD_Z + 0.345)], 0.011, M("brass"), seg=8))
    parts.append(lathe("nailhead", [(0.0, -0.008), (0.024, -0.006), (0.026, 0.0), (0.018, 0.010), (0, 0.014)], M("brass"), seg=14, loc=(x, ROD_Y - 0.055, ROD_Z + 0.345), rot=(math.radians(90), 0, 0)))
    return parts


def curtains():
    parts = curtain(-1, 2) + curtain(1, 21)
    b = M("brass")
    rod = lathe("needle", [(0.0, -1.95), (0.006, -1.945), (0.014, -1.90), (0.030, -1.78), (0.036, -1.66), (0.036, 1.87), (0.05, 1.878), (0.05, 1.892), (0.036, 1.90)], b, seg=14, uv=(0.3, 1.6))
    rod.rotation_euler = (0, math.radians(-90), 0)
    rod.location = (0, ROD_Y, ROD_Z)
    parts.append(rod)
    parts.append(ball("knob", 0.068, b, loc=(-1.925, ROD_Y, ROD_Z), seg=18, rings=12, uv=(0.5, 0.5)))
    parts += safety_pin(-1.245, -1) + safety_pin(1.245, 1)
    static(join("S_curtains", parts))


# ---------------------------------------------------------------- the rug


def rug():
    """Seventeen crocheted rounds. The same wobble as in tools/textures/make_bed.py."""
    cx, cy, w, n = 0.0, -0.4, 0.1, 17
    wob = lambda t, r: (0.011 * math.sin(3 * t + 0.6) + 0.008 * math.sin(7 * t + 2.1) + 0.006 * math.sin(13 * t + 4.0)) * (r / 1.7) ** 1.5
    seg = 96
    prof = []
    for k in range(1, n):
        prof += [((k - 0.5) * w, 0.049), (k * w, 0.036)] if k > 1 else [(w, 0.037)]
    prof += [((n - 0.5) * w, 0.050), (n * w - 0.018, 0.043), (n * w - 0.002, 0.024), (n * w - 0.010, -0.012)]
    rows = []
    for r, z in prof:
        row = []
        for i in range(seg):
            t = 2 * math.pi * i / seg
            rr = r + wob(t, r)
            lift = 0.014 * (r / 1.7) ** 5 * (0.5 + 0.5 * math.sin(5 * t + 1)) if z > 0 else 0
            row.append((cx + math.cos(t) * rr, cy + math.sin(t) * rr, z + lift + 0.004 * n3(math.cos(t) * r * 1.5, math.sin(t) * r * 1.5)))
        rows.append(row)
    uv = lambda i, j: tuple(0.5 + q / (2 * 1.76) for q in (rows[j][i % seg][0] - cx, rows[j][i % seg][1] - cy))
    o = skin("rug", rows, [M("rug")], uv=uv, closed=True, flip=True, smooth=80, caps=(0,))
    static(join("S_rug", [o]))


# ---------------------------------------------------------------- the stamps


def stamp(name, cx, cz, w, h, tilt, head, seed):
    """A postage stamp: perforated paper, curling away from the wall, held by a pin."""
    px, py, pw, ph = PRINT[name]
    r, gap = 0.0125, 0.0385
    pts = []
    for (ax, az, bx, bz) in ((-w / 2, -h / 2, w / 2, -h / 2), (w / 2, -h / 2, w / 2, h / 2), (w / 2, h / 2, -w / 2, h / 2), (-w / 2, h / 2, -w / 2, -h / 2)):
        l = math.dist((ax, az), (bx, bz))
        dx, dz = (bx - ax) / l, (bz - az) / l
        n = round(l / gap)
        pts.append((ax, az))
        for k in range(n):
            m = (k + 0.5) * l / n
            for a in (180, 150, 120, 90, 60, 30, 0):
                c, s = math.cos(math.radians(a)) * r, math.sin(math.radians(a)) * r
                pts.append((ax + dx * (m + c) - dz * s, az + dz * (m + c) + dx * s))
    count = len(pts)
    inner = [((i / 6 - 0.5) * (w - 0.10), (j / 7 - 0.5) * (h - 0.10)) for i in range(7) for j in range(8)]
    vs, _, faces, *_ = delaunay_2d_cdt([Vector(p) for p in pts + inner], [(i, (i + 1) % count) for i in range(count)], [], 1, 1e-5)
    rot = math.radians(tilt)

    def world(x, z):
        u, v = x / w + 0.5, min(z / h + 0.5, 1.0)
        away = 0.010 + 0.050 * (1 - v) ** 2.2 + 0.034 * abs(2 * u - 1) ** 2.5 * (0.4 + 0.6 * (1 - v)) + 0.014 * n3(u * 2, v * 2, seed)
        return (cx + x * math.cos(rot) - z * math.sin(rot), 3.194 - max(away, 0.006), cz + x * math.sin(rot) + z * math.cos(rot))

    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    front = [bm.verts.new(world(*p)) for p in vs]
    for f in faces:
        a, b, c = f
        if (vs[b] - vs[a]).cross(vs[c] - vs[a]) < 0:
            f = f[::-1]
        face = bm.faces.new([front[i] for i in f])
        for loop, i in zip(face.loops, f):
            loop[lay].uv = pr(name, vs[i].x / w + 0.5, vs[i].y / h + 0.5)
    # No side walls: a stamp is 0.1 mm thick, and 270 notches would only waste lightmap.
    for v in [v for v in bm.verts if not v.link_faces]:
        bm.verts.remove(v)
    parts = [from_bm("stamp", bm, M("print"), smooth=60)]
    tip = Vector(world(0, h / 2 - 0.045))
    parts += pin("pin", (tip.x + 0.004, 3.2, tip.z - 0.004), (tip.x - 0.012, tip.y - 0.075, tip.z + 0.022), 0.027, head)
    return parts


def pictures():
    k = 1 / 1080  # stamps are printed at 1080 pixels per unit
    size = lambda n: (PRINT[n][2] * k, PRINT[n][3] * k)
    parts = []
    for i, (n, x, z, tilt, head) in enumerate((("hotel", -3.43, 2.44, 1.6, "red"), ("mouse", -2.80, 2.46, -1.8, "pearl"), ("aurora", -3.62, 1.87, -2.0, "pearl"), ("cat", -3.09, 1.875, 1.2, "gold"), ("deer", -2.58, 1.86, 2.4, "red"))):
        parts += stamp(n, x, z, *size(n), tilt, head, i * 5)
    static(join("S_pictures", parts), hit="stamps")


def build():
    random.seed(51)
    bed()
    window_seat()
    curtains()
    rug()
    pictures()
