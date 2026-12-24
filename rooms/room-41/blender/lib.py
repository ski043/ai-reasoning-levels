"""Shared modelling kit for the Lantern Room.

Conventions
  * Metres, Z up. A prop stands on z = 0 at the origin and FACES -Y (towards a viewer standing at -Y).
  * Every mesh gets exactly one material from PALETTE and a UV map in real-world scale.
  * An optional vertex colour ("Col") multiplies the material colour: use tint().
  * Objects whose name starts with "dyn_" move at run time; their origin is their pivot.
    Everything else is static, gets baked light, and is merged by material.
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, "..", "public", "room", "tex")

# name: base colour (linear), metallic, roughness, colour map, normal map, roughness map, tile size in metres
PALETTE = {
    "walnut":     dict(color=(1, 1, 1), metal=0, rough=1.0, c="walnut_c", n="walnut_n", r="walnut_r", tile=0.9),
    "floor":      dict(color=(1, 1, 1), metal=0, rough=1.0, c="floor_c", n="floor_n", r="floor_r", tile=1.6),
    "iron":       dict(color=(0.022, 0.050, 0.046), metal=0, rough=0.42, n="cast_n", tile=0.35),   # sea-green enamel paint
    "cast":       dict(color=(0.018, 0.018, 0.020), metal=0, rough=0.62, n="cast_n", tile=0.20),   # black stove iron
    "brass":      dict(color=(0.83, 0.56, 0.24), metal=1, rough=0.45, r="metal_r", tile=0.5),      # polished, handled
    "bronze":     dict(color=(0.36, 0.24, 0.13), metal=1, rough=0.75, r="metal_r", tile=0.5),      # old, dark
    "steel":      dict(color=(0.56, 0.57, 0.58), metal=1, rough=0.55, r="metal_r", tile=0.5),
    "linen":      dict(color=(0.86, 0.82, 0.74), metal=0, rough=0.92, c="linen_c", n="linen_n", tile=0.12),
    "wool":       dict(color=(0.74, 0.43, 0.10), metal=0, rough=0.95, c="knit_c", n="knit_n", tile=0.22),  # ochre knit
    "velvet":     dict(color=(0.030, 0.105, 0.115), metal=0, rough=0.85, c="velvet_c", tile=0.6),  # deep teal
    "leather":    dict(color=(0.24, 0.105, 0.045), metal=0, rough=0.50, c="leather_c", n="leather_n", tile=0.30),
    "paper":      dict(color=(0.80, 0.72, 0.56), metal=0, rough=0.88, tile=1.0),
    "enamel":     dict(color=(0.88, 0.86, 0.80), metal=0, rough=0.18, tile=1.0),                   # white, glossy
    "black":      dict(color=(0.012, 0.012, 0.013), metal=0, rough=0.35, tile=1.0),                # lacquer, bakelite, ink
    "rope":       dict(color=(0.42, 0.32, 0.19), metal=0, rough=0.95, n="knit_n", tile=0.05),
    "rug":        dict(color=(1, 1, 1), metal=0, rough=0.97, c="rug_c", tile=None),                # UV 0..1
    "glow":       dict(color=(1.0, 0.78, 0.50), metal=0, rough=0.5, emit=(1.0, 0.62, 0.28), tile=1.0),  # lit lamp glass
    "ember":      dict(color=(0.9, 0.30, 0.05), metal=0, rough=0.9, emit=(1.0, 0.25, 0.04), tile=1.0),  # fire in the stove
    "glass":      dict(color=(0.75, 0.88, 0.88), metal=0, rough=0.05, alpha=0.22, tile=1.0),
    "plaster":    dict(color=(0.050, 0.108, 0.112), metal=0, rough=0.80, n="plaster_n", tile=1.4), # limewashed sea-green wall
    "dome":       dict(color=(0.014, 0.024, 0.060), metal=0, rough=0.85, n="plaster_n", tile=None), # midnight blue; the stars are painted at run time
    "sea":        dict(color=(1, 1, 1), metal=0, rough=0.9, tile=1.0),                             # everything outside: colour comes from paint()
    "red":        dict(color=(0.62, 0.008, 0.006), metal=0, rough=0.16, tile=1.0),                 # reserved for THE button
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def image(name, linear):
    key = name + ".webp"
    img = bpy.data.images.get(key) or bpy.data.images.load(os.path.join(TEX, key))
    img.colorspace_settings.name = "Non-Color" if linear else "sRGB"
    return img


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    p = PALETTE[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Metallic"].default_value = p["metal"]
    bsdf.inputs["Roughness"].default_value = p["rough"]
    link = nt.links.new
    rgb = nt.nodes.new("ShaderNodeRGB")
    rgb.outputs[0].default_value = (*p["color"], 1)
    colour = rgb.outputs[0]

    def times(a, b):
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs[0].default_value = 1
        link(a, mix.inputs[6]); link(b, mix.inputs[7])
        return mix.outputs[2]

    def tex(key, linear):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image(key, linear)
        return t.outputs[0]

    if p.get("c"):
        colour = times(colour, tex(p["c"], False))
    col = nt.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "Col"
    colour = times(colour, col.outputs[0])
    link(colour, bsdf.inputs["Base Color"])
    if p.get("n"):
        nm = nt.nodes.new("ShaderNodeNormalMap")
        link(tex(p["n"], True), nm.inputs["Color"])
        link(nm.outputs[0], bsdf.inputs["Normal"])
    if p.get("r"):
        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = p["rough"]
        link(tex(p["r"], True), mul.inputs[0]); link(mul.outputs[0], bsdf.inputs["Roughness"])
    if p.get("emit"):
        bsdf.inputs["Emission Color"].default_value = (*p["emit"], 1)
        bsdf.inputs["Emission Strength"].default_value = 6
    if p.get("alpha"):
        bsdf.inputs["Alpha"].default_value = p["alpha"]
    return m


# ---------------------------------------------------------------- mesh plumbing

def new_object(name, mesh, mat, col=(1, 1, 1)):
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    mesh.materials.clear()
    mesh.materials.append(material(mat))
    tint(ob, col)
    return ob


def from_bmesh(name, bm, mat, col=(1, 1, 1), smooth_angle=35, uv=True, grain=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = new_object(name, me, mat, col)
    shade(ob, smooth_angle)
    if uv:
        uv_box(ob, grain=grain)
    return ob


def from_data(name, verts, faces, mat, col=(1, 1, 1), smooth_angle=35, uv=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    ob = new_object(name, me, mat, col)
    shade(ob, smooth_angle)
    if uv:
        uv_box(ob)
    return ob


def shade(ob, angle=35):
    """Smooth shading with hard edges above `angle` degrees."""
    me = ob.data
    for p in me.polygons:
        p.use_smooth = angle > 0
    if angle <= 0 or angle >= 180:
        return
    bm = bmesh.new(); bm.from_mesh(me)
    limit = math.radians(angle)
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > limit)
    bm.to_mesh(me); bm.free()


def tint(ob, col):
    """Multiply the material colour of a whole object (linear RGB; values above 1 are clipped)."""
    me = ob.data
    layer = me.color_attributes.get("Col") or me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    c = [min(1.0, max(0.0, x)) for x in col[:3]] + [1.0]
    layer.data.foreach_set("color", c * len(layer.data))
    me.color_attributes.active_color = layer
    return ob


def paint(ob, fn):
    """Paint per vertex: fn(position, normal) -> (r, g, b) or (r, g, b, glow), linear, position in world space.
    `glow` (0..1) is how strongly that spot shines by itself in the dark. It is stored as 1 - alpha."""
    me = ob.data
    layer = me.color_attributes.get("Col") or me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    normal_matrix = ob.matrix_world.to_3x3()
    seen = {}
    for v in me.vertices:
        c = fn(ob.matrix_world @ v.co, (normal_matrix @ v.normal).normalized())
        glow = c[3] if len(c) > 3 else 0.0
        seen[v.index] = [min(1.0, max(0.0, x)) for x in c[:3]] + [1.0 - min(1.0, max(0.0, glow))]
    for li, loop in enumerate(me.loops):
        layer.data[li].color = seen[loop.vertex_index]
    me.color_attributes.active_color = layer
    return ob


def occlude(obs, strength=1.0, distance=2.0):
    """Darken the painted colours of `obs` where they shade each other or themselves (ray-cast, CPU, call last)."""
    from mathutils.bvhtree import BVHTree
    verts, faces, base = [], [], 0
    for ob in obs:
        m = ob.matrix_world
        verts += [m @ v.co for v in ob.data.vertices]
        faces += [[base + i for i in p.vertices] for p in ob.data.polygons]
        base = len(verts)
    tree = BVHTree.FromPolygons(verts, faces)
    rays = [Vector((math.cos(i * 2.39996) * math.sqrt(1 - ((i + 0.5) / 20) ** 2), math.sin(i * 2.39996) * math.sqrt(1 - ((i + 0.5) / 20) ** 2), (i + 0.5) / 20)) for i in range(20)]
    for ob in obs:
        m = ob.matrix_world; nm = m.to_3x3(); ao = {}
        for v in ob.data.vertices:
            n = (nm @ v.normal).normalized(); q = Vector((0, 0, 1)).rotation_difference(n); o = m @ v.co + n * 0.01 * distance
            hit = sum(1 for r in rays if tree.ray_cast(o, q @ r, distance)[0] is not None)
            ao[v.index] = 1 - strength * hit / len(rays)
        layer = ob.data.color_attributes["Col"]
        for li, loop in enumerate(ob.data.loops):
            c = layer.data[li].color; k = ao[loop.vertex_index]
            layer.data[li].color = (c[0] * k, c[1] * k, c[2] * k, c[3])
    return obs


def uv_box(ob, tile=None, grain=None, jitter=True):
    """Box-project UVs at real-world scale. `grain` is the local axis (0, 1, 2) the wood grain (texture U)
    follows; by default the longest side of the object. Each object gets its own offset, so boards differ."""
    me = ob.data
    mat = me.materials[0].name if me.materials else "enamel"
    tile = tile or PALETTE.get(mat, {}).get("tile") or 1.0
    if grain is None:
        size = [max(v.co[i] for v in me.vertices) - min(v.co[i] for v in me.vertices) for i in range(3)]
        grain = size.index(max(size))
    layer = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    r = random.Random(ob.name)
    ou, ov = (r.random(), r.random()) if jitter else (0, 0)
    for poly in me.polygons:
        n = [abs(c) for c in poly.normal]
        drop = n.index(max(n))
        axes = [a for a in range(3) if a != drop]
        if axes[1] == grain:
            axes.reverse()
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            layer.data[li].uv = (co[axes[0]] / tile + ou, co[axes[1]] / tile + ov)
    return ob


def place(obs, loc=(0, 0, 0), rot_z=0.0, scale=1.0):
    """Move a finished group of objects as one piece."""
    m = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Scale(scale, 4)
    for ob in obs:
        ob.matrix_world = m @ ob.matrix_world
    return obs


def apply(ob, rotation=True, scale=True, location=False):
    """Bake the object's transform into its mesh."""
    loc, rot, sca = ob.matrix_world.decompose()
    m = Matrix.Identity(4)
    if scale:
        m = Matrix.Diagonal((*sca, 1)) @ m
    if rotation:
        m = rot.to_matrix().to_4x4() @ m
    if location:
        m = Matrix.Translation(loc) @ m
    ob.data.transform(m)
    ob.matrix_world = (Matrix.Identity(4) if location else Matrix.Translation(loc)) @ (
        Matrix.Identity(4) if rotation else rot.to_matrix().to_4x4()) @ (
        Matrix.Identity(4) if scale else Matrix.Diagonal((*sca, 1)))
    return ob


