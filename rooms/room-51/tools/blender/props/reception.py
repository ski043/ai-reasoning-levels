"""The reception desk: a cabinet of 28 matchboxes, the guest register, a bell made from a jingle bell, a thimble lamp,
the room's own Christmas tree, the notice and the keys.

Textures: tools/textures/labels/reception_*.html, then tools/textures/make_reception.py.
"""
import json
from kit import *

DESK = 1.25  # top of the counter
FRONT = -3.08  # closed drawer fronts
COLS, ROWS = 7, 4
PY, PZ = 3.3 / COLS, 0.95 / ROWS  # one matchbox, glue line included
CARD = 0.013
GOLDEN = math.radians(137.508)

# ---------------------------------------------------------------- materials and texture regions

_js = open(os.path.join(ROOT, "tools", "textures", "labels", "reception_lib.js")).read()
ATLAS = json.loads(_js[_js.index("{") : _js.index("};") + 1])


def px(rect, size, inset=1.0):
    """Pixel rectangle (x, y, w, h from the top left) -> (u0, v0, u1, v1)."""
    x, y, w, h = rect
    return ((x + inset) / size[0], 1 - (y + h - inset) / size[1], (x + w - inset) / size[0], 1 - (y + inset) / size[1])


def at(key):
    return px(ATLAS[key], ATLAS["size"])


def gl(i, j, w=1):
    return px((i * 128, j * 128, 128 * w, 128), (512, 512), 4)


WAX, RUBY, AMBER, GREEN, PEARL, BONE, HORN, SATIN = gl(0, 0), gl(1, 0), gl(2, 0), gl(3, 0), gl(0, 1), gl(1, 1), gl(2, 1), gl(3, 1)
TORTOISE, LACQUER, SHELL, BLUE, CEDAR, LEAD, BLACK = gl(0, 2, 2), gl(2, 2), gl(3, 2), gl(0, 3), gl(1, 3), gl(2, 3), gl(3, 3)


def M(kind):
    if kind == "print":
        return mat("reception_print", tex="reception_print", normal_tex="reception_print_n", normal=0.8, rough=0.78)
    if kind == "gloss":
        return mat("reception_gloss", tex="reception_gloss", rough_tex="reception_gloss_r")
    if kind == "wood":
        return mat("reception_wood", tex="reception_wood", rough=0.48)
    if kind == "book":
        return mat("reception_book", tex="reception_book", rough=0.72)
    if kind == "notice":
        return label("reception_notice", rough=0.85)
    if kind == "coin":
        return mat("reception_coin", tex="reception_coin_c", rough_tex="reception_coin_r", normal_tex="reception_coin_n", metal=1.0)
    if kind == "needle":
        return mat("reception_needle", tex="reception_needle", rough=0.5)
    if kind == "bulb":
        return mat("reception_bulb", "#ffd9a0", rough=0.3, emit="#ffb45e", emit_strength=9.0)
    if kind == "knurl":
        return mat("reception_knurl", tex="reception_knurl_c", rough_tex="reception_knurl_r", normal_tex="reception_knurl_n", metal=1.0)
    if kind == "steel":
        return lib("tin", "#c4bcae")  # old nickel: a little darker and warmer than new tin
    return lib(kind)


def layer(o):
    return o.data.uv_layers.get("UVMap") or o.data.uv_layers.new(name="UVMap")


def cell(o, r, sx=1.0, sy=1.0):
    """Moves UVs that run over 0..1 into the region r. sx, sy scale them first (folded back and forth, so nothing repeats hard)."""
    fold = lambda t: 1 - abs(1 - (t % 2.0))
    for d in layer(o).data:
        u, v = d.uv
        u, v = fold(u * sx) if sx != 1 or not 0 <= u <= 1 else u, fold(v * sy) if sy != 1 or not 0 <= v <= 1 else v
        d.uv = (r[0] + (r[2] - r[0]) * u, r[1] + (r[3] - r[1]) * v)
    return o


def planar(o, r, f, pick=lambda n: True):
    """UV from position: f(co) -> (u, v) in 0..1 of region r, for the faces whose normal passes `pick`."""
    lay, me = layer(o), o.data
    for p in me.polygons:
        if pick(p.normal):
            for li in p.loop_indices:
                u, v = f(me.vertices[me.loops[li].vertex_index].co)
                lay.data[li].uv = (r[0] + (r[2] - r[0]) * min(1, max(0, u)), r[1] + (r[3] - r[1]) * min(1, max(0, v)))
    return o


def swatch(o, r, scale=0.12):
    """Box-projects small plain things into a swatch."""
    box_uv(o, scale)
    return cell(o, r, 1.0001, 1.0001)


# ---------------------------------------------------------------- small makers


def rrect(w, h, r, n=2):
    """Rounded rectangle, counter-clockwise, centred on 0: [(x, y), ...]"""
    out = []
    for cx, cy, a in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        out += [(cx + r * math.cos(math.radians(a + 90 * i / n)), cy + r * math.sin(math.radians(a + 90 * i / n))) for i in range(n + 1)]
    return out


