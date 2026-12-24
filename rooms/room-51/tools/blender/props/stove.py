"""The fireplace: a cocoa tin as stove with a candle stub inside, a drinking straw as flue, a school ruler as mantelpiece,
the lost wedding ring under its glass dome, and three glove fingers as Christmas stockings.

Textures (tools/textures/labels/stove_*.js, each rendered as colour, _r roughness and _n normal):
  stove_tin     the printed wrap of the tin; u = once around (seam at the wall side), 501.5 px per unit
  stove_bits    ruler, letter tiles, straw, matches, holly, plain paints (regions in BITS)
  stove_metals  copper coins, engraved gold, thimble (regions in METALS)
"""
import random

from kit import *

rnd = random.Random(51)
uni = rnd.uniform

CX, CY, R = 3.3, -0.1, 0.65  # the tin
Z0, Z1 = 0.12, 1.54  # its body, without the lid
T = 0.014  # thickness of the tinplate
HALF, SILL, SPRING = 0.35, 0.42, 0.85  # the fire opening: half width, sill, height where the arch begins
FLAME = (3.42, -0.1, 0.72)
FLUE_Y = -0.32
XF, XB, YN, YS, ZU, ZT = 3.45, 4.0, 1.3, -1.5, 1.94, 2.06  # ruler: front, back, north end, south end, underside, top

