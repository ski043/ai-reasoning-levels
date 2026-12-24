"""Models the lamp room in Blender. Units are metres, z is up, the door is at +y.
Usage: python art/room.py <work dir>   -> <work dir>/room.blend"""
import bpy, sys, math, random
import numpy as np
from math import pi, sin, cos, tau, radians as rad
WORK = sys.argv[1]
random.seed(4); RNG = np.random.default_rng(4)
R = 5.2; AP = R * cos(pi / 12)            # corner radius and apothem of the 12-sided room

# ---------------------------------------------------------------- mesh accumulator
def T(x=0, y=0, z=0): m = np.eye(4); m[:3, 3] = x, y, z; return m
def Rz(a): m = np.eye(4); m[:2, :2] = [[cos(a), -sin(a)], [sin(a), cos(a)]]; return m
def Rx(a): m = np.eye(4); m[1:3, 1:3] = [[cos(a), -sin(a)], [sin(a), cos(a)]]; return m
def Ry(a): m = np.eye(4); m[0, 0] = m[2, 2] = cos(a); m[0, 2] = sin(a); m[2, 0] = -sin(a); return m
def S(x, y, z): return np.diag([x, y, z, 1.])
def face(x, y, tx=0, ty=0):               # frame at (x, y) whose +y looks toward (tx, ty)
    return T(x, y) @ Rz(math.atan2(ty - y, tx - x) - pi / 2)

nodes = {"static": {"m": np.eye(4), "parts": []}}
state = {"node": "static", "M": np.eye(4)}
class at:
    def __init__(s, m): s.m = m
    def __enter__(s): s.old = state["M"]; state["M"] = s.old @ s.m
    def __exit__(s, *a): state["M"] = s.old
class node:                               # a separate, movable object; its origin is the current frame
    def __init__(s, name): s.n = name
    def __enter__(s): s.old = state["node"]; nodes[s.n] = {"m": state["M"].copy(), "parts": []}; state["node"] = s.n
    def __exit__(s, *a): state["node"] = s.old

def add(mat, V, N, F, col=(1, 1, 1), uv=None, scale=1.0, grain=None):
    V = np.asarray(V, float); N = np.asarray(N, float)
    if uv is None:                        # box projection in metres, wood grain along the longest side
        ext = V.max(0) - V.min(0); L = int(np.argmax(ext)) if grain is None else grain
        ax = np.argmax(np.abs(N), 1); off = RNG.random(2) * 7; uv = np.zeros((len(V), 2))
        for a in range(3):
            o = [i for i in range(3) if i != a]
            if L in o and o[0] != L: o = o[::-1]
            k = ax == a; uv[k] = V[k][:, o]
        uv = uv / scale + off
    M = state["M"]; W = V @ M[:3, :3].T + M[:3, 3]
    Nw = N @ np.linalg.inv(M[:3, :3]); Nw /= np.maximum(np.linalg.norm(Nw, axis=1, keepdims=True), 1e-9)
    if np.linalg.det(M[:3, :3]) < 0: F = [f[::-1] for f in F]
    nodes[state["node"]]["parts"].append((mat, W, Nw, F, np.asarray(uv, float), np.broadcast_to(np.asarray(col, float), (len(V), 3))))

def box(mat, size, loc=(0, 0, 0), col=(1, 1, 1), b=.006, rot=None, **k):
    h = np.array(size) / 2.; b = min(b, h.min() * .6); V, N, idx = [], [], {}
    for a in range(3):
        for s in (-1, 1):
            o = [i for i in range(3) if i != a]
            for u in (-1, 1):
                for v in (-1, 1):
                    p = np.zeros(3); p[a] = s * h[a]; p[o[0]] = u * (h[o[0]] - b); p[o[1]] = v * (h[o[1]] - b)
                    n = np.zeros(3); n[a] = s; sg = [0, 0, 0]; sg[a] = s; sg[o[0]] = u; sg[o[1]] = v
                    idx[(a, tuple(sg))] = len(V); V.append(p); N.append(n)
    F = []
    def f(ids):
        P = [V[i] for i in ids]; c = np.cross(P[1] - P[0], P[2] - P[0])
        F.append(ids if np.dot(c, sum(P)) > 0 else ids[::-1])
    for a in range(3):
        o = [i for i in range(3) if i != a]
        for s in (-1, 1):
            q = []
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)): g = [0, 0, 0]; g[a] = s; g[o[0]] = u; g[o[1]] = v; q.append(idx[(a, tuple(g))])
            f(q)
    for c in range(3):                    # edges parallel to axis c
        a1, a2 = [i for i in range(3) if i != c]
        for s1 in (-1, 1):
            for s2 in (-1, 1):
                g = [0, 0, 0]; g[a1] = s1; g[a2] = s2; g[c] = -1; g2 = list(g); g2[c] = 1
                f([idx[(a1, tuple(g))], idx[(a1, tuple(g2))], idx[(a2, tuple(g2))], idx[(a2, tuple(g))]])
    for x in (-1, 1):
        for y in (-1, 1):
            for z in (-1, 1): f([idx[(a, (x, y, z))] for a in range(3)])
    M = T(*loc) @ (rot if rot is not None else np.eye(4))
    with at(M): add(mat, V, N, F, col, **k)

def grid(mat, P, col=(1, 1, 1), uv=None, wrap_u=False, wrap_v=False, flip=False, **k):
    """P[i][j] -> smooth surface."""
    P = np.asarray(P, float); n, m = P.shape[:2]
    du = (np.roll(P, -1, 0) - np.roll(P, 1, 0)) if wrap_u else np.gradient(P, axis=0)
    dv = (np.roll(P, -1, 1) - np.roll(P, 1, 1)) if wrap_v else np.gradient(P, axis=1)
    N = np.cross(du, dv); l = np.linalg.norm(N, axis=2, keepdims=True); N = N / np.maximum(l, 1e-12)
    F = []
    for i in range(n if wrap_u else n - 1):
        for j in range(m if wrap_v else m - 1):
            a, b, c, d = i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m
            F.append([a, b, c, d])
    if flip: N = -N; F = [f[::-1] for f in F]
    add(mat, P.reshape(-1, 3), N.reshape(-1, 3), F, col, None if uv is None else np.asarray(uv).reshape(-1, 2), **k)

def lathe(mat, prof, segs=32, col=(1, 1, 1), crease=32, a0=0, a1=tau, uvfn=None, **k):
    """Spin [(r, z), ...] (bottom to top, outside surface) around z. Corners sharper than `crease` stay sharp."""
    p = np.asarray(prof, float); d = np.diff(p, axis=0); ln = np.hypot(*d.T); ok = ln > 1e-7
    p = np.vstack([p[:-1][ok], p[-1]]); d = np.diff(p, axis=0)
    n = np.stack([d[:, 1], -d[:, 0]], 1); n /= np.linalg.norm(n, axis=1, keepdims=True)
    runs, cur = [], [(p[0], n[0])]
    for i in range(1, len(p) - 1):
        if np.dot(n[i - 1], n[i]) < cos(rad(crease)): cur.append((p[i], n[i - 1])); runs.append(cur); cur = [(p[i], n[i])]
        else: q = n[i - 1] + n[i]; cur.append((p[i], q / np.linalg.norm(q)))
    cur.append((p[-1], n[-1])); runs.append(cur)
    full = abs(a1 - a0 - tau) < 1e-6; th = np.linspace(a0, a1, segs + 1); arc = 0
    for run in runs:
        V, N, U = [], [], []
        for q, nn in run:
            for t in th: V.append((q[0] * cos(t), q[0] * sin(t), q[1])); N.append((nn[0] * cos(t), nn[0] * sin(t), nn[1]))
        m = segs + 1; F = []
        for i in range(len(run) - 1):
            for j in range(segs):
                f = [i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j]
                if run[i][0][0] < 1e-6: f = [f[0], f[2], f[3]]
                elif run[i + 1][0][0] < 1e-6: f = f[:3]
                F.append(f)
        V = np.array(V); rr = max(q[0][0] for q in run)
        uv = None
        if uvfn: uv = [uvfn(v) for v in V]
        elif abs(run[0][1][1]) < .9:      # wrap the side
            s = np.r_[0, np.cumsum([np.linalg.norm(run[i + 1][0] - run[i][0]) for i in range(len(run) - 1)])]
            uv = [(t * rr, s[i] + arc) for i in range(len(run)) for t in th]
        add(mat, V, N, F, col, uv, **k)

