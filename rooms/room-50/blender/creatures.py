"""The neighbours. Each one stands far away from the room and is exported around its own origin."""
import inspect
import math

import numpy as np

import kit as k
from kit import TAU, Geo, add, ball, box, circle, grid, lathe, move, plate, rot, scale, surface, tube

HOME = {name: np.array([i * 30.0, 300, 0]) for i, name in enumerate(("whale", "otto", "seahorse", "sleigh", "lanternfish", "star"))}
MARKS = {}
MAT = {}


def paint(name, group, parts, material="sea", origin=(0, 0, 0), angle=60):
    """`parts` are (geo, colour) pairs, built around (0, 0, 0)."""
    o = HOME[group.split("-")[0]]
    tint = np.concatenate([np.broadcast_to(np.asarray(c, float), (len(g.v), 3)) for g, c in parts])
    add(name, Geo.join([g for g, _ in parts]).at(move(*o)), MAT[material], lit=None, group=group, atlas="sea", origin=o + origin, angle=angle, tint=tint)


def noise(p, f, seed=0):
    r = np.random.default_rng(seed)
    d = 0
    for i in range(5):
        a = k.unit(r.normal(size=3)) * f * (1 + .55 * i)
        d = d + np.sin(p @ a + r.random() * TAU) / (1 + .5 * i)
    return d / 2.6


EYE = np.array([2.86, -1.115, -.13])


