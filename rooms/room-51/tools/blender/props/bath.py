"""The bath: a teacup on its saucer, sugar-cube steps, a teaspoon slide, a screen of playing cards and a pocket watch."""
from kit import *

C = Vector((2.75, 1.95, 0))  # middle of the cup
BASE = 0.062  # the cup stands on the saucer at this height
TAU = 2 * math.pi


# ---------------------------------------------------------------- materials (each textured one is drawn for this module)

def china(): return mat("bath_china", tex="bath_china", rough=0.10)
def plate(): return mat("bath_saucer", tex="bath_saucer", rough=0.12)
def gold(): return mat("bath_gold", "#e0a640", rough=0.2, metal=1.0)
def bits(): return mat("bath_bits", tex="bath_bits_c", rough_tex="bath_bits_r", normal_tex="bath_bits_n")
def silver(): return mat("bath_spoon", tex="bath_spoon_c", rough_tex="bath_spoon_r", normal_tex="bath_spoon_n", metal=1.0)
def sugar(): return mat("bath_sugar", tex="bath_sugar_c", rough_tex="bath_sugar_r", normal_tex="bath_sugar_n", normal=0.8)
def foam(): return mat("bath_foam", tex="bath_foam_c", rough_tex="bath_foam_r", normal_tex="bath_foam_n", normal=0.8)
def towel(): return mat("bath_towel", tex="bath_towel", rough=0.95, normal_tex="bath_towel_n")
def blued(): return mat("bath_blued", "#2b4793", rough=0.24, metal=1.0)


# ---------------------------------------------------------------- helpers

def polar(az, r, z=0.0, c=C):
    a = math.radians(az)
    return Vector((c.x + r * math.cos(a), c.y + r * math.sin(a), z))


def spline(pts, steps):
    """Catmull-Rom through points of any dimension, `steps` samples per span."""
    p = [Vector(q) for q in pts]
    out = []
    for i in range(len(p) - 1):
        a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        for s in range(steps):
            t = s / steps
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [p[-1]]


def paint(o, m, pick, uv=None):
    """Gives the faces for which pick(centre, normal) is true another material, and optionally new UVs from uv(co)."""
    if m.name not in o.data.materials:
        o.data.materials.append(m)
    k = list(o.data.materials).index(m)
    lay = o.data.uv_layers["UVMap"].data
    for p in o.data.polygons:
        if pick(p.center, p.normal):
            p.material_index = k
            if uv:
                for li in p.loop_indices:
                    lay[li].uv = uv(o.data.vertices[o.data.loops[li].vertex_index].co)
    return o


def remap(o, uv):
    """Writes UVs from object-space positions."""
    lay = o.data.uv_layers["UVMap"].data
    for l in o.data.loops:
        lay[l.index].uv = uv(o.data.vertices[l.vertex_index].co)
    return o


SWATCH = {"pink": 0, "white": 1, "biscuit": 2, "red": 3}


def swatch(o, which):
    """Squeezes the object's UVs into one of the plain patches of the bath_bits sheet."""
    me = o.data
    lo = [min(v.co[i] for v in me.vertices) for i in range(3)]
    size = max(max(v.co[i] for v in me.vertices) - lo[i] for i in range(3)) * 1.5
    row = SWATCH[which]
    return remap(o, lambda c: (0.77 + 0.21 * ((c.x - lo[0]) + 0.4 * (c.z - lo[2])) / size, 1 - (row + 0.08 + 0.8 * ((c.y - lo[1]) + 0.4 * (c.z - lo[2])) / size) / 4))