def cyl(mat, r, h, loc=(0, 0, 0), segs=20, b=.005, col=(1, 1, 1), rot=None, r2=None, **k):
    r2 = r if r2 is None else r2; b = min(b, r * .4, h * .4)
    with at(T(*loc) @ (rot if rot is not None else np.eye(4))):
        lathe(mat, [(0, 0), (r - b, 0), (r, b), (r2, h - b), (r2 - b, h), (0, h)], segs, col, crease=50, **k)

def tube(mat, pts, r, segs=10, col=(1, 1, 1), closed=False, caps=True, **k):
    P = np.asarray(pts, float); n = len(P); rr = np.broadcast_to(r, n)
    t = (np.roll(P, -1, 0) - np.roll(P, 1, 0)) if closed else np.gradient(P, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    u = np.cross(t[0], [0, 0, 1.]);
    if np.linalg.norm(u) < 1e-3: u = np.cross(t[0], [1., 0, 0])
    V, N = [], []
    for i in range(n):
        u = u - t[i] * np.dot(u, t[i]); u /= np.linalg.norm(u); v = np.cross(t[i], u)
        for j in range(segs): a = tau * j / segs; q = u * cos(a) + v * sin(a); V.append(P[i] + q * rr[i]); N.append(q)
    F = [[i * segs + j, i * segs + (j + 1) % segs, ((i + 1) % n) * segs + (j + 1) % segs, ((i + 1) % n) * segs + j] for i in range(n if closed else n - 1) for j in range(segs)]
    if caps and not closed:
        for e, s in ((0, -1), (n - 1, 1)):
            b = len(V); V.append(P[e]); N.append(t[e] * s)
            for j in range(segs): V.append(V[e * segs + j]); N.append(t[e] * s)
            for j in range(segs): f = [b, b + 1 + j, b + 1 + (j + 1) % segs]; F.append(f if s > 0 else f[::-1])
    add(mat, V, N, F, col, **k)

def ring(mat, rad_, r, z, segs=72, ts=8, **k):
    tube(mat, [(rad_ * cos(t), rad_ * sin(t), z) for t in np.linspace(0, tau, segs, endpoint=False)], r, ts, closed=True, **k)

def sq(mat, size, e1=.35, e2=.35, loc=(0, 0, 0), rot=None, n=20, m=32, col=(1, 1, 1), fn=None, **k):
    """Superellipsoid: cushions, pillows, anything plump."""
    c = lambda a, e: np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e; s = lambda a, e: np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e
    u = np.linspace(-pi, pi, m, endpoint=False)[None, :]; v = np.linspace(-pi / 2 + 1e-3, pi / 2 - 1e-3, n)[:, None]
    P = np.dstack([c(v, e1) * c(u, e2), c(v, e1) * s(u, e2), s(v, e1) * np.ones_like(u)]) * (np.array(size) / 2)
    if fn: P = fn(P)
    with at(T(*loc) @ (rot if rot is not None else np.eye(4))): grid(mat, P, col, wrap_v=True, flip=True, **k)

def ball(mat, r, loc, col=(1, 1, 1), n=10, m=16, **k): sq(mat, (2 * r,) * 3, 1, 1, loc, n=n, m=m, col=col, **k)
def rivet(mat, loc, r=.013, out=(0, 0, 1), col=(1, 1, 1)):
    z = np.array(out, float); x = np.cross(z, [.3, .5, .81]); x /= np.linalg.norm(x); M = np.eye(4); M[:3, 0] = x; M[:3, 1] = np.cross(z, x); M[:3, 2] = z; M[:3, 3] = loc
    with at(M): lathe(mat, [(r, 0), (r * .8, r * .5), (0, r * .72)], 7, col, crease=80)
def quad(mat, w, h, loc=(0, 0, 0), rot=None, col=(1, 1, 1), n=1):
    """Upright picture plane facing +y, with 0..1 uv."""
    P = [[(-(i / n - .5) * w, 0, (j / n - .5) * h) for j in range(n + 1)] for i in range(n + 1)]
    uv = [[(i / n, j / n) for j in range(n + 1)] for i in range(n + 1)]
    with at(T(*loc) @ (rot if rot is not None else np.eye(4))): grid(mat, P, col, uv)

DARK = (.36, .27, .22); MID = (.62, .5, .42); TEAL = (.045, .15, .155); GREEN = (.03, .095, .1); IRON = (.05, .06, .065); CREAM = (.8, .74, .62)

# ---------------------------------------------------------------- floor
y = -5.15
while y < 5.15:
    w = random.uniform(.13, .17); ch = math.sqrt(max(0, 5.12 ** 2 - max(abs(y), abs(y + w)) ** 2)) if max(abs(y), abs(y + w)) < 5.12 else 0
    x = -ch - random.uniform(0, 1.5) if ch else 0
    while ch and x < ch:
        l = random.uniform(1.1, 2.6); a, b = max(x, -ch), min(x + l, ch); x += l
        if b - a > .06:
            t = random.uniform(.62, 1.0); box("floor", (b - a - .003, w - .003, .04), ((a + b) / 2, y + w / 2, -.02), (t * .50, t * .40, t * .35), .003)
    y += w
lathe("iron", [(5.3, -.05), (0, -.05)], 48, col=IRON)
lathe("rug", [(2.62, 0), (2.62, .012), (2.6, .016), (0, .016)][0:4], 96, crease=30, uvfn=lambda v: (v[0] / 5.24 + .5, v[1] / 5.24 + .5))
for t in np.linspace(0, tau, 300, endpoint=False):  # rug fringe
    q = random.uniform(-.012, .012); box("cloth", (.07, .007, .006), (0, 0, 0), (.55, .47, .33), .002, rot=Rz(t + q) @ T(2.65, 0, .005))

# ---------------------------------------------------------------- walls and windows
def arc(r, z, a0, a1, n=24): return [(r * cos(t), r * sin(t), z) for t in np.linspace(a0, a1, n)]
W = 2 * R * sin(pi / 12)
for i in range(12):
    with at(Rz(i * pi / 6 - pi / 2) @ T(0, AP)):       # local +y points outward
        solid = i in (2, 3, 4); top = 2.72 if solid else .52
        box("paint", (W, .10, top), (0, .06, top / 2), GREEN)
        box("wood", (W - .1, .30, .045), (0, -.05, top + .02), MID, .012)
        box("wood", (W - .1, .03, .14), (0, -.005, .07), DARK, .01)
        box("wood", (W - .1, .028, .07), (0, -.004, top - .05), DARK, .01)
        if i != 3:
            nz = 3 if solid else 1; nx = 4; ph = (top - .3) / nz
            for a in range(nx):
                for b in range(nz):
                    px = (a - (nx - 1) / 2) * (W - .22) / nx; pz = .18 + ph * (b + .5); pw = (W - .22) / nx - .07; hh = ph - .07
                    box("paint", (pw, .012, hh), (px, .008, pz), TEAL, .004); box("paint", (pw - .1, .03, hh - .1), (px, .006, pz), TEAL, .012)
        # upper glazing
        z0 = 2.80
        box("iron", (W - .1, .11, .08), (0, .03, z0), IRON, .015)
        for s in (-1, 1):                               # diagonal astragals
            n = 4; H = 2.0; d = (W - .12) / n
            for k in range(-3, n + 1):
                xa = -(W - .12) / 2 + k * d; pts = []
                for q in np.linspace(0, 1, 9):
                    X = xa + q * d * 3
                    if -(W - .12) / 2 - .001 <= X <= (W - .12) / 2 + .001: pts.append((s * X, .03, z0 + .03 + q * H))
                if len(pts) > 1: tube("iron", pts, .014, 6, IRON)
        with node(f"glass{i}"):
            quad("glass", W, 4.85 - top, (0, .045, (4.85 + top) / 2))
    a = i * pi / 6 + pi / 12                            # corner post
    with at(Rz(a - pi / 2) @ T(0, R)):
        box("iron", (.13, .20, 4.95), (0, -.02, 2.475), IRON, .02); box("iron", (.19, .03, 4.95), (0, -.125, 2.475), IRON, .008)
        for z in np.arange(.2, 4.9, .235):
            for s in (-1, 1): rivet("brass", (s * .07, -.14, z), .013, (0, -1, 0), (.75, .55, .3))
for z, rr in ((4.86, .05), (4.98, .07)): ring("iron", 5.1, rr, z, 96, 10, col=IRON)
ring("brass", 5.02, .028, 4.80, 96, col=(.86, .60, .28))
# dome
dome = [(5.16 * cos(t) ** .96 if t < pi / 2 - .01 else .12, 4.98 + 2.25 * sin(t)) for t in np.linspace(0, pi / 2 - .09, 26)]
def dome_uv(v):
    r_ = math.hypot(v[0], v[1]); q = math.atan2((v[2] - 4.98) / 2.25, r_ / 5.16); q = 1 - q / (pi / 2); k = .97 * q / max(r_, 1e-6) / 2
    return (v[0] * k + .5, v[1] * k + .5)
P = [[(r_ * cos(t), r_ * sin(t), z) for t in np.linspace(0, tau, 97)] for r_, z in dome]
grid("dome", P, uv=[[dome_uv(p) for p in row] for row in P])
for i in range(12):
    a = i * pi / 6 + pi / 12; tube("brass", [((r_ - .03) * cos(a), (r_ - .03) * sin(a), z - .02) for r_, z in dome], .032, 8, (.80, .56, .27), caps=False)
ring("brass", .6, .05, 7.17, 48, 10, col=(.86, .6, .28)); lathe("iron", [(.62, 7.17), (0, 7.2)][::-1], 32, IRON)

# outside gallery
for i in range(12):
    with at(Rz(i * pi / 6 - pi / 2)):
        ww = 2 * 6.7 * math.tan(pi / 12)
        box("iron", (ww * .89, 1.35, .06), (0, 5.98, -.12), (.07, .09, .09), .01)
        for z in (.35, .72, 1.05): box("iron", (ww, .035 if z < 1 else .06, .035 if z < 1 else .05), (0, 6.62, z - .1), (.08, .1, .1), .01)
        for s in (-.5, 0): box("iron", (.05, .05, 1.1), (s * ww, 6.62, .45), (.08, .1, .1), .01)
        for _ in range(7): ball("paint", random.uniform(.015, .05), (random.uniform(-.5, .5) * ww, 6.62 + random.uniform(-.04, .04), random.choice([.25, .62, .96]) + .02), (.3, .29, .25), 5, 8)

# ---------------------------------------------------------------- lens carriage: the bed's canopy
BR = (.90, .62, .28)
for i in range(6):
    a = i * pi / 3; x, yy = 1.66 * cos(a), 1.66 * sin(a)
    with at(T(x, yy)):
        lathe("brass", [(.075, .016), (.08, .05), (.055, .08), (.05, .13), (.026, .17), (.024, 1.15), (.04, 1.17), (.045, 1.2), (.04, 1.23), (.024, 1.25), (.022, 2.28), (.05, 2.33), (.055, 2.40)], 16, BR)
        if i % 3:
            P = []; ph = random.random() * 6
            for z in np.linspace(.03, 2.36, 44):          # curtains tied back to the columns
                k = (z - 1.28) / 1.1; b_ = .05 + .105 * min(1, abs(k)) ** .75 + .02 * max(0, -k)
                P.append([((b_ * (1 + .30 * sin(9 * t + ph + z * .5) * min(1, .35 + abs(k))) + .008) * cos(t), (b_ * (1 + .30 * sin(9 * t + ph + z * .5) * min(1, .35 + abs(k))) + .008) * sin(t), z) for t in np.linspace(0, tau, 72, endpoint=False)])
            grid("cloth", P, (.66, .60, .50), wrap_v=True, flip=True); ring("brass", .07, .012, 1.28, 20, 6, col=BR)
lathe("iron", [(1.52, 2.40), (1.74, 2.40), (1.76, 2.42), (1.76, 2.50), (1.74, 2.52), (1.05, 2.52), (1.03, 2.50), (1.03, 2.42), (1.05, 2.40), (1.52, 2.40)], 72, IRON)
for i in range(54):                                        # the bed's ceiling: boards fanned round the lens
    with at(Rz(i * tau / 54)): box("wood", (.42, .148, .014), (1.285, 0, 2.394), np.array(DARK) * random.uniform(.8, 1.5), .004)
ring("brass", 1.50, .012, 2.390, 72, 6, col=BR)
ring("brass", 1.765, .014, 2.46, 72, 6, col=BR); ring("brass", 1.03, .022, 2.40, 60, col=BR)
for i in range(24): t = i * tau / 24; rivet("brass", (1.76 * cos(t), 1.76 * sin(t), 2.435 if i % 2 else 2.485), .014, (cos(t), sin(t), 0), BR)
for i in range(3):                                         # uprights to the crown
    a = i * tau / 3 + pi / 6; tube("brass", [(1.2 * cos(a), 1.2 * sin(a), 2.5), (1.2 * cos(a), 1.2 * sin(a), 4.72), (.9 * cos(a), .9 * sin(a), 4.95), (.2 * cos(a), .2 * sin(a), 5.02)], .02, 8, BR)
cyl("brass", .24, .16, (0, 0, 4.95), 40, .02, BR); cyl("iron", .05, 2.1, (0, 0, 5.1), 16, col=IRON); cyl("brass", .12, .2, (0, 0, 5.9), 24, .02, BR)
def gear(r, z, th, x=0, y=0, teeth=40):
    with at(T(x, y, z)):
        lathe("brass", [(r * .78, 0), (r, 0), (r, th), (r * .78, th), (r * .78, 0)], 60, BR)
        for k in range(5): box("brass", (r * .8, .022, th * .7), (0, 0, 0), BR, .003, rot=Rz(k * tau / 5) @ T(r * .4, 0, th / 2))
        for k in range(teeth): box("brass", (.03, r * tau / teeth * .5, th), (0, 0, 0), BR, .003, rot=Rz(k * tau / teeth) @ T(r + .012, 0, th / 2))
gear(.62, 5.14, .03, teeth=64); gear(.2, 5.18, .03, .84, 0, 22); gear(.33, 5.22, .025, -.5, .55, 36); cyl("brass", .03, .3, (.84, 0, 5.0), 12, col=BR); cyl("brass", .03, .3, (-.5, .55, 5.0), 12, col=BR)

with node("lensframe"):
    for z, r_ in ((2.56, .80), (3.10, .985), (4.02, .985), (4.62, .68)): ring("brass", r_, .024, z, 72, 8, col=BR)
    for i in range(8):
        a = i * pi / 4 + pi / 8 * 0 + pi / 4 * .5
        tube("brass", [(.80 * cos(a), .80 * sin(a), 2.56), (.985 * cos(a), .985 * sin(a), 3.10), (.985 * cos(a), .985 * sin(a), 4.02), (.68 * cos(a), .68 * sin(a), 4.62)], .015, 6, BR)
    for i in range(4):
        with at(Rz(i * pi / 2 - pi / 2) @ T(0, .99, 3.56) @ Rx(-pi / 2)): ring("brass", .435, .02, 0, 48, 8, col=BR)
    for i in range(3): a = i * tau / 3; tube("brass", [(0, 0, 4.9), (.35 * cos(a), .35 * sin(a), 4.82), (.68 * cos(a), .68 * sin(a), 4.62)], .016, 6, BR)
with node("lens"):
    def prisms(z0, z1, r0, r1, n):
        for k in range(n):
            za, zb = z0 + (z1 - z0) * k / n, z0 + (z1 - z0) * (k + .9) / n; ra, rb = r0 + (r1 - r0) * k / n, r0 + (r1 - r0) * (k + .9) / n
            lathe("lens", [(ra - .05, za), (ra + .02, za + (zb - za) * .25), (rb + .015, za + (zb - za) * .72), (rb - .05, zb)], 64, crease=12)
    prisms(2.60, 3.07, .80, .95, 8); prisms(4.06, 4.59, .93, .67, 9)
    prisms(3.13, 3.99, .92, .92, 11)
    for i in range(4):
        with at(Rz(i * pi / 2 - pi / 2) @ T(0, .96, 3.56) @ Rx(-pi / 2)):
            lathe("lens", [(.135 * sin(t) if t else 0, .075 * cos(t)) for t in np.linspace(pi / 2, 0, 9)], 48, crease=60)
            for k in range(7): r_ = .145 + k * .040; lathe("lens", [(r_ + .036, .0), (r_ + .030, .035), (r_, .058 - k * .003), (r_, 0)], 56, crease=12)

# ---------------------------------------------------------------- bed
lathe("wood", [(1.42, .016), (1.42, .06), (1.36, .08), (1.36, .26), (1.42, .28), (1.43, .33), (1.40, .345), (1.2, .345)], 96, DARK); 
for i in range(24):
    with at(Rz(i * tau / 24)): box("wood", (.02, .24, .13), (1.362, 0, .17), MID, .008)
ring("brass", 1.425, .012, .305, 96, 6, col=BR)
lathe("linen", [(1.25, .33), (1.31, .35), (1.325, .42), (1.325, .50), (1.30, .55), (1.24, .575), (0, .585)], 96, (.80, .76, .68), crease=70)

def sim(name, w, h, nx, ny, center, z, colliders, frames, rotz=0.0, mass=.35, wav=.012):
    """Drop a sheet onto the bed and let Blender's cloth solver arrange it."""
    me = bpy.data.meshes.new(name); V = []; c, s = cos(rotz), sin(rotz)
    for i in range(nx + 1):
        for j in range(ny + 1):
            x, y_ = (i / nx - .5) * w, (j / ny - .5) * h
            V.append((center[0] + x * c - y_ * s, center[1] + x * s + y_ * c, z + wav * sin(x * 9 + y_ * 3) * cos(y_ * 7 - x * 2)))
    F = [[i * (ny + 1) + j, (i + 1) * (ny + 1) + j, (i + 1) * (ny + 1) + j + 1, i * (ny + 1) + j + 1] for i in range(nx) for j in range(ny)]
    me.from_pydata(V, [], F); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    m = o.modifiers.new("c", "CLOTH"); q = m.settings; q.quality = 6; q.mass = mass; q.bending_stiffness = 1.2; q.tension_stiffness = q.compression_stiffness = 20; q.shear_stiffness = 8
    m.collision_settings.distance_min = .012; m.collision_settings.use_self_collision = True; m.collision_settings.self_distance_min = .012
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    for f in range(1, frames + 1): bpy.context.scene.frame_set(f)
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); em = ev.to_mesh(); out = np.array([v.co[:] for v in em.vertices]).reshape(nx + 1, ny + 1, 3)
    bpy.data.objects.remove(o); return out
