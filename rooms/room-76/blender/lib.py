"""Procedural modelling primitives for Suite 365.

Everything is authored in three.js coordinates (X east, Y up, -Z north), metres.
The conversion to Blender's Z-up happens only when meshes are created (see
build.py), and the glTF exporter converts back exactly.

A Part is a bag of polygons with per-corner normals, per-corner texture
coordinates (UV0) and per-corner lightmap chart coordinates (in metres). Charts
are packed into atlases by atlas.py, so no Blender unwrapping is needed.
"""
from __future__ import annotations

import math
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

PI = math.pi
TAU = 2 * math.pi


def V(*a):
    return np.array(a, dtype=np.float64)


def norm(v):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)


# --------------------------------------------------------------------- transforms
def mat_translate(t):
    m = np.eye(4)
    m[:3, 3] = t
    return m


def mat_rot(axis, ang):
    x, y, z = norm(np.array(axis, float))
    c, s = math.cos(ang), math.sin(ang)
    C = 1 - c
    m = np.eye(4)
    m[:3, :3] = [
        [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
        [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
        [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
    ]
    return m


def mat_scale(s):
    m = np.eye(4)
    m[0, 0], m[1, 1], m[2, 2] = s
    return m


def T(pos=(0, 0, 0), ry=0.0, rx=0.0, rz=0.0):
    """Translate * yaw * pitch * roll (degrees)."""
    m = mat_translate(pos)
    if ry:
        m = m @ mat_rot((0, 1, 0), math.radians(ry))
    if rx:
        m = m @ mat_rot((1, 0, 0), math.radians(rx))
    if rz:
        m = m @ mat_rot((0, 0, 1), math.radians(rz))
    return m


def apply_point(M, p):
    return p @ M[:3, :3].T + M[:3, 3]


def apply_dir(M, n):
    R = M[:3, :3]
    nm = np.linalg.inv(R).T
    return norm(n @ nm.T)


def mat_to_quat(M):
    R = np.array(M[:3, :3], float)
    R = R / np.linalg.norm(R, axis=0, keepdims=True)
    t = np.trace(R)
    if t > 0:
        s = math.sqrt(t + 1) * 2
        q = ((R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s, s / 4)
    else:
        i = int(np.argmax(np.diag(R)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = math.sqrt(max(1 + R[i, i] - R[j, j] - R[k, k], 1e-12)) * 2
        q = [0.0, 0.0, 0.0, 0.0]
        q[i] = s / 4
        q[j] = (R[j, i] + R[i, j]) / s
        q[k] = (R[k, i] + R[i, k]) / s
        q[3] = (R[k, j] - R[j, k]) / s
    return [float(v) for v in q]


# --------------------------------------------------------------------- registry
class Part:
    __slots__ = ('mat', 'P', 'F', 'N', 'U', 'L', 'C', 'root', 'atlas', 'weight', 'name')

    def __init__(self, mat, P, F, N, U, L, C, name=''):
        self.mat = mat
        self.P = np.asarray(P, float)
        self.F = F            # list of tuples of vertex indices
        self.N = N            # list (per face) of (k,3)
        self.U = U            # list (per face) of (k,2) or None -> box mapping
        self.L = L            # list (per face) of (k,2) chart coords in metres
        self.C = C            # list (per face) of chart ids
        self.root = None
        self.atlas = 0
        self.weight = 1.0
        self.name = name

    def transform(self, M):
        self.P = apply_point(M, self.P)
        self.N = [apply_dir(M, n) for n in self.N]
        if np.linalg.det(M[:3, :3]) < 0:
            self.flip_winding()
        return self

    def flip_winding(self):
        self.F = [tuple(reversed(f)) for f in self.F]
        self.N = [n[::-1] for n in self.N]
        self.L = [l[::-1] for l in self.L]
        if self.U is not None:
            self.U = [u[::-1] for u in self.U]

    def flip(self):
        self.flip_winding()
        self.N = [-n for n in self.N]
        return self


class Builder:
    """Collects parts; `ctx` switches the current root / atlas / texel weight."""

    def __init__(self):
        self.parts: list[Part] = []
        self.roots: dict[str, dict] = {'static': {'pivot': (0, 0, 0), 'parent': None, 'extras': {}}}
        self.markers: list[dict] = []
        self._stack = [('static', 0, 1.0)]

    @property
    def root(self):
        return self._stack[-1][0]

    @property
    def atlas(self):
        return self._stack[-1][1]

    @property
    def weight(self):
        return self._stack[-1][2]

    def def_root(self, name, pivot=(0, 0, 0), parent=None, extras=None):
        if name not in self.roots:
            self.roots[name] = {'pivot': None if pivot is None else tuple(float(v) for v in pivot),
                                'parent': parent, 'extras': extras or {}}

    def ctx(self, root=None, atlas=None, weight=None):
        return _Ctx(self, (root if root is not None else self.root,
                           atlas if atlas is not None else self.atlas,
                           weight if weight is not None else self.weight))

    def add(self, part: Part, M=None):
        if M is not None:
            part.transform(M)
        part.root = self.root
        part.atlas = self.atlas
        part.weight = self.weight
        self.parts.append(part)
        return part

    def marker(self, name, pos, parent=None, quat=None, **extras):
        M = extras.pop('quat_from', None)
        if M is not None:
            quat = mat_to_quat(M)
        self.markers.append({'name': name, 'pos': tuple(float(v) for v in pos),
                             'parent': parent or self.root, 'quat': quat, 'extras': extras})


class _Ctx:
    def __init__(self, b, v):
        self.b, self.v = b, v

    def __enter__(self):
        self.b._stack.append(self.v)
        return self.b

    def __exit__(self, *a):
        self.b._stack.pop()


B = Builder()


def add(part, M=None):
    return B.add(part, M)


# --------------------------------------------------------------------- helpers
def _face_normal(P, f):
    pts = P[list(f)]
    n = np.zeros(3)
    k = len(pts)
    for i in range(k):
        a, b = pts[i], pts[(i + 1) % k]
        n[0] += (a[1] - b[1]) * (a[2] + b[2])
        n[1] += (a[2] - b[2]) * (a[0] + b[0])
        n[2] += (a[0] - b[0]) * (a[1] + b[1])
    l = np.linalg.norm(n)
    return n / l if l > 1e-12 else np.array([0.0, 1.0, 0.0])


def orient(part: Part):
    """Make every face's winding agree with its corner normals."""
    for i, f in enumerate(part.F):
        fn = _face_normal(part.P, f)
        if np.dot(fn, part.N[i].sum(axis=0)) < 0:
            part.F[i] = tuple(reversed(f))
            part.N[i] = part.N[i][::-1]
            part.L[i] = part.L[i][::-1]
            if part.U is not None:
                part.U[i] = part.U[i][::-1]
    return part


def arclen(pts):
    d = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    return np.concatenate([[0.0], np.cumsum(d)])


# --------------------------------------------------------------------- rounded box
def rbox(mat, size, pos=(0, 0, 0), r=0.01, seg=2, M=None, skip=(), uv=None):
    """Rounded box centred at pos. `skip` omits faces, e.g. ('-y',).
    uv: optional dict face->(u0,v0,u1,v1) explicit UV0 for flat faces."""
    h = np.array(size, float) / 2
    r = max(1e-4, min(r, h.min() * 0.98))
    if r <= 0.0065:
        seg = 1
    elif r <= 0.016:
        seg = min(seg, 2)
    inner = h - r

    def axis_samples(a):
        ang = [PI / 4 * k / seg for k in range(seg + 1)]
        lo = [(-(inner[a] + r * math.tan(t)), -(inner[a] + r * t)) for t in reversed(ang)]
        hi = [((inner[a] + r * math.tan(t)), (inner[a] + r * t)) for t in ang]
        return lo + hi  # (cube coordinate, arc length coordinate)

    verts, faces, norms, lms, charts, uvs = [], [], [], [], [], []
    faces_def = [('+x', 0, 1, 2, 1), ('-x', 0, -1, 2, 1), ('+y', 1, 1, 0, 2),
                 ('-y', 1, -1, 0, 2), ('+z', 2, 1, 0, 1), ('-z', 2, -1, 0, 1)]
    for ci, (tag, a, s, ua, va) in enumerate(faces_def):
        if tag in skip:
            continue
        su, sv = axis_samples(ua), axis_samples(va)
        base = len(verts)
        vn, vl, vu = [], [], []
        for (cv, lv) in sv:
            for (cu, lu) in su:
                q = np.zeros(3)
                q[a] = s * h[a]
                q[ua] = cu
                q[va] = cv
                p = np.clip(q, -inner, inner)
                d = norm(q - p)
                verts.append(p + d * r)
                vn.append(d)
                vl.append((lu, lv))
                if uv and tag in uv:
                    u0, v0, u1, v1 = uv[tag]
                    fu = (cu + h[ua]) / (2 * h[ua])
                    fv = (cv + h[va]) / (2 * h[va])
                    vu.append((u0 + (u1 - u0) * fu, v0 + (v1 - v0) * fv))
        nu = len(su)
        for j in range(len(sv) - 1):
            for i in range(nu - 1):
                idx = [j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i]
                faces.append(tuple(base + k for k in idx))
                norms.append(np.array([vn[k] for k in idx]))
                lms.append(np.array([vl[k] for k in idx]))
                charts.append(ci)
                uvs.append(np.array([vu[k] for k in idx]) if vu else None)
    P = np.array(verts) + np.array(pos, float)
    U = uvs if uv else None
    if uv:
        U = [u if u is not None else np.zeros((4, 2)) for u in uvs]
    p = Part(mat, P, faces, norms, U, lms, charts)
    orient(p)
    return add(p, M)


def box(mat, x0, x1, y0, y1, z0, z1, r=0.008, seg=2, M=None, skip=()):
    return rbox(mat, (x1 - x0, y1 - y0, z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), r, seg, M, skip)


# --------------------------------------------------------------------- parametric grid
def grid(mat, fn, nu, nv, closed_u=False, closed_v=False, M=None, flip=False, uvfn=None,
         smooth_angle=None, name=''):
    """fn(u, v) -> (x, y, z) for u, v in [0,1]. Normals are smooth.
    uvfn(u, v) -> (s, t) optional explicit UV0."""
    us = np.linspace(0, 1, nu + 1)
    vs = np.linspace(0, 1, nv + 1)
    P = np.array([[fn(u, v) for u in us] for v in vs], float)  # (nv+1, nu+1, 3)
    # normals by central differences (wrapping when closed)
    du = np.zeros_like(P)
    dv = np.zeros_like(P)
    du[:, 1:-1] = P[:, 2:] - P[:, :-2]
    if closed_u:
        du[:, 0] = P[:, 1] - P[:, -2]
        du[:, -1] = du[:, 0]
    else:
        du[:, 0] = P[:, 1] - P[:, 0]
        du[:, -1] = P[:, -1] - P[:, -2]
    dv[1:-1] = P[2:] - P[:-2]
    if closed_v:
        dv[0] = P[1] - P[-2]
        dv[-1] = dv[0]
    else:
        dv[0] = P[1] - P[0]
        dv[-1] = P[-1] - P[-2]
    N = np.cross(du, dv)
    ln = np.linalg.norm(N, axis=2)
    bad = ln < 1e-10
    if bad.any():  # poles: borrow from the neighbouring ring
        for j, i in zip(*np.nonzero(bad)):
            jj = j + 1 if j == 0 else j - 1
            acc = np.cross(du[jj], dv[jj]).sum(axis=0)
            N[j, i] = acc if np.linalg.norm(acc) > 1e-10 else (0, 1, 0)
    N = norm(N)
    if flip:
        N = -N
    # chart coordinates: mean arc length along each direction
    lu = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=1), axis=2).mean(axis=0))])
    lv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2).mean(axis=1))])
    verts = P.reshape(-1, 3)
    w = nu + 1
    faces, norms, lms, charts, uvs = [], [], [], [], []
    # split very long directions into several charts
    cu = max(1, int(math.ceil(lu[-1] / 2.0)))
    cv = max(1, int(math.ceil(lv[-1] / 2.0)))
    for j in range(nv):
        for i in range(nu):
            q = [j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i]
            ij = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]
            pts = verts[q]
            # drop degenerate corners (poles)
            keep = []
            for k in range(4):
                if np.linalg.norm(pts[k] - pts[(k + 1) % 4]) > 1e-7:
                    keep.append(k)
            if len(keep) < 3:
                continue
            faces.append(tuple(q[k] for k in keep))
            norms.append(np.array([N[ij[k]] for k in keep]))
            lms.append(np.array([(lu[ij[k][1]], lv[ij[k][0]]) for k in keep]))
            charts.append(int(i * cu / nu) + cu * int(j * cv / nv))
            if uvfn:
                uvs.append(np.array([uvfn(us[ij[k][1]], vs[ij[k][0]]) for k in keep]))
    p = Part(mat, verts, faces, norms, uvs if uvfn else None, lms, charts, name)
    orient(p)
    return add(p, M)


