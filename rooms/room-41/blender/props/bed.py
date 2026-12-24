"""The bed: panelled walnut frame with brass stringing, and bedding draped by Blender's cloth solver.

The cloth takes about a minute and a half to settle, so every simulated piece is stored in blender/cache/bed_<piece>.npz
and loaded from there. Delete those files after changing anything between SIMULATION and FINISHING.
"""
import math
import os
import random
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

from lib import HERE, PALETTE, box, from_data, join, lathe, loft, modify, paint, rod, torus, tris, tube, uv_box

CACHE = os.path.join(HERE, "cache")

HALF = 0.975                      # half the overall width
BACK, FRONT = 1.12, -1.12         # outer planes of headboard and footboard
BOARD = 0.060                     # thickness of both boards
MX, MY0, MY1 = 0.85, -1.000, 1.05  # mattress footprint
MZ0, MZ1 = 0.25, 0.55             # mattress underside and top


# ---------------------------------------------------------------- frame

def arch(centre, rise):
    """Height of a shallow circular arch that drops by `rise` at x = +-HALF."""
    r = (HALF ** 2 + rise ** 2) / (2 * rise)
    return lambda x: centre - r + math.sqrt(r * r - x * x)


def sweep_x(name, section, top, x0=-HALF, x1=HALF, steps=28, mat="walnut", smooth=40):
    """Sweep a (y, dz) outline along x, its height following the curve `top`."""
    xs = [x0 + (x1 - x0) * i / steps for i in range(steps + 1)]
    return loft(name, [[(x, y, top(x) + dz) for y, dz in section] for x in xs], mat, smooth_angle=smooth)


def stringing(name, path, y, width=0.006, proud=0.0022):
    """Half-round brass line let into a board: `path` is a list of (x, z), the board's face is at `y`, facing -Y."""
    sections = []
    for i, (x, z) in enumerate(path):
        a, b = Vector(path[max(i - 1, 0)]), Vector(path[min(i + 1, len(path) - 1)])
        here = Vector((x, z))
        d0 = (here - a).normalized() if i else (b - here).normalized()
        d1 = (b - here).normalized() if i < len(path) - 1 else d0
        n = Vector((-(d0 + d1).y, (d0 + d1).x)).normalized()
        n *= width / 2 / max(0.3, n.dot(Vector((-d0.y, d0.x))))
        sections.append([(x + n.x * math.cos(t), y + 0.0005 - proud * math.sin(t), z + n.y * math.cos(t)) for t in [math.pi * k / 4 for k in range(5)]])
    return loft(name, sections, "brass", smooth_angle=70)


def panel(name, x0, x1, z0, top, y, steps=10):
    """A fielded panel with its sticking (the small moulding that holds it), set into a frame whose face is at `y`."""
    def ring(d, depth):
        xs = [x0 + d + (x1 - x0 - 2 * d) * i / steps for i in range(steps + 1)]
        return [(x0 + d, y + depth, z0 + d), (x1 - d, y + depth, z0 + d)] + [(x, y + depth, top(x) - d) for x in reversed(xs)]
    bead = loft(name + "_bead", [ring(-0.004, 0.006), ring(-0.001, -0.0005), ring(0.003, -0.002), ring(0.007, 0.000), ring(0.010, 0.006), ring(0.012, 0.0145), ring(0.012, 0.02)],
                caps=False, col=(0.80, 0.76, 0.74), smooth_angle=50)
    field = loft(name, [ring(0.006, 0.0145), ring(0.018, 0.0160), ring(0.056, 0.0070), ring(0.0575, 0.0018), ring(0.061, 0.0010)], col=(1, 0.97, 0.94), smooth_angle=25)
    # loft() closes both ends, which leaves it guessing what is outside: turn the show face to -Y, drop the buried one.
    bm = bmesh.new(); bm.from_mesh(field.data)
    back, front = sorted((f for f in bm.faces if len(f.verts) > 4), key=lambda f: -f.calc_center_median().y)
    if front.normal.y > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.delete(bm, geom=[back], context="FACES")
    bm.to_mesh(field.data); bm.free()
    return [uv_box(bead, grain=0), uv_box(field, grain=2)]