def loft(name, loops, m, caps=(True, True), smooth=40):
    """Skins closed loops with the same number of points and makes the faces look outwards. UV: along the loop, and from loop to loop."""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rings = [[bm.verts.new(p) for p in l] for l in loops]
    n = len(loops[0])
    for k in range(len(rings) - 1):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
            for lp, uv in zip(f.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                lp[lay].uv = (uv[0] / n, uv[1] / (len(rings) - 1))
    if caps[0]:
        bm.faces.new(rings[0][::-1])
    if caps[1]:
        bm.faces.new(rings[-1])
    bm.normal_update()
    mid = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
    if sum((f.calc_center_median() - mid).dot(f.normal) * f.calc_area() for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    return from_bm(name, bm, m, smooth=smooth)


def grid(name, f, nu, nv, m, flip=False, smooth=180):
    """A surface f(u, v) -> point, with UV = (u, v). Faces look along du x dv."""
    verts, uvs = [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            verts.append(f(i / nu, j / nv))
            uvs.append((i / nu, j / nv))
    faces = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    return mesh(name, verts, [q[::-1] for q in faces] if flip else faces, m, uvs=uvs, smooth=smooth)


def ribbon(name, pts, sides, widths, r=SATIN, thick=0.003, m=None):
    """A flat band with a little thickness. pts: centre line, sides: direction of the width at each point, widths: number or list."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    sides = [Vector(sides).normalized()] * n if not isinstance(sides, list) else [Vector(s).normalized() for s in sides]
    widths = widths if isinstance(widths, list) else [widths] * n
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rings, d = [], [0.0]
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        s = (sides[i] - t * sides[i].dot(t)).normalized()
        nn = t.cross(s)
        a, b, q = s * widths[i] / 2, nn * thick / 2, []
        for v in (p - a + b, p + a + b, p + a - b, p - a - b):
            q.append(bm.verts.new(v))
        rings.append(q)
        if i:
            d.append(d[-1] + (p - pts[i - 1]).length)
    vv = (0.0, 1.0, 1.0, 0.0)
    for i in range(n - 1):
        for k in range(4):
            j = (k + 1) % 4
            f = bm.faces.new((rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]))
            for lp, (a, b) in zip(f.loops, ((i, vv[k]), (i, vv[j]), (i + 1, vv[j]), (i + 1, vv[k]))):
                lp[lay].uv = (d[a] / 0.12, b)
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return cell(from_bm(name, bm, m or M("gloss"), smooth=60), r, 1.0001)


def place(objs, matrix):
    """Applies a matrix to a list of loose parts."""
    bpy.context.view_layer.update()
    for o in objs:
        o.data.transform(matrix @ o.matrix_world)
        o.matrix_world = Matrix()
    return objs


def aim(z, x=(1, 0, 0)):
    """Rotation matrix that turns local Z to `z`, with local X as close as possible to `x`."""
    z = Vector(z).normalized()
    x = Vector(x)
    x = (x - z * x.dot(z)).normalized()
    return Matrix((x, z.cross(x), z)).transposed().to_4x4()


def bead(r, col, loc, seg=14, rings=9, hole=True, up=(0, 0, 1)):
    o = ball("bead", r, M("gloss"), seg=seg, rings=rings)
    for d in layer(o).data:
        d.uv.y = d.uv.y / (math.pi * r)
    cell(o, col)
    place([o], Matrix.Translation(loc) @ aim(up))
    return o


def wound(key, r, z0, z1, seg=24, reps=6, bulge=0.004):
    """Thread wound on a reel: the winding swatch repeats around, so the thread stays fine."""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    R, rows = at(key), 4
    ring = [[bm.verts.new(((r + bulge * math.sin(math.pi * k / rows)) * math.cos(2 * math.pi * i / seg), (r + bulge * math.sin(math.pi * k / rows)) * math.sin(2 * math.pi * i / seg), z0 + (z1 - z0) * k / rows)) for i in range(seg)] for k in range(rows + 1)]
    per = seg // reps
    for k in range(rows):
        for i in range(seg):
            j = (i + 1) % seg
            f = bm.faces.new((ring[k][i], ring[k][j], ring[k + 1][j], ring[k + 1][i]))
            a = i % per
            for lp, (u, v) in zip(f.loops, ((a, k), (a + 1, k), (a + 1, k + 1), (a, k + 1))):
                lp[lay].uv = (R[0] + (R[2] - R[0]) * u / per, R[1] + (R[3] - R[1]) * (1 - abs(1 - 2 * v / rows)))
    return from_bm("wound", bm, M("print"), smooth=180)


def thread(pts, r=0.006, key="threadred", steps=4, seg=6, closed=False):
    o = tube("thread", pts, r, M("print"), seg=seg, smooth_steps=steps, closed=closed, uv=0.05)
    R = at(key)  # one winding row of the swatch, so the twist shows
    return cell(o, (R[0], R[1], R[2], R[1] + (R[3] - R[1]) / 15), 1.0001, 1.0)


def bow(size, tails=(0.75, 0.9), r=SATIN):
    """A ribbon bow facing +X, knot at the origin, loops along +-Y."""
    out = []
    for s in (1, -1):
        pts, sd, w = [], [], []
        n = 12
        for i in range(n + 1):
            a = i / n * 2 * math.pi
            k = 0.5 - 0.5 * math.cos(a)  # 0 at the knot, 1 at the far end
            y = s * size * (0.05 + 0.95 * k ** 0.8)
            x = size * 0.27 * math.sin(a) * (0.6 + 0.4 * k)
            z = size * (0.17 * k ** 1.3)
            pts.append((x, y, z))
            sd.append((0, -0.32 * s * k, 1))
            w.append(size * (0.22 + 0.42 * math.sin(math.pi * min(1, k * 1.05)) ** 0.8 * 0.6 + 0.26 * k))
        out.append(ribbon("loop", pts, sd, w, r, thick=size * 0.03))
        L = size * (tails[0] if s > 0 else tails[1])
        pts = [(0.0, s * size * 0.03, -0.02 * size), (0.10 * size, s * L * 0.28, -L * 0.22), (0.05 * size, s * L * 0.46, -L * 0.55), (0.10 * size, s * L * 0.72, -L * 0.92)]
        out.append(ribbon("tail", pts, [(0, 1, 0.55 * s), (0, 1, 0.6 * s), (0, 1, 0.5 * s), (0, 1, -0.15 * s)], [size * 0.2, size * 0.32, size * 0.36, size * 0.38], r, thick=size * 0.03))
    k = ball("knot", size * 0.16, M("gloss"), seg=10, rings=7, scale=(0.9, 1.0, 1.15))
    cell(k, r, 3.0, 2.0)
    k.location = (size * 0.10, 0, 0)
    return out + [k]


# ---------------------------------------------------------------- the cabinet


def slot(row, col):
    """Centre of a matchbox in the front plane, and its small error in x. Row 0 is the top row, column 0 the south end."""
    rnd = random.Random(row * 31 + col * 7 + 5)
    return Vector((FRONT + rnd.uniform(-0.007, 0.004), -2.6 + PY * (col + 0.5), 1.15 - PZ * (row + 0.5)))


def sleeve(row, col):
    """One matchbox sleeve: open at the front, short where nobody can look, printed all the way back at the ends of the cabinet."""
    c, W, H, t = slot(row, col), PY - 0.013, PZ - 0.011, CARD
    kind = (col * 3 + row * 5) % 8
    side = -1 if col == 0 else 1 if col == COLS - 1 else 0
    R, S, IN = at(f"e{kind}"), at(f"s{kind}"), at("inside")
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    rnd = random.Random(row * 9 + col)
    skew = [rnd.uniform(-0.0025, 0.0025) for _ in range(4)]

    def ring(inset, x, r):
        return [bm.verts.new((c.x + x, c.y + y + skew[0] * z / H * 2, c.z + z + skew[1] * y / W * 2)) for y, z in rrect(W - 2 * inset, H - 2 * inset, r)]

    n = 12
    r1, r2, r3, r4, r5 = ring(0, -0.004, 0.012), ring(0.003, 0, 0.010), ring(t - 0.002, 0, 0.006), ring(t, -0.003, 0.005), ring(t, -0.36, 0.005)

    def quad(vs, uvs):
        f = bm.faces.new(vs)
        for lp, uv in zip(f.loops, uvs):
            lp[lay].uv = uv

    def strip(a, b, v0, v1, reg):
        for i in range(n):
            j = (i + 1) % n
            u0, u1 = i / n, (i + 1) / n
            quad((a[i], a[j], b[j], b[i]), [(reg[0] + (reg[2] - reg[0]) * u, reg[1] + (reg[3] - reg[1]) * v) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))])

    strip(r1, r2, 0.35, 0.5, R)
    strip(r2, r3, 0.5, 0.95, R)
    strip(r3, r4, 0.95, 1.0, R)
    strip(r4, r5, 1.0, 0.0, IN)
    f = bm.faces.new(r5)
    for lp in f.loops:
        lp[lay].uv = at("ink")[:2]
    # the outside, seen between the boxes; full length on the printed end
    pts = [v.co.copy() for v in r1]
    for i in range(n):
        j = (i + 1) % n
        ny = pts[i].y + pts[j].y - 2 * c.y
        full = side and ny * side > W * 0.97 and abs(pts[i].z + pts[j].z - 2 * c.z) < H * 1.02 and i not in (2, 8)
        d = (-3.95 - pts[i].x) if full else -0.055
        back = [bm.verts.new(pts[k] + Vector((d, 0, 0))) for k in (i, j)]
        if full:
            uv = [((p.x + 3.95) / 0.87, (p.z - c.z) / H + 0.5) for p in (pts[i], back[0].co, back[1].co, pts[j])]
            if side > 0:
                uv = [(1 - u, v) for u, v in uv]
            uvs = [(S[0] + (S[2] - S[0]) * u, S[1] + (S[3] - S[1]) * v) for u, v in uv]
        else:
            uvs = [(R[0] + (R[2] - R[0]) * i / n, R[1] + 0.3 * (R[3] - R[1]))] * 4
        quad((r1[i], back[0], back[1], r1[j]), uvs)
    return from_bm("sleeve", bm, M("print"), smooth=50)


def glue_lines():
    out = []
    q = lambda vs: out.append(swatch(mesh("glue", vs, [(0, 1, 2, 3)], M("print"), uvs=[(0, 0)] * 4), at("glue"), 0.4))
    x = FRONT - 0.05
    for c in range(1, COLS):
        y = -2.6 + PY * c
        q([(x, y - 0.02, 0.2), (x, y + 0.02, 0.2), (x, y + 0.02, 1.15), (x, y - 0.02, 1.15)])
    for r in range(ROWS + 1):
        z = 0.2 + PZ * r
        z0, z1 = max(0.2, z - 0.02), min(1.15, z + 0.02)
        q([(x, -2.58, z0), (x, 0.68, z0), (x, 0.68, z1), (x, -2.58, z1)])
        for s, y in ((-1, -2.6 + 0.03), (1, 0.7 - 0.03)):
            a, b = (-3.95, y), (FRONT - 0.03, y)
            a, b = (a, b) if s < 0 else (b, a)
            q([(a[0], y, z0), (b[0], y, z0), (b[0], y, z1), (a[0], y, z1)])
    q([(-3.95, -2.575, 0.206), (-3.95, 0.675, 0.206), (FRONT - 0.03, 0.675, 0.206), (FRONT - 0.03, -2.575, 0.206)])
    # honey-coloured glue that was squeezed out and never wiped off
    rnd = random.Random(4)
    for col, row, dz in ((1, 1, 0.02), (2, 3, -0.03), (4, 2, 0.05), (5, 1, -0.02), (3, 1, -0.06), (6, 3, 0.03)):
        b = ball("drip", 0.011, M("gloss"), seg=8, rings=5, scale=(0.8, 0.75, rnd.uniform(1.3, 2.4)), loc=(FRONT - 0.010, -2.6 + PY * col, 1.15 - PZ * row + dz))
        out.append(cell(b, AMBER, 1.0001, 20))
    return out


def bobbin(x, y, key, turn, seg=28):
    """A sewing-machine bobbin as a foot: 21 mm across and 10 mm high, like the real one."""
    parts = [lathe("flange", [(0.10, z0), (0.198, z0), (0.205, z0 + 0.008), (0.205, z0 + 0.018), (0.198, z0 + 0.024), (0.12, z0 + 0.024)], M("steel"), seg=seg, uv=(1, 1)) for z0 in (0.0, 0.176)]
    parts.append(wound(key, 0.172, 0.022, 0.178, seg=seg, reps=seg // 2, bulge=0.012))
    return place(parts, Matrix.Translation((x, y, 0)) @ Matrix.Rotation(turn, 4, "Z"))


def ruler(x_front, width, length, y_mid, top, region, slope, bottom=1.15, lean=0.0):
    """A wooden ruler lying north-south, its graduated edge to the east and bevelled. region: its pixels in reception_wood."""
    e, b = (0.045 if slope else top - bottom - 0.012), 0.008
    prof = [(0, bottom + b), (0, bottom + e), (-0.006, bottom + e + 0.008)]
    prof += [(-slope, top - 0.004), (-slope - 0.02, top)] if slope else [(-0.014, top)]
    prof += [(-width + 0.02, top), (-width + 0.005, top - 0.006), (-width, top - 0.022), (-width, bottom + b), (-width + b, bottom), (-b, bottom)]
    cx, cz = -width / 2, (top + bottom) / 2
    sect = lambda y, k: [(cx + (x - cx) * (1 - 2 * k / width), y, cz + (z - cz) * (1 - 2 * k / (top - bottom))) for x, z in prof]
    L = length / 2
    o = loft("ruler", [sect(-L, 0.012), sect(-L + 0.004, 0.004), sect(-L + 0.013, 0), sect(L - 0.013, 0), sect(L - 0.004, 0.004), sect(L, 0.012)], M("wood"), smooth=35)
    r = px(region, (2048, 800))
    planar(o, r, lambda c: ((c.y + L) / length, -c.x / width))
    planar(o, r, lambda c: ((c.y + L) / length, 0.50 + (c.z - bottom) * 1.6), lambda n: n.x > 0.75)
    planar(o, r, lambda c: ((c.y + L) / length, 0.62 + (c.z - bottom) * 1.6), lambda n: n.x < -0.75)
    o.location = (x_front, y_mid, 0)
    o.rotation_euler = (0, 0, lean)
    return o


def cabinet():
    parts = [sleeve(r, c) for r in range(ROWS) for c in range(COLS)] + glue_lines()
    feet = [(-3.29, -2.33, "threadred", 0.3), (-3.29, -0.95, "threadcream", 1.1), (-3.29, 0.43, "threadgreen", 2.0), (-3.72, -2.33, "threadgreen", 0.7, 18), (-3.72, -0.95, "threadred", 1.9, 12), (-3.72, 0.43, "threadcream", 0.2, 18)]
    for f in feet:
        parts += bobbin(*f)
    parts.append(ruler(-3.04, 0.50, 3.30, -0.95, DESK, (8, 8, 2032, 308), 0.165))
    parts.append(ruler(-3.548, 0.392, 3.28, -0.955, DESK - 0.006, (8, 324, 2032, 248), 0, lean=0.0015))
    static(join("S_cabinet", parts), hit="drawers")


# ---------------------------------------------------------------- drawer, tag and seal (prototypes at the origin)

DW, DH, DD = PY - 0.013 - 2 * CARD - 0.010, PZ - 0.011 - 2 * CARD - 0.009, 0.75
TAG_W, TAG_H, TAG_Z = 0.308, 0.116, 0.024
KNOB_Z = -0.068


def drawer():
    t, w, h = 0.012, DW, DH

    def ring(inset, z, r):
        return [(-DD / 2 + a, b, z) for a, b in rrect(DD - 2 * inset, w - 2 * inset, r)]

    b, top = -h / 2, h / 2
    tray = loft("tray", [ring(0.004, b, 0.004), ring(0, b + 0.004, 0.006), ring(0, top - 0.003, 0.006), ring(0.003, top, 0.005), ring(t - 0.002, top, 0.004), ring(t, top - 0.003, 0.003), ring(t, b + t, 0.003)], M("print"), smooth=40)
    swatch(tray, at("kraft"), 0.2)
    planar(tray, at("tray"), lambda c: (c.y / w + 0.5, c.z / h + 0.5), lambda n: n.x > 0.6)
    lay = layer(tray)
    for p in tray.data.polygons:  # paper lining inside
        c = p.center
        inside = max(abs(c.x + DD / 2) - (DD / 2 - t), abs(c.y) - (w / 2 - t)) < 0.0005 and c.z > b + t - 1e-4
        if inside:
            r = at("lining")
            for li in p.loop_indices:
                co = tray.data.vertices[tray.data.loops[li].vertex_index].co
                u = -co.x / DD if abs(p.normal.x) < 0.5 else co.y / w + 0.5
                v = (co.z - b) / h if abs(p.normal.z) < 0.5 else co.y / w + 0.5
                lay.data[li].uv = (r[0] + (r[2] - r[0]) * u, r[1] + (r[3] - r[1]) * min(1, max(0, v)))
    parts = [tray]

    def wool(u, v):  # a pulled-off tuft of cotton: big soft billows, flat underneath
        a, e = u * 2 * math.pi, (v - 0.22) * math.pi / 1.56
        p = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
        q = p + Vector((4.2, 1.7, 0.4))
        k = 0.90 + 0.30 * (0.5 - abs(mnoise.noise(q * 1.9))) + 0.16 * (0.5 - abs(mnoise.noise(q * 4.3)))
        return (-0.35 + p.x * 0.29 * k, max(-1, min(1, p.y * k)) * (w / 2 - t - 0.006), b + 0.045 + p.z * 0.105 * k)

    c = grid("wool", wool, 22, 7, M("print"))
    parts.append(planar(c, at("cotton"), lambda co: ((co.x + 0.70) / 0.70, co.y / w + 0.5 + co.z * 0.6)))
    knob = lathe("pin", [(0.011, 0.0), (0.011, 0.008), (0.021, 0.010), (0.0225, 0.014), (0.019, 0.021), (0.010, 0.0255), (0, 0.027)], M("brass"), seg=14)
    parts += place([knob], Matrix.Translation((0, 0, KNOB_Z)) @ aim((1, 0, 0), (0, 1, 0)))
    dynamic(join("P_drawer", parts), hit="drawers", lit="probe")


def tag(material=None):
    x, w, h = 0.0085, TAG_W, TAG_H
    card = mesh("card", [(x, -w / 2, TAG_Z - h / 2), (x, w / 2, TAG_Z - h / 2), (x, w / 2, TAG_Z + h / 2), (x, -w / 2, TAG_Z + h / 2)], [(0, 1, 2, 3)], material or mat("tag", "#f1e4c6", rough=0.82), uvs=[(0, 0), (1, 0), (1, 1), (0, 1)], smooth=0)
    r = 0.0052
    path = [(x + 0.001, a, TAG_Z + b) for a, b in rrect(w + 0.004, h + 0.004, 0.012, 3)]
    parts = [card, tube("wire", path, r, M("brass"), seg=6, closed=True, uv=0.5)]
    for s in (-1, 1):  # the wire ends turn into little eyes, each held by a pin
        y = s * (w / 2 + 0.019)
        eye = [(x - 0.001, y + 0.0105 * math.cos(a), TAG_Z + 0.0105 * math.sin(a)) for a in (2 * math.pi * k / 9 for k in range(9))]
        parts.append(tube("eye", eye, 0.0036, M("brass"), seg=5, closed=True, uv=0.5))
        p = lathe("pin", [(0.0085, 0.0), (0.0085, 0.003), (0.005, 0.0065), (0, 0.0075)], M("brass"), seg=10)
        parts += place([p], Matrix.Translation((0.0065, y, TAG_Z)) @ aim((1, 0, 0), (0, 1, 0)))
    return join("P_tag", parts)


def seal():
    w = DW / 2 + 0.003
    y = [-w, -w, -w + 0.003, -0.13, -0.06, 0.0, 0.06, 0.13, w - 0.003, w, w]
    x = [-0.045, -0.006, 0.0035, 0.007, 0.016, 0.026, 0.016, 0.007, 0.0035, -0.006, -0.045]
    n = len(y)
    wd = [0.030] * 4 + [0.026, 0.016, 0.026] + [0.030] * 4
    parts = [ribbon("band", list(zip(x, y, [KNOB_Z] * n)), (0, 0, 1), wd, thick=0.0022)]
    parts += place(bow(0.098, tails=(0.62, 0.70)), Matrix.Translation((0.034, 0, KNOB_Z)))
    return join("P_seal", parts)


def markers_and_previews():
    show = os.environ.get("ROOM_PREVIEW")
    rnd = random.Random(12)
    for i in range(28):
        p = slot(i // COLS, i % COLS)
        marker(f"M_drawer_{i:02d}", p)
        if not show:
            continue
        out = {4: 0.42, 16: 0.2}.get(i, 0.0)  # two open drawers
        loc = p + Vector((out, 0, 0))
        copies = [bpy.data.objects["P_drawer"], bpy.data.objects["P_tag"]] + ([bpy.data.objects["P_seal"]] if i in (0, 1, 2, 7, 11, 12, 20) else [])
        for src in copies:
            o = bpy.data.objects.new(f"_preview_{src.name}_{i}", src.data)
            o.location = loc
            if src.name == "P_tag":
                o.data = src.data.copy()
                pm = mat("_preview_tag", tex="reception_tagpreview", rough=0.8)
                k = [m.name for m in o.data.materials].index("tag")
                o.data.materials[k] = pm
                for poly in o.data.polygons:
                    if poly.material_index == k:
                        for li in poly.loop_indices:
                            u, v = o.data.uv_layers["UVMap"].data[li].uv
                            o.data.uv_layers["UVMap"].data[li].uv = ((i % 4 + u) / 4, 1 - (i // 4 + 1 - v) / 7)
            bpy.context.scene.collection.objects.link(o)


# ---------------------------------------------------------------- the guest register


def book():
    pw, ph, W, H = 0.47, 0.6267, 1536, 1280
    TL, TR, B = 0.062, 0.050, 0.030  # thickness of the pages left and right, height of the boards' top
    m = M("book")

    def height(s, u):
        T = TL if s < 0 else TR
        rise = 1 - math.exp(-u * 11)
        return T * rise * (1.12 - 0.30 * u ** 1.6) + 0.005 * math.sin(u * 5)

    def top(s):
        def f(u, v):
            wave = 0.004 * math.sin(v * 5 + s) * u + (0.020 * max(0, u - 0.72) / 0.28 * max(0, 0.25 - v) / 0.25 if s > 0 else 0)
            return (s * u * (pw - 0.018), (v - 0.5) * ph, B + 0.004 + height(s, u) + wave)
        return f

    parts = []
    for s in (-1, 1):
        r = px((0, 0, 768, 1024) if s < 0 else (768, 0, 768, 1024), (W, H), 2)
        g = grid("page", (lambda u, v, f=top(s), s=s: f(1 - u, v) if s < 0 else f(u, v)), 16, 4, m)
        parts.append(cell(g, r))
        E = px((0, 1240, 1536, 38), (W, H))
        T = TL if s < 0 else TR
        n = 16
        for end in (0, 1):  # the two ends of the block
            f = lambda u, v, end=end, s=s: Vector(top(s)(u, end)) * v + Vector((s * u * pw, (end - 0.5) * ph, B)) * (1 - v)
            g = grid("ends", f, n, 1, m, flip=(s > 0) == (end == 1), smooth=0)
            parts.append(planar(g, E, lambda c, s=s: (abs(c.x) / pw, (c.z - B) / (T * 1.1))))
        f = lambda u, v, s=s: Vector(top(s)(1, u)) * v + Vector((s * pw, (u - 0.5) * ph, B)) * (1 - v)
        g = grid("fore", f, 4, 1, m, flip=s < 0, smooth=0)
        parts.append(planar(g, E, lambda c, T=T: (c.y / ph + 0.5, (c.z - B) / T)))
        # board, leather over card, with a brass corner at each outer end
        L = px((0, 1066, 1536, 140), (W, H))
        b = box("board", (pw + 0.022, ph + 0.05, 0.022), m, loc=(s * (pw + 0.022 + 0.05) / 2, 0, B - 0.0112), bevel=0.007, seg=2)
        parts.append(cell(b, L, 0.8, 0.8))
        for e in (-1, 1):
            X, Y = s * (pw + 0.047 + 0.0025), e * (ph / 2 + 0.025 + 0.0025)
            tri = [(X, Y), (X - s * 0.085, Y), (X, Y - e * 0.085)]
            if s * e < 0:
                tri = tri[::-1]
            c = loft("corner", [[(x, y, z) for x, y in tri] for z in (B - 0.0245, B + 0.0018)], M("brass"), smooth=0)
            modify(c, "BEVEL", width=0.004, segments=1, limit_method="ANGLE")
            swatch(c, (0.1, 0.2, 0.5, 0.6), 0.5)
            parts.append(c)
    # rounded spine under the fold, and its head bands
    L = px((0, 1066, 1536, 140), (W, H))
    sp = [(0.062 * math.cos(math.pi + math.pi * k / 10), 0.020 * math.sin(math.pi + math.pi * k / 10)) for k in range(11)]
    pts = [(x, z) for x, z in sp] + [(x * 0.86, z * 0.45 + 0.010) for x, z in sp[::-1]]
    Yh = ph / 2 + 0.025
    spine = loft("spine", [[(x, y, z + B - 0.006) for x, z in pts][::-1] for y in (-Yh, Yh)], m, smooth=50)
    parts.append(cell(swatch(spine, (0, 0, 1, 1), 0.7), L))
    for e in (-1, 1):
        hb = tube("headband", [(-0.045, e * (ph / 2 + 0.003), B + 0.004), (-0.02, e * (ph / 2 + 0.005), B + 0.0), (0.02, e * (ph / 2 + 0.005), B + 0.0), (0.045, e * (ph / 2 + 0.003), B + 0.004)], 0.007, M("print"), seg=6, smooth_steps=2, uv=0.05)
        R = at("threadred")
        parts.append(cell(hb, (R[0], R[1], R[2], R[1] + (R[3] - R[1]) / 5), 1.0001))
    # a red ribbon that keeps a page further down: it comes out of the block and hangs over the edge of the desk
    rib = []
    for v, dz in ((0.10, -0.034), (0.03, -0.033), (-0.012, -0.034), (-0.030, -0.042)):
        x, y, z = top(1)(0.30, v)
        rib.append((x, y, z + dz))
    # pencil stub in the fold: six sides, sharpened, and thoroughly chewed
    pr = 0.027
    hexa = lambda y, r: [(r * math.cos(math.pi / 3 * i), y, r * math.sin(math.pi / 3 * i)) for i in range(6)]
    pen = [cell(loft("lead", [hexa(0.166, 0.0088), hexa(0.186, 0.004), hexa(0.190, 0.0008)], M("gloss"), smooth=60), LEAD),
           cell(loft("cone", [hexa(0.100, pr * 0.985), hexa(0.166, 0.0088)], M("gloss"), caps=(False, False), smooth=60), CEDAR),
           cell(loft("body", [hexa(-0.080, pr), hexa(0.100, pr)], M("gloss"), caps=(False, False), smooth=20), LACQUER),
           cell(loft("band", [hexa(-0.074, pr + 0.0006), hexa(-0.066, pr + 0.0006)], M("gloss"), caps=(False, False), smooth=20), AMBER)]
    ns, nr = 24, 13

    def bite(i, k):
        a, q = 2 * math.pi * (i % ns) / ns, k / nr
        r = pr * math.cos(math.pi / 6) / math.cos((a % (math.pi / 3)) - math.pi / 6)
        yy = -0.080 - 0.098 * q
        n1 = mnoise.noise(Vector((math.cos(a) * 1.9, yy * 62, math.sin(a) * 1.9 + 3)))
        r -= min(1, q * 5) * (0.0030 + 0.0125 * max(0, n1 + 0.12)) + 0.006 * max(0, q - 0.86) / 0.14
        return Vector((r * math.cos(a), yy + 0.006 * mnoise.noise(Vector((i % ns, 7.7, 1))) * q, r * math.sin(a))), n1

    chew = loft("chewed", [[bite(i, k)[0] for i in range(ns)] for k in range(nr, -1, -1)], M("gloss"), caps=(True, False), smooth=70)
    lay = layer(chew)
    for f in chew.data.polygons:  # the red paint survives where no tooth has been
        q = (-0.080 - f.center.y) / 0.098
        keep = q < 0.97 and mnoise.noise(Vector((f.center.x * 70, f.center.y * 46, f.center.z * 70 + 9))) > -0.55 + q * 1.35
        reg = LACQUER if keep else CEDAR
        corners = ((0.2, 0.2), (0.6, 0.2), (0.6, 0.6), (0.2, 0.6)) if len(f.loop_indices) == 4 else ((0.4, 0.4),) * len(f.loop_indices)
        for li, (u, v) in zip(f.loop_indices, corners):
            lay.data[li].uv = (reg[0] + (reg[2] - reg[0]) * u, reg[1] + (reg[3] - reg[1]) * v)
    pen.append(chew)
    pen.append(cell(loft("leadend", [hexa(-0.170, 0.0075), hexa(-0.1785, 0.0070)], M("gloss"), caps=(False, True)), LEAD))
    zf = B + 0.004 + 0.040
    place(pen, Matrix.Translation((0.004, -0.085, zf)) @ Matrix.Rotation(math.radians(3.5), 4, "Z") @ Matrix.Rotation(math.radians(20), 4, "Y"))
    parts += pen
    # half a clothes-peg under the far edge, so that the book leans towards the guest
    tilt = math.radians(12.5)
    turn = math.radians(5)
    world = Matrix.Translation((-3.075, -0.725, DESK - 0.004)) @ Matrix.Rotation(math.radians(90) + turn, 4, "Z") @ Matrix.Translation((0, 0.02, 0)) @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Translation((0, ph / 2 + 0.025, 0.004))
    place(parts, world)
    pts = [world @ Vector(p) for p in rib]
    tail = pts[-1]
    pts += [Vector((-3.045, tail.y + 0.006, DESK - 0.026)), Vector((-3.031, tail.y + 0.009, DESK - 0.046)), Vector((-3.030, tail.y + 0.011, DESK - 0.070)), Vector((-3.026, tail.y + 0.014, DESK - 0.094))]
    parts.append(ribbon("ribbon", pts, (0, 1, 0), 0.036))
    peg = [(-0.40, 0), (0.40, 0), (0.40, 0.045), (0.36, 0.112), (0.10, 0.128), (0.08, 0.100), (0.05, 0.100), (0.03, 0.128), (-0.12, 0.128), (-0.14, 0.112), (-0.17, 0.112), (-0.19, 0.126), (-0.36, 0.110), (-0.40, 0.085)]
    p = outline("peg", peg, 0.15, M("wood"), bevel=0.006, seg=1)
    r = px((1030, 580, 1010, 101), (2048, 800))
    planar(p, r, lambda c: (c.x / 0.8 + 0.5, 0.2 + c.z * 4))
    planar(p, r, lambda c: (c.x / 0.8 + 0.5, c.y / 0.15), lambda n: abs(n.z) > 0.6)
    parts += place([p], Matrix.Translation((-3.72, -0.765, DESK - 0.006)) @ Matrix.Rotation(math.radians(90) + turn, 4, "Z") @ Matrix.Translation((0, -0.075, 0)))
    static(join("S_book", parts), hit="book")


# ---------------------------------------------------------------- bell, lamp and small things


def coin(r, t=0.022, seg=48):
    """Our own coin, one crumb. The relief is in the normal map; the milled edge is real."""
    prof = [(0, 0), (r - 0.006, 0), (r, 0.005), (r, t - 0.005), (r - 0.006, t), (0, t)]
    o = lathe("coin", prof, M("coin"), seg=seg * 2, wobble=lambda a, rr, z: rr - (0.0014 if rr > r - 0.002 and int(round(a / (math.pi / seg))) % 2 else 0), smooth=30)
    lay = layer(o)
    for p in o.data.polygons:
        for li in p.loop_indices:
            co = o.data.vertices[o.data.loops[li].vertex_index].co
            lay.data[li].uv = (0.5 + co.y / r * 0.495, 0.5 - co.x / r * 0.495)
    return o


def bell_dome(R):
    """The lower half of a jingle bell, turned over: a cross of four slots with round ends."""
    from mathutils.geometry import delaunay_2d_cdt

    top_, end_, w = math.radians(22), math.radians(61), 0.125
    verts, edges = [], []

    def loop(pts):
        k = len(verts)
        verts.extend(Vector(p) for p in pts)
        edges.extend((k + i, k + (i + 1) % len(pts)) for i in range(len(pts)))

    N, E = 56, math.radians(97)
    loop([(E * math.cos(2 * math.pi * i / N), E * math.sin(2 * math.pi * i / N)) for i in range(N)])
    holes = []
    for q in range(4):
        a = q * math.pi / 2 + math.pi / 4
        d, s = Vector((math.cos(a), math.sin(a))), Vector((-math.sin(a), math.cos(a)))
        rr = w * 1.05
        o0 = math.asin(w / 2 / rr)
        pts = [d * (top_ + w / 2 - w / 2 * math.sin(t)) + s * (w / 2 * math.cos(t)) for t in [math.pi * k / 5 for k in range(6)]]
        c = d * end_
        pts += [c - d * rr * math.cos(t) - s * rr * math.sin(t) for t in [o0 + (2 * math.pi - 2 * o0) * k / 16 for k in range(17)]]
        holes.append(pts)
        loop(pts)
    for ring in range(1, 13):
        th = E * ring / 13
        n = max(6, int(N * min(1, math.sin(min(th, math.pi / 2)) * 1.1)))
        for i in range(n):
            verts.append(Vector((th * math.cos(2 * math.pi * (i + ring % 2 / 2) / n), th * math.sin(2 * math.pi * (i + ring % 2 / 2) / n))))
    verts.append(Vector((0, 0)))
    v2, _, f2, *_ = delaunay_2d_cdt(verts, edges, [], 0, 1e-5)

    def inside(p, poly):
        c = False
        for i in range(len(poly)):
            a, b = poly[i], poly[i - 1]
            if (a.y > p.y) != (b.y > p.y) and p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x:
                c = not c
        return c

    out, faces = [], []
    for v in v2:
        th, ph = v.length, math.atan2(v.y, v.x)
        rr = R * math.sin(th) if th < math.pi / 2 else R
        z = R * math.cos(th) * 1.04 if th < math.pi / 2 else -(th - math.pi / 2) * R
        out.append((rr * math.cos(ph), rr * math.sin(ph), z))
    for f in f2:
        c = sum((v2[i] for i in f), Vector((0, 0))) / len(f)
        if c.length < E and not any(inside(c, h) for h in holes):
            a, b, d = (v2[i] for i in f[:3])
            faces.append(f if (b - a).cross(d - a) > 0 else f[::-1])
    o = mesh("dome", out, faces, M("brass"), uvs=[(v.x * 0.35 + 0.4, v.y * 0.35 + 0.6) for v in v2], smooth=60)
    modify(o, "SOLIDIFY", thickness=0.007, offset=-1)
    return shade(o, 45)


def bell(x, y):
    base = coin(0.215, 0.026, 54)
    R, zc = 0.158, 0.078
    dome = bell_dome(R)
    dome.location = (0, 0, zc)
    dome.rotation_euler = (0, 0, 0.35)
    lip = lathe("lip", [(R - 0.006, zc - 0.020), (R + 0.004, zc - 0.022), (R + 0.010, zc - 0.016), (R + 0.010, zc - 0.008), (R + 0.004, zc - 0.002), (R - 0.001, zc)], M("brass"), seg=48)
    post = lathe("post", [(0.050, 0.026), (0.052, 0.034), (0.030, 0.042), (0.022, 0.060), (0.022, zc + R * 0.8)], M("brass"), seg=16)
    ztop = zc + R * 1.04
    collar = lathe("collar", [(0.026, ztop - 0.004), (0.028, ztop + 0.004), (0.020, ztop + 0.012), (0.011, ztop + 0.014)], M("brass"), seg=16)
    shaft = lathe("pin", [(0.009, ztop), (0.009, ztop + 0.075)], M("steel"), seg=10)
    head = bead(0.034, RUBY, (0, 0, ztop + 0.085), seg=20, rings=12)
    parts = [base, dome, lip, post, collar, shaft, head]
    place(parts, Matrix.Translation((x, y, DESK)) @ Matrix.Rotation(0.12, 4, "Z"))
    dynamic(join("D_bell", parts, origin=(x, y, DESK)), hit="bell")


def thimble():
    """Opening at z = 0, crown at z = 0.37. The dimples run in rows round the wall and straight across the crown."""
    seg = 40
    wall = lathe("wall", [(0.158, 0.115), (0.1435, 0.200), (0.128, 0.290)], M("knurl"), seg=seg, uv=(9, 0.092), smooth=180)
    neck = lathe("neck", [(0.128, 0.290), (0.1262, 0.2965), (0.1225, 0.3035)], M("steel"), seg=seg, smooth=180)
    crown = lathe("crown", [(0.1225, 0.3035), (0.112, 0.322), (0.092, 0.341), (0.062, 0.355), (0.030, 0.3615), (0, 0.363)], M("knurl"), seg=seg, smooth=180)
    for f in crown.data.polygons:
        for li in f.loop_indices:
            co = crown.data.vertices[crown.data.loops[li].vertex_index].co
            layer(crown).data[li].uv = (co.x / 0.104 * 1.05, co.y / 0.092 * 1.05)
    band = lathe("band", [(0.158, 0.004), (0.166, 0.0), (0.173, 0.004), (0.174, 0.012), (0.169, 0.019), (0.1635, 0.022), (0.1625, 0.036), (0.166, 0.039), (0.166, 0.045), (0.1620, 0.048), (0.1605, 0.092), (0.1640, 0.095), (0.1640, 0.101), (0.1590, 0.104), (0.158, 0.115)], M("steel"), seg=seg)
    inside = lathe("inside", [(0, 0.350), (0.07, 0.342), (0.116, 0.30), (0.146, 0.12), (0.158, 0.004)], M("brass"), seg=32)
    return [wall, neck, crown, band, inside]


def lamp(x, y):
    """A hairpin with its crinkles, through the holes of a coat button, holding a thimble in its bend."""
    f = Vector((0.80, 0.60, 0)).normalized()
    s = Vector((-f.y, f.x, 0))
    up = Vector((0, 0, 1))
    base = Vector((x, y, DESK))
    tau = math.radians(38)
    a = (up * math.cos(tau) - f * math.sin(tau)).normalized()  # from the opening to the crown
    e1 = (-f * math.cos(tau) - up * math.sin(tau)).normalized()  # towards the stem
    C = base + f * 0.255 + up * 0.475
    # button
    prof = [(0, 0), (0.175, 0), (0.200, 0.012), (0.205, 0.030), (0.195, 0.046), (0.175, 0.050), (0.150, 0.044), (0.135, 0.032), (0, 0.030)]
    b = lathe("button", prof, M("gloss"), seg=40, uv=(2, 0.4))
    cell(b, HORN, 1.0001, 1.0001)
    b.location = base + f * 0.05
    parts = [b]
    for i in (-1, 1):  # the two free holes, and thread through the others would hide the wire: small dark dimples
        h = lathe("hole", [(0.021, 0.0005), (0.017, 0.0012), (0, 0.0006)], M("gloss"), seg=12, loc=base + f * 0.10 + s * i * 0.045 + up * 0.030)
        parts.append(cell(h, BLACK))
    rr = 0.1570
    zc = 0.13  # the ring sits this far up the thimble
    ring = lambda ang: C + (e1 * math.cos(ang) + s * math.sin(ang)) * rr
    side = lambda sg: [base + s * sg * 0.045 + up * 0.012, base + s * sg * 0.045 + up * 0.09] + [base + s * sg * (0.043 + 0.0085 * (1 if k % 2 else -1)) + up * (0.125 + k * 0.026) + f * (0.0006 * k * k) for k in range(6)] + [base + s * sg * 0.034 + up * 0.305 + f * 0.045, C + e1 * (rr + 0.060) + s * sg * 0.032 - up * 0.014, C + e1 * (rr * 0.955 + 0.022) + s * sg * 0.062]
    ringpts = [ring(math.radians(d)) for d in range(36, 325, 24)]
    path = side(1) + ringpts + side(-1)[::-1]
    parts.append(tube("hairpin", path, 0.0105, M("steel"), seg=8, smooth_steps=2, uv=0.5))
    for sg in (1, -1):
        t = bead(0.0135, BLACK, base + s * sg * 0.045 + up * 0.034, seg=8, rings=5)
        parts.append(t)
    th = thimble()
    T = Matrix.Translation(C - a * zc) @ aim(a, s)
    place(th, T)
    # bulb holder: a bit of brass tube hanging from the crown
    holder = lathe("holder", [(0.012, 0.345), (0.024, 0.300), (0.026, 0.215), (0.022, 0.205), (0.0, 0.205)][::-1], M("brass"), seg=14)
    place([holder], T)
    parts += th + [holder]
    bulb = ball("bulb", 0.050, M("bulb"), seg=16, rings=10, scale=(1, 1, 1.12))
    place([bulb], T @ Matrix.Translation((0, 0, 0.158)))
    o = join("G_desk_lamp", [bulb], origin=T @ Vector((0, 0, 0.158)))
    glow(o)
    return parts


def envelopes(x, y):
    rnd = random.Random(3)
    parts, z = [], DESK
    w, h, n = 0.42, 0.28, 7
    for i in range(n):
        t = 0.0125
        o = box("envelope", (h, w, t), M("print"), bevel=0.003, seg=1)
        last = i == n - 1
        swatch(o, at("creampaper"), 0.5)
        if last or i == n - 2:
            planar(o, at("env" if last else "envback"), lambda c: (c.y / w + 0.5, -c.x / h + 0.5), lambda nn: nn.z > 0.5)
        o.location = (rnd.uniform(-0.012, 0.012), rnd.uniform(-0.014, 0.014), z + t / 2 - DESK)
        o.rotation_euler = (0, 0, rnd.uniform(-0.07, 0.07) if not last else 0.0)
        parts.append(o)
        z += t + 0.0008
    H = z - DESK
    e = 0.004
    a, b = h / 2 + 0.010, w / 2 + 0.012
    q = 0.02
    ys = -0.152  # the cross sits off the middle, so the address stays readable
    parts.append(thread([(-a, ys, 0.012), (-a, ys, H - 0.01), (-a + q, ys, H + e), (0, ys, H + e), (a - q, ys, H + e), (a, ys, H - 0.01), (a, ys, 0.012)], 0.0062))
    xs = 0.106
    parts.append(thread([(xs, -b, 0.012), (xs, -b, H - 0.01), (xs, -b + q, H + e), (xs, 0, H + e), (xs, b - q, H + e), (xs, b, H - 0.01), (xs, b, 0.012)], 0.0062))
    k = Vector((xs, ys, H + 0.010))
    for sg in (-1, 1):
        parts.append(thread([k, k + Vector((0.030, sg * 0.040, 0.012)), k + Vector((0.018, sg * 0.078, 0.010)), k + Vector((-0.014, sg * 0.070, 0.006)), k + Vector((-0.012, sg * 0.030, 0.012)), k], 0.0055, steps=2))
        parts.append(thread([k, k + Vector((0.03, sg * 0.02, 0.004)), k + Vector((0.040, sg * 0.050, -0.002)), k + Vector((0.032, sg * 0.085, -0.004))], 0.0055, steps=2))
    kn = ball("knot", 0.012, M("print"), seg=8, rings=6, loc=k)
    parts.append(cell(kn, at("threadred"), 1, 5))
    return place(parts, Matrix.Translation((x, y, DESK)) @ Matrix.Rotation(math.radians(-7), 4, "Z"))


def wax_stick(x, y, ang):
    """Sealing wax: a square bar, one end used and soft, with its wick."""
    s, L = 0.036, 0.46
    sect = lambda z, k, r=0.010, dx=0.0, dy=0.0: [(a * k + dx, b * k + dy, z) for a, b in rrect(2 * s, 2 * s, r, 2)]
    o = loft("wax", [sect(0, 0.86), sect(0.006, 1), sect(L * 0.45, 1), sect(L * 0.80, 1.0, 0.012), sect(L * 0.87, 1.05, 0.02), sect(L * 0.92, 1.03, 0.03, 0.003), sect(L * 0.965, 0.88, 0.034, 0.006, 0.003), sect(L * 0.99, 0.60, 0.034, 0.008, 0.004), sect(L, 0.25, 0.034, 0.008, 0.004)], M("gloss"), smooth=40)
    cell(o, WAX, 1.0, 1.0)
    drip = ball("drip", 0.017, M("gloss"), seg=10, rings=7, scale=(0.55, 1, 2.4), loc=(-s - 0.002, 0.008, L * 0.80))
    cell(drip, WAX, 1.0001, 9)
    wick = tube("wick", [(0.008, 0.004, L - 0.004), (0.010, 0.006, L + 0.018), (0.018, 0.012, L + 0.036)], 0.006, M("print"), seg=6, smooth_steps=2, uv=0.05)
    cell(wick, at("ink"), 1.0001)
    parts = [o, drip, wick]
    place(parts, Matrix.Translation((x, y, DESK + s)) @ Matrix.Rotation(ang, 4, "Z") @ Matrix.Rotation(math.radians(90), 4, "Y"))
    # the blob it left behind
    blob = lathe("blob", [(0.054, 0), (0.052, 0.007), (0.043, 0.012), (0.036, 0.010), (0.031, 0.0075), (0, 0.0075)], M("gloss"), seg=28, wobble=lambda a, r, z: r * (1 + 0.10 * math.sin(3 * a + 1) + 0.05 * math.sin(5 * a)) if r > 0.040 else r, uv=(1, 0.1))
    return parts + [cell(blob, WAX, 1, 1.0001)]


def cockle(R=0.225, depth=0.085):
    """A cockle shell from somebody's summer pocket, as the coin tray. The hinge points to -X."""
    ribs = 19
    A = math.radians(80)

    def f(u, v, lift=0.0):
        phi = (u * 2 - 1) * A
        L = 2 * R * math.cos(phi) ** 0.85
        s = 0.03 + 0.97 * v
        wave = math.cos((u * ribs) * 2 * math.pi)
        x, y = -R + s * L * math.cos(phi), s * L * math.sin(phi) * 1.06
        d = min(1.0, math.hypot(x, y) / R)
        z = depth * (d ** 2.4) + wave * 0.0065 * s ** 0.8
        if v > 0.99:
            x += wave * 0.007 * math.cos(phi)
            y += wave * 0.007 * math.sin(phi)
        return (x, y, z + lift)

    top_ = grid("shell", lambda u, v: f(u, v, 0.013), ribs * 4, 6, M("gloss"), flip=True)
    cell(top_, SHELL)
    under = grid("under", lambda u, v: f(u, v, 0.0 if v < 0.99 else 0.006), ribs * 2, 4, M("gloss"))
    cell(under, SHELL)
    n = ribs * 4
    rim = grid("rim", lambda u, v: Vector(f(u, 1, 0.013)) * v + Vector(f(u, 1, 0.006)) * (1 - v), n, 1, M("gloss"))
    cell(rim, (SHELL[0], SHELL[1], SHELL[2], SHELL[1] + 0.01))
    umbo = ball("umbo", 0.021, M("gloss"), seg=12, rings=7, scale=(1.3, 1.5, 0.8), loc=(-R + 0.004, 0, 0.080))
    cell(umbo, SHELL, 1.0001, 8)
    return [top_, under, rim, umbo]


def desk_things():
    parts = lamp(-3.70, -2.40)
    parts += envelopes(-3.735, -1.90)
    w = wax_stick(-3.440, -1.665, math.radians(260))
    w[-1].location = (-3.478, -2.180, DESK)
    parts += w
    sh = cockle()
    place(sh, Matrix.Translation((-3.27, -2.36, DESK + 0.006)) @ Matrix.Rotation(math.radians(18), 4, "Z"))
    c = coin(0.125, 0.017, 40)
    place([c], Matrix.Translation((-3.262, -2.352, DESK + 0.052)) @ Matrix.Rotation(math.radians(-8), 4, "Z") @ Matrix.Rotation(math.radians(9), 4, "Y"))
    parts += sh + [c]
    # a folded card beside the bell
    cw, ch, tc, lean = 0.315, 0.210, 0.004, math.radians(17)
    for s in (1, -1):
        b = box("card", (tc, cw, ch), M("print"), bevel=0.0015, seg=1)
        swatch(b, at("creampaper"), 0.5)
        if s > 0:
            planar(b, at("card"), lambda co: (co.y / cw + 0.5, co.z / ch + 0.5), lambda n: n.x > 0.5)
        place([b], Matrix.Translation((-3.545, -1.435, DESK)) @ Matrix.Rotation(math.radians(-10), 4, "Z") @ Matrix.Translation((s * math.sin(lean) * ch / 2, 0, math.cos(lean) * ch / 2 + 0.001)) @ Matrix.Rotation(-s * lean, 4, "Y"))
        parts.append(b)
    static(join("S_desk_things", parts))


# ---------------------------------------------------------------- the tree

TREE = Vector((-3.50, 0.40, DESK + 0.335))  # where the stem leaves the reel; also the pivot


STEM = 1.22
LOOK = Vector((0.93, -0.36, 0.05))  # the star faces the room


class Twig:
    def __init__(self, p, d, length, rnd, bend=0.35, up=(0, 0, 1), n=7, r=0.012):
        self.pts, self.r, self.length = [Vector(p)], r, length
        d = Vector(d).normalized()
        for i in range(n):
            d = (d + Vector(up) * bend / n + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.045).normalized()
            self.pts.append(self.pts[-1] + d * length / n)

    def at(self, t):
        k = min(len(self.pts) - 2, int(t * (len(self.pts) - 1)))
        f = t * (len(self.pts) - 1) - k
        a, b = self.pts[k], self.pts[k + 1]
        return a.lerp(b, f), (b - a).normalized()


def plan(stem, twigs):
    """Where the decoration hangs, before the needles grow around it. Everything is relative to TREE."""
    rnd = random.Random(24)
    items = []
    whorls = [[t for t in twigs if getattr(t, "whorl", -1) == k] for k in range(5)]
    cols = iter([RUBY, AMBER, RUBY, GREEN, PEARL, RUBY, BLUE, AMBER, RUBY, GREEN, RUBY, AMBER, PEARL, RUBY, BLUE, RUBY] * 2)
    up = Vector((0, 0, 1))
    for k, ring in enumerate(whorls):
        for i, t in enumerate(ring):
            q, d = t.at(0.96)
            out = Vector((q.x, q.y, 0)).normalized()
            if out.x < -0.75:
                continue  # against the wall, nobody looks there
            n = (i + k * 2) % 5
            if n in (0, 2, 3) and k < 4:
                r = (0.060, 0.055, 0.049, 0.042)[k] * rnd.uniform(0.92, 1.08)
                items.append(dict(kind="bead", c=q + out * 0.075 - up * (0.042 + r), r=r, q=q + out * 0.075 + up * 0.006, col=next(cols), out=out))
            elif n == 1 and k < 4:
                r = 0.055 - 0.004 * k
                items.append(dict(kind="button", c=q + out * 0.090 - up * (0.052 + r), r=r, q=q + out * 0.075, n=(out + up * 0.10).normalized(), out=out))
            elif k < 4:
                items.append(dict(kind="sequin", c=q + out * 0.075 + up * 0.035, r=0.046 - 0.003 * k, q=q, n=(out + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0.45))).normalized(), out=out, m="brass"))
    for i, t in enumerate(t for t in twigs if t is not stem and not hasattr(t, "whorl")):  # side shoots carry small sequins
        if i % 3 == 0:
            q, d = t.at(0.95)
            out = Vector((q.x, q.y, 0.0)).normalized()
            if out.x > -0.6:
                items.append(dict(kind="sequin", c=q + out * 0.050 + up * 0.030, r=rnd.uniform(0.028, 0.035), q=q, n=(out * 0.8 + Vector((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 0.5))).normalized(), out=out, m="brass" if i % 2 else "steel"))
    # the garland goes from shoot to shoot, up and round, and hangs through a little in between
    path = []
    for k, ring in enumerate(whorls[:4]):
        ring = sorted(ring, key=lambda t: math.atan2(t.at(1)[0].y, t.at(1)[0].x) % (2 * math.pi))
        for t in ring:
            p, d = t.at(0.98)
            path.append(p + Vector((p.x, p.y, 0)).normalized() * (0.085 - 0.012 * k) + up * 0.045)
    line = [path[0] * 0.55 - up * 0.02]
    for p, nxt in zip(path, path[1:] + [None]):
        line.append(p)
        if nxt is None:
            line += [Vector((p.x * 0.75, p.y * 0.75, p.z + 0.02)), Vector((p.x * 0.2, p.y * 0.2, p.z + 0.03))]
            break
        a0, a1 = math.atan2(p.y, p.x), math.atan2(nxt.y, nxt.x)
        a1 += 2 * math.pi if a1 < a0 - 0.3 else 0
        r0, r1 = math.hypot(p.x, p.y), math.hypot(nxt.x, nxt.y)
        steps = max(2, round((a1 - a0) / 0.42))
        for s in range(1, steps):
            f = s / steps
            a, r = a0 + (a1 - a0) * f, (r0 + (r1 - r0) * f) * (1 - 0.07 * math.sin(math.pi * f))
            line.append(Vector((r * math.cos(a), r * math.sin(a), p.z + (nxt.z - p.z) * f - 0.060 * math.sin(math.pi * f))))
    items.append(dict(kind="garland", pts=line))
    items.append(dict(kind="star", c=stem.at(0.995)[0] + up * 0.17, r=0.125, n=LOOK.normalized()))
    return items


def blocked(p, dn, ln, items):
    """Would this needle go through a bead, a button or a sequin, or hide it from the room?"""
    for it in items:
        if "c" not in it:
            continue
        v = it["c"] - p
        if v.length > ln + it["r"] + 0.2:
            continue
        if it["kind"] == "bead":
            s = max(0.0, min(ln, v.dot(dn)))
            if (p + dn * s - it["c"]).length < it["r"] + 0.008:
                return True
        n = it.get("n") or it["out"]
        front = {"bead": 0.24, "star": 0.30}.get(it["kind"], 0.20)
        back = -0.012 if it["kind"] != "bead" else 0.0
        for k in range(1, 9):
            w = p + dn * (ln * k / 8) - it["c"]
            h = w.dot(n)
            if back < h < front and (w - n * h).length < it["r"] * (1.05 if h < 0.05 else 0.80):
                return True
    return False


def tree_twigs():
    rnd = random.Random(51)
    stem = Twig((0, 0, -0.10), (0.02, 0.0, 1), STEM, rnd, bend=0.2, n=9, r=0.024)
    twigs = [stem]
    az = 0.4
    for k, (h, n, L, el) in enumerate(((0.24, 5, 0.37, 24), (0.44, 5, 0.335, 30), (0.64, 5, 0.275, 36), (0.82, 4, 0.205, 42), (0.965, 4, 0.13, 50))):
        for i in range(n):
            a = az + 2 * math.pi * i / n + rnd.uniform(-0.18, 0.18)
            p, _ = stem.at((h * STEM / 1.30 + rnd.uniform(-0.03, 0.03)) / STEM)
            e = math.radians(el + rnd.uniform(-6, 6))
            l = L * rnd.uniform(0.88, 1.10)
            t = Twig(p, (math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)), l, rnd, bend=0.42, n=5, r=0.0125 * (0.6 + L))
            t.whorl = k
            twigs.append(t)
            if L > 0.25:  # a pair of side shoots, as firs have them: flat, one left and one right
                for s in (-1, 1):
                    q, d = t.at(0.50 + 0.05 * s)
                    side = d.cross(Vector((0, 0, 1))).normalized() * s
                    twigs.append(Twig(q, d * 0.80 + side * 0.72 + Vector((0, 0, 0.05)), l * 0.42, rnd, bend=0.3, n=3, r=0.007))
        az += 0.72
    return stem, twigs


