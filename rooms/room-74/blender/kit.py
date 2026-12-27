"""
Small modelling kit for building the room.

All coordinates given to these helpers are in the web app's space
(x = right, y = up, z = towards the door). They are converted to Blender's
z-up space here; the glTF exporter converts them back.
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

TAU = math.tau

# materials: name -> (linear base colour, roughness, metallic)
PALETTE = {
    "wallpaper": ((0.030, 0.115, 0.125), 0.85, 0.0),
    "wainscot": ((0.55, 0.47, 0.35), 0.45, 0.0),
    "trim": ((0.66, 0.58, 0.44), 0.4, 0.0),
    "ceiling": ((0.11, 0.16, 0.26), 0.9, 0.0),
    "parquet": ((0.17, 0.085, 0.036), 0.3, 0.0),
    "walnut": ((0.10, 0.045, 0.019), 0.35, 0.0),
    "brass": ((0.60, 0.40, 0.14), 0.28, 1.0),
    "gold": ((0.75, 0.52, 0.17), 0.3, 1.0),
    "silver": ((0.72, 0.72, 0.74), 0.22, 1.0),
    "velvet_red": ((0.20, 0.012, 0.028), 0.8, 0.0),
    "velvet_blue": ((0.014, 0.032, 0.105), 0.8, 0.0),
    "linen": ((0.74, 0.70, 0.62), 0.8, 0.0),
    "duvet": ((0.70, 0.66, 0.60), 0.75, 0.0),
    "marble": ((0.56, 0.53, 0.50), 0.15, 0.0),
    "firebrick": ((0.075, 0.038, 0.025), 0.9, 0.0),
    "log": ((0.075, 0.042, 0.022), 0.9, 0.0),
    "rug": ((0.15, 0.045, 0.05), 0.95, 0.0),
    "stone": ((0.32, 0.31, 0.30), 0.85, 0.0),
    "snow": ((0.78, 0.82, 0.88), 0.55, 0.0),
    "iron": ((0.022, 0.024, 0.03), 0.45, 0.7),
    "black": ((0.008, 0.008, 0.009), 0.35, 0.0),
    "leather": ((0.11, 0.038, 0.016), 0.5, 0.0),
    "paper": ((0.72, 0.63, 0.45), 0.9, 0.0),
    "button_red": ((0.55, 0.008, 0.008), 0.18, 0.0),
    "pine": ((0.014, 0.052, 0.030), 0.9, 0.0),
    "leaf": ((0.03, 0.11, 0.035), 0.6, 0.0),
    "terracotta": ((0.30, 0.11, 0.055), 0.8, 0.0),
    "foil": ((0.80, 0.58, 0.20), 0.35, 1.0),
    "bottle": ((0.008, 0.035, 0.016), 0.08, 0.0),
    "book0": ((0.20, 0.02, 0.02), 0.6, 0.0),
    "book1": ((0.02, 0.07, 0.10), 0.6, 0.0),
    "book2": ((0.04, 0.09, 0.03), 0.6, 0.0),
    "book3": ((0.35, 0.22, 0.07), 0.6, 0.0),
    "book4": ((0.45, 0.39, 0.28), 0.6, 0.0),
    "painting": ((0.08, 0.10, 0.17), 0.6, 0.0),
    "sketch0": ((0.62, 0.55, 0.40), 0.9, 0.0),
    "sketch1": ((0.62, 0.55, 0.40), 0.9, 0.0),
    "sketch2": ((0.62, 0.55, 0.40), 0.9, 0.0),
    "photo": ((0.35, 0.26, 0.17), 0.5, 0.0),
    "clockface": ((0.78, 0.72, 0.58), 0.3, 0.0),
    "plaque": ((0.55, 0.38, 0.14), 0.3, 1.0),
    "key74": ((0.55, 0.38, 0.14), 0.3, 1.0),
    "shade_green": ((0.02, 0.16, 0.08), 0.3, 0.0),
    # never lightmapped: drawn glowing or see-through by the web app
    "glow_shade": ((0.80, 0.58, 0.32), 0.9, 0.0),
    "glow_moon": ((0.80, 0.78, 0.70), 0.9, 0.0),
    "glow_bulb": ((0.90, 0.62, 0.30), 0.5, 0.0),
    "glow_flame": ((0.90, 0.55, 0.22), 0.5, 0.0),
    "glow_fairy": ((0.90, 0.66, 0.36), 0.5, 0.0),
    "glass": ((0.8, 0.9, 1.0), 0.02, 0.0),
}
UNBAKED = ("glow_", "glass")

_materials = {}


def material(name):
    if name in _materials:
        return _materials[name]
    colour, rough, metal = PALETTE[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*colour, 1)
    bsdf.inputs["Roughness"].default_value = rough
    # metals are baked as dull paint so that they bounce a believable amount
    bsdf.inputs["Metallic"].default_value = 0.0
    mat["metal"] = metal
    _materials[name] = mat
    return mat


def to_b(p):
    return Vector((p[0], -p[2], p[1]))


def _link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def finish(bm, name, mat, smooth=True, sharp_deg=38, recalc=True):
    """Turn a bmesh (already in Blender space) into a scene object."""
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material(mat))
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.set_sharp_from_angle(angle=math.radians(sharp_deg))
    obj = bpy.data.objects.new(name, mesh)
    return _link(obj)


def mesh_obj(name, verts, faces, mat, **kw):
    bm = bmesh.new()
    vs = [bm.verts.new(to_b(v)) for v in verts]
    for f in faces:
        try:
            bm.faces.new([vs[i] for i in f])
        except ValueError:
            pass
    return finish(bm, name, mat, **kw)


def box(name, centre, size, mat, bevel=0.0, seg=2, rot_y=0.0, rot=None):
    """Axis-aligned (optionally turned) box with rounded edges."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    bmesh.ops.scale(bm, vec=(sx, sz, sy), verts=bm.verts)
    if bevel > 0:
        bevel = min(bevel, 0.49 * min(sx, sy, sz))
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5,
                        affect="EDGES", clamp_overlap=True)
    obj = finish(bm, name, mat, smooth=bevel > 0, sharp_deg=50)
    obj.location = to_b(centre)
    obj.rotation_euler = rot if rot else (0, 0, rot_y)
    return obj


