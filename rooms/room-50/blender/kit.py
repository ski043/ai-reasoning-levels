"""
A small modelling toolkit on top of Blender.

Shapes are built as plain numpy geometry (`Geo`), so every piece of the room is
written down as numbers and can be rebuilt from nothing. `add` turns a shape into
a Blender object that Cycles can light and the exporter can write out.

Units are metres. X points right, Y points from the door to the window, Z up.
"""
import hashlib
import inspect
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

TAU = math.tau
FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "node_modules", "@fontsource", "goudy-bookletter-1911", "files", "goudy-bookletter-1911-latin-400-normal.woff")
rng = np.random.default_rng(2512)


# ---------------------------------------------------------------- transforms

def move(x=0.0, y=0.0, z=0.0):
    m = np.eye(4)
    m[:3, 3] = (x, y, z)
    return m


def rot(axis, degrees):
    a = math.radians(degrees)
    c, s = math.cos(a), math.sin(a)
    m = np.eye(4)
    i, j = {"x": (1, 2), "y": (2, 0), "z": (0, 1)}[axis]
    m[i, i], m[i, j], m[j, i], m[j, j] = c, -s, s, c
    return m


def scale(x, y=None, z=None):
    y = x if y is None else y
    z = x if z is None else z
    return np.diag([x, y, z, 1.0])


def frame(origin, x, y, z):
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, y, z, origin
    return m


def look(origin, forward, up=(0, 0, 1)):
    """A frame whose Z axis points along `forward`."""
    z = unit(np.asarray(forward, float))
    x = np.cross(up, z)
    if np.linalg.norm(x) < 1e-6:
        x = np.cross((0, 1, 0), z)
    x = unit(x)
    return frame(origin, x, np.cross(z, x), z)


def unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.where(n == 0, 1, n)


# ------------------------------------------------------------------ geometry

class Geo:
    """Vertices, faces of any size, and one UV pair per face corner (in metres)."""

    def __init__(self, v, f, uv=None):
        self.v = np.asarray(v, float).reshape(-1, 3)
        self.f = [tuple(int(i) for i in face) for face in f]
        self.uv = None if uv is None else np.asarray(uv, float).reshape(-1, 2)

    def at(self, *matrices):
        m = np.eye(4)
        for step in matrices:
            m = m @ step
        v = self.v @ m[:3, :3].T + m[:3, 3]
        f = self.f
        uv = self.uv
        if np.linalg.det(m[:3, :3]) < 0:  # mirrored: turn the faces back around
            f = [face[::-1] for face in f]
            if uv is not None:
                out, i = [], 0
                for face in self.f:
                    out.append(uv[i:i + len(face)][::-1])
                    i += len(face)
                uv = np.concatenate(out)
        return Geo(v, f, uv)

    def warp(self, fn):
        return Geo(fn(self.v.copy()), self.f, self.uv)

    def with_uv(self, uv):
        return Geo(self.v, self.f, uv)

    def scale_uv(self, u, v=None):
        return Geo(self.v, self.f, self.uv * (u, u if v is None else v))

    def shift_uv(self, u, v):
        return Geo(self.v, self.f, self.uv + (u, v))

    @staticmethod
    def join(parts):
        parts = [p for p in parts if p is not None and len(p.f)]
        v, f, uv, n = [], [], [], 0
        for p in parts:
            q = p if p.uv is not None else uv_box(p)
            v.append(q.v)
            f.extend(tuple(i + n for i in face) for face in q.f)
            uv.append(q.uv)
            n += len(q.v)
        return Geo(np.concatenate(v), f, np.concatenate(uv))

    def __add__(self, other):
        return Geo.join([self, other])

    def bmesh(self):
        bm = bmesh.new()
        vs = [bm.verts.new(p) for p in self.v]
        layer = bm.loops.layers.uv.new("uv")
        i = 0
        for face in self.f:
            try:
                bf = bm.faces.new([vs[k] for k in face])
                if self.uv is not None:
                    for loop, uv in zip(bf.loops, self.uv[i:i + len(face)]):
                        loop[layer].uv = uv
            except ValueError:
                pass  # the same face twice
            i += len(face)
        bm.normal_update()
        return bm

    @staticmethod
    def from_bmesh(bm, keep_uv=False):
        bm.verts.index_update()
        v = [tuple(p.co) for p in bm.verts]
        f = [tuple(p.index for p in face.verts) for face in bm.faces]
        uv = None
        if keep_uv:
            layer = bm.loops.layers.uv.active
            uv = [tuple(loop[layer].uv) for face in bm.faces for loop in face.loops]
        bm.free()
        return Geo(v, f, uv)


