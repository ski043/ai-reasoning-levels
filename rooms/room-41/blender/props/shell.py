"""The lantern room itself: a sixteen-sided glass drum under a dome.

Plan: +Y is the view. Bay k is centred on the angle k * 22.5 degrees, measured from +Y towards +X.
Bays -4..4 are glazed; bays 5..11 are the solid back wall. Unlike the props, the shell is built in place.
"""
import math
import random

import bmesh
from mathutils import Matrix, Vector

from lib import box, cyl, from_bmesh, from_data, lathe, loft, modify, place, rod, sphere, text, tint, torus, tube, uv_box

BAY = math.radians(22.5)
R = 5.2                              # to the corners
A = R * math.cos(BAY / 2)            # to the flat of a wall
SIDE = 2 * R * math.sin(BAY / 2)
SILL, HEAD, CORNICE, APEX = 0.60, 4.05, 4.50, 6.35
WINDOWS = range(-4, 5)
WALLS = range(5, 12)
LENS_Z = 3.36
GILT = (1.0, 0.66, 0.24)


def at(angle, r, z=0.0):
    return Vector((math.sin(angle) * r, math.cos(angle) * r, z))


def in_bay(obs, k, r=A, z=0.0):
    """Take parts built around the origin with their back towards +Y and stand them against bay k."""
    obs = obs if isinstance(obs, list) else [obs]
    return place(obs, at(k * BAY, r, z), -k * BAY)


def at_corner(obs, k, r=R, z=0.0):
    obs = obs if isinstance(obs, list) else [obs]
    return place(obs, at((k + 0.5) * BAY, r, z), -(k + 0.5) * BAY)


def ring(name, inner, outer, z0, z1, mat, bays=range(16), col=(1, 1, 1), bevel=0.006):
    """A sixteen-sided band; one mitred block per bay."""
    obs = []
    f = math.cos(BAY / 2)
    for k in bays:
        a, b = (k - 0.5) * BAY, (k + 0.5) * BAY
        loop = lambda z: [at(a, inner / f, z), at(b, inner / f, z), at(b, outer / f, z), at(a, outer / f, z)]
        bm = bmesh.new()
        lo, hi = [bm.verts.new(p) for p in loop(z0)], [bm.verts.new(p) for p in loop(z1)]
        bm.faces.new(lo); bm.faces.new(hi)
        for i in range(4):
            bm.faces.new((lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]))
        if bevel:
            inner_edges = [e for e in bm.edges if all(abs(Vector((v.co.x, v.co.y)).length - inner / f) < 1e-4 for v in e.verts) and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-5]
            bmesh.ops.bevel(bm, geom=inner_edges, offset=bevel, segments=2, profile=0.6, affect="EDGES")
        ob = from_bmesh(f"{name}_{k}", bm, mat, col, 40, uv=False)
        # UVs follow the bay, so the grain runs along each block instead of across the building.
        m = Matrix.Rotation(k * BAY, 4, "Z")
        ob.data.transform(m); uv_box(ob, grain=0); ob.data.transform(m.inverted())
        obs.append(ob)
    return obs


