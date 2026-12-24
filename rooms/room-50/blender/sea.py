"""
What the window looks out on: a village on the sea floor, 2,512 metres down.

From across the room it is any snowy village on a Christmas card. Closer up the
cottages are upturned boats, the chimneys are black smokers, the street lamps
are anglerfish and the firs are Christmas tree worms.
"""
import inspect
import math

import numpy as np
from scipy.ndimage import map_coordinates

import architecture as arc
import kit as k
from furniture import thicken
from kit import TAU, Geo, add, ball, box, circle, grid, lathe, move, plate, rot, scale, surface, tube

INSTANCES = {"worm": [], "lampfish": [], "smoke": [], "glow": []}
rng = np.random.default_rng(1912)
WOODS = ["#5b3a26", "#6b2f22", "#3f4a4c", "#4a3324", "#5a4a30", "#2f4750"]
SNOW = k.srgb("#eef3fb")
WARM = k.srgb("#ffc46b")


def smooth(a, b, t):
    q = np.clip((np.asarray(t, float) - a) / (b - a), 0, 1)
    return q * q * (3 - 2 * q)


def field(seed):
    n = np.random.default_rng(seed).uniform(-1, 1, (64, 64))

    def at(x, y):
        x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
        return map_coordinates(n, [x.ravel() % 64, y.ravel() % 64], order=3, mode="grid-wrap").reshape(x.shape)
    return at


BIG, MID, FINE = field(1), field(2), field(3)


def path_x(y):
    d = np.asarray(y, float) - arc.L
    return 1.5 * np.sin(d * .165 + .2) * smooth(3, 12, d) - .02 * d * smooth(20, 40, d)


