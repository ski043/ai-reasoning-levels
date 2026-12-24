"""The keeper's gallery outside the windows, after a century on the sea bed: iron grating, brackets, a railing with one
torn section that somebody once closed with a rope, everything that has grown on it, and the head of the stone tower.

Ring around the Z axis (not a prop in front of the origin): corners at 11.25 + 22.5 * k degrees, +Y is the main view.
Sides are numbered like their first corner; side 3 faces +Y, side 1 (centred on 45 degrees) is the torn one.
"""
import math
import random

from mathutils import Matrix, Vector

from lib import occlude
from props.reef import BASALT, SILT, TAU, UP, Mesh, anemone, bamboo, basket, bezier, frame, mix, ramp, smooth, wobble

DECK = -0.15
INNER, OUTER, RAIL_R = 5.35, 6.45, 6.35
TOP, MID = DECK + 0.965, DECK + 0.50      # heights of the two rails
TORN = 1
LEAN = math.radians(7)                   # how far the post beside the tear was pulled outwards

# Marks in the colour channel that are only resolved into real colours once positions and normals are known.
IRON, STONE = (0, 0, 0, -1.0), (0, 0, 0, -2.0)

CYAN, GREEN, VIOLET, BLUE, ROSE = (0.03, 0.72, 0.95), (0.06, 0.95, 0.48), (0.46, 0.16, 1.0), (0.05, 0.32, 1.0), (1.0, 0.16, 0.42)


def corner(k, radius, z=0.0):
    a = math.radians(11.25 + 22.5 * k)
    return Vector((math.cos(a) * radius, math.sin(a) * radius, z))


def on(side, t, radius, z=0.0):
    """Point on a straight side; `radius` is measured at the corners."""
    return corner(side, radius, z).lerp(corner(side + 1, radius, z), t)


def outward(side):
    a = math.radians(22.5 * (side + 1))
    return Vector((math.cos(a), math.sin(a), 0))


def degrees(p):
    return math.degrees(math.atan2(p.y, p.x)) % 360


def away(a, b):
    """Angle between two directions in degrees."""
    return abs((a - b + 180) % 360 - 180)


def clear(deg):
    """0 in front of the main window, 1 where growth may run wild."""
    return smooth(20, 34, away(deg, 90))


def busy(deg):
    """How thickly life has settled at this bearing."""
    heaps = ((127, 13, 1.25), (57, 8, 1.0), (33, 8, 1.15), (12, 9, 0.6), (150, 8, 0.6), (172, 10, 0.4), (212, 14, 0.5), (262, 10, 0.3), (304, 14, 0.65), (345, 9, 0.3))
    return (0.13 + sum(h * math.exp(-(away(deg, c) / w) ** 2) for c, w, h in heaps)) * (0.50 + 0.50 * clear(deg))


def bend(p):
    """The deck sinks where the rail was torn away."""
    u = (degrees(p) - 33.75) / 22.5
    if not 0 < u < 1:
        return p
    k = math.sin(math.pi * u) ** 2 * smooth(5.5, 6.45, math.hypot(p.x, p.y))
    return Vector((p.x * (1 + 0.006 * k), p.y * (1 + 0.006 * k), p.z - 0.17 * k))


# ---------------------------------------------------------------- iron and stone

def bar(m, a, b, side, half, depth, colour=IRON, steps=1):
    """Flat bar on edge from a to b (top edge); its ends run into other iron, so they stay open."""
    if (b - a).cross(side).z < 0:
        side = -side
    rings = []
    for i in range(steps + 1):
        p = a.lerp(b, i / steps)
        rings.append([p - side * half, p - side * half - UP * depth, p + side * half - UP * depth, p + side * half])
    m.skin(rings, [colour] * (steps + 1))


def hoop(m, r0, r1, low, high, steps=3, skip=()):
    """Sixteen-sided ring with a rectangular section."""
    for s in range(16):
        if s in skip:
            continue
        rings = [[on(s, i / steps, r1, low), on(s, i / steps, r1, high), on(s, i / steps, r0, high), on(s, i / steps, r0, low)] for i in range(steps + 1)]
        m.skin([ring[::-1] for ring in rings], [IRON] * (steps + 1))


def deck(m, r):
    hoop(m, INNER, INNER + 0.035, DECK - 0.065, DECK + 0.004, 2)
    hoop(m, OUTER - 0.012, OUTER, DECK - 0.085, DECK + 0.030, 4)       # toe plate
    hoop(m, OUTER - 0.075, OUTER - 0.012, DECK - 0.052, DECK - 0.040, 2)  # the shelf of the edge angle that carries the bars
    count = 40
    for s in range(16):
        for tie in (5.72, 6.08):
            bar(m, on(s, 0, tie, DECK - 0.007), on(s, 1, tie, DECK - 0.007), outward(s), 0.004, 0.026, steps=4 if s == TORN else 1)
        for i in range(count):
            t = (i + 0.5) / count
            a, b = on(s, t, INNER + 0.03, DECK), on(s, t, OUTER - 0.010, DECK)
            side = Vector((-a.y, a.x, 0)).normalized()
            if s == TORN and 0.36 < t < 0.70 and r.random() < 0.62:
                # Rusted through: a stump at the wall and sometimes the outer half hanging from the edge.
                cut = r.uniform(0.25, 0.62)
                bar(m, a, a.lerp(b, cut) - UP * r.uniform(0.0, 0.05), side, 0.0038, 0.036)
                if r.random() < 0.5:
                    bar(m, b, b.lerp(a, r.uniform(0.2, 0.45)) - UP * r.uniform(0.08, 0.35), -side, 0.0038, 0.034)
                continue
            if s != TORN and r.random() < 0.012:
                continue
            bar(m, a, b, side, 0.0038, 0.038, steps=2 if s == TORN else 1)