def whale():
    """A humpback, fourteen metres from smile to tail. She swims along +X and sings."""
    def body(p, eye=None):
        x, y, z = p.T
        m = np.stack([x, np.abs(y), z], 1)
        spine = [(5.7, 0, .06), (4.7, 0, .02), (3.3, 0, .0), (1.4, 0, .04), (-.6, 0, .10), (-2.6, 0, .16), (-4.3, 0, .12), (-5.6, 0, .02)]
        d = k.d_chain(p, spine, [.30, .74, 1.10, 1.32, 1.20, .78, .40, .20], .5)
        d = k.blend(d, k.d_egg(p, (3.1, 0, -.46), (2.75, 1.10, .86)), .35)                    # the throat, full of song
        d = k.blend(d, k.d_egg(p, (4.3, 0, .30), (1.5, .60, .34)), .3)
        # where the lips meet: from the snout, down past the eye
        lip = np.interp(x, [2.2, 2.75, 3.3, 4.2, 5.6, 6.2], [-.62, -.42, -.24, -.10, -.04, -.04])
        near = np.exp(-((z - lip) / .034) ** 2) * k_smooth(2.25, 2.7, x)
        d = d + .055 * near
        d = d - .030 * np.exp(-((z - lip - .09) / .07) ** 2) * k_smooth(2.4, 3.0, x)
        # pleats
        a = np.arctan2(m[:, 1], -(z + .15))
        d = d + .034 * (np.cos(a * 21) > .35) * k_smooth(.45, .10, a / 3.0) * k_smooth(lip_(-.1), lip_(-.32), z - lip) * k_smooth(-1.6, .2, x) * k_smooth(5.9, 5.0, x)
        # long arms
        arm = np.array([(1.9, 1.02, -.62), (1.1, 2.1, -1.10), (-.2, 3.25, -1.38), (-1.1, 3.95, -1.40)])
        n = k.unit(np.array([.22, .34, 1.0]))
        q = m - arm[0]
        flat = m + n * ((q @ n)[:, None] * 1.9)
        d = k.blend(d, k.d_chain(flat, arm, [.46, .44, .33, .10], .12) * .55 + .02 * np.sin(x * 9) * (m[:, 1] > 1.6), .22)
        # flukes
        tail = np.array([(-5.4, 0, .03), (-6.25, 1.0, .05), (-6.95, 2.05, .02)])
        flat = m * (1, 1, 5.2) - (0, 0, .03 * 4.2)
        f = k.d_chain(flat, tail, [.34, .42, .07], .1) * .35
        d = k.blend(d, f, .12)
        d = k.blend(d, k.d_limb(p, (-1.5, 0, 1.12), (-2.05, 0, 1.30), .20, .05), .28)           # the little back fin
        # knobbly chin and snout
        for i, (bx, by, bz) in enumerate(((5.75, .12, .30), (5.35, .34, .26), (4.9, .22, .52), (4.4, .46, .47), (3.9, .24, .72), (5.5, .30, -.28), (5.1, .52, -.30), (4.6, .70, -.34), (3.4, .52, .80))):
            d = k.blend(d, k.d_ball(m, (bx, by, bz), .07), .09)
        if not eye:
            return d
        # a kind eye in a nest of folds
        e = m - (eye[0], -eye[1], eye[2])
        r = np.hypot(e[:, 0] * .78, e[:, 2] * 1.05)
        d = d - .075 * np.exp(-(r / .26) ** 2)
        d = d + .018 * np.sin(r * 62) * np.exp(-((r - .30) / .13) ** 2)
        socket = np.linalg.norm(e * (.80, 1, 1.18) + (0, -.03, 0), axis=1) - .128
        d = -k.blend(-d, socket, .025)
        return d + .012 * noise(p, 2.6, 4)
    # the eye sits on the skin, wherever that turns out to be
    probe = np.stack([np.full(400, EYE[0]), np.linspace(-2, -.4, 400), np.full(400, EYE[2])], 1)
    EYE[1] = probe[np.flatnonzero(body(probe) < 0)[0], 1] + .075
    eye = tuple(EYE)
    g = k.cached("whale", lambda: k.reduce(k.sculpt(lambda p: body(p, eye), (-7.4, -4.3, -1.9), (6.4, 4.3, 1.75), .062), 30000), inspect.getsource(body), eye)
    x, y, z = g.v.T
    back, pale, mark = k.srgb("#31475c"), k.srgb("#d9e2e6"), k.srgb("#6f8799")
    lip = np.interp(x, [2.2, 2.75, 3.3, 4.2, 5.6], [-.62, -.42, -.24, -.10, -.04])
    belly = np.clip((-.30 + .16 * noise(g.v, 1.1, 1) - z) * 2.4, 0, 1) * np.clip((x + 3.4) * .6, 0, 1) * (np.abs(y) < 1.9)
    under = np.clip((np.abs(y) - 1.5) * 1.3, 0, 1) * (x > -3) * np.clip(.35 + .8 * noise(g.v, 2.3, 7), 0, 1)
    fluke = (x < -5.7) * np.clip(.3 + noise(g.v, 2.0, 9), 0, 1) * .7
    w = np.clip(np.maximum(np.maximum(belly * .92, under), fluke), 0, 1)
    spots = np.clip((noise(g.v, 7.5, 3) - .52) * 6, 0, 1) * .55 + np.clip((noise(g.v * (1, 2.4, 2.4), 3.1, 12) - .62) * 7, 0, 1) * .4
    tint = back * (.82 + .25 * noise(g.v, 1.7, 5))[:, None]
    tint = tint + (mark - tint) * spots[:, None]
    tint = tint + (pale - tint) * w[:, None]
    r = np.hypot(g.v[:, 0] - EYE[0], g.v[:, 2] - EYE[2])
    near = np.exp(-(r / .20) ** 2) * (np.abs(y) > .8)
    tint = tint * (1 - .55 * near)[:, None]
    parts = [(g, np.clip(tint, 0, 1))]
    rr = np.random.default_rng(8)
    # barnacles
    barn = []
    normals = np.zeros_like(g.v)
    for face, n_ in zip(g.f, k.face_normals(g.v, g.f)):
        normals[list(face)] += n_
    normals = k.unit(normals)
    spots_ = np.flatnonzero((x > 3.2) & (np.abs(z - lip) > .15) | ((x < -6.4) & (np.abs(y) > .8)))
    for i in rr.choice(spots_, 80, replace=False):
        s = rr.uniform(.02, .05)
        barn.append(lathe([(s, -.01), (s * .62, s * .75), (s * .34, s * .80), (s * .28, s * .45), (0, s * .4)], 7).at(k.look(g.v[i], normals[i])))
    parts.append((Geo.join(barn), k.srgb("#cfc9b8")))
    paint("whale", "whale", parts, "sea", angle=80)
    for s, name in ((1, "r"), (-1, "l")):
        o = np.array([EYE[0], s * (EYE[1] + .028), EYE[2]])
        q = ball(.112, 40, 26)
        d = k.unit(q.v) @ np.array([.10, -s * 1.0, .02]) / math.hypot(.10, 1)
        ang = np.degrees(np.arccos(np.clip(d, -1, 1)))
        iris = np.where(ang < 17, 0.0, np.clip((ang - 17) / 3, 0, 1))
        colour = k.srgb("#07090c") + (k.srgb("#6b4a26") * (1.1 + .5 * np.sin(np.arctan2(q.v[:, 2], q.v[:, 0]) * 24))[:, None] - k.srgb("#07090c")) * iris[:, None]
        rim = np.clip((ang - 33) / 5, 0, 1)[:, None]
        colour = colour + (k.srgb("#0b0c10") - colour) * rim
        white = np.clip((ang - 46) / 6, 0, 1)[:, None]
        colour = colour + (k.srgb("#8b8f92") - colour) * white
        paint("whale-eye", "whale-eye-" + name, [(q.at(move(*o)), colour)], "wet", o, 80)
        a = surface(lambda u, v: (.126 * np.cos(v) * np.cos(u), .126 * np.cos(v) * np.sin(u), .126 * np.sin(v)), 30, 12, (0, TAU), (0, TAU / 4), wrap_u=True)
        lid = k.clean(a, 1e-4)
        paint("whale-lid", "whale-lid-" + name, [(lid.at(move(*o)), k.srgb("#22323f"))], "sea", o, 80)
    MARKS["whaleEye"] = EYE.tolist()


