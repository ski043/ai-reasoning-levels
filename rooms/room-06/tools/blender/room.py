"""The lantern room. Blender axes: z up, the door at -Y, angles counter-clockwise from +X.
In the app the same place is (x, z, -y)."""
import math, os
import bpy, bmesh
import numpy as np
from mathutils import Vector
import cloth
from kit import *
import kit

GREEN = (.075, .20, .165); DEEP = (.045, .125, .11); CREAM = (.80, .74, .60); BLACK = (.05, .05, .055); OX = (.34, .045, .035)
W0, W1 = -42, 222          # the windows run from W0 to W1; the rest is solid wall
R_WALL, SILL, HEAD = 5.2, .87, 4.5


def rivets(pts, r=.011, material='paint', color=GREEN):
    V, F, L = [], [], []
    for p, n in pts:
        p, n = Vector(p), Vector(n).normalized()
        a = n.orthogonal().normalized(); b = n.cross(a); i = len(V)
        for rr, h in ((1, 0), (.8, .5), (.35, .78)):
            V += [p + (a * math.cos(t) + b * math.sin(t)) * r * rr + n * r * h for t in np.linspace(0, TAU, 7)[:-1]]
            L += [(len(L) // 18 * .1 + math.cos(t) * r * rr, math.sin(t) * r * rr) for t in np.linspace(0, TAU, 7)[:-1]]
        for k in range(2):
            F += [(i + k * 6 + j, i + k * 6 + (j + 1) % 6, i + k * 6 + 6 + (j + 1) % 6, i + k * 6 + 6 + j) for j in range(6)]
        F.append(tuple(i + 12 + j for j in range(6)))
    me = raw('rivets', V, F, material, color=color, light='param', sharp=80, recalc=False).data
    for l in me.loops: me.uv_layers['Light'].data[l.index].uv = L[l.vertex_index]


def shell():
    # floor
    surface('floor', [[polar(r, a) for a in np.linspace(0, 360, 97)[:-1]] for r in (0.001, .7, 1.4, 2.2, 3, 3.8, 4.5, 5.2)], 'floor',
            wrap_u=True, uvs=lambda p, u, v: (p[0] / 2.24, p[1] / 2.24), flip=True)
    kit.objects[-1]['light'] = 'smart'
    lathe('inlay', [(4.62, 0), (4.62, .004), (4.56, .004), (4.56, 0)], 'brass', 96)
    # wall below the windows: panelled wood
    arc_box('murette', 5.02, 5.3, W0, W1, 0, SILL, 'wood', .004, 132)
    arc_box('skirting', 4.955, 5.03, W0, W1, 0, .15, 'wood', .012, 132)
    arc_box('toprail', 4.975, 5.03, W0, W1, SILL - .11, SILL, 'wood', .008, 132)
    arc_box('sill', 4.70, 5.24, W0 + .3, W1 - .3, SILL, SILL + .045, 'wood', .016, 132)
    n = 24
    for i in range(n + 1):
        a = W0 + (W1 - W0) * i / n; w = .75
        arc_box('stile', 4.975, 5.03, max(W0, a - w), min(W1, a + w), .15, SILL - .11, 'wood', .008, 2)
        if i < n:
            b = a + (W1 - W0) / n
            arc_box('panel', 4.997, 5.03, a + w + .45, b - w - .45, .205, SILL - .165, 'wood', .012, 4)
    # window bars: long diamonds
    step = 22.
    def bar(a0, a1, z0, z1, name='bar', n=30):
        P = []
        pts = [Vector(p) for p in helix(5.2, a0, a1, z0, z1, n)]
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized(); out = Vector((p.x, p.y, 0)).normalized(); s = t.cross(out)
            P.append([p + out * x + s * y for x, y in ((-.05, -.012), (-.042, -.02), (.05, -.02), (.05, .02), (-.042, .02), (-.05, .012))])
        surface(name, P, 'paint', wrap_u=True, color=DEEP, sharp=30)
    k = int((W1 - W0) / step); bosses = []
    for i in range(k + 1):
        a = W0 + i * step
        if i < k: bar(a, a + step, SILL + .04, HEAD)
        if i > 0: bar(a, a - step, SILL + .04, HEAD)
        if i < k: bosses.append((a + step / 2, (SILL + .04 + HEAD) / 2))
    for a in (W0, W1): bar(a, a, SILL + .04, HEAD, 'mullion', 6)
    for a, z in bosses:
        with facing(5.145, a, z):
            with at(rx=-math.pi / 2):
                lathe('boss', smooth_profile([(.062, 0), (.06, .012), (.04, .02), (.024, .03), (.001, .036)], 3), 'brass', 20)
    arc_box('glazing_foot', 5.13, 5.27, W0, W1, SILL + .04, SILL + .085, 'paint', .006, 132, color=DEEP)
    arc_box('glazing_head', 5.12, 5.27, W0, W1, HEAD - .05, HEAD + .02, 'paint', .006, 132, color=DEEP)
    # solid wall: tongue-and-groove above, panels below
    A0, A1 = W1 - 360, W0
    boards = 62; A = []; rr = []
    for i in range(boards):
        a = A0 + (A1 - A0) * i / boards; w = (A1 - A0) / boards
        for t, r in ((.0, 5.214), (.05, 5.2), (.5, 5.197), (.95, 5.2)): A.append(a + w * t); rr.append(r)
    A.append(A1); rr.append(5.214)
    surface('boards', [[polar(r, a, z) for a, r in zip(A, rr)] for z in (1.05, 1.9, 2.8, 3.7, 4.5)], 'paint', flip=True, color=GREEN, sharp=20,
            uvs=lambda p, u, v: (v + round(u / .1163) * .37, u))
    arc_box('wains', 5.16, 5.3, A0, A1, 0, 1.0, 'wood', .004, 40)
    arc_box('wains_skirt', 5.10, 5.17, A0, A1, 0, .17, 'wood', .012, 40)
    arc_box('wains_top', 5.12, 5.17, A0, A1, .90, 1.0, 'wood', .008, 40)
    arc_box('dado', 5.09, 5.24, A0, A1, 1.0, 1.05, 'wood', .016, 40)
    for i in range(9):
        a = A0 + (A1 - A0) * i / 8; w = .7
        arc_box('wstile', 5.12, 5.17, max(A0, a - w), min(A1, a + w), .17, .90, 'wood', .008, 2)
        if i < 8: arc_box('wpanel', 5.142, 5.17, a + w + .5, a + (A1 - A0) / 8 - w - .5, .225, .845, 'wood', .012, 5)
    for a in (A0, A1): arc_box('pilaster', 5.02, 5.3, a - 1.1, a + 1.1, 0, 4.5, 'wood', .012, 3)
    # cornice and dome
    lathe('cornice', [(5.0, 4.86), (4.86, 4.80), (4.84, 4.74), (4.93, 4.70), (4.98, 4.63), (5.06, 4.60), (5.06, 4.55), (5.14, 4.52), (5.14, 4.46), (5.3, 4.46)], 'paint', 132, color=GREEN, sharp=30)
    lathe('cornice_brass', [(5.075, 4.62), (5.055, 4.61), (5.05, 4.598), (5.055, 4.586), (5.075, 4.576)], 'brass', 132)
    prof = [(5.0 * math.cos(t), 4.84 + 2.45 * math.sin(t)) for t in np.linspace(math.pi / 2 - .07, 0, 22)]
    lathe('dome', prof, 'dome', 96, uvs=lambda p, u, v: (-p[0] / 10 + .5, p[1] / 10 + .5), sharp=60)
    pts = []
    for i in range(12):
        a = i * 30 + 15
        P = []
        for t in np.linspace(.0, math.pi / 2 - .1, 22):
            r, z = 5.0 * math.cos(t), 4.84 + 2.45 * math.sin(t); c = Vector(polar(1, a)); s = Vector((-c.y, c.x, 0))
            nrm = (c * math.cos(t) / 5 + Vector((0, 0, math.sin(t) / 2.45))).normalized(); p = c * r + Vector((0, 0, z))
            P.append([p + s * x - nrm * y for x, y in ((-.045, -.01), (-.045, .035), (-.036, .045), (.036, .045), (.045, .035), (.045, -.01))])
            if i % 1 == 0 and .05 < t < 1.4: pts += [(P[-1][2] * .82 + P[-1][3] * .18, -nrm), (P[-1][2] * .18 + P[-1][3] * .82, -nrm)]
        surface('rib', P, 'paint', color=DEEP, flip=True, sharp=30)
    rivets(pts, .010)
    for t in (.52, 1.02):
        r, z = 5.0 * math.cos(t), 4.84 + 2.45 * math.sin(t)
        lathe('hoop', [(r - .02, z + .03), (r - .05, z + .02), (r - .035, z - .03), (r + .01, z - .035)], 'paint', 96, color=DEEP)
    lathe('vent', [(.05, 6.85), (.16, 6.88), (.2, 6.95), (.40, 6.98), (.46, 7.06), (.52, 7.10), (.52, 7.3)][::-1], 'brass', 48)
    ball('vent_ball', .11, (0, 0, 6.80), 'brass')


def rug():
    prof = [(.001, .014), (.8, .0145), (1.6, .014), (2.17, .013), (2.195, .009), (2.2, .0)]
    lathe('rug', prof[::-1], 'rug', 128, uvs=lambda p, u, v: (p[0] / 4.4 + .5, p[1] / 4.4 + .5))


def gear(name, r, teeth, loc, thick=.016, spokes=5):
    with at(loc, rx=math.pi / 2):
        out = []
        for i in range(teeth):
            for t, k in ((0, 1), (.18, 1.0), (.3, .9), (.5, .9), (.72, .9), (.84, 1)):
                a = (i + t) / teeth * TAU; q = r * k if k == 1 else r - .012; out.append((q * math.cos(a), q * math.sin(a)))
        n = len(out); inner = [((r - .035) * math.cos(i / n * TAU), (r - .035) * math.sin(i / n * TAU)) for i in range(n)]
        V, F = [], []
        for z in (-thick / 2, thick / 2): V += [(x, y, z) for x, y in out] + [(x, y, z) for x, y in inner]
        for i in range(n):
            j = (i + 1) % n
            F += [(i, j, 2 * n + j, 2 * n + i), (n + j, n + i, 3 * n + i, 3 * n + j), (j, i, n + i, n + j), (2 * n + i, 2 * n + j, 3 * n + j, 3 * n + i)]
        bm = bmesh.new(); me = bpy.data.meshes.new('g'); me.from_pydata(V, [], F); bm.from_mesh(me)
        for i in range(spokes):
            a = i / spokes * TAU; t = bmesh.new(); bmesh.ops.create_cube(t, size=1)
            for v in t.verts:
                x, y, z = (v.co.x + .5) * (r - .02), v.co.y * .012, v.co.z * thick * .7
                v.co = (x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), z)
            m2 = bpy.data.meshes.new('s'); t.to_mesh(m2); bm.from_mesh(m2); t.free()
        h = bmesh.new(); bmesh.ops.create_cone(h, cap_ends=True, segments=16, radius1=.022, radius2=.022, depth=thick * 1.9)
        m2 = bpy.data.meshes.new('h'); h.to_mesh(m2); bm.from_mesh(m2); h.free()
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        finish(name, me, 'brass', dyn=True, sharp=30)


def pedestal():
    lathe('ped_step', [(.98, 0), (.98, .055), (.965, .07), (.60, .07)], 'iron', 64, sharp=30)
    rivets([(polar(.93, a, .07), (0, 0, 1)) for a in range(0, 360, 15)], .014, 'iron', (1, 1, 1))
    lathe('ped_foot', smooth_profile([(.60, .07), (.60, .12), (.55, .17), (.53, .22), (.50, .26)], 4), 'paint', 8, a0=22.5, a1=382.5, color=GREEN, sharp=25)
    # clockwork case: posts and a lit inside
    for i in range(8):
        a = 22.5 + 45 * i
        cyl('post', polar(.46, a, .24), polar(.46, a, 1.52), .024, 'brass', 12)
        ball('finial', .034, polar(.46, a, .27), 'brass', 14)
    lathe('case_floor', [(.50, .20), (.50, .26), (.001, .26)], 'paint', 8, a0=22.5, a1=382.5, color=GREEN, sharp=25)
    lathe('case_top', [(.001, 1.50), (.52, 1.50), (.54, 1.53), (.54, 1.58), (.50, 1.62), (.30, 1.66), (.24, 1.72)], 'paint', 8, a0=22.5, a1=382.5, color=GREEN, sharp=25)
    cyl('spindle', (0, 0, .26), (0, 0, 1.52), .022, 'iron', 14)
    lathe('drum', [(.001, .42), (.15, .42), (.15, .44), (.12, .45), (.12, .68), (.15, .69), (.15, .71), (.001, .71)], 'brass', 32, sharp=25)
    box('plate', (.60, .02, .62), (0, .12, 1.04), 'iron', .004)
    for x, z in ((-.22, .84), (.2, .92), (.02, 1.18)): cyl('axle', (x, .11, z), (x, -.10, z), .009, 'iron', 10)
    gear('gear_a', .16, 48, (-.22, .02, .84)); gear('gear_b', .21, 64, (.13, -.02, 1.10)); gear('gear_c', .10, 30, (.2, .05, .80)); gear('gear_d', .075, 22, (-.16, -.05, 1.16), spokes=4)
    # neck and table
    lathe('neck', smooth_profile([(.24, 1.70), (.17, 1.78), (.15, 1.90), (.17, 2.02), (.27, 2.12), (.44, 2.17)], 5), 'paint', 32, color=GREEN)
    lathe('neck_ring', smooth_profile([(.165, 1.86), (.185, 1.875), (.19, 1.89), (.185, 1.905), (.165, 1.92)], 3), 'brass', 32)
    lathe('table', [(.44, 2.17), (.60, 2.18), (.62, 2.20), (.62, 2.24), (.60, 2.26), (.001, 2.26)], 'paint', 64, color=GREEN, sharp=30)
    # the switch: marble, brass and an ebony handle
    with facing(.60, -90, 1.10):     # on the side towards the door; +Y goes back into the case
        box('board', (.40, .035, .52), (0, .0, 0), 'marble', .006)
        for x in (-.17, .17):
            for z in (-.23, .23):
                with at((x, -.018, z), rx=math.pi / 2): lathe('screw', [(.014, 0), (.013, .005), (.001, .007)], 'brass', 14)
        for x in (-.17, .17): box('bracket', (.03, .16, .03), (x, .09, .18), 'iron', .004); box('bracket', (.03, .16, .03), (x, .09, -.18), 'iron', .004)
        for x in (-.055, .055):
            box('hinge', (.028, .045, .05), (x, -.038, -.09), 'brass', .004)
            for d in (-.011, .011): box('jaw', (.006, .05, .055), (x + d, -.042, .12), 'brass', .002)
            box('jawfoot', (.034, .012, .06), (x, -.022, .12), 'brass', .003)
        with at((0, -.045, -.09)):    # pivot; blades point up when the lamp is on
            bm = bmesh.new()
            def add(size, loc):
                t = bmesh.new(); bmesh.ops.create_cube(t, size=1)
                for v in t.verts: v.co = Vector((v.co.x * size[0] + loc[0], v.co.y * size[1] + loc[1], v.co.z * size[2] + loc[2]))
                bmesh.ops.bevel(t, geom=t.edges[:], offset=.0015, segments=1, affect='EDGES')
                m = bpy.data.meshes.new('t'); t.to_mesh(m); bm.from_mesh(m); t.free()
            for x in (-.055, .055): add((.008, .03, .27), (x, 0, .125))
            add((.15, .022, .03), (0, 0, .262))
            me = bpy.data.meshes.new('switch_blades'); bm.to_mesh(me); bm.free()
            finish('switch_blades', me, 'brass', dyn=True)
            with at((0, 0, .27)): lathe('switch_handle', smooth_profile([(.012, 0), (.013, .015), (.021, .05), (.023, .085), (.019, .115), (.001, .128)], 4), 'paint', 20, color=(.05, .035, .03), dyn=True)


def lens():
    """The optic turns, so it is built around the origin and stays apart from the baked room."""
    C = 3.42; k = dict(dyn=True)
    Rg = np.arange(0, .80, .047)
    prof = [(.001, .062)] + [(r, .062 * math.sqrt(max(0, 1 - (r / .19) ** 2)) + .012) for r in (.05, .09, .125, .15, .165)]
    r = .165
    while r < .80:
        w = .043 - .010 * min(1, r); h = .014 + .044 * min(1, r / .6)
        prof += [(r + .0005, .012), (r + .001, .012 + h * .98), (r + w * .5, .012 + h * .62), (r + w, .012)]; r += w
    ap = .87; bull_w, bull_h = .40, .67
    def clip(bm, w, h):
        for co, no in (((w, 0, 0), (1, 0, 0)), ((-w, 0, 0), (-1, 0, 0)), ((0, h, 0), (0, 1, 0)), ((0, -h, 0), (0, -1, 0))):
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
    glass = bmesh.new()
    def put(bm, a, r, z):       # panel plane (x right, y up, z out) -> optic
        m = Matrix.Translation(polar(r, a, z)) @ Matrix.Rotation(math.radians(a + 90), 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X')
        me = bpy.data.meshes.new('t'); bm.to_mesh(me); me.transform(m); glass.from_mesh(me)
    pro = [(r, z) for r, z in prof]
    for i in range(4):
        seg = 72; bm = bmesh.new(); A = np.linspace(0, TAU, seg, endpoint=False)
        rings = [[bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in A] for r, z in pro]
        for p, q in zip(rings, rings[1:]):
            for j in range(seg): bm.faces.new((p[j], q[j], q[(j + 1) % seg], p[(j + 1) % seg]))
        clip(bm, bull_w, bull_h); put(bm, 90 * i, ap, 0); bm.free()
        # between the bull's-eyes: a ladder of flat prisms
        bm = bmesh.new(); w = .305; z = -bull_h
        while z < bull_h - .01:
            s = 1 if z < 0 else -1
            q = [(z, .0), (z + .002, .034 if s < 0 else .004), (z + .022, .045), (z + .046, .004 if s < 0 else .034), (z + .048, .0)]
            v = [[bm.verts.new((x, y, d)) for x in (-w, w)] for y, d in q]
            for a, b in zip(v, v[1:]): bm.faces.new((a[0], a[1], b[1], b[0]))
            z += .0515
        put(bm, 45 + 90 * i, .885, 0); bm.free()
    # crown and skirt: rings of prisms that lean inwards
    def ring(r, z, t, tilt, s):
        sec = [(-s, -s * .8), (s, 0), (-s, s * .8)]
        pts = [(r + x * math.cos(tilt) - y * math.sin(tilt), z + x * math.sin(tilt) + y * math.cos(tilt)) for x, y in sec]
        n = 64; v = [[glass.verts.new(polar(q[0], 360 * j / n, q[1])) for q in pts] for j in range(n)]
        for j in range(n):
            for a in range(3): glass.faces.new((v[j][a], v[(j + 1) % n][a], v[(j + 1) % n][(a + 1) % 3], v[j][(a + 1) % 3]))
    for i in range(7):
        t = i / 6; ring(.86 - .52 * t ** 1.25, bull_h + .09 + .46 * t ** .85, t, .2 + .75 * t, .040)
    for i in range(4):
        t = i / 3; ring(.85 - .22 * t ** 1.2, -bull_h - .08 - .24 * t, t, -.25 - .5 * t, .036)
    me = bpy.data.meshes.new('lens_glass'); glass.to_mesh(me); glass.free()
    with at((0, 0, C)):
        finish('lens_glass', me, 'glass', sharp=12, recalc=False, **k)
        parts = []
        k2 = dict(dyn=True, sharp=30)
        for i in range(8):
            a = 22.5 + 45 * i + (0); r = .945
            parts.append(cyl('f', polar(r, a, -bull_h - .02), polar(r, a, bull_h + .02), .017, 'brass', 10, **k2))
            pts = [polar(.93 - .60 * t ** 1.3, a, bull_h + .02 + .62 * t ** .8) for t in np.linspace(0, 1, 9)]
            parts.append(tube('f', pts, .011, 'brass', 8, **k2))
            parts.append(tube('f', [polar(.93 - .30 * t ** 1.2, a, -bull_h - .02 - .36 * t) for t in np.linspace(0, 1, 6)], .011, 'brass', 8, **k2))
        for z in (bull_h + .03, -bull_h - .03): parts.append(lathe('f', [(.90, z - .018), (.965, z - .018), (.975, z), (.965, z + .018), (.90, z + .018), (.89, z), (.90, z - .018)], 'brass', 64, **k2))
        parts.append(lathe('f', [(.30, 1.28), (.36, 1.27), (.36, 1.30), (.22, 1.34), (.10, 1.36), (.06, 1.42), (.001, 1.45)], 'brass', 40, **k2))
        parts.append(lathe('f', [(.52, -1.12), (.68, -1.12), (.70, -1.09), (.68, -1.06), (.62, -1.05), (.52, -1.05)], 'brass', 48, **k2))
        parts.append(cyl('f', (0, 0, -1.14), (0, 0, -.30), .05, 'brass', 20, **k2))
        parts.append(lathe('f', smooth_profile([(.05, -.34), (.13, -.31), (.15, -.26), (.12, -.21), (.06, -.19)], 4), 'brass', 28, **k2))
        merge(parts, 'lens_frame')
        lathe('lens_mantle', smooth_profile([(.05, -.19), (.095, -.12), (.115, 0), (.095, .13), (.05, .20), (.001, .225)], 5), 'glow', 24, **k)


def merge(parts, name):
    me = parts[0].data; bm = bmesh.new()
    for p in parts: bm.from_mesh(p.data)
    out = bpy.data.meshes.new(name); bm.to_mesh(out); bm.free(); out.materials.append(parts[0].data.materials[0])
    for p in parts[1:]: kit.objects.remove(p); bpy.data.objects.remove(p)
    parts[0].data = out; parts[0].name = name
    return parts[0]


def pull(x, y, z, w=.09):
    box('pull', (w, .004, .03), (x, y - .002, z), 'brass', .001)
    tube('pull', [(x - w * .36, y - .004, z), (x - w * .34, y - .022, z - .002), (x, y - .028, z - .010), (x + w * .34, y - .022, z - .002), (x + w * .36, y - .004, z)], .0045, 'brass', 8)


def bed():
    with facing(4.96, 50):
        box('bed_base', (1.70, 2.10, .30), (0, 1.07, .25), 'wood', .01)
        box('bed_plinth', (1.60, 2.0, .12), (0, 1.07, .06), 'wood', .004)
        for s in (-1, 1):
            box('bed_rail', (.05, 2.14, .13), (s * .865, 1.07, .465), 'wood', .014)
            with at((s * .851, 0, 0), rz=s * math.pi / 2):
                for i in range(3):
                    x = s * (.38 + .68 * i); box('drawer', (.60, .02, .22), (x, -.004, .255), 'wood', .008); pull(x, -.014, .27, .11)
        box('bed_foot', (1.78, .05, .20), (0, 2.13, .43), 'wood', .014)
        with at((0, 2.12, 0), rz=math.pi):
            for x in (-.42, .42): box('drawer', (.78, .02, .22), (x, -.004, .255), 'wood', .008); pull(x, -.014, .27, .12)
        for sx in (-1, 1):
            for y, h in ((2.12, .50), (.03, .98)):
                box('bed_post', (.075, .075, h), (sx * .865, y, h / 2), 'wood', .012)
                if h > .6: ball('knob', .042, (sx * .865, y, h + .034), 'brass', 18)
        # headboard: a low wave
        n = 40; X = np.linspace(-.83, .83, n); top = .80 + .13 * np.cos(X / .83 * math.pi / 2) ** 1.5
        P = [[(x, y, z if z < .5 else t) for x, t in zip(X, top)] for y, z in ((.055, .35), (.055, 1), (.045, 1.01), (.01, 1.01), (.0, 1), (.0, .35))]
        P = [[(x, y, (t + (.006 if i in (2, 3) else 0)) if 0 < i < 5 else .35) for x, t in zip(X, top)] for i, y in enumerate((.055, .055, .045, .012, .0, .0))]
        surface('headboard', P, 'wood', sharp=30)
        tube('headrail', [(x, .028, t + .014) for x, t in zip(X, top)], .018, 'wood', 10)
        box('mattress', (1.60, 2.03, .25), (0, 1.07, .535), 'linen', .055, segs=4, color=(.92, .9, .86))
        D = (2.36, 1.68, 80, 58, 1.40, 8, .3, 12, 34)
        def sheet(name, v, nx, ny, material, color, thick, lv=1):
            f = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
            me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], f); me.update()
            uv = me.uv_layers.new(name='Tex'); li = me.uv_layers.new(name='Light')
            for l in me.loops:
                j, i = divmod(l.vertex_index, nx); uv.data[l.index].uv = li.data[l.index].uv = (i * .029, j * .029)
            ob = finish(name, me, material, color=color, keep_uv=True, light='smart', sharp=70)
            m = ob.modifiers.new('t', 'SOLIDIFY'); m.thickness = thick; m.offset = 1; m.use_rim = True
            if lv: s = ob.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = lv
            kit.apply(ob); return ob
        sheet('duvet', cloth.duvet(*D), D[2], D[3], 'linen', (1, .99, .96), .03)
        sheet('blanket', cloth.blanket(2.30, .80, 88, 34, 1.60, D) + (0, 0, .03), 88, 34, 'wool', OX, .010)
        pv = cloth.pillow(.64, .42, 34, 24); pf = np.load(cloth.CACHE + '/pillow_faces.npy')
        for x, y, z, rx, rz, s, c in ((-.38, .30, .80, .62, .05, 1.12, (1, .99, .96)), (.40, .30, .80, .60, -.06, 1.12, (1, .99, .96)), (.06, .52, .82, .75, .10, .84, None)):
            with at((x, y, z), rx=rx, rz=rz, s=s):
                me = bpy.data.meshes.new('pillow'); me.from_pydata((pv * (1, 1, .80)).tolist(), [], [tuple(q) for q in pf]); me.update()
                ob = finish('pillow', me, 'linen' if c else 'wool', color=c or (.09, .16, .17), sharp=80)
                m = ob.modifiers.new('s', 'SUBSURF'); m.levels = 1; kit.apply(ob)


