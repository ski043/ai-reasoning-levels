"""The night porter: a giant tuxedo cat. Writes public/assets/cat.glb.

tools/bl tools/blender/cat.py [-- --only head]

Everything soft is sculpted as a signed distance field in numpy, turned into a mesh and remeshed to clean, evenly sized
triangles whose vertices and normals lie exactly on the field. The cat looks along -Y (towards the room), Z is up and
the origin is the middle of his skull. His left side is +X.

What the runtime (room/cat.ts) relies on:
  meshes with material "cat_fur": COLOR_0 = linear fur colour + fur length, _comb = lay of the fur, _ao = soft shadow
  cat_head, cat_jaw (pivot: jaw hinge), cat_ear_L / _R (pivot: ear base), cat_chest, cat_paw (skinned, pivot: elbow)
  cat_lid_upper_L ... cat_lid_lower_R (pivot: centre of the eyeball) with morph targets half, blink, squint
  cat_nose, cat_whiskers, cat_hat, cat_collar, M_eye_L / _R (oriented empties, -Y of the empty looks forward)
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh, bpy, math, random
import numpy as np
from mathutils import Euler, Matrix, Vector
import kit
from kit import from_bm, join, lathe, marker, mat, obj, shade, tube

R_EYE = 0.52
EYE = np.array([0.80, -0.84, 0.10])
EYE_YAW, EYE_PITCH, EYE_TILT = 9.0, 2.0, 13.0  # degrees: looking outwards, up, and the slant of the lids
HINGE = np.array([0.0, 0.10, -0.72])
EAR = np.array([1.08, 0.16, 1.08])

# ---------------------------------------------------------------- distance fields


def rot(rx=0, ry=0, rz=0):
    return np.array(Euler([math.radians(a) for a in (rx, ry, rz)], "XYZ").to_matrix())


def ell(p, c, r, m=None):
    q = p - np.asarray(c, float)
    if m is not None:
        q = q @ m
    r = np.asarray(r, float)
    k0 = np.linalg.norm(q / r, axis=1)
    k1 = np.linalg.norm(q / (r * r), axis=1)
    return np.where(k1 < 1e-9, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-9))


def cone(p, a, b, ra, rb):
    """Capsule from a to b whose radius goes from ra to rb."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1) - (ra + (rb - ra) * t)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * h * k / 6


def smax(a, b, k):
    return -smin(-a, -b, k)


FLIP = np.array([-1.0, 1.0, 1.0])


def pair(p, f, k):
    """f on both sides, melted together with radius k where they meet."""
    return smin(f(p), f(p * FLIP), k)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def grad(f, p, e=0.012):
    g = np.stack([f(p + d) - f(p - d) for d in np.eye(3) * e], 1) / (2 * e)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9), np.linalg.norm(g, axis=1)


def noise3(p, freq=1.0, seed=0):
    """Smooth value noise, -1..1."""
    q = p * freq + seed * 17.31
    i = np.floor(q).astype(int)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(p))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                n = (i[:, 0] + dx) * 374761393 + (i[:, 1] + dy) * 668265263 + (i[:, 2] + dz) * 2147483647 + seed * 974711
                n = (n ^ (n >> 13)) * 1274126177 & 0x7FFFFFFF
                n = ((n ^ (n >> 16)) & 0xFFFF) / 32767.5 - 1
                out += n * (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
    return out


# ---------------------------------------------------------------- field -> clean triangles


def surface(f, lo, hi, cell, size, rounds=7, keep=None):
    """Meshes f = 0 inside the box lo..hi. size(points) is the wanted edge length. keep(points) -> bool drops hidden parts."""
    import openvdb

    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.ceil((hi - lo) / cell).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * cell for i in range(3)]
    pts = np.stack(np.meshgrid(*ax, indexing="ij"), -1).reshape(-1, 3)
    val = np.concatenate([f(chunk) for chunk in np.array_split(pts, 1 + len(pts) // 200000)]).reshape(n)
    g = openvdb.FloatGrid(background=float(cell * 4))
    g.copyFromArray(np.clip(val, -cell * 4, cell * 4).astype(np.float32))
    vs, quads = g.convertToQuads(0.0)
    vs = np.asarray(vs, float) * cell + lo
    bm = bmesh.new()
    bv = [bm.verts.new(v) for v in vs]
    for q in quads:
        try:
            bm.faces.new([bv[i] for i in q])
        except ValueError:
            pass
    if keep is not None:
        dead = [v for v, k in zip(bv, keep(vs)) if not k]
        bmesh.ops.delete(bm, geom=dead, context="VERTS")
    # one connected skin: throw away stray islands
    seen, best = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        stack, island = [v], []
        seen.add(v)
        while stack:
            a = stack.pop()
            island.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in seen:
                    seen.add(b)
                    stack.append(b)
        if len(island) > len(best):
            best = island
    best = set(best)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in best], context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces[:])

    def project(times=2):
        p = np.array([v.co for v in bm.verts])
        for _ in range(times):
            d = f(p)
            g, m = grad(f, p)
            p -= g * np.clip(d / np.maximum(m, 0.3), -cell, cell)[:, None]
        for v, c in zip(bm.verts, p):
            v.co = c

    def sizes():
        bm.verts.index_update()
        return size(np.array([v.co for v in bm.verts]))

    for it in range(rounds):
        s = sizes()
        long = [e for e in bm.edges if e.calc_length() > 1.36 * 0.5 * (s[e.verts[0].index] + s[e.verts[1].index])]
        if long:
            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
            bmesh.ops.triangulate(bm, faces=[x for x in bm.faces if len(x.verts) > 3], quad_method="SHORT_EDGE")
        s = sizes()
        used, short = set(), []
        for e in sorted((e for e in bm.edges if not e.is_boundary), key=lambda e: e.calc_length()):
            a, b = e.verts
            if a in used or b in used or a.is_boundary or b.is_boundary:
                continue
            if e.calc_length() > 0.72 * 0.5 * (s[a.index] + s[b.index]):
                continue
            na, nb = {x.other_vert(a) for x in a.link_edges}, {x.other_vert(b) for x in b.link_edges}
            if len(na & nb) != 2:
                continue
            short.append(e)
            used |= na | nb
        if short:
            bmesh.ops.collapse(bm, edges=short, uvs=False)
        for e in bm.edges[:]:
            if not e.is_valid or len(e.link_faces) != 2:
                continue
            a, b = e.verts
            try:
                c, d = (next(v for v in x.verts if v not in e.verts) for x in e.link_faces)
            except StopIteration:
                continue
            if any(x.other_vert(c) == d for x in c.link_edges):
                continue
            want = [4 if v.is_boundary else 6 for v in (a, b, c, d)]
            have = [len(v.link_edges) for v in (a, b, c, d)]
            now = sum((h - w) ** 2 for h, w in zip(have, want))
            then = sum((h + k - w) ** 2 for h, w, k in zip(have, want, (-1, -1, 1, 1)))
            if then < now and have[0] > 3 and have[1] > 3 and e.link_faces[0].normal.dot(e.link_faces[1].normal) > 0.8:
                bmesh.utils.edge_rotate(e, True)
        bm.normal_update()
        for _ in range(2):
            new = {}
            for v in bm.verts:
                if v.is_boundary:
                    nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
                    if len(nb) == 2:
                        new[v] = v.co * 0.5 + (nb[0].co + nb[1].co) * 0.25
                    continue
                c = sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges)
                off = (c - v.co) * 0.6
                new[v] = v.co + off - v.normal * off.dot(v.normal)
            for v, c in new.items():
                v.co = c
        project()
        bm.normal_update()
    bm.verts.index_update()
    V = np.array([v.co for v in bm.verts])
    F = np.array([[v.index for v in x.verts] for x in bm.faces])
    bm.free()
    return V, F