def cylinder(name, centre, radius, height, mat, seg=32, radius_top=None, axis="y", bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=radius,
                          radius2=radius if radius_top is None else radius_top, depth=height)
    if bevel > 0:
        rim = [e for e in bm.edges if len(e.link_faces) == 2 and
               abs(e.link_faces[0].normal.dot(e.link_faces[1].normal)) < 0.5]
        bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=2, affect="EDGES", profile=0.5)
    obj = finish(bm, name, mat, sharp_deg=45)
    obj.location = to_b(centre)
    if axis == "x":
        obj.rotation_euler = (0, math.pi / 2, 0)
    elif axis == "z":
        obj.rotation_euler = (math.pi / 2, 0, 0)
    return obj


def sphere(name, centre, radius, mat, sub=3, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=radius)
    bmesh.ops.scale(bm, vec=(scale[0], scale[2], scale[1]), verts=bm.verts)
    obj = finish(bm, name, mat, sharp_deg=80)
    obj.location = to_b(centre)
    return obj


def lathe(name, profile, centre, mat, seg=40, wobble=None, sharp_deg=38):
    """Revolve [(radius, height), ...] around the vertical axis."""
    bm = bmesh.new()
    rings = []
    for i, (r, y) in enumerate(profile):
        ring = []
        for s in range(seg):
            a = TAU * s / seg
            rr = r * (wobble(a, i) if wobble else 1.0)
            ring.append(bm.verts.new(to_b((rr * math.cos(a), y, rr * math.sin(a)))))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for s in range(seg):
            bm.faces.new((a[s], a[(s + 1) % seg], b[(s + 1) % seg], b[s]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    obj = finish(bm, name, mat, sharp_deg=sharp_deg)
    obj.location = to_b(centre)
    return obj


def tube(name, points, radius, mat, sides=8, caps=True, radii=None):
    """A round bar following a list of points."""
    pts = [to_b(p) for p in points]
    bm = bmesh.new()
    rings = []
    up = Vector((0, 0, 1))
    prev_n = None
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if prev_n is None:
            n = d.cross(up)
            if n.length < 1e-3:
                n = d.cross(Vector((1, 0, 0)))
        else:
            n = prev_n - d * prev_n.dot(d)
        n.normalize()
        prev_n = n
        m = d.cross(n)
        r = radii[i] if radii else radius
        rings.append([bm.verts.new(p + (n * math.cos(TAU * s / sides) + m * math.sin(TAU * s / sides)) * r)
                      for s in range(sides)])
    for a, b in zip(rings, rings[1:]):
        for s in range(sides):
            bm.faces.new((a[s], a[(s + 1) % sides], b[(s + 1) % sides], b[s]))
    if caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    return finish(bm, name, mat, sharp_deg=50)


def catmull(points, per=8):
    """Smooth a polyline."""
    p = [Vector(points[0])] + [Vector(q) for q in points] + [Vector(points[-1])]
    out = []
    for i in range(1, len(p) - 2):
        for k in range(per):
            t = k / per
            a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
            out.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t
                              + (-a + 3 * b - 3 * c + d) * t * t * t))
    out.append(Vector(points[-1]))
    return [tuple(v) for v in out]