def k_smooth(a, b, t):
    q = np.clip((np.asarray(t, float) - a) / (b - a), 0, 1)
    return q * q * (3 - 2 * q)


def lip_(v):
    return v


def otto():
    """Eight arms, one cap, twenty-two years with the hotel."""
    def head(p):
        x, y, z = p.T
        m = np.stack([np.abs(x), y, z], 1)
        d = k.d_egg(p, (0, .075, .300), (.158, .175, .195))                                   # the big soft head
        d = k.blend(d, k.d_egg(p, (0, -.005, .115), (.105, .098, .080)), .07)                 # face
        d = k.blend(d, k.d_ball(m, (.082, -.052, .165), .043), .028)                          # brows
        d = k.blend(d, k.d_egg(p, (0, 0, .035), (.112, .108, .045)), .04)                     # where the arms begin
        d = k.blend(d, k.d_limb(p, (.05, .075, .09), (.10, .15, .07), .030, .020), .03)       # siphon
        for i in range(8):
            a = (i + .5) * TAU / 8
            d = k.blend(d, k.d_limb(p, (.05 * math.sin(a), -.05 * math.cos(a), .03), (.130 * math.sin(a), -.130 * math.cos(a), .012), .040, .032), .022)
        eye = np.linalg.norm(m - (.094, -.082, .168), axis=1) - .0330
        d = k.carve(d, eye, .006)
        return d + .0022 * noise(p, 60, 2) + .004 * noise(p, 21, 6) * np.clip((z - .15) * 6, 0, 1)
    g = k.cached("otto", lambda: k.reduce(k.sculpt(head, (-.24, -.24, -.06), (.24, .30, .52), .0072), 15000), inspect.getsource(head))
    skin, dark, pale = k.srgb("#c8472a"), k.srgb("#7d1f1c"), k.srgb("#f2b48c")
    t = np.clip(.5 + .8 * noise(g.v, 26, 3), 0, 1)[:, None]
    tint = skin + (dark - skin) * t * np.clip((g.v[:, 2:] - .12) * 5, 0, 1)
    tint = tint + (pale - tint) * np.clip((.075 - g.v[:, 2:]) * 9, 0, .55)
    freckles = np.clip((noise(g.v, 58, 9) - .62) * 8, 0, 1)[:, None] * (g.v[:, 2:] > .2)
    tint = tint + (pale - tint) * freckles * .8
    paint("otto", "otto", [(g, tint)], "sea", angle=80)
    for s, name in ((-1, "l"), (1, "r")):
        o = np.array([s * .094, -.082, .168])
        q = ball(.0325, 26, 18)
        n = k.unit(q.v)
        front = -n[:, 1]
        side, up = n[:, 0], n[:, 2]
        colour = np.tile(k.srgb("#f0dca0"), (len(n), 1))
        disc = np.hypot(side, up) < .80
        colour[disc & (front > 0)] = k.srgb("#e2a93a")
        slit = (np.abs(up - .10 * np.cos(side * 3)) < .20) & (np.abs(side) < .60) & (front > 0)
        colour[slit] = k.srgb("#0a0708")
        paint("otto-eye", "otto-eye-" + name, [(q.at(move(*o)), colour)], "wet", o, 90)
        lid = k.clean(surface(lambda u, v: (.0362 * np.cos(v) * np.cos(u), .0362 * np.cos(v) * np.sin(u), .0362 * np.sin(v)), 24, 9, (0, TAU), (.05, TAU / 4), wrap_u=True), 1e-5)
        paint("otto-lid", "otto-lid-" + name, [(lid.at(move(*o)), skin * .8)], "sea", o, 90)
    # the cap of a bellhop, at a jaunty angle
    o = np.array([0, .035, .475])
    C = move(*o) @ rot("x", 8) @ rot("y", 12)
    red, gold = k.srgb("#9c1218"), k.srgb("#d9a441")
    cap = lathe([(.088, -.012), (.096, -.010), (.098, .0), (.093, .062), (.088, .069), (.0, .073)], 40)
    parts = [(cap.at(C), red)]
    for h, r in ((.001, .0985), (.052, .0945)):
        parts.append((tube(np.append(circle(r, 40), np.full((40, 1), h), 1), .0042, 7, closed=True).at(C), gold))
    parts.append((ball(.011, 10, 8).at(C, move(0, 0, .078)), gold))
    badge = plate(k.star(5, .017, .008), .004, .001).at(C, k.frame((0, -.098, .028), (1, 0, 0), (0, 0, 1), (0, -1, 0)))
    parts.append((badge, gold))
    paint("otto-cap", "otto-cap", parts, "sea", o)
    # one sucker, set a few hundred times by the app
    paint("sucker", "otto-sucker", [(lathe([(.0, .003), (.009, .004), (.0124, .0124), (.0176, .014), (.02, .0084), (.0184, .0)][::-1], 10), k.srgb("#f6cdb0"))], "sea", angle=70)
    MARKS["ottoArms"] = [[.130 * math.sin((i + .5) * TAU / 8), -.130 * math.cos((i + .5) * TAU / 8), .012] for i in range(8)]


