"""Buttoned leather wing chair, long sat in, with an ochre blanket over one arm."""
import math
import random

import bmesh
from mathutils import Vector, noise

import lib
from lib import box, lathe, loft, tube

ARM_IN, ARM_OUT = 0.266, 0.374            # inner and outer face of the arm walls
ROLL = Vector((0.349, 0.556))             # centre of the rolled arm (x, z)
ROLL_R = 0.076
BASE = 0.135                              # underside of the upholstery
ARM_FRONT = -0.405
SEAT_TOP = 0.445
LEATHER_TILE = 0.24                       # a little finer than the palette, the chair is seen close up


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def wobble(x, y, z, size, seed=0.0):
    """Soft noise, about -0.5 .. 0.5, with features of `size` metres."""
    return noise.noise(Vector((x / size + seed, y / size - seed, z / size + 2 * seed)))


def leather_tone(t):
    """0 = grime in a fold, 0.5 = the hide, 1 = rubbed pale."""
    dark, hide, worn = (0.26, 0.19, 0.17), (0.60, 0.48, 0.43), (0.98, 0.88, 0.78)
    a, b, k = (dark, hide, t * 2) if t < 0.5 else (hide, worn, t * 2 - 1)
    k = min(1.0, max(0.0, k))
    return [x + (y - x) * k for x, y in zip(a, b)]


