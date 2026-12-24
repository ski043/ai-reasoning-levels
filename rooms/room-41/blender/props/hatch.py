"""The room's door: a riveted iron bulkhead door with a brass hand wheel, closed and dogged down in its frame.

Depths (towards the viewer, -Y): wall 0, frame flange 0.022, door face 0.055, coaming 0.075, rods 0.085,
dogs and hinge straps 0.10, wheel 0.165, hub nut 0.205.
"""
import math
import random

import bpy
from mathutils import Matrix, Vector

from lib import PALETTE, apply, box, cyl, from_data, join, lathe, loft, new_object, rod, shade, sphere, torus, tube, uv_box

FACE = (math.pi / 2, 0, 0)  # local +Z looks at the viewer, local +Y points up
OPENING = 0.475             # half width of the opening and radius of its round top
SPRING = 1.95 - OPENING     # height where the round top begins
SILL = 0.14
DOOR_Y, COAMING_Y, ROD_Y = -0.055, -0.075, -0.086
WHEEL_Z, PORT_Z = 0.98, 1.60

RUST = (1.0, 0.36, 0.17)         # on "iron": where the paint has gone
WORN = (1.0, 0.74, 0.62)         # on "iron": paint stained by it


def plate(name, outlines, thick, loc=(0, 0, 0), mat="iron", col=(1, 1, 1), bevel=0.002, segments=1, flat=False, grain=None):
    """A sheet cut to 2D outlines (the first is the edge, the others are holes), with softened front edges and no back.
    It stands upright facing -Y with its back at loc.y; with flat=True it lies facing +Z with its underside at loc.z."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.fill_mode = "2D", "FRONT"
    cu.extrude, cu.bevel_depth, cu.offset, cu.bevel_resolution = thick / 2 - bevel, bevel, -bevel, segments - 1
    for pts in outlines:
        s = cu.splines.new("POLY")
        s.points.add(len(pts) - 1)
        for p, (x, y) in zip(s.points, pts):
            p.co = (x, y, 0, 1)
        s.use_cyclic_u = True
    tmp = bpy.data.objects.new(name + "_c", cu)
    bpy.context.collection.objects.link(tmp)
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    me.transform(Matrix.Translation((0, 0, thick / 2)))
    for v in me.vertices:  # the curve stops short of its missing back bevel: bring the edge down to the surface
        if v.co.z < bevel + 1e-5:
            v.co.z = 0
    if not flat:
        me.transform(Matrix.Rotation(math.pi / 2, 4, "X"))
    ob = new_object(name, me, mat, col)
    weld(ob)
    shade(ob, 35)
    uv_box(ob, grain=grain)
    ob.location = loc
    bpy.context.view_layer.update()
    return ob


def weld(ob, dist=1e-5):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(ob.data); bm.free()


def facing(ob, outwards=True):
    """Turn all faces of an open shell away from (or towards) its middle, where the automatic normals guess wrong."""
    me = ob.data
    middle = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
    if (sum(p.area * p.normal.dot(p.center - middle) for p in me.polygons) > 0) != outwards:
        me.flip_normals()
    return ob


def circle(r, n=32, x=0, y=0):
    return [(x + r * math.cos(math.tau * i / n), y + r * math.sin(math.tau * i / n)) for i in range(n)]


def arch(r, bottom, spring=SPRING, n=28):
    """Outline of a round-topped doorway of half width r."""
    return [(-r, bottom), (r, bottom)] + [(r * math.cos(math.pi * i / n), spring + r * math.sin(math.pi * i / n)) for i in range(n + 1)]


def along_arch(r, bottom, step, spring=SPRING):
    """Evenly spaced points up one side, over the top and down the other."""
    side, over = spring - bottom, math.pi * r
    n = round((2 * side + over) / step)
    pts = []
    for i in range(n + 1):
        s = (2 * side + over) * i / n
        if s < side:
            pts.append((r, bottom + s))
        elif s < side + over:
            a = (s - side) / r
            pts.append((r * math.cos(a), spring + r * math.sin(a)))
        else:
            pts.append((-r, spring - (s - side - over)))
    return pts


def continue_uv(ob, on):
    """Let the grain of the casting run on from the front of `on`, so that a patch on it shows no outline."""
    me, front = on.data, next(p for p in on.data.polygons if p.normal.y < -0.99)
    size = [max(v.co[i] for v in me.vertices) - min(v.co[i] for v in me.vertices) for i in (0, 2)]
    u, v = (0, 2) if size[0] >= size[1] else (2, 0)
    tile, li = PALETTE[me.materials[0].name]["tile"], front.loop_indices[0]
    co, at = me.vertices[me.loops[li].vertex_index].co, me.uv_layers["UVMap"].data[li].uv
    uvs = ob.data.uv_layers["UVMap"].data
    for i, loop in enumerate(ob.data.loops):
        c = ob.data.vertices[loop.vertex_index].co
        uvs[i].uv = ((c[u] - co[u]) / tile + at[0], (c[v] - co[v]) / tile + at[1])


def weeps(name, on, points, y, r=0.018, base=(1, 1, 1), low=0.004):
    """Rust that has crept out from under a fitting and run down the paint: patches at (x, z) that are brown in the
    middle and fade to `base`, the tint of the surface `on` which they lie. `low` is the lower edge of that surface."""
    verts, faces, rusty, n = [], [], [], 12
    for x, z in points:
        rnd = random.Random(round(x * 977 + z * 3301))
        rr, run, b = r * rnd.uniform(0.8, 1.2), rnd.uniform(2.2, 5.0), len(verts)
        for size, k in ((0.45, 0.75), (1.0, 0.0)):
            for i in range(n):
                c, s = math.cos(math.tau * i / n), math.sin(math.tau * i / n)
                wide = 1 if s > 0 else 1 - 0.55 * s * s
                verts.append((x + c * rr * wide * size * rnd.uniform(0.85, 1.12), y - 0.0004, max(low, z + s * rr * size * (1 if s > 0 else run))))
                rusty.append(k)
        verts.append((x, y - 0.0004, max(low, z - rr * 0.3))); rusty.append(1.0)
        for i in range(n):
            j = (i + 1) % n
            faces += [(b + i, b + j, b + 2 * n), (b + n + i, b + n + j, b + j, b + i)]
    ob = from_data(name, verts, faces, "iron", smooth_angle=0)
    tones = [[b + (t - b) * k for b, t in zip(base, RUST)] for k in rusty]
    colours = ob.data.color_attributes["Col"].data
    for i, loop in enumerate(ob.data.loops):
        colours[i].color = (*tones[loop.vertex_index], 1)
    continue_uv(ob, on)
    return ob


def rivets(name, points, y, r=0.0085, h=0.006, mat="iron", col=(1, 1, 1), n=8, rings=3):
    """Domed rivet heads at (x, z) points on a surface at depth y, as one mesh."""
    prof = ((1.0, 0.0), (0.88, 0.5), (0.52, 0.88)) if rings == 3 else ((1.0, 0.0), (0.72, 0.72))
    verts, faces = [], []
    for x, z in points:
        b = len(verts)
        for k, t in prof:
            verts += [(x + r * k * math.cos(math.tau * i / n), y - h * t, z + r * k * math.sin(math.tau * i / n)) for i in range(n)]
        verts.append((x, y - h, z))
        for ring in range(len(prof) - 1):
            faces += [(b + ring * n + i, b + ring * n + (i + 1) % n, b + (ring + 1) * n + (i + 1) % n, b + (ring + 1) * n + i) for i in range(n)]
        top = b + (len(prof) - 1) * n
        faces += [(top + i, top + (i + 1) % n, b + len(prof) * n) for i in range(n)]
    return from_data(name, verts, faces, mat, col, 180)


def hand_wheel():
    """Built flat around its own Z axis, then turned to face the room."""
    R = 0.190
    parts = [
        torus("w_rim", R, 0.0145, segments=56, sides=10),
        lathe("w_hub", [(0, -0.030), (0.034, -0.030), (0.038, -0.026), (0.038, 0.010), (0.034, 0.016), (0.024, 0.018), (0.024, 0.018), (0.022, 0.024), (0, 0.024)], 28),
        lathe("w_nut", [(0, 0.024), (0.0185, 0.024), (0.0185, 0.024), (0.0185, 0.034), (0.0185, 0.034), (0.015, 0.0375), (0.009, 0.0375), (0.0085, 0.041), (0, 0.042)], 6, smooth_angle=20),
    ]
    for k in range(5):
        a = math.tau * k / 5 + math.pi / 2
        c, s = math.cos(a), math.sin(a)
        spoke = [(c * r, s * r, z) for r, z in ((0.030, -0.006), (0.075, -0.009), (0.125, -0.006), (0.180, 0.0))]
        parts.append(tube("w_spoke", spoke, 0.0105, sides=10, steps=3, taper=lambda t: 1.22 - 0.75 * t + 0.42 * t * t))
        # Little cast swelling where the spoke runs into the rim.
        parts.append(sphere("w_swell", 0.0135, (c * (R - 0.010), s * (R - 0.010), 0), segments=10))
    for p in parts:
        apply(p, location=True)
    wheel = join(parts, "dyn_wheel")
    uv_box(wheel)
    wheel.location, wheel.rotation_euler = (0, -0.163, WHEEL_Z), FACE
    bpy.context.view_layer.update()
    return wheel


def dog(side, z):
    """One clamp: a pivot on the door, an arm over the coaming, and the wedge on the frame that it bites on."""
    s = side
    px = s * (OPENING - 0.062)
    out = []
    out.append(cyl("hatch_dog_boss", 0.030, 0.022, (px, DOOR_Y + 0.001, z), FACE, "iron", segments=14, bevel=0.003))
    # Arm: seen from the front a tapering tongue, slightly cranked.
    x0, x1 = -0.030, 0.150
    top = [(x0, 0.007), (x0 + 0.006, 0.018), (-0.012, 0.0245), (0.006, 0.0260), (0.018, 0.0245), (0.045, 0.019), (x1 - 0.010, 0.0155), (x1 - 0.003, 0.0125), (x1, 0.007)]
    outline = [(px + s * x, z + h) for x, h in top] + [(px + s * x, z - h) for x, h in reversed(top)]
    if s < 0:
        outline.reverse()
    out.append(plate("hatch_dog_arm", [outline], 0.022, (0, -0.078, 0), "bronze", (1, 0.95, 0.88), bevel=0.0035, segments=2))
    out.append(lathe("hatch_dog_pin", [(0.017, 0), (0.017, 0.005), (0.013, 0.009), (0.013, 0.009), (0.011, 0.016), (0, 0.018)], 14, (px, -0.0995, z), FACE, "brass"))
    # Wedge on the flange with a bright wearing face.
    wx = s * 0.545
    lo, hi = z - 0.033, z + 0.033
    ring = lambda zz, y: [(wx - 0.022, -0.020, zz), (wx + 0.022, -0.020, zz), (wx + 0.022, y, zz), (wx - 0.022, y, zz)]
    out.append(loft("hatch_wedge", [ring(lo, -0.060), ring(lo + 0.010, -0.0725), ring(hi - 0.010, -0.0765), ring(hi, -0.066)], "iron", smooth_angle=20))
    return out


def build():
    obs = []
    add = lambda o: (obs.append(o), o)[1]
    O = OPENING

    # --- frame: wall flange, raised coaming, sill
    flange = add(plate("hatch_flange", [arch(O + 0.125, 0.0, n=36), arch(O - 0.030, SILL + 0.045, n=36)], 0.022, bevel=0.004, segments=2))
    add(plate("hatch_flange_lip", [arch(O + 0.046, 0.0, n=36), arch(O + 0.002, 0.02, n=36)], 0.012, (0, -0.022, 0), bevel=0.004, segments=2))
    add(plate("hatch_coaming", [arch(O + 0.030, SILL - 0.02, n=36), arch(O + 0.008, SILL, n=36)], 0.053, (0, -0.022, 0), bevel=0.004, segments=2))
    out, inn = arch(O + 0.126, 0.0, n=36), arch(O + 0.108, 0.0, n=36)
    add(plate("hatch_flange_rim", [out[1:] + out[:1] + inn[:1] + inn[:0:-1]], 0.034, (0, 0, 0), bevel=0.004, segments=2))
    edge = along_arch(O + 0.077, 0.085, 0.098)
    add(rivets("hatch_rivets_frame", edge, -0.022, 0.0125, 0.009))
    add(weeps("hatch_rust_frame", flange, [p for p in edge if p[1] < 0.52][::2] + [(-O - 0.077, 1.16), (O + 0.077, 0.95), (-O - 0.080, 0.62)], -0.022, 0.028))

    prof = [(0.0, 0.0), (-0.125, 0.0), (-0.125, 0.088), (-0.121, 0.097), (-0.098, SILL - 0.004), (-0.090, SILL), (0.0, SILL)]
    curb = add(loft("hatch_sill", [[(x, y, z) for y, z in prof] for x in (-O - 0.028, O + 0.028)], "iron", WORN, smooth_angle=40))
    add(box("hatch_sill_tread", (0.80, 0.040, 0.005), (0, -0.0705, SILL + 0.0015), mat="brass", col=(0.80, 0.74, 0.66), bevel=0.002, segments=1))
    for i in range(3):
        add(box("hatch_sill_rib", (0.76, 0.004, 0.003), (0, -0.059 - 0.0115 * i, SILL + 0.0050), mat="brass", bevel=0.0012, segments=1))
    sill = [(-0.42 + 0.84 * i / 7, 0.045) for i in range(8)]
    add(rivets("hatch_rivets_sill", sill, -0.125, 0.011, 0.008, "iron", WORN, n=10))
    add(weeps("hatch_rust_sill", curb, [sill[i] for i in (0, 1, 4, 6, 7)], -0.125, 0.020, WORN))

    # --- door: plate, riveted edge strap, seams
    low = SILL + 0.012
    door = add(plate("hatch_door", [arch(O - 0.004, low, n=36)], 0.033, (0, -0.022, 0), bevel=0.003))
    band = add(plate("hatch_door_strap", [arch(O - 0.012, low + 0.008, n=36), arch(O - 0.064, low + 0.060, n=36)], 0.007, (0, DOOR_Y, 0), bevel=0.002))
    seam_line = along_arch(O - 0.038, low + 0.034, 0.062)
    foot = [(-O + 0.038 + (2 * O - 0.076) * i / 14, low + 0.034) for i in range(1, 14)]
    dogs = (0.40, WHEEL_Z, 1.50)
    clear = [p for p in seam_line if all(abs(p[1] - z) > 0.036 or p[1] > SPRING + 0.06 for z in dogs)]
    add(rivets("hatch_rivets_door", [p for p in clear if p[1] > 0.33], DOOR_Y - 0.007, rings=2))
    low_rivets = [p for p in clear if p[1] <= 0.33] + foot
    add(rivets("hatch_rivets_door_low", low_rivets, DOOR_Y - 0.007, col=WORN, rings=2))
    add(weeps("hatch_rust_door", band, [foot[i] for i in (0, 3, 4, 8, 12)], DOOR_Y - 0.007, 0.016, low=low + 0.012))
    add(weeps("hatch_rust_plate", door, [(-0.385, 0.372), (0.395, 0.372), (0.02, low + 0.205), (-0.272, 0.665)], DOOR_Y, 0.026))
    # Kick plate and the butt strap that joins the two halves of the door.
    kick = (low + 0.075, low + 0.190)
    kicker = add(plate("hatch_kick_plate", [[(-0.33, kick[0]), (0.33, kick[0]), (0.33, kick[1]), (-0.33, kick[1])]], 0.005, (0, DOOR_Y, 0), "iron", WORN, bevel=0.0018))
    corners = [(x, z) for x in (-0.31, -0.155, 0.0, 0.155, 0.31) for z in (kick[0] + 0.018, kick[1] - 0.018)]
    add(rivets("hatch_rivets_kick", corners, DOOR_Y - 0.005, 0.0075, 0.005, col=WORN, rings=2))
    add(weeps("hatch_rust_kick", kicker, [corners[i] for i in (1, 4, 7, 9)], DOOR_Y - 0.005, 0.0145, WORN, kick[0] + 0.003))
    seam = (kick[1] + 0.018, WHEEL_Z - 0.115)
    add(plate("hatch_seam", [[(-0.036, seam[0]), (0.036, seam[0]), (0.036, seam[1]), (-0.036, seam[1])]], 0.007, (0, DOOR_Y, 0), bevel=0.002))
    add(rivets("hatch_rivets_seam", [(x, seam[0] + 0.022 + (seam[1] - seam[0] - 0.044) * i / 7) for x in (-0.021, 0.021) for i in range(8)], DOOR_Y - 0.007, 0.0075, 0.0055, rings=2))

    # --- lock work: hub, crank plate, six rods, guides, dogs
    add(lathe("hatch_hub_seat", [(0.108, 0), (0.108, 0.008), (0.104, 0.012), (0, 0.012)], 40, (0, DOOR_Y, WHEEL_Z), FACE, "iron"))
    add(lathe("hatch_hub", [(0.078, 0.012), (0.078, 0.012), (0.078, 0.046), (0.074, 0.050), (0.074, 0.050), (0.046, 0.054), (0.040, 0.060), (0.036, 0.066), (0.036, 0.066), (0.030, 0.082), (0, 0.082)], 40, (0, DOOR_Y, WHEEL_Z), FACE, "iron"))
    add(rivets("hatch_hub_bolts", [(0.092 * math.cos(math.tau * (i + 0.5) / 12), WHEEL_Z + 0.092 * math.sin(math.tau * (i + 0.5) / 12)) for i in range(12)], DOOR_Y - 0.012, 0.0062, 0.005, "brass", rings=2))
    for s in (-1, 1):
        for z in dogs:
            obs += dog(s, z)
            a, b = Vector((0, ROD_Y, WHEEL_Z)), Vector((s * (O - 0.062), ROD_Y, z))
            d = (b - a).normalized()
            add(rod("hatch_rod", a + d * 0.070, b - d * 0.012, 0.0075, "steel", (0.62, 0.60, 0.56), 12))
            add(rod("hatch_rod_collar", a + d * 0.074, a + d * 0.094, 0.013, "brass", (0.9, 0.85, 0.8), 14, 0.003))
            g = a + d * (d.dot(b - a) * 0.70)
            turn = (0, math.atan2(-d.z, d.x), 0)
            add(box("hatch_guide", (0.022, 0.040, 0.036), (g.x, DOOR_Y - 0.019, g.z), turn, "iron", bevel=0.004))

    # --- hinges on the left
    for z in (0.69, 1.24):
        hx, hy = -0.553, -0.064
        add(cyl("hatch_hinge_barrel", 0.019, 0.150, (hx, hy, z - 0.075), mat="iron", segments=18, bevel=0.003))
        for e in (-1, 1):
            add(lathe("hatch_hinge_cap", [(0, 0), (0.0205, 0), (0.0205, 0.007), (0.012, 0.012), (0.009, 0.018), (0, 0.022)], 16, (hx, hy, z + e * 0.075), (0 if e > 0 else math.pi, 0, 0), "brass", (0.9, 0.86, 0.8)))
        add(box("hatch_hinge_lug", (0.048, 0.040, 0.060), (hx - 0.004, -0.040, z), mat="iron", bevel=0.005))
        leaf = [(-0.556, 0.034), (-0.440, 0.031), (-0.330, 0.021), (-0.276, 0.0185), (-0.264, 0.0165), (-0.256, 0.011), (-0.253, 0.0)]
        outline = [(x, z + h) for x, h in leaf] + [(x, z - h) for x, h in reversed(leaf[:-1])]
        add(plate("hatch_hinge_strap", [outline], 0.013, (0, -0.077, 0), bevel=0.003, segments=2))
        add(box("hatch_hinge_pad", (0.205, 0.022, 0.034), (-0.362, DOOR_Y - 0.0105, z), mat="iron", bevel=0.002, segments=1))
        add(rivets("hatch_rivets_hinge", [(-0.425, z), (-0.355, z), (-0.285, z)], -0.090, 0.0095, 0.007, n=10))

    # --- porthole
    add(lathe("hatch_port_seat", [(0.176, 0), (0.176, 0.006), (0.172, 0.010), (0.150, 0.010)], 48, (0, DOOR_Y, PORT_Z), FACE, "iron"))
    ring = [(0.160, 0.008), (0.160, 0.024), (0.156, 0.030), (0.150, 0.033), (0.128, 0.035), (0.128, 0.035), (0.124, 0.044), (0.117, 0.047), (0.110, 0.045), (0.106, 0.038), (0.106, 0.038), (0.103, 0.004)]
    add(lathe("hatch_port_ring", ring, 56, (0, DOOR_Y, PORT_Z), FACE, "brass", smooth_angle=30))
    add(lathe("hatch_port_dark", [(0.106, 0), (0, 0)], 32, (0, DOOR_Y - 0.004, PORT_Z), FACE, "black"))
    add(lathe("hatch_port_glass", [(0.1055, 0), (0.080, 0.0045), (0.045, 0.0075), (0, 0.009)], 32, (0, DOOR_Y - 0.026, PORT_Z), FACE, "glass", (0.16, 0.30, 0.32), smooth_angle=180))
    for i in range(8):
        a = math.tau * (i + 0.5) / 8
        add(lathe("hatch_port_nut", [(0.0105, 0), (0.0105, 0), (0.0105, 0.008), (0.0105, 0.008), (0.0075, 0.010), (0.0065, 0.014), (0, 0.016)], 6,
                  (0.143 * math.cos(a), DOOR_Y - 0.0335, PORT_Z + 0.143 * math.sin(a)), FACE, "brass", (0.85, 0.80, 0.72), 25))

    # --- enamel plate
    pz = 1.322
    add(plate("hatch_plate_back", [[(-0.138, pz - 0.053), (0.138, pz - 0.053), (0.138, pz + 0.053), (-0.138, pz + 0.053)]], 0.006, (0, DOOR_Y, 0), "brass", (0.85, 0.80, 0.72), bevel=0.002))
    face = from_data("dyn_hatch_plate", [(-0.13, 0, -0.045), (0.13, 0, -0.045), (0.13, 0, 0.045), (-0.13, 0, 0.045)], [(0, 1, 2, 3)], "enamel")
    for loop, uv in zip(face.data.uv_layers["UVMap"].data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = uv
    face.location = (0, DOOR_Y - 0.0072, pz)
    add(face)
    add(rivets("hatch_plate_screws", [(sx * 0.121, pz + sz * 0.036) for sx in (-1, 1) for sz in (-1, 1)], DOOR_Y - 0.0070, 0.0040, 0.0024, "brass"))

    # --- grab handle beside the wheel, polished by hands
    gx = 0.325
    add(tube("hatch_grab", [(gx, DOOR_Y, 1.115), (gx, DOOR_Y - 0.032, 1.120), (gx, DOOR_Y - 0.045, 1.150), (gx, DOOR_Y - 0.045, 1.230), (gx, DOOR_Y - 0.032, 1.260), (gx, DOOR_Y, 1.265)], 0.0085, sides=10, steps=4))
    for z in (1.115, 1.265):
        add(cyl("hatch_grab_foot", 0.018, 0.005, (gx, DOOR_Y, z), FACE, "brass", segments=18))

    add(hand_wheel())
    bpy.context.view_layer.update()
    return obs