def corner_index(faces):
    sizes = np.fromiter((len(f) for f in faces), int, len(faces))
    flat = np.fromiter((i for f in faces for i in f), int, int(sizes.sum()))
    return sizes, flat


def face_normals(v, faces):
    """Newell normals, scaled by area."""
    sizes, flat = corner_index(faces)
    starts = np.concatenate([[0], np.cumsum(sizes)[:-1]])
    face_of = np.repeat(np.arange(len(faces)), sizes)
    nxt = np.arange(len(flat)) + 1
    nxt[starts + sizes - 1] = starts
    a, b = v[flat], v[flat[nxt]]
    c = np.cross(a, b)
    n = np.zeros((len(faces), 3))
    np.add.at(n, face_of, c * 0.5)
    return n


def uv_box(geo, grain="x", offset=None):
    """Projects each face along its main axis. U runs along the grain."""
    g = "xyz".index(grain)
    n = np.abs(face_normals(geo.v, geo.f))
    if offset is None:
        offset = rng.random(2) * 3
    uv = []
    for face, k in zip(geo.f, n.argmax(1)):
        a, b = [i for i in range(3) if i != k]
        if b == g:
            a, b = b, a
        p = geo.v[list(face)]
        uv.append(np.stack([p[:, a], p[:, b]], 1) + offset)
    return Geo(geo.v, geo.f, np.concatenate(uv) if uv else np.zeros((0, 2)))


# -------------------------------------------------------------------- shapes

def bevel(geo, width, segments=2, angle=30, keep_uv=False):
    if width <= 0:
        return geo
    bm = geo.bmesh()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    limit = math.radians(angle)
    edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > limit]
    bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type="OFFSET", segments=segments,
                    profile=0.5, affect="EDGES", clamp_overlap=True)
    return Geo.from_bmesh(bm, keep_uv)


def fine(geo, cuts, longer=0.05):
    """Splits long edges, so that light that is stored per corner has enough corners to be stored in."""
    bm = geo.bmesh()
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > longer], cuts=cuts, use_grid_fill=True)
    return Geo.from_bmesh(bm, True)


def box(sx, sy, sz, r=0.004, segments=2, grain=None):
    """A box standing on z = 0, centred on x and y."""
    x, y = sx / 2, sy / 2
    v = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0),
         (-x, -y, sz), (x, -y, sz), (x, y, sz), (-x, y, sz)]
    f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    g = bevel(Geo(v, f), min(r, 0.45 * min(sx, sy, sz)), segments)
    if grain is None:
        grain = "xyz"[int(np.argmax([sx, sy, sz]))]
    return uv_box(g, grain)


def surface(fn, nu, nv, u=(0, 1), v=(0, 1), wrap_u=False, wrap_v=False, uv=None):
    """The grid of points fn(u, v). `fn` takes and returns arrays."""
    us = np.linspace(u[0], u[1], nu + 1)
    vs = np.linspace(v[0], v[1], nv + 1)
    U, V = np.meshgrid(us, vs, indexing="ij")
    P = np.stack(np.broadcast_arrays(*fn(U, V)), -1).astype(float)
    return grid(P, wrap_u, wrap_v, None if uv is None else np.stack(np.broadcast_arrays(*uv(U, V)), -1))


