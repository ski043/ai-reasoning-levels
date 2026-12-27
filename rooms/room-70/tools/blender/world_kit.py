"""Shared helpers for the giant living room: units, light groups, materials and mesh building.

Blender metres are the giants' metres: 1 m here is 120 units (metres) in the hotel's world.
Blender is Z-up; three.js (x, y, z) becomes blender (x, -z, y) / 120.
"""

import math
import random

import bpy
import numpy as np
from mathutils import Matrix, Vector

UNITS_PER_METRE = 120.0


def from_three(x, y, z):
    return Vector((x, -z, y)) / UNITS_PER_METRE


EYE = from_three(0, 1.6, -5)  # the guest on the balcony: the camera of the panorama
GLOBE_CENTRE = from_three(0, 1, -10)
GLOBE_RADIUS = 36 / UNITS_PER_METRE
TABLE_Z = -12 / UNITS_PER_METRE
FLOOR_Z = TABLE_Z - 0.72
CEILING_Z = FLOOR_Z + 2.88


def heading(azimuth):
    """Unit vector in the horizontal plane; azimuth in degrees, 0 = towards the window, + = to the right."""
    a = math.radians(azimuth)
    return Vector((math.sin(a), math.cos(a), 0))


def seen_at(azimuth, distance, z=0.0):
    """A point in the given compass direction and horizontal distance from the guest's eye, at absolute height z."""
    p = EYE + heading(azimuth) * distance
    return Vector((p.x, p.y, z))


def place(location=(0, 0, 0), yaw=0.0, pitch=0.0, roll=0.0, scale=1.0):
    """Object matrix: roll about Y, then pitch about X, then yaw about Z (degrees)."""
    rot = Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Rotation(math.radians(pitch), 4, "X") @ Matrix.Rotation(math.radians(roll), 4, "Y")
    s = Matrix.Diagonal((*((scale,) * 3 if isinstance(scale, (int, float)) else scale), 1))
    return Matrix.Translation(location) @ rot @ s


# --- light groups -----------------------------------------------------------------------------------

LIGHT_GROUPS = ("fire", "tree", "night", "globe")
LAMPS = []  # (group, light object)
GLOWS = []  # (group, emission strength socket, strength)


def lamp(group, name, location, color, intensity, radius=0.02, glossy=True):
    """A small spherical light. `intensity` is radiant intensity (W/sr), so irradiance is intensity / distance^2."""
    data = bpy.data.lights.new(name, "POINT")
    data.energy = intensity * 4 * math.pi
    data.color = color
    data.shadow_soft_size = radius
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    obj.visible_camera = False
    obj.visible_glossy = glossy
    bpy.context.collection.objects.link(obj)
    LAMPS.append((group, obj))
    return obj


def area_lamp(group, name, location, target, size, color, radiance, glossy=False, spread=180):
    """A rectangular light facing `target`; `radiance` is what its surface shines with."""
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE"
    data.size, data.size_y = size
    data.energy = radiance * math.pi * size[0] * size[1]
    data.color = color
    data.spread = math.radians(spread)
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    obj.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
    obj.visible_camera = False
    obj.visible_glossy = glossy
    bpy.context.collection.objects.link(obj)
    LAMPS.append((group, obj))
    return obj


def glow(group, strength_socket):
    """Registers an emission strength so that it only shines while its light group is rendered."""
    GLOWS.append((group, strength_socket, strength_socket.default_value))


def show_only(group):
    for g, obj in LAMPS:
        obj.hide_render = g != group
    for g, socket, strength in GLOWS:
        socket.default_value = strength if g == group else 0.0


# --- materials --------------------------------------------------------------------------------------