def horse_geo():
    """A seahorse with coral antlers, looking along +X."""
    from scipy.interpolate import CubicSpline
    pts = np.array([(.10, .60), (.03, .63), (-.045, .585), (-.055, .49), (-.005, .40), (.035, .30), (.03, .19), (-.015, .09), (-.05, .0), (-.045, -.085), (.01, -.125), (.055, -.09), (.045, -.045), (.012, -.050)])
    rad = np.array([.030, .056, .052, .042, .064, .082, .070, .048, .036, .028, .022, .017, .012, .006])
    q = np.arange(len(pts))
    t = np.linspace(0, len(pts) - 1, 60)
    c = CubicSpline(q, pts)(t)
    path = np.stack([c[:, 0], 0 * t, c[:, 1]], 1)
    r = np.interp(t, q, rad) * (1 + .09 * np.sin(t * TAU * 1.6))
    parts = [tube(path, r, 9, squash=.72)]
    snout = tube([(.09, 0, .60), (.17, 0, .575), (.235, 0, .56), (.245, 0, .558)], [.032, .018, .017, .023], 8)
    fin = np.array([(-.03, .36), (-.12, .34), (-.145, .26), (-.12, .18), (-.02, .16)])
    fin = plate(fin, .010).at(k.frame((0, .005, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0)))
    antlers = []
    for s in (-1, 1):
        b = np.array([.0, s * .028, .67])
        for line, w in (([(0, 0, 0), (-.03, s * .05, .10), (.01, s * .085, .20)], .010), ([(-.026, s * .045, .09), (.05, s * .07, .13)], .007), ([(-.008, s * .072, .155), (-.06, s * .10, .20)], .006)):
            antlers.append(tube(np.array(line) + b, [w] * (len(line) - 1) + [w * .4], 5))
    eyes = [ball(.0125, 8, 6).at(move(.045, s * .040, .628)) for s in (-1, 1)]
    return parts, snout, fin, antlers, eyes


