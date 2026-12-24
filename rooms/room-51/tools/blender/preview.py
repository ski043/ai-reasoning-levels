"""Renders a prop in roughly its final light.

tools/bl tools/blender/preview.py -- bed [--cam x,y,z] [--at x,y,z] [--fov 45] [--size 960x720] [--samples 48] [--out name] [--with shell,stove] [--off]
Without --cam it frames the prop from the middle of the room. --off switches the lamps off. Output: .dev/previews/<name>.png
"""
import argparse, importlib, math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector
import kit, lights

ap = argparse.ArgumentParser()
ap.add_argument("prop")
ap.add_argument("--cam"); ap.add_argument("--at"); ap.add_argument("--fov", type=float, default=45)
ap.add_argument("--size", default="960x720"); ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--out"); ap.add_argument("--with", dest="also", default=""); ap.add_argument("--off", action="store_true")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
importlib.import_module("props." + a.prop).build()
mine = [o for o in sc.objects if o.type == "MESH" and o.get("role")]
missing = [o.name for o in sc.objects if o.type == "MESH" and not o.get("role")]
if missing:
    print("WARNING, objects without static()/dynamic()/glow():", missing)
kit.stats()
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in mine for c in o.bound_box]
for extra in filter(None, a.also.split(",")):
    importlib.import_module("props." + extra).build()
if "shell" not in a.also and a.prop != "shell":
    lights.stand_in_room()
lights.add(lamps=not a.off)
lo, hi = (Vector([f(p[i] for p in pts) for i in range(3)]) for f in (min, max))
mid, size = (lo + hi) / 2, (hi - lo).length
print("  bounds", [round(v, 2) for v in lo], [round(v, 2) for v in hi])
at = Vector([float(v) for v in a.at.split(",")]) if a.at else mid
if a.cam:
    cam = Vector([float(v) for v in a.cam.split(",")])
else:
    d = (Vector((0.4, -1.2, 1.9)) - mid)
    d = (d.normalized() + Vector((0, 0, 0.35))).normalized()
    cam = mid + d * size * 0.62 / math.tan(math.radians(a.fov / 2))
c = bpy.data.cameras.new("c"); c.angle = math.radians(a.fov); c.clip_start = 0.01
co = bpy.data.objects.new("c", c); sc.collection.objects.link(co); sc.camera = co
co.location = cam; co.rotation_euler = (at - cam).to_track_quat("-Z", "Y").to_euler()
sc.render.resolution_x, sc.render.resolution_y = map(int, a.size.split("x"))
lights.cycles(a.samples)
sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
sc.render.filepath = os.path.join(kit.ROOT, ".dev", "previews", (a.out or a.prop) + ".png")
bpy.ops.render.render(write_still=True)
print("saved", sc.render.filepath)