class Material:
    """A thin wrapper around a Principled BSDF node tree."""

    def __init__(self, name, color=(0.5, 0.5, 0.5), roughness=0.5, **inputs):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.nodes = self.material.node_tree.nodes
        self.links = self.material.node_tree.links
        self.bsdf = next(n for n in self.nodes if n.type == "BSDF_PRINCIPLED")
        self.output = next(n for n in self.nodes if n.type == "OUTPUT_MATERIAL")
        self.set(base_color=color, roughness=roughness, **inputs)

    def set(self, **inputs):
        for key, value in inputs.items():
            socket = self.bsdf.inputs[" ".join(w.upper() if w == "ior" else w.capitalize() for w in key.split("_"))]
            if isinstance(value, bpy.types.NodeSocket):
                self.links.new(value, socket)
            elif socket.type == "RGBA":
                socket.default_value = (*value[:3], 1)
            else:
                socket.default_value = value
        return self

    def node(self, kind, inputs=None, **attributes):
        n = self.nodes.new(kind)
        for key, value in attributes.items():
            setattr(n, key, value)
        for key, value in (inputs or {}).items():
            socket = n.inputs[key]
            if isinstance(value, bpy.types.NodeSocket):
                self.links.new(value, socket)
            else:
                socket.default_value = (*value, 1) if socket.type == "RGBA" and len(value) == 3 else value
        return n

    def coords(self, output="Object", scale=(1, 1, 1), rotation=(0, 0, 0)):
        mapping = self.node("ShaderNodeMapping", {"Vector": self.node("ShaderNodeTexCoord").outputs[output], "Scale": scale, "Rotation": rotation})
        return mapping.outputs[0]

    def noise(self, vector=None, scale=5.0, detail=3.0, roughness=0.5, distortion=0.0):
        """Noise in object space by default, so `scale` is in features per metre."""
        vector = vector or self.coords()
        return self.node("ShaderNodeTexNoise", {"Vector": vector, "Scale": scale, "Detail": detail, "Roughness": roughness, "Distortion": distortion}).outputs[0]

    def ramp(self, factor, *stops):
        """Colour ramp from (position, (r, g, b)) stops."""
        n = self.node("ShaderNodeValToRGB", {"Fac": factor})
        elements = n.color_ramp.elements
        while len(elements) < len(stops):
            elements.new(0.5)
        for element, (position, color) in zip(elements, stops):
            element.position = position
            element.color = (*color, 1)
        return n.outputs[0]

    def math(self, operation, a, b=0.5):
        return self.node("ShaderNodeMath", {0: a, 1: b}, operation=operation).outputs[0]

    def bump(self, height, distance=0.001, strength=1.0):
        return self.set(normal=self.node("ShaderNodeBump", {"Height": height, "Distance": distance, "Strength": strength}).outputs[0])

    def image(self, image, interpolation="Cubic"):
        return self.node("ShaderNodeTexImage", image=image, interpolation=interpolation).outputs[0]

    def emit(self, group, color, strength):
        self.set(emission_color=color, emission_strength=strength)
        glow(group, self.bsdf.inputs["Emission Strength"])
        return self

    def pure_emission(self, group, color, strength):
        """Replaces the surface by a plain emitter."""
        e = self.node("ShaderNodeEmission", {"Color": color, "Strength": strength})
        self.links.new(e.outputs[0], self.output.inputs[0])
        glow(group, e.inputs["Strength"])
        return self

    def let_light_through(self, tint=(1, 1, 1)):
        """Glass that does not block light: shadow and diffuse rays pass straight (no caustics needed)."""
        path = self.node("ShaderNodeLightPath")
        straight = self.math("MAXIMUM", path.outputs["Is Shadow Ray"], path.outputs["Is Diffuse Ray"])
        clear = self.node("ShaderNodeBsdfTransparent", {"Color": tint})
        mix = self.node("ShaderNodeMixShader", {0: straight})
        self.links.new(self.bsdf.outputs[0], mix.inputs[1])
        self.links.new(clear.outputs[0], mix.inputs[2])
        self.links.new(mix.outputs[0], self.output.inputs[0])
        return self


def image_from_pil(name, pil_image):
    """Packs a PIL picture into a Blender image (sRGB)."""
    rgba = np.asarray(pil_image.convert("RGBA"), dtype=np.float32)[::-1] / 255
    image = bpy.data.images.new(name, pil_image.width, pil_image.height, alpha=True)
    image.pixels.foreach_set(rgba.ravel())
    image.update()
    return image


# --- meshes -----------------------------------------------------------------------------------------


def add(name, mesh, material=None, matrix=None):
    obj = bpy.data.objects.new(name, mesh)
    if matrix is not None:
        obj.matrix_world = matrix
    if material is not None and not mesh.materials:
        mesh.materials.append(material.material if isinstance(material, Material) else material)
    bpy.context.collection.objects.link(obj)
    return obj


