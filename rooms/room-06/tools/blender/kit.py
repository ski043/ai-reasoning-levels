"""Small modelling kit on top of bpy: every helper builds a mesh, gives it
texture UVs in metres, and moves it by the current placement."""
import math, random
from contextlib import contextmanager
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector

TAU = math.tau
_stack = [Matrix.Identity(4)]
_mats = {}
objects = []
rng = random.Random(1911)

ALBEDO = {  # linear colours, only used for light bouncing around in the bake
    'wood': (.16, .065, .03), 'floor': (.15, .085, .05), 'green': (.03, .085, .065),
    'iron': (.03, .032, .035), 'brass': (.5, .33, .13), 'leather': (.13, .035, .02),
    'linen': (.62, .58, .5), 'wool': (.28, .03, .025), 'rug': (.09, .06, .07),
    'dome': (.02, .035, .075), 'paper': (.6, .5, .36), 'cloth': (.5, .5, .5),
    'leather2': (.8, .8, .8), 'page': (.62, .54, .4), 'chart': (.5, .43, .3), 'enamel': (.8, .8, .8), 'paint': (.85, .85, .85), 'copper': (.5, .2, .1), 'oilskin': (.6, .6, .6), 'record': (.02, .02, .02), 'corridor': (.4, .2, .1), 'ember': (1, 1, 1), 'glass': (.9, .9, .9),
    'dial_gauge': (.6, .55, .45), 'dial_clock': (.6, .55, .45), 'dial_depth': (.6, .55, .45),
    'marble': (.6, .58, .54), 'crust': (.2, .19, .17), 'red': (.3, .03, .02), 'glow': (.8, .8, .8),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objects.clear(); _mats.clear(); _stack[:] = [Matrix.Identity(4)]


def mat(name):
    if name not in _mats:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        c = ALBEDO.get(name.split('.')[0], (.3, .3, .3))
        col = m.node_tree.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'Col'
        mix = m.node_tree.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1
        mix.inputs[6].default_value = (*c, 1)
        m.node_tree.links.new(col.outputs['Color'], mix.inputs[7])
        m.node_tree.links.new(mix.outputs[2], b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = .45 if name in ('brass', 'wood', 'leather') else .75
        b.inputs['Metallic'].default_value = 1 if name == 'brass' else 0
        _mats[name] = m
    return _mats[name]


@contextmanager
def at(loc=(0, 0, 0), rz=0., rx=0., ry=0., s=1.):
    m = Matrix.Translation(loc) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Scale(s, 4)
    _stack.append(_stack[-1] @ m)
    try:
        yield
    finally:
        _stack.pop()


def polar(r, deg, z=0.):
    a = math.radians(deg)
    return (r * math.cos(a), r * math.sin(a), z)


@contextmanager
def facing(r, deg, z=0., turn=0.):
    """A place at radius r. Local +Y points to the middle of the room."""
    with at(polar(r, deg, z), rz=math.radians(deg + 90 + turn)):
        yield


def finish(name, me, material, color=(1, 1, 1), sharp=35, uv='box', grain=0, keep_uv=False, light='smart', group='room', recalc=True, dyn=False):
    bm = bmesh.new(); bm.from_mesh(me)
    if recalc and light != 'param': bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if not keep_uv:
        lay = bm.loops.layers.uv.get('Tex') or bm.loops.layers.uv.new('Tex')
        off = (rng.random() * 7, rng.random() * 7)
        for f in bm.faces:
            n = f.normal
            k = max(range(3), key=lambda i: abs(n[i]))
            axes = [i for i in range(3) if i != k]
            if grain in axes and axes[0] != grain:
                axes.reverse()
            for l in f.loops:
                l[lay].uv = (l.vert.co[axes[0]] + off[0], l.vert.co[axes[1]] + off[1])
    bm.to_mesh(me); bm.free()
    if 'Col' not in me.color_attributes:
        a = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        a.data.foreach_set('color', np.tile(np.array([*color, 1.], 'f'), len(me.loops)))
    if 'Light' not in me.uv_layers:
        me.uv_layers.new(name='Light')
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(sharp))
    me.materials.clear(); me.materials.append(mat(material))
    ob = bpy.data.objects.new(name, me)
    if dyn:                       # moves at run time: keeps its own origin and axes
        ob.matrix_world = _stack[-1]; group = 'dyn'
    else:
        me.transform(_stack[-1])
    ob['light'] = light; ob['group'] = group
    bpy.context.scene.collection.objects.link(ob)
    objects.append(ob)
    return ob


def raw(name, verts, faces, material, **k):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    return finish(name, me, material, **k)


def surface(name, P, material, wrap_u=False, wrap_v=False, uvs=None, flip=False, **k):
    """A grid of points P[v][u] turned into a skin. The light UV is the grid itself."""
    P = np.asarray(P, float); nv, nu = P.shape[:2]
    faces, cu = [], []
    for v in range(nv if wrap_v else nv - 1):
        for u in range(nu if wrap_u else nu - 1):
            q = [(v, u), (v, u + 1), (v + 1, u + 1), (v + 1, u)]
            if flip: q.reverse()
            faces.append([(a % nv) * nu + (b % nu) for a, b in q]); cu.append(q)
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in P.reshape(-1, 3)], [], faces); me.update()
    # distances along both directions, averaged, so UVs are in metres
    Pu = np.concatenate([P, P[:, :1]], 1) if wrap_u else P
    Pv = np.concatenate([P, P[:1]], 0) if wrap_v else P
    du = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Pu, axis=1), axis=2).max(0))])
    dv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Pv, axis=0), axis=2).mean(1))])
    tex = me.uv_layers.new(name='Tex'); li = me.uv_layers.new(name='Light')
    off = (rng.random() * 7, rng.random() * 7) if uvs is None else (0, 0)
    i = 0; LONG = 3.            # long strips are cut up, or they would dictate the size of the whole light map
    for q in cu:
        a, b = int(du[min(c[1] for c in q)] // LONG), int(dv[min(c[0] for c in q)] // LONG)
        for (v, u) in q:
            li.data[i].uv = (du[u] + a * .5, dv[v] + b * .5)
            tex.data[i].uv = (du[u] + off[0], dv[v] + off[1]) if uvs is None else uvs(P[v % nv, u % nu], du[u], dv[v])
            i += 1
    k.setdefault('sharp', 40)
    return finish(name, me, material, keep_uv=True, light='param', **k)


def lathe(name, profile, material, seg=48, a0=0., a1=360., scale=(1, 1), **k):
    """profile: (radius, z) from bottom to top along the outside."""
    full = abs(a1 - a0) >= 360
    n = seg if full else seg + 1
    A = np.radians(np.linspace(a0, a1, seg + 1))[:n]
    P = [[(r * math.cos(a) * scale[0], r * math.sin(a) * scale[1], z) for a in A] for r, z in profile]
    return surface(name, P, material, wrap_u=full, **k)


def smooth_profile(pts, n=6):
    """Catmull-Rom through the points: soft turned shapes from a few numbers."""
    p = [np.array(x, float) for x in pts]; p = [2 * p[0] - p[1]] + p + [2 * p[-1] - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            a, b, c, d = p[i - 1:i + 3]
            out.append(.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3))
    out.append(p[-2])
    return [tuple(x) for x in out]


def tube(name, pts, radius, material, seg=12, closed=False, caps=True, squash=1., **k):
    pts = [Vector(p) for p in pts]; n = len(pts)
    rad = radius if callable(radius) else (lambda t: radius)
    tang = []
    for i in range(n):
        a = pts[(i - 1) % n] if closed or i else pts[0]
        b = pts[(i + 1) % n] if closed or i < n - 1 else pts[-1]
        tang.append((b - a).normalized())
    ref = Vector((0, 0, 1)) if abs(tang[0].z) < .9 else Vector((1, 0, 0))
    nrm = (ref - tang[0] * ref.dot(tang[0])).normalized()
    P = []
    for i in range(n):
        nrm = (nrm - tang[i] * nrm.dot(tang[i])).normalized()
        bi = tang[i].cross(nrm); r = rad(i / max(1, n - 1))
        P.append([pts[i] + (nrm * math.cos(a) * squash + bi * math.sin(a)) * r for a in np.linspace(0, TAU, seg, endpoint=False)])
    if caps and not closed:
        P = [[pts[0]] * seg] + P + [[pts[-1]] * seg]
    return surface(name, P, material, wrap_u=True, wrap_v=closed, **k)


def cyl(name, p0, p1, r, material, seg=16, r1=None, **k):
    r1 = r if r1 is None else r1
    p0, p1 = Vector(p0), Vector(p1)
    b = min(.004, r * .3); L = (p1 - p0).length; d = (p1 - p0).normalized()
    pts = [p0, p0 + d * .0001, p0 + d * b, p1 - d * b, p1 - d * .0001, p1]
    rr = [0, r - b, r, r1, r1 - b, 0]
    ref = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((1, 0, 0))
    n = (ref - d * ref.dot(d)).normalized(); bi = d.cross(n)
    P = [[pts[i] + (n * math.cos(a) + bi * math.sin(a)) * rr[i] for a in np.linspace(0, TAU, seg, endpoint=False)] for i in range(6)]
    return surface(name, P, material, wrap_u=True, **k)


def box(name, size, loc, material, bevel=.006, rot=(0, 0, 0), segs=2, taper=None, **k):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        s = 1 if taper is None or v.co.z < 0 else taper
        v.co = Vector((v.co.x * size[0] * s, v.co.y * size[1] * s, v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * .45), segments=segs, affect='EDGES', profile=.5)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    with at(loc, rz=rot[2], rx=rot[0], ry=rot[1]):
        return finish(name, me, material, grain=max(range(3), key=lambda i: size[i]), **k)


def arc_box(name, r0, r1, a0, a1, z0, z1, material, bevel=.006, seg=None, **k):
    """A box bent around the middle of the room. Angles in degrees."""
    seg = seg or max(1, round(abs(a1 - a0) / 3))
    b = bevel
    sec = [(r1, z0), (r0 + b, z0), (r0, z0 + b), (r0, z1 - b), (r0 + b, z1), (r1 - b, z1), (r1, z1 - b), (r1, z0)]
    A = np.radians(np.linspace(a0, a1, seg + 1))
    P = [[(r * math.cos(a), r * math.sin(a), z) for a in A] for r, z in sec]
    ob = surface(name, P, material, flip=True, **k)
    for a, fl in ((A[0], True), (A[-1], False)):
        v = [(r * math.cos(a), r * math.sin(a), z) for r, z in sec[:-1]]
        raw(name + '_end', v, [list(range(7))[::-1] if fl else list(range(7))], material, recalc=False, **{x: y for x, y in k.items() if x in ('color', 'group')})
    return ob


def ball(name, r, loc, material, seg=24, squash=1., **k):
    prof = [(r * math.sin(t), -r * squash * math.cos(t)) for t in np.linspace(0, math.pi, seg // 2 + 1)]
    with at(loc):
        return lathe(name, prof, material, seg, **k)


def subdiv(ob, levels):
    m = ob.modifiers.new('s', 'SUBSURF'); m.levels = m.render_levels = levels
    apply(ob)


def apply(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear(); ob.data = me


def helix(r, a0, a1, z0, z1, n=24):
    return [polar(r, a0 + (a1 - a0) * t, z0 + (z1 - z0) * t) for t in np.linspace(0, 1, n)]
