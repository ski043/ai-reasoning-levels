"""Bakes the light of the village with Cycles into float arrays (<work>/bake-<target>-<light>.npy).

"lamps": all warm light of windows, lamps and bulbs, in colour.
"sky":   three soft neutral lights at once, one per colour channel, because everything is painted grey for this bake:
         red = the giant window behind the mountain and the glow from above, green = the fire on the right (+X),
         blue = the Christmas tree on the left (-X). The page tints and mixes them.
The values are the radiance of a white surface; multiply by the albedo.
"""
from __future__ import annotations

import ctypes
import os
import pickle
import sys
import tempfile
import time
import warnings
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

import village_layout as layout
import village_trees as trees
from village_kit import BULB, METAL, SNOW, WINDOW
from village_unwrap import fill_gaps

WINDOW_GLOW = (1.25, 0.66, 0.26)  # mean radiance of a lit pane
STRING_BULB_WATTS = 1.3
PASS_SAMPLES = 32


def to_blender(p):
    p = np.asarray(p, float)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1).astype(np.float32)


def linear(srgb):
    return np.where(srgb < 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)


def native_output(run) -> str:
    """Runs something and returns what the C++ code below Python printed meanwhile."""
    sys.stdout.flush()
    before = os.dup(1), os.dup(2)
    with tempfile.TemporaryFile() as file:
        os.dup2(file.fileno(), 1)
        os.dup2(file.fileno(), 2)
        try:
            run()
        finally:
            for number, copy in zip((1, 2), before):
                os.dup2(copy, number)
                os.close(copy)
        file.seek(0)
        return file.read().decode(errors="replace")