def occlusion(f, p, n, reach=0.9):
    """How open the sky is above each point, from the field itself."""
    occ = np.zeros(len(p))
    w = 1.0
    for d in (0.06, 0.14, 0.28, 0.5, reach):
        occ += w * np.clip(d - f(p + n * d), 0, None) / d
        w *= 0.72
    return np.clip(1 - occ * 0.42, 0.08, 1)


def soft_mesh(name, V, F, N, color, comb, ao, m, pivot=(0, 0, 0)):
    """color: rgb + fur length per vertex. comb is a world direction, projected into the surface; its length says how flat the fur lies."""
    pivot = np.asarray(pivot, float)
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in V - pivot], [], [tuple(int(i) for i in x) for x in F])
    me.update()
    o = obj(name, me, m, loc=tuple(pivot))
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices([tuple(n) for n in N])
    c = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    c.data.foreach_set("color", np.clip(color, 0, 1).astype(np.float32).ravel())
    me.color_attributes.active_color = c
    me.color_attributes.render_color_index = 0
    comb = comb - N * (comb * N).sum(1, keepdims=True)
    a = me.attributes.new("_comb", "FLOAT_VECTOR", "POINT")
    a.data.foreach_set("vector", np.stack([comb[:, 0], comb[:, 2], -comb[:, 1]], 1).astype(np.float32).ravel())  # already in glTF axes
    a = me.attributes.new("_ao", "FLOAT", "POINT")
    a.data.foreach_set("value", ao.astype(np.float32))
    return o


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- the face


def eye_axes(side=1):
    """Columns: outwards along the lid opening, back into the skull (+Y of the empty), up."""
    m = rot(rz=EYE_YAW) @ rot(rx=-EYE_PITCH) @ rot(ry=-EYE_TILT)
    if side < 0:
        s = np.diag([-1.0, 1, 1])
        m = s @ m @ s
    return m


def skull(p):
    d = ell(p, (0, 0.40, 0.24), (1.56, 1.42, 1.26))
    d = smin(d, ell(p, (0, -0.42, 0.50), (1.16, 0.94, 0.86)), 0.4)
    # full cheeks
    d = smin(d, pair(p, lambda q: ell(q, (0.94, -0.10, -0.40), (0.86, 0.94, 0.74)), 0.3), 0.45)
    d = smin(d, ell(p, (0, -0.72, -0.34), (0.90, 0.72, 0.68)), 0.4)
    # the mass the eyeballs are bedded in
    d = smin(d, pair(p, lambda q: ell(q, (0.82, -0.64, 0.10), (0.80, 0.60, 0.74), rot(rz=10)), 0.3), 0.3)
    # brow ridges, lower towards the nose: that is where the grumpiness lives
    d = smin(d, pair(p, lambda q: ell(q, (0.72, -1.02, 0.64), (0.54, 0.24, 0.17), rot(ry=-15, rz=16)), 0.25), 0.34)
    d = smin(d, pair(p, lambda q: ell(q, (0.92, -0.98, -0.42), (0.52, 0.32, 0.24), rot(ry=16, rz=20)), 0.2), 0.36)
    # bridge of the nose
    return smin(d, cone(p, (0, -1.06, 0.46), (0, -1.56, -0.24), 0.34, 0.18), 0.28)


def pads(p):
    d = pair(p, lambda q: ell(q, (0.29, -1.42, -0.66), (0.39, 0.40, 0.31), rot(ry=14, rz=14)), 0.07)
    return smin(d, ell(p, (0, -1.44, -0.48), (0.25, 0.30, 0.22)), 0.12)


def head(p):
    d = smin(skull(p), pads(p), 0.26)
    # the furrow under the nose
    d = smax(d, -cone(p, (0, -1.93, -0.52), (0, -1.90, -0.98), 0.11, 0.13), 0.09)
    for s in (1, -1):
        d = smax(d, -(np.linalg.norm(p - EYE * (s, 1, 1), axis=1) - (R_EYE + 0.062)), 0.09)
    # the mouth: room for the chin and the dark inside
    return smax(d, -ell(p, (0, -1.20, -1.10), (0.50, 0.50, 0.23)), 0.10)


def jaw(p):
    d = ell(p, (0, -1.24, -1.06), (0.35, 0.32, 0.23))
    d = smin(d, ell(p, (0, -0.70, -1.04), (0.66, 0.72, 0.30)), 0.24)
    return smax(d, -ell(p, (0, -1.10, -0.84), (0.29, 0.33, 0.14)), 0.06)


def ear_local(p, side=1):
    """Ear space: x outwards, y to the back, z from the base to the tip."""
    m = rot(rx=-10, ry=20 * side) @ rot(rz=-22 * side)
    return ((p - EAR * (side, 1, 1)) @ m) * (side, 1, 1)


def ear(p, side=1):
    """One ear in head space: a cupped, pointed shell."""
    x, y, z = ear_local(p, side).T
    H = 1.16
    t = np.clip((z + 0.30) / (H + 0.30), -0.5, 0.9999)
    s = np.maximum(1 - t, 0.004)
    c = np.clip(t, 0, 1)
    w = 0.72 * s ** 0.72 * (1 + 0.07 * np.sin(c * 3.1))
    dp = 0.50 * s ** 0.8
    x = x + 0.12 * c ** 2
    r = np.sqrt((x / w) ** 2 + (y / dp) ** 2 + 1e-9)
    outer = (r - 1) * np.minimum(w, dp)
    wi, di = np.maximum(w - 0.085, 0.02), np.maximum(dp - 0.06, 0.02)
    r2 = np.sqrt((x / wi) ** 2 + ((y + 0.26 * s ** 0.5 + 0.02) / (di * 1.12)) ** 2 + 1e-9)
    inner = (r2 - 1) * np.minimum(wi, di)
    d = smax(outer, -smax(inner, -(z + 0.10), 0.12), 0.05)
    d = smax(d, z - H + 0.06, 0.08)
    return smax(d, -(z + 0.42), 0.05)


