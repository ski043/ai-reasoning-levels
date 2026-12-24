"""The big pieces: bed, window seat, stove, armchair, desk, cabinet, rug."""
import inspect
import math

import bpy
import numpy as np

import architecture as arc
import kit as k
from kit import TAU, Geo, add, box, circle, cushion, grid, lathe, look, move, plate, rot, scale, surface, sweep, tube

BED = (-2.42, .88)          # centre
STOVE = np.array([2.6, .62])
CHAIR = np.array([2.22, -1.0])
DESK = np.array([2.78, -2.42])
CABINET = np.array([-2.83, -1.8])
BUTTON = np.array([0.0, 2.02])
DIVER = np.array([-2.33, 2.82])
MARKS = {}                       # places the app needs to know about


def drape(cloth, colliders, frames=50, thickness=.006, stiffness=8, pins=None):
    """Lets a sheet fall onto things with Blender's cloth simulation."""
    scene = bpy.context.scene
    made = []
    for g in colliders:
        ob = k._object("collider", g)
        ob.modifiers.new("c", "COLLISION")
        ob.collision.thickness_outer = thickness
        ob.collision.cloth_friction = 40
        made.append(ob)
    ob = k._object("cloth", cloth)
    if pins is not None:
        vg = ob.vertex_groups.new(name="pin")
        vg.add([int(i) for i in pins], 1.0, "REPLACE")
    mod = ob.modifiers.new("cloth", "CLOTH")
    c = mod.settings
    c.quality = 8
    c.mass = .35
    c.tension_stiffness = c.compression_stiffness = 14
    c.shear_stiffness = 6
    c.bending_stiffness = stiffness
    c.air_damping = 1.6
    if pins is not None:
        c.vertex_group_mass = "pin"
    mod.collision_settings.distance_min = thickness
    mod.collision_settings.collision_quality = 4
    mod.point_cache.frame_start, mod.point_cache.frame_end = 1, frames
    scene.frame_start, scene.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    mesh = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    v = np.array([p.co for p in mesh.vertices])
    for o in made + [ob]:
        bpy.data.objects.remove(o)
    scene.frame_set(1)
    return Geo(v, cloth.f, cloth.uv)


def thicken(geo, t):
    """Gives a sheet a back and rounded hems."""
    n = np.zeros_like(geo.v)
    fn = k.face_normals(geo.v, geo.f)
    for f, m in zip(geo.f, fn):
        n[list(f)] += m
    n = k.unit(n)
    from collections import Counter
    edges = Counter()
    for f in geo.f:
        for i in range(len(f)):
            edges[(f[i - 1], f[i])] += 1
    rim = [e for e in edges if (e[1], e[0]) not in edges]
    m = len(geo.v)
    v = np.concatenate([geo.v + n * t / 2, geo.v - n * t / 2])
    f = list(geo.f) + [tuple(i + m for i in q[::-1]) for q in geo.f]
    uv_of = {}
    i = 0
    for q in geo.f:
        for j in q:
            uv_of[j] = geo.uv[i]
            i += 1
    uv = [geo.uv] + [np.array([uv_of[j] for q in geo.f for j in q[::-1]])]
    side = []
    for a, b in rim:
        f.append((b, a, a + m, b + m))
        side += [uv_of[b], uv_of[a], uv_of[a], uv_of[b]]
    return Geo(v, f, np.concatenate(uv + [np.array(side)]))


def knob(r=.016):
    return lathe([(r * .5, 0), (r * .45, r * .7), (r, r * 1.1), (r * .95, r * 1.7), (r * .5, r * 2.05), (0, r * 2.1)], 16)


def drawer(w, h, t=.02):
    """A drawer front with a raised field and one brass cup pull (built facing +Z)."""
    g = box(w, h, t, .005, grain="x") + box(w - .06, h - .06, t + .008, .008, 1, grain="x")
    n = 14
    a = np.linspace(0, TAU / 2, n + 1)
    b = np.linspace(0, TAU / 4, 7)
    P = np.stack([np.stack([.042 * np.cos(a) * math.cos(t0) , .026 * np.sin(a) * math.cos(t0) * .9, np.full(n + 1, .024 * math.sin(t0))], 1) for t0 in b])
    pull = thicken(grid(P), .003).at(move(0, 0, t + .008))
    return g, pull