def needles(twigs, stem, items):
    rnd = random.Random(7)
    verts, faces, uvs = [], [], []
    count = 0
    for tw in twigs:
        main = tw is stem
        L0 = 0.15 if main else 0.02
        dens = 300 if main else 345
        n = int((tw.length - L0) * dens)
        for i in range(n):
            dist = L0 + (tw.length - L0) * (i + rnd.random() * 0.6) / n
            t = min(0.999, dist / tw.length)
            p, d = tw.at(t)
            left = tw.length - dist
            ref = Vector((0, 0, 1)) if abs(d.z) < 0.94 else Vector((1, 0, 0))
            sd = d.cross(ref).normalized()
            uu = sd.cross(d).normalized()
            a = i * GOLDEN + rnd.uniform(-0.25, 0.25)
            cs, sn = math.cos(a), math.sin(a)
            if not main and sn < 0:
                sn *= 0.45  # needles below the twig sweep out to the sides
            rad = (sd * cs + uu * sn).normalized()
            tipk = max(0.0, 1 - left / 0.13)
            beta = math.radians((58 if main else 52) + rnd.uniform(-9, 9)) * (1 - tipk) + math.radians(rnd.uniform(6, 30)) * tipk
            dn = (d * math.cos(beta) + rad * math.sin(beta) + Vector((0, 0, 0.10))).normalized()
            ln = rnd.uniform(0.205, 0.265) * (1.0 if main else 0.92) * (1 - 0.18 * tipk) * (0.80 + 0.20 * min(1, dist / 0.12))
            wd = rnd.uniform(0.0092, 0.0118)
            nr = d * 0.55 + Vector((0, 0, 0.8)) + rad * 0.15
            nr = (nr - dn * nr.dot(dn)).normalized()
            w = dn.cross(nr).normalized()
            q = p + rad * (tw.r * (1 - 0.6 * t) * 0.8)
            if blocked(q, dn, ln, items):
                continue
            tip = q + dn * ln + nr * rnd.uniform(-0.012, 0.016)
            env = max(0.09, 0.42 * (1 - max(0, tip.z) / 1.34))
            out = min(1.0, math.hypot(tip.x, tip.y) / env)
            shade_ = 0.08 + 0.50 * out ** 1.4 + 0.30 * tipk + rnd.uniform(-0.12, 0.12) + (0.14 if tip.z > 1.0 else 0)
            col = max(0, min(15, int(shade_ * 16)))
            u0, u1 = (col + 0.06) / 16, (col + 0.94) / 16
            # flat, tapering to a small blunt tip
            pts = [q - w * wd * 0.95, q + w * wd * 0.95, tip + w * wd * 0.26, tip - w * wd * 0.26]
            mid = nr * wd * 0.55  # one long edge a little higher: the two halves catch the light differently from needle to needle
            pts = [pts[0], pts[1] + mid, pts[2] + mid * 0.5, pts[3]]
            for under in (0, 1):
                k = len(verts)
                verts.extend(pts if not under else [v - nr * 0.0022 for v in pts])
                v0 = 0.0 if under else 0.5
                uvs.extend([(u0, v0 + 0.005), (u1, v0 + 0.005), (u1, v0 + 0.492), (u0, v0 + 0.492)])
                faces.append((k, k + 1, k + 2, k + 3) if not under else (k + 3, k + 2, k + 1, k))
            count += 1
    print("  needles:", count)
    return mesh("needles", verts, faces, M("needle"), uvs=uvs, smooth=180)


