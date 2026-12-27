"""Bakes groups of lights into the light map. Run inside Blender on the file written by build.py:

    blender -b world.blend --python bake.py -- --about world.json --group lamps --size 4096 --samples 64 --out DIR

The room is lit together with its two neighbours in scale: the same room forty-five times larger around it,
and the same room forty-five times smaller in the globe on the table.

The samples are taken in many short turns. When other programs keep the graphics card busy it sometimes drops a
turn half way; those are thrown away and repeated. After every good turn the sum is written down, so that the same
command, given again, goes on where it stopped.
"""
import argparse
import json
import math
import os
import random
import sys
import tempfile
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

args = argparse.ArgumentParser()
args.add_argument("--about")
args.add_argument("--group")
args.add_argument("--size", type=int, default=1024)
args.add_argument("--samples", type=int, default=32)
args.add_argument("--out")
args = args.parse_args(sys.argv[sys.argv.index("--") + 1:])
about = json.loads(Path(args.about).read_text())
scene = bpy.context.scene

def clean(image):
    """Takes the noise out with Blender's denoiser."""
    started = time.time()
    tree = bpy.data.node_groups.new("clean", "CompositorNodeTree")
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    source, denoise, out = tree.nodes.new("CompositorNodeImage"), tree.nodes.new("CompositorNodeDenoise"), tree.nodes.new("NodeGroupOutput")
    source.image = image
    tree.links.new(source.outputs[0], denoise.inputs[0])
    tree.links.new(denoise.outputs[0], out.inputs[0])
    blank = bpy.data.scenes.new("blank")
    blank.compositing_node_group = tree
    blank.render.resolution_x = blank.render.resolution_y = args.size
    blank.render.image_settings.file_format = "OPEN_EXR"
    blank.render.image_settings.color_depth = "16"
    blank.view_settings.view_transform = "Raw"
    blank.render.engine = "CYCLES"
    blank.cycles.samples = 1
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    blank.collection.objects.link(camera)
    blank.camera = camera
    path = str(Path(args.out) / f"{args.group}.clean.exr")
    blank.render.filepath = path
    bpy.ops.render.render(write_still=True, scene="blank")
    print(f"denoised in {time.time() - started:.1f} s")
    return bpy.data.images.load(path)


def pixels(image):
    data = np.empty(args.size * args.size * 4, np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(args.size, args.size, 4)[..., :3]


S = 45
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
GLOBE, CENTER = Vector((0, 0.875, 1.35)), Vector((0, -2.8, 0.85))  # where the small world stands, what is under its dome
SMALLER = Matrix.Translation(GLOBE) @ Matrix.Rotation(math.pi, 4, "Y") @ Matrix.Scale(1 / S, 4) @ Matrix.Translation(-CENTER)
LEVELS = [(Matrix(), 1), (SMALLER.inverted(), S), (SMALLER, 1 / S)]

world = bpy.data.objects["world"]
for name in ("doll", "glass", "brush"):
    bpy.data.objects.remove(bpy.data.objects[name])
for matrix, _ in LEVELS[1:]:
    copy = bpy.data.objects.new("neighbour", world.data)
    copy.matrix_world = TO_BLENDER @ matrix @ TO_BLENDER.inverted()
    scene.collection.objects.link(copy)


def lamp(where, color, power, radius):
    """The same lamp in all three worlds. Power grows with the square of the scale, so all look equally bright."""
    for matrix, scale in LEVELS:
        light = bpy.data.lights.new("lamp", "POINT")
        light.color, light.energy, light.shadow_soft_size = color, power * scale * scale, radius * scale
        obj = bpy.data.objects.new("lamp", light)
        obj.location = TO_BLENDER @ matrix @ Vector(where)
        scene.collection.objects.link(obj)


def panel(where, toward, color, power, width, height=None):
    """A glowing disc or rectangle that shines one way."""
    for matrix, scale in LEVELS:
        light = bpy.data.lights.new("panel", "AREA")
        light.shape = "RECTANGLE" if height else "DISK"
        light.color, light.energy, light.size = color, power * scale * scale, width * scale
        if height:
            light.size_y = height * scale
        obj = bpy.data.objects.new("panel", light)
        a, b = TO_BLENDER @ matrix @ Vector(where), TO_BLENDER @ matrix @ (Vector(where) + Vector(toward))
        obj.location = a
        obj.rotation_euler = (b - a).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)