def bracket(m, k):
    """Cast bracket: wall plate, arm, a curved strut and a ring in the angle."""
    out = corner(k, 1)
    side = Vector((-out.y, out.x, 0))
    at = lambda radius, z: out * radius + UP * z
    wall = 5.285
    # wall plate with a softened face
    for lo, hi, w, d in ((-1.42, -0.24, 0.060, 0.045), (-1.50, -1.36, 0.045, 0.062)):
        rings = [[at(wall, z) - side * ww, at(wall + dd, z) - side * ww * 0.86, at(wall + dd, z) + side * ww * 0.86, at(wall, z) + side * ww]
                 for z, ww, dd in ((lo, w * 0.55, d * 0.4), (lo + 0.03, w, d), (hi - 0.02, w, d), (hi, w * 0.8, d * 0.7))]
        m.skin(rings, [IRON] * 4, closed=False)
    # arm, tapering towards the deck's edge
    arm = [[at(rr, DECK - 0.066) - side * w, at(rr, DECK - 0.066 - h) - side * w * 0.8, at(rr, DECK - 0.066 - h) + side * w * 0.8, at(rr, DECK - 0.066) + side * w]
           for rr, w, h in ((wall, 0.030, 0.10), (5.9, 0.028, 0.075), (6.42, 0.024, 0.045))]
    m.skin(arm + [[at(6.445, DECK - 0.085)]], [IRON] * 4)
    # strut
    path = [at(wall + 0.03, -1.40), at(wall + 0.075, -1.18), at(wall + 0.20, -0.90), at(wall + 0.42, -0.62), at(wall + 0.70, -0.41), at(wall + 0.98, -0.285), at(wall + 1.10, -0.262)]
    m.pipe(path, [0.040, 0.034, 0.030, 0.029, 0.029, 0.030, 0.026], [IRON] * 7, 5, facing=side, flat=0.72)
    # ring that braces the angle
    c, rad = at(wall + 0.235, -0.445), 0.165
    ring = [c + (out * math.cos(TAU * i / 10) + UP * math.sin(TAU * i / 10)) * rad for i in range(11)]
    m.pipe(ring, [0.017] * 11, [IRON] * 11, 4, facing=side, flat=0.8)
    # drop finial under the end of the arm
    m.add(turned([(0.012, 0.0), (0.026, 0.03), (0.036, 0.075), (0.0, 0.130)], 6), frame(at(6.33, DECK - 0.10), -UP))


def turned(profile, sides, wave=None):
    part = Mesh()
    part.turn(profile, [IRON] * len(profile), sides, wave)
    return part


def crust(p):
    """0..1: how thickly shells, worms and corrosion have built up on the railing at p."""
    p = Vector(p)
    patch = smooth(-0.05, 0.42, wobble(p, 3.1, 5, 2) + 0.42 * busy(degrees(p)) - 0.16)
    return patch * (0.45 + 0.55 * smooth(-0.35, 0.45, wobble(p, 15, 2, 2)))


def crusted(p, amount):
    """Factor on the radius of the iron at p."""
    return 1 + amount * 0.95 * crust(p) * (0.45 + 0.55 * clear(degrees(p))) + 0.09 * wobble(p, 19, 7)


def post(m, k, tilt=None):
    base = corner(k, RAIL_R, DECK)
    amount = 0.8
    sides = 7
    prof = [(0.062, 0.0), (0.060, 0.018), (0.033, 0.034), (0.027, 0.12), (0.025, 0.30), (0.026, 0.455), (0.037, 0.468), (0.037, 0.530), (0.025, 0.545),
            (0.024, 0.75), (0.025, 0.925), (0.036, 0.938), (0.036, 0.995), (0.018, 1.012), (0.017, 1.030)]
    part = turned(prof, sides, lambda i, k2: crusted(base + Vector((0.1 * math.cos(TAU * k2 / sides), 0.1 * math.sin(TAU * k2 / sides), prof[i][1])), amount * (0.5 if i > 8 else 0.8)))
    part.blob((0, 0, 1.074), 0.054, IRON, 10, 6)
    m.add(part, Matrix.Translation(base) @ (tilt or Matrix.Identity(4)))


def rail(m, path, radius, sides, tip=False):
    """A crusted pipe; `tip` closes a torn end with a ragged edge."""
    if tip:
        path = [q for a, b in zip(path, path[1:]) for q in (a, (a + b) / 2)] + path[-1:]
    radii = [radius] * len(path)
    if tip:
        d = (path[-1] - path[-2]).normalized() * radius
        path = path + [path[-1] + d * 0.8, path[-1] - d]
        radii += [radius * 0.75, 0]
    across = (path[1] - path[0]).cross(UP).normalized()

    def lumps(i, k):
        """Growth is thicker on one side than on the other, so ask the field a little off the axis."""
        a = TAU * k / sides
        ragged = 0.35 * math.sin(k * 2.6 + i) if tip and i >= len(path) - 3 else 0
        return crusted(path[i] + (UP * math.cos(a) + across * math.sin(a)) * 0.06, 1.25) + ragged
    m.pipe(path, radii, [IRON] * len(path), sides, facing=UP, wave=lumps)


def rail_at(side, t, z):
    """Axis of an unbroken rail: it sags a little, and next to the tear it follows the leaning post."""
    sag = 0.018 * abs(wobble((side * 1.7, 0.4, 0), 1, 6)) * math.sin(math.pi * t)
    p = on(side, t, RAIL_R, z - sag)
    return p + outward(TORN) * (z - DECK) * math.tan(LEAN) * t ** 3 if side == TORN - 1 else p


def skin_of(p, n, radius):
    """Distance from the axis to the surface of a crusted rail or post in direction n."""
    return radius * crusted(p + Vector(n) * 0.06, 1.25)