def nose(p):
    q = p + (0, 0.045, 0)
    d = ell(q, (0, -1.70, -0.345), (0.125, 0.115, 0.125))
    d = smin(d, pair(q, lambda a: ell(a, (0.112, -1.655, -0.335), (0.108, 0.105, 0.090), rot(ry=20, rz=-18)), 0.05), 0.05)
    d = smin(d, ell(q, (0, -1.60, -0.262), (0.185, 0.115, 0.062)), 0.06)
    d = smin(d, ell(q, (0, -1.675, -0.465), (0.062, 0.075, 0.105)), 0.07)
    hole = lambda a: np.minimum(ell(a, (0.098, -1.785, -0.352), (0.036, 0.080, 0.030), rot(ry=-24)), cone(a, (0.105, -1.775, -0.362), (0.196, -1.70, -0.330), 0.017, 0.010))
    d = smax(d, -np.minimum(hole(q), hole(q * FLIP)), 0.030)
    return smax(d, -cone(q, (0, -1.838, -0.33), (0, -1.775, -0.60), 0.010, 0.014), 0.028)


# ---------------------------------------------------------------- hat, strap and collar as shapes, for shadows and dents in the fur

HAT_AT = np.array([0.03, -0.30, 1.40])
HAT_M = rot(rx=13, ry=-7)


def hat_shape(p):
    q = (p - HAT_AT) @ HAT_M
    r = np.hypot(q[:, 0], q[:, 1])
    return np.maximum(r - 0.60, np.abs(q[:, 2] - 0.22) - 0.32)


def everything(p):
    d = np.minimum(np.minimum(head(p), jaw(p)), hat_shape(p))
    d = np.minimum(d, np.minimum(ear(p, 1), ear(p, -1)))
    return np.minimum(d, np.linalg.norm(np.abs(p * (1, 0, 0)) + p * (0, 1, 1) - EYE, axis=1) - R_EYE)


def strap_path(n=64, lift=0.05):
    """From the left side of the hat, round the cheeks and under the chin, to the right side."""
    top, low = np.array([0, -0.14, 1.42]), np.array([0, -0.78, -1.34])
    mid = (top + low) / 2
    down = (low - top) / np.linalg.norm(low - top)
    solid = lambda p: np.minimum(head(p), jaw(p))
    out = []
    for i in range(n + 1):
        a = math.radians(-205 + 230 * i / n)
        d = np.array([math.cos(a), 0, 0]) - down * math.sin(a)
        t = 2.6
        for _ in range(60):
            t -= 0.8 * (solid((mid + d * t)[None])[0] - lift)
        out.append(mid + d * t)
    return np.array(out)


def near(path, p):
    """Distance from points to a polyline."""
    best = np.full(len(p), 9.0)
    for a, b in zip(path, path[1:]):
        best = np.minimum(best, cone(p, a, b, 0, 0))
    return best


# ---------------------------------------------------------------- fur colour and lay

BLACK = np.array([0.0050, 0.0050, 0.0060])
WHITE = np.array([0.84, 0.80, 0.735])
SKIN = np.array([0.42, 0.155, 0.125])
DARK = np.array([0.0105, 0.0062, 0.0060])


def mix(a, b, t):
    return a + (b - a) * t[:, None]


def white_mask(p):
    """The white of the face: moustache pads, chin and a crooked blaze up between the eyes."""
    x, y, z = p.T
    w = (0.045 * noise3(p, 5.0, 1) + 0.03 * noise3(p, 11.0, 2)) * step(0.95, 0.35, z)
    muzzle = np.hypot(x / 0.86, (z + 0.80) / 0.50) - 1
    muzzle = np.where(y < -0.55, muzzle, 1)
    cx = 0.035 * np.sin(z * 3.0 + 0.6)
    t = np.clip((z + 0.35) / 1.25, 0, 1)
    blaze = np.abs(x - cx) - (0.235 * (1 - t) ** 1.25 + 0.012)
    blaze = np.where((z > -0.6) & (z < 0.88) & (y < -0.5), blaze, 1)
    d = smin(muzzle * 0.5, blaze, 0.12) + w
    return step(0.035, -0.035, d)


def dress_head(p, n, strap):
    x, y, z = p.T
    ax = np.abs(x)
    e = np.stack([ax, y, z], 1) - EYE
    de = np.linalg.norm(e, axis=1) - R_EYE
    white = white_mask(p) * step(0.08, 0.24, de)
    col = mix(np.tile(BLACK, (len(p), 1)), WHITE, white)
    # a warm brown cast where the black coat is thin
    col += (1 - white)[:, None] * np.array([0.004, 0.002, 0.0005]) * step(0.3, -0.8, z)[:, None]
    dn = nose(p)
    length = np.full(len(p), 0.42)
    ruff = step(0.85, 1.55, ax) * step(0.30, -0.35, z) * step(-1.05, -0.45, y)
    length = length + 0.58 * ruff  # cheek ruff
    length = length + 0.25 * step(-0.55, -1.2, z) * step(-1.1, -0.6, y)
    front = step(-0.75, -1.25, y) * step(0.95, 0.55, ax)
    length = length * (1 - 0.62 * front)
    length *= 0.30 + 0.70 * step(0.05, 0.42, de)
    length = np.maximum(length, 0.12)  # never bald round the eye: bare skin shines
    muzzle = step(-1.10, -1.35, y) * step(-0.36, -0.52, z)
    length = length * (1 - muzzle) + muzzle * 0.27
    bridge = step(0.30, 0.12, ax) * step(0.35, -0.10, z) * step(-0.36, -0.28, z)
    length = length * (1 - bridge) + bridge * 0.13
    length *= step(0.02, 0.16, dn) * 0.62 + 0.38 * step(-0.012, 0.014, dn)
    # the inside of the mouth and the sockets are bare
    mouth = ell(p, (0, -1.20, -1.10), (0.50, 0.50, 0.23))
    bare = step(0.035, 0.0, mouth)
    socket = step(0.066, 0.058, de)
    length *= (1 - bare) * (1 - socket)
    col = mix(col, SKIN * 0.55, bare * step(-1.62, -1.45, y))
    col = mix(col, DARK, np.maximum(socket, bare * step(-1.45, -1.62, y)))
    col = mix(col, SKIN * 1.2, step(0.06, 0.0, dn) * white * 0.5)
    dent = step(0.05, 0.16, near(strap, p))
    length *= 0.30 + 0.70 * dent
    hat = step(-0.02, 0.12, hat_shape(p))
    length *= hat
    # the coat flows away from the nose, over the forehead and round the cheeks
    flow = unit(p - (0, -2.05, -0.42))
    flow = unit(flow + np.stack([np.sign(x) * step(0.2, 0.9, ax) * 0.35, 0 * x, -0.75 * step(0.1, -0.7, z) * step(0.5, 1.3, ax)], 1))
    flat = 0.80 - 0.25 * muzzle - 0.20 * ruff
    return np.concatenate([col, length[:, None]], 1), flow * flat[:, None]