def globe_lamp(name, z, h=.30, r=.095):
    lathe(name + '_base', smooth_profile([(.085, z), (.085, z + .012), (.05, z + .03), (.018, z + .06), (.014, z + h * .6), (.03, z + h * .8), (.05, z + h * .9), (.055, z + h)], 4), 'brass', 28)
    with at((0, 0, z + h + r * .82)):
        lathe(name, [(r * math.sin(t), -r * math.cos(t)) for t in np.linspace(.5, math.pi, 14)], 'glow', 28, group='glow', color=(1, .62, .30))


def bedside():
    with facing(4.42, 23):
        lathe('nt', smooth_profile([(.24, 0), (.235, .03), (.12, .06), (.045, .12), (.035, .30), (.055, .42), (.04, .50), (.12, .535)], 5), 'wood', 32)
        lathe('nt_top', [(.12, .535), (.275, .54), (.285, .55), (.285, .562), (.275, .572), (.001, .572)], 'wood', 48, sharp=30)
        with at((.05, -.08, 0)): globe_lamp('lamp_bed', .572)
        with at((-.10, .08, .572), rz=.5): book(.15, .21, .032, (.10, .16, .30))
        with at((.13, .13, .572)): lathe('tumbler', [(.028, 0), (.031, .002), (.034, .09), (.032, .09), (.029, .008), (.001, .007)], 'glass', 24, group='glassware')


