"""What stands on the sea floor outside: the steamer Halcyon and the rest of the hotel.
Usage: sea.py OUT_DIR"""
import os, sys, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from mathutils import Vector
from kit import *
import kit

RUST = (.32, .17, .10); HULL = (.12, .12, .13); DIRTY = (.50, .48, .42); DECK = (.24, .20, .15)
rng = np.random.default_rng(1923)


def hull():
    ns, nt = 90, 18; S = np.linspace(-1, 1, ns); L = 23.
    beam = lambda s: 3.7 * max(0, 1 - abs(s) ** (2.4 if s > 0 else 3.4)) ** .72 + .03
    top = lambda s: 5.0 + 1.5 * max(0, s) ** 2.2 + .7 * max(0, -s) ** 2.5
    def pt(s, t, side):
        z = t * top(s); y = beam(s) * (1 - (1 - t) ** 2.6) ** .62 * (1 + .10 * max(0, s) * t)
        return Vector((s * L + (max(0, s) ** 3) * 2.2 * t - (max(0, -s) ** 4) * (1 - t) * 2.4, side * y, z))
    for side in (1, -1):
        V, F, C = [], [], []
        for s in S:
            for t in np.linspace(0, 1.07, nt):
                p = pt(s, min(t, 1), side); p.z += max(0, t - 1) * 9; p.y += .06 * math.sin(s * 40) * math.sin(t * 9) * side; V.append(p)
        for i in range(ns - 1):
            for j in range(nt - 1):
                s, t = S[i], j / nt
                hole = side < 0 and ((s - .22) / .11) ** 2 + ((t - .55) / .30) ** 2 + rng.normal(0, .16) < 1
                if hole or (side > 0 and ((s + .4) / .05) ** 2 + ((t - .4) / .2) ** 2 < 1): continue
                a = i * nt + j; q = (a, a + nt, a + nt + 1, a + 1); F.append(q if side > 0 else q[::-1])
        ob = raw('hull', V, F, 'plate', color=HULL, recalc=False)
        me = ob.data; col = me.color_attributes['Col']
        for l in me.loops:
            v = me.vertices[l.vertex_index].co; k = rng.random() * .3 + .5 * max(0, math.sin(v.x * 1.9) * math.sin(v.z * 2.3 + v.x)); w = 1. if v.z > 5.05 else 0
            c = np.array(HULL) * (1 - k) + np.array(RUST) * k; c = c * (1 - .6 * w) + np.array(DIRTY) * .6 * w; col.data[l.index].color = (*c, 1)
        for i, s in enumerate(np.linspace(-.84, .80, 34)):      # portholes; behind one of them there is still a light
            p = pt(s, .74, side); n = Vector((0, side, .12)).normalized()
            with at(p + n * .02, rx=-side * math.pi / 2 + .0):
                lit = side < 0 and i == 11
                lathe('port', [(.17, -.05), (.17, .05), (.12, .06)], 'plate', 12, color=DIRTY); lathe('portglass', [(.125, .03), (.001, .03)], 'glow' if lit else 'plate', 12, color=(1, .55, .2) if lit else (.01, .012, .015))
        for z, w in ((.30, .07), (.55, .07), (.86, .10)): tube('strake', [pt(s, z, side) + Vector((0, side * .03, 0)) for s in np.linspace(-.93, .95, 60)], w * .5, 'plate', 5, color=RUST)
    n = 60; P = [[(pt(s, 1, 1).x, y * beam(s) * .995, top(s) + .04 * (1 - y * y) - .03) for y in np.linspace(-1, 1, 9)] for s in np.linspace(-.985, .985, n)]
    surface('deck', P, 'plate', color=DECK, flip=False)
    # the name, twice on the bow
    for side in (1, -1):
        cu = bpy.data.curves.new('name', 'FONT'); cu.body = 'HALCYON'; cu.size = 1.15; cu.extrude = .03; cu.space_character = 1.25; cu.align_x = 'CENTER'
        t = bpy.data.objects.new('name', cu); bpy.context.scene.collection.objects.link(t)
        dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(t.evaluated_get(dg)); bpy.data.objects.remove(t)
        for v in me.vertices:                                    # wrap the letters round the plating
            x = 15.2 + v.co.x * (1 if side < 0 else -1); s = (x - 1.0) / L; q = pt(s, (4.2 + v.co.y) / top(s), side); v.co = Vector((q.x, q.y + side * (.05 + v.co.z), q.z))
        finish('name', me, 'plate', color=(.86, .80, .62))


