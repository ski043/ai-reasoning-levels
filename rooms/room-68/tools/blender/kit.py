"""Small modelling kit: every object in the room is built from these functions.

Blender axes: x to the right, y towards the city, z up, all in metres.
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

TAU = math.tau

# Average colour of each material, used for the light that bounces off it.
# The final look (textures, roughness, sheen) lives in the browser.
MATERIALS = {
    "parquet": (0.20, 0.105, 0.055),
    "wallpaper": (0.50, 0.24, 0.20),
    "lacquer": (0.085, 0.018, 0.022),
    "plaster": (0.72, 0.66, 0.57),
    "walnut": (0.13, 0.062, 0.032),
    "marble": (0.70, 0.67, 0.63),
    "nero": (0.030, 0.032, 0.036),
    "velvet": (0.018, 0.105, 0.115),
    "drape": (0.022, 0.095, 0.105),
    "wine": (0.17, 0.018, 0.030),
    "linen": (0.80, 0.76, 0.69),
    "rug": (0.20, 0.13, 0.10),
    "leather": (0.15, 0.055, 0.025),
    "soot": (0.012, 0.011, 0.010),
    "bark": (0.06, 0.035, 0.022),
    "wax": (0.80, 0.74, 0.62),
    "paper": (0.76, 0.70, 0.58),
    "leaf": (0.035, 0.085, 0.030),
    "bakelite": (0.015, 0.014, 0.014),
    "stone": (0.42, 0.38, 0.33),
    "snow": (0.84, 0.86, 0.90),
    # Not baked: these mirror the room instead of scattering light.
    "brass": (0.62, 0.42, 0.18),
    "iron": (0.10, 0.09, 0.085),
    "glass": (1.0, 1.0, 1.0),
    "glow": (1.0, 0.85, 0.6),
    "mirror": (0.8, 0.8, 0.8),
    # Parts that move are lit live, never baked.
    "champagne": (0.9, 0.62, 0.22),
    "bottle": (0.02, 0.08, 0.03),
    "felt": (0.02, 0.02, 0.022),
    "ribbon": (0.12, 0.02, 0.03),
    "partyhat": (0.5, 0.1, 0.12),
    "pearl": (0.9, 0.86, 0.80),
    "fur": (0.012, 0.012, 0.014),
    "eye": (0.6, 0.8, 0.1),
    "ghost": (1.0, 0.7, 0.3),
    "button": (0.8, 0.02, 0.02),
}
UNBAKED = {"brass", "iron", "glass", "glow", "mirror"}


def material(name):
    found = bpy.data.materials.get(name)
    if found:
        return found
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    shader = made.node_tree.nodes["Principled BSDF"]
    base = name.split(".")[0]
    shader.inputs["Base Color"].default_value = (*MATERIALS.get(base, (0.5, 0.5, 0.5)), 1)
    shader.inputs["Roughness"].default_value = 0.35 if base in UNBAKED else 0.7
    shader.inputs["Metallic"].default_value = 1.0 if base in {"brass", "iron", "mirror"} else 0.0
    if base == "glow":
        shader.inputs["Emission Color"].default_value = (1.0, 0.72, 0.42, 1)
        shader.inputs["Emission Strength"].default_value = 3.0
    return made


# How finely the baked light is stored, compared with everything else.
DENSITY = {"floor": 1.45, "rug": 1.25, "snow_ground": 1.3, "facade": 0.42, "pilaster": 0.35, "pilaster_cap": 0.35,
           "corbel": 0.3, "facade_cornice": 0.4, "snow_ledge": 0.4, "balusters": 0.6, "balcony_slab": 0.35, "palm": 0.5,
           "mattress": 0.4, "bed_plinth": 0.4, "ceiling": 0.8, "sleeve": 0.6}


def link(obj, group):
    collection = bpy.data.collections.get(group)
    if not collection:
        collection = bpy.data.collections.new(group)
        bpy.context.scene.collection.children.link(collection)
    collection.objects.link(obj)
    return obj


def finish(bm, name, mat, group, smooth=40, uv="box"):
    """Turns a bmesh into an object: normals, shading, and texture coordinates."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    limit = math.radians(smooth)
    for face in bm.faces:
        face.smooth = smooth > 0
    for edge in bm.edges:
        if len(edge.link_faces) == 2:
            edge.smooth = edge.calc_face_angle(0) < limit
    if uv == "box":
        box_uv(bm)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    for one in mat if isinstance(mat, (list, tuple)) else [mat]:
        mesh.materials.append(material(one))
    return link(obj, group)