def book(w, h, t, c):
    """Lying flat, spine to -X."""
    box('cover', (w, h, .003), (0, 0, .0015), 'leather2', .001, color=c, segs=1); box('cover', (w, h, .003), (0, 0, t - .0015), 'leather2', .001, color=c, segs=1)
    box('spine', (.004, h, t), (-w / 2 + .001, 0, t / 2), 'leather2', .001, color=c, segs=1)
    box('pages', (w - .010, h - .010, t - .006), (.0, 0, t / 2), 'paper', 0)


def desk():
    with facing(4.33, 150):
        box('top', (1.68, .76, .035), (0, 0, .755), 'wood', .012)
        box('inset', (1.36, .50, .004), (0, .02, .7735), 'leather', .001, color=(.45, .95, .65))
        for s in (-1, 1):
            box('ped', (.42, .66, .66), (s * .58, 0, .40), 'wood', .006); box('pedplinth', (.44, .68, .08), (s * .58, 0, .04), 'wood', .008)
            for f in (1, -1):
                with at((s * .58, f * .33, 0), rz=math.pi if f > 0 else 0):
                    for z, h in ((.20, .20), (.42, .20), (.62, .16)): box('dr', (.37, .016, h - .02), (0, -.004, z), 'wood', .007); pull(0, -.012, z + .02)
        with at((0, .33, 0), rz=math.pi): box('dr', (.68, .05, .11), (0, 0, .675), 'wood', .007); pull(0, -.026, .68)
        box('back', (.74, .02, .5), (0, -.30, .48), 'wood', .004)
        for x in np.linspace(-.80, .80, 9): cyl('gal', (x, -.355, .77), (x, -.355, .83), .006, 'brass', 8)
        tube('gal', [(-.81, -.355, .832), (.81, -.355, .832)], .008, 'brass', 10)
        # slope with the open logbook
        with at((0, .06, .7755), rx=math.radians(-13)):
            pass
        with at((0, .30, .776), rx=math.radians(-13)):
            box('slope', (.66, .44, .018), (0, -.22, .009), 'wood', .006); box('slope_lip', (.60, .014, .03), (0, -.005, .028), 'wood', .005)
            with at((0, -.215, .019)): logbook()
        box('slope_leg', (.60, .02, .09), (0, -.115, .82), 'wood', .004)
        # green-shaded lamp
        with at((.62, -.16, .773)):
            lathe('dl', smooth_profile([(.085, 0), (.085, .014), (.06, .026), (.016, .045), (.012, .20), (.016, .30), (.01, .335)], 4), 'brass', 28)
            with at((0, .0, .33)):
                lathe('shade', [(.150, -.055), (.142, -.02), (.115, .022), (.07, .05), (.025, .06), (.022, .075), (.001, .078)], 'enamel', 36, color=(.03, .22, .13)); lathe('shade_in', [(.020, .055), (.068, .046), (.112, .018), (.139, -.022), (.147, -.055)], 'enamel', 36, color=(.9, .88, .8))
                ball('lamp_desk', .034, (0, 0, -.005), 'glow', 16, group='glow', color=(1, .66, .34))
        # small things
        with at((-.36, -.22, .773)): lathe('ink', [(.034, 0), (.036, .004), (.036, .03), (.02, .042), (.016, .05), (.019, .054), (.012, .054), (.012, .03)], 'glass', 24, group='glassware', color=(.1, .12, .2))
        with at((-.55, .16, .773), rz=.35): book(.17, .24, .035, OX); 
        with at((-.54, .15, .808), rz=.12): book(.14, .21, .028, (.10, .22, .17))
        with at((.50, .17, .7735), rz=-.25):
            for i in range(4): box('letter', (.15, .11, .0012), (.004 * i, -.006 * i, .001 + i * .0013), 'paper', 0, rot=(0, 0, .09 * i), color=(1, .97 - .03 * i, .9))
        with at((.27, -.27, .773), rz=.4): bottle()
    with facing(3.42, 150, turn=172): chair()
    with facing(4.33, 150):
        with at((-.62, -.18, .773)):       # the vacancy lantern: green when tonight is free
            lathe('vl', [(.045, 0), (.046, .012), (.036, .02), (.036, .026)], 'brass', 24, sharp=30)
            for i in range(4): cyl('vl', polar(.034, 45 + 90 * i, .02), polar(.034, 45 + 90 * i, .12), .003, 'brass', 8)
            lathe('vl', [(.038, .115), (.038, .122), (.022, .145), (.012, .15), (.012, .158), (.001, .16)], 'brass', 24, sharp=30)
            tube('vl', [(-.02, 0, .15), (-.022, 0, .18), (0, 0, .195), (.022, 0, .18), (.02, 0, .15)], .0025, 'brass', 8)
            lathe('vacancy', smooth_profile([(.026, .024), (.030, .05), (.030, .09), (.024, .115)], 4), 'glow', 20, dyn=True)


