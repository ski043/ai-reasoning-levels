"""Builds the room, bakes its light, and exports it for the browser.

  python tools/blender/build.py preview OUT.png [x y z tx ty tz fov]
  python tools/blender/build.py bake SAMPLES SIZE
"""
import math
import sys
import tempfile
import time
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
import architecture  # noqa: E402
import furniture  # noqa: E402
import kit  # noqa: E402
import party  # noqa: E402


def use_gpu(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "METAL"


def lamp(name, kind, loc, power, colour, size=0.05, group="lamps", **extra):
    data = bpy.data.lights.new(name, kind)
    data.energy = power
    data.color = colour
    if kind == "AREA":
        data.size = size
    elif kind != "SUN":
        data.shadow_soft_size = size
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    if "look" in extra:
        obj.rotation_euler = (Vector(extra["look"]) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return kit.link(obj, "light_" + group)


WARM = (1.0, 0.66, 0.36)
AMBER = (1.0, 0.56, 0.26)


def lights():
    """The electric light, and everything that shines when it is off."""
    for r, z, n in ((0.78, 4.68, 8), (0.54, 4.48, 6), (0.30, 4.28, 4)):
        for i in range(n):
            a = math.tau * (i + 0.5) / n
            lamp("ch", "POINT", (math.cos(a) * r, 0.4 + math.sin(a) * r, z), 17, WARM, 0.07)
    for side in (-1, 1):
        lamp("bedside", "POINT", (side * 1.50, -4.16, 0.86), 15, AMBER, 0.05)
    lamp("banker", "AREA", (4.68, -1.22, 1.09), 7, AMBER, 0.12, look=(4.60, -1.24, 0.7))
    lamp("board", "AREA", (4.78, -1.75, 2.78), 3, WARM, 0.3, look=(4.98, -1.75, 2.1))
    for x, y in ((-4.88, 3.55), (-4.88, -3.55), (4.88, 3.52), (4.88, -3.80)):
        lamp("sconce", "POINT", (x, y, 2.36), 13, WARM, 0.06)
    # The other group is baked as pure red, green and blue, so that the browser
    # can fade and tint three lights separately: fireworks on the left, fireworks
    # on the right, and the fire.
    left, right = Vector((-26, 62, 38)), Vector((30, 60, 31))
    for at, colour, name in ((left, (1, 0, 0), "left"), (right, (0, 1, 0), "right")):
        lamp(name, "POINT", at, 330_000, colour, 0.55, "night")
        lamp(name + "_sky", "AREA", (at.x * 0.6, 34, 12), 26_000, colour, 46, "night", look=(0, 4.5, 2.5))
    lamp("fire", "POINT", (-4.74, 0.0, 0.34), 60, (0, 0, 1), 0.13, "night")
    lamp("fire2", "POINT", (-4.70, 0.12, 0.22), 25, (0, 0, 1), 0.10, "night")
    for y, tall in ((-0.98, 0.30), (-0.80, 0.20), (-0.88, 0.13), (0.98, 0.26), (0.82, 0.16)):
        lamp("candle", "POINT", (-4.43, y, 1.275 + 0.105 + tall), 2.2, (0, 0, 1), 0.012, "night")


def show(group, visible):
    for obj in bpy.data.collections[group].objects:
        obj.hide_render = not visible


def build_all():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    start = time.time()
    architecture.build()
    furniture.build()
    party.build()
    lights()
    for group in ("hidden", "moving"):
        if group in bpy.data.collections:
            show(group, False)
    for obj in bpy.data.objects:
        if obj.type == "MESH" and obj.data.materials and obj.data.materials[0].name.startswith("glass"):
            obj.hide_render = True
    world = bpy.data.worlds.new("night")
    bpy.context.scene.world = world
    world.color = (0, 0, 0)
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    tris = {}
    for collection in bpy.context.scene.collection.children:
        count = 0
        for obj in collection.objects:
            if obj.type == "MESH":
                obj.data.calc_loop_triangles()
                count += len(obj.data.loop_triangles)
        tris[collection.name] = count
    print("built in %.1fs" % (time.time() - start), tris, flush=True)


def preview(out, view, with_guests=False, with_cat=False):
    use_gpu(32)
    for obj in bpy.data.collections["moving"].objects:
        wanted = (("ghost", "props") if with_guests else ()) + (("cat_leap", "cat_head", "cat_coll", "cat_whi") if with_cat else ())
        obj.hide_render = not obj.name.startswith(wanted or ("-",))
        if with_cat and obj.name in {"cat_leap"}:
            obj.location = (0, 0, 3)
        if with_cat and obj.name in {"cat_head", "cat_collar", "cat_whiskers"}:
            obj.location = (0.205, 0, 3.085)
    scene = bpy.context.scene
    scene.cycles.use_denoising = True
    x, y, z, tx, ty, tz, fov = view
    camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    camera.data.lens_unit = "FOV"
    camera.data.sensor_fit = "VERTICAL"
    camera.data.angle = math.radians(fov)
    camera.data.clip_start = 0.02
    camera.location = (x, y, z)
    camera.rotation_euler = (Vector((tx, ty, tz)) - Vector((x, y, z))).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.03, 0.05, 0.12, 1)
    scene.render.resolution_x, scene.render.resolution_y = 1200, 750
    scene.render.filepath = out
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.4
    bpy.ops.render.render(write_still=True)


CACHE = Path(tempfile.gettempdir()) / "room68.blend"


def reopen_or_build():
    """Building takes a while, so an unchanged room is opened from a copy."""
    sources = [Path(__file__).parent / f"{n}.py" for n in ("kit", "architecture", "furniture", "party", "build")]
    newest = max(p.stat().st_mtime for p in sources if p.exists())
    if CACHE.exists() and CACHE.stat().st_mtime > newest:
        bpy.ops.wm.open_mainfile(filepath=str(CACHE))
        return
    build_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(CACHE))


if __name__ == "__main__":
    args = sys.argv[1:]
    reopen_or_build()
    if args[0] == "preview":
        for at in range(1, len(args), 8):
            t = time.time()
            preview(args[at], [float(v) for v in args[at + 1:at + 8]], "guests" in args[at], "cat" in args[at])
            print(args[at], "%.1fs" % (time.time() - t), flush=True)
    elif args[0] == "bake":
        sys.modules["build"] = sys.modules["__main__"]
        import bake
        bake.run(int(args[1]), int(args[2]))