def prism(name, outline, z0, z1, mat, bevel=0.0):
    """Extrude a polygon drawn in the x/y (wall) plane between two depths."""
    bm = bmesh.new()
    front = [bm.verts.new(to_b((x, y, z1))) for x, y in outline]
    back = [bm.verts.new(to_b((x, y, z0))) for x, y in outline]
    n = len(outline)
    bm.faces.new(front)
    bm.faces.new(back[::-1])
    for i in range(n):
        bm.faces.new((front[i], back[i], back[(i + 1) % n], front[(i + 1) % n]))
    if bevel > 0:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    return finish(bm, name, mat, smooth=False)


def arch_points(cx, spring, radius, n=24, a0=math.pi, a1=0.0):
    return [(cx + radius * math.cos(a0 + (a1 - a0) * i / n), spring + radius * math.sin(a0 + (a1 - a0) * i / n))
            for i in range(n + 1)]


def sweep_flat(name, path, width, z0, z1, mat, closed=False):
    """A flat moulding of the given width following a path in the wall plane."""
    pts = [Vector(p) for p in path]
    n = len(pts)
    left, right = [], []
    for i, p in enumerate(pts):
        a = pts[i - 1] if (i > 0 or closed) else p
        b = pts[(i + 1) % n] if (i < n - 1 or closed) else p
        d1 = (p - a).normalized() if (p - a).length > 1e-6 else (b - p).normalized()
        d2 = (b - p).normalized() if (b - p).length > 1e-6 else d1
        d = (d1 + d2).normalized()
        nrm = Vector((-d.y, d.x))
        k = 1.0 / max(0.5, nrm.dot(Vector((-d1.y, d1.x))))
        left.append(p + nrm * width / 2 * k)
        right.append(p - nrm * width / 2 * k)
    bm = bmesh.new()
    rows = []
    for l, r in zip(left, right):
        rows.append([bm.verts.new(to_b((l.x, l.y, z1))), bm.verts.new(to_b((r.x, r.y, z1))),
                     bm.verts.new(to_b((r.x, r.y, z0))), bm.verts.new(to_b((l.x, l.y, z0)))])
    pairs = list(zip(rows, rows[1:]))
    if closed:
        pairs.append((rows[-1], rows[0]))
    for a, b in pairs:
        for s in range(4):
            bm.faces.new((a[s], a[(s + 1) % 4], b[(s + 1) % 4], b[s]))
    if not closed:
        bm.faces.new(rows[0][::-1])
        bm.faces.new(rows[-1])
    return finish(bm, name, mat, sharp_deg=35)