def bottle():
    lathe('bottle', smooth_profile([(.03, 0), (.036, .006), (.036, .12), (.034, .15), (.016, .19), (.013, .225), (.016, .23), (.013, .24)], 4), 'glass', 24, group='glassware', color=(.35, .8, .6))
    cyl('cork', (0, 0, .225), (0, 0, .252), .011, 'wood', 12); tube('scroll', [(0, 0, .012), (.004, 0, .16)], .012, 'paper', 12)


def logbook():
    w, h = .245, .335
    box('log_cover', (w * 2 + .03, h + .02, .006), (0, 0, .003), 'leather2', .002, color=(.09, .13, .20))
    for s in (-1, 1):
        n = 16; T = np.linspace(0, 1, n); Z = .010 + .030 * (np.sin(np.minimum(T * 3.4, math.pi / 2)) * (1 - T * .62)); X = s * w * T
        P = [[(x, y, z) for x, z in zip(X, Z)] for y in (h / 2, -h / 2)]
        # seen from the reader's side (+Y is near): the text runs from +X to -X
        me = surface('log_page_' + ('l' if s > 0 else 'r'), P, 'page', flip=s > 0, dyn=True, uvs=lambda p, u, v, s=s: ((1 - p[0] / w) if s > 0 else (-p[0] / w), .5 - p[1] / h))
        for y, fl in ((h / 2, s < 0), (-h / 2, s > 0)):
            V = [(x, y, z) for x, z in zip(X, Z)] + [(x, y, .006) for x in X]; F = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
            raw('edge', V, [f[::-1] if fl else f for f in F], 'paper', recalc=False, light='smart')
        raw('edge', [(s * w, y, z) for y in (h / 2, -h / 2) for z in (.006, Z[-1])], [(0, 1, 3, 2) if s < 0 else (2, 3, 1, 0)], 'paper', recalc=False)
    tube('ribbon', [(-.01, -h / 2 + .01, .012), (-.004, 0, .022), (-.012, h / 2, .014), (-.02, h / 2 + .05, .004), (-.03, h / 2 + .09, -.02)], .003, 'wool', 6, squash=.3, color=OX)


