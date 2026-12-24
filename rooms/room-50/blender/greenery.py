"""
The tree, the garlands and the wreath.

Everything green is one and the same fir twig, set about five thousand times.
The app draws the twigs as instances, so only their positions are exported. For
the light bake they are also poured into one big mesh that throws real shadows.
"""
import math

import bpy
import numpy as np

import architecture as arc
import kit as k
from kit import TAU, Geo, add, ball, circle, lathe, move, plate, rot, scale, surface, tube
from props import TREE

TWIG = .17                 # length of a full-size twig
PLACES = []                # (matrix, size, shade) for each twig
BULBS = []                 # (x, y, z, group) for each light
WHERE = []                 # which part of the room a twig belongs to
MARKS = {}
FULL, LIGHT = (88, 1, .0020), (56, 2, .0027)   # needles, seed, half width: for the tree, for the garlands
rng = np.random.default_rng(1225)


def twig(needles=88, seed=1, width=.0020):
    """A sprig along +Z whose needles are single long triangles."""
    r = np.random.default_rng(seed)
    v, f, n = [], [], []
    for i in range(needles):
        t = (i + r.random() * .6) / needles
        z = TWIG * (.03 + .93 * t)
        a = i * 2.39996 + r.normal(0, .25)
        side = np.array([math.cos(a), .60 * math.sin(a), 0])
        lean = math.radians(30 + 34 * (1 - t) + r.normal(0, 7))
        d = k.unit(side * math.sin(lean) + np.array([0, 0, math.cos(lean)]))
        length = .0245 * (1 - .38 * t ** 3) * r.uniform(.8, 1.15)
        across = k.unit(np.cross(d, r.normal(size=3)))
        w = width
        p = np.array([0, 0, z])
        q = p + d * length + np.array([0, 0, .003])
        m = len(v)
        v += [p - across * w, p + across * w, q]
        f.append((m, m + 1, m + 2))
        n += [k.unit(side * .8 + d * .5)] * 3
    stem = tube([(0, 0, 0), (.001, 0, TWIG * .5), (0, 0, TWIG * .96)], [.0032, .0024, .0012], 5, caps=False)
    base = len(v)
    from kit import face_normals
    sn = np.zeros_like(stem.v)
    for face, m in zip(stem.f, face_normals(stem.v, stem.f)):
        sn[list(face)] += m
    v += list(stem.v)
    n += list(k.unit(sn))
    for face in stem.f:
        f += [tuple(base + face[j] for j in tri) for tri in ((0, 1, 2), (0, 2, 3))]
    kind = np.concatenate([np.tile([0., 0., 1.], needles), np.full(len(stem.v), -1.)])  # 0 needle base, 1 tip, -1 bark
    return np.array(v), np.array(f), np.array(n), kind


def place(at, direction, size=1.0, up=None, shade=1.0, where="tree"):
    up = rng.normal(size=3) if up is None else np.asarray(up, float) + rng.normal(size=3) * .25
    PLACES.append((k.look(at, direction, up) @ scale(size), size, shade))
    WHERE.append(where)


