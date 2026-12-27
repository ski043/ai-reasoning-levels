"""Assembles the room. Run inside Blender:

    blender -b --python build.py -- --tex DIR --cloth DIR --mural FILE --out DIR [--preview NAMES] [--export]

The app only needs what lies in public/world. To make that again from nothing, run in this order:

    python textures.py TEX                        repeating surfaces
    python mountains.py mountains.npy             the mountains on the wallpaper
    python mural.py mountains.npy mural.png       the wallpaper
    python cloth.py CLOTH                         the bedding
    blender ... build.py ... --export             the room, and where everything lies in its light map
    blender ... bake.py ...                       once for each group of lights: lamps fire cool warm flash shade
    python pack.py ...                            small files for the browser

The light belongs to one export: after a change of the model, bake and pack it again. Python needs numpy, scipy,
numba and Pillow.
"""
import argparse
import json
import math
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True

import bpy
from mathutils import Vector

import doll
import export
import furniture
import globe
import house
import shapes
import surfaces

args = argparse.ArgumentParser()
args.add_argument("--tex")
args.add_argument("--cloth")
args.add_argument("--mural")
args.add_argument("--out")
args.add_argument("--preview", default="")
args.add_argument("--samples", type=int, default=12)
args.add_argument("--size", type=int, default=720)
args.add_argument("--export", action="store_true")
args = args.parse_args(sys.argv[sys.argv.index("--") + 1:])

started = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
house.PRINTS.update(json.loads((HERE / "prints.json").read_text()))
furniture.CLOTH = Path(args.cloth)
house.build()
with shapes.group(zone="props"):
    furniture.build()
globe.build()
doll.build()
print("modelled", len(shapes.PARTS), "parts,", sum(len(o.data.vertices) for o in shapes.PARTS), "vertices,",
      sum(len(p.vertices) - 2 for o in shapes.PARTS for p in o.data.polygons), "triangles", round(time.time() - started, 1), "s")

names = list(shapes.MATERIALS)
glow = {"lamp": 14, "moon": 1.0, "window": 6, "fairy": 20, "ember": 0}
for obj in [o for o in shapes.PARTS if o["layer"] == "proxy"]:
    obj.hide_render = bool(args.preview)
made = [surfaces.make(n, args.tex, args.mural, glow) for n in names]
for obj in shapes.PARTS:
    obj.data.materials.append(made[obj["mat"]])
    limit = math.radians(obj["smooth"])
    obj.data.set_sharp_from_angle(angle=limit)
VIEWS = {  # position, target, field of view
    "bed": ((0.4, 1.62, 2.3), (0, 1.35, -3), 72),
    "window": ((0.5, 1.62, -0.5), (0, 1.25, 3), 72),
    "left": ((2.2, 1.6, 1.0), (-3.6, 1.1, -0.2), 72),
    "right": ((-2.4, 1.6, 0.6), (3.6, 1.1, -0.3), 72),
    "table": ((0.35, 1.45, 0.35), (0, 0.8, 1.35), 60),
    "desk": ((2.35, 1.4, 0.75), (3.6, 0.8, 0.75), 70),
    "fire": ((-1.9, 1.1, -0.5), (-3.8, 0.6, -0.65), 65),
    "corner": ((-1.9, 1.6, 1.4), (-3.4, 0.85, 2.4), 65),
    "door": ((2.0, 1.5, -1.5), (3.6, 1.2, -1.7), 70),
    "up": ((0, 1.6, 0.6), (0, 3.9, -0.4), 80),
    "facade": ((3.6, 1.2, 14.5), (0, 0.6, 0.5), 46),
    "aside": ((13.5, 4.5, 6.5), (0, 0.6, 0.4), 50),
    "behind": ((-11, 5.0, -10), (0, 0.8, 0), 50),
    "globe": ((-7, 13, 42), (0, -1.5, 0.85), 34),
    "button": ((-3, -2.6, 24), (0, -5.6, 9), 42),
    "balcony": ((0.4, 1.60, 3.55), (-0.7, -0.1, 7), 76),
    "outlook": ((1.8, 1.60, 4.3), (-4.5, -0.4, 3.0), 76),
    "back_in": ((-0.6, 1.55, 4.7), (0.1, 1.3, 0), 76),
    "doll": ((-0.9, 1.5, -2.1), (0, 1.05, 0), 46),
    "doll_back": ((1.5, 1.7, 1.7), (0, 1.0, 0), 46),
    "crown": ((0.5, 1.6, 0.2), (-3.4, 3.7, -3), 46),
    "pig": ((0.22, 0.90, 0.92), (0.36, 0.79, 1.14), 40),
}


def look(name):
    eye, target, fov = VIEWS[name]
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    a, b = shapes.TO_BLENDER @ Vector(eye), shapes.TO_BLENDER @ Vector(target)
    cam.location = a
    cam.rotation_euler = (b - a).to_track_quat("-Z", "Y").to_euler()
    cam.data.angle = math.radians(fov)
    cam.data.clip_start = 0.02
    scene.camera = cam


if args.export:
    folder = Path(args.out)
    export.FACTS[:] = [{"bone": o["bone"]} for o in shapes.PARTS]
    about, *_ = export.write(list(shapes.PARTS), folder)
    about["lights"] = {"lamps": furniture.LAMPS, "candles": furniture.CANDLES, "fire": furniture.FIRE, "lanterns": globe.LANTERNS, "post": globe.LAMP_POST}
    (folder / "world.json").write_text(json.dumps(about, separators=(",", ":")))
    bpy.ops.wm.save_as_mainfile(filepath=str(folder / "world.blend"), compress=False)
    print("finished after", round(time.time() - started, 1), "s")

if args.preview:
    for obj in shapes.PARTS:  # the doll only poses for its own portraits
        if obj["layer"] == "doll":
            obj.hide_render = "doll" not in args.preview
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.render.use_persistent_data = True
    scene.render.resolution_x, scene.render.resolution_y = args.size, args.size * 5 // 8
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.6
    world = bpy.data.worlds.new("night")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.08, 0.2, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    for p, color, watts, size in [((0, 2.70, -0.45), (1, 0.80, 0.55), 170, 0.15), *[(p, (1, 0.72, 0.42), 14, 0.03) for p in furniture.LAMPS if p[0]],
                                  *[(p, (1, 0.45, 0.12), 45, 0.12) for p in furniture.FIRE],
                                  *[(p, (1, 0.66, 0.30), 14, 0.05) for p in globe.LANTERNS], ((-8, 16, 22), (0.6, 0.72, 1.0), 9000, 3), ((25, 30, 40), (1.0, 0.75, 0.5), 9000, 4)]:
        light = bpy.data.lights.new("lamp", "POINT")
        light.color, light.energy, light.shadow_soft_size = color, watts, size
        obj = bpy.data.objects.new("lamp", light)
        obj.location = shapes.TO_BLENDER @ Vector(p)
        scene.collection.objects.link(obj)
    for name in (list(VIEWS) if args.preview == "all" else args.preview.split(",")):
        t = time.time()
        look(name)
        scene.render.filepath = str(Path(args.out) / f"{name}.png")
        bpy.ops.render.render(write_still=True)
        print("rendered", name, round(time.time() - t, 1), "s")
