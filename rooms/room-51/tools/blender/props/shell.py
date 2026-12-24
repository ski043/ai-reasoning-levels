"""The room itself: lolly-stick floor, gift-wrapped walls, the back of the chimney, pencil beams, mouse-hole window,
door-hanger door, and the lobby side of the wall (objects whose names start with X_)."""
from kit import *
from mathutils.geometry import delaunay_2d_cdt, tessellate_polygon

rnd = random.Random(51)
PAPER = 2.16  # one tile of gift wrap, in units
HOLE_R, HOLE_Z = 1.40, 1.50  # the mouse hole: half width, and the height where the arch springs
W_IN, W_OUT = 3.2, 3.7  # inside and outside face of the north wall

# local wall coordinates (s, depth into the wall, z), seen from inside with s to the right
NORTH = Matrix.Translation((0, 3.2, 0))
WEST = Matrix.Translation((-4, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, "Z")  # s = y
SOUTH = Matrix.Translation((0, -4.2, 0)) @ Matrix.Rotation(math.pi, 4, "Z")  # s = -x
OUTSIDE = Matrix.Translation((0, 3.7, 0)) @ Matrix.Rotation(math.pi, 4, "Z")  # s = -x, looking south from the lobby

# ---------------------------------------------------------------- materials


def wrap():
    return mat("shell_wrap", tex="shell_xmas_c", rough_tex="shell_xmas_r", normal_tex="shell_xmas_n", normal=1.8)


def paint():
    return mat("shell_paint", tex="shell_paint_c", rough_tex="shell_paint_r", normal_tex="shell_paint_n")


def gloss():
    return mat("shell_skirt", tex="shell_skirt_c", rough_tex="shell_skirt_r", normal_tex="shell_skirt_n")


def gnaw():
    return mat("shell_gnaw", tex="shell_gnaw_c", rough_tex="shell_gnaw_r", normal_tex="shell_gnaw_n")


def glass():
    return mat("glass", "#dfe8ee", rough=0.05, alpha=0.12)


def dark():
    return mat("shell_dark", "#0d0906", rough=1.0)


def lacquer():
    return mat("shell_lacquer", "#8a1519", rough=0.24)


def pale():  # match wood and coffee stirrers
    return lib("birch", "#e8dcc8")


def rough_pine():
    return lib("pine", "#7d5b40")


def core():
    return lib("paper")


# ---------------------------------------------------------------- helpers


def move(o, m):
    """Bakes matrix m (after the object's own transform) into the mesh."""
    o.data.transform(m @ o.matrix_basis)
    if (m @ o.matrix_basis).determinant() < 0:
        o.data.flip_normals()
    o.matrix_basis = Matrix()
    return o


def fract(p, q, amp, depth, r):
    """Midpoint displacement between two 2D points: a torn line. Returns the points after p, up to and including q."""
    if depth == 0:
        return [q]
    dx, dy = q[0] - p[0], q[1] - p[1]
    k = r.gauss(0, amp)
    m = ((p[0] + q[0]) / 2 - dy * k, (p[1] + q[1]) / 2 + dx * k)
    return fract(p, m, amp, depth - 1, r) + fract(m, q, amp, depth - 1, r)


def torn(pts, amp=0.16, step=0.045, seed=1, closed=True):
    """Turns a rough 2D polygon into a torn outline with points about `step` apart."""
    r = random.Random(seed)
    out = [] if closed else [pts[0]]
    for a, b in zip(pts, pts[1:] + pts[:1] if closed else pts[1:]):
        out += fract(a, b, amp, max(0, round(math.log2(max(1, math.dist(a, b) / step)))), r)
    return out


def flat(name, pts, m, depth=0.0, holes=(), uv=1.0, off=(0, 0), thick=0.0, page=None):
    """A single-sided sheet in wall coordinates: 2D outline (s, z), facing the room. page=(s0, z0, s1, z1) stretches the texture once."""
    loops = [[Vector((x, z, 0)) for x, z in pts]] + [[Vector((x, z, 0)) for x, z in h] for h in holes]
    v2 = [v for l in loops for v in l]
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    vs = [bm.verts.new((v.x, depth, v.y)) for v in v2]
    for a, b, c in tessellate_polygon(loops):
        area = (v2[b] - v2[a]).cross(v2[c] - v2[a]).z
        if abs(area) < 1e-9:
            continue
        try:
            bm.faces.new((vs[a], vs[b], vs[c]) if area > 0 else (vs[a], vs[c], vs[b]))
        except ValueError:
            pass
    if thick:
        i = 0
        for k, l in enumerate(loops):
            n = len(l)
            area = sum(l[j].x * l[(j + 1) % n].y - l[(j + 1) % n].x * l[j].y for j in range(n))
            flip = (area > 0) == (k == 0)
            back = [bm.verts.new((v.x, depth + thick, v.y)) for v in l]
            for j in range(n):
                q = (vs[i + j], back[j], back[(j + 1) % n], vs[i + (j + 1) % n])
                bm.faces.new(q if flip else q[::-1])
            i += n
    for f in bm.faces:
        for lp in f.loops:
            x, z = lp.vert.co.x, lp.vert.co.z
            lp[lay].uv = ((x - page[0]) / (page[2] - page[0]), (z - page[1]) / (page[3] - page[1])) if page else (x / uv + off[0], z / uv + off[1])
    return from_bm(name, bm, m, smooth=30)


def ring(name, a, b, m, depth, uv=1.0, closed=True):
    """Quads between two outlines with the same number of points (a outside, b inside, counter-clockwise)."""
    n = len(a)
    verts = [(x, depth, z) for x, z in a] + [(x, depth + 0.003, z) for x, z in b]
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n if closed else n - 1)]
    return mesh(name, verts, faces, m, uvs=[(x / uv, z / uv) for x, _, z in verts])


def grid(name, rows, m, uv_at, smooth=60, flip=False):
    """Quads over a grid of points rows[j][i]; uv_at(j, i) -> uv."""
    nj, ni = len(rows), len(rows[0])
    verts = [p for r in rows for p in r]
    uvs = [uv_at(j, i) for j in range(nj) for i in range(ni)]
    faces = [(j * ni + i, j * ni + i + 1, (j + 1) * ni + i + 1, (j + 1) * ni + i) for j in range(nj - 1) for i in range(ni - 1)]
    if flip:
        faces = [f[::-1] for f in faces]
    return mesh(name, verts, faces, m, uvs=uvs, smooth=smooth)


def stick(name, length, w, t, m, ends=(1, 1), seg=7, bev=0.013, uv=1.3, atlas=None, soft=True):
    """A lolly stick lying along x from 0 to length, top face at z = 0. ends: 1 = round, 0 = square."""
    h = w / 2
    n = seg if ends[1] else 1

    def outline_at(inset):
        r, out = h - inset, []
        if ends[1]:
            out += [(length - h + r * math.cos(a), r * math.sin(a)) for a in (math.pi * (k / seg - 0.5) for k in range(seg + 1))]
        else:
            out += [(length - inset, -r), (length - inset, r)]
        if ends[0]:
            out += [(h - r * math.cos(a), r * math.sin(a)) for a in (math.pi * (0.5 - k / seg) for k in range(seg + 1))]
        else:
            out += [(inset, r), (inset, -r)]
        return out

    rings = [(outline_at(bev), 0.0), (outline_at(bev * 0.35), -bev * 0.35), (outline_at(0), -bev), (outline_at(0), -t)]
    if not soft:
        del rings[1]
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    vs = [[bm.verts.new((x, y, z)) for x, y in ps] for ps, z in rings]
    k = len(vs[0])
    top = vs[0]
    if ends == (1, 1):
        for i in range(seg):
            j = k - 1 - i
            bm.faces.new((top[i], top[i + 1], top[j - 1], top[j]) if i else (top[0], top[1], top[k - 2], top[k - 1]))
    else:
        bm.faces.new(top)
    for a, b in zip(vs, vs[1:]):
        for i in range(k):
            bm.faces.new((a[i], b[i], b[(i + 1) % k], a[(i + 1) % k]))
    if ends != (1, 1):
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    ou, ov = rnd.random() * 5, rnd.random() * 5
    for f in bm.faces:
        for lp in f.loops:
            x, y, z = lp.vert.co
            if atlas is not None:  # row of the printed sticks
                lp[lay].uv = (x / length, 1 - (atlas * 270 + 135 - (y / w) * 262) / 810)
            else:
                lp[lay].uv = (x / uv + ou, (y - z) / uv + ov)
    return from_bm(name, bm, m, smooth=50)


STAND = Matrix(((0, -1, 0, 0), (0, 0, -1, 0), (1, 0, 0, 0), (0, 0, 0, 1)))  # a stick's x goes up, its top looks at the room


def bar(name, pts, w, d, m, bev=0.008, closed=False, uv=1.6, y=0.0):
    """Sweeps a bevelled rectangle (w across the path, d deep) along a 2D path (x, z). Front face at depth y."""
    n = len(pts)
    P = [Vector((p[0], p[1])) for p in pts]
    sec = [(-w / 2, bev), (-w / 2 + bev, 0), (w / 2 - bev, 0), (w / 2, bev), (w / 2, d - bev), (w / 2 - bev, d), (-w / 2 + bev, d), (-w / 2, d - bev)]
    rows, dist = [], 0.0
    dists = []
    for i, p in enumerate(P):
        a, b = P[i - 1] if (i or closed) else P[i], P[(i + 1) % n] if (i < n - 1 or closed) else P[i]
        t1, t2 = ((p - a).normalized() if (p - a).length else (b - p).normalized()), ((b - p).normalized() if (b - p).length else (p - a).normalized())
        t = (t1 + t2).normalized()
        nn = Vector((-t.y, t.x)) / max(0.4, t.dot(t1))
        if i:
            dist += (p - P[i - 1]).length
        dists.append(dist)
        rows.append([(p.x + nn.x * s, y + dd, p.y + nn.y * s) for s, dd in sec])
    ou, ov = rnd.random() * 5, rnd.random() * 5
    vv = [0]
    for a, b in zip(sec, sec[1:] + sec[:1]):
        vv.append(vv[-1] + math.dist(a, b))
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        dj = dists[j] if j else dist + (P[0] - P[-1]).length
        for k in range(8):
            f = bm.faces.new((vs[i][k], vs[j][k], vs[j][(k + 1) % 8], vs[i][(k + 1) % 8]))
            for lp, (u, v) in zip(f.loops, ((dists[i], vv[k]), (dj, vv[k]), (dj, vv[k + 1]), (dists[i], vv[k + 1]))):
                lp[lay].uv = (u / uv + ou, v / uv + ov)
    if not closed:
        for r, flip in ((vs[0], True), (vs[-1], False)):
            f = bm.faces.new(r if not flip else r[::-1])
            for lp in f.loops:
                lp[lay].uv = (lp.vert.co.x / uv + ou, lp.vert.co.y / uv + ov)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return from_bm(name, bm, m, smooth=35)


