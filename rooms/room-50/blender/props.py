"""The small things that make it somebody's room."""
import inspect
import math

import numpy as np

import architecture as arc
import kit as k
from furniture import BUTTON, CABINET, CHAIR, DESK, DIVER, STOVE, thicken
from kit import TAU, Geo, add, ball, box, circle, cushion, grid, lathe, look, move, plate, rot, scale, surface, sweep, tube
from lights import SCONCES, sconce_globe

ANCHORS = {}   # places the app needs to know about
CHANDELIER = np.array([0, .2, 3.2])
TREE = np.array([2.15, 2.38, 0])


def quad(w, h):
    """A sheet for printed matter: UV runs from 0 to 1."""
    # the edge itself lies under a frame, in the dark; a second row of points just inside it keeps that from spreading
    line = lambda s: np.concatenate([[-s / 2, -s / 2 + .014], np.linspace(-s / 2, s / 2, 6)[1:-1], [s / 2 - .014, s / 2]]) if s > .12 else np.array([-s / 2, s / 2])
    X, Y = np.meshgrid(line(w), line(h), indexing="ij")
    return grid(np.stack([X, Y, 0 * X], 2), uv=np.stack([X / w + .5, Y / h + .5], 2))


def disc_print(r, n=48, arc_=TAU, start=0.0):
    a = np.linspace(start, start + arc_, n + 1)
    rings = [np.stack([q * np.cos(a), q * np.sin(a), 0 * a], 1) for q in (r * .5, r * .93, r)]
    v = np.concatenate([[(0, 0, 0)], *rings])
    m = n + 1
    f = [(0, i + 1, i + 2) for i in range(n)] + [(1 + j * m + i, 1 + (j + 1) * m + i, 2 + (j + 1) * m + i, 2 + j * m + i) for j in (0, 1) for i in range(n)]
    return Geo(v, f, [(v[i][0] / (2 * r) + .5, v[i][1] / (2 * r) + .5) for t in f for i in t])


def ribbon(path, width, side, sag=0.0):
    """A strip of cloth. `side` is the direction across it, one per point or one for all."""
    p = np.asarray(path, float)
    s = np.broadcast_to(np.asarray(side, float), p.shape)
    s = k.unit(s)
    c = np.linspace(-1, 1, 5)
    t = k.unit(np.gradient(p, axis=0))
    n = np.cross(t, s)
    w = np.broadcast_to(np.asarray(width, float), len(p))[:, None, None]
    P = p[:, None] + s[:, None] * c[None, :, None] * w / 2 + n[:, None] * (c[None, :, None] ** 2) * sag
    return thicken(grid(P), .0022)


def bow(size=1.0, width=.055, tails=.22, droop=.35):
    """Two loops, two tails and a knot, facing +Y... tied around the origin in the XZ plane."""
    parts = []
    t = np.linspace(0, 1, 26)
    for s in (-1, 1):
        x = s * .13 * np.sin(math.pi * t) ** .75
        z = .062 * np.sin(TAU * t) + .035 * np.sin(math.pi * t) - droop * .03 * np.sin(math.pi * t)
        y = .012 * np.sin(math.pi * t)
        path = np.stack([x, y, z], 1)
        w = width * (.45 + .55 * np.sin(math.pi * t) ** .6)
        parts.append(ribbon(path, w, (0, 1, 0)))
        u = np.linspace(0, 1, 16)
        tail = np.stack([s * (.02 + .11 * u ** .8 + .012 * np.sin(u * 7)), .004 + .02 * np.sin(u * 5), -tails * u ** 1.1], 1)
        side = np.stack([np.ones(16) * .9, .35 * np.sin(u * 4 + s), .25 * np.ones(16) * s], 1)
        parts.append(ribbon(tail, width * (.55 + .4 * u), side))
    parts.append(k.superball(.036, .034, .042, .7, 16, 10))
    return Geo.join(parts).at(scale(size))


def sconces(M):
    glow = []
    for s, y in SCONCES:
        g = sconce_globe(s, y)
        x0 = s * (arc.W - arc.RIB_D - .008)
        wall = k.frame((x0, y, 1.70), (0, -s, 0), (0, 0, 1), (-s, 0, 0))
        t = np.linspace(0, 1, 14)
        arm = np.stack([x0 + (g[0] - x0) * np.sin(t * TAU / 4) ** 1.0, np.full(14, y), 1.70 - .035 * np.sin(t * math.pi) + (g[2] - .085 - 1.70) * (1 - np.cos(t * TAU / 4))], 1)
        G = Geo.join([
            lathe([(.052, 0), (.055, .006), (.05, .014), (.03, .02), (.018, .034), (0, .036)], 28).at(wall),
            tube(arm, .0085, 10),
            lathe([(0, -.095), (.012, -.092), (.014, -.08), (.03, -.072), (.05, -.058), (.054, -.05), (.046, -.05)], 28).at(move(*g)),
            lathe([(.022, .068), (.026, .074), (.02, .082), (.008, .088), (.006, .1), (.0, .104)], 20).at(move(*g)),
        ] + [tube(np.stack([.0785 * np.cos(a) * math.cos(b), .0785 * np.cos(a) * math.sin(b), .0785 * np.sin(a)], 1) + g, .0022, 6) for b in np.arange(4) * TAU / 4 + .4 for a in [np.linspace(-.72, 1.25, 14)]])
        add("sconce", G, M["brass"], lit="vertex", angle=40)
        glow.append(ball(.074, 24, 14).at(move(*g)))
    add("globes", Geo.join(glow), M["lamp"], lit=None, group="globes")


def chandelier(M):
    """A glass jellyfish. It behaves itself as long as the room stays dry."""
    c = CHANDELIER
    r, h = .36, .30
    top = c + (0, 0, h)
    chain = []
    z = top[2] + .05
    i = 0
    while z < arc.WALL + arc.RISE - .06:
        link = tube(np.append(circle(.011, 14) * (1, 1.6), np.zeros((14, 1)), 1), .0026, 6, closed=True)
        chain.append(link.at(move(c[0], c[1], z), rot("z", 90 * (i % 2)), rot("x", 90)))
        z += .0245
        i += 1
    add("chain", Geo.join(chain), M["brass"], lit="vertex")
    add("chain", lathe([(.0, .0), (.07, .0), (.065, -.02), (.03, -.035), (.012, -.05), (0, -.052)][::-1], 32).at(move(c[0], c[1], arc.WALL + arc.RISE - .045)), M["brass"], lit="vertex", angle=35)

    n = 16  # lobes around the hem
    def bell(u, v, inset=0.0):
        a = v * TAU / 4
        rad = (r - inset) * np.sin(a) ** .85 * (1 + .035 * np.cos(u * n) * v ** 4)
        z = (h - inset) * np.cos(a) ** .9 - .02 * np.cos(u * n) * v ** 6
        rad = rad - .035 * np.clip(v - .9, 0, 1) * 10 * .3
        return c[0] + rad * np.cos(u), c[1] + rad * np.sin(u), c[2] + z
    g = clean_pole(surface(lambda u, v: bell(u, v), 128, 22, (0, TAU), (1e-4, 1), wrap_u=True))
    add("jelly-bell", outside(g, c), M["lamp"], lit=None, group="chandelier", origin=c)
    ribs = []
    for j in range(8):
        u = (j + .5) * TAU / 8
        v = np.linspace(.12, 1, 18)
        ribs.append(tube(np.stack(np.broadcast_arrays(*bell(np.full(18, u), v)), 1), .004, 6))
    v = np.linspace(0, TAU, 128, endpoint=False)
    ribs.append(tube(np.stack(np.broadcast_arrays(*bell(v, np.full(128, 1.0))), 1), .005, 6, closed=True))
    ribs.append(lathe([(0, h - .004), (.05, h - .008), (.055, h + .004), (.03, h + .018), (.012, h + .03), (.01, h + .05), (0, h + .052)][::1], 24).at(move(*c)))
    add("jelly-brass", Geo.join(ribs), M["brass"], lit="vertex", group="chandelier", origin=c, angle=40)
    # strings of glass beads
    beads = []
    rr = np.random.default_rng(6)
    for j in range(20):
        u = j * TAU / 20
        length = .31 + .10 * math.cos(j * 2.4) + .05 * rr.random()
        rad = r * .93 if j % 2 == 0 else r * .62
        m = int(length / .021)
        for q in range(m):
            t = q / m
            w = .03 * math.sin(t * 5 + j) * t
            s = .0088 * (1 - .45 * t) * (1.35 if q % 5 == 4 else 1)
            beads.append(ball(s, 7, 5).at(move(c[0] + (rad + w) * math.cos(u), c[1] + (rad + w) * math.sin(u), c[2] - .012 - t * length)))
    add("jelly-beads", Geo.join(beads), M["lamp"], lit=None, group="beads", origin=c)
    # four frilled arms
    arms = []
    for j in range(4):
        u0 = j * TAU / 4 + .5
        t = np.linspace(0, 1, 34)
        path = np.stack([.09 * np.cos(u0 + 1.4 * t) * (1 - .3 * t), .09 * np.sin(u0 + 1.4 * t) * (1 - .3 * t), .02 - .50 * t], 1) + c
        side = np.stack([np.cos(u0 + 5 * t), np.sin(u0 + 5 * t), .5 * np.sin(t * 40)], 1)
        w = .075 * (1 - t) ** .7 * (1 + .3 * np.sin(t * 46 + j)) + .006
        cc = np.linspace(-1, 1, 4)
        P = path[:, None] + k.unit(side)[:, None] * cc[None, :, None] * w[:, None, None] / 2
        arms.append(grid(P))
    add("jelly-arms", Geo.join(arms), M["lamp"], lit=None, group="beads", origin=c)
    ANCHORS["chandelier"] = c.tolist()


