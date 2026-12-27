"""Clay renders of a mesh saved as .npz (v, t, optional c), to judge the sculpture before it gets fur.

  python preview.py mesh.npz out.png [view,view,...] [size]     views: front three side top back
"""
import sys

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image

mesh_path, out = sys.argv[1], sys.argv[2]
views = (sys.argv[3] if len(sys.argv) > 3 else "front,three,side").split(",")
size = int(sys.argv[4]) if len(sys.argv) > 4 else 640
DIRECTIONS = {"front": (0, 0.0, 1), "three": (0.75, 0.15, 1), "side": (1, 0, 0), "top": (0, 1, 0.3), "back": (-0.4, 0.4, -1), "low": (0.2, -0.5, 1), "guest": (-0.04, -0.03, 1)}

bpy.ops.wm.read_factory_settings(use_empty=True)
data = np.load(mesh_path)
v, t = data["v"], data["t"]
mesh = bpy.data.meshes.new("m")
mesh.from_pydata(np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1).tolist(), [], t.tolist())
mesh.polygons.foreach_set("use_smooth", [True] * len(t))
if "c" in data:
    layer = mesh.color_attributes.new("c", "FLOAT_COLOR", "POINT")
    layer.data.foreach_set("color", np.c_[data["c"], np.ones(len(v))].astype(np.float32).ravel())
obj = bpy.data.objects.new("m", mesh)
scene = bpy.context.scene
scene.collection.objects.link(obj)
mat = bpy.data.materials.new("clay")
mat.use_nodes = True
bsdf = mat.node_tree.nodes["Principled BSDF"]
bsdf.inputs["Base Color"].default_value = (0.35, 0.33, 0.31, 1)
bsdf.inputs["Roughness"].default_value = 0.55
if "c" in data:
    attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "c"
    mat.node_tree.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
mesh.materials.append(mat)

world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.25, 0.27, 0.3, 1)
scene.world = world
centre = Vector(((v[:, 0].min() + v[:, 0].max()) / 2, -(v[:, 2].min() + v[:, 2].max()) / 2, (v[:, 1].min() + v[:, 1].max()) / 2))
extent = float((v.max(0) - v.min(0)).max())
key = bpy.data.lights.new("key", "SUN")
key.energy, key.angle = 2.6, 0.3
lamp = bpy.data.objects.new("key", key)
lamp.rotation_euler = (Vector((-0.8, 0.7, -0.9))).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(lamp)
camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
camera.data.lens = 70
scene.collection.objects.link(camera)
scene.camera = camera

prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == "METAL"
scene.render.engine = "CYCLES"
scene.cycles.device = "GPU"
scene.cycles.samples = 24
scene.cycles.use_denoising = False
scene.render.resolution_x = scene.render.resolution_y = size
scene.view_settings.view_transform = "Standard"

tiles = []
for view in views:
    x, y, z = DIRECTIONS[view]
    d = Vector((x, -z, y)).normalized()
    camera.location = centre + d * extent * 2.35
    camera.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = f"{out}.{view}.png"
    bpy.ops.render.render(write_still=True)
    tiles.append(np.array(Image.open(f"{out}.{view}.png").convert("RGB")))
Image.fromarray(np.concatenate(tiles, 1)).save(out)