def chair():
    """A captain's chair. Faces +Y."""
    lathe('seat', [(.001, .415), (.20, .415), (.225, .425), (.23, .44), (.22, .455), (.001, .455)], 'wood', 40, scale=(1, .95), sharp=30)
    lathe('cushion', smooth_profile([(.205, .452), (.212, .47), (.19, .487), (.10, .494), (.001, .490)], 4), 'leather', 40, scale=(1, .95))
    lathe('stem', smooth_profile([(.05, .10), (.035, .16), (.028, .30), (.05, .38), (.10, .415)], 4), 'iron', 20)
    for i in range(4):
        a = 45 + 90 * i; tube('foot', [polar(.03, a, .16), polar(.12, a, .15), polar(.22, a, .08), polar(.29, a, .035)], lambda t: .024 - .006 * t, 'wood', 10); ball('caster', .022, polar(.285, a, .022), 'brass', 14)
    pts = [polar(.255, a, .72 + .035 * math.cos(math.radians(a + 90)) * (1 if abs(a + 90) < 90 else 0)) for a in np.linspace(-215, 35, 36)]
    tube('arm', pts, lambda t: .021 + .006 * math.cos((t - .5) * TAU), 'wood', 12, squash=.8)
    for a in np.linspace(-205, 25, 13): tube('spindle', [polar(.205, a, .45), polar(.232, a, .58), polar(.252, a, .715)], lambda t: .0085 + .004 * math.sin(t * math.pi), 'wood', 8)


def telescope():
    with facing(3.95, 100):
        apex = Vector((0, 0, 1.36))
        for a in (90, 210, 330):
            f = Vector(polar(.50, a, .0)); d = (f - apex)
            for s in (-1, 1):
                o = Vector(polar(.022, a + 90)) * s
                cyl('leg', apex + o, apex + d * .62 + o * .6, .012, 'wood', 10)
            cyl('leg', apex + d * .5, f, .012, 'wood', 10); ball('tip', .014, f + Vector((0, 0, .012)), 'brass', 10)
            cyl('clamp', apex + d * .60 - Vector(polar(.03, a + 90)), apex + d * .60 + Vector(polar(.03, a + 90)), .011, 'brass', 10)
        lathe('hub', [(.03, 1.31), (.055, 1.33), (.055, 1.375), (.03, 1.39), (.018, 1.40), (.018, 1.44)], 'brass', 24, sharp=30)
        with at((0, 0, 1.50), rx=math.radians(94)):         # local +z looks out of the window, a little down
            for (z0, z1, r) in ((-.52, -.44, .019), (-.44, -.18, .024), (-.20, .06, .031), (.04, .60, .040)): cyl('tel', (0, 0, z0), (0, 0, z1), r, 'brass', 28)
            for z, r in ((-.45, .029), (-.19, .036), (.05, .045), (.58, .047), (-.52, .025)): cyl('telring', (0, 0, z), (0, 0, z + .022), r, 'brass', 28)
            cyl('telwrap', (0, 0, .13), (0, 0, .46), .0415, 'leather', 28); lathe('telglass', [(.001, .598), (.036, .596)], 'glass', 24, group='glassware')
            box('saddle', (.05, .05, .10), (0, -.055, .0), 'brass', .006)


