"""Bakes the room's indirect and direct light into two lightmaps and exports it.

    lamps  - everything the room's own lamps do (faded by the light switch)
    sea    - light coming in through the window and skylight (recoloured live
             when the neighbour opens its eye)

Both are stored as gamma-2.2 WebP; `public/room/room.json` records the scale.
"""

import json
import math
import os
import time

import bpy
import numpy as np
from PIL import Image

import kit
import render
from build_room import H, X0, X1, Z0, Z1

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, "public", "room")
WORK = os.path.join(ROOT, ".tools", "bake")

SIZE = int(os.environ.get("BAKE_SIZE", "4096"))
SAMPLES = int(os.environ.get("BAKE_SAMPLES", "384"))

NO_LIGHTMAP = ("glass",)          # material names drawn by their own shaders
EMITTERS = ("lamp_glass", "lamp_shade", "lamp_green", "corridor")


def log(*args):
    print("[bake]", *args, flush=True)


SMALL = 0.46  # metres: parts smaller than this get per-vertex light instead of atlas space


def is_small(obj):
    if obj.get("group") == "chandelier":
        return True
    corners = np.array([v.co for v in obj.data.vertices])
    return float(np.linalg.norm(corners.max(axis=0) - corners.min(axis=0))) < SMALL


def drop_hidden_faces():
    """Faces pressed against the floor, ceiling or walls are never seen."""
    import bmesh

    removed = 0
    for obj in kit.registry:
        if obj.name.startswith(("floor", "ceiling", "wall_")):
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.normal_update()
        doomed = []
        for face in bm.faces:
            n = kit.from_blender(face.normal)
            c = kit.from_blender(face.calc_center_median())
            if (
                (n.y < -0.95 and c.y < 0.015)
                or (n.y > 0.95 and c.y > H - 0.004)
                or (n.z < -0.95 and c.z < Z0 + 0.004)
                or (n.z > 0.95 and c.z > Z1 - 0.004)
                or (n.x < -0.95 and c.x < X0 + 0.004)
                or (n.x > 0.95 and c.x > X1 - 0.004)
            ):
                doomed.append(face)
        if doomed and len(doomed) < len(bm.faces):
            removed += len(doomed)
            bmesh.ops.delete(bm, geom=doomed, context="FACES")
            bm.to_mesh(obj.data)
        bm.free()
    log(f"removed {removed} hidden faces")


def join_by_group():
    """One object per (group, material, lighting): few draw calls, named for the browser."""
    buckets = {}
    for obj in kit.registry:
        mat_name = obj.data.materials[0].name
        mode = "none" if mat_name in NO_LIGHTMAP else ("vert" if is_small(obj) else "map")
        key = (obj.get("group") or "static", mat_name, mode)
        buckets.setdefault(key, []).append(obj)
    joined = []
    bpy.ops.object.select_all(action="DESELECT")
    for (group, mat_name, mode), objects in buckets.items():
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        if len(objects) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = obj.data.name = f"{group}__{mat_name}__{mode}"
        obj["mode"] = mode
        obj.select_set(False)
        joined.append(obj)
    kit.registry[:] = joined
    return joined


def select(objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def unwrap(objects):
    """A second UV layer, "light", packed into one atlas shared by all objects."""
    for obj in objects:
        layer = obj.data.uv_layers.new(name="light")
        obj.data.uv_layers.active = layer
    for obj in objects:
        select([obj])
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(85), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    select(objects)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin_method="FRACTION", margin=2.0 / SIZE, rotate=True, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    # report how much of the atlas is used
    used = 0.0
    for obj in objects:
        layer = obj.data.uv_layers["light"]
        uv = np.empty(len(obj.data.loops) * 2, dtype=np.float32)
        layer.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        for poly in obj.data.polygons:
            p = uv[poly.loop_start:poly.loop_start + poly.loop_total]
            x, y = p[:, 0], p[:, 1]
            used += abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))) / 2
    log(f"atlas coverage {used * 100:.1f}%")