def baluster(m, foot, head, amount):
    d = head - foot
    knots = ((0.0, 0.026), (0.022, 0.022), (0.040, 0.0125), (0.14, 0.0120), (0.26, 0.0115), (0.36, 0.0118), (0.455, 0.0125), (0.480, 0.020), (0.525, 0.020), (0.550, 0.0125), (0.70, 0.0112), (0.85, 0.0112), (1.0, 0.0120))
    path = [foot + d * t for t, _ in knots]
    m.pipe(path, [g * crusted(p, amount) for p, (_, g) in zip(path, knots)], [IRON] * len(knots), 5)


def railing(m, r):
    out = outward(TORN)
    lean = Matrix.Rotation(LEAN, 4, Vector((-out.y, out.x, 0)))
    for k in range(16):
        post(m, k, lean if k == TORN else None)
    for s in range(16):
        if s == TORN:
            continue
        for z, radius, sides, steps in ((TOP, 0.0225, 7, 16), (MID, 0.0155, 5, 13)):
            rail(m, [rail_at(s, i / steps, z) for i in range(steps + 1)], radius, sides)
        for t in (1 / 3, 2 / 3):
            foot = on(s, t, RAIL_R, DECK - 0.04)
            head = rail_at(s, t, TOP - 0.01) + Vector((r.gauss(0, 0.006), r.gauss(0, 0.006), 0))
            baluster(m, foot, head, 0.9)
    # The torn section: something heavy came down here on the way to the bottom.
    spot = lambda t, push, z: on(TORN, t, RAIL_R, z) + out * push
    rail(m, [spot(1, 0, TOP), spot(0.92, 0.004, TOP), spot(0.83, 0.03, TOP - 0.01), spot(0.74, 0.09, TOP - 0.03), spot(0.66, 0.19, TOP - 0.09), spot(0.60, 0.31, TOP - 0.19),
             spot(0.565, 0.42, TOP - 0.33), spot(0.55, 0.50, TOP - 0.50)], 0.0235, 8, tip=True)
    rail(m, [spot(0, 0.12, TOP - 0.01), spot(0.06, 0.15, TOP - 0.02), spot(0.11, 0.20, TOP - 0.05), spot(0.15, 0.27, TOP - 0.12)], 0.0235, 8, tip=True)
    rail(m, [spot(0, 0.06, MID), spot(0.10, 0.08, MID - 0.01), spot(0.20, 0.14, MID - 0.05), spot(0.30, 0.24, MID - 0.15), spot(0.37, 0.36, MID - 0.32), spot(0.41, 0.44, MID - 0.52), spot(0.43, 0.47, MID - 0.72)], 0.0165, 6, tip=True)
    rail(m, [spot(1, 0, MID), spot(0.90, 0.01, MID - 0.004), spot(0.82, 0.05, MID - 0.02), spot(0.77, 0.10, MID - 0.05)], 0.0165, 6, tip=True)
    baluster(m, spot(2 / 3, 0, DECK - 0.04), spot(0.655, 0.20, TOP - 0.10), 0.9)
    baluster(m, spot(1 / 3, 0, DECK - 0.04), spot(0.27, 0.34, DECK + 0.46), 0.9)


ROPE_ENDS = (corner(TORN, RAIL_R, DECK + 0.80) + outward(TORN) * 0.80 * math.tan(LEAN), corner(TORN + 1, RAIL_R, DECK + 0.84))


def hemp(m, path, radius=0.0090, sides=4):
    """Old rope; the lay of the strands is only drawn, by colours that spiral around it."""
    m.pipe(path, [radius] * len(path), [[mix((0.190, 0.145, 0.088), (0.045, 0.040, 0.028), 0.15 + 0.7 * ((i + k) % 2) + 0.5 * wobble(p, 4, 3)) for k in range(sides)] for i, p in enumerate(path)], sides,
           wave=lambda i, k: 1.12 if (i + k) % 2 else 0.88)


def rope(m, r):
    """The keeper's repair: a line made fast across the gap, one end still trailing over the edge."""
    a, b = ROPE_ENDS
    n = 40
    line = []
    for i in range(n + 1):
        t = i / n
        line.append(a.lerp(b, t) - UP * 0.30 * (1 - (2 * t - 1) ** 2) + Vector((wobble((t * 5, 0, 0), 1, 3), wobble((t * 5, 0, 0), 1, 8), 0)) * 0.018)
    hemp(m, line)
    for c, rad in ((a, 0.040), (b, 0.037)):
        for turn in range(3):
            z = 0.018 * (turn - 1)
            hemp(m, [c + Vector((math.cos(TAU * i / 9) * rad, math.sin(TAU * i / 9) * rad, z + 0.018 * i / 9)) for i in range(10)])
        out = Vector((c.x, c.y, 0)).normalized()
        m.blob(c - out * (rad + 0.008) + UP * 0.004, 0.021, (0.15, 0.115, 0.07), 6, 4)
    out = Vector((b.x, b.y, 0)).normalized()
    side = Vector((out.y, -out.x, 0))
    start = b - out * 0.045
    tail = [start, start - UP * 0.06 + side * 0.02, start - UP * 0.26 + side * 0.045, start - UP * 0.50 + side * 0.035, start - UP * 0.68 + side * 0.06, start - UP * 0.76 + side * 0.10]
    hemp(m, [tail[j].lerp(tail[j + 1], q) for j in range(5) for q in (0, 0.5)] + tail[-1:])
    for i in range(5):
        a2 = TAU * i / 5
        m.pipe([tail[-1], tail[-1] + side * 0.03 - UP * 0.025 + Vector((math.cos(a2), math.sin(a2), 0)) * 0.010, tail[-1] + side * 0.05 - UP * r.uniform(0.05, 0.085) + Vector((math.cos(a2), math.sin(a2), 0)) * 0.026],
               [0.0045, 0.0038, 0], [(0.17, 0.13, 0.08)] * 3, 3)