class BakeScene:
    def __init__(self, light: str, samples: int):
        warnings.filterwarnings("ignore", category=DeprecationWarning)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.light, self.scene, self.samples = light, bpy.context.scene, samples
        preferences = bpy.context.preferences.addons["cycles"].preferences
        preferences.compute_device_type = "METAL"
        preferences.get_devices()
        for device in preferences.devices:
            device.use = device.type == "METAL"
        self.scene.render.engine = "CYCLES"
        cycles = self.scene.cycles
        cycles.device, cycles.use_adaptive_sampling = os.environ.get("CYCLES_DEVICE", "GPU"), False
        cycles.max_bounces = cycles.diffuse_bounces = 4
        cycles.sample_clamp_indirect = 3
        self.images = {}

    def material(self, name, colour=None, attribute=None, emission=None):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        nodes.clear()
        out, target = nodes.new("ShaderNodeOutputMaterial"), nodes.new("ShaderNodeTexImage")
        target.name = "target"
        nodes.active = target
        tint = None
        if attribute:
            tint = nodes.new("ShaderNodeAttribute")
            tint.attribute_name = attribute
        shader = nodes.new("ShaderNodeEmission" if emission else "ShaderNodeBsdfDiffuse")
        if emission:
            mix = nodes.new("ShaderNodeVectorMath")
            mix.operation = "MULTIPLY"
            mix.inputs[1].default_value = emission
            links.new(tint.outputs["Color"], mix.inputs[0])
            links.new(mix.outputs[0], shader.inputs["Color"])
        elif tint and self.light == "lamps":
            links.new(tint.outputs["Color"], shader.inputs["Color"])
        else:
            shader.inputs["Color"].default_value = (*(colour or (0.62, 0.62, 0.62)), 1)
        links.new(shader.outputs[0], out.inputs["Surface"])
        return m

    def mesh(self, name, position, index, normal=None, uv=None, tint=None, materials=(), material_index=None):
        data = bpy.data.meshes.new(name)
        data.vertices.add(len(position))
        data.vertices.foreach_set("co", to_blender(position).ravel())
        data.loops.add(index.size)
        data.loops.foreach_set("vertex_index", index.ravel().astype(np.int32))
        data.polygons.add(len(index))
        data.polygons.foreach_set("loop_start", np.arange(0, index.size, 3, dtype=np.int32))
        for m in materials:
            data.materials.append(m)
        if material_index is not None:
            data.polygons.foreach_set("material_index", material_index.astype(np.int32))
        data.update()
        if uv is not None:
            data.uv_layers.new(name="light").data.foreach_set("uv", uv[index.ravel()].astype(np.float32).ravel())
        if tint is not None:
            data.attributes.new("tint", "FLOAT_COLOR", "POINT").data.foreach_set("color", np.column_stack([tint, np.ones(len(tint))]).astype(np.float32).ravel())
        data.polygons.foreach_set("use_smooth", np.ones(len(index), bool))
        if normal is not None:
            data.normals_split_custom_set_from_vertices(to_blender(normal))
        item = bpy.data.objects.new(name, data)
        self.scene.collection.objects.link(item)
        return item

    def box(self, low, high):
        low, high = np.array(low, float), np.array(high, float)
        corner = np.array(list(np.ndindex(2, 2, 2)), float) * (high - low) + low
        quads = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        return self.mesh("blocker", corner, np.array([(q[0], q[i], q[i + 1]) for q in quads for i in (1, 2)]), materials=[self.material("blocker", (0.5, 0.45, 0.4))])

    def add_lights(self, data):
        if self.light == "lamps":
            bulbs = []
            for ax, ay, az, bx, by, bz, sag in data["strings"]:
                long = np.hypot(np.hypot(ax - bx, ay - by), az - bz)
                for t in np.arange(0.5, int(long / 0.9)) / int(long / 0.9):
                    bulbs.append(dict(at=[ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t], watts=STRING_BULB_WATTS, radius=0.06, colour=(1, 0.6, 0.26)))
            for light in data["lights"] + bulbs:
                lamp = bpy.data.lights.new("lamp", "POINT")
                lamp.energy, lamp.shadow_soft_size, lamp.color = light["watts"], light["radius"], light["colour"]
                item = bpy.data.objects.new("lamp", lamp)
                item.location = to_blender(light["at"])
                self.scene.collection.objects.link(item)
            for x, wide, low, high in ((0, 1.7, 0.1, 2.75), (-2.2, 1.3, 0.45, 2.75), (2.2, 1.3, 0.45, 2.75)):  # the suite is lit, too
                lamp = bpy.data.lights.new("suite", "AREA")
                lamp.shape, lamp.size, lamp.size_y, lamp.energy, lamp.color = "RECTANGLE", wide, high - low, 5.0 * wide * (high - low), (1, 0.62, 0.32)
                item = bpy.data.objects.new("suite", lamp)
                item.location = to_blender([x, (low + high) / 2, -3.78])
                item.rotation_euler = Vector((0, 1, 0)).to_track_quat("-Z", "Z").to_euler()
                self.scene.collection.objects.link(item)
            return
        world = bpy.data.worlds.new("dome")
        self.scene.world = world
        world.use_nodes = True
        nodes, links = world.node_tree.nodes, world.node_tree.links
        where, toward, glow, ambient = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeVectorMath"), nodes.new("ShaderNodeMapRange"), nodes.new("ShaderNodeCombineColor")
        toward.operation = "DOT_PRODUCT"
        toward.inputs[1].default_value = Vector((0, 0.8, 0.6))  # behind the mountain and up
        glow.inputs["From Min"].default_value, glow.inputs["From Max"].default_value = -0.35, 1.0
        glow.inputs["To Min"].default_value, glow.inputs["To Max"].default_value = 0.12, 1.5
        links.new(where.outputs["Generated"], toward.inputs[0])
        links.new(toward.outputs["Value"], glow.inputs["Value"])
        links.new(glow.outputs[0], ambient.inputs["Red"])
        links.new(ambient.outputs[0], nodes["Background"].inputs["Color"])
        for direction, spread, colour, energy in (((-1.0, -0.42, -0.26), 26, (0, 1, 0), 3.6), ((1.0, -0.25, -0.38), 60, (0, 0, 1), 3.2)):
            sun = bpy.data.lights.new("sun", "SUN")
            sun.angle, sun.color, sun.energy = np.radians(spread), colour, energy
            item = bpy.data.objects.new("sun", sun)
            item.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()
            self.scene.collection.objects.link(item)

    def bake(self, item, size, partial: Path):
        """Averages several short passes: one long one can hang a GPU that other programs use, too. Finished passes are
        kept in the file `partial`, so that the next run goes on where a failed one stopped."""
        image = bpy.data.images.new(item.name, size, size, float_buffer=True, alpha=True)
        image.colorspace_settings.name = "Non-Color"
        for m in item.data.materials:
            m.node_tree.nodes["target"].image = image
        for other in self.scene.objects:
            other.select_set(other is item)
        bpy.context.view_layer.objects.active = item
        start = time.time()
        passes = max(1, round(self.samples / PASS_SAMPLES))
        self.scene.cycles.samples = PASS_SAMPLES
        pixels, total, done = np.empty(size * size * 4, np.float32), np.zeros(size * size * 4, np.float32), 0
        if partial.exists():
            with np.load(partial) as saved:
                total, done = saved["total"], int(saved["done"])
        for i in range(done, passes):
            self.scene.cycles.seed = i
            said = native_output(lambda: bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=0, use_clear=True))
            if "ERROR" in said and self.scene.cycles.device == "GPU":
                print(f"pass {i} of {item.name} failed on the GPU, the processor goes on", flush=True)
                self.scene.cycles.device = "CPU"
                said = native_output(lambda: bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=0, use_clear=True))
            if "ERROR" in said:  # Cycles does not raise when it fails; the picture is then unfinished
                raise RuntimeError(f"pass {i} of {item.name} failed: " + said[said.index("ERROR"):][:400])
            image.pixels.foreach_get(pixels)
            total += pixels
            np.savez(partial, total=total, done=i + 1)
        print(f"baked {item.name} {self.light} {size}px, {passes} x {PASS_SAMPLES} samples in {time.time() - start:.0f} s", flush=True)
        partial.unlink()
        return (total / passes).reshape(size, size, 4)