def clean_pole(g):
    return k.clean(g, 2e-4)


def outside(g, c):
    n = k.face_normals(g.v, g.f)
    mid = np.array([g.v[list(f)].mean(0) for f in g.f])
    return g if (n * (mid - c)).sum() > 0 else Geo(g.v, [f[::-1] for f in g.f], None).with_uv(None)


def binnacle(M):
    """The red button, on the kind of stand that usually carries a ship's compass."""
    x, y = BUTTON
    B = move(x, y, 0)
    col = [(0, 0), (.205, 0), (.212, .014), (.205, .032), (.165, .05), (.12, .075), (.098, .11), (.09, .14)]
    add("binnacle", lathe(col, 48).at(B), M["brass"], lit="vertex", angle=40)
    n = 16
    flute = lambda z0, z1, r0, r1: k.outward(k.clean(surface(lambda u, v: ((r0 + (r1 - r0) * v) * (1 - .05 * (np.abs(np.cos(u * n / 2)) ** 6)) * np.cos(u), (r0 + (r1 - r0) * v) * (1 - .05 * (np.abs(np.cos(u * n / 2)) ** 6)) * np.sin(u), z0 + (z1 - z0) * v), 160, 8, (0, TAU), wrap_u=True)))
    add("binnacle", flute(.14, .66, .078, .062).at(B), M["walnut"], lit="vertex")
    drum = [(.064, .655), (.082, .66), (.088, .672), (.08, .684), (.084, .70), (.12, .735), (.158, .765), (.178, .79), (.184, .81), (.184, .895), (.19, .905), (.19, .925), (.18, .935), (.165, .937)]
    add("binnacle", lathe(drum, 64).at(B), M["brass"], lit="vertex", angle=40)
    add("binnacle-face", disc_print(.166, 64).at(B, move(0, 0, .9375), rot("z", 0)), M["print_button"], lit="vertex")
    add("binnacle", lathe([(.098, .936), (.108, .938), (.110, .952), (.104, .962), (.092, .962), (.09, .945)], 48).at(B), M["brass"], lit="vertex", angle=40)
    add("binnacle", Geo.join([ball(.0065, 10, 6).at(B, rot("z", i * 45 + 22.5), move(.178, 0, .934)) for i in range(8)]), M["brass"], lit="vertex")
    b = [(.086, -.02), (.086, .022), (.083, .034), (.074, .044), (.058, .051), (.036, .055), (0, .0565)]
    add("button", lathe(b, 48).at(B, move(0, 0, .945)), M["plain"], lit="vertex", group="button", origin=(x, y, .945), tint=k.srgb("#c40d12"))
    # an enamel notice hangs from the drum
    S = B @ k.frame((0, -.176, .60), (1, 0, 0), (0, math.sin(.12), math.cos(.12)), (0, -math.cos(.12), math.sin(.12)))
    add("notice", plate(k.rounded_rect(.30, .165, .02), .008, .003).at(S), M["enamel"], lit="vertex")
    add("notice", quad(.284, .149).at(S, move(0, 0, .0086)), M["print_sign"], lit="vertex")
    hooks = [tube([(sx * .125, .07, .004), (sx * .125, .115, .012), (sx * .118, .19, .004)], .0028, 6).at(S) for sx in (-1, 1)]
    add("notice", Geo.join(hooks), M["brass"], lit="vertex")
    ANCHORS["button"] = [x, y, .985]


def switches(M):
    for name, T in (("switch_a", arc.on_wall(-1, 2.34, 1.32)), ("switch_b", arc.on_back(.86, 1.28))):
        g = plate(k.rounded_rect(.125, .19, .016), .009, .003) + Geo.join([lathe([(.0, .0035), (.007, .002), (.0085, 0)][::-1], 12).at(move(0, sy * .078, .009)) for sy in (-1, 1)])
        g = g + lathe([(.034, .008), (.034, .014), (.028, .02), (.02, .022)], 32)
        add("switch-plate", g.at(T), M["brass"], lit="vertex", angle=35)
        add("switch-label", quad(.09, .03).at(T, move(0, -.052, .0096)), M["print_switch"], lit="vertex")
        lever = lathe([(0, 0), (.008, 0), (.0075, .02), (.011, .046), (.0145, .058), (.0145, .068), (.009, .076), (0, .078)], 20)
        o = (T @ np.array([0, 0, .012, 1]))[:3]
        add(name, lever.at(k.frame(o, T[:3, 0], T[:3, 1], T[:3, 2])), M["enamel"], lit="vertex", group=name, origin=o)
        ANCHORS[name] = {"at": o.tolist(), "axis": T[:3, 0].tolist(), "out": T[:3, 2].tolist()}


def night_board(M):
    """Thirty-five little portholes on the wall, one for each night."""
    T = arc.on_wall(1, -2.03, 1.475)
    w, h = 1.06, .84
    outer, inner = k.rounded_rect(w, h, .035), k.rounded_rect(w - .09, h - .09, .02)
    add("board", plate(outer, .045, .01, holes=[inner]).at(T), M["walnut"], lit="vertex")
    add("board-face", quad(w - .08, h - .08).at(T, move(0, 0, .018)), M["print_board"], lit="vertex")
    ring = lathe([(.041, 0), (.041, .014), (.036, .02), (.031, .016), (.029, .0)], 24)
    cells = []
    parts = []
    for r in range(5):
        for c in range(7):
            p = ((c - 3) * .128, .158 - r * .112)
            parts.append(ring.at(T, move(p[0], p[1], .018)))
            cells.append((T @ np.array([p[0], p[1], .024, 1]))[:3].tolist())
    add("board-rings", Geo.join(parts), M["brass"], lit="vertex", angle=40)
    ANCHORS["board"] = {"cells": cells, "right": T[:3, 0].tolist(), "up": T[:3, 1].tolist(), "out": T[:3, 2].tolist(), "at": T[:3, 3].tolist()}


