"""The hull of the room: floor, walls, vault, ribs, the big window and the lift door."""
import math

import numpy as np

import kit as k
from kit import TAU, Geo, add, box, circle, grid, lathe, look, move, plate, rot, scale, sweep, tube

W, L = 3.1, 3.6          # half width, half length
WALL, RISE = 2.0, 2.0    # height of the straight wall, and of the vault above it
DADO = 1.0
RIBS = (-2.7, -0.9, 0.9, 2.7)
RIB_W, RIB_D = 0.15, 0.10
WINDOW = np.array([0, L, 1.9])
GLASS = 1.5
PORTHOLES = [(-1, 1.8, 1.5), (1, 1.8, 1.5)]   # side, y, z
PORT_R = 0.25
DOOR_W, DOOR_H = 1.02, 2.12


def arch(n=40, inset=0.0, foot=0.0):
    """The cross-section of the room from floor to floor, as (x, z) points."""
    a = np.linspace(TAU / 2, 0, n + 1)
    x, z = (W - inset) * np.cos(a), WALL + (RISE - inset) * np.sin(a)
    left = np.stack([np.full(2, -(W - inset)), [foot, WALL]], 1)[:1]
    right = np.array([[W - inset, foot]])
    return np.concatenate([left, np.stack([x, z], 1), right])


def vault_x(z, inset=0.0):
    """Half the width of the room at height z."""
    return (W - inset) * (1 if z <= WALL else math.sqrt(max(0, 1 - ((z - WALL) / (RISE - inset)) ** 2)))


def on_wall(side, y, z=0.0):
    """Places something built on the XY plane (Z towards the room, Y up) on a side wall."""
    return k.frame((side * W, y, z), (0, -side, 0), (0, 0, 1), (-side, 0, 0))


FRONT = k.frame((0, L, 0), (-1, 0, 0), (0, 0, 1), (0, -1, 0))   # facing the room from the window wall
BACK = k.frame((0, -L, 0), (1, 0, 0), (0, 0, 1), (0, 1, 0))    # mirrored: x is the room's x


def on_back(x, z):
    """Places something that can be read on the wall behind the guest."""
    return k.frame((x, -L, z), (-1, 0, 0), (0, 0, 1), (0, 1, 0))


def rivet(r=0.011, h=0.007):
    a = np.linspace(0, TAU / 4, 4)
    return lathe(np.stack([r * np.cos(a), h * np.sin(a)], 1), 8)


def rivets(points, normals, r=0.011, h=0.007):
    one = rivet(r, h)
    return Geo.join([one.at(look(p, n)) for p, n in zip(points, normals)])