def dress_jaw(p, n):
    x, y, z = p.T
    white = step(-0.55, -0.75, y + 0.05 * noise3(p, 6, 4))
    col = mix(np.tile(BLACK, (len(p), 1)), WHITE, white)
    inside = step(0.03, 0.0, ell(p, (0, -1.10, -0.84), (0.31, 0.35, 0.16))) * step(-1.02, -0.95, z)
    lip = step(-0.955, -0.90, z) * step(-1.35, -1.50, y)
    length = (0.28 + 0.55 * step(-1.05, -1.32, z) * step(-1.50, -1.15, y)) * (1 - inside) * (1 - 0.8 * lip)
    col = mix(col, SKIN * 0.6, inside)
    flow = unit(np.stack([x * 0.8, np.full(len(p), 0.55), np.full(len(p), -0.75)], 1))
    return np.concatenate([col, length[:, None]], 1), flow * 0.7


def dress_ear(p, n, side):
    q = ear_local(p, side)
    x, y, z = q.T
    s = np.maximum(1 - np.clip((z + 0.30) / 1.46, 0, 1), 0.01)
    m = rot(rx=-10, ry=20 * side) @ rot(rz=-22 * side)
    nl = (n @ m) * (side, 1, 1)
    front = step(-0.05, -0.45, nl[:, 1])
    c = np.clip((z + 0.30) / 1.46, 0, 1)
    across = (x + 0.12 * c ** 2) / (0.72 * s ** 0.72 + 1e-6)
    inner = front * step(0.93, 0.80, np.abs(across)) * step(1.08, 0.92, z)
    deep = step(0.75, 0.0, z)
    rosy = mix(np.array([0.215, 0.098, 0.084]), np.array([0.060, 0.024, 0.021]), deep)
    col = mix(np.tile(BLACK, (len(p), 1)), rosy, inner)
    tuft = inner * step(0.05, -0.50, across) * step(0.85, 0.15, z)
    tuft = np.maximum(tuft, inner * step(0.35, 0.05, z) * 0.75)
    col = mix(col, WHITE * 0.72, step(0.15, 0.6, tuft) * 0.92)
    length = 0.30 * (1 - inner) + inner * 0.11 + 0.90 * tuft
    length *= 0.35 + 0.65 * step(1.12, 0.8, z)
    up = np.array([0.0, 0.0, 1.0])
    flow = np.where(tuft[:, None] > 0.25, np.array([0.70, -0.55, 0.62]), up)
    flow = unit((flow * (side, 1, 1)) @ m.T)
    return np.concatenate([col, length[:, None]], 1), flow * (0.85 - 0.45 * tuft)[:, None]


# ---------------------------------------------------------------- eyelids

A_IN, A_OUT = 61.0, 57.0


def lid(upper, side, close, nu=30):
    """Vertices of one eyelid around the eyeball at (0,0,0). close: 0 = wide open, 1 = shut. Returns grid points and masks."""
    axes = eye_axes(1)
    H, F, U = axes[:, 0], -axes[:, 1], axes[:, 2]
    sg = 1 if upper else -1
    rows = [(0.000, 5.0), (0.003, 1.0), (0.014, -0.4), (0.027, 0.2), (0.034, 1.5), (0.040, 3.2)]
    grid = []
    for i in range(nu + 1):
        u = i / nu
        a = -84 + 168 * (u + 0.035 * math.sin(2 * math.pi * u * 2))
        A = A_IN if a < 0 else A_OUT
        k = min(abs(a) / A, 1)
        mid = -13 * float(step(-34, -66, np.array(a)))
        if upper:
            wide = 49 * (1 - k ** 2.2) ** 0.72 * (1 - 0.24 * float(step(8, -46, np.array(a))))
            shut = -17 * (1 - k ** 2.0) ** 0.9
        else:
            wide = -42 * (1 - k ** 2.0) ** 0.66
            shut = -17 * (1 - k ** 2.0) ** 0.9 - 0.6
        edge = mid + wide + (shut - wide) * close
        lipped = 1 - float(step(0.985, 1.10, np.array(abs(a) / A)))
        far = sg * 82.0
        col = []
        for j in range(15):
            if j < len(rows):
                r, de = rows[j]
                e = edge + sg * (de * (0.35 + 0.65 * lipped) - 2.4 * (1 - lipped) * (j < 5))
                r = R_EYE + r * (0.75 + 0.25 * lipped)
                bald = lipped * (1, 1, 1, 0.9, 0.35, 0)[j]
            else:
                t = (j - len(rows) + 1) / (15 - len(rows))
                e0 = edge + sg * 3.2
                e = e0 + (far - e0) * t
                r = R_EYE + 0.040 + 0.030 * math.sin(min(t * 2.2, 1) * math.pi / 2) - 0.05 * t ** 3
                bald = 0
            ea, aa = math.radians(e), math.radians(a)
            d = math.cos(ea) * (math.sin(aa) * H + math.cos(aa) * F) + math.sin(ea) * U
            col.append((d, r, min(t / 0.12, 1) if j >= len(rows) else (0 if j == 0 else 1 - lipped), bald, min(max((j - 3) / 5, 0), 1)))
        grid.append(col)
    # further out the lid runs into the skin of the face
    d, r, out = (np.array([c[k] for col in grid for c in col], float) for k in range(3))
    face = np.minimum(skin_from_eye(d) + 0.004, R_EYE * 1.45)
    r += (smax(r, face, 0.06) - r) * out
    q = d * r[:, None] * (side, 1, 1)
    n = len(grid[0])
    return [[(q[i * n + j], j, c[3], c[4]) for j, c in enumerate(col)] for i, col in enumerate(grid)]


def skin_from_eye(d):
    """How far from the middle of the eyeball the skin of the face lies in each direction (as if there were no socket)."""
    solid = lambda p: smin(skull(p), pads(p), 0.26)
    lo, hi = np.full(len(d), R_EYE * 0.6), np.full(len(d), R_EYE * 1.7)
    for _ in range(24):
        m = (lo + hi) / 2
        inside = solid(EYE + d * m[:, None]) < 0
        lo, hi = np.where(inside, m, lo), np.where(inside, hi, m)
    return lo


