"""Materials for Cycles, the three light groups, baking and denoising.

The light is baked in three parts that the engine can mix live:
    lamps   everything the brass switch controls
    fire    the fireplace (flickers)
    ambient moonlight, fairy lights, candles (always on)
"""

import math
import os
import tempfile
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

import geo
import materials
from geo import TAU, lin
from interior import ANCHORS, FIRE_Z, HD, HW, OCULUS, WIN_CX

TEX = os.path.join(os.path.dirname(__file__), "..", "public", "room", "tex")
GROUPS = ("lamps", "fire", "ambient")

WARM = (1.0, 0.63, 0.33)
FIRE = (1.0, 0.38, 0.09)
MOON = (0.40, 0.55, 1.0)

_images = {}
_materials = {}
_lights = []      # (object, group, atlas)
_emitters = []    # (node, strength, group)


def setup_cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == "METAL"
        scene.cycles.device = "GPU"
    except TypeError:
        scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.sample_clamp_indirect = 6.0
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    world = bpy.data.worlds.new("night")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)


def set_world(color, strength):
    bg = bpy.context.scene.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*color, 1)
    bg.inputs["Strength"].default_value = strength


def image(name, non_color=False):
    if name not in _images:
        img = bpy.data.images.load(os.path.join(TEX, f"{name}.webp"))
        if non_color:
            img.colorspace_settings.name = "Non-Color"
        _images[name] = img
    return _images[name]