def box_uv(bm):
    """Texture coordinates in metres, projected along the main axis of each face."""
    layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        n = face.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        for loop in face.loops:
            c = loop.vert.co
            loop[layer].uv = (c.y, c.z) if axis == 0 else (c.x, c.z) if axis == 1 else (c.x, c.y)


def place(obj, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    """Moves the mesh itself, so the object keeps a clean transform."""
    s = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    m = Matrix.Translation(loc) @ euler(rot) @ Matrix.Diagonal((*s, 1))
    obj.data.transform(m)
    obj.data.update()
    return obj


def euler(rot):
    return (
        Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    )


# --- Solids ---------------------------------------------------------------------


def box(name, lo, hi, mat, group, bevel=0.006, segments=2):
    """An axis-aligned box between two corners, with softened edges."""
    bm = bmesh.new()
    size = [max(hi[i] - lo[i], 1e-4) for i in range(3)]
    mid = [(hi[i] + lo[i]) / 2 for i in range(3)]
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(mid) @ Matrix.Diagonal((*size, 1)))
    if bevel:
        bmesh.ops.bevel(
            bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45), segments=segments,
            profile=0.5, affect="EDGES",
        )
    return finish(bm, name, mat, group)


def lathe(name, profile, mat, group, loc=(0, 0, 0), rot=(0, 0, 0), seg=48, smooth=40,
          start=0.0, sweep=TAU, ripple=None):
    """Turns a profile of (radius, height) points around the vertical axis."""
    bm = bmesh.new()
    closed = abs(sweep - TAU) < 1e-6
    steps = seg if closed else seg + 1
    rings = []
    for r, h in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, h))])
            continue
        ring = []
        for i in range(steps):
            a = start + sweep * i / seg
            rr = r * (ripple(a, h) if ripple else 1)
            ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, h)))
        rings.append(ring)
    for low, high in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % steps
            if len(low) == 1 and len(high) == 1:
                continue
            if len(low) == 1:
                bm.faces.new((low[0], high[j], high[i]))
            elif len(high) == 1:
                bm.faces.new((low[i], low[j], high[0]))
            else:
                bm.faces.new((low[i], low[j], high[j], high[i]))
    return place(finish(bm, name, mat, group, smooth), loc, rot)


def tube(name, points, radius, mat, group, seg=10, closed=False, smooth=60):
    """A round bar along a path. `radius` may be a number or one per point."""
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    n = len(pts)
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * n
    rings = []
    normal = None
    for i, p in enumerate(pts):
        before = pts[(i - 1) % n] if closed or i else p
        behind = pts[(i + 1) % n] if closed or i < n - 1 else p
        t = (behind - before).normalized()
        if normal is None:
            helper = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            normal = t.cross(helper).normalized()
        normal = (normal - t * normal.dot(t)).normalized()
        side = t.cross(normal)
        rings.append([
            bm.verts.new(p + (normal * math.cos(TAU * k / seg) + side * math.sin(TAU * k / seg)) * radii[i])
            for k in range(seg)
        ])
    spans = n if closed else n - 1
    for i in range(spans):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(seg):
            m = (k + 1) % seg
            bm.faces.new((a[k], a[m], b[m], b[k]))
    if not closed:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    return finish(bm, name, mat, group, smooth)