def house():
    def block(x0, x1, w, z0, z1, windows=True):
        box('house', (x1 - x0, w * 2, z1 - z0), ((x0 + x1) / 2, 0, (z0 + z1) / 2), 'plate', .06, color=DIRTY); box('roof', (x1 - x0 + .7, w * 2 + .7, .12), ((x0 + x1) / 2, 0, z1 + .05), 'plate', .04, color=RUST)
        if not windows: return
        for side in (1, -1):
            for x in np.arange(x0 + .6, x1 - .4, 1.0): box('win', (.55, .06, .7), (x, side * w, (z0 + z1) / 2 + .15), 'plate', .02, color=(.015, .018, .022)); box('winf', (.68, .04, .08), (x, side * (w + .02), (z0 + z1) / 2 - .24), 'plate', .01, color=RUST)
    block(-9, 7.5, 2.4, 5.0, 7.3); block(-6.5, 5.5, 2.1, 7.35, 9.4); block(2.2, 5.2, 1.9, 9.45, 11.3)
    for side in (1, -1):
        for x in np.linspace(-9.3, 7.8, 13): cyl('col', (x, side * 3.1, 5.0), (x, side * 3.1, 7.35), .05, 'plate', 6, color=DIRTY)
        for z in (5.55, 6.0): tube('rail', [(x, side * 3.3 + .06 * math.sin(x * 3), z + .05 * math.sin(x * 2.1)) for x in np.linspace(-17, 14, 50)], .025, 'plate', 5, color=DIRTY)
        for x in np.linspace(-17, 14, 26): cyl('stan', (x, side * 3.3, 5.0), (x, side * 3.3, 6.0), .025, 'plate', 5, color=DIRTY)
    for x, tilt in ((-4.2, .05),):
        with at((x, 0, 9.4), ry=-tilt - .12, rx=.05):
            lathe('funnel', [(1.0, 0), (1.0, 4.6), (1.06, 4.65), (1.06, 4.9), (.92, 4.9), (.9, 3.4)], 'plate', 28, color=RUST); lathe('band', [(1.02, 3.0), (1.02, 3.9)], 'plate', 28, color=(.62, .50, .26))
            cyl('whistle', (1.1, 0, .3), (1.1, 0, 4.2), .06, 'plate', 8, color=DIRTY)
    with at((1.5, -5.6, .55), rz=.5, ry=math.pi / 2 - .12): lathe('funnel2', [(1.0, 0), (1.02, 2.2), (.98, 4.6), (1.06, 4.65), (1.06, 4.9), (.92, 4.9), (.9, .1)], 'plate', 28, color=RUST, scale=(.82, 1.1))
    cyl('mast', (12.2, 0, 5.4), (13.4, .3, 17.5), .17, 'plate', 10, r1=.09, color=DECK); cyl('mast', (-13.5, 0, 5.2), (-14.6, -.6, 11.0), .17, 'plate', 10, r1=.12, color=DECK); cyl('mast', (-14.6, -.6, 10.9), (-12.0, -5.6, 5.2), .11, 'plate', 8, r1=.06, color=DECK)
    cyl('yard', (13.0, -2.6, 13.6), (13.1, 2.8, 14.3), .07, 'plate', 6, color=DECK)
    for a, b, sag in (((13.4, .3, 17.4), (22.6, 0, 6.6), .5), ((13.4, .3, 17.4), (4.0, 0, 11.3), 1.4), ((13.2, .2, 15.5), (9.5, 3.2, 5.6), .3), ((13.2, .2, 15.5), (9.5, -3.2, 5.6), .3), ((13.2, .2, 15.5), (15.5, 3.0, 5.8), .3), ((-14.6, -.6, 10.9), (-5.2, 0, 13.2), 1.2)):
        a, b = Vector(a), Vector(b); tube('stay', [a.lerp(b, t) - Vector((0, 0, sag * 4 * t * (1 - t))) for t in np.linspace(0, 1, 14)], .03, 'plate', 5, color=DECK)
    for side, x, r in ((1, -3, 0), (1, 2, .1), (-1, -6, -.05), (-1, 1.5, .5)):       # lifeboats, one hanging by a single fall
        with at((x, side * 2.9, 8.2 - abs(r)), ry=r * .8):
            P = [[(q * 2.1, math.cos(a) * .62 * max(.02, 1 - abs(q) ** 2.6) ** .6, math.sin(a) * .55 * max(.05, 1 - abs(q) ** 3) ** .5) for a in np.linspace(-math.pi, 0, 9)] for q in np.linspace(-1, 1, 15)]
            surface('boat', P, 'plate', color=DIRTY, flip=True)
        for dx in (-1.5, 1.5): tube('davit', [(x + dx, side * 2.2, 7.4), (x + dx, side * 2.3, 9.2), (x + dx, side * 2.6, 9.6), (x + dx, side * 3.0, 9.4)], .06, 'plate', 6, color=DIRTY)
    for x in (9.4, 16.6, -11.4): box('hatch', (2.2, 2.6, .5), (x, 0, 5.5), 'plate', .06, color=DECK)
    for x, y in ((18.6, .8), (18.6, -.8)): lathe_at = at((x, y, 5.9)); lathe_at.__enter__(); lathe('winch', [(.3, 0), (.22, .2), (.22, .5), (.34, .6), (.001, .65)], 'plate', 12, color=RUST); lathe_at.__exit__(None, None, None)
    tube('chain', [(21.6, -1.2, 5.6), (22.4, -1.9, 3.4), (22.9, -2.6, 1.4), (23.6, -4.0, .4), (25.4, -7.0, .2)], .10, 'plate', 6, color=RUST)
    for i in range(46):                                         # what fell off
        a, r = rng.random() * TAU, rng.uniform(3, 9); box('bit', tuple(rng.uniform(.1, .9, 3) * (1, .6, .25)), (rng.uniform(-18, 20), math.copysign(rng.uniform(3.6, 9), rng.random() - .6), .1), 'plate', .02, rot=tuple(rng.uniform(-.5, .5, 3)), color=RUST)