def board(tag, face, top, foot_z, rail_z, bars, crest, back):
    """Headboard or footboard: stiles, arched crest with cap moulding, bottom rail and fielded panels.
    `face` is the y of the show side (towards -Y), `back` the y of the other side."""
    obs = []
    add = lambda o: (obs.append(o), o)[1]
    mid, thick, stile = (face + back) / 2, back - face, 0.07
    under = lambda x: top(x) - crest
    for sx in (-1, 1):
        h = top(HALF) - 0.02 - foot_z
        ob = add(box(f"bed_{tag}_stile{sx}", (stile, thick, h), (sx * (HALF - stile / 2), mid, foot_z + h / 2), bevel=0.005, segments=3, grain=2))
        for v in ob.data.vertices:  # cut the head of the stile to the slope of the arch
            if v.co.z > 0:
                v.co.z += top(min(HALF, abs(v.co.x + ob.location.x))) - top(HALF)
    f, b, c = face + 0.0025, back - 0.0025, 0.004
    add(sweep_x(f"bed_{tag}_crest", [(f, -crest + c), (f, -0.012), (b, -0.012), (b, -crest + c), (b - c, -crest), (f + c, -crest)], top, -HALF + stile - 0.01, HALF - stile + 0.01))
    # Cap: a fillet, then a rounded nosing that overhangs front and back.
    o, z = 0.009, -0.024
    nose = [(o * math.sin(a), 0.012 * (1 - math.cos(a))) for a in [math.pi * i / 6 for i in range(1, 6)]]
    sec = [(face - 0.0035, z - 0.008), (face - 0.0035, z)] + [(face - 0.002 - y, z + dz) for y, dz in nose]
    b2 = back - 0.0005
    sec += [(face + 0.006, 0.0), (b2 - 0.006, 0.0), (b2, -0.006), (b2, z - 0.008)]
    add(sweep_x(f"bed_{tag}_cap", sec, top, -HALF - 0.004, HALF + 0.004, smooth=35))
    z0, z1 = rail_z
    inner = HALF - stile
    add(box(f"bed_{tag}_rail", (2 * inner + 0.02, thick - 0.006, z1 - z0), (0, mid, (z0 + z1) / 2), bevel=0.003))
    edges = [-inner] + [v for x, w in bars for v in (x - w / 2, x + w / 2)] + [inner]
    for i, (x, w) in enumerate(bars):
        h = under(x) + 0.02 - z1 + 0.02
        add(box(f"bed_{tag}_bar{i}", (w, thick - 0.007, h), (x, mid, z1 - 0.02 + h / 2), bevel=0.003, grain=2))
    # One board behind the panels closes the frame.
    n = 14
    ring = lambda y: [(-inner, y, z1 - 0.01), (inner, y, z1 - 0.01)] + [(inner - 2 * inner * i / n, y, under(inner - 2 * inner * i / n) + 0.01) for i in range(n + 1)]
    add(uv_box(loft(f"bed_{tag}_back", [ring(face + 0.026), ring(back - 0.006)], col=(0.75, 0.72, 0.7), smooth_angle=20), grain=0))
    for i in range(0, len(edges), 2):
        obs += panel(f"bed_{tag}_panel{i // 2}", edges[i], edges[i + 1], z1, under, face + 0.0035)
    return obs


def foot(name, x, y, h):
    """Turned foot: brass shoe, long taper, collar and ring under the square stile."""
    shoe = lathe(name + "_shoe", [(0, 0), (0.0155, 0), (0.0175, 0.002), (0.0180, 0.006), (0.0195, 0.034), (0.0205, 0.036), (0.0205, 0.040), (0.0180, 0.042)], 20, (x, y, 0))
    s = (h - 0.036) / 0.124
    wood = [(0.0175, 0), (0.0245, 0.066), (0.0265, 0.076), (0.0255, 0.082), (0.0200, 0.086), (0.0200, 0.090), (0.0270, 0.094),
            (0.0298, 0.101), (0.0298, 0.106), (0.0270, 0.113), (0.0225, 0.116), (0.0225, 0.119), (0.0285, 0.122), (0.0285, 0.128)]
    return [shoe, lathe(name, [(r, 0.036 + z * s) for r, z in wood], 24, (x, y, 0), mat="walnut", smooth_angle=45)]