lights = about["lights"]
if args.group == "lamps":
    for x, y, z in lights["lamps"]:
        if x == 0:
            lamp((x, y, z), (1.0, 0.80, 0.56), 150, 0.14)
        else:
            lamp((x, y, z), (1.0, 0.70, 0.40), 16 if x < 3 else 7, 0.028)
elif args.group == "fire":
    x, y, z = lights["fire"][0]
    lamp((x + 0.02, y, z - 0.08), (1, 1, 1), 34, 0.10)
    lamp((x + 0.10, y - 0.12, z + 0.12), (1, 1, 1), 18, 0.07)
    for p in lights["candles"]:
        lamp((p[0], p[1] + 0.01, p[2]), (1, 1, 1), 0.7, 0.008)
elif args.group == "cool":
    panel((0, 2.55, -2.93), (0, 0, 1), (1, 1, 1), 16, 0.80)
    for k in range(20):
        a = math.tau * k / 20
        lamp((8.45 * math.sin(a), -2.35, 0.85 + 8.45 * math.cos(a)), (1, 1, 1), 24, 0.14)
elif args.group == "warm":
    for p in lights["lanterns"]:
        post = p in lights["post"]
        lamp(p, (1, 1, 1), 60 if post else 16, 0.07 if post else 0.045)
    y, z = 2.50 - 0.66 * 0.555 - 0.08, 3.0 + 0.66 * 0.832 + 0.07
    for k in range(14):
        lamp((-4.1 + 8.2 * k / 13, y, z), (1, 1, 1), 2.2, 0.02)
    for k in range(10):
        lamp((-2.4 + 4.8 * k / 9, 0.86, 5.02), (1, 1, 1), 1.5, 0.02)
    for s in (-1, 1):
        for k in range(3):
            lamp((s * 2.62, 0.86, 3.5 + 0.55 * k), (1, 1, 1), 1.5, 0.02)
    for k in range(5):
        for s in (-1, 1):
            lamp((k - 2.0, 6.25, -1.05 + s * 0.28), (1, 1, 1), 9, 0.2)
    for x, y, z, tx, tz, w, h in ((-2.35, -1.35, 3.42, 0, 1, 0.9, 1), (2.35, -1.35, 3.42, 0, 1, 0.9, 1), (0, -1.36, 3.50, 0, 1, 0.8, 0.8), (-4.0, -1.3, 1.7, -1, 0, 0.8, 1), (4.0, -1.3, -1.7, 1, 0, 0.8, 1), (4.0, -1.3, 1.2, 1, 0, 0.8, 1),
                                  (-2.2, -1.3, -3.42, 0, -1, 0.8, 1), (0, -1.3, -3.42, 0, -1, 0.8, 1), (2.2, -1.3, -3.42, 0, -1, 0.8, 1)):
        panel((x, y, z), (tx, 0, tz), (1, 1, 1), 26, w, h)
    # light from the corridor, under the door that does not open
    panel((3.52, 0.012, -2.0), (-1, 0.02, 0), (1, 1, 1), 1.2, 0.02, 0.86)
elif args.group == "flash":
    for x, y, z, p in ((-4.5, 6.2, 4.0, 1.0), (4.2, 7.0, 2.5, 1.0), (0.5, 7.6, 6.5, 1.3)):
        lamp((x, y, z), (1, 1, 1), 420 * p, 0.8)