# --------------------------------------------------------------------- lathe
def lathe(mat, profile, seg=48, pos=(0, 0, 0), M=None, crease=35.0, flute=None, a0=0.0, a1=TAU,
          scale_xz=(1.0, 1.0), squareness=None):
    """Surface of revolution of profile [(r, y), ...] about +Y.
    flute=(count, depth): radial scalloping. squareness>2 gives superellipse cross-section."""
    prof = [(float(r), float(y)) for r, y in profile]
    rmax = max(p[0] for p in prof) * max(scale_xz)
    cap = 12 if rmax < 0.012 else 18 if rmax < 0.03 else 28 if rmax < 0.07 else 40 if rmax < 0.14 else 56 if rmax < 0.3 else 96
    if flute:
        cap = max(cap, int(flute[0]) * 3)
    seg = min(seg, cap) if not squareness else seg
    # split into smooth runs
    runs = [[prof[0], prof[1]]]
    for i in range(1, len(prof) - 1):
        a = np.array(prof[i]) - np.array(prof[i - 1])
        b = np.array(prof[i + 1]) - np.array(prof[i])
        na, nb = np.linalg.norm(a), np.linalg.norm(b)
        ang = 0 if na < 1e-9 or nb < 1e-9 else math.degrees(math.acos(max(-1, min(1, np.dot(a, b) / na / nb))))
        if ang > crease:
            runs.append([prof[i]])
        runs[-1].append(prof[i + 1])
    closed = abs((a1 - a0) - TAU) < 1e-6
    angles = np.linspace(a0, a1, seg + 1)
    ca, sa = np.cos(angles), np.sin(angles)
    if squareness:
        e = 2.0 / squareness
        ca, sa = np.sign(ca) * np.abs(ca) ** e, np.sign(sa) * np.abs(sa) ** e
    fl = np.ones_like(angles)
    if flute:
        cnt, depth = flute
        fl = 1.0 - depth * (1.0 - np.abs(np.sin(angles * cnt / 2.0)))
    verts, faces, norms, lms, charts, uvs = [], [], [], [], [], []
    cid = 0
    total = 0.0
    for run in runs:
        rr = np.array([p[0] for p in run])
        yy = np.array([p[1] for p in run])
        length = arclen(np.stack([rr, yy], 1))
        # 2D profile normals (outward: rotate tangent clockwise)
        tang = np.gradient(np.stack([rr, yy], 1), axis=0)
        tang = norm(tang)
        n2 = np.stack([tang[:, 1], -tang[:, 0]], 1)
        nr = len(run)
        ring = np.zeros((nr, seg + 1, 3))
        nn = np.zeros((nr, seg + 1, 3))
        for j in range(nr):
            ring[j, :, 0] = rr[j] * ca * fl * scale_xz[0]
            ring[j, :, 1] = yy[j]
            ring[j, :, 2] = -rr[j] * sa * fl * scale_xz[1]
        # numerical normals handle flutes and ellipses
        du = np.zeros_like(ring)
        du[:, 1:-1] = ring[:, 2:] - ring[:, :-2]
        if closed:
            du[:, 0] = ring[:, 1] - ring[:, -2]
            du[:, -1] = du[:, 0]
        else:
            du[:, 0] = ring[:, 1] - ring[:, 0]
            du[:, -1] = ring[:, -1] - ring[:, -2]
        dv = np.gradient(ring, axis=0)
        for j in range(nr):
            analytic = np.stack([n2[j, 0] * ca / scale_xz[0], np.full(seg + 1, n2[j, 1]), -n2[j, 0] * sa / scale_xz[1]], 1)
            analytic = norm(analytic)
            if flute or squareness or scale_xz != (1.0, 1.0):
                num = np.cross(du[j], dv[j])
                ok = np.linalg.norm(num, axis=1) > 1e-10
                num = norm(num)
                sign = np.sign(np.sum(num * analytic, axis=1, keepdims=True))
                sign[sign == 0] = 1
                analytic = np.where(ok[:, None], num * sign, analytic)
            nn[j] = analytic
        base = len(verts)
        verts.extend(ring.reshape(-1, 3))
        w = seg + 1
        rmean = max(rr.mean(), 0.3 * rr.max(), 1e-3)
        circ = rmean * (a1 - a0)
        ncu = max(1, int(math.ceil(circ / 1.5)))
        for j in range(nr - 1):
            for i in range(seg):
                q = [j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i]
                ij = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]
                pts = [ring[x] for x in ij]
                keep = [k for k in range(4) if np.linalg.norm(pts[k] - pts[(k + 1) % 4]) > 1e-7]
                if len(keep) < 3:
                    continue
                faces.append(tuple(base + q[k] for k in keep))
                norms.append(np.array([nn[ij[k]] for k in keep]))
                lms.append(np.array([(circ * ij[k][1] / seg, length[ij[k][0]]) for k in keep]))
                uvs.append(np.array([(circ * ij[k][1] / seg, total + length[ij[k][0]]) for k in keep]))
                charts.append(cid + int(i * ncu / seg))
        cid += ncu
        total += length[-1]
    P = np.array(verts) + np.array(pos, float)
    p = Part(mat, P, faces, norms, uvs, lms, charts)
    orient(p)
    return add(p, M)