def hotel():
    """Glass-and-steel domes on legs, joined by lit corridors."""
    STEEL = (.34, .40, .42); WARM = (1, .60, .26); COOL = (.45, .85, 1)
    def windows(r, z, n, size, tone, skip=.25, a0=0):
        for i in range(n):
            if rng.random() < skip: continue
            a = a0 + i / n * TAU; k = rng.uniform(.35, 1)
            with at((r * math.cos(a), r * math.sin(a), z), rz=a + math.pi / 2, rx=math.pi / 2):
                lathe('wf', [(size * 1.25, -.06), (size * 1.25, .08), (size, .10)], 'plate', 14, color=STEEL); lathe('w', [(size, .05), (.001, .05)], 'glow', 14, color=tuple(q * k for q in tone))
    def dome(x, y, r, h, tone, floors=1):
        with at((x, y, 0)):
            for a in np.linspace(0, TAU, 7)[:-1]: cyl('leg', (r * .75 * math.cos(a), r * .75 * math.sin(a), h + .2), (r * 1.1 * math.cos(a), r * 1.1 * math.sin(a), -1.5), .16, 'plate', 8, color=STEEL)
            H = 2.6 * floors
            lathe('drum', [(.4, h - .5), (r * .8, h - .3), (r, h), (r, h + H), (r * 1.05, h + H + .05), (r * 1.05, h + H + .3)] + [(r * math.cos(t), h + H + .3 + r * .62 * math.sin(t)) for t in np.linspace(.05, math.pi / 2 - .05, 9)], 'plate', 36, color=STEEL, sharp=30)
            for f in range(floors): windows(r + .0, h + 1.35 + 2.6 * f, int(r * 3.2), .42, tone)
            for i in range(10):
                a = i / 10 * TAU; tube('rib', [(r * 1.01 * math.cos(t) * math.cos(a), r * 1.01 * math.cos(t) * math.sin(a), h + H + .3 + r * .63 * math.sin(t)) for t in np.linspace(.0, math.pi / 2 - .1, 8)], .09, 'plate', 6, color=STEEL)
            lathe('cap', [(.5, h + H + .2 + r * .62), (.5, h + H + .7 + r * .62), (.001, h + H + .8 + r * .62)], 'glow', 14, color=tuple(.6 * q for q in tone))
    def corridor(a, b):
        a, b = Vector(a), Vector(b); n = max(3, int((b - a).length / 2.2)); d = (b - a).normalized(); s = Vector((-d.y, d.x, 0)).normalized()
        cyl('cor', a, b, .95, 'plate', 16, color=STEEL)
        for i in range(n):
            p = a.lerp(b, (i + .5) / n); q = a.lerp(b, i / n); cyl('ring', q - d * .14, q + d * .14, 1.08, 'plate', 16, color=STEEL); cyl('prop', q - Vector((0, 0, .8)), (q.x, q.y, -1.8), .12, 'plate', 6, color=STEEL)
            for side in (1, -1): box('cw', (1.1, .06, .42), p + s * side * .945 + Vector((0, 0, .16)), 'glow', .02, rot=(0, 0, math.atan2(d.y, d.x)), color=tuple(q * .8 for q in WARM))
    dome(0, 0, 5.2, 3.2, WARM, 2); dome(12.5, 5.5, 3.6, 2.6, COOL); dome(-11.5, 3.5, 4.0, 2.4, WARM); dome(4.5, 14.5, 3.2, 3.4, WARM, 2); dome(-6.5, 13.5, 2.8, 4.8, COOL); dome(17.5, -5.5, 2.6, 2.2, WARM)
    for a, b in (((4.6, 2, 4.4), (9.3, 4.1, 4.0)), ((-4.9, 1.4, 4.4), (-7.9, 2.6, 3.8)), ((1.6, 4.9, 4.4), (3.6, 11.6, 4.6)), ((-2.6, 4.6, 4.8), (-5.4, 11.0, 6.0)), ((13.6, 2.2, 3.8), (16.4, -3.2, 3.4)), ((4.0, -3.4, 4.2), (12.0, -13.0, 2.2))): corridor(a, b)
    cyl('aerial', (0, 0, 12), (0, 0, 17.5), .07, 'plate', 6, color=STEEL); ball('beacon', .26, (0, 0, 17.6), 'glow', 12, color=(1, .12, .06))


for name, parts in (('wreck', (hull, house)), ('hotel', (hotel,))):
    reset()
    for f in parts: f()
    bpy.ops.object.select_all(action='DESELECT')
    for o in kit.objects:
        o.select_set(True); o.data.uv_layers.remove(o.data.uv_layers['Light']); o.data.uv_layers.remove(o.data.uv_layers['Tex'])
    bpy.context.view_layer.objects.active = kit.objects[0]; bpy.ops.object.join()
    bpy.ops.export_scene.gltf(filepath=f'{sys.argv[1]}/{name}.glb', use_selection=True, export_format='GLB', export_image_format='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False, export_yup=True)
    print(name, sum(len(p.vertices) - 2 for p in bpy.context.view_layer.objects.active.data.polygons), 'triangles')