def sheet(name, rows, mat="leather", tone=None, closed=False, cap_first=False, cap_last=False, diagonal=None, out=None, sharp=60, tile=LEATHER_TILE, ladder=0):
    """Mesh a grid of points. UVs follow the cloth (arc length), so the grain never swims.
    tone[i][j] colours the leather; diagonal(i, j) picks the split of each quad; out(point) gives a point's outside direction.
    ladder: bridge the caps with rungs between the two halves of the loop (points 0..ladder), for panels that are not quite flat."""
    n, m = len(rows), len(rows[0])
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    verts = [[bm.verts.new(p) for p in r] for r in rows]
    mid = rows[n // 2]
    across = [0.0]
    for j in range(m):
        across.append(across[-1] + (Vector(mid[(j + 1) % m]) - Vector(mid[j])).length)
    along = [0.0]
    for i in range(n - 1):
        along.append(along[-1] + sum((Vector(rows[i + 1][j]) - Vector(rows[i][j])).length for j in range(0, m, max(1, m // 6))) / len(range(0, m, max(1, m // 6))))
    off = random.Random(name).random()

    def face(ids):
        vs = [verts[i][j % m] for i, j in ids]
        if len(set(vs)) < 3:
            return
        f = bm.faces.new(vs)
        for loop, (i, j) in zip(f.loops, ids):
            loop[uv].uv = (across[j] / tile + off, along[i] / tile)

    for i in range(n - 1):
        for j in range(m if closed else m - 1):
            a, b, c, d = (i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)
            if diagonal is None:
                face([a, b, c, d])
            elif diagonal(i, j):
                face([a, b, c]); face([a, c, d])
            else:
                face([a, b, d]); face([b, c, d])
    for cap, r, i in ((cap_first, verts[0][::-1], 0), (cap_last, verts[-1], n - 1)):
        if not cap:
            continue
        polygons = [r]
        if ladder:
            ring = verts[i]
            polygons, a, b = [ring[ladder:] + ring[:1]], 0, ladder
            while b - a > 3:
                polygons.append([ring[a], ring[a + 1], ring[b - 1], ring[b]])
                a, b = a + 1, b - 1
            polygons.append(ring[a:b + 1])
            if cap_first and i == 0:
                polygons = [q[::-1] for q in polygons]
        for q in polygons:
            f = bm.faces.new(q)
            for loop in f.loops:
                p = loop.vert.co
                loop[uv].uv = (((p.x + p.y) / tile + off), p.z / tile)
    me = lib.bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = lib.new_object(name, me, mat, leather_tone(0.5) if mat == "leather" else (1, 1, 1))
    lib.shade(ob, sharp)
    if out:
        score = sum(p.normal.dot(out(p.center)) * p.area for p in me.polygons)
        if score < 0:
            me.flip_normals()
    if tone:
        layer = me.color_attributes["Col"]
        flat = [leather_tone(t) + [1.0] for r in tone for t in r]
        for li, loop in enumerate(me.loops):
            layer.data[li].color = flat[loop.vertex_index]
    return ob


def resample(points, step, closed=False):
    """Evenly spaced points along a polyline, with a spacing close to `step`."""
    pts = [Vector(p) for p in points] + ([Vector(points[0])] if closed else [])
    lengths = [0.0]
    for a, b in zip(pts, pts[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    count = max(2, round(lengths[-1] / step))
    out, k = [], 0
    for i in range(count + (0 if closed else 1)):
        s = lengths[-1] * i / count
        while k < len(pts) - 2 and lengths[k + 1] < s:
            k += 1
        t = (s - lengths[k]) / max(1e-9, lengths[k + 1] - lengths[k])
        out.append(pts[k].lerp(pts[k + 1], min(1.0, t)))
    return out


def curve(points, steps, closed=False):
    """Catmull-Rom through 2D or 3D points."""
    p = [Vector(q) for q in points]
    n = len(p)
    out = []
    for i in range(n if closed else n - 1):
        p0 = p[(i - 1) % n] if closed or i else p[0] * 2 - p[1]
        p1, p2 = p[i], p[(i + 1) % n]
        p3 = p[(i + 2) % n] if closed or i + 2 < n else p[-1] * 2 - p[-2]
        for s in range(steps):
            t = s / steps
            out.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return out if closed else out + [p[-1]]


def inset(outline, d):
    """Offset a closed 2D outline inwards by d."""
    n = len(outline)
    area = sum(outline[i].x * outline[(i + 1) % n].y - outline[(i + 1) % n].x * outline[i].y for i in range(n))
    s = 1 if area > 0 else -1
    out = []
    for i in range(n):
        a, b = (outline[i] - outline[i - 1]).normalized(), (outline[(i + 1) % n] - outline[i]).normalized()
        t = (a + b).normalized()
        out.append(outline[i] + Vector((-t.y, t.x)) * d * s / max(0.6, t.dot(a)))
    return out


class Nails:
    """Domed brass upholstery nails, collected into one mesh."""

    def __init__(self):
        self.bm = bmesh.new()

    def add(self, p, normal, r=0.0052):
        p, n = Vector(p), Vector(normal).normalized()
        a = n.orthogonal().normalized()
        b = n.cross(a)
        rings = []
        for rr, h in ((1.0, 0.0), (0.72, 0.55)):
            rings.append([self.bm.verts.new(p + (a * math.cos(math.tau * k / 7) + b * math.sin(math.tau * k / 7)) * r * rr + n * (r * h - 0.0004)) for k in range(7)])
        top = self.bm.verts.new(p + n * (r * 0.78))
        for k in range(7):
            q = (k + 1) % 7
            self.bm.faces.new((rings[0][k], rings[0][q], rings[1][q], rings[1][k]))
            self.bm.faces.new((rings[1][k], rings[1][q], top))

    def row(self, points, normal, step=0.021, closed=False):
        for p in resample(points, step, closed):
            self.add(p, normal)

    def finish(self):
        me = lib.bpy.data.meshes.new("ch_nails")
        self.bm.to_mesh(me)
        self.bm.free()
        ob = lib.new_object("ch_nails", me, "brass", (0.86, 0.78, 0.66))
        lib.shade(ob, 180)
        return lib.uv_box(ob)


# ---------------------------------------------------------------- back

DX, DV = 0.068, 0.098                     # half a button spacing across, one row up
CELL = 7                                  # grid steps per half spacing: puts buttons on vertices and pleats on edges
PUFF = 0.036
COLS = 32


def back(add, nails):
    front = [(0.128, 0.330), (0.163, 0.440), (0.216, 0.640), (0.268, 0.820)]
    path = curve([Vector(p) for p in front] + [Vector((0.296, 0.905)), Vector((0.330, 0.962)), Vector((0.378, 0.974)), Vector((0.418, 0.945)), Vector((0.424, 0.880))], 8)
    length = [0.0]
    for a, b in zip(path, path[1:]):
        length.append(length[-1] + (b - a).length)

    def at(v):
        i = max(0, min(len(path) - 2, next((k for k, s in enumerate(length) if s > v), len(length)) - 1))
        p = path[i].lerp(path[i + 1], (v - length[i]) / (length[i + 1] - length[i]))
        lo, hi = path[max(0, i - 2)], path[min(len(path) - 1, i + 3)]
        t = (hi - lo).normalized()
        return p, Vector((-t.y, t.x))                         # position and outside normal, both (y, z)

    first = next(length[i] for i, p in enumerate(path) if p.y > 0.480)
    v_lo, v_hi = first, first + 4 * DV
    x_hi = 3 * DX

    def tuft(x, v):
        cx, cv = min(x_hi, max(-x_hi, x)), min(v_hi, max(v_lo, v))
        p, q = (cx / DX + 3) / 2, (cv - v_lo) / DV / 2
        sa, sb = abs(math.sin(math.pi * (p + q))), abs(math.sin(math.pi * (p - q)))
        h = 0.50 * (1 - (1 - sa) * (1 - sb)) ** 0.62 + 0.50 * (sa * sb) ** 0.55
        i, j = round(p + q), round(p - q)                     # nearest button, in lattice units
        near = math.hypot(cx - ((i + j) - 3) * DX, cv - v_lo - (i - j) * DV)
        h *= 0.35 + 0.65 * smooth(0.006, 0.034, near)
        far = max(smooth(0.035, 0.150, v - v_hi), smooth(0.02, 0.12, v_lo - v), smooth(0.02, 0.10, abs(x) - x_hi))
        return h + (0.80 - h) * far

    def surface(x, v):
        p, n = at(v)
        h = PUFF * tuft(x, v) + 0.006 * wobble(x, v, 0, 0.11, 3.1) * smooth(0, 0.5, tuft(x, v))
        h *= 1 - 1.25 * smooth(length[-1] - 0.095, length[-1] - 0.01, v)      # tucks in behind the outside back
        crest = 0.014 * math.cos(math.pi * x / 0.62) * smooth(0.78, 0.98, p.y)
        y = p.x + n.x * h - 0.26 * x * x * (1 - smooth(0.85, 0.97, p.y))
        # The crest rolls down into the wings at both ends.
        tuck = 0.055 * smooth(0.235, 0.315, abs(x)) ** 1.5 * smooth(0.84, 0.93, p.y)
        return Vector((x, y - n.x * tuck, p.y + n.y * (h - tuck) + crest))

    du, dv = DX / CELL, DV / CELL
    cols = [i * du for i in range(-COLS, COLS + 1)]
    rows_v = [v_lo + k * dv for k in range(-7, 4 * CELL + 1)]
    v = rows_v[-1]
    while v < length[-1] - 0.02:
        v += 0.0185
        rows_v.append(min(v, length[-1]))
    rows = [[surface(x, v) for x in cols] for v in rows_v]
    tone = [[0.08 + 0.52 * tuft(x, v) ** 0.8 + 0.22 * smooth(0.62, 0.85, tuft(x, v)) * smooth(0.55, 0.0, abs(x) / 0.4) + 0.12 * wobble(x, v, 0, 0.09) for x in cols] for v in rows_v]

    def diagonal(i, j):
        # Split each quad along the pleat that runs through it.
        a, b = (j - COLS + 3 * CELL) // CELL, (i - 7) // CELL
        return (a + b) % 2 == 0
    add(sheet("ch_back", rows, tone=tone, diagonal=diagonal, out=lambda p: Vector((0, -1, 0.4)) if p.y < 0.33 else Vector((0, 0.5, 1)), sharp=70))

    for r in range(5):
        for k in range(4 if r % 2 == 0 else 3):
            x, v = (-3 + 2 * k + (r % 2)) * DX, v_lo + r * DV
            p, n = at(v)
            c = surface(x, v) + Vector((0, n.x, n.y)) * 0.0022
            q = Vector((0, n.x, n.y)).to_track_quat("Z", "Y").to_euler()
            b = lathe("ch_button", [(0.0120, -0.0035), (0.0140, -0.0010), (0.0138, 0.0018), (0.0108, 0.0046), (0.0056, 0.0062), (0, 0.0066)], 9, c, q, "leather", leather_tone(0.42), 180)
            add(b)

    # Outside back: one plain hide, piped and nailed.
    top, bottom = Vector((0.4375, 0.918)), Vector((0.352, BASE))
    rows = []
    for i in range(7):
        t = i / 6
        c = top.lerp(bottom, t)
        half = 0.300 - 0.010 * t
        rows.append([(x * half, c.x + 0.010 * (1 - x ** 4) * math.sin(math.pi * t) - 0.012 * x ** 6 + 0.004 * wobble(x, t, 0, 0.4), c.y + (0.016 * (1 - x * x) if i == 0 else 0)) for x in [k / 6 - 1 for k in range(13)]])
    add(sheet("ch_back_outside", rows, tone=[[0.42 + 0.2 * wobble(p[0], p[2], 0, 0.2) for p in r] for r in rows], out=lambda p: Vector((0, 1, 0))))
    welt = [(x * 0.299, top.x + 0.001 - 0.012 * x ** 6, top.y + 0.016 * (1 - x * x)) for x in [k / 8 - 1 for k in range(17)]]
    add(tube("ch_piping", welt, 0.0042, "leather", leather_tone(0.6), sides=5, steps=1))
    nails.row([(x, y + 0.0002, z - 0.017) for x, y, z in welt[1:-1]], (0, 1, 0.1), 0.026)
    for s in (-1, 1):
        nails.row([Vector((s * (0.272 - 0.010 * t), top.lerp(bottom, t).x + 0.002, top.lerp(bottom, t).y - 0.012)) for t in (0.035, 0.5, 0.97)], (0, 1, -0.1), 0.026)


# ---------------------------------------------------------------- arms, wings, seat

def arm_section(r=ROLL_R):
    """Wall and roll from the seat over the top down to the outside bottom rail, as (x, z)."""
    pts = [(ARM_IN, 0.268), (ARM_IN, 0.380), (ARM_IN + 0.001, 0.460), (ARM_IN + 0.004, 0.515)]
    for i in range(17):
        a = math.radians(172 - 232 * i / 16)
        pts.append((ROLL.x + r * math.cos(a), ROLL.y + r * math.sin(a)))
    pts += [(ARM_OUT + 0.0035, 0.478), (ARM_OUT, 0.462), (ARM_OUT + 0.001, 0.400), (ARM_OUT + 0.003, 0.300), (ARM_OUT + 0.001, 0.200), (ARM_OUT, BASE)]
    return [Vector(p) for p in pts]


def arm(add, nails, s):
    ys = [ARM_FRONT, ARM_FRONT + 0.002, ARM_FRONT + 0.007, ARM_FRONT + 0.016, -0.372, -0.352, -0.328, -0.300, -0.268, -0.230, -0.190, -0.145, -0.095, -0.045, 0.000, 0.040, 0.075, 0.110, 0.150, 0.195]
    tuck = [0.012, 0.0055, 0.0015] + [0] * 20                  # the edge rolls under to the piped facing
    rows, tone = [], []
    for y, t in zip(ys, tuck):
        sec = arm_section(ROLL_R - 0.010 * smooth(-0.35, 0.15, y))
        if t:
            shape = inset(sec + [Vector((ARM_IN, BASE))], t)
            sec = shape[:-1]
        row, shades = [], []
        for j, p in enumerate(sec):
            d = Vector((p.x - ROLL.x, p.y - ROLL.y))
            on_roll = 4 <= j <= 20
            a = math.atan2(d.y, d.x)
            # Gathers where the hide is pulled round the front of the roll, and slack along the top.
            gather = 0.0030 * math.cos(13 * a) * smooth(-0.300, -0.392, y) * smooth(-0.408, -0.398, y) if on_roll else 0
            slack = 0.007 * wobble(p.x * s, y, p.y, 0.10, 1.7) + (0.0035 * math.sin(y * 62 + 2 * a + s) * smooth(-0.34, -0.2, y) * max(0, d.y) / ROLL_R if on_roll else 0)
            n = d.normalized() if on_roll else Vector((-1 if j < 4 else 1, 0))
            q = p + n * (gather + slack * smooth(-0.40, -0.36, y))
            if q.x > ARM_OUT + 0.002:                          # towards the back the roll dies into the side of the wing
                q.x += (ARM_OUT + 0.002 - q.x) * smooth(-0.03, 0.18, y)
            row.append((s * q.x, y, q.y))
            rub = smooth(0.45, 1.0, d.y / ROLL_R) if on_roll else 0
            crease = 0.30 if j in (20, 21, 22) else 0
            shades.append(0.50 + 0.42 * rub * (0.75 + wobble(p.x, y, 0, 0.07)) - crease + gather * 55 + 0.15 * wobble(p.x * s, y, p.y, 0.13, 5))
        rows.append(row)
        tone.append(shades)
    add(sheet("ch_arm", rows, tone=tone, out=lambda p: Vector((p.x - s * 0.32, 0, p.z - 0.45))))

    # Facing: the scroll-shaped front panel with piping and nails.
    outline = resample([Vector((ARM_IN, BASE))] + arm_section(), 0.0225, closed=True)
    rows = []
    for d, y in ((0.0085, 0.000), (0.0085, -0.004), (0.011, -0.008), (0.015, -0.0112), (0.0205, -0.0130)):
        rows.append([(s * p.x, ARM_FRONT + y, p.y) for p in inset(outline, d)])
    add(sheet("ch_facing", rows, closed=True, cap_last=True, out=lambda p: Vector((0, -1, 0)), sharp=50,
              tone=[[0.30 + 0.05 * i + 0.25 * smooth(0.5, 0.62, p[2]) for p in r] for i, r in enumerate(rows)]))
    add(tube("ch_piping", [(s * p.x, ARM_FRONT - 0.0015, p.y) for p in inset(outline, 0.0068)], 0.0040, "leather", leather_tone(0.62), sides=6, closed=True, steps=1))
    trim = inset(outline, 0.0185)
    nails.row([(s * p.x, ARM_FRONT - 0.0118, p.y) for p in trim if p.y > BASE + 0.016], (0, -1, 0), 0.0225)


def wing(add, nails, s):
    """Side of the back: one padded panel from the bottom rail up to the ear of the wing."""
    knots = [(0.352, BASE), (0.392, 0.520), (0.424, 0.850), (0.426, 0.935), (0.400, 0.982), (0.340, 0.997), (0.250, 0.993), (0.155, 0.978), (0.075, 0.942), (0.028, 0.885), (0.014, 0.815), (0.030, 0.740), (0.066, 0.670), (0.092, 0.600), (0.100, 0.500), (0.100, 0.300), (0.100, BASE)]
    smooth_part = curve(knots[1:-1], 6)
    outline = resample([Vector(knots[0])] + smooth_part + [Vector(knots[-1])], 0.036, closed=True)
    x_out, x_in = ARM_OUT + 0.009, 0.288
    corner = min(range(len(outline)), key=lambda i: (outline[i] - Vector((0.100, BASE))).length)

    def lean(x, y, z):
        """The ears open outwards a little; the hide is never quite flat."""
        ear = smooth(0.62, 0.90, z) * (0.34 - y)
        return Vector((s * (x + 0.10 * max(0, ear)), y, z))
    rows, tone = [], []
    for d, x in ((0.034, x_out + 0.0015), (0.020, x_out + 0.0005), (0.006, x_out - 0.002), (0.0, x_out - 0.010), (-0.003, (x_out + x_in) / 2), (0.0, x_in + 0.022), (0.006, x_in + 0.009), (0.018, x_in), (0.034, x_in - 0.005)):
        ring = inset(outline, d)
        rows.append([lean(x + 0.006 * wobble(p.x, p.y, x, 0.13, 2 + s), p.x, p.y) for p in ring])
        front = x_in - 0.02 < x < x_in + 0.03
        tone.append([0.50 + (0.34 * smooth(0.30, 0.10, p.x) * smooth(0.6, 0.8, p.y) if front else 0) - (0.22 if front and p.x > 0.24 else 0) + 0.15 * wobble(p.x, p.y, 0, 0.1, 4) for p in ring])
    add(sheet("ch_wing", rows, tone=tone, closed=True, cap_first=True, cap_last=True, sharp=55, ladder=corner, out=lambda p: Vector((p.x - s * 0.335, 0, 0))))
    edge = inset(outline, 0.0045)
    welt = [lean(x_out - 0.0005, p.x, p.y) for p in edge if p.y > BASE + 0.01]
    k = next(i for i in range(len(welt)) if (welt[i] - welt[i - 1]).length > 0.10)
    add(tube("ch_piping", welt[k:] + welt[:k], 0.0038, "leather", leather_tone(0.62), sides=5, steps=1))
    trim = [lean(x_out + 0.0012, p.x, p.y) for p in inset(outline, 0.017) if p.x < 0.30 and p.y > 0.655 or p.y > 0.93]
    nails.row(trim, (s, 0, 0), 0.0245)


def cushion(add):
    w, d, x0, y0 = 0.530, 0.590, 0.0, -0.126
    z_mid, half = 0.368, 0.066
    nx, ny, r = 34, 38, 0.055

    def plan(u, v):
        """Square grid to a rounded rectangle."""
        k = max(abs(u), abs(v), 1e-6)
        bx, by = u / k * w / 2, v / k * d / 2
        cx, cy = w / 2 - r, d / 2 - r
        if abs(bx) > cx and abs(by) > cy:                      # on a corner: slide the point onto the arc
            ex, ey = abs(bx) - cx, abs(by) - cy
            a = math.pi / 4 * (ey / r) if ey < ex else math.pi / 2 - math.pi / 4 * (ex / r)
            bx, by = math.copysign(cx + r * math.cos(a), bx), math.copysign(cy + r * math.sin(a), by)
        m = k ** 5
        return u * w / 2 * (1 - m) + bx * k * m, v * d / 2 * (1 - m) + by * k * m

    def top(u, v):
        x, y = plan(u, v)
        edge = min(1.0, (1 - max(abs(u), abs(v))) / 0.16)
        crown = 0.024 * (1 - (1 - edge) ** 2.4) + 0.006 * (1 - u * u) * (1 - v * v)
        seat = 0.030 * (math.exp(-((x - 0.085) / 0.105) ** 2 - ((y - 0.03) / 0.15) ** 2) + math.exp(-((x + 0.085) / 0.105) ** 2 - ((y - 0.03) / 0.15) ** 2))
        thigh = 0.011 * (math.exp(-((abs(x) - 0.105) / 0.055) ** 2) * smooth(0.10, -0.20, y))
        # Drag lines pulled from the front corners towards the hollow, and slack behind it.
        a = math.atan2(y - 0.03, abs(x) - 0.03)
        rad = math.hypot(y - 0.03, abs(x) - 0.03)
        drag = 0.0040 * math.sin(a * 15 + 4 * wobble(x, y, 0, 0.12, 8)) * smooth(0.09, 0.17, rad) * smooth(0.36, 0.22, rad) * edge
        loose = 0.010 * wobble(x, y, 0, 0.085, 6) * edge
        return Vector((x0 + x, y0 + y, z_mid + half + crown - seat - thigh + drag + loose)), 0.50 + 12 * drag + 9 * loose + 8.5 * seat + 0.12 * smooth(-0.18, -0.29, y) - 0.12 * (1 - edge)

    grid = [[top(2 * i / nx - 1, 2 * j / ny - 1) for i in range(nx + 1)] for j in range(ny + 1)]
    add(sheet("ch_cushion", [[p for p, t in row] for row in grid], tone=[[t for p, t in row] for row in grid], out=lambda p: Vector((0, 0, 1)), sharp=180))
    rim = [grid[0][i][0] for i in range(nx)] + [grid[j][nx][0] for j in range(ny)] + [grid[ny][i][0] for i in range(nx, 0, -1)] + [grid[j][0][0] for j in range(ny, 0, -1)]
    rows, tone = [], []
    for k, (out, z) in enumerate(((0.000, 1.0), (0.006, 0.86), (0.0125, 0.45), (0.014, 0.0), (0.0125, -0.5), (0.006, -0.88), (0.000, -1.0), (-0.03, -1.08))):
        ring = []
        for p in rim:
            c = Vector((p.x - x0, p.y - y0))
            n = Vector((max(-1, min(1, c.x / (w / 2))) ** 9, max(-1, min(1, c.y / (d / 2))) ** 9))
            n = n.normalized() if n.length > 1e-3 else c.normalized()
            bulge = out * (1 + 1.1 * wobble(p.x, p.y, z * 0.06, 0.075, 9))
            zz = z_mid + z * half + (p.z - z_mid - half) * (z + 1) / 2
            ring.append(Vector((p.x + n.x * bulge, p.y + n.y * bulge, zz)))
        rows.append(ring)
        tone.append([0.34 + 0.20 * math.sin(math.pi * k / 7) + 0.25 * wobble(p.x, p.y, p.z, 0.07, 2) + 0.10 * smooth(-0.40, -0.44, p.y) for p in ring])
    add(sheet("ch_cushion_side", rows, tone=tone, closed=True, sharp=180, out=lambda p: Vector((p.x - x0, p.y - y0, 0))))
    # Welts, only as far back as they can be seen.
    for ring, z, limit in ((rows[0], 0.001, 0.12), (rows[6], -0.001, -0.33)):
        path = [p + Vector((0, 0, z)) for p in ring[::2]]
        start = next(i for i, p in enumerate(path) if p.y > limit)
        path = [p for p in path[start:] + path[:start] if p.y <= limit]
        add(tube("ch_cushion_piping", path, 0.0046, "leather", leather_tone(0.68), sides=6, steps=1))


def seat(add, nails):
    # Front rail, padded, under the cushion.
    xs = [k / 10 * (ARM_IN + 0.012) for k in range(-10, 11)]
    prof = [(0.050, 0.302), (0.016, 0.300), (0.004, 0.293), (-0.003, 0.278), (-0.006, 0.240), (-0.006, 0.200), (-0.003, 0.160), (0.0, 0.142), (0.004, BASE), (0.020, BASE - 0.001)]
    y = ARM_FRONT + 0.008
    rows = [[(x, y + py - 0.006 * (1 - (x / 0.28) ** 4) + 0.005 * wobble(x, pz, 0, 0.09, 7), pz) for x in xs] for py, pz in prof]
    add(sheet("ch_rail", rows, tone=[[0.44 - 0.25 * smooth(0.27, 0.30, p[2]) + 0.15 * wobble(p[0], p[2], 0, 0.09) for p in r] for r in rows], out=lambda p: Vector((0, -1, 0.05))))
    nails.row([(x, y - 0.0085 * (1 - (x / 0.28) ** 4) - 0.0015, 0.151) for x in [k / 8 * 0.252 for k in range(-8, 9)]], (0, -1, 0), 0.0225)
    add(box("ch_deck", (0.56, 0.60, 0.012), (0, -0.08, 0.296), mat="leather", col=leather_tone(0.2), bevel=0))
    add(box("ch_dust_cover", (0.72, 0.74, 0.004), (0, -0.026, BASE + 0.003), mat="black", bevel=0))
    for s in (-1, 1):
        nails.row([(s * (ARM_OUT + 0.0005), y, 0.151) for y in (-0.385, 0.075)], (s, 0, 0), 0.023)


def feet(add):
    turned = [(0, 0), (0.0125, 0), (0.0145, 0.002), (0.0150, 0.016), (0.0140, 0.018), (0.0140, 0.020), (0.0175, 0.034), (0.0235, 0.060), (0.0275, 0.082), (0.0270, 0.094), (0.0215, 0.103), (0.0200, 0.106), (0.0265, 0.110), (0.0285, 0.115), (0.0265, 0.120), (0.0230, 0.123), (0.0310, 0.128), (0.0320, 0.137)]
    for s in (-1, 1):
        x, y = s * 0.322, -0.348
        add(lathe("ch_foot", turned[5:], 16, (x, y, 0), mat="walnut", col=(0.80, 0.72, 0.68), smooth_angle=40))
        add(lathe("ch_foot_cap", [(0.0125, 0), (0.0150, 0.0015), (0.0162, 0.004), (0.0158, 0.019), (0.0140, 0.0205)], 16, (x, y, 0), mat="brass", col=(0.80, 0.70, 0.58), smooth_angle=40))
        # Back legs: square, raked backwards.
        sec = []
        for t in (0.0, 0.03, 0.5, 1.0):
            h, z = 0.0165 + 0.0105 * t ** 1.3, 0.140 * t
            if t == 0:
                h -= 0.002
            cx, cy = s * (0.332 - 0.010 * t), 0.402 - 0.085 * t ** 0.75
            e = 0.004
            sec.append([(cx + a * h, cy + b * h, z) for a, b in ((1, 1 - e / h), (1 - e / h, 1), (-1 + e / h, 1), (-1, 1 - e / h), (-1, -1 + e / h), (-1 + e / h, -1), (1 - e / h, -1), (1, -1 + e / h))])
        add(loft("ch_foot_back", sec, "walnut", (0.80, 0.72, 0.68), smooth_angle=30))


# ---------------------------------------------------------------- blanket

def blanket(add, s=-1):
    """Folded in four and thrown over the arm: two leaves with uneven hems and a short fringe."""
    y_mid, r = -0.175, ROLL_R - 0.004
    over = [(0.2575, 0.462), (0.2595, 0.490), (0.2625, 0.525)]
    over += [(ROLL.x + (r + 0.005) * math.cos(math.radians(a)), ROLL.y + (r + 0.005) * math.sin(math.radians(a))) for a in (165, 140, 115, 90, 65, 40, 18)]
    over += [(0.431, 0.545), (0.434, 0.500), (0.434, 0.440), (0.432, 0.380), (0.430, 0.310), (0.429, 0.235)]
    path = resample(curve([Vector(p) for p in over], 8), 0.021)
    total = len(path) - 1

    def leaf(name, width, first, last, lift, thick, tint_value, seed):
        n = 20
        rows = []
        for i in range(first, last + 1):
            p = path[i]
            a, b = path[max(0, i - 1)], path[min(total, i + 1)]
            t = (b - a).normalized()
            out = Vector((-t.y, t.x))
            hang = smooth(0.52, 0.24, p.y) if i > total / 2 else 0.0        # free cloth below the roll
            tight = smooth(0.50, 0.60, p.y)
            end = min(i - first, last - i)
            body = thick * (0.45 if end == 0 else 0.85 if end == 1 else 1.0)
            yc = y_mid + 0.010 * math.sin(i * 0.16 + seed) + 0.010 * hang

            def fold(y):
                f = (y - y_mid) / width
                wave = 0.5 + 0.5 * math.sin(f * 15.0 + 0.9 * math.sin(f * 7 + 1.3) + 0.35 * hang + 0.6)
                pull = 0.0055 * wave * (1 - tight) + 0.0025 * wave
                return pull + 0.021 * wave ** 1.3 * hang + 0.005 * wobble(y, i * 0.02, 0, 0.09, 4) + 0.0015
            w = width * (1 - 0.05 * hang)
            loop = []
            for k in range(n + 1):                                          # top side, front edge to back edge
                f = k / n - 0.5
                y = yc + f * w
                loop.append((y, fold(y) + lift + body))
            for a2 in (50, 0, -50):
                y = yc + 0.5 * w
                loop.append((y + body / 2 * math.cos(math.radians(a2)) * 1.2, fold(y) + lift + body / 2 + body / 2 * math.sin(math.radians(a2))))
            for f in (0.42, 0.30, 0.18, 0.06, -0.06, -0.18, -0.30, -0.42):       # the hidden side follows more coarsely
                loop.append((yc + f * w, fold(yc + f * w) * 0.85 + lift * 0.9 - 0.001))
            for a2 in (-50, 0, 50):
                y = yc - 0.5 * w
                loop.append((y - body / 2 * math.cos(math.radians(a2)) * 1.2, fold(y) + lift + body / 2 + body / 2 * math.sin(math.radians(a2))))
            rows.append([(s * (p.x + out.x * h), y, p.y + out.y * h) for y, h in loop])
        ob = sheet(name, rows, mat="wool", closed=True, cap_first=True, cap_last=True, sharp=75, tile=0.16, out=lambda q: Vector((q.x - s * ROLL.x, 0, q.z - 0.42)))
        lib.tint(ob, tint_value)
        add(ob)
        return rows

    lower = leaf("ch_blanket", 0.300, 0, total, 0.0, 0.013, (0.62, 0.50, 0.46), 0.4)
    leaf("ch_blanket_fold", 0.286, 1, total - 4, 0.0135, 0.012, (0.72, 0.58, 0.52), 1.1)
    hem = lower[-1][1:20]
    rnd = random.Random(7)
    tassels = []
    for a, b in zip(hem, hem[1:]):
        p = Vector(a).lerp(Vector(b), 0.5) - Vector((s * 0.003, 0, -0.004))
        sway = Vector((rnd.uniform(-0.004, 0.004), rnd.uniform(-0.006, 0.006), 0))
        tassels.append(tube("ch_fringe", [p, p + sway * 0.3 + Vector((0, 0, -0.012)), p + sway + Vector((0, 0, -0.034 - rnd.random() * 0.006))], 0.0030, "wool", (0.56, 0.44, 0.40), sides=5, steps=1, taper=lambda t: (1.0, 0.72, 1.15)[round(t * 2)]))
    add(lib.join(tassels, "ch_fringe"))


def build():
    obs = []
    add = lambda o: (obs.append(o), o)[1]
    nails = Nails()
    back(add, nails)
    for s in (-1, 1):
        arm(add, nails, s)
        wing(add, nails, s)
    seat(add, nails)
    cushion(add)
    feet(add)
    blanket(add)
    add(nails.finish())
    return obs