def set_emission(strengths):
    for name, value in strengths.items():
        mat = bpy.data.materials.get(name)
        if mat:
            mat.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = value


def add_bake_targets(objects, image):
    for mat in {obj.data.materials[0] for obj in objects}:
        nodes = mat.node_tree.nodes
        node = nodes.get("bake_target") or nodes.new("ShaderNodeTexImage")
        node.name = "bake_target"
        node.image = image
        for n in nodes:
            n.select = False
        node.select = True
        nodes.active = node


def bake_group(objects, name, kind="DIFFUSE", samples=SAMPLES):
    image = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True, alpha=True)
    image.colorspace_settings.name = "Non-Color"
    add_bake_targets(objects, image)
    select(objects)
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.004
    started = time.time()
    if kind == "DIFFUSE":
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=8, margin_type="EXTEND", use_clear=True)
    else:
        bpy.ops.object.bake(type=kind, normal_space="OBJECT", margin=8, margin_type="EXTEND", use_clear=True)
    log(f"{name}: baked in {time.time() - started:.0f}s")
    return image


def bake_vertices(objects, name, samples=1600):
    """Irradiance per face corner for the small parts."""
    for obj in objects:
        attr = obj.data.color_attributes.new(name=name, type="FLOAT_COLOR", domain="CORNER")
        obj.data.color_attributes.active_color = attr
    select(objects)
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.004
    scene.render.bake.target = "VERTEX_COLORS"
    started = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    scene.render.bake.target = "IMAGE_TEXTURES"
    log(f"{name} vertices: baked in {time.time() - started:.0f}s")


def store_vertex_light(objects, cap=12.0):
    """Moves the baked colours into float attributes the exporter keeps as-is."""
    for obj in objects:
        mesh = obj.data
        for source, target in (("lamps", "_LAMPS"), ("sea", "_SEA")):
            attr = mesh.color_attributes[source]
            data = np.empty(len(attr.data) * 4, dtype=np.float32)
            attr.data.foreach_get("color", data)
            rgb = np.clip(data.reshape(-1, 4)[:, :3], 0, cap).astype(np.float32)
            out = mesh.attributes.new(name=target, type="FLOAT_VECTOR", domain="CORNER")
            out.data.foreach_set("vector", rgb.ravel())
        for source in ("lamps", "sea"):
            mesh.color_attributes.remove(mesh.color_attributes[source])


def pixels(image):
    data = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(SIZE, SIZE, 4)


def denoise(image, normal):
    """Runs OpenImageDenoise through the compositor, guided by the normal bake."""
    scene = bpy.context.scene
    tree = bpy.data.node_groups.new("denoise_" + image.name, "CompositorNodeTree")
    scene.compositing_node_group = tree
    source = tree.nodes.new("CompositorNodeImage")
    source.image = image
    guide = tree.nodes.new("CompositorNodeImage")
    guide.image = normal
    node = tree.nodes.new("CompositorNodeDenoise")
    out = tree.nodes.new("NodeGroupOutput")
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    tree.links.new(source.outputs["Image"], node.inputs["Image"])
    tree.links.new(guide.outputs["Image"], node.inputs["Normal"])
    tree.links.new(node.outputs["Image"], out.inputs["Image"])
    node.inputs["HDR"].default_value = True
    if not scene.camera:
        cam = bpy.data.objects.new("denoise_cam", bpy.data.cameras.new("denoise_cam"))
        scene.collection.objects.link(cam)
        scene.camera = cam
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    scene.render.resolution_percentage = 100
    scene.render.use_compositing = True
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    path = os.path.join(WORK, image.name + "_clean.exr")
    scene.render.filepath = path
    started = time.time()
    bpy.ops.render.render(write_still=True)
    log(f"{image.name}: denoised in {time.time() - started:.0f}s")
    clean = bpy.data.images.load(path)
    clean.colorspace_settings.name = "Non-Color"
    data = pixels(clean)
    scene.compositing_node_group = None
    return data