def build_lids(m):
    out = []
    for side in (1, -1):
        for upper in (True, False):
            name = f"cat_lid_{'upper' if upper else 'lower'}_{'L' if side > 0 else 'R'}"
            keys = [lid(upper, side, c) for c in (0.0, 0.5, 1.0)]
            nu, nv = len(keys[0]), len(keys[0][0])
            V = np.array([c[0] for col in keys[0] for c in col])
            F = []
            for i in range(nu - 1):
                for j in range(nv - 1):
                    q = [i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1]
                    if (side > 0) != upper:
                        q = q[::-1]
                    F += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] if (i + j) % 2 else [[q[0], q[1], q[3]], [q[1], q[2], q[3]]]
            N = np.zeros_like(V)
            for a, b, c in F:
                n = np.cross(V[b] - V[a], V[c] - V[a])
                for k in (a, b, c):
                    N[k] += n
            N = unit(N)
            if (N * unit(V)).sum() < 0:
                F, N = [f[::-1] for f in F], -N
            bald = np.array([c[2] for col in keys[0] for c in col])
            far = np.array([c[3] for col in keys[0] for c in col])
            col = mix(np.tile(BLACK, (len(V), 1)), DARK, bald)
            length = (1 - np.minimum(bald * 1.8, 1)) * (0.22 + 0.55 * far)
            away = np.tile(np.array([1.0 * side, 0.45, 0.42 if upper else -0.8]), (len(V), 1))
            ao = np.where(np.arange(len(V)) % nv < 2, 0.35, 1.0) * (0.62 + 0.38 * (1 - far) if upper else 0.85 + 0.15 * (1 - far))
            pivot = EYE * (side, 1, 1)
            o = soft_mesh(name, V + pivot, F, N, np.concatenate([col, length[:, None]], 1), unit(away) * 0.8, ao, m, pivot)
            o.shape_key_add(name="open", from_mix=False)
            for key, pts in (("half", keys[1]), ("blink", keys[2])):
                k = o.shape_key_add(name=key, from_mix=False)
                k.data.foreach_set("co", np.array([c[0] for col in pts for c in col]).astype(np.float32).ravel())
            out.append(o)
    return out


# ---------------------------------------------------------------- whiskers


def build_whiskers(m):
    """Real whiskers: thick at the root, hair-thin and sweeping at the tip. UV.x = 0 at the root, 1 at the tip; UV.y = its own number."""
    rnd = random.Random(51)
    hairs = []
    for side in (1, -1):
        for row in range(4):
            for k in range(4 if row in (1, 2) else 3):
                root = np.array([0.24 + 0.115 * k + 0.03 * row, -2.6, -0.545 - 0.095 * row + 0.012 * k])
                aim = np.array([0.86 + 0.05 * k, -0.42 + 0.10 * k, 0.30 - 0.24 * row + 0.05 * k])
                hairs.append((side, root, aim, rnd.uniform(1.35, 1.75) + 0.42 * (row in (1, 2)) + 0.10 * k, 0.34, 0.0088))
        for k in range(4):
            root = np.array([0.56 + 0.10 * k, -2.6, 0.70 + 0.045 * math.sin(k * 1.2)])
            aim = np.array([0.28 + 0.20 * k, -0.75, 0.62])
            hairs.append((side, root, aim, rnd.uniform(0.62, 0.92), 0.10, 0.0062))
        for k in range(2):
            hairs.append((side, np.array([1.42, -2.6, -0.62 - 0.12 * k]), np.array([1.0, -0.3, -0.1 - 0.2 * k]), 0.75, 0.3, 0.006))
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    ns, nr = 11, 4
    for side, root, aim, length, droop, rad in hairs:
        root = root * (1 + rnd.uniform(-0.02, 0.02))
        aim = unit((aim + np.array([rnd.uniform(-0.08, 0.08) for _ in range(3)]))[None])[0]
        for _ in range(80):  # find the skin
            root = root + (0, 0.8 * head(root[None])[0], 0)
        root = root - aim * 0.03
        tone = rnd.random()
        rings = []
        for i in range(ns):
            t = i / (ns - 1)
            bend = np.array([-0.02, 0.62 * t * t, -droop * t ** 2.1])
            c = root + aim * length * t + bend * length * 0.62
            r = rad * (1 - t) ** 0.8 + 0.0016
            sideways = unit(np.cross(aim, (0, 0, 1))[None])[0]
            up = np.cross(sideways, aim)
            ring = []
            for j in range(nr):
                a = 2 * math.pi * j / nr
                ring.append(bm.verts.new((c + (sideways * math.cos(a) + up * math.sin(a)) * r) * (side, 1, 1)))
            rings.append(ring)
        for i in range(ns - 1):
            for j in range(nr):
                q = [rings[i][j], rings[i][(j + 1) % nr], rings[i + 1][(j + 1) % nr], rings[i + 1][j]]
                f = bm.faces.new(q if side < 0 else q[::-1])
                for l in f.loops:
                    l[lay].uv = (next(k for k, r in enumerate(rings) if l.vert in r) / (ns - 1), tone)
    return from_bm("cat_whiskers", bm, m, smooth=180)


# ---------------------------------------------------------------- hat and collar


def place(o, m=HAT_M, at=HAT_AT):
    o.matrix_world = Matrix.Translation(Vector(at)) @ Matrix(m.tolist()).to_4x4() @ o.matrix_world
    return o


def cord(name, path, r, m, closed=False, sides=8):
    return tube(name, [tuple(p) for p in path], r, m, seg=sides, closed=closed, caps=not closed)


def ring(r, z, n=56):
    return [(r * math.sin(2 * math.pi * i / n), -r * math.cos(2 * math.pi * i / n), z) for i in range(n)]