def tree():
    stem, twigs = tree_twigs()
    items = plan(stem, twigs)
    parts = [needles(twigs, stem, items)]
    for t in twigs:
        o = tube("twig", t.pts, lambda k, t=t: t.r * (1 - 0.62 * k), M("print"), seg=8 if t is stem else 5 if hasattr(t, "whorl") else 4, uv=0.35, caps=False)
        parts.append(cell(o, at("twig"), 1.0001))
        if hasattr(t, "whorl"):
            p, d = t.at(0.999)
            b = lathe("bud", [(0.0055, -0.004), (0.0088, 0.008), (0, 0.024)], M("print"), seg=5)
            place([b], Matrix.Translation(p) @ aim(d))
            parts.append(cell(b, at("twig"), 1.0001, 6))
    place(parts, Matrix.Translation(TREE))
    dynamic(join("D_tree", parts, origin=TREE), hit="tree", lit="probe")
    decor(stem, items)


def sequin(p, n, r, m):
    """A cupped sequin with its hole."""
    rr = [(1.0, 0.14), (0.13, 0.0)]
    o = lathe("sequin", [(r * a, r * b) for a, b in rr], m, seg=16, uv=(1, 0.05), smooth=180)
    back = lathe("sequin", [(r * 0.13, -0.0015), (r, r * 0.14 - 0.0015)], m, seg=16, uv=(1, 0.05), smooth=180)
    return place([o, back], Matrix.Translation(p) @ aim(n))