def frame():
    obs = []
    face = BACK - BOARD
    head = arch(1.30, 0.145)
    foot_z = 0.158
    obs += board("head", face, head, foot_z, (0.36, 0.60), [(-0.31, 0.062), (0.31, 0.062)], 0.115, BACK)
    low = arch(0.452, 0.034)
    obs += board("foot", FRONT, low, foot_z, (0.165, 0.215), [(-0.31, 0.058), (0.31, 0.058)], 0.072, FRONT + BOARD)

    # Brass stringing: down one stile, over the arch, down the other, broken by a bull's-eye like the lamp's lens.
    drop, xs = 0.066, HALF - 0.035
    line = [(-xs, 0.66), (-xs, head(xs) - drop)] + [(-xs + (xs - 0.047) * i / 14, head(-xs + (xs - 0.047) * i / 14) - drop) for i in range(1, 15)]
    obs.append(stringing("bed_line_l", line, face))
    obs.append(stringing("bed_line_r", [(-x, z) for x, z in reversed(line)], face))
    turn = (math.pi / 2, 0, 0)
    zc = 1.30 - drop
    obs.append(torus("bed_eye_outer", 0.031, 0.0021, (0, face + 0.0015, zc), turn, segments=32, sides=6))
    obs.append(torus("bed_eye_inner", 0.0205, 0.0017, (0, face + 0.0015, zc), turn, segments=28, sides=6))
    obs.append(lathe("bed_eye", [(0.0115, -0.001), (0.0115, 0.0008), (0.0095, 0.0030), (0.0060, 0.0044), (0, 0.0050)], 24, (0, face + 0.0025, zc), turn))
    low_line = [(-xs + 2 * xs * i / 20, low(-xs + 2 * xs * i / 20) - 0.049) for i in range(21)]
    obs.append(stringing("bed_line_foot", low_line, FRONT + 0.0010))

    for sx in (-1, 1):
        obs.append(box(f"bed_side{sx}", (0.030, BACK - FRONT - 2 * BOARD + 0.02, 0.160), (sx * 0.885, 0, 0.243), bevel=0.005, segments=2, grain=1))
        obs.append(box(f"bed_side_lip{sx}", (0.012, BACK - FRONT - 2 * BOARD + 0.01, 0.014), (sx * 0.902, 0, 0.178), bevel=0.005, segments=2, grain=1))
        end = BACK - BOARD - 0.045
        obs.append(rod(f"bed_side_line{sx}", (sx * 0.900, -end, 0.283), (sx * 0.900, end, 0.283), 0.0028, segments=8, bevel=0))
        for y, tag in ((BACK - BOARD / 2, "h"), (FRONT + BOARD / 2, "f")):
            obs += foot(f"bed_foot_{tag}{sx}", sx * (HALF - 0.035), y, foot_z + 0.001)
        # Bed-bolt cover, where the side rail is drawn up to the foot stile.
        obs.append(lathe(f"bed_bolt{sx}", [(0.0150, -0.002), (0.0150, 0.0010), (0.0135, 0.0024), (0.0100, 0.0028), (0.0085, 0.0045), (0.0040, 0.0060), (0, 0.0063)], 20,
                         (sx * (HALF - 0.035), FRONT, 0.243), turn))
    obs.append(box("bed_slats", (1.75, 2.10, 0.018), (0, 0, MZ0 - 0.010), bevel=0, col=(0.7, 0.68, 0.66)))
    return obs


# ---------------------------------------------------------------- SIMULATION
# A piece of bedding is a "bag": a top and a bottom cloth over the same grid, sharing their vertices along every seam.

def bag(nu, nv, pos, seam=lambda i, j: False, cell=lambda i, j: True):
    """Grid of nu x nv cells. pos(i, j, side) -> xyz with side +1 (top), -1 (bottom) or 0 (on a seam).
    Returns vertices, faces, per-vertex grid coordinates and per-face side."""
    ok = lambda i, j: 0 <= i < nu and 0 <= j < nv and cell(i, j)
    verts, grid, ids = [], [], {}

    def vert(i, j, side):
        around = [ok(i - 1, j - 1), ok(i, j - 1), ok(i - 1, j), ok(i, j)]
        key = (i, j, 0 if seam(i, j) or not all(around) else side)
        if key not in ids:
            ids[key] = len(verts)
            verts.append(pos(i, j, key[2]))
            grid.append((i, j))
        return ids[key]

    faces, sides = [], []
    for side in (1, -1):
        for i in range(nu):
            for j in range(nv):
                if ok(i, j):
                    q = [vert(i, j, side), vert(i + 1, j, side), vert(i + 1, j + 1, side), vert(i, j + 1, side)]
                    faces.append(q if side > 0 else q[::-1])
                    sides.append(side)
    return np.array(verts, float), np.array(faces), np.array(grid, float), np.array(sides)


def collider(ob, thick=0.004, friction=30):
    ob.modifiers.new("col", "COLLISION")
    ob.collision.thickness_outer, ob.collision.cloth_friction = thick, friction
    ob.collision.use_culling = False
    return ob


