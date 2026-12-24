"""Shared modelling kit for Room 51. Every prop is built from these helpers.

World: Blender coordinates, Z up. X = east, Y = north (the window wall), Z = height above the floor.
Scale: 1 unit = 5 cm in the real world, so a mouse-sized guest has eyes at Z = 1.6.
"""
import bmesh, bpy, math, os, random
from mathutils import Matrix, Vector, noise as mnoise

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEX = os.path.join(ROOT, "tools", "textures", "out")

# ---------------------------------------------------------------- materials


def rgb(h):
    """'#aabbcc' (sRGB) -> linear rgba, as Blender wants it."""
    if not isinstance(h, str):
        return (*h[:3], 1.0)
    v = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v], 1.0)


def _image(name, data):
    path = os.path.join(TEX, name + ".png")
    img = bpy.data.images.get(name + ".png") or bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return img


def mat(name, color="#ffffff", rough=0.6, metal=0.0, tex=None, rough_tex=None, normal_tex=None, normal=1.0,
        emit=None, emit_strength=0.0, alpha=1.0, cutout=False, two_sided=False):
    """A material that survives the trip to glTF: constants and image textures only.

    tex / rough_tex / normal_tex are file names in tools/textures/out without '.png'. `color` tints `tex`.
    cutout=True uses the alpha channel of `tex` as a hard mask (lace, paper snowflakes, torn paper).
    The same name always returns the same material, so give different looks different names.
    """
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = not two_sided
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = rgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _image(tex, False)
        if color.lower() != "#ffffff":
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs[0].default_value = 1.0
            mix.inputs[7].default_value = rgb(color)
            nt.links.new(t.outputs["Color"], mix.inputs[6])
            nt.links.new(mix.outputs[2], b.inputs["Base Color"])
        else:
            nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
        if cutout:
            math_node = nt.nodes.new("ShaderNodeMath")
            math_node.operation = "GREATER_THAN"
            math_node.inputs[1].default_value = 0.5
            nt.links.new(t.outputs["Alpha"], math_node.inputs[0])
            nt.links.new(math_node.outputs[0], b.inputs["Alpha"])
    if rough_tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _image(rough_tex, True)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs[0])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
    if normal_tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _image(normal_tex, True)
        n = nt.nodes.new("ShaderNodeNormalMap")
        n.inputs["Strength"].default_value = normal
        nt.links.new(t.outputs["Color"], n.inputs["Color"])
        nt.links.new(n.outputs["Normal"], b.inputs["Normal"])
    if emit:
        b.inputs["Emission Color"].default_value = rgb(emit)
        b.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
    return m


_TILED = {
    # name: (default metal, extra mat() arguments)
    "birch": {}, "oak": {}, "pine": {}, "plaster": {}, "brick": {}, "mortar": {}, "cork": {},
    "tin": {"metal": 1.0}, "brass": {"metal": 1.0}, "paper": {}, "felt": {}, "linen": {}, "gingham": {},
    "knit_red": {}, "knit_cream": {}, "knit_green": {}, "nordic": {},
}


def lib(name, tint="#ffffff", key=None, **more):
    """A tileable library material: lib('birch'), lib('felt', '#8c1a1a'). One UV unit = one repeat of the tile."""
    args = dict(tex=name + "_c", rough_tex=name + "_r", normal_tex=name + "_n", color=tint)
    args.update(_TILED.get(name, {}))
    args.update(more)
    return mat(key or (name if tint.lower() == "#ffffff" and not more else f"{name}_{tint.strip('#')}{''.join(f'_{k}{v}' for k, v in more.items())}"), **args)


def label(name, rough=0.7, normal=0.25, **more):
    """A printed label or picture: tools/textures/out/<name>.png over faint paper grain."""
    return mat("label_" + name, tex=name, rough=rough, **more)


# ---------------------------------------------------------------- objects