# every surface takes light as if it were matte; lamps and globes let the light out
target = bpy.data.images.new("target", args.size, args.size, float_buffer=True, alpha=False)
through = {"shade": 0.62, "bulb": 1.0, "moon": 1.0, "fairy": 1.0, "window": 1.0, "glass": 1.0}
for mat in world.data.materials:
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf:
        bsdf.inputs["Metallic"].default_value = 0
        bsdf.inputs["Emission Strength"].default_value = 0
        bsdf.inputs["Sheen Weight"].default_value = 0
        for link in list(bsdf.inputs["Roughness"].links):
            links.remove(link)
        bsdf.inputs["Roughness"].default_value = 1
        bsdf.inputs["Specular IOR Level"].default_value = 0
        share = through.get(mat.name, 0)
        if share:
            out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
            mix, clear, path, amount = (nodes.new(k) for k in ("ShaderNodeMixShader", "ShaderNodeBsdfTransparent", "ShaderNodeLightPath", "ShaderNodeMath"))
            amount.operation = "MULTIPLY"
            amount.inputs[1].default_value = share
            links.new(path.outputs["Is Shadow Ray"], amount.inputs[0])
            links.new(amount.outputs[0], mix.inputs[0])
            links.new(bsdf.outputs[0], mix.inputs[1])
            links.new(clear.outputs[0], mix.inputs[2])
            links.new(mix.outputs[0], out.inputs[0])
    spot = nodes.new("ShaderNodeTexImage")
    spot.image = target
    nodes.active = spot

prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "METAL"
scene.render.engine = "CYCLES"
scene.cycles.device = "GPU"
scene.cycles.use_adaptive_sampling = False
scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 5
scene.cycles.transparent_max_bounces = 12
scene.cycles.sample_clamp_indirect = 12
scene.world = bpy.data.worlds.new("dark")
scene.world.color = (0, 0, 0)
scene.world.light_settings.distance = 0.55

bpy.context.view_layer.objects.active = world
bpy.ops.object.select_all(action="DESELECT")
world.select_set(True)
world.data.uv_layers.active = world.data.uv_layers["light"]
settings = dict(margin=max(2, args.size // 1024), margin_type="EXTEND", use_clear=True, target="IMAGE_TEXTURES")
folder = Path(args.out)


def turn(samples, seed):
    """Bakes a few samples. The result is None if the graphics card gave up, which only shows in what Cycles prints."""
    scene.cycles.samples, scene.cycles.seed = samples, seed
    with tempfile.TemporaryFile() as said:
        real = [os.dup(1), os.dup(2)]
        os.dup2(said.fileno(), 1)
        os.dup2(said.fileno(), 2)
        try:
            if args.group == "shade":
                bpy.ops.object.bake(type="AO", **settings)
            else:
                bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, **settings)
        finally:
            sys.stdout.flush()
            for number, copy in enumerate(real, 1):
                os.dup2(copy, number)
                os.close(copy)
        said.seek(0)
        failed = b"MTLCommandBufferErrorDomain" in said.read()
    lit = pixels(target)
    return None if failed or lit.max() <= 0 else lit


half_way = folder / f"{args.group}.part.npy"
total, done = 0, 0
if half_way.exists():
    kept = np.load(half_way, allow_pickle=True).item()
    total, done = kept["total"], kept["done"]
started, lost, step = time.time(), 0, 2
while done < args.samples:
    step = min(step, args.samples - done)
    lit = turn(step, random.randrange(1, 2**30))
    if lit is None:
        lost += 1
        step = max(1, step // 2)
        time.sleep(1)
    else:
        total = total + lit * step
        done += step
        step = min(8, step * 2)
        with open(half_way.with_suffix(".new"), "wb") as file:
            np.save(file, {"total": total, "done": done})
        half_way.with_suffix(".new").replace(half_way)
    print(f"{args.group}: {done} of {args.samples} samples after {time.time() - started:.0f} s, {lost} turns lost", flush=True)
raw = total / done
image = bpy.data.images.new("whole", args.size, args.size, float_buffer=True, alpha=False)
image.pixels.foreach_set(np.concatenate([raw, np.ones((args.size, args.size, 1), np.float32)], axis=2).ravel())
result = pixels(clean(image))
np.save(folder / f"{args.group}.raw.npy", raw.astype(np.float16))
np.save(folder / f"{args.group}.npy", result.astype(np.float16))
half_way.unlink()
print(f"baked {args.group} at {args.size}, mean {raw.mean():.5f}, without noise {result.mean():.5f}")