def collider(prof):
    n = 64; V = [(r_ * cos(t * tau / n), r_ * sin(t * tau / n), z) for r_, z in prof for t in range(n)]
    F = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j] for i in range(len(prof) - 1) for j in range(n)]
    me = bpy.data.meshes.new("col"); me.from_pydata(V, [], F); o = bpy.data.objects.new("col", me); bpy.context.collection.objects.link(o)
    c = o.modifiers.new("c", "COLLISION"); o.collision.thickness_outer = .015; o.collision.cloth_friction = 12; return o
bpy.ops.wm.read_factory_settings(use_empty=True)
c1 = collider([(1.44, .0), (1.44, .33), (1.33, .36), (1.33, .52), (1.29, .57), (.6, .585), (.01, .585)])
floor = collider([(3, .02), (.02, .02)])
def smooth(P, n=2):
    for _ in range(n): Q = P.copy(); Q[1:-1] = (P[:-2] + P[1:-1] * 2 + P[2:]) / 4; P = Q.copy(); P[:, 1:-1] = (Q[:, :-2] + Q[:, 1:-1] * 2 + Q[:, 2:]) / 4
    return P
def fine(P): from scipy import ndimage as nd; return np.dstack([nd.zoom(P[..., k], 2, order=3, mode="nearest", grid_mode=False) for k in range(3)])
def sheet(mat, P, th, col, scale=1.0):
    from scipy import ndimage as nd
    P = np.dstack([nd.zoom(P[..., k], 2, order=3) for k in range(3)]); n, m = P.shape[:2]
    N = np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1)); N /= np.linalg.norm(N, axis=2, keepdims=True)
    up = P + N * th; e = np.zeros((n, m)); e[0] = e[-1] = 1; e[:, 0] = e[:, -1] = 1
    up = np.where(e[..., None] > 0, P + N * th * .3, up)
    uv = np.dstack(np.meshgrid(np.arange(n) * .02, np.arange(m) * .02, indexing="ij")) / scale
    grid(mat, up, col, uv); grid(mat, P - N * .002, col, uv, flip=True)