def tree(M):
    x, y, _ = TREE
    z0, z1 = .50, 2.70
    reach = lambda z: .90 * np.clip(1 - (z - z0) / (z1 - z0), 0, 1) ** .86 + .05
    wood = [tube([(x, y, .2), (x, y, 1.4), (x, y, z1 - .02)], [.036, .026, .006], 10)]
    z = z0
    turn = 0.0
    while z < z1 - .10:
        h = (z - z0) / (z1 - z0)
        count = int(round(10 - 4 * h))
        turn += 1.1
        for i in range(count):
            for minor in (0, 1):
                a = turn + (i + .5 * minor) * TAU / count + rng.normal(0, .12)
                zz = z + minor * .065 + rng.normal(0, .018)
                length = reach(zz) * rng.uniform(.90, 1.06) * (.80 if minor else 1)
                rise = math.radians(-9 + 46 * h ** 1.4 + rng.normal(0, 3.5))
                d = np.array([math.cos(a), math.sin(a), 0])
                t = np.linspace(0, 1, 9)
                sag = .13 * length * (1 - h)
                path = np.array([x, y, zz]) + d * (length * t * math.cos(rise))[:, None] + np.array([0, 0, 1.0]) * (length * t * math.sin(rise) - sag * 2.6 * t * (1 - t) + .05 * length * t ** 3)[:, None]
                # keep out of the walls
                path[:, 0] = np.minimum(path[:, 0], [arc.vault_x(q) - .07 for q in path[:, 2]])
                path[:, 1] = np.minimum(path[:, 1], arc.L - .16)
                wood.append(tube(path, np.linspace(.0085, .003, 9) * (.6 + .4 * length), 5))
                T = k.unit(np.gradient(path, axis=0))
                s = .10 + .05 * rng.random()
                k_ = 0
                while s < length - .03:
                    u = s / length
                    p = np.array([np.interp(u, t, path[:, q]) for q in range(3)])
                    tt = np.array([np.interp(u, t, T[:, q]) for q in range(3)])
                    right = k.unit(np.cross(tt, (0, 0, 1)))
                    lift = np.cross(right, tt)
                    size = .62 + .62 * min(1, (1 - u) * length / .22)
                    size *= .72 + .28 * min(1, s / .25)
                    shade = np.clip(.25 + .85 * (s + .05) / reach(zz), .2, 1)
                    for sg in (-1, 1):
                        yaw = math.radians(rng.uniform(38, 62))
                        dd = tt * math.cos(yaw) + right * sg * math.sin(yaw) + lift * rng.normal(.10, .16)
                        place(p, dd, size * rng.uniform(.95, 1.2), lift, shade)
                    if k_ % 2 == 0:
                        place(p, tt * .8 + lift * rng.uniform(.25, .6) + right * rng.normal(0, .3), size * .8, right, shade)
                    k_ += 1
                    s += .056
                place(path[-1] - T[-1] * .06, T[-1], rng.uniform(.75, .95), None, 1)
        z += .155 - .045 * h
    for i in range(7):  # the very top
        a = i * TAU / 7
        place((x, y, z1 - .16 + .012 * i), (math.cos(a) * .55, math.sin(a) * .55, .9), .75, None, 1)
    place((x, y, z1 - .10), (0, 0, 1), .8, None, 1)
    add("trunk", Geo.join(wood).with_uv(None), M["walnut"], lit="vertex", group="tree", origin=(x, y, .3))

    # copper tub with a rope around it
    tub = [(0, 0), (.17, 0), (.18, .012), (.195, .16), (.215, .33), (.228, .345), (.226, .36), (.21, .36), (.205, .34), (.20, .31), (0, .31)]
    add("tub", lathe(tub, 56).at(move(x, y, 0)), M["copper"], lit="vertex", angle=50)
    add("tub", lathe([(0, .315), (.10, .33), (.203, .315)][::-1], 40).at(move(x, y, 0)), M["plain"], lit="vertex", tint=k.srgb("#e8edf2"))
    rope = []
    for q in range(3):
        a = np.linspace(0, TAU, 90, endpoint=False)
        rope.append(tube(np.stack([x + .204 * np.cos(a), y + .204 * np.sin(a), .17 + q * .021 + 0 * a], 1), .0105 + .0014 * np.sin(a * 45), 7, closed=True))
    add("tub", Geo.join(rope), M["canvas"], lit="vertex")

    # nothing on top: the holder waits for a star
    MARKS["treetop"] = [float(x), float(y), float(z1) + .11]
    add("holder", lathe([(.0, 0), (.026, 0), (.022, .03), (.012, .075), (.016, .08), (.010, .10), (.004, .13), (0, .132)], 20).at(move(x, y, z1 - .02)), M["brass"], lit="vertex", group="tree", origin=(x, y, .3), angle=40)

    surface_at = lambda zz, a, f=1.0: np.array([x + math.cos(a) * reach(zz) * f, y + math.sin(a) * reach(zz) * f, zz - .05 * (1 - (zz - z0) / (z1 - z0))])
    room_side = lambda p: p[0] < arc.W - .12 and p[1] < arc.L - .18

    # lights wind around it
    n = 170
    for i in range(n):
        t = (i + .5) / n
        zz = z0 + .02 + (z1 - z0 - .12) * (1 - (1 - t) ** .62)
        p = surface_at(zz, i * 2.39996, rng.uniform(.80, 1.0))
        if room_side(p):
            BULBS.append((*p, 0))
    trims(M, surface_at, room_side, z0, z1)