def flat(name, polygon, z0, z1, mat, col=(1, 1, 1)):
    """A thin inlay: a flat polygon with just enough thickness to catch the light."""
    n = len(polygon)
    verts = [(x, y, z0) for x, y in polygon] + [(x, y, z1) for x, y in polygon]
    faces = [list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    return from_data(name, verts, faces, mat, col, 0)


def compass():
    obs = []
    top = 0.0022
    p = lambda a, r: (math.sin(a) * r, math.cos(a) * r)

    def annulus(name, r0, r1, mat, z=top, seg=96):
        prof = [(r0, 0), (r0, z), (r1, z), (r1, 0)]
        return lathe(name, prof, seg, mat=mat, smooth_angle=30)

    obs += [annulus("rose_rim", 1.40, 1.45, "brass"), annulus("rose_ring", 1.02, 1.035, "brass"), annulus("rose_ring", 0.40, 0.412, "brass"),
            annulus("rose_field", 1.035, 1.40, "black", 0.0012)]
    for n, (count, offset, length, waist, z) in enumerate(((8, 0.5, 0.80, 0.19, 0.0016), (4, 0.5, 1.02, 0.24, 0.0024), (4, 0.0, 1.38, 0.27, 0.0034))):
        for i in range(count):
            a = (i + offset) * math.tau / count
            half = math.pi / (8 if count == 8 else 4)
            for s, mat in ((-1, "brass"), (1, "black")):
                poly = [p(a, length), p(a + s * half, waist), (0, 0)]
                obs.append(flat("rose_point", poly if s > 0 else poly[::-1], 0, z, mat))
    for i in range(64):  # degree ticks
        a = i * math.tau / 64
        long = i % 4 == 0
        if i % 8 == 0:
            continue
        w = 0.006 if long else 0.003
        r0, r1 = (1.30 if long else 1.345), 1.40
        d = Vector(p(a, 1)); t = Vector((d.y, -d.x)) * w
        obs.append(flat("rose_tick", [tuple(d * r0 + t), tuple(d * r0 - t), tuple(d * r1 - t), tuple(d * r1 + t)], 0, 0.0018, "brass"))
    for i, letter in enumerate(("NE", "SE", "SW", "NW")):
        a = (i + 0.5) * math.tau / 4
        obs.append(text("rose_letter", letter, 0.13, (*p(a, 1.215), 0.0012), (0, 0, -a), depth=0.0008))
    obs.append(sphere("rose_boss", 0.05, (0, 0, 0.0), segments=24, squash=(1, 1, 0.12)))
    return obs


def window_bay(k):
    """Glazing bars in the diagonal pattern lighthouses use, so no bar ever hides the lamp from a ship."""
    obs = []
    half = SIDE / 2 - 0.055
    lo, hi = SILL, HEAD
    mid = (lo + hi) / 2
    for z0, z1 in ((lo, mid), (mid, hi)):
        for s in (-1, 1):
            a, b = Vector((-half * s, 0, z0)), Vector((half * s, 0, z1))
            d = b - a
            bar = box("bar", (d.length, 0.050, 0.030), mat="iron", bevel=0.007, segments=2, grain=0)
            bar.matrix_world = Matrix.Translation((a + b) / 2 + Vector((0, -0.012 - 0.004 * s, 0))) @ Matrix.Rotation(-math.atan2(d.z, d.x), 4, "Y")
            obs.append(bar)
        obs.append(cyl("bar_boss", 0.040, 0.026, (0, -0.030, (z0 + z1) / 2), (math.pi / 2, 0, 0), "brass", segments=20, bevel=0.006))
    for s in (-1, 1):
        obs.append(cyl("bar_boss", 0.030, 0.022, (s * half * 0.985, -0.030, mid), (math.pi / 2, 0, 0), "brass", segments=16, bevel=0.005))
    obs.append(box("bar_head", (SIDE, 0.07, 0.055), (0, -0.01, HEAD - 0.02), mat="iron", bevel=0.01))
    obs.append(box("bar_foot", (SIDE, 0.07, 0.060), (0, -0.01, SILL + 0.02), mat="iron", bevel=0.01))
    # Panelled apron under the glass with a brass air grille.
    w = SIDE - 0.10
    obs.append(box("apron", (SIDE, 0.03, 0.57), (0, -0.075, 0.285), grain=0, bevel=0))
    for z, h in ((0.52, 0.09), (0.10, 0.20)):
        obs.append(box("apron_rail", (w, 0.028, h), (0, -0.095, z), bevel=0.006))
    for x in (-w / 2 + 0.05, 0, w / 2 - 0.05):
        obs.append(box("apron_stile", (0.09, 0.026, 0.28), (x, -0.095, 0.337), bevel=0.006, grain=2))
    for s in (-1, 1):
        obs.append(box("grille_frame", (0.50, 0.012, 0.16), (s * w / 4, -0.098, 0.337), mat="brass", bevel=0.004))
        for i in range(14):
            obs.append(box("grille_bar", (0.010, 0.008, 0.125), (s * w / 4 - 0.215 + i * 0.033, -0.106, 0.337), mat="black", bevel=0))
    return in_bay(obs, k)


def post(k):
    """Cast-iron stanchion between two panes, with a rounded inner face, brass foot and collar."""
    outline = [(-0.065, 0.02), (-0.065, -0.05), (-0.045, -0.085), (-0.026, -0.112), (0, -0.120), (0.026, -0.112), (0.045, -0.085), (0.065, -0.05), (0.065, 0.02)]
    obs = [loft("post", [[(x, y, z) for x, y in outline] for z in (0.0, 1.0, 2.0, 3.0, HEAD + 0.02)], "iron", smooth_angle=50)]
    for z, r in ((SILL + 0.055, 0.083), (HEAD - 0.16, 0.083)):
        obs.append(place([lathe("post_collar", [(r - 0.010, -0.018), (r, -0.012), (r + 0.004, 0), (r, 0.012), (r - 0.010, 0.018)], 20, arc=math.pi, mat="brass")], (0, -0.052, z), math.pi)[0])
    for z in (1.15, 1.75, 2.325, 2.95, 3.5):
        obs.append(sphere("post_rivet", 0.0085, (0, -0.119, z), mat="iron", segments=10))
    return at_corner(obs, k)


def wall_bay(k):
    obs = []
    w = SIDE - 0.09
    obs.append(box("wall_plaster", (SIDE, 0.05, HEAD - 2.50), (0, 0.0, (HEAD + 2.50) / 2), mat="plaster", bevel=0))
    obs.append(box("wall_back", (SIDE, 0.05, 2.56), (0, 0.0, 1.28), grain=2, bevel=0))
    obs.append(box("wall_skirt", (w, 0.045, 0.20), (0, -0.045, 0.10), bevel=0.010))
    obs.append(box("wall_rail", (w, 0.035, 0.12), (0, -0.040, 0.92), bevel=0.007))
    obs.append(box("wall_rail", (w, 0.035, 0.13), (0, -0.040, 2.43), bevel=0.007))
    obs.append(box("wall_cap", (SIDE, 0.095, 0.035), (0, -0.045, 2.515), bevel=0.010))
    obs.append(box("wall_bead", (SIDE - 0.02, 0.012, 0.012), (0, -0.096, 2.515), mat="brass", bevel=0.003))
    for x in (-w / 2 + 0.055, 0, w / 2 - 0.055):
        for z0, z1 in ((0.2, 0.86), (0.98, 2.365)):
            obs.append(box("wall_stile", (0.10, 0.034, z1 - z0), (x, -0.040, (z0 + z1) / 2), grain=2, bevel=0.007))
    pw = w / 2 - 0.155
    for s in (-1, 1):
        for z0, z1 in ((0.2, 0.86), (0.98, 2.365)):
            h = z1 - z0 - 0.055
            obs.append(box("wall_panel", (pw, 0.026, h), (s * (w / 4 - 0.027), -0.030, (z0 + z1) / 2), grain=2, bevel=0.020, segments=2))
    obs.append(box("picture_rail", (SIDE, 0.045, 0.045), (0, -0.040, 3.86), bevel=0.012))
    return in_bay(obs, k)


def pilaster(k):
    outline = [(-0.075, 0.03), (-0.075, -0.055), (-0.055, -0.075), (0.055, -0.075), (0.075, -0.055), (0.075, 0.03)]
    obs = [loft("pilaster", [[(x, y, z) for x, y in outline] for z in (0, HEAD)], "walnut", smooth_angle=20)]
    uv_box(obs[0], grain=2)
    for x in (-0.026, 0, 0.026):
        obs.append(box("pilaster_reed", (0.014, 0.012, 1.42), (x, -0.077, 1.67), grain=2, bevel=0.005))
    obs.append(box("pilaster_foot", (0.18, 0.12, 0.22), (0, -0.04, 0.11), grain=0, bevel=0.012))
    obs.append(box("pilaster_cap", (0.19, 0.13, 0.05), (0, -0.045, HEAD - 0.06), bevel=0.014))
    return at_corner(obs, k)


def sconce(k):
    y, z = -0.20, 2.02
    obs = [cyl("sconce_plate", 0.055, 0.018, (0, -0.070, z), (math.pi / 2, 0, 0), bevel=0.006, segments=28),
           tube("sconce_arm", [(0, -0.085, z), (0, -0.135, z - 0.035), (0, y, z - 0.028), (0, y, z + 0.02)], 0.0085, steps=8),
           lathe("sconce_cup", [(0, 0), (0.016, 0.002), (0.020, 0.018), (0.046, 0.032), (0.050, 0.044), (0.044, 0.046), (0, 0.046)], 28, (0, y, z + 0.01)),
           lathe("sconce_glow", [(0.040, 0.050), (0.058, 0.075), (0.066, 0.110), (0.058, 0.150), (0.040, 0.182), (0.036, 0.215), (0.044, 0.232), (0.040, 0.234), (0, 0.215)], 28, (0, y, z), mat="glow"),
           torus("sconce_gallery", 0.046, 0.0035, (0, y, z + 0.056), segments=28, sides=8)]
    return at_corner(obs, k)


def frieze():
    """One verse runs round the head of the windows; the lamp's own history hangs above the bed."""
    words = {-4: "THEY THAT GO", -3: "DOWN TO THE", -2: "SEA IN SHIPS", -1: "THAT DO", 0: "BUSINESS IN", 1: "GREAT WATERS",
             2: "THESE SEE", 3: "THE WORKS", 4: "AND WONDERS", 5: "IN THE DEEP", 7: "LIT 1871", 8: "SANK 1897", 9: "STILL LIT"}
    obs = []
    for k in range(-4, 12):
        if k in words:
            t = text("frieze_text", words[k], 0.200, (0, -0.252, 4.278), (math.pi / 2, 0, 0), "enamel", GILT, depth=0.004, spacing=1.14)
            obs += in_bay([t], k)
        else:
            star = [(math.sin(i * math.pi / 8) * (0.10 if i % 4 == 0 else 0.05 if i % 2 == 0 else 0.026), math.cos(i * math.pi / 8) * (0.10 if i % 4 == 0 else 0.05 if i % 2 == 0 else 0.026)) for i in range(16)]
            s = flat("frieze_star", star[::-1], 0, 0.006, "enamel", GILT)
            s.matrix_world = Matrix.Translation((0, -0.248, 4.283)) @ Matrix.Rotation(math.pi / 2, 4, "X")
            obs += in_bay([s], k)
        # A brass dot between the bays.
        obs += at_corner([sphere("frieze_dot", 0.016, (0, -0.262, 4.283), segments=12, squash=(1, 0.5, 1))], k)
    return obs


def dome():
    obs = []
    steps = 14
    prof = []
    for i in range(steps + 1):
        t = i / steps * math.pi / 2 * 0.93
        prof.append((0.0 + 5.02 * math.cos(t) ** 0.96, CORNICE + (APEX - CORNICE) * math.sin(t) / math.sin(math.pi / 2 * 0.93)))
    bm = bmesh.new()
    seg = 64
    rings = [[bm.verts.new((r * math.sin(math.tau * i / seg), r * math.cos(math.tau * i / seg), z)) for i in range(seg)] for r, z in prof]
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((a[i], b[i], b[(i + 1) % seg], a[(i + 1) % seg]))
    ob = from_bmesh("dome", bm, "dome", smooth_angle=180, uv=False)
    ob.data.flip_normals()
    layer = ob.data.uv_layers.new(name="UVMap")
    for li, loop in enumerate(ob.data.loops):
        v = ob.data.vertices[loop.vertex_index].co
        # Equal-distance polar layout: straight up is the middle of the picture.
        rho = math.atan2(math.hypot(v.x, v.y), v.z - 1.6) / (math.pi / 2)
        ang = math.atan2(v.x, v.y)
        layer.data[li].uv = (0.5 + math.sin(ang) * rho * 0.745, 0.5 + math.cos(ang) * rho * 0.745)
    obs.append(ob)
    for k in range(16):  # ribs
        a = (k + 0.5) * BAY
        sections = []
        for i, (r, z) in enumerate(prof):
            r2, z2 = prof[min(i + 1, steps)]; r1, z1 = prof[max(i - 1, 0)]
            t = Vector((r2 - r1, z2 - z1)).normalized(); n = Vector((-t.y, t.x)) * (1 if t.x < 0 else -1)  # inwards
            n = Vector((-abs(n.x), -abs(n.y)))
            taper = 1 - 0.45 * i / steps
            w, d = 0.040 * taper, 0.075 * taper
            radial, side = Vector((math.sin(a), math.cos(a), 0)), Vector((math.cos(a), -math.sin(a), 0))
            base = radial * r + Vector((0, 0, z))
            inward = radial * n.x + Vector((0, 0, n.y))
            sections.append([base - side * w, base - side * w + inward * d * 0.6, base - side * w * 0.45 + inward * d, base + side * w * 0.45 + inward * d, base + side * w + inward * d * 0.6, base + side * w])
        obs.append(loft("rib", sections, "iron", smooth_angle=50))
    r_top, z_top = prof[-1]
    eye = lathe("dome_eye", [(0, z_top + 0.03), (r_top - 0.08, z_top + 0.02), (r_top - 0.07, z_top - 0.09), (r_top - 0.03, z_top - 0.12), (r_top + 0.05, z_top - 0.10)], 48, mat="brass")
    eye.data.flip_normals()  # open shell, only ever seen from below
    obs.append(eye)
    return obs


def lens_hanger():
    """What carries the great lens: a shaft from the crown of the dome and four stays to the ring beam."""
    top = LENS_Z + 0.98
    obs = [cyl("shaft", 0.055, APEX - top - 0.02, (0, 0, top), mat="iron", segments=28),
           lathe("shaft_bearing", [(0, top - 0.03), (0.17, top - 0.03), (0.19, top), (0.19, top + 0.06), (0.15, top + 0.09), (0.10, top + 0.15), (0.07, top + 0.24), (0, top + 0.24)], 40, mat="brass"),
           torus("shaft_ring", 0.066, 0.011, (0, 0, top + 0.52), segments=28), torus("shaft_ring", 0.066, 0.011, (0, 0, top + 0.95), segments=28)]
    for k in range(4):
        a = (k + 0.5) * math.pi / 2 + BAY / 2 * 0
        o = lambda r, z: at(a, r, z)
        obs.append(tube("stay", [o(0.06, top + 0.62), o(1.2, top + 0.56), o(2.8, top + 0.36), o(4.86, 4.36)], 0.020, "iron", steps=8, sides=10))
        obs.append(cyl("stay_shoe", 0.055, 0.03, at(a, 4.85, 4.345), mat="brass", segments=20))
        obs.append(sphere("stay_ball", 0.038, o(1.2, top + 0.56), segments=16))
    return obs


def lens_frame():
    """The turning brass cage; the glass between its bars is made at run time. One object, pivot on the lamp."""
    r, h = 0.60, 0.80
    obs = []
    for s in (-1, 1):
        z = s * h
        obs.append(lathe("cage", [(r - 0.05, z - 0.030), (r + 0.030, z - 0.030), (r + 0.042, z - 0.018), (r + 0.042, z + 0.018), (r + 0.030, z + 0.030), (r - 0.05, z + 0.030), (r - 0.05, z - 0.030)], 64))
    for s in (-1, 1):
        obs.append(lathe("cage", [(r - 0.02, s * 0.395 - 0.012), (r + 0.024, s * 0.395 - 0.012), (r + 0.024, s * 0.395 + 0.012), (r - 0.02, s * 0.395 + 0.012), (r - 0.02, s * 0.395 - 0.012)], 64))
    for i in range(8):
        a = i * math.pi / 4 + math.pi / 8
        b = box("cage", (0.034 if i % 2 else 0.022, 0.040, 2 * h - 0.05), mat="brass", bevel=0.006, grain=2)
        obs += place([b], at(a, r + 0.004), -a)
        obs += place([sphere("cage", 0.020, (0, 0.045, s * h), segments=12) for s in (-1, 1)], at(a, r), -a)
    # Crown above, dish and finial below.
    obs.append(lathe("cage", [(r + 0.02, h + 0.03), (r - 0.05, h + 0.075), (0.34, h + 0.115), (0.20, h + 0.145), (0.16, h + 0.18), (0, h + 0.18)], 64))
    inside = lathe("cage", [(0, h + 0.172), (0.15, h + 0.172), (0.19, h + 0.137), (0.33, h + 0.107), (r - 0.055, h + 0.067)], 64)
    inside.data.flip_normals()  # the crown as seen through the glass
    obs.append(inside)
    obs.append(lathe("cage", [(r + 0.02, -h - 0.03), (r - 0.03, -h - 0.065), (0.42, -h - 0.10), (0.26, -h - 0.125), (0.12, -h - 0.15), (0.07, -h - 0.19), (0.05, -h - 0.23), (0.065, -h - 0.26), (0.05, -h - 0.295), (0.018, -h - 0.315), (0.010, -h - 0.35), (0, -h - 0.36)], 64))
    from lib import join
    ob = join(obs, "dyn_lens_frame")
    ob.data.transform(ob.matrix_world); ob.matrix_world = Matrix.Translation((0, 0, LENS_Z))
    # The lamp inside: a fat clear bulb with a visible filament, as separate glowing part.
    fil = []
    for i in range(6):
        a = i * math.tau / 6
        fil.append((0.030 * math.cos(a), 0.030 * math.sin(a), -0.10)); fil.append((0.030 * math.cos(a + 0.5), 0.030 * math.sin(a + 0.5), 0.10))
    lamp = tube("dyn_filament", fil, 0.0045, "glow", closed=True, steps=5, sides=6)
    lamp.matrix_world = Matrix.Translation((0, 0, LENS_Z))
    return [ob, lamp]


def window_seat():
    """A cushioned bench following bays 1 and 2."""
    obs = []
    rnd = random.Random(5)
    for k in (1, 2):
        w = SIDE * (A - 0.62) / A
        obs += in_bay([box("seat_front", (w, 0.03, 0.40), (0, -0.60, 0.20), grain=0, bevel=0.004),
                       box("seat_plinth", (w - 0.02, 0.03, 0.07), (0, -0.622, 0.035), bevel=0.006),
                       box("seat_bead", (w - 0.04, 0.010, 0.010), (0, -0.618, 0.372), mat="brass", bevel=0.002),
                       box("seat_door", (w / 2 - 0.12, 0.016, 0.24), (-w / 4, -0.618, 0.21), grain=0, bevel=0.007),
                       box("seat_door", (w / 2 - 0.12, 0.016, 0.24), (w / 4, -0.618, 0.21), grain=0, bevel=0.007),
                       sphere("seat_knob", 0.011, (-0.10, -0.636, 0.21), segments=12), sphere("seat_knob", 0.011, (0.10, -0.636, 0.21), segments=12)], k)
        for half in (-1, 1):
            # Mattress cushion shaped to the wedge of the bay, puffed and buttoned.
            nx, ny = 26, 14
            verts, faces = [], []
            depth0, depth1 = 0.115, 0.615
            for side in (1, 0):
                for j in range(ny + 1):
                    v = j / ny
                    for i in range(nx + 1):
                        u = i / nx
                        d = depth0 + (depth1 - depth0) * v
                        hw = SIDE / 2 * (A - d) / A - 0.006
                        x = half * hw * u + half * 0.004
                        edge = min(u, 1 - u, v, 1 - v)
                        puff = 1 - (1 - min(1, edge / 0.16)) ** 2.6
                        tuft = sum(math.exp(-(((u - cu) * 1.9) ** 2 + ((v - 0.5) * 1.0) ** 2) / 0.006) for cu in (0.30, 0.70))
                        z = 0.41 + (0.035 + 0.088 * puff - 0.030 * tuft + 0.003 * math.sin(u * 9 + v * 5 + k)) if side else 0.405 + 0.030 * (1 - puff)
                        verts.append((x, -d, z))
            row = nx + 1
            for side in range(2):
                off = side * row * (ny + 1)
                for j in range(ny):
                    for i in range(nx):
                        q = [off + j * row + i, off + j * row + i + 1, off + (j + 1) * row + i + 1, off + (j + 1) * row + i]
                        faces.append(q if side == 0 else q[::-1])
            off = row * (ny + 1)
            rim = [i for i in range(nx)] + [j * row + nx for j in range(ny)] + [ny * row + i for i in range(nx, 0, -1)] + [j * row for j in range(ny, 0, -1)]
            for a, b in zip(rim, rim[1:] + rim[:1]):
                faces.append([a, b, b + off, a + off])
            if half > 0:  # the mirrored half winds the other way
                faces = [f[::-1] for f in faces]
            obs += in_bay([from_data("seat_cushion", verts, faces, "velvet", smooth_angle=75)], k)
    for k, s in ((1, -1), (2, 1)):  # end panels
        end = box("seat_end", (0.024, 0.50, 0.40), (s * (SIDE / 2 * (A - 0.36) / A - 0.004), -0.355, 0.20), (0, 0, -s * BAY / 2), grain=1, bevel=0.004)
        obs += in_bay([end], k)
    # Scatter cushions against the sill.
    for k, x, tilt, mat, col, s in ((1, -0.55, 0.10, "wool", (1, 1, 1), 0.42), (1, -0.16, -0.12, "linen", (1, 1, 1), 0.36), (2, 0.62, -0.08, "velvet", (1, 0.72, 0.5), 0.40), (2, 0.24, 0.16, "wool", (0.35, 0.62, 0.72), 0.34)):
        n = 18
        verts, faces = [], []
        for side in (1, -1):
            for j in range(n + 1):
                for i in range(n + 1):
                    u, v = i / n * 2 - 1, j / n * 2 - 1
                    bulge = max(0, (1 - u ** 2) * (1 - v ** 2)) ** 0.42
                    pinch = 1 - 0.09 * (1 - u ** 2) * abs(v) ** 3 - 0.0
                    pinch2 = 1 - 0.09 * (1 - v ** 2) * abs(u) ** 3
                    verts.append((u * s / 2 * pinch2, side * -0.075 * bulge * (1 + 0.1 * rnd.random() * bulge * 0.3), v * s / 2 * pinch))
        row = n + 1
        for side in range(2):
            off = side * row * row
            for j in range(n):
                for i in range(n):
                    q = [off + j * row + i, off + j * row + i + 1, off + (j + 1) * row + i + 1, off + (j + 1) * row + i]
                    faces.append(q if side == 0 else q[::-1])
        c = from_data("scatter", verts, faces, mat, col, smooth_angle=80)
        modify(c, "WELD", merge_threshold=0.0004)
        c.matrix_world = Matrix.Translation((x, -0.235, 0.525 + s / 2 - 0.02)) @ Matrix.Rotation(-0.30, 4, "X") @ Matrix.Rotation(tilt, 4, "Y")
        obs += in_bay([c], k)
    return obs


def curtain(k, mirror):
    """Heavy velvet, drawn back and tied, where the glass meets the wall."""
    folds, rows = 9, 26
    n = folds * 10
    verts, faces = [], []
    for j in range(rows + 1):
        t = j / rows
        z = HEAD - 0.09 - t * (HEAD - 0.12)
        tie = math.exp(-((z - 1.18) / 0.30) ** 2)
        width = 0.50 * (1 - 0.58 * tie) + 0.05 * max(0, (1.0 - z)) + 0.02 * t
        shift = 0.10 * tie
        for i in range(n + 1):
            u = i / n
            ph = u * folds * math.tau
            amp = 0.042 * (1 - 0.35 * tie) * (0.82 + 0.18 * math.sin(3.1 * u * folds + 1.3))
            verts.append((mirror * (shift + (u - 0.12) * width + 0.010 * math.sin(ph * 0.5 + z * 2.2)), -0.19 + amp * math.sin(ph + 0.35 * math.sin(z * 1.4)) * (0.72 + 0.28 * t) - 0.02 * tie, z))
    for j in range(rows):
        for i in range(n):
            a = j * (n + 1) + i
            faces.append([a, a + 1, a + n + 2, a + n + 1])
    c = from_data("curtain", verts, faces, "velvet", smooth_angle=180, uv=True)
    modify(c, "SOLIDIFY", thickness=0.008, offset=0)
    obs = [c, tube("curtain_tie", [(mirror * -0.02, -0.12, 1.24), (mirror * 0.05, -0.245, 1.19), (mirror * 0.19, -0.262, 1.17), (mirror * 0.31, -0.225, 1.19), (mirror * 0.36, -0.10, 1.25)], 0.016, "rope", steps=8),
           sphere("curtain_hook", 0.022, (mirror * -0.02, -0.11, 1.25), segments=14)]
    return at_corner(obs, k)


def rug():
    w, l, t = 3.0, 2.0, 0.012
    nx, ny = 24, 16
    verts, faces = [], []
    rnd = random.Random(3)
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            lift = 0.004 * math.sin(u * 7 + v * 3) * math.sin(v * 5 + 1) + 0.002 * rnd.random()
            verts.append(((u - 0.5) * w, (v - 0.5) * l, t + max(0, lift)))
    n = len(verts)
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append([a, a + 1, a + nx + 2, a + nx + 1])
    rim = [i for i in range(nx)] + [j * (nx + 1) + nx for j in range(ny)] + [ny * (nx + 1) + i for i in range(nx, 0, -1)] + [j * (nx + 1) for j in range(ny, 0, -1)]
    verts += [(verts[i][0] * 1.001, verts[i][1] * 1.001, 0.0005) for i in rim]
    for q in range(len(rim)):
        r = (q + 1) % len(rim)
        faces.append([rim[r], rim[q], n + q, n + r])
    ob = from_data("rug", verts, faces, "rug", smooth_angle=60, uv=False)
    layer = ob.data.uv_layers.new(name="UVMap")
    for li, loop in enumerate(ob.data.loops):
        v = ob.data.vertices[loop.vertex_index].co
        layer.data[li].uv = (0.5 + v.y / l * 0.998, 0.5 - v.x / w * 0.998)
    fringe = []
    for s in (-1, 1):
        for i in range(96):
            y = (i + 0.5) / 96 * l - l / 2
            fringe.append(rod("rug_fringe", (s * w / 2, y, 0.007), (s * (w / 2 + 0.045 + 0.012 * rnd.random()), y + 0.010 * (rnd.random() - 0.5), 0.003), 0.0028, "rope", (1, 0.95, 0.85), segments=5, bevel=0))
    from lib import join
    return place([ob, join(fringe, "rug_fringe")], (0, -2.72, 0), 0)


def build():
    obs = []
    f = from_data("floor", [at((k + 0.5) * BAY, R) for k in range(16)][::-1], [list(range(16))], "floor", smooth_angle=0)
    uv_box(f, grain=1, jitter=False)
    if f.data.polygons[0].normal.z < 0:
        f.data.flip_normals()
    obs.append(f)
    obs += compass() + rug()
    obs += ring("floor_strip", A - 0.115, A - 0.09, 0, 0.004, "brass", bevel=0)
    for k in WINDOWS:
        obs += window_bay(k)
    for k in range(-5, 5):
        obs += post(k)
    obs += ring("sill", A - 0.30, A - 0.03, 0.560, 0.598, "walnut", WINDOWS, bevel=0.012)
    for k in WALLS:
        obs += wall_bay(k)
    for k in range(5, 11):
        obs += pilaster(k)
    for k in (5, 6, 9, 10):
        obs += sconce(k)
    obs += ring("beam", A - 0.24, A + 0.04, HEAD, CORNICE - 0.04, "iron", bevel=0.010)
    obs += ring("beam_bead", A - 0.262, A - 0.23, HEAD + 0.018, HEAD + 0.040, "brass", bevel=0.008)
    obs += ring("beam_bead", A - 0.275, A - 0.23, CORNICE - 0.085, CORNICE - 0.055, "brass", bevel=0.010)
    obs += ring("cornice", A - 0.34, A + 0.04, CORNICE - 0.04, CORNICE + 0.03, "iron", bevel=0.018)
    obs += frieze() + dome() + lens_hanger() + lens_frame() + window_seat()
    obs += curtain(4, 1) + curtain(-5, -1)
    # Glass panes, one object, handled by its own shader.
    verts, faces = [], []
    for k in WINDOWS:
        n = len(verts)
        for (s, z) in ((-0.5, SILL), (0.5, SILL), (0.5, HEAD), (-0.5, HEAD)):
            p = at((k + s) * BAY, R - 0.004); verts.append((p.x, p.y, z))
        faces.append([n + 3, n + 2, n + 1, n])
    g = from_data("dyn_panes", verts, faces, "glass", smooth_angle=0)
    layer = g.data.uv_layers["UVMap"]
    for li, loop in enumerate(g.data.loops):
        v = g.data.vertices[loop.vertex_index].co
        layer.data[li].uv = (math.atan2(v.x, v.y) * R, v.z)
    if g.data.polygons[4].normal.y > 0:
        g.data.flip_normals()
    obs.append(g)
    return obs