D = sim("duvet", 3.1, 2.15, 62, 43, (0, .62), .66, None, 46); sheet("linen", smooth(D), .035, (.86, .82, .74))
me = bpy.data.meshes.new("dv"); n, m = D.shape[:2]; me.from_pydata((D + [0, 0, .035]).reshape(-1, 3).tolist(), [], [[i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1] for i in range(n - 1) for j in range(m - 1)])
o = bpy.data.objects.new("dv", me); bpy.context.collection.objects.link(o); o.modifiers.new("c", "COLLISION"); o.collision.thickness_outer = .012; o.collision.cloth_friction = 14
Q = sim("throw", 2.9, .95, 64, 21, (.12, .78), .78, None, 46, .22, .4); sheet("velvet", smooth(Q), .016, (.33, .035, .03))
for x in np.linspace(0, 1, 26):                            # tassels on the throw
    for k in (0, -1): p = smooth(Q)[k, int(x * 21)]; tube("cloth", [p, p + [0, 0, -.03 if p[2] > .08 else -.005], p + [0, 0, -.07 if p[2] > .1 else -.01]], [.004, .009, .007], 5, (.55, .38, .16))
def pinch(P):
    u, v = P[..., 0] / P[..., 0].max(), P[..., 1] / P[..., 1].max(); k = 1 - .82 * np.clip(np.maximum(abs(u), abs(v)), 0, 1) ** 3.2
    P = P.copy(); P[..., 2] = P[..., 2] * k + .012 * np.sin(u * 5 + v * 3) * k; P[..., 0] *= 1 - .07 * (1 - v ** 2); P[..., 1] *= 1 - .09 * (1 - u ** 2); return P