def settle(verts, faces, colliders, frames, *, mass=0.3, tension=20, shear=8, bend=0.5, damping=5, air=1.0, pressure=0.0, shrink=0.0,
           gap=0.004, self_gap=0.004, quality=8, friction=20, pressure_weights=None, weightless=0, push=0.0, animate=None):
    """Drop a cloth onto the colliders and return the vertices of the last frame."""
    me = bpy.data.meshes.new("sim")
    me.from_pydata(verts.tolist(), [], faces.tolist())
    ob = bpy.data.objects.new("sim", me)
    bpy.context.collection.objects.link(ob)
    mod = ob.modifiers.new("cloth", "CLOTH")
    c, k = mod.settings, mod.collision_settings
    c.quality, c.mass, c.air_damping = quality, mass, air
    c.tension_stiffness = c.compression_stiffness = tension
    c.shear_stiffness, c.bending_stiffness = shear, bend
    c.tension_damping = c.compression_damping = c.shear_damping = damping
    c.bending_damping = 0.5
    c.shrink_min = shrink
    if pressure:
        c.use_pressure, c.uniform_pressure_force = True, pressure
        if pressure_weights is not None:
            g = ob.vertex_groups.new(name="p")
            for w in np.unique(pressure_weights):
                g.add(np.flatnonzero(pressure_weights == w).tolist(), float(w), "REPLACE")
            c.vertex_group_pressure = "p"
    k.use_collision, k.collision_quality, k.distance_min = True, 3, gap
    k.friction = friction
    k.use_self_collision, k.self_distance_min, k.self_friction = self_gap > 0, max(self_gap, 0.001), 5
    if weightless:  # let it fill before gravity sets in
        for f, w in ((1, 0.0), (weightless, 0.0), (weightless + 8, 1.0)):
            c.effector_weights.gravity = w
            c.effector_weights.keyframe_insert("gravity", frame=f)
    mod.point_cache.frame_start, mod.point_cache.frame_end = 1, frames
    scene = bpy.context.scene
    scene.gravity = (0, push, -9.81)

    def now():
        co = np.empty(len(verts) * 3)
        ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices.foreach_get("co", co)
        return co.reshape(-1, 3)
    for f in range(1, frames + 1):
        if animate:
            animate(f, now)
        scene.frame_set(f)
    out = now()
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    scene.frame_set(1)
    scene.gravity = (0, 0, -9.81)
    return out


def cached(piece, fn):
    path = os.path.join(CACHE, f"bed_{piece}.npz")
    if not os.path.exists(path):
        t = time.time()
        os.makedirs(CACHE, exist_ok=True)
        np.savez_compressed(path, **fn())
        print(f"simulated {piece} in {time.time() - t:.1f} s")
    return dict(np.load(path))


def sheet_grid(nu, nv, pos):
    """A single layer of cloth: vertices, faces (facing up when i runs to the right and j away), grid coordinates."""
    at = lambda i, j: i * (nv + 1) + j
    verts = [pos(i, j) for i in range(nu + 1) for j in range(nv + 1)]
    faces = [(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)) for i in range(nu) for j in range(nv)]
    return np.array(verts, float), np.array(faces), np.array([(i, j) for i in range(nu + 1) for j in range(nv + 1)], float), np.ones(len(faces))


class Stage:
    """Plain stand-ins for everything the cloth can touch, plus the pieces that have already been laid down."""
    def __init__(self, *pieces):
        def solid(name, x0, x1, y0, y1, z0, z1, bevel, segments=2):
            return box(name, (x1 - x0, y1 - y0, z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), bevel=bevel, segments=segments)
        self.obs = [solid("s_mattress", -MX, MX, MY0, MY1, MZ0, MZ1, 0.045, 5),
                    solid("s_head", -HALF, HALF, BACK - BOARD, BACK, 0.2, 1.3, 0.004),
                    solid("s_foot", -HALF, HALF, FRONT, FRONT + BOARD, 0.2, 0.445, 0.010),
                    solid("s_rail_l", -0.902, -0.870, FRONT, BACK, 0.16, 0.323, 0.005), solid("s_rail_r", 0.870, 0.902, FRONT, BACK, 0.16, 0.323, 0.005)]
        for d in pieces:
            self.obs.append(from_data("s_piece", d["v"], d["f"].tolist(), "linen", uv=False))
        for o in self.obs:
            collider(o)

    def __enter__(self):
        return self.obs

    def __exit__(self, *_):
        for o in self.obs:
            bpy.data.objects.remove(o)


def wobble(x, y, seed, scale):
    return noise.noise((x / scale, y / scale, seed))


SHEET_Y = 0.12


def sim_sheet():
    """The bottom sheet, only where the duvet leaves it bare."""
    step = 0.022
    nu, nv = 92, 41
    pos = lambda i, j: ((i - nu / 2) * step, SHEET_Y + j * step, MZ1 + 0.020 + 0.016 * wobble(i * step, j * step, 3.1, 0.16))
    v, f, g, s = sheet_grid(nu, nv, pos)
    with Stage() as solids:
        v = settle(v, f, solids, 40, mass=0.15, tension=15, bend=0.03, shrink=-0.022, gap=0.003, self_gap=0.003, friction=40)
    return dict(v=v, f=f, g=g * step, s=s)


# Duvet: quilted in boxes, foot end tucked behind the footboard (with the corners cut out for the posts, as on any
# bed with a footboard), pillow end folded back on itself.
D_SU, D_SV, D_BOX = 0.0185, 0.0205, 16   # cell size across and along the bed; cells per quilted box
D_NU, D_NV = 7 * D_BOX, 6 * D_BOX
D_TUCK, D_FOLD = 0.19, 0.30
DUVET = dict(pressure=25, mass=0.3, tension=15, shear=5, bend=0.05, shrink=-0.06, self_gap=0.004)
DUVET_SEAM = lambda i, j: i % D_BOX == 0 or j % D_BOX == 0