def material_for(name, tinted):
    key = (name, tinted)
    if key in _materials:
        return _materials[key]
    spec = materials.M[name]
    mat = bpy.data.materials.new(f"{name}{'_t' if tinted else ''}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    diffuse = nt.nodes.new("ShaderNodeBsdfDiffuse")

    color = lin(spec["color"])
    socket = None
    if spec.get("tex"):
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "uv0"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image(spec["tex"])
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs[0].default_value = 1.0
        nt.links.new(tex.outputs["Color"], mul.inputs[6])
        mul.inputs[7].default_value = (*color, 1)
        socket = mul.outputs[2]
    else:
        rgb = nt.nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = (*color, 1)
        socket = rgb.outputs[0]
    if tinted:
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "tint"
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs[0].default_value = 1.0
        nt.links.new(socket, mul.inputs[6])
        nt.links.new(attr.outputs["Color"], mul.inputs[7])
        socket = mul.outputs[2]
    nt.links.new(socket, diffuse.inputs["Color"])
    surface_out = diffuse.outputs["BSDF"]

    if spec.get("glow"):
        hexcolor, strength = spec["glow"]
        emit = nt.nodes.new("ShaderNodeEmission")
        emit.inputs["Color"].default_value = (*lin(hexcolor), 1)
        emit.inputs["Strength"].default_value = strength
        add = nt.nodes.new("ShaderNodeAddShader")
        nt.links.new(surface_out, add.inputs[0])
        nt.links.new(emit.outputs["Emission"], add.inputs[1])
        surface_out = add.outputs["Shader"]
        group = spec.get("switch", "ambient")
        _emitters.append((emit, strength, group))
    nt.links.new(surface_out, out.inputs["Surface"])

    target = nt.nodes.new("ShaderNodeTexImage")
    target.name = "bake_target"
    _materials[key] = mat
    return mat


def assign_materials():
    for obj in geo.OBJECTS:
        tinted = obj.data.color_attributes.get("tint") is not None
        obj.data.materials.clear()
        obj.data.materials.append(material_for(obj["mat"], tinted))
        # glass and shades let their own bulb's light through
        if obj["mat"] in ("shade", "lamp_glass", "lantern_glow", "nose", "star"):
            obj.visible_shadow = False


# ──────────────────────────────── lights ─────────────────────────────────────

def _light(kind, name, pos, color, power, group, atlas="int", radius=0.05, size=None, aim=None):
    data = bpy.data.lights.new(name, kind)
    data.color = color
    data.energy = power
    if kind == "POINT":
        data.shadow_soft_size = radius
    if kind == "AREA":
        data.shape = "RECTANGLE"
        data.size, data.size_y = size
    if kind == "SUN":
        data.angle = math.radians(3)
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = pos
    if aim is not None:
        direction = Vector(aim).normalized()
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    _lights.append((obj, group, atlas))
    return obj


def build_lights():
    for i, (x, y, z, *_rest) in enumerate(ANCHORS["candles"]):
        if ANCHORS["candles"][i][4] == "lamps":
            _light("POINT", f"chand_{i}", (x, y + 0.02, z), WARM, 11.0, "lamps", radius=0.03)
        else:
            _light("POINT", f"candle_{i}", (x, y + 0.02, z), WARM, 1.1, "ambient", radius=0.02)
    x, y, z = ANCHORS["bedsideLamp"]
    _light("POINT", "bedside", (x, y - 0.02, z), WARM, 9.0, "lamps", radius=0.04)
    for i, p in enumerate(ANCHORS["sconces"]):
        _light("POINT", f"sconce_{i}", p, WARM, 7.0, "lamps", radius=0.04)
    # soft bounce from under the roof so the lamps-on room reads evenly
    _light("AREA", "lamp_fill", (0, 2.45, 0.9), (1.0, 0.75, 0.52), 14.0, "lamps", size=(2.6, 1.6), aim=(0, -1, -0.15))

    _light("AREA", "fire_mouth", (2.86, 0.62, FIRE_Z), FIRE, 30.0, "fire", size=(0.8, 0.55), aim=(-1, -0.12, 0))
    _light("POINT", "fire_core", (2.93, 0.46, FIRE_Z), FIRE, 22.0, "fire", radius=0.12)
    _light("POINT", "fire_up", (2.62, 0.75, FIRE_Z), (1.0, 0.45, 0.14), 6.0, "fire", radius=0.2)

    _light("AREA", "moon_window", (WIN_CX, 1.55, -HD - 0.17), MOON, 26.0, "ambient", size=(2.15, 1.7), aim=(0, -0.18, 1))
    _light("SUN", "moon_beam", (0, 5, -8), (0.45, 0.6, 1.0), 0.55, "ambient", aim=(0.28, -0.55, 0.79))
    ox, oy, _ = OCULUS
    _light("AREA", "moon_oculus", (ox, oy, HD - 0.05), MOON, 3.0, "ambient", size=(0.45, 0.45), aim=(0, -0.45, -1))
    _light("AREA", "night_fill", (0, 3.25, 0), (0.38, 0.48, 0.9), 5.0, "ambient", size=(1.6, 3.2), aim=(0, -1, 0))
    tx, ty, tz = ANCHORS["star"]
    _light("POINT", "star_glow", (tx - 0.04, ty + 0.02, tz + 0.12), (1.0, 0.75, 0.35), 2.0, "ambient", radius=0.08)
    for i in range(9):
        a = math.radians(30 + 37 * i)
        y = 0.75 + 0.14 * i
        r = 0.78 * (1 - (y - 0.56) / 1.75) + 0.14
        px, pz = min(tx + r * math.cos(a * 2.3), HW - 0.12), max(tz + r * math.sin(a * 2.3), -HD + 0.12)
        _light("POINT", f"tree_{i}", (px, y, pz), (1.0, 0.66, 0.3), 1.5, "ambient", radius=0.09)
    for i, z in enumerate((-0.8, -0.3, 0.2, 0.7)):
        _light("POINT", f"mantel_{i}", (2.36, 1.42, FIRE_Z + z), (1.0, 0.68, 0.34), 0.35, "ambient", radius=0.06)
    for i, x in enumerate((-1.2, -0.5, 0.3, 1.0)):
        _light("POINT", f"garland_{i}", (x, 2.62 if abs(x) < 0.8 else 2.4, -HD + 0.24), (1.0, 0.7, 0.36), 0.35, "ambient", radius=0.06)

    # outside
    _light("SUN", "ext_moon", (0, 8, 0), (0.5, 0.66, 1.0), 0.85, "ambient", "ext", aim=(0.55, -0.72, -0.42))
    _light("SUN", "ext_giantfire", (0, 2, -9), (1.0, 0.5, 0.2), 0.55, "ambient", "ext", aim=(-0.12, -0.34, 0.93))
    x, y, z = ANCHORS["lampPost"]
    _light("POINT", "ext_lamppost", (x, y, z), (1.0, 0.62, 0.28), 45.0, "ambient", "ext", radius=0.07)
    x, y, z = ANCHORS["deerNose"]
    _light("POINT", "ext_nose", (x, y, z + 0.03), (1.0, 0.1, 0.05), 0.9, "ambient", "ext", radius=0.03)
    _light("AREA", "ext_window", (WIN_CX, 1.45, -HD - 0.34), WARM, 30.0, "lamps", "ext", size=(2.1, 1.3), aim=(0, -0.3, -1))
    _light("AREA", "ext_window_fire", (WIN_CX + 0.2, 1.3, -HD - 0.34), FIRE, 9.0, "fire", "ext", size=(1.6, 1.0), aim=(-0.2, -0.3, -1))
    _light("AREA", "ext_oculus_l", (ox, oy, HD + 0.34), WARM, 4.0, "lamps", "ext", size=(0.45, 0.45), aim=(0, -0.5, 1))
    x, y, z = ANCHORS["doorLantern"]
    _light("POINT", "ext_door", (x, y, z), (1.0, 0.62, 0.28), 14.0, "lamps", "ext", radius=0.06)


def enable(group, atlas):
    """Only this group's lights and glowing surfaces stay on."""
    for obj, g, a in _lights:
        obj.hide_render = not (g == group and a == atlas)
    for node, strength, g in _emitters:
        node.inputs["Strength"].default_value = strength if (group is None or g == group) else 0.0
    if atlas == "ext" and group == "ambient":
        set_world((0.075, 0.115, 0.25), 1.0)
    else:
        set_world((0, 0, 0), 0.0)


def enable_all():
    for obj, _g, _a in _lights:
        obj.hide_render = False
    for node, strength, _g in _emitters:
        node.inputs["Strength"].default_value = strength
    set_world((0.075, 0.115, 0.25), 0.6)


# ─────────────────────────────── unwrapping ──────────────────────────────────

def _select(objects):
    for obj in bpy.context.view_layer.objects:
        obj.select_set(False)
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def unwrap(objects, size):
    """One shared, non-overlapping atlas for the given objects."""
    for obj in objects:
        mesh = obj.data
        layer = mesh.uv_layers.get("uv1") or mesh.uv_layers.new(name="uv1")
        mesh.uv_layers.active = layer
    _select(objects)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    margin = 3.0 / size
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin, area_weight=0.0, correct_aspect=True,
                             scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


# ───────────────────────────────── denoise ───────────────────────────────────

def denoise(rgb):
    """Intel's denoiser (through the compositor) on an HxWx3 float image."""
    h, w, _ = rgb.shape
    scene = bpy.context.scene
    buf = np.ones((h, w, 4), np.float32)
    buf[..., :3] = rgb
    img = bpy.data.images.new("noisy", w, h, alpha=True, float_buffer=True)
    img.pixels.foreach_set(buf.ravel())
    tree = bpy.data.node_groups.new("denoise", "CompositorNodeTree")
    previous = scene.compositing_node_group
    scene.compositing_node_group = tree
    src = tree.nodes.new("CompositorNodeImage")
    src.image = img
    node = tree.nodes.new("CompositorNodeDenoise")
    tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    out = tree.nodes.new("NodeGroupOutput")
    tree.links.new(src.outputs[0], node.inputs["Image"])
    tree.links.new(node.outputs[0], out.inputs[0])

    cam = bpy.data.cameras.new("denoise_cam")
    cam_obj = bpy.data.objects.new("denoise_cam", cam)
    scene.collection.objects.link(cam_obj)
    old_camera = scene.camera
    scene.camera = cam_obj
    r = scene.render
    saved = (r.resolution_x, r.resolution_y, r.filepath, r.image_settings.file_format, r.image_settings.color_depth,
             scene.view_settings.view_transform)
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    path = os.path.join(tempfile.gettempdir(), f"globe_denoise_{os.getpid()}.exr")
    r.filepath = path
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    scene.view_settings.view_transform = "Raw"
    bpy.ops.render.render(write_still=True)
    result = bpy.data.images.load(path)
    data = np.empty(w * h * 4, np.float32)
    result.pixels.foreach_get(data)
    out_rgb = data.reshape(h, w, 4)[..., :3].copy()
    bpy.data.images.remove(result)
    bpy.data.images.remove(img)
    bpy.data.node_groups.remove(tree)
    bpy.data.objects.remove(cam_obj)
    scene.compositing_node_group = previous
    scene.camera = old_camera
    r.resolution_x, r.resolution_y, r.filepath, r.image_settings.file_format, r.image_settings.color_depth = saved[:5]
    scene.view_settings.view_transform = saved[5]
    os.remove(path)
    return out_rgb


# ───────────────────────────────── baking ────────────────────────────────────

def merge(objects, name):
    """One temporary mesh out of many objects.

    Cycles bakes object by object and sets itself up anew each time, which takes
    far longer than the baking; a single mesh is baked in one go. The original
    objects are hidden meanwhile, and results are copied back by index range."""
    verts, faces, slots, mats, uvs, tints, normals, ranges = [], [], [], [], [], [], [], []
    loops = 0
    for obj in objects:
        mesh = obj.data
        base = len(verts)
        verts.extend(tuple(v.co) for v in mesh.vertices)
        mat = mesh.materials[0]
        if mat not in mats:
            mats.append(mat)
        for poly in mesh.polygons:
            faces.append([base + i for i in poly.vertices])
            slots.append(mats.index(mat))
        data = np.empty(len(mesh.loops) * 2, np.float32)
        mesh.uv_layers["uv0"].uv.foreach_get("vector", data)
        uvs.append(data)
        tint = mesh.color_attributes.get("tint")
        colors = np.ones(len(mesh.loops) * 4, np.float32)
        if tint is not None:
            tint.data.foreach_get("color", colors)
        tints.append(colors)
        corner = np.empty(len(mesh.loops) * 3, np.float32)
        mesh.corner_normals.foreach_get("vector", corner)
        normals.append(corner)
        ranges.append((obj, base, len(mesh.vertices), loops, len(mesh.loops)))
        loops += len(mesh.loops)

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for mat in mats:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set("material_index", slots)
    mesh.uv_layers.new(name="uv0").uv.foreach_set("vector", np.concatenate(uvs))
    attr = mesh.color_attributes.new("tint", "FLOAT_COLOR", "CORNER")
    attr.data.foreach_set("color", np.concatenate(tints))
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.normals_split_custom_set(np.concatenate(normals).reshape(-1, 3))
    assert len(mesh.loops) == loops and len(mesh.vertices) == len(verts)
    merged = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(merged)
    for obj in objects:
        obj.hide_render = True
        obj.hide_viewport = True
    return merged, ranges


def unmerge(merged, objects):
    mesh = merged.data
    bpy.data.objects.remove(merged)
    bpy.data.meshes.remove(mesh)
    for obj in objects:
        obj.hide_render = False
        obj.hide_viewport = False


def bake_maps(atlas, size, samples):
    """Returns {group: HxWx3 float array} for every object of this atlas."""
    scene = bpy.context.scene
    objects = [o for o in geo.OBJECTS if o["bake"] == "map" and o["atlas"] == atlas]
    merged, ranges = merge(objects, f"all_maps_{atlas}")
    t = time.time()
    unwrap([merged], size)
    print(f"  unwrapped {atlas}: {len(merged.data.polygons)} faces in {time.time() - t:.0f}s", flush=True)
    results = {}
    scene.cycles.samples = samples
    for group in GROUPS:
        t = time.time()
        enable(group, atlas)
        target = bpy.data.images.new(f"lm_{atlas}_{group}", size, size, alpha=True, float_buffer=True)
        for mat in _materials.values():
            node = mat.node_tree.nodes["bake_target"]
            node.image = target
            node.select = True
            mat.node_tree.nodes.active = node
        _select([merged])
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=6, margin_type="EXTEND",
                            use_clear=True, target="IMAGE_TEXTURES")
        data = np.empty(size * size * 4, np.float32)
        target.pixels.foreach_get(data)
        rgb = data.reshape(size, size, 4)[..., :3].copy()
        results[group] = denoise(rgb)
        bpy.data.images.remove(target)
        print(f"  baked {atlas}/{group} in {time.time() - t:.0f}s, max {results[group].max():.2f}", flush=True)

    uv = np.empty(len(merged.data.loops) * 2, np.float32)
    merged.data.uv_layers["uv1"].uv.foreach_get("vector", uv)
    for obj, _vs, _vn, ls, ln in ranges:
        layer = obj.data.uv_layers.get("uv1") or obj.data.uv_layers.new(name="uv1")
        layer.uv.foreach_set("vector", uv[ls * 2:(ls + ln) * 2])
    unmerge(merged, objects)
    return results


