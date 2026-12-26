"""Light maps and export.

Each group of still objects becomes one mesh with a second set of texture
coordinates, and gets two light maps:

  <group>_lamps  the electric light, in colour
  <group>_night  red = fireworks on the left, green = on the right, blue = fire
"""
import json
import math
import tempfile
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np

import kit
from build import use_gpu

OUT = Path(__file__).resolve().parents[2] / "public" / "room"
WORK = Path(tempfile.gettempdir()) / "room68-bake"
GROUPS = {"arch": 1.5, "furn": 1.0, "balcony": 1.0}  # size factor


def log(*what):
    print("%6.1fs" % (time.time() - log.start), *what, flush=True)


log.start = time.time()


def is_unbaked(name):
    return name.split(".")[0] in kit.UNBAKED


def gather():
    """Splits everything that stands still into baked groups and mirrored rest."""
    shine, baked = [], {}
    for group in GROUPS:
        parts = []
        for obj in list(bpy.data.collections[group].objects):
            obj.data.transform(obj.matrix_world)
            obj.matrix_world.identity()
            names = [m.name for m in obj.data.materials]
            if all(is_unbaked(n) for n in names):
                shine.append(obj)
                continue
            assert not any(is_unbaked(n) for n in names), (obj.name, names)
            density = obj.data.attributes.new("density", "FLOAT", "FACE")
            value = kit.DENSITY.get(obj.name.split(".")[0], 1.0)
            density.data.foreach_set("value", [value] * len(obj.data.polygons))
            parts.append(obj)
        baked[group] = kit.join(parts, group)
    for obj in list(bpy.data.collections["shine"].objects):
        shine.append(obj)
    # Lamps and glass must not block light, brass must: keep them apart.
    solid = [o for o in shine if o.data.materials[0].name.split(".")[0] not in {"glass", "glow"}]
    clear = [o for o in shine if o not in solid]
    solid = kit.join(solid, "shine")
    clear = kit.join(clear, "clear")
    clear.visible_shadow = False
    clear.hide_render = True
    return baked, solid, clear


def drop_unseen(obj):
    """Removes the backs of walls, floor and ceiling, which nobody can look at."""
    w, d, h = 5.0, 4.5, 5.6
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    gone = []
    for f in bm.faces:
        c, n = f.calc_center_median(), f.normal
        outside = abs(c.x) > w + 1e-3 or c.y < -d - 1e-3 or c.y > d + 0.499 or c.z < -0.02 or c.z > h + 5e-3
        against = (c.x < -w + 2e-3 and n.x < -0.9) or (c.x > w - 2e-3 and n.x > 0.9) or (c.y < -d + 2e-3 and n.y < -0.9)
        if outside or against:
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


INDOORS = [(x, y, z) for x in (-3.4, 0.1, 3.3) for y in (-1.9, 0.6, 3.3) for z in (0.9, 1.7)] + [(0, -1, 3.6), (0, 2.5, 4.4), (-3.9, 0, 0.7), (3.4, 3.9, 3.9), (-3.4, 3.9, 3.9)]
OUTDOORS = [(x, y, z) for x in (-4.6, -1.0, 1.0, 4.6) for y in (5.6, 6.7) for z in (1.0, 1.7)] + [(0, 12, 3), (-6, 11, 6), (6, 11, 6)]