def modify(ob, kind, **settings):
    """Add a modifier and apply it: modify(ob, "SUBSURF", levels=2)."""
    m = ob.modifiers.new(kind, kind)
    for k, v in settings.items():
        setattr(m, k, v)
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear()
    ob.data = me
    return ob


def join(obs, name):
    """Merge objects that share one material into a single object at the first one's origin."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    obs[0].name = name
    return obs[0]


def tris(obs):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs if o.type == "MESH")


# ---------------------------------------------------------------- primitives

def box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), mat="walnut", col=(1, 1, 1), bevel=0.004, segments=2, grain=None):
    """A box centred on `loc`, with softened edges. rot in radians."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        w = min(bevel, min(size) * 0.45)
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=w, segments=segments, profile=0.6, affect="EDGES")
    ob = from_bmesh(name, bm, mat, col, 40, grain=grain if grain is not None else size.index(max(size)))
    ob.location, ob.rotation_euler = loc, rot
    bpy.context.view_layer.update()
    return ob


def lathe(name, profile, segments=48, loc=(0, 0, 0), rot=(0, 0, 0), mat="brass", col=(1, 1, 1), smooth_angle=35, arc=math.tau):
    """Revolve [(radius, z), ...] around Z. Repeat a point to force a hard edge."""
    bm = bmesh.new()
    full = abs(arc - math.tau) < 1e-6
    steps = segments if full else segments + 1
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(arc * i / segments), r * math.sin(arc * i / segments), z)) for i in range(steps)])
    for a, b in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % steps
            quad = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            seen = list(dict.fromkeys(quad))
            if len(seen) > 2:
                try:
                    bm.faces.new(seen)
                except ValueError:
                    pass
    ob = from_bmesh(name, bm, mat, col, smooth_angle, grain=2)
    ob.location, ob.rotation_euler = loc, rot
    bpy.context.view_layer.update()
    return ob


