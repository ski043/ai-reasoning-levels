"""The parts guests press and stare at: earring chandelier, fairy lights, domino light switch, coat-button bell push,
night-porter sign and the glow-in-the-dark mouse on the ceiling."""
from kit import *
import lights

TAU = 2 * math.pi
WALL = 3.2          # inside face of the north wall
CEIL = 3.6
AXIS = (0.0, -0.4)  # the chandelier hangs on this axis

# ---------------------------------------------------------------- materials


def brass():
    return lib("brass")


def ivory():
    return mat("fixtures_ivory", "#efe2c4", rough=0.42)


def red_wax():
    """Candle stripes and the match head: a fine, dry grain."""
    return mat("fixtures_redwax", "#b01218", rough=0.68, normal_tex="mortar_n", normal=0.55)


def green():
    return mat("fixtures_green", "#123b28", rough=0.42)


def glazed(name, color):
    """Glossy, with faint scratches."""
    return mat(name, color, rough=0.18, rough_tex="fixtures_glaze_r", normal_tex="fixtures_glaze_n", normal=0.6)


def ebony():
    return glazed("fixtures_ebony", "#16110f")


def enamel():
    return label("fixtures_enamel", rough=0.24)


def braid():
    return mat("fixtures_braid", tex="fixtures_braid_c", rough_tex="fixtures_braid_r", normal_tex="fixtures_braid_n")


# ---------------------------------------------------------------- small helpers


def move(o, m):
    """Transforms the mesh itself; the object ends up at the world origin."""
    o.data.transform(m @ o.matrix_basis)
    o.matrix_basis = Matrix()
    if m.to_3x3().determinant() < 0:
        o.data.flip_normals()
    return o


def copy(o, m=None):
    c = bpy.data.objects.new(o.name, o.data.copy())
    bpy.context.scene.collection.objects.link(c)
    c.matrix_basis = o.matrix_basis.copy()
    return move(c, m) if m else c


def turn(deg):
    return Matrix.Rotation(math.radians(deg), 4, "Z")


def around(parts, n, start=0.0):
    """n copies of the parts around the Z axis; the originals become the first ones."""
    out = []
    for i in range(1, n):
        out += [copy(p, turn(start + 360 * i / n)) for p in parts]
    return [move(p, turn(start)) for p in parts] + out


def aim(pos, out, up=(0, 0, 1)):
    """A frame at `pos` whose Z axis looks along `out` and whose Y axis is as close to `up` as possible."""
    z = Vector(out).normalized()
    x = Vector(up).cross(z).normalized()
    y = z.cross(x)
    return Matrix.Translation(pos) @ Matrix((x, y, z)).transposed().to_4x4()


# Everything on the north wall is modelled lying on its back: x = right, y = up, z = towards the guest.
def on_wall(x, z, y=WALL):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(90), 4, "X")


def wire(pts, r, m=None, seg=6, uv=0.5, eyes=0.0, **kw):
    """A drawn wire: like tube(), but with the texture at its real size. eyes > 0 puts a little ball on both ends."""
    pts = [Vector(p) for p in pts]
    kw.setdefault("caps", False)
    o = tube("wire", pts, r, m or brass(), seg=seg, uv=uv, **kw)
    rr = r(0.5) if callable(r) else r
    k, off = TAU * rr / uv, (random.random(), random.random())
    for l in o.data.uv_layers["UVMap"].data:
        l.uv = (l.uv[0] + off[0], l.uv[1] * k + off[1])
    shade(o, 180)  # few sides, but round in the light
    if not eyes:
        return o
    return [o] + [ball("eye", eyes, m or brass(), loc=p, seg=6, rings=3) for p in (pts[0], pts[-1])]


def rounded(pts, steps):
    """Catmull-Rom through the points."""
    pts = [Vector(p) for p in pts]
    out, n = [], len(pts)
    for i in range(n - 1):
        p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, n - 1)]
        for t in (s / steps for s in range(steps)):
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return out + [pts[-1]]


def taper(r, ends=0.5):
    """Thick in the middle; the very tips are pointed, so that they need no caps (every cap would be a lightmap island)."""
    return lambda t: r * (ends + (1 - ends) * math.sin(math.pi * t) ** 0.7) if 0.001 < t < 0.999 else r * 0.15


def hoop(radius, z, n):
    return [(radius * math.cos(TAU * i / n), radius * math.sin(TAU * i / n), z) for i in range(n)]


def twisted(pts, r, step=30):
    """A closed ring of square wire, twisted: `step` degrees per point (the sum must be a multiple of 90)."""
    o = wire(pts, r, seg=4, closed=True)
    n = len(pts)
    for i, p in enumerate(pts):
        t = (Vector(pts[(i + 1) % n]) - Vector(pts[i - 1])).normalized()
        m = Matrix.Translation(p) @ Matrix.Rotation(math.radians(step * i), 4, t) @ Matrix.Translation(-Vector(p))
        for v in o.data.vertices[i * 4 : i * 4 + 4]:
            v.co = m @ v.co
    return shade(o, 45)


def scroll(width, curl=6.4, kind="S", n=26, power=2.6):
    """A flat scroll as a list of n + 1 (x, y), centred, `width` wide. Its curvature grows towards both ends, as in
    wrought iron; the points are set closer together where it curls."""
    fine, k = 400, 2 * curl * (power + 1)
    x = y = a = 0.0
    path, cost = [(0.0, 0.0)], [0.0]
    for i in range(fine):
        u = 2 * (i + 0.5) / fine - 1
        c = k * abs(u) ** power * (1 if kind == "C" or u > 0 else -1) / fine
        a += c
        x += math.cos(a) / fine
        y += math.sin(a) / fine
        path.append((x, y))
        cost.append(cost[-1] + 0.22 / fine + 0.78 * abs(c) / (2 * curl))
    # Lay the straight middle along x.
    (ax, ay), (bx, by) = path[fine // 2 - 4], path[fine // 2 + 4]
    t = -math.atan2(by - ay, bx - ax)
    path = [(px * math.cos(t) - py * math.sin(t), px * math.sin(t) + py * math.cos(t)) for px, py in path]
    lo, hi = [min(p[i] for p in path) for i in (0, 1)], [max(p[i] for p in path) for i in (0, 1)]
    s = width / (hi[0] - lo[0])
    pts, j = [], 0
    for i in range(n + 1):
        while j < fine and cost[j] < cost[-1] * i / n:
            j += 1
        pts.append(((path[j][0] - (lo[0] + hi[0]) / 2) * s, (path[j][1] - (lo[1] + hi[1]) / 2) * s))
    return pts


def between(pts, a, b, stretch=1.0, flip=1):
    """Places a flat scroll in the radial plane so that it runs from a = (radius, z) to b."""
    d, mid = Vector(b) - Vector(a), (Vector(a) + Vector(b)) / 2
    w = max(p[0] for p in pts) - min(p[0] for p in pts)
    s, d = d.length * stretch / w, d.normalized()
    return [(mid.x + (px * d.x - flip * py * d.y) * s, 0, mid.y + (px * d.y + flip * py * d.x) * s) for px, py in pts]


def bent(pts, radius, z, angle=0.0):
    """Bends a flat scroll (x along the ring, y up) around a ring."""
    return [(radius * math.cos(angle + x / radius), radius * math.sin(angle + x / radius), z + y) for x, y in pts]


def rrect(w, h, r, n=5, inset=0.0):
    w, h, r = w - 2 * inset, h - 2 * inset, max(r - inset, 0.0015)
    out = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (r - w / 2, h / 2 - r, 90), (r - w / 2, r - h / 2, 180), (w / 2 - r, r - h / 2, 270)):
        out += [(cx + r * math.cos(math.radians(a0 + 90 * i / n)), cy + r * math.sin(math.radians(a0 + 90 * i / n))) for i in range(n + 1)]
    return out


