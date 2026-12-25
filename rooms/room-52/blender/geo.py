"""Mesh building blocks. Everything is authored Y-up, in the same coordinates
three.js uses, so nothing has to be converted on the way out.

Every mesh object carries the metadata the exporter and the engine need:
    mat    material name (one per object)
    group  how the engine treats it: shell, fixed, loose:<name>, ext, ...
    bake   "map" (lightmap), "vertex" (per-vertex light) or "none"
    atlas  "int" or "ext"
"""

import math

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils import noise as mnoise

TAU = math.tau

OBJECTS = []  # every exportable object, in creation order

# ──────────────────────────────── mesh core ──────────────────────────────────


def make(name, verts, faces, uvs=None, *, mat, group="fixed", bake="map", atlas="int",
         smooth=True, sharp=40, tint=None):
    """Create a Blender object. `uvs` is one (u, v) per face corner, in order."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    mesh.update()
    layer = mesh.uv_layers.new(name="uv0")
    if uvs is not None:
        flat = np.asarray(uvs, dtype=np.float32).reshape(-1)
        assert len(flat) == len(mesh.loops) * 2, f"{name}: {len(flat) // 2} uvs for {len(mesh.loops)} corners"
        layer.data.foreach_set("uv", flat)
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.set_sharp_from_angle(angle=math.radians(sharp))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj["mat"] = mat
    obj["group"] = group
    obj["bake"] = bake
    obj["atlas"] = atlas
    if tint is not None:
        attr = mesh.color_attributes.new("tint", "FLOAT_COLOR", "CORNER")
        colors = np.tile(np.array([*tint, 1.0], dtype=np.float32), (len(mesh.loops), 1))
        attr.data.foreach_set("color", colors.reshape(-1))
    OBJECTS.append(obj)
    return obj


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def lin(hex_string):
    h = hex_string.lstrip("#")
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def xform(verts, at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    """Scale, then rotate (XYZ Euler, radians), then move a list of points."""
    m = (Matrix.Translation(Vector(at))
         @ Matrix.Rotation(rot[2], 4, "Z")
         @ Matrix.Rotation(rot[1], 4, "Y")
         @ Matrix.Rotation(rot[0], 4, "X")
         @ Matrix.Diagonal((*scale, 1.0)))
    return [tuple(m @ Vector(v)) for v in verts]


def box_uvs(verts, faces, scale=1.0, rotate=False, offset=(0.0, 0.0)):
    """Project each face along its dominant axis. `scale` = metres per tile."""
    sx, sy = scale if isinstance(scale, (tuple, list)) else (scale, scale)
    uvs = []
    for face in faces:
        pts = [Vector(verts[i]) for i in face]
        n = Vector((0, 0, 0))
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x), (a.x - b.x) * (a.y + b.y)))
        ax = max(range(3), key=lambda k: abs(n[k]))
        for p in pts:
            if ax == 0:
                u, v = (-p.z if n.x > 0 else p.z), p.y
            elif ax == 1:
                u, v = p.x, (-p.z if n.y > 0 else p.z)
            else:
                u, v = (p.x if n.z > 0 else -p.x), p.y
            if rotate:
                u, v = v, u
            uvs.append((u / sx + offset[0], v / sy + offset[1]))
    return uvs


# ─────────────────────────────── primitives ──────────────────────────────────

def rounded_box(size, radius=0.01, seg=2):
    """A box with rounded edges, centred on the origin."""
    half = [s / 2 for s in size]
    r = max(min(radius, min(half) * 0.98), 0.0)

    def samples(h):
        if r <= 0:
            return [-h, h]
        offsets = [r * math.tan(math.pi / 4 * k / seg) for k in range(seg + 1)]
        inner = h - r
        out = [-inner - o for o in reversed(offsets)]
        out += [inner + o for o in offsets]
        if inner < 1e-6:
            del out[seg + 1]
        return out

    axes = [samples(h) for h in half]
    verts, faces, index = [], [], {}

    def point(p):
        c = [max(-(half[k] - r), min(half[k] - r, p[k])) for k in range(3)]
        d = Vector((p[0] - c[0], p[1] - c[1], p[2] - c[2]))
        if d.length > 1e-9 and r > 0:
            d = d.normalized() * r
            q = (c[0] + d.x, c[1] + d.y, c[2] + d.z)
        else:
            q = p
        key = (round(q[0], 6), round(q[1], 6), round(q[2], 6))
        if key not in index:
            index[key] = len(verts)
            verts.append(q)
        return index[key]

    for axis in range(3):
        u_axis, v_axis = [(1, 2), (2, 0), (0, 1)][axis]
        for sign in (-1, 1):
            us, vs = axes[u_axis], axes[v_axis]
            for i in range(len(us) - 1):
                for j in range(len(vs) - 1):
                    quad = []
                    for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        p = [0.0, 0.0, 0.0]
                        p[axis] = sign * half[axis]
                        p[u_axis] = us[i + du]
                        p[v_axis] = vs[j + dv]
                        quad.append(point(p))
                    if sign < 0:
                        quad.reverse()
                    clean = []
                    for q in quad:
                        if q not in clean:
                            clean.append(q)
                    if len(clean) >= 3:
                        faces.append(clean)
    return verts, faces


def box(name, size, at=(0, 0, 0), *, rot=(0, 0, 0), radius=0.008, seg=2, tex=1.0, grain=False,
        uv_offset=None, **kw):
    verts, faces = rounded_box(size, radius, seg)
    if uv_offset is None:
        uv_offset = ((at[0] * 0.37 + at[2] * 0.71) % 1.0, (at[1] * 0.53 + at[0] * 0.19) % 1.0)
    uvs = box_uvs(verts, faces, tex, grain, uv_offset)
    return make(name, xform(verts, at, rot), faces, uvs, **kw)


def surface(name, fn, nu, nv, *, uv=(1.0, 1.0), wrap_u=False, flip=False, **kw):
    """A grid over fn(u, v) -> (x, y, z) with u, v in 0..1."""
    cols = nu if wrap_u else nu + 1
    verts = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(cols)]
    faces, uvs = [], []
    for j in range(nv):
        for i in range(nu):
            i2 = (i + 1) % cols if wrap_u else i + 1
            quad = [j * cols + i, j * cols + i2, (j + 1) * cols + i2, (j + 1) * cols + i]
            corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if flip:
                quad.reverse()
                corners.reverse()
            faces.append(quad)
            uvs += [(a / nu * uv[0], b / nv * uv[1]) for a, b in corners]
    return make(name, verts, faces, uvs, **kw)


def lathe(name, profile, at=(0, 0, 0), *, segments=32, rot=(0, 0, 0), scale=(1, 1, 1), tex=1.0, **kw):
    """Revolve a list of (radius, height) points around the vertical axis."""
    length = [0.0]
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        length.append(length[-1] + math.hypot(r1 - r0, y1 - y0))
    mean_r = max(sum(r for r, _ in profile) / len(profile), 0.02)
    around = max(1, round(TAU * mean_r / tex))
    verts = []
    for r, y in profile:
        for i in range(segments):
            a = TAU * i / segments
            verts.append((r * math.cos(a), y, -r * math.sin(a)))
    faces, uvs = [], []
    for j in range(len(profile) - 1):
        for i in range(segments):
            i2 = (i + 1) % segments
            quad = [j * segments + i, j * segments + i2, (j + 1) * segments + i2, (j + 1) * segments + i]
            corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            keep = []
            for q, c in zip(quad, corners):
                r = profile[c[1]][0]
                if r < 1e-6 and any(k[1][1] == c[1] for k in keep):
                    continue
                keep.append((q, c))
            if len(keep) < 3:
                continue
            faces.append([k[0] for k in keep])
            uvs += [(c[0] / segments * around, length[c[1]] / tex) for _, c in keep]
    obj = make(name, xform(verts, at, rot, scale), faces, uvs, **kw)
    # weld the poles so smooth shading has a single normal there
    weld(obj)
    return obj


def weld(obj, distance=1e-5):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=distance)
    bm.to_mesh(obj.data)
    bm.free()


def cylinder(name, radius, height, at=(0, 0, 0), *, top=None, segments=16, bevel=0.0, rot=(0, 0, 0), tex=1.0, **kw):
    """Standing on `at` (its base)."""
    top = radius if top is None else top
    b = min(bevel, radius * 0.5, top * 0.5 if top > 0 else radius, height * 0.45)
    if b > 0:
        profile = [(0, 0), (radius - b, 0), (radius, b), (top, height - b), (top - b, height), (0, height)]
    else:
        profile = [(0, 0), (radius, 0), (top, height), (0, height)]
    return lathe(name, profile, at, segments=segments, rot=rot, tex=tex, **kw)


def sphere(name, radius, at=(0, 0, 0), *, segments=20, rings=12, scale=(1, 1, 1), rot=(0, 0, 0), tex=1.0, **kw):
    profile = [(radius * math.sin(math.pi * j / rings), -radius * math.cos(math.pi * j / rings)) for j in range(rings + 1)]
    profile[0] = (0.0, -radius)
    profile[-1] = (0.0, radius)
    return lathe(name, profile, at, segments=segments, rot=rot, scale=scale, tex=tex, **kw)


def tube(name, points, radius, *, segments=8, caps=True, tex=1.0, closed=False, **kw):
    """Sweep a circle along a polyline. `radius` may be a function of 0..1."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    lengths = [0.0]
    for a, b in zip(pts, pts[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    total = lengths[-1] or 1.0
    frames = []
    normal = None
    for i in range(n):
        if closed:
            t = (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
        else:
            t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        if normal is None:
            helper = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
            normal = t.cross(helper).normalized()
        else:
            normal = (normal - t * normal.dot(t)).normalized()
        frames.append((t, normal, t.cross(normal)))
    verts = []
    for i, (t, a, b) in enumerate(frames):
        r = radius(lengths[i] / total) if callable(radius) else radius
        for k in range(segments):
            angle = TAU * k / segments
            verts.append(tuple(pts[i] + (a * math.cos(angle) + b * math.sin(angle)) * r))
    faces, uvs = [], []
    spans = n if closed else n - 1
    for i in range(spans):
        j = (i + 1) % n
        u0, u1 = lengths[i] / tex, (lengths[i + 1] if i + 1 < n else total) / tex
        for k in range(segments):
            k2 = (k + 1) % segments
            faces.append([i * segments + k, i * segments + k2, j * segments + k2, j * segments + k])
            uvs += [(k / segments, u0), ((k + 1) / segments, u0), ((k + 1) / segments, u1), (k / segments, u1)]
    if caps and not closed:
        for ring, flip in ((0, True), (n - 1, False)):
            face = [ring * segments + k for k in range(segments)]
            if flip:
                face.reverse()
            faces.append(face)
            uvs += [(0.5 + 0.5 * math.cos(TAU * k / segments), 0.5 + 0.5 * math.sin(TAU * k / segments)) for k in range(segments)]
    return make(name, verts, faces, uvs, **kw)


def extrude(name, outline, depth, at=(0, 0, 0), *, rot=(0, 0, 0), bevel=0.0, tex=1.0, **kw):
    """Extrude a 2-D outline (x, y), counter-clockwise, along +z, centred."""
    n = len(outline)
    cx = sum(p[0] for p in outline) / n
    cy = sum(p[1] for p in outline) / n

    def ring(z, shrink):
        out = []
        for i, (x, y) in enumerate(outline):
            if shrink:
                px, py = outline[i - 1]
                qx, qy = outline[(i + 1) % n]
                e1 = Vector((x - px, y - py)).normalized()
                e2 = Vector((qx - x, qy - y)).normalized()
                n1 = Vector((-e1.y, e1.x))
                n2 = Vector((-e2.y, e2.x))
                m = (n1 + n2)
                m = m.normalized() if m.length > 1e-6 else n1
                k = shrink / max(0.35, m.dot(n1))
                out.append((x + m.x * k, y + m.y * k, z))
            else:
                out.append((x, y, z))
        return out

    h = depth / 2
    rings = [ring(-h, bevel), ring(-h + bevel, 0), ring(h - bevel, 0), ring(h, bevel)] if bevel else [ring(-h, 0), ring(h, 0)]
    verts = [v for r in rings for v in r]
    faces = []
    for r in range(len(rings) - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append([r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i])
    faces.append([i for i in range(n)][::-1])
    faces.append([(len(rings) - 1) * n + i for i in range(n)])
    uvs = box_uvs(verts, faces, tex)
    return make(name, xform(verts, at, rot), faces, uvs, **kw)


def poly(name, verts, faces, *, tex=1.0, rotate=False, **kw):
    """Flat hand-made faces with box-projected uvs."""
    return make(name, verts, faces, box_uvs(verts, faces, tex, rotate), **kw)


# ─────────────────────────────── soft shapes ─────────────────────────────────

def superellipsoid(name, size, at=(0, 0, 0), *, e1=0.5, e2=0.5, nu=36, nv=20, pinch=0.0, sag=0.0,
                   rot=(0, 0, 0), tex=1.0, **kw):
    """Cushions and pillows. e1/e2 < 1 squares the shape off."""
    a, b, c = size[0] / 2, size[1] / 2, size[2] / 2

    def signed(v, e):
        return math.copysign(abs(v) ** e, v)

    def fn(u, v):
        phi = (v - 0.5) * math.pi
        theta = (u - 0.5) * TAU
        cp = signed(math.cos(phi), e1)
        x = a * cp * signed(math.cos(theta), e2)
        z = -c * cp * signed(math.sin(theta), e2)
        y = b * signed(math.sin(phi), e1)
        if pinch:
            corner = (abs(x / a) * abs(z / c)) ** 3
            y *= 1 - pinch * corner
        if sag:
            r = max(0.0, 1 - (x / a) ** 2 - (z / c) ** 2)
            y -= sag * r * (1 if y > 0 else 0)
        return tuple(Matrix.Translation(Vector(at)) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y")
                     @ Matrix.Rotation(rot[0], 4, "X") @ Vector((x, y, z)))

    obj = surface(name, fn, nu, nv, uv=(size[0] * 2 / tex, size[2] / tex), wrap_u=True, **kw)
    weld(obj)
    return obj


def blob(name, parts, *, voxel=0.015, smooth_iterations=6, decimate=1.0, mat, group="fixed",
         bake="vertex", atlas="int", tint_fn=None):
    """Melt ellipsoids [(centre, radii, rotation)] into one organic skin."""
    verts, faces = [], []
    for centre, radii, rot in parts:
        v, f = [], []
        segments, rings = 20, 14
        for j in range(rings + 1):
            phi = math.pi * j / rings - math.pi / 2
            for i in range(segments):
                th = TAU * i / segments
                v.append((radii[0] * math.cos(phi) * math.cos(th), radii[1] * math.sin(phi), -radii[2] * math.cos(phi) * math.sin(th)))
        for j in range(rings):
            for i in range(segments):
                i2 = (i + 1) % segments
                f.append([j * segments + i, j * segments + i2, (j + 1) * segments + i2, (j + 1) * segments + i])
        base = len(verts)
        verts += xform(v, centre, rot)
        faces += [[base + i for i in face] for face in f]

    mesh = bpy.data.meshes.new(name + "_raw")
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name + "_raw", mesh)
    bpy.context.scene.collection.objects.link(obj)
    remesh = obj.modifiers.new("remesh", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = voxel
    smooth = obj.modifiers.new("smooth", "SMOOTH")
    smooth.iterations = smooth_iterations
    smooth.factor = 0.6
    if decimate < 1:
        dec = obj.modifiers.new("decimate", "DECIMATE")
        dec.ratio = decimate
    dg = bpy.context.evaluated_depsgraph_get()
    result = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    out_verts = [tuple(v.co) for v in result.vertices]
    out_faces = [list(p.vertices) for p in result.polygons]
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    bpy.data.meshes.remove(result)
    out = make(name, out_verts, out_faces, box_uvs(out_verts, out_faces, 0.3), mat=mat, group=group,
               bake=bake, atlas=atlas, sharp=180)
    if tint_fn:
        set_tint(out, tint_fn)
    return out


def set_tint(obj, fn):
    """Colour every corner from its vertex position: fn(Vector) -> linear rgb."""
    mesh = obj.data
    attr = mesh.color_attributes.get("tint") or mesh.color_attributes.new("tint", "FLOAT_COLOR", "CORNER")
    colors = np.ones((len(mesh.loops), 4), dtype=np.float32)
    cache = {}
    for i, loop in enumerate(mesh.loops):
        vi = loop.vertex_index
        if vi not in cache:
            cache[vi] = fn(mesh.vertices[vi].co)
        colors[i, :3] = cache[vi]
    attr.data.foreach_set("color", colors.reshape(-1))


def fbm(p, octaves=4, scale=1.0):
    total, amp, freq = 0.0, 0.5, scale
    for _ in range(octaves):
        total += amp * mnoise.noise(Vector(p) * freq)
        amp *= 0.5
        freq *= 2.03
    return total


def displace(obj, fn):
    """Move every vertex by fn(position, normal) -> offset vector."""
    mesh = obj.data
    mesh.update()
    normals = [v.normal.copy() for v in mesh.vertices]
    for v, n in zip(mesh.vertices, normals):
        v.co += fn(v.co, n)
    mesh.update()


# ─────────────────────────────── foliage ─────────────────────────────────────

class Needles:
    """Collects thousands of single needles into one double-sided mesh."""

    def __init__(self, rng):
        self.rng = rng
        self.verts = []
        self.faces = []
        self.uvs = []
        self.tints = []

    def add(self, base, direction, length, width, color):
        d = Vector(direction).normalized()
        side = d.cross(Vector((self.rng.uniform(-1, 1), self.rng.uniform(0.3, 1), self.rng.uniform(-1, 1))))
        side = side.normalized() * width * 0.5
        base = Vector(base)
        tip = base + d * length
        i = len(self.verts)
        self.verts += [tuple(base - side), tuple(base + side), tuple(tip)]
        self.faces.append([i, i + 1, i + 2])
        self.uvs += [(0, 0), (1, 0), (0.5, 1)]
        self.tints += [color, color, tuple(c * 1.5 for c in color)]

    def twig(self, start, end, *, count, length, width, colors, spread=0.9):
        a, b = Vector(start), Vector(end)
        axis = (b - a)
        forward = axis.normalized()
        helper = Vector((0, 1, 0)) if abs(forward.y) < 0.9 else Vector((1, 0, 0))
        s = forward.cross(helper).normalized()
        t = forward.cross(s)
        for k in range(count):
            f = (k + self.rng.random()) / count
            angle = self.rng.uniform(0, TAU)
            out = (s * math.cos(angle) + t * math.sin(angle)) * spread + forward * self.rng.uniform(0.35, 1.0)
            color = colors[self.rng.randrange(len(colors))]
            self.add(a + axis * f, out, length * self.rng.uniform(0.75, 1.2), width, color)

    def build(self, name, *, mat="needles", group="fixed", atlas="int"):
        obj = make(name, self.verts, self.faces, self.uvs, mat=mat, group=group, bake="vertex",
                   atlas=atlas, smooth=False)
        attr = obj.data.color_attributes.new("tint", "FLOAT_COLOR", "CORNER")
        colors = np.ones((len(self.tints), 4), dtype=np.float32)
        colors[:, :3] = np.array(self.tints, dtype=np.float32)
        attr.data.foreach_set("color", colors.reshape(-1))
        return obj