def obj(name, mesh, *mats, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    for m in mats:
        if m:
            mesh.materials.append(m)
    o.location, o.rotation_euler = loc, rot
    return o


def from_bm(name, bm, *mats, smooth=40, **kw):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    o = obj(name, me, *mats, **kw)
    if smooth:
        shade(o, smooth)
    return o


def shade(o, angle=40):
    """Smooth shading, with creases sharper than `angle` degrees kept hard."""
    o.data.shade_smooth()
    o.data.set_sharp_from_angle(angle=math.radians(angle))
    return o


def mesh(name, verts, faces, *mats, uvs=None, **kw):
    """uvs: one (u, v) per vertex."""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    lay = bm.loops.layers.uv.new("UVMap")
    for f in faces:
        face = bm.faces.new([vs[i] for i in f])
        if uvs:
            for loop, i in zip(face.loops, f):
                loop[lay].uv = uvs[i]
    return from_bm(name, bm, *mats, **kw)


def box(name, size, m, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.02, seg=2, uv=1.0, grain="auto"):
    """A bevelled box centred on `loc`. UVs are in world units / `uv`, with texture x (wood grain) along the longest side."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((*size, 1)))
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.49), segments=seg, profile=0.6, affect="EDGES")
    o = from_bm(name, bm, m, loc=loc, rot=rot)
    axis = max(range(3), key=lambda i: size[i]) if grain == "auto" else "xyz".index(grain)
    box_uv(o, uv, axis)
    return o


def box_uv(o, scale=1.0, grain=0, offset=None):
    """Box-projects UVs in object space. `grain` is the axis that texture x follows. Every call gets a random offset."""
    me = o.data
    lay = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    ou, ov = offset or (random.random() * 7, random.random() * 7)
    for p in me.polygons:
        n = max(range(3), key=lambda i: abs(p.normal[i]))
        rest = [i for i in range(3) if i != n]
        u_axis = grain if grain in rest else rest[0]
        v_axis = [i for i in rest if i != u_axis][0]
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            lay.data[li].uv = (co[u_axis] / scale + ou, co[v_axis] / scale + ov)
    return o


def lathe(name, profile, m, seg=48, loc=(0, 0, 0), rot=(0, 0, 0), uv=(1.0, 1.0), smooth=40, arc=360.0, wobble=None):
    """Revolves [(radius, z), ...] around Z. List the outline so that the outside is on the RIGHT going up (bottom to top).

    UV: u = turns * uv[0], v = distance along the profile / uv[1].
    wobble(angle, radius, z) -> radius lets you flute or dent the shape.
    """
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    closed = abs(arc - 360) < 1e-6
    n = seg if closed else seg + 1
    dist = [0.0]
    for a, b in zip(profile, profile[1:]):
        dist.append(dist[-1] + math.dist(a, b))
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))] * n)
            continue
        ring = []
        for i in range(n):
            t = math.radians(arc) * i / seg
            rr = wobble(t, r, z) if wobble else r
            ring.append(bm.verts.new((rr * math.cos(t), rr * math.sin(t), z)))
        rings.append(ring)
    for k in range(len(profile) - 1):
        for i in range(seg):
            j = (i + 1) % n
            quad = [(rings[k][i], i, k), (rings[k][j], i + 1, k), (rings[k + 1][j], i + 1, k + 1), (rings[k + 1][i], i, k + 1)]
            seen, keep = set(), []
            for v, ui, vi in quad:
                if v not in seen:
                    seen.add(v)
                    keep.append((v, ui, vi))
            if len(keep) < 3:
                continue
            f = bm.faces.new([v for v, _, _ in keep])
            for loop, (_, ui, vi) in zip(f.loops, keep):
                loop[lay].uv = (ui / seg * uv[0] * arc / 360, dist[vi] / uv[1])
    return from_bm(name, bm, m, loc=loc, rot=rot, smooth=smooth)


def arc_pts(cx, cz, r, a0, a1, n=6):
    """Points on an arc in degrees, for rounding lathe profiles."""
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def tube(name, points, radius, m, seg=8, closed=False, smooth_steps=0, uv=1.0, caps=True, loc=(0, 0, 0)):
    """Sweeps a circle along points. radius: number, or function of 0..1 along the path. smooth_steps > 0 rounds the path (Catmull-Rom)."""
    pts = [Vector(p) for p in points]
    if smooth_steps:
        out, n = [], len(pts)
        for i in range(n if closed else n - 1):
            p0, p1, p2, p3 = (pts[(i + k) % n] if closed else pts[min(max(i + k, 0), n - 1)] for k in (-1, 0, 1, 2))
            for s in range(smooth_steps):
                t = s / smooth_steps
                out.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        pts = out if closed else out + [pts[-1]]
    n = len(pts)
    rad = radius if callable(radius) else (lambda t: radius)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    tan = [((pts[(i + 1) % n] - pts[i - 1]) if closed else (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])).normalized() for i in range(n)]
    up = Vector((0, 0, 1)) if abs(tan[0].z) < 0.9 else Vector((1, 0, 0))
    side = tan[0].cross(up).normalized()
    rings, dist, d = [], [], 0.0
    for i, p in enumerate(pts):
        if i:
            d += (p - pts[i - 1]).length
            side = (side - tan[i] * side.dot(tan[i])).normalized()
        dist.append(d)
        other = tan[i].cross(side)
        r = rad(i / max(1, n - 1))
        rings.append([bm.verts.new(p + (side * math.cos(a) + other * math.sin(a)) * r) for a in (2 * math.pi * k / seg for k in range(seg))])
    dist.append(d + (pts[0] - pts[-1]).length)
    for i in range(n if closed else n - 1):
        for k in range(seg):
            a, b = rings[i], rings[(i + 1) % n]
            f = bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
            for loop, (du, dv) in zip(f.loops, ((0, 0), (0, 1), (1, 1), (1, 0))):
                loop[lay].uv = (dist[i + du] / uv, (k + dv) / seg)
    if caps and not closed:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    return from_bm(name, bm, m, loc=loc, smooth=50)


def sheet(name, w, h, m, loc=(0, 0, 0), rot=(0, 0, 0), nx=1, ny=1, uv=(0, 0, 1, 1), shape=None):
    """A flat w x h rectangle in its own XZ plane, facing -Y (towards a guest looking north). UV runs over `uv` = (u0, v0, u1, v1).

    shape(u, v) -> offset vector bends it (curling paper, hanging cloth).
    """
    verts, uvs = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            p = Vector(((u - 0.5) * w, 0, (v - 0.5) * h))
            if shape:
                p += Vector(shape(u, v))
            verts.append(p)
            uvs.append((uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * v))
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    return mesh(name, verts, faces, m, uvs=uvs, loc=loc, rot=rot)


def outline(name, pts, depth, m, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, seg=2, uv=1.0, holes=(), face_uv=None):
    """Extrudes a closed 2D outline [(x, z), ...] (counter-clockwise seen from the front) to `depth`; the front face looks towards -Y at y = 0.

    face_uv = (x0, z0, x1, z1): that rectangle fills the texture once on the front; otherwise UVs are world units / uv.
    """
    from mathutils.geometry import tessellate_polygon

    loops = [[Vector((x, 0, z)) for x, z in pts]] + [[Vector((x, 0, z)) for x, z in h] for h in holes]
    flat = [v for l in loops for v in l]
    tris = tessellate_polygon(loops)
    bm = bmesh.new()
    front = [bm.verts.new(v) for v in flat]
    back = [bm.verts.new(v + Vector((0, depth, 0))) for v in flat]
    for a, b, c in tris:
        n = (flat[b] - flat[a]).cross(flat[c] - flat[a])
        a, b, c = (a, b, c) if n.y < 0 else (a, c, b)
        bm.faces.new((front[a], front[b], front[c]))
        bm.faces.new((back[a], back[c], back[b]))
    start = 0
    for l in loops:
        k = len(l)
        for i in range(k):
            a, b = start + i, start + (i + 1) % k
            bm.faces.new((front[a], back[a], back[b], front[b]))
        start += k
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bevel:
        bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts[:], edges=bm.edges[:])
        rim = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.9]
        bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=seg, profile=0.6, affect="EDGES")
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    o = from_bm(name, bm, m, loc=loc, rot=rot)
    box_uv(o, uv, 0, offset=(0, 0))
    if face_uv:
        x0, z0, x1, z1 = face_uv
        lay = o.data.uv_layers["UVMap"]
        for p in o.data.polygons:
            for li in p.loop_indices:
                co = o.data.vertices[o.data.loops[li].vertex_index].co
                lay.data[li].uv = ((co.x - x0) / (x1 - x0), (co.z - z0) / (z1 - z0))
    return o


def ball(name, r, m, loc=(0, 0, 0), seg=24, rings=16, scale=(1, 1, 1), rot=(0, 0, 0), uv=(1, 1)):
    o = lathe(name, [(r * math.sin(math.pi * i / rings) if 0 < i < rings else 0, -r * math.cos(math.pi * i / rings)) for i in range(rings + 1)], m, seg=seg, loc=loc, rot=rot, uv=uv, smooth=180)
    o.data.transform(Matrix.Diagonal((*scale, 1)))
    return o


def apply(o):
    """Bakes modifiers and transform into the mesh."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear()
    o.data = me
    me.transform(o.matrix_world)
    o.matrix_world = Matrix()
    return o


def modify(o, kind, **settings):
    """modify(o, 'SUBSURF', levels=2) adds a modifier and applies it at once (location and rotation are kept)."""
    m = o.modifiers.new(kind.lower(), kind)
    for k, v in settings.items():
        setattr(m, k, v)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear()
    o.data = me
    return o


def join(name, objs, origin=(0, 0, 0)):
    """Merges objects into one mesh whose origin (pivot) is `origin` in world space. Materials and UVs are kept."""
    bpy.context.view_layer.update()
    mats, bm = [], bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    for o in objs:
        me = o.data.copy()
        me.transform(Matrix.Translation(-Vector(origin)) @ o.matrix_world)
        if o.matrix_world.determinant() < 0:
            me.flip_normals()
        remap = []
        for m in o.data.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        me.uv_layers[0].name = "UVMap"
        for p in me.polygons:
            p.material_index = remap[p.material_index] if remap else 0
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        bpy.data.objects.remove(o)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return obj(name, me, *mats, loc=origin)


def jitter(o, amount, size=1.0, seed=0):
    """Pushes vertices around with smooth noise, so things look handmade."""
    s = Vector((seed * 13.7, seed * 7.1, seed * 3.3))
    for v in o.data.vertices:
        v.co += mnoise.noise_vector(v.co / size + s) * amount
    return o


# ---------------------------------------------------------------- roles


def static(o, hit=None):
    """Never moves. Gets baked light. `hit` makes it clickable under that name."""
    o["role"] = "static"
    if hit:
        o["hit"] = hit
    return o


def dynamic(o, hit=None, lit="bake"):
    """Moves at runtime; its origin is its pivot. lit='bake' still gets baked light (small movements),
    lit='probe' is lit live (things that travel, tiny leaves and needles, glass)."""
    o["role"] = "dynamic"
    o["lit"] = lit
    if hit:
        o["hit"] = hit
    return o


def glow(o, hit=None):
    """An emissive surface. The runtime controls its brightness."""
    o["role"] = "dynamic"
    o["lit"] = "glow"
    if hit:
        o["hit"] = hit
    return o


def marker(name, loc, rot=(0, 0, 0)):
    """An empty that the runtime looks up by name (a flame position, a camera target...)."""
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.location, e.rotation_euler = loc, rot
    e["role"] = "marker"
    return e


def stats():
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and o.get("role"):
            me = o.evaluated_get(dg).data
            me.calc_loop_triangles()
            total += len(me.loop_triangles)
            print(f"  {o.name:28s} {len(me.loop_triangles):7d} tris  {o['role']}/{o.get('lit', 'bake')}  hit={o.get('hit', '-')}")
    print(f"  TOTAL {total} tris")
    return total