def build_hat(strap, felt, gold, brass, plate):
    parts = []
    prof = [(0.555, -0.14), (0.578, -0.10), (0.588, 0.04), (0.600, 0.28), (0.612, 0.45), (0.604, 0.500), (0.575, 0.532), (0.50, 0.548), (0.30, 0.562), (0.0, 0.568)]
    wob = lambda a, r, z: r * (1 + 0.006 * math.sin(3 * a + z * 5) + 0.004 * math.sin(7 * a - z * 9))
    parts.append(lathe("h", prof, felt, seg=56, uv=(4, 1), wobble=wob))
    parts.append(cord("b1", ring(0.612, 0.015), 0.036, gold, True))
    parts.append(cord("b2", ring(0.606, 0.092), 0.022, gold, True, 6))
    parts.append(cord("b3", ring(0.622, 0.478), 0.036, gold, True))
    parts.append(lathe("k", [(0.0, 0.548), (0.075, 0.552), (0.088, 0.575), (0.078, 0.602), (0.045, 0.622), (0.0, 0.630)][::1], brass, seg=20))
    # front badge
    a = [(0.165 * math.cos(2 * math.pi * i / 40), 0.165 * math.sin(2 * math.pi * i / 40)) for i in range(40)]
    b = kit.outline("badge", a, 0.05, plate, loc=(0, -0.655, 0.285), rot=(math.radians(-3), 0, 0), bevel=0.014, face_uv=(-0.165, -0.165, 0.165, 0.165))
    for l in b.data.uv_layers[0].data:
        l.uv = (l.uv[0] * 0.5, l.uv[1] * 0.5)
    parts.append(b)
    for s in (1, -1):
        for z in (0.17, 0.285, 0.40):
            an = s * 0.60
            parts.append(kit.ball("stud", 0.034, brass, loc=(0.618 * math.sin(an), -0.618 * math.cos(an), z), seg=10, rings=6, scale=(1, 1, 1)))
        an = s * 1.45  # where the strap is fixed
        parts.append(kit.ball("knob", 0.062, brass, loc=(0.625 * math.sin(an), -0.625 * math.cos(an), 0.05), seg=14, rings=8))
    bpy.context.view_layer.update()
    for o in parts:
        place(o)
    ends = [HAT_AT + HAT_M @ np.array([0.635 * math.sin(s * 1.45), -0.635 * math.cos(1.45), 0.03]) for s in (1, -1)]
    keep = [p for p in strap if hat_shape(p[None])[0] > 0.05]
    first, last = (ends[0], ends[1]) if keep[0][0] > 0 else (ends[1], ends[0])
    parts.append(cord("strap", [first] + keep + [last], 0.036, gold, sides=8))
    return join("cat_hat", parts)


COLLAR_Z = -1.40


def neck(p):
    d = cone(p, (0, 0.35, -0.60), (0, 0.42, -2.40), 1.10, 1.28)
    d = smin(d, ell(p, (0, 0.38, -3.35), (1.72, 1.42, 1.75)), 0.6)
    d = smin(d, pair(p, lambda q: ell(q, (1.34, 0.85, -3.45), (1.12, 1.20, 1.75)), 0.4), 0.5)
    return smin(d, ell(p, (0, -0.22, -2.60), (0.80, 0.80, 1.0)), 0.5)


def collar_path(n=72, lift=0.0):
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        d = np.array([math.sin(a), -math.cos(a), -0.13 * math.cos(a)])
        c, t = np.array([0, 0.40, COLLAR_Z + 0.02]), 2.4
        for _ in range(50):
            t -= 0.8 * (neck((c + d * t)[None])[0] - lift)
        out.append(c + d * t)
    return np.array(out)


TAG = np.array([0.0, -1.20, -1.64])  # the nameplate on the front of the collar
TAG_W, TAG_H, TAG_BEND = 1.12, 0.4725, 1.18


def build_collar(leather, gold, brass, plate):
    path = collar_path(lift=0.05)
    n = len(path)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    sec = [(-0.03, -0.125), (0.022, -0.130), (0.040, -0.105), (0.046, 0.0), (0.040, 0.105), (0.022, 0.130), (-0.03, 0.125)]
    rings = []
    for i in range(n):
        t = unit((path[(i + 1) % n] - path[i - 1])[None])[0]
        out = path[i] - (0, 0.40, path[i][2])
        out = unit((out - t * (out @ t))[None])[0]
        up = np.cross(out, t)
        up = up if up[2] > 0 else -up
        rings.append([bm.verts.new(path[i] + out * a + up * b) for a, b in sec])
    for i in range(n):
        for j in range(len(sec) - 1):
            f = bm.faces.new([rings[i][j], rings[(i + 1) % n][j], rings[(i + 1) % n][j + 1], rings[i][j + 1]])
            for l, (di, dj) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                l[lay].uv = ((i + di) / n * 24, (j + dj) / (len(sec) - 1))
    parts = [from_bm("c", bm, leather, smooth=50)]
    front = collar_path(4, 0.05)[0]
    print("  collar front", front)
    w, h, r = TAG_W / 2, TAG_H / 2, 0.115
    pts = []
    for cx, cz, a0 in ((w - r, h - r, 0), (-w + r, h - r, 90), (-w + r, -h + r, 180), (w - r, -h + r, 270)):
        pts += [(cx + r * math.cos(math.radians(a0 + 15 * k)), cz + r * math.sin(math.radians(a0 + 15 * k))) for k in range(7)]
    tag = kit.outline("tag", pts, 0.055, plate, bevel=0.018, seg=2, face_uv=(-w, -h, w, h))
    for l in tag.data.uv_layers[0].data:
        l.uv = (l.uv[0], 1 - (1 - l.uv[1]) * 432 / 1024)
    rivets = [kit.ball("rivet", 0.036, brass, loc=(x, -0.004, 0), seg=12, rings=8, scale=(1, 0.7, 1)) for x in (-0.462, 0.462)]
    for o in [tag] + rivets:  # bend it round the neck
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.transform(o.matrix_world if o is tag else Matrix.Translation(o.location))
        o.location = (0, 0, 0)
        if o is tag:
            for i in range(1, 16):
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(-w + TAG_W * i / 16, 0, 0), plane_no=(1, 0, 0), dist=1e-5)
        for v in bm.verts:
            a = v.co.x / TAG_BEND
            rr = TAG_BEND - v.co.y
            v.co.x, v.co.y = rr * math.sin(a), TAG_BEND - rr * math.cos(a)
        bm.to_mesh(o.data)
        bm.free()
        shade(o, 35)
        o.location = tuple(TAG)
        o.rotation_euler = (math.radians(-6), 0, 0)
        parts.append(o)
    return join("cat_collar", parts)