def button(r, col=PEARL):
    """A small two-hole shirt button that faces +Z."""
    o = lathe("button", [(0, -r * 0.10), (r * 0.80, -r * 0.10), (r, r * 0.06), (r * 0.90, r * 0.20), (r * 0.72, r * 0.18), (r * 0.62, r * 0.10), (0, r * 0.10)], M("gloss"), seg=22, uv=(1, 0.1))
    cell(o, col, 1.0001, 1.0001)
    out = [o]
    for s in (-1, 1):
        h = lathe("hole", [(r * 0.13, 0.0), (0, 0.0003)], M("gloss"), seg=8, loc=(s * r * 0.24, 0, r * 0.105))
        out.append(cell(h, BLACK))
    st = tube("stitch", [(-r * 0.24, 0, r * 0.10), (-r * 0.14, 0, r * 0.17), (r * 0.14, 0, r * 0.17), (r * 0.24, 0, r * 0.10)], r * 0.07, M("print"), seg=5, uv=0.05)
    out.append(cell(st, at("threadred"), 1.0001, 0.07))
    return out


def decor(stem, items):
    parts = []
    # the pot: a small wooden cotton reel, with cranberry thread and a paper ruff
    wood_ = px((1034, 694, 1000, 92), (2048, 800))
    R = 0.185
    for z0, prof in ((0, [(0.02, 0.0), (R - 0.008, 0.0), (R, 0.008), (R, 0.032), (R - 0.012, 0.046), (R * 0.72, 0.066)]), (0.25, [(R * 0.72, 0.004), (R - 0.012, 0.024), (R, 0.038), (R, 0.062), (R - 0.008, 0.070), (0.045, 0.070), (0.040, 0.060)])):
        o = lathe("reel", prof, M("wood"), seg=32, uv=(2, 0.30))
        parts.append(cell(o, wood_, 1.0001, 1.0001))
        o.location.z = z0
    parts.append(wound("threadred", R * 0.80, 0.060, 0.260, seg=30, reps=15, bulge=0.010))
    pleats, D = 22, at("doily")

    def ruff(u, v):
        a = u * 2 * math.pi
        k = math.cos(u * pleats * 2 * math.pi)
        r = 0.045 + v * (0.215 + 0.008 * k)
        return Vector((r * math.cos(a), r * math.sin(a), 0.339 + v * 0.030 + k * 0.017 * v ** 0.7 - 0.052 * v * v))

    for flip in (False, True):
        g = grid("ruff", (lambda u, v, dz=(-0.0025 if flip else 0): ruff(u, v) + Vector((0, 0, dz))), pleats * 4, 3, M("print"), flip=not flip, smooth=60)
        parts.append(cell(g, D, 6.0))
    e = grid("ruffedge", lambda u, v: ruff(u, 1) - Vector((0, 0, 0.0025 * (1 - v))), pleats * 4, 1, M("print"), flip=False, smooth=0)
    parts.append(cell(e, at("creampaper")))
    place(parts, Matrix.Translation((TREE.x, TREE.y, DESK)))

    hung = []
    for it in items:
        if it["kind"] == "garland":
            hung.append(thread(it["pts"], 0.0065, steps=2, seg=5))
            for i, p in enumerate(it["pts"]):
                if i % 4 == 2:
                    hung.append(bead(0.021, PEARL, p, seg=10, rings=6))
            continue
        if it["kind"] == "star":
            continue
        c, r, q, out = it["c"], it["r"], it["q"], it["out"]
        if it["kind"] == "bead":
            hung.append(bead(r, it["col"], c, seg=18, rings=10))
            hung.append(lathe("cap", [(r * 0.34, r * 0.92), (r * 0.33, r * 1.10), (r * 0.15, r * 1.17), (0, r * 1.18)], M("brass"), seg=10, loc=c))
            hook = [c + Vector((0, 0, r * 1.14)), c + out * 0.010 + Vector((0, 0, r + 0.024)), q + out * 0.014 + Vector((0, 0, -0.004)), q + Vector((0, 0, 0.012)), q - out * 0.013 + Vector((0, 0, -0.004))]
            hung.append(tube("hook", hook, 0.0030, M("brass"), seg=5, smooth_steps=2))
        elif it["kind"] == "button":
            hung += place(button(r), Matrix.Translation(c) @ aim(it["n"], (0, 0, 1)))
            top_ = c + Vector((0, 0, r * 0.24)) + it["n"] * r * 0.12
            hung.append(thread([top_, c + Vector((0, 0, r * 1.02)) + it["n"] * 0.010, q + out * 0.010 + Vector((0, 0, 0.010)), q - out * 0.012, c + Vector((0, 0, r * 0.98)) - it["n"] * 0.008], 0.0035, steps=2, seg=5))
        else:
            hung += sequin(c, it["n"], r, M(it["m"]))

    # the star: gold paper, folded, on a pin
    top_, d = stem.at(0.995)
    c = top_ + Vector((0, 0, 0.17))
    ro, ri, th = 0.140, 0.058, 0.021
    v = [(0, 0, th), (0, 0, -th)]
    for k in range(10):
        a = math.pi / 2 + k * math.pi / 5
        r = ro if k % 2 == 0 else ri
        v.append((r * math.cos(a), r * math.sin(a), 0))
    f = []
    for k in range(10):
        a, b = 2 + k, 2 + (k + 1) % 10
        f += [(0, a, b), (1, b, a)]
    star = mesh("star", v, f, M("brass"), uvs=[(0.35 + x[0] * 0.3, 0.45 + x[1] * 0.3) for x in v], smooth=0)
    place([star], Matrix.Translation(c) @ aim(LOOK, Vector((0, 0, 1)).cross(LOOK)))
    hung.append(star)
    hung.append(tube("starpin", [top_ - Vector((0, 0, 0.10)), c - Vector((0, 0, 0.03))], 0.006, M("brass"), seg=6))
    place(hung, Matrix.Translation(TREE))
    dynamic(join("S_tree_decor", parts + hung, origin=TREE), hit="tree", lit="probe")


