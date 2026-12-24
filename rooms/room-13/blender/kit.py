"""Small geometry toolkit for building the room with bpy.

Every coordinate passed in is in *Three.js space* (x right, y up, z toward the
viewer). Blender is z-up, so points are converted on the way in; the glTF
exporter converts them back.
"""

import math
import random

import bpy  # must come before bmesh when using the bpy module
import bmesh
from mathutils import Matrix, Vector, noise

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def from_blender(p):
    return Vector((p[0], p[2], -p[1]))


def rotation(rot):
    """Rotation matrix for (rx, ry, rz) radians applied Z, then X, then Y."""
    rx, ry, rz = rot
    return (
        Matrix.Rotation(ry, 3, "Y")
        @ Matrix.Rotation(rx, 3, "X")
        @ Matrix.Rotation(rz, 3, "Z")
    )


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------

_materials = {}


def material(name, color=(0.5, 0.5, 0.5), rough=0.6, metal=0.0, emit=None, emit_strength=0.0, alpha=1.0):
    """A Principled material. `color` is linear RGB; it only needs to be roughly
    right, because the browser replaces it with a painted texture."""
    if name in _materials:
        return _materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit is not None:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
    _materials[name] = mat
    return mat


# ---------------------------------------------------------------------------
# Object creation
# ---------------------------------------------------------------------------

registry = []  # every mesh object made through this kit


def mesh_object(name, verts, faces, mat, uvs=None, smooth=True, sharp=38, grain=None, group=None):
    """Creates a mesh from Three-space vertices and face index lists.

    uvs: optional list (per face) of lists (per corner) of (u, v). Without it a
    box projection in metres is used. `grain="y"` turns the texture upright.
    `group` marks objects that must stay separate in the export.
    """
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_blender(v) for v in verts], [], faces)
    mesh.validate(verbose=False)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    mesh.materials.append(mat)

    layer = mesh.uv_layers.new(name="UVMap")
    if uvs is not None:
        i = 0
        for f, poly in enumerate(mesh.polygons):
            for c in range(poly.loop_total):
                layer.data[poly.loop_start + c].uv = uvs[f][c]
    else:
        box_project(mesh, layer, grain)

    if smooth:
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=math.radians(sharp))
    if group:
        obj["group"] = group
    registry.append(obj)
    return obj


def box_project(mesh, layer, grain=None):
    """UVs in metres, projected along the dominant axis of each face."""
    verts = [from_blender(v.co) for v in mesh.vertices]
    for poly in mesh.polygons:
        n = from_blender(poly.normal)
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            p = verts[mesh.loops[li].vertex_index]
            if ay >= ax and ay >= az:
                u, v = p.x, p.z
            elif ax >= az:
                u, v = (-p.z if n.x > 0 else p.z), p.y
            else:
                u, v = (p.x if n.z > 0 else -p.x), p.y
            if grain == "y":
                u, v = v, u
            layer.data[li].uv = (u, v)


def _placed(local, pos, rot):
    m = rotation(rot)
    p = Vector(pos)
    return [m @ Vector(v) + p for v in local]


def from_bmesh(name, bm, pos, rot, mat, **kw):
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    local = [v.co.copy() for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return mesh_object(name, _placed(local, pos, rot), faces, mat, **kw)


def box(name, pos, size, mat, bevel=0.008, segments=2, rot=(0, 0, 0), **kw):
    """Axis-aligned (then rotated) box centred on pos with rounded edges."""
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    b = min(bevel, 0.45 * min(sx, sy, sz))
    if b > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=segments, affect="EDGES", profile=0.5, clamp_overlap=True)
    bm.normal_update()
    return from_bmesh(name, bm, pos, rot, mat, **kw)


def between(name, a, b, mat, **kw):
    """Box given by two opposite corners."""
    pos = [(a[i] + b[i]) / 2 for i in range(3)]
    size = [abs(a[i] - b[i]) for i in range(3)]
    return box(name, pos, size, mat, **kw)


def cylinder(name, pos, radius, height, mat, segments=24, radius_top=None, rot=(0, 0, 0), bevel=0.004, **kw):
    """Cylinder or cone standing on the y axis, centred on pos."""
    top = radius if radius_top is None else radius_top
    profile = []
    h = height / 2
    b = min(bevel, radius * 0.4, max(top, 0.002) * 0.4, h * 0.6)
    profile.append((0.0, -h))
    profile.append((radius - b, -h))
    profile.append((radius, -h + b))
    profile.append((top, h - b))
    profile.append((top - b, h))
    profile.append((0.0, h))
    return lathe(name, pos, profile, mat, segments=segments, rot=rot, **kw)