def build_chest(m):
    size = lambda p: 0.13 + 0.12 * step(0.0, 0.9, p[:, 1]) + 0.05 * step(-3.2, -4.5, p[:, 2])
    V, F = surface(neck, (-3, -1.9, -4.6), (3, 1.3, -0.35), 0.11, size, 6)
    N, _ = grad(neck, V)
    x, y, z = V.T
    edge = 0.62 + 0.16 * step(-1.6, -2.4, z) - 0.42 * step(-2.9, -4.4, z) + 0.07 * noise3(V, 4, 6)
    white = step(0.06, -0.06, np.abs(x) - edge) * step(0.25, -0.1, y)
    col = mix(np.tile(BLACK, (len(V), 1)), WHITE, white)
    band = near(np.vstack([collar_path(), collar_path()[:1]]), V)
    above = step(COLLAR_Z - 0.05, COLLAR_Z + 0.10, z + 0.13 * np.clip(-y, 0, 1))
    length = (0.62 + 0.38 * white) * (step(0.17, 0.55, band) * (1 - above) + (0.09 + 0.36 * step(0.24, 0.80, band)) * above) + 0.004
    q = np.abs(V - TAG) - (TAG_W / 2, 9, TAG_H / 2)
    tag = np.maximum(q[:, 0], q[:, 2])
    length *= np.where(y < 0, 0.38 + 0.62 * step(-0.02, 0.30, tag), 1)
    flow = unit(np.stack([x * 0.5 + 0.22 * noise3(V, 2.2, 8), np.full(len(V), 0.0), np.full(len(V), -1.0)], 1))
    solid = lambda p: np.minimum(np.minimum(neck(p), jaw(p)), head(p))
    ao = occlusion(solid, V + N * 0.02, N)
    return soft_mesh("cat_chest", V, F, N, np.concatenate([col, length[:, None]], 1), flow * 0.62, ao, m)


# ---------------------------------------------------------------- the white glove

TOES = [(-0.415, -3.63, -0.05, -17), (-0.148, -3.80, -0.01, -5), (0.148, -3.81, -0.01, 5), (0.415, -3.65, -0.05, 17)]
KNUCKLE, WRIST = -3.46, -2.92


def paw(p):
    along = np.clip((0.4 - p[:, 1]) / 3.35, 0, 1)
    radius = 0.63 - 0.245 * along ** 0.85 + 0.018 * np.sin(along * 7.0) - 0.13 * step(-2.55, -3.35, p[:, 1])
    d = smax(np.hypot(p[:, 0], p[:, 2] * 0.94) - radius, -p[:, 1] - 3.45, 0.2)
    d = np.where(p[:, 1] > 0.4, np.linalg.norm((p - (0, 0.4, 0)) * (1, 1, 0.94), axis=1) - radius, d)
    d = smin(d, ell(p, (0, -3.30, 0.0), (0.49, 0.62, 0.30)), 0.28)
    d = smin(d, ell(p, (0.40, -2.98, -0.13), (0.12, 0.19, 0.13), rot(rz=12)), 0.12)
    toes = None
    for x, y, z, a in TOES:
        t = ell(p, (x, y, z), (0.178, 0.285, 0.215), rot(rz=a))
        t = smin(t, ell(p, (x * 0.96, y + 0.10, z + 0.09), (0.150, 0.21, 0.15), rot(rz=a, rx=14)), 0.10)
        toes = t if toes is None else smin(toes, t, 0.045)
    d = smin(d, toes, 0.13)
    return smin(d, beans(p), 0.035)


def beans(p):
    d = smin(ell(p, (0, -3.33, -0.245), (0.21, 0.17, 0.095)), pair(p, lambda q: ell(q, (0.155, -3.21, -0.245), (0.125, 0.15, 0.09)), 0.05), 0.06)
    for x, y, z, a in TOES:
        d = np.minimum(d, ell(p, (x * 1.01, y - 0.075, z - 0.172), (0.098, 0.140, 0.080), rot(rz=a)))
    return np.minimum(d, ell(p, (0.04, -2.72, -0.36), (0.10, 0.12, 0.07)))