def denoise(image: np.ndarray) -> np.ndarray:
    """Intel Open Image Denoise as shipped inside bpy, called through its C interface."""
    library = "lib/libOpenImageDenoise.dylib"
    lib = ctypes.CDLL(str(next(p for p in Path(bpy.__file__).parents if (p / library).exists()) / library))
    pointer, size_t = ctypes.c_void_p, ctypes.c_size_t
    lib.oidnNewDevice.restype = lib.oidnNewFilter.restype = pointer
    lib.oidnNewFilter.argtypes = [pointer, ctypes.c_char_p]
    lib.oidnSetSharedFilterImage.argtypes = [pointer, ctypes.c_char_p, pointer, ctypes.c_int, size_t, size_t, size_t, size_t, size_t]
    lib.oidnSetFilterBool.argtypes = [pointer, ctypes.c_char_p, ctypes.c_bool]
    lib.oidnGetDeviceError.argtypes = [pointer, ctypes.POINTER(ctypes.c_char_p)]
    for f in ("oidnCommitDevice", "oidnCommitFilter", "oidnExecuteFilter"):
        getattr(lib, f).argtypes = [pointer]
    source = np.ascontiguousarray(image[..., :3], np.float32)
    result = np.empty_like(source)
    device = lib.oidnNewDevice(1)  # CPU
    lib.oidnCommitDevice(device)
    task = lib.oidnNewFilter(device, b"RT")
    h, w, _ = source.shape
    lib.oidnSetSharedFilterImage(task, b"color", source.ctypes.data, 3, w, h, 0, 0, 0)
    lib.oidnSetSharedFilterImage(task, b"output", result.ctypes.data, 3, w, h, 0, 0, 0)
    lib.oidnSetFilterBool(task, b"hdr", True)
    lib.oidnCommitFilter(task)
    lib.oidnExecuteFilter(task)
    message = ctypes.c_char_p()
    if lib.oidnGetDeviceError(device, ctypes.byref(message)):
        raise RuntimeError(message.value)
    return result


def spread(image: np.ndarray) -> np.ndarray:
    """Copies the nearest baked texel into the empty ones; enough for the snow and the tiles of the trees."""
    from scipy.ndimage import distance_transform_edt
    empty = image[..., 3] < 0.5
    if empty.any():
        image = image[tuple(distance_transform_edt(empty, return_distances=False, return_indices=True))]
    return image[..., :3]