def sim_duvet():
    y_foot, r = MY0 - 0.030, 0.030
    flat = D_NV * D_SV - D_TUCK - D_FOLD - math.pi * r
    z = MZ1 + 0.035

    def spine(t):
        """Centre line of the duvet in the yz plane: point and upward normal at distance t from its foot edge."""
        if t < D_TUCK:
            return y_foot, z - (D_TUCK - t), -1, 0
        t -= D_TUCK
        if t < flat:
            return y_foot + t, z, 0, 1
        a = (t - flat) / r
        if a < math.pi:
            return y_foot + flat + r * math.sin(a), z + r - r * math.cos(a), -math.sin(a), math.cos(a)
        return y_foot + flat - (t - flat - math.pi * r), z + 2 * r, 0, -1

    def pos(i, j, side):
        x, t = (i - D_NU / 2) * D_SU, j * D_SV
        y, zz, ny, nz = spine(t)
        h = 0.007 * side + 0.012 * wobble(x, t, 1.7, 0.30)
        slip = min(1, max(0, (t - D_TUCK) / flat))   # nobody pulls a duvet perfectly straight
        return x, y + ny * h + slip * (0.02 * x + 0.03 * wobble(x, 0, 8.2, 0.5)), zz + nz * h

    cell = lambda i, j: (j + 1) * D_SV > D_TUCK + 0.01 or abs((i + 0.5 - D_NU / 2) * D_SU) < 0.85
    v, f, g, s = bag(D_NU, D_NV, pos, DUVET_SEAM, cell)
    with Stage() as solids:
        v = settle(v, f, solids, 45, **DUVET)
    return dict(v=v, f=f, g=g * (D_SU, D_SV), s=s)


def pose(x, y, z, lean, turn):
    """Frame of a pillow standing on its lower edge at (x, y, z), leaning back by `lean` degrees from the horizontal."""
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(turn), 4, "Z") @ Matrix.Rotation(math.radians(lean), 4, "X")


P_STEP = 0.0165
DOWN_ON_PILLOW = (0, -0.60, 0.80)   # outward normal of the upper face of a propped pillow


def sim_pillow(frame_, w, h, solids, *, pressure=13, frames=70, flange=0.0, seed=0.0, press=None):
    """A pillow of w x h (flat case), blown up in place and allowed to slump. `flange` adds a flat border outside the seam;
    `press` = (x, depth, radius) then leaves the dent of a head in its upper face."""
    nu, nv, k = (round(a / P_STEP) for a in (w, h, flange))
    seam = lambda i, j: k and ((i in (k, nu - k) and k <= j <= nv - k) or (j in (k, nv - k) and k <= i <= nu - k))

    def pos(i, j, side):
        return tuple(frame_ @ Vector(((i - nu / 2) * P_STEP, j * P_STEP, 0.004 * side + 0.004 * wobble(i * P_STEP, j * P_STEP, seed, 0.12))))
    v, f, g, s = bag(nu, nv, pos, seam)
    inside = ((g[:, 0] > k) & (g[:, 0] < nu - k) & (g[:, 1] > k) & (g[:, 1] < nv - k)).astype(float) if k else None
    animate = None
    if press:
        x, depth, radius = press
        # Friction 0: the ball must sink in without dragging the case along.
        ball = collider(lathe("s_ball", [(radius * math.sin(math.pi * i / 16), -radius * math.cos(math.pi * i / 16)) for i in range(17)], 32, (0, 0, 3)), 0.003, 0)
        way, spot = np.array(DOWN_ON_PILLOW), []
        start, frames = frames - 8, frames + 30

        def animate(f, now):
            if f == start:  # the pillow has settled: find the crown of its upper face
                q = now()
                q = q[abs(q[:, 0] - x) < 0.02]
                spot.append(q[np.argmax(q @ way)] + way * (radius - depth))
            if spot:
                ball.location = spot[0] + way * (depth + 0.01) * (1 - min(1, (f - start) / 34))
    v = settle(v, f, solids, frames, pressure=pressure, pressure_weights=inside, animate=animate, mass=0.04, tension=15, shear=5, bend=0.3, shrink=-0.02,
               gap=0.003, self_gap=0.003, friction=70, weightless=12, push=5.5)  # push: tucked up against the headboard
    if press:
        bpy.data.objects.remove(ball)
    return dict(v=v, f=f, g=g * P_STEP, s=s)


def on_stage(fn, *pieces, **kw):
    with Stage(*pieces) as solids:
        return fn(solids=solids, **kw)


T_STEP = 0.018