def mesh_from(name, vertices, faces, smooth=True, uvs=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in vertices], [], [tuple(map(int, f)) for f in faces])
    if uvs is not None:
        layer = mesh.uv_layers.new()
        index = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", index)
        layer.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32)[index].ravel())
    if smooth:
        mesh.shade_smooth()
    mesh.update()
    return mesh


def surface(name, fn, nu, nv, wrap_u=False, smooth=True):
    """Mesh of the parametric surface fn(u, v) -> (x, y, z), with u and v arrays in 0..1."""
    u, v = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
    x, y, z = np.broadcast_arrays(*fn(u, v))
    vertices = np.stack([x, y, z], -1).reshape(-1, 3)
    uvs = np.stack([u, v], -1).reshape(-1, 2)
    i = (np.arange(nv)[:, None] * (nu + 1) + np.arange(nu)[None, :]).ravel()
    faces = np.stack([i, i + 1, i + nu + 2, i + nu + 1], -1)
    mesh = mesh_from(name, vertices, faces, smooth, uvs)
    if wrap_u:
        weld(mesh)
    return mesh


def weld(mesh, distance=1e-6):
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=distance)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.shade_smooth()


def lathe(name, profile, segments=64):
    """Surface of revolution around Z from (radius, z) points."""
    profile = np.asarray(profile, dtype=float)

    def fn(u, v):
        t = v * (len(profile) - 1)
        r = np.interp(t, np.arange(len(profile)), profile[:, 0])
        z = np.interp(t, np.arange(len(profile)), profile[:, 1])
        return r * np.cos(u * 2 * np.pi), r * np.sin(u * 2 * np.pi), z

    return surface(name, fn, segments, len(profile) - 1, wrap_u=True)


def smooth_profile(points, steps=8):
    """Catmull-Rom interpolation through 2D or 3D points."""
    p = np.asarray(points, dtype=float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, steps, endpoint=False):
            a, b, c, d = p[i - 1 : i + 3]
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return np.array([*out, p[-2]])


def tube(name, path, radius, sides=10, caps=True):
    """Round tube along a 3D path; radius may be a number or one per point."""
    path = np.asarray(path, dtype=float)
    radii = np.broadcast_to(radius, len(path))
    tangents = np.gradient(path, axis=0)
    tangents /= np.linalg.norm(tangents, axis=1, keepdims=True)
    normal = np.cross(tangents[0], (0, 0, 1) if abs(tangents[0][2]) < 0.9 else (1, 0, 0))
    vertices, faces = [], []
    angles = np.arange(sides) * 2 * np.pi / sides
    for i, (p, t, r) in enumerate(zip(path, tangents, radii)):
        normal = normal - t * normal.dot(t)
        normal /= np.linalg.norm(normal)
        side = np.cross(t, normal)
        vertices += [p + r * (np.cos(a) * normal + np.sin(a) * side) for a in angles]
        if i:
            k = (i - 1) * sides
            faces += [(k + j, k + (j + 1) % sides, k + sides + (j + 1) % sides, k + sides + j) for j in range(sides)]
    if caps:
        faces += [tuple(range(sides))[::-1], tuple(range((len(path) - 1) * sides, len(path) * sides))]
    return mesh_from(name, vertices, faces)


def box_mesh(name, size, bevel=0.0, segments=2):
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, profile=0.5, affect="EDGES")
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if bevel:
        mesh.shade_smooth()
    return mesh


def box(name, lower, upper, material, bevel=0.0, matrix=None):
    """Axis-aligned box between two corners, optionally transformed by `matrix`."""
    lower, upper = Vector(lower), Vector(upper)
    m = Matrix.Translation((lower + upper) / 2)
    return add(name, box_mesh(name, upper - lower, bevel), material, matrix @ m if matrix is not None else m)


def ball_mesh(name, radius=1.0, subdivisions=4):
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.shade_smooth()
    return mesh


def displace(mesh, fn):
    """Moves every vertex to fn(points array) -> points array."""
    points = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", points)
    mesh.vertices.foreach_set("co", np.asarray(fn(points.reshape(-1, 3)), dtype=np.float32).ravel())
    mesh.update()
    return mesh


def warm_white(rng: random.Random):
    """Linear colour of an incandescent fairy light with a little variation."""
    t = rng.uniform(-1, 1)
    return (1.0, 0.42 + 0.06 * t, 0.092 + 0.035 * t)
