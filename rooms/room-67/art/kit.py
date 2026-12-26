"""Small modelling kit shared by the Blender scripts. Everything in the room is built from these."""
import bpy, bmesh, math, random
import numpy as np
from mathutils import Vector, Matrix, noise

TAU = math.tau

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'METAL'
    sc.cycles.device = 'GPU'
    return sc

def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)

_mats = {}
MATS = {}   # name -> definition, exported for the browser

def mat(name, color='#ffffff', rough=.7, metal=0., tex=None, tile=1., emit=None, emit_strength=0., **extra):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*srgb(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if tex:
        img = nt.nodes.new('ShaderNodeTexImage')
        img.image = bpy.data.images.load(tex['path'], check_existing=True)
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'
        nt.links.new(uv.outputs[0], img.inputs[0])
        nt.links.new(img.outputs[0], b.inputs['Base Color'])
    if emit:
        b.inputs['Emission Color'].default_value = (*srgb(emit), 1)
        b.inputs['Emission Strength'].default_value = emit_strength
    MATS[name] = dict(color=color, rough=rough, metal=metal, tex=tex and tex['name'], tile=tile, emit=emit, **extra)
    _mats[name] = m
    m['tile'] = tile
    return m

def obj_from(bm, name, material, smooth=False, uv='box'):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if material:
        me.materials.append(material)
    if smooth:
        me.shade_smooth()
        if smooth is not True:
            me.set_sharp_from_angle(angle=math.radians(smooth))
    if uv == 'box':
        box_uv(o, material['tile'] if material else 1)
    return o

def box_uv(o, tile=1., offset=(0, 0)):
    """World-scale box projection: one texture repeat every `tile` metres."""
    me = o.data
    uv = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        n = p.normal; a = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co
            u, v = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[a]
            uv.data[li].uv = (u / tile + offset[0], v / tile + offset[1])

def box(name, size, loc=(0, 0, 0), m=None, bevel=0., seg=2, rot=(0, 0, 0), uv='box'):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * .49), segments=seg, profile=.6, affect='EDGES')
    o = obj_from(bm, name, m, smooth=40 if bevel else False, uv=uv)
    return place(o, loc, rot)

def place(o, loc=(0, 0, 0), rot=(0, 0, 0), scale=None):
    from mathutils import Euler
    M = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4()
    if scale is not None:
        M = M @ Matrix.Diagonal((*scale, 1))
    o.data.transform(M)
    if M.determinant() < 0: o.data.flip_normals()
    o.data.update()
    return o

def lathe(name, profile, m, seg=48, loc=(0, 0, 0), rot=(0, 0, 0), smooth=35, uv_repeat=(1, 1)):
    """Spin a list of (radius, z) around Z. UV: u around, v along the profile."""
    # Faces look to the right of the profile. A closed outline drawn the other way round would be inside out.
    if profile[0][0] < 1e-6 and profile[-1][0] < 1e-6 and sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(profile, profile[1:])) < 0: profile = profile[::-1]
    bm = bmesh.new(); L = bm.loops.layers.uv.new('UVMap')
    d = [0.]
    for a, b in zip(profile, profile[1:]): d.append(d[-1] + math.dist(a, b))
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((r * math.cos(i / seg * TAU), r * math.sin(i / seg * TAU), z)) for i in range(seg)] if r > 1e-6 else [bm.verts.new((0, 0, z))] * seg)
    for k in range(len(profile) - 1):
        for i in range(seg):
            j = (i + 1) % seg
            vs = [rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]]
            uvs = [(i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)]
            out = [];
            for v, u in zip(vs, uvs):
                if v not in [x[0] for x in out]: out.append((v, u))
            if len(out) < 3: continue
            f = bm.faces.new([x[0] for x in out])
            for lp, (_, u) in zip(f.loops, out): lp[L].uv = (u[0] / seg * uv_repeat[0], d[u[1]] / d[-1] * uv_repeat[1])
    o = obj_from(bm, name, m, smooth=smooth, uv=None)
    return place(o, loc, rot)

def cyl(name, r, h, m, loc=(0, 0, 0), seg=32, bevel=.0, rot=(0, 0, 0), r2=None):
    r2 = r if r2 is None else r2
    b = bevel
    prof = [(0, 0), (r - b, 0), (r, b), (r2, h - b), (r2 - b, h), (0, h)] if b else [(0, 0), (r, 0), (r2, h), (0, h)]
    o = lathe(name, prof, m, seg, (0, 0, 0))
    box_uv(o, m['tile'] if m else 1)
    return place(o, loc, rot)