def tower(m, r):
    """Dressed granite courses with open joints. Neighbouring blocks share their joint line, so nothing overlaps."""
    low, high, courses, around = -3.2, -0.2, 8, 32
    rise = (high - low) / courses
    face, joint = 5.298, 5.266
    on_wall = lambda a, radius, z: Vector((math.cos(a) * radius, math.sin(a) * radius, z))
    for c in range(courses):
        z0, z1 = low + c * rise, low + (c + 1) * rise
        cuts = [TAU * (i + 0.5 * (c % 2) + r.uniform(-0.14, 0.14)) / around for i in range(around)]
        for i in range(around):
            a0, a1 = cuts[i], cuts[(i + 1) % around] + (TAU if i == around - 1 else 0)
            am = (a0 + a1) / 2
            sunk = r.uniform(0.0, 0.010) + (0.05 if r.random() < 0.02 else 0)
            gap = 0.010
            worn = lambda: r.uniform(0.006, 0.022)
            back = m.ring([on_wall(a0, joint, z0), on_wall(am, joint, z0), on_wall(a1, joint, z0), on_wall(a1, joint, z1), on_wall(am, joint, z1), on_wall(a0, joint, z1)], [mix(BASALT, SILT, 0.10)] * 6)
            ga = gap / face
            front = m.ring([on_wall(a0 + ga + worn() / face, face - sunk, z0 + gap + worn()), on_wall(am, face - sunk * 0.6, z0 + gap + worn() * 0.6), on_wall(a1 - ga - worn() / face, face - sunk, z0 + gap + worn()),
                            on_wall(a1 - ga - worn() / face, face - sunk, z1 - gap - worn()), on_wall(am, face - sunk * 0.6, z1 - gap - worn() * 0.6), on_wall(a0 + ga + worn() / face, face - sunk, z1 - gap - worn())], [STONE] * 6)
            m.bridge(back, front)
            m.face(front[0], front[1], front[4], front[5])
            m.face(front[1], front[2], front[3], front[4])
    n = 48
    m.skin([[on_wall(TAU * i / n, joint, high) for i in range(n)], [on_wall(TAU * i / n, 5.05, high) for i in range(n)]], [mix(BASALT, SILT, 0.3)] * 2)


# ---------------------------------------------------------------- growth

def rusticle(m, r, top, length, girth):
    """An icicle of rust. Hangs straight down whatever it hangs from."""
    n = 3 if length < 0.10 else 4 if length < 0.2 else 6
    seed, tone = r.uniform(0, 90), r.uniform(-0.12, 0.12)
    path, radii, cols = [top + UP * girth * 0.8], [girth * 1.9], [(0.075, 0.032, 0.016)]
    for i in range(1, n):
        t = i / n
        path.append(top - UP * length * t + Vector((wobble((t, seed, 0), 2, 1), wobble((t, seed, 0), 2, 9), 0)) * length * 0.07)
        radii.append(girth * (1.0 - 0.72 * t) * r.uniform(0.70, 1.40))
        cols.append(ramp(t + tone, (0, (0.090, 0.036, 0.016)), (0.45, (0.065, 0.027, 0.014)), (0.8, (0.150, 0.062, 0.024)), (1, (0.30, 0.165, 0.070))))
    m.pipe(path + [top - UP * length], radii + [0], cols + [(0.34, 0.20, 0.09)], 4)


def barnacle(m, r, at, normal, size, big=False):
    sides = 8 if big else 6
    turn = r.uniform(0, TAU)
    q = frame(at - Vector(normal) * size * 0.12, normal, turn, size)
    shell = mix((0.40, 0.375, 0.325), (0.56, 0.52, 0.44), r.random())
    height = r.uniform(0.65, 1.05)
    lip = [q @ Vector((math.cos(TAU * k / sides) * 0.50, math.sin(TAU * k / sides) * 0.50, height * (1.0 if k % 2 else 0.86))) for k in range(sides)]
    foot = [q @ Vector((math.cos(TAU * k / sides) * (1.08 if k % 2 else 0.90), math.sin(TAU * k / sides) * (1.08 if k % 2 else 0.90), 0)) for k in range(sides)]
    m.skin([foot, lip, [q @ Vector((0, 0, height * 0.35))]], [mix(shell, (0.12, 0.10, 0.08), 0.45), shell, (0.015, 0.015, 0.018)])


def scab(m, r, at, normal, along, size, colour):
    """A flake of corrosion or lime lifting off the iron."""
    n = Vector(normal).normalized()
    u = (Vector(along) - n * n.dot(along)).normalized()
    v = n.cross(u)
    rim = []
    for k in range(5):
        a, rr = TAU * k / 5 + r.uniform(-0.3, 0.3), size * r.uniform(0.6, 1.25)
        rim.append(at + (u * math.cos(a) * 1.9 + v * math.sin(a) * 0.75) * rr + n * size * r.uniform(0.0, 0.16))
    under = [p.lerp(at, 0.15) - n * size * 0.35 for p in rim]
    m.skin([under, rim, [at + n * size * r.uniform(0.18, 0.40) + u * size * r.uniform(-0.6, 0.6)]], [mix(colour, (0, 0, 0), 0.6), mix(colour, (0.33, 0.17, 0.075), 0.35), colour])


def hair(m, r, at, axis, height, colour, power, count=9):
    """A tuft of hydroids: bare threads, each with a lit bud."""
    q = frame(at, axis, r.uniform(0, TAU))
    for i in range(count):
        a, lean = TAU * i / count + r.uniform(-0.3, 0.3), r.uniform(0.10, 0.75)
        h = height * r.uniform(0.6, 1.1)
        d = Vector((math.cos(a), math.sin(a), 0))
        tip = d * h * math.sin(lean) + UP * h * math.cos(lean)
        path = [d * height * 0.03, d * h * 0.30 * math.sin(lean) + UP * h * 0.55, tip * 0.90, tip]
        g = height * 0.0085 + 0.0006
        m.pipe([q @ p for p in path], [g * 1.3, g, g * 1.7, 0], [mix(colour, (0.10, 0.08, 0.05), 0.85), (*mix(colour, (0.20, 0.18, 0.13), 0.5)[:3], power * 0.25), (*colour, power), (*mix(colour, (1, 1, 1), 0.3)[:3], power)], 3)


