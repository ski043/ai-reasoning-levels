"""The keeper's swivel captain's chair: walnut bow on turned spindles, leather pad, brass casters. The sitter looks towards -Y."""
import math

import bmesh
from mathutils import Matrix, Vector

from lib import PALETTE, from_bmesh, lathe, paint, rod, sphere, torus, tube, uv_box

SEAT_A, SEAT_B = 0.246, 0.232          # half width and half depth of the seat
SEAT_Y = -0.005
SEAT_TOP = 0.442
UP = Vector((0, 0, 1))
FINE = 0.6                             # small parts want a finer figure than the panelling
WORN, DEEP = (1.0, 0.94, 0.88), (0.80, 0.77, 0.75)


# ---------------------------------------------------------------- helpers

def spline(points, steps):
    """Catmull-Rom through `points`, returned as evenly sampled positions."""
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    dense = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1:i + 3]
        for s in range(24):
            t = s / 24
            dense.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    dense.append(pts[-2])
    run = [0.0]
    for a, b in zip(dense, dense[1:]):
        run.append(run[-1] + (b - a).length)

    def at(f):
        d = f * run[-1]
        for i in range(1, len(run)):
            if run[i] >= d - 1e-9:
                k = (d - run[i - 1]) / max(1e-9, run[i] - run[i - 1])
                return dense[i - 1].lerp(dense[i], k), (dense[min(i + 1, len(dense) - 1)] - dense[max(i - 2, 0)]).normalized()
    if callable(steps):
        return at
    return [at(i / steps) for i in range(steps + 1)], run[-1]


def rounded(w, h, r, n=3):
    """Rounded rectangle outline, centred, w along the first axis."""
    r = min(r, w * 0.49, h * 0.49)
    out = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(n):
            a = math.radians(a0 + 90 * i / (n - 1))
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out