def grid(P, wrap_u=False, wrap_v=False, uv=None):
    """Faces between neighbours in a (nu+1, nv+1, 3) array of points."""
    P = np.asarray(P, float)
    nu, nv = P.shape[0] - 1, P.shape[1] - 1
    mu, mv = nu + (0 if wrap_u else 1), nv + (0 if wrap_v else 1)
    idx = lambda i, j: (i % mu) * mv + (j % mv)
    v = P[:mu, :mv].reshape(-1, 3)
    if uv is None:  # arc length in both directions
        du = np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1)
        dv = np.linalg.norm(np.diff(P, axis=1), axis=2).mean(0)
        uu = np.concatenate([[0], np.cumsum(du)])
        vv = np.concatenate([[0], np.cumsum(dv)])
        uv = np.stack(np.meshgrid(uu, vv, indexing="ij"), -1)
    f, t = [], []
    for i in range(nu):
        for j in range(nv):
            quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            ids = [idx(*q) for q in quad]
            keep = [k for k in range(4) if ids[k] != ids[k - 1]]
            if len(keep) < 3:
                continue
            f.append([ids[k] for k in keep])
            t.extend(uv[quad[k]] for k in keep)
    return Geo(v, f, t)


def lathe(profile, seg=48, arc=360.0, uv_scale=1.0):
    """Turns (radius, height) points around Z. Points go from bottom to top on the outside."""
    p = np.asarray(profile, float)
    a = np.linspace(0, math.radians(arc), seg + 1)
    P = np.stack([np.outer(np.cos(a), p[:, 0]), np.outer(np.sin(a), p[:, 0]),
                  np.broadcast_to(p[:, 1], (seg + 1, len(p)))], -1)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    r = max(p[:, 0].max(), 1e-6)
    uv = np.stack(np.meshgrid(a * r, s, indexing="ij"), -1) * uv_scale
    g = grid(P, wrap_u=arc >= 360, uv=uv)
    # Collapse the poles, where the radius is zero.
    return clean(g)


def clean(geo, dist=1e-6):
    bm = geo.bmesh()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=dist)
    return Geo.from_bmesh(bm, True)


def frames(path, closed=False, up=None):
    """Tangent, side and up vectors along a path, without twisting."""
    p = np.asarray(path, float)
    if closed:
        t = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0))
    else:
        d = unit(np.diff(p, axis=0))
        t = unit(np.concatenate([d[:1], d[:-1] + d[1:], d[-1:]]))
    if up is not None:
        b = np.broadcast_to(unit(np.asarray(up, float)), t.shape)
        n = unit(np.cross(b, t))
        return t, n, np.cross(t, n)
    n0 = np.cross(t[0], (0, 0, 1))
    if np.linalg.norm(n0) < 1e-3:
        n0 = np.cross(t[0], (0, 1, 0))
    ns = [unit(n0)]
    for i in range(1, len(p)):
        n = ns[-1] - t[i] * np.dot(ns[-1], t[i])
        ns.append(unit(n))
    n = np.array(ns)
    if closed:  # spread the leftover twist over the whole loop
        end = ns[-1] - t[0] * np.dot(ns[-1], t[0])
        twist = math.atan2(np.dot(np.cross(unit(end), ns[0]), t[0]), np.dot(unit(end), ns[0]))
        a = np.linspace(0, twist, len(p), endpoint=False)[:, None]
        n = n * np.cos(a) + np.cross(t, n) * np.sin(a)
    return t, n, np.cross(t, n)


def tube(path, radius, seg=12, closed=False, caps=True, squash=1.0):
    """A round pipe along a path. The radius may change along the way."""
    p = np.asarray(path, float)
    r = np.broadcast_to(np.asarray(radius, float), len(p))
    _, n, b = frames(p, closed)
    a = np.linspace(0, TAU, seg + 1)
    ring = lambda k: p[k] + r[k] * (np.outer(np.cos(a), n[k]) + squash * np.outer(np.sin(a), b[k]))
    ids = list(range(len(p))) + ([0] if closed else [])
    P = np.stack([ring(k) for k in ids])[:, ::-1]
    g = grid(P, wrap_u=closed, wrap_v=True)
    if caps and not closed:
        g = clean_caps(g, len(p), seg)
    return g