def cyl(name, r, h, loc=(0, 0, 0), rot=(0, 0, 0), mat="brass", col=(1, 1, 1), segments=32, bevel=0.002, r2=None):
    """Cylinder (or cone, with r2 = top radius) standing on `loc`, softened rims."""
    t = r if r2 is None else r2
    b = min(bevel, h * 0.4, max(r, t) * 0.4)
    prof = [(0, 0), (max(r - b, 0), 0), (r, b), (t, h - b), (max(t - b, 0), h), (0, h)]
    return lathe(name, prof, segments, loc, rot, mat, col, 40)


def rod(name, a, b, r, mat="brass", col=(1, 1, 1), segments=12, bevel=0.001):
    """Cylinder from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    return cyl(name, r, d.length, a, d.to_track_quat("Z", "Y").to_euler(), mat, col, segments, bevel)


def tube(name, points, r, mat="brass", col=(1, 1, 1), sides=10, closed=False, steps=6, taper=None):
    """Smooth pipe through points (Catmull-Rom). `r` is a radius; `taper` maps 0..1 along the pipe to a factor."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    path = []
    spans = n if closed else n - 1
    for i in range(spans):
        p0 = pts[(i - 1) % n] if closed or i > 0 else pts[0] * 2 - pts[1]
        p1, p2 = pts[i], pts[(i + 1) % n]
        p3 = pts[(i + 2) % n] if closed or i + 2 < n else pts[-1] * 2 - pts[-2]
        for s in range(steps):
            t = s / steps
            path.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    if not closed:
        path.append(pts[-1])
    m = len(path)
    tangents = [((path[(i + 1) % m] if closed or i + 1 < m else path[i]) - (path[i - 1] if closed or i > 0 else path[i])).normalized() for i in range(m)]
    normal = tangents[0].orthogonal().normalized()
    bm = bmesh.new()
    rings = []
    for i in range(m):
        normal = (normal - tangents[i] * normal.dot(tangents[i])).normalized()
        side = tangents[i].cross(normal)
        rr = r * (taper(i / max(1, m - 1)) if taper else 1)
        rings.append([bm.verts.new(path[i] + (normal * math.cos(math.tau * k / sides) + side * math.sin(math.tau * k / sides)) * rr) for k in range(sides)])
    for i in range(m if closed else m - 1):
        a, b = rings[i], rings[(i + 1) % m]
        for k in range(sides):
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    if not closed:
        bm.faces.new(reversed(rings[0])); bm.faces.new(rings[-1])
    return from_bmesh(name, bm, mat, col, 50)