def back_wall(M):
    # lift dial over the door
    T = arc.on_back(0, 2.36)
    a = np.linspace(0, math.pi, 41)
    half = np.stack([.36 * np.cos(a), .36 * np.sin(a)], 1)
    half = np.concatenate([half, [(-.36, -.05), (.36, -.05)]])
    add("dial", plate(half, .028, .008).at(T), M["brass"], lit="vertex", angle=35)
    face = disc_print(.325, 48, math.pi).at(T, move(0, 0, .0285))
    add("dial", face, M["print_dial"], lit="vertex")
    needle = plate(np.array([(-.012, -.03), (.012, -.03), (.004, .27), (0, .285), (-.004, .27)]), .004) + lathe([(.02, 0), (.02, .008), (.01, .014), (0, .015)], 20)
    o = (T @ np.array([0, .0, .034, 1]))[:3]
    add("needle", needle.at(T, move(0, 0, .034)), M["black"], lit="vertex", group="needle", origin=o)
    ANCHORS["needle"] = {"at": o.tolist(), "axis": T[:3, 2].tolist()}

    # season's greetings, addressed to the other forty floors
    R, line = 2.0, k.letters("MERRY CHRISTMAS TO ALL ABOVE", .15, .018, .0026)
    U, gap = arc.on_back(0, 1.14), .016
    total = line[-1][1] + line[-1][2] + gap * (len(line) - 1)
    turn = lambda s: math.pi / 2 - (s - total / 2) / (R + .06)      # letters are spaced along the middle of their height
    cut = []
    for i, (shape, left, width) in enumerate(line):
        if shape:
            a = turn(left + gap * i + width / 2)
            cut.append(shape.at(U, move(R * math.cos(a), R * math.sin(a), .014), rot("z", math.degrees(a) - 90), move(-width / 2, 0, 0)))
    for s in (-.15, total + .15):
        a = turn(s)
        cut.append(plate(k.star(5, .068, .031, a + math.pi), .018, .0026).at(U, move((R + .07) * math.cos(a), (R + .07) * math.sin(a), .014)))
    add("greeting", Geo.join(cut), M["gilt"], lit="vertex", angle=30)

    # the call button. There is only one way to go from here.
    C = arc.on_back(-.80, 1.27)
    add("call", plate(k.rounded_rect(.074, .128, .014), .006, .002).at(C), M["brass"], lit="vertex", angle=30)
    add("call", lathe([(.017, .004), (.021, .006), (.0225, .010), (.021, .0135), (.0185, .012), (.018, .004)], 32).at(C, move(0, .018, 0)), M["brass"], lit="vertex", angle=45)
    add("call", lathe([(.0, .0155), (.010, .0148), (.0165, .0125), (.0172, .006)][::-1], 28).at(C, move(0, .018, 0)), M["enamel"], lit="vertex", angle=60)
    up = k.letters("UP", .0145, .0016, .0003)
    wide = up[-1][1] + up[-1][2] + .003
    add("call", Geo.join([g.at(C, move(x + .003 * i - wide / 2, -.041, .0055)) for i, (g, x, _) in enumerate(up)]), M["black"], lit="vertex", angle=30)
    add("call", Geo.join([screw.at(C, move(0, s * .053, .006)) for s in (-1, 1) for screw in (lathe([(.0035, 0), (.003, .0014), (0, .0018)], 12),)]), M["brass"], lit="vertex")

    # how the hotel is built, for guests who wonder where they are
    F = arc.on_back(-1.72, 1.56)
    w, h = .56, .80
    path = np.array([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)])
    prof = np.array([(0, .012), (.008, .022), (.02, .026), (.034, .04), (.05, .036), (.058, .02), (.058, 0), (0, 0)]) * (-1, 1)
    add("frame", sweep(path, prof, (0, 0, 1), closed=True).at(F), M["walnut"], lit="vertex", angle=35)
    add("frame", quad(w + .004, h + .004).at(F, move(0, 0, .008)), M["print_map"], lit="vertex")
    ANCHORS["map"] = (F @ np.array([0, 0, .01, 1]))[:3].tolist()

    # the depth gauge
    G = arc.on_back(1.72, 1.56)
    add("gauge", lathe([(.0, 0), (.20, 0), (.21, .01), (.21, .045), (.2, .06), (.182, .064), (.172, .05), (.17, .034)], 64).at(G), M["brass"], lit="vertex", angle=40)
    add("gauge", disc_print(.172, 48).at(G, move(0, 0, .034)), M["print_gauge"], lit="vertex")
    hand = plate(np.array([(-.008, -.035), (.008, -.035), (.0035, .12), (0, .135), (-.0035, .12)]), .003) + lathe([(.012, 0), (.012, .006), (0, .01)], 16)
    o = (G @ np.array([0, 0, .04, 1]))[:3]
    add("hand", hand.at(G, move(0, 0, .04)), M["black"], lit="vertex", group="hand", origin=o)
    ANCHORS["hand"] = {"at": o.tolist(), "axis": G[:3, 2].tolist()}
    add("gauge", Geo.join([tube([(-.16, -.115, .03), (-.16, -.36, .03), (-.10, -.42, .03), (0, -.42, .03), (0, -.21, .03)], .013, 12)]).at(G), M["copper"], lit="vertex")


def gramophone(M):
    T = k.frame((-arc.W, CABINET[1] + .30, .84), (0, -1, 0), (1, 0, 0), (0, 0, 1)) @ move(0, .22, 0)
    parts = [box(.37, .37, .02, .006, grain="x").at(T), box(.34, .34, .11, .006, grain="x").at(T, move(0, 0, .02)), box(.365, .365, .018, .007, grain="x").at(T, move(0, 0, .13))]
    parts += [plate(k.rounded_rect(.27, .06, .008), .01, .006).at(T, move(0, .17, .076), rot("x", -90), scale(1, 1, 1))]
    add("gramophone", Geo.join(parts), M["walnut"], lit="vertex")
    c = T @ np.array([0, .01, .152, 1])
    g = lathe([(0, 0), (.146, 0), (.149, .004), (.146, .009), (.05, .009), (.049, .0095), (0, .0095)], 64)
    add("disc", g.at(move(*c[:3])), M["black"], lit="vertex", group="disc", origin=c[:3], angle=30)
    add("disc", disc_print(.047, 32).at(move(*c[:3]), move(0, 0, .0101)), M["plain"], lit="vertex", group="disc", origin=c[:3], tint=k.srgb("#8f1f1d"))
    add("disc", lathe([(.0035, .009), (.003, .02), (0, .021)], 10).at(move(*c[:3])), M["brass"], lit="vertex", group="disc", origin=c[:3])
    # a nautilus for a horn: a tube whose width follows its own spiral
    phi = np.linspace(-.6 * TAU, 1.42 * TAU, 128)
    b = .178
    rad = .088 * np.exp(b * (phi - TAU))
    width = rad * (1 - math.exp(-b * TAU)) * .60
    t = (phi - phi[0]) / (phi[-1] - phi[0])
    flare = np.clip((t - .86) / .14, 0, 1)
    width = width * (1 + .95 * flare ** 2.2)
    centre = rad - width * .45
    ang = -phi + .02
    path = np.stack([centre * np.cos(ang), np.zeros_like(phi), centre * np.sin(ang)], 1)
    seg = 36
    tt, n, bb = k.frames(path, up=(0, 1, 0))
    th = np.linspace(0, TAU, seg + 1)
    P, tint = [], []
    ivory, rust = k.srgb("#efe2c8"), k.srgb("#9c4a22")
    for i in range(len(phi)):
        ridge = 1 + .05 * flare[i] * np.cos(th * 9)
        ring = path[i] + width[i] * ridge[:, None] * (np.outer(np.cos(th), n[i]) + .92 * np.outer(np.sin(th), bb[i]))
        P.append(ring)
        stripe = .5 + .5 * math.sin(phi[i] * 7.5)
        amount = np.clip((stripe - .40 - .27 * (1 + np.cos(th[:-1]))) * 5, 0, 1) * np.clip(2.1 - t[i] * 2.3, 0, 1)      # flames, widest on the back
        tint.append(ivory + (rust - ivory) * amount[:, None])
    shell = grid(np.array(P), wrap_v=True)
    tint = np.concatenate(tint)
    shell = thicken_tinted(shell, .004)
    H = T @ move(-.02, -.055, .43) @ rot("z", -35)
    add("horn", k.outward(shell).at(H), M["shell_tint"], lit="vertex", tint=np.concatenate([tint, tint * 1.02]), angle=80)
    neck = np.array([(0, -.155, .15), (0, -.16, .22), (-.004, -.145, .27), (-.012, -.10, .305), (-.018, -.06, .325)])
    neck = np.array([np.interp(np.linspace(0, 4, 20), range(5), neck[:, i]) for i in range(3)]).T
    add("gramophone", tube(neck, np.linspace(.013, .02, 20), 14).at(T), M["brass"], lit="vertex")
    arm = np.array([(0, -.15, .185), (.05, -.12, .188), (.085, -.06, .186), (.09, -.005, .182), (.078, .035, .176)])
    arm = np.array([np.interp(np.linspace(0, 4, 18), range(5), arm[:, i]) for i in range(3)]).T
    add("gramophone", tube(arm, .0065, 10).at(T) + lathe([(.0, 0), (.019, .0), (.019, .014), (.0, .02)], 18).at(T, move(.078, .035, .160)), M["brass"], lit="vertex")
    crank = np.array([(.17, .03, .08), (.215, .03, .08), (.22, .03, .075), (.222, .03, .02), (.228, .03, .015), (.265, .03, .015)])
    add("gramophone", tube(crank, .005, 8).at(T), M["brass"], lit="vertex")
    add("gramophone", lathe([(0, 0), (.009, .002), (.011, .02), (.009, .036), (0, .038)], 12).at(T, move(.25, .03, .015), rot("y", 90)), M["walnut"], lit="vertex")
    ANCHORS["gramophone"] = (T @ np.array([0, 0, .35, 1]))[:3].tolist()