# ---------------------------------------------------------------- notice and keys


def notice():
    y0, z0, w, h = -1.3, 2.45, 1.46, 0.96
    parts = []
    s = sheet("paper", w, h, M("notice"), nx=10, ny=6, shape=lambda u, v: (0, -0.006 - 0.010 * math.sin(u * math.pi) * (0.6 + 0.4 * math.sin(v * 7)), 0))
    s.location, s.rotation_euler = (-3.992, y0, z0), (0, 0, math.radians(90))
    parts.append(s)
    sw, th = 0.165, 0.036

    def stick(length, region, rot, x, dy, dz, seed):
        n = 8
        pts = [(length / 2 - sw / 2 + sw / 2 * math.cos(a), sw / 2 * math.sin(a)) for a in (math.radians(-90 + 180 * k / n) for k in range(n + 1))]
        pts += [(-length / 2 + sw / 2 - sw / 2 * math.cos(a), -sw / 2 * math.sin(a)) for a in (math.radians(-90 + 180 * k / n) for k in range(n + 1))]
        o = outline("stick", pts, th, M("wood"), bevel=0.007, seg=2)
        planar(o, px(region, (2048, 800), 3), lambda c: (c.x / length + 0.5, c.z / sw + 0.5))
        o.data.transform(Matrix.Translation((x, y0 + dy, z0 + dz)) @ Matrix.Rotation(math.radians(90), 4, "Z") @ Matrix.Rotation(rot + math.radians(random.Random(seed).uniform(-0.5, 0.5)), 4, "Y"))
        parts.append(o)

    ey, ez = w / 2 + 0.056, h / 2 + 0.056
    q = math.radians(90)
    # sticks: front face looks to +X; `outline` puts the front at local y = 0 and the body behind it
    stick(1.30, (8, 690, 1010, 101), q, -3.945, -ey, 0, 1)
    stick(1.30, (1030, 690, 1010, 101), -q, -3.945, ey, 0, 2)
    stick(1.79, (8, 580, 1010, 101), 0, -3.908, 0, -ez, 3)
    stick(1.79, (1030, 580, 1010, 101), 0, -3.908, 0, ez, 4)
    for a in (-1, 1):
        for b in (-1, 1):
            p = lathe("tack", [(0.034, 0), (0.035, 0.004), (0.028, 0.014), (0.014, 0.0205), (0, 0.022)], M("brass"), seg=18)
            place([p], Matrix.Translation((-3.909, y0 + a * ey, z0 + b * ez)) @ aim((1, 0, 0), (0, 1, 0)))
            parts.append(p)
    static(join("S_notice", parts), hit="notice")