def clean_caps(g, rows, seg):
    f = list(g.f) + [tuple(range(seg))[::-1], tuple((rows - 1) * seg + i for i in range(seg))]
    uv = [g.uv]
    for start in (0, (rows - 1) * seg):
        ring = g.v[start:start + seg]
        c = ring - ring.mean(0)
        e = unit(c[0])
        h = unit(np.cross(np.cross(c[0], c[seg // 4]), e))
        flat = np.stack([c @ e, c @ h], 1)
        uv.append(flat[::-1] if start == 0 else flat)
    return Geo(g.v, f, np.concatenate(uv))


def sweep(path, profile, up, closed=False, caps=True):
    """Pushes a closed 2D outline (side, up) along a path that lies in the plane across `up`."""
    p = np.asarray(path, float)
    q = np.asarray(profile, float)
    t, n, b = frames(p, closed, up)
    # Widen the outline at corners so that mitred joints keep their thickness.
    d = unit(np.roll(p, -1, 0) - p) if closed else unit(np.concatenate([np.diff(p, axis=0), p[-1:] - p[-2:-1]]))
    k = 1 / np.clip(np.einsum("ij,ij->i", d, t), 0.3, 1)
    ids = list(range(len(p))) + ([0] if closed else [])
    Q = np.concatenate([q, q[:1]])
    P = np.stack([p[i] + np.outer(Q[:, 0] * k[i], n[i]) + np.outer(Q[:, 1], b[i]) for i in ids])
    g = grid(P, wrap_u=closed, wrap_v=True)
    m = len(q)
    if caps and not closed:
        rows = len(p)
        f = list(g.f) + [tuple(range(m)), tuple((rows - 1) * m + i for i in range(m))[::-1]]
        uv = np.concatenate([g.uv, q, q[::-1]])
        g = Geo(g.v, f, uv)
    return outward(g)


def outward(geo):
    bm = geo.bmesh()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return Geo.from_bmesh(bm, True)


def plate(outline, depth, r=0.0, holes=(), segments=2, back=True):
    """Cuts a flat shape out of a sheet: XY outline, `depth` thick, front side up at z = depth."""
    curve = bpy.data.curves.new("plate", "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH" if back else "FRONT"
    curve.extrude = max(depth / 2 - r, 0)
    curve.bevel_depth = r
    curve.bevel_resolution = segments
    curve.offset = -r  # the rounding would otherwise grow the outline
    for ring in [outline, *holes]:
        s = curve.splines.new("POLY")
        s.points.add(len(ring) - 1)
        s.points.foreach_set("co", [c for p in ring for c in (p[0], p[1], 0, 1)])
        s.use_cyclic_u = True
    ob = bpy.data.objects.new("plate", curve)
    bpy.context.scene.collection.objects.link(ob)
    mesh = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    v = np.array([p.co for p in mesh.vertices]) + (0, 0, depth / 2)
    f = [tuple(p.vertices) for p in mesh.polygons]
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(curve)
    return uv_box(clean(uv_box(Geo(v, f), offset=(0, 0)), 1e-5), offset=(0, 0))


def letters(text, height, depth, r=0.0):
    """
    Raised letters cut from the typeface the whole hotel is set in. Returns one
    (shape, left, width) per character: the shape stands on its base line with
    its left edge at `left` within a line of text; spaces have no shape.
    """
    from fontTools.pens.basePen import BasePen
    from fontTools.ttLib import TTFont

    class Rings(BasePen):
        def __init__(self, glyphs):
            super().__init__(glyphs)
            self.rings = []

        def _moveTo(self, p):
            self.rings.append([p])

        def _lineTo(self, p):
            self.rings[-1].append(p)

        def _curveToOne(self, b, c, d):
            a = self._getCurrentPoint()
            reach = sum(math.dist(p, q) for p, q in ((a, b), (b, c), (c, d))) / 1000       # an em has 1000 units
            for t in np.linspace(0, 1, max(1, min(5, round(reach * 14))) + 1)[1:]:
                w = (1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3
                self.rings[-1].append(tuple(sum(q * p[i] for q, p in zip(w, (a, b, c, d))) for i in (0, 1)))

    font = TTFont(FONT)
    glyphs, names = font.getGlyphSet(), font.getBestCmap()

    def draw(char):
        pen = Rings(glyphs)
        glyphs[names[ord(char)]].draw(pen)
        rings = []
        for ring in pen.rings:
            ring = np.array(ring, float)
            step = np.linalg.norm(ring - np.roll(ring, 1, 0), axis=1)
            rings.append(ring[step > 1e-6])
        return rings, glyphs[names[ord(char)]].width

    size = height / np.concatenate(draw("H")[0])[:, 1].max()
    out, x = [], 0.0
    for char in text:
        rings, width = draw(char)
        shape = None
        if rings:
            rings = [ring * size for ring in rings]
            shape = plate(rings[0], depth, r, rings[1:], 1, back=False)
        out.append((shape, x, width * size))
        x += width * size
    return out


def circle(r, n=48, start=0.0, x=0.0, y=0.0):
    a = np.linspace(0, TAU, n, endpoint=False) + start
    return np.stack([x + r * np.cos(a), y + r * np.sin(a)], 1)


def rounded_rect(w, h, r, n=8):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for a in np.radians(np.linspace(a0, a0 + 90, n + 1)):
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return np.array(pts)


def star(n, outer, inner, start=TAU / 4):
    a = np.arange(2 * n) * TAU / (2 * n) + start
    r = np.where(np.arange(2 * n) % 2 == 0, outer, inner)
    return np.stack([r * np.cos(a), r * np.sin(a)], 1)


def ball(r=1.0, seg=24, rings=12):
    a = np.linspace(-TAU / 4, TAU / 4, rings + 1)
    return lathe(np.stack([np.cos(a) * r, np.sin(a) * r], 1), seg)


def superball(sx, sy, sz, power=0.5, seg=40, rings=20):
    """A puffed-up box: power 1 is an ellipsoid, towards 0 it becomes a box."""
    def f(u, v):
        s = lambda t: np.sign(np.sin(t)) * np.abs(np.sin(t)) ** power
        c = lambda t: np.sign(np.cos(t)) * np.abs(np.cos(t)) ** power
        return sx / 2 * c(v) * c(u), sy / 2 * c(v) * s(u), sz / 2 * s(v)
    return clean(surface(f, seg, rings, (0, TAU), (-TAU / 4, TAU / 4), wrap_u=True), 1e-5)


def cushion(sx, sy, sz, seg=22, dent=0.0, welt=0.0):
    """A stuffed cushion: pinched corners, a soft crown and, if wanted, piping around the seam."""
    def half(sign):
        def f(u, v):
            edge = (1 - np.abs(u) ** 2.6) * (1 - np.abs(v) ** 2.6)
            narrow_v = 1 - 0.045 * (1 - np.abs(u) ** 2) * np.abs(v) ** 6
            narrow_u = 1 - 0.045 * (1 - np.abs(v) ** 2) * np.abs(u) ** 6
            z = sign * sz / 2 * np.clip(edge, 0, 1) ** 0.42
            z = z - dent * np.exp(-((u * 1.6) ** 2 + (v * 1.6) ** 2)) * (sign > 0)
            return u * sx / 2 * narrow_u, v * sy / 2 * narrow_v, z
        return f
    s = np.sin(np.linspace(-1, 1, seg + 1) * TAU / 4)
    U, V = np.meshgrid(s, s, indexing="ij")
    top = grid(np.stack(half(1)(U, V), -1), uv=np.stack([U * sx / 2, V * sy / 2], -1))
    low = grid(np.stack(half(-1)(U, V), -1)[::-1], uv=np.stack([U * sx / 2, V * sy / 2], -1)[::-1])
    g = clean(top + low, 1e-5)
    if welt:
        ring = np.concatenate([np.stack([s, 0 * s - 1], 1), np.stack([0 * s + 1, s], 1)[1:], np.stack([s[::-1], 0 * s + 1], 1)[1:], np.stack([0 * s - 1, s[::-1]], 1)[1:-1]])
        x, y, _ = half(1)(ring[:, 0], ring[:, 1])
        g = g + tube(np.stack([x, y, 0 * x], 1), welt, 8, closed=True)
    return g


def sculpt(distance, lo, hi, cell, smooth=0):
    """The surface where a signed distance function crosses zero, as an organic mesh."""
    from skimage.measure import marching_cubes
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.maximum(((hi - lo) / cell).astype(int), 2)
    axes = [np.linspace(lo[i], hi[i], n[i] + 1) for i in range(3)]
    P = np.stack(np.meshgrid(*axes, indexing="ij"), -1)
    d = distance(P.reshape(-1, 3)).reshape(P.shape[:3])
    v, f, *_ = marching_cubes(d, 0.0, spacing=tuple((hi - lo) / n))
    return Geo(v + lo, f)


def reduce(geo, faces):
    """Lowers the number of triangles while keeping the shape."""
    ob = _object("reduce", geo)
    mod = ob.modifiers.new("d", "DECIMATE")
    mod.ratio = min(1.0, faces / max(1, len(geo.f)))
    mesh = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    g = Geo([p.co for p in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons])
    bpy.data.objects.remove(ob)
    return g


CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".cache")


def cached(name, fn, *key):
    """Remembers slow shapes (cloth, sculpting) until the code that makes them changes."""
    text = inspect.getsource(fn) + repr(key)
    path = os.path.join(CACHE, f"{name}-{hashlib.sha1(text.encode()).hexdigest()[:12]}.npz")
    if os.path.exists(path):
        d = np.load(path)
        faces = np.split(d["flat"], np.cumsum(d["sizes"])[:-1])
        return Geo(d["v"], faces, d["uv"] if d["uv"].size else None)
    g = fn()
    os.makedirs(CACHE, exist_ok=True)
    sizes, flat = corner_index(g.f)
    np.savez(path, v=g.v, flat=flat, sizes=sizes, uv=np.zeros((0, 2)) if g.uv is None else g.uv)
    return g


# signed distances for `sculpt`; p is (n, 3)

def d_ball(p, c, r):
    return np.linalg.norm(p - np.asarray(c, float), axis=1) - r


def d_egg(p, c, r):
    """An ellipsoid with radii r (a good approximation near its surface)."""
    q = (p - np.asarray(c, float)) / np.asarray(r, float)
    k0 = np.linalg.norm(q, axis=1)
    k1 = np.linalg.norm(q / np.asarray(r, float), axis=1)
    return np.where(k1 > 0, k0 * (k0 - 1) / np.where(k1 > 0, k1, 1), -min(r))


def d_limb(p, a, b, ra, rb):
    """A capsule that changes thickness from a to b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = np.clip((p - a) @ ab / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)


def d_chain(p, pts, radii, k=0.0):
    d = None
    for i in range(len(pts) - 1):
        e = d_limb(p, pts[i], pts[i + 1], radii[i], radii[i + 1])
        d = e if d is None else (blend(d, e, k) if k else np.minimum(d, e))
    return d


def blend(a, b, k):
    """A smooth union: the two shapes melt together over the distance k."""
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def carve(a, b, k):
    """a with b smoothly cut out of it."""
    return -blend(-a, b, k)


# ---------------------------------------------------------- building objects

OBJECTS = []


def _object(name, geo):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in geo.v], [], geo.f)
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    return ob


def corner_normals(v, faces, angle):
    """
    Normals per corner. Neighbouring faces within `angle` of each other are
    averaged by area, so large faces stay flat and only the bevels curve.
    """
    sizes, flat = corner_index(faces)
    raw = face_normals(v, faces)
    n = unit(raw)
    face_of = np.repeat(np.arange(len(faces)), sizes)
    order = np.argsort(flat, kind="stable")
    counts = np.bincount(flat, minlength=len(v))
    first = np.concatenate([[0], np.cumsum(counts)[:-1]])
    reps = counts[flat[order]]
    a = np.repeat(order, reps)
    offs = np.arange(len(a)) - np.repeat(np.cumsum(reps) - reps, reps)
    b = order[first[flat[a]] + offs]
    fa, fb = face_of[a], face_of[b]
    near = np.einsum("ij,ij->i", n[fa], n[fb]) > math.cos(math.radians(angle))
    out = np.zeros((len(flat), 3))
    np.add.at(out, a[near], raw[fb[near]])
    return unit(out)


def add(name, geo, material, lit="map", group="static", angle=50, origin=None, atlas="room", tint=None):
    """
    lit:   "map" for a place in the light map, "vertex" for light stored per
           corner, None for things that glow or are lit by the app itself.
    group: "static" pieces are merged by material. Any other name keeps the
           piece separate so that the app can move it around its `origin`.
    tint:  a colour, or one per vertex, for materials that take theirs from here.
    """
    if geo.uv is None:
        geo = uv_box(geo)
    origin = np.zeros(3) if origin is None else np.asarray(origin, float)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in geo.v - origin], [], geo.f)
    if mesh.validate(verbose=False):
        raise ValueError(f"{name}: broken geometry")
    layer = mesh.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", geo.uv.ravel())
    mesh.polygons.foreach_set("use_smooth", np.ones(len(geo.f), bool))
    mesh.normals_split_custom_set([tuple(n) for n in corner_normals(geo.v, geo.f, angle)])
    ob = bpy.data.objects.new(name, mesh)
    ob.location = origin
    ob.data.materials.append(material)
    ob["lit"] = lit or ""
    ob["group"] = group
    ob["atlas"] = atlas
    if lit is None:  # lamp glass must not hide the lamp inside it
        ob.visible_shadow = ob.visible_diffuse = ob.visible_glossy = False
    if tint is not None:
        tint = np.broadcast_to(np.asarray(tint, float), (len(geo.v), 3))
        attribute = mesh.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
        attribute.data.foreach_set("color", np.append(tint, np.ones((len(tint), 1)), 1).ravel())
    bpy.context.scene.collection.objects.link(ob)
    OBJECTS.append(ob)
    return ob


# ----------------------------------------------------------------- materials

def srgb(hex_colour):
    c = np.array([int(hex_colour[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def material(name, colour="#ffffff", rough=0.6, metal=0.0, image=None, tile=1.0, emit=None, normal=None, strength=1.0, tinted=False):
    """`tile` is the size in metres that one repeat of the image covers."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    p = nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*srgb(colour), 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if image or normal:
        uv = nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        mapping = nodes.new("ShaderNodeMapping")
        t = tile if isinstance(tile, (tuple, list)) else (tile, tile)
        mapping.inputs["Scale"].default_value = (1 / t[0], 1 / t[1], 1)
        links.new(uv.outputs["UV"], mapping.inputs["Vector"])
    if image:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(image, check_existing=True)
        links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        links.new(tex.outputs["Color"], p.inputs["Base Color"])
    if normal:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(normal, check_existing=True)
        tex.image.colorspace_settings.name = "Non-Color"
        nm = nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = strength
        links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        links.new(tex.outputs["Color"], nm.inputs["Color"])
        links.new(nm.outputs["Normal"], p.inputs["Normal"])
    if tinted:
        tex = nodes.new("ShaderNodeVertexColor")
        tex.layer_name = "tint"
        links.new(tex.outputs["Color"], p.inputs["Base Color"])
    if emit and tinted:
        links.new(tex.outputs["Color"], p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value = emit[1]
    elif emit:
        p.inputs["Emission Color"].default_value = (*srgb(emit[0]), 1)
        p.inputs["Emission Strength"].default_value = emit[1]
    return m