def sweep(name, rings, mat="walnut", col=(1, 1, 1), smooth=50):
    """Skin closed rings and let the grain run along the sweep, as in bent or shaped wood."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    tile = PALETTE[mat]["tile"] * FINE
    vs = [[bm.verts.new(p) for p in ring] for ring in rings]
    k = len(rings[0])
    mids = [sum((Vector(p) for p in ring), Vector()) / k for ring in rings]
    along = [0.0]
    for a, b in zip(mids, mids[1:]):
        along.append(along[-1] + (b - a).length)
    widest = max(rings, key=lambda ring: sum((Vector(ring[i]) - Vector(ring[i - 1])).length for i in range(k)))
    around = [0.0]
    for i in range(k):
        around.append(around[-1] + (Vector(widest[(i + 1) % k]) - Vector(widest[i])).length)
    shift = (sum(map(ord, name)) * 0.137) % 1
    for i in range(len(rings) - 1):
        for j in range(k):
            f = bm.faces.new((vs[i][j], vs[i][(j + 1) % k], vs[i + 1][(j + 1) % k], vs[i + 1][j]))
            for loop, (a, b) in zip(f.loops, ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))):
                loop[uv].uv = (along[a] / tile + shift, around[b] / tile + shift * 3)
    for ring in (vs[0][::-1], vs[-1]):
        f = bm.faces.new(ring)
        for loop in f.loops:
            loop[uv].uv = (loop.vert.co.z / tile, loop.vert.co.x / tile)
    return from_bmesh(name, bm, mat, col, smooth, uv=False)


def outline(inset, z, n=52):
    """Seat outline: a soft square, a little wider in front than at the back."""
    out = []
    for i in range(n):
        a = math.tau * i / n
        c, s = math.cos(a), math.sin(a)
        e = 2 / 3.3
        x = (SEAT_A - inset) * math.copysign(abs(c) ** e, c)
        y = (SEAT_B - inset) * math.copysign(abs(s) ** e, s)
        out.append((x * (1 - 0.075 * y / SEAT_B), y + SEAT_Y, z(x, y) if callable(z) else z))
    return out


# ---------------------------------------------------------------- parts

BOW = [(-0.262, -0.215, 0.672), (-0.283, -0.130, 0.673), (-0.292, -0.030, 0.677), (-0.279, 0.075, 0.683), (-0.226, 0.172, 0.689), (-0.130, 0.232, 0.693), (0, 0.250, 0.694)]
BOW += [(-x, y, z) for x, y, z in reversed(BOW[:-1])]


def bow():
    """One continuous arm and back rail, broad where the hands rest, with the crest rail glued on top."""
    path = spline(BOW, len)
    length = spline(BOW, 1)[1]
    stops = [0, 0.004, 0.012, 0.025, 0.045] + [0.045 + (length - 0.09) * i / 34 for i in range(1, 34)]
    stops += [length - d for d in (0.045, 0.025, 0.012, 0.004, 0)]
    rings = []
    for d in stops:
        p, t = path(d / length)
        out = t.cross(UP).normalized()
        end = min(d, length - d)
        hand = math.exp(-(max(0, end - 0.035) / 0.075) ** 2)
        w = 0.056 + 0.026 * hand
        nose = math.sqrt(max(0, 1 - (1 - min(1, end / 0.040)) ** 2))
        w *= 0.30 + 0.70 * nose
        h = 0.027 * (0.55 + 0.45 * min(1, nose * 1.15))
        # The arm ends roll over slightly, where a palm wants to close.
        drop = -0.010 * math.exp(-(end / 0.030) ** 2)
        rings.append([p + out * u + UP * (v + drop + 0.0025 * (1 - (2 * u / max(w, 1e-6)) ** 2) * (v > 0)) for u, v in rounded(w, h, 0.0105)])
    rail = sweep("ch_bow", rings)
    paint(rail, lambda p, n: tuple(DEEP[i] + (WORN[i] - DEEP[i]) * min(1, max(0, (0.02 - p.y) / 0.16)) * (0.55 + 0.45 * max(0, n.z)) for i in range(3)))

    crest = []
    a, b = 0.265, 0.735
    for i in range(33):
        f = i / 32
        p, t = path(a + (b - a) * f)
        out = t.cross(UP).normalized()
        if out.y < 0:
            out = -out
        edge = min(f, 1 - f)
        s = min(1, edge / 0.35)
        rise = s * s * (3 - 2 * s)
        top = 0.004 + 0.092 * rise + 0.022 * math.sin(math.pi * f) ** 2
        thick = 0.008 + 0.016 * min(1, edge / 0.10)
        ring = []
        # Foot on the bow, leaning back, thinning, and rolling over at the top.
        for u, v in ((-0.5, 0.0), (-0.44, 0.35), (-0.36, 0.70), (-0.28, 0.90), (-0.10, 0.985), (0.16, 1.0), (0.42, 0.965), (0.58, 0.89), (0.52, 0.80), (0.38, 0.68), (0.42, 0.35), (0.5, 0.0)):
            lean = 0.030 * (v * top / 0.12) ** 1.5
            ring.append(p + out * (u * thick + lean + 0.001) + UP * (0.0115 + v * top))
        crest.append(ring)
    return [rail, sweep("ch_crest", crest, col=DEEP, smooth=60)]


SPINDLE = [(0.0072, 0), (0.0076, 0.04), (0.0110, 0.12), (0.0124, 0.20), (0.0112, 0.28), (0.0080, 0.345), (0.0076, 0.355), (0.0112, 0.370), (0.0112, 0.385), (0.0076, 0.400), (0.0074, 0.42), (0.0088, 0.60), (0.0082, 0.80), (0.0068, 1.0)]
POST = [(0.0110, 0), (0.0115, 0.03), (0.0165, 0.10), (0.0192, 0.19), (0.0178, 0.28), (0.0125, 0.36), (0.0112, 0.375), (0.0112, 0.385), (0.0168, 0.400), (0.0172, 0.415), (0.0168, 0.430), (0.0112, 0.445), (0.0112, 0.460), (0.0140, 0.54), (0.0150, 0.63), (0.0128, 0.76), (0.0104, 0.84), (0.0104, 0.85), (0.0140, 0.865), (0.0140, 0.885), (0.0104, 0.90), (0.0100, 1.0)]


def spindles():
    obs = []
    path = spline(BOW, len)
    # (where on the bow, turning, segments)
    spots = [(0.085, POST, 16)] + [(f, SPINDLE, 12) for f in (0.205, 0.300, 0.385, 0.462)]
    spots += [(1 - f, prof, n) for f, prof, n in spots]
    rim = outline(0.030, SEAT_TOP, 720)
    for f, prof, n in spots:
        p, t = path(f)
        top = p - UP * 0.009
        # Each foot stands where the seat edge is closest, pulled a little forward so the back rakes.
        want = Vector((p.x * 0.80, p.y * 0.86 - 0.012, 0))
        foot = min((Vector(q) for q in rim), key=lambda q: (q.x - want.x) ** 2 + (q.y - want.y) ** 2) - UP * 0.004
        d = top - foot
        turned = lathe("ch_post" if prof is POST else "ch_spindle", [(r, h * d.length) for r, h in prof], n, foot, d.to_track_quat("Z", "Y").to_euler(), "walnut", DEEP, smooth_angle=50)
        obs.append(uv_box(turned, tile=PALETTE["walnut"]["tile"] * FINE, grain=2))
    return obs


def seat():
    obs = []
    # Shaped walnut pan. It stays open under the pad, where nobody looks.
    rings = [outline(i, z) for i, z in ((0.115, 0.404), (0.040, 0.404), (0.018, 0.408), (0.006, 0.415), (0.0008, 0.424), (0, 0.431), (0.0025, 0.4375), (0.0080, 0.4412), (0.0150, SEAT_TOP), (0.0500, SEAT_TOP))]
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(vs[0][::-1])
    pan = from_bmesh("ch_seat", bm, "walnut", smooth_angle=45, grain=1)
    paint(pan, lambda p, _: WORN if p.y < -0.19 else DEEP)
    obs.append(pan)

    # Pad: a boxed edge, a welt, and the hollow of one particular person.
    def crown(x, y):
        hips = math.exp(-((abs(x) - 0.072) / 0.062) ** 2 - ((y - 0.035) / 0.095) ** 2)
        centre = 0.004 * math.exp(-(x / 0.03) ** 2 - ((y + 0.12) / 0.07) ** 2)
        return -0.0125 * hips + centre
    inset = 0.047
    steps = [(0, SEAT_TOP - 0.001), (-0.0012, SEAT_TOP + 0.006), (-0.0008, SEAT_TOP + 0.013), (0.003, SEAT_TOP + 0.0175), (0.012, SEAT_TOP + 0.0230), (0.028, SEAT_TOP + 0.0275), (0.050, SEAT_TOP + 0.0300), (0.078, SEAT_TOP + 0.0310), (0.108, SEAT_TOP + 0.0310), (0.138, SEAT_TOP + 0.0305), (0.165, SEAT_TOP + 0.0300)]
    bm = bmesh.new()
    vs = []
    for k, (i, z) in enumerate(steps):
        fade = min(1, max(0, (i - 0.003) / 0.05))
        vs.append([bm.verts.new(p) for p in outline(inset + i, lambda x, y: z + fade * crown(x, y))])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    mid = bm.verts.new((0, SEAT_Y, SEAT_TOP + 0.0305 + crown(0, 0)))
    for i in range(n):
        bm.faces.new((vs[-1][i], vs[-1][(i + 1) % n], mid))
    pad = from_bmesh("ch_pad", bm, "leather", smooth_angle=60, grain=0)

    def polish(p, _):
        rub = min(1, max(0, -crown(p.x, p.y - SEAT_Y) / 0.0125))
        k = 0.62 + 0.38 * rub
        return (k, k * 0.92, k * 0.86)
    obs.append(paint(pad, polish))
    obs.append(tube("ch_welt", outline(inset + 0.0015, SEAT_TOP + 0.0160, 40), 0.0030, "leather", (0.55, 0.50, 0.46), sides=5, closed=True, steps=2))
    # Brass nails along the pad's edge.
    loop = [Vector(p) for p in outline(inset - 0.0012, SEAT_TOP + 0.0055, 720)]
    gaps = [(loop[(i + 1) % 720] - loop[i]).length for i in range(720)]
    count = 58
    step, run, due = sum(gaps) / count, 0.0, 0.0
    for i in range(720):
        if run >= due - 1e-9 and due < sum(gaps) - step / 2:
            out = (loop[(i + 1) % 720] - loop[i - 1]).cross(UP).normalized()
            obs.append(lathe("ch_nail", [(0.0050, -0.0016), (0.0050, 0.0002), (0.0040, 0.0018), (0, 0.0032)], 8, loop[i], out.to_track_quat("Z", "Y").to_euler(), smooth_angle=180))
            due += step
        run += gaps[i]
    return obs


def base():
    obs = []
    # Iron spider under the seat with its tilt spring, and the screw the seat rises on.
    obs.append(lathe("ch_spider_hub", [(0.0132, 0.335), (0.0280, 0.3355), (0.0300, 0.338), (0.0330, 0.346), (0.0330, 0.372), (0.0400, 0.380), (0.0560, 0.3870), (0.0600, 0.3915), (0.0600, 0.398), (0, 0.398)], 28, mat="cast"))
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0))
        ring = lambda r, w, z0, z1: [d * r + s * u + UP * v for u, v in ((-w, z1), (-w, z0 + 0.002), (-w * 0.7, z0), (w * 0.7, z0), (w, z0 + 0.002), (w, z1))]
        obs.append(sweep("ch_spider_arm", [ring(0.030, 0.0150, 0.374, 0.4045), ring(0.090, 0.0120, 0.385, 0.4045), ring(0.150, 0.0120, 0.394, 0.4045), ring(0.163, 0.0160, 0.396, 0.4045), ring(0.176, 0.0120, 0.397, 0.4045)], "cast", smooth=30))
        obs.append(sphere("ch_spider_bolt", 0.0055, d * 0.163 + UP * 0.3965, "steel", (0.6, 0.6, 0.6), segments=8, squash=(1, 1, 0.6)))
    thread = [(0.0155, 0.236)]
    for i in range(17):
        z = 0.238 + i * 0.0062
        thread += [(0.0138, z), (0.0163, z + 0.0024), (0.0163, z + 0.0036)]
    obs.append(lathe("ch_screw", thread + [(0.0138, 0.3455)], 14, mat="steel", col=(0.62, 0.58, 0.52), smooth_angle=30))
    # Turned hub with a brass collar.
    obs.append(lathe("ch_hub", [(0, 0.128), (0.012, 0.128), (0.017, 0.133), (0.015, 0.140), (0.030, 0.146), (0.047, 0.150), (0.0515, 0.156), (0.0515, 0.214), (0.0480, 0.2185), (0.0400, 0.2210), (0.0385, 0.2240), (0.0400, 0.2280), (0.0340, 0.2350), (0.0265, 0.2370), (0.0150, 0.2370)], 32, mat="walnut", col=DEEP))
    obs.append(lathe("ch_collar", [(0.0255, 0.2362), (0.0255, 0.2430), (0.0235, 0.2455), (0.0200, 0.2465), (0.0152, 0.2465)], 24))
    # Hand wheel that locks the height.
    obs.append(torus("ch_lock_ring", 0.0310, 0.0042, (0, 0, 0.268), segments=28, sides=8, mat="cast"))
    obs.append(lathe("ch_lock_hub", [(0.0150, 0.258), (0.0215, 0.259), (0.0225, 0.262), (0.0225, 0.274), (0.0215, 0.277), (0.0150, 0.278)], 20, mat="cast"))
    for k in range(3):
        a = math.tau * k / 3 + 0.4
        obs.append(rod("ch_lock_spoke", (0.020 * math.cos(a), 0.020 * math.sin(a), 0.268), (0.030 * math.cos(a), 0.030 * math.sin(a), 0.268), 0.0036, "cast", segments=8))

    swivels = (0.5, 2.9, -1.2, 1.7)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0))
        path = [d * r + UP * z for r, z in ((0.040, 0.187), (0.085, 0.193), (0.140, 0.182), (0.195, 0.154), (0.238, 0.118), (0.262, 0.089), (0.268, 0.064))]
        pts, _ = spline(path, 16)
        rings = []
        for i, (p, t) in enumerate(pts):
            f = i / 16
            n = s.cross(t).normalized()
            if n.z < 0:
                n = -n
            w, h = 0.037 - 0.009 * f, 0.054 - 0.026 * f ** 0.8
            if i == 16:
                n = d
            rings.append([p + s * u + n * v for u, v in rounded(w, h, 0.0085 + 0.0025 * f)])
        obs.append(sweep("ch_leg", rings, col=WORN if k > 1 else (0.92, 0.88, 0.84)))
        obs += caster(d * 0.268, swivels[k])
    return obs


def caster(at, yaw):
    """Brass socket, horn and wheel, trailing behind its stem."""
    m = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, "Z")
    obs = [lathe("ch_caster_cup", [(0.0055, 0.0540), (0.0165, 0.0545), (0.0190, 0.0570), (0.0190, 0.0590), (0.0178, 0.0605), (0.0196, 0.0800), (0.0206, 0.0815), (0.0206, 0.0835), (0.0190, 0.0845), (0.0145, 0.0838), (0.0138, 0.0760)], 20),
           lathe("ch_caster_horn", [(0.0060, 0.0550), (0.0060, 0.0510), (0.0130, 0.0495), (0.0145, 0.0465), (0.0135, 0.0425), (0, 0.0425)], 16)]
    for s in (-1, 1):
        cheek = []
        for y, z, w in ((0.000, 0.0470, 0.0100), (0.004, 0.0380, 0.0085), (0.010, 0.0270, 0.0065), (0.0135, 0.0190, 0.0060), (0.0150, 0.0140, 0.0030)):
            cheek.append([(s * 0.0098 + u, y + v, z) for u, v in ((-0.0013, -w), (0.0013, -w), (0.0013, w), (-0.0013, w))])
        obs.append(sweep("ch_caster_cheek", cheek, "brass", smooth=30))
    wheel = lathe("ch_caster_wheel", [(0.0045, -0.0076), (0.0075, -0.0076), (0.0085, -0.0058), (0.0140, -0.0058), (0.0160, -0.0072), (0.0180, -0.0070), (0.0195, -0.0045), (0.0200, 0), (0.0195, 0.0045), (0.0180, 0.0070), (0.0160, 0.0072), (0.0140, 0.0058), (0.0085, 0.0058), (0.0075, 0.0076), (0.0045, 0.0076)], 22, (0, 0.013, 0.0200), (0, math.pi / 2, 0), col=(0.80, 0.76, 0.70))
    axle = rod("ch_caster_axle", (-0.0128, 0.013, 0.0200), (0.0128, 0.013, 0.0200), 0.0034, segments=8, bevel=0.0006)
    for ob in obs + [wheel, axle]:
        ob.matrix_world = m @ ob.matrix_world
    return obs + [wheel, axle]


def build():
    return bow() + spindles() + seat() + base()
