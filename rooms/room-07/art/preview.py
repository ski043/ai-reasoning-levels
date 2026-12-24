"""Quick look at what has been built. Usage: blender -b -P art/preview.py -- out.png [cam] [samples] [parts...]"""
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
args = sys.argv[sys.argv.index("--") + 1 :]
out, cam_name, samples = args[0], args[1] if len(args) > 1 else "start", int(args[2]) if len(args) > 2 else 48
bpy.ops.wm.read_factory_settings(use_empty=True)

import build  # noqa: E402

build.build(args[3:] or None)
build.lights_for_preview()
CAMS = {
    "start": ((-0.21, -4.0, 1.65), (0, 0, 2.05), 62),
    "west": ((1.6, -2.9, 1.65), (-3.4, 0.2, 0.9), 62),
    "east": ((-1.0, -2.6, 1.65), (4.0, 0.2, 1.0), 62),
    "north": ((-2.2, 1.2, 1.65), (1.8, 4.0, 1.0), 66),
    "nw": ((0.6, 2.6, 1.65), (-3.6, 2.4, 1.1), 62),
    "up": ((-3.0, -1.5, 1.2), (0.6, 0.6, 4.6), 75),
    "works": ((-0.5, -2.5, 1.35), (0, 0, 0.75), 55),
    "stand": ((0.25, -2.75, 1.55), (0.24, -1.7, 1.05), 45),
    "desk": ((3.05, -0.1, 1.55), (4.35, 0.0, 0.78), 62),
    "hatch": ((0.9, -2.2, 1.65), (2.6, -2.9, 0.0), 62),
    "top": ((0, 0, 13), (0, 0.001, 0), 50),
    "bed": ((-1.9, -1.5, 1.65), (-4.0, 0.1, 0.6), 62),
    "nook": ((-2.0, -2.0, 1.65), (-2.9, -4.0, 0.7), 62),
    "stove": ((1.3, 1.6, 1.6), (2.9, 3.3, 0.8), 62),
}
loc, target, fov = CAMS[cam_name]
sc = bpy.context.scene
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
cam.location = loc
cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
cam.data.sensor_fit = "VERTICAL"
cam.data.angle = fov * 3.14159 / 180
sc.camera = cam
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "METAL"
sc.cycles.device = "GPU"
sc.cycles.samples = samples
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1100, 620
sc.render.filepath = out
sc.view_settings.view_transform = "AgX"
bpy.ops.render.render(write_still=True)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
print("TRIS", tris)