def sim_throw(duvet):
    """Knitted throw, dropped across the foot end a little askew and already rumpled."""
    nu, nv = 132, 35
    turn = Matrix.Translation((0.03, -0.62, 0.70)) @ Matrix.Rotation(math.radians(-5), 4, "Z")

    def pos(i, j):
        x, y = (i - nu / 2) * T_STEP, (j - nv / 2) * T_STEP
        z = 0.020 * math.sin(y * 30 + 3.5 * wobble(x, 0, 5.0, 0.45) + 1.5 * x) + 0.03 * wobble(x, y, 6.3, 0.25)
        return tuple(turn @ Vector((x, y * (0.90 + 0.07 * wobble(x, 0, 2.0, 0.35)), z)))
    v, f, g, s = sheet_grid(nu, nv, pos)
    with Stage(duvet) as solids:
        v = settle(v, f, solids, 50, mass=0.35, tension=12, shear=3, bend=0.6, shrink=-0.02, gap=0.007, self_gap=0.008, friction=40)
    return dict(v=v, f=f, g=g * T_STEP, s=s)


def bedding():
    """All simulated pieces, in the order they are laid on the bed."""
    top = MZ1 + 0.006
    d = {}
    d["sheet"] = cached("sheet", sim_sheet)
    lay = lambda name, frame_, w, h, under, **kw: d.__setitem__(name, cached(name, lambda: on_stage(sim_pillow, *[d[u] for u in under], frame_=frame_, w=w, h=h, **kw)))
    lay("pillow_l", pose(-0.42, 0.80, top, 64, turn=2), 0.80, 0.56, ["sheet"], flange=0.033, seed=1.0, press=(-0.43, 0.115, 0.15))
    lay("pillow_r", pose(0.42, 0.79, top, 62, turn=-2), 0.80, 0.56, ["sheet", "pillow_l"], flange=0.033, seed=2.0)
    lay("small", pose(0.60, 0.50, top, 60, turn=-8), 0.48, 0.42, ["sheet", "pillow_l", "pillow_r"], seed=3.0, pressure=20)
    lay("velvet", pose(0.13, 0.47, top, 58, turn=7), 0.52, 0.38, ["sheet", "pillow_l", "pillow_r", "small"], seed=4.0, pressure=20)
    d["duvet"] = cached("duvet", sim_duvet)
    d["throw"] = cached("throw", lambda: sim_throw(d["duvet"]))
    return d


# ---------------------------------------------------------------- FINISHING

SKY = [(math.cos(i * 2.39996) * math.sqrt(1 - z * z), math.sin(i * 2.39996) * math.sqrt(1 - z * z), z)
       for i, z in enumerate([-0.40 + 1.38 * (k + 0.5) / 64 for k in range(64)])]


def scenery(obs):
    """Everything on the bed in one ray-casting tree."""
    verts, faces = [], []
    for ob in obs:
        base, m = len(verts), ob.matrix_world
        verts += [m @ v.co for v in ob.data.vertices]
        faces += [[base + i for i in p.vertices] for p in ob.data.polygons]
    return BVHTree.FromPolygons(verts, faces)


def drop_hidden(ob, tree):
    """Delete faces from which no open direction can be seen (duvet under the throw, undersides of pillows, ...)."""
    sky = [Vector(d) for d in SKY]
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bm.normal_update()
    keep = set()
    for f in bm.faces:
        o = f.calc_center_median() + f.normal * 0.0015
        if any(f.normal.dot(d) > 0.03 and tree.ray_cast(o, d, 2.5)[0] is None for d in sky):
            keep.add(f)
    for _ in range(4):  # a margin, so that no edge of the cut can show
        keep |= {g for f in keep for v in f.verts for g in v.link_faces}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep], context="FACES")
    bm.to_mesh(ob.data); bm.free()
    return ob


def thin_out(ob, budget, hold=()):
    """Decimate to `budget` triangles. Vertices whose position is in `hold` stay, so that neighbouring halves still meet."""
    now = tris([ob])
    if now <= budget:
        return ob
    held = {tuple(np.round(p, 5)) for p in hold}
    g = ob.vertex_groups.new(name="free")
    g.add([v.index for v in ob.data.vertices if tuple(np.round(v.co, 5)) not in held], 1.0, "REPLACE")
    modify(ob, "DECIMATE", ratio=budget / now, vertex_group="free", vertex_group_factor=1000, use_collapse_triangulate=True)
    ob.vertex_groups.clear()
    return ob