def lathe(name, pos, profile, mat, segments=32, rot=(0, 0, 0), arc=math.tau, start=0.0, flip=False, **kw):
    """Surface of revolution of (radius, y) points about the y axis.

    Points run from the bottom up for outward-facing normals.
    """
    closed = abs(arc - math.tau) < 1e-6
    columns = segments if closed else segments + 1
    verts, faces, uvs = [], [], []
    rows = []
    lengths = [0.0]
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        lengths.append(lengths[-1] + math.hypot(r1 - r0, y1 - y0))
    mean_r = max(1e-3, sum(r for r, _ in profile) / len(profile))
    for r, y in profile:
        if r <= 1e-5:
            rows.append([len(verts)])
            verts.append((0.0, y, 0.0))
        else:
            row = []
            for i in range(columns):
                a = start + arc * i / segments
                row.append(len(verts))
                verts.append((r * math.sin(a), y, r * math.cos(a)))
            rows.append(row)
    for j in range(len(profile) - 1):
        lower, upper = rows[j], rows[j + 1]
        for i in range(segments):
            k = (i + 1) % columns if closed else i + 1
            u0, u1 = arc * i / segments * mean_r, arc * (i + 1) / segments * mean_r
            v0, v1 = lengths[j], lengths[j + 1]
            if len(lower) == 1 and len(upper) == 1:
                continue
            if len(lower) == 1:
                face, uv = [lower[0], upper[k], upper[i]], [((u0 + u1) / 2, v0), (u1, v1), (u0, v1)]
            elif len(upper) == 1:
                face, uv = [lower[i], lower[k], upper[0]], [(u0, v0), (u1, v0), ((u0 + u1) / 2, v1)]
            else:
                face, uv = [lower[i], lower[k], upper[k], upper[i]], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            if flip:
                face, uv = face[::-1], uv[::-1]
            faces.append(face)
            uvs.append(uv)
    if kw.get("grain") == "y":
        uvs = [[(v, u) for u, v in f] for f in uvs]
    kw.pop("grain", None)
    return mesh_object(name, _placed(verts, pos, rot), faces, mat, uvs=uvs, **kw)


