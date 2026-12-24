"""The nook: the sleeping mouse in its walnut cradle, the reading corner, the coat stand and the things on the south wall.

Soft shapes are sculpted as signed distance fields (sdf_*), meshed with OpenVDB and remeshed to even triangles.
Cloth is draped over those same fields by a small position-based solver (drape).
Cradle parts are modelled in "cradle space": x = along the shell (head at -x), -y = the open side the mouse faces, z = up,
origin = the pivot on the floor. `cradle_to_world` puts them in the room.
"""
import sys
import numpy as np
import openvdb
from kit import *
from kit import tube as kit_tube

sys.path.insert(0, os.path.join(ROOT, "tools", "textures"))
import make_nook as T

PIVOT = Vector((1.95, -1.2, 0))
TURN = math.radians(-55)
AXIS = (math.cos(TURN), math.sin(TURN), 0.0)  # the long axis of the cradle in the world

# Rectangles in nook_print.png: x, y, w, h in pixels from the top left.
PRINT = {
    "cover": (0, 0, 720, 440), "pages": (4, 444, 712, 112), "cap": (720, 0, 560, 560), "parasol": (1280, 0, 768, 768),
    "note": (0, 560, 600, 400), "reel": (720, 560, 400, 400), "box1": (0, 960, 848, 560), "striker": (0, 1520, 848, 240),
    "box2": (848, 960, 736, 480), "box3": (848, 1440, 736, 480), "jigsaw": (1584, 768, 464, 464), "tag": (1584, 1232, 464, 240),
    "drawer": (1584, 1472, 464, 240), "grey": (1600, 1730, 200, 300), "card": (1830, 1730, 200, 300), "red": (860, 1930, 700, 110),
    "green": (0, 1521, 848, 26), "red2": (850, 962, 730, 18), "tan": (852, 1450, 700, 1),
}

# ---------------------------------------------------------------- materials


def m_set():
    return mat("nook_set", tex="nook_set_c", rough_tex="nook_set_r", normal_tex="nook_set_n")


def m_print():
    return label("nook_print", rough=0.62)


def tube(*args, **kw):
    """Like the kit's tube, but thin wires and yarns with few sides still look round."""
    return shade(kit_tube(*args, **kw), 80)


# ---------------------------------------------------------------- UVs into the atlases


def cell(name, s, t):
    x, y, w, h = T.CELLS[name]
    p = T.PAD
    return ((x + p + s * (w - 2 * p)) / T.SIZE, 1 - (y + h - p - t * (h - 2 * p)) / T.SIZE)


def printed(name, s, t):
    x, y, w, h = PRINT[name]
    return ((x + s * w) / 2048, 1 - (y + h - t * h) / 2048)


def swatch(name):
    x, y = T.swatch_px(name)
    return ((x + 32) / T.SIZE, 1 - (y + 32) / T.SIZE)


def uv_layer(o):
    return o.data.uv_layers.get("UVMap") or o.data.uv_layers.new(name="UVMap")


def paint(o, name):
    """One plain colour from the atlas."""
    lay, uv = uv_layer(o), swatch(name)
    for d in lay.data:
        d.uv = uv
    return o


def refit(o, fn):
    """Sends every existing UV through fn(u, v)."""
    for d in uv_layer(o).data:
        d.uv = fn(*d.uv)
    return o


def tile_into(o, name, scale=(1, 1), offset=(0, 0)):
    """Folds repeating UVs into one atlas cell. Every face must be smaller than a repeat and is kept in one piece."""
    lay = uv_layer(o)
    x, y, w, h = T.CELLS[name]
    for p in o.data.polygons:
        q = [(lay.data[i].uv[0] * scale[0] + offset[0], lay.data[i].uv[1] * scale[1] + offset[1]) for i in p.loop_indices]
        fu, fv = (math.floor(sum(c[k] for c in q) / len(q)) for k in (0, 1))
        for i, (a, b) in zip(p.loop_indices, q):
            lay.data[i].uv = cell(name, min(max(a - fu, -0.012), 1.012), min(max(b - fv, -0.012), 1.012))
    return o


def planar(o, fn, pick=None):
    """UV from the vertex position (object space): fn(co, normal) -> uv."""
    lay, me = uv_layer(o), o.data
    for p in me.polygons:
        if pick and not pick(p):
            continue
        for i in p.loop_indices:
            lay.data[i].uv = fn(me.vertices[me.loops[i].vertex_index].co, p.normal)
    return o


def solid_wood(o, scale=1.0, su=1.0, sv=1.0):
    """UVs as if the piece were cut from one block with upright grain: no seams on turned and carved shapes."""
    return planar(o, lambda c, n: (c.z / scale / su, (0.8 * c.x + 0.6 * c.y) / scale / sv) if abs(n.z) < 0.8 else ((0.8 * c.y - 0.6 * c.x) / scale / su, (0.8 * c.x + 0.6 * c.y) / scale / sv))


def move(o, m):
    o.data.transform(m @ o.matrix_basis)
    o.matrix_basis = Matrix()
    return o


def at(x=0, y=0, z=0, rz=0, rx=0, ry=0, s=1):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X") @ Matrix.Scale(s, 4)


def cradle_to_world(*objs):
    for o in objs:
        move(o, at(*PIVOT, rz=TURN))
    return list(objs)


# ---------------------------------------------------------------- signed distance fields (numpy, points are (..., 3))


def V(*a):
    return np.array(a, dtype=np.float64)


def unit(a):
    a = np.asarray(a, dtype=np.float64)
    return a / np.linalg.norm(a, axis=-1, keepdims=True)


def ell(p, c, r, axes=None):
    q = p - V(*c)
    if axes is not None:
        q = q @ np.asarray(axes).T
    r = V(*r) if np.ndim(r) else V(r, r, r)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1)
    return np.where(k1 < 1e-9, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-9))


def cone(p, a, b, ra, rb):
    a, b = V(*a), V(*b)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def chain(p, pts, k):
    """Smooth tube through (x, y, z, r) points."""
    d = None
    for a, b in zip(pts, pts[1:]):
        e = cone(p, a[:3], b[:3], a[3], b[3])
        d = e if d is None else smin(d, e, k)
    return d


_TET = np.array([(1, -1, -1), (-1, -1, 1), (-1, 1, -1), (1, 1, 1)], float)


def gradient(f, p, e=2e-3):
    p = np.asarray(p, float)
    d = f((p[None] + _TET[:, None] * e).reshape(-1, 3)).reshape(4, len(p))
    g = (d[:, :, None] * _TET[:, None]).sum(0)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)


def spline(pts, n):
    """Catmull-Rom through points of any dimension, n points out."""
    P = np.asarray(pts, float)
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    t = np.linspace(0, len(P) - 3 - 1e-9, n)
    i = t.astype(int)
    f = (t - i)[:, None]
    a, b, c, d = P[i], P[i + 1], P[i + 2], P[i + 3]
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)