def bake(work: Path, light: str, samples: int, only: list[str], sizes: dict, tiles: int):
    data = pickle.load(open(work / "village.pickle", "rb"))
    if "movers" in only and light == "sky":
        bake_movers(work, data["movers"], samples)
    if only == ["movers"]:
        return
    s = BakeScene(light, samples)
    items = {}

    # The snow at full resolution: one vertex per texel of its light map, ice included.
    maps = np.load(work / "ground.npz")
    n = maps["height"].shape[0]
    height = np.where(maps["water"] > -0.6, np.maximum(maps["height"], layout.ICE_Y), maps["height"])
    half = layout.Ground.HALF
    axis = (np.arange(n) + 0.5) / n
    u, v = np.meshgrid(axis, axis)
    x, z = (u * 2 - 1) * half + layout.CENTRE[0], (v * 2 - 1) * half + layout.CENTRE[1]
    inside = np.hypot(x - layout.CENTRE[0], z - layout.CENTRE[1]) < layout.SNOW_RADIUS + 0.35
    number = np.where(inside, np.cumsum(inside).reshape(n, n) - 1, -1)
    cell = inside[:-1, :-1] & inside[1:, :-1] & inside[1:, 1:] & inside[:-1, 1:]
    a, b, c, d = number[:-1, :-1][cell], number[1:, :-1][cell], number[1:, 1:][cell], number[:-1, 1:][cell]
    index = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
    snow = np.array([0.86, 0.88, 0.92]) * (1 - 0.22 * maps["wear"][inside][:, None])
    items["ground"] = s.mesh("ground", np.column_stack([x[inside], height[inside], z[inside]]), index, uv=np.column_stack([u[inside], v[inside]]), tint=snow, materials=[s.material("snow", attribute="tint")])

    for name in ("village", "hotel"):
        m, uv = data["groups"][name]
        layer = m.layer[m.index[:, 0]].astype(int)
        keep = layer != BULB
        tint = linear(m.tint)
        tint[m.layer == SNOW] *= 0.88
        tint[m.layer == METAL] *= 0.6
        tint[m.layer == WINDOW] = tint[m.layer == WINDOW] ** 1.5
        glowing = s.light == "lamps"
        materials = [s.material("painted", attribute="tint"), s.material("pane", attribute="tint", emission=WINDOW_GLOW) if glowing else s.material("pane", (0.1, 0.1, 0.1))]
        items[name] = s.mesh(name, m.position, m.index[keep], m.normal, uv, tint, materials, (layer == WINDOW)[keep].astype(int))

    cones = [trees.light_proxy(t["x"], t["y"], t["z"], t["height"], t["tile"], tiles) for t in data["trees"]]
    start = np.cumsum([0] + [len(c[0]) for c in cones[:-1]])
    items["trees"] = s.mesh("trees", *(np.concatenate(k) for k in ([c[0] for c in cones], [c[3] + o for c, o in zip(cones, start)], [c[1] for c in cones], [c[2] for c in cones])),
                            materials=[s.material("bristles", (0.12, 0.2, 0.15))])
    s.box((-4.55, -0.3, -3.68), (4.55, 3.6, -3.4))  # the suite's front and balcony, modelled elsewhere
    s.box((-2.6, -0.28, -5.6), (2.6, -0.03, -3.7))
    s.add_lights(data)
    print("scene ready", flush=True)
    for name in only:
        if name in items:
            raw = s.bake(items[name], sizes[name], work / f"partial-{name}-{light}.npz")
            whole = fill_gaps(raw, *data["groups"][name]) if name in data["groups"] else spread(raw)
            np.save(work / f"bake-{name}-{light}.npy", denoise(whole).astype(np.float16))


def bake_movers(work: Path, m, samples: int):
    """Ambient occlusion per vertex, every piece on its own patch of snow."""
    s = BakeScene("sky", samples)
    s.scene.cycles.samples = samples
    spread = m.position + np.column_stack([m.part * 9, 0 * m.part, 0 * m.part])
    item = s.mesh("movers", spread, m.index, m.normal, materials=[s.material("grey")])
    s.box((-20, -1, -20), (70, -0.05, 20))
    s.scene.world = world = bpy.data.worlds.new("white")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    target = item.data.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
    item.data.color_attributes.active_color = target
    item.select_set(True)
    bpy.context.view_layer.objects.active = item
    s.scene.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
    value = np.empty(len(spread) * 4, np.float32)
    target.data.foreach_get("color", value)
    np.save(work / "bake-movers-sky.npy", value.reshape(-1, 4)[:, 0].astype(np.float16))
    print("baked movers", value.reshape(-1, 4)[:, 0].mean())