def cyl(mat, r, y0, y1, seg=24, pos=(0, 0, 0), M=None, bevel=0.004, r_top=None):
    rt = r if r_top is None else r_top
    b = min(bevel, r * 0.5, rt * 0.5 if rt > 0 else bevel, abs(y1 - y0) * 0.4)
    prof = [(0, y0), (r - b, y0), (r - b * 0.3, y0 + b * 0.3), (r, y0 + b),
            (rt, y1 - b), (rt - b * 0.3, y1 - b * 0.3), (rt - b, y1), (0, y1)]
    return lathe(mat, prof, seg, pos, M, crease=50)


def sphere(mat, r, pos=(0, 0, 0), seg=16, rings=10, M=None, sy=1.0):
    if r < 0.012:
        seg, rings = min(seg, 8), min(rings, 4)
    elif r < 0.03:
        seg, rings = min(seg, 12), min(rings, 8)
    prof = [(r * math.sin(PI * i / rings), -r * sy * math.cos(PI * i / rings)) for i in range(rings + 1)]
    prof[0] = (0, -r * sy)
    prof[-1] = (0, r * sy)
    return lathe(mat, prof, seg, pos, M, crease=60)


def torus(mat, R, r, pos=(0, 0, 0), seg=48, sides=10, M=None, arc=TAU):
    prof = [(R + r * math.cos(t), r * math.sin(t)) for t in np.linspace(-PI, PI, sides + 1)]
    return lathe(mat, prof, seg, pos, M, crease=80, a0=0, a1=arc)