def foghorn():
    with facing(4.30, 8, turn=6):
        lathe('fh', smooth_profile([(.24, 0), (.24, .035), (.19, .06), (.10, .10), (.085, .30), (.085, .72), (.11, .82), (.17, .88)], 5), 'paint', 32, color=GREEN)
        for z in (.12, .70): lathe('fhr', smooth_profile([(.088, z), (.103, z + .008), (.103, z + .02), (.088, z + .028)], 3), 'brass', 32)
        with at((0, .02, .97), rx=math.radians(-32)):
            box('fhbox', (.44, .34, .15), (0, 0, 0), 'paint', .02, segs=3, color=GREEN)
            box('fhplate', (.40, .30, .006), (0, 0, .077), 'brass', .002)
            rivets([((x, y, .080), (0, 0, 1)) for x in (-.18, .18) for y in (-.13, .13)], .008, 'brass', (1, 1, 1))
            with at((0, .025, .080)):
                lathe('collar', smooth_profile([(.098, 0), (.098, .012), (.090, .024), (.080, .026), (.076, .018), (.076, .0)], 3), 'brass', 40)
                lathe('red_button', smooth_profile([(.070, .0), (.071, .022), (.066, .036), (.045, .047), (.02, .051), (.001, .052)], 4), 'red', 40, dyn=True)
        # gauge and pipes up into the dome
        for s in (-1, 1): tube('pipe', [(s * .10, -.10, .90), (s * .10, -.30, .92), (s * .10, -.42, 1.0), (s * .10, -.44, 1.2), (s * .10, -.44, 4.62)], .024, 'brass', 14)
        for z in (1.5, 2.6, 3.7): box('strap', (.29, .03, .035), (0, -.455, z), 'brass', .006)
        with at((0, -.40, 1.72), rx=-math.pi / 2):
            lathe('gauge', [(.001, -.03), (.10, -.03), (.115, -.02), (.115, .02), (.108, .028), (.100, .028), (.098, .014)], 'brass', 36, sharp=30); lathe('gauge_face', [(.099, .0141), (.001, .0141)], 'dial_gauge', 36, dyn=True, uvs=lambda p, u, v: (p[0] / .2 + .5, p[1] / .2 + .5))
            with at((0, 0, .019)): box('gauge_needle', (.005, .085, .002), (0, .028, 0), 'paint', 0, color=BLACK, dyn=True)
        # the trumpet
        with at((0, -.36, 2.12), rx=math.radians(-62)):
            lathe('horn', smooth_profile([(.026, -.10), (.03, .05), (.042, .20), (.066, .34), (.12, .45), (.20, .515), (.262, .535)], 6), 'brass', 48)
            lathe('horn_in', smooth_profile([(.262, .535), (.196, .508), (.115, .440), (.060, .33), (.036, .2), (.02, .05)], 6), 'brass', 48); lathe('horn_rim', smooth_profile([(.260, .528), (.272, .533), (.270, .545), (.258, .541)], 3), 'brass', 48)
        tube('hornpipe', [(-.10, -.44, 2.02), (0, -.40, 2.05), (0, -.33, 2.08)], .022, 'brass', 12)


def door():
    with facing(5.2, -90):
        w, h = .50, 1.04            # half width of the opening, straight part
        def arch(o, n=24):          # an outline: up the right side, over, down the left
            r = w + o; c = h + .42
            return [(r, -.0 + 0)] + [(r * math.cos(t), c + (r) * math.sin(t)) for t in np.linspace(0, math.pi, n)] + [(-r, 0)]
        def moulding(name, sec, material, **k):   # sec: (offset, y)
            surface(name, [[(x, y, max(0, z)) for x, z in arch(o)] for o, y in sec], material, **k)
        moulding('door_frame', [(.0, -.02), (.0, .10), (.02, .13), (.11, .13), (.13, .11), (.13, -.06)], 'paint', color=GREEN, sharp=30)
        rivets([((x, .13, max(.06, z)), (0, 1, 0)) for x, z in arch(.065, 15)[1:-1]] + [((s * .565, .13, z), (0, 1, 0)) for s in (-1, 1) for z in np.linspace(.12, 1.28, 8)], .014)
        # leaf
        ol = arch(-.012); n = len(ol)
        raw('leaf', [(x, .055, max(.02, z)) for x, z in ol], [tuple(range(n))], 'paint', color=OX)
        moulding('leaf_rim', [(-.012, .055), (-.014, .075), (-.055, .075), (-.065, .056)], 'paint', color=OX, sharp=30)
        for z in (.42, 1.02): box('leaf_bar', (.86, .02, .07), (0, .062, z), 'paint', .006, color=OX)
        rivets([((x, .072, z), (0, 1, 0)) for x in np.linspace(-.38, .38, 7) for z in (.42, 1.02)], .010, color=OX)
        with at((0, .06, 1.52), rx=-math.pi / 2):     # porthole into the lit corridor
            lathe('port', smooth_profile([(.205, -.01), (.205, .02), (.19, .034), (.165, .034), (.152, .02), (.150, .0)], 3), 'brass', 40); lathe('port_glow', [(.152, .004), (.001, .004)], 'corridor', 32, dyn=True, uvs=lambda p, u, v: (p[0] / .304 + .5, p[1] / .304 + .5))
            for a in range(0, 360, 45): ball('portbolt', .012, polar(.178, a, .036), 'brass', 10)
        with at((0, .10, .74), rx=-math.pi / 2):        # hand wheel
            tube('wheel', [polar(.15, a) for a in np.linspace(0, 360, 41)[:-1]], .013, 'brass', 12, closed=True); 
            for a in range(0, 360, 72): cyl('spoke', polar(.02, a), polar(.145, a), .008, 'brass', 8)
            lathe('whub', smooth_profile([(.034, -.045), (.034, .0), (.026, .016), (.001, .02)], 3), 'brass', 20)
        for z in (.35, 1.15): cyl('hinge', (-.535, .13, z - .07), (-.535, .13, z + .07), .02, 'brass', 14)
        box('mat', (.92, .56, .016), (0, .50, .008), 'wool', .005, color=(.16, .12, .085))
        # plate and light above
        box('door_plate', (.52, .012, .12), (0, .012, 2.32), 'brass', .003)
        with at((0, .02, 2.62), rx=-math.pi / 2):
            lathe('bulk', [(.12, -.02), (.12, .012), (.10, .024), (.09, .024)], 'brass', 32, sharp=30); lathe('lamp_door', [(.095, .02), (.085, .055), (.055, .08), (.001, .09)], 'glow', 28, group='glow', color=(1, .60, .28))
            for a in (0, 90): tube('cage', [polar(.105, a, .02), polar(.095, a, .07), polar(.05, a, .10), polar(0, a, .108), polar(-.05, a, .10), polar(-.095, a, .07), polar(-.105, a, .02)], .005, 'brass', 8)


