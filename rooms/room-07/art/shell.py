"""The lantern room itself: floor, hatch, wall, glazing bars, cornice, dome, and the works in the middle."""
import math

import bmesh
import bpy
from kit import *
from materials import *

GLASS_R = 5.0  # inner face of the glass
WALL_R = 4.86
SILL_Z = 0.80
GLASS_TOP = 4.02
DIAMONDS = 12  # one full diamond every 30 degrees, centred on 0, 30, 60 ...
HATCH = (3.78, -48.0, 0.66)  # distance, angle, radius


def floor():
    """Twelve sectors of boards laid across the radius, with a brass strip between each."""
    verts, faces, uvs, tints = [], [], [], []
    half = rad(15)
    for k in range(12):
        c = rad(30 * k)
        er, et = Vector((math.cos(c), math.sin(c), 0)), Vector((-math.sin(c), math.cos(c), 0))
        d = 1.16
        while d < 5.0:
            w = 0.128 + RNG.random() * 0.03
            d1 = min(d + w, 5.02)
            reach = (d + d1) / 2 * math.tan(half)
            cuts = [-1.0]
            if reach > 0.62:
                cuts.append(RNG.uniform(-0.45, 0.45))
            cuts.append(1.0)
            for a, b in zip(cuts, cuts[1:]):
                corner = []
                for dd in (d + 0.0012, d1 - 0.0012):
                    lim = dd * math.tan(half) - 0.007
                    corner.append((max(a * reach, -lim) if a > -1 else -lim, min(b * reach, lim) if b < 1 else lim, dd))
                (l0, r0, y0), (l1, r1, y1) = corner
                g = 0.0012
                e = 0.0028
                top = [(l0 + g + e, y0 + e), (r0 - g - e, y0 + e), (r1 - g - e, y1 - e), (l1 + g + e, y1 - e)]
                low = [(l0 + g, y0), (r0 - g, y0), (r1 - g, y1), (l1 + g, y1)]
                base = len(verts)
                lift = RNG.uniform(-0.0006, 0.0006)
                for (x, y), z in [(p, lift) for p in top] + [(p, -0.0025) for p in low] + [(p, -0.016) for p in low]:
                    verts.append(er * y + et * x + Vector((0, 0, z)))
                ou, ov = RNG.random() * 9, RNG.random() * 9
                quads = [(0, 1, 2, 3)] + [(4 + i, 4 + (i + 1) % 4, (i + 1) % 4, i) for i in range(4)] + [(8 + i, 8 + (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]
                local = top + low + low
                tone = RNG.uniform(0.62, 1.08)
                warm = RNG.uniform(0.94, 1.03)
                for q in quads:
                    q = tuple(reversed(q))
                    faces.append([base + i for i in q])
                    uvs += [(local[i][0] + ou, local[i][1] + ov) for i in q]
                    tints += [(tone, tone * warm, tone * warm * 0.98)] * 4
            d = d1
    flat = [(verts[k][0], verts[k][1]) for f in faces for k in f]
    boards = raw("floor", verts, faces, uvs, OAK, smooth=False, tint=tints, lit=flat)
    fix_up(boards)
    cut_round_hole(boards, polar(HATCH[0], HATCH[1]), HATCH[2])

    strips = []
    for k in range(12):
        a = 15 + 30 * k
        s = box("strip", (3.66, 0.011, 0.012), BRASS, bevel=0.0015, seg=1)
        place(s, (3.03, 0, -0.0055))
        strips.append(place(s, rot=(0, 0, a)))
    strips.append(lathe("ring_in", rounded([(1.365, -0.01), (1.365, 0.004), (1.31, 0.004), (1.31, -0.01)], 0.002), BRASS, 96))
    trim = join("floor_brass", strips)
    cut_round_hole(trim, polar(HATCH[0], HATCH[1]), HATCH[2])
    lathe("subfloor", [(0.0, -0.02), (5.1, -0.02)], VOID, 48, coll="hidden")


def fix_up(obj):
    """Makes every board face upwards and outwards."""
    me = obj.data
    if sum(1 for p in me.polygons if p.normal.z < -0.5) > len(me.polygons) * 0.05:
        me.flip_normals()


def cut_round_hole(obj, centre, r, sides=36):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    near = lambda f: (f.calc_center_median().xy - centre.xy).length < r + 1.6
    for i in range(sides):
        a = TAU * (i + 0.5) / sides
        n = Vector((math.cos(a), math.sin(a), 0))
        geom = [f for f in bm.faces if near(f) and min(((v.co - centre).xy.length for v in f.verts)) < r * 2.2]
        geom += list({e for f in geom for e in f.edges}) + list({v for f in geom for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=centre + n * r, plane_no=n, dist=1e-5)
    inside = []
    for f in bm.faces:
        c = f.calc_center_median() - centre
        if c.xy.length < r + 0.01 and all((c.x * math.cos(TAU * (i + 0.5) / sides) + c.y * math.sin(TAU * (i + 0.5) / sides)) < r for i in range(sides)):
            inside.append(f)
    bmesh.ops.delete(bm, geom=inside, context="FACES")
    bmesh.ops.dissolve_limit(bm, angle_limit=rad(0.5), verts=bm.verts, edges=bm.edges, delimit={"UV"})
    bm.to_mesh(obj.data)
    bm.free()


def hatch():
    c = polar(HATCH[0], HATCH[1])
    r = HATCH[2]
    lathe("hatch_ring", rounded([(r - 0.012, -0.10), (r - 0.012, 0.012), (r + 0.004, 0.026), (r + 0.052, 0.026), (r + 0.062, 0.0)], 0.006), BRASS, 64, loc=c).data.flip_normals()
    lathe("well", [(r, -3.6), (r, -0.02)], PLASTER, 48, loc=c, crease=None).data.flip_normals()
    lathe("well_floor", [(0, -3.6), (r, -3.6)], OAK, 48, loc=c).data.flip_normals()
    tube("newel", [c + Vector((0, 0, -3.6)), c + Vector((0, 0, -0.12))], 0.045, IRON, 14)
    ball("newel_cap", 0.055, BRASS, c + Vector((0, 0, -0.10)), 18)
    # Treads wind down clockwise from the side that faces the middle of the room.
    first = HATCH[1] + 180 + 48
    treads = []
    for i in range(15):
        a0 = first - i * 26
        z = -0.20 - i * 0.215
        t = ring_slab("tread", 0.04, r - 0.004, z - 0.028, z, a0 - 27, a0, IRON, 0.004, 4)
        nose = ring_slab("nosing", 0.05, r - 0.006, z - 0.03, z + 0.003, a0 - 27.4, a0 - 25, BRASS, 0.003, 1)
        treads += [t, nose]
    stair = join("stair", treads)
    place(stair, c)

    rail_r = r + 0.085
    gap0, gap1 = HATCH[1] + 180 - 34, HATCH[1] + 180 + 62
    a0, a1 = gap1, gap0 + 360
    parts = []
    for z, rr in ((0.92, 0.019), (0.52, 0.011)):
        parts.append(tube("rail", [polar(rail_r, a0 + (a1 - a0) * i / 40, z) for i in range(41)], rr, BRASS, 12, up=lambda p: Vector((0, 0, 1))))
    for i in range(7):
        a = a0 + (a1 - a0) * i / 6
        p = polar(rail_r, a)
        parts.append(lathe("post", rounded([(0.034, 0), (0.034, 0.010), (0.022, 0.018), (0.0125, 0.045), (0.0125, 0.86), (0.020, 0.885), (0.020, 0.905), (0.012, 0.925)], 0.004), BRASS, 16, loc=p))
        parts.append(ball("knob", 0.021, BRASS, p + Vector((0, 0, 0.52)), 14))
        if i in (0, 6):
            parts.append(ball("knob", 0.032, BRASS, p + Vector((0, 0, 0.945)), 18))
    place(join("hatch_rail", parts), c)


def wall():
    n = 270
    verts, faces, uvs = [], [], []
    z0, z1 = 0.13, SILL_Z - 0.04
    pattern = [(0.0, 0.010), (0.05, 0.001), (0.93, 0.0), (0.985, 0.010)]
    cols = []
    for i in range(n):
        for t, out in pattern:
            cols.append((TAU * (i + t) / n, WALL_R + out))
    m = len(cols)
    for a, r in cols:
        verts += [(r * math.cos(a), r * math.sin(a), z0), (r * math.cos(a), r * math.sin(a), z1)]
    tint, lit = [], []
    for i in range(m):
        j = (i + 1) % m
        jump = i * 18 // m * 40.0
        faces.append((2 * j, 2 * i, 2 * i + 1, 2 * j + 1))
        a, b = cols[i][0], cols[i][0] + TAU / m
        uvs += [(b * WALL_R, z0), (a * WALL_R, z0), (a * WALL_R, z1), (b * WALL_R, z1)]
        lit += [(u + jump, v) for u, v in uvs[-4:]]
        board = i // len(pattern)
        t = 0.93 + 0.07 * math.sin(board * 12.9898) * math.cos(board * 78.233)
        tint += [(t, t, t)] * 4
    raw("wainscot", verts, faces, uvs, PAINT_GREEN, tint=tint, crease=20, lit=lit)

    lathe("skirting", rounded([(WALL_R - 0.034, 0.0), (WALL_R - 0.034, 0.105), (WALL_R - 0.022, 0.128), (WALL_R - 0.012, 0.134), (WALL_R + 0.02, 0.136)], 0.006), MAHOGANY, 108).data.flip_normals()
    sill = rounded([(5.0, SILL_Z), (4.62, SILL_Z), (4.605, SILL_Z - 0.014), (4.605, SILL_Z - 0.026), (4.64, SILL_Z - 0.036), (4.82, SILL_Z - 0.04), (4.835, SILL_Z - 0.075), (WALL_R + 0.02, SILL_Z - 0.082)], 0.009)
    lathe("sill", sill, MAHOGANY, 108)

    vents = []
    for k in range(12):
        a = 15 + 30 * k
        prof = rounded([(0.0, 0.013), (0.018, 0.013), (0.022, 0.006), (0.078, 0.006), (0.082, 0.014), (0.098, 0.014), (0.104, 0.0)], 0.003, 1)
        v = lathe("vent", list(reversed(prof)), BRASS, 28)
        slots = [ring_slab("slot", 0.030, 0.070, 0.0055, 0.0072, b, b + 24, VOID, 0.0004, 2) for b in range(0, 360, 45)]
        v = join("vent", [v] + slots)
        place(v, rot=(0, -90, 0))
        vents.append(place(v, (WALL_R + 0.002, 0, 0.46), apply=True))
        place(vents[-1], rot=(0, 0, a))
    join("vents", vents)


def glazing():
    """Helical bars, the way the Scottish lanterns had them: strong, and never dark all the way up a line."""
    # (side, up): up points out of the room, side lies in the glass
    section = [(-0.027, 0.020), (-0.027, 0.006), (-0.012, -0.002), (-0.0095, -0.040), (-0.005, -0.050), (0.005, -0.050), (0.0095, -0.040), (0.012, -0.002), (0.027, 0.006), (0.027, 0.020)]
    bars = []
    out = lambda p: Vector((p.x, p.y, 0)).normalized()
    for k in range(DIAMONDS):
        for turn in (1, -1):
            path = []
            for i in range(17):
                t = i / 16
                path.append(polar(GLASS_R + 0.004, 30 * k + turn * 30 * t, SILL_Z + (GLASS_TOP - SILL_Z) * t))
            bars.append(sweep("bar", path, section, BRONZE, up=out, caps=False, crease=50))
    for k in range(DIAMONDS):
        boss = lathe("boss", list(reversed(rounded([(0, 0.030), (0.020, 0.028), (0.030, 0.018), (0.046, 0.013), (0.056, 0.004), (0.058, -0.006)], 0.004))), BRONZE, 28)
        place(boss, rot=(0, -90, 0))
        place(boss, (GLASS_R - 0.046, 0, (SILL_Z + GLASS_TOP) / 2))
        bars.append(place(boss, rot=(0, 0, 15 + 30 * k)))
    join("astragals", bars)
    lathe("glass_foot", rounded([(GLASS_R + 0.05, SILL_Z + 0.0), (GLASS_R + 0.05, SILL_Z + 0.055), (GLASS_R - 0.035, SILL_Z + 0.055), (GLASS_R - 0.062, SILL_Z + 0.03), (GLASS_R - 0.062, SILL_Z)], 0.008), BRONZE, 108)


def cornice():
    z = GLASS_TOP
    lower = [(GLASS_R + 0.05, z - 0.03), (GLASS_R - 0.055, z - 0.03), (GLASS_R - 0.075, z - 0.005), (GLASS_R - 0.075, z + 0.02), (GLASS_R - 0.115, z + 0.05), (GLASS_R - 0.125, z + 0.075), (GLASS_R - 0.105, z + 0.09)]
    lathe("cornice_low", rounded(lower, 0.008), BRONZE, 108).data.flip_normals()
    frieze_r = GLASS_R - 0.105
    f = lathe("frieze", [(frieze_r, z + 0.09), (frieze_r, z + 0.33)], FRIEZE, 144, crease=None)
    f.data.flip_normals()
    uv = f.data.uv_layers["UVMap"].data
    me = f.data
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        uv[loop.index].uv = (0, (co.z - z - 0.09) / 0.24)
    for p in me.polygons:  # the lettering runs three times around, read from inside
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            a = math.atan2(co.y, co.x)
            c = math.atan2(p.center.y, p.center.x)
            while a - c > math.pi:
                a -= TAU
            while a - c < -math.pi:
                a += TAU
            uv[li].uv[0] = -a / TAU * 3
    top = z + 0.33
    upper = [(frieze_r, top), (frieze_r - 0.02, top + 0.006), (frieze_r - 0.03, top + 0.03), (frieze_r - 0.075, top + 0.055), (frieze_r - 0.10, top + 0.085), (frieze_r - 0.10, top + 0.11), (frieze_r - 0.02, top + 0.13)]
    lathe("cornice_high", rounded(upper, 0.008), BRONZE, 108).data.flip_normals()


DOME_Z = GLASS_TOP + 0.45
DOME_R = GLASS_R - 0.12
DOME_RISE = 1.75
EYE_R = 0.62


def dome_height(r):
    return DOME_Z + DOME_RISE * (1 - (r / DOME_R) ** 2.3) ** 0.62


def dome():
    n = 40
    radii = [DOME_R * math.sin(math.pi / 2 * (1 - i / n * (1 - 2 / math.pi * math.asin(EYE_R / DOME_R)))) for i in range(n + 1)]
    prof = [(r, dome_height(min(r, DOME_R))) for r in radii]
    obj = lathe("dome", prof, SKY, 108, crease=None)
    obj.data.flip_normals()
    # Star chart coordinates: straight up is the pole, distance from it follows the surface.
    length = [0.0]
    for a, b in zip(reversed(prof), list(reversed(prof))[1:]):
        length.append(length[-1] + math.hypot(a[0] - b[0], a[1] - b[1]))
    total = length[-1] + EYE_R
    along = {round(r, 5): (EYE_R + s) / total for (r, _), s in zip(reversed(prof), length)}
    me, uv = obj.data, obj.data.uv_layers["UVMap"].data
    keys = sorted(along)
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        r = math.hypot(co.x, co.y)
        k = min(keys, key=lambda q: abs(q - r))
        a = math.atan2(co.y, co.x)
        uv[loop.index].uv = (0.5 + 0.5 * along[k] * math.cos(a) * 0.995, 0.5 + 0.5 * along[k] * math.sin(a) * 0.995)

    ribs = []
    section = [(-0.022, 0.012), (-0.022, 0.0), (-0.009, -0.008), (-0.007, -0.045), (0.007, -0.045), (0.009, -0.008), (0.022, 0.0), (0.022, 0.012)]
    for k in range(12):
        a = 30 * k
        path = [polar(r, a, z) for r, z in prof[1:]]
        axis = polar(1, a + 90)
        out = lambda p, axis=axis: Vector((p.x, p.y, (p.z - DOME_Z) * 2.2 + 0.01)).normalized()
        ribs.append(sweep("rib", path, section, BRONZE, up=out, caps=False, crease=50))
    join("dome_ribs", ribs)

    top = dome_height(EYE_R)
    lathe("eye_ring", rounded([(EYE_R + 0.09, top - 0.035), (EYE_R + 0.03, top - 0.06), (EYE_R - 0.02, top - 0.055), (EYE_R - 0.05, top - 0.02), (EYE_R - 0.05, top + 0.30), (EYE_R - 0.12, top + 0.34)], 0.01), BRONZE, 72).data.flip_normals()
    fins = []
    for i in range(24):
        a = i * 15
        f = box("fin", (0.16, 0.006, 0.26), COPPER, bevel=0.002, seg=1)
        place(f, rot=(0, 0, 52))
        place(f, (EYE_R - 0.13, 0, top + 0.17))
        fins.append(place(f, rot=(0, 0, a)))
    join("vent_fins", fins)
    lathe("vent_cap", [(EYE_R - 0.05, top + 0.31), (0.30, top + 0.40), (0.0, top + 0.43)], COPPER, 48).data.flip_normals()
    lathe("vent_drop", list(reversed(rounded([(0.0, top - 0.10), (0.018, top - 0.095), (0.035, top - 0.06), (0.018, top - 0.02), (0.018, top + 0.05), (0.05, top + 0.09), (0.05, top + 0.12), (0.02, top + 0.16), (0.02, top + 0.42)], 0.008))), BRASS, 24).data.flip_normals()


# ------------------------------------------------------------------ the works

TABLE_Z = 1.14  # where the turning part of the lens begins


def works():
    lathe("plinth", rounded([(1.27, 0.0), (1.27, 0.035), (1.24, 0.05), (1.10, 0.06), (1.10, 0.085), (1.06, 0.105), (0.66, 0.11), (0.0, 0.11)], 0.008), PAINT_IRON, 96)
    lathe("plinth_trim", rounded([(1.115, 0.056), (1.125, 0.066), (1.115, 0.078), (1.09, 0.08)], 0.004), BRASS, 96)
    pillars = []
    r = 0.72
    for k in range(8):
        a = 22.5 + 45 * k
        prof = rounded([(0.062, 0.11), (0.062, 0.135), (0.046, 0.150), (0.052, 0.168), (0.034, 0.190), (0.030, 0.30), (0.033, 0.50), (0.030, 0.80), (0.034, 0.90), (0.050, 0.925), (0.044, 0.945), (0.060, 0.965), (0.060, 0.99)], 0.005, 2)
        pillars.append(lathe("pillar", prof, PAINT_IRON, 18, loc=polar(r, a)))
        for z in (0.158, 0.916):
            pillars.append(lathe("collar", rounded([(0.044, z - 0.012), (0.056, z - 0.006), (0.056, z + 0.006), (0.044, z + 0.012)], 0.003, 1), BRASS, 18, loc=polar(r, a)))
    join("pillars", pillars)
    lathe("table", rounded([(0.66, 0.985), (0.86, 0.985), (0.90, 1.00), (0.98, 1.01), (1.06, 1.035), (1.09, 1.06), (1.09, 1.085), (1.06, 1.10), (0.84, 1.105), (0.0, 1.105)], 0.010), PAINT_IRON, 96)
    lathe("table_trim", rounded([(1.088, 1.056), (1.102, 1.064), (1.102, 1.080), (1.088, 1.088)], 0.004), BRASS, 96)
    lathe("bath", rounded([(0.86, 1.10), (0.86, 1.135), (0.845, 1.15), (0.80, 1.15), (0.79, 1.135), (0.79, 1.11)], 0.005), BRASS, 96)
    lathe("under_table", [(0.0, 0.982), (0.70, 0.982)], PAINT_IRON, 48).data.flip_normals()
    clockwork()


def gear(name, r, teeth, thick, mat, spokes=5, hub=0.012, coll="moving"):
    """A clock wheel in the xz plane, its axle along y."""
    outer = []
    for i in range(teeth):
        a = TAU * i / teeth
        w = TAU / teeth
        for t, rr in ((0.0, r * 0.93), (0.22, r * 0.94), (0.34, r), (0.56, r), (0.68, r * 0.94)):
            outer.append((rr * math.cos(a + t * w), rr * math.sin(a + t * w)))
    bm = bmesh.new()

    def loop_at(points, y):
        return [bm.verts.new((x, y, z)) for x, z in points]

    rim = r * 0.80
    n = len(outer)
    inner = [(rim * math.cos(TAU * i / n), rim * math.sin(TAU * i / n)) for i in range(n)]
    of, ob = loop_at(outer, -thick / 2), loop_at(outer, thick / 2)
    nf, nb = loop_at(inner, -thick / 2), loop_at(inner, thick / 2)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((of[i], of[j], nf[j], nf[i]))
        bm.faces.new((ob[j], ob[i], nb[i], nb[j]))
        bm.faces.new((of[j], of[i], ob[i], ob[j]))
        bm.faces.new((nf[i], nf[j], nb[j], nb[i]))
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    wheel = link(bpy.data.objects.new(name, me), coll)
    parts = [finish(wheel, 0, uv=True)]
    mark_sharp(wheel.data, 35)
    for i in range(spokes):
        s = box("spoke", (rim * 0.98, thick * 0.8, r * 0.09), mat, bevel=0.001, seg=1, coll=coll)
        place(s, (rim * 0.5, 0, 0))
        parts.append(place(s, rot=(0, 360 / spokes * i, 0)))
    parts.append(place(lathe("hub", rounded([(0, -thick), (hub * 1.8, -thick), (hub * 1.8, thick), (0, thick)], 0.002), mat, 20, coll=coll), rot=(90, 0, 0)))
    return join(name, parts, coll)


#: name -> (x, y, z, turns per clock second, axis angle), read by the page to keep the train running
GEARS = {}


def clockwork():
    """A real going train: every pair of wheels has teeth of the same size, so it can actually turn."""
    plates = []
    for y in (-0.12, 0.12):
        for x in (-0.30, 0.30):
            plates.append(box("post", (0.030, 0.016, 0.80), BRASS, (x, y, 0.53), bevel=0.003))
        for z in (0.16, 0.92):
            plates.append(box("beam", (0.63, 0.016, 0.040), BRASS, (0, y, z), bevel=0.003))
        plates.append(box("beam2", (0.60, 0.012, 0.026), BRASS, (0, y, 0.55), bevel=0.003))
    for x in (-0.30, 0.30):
        for z in (0.16, 0.92):
            plates.append(tube("tie", [(x, -0.16, z), (x, 0.16, z)], 0.010, BRASS, 12))
    join("clock_frame", plates)
    module = 0.0030  # radius per tooth
    train = [  # name, teeth, x, z, depth
        ("gear_great", 64, -0.085, 0.36, 0.0),
        ("gear_second", 24, None, 28, 0.0),
        ("gear_third", 52, None, None, 0.035),
        ("gear_fourth", 18, None, 75, 0.035),
        ("gear_fifth", 44, None, None, -0.035),
        ("gear_last", 14, None, 130, -0.035),
    ]
    x = z = turns = 0.0
    prev = None
    for name, teeth, px, pz, depth in train:
        r = teeth * module
        if px is not None:
            x, z, turns = px, pz, 1 / 24
        elif pz is not None:  # meshes with the wheel before it, at this angle
            pt, pr = prev
            x += (pr + r * 0.965) * math.cos(rad(pz))
            z += (pr + r * 0.965) * math.sin(rad(pz))
            turns = -turns * pt / teeth
        g = gear(name, r, teeth, 0.012, BRASS, 6 if teeth > 40 else 0 or 4)
        place(g, (x, depth, z), apply=False)
        GEARS[name] = turns
        tube("axle", [(x, -0.125, z), (x, 0.125, z)], 0.006, STEEL, 10)
        prev = (teeth, r)
    # The drum with the rope that carries the weight down the tower.
    drum = lathe("gear_drum", rounded([(0, -0.055), (0.115, -0.055), (0.115, -0.047), (0.085, -0.045), (0.085, 0.045), (0.115, 0.047), (0.115, 0.055), (0, 0.055)], 0.003), BRASS, 40, coll="moving")
    place(drum, rot=(90, 0, 0))
    rope = []
    for i in range(9):
        rope.append(place(lathe("turn", [(0.090 + 0.0075 * math.cos(TAU * j / 8), -0.036 + 0.009 * i + 0.0045 * math.sin(TAU * j / 8)) for j in range(9)], ROPE, 32, coll="moving"), rot=(90, 0, 0)))
    drum = join("gear_drum", [drum] + rope, "moving")
    place(drum, (-0.085, 0.065, 0.36), apply=False)
    GEARS["gear_drum"] = 1 / 24
    tube("rope", [(-0.175, 0.065, 0.36), (-0.175, 0.065, 0.11)], 0.0045, ROPE, 8)
    lathe("shaft", rounded([(0.045, 0.11), (0.045, 0.12), (0.028, 0.14), (0.028, 0.94), (0.05, 0.96), (0.05, 0.99)], 0.004), STEEL, 24, loc=(0.20, 0.0, 0.0))


def build_shell():
    floor()
    hatch()
    wall()
    glazing()
    cornice()
    dome()
    works()