def sculpt(name, f, lo, hi, size, *mats, cut=None, rounds=7, start=None, smooth=180):
    """Meshes the zero surface of f with even triangles. size: edge length, or function of points. cut(points) -> True where a face may go."""
    size_fn = size if callable(size) else (lambda p: np.full(len(p), size))
    lo, hi = V(*lo), V(*hi)
    step = start or 0.6 * (size if not callable(size) else size_fn(((lo + hi) / 2)[None])[0])
    n = np.ceil((hi - lo) / step).astype(int) + 1
    n = (np.ceil(n / 4) * 4).astype(int)
    axes = [lo[k] + np.arange(n[k]) * step for k in range(3)]
    grid = np.stack(np.meshgrid(*axes, indexing="ij"), -1)
    rough = f((grid[::4, ::4, ::4] + 1.5 * step).reshape(-1, 3)).reshape(n // 4)  # skip blocks that are far from the surface
    d = rough.repeat(4, 0).repeat(4, 1).repeat(4, 2)
    close = np.abs(d) < 6.5 * step
    d[close] = np.concatenate([f(s) for s in np.array_split(grid[close], max(1, int(close.sum()) // 60000))])
    g = openvdb.FloatGrid(3 * step)
    g.copyFromArray(np.clip(d, -3 * step, 3 * step).astype(np.float32))
    pts, quads = g.convertToQuads(isovalue=0.0)
    pts = pts.astype(float) * step + lo
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    for q in quads:
        q = list(dict.fromkeys(int(i) for i in q))
        if len(q) > 2:
            try:
                bm.faces.new([vs[i] for i in q])
            except ValueError:
                pass
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if cut:
        doomed = [fc for fc, c in zip(bm.faces, cut(np.array([fc.calc_center_median()[:] for fc in bm.faces]))) if c]
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    remesh(bm, f, size_fn, rounds)
    faces = [fc for i, fc in enumerate(bm.faces) if i % 17 == 0]
    g = gradient(f, np.array([fc.calc_center_median()[:] for fc in faces]))
    if sum(V(*fc.normal) @ n for fc, n in zip(faces, g)) < 0:  # open meshes may come out inside out
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    o = from_bm(name, bm, *mats, smooth=None)
    if smooth:
        shade(o, smooth)
    return o


def remesh(bm, f, size_fn, rounds):
    """Isotropic remeshing (split, collapse, flip, relax) that keeps vertices on f = 0."""
    for r in range(rounds):
        want = {}

        def lengths():
            bm.verts.index_update()
            P = np.array([v.co[:] for v in bm.verts])
            s = size_fn(P)
            return P, s

        P, s = lengths()
        long = [e for e in bm.edges if (e.calc_length() > 1.36 * (s[e.verts[0].index] + s[e.verts[1].index]) / 2)]
        if long:
            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
            bmesh.ops.triangulate(bm, faces=[fc for fc in bm.faces if len(fc.verts) > 3])
        for _ in range(5):  # collapse short edges, a scattered set at a time
            P, s = lengths()
            used, pick = set(), []
            ratio = sorted((e.calc_length() * 2 / (s[e.verts[0].index] + s[e.verts[1].index]), i) for i, e in enumerate(bm.edges))
            bm.edges.ensure_lookup_table()
            for L, i in ratio:
                if L > 0.76:
                    break
                e = bm.edges[i]
                a, b = e.verts
                if a in used or b in used or a.is_boundary or b.is_boundary:
                    continue
                na = {x.other_vert(a) for x in a.link_edges}
                nb = {x.other_vert(b) for x in b.link_edges}
                if len(na & nb) == 2 and len(na | nb) < 13:
                    pick.append(e)
                    used |= na | nb | {a, b}
            if not pick:
                break
            bmesh.ops.collapse(bm, edges=pick)
            if len(pick) < 0.004 * len(bm.edges):
                break
        bm.verts.ensure_lookup_table()
        flips = []
        done = set()
        for e in bm.edges:
            if len(e.link_faces) != 2 or any(fc in done for fc in e.link_faces):
                continue
            a, b = e.verts
            c, d = ([v for v in fc.verts if v not in e.verts][0] for fc in e.link_faces)
            goal = lambda v: 4 if v.is_boundary else 6
            now = sum((len(v.link_edges) - goal(v)) ** 2 for v in (a, b, c, d))
            then = sum((len(v.link_edges) + k - goal(v)) ** 2 for v, k in ((a, -1), (b, -1), (c, 1), (d, 1)))
            if then < now and e.link_faces[0].normal.dot(e.link_faces[1].normal) > 0.75 and not bm.edges.get((c, d)):
                flips.append(e)
                done.update(e.link_faces)
        if flips:
            bmesh.ops.rotate_edges(bm, edges=flips)
        bmesh.ops.triangulate(bm, faces=[fc for fc in bm.faces if len(fc.verts) > 3])
        for _ in range(2):
            bm.verts.index_update()
            P = np.array([v.co[:] for v in bm.verts])
            E = np.array([(e.verts[0].index, e.verts[1].index) for e in bm.edges])
            fixed = np.array([v.is_boundary for v in bm.verts])
            acc, cnt = np.zeros_like(P), np.zeros(len(P))
            np.add.at(acc, E[:, 0], P[E[:, 1]])
            np.add.at(acc, E[:, 1], P[E[:, 0]])
            np.add.at(cnt, E.ravel(), 1)
            Q = acc / np.maximum(cnt, 1)[:, None]
            g = gradient(f, P)
            move_by = (Q - P) * 0.6
            move_by -= (move_by * g).sum(-1, keepdims=True) * g
            move_by[fixed] = 0
            P = P + move_by
            for _ in range(2):
                P = P - np.clip(f(P), -0.02, 0.02)[:, None] * gradient(f, P)
            for v, p in zip(bm.verts, P):
                v.co = p
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.normal_update()


# ---------------------------------------------------------------- cloth


def drape(nx, ny, start, solid, gap=0.012, steps=260, stiff=0.35, gravity=0.0011, friction=0.75, pins=(), after=None):
    """Drops a (nx + 1) x (ny + 1) cloth on `solid` (a distance field). start(u, v) -> position. Returns positions [j][i]."""
    P = np.array([[start(i / nx, j / ny) for i in range(nx + 1)] for j in range(ny + 1)], float)
    rest = P.copy()
    prev = P.copy()
    sets = []

    def link(dj, di, k):
        for pj in range(2 if dj else 1):
            for pi in range(2 if di else 1):
                J, I = np.meshgrid(np.arange(ny + 1 - dj), np.arange(nx + 1 - abs(di)), indexing="ij")
                I = I + (-di if di < 0 else 0)
                sel = ((J // max(dj, 1)) % 2 == pj if dj else True) & ((I // max(abs(di), 1)) % 2 == pi if di else True)
                sel = np.broadcast_to(sel, J.shape)
                a, b = (J[sel], I[sel]), (J[sel] + dj, I[sel] + di)
                sets.append((a, b, np.linalg.norm(rest[a] - rest[b], axis=-1), k))

    for dj, di, k in ((0, 1, 1), (1, 0, 1), (1, 1, 0.6), (1, -1, 0.6), (0, 2, stiff), (2, 0, stiff)):
        link(dj, di, k)
    held = np.zeros(P.shape[:2], bool)
    for j, i in pins:
        held[j, i] = True
    for step in range(steps):
        vel = (P - prev) * 0.965
        prev = P.copy()
        P = P + vel
        P[..., 2] -= gravity
        for _ in range(9):
            for a, b, L, k in sets:
                d = P[b] - P[a]
                n = np.linalg.norm(d, axis=-1, keepdims=True)
                c = d * (1 - L[:, None] / np.maximum(n, 1e-9)) * 0.5 * k
                P[a] += c
                P[b] -= c
            P[held] = rest[held]
        flat = P.reshape(-1, 3)
        d = solid(flat) - gap
        hit = d < 0
        if hit.any():
            g = gradient(solid, flat[hit], 4e-3)
            q = flat[hit] - g * d[hit][:, None]
            old = prev.reshape(-1, 3)[hit]
            slide = q - old
            slide -= (slide * g).sum(-1, keepdims=True) * g
            flat[hit] = q - slide * friction
        P = flat.reshape(P.shape)
        P[held] = rest[held]
    return P


def grid_normals(P):
    a = np.gradient(P, axis=1)
    b = np.gradient(P, axis=0)
    return unit(np.cross(a, b))


def cloth_mesh(name, P, thick, m, uv, tuck=0.035):
    """Turns a draped grid into cloth with a visible edge: top side, rounded rim, and a strip of underside."""
    ny, nx = P.shape[0] - 1, P.shape[1] - 1
    N = grid_normals(P)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    top = [[bm.verts.new(P[j, i]) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((top[j][i], top[j][i + 1], top[j + 1][i + 1], top[j + 1][i]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                l[lay].uv = uv(a / nx, b / ny)
    ring = [(j, 0) for j in range(ny, 0, -1)] + [(0, i) for i in range(nx)] + [(j, nx) for j in range(ny)] + [(ny, i) for i in range(nx, 0, -1)]
    rows = [[top[j][i] for j, i in ring]]
    inward = []
    for j, i in ring:
        d = P[min(max(j, 1), ny - 1), min(max(i, 1), nx - 1)] - P[j, i]
        inward.append(unit(d) if np.linalg.norm(d) > 1e-9 else V(0, 0, 0))
    for out, down in ((thick * 0.42, 0.28), (thick * 0.42, 0.72), (0.0, 1.0), (-tuck, 1.0)):
        rows.append([bm.verts.new(P[j, i] - N[j, i] * thick * down - w * out) for (j, i), w in zip(ring, inward)])
    k = len(ring)
    for a, b in zip(rows, rows[1:]):
        for q in range(k):
            r = (q + 1) % k
            f = bm.faces.new((a[q], b[q], b[r], a[r]))
            for l, c in zip(f.loops, (q, q, r, r)):
                j, i = ring[c]
                l[lay].uv = uv(i / nx, j / ny)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return from_bm(name, bm, m, smooth=180)


def surface_at(P, s, t):
    """Bilinear lookup in a draped grid, s and t in 0..1."""
    ny, nx = P.shape[0] - 1, P.shape[1] - 1
    x, y = min(max(s, 0), 1) * nx, min(max(t, 0), 1) * ny
    i, j = min(int(x), nx - 1), min(int(y), ny - 1)
    fx, fy = x - i, y - j
    return (P[j, i] * (1 - fx) + P[j, i + 1] * fx) * (1 - fy) + (P[j + 1, i] * (1 - fx) + P[j + 1, i + 1] * fx) * fy


def blanket_stitch(P, m, step, depth, r, lift, seg=5):
    """A yarn along the edge of a draped cloth and a spoke into the cloth at every stitch."""
    ny, nx = P.shape[0] - 1, P.shape[1] - 1
    N = grid_normals(P)
    W = np.linalg.norm(np.diff(P, axis=1), axis=-1).sum(1).mean()
    H = np.linalg.norm(np.diff(P, axis=0), axis=-1).sum(0).mean()
    ds, dt = depth / W, depth / H
    edge, parts = [], []
    for side in range(4):
        L = W if side % 2 == 0 else H
        n = max(3, round(L / step))
        for k in range(n):
            for part in (0.0, 0.5):
                a = (k + part) / n
                s0, t0 = [(a, 0), (1, a), (1 - a, 1), (0, 1 - a)][side]
                si, ti = [(a, dt), (1 - ds, a), (1 - a, 1 - dt), (ds, 1 - a)][side]
                e, i = surface_at(P, s0, t0), surface_at(P, si, ti)
                out = unit(e - i)
                up = surface_at(N, s0, t0)
                edge.append(e + out * r * (1.0 if part else 0.5) - up * (0.004 if part else 0.0))
                if part == 0 and 0 < k < n:
                    wob = random.uniform(0.85, 1.12)
                    ui = surface_at(N, si, ti)
                    tip = e + (i - e) * wob
                    parts.append(tube("spoke", [e + out * r * 0.6 - up * 0.004, e + (tip - e) * 0.18 + up * (lift + r * 0.5), e + (tip - e) * 0.76 + ui * (lift + r * 0.5), tip - ui * r * 1.8], r, m, seg=seg, caps=False))
    parts.append(tube("edge", edge, r, m, seg=seg, closed=True))
    return parts


# ---------------------------------------------------------------- the mouse (cradle space)

RIM = 0.505  # height of the shell's edge

HEAD = V(-0.200, -0.050, 0.668)
_f = unit(V(-0.03, -0.90, 0.36))
_u0 = unit(V(0, 0, 1) - _f * _f[2])
_roll = math.radians(44)
_u = math.cos(_roll) * _u0 + math.sin(_roll) * unit(np.cross(_u0, _f)) * (1 if np.cross(_u0, _f)[0] < 0 else -1)
_r = np.cross(_f, _u)
HF = np.stack([_r, _f, _u])  # rows: head right (x), forward (y), crown (z)
LOW = -1.0 if _r[2] > 0 else 1.0  # the sign of head x on the pillow side


def to_head(p):
    return (p - HEAD) @ HF.T


def from_head(*q):
    return HEAD + V(*q) @ HF


EYE = (0.092, 0.020)  # x and z in head space
TAIL = [(0.30, 0.00, 0.555, 0.040), (0.385, -0.075, 0.560, 0.030), (0.425, -0.185, 0.575, 0.0245), (0.405, -0.300, 0.566, 0.0215), (0.372, -0.372, 0.500, 0.0195),
        (0.330, -0.395, 0.405, 0.0175), (0.262, -0.392, 0.325, 0.0155), (0.170, -0.402, 0.300, 0.0135), (0.095, -0.425, 0.335, 0.0110), (0.062, -0.440, 0.385, 0.0085)]


def head_sdf(q):
    m = q * V(1, 1, 1)
    m = np.stack([np.abs(q[..., 0]), q[..., 1], q[..., 2]], -1)
    d = ell(m, (0, -0.012, 0.022), (0.170, 0.168, 0.150))
    d = smin(d, ell(m, (0.074, 0.066, -0.046), (0.090, 0.088, 0.076)), 0.05)
    d = smin(d, ell(m, (0, 0.128, -0.036), (0.066, 0.094, 0.055)), 0.060)
    d = smin(d, ell(m, (0.024, 0.194, -0.046), (0.034, 0.034, 0.030)), 0.022)
    d = smin(d, ell(m, (0, 0.166, -0.080), (0.030, 0.036, 0.024)), 0.022)
    d = smin(d, ell(m, (0, 0.205, -0.020), (0.022, 0.030, 0.020)), 0.022)
    d = smin(d, ell(m, (EYE[0], 0.108, EYE[1] + 0.002), (0.040, 0.034, 0.034)), 0.030)
    return d


def ear_frame(side):
    low = side == LOW
    n = unit(V(side * (0.62 if low else 0.42), 0.80, 0.18 if low else 0.10))
    up = unit(V(side * (0.80 if low else 0.62), 0, 0.45 if low else 0.78))
    up = unit(up - n * (up @ n))
    c = V(side * (0.196 if low else 0.182), -0.052, 0.112 if low else 0.150)
    return c, n, up, np.cross(up, n)


def ear_sdf(q, side):
    c, n, up, w = ear_frame(side)
    e = q - c
    a, b, h = e @ w, e @ up, e @ n
    R = 0.120
    rad = np.sqrt((a / 1.0) ** 2 + (b / 1.05) ** 2)
    bowl = 0.052 * (np.clip(rad / R, 0, 1.3) ** 2) - 0.038  # hollow towards n
    crease = -0.018 * np.exp(-(a / 0.030) ** 2) * np.clip(0.2 - b / R, 0, 1.2)
    rolled = 0.0045 * np.exp(-((rad - R + 0.010) / 0.012) ** 2)
    slab = np.abs(h - bowl - crease) * 0.93 - (0.0115 - 0.003 * np.clip(rad / R, 0, 1) + rolled)
    return smax(slab, rad - R, 0.010)


def paw(q, c, reach, up, s=1.0):
    """A little hand: palm at c, four fingers curling along `reach`, their backs towards `up`."""
    c, reach = V(*c), unit(V(*reach))
    up = unit(V(*up) - reach * (V(*up) @ reach))
    w = np.cross(reach, up)
    d = ell(q, c, (0.030 * s, 0.028 * s, 0.019 * s), np.stack([w, reach, up]))
    for k, spread in enumerate((-1.5, -0.5, 0.5, 1.5)):
        ln = (0.036, 0.045, 0.044, 0.033)[k] * s
        a = c + w * spread * 0.0165 * s + reach * 0.012 * s
        b = a + w * spread * 0.0050 * s + reach * ln * 0.70 + up * 0.006 * s
        e = b + w * spread * 0.0010 * s + reach * ln * 0.42 - up * 0.014 * s
        d = smin(d, np.minimum(cone(q, a, b, 0.0098 * s, 0.0106 * s), cone(q, b, e, 0.0106 * s, 0.0092 * s)), 0.0045 * s)
    return d


PAWS = [dict(c=(-LOW * 0.020, 0.196, -0.150), reach=(LOW * 0.10, 0.30, 0.90), up=(-LOW * 0.15, 0.95, -0.2)),
        dict(c=(LOW * 0.062, 0.176, -0.140), reach=(LOW * 0.18, 0.30, 0.90), up=(LOW * 0.10, 0.95, -0.2))]


def body_sdf(p):
    d = chain(p, [(-0.11, 0.030, 0.600, 0.120), (0.00, 0.085, 0.600, 0.148), (0.12, 0.105, 0.605, 0.176), (0.235, 0.040, 0.600, 0.172)], 0.10)
    d = smin(d, ell(p, (0.08, -0.03, 0.560), (0.18, 0.15, 0.13)), 0.08)
    d = smin(d, ell(p, (0.215, -0.085, 0.640), (0.135, 0.110, 0.095)), 0.05)
    return d


def arms_sdf(p, q):
    d = None
    for k, a in enumerate(PAWS):
        wrist = from_head(*(V(*a["c"]) - unit(V(*a["reach"])) * 0.030))
        elbow = V(0.005, -0.130, 0.575) if k == 0 else V(-0.030, -0.150, 0.505)
        e = chain(p, [(-0.02, 0.0, 0.58, 0.07), (*elbow, 0.040), (*wrist, 0.0215)], 0.03)
        d = e if d is None else np.minimum(d, e)
    return d


def foot_sdf(p):
    d = chain(p, [(0.17, -0.200, 0.560, 0.036), (0.075, -0.238, 0.545, 0.030), (0.025, -0.242, 0.548, 0.028)], 0.03)
    for k in range(4):
        z = 0.572 - k * 0.0165
        d = smin(d, cone(p, (0.02, -0.243, z), (-0.012 - 0.006 * (k in (1, 2)), -0.246, z + 0.002), 0.0105, 0.0095), 0.008)
    return d


def tail_sdf(p):
    pts = spline(TAIL, 28)
    d = np.full(p.shape[:-1], 9.0)
    for a, b in zip(pts, pts[1:]):
        d = np.minimum(d, cone(p, a[:3], b[:3], a[3], b[3]))
    return d


def mouse_parts(p):
    q = to_head(p)
    return dict(head=head_sdf(q), ear1=ear_sdf(q, 1.0), ear0=ear_sdf(q, -1.0), body=body_sdf(p), arms=arms_sdf(p, q),
                paws=np.minimum(*(paw(q, **a) for a in PAWS)), foot=foot_sdf(p), tail=tail_sdf(p))


def mouse_sdf(p, k=None):
    k = k or mouse_parts(p)
    skull = smin(smin(k["head"], k["ear1"], 0.035), k["ear0"], 0.035)
    d = smin(skull, k["body"], 0.055)
    d = smin(d, k["arms"], 0.028)
    d = smin(d, k["paws"], 0.010)
    d = smin(d, k["foot"], 0.018)
    return smin(d, k["tail"], 0.030)


def mouse_size(p):
    """Wanted edge length: even on the fur, finer on hands, feet, ears and the tail."""
    k = mouse_parts(p)
    fine = lambda d, a, b: np.clip((d - a) / (b - a), 0, 1)
    s = np.full(len(p), 0.0195)
    ears = np.minimum(k["ear0"], k["ear1"])
    s = np.minimum(s, 0.0165 + 0.006 * fine(ears, 0.004, 0.05))
    s = np.minimum(s, 0.0150 + 0.0045 * fine(k["tail"], 0.004, 0.05))
    s = np.minimum(s, 0.0090 + 0.0105 * fine(np.minimum(k["paws"], k["foot"] + 0.006), 0.001, 0.020))
    q = to_head(p)
    muzzle = np.linalg.norm(q - V(0, 0.20, -0.04), axis=-1)
    s = np.minimum(s, 0.0140 + 0.0055 * fine(muzzle, 0.04, 0.12))
    unseen = np.minimum(fine(blanket_edge(p), 0.03, 0.08), fine(BLANKET_X + BLANKET_W / 2 - p[..., 0], 0.05, 0.10)) * (k["body"] < 0.004) * (p[..., 2] > 0.5)
    unseen = np.maximum(unseen, fine(-p[..., 2], -0.475, -0.445) * (k["body"] < 0.004))
    return np.where(k["foot"] < 0.02, s, s * (1 + 0.9 * unseen))


def blanket_edge(p):
    """> 0 where the blanket covers the mouse."""
    return p[..., 0] - (BLANKET_X - BLANKET_W / 2) - 0.09 * (p[..., 1])


BLANKET_X, BLANKET_W = 0.165, 0.36


def mouse_fur(p, n):
    """Fur colour (linear) and length for every vertex."""
    k = mouse_parts(p)
    q = to_head(p)
    nq = n @ HF.T
    lin = lambda h: np.array(rgb(h)[:3])
    st = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
    mix = lambda c, h, w: c * (1 - w[..., None]) + (lin(h) if isinstance(h, str) else h) * w[..., None]
    near = lambda name, r0, r1: 1 - st(k[name], r0, r1)
    blot = np.array([mnoise.noise(Vector(v) * 9) for v in p])
    fine = np.array([mnoise.noise(Vector(v) * 34) for v in p])
    c = np.tile(lin("#8f7357"), (len(p), 1))
    c = mix(c, "#6d543f", st(n[..., 2] * 0.5 + n[..., 1] * 0.8, 0.25, 1.0) * 0.75)  # darker along the back
    c = mix(c, "#a5825e", np.clip(blot, 0, 1) * 0.5)
    L = np.full(len(p), 1.0)
    on_head = near("head", 0.004, 0.05) * (k["head"] < k["body"] + 0.02)
    belly = st(-n[..., 1] * 0.9 - n[..., 2] * 0.35, 0.35, 0.85) * (1 - on_head)
    c = mix(c, "#efe2ca", belly * 0.95)
    # the face: dark cap, cream cheeks, muzzle and chin
    front = st(q[..., 1], 0.015, 0.135)
    lowface = 1 - st(q[..., 2] + 0.42 * np.abs(q[..., 0]) - 0.16 * q[..., 1], -0.055, 0.020)
    c = mix(c, "#7d624a", on_head * st(q[..., 2], 0.02, 0.13) * 0.65)
    c = mix(c, "#f1e6d1", on_head * np.clip(lowface * front * 1.2, 0, 1))
    c = mix(c, "#f4ead8", on_head * st(q[..., 1], 0.135, 0.185))
    L = L * (1 - on_head * (0.30 + 0.25 * front))
    muzzle = on_head * st(q[..., 1], 0.10, 0.215)
    L = L * (1 - 0.74 * muzzle)
    nose = 1 - st(np.linalg.norm(q - V(0, 0.232, -0.020), axis=-1), 0.020, 0.036)
    c = mix(c, "#dc9a90", nose)
    L = L * (1 - nose)
    # eyelids
    side = np.abs(q[..., 0])
    eye = np.sqrt(((side - EYE[0]) / 0.045) ** 2 + ((q[..., 2] - EYE[1] + 0.011) / 0.023) ** 2)
    lid = (1 - st(eye, 0.45, 1.20)) * on_head * (q[..., 1] > 0)
    c = mix(c, "#a88468", lid * 0.70)
    L = L * (1 - lid)
    blush = np.exp(-(((side - 0.112) / 0.036) ** 2 + ((q[..., 2] + 0.050) / 0.030) ** 2)) * on_head * (q[..., 1] > 0)
    c = mix(c, "#e2a08c", blush * 0.55)
    L = L * (1 - 0.55 * (1 - st(eye, 0.9, 1.7)) * on_head * (q[..., 1] > 0))
    # ears: pink and bare inside, short velvet outside
    for s_, name in ((1.0, "ear1"), (-1.0, "ear0")):
        ce, ne, up, w = ear_frame(s_)
        e = q - ce
        on = near(name, 0.002, 0.012) * st(k["head"], 0.004, 0.030)
        rad = np.sqrt((e @ w) ** 2 + ((e @ up) / 1.05) ** 2) / 0.120
        inside = st(nq @ ne, 0.10, 0.45) * on
        deep = st(rad + 0.55 * np.clip((e @ up) / 0.12, -1, 1), -0.45, 0.95)[..., None]
        pink = lin("#b8705f") * (1 - deep) + lin("#efb9a9") * deep
        c = mix(c, "#7d6450", on * 0.8)
        L = L * (1 - on * 0.72)
        c = mix(c, pink, inside * (1 - 0.55 * st(rad, 0.84, 1.0)))
        L = L * (1 - inside * (1 - 0.5 * st(rad, 0.88, 1.0)))
    # hands, feet, tail
    skin = np.maximum(near("paws", 0.001, 0.011), near("foot", 0.001, 0.012))
    c = mix(c, "#eab3a4", skin)
    L = L * (1 - skin)
    arm = near("arms", 0.001, 0.02) * (1 - on_head)
    L = L * (1 - 0.55 * arm)
    tail = near("tail", 0.001, 0.020) * st(p[..., 0] + 0.5 * -p[..., 1], 0.36, 0.46)
    ringed = 0.93 + 0.07 * np.sin(np.linalg.norm(p - V(0.33, 0, 0.55), axis=-1) * 300)
    c = mix(c, lin("#d79d8d") * ringed[..., None], tail)
    L = L * (1 - tail)
    # nothing pokes through the hat, the blanket or the mattress
    hq = q - V(*HAT_AT)
    L = L * st(np.linalg.norm(hq - HAT_DIR * np.clip(hq @ HAT_DIR, -0.05, 0.2)[..., None], axis=-1), 0.085, 0.125)
    under = blanket_edge(p)
    covered = st(under, -0.03, 0.02) * (1 - st(p[..., 0], BLANKET_X + BLANKET_W / 2 - 0.05, BLANKET_X + BLANKET_W / 2 + 0.02))
    L = L * (1 - covered * (p[..., 2] > 0.5))
    L = L * st(p[..., 2], 0.43, 0.50)
    c = c * (1 + 0.10 * fine + 0.06 * blot)[..., None]
    fold = np.clip(1 - mouse_sdf(p + n * 0.012) / 0.012, 0, 1) ** 0.8  # painted shade between fingers, under the chin, in the ears
    c = c * (1 - 0.55 * fold[..., None] * V(0.75, 1.0, 1.0))
    return np.clip(c, 0, 1), np.clip(L, 0, 1)


HAT_DIR = unit(V(-LOW * 0.16, -0.20, 1.0))
HAT_AT = (-LOW * 0.030, -0.030, 0.148)


def build_mouse():
    fur = mat("fur", "#8a7461", rough=0.9)
    hidden = lambda c: (c[:, 2] < bed_top(c[:, 0], c[:, 1]) - 0.022) & (c[:, 1] > -0.29) & (c[:, 0] < 0.40)
    o = sculpt("D_mouse", mouse_sdf, (-0.47, -0.52, 0.27), (0.50, 0.36, 0.98), mouse_size, fur, cut=hidden, start=0.0080, rounds=6)
    me = o.data
    P = np.array([v.co[:] for v in me.vertices])
    N = np.array([v.normal[:] for v in me.vertices])
    c, L = mouse_fur(P, N)
    att = me.color_attributes.new("fur", "FLOAT_COLOR", "POINT")
    att.data.foreach_set("color", np.concatenate([c, L[:, None]], 1).astype(np.float32).ravel())
    me.color_attributes.active_color = att
    me.color_attributes.render_color_index = 0
    box_uv(o, 0.5, 0, offset=(0, 0))
    o.data.transform(Matrix.Rotation(TURN, 4, "Z"))
    o.location = PIVOT
    dynamic(o, hit="mouse", lit="probe")
    build_face()
    build_hat()
    return o


def on_face(x, z, lift=0.0):
    """The point of the head's surface straight in front of (x, z) in head space, in cradle space."""
    y = np.full(1, 0.32)
    for _ in range(60):
        y = y - head_sdf(np.stack([np.full(1, x), y, np.full(1, z)], -1)) * 0.8
    q = np.array([[x, y[0], z]])
    q = q + gradient(head_sdf, q) * lift
    return from_head(*q[0])


def build_face():
    m = m_set()
    parts = []
    for s in (-1, 1):
        lid = [on_face(s * (EYE[0] + 0.040 * t), EYE[1] - 0.004 - 0.019 * (1 - t * t) + 0.004 * t, 0.0022) for t in np.linspace(-1, 1, 15)]
        parts.append(paint(tube("lid", lid, lambda t: 0.0016 + 0.0036 * math.sin(math.pi * min(max(t, 0.02), 0.98)) ** 0.7, m, seg=6), "dark"))
        for t, ln, lean in ((0.30, 0.017, 0.35), (0.56, 0.021, 0.62), (0.80, 0.022, 0.95), (0.98, 0.019, 1.25)):
            x, z = EYE[0] + 0.040 * t, EYE[1] - 0.004 - 0.019 * (1 - t * t) + 0.004 * t
            a = on_face(s * x, z, 0.002)
            b = on_face(s * (x + ln * 0.45 * lean), z - ln * 0.55, 0.0060)
            e = on_face(s * (x + ln * 0.95 * lean), z - ln * (0.80 if lean < 1 else 0.55), 0.0120)
            parts.append(paint(tube("lash", spline([a, b, e], 6), lambda t: 0.0021 * (1 - 0.75 * t), m, seg=5), "dark"))
        # whiskers grow out of the pads in a fan
        for k, (rise, ln) in enumerate(((0.42, 0.17), (0.17, 0.21), (-0.08, 0.215), (-0.32, 0.18))):
            x0, z0 = 0.026 + 0.010 * (k % 2), -0.036 - 0.007 * k
            a = to_head(on_face(s * x0, z0, -0.003)[None])[0]
            d = unit(V(s * 0.95, 0.30, rise))
            pts = [a + d * ln * t + V(0, -0.30, -0.10 + 0.03 * k) * ln * t * t for t in np.linspace(0, 1, 9)]
            parts.append(paint(tube("whisker", [from_head(*p) for p in pts], lambda t: 0.0017 * (1 - 0.8 * t), m, seg=4), "whisker"))

    def nose(q):
        a = np.stack([np.abs(q[..., 0]), q[..., 1], q[..., 2]], -1)
        d = ell(a, (0, 0.2325, -0.0155), (0.0190, 0.0130, 0.0115))
        d = smin(d, ell(a, (0, 0.2325, -0.0250), (0.0095, 0.0110, 0.0100)), 0.012)
        return smax(d, -ell(a, (0.0118, 0.2440, -0.0215), (0.0042, 0.0050, 0.0030)), 0.004)

    n = sculpt("nose", nose, (-0.03, 0.21, -0.045), (0.03, 0.255, 0.005), 0.0052, m, start=0.0022, rounds=4)
    frame = Matrix(((*HF[:, 0], HEAD[0]), (*HF[:, 1], HEAD[1]), (*HF[:, 2], HEAD[2]), (0, 0, 0, 1)))
    parts.append(paint(move(n, frame), "pink"))
    line = [on_face(0, z, 0.0008) for z in np.linspace(-0.034, -0.0565, 5)]
    parts.append(paint(tube("philtrum", line, 0.0019, m, seg=5), "lid"))
    for s in (-1, 1):
        smile = [on_face(s * x, z, 0.0010) for x, z in ((0.0, -0.0565), (0.009, -0.0650), (0.021, -0.0685), (0.034, -0.0650), (0.044, -0.0570))]
        parts.append(paint(tube("smile", spline(smile, 10), lambda t: 0.0024 * (1 - 0.6 * t), m, seg=5), "dark"))
    return dynamic(join("D_mouse_face", cradle_to_world(*parts), origin=PIVOT), hit="mouse", lit="probe")


def build_hat():
    knit = lib("knit_red")
    base, up = from_head(*HAT_AT), HAT_DIR @ HF
    path = np.array([base - up * 0.012, base + up * 0.050, base + up * 0.112 + V(-0.012, -0.004, 0), base + up * 0.158 + V(-0.058, -0.022, -0.012),
                     base + up * 0.150 + V(-0.118, -0.045, -0.062), base + up * 0.110 + V(-0.158, -0.062, -0.140), base + up * 0.070 + V(-0.172, -0.070, -0.195)])
    rad = [0.092, 0.087, 0.073, 0.054, 0.039, 0.026, 0.014]
    n, seg = 34, 28
    P, R = spline(path, n), spline(np.array(rad)[:, None], n)[:, 0]
    tan = unit(np.gradient(P, axis=0))
    side = unit(np.cross(tan[0], V(0, 1, 0.2)))
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rings, dist = [], 0
    for i in range(n):
        side = unit(side - tan[i] * (side @ tan[i]))
        other = np.cross(tan[i], side)
        dist += np.linalg.norm(P[i] - P[i - 1]) if i else 0
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            fold = 1 + 0.10 * math.sin(3 * a + i * 0.5) * math.sin(math.pi * min(1, i / 20)) + 0.05 * math.sin(i * 1.15 + 1.4 * math.sin(a)) * min(1, i / 8)
            ring.append(bm.verts.new(P[i] + (side * math.cos(a) + other * math.sin(a)) * R[i] * fold))
        rings.append((ring, dist))
    for (a, da), (b, db) in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            f = bm.faces.new((a[k], a[j], b[j], b[k]))
            for l, (u, v) in zip(f.loops, ((k, da), (k + 1, da), (k + 1, db), (k, db))):
                l[lay].uv = (u / seg * 1.5, v / 0.42)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    cap = from_bm("hat", bm, knit, smooth=180)
    fluff = []
    frame = np.stack([unit(np.cross(V(0, 1, 0), up)), unit(np.cross(up, np.cross(V(0, 1, 0), up))), up])

    def brim(p):
        q = (p - base) @ frame.T
        ring = np.hypot(q[..., 0], q[..., 1]) - 0.094
        lump = 0.0060 * T.perlin(p * 38, 3) + 0.0036 * T.perlin(p * 85, 4)
        return np.hypot(ring * 0.95, q[..., 2]) - 0.0215 - lump

    b = sculpt("brim", brim, base - 0.14, base + 0.14, 0.0135, m_set(), start=0.007, rounds=4)
    tip = P[-1]
    pom = sculpt("pom", lambda p: np.linalg.norm(p - tip, axis=-1) - 0.034 - 0.005 * T.perlin(p * 60, 7) - 0.003 * T.perlin(p * 120, 8), tip - 0.05, tip + 0.05, 0.0098, m_set(), start=0.005, rounds=3)
    for o in (b, pom):
        box_uv(o, 0.5)
        tile_into(o, "cotton")
        fluff.append(o)
    return dynamic(join("D_mouse_hat", cradle_to_world(cap, *fluff), origin=PIVOT), hit="mouse", lit="probe")


# ---------------------------------------------------------------- the cradle


def shell_sdf(p):
    """The filled half shell, for things that lie in it or hang over its edge."""
    q = p - V(0, 0, RIM)
    return smax(ell(q, (0, 0, 0), (T.WA + 0.012, T.WB + 0.008, T.WC)), q[..., 2], 0.02)


def bed_top(x, y):
    """Height of the cotton mattress."""
    r = (x / 0.47) ** 2 + (y / 0.37) ** 2
    pillow = 0.050 * np.exp(-(((x + 0.31) / 0.15) ** 2 + ((y + 0.02) / 0.24) ** 2))
    return RIM - 0.075 + 0.055 * np.clip(r, 0, 1.2) ** 1.5 + pillow


def build_shell():
    nu, nv, m = 96, 15, m_set()
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    u = np.arange(nu + 1) / nu
    v = (np.arange(nv + 1) / nv) ** 1.15
    U, W = np.meshgrid(u, v)
    P = T.walnut_point(U, W)
    h = T.walnut_height(P)[0]
    N = grid_normals(np.where(np.arange(nv + 1)[:, None, None] == nv, P * 0.999, P))
    N *= np.sign((N * (P + V(0, 0, 0.1))).sum(-1, keepdims=True))
    N[-1] = V(0, 0, -1)
    fade = np.clip(W / 0.10, 0, 1)
    seam = 0.012 * np.exp(-(W / 0.045) ** 2)  # the ridge where the two halves met
    P = P + N * (h * 0.9 * fade + seam)[..., None]
    P[-1] = P[-1].mean(0)
    rows, coords = [], []
    for j in range(nv, -1, -1):  # bottom to rim
        rows.append(P[j])
        coords.append([cell("walnut", a, 1 - W[j, 0]) for a in u])
    outer = len(rows)
    Q = T.walnut_point(u, 0 * u)
    flat = Q / np.linalg.norm(Q, axis=-1, keepdims=True)
    wob = np.array([0.004 * mnoise.noise(Vector((*(q[:2] * 9), 3))) for q in Q])
    wob[-1] = wob[0]
    for off, z, t in ((0.004, 0.0045, 0.99), (-0.022, 0.0060, 0.95), (-0.041, 0.0035, 0.905)):
        r = Q + flat * (off + wob * 1.5)[:, None]
        r[:, 2] = z + wob
        rows.append(r)
        coords.append([cell("walnut_in", a, t) for a in u])
    for k in (0.10, 0.24, 0.38):
        r = T.walnut_point(u, 0 * u + k)
        r[:, :2] -= flat[:, :2] * 0.050
        rows.append(r)
        coords.append([cell("walnut_in", a, 0.86 - k) for a in u])
    vs = [[bm.verts.new((*p[:2], p[2] + RIM)) for p in r[:-1]] for r in rows]
    for j in range(len(rows) - 1):
        for i in range(nu):
            k = (i + 1) % nu
            quad = [vs[j][i], vs[j][k], vs[j + 1][k], vs[j + 1][i]]
            uv = [coords[j][i], coords[j][i + 1], coords[j + 1][i + 1], coords[j + 1][i]]
            if j == outer - 1:  # the step from the outside to the cut edge: keep the UVs on the cut edge
                uv[0], uv[1] = cell("walnut_in", u[i], 1.0), cell("walnut_in", u[i + 1], 1.0)
            f = bm.faces.new(quad)
            for l, c in zip(f.loops, uv):
                l[lay].uv = c
    bmesh.ops.remove_doubles(bm, verts=vs[0], dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = from_bm("shell", bm, m, smooth=62)
    if o.data.polygons[len(o.data.polygons) // 3].normal.dot(o.data.polygons[len(o.data.polygons) // 3].center - Vector((0, 0, RIM))) < 0:
        o.data.flip_normals()
    return o


def sweep(name, path, normals, profile, m, uv=1.0, scale=None, seed=0.0):
    """Sweeps a closed profile [(side, up)] along a path whose up direction is given. UV u runs along the path."""
    path, normals = np.asarray(path, float), unit(normals)
    tan = unit(np.gradient(path, axis=0))
    side = np.cross(tan, normals)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    around = np.concatenate([[0], np.cumsum([math.dist(profile[i], profile[(i + 1) % len(profile)]) for i in range(len(profile))])])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    rings = []
    for i, p in enumerate(path):
        k = scale(i / (len(path) - 1)) if scale else 1
        rings.append([bm.verts.new(p + side[i] * a * k + normals[i] * b * k) for a, b in profile])
    n = len(profile)
    for i in range(len(path) - 1):
        for k in range(n):
            f = bm.faces.new((rings[i][k], rings[i + 1][k], rings[i + 1][(k + 1) % n], rings[i][(k + 1) % n]))
            for l, (a, b) in zip(f.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                l[lay].uv = (along[a] / uv + seed, around[b] / uv + seed * 1.7)
    for r in (rings[0], rings[-1]):
        f = bm.faces.new(r)
        for l, (a, b) in zip(f.loops, profile):
            l[lay].uv = (a / uv + seed, b / uv + seed * 2.3)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return from_bm(name, bm, m, smooth=35)


def square(w, b=0.008):
    h = w / 2
    return [(h - b, -h), (h, -h + b), (h, h - b), (h - b, h), (-h + b, h), (-h, h - b), (-h, -h + b), (-h + b, -h)]


def matchstick(name, path, normals, w=0.050, seed=0.0, head=True, burnt=False):
    parts = [sweep(name, path, normals, square(w), lib("birch"), uv=1.3, seed=seed)]
    if head:
        d = unit(np.asarray(path[-1]) - path[-2])
        a = np.asarray(path[-1]) - d * 0.055
        f = lambda p: smin(cone(p, a, a + d * 0.060, w * 0.72, w * 0.86), ell(p, a + d * 0.066, w * 0.86), 0.02) - 0.0016 * T.perlin(p * 80, 2)
        parts.append(paint(sculpt("head", f, a - 0.08, a + d * 0.07 + 0.08, 0.0155, m_set(), start=0.009, rounds=3), "burnt" if burnt else "matchred"))
    return parts


def rocker_z(y, r=0.62):
    return r - np.sqrt(r * r - np.asarray(y) ** 2)


def build_cradle():
    m, parts = m_set(), [build_shell()]
    # cotton wool: a dished, lumpy pad that swells up against the shell
    nx, ny = 34, 26
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rings = []
    for j in range(13):
        r = (j / 12) ** 0.8
        ring = []
        for i in range(52):
            a = 2 * math.pi * i / 52
            x, y = 0.488 * r * math.cos(a), 0.386 * r * math.sin(a)
            z = float(bed_top(x, y)) + (0.012 * float(T.perlin(V(x, y, 0) * 11, 21)) + 0.007 * float(T.perlin(V(x, y, 0) * 27, 22))) * (1 - 0.3 * r) - 0.05 * max(0, r - 0.93) / 0.07
            ring.append((x, y, z))
        rings.append([bm.verts.new(p) for p in ring] if j else [bm.verts.new((0, 0, float(bed_top(0, 0))))] * 52)
    for a, b in zip(rings, rings[1:]):
        for i in range(52):
            k = (i + 1) % 52
            f = bm.faces.new(list(dict.fromkeys((a[i], b[i], b[k], a[k]))))
            for l in f.loops:
                l[lay].uv = cell("cotton", l.vert.co.x * 0.9 + 0.5, l.vert.co.y * 0.9 + 0.5)
    parts.append(from_bm("mattress", bm, m, smooth=180))
    # a few tufts that escape over the edge and cushion the head
    for (x, y, z, r, sx, sy) in ((-0.345, -0.215, 0.505, 0.066, 1.25, 1.0), (-0.435, -0.085, 0.520, 0.060, 0.9, 1.25), (-0.215, -0.300, 0.490, 0.054, 1.35, 0.85), (0.300, 0.235, 0.500, 0.055, 1.2, 0.9), (-0.310, 0.250, 0.500, 0.055, 1.2, 0.8), (0.385, -0.130, 0.497, 0.050, 0.8, 1.2)):
        c = V(x, y, z)
        f = lambda p: ell(p, c, (r * sx * 0.96, r * sy * 0.96, r * 0.62)) - 0.017 * T.perlin(p * 17 + x * 9, 31) - 0.010 * np.abs(T.perlin(p * 36 + y * 5, 32)) - 0.004 * T.perlin(p * 80, 33)
        t = sculpt("tuft", f, c - r * 2.0, c + r * 2.0, 0.0150, m, start=0.009, rounds=3)
        box_uv(t, 0.62)
        parts.append(tile_into(t, "cotton"))
    # rockers: two bent matches, glued to the shell with wedges of cork and tied with thread
    for k, x in enumerate((-0.255, 0.255)):
        t = np.linspace(-0.86, 0.86, 25) * (1 if k else -1)
        R, w = 0.62, 0.050
        path = np.stack([0 * t + x, np.sin(t) * (R - w / 2), R - np.cos(t) * (R - w / 2)], -1)
        up = np.stack([0 * t, -np.sin(t), np.cos(t)], -1)
        parts += matchstick("rocker", path, up, w, seed=k * 0.37)
        ys = np.linspace(-0.205, 0.205, 15)
        low = R - np.sqrt((R - w) ** 2 - ys ** 2) - 0.003
        under = RIM - T.WC * np.sqrt(np.clip(1 - ((abs(x) - 0.04) / T.WA) ** 2 - (ys / T.WB) ** 2, 0, 1)) ** 0.92 + 0.022
        pts = [(y, z) for y, z in zip(ys, low)] + [(y * 0.93, z) for y, z in zip(ys[::-1], under[::-1])]
        o = outline("wedge", pts, 0.088, lib("cork"), bevel=0.007, seg=2, uv=0.9)
        parts.append(move(o, at(x + 0.044, 0, 0, rz=math.pi / 2)))
        for y in (-0.150, 0.150):
            for q in range(3):
                yy = y + (q - 1) * 0.0125 * (1 if y > 0 else 1)
                z0, z1 = float(rocker_z(yy, R)) - 0.0, float(rocker_z(yy, R)) + 0.105
                loop = [(x - 0.050, yy, z1), (x - 0.050, yy, z0 + 0.05), (x - 0.031, yy, z0 + 0.0), (x + 0.031, yy, z0 + 0.0), (x + 0.050, yy, z0 + 0.05), (x + 0.050, yy, z1), (x, yy, z1 + 0.03)]
                parts.append(paint(tube("tie", loop, 0.0062, m, seg=5, closed=True), "redthread"))
    parts += build_blanket()
    o = dynamic(join("D_cradle", cradle_to_world(*parts), origin=PIVOT), hit="mouse")
    o["axis"] = AXIS
    return o


def build_blanket():
    body = lambda p: smin(smin(body_sdf(p), arms_sdf(p, to_head(p)), 0.03), foot_sdf(p), 0.03)
    dent = lambda p: np.minimum(p[..., 2] - bed_top(p[..., 0], p[..., 1]), 9)

    def solid(p):
        inside = smax(dent(p), ell(p, (0, 0, RIM), (0.50, 0.40, 0.5)), 0.02)
        return smin(np.minimum(np.minimum(body(p) - 0.006, inside), shell_sdf(p)), tail_sdf(p) - 0.002, 0.012)

    nx, ny, W, H = 16, 46, BLANKET_W, 1.04
    turn = math.radians(-5)

    def start(u, v):
        a, b = (u - 0.5) * W, (v - 0.5) * H - 0.055
        return (BLANKET_X + a * math.cos(turn) - b * math.sin(turn), 0.005 + a * math.sin(turn) + b * math.cos(turn), 0.835)

    P = drape(nx, ny, start, solid, gap=0.010, steps=230, stiff=0.12)
    P = P + grid_normals(P) * 0.012
    # the scrap was cut so that one knitted mouse stands on the front
    o = cloth_mesh("blanket", P, 0.022, lib("nordic"), lambda u, v: (-0.030 + u * W / 0.80, 0.135 + v * H / 0.80))
    return [o] + [paint(k, "cream") for k in blanket_stitch(P, m_set(), 0.054, 0.036, 0.0064, 0.002)]


def preview_fur(density=1.0, length=0.036):
    """Only for previews: grows hair on D_mouse, roughly as the runtime does. Not part of the export."""
    o = bpy.data.objects["D_mouse"]
    me = o.data
    me.calc_loop_triangles()
    rng = np.random.default_rng(1)
    nv = len(me.vertices)
    P = np.empty(nv * 3, np.float32); me.vertices.foreach_get("co", P); P = P.reshape(-1, 3)
    N = np.array([v.normal[:] for v in me.vertices])
    C = np.empty(nv * 4, np.float32); me.attributes["fur"].data.foreach_get("color", C); C = C.reshape(-1, 4)
    F = np.array([t.vertices[:] for t in me.loop_triangles])
    A = np.linalg.norm(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]), axis=1)
    n = int(90000 * density)
    f = rng.choice(len(F), n, p=A / A.sum())
    b = rng.dirichlet((1, 1, 1), n)
    mixv = lambda X: (X[F[f]] * b[..., None]).sum(1)
    p, nn, c = mixv(P), unit(mixv(N)), mixv(C)
    keep = c[:, 3] > 0.03
    p, nn, c = p[keep], nn[keep], c[keep]
    R = np.array(Matrix.Rotation(TURN, 3, "Z"))
    back = R @ unit(V(1, 0.15, -0.35))
    headish = (np.linalg.norm(p - R @ HEAD, axis=1) < 0.24)[:, None]
    comb = np.where(headish, (R @ (-HF[1] * 1.0 + HF[2] * 0.15))[None], back[None])
    comb = comb - nn * (comb * nn).sum(-1, keepdims=True)
    d = unit(nn * 0.75 + comb * 0.75 + rng.normal(0, 0.17, p.shape))
    L = (length * c[:, 3] * rng.uniform(0.65, 1.1, len(p)))[:, None]
    pts = np.stack([p, p + d * L * 0.5, p + d * L * 0.92 + comb * L * 0.25 - V(0, 0, 0.10) * L], 1)
    hc = bpy.data.hair_curves.new("_fur")
    hc.add_curves([3] * len(p))
    hc.points.foreach_set("position", pts.astype(np.float32).ravel())
    r = hc.attributes.new("radius", "FLOAT", "POINT")
    r.data.foreach_set("value", np.tile([0.0011, 0.0009, 0.0002], len(p)).astype(np.float32))
    col = hc.attributes.new("fur", "FLOAT_COLOR", "CURVE")
    shade_ = rng.uniform(0.80, 1.25, (len(p), 1))
    col.data.foreach_set("color", np.concatenate([np.clip(c[:, :3] * shade_, 0, 1), np.ones((len(p), 1))], 1).astype(np.float32).ravel())
    h = bpy.data.objects.new("_fur", hc)
    bpy.context.scene.collection.objects.link(h)
    h.location = o.location
    for target, rough in ((h, 0.55), (o, 0.6)):
        mm = bpy.data.materials.new("_fur")
        mm.use_nodes = True
        a = mm.node_tree.nodes.new("ShaderNodeAttribute")
        a.attribute_name = "fur"
        bs = mm.node_tree.nodes["Principled BSDF"]
        bs.inputs["Roughness"].default_value = rough
        mm.node_tree.links.new(a.outputs["Color"], bs.inputs["Base Color"])
        target.data.materials.clear()
        target.data.materials.append(mm)


# ---------------------------------------------------------------- beside the cradle: slippers, a plate, a note


def build_base():
    m, parts = m_set(), []
    # a bedside mat: a felt scrap cut with pinking shears
    n, pts = 46, []
    for i in range(2 * n):
        a = 2 * math.pi * i / (2 * n)
        r = 1 / (abs(math.cos(a)) ** 3.2 + abs(math.sin(a)) ** 3.2) ** (1 / 3.2)
        k = 1.0 if i % 2 == 0 else 0.945
        pts.append((0.36 * r * math.cos(a) * k, 0.245 * r * math.sin(a) * k))
    mat_ = outline("mat", pts, 0.014, lib("felt", "#4f9a72"), bevel=0.004, seg=1, uv=0.55)
    parts.append(move(mat_, at(1.700, -1.905, 0.014, rz=math.radians(14)) @ Matrix.Rotation(math.radians(-90), 4, "X")))

    # slippers: turned felt with a cream cuff and a pompom
    def last(p, s):  # the foot shape, toe towards -y
        bend = p[..., 0] - s * 0.016 * np.clip((-p[..., 1] - 0.02) / 0.10, 0, 1.5) ** 2
        q = np.stack([bend, p[..., 1], p[..., 2]], -1)
        d = smin(ell(q, (0, -0.052, 0.030), (0.052, 0.066, 0.036)), ell(q, (0, 0.062, 0.034), (0.041, 0.048, 0.040)), 0.06)
        return d

    for s, x, y, rz in ((-1, 1.640, -1.915, 0.50), (1, 1.775, -1.880, 0.14)):
        def slipper(p, s=s):
            d = smax(last(p, s) - 0.012, -(p[..., 2] - 0.002), 0.010)
            hole = smax(last(p, s) + 0.003, -(p[..., 2] - 0.018), 0.008)
            mouth = ell(p, (s * 0.002, 0.040, 0.088), (0.036, 0.070, 0.060))
            return smax(smax(d, -hole, 0.006), -mouth, 0.008)

        o = sculpt("slipper", slipper, (-0.085, -0.150, -0.01), (0.085, 0.140, 0.10), 0.0175, lib("felt", "#ee323c"), start=0.0055, rounds=6)
        box_uv(o, 0.45)
        move(o, Matrix.Diagonal((1.12, 1.12, 1.12, 1)))
        sole = [(1.12 * 1.10 * a, 1.12 * 1.06 * b, 0.008) for a, b in ((0, -0.128), (0.036, -0.108), (0.054, -0.060), (0.045, 0.0), (0.042, 0.060), (0.028, 0.104), (0, 0.118), (-0.028, 0.104), (-0.042, 0.060), (-0.045, 0.0), (-0.054, -0.060), (-0.036, -0.108))]
        sole = [(a + s * 0.018 * max(0, (-b - 0.02) / 0.1) ** 2, b, c) for a, b, c in sole]
        welt = tile_into(tube("welt", sole, 0.0085, m, seg=5, closed=True, smooth_steps=2), "cotton", (0.9, 0.05), (0.1, 0.4))
        rim = []
        for a in np.linspace(0, 2 * math.pi, 29)[:-1]:  # where the opening cuts through the felt
            f = np.linspace(0.02, 1.5, 160)
            q = V(s * 0.002, 0.040, 0.088) + np.stack([0.036 * math.cos(a) * np.cos(f), 0.070 * math.sin(a) * np.cos(f), -0.060 * np.sin(f)], -1)
            inside = np.nonzero(last(q, s) - 0.004 < 0)[0]
            rim.append(tuple(1.12 * (q[inside[0]] if len(inside) else q[0])))
        cuff = tile_into(tube("cuff", rim, lambda t: 0.0135 + 0.0022 * math.sin(t * 90) + 0.0015 * math.sin(t * 151), m, seg=7, closed=True), "cotton", (1.4, 0.07), (0.2, 0.2))
        c = V(s * 0.010, -0.062 * 1.12, 0.093)
        pom = sculpt("pom", lambda p: np.linalg.norm(p - c, axis=-1) - 0.0200 - 0.004 * T.perlin(p * 95, 5), c - 0.033, c + 0.033, 0.0110, m, start=0.005, rounds=2)
        tile_into(box_uv(pom, 0.4), "cotton")
        place = at(x, y, 0.013, rz=rz)
        parts += [move(k, place) for k in (o, welt, cuff, pom)]

    # a sequin as a plate, a gingerbread crumb on it
    px, py = 2.165, -1.915
    prof = [(0.030, 0.004), (0.095, 0.004), (0.150, 0.026), (0.178, 0.033), (0.182, 0.037), (0.178, 0.040), (0.148, 0.033), (0.094, 0.011), (0.030, 0.011), (0.027, 0.0075), (0.030, 0.004)]
    facet = lambda a, r, z: r * (1 + 0.022 * abs(math.sin(a * 8)) * (r > 0.10))
    parts.append(lathe("sequin", prof[::-1], mat("nook_sequin", "#f0cc7a", rough=0.30, metal=1.0), seg=48, wobble=facet, loc=(px, py, 0), smooth=24))
    c = V(px + 0.066, py + 0.040, 0.0560)

    # the arm of a gingerbread man, with its iced cuff
    ax, ay = unit(V(0.90, 0.42, 0)), unit(V(-0.42, 0.90, 0))

    def crumb(p):
        q = p - c
        x, y, z = q @ ax, q @ ay, q[..., 2]
        t = np.clip(x, -0.10, 0.030)
        d2 = np.hypot(x - t, y - 0.10 * (0.03 - t) ** 1.0 * 0.4) - (0.062 - 0.10 * (0.03 - t) * 0.12)
        d = smax(d2, np.abs(z + 0.018) - 0.0235, 0.026)
        broken = -(x + 0.062 + 0.018 * T.perlin(np.stack([y * 0 + 3, y, z], -1) * 38, 6) + 0.010 * np.sign(np.sin(y * 70)))
        d = smax(d, broken, 0.004)
        rough = np.clip((-x - 0.030) / 0.03, 0, 1)
        return d - 0.0022 * T.perlin(p * 34, 6) - rough * 0.0055 * T.perlin(p * 75, 7)

    o = sculpt("crumb", crumb, c - 0.14, c + 0.14, 0.0135, m, start=0.0070, rounds=5)
    parts.append(tile_into(box_uv(o, 0.42), "crumb"))
    on = lambda x, y, lift=0.0: c + ax * x + ay * y + V(0, 0, 0.0068 + lift)
    ice = [on(0.030 + 0.014 * (1 if k % 2 else -1), -0.050 + 0.0142 * k, -0.012 * (abs(k - 3.5) / 3.5) ** 4) for k in range(8)]
    parts.append(paint(tube("icing", spline(ice, 30), lambda t: 0.0062 + 0.001 * math.sin(t * 60), m, seg=5), "sugarwhite"))
    parts.append(paint(ball("sweet", 0.0165, m, loc=tuple(on(-0.018, 0.004, 0.002)), seg=14, rings=8, scale=(1, 1, 0.6)), "pearlred"))
    for x, y, r in ((0.105, -0.045, 0.011), (-0.105, -0.050, 0.008), (0.085, 0.085, 0.007), (0.02, -0.112, 0.006)):
        f = lambda p, x=x, y=y, r=r: np.linalg.norm(p - V(px + x, py + y, 0.012 + r * 0.8), axis=-1) - r - 0.4 * r * T.perlin(p * 120, 8)
        k = V(px + x, py + y, 0.012 + r)
        parts.append(tile_into(box_uv(sculpt("bit", f, k - 2 * r, k + 2 * r, r * 0.75, m, start=r * 0.4, rounds=2), 0.3), "crumb"))

    # the note: a folded card that stands by itself
    W, H, lean = 0.400, 0.2667, math.radians(17)
    P = np.zeros((9, 13, 3))
    for j in range(9):
        for i in range(13):
            u, v = i / 12, j / 8
            bow = 0.010 * math.sin(math.pi * u) * (1 - v)
            P[j, i] = ((u - 0.5) * W, -(1 - v) * H * math.sin(lean) - bow, v * H * math.cos(lean))
    front = cloth_mesh("note", P, 0.007, m_print(), lambda u, v: printed("note", u, v), tuck=0.012)
    B = P[:, ::-1].copy()
    B[..., 1] *= -1
    B[..., 2] -= 0.0015
    back = cloth_mesh("note", B, 0.007, m_print(), lambda u, v: printed("card", u, v), tuck=0.012)
    parts += [move(k, at(2.290, -1.700, 0.0015, rz=math.radians(-22))) for k in (front, back)]
    return static(join("S_cradle_base", parts), hit="mouse")


# ---------------------------------------------------------------- reading corner


def twisted(name, path, m, r=0.0105, pitch=0.135, skip=None):
    """Two wires twisted together. skip(point) -> True where the pair is hidden and may be left out."""
    path = np.asarray(path, float)
    P = spline(path, 200)
    dist = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    n = int(dist[-1] / pitch * 6.6)
    t = np.linspace(0, dist[-1], n)
    P = np.stack([np.interp(t, dist, P[:, k]) for k in range(3)], -1)
    tan = unit(np.gradient(P, axis=0))
    side = np.cross(tan[0], V(0, 0, 1) if abs(tan[0][2]) < 0.9 else V(1, 0, 0))
    strands = ([], [])
    for i in range(n):
        side = unit(side - tan[i] * (side @ tan[i]))
        a = t[i] / pitch * 2 * math.pi
        off = (side * math.cos(a) + np.cross(tan[i], side) * math.sin(a)) * r * 1.02
        strands[0].append(P[i] + off)
        strands[1].append(P[i] - off)
    parts = []
    for q in strands:
        run = []
        for c, x in zip(P, q):
            if skip and skip(c):
                if len(run) > 2:
                    parts.append(tube(name, run, r, m, seg=5))
                run = []
            else:
                run.append(x)
        if len(run) > 2:
            parts.append(tube(name, run, r, m, seg=5))
    return parts


def chair_solid(p):
    r = np.hypot(p[..., 0], p[..., 1])
    d = smax(r - 0.415, np.abs(p[..., 2] - 0.25) - 0.25, 0.03)
    d = np.minimum(d, ell(p, (0, -0.02, 0.555), (0.375, 0.375, 0.100)))
    for s in (-1, 1):
        d = np.minimum(d, chain(p, [(s * 0.40, -0.28, 0.42, 0.03), (s * 0.475, -0.300, 0.66, 0.040), (s * 0.480, -0.05, 0.755, 0.050), (s * 0.440, 0.20, 0.79, 0.045), (s * 0.34, 0.34, 0.86, 0.03)], 0.02))
    q = (p - CAP_C) @ CAP_AX.T
    d = np.minimum(d, smax(np.hypot(q[..., 0], q[..., 2]) - 0.375, np.abs(q[..., 1]) - 0.03, 0.02))
    return np.minimum(d, p[..., 2])


CAP_TILT = math.radians(13)
CAP_C = V(0, 0.385, 0.905)
CAP_AX = np.stack([V(1, 0, 0), V(0, math.cos(CAP_TILT), -math.sin(CAP_TILT)), V(0, math.sin(CAP_TILT), math.cos(CAP_TILT))])  # x, back, up


def build_chair():
    m, parts = m_set(), []
    wire = lib("tin")
    # the cork: cut down to seat height, still with its waist and mushroom head
    prof = [(0, 0), (0.300, 0), (0.325, 0.012), (0.338, 0.030), (0.339, 0.070), (0.335, 0.076), (0.334, 0.080), (0.337, 0.086), (0.330, 0.130), (0.312, 0.175), (0.302, 0.205), (0.306, 0.232), (0.345, 0.262),
            (0.392, 0.292), (0.412, 0.330), (0.418, 0.380), (0.414, 0.425), (0.400, 0.460), (0.368, 0.485), (0.300, 0.497), (0, 0.500)]
    grooves = lambda a, r, z: r - 0.022 * max(0, 1 - abs(((a / (math.pi / 2) + 0.5) % 1) - 0.5) / 0.07) * (0.25 < z < 0.49) + 0.004 * mnoise.noise(Vector((math.cos(a) * 2, math.sin(a) * 2, z * 5)))
    parts.append(lathe("cork", prof, lib("cork"), seg=46, uv=(2.0, 1.0), wobble=grooves, smooth=60))
    # the wire cage: belt, two arms, two stays
    belt = [(0.322 * math.cos(a), 0.322 * math.sin(a), 0.222 + 0.004 * math.sin(3 * a)) for a in np.linspace(0, 2 * math.pi, 41)[:-1]]
    parts.append(tube("belt", belt, 0.014, wire, seg=7, closed=True, uv=1.0))
    eye = [(0.0, -0.325, 0.222), (0.004, -0.350, 0.216), (0.010, -0.372, 0.196), (0.030, -0.382, 0.160), (0.030, -0.384, 0.110), (0.0, -0.386, 0.085), (-0.030, -0.384, 0.110), (-0.030, -0.382, 0.160), (-0.010, -0.372, 0.196), (-0.004, -0.350, 0.216), (0.0, -0.325, 0.222)]
    parts.append(tube("eyelet", spline(eye, 34), 0.0115, wire, seg=6))
    rim = lambda a, k=0.372: CAP_C + V(k * math.cos(a), 0, k * math.sin(a)) @ CAP_AX
    for s in (-1, 1):
        end = rim(math.radians(90 - s * 72))
        arm = [(s * 0.235, -0.225, 0.222), (s * 0.318, -0.300, 0.236), (s * 0.352, -0.334, 0.300), (s * 0.366, -0.340, 0.440), (s * 0.398, -0.338, 0.590), (s * 0.440, -0.270, 0.690), (s * 0.462, -0.120, 0.722), (s * 0.462, 0.060, 0.734), (s * 0.435, 0.230, 0.768), (s * 0.385, 0.345, 0.850), tuple(end)]
        parts += twisted("arm", arm, wire, skip=lambda c: -0.262 < c[1] < 0.155 and c[2] > 0.64)
        # arm rests: wound with cranberry yarn
        a = spline(arm, 60)
        a = a[(a[:, 1] > -0.290) & (a[:, 1] < 0.185) & (a[:, 2] > 0.64)]
        wrap = tube("rest", spline(a, 16), lambda t: 0.044 + 0.013 * math.sin(math.pi * t) ** 0.6 if 0.001 < t < 0.999 else 0.026, m, seg=12, uv=1.0)
        L = np.linalg.norm(np.diff(a, axis=0), axis=1).sum()
        parts.append(tile_into(refit(wrap, lambda u, v: (v, u / L * 1.45)), "thread", (1, 1), (0.0, 0.0)))
        foot = rim(math.radians(-90 + s * 38))
        parts += twisted("stay", [(s * 0.200, 0.255, 0.222), (s * 0.228, 0.350, 0.262), (s * 0.238, 0.425, 0.360), (s * 0.234, 0.428, 0.470), tuple(foot)], wire)
    # the cap: printed tin with a rolled brass edge
    face = [(0, 0.052), (0.110, 0.050), (0.121, 0.0455), (0.128, 0.0475), (0.180, 0.044), (0.250, 0.034), (0.318, 0.020), (0.336, 0.012)]
    art = lathe("cap", face[::-1], m_print(), seg=48, smooth=35)
    planar(art, lambda c, n: printed("cap", 0.5 + c.x / 0.700, 0.5 + c.y / 0.700))
    nick = lambda a, r, z: r - 0.018 * sum(max(0, 1 - abs(math.atan2(math.sin(a - q), math.cos(a - q))) / 0.075) for q in (math.radians(18), math.radians(162), math.radians(-52), math.radians(-128))) * (r > 0.34)
    edge = [(0.0, 0.026), (0.200, 0.022), (0.318, 0.000), (0.338, -0.016), (0.352, -0.022), (0.366, -0.018), (0.374, -0.004), (0.372, 0.010), (0.360, 0.018), (0.345, 0.018), (0.334, 0.010)]
    ring = lathe("caprim", edge, lib("brass"), seg=52, uv=(2, 1), wobble=nick, smooth=50)
    stand = Matrix(((1, 0, 0, CAP_C[0]), (0, 0, -1, CAP_C[1]), (0, 1, 0, CAP_C[2]), (0, 0, 0, 1)))
    lean = Matrix.Translation(CAP_C) @ Matrix.Rotation(-CAP_TILT, 4, "X") @ Matrix.Translation(-Vector(CAP_C)) @ stand
    parts += [move(art, lean), move(ring, lean)]

    # the cushion: velvet, puckered around a button, with a corded edge
    felt = lib("felt", "#ee323c")
    rings_, seg = 11, 56

    def top(r, a):
        t = r / 0.372
        puck = 0.5 + 0.5 * math.cos(a * 9 + 0.6 * math.sin(a * 2))
        dome = 0.118 * (1 - t ** 3.0) ** 0.60
        well = 0.066 * math.exp(-(t / 0.20) ** 2)
        return dome - well - 0.016 * puck * math.exp(-((t - 0.30) / 0.24) ** 2) - 0.009 * puck * math.exp(-((t - 0.96) / 0.12) ** 2)

    def cushion(side):
        bm = bmesh.new()
        lay = bm.loops.layers.uv.new("UVMap")
        rows = []
        for j in range(rings_ + 1):
            r = 0.372 * math.sin(math.pi / 2 * j / rings_) ** 0.9
            rows.append([(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), side * (top(r, 2 * math.pi * i / seg) if side > 0 else top(r, 0) * 0.55)) for i in range(seg)])
        vs = [[bm.verts.new(p) for p in row] if j else [bm.verts.new(row[0])] * seg for j, row in enumerate(rows)]
        for a, b in zip(vs, vs[1:]):
            for i in range(seg):
                k = (i + 1) % seg
                f = bm.faces.new(list(dict.fromkeys((a[i], b[i], b[k], a[k]))))
                for l in f.loops:
                    l[lay].uv = (l.vert.co.x / 0.8, l.vert.co.y / 0.8)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        o = from_bm("cushion", bm, felt, smooth=180)
        if (o.data.polygons[len(o.data.polygons) // 2].normal.z > 0) != (side > 0):
            o.data.flip_normals()
        return o

    soft = [cushion(1)]
    under = cushion(-1)
    bm = bmesh.new(); bm.from_mesh(under.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().xy.length < 0.27], context="FACES")
    bm.to_mesh(under.data); bm.free()
    soft.append(under)
    cord = tube("cord", [(0.376 * math.cos(a), 0.376 * math.sin(a), 0) for a in np.linspace(0, 2 * math.pi, 65)[:-1]], 0.0125, m, seg=6, closed=True)
    soft.append(paint(cord, "gold"))
    soft.append(lathe("button", [(0.040, 0), (0.046, 0.008), (0.040, 0.018), (0.024, 0.023), (0, 0.0235)], lib("brass"), seg=20, loc=(0, 0, top(0, 0) - 0.004)))
    parts += [move(o, at(0, -0.030, 0.545, rz=0.2, rx=math.radians(-1.5))) for o in soft]

    # a crocheted throw, thrown over the seat and hanging down in front
    W, H = 0.5625, 0.9375
    skew = math.radians(-13)

    def start(u, v):
        a, b = (u - 0.5) * W, 0.235 - v * H
        return (-0.085 + a * math.cos(skew) - b * math.sin(skew), a * math.sin(skew) + b * math.cos(skew), 0.80 + 0.012 * math.sin(u * 11 + v * 5))

    def seat(p):
        d = smax(np.hypot(p[..., 0], p[..., 1]) - 0.415, np.abs(p[..., 2] - 0.25) - 0.25, 0.05)
        q = p - V(0, -0.030, 0.545)
        d = smin(d, ell(q, (0, 0, 0.0), (0.392, 0.392, 0.112)), 0.03)
        return np.minimum(d, p[..., 2])

    P = drape(20, 34, start, seat, gap=0.019, steps=300, stiff=0.06, friction=0.85)
    P = P[::-1]
    wool = mat("nook_crochet", tex="nook_crochet_c", rough_tex="nook_crochet_r", normal_tex="nook_crochet_n", cutout=True, two_sided=True)
    n = P.shape
    grid = [tuple(P[j, i]) for j in range(n[0]) for i in range(n[1])]
    faces = [(j * n[1] + i, j * n[1] + i + 1, (j + 1) * n[1] + i + 1, (j + 1) * n[1] + i) for j in range(n[0] - 1) for i in range(n[1] - 1)]
    parts.append(mesh("throw", grid, faces, wool, uvs=[(i / (n[1] - 1) * W / 0.75, j / (n[0] - 1) * H / 0.75) for j in range(n[0]) for i in range(n[1])], smooth=180))
    room = at(2.90, -2.70, 0, rz=math.radians(-135))
    return static(join("S_chair", [move(o, room) for o in parts]), hit="chair")


def build_table():
    """A cotton reel as a side table, with a book and a cup of cocoa."""
    m, parts = m_set(), []
    wood = lib("birch", "#e6b57e")
    base = [(0, 0), (0.360, 0), (0.385, 0.010), (0.396, 0.030), (0.396, 0.075), (0.385, 0.098), (0.350, 0.116), (0.270, 0.124)]
    top = [(0.270, 0.612), (0.350, 0.622), (0.388, 0.640), (0.402, 0.664), (0.402, 0.704), (0.392, 0.726), (0.370, 0.738), (0.075, 0.740), (0.066, 0.734), (0.062, 0.700), (0, 0.698)]
    for prof in (base, top):
        o = lathe("reel", prof, wood, seg=48, uv=(1, 1), smooth=50)
        solid_wood(o, 1.5)
        parts.append(o)
    label_ = lathe("reellabel", [(0.340, 0.7405), (0.339, 0.7440), (0.078, 0.7440)], m_print(), seg=48, smooth=30)
    parts.append(planar(label_, lambda c, n: printed("reel", 0.5 + c.x / 0.725, 0.5 + c.y / 0.725)))
    # wound thread: a barrel that swells in the middle
    rows, seg = 12, 48
    prof = [(0.300 + 0.055 * math.sin(math.pi * (j / rows)) ** 0.55 + 0.004 * math.sin(j * 2.1), 0.122 + 0.492 * j / rows) for j in range(rows + 1)]
    o = lathe("thread", prof, m, seg=seg, smooth=180)
    lay = uv_layer(o)
    n = 0
    for k in range(rows):
        for i in range(seg):
            for li, (a, b) in zip(o.data.polygons[n].loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))):
                lay.data[li].uv = cell("thread", ((i % 12) + a) / 12, ((k % 6) + b) / 6)
            n += 1
    parts.append(o)
    tail = [(-0.250, 0.250, 0.420), (-0.285, 0.262, 0.330), (-0.330, 0.295, 0.170), (-0.400, 0.330, 0.050), (-0.500, 0.340, 0.012), (-0.610, 0.280, 0.0085), (-0.660, 0.170, 0.0085), (-0.590, 0.085, 0.0085), (-0.500, 0.130, 0.010), (-0.505, 0.235, 0.0175), (-0.600, 0.330, 0.012), (-0.730, 0.350, 0.0085), (-0.80, 0.29, 0.0085)]
    parts.append(paint(tube("loose", spline(tail, 60), 0.0085, m, seg=5), "redthread"))

    # the book, open and face down
    L = 0.345
    prof2 = [(-0.262, 0.006), (-0.235, 0.020), (-0.170, 0.047), (-0.100, 0.066), (-0.045, 0.074), (-0.022, 0.0785), (0, 0.080), (0.022, 0.0785), (0.045, 0.074), (0.100, 0.066), (0.170, 0.047), (0.235, 0.020), (0.262, 0.006)]
    c2 = spline(prof2, 31)
    P = np.array([[(x, (v - 0.5) * L, z + 0.012) for x, z in c2] for v in np.linspace(0, 1, 7)])
    cover = cloth_mesh("cover", P, 0.012, m_print(), lambda u, v: printed("cover", u, v), tuck=0.030)
    pages = [(-0.240, 0.0015)] + [(x * 0.94, max(0.002, z - 0.004)) for x, z in c2] + [(0.240, 0.0015)]
    block = outline("pages", [(x, z) for x, z in pages], L * 0.93, m_print(), loc=(0, -L * 0.465, 0))
    planar(block, lambda c, n: printed("pages", 0.5 + c.x / 0.60, min(1, max(0, c.z / 0.085))))
    ribbon = [(0.010, 0.15, 0.080), (0.010, 0.176, 0.070), (0.014, 0.195, 0.028), (0.030, 0.235, 0.004), (0.050, 0.280, 0.003), (0.046, 0.33, 0.003)]
    rb = sweep("ribbon", spline(ribbon, 16), [(0, 0.2, 1)] * 16, [(0.011, -0.0012), (0.011, 0.0012), (-0.011, 0.0012), (-0.011, -0.0012)], m)
    parts += [move(k, at(-0.085, 0.045, 0.744, rz=math.radians(-24))) for k in (cover, block, paint(rb, "gold"))]

    # the cup: an acorn cap on a shirt button, a curl of twig for a handle
    cup = []
    saucer = [(0, 0), (0.090, 0), (0.108, 0.006), (0.116, 0.016), (0.114, 0.022), (0.102, 0.022), (0.090, 0.013), (0, 0.012)]
    cup.append(paint(lathe("saucer", saucer, m, seg=36, smooth=45), "pearl"))
    out = [(0.026, 0.012), (0.058, 0.020), (0.082, 0.042), (0.094, 0.070), (0.097, 0.096), (0.094, 0.103)]
    o = lathe("cup", out, m, seg=42, smooth=60)
    refit(o, lambda u, v: (u, v / 0.14 * 0.999))
    cup.append(tile_into(o, "acorn", (3, 0.5), (0, 0.02)))
    cup.append(paint(lathe("cupin", [(0.094, 0.103), (0.087, 0.101), (0.084, 0.088), (0.083, 0.082)], m, seg=36, smooth=60), "twig"))
    cup.append(paint(lathe("cocoa", [(0.0845, 0.0835), (0.078, 0.0815), (0, 0.0815)], m, seg=36, smooth=60), "cocoa"))
    cup.append(paint(tube("handle", spline([(0.090, 0, 0.080), (0.122, 0.004, 0.088), (0.143, 0.004, 0.068), (0.128, 0.002, 0.042), (0.098, 0, 0.040), (0.080, 0, 0.044)], 18), lambda t: 0.0095 - 0.002 * t, m, seg=7), "twig"))
    for a, r, s in ((0.4, 0.030, 0.026), (2.3, 0.026, 0.022)):
        cup.append(paint(box("marsh", (s, s, s * 0.8), m, loc=(r * math.cos(a), r * math.sin(a), 0.088), rot=(0.15, 0.1, a), bevel=0.007, seg=2), "sugarwhite"))
    parts += [move(k, at(0.235, -0.165, 0.744, rz=math.radians(-60))) for k in cup]
    return static(join("S_side_table", [move(o, at(2.05, -3.20, 0, rz=math.radians(168))) for o in parts]), hit="chair")


def build_lamp():
    """A cocktail parasol on a knitting needle that is stuck through a coat button."""
    m, parts = m_set(), []
    X, Y = 3.52, -3.42
    ring = lambda r, n, cx=0, cy=0: [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    holes = [ring(0.034, 11, 0.075 * a, 0.075 * b) for a, b in ((1, 1), (1, -1), (-1, 1), (-1, -1))]
    disc = outline("button", ring(0.262, 36), 0.040, m, holes=holes, bevel=0.007, seg=2)
    lip = lathe("lip", [(0.245, 0.004), (0.292, 0.0), (0.310, 0.012), (0.316, 0.034), (0.308, 0.056), (0.290, 0.064), (0.270, 0.058), (0.256, 0.040)], m, seg=44)
    disc = move(disc, at(0, 0, 0.046) @ Matrix.Rotation(math.radians(-90), 4, "X"))
    for o in (disc, lip):
        parts.append(planar(o, lambda c, n: cell("horn", 0.5 + c.x / 0.66, 0.5 + c.y / 0.66)))
    for a, b in (((1, 1), (-1, -1)), ((1, -1), (-1, 1))):
        for off in (-0.010, 0.010):
            p, q = V(*a, 0) * 0.070, V(*b, 0) * 0.070
            w = unit(np.cross(p - q, V(0, 0, 1))) * off
            lift = 0.012 if a == (1, 1) else 0.020
            pts = [p + w + V(0, 0, 0.012), p + w + V(0, 0, 0.046), (p * 0.6 + q * 0.4) * 0.9 + w + V(0, 0, 0.052 + lift), (p * 0.4 + q * 0.6) * 0.9 + w + V(0, 0, 0.052 + lift), q + w + V(0, 0, 0.046), q + w + V(0, 0, 0.012)]
            parts.append(paint(tube("sew", spline(pts, 12), 0.0095, m, seg=5), "redthread"))
    H = 2.16
    parts.append(paint(lathe("needle", [(0, 0.004), (0.010, 0.016), (0.021, 0.075), (0.0225, 0.120), (0.0225, H)], m, seg=14, smooth=50), "steel"))
    parts.append(paint(lathe("knob", [(0.0225, H - 0.012), (0.040, H - 0.004), (0.058, H + 0.010), (0.062, H + 0.026), (0.056, H + 0.044), (0.036, H + 0.056), (0, H + 0.060)], m, seg=26, smooth=60), "steel"))
    # the paper: sixteen ribs, the paper hangs a little between them
    shade_ = mat("nook_shade", tex="nook_print", rough=0.7, emit="#ff8a4a", emit_strength=0.10, two_sided=True)
    n, rows, R, z1, z0 = 64, 6, 0.440, 2.055, 1.805
    verts, faces, uvs = [], [], []
    for j in range(rows + 1):
        r = 0.026 + (R - 0.026) * j / rows
        for i in range(n):
            a = 2 * math.pi * i / n
            rib = abs(math.cos(a * 8))  # 1 on a rib
            t = j / rows
            z = z1 + (z0 - z1) * t ** 1.12 - 0.020 * (1 - rib) * t
            k = r * (1 - 0.022 * (1 - rib) * t)
            verts.append((k * math.cos(a), k * math.sin(a), z))
            uvs.append(printed("parasol", 0.5 + 0.494 * r / R * math.cos(a), 0.5 + 0.494 * r / R * math.sin(a)))
    for j in range(rows):
        for i in range(n):
            k = (i + 1) % n
            faces.append((j * n + i, (j + 1) * n + i, (j + 1) * n + k, j * n + k))
    parts.append(mesh("canopy", verts, faces, shade_, uvs=uvs, smooth=24))
    for i in range(16):
        a = 2 * math.pi * i / 16
        d, w = V(math.cos(a), math.sin(a), 0), V(-math.sin(a), math.cos(a), 0)
        path = [d * (0.026 + (R + 0.006 - 0.026) * t) + V(0, 0, z1 + (z0 - z1) * t ** 1.12 - 0.0125) for t in np.linspace(0.03, 1, 6)]
        parts.append(sweep("rib", path, [(0, 0, 1)] * 6, [(0.0080, -0.005), (0.0080, 0.005), (-0.0080, 0.005), (-0.0080, -0.005)], lib("birch"), uv=1.2, seed=i * 0.31))
        s0, s1 = d * 0.040 + V(0, 0, 1.850), d * 0.206 + V(0, 0, z1 + (z0 - z1) * 0.435 ** 1.12 - 0.013)
        parts.append(sweep("strut", [s0, (s0 + s1) / 2, s1], [(0, 0, 1)] * 3, [(0.0065, -0.004), (0.0065, 0.004), (-0.0065, 0.004), (-0.0065, -0.004)], lib("birch"), uv=1.2, seed=i * 0.17))
    parts.append(paint(lathe("collar", [(0.0225, 1.818), (0.042, 1.820), (0.046, 1.840), (0.044, 1.866), (0.030, 1.874), (0.0225, 1.874)], m, seg=22), "greenthread"))
    parts.append(paint(lathe("cap", [(0.040, 2.045), (0.043, 2.062), (0.032, 2.086), (0.0225, 2.096)], m, seg=20), "greenthread"))
    # a torch bulb in its socket, tied to the needle
    b = V(-0.085, 0.085, 1.665)
    socket = lathe("socket", [(0, 0.0), (0.016, 0.002), (0.022, 0.012), (0.034, 0.016)] + [(0.034 + 0.004 * (i % 2), 0.020 + i * 0.0085) for i in range(8)] + [(0.041, 0.090), (0.034, 0.096)], lib("brass"), seg=22, smooth=30)
    parts.append(move(socket, at(*(b - V(0, 0, 0.082)))))
    arm = [(-0.052, 0.052, 1.610), (-0.030, 0.030, 1.620), (-0.018, 0.018, 1.620)]
    parts.append(tube("bracket", arm, 0.008, lib("brass"), seg=6))
    for i in range(4):
        parts.append(tube("tie", [(0.028 * math.cos(a), 0.028 * math.sin(a), 1.606 + i * 0.011) for a in np.linspace(0, 2 * math.pi, 13)[:-1]], 0.0058, lib("brass"), seg=5, closed=True))
    flex = [(-0.085, 0.085, 1.584), (-0.090, 0.080, 1.540), (-0.040, 0.050, 1.490)]
    for i in range(1, 25):
        a, z = math.radians(135) + i * math.pi / 3.2, 1.465 - i * 0.052
        flex.append((0.0325 * math.cos(a), 0.0325 * math.sin(a), z))
    flex += [(0.05, 0.03, 0.150), (0.120, 0.045, 0.078), (0.235, 0.060, 0.074), (0.330, 0.050, 0.030), (0.400, 0.000, 0.0115), (0.440, -0.120, 0.0105), (0.4650, -0.300, 0.0105)]
    parts.append(paint(tube("flex", spline(flex, 98), 0.0098, m, seg=5), "greenthread"))
    lamp = [move(o, at(X, Y, 0, rz=0.35)) for o in parts]
    glass = spline([(0.031, 0.088), (0.034, 0.100), (0.050, 0.122), (0.058, 0.150), (0.053, 0.178), (0.034, 0.200), (0.0, 0.208)], 11).tolist()
    glass[-1][0] = 0.0
    bulb = lathe("bulb", glass, mat("nook_bulb", "#ffd9a0", rough=0.2, emit="#ffb45e", emit_strength=7.0), seg=32, smooth=180)
    move(bulb, at(X, Y, 0, rz=0.35) @ at(*(b - V(0, 0, 0.082))))
    c = at(X, Y, 0, rz=0.35) @ Vector(b)
    glow(join("G_lamp", [bulb], origin=(c.x, c.y, c.z + 0.07)), hit="chair")
    return static(join("S_lamp", lamp), hit="chair")


# ---------------------------------------------------------------- the candy-cane coat stand


def build_coat_stand():
    m, parts = m_set(), []
    X, Y = -3.45, -3.60
    # path of the cane, evenly spaced so that the stripes tile
    r0, R, zc = 0.100, 0.275, 2.025
    step = 2 * math.pi * r0 / 10
    dirx = V(math.cos(math.radians(-50)), math.sin(math.radians(-50)), 0)
    length_up, length_arc = zc - 0.12, math.radians(202) * R
    n = int((length_up + length_arc) / step)
    path = []
    for i in range(n + 1):
        s = i * step
        if s < length_up:
            path.append(V(0, 0, 0.12 + s))
        else:
            a = (s - length_up) / R
            path.append(dirx * (R - R * math.cos(a)) + V(0, 0, zc + R * math.sin(a)))
    end = path[-1]
    d = unit(path[-1] - path[-2])
    dome = [math.radians(a) for a in (24, 46, 66, 82, 90)]
    path += [end + d * (r0 * 0.60 * math.sin(a)) for a in dome]
    taper = lambda i: math.cos(dome[i - n - 1]) if i > n else 1.0
    radius = lambda t: max(1e-4, r0 * (1 - 0.05 * math.sin(t * 17) * 0.3) * taper(round(t * (len(path) - 1))))
    cane = tube("cane", path, radius, m, seg=20, uv=1.0, caps=False)
    refit(cane, lambda u, v: (u / (2 * math.pi * r0), v))
    tile_into(cane, "candy")
    me = cane.data
    # chips: small conchoidal breaks that show the plain white sugar inside
    chips = [(0.70, 0.55, 0.080), (1.12, 1.45, 0.066), (1.62, 0.05, 0.072), (1.90, 1.15, 0.084), (0.92, -0.35, 0.056)]
    balls = [(V(0, 0, z) + V(math.cos(a), math.sin(a), 0) * (r0 + rr * 0.62), rr) for z, a, rr in chips]
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.pointmerge(bm, verts=[v for v in bm.verts if (v.co - Vector(path[-1])).length < 1e-3], merge_co=Vector(path[-1]))
    for _ in range(1):
        close = {e for f in bm.faces if any((V(*f.calc_center_median()) - c) @ (V(*f.calc_center_median()) - c) < (rr * 1.12) ** 2 for c, rr in balls) for e in f.edges}
        bmesh.ops.subdivide_edges(bm, edges=list(close), cuts=2, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    hit = set()
    for v in bm.verts:
        for c, rr in balls:
            q = V(*v.co) - c
            far = np.linalg.norm(q)
            if far < rr:
                v.co = Vector(c + q / far * (rr + 0.006 * mnoise.noise(v.co * 40)))
                hit.add(v)
    lay = bm.loops.layers.uv.active
    for f in bm.faces:
        if sum(v in hit for v in f.verts) >= 3:
            for l in f.loops:
                l[lay].uv = cell("candy", 0.30 + 0.02 * random.random(), 0.255 + 0.02 * random.random())
    bm.to_mesh(me)
    bm.free()
    parts.append(shade(cane, 32))
    # a gumdrop rolled in sugar holds it up
    prof = [(0, 0.0), (0.330, 0.0), (0.372, 0.018), (0.390, 0.060), (0.378, 0.130), (0.345, 0.220), (0.300, 0.305), (0.245, 0.372), (0.185, 0.410), (0.135, 0.418), (0.108, 0.405), (0.098, 0.380)]
    lump = lambda a, r, z: r * (1 + 0.020 * mnoise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, z * 4)))) + 0.006 * mnoise.noise(Vector((math.cos(a) * 9, math.sin(a) * 9, z * 25))) * (0.02 < z)
    fine = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(prof[1:], prof[2:]) for t in (0, 0.5)] + [prof[-1]]
    drop = lathe("gumdrop", spline(fine, 25).tolist(), m, seg=39, wobble=lump, smooth=180)
    refit(drop, lambda u, v: (u * 39, v))
    lay = uv_layer(drop)
    for p in drop.data.polygons:
        for li in p.loop_indices:
            u, v = lay.data[li].uv
            lay.data[li].uv = (u / 13, v / 0.80)
    parts.append(tile_into(drop, "sugar"))
    for i in range(6):  # sugar that fell off
        a, q = random.uniform(-0.6, 2.4), random.uniform(0.41, 0.60)
        s = random.uniform(0.012, 0.022)
        parts.append(paint(box("grain", (s, s * 0.9, s * 0.8), m, loc=(q * math.cos(a), q * math.sin(a), s * 0.4), rot=(0, 0, random.random() * 3), bevel=0.002, seg=1), "sugarwhite"))

    # two dressmaker's pins as pegs
    def pin(z, ang, tilt, colour, L=0.30):
        dd = unit(V(math.cos(ang), math.sin(ang), tilt))
        a = V(0, 0, z) + dd * 0.06
        b = V(0, 0, z) + dd * (0.10 + L)
        parts.append(paint(tube("pin", [a, b], 0.0110, m, seg=8), "steel"))
        parts.append(paint(ball("pearl", 0.048, m, loc=tuple(b + dd * 0.03), seg=16, rings=9), colour))
        return b, dd

    b1, d1 = pin(1.52, math.radians(48), 0.30, "pearlred", 0.26)
    b2, d2 = pin(1.27, math.radians(-12), 0.26, "pearl", 0.22)

    # an acorn cap as a hat, hung on the first pin
    out = [(0.010, 0.128), (0.060, 0.122), (0.115, 0.098), (0.152, 0.058), (0.168, 0.012), (0.166, -0.022), (0.158, -0.034)]
    hat = lathe("acorn", spline(out, 11).tolist()[::-1], m, seg=42, smooth=180)
    L = sum(math.dist(a, b) for a, b in zip(out, out[1:]))
    refit(hat, lambda u, v: (u * 3, 0.998 * (1 - v / L * 0.98)))
    hat = tile_into(hat, "acorn", (1, 1))
    inner = paint(lathe("lining", [(0.158, -0.034), (0.148, -0.030), (0.146, 0.004), (0.128, 0.050), (0.090, 0.090), (0.0, 0.108)], m, seg=32, smooth=60), "twig")
    stalk = paint(tube("stalk", spline([(0, 0, 0.118), (0.004, 0.002, 0.150), (0.020, 0.006, 0.182), (0.046, 0.010, 0.204)], 9), lambda t: 0.0165 - 0.004 * math.sin(t * 3.1) + 0.004 * (t > 0.85), m, seg=8), "twig")
    band = [(0.163 * math.cos(a), 0.163 * math.sin(a), 0.002) for a in np.linspace(0, 2 * math.pi, 33)[:-1]]
    band = paint(tube("hatband", band, 0.0085, m, seg=6, closed=True), "redthread")
    # it hangs by its rim: opening towards the stand, tipped forward
    axis = unit(V(d1[0], d1[1], 0.55))
    turn = Vector(axis).to_track_quat("Z", "Y").to_matrix().to_4x4()
    seat = b1 + d1 * 0.008 - V(0, 0, 0.076)
    parts += [move(o, Matrix.Translation(seat) @ turn) for o in (hat, inner, stalk, band)]

    # the scarf hangs over the crook
    def solid(p):
        pts = np.array(path[int(length_up / step) - 26:-len(dome)])
        d = np.full(p.shape[:-1], 9.0)
        for a, b in zip(pts[::2], pts[2::2]):
            d = np.minimum(d, cone(p, a, b, r0, r0))
        return d

    side = V(-dirx[1], dirx[0], 0)
    crest = dirx * (R * 0.92) + V(0, 0, zc + R + r0 + 0.02)
    W, H = 0.235, 1.52
    P = drape(8, 52, lambda u, v: tuple(crest + dirx * (u - 0.5) * W + side * (v - 0.545) * H + V(0, 0, 0.0)), solid, gap=0.014, steps=420, stiff=0.10, gravity=0.0016, friction=0.92)
    P = P + side * 0.0
    knit = lib("knit_cream")
    scarf = cloth_mesh("scarf", P, 0.026, knit, lambda u, v: (u * 0.42, v * H / 0.56), tuck=0.05)
    # stripes: the red and green rows of the scarf use the other wools
    for o_mat in (lib("knit_red"), lib("knit_green")):
        scarf.data.materials.append(o_mat)
    lay = uv_layer(scarf)
    for p in scarf.data.polygons:
        v = sum(lay.data[i].uv[1] for i in p.loop_indices) / len(p.loop_indices) * 0.56 / H
        e = min(v, 1 - v)
        p.material_index = 1 if 0.055 < e < 0.13 or 0.205 < e < 0.225 else 2 if 0.15 < e < 0.185 else 0
    parts.append(scarf)
    for row, s in ((0, -1), (-1, 1)):
        edge = P[row]
        for i in range(9):
            a = edge[i] - V(0, 0, 0.0) - grid_normals(P)[row, i] * 0.012
            w = V(random.uniform(-0.010, 0.010), random.uniform(-0.010, 0.010), 0)
            parts.append(paint(tube("fringe", [a + V(0, 0, 0.012), a - V(0, 0, 0.035) + w * 0.4, a - V(0, 0, random.uniform(0.095, 0.120)) + w], lambda t: 0.0100 + 0.0035 * t, m, seg=5), "cream" if i % 2 else "redthread"))

    # a cocktail parasol, furled, stuck into the gumdrop
    foot, lean_ = V(-0.090, 0.230, 0.330), unit(V(-0.055, 0.125, 1.0))
    H = 1.44
    turn = Vector(lean_).to_track_quat("Z", "Y").to_matrix().to_4x4()
    bits = [lathe("stick", [(0.0175, -0.10), (0.0175, H - 0.03), (0.012, H), (0, H + 0.008)], lib("birch"), seg=10, uv=(0.1, 1.2), smooth=50)]
    n, rows = 48, 11
    verts, uvs, faces = [], [], []
    for j in range(rows + 1):
        t = j / rows
        for i in range(n):
            a = 2 * math.pi * i / n + 0.55 * t
            fold = 0.5 + 0.5 * math.cos(a * 12 - 0.55 * t * 12)
            r = 0.019 + (0.018 + 0.075 * t ** 0.85) * (0.62 + 0.38 * fold) * (1 - 0.28 * math.exp(-((t - 0.60) / 0.07) ** 2))
            verts.append((r * math.cos(a), r * math.sin(a), H - 0.045 - 0.70 * t))
            q = 2 * math.pi * i / n
            uvs.append(printed("parasol", 0.5 + 0.488 * (0.05 + 0.95 * t) * math.cos(q), 0.5 + 0.488 * (0.05 + 0.95 * t) * math.sin(q)))
    for j in range(rows):
        for i in range(n):
            k = (i + 1) % n
            faces.append((j * n + i, (j + 1) * n + i, (j + 1) * n + k, j * n + k))
    base = len(verts)
    verts.append((0, 0, H - 0.70))
    uvs.append(printed("parasol", 0.5, 0.06))
    faces += [(rows * n + i, base, rows * n + (i + 1) % n) for i in range(n)]
    bits.append(mesh("furled", verts, faces, m_print(), uvs=uvs, smooth=30))
    zt = H - 0.045 - 0.70 * 0.60
    for q in range(3):
        bits.append(paint(tube("tie", [(0.0640 * math.cos(a), 0.0640 * math.sin(a), zt - 0.012 + q * 0.012) for a in np.linspace(0, 2 * math.pi, 17)[:-1]], 0.0065, m, seg=4, closed=True), "gold"))
    bits.append(paint(lathe("cap", [(0.040, H - 0.075), (0.044, H - 0.050), (0.030, H - 0.022), (0.0175, H - 0.014)], m, seg=16), "greenthread"))
    parts += [move(o, Matrix.Translation(foot) @ turn) for o in bits]
    return static(join("S_coat_stand", [move(o, at(X, Y, 0)) for o in parts]), hit="cane")


# ---------------------------------------------------------------- south wall, left of the door: the postcard


def build_postcard():
    W, H = 2.10, 1.40
    P = np.zeros((11, 17, 3))
    for j in range(11):
        for i in range(17):
            u, v = i / 16, j / 10
            curl = 0.085 * (1 - v) ** 2.4 + 0.075 * (1 - v) ** 3 * abs(2 * u - 1) ** 2.2 + 0.045 * v ** 4 * abs(2 * u - 1) ** 3
            bow = 0.010 * math.sin(math.pi * v)
            P[j, i] = ((0.5 - u) * W, 0.010 + curl + bow, (v - 0.5) * H + 0.004 * curl)
    card = cloth_mesh("card", P, 0.014, label("nook_postcard", rough=0.78), lambda u, v: (0.003 + 0.994 * u, 0.003 + 0.994 * v), tuck=0.05)
    tack = lathe("tack", [(0.012, 0.0), (0.082, 0.002), (0.090, 0.007), (0.088, 0.013), (0.070, 0.026), (0.040, 0.036), (0, 0.040)], lib("brass"), seg=32, uv=(1, 0.5), smooth=50)
    move(tack, at(0.31, 0.024, H / 2 - 0.110) @ Matrix.Rotation(math.radians(-90 + 4), 4, "X"))
    m = at(2.18, -4.2, 1.92) @ Matrix.Rotation(math.radians(1.6), 4, "Y")
    return static(join("S_postcard", [move(o, m) for o in (card, tack)]), hit="postcard")


# ---------------------------------------------------------------- south wall, right of the door: luggage


def matchbox(name, L, W, H, out=0.045):
    """A matchbox suitcase lying flat: x = length, label up. The drawer stands out a little at +x."""
    m, parts = m_print(), []
    o = box("sleeve", (L, W, H), m, bevel=0.008, seg=2)

    def uv(c, n):
        if abs(n.z) > 0.6:
            return printed(name, min(max(0.5 + c.x / L, 0.004), 0.996), min(max(0.5 + c.y / W, 0.004), 0.996))
        if abs(n.y) > 0.6:
            return printed("striker", min(max(0.5 + c.x / 1.06, 0.004), 0.996), min(max(0.5 + c.z / H, 0.01), 0.99))
        return printed("grey", 0.5 + c.y / W * 0.8, 0.5 + c.z / H * 0.6)

    parts.append(planar(o, uv))
    d = box("drawer", (L, W - 0.030, H - 0.030), m, loc=(out, 0, 0), bevel=0.007, seg=1)
    parts.append(planar(d, lambda c, n: printed("drawer", 0.5 + c.y / W * 0.98, 0.5 + c.z / H * 0.85) if abs(n.x) > 0.6 else printed("card", 0.5 + c.x / L * 0.9, 0.5 + (c.y if abs(n.z) > 0.6 else c.z) / W * 0.8)))
    return parts


def strap(x, W, H, colour, r=0.0085, n=3):
    """Thread wound n times round a box at x."""
    parts = []
    for k in range(n):
        o = (k - (n - 1) / 2) * r * 1.9
        g, b = r * 0.8, 0.012
        w, h = W / 2 + g, H / 2 + g
        loop = [(x + o, w, -h + b), (x + o, w, h - b), (x + o, w - b, h), (x + o, -w + b, h), (x + o, -w, h - b), (x + o, -w, -h + b), (x + o, -w + b, -h), (x + o, w - b, -h)]
        parts.append(paint(tube("strap", loop, r, m_set(), seg=5, closed=True), colour))
    return parts


def grip(x0, x1, y, z, nrm, colour, rise=0.085):
    """A cord handle between two points on a box edge."""
    a, b, k = V(x0, y, z), V(x1, y, z), V(*nrm)
    pts = [a - k * 0.01, a + k * 0.015, a + k * rise * 0.75 + (b - a) * 0.10, (a + b) / 2 + k * rise, b + k * rise * 0.75 - (b - a) * 0.10, b + k * 0.015, b - k * 0.01]
    o = tube("grip", spline(pts, 22), 0.0165, m_set(), seg=8)
    refit(o, lambda u, v: (v, u / 0.30))
    parts = [tile_into(o, "thread")] if colour == "thread" else [paint(o, colour)]
    for p in (a, b):
        q = Vector(k).to_track_quat("Z", "Y").to_matrix().to_4x4()
        parts.append(move(lathe("stud", [(0.030, 0), (0.031, 0.006), (0.024, 0.013), (0, 0.015)], lib("brass"), seg=14), Matrix.Translation(p) @ q))
    return parts


KNIGHT = [(0.250, 0.400), (0.286, 0.490), (0.278, 0.590), (0.222, 0.690), (0.160, 0.765), (0.128, 0.822), (0.142, 0.862), (0.205, 0.866), (0.285, 0.838), (0.352, 0.822), (0.402, 0.838), (0.430, 0.880), (0.436, 0.935), (0.412, 0.985),
          (0.352, 1.034), (0.288, 1.096), (0.236, 1.170), (0.190, 1.230), (0.128, 1.262), (0.040, 1.268), (-0.060, 1.244), (-0.160, 1.180), (-0.236, 1.075), (-0.280, 0.940), (-0.298, 0.780), (-0.294, 0.600), (-0.262, 0.400)]


def build_knight():
    """A Staunton knight: turned foot, carved head. Local: nose towards +x."""
    wood = m_set()
    grain = lambda o: tile_into(solid_wood(o, 1.0, 1.10, 0.55), "boxwood")
    prof = [(0, 0.012), (0.425, 0.012), (0.442, 0.026), (0.446, 0.056), (0.438, 0.084), (0.404, 0.098), (0.398, 0.114)]
    prof += arc_pts(0.382, 0.142, 0.027, -70, 80, 3) + [(0.374, 0.170), (0.370, 0.180), (0.330, 0.206), (0.302, 0.244), (0.288, 0.292), (0.288, 0.322)]
    prof += arc_pts(0.294, 0.348, 0.027, -70, 75, 3) + [(0.288, 0.380), (0.284, 0.402), (0.27, 0.4055), (0, 0.4055)]
    foot = lathe("foot", prof, wood, seg=40, smooth=30)
    grain(foot)
    pad = lathe("pad", [(0, 0), (0.415, 0), (0.418, 0.012), (0.40, 0.013)], lib("felt", "#4f9a72"), seg=24, uv=(3, 0.6))
    poly = spline(KNIGHT, 80)[:, :2]
    A, B = poly, np.roll(poly, -1, 0)
    crest = spline([(0.120, 1.262), (0.0, 1.262), (-0.110, 1.215), (-0.212, 1.105), (-0.268, 0.960), (-0.292, 0.790), (-0.290, 0.620), (-0.262, 0.430)], 60)
    clen = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(crest, axis=0), axis=1))])

    def flat(q):  # signed distance to the side view
        e = B - A
        w = q[:, None] - A
        t = np.clip((w * e).sum(-1) / (e * e).sum(-1), 0, 1)
        d = np.linalg.norm(w - e * t[..., None], axis=-1).min(1)
        up = (A[:, 1] <= q[:, None, 1]) & (B[:, 1] > q[:, None, 1])
        dn = (A[:, 1] > q[:, None, 1]) & (B[:, 1] <= q[:, None, 1])
        cr = e[:, 0] * w[..., 1] - e[:, 1] * w[..., 0]
        inside = ((up & (cr > 0)).sum(1) - (dn & (cr < 0)).sum(1)) != 0
        return np.where(inside, -d, d)

    def f(p):
        x, y, z = p[:, 0], np.abs(p[:, 1]), p[:, 2]
        q = np.stack([x, y, z], -1)
        d2 = flat(np.stack([x, z], -1))
        st = lambda a, b, v: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
        w = 0.215 - 0.100 * st(0.42, 0.86, z) - 0.020 * st(0.90, 1.22, z)  # the neck narrows upwards
        w = w - 0.028 * st(0.18, 0.40, x) * st(0.76, 0.84, z)  # ... and towards the nose
        d = smax(d2, y - w, 0.075)
        # cheek, muzzle, brow and the hollow between them
        d = smin(d, ell(q, (0.108, 0.060, 0.962), (0.122, 0.082, 0.118)), 0.014)
        d = smin(d, ell(q, (0.370, 0.034, 0.915), (0.074, 0.062, 0.074)), 0.030)
        d = smax(d, -ell(q, (0.268, 0.142, 0.985), (0.075, 0.046, 0.060)), 0.030)
        d = smin(d, cone(q, (0.150, 0.082, 1.165), (0.292, 0.070, 1.092), 0.018, 0.011), 0.018)
        d = smax(d, -ell(q, (0.226, 0.132, 1.084), (0.056, 0.042, 0.040)), 0.010)
        d = smin(d, ell(q, (0.224, 0.086, 1.084), (0.0350, 0.0330, 0.0265)), 0.002)
        d = smax(d, -cone(q, (0.180, 0.117, 1.066), (0.262, 0.112, 1.066), 0.0060, 0.0060), 0.003)  # lower lid
        d = smax(d, -ell(q, (0.404, 0.092, 0.942), (0.029, 0.030, 0.018)), 0.006)  # nostril
        d = smax(d, -cone(q, (0.292, 0.104, 0.886), (0.470, 0.070, 0.876), 0.012, 0.014), 0.006)  # mouth
        d = smax(d, -cone(q, (0.450, -0.1, 0.876), (0.450, 0.1, 0.876), 0.014, 0.014), 0.006)
        # the mane: a raised band with deep carved locks, sweeping back and down
        dd = np.linalg.norm(np.stack([x, z], -1)[:, None] - crest[None], axis=-1)
        k = dd.argmin(1)
        near = dd[np.arange(len(p)), k]
        phase = clen[k] * 7.6 + near * 3.4 - 1.6 * near ** 2 / 0.13
        saw = phase - np.floor(phase)
        lock = np.clip(1 - np.minimum(saw / 0.16, (1 - saw) / 0.42), 0, 1) ** 1.3
        edge = 0.128 + 0.026 * np.sin(phase * 2 * np.pi + 0.8)
        band = (1 - st(-0.012, 0.012, near - edge)) * st(0.40, 0.45, z)
        d = d - 0.021 * band + 0.028 * band * lock
        ear = cone(q, (0.056, 0.058, 1.235), (0.118, 0.072, 1.378), 0.054, 0.013)
        ear = smax(ear, -cone(q, (0.122, 0.092, 1.268), (0.146, 0.090, 1.360), 0.030, 0.008), 0.006)
        d = smin(d, ear, 0.016)
        d = smin(d, cone(q, (0.110, 0.0, 1.262), (0.236, 0.012, 1.150), 0.026, 0.007), 0.014)  # forelock
        base = np.hypot(p[:, 0], p[:, 1]) - 0.258 - 0.55 * np.clip(z - 0.44, 0, 1)  # it grows out of the round collar
        return smax(smax(d, base, 0.05), 0.394 - z, 0.01)

    def size(p):
        q = np.stack([p[:, 0], np.abs(p[:, 1]), p[:, 2]], -1)
        fine = np.minimum.reduce([np.linalg.norm(q - V(0.224, 0.10, 1.085), axis=1) - 0.055, np.linalg.norm(q - V(0.400, 0.08, 0.915), axis=1) - 0.055, np.linalg.norm(q - V(0.10, 0.07, 1.33), axis=1) - 0.075])
        mane = np.clip((-p[:, 0] - 0.10) / 0.06, 0, 1)
        return 0.0150 + 0.0195 * np.clip(fine / 0.08, 0, 1) - 0.006 * mane + 0.016 * np.clip((0.85 - p[:, 2]) / 0.25, 0, 1) * (1 - mane)

    head = sculpt("horse", f, (-0.38, -0.30, 0.396), (0.50, 0.30, 1.42), size, wood, start=0.0105, rounds=6, cut=lambda c: c[:, 2] < 0.399, smooth=75)
    grain(head)
    return [foot, pad, head]


def build_luggage():
    m, parts = m_set(), []
    # A lies flat, B stands on it, C leans against them
    A = matchbox("box1", 1.06, 0.70, 0.30)
    A += strap(-0.30, 0.70, 0.30, "gold") + strap(0.30, 0.70, 0.30, "gold") + grip(-0.13, 0.13, -0.352, 0.02, (0, -1, 0.0), "thread", 0.075)
    parts += [move(o, at(-2.640, -3.640, 0.158, rz=math.radians(90))) for o in A]
    B_ = matchbox("box2", 0.92, 0.60, 0.25, 0.030)
    B_ += strap(-0.350, 0.60, 0.25, "redthread") + strap(0.350, 0.60, 0.25, "redthread") + grip(-0.12, 0.12, 0.302, 0.0, (0, 1, 0), "thread", 0.085)
    stand = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # length -> y, width -> z, label -> +x
    parts += [move(o, at(-2.815, -3.655, 0.317 + 0.307, rz=math.radians(-6), ry=math.radians(0)) @ stand) for o in B_]
    C_ = matchbox("box3", 0.74, 0.4825, 0.19, 0.014)
    C_ += strap(-0.305, 0.4825, 0.19, "greenthread", 0.0075) + strap(0.305, 0.4825, 0.19, "greenthread", 0.0075) + grip(-0.095, 0.095, 0.243, 0.0, (0, 1, 0), "thread", 0.070)
    face = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # label -> +y
    parts += [move(o, at(-2.660, -2.925, 0.268, rx=math.radians(15), rz=math.radians(-7)) @ face) for o in C_]
    # the tag on B's handle, hanging over the label
    P = np.array([[((u - 0.5) * 0.300, 0.010 * math.sin(3 * u), (v - 0.5) * 0.155) for u in np.linspace(0, 1, 5)] for v in (0, 0.5, 1)])
    tag = cloth_mesh("tag", P, 0.006, m_print(), lambda u, v: printed("tag", u, v), tuck=0.01)
    hang = at(-2.652, -3.445, 0.755, rz=math.radians(84)) @ Matrix.Rotation(math.radians(80), 4, "Y")
    parts.append(move(tag, hang))
    hole = hang @ Vector((-0.119, 0.004, 0))
    cord = [(-2.812, -3.585, 1.002), (-2.775, -3.545, 0.985), (-2.690, -3.490, 0.945), tuple(hole + Vector((0.010, 0, 0.012))), tuple(hole + Vector((-0.006, 0, -0.004)))]
    parts.append(paint(tube("cord", spline(cord, 14), 0.0060, m, seg=5), "cream"))

    # a tin whistle on the lower case, its lanyard hanging over the edge
    side = arc_pts(0, 0.135, 0.135, 150, 372, 24)
    prof = [(x, z) for x, z in side] + [(0.150, 0.158), (0.395, 0.172), (0.402, 0.180), (0.402, 0.232), (0.395, 0.240), (0.165, 0.266), (0.160, 0.222), (0.118, 0.214), (0.106, 0.268), (0.0, 0.270), (-0.070, 0.252)]
    w = paint(shade(outline("whistle", prof, 0.165, m, loc=(0, -0.0825, 0), bevel=0.009, seg=2, uv=1.0), 48), "pearlred")
    bits = [move(w, Matrix())]
    for y in (-0.0835, 0.0835):
        for r in (0.108, 0.030):
            bits.append(tube("bead", [(r * math.cos(a), y, 0.135 + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 21 if r > 0.05 else 11)[:-1]], 0.0055, lib("brass"), seg=4, closed=True))
    bits.append(tube("ring", [(-0.158 + 0.034 * math.cos(a), 0.034 * math.sin(a), 0.150) for a in np.linspace(0, 2 * math.pi, 17)[:-1]], 0.0075, lib("brass"), seg=6, closed=True))
    place = at(-1.655, -2.880, 0.0, rz=math.radians(-58))
    parts += [move(o, place) for o in bits]
    q = place @ Vector((-0.190, 0, 0.150))
    e, sd = V(-0.530, 0.848, 0), V(-0.848, -0.530, 0)  # away from the ring, and sideways
    run = [(0, 0, 0.150), (0.030, -0.004, 0.128), (0.066, -0.010, 0.056), (0.115, -0.016, 0.0095), (0.200, -0.010, 0.0095), (0.300, 0.030, 0.0095), (0.352, 0.120, 0.0095), (0.320, 0.220, 0.0095), (0.232, 0.262, 0.0095), (0.160, 0.212, 0.0095),
           (0.148, 0.130, 0.0095), (0.118, 0.062, 0.0095), (0.070, 0.022, 0.050), (0.032, 0.006, 0.122), (0.002, 0.002, 0.146)]
    lan = [tuple(V(q.x, q.y, 0) + e * a + sd * c + V(0, 0, z)) for a, c, z in run]
    parts.append(paint(tube("lanyard", spline(lan, 58), 0.0090, m, seg=5), "greenthread"))

    # the knight
    parts += [move(o, at(-1.850, -3.640, 0, rz=math.radians(-22))) for o in build_knight()]

    # a jigsaw piece against the wall
    def side_pts(a, b, knob):
        a, b = V(*a), V(*b)
        t = b - a
        nn = V(t[1], -t[0])
        if not knob:
            return [tuple(a)]
        at_ = lambda u, h: tuple(a + t * u + nn * h * knob)
        out = [tuple(a), at_(0.20, 0.0), at_(0.36, 0.018), at_(0.413, 0.035), at_(0.425, 0.065)]
        out += [at_(0.5 + 0.115 * math.cos(math.radians(g)), 0.155 + 0.115 * math.sin(math.radians(g))) for g in np.linspace(222, -42, 13)]
        return out + [at_(0.575, 0.065), at_(0.587, 0.035), at_(0.64, 0.018), at_(0.80, 0.0)]

    s = 0.40
    c = [(-s / 2, 0), (s / 2, 0), (s / 2, s), (-s / 2, s)]
    pts = side_pts(c[0], c[1], -1) + side_pts(c[1], c[2], 1) + side_pts(c[2], c[3], 1) + side_pts(c[3], c[0], -1)
    j = outline("jigsaw", pts, 0.042, m_print(), bevel=0.007, seg=1)
    planar(j, lambda co, n: printed("jigsaw", (co.x + 0.21) / 0.52, (co.z + 0.01) / 0.52) if n.y < -0.35 else printed("grey", 0.5 + co.x, 0.3 + co.z))
    parts.append(move(j, at(-1.300, -4.015, 0.003, rz=math.radians(180 + 5), rx=math.radians(-14))))

    # the marble
    g = ball("marble", 0.185, m, seg=36, rings=18)
    refit(g, lambda u, v: cell("marble", u, min(1, v / (math.pi * 0.185))))
    parts.append(move(g, at(-2.120, -3.060, 0.185) @ Matrix.Rotation(1.1, 4, "X") @ Matrix.Rotation(0.6, 4, "Z")))
    return static(join("S_luggage", parts), hit="luggage")


# ---------------------------------------------------------------- all of it


def build():
    random.seed(51)
    build_mouse()
    build_cradle()
    build_base()
    build_chair()
    build_table()
    build_lamp()
    build_coat_stand()
    build_postcard()
    build_luggage()
    if any("preview.py" in a for a in sys.argv):
        preview_fur()
