"""Bakes the giant living room around the snow globe into panorama layers.

  python tools/blender/world.py render --work DIR [--parts room,table] [--layers fire,tree,night,globe] [--width 4096] [--samples 512] [--clock-only]
  python tools/blender/world.py lights --work DIR      # directions, colours and lens masks of all small lights
  python tools/blender/world.py pack   --work DIR      # writes public/assets/world-*.webp and world.json
  python tools/blender/world.py view   --work DIR --look AZ,EL,FOV [--sharp]   # ordinary camera, to check the models

The layers are linear light: everything lit by the fire, by the tree and lamps, by the window, and by the globe itself.
"""

import argparse
import json
import math
import random
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from scipy.ndimage import gaussian_filter

sys.path.insert(0, str(Path(__file__).parent))
import world_clock
import world_lights
import world_room
import world_table
import world_tree
from world_kit import EYE, GLOBE_CENTRE, LIGHT_GROUPS, lamp, show_only

ASSETS = Path(__file__).resolve().parents[2] / "public" / "assets"
CLOCK_APERTURE = 0.11  # the clock is rendered with a smaller lens opening, so that the time can be read

# The things on the table and the clock are nearly in focus, so this part of the panorama has twice as many pixels:
# u0, u1 (three's equirectangular u; 0.25 is the window) and top, bottom (0 = zenith, 1 = nadir).
TABLE_WINDOW = (0.25 - 88 / 360, 0.25 + 106 / 360, (90 - 16) / 180, (90 + 19) / 180)

# The finished picture wants the fire and the tree a little livelier than they were rendered.
GAIN = {"fire": 1.6, "tree": 1.2, "night": 1.0, "globe": 1.0}