for x, yy, a, tilt, c in ((-.48, -.83, .10, .5, (.84, .8, .72)), (.46, -.85, -.12, .5, (.84, .8, .72)), (-.22, -.58, -.05, .75, (.84, .8, .72))):
    sq("linen", (.80, .52, .30), .6, .22, (x, yy, .70), Rz(a) @ Rx(tilt), 26, 52, c, pinch)
sq("velvet", (.46, .46, .24), .6, .2, (.36, -.50, .74), Rz(.5) @ Rx(.8), 24, 44, (.05, .20, .20), pinch)

# ---------------------------------------------------------------- lamp telegraph (light switch), left of the way in
with at(face(1.6, 2.12, .1, 4.5)):
    lathe("brass", [(.20, 0), (.21, .02), (.21, .05), (.17, .07), (.10, .10), (.065, .16), (.055, .30), (.052, .80), (.075, .84), (.08, .88), (.06, .92), (.06, .98)], 32, BR)
    ring("brass", .058, .012, .45, 24, 6, col=BR)
    with at(T(0, 0, 1.16) @ Rx(-pi / 2)):
        with at(T(0, 0, -.10)): lathe("brass", [(0, 0), (.19, 0), (.215, .02), (.215, .16), (.20, .185), (.185, .185), (.18, .17), (0, .17)], 48, BR)
    with at(T(0, .075, 1.16)): quad("dial", .36, .36)
    for k in range(12): a = k * tau / 12; rivet("brass", (.20 * cos(a), .086, 1.16 + .20 * sin(a)), .009, (0, 1, 0), BR)
    with at(T(0, .10, 1.16)):
        with node("lever"):
            with at(Rx(-pi / 2)): cyl("brass", .04, .035, (0, 0, -.01), 24, .008, BR)
            box("brass", (.026, .014, .34), (0, .012, .15), BR, .005); sq("handle", (.06, .06, .15), .7, 1, (0, .012, .37), n=14, m=18, col=(.30, .035, .03))
            box("brass", (.012, .008, .14), (0, .012, -.08), BR, .003)

# ---------------------------------------------------------------- lectern with the logbook, right of the way in
with at(face(-1.6, 2.12, -.1, 4.5)):
    lathe("wood", [(.25, 0), (.26, .03), (.22, .07), (.12, .10), (.07, .16), (.06, .30), (.085, .42), (.06, .55), (.05, .85), (.09, .95), (.10, .98), (0, .98)], 28, DARK)
    ring("brass", .24, .012, .06, 32, 6, col=BR)
    with at(T(0, 0, 1.03) @ Rx(-.5)):
        box("wood", (.80, .56, .035), (0, 0, 0), MID, .01); box("wood", (.80, .03, .06), (0, .27, .025), DARK, .008)
        box("leather", (.70, .46, .012), (0, -.005, .024), (.16, .05, .03), .005)
        for s in (-1, 1):
            n = 12; prof = lambda q: .012 + .040 * math.sqrt(max(0, 1 - (1 - q) ** 2.4)) * (1 - .55 * q ** 2.5) if q > 0 else .012
            P = [[(s * q * .325, (v - .5) * .43, .03 + prof(q)) for v in np.linspace(0, 1, 5)] for q in np.linspace(0, 1, n + 1)]
            uv = [[((1 - q) if s > 0 else q, 1 - v) for v in np.linspace(0, 1, 5)] for q in np.linspace(0, 1, n + 1)]
            grid("page_l" if s > 0 else "page_r", P, uv=uv, flip=s < 0)
            E = [[(s * .325, (v - .5) * .43, z) for v in (0, 1)] for z in (.03, .03 + prof(1))]; grid("paper", E, CREAM, flip=s < 0)
            for e in (-1, 1): grid("paper", [[(s * q * .325, e * .215, z) for q in np.linspace(0, 1, n + 1)] for z in (.03,)] + [[(s * q * .325, e * .215, .03 + prof(q)) for q in np.linspace(0, 1, n + 1)]], CREAM, flip=(s * e < 0))
        box("velvet", (.016, .30, .003), (.02, .13, .062), (.4, .03, .03), .001)
        tube("brass", [(-.22, .12, .085), (-.05, .02, .082)], .006, 8, BR)
    tube("brass", [(-.33, -.2, 1.10), (-.36, -.27, 1.35), (-.30, -.24, 1.52), (-.16, -.12, 1.56)], .011, 8, BR)
    with at(T(-.12, -.09, 1.50)): lathe("brass", [(.10, -.03), (.085, .02), (.05, .055), (.02, .07), (0, .075)], 28, BR); lathe("brass", [(0, .06), (.045, .045), (.08, .015), (.095, -.03)], 28, BR); ball("glow", .026, (0, 0, .0))