def relax(d, rounds, extra=None):
    """Iron out pinches: move every vertex towards the middle of its neighbours. `extra` = (vertex mask, more rounds)."""
    v, f = d["v"].copy(), d["f"]
    e = np.unique(np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 3]], f[:, [3, 0]]]), axis=1), axis=0)
    count = np.bincount(e.ravel(), minlength=len(v))[:, None]
    more = np.zeros(len(v), bool) if extra is None else extra[0]
    for k in range(rounds + (extra[1] if extra else 0)):
        total = np.zeros_like(v)
        np.add.at(total, e[:, 0], v[e[:, 1]]); np.add.at(total, e[:, 1], v[e[:, 0]])
        go = 0.5 if k < rounds else 0.5 * more[:, None]
        v += go * (total / count - v)
    return {**d, "v": v}


def puff(d, amount):
    """Move the two sides of a bag apart a little, so that thinning them out cannot make them poke through each other."""
    me = bpy.data.meshes.new("puff")
    v = d["v"].copy()
    for side in (1, -1):
        f = d["f"][d["s"] == side]
        me.clear_geometry()
        me.from_pydata(d["v"].tolist(), [], f.tolist()); me.update()
        n = np.empty(len(v) * 3); me.vertices.foreach_get("normal", n)
        own = np.setdiff1d(f, d["f"][d["s"] == -side])
        v[own] += amount * n.reshape(-1, 3)[own]
    bpy.data.meshes.remove(me)
    return {**d, "v": v}


def cloth(name, v, f, g, mat, col, swap=False):
    """Mesh object with the weave following the cloth: UVs come from the flat pattern `g` (metres)."""
    used, f = np.unique(f, return_inverse=True)
    f = f.reshape(-1, 4)
    ob = from_data(name, v[used], f.tolist(), mat, col, smooth_angle=180, uv=False)
    rnd = random.Random(name)
    uv = g[used][:, ::-1] if swap else g[used]
    uv = uv / PALETTE[mat]["tile"] + (rnd.random(), rnd.random())
    ob.data.uv_layers.new(name="UVMap").data.foreach_set("uv", uv[f.ravel()].ravel())
    return ob


def seam_points(d, step, ij):
    """World positions of the grid nodes `ij` (all of them on a seam, where both sides share one vertex)."""
    index = {(round(a / step[0]), round(b / step[1])): k for k, (a, b) in enumerate(d["g"])}
    return [Vector(d["v"][index[p]]) for p in ij]


def outline(nu, nv):
    return [(i, 0) for i in range(nu)] + [(nu, j) for j in range(nv)] + [(i, nv) for i in range(nu, 0, -1)] + [(0, j) for j in range(nv, 0, -1)]


def fringe(d, mat, col):
    """Loose yarn fringe along both short ends of the throw, two strands from every knot."""
    rnd = random.Random(41)
    nu, nv = np.round(d["g"].max(0) / T_STEP).astype(int)
    at = lambda i, j: Vector(d["v"][i * (nv + 1) + j])
    strands = []
    for i, inner in ((0, 2), (nu, nu - 2)):
        for j in range(nv + 1):
            a = at(i, j)
            along = (at(i, min(j + 1, nv)) - at(i, max(j - 1, 0))).normalized()
            out = (a - at(inner, j)).normalized()
            for k in (-1, 1):
                n = rnd.uniform(0.050, 0.068)
                spread = along * (k * 0.0035 + rnd.uniform(-0.004, 0.004)) + out * rnd.uniform(-0.002, 0.006)
                pts = [a - out * 0.003, a + out * 0.008 + Vector((0, 0, -0.004)), a + out * 0.012 + spread + Vector((0, 0, -0.45 * n)), a + out * 0.010 + spread * 2.2 + Vector((0, 0, -n))]
                t = out.cross(along).normalized()
                strands.append(loft("bed_strand", [[tuple(p + (along * math.cos(q) + t * math.sin(q)) * r) for q in (0.5, 2.6, 4.7)]
                                                   for p, r in zip(pts, (0.0030, 0.0032, 0.0031, 0.0027))], mat, col, smooth_angle=180))
    return uv_box(join(strands, "bed_throw_fringe"), tile=0.05)


def mattress():
    """Hand-stitched mattress: rolled edges top and bottom, two rows of side stitching between them."""
    def ring(inset, z, r=0.07, n=5):
        pts = []
        for cx, cy, a0 in ((MX - r, MY1 - r, 0), (-MX + r, MY1 - r, 90), (-MX + r, MY0 + r, 180), (MX - r, MY0 + r, 270)):
            for k in range(n + 1):
                a = math.radians(a0 + 90 * k / n)
                pts.append((cx + (r - inset) * math.cos(a), cy + (r - inset) * math.sin(a), z))
            if a0 in (90, 270):
                pts += [(math.copysign(MX - inset, cx), y, z) for y in ((0, -0.5) if a0 == 90 else (-0.5, 0))]
        return pts
    prof = [(0.030, 0.0), (0.012, 0.003), (0.004, 0.012), (0.008, 0.022), (0.014, 0.027)]
    for z0, z1 in ((0.027, 0.095), (0.095, 0.165), (0.165, 0.235)):
        prof += [(0.004, z0 + 0.014), (0.001, (z0 + z1) / 2), (0.004, z1 - 0.014), (0.012, z1)]
    prof += [(0.003, 0.250), (0.003, 0.266), (0.016, 0.284), (0.045, 0.293)]
    ob = loft("bed_mattress", [ring(i, MZ0 + z) for i, z in prof], "linen", TICKING, caps=False, smooth_angle=60)
    return paint(ob, lambda p, n: TICKING if p.y > -0.25 else SHADE)