def turn_outwards(objects):
    """Gives every open sheet the side that people can see. Closed bodies are right already."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    points, polygons = [], []
    for obj in objects:
        base = len(points)
        points += [v.co.copy() for v in obj.data.vertices]
        polygons += [[base + i for i in p.vertices] for p in obj.data.polygons]
    tree = BVHTree.FromPolygons(points, polygons)
    eyes = [(Vector(e), i < len(INDOORS)) for i, e in enumerate(INDOORS + OUTDOORS)]
    turned = 0
    for obj in objects:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        seen, wrong = set(), []
        for start in bm.faces:
            if start in seen:
                continue
            island, stack, is_open = [], [start], False
            seen.add(start)
            while stack:
                f = stack.pop()
                island.append(f)
                for edge in f.edges:
                    if len(edge.link_faces) == 1:
                        is_open = True
                    for g in edge.link_faces:
                        if g not in seen:
                            seen.add(g)
                            stack.append(g)
            if not is_open:
                origin = island[0].verts[0].co
                volume = 0.0
                for f in island:
                    vs = [v.co - origin for v in f.verts]
                    volume += sum(vs[0].dot(vs[i].cross(vs[i + 1])) for i in range(1, len(vs) - 1))
                if volume < 0:
                    wrong += island
                continue
            island.sort(key=lambda f: -f.calc_area())
            vote = 0.0
            for f in island[:: max(1, len(island) // 14)][:16]:
                c, n, area = f.calc_center_median(), f.normal, f.calc_area()
                for eye, inside in eyes:
                    if inside != (c.y < 4.9):
                        continue
                    way = c - eye
                    far = way.length
                    hit = tree.ray_cast(eye, way / far, far - 2e-3)
                    if hit[0] is None or (hit[0] - c).length < 6e-3:
                        vote -= area * n.dot(way / far)
            if vote < 0:
                wrong += island
        if wrong:
            bmesh.ops.reverse_faces(bm, faces=wrong)
            bm.to_mesh(obj.data)
        log("turned", obj.name, len(wrong), "of", len(bm.faces))
        bm.free()


def unwrap(obj):
    mesh = obj.data
    layer = mesh.uv_layers.new(name="Light")
    mesh.uv_layers.active = layer
    bpy.context.view_layer.objects.active = obj
    for other in bpy.context.view_layer.objects:
        other.select_set(other is obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    # smart_project loses real size; give every island its area in the room back.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv = bm.loops.layers.uv["Light"]
    density = bm.faces.layers.float["density"]
    seen = set()
    for face in bm.faces:
        if face in seen:
            continue
        island, stack = [], [face]
        seen.add(face)
        while stack:
            f = stack.pop()
            island.append(f)
            for loop in f.loops:
                for other in loop.edge.link_loops:
                    g = other.face
                    if g in seen:
                        continue
                    a, b = loop[uv].uv, loop.link_loop_next[uv].uv
                    c, d = other[uv].uv, other.link_loop_next[uv].uv
                    if ((a - d).length_squared < 1e-12 and (b - c).length_squared < 1e-12):
                        seen.add(g)
                        stack.append(g)
        flat = sum(abs(sum(l[uv].uv.cross(l.link_loop_next[uv].uv) for l in f.loops)) / 2 for f in island)
        real = sum(f.calc_area() for f in island)
        scale = math.sqrt(real / flat) * island[0][density] if flat > 1e-14 else 1
        for f in island:
            for loop in f.loops:
                loop[uv].uv *= scale * 0.01
    bm.to_mesh(mesh)
    bm.free()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", margin_method="FRACTION", margin=0.0016, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    mesh.uv_layers[0].active_render = True
    mesh.attributes.remove(mesh.attributes["density"])


def recolour(grey):
    for material in bpy.data.materials:
        base = material.name.split(".")[0]
        if base not in kit.MATERIALS:
            continue
        shader = material.node_tree.nodes["Principled BSDF"]
        colour = kit.MATERIALS[base]
        if grey:
            value = sum(c * w for c, w in zip(colour, (0.35, 0.45, 0.2)))
            colour = (value,) * 3
        shader.inputs["Base Color"].default_value = (*colour, 1)
        shader.inputs["Emission Strength"].default_value = 0
        # Scattered light only: shiny bounces would leave fireflies in the maps.
        shader.inputs["Metallic"].default_value = 0
        shader.inputs["Roughness"].default_value = 1
        shader.inputs["Specular IOR Level"].default_value = 0


def bake_one(obj, image):
    for material in obj.data.materials:
        nodes = material.node_tree.nodes
        node = nodes.get("bake") or nodes.new("ShaderNodeTexImage")
        node.name = "bake"
        node.image = image
        nodes.active = node
    bpy.context.view_layer.objects.active = obj
    for other in bpy.context.view_layer.objects:
        other.select_set(other is obj)
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=6, margin_type="EXTEND", uv_layer="Light", use_clear=True)
    pixels = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(image.size[1], image.size[0], 4)[:, :, :3]


def fill_hidden(pixels):
    """
    Gives texels that no light can reach the light of their surroundings.

    A wall goes on behind the ring that sits on it. Nobody sees that part, but
    left black it would bleed out past the edge once the map is filtered.
    """
    dark = pixels.sum(axis=2) <= 1e-6
    # A few black texels among lit ones are only noise. Look for patches.
    core = dark.copy()
    for axis in (0, 1):
        for step in (-1, 1):
            core &= np.roll(dark, step, axis)
    hidden = core
    for axis in (0, 1):
        hidden = hidden | np.roll(hidden, 1, axis) | np.roll(hidden, -1, axis)
    hidden &= dark
    weight = (~hidden).astype(np.float32)[:, :, None]
    levels = [(pixels * weight, weight)]
    while levels[-1][0].shape[0] % 2 == 0:
        a, b = (x.reshape(x.shape[0] // 2, 2, x.shape[1] // 2, 2, -1).sum(axis=(1, 3)) for x in levels[-1])
        levels.append((a, b))
    a, b = levels.pop()
    full = np.where(b > 0, a / np.maximum(b, 1e-6), 0)
    while levels:
        a, b = levels.pop()
        full = full.repeat(2, axis=0).repeat(2, axis=1)
        full = np.where(b > 0, a / np.maximum(b, 1e-6), full)
    return full.astype(np.float32), hidden


def denoise(pixels):
    """Photographs the noisy map with a flat camera and lets Cycles clean it."""
    h, w = pixels.shape[:2]
    scene = bpy.data.scenes.new("darkroom")
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 1
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.denoising_input_passes = "RGB"
    scene.cycles.pixel_filter_type = "BOX"
    scene.cycles.filter_width = 0.01
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.view_settings.view_transform = "Raw"
    image = bpy.data.images.new("noisy", w, h, float_buffer=True, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    rgba = np.ones((h, w, 4), np.float32)
    rgba[:, :, :3] = pixels
    image.pixels.foreach_set(rgba.ravel())
    image.update()
    mesh = bpy.data.meshes.new("print")
    mesh.from_pydata([(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0)], [], [(0, 1, 2, 3)])
    layer = mesh.uv_layers.new(name="UV")
    for i, at in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        layer.data[i].uv = at
    material = bpy.data.materials.new("print")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    tex, emit, out = (tree.nodes.new(n) for n in ("ShaderNodeTexImage", "ShaderNodeEmission", "ShaderNodeOutputMaterial"))
    tex.image, tex.interpolation = image, "Closest"
    tree.links.new(tex.outputs[0], emit.inputs[0])
    tree.links.new(emit.outputs[0], out.inputs[0])
    mesh.materials.append(material)
    sheet = bpy.data.objects.new("print", mesh)
    camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    camera.data.type, camera.data.ortho_scale = "ORTHO", 1
    camera.location = (0, 0, 1)
    scene.collection.objects.link(sheet)
    scene.collection.objects.link(camera)
    scene.camera = camera
    path = str(WORK / "clean.exr")
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)
    clean = bpy.data.images.load(path, check_existing=False)
    clean.colorspace_settings.name = "Non-Color"
    pixels = np.empty(w * h * 4, np.float32)
    clean.pixels.foreach_get(pixels)
    result = pixels.reshape(h, w, 4)[:, :, :3].copy()
    for item in (clean, image):
        bpy.data.images.remove(item)
    bpy.data.scenes.remove(scene)
    return result


def save(name, pixels, peaks):
    """Stores light as sqrt(value / peak) in 8 bits; the shader undoes it."""
    pixels = np.maximum(np.nan_to_num(pixels), 0)
    peaks = np.array(peaks, np.float32)
    rng = np.random.default_rng(68)
    coded = np.sqrt(np.clip(pixels / peaks, 0, 1)) * 255
    coded = np.clip(coded + rng.random(coded.shape) - 0.5, 0, 255).round().astype(np.uint8)
    from PIL import Image
    Image.fromarray(coded[::-1]).save(OUT / f"{name}.webp", quality=90, method=6)
    return [float(p) for p in peaks]


def export(objects):
    import addon_utils
    addon_utils.enable("io_scene_gltf2")
    for obj in bpy.context.view_layer.objects:
        obj.hide_set(False)
        obj.select_set(obj in objects)
    bpy.ops.export_scene.gltf(
        filepath=str(WORK / "room.glb"), export_format="GLB", use_selection=True, export_apply=True,
        export_yup=True, export_materials="EXPORT", export_image_format="NONE", export_animations=False,
        export_texcoords=True, export_normals=True, export_tangents=False, export_attributes=False,
        export_cameras=False, export_lights=False,
    )


def run(samples, size, only=None):
    WORK.mkdir(exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    baked, solid, clear = gather()
    for group in ("moving", "hidden"):
        for obj in bpy.data.collections.get(group, bpy.data.collections["moving"]).objects:
            obj.hide_render = True
    log("gathered")
    drop_unseen(baked["arch"])
    turn_outwards([*baked.values(), solid])
    for name, obj in baked.items():
        unwrap(obj)
        log("unwrapped", name, len(obj.data.polygons))
    moving = list(bpy.data.collections["moving"].objects)
    export([*baked.values(), solid, clear, *moving])
    log("exported")
    if samples == 0:
        return
    use_gpu(samples)
    scene = bpy.context.scene
    scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 6
    scene.cycles.sample_clamp_indirect = 8
    scene.cycles.use_adaptive_sampling = False
    scene.render.bake.use_pass_color = False
    peaks = {}
    for light in ("lamps", "night"):
        recolour(light == "night")
        for group in ("light_lamps", "light_night"):
            for obj in bpy.data.collections[group].objects:
                obj.hide_render = group != "light_" + light
        for name, obj in baked.items():
            side = int(size * GROUPS[name])
            image = bpy.data.images.new(f"{name}_{light}", side, side, float_buffer=True, alpha=False)
            image.colorspace_settings.name = "Non-Color"
            noisy = bake_one(obj, image)
            log("baked", name, light, side)
            noisy, hidden = fill_hidden(noisy)
            clean = denoise(noisy)
            lit = clean[~hidden]
            top = np.percentile(lit, 99.6, axis=0) * 1.15
            top = [float(top.max())] * 3 if light == "lamps" else [max(float(t), 1e-3) for t in top]
            peaks[f"{name}_{light}"] = save(f"{name}_{light}", clean, top)
            log("saved", name, light, [round(t, 3) for t in top], "mean", lit.mean(axis=0).round(3))
            bpy.data.images.remove(image)
    (OUT / "light.json").write_text(json.dumps(peaks, indent=1) + "\n")