# ---------------------------------------------------------------- the horn and its red button
with at(face(3.25, -1.15, .3, 1.6)):
    box("wood", (.62, .46, .06), (0, 0, .03), DARK, .015); box("paint", (.52, .38, .80), (0, 0, .46), (.10, .025, .02), .012)
    box("wood", (.44, .012, .62), (0, .19, .46), (.42, .2, .14), .006); box("wood", (.60, .46, .04), (0, 0, .88), DARK, .012)
    for a in (-1, 1):
        for b_ in (0, 1): rivet("brass", (a * .19, .197, .2 + .52 * b_), .013, (0, 1, 0), BR)
    with at(T(0, .197, .56)): quad("plate", .34, .17, (0, .002, 0)); box("brass", (.36, .008, .19), (0, -.004, 0), BR, .003)
    with at(T(0, .10, .90)):
        lathe("brass", [(.125, 0), (.125, .02), (.11, .035), (.085, .04), (.085, .025), (0, .025)], 40, BR); lathe("glowred", [(.105, .0375), (.092, .0405)], 40)
        for k in range(8): a = k * tau / 8 + .2; rivet("brass", (.117 * cos(a), .117 * sin(a), .022), .008, (0, 0, 1), BR)
        with node("button"): lathe("button", [(.078, -.03), (.078, .035), (.074, .048), (.06, .060), (.03, .068), (0, .070)], 40, (.62, .012, .01), crease=60)
    with at(T(0, -.12, 1.30) @ Rx(pi / 2 + .06)):          # trumpet, mouth to the window
        lathe("brass", [(.05, -.12), (.05, .12), (.055, .35), (.075, .60), (.12, .80), (.20, .95), (.31, 1.03), (.40, 1.06), (.41, 1.075), (.40, 1.085)], 48, BR, crease=60)
        lathe("brass", [(.40, 1.085), (.30, 1.05), (.19, .965), (.11, .80), (.065, .60), (.04, .35), (0, .3)], 48, (.5, .3, .14), crease=60)
        cyl("brass", .10, .12, (0, 0, -.20), 28, .02, BR); ring("brass", .056, .012, .30, 24, col=BR)
    box("iron", (.06, .06, .40), (0, -.15, 1.08), IRON); box("iron", (.05, .05, .55), (0, -.62, 1.03), IRON); box("iron", (.05, .05, .78), (0, -.62, .39), IRON)
    with at(T(-.55, -.12, .02)):
        lathe("copper", [(.12, .06), (.17, .10), (.19, .18), (.19, .80), (.17, .90), (.10, .97), (.04, .99), (.04, 1.03), (0, 1.03)], 32, (.80, .36, .2)); 
        for z in (.22, .5, .78): ring("brass", .192, .01, z, 36, 6, col=BR)
        for k in range(3): a = k * tau / 3; box("iron", (.04, .04, .12), (.13 * cos(a), .13 * sin(a), .05), IRON)
        with at(T(0, .2, .62) @ Rx(-pi / 2)): cyl("brass", .06, .04, (0, 0, -.01), 28, .008, BR)
        with at(T(0, .232, .62)): quad("gauge", .10, .10)
        tube("copper", [(0, 0, 1.0), (0, 0, 1.22), (.12, -.0, 1.32), (.42, .0, 1.32), (.54, 0, 1.30)], .02, 10, (.8, .36, .2))

# ---------------------------------------------------------------- copper bath
with at(face(-3.55, -1.0) @ T(0, .02)):
    n, m = 22, 56
    def shell(k, grow):
        P = []
        for q in np.linspace(0, 1, n):
            a_, b_ = (.50 + .36 * q ** .6 + grow), (.21 + .17 * q ** .55 + grow)
            row = []
            for t in np.linspace(0, tau, m, endpoint=False):
                x = a_ * np.sign(cos(t)) * abs(cos(t)) ** .85; hh = .50 + .16 * max(0, x / .86) ** 2 + .05 * (x / .86) ** 2
                row.append((x, b_ * np.sign(sin(t)) * abs(sin(t)) ** .85, .14 + hh * q ** 1.25 + (0 if grow else .02 * (1 - q))))
            P.append(row)
        return P
    A, B = shell(0, .012), shell(0, 0); COP = (.86, .40, .23)
    grid("copper", A, COP, wrap_v=True, flip=True); grid("copper", B, (.8, .5, .34), wrap_v=True)
    grid("copper", [[(0, 0, .14)] * m, A[0]], COP, wrap_v=True, flip=True); grid("copper", [[(0, 0, .16)] * m, B[0]], COP, wrap_v=True)
    tube("copper", np.array(A[-1]), .018, 8, COP, closed=True)
    for x in (-.42, .42):
        for s in (-1, 1): sq("brass", (.09, .09, .1), .8, .8, (x, s * .19, .15), n=8, m=12, col=BR); ball("brass", .04, (x * 1.05, s * .22, .04), BR)
    q = .72; ww, wb = .50 + .36 * q ** .6, .21 + .17 * q ** .55
    with node("water"):
        P = [[(r_ * ww * np.sign(cos(t)) * abs(cos(t)) ** .85, r_ * wb * np.sign(sin(t)) * abs(sin(t)) ** .85, 0) for t in np.linspace(0, tau, 48)] for r_ in np.linspace(.001, .985, 14)]
        with at(T(0, 0, .49)): grid("water", P, flip=False)
    tube("copper", [(-1.02, 0, 0), (-1.02, 0, .95), (-1.0, 0, 1.03), (-.92, 0, 1.07), (-.80, 0, 1.05), (-.75, 0, .98)], .016, 10, COP); tube("brass", [(-1.02, -.12, .78), (-1.02, .12, .78)], .012, 8, BR)
    for s in (-1, 1): ball("brass", .028, (-1.02, s * .13, .78), BR)
    box("wood", (.17, .86, .02), (.10, 0, .74), MID, .006); sq("soap", (.09, .06, .035), .5, .5, (.10, -.1, .768), n=10, m=16, col=(.72, .66, .5)); 
    with at(T(.10, .16, .75)): lathe("wax", [(.024, 0), (.024, .10), (.012, .104), (0, .098)], 14, (.8, .74, .6)); ball("flame", .011, (0, 0, .125)); cyl("brass", .045, .008, (0, 0, 0), 20, .002, BR)
with at(face(-3.05, .55)):                                 # stool with towels
    cyl("wood", .19, .035, (0, 0, .44), 28, .01, MID)
    for k in range(3): a = k * tau / 3 + .4; tube("wood", [(.12 * cos(a), .12 * sin(a), .44), (.18 * cos(a), .18 * sin(a), 0)], .017, 8, DARK)
    for k in range(3): sq("cloth", (.32 - .01 * k, .23, .075), .35, .3, (.005 * k, 0, .51 + k * .068), Rz(.12 * k - .1), 12, 32, [(.72, .68, .6), (.10, .26, .27), (.72, .68, .6)][k])

# ---------------------------------------------------------------- telescope and armchair at the far windows
with at(T(-1.0, -3.75) @ Rz(.12)):
    for k in range(3): a = k * tau / 3 + pi / 2; tube("wood", [(0, 0, 1.16), (.16 * cos(a), .16 * sin(a), .75), (.40 * cos(a), .40 * sin(a), .02)], [.018, .022, .015], 8, MID); ball("brass", .022, (.40 * cos(a), .40 * sin(a), .02), BR)
    tube("brass", [(0, 0, .52), (0, 0, 1.2)], .02, 10, BR); ball("brass", .055, (0, 0, 1.22), BR); ring("brass", .17, .008, .74, 24, 6, col=BR)
    with at(T(0, 0, 1.31) @ Rx(pi / 2 + .10)):
        lathe("brass", [(0, -.62), (.03, -.62), (.034, -.60), (.034, -.55), (.024, -.54), (.024, -.38), (.036, -.37), (.036, -.05), (.05, -.04), (.052, -.02), (.052, .02), (.05, .04), (.05, .50), (.066, .52), (.07, .54), (.07, .66), (.062, .67)], 28, BR)
        lathe("leather", [(.0375, -.34), (.0375, -.08)], 28, (.12, .05, .03)); lathe("leather", [(.0515, .08), (.0515, .44)], 28, (.12, .05, .03)); lathe("dark", [(.062, .67), (.055, .6), (0, .6)], 24, (.01, .015, .02))
with at(T(1.35, -3.35) @ Rz(pi + .22)):                    # +y faces the water
    LE = (.30, .115, .055)
    sq("leather", (.62, .64, .20), .35, .3, (0, .04, .42), n=18, m=36, col=LE); box("leather", (.70, .66, .16), (0, 0, .25), LE, .03)
    def curl(P): P = P.copy(); P[..., 1] += .16 * (P[..., 0] / .38) ** 2; P[..., 1] -= .10 * (P[..., 2] / .45); return P
    sq("leather", (.80, .19, .86), .4, .3, (0, -.33, .74), None, 26, 40, LE, curl)
    for s in (-1, 1): sq("leather", (.16, .66, .44), .3, .35, (s * .385, 0, .38), n=16, m=32, col=LE); sq("leather", (.19, .70, .17), .8, .3, (s * .40, .01, .61), n=14, m=32, col=LE)
    for x in (-.3, .3):
        for q in (-.28, .28): lathe_m = T(x, q); cyl("wood", .03, .17, (x, q, 0), 12, .004, DARK, r2=.02)
    for x in np.linspace(-.24, .24, 4):
        for z in (.72, .92): rivet("brass", (x, -.225 + .16 * (x / .38) ** 2 - .1 * ((z - .74) / .45), z), .012, (0, 1, .2), BR)
