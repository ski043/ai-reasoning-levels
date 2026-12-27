"""Small modelling kit on top of bpy.

Everything is modelled directly in the coordinates of the web page (metres, Y up, the guest looks
towards -Z), and exported without axis conversion. Surfaces get real-world UVs in metres, so that one
tiling texture fits everything.
"""
import hashlib
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

OBJECTS = []  # every finished object, in order of creation


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    OBJECTS.clear()
    bpy.context.scene.gravity = (0, -9.81, 0)


# ------------------------------------------------------------------ objects

def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def new_object(name, mesh, mat, smooth=True, keep_param_uv=False, **tags):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if not mesh.materials:
        mesh.materials.append(material(mat))
    mesh.shade_smooth() if smooth else mesh.shade_flat()
    obj["param_uv"] = keep_param_uv
    for k, v in tags.items():
        obj[k] = v
    OBJECTS.append(obj)
    return obj


def from_pydata(name, verts, faces, mat, uvs=None, smooth=True, **tags):
    """uvs: one (u, v) per vertex, in metres."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    mesh.validate()
    if uvs is not None:
        layer = mesh.uv_layers.new(name="UVMap")
        idx = np.empty(len(mesh.loops), int)
        mesh.loops.foreach_get("vertex_index", idx)
        layer.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32)[idx].ravel())
    obj = new_object(name, mesh, mat, smooth, keep_param_uv=uvs is not None, **tags)
    if uvs is None:
        box_uv(obj)
    return obj


def box_uv(obj, grain="x"):
    """Project UVs from the main axis of every face. U runs along the wood grain."""
    mesh = obj.data
    layer = mesh.uv_layers.get("UVMap") or mesh.uv_layers.new(name="UVMap")
    g = "xyz".index(grain)
    off = sum(map(ord, obj.name)) % 97 / 97.0
    for poly in mesh.polygons:
        n = [abs(c) for c in poly.normal]
        axis = n.index(max(n))
        rest = [a for a in (0, 1, 2) if a != axis]
        if g in rest:
            rest.remove(g)
            u, v = g, rest[0]
        else:
            u, v = (0, 1) if axis == 2 else (2, 1) if axis == 0 else (0, 2)
        for li in poly.loop_indices:
            co = mesh.vertices[mesh.loops[li].vertex_index].co
            layer.data[li].uv = (co[u] + off, co[v] + off * 0.37)


def weighted_normals(obj):
    m = obj.modifiers.new("wn", "WEIGHTED_NORMAL")
    m.keep_sharp = True
    apply_modifiers(obj)


def apply_modifiers(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    old = obj.data
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    obj.modifiers.clear()
    obj.data = mesh
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def move(obj, x=0, y=0, z=0, ry=0, rx=0, rz=0, scale=1.0):
    """Bake a placement into the mesh: scale, rotate (about its own origin), then translate."""
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Scale(scale, 4)
    obj.data.transform(m)
    obj.data.update()
    return obj


def group(objs, **placement):
    for o in objs:
        move(o, **placement)
    return objs


# ------------------------------------------------------------------ solids

def box(name, size, centre, mat, bevel=0.004, segments=2, grain=None, **tags):
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    b = min(bevel, 0.45 * min(size))
    if b > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=segments, profile=0.6, affect="EDGES", clamp_overlap=True)
    bmesh.ops.translate(bm, vec=centre, verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = new_object(name, mesh, mat, **tags)
    if grain is None:
        grain = "xyz"[int(np.argmax(size))]
    box_uv(obj, grain)
    if b > 0:
        weighted_normals(obj)
    return obj


def turned(profile, steps=5):
    """Lets the lathe run softly through the points of a profile. Points next to a flat face stay crisp."""
    p = [np.array(q, float) for q in profile]
    flat = [abs(a[1] - b[1]) < 1e-6 for a, b in zip(p, p[1:])]
    out = [p[0]]
    for i in range(len(p) - 1):
        a, b = p[i], p[i + 1]
        if flat[i]:
            out.append(b)
            continue
        before = p[i - 1] if i > 0 and not flat[i - 1] else a
        after = p[i + 2] if i + 2 < len(p) and not flat[i + 1] else b
        length = np.linalg.norm(b - a)
        ta, tb = b - before, after - a
        ta, tb = ta / np.linalg.norm(ta) * length, tb / np.linalg.norm(tb) * length
        for t in np.linspace(0, 1, steps + 1)[1:]:
            q = (2 * t**3 - 3 * t**2 + 1) * a + (t**3 - 2 * t**2 + t) * ta + (3 * t**2 - 2 * t**3) * b + (t**3 - t**2) * tb
            out.append(np.array([max(q[0], 0.0), q[1]]))
    return out


def lathe(name, profile, mat, segments=32, centre=(0, 0, 0), axis="y", smooth_angle=None, soft=False, **tags):
    """profile: list of (radius, height) from bottom to top (outside to the right)."""
    prof = np.array(turned(profile) if soft else profile, float)
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    rmax = max(prof[:, 0].max(), 1e-4)
    verts, uvs, faces = [], [], []
    for s in range(segments + 1):
        a = 2 * math.pi * s / segments
        for (r, h), l in zip(prof, length):
            verts.append((r * math.cos(a), h, -r * math.sin(a)))
            uvs.append((s / segments * 2 * math.pi * rmax, l))
    k = len(prof)
    for s in range(segments):
        for i in range(k - 1):
            a, b = s * k + i, (s + 1) * k + i
            faces.append((a, b, b + 1, a + 1))
    if axis == "z":
        verts = [(x, -z, y) for x, y, z in verts]
    elif axis == "x":
        verts = [(y, -x, z) for x, y, z in verts]
    verts = [tuple(np.add(v, centre)) for v in verts]
    obj = from_pydata(name, verts, faces, mat, uvs, **tags)
    clean(obj, smooth_angle)
    return obj


def clean(obj, smooth_angle=None):
    """Remove collapsed faces (poles) and split sharp edges for shading."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges[:])
    bm.normal_update()
    limit = math.radians(smooth_angle if smooth_angle else 38)
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > limit:
            e.smooth = False
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.shade_smooth()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > limit)
    bm.to_mesh(obj.data)
    bm.free()