def beard(m, r, a, b, length, colour, power, count=12):
    """Threads hanging side by side, longest in the middle, faintly lit towards their ends."""
    drift = Vector((r.uniform(-0.12, 0.12), r.uniform(-0.12, 0.12), 0))
    for i in range(count):
        t = (i + r.random()) / count
        l = length * (0.35 + 0.65 * math.sin(math.pi * t)) * r.uniform(0.55, 1.1)
        top = a.lerp(b, t)
        g = 0.0016 + 0.010 * l
        m.pipe([top, top - UP * l * 0.55 + drift * l * 0.5, top - UP * l + drift * l * 1.6], [g * 1.2, g, 0],
               [mix(colour, (0.13, 0.11, 0.07), 0.85), (*mix(colour, (0.20, 0.20, 0.15), 0.6)[:3], power * 0.25), (*colour, power)], 3)


def fern(m, r, at, axis, height, colour, power, fronds=3):
    """Feather hydroids: curved stems with paired side twigs."""
    q = frame(at, axis, r.uniform(0, TAU))
    for f in range(fronds):
        a = TAU * f / fronds + r.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        h = height * r.uniform(0.65, 1.0)
        stem = bezier((0, 0, 0), d * h * 0.08 + UP * h * 0.65, d * h * r.uniform(0.35, 0.7) + UP * h * 0.95, 7)
        g = height * 0.010 + 0.0006
        wood = mix(colour, (0.12, 0.085, 0.045), 0.7)
        m.pipe([q @ p for p in stem], [g * (1.3 - j / 7) for j in range(7)] + [0], [mix(wood, colour, j / 10) for j in range(7)] + [(*colour, power)], 3)
        across = Vector((-d.y, d.x, 0))
        for j in range(1, 7):
            along = (stem[j + 1] - stem[j]).normalized()
            reach = h * 0.27 * math.sin(math.pi * (j + 0.9) / 8.4)
            for s in (-1, 1):
                root = q @ (stem[j] + along * h * 0.03 * s)
                tip = q @ (stem[j] + across * s * reach + along * reach * 0.95 + d * reach * 0.25)
                w = (q.to_3x3() @ along) * g * 1.7
                t = (q.to_3x3() @ d) * g * 1.2
                corners = [root - w, root + t, root + w]
                if (corners[1] - corners[0]).cross(corners[2] - corners[0]).dot(tip - root) < 0:
                    corners.reverse()
                base = m.ring(corners, (*mix(wood, colour, 0.5)[:3], power * 0.2))
                m.bridge(base, m.ring([tip], (*mix(colour, (1, 1, 1), 0.15)[:3], power)))


def pipes(m, r, at, axis, height, colour, power=0.0, count=4):
    """Tube sponges, open at the top, a faint light inside."""
    q = frame(at, axis, r.uniform(0, TAU))
    for i in range(count):
        a = TAU * i / count + r.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0)) * (0.0 if i == 0 else 1.0)
        h = height * (1.0 if i == 0 else r.uniform(0.45, 0.85))
        g = height * 0.105 * r.uniform(0.85, 1.2)
        path = bezier(d * g * 0.9, d * (g * 1.6 + h * 0.10) + UP * h * 0.5, d * (g * 1.8 + h * 0.20) + UP * h, 4)
        path += [path[-1] - UP * g * 0.15, path[-1] - UP * h * 0.28]
        low, high = mix(colour, (0.10, 0.08, 0.06), 0.65), mix(colour, (0.80, 0.76, 0.64), 0.18)
        m.pipe([q @ p for p in path], [g * 0.62, g * 0.92, g * 1.10, g * 0.95, g * 1.08, g * 0.74, 0],
               [low, mix(low, colour, 0.45), mix(low, colour, 0.85), colour, high, (*mix(colour, (0.05, 0.04, 0.05), 0.3)[:3], power), (*mix(colour, (0.02, 0.02, 0.02), 0.5)[:3], power)], 7,
               wave=lambda i2, k: 1 + 0.07 * math.sin(k * 2.2 + i2 * 1.4))


def brittle_star(m, r, at, normal, size, colour=(0.62, 0.20, 0.09)):
    """Five thin arms wound around whatever is there."""
    q = frame(at, normal, r.uniform(0, TAU))
    part = Mesh()
    part.blob((0, 0, size * 0.05), size * 0.15, lambda t: mix(colour, (0.85, 0.60, 0.40), t), 10, 4, 0.45)
    for i in range(5):
        a, curl = TAU * i / 5, r.uniform(-1.3, 1.3)
        pts = []
        for j in range(8):
            t = j / 7
            b = a + curl * t * t
            pts.append(Vector((math.cos(b), math.sin(b), 0)) * size * (0.10 + 0.95 * t) + UP * size * (0.045 + 0.10 * math.sin(t * 4 + i) * t))
        part.pipe(pts, [size * 0.042 * (1 - 0.75 * j / 7) for j in range(7)] + [0], [mix(colour, (0.90, 0.66, 0.46), 0.75 * (j % 2)) for j in range(8)], 3)
    m.add(part, q)


