"""Bedding from cloth simulation. Results are cached, so a rebuild is quick."""
import os, hashlib
import bpy, bmesh
import numpy as np

CACHE = os.path.join(os.path.dirname(__file__), '../../.scratch/cloth')


def _grid(name, w, h, nx, ny, z):
    xs, ys = np.meshgrid(np.linspace(-w / 2, w / 2, nx), np.linspace(-h / 2, h / 2, ny))
    v = np.stack([xs.ravel(), ys.ravel(), np.full(xs.size, z)], 1)
    f = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], f); me.update()
    return me


def _run(me, frames, setup, colliders=(), friction=8):
    sc = bpy.context.scene
    ob = bpy.data.objects.new('sim', me); sc.collection.objects.link(ob)
    cols = []
    for cme, thick in colliders:
        c = bpy.data.objects.new('col', cme); sc.collection.objects.link(c)
        c.modifiers.new('c', 'COLLISION'); c.collision.thickness_outer = thick; c.collision.cloth_friction = friction
        cols.append(c)
    m = ob.modifiers.new('cloth', 'CLOTH'); setup(ob, m.settings, m.collision_settings)
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    sc.frame_start = 1; sc.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    e = ob.evaluated_get(dg).to_mesh()
    v = np.empty(len(e.vertices) * 3); e.vertices.foreach_get('co', v)
    for o in [ob, *cols]: bpy.data.objects.remove(o)
    sc.frame_set(1)
    return v.reshape(-1, 3)


def cached(fn):
    def go(*a):
        os.makedirs(CACHE, exist_ok=True)
        key = hashlib.md5((fn.__name__ + repr(a) + open(__file__).read()).encode()).hexdigest()[:10]
        p = f'{CACHE}/{fn.__name__}-{key}.npy'
        if not os.path.exists(p): np.save(p, fn(*a)); print('simulated', fn.__name__)
        return np.load(p)
    return go


def _boxes(boxes):
    bm = bmesh.new()
    for (x0, x1, y0, y1, z0, z1, r) in boxes:
        t = bmesh.new(); bmesh.ops.create_cube(t, size=1)
        for v in t.verts:
            v.co = ((x0 + x1) / 2 + v.co.x * (x1 - x0), (y0 + y1) / 2 + v.co.y * (y1 - y0), (z0 + z1) / 2 + v.co.z * (z1 - z0))
        bmesh.ops.bevel(t, geom=t.edges[:], offset=r, segments=5, affect='EDGES', profile=.5)
        me = bpy.data.meshes.new('t'); t.to_mesh(me); bm.from_mesh(me); t.free()
    me = bpy.data.meshes.new('boxes'); bm.to_mesh(me); bm.free(); return me


BED = [(-.80, .80, .06, 2.08, .40, .66, .06), (-.86, .86, .0, 2.14, .0, .50, .015), (-3, 3, -1, 4, -.5, 0, .01)]


@cached
def duvet(w, h, nx, ny, cy, stiff, bend, friction, frames):
    """Falls flat onto the mattress from just above it, so it hangs evenly on both sides."""
    me = _grid('duvet', w, h, nx, ny, .69)
    rng = np.random.default_rng(4)
    for v in me.vertices:
        v.co.y += cy; v.co.z += float(rng.normal(0, .003)) + .02 * np.sin(v.co.x * 7 + v.co.y * 3) * np.sin(v.co.y * 9)
    def setup(ob, s, c):
        g = ob.vertex_groups.new(name='tucked')       # the head end stays where it was laid
        g.add([v.index for v in me.vertices if v.index < nx * 3 and abs(v.co.x) < .74], 1, 'REPLACE'); s.vertex_group_mass = 'tucked'
        s.quality = 7; s.mass = .5; s.tension_stiffness = s.compression_stiffness = stiff; s.shear_stiffness = stiff / 2
        s.bending_stiffness = bend; s.air_damping = 1; s.shrink_min = -.03
        c.collision_quality = 3; c.distance_min = .012; c.use_self_collision = True; c.self_distance_min = .01; c.friction = friction
    return _run(me, frames, setup, [(_boxes(BED), .012)], friction)


@cached
def blanket(w, h, nx, ny, cy, under):
    dv = duvet(*under)
    nxu, nyu = under[2], under[3]
    f = [(j * nxu + i, j * nxu + i + 1, (j + 1) * nxu + i + 1, (j + 1) * nxu + i) for j in range(nyu - 1) for i in range(nxu - 1)]
    u = bpy.data.meshes.new('under'); u.from_pydata((dv + (0, 0, .02)).tolist(), [], f); u.update()
    me = _grid('blanket', w, h, nx, ny, .80)
    a = .04
    for v in me.vertices:
        x, y = v.co.x, v.co.y
        v.co.x, v.co.y = x * np.cos(a) - y * np.sin(a), x * np.sin(a) + y * np.cos(a) + cy
    def setup(ob, s, c):
        s.quality = 7; s.mass = .5; s.tension_stiffness = s.compression_stiffness = 15; s.shear_stiffness = 8
        s.bending_stiffness = .5; s.air_damping = 1; s.shrink_min = -.01
        c.collision_quality = 3; c.distance_min = .012; c.use_self_collision = False; c.friction = 10
    return _run(me, 40, setup, [(_boxes(BED), .012), (u, .02)], 10)


@cached
def pillow(w, h, nx, ny):
    """Two sheets sewn at the rim and blown up."""
    a = _grid('p', w, h, nx, ny, .012); n = nx * ny
    v = np.array([p.co[:] for p in a.vertices]); q = v.copy(); q[:, 2] = -.012
    f = [tuple(p.vertices) for p in a.polygons]
    rim = [i for i in range(nx)] + [j * nx + nx - 1 for j in range(1, ny)] + [(ny - 1) * nx + i for i in range(nx - 2, -1, -1)] + [j * nx for j in range(ny - 2, 0, -1)]
    f += [tuple(i + n for i in reversed(p)) for p in f] + [(rim[i], rim[i] + n, rim[(i + 1) % len(rim)] + n, rim[(i + 1) % len(rim)]) for i in range(len(rim))]
    allv = np.concatenate([v, q]); allv += np.random.default_rng(2).normal(0, .002, allv.shape)
    me = bpy.data.meshes.new('p'); me.from_pydata(allv.tolist(), [], f); me.update()
    np.save(f'{CACHE}/pillow_faces.npy', np.array(f))
    def setup(ob, s, c):
        s.quality = 6; s.mass = .2; s.tension_stiffness = s.compression_stiffness = 18; s.shear_stiffness = 8; s.bending_stiffness = .3
        s.use_pressure = True; s.uniform_pressure_force = 5.5; s.effector_weights.gravity = .0; s.air_damping = 4
        c.use_self_collision = False
    return _run(me, 36, setup)