def surface(name, fn, nu, nv, mat, closed_u=False, thickness=0, flip=False, **tags):
    """Grid surface from fn(u, v) -> (x, y, z), u and v in 0..1. UVs follow the measured lengths."""
    pts = np.array([[fn(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)], float)
    du = np.linalg.norm(np.diff(pts, axis=1), axis=2).mean(0)
    dv = np.linalg.norm(np.diff(pts, axis=0), axis=2).mean(1)
    lu, lv = np.concatenate([[0], np.cumsum(du)]), np.concatenate([[0], np.cumsum(dv)])
    uvs = [(lu[i], lv[j]) for j in range(nv + 1) for i in range(nu + 1)]
    faces = []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            f = (a, a + 1, a + nu + 2, a + nu + 1)
            faces.append(f[::-1] if flip else f)
    obj = from_pydata(name, pts.reshape(-1, 3), faces, mat, uvs, **tags)
    if thickness:
        m = obj.modifiers.new("t", "SOLIDIFY")
        m.thickness = thickness
        m.offset = 0
        apply_modifiers(obj)
    return obj


def tube(name, path, radius, mat, sides=10, closed=False, caps=True, taper=None, **tags):
    """Round tube along a list of points; taper: fn(t) -> factor."""
    p = np.array(path, float)
    n = len(p)
    if closed:
        tan = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    else:
        tan = np.gradient(p, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True) + 1e-12
    ref = np.array([0, 1, 0]) if abs(tan[0][1]) < 0.9 else np.array([1, 0, 0])
    nrm = np.cross(tan[0], ref)
    nrm /= np.linalg.norm(nrm)
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    verts, uvs, faces = [], [], []
    rings = n + 1 if closed else n
    for k in range(rings):
        i = k % n
        nrm = nrm - tan[i] * np.dot(nrm, tan[i])
        nrm /= np.linalg.norm(nrm)
        bi = np.cross(tan[i], nrm)
        r = radius * (taper(k / max(1, rings - 1)) if taper else 1)
        for s in range(sides + 1):
            a = 2 * math.pi * s / sides
            verts.append(p[i] + r * (math.cos(a) * nrm + math.sin(a) * bi))
            uvs.append((length[min(k, n - 1)], s / sides * 2 * math.pi * radius))
    for k in range(rings - 1):
        for s in range(sides):
            a = k * (sides + 1) + s
            faces.append((a, a + 1, a + sides + 2, a + sides + 1))
    if caps and not closed:
        for k, inward in ((0, True), (rings - 1, False)):
            ring = [k * (sides + 1) + s for s in range(sides)]
            faces.append(ring if not inward else ring[::-1])
    obj = from_pydata(name, verts, faces, mat, uvs, **tags)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.shade_smooth()
    return obj


def sweep(name, path, profile, mat, origin=(0, 0, 0), ux=(1, 0, 0), uy=(0, 0, 1), un=(0, 1, 0), closed=False, flip=False, **tags):
    """Sweep a 2D profile [(offset, height)] along a 2D path with mitred corners.

    The path lies in the plane (ux, uy); positive offset points to the left of the path, height along un.
    """
    p = np.array(path, float)
    n = len(p)
    ux, uy, un, origin = (np.array(v, float) for v in (ux, uy, un, origin))
    seg = np.roll(p, -1, 0) - p
    seg /= np.linalg.norm(seg, axis=1, keepdims=True) + 1e-12
    left = np.stack([-seg[:, 1], seg[:, 0]], 1)
    prof = np.array(profile, float)
    plen = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    verts, uvs, faces, dist = [], [], [], 0.0
    count = n if closed else n - 1
    k = len(prof)
    for s in range(count):  # every straight piece has its own vertices, so corners stay crisp
        ends = []
        for e in (0, 1):
            i = (s + e) % n
            if closed or 0 < s + e < n - 1:
                a, b = left[(i - 1) % n], left[i % n if closed or i < n - 1 else s]
                m = a + b
                m = m / max(np.dot(m, b), 1e-3) if np.linalg.norm(m) > 1e-6 else b
            else:
                m = left[s]
            ends.append((p[i], m))
        l = np.linalg.norm(p[(s + 1) % n] - p[s])
        base = len(verts)
        for e, (q, m) in enumerate(ends):
            for (o, h), pl in zip(prof, plen):
                w = q + m * o
                verts.append(origin + ux * w[0] + uy * w[1] + un * h)
                uvs.append((dist + (np.dot(w - p[s], seg[s])), pl))
        # at a real corner another piece of wood begins, with its own grain
        dist += l + (0.13 if np.dot(seg[s], seg[(s + 1) % n]) < 0.96 else 0.0)
        for i in range(k - 1):
            f = (base + i, base + k + i, base + k + i + 1, base + i + 1)
            faces.append(f[::-1] if flip else f)
    obj = from_pydata(name, verts, faces, mat, uvs, **tags)
    clean(obj)
    return obj


def quad(name, p0, pu, pv, mat, uv=(0, 0, 1, 1), **tags):
    """Flat picture: p0 = lower left corner, pu / pv = edges. UV 0..1, upright."""
    p0, pu, pv = np.array(p0, float), np.array(pu, float), np.array(pv, float)
    u0, v0, u1, v1 = uv
    obj = from_pydata(name, [p0, p0 + pu, p0 + pu + pv, p0 + pv], [(0, 1, 2, 3)], mat, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], smooth=False, **tags)
    return obj