def key_shape(kind, m):
    """A key in the XZ plane, front to -Y, hanging down from its bow hole at the origin."""
    circ = lambda cx, cz, r, n=16, sx=1.0: [(cx + r * sx * math.cos(2 * math.pi * i / n), cz + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    parts, t = [], 0.014
    if kind == "padlock":  # flat, cut from sheet, with a wavy blade
        r, z = 0.062, -0.040
        bow_ = [(r * math.cos(a), z + r * math.sin(a)) for a in (math.radians(-62 + 304 * k / 16) for k in range(17))]
        blade = [(-0.021, -0.125), (-0.021, -0.300), (-0.009, -0.322), (0.004, -0.312), (0.011, -0.292), (0.004, -0.276), (0.018, -0.258), (0.008, -0.240), (0.020, -0.222), (0.010, -0.202), (0.021, -0.182), (0.021, -0.125)]
        parts.append(outline("key", bow_ + blade, t, m, bevel=0.003, seg=1, holes=[circ(0, 0.0, 0.017, 10)], uv=0.6))
        g = box("groove", (0.007, 0.002, 0.17), m, loc=(-0.007, -0.0008, -0.215), bevel=0.0009, seg=1, uv=0.6)
        parts.append(g)
    elif kind == "diary":  # a tiny barrel with a heart for a bow
        hp = []
        for k in range(22):
            a = 2 * math.pi * k / 22
            hp.append((0.0033 * 16 * math.sin(a) ** 3 * 0.92, 0.0033 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)) - 0.030))
        parts.append(tube("heart", [(x, 0.006, z) for x, z in hp], 0.0095, m, seg=8, closed=True, uv=0.6))
        parts.append(tube("shaft", [(0, 0.006, -0.082), (0, 0.006, -0.250)], 0.0105, m, seg=9, uv=0.6))
        parts.append(ball("collar", 0.0165, m, loc=(0, 0.006, -0.098), seg=10, rings=7, scale=(1, 1, 0.6)))
        parts.append(box("bit", (0.038, 0.009, 0.040), m, loc=(0.026, 0.006, -0.225), bevel=0.002, seg=1, uv=0.6))
    elif kind == "suitcase":  # stamped, wide oval bow with a slot
        r, z = 0.052, -0.026
        bow_ = [(r * 1.28 * math.cos(a), z + r * math.sin(a)) for a in (math.radians(-68 + 316 * k / 18) for k in range(19))]
        blade = [(-0.015, -0.092), (-0.015, -0.178), (-0.040, -0.182), (-0.040, -0.206), (-0.028, -0.206), (-0.028, -0.222), (-0.040, -0.222), (-0.040, -0.244), (0.040, -0.244), (0.040, -0.222), (0.028, -0.222), (0.028, -0.206), (0.040, -0.206), (0.040, -0.182), (0.015, -0.178), (0.015, -0.092)]
        parts.append(outline("key", bow_ + blade, 0.011, m, bevel=0.0025, seg=1, holes=[circ(0, -0.010, 0.022, 12, 1.5)], uv=0.6))
    elif kind == "skeleton":  # an old cupboard key
        ring_ = [(0.052 * 1.12 * math.cos(a), 0.007, -0.034 + 0.052 * math.sin(a)) for a in (2 * math.pi * k / 18 for k in range(18))]
        parts.append(tube("bow", ring_, 0.0115, m, seg=8, closed=True, uv=0.6))
        parts.append(lathe("shaft", [(0, -0.385), (0.010, -0.383), (0.0125, -0.375), (0.0125, -0.130), (0.021, -0.126), (0.021, -0.114), (0.014, -0.110), (0.019, -0.102), (0.019, -0.094), (0.010, -0.086)], m, seg=12, loc=(0, 0.007, 0)))
        bit = [(0.008, -0.366), (0.066, -0.366), (0.066, -0.345), (0.050, -0.345), (0.050, -0.334), (0.066, -0.334), (0.066, -0.300), (0.040, -0.300), (0.040, -0.311), (0.026, -0.311), (0.026, -0.300), (0.008, -0.300)]
        parts.append(outline("bit", bit, 0.012, m, bevel=0.002, seg=1, uv=0.6, loc=(0, 0.001, 0)))
    else:  # cash box: a square bow, corners off
        c = 0.018
        sq = [(-0.055 + c, -0.092), (-0.055, -0.092 + c), (-0.055, 0.020 - c), (-0.055 + c, 0.020), (0.055 - c, 0.020), (0.055, 0.020 - c), (0.055, -0.092 + c), (0.055 - c, -0.092)][::-1]
        k = sq.index((0.055 - c, -0.092))
        blade = [(-0.018, -0.092), (-0.018, -0.260), (0.0, -0.278), (0.018, -0.264), (0.018, -0.244), (0.006, -0.236), (0.018, -0.226), (0.018, -0.206), (0.004, -0.196), (0.018, -0.184), (0.018, -0.092)]
        pts = [(0.055 - c, -0.092), (0.055, -0.092 + c), (0.055, 0.020 - c), (0.055 - c, 0.020), (-0.055 + c, 0.020), (-0.055, 0.020 - c), (-0.055, -0.092 + c), (-0.055 + c, -0.092)] + blade
        parts.append(outline("key", pts, t, m, bevel=0.003, seg=1, holes=[circ(0, -0.004, 0.015, 10)], uv=0.6))
    return parts