BITS = {  # x, y, w, h in pixels of a 2048 x 2048 picture
    "under": (0, 0, 2048, 402), "top": (0, 406, 2048, 402), "edge": (0, 812, 2048, 76), "tiles": (0, 896, 1536, 256), "maple": (1544, 896, 504, 256),
    "straw": (0, 1160, 1320, 512), "candy": (1330, 1160, 256, 256), "paper": (1594, 1160, 256, 256), "leaf": (1330, 1424, 256, 512),
    "button": (0, 1684, 360, 176), "velvet": (0, 1868, 360, 176), "match": (370, 1684, 940, 360), "candle": (1858, 1160, 186, 256),
    "lacquer": (1330, 1942, 714, 102),
}
for _i, _k in enumerate(["head", "berry", "char", "wax", "nut", "stem", "string", "paint", "cream", "tallow", "horn"]):
    BITS[_k] = (1594 + _i % 3 * 128, 1424 + _i // 3 * 128, 120, 120)
METALS = {"cat": (0, 0, 512, 512), "hotel": (512, 0, 512, 512), "ring": (0, 520, 1024, 96), "thimble": (0, 624, 1024, 330), "gold": (4, 966, 490, 52), "copper": (516, 966, 246, 52), "steel": (774, 966, 246, 52)}


def m_tin():
    return mat("stove_tin", tex="stove_tin", rough_tex="stove_tin_r", normal_tex="stove_tin_n")


def m_bits():
    return mat("stove_bits", tex="stove_bits", rough_tex="stove_bits_r", normal_tex="stove_bits_n")


def m_metals():
    return mat("stove_metals", tex="stove_metals", rough_tex="stove_metals_r", normal_tex="stove_metals_n", metal=1.0)


# ---------------------------------------------------------------- helpers


def uvmap(o, fn):
    """fn(position, face normal, u, v) -> new (u, v) for every corner."""
    me = o.data
    lay = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    for p in me.polygons:
        n = p.normal.copy()
        for li in p.loop_indices:
            lay.data[li].uv = fn(me.vertices[me.loops[li].vertex_index].co, n, *lay.data[li].uv)
    return o


def px(region, u, v, size=(2048, 2048)):
    """u, v in 0..1 (v upwards) inside a region of an atlas -> texture coordinates."""
    x, y, w, h = region
    return (x + u * w) / size[0], 1 - (y + (1 - v) * h) / size[1]


def fit(o, region, size=(2048, 2048), turn=False, pad=0.03):
    """Squeezes the UVs an object already has into a region of an atlas."""
    lay = o.data.uv_layers["UVMap"].data
    us, vs = [d.uv[0] for d in lay], [d.uv[1] for d in lay]
    u0, v0, du, dv = min(us), min(vs), max(max(us) - min(us), 1e-6), max(max(vs) - min(vs), 1e-6)

    def f(co, n, u, v):
        a, b = pad + (1 - 2 * pad) * (u - u0) / du, pad + (1 - 2 * pad) * (v - v0) / dv
        return px(region, *((b, a) if turn else (a, b)), size)

    return uvmap(o, f)


def swatch(o, name):
    return fit(o, BITS[name], pad=0.12)


def metal(o, name):
    return fit(o, METALS[name], (1024, 1024), pad=0.06)


def surf(name, rows, m, uv=None, closed=True, flip=False, cap0=False, cap1=False, smooth=60):
    """A skin over rows of points (each row the same length). closed: rows run around. uv(j, i) with i up to len(row)."""
    n = len(rows[0])
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    uv = uv or (lambda j, i: (i / n, j / (len(rows) - 1)))
    for j in range(len(rows) - 1):
        for i in range(n if closed else n - 1):
            k = (i + 1) % n
            q = [(vs[j][i], j, i), (vs[j][k], j, i + 1), (vs[j + 1][k], j + 1, i + 1), (vs[j + 1][i], j + 1, i)]
            q = q[::-1] if flip else q
            f = bm.faces.new([a for a, _, _ in q])
            for loop, (_, a, b) in zip(f.loops, q):
                loop[lay].uv = uv(a, b)
    for on, j in ((cap0, 0), (cap1, len(rows) - 1)):
        if on:
            f = bm.faces.new(vs[j] if (j == 0) == flip else vs[j][::-1])
            for loop, i in zip(f.loops, range(n) if (j == 0) == flip else range(n)[::-1]):
                loop[lay].uv = uv(j, i)
    return from_bm(name, bm, m, smooth=smooth)


def move(o, m):
    """Applies a matrix to the mesh itself, after whatever transform the object has."""
    bpy.context.view_layer.update()
    o.data.transform(m @ o.matrix_world)
    o.matrix_world = Matrix()
    return o


def T3(x, y, z):
    return Matrix.Translation((x, y, z))


def rot(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def bend(points, r, n=5):
    """Rounds the corners of a polyline with radius r: wire that was bent with pliers."""
    pts = [Vector(p) for p in points]
    out = [pts[0]]
    for a, b, c in zip(pts, pts[1:], pts[2:]):
        u, v = (a - b).normalized(), (c - b).normalized()
        half = u.angle(v) / 2
        d = min(r / math.tan(half), (a - b).length * 0.49, (c - b).length * 0.49)
        p, q = b + u * d, b + v * d
        for i in range(n + 1):
            t = i / n
            out.append(p * (1 - t) ** 2 + b * 2 * t * (1 - t) + q * t * t)
    return out + [pts[-1]]


def on_tin(s, z, off=0.0):
    """A point on the tin: s = distance along the circumference from the middle of the opening (positive = south)."""
    a = math.pi + s / R
    return Vector((CX + (R + off) * math.cos(a), CY + (R + off) * math.sin(a), z))


def dome_z(r):
    """Height of the lid at distance r from its middle."""
    return 1.735 - 0.09 * (min(r, 0.62) / 0.62) ** 2.2


# ---------------------------------------------------------------- the tin


def arch_points(n1, n2, grow=0.0):
    """The opening as a closed line of (s, z): up the left side (n1), over the arch (n2), down (n1), back along the sill (n2)."""
    r, c = HALF + grow, 0.03
    left = [(-r + c - c * math.sin(math.radians(90 * i / 4)), SILL - grow + c - c * math.cos(math.radians(90 * i / 4))) for i in range(5)]
    over = [(-r * math.cos(math.radians(a)), SPRING + r * math.sin(math.radians(a))) for a in range(0, 181, 3)]
    right = [(-s, z) for s, z in left[::-1]]

    def even(line, n):
        d = [0.0]
        for a, b in zip(line, line[1:]):
            d.append(d[-1] + math.dist(a, b))
        out, k = [], 0
        for i in range(n):
            t = d[-1] * i / n
            while d[k + 1] < t:
                k += 1
            f = (t - d[k]) / max(1e-9, d[k + 1] - d[k])
            out.append((line[k][0] + (line[k + 1][0] - line[k][0]) * f, line[k][1] + (line[k + 1][1] - line[k][1]) * f))
        return out

    i45 = 15  # index of 45 degrees
    a = left + over[: i45 + 1]
    b = over[i45 : 61 - i45]
    c_ = over[60 - i45 :] + right
    d = [right[-1], (0, SILL - grow), left[0]]
    return even(a, n1) + even(b, n2) + even(c_, n1) + even(d, n2)


def tin_body():
    n1, n2, nr = 12, 16, 44
    half = math.pi * R / 5  # the block around the opening is one printed panel wide
    zlow = [Z0, 0.128, 0.142, 0.158, 0.170, 0.186, 0.25]
    zb = [0.32 + (1.32 - 0.32) * i / n1 for i in range(n1 + 1)]
    zhigh = [1.42, 1.50, Z1]

    def skin(s, z, lip=0.0):
        bead = 0.018 * math.sin(math.pi * min(1, max(0, (z - 0.122) / 0.060))) if z < 0.182 else 0
        a = math.pi + s / R
        dent = mnoise.noise((math.cos(a) * 2.2, math.sin(a) * 2.2, z * 1.9)) * 0.007 - 0.020 * math.exp(-(((s - 0.80) / 0.13) ** 2 + ((z - 0.36) / 0.10) ** 2))
        dent *= min(1, max(0, (z - 0.2) / 0.1)) * min(1, max(0, (1.5 - z) / 0.1))
        return on_tin(s, z, bead + dent + lip)

    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    made = {}

    def vert(s, z, lip=0.0):
        co = skin(s, z, lip)
        key = tuple(round(c, 5) for c in co)
        if key not in made:
            made[key] = bm.verts.new(co)
        return made[key], (0.5 + s / (2 * math.pi * R), 1 - (1.54 - z) * 501.5 / 1024)

    def quad(*c):
        f = bm.faces.new([v for v, _ in c])
        for loop, (_, uv) in zip(f.loops, c):
            loop[lay].uv = uv

    s_in = [-half + 2 * half * i / n2 for i in range(n2 + 1)]
    s_out = [half + (2 * math.pi * R - 2 * half) * i / nr for i in range(nr + 1)]
    zs = zlow + zb + zhigh
    seam = math.pi * R
    for a, b in zip(zs, zs[1:]):
        for s0, s1 in list(zip(s_in, s_in[1:])) + list(zip(s_out, s_out[1:])):
            if s1 <= half + 1e-6 and a >= zb[0] - 1e-6 and b <= zb[-1] + 1e-6:
                continue
            if s0 >= seam - 1e-6:  # behind the seam the print starts again
                s0, s1 = s0 - 2 * seam, s1 - 2 * seam
            quad(vert(s0, a), vert(s1, a), vert(s1, b), vert(s0, b))
    # rings from the cut edge out to the block's border
    edge = arch_points(n1, n2)
    border = [(-half, z) for z in zb[:-1]] + [(s, zb[-1]) for s in s_in[:-1]] + [(half, z) for z in zb[:0:-1]] + [(s, zb[0]) for s in s_in[:0:-1]]
    k = len(edge)
    nrm = []
    for i in range(k):
        (ax, az), (bx, bz) = edge[i - 1], edge[(i + 1) % k]
        d = math.hypot(bx - ax, bz - az)
        nrm.append((-(bz - az) / d, (bx - ax) / d))
    curl = [0.046 + 0.024 * mnoise.noise((i * 0.55, 3.1, 0)) + (0.008 if i % 5 == 0 else 0) for i in range(k)]
    rings = []
    for d, up in ((-0.004, 1.0), (0.002, 0.74), (0.012, 0.38), (0.030, 0.10), (0.054, 0.0)):
        rings.append([(edge[i][0] + nrm[i][0] * (d + mnoise.noise((i * 0.9, 7, 0)) * 0.005 * up), edge[i][1] + nrm[i][1] * (d + mnoise.noise((i * 0.9, 7, 0)) * 0.005 * up), curl[i] * up) for i in range(k)])
    mid = [((rings[-1][i][0] + border[i][0]) / 2, (rings[-1][i][1] + border[i][1]) / 2, 0.0) for i in range(k)]
    rings += [mid, [(s, z, 0.0) for s, z in border]]
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(k):
            j = (i + 1) % k
            quad(vert(*r1[i]), vert(*r0[i]), vert(*r0[j]), vert(*r1[j]))
    o = from_bm("tin", bm, m_tin(), smooth=50)
    return shell(o)


def shell(o, sooty=True):
    """Gives printed tinplate its thickness: sooty (or clean) on the inside, bare metal at the cut."""
    o.data.materials.append(m_tin())
    o.data.materials.append(lib("tin"))
    o.data.materials.append(m_bits())
    o = modify(o, "SOLIDIFY", thickness=T, offset=-1, use_rim=True, material_offset=1, material_offset_rim=2, use_even_offset=False)
    lay = o.data.uv_layers["UVMap"].data
    for p in o.data.polygons:
        for li in p.loop_indices:
            co = o.data.vertices[o.data.loops[li].vertex_index].co
            if p.material_index == 1:
                h = min(1, max(0, (co.z - Z0) / (Z1 - Z0)))
                lay[li].uv = (lay[li].uv[0] * 1.0, 1 - (1020 - 104 * min(1, h * 1.25)) / 1024)
            if p.material_index == 2:
                lay[li].uv = (co.y * 0.3, co.z * 0.3 + co.x)
            elif p.material_index == 1 and not sooty:
                lay[li].uv = px(BITS["lacquer"], 0.02 + 0.96 * min(1, max(0, (co.z - SILL) / 0.78)), min(0.98, max(0.02, 0.5 + (co.y - CY) / 0.72)))
        if p.material_index == 1:
            p.material_index = 0 if sooty else 3
    return shade(o, 50)


def tin_uv(o, row_of):
    """For lathes around the tin's axis: keeps u, takes the pixel row from row_of(radius, height)."""
    return uvmap(o, lambda co, n, u, v: (u, 1 - row_of(math.hypot(co.x, co.y), co.z) / 1024))


def tin_parts():
    out = [tin_body()]
    # floor and ceiling inside
    floor = lathe("floor", [(0, 0.165), (0.40, 0.165), (0.60, 0.166), (0.637, 0.175)], m_tin(), seg=40, loc=(CX, CY, 0))
    floor.data.flip_normals()
    out.append(tin_uv(floor, lambda r, z: 1016 - 40 * abs(r - 0.35)))
    top = lathe("ceiling", [(0, 1.50), (0.655, 1.50)], m_tin(), seg=40, loc=(CX, CY, 0))
    top.data.flip_normals()
    if top.data.polygons[0].normal.z > 0:
        top.data.flip_normals()
    out.append(tin_uv(top, lambda r, z: 916))
    if floor.data.polygons[0].normal.z < 0:
        floor.data.flip_normals()
    # lid: skirt with a rolled lower edge, rolled rim, domed top
    prof = [(0.652, 1.512), (0.656, 1.500), (0.668, 1.494), (0.680, 1.498), (0.685, 1.508), (0.681, 1.519), (0.673, 1.526), (0.672, 1.56), (0.672, 1.625)]
    prof += arc_pts(0.668, 1.648, 0.019, -60, 170, 6) + [(0.642, 1.640), (0.628, 1.6425)] + [(r, dome_z(r)) for r in (0.60, 0.52, 0.42, 0.28, 0.14, 0.0)]
    lid = lathe("lid", prof, m_tin(), seg=52, loc=(CX, CY, 0), wobble=lambda a, r, z: r * (1 + 0.004 * mnoise.noise((math.cos(a) * 2, math.sin(a) * 2, z * 3))))
    out.append(tin_uv(lid, lambda r, z: 806 - (z - 1.494) / 0.172 * 86 if r > 0.645 else 815 + (0.645 - r) / 0.645 * 88))
    return out


def door():
    """The piece that was cut out, hung again on two safety pins, standing open."""
    r, n = HALF - 0.014, 12
    zs = [SILL + 0.012 + (SPRING - SILL - 0.012) * i / 7 for i in range(8)] + [SPRING + r * math.sin(math.radians(a)) for a in (13, 26, 39, 52, 64, 75, 84, 89)]
    rows, flat = [], []
    for z in zs:
        w = r if z <= SPRING else math.sqrt(max(0, r * r - (z - SPRING) ** 2))
        line = [(-w + 2 * w * i / n, z) for i in range(n + 1)]
        flat.append(line)
        rows.append([on_tin(s, z, 0.010 * mnoise.noise((s * 3.1, z * 2.7, 4)) - 0.012 * max(0, (abs(s) / r) ** 6)) for s, _ in line])
    o = surf("door", rows, m_tin(), uv=lambda j, i: (0.5 + flat[j][i][0] / (2 * math.pi * R), 1 - (1.54 - flat[j][i][1]) * 501.5 / 1024), closed=False, smooth=50)
    o = shell(o, sooty=False)
    # a glass-headed pin as door knob
    k = on_tin(0.27, 0.80, 0.0)
    out_dir = (k - Vector((CX, CY, 0.80))).normalized()
    knob = [ball("knob", 0.036, m_bits(), loc=k + out_dir * 0.055, seg=14, rings=9), tube("shaft", [k - out_dir * 0.05, k + out_dir * 0.05], 0.008, lib("tin"), seg=6)]
    swatch(knob[0], "berry")
    knob.append(ball("knob2", 0.020, lib("tin"), loc=k - out_dir * 0.045, seg=10, rings=6))
    parts = [o] + knob
    h = on_tin(-HALF, 0, 0.012)
    swing = T3(h.x, h.y, 0) @ rot("Z", -103) @ T3(-h.x, -h.y, 0)
    for p in parts:
        move(p, swing)
    # hinges: two safety pins, flat against the inside of the door like strap hinges, each linked to the tin by a ring
    for z in (0.500, 0.735):
        c = Vector((h.x, h.y, 0)) + Vector((-0.225, -0.974, 0)) * 0.026
        parts.append(move(safety_pin(0.33), T3(c.x, c.y, z) @ rot("Z", 151) @ T3(0.030, 0, 0)))
        j = on_tin(-HALF - 0.012, z + 0.045, 0.004)
        parts.append(tube("link", [(j.x + 0.034 * math.cos(q) - 0.012, j.y + 0.034 * math.sin(q) - 0.012, j.z) for q in (2 * math.pi * i / 14 for i in range(14))], 0.0075, lib("tin"), seg=5, closed=True))
    return parts


def safety_pin(L):
    """Lies along +X; one arm on the X axis, the other at +Z... the coil at x = 0."""
    w, r = 0.090, 0.0085
    path = [(L * 0.97, 0, 0), (L * 0.5, 0, 0), (0.035, 0, 0)]
    c, q = Vector((0.0, 0, w / 2)), w / 2
    for i in range(1, 19):
        a = math.radians(-90 - i * 30)
        path.append((c.x + q * math.cos(a) * 0.9, 0.012 * (i / 9 - 1), c.z + q * math.sin(a)))
    path += [(0.04, 0.0, w), (L * 0.5, 0, w * 1.12), (L * 0.97, 0, w)]
    m = lib("tin")
    parts = [tube("pin", path, r, m, seg=6)]
    cap = [(L - 0.055, -0.006), (L - 0.02, -0.022), (L + 0.012, -0.016), (L + 0.026, 0.012), (L + 0.026, w - 0.012), (L + 0.012, w + 0.016), (L - 0.02, w + 0.022), (L - 0.055, w + 0.006), (L - 0.042, w / 2)]
    parts.append(uvmap(outline("cap", cap, 0.036, m, loc=(0, -0.018, 0), bevel=0.008, seg=2), lambda co, n, u, v: (u * 0.01, v * 0.01)))
    return join("pin", parts)


def tea_light():
    x, y = FLAME[0], FLAME[1]
    out = [coin("cat", 0.415, 0.030, (x, y, 0.166), 20)]
    z = 0.196
    cup = [(0, 0), (0.33, 0), (0.352, 0.006), (0.360, 0.02), (0.366, 0.285), (0.378, 0.291), (0.380, 0.299), (0.372, 0.304), (0.362, 0.300), (0.358, 0.285), (0.356, 0.235)]
    c = lathe("cup", cup, lib("tin"), seg=48, loc=(x, y, z), uv=(2.4, 1.0), wobble=lambda a, r, h: r * (1 + (0.006 * math.cos(a * 24) if 0.02 < h < 0.28 and r > 0.35 else 0)))
    out.append(c)
    # wick with its little foot
    out.append(metal(lathe("foot", [(0.0, 0.0), (0.05, 0), (0.046, 0.008), (0.014, 0.012), (0.012, 0.04), (0, 0.04)], m_metals(), seg=14, loc=(x, y, z + 0.234)), "steel"))
    out.append(swatch(tube("wick", [(x, y, z + 0.24), (x + 0.002, y, z + 0.32), (x - 0.004, y + 0.006, z + 0.37), (x - 0.018, y + 0.012, z + 0.405)], lambda t: 0.011 + 0.004 * t, m_bits(), seg=7, smooth_steps=3), "char"))
    # wax: solid at the edge, a glowing pool in the middle
    edge = lambda a: 0.255 + 0.030 * mnoise.noise((math.cos(a) * 1.7, math.sin(a) * 1.7, 2)) + 0.010 * mnoise.noise((math.cos(a) * 5, math.sin(a) * 5, 7))
    solid = lathe("solid", [(0.24, 0.226), (0.262, 0.240), (0.275, 0.247), (0.30, 0.250), (0.335, 0.253), (0.3565, 0.262)], m_bits(), seg=44, loc=(x, y, z), wobble=lambda a, r, h: r + (edge(a) - 0.255) * max(0, (0.335 - r) / 0.095))
    if solid.data.polygons[-1].normal.z < 0:
        solid.data.flip_normals()
    out.append(swatch(solid, "tallow"))
    wax = lathe("wax", [(0, 0.2345), (0.13, 0.235), (0.262, 0.2375)], mat("stove_wax_glow", "#4a2208", rough=0.12, emit="#ff9630", emit_strength=0.95), seg=44, loc=(x, y, z), wobble=lambda a, r, h: r + (edge(a) - 0.255) if r > 0.2 else r)
    if wax.data.polygons[-1].normal.z < 0:
        wax.data.flip_normals()
    glows = [wax]
    ember = mat("stove_ember", "#5a1608", rough=0.9, emit="#ff5210", emit_strength=1.7)
    for i in range(13):
        a, r = math.radians(180 + uni(-62, 62)), uni(0.41, 0.50)
        q = uni(0.008, 0.020)
        p = (x + r * math.cos(a), y + r * math.sin(a), 0.168 + q * 0.5)
        if math.hypot(p[0] - CX, p[1] - CY) < 0.60:
            glows.append(jitter(ball("crumb", q, ember, loc=p, seg=7, rings=5, scale=(1, uni(0.7, 1.2), uni(0.6, 0.9))), 0.006, 0.02, i))
    glow(join("G_embers", glows), hit="stove")
    # burnt matches laid in like logs
    for px_, py_, pz_, yaw, l, kind in ((2.90, -0.32, 0.190, 76, 0.40, 4), (2.86, 0.16, 0.190, -62, 0.34, 4), (2.84, -0.13, 0.232, 60, 0.30, 4)):
        out.append(match(l, (px_, py_, pz_), (0, 0, math.radians(yaw)), kind=kind, head=True, burnt=True))
    marker("M_flame", FLAME)
    return out


def paper_clip(L, w, r, m):
    """In the XZ plane, centred, lying along X."""
    a, b, c = w / 2, w / 2 * 0.80, w / 2 * 0.56
    path = [(-L * 0.22, a), (L / 2 - a, a)]
    path += [(L / 2 - a + a * math.sin(t), a * math.cos(t)) for t in (math.pi * i / 10 for i in range(1, 10))] + [(L / 2 - a, -a), (-L / 2 + b, -a)]
    zc = -a + b
    path += [(-L / 2 + b - b * math.sin(t), zc - b * math.cos(t)) for t in (math.pi * i / 10 for i in range(1, 10))] + [(-L / 2 + b, zc + b), (L * 0.28, zc + b)]
    z2 = zc + b - c
    path += [(L * 0.28 + c * math.sin(t), z2 + c * math.cos(t)) for t in (math.pi * i / 8 for i in range(1, 8))] + [(L * 0.28, z2 - c), (-L * 0.20, z2 - c)]
    dense = []
    for p, q in zip(path, path[1:]):
        n = max(1, int(math.dist(p, q) / 0.05))
        dense += [(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n) for i in range(n)]
    return dense + [path[-1]]


def grate():
    """A paper clip, bent to the curve of the tin and wedged behind the sill."""
    out = []
    pts = [on_tin(s, 0.535 + z, -0.036 - 0.004 * math.cos(s * 9)) for s, z in paper_clip(0.80, 0.19, 0.012, None)]
    out.append(tube("clip", pts, 0.0125, lib("tin"), seg=8, uv=0.5))
    return out


# ---------------------------------------------------------------- flue


def straw(name, pts, rad, thick, u0=0.0, length=1.65, seg=24, open_end=None):
    """A paper tube. rad: one radius per point. The stripes come from the straw region of the atlas; u0 = distance already used."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    tan = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
    side = Vector((0, 1, 0))
    rows, dist = [], [u0]
    for i, p in enumerate(pts):
        if i:
            dist.append(dist[-1] + (p - pts[i - 1]).length)
        s = (side - tan[i] * side.dot(tan[i])).normalized()
        o = tan[i].cross(s)
        rows.append([p + (s * math.cos(a) + o * math.sin(a)) * rad[i] for a in (2 * math.pi * k / seg for k in range(seg))])
    uv = lambda j, i: px(BITS["straw"], min(0.998, dist[j] / length), 0.002 + 0.996 * i / seg)
    out = [surf(name, rows, m_bits(), uv, smooth=35)]
    if open_end is not None:  # show the thickness of the paper at that end, and a little of the inside
        j = 0 if open_end == 0 else n - 1
        inward = tan[j] * (0.10 if j == 0 else -0.10)
        s = (side - tan[j] * side.dot(tan[j])).normalized()
        o = tan[j].cross(s)
        ring = lambda r, d: [pts[j] + d + (s * math.cos(a) + o * math.sin(a)) * r for a in (2 * math.pi * k / seg for k in range(seg))]
        lip = surf("cut", [ring(rad[j], Vector()), ring(rad[j] - thick * 0.5, -inward * 0.03), ring(rad[j] - thick, Vector()), ring(rad[j] - thick, inward)], m_bits(), flip=(j == 0), smooth=35)
        out.append(fit(lip, BITS["cream"], pad=0.1))
    return out


def washer(r0, r1, h):
    w = 0.005
    return lathe("washer", [(r0, 0), (r1, 0), (r1, h - w), (r1 - w, h), (r0 + w, h), (r0, h - w), (r0, 0)], lib("brass"), seg=32, uv=(0.9, 0.7))


def flue():
    r, x, y = 0.088, CX, FLUE_Y
    d0 = math.hypot(x - CX, y - CY)
    zl = dome_z(d0)
    parts = []
    # a wider piece of straw below, the upper one pushed into it
    parts += straw("sleeve", [(x, y, 1.69), (x, y, 1.80), (x, y, 1.897), (x, y, 1.900)], [r + 0.013] * 3 + [r + 0.0125], 0.012, u0=0.05, open_end=1)
    ze, zt, bend_r = 2.05, 2.30, 0.17  # start of the folds, height of the level part
    pts, rad = [(x, y, 1.84), (x, y, 1.95), (x, y, ze - 0.03), (x, y, ze - 0.008)], [r] * 4
    path = [Vector((x, y, ze + (zt - bend_r - ze) * i / 5)) for i in range(5)]
    path += [Vector((x + bend_r - bend_r * math.cos(a), y, zt - bend_r + bend_r * math.sin(a))) for a in (math.pi / 2 * i / 15 for i in range(16))]
    x1 = x + bend_r
    path += [Vector((x1 + 0.09 * i / 5, y, zt)) for i in range(1, 6)]
    for i, p in enumerate(path):
        pts.append(p)
        rad.append(r + (0.017 if i % 2 else -0.004))
    pts += [(x1 + 0.112, y, zt), (3.75, y, zt), (4.10, y, zt)]
    rad += [r] * 3
    parts += straw("flue", pts, rad, 0.012, u0=0.17, open_end=None)
    # washers: on the lid and against the brick
    slope = math.degrees(math.atan(0.09 * 2.2 / 0.62 * (d0 / 0.62) ** 1.2))
    parts.append(move(washer(r + 0.022, 0.190, 0.022), T3(x, y, zl - 0.004) @ rot("X", slope)))
    parts.append(move(washer(r + 0.010, 0.155, 0.024), T3(3.978, y, zt) @ rot("Y", 90)))
    # string wound round the joint
    turns, n = 4, 52
    s = tube("string", [(x + (r + 0.0205) * math.cos(a), y + (r + 0.0205) * math.sin(a), 1.822 + 0.0135 * a / 6.283) for a in (2 * math.pi * turns * i / n for i in range(n + 1))], 0.0075, m_bits(), seg=5)
    parts.append(swatch(s, "string"))
    static(join("S_flue", parts), hit="stove")


# ---------------------------------------------------------------- hearth


def match(length, loc, turn, kind=0, head=True, burnt=False, broken=0.0, t=0.044):
    """A match along local X, head at -X. kind = row of the match region (0 clean ... 3 burnt)."""
    m = m_bits()
    bm = bmesh.new()
    n = 3
    rows = []
    for i in range(n + 1):
        x = length * i / n
        s = 0.5 * t * (1 - (0.12 * uni(0, 1) if burnt and i == 0 else 0))
        sag = (uni(-1, 1) * 0.004 if burnt else 0)
        rows.append([Vector((x, a * s + sag, b * s)) for a, b in ((-1, -0.72), (-0.72, -1), (0.72, -1), (1, -0.72), (1, 0.72), (0.72, 1), (-0.72, 1), (-1, 0.72))])
    if broken:
        for k, p in enumerate(rows[-1]):
            p.x += uni(-1, 0.6) * broken
    o = surf("stick", rows, m, lambda j, i: px(BITS["match"], 0.01 + 0.98 * j / n, 1 - (kind + 0.06 + 0.88 * (i / 8 * 2 % 1)) / 6), flip=True, cap0=True, cap1=True, smooth=30)
    parts = [o]
    if head:
        h = lathe("head", [(0, -0.085), (0.018, -0.080), (0.031, -0.062), (0.036, -0.035), (0.034, 0.0), (0.028, 0.030), (0.018, 0.040)], m, seg=9)
        jitter(h, 0.006, 0.03, rnd.randrange(99))
        move(h, rot("Y", 90) @ T3(0, 0, 0.018))
        parts.append(swatch(h, "char" if burnt else "head"))
    o = join("match", parts)
    o.location, o.rotation_euler = loc, turn
    return o


def coin(side, r, h, loc, turn):
    """A coin lying flat. The picture stands upright for somebody who looks east, then turned by `turn` degrees."""
    o = lathe("coin", [(r * 0.99, 0), (r, h * 0.80), (r * 0.985, h), (r * 0.93, h), (r * 0.915, h * 0.86), (0, h * 0.86)], m_metals(), seg=40)

    def f(co, n, u, v):
        if n.z > 0.5 or co.z > h * 0.82:
            return px(METALS[side], 0.5 - co.y / r * 0.485, 0.5 + co.x / r * 0.485, (1024, 1024))
        return px(METALS["copper"], 0.1 + 0.8 * (u * 6 % 1), 0.5, (1024, 1024))

    uvmap(o, f)
    return move(o, T3(*loc) @ rot("Z", turn))


HEARTH = [(3.965, -0.935), (2.51, -0.935), (2.13, -0.57), (2.13, 0.335), (2.545, 0.735), (3.965, 0.735)]


def hearth():
    parts = []
    inner = [(3.965, -0.905), (2.524, -0.905), (2.160, -0.556), (2.160, 0.322), (2.557, 0.705), (3.965, 0.705)]
    slab = outline("slab", inner, 0.115, lib("mortar"), loc=(0, 0, 0.115), rot=(math.radians(-90), 0, 0), uv=1.1)
    parts.append(slab)
    for a, side, turn in ((-42, "cat", 16), (-14, "hotel", -7), (14, "cat", 9), (42.5, "hotel", -21)):
        t = math.radians(180 + a)
        c = coin(side, 0.206, 0.034, (0, 0, 0), turn)
        parts.append(move(c, T3(CX + 0.876 * math.cos(t), CY + 0.876 * math.sin(t), 0.108) @ rot("X", uni(-1, 1)) @ rot("Y", uni(-1, 1))))
    # rim: four layers of matches, stacked like a log cabin
    t = 0.044
    for i, (a, b) in enumerate(zip(HEARTH, HEARTH[1:])):
        a, b = Vector((*a, 0)), Vector((*b, 0))
        d = (b - a).normalized()
        L, ang = (b - a).length, math.atan2(d.y, d.x)
        nrm = Vector((d.y, -d.x, 0))
        for k in range(4):
            p0, p1 = (0.0 if i == 0 else (0.035 if (k + i) % 2 else -0.030)), L - (0.0 if i == 4 else (0.035 if (k + i) % 2 else -0.030))
            cuts = [p0, p1] if p1 - p0 < 1.05 else [p0, p0 + (0.52 if k % 2 else 0.90) + uni(-0.03, 0.03), p1]
            for q0, q1 in zip(cuts, cuts[1:]):
                swap = rnd.random() < 0.5
                headed = uni(0, 1) < (1.0 if k > 1 else 0.5) and ((q0 == p0 and i > 0 and (k + i) % 2 == 0 and not swap) or (q1 == p1 and i < 4 and (k + i) % 2 == 0 and swap))
                off = nrm * (t / 2 + uni(-0.003, 0.003))
                l = q1 - q0 - 0.006
                kind = rnd.choice([0, 0, 1, 1, 5, 2] if not headed else [0, 1, 1])
                pos = a + d * ((q1 - 0.003) if swap else (q0 + 0.003)) + off + Vector((0, 0, t * (k + 0.5) + 0.001))
                parts.append(match(l, pos, (0, 0, ang + (math.pi if swap else 0) + uni(-0.006, 0.006)), kind=kind, head=headed, t=t))
    parts += log_basket((2.98, -1.24)) + fire_irons((3.62, -1.20))
    static(join("S_hearth", parts), hit="stove")


def log_basket(at):
    x, y = at
    out = []
    H = 0.47
    prof = [(0, 0.0), (0.08, 0.002), (0.125, 0.014), (0.152, 0.045), (0.163, 0.09), (0.186, 0.25), (0.206, H - 0.03), (0.214, H - 0.024), (0.219, H - 0.012), (0.214, H), (0.204, H + 0.002), (0.196, H - 0.01), (0.176, 0.24), (0.160, 0.10)]
    o = lathe("thimble", prof, m_metals(), seg=40)
    uvmap(o, lambda co, n, u, v: px(METALS["thimble"], u, 1 - min(1, max(0, co.z / H)) if math.hypot(co.x, co.y) > 0.158 + 0.05 * co.z else 0.12, (1024, 1024)))
    out.append(move(o, T3(x, y, 0.030)))
    out.append(tube("curtain ring", [(x + 0.150 * math.cos(a), y + 0.150 * math.sin(a), 0.026) for a in (2 * math.pi * i / 28 for i in range(28))], 0.026, lib("brass"), seg=6, closed=True, uv=0.6))
    for i in range(15):
        a = i * 2.4
        q = 0.02 + 0.125 * math.sqrt((i + 0.5) / 15)
        l = uni(0.50, 0.70)
        kind = rnd.choice([0, 1, 0, 2, 3, 4, 5])
        headed = kind in (0, 1) and rnd.random() < 0.7
        lean = 0.10 + 0.85 * q
        top = Vector((x + math.cos(a) * (q + l * math.sin(lean) * 0.55), y + math.sin(a) * (q + l * math.sin(lean) * 0.55), 0.075 + l * math.cos(lean)))
        foot = Vector((x + math.cos(a) * q * 0.7, y + math.sin(a) * q * 0.7, 0.075))
        d = (foot - top).normalized()
        o = match(l, (0, 0, 0), (0, 0, 0), kind=kind, head=headed or kind in (2, 3, 4) and rnd.random() < 0.4, burnt=kind in (2, 3, 4), broken=0.0)
        if not headed:  # broken ends
            for v in o.data.vertices:
                if v.co.x < 0.001:
                    v.co.x += uni(-0.045, 0.02)
        q3 = d.to_track_quat("X", "Z").to_matrix().to_4x4()
        out.append(move(o, Matrix.Translation(top) @ q3 @ rot("X", uni(0, 90))))
    out.append(match(0.46, (x - 0.12, y - 0.29, 0.023), (0.0, 0, 0.35), kind=5, head=False, broken=0.03))
    return out


def fire_irons(at):
    x, y = at
    out = []
    # foot: a horn coat button; post: a hat pin with a pearl; crossbar: a bent paper clip
    b = lathe("button", [(0, 0), (0.17, 0), (0.185, 0.012), (0.188, 0.030), (0.176, 0.044), (0.158, 0.046), (0.140, 0.036), (0.06, 0.030), (0, 0.030)], m_bits(), seg=32, loc=(x, y, 0))
    out.append(uvmap(b, lambda co, n, u, v: px(BITS["button"], 0.5 + co.x * 2.4, 0.5 + co.y * 2.4)))
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        out.append(swatch(lathe("hole", [(0.016, 0.0318), (0, 0.0318)], m_bits(), seg=10, loc=(x + sx * 0.036, y + sy * 0.036, 0)), "char"))
    out.append(tube("post", [(x, y, 0.02), (x, y, 1.03)], 0.0115, lib("tin"), seg=8))
    out.append(swatch(ball("pearl", 0.042, m_bits(), loc=(x, y, 1.05), seg=14, rings=9), "wax"))
    # crossbar, wound once around the post
    k = 0.150
    bar = [(-k - 0.030, 0.940), (-k - 0.028, 0.905), (-k, 0.892), (-k + 0.026, 0.905), (-0.05, 0.945)]
    left = [(x + 0.0, y - s, z) for s, z in bar]
    coil = [(x + 0.021 * math.cos(a), y + 0.021 * math.sin(a), 0.945 + 0.018 * a / 6.283) for a in (math.pi / 2 + 2 * math.pi * i / 10 for i in range(26))]
    right = [(x + 0.0, y + s, z + 0.03) for s, z in bar]
    out.append(tube("bar", bend(left, 0.018, 3)[:-1] + [(x, y + 0.03, 0.95)] + coil[::-1][::-1] + [(x, y - 0.03, 0.98)] + bend(right[::-1], 0.018, 3)[1:], 0.0095, lib("tin"), seg=6))
    # poker: a hairpin, one leg bent at the end (hangs in the south hook)
    zt = 0.939
    py = y - k
    wav = lambda s: 0.011 * math.sin(s * 40) * (0.25 < s < 0.62)
    leg1 = [(x, py - 0.034 - wav(s), zt + 0.02 - s) for s in [0.05 + 0.70 * i / 34 for i in range(35)]]
    top = [(x, py + 0.034 * math.cos(a), zt - 0.03 + 0.034 * math.sin(a)) for a in (math.pi * i / 8 for i in range(9))]
    leg2 = [(x, py + 0.034, zt + 0.02 - s) for s in [0.05 + 0.62 * i / 3 for i in range(4)]]
    tail = [(x, py - 0.034, 0.135), (x - 0.02, py - 0.034, 0.112), (x - 0.075, py - 0.034, 0.105)]
    pin = metal(tube("hairpin", tail[::-1] + leg1[::-1] + top[::-1][1:-1] + leg2, 0.0115, m_metals(), seg=7), "steel")
    out.append(move(pin, T3(x, py, 0) @ rot("Z", 62) @ T3(-x, -py, 0)))
    # tongs: tweezers (north hook)
    ty, zt = y + k, 0.930
    for s in (-1, 1):
        rows = []
        L = 0.80
        steps = (0, 0.02, 0.045, 0.06, 0.08, 0.11, 0.15, 0.2, 0.27, 0.35, 0.44, 0.53, 0.62, 0.71, 0.8, 0.9, 1.0)
        for i, t in enumerate(steps):
            gap = 0.0076 if t < 0.05 else 0.0076 + 0.050 * math.sin(math.pi * min(1, (t - 0.03) * 1.13) ** 0.6) * (1 - 0.45 * t) + 0.012 * t
            w = 0.026 + 0.012 * math.sin(math.pi * min(1, t * 1.5)) - 0.023 * max(0, t - 0.45) / 0.55
            zz = zt + 0.015 - L * t
            yy = ty + s * gap
            h = 0.0075
            rows.append([(x - w, yy - s * h, zz - (0.05 if i == 16 else 0) * 0), (x + w, yy - s * h, zz + (0.03 if i == 16 else 0)), (x + w, yy + s * h, zz + (0.03 if i == 16 else 0)), (x - w, yy + s * h, zz)])
        o = surf("tweezer", rows, lib("tin"), lambda j, i: (j / 16 * 0.12, i * 0.008), flip=s < 0, cap0=True, cap1=True, smooth=30)
        out.append(move(o, T3(x, ty, 0) @ rot("Z", 62) @ T3(-x, -ty, 0)))
    turn = T3(x, y, 0) @ rot("Z", 38) @ T3(-x, -y, 0)
    return [move(o, turn) for o in out]


# ---------------------------------------------------------------- mantelpiece


def ruler():
    c = 0.007
    prof = [(XB, ZU), (XB, ZT), (XF, ZT), (XF, ZT - 0.030), (XF + 0.20, ZU)][::-1]
    o = outline("ruler", prof, YN - YS, m_bits(), loc=(0, YS, 0), bevel=c, seg=2)
    move(o, Matrix())
    D = XB - XF

    def f(co, n, u, v):
        fu = min(0.9995, max(0.0005, (YN - co.y) / (YN - YS)))
        fx = min(0.998, max(0.002, (co.x - XF) / D))
        if abs(n.y) > 0.7:
            return px(BITS["edge"], 0.012 + 0.018 * (co.z - ZU) / 0.12 + (0.5 if n.y > 0 else 0.35), 0.1 + 0.8 * fx)
        if n.z < -0.3:
            return px(BITS["under"], fu, 1 - fx)
        if n.z > 0.5:
            return px(BITS["top"], fu, fx)
        return px(BITS["edge"], fu, min(0.98, max(0.02, (co.z - ZT + 0.04) / 0.04)))

    return uvmap(shade(o, 30), f)


def peg_bracket(y):
    """Half of a small wooden clothes peg as a strut between brick and ruler, with its spring."""
    L, h, w = 1.12, 0.105, 0.150
    pts = [(-0.02, 0.0), (L, 0.0), (L, 0.035), (L - 0.36, h * 0.86), (0.66, h)]
    pts += [(0.60, h), (0.592, h - 0.026), (0.572, h - 0.036), (0.552, h - 0.026), (0.544, h)]  # groove of the spring
    pts += [(0.34, h)] + [(0.27 + 0.045 * math.cos(a), h - 0.045 * math.sin(a) * 0.9) for a in (math.pi * i / 8 for i in range(1, 8))] + [(0.20, h), (0.135, h), (0.120, h - 0.018), (0.100, h - 0.018), (0.085, h), (0.02, h - 0.010), (-0.02, h - 0.03)]
    o = outline("peg", pts, w, m_bits(), loc=(0, -w / 2, 0), bevel=0.007, seg=1)
    move(o, Matrix())
    uvmap(o, lambda co, n, u, v: px(BITS["maple"], 0.05 + 0.88 * (co.x + 0.02) / 1.16, 0.1 + 0.55 * ((co.y + w / 2) / w if abs(n.z) > 0.5 else co.z / h)))
    parts = [o]
    # spring: a coil in the groove and one arm over the back
    cz = h + 0.004
    coil = [(0.572 + 0.040 * math.cos(a), -0.060 + 0.115 * a / (2 * math.pi * 5), cz + 0.040 * math.sin(a)) for a in (-0.4 + 2 * math.pi * 5 * i / 45 for i in range(46))]
    arm0 = [(0.27, -0.066, h - 0.028), (0.30, -0.092, h - 0.01), (0.52, -0.092, h - 0.005)]
    arm1 = [(0.62, 0.090, cz + 0.02), (0.36, 0.090, h * 0.55), (0.31, 0.088, h * 0.3)]
    parts.append(tube("spring", [(0.27, 0.05, h - 0.030)] + arm0 + coil + arm1, 0.0095, lib("tin"), seg=5))
    # strut: jaw end up under the ruler, notched side down and out into the room
    a = Vector((XB - 0.005, 0, 1.17))
    b = Vector((XF + 0.285, 0, ZU + 0.03))
    ang = math.degrees(math.atan2(b.z - a.z, b.x - a.x))
    m = T3(a.x, y, a.z) @ rot("Y", -ang) @ T3(L - 0.13, 0, 0) @ rot("Z", 180)
    if (m.to_3x3() @ Vector((0, 0, 1))).x > 0:
        m = T3(a.x, y, a.z) @ rot("Y", -ang) @ rot("X", 180) @ T3(L - 0.13, 0, 0) @ rot("Z", 180)
    for p in parts:
        move(p, m)
    # saw it off at the ruler and at the wall
    bm = bmesh.new()
    bm.from_mesh(parts[0].data)
    for co, no in (((0, 0, ZU), (0, 0, 1)), ((XB, 0, 0), (1, 0, 0))):
        g = bm.verts[:] + bm.edges[:] + bm.faces[:]
        cut = bmesh.ops.bisect_plane(bm, geom=g, plane_co=co, plane_no=no, clear_outer=True)
        edges = [e for e in cut["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.contextual_create(bm, geom=edges)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(parts[0].data)
    bm.free()
    # brass tack at the foot
    foot = Vector((XB, 0, 1.17))
    parts.append(tack((foot.x - 0.115, y, foot.z + 0.055), Vector((-0.75, 0, -0.55)), 0.040))
    return parts


def tack(loc, normal, r):
    o = lathe("tack", [(r * 0.9, 0), (r, r * 0.10), (r * 0.94, r * 0.28), (r * 0.7, r * 0.52), (r * 0.36, r * 0.66), (0, r * 0.70)], lib("brass"), seg=18, uv=(0.4, 0.4))
    return move(o, Matrix.Translation(loc) @ Vector(normal).to_track_quat("Z", "Y").to_matrix().to_4x4())


def letter_tiles():
    s, d, out = 0.356, 0.104, []
    rows = [[None, 4, 5, None], [0, 1, 2, 3]]  # ROOM over 51 between two blanks
    bar = box("bar", (0.150, 4 * s + 0.03, 0.082), m_bits(), loc=(XB - 0.085, YN - 0.012 - 2 * s, ZT + 0.041), bevel=0.012, seg=2)
    move(bar, Matrix())
    out.append(uvmap(bar, lambda co, n, u, v: px(BITS["button"], 0.05 + 0.9 * abs((co.y * 1.1) % 2 - 1), 0.2 + 0.6 * ((co.z - ZT) / 0.082 if abs(n.z) < 0.5 else (co.x - XB) / 0.15 + 1))))
    z = ZT + 0.083
    for level, line in enumerate(rows):
        for i, k in enumerate(line):
            o = box("tile", (s, d, s), m_bits(), bevel=0.016, seg=2)

            def f(co, n, u, v, k=k, i=i):
                a, b = 0.5 + co.x / s * 0.97, 0.5 + co.z / s * 0.97
                if k is not None and n.y < -0.5:
                    return px(BITS["tiles"], (k + a) / 6, b)
                if n.y < -0.5 or n.y > 0.5:
                    return px(BITS["maple"], 0.02 + 0.5 * a + 0.12 * i, 0.03 + 0.93 * b)
                return px(BITS["maple"], 0.05 + 0.6 * (a if abs(n.z) > 0.5 else b) + 0.1 * i, 0.1 + 0.25 * (co.y / d + 0.5) + 0.2 * level)

            uvmap(o, f)
            lean = 4.5
            y = YN - 0.018 - s / 2 - i * (s + 0.006) + uni(-0.004, 0.004) - 0.004 * level
            base = XB - 0.006 - 2 * s * math.sin(math.radians(lean))
            m = T3(base + (z - ZT - 0.083) * math.tan(math.radians(lean)), y, z) @ rot("Y", lean) @ rot("Z", uni(-1.6, 1.6)) @ rot("X", uni(-0.5, 0.5)) @ T3(0, 0, s / 2) @ rot("Z", -90) @ T3(0, -d / 2, 0)
            out.append(move(o, m))
        z += s * math.cos(math.radians(4.5)) + 0.002
    return out


def candle(at):
    x, y = at
    out = []
    n = 21
    crimp = lambda a, r, z: r * (1 + (0.050 * abs(math.cos(a * n / 2 + 0.3)) - 0.025) * min(1, max(0, z - 0.035) / 0.05) * (r > 0.15))
    cap = lathe("bottle cap", [(0, 0), (0.165, 0), (0.182, 0.006), (0.190, 0.022), (0.196, 0.045), (0.206, 0.085), (0.213, 0.108), (0.207, 0.110), (0.200, 0.085), (0.188, 0.045), (0.180, 0.014), (0, 0.010)], m_bits(), seg=n * 3, wobble=crimp, loc=(x, y, ZT))
    uvmap(cap, lambda co, nn, u, v: px(BITS["paint" if nn.z < 0.5 and math.hypot(co.x, co.y) > 0.17 and nn.x * co.x + nn.y * co.y > 0 else "cream"], 0.15 + 0.7 * (u * 5 % 1), 0.2 + 0.6 * min(1, co.z / 0.12)))
    out.append(cap)
    pool = lathe("pool", [(0.150, 0.0), (0.140, 0.016), (0.105, 0.026), (0.070, 0.034), (0.052, 0.060)], m_bits(), seg=22, loc=(x, y, ZT + 0.009), wobble=lambda a, r, z: r * (1 + 0.16 * mnoise.noise((math.cos(a) * 1.6, math.sin(a) * 1.6, z * 12))))
    out.append(swatch(pool, "wax"))
    # a twisted birthday candle, burnt down a little
    H, r = 0.58, 0.047
    rows, seg = [], 20
    for j in range(31):
        t = j / 30
        z = H * t
        rr = r * (1 if t < 0.97 else 0.86)
        lean = 0.012 * t * t
        rows.append([(x + lean + math.cos(a) * rr * (1 + 0.075 * math.cos(6 * a - z * 26)), y - lean + math.sin(a) * rr * (1 + 0.075 * math.cos(6 * a - z * 26)), ZT + 0.02 + z + (0.010 * math.cos(a + 1) if t > 0.95 else 0)) for a in (2 * math.pi * i / seg for i in range(seg))])
    c = surf("candle", rows, m_bits(), lambda j, i: px(BITS["candle"], 0.02 + 0.96 * (i / seg), 0.02 + 0.96 * ((j / 30 * 2.0) % 1.0001)), smooth=70)
    # the picture repeats twice along the candle: cut the UVs at the middle row
    lay = c.data.uv_layers["UVMap"].data
    for p in c.data.polygons:
        v = [lay[li].uv[1] for li in p.loop_indices]
        if max(v) - min(v) > 0.06:
            hi = max(v)
            for li in p.loop_indices:
                if lay[li].uv[1] < hi - 0.06:
                    lay[li].uv = (lay[li].uv[0], hi + 0.007)
    out.append(c)
    top = lathe("melt", [(r * 0.90, 0), (r * 0.72, 0.004), (r * 0.4, -0.006), (0, -0.008)], m_bits(), seg=16, loc=(x + 0.012, y - 0.012, ZT + 0.02 + H))
    out.append(swatch(top, "wax"))
    drip = tube("drip", [(x - 0.006, y - 0.022, ZT + H + 0.012), (x - 0.028, y - 0.034, ZT + H + 0.004), (x - 0.034, y - 0.038, ZT + H - 0.05), (x - 0.036, y - 0.035, ZT + H - 0.13), (x - 0.038, y - 0.033, ZT + H - 0.18)], lambda t: (0.007 + 0.009 * t * t) * (1 if t < 0.93 else max(0.12, math.sqrt(max(0, 1 - ((t - 0.93) / 0.07) ** 2)))), m_bits(), seg=8, smooth_steps=5)
    out.append(swatch(drip, "wax"))
    w = ZT + 0.02 + H - 0.012
    out.append(swatch(tube("wick", [(x + 0.012, y - 0.012, w), (x + 0.010, y - 0.010, w + 0.045), (x - 0.004, y - 0.002, w + 0.080)], 0.0065, m_bits(), seg=6, smooth_steps=3), "char"))
    return out


def holly(at):
    """Three leaves and three berries tucked round the foot of the candle."""
    out = []
    tips = (0.15, 0.36, 0.57, 0.77)  # where the spines are, along the leaf
    ts = [0.0, 0.05, 0.10]
    for q0, q1 in zip(tips, tips[1:] + (1.0,)):
        ts += [q0 + (q1 - q0) * f for f in (0, 0.18, 0.5, 0.82)]
    ts.append(1.0)
    n = len(ts) - 1
    for yaw, L, droop, roll, off in ((170, 0.43, 0.30, 16, (-0.05, 0.05, 0.118)), (236, 0.45, 0.42, -8, (-0.04, -0.04, 0.122)), (300, 0.38, 0.20, 12, (0.02, -0.06, 0.116))):
        rows = []
        for t in ts:
            env = math.sin(math.pi * min(1, 0.06 + t * 0.94) ** 0.86) ** 0.62 if t < 1 else 0
            k = max((q for q in (0.0,) + tips if q <= t + 1e-6))
            k1 = min([q for q in tips + (1.0,) if q > k + 1e-6] or [1.0])
            bay = 0 if t < tips[0] else math.sin(math.pi * min(1, (t - k) / (k1 - k))) ** 0.7
            w = 0.128 * L / 0.4 * (env * (1 - 0.46 * bay)) + 0.004
            row = []
            for j in range(-3, 4):
                a = j / 3
                up = 0.040 * abs(a) ** 1.4 * env + 0.034 * abs(a) ** 3 * env * (0.6 - bay) * (1 if (round(t * 5) + (j > 0)) % 2 else -0.4)
                lead = 0.020 * abs(a) ** 3 * (1 - bay) * env
                row.append(Vector((0.02 + L * t + lead, a * w, up + 0.075 * math.sin(math.pi * t * 0.8) - droop * L * t * t)))
            rows.append(row)
        o = surf("leaf", rows, m_bits(), lambda j, i: px(BITS["leaf"], 0.06 + 0.88 * i / 6, 0.02 + 0.96 * ts[j]), closed=False, flip=True, smooth=60)
        if sum(p.normal.z for p in o.data.polygons) < 0:
            o.data.flip_normals()
        o = modify(o, "SOLIDIFY", thickness=0.0045, offset=-1)
        shade(o, 60)
        out.append(move(o, T3(at[0] + off[0], at[1] + off[1], ZT + off[2]) @ rot("Z", yaw) @ rot("X", roll)))
    for dx, dy, dz in ((-0.165, -0.015, 0.150), (-0.118, -0.108, 0.158), (-0.085, -0.020, 0.186)):
        b = ball("berry", 0.054, m_bits(), loc=(at[0] + dx, at[1] + dy, ZT + dz), seg=15, rings=9, scale=(1, 1, 0.95))
        out.append(swatch(b, "berry"))
        out.append(swatch(ball("eye", 0.0065, m_bits(), loc=(at[0] + dx - 0.043, at[1] + dy - 0.012, ZT + dz + 0.032), seg=6, rings=4), "char"))
    return out


RING_AT = (3.705, -0.71)


def ring_place():
    """A draughtsman as plinth, on it a velvet-covered button as cushion. Returns static parts; makes ring and dome."""
    x, y = RING_AT
    out = []
    hp = 0.150
    b = lathe("draughtsman", [(0.244, 0), (0.256, 0.010), (0.259, 0.030), (0.250, 0.040), (0.250, 0.052), (0.259, 0.062), (0.259, 0.088), (0.250, 0.098), (0.250, 0.110), (0.259, 0.120), (0.257, 0.140), (0.246, hp), (0.236, hp), (0.226, hp - 0.010), (0, hp - 0.012)], m_bits(), seg=44, loc=(x, y, ZT))
    out.append(uvmap(b, lambda co, n, u, v: px(BITS["button"], 0.5 + co.x * 1.8, 0.5 + co.y * 1.8) if n.z > 0.6 else px(BITS["button"], 0.05 + 0.9 * abs(u * 2 - 1), 0.2 + co.z * 2.2)))
    zc = ZT + hp - 0.012
    pleat = lambda a, r, z: r * (0.985 + 0.045 * abs(math.sin(a * 7)) ** 0.6 * min(1, r / 0.12) * (1 if z < 0.09 else max(0.0, 1 - (z - 0.09) / 0.065)))
    c = lathe("cushion", [(0.140, 0.0), (0.174, 0.010), (0.190, 0.032), (0.194, 0.056), (0.189, 0.082), (0.177, 0.105), (0.157, 0.125), (0.130, 0.140), (0.098, 0.149), (0.060, 0.152), (0.025, 0.150), (0, 0.143)], m_bits(), seg=56, wobble=pleat, smooth=80)
    fit(c, BITS["velvet"], pad=0.01)
    # the slit that holds the ring
    ax = math.radians(246)
    axis = Vector((math.cos(ax), math.sin(ax), 0))
    for v in c.data.vertices:
        if v.co.z > 0.11:
            v.co.z -= 0.020 * math.exp(-((v.co.dot(axis)) / 0.030) ** 2) * (1 - min(1, v.co.xy.length / 0.195) ** 4)
    out.append(move(c, T3(x, y, zc)))
    out.append(tube("piping", [(x + 0.190 * math.cos(a), y + 0.190 * math.sin(a), zc + 0.012) for a in (2 * math.pi * i / 36 for i in range(36))], 0.0105, lib("brass"), seg=5, closed=True, uv=0.4))
    # ring
    r0, r1, h = 0.158, 0.179, 0.046
    prof = [(r1 - 0.004, -h), (r1 + 0.0005, -h * 0.90), (r1 + 0.002, -h * 0.5), (r1 + 0.0025, 0), (r1 + 0.002, h * 0.5), (r1 + 0.0005, h * 0.90), (r1 - 0.004, h), (r0 + 0.005, h), (r0 + 0.001, h * 0.86), (r0, 0), (r0 + 0.001, -h * 0.86), (r0 + 0.005, -h), (r1 - 0.004, -h)]
    g = lathe("ring", prof, m_metals(), seg=64, smooth=50)
    uvmap(g, lambda co, n, u, v: px(METALS["ring"], u, 0.5 + 0.485 * co.z / h, (1024, 1024)) if n.x * co.x + n.y * co.y > 0.02 else px(METALS["gold"], 0.1 + 0.8 * u, 0.5 + 0.3 * co.z / h, (1024, 1024)))
    q = (axis * math.cos(math.radians(7)) + Vector((0, 0, -math.sin(math.radians(7))))).to_track_quat("Z", "Y").to_matrix().to_4x4()
    move(g, T3(x, y, zc + 0.152 - 0.036 + r1) @ q)
    static(join("S_ring", [g]), hit="ring")
    # dome
    H, rd = 0.60, 0.222
    glass = mat("glass", "#dfe8ee", rough=0.05, alpha=0.12)
    prof = [(rd - 0.010, 0.0), (rd - 0.004, -0.001), (rd + 0.005, 0.002), (rd + 0.008, 0.008), (rd + 0.004, 0.015), (rd, 0.024), (rd, H - rd * 1.02)] + [(rd * math.cos(a), H - rd + rd * math.sin(a)) for a in (math.radians(10 * i) for i in range(1, 9))] + [(0.018, H - 0.001)]
    prof += [(0.013, H + 0.008), (0.014, H + 0.014)] + [(0.027 * math.cos(a), H + 0.036 + 0.027 * math.sin(a)) for a in (math.radians(-50 + 20 * i) for i in range(7))] + [(0, H + 0.063)]
    d = lathe("dome", prof, glass, seg=32)
    move(d, T3(x, y, ZT + hp - 0.010))
    dynamic(join("D_ring_dome", [d], origin=(x, y, ZT + hp - 0.010)), hit="ring", lit="probe")
    return out


def mantel():
    parts = [ruler()]
    parts += peg_bracket(-1.13) + peg_bracket(1.10)
    parts += letter_tiles()
    parts += ring_place()
    parts += candle((3.76, -1.235))
    parts += holly((3.76, -1.235))
    static(join("S_mantel", parts), hit="mantel")


# ---------------------------------------------------------------- stockings


def stocking(y, knit, cuff, L, w, foot, twist, uvs, seed, fill):
    """One finger of a glove. L = length, w = half width, foot = how far it is bent at the knuckle (degrees)."""
    x0, z0 = XF - 0.030, 1.815
    out = []
    n, seg = 34, 24
    # middle line: hangs straight, then bends like a knuckle towards the room
    p, ang, line = Vector((0, 0, 0)), 0.0, []
    for j in range(n + 1):
        t = j / n
        line.append((p.copy(), ang))
        ang = math.radians(foot) * (0.5 - 0.5 * math.cos(math.pi * min(1, max(0, (t - 0.42) / 0.34)))) + 0.05 * math.sin(t * 7 + seed)
        p += Vector((-math.sin(ang), 0.10 * math.sin(t * 2.6 + seed) * 0.4, -math.cos(ang))) * (L / n)
    rows, dist = [], []
    for j, (c, a) in enumerate(line):
        t = j / n
        fwd, side = Vector((-math.cos(a), 0, math.sin(a))), Vector((0, 1, 0))
        down = Vector((-math.sin(a), 0, -math.cos(a)))
        belly = math.exp(-((t - 0.70) / 0.20) ** 2)
        end = 1.0 if t < 0.80 else math.sqrt(max(0.008, 1 - ((t - 0.80) / 0.20) ** 2.3))
        ra, rb = (w * (0.94 + 0.14 * belly)) * end, (w * (0.70 + 0.34 * belly + 0.05 * math.sin(t * 9 + seed))) * end
        row = []
        for i in range(seg):
            b = 2 * math.pi * i / seg + math.pi  # the seam is at the back
            cs, sn = math.cos(b), math.sin(b)
            q = c + fwd * (rb * cs) + side * (ra * sn)
            # folds: creases across the instep, soft vertical folds higher up, wool is never smooth
            crease = math.sin((t * 46 + 1.6 * sn + seed)) * math.exp(-((t - 0.50) / 0.10) ** 2) * (0.5 + 0.5 * cs) * 0.0095
            hang = math.sin(3 * b + seed * 2 + t * 3) * 0.0075 * (1 - t) * end
            soft = mnoise.noise((q.x * 9 + seed, q.y * 9, q.z * 9)) * 0.013 * min(1, end * 1.4)
            nrm = (fwd * cs / max(rb, 1e-4) + side * sn / max(ra, 1e-4)).normalized() if end > 0.02 else down
            row.append(q + nrm * (crease + hang + soft))
        rows.append(row)
        dist.append(L * t)
    k, vrep, v0, u0 = uvs
    out.append(surf("finger", rows, knit, lambda j, i: ((i / seg) * k + u0, v0 - dist[j] / vrep), flip=True, smooth=180, cap1=True))
    # cuff: turned over, ribbed two and two
    top = line[0][0]
    cr, prof = 12, [(-0.030, -0.075), (-0.020, -0.012), (-0.008, 0.010), (0.008, 0.016), (0.021, 0.006), (0.026, -0.018), (0.028, -0.055), (0.029, -0.095), (0.027, -0.128), (0.018, -0.142), (0.004, -0.136)]
    crow, seg2 = [], 48
    for d, z in prof:
        row = []
        for i in range(seg2):
            b = 2 * math.pi * i / seg2 + math.pi
            rib = 0.0050 * math.cos(b * cr) * (1 if d > 0 else 0.3)
            sag = 0.006 * math.sin(2 * b + seed) + 0.005 * math.sin(3 * b + seed * 3)
            ra, rb = w * 0.95 + d + rib, w * 0.72 + d + rib
            row.append(top + Vector((-rb * math.cos(b), ra * math.sin(b), z + sag)))
        crow.append(row)
    cd = [0.0]
    for a, b in zip(prof, prof[1:]):
        cd.append(cd[-1] + math.dist(a, b))
    c = surf("cuff", crow, cuff, lambda j, i: (i / seg2 * 1.0, cd[j] / 0.95), flip=False, smooth=180)
    if sum((p.center - top).dot(p.normal) for p in c.data.polygons if (p.center - top).xy.length > w * 0.9) < 0:
        c.data.flip_normals()
    out.append(c)
    dark = lathe("inside", [(w * 0.80, -0.060), (0, -0.060)], m_bits(), seg=16)
    dark.data.transform(Matrix.Diagonal((0.72, 0.92, 1, 1)))
    if dark.data.polygons[0].normal.z < 0:
        dark.data.flip_normals()
    out.append(swatch(dark, "char"))
    # presents
    if "candy" in fill:
        a = Vector((0.010, 0.050, -0.06))
        b = Vector((-0.055, 0.080, 0.130))
        d = (b - a).normalized()
        pth = [a, a + (b - a) * 0.5, b, b + d * 0.035 + Vector((-0.010, -0.012, 0)), b + d * 0.055 + Vector((-0.012, -0.045, 0)), b + d * 0.045 + Vector((-0.010, -0.085, 0)), b + d * 0.008 + Vector((-0.004, -0.105, 0))]
        s = tube("candy", pth, 0.0205, m_bits(), seg=9, smooth_steps=4)
        out.append(uvmap(s, lambda co, nn, u, v: px(BITS["candy"], 0.02 + 0.96 * (v % 1.00001), 0.03 + 0.94 * min(1, u / 0.36))))
    if "nut" in fill:
        q = 0.070
        nut = lathe("nut", [(0, -q), (q * 0.60, -q * 0.82), (q * 0.95, -q * 0.30), (q, q * 0.10), (q * 0.86, q * 0.52), (q * 0.55, q * 0.86), (q * 0.22, q * 1.05), (0, q * 1.16)], m_bits(), seg=22, smooth=180)
        out.append(move(swatch(nut, "nut"), T3(-0.018, -0.042 if "candy" in fill else 0.02, 0.022) @ rot("X", 24) @ rot("Y", -16)))
    if "parcel" in fill:
        sx, sy, sz = 0.115, 0.125, 0.105
        b = box("parcel", (sx, sy, sz), m_bits(), bevel=0.006, seg=2)
        uvmap(b, lambda co, nn, u, v: px(BITS["paper"], *((0.5 + co.y / 0.14, 0.5 + co.z / 0.14) if abs(nn.x) > 0.6 else (0.5 + co.x / 0.14, 0.5 + co.z / 0.14) if abs(nn.y) > 0.6 else (0.5 + co.x / 0.14, 0.5 + co.y / 0.14))))
        g = [b]
        rr = 0.0048
        for axis in (0, 1):
            e = 0.0035
            hx, hy, hz = sx / 2 + e, sy / 2 + e, sz / 2 + e
            loop = [(hx, 0, -hz), (hx, 0, hz), (-hx, 0, hz), (-hx, 0, -hz)] if axis == 0 else [(0, hy, -hz), (0, hy, hz), (0, -hy, hz), (0, -hy, -hz)]
            g.append(swatch(tube("string", loop, rr, m_bits(), seg=5, closed=True), "string"))
        tz = sz / 2 + 0.006
        for s in (-1, 1):
            g.append(swatch(tube("bow", [(0, 0, tz), (s * 0.020, 0.030 * s, tz + 0.022), (s * 0.034, 0.052 * s, tz + 0.012), (s * 0.018, 0.040 * s, tz + 0.002), (0, 0, tz)], rr, m_bits(), seg=5, smooth_steps=4), "string"))
            g.append(swatch(tube("end", [(0, 0, tz), (s * 0.030, -0.022 * s, tz + 0.008), (s * 0.050, -0.030 * s, tz - 0.004)], rr, m_bits(), seg=5, smooth_steps=3), "string"))
        p = join("parcel", g)
        out.append(move(p, T3(-0.012, -0.035 if "candy" in fill else 0.0, 0.040) @ rot("Z", 24) @ rot("X", 14) @ rot("Y", -10)))
    # yarn: two plies, from both sides of the cuff over the edge of the ruler to a tack
    path = [(0.0, w * 0.90, -0.035), (0.0, w * 0.93, 0.020), (0.008, w * 0.55, 0.130), (0.012, 0.018, 0.205), (0.011, 0.008, ZT - z0 - 0.030), (0.016, 0.006, ZT - z0 + 0.004), (0.040, 0.005, ZT - z0 + 0.019), (0.080, 0.003, ZT - z0 + 0.014), (0.120, 0.0, ZT - z0 + 0.011)]
    for s in (1, -1):
        c = [Vector((a, s * b, z)) for a, b, z in path]
        fine = []
        for i in range(len(c) - 1):
            p0, p1, p2, p3 = c[max(0, i - 1)], c[i], c[i + 1], c[min(len(c) - 1, i + 2)]
            for m in range(3):
                t = m / 3
                fine.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        fine.append(c[-1])
        for ply in (0, math.pi):
            tw, d = [], 0.0
            for i, q in enumerate(fine):
                tan = (fine[min(i + 1, len(fine) - 1)] - fine[max(i - 1, 0)]).normalized()
                if i:
                    d += (q - fine[i - 1]).length
                e1 = tan.cross(Vector((0.3, 1, 0.2))).normalized()
                e2 = tan.cross(e1)
                tw.append(q + (e1 * math.cos(d * 95 + ply) + e2 * math.sin(d * 95 + ply)) * 0.0062)
            out.append(swatch(tube("yarn", tw, 0.0074, m_bits(), seg=4), "string"))
    out.append(tack((0.094, 0.0, ZT - z0 + 0.013), (0, 0, 1), 0.036))
    m = T3(x0, y, z0) @ rot("Z", twist)
    for o in out[:-1]:
        move(o, m)
    move(out[-1], T3(x0, y, z0))
    return out


def stockings():
    cream = lib("knit_cream")
    parts = stocking(-1.29, lib("knit_green"), lib("knit_red"), 0.66, 0.112, 46, 9, (0.75, 1.0, 0.3, 0.0), 1.0, ("nut", "candy"))
    parts += stocking(-0.965, lib("knit_red"), cream, 0.60, 0.115, 40, 4, (0.75, 1.0, 0.1, 0.0), 2.3, ("parcel",))
    parts += stocking(0.86, lib("nordic"), cream, 0.68, 0.125, 48, -7, (1.0, 0.78, 0.735, -0.27), 4.1, ("candy", "parcel"))
    static(join("S_stockings", parts), hit="stockings")


def build():
    rnd.seed(51)
    random.seed(51)
    static(join("S_stove", tin_parts() + door() + tea_light() + grate()), hit="stove")
    flue()
    hearth()
    mantel()
    stockings()
