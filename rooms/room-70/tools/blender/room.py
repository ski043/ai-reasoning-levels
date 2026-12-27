"""Builds the suite, previews it, bakes its light and exports it.

    python tools/blender/room.py preview <out.png> [view] [samples]
    python tools/blender/room.py prepare | bake <space|lamps|night|fire> <A|B> [samples] | finish | export     (see room_bake.py)

$ROOM_BLEND keeps the built scene between runs, $CLOTH_CACHE the simulated cloth, $BAKE_DIR the bakes.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import bpy

import room_furniture as rf
import room_materials as rm
import room_shell as rs
import room_things as rt
from kit import *

HERE = os.path.dirname(__file__)
ASSETS = os.path.join(HERE, "../../public/assets")

VIEWS = {  # eye, target, vertical field of view
    "spawn": ((1.75, 1.62, 2.65), (-0.25, 1.22, -3.4), 62),
    "back": ((0.2, 1.62, -2.9), (-0.6, 1.2, 3.4), 68),
    "desk": ((0.9, 1.62, -0.3), (3.6, 1.35, -0.7), 62),
    "bed": ((0.6, 1.62, 0.7), (-3.2, 0.95, 0.0), 58),
    "button": ((0.75, 1.6, -1.9), (1.15, 1.45, -3.4), 55),
    "facade": ((-0.6, 1.62, -5.3), (0.4, 1.5, -3.4), 75),
    "corner": ((-1.0, 1.62, 0.6), (3.2, 1.2, 2.6), 62),
    "arm": ((0.3, 1.5, -0.8), (-2.4, 0.7, -2.7), 50),
}


def build():
    reset()
    t = time.time()
    rs.build_shell()
    rf.build_bed(); rf.build_nightstands(); rf.build_desk(); rf.build_chair(); rf.build_armchair()
    rf.build_stove(); rf.build_cabinet(); rf.build_chandelier(); rf.build_sconces()
    rt.build_pictures(); rt.build_night_board(); rt.build_button(); rt.build_switch(); rt.build_clock(); rt.build_telescope()
    rt.build_champagne(); rt.build_luggage(); rt.build_books(); rt.build_garlands(); rt.build_rug(); rt.build_balcony_things()
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in OBJECTS)
    print(f"built {len(OBJECTS)} objects, {tris / 1000:.0f}k triangles in {time.time() - t:.0f}s")


def cycles(samples):
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = os.environ.get("CYCLES_DEVICE", "GPU")  # CPU is slower, but no graphics driver interferes
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.max_bounces = 8
    s.cycles.diffuse_bounces = 6
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.cycles.sample_clamp_indirect = 6
    return s


def clear_preview():
    for o in [o for o in bpy.data.objects if o.type != "MESH"]:
        bpy.data.objects.remove(o)


def preview(out, view="spawn", samples=48, size=(1280, 720)):
    s = cycles(samples)
    s.cycles.use_denoising = True
    clear_preview()
    rm.build()
    rm.world(0.5)
    eye, target, fov = VIEWS[view]
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    s.collection.objects.link(cam)
    s.camera = cam
    d = Vector(target) - Vector(eye)
    z = -d.normalized()
    x = Vector((0, 1, 0)).cross(z).normalized()
    cam.matrix_world = Matrix.Translation(eye) @ Matrix((x, z.cross(x), z)).transposed().to_4x4()
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle = math.radians(fov)
    cam.data.clip_start = 0.02
    s.render.resolution_x, s.render.resolution_y = size
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    s.view_settings.exposure = 0.0
    s.render.filepath = os.path.abspath(out)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "preview"
    scratch = os.environ.get("ROOM_BLEND")
    if cmd in ("bake", "merge", "export", "finish"):
        pass  # these open the prepared scene themselves
    elif scratch and os.path.exists(scratch) and cmd != "build":
        bpy.ops.wm.open_mainfile(filepath=scratch)
    else:
        build()
        if scratch:
            bpy.ops.wm.save_as_mainfile(filepath=scratch)
    if cmd == "preview":
        for v in sys.argv[3].split(","):
            preview(sys.argv[2] + f"_{v}.png", v, int(sys.argv[4]) if len(sys.argv) > 4 else 48)
    elif cmd in ("prepare", "export", "bake", "merge", "finish"):
        import room_bake

        getattr(room_bake, cmd)(*sys.argv[2:])