def cushion(m, r, at, normal, size, colour, light=None, power=0.0):
    """A lump of encrusting sponge, folded like bread dough; some have pores that shine."""
    seed, n = r.uniform(0, 60), 9
    shape = lambda a, u: 1 + 0.75 * wobble((math.cos(a) * u, math.sin(a) * u, seed), 1.6)
    part = Mesh()
    prof = [(1.05, -0.06), (0.95, 0.14), (0.62, 0.32), (0.26, 0.30), (0, 0.24)]
    rings, cols = [], []
    for j, (rr, z) in enumerate(prof):
        ks = range(n) if rr else (0,)
        rings.append([Vector((math.cos(TAU * k / n) * rr * shape(TAU * k / n, rr), math.sin(TAU * k / n) * rr * shape(TAU * k / n, rr), z * shape(TAU * k / n + 2, 1.3))) * size for k in ks])
        base = mix(colour, (0.04, 0.04, 0.04), 0.6 - 0.16 * j)
        cols.append([(*mix(base, light, 0.7)[:3], power) if light and 1 < j and (k + j) % 3 == 0 else mix(base, (0.40, 0.38, 0.31), 0.45 * r.random()) for k in ks])
    part.skin(rings, cols)
    m.add(part, frame(at, normal, r.uniform(0, TAU)))


