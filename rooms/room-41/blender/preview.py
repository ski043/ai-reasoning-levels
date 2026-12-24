"""Render a prop on its own.  python blender/preview.py bed out.png [--views 3q,front,side,top,back,close] [--focus x,y,z,dist]"""
import argparse
import importlib
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("prop"); ap.add_argument("out")
ap.add_argument("--views", default="3q,front,side")
ap.add_argument("--focus", default="")
ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--size", default="720x720")
ap.add_argument("--clay", action="store_true", help="grey override, to judge the modelling alone")
a = ap.parse_args()

lib.reset()
obs = [o for o in importlib.import_module("props." + a.prop).build() if o.type == "MESH"]
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in obs for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
print(f"{a.prop}: {len(obs)} objects, {lib.tris(obs)} triangles, size {tuple(round(x, 3) for x in hi - lo)}, min z {lo.z:.3f}")
for o in obs:
    if o.name.startswith("dyn_"):
        print("  dynamic:", o.name, "pivot", tuple(round(x, 3) for x in o.matrix_world.translation))

s = bpy.context.scene
s.render.engine = "CYCLES"
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "METAL"; p.get_devices()
for d in p.devices:
    d.use = d.type == "METAL"
s.cycles.device = "GPU"; s.cycles.samples = a.samples; s.cycles.use_denoising = True
s.view_settings.view_transform = "AgX"; s.view_settings.look = "AgX - Medium High Contrast"
w, h = map(int, a.size.split("x"))
s.render.resolution_x, s.render.resolution_y = w, h
world = bpy.data.worlds.new("w"); s.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.10, 0.17, 0.24, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
centre = (lo + hi) / 2; dist = (hi - lo).length * 1.45
if a.focus:
    x, y, z, dist = map(float, a.focus.split(","))
    centre = Vector((x, y, z))
size = max((hi - lo).length, 0.3)
ground = lib.box("ground", (size * 30, size * 30, 0.02), (centre.x, centre.y, lo.z - 0.0101), mat="floor", bevel=0)
if a.clay:
    m = bpy.data.materials.new("clay"); m.use_nodes = True
    m.node_tree.nodes[0].inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1) if "Base Color" in m.node_tree.nodes[0].inputs else None
    bpy.context.view_layer.material_override = m
for loc, energy, colour, sz in (((-1.2, -1.4, 1.7), 90, (1, 0.80, 0.58), 0.7), ((1.6, 0.6, 1.2), 45, (0.45, 0.70, 1), 1.2)):
    l = bpy.data.lights.new("k", "AREA"); l.energy = energy * size * size; l.color = colour; l.size = sz * size
    o = bpy.data.objects.new("k", l); s.collection.objects.link(o)
    o.location = centre + Vector(loc) * size
    o.rotation_euler = (centre - o.location).to_track_quat("-Z", "Y").to_euler()
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); s.collection.objects.link(cam); s.camera = cam
cam.data.lens = 50; cam.data.clip_start = 0.01; cam.data.clip_end = 1000
dirs = dict([("3q", (-0.75, -1, 0.55)), ("front", (0, -1, 0.12)), ("side", (1, -0.02, 0.15)), ("back", (0.6, 1, 0.5)), ("top", (0, -0.15, 1)), ("close", (0.5, -1, 0.35)), ("below", (-0.7, -1, -0.35))])
files = []
for v in a.views.split(","):
    d = Vector(dirs[v]).normalized()
    cam.location = centre + d * dist
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    f = f"{a.out[:-4]}_{v}.png"
    s.render.filepath = os.path.abspath(f)
    bpy.ops.render.render(write_still=True)
    files.append(f)
from PIL import Image  # noqa: E402
sheet = Image.new("RGB", (w * len(files), h))
for i, f in enumerate(files):
    sheet.paste(Image.open(f).convert("RGB"), (i * w, 0)); os.remove(f)
sheet.save(a.out)
print("wrote", a.out)