def rounded(profile, radius, steps=5):
    """Round the inner corners of a polyline."""
    p = [np.array(q, float) for q in profile]
    out = [p[0]]
    for a, b, c in zip(p, p[1:], p[2:]):
        d0, d1 = a - b, c - b
        l0, l1 = np.linalg.norm(d0), np.linalg.norm(d1)
        r = min(radius, l0 * 0.49, l1 * 0.49)
        s, e = b + d0 / l0 * r, b + d1 / l1 * r
        for t in np.linspace(0, 1, steps):
            out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e)
    out.append(p[-1])
    return [tuple(q) for q in out]


def rect_path(w, h):
    return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]


def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def noise3(x, y, z=0.0):
    from mathutils import noise

    return noise.noise(Vector((x, y, z)))


# ------------------------------------------------------------------ cloth

def simulate_cloth(obj, colliders, frames=60, pressure=0.0, quality=8, thickness=0.008, stiffness=8.0, bending=0.4, mass=0.3, shrink=0.0, self_collision=False, pin=None, gravity=1.0):
    """Let the mesh fall on the colliders and keep the result. Results are cached in $CLOTH_CACHE."""
    scene = bpy.context.scene
    cache = _cloth_cache(obj, colliders, (frames, pressure, quality, thickness, stiffness, bending, mass, shrink, gravity))
    if cache and os.path.exists(cache):
        obj.data.vertices.foreach_set("co", np.load(cache))
        obj.data.update()
        obj.data.shade_smooth()
        return obj
    for c in colliders:
        m = c.modifiers.new("col", "COLLISION")
        c.collision.thickness_outer = thickness
        c.collision.cloth_friction = 12
    if pin:
        vg = obj.vertex_groups.new(name="pin")
        for i, w in pin.items():
            vg.add([i], w, "REPLACE")
    m = obj.modifiers.new("cloth", "CLOTH")
    s = m.settings
    s.quality = quality
    s.mass = mass
    s.tension_stiffness = s.compression_stiffness = stiffness
    s.shear_stiffness = stiffness * 0.6
    s.bending_stiffness = bending
    s.air_damping = 1.5
    s.shrink_min = shrink
    s.effector_weights.gravity = gravity
    if pin:
        s.vertex_group_mass = "pin"
    if pressure:
        s.use_pressure = True
        s.uniform_pressure_force = pressure
    c = m.collision_settings
    c.distance_min = thickness
    c.use_self_collision = self_collision
    c.self_distance_min = thickness * 0.6
    c.collision_quality = 4
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    apply_modifiers(obj)
    for col in colliders:
        col.modifiers.clear()
    scene.frame_set(1)
    obj.data.shade_smooth()
    if cache:
        np.save(cache, _coords(obj))
    return obj