def bed(M):
    cx, cy = BED
    w, l = 1.30, 2.26
    y0, y1 = cy - l / 2, cy + l / 2
    x1 = cx + w / 2
    parts = [box(w - .06, l - .1, .07, .004).at(move(cx, cy, 0)), box(w - .02, l - .06, .30, .008, grain="y").at(move(cx, cy, .07)),
             box(w + .02, l - .05, .05, .014, grain="y").at(move(cx, cy, .355))]
    pulls = []
    for i in range(3):
        d, p = drawer(.66, .225)
        T = k.frame((x1 - .01, y0 + .41 + i * .72, .215), (0, 1, 0), (0, 0, 1), (1, 0, 0))
        parts.append(d.at(T))
        pulls.append(p.at(T))
    add("bed", Geo.join(parts), M["walnut"])
    add("bed-pulls", Geo.join(pulls), M["brass"], lit="vertex")

    def board(h, crown):
        n = 40
        t = np.linspace(-1, 1, n + 1)
        top = np.stack([t * (w / 2 - .035), h + crown * np.cos(t * TAU / 4) ** 1.0], 1)[::-1]
        return np.concatenate([[(-w / 2 + .035, .1), (w / 2 - .035, .1)], top])

    head = k.frame((cx, y1, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0))
    foot = k.frame((cx, y0, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0))
    hb = [plate(board(1.02, .26), .05, .012, holes=[k.star(8, .085, .036) + (0, 1.13)]).at(head, move(0, 0, -.025))]
    panel = k.rounded_rect(w - .3, .34, .02) + (0, .78)
    hb.append(plate(panel, .03, .014).at(head, move(0, 0, .018)))
    fb = [plate(board(.60, .10), .05, .012).at(foot, move(0, 0, -.025))]
    for i in (-1, 0, 1):
        fb.append(plate(k.rounded_rect(.34, .30, .015) + (i * .39, .40), .03, .014).at(foot, move(0, 0, .018)))
    add("bed", Geo.join(hb + fb), M["walnut"], angle=40)
    post = lambda h: [(.030, 0), (.036, .02), (.036, .30), (.028, .33), (.036, .36), (.030, .42), (.034, h - .16), (.026, h - .12), (.038, h - .10), (.030, h - .08), (.022, h - .07), (.040, h - .03), (.034, h), (.0, h + .012)]
    for x in (cx - w / 2 + .035, x1 - .035):
        add("bed", lathe(post(1.34), 20).at(move(x, y1, 0)).with_uv(None), M["walnut"], lit="vertex")
        add("bed", lathe(post(.90), 20).at(move(x, y0, 0)).with_uv(None), M["walnut"], lit="vertex")
    mattress = k.superball(1.20, 2.10, .24, .22, 56, 16).at(move(cx, cy, .50))
    add("mattress", mattress.with_uv(None), M["linen"], lit="vertex")
    # pillows, plumped and leaning on the headboard
    for i, (x, lean, spin) in enumerate(((cx - .31, 26, 4), (cx + .30, 30, -7))):
        p = cushion(.58, .42, .19, 20).at(move(x, y1 - .23, .73), rot("z", spin), rot("x", lean))
        add("pillow", p, M["linen"], lit="vertex")
    p = cushion(.40, .40, .15, 18, welt=.006).at(move(cx + .02, y1 - .47, .735), rot("z", 9), rot("x", 38))
    add("pillow", p, M["velvet_green"], lit="vertex")

    # the knitted blanket falls where it wants to
    nx, ny = 62, 56
    bw, bl = 1.72, 1.56
    ox, oy = cx + .20, cy - .27
    r = np.random.default_rng(3)
    P = np.zeros((nx + 1, ny + 1, 3))
    for i in range(nx + 1):
        for j in range(ny + 1):
            u, v = i / nx - .5, j / ny - .5
            P[i, j] = (ox + u * bw, oy + v * bl + .05 * u, .72 + .012 * math.sin(i * .55 + j * .21) + .012 * math.sin(j * .47))
    uv = np.stack(np.meshgrid(np.linspace(0, bw, nx + 1), np.linspace(0, bl, ny + 1), indexing="ij"), -1)
    uv = np.stack([uv[..., 1] , uv[..., 0]], -1)
    sheet = grid(P, uv=uv)
    hard = [k.superball(1.24, 2.12, .25, .2, 40, 12).at(move(cx, cy, .505)),
            box(w + .02, l - .02, .40, .02).at(move(cx, cy, 0)),
            box(w, .06, .72, .02).at(move(cx, y0, 0)),
            grid([[(-4, -4, .01), (-4, 4, .01)], [(4, -4, .01), (4, 4, .01)]])]
    sheet = k.cached("blanket", lambda: drape(sheet, hard, 58), sheet.v.sum(), sum(g.v.sum() for g in hard))
    add("blanket", thicken(sheet, .014), M["blanket"], lit="vertex", angle=80)