def build_scene():
    """Returns (small lights, clock objects)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng = random.Random(1931)
    branches = world_tree.build_tree(rng)
    balls = world_tree.build_baubles(rng, branches)
    bulbs = world_tree.build_tree_lights(rng, branches, EYE)
    star = world_tree.build_star(rng)
    world_room.build_room(rng)
    world_table.build_table_top()
    clock = world_clock.build_clock()
    lamp("globe", "globe light", GLOBE_CENTRE, (1, 1, 1), 0.64, radius=0.06, glossy=False)

    candles = [{"kind": "candle", "position": p, "color": (1.0, 0.56, 0.20), "power": 1.0, "coloured": False} for p in world_room.CANDLES]
    lights = bulbs + [star] + world_room.GARLAND_BULBS + candles
    lights += world_lights.bauble_glints(balls, bulbs) + world_lights.town_lights(rng)
    return lights, clock


def set_up_cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    preferences = bpy.context.preferences.addons["cycles"].preferences
    preferences.compute_device_type = "METAL"
    preferences.get_devices()
    for device in preferences.devices:
        device.use = device.type == "METAL"
    cycles = scene.cycles
    cycles.device = "GPU"
    cycles.samples = samples
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = 0.012
    cycles.use_denoising = True
    cycles.denoiser = "OPENIMAGEDENOISE"
    cycles.denoising_use_gpu = True
    cycles.max_bounces = 7
    cycles.diffuse_bounces = 3
    cycles.glossy_bounces = 4
    cycles.transmission_bounces = 7
    cycles.transparent_max_bounces = 12
    cycles.caustics_reflective = False
    cycles.caustics_refractive = False
    cycles.sample_clamp_indirect = 2.0
    scene.world = bpy.data.worlds.new("black")
    next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND").inputs["Strength"].default_value = 0
    settings = scene.render.image_settings
    settings.file_format = "OPEN_EXR"
    settings.color_mode = "RGBA"
    settings.color_depth = "32"
    scene.render.resolution_percentage = 100
    return scene


def set_up_camera(scene, aperture=world_lights.APERTURE_RADIUS):
    data = bpy.data.cameras.new("eye")
    data.type = "PANO"
    data.panorama_type = "EQUIRECTANGULAR"
    data.clip_start = 0.001
    data.dof.use_dof = aperture > 0
    data.dof.focus_distance = world_lights.FOCUS_DISTANCE
    data.dof.aperture_fstop = data.lens * 1e-3 / (2 * max(aperture, 1e-6))
    camera = bpy.data.objects.new("eye", data)
    camera.location = EYE
    # The middle of the picture looks to +X. That is where three's equirectUv() has u = 0.5, and u = 0.25 is the window.
    camera.rotation_euler = (math.radians(90), 0, math.radians(-90))
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    return camera


def render_to(scene, path):
    start = time.time()
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    print(f"rendered {path.name} in {time.time() - start:.0f} s", flush=True)


def render_layers(args):
    _, clock = build_scene()
    scene = set_up_cycles(args.samples)
    lens = set_up_camera(scene).data.dof
    wide_open = lens.aperture_fstop
    others = [o for o in bpy.data.objects if o not in clock and o.type == "MESH"]
    seen = {o: o.visible_camera for o in others}
    table = bpy.data.objects["table"]
    scene.render.use_border = scene.render.use_crop_to_border = True
    border = scene.render
    # One part after the other: the whole room, then the band of the table with twice as many pixels.
    for part in args.parts.split(","):
        double = part == "table"
        width = args.width * (2 if double else 1)
        scene.render.resolution_x, scene.render.resolution_y = width, width // 2
        border.border_min_x, border.border_max_x, top, bottom = TABLE_WINDOW if double else (0, 1, 0, 1)
        border.border_min_y, border.border_max_y = 1 - bottom, 1 - top
        for layer in args.layers.split(","):
            show_only(layer)
            # First the room without the clock, which still casts its shadow ...
            if not args.clock_only:
                for o in clock:
                    o.visible_camera = False
                scene.render.film_transparent = False
                lens.aperture_fstop = wide_open
                render_to(scene, args.work / f"{part}-{layer}.exr")
            # ... then only the clock, less blurred, on a transparent ground.
            for o in clock:
                o.visible_camera = True
            for o in others:
                o.visible_camera = o is table
            table.is_holdout = True
            scene.render.film_transparent = True
            lens.aperture_fstop = wide_open / CLOCK_APERTURE
            render_to(scene, args.work / f"{part}-{layer}-clock.exr")
            table.is_holdout = False
            for o in others:
                o.visible_camera = seen[o]


def view(args):
    """A quick ordinary photograph with all light groups at once."""
    from mathutils import Euler
    from world_kit import LAMPS

    build_scene()
    scene = set_up_cycles(args.samples)
    azimuth, elevation, fov = (float(x) for x in args.look.split(","))
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.width * 9 // 16
    camera = set_up_camera(scene, 0 if args.sharp else world_lights.APERTURE_RADIUS)
    camera.data.type = "PERSP"
    camera.data.lens = 18 / math.tan(math.radians(fov / 2))
    camera.data.dof.aperture_fstop = camera.data.lens * 1e-3 / (2 * world_lights.APERTURE_RADIUS)
    camera.rotation_euler = Euler((math.radians(90 + elevation), 0, math.radians(-azimuth)))
    for group, light in LAMPS:
        if group == "globe":
            light.data.energy *= 0.12
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = args.exposure
    scene.render.image_settings.file_format = "PNG"
    render_to(scene, args.work / f"{args.name}.png")


# --- packing ----------------------------------------------------------------------------------------


def load_exr(path):
    image = bpy.data.images.load(str(path))
    pixels = np.empty(image.size[0] * image.size[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(image.size[1], image.size[0], 4)[::-1]


def compose(work, part, layer):
    """The room with the sharper clock laid over it."""
    room = load_exr(work / f"{part}-{layer}.exr")[..., :3]
    # The denoiser leaves the alpha channel alone, so its noisy edges are softened here, far below the lens blur.
    clock = gaussian_filter(load_exr(work / f"{part}-{layer}-clock.exr"), (0.9, 0.9, 0))
    return np.maximum(room * (1 - clock[..., 3:]) + clock[..., :3], 0)


def resize(light, width):
    from PIL import Image

    height = round(light.shape[0] * width / light.shape[1])
    channels = [Image.fromarray(light[..., c]).resize((width, height), Image.LANCZOS) for c in range(3)]
    return np.maximum(np.stack([np.asarray(c) for c in channels], -1), 0)


def save_encoded(light, scale, path, quality, rng):
    """A fourth root keeps far more steps for the dark parts than sRGB; the page takes it back with two squares."""
    from PIL import Image

    code = np.clip(light / scale, 0, 1) ** 0.25 * 255 + rng.random(light.shape) - 0.5  # dithered
    picture = Image.fromarray(np.clip(np.round(code), 0, 255).astype(np.uint8))
    picture.save(path, quality=quality, method=6, use_sharp_yuv=True)
    print(path.name, picture.size, path.stat().st_size // 1024, "KB")


def pack(args):
    from PIL import Image

    ASSETS.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(7)
    layers = {}
    for layer in LIGHT_GROUPS:
        room, table = compose(args.work, "room", layer), compose(args.work, "table", layer)
        if layer == "globe":
            room = resize(room, room.shape[1] // 2)
        # A few glowing coals may clip: they lie under the flames that the page draws.
        scale = min(1.02 * max(float(np.quantile(p.max(-1), 0.99995)) for p in (room, table)), 9.0)
        layers[layer] = {"room": f"world-{layer}.webp", "table": f"world-table-{layer}.webp", "scale": round(scale * GAIN[layer], 5)}
        for part, light in (("room", room), ("table", table)):
            save_encoded(light, scale, ASSETS / layers[layer][part], args.quality, rng)
        print(layer, "scale", round(scale, 4), "mean", room.mean((0, 1)).round(4))
    Image.open(args.work / "bokeh.png").save(ASSETS / "world-bokeh.webp", lossless=True, method=6)
    lights = json.loads((args.work / "lights.json").read_text())
    result = {"encoding": "radiance = scale * texel^4", "layers": layers, "tableWindow": [round(x, 6) for x in TABLE_WINDOW], **lights}
    (ASSETS / "world.json").write_text(json.dumps(result, separators=(",", ":")))
    print("all", sum(f.stat().st_size for f in ASSETS.glob("world*")) // 1024, "KB")


def export_lights(args):
    from PIL import Image

    lights, _ = build_scene()
    bpy.context.view_layer.update()
    start = time.time()
    rows, atlas = world_lights.export_discs(lights)
    print(len(rows), "discs in", round(time.time() - start), "s", {k: sum(r[0] == k for r in rows) for k in {r[0] for r in rows}})
    Image.fromarray(atlas).save(args.work / "bokeh.png")
    fire = world_room.FIRE_CENTRE
    data = {
        "discs": rows,
        "maskSize": world_lights.MASK_SIZE,
        "atlas": [atlas.shape[1], atlas.shape[0]],
        "clock": {**world_clock.clock_metadata(world_lights.from_eye), "blur": round(world_lights.blur_radius(world_clock.DISTANCE) * CLOCK_APERTURE, 5)},
        # The middle of the bed of embers in metres from the eye. The flames stand in a plane that faces -X.
        "fire": {"base": world_lights.from_eye(fire), "blur": round(world_lights.blur_radius((fire - EYE).length), 5)},
    }
    (args.work / "lights.json").write_text(json.dumps(data))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("stage", choices=("render", "lights", "pack", "view"))
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--layers", default=",".join(LIGHT_GROUPS))
    parser.add_argument("--parts", default="room,table")
    parser.add_argument("--clock-only", action="store_true", help="render only the clock again, onto the existing room")
    parser.add_argument("--width", type=int, default=4096)
    parser.add_argument("--samples", type=int, default=512)
    parser.add_argument("--quality", type=int, default=97)
    parser.add_argument("--look", default="0,0,90")
    parser.add_argument("--sharp", action="store_true")
    parser.add_argument("--exposure", type=float, default=0.7)
    parser.add_argument("--name", default="view")
    arguments = parser.parse_args()
    arguments.work.mkdir(parents=True, exist_ok=True)
    {"render": render_layers, "lights": export_lights, "pack": pack, "view": view}[arguments.stage](arguments)