def sphere(name, r, m, loc=(0, 0, 0), seg=24, rings=16, scale=(1, 1, 1), rot=(0, 0, 0)):
    prof = [(r * math.sin(i / rings * math.pi), -r * math.cos(i / rings * math.pi)) for i in range(rings + 1)]
    prof[0] = (0, -r); prof[-1] = (0, r)
    return place(lathe(name, prof, m, seg, smooth=True), loc, rot, scale)

def tube(name, pts, r, m, seg=8, closed=False, caps=True):
    pts = [Vector(p) for p in pts]; n = len(pts)
    bm = bmesh.new(); L = bm.loops.layers.uv.new('UVMap')
    rad = r if callable(r) else (lambda t: r)
    prev = None; rings = []; s = 0; ss = []
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i > 0 else p
        b = pts[(i + 1) % n] if closed or i < n - 1 else p
        t = (b - a).normalized()
        if prev is None:
            u = t.orthogonal().normalized()
        else:
            u = (prev - t * prev.dot(t)).normalized()
        prev = u; w = t.cross(u)
        q = rad(i / max(1, n - 1))
        rings.append([bm.verts.new(p + (u * math.cos(k / seg * TAU) + w * math.sin(k / seg * TAU)) * q) for k in range(seg)])
        if i: s += (p - pts[i - 1]).length
        ss.append(s)
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        for k in range(seg):
            k2 = (k + 1) % seg
            f = bm.faces.new((rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]))
            sj = ss[j] if j else s
            for lp, u in zip(f.loops, ((k, ss[i]), (k + 1, ss[i]), (k + 1, sj), (k, sj))): lp[L].uv = (u[0] / seg, u[1])
    if caps and not closed:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    return obj_from(bm, name, m, smooth=50, uv=None)

def poly(name, pts, faces, m, uvs=None, smooth=False):
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in pts]
    L = bm.loops.layers.uv.new('UVMap')
    for f in faces:
        fc = bm.faces.new([vs[i] for i in f])
        if uvs:
            for lp, i in zip(fc.loops, f): lp[L].uv = uvs[i]
    o = obj_from(bm, name, m, smooth, uv=None)
    if not uvs: box_uv(o, m['tile'])
    return o

def prism(name, outline, depth, m, bevel=0., loc=(0, 0, 0), rot=(0, 0, 0), seg=1):
    """Extrude a 2D outline (x, y) upwards by depth."""
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, 0)) for x, y in outline]
    f = bm.faces.new(lo)
    if f.normal.z > 0 or sum((a[0]*b[1]-b[0]*a[1]) for a, b in zip(outline, outline[1:]+outline[:1])) > 0: f.normal_flip()
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, 0, depth), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        es = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
        bmesh.ops.bevel(bm, geom=es, offset=bevel, segments=seg, affect='EDGES')
    o = obj_from(bm, name, m, smooth=35)
    return place(o, loc, rot)

def quad(name, size, m, loc=(0, 0, 0), rot=(0, 0, 0), uv=((0, 0), (1, 1))):
    """Upright picture plane facing -Y, full texture."""
    w, h = size[0] / 2, size[1] / 2
    (u0, v0), (u1, v1) = uv
    o = poly(name, [(-w, 0, -h), (w, 0, -h), (w, 0, h), (-w, 0, h)], [(0, 1, 2, 3)], m, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    return place(o, loc, rot)

def join(objs, name):
    objs = [o for o in objs if o]
    with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.join()
    objs[0].name = name; objs[0].data.name = name
    return objs[0]

def point(name, loc, color, power, radius=.05):
    l = bpy.data.lights.new(name, 'POINT'); l.energy = power; l.color = srgb(color); l.shadow_soft_size = radius
    o = bpy.data.objects.new(name, l); o.location = loc
    bpy.context.scene.collection.objects.link(o); return o

def area(name, loc, look, size, color, power):
    l = bpy.data.lights.new(name, 'AREA'); l.energy = power; l.color = srgb(color)
    l.shape = 'RECTANGLE'; l.size, l.size_y = size
    o = bpy.data.objects.new(name, l); o.location = loc
    o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(o); return o

def world(color=(0, 0, 0), strength=1.):
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (*color, 1); bg.inputs[1].default_value = strength
    return w

def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * img.channels, np.float32); img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], img.channels)[::-1]

def save_hdr(rgb, path, limit, quality=90):
    """8-bit WebP holding sqrt(linear / limit), dithered. The browser squares it again."""
    from PIL import Image
    v = np.sqrt(np.clip(rgb[..., :3] / limit, 0, 1)) * 255
    v += np.random.default_rng(1).uniform(-.5, .5, v.shape[:2])[..., None]
    Image.fromarray(np.clip(v + .5, 0, 255).astype(np.uint8)).save(path, quality=quality, method=5)