def lump(name, size, r, m, lines, wear=0.0, seed=0, bump=0.0):
    """A block with rounded, crumbled edges. `lines` are the grid positions (-1..1) on every face; r is the edge radius."""
    h = Vector(size) / 2
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    n = len(lines)
    for axis in range(3):
        for s in (-1, 1):
            u, v = (axis + 1) % 3, (axis + 2) % 3
            g = []
            for a in lines:
                for b in lines:
                    p = Vector((0, 0, 0))
                    p[axis], p[u], p[v] = s * h[axis], a * h[u], b * h[v]
                    g.append(bm.verts.new(p))
            for i in range(n - 1):
                for j in range(n - 1):
                    q = [g[i * n + j], g[(i + 1) * n + j], g[(i + 1) * n + j + 1], g[i * n + j + 1]]
                    bm.faces.new(q if s > 0 else q[::-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    off = Vector((seed * 5.1, seed * 2.7, seed * 9.3))
    for v in bm.verts:
        rr = r * (1 + wear * max(-0.7, 1.6 * mnoise.noise(v.co * 14 + off) + 1.2 * mnoise.noise(v.co * 40 + off)))
        rr = min(rr, min(h) * 0.98)
        q = Vector([max(-(h[i] - rr), min(h[i] - rr, v.co[i])) for i in range(3)])
        d = v.co - q
        if d.length > 1e-9:
            v.co = q + d.normalized() * rr
        if bump:
            v.co += mnoise.noise_vector(v.co * 9 + off) * bump
    return from_bm(name, bm, m, smooth=60)


def wire(*args, **kw):
    """tube() with few sides that still looks round."""
    return shade(tube(*args, **kw), 180)


def ring(name, R, r, m, seg=28, sides=8, arc=(0, 360), squash=1.0):
    """A wire ring in the XZ plane."""
    a0, a1 = map(math.radians, arc)
    full = abs(a1 - a0 - TAU) < 1e-6
    pts = [(R * math.cos(a0 + (a1 - a0) * i / seg), 0, R * squash * math.sin(a0 + (a1 - a0) * i / seg)) for i in range(seg if full else seg + 1)]
    return wire(name, pts, r, m, seg=sides, closed=full)


def drop_faces(o, pick):
    """Removes faces that nobody can see."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if pick(f.calc_center_median(), f.normal)], context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    return o


# ---------------------------------------------------------------- cup and saucer

OUTER = [Vector(p) for p in ((.440, .0), (.470, .004), (.486, .028), (.474, .060), (.452, .088))] + spline([(.462, .114), (.535, .158), (.640, .235), (.722, .335), (.774, .450), (.803, .580), (.822, .720), (.842, .860), (.872, .985), (.912, 1.075), (.946, 1.118)], 2)
LIP = [(.9500, 1.1265), (.9480, 1.1320), (.9420, 1.1335), (.9340, 1.1290)]
INNER = spline([(.9340, 1.1290), (.893, 1.072), (.850, .985), (.812, .860)], 2)[:-1] + [Vector(p) for p in ((.812, .860), (.789, .720), (.770, .580), (.742, .455), (.688, .345), (.606, .248), (.500, .175), (.330, .135), (.0, .125))]
RIM = BASE + 1.1335


def radius(profile, z):
    for a, b in zip(profile, profile[1:]):
        lo, hi = (a, b) if a[1] <= b[1] else (b, a)
        if lo[1] <= z <= hi[1] and hi[1] > lo[1]:
            return lo[0] + (hi[0] - lo[0]) * (z - lo[1]) / (hi[1] - lo[1])
    return profile[-1][0]


WALL = [p for p in OUTER if p[1] > .10]
CHIP = 209.0


def plain(c):
    """A spot on the unpainted strip at the foot of the bath_china sheet."""
    return .5 + c.x * .048, 1 - 1924 / 2048 + c.y * .048


def cup():
    prof = [(p[0], p[1], "out") for p in OUTER] + [(r, z, "lip") for r, z in LIP[:-1]] + [(p[0], p[1], "in") for p in INNER]
    dist = [0.0]
    for a, b in zip(prof, prof[1:]):
        dist.append(dist[-1] + math.dist(a[:2], b[:2]))
    k_out = len(OUTER) - 1
    length, k_in = dist[k_out + 2], len(OUTER) + len(LIP) - 1
    az = sorted({round(180 + i * 5.625, 3) for i in range(64)} | {CHIP + d for d in (-3.3, -2.6, -2.0, -1.4, -.8, -.2, .4, 1.0, 1.6, 2.2, 2.9, 3.6)})
    az = [a for i, a in enumerate(az) if i == 0 or a - az[i - 1] > 0.3] + [540.0]
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rings = []
    for r, z, part in prof:
        row = []
        for a in az[:-1]:
            t = math.radians(a)
            p = Vector((r * math.cos(t), r * math.sin(t), z)) if r > 1e-6 else Vector((0, 0, z))
            d = Vector(((a - CHIP) * math.pi / 180 * .94, z - 1.137))
            k = max(0.0, 1 - math.hypot(d.x / (.046 + .006 * math.sin(d.y * 160)), d.y / .046))  # the chip: a small shell-shaped bite
            if k > 0 and r > .9:
                bite = min(1.0, k * 2.1) ** .8 * (1 + .30 * math.sin(a * 3.1) + .16 * math.sin(a * 7.7))
                p.z -= .024 * bite
                if part != "in":
                    p.x, p.y = p.x * (1 - .012 * bite), p.y * (1 - .012 * bite)
            row.append(bm.verts.new(p))
        rings.append(row)
    n = len(az) - 1
    chip_faces = []
    for k in range(len(prof) - 1):
        for i in range(n):
            j = (i + 1) % n
            corner = [(k, i, i), (k, j, i + 1), (k + 1, j, i + 1), (k + 1, i, i)]
            if prof[k + 1][0] < 1e-6:
                corner = corner[:3]
            f = bm.faces.new([rings[a][b] for a, b, _ in corner])
            f.material_index = 1 if k_out - 1 <= k <= k_out + 1 else 0
            am = (az[i] + az[i + 1]) / 2
            if k >= k_out - 2 and k <= k_in + 1 and abs(am - CHIP) < 2.35:
                f.material_index = 2
                chip_faces.append(f)
            for loop, (kk, _, ii) in zip(f.loops, corner):
                if k < k_out + 2:  # painted outside: front half in the first strip, back half in the second
                    strip = 0 if am < 360 else 1
                    loop[lay].uv = ((az[ii] - 180 - 180 * strip) / 180, 1 - (strip * 900 + 900 * (1 - min(1, dist[kk] / length))) / 2048)
                else:
                    loop[lay].uv = plain(loop.vert.co)
    # merge the middle of the floor
    bmesh.ops.remove_doubles(bm, verts=rings[-1], dist=1e-4)
    o = from_bm("cup", bm, china(), gold(), bits(), smooth=55, loc=C + Vector((0, 0, BASE)))
    lay = o.data.uv_layers["UVMap"].data
    for p in o.data.polygons:
        if p.material_index == 2:
            for li in p.loop_indices:
                c = o.data.vertices[o.data.loops[li].vertex_index].co
                lay[li].uv = (.80 + (c.y + .5) * .8 % .15, 1 - 2.5 / 4 + (c.z - 1.1) * .8)
    return o


def skin(az, z, lift=0.0, inside=False):
    """A point on the wall of the cup and its normal, in world space."""
    prof = INNER if inside else WALL
    r = radius(prof, z)
    dr = (radius(prof, min(z + .01, 1.115)) - radius(prof, z - .01)) / .02
    n = Vector((math.cos(math.radians(az)), math.sin(math.radians(az)), -dr)).normalized()
    if inside:
        n = -n
    return polar(az, r, BASE + z) + n * lift, n


def seam(name, path, w, inside=False, seed=0, ends=(1, .25)):
    """A raised, slightly uneven line of gold lacquer that follows the wall of the cup."""
    pts = spline([Vector((a, z, 0)) for a, z in path], 5)
    line, rows = [], []
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    n = len(pts)
    for i, p in enumerate(pts):
        az = p.x + (0 if i in (0, n - 1) else 1.0 * mnoise.noise((i * .83, seed * 7.7, 0)))
        z = p.y + (0 if i in (0, n - 1) else .010 * mnoise.noise((i * .71, seed * 3.1, 5)))
        line.append(skin(az, z, 0, inside))
    for i, (p, nor) in enumerate(line):
        d = (line[min(i + 1, n - 1)][0] - line[max(i - 1, 0)][0]).normalized()
        side = nor.cross(d).normalized()
        t = i / (n - 1)
        ww = w * (.3 if i == 0 else 1) * (ends[0] + (ends[1] - ends[0]) * t) * (1 + .45 * mnoise.noise((i * .55, seed * 1.9, 9)))
        rows.append([bm.verts.new(p + side * ww * math.cos(a) + nor * (ww * .62 * math.sin(a) - (.004 if i == 0 else .0008))) for a in (0, .7, 1.571, 2.44, math.pi)])
    for a, b in zip(rows, rows[1:]):
        for j in range(4):
            f = bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
            for l in f.loops:
                l[lay].uv = (.5, .5)
    bm.normal_update()
    bm.faces.ensure_lookup_table()
    if bm.faces[0].normal.dot(skin(path[0][0], path[0][1], 0, inside)[1]) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    return from_bm(name, bm, gold(), smooth=80)


def handle(az):
    """A drawn ear handle with a thumb curl, in the vertical plane at angle `az`; gold along its back."""
    out = []

    def strap(path, wide, thick, seg=12, gilt=True, steps=4):
        pts = spline(path, steps)
        bm = bmesh.new()
        lay = bm.loops.layers.uv.new("UVMap")
        rows, n = [], len(pts)
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
            nor = Vector((-d.y, d.x))  # points away from the hole of the handle
            t = i / (n - 1)
            row = []
            for k in range(seg):
                a = TAU * (k + .5) / seg
                ca, sa = math.cos(a), math.sin(a)
                q = p + nor * ca * thick(t)
                w = math.copysign(abs(sa) ** .85, sa) * wide(t)
                if gilt and i in (0, n - 1):  # the ends stop in the middle of the wall
                    q = Vector((math.sqrt((radius(WALL, q.y) * .75 + radius(INNER, q.y) * .25) ** 2 - w * w), q.y))
                elif gilt and q.y < 1.11:  # and nothing shows inside the cup
                    q.x = max(q.x, math.sqrt((radius(WALL, q.y) - .006) ** 2 - w * w))
                row.append(bm.verts.new((q.x, w, q.y)))
            rows.append(row)
        for i in range(n - 1):
            for k in range(seg):
                f = bm.faces.new((rows[i][k], rows[i + 1][k], rows[i + 1][(k + 1) % seg], rows[i][(k + 1) % seg]))
                f.material_index = 1 if gilt and k == seg - 1 else 0
                for l, (u, v) in zip(f.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                    l[lay].uv = (.1 + .1 * u / n, .025 + .05 * v / seg)
        bm.faces.new(rows[0])
        bm.faces.new(rows[-1][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return from_bm("strap", bm, china(), gold(), smooth=60)

    flare = lambda t, a, b: a + (b - a) * (max(0, 1 - t / .12) ** 2 + max(0, 1 - (1 - t) / .10) ** 2)
    out.append(strap([(.856, .945), (.915, .975), (1.010, 1.002), (1.130, .998), (1.240, .945), (1.312, .850), (1.330, .735), (1.292, .620), (1.205, .525), (1.090, .455), (.965, .407), (.860, .378), (.740, .372)],
                     lambda t: flare(t, .043 + .012 * math.sin(t * math.pi) ** 2, .082), lambda t: flare(t, .031, .052)))
    # the thumb rest and the small scroll below grow out of the bow
    leaf = lambda a, b, c: lambda t: a + (b - a) * min(1, t / .35) if t < .35 else b + (c - b) * (t - .35) / .65
    out.append(strap([(1.020, .996), (1.090, 1.004), (1.155, 1.030), (1.215, 1.050), (1.266, 1.040), (1.290, 1.002), (1.274, .970), (1.246, .974)], leaf(.020, .037, .013), leaf(.012, .021, .010), seg=8, gilt=False, steps=3))
    out.append(strap([(1.110, .462), (1.082, .432), (1.080, .392), (1.112, .356), (1.160, .346), (1.196, .368), (1.192, .400), (1.166, .404)], leaf(.020, .033, .012), leaf(.012, .020, .009), seg=8, gilt=False, steps=3))
    for o in out:
        o.location, o.rotation_euler = C + Vector((0, 0, BASE)), (0, 0, math.radians(az))
    return out


def saucer():
    prof = [(.60, .028), (.62, .0), (.655, .0), (.69, .026), (1.03, .046), (1.13, .076), (1.182, .122), (1.199, .142), (1.200, .150), (1.194, .1535), (1.183, .150),
            (1.150, .118), (1.105, .088), (1.045, .074), (.85, .067), (.60, .069), (.545, .062), (.0, .060)]
    o = lathe("saucer", prof, plate(), seg=72, loc=C, smooth=50)
    remap(o, lambda c: (.5 + c.x / 2.44, .5 + c.y / 2.44))
    paint(o, plate(), lambda c, n: n.z < -.05, lambda c: (.5 + c.x * .1, .5 + c.y * .1))
    return paint(o, gold(), lambda c, n: math.hypot(c.x, c.y) > 1.176 and c.z > .13)


KINTSUGI = [
    ([(247.5, 1.117), (244.0, 1.040), (247.4, .955), (246.6, .900)], .0082, 1, (1, .9)),
    ([(246.6, .900), (241.5, .815), (243.6, .725), (238.6, .620), (239.8, .530), (236.0, .440), (236.6, .395)], .0078, 2, (1, .22)),
    ([(246.6, .900), (252.8, .850), (255.0, .770), (261.4, .705), (262.6, .655)], .0070, 3, (1, .2)),
    ([(242.6, .772), (235.8, .735), (232.4, .660), (228.8, .640)], .0056, 4, (1, .2)),
]


# ---------------------------------------------------------------- in the water

WATER = .88
POOL = radius(INNER, WATER - BASE)


def water():
    m = mat("water", "#8fb7b5", rough=0.05, alpha=0.75)
    R, rings, seg = POOL * 1.0086 + .002, 12, 24
    verts, uvs, faces = [(0, 0, 0)], [(.5, .5)], []
    for k in range(1, rings + 1):
        for i in range(seg):
            a, r = TAU * i / seg, R * k / rings
            verts.append((r * math.cos(a), r * math.sin(a), 0))
            uvs.append((.5 + .5 * k / rings * math.cos(a), .5 + .5 * k / rings * math.sin(a)))
    at = lambda k, i: 1 + (k - 1) * seg + i % seg
    faces += [(0, at(1, i), at(1, i + 1)) for i in range(seg)]
    faces += [(at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1)) for k in range(1, rings) for i in range(seg)]
    return dynamic(mesh("D_water", verts, faces, m, uvs=uvs, loc=(C.x, C.y, WATER)), hit="bath", lit="probe")


def heap(x, y):
    """Height of the foam above the water at a point relative to the middle of the cup."""
    a = math.radians(146)
    s = (x * math.cos(a) + y * math.sin(a)) / .80
    side = (-x * math.sin(a) + y * math.cos(a)) / .80
    edge = -.12 + .20 * math.sin(side * 3.1 + .6) + .10 * mnoise.noise((side * 4, 3.3, 0))
    t = max(0, min(1, (s - edge) / (.78 - edge)))
    t = t * t * (3 - 2 * t)
    peaks = .27 * math.exp(-(((x + .42) / .27) ** 2 + ((y - .42) / .25) ** 2)) + .17 * math.exp(-(((x + .62) / .22) ** 2 + ((y + .06) / .25) ** 2)) + .12 * math.exp(-(((x - .02) / .22) ** 2 + ((y - .62) / .18) ** 2))
    return (t ** .8) * (.27 + peaks + .05 * mnoise.noise((x * 5, y * 5, 1.7)))


def spread(h):
    """The cup widens towards the rim, and the foam with it."""
    return (radius(INNER, min(1.125, WATER + max(0, h) - BASE)) - .006) / POOL


def bubbles(name, mound, spots, voxel, tris):
    """Joins a solid mound and a swarm of spheres into one skin."""
    parts = mound + [ball("b", r, None, loc=p, seg=max(8, int(9 + r * 60)), rings=max(6, int(7 + r * 40))) for p, r in spots]
    o = join(name, parts)
    modify(o, "REMESH", mode="VOXEL", voxel_size=voxel)
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    modify(o, "DECIMATE", ratio=min(1, tris / n))
    o.data.materials.clear()
    o.data.materials.append(foam())
    shade(o, 180)
    box_uv(o, .46)
    return o


def cut_below(o, z):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, -1), clear_outer=True)
    bm.to_mesh(o.data)
    bm.free()
    return o


def suds():
    rnd = random.Random(8)
    # a solid mound under the bubbles
    n, R = 26, POOL - .01
    verts, faces, idx = [], [], {}
    for side in (0, 1):
        for i in range(n + 1):
            for j in range(n + 1):
                u, v = i / n * 2 - 1, j / n * 2 - 1
                x, y = u * math.sqrt(1 - v * v / 2) * R, v * math.sqrt(1 - u * u / 2) * R
                h = heap(x, y)
                idx[side, i, j] = len(verts)
                k = spread(h) if side else 1
                verts.append((C.x + x * k, C.y + y * k, WATER - .10 + (max(0, h - .012) + .085 * min(1, h * 12)) * side + .004 * side))
    for i in range(n):
        for j in range(n):
            q = [idx[1, i, j], idx[1, i + 1, j], idx[1, i + 1, j + 1], idx[1, i, j + 1]]
            faces += [q, [idx[0, i, j + 1], idx[0, i + 1, j + 1], idx[0, i + 1, j], idx[0, i, j]]]
    edge = [(i, 0) for i in range(n)] + [(n, j) for j in range(n)] + [(i, n) for i in range(n, 0, -1)] + [(0, j) for j in range(n, 0, -1)]
    for a, b in zip(edge, edge[1:] + edge[:1]):
        faces.append([idx[(0, *a)], idx[(0, *b)], idx[(1, *b)], idx[(1, *a)]])
    mound = mesh("mound", verts, faces, None, smooth=0)
    spots = []
    for r0, count in ((.112, 13), (.078, 30), (.054, 70), (.036, 150), (.025, 150)):
        tries = 0
        got = 0
        while got < count and tries < 6000:
            tries += 1
            a, q = rnd.random() * TAU, math.sqrt(rnd.random()) * (R + .03)
            x, y = q * math.cos(a), q * math.sin(a)
            h = heap(x, y)
            r = r0 * rnd.uniform(.8, 1.25)
            if h < r * .35 + .004 or (r0 > .06 and h < .10):
                continue
            z = WATER + h - r * rnd.uniform(.25, .6)
            x, y, q = x * spread(h), y * spread(h), q * spread(h)
            if q + r > radius(INNER, min(max(z - BASE, .5), 1.12)) + .010 and z - BASE < 1.115 + r * .4:
                continue
            if any((p - Vector((C.x + x, C.y + y, z))).length < .82 * max(r, s) + .25 * min(r, s) for p, s in spots):
                continue
            spots.append((Vector((C.x + x, C.y + y, z)), r))
            got += 1
    # it laps over the rim in one place and has started to run down the outside
    run = spline([(.87, 1.262), (.945, 1.246), (.985, 1.195), (.968, 1.130), (.944, 1.060), (.922, 1.000), (.912, .950)], 6)
    for i, p in enumerate(run):
        t = i / (len(run) - 1)
        for k in range(3 if t < .45 else 2 if t < .8 else 1):
            r = (.062 - .043 * t) * rnd.uniform(.72, 1.12)
            spots.append((polar(170 + rnd.gauss(0, 3.4 * (1 - t) ** 1.3 + .35) + 2.5 * math.sin(t * 5), p.x + rnd.uniform(-.006, .012) * (1 - t), p.y + rnd.uniform(-.01, .01)), r))
    main = cut_below(bubbles("foam", [mound], spots, .0130, 5250), WATER - .012)
    for v in main.data.vertices:  # nothing may come through the wall, except where the foam runs over it
        d = v.co - C
        q, az = math.hypot(d.x, d.y), math.degrees(math.atan2(d.y, d.x)) % 360
        most = radius(INNER, min(1.128, v.co.z - BASE)) + .010
        if v.co.z < RIM and q > most and not 160 < az < 181:
            v.co.x, v.co.y = C.x + d.x * most / q, C.y + d.y * most / q
    parts = [main]
    # a few loose islands on the open water
    for x, y, k in ((-.12, -.44, 1.0), (.33, -.62, .8), (.55, .30, 1.1)):
        s = [(Vector((C.x + x + rnd.gauss(0, .035) * k, C.y + y + rnd.gauss(0, .035) * k, WATER + rnd.uniform(-.004, .012))), rnd.uniform(.014, .034) * k) for _ in range(9)]
        parts.append(cut_below(bubbles("isle", [], s, .009, 330), WATER - .006))
    # and a dollop in the thimble
    t = []
    for i in range(70):
        a, r = rnd.random() * TAU, rnd.choice((.050, .040, .030, .022)) * rnd.uniform(.85, 1.15)
        q = max(0, .158 - r) * math.sqrt(rnd.random())
        t.append((THIMBLE + Vector((q * math.cos(a), q * math.sin(a), .372 + .10 * (1 - (q / .135) ** 2) - r * .4 + .02)), r))
    bed = ball("bed", .154, None, loc=THIMBLE + Vector((0, 0, .355)), seg=20, rings=10, scale=(1, 1, .42))
    parts.append(cut_below(bubbles("dollop", [bed], t, .0085, 760), THIMBLE.z + .34))
    return parts


def marshmallows():
    out = []
    for x, y, r, h, kind, rot in ((-.18, -.60, .088, .155, "pink", (1.45, .1, .5)), (.06, -.71, .080, .135, "white", (.25, .15, 0)), (.60, -.02, .084, .150, "white", (1.50, 0, 2.1)), (.50, .55, .080, .140, "pink", (.2, -.2, 0)), (-.40, -.40, .076, .13, "white", (1.4, .2, 1.4))):
        e = r * .42
        prof = [(0, -h / 2)] + [(r - e + e * math.sin(a), -h / 2 + e - e * math.cos(a)) for a in (0, .8, 1.571)] + [(r * 1.03, 0)] + [(r - e + e * math.cos(a), h / 2 - e + e * math.sin(a)) for a in (0, .8, 1.571)] + [(0, h / 2)]
        o = lathe("marsh", prof, bits(), seg=14, loc=(C.x + x, C.y + y, WATER + .012), rot=rot, smooth=80)
        jitter(o, .011, .10, seed=x * 10)
        out.append(swatch(o, kind))
    return out


def soap_boat():
    p, spin = Vector((C.x + .20, C.y - .20, WATER + .035)), .5
    cork = lathe("cork", [(0, -.075), (.196, -.075), (.206, -.066), (.210, 0), (.208, .066), (.199, .075), (0, .075)], lib("cork"), seg=32, loc=p, rot=(.03, -.04, spin))
    jitter(cork, .008, .12, seed=4)
    box_uv(cork, .8)
    bar = lump("soap", (.33, .206, .074), .027, bits(), [-1, -.88, -.62, 0, .62, .88, 1], wear=.12, seed=2, bump=.004)
    remap(bar, lambda c: (.375 + c.x / .467, .5 + c.y / .247))
    bar.location, bar.rotation_euler = p + Vector((.004, .0, .075 + .0365)), (.03, -.04, -.80)
    return [cork, bar]


# ---------------------------------------------------------------- around the cup

def sugar_steps():
    lines = [-1, -.955, -.86, -.66, -.40, -.13, .13, .40, .66, .86, .955, 1]
    out = []
    s = .372
    for i, (x, y, z, turn) in enumerate(((1.637, .985, 0, 2), (1.642, .990, 1, -5), (1.664, .586, 0, 6))):
        o = lump("sugar", (s, s, s * .97), .018, sugar(), lines, wear=1.35, seed=i + 1, bump=.0035)
        drop_faces(o, lambda c, n: n.z < -.9 and c.z < -s * .45)
        o.location, o.rotation_euler = (x, y, s * .97 * (z + .5) + z * .001), (0, 0, math.radians(turn + 90 * i))
        box_uv(o, .52)
        out.append(o)
    rnd = random.Random(5)
    for i in range(34):  # crumbs
        p = Vector((rnd.gauss(1.70, .13), rnd.gauss(.74, .21), 0))
        if (p - C).length < 1.235 or p.x < 1.42:
            continue
        k = rnd.uniform(.009, .022)
        c = box("crumb", (k, k * rnd.uniform(.7, 1.1), k * rnd.uniform(.6, 1)), sugar(), loc=(p.x, p.y, k * .32), rot=(rnd.uniform(-.2, .2), rnd.uniform(-.2, .2), rnd.random() * 3), bevel=0, uv=.42)
        out.append(c)
    return out


THIMBLE = polar(189, .982, .070)


def thimble():
    out = []
    body = lathe("thimble", [(0, .004), (.088, .001), (.118, .012), (.131, .040), (.1335, .070), (.1625, .325)], mat("bath_thimble", tex="bath_thimble_c", rough_tex="bath_thimble_r", normal_tex="bath_thimble_n", metal=1.0), seg=36, uv=(5, .185), smooth=60)
    band = lathe("band", [(.1625, .325), (.1665, .329), (.1655, .336), (.1705, .361), (.1690, .386), (.1740, .390), (.1780, .399), (.1770, .409), (.1720, .413), (.1660, .409), (.1600, .390), (.1300, .090), (.1050, .045), (0, .040)], silver(), seg=32, uv=(.9, 1.5), smooth=60)
    remap(band, lambda c: (.17 + .10 * c.x / .18, .5 + .25 * c.y / .18))
    beads = [ring("bead", .1690, .0060, gold(), seg=32, sides=4)]
    beads[0].rotation_euler, beads[0].location = (math.pi / 2, 0, 0), (0, 0, .333)
    # a bucket handle of thin wire, resting to one side
    bail = [(.1800 * math.cos(a), 0, .19 * math.sin(a) * 1.05) for a in (math.pi * i / 18 for i in range(19))]
    hoop = wire("bail", bail, .0075, silver(), seg=6)
    remap(hoop, lambda c: (.2 + c.x * .2, .5 + c.z * .2))
    hoop.location, hoop.rotation_euler = (0, 0, .400), (math.radians(38), 0, 0)
    ears = []
    for s in (-1, 1):
        e = ring("ear", .014, .0055, silver(), seg=10, sides=5)
        remap(e, lambda c: (.2 + c.x * .2, .5 + c.z * .2))
        e.location, e.rotation_euler = (s * .182, 0, .400), (0, 0, math.pi / 2)
        ears.append(e)
    b = join("bucket", [body, band, hoop] + beads + ears)
    b.location, b.rotation_euler = THIMBLE, (0, 0, math.radians(-28))
    return [b]


SPOON = [(0, 0), (.02, .075), (.08, .138), (.18, .185), (.30, .205), (.42, .195), (.53, .155), (.60, .105), (.655, .062), (.71, .043), (.80, .036), (1, .034), (1.25, .042), (1.5, .058), (1.72, .080), (1.86, .098), (1.955, .116), (2, .098), (2.05, .117), (2.14, .137), (2.22, .122), (2.275, .078), (2.3, 0)]


def spoon():
    T = SPOON

    def half(x):  # the same Catmull-Rom curve as in bath_spoon_h.html
        for i in range(len(T) - 1):
            if x <= T[i + 1][0]:
                p = lambda k: T[min(len(T) - 1, max(0, k))]
                a, b = T[i], T[i + 1]
                d, t = b[0] - a[0], (x - a[0]) / (b[0] - a[0])
                m = lambda k: 0 if p(k + 1)[0] == p(k - 1)[0] else (p(k + 1)[1] - p(k - 1)[1]) / (p(k + 1)[0] - p(k - 1)[0])
                return max(0, (2 * t ** 3 - 3 * t * t + 1) * a[1] + (t ** 3 - 2 * t * t + t) * d * m(i) + (3 * t * t - 2 * t ** 3) * b[1] + (t ** 3 - t * t) * d * m(i + 1))
        return 0

    centre = spline([(0, .016), (.30, 0), (.60, .012), (.72, .050), (.90, .108), (1.20, .142), (1.55, .118), (1.90, .058), (2.15, .022), (2.3, .020)], 12)
    cz = lambda x: next((a[1] + (b[1] - a[1]) * (x - a[0]) / max(1e-6, b[0] - a[0]) for a, b in zip(centre, centre[1:]) if x <= b[0]), .02)
    xs = [0, .003, .010, .02, .032, .052, .08, .125, .18, .24, .30, .36, .42, .475, .53, .57, .60, .63, .655, .685, .71, .75, .80, .88, 1.0, 1.12, 1.25, 1.38, 1.5, 1.61, 1.72, 1.80, 1.86, 1.91, 1.945, 1.975, 2.0, 2.02, 2.05, 2.09, 2.14, 2.185, 2.22, 2.25, 2.275, 2.29, 2.3]
    M = 10
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rows = []
    for x in xs:
        w, c = max(.004, half(x)), cz(x)
        bowl = max(0, math.sin(math.pi * min(1, x / .69) ** .92)) ** .75 * .118 if x < .69 else 0
        crown = .010 * min(1, max(0, (x - .68) / .1))
        th = .013 + .020 * min(1, max(0, (x - .55) / .2)) - .010 * min(1, max(0, (x - 1.2) / .7))
        row = []
        for k in range(M + 1):
            t = math.sin((k / M * 2 - 1) * math.pi / 2)
            row.append(Vector((x, w * t, c - bowl * (1 - abs(t) ** 2.2) + crown * (1 - t * t))))
        for k in range(M, -1, -1):
            t = math.sin((k / M * 2 - 1) * math.pi / 2)
            row.append(Vector((x, w * t * 1.004, c - bowl * (1 - abs(t) ** 2.2) - th * (1 - t ** 4) ** .5 - .007 + crown * .2)))
        rows.append([bm.verts.new(v) for v in row])
    N = len(rows[0])
    for a, b in zip(rows, rows[1:]):
        for k in range(N):
            f = bm.faces.new((a[k], b[k], b[(k + 1) % N], a[(k + 1) % N]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    for f in bm.faces:
        for l in f.loops:
            l[lay].uv = (l.vert.co.x / 2.3, .5 + l.vert.co.y / .575)
    o = from_bm("spoon", bm, silver(), smooth=62)
    # Lean it: the bowl stands on the floor, the underside of the handle lies on the rim.
    foot, over = Vector((2.05, .56, 0)), polar(262, .944)
    dirn = (over - foot).normalized()

    def pose(pitch):
        ex = dirn * math.cos(pitch) + Vector((0, 0, math.sin(pitch)))
        ez = -dirn * math.sin(pitch) + Vector((0, 0, math.cos(pitch)))
        ey = ez.cross(ex)
        m = Matrix((ex, ey, ez)).transposed().to_4x4()
        vs = [m @ v.co for v in o.data.vertices]
        m.translation = foot + Vector((0, 0, .001 - min(v.z for v in vs)))
        return m

    lo, hi = math.radians(25), math.radians(75)
    for _ in range(22):  # the smallest pitch at which nothing is inside the wall
        mid = (lo + hi) / 2
        m, hit = pose(mid), False
        for a, b in zip(rows_x(o, 1.0, 2.0), rows_x(o, 1.0, 2.0)[1:]):
            p, q = m @ a, m @ b
            for s in range(9):
                v = p.lerp(q, s / 8)
                d = math.hypot(v.x - C.x, v.y - C.y)
                if abs(d - .943) < .012 and v.z < RIM + .001:
                    hit = True
        lo, hi = (mid, hi) if hit else (lo, mid)
    o.matrix_world = pose(hi)
    print("  spoon pitch", round(math.degrees(hi), 1), "top", [round(v, 2) for v in (pose(hi) @ Vector((2.3, 0, 0)))])
    return [o]


def rows_x(o, x0, x1):
    """Lowest point of every cross-section of the spoon between x0 and x1."""
    best = {}
    for v in o.data.vertices:
        if x0 <= v.co.x <= x1:
            k = round(v.co.x, 4)
            if k not in best or v.co.z < best[k].z:
                best[k] = v.co.copy()
    return [best[k] for k in sorted(best)]


def towel_stand():
    """Half toothpicks lashed into a trestle, with a folded towel."""
    c, face = Vector((1.600, 2.755, 0)), math.radians(260)
    wood = lib("birch")
    parts = []

    def pick(a, b, r=.0185):
        a, b = Vector(a), Vector(b)
        L = (b - a).length
        prof = [(.0015, 0), (.006, .012), (r * .72, .075), (r, .15)] + [(r, L - .10)]
        for k in range(3):  # turned grooves at the blunt end
            z = L - .088 + k * .026
            prof += [(r * .98, z), (r * .62, z + .005), (r * .62, z + .009), (r, z + .014)]
        prof += [(r * .95, L - .004), (r * .6, L)]
        o = lathe("pick", prof + [(0, L)], wood, seg=9, smooth=50, uv=(.12, 1.6))
        for l in o.data.uv_layers["UVMap"].data:  # grain along the stick
            l.uv = (l.uv.y + .13 * len(parts), l.uv.x + .21 * len(parts))
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = (b - a).to_track_quat("Z", "Y")
        o.location = a
        parts.append(o)

    H = .47
    for s in (-1, 1):  # local axes: x along the rails, -y towards the guest
        pick((s * .165, .150, .006), (s * .153, -.165, H + .035))
        pick((s * .129, -.150, .006), (s * .139, .165, H + .035))
        for k in range(4):
            t = ring("lash", .031, .0060, bits(), seg=9, sides=4)
            t.location, t.rotation_euler = (s * .147 + (k - 1.5) * .010, 0, .243 + (k % 2) * .006), (0, 0, math.pi / 2)
            parts.append(swatch(t, "red"))
    pick((-.225, -.146, H - .012), (.275, -.146, H - .012), .017)
    pick((.275, .146, H - .012), (-.225, .146, H - .012), .017)
    top = H + .008
    for k, (w, d, h) in enumerate(((.335, .345, .036), (.345, .350, .034), (.330, .345, .034))):
        b = lump("fold", (w, d, h), .0165, towel(), [-1, -.9, 0, .9, 1], wear=.10, seed=k + 3, bump=.003)
        b.location, b.rotation_euler = (.004 * (k - 1), .004 * k, top + h / 2), (0, 0, .012 * (1 - k))
        remap(b, lambda p: (.5 + p.x / .6, .74 + (p.y + p.z * 1.4) / .84))
        top += h - .003
    # the uppermost layer hangs over the front rail and shows the monogram
    path = spline([(.172, top + .014), (.05, top + .017), (-.08, top + .018), (-.150, top + .013), (-.188, top - .016), (-.198, top - .075), (-.203, top - .17), (-.210, top - .27), (-.224, top - .335)], 4)
    d, length = [0.0], 0
    for a, b in zip(path, path[1:]):
        length += (b - a).length
        d.append(length)
    W, nx = .366, 10
    verts, uvs, faces = [], [], []
    for p, s in zip(path, d):
        hang = max(0, min(1, (top - .03 - p.y) / .3))
        for i in range(nx + 1):
            u = i / nx * 2 - 1
            wave = hang * (.011 * math.sin(u * 5.2 + .8) + .007 * math.sin(u * 9 + 2))
            verts.append((u * W / 2 * (1 - .03 * hang), p.x - wave, p.y + .004 * math.sin(u * 7 + s * 9) * (1 - hang) * .6 - .005 * u * u * (1 - hang)))
            uvs.append((.5 + u * W / 1.2, (length - s) / .6))
    for j in range(len(path) - 1):
        for i in range(nx):
            q = [j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i]
            faces.append(q[::-1])
    cloth = mesh("cloth", verts, faces, towel(), uvs=uvs)
    modify(cloth, "SOLIDIFY", thickness=.013, offset=-1)
    shade(cloth, 60)
    o = join("stand", parts + [cloth] + [q for q in bpy.context.scene.objects if q.name.startswith("fold")])
    o.location, o.rotation_euler = c, (0, 0, face + math.pi / 2)
    return [o]


# ---------------------------------------------------------------- the screen

GAP = .020


def posts():
    """The four edges of the folding screen, from the button round the corner to the mantelpiece, and the pitch of the cards.
    The free wall there is 3.2 units long, so these are small patience cards (0.95 wide) and not full-size ones (1.26)."""
    lo, hi = .8, 1.2
    p0, end = Vector((2.625, 3.030, 0)), Vector((3.900, 1.238, 0))
    for _ in range(40):
        w = (lo + hi) / 2
        p1 = p0 + Vector((math.cos(math.radians(5)), math.sin(math.radians(5)), 0)) * w
        p2 = Vector((3.945, end.y + math.sqrt(w * w - .045 ** 2), 0))
        lo, hi = (w, hi) if (p2 - p1).length > w else (lo, w)
    return [p0, p1, p2, end], w


POSTS, PITCH = posts()
CARD_W = PITCH - GAP
CARD_H, CARD_Z = CARD_W * 1.76 / 1.26, .340


def card(which, bend, seed):
    """One playing card, front towards -Y, with round corners and a slight warp. Its bottom edge is at z = 0."""
    R, t, w, h = .060, .011, CARD_W / 2, CARD_H
    xs = [-w + R - R * math.cos(a * math.pi / 14) for a in range(0, 8)]
    xs += [-.27, -.135, 0, .135, .27] + [-x for x in reversed(xs)]
    zs = [h * q for q in (0, .07, .28, .51, .74, .93, 1)]
    cell = [(0, 1), (1, 1), (0, 0), (1, 0)]
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    off = seed * 3.7
    grid = {}
    for i, x in enumerate(xs):
        e = max(0, abs(x) - (w - R))
        drop = R - math.sqrt(max(0, R * R - e * e))
        for j, z in enumerate(zs):
            zz = max(drop, min(h - drop, z)) if 0 < j < len(zs) - 1 else (drop if j == 0 else h - drop)
            y = bend * (1 - (x / w) ** 2) + .010 * mnoise.noise((x * 1.3, z * 1.1, off)) + (.020 if seed % 2 else .034) * max(0, (x * (1 if seed % 2 else -1) / w) + (zz / h) - 1.45) ** 1.5
            for s in (0, 1):
                grid[i, j, s] = bm.verts.new((x, y + s * t - t / 2, zz))

    def face(vs, art):
        f = bm.faces.new(vs)
        cx, cy = cell[art]
        for l in f.loops:
            u, v = l.vert.co.x / CARD_W + .5, l.vert.co.z / CARD_H
            if art == 3:
                u = 1 - u
            l[lay].uv = ((cx + .002 + .996 * u) / 2, (cy + .002 + .996 * v) / 2)

    nx, nz = len(xs) - 1, len(zs) - 1
    for i in range(nx):
        for j in range(nz):
            face((grid[i, j, 0], grid[i + 1, j, 0], grid[i + 1, j + 1, 0], grid[i, j + 1, 0]), which)
            face((grid[i + 1, j, 1], grid[i, j, 1], grid[i, j + 1, 1], grid[i + 1, j + 1, 1]), 3)
    for i in range(nx):
        face((grid[i, 0, 1], grid[i + 1, 0, 1], grid[i + 1, 0, 0], grid[i, 0, 0]), which)
        face((grid[i, nz, 0], grid[i + 1, nz, 0], grid[i + 1, nz, 1], grid[i, nz, 1]), which)
    for j in range(nz):
        face((grid[0, j, 1], grid[0, j, 0], grid[0, j + 1, 0], grid[0, j + 1, 1]), which)
        face((grid[nx, j, 0], grid[nx, j, 1], grid[nx, j + 1, 1], grid[nx, j + 1, 0]), which)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
    return from_bm("card", bm, label("bath_cards", rough=.46), smooth=45)


def screen():
    parts = []
    p0, p1, p2, p3 = POSTS
    for i, (l, r) in enumerate(zip(POSTS, POSTS[1:])):  # seen from the bath: left to right
        o = card(i, (.015, -.013, .016)[i], i + 1)
        o.location, o.rotation_euler = (l + r) / 2 + Vector((0, 0, CARD_Z)), (0, 0, math.atan2((r - l).y, (r - l).x))
        parts.append(o)
    # hinges: loops of red thread through both cards
    for p, l, r in ((p1, p0, p2), (p2, p1, p3)):
        u, v = (l - p).normalized(), (r - p).normalized()
        n1, n2 = Vector((-u.y, u.x, 0)), Vector((v.y, -v.x, 0))  # both point into the room or both away
        inn = (u + v)
        inn = inn.normalized() if inn.length > .3 else Vector((-1, 0, 0))
        n1, n2 = (n if n.dot(inn) > 0 else -n for n in (n1, n2))
        for z in (.15, .50, .85):
            for k in range(2):
                zz = CARD_Z + z * CARD_H + (k - .5) * .022
                q = lambda d, n, s: p + d * .058 + n * s
                pts = [q(u, n1, .012), p + u * .026 + n1 * .017, p + inn * .016, p + v * .026 + n2 * .017, q(v, n2, .012), q(v, n2, -.012), p + v * .026 - n2 * .017, p - inn * .014, p + u * .026 - n1 * .017, q(u, n1, -.012)]
                t = wire("thread", [w + Vector((0, 0, zz + .006 * math.sin(j * 1.3 + k * 2))) for j, w in enumerate(pts)], .0068, bits(), seg=5, closed=True)
                parts.append(swatch(t, "red"))
            knot = p + inn * .022 + Vector((0, 0, CARD_Z + z * CARD_H))
            parts.append(swatch(ball("knot", .013, bits(), loc=knot, seg=8, rings=5), "red"))
            for s in (-1, 1):
                side = Vector((-inn.y, inn.x, 0))
                t = wire("tail", [knot, knot + side * s * .022 + inn * .014 + Vector((0, 0, -.018)), knot + side * s * .030 + inn * .010 + Vector((0, 0, -.052 - .012 * s))], .0052, bits(), seg=4, smooth_steps=2)
                parts.append(swatch(t, "red"))
    # beads of a broken necklace as feet, on the floor or in the saucer
    for p, d, rest in ((p0, p1, .070), (p1, p0, 0), (p1, p2, 0), (p2, p1, .072), (p2, p3, .072), (p3, p2, 0)):
        if rest and p is p2:
            continue
        r2 = .040
        r = (CARD_Z - rest) / 2 - r2
        at = p + (d - p).normalized() * (.16 if p is p1 else .13)
        parts.append(ball("bead", r, lib("brass"), loc=(at.x, at.y, rest + r), seg=16, rings=9))
        parts.append(ball("bead", r2, bits(), loc=(at.x, at.y, rest + 2 * r + r2 - .002), seg=12, rings=7))
        swatch(parts[-1], "red")
    return static(join("S_cards", parts), hit="cards")


# ---------------------------------------------------------------- the pocket watch

WATCH = Vector((2.85, 3.2, 2.42))  # on the wall; everything is measured from there towards the room
DIAL_Y, DIAL_R = 3.2 - .118, .41


def links(path, m, pitch=.056, gauge=.0078):
    """A cable chain along a path: oval links, each turned a quarter against the last."""
    pts = spline(path, 10)
    d = [0.0]
    for a, b in zip(pts, pts[1:]):
        d.append(d[-1] + (b - a).length)

    def at(s):
        s = max(0, min(d[-1], s))
        for i in range(len(pts) - 1):
            if s <= d[i + 1]:
                return pts[i].lerp(pts[i + 1], (s - d[i]) / max(1e-9, d[i + 1] - d[i]))
        return pts[-1]

    n = round(d[-1] / pitch)
    p = d[-1] / n
    out = []
    for i in range(n):
        a, b = at(i * p), at((i + 1) * p)
        t = (b - a).normalized()
        wall = Vector((0, -1, 0))
        side = (wall if i % 2 else wall.cross(t)).normalized()
        side = (side + (wall if i % 2 == 0 else wall.cross(t).normalized()) * .35).normalized()  # links never lie quite square
        side = (side - t * side.dot(t)).normalized()
        L, W = p / 2 + gauge * 1.05, .0205
        pts2 = []
        for k in range(10):
            q = TAU * k / 10
            x, y = math.cos(q), math.sin(q)
            pts2.append((a + b) / 2 + t * (L * math.copysign(abs(x) ** .75, x)) + side * (W * math.copysign(abs(y) ** .85, y)))
        out.append(wire("link", pts2, gauge, m, seg=5, closed=True))
    return out


def tack(p, m):
    return lathe("tack", [(.014, .0), (.014, .028), (.046, .028), (.050, .032), (.046, .043), (.030, .055), (.0, .060)], m, seg=20, loc=p, rot=(math.pi / 2, 0, 0))


def watch():
    brass = lib("brass")
    front = dict(loc=WATCH, rot=(math.pi / 2, 0, 0))
    parts = [
        lathe("case", [(.0, .002), (.30, .002), (.405, .014), (.446, .036), (.462, .053), (.4625, .058)], brass, seg=64, uv=(3, 1), **front),
        lathe("bezel", [(.4625, .117), (.470, .120), (.4715, .126), (.466, .131), (.474, .137), (.4775, .146), (.4735, .157), (.460, .167), (.442, .172), (.428, .170), (.4205, .163), (.4180, .152), (.4095, .150), (.4095, .116)], brass, seg=72, uv=(3, 1), smooth=50, **front),
        lathe("edge", [(.4625, .058), (.4735, .064), (.4735, .111), (.4625, .117)], brass, seg=216, uv=(3, 1), smooth=30, wobble=lambda a, r, z: r - (.0080 if r > .465 else 0) * (.5 + .5 * math.cos(a * 72)), **front),
    ]
    dial = lathe("dial", [(DIAL_R, .118), (.20, .1192), (0, .1195)], label("bath_dial", rough=.22), seg=64, smooth=180, **front)
    remap(dial, lambda c: (.5 + c.x / (2 * DIAL_R), .5 + c.y / (2 * DIAL_R)))
    parts.append(dial)
    sub = ring("sub", .101, .0022, brass, seg=40, sides=5)
    sub.location = (WATCH.x, DIAL_Y - .0008, WATCH.z - 231 / 512 * DIAL_R)
    parts.append(sub)
    # neck, crown and bow; they hang in the middle of the case, a little off the wall
    y = 3.2 - .088
    top = WATCH.z + .462
    parts.append(lathe("neck", [(.058, -.015), (.056, .008), (.044, .016), (.041, .032), (.052, .038), (.054, .046), (.046, .052), (.030, .053)], brass, seg=24, loc=(WATCH.x, y, top)))
    parts.append(lathe("crown", [(.030, .053), (.052, .056), (.066, .068), (.072, .088), (.068, .110), (.054, .124), (.036, .130), (.030, .1345), (.022, .140), (0, .141)], brass, seg=54, loc=(WATCH.x, y, top), smooth=35,
                       wobble=lambda a, r, z: r * (1 - (.085 if .06 < z < .122 else 0) * (.5 + .5 * math.cos(a * 18)))))
    bow = [(math.sin(a) * .116, 0, .126 - math.cos(a) * .118) for a in (math.radians(30 + 300 * i / 30) for i in range(31))]
    parts.append(wire("bow", bow, lambda t: .0115 + .0055 * math.sin(math.pi * t), brass, seg=9, loc=(WATCH.x, y, top)))
    for s in (-1, 1):
        parts.append(ball("lug", .0195, brass, loc=(WATCH.x + s * .055, y, top + .025), seg=12, rings=8))
    # the chain: up to a tack, a swag to the side, and the winding key at its end
    bowtop = top + .126 + .118
    t1, t2 = Vector((WATCH.x - .02, 3.158, 3.345)), Vector((3.400, 3.158, 3.150))
    parts += links([(WATCH.x, y, bowtop - .012), (WATCH.x - .004, y + .020, bowtop + .06), (t1.x, t1.y, t1.z - .004)], brass)
    parts += links([t1 + Vector((.006, 0, -.004)), (2.960, 3.170, 3.130), (3.070, 3.176, 2.995), (3.205, 3.176, 2.955), (3.330, 3.172, 3.030), t2 + Vector((-.004, 0, -.004))], brass)
    end = Vector((3.408, 3.166, 2.760))
    parts += links([t2 + Vector((.004, 0, -.004)), (3.412, 3.170, 2.95), end], brass)
    parts += [tack((t.x, 3.2, t.z), brass) for t in (t1, t2)]
    k = [ring("eye", .022, .006, brass, seg=14, sides=6)]
    k[0].location = (0, 0, -.022)
    wing = [(-.012, 0), (-.050, .012), (-.066, -.012), (-.060, -.040), (-.036, -.056), (-.010, -.060), (.010, -.060), (.036, -.056), (.060, -.040), (.066, -.012), (.050, .012), (.012, 0)]
    k.append(outline("wing", wing[::-1], .010, brass, loc=(0, -.005, -.046), bevel=.003, seg=1, holes=[[(x + .024 * math.cos(-a), -.024 + .011 * math.sin(-a) * 1.3) for a in (TAU * i / 10 for i in range(10))] for x in (-.012, .012 - .048 + .024)][:0]))
    k.append(lathe("shaft", [(.0, -.245), (.013, -.245), (.015, -.242), (.015, -.200), (.010, -.194), (.009, -.128), (.014, -.122), (.014, -.112), (.009, -.106), (.009, -.095), (0, -.095)], brass, seg=14))
    key = join("key", k)
    key.location, key.rotation_euler = end + Vector((0, -.004, -.002)), (0, 0, .35)
    parts.append(key)
    return static(join("S_watch", parts), hit="watch")


def breguet(L, at, R, w, tail, d=.0045):
    """A Breguet hand pointing up: slim shaft, hollow apple at `at`, fine tip at L."""
    s = Vector((0, at))
    pts = []
    hub = w * 1.9
    a0 = math.asin(min(1, w * .5 / hub))
    for i in range(13):  # hub, clockwise from the right side of the shaft round the bottom
        a = math.pi / 2 - a0 - (TAU - 2 * a0) * i / 12
        pts.append((hub * math.cos(a), hub * math.sin(a)))
    right = [(w * .34, at - R * .985)]
    right += [(R * math.cos(a), at + R * math.sin(a)) for a in (math.radians(-78 + 150 * i / 9) for i in range(10))]
    right += [(w * .42, at + R * 1.10), (w * .30, at + (L - at) * .62), (.0012, L)]
    left = [(-x, y) for x, y in right[::-1]]
    pts = pts[::-1]  # now counter-clockwise: left of the shaft, round the bottom, to the right
    loop = pts + right + left
    hole = [(R * .60 * math.cos(-a), at + R * .16 + R * .60 * math.sin(-a)) for a in (TAU * i / 14 for i in range(14))]
    return outline("hand", loop, d, blued(), holes=[hole], bevel=.0011, seg=1)


def hands():
    def finish(name, o, pivot, cap, m, extra=()):
        o.location = pivot
        c = lathe("cap", [(cap, -.004), (cap, .0035), (cap * .72, .0062), (0, .0072)], m, seg=18, loc=pivot, rot=(math.pi / 2, 0, 0))
        return dynamic(join(name, [o, c, *extra], origin=pivot), hit="watch", lit="bake")

    x, z = WATCH.x, WATCH.z
    finish("D_hand_hour", breguet(.247, .150, .0265, .0135, 0), Vector((x, DIAL_Y - .0155, z)), .019, blued())
    finish("D_hand_minute", breguet(.352, .235, .0230, .0110, 0), Vector((x, DIAL_Y - .0245, z)), .0125, lib("brass"))
    zs = z - 231 / 512 * DIAL_R
    sec = outline("sec", [(-.0010, .083), (-.0024, .006), (-.0052, .0), (-.0030, -.006), (-.0034, -.022), (-.0062, -.032), (-.0040, -.040), (.0040, -.040), (.0062, -.032), (.0034, -.022), (.0030, -.006), (.0052, .0), (.0024, .006), (.0010, .083)], .0028, blued(), bevel=.0006, seg=1)
    finish("D_hand_second", sec, Vector((x, DIAL_Y - .0075, zs)), .0062, blued())


def crystal():
    R, rise, y = .4215, .030, .160
    verts, uvs, faces, seg = [(0, -rise, 0)], [(.5, .5)], [], 48
    for k in range(1, 7):
        q = k / 6
        for i in range(seg):
            a = TAU * i / seg
            verts.append((R * q * math.cos(a), -rise * (1 - q ** 2.6), R * q * math.sin(a)))
            uvs.append((.5 + .5 * q * math.cos(a), .5 + .5 * q * math.sin(a)))
    at = lambda k, i: 1 + (k - 1) * seg + i % seg
    faces += [(0, at(1, i), at(1, i + 1)) for i in range(seg)]
    faces += [(at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1)) for k in range(1, 6) for i in range(seg)]
    o = mesh("D_watch_glass", verts, faces, mat("glass", "#dfe8ee", rough=0.05, alpha=0.12), uvs=uvs, smooth=180, loc=(WATCH.x, 3.2 - y, WATCH.z))
    return dynamic(o, hit="watch", lit="probe")


def build():
    random.seed(51)
    seams = [seam(f"seam{i}", p, w, seed=s, ends=e) for i, (p, w, s, e) in enumerate(KINTSUGI)]
    seams.append(seam("seam_in", [(247.5, 1.117), (249.5, 1.04), (246.0, .95), (247.8, .86), (244.8, .77)], .0070, inside=True, seed=6, ends=(1, .5)))
    static(join("S_bath", [cup(), saucer()] + handle(310) + seams), hit="bath")
    static(join("S_bath_things", sugar_steps() + thimble() + spoon() + towel_stand()), hit="bath")
    water()
    static(join("S_foam", suds() + marshmallows() + soap_boat()), hit="bath")
    marker("M_steam", (C.x, C.y, WATER + .02))
    screen()
    watch()
    hands()
    crystal()