def circle(cx, cy, r, n=16, squash=1.0, phase=0.0):
    return [(cx + r * math.cos(TAU * i / n + phase), cy + r * squash * math.sin(TAU * i / n + phase)) for i in range(n)]


def loft(name, rings, m, cap=True, base=False):
    """Skins rings of equal length (counter-clockwise seen from +Z), first to last; cap closes the last one."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rings[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        bm.faces.new(vs[-1])
    if base:
        bm.faces.new(vs[0][::-1])
    o = from_bm(name, bm, m)
    box_uv(o, 1.0)
    return o


def slab(name, shape, top, m, bevel=0.02, bottom=0.0, holes=(), lip=0.004, deep=0.05, steps=3, dome=0.0):
    """A plate lying on z = bottom with its rounded top face at z = top. shape(inset) -> outline; holes = [hole(inset) -> outline].

    A thin flat ring borders every bevel, so that the big face stays perfectly flat in the light.
    """
    from mathutils.geometry import tessellate_polygon

    lift = lambda ring, z: [(x, y, z) for x, y in ring]
    rings = [lift(shape(0), bottom), lift(shape(0), top - bevel)]
    rings += [lift(shape(bevel * (1 - math.cos(math.pi / 2 * i / steps))), top - bevel + bevel * math.sin(math.pi / 2 * i / steps)) for i in range(1, steps + 1)]
    rings.append(lift(shape(bevel + min(0.004, bevel)), top))
    parts = [loft(name, rings, m, cap=False)]
    loops = [[Vector(p) for p in rings[-1]]]
    for h in holes:
        edge = [lift(h(-lip - 0.003), top), lift(h(-lip), top)] + ([lift(h(-lip * 0.3), top - lip * 0.3)] if lip > 0.004 else []) + [lift(h(0), top - lip), lift(h(0), top - deep)]
        parts.append(loft(name, edge, m, cap=False))
        loops.append([Vector(p) for p in edge[0]])
    flat = [v for l in loops for v in l]
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in flat]
    for a, b, c in tessellate_polygon(loops):
        n = (flat[b] - flat[a]).cross(flat[c] - flat[a])
        bm.faces.new((vs[a], vs[b], vs[c]) if n.z > 0 else (vs[a], vs[c], vs[b]))
    face = from_bm(name, bm, m)
    box_uv(face, 1.0)
    return parts + [face]


def one_uv(parts, scale=1.0):
    """The same box projection over all parts, so that a texture runs through."""
    off = (random.random() * 5, random.random() * 5)
    for p in parts:
        box_uv(p, scale, 0, offset=off)
    return parts


def screw(r, h, m, slot_angle=30, seg=14):
    """A slotted, domed screw head sitting on z = 0."""
    head = lathe("screw", [(r, 0), (r, h * 0.35), (r * 0.86, h * 0.75), (r * 0.5, h * 0.98), (0, h * 1.02)], m, seg=seg, smooth=50, uv=(TAU * r, 1))
    cut = box("cut", (r * 1.75, r * 0.24, h * 0.3), ebony(), loc=(0, 0, h * 0.92), rot=(0, 0, math.radians(slot_angle)), bevel=0)
    return [head, cut]


# ---------------------------------------------------------------- crystals


def gem(rings, tip=None, top=None):
    """A flat-shaded stone. rings = [(count, radius, z, phase)] from bottom to top; neighbours with other phases give triangular facets."""
    bm = bmesh.new()
    vs = []
    for n, r, z, ph in rings:
        vs.append([bm.verts.new((r * math.cos(TAU * (i + ph) / n), r * math.sin(TAU * (i + ph) / n), z)) for i in range(n)])
    for (a, ra), (b, rb) in zip(zip(vs, rings), zip(vs[1:], rings[1:])):
        n = len(a)
        shift = rb[3] - ra[3]
        for i in range(n):
            j = (i + 1) % n
            if abs(shift) < 0.01:
                bm.faces.new((a[i], a[j], b[j], b[i]))
            elif shift > 0:  # b[i] sits between a[i] and a[j]
                bm.faces.new((a[i], a[j], b[i]))
                bm.faces.new((b[i], a[j], b[j]))
            else:  # b[j] sits between a[i] and a[j]
                bm.faces.new((a[i], a[j], b[j]))
                bm.faces.new((a[i], b[j], b[i]))
    for ring, p, side in ((vs[0], tip, -1), (vs[-1], top, 1)):
        n = len(ring)
        if p is None:
            bm.faces.new(ring if side > 0 else ring[::-1])
        else:
            v = bm.verts.new((0, 0, p))
            for i in range(n):
                bm.faces.new((ring[i], ring[(i + 1) % n], v) if side > 0 else (ring[(i + 1) % n], ring[i], v))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    lay = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for l in f.loops:
            l[lay].uv = (l.vert.co.x * 4, l.vert.co.z * 4)
    return from_bm("gem", bm, crystal(), smooth=0)


def crystal():
    return mat("crystal", "#ffffff", rough=0.02)


def brilliant(r, n=8):
    """Set in a claw: table up (+Z), girdle at z = 0."""
    return gem([(n, r, -r * 0.05, 0), (n, r * 0.80, r * 0.24, 0.5), (n, r * 0.52, r * 0.42, 0)])


def octagon(r):
    """The classic flat chandelier link, hanging in the XZ plane, centred."""
    o = gem([(8, r * 0.56, -r * 0.30, 0.5), (8, r, 0, 0.5), (8, r * 0.56, r * 0.30, 0.5)])
    return move(o, Matrix.Rotation(math.radians(90), 4, "X"))


def pear(length, r, n=6):
    """A briolette: point at z = 0, hanging down."""
    z = lambda t: -length * t
    return gem([(n, r * 0.62, z(0.95), 0.5), (n, r, z(0.76), 0), (n, r * 0.80, z(0.53), 0.5), (n, r * 0.36, z(0.22), 0)], tip=z(1.0), top=z(0))


# ---------------------------------------------------------------- chandelier


def claw(r):
    """A cup with four claws for a brilliant of radius r (table towards +Z, girdle at z = 0)."""
    cup = lathe("cup", [(0, -r * 0.62), (r * 0.5, -r * 0.62), (r * 0.985, -r * 0.05)], brass(), seg=8, uv=(TAU * r * 2, 0.5), smooth=60)
    out = [cup]
    for i in range(4):
        a = TAU * (i + 0.5) / 4
        c, s = math.cos(a), math.sin(a)
        out.append(wire([(r * q * c, r * q * s, r * z) for q, z in ((0.95, -0.4), (1.13, 0.05), (0.78, 0.38))], lambda t: r * (0.16 if t < 0.9 else 0.07), seg=3))
    return out


def ring_link(r=0.0125, w=0.0030, loc=(0, 0, 0), side=0):
    o = wire([(r * math.cos(TAU * i / 6), 0, r * math.sin(TAU * i / 6)) for i in range(6)], w, seg=3, closed=True)
    return move(o, Matrix.Translation(loc) @ turn(side))


def butterfly():
    """The earring back: a stamped plate whose two ends curl in to squeeze the post (the post runs along Z)."""
    half = [(0.0, 0.0), (0.03, -0.004), (0.058, 0.004), (0.074, 0.026), (0.070, 0.052), (0.050, 0.064), (0.030, 0.056), (0.016, 0.036), (0.012, 0.020)]
    width = [0.030, 0.034, 0.046, 0.052, 0.050, 0.044, 0.036, 0.028, 0.024]
    line = rounded([(x, w, z) for (x, z), w in zip(half, width)], 2)
    half, width = [(x, z) for x, _, z in line], [w for _, w, _ in line]
    parts = []
    for side in (1, -1):
        rings = []
        for (x, z), (xa, za), (xb, zb), w in zip(half, [half[0]] + half, half[1:] + [half[-1]], width):
            d = Vector((xb - xa, zb - za)).normalized() * 0.0045
            nx, nz = -d.y, d.x
            rings.append([(side * (x + nx), -w, z + nz), (side * (x + nx), w, z + nz), (side * (x - nx), w, z - nz), (side * (x - nx), -w, z - nz)])
        bm = bmesh.new()
        vs = [[bm.verts.new(p) for p in ring] for ring in rings]
        for a, b in zip(vs, vs[1:]):
            for i in range(4):
                bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
        bm.faces.new(vs[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        o = from_bm("butterfly", bm, brass(), smooth=60)
        box_uv(o, 0.5)
        parts.append(o)
    return parts


def candle():
    """A birthday-cake candle stub, twisted in cream and red, standing on z = 0; returns parts and the wick tip."""
    r, h, lobes, rows = 0.034, 0.185, 6, 9
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    n, rings = lobes * 2, []
    for k in range(rows + 1):
        t = k / rows
        soft = 1 - max(0, t - 0.93) / 0.07 * 0.22
        rings.append([bm.verts.new(((q := r * (1.0 if i % 2 else 0.84) * soft) * math.cos(a := TAU * i / n + t * 4.2), q * math.sin(a), h * t + (0.004 * math.sin(a) if k == rows else 0))) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
            f.material_index = i // 2 % 2
    dip = bm.verts.new((0, 0, h - 0.010))
    for i in range(n):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % n], dip))
    for f in bm.faces:
        for l in f.loops:
            l[lay].uv = (l.vert.co.x, l.vert.co.z)
    body = from_bm("candle", bm, ivory(), red_wax(), smooth=50)
    wick = wire([(0, 0, h - 0.012), (0.001, 0.001, h + 0.012), (0.005, -0.002, h + 0.030)], 0.0042, ebony(), seg=5, caps=True)
    run = random.random() * TAU
    path = [(0.70, 0.001), (0.87, -0.010), (0.955, -0.026), (0.97, -0.046), (0.955, -0.062), (0.94, -0.070)]
    drip = wire([(r * q * math.cos(run), r * q * math.sin(run), h + z) for q, z in path], lambda t: (0.003, 0.0065, 0.0068, 0.0080, 0.0078, 0.001)[round(t * 5)], ivory(), seg=6)
    return [body, wick, drip], h + 0.030


def chandelier():
    b = brass()
    metal, stones = [], []

    def hang(kind, size, x, z, ang, lean=0):
        """Hangs a stone with its top at height z, radius x from the axis, at `ang` degrees; returns the height of its lower end."""
        m = turn(ang) @ Matrix.Translation((x, 0, 0)) @ turn(90 + lean)
        metal.append(move(ring_link(loc=(0, 0, z - 0.007), side=90), m))
        if kind == "oct":
            stones.append(move(octagon(size), m @ Matrix.Translation((0, 0, z - 0.014 - size))))
            return z - 0.014 - 2 * size
        stones.append(move(pear(size, size * 0.30, 7 if size > 0.15 else 6), m @ Matrix.Translation((0, 0, z - 0.012))))
        return z - 0.012 - size

    # Cup hook, screwed into the ceiling
    metal.append(lathe("rose", [(0.0, -0.062), (0.026, -0.062), (0.034, -0.054), (0.036, -0.044), (0.060, -0.036), (0.082, -0.030), (0.088, -0.022), (0.106, -0.014), (0.112, 0.0)], b, seg=24, loc=(0, 0, CEIL), uv=(0.7, 0.5)))
    hook = [(0, 0, 3.56), (0, 0, 3.53), (0.012, 0, 3.512), (0.044, 0, 3.494), (0.060, 0, 3.462), (0.050, 0, 3.424), (0.018, 0, 3.400), (-0.020, 0, 3.404), (-0.048, 0, 3.430), (-0.056, 0, 3.462)]
    metal.append(wire(hook, 0.0155, seg=8, smooth_steps=2))
    metal.append(ball("tip", 0.019, b, loc=(-0.056, 0, 3.466), seg=10, rings=6))

    # Ear wire with its ball and coil; the butterfly clasp sits on the free end
    ear = [(0, 0.000, 3.190), (0, -0.004, 3.24), (0, -0.030, 3.31), (0, -0.044, 3.37), (0, -0.034, 3.412), (0, 0.000, 3.4265), (0, 0.044, 3.408), (0, 0.078, 3.36), (0, 0.098, 3.29), (0, 0.110, 3.22), (0, 0.130, 3.165)]
    metal.append(wire(ear, 0.0105, seg=6, smooth_steps=3, caps=True))
    lean = Matrix.Translation((0, 0.104, 3.255)) @ Matrix.Rotation(math.radians(11), 4, "X")
    metal += [move(p, lean) for p in butterfly()]
    metal.append(ball("bead", 0.030, b, loc=(0, -0.003, 3.232), seg=12, rings=8))
    coil = [(0.0165 * math.cos(i * TAU / 7), 0.0165 * math.sin(i * TAU / 7) - 0.008 - 0.00055 * i, 3.262 + 0.00118 * i) for i in range(36)]
    metal.append(wire(coil, 0.0052, seg=4))

    # Short chain
    z = 3.180
    for i in range(4):
        n = 12
        link = wire([(0.017 * math.cos(TAU * k / n), 0, 0.031 * math.sin(TAU * k / n)) for k in range(n)], 0.0068, seg=5, closed=True)
        metal.append(move(link, Matrix.Translation((0, 0, z)) @ turn(90 * i)))
        z -= 0.047
    # z of the crown's top loop = 3.0

    # Imperial crown in filigree
    metal.append(wire([(0.018 * math.cos(TAU * k / 10), 0, 2.998 + 0.018 * math.sin(TAU * k / 10)) for k in range(10)], 0.0062, seg=5, closed=True))
    metal.append(lathe("orb", [(0, 2.925), (0.022, 2.928), (0.028, 2.938), (0.018, 2.946), (0.030, 2.956), (0.033, 2.966), (0.024, 2.978), (0.009, 2.984), (0, 2.985)], b, seg=12, uv=(0.3, 0.5)))
    metal += [wire(hoop(0.158, 2.862, 26), 0.0085, seg=5, closed=True), wire(hoop(0.158, 2.822, 26), 0.0085, seg=5, closed=True), twisted(hoop(0.160, 2.842, 60), 0.0125)]
    arch = wire([(0.158, 0, 2.86), (0.186, 0, 2.892), (0.190, 0, 2.926), (0.160, 0, 2.958), (0.105, 0, 2.962), (0.055, 0, 2.944), (0.022, 0, 2.940)], taper(0.0095, 0.7), seg=4, smooth_steps=2)
    fleur = [wire([(0.160, 0, 2.866), (0.172, 0, 2.892), (0.186, 0, 2.918)], lambda t: 0.008 - 0.004 * t, seg=4), ball("p", 0.0135, b, loc=(0.188, 0, 2.926), seg=6, rings=3)]
    for s in (1, -1):
        fleur.append(wire([(0.161, s * 0.004, 2.868), (0.170, s * 0.022, 2.884), (0.177, s * 0.034, 2.898), (0.180, s * 0.030, 2.911), (0.178, s * 0.019, 2.908)], taper(0.0066, 0.6), seg=3))
    metal += around([arch], 8) + around(fleur, 8, 22.5)

    # Slender turned stem, down to the hub that carries the candle arms
    metal.append(lathe("stem", [(0, 2.190), (0.012, 2.194), (0.018, 2.206), (0.010, 2.218), (0.030, 2.230), (0.062, 2.256), (0.070, 2.280), (0.060, 2.302), (0.030, 2.318), (0.016, 2.332), (0.030, 2.346), (0.030, 2.356), (0.012, 2.372), (0.0095, 2.50),
                                (0.016, 2.520), (0.027, 2.540), (0.027, 2.552), (0.016, 2.572), (0.0095, 2.592), (0.0095, 2.72), (0.022, 2.738), (0.032, 2.760), (0.022, 2.782), (0.0095, 2.80), (0.012, 2.925)], b, seg=12, uv=(0.3, 0.5)))

    # Upper tier
    R, Z = 0.35, 2.745
    metal += [twisted(hoop(R, Z + 0.036, 84), 0.0125), wire(hoop(R, Z - 0.036, 36), 0.0095, seg=5, closed=True)]
    small = wire(bent(scroll(0.142, n=16), R, Z), taper(0.0068, 0.6), seg=3)
    metal += around([small], 10, 18)
    tilt = lambda r, z, d=18: aim((r, 0, z), (math.cos(math.radians(d)), 0, -math.sin(math.radians(d))))
    setting = [move(p, tilt(R + 0.004, Z)) for p in claw(0.029)]
    metal += around(setting, 10)
    stones.extend(around([move(brilliant(0.029), tilt(R + 0.004, Z))], 10))
    spoke = wire(between(scroll(1, curl=4.4, n=18), (0.120, 2.838), (0.372, 2.800), 1.10, -1), taper(0.0110, 0.6), seg=4)
    metal += around([spoke], 6, 30)
    for i in range(12):
        hang("pear", 0.074, R, Z - 0.043, 15 + 30 * i)

    # Six ribs carry the lower tier
    rib = wire(between(scroll(1, curl=5.0, n=24), (0.335, 2.725), (0.640, 2.505), 1.16), taper(0.0150, 0.55), seg=4, eyes=0.013)
    leaf = wire(between(scroll(1, curl=4.6, kind="C", n=16), (0.420, 2.560), (0.560, 2.500), 1.0, -1), taper(0.0085, 0.6), seg=3)
    metal += around(rib + [leaf], 6, 30)

    # Lower tier
    R, Z = 0.62, 2.45
    metal += [twisted(hoop(R, Z + 0.050, 132), 0.0155), wire(hoop(R, Z - 0.050, 52), 0.0125, seg=5, closed=True)]
    n = 18
    tall = wire(bent(scroll(0.150, n=17, curl=6.6), R, Z), taper(0.0084, 0.6), seg=3)
    metal += around([tall], n, 180 / n)
    for i in range(n):
        ang, big = 360 / n * i, i % 3 == 0
        r = 0.039 if big else 0.030
        m = turn(ang) @ tilt(R + 0.004, Z)
        metal += [move(p, m) for p in claw(r)]
        stones.append(move(brilliant(r), m))
    crest = [wire([(R, 0, Z + 0.055), (R + 0.006, 0, Z + 0.085), (R + 0.016, 0, Z + 0.112)], lambda t: 0.0085 - 0.004 * t, seg=4), ball("p", 0.0125, b, loc=(R + 0.018, 0, Z + 0.119), seg=6, rings=3)]
    for s in (1, -1):
        crest.append(wire(bent([(s * x, y) for x, y in ((0.004, 0.056), (0.020, 0.074), (0.036, 0.082), (0.046, 0.072), (0.038, 0.062))], R + 0.004, Z), taper(0.0070, 0.6), seg=3))
    metal += around(crest, 12, 0)

    # Candle arms: scroll from the hub, drip pan, cup, birthday candle
    arm = wire(between(scroll(1, curl=4.6, n=20), (0.030, 2.292), (0.452, 2.300), 1.06), taper(0.0130, 0.6), seg=4, eyes=0.012)
    brace = wire(between(scroll(1, curl=4.2, n=16), (0.400, 2.300), (0.628, 2.385), 1.10, -1), taper(0.0100, 0.6), seg=4)
    metal += around(arm + [brace], 6)
    cz = 2.353
    for i in range(6):
        spot = turn(60 * i) @ Matrix.Translation((0.42, 0, cz))
        pan = lathe("pan", [(0.0, -0.036), (0.036, -0.022), (0.070, -0.008), (0.084, 0.006), (0.078, 0.008), (0.037, -0.005), (0.045, 0.030), (0.038, 0.034), (0.035, 0.020)], b, seg=20, uv=(0.4, 0.5),
                    wobble=lambda a, r, z: r * (1 + 0.05 * math.cos(10 * a)) if r > 0.065 else r)
        parts, tip = candle()
        for p in parts:
            metal.append(move(p, spot @ Matrix.Translation((0, 0, 0.0)) @ turn(random.random() * 360)))
        metal.append(move(pan, spot))
        p = turn(60 * i) @ Vector((0.42, 0, cz + tip))
        marker(f"M_candle_{i}", (p.x + AXIS[0], p.y + AXIS[1], p.z))

    # Festoons of ball chain and the hanging crystals
    for i in range(6):
        a0 = math.radians(60 * i - 30)
        pts = []
        for k in range(23):
            t = k / 22
            a = a0 + math.radians(60) * t
            pts.append((R * math.cos(a), R * math.sin(a), Z - 0.062 - 0.105 * 4 * t * (1 - t)))
        metal.append(wire(pts, lambda t: 0.0090 if round(t * 22) % 2 else 0.0030, seg=4))
    for i in range(12):
        at_rib = i % 2
        z = Z - 0.074 if at_rib else Z - 0.172
        z = hang("oct", 0.036 if at_rib else 0.030, R, z, 30 * i)
        if at_rib:
            z = hang("oct", 0.030, R, z, 30 * i)
        hang("pear", 0.135 if at_rib else 0.115, R, z, 30 * i)
    for i in range(6):
        z = 2.245
        for kind, size in (("oct", 0.027), ("oct", 0.032), ("pear", 0.105)):
            z = hang(kind, size, 0.215, z, 60 * i)
    z = hang("oct", 0.044, 0, 2.196, 45)
    hang("pear", 0.165, 0, z, 45)

    for o in metal + stones:
        move(o, Matrix.Translation((*AXIS, 0)))
    pivot = (AXIS[0], AXIS[1], CEIL)
    print("  stones:", len(stones), "largest", max(len(o.data.polygons) for o in stones))
    dynamic(join("D_chandelier", metal, origin=pivot), hit="chandelier")
    dynamic(join("D_crystals", stones, origin=pivot), hit="chandelier", lit="probe")


# ---------------------------------------------------------------- fairy lights


def wire_line():
    """Centre line of the fairy-light wire: 0.05 above the bulbs, over the hooks. Returns points and hook positions."""
    anchors = [(-3.85, -3.9), (-3.8, -0.4), (-3.85, 3.0), (0.0, 3.05), (3.85, 3.0), (3.8, -0.4), (3.85, -3.9)]
    top, sag = 3.43, 0.34
    pts = []
    for (ax, ay), (bx, by) in zip(anchors, anchors[1:]):
        n = round(math.dist((ax, ay), (bx, by)) / 0.054)
        pts += [Vector((ax + (bx - ax) * k / n, ay + (by - ay) * k / n, top - sag * 4 * (k / n) * (1 - k / n))) for k in range(n)]
    pts.append(Vector((*anchors[-1], top)))
    return pts, [Vector((x, y, top)) for x, y in anchors]


def string():
    pts, hooks = wire_line()
    g, b = green(), brass()
    # The two ends go up into the ceiling behind their hooks.
    first = [Vector((-3.875, -4.05, CEIL + 0.01)), Vector((-3.872, -4.045, 3.55)), Vector((-3.865, -4.01, 3.475)), Vector((-3.857, -3.95, 3.44))]
    last = [Vector((-p.x, p.y, p.z)) for p in first][::-1]
    pts = first + pts + last
    tang = [(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(len(pts))]
    a, bb, phase = [], [], 0.0
    for i, (p, t) in enumerate(zip(pts, tang)):
        if i:
            phase += (p - pts[i - 1]).length / 0.20 * TAU
        side = t.cross(Vector((0, 0, 1))).normalized() if abs(t.z) < 0.9 else Vector((1, 0, 0))
        o = (side * math.cos(phase) + side.cross(t) * math.sin(phase)) * 0.0105
        a.append(p + o)
        bb.append(p - o)
    parts = [wire(a, 0.0135, g, seg=3, caps=False), wire(bb, 0.0135, g, seg=3, caps=False)]
    # Sockets: the bulbs' brass caps screw into them
    holder = lathe("socket", [(0.030, 0.012), (0.040, 0.012), (0.035, 0.064), (0, 0.084)], g, seg=9, uv=(0.3, 0.5), smooth=50)
    for (x, y, z), _ in lights.string_points():
        parts.append(copy(holder, Matrix.Translation((x, y, z))))
    bpy.data.objects.remove(holder)
    # Brass cup hooks in the ceiling
    for i, h in enumerate(hooks):
        top = CEIL - h.z
        flange = lathe("flange", [(0, top - 0.030), (0.016, top - 0.030), (0.024, top - 0.020), (0.044, top - 0.014), (0.048, top)], b, seg=12, uv=(0.3, 0.5))
        shape = [(0.0, top - 0.02), (0.0, 0.112), (0.014, 0.096), (0.040, 0.070), (0.046, 0.034), (0.030, -0.006), (0.0, -0.0225), (-0.032, -0.010), (-0.047, 0.022), (-0.050, 0.046)]
        hook = wire([(x, 0, z) for x, z in shape], 0.0095, seg=5, smooth_steps=2)
        tip = ball("tip", 0.012, b, loc=(-0.050, 0, 0.048), seg=6, rings=3)
        ang = {0: 0, 1: 0, 2: 45, 3: 90, 4: -45, 5: 180, 6: 180}[i]
        m = Matrix.Translation(h) @ turn(ang)
        parts += [move(p, m) for p in (flange, hook)]
        parts.append(move(tip, m))
    static(join("S_wire", parts))

    # The bulb: ribbed, flame-shaped glass, hanging down from the cap at the origin
    prof = [(0.0, -0.270), (0.008, -0.265), (0.016, -0.250), (0.027, -0.227), (0.040, -0.200), (0.053, -0.172), (0.063, -0.145), (0.069, -0.120), (0.0712, -0.097), (0.069, -0.076), (0.063, -0.056), (0.053, -0.038), (0.041, -0.021), (0.030, -0.006)]
    ribs = lambda a, r, z: r * (1 + 0.05 * min(1, max(0, (r - 0.012) / 0.04)) * (1.4 * abs(math.cos(3.5 * a + z * 9)) - 0.9))
    glass = lathe("glass", prof, mat("bulb", "#ffffff", rough=0.10), seg=28, smooth=180, wobble=ribs)
    cap = lathe("cap", [(0.0290, -0.010), (0.0350, -0.007), (0.0345, -0.001), (0.0300, 0.001), (0.0340, 0.005), (0.0300, 0.009), (0.0335, 0.013), (0.0290, 0.034)], b, seg=14, uv=(0.3, 0.5), smooth=60)
    dynamic(join("P_bulb", [glass, cap]), lit="probe")


# ---------------------------------------------------------------- light switch


def tag(w, h, r, thick, uv, m=None):
    """A slightly domed enamel plate, lying on z = 0, front up. uv = (x, y, width, height) in pixels of the atlas."""
    shape = lambda i: rrect(w, h, r, 5, i)
    z = lambda i: thick * (0.62 + 0.38 * (1 - (1 - min(i / (min(w, h) * 0.30), 1)) ** 2))
    ins = [0.004, 0.011, min(w, h) * 0.10, min(w, h) * 0.30]
    rings = [[(x, y, 0) for x, y in shape(0.003)], [(x, y, thick * 0.35) for x, y in shape(0)], [(x, y, thick * 0.55) for x, y in shape(0.0012)]]
    rings += [[(x, y, z(i)) for x, y in shape(i)] for i in ins]
    o = loft("tag", rings, enamel())
    lay = o.data.uv_layers["UVMap"]
    px, py, pw, ph = uv
    for l, d in zip(o.data.loops, lay.data):
        co = o.data.vertices[l.vertex_index].co
        d.uv = ((px + (co.x / w + 0.5) * pw) / 1024, 1 - (py + (0.5 - co.y / h) * ph) / 672)
    return o


def cloth_wire(pts, r, seg=8, steps=4, uv=None):
    """Cloth-covered wire; the braid goes once around it."""
    return tube("cloth", pts, r, braid(), seg=seg, smooth_steps=steps, uv=uv or TAU * r)


def staple(z, x, w=0.05):
    """An insulated staple over a wire that runs up the wall at x."""
    return wire([(x - w / 2, WALL + 0.01, z), (x - w / 2, WALL - 0.026, z), (x - w / 2 + 0.008, WALL - 0.038, z), (x + w / 2 - 0.008, WALL - 0.038, z), (x + w / 2, WALL - 0.026, z), (x + w / 2, WALL + 0.01, z)], 0.0055, seg=5)


def light_switch():
    X, Z, W, H, T = -2.12, 1.55, 0.46, 0.88, 0.10
    b, m = brass(), on_wall(X, Z)
    pips = [(-0.125, 0.195), (0.125, 0.195), (0, 0.284), (-0.125, 0.373), (0.125, 0.373), (0, -0.284)]
    pr, sw, sh = 0.036, 0.064, 0.122
    holes = [lambda i, p=p: circle(*p, pr - i, 26) for p in pips] + [lambda i: rrect(sw, sh, 0.016, 5, i)]
    body = one_uv(slab("domino", lambda i: rrect(W, H, 0.055, 6, i), T, ebony(), bevel=0.024, steps=5, holes=holes, deep=0.02))
    # A thin brass back plate, so that the black stands out from the dark wall
    body += one_uv(slab("back", lambda i: rrect(W + 0.028, H + 0.024, 0.067, 5, i), 0.016, b, bevel=0.006, steps=2), 0.8)
    # The slot goes right through
    body.append(loft("slot", [[(x, y, T - 0.02) for x, y in rrect(sw, sh, 0.016, 5)], [(x, y, 0.0) for x, y in rrect(sw, sh, 0.016, 5)]], ebony(), cap=False))
    for p in pips:
        body.append(lathe("pip", [(pr + 0.001, T - 0.0045), (pr * 0.92, T - 0.0035), (pr * 0.62, T - 0.0080), (0, T - 0.0105)], ivory(), seg=26, loc=(*p, 0), smooth=60))
    # Inlaid centre line, and the spinner: slotted, so that the lever can come out of it
    for s in (1, -1):
        body.append(box("line", (0.095, 0.011, 0.012), ivory(), loc=(s * 0.143, 0, T - 0.0035), bevel=0.002, seg=1))
    spin = slab("spinner", lambda i: circle(0, 0, 0.086 - i, 40), T + 0.016, b, bevel=0.012, bottom=T - 0.002, holes=[lambda i: rrect(sw - 0.012, sh - 0.010, 0.012, 5, i)], lip=0.003, deep=0.03, steps=4)
    body += one_uv(spin, 0.5)
    for a in (0, 180):
        body += [move(p, Matrix.Translation((0.063 * math.cos(math.radians(a)), 0, T + 0.0155))) for p in screw(0.0095, 0.006, b, 70 + a, 10)]
    # Knife-switch contacts at both ends of the travel: a brass fork that takes the match, held by a thumb screw
    path = rounded([(-0.040, 0.086), (-0.0285, 0.099), (-0.0285, 0.121), (-0.021, 0.1285), (0.021, 0.1285), (0.0285, 0.121), (0.0285, 0.099), (0.040, 0.086)], 2)
    side = []
    for i, v in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        side.append(Vector((-d.y, d.x)))
    fork = lambda e: [tuple(v + n * (0.0055 - e)) for v, n in zip(path, side)] + [tuple(v + n * e) for v, n in list(zip(path, side))[::-1]]
    jaw = loft("jaw", [[(x, y, z) for x, y in fork(e)][::-1] for e, z in ((0, T - 0.001), (0, T + 0.132), (0.0012, T + 0.135))], b)
    foot = box("foot", (0.046, 0.084, 0.006), b, loc=(0, 0.169, T + 0.0025), bevel=0.002, seg=1, uv=0.5)
    knurl = lathe("thumb", [(0.015, 0.005), (0.015, 0.014), (0.030, 0.017), (0.030, 0.044), (0.026, 0.048), (0.016, 0.0495), (0, 0.0505)], b, seg=36, loc=(0, 0.176, T), uv=(0.2, 0.5), smooth=35,
                  wobble=lambda a, r, z: r * (1 + (0.045 if round(a / TAU * 36) % 2 else -0.045)) if r > 0.027 else r)
    for part in (jaw, foot, knurl):
        body += [part, copy(part, turn(180))]
    # Screwed to the wall, top and bottom
    for y, a in ((0.384, 25), (-0.384, -50)):
        ring = lathe("washer", [(0.029, 0), (0.028, 0.004), (0.021, 0.005)], b, seg=16, loc=(0, y, T - 0.0005), uv=(0.2, 0.5))
        body += [ring] + [move(p, Matrix.Translation((0, y, T + 0.001))) for p in screw(0.021, 0.010, b, a)]
    # Enamel tag on two brass pins
    ty = H / 2 + 0.125
    plate = move(tag(0.42, 0.16, 0.030, 0.018, (0, 486, 480, 183)), Matrix.Translation((0, ty, 0.036)))
    body.append(plate)
    for s in (1, -1):
        body.append(lathe("pin", [(0.007, 0.0), (0.007, 0.050), (0.017, 0.050), (0.0165, 0.055), (0.010, 0.060), (0, 0.062)], b, seg=12, loc=(s * 0.196, ty, 0), uv=(0.2, 0.5)))
    parts = [move(p, m) for p in body]
    # Wire from the plate up to the fairy lights
    line = [(X, WALL - 0.045, Z + H / 2 - 0.03), (X, WALL - 0.030, Z + H / 2 + 0.03), (X, WALL - 0.017, Z + H / 2 + 0.10), (X + 0.008, WALL - 0.017, 2.25), (X - 0.004, WALL - 0.017, 2.50), (X + 0.010, WALL - 0.017, 2.74), (X + 0.018, WALL - 0.022, 2.90), (X + 0.04, WALL - 0.075, 3.03), (X + 0.075, WALL - 0.150, 3.10), (X + 0.115, WALL - 0.176, 3.108)]
    parts += [cloth_wire(line, 0.016, steps=3), staple(2.40, X + 0.001), staple(2.80, X + 0.013)]
    # ... where it is tied on
    x = X + 0.10
    t = (x + 3.85) / 3.85
    at = Vector((x, 3.0 + 0.05 * t, 3.43 - 0.34 * 4 * t * (1 - t)))
    parts.append(wire([at + Vector((0.0085 * (i / 8 - 2), 0.029 * math.cos(i * TAU / 8), 0.029 * math.sin(i * TAU / 8) + 0.006)) for i in range(34)], 0.0062, seg=5))
    static(join("S_switch", parts), hit="switch")

    # The lever: a red-headed match
    pivot = (X, WALL - T + 0.030, Z)
    r, tip = 0.0225, 0.42 + 0.030
    body = box("stick", (2 * r, 2 * r, tip - 0.055 + 0.038), lib("birch"), loc=(0, 0, (tip - 0.055 - 0.038) / 2), bevel=0.004, seg=1, uv=0.8)
    prof = [(0.0, 0.0), (0.014, -0.0035), (0.028, -0.014), (0.039, -0.031), (0.0445, -0.053), (0.044, -0.076), (0.039, -0.098), (0.033, -0.116), (0.029, -0.128), (0.0265, -0.138), (0.022, -0.141)][::-1]
    head = lathe("head", prof, red_wax(), seg=24, loc=(0, 0, tip), uv=(1.3, 0.24), smooth=180, wobble=lambda a, rr, z: rr * (1 + (0.10 * abs(math.cos(2 * a)) ** 3 if z < -0.11 else 0) + 0.022 * math.sin(3 * a + z * 40)))
    jitter(head, 0.0028, 0.03, 3)
    stick = [move(p, Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(90), 4, "X")) for p in (body, head)]
    dynamic(join("D_switch_toggle", stick, origin=pivot), hit="switch")


# ---------------------------------------------------------------- red button and sign


def fray(at, along, n, seed, r=0.016):
    """Loose threads where the cloth has worn through."""
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        a, l = rnd.random() * TAU, rnd.uniform(0.03, 0.075)
        side = Vector((math.cos(a), -abs(math.sin(a)), 0)).normalized()
        d = Vector((0, 0, along))
        p = Vector(at) + side * r
        bend = Vector((rnd.uniform(-1, 1), rnd.uniform(-0.8, 0.1), rnd.uniform(-1, 1))) * l * 0.55
        out.append(wire([p - d * 0.01, p + side * l * 0.35 + d * l * 0.35, p + side * l * 0.75 + d * l * 0.55 + bend], lambda t: 0.0030 if t < 0.9 else 0.0008, ivory(), seg=3))
    return out


def bell():
    X, Z = 2.165, 1.60  # between the curtain and the card screen
    b, m = brass(), on_wall(X, Z)
    # A crown cap: 21 crimps, a rounded shoulder, a pressed ring
    teeth, T = 21, 0.095
    crimp = lambda a, r, z: r + 0.019 * max(0.0, 1 - z / 0.080) ** 0.8 * (abs(math.cos(teeth * a / 2)) ** 0.8 * 2 - 1.15) * (1 if r > 0.350 else 0)
    skirt = lathe("skirt", [(0.399, 0.0), (0.389, 0.016), (0.372, 0.040), (0.355, 0.071), (0.338, 0.0855)], b, seg=teeth * 6, uv=(2.4, 1.0), smooth=70, wobble=crimp)
    top = lathe("top", [(0.3465, 0.0795), (0.3385, 0.0866), (0.3325, 0.0905), (0.327, 0.0905), (0.308, 0.089)], b, seg=64, uv=(2.4, 1.0), smooth=60)
    floor = lathe("floor", [(0.315, 0.062), (0.0, 0.062)], b, seg=32, uv=(1.8, 1.0))
    # The bezel the button slides in
    bezel = lathe("bezel", [(0.315, T - 0.002), (0.312, T + 0.022), (0.307, T + 0.035), (0.299, T + 0.042), (0.292, T + 0.041), (0.288, T + 0.034), (0.286, T - 0.002)], b, seg=56, uv=(1.8, 1.0))
    grain = twisted(hoop(0.3225, T - 0.002, 84), 0.0080)
    parts = [skirt, top, floor, bezel, grain]
    parts = [move(p, m) for p in parts]
    # Two cloth-covered cores, twisted, up to the ceiling; one of them has frayed
    z0, z1 = Z + 0.345, CEIL + 0.01
    core = [[], []]
    n = 46
    for k in range(n + 1):
        t = k / n
        z = z0 + (z1 - z0) * t
        c = Vector((X + 0.012 * math.sin(t * 9) * math.sin(math.pi * t) + 0.022 * t, WALL - 0.030, z))
        for i in (0, 1):
            a = z / 0.24 * TAU + i * math.pi
            core[i].append(c + Vector((math.cos(a), math.sin(a), 0)) * 0.0138)
    f = 29
    copper = wire(core[0][f - 1 : f + 3], 0.0075, seg=6)
    parts += [cloth_wire(core[0][:f], 0.0138, 6, 0), cloth_wire(core[0][f + 1 :], 0.0138, 6, 0), cloth_wire(core[1], 0.0138, 6, 0), copper]
    parts += fray(core[0][f - 1], 1, 9, 5, 0.0125) + fray(core[0][f + 1], -1, 8, 9, 0.0125)
    mid = lambda k: (core[0][k].x + core[1][k].x) / 2
    for k in (19, 38):
        parts.append(staple(core[0][k].z, mid(k), 0.066))
    # Where it goes into the ceiling
    parts.append(lathe("grommet", [(0.030, -0.018), (0.040, -0.014), (0.050, -0.004), (0.050, 0.0)], b, seg=16, loc=(mid(n), WALL - 0.034, CEIL), uv=(0.3, 0.5)))

    # The sign turns on two long brass screw eyes, between the curtain and the pocket watch
    sx, sz, sy, sw, h = 2.12, 2.30, WALL - 0.276, 0.43, 0.42
    for s in (1, -1):
        x = sx + s * (sw / 2 + 0.017)
        parts.append(move(lathe("collar", [(0.0165, 0.006), (0.0165, 0.016), (0.012, 0.022), (0.0068, 0.026)], b, seg=12, uv=(0.3, 0.5)), on_wall(x, sz)))
        parts.append(wire([(x, WALL - 0.01, sz), (x, sy + 0.013, sz)], 0.0068, seg=8))
        parts.append(wire([(x, sy + 0.0135 * math.cos(TAU * i / 14), sz + 0.0135 * math.sin(TAU * i / 14)) for i in range(14)], 0.0055, seg=6, closed=True))
        parts.append(wire([(sx + s * (sw / 2 - 0.006), sy, sz), (x + s * 0.012, sy, sz)], 0.0062, seg=8))
        parts.append(ball("knob", 0.0105, b, loc=(x + s * 0.016, sy, sz), seg=9, rings=5))
    static(join("S_call", parts), hit="button")

    # The coat button
    R, D = 0.275, 0.12
    y = WALL - T - 0.052 - D / 2
    red = glazed("fixtures_button", "#d3141c")
    holes = [(0.068 * math.cos(math.radians(a)), 0.068 * math.sin(math.radians(a))) for a in (45, 135, 225, 315)]
    floor = 0.030
    rim = [(0.170, -0.060), (0.235, -0.045), (0.266, -0.015), (0.2750, 0.010), (0.2735, 0.030), (0.266, 0.046), (0.254, 0.0565), (0.240, 0.060), (0.226, 0.0575), (0.214, 0.050), (0.204, 0.041), (0.192, 0.0345), (0.178, 0.0310), (0.166, floor), (0.158, floor)]
    body = [lathe("rim", rim, red, seg=64, smooth=60), lathe("bottom", [(0.170, -0.0595), (0.0, -0.0595)], red, seg=16)]
    body += slab("dish", lambda i: circle(0, 0, 0.158 - i, 64), floor, red, bevel=0.0001, bottom=floor - 0.0002, steps=1, holes=[lambda i, h=h: circle(*h, 0.0315 - i, 20) for h in holes], lip=0.0085, deep=0.088)
    one_uv(body, 0.62)
    # Crossed thread: three strands each way
    for d, (i, j) in enumerate(((0, 2), (1, 3))):
        p, q = Vector((*holes[i], 0)), Vector((*holes[j], 0))
        side = (q - p).normalized().cross(Vector((0, 0, 1)))
        for k in (-1, 0, 1):
            o, lift, e = side * k * 0.0135, 0.013 * d + (0.004 if k == 0 else 0), (q - p).normalized()
            # (distance from the hole's centre, height, how far the strands spread)
            half = [(0.004, -0.045, 0.7), (0.007, floor - 0.012, 0.85), (0.020, floor + 0.006, 1), (0.040, floor + 0.0105 + lift * 0.7, 1)]
            at = lambda s, z, w: p + e * s + o * w + Vector((0, 0, z))
            far = (q - p).length
            pts = [at(*h) for h in half] + [at(far / 2, floor + 0.0125 + lift, 1)] + [at(far - s, z, w) for s, z, w in half[::-1]]
            body.append(wire(pts, 0.0082, ivory(), seg=6, smooth_steps=2))
    c = (X, y, Z)
    dynamic(join("D_button", [move(p, on_wall(X, Z, y)) for p in body], origin=c), hit="button")

    # The enamel sign: the back is the front turned by 180 degrees about X, so it reads upright after the flip
    front = tag(sw, h, 0.036, 0.016, (0, 0, 504, 480))
    back = move(tag(sw, h, 0.036, 0.016, (512, 0, 504, 480)), Matrix.Rotation(math.pi, 4, "X"))
    pivot = (sx, sy, sz)
    dynamic(join("D_call_sign", [move(p, on_wall(sx, sz, sy)) for p in (front, back)], origin=pivot), hit="button")


# ---------------------------------------------------------------- stars


def stars():
    """Glow-in-the-dark stars; looking up while facing north they make a mouse that sniffs at the moon."""
    m = mat("glowstar", "#d3e8bd", rough=0.5, emit="#a8f7b4", emit_strength=0.35)

    def star(x, v, r, rot):
        """x = east, v = up in the picture (south)."""
        out, tips = [], 5
        rows = []
        for inset, z in ((0.0, 0.004), (0.0, -0.013), (0.12, -0.024)):
            ring = []
            for i in range(tips):
                a = TAU * i / tips + rot
                for da, q in ((-0.085, 0.955), (0.085, 0.955), (TAU / 10, 0.53)):
                    rr = r * q * (1 - inset)
                    ring.append((x + rr * math.cos(a + da), -v + rr * math.sin(a + da), CEIL + z))
            rows.append(ring[::-1])
        out = loft("star", rows, m)
        return shade(out, 50)

    parts = [star(x, v, r, rot) for x, v, r, rot in MOUSE]
    # Crescent moon
    cx, cv, R = MOON
    outer = [(math.cos(a), math.sin(a)) for a in [math.radians(-128 + 256 * i / 18) for i in range(19)]]
    ox, r2 = -0.42, math.dist(outer[0], (-0.42 - 0.0, 0))
    a1 = math.atan2(outer[-1][1], outer[-1][0] - ox)
    inner = [(ox + r2 * math.cos(a1 - 2 * a1 * i / 18), r2 * math.sin(a1 - 2 * a1 * i / 18)) for i in range(1, 18)]
    pts = outer + inner
    n = len(pts)
    mids = [((outer[i][0] + ([outer[0]] + inner[::-1] + [outer[-1]])[i][0]) / 2, (outer[i][1] + ([outer[0]] + inner[::-1] + [outer[-1]])[i][1]) / 2) for i in range(19)]
    centre = mids + mids[1:-1][::-1]
    rows = []
    for k, z in ((0.0, 0.004), (0.0, -0.013), (0.16, -0.023), (0.6, -0.029)):
        rows.append([(cx + R * ((p[0] + (c[0] - p[0]) * k) * math.cos(0.5) - (p[1] + (c[1] - p[1]) * k) * math.sin(0.5)), -cv - R * -((p[0] + (c[0] - p[0]) * k) * -math.sin(0.5) - (p[1] + (c[1] - p[1]) * k) * math.cos(0.5)), CEIL + z) for p, c in zip(pts, centre)])
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in row] for row in rows]
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    top = vs[-1]
    for i in range(18):
        lo, hi = i, i + 1
        other = lambda k: top[(n - k) % n] if k else top[0]
        q = [top[lo], top[hi], other(hi) if hi < 18 else top[18], other(lo)]
        q = list(dict.fromkeys(q))
        if len(q) > 2:
            bm.faces.new(q)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    moon = from_bm("moon", bm, m, smooth=50)
    box_uv(moon, 1.0)
    parts.append(moon)
    glow(join("G_stars", parts))


# (x, v, radius, rotation): v is up in the picture = south
MOUSE = [
    (2.05, 0.16, 0.150, 0.3), (1.72, 0.64, 0.085, 0.9), (1.18, 0.50, 0.115, 0.5),                                                                # nose, brow, eye
    (1.36, 1.12, 0.080, 0.2), (1.42, 1.60, 0.095, 0.7), (1.06, 1.93, 0.105, 1.0), (0.66, 1.72, 0.090, 0.4), (0.62, 1.27, 0.080, 0.8),           # ear
    (0.18, 1.16, 0.085, 0.1), (-0.30, 1.13, 0.100, 0.6), (-0.76, 0.92, 0.085, 0.3), (-1.08, 0.54, 0.095, 0.9), (-1.16, 0.08, 0.105, 0.2),        # back
    (-0.80, -0.20, 0.080, 1.1), (-0.30, -0.25, 0.090, 0.5), (0.24, -0.26, 0.075, 0.8), (0.78, -0.25, 0.095, 0.1), (1.24, -0.16, 0.080, 0.6), (1.66, -0.04, 0.070, 0.2),  # belly, chin
    (-1.58, -0.06, 0.080, 0.7), (-2.00, -0.24, 0.075, 0.0), (-2.34, -0.85, 0.085, 0.4), (-2.36, -1.26, 0.075, 1.0), (-2.66, -1.62, 0.085, 0.2), (-3.10, -1.62, 0.090, 0.7), (-3.36, -1.26, 0.130, 0.5),  # tail
]
MOON = (2.72, 1.42, 0.26)


def build():
    random.seed(51)
    chandelier()
    string()
    light_switch()
    bell()
    stars()