def grid_surface(name, nu, nv, fn, mat, thickness=0.0, sharp_deg=60, recalc=True):
    """
    A surface from a function (u, v in 0..1) -> point. An open sheet has no
    inside, so pass recalc=False to keep its front on the d/du x d/dv side.
    """
    bm = bmesh.new()
    vs = [[bm.verts.new(to_b(fn(i / nu, j / nv))) for i in range(nu + 1)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
    obj = finish(bm, name, mat, sharp_deg=sharp_deg, recalc=recalc)
    if thickness:
        mod = obj.modifiers.new("solid", "SOLIDIFY")
        mod.thickness = thickness
        mod.offset = 0
    return obj


def cushion(name, centre, size, mat, puff=1.0, rot_y=0.0, rot=None, n=18, pinch=4.0):
    """A soft pillow: thick in the middle, thin at the seams."""
    w, h, d = size
    bm = bmesh.new()

    def shape(u, v, side):
        x = (u - 0.5) * w
        z = (v - 0.5) * d
        fu = max(0.0, 1 - abs(2 * u - 1) ** pinch)
        fv = max(0.0, 1 - abs(2 * v - 1) ** pinch)
        t = (fu * fv) ** (0.42 / puff)
        wr = noise.noise(Vector((u * 5 + w, v * 5 + d, side * 3))) * 0.012
        # corners draw in slightly, like a sewn case
        pull = 1 - 0.05 * (abs(2 * u - 1) * abs(2 * v - 1)) ** 0.5
        return to_b((x * (1 - 0.04 * (1 - fv)) * pull, side * (h / 2) * t + wr * t, z * (1 - 0.04 * (1 - fu)) * pull))

    for side in (1, -1):
        vs = [[bm.verts.new(shape(i / n, j / n, side)) for i in range(n + 1)] for j in range(n + 1)]
        for j in range(n):
            for i in range(n):
                q = (vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i])
                bm.faces.new(q if side < 0 else q[::-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    obj = finish(bm, name, mat, sharp_deg=75)
    obj.location = to_b(centre)
    obj.rotation_euler = rot if rot else (0, 0, rot_y)
    return obj


def quad_uv(name, corners, mat):
    """A flat picture: corners in order bottom-left, bottom-right, top-right, top-left."""
    obj = mesh_obj(name, corners, [(0, 1, 2, 3)], mat, smooth=False, recalc=False)
    uv = obj.data.uv_layers.new(name="UVMap")
    for loop, st in zip(uv.data, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        loop.uv = st
    obj["custom_uv"] = True
    return obj


def disc_uv(name, centre, radius, normal, mat, seg=48):
    """A round picture facing +x, -x, +z or -z."""
    cx, cy, cz = centre
    verts, uvs = [], []
    for s in range(seg):
        a = TAU * s / seg
        du, dv = math.cos(a) * radius, math.sin(a) * radius
        if normal == "+x":
            verts.append((cx, cy + dv, cz - du))
        elif normal == "-x":
            verts.append((cx, cy + dv, cz + du))
        elif normal == "+z":
            verts.append((cx + du, cy + dv, cz))
        else:
            verts.append((cx - du, cy + dv, cz))
        uvs.append((0.5 + 0.5 * math.cos(a), 0.5 + 0.5 * math.sin(a)))
    obj = mesh_obj(name, verts, [tuple(range(seg))], mat, smooth=False, recalc=False)
    uv = obj.data.uv_layers.new(name="UVMap")
    for i, loop in enumerate(obj.data.loops):
        uv.data[i].uv = uvs[loop.vertex_index]
    obj["custom_uv"] = True
    return obj


def box_uv(obj):
    """Tileable UVs in metres, projected along each face's main axis."""
    if obj.get("custom_uv"):
        return
    mesh = obj.data
    uv = mesh.uv_layers.get("UVMap") or mesh.uv_layers.new(name="UVMap")
    mw = obj.matrix_world
    rot = mw.to_3x3()
    for poly in mesh.polygons:
        n = rot @ poly.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            p = mw @ mesh.vertices[mesh.loops[li].vertex_index].co
            x, y, z = p.x, p.z, -p.y
            uv.data[li].uv = (x, z) if axis == 2 else ((x, y) if axis == 1 else (z, y))


def rng(seed):
    return random.Random(seed)
