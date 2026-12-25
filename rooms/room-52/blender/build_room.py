"""Builds the whole room from nothing and bakes its light.

    python blender/build_room.py                 full build (a few minutes)
    python blender/build_room.py --preview DIR   only render test photos
    python blender/build_room.py --draft         quick low-quality bake

Needs Blender's Python module (pip install bpy==5.3.1 pillow) or run it with
`blender -b -P blender/build_room.py`. The results in public/room/ are
committed, so the app itself never needs Blender.
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

import bake  # noqa: E402
import exterior  # noqa: E402
import geo  # noqa: E402
import interior  # noqa: E402
import textures  # noqa: E402


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    start = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if "--keep-textures" not in args:
        textures.build_all()
    interior.build()
    exterior.build()
    print(f"built {len(geo.OBJECTS)} objects, "
          f"{sum(len(o.data.polygons) for o in geo.OBJECTS)} faces in {time.time() - start:.0f}s", flush=True)
    bake.setup_cycles(128)
    bake.assign_materials()
    bake.build_lights()

    if "--preview" in args:
        folder = args[args.index("--preview") + 1]
        os.makedirs(folder, exist_ok=True)
        views = {
            "start": ((0.0, 1.55, 2.45), (0.15, 1.2, -1.0), 58),
            "fire": ((-1.0, 1.55, 1.2), (2.6, 1.0, -0.4), 52),
            "bed": ((1.2, 1.6, 1.3), (-2.6, 0.8, -1.3), 55),
            "back": ((0.3, 1.6, -1.6), (-0.3, 1.2, 2.6), 62),
            "tree": ((0.2, 1.5, 0.6), (2.3, 1.1, -2.0), 52),
            "outside": ((4.2, 4.6, -8.2), (-0.3, 1.0, -2.0), 52),
            "hearth": ((1.0, 1.0, 0.1), (3.0, 0.7, -0.1), 48),
            "cat": ((1.55, 1.75, -0.55), (2.65, 1.55, -0.78), 30),
        }
        only = [a for a in args if a in views]
        for name, (eye, target, fov) in views.items():
            if only and name not in only:
                continue
            if name == "outside":
                for o in geo.OBJECTS:
                    o.hide_render = False
            bake.preview(os.path.join(folder, f"{name}.png"), eye, target, fov=fov, samples=64, size=(1280, 720))
        return

    draft = "--draft" in args
    maps = {
        "int": bake.bake_maps("int", 1024 if draft else 2048, 64 if draft else 480),
        "ext": bake.bake_maps("ext", 512 if draft else 1024, 48 if draft else 320),
    }
    bake.bake_vertices("int", 96 if draft else 900)
    bake.bake_vertices("ext", 64 if draft else 480)
    import export
    export.write(maps)
    import probes
    probes.write(256 if draft else 1200)
    print(f"done in {time.time() - start:.0f}s")


main()