# --------------------------------------------------------------------- tube & sweep
def resample(pts, step):
    pts = np.array(pts, float)
    l = arclen(pts)
    n = max(2, int(math.ceil(l[-1] / step)) + 1)
    s = np.linspace(0, l[-1], n)
    return np.stack([np.interp(s, l, pts[:, k]) for k in range(3)], 1)


def _simplify(path, tol, closed=False):
    """Drop polyline points that deviate less than tol and turn very little."""
    if closed or len(path) < 4:
        return path
    keep = [0]
    for i in range(1, len(path) - 1):
        a, b_, c = path[keep[-1]], path[i], path[i + 1]
        d = c - a
        l = np.linalg.norm(d)
        off = np.linalg.norm(np.cross(b_ - a, d)) / l if l > 1e-9 else np.linalg.norm(b_ - a)
        turn = np.dot(norm(b_ - a), norm(c - b_))
        if off > tol or turn < 0.985 or np.linalg.norm(c - a) > 0.6:
            keep.append(i)
    keep.append(len(path) - 1)
    return path[keep]


def catmull(pts, n=8, closed=False):
    pts = [np.array(p, float) for p in pts]
    if closed:
        ext = [pts[-1]] + pts + [pts[0], pts[1]]
    else:
        ext = [2 * pts[0] - pts[1]] + pts + [2 * pts[-1] - pts[-2]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    if not closed:
        out.append(pts[-1])
    else:
        out.append(out[0])
    return np.array(out)


def tube(mat, path, radius, sides=8, M=None, caps=True, closed=False, flat=1.0):
    """Circular tube along a polyline, parallel-transported frames.
    radius: float or callable(t in 0..1). flat scales the second frame axis."""
    path = np.array(path, float)
    r_ref = max(radius(t) for t in np.linspace(0, 1, 9)) if callable(radius) else radius
    sides = min(sides, 4 if r_ref <= 0.0055 else 5 if r_ref <= 0.009 else 6 if r_ref <= 0.015 else 10 if r_ref <= 0.035 else 40)
    path = _simplify(path, r_ref * 0.12, closed)
    n = len(path)
    tang = np.zeros_like(path)
    tang[1:-1] = path[2:] - path[:-2]
    tang[0] = path[1] - path[0]
    tang[-1] = path[-1] - path[-2]
    if closed:
        tang[0] = tang[-1] = path[1] - path[-2]
    tang = norm(tang)
    up = np.array([0.0, 1.0, 0.0])
    if abs(np.dot(up, tang[0])) > 0.9:
        up = np.array([1.0, 0.0, 0.0])
    nrm = norm(np.cross(np.cross(tang[0], up), tang[0]))
    frames = []
    for i in range(n):
        nrm = nrm - tang[i] * np.dot(nrm, tang[i])
        nrm = norm(nrm)
        frames.append((nrm.copy(), np.cross(tang[i], nrm)))
    l = arclen(path)
    total = l[-1] if l[-1] > 0 else 1
    angs = np.linspace(0, TAU, sides + 1)
    ring = np.zeros((n, sides + 1, 3))
    nn = np.zeros_like(ring)
    for i in range(n):
        rad = radius(l[i] / total) if callable(radius) else radius
        e1, e2 = frames[i]
        for k, a in enumerate(angs):
            d = e1 * math.cos(a) + e2 * math.sin(a) * flat
            ring[i, k] = path[i] + d * rad
            nn[i, k] = norm(e1 * math.cos(a) + e2 * math.sin(a) / max(flat, 1e-3))
    verts = list(ring.reshape(-1, 3))
    w = sides + 1
    faces, norms, lms, charts, uvs = [], [], [], [], []
    rmax = max(radius(t) for t in np.linspace(0, 1, 9)) if callable(radius) else radius
    circ = TAU * rmax
    for i in range(n - 1):
        cid = int(l[i] / 0.8)
        for k in range(sides):
            q = [i * w + k, i * w + k + 1, (i + 1) * w + k + 1, (i + 1) * w + k]
            ij = [(i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k)]
            faces.append(tuple(q))
            norms.append(np.array([nn[x] for x in ij]))
            lm = np.array([(circ * x[1] / sides, l[x[0]] - cid * 0.8) for x in ij])
            lms.append(lm)
            uvs.append(np.array([(circ * x[1] / sides, l[x[0]]) for x in ij]))
            charts.append(cid)
    if caps and not closed:
        nch = charts[-1] + 1 if charts else 0
        for end, i in ((0, 0), (1, n - 1)):
            d = -tang[i] if end == 0 else tang[i]
            idx = [i * w + k for k in range(sides)]
            faces.append(tuple(idx))
            norms.append(np.tile(d, (sides, 1)))
            rad = radius(l[i] / total) if callable(radius) else radius
            lm = np.array([(rad * math.cos(a), rad * math.sin(a)) for a in angs[:-1]])
            lms.append(lm)
            uvs.append(lm.copy())
            charts.append(nch + end)
    p = Part(mat, np.array(verts), faces, norms, uvs, lms, charts)
    orient(p)
    return add(p, M)


def sweep(mat, profile, path, up=(0, 1, 0), closed=False, M=None, caps=True, crease=35.0,
          path_crease=40.0):
    """Sweep a 2D profile [(a, b), ...] along a path with mitred corners.
    a is measured to the left of travel (cross(up, tangent)), b along `up`."""
    path = [np.array(p, float) for p in path]
    up = norm(np.array(up, float))
    n = len(path)
    segs = n if closed else n - 1
    dirs = [norm(path[(i + 1) % n] - path[i]) for i in range(segs)]
    sides_ = [norm(np.cross(up, d)) for d in dirs]

    def miter(i_prev, i_next):
        a, b_ = sides_[i_prev], sides_[i_next]
        d = 1 + float(np.dot(a, b_))
        return (a + b_) / max(d, 0.25)

    off = []
    for i in range(n):
        if closed:
            off.append(miter((i - 1) % segs, i % segs))
        elif i == 0:
            off.append(sides_[0])
        elif i == n - 1:
            off.append(sides_[-1])
        else:
            off.append(miter(i - 1, i))
    prof = [np.array(p, float) for p in profile]
    m = len(prof)
    # profile normals per segment (pointing "outward" = to the right of travel in (a,b))
    pn = []
    for k in range(m - 1):
        d = norm(prof[k + 1] - prof[k])
        pn.append(np.array([-d[1], d[0]]))
    area = 0.0
    for k in range(m):
        a, b_ = prof[k], prof[(k + 1) % m]
        area += a[0] * b_[1] - b_[0] * a[1]
    if area > 0:  # counter clockwise profile: outward is the other side
        pn = [-v for v in pn]

    def corner_pn(k, at):
        cur = pn[k]
        other = None
        if at == k and k > 0:
            other = pn[k - 1]
        elif at == k + 1 and k + 1 < m - 1:
            other = pn[k + 1]
        if other is not None and np.dot(cur, other) > math.cos(math.radians(crease)):
            return norm(cur + other)
        return cur

    verts = []
    for i in range(n):
        for k in range(m):
            verts.append(path[i] + off[i] * prof[k][0] + up * prof[k][1])
    plen = arclen(np.array(prof))
    faces, norms, lms, charts, uvs = [], [], [], [], []
    run_len = 0.0
    cid = 0
    dist = 0.0
    for i in range(segs):
        j = (i + 1) % n
        sl = float(np.linalg.norm(path[j] - path[i]))
        if i > 0:
            smooth = np.dot(dirs[i], dirs[i - 1]) > math.cos(math.radians(path_crease))
            if not smooth or run_len + sl > 1.8:
                cid += 1
                run_len = 0.0

        def side_at(at_i, seg_i):
            prev = seg_i - 1 if at_i == i else seg_i + 1
            if closed:
                prev %= segs
            if 0 <= prev < segs and np.dot(dirs[prev], dirs[seg_i]) > math.cos(math.radians(path_crease)):
                return norm(sides_[prev] + sides_[seg_i])
            return sides_[seg_i]

        si, sj = side_at(i, i), side_at(j, i)
        for k in range(m - 1):
            q = (i * m + k, j * m + k, j * m + k + 1, i * m + k + 1)
            nk0, nk1 = corner_pn(k, k), corner_pn(k, k + 1)
            N = np.array([si * nk0[0] + up * nk0[1], sj * nk0[0] + up * nk0[1],
                          sj * nk1[0] + up * nk1[1], si * nk1[0] + up * nk1[1]])
            faces.append(q)
            norms.append(norm(N))
            lms.append(np.array([(run_len, plen[k]), (run_len + sl, plen[k]),
                                 (run_len + sl, plen[k + 1]), (run_len, plen[k + 1])]))
            uvs.append(np.array([(dist, plen[k]), (dist + sl, plen[k]),
                                 (dist + sl, plen[k + 1]), (dist, plen[k + 1])]))
            charts.append(cid)
        run_len += sl
        dist += sl
    if caps and not closed and m > 2:
        for end, i, d in ((0, 0, -dirs[0]), (1, n - 1, dirs[-1])):
            idx = [i * m + k for k in range(m)]
            loop = [Vector((float(prof[k][0]), float(prof[k][1]), 0.0)) for k in range(m)]
            for tri in tessellate_polygon([loop]):
                faces.append(tuple(idx[t] for t in tri))
                norms.append(np.tile(d, (3, 1)))
                lm = np.array([prof[t] for t in tri])
                lms.append(lm)
                uvs.append(lm.copy())
                charts.append(cid + 1 + end)
    p = Part(mat, np.array(verts), faces, norms, uvs, lms, charts)
    orient(p)
    return add(p, M)


# --------------------------------------------------------------------- polygons & extrusions
def polygon(mat, loops, normal=None, M=None, uvbox=None, z=0.0, chart_split=None):
    """Planar polygon (with holes) in the local XY plane at depth z, facing +Z
    unless normal is given. loops: [outer, hole1, ...] lists of (x, y)."""
    flat = [np.array((x, y, z), float) for lp in loops for x, y in lp]
    vloops = [[Vector((float(x), float(y), 0.0)) for x, y in lp] for lp in loops]
    tris = tessellate_polygon(vloops)
    nz = np.array(normal if normal is not None else (0, 0, 1), float)
    faces, norms, lms, charts, uvs = [], [], [], [], []
    P = np.array(flat)
    xs = P[:, 0]
    ys = P[:, 1]
    for t in tris:
        f = tuple(int(i) for i in t)
        a, b_, c = P[list(f)]
        if np.linalg.norm(np.cross(b_ - a, c - a)) < 1e-9:
            continue
        faces.append(f)
        norms.append(np.tile(nz, (3, 1)))
        lms.append(np.array([(P[i, 0], P[i, 1]) for i in f]))
        charts.append(0)
        if uvbox:
            x0, y0, x1, y1 = uvbox
            uvs.append(np.array([((P[i, 0] - x0) / (x1 - x0), (P[i, 1] - y0) / (y1 - y0)) for i in f]))
    p = Part(mat, P, faces, norms, uvs if uvbox else None, lms, charts)
    orient(p)
    return add(p, M)


def extrude(mat, outline, depth, M=None, holes=(), z=0.0, back=True, front=True, sides=True,
            bevel=0.0, mat_back=None, mat_side=None, smooth_side=35.0):
    """Prism from a 2D outline (list of (x,y), any winding) spanning z..z+depth.
    bevel chamfers the front rim."""
    def area(lp):
        return 0.5 * sum(lp[i][0] * lp[(i + 1) % len(lp)][1] - lp[(i + 1) % len(lp)][0] * lp[i][1]
                         for i in range(len(lp)))
    outer = [tuple(p) for p in outline]
    if area(outer) < 0:
        outer = outer[::-1]
    hs = []
    for h in holes:
        h = [tuple(p) for p in h]
        if area(h) > 0:
            h = h[::-1]
        hs.append(h)
    loops = [outer] + hs

    def inset(lp, d):
        n = len(lp)
        out = []
        for i in range(n):
            p0, p1, p2 = np.array(lp[i - 1]), np.array(lp[i]), np.array(lp[(i + 1) % n])
            e1, e2 = norm(p1 - p0), norm(p2 - p1)
            n1, n2 = np.array([-e1[1], e1[0]]), np.array([-e2[1], e2[0]])
            k = 1 + float(np.dot(n1, n2))
            out.append(tuple(p1 + (n1 + n2) / max(k, 0.3) * d))
        return out

    front_loops = [inset(lp, bevel) for lp in loops] if bevel > 0 else loops
    if front:
        polygon(mat, front_loops, M=M.copy() if M is not None else None, z=z + depth)
    if back:
        polygon(mat_back or mat, loops, normal=(0, 0, -1), M=M.copy() if M is not None else None, z=z)
    if not sides:
        return
    verts, faces, norms, lms, charts = [], [], [], [], []
    cid = 0
    for li, lp in enumerate(loops):
        n = len(lp)
        fl = front_loops[li]
        d = [norm(np.array(lp[(i + 1) % n]) - np.array(lp[i])) for i in range(n)]
        nr = [np.array([e[1], -e[0], 0.0]) for e in d]
        run = 0.0
        for i in range(n):
            j = (i + 1) % n
            sl = float(np.linalg.norm(np.array(lp[j]) - np.array(lp[i])))
            if sl < 1e-7:
                continue
            sm = math.cos(math.radians(smooth_side))
            prev_smooth = np.dot(d[i - 1], d[i]) > sm
            next_smooth = np.dot(d[i], d[j]) > sm
            ni = norm(nr[i - 1] + nr[i]) if prev_smooth else nr[i]
            nj = norm(nr[i] + nr[j]) if next_smooth else nr[i]
            if i > 0 and (not prev_smooth or run > 1.5):
                cid += 1
                run = 0.0
            zf = z + depth - bevel
            base = len(verts)
            verts += [(lp[i][0], lp[i][1], z), (lp[j][0], lp[j][1], z), (lp[j][0], lp[j][1], zf), (lp[i][0], lp[i][1], zf)]
            faces.append((base, base + 1, base + 2, base + 3))
            norms.append(np.array([ni, nj, nj, ni]))
            lms.append(np.array([(run, 0), (run + sl, 0), (run + sl, depth), (run, depth)]))
            charts.append(cid)
            if bevel > 0:
                base = len(verts)
                verts += [(lp[i][0], lp[i][1], zf), (lp[j][0], lp[j][1], zf),
                          (fl[j][0], fl[j][1], z + depth), (fl[i][0], fl[i][1], z + depth)]
                faces.append((base, base + 1, base + 2, base + 3))
                bn = norm(nr[i] + np.array([0, 0, 1.0]))
                norms.append(np.tile(bn, (4, 1)))
                w = bevel * 1.414
                lms.append(np.array([(run, depth + 0.002), (run + sl, depth + 0.002), (run + sl, depth + 0.002 + w), (run, depth + 0.002 + w)]))
                charts.append(cid)
            run += sl
        cid += 1
    p = Part(mat_side or mat, np.array(verts, float), faces, norms, None, lms, charts)
    orient(p)
    add(p, M.copy() if M is not None else None)


def quad(mat, p0, p1, p2, p3, uv=((0, 0), (1, 0), (1, 1), (0, 1)), M=None):
    """Planar quad with explicit UVs, facing by CCW order p0..p3."""
    P = np.array([p0, p1, p2, p3], float)
    n = _face_normal(P, (0, 1, 2, 3))
    u = norm(P[1] - P[0])
    v = np.cross(n, u)
    lm = np.array([(np.dot(p - P[0], u), np.dot(p - P[0], v)) for p in P])
    p = Part(mat, P, [(0, 1, 2, 3)], [np.tile(n, (4, 1))], [np.array(uv, float)], [lm], [0])
    return add(p, M)


# --------------------------------------------------------------------- noise
_rng = np.random.default_rng(365)
_PERM = _rng.permutation(512)
_VALS = _rng.random(512)


def vnoise(x, y=0.0, z=0.0):
    """Smooth value noise in [-1, 1]."""
    xi, yi, zi = math.floor(x), math.floor(y), math.floor(z)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf), zf * zf * (3 - 2 * zf)

    def h(i, j, k):
        return _VALS[_PERM[(_PERM[(_PERM[i & 511] + j) & 511] + k) & 511]]

    def lerp(a, b, t):
        return a + (b - a) * t

    c = lerp(
        lerp(lerp(h(xi, yi, zi), h(xi + 1, yi, zi), u), lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
        lerp(lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
        w)
    return float(c * 2 - 1)


def fbm(x, y=0.0, z=0.0, oct=3):
    s, a, f = 0.0, 0.5, 1.0
    for _ in range(oct):
        s += a * vnoise(x * f, y * f, z * f)
        a *= 0.5
        f *= 2.03
    return s


def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def arc_pts(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cy + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