def build(M):
    # ---- floor: herringbone, turned by 45 degrees
    c = math.sqrt(.5)
    g = grid([[(-W, -L, 0), (-W, L, 0)], [(W, -L, 0), (W, L, 0)]])
    g = g.with_uv([((g.v[i][0] - g.v[i][1]) * c, (g.v[i][0] + g.v[i][1]) * c) for f in g.f for i in f])
    add("floor", g, M["floor"])

    # ---- side walls and vault, bay by bay
    edges = [-L, *RIBS, L]
    skirting = [(0, 0), (.026, 0), (.026, .115), (.019, .128), (.017, .14), (.008, .152), (0, .155)]
    dado = [(0, -.05), (.012, -.05), (.018, -.032), (.03, -.02), (.044, -.01), (.05, .004), (.05, .018), (.04, .026), (0, .028)]
    cornice = [(0, -.10), (.014, -.10), (.018, -.07), (.04, -.055), (.05, -.03), (.072, -.018), (.08, .0), (.08, .016), (0, .02)]
    for s in (-1, 1):
        for a, b in zip(edges, edges[1:]):
            y0 = a + (RIB_W / 2 if a > -L else .06)
            y1 = b - (RIB_W / 2 if b < L else .06)
            mid, span = (a + b) / 2, b - a
            T = on_wall(s, mid)
            # wallpaper, with a hole where a porthole sits
            holes = [circle(PORT_R + .02, 48, x=(y - mid) * -s, y=z - 0) for side, y, z in PORTHOLES if side == s and a < y < b]
            sheet = plate([(-span / 2, DADO), (span / 2, DADO), (span / 2, WALL), (-span / 2, WALL)], .02, holes=holes)
            sheet = Geo.from_bmesh(_front_only(sheet), True).at(T, move(0, 0, -.02))
            add("wallpaper", sheet, M["wallpaper"])
            for name, profile, z in (("skirting", skirting, 0), ("dado", dado, DADO), ("cornice", cornice, WALL)):
                q = np.array(profile)
                g = sweep([(s * W, y0, z), (s * W, y1, z)], np.stack([q[:, 0] * -s, q[:, 1]], 1) * (-1, 1), (0, 0, 1))
                add(name, g if s < 0 else g, M["walnut"])
            # wainscot: stiles, rails and raised fields
            n = 3 if span > 1.2 else 1
            h0, h1 = .155, DADO - .05
            w = (y1 - y0) / n
            parts = [box(y1 - y0, h1 - h0, .012, .001).at(move(0, (h0 + h1) / 2 - 0, 0))]
            parts += [box(y1 - y0, .085, .03, .004).at(move(0, h0 + .0425, 0)), box(y1 - y0, .085, .03, .004).at(move(0, h1 - .0425, 0))]
            for i in range(n + 1):
                x = -(y1 - y0) / 2 + i * w
                x = min(max(x, -(y1 - y0) / 2 + .0425), (y1 - y0) / 2 - .0425)
                parts.append(box(.085, h1 - h0 - .16, .027, .004, grain="y").at(move(x, (h0 + h1) / 2, 0)))
            for i in range(n):
                x = -(y1 - y0) / 2 + (i + .5) * w
                pw, ph = w - .085 - .05, h1 - h0 - .17 - .05
                field = box(pw, ph, .026, .018, 1, grain="y")
                parts.append(field.at(move(x, (h0 + h1) / 2, 0)))
            centre = on_wall(s, (y0 + y1) / 2)
            add("wainscot", Geo.join([p.at(centre) for p in parts]), M["walnut"])

    a = np.linspace(TAU / 2, 0, 41)
    prof = np.stack([W * np.cos(a), WALL + RISE * np.sin(a)], 1)
    ys = np.linspace(-L, L, 9)
    P = np.stack([np.stack([np.full(len(ys), x), ys, np.full(len(ys), z)], 1) for x, z in prof])
    add("vault", _face_in(grid(P)), M["vault"])

    # ---- ribs: painted iron with a brass edge, riveted
    d, w = RIB_D, RIB_W / 2
    iron = [(0, -w), (.03, -w), (.03, -.028), (d - .02, -.022), (d - .02, -w + .01), (d, -w + .01),
            (d, w - .01), (d - .02, w - .01), (d - .02, .022), (.03, .028), (.03, w), (0, w)]
    path = arch(36)
    post = np.arange(.0, WALL, .1)                        # enough points for the light to change along the way up
    path = np.concatenate([np.stack([0 * post - W, post], 1), path[1:-1], np.stack([0 * post + W, post[::-1]], 1)])
    centre = np.array([0, 1.7])
    inward = k.unit(centre - path)
    inward[path[:, 1] <= WALL] = np.stack([-np.sign(path[path[:, 1] <= WALL][:, 0]), 0 * path[path[:, 1] <= WALL][:, 0]], 1)
    for y in RIBS:
        p3 = np.stack([path[:, 0], np.full(len(path), y), path[:, 1]], 1)
        add("rib", sweep(p3, np.array(iron), (0, 1, 0)), M["iron"], lit="vertex", angle=35)
        strip = [(d, -.02), (d + .008, -.017), (d + .008, .017), (d, .02)]
        add("rib-brass", sweep(p3, np.array(strip), (0, 1, 0)), M["brass"], lit="vertex", angle=35)
        pts, nrm = _along(path, .115, inset=d)
        for e in (-1, 1):
            q = np.stack([pts[:, 0], np.full(len(pts), y + e * (w - .024)), pts[:, 1]], 1)
            n = np.stack([nrm[:, 0], 0 * nrm[:, 0], nrm[:, 1]], 1)
            add("rivets", rivets(q, n), M["brass"], lit="vertex")
    crown = [(-.055, 0), (-.05, -.03), (-.03, -.045), (.03, -.045), (.05, -.03), (.055, 0)]
    for a0, b0 in zip(edges, edges[1:]):
        add("crown", sweep([(0, a0, WALL + RISE), (0, b0, WALL + RISE)], np.array(crown) * (1, 1), (0, 0, 1)), M["iron"], angle=35)

    # ---- the window wall
    ring = arch(60)
    out = [(x, z) for x, z in ring]
    wall = _face_front(plate(out, .04, holes=[circle(GLASS + .06, 96, x=0, y=WINDOW[2])]))
    add("window-wall", wall.at(FRONT, move(0, 0, -.04)), M["iron"], angle=30)
    end = [(0, 0), (RIB_D, 0), (RIB_D, .02), (RIB_D - .03, .05), (.03, .07), (0, .07)]
    for y, sgn in ((L, -1), (-L, 1)):
        p3 = np.stack([path[:, 0], np.full(len(path), y), path[:, 1]], 1)
        add("end-rib", sweep(p3, np.array(end) * (1, sgn), (0, 1, 0)), M["iron"], lit="vertex", angle=35)
        pts, nrm = _along(path, .13, inset=RIB_D)
        q = np.stack([pts[:, 0], np.full(len(pts), y + sgn * .012), pts[:, 1]], 1)

    r0 = GLASS
    frame_profile = [(r0 - .02, -.12), (r0 - .02, .035), (r0 - .008, .055), (r0 + .012, .06), (r0 + .024, .085), (r0 + .05, .105),
                     (r0 + .125, .11), (r0 + .15, .10), (r0 + .165, .07), (r0 + .18, .055), (r0 + .185, .0)]
    T = FRONT @ move(0, WINDOW[2], 0)
    add("window-frame", lathe(frame_profile[::-1], 128).at(T), M["brass"], lit="vertex", angle=35)
    nut = lathe([(.0, .03), (.016, .027), (.024, .014), (.026, 0)][::-1], 6)
    add("window-bolts", Geo.join([nut.at(T, rot("z", 360 * i / 28), move(r0 + .088, 0, .108)) for i in range(28)]), M["brass"], lit="vertex", angle=35)
    # Tracery: a ring in the middle and eight spokes, thin enough to look past.
    bar = [(-.017, -.03), (.017, -.03), (.017, .012), (.008, .026), (-.008, .026), (-.017, .012)]
    inner = np.append(circle(.62, 96), np.zeros((96, 1)), 1)
    add("tracery", sweep(inner, np.array(bar), (0, 0, 1), closed=True).at(T), M["brass"], lit="vertex", angle=35)
    spoke = sweep([(.62, 0, 0), (r0 + .0, 0, 0)], np.array(bar), (0, 0, 1))
    add("tracery", Geo.join([spoke.at(T, rot("z", 22.5 + 45 * i)) for i in range(8)]), M["brass"], lit="vertex", angle=35)

    # ---- portholes
    for s, y, z in PORTHOLES:
        T = on_wall(s, y, z)
        r = PORT_R
        prof = [(r - .012, -.16), (r - .012, .02), (r, .04), (r + .03, .05), (r + .06, .045), (r + .075, .02), (r + .08, 0)]
        add("porthole", lathe(prof[::-1], 64).at(T), M["brass"], lit="vertex", angle=35)
        small = lathe([(.0, .02), (.009, .018), (.014, .008), (.015, 0)][::-1], 6)
        add("porthole", Geo.join([small.at(T, rot("z", 45 * i + 22), move(r + .045, 0, .047)) for i in range(8)]), M["brass"], lit="vertex", angle=35)

    # ---- the wall with the lift door
    dw, dh = DOOR_W, DOOR_H
    hole = k.rounded_rect(dw, dh + .3, .2, 8) + (0, dh / 2 - .15)
    hole[:, 1] = np.maximum(hole[:, 1], 0.001)
    outline = _notch(ring, hole)
    wall = _face_front(plate(outline, .04))
    add("back-wall", wall.at(BACK, move(0, 0, -.04)), M["iron"], angle=30)
    wood = _notch(np.array([(-W, 0), (-W, DADO), (W, DADO), (W, 0)]), hole)
    for x0, x1 in ((-W + RIB_D, -dw / 2 - .1), (dw / 2 + .1, W - RIB_D)):
        ww, cx = x1 - x0, (x0 + x1) / 2
        n = 3
        w = ww / n
        h0, h1 = .155, DADO - .05
        parts = [box(ww, h1 - h0, .012, .001).at(move(cx, (h0 + h1) / 2, 0)), box(ww, .085, .03, .004).at(move(cx, h0 + .0425, 0)), box(ww, .085, .03, .004).at(move(cx, h1 - .0425, 0))]
        for i in range(n + 1):
            x = min(max(x0 + i * w, x0 + .0425), x1 - .0425)
            parts.append(box(.085, h1 - h0 - .16, .027, .004, grain="y").at(move(x, (h0 + h1) / 2, 0)))
        for i in range(n):
            parts.append(box(w - .135, h1 - h0 - .22, .026, .018, 1, grain="y").at(move(x0 + (i + .5) * w, (h0 + h1) / 2, 0)))
        parts += [box(ww, .15, .026, .008).at(move(cx, .075, 0)), box(ww, .07, .05, .012).at(move(cx, DADO - .012, 0))]
        add("wainscot", Geo.join([p.at(BACK) for p in parts]), M["walnut"])
    top = np.array([p for p in hole if p[1] > .01])  # starts at the right shoulder, ends at the left foot
    top = top[np.argsort(np.arctan2(top[:, 1] - .6, top[:, 0]))]
    top = top[top[:, 1] > .5]
    jamb = np.concatenate([[(dw / 2, 0)], top, [(-dw / 2, 0)]])
    jamb = np.append(jamb, np.zeros((len(jamb), 1)), 1)
    prof = [(.02, -.05), (.02, .02), (.0, .05), (-.05, .06), (-.09, .045), (-.1, 0)]
    add("lift-frame", sweep(jamb, np.array(prof), (0, 0, 1)).at(BACK), M["brass"], lit="vertex", angle=35)
    leaf = k.rounded_rect(dw - .02, dh + .3, .19, 8) + (0, dh / 2 - .15)
    leaf[:, 1] = np.maximum(leaf[:, 1], .012)
    leaf = _dedupe(leaf)
    door_hole = circle(.14, 40, x=0, y=1.66)
    add("lift-door", _face_front(plate(leaf, .05, .006, holes=[door_hole])).at(BACK, move(0, 0, -.045)), M["iron"], angle=30)
    add("sill", box(dw + .06, .016, .13, .007, 3).at(BACK, move(0, .006, -.022)), M["brass"], lit="vertex")
    raised = k.rounded_rect(dw - .2, .92, .06) + (0, .66)
    add("lift-door", plate(raised, .02, .008).at(BACK, move(0, 0, .002)), M["iron"], angle=30)
    add("lift-door", lathe([(.13, -.06), (.13, .015), (.145, .028), (.175, .026), (.185, .0)][::-1], 48).at(BACK, move(0, 1.66, .005)), M["brass"], lit="vertex", angle=35)
    pts = [(x, y) for x in (-dw / 2 + .055, dw / 2 - .055) for y in np.arange(.12, 1.98, .117)] + [(x, 2.055) for x in np.arange(-.3, .31, .12)]
    add("rivets", rivets([(x, y, .005) for x, y in pts], [(0, 0, 1)] * len(pts), .012).at(BACK), M["brass"], lit="vertex")

    # ---- pipes and a row of rivets on the window wall
    for s in (-1, 1):
        z = 2.62
        x = s * (vault_x(z) - .1)
        add("pipe", tube([(x, -L + .02, z), (x, L - .02, z)], .024, 16), M["brass"], lit="vertex")
        add("pipe", tube([(x - s * .075, -L + .02, z + .065), (x - s * .075, L - .02, z + .065)], .014, 12), M["copper"], lit="vertex")
        for y in (-3.05, -1.8, 0, 1.8, 3.05):
            clip = lathe([(.036, -.012), (.036, .012), (.024, .012), (.024, -.012), (.036, -.012)], 16).at(move(x, y, z), rot("x", 90))
            add("pipe", clip, M["brass"], lit="vertex", angle=35)
    return M