def keys():
    """A moustache comb on the wall, teeth up (one is missing, that is why it was lost), with nine hooks of bent pin."""
    y0, z0, L = 0.10, 2.735, 1.02
    parts, m = [], M("gloss")
    X = -3.998
    # spine: rounded ends, thicker at the bottom
    n = 6
    sp = [(L / 2 - 0.045 + 0.045 * math.cos(a), -0.075 + 0.045 + 0.045 * math.sin(a)) for a in (math.radians(-90 + 90 * k / n) for k in range(n + 1))] + [(L / 2, 0.055), (-L / 2, 0.055)] + [(-L / 2 + 0.045 - 0.045 * math.cos(a), -0.075 + 0.045 - 0.045 * math.sin(a)) for a in (math.radians(0 + 90 * k / n) for k in range(n + 1))]
    o = outline("spine", sp, 0.055, m, bevel=0.010, seg=2)
    planar(o, TORTOISE, lambda c: (c.x / L + 0.5, 0.30 + c.z * 3.0 + c.y))
    comb = [o]
    # teeth: coarse on the left, fine on the right, a stout guard at each end
    xs, x = [], -L / 2 + 0.050
    while x < L / 2 - 0.040:
        fine = x > 0.03
        xs.append((x, 0.0075 if fine else 0.0125))
        x += 0.0205 if fine else 0.034
    teeth = [(xx, w, 0.265) for xx, w in xs if abs(xx - 0.40) > 0.011] + [(-L / 2 + 0.018, 0.018, 0.262), (L / 2 - 0.018, 0.018, 0.262)]
    broken = min(range(len(xs)), key=lambda i: abs(xs[i][0] + 0.19))
    verts, faces = [], []
    for i, (xx, w, H) in enumerate(teeth):
        if i == broken:
            H = 0.085
        k = len(verts)
        a, b, y1, y2 = w, w * 0.42 if H > 0.1 else w * 0.9, 0.006, 0.048
        verts += [(xx - a, y1, 0.05), (xx + a, y1, 0.05), (xx + a, y2, 0.05), (xx - a, y2, 0.05)]
        zt = H - 0.005
        verts += [(xx - a * 0.92, y1, zt - 0.02), (xx + a * 0.92, y1, zt - 0.02), (xx + a * 0.92, y2, zt - 0.02), (xx - a * 0.92, y2, zt - 0.02)]
        verts += [(xx - b, y1 + 0.012, zt), (xx + b, y1 + 0.012, zt), (xx + b, y2 - 0.012, zt), (xx - b, y2 - 0.012, zt)]
        for lv in (0, 4):
            for q in (0, 1, 3):
                r_ = (q + 1) % 4
                faces.append((k + lv + q, k + lv + r_, k + lv + 4 + r_, k + lv + 4 + q))
        faces.append((k + 8, k + 9, k + 10, k + 11))
    t = mesh("teeth", verts, faces, m, uvs=[(0, 0)] * len(verts), smooth=35)
    planar(t, TORTOISE, lambda c: (c.x / L + 0.5, 0.30 + c.z * 3.0 + c.y))
    comb.append(t)
    wall = Matrix.Translation((X + 0.055, y0, z0)) @ Matrix.Rotation(math.radians(90), 4, "Z")  # local -Y looks to +X, local X runs north
    place(comb, wall)
    parts += comb
    for s in (-1, 1):
        p = lathe("nail", [(0.020, 0), (0.021, 0.004), (0.014, 0.010), (0, 0.012)], M("brass"), seg=14)
        place([p], wall @ Matrix.Translation((s * 0.462, 0.0005, -0.012)) @ aim((0, -1, 0)))
        parts.append(p)
    kinds = [("diary", "brass", 1.05), ("diary", "steel", 1.15), ("suitcase", "steel", 1.12), ("skeleton", "brass", 0.95), ("padlock", "steel", 0.95), ("padlock", "brass", 1.0), ("suitcase", "brass", 1.05), ("cash", "steel", 1.0), ("skeleton", "steel", 0.95)]
    rnd = random.Random(19)
    for i, (kind, metal, sc) in enumerate(kinds):
        xx = -0.40 + i * 0.10
        low = i % 2 == 1
        hz = -0.028
        front = 0.055 if low else 0.034
        hook = [(xx, 0.002, hz), (xx, -0.018, hz + 0.001), (xx, -front - 0.012, hz - 0.012), (xx, -front - 0.014, hz - 0.034), (xx, -front, hz - 0.046), (xx, -front + 0.014, hz - 0.040)]
        hk = tube("hook", hook, 0.0055, M("brass"), seg=6, smooth_steps=2, uv=0.5)
        place([hk], wall)
        parts.append(hk)
        hang = Vector((xx, -front, hz - 0.046 + 0.005))
        swing = math.radians(rnd.uniform(-4, 4))
        if low:  # on a loop of thread
            LL = 0.330 + rnd.uniform(-0.015, 0.015)
            a = hang + Vector((0, 0, 0.004))
            pt = [a + Vector((0, 0, 0.004)), a + Vector((-0.012, 0, -0.03)), a + Vector((-0.009, 0, -LL * 0.6)), a + Vector((-0.004, 0.004, -LL)), a + Vector((0.004, 0.012, -LL - 0.010)), a + Vector((0.006, 0.018, -LL)), a + Vector((0.010, 0.004, -LL * 0.6)), a + Vector((0.012, 0, -0.03))]
            th = thread(pt, 0.0042, "threadred" if i % 4 == 1 else "threadcream", steps=2, seg=5, closed=True)
            place([th], wall)
            parts.append(th)
            hang = hang + Vector((0, 0, -LL - 0.002))
        else:
            hang = hang + Vector((0, 0, -0.012))
        kp = key_shape(kind, M(metal))
        K = wall @ Matrix.Translation(hang) @ Matrix.Rotation(swing, 4, "Y") @ Matrix.Rotation(math.radians(rnd.uniform(-7, 7)), 4, "Z") @ Matrix.Scale(sc, 4) @ Matrix.Translation((0, -0.004, 0))
        place(kp, K)
        parts += kp
        # the paper tag, on its own thread through the bow
        tw, th_ = 0.098, 0.134
        ang = math.radians(rnd.uniform(-9, 9))
        hold = {"diary": -0.075, "skeleton": -0.082, "suitcase": -0.045, "padlock": -0.015, "cash": -0.018}[kind] * sc
        c = hang + Vector((0.004 * (1 if i % 2 else -1), {"skeleton": -0.034, "diary": -0.025}.get(kind, -0.014) - 0.003 * (i % 3), hold - 0.028))
        card = box("tag", (tw, 0.0035, th_), M("print"), bevel=0.0012, seg=1)
        swatch(card, at("creampaper"), 0.5)
        planar(card, at(f"k{i}"), lambda co: (co.x / tw + 0.5, co.z / th_ + 0.5), lambda nn: nn.y < -0.5)
        T = wall @ Matrix.Translation(c) @ Matrix.Rotation(ang, 4, "Y") @ Matrix.Rotation(math.radians(4), 4, "X")
        place([card], T @ Matrix.Translation((0, 0, -th_ / 2 + 0.017)))
        parts.append(card)
        lp = thread([(0.0, -0.004, 0.0), (0.003, -0.006, 0.014), (0.006, 0.012, 0.034), (0.0, 0.034, 0.040), (-0.004, 0.022, 0.018), (-0.002, 0.004, 0.002)], 0.0034, "threadcream", steps=2, seg=4, closed=True)
        place([lp], T)
        parts.append(lp)
    static(join("S_keys", parts), hit="keys")


def build():
    random.seed(51)
    cabinet()
    drawer()
    dynamic(tag(), hit="drawers", lit="probe")
    dynamic(seal(), hit="drawers", lit="probe")
    markers_and_previews()
    book()
    bell(-3.265, -1.76)
    desk_things()
    tree()
    notice()
    keys()