def window_seat(M):
    y0, y1, h = 3.02, 3.52, .38
    parts = [box(3.0, y1 - y0 - .03, h, .004, grain="x").at(move(0, (y0 + y1) / 2 + .015, 0)), box(3.06, .035, .09, .008).at(move(0, y0 + .02, 0)),
             box(3.08, y1 - y0 + .03, .03, .01, grain="x").at(move(0, (y0 + y1) / 2, h))]
    for i in range(4):
        parts.append(plate(k.rounded_rect(.62, .19, .012) + ((i - 1.5) * .735, .235), .026, .012).at(k.frame((0, y0 + .012, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0))))
    add("bench", Geo.join(parts), M["walnut"])
    for i in (-1, 0, 1):
        add("bench-cushion", cushion(1.0, .47, .105, 26, welt=.007).at(move(i * 1.0, (y0 + y1) / 2 - .02, h + .03 + .045)), M["velvet_red"], lit="vertex")
    for x, s, spin, mat in ((-1.27, .44, 14, "blanket"), (1.27, .42, -12, "blanket"), (.93, .36, 8, "velvet_green")):
        g = cushion(s, s, .15, 18, welt=.006 if mat != "blanket" else 0).at(move(x, y1 - .15, h + .13 + s / 2 * .92), rot("z", spin), rot("x", 68))
        add("bench-pillow", g, M[mat], lit="vertex")