def bake_vertices(atlas, samples):
    """Per-vertex light for foliage, fur and other fiddly things."""
    scene = bpy.context.scene
    objects = [o for o in geo.OBJECTS if o["bake"] == "vertex" and o["atlas"] == atlas]
    merged, ranges = merge(objects, f"all_vertices_{atlas}")
    scene.cycles.samples = samples
    for group in GROUPS:
        merged.data.color_attributes.new(f"b_{group}", "FLOAT_COLOR", "POINT")
    count = len(merged.data.vertices)
    results = {}
    for group in GROUPS:
        t = time.time()
        enable(group, atlas)
        attrs = merged.data.color_attributes
        attrs.active_color = attrs[f"b_{group}"]
        _select([merged])
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
        data = np.empty(count * 4, np.float32)
        attrs[f"b_{group}"].data.foreach_get("color", data)
        results[group] = data.reshape(-1, 4)
        print(f"  baked {atlas}/{group} on {count} vertices in {time.time() - t:.0f}s", flush=True)
    for obj, vs, vn, _ls, _ln in ranges:
        for group in GROUPS:
            attr = obj.data.color_attributes.new(f"b_{group}", "FLOAT_COLOR", "POINT")
            attr.data.foreach_set("color", results[group][vs:vs + vn].reshape(-1))
    unmerge(merged, objects)


def preview(path, eye, target, fov=55.0, size=(1280, 720), samples=96, lights="all"):
    """A Cycles photo of the scene, to judge composition and light."""
    scene = bpy.context.scene
    if lights == "all":
        enable_all()
    cam = bpy.data.cameras.new("preview")
    cam.sensor_fit = "VERTICAL"
    cam.angle_y = math.radians(fov)
    obj = bpy.data.objects.new("preview", cam)
    scene.collection.objects.link(obj)
    obj.location = eye
    forward = (Vector(target) - Vector(eye)).normalized()
    right = forward.cross(Vector((0, 1, 0))).normalized()
    up = right.cross(forward)
    obj.rotation_euler = Matrix((right, up, -forward)).transposed().to_euler()
    scene.camera = obj
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = size[0], size[1], 100
    r.image_settings.file_format = "PNG"
    r.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.25
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    scene.cycles.use_denoising = False
    bpy.data.objects.remove(obj)
    bpy.data.cameras.remove(cam)