def thicken_tinted(geo, t):
    return thicken(geo, t)


def bottle(M):
    """A ship that sank into a bottle instead of the sea."""
    T = k.frame((-arc.W, CABINET[1] - .36, .84), (0, -1, 0), (1, 0, 0), (0, 0, 1)) @ move(0, .2, 0)
    g = [box(.03, .10, .035, .006).at(T, move(sx * .07, 0, 0)) for sx in (-1, 1)]
    add("cradle", Geo.join(g), M["walnut"], lit="vertex")
    R = T @ move(0, 0, .088) @ rot("y", 90)
    prof = [(0, -.135), (.05, -.134), (.062, -.125), (.064, -.10), (.064, .055), (.055, .085), (.034, .108), (.021, .125), (.019, .16), (.023, .163), (.023, .172), (.018, .173), (.016, .16)]
    add("bottle", lathe(prof, 40).at(R), M["glass"], lit=None, group="bottle", angle=60)
    add("bottle-cork", lathe([(0, .15), (.0155, .15), (.0165, .19), (0, .191)], 16).at(R), M["plain"], lit="vertex", tint=k.srgb("#a9794a"))
    H = T @ move(-.02, 0, .052)
    hull = surface(lambda u, v: (.078 * (u - .5) * 2 * (1 + .1 * v), .018 * np.sin(v * math.pi) ** .01 * (1 - np.abs(u - .5) ** 2.2 * 4.4) * (2 * v - 1), .012 * (1 - (1 - np.abs(2 * v - 1)) ** .6) + .008 * np.abs(2 * u - 1) ** 2), 20, 8)
    add("ship", thicken(hull, .0015).at(H), M["plain"], lit="vertex", tint=k.srgb("#6b2f1a"))
    masts = [tube([(x, 0, .0), (x, 0, h)], .0011, 5) for x, h in ((-.036, .055), (.002, .066), (.038, .05))]
    add("ship", Geo.join(masts).at(H), M["walnut"], lit="vertex")
    sails = []
    for x, h in ((-.036, .052), (.002, .062), (.038, .047)):
        for q in range(3):
            z0, z1 = h * (.24 + q * .26), h * (.24 + q * .26 + .22)
            w = .021 * (1 - .22 * q)
            sails.append(thicken(surface(lambda u, v: (x + .003 + .006 * np.sin(u * math.pi) * np.sin(v * math.pi), (u - .5) * 2 * w * (1 - .15 * v), z0 + (z1 - z0) * v), 6, 5), .0006))
    add("ship", Geo.join(sails).at(H), M["linen"], lit="vertex")
    # the sea fills the bottle up to its waterline, and no further
    inner = lambda x: np.interp(x, [p[1] for p in prof[1:9]], [p[0] for p in prof[1:9]]) - .0025
    deep, along = .038, lambda u: -.131 + u * .234
    half = lambda x: np.sqrt(np.maximum(inner(x) ** 2 - deep ** 2, 0))
    top = surface(lambda u, v: (along(u), (2 * v - 1) * half(along(u)), -deep + .0022 * np.sin(u * 42) * np.cos(v * 9) * np.minimum(half(along(u)) / .02, 1)), 40, 8)

    def bowl(u, v):
        x = along(u)
        rim = np.arcsin(np.minimum(deep / inner(x), 1))
        a = -math.pi + rim + v * (math.pi - 2 * rim)
        return x, inner(x) * np.cos(a), inner(x) * np.sin(a)

    add("ship", Geo.join([top, surface(bowl, 40, 12)]).at(T, move(0, 0, .088)), M["plain"], lit="vertex", tint=k.srgb("#1d5a72"))


def on_desk(M):
    x, y = DESK
    T = k.frame((arc.W, y, .751), (0, 1, 0), (-1, 0, 0), (0, 0, 1))
    # the ledger lies open
    L = T @ move(.02, .35, 0) @ rot("z", 180)
    page = lambda s: surface(lambda u, v: (s * u * .215, (v - .5) * .30, .008 + .022 * np.sin(np.clip(u * 1.15, 0, 1) * math.pi) ** .7 * (1 - .55 * u) + .004), 18, 2)
    add("ledger", box(.45, .315, .008, .003).at(L), M["leather"], lit="vertex")
    for s in (-1, 1):
        g = page(s)
        u = np.concatenate([[(.5 + g.v[i][0] / .43, g.v[i][1] / .30 + .5) for i in f] for f in g.f])
        g = g.with_uv(u)
        if s < 0:
            g = Geo(g.v, [f[::-1] for f in g.f], np.concatenate([u[i * 4:i * 4 + 4][::-1] for i in range(len(g.f))]))
        add("ledger-page", g.at(L), M["print_ledger"], lit="vertex")
        # a little inside the edge of the page, so that the page itself does not lie in their shadow
        side = [grid([[(s * .2135 * a, e * .1485, .004) for a in np.linspace(0, 1, 9)], [(s * .2135 * a, e * .1485, .007 + .022 * math.sin(min(a * 1.15, 1) * math.pi) ** .7 * (1 - .55 * a) + .004) for a in np.linspace(0, 1, 9)]]) for e in (-1, 1)]
        side.append(grid([[(s * .2135, -.1485, .004), (s * .2135, .1485, .004)], [(s * .2135, -.1485, .011), (s * .2135, .1485, .011)]]))
        add("ledger-edge", thicken(Geo.join(side), .001).at(L), M["linen"], lit="vertex")
    ANCHORS["ledger"] = (L @ np.array([0, 0, .03, 1]))[:3].tolist()
    t = np.linspace(0, 1, 12)
    add("bookmark", ribbon(np.stack([.004 + .02 * t ** 2, .16 - .37 * t, .02 + .012 * np.sin(t * 3) * (1 - t) - .012 * t ** 4], 1), .012, (1, 0, 0)).at(L), M["ribbon"], lit="vertex")
    # banker's lamp
    P = T @ move(-.44, .17, 0)
    add("desk-lamp", (lathe([(0, 0), (.075, 0), (.078, .008), (.07, .016), (.03, .024), (.012, .035), (.0095, .06), (.0095, .24), (.014, .25), (.0, .262)], 40) + tube([(-.0, 0, .25), (0, .03, .275), (0, .05, .27)], .006, 8)).at(P), M["brass"], lit="vertex", angle=40)
    shade = surface(lambda u, v: ((v - .5) * .24, .05 + .062 * np.cos(u), .235 + .052 * np.sin(u)), 18, 12, (.05, math.pi - .05))
    add("desk-shade", thicken(shade, .004).at(P), M["plain"], lit="vertex", tint=k.srgb("#0f5a3c"))
    add("desk-bulb", tube([(-.095, .05, .245), (.095, .05, .245)], .016, 14).at(P), M["lamp"], lit=None, group="globes")
    # a bell for the bellhop
    B = T @ move(.33, .47, 0)
    o = (B @ np.array([0, 0, 0, 1]))[:3]
    add("bell", lathe([(0, 0), (.047, 0), (.048, .006), (.04, .011), (.012, .013)], 32).at(B), M["black"], lit="vertex", angle=40)
    add("bell", lathe([(.041, .014), (.043, .017), (.0405, .032), (.031, .045), (.016, .052), (.006, .054), (.0055, .062), (.009, .063), (.009, .067), (0, .068)], 36).at(B), M["brass"], lit="vertex", group="bell", origin=o, angle=50)
    # a letter that still has to be posted
    E = T @ move(-.385, .425, .0025) @ rot("z", 173)
    add("letter", surface(lambda u, v: ((u - .5) * .165, (v - .5) * .231, .0036 + .004 * (2 * v - 1) ** 2 * (v > .5) + .0012 * np.sin(u * 3)), 6, 10, uv=lambda u, v: (u, v)).at(E), M["print_letter"], lit="vertex")
    ANCHORS["letter"] = (E @ np.array([0, 0, .01, 1]))[:3].tolist()
    add("envelope", box(.16, .11, .0025, .0008).at(E, move(.088, .062, 0), rot("z", -17)), M["linen"], lit="vertex")
    pen = lathe([(0, 0), (.0008, .002), (.0035, .016), (.0045, .03), (.0052, .10), (.004, .135), (0, .137)], 12).at(E, move(.125, -.10, .0055), rot("z", 158), rot("x", 90))
    add("pen", pen, M["black"], lit="vertex")
    add("inkwell", lathe([(0, 0), (.026, 0), (.028, .006), (.028, .026), (.015, .034), (.013, .042), (.016, .044), (.016, .05), (0, .051)], 24).at(T, move(-.285, .15, .002)), M["plain"], lit="vertex", tint=k.srgb("#12263f"), angle=40)