def grid(name, nu, nv, fn, mat, group, close_u=False, close_v=False, smooth=60, uv="box"):
    """A surface from a function of (u, v), both running from 0 to 1."""
    bm = bmesh.new()
    cu = nu if close_u else nu + 1
    cv = nv if close_v else nv + 1
    verts = [[bm.verts.new(fn(i / nu, j / nv)) for j in range(cv)] for i in range(cu)]
    for i in range(nu):
        for j in range(nv):
            a, b = (i + 1) % cu, (j + 1) % cv
            corners = []
            for v in (verts[i][j], verts[a][j], verts[a][b], verts[i][b]):
                if v not in corners:
                    corners.append(v)
            bm.faces.new(corners)
    if uv == "keep":
        # Runs 0..1 across the surface, for pictures drawn by the browser.
        layer = bm.loops.layers.uv.new("UVMap")
        where = {verts[i][j]: (i / nu, j / nv) for i in range(cu) for j in range(cv)}
        for face in bm.faces:
            for loop in face.loops:
                loop[layer].uv = where[loop.vert]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return finish(bm, name, mat, group, smooth, uv)


def prism(name, corners, depth, mat, group, bevel=0.0):
    """A flat outline in 3D, pushed out along `depth`."""
    bm = bmesh.new()
    push = Vector(depth)
    low = [bm.verts.new(Vector(c)) for c in corners]
    high = [bm.verts.new(Vector(c) + push) for c in corners]
    bm.faces.new(low)
    bm.faces.new(high)
    n = len(corners)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((low[i], low[j], high[j], high[i]))
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, profile=0.5, affect="EDGES")
    return finish(bm, name, mat, group, smooth=30)