def arch(r, z0, n=20, cx=0.0, cz=HOLE_Z):
    """An arched opening's outline from bottom left, up, over and down to bottom right (clockwise)."""
    return [(cx - r, z0)] + [(cx - r * math.cos(math.pi * k / n), cz + r * math.sin(math.pi * k / n)) for k in range(n + 1)] + [(cx + r, z0)]


def wire(name, pts, r, m, seg=6, **kw):
    return tube(name, pts, r, m, seg=seg, **kw)


def coil(c, r, wr, turns, m, height, start=0.0, steps=10):
    return wire("coil", [(c[0] + r * math.cos(start + 2 * math.pi * i / steps), c[1] + r * math.sin(start + 2 * math.pi * i / steps), c[2] - height / 2 + height * i / (turns * steps)) for i in range(int(turns * steps) + 1)], wr, m, seg=6)


def drawing_pin(s, z, r=0.082):
    """A brass drawing pin pressed into the wall."""
    k = r / 0.082
    prof = [(r, 0.0), (r * 1.0, 0.006 * k), (r * 0.90, 0.014 * k), (r * 0.52, 0.024 * k), (0, 0.028 * k)]
    o = lathe("pin", prof, lib("brass"), seg=14, uv=(0.4, 0.4))
    return move(o, Matrix.Translation((s, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Rotation(rnd.random() * 6, 4, "Z"))


def clip(o, *planes):
    """Cuts away everything in front of each (point, normal) plane."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(o.data)
    bm.free()
    return o


# ---------------------------------------------------------------- floor


def floor():
    tints = [lib("birch", c) for c in ("#d6c4aa", "#c0a688", "#e8dcc8")]
    printed = label("shell_sticks", rough=0.6)
    parts, pins = [], []
    pitch, w = 0.4345, 0.421
    special = {10: [(-4.62, 3.3, 0)], 12: [(-3.42, 3.3, 1)], 7: [(-0.62, 3.3, 2)]}
    for c in range(19):
        x = -4.06 + (c + 0.5) * pitch
        runs = []
        if c in special:
            y0, l, row = special[c][0]
            runs.append((y0, l, row))
            y = y0 - 0.018
            while y > -4.3:
                n = rnd.uniform(2.6, 3.6)
                runs.append((y - n, n, None))
                y -= n + 0.018
            y = y0 + l + 0.018
        else:
            y = -4.3 - rnd.uniform(0.1, 2.9)
        while y < 3.3:
            n = rnd.uniform(2.6, 4.4)
            runs.append((y, n, None))
            y += n + rnd.uniform(0.012, 0.026)
        prev = None
        for y, n, row in runs:
            m = printed if row is not None else rnd.choice([t for t in tints if t is not prev] + [tints[0]])
            prev = m
            o = stick("stick", n, w + rnd.uniform(-0.004, 0.003), 0.055, m, atlas=row, seg=11, soft=False)
            z = -rnd.uniform(0, 0.013)
            tilt = Matrix.Rotation(math.radians(rnd.uniform(-0.55, 0.55)), 4, "X") @ Matrix.Rotation(math.radians(rnd.uniform(-0.1, 0.1)), 4, "Z")
            place = Matrix.Translation((x, y, z - 0.002)) @ Matrix.Rotation(math.pi / 2, 4, "Z") @ tilt
            move(o, place)
            parts.append(o)
            for e in (0.13, n - 0.13):  # dressmaker's pins instead of nails
                for sx in (-0.085, 0.085):
                    px, py = x + sx + rnd.uniform(-0.012, 0.012), y + e + rnd.uniform(-0.02, 0.02)
                    if -4.15 < py < 3.15 and abs(px) < 3.95:
                        top = (place @ Vector((e, -sx, 0))).z
                        pins.append((px, py, top))
    under = box("under", (8.6, 8.6, 0.05), dark(), loc=(0, -0.7, -0.105), bevel=0)
    boards = join("boards", parts)
    clip(boards, ((0, 3.6, 0), (0, 1, 0)), ((0, -4.92, 0), (0, -1, 0)))
    static(join("S_floor", [boards, under]))
    heads = []
    for i, (x, y, z) in enumerate(pins):
        r = 0.021
        if i % 17 == 4:
            o = lathe("p", [(0.02, -0.004), (0.036, 0.018), (0.025, 0.042), (0, 0.05)], lacquer(), seg=9)
        else:
            o = lathe("p", [(r, -0.004), (r * 0.92, 0.006), (0, 0.0105)], lib("tin"), seg=6, uv=(0.1, 0.1))
        o.location = (x, y, z)
        heads.append(o)
    dynamic(join("S_floor_pins", heads), lit="probe")


# ---------------------------------------------------------------- walls


def hole_outline(cs, cz, w, h, seed, n=190, lean=0.12):
    """A torn hole. Returns (printed edge, paper-core edge): the core shows as a pale fringe inside the print."""
    r = random.Random(seed)
    corners = sorted((2 * math.pi * (k + r.uniform(-0.33, 0.33)) / 11, r.uniform(0.74, 1.06)) for k in range(11))
    corners.append((corners[0][0] + 2 * math.pi, corners[0][1]))
    a, b = [], []
    for i in range(n):
        t = corners[0][0] + 2 * math.pi * i / n
        for (t0, r0), (t1, r1) in zip(corners, corners[1:]):
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0)
                base = r0 + (r1 - r0) * k
                break
        jag = mnoise.noise((t * 6, seed, 0)) * 0.07 + mnoise.noise((t * 17, seed, 3)) * 0.035 + mnoise.noise((t * 44, seed, 5)) * 0.018
        fr = 0.010 + 0.13 * max(0, mnoise.noise((t * 2.6, seed, 9)) + 0.12) + abs(mnoise.noise((t * 23, seed, 12))) * 0.035 + abs(mnoise.noise((t * 70, seed, 15))) * 0.02
        for out, k in ((a, base + jag + fr), (b, base + jag + mnoise.noise((t * 60, seed, 7)) * 0.012)):
            x, z = math.cos(t) * k * w / 2, math.sin(t) * k * h / 2
            out.append((cs + x + z * lean, cz + z))
    return a, b


def flap(p, angle, width, length, radius, spin, seed, skew=0.0, n=9, k=4):
    """A torn strip still attached at p (s, z). It starts out along `angle` in the wall plane, then curls towards the room
    and rolls over, so that its pale back shows. spin = how far it rolls, in degrees."""
    r = random.Random(seed)
    d = (math.cos(angle), math.sin(angle))
    side = (-d[1], d[0])
    rows = []
    for j in range(n + 1):
        t = j / n
        a = math.radians(spin) * min(1.0, t * 1.12) ** 1.15
        turn = math.radians(spin) / length
        along = math.sin(a) / turn if turn * length > 0.01 else t * length
        out = (1 - math.cos(a)) / turn
        w = width * (1 - 0.62 * t ** 1.6) * (1 + 0.10 * r.uniform(-1, 1))
        row = []
        for i in range(k + 1):
            u = i / k - 0.5
            s = u * w + skew * t * length + (0.02 * r.uniform(-1, 1) if j == n else 0)
            sag = 0.012 * math.cos(u * math.pi) * t
            row.append((p[0] + d[0] * along + side[0] * s, -0.002 - out - sag, p[1] + d[1] * along + side[1] * s))
        rows.append(row)
    uvp = lambda j, i: (rows[0][i][0] / PAPER + d[0] * j * length / n / PAPER, rows[0][i][2] / PAPER + d[1] * j * length / n / PAPER)
    front = grid("flap", rows, wrap(), uvp, flip=True)
    back = []
    for j, row in enumerate(rows):
        a = math.radians(spin) * min(1.0, j / n * 1.12) ** 1.15
        off = (d[0] * math.sin(a) * 0.004, math.cos(a) * 0.004, d[1] * math.sin(a) * 0.004)
        back.append([(x + off[0] * e, y + off[1] * e, z + off[2] * e) for (x, y, z), e in ((q, 0 if i in (0, k) or j == n else 1) for i, q in enumerate(row))])
    return [front, grid("flap", back, core(), lambda j, i: (i * 0.05 + p[0], j * 0.06 + p[1]))]


def page(pts, s, z, w=3.4, depth=0.016, seed=0, amp=0.10):
    """A torn piece of THE LOBBY GAZETTE; (s, z) is the bottom left corner of the whole page."""
    return flat("news", torn(pts, amp, 0.05, seed), label("shell_gazette", rough=0.88), depth, page=(s, z, s + w, z + w * 0.75))


def laths(s0, s1, z0, z1, broken=()):
    """Rough laths nailed to a stud, plaster squeezed between them, darkness behind."""
    out, z, i = [], z0, 0
    while z < z1:
        h = rnd.uniform(0.15, 0.19)
        a, b = s0 - 0.1, s1 + 0.1
        if i in broken:
            a = s0 + (s1 - s0) * 0.46
        o = box("lath", (b - a, 0.035, h), lib("pine", "#a98662"), loc=((a + b) / 2, 0.05 + rnd.uniform(0, 0.006), z + h / 2), bevel=0.008, seg=1, uv=1.5, rot=(0, rnd.uniform(-0.008, 0.008), 0))
        out.append(jitter(o, 0.006, 0.4, i))
        z += h + rnd.uniform(0.03, 0.05)
        i += 1
    out.append(box("stud", (0.26, 0.10, z1 - z0 + 0.3), rough_pine(), loc=(s0 + (s1 - s0) * 0.30, 0.125, (z0 + z1) / 2), bevel=0.015, seg=1, uv=1.5))
    return out


def wall_paper():
    parts = {"W": [], "N": [], "S": []}
    Z0, Z1 = 0.5, 3.6
    put = lambda w, *os: parts[w].extend(os)

    # --- west wall (s = y): three sheets, a big tear above the bed
    r = random.Random(3)
    edge = lambda s, seed: torn([(s, Z0), (s, Z1)], 0.004, 0.4, seed, closed=False)
    A, B = hole_outline(1.62, 2.42, 1.86, 1.16, 8)
    put("W", flat("p", [(-4.2, Z0), (-1.75, Z0), (-1.75, Z1), (-4.2, Z1)], wrap(), 0.0, uv=PAPER, off=(0.31, 0.12), thick=0.008))
    put("W", flat("p", [(-1.79, Z0), (0.60, Z0), (0.60, Z1), (-1.79, Z1)], wrap(), -0.004, uv=PAPER, off=(0.02, 0.135), thick=0.010))
    put("W", flat("p", [(0.56, Z0), (3.2, Z0), (3.2, Z1), (0.56, Z1)], wrap(), 0.0, holes=[A], uv=PAPER, off=(0.44, 0.10), thick=0.008))
    put("W", ring("core", A, B, core(), 0.003))
    put("W", *laths(0.6, 2.65, 1.70, 3.15, broken=(1, 5)))
    put("W", page([(0.95, 1.98), (1.62, 2.06), (2.32, 1.83), (2.58, 2.35), (2.45, 3.0), (1.5, 3.06), (0.78, 2.9), (1.02, 2.42)], -0.12, 0.98, seed=4))
    # strips that were pulled down: they start on the lower lip of the hole and roll over it
    low = lambda s: min((p for p in B if p[1] < 2.42), key=lambda p: abs(p[0] - s))
    for s, w_, l_, spin, sk, sd in ((1.18, 0.20, 0.42, 205, 0.15, 1), (1.98, 0.30, 0.55, 190, -0.12, 2)):
        p = low(s)
        put("W", *flap((p[0], p[1] - 0.02), math.radians(90), w_, l_, 0.1, spin, sd, sk))
    p = max((p for p in B if p[1] > 2.42), key=lambda p: p[1] - abs(p[0] - 1.7) * 0.6)
    put("W", *flap((p[0], p[1] + 0.015), math.radians(-90), 0.26, 0.30, 0.1, 75, 5, 0.1))
    for s, z in ((-4.05, 3.45), (-1.77, 3.44), (0.58, 3.46), (3.02, 3.42), (-1.77, 1.02), (-4.02, 1.05), (0.58, 1.45)):
        put("W", drawing_pin(s + r.uniform(-0.02, 0.02), z))

    # --- north wall (s = x): the middle sheet is cut round the mouse hole; one corner has come away
    n = 64
    cut = [(-1.53, Z0)] + [(x, z) for x, z in arch(1.52, 0.7, 40)] + [(1.53, Z0)]
    cut = [(x + mnoise.noise((x * 2.3, z * 2.3, 4)) * 0.05 + mnoise.noise((x * 9, z * 9, 1)) * 0.03, z + mnoise.noise((x * 2.3, z * 2.3, 9)) * 0.05 + mnoise.noise((x * 9, z * 9, 6)) * 0.03) for x, z in torn(cut, 0.03, 0.07, 6, closed=False)]
    cut[0], cut[-1] = (cut[0][0], Z0), (cut[-1][0], Z0)
    inner = [(x + (0 - x) * 0.022 * (0.25 + 2.6 * max(0, mnoise.noise((x * 2.4, z * 2.4, 0))) + abs(mnoise.noise((x * 19, z * 19, 2))) * 0.7), z + ((1.45 - z) if z > 1.45 else 0) * 0.022 * (0.25 + 2.6 * max(0, mnoise.noise((x * 2.4, z * 2.4, 0))) + abs(mnoise.noise((x * 19, z * 19, 2))) * 0.7)) for x, z in cut]
    put("N", flat("p", [(-4.0, Z0), (-1.96, Z0), (-1.96, Z1), (-4.0, Z1)], wrap(), 0.0, uv=PAPER, off=(0.27, 0.52), thick=0.008))
    put("N", flat("p", [(-2.0, Z0)] + cut + [(2.0, Z0), (2.0, Z1), (-2.0, Z1)], wrap(), -0.004, uv=PAPER, off=(0.5, 0.505), thick=0.010))
    put("N", ring("core", inner, cut, core(), 0.001, closed=False))
    tear = torn([(3.25, Z1), (3.36, 3.30), (3.62, 3.22), (4.0, 2.94)], 0.13, 0.05, 12, closed=False)
    tear[0], tear[-1] = (tear[0][0], Z1), (4.0, tear[-1][1])
    fringe = [(x + 0.05 + 0.03 * mnoise.noise((x * 9, z * 9, 2)), z + 0.05 + 0.04 * mnoise.noise((x * 8, z * 8, 5))) for x, z in tear]
    fringe[0], fringe[-1] = (fringe[0][0], Z1), (4.0, fringe[-1][1])
    put("N", flat("p", [(1.96, Z0), (4.0, Z0)] + tear[::-1] + [(1.96, Z1)], wrap(), 0.0, uv=PAPER, off=(0.11, 0.49), thick=0.008))
    put("N", ring("core", fringe[::-1], tear[::-1], core(), 0.002, closed=False))
    put("N", *laths(3.1, 4.0, 2.75, 3.6))
    put("N", page([(3.2, 3.0), (3.62, 3.12), (4.02, 2.8), (4.02, 3.3), (3.72, 3.42), (3.62, 3.62), (3.2, 3.62)], 1.42, 1.72, seed=9))
    q = tear[len(tear) * 5 // 9]
    put("N", *flap((q[0] - 0.03, q[1] - 0.03), math.radians(50), 0.62, 0.50, 0.1, 178, 21, 0.0))
    for s, z in ((-3.86, 3.45), (-1.98, 3.44), (1.98, 3.44), (-3.9, 1.12), (-1.98, 1.02), (3.1, 3.47), (3.86, 1.05)):
        put("N", drawing_pin(s + r.uniform(-0.02, 0.02), z))

    # --- south wall (s = -x): sheets left and right of the door, one above it, a low tear on the right
    A, B = hole_outline(3.05, 3.18, 0.98, 0.50, 5, n=90, lean=-0.3)
    put("S", flat("p", [(-4.0, Z0), (-0.92, Z0), (-0.92, Z1), (-4.0, Z1)], wrap(), 0.0, uv=PAPER, off=(0.4, 0.3), thick=0.008))
    put("S", flat("p", [(0.92, Z0), (4.0, Z0), (4.0, Z1), (0.92, Z1)], wrap(), 0.0, holes=[A], uv=PAPER, off=(0.13, 0.31), thick=0.008))
    put("S", flat("p", [(-0.95, 2.76), (0.95, 2.76), (0.95, Z1), (-0.95, Z1)], wrap(), -0.004, uv=PAPER, off=(0.7, 0.29), thick=0.010))
    put("S", ring("core", A, B, core(), 0.003))
    put("S", *laths(2.4, 3.7, 2.75, 3.6))
    put("S", page([(2.62, 2.85), (3.35, 2.98), (3.6, 3.5), (2.9, 3.6), (2.5, 3.3)], 0.55, 1.62, seed=14))
    p = min(B, key=lambda p: p[1] + abs(p[0] - 3.0) * 0.3)
    put("S", *flap((p[0], p[1] - 0.02), math.radians(90), 0.24, 0.34, 0.1, 200, 31, 0.2))
    for s, z in ((-3.88, 3.45), (-1.2, 3.46), (1.2, 3.45), (3.88, 3.45), (-3.88, 1.02), (3.88, 1.02)):
        put("S", drawing_pin(s + r.uniform(-0.02, 0.02), z))

    # --- solid wall behind everything, so that no light leaks in
    arch_hole = arch(1.43, 0.69, 32)
    put("W", flat("back", [(-4.4, -0.1), (3.4, -0.1), (3.4, 3.8), (-4.4, 3.8)], dark(), 0.18))
    put("N", flat("back", [(-4.4, -0.1), (4.4, -0.1), (4.4, 3.8), (-4.4, 3.8)], dark(), 0.18, holes=[arch_hole]))
    put("S", flat("back", [(-4.4, -0.1), (4.4, -0.1), (4.4, 3.8), (-4.4, 3.8)], dark(), 0.18, holes=[[(-0.80, 0.0), (0.80, 0.0), (0.80, 2.80), (-0.80, 2.80)]]))
    return parts


def wainscot(parts):
    """Lolly sticks painted cream, side by side; a red knitting needle lies along their round tops, held by office staples."""
    tones = [paint()]
    bare = lib("birch", "#d6c4aa")
    w, pitch, top = 0.216, 0.2225, 0.735

    def run(wall, s0, s1):
        n = round((s1 - s0) / pitch)
        p = (s1 - s0) / n
        for i in range(n):
            s = s0 + (i + 0.5) * p
            m = bare if rnd.random() < 0.035 else tones[0]
            h = top + rnd.uniform(-0.008, 0.004)
            o = stick("slat", h + 0.03, w + p - pitch - rnd.uniform(0, 0.003), 0.03, m, ends=(0, 1), seg=9, bev=0.012, uv=1.5, soft=False)
            move(o, Matrix.Translation((s, -0.036 - rnd.uniform(0, 0.004), -0.03)) @ Matrix.Rotation(math.radians(rnd.uniform(-0.35, 0.35)), 4, "Y") @ STAND)
            parts[wall].append(o)

    def needle(wall, s0, s1, knob=0):
        """knob: -1 at s0, 1 at s1, 0 = a sock needle with two points."""
        r, z, y = 0.0215, top + 0.022, -0.0225
        L = s1 - s0
        rad = lambda t: r * min(1.0, 0.18 + (t if knob == -1 else min(t, 1 - t) if knob == 0 else 1 - t) * L / 0.17 * 0.82)
        ends = [0, 0.012, 0.03, 0.06, 0.10, 0.17]
        ts = [0] + [e / L for e in ends[1:]] + [0.25, 0.5, 0.75] + [1 - e / L for e in ends[:0:-1]] + [1]
        pts = [(s0 + L * t, y, z) for t in ts]
        n = len(pts) - 1
        o = tube("needle", pts, lambda t: rad(ts[round(t * n)]), lacquer(), seg=10)
        parts[wall].append(o)
        if knob:
            s = s0 if knob == -1 else s1
            parts[wall].append(ball("knob", 0.05, lacquer(), loc=(s, -0.05, z), seg=16, rings=10))
        for k in range(max(2, round(L / 1.5))):
            s = s0 + L * (k + 0.5) / max(2, round(L / 1.5)) + rnd.uniform(-0.06, 0.06)
            t = lib("tin")
            parts[wall].append(box("st", (0.018, 0.010, 0.082), t, loc=(s, -0.049, z), bevel=0))
            for dz in (-0.036, 0.036):
                parts[wall].append(box("st", (0.018, 0.05, 0.010), t, loc=(s, -0.026, z + dz), bevel=0))

    run("W", -4.2, 3.2)
    run("N", -4.0, 4.0)
    run("S", -4.0, -1.07)
    run("S", 1.07, 4.0)
    needle("W", -4.08, 3.1, knob=-1)
    needle("N", -3.9, -1.56)
    needle("N", 1.56, 3.9)
    needle("S", -3.92, -1.20, knob=1)
    needle("S", 1.14, 3.92)


def walls():
    parts = wall_paper()
    wainscot(parts)
    for o in parts["W"]:
        move(o, WEST)
    for o in parts["N"]:
        move(o, NORTH)
    for o in parts["S"]:
        move(o, SOUTH)
    static(join("S_walls", parts["W"] + parts["N"] + parts["S"]))


# ---------------------------------------------------------------- the chimney


def bricks():
    """Real bricks: 4.3 long, 1.3 high. World coordinates; the faces look west, their plane is x = 4."""
    out = []
    ns = lambda y, z, f, k: mnoise.noise((y * f, z * f, k))

    def surface(y, z, y0, y1, z0, z1, k):
        """The point of the worn face that belongs to (y, z) on the ideal brick."""
        R = 0.135 + 0.05 * ns(y, z, 1.7, k)
        ey, ez = max(0, min(y - y0, y1 - y)), max(0, min(z - z0, z1 - z))
        d = min(1.0, math.hypot(max(0, R - ey), max(0, R - ez)) / R)
        depth = R * (1 - math.sqrt(max(0.0, 1 - d * d)))
        edge = min(ey, ez)
        chip = max(0, ns(y, z, 1.6, k + 20) - 0.16) * 0.9 + max(0, ns(y, z, 6.5, k + 40) - 0.22) * 0.30 + max(0, ns(y, z, 15, k + 50) - 0.2) * 0.12
        corner = max(0, 0.5 - math.hypot(ey, ez)) * max(0, ns(y0 + y, z0, 0.9, k + 60) + 0.2)
        depth += chip * max(0, 1 - edge / 0.34) ** 1.3 * 0.36 + corner * 0.30
        depth += ns(y, z, 0.8, k) * 0.016 + abs(ns(y, z, 3.3, k + 5)) * 0.020 + ns(y, z, 11, k) * 0.005 + 0.004
        wob = 0.026
        yy = y + (ns(z, y * 0.3, 2.4, k + 80) + 0.35 * ns(z, y, 9, k + 85)) * wob * (1 - min(1, ey / 0.4))
        zz = z + (ns(y, z * 0.3, 1.6, k + 90) + 0.35 * ns(y, z, 9, k + 95)) * wob * (1 - min(1, ez / 0.4))
        return (4.0 + max(-0.004, depth if depth < 0.10 else 0.10 + (depth - 0.10) * 0.45), yy, zz)

    def brick(y0, y1, z0, z1, k):
        # fine rings of points along the edges, a loose scatter in the middle
        flat2, rims = [], []
        for j, e in enumerate((0, 0.012, 0.034, 0.066, 0.110, 0.175)):
            a0, a1, b0, b1 = y0 + e, y1 - e, z0 + e, z1 - e
            step = 0.074 if j < 5 else 0.13
            ny, nz = round((a1 - a0) / step), round((b1 - b0) / step)
            loop = [(a0 + (a1 - a0) * i / ny, b0) for i in range(ny)] + [(a1, b0 + (b1 - b0) * i / nz) for i in range(nz)]
            loop += [(a1 - (a1 - a0) * i / ny, b1) for i in range(ny)] + [(a0, b1 - (b1 - b0) * i / nz) for i in range(nz)]
            rims.append(range(len(flat2), len(flat2) + len(loop)))
            flat2 += loop
        ny, nz = max(1, round((y1 - y0 - 0.6) / 0.21)), max(1, round((z1 - z0 - 0.6) / 0.21))
        flat2 += [(y0 + 0.3 + (y1 - y0 - 0.6) * (i + 0.5 * (j % 2)) / ny, z0 + 0.3 + (z1 - z0 - 0.6) * j / nz) for j in range(nz + 1) for i in range(ny + (1 - j % 2))]
        vs2, _, tris, *_ = delaunay_2d_cdt([Vector(p) for p in flat2], [], [], 0, 1e-6, False)
        ou, ov, turn = rnd.random() * 3, rnd.random() * 3, 1 if k % 2 else -1
        verts = [surface(p.x, p.y, y0, y1, z0, z1, k) for p in vs2]
        uvs = [(p.x * turn / 2.2 + ou, p.y * turn / 2.2 + ov) for p in vs2]
        faces = []
        for t in tris:
            a_, b_, c_ = (vs2[i] for i in t)
            faces.append(tuple(t) if (b_ - a_).cross(c_ - a_) < 0 else tuple(t)[::-1])
        # sides running back into the mortar
        rim = list(rims[0])
        n = len(verts)
        cy, cz = (y0 + y1) / 2, (z0 + z1) / 2
        for i in rim:
            x, y, z = verts[i]
            verts.append((4.2, y, z))
            p = vs2[i]
            oy, oz = (0.14 if p.x > y1 - 1e-4 else -0.14 if p.x < y0 + 1e-4 else 0), (0.14 if p.y > z1 - 1e-4 else -0.14 if p.y < z0 + 1e-4 else 0)
            uvs.append(((p.x + oy) * turn / 2.2 + ou, (p.y + oz) * turn / 2.2 + ov))
        m_ = len(rim)
        faces += [(rim[(i + 1) % m_], n + (i + 1) % m_, n + i, rim[i]) for i in range(m_)]
        o = mesh("brick", verts, faces, lib("brick", "#d8dce0"), uvs=uvs, smooth=50)
        out.append(o)

    J = 0.17
    Y0, Y1 = -4.36, 3.36
    beds = [(-0.32, 0.98), (0.98 + J, 2.28 + J), (2.28 + 2 * J, 3.72)]
    cuts = [[(Y0, -0.27), (-0.27 + J, Y1)], [(Y0, -2.36), (-2.36 + J, 2.11), (2.11 + J, Y1)], [(Y0, -0.10), (-0.10 + J, Y1)]]
    k = 0
    for (z0, z1), row in zip(beds, cuts):
        for y0, y1 in row:
            brick(y0, y1, z0, z1, k)
            k += 1

    def mortar(y0, y1, z0, z1, step=0.095):
        ny, nz = max(2, round((y1 - y0) / step * 0.93)), max(3, round((z1 - z0) / 0.055))
        rows = []
        for j in range(nz + 1):
            row = []
            for i in range(ny + 1):
                y, z = y0 + (y1 - y0) * i / ny, z0 + (z1 - z0) * j / nz
                x = 4.108 + ns(y, z, 1.9, 200) * 0.045 + ns(y, z, 7, 210) * 0.028 + ns(y, z, 17, 220) * 0.012
                row.append((max(4.05, x), y, z))
            rows.append(row)
        out.append(grid("mortar", rows, lib("mortar", "#cfc3b2"), lambda j, i: (rows[j][i][1] / 1.5, rows[j][i][2] / 1.5), smooth=70, flip=True))

    e = 0.07
    for a, b in ((beds[0][1], beds[1][0]), (beds[1][1], beds[2][0])):
        mortar(Y0, Y1, a - e, b + e)
    for (z0, z1), row in zip(beds, cuts):
        for (_, a), (b, _) in zip(row, row[1:]):
            mortar(a - e, b + e, max(z0 - J / 2, -0.1), min(z1 + J / 2, 3.68))
    out.append(move(flat("back", [(-3.6, -0.2), (4.4, -0.2), (4.4, 3.8), (-3.6, 3.8)], dark()), Matrix.Translation((4.21, 0, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z")))
    # a collar of mortar round the end of the green pencil
    collar = lathe("collar", [(0.27, 0.0), (0.25, 0.03), (0.215, 0.055), (0.175, 0.062), (0.14, 0.05)], lib("mortar", "#cfc3b2"), seg=22, uv=(1, 1.5), wobble=lambda t, r, z: r * (1 + 0.13 * mnoise.noise((math.cos(t) * 2, math.sin(t) * 2, z * 20))))
    out.append(move(collar, Matrix.Translation((4.03, -2.7, 3.45)) @ Matrix.Rotation(-math.pi / 2, 4, "Y")))
    static(join("S_bricks", out))


# ---------------------------------------------------------------- ceiling and pencil beams


def pencil(y, row, x0, x1, z=3.45, look=-1, tip=None):
    """A hexagonal pencil along x, 0.3 across the flats, flat side up. The stamped face looks down and towards look * y.
    row = its rows in the texture; tip = x of the sharpened point (beyond x1)."""
    a = 0.15
    R = a / math.cos(math.pi / 6)
    m = label("shell_pencils", rough=0.32)
    faces = []  # (angle of the face normal around x, texture band, reversed)
    bands = {0: 1, 1: 0, 2: 2, 3: 1, 4: 2, 5: 1}
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    xs = [x0, x0 + 0.02] + [x0 + (x1 - x0) * k / 6 for k in range(1, 6)] + [x1]
    e = 0.10  # how much of a face's half width is rounded off
    half = R / 2
    U = lambda x: (x + 4.1) / 8.2 if look < 0 else 1 - (x + 4.1) / 8.2
    V = lambda band, v: 1 - ((row * 3 + band) * 85.333 + 3 + v * 79.3) / 768

    def pt(f, side, x):
        n = math.radians(-90 + 60 * f)  # face 0 looks down; angles run towards look
        c, s = math.cos(n), math.sin(n)
        t = side * half * (1 - e)
        return (x, y + look * (c * a - s * t), z + (s * a + c * t))

    strips = [-1, -0.84, 0.84, 1]  # the narrow outer strips keep the wide faces flat when shaded smooth
    for f in range(6):
        nf = (f + 1) % 6
        for xa, xb in zip(xs, xs[1:]):
            quads = [((f, p), (f, q), bands[f], 0.5 - 0.46 * p, 0.5 - 0.46 * q) for p, q in zip(strips, strips[1:])]
            quads.append(((f, 1), (nf, -1), bands[f], 0.04, 0.0))
            for (fa, sa), (fb, sb), band, va, vb in quads:
                face = bm.faces.new([bm.verts.new(p) for p in (pt(fa, sa, xa), pt(fa, sa, xb), pt(fb, sb, xb), pt(fb, sb, xa))])
                for lp, (x, v) in zip(face.loops, ((xa, va), (xb, va), (xb, vb), (xa, vb))):
                    lp[lay].uv = (U(x), V(band, v))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces])
    out = [from_bm("pencil", bm, m, smooth=40)]
    # outward normals: the ring is open at both ends, so check one face
    p = out[0].data.polygons[0]
    if (Vector(p.center) - Vector((p.center.x, y, z))).dot(p.normal) < 0:
        out[0].data.flip_normals()
    if tip:
        n, slope = 48, 0.150 / 0.72
        ring_, cone, lead, point = [], [], [], []
        for i in range(n):
            t = 2 * math.pi * i / n + math.pi / 2
            k = (t - math.pi / 2 + math.pi / 6) % (math.pi / 3) - math.pi / 6
            rr = min(a / math.cos(k), R * 0.975)
            u = Vector((0, math.cos(t), math.sin(t)))
            ring_.append(Vector((x1, y, z)) + u * rr)
            cone.append(Vector((tip - rr / slope, y, z)) + u * rr)
            lead.append(Vector((tip - 0.045 / slope + 0.006 * math.sin(i * 2.1), y, z)) + u * 0.045)
            point.append(Vector((tip - 0.02, y, z)) + u * 0.010)
        # lacquer sleeve with its scalloped edge
        vs, fs, uvs = [], [], []
        for i in range(n):
            f = ((2 * math.pi * i / n) / (math.pi / 3) + 0.5) % 1
            for p in (ring_[i], cone[i]):
                vs.append(p)
                uvs.append((U(p.x), V(1, 0.1 + 0.8 * f)))
        fs = [(2 * i, 2 * i + 1, 2 * ((i + 1) % n) + 1, 2 * ((i + 1) % n)) for i in range(n)]
        out.append(mesh("sleeve", vs, fs, m, uvs=uvs))
        for ra, rb, mm, name in ((cone, lead, lib("birch", "#c0a688"), "cone"), (lead, point, lacquer(), "lead")):
            vs = [p for pair in zip(ra, rb) for p in pair]
            uvs = [(p.x / 0.8, (i // 2) / n * 0.6) for i, p in enumerate(vs)]
            out.append(mesh(name, vs, fs, mm, uvs=uvs))
        out.append(ball("nib", 0.0112, lacquer(), loc=(tip - 0.021, y, z), seg=10, rings=6))
        for o in out[1:4]:
            p = o.data.polygons[0]
            if (Vector(p.center) - Vector((p.center.x, y, z))).dot(p.normal) < 0:
                o.data.flip_normals()
    return out


def petals(y, z, seed):
    """The gift wrap where a beam was pushed through it: torn points curling into the room (west wall)."""
    r = random.Random(seed)
    out = []
    n = 9
    for i in range(n):
        a = 2 * math.pi * i / n + r.uniform(-0.12, 0.12)
        if math.sin(a) > 0.80:
            continue  # the ceiling is there
        p = (y + math.cos(a) * 0.245, z + math.sin(a) * 0.245)
        out += flap(p, a + math.pi, r.uniform(0.15, 0.20), r.uniform(0.09, 0.15), 0.1, r.uniform(80, 150), seed * 10 + i, r.uniform(-0.3, 0.3), 5, 2)
    return [move(o, WEST) for o in out]


def ceiling():
    parts = []
    x, i = -4.15, 0
    while x < 4.15:
        w = rnd.uniform(0.70, 0.98)
        o = box("plank", (w - 0.018, 8.0, 0.07), rough_pine(), loc=(x + w / 2, -0.5, 3.6 + 0.036 + rnd.uniform(0, 0.012)), bevel=0.012, seg=1, uv=2.1)
        parts.append(o)
        x += w
        i += 1
    parts.append(box("over", (8.8, 8.4, 0.05), dark(), loc=(0, -0.5, 3.74), bevel=0))
    # yellow: from the west wall to the brick, with a ferrule and a chewed eraser; it sits on a nail
    parts += pencil(0.55, 0, -4.1, 3.34, look=-1)
    fer = [(0.152, 0), (0.160, 0.008), (0.160, 0.05)]
    for k in range(3):
        b = 0.075 + k * 0.034
        fer += [(0.160, b - 0.006), (0.150, b + 0.004), (0.150, b + 0.012), (0.160, b + 0.022)]
    fer += [(0.160, 0.24), (0.150, 0.255), (0.150, 0.275), (0.160, 0.29), (0.160, 0.345), (0.150, 0.352)]
    parts.append(lathe("ferrule", fer, lib("brass"), seg=28, uv=(1, 0.8), loc=(3.33, 0.55, 3.45), rot=(0, math.pi / 2, 0)))
    parts.append(lathe("eraser", [(0.144, 0), (0.146, 0.10), (0.146, 0.22), (0.134, 0.27), (0.10, 0.30), (0.05, 0.315), (0, 0.318)], mat("shell_rubber", "#b9574c", rough=0.92), seg=24, loc=(3.675, 0.55, 3.45), rot=(0, math.pi / 2, 0), wobble=lambda t, r, z: r * (1 - 0.10 * max(0, mnoise.noise((math.cos(t) * 2.4, math.sin(t) * 2.4, z * 9))))))
    nail = [(0.0, 0.0), (0.026, 0.0), (0.026, 0.44), (0.062, 0.445), (0.064, 0.462), (0.040, 0.478), (0, 0.482)]
    parts.append(lathe("nail", nail, lib("tin"), seg=12, uv=(0.3, 0.5), loc=(4.04, 0.56, 3.263), rot=(0, -math.pi / 2, 0)))
    # red: sharpened, its point in the open; hung from the ceiling by parcel string
    parts += pencil(2.35, 1, -4.1, 2.62, look=-1, tip=3.56)
    hexa = [(0.155 * math.cos(t) / max(math.cos((t + math.pi / 6 + math.pi / 6) % (math.pi / 3) - math.pi / 6), 0.88), 0.155 * math.sin(t) / max(math.cos((t + math.pi / 6 + math.pi / 6) % (math.pi / 3) - math.pi / 6), 0.88)) for t in (2 * math.pi * k / 24 for k in range(24))]
    string = lib("linen", "#d8c39a")
    for k, sx in enumerate((2.300, 2.336, 2.372)):
        pts = [(sx + 0.012 * math.sin(i * 0.7 + k), 2.35 + p[0] * 1.075, 3.45 + p[1] * 1.075) for i, p in enumerate(hexa) if p[1] < 0.115]
        lo = min(range(len(pts)), key=lambda i: pts[i][2])
        order = sorted(pts, key=lambda p: math.atan2(-(p[1] - 2.35), -(p[2] - 3.45)))
        pts = [(sx, order[0][1] + 0.01, 3.62)] + order + [(sx, order[-1][1] - 0.01, 3.62)]
        parts.append(tube("string", pts, 0.0165, string, seg=6, uv=0.2))
    knot = (2.336, 2.35 - 0.02, 3.45 - 0.178)
    parts.append(ball("knot", 0.036, string, loc=knot, seg=10, rings=7, scale=(1.1, 1, 0.8)))
    for s in (-1, 1):
        parts.append(tube("bow", [knot, (knot[0] + s * 0.07, knot[1] - 0.03, knot[2] + 0.015), (knot[0] + s * 0.15, knot[1] - 0.035, knot[2] - 0.03), (knot[0] + s * 0.13, knot[1] - 0.02, knot[2] - 0.075), (knot[0] + s * 0.05, knot[1], knot[2] - 0.03), knot], 0.0125, string, seg=6, smooth_steps=4, uv=0.2))
        parts.append(tube("end", [knot, (knot[0] + s * 0.04, knot[1] - 0.02, knot[2] - 0.07), (knot[0] + s * 0.055, knot[1] - 0.01, knot[2] - 0.17)], 0.0125, string, seg=6, smooth_steps=3, uv=0.2))
    # green: wall to wall near the door, mortared into the chimney
    parts += pencil(-2.7, 2, -4.1, 4.08, look=1)
    for y, sd in ((0.55, 1), (2.35, 2), (-2.7, 3)):
        parts += petals(y, 3.45, sd)
    static(join("S_ceiling", parts))


# ---------------------------------------------------------------- the mouse hole and its window


def gnawed(profile, name, bites=1.0, n=120, z0=0.62):
    """Sweeps (depth y, outward offset, bite size) round the hole: old tooth marks, polished by years of passing fur."""
    path = []
    total = 2 * (HOLE_Z - z0) + math.pi * HOLE_R
    for i in range(n + 1):
        d = total * i / n
        if d < HOLE_Z - z0:
            path.append((HOLE_R, z0 + d, 1, 0, d))
        elif d < HOLE_Z - z0 + math.pi * HOLE_R:
            t = (d - HOLE_Z + z0) / HOLE_R
            path.append((HOLE_R * math.cos(t), HOLE_Z + HOLE_R * math.sin(t), math.cos(t), math.sin(t), d))
        else:
            path.append((-HOLE_R, z0 + total - d, -1, 0, d))
    rows, vv = [], [0.0]
    for (ya, oa, _), (yb, ob, _) in zip(profile, profile[1:]):
        vv.append(vv[-1] + math.dist((ya, oa), (yb, ob)))
    for y, off, b in profile:
        row = []
        for x, z, nx, nz, d in path:
            k = d * 5.2 + mnoise.noise((d * 1.3, y * 2, 0)) * 1.8
            scallop = abs(math.sin(k)) ** 0.7 * (0.65 + 0.55 * mnoise.noise((math.floor(k / math.pi) * 3.7, 1, 0)))
            fine = abs(math.sin(d * 17 + y * 5 + mnoise.noise((d * 3, y * 4, 2)) * 2))
            g = off + b * bites * (scallop * 0.95 + fine * 0.25 + mnoise.noise((d * 0.9, y * 3, 7)) * 0.5)
            row.append((x + nx * g, y + b * 0.10 * mnoise.noise((d * 4, y * 9, 11)), z + nz * g))
        rows.append(row)
    return grid(name, rows, gnaw(), lambda j, i: (path[i][4] / 1.5, vv[j] / 1.5 + 0.2), smooth=70)


def casement(side):
    """side = -1: hinge in the west, 1: hinge in the east. Coffee stirrers, matches and old glass."""
    y0, d = 3.240, 0.050
    R, w = 1.320, 0.058
    z0, gap = 0.778, 0.0035
    m = pale()
    parts = []
    c = R - w / 2
    top_in = lambda x, r: HOLE_Z + math.sqrt(max(0, r * r - x * x))
    xi = gap + w / 2
    parts.append(bar("hang", [(-c, z0), (-c, HOLE_Z)], w, d, m, y=y0))
    n = 15
    t1 = math.acos((gap + 0.002) / c)
    parts.append(bar("arch", [(-c * math.cos(t1 * k / n), HOLE_Z + c * math.sin(t1 * k / n)) for k in range(n + 1)], w, d, m, y=y0))
    parts.append(bar("meet", [(-xi, z0), (-xi, top_in(xi, c) - w * 0.45)], w, d, m, y=y0 + 0.001))
    parts.append(bar("rail", [(-c + w / 2 - 0.004, z0 + 0.036), (-xi - w / 2 + 0.004, z0 + 0.036)], 0.072, d - 0.006, m, y=y0 + 0.003))
    # glazing bars are matches: 2 x 3 panes
    r_in, mw = R - w, 0.031
    xm = -0.665
    parts.append(bar("match", [(xm, z0 + 0.07), (xm, top_in(xm, r_in) + 0.008)], mw, 0.034, m, bev=0.004, y=y0 + 0.012))
    head = lacquer() if side < 0 else dark()
    for k, z in enumerate((1.425, 2.055)):
        xl = -math.sqrt(r_in ** 2 - max(0, z - HOLE_Z) ** 2) - 0.006
        over = k == (0 if side < 0 else 1)  # one match still has its head: it lies over the meeting stile
        parts.append(bar("match", [(xl, z), (-xi + (0.0 if over else -w / 2 + 0.004), z)], mw, 0.032, m, bev=0.004, y=y0 - (0.018 if over else -0.006)))
        if over:
            parts.append(ball("head", 0.0245, head, loc=(-xi + 0.006, y0 - 0.002, z), seg=12, rings=8, scale=(1.45, 1, 1)))
    # panes: one sheet of glass, seen from both sides
    q = r_in + 0.012
    pane = [(-q, z0 + 0.06), (-xi, z0 + 0.06), (-xi, top_in(xi, q))] + [(-q * math.cos(t), HOLE_Z + q * math.sin(t)) for t in (t1 * k / 14 for k in range(13, -1, -1))]
    parts.append(flat("pane", pane, glass(), y0 + 0.024))
    b = flat("pane", pane, glass(), y0 + 0.028)
    b.data.flip_normals()
    parts.append(b)
    # brass wire hinges, wound round the hinge line
    br = lib("brass")
    for z in (0.98, 1.40):
        parts.append(coil((-R, y0 - 0.012, z), 0.0165, 0.0062, 3, br, 0.040, start=math.pi / 2))
        parts.append(wire("leaf", [(-R, y0 - 0.0285, z + 0.02), (-R + 0.03, y0 - 0.010, z + 0.022), (-R + 0.085, y0 - 0.007, z + 0.022), (-R + 0.097, y0 - 0.007, z + 0.010), (-R + 0.085, y0 - 0.007, z - 0.002), (-R + 0.04, y0 - 0.007, z)], 0.0062, br, smooth_steps=2))
        parts.append(ball("rivet", 0.011, br, loc=(-R + 0.078, y0 - 0.004, z + 0.010), seg=8, rings=5))
    if side > 0:  # latch: a bent pin that drops over a stud on the other casement
        z = 1.745
        parts.append(ball("stud", 0.017, br, loc=(-xi, y0 - 0.006, z), seg=10, rings=6))
        parts.append(wire("hook", [(-xi, y0 - 0.012, z), (-0.02, y0 - 0.016, z + 0.012), (0.03, y0 - 0.020, z + 0.010), (0.052, y0 - 0.020, z + 0.018), (0.058, y0 - 0.020, z + 0.002), (0.046, y0 - 0.020, z - 0.014)], 0.0066, br, smooth_steps=3))
    else:
        parts.append(lathe("stud", [(0.008, 0), (0.008, 0.024), (0.016, 0.026), (0.015, 0.034), (0, 0.037)], br, seg=10, loc=(-xi - 0.012, y0, 1.745), rot=(math.pi / 2, 0, 0)))
    if side > 0:
        for o in parts:
            move(o, Matrix.Scale(-1, 4, (1, 0, 0)))
    pivot = (side * R, y0 - 0.012, 0.0)
    o = join("D_casement_L" if side < 0 else "D_casement_R", parts, origin=pivot)
    return dynamic(o, hit="window")


def window():
    parts = []
    # wood of the skirting board round and through the hole
    parts.append(gnawed([(3.2045, 0.23, 0), (3.206, 0.12, 0.004), (3.209, 0.075, 0.012), (3.217, 0.042, 0.012), (3.229, 0.020, 0.006), (3.244, 0.006, 0.0), (3.40, 0.004, 0.0), (3.418, 0.012, 0.012), (3.45, 0.020, 0.036), (3.50, 0.022, 0.050), (3.55, 0.018, 0.052), (3.60, 0.018, 0.050), (3.645, 0.028, 0.052), (3.68, 0.050, 0.056), (3.70, 0.085, 0.060)], "hole"))
    m = pale()
    frame = arch(1.361, 0.755, 28)
    parts.append(bar("frame", frame, 0.076, 0.150, m, y=3.243))
    parts.append(bar("stop", arch(1.302, 0.755, 28), 0.044, 0.070, m, y=3.296, bev=0.006))
    # sill: the end of a paint-stirring stick, worn round at the front
    sill = box("sill", (2.96, 0.60, 0.062), paint(), loc=(0, 3.405, 0.725), bevel=0.022, seg=3, uv=1.5)
    parts.append(sill)
    # hinge pins and the other half of each hinge
    br = lib("brass")
    for s in (-1, 1):
        for z in (0.98, 1.40):
            parts.append(wire("hp", [(s * 1.32, 3.228, z - 0.034), (s * 1.32, 3.228, z + 0.034)], 0.0085, br))
            parts.append(ball("hb", 0.0125, br, loc=(s * 1.32, 3.228, z + 0.036), seg=8, rings=5))
            parts.append(wire("fl", [(s * 1.32, 3.228, z - 0.030), (s * 1.345, 3.236, z - 0.030), (s * 1.388, 3.238, z - 0.028)], 0.0062, br))
    static(join("S_window_frame", parts))
    casement(-1)
    casement(1)


# ---------------------------------------------------------------- the door


def leaf(name, length, row, m):
    """One leaf of a folding rule: x 0..length, z 0..0.3, the end(s) rounded, 0.05 thick, front at y = 0."""
    h = 0.15
    pts = [(0.0, 0.0), (length - h, 0.0)] + [(length - h + h * math.sin(a), h - h * math.cos(a)) for a in (math.pi * k / 12 for k in range(1, 12))] + [(length - h, 0.3), (0.0, 0.3)]
    if row == 1:
        pts = [(h, 0.0)] + pts[1:-1] + [(h - h * math.sin(a), h + h * math.cos(a)) for a in (math.pi * k / 12 for k in range(0, 12))]
    if row == 2:
        pts = [(length - x, 0.3 - z) for x, z in pts]
    z0 = -(480 - (row * 160 + 150)) / 500
    return outline(name, pts, 0.050, m, bevel=0.007, seg=1, face_uv=(0, z0, 3.2, z0 + 0.96))


def rivet(s, y, z, r=0.105):
    return lathe("rivet", [(r, 0), (r, 0.008), (r * 0.94, 0.015), (r * 0.50, 0.018), (r * 0.44, 0.030), (r * 0.25, 0.038), (0, 0.040)], lib("brass"), seg=20, uv=(0.4, 0.4), loc=(s, y, z), rot=(math.pi / 2, 0, 0))


def door():
    """Built in south-wall coordinates: s = -x runs to the right for someone who looks at the door from inside."""
    rule = label("shell_ruler", rough=0.55)
    br = lib("brass")
    fixed = []
    top, side = 2.89, 0.918
    # the frame is one folding rule: up, across, down
    o = leaf("jamb", top + 0.15, 0, rule)
    fixed.append(move(o, Matrix.Translation((-side + 0.15, -0.050, 0.0)) @ Matrix.Rotation(-math.pi / 2, 4, "Y")))
    o = leaf("lintel", 2 * side + 0.30, 1, rule)
    fixed.append(move(o, Matrix.Translation((-side - 0.15, -0.101, top - 0.15))))
    o = leaf("jamb", top + 0.15, 2, rule)
    fixed.append(move(o, Matrix.Translation((side - 0.15, -0.050, top + 0.15)) @ Matrix.Rotation(math.pi / 2, 4, "Y")))
    for s in (-side, side):
        fixed.append(rivet(s, -0.101, top))
    # doorway, a scrap of dark passage behind it, and a threshold made from half a lolly stick
    w, h, deep = 0.765, 2.745, 0.75
    pn = rough_pine()
    quads = {
        "l": [(-w, -0.002, 0), (-w, deep, 0), (-w, deep, h), (-w, -0.002, h)],
        "r": [(w, deep, 0), (w, -0.002, 0), (w, -0.002, h), (w, deep, h)],
        "t": [(-w, -0.002, h), (-w, deep, h), (w, deep, h), (w, -0.002, h)],
        "b": [(-w, deep, 0), (w, deep, 0), (w, deep, h), (-w, deep, h)],
    }
    mid = Vector((0, 0.4, 1.4))
    for k, q in quads.items():
        o = mesh(k, q, [(0, 1, 2, 3)], pn)
        if (mid - Vector(q[0])).dot(o.data.polygons[0].normal) < 0:
            o.data.flip_normals()
        box_uv(o, 1.8, 2 if k in "lrb" else 0)
        fixed.append(o)
    th = stick("threshold", 1.50, 0.20, 0.03, lib("birch", "#c0a688"), ends=(0, 0))
    fixed.append(move(th, Matrix.Translation((-0.75, 0.02, 0.016))))
    # number plate on the lintel, with two pins
    pl = box("plate", (0.40, 0.012, 0.25), br, loc=(0, -0.107, top + 0.002), bevel=0.004, seg=1)
    fixed.append(pl)
    fixed.append(flat("51", [(-0.194, top - 0.119), (0.194, top - 0.119), (0.194, top + 0.123), (-0.194, top + 0.123)], label("shell_plate", rough=0.36, metal=0.55), -0.1136, page=(-0.194, top - 0.119, 0.194, top + 0.123)))
    for s in (-0.166, 0.166):
        fixed.append(ball("pin", 0.013, br, loc=(s, -0.1136, top + 0.002), seg=10, rings=6, scale=(1, 0.6, 1)))

    # --- the card
    y0 = 0.018  # front face, just behind the wall plane
    zc, r = 2.13, 0.335
    x0, x1, z0, z1 = -0.745, 0.745, 0.030, 2.710
    pts = []
    for cx, cz, a0, rr in ((x1, z0, -90, 0.05), (x1, z1, 0, 0.07), (x0, z1, 90, 0.05), (x0, z0, 180, 0.09)):
        sx, sz = -1 if cx > 0 else 1, 1 if cz < 1 else -1
        pts += [(cx + sx * rr + rr * math.cos(math.radians(a0 + 90 * k / 5)), cz + sz * rr + rr * math.sin(math.radians(a0 + 90 * k / 5))) for k in range(6)]
    dense = []
    for a, b in zip(pts, pts[1:] + pts[:1]):
        n = max(1, round(math.dist(a, b) / 0.16))
        dense += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    dense = [(x + mnoise.noise((x * 5, z * 5, 1)) * 0.006, z + mnoise.noise((x * 5, z * 5, 5)) * 0.006) for x, z in dense]
    hole = [(r * math.cos(2 * math.pi * k / 40), zc + r * math.sin(2 * math.pi * k / 40)) for k in range(40)]
    card = outline("card", dense, 0.055, label("shell_door", rough=0.72), holes=[hole], bevel=0.014, seg=2, face_uv=(x0 - 0.004, z0 - 0.004, x1 + 0.004, z1 + 0.004))
    card.data.materials.append(core())
    for p in card.data.polygons:
        if p.normal.y > 0.5:
            p.material_index = 1
    for v in card.data.vertices:  # one dog-eared corner
        k = max(0, (v.co.z * -1 + 0.34) + (v.co.x * -1 - 0.50))
        v.co.y -= k * k * 0.35
    card.location = (0, y0, 0)
    moving = [card]
    eye = [(0.352, 0.050), (0.318, 0.050), (0.312, 0.030), (0.312, -0.006), (0.322, -0.024), (0.345, -0.034), (0.372, -0.032), (0.396, -0.020), (0.404, -0.002)]
    moving.append(lathe("eyelet", [(a, -b) for a, b in eye], br, seg=44, uv=(3, 0.6), loc=(0, y0, zc), rot=(math.pi / 2, 0, 0)))
    moving[-1].data.flip_normals()
    disc = [(0.318 * math.cos(2 * math.pi * k / 32), zc + 0.318 * math.sin(2 * math.pi * k / 32)) for k in range(32)]
    moving.append(flat("glass", disc, glass(), y0 + 0.022))
    g = flat("glass", disc, glass(), y0 + 0.027)
    g.data.flip_normals()
    moving.append(g)
    # the slit in the card, sewn up with red thread
    for k in range(4):
        s = -0.70 + k * 0.082
        z = 2.26 - 0.155 * (k / 3.2) + 0.0
        moving.append(wire("stitch", [(s - 0.012, y0 + 0.006, z + 0.045), (s - 0.006, y0 - 0.006, z + 0.034), (s + 0.002, y0 - 0.010, z), (s + 0.010, y0 - 0.006, z - 0.034), (s + 0.014, y0 + 0.006, z - 0.045)], 0.0065, lacquer(), seg=6))
    # a glass bead for a knob, on a brass pin
    kb = (-0.585, y0, 1.18)
    moving.append(lathe("rose", [(0.060, 0), (0.060, 0.006), (0.050, 0.013), (0.020, 0.016), (0.016, 0.05), (0, 0.05)], br, seg=20, uv=(0.4, 0.4), loc=kb, rot=(math.pi / 2, 0, 0)))
    moving.append(lathe("bead", [(0.018, 0.030), (0.052, 0.036), (0.078, 0.058), (0.088, 0.088), (0.080, 0.118), (0.054, 0.142), (0.020, 0.150)], lacquer(), seg=28, loc=kb, rot=(math.pi / 2, 0, 0)))
    moving.append(lathe("tip", [(0.020, 0.146), (0.026, 0.152), (0.020, 0.162), (0, 0.166)], br, seg=12, loc=kb, rot=(math.pi / 2, 0, 0)))
    # safety-pin hinges: the coil sits on the hinge line, one arm on the frame, one on the card
    hx, hy = 0.750, -0.036
    for z in (0.36, 1.44):
        wr, cr = 0.0125, 0.040
        fixed.append(coil((hx, hy, z), cr, wr, 2.5, br, 0.075, start=math.pi * 0.5, steps=12))
        fixed.append(wire("pinrod", [(hx, hy, z - 0.075), (hx, hy, z + 0.075)], 0.015, br, seg=8))
        fixed.append(ball("pinball", 0.024, br, loc=(hx, hy, z + 0.080), seg=10, rings=6))
        # frame arm: a loop of wire that goes into the ruler
        fixed.append(wire("arm", [(hx + 0.005, hy - 0.040, z - 0.036), (hx + 0.06, hy - 0.034, z - 0.036), (hx + 0.22, hy - 0.026, z - 0.034), (hx + 0.262, hy - 0.022, z - 0.030), (hx + 0.275, hy + 0.02, z - 0.030)], wr, br, smooth_steps=3))
        # door arm with the clasp
        dy = y0 - 0.014
        moving.append(wire("arm", [(hx, hy + 0.038, z + 0.040), (hx - 0.03, hy + 0.034, z + 0.040), (hx - 0.10, dy, z + 0.036), (hx - 0.24, dy, z + 0.030), (hx - 0.32, dy, z + 0.022)], wr, br, smooth_steps=3))
        moving.append(wire("arm2", [(hx - 0.06, y0 + 0.01, z - 0.020), (hx - 0.09, dy, z - 0.020), (hx - 0.24, dy, z - 0.012), (hx - 0.32, dy, z - 0.008)], wr * 0.85, br, smooth_steps=2))
        clasp = box("clasp", (0.115, 0.034, 0.094), br, loc=(hx - 0.325, dy - 0.004, z + 0.008), bevel=0.016, seg=3, uv=0.8)
        moving.append(clasp)
    for o in fixed + moving:
        move(o, SOUTH)
    static(join("S_door_frame", fixed))
    pivot = SOUTH @ Vector((hx, hy, 0))
    dynamic(join("D_door", moving, origin=pivot), hit="door")


# ---------------------------------------------------------------- the lobby side


def outside():
    # --- skirting board (outside coordinates: s = -x, depth -d = towards the lobby)
    parts = []
    L = 16.0
    f = -0.030  # the flat face of the board
    n = 140
    cut = []
    z0 = 0.665
    total = 2 * (HOLE_Z - z0) + math.pi * HOLE_R
    for i in range(n + 1):
        d = total * i / n
        off = 0.155 + 0.055 * mnoise.noise((d * 1.7, 3, 0)) + 0.045 * mnoise.noise((d * 6, 5, 0)) + 0.02 * mnoise.noise((d * 17, 9, 0))
        if d < HOLE_Z - z0:
            p = (-HOLE_R - off, z0 + d)
        elif d < HOLE_Z - z0 + math.pi * HOLE_R:
            t = (d - HOLE_Z + z0) / HOLE_R
            p = (-(HOLE_R + off) * math.cos(t), HOLE_Z + (HOLE_R + off) * math.sin(t))
        else:
            p = (HOLE_R + off, z0 + total - d)
        cut.append(p)
    lo = 0.665
    cut[0], cut[-1] = (cut[0][0], lo), (cut[-1][0], lo)
    face = [(-L, 0.40), (L, 0.40), (L, 3.95), (-L, 3.95)]
    parts.append(flat("board", face, gloss(), f, holes=[cut + []], uv=6.0, thick=0.006))
    # the gnawed rim, from the inside of the wall out to the paint
    rim = gnawed([(3.692, 0.068, 0.058), (3.700, 0.085, 0.060), (3.712, 0.125, 0.045), (3.722, 0.170, 0.030), (3.727, 0.215, 0.012), (3.7285, 0.29, 0.0)], "rim")
    parts_world = [rim]
    # mouldings, swept along x: (depth towards the lobby, height)
    shoe = [(0.0, -0.05), (0.46, -0.05), (0.46, 0.05), (0.44, 0.16), (0.38, 0.27), (0.29, 0.35), (0.19, 0.385), (0.17, 0.40), (0.17, 0.44), (0.10, 0.455), (0.03, 0.46)]
    cap = [(0.030, 3.90), (0.075, 3.905), (0.095, 3.93), (0.095, 3.97), (0.075, 3.995), (0.055, 4.02), (0.06, 4.10), (0.085, 4.19), (0.135, 4.28), (0.20, 4.35), (0.255, 4.41), (0.275, 4.47), (0.275, 4.52), (0.315, 4.53), (0.335, 4.56), (0.335, 4.62), (0.315, 4.655), (0.28, 4.67), (0.265, 4.74), (0.23, 4.84), (0.175, 4.93), (0.15, 4.98), (0.15, 5.02), (0.19, 5.03), (0.205, 5.06), (0.205, 5.13), (0.185, 5.17), (0.13, 5.195), (0.0, 5.20)]
    for prof in (shoe, cap):
        rows = [[(s, -d, z) for s in (-L, -8, 0, 8, L)] for d, z in prof]
        v = [0.0]
        for a, b in zip(prof, prof[1:]):
            v.append(v[-1] + math.dist(a, b))
        parts.append(grid("moulding", rows, gloss(), lambda j, i, v=v: (i * 8 / 6.0, v[j] / 6.0 + 0.37), smooth=35))
    parts.append(box("ledge", (2.98, 0.25, 0.05), gloss(), loc=(0, -0.125, 0.671), bevel=0.018, seg=2, uv=1.5))
    parts.append(box("riser", (2.95, 0.028, 0.10), gloss(), loc=(0, -0.016, 0.705), bevel=0.006, seg=1, uv=1.5))
    parts.append(flat("apron", [(-1.75, 0.45), (1.75, 0.45), (1.75, 0.64), (-1.75, 0.64)], gnaw(), -0.026, uv=1.5))
    static(join("X_skirting", [move(o, OUTSIDE) for o in parts] + parts_world))

    # --- wallpaper
    damask = mat("shell_damask", tex="shell_damask_c", rough_tex="shell_damask_r")
    wp = flat("paper", [(-16, 5.15), (16, 5.15), (16, 15), (-16, 15)], damask, -0.004, page=(-2.5, 4.3, 2.5, 10.8))
    static(join("X_wallpaper", [move(wp, OUTSIDE)]))

    # --- herringbone parquet, polished for a hundred years
    oak = lib("oak", "#d9b08a", key="shell_parquet", rough_tex=None, rough=0.24, normal=0.5)
    staves, w, k = [], 1.30, 5
    turn = Matrix.Translation((0, 12.7, 0)) @ Matrix.Rotation(math.radians(45), 4, "Z")

    def stave(cx, cy, along_x):
        c = turn @ Vector((cx * w, cy * w, 0))
        if abs(c.x) > 16 + k * w * 0.55 or not 3.7 - k * w * 0.55 < c.y < 22 + k * w * 0.55:
            return
        b = box("stave", (k * w - 0.014, w - 0.014, 0.05), oak, bevel=0.010, seg=1, uv=2.3)
        bm = bmesh.new()
        bm.from_mesh(b.data)
        bmesh.ops.delete(bm, geom=[f_ for f_ in bm.faces if f_.normal.z < -0.5], context="FACES")
        bm.to_mesh(b.data)
        bm.free()
        spin = Matrix.Rotation(0 if along_x else math.pi / 2, 4, "Z")
        staves.append(move(b, Matrix.Translation((0, 0, -0.075 - rnd.uniform(0, 0.004))) @ turn @ Matrix.Translation((cx * w, cy * w, 0)) @ spin))

    for i in range(-24, 25):
        for j in range(-4, 5):
            stave(i + 2 * k * j + k / 2, i + 0.5, True)
            stave(i + 0.5, i - 2 * k + 1 - 2 * k * j + k / 2, False)
    fl = clip(join("staves", staves), ((0, 3.72, 0), (0, -1, 0)), ((0, 22, 0), (0, 1, 0)), ((16, 0, 0), (1, 0, 0)), ((-16, 0, 0), (-1, 0, 0)))
    base = box("sub", (32, 18.26, 0.02), dark(), loc=(0, 12.87, -0.115), bevel=0)
    static(join("X_floor", [fl, base]))

    # --- the front step: mat, ladder of matches, plate, lantern
    br = lib("brass")
    P = []
    mat_ = box("mat", (0.98, 0.56, 0.035), lib("linen", "#d8c39a"), loc=(-0.55, 4.66, -0.030), bevel=0.012, seg=2, uv=0.6)
    P.append(mat_)
    top = mesh("mat_top", [(-0.08, 4.40, -0.0115), (-1.02, 4.40, -0.0115), (-1.02, 4.92, -0.0115), (-0.08, 4.92, -0.0115)], [(3, 2, 1, 0)], label("shell_doormat", rough=0.96), uvs=[(0, 1), (1, 1), (1, 0), (0, 0)])
    if top.data.polygons[0].normal.z < 0:
        top.data.flip_normals()
    P.append(top)
    # ladder leaning on the ledge, two matches and five rungs
    foot, head = Vector((0, 4.32, -0.05)), Vector((0, 3.962, 0.665))
    m = pale()
    for s in (-0.17, 0.17):
        a, b = foot + Vector((s - 0.55, 0, 0)), head + Vector((s * 0.9 - 0.55, 0, 0))
        P.append(tube("rail", [a, b], 0.021, m, seg=8, uv=1.2))
        P.append(ball("mh", 0.034, lacquer(), loc=b + (b - a).normalized() * 0.02, seg=12, rings=8, scale=(1, 1, 1.35)))
    for k in range(5):
        t = (k + 0.7) / 5.4
        c = foot.lerp(head, t) + Vector((-0.55, 0, 0))
        hw = 0.17 + (0.153 - 0.17) * t + 0.035
        P.append(tube("rung", [c + Vector((-hw, 0.006, 0)), c + Vector((hw, 0.006, 0))], 0.0135, m, seg=6, uv=1.2))
    # brass plate and lantern, to the left of the hole for someone in the lobby
    px, pz = 2.12, 1.42
    P.append(box("plate", (0.46, 0.016, 0.29), br, loc=(px, 3.739, pz), bevel=0.005, seg=1))
    pp = flat("51", [(-0.224, -0.139), (0.224, -0.139), (0.224, 0.139), (-0.224, 0.139)], label("shell_plate", rough=0.36, metal=0.55), 0.0, page=(-0.224, -0.139, 0.224, 0.139))
    P.append(move(pp, Matrix.Translation((px, 3.7485, pz)) @ Matrix.Rotation(math.pi, 4, "Z")))
    for s in (-0.195, 0.195):
        P.append(ball("pin", 0.014, br, loc=(px + s, 3.7485, pz), seg=10, rings=6, scale=(1, 0.6, 1)))
    lx, ly, lz = 2.12, 3.98, 1.98
    P.append(wire("bracket", [(lx, 3.73, lz + 0.62), (lx, 3.80, lz + 0.70), (lx, 3.92, lz + 0.72), (lx, 3.985, lz + 0.66), (lx, 3.96, lz + 0.60), (lx, 3.93, lz + 0.62)], 0.014, br, seg=8, smooth_steps=5))
    P.append(lathe("rose", [(0.055, 0), (0.055, 0.008), (0.03, 0.018), (0, 0.02)], br, seg=16, loc=(lx, 3.731, lz + 0.62), rot=(-math.pi / 2, 0, 0)))
    P.append(lathe("base", [(0, 0), (0.125, 0), (0.13, 0.012), (0.13, 0.035), (0.105, 0.05), (0.10, 0.075), (0.06, 0.085), (0.03, 0.09), (0, 0.092)], br, seg=18, uv=(1, 0.8), loc=(lx, ly, lz)))
    P.append(lathe("roof", [(0.108, 0.365), (0.145, 0.37), (0.145, 0.38), (0.11, 0.42), (0.055, 0.47), (0.05, 0.50), (0.065, 0.51), (0.035, 0.535), (0.018, 0.55), (0, 0.553)], br, seg=18, uv=(1, 0.8), loc=(lx, ly, lz)))
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        P.append(wire("post", [(lx + 0.112 * c, ly + 0.112 * s, lz + 0.04), (lx + 0.122 * c, ly + 0.122 * s, lz + 0.2), (lx + 0.112 * c, ly + 0.112 * s, lz + 0.375)], 0.0075, br, smooth_steps=2))
    P.append(wire("loop", [(lx + 0.05 * math.cos(t), ly, lz + 0.60 + 0.055 * math.sin(t)) for t in (2 * math.pi * k / 14 for k in range(14))], 0.0085, br, closed=True))
    P.append(lathe("chimney", [(0.092, 0.075), (0.100, 0.13), (0.100, 0.31), (0.092, 0.368)], glass(), seg=20, loc=(lx, ly, lz)))
    P.append(lathe("candle", [(0.034, 0.085), (0.034, 0.17), (0.026, 0.178), (0, 0.174)], core(), seg=12, loc=(lx, ly, lz)))
    static(join("X_front_step", P))
    fl_ = lathe("X_lantern_flame", [(0, 0), (0.014, 0.012), (0.021, 0.032), (0.016, 0.058), (0.006, 0.084), (0, 0.098)], mat("shell_flame", "#ffb45a", rough=1, emit="#ffa040", emit_strength=14), seg=12, loc=(lx, ly, lz + 0.178), smooth=180)
    glow(fl_)

    wreath()


def wreath():
    """Fir twigs wound into a ring over the arch, with a cranberry bow. Many tiny needles, so it is lit live."""
    c = Vector((0, 3.93, 3.555))
    R = 0.40
    g1 = mat("shell_fir", "#3f7a48", rough=0.7, two_sided=True)
    g2 = mat("shell_fir2", "#275536", rough=0.7, two_sided=True)
    parts = [tube("twig", [c + Vector((R * math.cos(t), 0, R * math.sin(t))) for t in (2 * math.pi * k / 28 for k in range(28))], 0.022, rough_pine(), seg=6, closed=True)]
    r = random.Random(12)
    verts, faces = {0: [], 1: []}, {0: [], 1: []}
    for i in range(60):
        t = 2 * math.pi * i / 60 + r.uniform(-0.05, 0.05)
        base = c + Vector((R * math.cos(t), 0, R * math.sin(t)))
        tang = Vector((-math.sin(t), 0, math.cos(t)))
        out = Vector((math.cos(t), 0, math.sin(t)))
        a = r.uniform(0, 2 * math.pi)
        lean = out * math.cos(a) + Vector((0, 1, 0)) * abs(math.sin(a)) * 0.9
        d = (tang * 0.95 + lean * r.uniform(0.45, 0.8)).normalized()
        L = r.uniform(0.24, 0.34)
        side = d.cross(Vector((0.3, 1, 0.2))).normalized()
        up = side.cross(d)
        g = i % 2
        for k in range(22):
            s = 0.06 + 0.94 * k / 21
            p = base + d * L * s - Vector((0, 0, 0.02 * s * s))
            for q in range(3):
                b = k * 1.1 + q * math.pi * 2 / 3 + r.uniform(-0.3, 0.3)
                n = side * math.cos(b) + up * math.sin(b)
                nd = (n + d * 0.95).normalized()
                e = p + nd * 0.098 * (1 - 0.45 * s) * r.uniform(0.85, 1.15)
                wv = nd.cross(Vector((r.uniform(-0.4, 0.4), 1, r.uniform(-0.4, 0.4)))).normalized() * 0.0046
                v0 = len(verts[g])
                verts[g] += [p - wv, p + wv, e]
                faces[g] += [(v0, v0 + 1, v0 + 2)]
    parts.append(mesh("needles", verts[0], faces[0], g1, smooth=0))
    parts.append(mesh("needles", verts[1], faces[1], g2, smooth=0))
    for i in range(9):
        t = 2 * math.pi * (i + 0.35) / 9
        for k in range(r.choice((2, 3))):
            parts.append(ball("berry", 0.030, lacquer(), loc=c + Vector((R * math.cos(t) + r.uniform(-0.05, 0.05), 0.075 + r.uniform(0, 0.02), R * math.sin(t) + r.uniform(-0.05, 0.05))), seg=8, rings=5))
    # the bow: felt ribbon with thickness
    felt = lib("felt", "#d3292b")
    kb = c + Vector((0, 0.115, -R - 0.02))

    def ribbon(pts, w0, w1):
        path = [Vector(p) for p in pts]
        fine = []
        for i in range(len(path) - 1):
            p0, p1, p2, p3 = path[max(i - 1, 0)], path[i], path[i + 1], path[min(i + 2, len(path) - 1)]
            for s in range(5):
                t = s / 5
                fine.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        fine.append(path[-1])
        n = len(fine) - 1
        secs = []
        for i, p in enumerate(fine):
            tn = (fine[min(i + 1, n)] - fine[max(i - 1, 0)]).normalized()
            wd = Vector((0, 1, 0)) * 0.55 + Vector((0, 0, 1)) * 0.2
            wd = (wd - tn * wd.dot(tn)).normalized()
            nn = tn.cross(wd) * 0.007
            w = (w0 + (w1 - w0) * i / n) / 2
            secs.append([p - wd * w - nn, p + wd * w - nn, p + wd * w + nn, p - wd * w + nn])
        bm = bmesh.new()
        lay = bm.loops.layers.uv.new("UVMap")
        vs = [[bm.verts.new(q) for q in s] for s in secs]
        for i in range(n):
            for k in range(4):
                fc = bm.faces.new((vs[i][k], vs[i + 1][k], vs[i + 1][(k + 1) % 4], vs[i][(k + 1) % 4]))
                for lp, uv in zip(fc.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                    lp[lay].uv = (uv[0] * 0.06, uv[1] * 0.1)
        bm.faces.new(vs[0][::-1])
        bm.faces.new(vs[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return from_bm("ribbon", bm, felt, smooth=50)

    for s in (-1, 1):
        parts.append(ribbon([kb, kb + Vector((s * 0.10, 0.02, 0.07)), kb + Vector((s * 0.21, 0.01, 0.075)), kb + Vector((s * 0.235, 0, 0.0)), kb + Vector((s * 0.13, -0.01, -0.035)), kb], 0.075, 0.075))
        parts.append(ribbon([kb, kb + Vector((s * 0.05, 0.0, -0.10)), kb + Vector((s * 0.10, -0.02, -0.20)), kb + Vector((s * 0.105, -0.03, -0.31))], 0.07, 0.09))
    parts.append(ball("knot", 0.042, felt, loc=kb + Vector((0, 0.012, 0)), seg=12, rings=8, scale=(1, 0.8, 1.1), uv=(0.4, 0.3)))
    dynamic(join("X_wreath", parts, origin=c), lit="probe")


def build():
    random.seed(51)
    floor()
    walls()
    bricks()
    ceiling()
    window()
    door()
    outside()