def tea_table(M):
    c = np.array([1.60, -1.42])
    T = move(*c, 0)
    prof = [(0, .10), (.022, .10), (.03, .13), (.02, .17), (.026, .24), (.034, .30), (.02, .36), (.017, .46), (.03, .50), (.06, .515), (.22, .52), (.232, .525), (.235, .533), (.232, .541), (.0, .543)]
    legs = [tube(np.array([(.015 * 0 + r * math.cos(a), r * math.sin(a), z) for r, z in ((.015, .15), (.07, .145), (.13, .085), (.17, .03), (.20, .012))]), [.016, .016, .013, .011, .013], 10) for a in np.arange(3) * TAU / 3 + .5]
    add("tea-table", Geo.join([lathe(prof, 48)] + legs).at(T).with_uv(None), M["walnut"], lit="vertex", angle=40)
    # doily
    a = np.linspace(0, TAU, 73)
    # cocoa
    m = c + (-.055, .06)
    o = (*m, .544)
    mug = [(0, .002), (.034, .002), (.036, .0), (.038, .004), (.039, .085), (.0375, .088), (.0355, .085), (.0345, .012), (0, .010)]
    t = np.linspace(1.75, -1.75, 20)
    handle = tube(np.stack([.037 + .028 * np.cos(t), 0 * t, .045 + .027 * np.sin(t)], 1), .0055, 12)
    add("mug", (lathe(mug, 36) + handle).at(move(*o), rot("z", 215)), M["plain"], lit="vertex", group="mug", origin=o, tint=k.srgb("#a31a1c"), angle=50)
    add("mug", lathe([(0, .076), (.0353, .076)][::-1], 28).at(move(*o)), M["plain"], lit="vertex", group="mug", origin=o, tint=k.srgb("#4a2614"))
    marsh = Geo.join([k.superball(.013, .013, .011, .45, 12, 8).at(move(*o), move(dx, dy, .079), rot("z", s), rot("x", q)) for dx, dy, s, q in ((.012, .006, 10, 12), (-.012, .010, 40, -8), (-.002, -.014, 70, 20), (.016, -.012, 20, -15))])
    add("mug", marsh, M["linen"], lit="vertex", group="mug", origin=o)
    ANCHORS["mug"] = [m[0], m[1], .64]
    # biscuits
    p = c + (.075, -.05)
    add("dish", lathe([(0, .004), (.055, .003), (.06, 0), (.066, .004), (.10, .012), (.102, .0145), (.098, .0155), (.062, .0085), (0, .0075)], 48).at(move(*p, .543)), M["enamel"], lit="vertex", angle=50)
    r = np.random.default_rng(4)
    fish = np.array([(-.036, 0), (-.022, .013), (.0, .016), (.016, .008), (.024, .002), (.036, .014), (.034, 0), (.036, -.014), (.024, -.002), (.016, -.008), (.0, -.016), (-.022, -.013)])
    shapes = [k.star(5, .03, .015), fish, k.star(6, .029, .02), fish * (-1, 1), k.star(5, .03, .015), k.star(5, .028, .014)]
    dough, ice = [], []
    for i, s in enumerate(shapes):
        A = move(*p, .551 + .0085 * (i // 3) + .001 * i) @ move(.043 * math.cos(i * 2.2 + .4) * (1 if i < 5 else .1), .043 * math.sin(i * 2.2 + .4) * (1 if i < 5 else .1), 0) @ rot("z", r.uniform(0, 360)) @ rot("x", r.uniform(-6, 6))
        dough.append(plate(s, .007, .0022).at(A))
        c0 = s.mean(0)
        ring = np.append(c0 + (s - c0) * .70, np.full((len(s), 1), .0078), 1)
        ice.append(tube(ring, .0011, 5, closed=True).at(A))
    add("biscuits", Geo.join(dough), M["plain"], lit="vertex", group="biscuits", origin=(*p, .55), tint=k.srgb("#9a5a26"))
    add("biscuits", Geo.join(ice), M["linen"], lit="vertex", group="biscuits", origin=(*p, .55))


def gifts(M):
    r = np.random.default_rng(12)
    t = TREE
    items = [  # x, y, width, depth, height, turn, paper, ribbon
        (-.62, -.58, .30, .30, .20, 14, "wrap_fish", "brass"), (-.12, -.86, .24, .34, .14, -20, "wrap_stripe", "ribbon"),
        (-.92, -.22, .22, .22, .24, 32, "wrap_snow", "ribbon"), (.38, -.74, .34, .26, .22, 8, "wrap_snow", "brass"),
        (-.60, -.56, .20, .20, .13, 40, "wrap_stripe", "ribbon"), (.42, -.72, .18, .22, .12, -28, "wrap_fish", "brass"),
        (-.80, .30, .28, .20, .17, -12, "wrap_fish", "ribbon"), (-.36, -.22, .26, .26, .16, 25, "wrap_snow", "brass")]
    lift = {4: .20, 5: .22}
    names = []
    for i, (dx, dy, w, d, h, a, paper, rib) in enumerate(items):
        o = np.array([t[0] + dx, t[1] + dy, lift.get(i, 0)])
        G = move(*o) @ rot("z", a)
        name = f"gift{i}"
        g = box(w, d, h, .005)
        add(name, g.at(G), M[paper], lit="vertex", group=name, origin=o + (0, 0, h / 2))
        e = .0014
        bands = [box(.026, d + 2 * e, h + e, .001).at(G), box(w + 2 * e, .026, h + e, .001).at(G)]
        b = bow(.62 + .3 * w, .04, .09, .2)
        b = b.at(rot("x", -90)) if False else b
        top = Geo.join([bow_flat(.75 + 1.1 * w).at(G, move(0, 0, h + .003), rot("z", r.uniform(20, 70)))])
        add(name, Geo.join(bands + [top]), M["ribbon" if rib == "ribbon" else "gold"], lit="vertex", group=name, origin=o + (0, 0, h / 2), angle=70)
        names.append(name)
    ANCHORS["gifts"] = names


def bow_flat(size=1.0):
    """The rosette on top of a present: loops standing around a knot."""
    parts = []
    for i in range(7):
        a = i * TAU / 7
        t = np.linspace(0, 1, 18)
        out = .058 * np.sin(math.pi * t) ** .8
        up = .030 * np.sin(TAU * t) * .8 + .026 * np.sin(math.pi * t)
        path = np.stack([out * math.cos(a), out * math.sin(a), np.maximum(up, 0) + .002], 1)
        parts.append(ribbon(path, .017 * (.4 + .6 * np.sin(math.pi * t) ** .5), (-math.sin(a), math.cos(a), 0)))
    parts.append(ball(.011, 10, 8).at(move(0, 0, .012)))
    return Geo.join(parts).at(scale(size))


def stockings(M):
    """Eight in a row, all the same size. The bellhop is an octopus."""
    a = np.array([STOVE[0] - .10, STOVE[1] - .46, 1.86])
    b = np.array([arc.W - arc.RIB_D - .02, -.90, 1.80])
    t = np.linspace(0, 1, 40)
    line = lambda u: a + (b - a) * u - np.array([0, 0, .16]) * (4 * u * (1 - u))
    add("clothesline", tube(np.array([line(u) for u in t]), .0045, 7), M["linen"], lit="vertex")

    def sock(p):
        q = p * (1, 1.75, 1)
        leg = k.d_limb(q, (0, 0, -.02), (-.002, 0, -.115), .034, .031)
        foot = k.d_limb(q, (.002, 0, -.128), (.060, 0, -.142), .031, .026)
        return k.blend(leg, foot, .018)
    g = k.cached("sock", lambda: k.reduce(k.sculpt(sock, (-.06, -.03, -.19), (.10, .03, .03), .0055), 900), inspect.getsource(sock))
    uv = np.concatenate([[(g.v[i][0] * 1.9 + .02, g.v[i][2] * 1.9) for i in f] for f in g.f])
    cuff = lathe([(.0, .012), (.036, .012), (.043, .0), (.0445, -.018), (.041, -.036), (.034, -.04), (0, -.04)][::-1], 24).at(scale(1, .62, 1))
    d = (b - a) / np.linalg.norm(b - a)
    side = k.unit(np.cross((0, 0, 1), d))
    for i in range(8):
        u = .09 + i * .117
        p = line(u) - np.array([0, 0, .035])
        spin = [6, -9, 4, 12, -5, 8, -12, 3][i]
        S = k.frame(p, d, side, (0, 0, 1)) @ rot("y", spin * .5) @ rot("z", spin)
        add("sock", g.with_uv(uv + (.09 * i, .13 * i)).at(S), M["stocking" if i % 2 == 0 else "blanket_small"], lit="vertex", angle=80)
        add("sock-cuff", cuff.at(S, move(0, 0, .018)), M["fur"], lit="vertex", angle=80)
        add("peg", box(.008, .012, .045, .002).at(S, move(0, 0, .012)), M["walnut"], lit="vertex")


def diver(M):
    X = move(*DIVER, 0) @ rot("z", 28 + 180)       # looks into the room
    add("diver-stand", lathe([(0, 0), (.33, 0), (.34, .012), (.34, .035), (.325, .05), (0, .052)], 48).at(X).with_uv(None), M["walnut"], lit="vertex", angle=40)

    def suit(p):
        x, y, z = p.T
        q = np.stack([np.abs(x), y, z], 1)
        joint = np.exp(-((z - .50) / .10) ** 2) + np.exp(-((z - 1.10) / .09) ** 2) + np.exp(-((z - .16) / .07) ** 2)
        fold = (.0022 + .0055 * joint) * np.sin(z * 84 + 2.2 * np.sin(x * 17 + z * 9) + y * 15) + .0045 * np.sin(z * 21 + x * 33 + 1.5 * np.sin(y * 19)) * np.sin(x * 27 - z * 13)
        torso = k.d_egg(q, (0, 0, 1.17), (.235, .165, .30))
        belly = k.d_egg(q, (0, -.005, .94), (.215, .165, .20))
        leg = k.d_chain(q, [(.095, 0, .86), (.125, -.012, .50), (.135, 0, .20)], [.108, .088, .082], .03)
        arm = k.d_chain(q, [(.215, 0, 1.34), (.315, .0, 1.10), (.322, .055, .86)], [.085, .070, .056], .03)
        d = k.blend(torso, belly, .08)
        d = k.blend(d, leg, .05)
        d = k.blend(d, arm, .045)
        return d + fold
    g = k.cached("suit", lambda: k.reduce(k.sculpt(suit, (-.46, -.26, .08), (.46, .28, 1.52), .0135), 13000), inspect.getsource(suit))
    add("diver-suit", k.uv_box(g).at(X), M["canvas"], lit="vertex", angle=80)

    def glove(p):
        d = k.d_egg(p, (0, 0, -.05), (.036, .024, .05))
        for i in range(4):
            fx = -.024 + i * .016
            d = k.blend(d, k.d_chain(p, [(fx, .0, -.085), (fx * 1.15, .012, -.125), (fx * 1.1, .03, -.145)], [.0115, .0105, .009], .006), .010)
        return k.blend(d, k.d_chain(p, [(.03, .0, -.04), (.052, .012, -.07), (.054, .024, -.095)], [.013, .012, .010], .006), .014)
    hand = k.cached("glove", lambda: k.reduce(k.sculpt(glove, (-.07, -.05, -.18), (.09, .06, .02), .0048), 1500), inspect.getsource(glove))
    for s in (-1, 1):
        H = X @ move(s * .322, .058, .86) @ rot("x", 8)
        add("diver-glove", hand.at(H, scale(s, 1, 1), move(0, 0, -.005)), M["leather"], lit="vertex", angle=80)
        add("diver-glove", lathe([(.056, -.035), (.062, -.03), (.062, .01), (.056, .016)], 28).at(H), M["leather"], lit="vertex")
        boot = X @ move(s * .135, .0, .05)
        add("diver-boot", k.superball(.135, .30, .17, .55, 28, 14).at(boot, move(0, .035, .085)).with_uv(None), M["leather"], lit="vertex")
        add("diver-boot", k.superball(.139, .15, .09, .5, 28, 12).at(boot, move(0, .125, .055)), M["brass"], lit="vertex")
        add("diver-boot", box(.15, .32, .035, .01).at(boot, move(0, .035, 0)), M["black"], lit="vertex")
        for z in (.13, .17):
            add("diver-boot", tube(np.stack([.0905 * np.cos(np.linspace(0, TAU, 28, endpoint=False)), .0905 * np.sin(np.linspace(0, TAU, 28, endpoint=False)), np.full(28, z)], 1), .007, 6, closed=True).at(boot), M["leather"], lit="vertex")
    add("diver-belt", tube(np.stack([.232 * np.cos(np.linspace(0, TAU, 40, endpoint=False)), .182 * np.sin(np.linspace(0, TAU, 40, endpoint=False)), .985 + .012 * np.cos(np.linspace(0, TAU, 40, endpoint=False) * 2)], 1), .020, 8, closed=True, squash=.45), M["leather"], lit="vertex") if False else None
    belt = surface(lambda u, v: (.236 * np.cos(u), .184 * np.sin(u), .955 + v * .055), 48, 3, (0, TAU), wrap_u=True)
    add("diver-belt", thicken(k.outward(belt), .008).at(X), M["leather"], lit="vertex")
    weights = [box(.058, .022, .075, .006).at(X, move(.243 * math.sin(a), .192 * math.cos(a), .944), rot("z", -math.degrees(a))) for a in (-.95, -.5, .5, .95)]
    add("diver-weights", Geo.join(weights), M["iron_dark"], lit="vertex")
    add("diver-belt", box(.06, .014, .05, .006).at(X, move(0, .192, .957)), M["brass"], lit="vertex")

    # breastplate
    oval = lambda prof, sy: lathe(prof, 56).at(scale(1, sy, 1))
    add("corselet", oval([(.285, 1.36), (.292, 1.375), (.288, 1.40), (.262, 1.435), (.222, 1.465), (.180, 1.49), (.158, 1.515), (.152, 1.54)], .76).at(X), M["copper"], lit="vertex", angle=60)
    add("corselet", oval([(.292, 1.352), (.305, 1.355), (.307, 1.372), (.292, 1.38)], .76).at(X), M["brass"], lit="vertex", angle=40)
    studs = [lathe([(.0, .02), (.006, .018), (.0065, .006), (.012, .005), (.012, 0)][::-1], 8).at(X, move(.297 * math.cos(a), .297 * .76 * math.sin(a), 1.378)) for a in np.arange(12) * TAU / 12 + .26]
    add("corselet", Geo.join(studs), M["brass"], lit="vertex", angle=35)
    # helmet
    c = np.array([0, 0, 1.70])
    C = X @ move(*c)
    add("helmet", lathe([(.150, -.175), (.166, -.172), (.170, -.150), (.158, -.138), (.150, -.13)], 48).at(C), M["brass"], lit="vertex", angle=40)
    a = np.linspace(-.86, TAU / 4, 22)
    add("helmet", lathe(np.stack([.183 * np.cos(a), .183 * np.sin(a) * 1.02], 1), 64).at(C), M["copper"], lit="vertex")
    def port(yaw, pitch, r, bars):
        P = C @ rot("z", -yaw) @ rot("x", pitch) @ k.frame((0, .150, 0), (-1, 0, 0), (0, 0, 1), (0, 1, 0))
        add("helmet", lathe([(r, .0), (r + .016, .0), (r + .018, .03), (r + .014, .042), (r + .004, .046), (r - .002, .04), (r - .002, .028)], 40).at(P), M["brass"], lit="vertex", angle=40)
        if bars:
            add("helmet-glass", disc_print(r, 32).at(P, move(0, 0, .035)), M["shell_tint"], lit="vertex", tint=k.srgb("#0c161b"))
        if bars:
            rods = [tube([(q, -math.sqrt(r * r - q * q), .044), (q, math.sqrt(r * r - q * q), .044)], .003, 6) for q in (-r * .42, r * .42)]
            add("helmet", Geo.join(rods).at(P), M["brass"], lit="vertex")
        nuts = [lathe([(.0, .012), (.006, .01), (.007, 0)][::-1], 6).at(P, move((r + .011) * math.cos(b), (r + .011) * math.sin(b), .043)) for b in np.arange(8) * TAU / 8 + .39]
        add("helmet", Geo.join(nuts), M["brass"], lit="vertex", angle=35)
        return P
    front = port(0, 0, .072, False)
    port(74, 0, .050, True)
    port(-74, 0, .050, True)
    ANCHORS["visor"] = {"at": (front @ np.array([0, 0, .036, 1]))[:3].tolist(), "right": front[:3, 0].tolist(), "up": front[:3, 1].tolist(), "out": front[:3, 2].tolist(), "r": .072}
    hose = np.array([(-.12, -.13, 1.74), (-.18, -.21, 1.72), (-.25, -.27, 1.52), (-.24, -.30, 1.15), (-.30, -.26, .70), (-.36, -.10, .28), (-.30, .16, .08), (-.10, .30, .075), (.16, .30, .075)])
    hose = np.array([np.interp(np.linspace(0, 8, 90), range(9), hose[:, i]) for i in range(3)]).T
    from scipy.ndimage import gaussian_filter1d
    hose = gaussian_filter1d(hose, 4, axis=0, mode="nearest")
    ripples = .0135 + .0016 * np.sin(np.arange(90) * TAU / 3)
    add("hose", tube(hose, ripples, 10).at(X), M["black"], lit="vertex")
    add("helmet", lathe([(0, 0), (.02, 0), (.022, .02), (.016, .03), (.015, .045), (0, .046)], 18).at(C, rot("z", 42), rot("x", 38), k.frame((0, -.165, .06), (1, 0, 0), (0, 0, 1), (0, -1, 0))), M["brass"], lit="vertex", angle=40)

    # and a hat, because it is Christmas
    hat_origin = (C @ np.array([0, 0, .17, 1]))[:3]
    t = np.linspace(0, 1, 26)
    bend = t ** 1.7
    path = np.stack([.02 * t + .185 * bend ** 1.5, -.02 * t, .0 + .235 * np.sin(np.clip(t * 1.25, 0, 1) * TAU / 4) - .16 * bend ** 2.2], 1)
    width = .142 * (1 - t) ** .8 + .012
    tt, n, bb = k.frames(path)
    th = np.linspace(0, TAU, 33)
    P = np.array([path[i] + width[i] * (1 + .035 * np.sin(th * 3 + i * .5) * (t[i] > .1) + .02 * np.sin(i * 1.1))[:, None] * (np.outer(np.cos(th), n[i]) + np.outer(np.sin(th), bb[i])) for i in range(26)])
    hat = k.outward(grid(P, wrap_v=True))
    Hm = C @ move(.0, -.01, .105) @ rot("x", 7) @ rot("y", 4)
    o = Hm[:3, 3]
    add("hat", hat.at(Hm), M["velvet_red"], lit="vertex", group="hat", origin=o, angle=80)
    rr = np.random.default_rng(3)

    def fluff(geo, amount, freq):
        v = geo.v
        n = np.zeros_like(v)
        for f, m in zip(geo.f, k.face_normals(v, geo.f)):
            n[list(f)] += m
        q = np.sin(v @ np.array([freq, freq * .7, freq * 1.3])) * np.sin(v @ np.array([-freq * .8, freq * 1.2, freq * .5]) + 1)
        return Geo(v + k.unit(n) * amount * (q + rr.normal(0, .35, len(v)))[:, None], geo.f, geo.uv)
    band = tube(np.append(circle(.150, 72), np.full((72, 1), .008), 1), .031, 18, closed=True)
    add("hat", fluff(band, .0035, 120).at(Hm), M["fur"], lit="vertex", group="hat", origin=o, angle=80)
    add("hat", fluff(ball(.040, 28, 18), .004, 130).at(Hm, move(*path[-1]), move(.018, 0, -.016)), M["fur"], lit="vertex", group="hat", origin=o, angle=80)
    ANCHORS["hat"] = o.tolist()


def bows(M):
    """Red ribbon wherever a garland meets a rib."""
    for s in (-1, 1):
        for y in arc.RIBS:
            T = k.frame((s * (arc.W - .155), y, 2.13), (0, -s, 0), (s, 0, 0), (0, 0, 1)) @ rot("z", 180)
            add("bow", bow(.95, .05, .24).at(T), M["ribbon"], lit="vertex", angle=70)
    door = k.frame((0, -arc.L + .135, 1.66 - .245), (-1, 0, 0), (0, -1, 0), (0, 0, 1))
    add("bow", bow(1.05, .05, .15).at(door), M["ribbon"], lit="vertex", angle=70)
    big = k.frame((0, arc.L - .34, 1.9 + 1.80), (1, 0, 0), (0, 1, 0), (0, 0, 1))
    add("bow", bow(2.5, .062, .19).at(big), M["ribbon"], lit="vertex", angle=70)


def duck(M):
    """Every bath toy dreams of this posting."""
    o = np.array([-.62, 3.24, .505])
    T = move(*o) @ rot("z", -62) @ scale(1.15)

    def body(p):
        q = p.copy()
        d = k.d_egg(q, (0, 0, .042), (.058, .044, .042))
        d = k.blend(d, k.d_limb(q, (-.040, 0, .055), (-.070, 0, .078), .020, .008), .03)      # tail
        d = k.blend(d, k.d_ball(q, (.040, 0, .098), .034), .016)
        m = np.stack([q[:, 0], np.abs(q[:, 1]), q[:, 2]], 1)
        d = k.blend(d, k.d_egg(m, (-.008, .040, .050), (.034, .011, .020)), .006)
        return np.maximum(d, -(p[:, 2] - .004))

    def beak(p):
        a = k.d_egg(p, (.078, 0, .092), (.020, .017, .0055))
        b = k.d_egg(p, (.074, 0, .083), (.015, .013, .0045))
        return k.blend(a, b, .003)
    g = k.cached("duck", lambda: k.reduce(k.sculpt(body, (-.09, -.06, -.002), (.09, .06, .14), .0036), 3600), inspect.getsource(body))
    add("duck", g.at(T), M["plain"], lit="vertex", group="duck", origin=o, tint=k.srgb("#f5b81c"), angle=80)
    g = k.cached("beak", lambda: k.reduce(k.sculpt(beak, (.05, -.03, .07), (.11, .03, .11), .0022), 700), inspect.getsource(beak))
    add("duck", g.at(T), M["plain"], lit="vertex", group="duck", origin=o, tint=k.srgb("#e8601c"), angle=80)
    eyes = [ball(.0055, 12, 8).at(T, move(.064, s * .0195, .106)) for s in (-1, 1)]
    add("duck", Geo.join(eyes), M["black"], lit="vertex", group="duck", origin=o)
    H = T @ move(.036, 0, .122) @ rot("y", -8)
    t = np.linspace(0, 1, 14)
    path = np.stack([-.004 * t - .040 * t ** 2.4, .012 * t ** 2, .052 * np.sin(np.clip(t * 1.3, 0, 1) * TAU / 4) - .030 * t ** 3], 1)
    add("duck", tube(path, .0265 * (1 - t) ** .8 + .003, 16).at(H), M["velvet_red"], lit="vertex", group="duck", origin=o, angle=80)
    add("duck", tube(np.append(circle(.0275, 28), np.full((28, 1), .002), 1), .0072, 10, closed=True).at(H), M["fur"], lit="vertex", group="duck", origin=o, angle=80)
    add("duck", ball(.0095, 12, 8).at(H, move(*path[-1])), M["fur"], lit="vertex", group="duck", origin=o, angle=80)
    ANCHORS["duck"] = o.tolist()


def cat(M):
    """She came with the ship. She has slept through worse."""
    o = np.array([-2.12, .42, .665])
    T = move(*o) @ rot("z", 48) @ scale(1.12)
    ring = np.arange(9)
    spine = [(.135 * math.cos(a), .115 * math.sin(a), .075 + .012 * math.sin(a * 1.5)) for a in np.linspace(math.radians(-38), math.radians(196), 9)]
    fat = [.066, .076, .083, .086, .088, .090, .088, .084, .066]
    head = np.array([.098, -.118, .080])

    def body(p):
        d = k.d_chain(p, spine, fat, .05)
        d = k.blend(d, k.d_egg(p, (-.105, -.02, .062), (.07, .095, .066)), .04)             # the haunch
        tail = [(-.12, -.11, .045), (-.06, -.165, .035), (.03, -.185, .030), (.10, -.180, .028), (.165, -.145, .027)]
        d = k.blend(d, k.d_chain(p, tail, [.034, .030, .027, .025, .020], .02), .012)
        h = k.d_egg(p, head, (.060, .056, .050))
        h = k.blend(h, k.d_egg(p, head + (.010, -.046, -.012), (.029, .024, .021)), .018)     # muzzle
        d = k.blend(d, h, .016)
        d = k.blend(d, k.d_limb(p, (.05, -.085, .030), (.085, -.165, .026), .027, .024), .012)    # paws under the chin
        d = k.blend(d, k.d_limb(p, (.13, -.09, .030), (.135, -.165, .024), .026, .022), .012)
        for s in (-1, 1):                                                                     # ears
            e = np.array([s * .034, .010, .040]) + head
            q = p - e
            c = np.abs(q @ np.array([.0, .5, -.0])) * 1.6
            cone = np.maximum(np.maximum(np.abs(q[:, 0] - s * q[:, 2] * .22) - (.026 - q[:, 2] * .62), np.abs(q[:, 1]) - .009 + q[:, 2] * .08), -q[:, 2] - .012)
            d = k.blend(d, cone, .007)
        return np.maximum(d, -(p[:, 2] - .002)) + .0014 * np.sin(p[:, 0] * 210) * np.sin(p[:, 1] * 190) * np.sin(p[:, 2] * 230)
    g = k.cached("cat", lambda: k.reduce(k.sculpt(body, (-.27, -.24, -.004), (.27, .24, .20), .0062), 13000), inspect.getsource(body), spine, fat, head)
    # tabby stripes run across the spine
    c = np.array(spine)
    dist = np.linalg.norm(g.v[:, None] - c[None], axis=2)
    near = dist.argmin(1)
    w = np.exp(-(dist / .05) ** 2)
    along_ = (w * np.arange(9)).sum(1) / np.maximum(w.sum(1), 1e-9)
    ginger, dark, cream = k.srgb("#c9702a"), k.srgb("#8a3f12"), k.srgb("#f4e2c8")
    stripe = np.clip(np.sin(along_ * 5.2 + 1.2 * np.sin(g.v[:, 2] * 40)) * 2.2 - .9, 0, 1) * np.clip((g.v[:, 2] - .035) * 22, 0, 1)
    hd = np.linalg.norm(g.v - head, axis=1)
    onhead = hd < .068
    q = g.v - head
    stripe[onhead] = (np.clip(np.sin(q[onhead][:, 0] * 260) * 2 - .5, 0, 1) * np.clip((q[onhead][:, 2] - .016) * 60, 0, 1))
    tail = (g.v[:, 1] < -.13) & (g.v[:, 2] < .066) & (hd > .075)
    stripe[tail] = np.clip(np.sin(g.v[tail][:, 0] * 150) * 2 - .4, 0, 1)
    tint = ginger + (dark - ginger) * stripe[:, None]
    muzzle = np.clip(1.25 - np.linalg.norm((g.v - (head + (.010, -.050, -.016))) / (.036, .030, .022), axis=1), 0, 1) * 2.2
    paws = np.clip((.030 - np.minimum(np.linalg.norm(g.v - (.088, -.172, .024), axis=1), np.linalg.norm(g.v - (.136, -.172, .022), axis=1))) * 60, 0, 1)
    pale = np.clip(np.maximum(muzzle, paws), 0, 1)
    tint = tint + (cream - tint) * pale[:, None]
    add("cat", g.at(T), M["cloth_soft"], lit="vertex", group="cat", origin=o, tint=tint, angle=100)
    F = T @ move(*head)
    line = lambda pts, r=.0016: tube(np.array(pts), r, 5)
    def on_face(px, pz):                                                                   # finds the fur there
        near = (np.abs(q[:, 0] - px) < .0065) & (np.abs(q[:, 2] - pz) < .0065)
        return (px, float(q[near, 1].min()) - .0004, pz)
    shut = [line([on_face(.007 + s * a, b) for a, b in ((.0135, .0085), (.0185, .0035), (.025, .0020), (.0315, .0035), (.0365, .0085))], .0019) for s in (-1, 1)]
    add("cat", Geo.join(shut).at(F), M["black"], lit="vertex", group="cat", origin=o)
    add("cat", k.superball(.012, .007, .008, .9, 10, 6).at(F, move(.010, -.0695, -.003)), M["plain"], lit="vertex", group="cat", origin=o, tint=k.srgb("#c9665e"))
    whisk = [line([(.010 + s * .016, -.062, -.010 + j * .004), (.010 + s * .045, -.066, -.012 + j * .009), (.010 + s * .075, -.058, -.018 + j * .014)], .0005) for s in (-1, 1) for j in (-1, 0, 1)]
    add("cat", Geo.join(whisk).at(F), M["fur"], lit="vertex", group="cat", origin=o)
    # a red collar with a bell
    ANCHORS["cat"] = o.tolist()


def suitcase(M):
    o = np.array([-1.28, -3.18, 0])
    T = move(*o) @ rot("z", 14)
    w, d, h = .62, .20, .42
    add("suitcase", k.uv_box(k.fine(box(w, d, h, .022, 3), 7), "x").at(T, move(0, 0, .012)), M["leather"], lit="vertex", group="suitcase", origin=o + (0, 0, .2))
    corners = [k.superball(.075, .075, .075, .45, 12, 8).at(T, move(sx * (w / 2 - .032), sy * (d / 2 - .032), .012 + (.032 if sz < 0 else h - .032))) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    add("suitcase", Geo.join(corners), M["brass"], lit="vertex", group="suitcase", origin=o + (0, 0, .2))
    straps = [sweep(np.array([(0, -d / 2 - .003, .012), (0, -d / 2 - .003, h + .015), (0, d / 2 + .003, h + .015), (0, d / 2 + .003, .012)]), np.array([(-.003, -.019), (.003, -.019), (.003, .019), (-.003, .019)]), (1, 0, 0)).at(T, move(sx * .17, 0, 0)) for sx in (-1, 1)]
    add("suitcase", Geo.join(straps), M["canvas"], lit="vertex", group="suitcase", origin=o + (0, 0, .2), angle=40)
    a = np.linspace(0, math.pi, 14)
    add("suitcase", tube(np.stack([.075 * np.cos(a) * 1.0, 0 * a, h + .012 + .042 * np.sin(a) ** .6], 1), .0095, 10).at(T), M["leather"], lit="vertex", group="suitcase", origin=o + (0, 0, .2))
    for i, (px, pz, ww, hh, turn, tint) in enumerate(((-.03, .27, .13, .09, -8, "#1d5a72"), (.245, .30, .075, .075, 12, "#c98a2b"), (-.245, .15, .08, .11, 6, "#e9e2cf"), (.03, .12, .10, .065, 5, "#a01518"))):
        add("suitcase", box(ww, hh, .0016, .0005).at(T, k.frame((px, d / 2 + .0, pz), (-1, 0, 0), (0, 0, 1), (0, 1, 0)), rot("z", turn)), M["plain"], lit="vertex", group="suitcase", origin=o + (0, 0, .2), tint=k.srgb(tint))


def build(M):
    for step in (duck, cat, suitcase, sconces, chandelier, binnacle, switches, night_board, back_wall, gramophone, bottle, on_desk, tea_table, gifts, stockings, diver, bows):
        step(M)