def ground(x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    d = y - arc.L
    h = -.46 - .95 * smooth(.5, 9, d) + 5.4 * smooth(9, 52, d)
    h = h + 8 * smooth(5, 46, np.abs(x)) * (.45 + .55 * smooth(0, 24, d))
    h = h + 16 * smooth(50, 92, d) * (.65 + .35 * BIG(x / 17 + 5, y / 17))
    h = h + .60 * BIG(x / 8, y / 8) * smooth(2, 12, d) + .17 * MID(x / 2.4, y / 2.4) + .035 * FINE(x / .7, y / .7)
    lane = np.abs(x - path_x(y))
    return h - .20 * np.exp(-(lane / .62) ** 2) * smooth(2, 7, d) * (1 - smooth(38, 42, d))


def lit(name, parts, group="village"):
    """Adds painted geometry. `parts` are (geo, colour) pairs."""
    tint = np.concatenate([np.broadcast_to(np.asarray(c, float), (len(g.v), 3)) for g, c in parts])
    return add(name, Geo.join([g for g, _ in parts]), MAT["sea"], lit="vertex", group=group, atlas="sea", angle=48, tint=tint)


def glow(name, parts, group="village"):
    tint = np.concatenate([np.broadcast_to(np.asarray(c, float), (len(g.v), 3)) for g, c in parts])
    return add(name, Geo.join([g for g, _ in parts]), MAT["glow"], lit=None, group=group, atlas="sea", tint=tint)


MAT = {}


def terrain():
    nu, nv = 176, 156
    t = np.linspace(-1, 1, nu + 1)
    x = 62 * np.sinh(2.6 * t) / math.sinh(2.6)
    s = np.linspace(0, 1, nv + 1)
    y = 2.4 + 104 * (np.exp(2.3 * s) - 1) / (math.exp(2.3) - 1)
    y = np.concatenate([2.4 - .2 * np.arange(1, 22)[::-1] ** 1.45, y])      # a strip beside the room, for the portholes
    X, Y = np.meshgrid(x, y, indexing="ij")
    Z = ground(X, Y)
    g = grid(np.stack([X, Y, Z], -1))
    lane = np.abs(g.v[:, 0] - path_x(g.v[:, 1]))
    path = np.exp(-(lane / .55) ** 4) * smooth(5, 9, g.v[:, 1]) * (1 - smooth(40, 44, g.v[:, 1]))
    tint = SNOW + (k.srgb("#c9cfd8") - SNOW) * (path * .55)[:, None]
    ob = add("snowfield", g, MAT["sea"], lit="vertex", group="village", atlas="sea", angle=180, tint=tint)
    return ob


# -------------------------------------------------------------------- cottages

HALF = 2.15


def hull(u, a, puff=0.0):
    """An upturned boat: u runs from the flat stern (0) to the bow (1), a over the top from rail to rail."""
    s = 2 * u - 1
    beam = 1.24 * np.where(s > -.2, (1 - np.clip((s + .2) / 1.2, 0, 1) ** 2.5) ** .72, 1 - .10 * (s + .2) ** 2)
    rail = .90 + .16 * np.clip(s, 0, 1) ** 2
    rise = 1.34 - .22 * np.clip(s, 0, 1) ** 2.2
    lap = (a / TAU * 2 * 13) % 1.0                                      # clinker planks
    side = np.where(a < TAU / 4, 1 - lap, lap)
    w = 1 + .040 * side + puff
    y = beam * np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .78 * w
    z = rail + rise * np.abs(np.sin(a)) ** .88 * w + .10 * np.exp(-((a - TAU / 4) / .05) ** 2)
    x = HALF * s + .34 * np.clip(s, 0, 1) ** 3 * (1 - np.abs(np.sin(a)))
    return x, y, z


def cottage(x, y, turn, size, seed, chimney=True, church=False):
    r = np.random.default_rng(seed)
    z = float(ground(x, y)) - .12
    H = move(x, y, z) @ rot("z", turn) @ scale(size)                     # the stern looks along local -X
    wood = k.srgb(WOODS[seed % len(WOODS)]) * r.uniform(.85, 1.15)
    parts, lights = [], []

    roof = surface(lambda u, v: hull(u, v), 26, 52, (0, 1), (.0, TAU / 2))
    shell = thicken(k.clean(roof, 1e-4), .04)
    half = len(roof.v) if len(shell.v) else 0
    strake = np.round((np.arctan2(np.maximum(shell.v[:, 2] - .95, 0) * .92, np.abs(shell.v[:, 1]) + 1e-6)) / (TAU / 4) * 6.5).astype(int)
    planks = (.62 + .62 * r.random(16))[strake % 16]
    parts.append((shell.at(H), wood[None] * planks[:, None]))
    # stern board
    a = np.linspace(.0, TAU / 2, 30)
    hx, hy, hz = hull(np.zeros(30), a)
    board = plate(np.stack([hy, hz], 1), .06, .0)
    S = H @ k.frame((-HALF + .10, 0, 0), (0, -1, 0), (0, 0, 1), (-1, 0, 0))
    parts.append((board.at(S), wood * 1.12))
    # snow on the keel
    def drift(u, v):
        a = TAU / 4 + (v - .5) * 2 * 1.12
        w = np.clip(1 - np.abs(2 * v - 1) ** 3.2, 0, 1) ** .6 * np.clip(1 - np.abs(2 * u - 1) ** 9, 0, 1) ** .5
        px, py, pz = hull(.0 + u * .985, a)
        bump = 1 + .22 * np.sin(u * 17 + seed) + .15 * np.sin(v * 9 + u * 7)
        return px - .05 * (1 - u) * w, py * (1 + .05 * w), pz - .02 + .19 * w * bump
    cap = k.outward(k.clean(surface(drift, 30, 16), 1e-4))
    parts.append((cap.at(H), SNOW))
    # low walls of coral rock
    q = np.linspace(0, TAU, 49)
    P = np.stack([np.stack([1.86 * np.sign(np.cos(q)) * np.abs(np.cos(q)) ** .35 * f - .12, 1.02 * np.sign(np.sin(q)) * np.abs(np.sin(q)) ** .35 * f, np.full(49, h)], 1) for h, f in ((-.4, 1.08), (.0, 1.05), (.5, 1.0), (1.05, .98))])
    walls = grid(P[:, ::-1], wrap_v=True)
    parts.append((walls.at(H), k.srgb("#8d8478") * r.uniform(.8, 1.1)))
    # drifts against the walls
    ring = tube(np.stack([1.92 * np.sign(np.cos(q[:-1])) * np.abs(np.cos(q[:-1])) ** .4 - .12, 1.08 * np.sign(np.sin(q[:-1])) * np.abs(np.sin(q[:-1])) ** .4, .06 + .05 * np.sin(q[:-1] * 5 + seed)], 1), .19, 8, closed=True)
    parts.append((ring.at(H), SNOW))

    brass = k.srgb("#b98a3e")
    def porthole(T, rad, colour=WARM):
        parts.append((lathe([(rad, -.02), (rad + .055, -.01), (rad + .06, .035), (rad + .03, .06), (rad, .05)], 20).at(T), brass * .8))
        lights.append((Geo(np.append(circle(rad * 1.02, 20), np.full((20, 1), .02), 1), [tuple(range(20))]).at(T), colour))
        bars = [box(.022, rad * 2, .02, 0).at(T, move(0, 0, .02)), box(rad * 2, .022, .02, 0).at(T, move(0, 0, .02))]
        parts.append((Geo.join(bars), brass * .35))
    for s in (-1, 1):
        for px in (-1.05, .15) if not church else (-1.2, -.3, .6):
            W = H @ k.frame((px, s * 1.015, .56), (s * -1, 0, 0), (0, 0, 1), (0, s, 0))
            porthole(W, .20)
    F = H @ k.frame((-HALF + .04, 0, 0), (0, -1, 0), (0, 0, 1), (-1, 0, 0))     # the front
    porthole(F @ move(0, 1.62, 0), .23 if not church else .40)
    door = np.concatenate([[(-.31, .0), (.31, .0)], np.stack([.31 * np.cos(np.linspace(0, TAU / 2, 12)), .78 + .31 * np.sin(np.linspace(0, TAU / 2, 12))], 1)])
    parts.append((plate(door * (1.22, 1.06), .05, .0).at(F, move(0, 0, .02)), wood * .55))
    parts.append((plate(door, .06, .0).at(F, move(0, 0, .035)), k.srgb(["#8c1d1f", "#1d5a4a", "#24466b", "#9a6a22"][seed % 4])))
    lights.append((plate(circle(.10, 14, x=0, y=.86), .01).at(F, move(0, 0, .098)), WARM))
    q = np.linspace(0, TAU, 18, endpoint=False)
    parts.append((tube(np.stack([.145 * np.cos(q), .56 + .145 * np.sin(q), 0 * q + .11], 1), .042, 7, closed=True).at(F), k.srgb("#1f5a34")))
    parts.append((ball(.045, 8, 6).at(F, move(0, .42, .14)), k.srgb("#c41d1d")))
    parts.append((box(.75, .5, .12, .03).at(F, rot("x", -90), move(0, -.28, -.02)), SNOW))
    # what a boat still has with her
    if seed % 2:
        q = np.linspace(0, TAU, 28, endpoint=False)
        for px in (-.45, .85):
            B = H @ k.frame((px, 1.06 * (-1 if seed % 4 == 1 else 1), .66), (1, 0, 0), (0, 0, 1), (0, -1 if seed % 4 == 1 else 1, 0))
            buoy = tube(np.stack([.20 * np.cos(q), .20 * np.sin(q), 0 * q + .05], 1), .055, 8, closed=True)
            band = (np.floor((np.arctan2(buoy.v[:, 1], buoy.v[:, 0]) / TAU + .5) * 8) % 2)[:, None]
            parts.append((buoy.at(B), k.srgb("#e9e4d8") * (1 - band) + k.srgb("#b3201c") * band))
    else:
        for s in (-1, 1):
            oar = tube([(s * .55, .15, 0), (s * -.30, 2.15, .02)], .022, 6) + plate(np.array([(-.065, 0), (.065, 0), (.075, .42), (0, .5), (-.075, .42)]), .02).at(move(s * -.30, 2.15, .01), rot("z", s * 23))
            parts.append((oar.at(F, move(0, 0, .07 + .02 * s)), k.srgb("#a07848")))
    # icicles
    for i in range(18):
        u = r.uniform(.05, .8)
        s = r.choice([-1, 1])
        ix, iy, iz = hull(np.array(u), np.array(.02 if s > 0 else TAU / 2 - .02))
        length = r.uniform(.08, .26)
        parts.append((lathe([(0, -length), (.012, -length * .5), (.022, 0)], 5).at(H, move(float(ix), float(iy) * 1.0, float(iz) + .01)), k.srgb("#d5e6f6")))
    if chimney:
        c = np.array([.55, .62 * (1 if seed % 2 else -1), 0])
        n = 14
        hgt = np.linspace(-.3, 3.35 + .35 * r.random(), n)
        rad = np.interp(hgt, [-.3, .5, 2.1, 3.6], [.42, .32, .22, .15])
        Q = []
        th = np.linspace(0, TAU, 13)
        for i in range(n):
            lump = 1 + .20 * np.sin(th * 3 + i * 1.7) + .13 * np.sin(th * 5 - i * 2.3) + r.normal(0, .02, 13)
            lump[-1] = lump[0]
            Q.append(np.stack([c[0] + rad[i] * lump * np.cos(th) + .05 * math.sin(i * .9), c[1] + rad[i] * lump * np.sin(th) + .05 * math.cos(i * 1.3), np.full(13, hgt[i])], 1))
        stack = grid(np.array(Q)[:, ::-1], wrap_v=True)
        parts.append((stack.at(H), k.srgb("#2b2624")))
        parts.append((tube(np.stack([Q[-1][:-1, 0], Q[-1][:-1, 1], Q[-1][:-1, 2]], 1), .045, 6, closed=True).at(H), k.srgb("#4a3a32")))
        top = (H @ np.array([*Q[-1][:-1].mean(0), 1]))[:3]
        lights.append((Geo(Q[-1][:-1] - (0, 0, .03), [tuple(range(12))]).at(H), k.srgb("#ff7a2a")))
        INSTANCES["smoke"].append([*top, size])
    lit("cottage", parts)
    glow("panes", lights)
    for px, py, pz, watts in ((-HALF - .75, 0, 1.0, 26), (-.4, 1.75, .6, 10), (-.4, -1.75, .6, 10)):
        LAMPS.append(((H @ np.array([px, py, pz, 1]))[:3], watts * size ** 2))
    return H


LAMPS = []


def chapel(x, y):
    """A steamer that went down stern first. The parish added the bell."""
    H = cottage(x - 2.3, y + 1.4, 68, 1.5, 3, chimney=False, church=True)
    z = float(ground(x, y)) - .5
    T = move(x + .9, y, z) @ rot("z", 180) @ rot("y", 5) @ rot("x", -4)
    t = np.linspace(0, 1, 40)
    a = np.linspace(0, TAU, 41)
    height = 8.4
    P = []
    for q in t:
        beam = 1.45 * (1 - q ** 2.1) ** .82 + .02
        deep = 1.75 * (1 - q ** 1.7) ** .9 + .03
        c, s = np.cos(a), np.sin(a)
        px = beam * np.sign(c) * np.abs(c) ** .72
        py = np.where(s > 0, deep * np.abs(s) ** .9, -deep * .42 * np.abs(s) ** .35)       # flat deck in front, keel behind
        flare = 1 + .05 * ((q * 14) % 1 > .5)
        P.append(np.stack([px * flare, -py + deep * .1 - 0 * px, np.full(41, q * height)], 1))
    bow = k.outward(grid(np.array(P), wrap_v=True))
    n = np.zeros_like(bow.v)
    colour = np.where((bow.v[:, 2] / height > .62)[:, None], k.srgb("#8d2f22"), k.srgb("#3a4a55"))
    band = np.abs(bow.v[:, 2] / height - .60) < .025
    colour = np.where(band[:, None], k.srgb("#e4e0d4"), colour)
    parts = [(bow.at(T), colour)]
    lights = []
    brass = k.srgb("#b98a3e")
    for level, row in enumerate(((-.62, 0, .62), (-.55, 0, .55), (-.32, .32), (0,))):
        h = 1.9 + level * 1.35
        q = h / height
        beam = 1.45 * (1 - q ** 2.1) ** .82
        deep = 1.75 * (1 - q ** 1.7) ** .9
        for px in row:
            front = T @ k.frame((px * beam * .95, deep * .42 * 1.05 + deep * .1, h), (-1, 0, 0), (0, 0, 1), (0, 1, 0))
            r = .20 if level else .24
            parts.append((lathe([(r, -.1), (r + .06, -.02), (r + .06, .05), (r, .06)], 18).at(front), brass))
            lights.append((Geo(np.append(circle(r * 1.02, 18), np.full((18, 1), .03), 1), [tuple(range(18))]).at(front), WARM))
    # an anchor where other chapels have a cross
    A = T @ move(0, .0, height - .12)
    ring = tube(np.append(circle(.13, 16), np.zeros((16, 1)), 1), .03, 6, closed=True).at(A, move(0, 0, 1.24), rot("x", 90))
    arm = np.linspace(-1.15, 1.15, 15)
    iron = k.srgb("#caa24a")
    parts += [(tube([(0, 0, 0), (0, 0, 1.12)], .042, 8).at(A), iron), (tube([(-.34, 0, .92), (.34, 0, .92)], .035, 8).at(A), iron), (ring, iron),
              (tube(np.stack([.42 * np.sin(arm), 0 * arm, .50 - .42 * np.cos(arm)], 1), .042, 8).at(A), iron)]
    parts.append((k.superball(3.6, 3.6, 1.1, .9, 24, 10).at(move(x + .9, y, z + .45)), SNOW))
    lit("chapel", parts)
    glow("chapel-panes", lights)
    LAMPS.append((np.array([x + .9, y - 3.4, z + 2.6]), 130))


# ------------------------------------------------------------- street lamps

def lampfish():
    """An anglerfish who has found steady work."""
    def body(p):
        x, y, z = p.T
        d = k.d_egg(p, (0, .02, .30), (.215, .27, .23))
        d = k.blend(d, k.d_egg(p, (0, -.13, .22), (.175, .15, .115)), .06)                    # the jaw
        gape = k.d_egg(p, (0, -.24, .315), (.165, .15, .055))
        d = k.carve(d, gape, .02)
        d = k.blend(d, k.d_limb(p, (0, .24, .30), (0, .42, .36), .085, .035), .05)              # tail
        tail = np.maximum(np.abs(x) - .012, np.hypot((y - .50) / 1.0, (z - .37) / 1.35) - .105)
        d = k.blend(d, tail, .03)
        m = np.stack([np.abs(x), y, z], 1)
        fin = np.maximum(np.abs((m - (.24, .08, .24)) @ k.unit(np.array([.3, .15, .95]))) - .011, np.linalg.norm(m - (.25, .08, .24), axis=1) - .10)
        d = k.blend(d, fin, .03)
        d = k.blend(d, k.d_egg(m, (.095, -.135, .44), (.052, .052, .052)), .02)                # eye sockets
        for q in range(2):
            d = k.blend(d, k.d_limb(m, (.07 + q * .07, .03 + q * .06, .02), (.06 + q * .06, .03 + q * .05, .16), .030, .02), .02)
        return d + .004 * np.sin(x * 60) * np.sin(y * 55) * np.sin(z * 58)
    g = k.cached("lampfish", lambda: k.reduce(k.sculpt(body, (-.38, -.40, -.02), (.38, .66, .62), .0155), 5200), inspect.getsource(body))
    skin, belly = k.srgb("#59463c"), k.srgb("#8b6e58")
    tint = skin + (belly - skin) * np.clip((.26 - g.v[:, 2]) * 6, 0, 1)[:, None]
    parts = [(g, tint)]
    teeth = []
    for s, zz, up in ((1, .255, 1), (-1, .365, -1)):
        for q in np.linspace(-1.15, 1.15, 11):
            tall = .052 * (1 - .25 * abs(q)) * (.7 + .3 * (int(q * 10) % 2))
            teeth.append(lathe([(.009, 0), (.005, tall * .6), (0, tall)], 5).at(move(.150 * math.sin(q), -.10 - .150 * math.cos(q), zz), rot("x", 0 if up > 0 else 180)))
    parts.append((Geo.join(teeth), k.srgb("#e9e2cf")))
    for s in (-1, 1):
        parts.append((ball(.046, 14, 10).at(move(s * .097, -.155, .447)), k.srgb("#e8e2c0")))
        parts.append((ball(.026, 12, 8).at(move(s * .101, -.184, .450)), k.srgb("#0a0a0a")))
        parts.append((k.superball(.105, .10, .035, 1, 12, 6).at(move(s * .097, -.150, .482), rot("y", s * 16), rot("x", 12)), skin * .8))   # weary lids
    q = np.linspace(0, 1, 26)
    rod = np.stack([0 * q, -.02 - .34 * np.clip(q - .72, 0, 1) ** 1.0 * 1.6 + .06 * np.sin(q * 3), .50 + 1.75 * np.sin(np.clip(q * 1.13, 0, 1) * TAU / 4) ** 1.0 - .10 * np.clip(q - .86, 0, 1) * 7], 1)
    parts.append((tube(rod, np.interp(q, [0, .1, 1], [.034, .021, .011]), 8), skin * .9))
    end = rod[-1]
    brass = k.srgb("#b98a3e")
    cage = [tube([(.055 * math.cos(b), .055 * math.sin(b), 0), (.072 * math.cos(b), .072 * math.sin(b), -.10), (.045 * math.cos(b), .045 * math.sin(b), -.19)], .006, 5) for b in np.arange(4) * TAU / 4 + .7]
    cap = lathe([(.0, .06), (.018, .05), (.03, .02), (.085, .0), (.085, -.012), (0, -.012)][::-1], 14)
    foot = lathe([(0, -.205), (.05, -.20), (.05, -.185), (0, -.185)], 14)
    E = move(*end) @ move(0, 0, -.06)
    parts.append((Geo.join(cage + [cap, foot]).at(E), brass))
    parts.append((lathe([(.09, .004), (.075, .032), (.035, .055), (0, .064)], 14).at(E), SNOW))
    lit("lampfish", parts, "lampfish")
    glow("lure", [(ball(.047, 14, 10).at(E, move(0, 0, -.095)), k.srgb("#ffe2a0"))], "lampfish")
    return (E @ np.array([0, 0, -.095, 1]))[:3]


# ------------------------------------------------------- Christmas tree worms

def worm():
    """Spirobranchus giganteus: a spiral of feathers that vanishes when startled."""
    turns, n = 6.2, 210
    v, f, w = [], [], []
    for i in range(n):
        t = i / (n - 1)
        a = turns * TAU * t
        rad = .40 * (1 - t) ** .82 + .025
        z = .16 + .84 * t
        d = np.array([math.cos(a), math.sin(a), 0])
        s = np.array([-math.sin(a), math.cos(a), 0])
        pts = [(.012, 0), (rad * .45, .035 + .02 * (1 - t)), (rad * .85, .0), (rad, -.045 * (1 - .5 * t))]
        wide = [.006, .018, .022, .001]
        base = len(v)
        for (q, dz), b in zip(pts, wide):
            b *= 1 - .45 * t
            v += [d * q + s * b + (0, 0, z + dz), d * q - s * b + (0, 0, z + dz)]
            w += [q / .425] * 2
        for j in range(3):
            m = base + j * 2
            f += [(m, m + 1, m + 3, m + 2)]
    g = Geo(np.array(v), f)
    stalk = tube([(0, 0, -.1), (0, 0, .5), (0, 0, 1.0)], [.075, .035, .008], 8)
    # white tips, as if it had snowed on them; the app paints the rest
    w = np.clip((np.array(w) - .62) / .38, 0, 1)
    tint = np.stack([w, w * 0 + 1, 0 * w], 1)
    add("worm", g + stalk, MAT["sea"], lit=None, group="worm", atlas="sea", angle=180, tint=np.concatenate([tint, np.tile([0., .35, 0.], (len(stalk.v), 1))]))


def plant():
    def ok(x, y, room=1.9):
        return abs(x - float(path_x(y))) > .95 and all(math.hypot(x - a, y - b) > room * s for a, b, s in SITES)
    spots = [(-2.15, 7.2, 1.25), (2.35, 7.9, 1.55), (-3.0, 8.6, 1.0), (3.3, 6.6, .8), (-1.65, 11.4, .9)]
    tries = 0
    while len(spots) < 118 and tries < 9000:
        tries += 1
        y = arc.L + 4 + 58 * rng.random() ** .8
        x = rng.normal(0, 1) * (5 + .36 * (y - arc.L))
        if ok(x, y) and all(math.hypot(x - a, y - b) > .75 for a, b, _ in spots):
            spots.append((x, y, rng.uniform(1.0, 2.7) * (1 + .012 * (y - arc.L))))
    for x, y, s in spots:
        INSTANCES["worm"].append([x, y, float(ground(x, y)) - .05, rng.uniform(0, TAU), s, float(rng.random())])


SITES = []


def snowman(x, y):
    z = float(ground(x, y)) - .06
    T = move(x, y, z) @ rot("z", 24) @ scale(.92)
    parts = [(k.superball(.72, .72, .66, .95, 26, 16).at(T, move(0, 0, .28)), SNOW), (k.superball(.54, .54, .50, .95, 24, 14).at(T, move(0, 0, .74)), SNOW), (k.superball(.40, .40, .39, .95, 24, 14).at(T, move(0, 0, 1.10)), SNOW)]
    dark = k.srgb("#15181c")
    for s in (-1, 1):
        parts.append((ball(.024, 8, 6).at(T, move(s * .072, -.180, 1.165)), dark))
        arm = np.array([(s * .24, 0, .82), (s * .42, -.02, .94), (s * .60, -.04, 1.00)])
        parts.append((tube(arm, [.022, .017, .010], 6).at(T), k.srgb("#c2452f")))
        for dx, dz in ((.10, .10), (.02, .13), (.12, -.0)):
            parts.append((tube([arm[1] + (s * .06, 0, .02), arm[1] + (s * (.06 + dx), -.02, .02 + dz)], [.011, .006], 5).at(T), k.srgb("#c2452f")))
    parts.append((lathe([(0, 0), (.03, .01), (.026, .06), (.018, .13), (0, .19)], 10).at(T, move(0, -.185, 1.10), rot("x", 96)), k.srgb("#e07a2a")))    # a cone shell
    for i, q in enumerate(np.linspace(-.7, .7, 6)):
        parts.append((ball(.013, 6, 5).at(T, move(.09 * math.sin(q), -.186, 1.045 - .03 * math.cos(q))), dark))
    for h in (.62, .74, .86):
        parts.append((ball(.023, 8, 6).at(T, move(0, -.262 + abs(h - .74) * .25, h)), k.srgb("#b3541f")))
    scarf = tube(np.append(circle(.185, 30), np.full((30, 1), .945), 1), .045, 8, closed=True)
    parts.append((scarf.at(T), k.srgb("#a9141c")))
    parts.append((box(.10, .035, .36, .012).at(T, move(.10, -.235, .60), rot("x", -8), rot("y", 6)), k.srgb("#a9141c")))
    pot = lathe([(0, .02), (.145, .02), (.15, .0), (.175, -.004), (.18, .012), (.158, .03), (.150, .20), (.14, .215), (0, .215)], 22)
    parts.append((pot.at(T, move(0, 0, 1.255), rot("x", 6), rot("y", -7)), k.srgb("#b8683c")))
    parts.append((k.superball(.27, .27, .09, .9, 16, 8).at(T, move(.02, 0, 1.475)), SNOW))
    lit("snowman", parts)


def debris():
    """An anchor, some boulders and a few sea fans in the snow."""
    x, y = -1.35, 5.9
    T = move(x, y, float(ground(x, y)) - .16) @ rot("z", 35) @ rot("y", -24) @ rot("x", 12)
    iron = k.srgb("#4a3a34")
    a = np.linspace(-1.2, 1.2, 17)
    parts = [(tube([(0, 0, 0), (0, 0, 1.25)], [.055, .045], 10).at(T), iron), (tube([(-.42, 0, 1.08), (.42, 0, 1.08)], .035, 8).at(T), k.srgb("#5a4030")),
             (tube(np.stack([.55 * np.sin(a), 0 * a, .55 - .55 * np.cos(a)], 1), .055, 10).at(T), iron), (tube(np.append(circle(.13, 18), np.zeros((18, 1)), 1), .026, 7, closed=True).at(T, move(0, 0, 1.36), rot("x", 90)), iron)]
    for s in (-1, 1):
        fl = plate(np.array([(-.11, 0), (.11, 0), (0, .24)]), .03, .008)
        parts.append((fl.at(T, move(s * .50, 0, .34), rot("y", -s * 24), rot("x", 90), move(0, 0, -.015)), iron))
    parts.append((k.superball(.5, .16, .10, .9, 14, 6).at(T, move(0, 0, 1.10)), SNOW))
    r = np.random.default_rng(9)
    for i in range(60):
        px = r.normal(0, 1) * 13
        py = arc.L + 3 + 52 * r.random() ** .9
        if abs(px - float(path_x(py))) < 1.0 or any(math.hypot(px - a_, py - b) < 2.6 * s for a_, b, s in SITES):
            continue
        s = r.uniform(.25, .9)
        g = ball(1, 12, 8)
        lump = 1 + .22 * np.sin(g.v @ r.normal(size=3) * 3 + r.random() * 6) + .16 * np.sin(g.v @ r.normal(size=3) * 5)
        g = Geo(g.v * lump[:, None], g.f, None)
        B = move(px, py, float(ground(px, py))) @ rot("z", r.uniform(0, 360)) @ scale(s, s * .8, s * .62)
        tint = np.where((g.v[:, 2] > .30)[:, None], SNOW, k.srgb("#4c4a52"))
        parts.append((g.at(B), tint))
    # sea fans
    for i in range(26):
        px, py = r.normal(0, 1) * 9, arc.L + 2.5 + 30 * r.random() ** 1.3
        if abs(px - float(path_x(py))) < .9 or any(math.hypot(px - a_, py - b) < 2.4 * s for a_, b, s in SITES):
            continue
        parts.append((fan(r).at(move(px, py, float(ground(px, py)) - .03), rot("z", r.uniform(-50, 50)), scale(r.uniform(.5, 1.25))), k.srgb(["#8c2f4a", "#a5522a", "#6b3a78"][i % 3])))
    lit("debris", parts)


def fan(r):
    parts = []

    def grow(p, a, length, rad, depth):
        q = p + np.array([math.sin(a), 0, math.cos(a)]) * length
        parts.append(tube([p, (p + q) / 2 + (0, r.normal(0, .01), 0), q], [rad, rad * .85, rad * .7], 4, caps=False))
        if depth:
            for s in (-1, 1):
                grow(q, a + s * r.uniform(.22, .55), length * r.uniform(.62, .88), rad * .68, depth - 1)
    grow(np.zeros(3), 0, .26, .022, 5)
    return Geo.join(parts)


HOUSES = [(-3.3, 14.6, 66, 1.0), (3.7, 17.6, 112, 1.0), (-5.4, 21.8, -128, 1.12), (5.6, 25.6, 116, .98), (-3.0, 29.0, 80, 1.05), (3.2, 32.6, 104, 1.08), (-8.2, 32.6, 58, 1.1), (8.6, 35.5, 120, 1.05),
          (-9.6, 12.4, 38, 1.05), (10.4, 14.6, -52, 1.1), (-14, 22.5, 48, 1.1), (13.8, 25.5, 132, 1.15), (-17.5, 33, 50, 1.2), (17, 36, 130, 1.2)]


def build(M):
    MAT["sea"] = M["sea"]
    MAT["glow"] = M["glow"]
    SITES.extend([(x, y, s) for x, y, _, s in HOUSES] + [(-.6, 44.5, 2.4), (.95, 6.35, .5), (-1.35, 5.9, .45)])
    terrain()
    for i, (x, y, turn, size) in enumerate(HOUSES):
        cottage(x, y, turn, size, i + 1)
    chapel(-.9, 44)
    end = lampfish()
    for i, d in enumerate((4.6, 8.2, 12.2, 16.6, 21.2, 26.0, 31.0, 36.0)):
        y = arc.L + d
        s = 1 if i % 2 else -1
        x = float(path_x(y)) + s * .98
        size = 1.0 + .012 * d
        z = float(ground(x, y)) - .03
        turn = math.radians(-s * 58 + (0 if i else 20))
        INSTANCES["lampfish"].append([x, y, z, turn, size, i * .37 % 1])
        tip = (move(x, y, z) @ rot("z", math.degrees(turn)) @ scale(size) @ np.append(end, 1))[:3]
        INSTANCES["glow"].append([*tip, size])
        LAMPS.append((tip, 30 * size))
    worm()
    plant()
    snowman(1.0, 6.4)
    debris()