def encode(data, path):
    rgb = np.clip(data[:, :, :3], 0, None)
    lit = rgb[rgb.max(axis=2) > 1e-5]
    scale = float(min(5.0, max(0.25, np.percentile(lit, 99.0))))
    coded = np.power(np.clip(rgb / scale, 0, 1), 1 / 2.2) * 255.0
    rng = np.random.default_rng(13)
    coded += rng.random(coded.shape, dtype=np.float32) - 0.5
    out = np.clip(np.rint(coded), 0, 255).astype(np.uint8)
    Image.fromarray(out[::-1]).save(path, "WEBP", quality=94, method=6)
    log(f"wrote {os.path.basename(path)}: scale {scale:.3f}, {os.path.getsize(path) / 1e6:.2f} MB")
    return scale


def export(objects):
    for mat in bpy.data.materials:
        if mat.use_nodes:
            node = mat.node_tree.nodes.get("bake_target")
            if node:
                mat.node_tree.nodes.remove(node)
    select(objects)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(PUBLIC, "room.glb"),
        export_format="GLB",
        use_selection=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_image_format="NONE",
        export_vertex_color="NONE",
        export_attributes=True,
        export_meshopt_compression_enable=True,
        export_meshopt_extension="EXT_meshopt_compression",
    )
    log(f"room.glb {os.path.getsize(os.path.join(PUBLIC, 'room.glb')) / 1e6:.2f} MB")


def run(lights):
    os.makedirs(PUBLIC, exist_ok=True)
    os.makedirs(WORK, exist_ok=True)
    scene = render.setup_cycles(SAMPLES)
    scene.view_settings.view_transform = "Raw"
    world = bpy.data.worlds.new("dark")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)
    scene.world = world
    for group in lights.values():
        for light in group:
            light.visible_camera = False

    # A diffuse bake returns nothing for metal, but the browser needs to know what light
    # falls on brass too: measure everything as if it were paint.
    for mat in bpy.data.materials:
        node = mat.node_tree.nodes.get("Principled BSDF") if mat.use_nodes else None
        if node:
            node.inputs["Metallic"].default_value = 0.0

    drop_hidden_faces()
    objects = join_by_group()
    baked = [o for o in objects if o["mode"] == "map"]
    small = [o for o in objects if o["mode"] == "vert"]
    log(f"{len(objects)} meshes, {sum(len(p.vertices) - 2 for o in objects for p in o.data.polygons)} triangles")
    log(f"lightmapped {len(baked)}, vertex lit {len(small)}")
    for obj in objects:
        if obj["mode"] == "none":
            obj.hide_render = True
    started = time.time()
    unwrap(baked)
    log(f"unwrapped in {time.time() - started:.0f}s")

    emission = {}
    for name in EMITTERS:
        mat = bpy.data.materials.get(name)
        if mat:
            emission[name] = mat.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value

    normal = bake_group(baked, "normal", kind="NORMAL", samples=1)

    # lamps only
    for light in lights["window"]:
        light.hide_render = True
    for light in lights["lamps"]:
        light.hide_render = False
    set_emission(emission)
    lamps = bake_group(baked, "lamps")
    bake_vertices(small, "lamps")
    # the sea only
    for light in lights["window"]:
        light.hide_render = False
    for light in lights["lamps"]:
        light.hide_render = True
    set_emission({name: 0.0 for name in emission})
    sea = bake_group(baked, "sea")
    bake_vertices(small, "sea")
    store_vertex_light(small)

    scales = {}
    for name, image in (("lamps", lamps), ("sea", sea)):
        scales[name] = encode(denoise(image, normal), os.path.join(PUBLIC, f"light-{name}.webp"))
    set_emission(emission)
    export(objects)

    with open(os.path.join(PUBLIC, "room.json"), "w") as f:
        json.dump({"lampsScale": scales["lamps"], "seaScale": scales["sea"]}, f)
    log("done")
