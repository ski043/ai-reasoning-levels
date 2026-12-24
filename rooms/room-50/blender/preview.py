"""Quick Cycles renders to look at the work: python blender/preview.py shot [lights...]"""
import math
import os
import sys
import time

import bpy
import addon_utils  # comes with bpy, so it has to follow it
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

SHOTS = {
    "start": ((0, -3.3, 1.62), (0, 3.6, 1.72), 55),
    "back": ((0, 2.4, 1.62), (0, -3.6, 1.45), 62),
    "left": ((1.6, -.4, 1.6), (-3.1, .6, 1.0), 62),
    "right": ((-1.5, -.6, 1.6), (3.1, .4, 1.1), 62),
    "rear-left": ((1.2, -.6, 1.6), (-3.1, -2.4, 1.0), 60),
    "rear-right": ((-1.2, -1.0, 1.6), (3.1, -2.5, 1.0), 60),
    "window": ((0, 1.3, 1.6), (0, 3.6, 1.75), 65),
    "button": ((.35, 1.15, 1.5), (0, 2.05, .95), 45),
    "tree": ((.4, .6, 1.6), (2.2, 2.4, 1.3), 60),
    "up": ((0, -2.0, 1.2), (0, .5, 3.6), 70),
    "diver": ((-.9, 1.5, 1.6), (-2.4, 2.9, 1.15), 55),
    "horn": ((-1.75, -1.75, 1.45), (-3.0, -1.85, 1.0), 55),
    "desk": ((1.75, -2.2, 1.55), (2.95, -2.5, .8), 55),
    "tea": ((1.15, -.75, 1.25), (1.62, -1.42, .55), 45),
    "gifts": ((.9, 1.0, 1.0), (1.95, 2.0, .2), 50),
    "socks": ((1.3, -.2, 1.6), (2.9, -.1, 1.65), 55),
    "jelly": ((0, -1.6, 2.2), (0, .2, 3.2), 45),
    "village": ((0, -3.3, 1.62), (0, 3.6, 1.85), 26),
    "pane": ((0, 2.75, 1.7), (.3, 9, 1.35), 75),
    "street": ((1.8, 5.2, .6), (-.6, 20, 1.2), 60),
    "house": ((-1.4, 10.6, 1.0), (-3.4, 14.8, 1.2), 50),
    "lamp": ((1.4, 6.6, .3), (-.2, 8.4, .1), 50),
    "whale": ((7, 288, 1.5), (0, 300, -.2), 45),
    "eye": ((3.5, 296.6, .1), (2.86, 298.7, -.13), 34),
    "otto": ((29.75, 298.75, .42), (30, 300, .28), 32),
    "seahorse": ((60.6, 298.6, .5), (60, 300, .28), 36),
    "sleigh": ((92.2, 297.2, 1.6), (89.9, 300, .8), 40),
    "lanternfish": ((120.06, 299.7, .05), (120, 300, 0), 34),
    "star": ((150.1, 299.2, .05), (150, 300, 0), 30),
    "cat": ((-1.35, -.25, 1.25), (-2.12, .42, .72), 30),
    "duck": ((-.35, 2.45, .95), (-.62, 3.24, .58), 32),
    "case": ((-.9, -2.0, 1.2), (-1.28, -3.18, .2), 38),
    "horn-front": ((-1.6, -1.55, 1.42), (-2.9, -1.5, 1.2), 34),
    "door": ((0, -1.9, 1.66), (0, -3.6, 1.72), 42),
    "call": ((-.55, -2.95, 1.42), (-.80, -3.6, 1.26), 34),
    "ledger": ((2.15, -2.35, 1.35), (2.75, -2.4, .78), 34),
    "records": ((-1.75, -1.75, .95), (-2.95, -1.8, .58), 44),
    "mug": ((1.2, -1.05, 1.0), (1.55, -1.38, .57), 26),
    "greeting": ((.3, -1.2, 2.0), (.95, -3.6, 2.95), 46),
    "letter": ((2.28, -2.75, 1.45), (2.70, -2.72, .76), 38),
    "bottle": ((-2.0, -2.1, 1.15), (-2.85, -2.16, .92), 40),
}


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable("cycles", default_set=True)
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "GPU"
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[1].default_value = 0
    s.world = w
    return s


def shoot(name, path, samples=48, size=(1280, 720), exposure=0.0, shot=None):
    s = bpy.context.scene
    at, to, fov = shot or SHOTS[name]
    cam = bpy.data.cameras.new(name)
    cam.sensor_fit = "VERTICAL"
    cam.angle = math.radians(fov)
    cam.clip_start = .02
    ob = bpy.data.objects.new(name, cam)
    ob.location = at
    ob.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    s.collection.objects.link(ob)
    s.camera = ob
    s.render.resolution_x, s.render.resolution_y = size
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    s.view_settings.exposure = exposure
    s.render.image_settings.file_format = "JPEG"
    s.render.filepath = path
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"{name}: {time.time() - t:.1f}s", flush=True)


if __name__ == "__main__":
    shots = (sys.argv[1] if len(sys.argv) > 1 else "start").split(",")
    on = (sys.argv[2] if len(sys.argv) > 2 else "all").replace("all", "lamps,tree,sea,fire,moon,village").split(",")
    samples = int(sys.argv[3]) if len(sys.argv) > 3 else 40
    setup()
    import lights
    import room
    t = time.time()
    room.build((os.environ.get("ONLY") or "").split(",") if os.environ.get("ONLY") else None)
    print(f"built in {time.time() - t:.1f}s", flush=True)
    lights.only(*on)
    out = os.path.join(HERE, "..", ".work", "shots")
    os.makedirs(out, exist_ok=True)
    for shot in shots:
        shoot(shot, os.path.join(out, shot + ("" if "lamps" in on else "-dark") + ".jpg"), samples)
