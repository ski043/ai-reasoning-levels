"""Cycles stills used while designing the room."""

import math
import os

import bpy

import kit

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".tools", "preview")

# name: (position, target, vertical field of view)
CAMERAS = {
    "entry": ((0.25, 1.66, 2.75), (-0.05, 1.75, -3.7), 62),
    "wide": ((3.55, 2.65, 3.2), (-1.3, 0.9, -1.6), 68),
    "bed": ((0.3, 1.65, 2.0), (-3.6, 0.95, -0.2), 58),
    "desk": ((0.9, 1.65, 0.35), (4.0, 0.95, -1.2), 58),
    "south": ((0.4, 1.66, -2.4), (0.1, 1.45, 3.7), 64),
    "button": ((1.5, 1.55, -0.9), (3.0, 1.2, -3.3), 55),
    "switch": ((-1.6, 1.55, -1.5), (-3.2, 1.5, -3.7), 55),
    "chand": ((1.2, 1.7, 1.6), (0.0, 3.1, -0.35), 55),
}


def setup_cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type != "CPU"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 5
    scene.cycles.sample_clamp_indirect = 8.0
    return scene


def previews(names):
    scene = setup_cycles(96)
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = float(os.environ.get("EXPOSURE", "0"))
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.004, 0.035, 0.065, 1)
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world
    for obj in bpy.context.scene.collection.objects:
        if obj.type == "LIGHT":
            obj.visible_camera = False
    if os.environ.get("NIGHT"):
        for obj in scene.collection.objects:
            if obj.get("lightgroup") == "lamps":
                obj.hide_render = True
    camera_data = bpy.data.cameras.new("cam")
    camera_data.sensor_fit = "VERTICAL"
    camera = bpy.data.objects.new("cam", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    os.makedirs(OUT, exist_ok=True)
    for name in names or list(CAMERAS):
        position, target, fov = CAMERAS[name]
        camera_data.angle = math.radians(fov)
        camera.location = kit.to_blender(position)
        direction = kit.to_blender(target) - camera.location
        camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(OUT, f"{name}{'_night' if os.environ.get('NIGHT') else ''}.png")
        bpy.ops.render.render(write_still=True)
        print("rendered", scene.render.filepath)