def seahorse():
    parts, snout, fin, antlers, eyes = horse_geo()
    body = parts[0]
    ring = .5 + .5 * np.sin(np.arange(len(body.v)) // 9 * TAU * 1.6 * 13 / 59)
    gold, deep = k.srgb("#e0a13c"), k.srgb("#a4521e")
    tint = deep + (gold - deep) * ring[:, None]
    harness = [tube(np.append(circle(.079, 16) * (1, .74), np.zeros((16, 1)), 1), .011, 5, closed=True).at(move(.030, 0, .27), rot("y", 8))]
    bells = [ball(.014, 7, 5).at(move(.030 + .083 * math.cos(a), .062 * math.sin(a), .27)) for a in np.arange(6) * TAU / 6]
    paint("seahorse", "seahorse", [(body, tint), (snout, gold), (fin, k.srgb("#f0cf8a")), (Geo.join(antlers), k.srgb("#e9ddc8")), (Geo.join(eyes), k.srgb("#0a0a0a")),
                                   (Geo.join(harness), k.srgb("#a9141c")), (Geo.join(bells), k.srgb("#f2c14e"))], "sea")
    MARKS["seahorseNose"] = [.25, 0, .558]


def sleigh():
    """Father Christmas could not make it. Santa Claws could."""
    red, gold = k.srgb("#a3161b"), k.srgb("#d9a441")
    # half a scallop on runners
    def shell(u, v):
        a = (u - .5) * math.radians(196)
        ribs = 1 + .045 * np.abs(np.cos(a * 9)) * v
        rr = (.10 + .92 * v ** .8) * ribs
        x = -.62 + rr * np.cos(a) * 1.45 - .35 * (1 - v)
        y = rr * np.sin(a) * .62
        z = .34 + .60 * v ** 2.2 * (1.0 - .32 * np.cos(a)) + .10 * v
        return x, y, z
    body = thicken_(k.clean(surface(shell, 54, 12), 1e-4), .03)
    stripes = .5 + .5 * np.cos(np.arctan2(body.v[:, 1] / .62, (body.v[:, 0] + .8) / 1.45) * 18)
    parts = [(body, red + (k.srgb("#f1d9c4") - red) * np.clip(stripes * 1.6 - .9, 0, 1)[:, None])]
    for s in (-1, 1):
        t = np.linspace(0, 1, 26)
        run = np.stack([-1.35 + 2.55 * t, 0 * t + s * .42, .03 + .42 * np.clip(t - .74, 0, 1) ** 1.6 * 7], 1)
        curl = np.array([(run[-1][0] + .16 * math.sin(a), s * .42, run[-1][2] + .16 - .16 * math.cos(a)) for a in np.linspace(.6, 4.6, 14)])
        parts.append((tube(np.concatenate([run, curl]), .024, 7), gold))
        for px in (-.85, .0):
            parts.append((tube([(px, s * .42, .04), (px + .06, s * .30, .40)], .018, 6), gold))
    # a sack of presents
    sack = k.superball(.86, .74, .82, .85, 22, 14).at(move(-.62, 0, .92)).warp(lambda v: v * (1, 1, 1) + np.stack([0 * v[:, 0], 0 * v[:, 0], .05 * np.sin(v[:, 0] * 9) * np.cos(v[:, 1] * 8)], 1))
    parts.append((sack, k.srgb("#7a4a24")))
    for (px, py, pz), s, c in (((-.45, .10, 1.32), .24, "#1d5a72"), ((-.78, -.12, 1.30), .26, "#1f6a3c"), ((-.60, .16, 1.42), .20, "#d9a441"), ((-.64, -.02, 1.50), .18, "#c9c3b4")):
        parts.append((box(s, s, s, .01).at(move(px, py, pz), rot("z", px * 200), rot("x", py * 90)), k.srgb(c)))
    # Santa Claws
    shellred = k.srgb("#c22a1c")
    L = move(.14, 0, .62)
    parts.append((k.superball(.36, .34, .50, .9, 18, 12).at(L, move(0, 0, .24), rot("y", -8)), shellred))
    for i in range(3):
        parts.append((k.superball(.33 - .05 * i, .32 - .05 * i, .16, .9, 16, 8).at(L, move(-.14 - .12 * i, 0, .02 - .02 * i)), shellred * (.9 - .1 * i)))
    parts.append((k.superball(.27, .27, .26, .9, 16, 10).at(L, move(.03, 0, .56)), shellred))
    for s in (-1, 1):
        parts.append((tube([(.12, s * .06, .60), (.17, s * .085, .69)], .012, 5).at(L), shellred))
        parts.append((ball(.030, 10, 8).at(L, move(.175, s * .087, .70)), k.srgb("#0a0a0a")))
        t = np.linspace(0, 1, 12)
        feeler = np.stack([.14 + .35 * t, s * (.05 + .30 * t), .62 + .55 * np.sin(t * 2.2)], 1)
        parts.append((tube(feeler, np.linspace(.009, .002, 12), 4).at(L), shellred))
        # claws, one of them waving
        lift = .30 if s > 0 else 0
        arm = [(.02, s * .16, .34), (.12, s * .36, .30 + lift * .5), (.26, s * .42, .42 + lift)]
        parts.append((tube(arm, [.050, .042, .040], 8).at(L), shellred))
        K = L @ move(.31, s * .43, .52 + lift) @ rot("x", s * 14) @ rot("y", -50)
        claw = np.array([(0, -.05), (.10, -.11), (.24, -.12), (.36, -.05), (.24, -.015), (.13, .0), (.24, .035), (.33, .10), (.20, .13), (.08, .10), (0, .05)])
        parts.append((plate(claw, .085, .035).at(K, k.frame((0, .04, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0))), shellred))
        parts.append((tube(np.append(circle(.056, 12), np.zeros((12, 1)), 1), .022, 6, closed=True).at(L, move(.24, s * .415, .41 + lift), rot("y", 30)), k.srgb("#f3efe6")))
    beard = lathe([(.0, -.26), (.05, -.20), (.10, -.09), (.115, .0), (.08, .04), (0, .05)], 14)
    parts.append((beard.at(L, move(.12, 0, .52), rot("y", -14), scale(.75, 1.05, 1)), k.srgb("#f3efe6")))
    t = np.linspace(0, 1, 12)
    hat = np.stack([-.16 * t ** 2, 0 * t, .30 * np.sin(np.clip(t * 1.3, 0, 1) * TAU / 4) - .12 * t ** 3], 1)
    H = L @ move(-.0, 0, .68)
    parts.append((tube(hat, .125 * (1 - t) ** .8 + .012, 14).at(H), k.srgb("#b3141c")))
    parts.append((tube(np.append(circle(.128, 18), np.full((18, 1), .01), 1), .034, 8, closed=True).at(H), k.srgb("#f3efe6")))
    parts.append((ball(.045, 10, 8).at(H, move(*hat[-1])), k.srgb("#f3efe6")))
    paint("sleigh", "sleigh", parts, "sea", angle=55)
    lamp = [(ball(.07, 10, 8).at(move(.98, s * .42, .62)), k.srgb("#ffd88a")) for s in (-1, 1)]
    paint("sleigh-lamps", "sleigh", lamp, "glow")


def thicken_(g, t):
    from furniture import thicken
    return thicken(g, t)


def both(v, f):
    """A thin fin that can be seen from either side."""
    v = np.array(v, float)
    return Geo(np.concatenate([v, v + (0, .0004, 0)]), f + [tuple(i + len(v) for i in q[::-1]) for q in f])


def lanternfish():
    """Six centimetres of fish with its own running lights, swimming along +X."""
    n, m = 14, 9
    t = np.linspace(0, 1, n)
    height = np.interp(t, [0, .06, .22, .45, .72, .88, .93], [.004, .016, .028, .027, .013, .0065, .006])
    P = []
    for i in range(n):
        a = np.linspace(0, TAU, m)
        P.append(np.stack([np.full(m, .075 - .125 * t[i]), height[i] * .46 * np.sin(a), height[i] * np.cos(a)], 1))
    body = k.outward(grid(np.array(P), wrap_v=True))
    top = np.clip(.5 + body.v[:, 2] * 22, 0, 1)[:, None]
    tint = k.srgb("#b9c6d6") * (1 - top) + k.srgb("#27384e") * top
    tail = both([(-.048, 0, 0), (-.088, 0, .030), (-.074, 0, 0), (-.088, 0, -.030)], [(0, 1, 2), (0, 2, 3)])
    fin = both([(.018, 0, .026), (-.012, 0, .046), (-.020, 0, .022)], [(0, 1, 2)])
    eyes = [ball(.0088, 8, 6).at(move(.055, s * .0085, .006)) for s in (-1, 1)]
    paint("lanternfish", "lanternfish", [(body, tint), (tail, k.srgb("#5e7690")), (fin, k.srgb("#5e7690")), (Geo.join(eyes), k.srgb("#0a0c10"))], "sea", angle=70)
    dots = []
    for s in (-1, 1):
        for x, z, r in ((.045, -.012, .0030), (.030, -.017, .0032), (.013, -.0185, .0032), (-.004, -.016, .0030), (-.020, -.010, .0026), (-.034, -.004, .0022), (.020, -.002, .0024), (.062, .010, .0026)):
            h = np.interp((.075 - x) / .125, t, height)
            y = s * h * .46 * math.sqrt(max(0, 1 - (z / h) ** 2)) * 1.05
            dots.append(ball(r, 5, 4).at(move(x, y, z)))
    paint("lanternfish-lights", "lanternfish", [(Geo.join(dots), k.srgb("#9fe8ff"))], "glow")


def star():
    """The one the tree is waiting for."""
    def shape(p):
        x, y, z = p.T
        d = None
        for i in range(5):
            a = TAU / 4 + i * TAU / 5
            bend = .012 * math.sin(i * 2.1)
            e = k.d_chain(p, [(0, 0, 0), (.075 * math.cos(a + bend), 0, .075 * math.sin(a + bend)), (.145 * math.cos(a + bend * 5), 0, .145 * math.sin(a + bend * 5))], [.036, .027, .010], .01)
            d = e if d is None else k.blend(d, e, .020)
        bumps = np.sin(x * 260) * np.sin(z * 260 + 1) * np.sin(y * 240 + .5)
        return d - .0022 * np.clip(bumps * 2, 0, 1)
    g = k.cached("star", lambda: k.reduce(k.sculpt(shape, (-.17, -.05, -.15), (.17, .05, .17), .0042), 6500), inspect.getsource(shape))
    r = np.hypot(g.v[:, 0], g.v[:, 2])
    a = np.arctan2(g.v[:, 2], g.v[:, 0]) - TAU / 4
    ridge = np.exp(-((a / (TAU / 5) - np.round(a / (TAU / 5))) * TAU / 5 * r / .010) ** 2)
    deep, light = k.srgb("#e07a1c"), k.srgb("#ffd98a")
    tint = deep + (light - deep) * np.clip(ridge * .8 + .25 * noise(g.v, 90, 1), 0, 1)[:, None]
    smile = tube(np.stack([.0155 * np.cos(np.linspace(math.pi * 1.18, math.pi * 1.82, 9)), 0 * np.linspace(0, 1, 9) - .0465, .004 + .0155 * np.sin(np.linspace(math.pi * 1.18, math.pi * 1.82, 9))], 1), .0019, 5)
    eyes = [ball(.0050, 8, 6).at(move(s * .0125, -.0415, .0105)) for s in (-1, 1)]
    paint("star", "star", [(g, tint), (Geo.join([smile] + eyes), k.srgb("#3a1206"))], "sea", angle=80)


def build(M):
    for name in ("sea", "glow", "wet"):
        MAT[name] = M[name]
    for step in (whale, otto, seahorse, sleigh, lanternfish, star):
        step()