with at(T(2.15, -3.15)):                                   # side table, storm lantern, whisky
    cyl("wood", .24, .03, (0, 0, .56), 36, .01, MID); lathe("wood", [(.17, 0), (.17, .03), (.05, .06), (.03, .15), (.045, .3), (.028, .45), (.05, .56)], 20, DARK)
    with at(T(-.05, .06, .59)):
        lathe("brass", [(.075, 0), (.08, .02), (.075, .05), (.04, .07), (.04, .09)], 24, BR); lathe("glow", [(.036, .09), (.055, .14), (.055, .19), (.034, .25)], 24); lathe("brass", [(.045, .25), (.05, .27), (.03, .31), (.03, .33), (0, .335)], 24, BR)
        tube("brass", [(.07, 0, .05), (.09, 0, .2), (.06, 0, .36), (0, 0, .42), (-.06, 0, .36), (-.09, 0, .2), (-.07, 0, .05)], .004, 6, BR)
    with at(T(.11, -.05, .59)): lathe("amber", [(0, .002), (.03, .002), (.032, .03), (0, .03)], 20, (.5, .2, .03)); lathe("cup", [(.034, 0), (.036, .085)], 20)

# ---------------------------------------------------------------- gramophone
with at(face(3.95, 1.35, .5, 2.6)):
    box("wood", (.62, .46, .05), (0, 0, .68), MID, .012); box("wood", (.56, .40, .50), (0, 0, .42), DARK, .012); 
    for s in (-1, 1): box("wood", (.25, .012, .42), (s * .135, .202, .42), MID, .005); ball("brass", .014, (s * .03, .218, .42), BR)
    for x in (-.24, .24):
        for q in (-.16, .16): cyl("wood", .022, .18, (x, q, 0), 12, .003, DARK)
    with at(T(0, 0, .705)):
        box("wood", (.40, .38, .13), (0, 0, .065), (.72, .46, .32), .012); box("wood", (.43, .41, .02), (0, 0, .01), MID, .008); box("wood", (.43, .41, .02), (0, 0, .13), MID, .008)
        with at(T(0, .02, .145)):
            with node("record"): lathe("vinyl", [(0, 0), (.15, 0), (.152, .003), (.15, .006), (.05, .006), (0, .006)], 48, (.012, .012, .014)); lathe("label", [(.048, .0065), (0, .007)][:2], 32, (.5, .06, .04)); cyl("brass", .004, .018, (0, 0, 0), 8, .001, BR)
        tube("brass", [(.23, .0, .07), (.30, .0, .07), (.30, .0, .0)], .008, 8, BR); ball("wood", .018, (.30, 0, -.01), MID)
        tube("brass", [(0, -.17, .14), (0, -.18, .27), (.02, -.14, .33), (.05, -.05, .30), (.07, .02, .19), (.07, .05, .163)], [.018, .016, .014, .012, .010, .012], 10, BR)
        P = []                                               # morning-glory horn
        for q in np.linspace(0, 1, 26):
            c = np.array([0, -.18 - .10 * sin(q * 2.2), .27 + .42 * q]) + np.array([0, .30 * q ** 2.6, 0]); tilt = .15 - q ** 1.6 * 1.05; r_ = .018 + .035 * q + .235 * q ** 5
            P.append([c + (r_ * (1 + .05 * q ** 6 * cos(10 * t))) * np.array([cos(t), sin(t) * cos(tilt), sin(t) * sin(tilt)]) for t in np.linspace(0, tau, 80, endpoint=False)])
        grid("enamel", P, (.30, .035, .03), wrap_v=True, flip=True); grid("brass", np.array(P) + [0, .002, .002], BR, wrap_v=True)

# ---------------------------------------------------------------- the wall behind you: hatch, shelves, slate
def wall(i): return Rz(i * pi / 6 - pi / 2) @ T(0, AP) @ Rz(pi)   # +y into the room, origin on the wall
with at(wall(3)):
    OW = .56; HZ = 1.10
    def oval(o): return [((OW + o) * np.sign(cos(t)) * abs(cos(t)) ** .7, 0, HZ + (.96 + o) * np.sign(sin(t)) * abs(sin(t)) ** .7) for t in np.linspace(0, tau, 64, endpoint=False)]
    tube("iron", np.array(oval(.05)) + [0, .03, 0], .06, 12, (.10, .12, .12), closed=True); tube("brass", np.array(oval(-.02)) + [0, .055, 0], .018, 8, BR, closed=True)
    A = np.array(oval(-.03)); C = np.array([0, 0, HZ]); grid("paint", [A * (1 - q) + C * q + [0, .05 + .07 * (1 - (1 - q) ** 2), 0] for q in np.linspace(0, .999, 10)], (.20, .035, .025), wrap_v=True)
    for p in oval(.05)[::3]: rivet("brass", np.array(p) + [0, .088, 0], .017, (0, 1, 0), BR)
    with at(T(0, .13, HZ + .42) @ Rx(-pi / 2)): ring("brass", .15, .025, 0, 36, 10, col=BR); lathe("porthole", [(.14, 0), (0, .012)], 32)
    with at(T(0, .16, HZ - .12) @ Rx(-pi / 2)):
        ring("brass", .21, .017, .06, 40, 8, col=BR); cyl("brass", .045, .11, (0, 0, -.03), 20, .01, BR)
        for k in range(5): a = k * tau / 5; tube("brass", [(0, 0, .05), (.21 * cos(a), .21 * sin(a), .06)], .011, 8, BR)
    for s in (-1, 1): box("iron", (.12, .06, .20), (.66, .05, HZ + s * .55), (.1, .12, .12), .015); 
    for z in (.48, 1.05, 1.62, 2.19):                       # boards beside the door
        for s in (-1, 1): box("paint", (.50, .015, .50), (s * .99, .004, z + .02), TEAL, .005)
    with at(T(.99, .03, 1.52)):
        box("wood", (.60, .03, .86), (0, 0, 0), DARK, .01); quad("slate", .53, .79, (0, .017, 0)); box("wood", (.50, .05, .02), (0, .03, -.42), MID, .005); tube("paper", [(-.1, .035, -.405), (-.02, .035, -.405)], .006, 6, (.9, .9, .88))
    with at(T(-.98, .03, 1.75)):
        box("wood", (.50, .025, .09), (0, 0, 0), DARK, .008)
        for x in (-.15, .15): tube("brass", [(x, .01, 0), (x, .07, -.01), (x, .09, .03)], .008, 8, BR)
        # the keeper's oilskin and hat, still wet
        P = []; Y = (.60, .36, .03)
        for q in np.linspace(0, 1, 40):
            wd = .10 + .13 * min(1, q * 5) + .10 * q; dp = .05 + .07 * min(1, q * 4) + .03 * q
            P.append([(-.15 + wd * cos(t) * (1 + .06 * sin(7 * t + 3)) + .012 * sin(q * 9 + t * 3), .10 + dp * sin(t) * (1 + .22 * sin(6 * t + 1.3 * q + 1) * q), -.02 - 1.02 * q + .012 * sin(5 * t) * q) for t in np.linspace(0, tau, 72, endpoint=False)])
        grid("oilskin", P, Y, wrap_v=True); 
        for s in (-1, 1):
            tube("oilskin", [(-.15 + s * .19, .10, -.10), (-.15 + s * .26, .12, -.30), (-.15 + s * .275, .13, -.52), (-.15 + s * .265, .16, -.68)], [.075, .072, .066, .07], 14, Y)
        with at(T(.17, .11, -.02) @ Rx(-1.15)): lathe("oilskin", [(.19, -.03), (.17, -.01), (.115, .01), (.105, .06), (.08, .10), (.04, .12), (0, .125)], 32, Y, crease=60)
    for s in (-1, 1):
        with at(T(-.98 + s * .10, .22, 0) @ Rz(.15 * s)):
            lathe("rubber", [(.055, .06), (.06, .16), (.066, .30), (.07, .34), (.072, .345), (.066, .35), (.05, .2)], 20, (.035, .04, .04)); sq("rubber", (.115, .29, .13), .7, .7, (0, .07, .06), n=12, m=24, col=(.035, .04, .04)); box("rubber", (.10, .28, .02), (0, .07, .01), (.03, .03, .03), .008)