def bookcase():
    with facing(5.10, -110):
        w, h, d = 1.24, 2.15, .30
        for s in (-1, 1): box('bc', (.035, d, h), (s * (w / 2 - .017), d / 2, h / 2), 'wood', .005)
        box('bc', (w, .015, h), (0, .008, h / 2), 'wood', .002); box('bc_top', (w + .08, d + .05, .04), (0, d / 2 + .01, h + .02), 'wood', .012); box('bc_base', (w + .04, d + .03, .10), (0, d / 2 + .005, .05), 'wood', .01)
        zs = [.10, .52, .86, 1.20, 1.52, 1.84]
        for z in zs: box('shelf', (w - .06, d - .02, .022), (0, d / 2, z + .011), 'wood', .004)
        pal = [(.30, .045, .035), (.06, .12, .22), (.08, .17, .12), (.32, .20, .08), (.16, .08, .045), (.42, .35, .24), (.05, .05, .06), (.20, .10, .16)]
        for si, z in enumerate(zs):
            top = (zs + [h])[si + 1] - .02; x = -w / 2 + .045; end = w / 2 - .045
            gap = {1: (.10, .42), 3: (-.40, -.06), 5: (.16, .5)}.get(si)
            c = pal[kit.rng.randrange(8)]
            while x < end - .02:
                if gap and gap[0] - .03 < x < gap[1]: x = gap[1]; continue
                if kit.rng.random() < .35: c = pal[kit.rng.randrange(8)]
                t = kit.rng.uniform(.018, .046); hh = min(top - z - .04, kit.rng.uniform(.19, .30)); dd = kit.rng.uniform(.14, .20)
                j = kit.rng.uniform(.75, 1.25); lean = kit.rng.uniform(.06, .16) if kit.rng.random() < .05 else 0
                box('bk', (t, dd, hh), (x + t / 2 + lean * hh * .5, d - .035 - dd / 2 + kit.rng.uniform(-.012, .004), z + .022 + hh / 2), 'leather2', .004, rot=(0, lean, 0), color=tuple(q * j for q in c), segs=2, light='smart')
                for q in (.16, .80): box('bkband', (t + .001, .004, .004), (x + t / 2 + lean * hh * q, d - .035 + .0005, z + .022 + hh * q), 'brass', 0) if kit.rng.random() < .5 else None
                x += t + .0015 + lean * hh
            if si == 1: # a shell
                with at((.26, .16, z + .10), rx=1.2):
                    tube('shell', [(.075 * math.exp(-t * .20) * math.cos(t), .075 * math.exp(-t * .20) * math.sin(t), .012 * t) for t in np.linspace(0, 15, 120)], lambda q: .058 * math.exp(-q * 15 * .20), 'crust', 14, color=(1, .84, .7))
            if si == 3: # a small globe
                with at((-.23, .16, z + .022)):
                    lathe('gl', smooth_profile([(.06, 0), (.058, .012), (.015, .03), (.012, .05)], 3), 'brass', 24); ball('gl', .085, (0, 0, .145), 'paper', 28, color=(.35, .62, .66))
                    tube('gl', [(.097 * math.sin(t), 0, .145 - .097 * math.cos(t)) for t in np.linspace(.1, 3.0, 20)], .004, 'brass', 8)
            if si == 5: # a model of the lighthouse as it was
                with at((.33, .15, z + .022)):
                    lathe('ml', smooth_profile([(.075, 0), (.06, .02), (.035, .03)], 3), 'crust', 20); 
                    for i in range(5): q0, q1 = .034 - i * .0035, .034 - (i + 1) * .0035; lathe('ml', [(q0, .03 + i * .032), (q1, .03 + (i + 1) * .032)], 'paint', 20, color=OX if i % 2 else CREAM)
                    lathe('ml', [(.022, .19), (.022, .196), (.012, .196), (.012, .222), (.016, .222), (.001, .24)], 'paint', 16, color=DEEP, sharp=30)


def stove():
    with facing(4.38, -130):
        box('hearth', (.95, .85, .03), (0, -.05, .015), 'marble', .006, color=(.35, .36, .38))
        for a in (45, 135, 225, 315): tube('sleg', [polar(.17, a, .22), polar(.24, a, .14), polar(.23, a, .05), polar(.26, a, .03)], .017, 'iron', 8)
        lathe('stove', smooth_profile([(.14, .20), (.22, .22), (.235, .26), (.205, .32), (.245, .44), (.262, .56), (.235, .70), (.20, .78), (.225, .81), (.235, .84), (.20, .87), (.12, .90), (.085, .93)], 5), 'iron', 40)
        for z, r in ((.25, .242), (.82, .238)): lathe('sband', smooth_profile([(r, z), (r + .012, z + .01), (r + .012, z + .02), (r, z + .03)], 3), 'brass', 40)
        with at((0, .245, .55), rx=math.radians(-90)):
            box('sdoor', (.24, .24, .03), (0, 0, .0), 'iron', .02, segs=3)
            for i in range(4): box('ember', (.15, .020, .004), (0, -.06 + i * .04, .0155), 'ember', .002, group='glow', color=(1, .28, .05))
            ball('sknob', .016, (.10, 0, .03), 'brass', 12)
        tube('flue', [(0, 0, .92), (0, 0, 2.9), (0, -.03, 3.02), (0, -.12, 3.09), (0, -.85, 3.10)], .062, 'iron', 20)
        for z in (1.0, 2.0, 2.86): lathe('fband', [(.062, z), (.070, z + .004), (.070, z + .03), (.062, z + .034)], 'iron', 24)
        lathe('kettle', smooth_profile([(.085, .885), (.10, .90), (.098, .95), (.07, .985), (.03, .995), (.012, 1.0), (.015, 1.015), (.001, 1.022)], 4), 'copper', 28)
        tube('spout', [(.08, 0, .925), (.13, 0, .95), (.15, 0, .985)], lambda t: .018 - .009 * t, 'copper', 10); tube('khandle', [(-.075, 0, .975), (-.085, 0, 1.05), (0, 0, 1.09), (.085, 0, 1.05), (.075, 0, .975)], .006, 'copper', 8)


def armchair():
    with facing(3.35, 205, turn=-64):
        L = 'leather'
        box('ac_base', (.74, .70, .20), (0, .0, .24), L, .05, segs=4)
        c = box('ac_seat', (.54, .62, .17), (0, .06, .415), L, .06, segs=5); 
        for s in (-1, 1):
            box('ac_arm', (.17, .74, .30), (s * .36, .0, .42), L, .05, segs=4)
            with at((s * .365, .0, .57), rx=math.pi / 2): lathe('ac_roll', smooth_profile([(.001, -.385), (.07, -.383), (.098, -.36), (.105, -.30), (.105, .30), (.098, .36), (.07, .383), (.001, .385)], 3), L, 28)
            with at((s * .365, .388, .57), rx=-math.pi / 2): lathe('stud', [(.02, 0), (.017, .008), (.001, .012)], 'brass', 14)
        # buttoned back
        nx, nz = 46, 34; P = []
        for j in range(nz):
            v = j / (nz - 1); row = []
            for i in range(nx):
                u = i / (nx - 1); x = (u - .5) * .64; z = .42 + v * .56
                edge = (min(1, min(u, 1 - u) / .12) * min(1, min(v + .3, 1 - v) / .13)); puff = math.sqrt(max(0, 1 - (1 - edge) ** 2))
                q = 0
                for bz in range(3):
                    for bx in range(4 if bz % 2 == 0 else 3):
                        px = (bx - (1.5 if bz % 2 == 0 else 1)) * .15; pz = .57 + bz * .135; q = max(q, math.exp(-((x - px) ** 2 + (z - pz) ** 2) / .0016))
                y = -.27 - .16 * v + puff * .14 - q * .05; row.append((x * (1 + .06 * v), y, z))
            P.append(row)
        surface('ac_back', P, L, flip=True, sharp=70)
        for bz in range(3):
            for bx in range(4 if bz % 2 == 0 else 3):
                px = (bx - (1.5 if bz % 2 == 0 else 1)) * .15; pz = .57 + bz * .135; v = (pz - .42) / .56; ball('btn', .012, (px * (1 + .06 * v), -.27 - .16 * v + .094, pz), 'brass', 10)
        box('ac_shell', (.72, .12, .70), (0, -.375, .64), L, .05, rot=(math.radians(15), 0, 0), segs=4)
        for sx in (-1, 1):
            for sy in (-1, 1): lathe_at = at((sx * .29, sy * .27, 0)); lathe_at.__enter__(); lathe('acfoot', smooth_profile([(.022, 0), (.03, .02), (.032, .06), (.025, .10), (.035, .15)], 3), 'wood', 16); lathe_at.__exit__(None, None, None)
        pv = cloth.pillow(.64, .42, 34, 24); pf = np.load(cloth.CACHE + '/pillow_faces.npy')
        with at((.03, -.10, .67), rx=1.22, rz=.06, s=.72):
            me = bpy.data.meshes.new('pillow'); me.from_pydata((pv * (1, 1.05, .8)).tolist(), [], [tuple(q) for q in pf]); me.update(); finish('cushion2', me, 'wool', color=(.55, .36, .10), sharp=80)