def growth(m, r):
    """Everything alive. Settles by bearing (busy), clings to the posts and keeps low in front of the main window."""
    def settle(n, near_post=0.7):
        """n places (side, t, bearing, density), thicker where it is busy and close to the posts."""
        made = 0
        while made < n:
            s, t = r.randrange(16), r.random()
            deg = degrees(on(s, t, 1))
            if s == TORN and 0.10 < t < 0.88:
                continue
            crowd = busy(deg) * (1 - near_post + near_post * abs(2 * t - 1) ** 1.6)
            if r.random() < crowd:
                made += 1
                yield s, t, deg, busy(deg)

    # Rust icicles: under both rails, off the toe plate and off the brackets.
    for s, t, deg, b in settle(42, 0.4):
        upper = r.random() < 0.62
        count = r.randint(2, 5)
        for i in range(count):
            u = min(0.99, max(0.01, t + (i - count / 2) * r.uniform(0.008, 0.013)))
            length = r.uniform(0.02, 0.08) + 0.24 * b * r.random() ** 2.2
            length *= 0.35 + 0.65 * clear(deg)
            rusticle(m, r, rail_at(s, u, (TOP - 0.020) if upper else (MID - 0.014)), length, 0.0050 + 0.018 * length + 0.003 * r.random())
    for _ in range(54):
        s, t = r.randrange(16), r.random()
        length = r.uniform(0.05, 0.13) + 0.30 * r.random() ** 3
        rusticle(m, r, bend(on(s, t, OUTER - 0.006, DECK - 0.083)), length, 0.010 + 0.030 * length)
    for k in range(16):
        out = corner(k, 1)
        rusticle(m, r, out * r.uniform(5.75, 6.25) + UP * (DECK - 0.13), r.uniform(0.08, 0.24), 0.014)

    # Flakes of rust and lime.
    for s, t, deg, b in settle(105, 0.35):
        out, along = outward(s), (on(s, 1, 1) - on(s, 0, 1)).normalized()
        a = r.uniform(-1.3, 1.6)
        n = UP * math.cos(a) - out * math.sin(a)
        z, radius = (TOP, 0.0225) if r.random() < 0.65 else (MID, 0.0155)
        colour = r.choice(((0.055, 0.030, 0.020), (0.115, 0.050, 0.022), (0.030, 0.026, 0.024), (0.24, 0.225, 0.18), (0.040, 0.085, 0.070)))
        p = rail_at(s, t, z)
        scab(m, r, p + n * skin_of(p, n, radius) * 0.95, n, along, r.uniform(0.010, 0.024), colour)

    # Barnacles in colonies.
    for s, t, deg, b in settle(39, 0.55):
        where = r.random()
        side = (on(s, 1, 1) - on(s, 0, 1)).normalized()
        out = outward(s)
        for i in range(r.randint(4, 10)):
            size = r.uniform(0.008, 0.016) if i else r.uniform(0.016, 0.025)
            if where < 0.52:      # on the hand rail
                a = r.gauss(0.2, 0.75)
                n = (UP * math.cos(a) - out * math.sin(a)).normalized()
                p = rail_at(s, min(0.98, max(0.02, t + r.gauss(0, 0.018))), TOP)
                p += n * skin_of(p, n, 0.0225) * 0.96
            elif where < 0.80:    # on the nearest post
                k = s if t < 0.5 else s + 1
                a = r.uniform(0, TAU)
                n = Vector((math.cos(a), math.sin(a), r.uniform(-0.1, 0.3))).normalized()
                p = corner(k, RAIL_R, DECK + abs(r.gauss(0.10, 0.14)) + 0.06)
                if k == TORN:
                    continue
                p += Vector((n.x, n.y, 0)) * skin_of(p, n, 0.026)
            else:                 # on the toe plate
                n = (UP * 0.75 - out * r.uniform(0, 0.8)).normalized()
                p = bend(on(s, min(0.98, max(0.02, t + r.gauss(0, 0.02))), OUTER - 0.008, DECK + 0.028))
            barnacle(m, r, p, n, size, i == 0)

    # Hydroids.
    for i, (s, t, deg, b) in enumerate(settle(40, 0.55)):
        free = clear(deg)
        colour, power = r.choice((GREEN, CYAN, CYAN, VIOLET)), r.uniform(0.55, 1.0)
        spot = r.random()
        if spot < 0.45:
            at, axis = rail_at(s, t, TOP + 0.018), (UP - outward(s) * r.uniform(-0.6, 0.5)).normalized()
            height = (0.045 + 0.12 * b * r.uniform(0.5, 1.0)) * (0.45 + 0.55 * free)
        elif spot < 0.62:
            at, axis = rail_at(s, t, MID + 0.012), (UP - outward(s) * r.uniform(-0.5, 0.8)).normalized()
            height = 0.05 + 0.11 * b
        else:
            at, axis = bend(on(s, t, OUTER - 0.02, DECK + 0.02)), (UP - outward(s) * r.uniform(0, 0.5)).normalized()
            height = (0.10 + 0.20 * b * r.uniform(0.5, 1.0)) * (0.55 + 0.45 * free)
        if i % 2:
            hair(m, r, at, axis, height, colour, power, 9 + int(4 * r.random()))
        else:
            fern(m, r, at, axis, height * 1.15, colour, power, 2)

    # Beards of fine colonies trailing from the rails and the rope.
    for s, t, deg, b in settle(24, 0.35):
        z = TOP - 0.016 if r.random() < 0.7 else MID - 0.010
        beard(m, r, rail_at(s, max(0.06, t - 0.05), z), rail_at(s, min(0.94, t + 0.05), z), (0.05 + 0.20 * b * r.uniform(0.6, 1.0)) * (0.4 + 0.6 * clear(deg)), r.choice((CYAN, GREEN, BLUE, VIOLET)), r.uniform(0.5, 0.85))
    a, b = ROPE_ENDS
    for t in (0.24, 0.62):
        hang = lambda q: a.lerp(b, q) - UP * (0.30 * (1 - (2 * q - 1) ** 2) + 0.004)
        beard(m, r, hang(t - 0.05), hang(t + 0.05), 0.13, CYAN, 0.6, 9)

    # Cushions of encrusting sponge wrapped over posts, rails and toe plate.
    tones = ((0.27, 0.15, 0.06), (0.12, 0.055, 0.10), (0.26, 0.23, 0.15), (0.05, 0.13, 0.125), (0.19, 0.11, 0.085))
    for i, (s, t, deg, b) in enumerate(settle(26, 0.8)):
        k = s if t < 0.5 else s + 1
        size = (0.030 + 0.045 * b * r.random()) * (0.6 + 0.4 * clear(deg))
        if i % 3 == 0:
            at, n = rail_at(s, t, TOP + 0.012), (UP - outward(s) * r.uniform(-0.3, 0.9)).normalized()
            size *= 0.75
        elif i % 3 == 1 and k != TORN:
            a = r.uniform(0, TAU)
            n = Vector((math.cos(a), math.sin(a), 0.15)).normalized()
            at = corner(k, RAIL_R, DECK + r.uniform(0.05, 0.62)) + n * 0.018
        else:
            at, n = bend(on(s, t, OUTER - 0.03, DECK + 0.004)), UP
        cushion(m, r, at, n, size, r.choice(tones), r.choice((CYAN, GREEN, VIOLET)) if i % 2 == 0 else None, r.uniform(0.5, 0.8))

    # Set pieces. (bearing, height above the deck, inwards, what)
    def stand(deg, radius):
        s = int(((deg - 11.25) % 360) // 22.5)
        t = ((deg - 11.25) % 22.5) / 22.5
        t = math.tan(math.radians(22.5 * t - 11.25)) / (2 * math.tan(math.radians(11.25))) + 0.5
        return s, t, on(s, t, radius)

    # Bamboo corals frame the main view like curtains drawn back; a third stands behind.
    for deg, z, height, radius, glow, seed, tilt in ((126.5, MID + 0.004, 1.25, 0.022, (*BLUE, 1.0), 27, -0.05), (30.5, DECK + 0.02, 1.62, 0.025, (*CYAN, 1.0), 4, 0.10), (303.0, MID + 0.004, 1.15, 0.020, (*VIOLET, 1.0), 9, 0.0)):
        s, t, p = stand(deg, RAIL_R)
        out = outward(s)
        side = (on(s, 0, 1) - on(s, 1, 1)).normalized()       # x to the right as seen from the room
        turn = Matrix((side, out, UP)).transposed().to_4x4()
        q = Matrix.Translation(p + UP * z) @ turn @ Matrix.Rotation(-tilt, 4, "Y") @ Matrix.Rotation(-0.10, 4, "X")
        m.add(bamboo(random.Random(seed), height, radius, depth=5 if seed == 27 else 4, flat=0.40, glow=glow, sides=5, prune=0.2 if seed == 27 else 0.1), q)
        cushion(m, r, p + UP * (z - 0.004), UP, 0.052, mix((0.60, 0.57, 0.49), SILT, 0.4)[:3])

    for deg, radius, z, size, skin, glow, power in (
            (118.5, 6.40, DECK + 0.02, 0.17, (0.24, 0.085, 0.26), VIOLET, 0.65), (131.0, 6.36, TOP + 0.015, 0.105, (0.07, 0.20, 0.17), GREEN, 0.7), (140.0, 6.40, DECK + 0.02, 0.20, (0.36, 0.13, 0.08), ROSE, 0.5),
            (57.4, 6.40, DECK + 0.02, 0.15, (0.07, 0.20, 0.17), GREEN, 0.65), (36.5, 6.40, DECK + 0.02, 0.19, (0.24, 0.085, 0.26), VIOLET, 0.6), (24.0, 6.36, TOP + 0.015, 0.10, (0.07, 0.17, 0.22), CYAN, 0.7),
            (76.5, 6.41, DECK + 0.02, 0.085, (0.07, 0.17, 0.22), CYAN, 0.6), (104.0, 6.41, DECK + 0.02, 0.095, (0.24, 0.085, 0.26), VIOLET, 0.6),
            (217.0, 6.40, DECK + 0.02, 0.18, (0.36, 0.13, 0.08), ROSE, 0.5), (308.0, 6.36, TOP + 0.015, 0.11, (0.07, 0.20, 0.17), GREEN, 0.6)):
        _, _, p = stand(deg, radius)
        inwards = -Vector((p.x, p.y, 0)).normalized()
        m.add(anemone(r, size, (10, 8), skin, glow, power, 8, 3), frame(bend(p + UP * z), (UP + inwards * 0.28).normalized(), r.uniform(0, TAU)))

    for deg, z, size, colour, power in ((123.0, TOP, 0.17, (0.62, 0.50, 0.26), 0.35), (135.5, DECK, 0.34, (0.52, 0.56, 0.52), 0.45), (147.5, MID, 0.15, (0.55, 0.28, 0.12), 0.3), (55.0, TOP, 0.10, (0.62, 0.50, 0.26), 0.35), (31.5, TOP, 0.16, (0.45, 0.20, 0.36), 0.45),
                                        (14.0, DECK, 0.30, (0.62, 0.50, 0.26), 0.3), (206.0, DECK, 0.33, (0.55, 0.28, 0.12), 0.35), (262.0, TOP, 0.13, (0.45, 0.20, 0.36), 0.4), (299.0, DECK, 0.36, (0.62, 0.50, 0.26), 0.35), (345.0, TOP, 0.12, (0.52, 0.56, 0.52), 0.4)):
        _, _, p = stand(deg, RAIL_R + (0.05 if z == DECK else 0))
        inwards = -Vector((p.x, p.y, 0)).normalized()
        pipes(m, r, bend(p + UP * (z + 0.01)), (UP + inwards * r.uniform(-0.1, 0.45)).normalized(), size, colour, power, r.randint(3, 4))

    for deg, z, height, around, rows in ((121.5, DECK, 0.40, 8, 6), (43.0, DECK, 0.30, 7, 5)):
        _, _, p = stand(deg, 6.38)
        m.add(basket(height, height * 0.155, around, rows, (0.05, 0.03)), Matrix.Translation(bend(p + UP * (z + 0.012))))

    for deg, radius, size in ((96.0, 6.27, 0.12), (142.5, 6.20, 0.15)):
        _, _, p = stand(deg, radius)
        brittle_star(m, r, p + UP * (DECK + 0.002), UP, size)

    # Chalk tubes of small worms, scribbled over posts and rails.
    for k in (0, 1, 4, 5, 6, 9, 13):
        a, z = r.uniform(0, TAU), r.uniform(0.10, 0.40)
        if k == TORN:
            continue
        pts = []
        for j in range(9):
            a += r.uniform(-0.2, 0.9)
            z += r.uniform(-0.012, 0.030)
            pts.append(corner(k, RAIL_R + 0.0, DECK + z) + Vector((math.cos(a), math.sin(a), 0)) * 0.034)
        m.pipe(pts, [0.0035 + 0.0004 * j for j in range(9)], [mix((0.50, 0.46, 0.38), (0.34, 0.30, 0.24), j % 2) for j in range(9)], 4)


# ---------------------------------------------------------------- colour

def weather(c, p, n):
    """Resolve the IRON and STONE marks; dust everything that faces up."""
    if c[3] == IRON[3]:
        c = mix((0.024, 0.023, 0.023), (0.060, 0.042, 0.032), 0.5 + 0.9 * wobble(p, 13, 1, 2))          # black scale
        c = mix(c, (0.034, 0.105, 0.092), 0.85 * smooth(-0.04, 0.24, wobble(p, 4.7, 8, 3)))              # what is left of the sea-green enamel
        c = mix(c, (0.135, 0.058, 0.026), 0.8 * smooth(0.02, 0.42, wobble(p, 6.5, 3, 3)))               # rust
        c = mix(c, (0.27, 0.135, 0.058), 0.6 * smooth(0.25, 0.6, wobble(p, 16.0, 6, 2)))
        if p.z > DECK + 0.02:
            living = ramp(0.5 + 1.1 * wobble(p, 7.5, 14, 2), (0, (0.105, 0.082, 0.052)), (0.38, (0.050, 0.028, 0.030)), (0.66, (0.165, 0.158, 0.125)), (1, (0.030, 0.085, 0.070)))
            c = mix(c, living, 0.80 * crust(p))
        dust = smooth(0.60, 1.0, n.z + 0.5 * wobble(p, 12, 4))
        c = mix(c, (0.18, 0.172, 0.145), 0.42 * dust)
        return mix((0, 0, 0), c, 0.86 + 0.55 * wobble(p, 31, 9))
    if c[3] == STONE[3]:
        c = mix((0.115, 0.118, 0.115), (0.205, 0.198, 0.178), 0.5 + 0.8 * wobble(p, 2.2, 5, 3))
        c = mix(c, (0.060, 0.085, 0.080), 0.7 * smooth(0.0, 0.45, wobble(p, 1.3, 2, 2)))
        k = away((degrees(p) - 11.25) % 22.5, 0)                                                   # rust weeps from the brackets
        c = mix(c, (0.23, 0.092, 0.032), 0.75 * smooth(1.9, 0.2, k + 0.8 * wobble((p.x, p.y, p.z * 0.4), 3, 7)) * smooth(-3.6, -1.2, p.z))
        return mix(c, (0.36, 0.34, 0.29), 0.5 * smooth(0.25, 0.6, wobble(p, 3.3, 12, 2)))
    if c[3] == 0:      # a mottled skin, so that living things do not look like wax
        return mix((0, 0, 0), c, 0.86 + 0.6 * wobble(p, 43, 21))
    return c


def build():
    r = random.Random(1897)
    iron, life, stone = Mesh(), Mesh(), Mesh()
    deck(iron, r)
    for k in range(16):
        bracket(iron, k)
    railing(iron, r)
    iron.v = [bend(p) for p in iron.v]
    rope(life, r)
    growth(life, random.Random(11))
    tower(stone, r)
    obs = [iron.object("gallery_iron", 42, weather), life.object("gallery_growth", 125, weather), stone.object("gallery_tower", 30, weather)]
    occlude(obs, 0.75, 0.16)
    return obs