def torus(name, pos, major, minor, mat, segments=64, sides=12, rot=(0, 0, 0), arc=math.tau, start=0.0, **kw):
    """Ring lying in the x/y plane (facing +z) before rotation."""
    closed = abs(arc - math.tau) < 1e-6
    n = segments if closed else segments + 1
    verts, faces, uvs = [], [], []
    for i in range(n):
        a = start + arc * i / segments
        c, s = math.cos(a), math.sin(a)
        for j in range(sides):
            b = math.tau * j / sides
            r = major + minor * math.cos(b)
            verts.append((r * c, r * s, minor * math.sin(b)))
    for i in range(segments):
        i2 = (i + 1) % n
        for j in range(sides):
            j2 = (j + 1) % sides
            faces.append([i * sides + j, i2 * sides + j, i2 * sides + j2, i * sides + j2])
            u0, u1 = arc * i / segments * major, arc * (i + 1) / segments * major
            v0, v1 = math.tau * j / sides * minor, math.tau * (j + 1) / sides * minor
            uvs.append([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    return mesh_object(name, _placed(verts, pos, rot), faces, mat, uvs=uvs, **kw)


def tube(name, points, radius, mat, sides=10, caps=True, smooth_path=0, **kw):
    """Sweeps a circle along a polyline. `radius` may be a list per point."""
    pts = [Vector(p) for p in points]
    radii = list(radius) if isinstance(radius, (list, tuple)) else [radius] * len(pts)
    if smooth_path:
        pts, radii = catmull(pts, radii, smooth_path)
    tangents = []
    for i, p in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        tangents.append((b - a).normalized())
    ref = Y if abs(tangents[0].dot(Y)) < 0.9 else X
    normal = tangents[0].cross(ref).normalized()
    verts, faces, uvs = [], [], []
    travelled = [0.0]
    for i, p in enumerate(pts):
        if i:
            travelled.append(travelled[-1] + (p - pts[i - 1]).length)
        t = tangents[i]
        normal = (normal - t * normal.dot(t)).normalized()
        binormal = t.cross(normal)
        for j in range(sides):
            a = math.tau * j / sides
            verts.append(p + (normal * math.cos(a) + binormal * math.sin(a)) * radii[i])
    for i in range(len(pts) - 1):
        for j in range(sides):
            k = (j + 1) % sides
            faces.append([i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j])
            u0, u1 = travelled[i], travelled[i + 1]
            v0, v1 = j / sides * 0.2, (j + 1) / sides * 0.2
            uvs.append([(u0, v0), (u0, v1), (u1, v1), (u1, v0)])
    if caps:
        faces.append([j for j in range(sides)][::-1])
        uvs.append([(0, 0)] * sides)
        last = (len(pts) - 1) * sides
        faces.append([last + j for j in range(sides)])
        uvs.append([(0, 0)] * sides)
    return mesh_object(name, verts, faces, mat, uvs=uvs, **kw)


def catmull(points, radii, steps):
    """Catmull-Rom resampling of a polyline and its radii."""
    out, out_r = [], []
    n = len(points)
    for i in range(n - 1):
        p0, p1 = points[max(i - 1, 0)], points[i]
        p2, p3 = points[i + 1], points[min(i + 2, n - 1)]
        for s in range(steps):
            t = s / steps
            t2, t3 = t * t, t * t * t
            p = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append(p)
            out_r.append(radii[i] * (1 - t) + radii[i + 1] * t)
    out.append(points[-1])
    out_r.append(radii[-1])
    return out, out_r


def surface(name, func, nu, nv, mat, uv_scale=None, flip=False, wrap_u=False, **kw):
    """Grid from func(u, v) -> point, u and v in [0, 1]."""
    cols = nu if wrap_u else nu + 1
    verts = [Vector(func(i / nu, j / nv)) for j in range(nv + 1) for i in range(cols)]
    # arc lengths along the middle give texture coordinates in metres
    if uv_scale is None:
        mid = nv // 2
        lu = sum((verts[mid * cols + (i + 1) % cols] - verts[mid * cols + i]).length for i in range(nu if wrap_u else nu))
        midu = nu // 2
        lv = sum((verts[(j + 1) * cols + midu] - verts[j * cols + midu]).length for j in range(nv))
        uv_scale = (lu, lv)
    faces, uvs = [], []
    for j in range(nv):
        for i in range(nu):
            k = (i + 1) % cols
            face = [j * cols + i, j * cols + k, (j + 1) * cols + k, (j + 1) * cols + i]
            uv = [
                (i / nu * uv_scale[0], j / nv * uv_scale[1]),
                ((i + 1) / nu * uv_scale[0], j / nv * uv_scale[1]),
                ((i + 1) / nu * uv_scale[0], (j + 1) / nv * uv_scale[1]),
                (i / nu * uv_scale[0], (j + 1) / nv * uv_scale[1]),
            ]
            if flip:
                face, uv = face[::-1], uv[::-1]
            faces.append(face)
            uvs.append(uv)
    return mesh_object(name, verts, faces, mat, uvs=uvs, **kw)


def quad(name, a, b, c, d, mat, uv=((0, 0), (1, 0), (1, 1), (0, 1)), **kw):
    """Single face a-b-c-d (counter-clockwise seen from the front), UVs 0..1."""
    return mesh_object(name, [a, b, c, d], [[0, 1, 2, 3]], mat, uvs=[list(uv)], smooth=False, **kw)


def disc(name, pos, radius, mat, segments=64, rot=(0, 0, 0), uv01=True, **kw):
    """Flat circle facing +z before rotation."""
    local = [(radius * math.cos(math.tau * i / segments), radius * math.sin(math.tau * i / segments), 0) for i in range(segments)]
    face = [list(range(segments))]
    uvs = [[(0.5 + p[0] / (2 * radius), 0.5 + p[1] / (2 * radius)) for p in local]] if uv01 else None
    return mesh_object(name, _placed(local, pos, rot), face, mat, uvs=uvs, smooth=False, **kw)


def wall_with_hole(name, corner, u_axis, v_axis, width, height, hole_center, hole_radius, mat, segments=96, **kw):
    """A rectangle with one circular hole, as a fan of quads.

    corner is the lower-left point as seen from the front; u_axis/v_axis point
    right and up. hole_center is (u, v) on the rectangle.
    """
    cu, cv = hole_center
    corner, u_axis, v_axis = Vector(corner), Vector(u_axis), Vector(v_axis)
    angles = [math.tau * i / segments for i in range(segments)]
    for px, py in ((0, 0), (width, 0), (width, height), (0, height)):
        angles.append(math.atan2(py - cv, px - cu) % math.tau)
    angles = sorted(set(round(a, 6) for a in angles))
    verts, faces, uvs = [], [], []
    inner, outer = [], []
    for a in angles:
        dx, dy = math.cos(a), math.sin(a)
        limits = []
        if dx > 1e-9:
            limits.append((width - cu) / dx)
        if dx < -1e-9:
            limits.append(-cu / dx)
        if dy > 1e-9:
            limits.append((height - cv) / dy)
        if dy < -1e-9:
            limits.append(-cv / dy)
        t = min(limits)
        inner.append((cu + dx * hole_radius, cv + dy * hole_radius))
        outer.append((cu + dx * t, cv + dy * t))
    for u, v in inner + outer:
        verts.append(corner + u_axis * u + v_axis * v)
    n = len(angles)
    for i in range(n):
        k = (i + 1) % n
        face = [i, n + i, n + k, k]
        faces.append(face)
        uvs.append([(inner + outer)[idx] for idx in face])
    return mesh_object(name, verts, faces, mat, uvs=uvs, smooth=False, **kw)


def cushion(name, pos, size, mat, puff=0.35, rot=(0, 0, 0), res=20, pinch=0.5, wrinkle=0.006, seed=1, **kw):
    """A stuffed pillow: two bulging faces stitched along a pinched rim."""
    sx, sy, sz = size  # sy is the thickness

    def shape(sign):
        def f(u, v):
            a, b = u * 2 - 1, v * 2 - 1
            edge = max(abs(a), abs(b))
            bulge = max(0.0, (1 - a ** 4) * (1 - b ** 4)) ** puff
            x = a * sx / 2 * (1 - 0.06 * (b * b) * pinch)
            z = b * sz / 2 * (1 - 0.06 * (a * a) * pinch)
            y = sign * sy / 2 * bulge
            w = noise.noise(Vector((a * 2.1 + seed, b * 2.3, sign * 1.7))) * wrinkle * (1 - edge ** 6)
            return (x, y + w, z)

        return f

    made = []
    for sign in (1, -1):
        func = shape(sign)
        cols = res + 1
        local = [func(i / res, j / res) for j in range(cols) for i in range(cols)]
        faces, uvs = [], []
        for j in range(res):
            for i in range(res):
                face = [j * cols + i, (j + 1) * cols + i, (j + 1) * cols + i + 1, j * cols + i + 1]
                if sign < 0:
                    face = face[::-1]
                faces.append(face)
                uvs.append([((idx % cols) / res * sx, (idx // cols) / res * sz) for idx in face])
        made.append(mesh_object(name, _placed(local, pos, rot), faces, mat, uvs=uvs, sharp=75, **kw))
    return made


def piping(name, pos, size, mat, radius=0.008, rot=(0, 0, 0), pinch=0.5, **kw):
    """Cord around the rim of a cushion of the same size."""
    sx, _, sz = size
    pts = []
    for side in range(4):
        for i in range(12):
            t = i / 12 * 2 - 1
            a, b = [(t, -1), (1, t), (-t, 1), (-1, -t)][side]
            pts.append((a * sx / 2 * (1 - 0.06 * b * b * pinch), 0, b * sz / 2 * (1 - 0.06 * a * a * pinch)))
    pts.append(pts[0])
    return tube(name, _placed(pts, pos, rot), radius, mat, sides=6, caps=False, **kw)


def extrude(name, outline, depth, pos, mat, rot=(0, 0, 0), bevel=0.0, **kw):
    """Extrudes a 2D outline (x, y), counter-clockwise, from z=0 to z=depth."""
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, 0)) for x, y in outline]
    face = bm.faces.new(verts)
    result = bmesh.ops.extrude_face_region(bm, geom=[face])
    top = [e for e in result["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(0, 0, depth), verts=top)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
        bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=2, affect="EDGES", profile=0.5, clamp_overlap=True)
    bm.normal_update()
    return from_bmesh(name, bm, pos, rot, mat, **kw)


def jitter(a, b):
    return random.uniform(a, b)