GLASS = [("#b3141c", .10), ("#c98a2b", .12), ("#0f6f73", .10), ("#e9e2d6", .16), ("#7a0f2a", .10)]
BALLS = []   # (x, y, z, r, colour index)


def trims(M, surface_at, room_side, z0, z1):
    # glass balls, exported as instances
    taken = []
    tries = 0
    while len(taken) < 74 and tries < 6000:
        tries += 1
        zz = z0 + .04 + (z1 - z0 - .30) * rng.random() ** 1.35
        a = rng.uniform(0, TAU)
        p = surface_at(zz, a, rng.uniform(.86, 1.0)) - np.array([0, 0, .055])
        r = rng.choice([.030, .036, .043, .050], p=[.25, .3, .3, .15]) * (1.05 - .35 * (zz - z0) / (z1 - z0))
        if not room_side(p) or any(np.linalg.norm(p - q[:3]) < .155 for q in taken):
            continue
        taken.append(np.array([*p, r]))
        BALLS.append((*p, r, int(rng.integers(len(GLASS)))))
    caps = [lathe([(.008, 0), (.0085, .008), (0, .009)], 10).at(move(q[0], q[1], q[2] + q[3] - .001)) + tube(np.stack([q[0] + .004 * np.cos(np.linspace(0, TAU, 10, endpoint=False)), q[1] + 0 * np.linspace(0, 1, 10), q[2] + q[3] + .011 + .004 * np.sin(np.linspace(0, TAU, 10, endpoint=False))], 1), .0008, 4, closed=True) for q in taken]
    add("caps", Geo.join(caps), M["brass"], lit="vertex", group="tree", origin=(*TREE[:2], .3))

    # shapes from the sea
    seahorse = outline_seahorse()
    fish = np.array([(-.040, .0), (-.026, .014), (-.004, .019), (.014, .012), (.024, .004), (.040, .018), (.036, 0), (.040, -.018), (.024, -.004), (.014, -.012), (-.004, -.019), (-.026, -.014)])
    shell = np.concatenate([[(-.008, -.030), (.008, -.030)], [(math.cos(q) * (.036 + .0022 * math.cos(q * 18)), -.006 + math.sin(q) * (.036 + .0022 * math.cos(q * 18))) for q in np.linspace(-.35, math.pi + .35, 45)]])
    star = k.star(5, .038, .017)
    kinds = [(star, .010, .004, M["plain"], k.srgb("#e08a3c")), (seahorse, .007, .002, M["gold"], None), (fish, .009, .003, M["gold"], None), (shell, .008, .003, M["plain"], k.srgb("#f3dccd")), (seahorse * (-1, 1), .007, .002, M["gold"], None)]
    hung = 0
    tries = 0
    while hung < 38 and tries < 6000:
        tries += 1
        zz = z0 + .05 + (z1 - z0 - .35) * rng.random() ** 1.25
        a = rng.uniform(0, TAU)
        p = surface_at(zz, a, rng.uniform(.95, 1.03)) - np.array([0, 0, .06])
        if not room_side(p) or any(np.linalg.norm(p - q[:3]) < .12 for q in taken):
            continue
        taken.append(np.array([*p, .03]))
        outline, depth, r, mat, tint = kinds[hung % len(kinds)]
        out = np.array([math.cos(a), math.sin(a), 0])
        T = k.frame(p, np.array([-out[1], out[0], 0]), np.array([0, 0, 1.0]), out) @ rot("y", rng.uniform(-28, 28)) @ rot("z", rng.uniform(-14, 14)) @ scale(1.12)
        add("trim", plate(outline, depth, r).at(T), mat, lit="vertex", group="tree", origin=(*TREE[:2], .3), tint=tint, angle=60)
        add("trim", tube(np.array([(0, .028, .004), (0, .055, .002), (0, .085, -.02)]), .0008, 4).at(T), M["brass"], lit="vertex", group="tree", origin=(*TREE[:2], .3))
        hung += 1

    # one long string of pearls, sagging from branch to branch
    pearls = []
    turns = 6.5
    s = 0.0
    a = .3
    small = ball(.0072, 7, 5)
    while a < turns * TAU:
        t = a / (turns * TAU)
        zz = z0 + .10 + (z1 - z0 - .32) * (1 - (1 - t) ** .75)
        swag = .085 * (1 - .6 * t) * abs(math.sin(a * 4)) ** .8
        p = surface_at(zz, a, 1.0) - np.array([0, 0, .02 + swag])
        if room_side(p):
            pearls.append(small.at(move(*p)))
        a += .0165 / (reach_of(zz, z0, z1) + .02)
    add("pearls", Geo.join(pearls), M["pearl"], lit="vertex", group="tree", origin=(*TREE[:2], .3))