def stove(M):
    """A Swedish tile stove. Its chimney goes down: it runs on a small volcano."""
    x, y = STOVE
    s = .132                       # one tile
    n = 20
    r = n * s / TAU
    face = math.radians(207)       # where the fire looks
    a0 = face - 1.5 * TAU / n

    def drum(z0, rows, rad, skip=()):
        parts = []
        for i in range(n):
            for j in range(rows):
                if (i, j) in skip:
                    continue
                a = np.linspace(a0 + i * TAU / n, a0 + (i + 1) * TAU / n, 4)
                P = np.stack([np.stack([x + rad * np.cos(a), y + rad * np.sin(a), np.full(4, z0 + z)], 1) for z in (j * s, (j + .33) * s, (j + .67) * s, (j + 1) * s)], 1)
                U = np.stack([np.stack([np.linspace(0, s, 4), np.full(4, v)], 1) for v in (0, .33 * s, .67 * s, s)], 1)
                pick = int(k.rng.integers(16)) if (i + j) % 2 == 0 else [5, 6, 14, 1, 10][int(k.rng.integers(5))]
                parts.append(grid(P, uv=U + ((pick % 4) * s, (pick // 4) * s)))
        return Geo.join(parts)

    hole = {(i, j) for i in range(3) for j in range(1, 4)}
    add("stove", drum(.16, 6, r, hole), M["delft"], lit="vertex", angle=60)
    add("stove", drum(1.06, 6, r - .03), M["delft"], lit="vertex", angle=60)
    base = [(0, 0), (r + .06, 0), (r + .06, .09), (r + .045, .11), (r + .035, .15), (r - .005, .16)]
    waist = [(r - .004, .952), (r + .03, .955), (r + .05, .975), (r + .052, 1.0), (r + .035, 1.02), (r + .005, 1.045), (r - .034, 1.06)]
    crown = [(r - .034, 1.852), (r + .0, 1.86), (r + .012, 1.89), (r + .045, 1.91), (r + .06, 1.94), (r + .06, 1.965), (r + .02, 1.985),
             (r - .06, 2.0), (r - .10, 2.05), (r - .18, 2.10), (r - .26, 2.125), (.05, 2.14), (.04, 2.17), (.055, 2.2), (.035, 2.235), (0, 2.245)]
    for p in (base, waist, crown):
        add("stove", lathe(p, 60).at(move(x, y, 0)).with_uv(None), M["enamel"], lit="vertex", angle=40)
    for z in (.158, .954, 1.058, 1.854):
        add("stove-band", lathe([(r + .001, z - .006), (r + .008, z - .004), (r + .008, z + .004), (r + .001, z + .006)] if z < 1 else [(r - .029, z - .006), (r - .02, z - .004), (r - .02, z + .004), (r - .029, z + .006)], 60).at(move(x, y, 0)), M["brass"], lit="vertex", angle=35)
    # firebox behind the opening
    f = np.array([math.cos(face), math.sin(face), 0])
    side = np.array([-f[1], f[0], 0])
    z0, z1 = .16 + s, .16 + 4 * s
    T = k.frame((x + f[0] * (r - .012), y + f[1] * (r - .012), 0), side, (0, 0, 1), f)
    w = 3 * s
    back = Geo.join([grid([[(-w / 2, z0, -.0), (-w / 2, z1, -.0)], [(-w / 2, z0, -.24), (-w / 2, z1, -.24)]]), grid([[(w / 2, z0, -.24), (w / 2, z1, -.24)], [(w / 2, z0, .0), (w / 2, z1, .0)]]),
                     grid([[(-w / 2, z0, -.24), (-w / 2, z1, -.24)], [(w / 2, z0, -.24), (w / 2, z1, -.24)]]), grid([[(-w / 2, z1, -.24), (-w / 2, z1, .0)], [(w / 2, z1, -.24), (w / 2, z1, .0)]]),
                     grid([[(-w / 2, z0, .0), (-w / 2, z0, -.24)], [(w / 2, z0, .0), (w / 2, z0, -.24)]])])
    add("firebox", back.at(T), M["ember"], lit="vertex")
    MARKS["mouth"] = {"at": (T @ np.array([0, z0, -.12, 1]))[:3].tolist(), "right": T[:3, 0].tolist(), "out": T[:3, 2].tolist(), "w": w, "h": z1 - z0}
    # brass surround with an arch, and two doors left ajar
    aw = .33
    n2 = 18
    a = np.linspace(0, TAU / 2, n2 + 1)
    arch = np.concatenate([[(aw / 2, z0 + .03)], np.stack([aw / 2 * np.cos(a), z1 - .06 - aw / 2 * .55 + aw / 2 * .55 * np.sin(a)], 1), [(-aw / 2, z0 + .03)]])
    outer = k.rounded_rect(w + .07, 3 * s + .07, .03) + (0, (z0 + z1) / 2)
    add("stove-door", plate(outer, .03, .007, holes=[arch]).at(T), M["brass"], lit="vertex", angle=35)
    leaf = np.concatenate([[(0, z0 + .03), (aw / 2, z0 + .03)], np.stack([aw / 2 * np.cos(a[:n2 // 2 + 1]), z1 - .06 - aw / 2 * .55 + aw / 2 * .55 * np.sin(a[:n2 // 2 + 1])], 1)])
    star_hole = [k.star(5, .04, .017) + (aw / 4 + .002, z0 + .17)]
    for sgn in (1, -1):
        d = plate(leaf, .012, .003, holes=star_hole).at(move(-aw / 2, 0, 0))
        hinge = T @ move(sgn * aw / 2, 0, .03)
        g = d.at(hinge, scale(sgn, 1, 1), rot("y", 112), move(0, 0, 0)) if sgn > 0 else d.at(hinge, scale(-1, 1, 1), rot("y", 104))
        add("stove-door", g, M["brass"], lit="vertex", angle=35)
    grate = [box(.012, .20, .012, .003).at(T, move((i - 3) * .045, z0 + .045, -.12), rot("x", 90), move(0, 0, 0)) for i in range(7)]
    add("grate", Geo.join([tube([(-w / 2 + .02 + i * .052, z0 + .05, -.22), (-w / 2 + .02 + i * .052, z0 + .05, -.02)], .007, 8).at(T) for i in range(7)]), M["black"], lit="vertex")
    # the volcano's pipe comes up through the floor beside the stove
    px, py = x + .12, y - .56
    pipe = [(px, py, -.02), (px, py, .30), (px + .0, py + .03, .37), (px, py + .10, .40), (px - .02, py + .2, .40)]
    add("volcano", tube(np.array([np.interp(np.linspace(0, 4, 26), range(5), [p[i] for p in pipe]) for i in range(3)]).T, .034, 18), M["copper"], lit="vertex")
    add("volcano", lathe([(.034, 0), (.075, .0), (.075, .015), (.045, .02), (.036, .03)][::1], 24).at(move(px, py, 0)), M["brass"], lit="vertex", angle=35)
    for z in (.12, .27):
        add("volcano", lathe([(.034, -.014), (.046, -.012), (.046, .012), (.034, .014)], 24).at(move(px, py, z)), M["brass"], lit="vertex", angle=35)
    wheel = tube(np.append(circle(.055, 28), np.zeros((28, 1)), 1), .008, 8, closed=True) + Geo.join([tube([(0, 0, 0), (.053 * math.cos(q), .053 * math.sin(q), 0)], .005, 8) for q in np.arange(5) * TAU / 5]) + k.ball(.013, 12, 8)
    V = move(px - .035, py - .0, .195) @ rot("z", 205) @ rot("y", 90)
    add("volcano", wheel.at(V, move(0, 0, .055)), M["plain"], lit="vertex", tint=k.srgb("#a01518"))
    add("volcano", tube([(0, 0, 0), (0, 0, .06)], .009, 8).at(V), M["brass"], lit="vertex")
    MARKS["valve"] = (V @ np.array([0, 0, .055, 1]))[:3].tolist()
    return T


def armchair(M):
    X = move(*CHAIR, 0) @ rot("z", 24) @ scale(1.0)

    def body(p):
        x, y, z = p.T
        q = np.stack([np.abs(x), y, z], 1)

        def rbox(c, h, r):
            d = np.abs(q - np.array(c)) - (np.array(h) - r)
            return np.linalg.norm(np.maximum(d, 0), axis=1) + np.minimum(d.max(1), 0) - r

        lean = q.copy()
        lean[:, 1] += (q[:, 2] - .4) * .16   # the back leans away
        def rb(c, h, r, src):
            d = np.abs(src - np.array(c)) - (np.array(h) - r)
            return np.linalg.norm(np.maximum(d, 0), axis=1) + np.minimum(d.max(1), 0) - r
        base = rbox((0, .02, .29), (.37, .36, .12), .05)
        crown = .06 * (1 - (q[:, 0] / .36) ** 2)
        src = lean.copy()
        src[:, 2] -= np.where(q[:, 2] > .9, crown * np.clip((q[:, 2] - .9) / .1, 0, 1), 0)
        back = rb((0, -.30, .74), (.335, .075, .36), .055, src)
        wing = rb((.345, -.16, .84), (.045, .17, .23), .042, lean)
        wing = np.maximum(wing, -(0.30 - (q[:, 1] * -1) - (q[:, 2] - .62) * .1))
        arm = k.d_limb(q, (.36, .30, .60), (.36, -.22, .62), .075, .07)
        side = rbox((.36, .03, .45), (.055, .33, .16), .045)
        d = k.blend(base, side, .03)
        d = k.blend(d, back, .03)
        d = k.blend(d, wing, .04)
        d = k.blend(d, arm, .015)
        return d

    g = k.cached("armchair", lambda: k.reduce(k.sculpt(body, (-.52, -.52, .1), (.52, .48, 1.2), .0165), 15000), inspect.getsource(body))
    add("armchair", k.uv_box(g).at(X), M["velvet_green"], lit="vertex", angle=70)
    # deep buttons in the back
    n = 54
    u = np.linspace(-1, 1, n + 1)
    U, V = np.meshgrid(u, u, indexing="ij")
    a, b = U * 2.0 + V * 1.75, U * 2.0 - V * 1.75
    puff = (np.abs(np.sin(a * TAU / 4)) * np.abs(np.sin(b * TAU / 4))) ** .38
    edge = np.clip((1 - np.abs(U) ** 8) * (1 - np.abs(V) ** 8), 0, 1) ** .5
    px, pz = U * .262, .85 + V * .27
    py = -.225 - (pz - .4) * .16 + edge * (.018 + .042 * puff)
    P = np.stack([px, py, pz], -1)
    tuft = grid(P[:, ::-1])
    add("armchair", tuft.at(X), M["velvet_green"], lit="vertex", angle=80)
    spots = [(i, j) for i in np.arange(-3, 4) for j in np.arange(-3, 4)]
    buttons = []
    for i in range(-4, 5):
        for j in range(-4, 5):
            if (i + j) % 2:
                continue
            uu, vv = i / 2.0, j / 1.75
            if abs(uu) < .9 and abs(vv) < .9:
                buttons.append(k.ball(.0105, 10, 6).at(move(uu * .262, -.225 - (.85 + vv * .27 - .4) * .16 + .021, .85 + vv * .27), scale(1, .6, 1)))
    add("armchair", Geo.join(buttons), M["brass"], lit="vertex")
    add("armchair", cushion(.60, .62, .17, 24, dent=.022, welt=.007).at(X, move(0, .06, .475)), M["velvet_green"], lit="vertex")
    leg = [(.0, .0), (.016, 0), (.019, .02), (.014, .05), (.026, .12), (.03, .18), (.0, .19)]
    legs = [lathe(leg, 16).at(X, move(sx * .29, sy, 0)) for sx in (-1, 1) for sy in (.29, -.27)]
    add("armchair", Geo.join(legs).with_uv(None), M["walnut"], lit="vertex")
    add("armchair", Geo.join([lathe([(.0, 0), (.02, 0), (.02, .03), (.015, .034)], 16).at(X, move(sx * .29, sy, 0)) for sx in (-1, 1) for sy in (.29, -.27)]), M["brass"], lit="vertex", angle=35)
    nails = []
    for sx in (-1, 1):
        for t in np.linspace(0, 1, 15):
            nails.append(k.ball(.0065, 8, 5).at(X, move(sx * (-.33 + .66 * t if sx < 0 else .33 - .66 * t), .381, .205)))
    add("armchair", Geo.join(nails[:15]), M["brass"], lit="vertex")
    return X


def desk(M):
    x, y = DESK
    w, d, h = 1.26, .60, .75           # along the wall, away from it, height
    T = k.frame((arc.W, y, 0), (0, 1, 0), (-1, 0, 0), (0, 0, 1))  # X along the wall, Y into the room
    parts, pulls = [], []
    parts.append(box(w, d + .02, .032, .010, 3, grain="x").at(T, move(0, d / 2, h - .032)))
    parts.append(box(w - .05, d - .04, .10, .004, grain="x").at(T, move(0, d / 2, h - .132)))
    for sx in (-1, 1):
        cx = sx * (w / 2 - .19)
        parts.append(box(.33, d - .05, h - .19, .005, grain="z").at(T, move(cx, d / 2 - .005, .06)))
        parts.append(box(.35, d - .03, .06, .008, grain="x").at(T, move(cx, d / 2 - .005, 0)))
        for i, (z, hh) in enumerate(((.155, .17), (.345, .17), (.51, .13))):
            g, p = drawer(.29, hh)
            F = T @ k.frame((cx, d - .03, z), (-1, 0, 0), (0, 0, 1), (0, 1, 0))
            parts.append(g.at(F))
            pulls.append(p.at(F))
    add("desk", Geo.join(parts), M["walnut"])
    add("desk-pulls", Geo.join(pulls), M["brass"], lit="vertex")
    add("desk-top", plate(k.rounded_rect(w - .16, d - .14, .02), .004, .0015).at(T, move(0, d / 2 + .01, h - .001)), M["leather"])
    # stool
    sx, sy = 2.18, y - .02
    S = move(sx, sy, 0)
    legs = [tube(np.array([(math.cos(a) * r, math.sin(a) * r, z) for r, z in ((.19, 0), (.165, .18), (.13, .40))]), [.013, .016, .019], 12).at(S) for a in np.arange(4) * TAU / 4 + TAU / 8]
    add("stool", Geo.join(legs + [lathe([(0, .40), (.175, .40), (.185, .415), (.185, .43), (.175, .44), (0, .44)], 40).at(S), tube(np.append(circle(.155, 40), np.full((40, 1), .20), 1), .009, 8, closed=True).at(S)]).with_uv(None), M["walnut"], lit="vertex", angle=40)
    add("stool", lathe([(0, .43), (.175, .435), (.19, .46), (.18, .49), (.13, .512), (0, .52)], 40).at(S), M["velvet_red"], lit="vertex", angle=60)
    return T


def cabinet(M):
    x, y = CABINET
    w, d, h = 1.40, .42, .84
    T = k.frame((-arc.W, y, 0), (0, -1, 0), (1, 0, 0), (0, 0, 1))
    b = lambda sx, sy, sz, px, py, pz, g="x", r=.004: box(sx, sy, sz, r, grain=g).at(T, move(px, py, pz))
    parts = [b(w, d, .07, 0, d / 2, 0), b(w + .04, d + .03, .035, 0, d / 2, h - .035, r=.011), b(w, .015, h - .1, 0, .012, .07),
             b(.03, d, h - .1, -w / 2 + .015, d / 2, .07, "z"), b(.03, d, h - .1, w / 2 - .015, d / 2, .07, "z"), b(.026, d - .01, h - .1, -.24, d / 2, .07, "z"), b(.026, d - .01, h - .1, .24, d / 2, .07, "z"),
             b(w - .04, d - .02, .022, 0, d / 2 - .005, .07), b(w - .04, d - .02, .022, 0, d / 2 - .005, .42), b(w, .02, .045, 0, d - .012, h - .08)]
    add("cabinet", Geo.join(parts), M["walnut"])
    books(M, T, w, d)
    records(M, T, d)
    return T


def records(M, T, d):
    """What the gramophone plays when nobody asks for carols. One of them stands with its face to the room."""
    r = np.random.default_rng(78)
    papers = ["#a58a5e", "#7c1f1e", "#22483a", "#8a7350", "#1d3b57", "#c4b48c", "#5a2036"]
    x = -.222
    for i in range(17):
        t = r.uniform(.0045, .0075)
        B = T @ move(x + t / 2, d - .19 - r.uniform(0, .012), .443) @ rot("y", -1.5 - .35 * i)
        add("record", box(t, .262, .262, .0008).at(B), M["plain"], tint=k.srgb(papers[i % len(papers)]) * r.uniform(.85, 1.1), lit="vertex")
        x += t + .0022
    F = T @ k.frame((.062, d - .115, .4445), (-1, 0, 0), (0, 0, 1), (0, 1, 0)) @ rot("x", -13)
    sleeve = plate(k.rounded_rect(.262, .262, .003) + (0, .131), .003, .0006, holes=[circle(.05, 36, y=.131)])
    add("record", sleeve.at(F), M["plain"], tint=k.srgb("#b3925c"), lit="vertex")
    add("record", lathe([(0, 0), (.127, 0), (.127, .0015), (0, .0015)], 48).at(F, move(0, .150, -.004)), M["black"], lit="vertex", angle=30)
    add("record", lathe([(.0036, 0), (.047, 0), (.047, .0008), (.0036, .0008)], 40).at(F, move(0, .131, -.0022)), M["plain"], tint=k.srgb("#8f1f1d"), lit="vertex", angle=30)


def books(M, T, w, d):
    r = np.random.default_rng(77)
    colours = ["#6e1a1c", "#1d3b57", "#22483a", "#7a5a2a", "#3b2a4a", "#8c4a24", "#20302f", "#a8803c", "#5a2036", "#d8cba8"]
    spans = [(-w / 2 + .04, -.262, .442), (-w / 2 + .04, -.262, .092), (-.218, .218, .092), (.262, w / 2 - .04, .442), (.262, w / 2 - .04, .092)]
    gold = []
    for a, b, z in spans:
        x = a
        while True:
            t = r.uniform(.018, .042)
            if x + t > b - (.03 if r.random() < .5 else .0):
                break
            hh, dd = r.uniform(.19, .30), r.uniform(.14, .21)
            if r.random() < .06:
                x += r.uniform(.02, .05)
                continue
            tilt = r.uniform(-1, 1) * (8 if r.random() < .12 else .6)
            B = T @ move(x + t / 2, d - .05 - dd / 2 - r.uniform(0, .02), z) @ rot("y", tilt)
            add("book", box(t, dd, hh, min(.004, t * .2)).at(B), M["plain"], tint=k.srgb(colours[r.integers(len(colours))]) * r.uniform(.8, 1.15), lit="vertex")
            for zz in (.16, .22, .8, .86) if r.random() < .6 else (.2, .82):
                gold.append(box(t + .0008, .003, .0035, 0).at(B, move(0, dd / 2, hh * zz)))
            x += t + r.uniform(.0005, .002)
    add("book-gold", Geo.join(gold), M["brass"], lit="vertex")


def rug(M):
    w, l, y = 1.92, 3.2, -.12
    g = surface(lambda u, v: (u * w - w / 2, v * l - l / 2 + y, .009 + .0015 * np.sin(u * 5 + v * 9)), 24, 40)
    uv = np.concatenate([[(g.v[i][0] + w / 2, g.v[i][1] - y + l / 2) for i in f] for f in g.f])
    g = g.with_uv(uv)
    add("rug", Geo(g.v + (0, 0, .006), g.f, g.uv), M["rug"], angle=60)
    edge = [(-w / 2, y - l / 2, .008), (w / 2, y - l / 2, .008), (w / 2, y + l / 2, .008), (-w / 2, y + l / 2, .008)]
    add("rug-edge", sweep(np.array(edge), np.array([(-.004, -.006), (.004, -.006), (.004, .007), (-.004, .007)]), (0, 0, 1), closed=True), M["linen"], lit="vertex")
    r = np.random.default_rng(1)
    strands = []
    for e in (-1, 1):
        for i in range(96):
            x = -w / 2 + (i + .5) * w / 96
            q = np.array([(x, y + e * l / 2, .010), (x + r.normal(0, .003), y + e * (l / 2 + .025), .008), (x + r.normal(0, .009), y + e * (l / 2 + .058 + r.normal(0, .004)), .004)])
            strands.append(tube(q, [.0036, .004, .0022], 5))
    add("fringe", Geo.join(strands), M["linen"], lit="vertex")


def build(M):
    rug(M)
    bed(M)
    window_seat(M)
    stove(M)
    armchair(M)
    desk(M)
    cabinet(M)