def build_paw(m):
    size = lambda p: 0.066 - 0.024 * step(0.09, 0.02, beans(p)) + 0.075 * step(-3.0, -2.2, p[:, 1]) + 0.07 * step(-1.4, -0.4, p[:, 1])
    V, F = surface(paw, (-0.9, -4.5, -0.9), (0.9, 1.3, 0.9), 0.055, size, 7)
    N, _ = grad(paw, V, 0.01)
    x, y, z = V.T
    white = step(-2.42, -2.52, y + 0.10 * noise3(V, 4.5, 3) + 0.05 * noise3(V, 11, 5))
    col = mix(np.tile(BLACK, (len(V), 1)), WHITE, white)
    pink = step(0.022, 0.006, beans(V)) * step(0.35, -0.10, N[:, 2])
    col = mix(col, SKIN * np.array([1.05, 1.05, 1.08]), pink)
    col = mix(col, WHITE * np.array([1.0, 0.80, 0.74]), step(0.09, 0.02, beans(V)) * (1 - pink) * 0.6 * step(0.2, -0.3, N[:, 2]))
    length = 0.80 - 0.42 * step(-2.6, -3.3, y) + 0.12 * step(-0.05, -0.2, z) * step(-3.0, -3.4, y)
    length *= 1 - pink
    length *= 0.45 + 0.55 * step(0.0, 0.10, beans(V))
    flow = np.tile(np.array([0.0, -1.0, 0.0]), (len(V), 1)) + np.stack([x * 0, y * 0, -0.25 * step(-3.6, -4.1, y)], 1)
    ao = occlusion(paw, V + N * 0.01, N, 0.7)
    # narrow gaps between the toes deserve more shadow than the wide samples give them
    ao *= 1 - 0.45 * step(0.02, -0.03, paw(V + N * 0.10) - 0.085) * step(-3.3, -3.5, y)
    # the sleeve comes out of the dark: no edge light at the elbow, or the arm looks cut off there
    ao *= 1 - 0.85 * step(-1.9, -0.7, y)
    o = soft_mesh("cat_paw", V, F, N, np.concatenate([col, length[:, None]], 1), unit(flow) * 0.78, ao, m)

    arm = bpy.data.armatures.new("cat_paw_rig")
    rig = bpy.data.objects.new("cat_paw_rig", arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    joints = {"arm": ((0, 0, 0), (0, WRIST, 0), None), "wrist": ((0, WRIST, 0), (0, KNUCKLE, 0), "arm")}
    for i, (tx, ty, tz, a) in enumerate(TOES):
        joints[f"toe{i}"] = ((tx * 0.86, KNUCKLE, 0.02), (tx, ty - 0.35, 0.0), "wrist")
    for name, (h, t, parent) in joints.items():
        b = arm.edit_bones.new(name)
        b.head, b.tail = h, t
        b.roll = 0
        if parent:
            b.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    w_wrist = step(WRIST + 0.42, WRIST - 0.30, y)
    w_toe = step(KNUCKLE + 0.10, KNUCKLE - 0.26, y)
    pull = np.stack([np.exp(-((x - (t[0] * (0.86 + 0.14 * np.clip((KNUCKLE - y) / 0.4, 0, 1)))) / 0.085) ** 2) + 1e-9 for t in TOES], 1)
    pull = pull ** 1.5
    pull /= pull.sum(1, keepdims=True)
    W = {"arm": 1 - w_wrist, "wrist": w_wrist * (1 - w_toe)}
    for i in range(4):
        W[f"toe{i}"] = w_wrist * w_toe * pull[:, i]
    for name, w in W.items():
        g = o.vertex_groups.new(name=name)
        for i, v in enumerate(w):
            if v > 0.002:
                g.add([i], float(v), "REPLACE")
    o.parent = rig
    mod = o.modifiers.new("rig", "ARMATURE")
    mod.object = rig
    return o


# ---------------------------------------------------------------- teeth and tongue


def build_mouth(tooth, wet):
    parts = []
    for s in (1, -1):
        parts.append(lathe("fang", [(0.0, -0.13), (0.012, -0.118), (0.027, -0.055), (0.038, 0.01), (0.038, 0.06)], tooth, seg=8, loc=(0.185 * s, -1.56, -0.90), rot=(math.radians(-6), 0, 0)))
    up = join("cat_teeth", parts)
    tongue = kit.ball("tongue", 0.2, wet, loc=(0, -1.12, -0.925), seg=20, rings=12, scale=(0.92, 1.62, 0.36), rot=(math.radians(6), 0, 0))
    tongue = join("cat_tongue", [tongue], origin=tuple(HINGE))
    return [up, tongue]


# ---------------------------------------------------------------- everything together


def build(only=None):
    want = lambda n: only is None or n in only
    fur = mat("cat_fur", "#808080", rough=0.8)
    out = []
    strap = strap_path()
    if want("head"):
        def size(p):
            de = np.linalg.norm(np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1) - EYE, axis=1)
            dm = np.linalg.norm((p - (0, -1.55, -0.62)) / (1.2, 1, 1), axis=1)
            s = 0.085 + 0.10 * step(-0.2, 0.7, p[:, 1]) + 0.10 * step(0.6, 1.4, p[:, 1])
            return np.minimum(s, 0.050 + 0.07 * np.minimum(np.clip(de - 0.66, 0, 9), np.clip(dm - 0.55, 0, 9)))
        hidden = lambda p: np.linalg.norm(np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], 1) - (EYE + (0.05, 0.20, 0)), axis=1) > R_EYE - 0.02
        V, F = surface(head, (-2.1, -2.2, -1.7), (2.1, 2.1, 1.8), 0.07, size, 8, hidden)
        N, _ = grad(head, V)
        col, comb = dress_head(V, N, strap)
        out.append(soft_mesh("cat_head", V, F, N, col, comb, occlusion(everything, V + N * 0.02, N), fur))
    if want("jaw"):
        V, F = surface(jaw, (-1, -1.9, -1.6), (1, 0.3, -0.5), 0.05, lambda p: 0.060 + 0.06 * step(-1.0, -0.3, p[:, 1]), 6, lambda p: p[:, 1] < -0.25)
        N, _ = grad(jaw, V)
        col, comb = dress_jaw(V, N)
        solid = lambda p: np.minimum(jaw(p), smin(skull(p), pads(p), 0.26))
        out.append(soft_mesh("cat_jaw", V, F, N, col, comb, occlusion(solid, V + N * 0.02, N, 0.5), fur, HINGE))
    if want("ears"):
        for s, n in ((1, "L"), (-1, "R")):
            f = lambda p, s=s: ear(p, s)
            lo, hi = (0.1, -0.9, 0.3), (2.3, 1.3, 2.7)
            box = (lo, hi) if s > 0 else ((-hi[0], lo[1], lo[2]), (-lo[0], hi[1], hi[2]))
            V, F = surface(f, *box, 0.045, lambda p: np.full(len(p), 0.082), 6, lambda p: head(p) > -0.16)
            N, _ = grad(f, V)
            col, comb = dress_ear(V, N, s)
            solid = lambda p, s=s: np.minimum(np.minimum(ear(p, s), head(p)), hat_shape(p))
            out.append(soft_mesh("cat_ear_" + n, V, F, N, col, comb, occlusion(solid, V + N * 0.02, N), fur, EAR * (s, 1, 1)))
    if want("lids"):
        out += build_lids(fur)
    if want("nose"):
        V, F = surface(nose, (-0.4, -2.1, -0.75), (0.4, -1.35, -0.05), 0.022, lambda p: np.full(len(p), 0.032), 6, lambda p: head(p) > -0.05)
        N, _ = grad(nose, V, 0.006)
        pit = step(0.004, -0.045, nose(V + N * 0.05) - 0.05)
        col = mix(np.tile(np.array([0.33, 0.110, 0.095]), (len(V), 1)), np.array([0.030, 0.010, 0.010]), np.clip(pit * 1.4, 0, 1))
        rimdark = step(0.045, 0.0, head(V))
        col = mix(col, np.array([0.055, 0.020, 0.019]), rimdark * 0.75)
        out.append(soft_mesh("cat_nose", V, F, N, np.concatenate([col, np.ones((len(V), 1))], 1), N * 0, np.clip(occlusion(nose, V, N, 0.2), 0.2, 1), mat("cat_nose", "#7a4038", rough=0.35)))
    if want("whiskers"):
        out.append(build_whiskers(mat("cat_whisker", "#f4ead8", rough=0.4)))
    felt = kit.lib("felt", "#c01f24", key="cat_felt")
    gold, brass = mat("cat_braid", "#e0ad48", rough=0.4, metal=1), mat("cat_brass", "#dca850", rough=0.25, metal=1)
    plate = mat("cat_plate", tex="cat_brass", rough=0.28, metal=1)
    if want("hat"):
        out.append(build_hat(strap, felt, gold, brass, plate))
    if want("collar"):
        out.append(build_collar(mat("cat_leather", "#8e1518", rough=0.42), gold, brass, plate))
    if want("chest"):
        out.append(build_chest(fur))
    if want("paw"):
        out.append(build_paw(fur))
    if want("mouth"):
        out += build_mouth(mat("cat_tooth", "#f3ead6", rough=0.2), mat("cat_tongue", "#c4605c", rough=0.3))
    for s, n in ((1, "L"), (-1, "R")):
        e = marker("M_eye_" + n, tuple(EYE * (s, 1, 1)))
        e.rotation_euler = Matrix(eye_axes(s).tolist()).to_euler()
    return out


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    objs = build(args[1].split(",") if args[:1] == ["--only"] else None)
    total = 0
    for o in objs:
        o.data.calc_loop_triangles()
        total += len(o.data.loop_triangles)
        print(f"  {o.name:18s} {len(o.data.loop_triangles):6d} tris")
    print("  TOTAL", total)
    path = os.path.join(kit.ROOT, "public", "assets", "cat.glb")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True, export_apply=False, export_attributes=True,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_morph=True, export_morph_normal=True,
                              export_skins=True, export_animations=False, export_image_format="WEBP", export_image_quality=88)
    print("  wrote", path, os.path.getsize(path) // 1024, "KB")