def reach_of(z, z0, z1):
    return .90 * max(0, 1 - (z - z0) / (z1 - z0)) ** .86 + .05


def outline_seahorse():
    """The same animal as on the wallpaper, small enough to hang on a branch."""
    spine = [(.012, .040), (.002, .043), (-.007, .034), (-.004, .022), (.006, .010), (.007, -.006), (.0, -.020), (-.008, -.030), (-.006, -.040), (.004, -.041), (.006, -.034), (.0, -.032)]
    width = [.0035, .0065, .0065, .0055, .0095, .0105, .0075, .0048, .0036, .0028, .0022, .0012]
    t = np.linspace(0, len(spine) - 1, 60)
    from scipy.interpolate import CubicSpline
    q = np.arange(len(spine))
    c = CubicSpline(q, np.array(spine))(t)
    w = np.interp(t, q, width)
    d = k.unit(np.gradient(c, axis=0))
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    left = c + n * w[:, None]
    right = c - n * w[:, None]
    snout = np.array([(.030, .036), (.030, .041)])
    return np.concatenate([snout, left[2:], right[::-1][:-2]])


def along(path, density, thick, out, where, size=1.0, spread=.55):
    """Covers a path with twigs that follow it and fan out on the side facing the room."""
    p = np.asarray(path, float)
    seg = np.linalg.norm(np.diff(p, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    T = k.unit(np.gradient(p, axis=0))
    out = np.broadcast_to(np.asarray(out, float), p.shape)
    n = int(s[-1] * density)
    for i in range(n):
        u = (i + rng.random()) / n * s[-1]
        at = np.array([np.interp(u, s, p[:, q]) for q in range(3)])
        t = k.unit(np.array([np.interp(u, s, T[:, q]) for q in range(3)]))
        o = k.unit(np.array([np.interp(u, s, out[:, q]) for q in range(3)]))
        side = np.cross(t, o)
        a = rng.uniform(-1.9, 1.9)
        radial = o * math.cos(a) + side * math.sin(a)
        lean = rng.uniform(.3, 1.0) * spread
        d = t * (1 if rng.random() < .82 else -1) + radial * lean * 1.5
        place(at + radial * thick * rng.uniform(.1, .8) - t * .05, d, size * rng.uniform(.75, 1.12), radial, .45 + .55 * max(0, math.cos(a)), where)


def garlands(M):
    for s in (-1, 1):
        # hangs in swags from rib to rib, just under the vault
        stops = [-arc.L + .05, *arc.RIBS, arc.L - .10]
        path = []
        for a, b in zip(stops, stops[1:]):
            t = np.linspace(0, 1, 16, endpoint=False)
            drop = .085 * (b - a) / 1.8
            path += [(s * (arc.W - .135), a + (b - a) * q, 2.085 - drop * 4 * q * (1 - q)) for q in t]
        path.append((s * (arc.W - .135), stops[-1], 2.085))
        path = np.array(path)
        along(path, 112, .068, (-s, 0, .15), "garland", 1.0)
        d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        for u in np.arange(.08, d[-1], .15):
            p = np.array([np.interp(u, d, path[:, q]) for q in range(3)])
            BULBS.append((p[0] - s * rng.uniform(.045, .085), p[1], p[2] + rng.uniform(-.045, .045), 1))
        baubles(M, [np.array([np.interp(u, d, path[:, q]) for q in range(3)]) + (-s * .085, 0, -.055) for u in np.arange(.33, d[-1], .46)])

    # around the window, open at the bottom where the seat is
    a = np.radians(np.linspace(-37, 217, 150))
    r = 1.80
    c = np.stack([r * np.cos(a), np.full(150, arc.L - .235), 1.9 + r * np.sin(a)], 1)
    c = c[c[:, 2] > .86]
    half = len(c) // 2
    along(c[half::-1], 165, .098, (0, -1, 0), "wreath", 1.22, .62)
    along(c[half:], 165, .098, (0, -1, 0), "wreath", 1.22, .62)
    for q in np.radians(np.arange(-32, 213, 4.6)):
        rr = r + rng.uniform(-.07, .07)
        p = (rr * math.cos(q), arc.L - .325 - rng.uniform(0, .03), 1.9 + rr * math.sin(q))
        if p[2] > .9:
            BULBS.append((*p, 2))
    spots = [np.array([(r + (.05 if i % 2 else -.05)) * math.cos(q), arc.L - .335, 1.9 + (r + (.05 if i % 2 else -.05)) * math.sin(q)]) for i, q in enumerate(np.radians(np.arange(-26, 207, 11.2)))]
    baubles(M, [p for p in spots if p[2] > .95 and abs(p[0]) > .32])

    # a small ring on the lift door and one on the stove
    a = np.linspace(0, TAU, 40)
    ring = np.stack([.245 * np.cos(a), np.full(40, -arc.L + .062), 1.66 + .245 * np.sin(a)], 1)
    along(ring, 215, .042, (0, 1, 0), "door", .56, .62)
    for i, q in enumerate(np.arange(0, TAU, TAU / 14)):
        rr = .245 + rng.uniform(-.03, .03)
        BULBS.append((rr * math.cos(q), -arc.L + .118 + rng.uniform(0, .01), 1.66 + rr * math.sin(q), 2))
    baubles(M, [np.array([(.245 + (.022 if i % 2 else -.022)) * math.cos(q), -arc.L + .12, 1.66 + (.245 + (.022 if i % 2 else -.022)) * math.sin(q)]) for i, q in enumerate(np.radians((20, 58, 95, 130, 168, 208, 332)))])
    from furniture import STOVE
    path = np.stack([STOVE[0] + .455 * np.cos(a), STOVE[1] + .455 * np.sin(a), np.full(40, 1.985)], 1)
    along(path, 60, .035, np.stack([np.cos(a), np.sin(a), 0 * a + .6], 1), "stove", .72, .6)
    for q in np.arange(0, TAU, TAU / 16):
        BULBS.append((STOVE[0] + .50 * math.cos(q), STOVE[1] + .50 * math.sin(q), 2.0 + rng.uniform(-.02, .03), 1))


def baubles(M, spots):
    for p in spots:
        BALLS.append((*p, rng.choice([.032, .038, .045]), int(rng.integers(len(GLASS)))))


def pour():
    """All twigs in one mesh, for the shadows they throw in the bake."""
    P, F, count = [], [], 0
    where = np.array(WHERE)
    mats = np.array([m for m, *_ in PLACES])
    for pick, shape in ((where == "tree", FULL), (where != "tree", LIGHT)):
        v, f, *_ = twig(*shape)
        m = mats[pick]
        P.append((np.einsum("nij,vj->nvi", m[:, :3, :3], v) + m[:, None, :3, 3]).reshape(-1, 3))
        F.append((f[None] + (np.arange(len(m)) * len(v))[:, None, None]).reshape(-1, 3) + count)
        count += len(P[-1])
    pts, faces = np.concatenate(P), np.concatenate(F)
    mesh = bpy.data.meshes.new("needles")
    mesh.vertices.add(len(pts))
    mesh.vertices.foreach_set("co", pts.ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set("vertex_index", faces.ravel().astype(np.int32))
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set("loop_start", np.arange(0, faces.size, 3, dtype=np.int32))
    mesh.update(calc_edges=True)
    ob = bpy.data.objects.new("needles", mesh)
    mesh.materials.append(k.material("needles", "#16361f", .7))
    bpy.context.scene.collection.objects.link(ob)
    # stand-ins for the parts the app draws itself
    parts = [ball(b[3], 12, 8).at(move(*b[:3])) for b in BALLS]
    ob2 = k._object("balls", Geo.join(parts))
    ob2.data.materials.append(k.material("balls", "#b3141c", .15))
    ob3 = k._object("bulbs", Geo.join([ball(.009, 8, 6).at(move(*b[:3])) for b in BULBS]))
    ob3.data.materials.append(k.material("bulbs", "#ffffff", .5, emit=("#ffb765", 14)))
    ob3.visible_shadow = ob3.visible_diffuse = False
    return ob


def build(M):
    tree(M)
    garlands(M)
    pour()
    print(f"  {len(PLACES)} twigs, {len(BULBS)} bulbs, {len(BALLS)} balls", flush=True)