for i, seed in ((2, 1), (4, 2)):
    with at(wall(i)):
        random.seed(seed); BW, BD, BH = 2.16, .30, 2.36
        box("wood", (BW, .02, BH), (0, .02, BH / 2 + .04), DARK)
        for x in (-BW / 2, 0, BW / 2): box("wood", (.04, BD, BH), (x, BD / 2 + .01, BH / 2 + .04), DARK, .006)
        box("wood", (BW + .10, BD + .06, .05), (0, BD / 2 + .01, BH + .06), MID, .015); box("wood", (BW + .06, BD + .03, .10), (0, BD / 2 + .01, .05), DARK, .01)
        zs = [.12, .60, 1.02, 1.42, 1.80, 2.12]
        for zi, z in enumerate(zs):
            box("wood", (BW - .04, BD - .01, .028), (0, BD / 2 + .01, z), MID, .004)
            for bay in (-1, 1):
                x = bay * BW / 4 - BW / 4 + .03; end = x + BW / 2 - .06; mx = (zs[zi + 1] - z if zi < 5 else .32) - .05
                gap = random.random() < .38
                if zi and gap: end -= .30
                while x < end - .05:
                    t = random.uniform(.018, .052); h = mx * random.uniform(.68, .97); d = random.uniform(.15, .20)
                    c = random.choice([(.22, .03, .025), (.03, .09, .10), (.05, .10, .05), (.24, .13, .05), (.05, .05, .09), (.45, .37, .24), (.13, .05, .03), (.30, .18, .06)]); f = random.uniform(.7, 1.2); lean = 0
                    if random.random() < .05: x += .05; lean = -.16
                    with at(T(x + t / 2, BD - d / 2 - .03, z + .014 + h / 2) @ Ry(lean)):
                        box("book", (t, d, h), (0, 0, 0), np.array(c) * f, .004)
                        if random.random() < .6:
                            for q in (.32, .22, -.34): box("gilt", (t + .0015, .004, .006), (0, d / 2 - .0005, q * h), (.75, .5, .2), .001)
                    x += t + .0015
                if zi and gap:
                    with at(T(end + .15, .17, z + .014)):
                        k = random.randrange(4)
                        if k == 0: lathe("glassy", [(.06, 0), (.065, .02), (.065, min(.2, mx - .08)), (.045, min(.23, mx - .05))], 24); cyl("wood", .046, .03, (0, 0, min(.22, mx - .06)), 18, .005, MID); ball("jellyglow", .03, (0, 0, .13), n=8)
                        elif k == 1: lathe("brass", [(.06, 0), (.065, .015), (.02, .04), (.015, .10)], 20, BR); sq("globe", (.17, .17, .17), 1, 1, (0, 0, .18), n=16, m=24, col=(.35, .30, .2)); ring("brass", .092, .004, .18, 32, 6, col=BR)
                        elif k == 2: lathe("enamel", [(.05, 0), (.075, .05), (.07, .12), (.03, .17), (.035, .21)], 24, (.06, .16, .19))
                        else:                               # shell
                            P = []
                            for q in np.linspace(0, 1, 60):
                                th = q * 13; rr = .075 * q ** 1.3 + .004; c = np.array([rr * cos(th), rr * sin(th) * .9, .15 - .10 * q]); P.append([c + rr * .62 * np.array([cos(t) * cos(th), cos(t) * sin(th), sin(t)]) for t in np.linspace(0, tau, 14, endpoint=False)])
                            grid("shell", P, (.72, .55, .42), wrap_v=True, flip=True)
        tube("brass", [(0, .30, 2.45), (0, .42, 2.62), (0, .60, 2.70), (0, .70, 2.66)], .012, 8, BR)
        with at(T(0, .70, 2.62)): lathe("brass", [(.09, -.05), (.07, .0), (.03, .04), (0, .045)], 24, BR); lathe("brass", [(0, .03), (.06, -.005), (.085, -.05)], 24, BR); ball("glow", .028, (0, 0, -.03))
random.seed(9)
for s in (-1, 1):                                          # copper pipes climbing beside the hatch
    a = pi / 2 + s * pi / 12; x, yy = 4.95 * cos(a), 4.95 * sin(a)
    for k in (0, 1): tube("copper", [(x + s * -.11 * (k + .4) , yy - .03, 0), (x + s * -.11 * (k + .4), yy - .03, 2.6)], .02, 10, (.72, .33, .19), caps=True)

# ---------------------------------------------------------------- write out
from mathutils import Matrix
for name, nd in nodes.items():
    by = {}
    for p in nd["parts"]: by.setdefault(p[0], []).append(p)
    inv = np.linalg.inv(nd["m"])
    for mat, ps in by.items():
        off = 0; V, N, F, U, C = [], [], [], [], []
        for _, v, n_, f, u, c in ps: V.append(v); N.append(n_); U.append(u); C.append(c); F += [[i + off for i in q] for q in f]; off += len(v)
        V = np.vstack(V) @ inv[:3, :3].T + inv[:3, 3]; N = np.vstack(N) @ nd["m"][:3, :3]; U = np.vstack(U); C = np.vstack(C)
        me = bpy.data.meshes.new(f"{name}__{mat}"); me.from_pydata(V.tolist(), [], F)
        li = np.empty(len(me.loops), int); me.loops.foreach_get("vertex_index", li)
        uv = me.uv_layers.new(name="UVMap"); uv.data.foreach_set("uv", U[li].astype(np.float32).ravel())
        ca = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT"); ca.data.foreach_set("color", np.c_[C, np.ones(len(C))].astype(np.float32).ravel())
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool)); me.normals_split_custom_set_from_vertices((N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)).tolist())
        m = bpy.data.materials.get(mat) or bpy.data.materials.new(mat); me.materials.append(m)
        o = bpy.data.objects.new(me.name, me); o.matrix_world = Matrix(nd["m"].tolist()); bpy.context.scene.collection.objects.link(o)
for o in list(bpy.data.objects):
    if "__" not in o.name: bpy.data.objects.remove(o)
print("tris", sum(len(p.vertices) - 2 for o in bpy.data.objects for p in o.data.polygons), "objects", len(bpy.data.objects))
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/room.blend")