def _along(path, spacing, inset=0.0):
    """Evenly spaced points along the arch, with their inward normals."""
    p = np.asarray(path, float)
    seg = np.linalg.norm(np.diff(p, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    t = np.arange(spacing / 2, s[-1], spacing)
    q = np.stack([np.interp(t, s, p[:, i]) for i in (0, 1)], 1)
    d = np.stack([np.interp(t + .01, s, p[:, i]) - np.interp(t - .01, s, p[:, i]) for i in (0, 1)], 1)
    n = k.unit(np.stack([d[:, 1], -d[:, 0]], 1))
    return q + n * inset, n


def _front_only(geo):
    """Keeps the faces that look towards the room."""
    import bmesh
    bm = geo.bmesh()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < .5], context="FACES")
    return bm


def _face_front(geo):
    import bmesh
    bm = geo.bmesh()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -.5], context="FACES")
    return Geo.from_bmesh(bm, True)


def _face_in(geo):
    n = k.face_normals(geo.v, geo.f)
    mid = np.array([geo.v[list(f)].mean(0) for f in geo.f])
    if (n * (np.array([0, 0, 1.5]) - mid)).sum() < 0:
        geo = Geo(geo.v * (-1, 1, 1), geo.f, geo.uv)
    return geo


def _dedupe(p):
    keep = [0] + [i for i in range(1, len(p)) if np.linalg.norm(p[i] - p[i - 1]) > 1e-4]
    return p[keep]


def _notch(outline, hole):
    """Cuts a doorway that reaches the floor out of an outline that also does."""
    h = hole[hole[:, 1] > .01]
    h = h[np.argsort(-np.arctan2(h[:, 1] - .3, h[:, 0]))]
    left, right = h[0], h[-1]
    door = np.concatenate([[(left[0], 0)], h, [(right[0], 0)]])
    o = np.asarray(outline)
    return np.concatenate([o, door[::-1]])