def torus(name, R, r, loc=(0, 0, 0), rot=(0, 0, 0), mat="brass", col=(1, 1, 1), segments=48, sides=12):
    prof = [(R + r * math.cos(math.tau * i / sides), r * math.sin(math.tau * i / sides)) for i in range(sides + 1)]
    ob = lathe(name, prof, segments, loc, rot, mat, col, 180)
    return modify(ob, "WELD", merge_threshold=1e-5)


def sphere(name, r, loc=(0, 0, 0), mat="brass", col=(1, 1, 1), segments=24, squash=(1, 1, 1)):
    prof = [(r * math.sin(math.pi * i / (segments // 2)), -r * math.cos(math.pi * i / (segments // 2))) for i in range(segments // 2 + 1)]
    ob = lathe(name, prof, segments, loc, (0, 0, 0), mat, col, 180)
    ob.data.transform(Matrix.Diagonal((*squash, 1)))
    return ob


def loft(name, sections, mat="walnut", col=(1, 1, 1), closed=True, caps=True, smooth_angle=60):
    """Skin a list of equally long point loops (each a list of xyz)."""
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in s] for s in sections]
    k = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(k if closed else k - 1):
            j = (i + 1) % k
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if caps and closed:
        bm.faces.new(reversed(rings[0])); bm.faces.new(rings[-1])
    return from_bmesh(name, bm, mat, col, smooth_angle)


def text(name, body, size, loc=(0, 0, 0), rot=(0, 0, 0), mat="brass", col=(1, 1, 1), depth=0.001, align="CENTER", spacing=1.0):
    """Raised lettering lying in the local XY plane, reading along +X (Blender's built-in font)."""
    cu = bpy.data.curves.new(name, "FONT")
    cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y, cu.space_character, cu.resolution_u = body, size, depth, align, "CENTER", spacing, 3
    tmp = bpy.data.objects.new(name + "_c", cu)
    bpy.context.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp)
    ob = new_object(name, me, mat, col)
    shade(ob, 0)
    uv_box(ob)
    ob.location, ob.rotation_euler = loc, rot
    bpy.context.view_layer.update()
    return ob