SLATE = (0.25, 0.34, 0.42)      # duvet cover: washed blue linen
WHITE = (1.0, 0.985, 0.96)
SHEET = (0.93, 0.91, 0.88)
TICKING = (0.66, 0.62, 0.55)
SHADE = (0.10, 0.14, 0.18)      # whatever can be glimpsed through the split corners at the foot
OCHRE = (0.74, 0.75, 0.90)
TEAL = (1.0, 1.0, 1.0)

# piece: material, colour, triangles for the top side, triangles for the bottom side
DRESS = {
    "pillow_l": ("linen", WHITE, 3900, 900),
    "pillow_r": ("linen", WHITE, 3300, 900),
    "small":    ("linen", SLATE, 2300, 600),
    "velvet":   ("velvet", TEAL, 2300, 600),
}


def dressed():
    """The simulated pieces as finished objects."""
    d = bedding()
    for name, step, more in (("pillow_l", P_STEP, 5), ("pillow_r", P_STEP, 5), ("duvet", D_SV, 3)):
        a, b = d[name]["g"].T
        border = np.minimum(np.minimum(a, a.max() - a), np.minimum(b, b.max() - b)) < 2.5 * step
        d[name] = relax(d[name], 1 if name == "duvet" else 2, (border, more))
    obs = []
    v = d["sheet"]["v"]
    for p in v:  # soft creases fanning out from under the pillows
        fan = math.atan2(p[0] * 0.8, 1.5 - p[1])
        for seed, spread, size in ((4.4, 6.5, 0.010), (9.1, 10.5, 0.006)):
            n = noise.noise((fan * spread + 0.8 * wobble(p[0], p[1], seed, 0.5), p[1] * 1.6, seed))
            p[2] += size * max(0, 1 - 4.5 * abs(n)) ** 1.6 * min(1, max(0, (MX - abs(p[0])) / 0.1))
    ob = cloth("bed_sheet", v, d["sheet"]["f"], d["sheet"]["g"], "linen", SHEET)
    obs.append((modify(ob, "SOLIDIFY", thickness=0.003, offset=0), 2600, ()))
    du = puff(d["duvet"], 0.002)
    rim = [(0, j) for j in range(math.ceil(D_TUCK / D_SV), D_NV)] + [(i, D_NV) for i in range(D_NU)] + [(D_NU, j) for j in range(D_NV, math.ceil(D_TUCK / D_SV) - 1, -1)]
    rim = seam_points(du, (D_SU, D_SV), rim)
    cover, lining = (cloth(f"bed_duvet_{tag}", du["v"], du["f"][du["s"] == side], du["g"], "linen", SLATE) for side, tag in ((1, "cover"), (-1, "lining")))
    paint(lining, lambda p, n: WHITE if p.y > -0.05 else SHADE)
    obs += [(cover, 11700, rim), (lining, 5900, rim)]
    obs.append((tube("bed_duvet_piping", rim[::2] + rim[-1:], 0.0034, "linen", (0.12, 0.17, 0.22), sides=5, steps=1), None, ()))
    for name, (mat, col, top, bottom) in DRESS.items():
        p = d[name]
        nu, nv = np.round(p["g"].max(0) / P_STEP).astype(int)
        edge = seam_points(p, (P_STEP, P_STEP), outline(nu, nv))
        for side, tag, budget in ((1, "", top), (-1, "_back", bottom)):
            obs.append((cloth(f"bed_{name}{tag}", p["v"], p["f"][p["s"] == side], p["g"], mat, col), budget, edge))
        if name == "velvet":
            obs.append((tube("bed_velvet_piping", edge, 0.0042, "velvet", col, sides=5, steps=1, closed=True), None, ()))
    ob = cloth("bed_throw", *(d["throw"][k] for k in "vfg"), "wool", OCHRE, swap=True)
    obs.append((modify(ob, "SOLIDIFY", thickness=0.008, offset=0.5), 9700, ()))
    obs.append((fringe(d["throw"], "wool", OCHRE), None, ()))
    return obs


def build():
    obs = frame() + [mattress()]
    soft = dressed()
    tree = scenery(obs + [o for o, _, _ in soft])
    for ob, budget, hold in soft:
        if budget:
            thin_out(drop_hidden(ob, tree), budget, hold)
        obs.append(ob)
    return obs