def plate(name, outline, holes, y0, y1, mat, group, bevel=0.0):
    """A flat shape in the x-z plane with holes, between two depths."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = abs(y1 - y0) / 2 - bevel
    curve.bevel_depth = bevel
    curve.bevel_resolution = 1
    for path in [outline, *holes]:
        spline = curve.splines.new("POLY")
        spline.points.add(len(path) - 1)
        for point, (x, z) in zip(spline.points, path):
            point.co = (x, z, 0, 1)
        spline.use_cyclic_u = True
    temp = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(temp)
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(graph))
    bpy.data.objects.remove(temp)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bpy.data.meshes.remove(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    # The curve lies in x-y; stand it up so that it faces the city.
    stand = Matrix(((1, 0, 0, 0), (0, 0, -1, (y0 + y1) / 2), (0, 1, 0, 0), (0, 0, 0, 1)))
    bm.transform(stand)
    return finish(bm, name, mat, group, smooth=35)


def circle(cx, cz, r, n=96, a0=0.0, a1=TAU):
    full = abs(a1 - a0 - TAU) < 1e-6
    count = n if full else n + 1
    return [
        (cx + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n))
        for i in range(count)
    ]


def rect(x0, z0, x1, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


def arch(cx, half, spring, z0=0.0, n=32):
    """A doorway outline with a round top."""
    return [(cx - half, z0), (cx + half, z0), *circle(cx, spring, half, n, 0, math.pi)]


def moulding(name, path, profile, normal, mat, group, closed=True, smooth=35):
    """Runs a profile along a flat path with mitred corners.

    `path` holds 3D points, `normal` points away from the wall, and `profile`
    holds (inwards, outwards from the wall) pairs.
    """
    bm = bmesh.new()
    pts = [Vector(p) for p in path]
    up = Vector(normal).normalized()
    n = len(pts)
    rings = []
    for i, p in enumerate(pts):
        prev = (p - pts[i - 1]).normalized() if closed or i else None
        after = (pts[(i + 1) % n] - p).normalized() if closed or i < n - 1 else None
        prev = prev or after
        after = after or prev
        side_a, side_b = up.cross(prev), up.cross(after)
        mitre = (side_a + side_b).normalized()
        stretch = 1 / max(mitre.dot(side_a), 0.2)
        rings.append([bm.verts.new(p + mitre * (d * stretch) + up * h) for d, h in profile])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(len(profile) - 1):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    if not closed:
        for ring in (rings[0], rings[-1]):
            if len(ring) > 2:
                bm.faces.new(ring)
    return finish(bm, name, mat, group, smooth)


def gear(name, radius, teeth, depth, mat, group, spokes=5, hub=0.18, width=0.12, tooth=None):
    """A spoked wheel with teeth, centred on the origin, turning around y."""
    tooth = tooth or TAU * radius / teeth * 0.5
    outline = []
    for i in range(teeth):
        a = TAU * i / teeth
        step = TAU / teeth
        for da, r in ((-0.27, radius - tooth * 0.5), (-0.14, radius + tooth * 0.5),
                      (0.14, radius + tooth * 0.5), (0.27, radius - tooth * 0.5)):
            outline.append((math.cos(a + da * step) * r, math.sin(a + da * step) * r))
    holes = []
    r0, r1 = radius * (hub + 0.10), radius * (1 - width) - tooth
    for i in range(spokes):
        a0 = TAU * i / spokes
        a1 = a0 + TAU / spokes
        gap0, gap1 = radius * 0.05 / r0, radius * 0.05 / r1
        holes.append([
            *circle(0, 0, r1, 12, a0 + gap1, a1 - gap1),
            *reversed(circle(0, 0, r0, 6, a0 + gap0, a1 - gap0)),
        ])
    wheel = plate(name, outline, holes, -depth / 2, depth / 2, mat, group)
    boss = lathe(name + "_boss", [(0, -depth), (radius * hub * 0.6, -depth), (radius * hub * 0.6, depth), (0, depth)],
                 mat, group, rot=(math.pi / 2, 0, 0), seg=20)
    return join([wheel, boss], name)


def join(objects, name):
    objects = [o for o in objects if o]
    first = objects[0]
    if len(objects) > 1:
        with bpy.context.temp_override(active_object=first, selected_editable_objects=objects):
            bpy.ops.object.join()
    first.name = name
    first.data.name = name
    return first


# --- Soft shapes, melted together --------------------------------------------------


def limb(points, radii, seg=14):
    """Overlapping balls and cones along a path, ready to be melted."""
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    for p, r in zip(pts, radii):
        rr = r if isinstance(r, (tuple, list)) else (r, r, r)
        bmesh.ops.create_uvsphere(
            bm, u_segments=seg, v_segments=seg // 2 + 1, radius=1,
            matrix=Matrix.Translation(p) @ Matrix.Diagonal((*rr, 1)),
        )
    for (a, ra), (b, rb) in zip(zip(pts, radii), zip(pts[1:], radii[1:])):
        ra = ra if isinstance(ra, (int, float)) else min(ra)
        rb = rb if isinstance(rb, (int, float)) else min(rb)
        axis = b - a
        if axis.length < 1e-5:
            continue
        turn = Vector((0, 0, 1)).rotation_difference(axis).to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=seg, radius1=ra, radius2=rb, depth=axis.length,
            matrix=Matrix.Translation((a + b) / 2) @ turn,
        )
    return bm


def melt(name, parts, mat, group, voxel=0.02, smooth=6, faces=None):
    """Fuses overlapping shapes into one smooth skin."""
    bm = bmesh.new()
    for part in parts:
        mesh = bpy.data.meshes.new("part")
        part.to_mesh(mesh)
        part.free()
        bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    obj = finish(bm, name, mat, group, smooth=0)
    remesh = obj.modifiers.new("melt", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = voxel
    soften = obj.modifiers.new("soften", "SMOOTH")
    soften.factor = 0.5
    soften.iterations = smooth
    if faces:
        thin = obj.modifiers.new("thin", "DECIMATE")
        thin.ratio = 1.0
    apply_modifiers(obj)
    if faces and len(obj.data.polygons) > faces:
        thin = obj.modifiers.new("thin", "DECIMATE")
        thin.ratio = faces / (len(obj.data.polygons) * 2)
        apply_modifiers(obj)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj


def apply_modifiers(obj):
    graph = bpy.context.evaluated_depsgraph_get()
    graph.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    old = obj.data
    obj.modifiers.clear()
    obj.data = mesh
    name = old.name
    bpy.data.meshes.remove(old)
    mesh.name = name
    return obj


def add_box_uv(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    box_uv(bm)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def noise(seed):
    """Smooth, repeatable noise in 2D made of a few waves."""
    rng = random.Random(seed)
    waves = [
        (rng.uniform(0.6, 3.2), rng.uniform(0, TAU), rng.uniform(0, TAU), rng.uniform(0.3, 1)) for _ in range(9)
    ]
    total = sum(w[3] for w in waves)

    def sample(x, y):
        return sum(a * math.sin((x * math.cos(d) + y * math.sin(d)) * f + p) for f, d, p, a in waves) / total

    return sample