def _coords(obj):
    co = np.empty(len(obj.data.vertices) * 3, np.float32)
    obj.data.vertices.foreach_get("co", co)
    return co


def _cloth_cache(obj, colliders, params):
    folder = os.environ.get("CLOTH_CACHE")
    if not folder:
        return None
    os.makedirs(folder, exist_ok=True)
    h = hashlib.sha1(repr(params).encode())
    for o in (obj, *colliders):
        h.update(np.round(_coords(o), 4).tobytes())
    return os.path.join(folder, f"{obj.name}-{h.hexdigest()[:12]}.npy")


def settle(objs, ground, sink=0.0):
    """Lowers things straight down until they rest on a mesh."""
    from mathutils.bvhtree import BVHTree

    tree = BVHTree.FromPolygons([v.co for v in ground.data.vertices], [tuple(p.vertices) for p in ground.data.polygons])
    gap = 9.0
    for o in objs:
        for v in o.data.vertices:
            hit = tree.ray_cast(Vector((v.co.x, 9.0, v.co.z)), Vector((0, -1, 0)))[0]
            if hit:
                gap = min(gap, v.co.y - hit.y)
    group(objs, y=-gap - sink)


def lay_on(card, ground):
    """Tilts a flat card like the mesh below it, so that it lies there without a gap."""
    from mathutils.bvhtree import BVHTree

    tree = BVHTree.FromPolygons([v.co for v in ground.data.vertices], [tuple(p.vertices) for p in ground.data.polygons])
    x, z = np.array([(v.co.x, v.co.z) for v in card.data.vertices]).T
    corners = np.array([v.co for v in card.data.vertices])
    pts = np.array([sum(w * c for w, c in zip(((1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t), corners)) for s in np.linspace(0, 1, 9) for t in np.linspace(0, 1, 9)])
    high = np.array([tree.ray_cast(Vector((q[0], 9.0, q[2])), Vector((0, -1, 0)))[0].y for q in pts])
    flat = lambda x, z: np.stack([x, z, np.ones_like(x)], 1)
    plane = np.linalg.lstsq(flat(pts[:, 0], pts[:, 2]), high, rcond=None)[0]
    lift = (high - flat(pts[:, 0], pts[:, 2]) @ plane).max() + 0.0008
    for v, y in zip(card.data.vertices, flat(x, z) @ plane + lift):
        v.co.y = y
    return card


def decimate(obj, ratio):
    m = obj.modifiers.new("dec", "DECIMATE")
    m.ratio = ratio
    return apply_modifiers(obj)


def subdivide(obj, levels=1):
    m = obj.modifiers.new("ss", "SUBSURF")
    m.levels = levels
    return apply_modifiers(obj)


def thicken(obj, t, offset=-1):
    """Gives a sheet a second side. Its texture is the same, but in the lightmap it lies next to the first."""
    first = len(obj.data.vertices)
    m = obj.modifiers.new("t", "SOLIDIFY")
    m.thickness, m.offset = t, offset
    obj = apply_modifiers(obj)
    obj["second_side"] = first
    return obj