def gramophone():
    with facing(4.32, 178, turn=0):
        lathe('gt', smooth_profile([(.22, 0), (.215, .03), (.10, .06), (.04, .12), (.032, .34), (.05, .48), (.04, .56), (.14, .60)], 5), 'wood', 28); lathe('gt_top', [(.14, .60), (.35, .605), (.36, .615), (.36, .63), (.35, .64), (.001, .64)], 'wood', 48, sharp=30)
        with at((0, .02, .64), rz=.25):
            box('gb', (.42, .42, .15), (0, 0, .085), 'wood', .012); box('gb2', (.46, .46, .02), (0, 0, .01), 'wood', .008); box('gb3', (.45, .45, .02), (0, 0, .165), 'wood', .008)
            with at((0, .03, .180)):
                lathe('record', [(.150, .0), (.151, .003), (.150, .006), (.055, .0055), (.054, .006), (.001, .006)], 'record', 48, dyn=True, sharp=30, uvs=lambda p, u, v: (p[0] / .302 + .5, p[1] / .302 + .5)); lathe('platter', [(.146, -.006), (.146, .0), (.001, .0)], 'brass', 40, sharp=30)
            tube('arm', [(-.17, -.17, .175), (-.17, -.17, .245), (-.16, -.14, .262), (-.08, -.02, .255), (-.055, .02, .215)], .010, 'brass', 10); cyl('soundbox', (-.072, .02, .212), (-.050, .02, .212), .026, 'brass', 20)
            tube('crank', [(.21, 0, .09), (.27, 0, .09), (.27, 0, .02), (.31, 0, .02)], .006, 'brass', 8); cyl('crankh', (.29, 0, .02), (.36, 0, .02), .012, 'wood', 12)
            # the flower horn: petals ripple along its rim
            base = [Vector(p) for p in ((-.17, -.18, .24), (-.17, -.25, .34), (-.15, -.27, .48), (-.08, -.22, .62), (.03, -.10, .72), (.12, .02, .775))]
            pts = [Vector(p) for p in smooth_profile([tuple(b) for b in base], 7)]; n = len(pts)
            for inner in (0, 1):
                P = []; nrm = None
                for i, p in enumerate(pts):
                    t = i / (n - 1); d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
                    nrm = Vector((1, 0, 0)) if nrm is None else nrm; nrm = (nrm - d * nrm.dot(d)).normalized(); b = d.cross(nrm)
                    r = .016 + .30 * t ** 3.4 - inner * .003
                    P.append([p + (nrm * math.cos(a) + b * math.sin(a)) * r * (1 + .07 * t ** 3 * abs(math.sin(a * 4))) + d * (.035 * t ** 6 * abs(math.sin(a * 4))) for a in np.linspace(0, TAU, 64, endpoint=False)])
                surface('ghorn', P, 'brass', wrap_u=True, flip=bool(inner), sharp=60, color=(1, .82, .72))


def wall_things():
    with facing(5.16, -57):     # the chart
        W, H = 1.10, .80
        with at((0, .02, 1.95)):
            for s in (-1, 1): box('fr', (.05, .035, H + .10), (s * (W / 2 + .025), .0, 0), 'wood', .01); box('fr', (W + .10, .035, .05), (0, 0, s * (H / 2 + .025)), 'wood', .01)
            raw('chart', [(-W / 2, .004, -H / 2), (W / 2, .004, -H / 2), (W / 2, .004, H / 2), (-W / 2, .004, H / 2)], [(3, 2, 1, 0)], 'chart', recalc=False, dyn=True)
            me = kit.objects[-1].data
            for l in me.loops:
                v = me.vertices[l.vertex_index].co; me.uv_layers['Tex'].data[l.index].uv = (.5 - v.x / W, v.z / H + .5)
    with facing(4.80, -57):     # the guest's trunk
        box('trunk', (.86, .46, .30), (0, 0, .17), 'leather', .02, color=(1, .92, .75)); box('trunk_lid', (.875, .475, .12), (0, 0, .385), 'leather', .03, segs=3, color=(1, .92, .75))
        for x in (-.28, .28): box('strap', (.05, .485, .012), (x, 0, .444), 'leather2', .003, color=(.10, .05, .03)); box('strap', (.05, .012, .42), (x, .237, .235), 'leather2', .003, color=(.10, .05, .03)); box('buckle', (.065, .012, .05), (x, .246, .33), 'brass', .004)
        for x in (-.42, .42):
            for y in (-.22, .22): box('corner', (.05, .05, .05), (x, y, .045), 'brass', .012)
        box('lock', (.07, .012, .07), (0, .240, .31), 'brass', .005)
        with at((.12, .02, .447), rz=.3): book(.16, .22, .03, (.09, .17, .13))
    with facing(5.17, -46.6):
        for z, nm in ((2.22, 'dial_clock'), (1.72, 'dial_depth')):
            with at((0, .02, z), rx=-math.pi / 2):
                lathe('dl', smooth_profile([(.16, -.02), (.16, .02), (.145, .038), (.125, .038), (.118, .022)], 3), 'brass', 40); lathe(nm, [(.119, .024), (.001, .024)], nm, 36, dyn=True, uvs=lambda p, u, v: (p[0] / .24 + .5, p[1] / .24 + .5))
                if nm == 'dial_clock':
                    with at((0, 0, .028)): box('clock_hour', (.007, .06, .002), (0, .024, 0), 'paint', 0, color=BLACK, dyn=True)
                    with at((0, 0, .031)): box('clock_minute', (.004, .095, .002), (0, .038, 0), 'paint', 0, color=BLACK, dyn=True)
    with facing(5.17, -73.5):    # oilskin and sou'wester
        box('pegs', (.62, .03, .10), (0, .015, 1.86), 'wood', .01)
        for x in (-.22, 0, .22): tube('peg', [(x, .03, 1.855), (x, .075, 1.86), (x, .09, 1.90)], .009, 'brass', 8); ball('pegk', .013, (x, .09, 1.905), 'brass', 10)
        Y = (1.25, .78, .16)
        n, m = 56, 30; P = []
        for j in range(m):
            v = j / (m - 1); z = 1.80 - v * 1.14; row = []
            w = .06 + .17 * min(1, v / .13) ** .6 + .07 * v; dp = .035 + .065 * min(1, v / .2) + .03 * v
            for i in range(n):
                a = i / n * TAU; fold = 1 + .16 * v * math.sin(a * 7 + 1.2 * math.sin(v * 3)) + .06 * v * math.sin(a * 13 + 2)
                row.append((.0 + math.cos(a) * w * fold, .10 + math.sin(a) * dp * fold, z + .012 * math.sin(a * 3)))
            P.append(row)
        surface('coat', P[::-1], 'oilskin', wrap_u=True, color=Y, sharp=70)
        for s in (-1, 1): tube('sleeve', [(s * .15, .10, 1.70), (s * .235, .11, 1.60), (s * .275, .12, 1.36), (s * .27, .14, 1.12), (s * .262, .15, 1.0)], lambda t: .058 + .012 * math.sin(t * 9) * t + .01 * t, 'oilskin', 16, color=Y)
        with at((-.22, .12, 1.93), rx=-.55): lathe('hat', smooth_profile([(.20, -.05), (.17, -.015), (.105, .0), (.10, .06), (.06, .10), (.001, .11)], 4), 'oilskin', 32, color=Y)


def outside():
    k = dict(group='outside')
    n = 140; P = []
    for r, z in ((5.24, .80), (5.45, .81), (5.75, .79), (5.98, .74), (6.04, .60), (5.95, .42), (5.62, .20), (5.42, -.3), (5.40, -1.2)):
        P.append([polar(r + (.05 * math.sin(i * 1.7 + z * 9) + .04 * math.sin(i * .63 + r * 5)) * (r > 5.3), 360 * i / n, z + (.02 * math.sin(i * 2.3 + r * 11)) * (r > 5.3)) for i in range(n)])
    surface('ledge', P[::-1], 'crust', wrap_u=True, sharp=70, **k)


def build():
    reset()
    for f in (shell, rug, pedestal, lens, bed, bedside, desk, telescope, foghorn, door, bookcase, stove, armchair, gramophone, wall_things, outside): f()
    return kit.objects
