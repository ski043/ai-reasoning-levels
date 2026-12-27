"""
Builds Room 74 and bakes its lighting. Run with Blender (or the `bpy` module):

    blender -b -P blender/build.py -- [--preview DIR] [--bake] [--size 4096] [--samples 400]
    python blender/build.py [same options]        # with `pip install bpy`

Outputs public/room/room.glb and the two lightmap atlases next to it.
"""
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import warnings
import zlib

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit  # noqa: E402
import scene  # noqa: E402
from kit import to_b  # noqa: E402

OUT = os.path.join(HERE, "..", "public", "room")
# brightest irradiance stored in each lightmap channel (must match lightmaps.ts)
RANGE_LAMP, RANGE_SKY, RANGE_FIRE = 6.0, 3.0, 4.0


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    opts = {"preview": None, "bake": False, "size": 4096, "samples": 400, "export": True, "cpu": False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--preview":
            opts["preview"] = argv[i + 1]
            i += 1
        elif a == "--bake":
            opts["bake"] = True
        elif a == "--size":
            opts["size"] = int(argv[i + 1])
            i += 1
        elif a == "--cpu":
            opts["cpu"] = True
        elif a == "--samples":
            opts["samples"] = int(argv[i + 1])
            i += 1
        i += 1
    return opts


def setup_cycles(use_gpu=True):
    # shorter GPU jobs survive better when something else is using the GPU
    os.environ.setdefault("CYCLES_CONCURRENT_STATES_FACTOR", "0.25")
    import addon_utils

    addon_utils.enable("cycles", default_set=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI") if use_gpu else ():
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            sc.cycles.device = "GPU"
            break
    sc.cycles.max_bounces = 6
    sc.cycles.diffuse_bounces = 4
    # keep "fireflies" (stray very bright samples) out of the lightmaps
    sc.cycles.sample_clamp_indirect = 1.2
    sc.cycles.blur_glossy = 2.0
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False


# ---------------------------------------------------------------- lights
GROUPS = {"lamps": [], "fire": [], "sky": []}
EMITTERS = []  # (material, socket strength, group)


def add_light(group, kind, pos, power, colour, *, radius=0.05, size=None, aim=None):
    data = bpy.data.lights.new(f"{group}_{kind}", kind)
    data.energy = power
    data.color = colour
    if kind == "POINT":
        data.shadow_soft_size = radius
    if kind == "AREA":
        data.shape = "RECTANGLE"
        data.size, data.size_y = size
    if kind == "SUN":
        data.angle = math.radians(3)
    obj = bpy.data.objects.new(data.name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = to_b(pos)
    if aim:
        d = Vector(to_b(aim)).normalized()
        obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    GROUPS[group].append(obj)
    return obj


def lights():
    warm = (1.0, 0.74, 0.45)
    moon = add_light("lamps", "POINT", (0, 2.98, -0.3), 85, (1.0, 0.85, 0.62), radius=0.3)
    moon.data.name = "moon"
    for z in (-1.94, 0.94):
        add_light("lamps", "POINT", (3.92, 1.04, z), 24, warm, radius=0.05)
    add_light("lamps", "POINT", (-3.55, 1.62, 1.62), 38, warm, radius=0.08)
    for x in (-1.3, 1.3):
        add_light("lamps", "POINT", (x, 2.27, scene.ZW + 0.17), 7, warm, radius=0.03)
    add_light("lamps", "AREA", (1.83, 1.07, 3.23), 5, (1.0, 0.82, 0.55), size=(0.3, 0.08), aim=(0, -1, -0.15))

    add_light("fire", "AREA", (-3.98, 0.36, -0.35), 34, (1.0, 1.0, 1.0), size=(0.85, 0.34), aim=(1, 0.05, 0))
    for y, z in ((1.253 + 0.49, -1.11), (1.253 + 0.39, -0.97), (1.253 + 0.45, 0.39)):
        add_light("fire", "POINT", (-3.72, y, z), 1.6, (1, 1, 1), radius=0.02)
    for x, y, z, p in ((-1.25, 0.17, -4.08, 5), (1.3, 0.14, -4.1, 3.5), (-4.35, 1.27, -5.05, 4)):
        add_light("fire", "POINT", (x, y, z), p, (1, 1, 1), radius=0.02)

    add_light("sky", "SUN", (-4, 6, -10), 1.5, (1, 1, 1), aim=(0.30, -0.52, 0.80))
    for cx, w, h, y in ((-2.5, 1.7, 2.6, 1.9), (0, 1.9, 3.0, 1.7), (2.5, 1.7, 2.6, 1.9)):
        add_light("sky", "AREA", (cx, y, scene.ZW - 0.42), 16, (1, 1, 1), size=(w, h), aim=(0, -0.12, 1))

    for name, strength, group in (("glow_shade", 1.3, "lamps"), ("glow_moon", 0.9, "lamps"),
                                  # bulbs, flames and fairy lights are tiny: as emitters they only add
                                  # noise, and lamps placed beside them already give their light
                                  ("glow_bulb", 0.0, "lamps"),
                                  ("glow_flame", 0.0, "fire"), ("glow_fairy", 0.0, "fire")):
        mat = kit.material(name)
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        colour = {"glow_shade": (1.0, 0.62, 0.3), "glow_moon": (1.0, 0.86, 0.62), "glow_bulb": (1.0, 0.7, 0.4)}.get(name, (1, 1, 1))
        bsdf.inputs["Emission Color"].default_value = (*colour, 1)
        EMITTERS.append((bsdf.inputs["Emission Strength"], strength, group))

    world = bpy.data.worlds.new("night")
    bpy.context.scene.world = world
    world.use_nodes = True
    return world


def use_groups(world, active, world_colour=(1, 1, 1), world_strength=0.0):
    for group, objs in GROUPS.items():
        for o in objs:
            o.hide_render = group not in active
    for socket, strength, group in EMITTERS:
        socket.default_value = strength if group in active else 0.0
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*world_colour, 1)
    bg.inputs["Strength"].default_value = world_strength


def ray_flags():
    for obj in bpy.context.scene.collection.objects:
        if obj.type != "MESH":
            continue
        mats = [m.name for m in obj.data.materials]
        if any(m.startswith(("glow_moon", "glow_bulb", "glow_flame", "glow_fairy", "glass")) for m in mats):
            obj.visible_shadow = False


# ---------------------------------------------------------------- previews
def preview(world, folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    glass = [o for o in sc.collection.objects if o.type == "MESH" and o.data.materials[0].name == "glass"]
    for o in glass:
        o.hide_render = True
    cam_data = bpy.data.cameras.new("cam")
    cam_data.sensor_width = 36
    cam_data.lens = 18
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = 1280, 800
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    use_groups(world, ("lamps", "fire", "sky"), (0.05, 0.08, 0.16), 1.0)
    views = {
        "entry": ((0.5, 1.65, 3.1), (-0.3, 1.45, -3.6)),
        "fire": ((1.4, 1.6, 1.4), (-4.2, 1.2, -0.6)),
        "bed": ((-2.2, 1.7, -2.4), (3.6, 0.8, 0.0)),
        "back": ((-1.6, 1.8, -2.4), (1.2, 1.3, 3.6)),
        "balcony": ((0.8, 1.65, -3.75), (-1.5, 0.8, -6.0)),
        "outside": ((-3.6, 1.9, -5.4), (1.5, 1.3, -3.4)),
    }
    for name, (pos, target) in views.items():
        cam.location = to_b(pos)
        d = Vector(to_b(target)) - cam.location
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(folder, name + ".png")
        bpy.ops.render.render(write_still=True)
    for o in glass:
        o.hide_render = False


# ---------------------------------------------------------------- UVs & bake
def meshes():
    return [o for o in bpy.context.scene.collection.objects if o.type == "MESH"]


def lightmapped():
    return [o for o in meshes() if not o.data.materials[0].name.startswith(kit.UNBAKED)]


def select(objs):
    for o in bpy.context.scene.collection.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def make_uvs():
    bpy.context.view_layer.update()
    for o in meshes():
        if o.modifiers:
            select([o])
            for m in list(o.modifiers):
                bpy.ops.object.modifier_apply(modifier=m.name)
        kit.box_uv(o)
    bpy.context.view_layer.update()

    targets = lightmapped()
    for o in targets:
        uv = o.data.uv_layers.new(name="UVLight")
        o.data.uv_layers.active = uv
    select(targets)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin_method="ADD", margin=0.0012, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in targets:
        o.data.uv_layers.active = o.data.uv_layers["UVLight"]


def write_png(path, rgb8):
    h, w, _ = rgb8.shape
    raw = b"".join(b"\x00" + rgb8[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def encode(values, value_range, seed):
    """Gamma-encode to 8 bit with a little dither against banding."""
    v = np.clip(values / value_range, 0, 1) ** (1 / 2.2) * 255
    v += np.random.default_rng(seed).random(v.shape) - 0.5
    return np.clip(np.round(v), 0, 255).astype(np.uint8)


def despeckle(img, coverage):
    """Pull texels that are far brighter than their neighbourhood back down to it."""
    lum = img @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    covered = np.where(coverage > 0, lum, np.nan).astype(np.float32)
    ring = [(dy, dx) for dy in (-2, 0, 2) for dx in (-2, 0, 2)] + [(0, 1), (1, 0), (0, -1), (-1, 0)]
    stack = np.stack([np.roll(covered, o, axis=(0, 1)) for o in ring])
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        median = np.nan_to_num(np.nanmedian(stack, axis=0))
    limit = median * 1.45 + 0.012
    scale = np.where(lum > limit, limit / np.maximum(lum, 1e-6), 1.0).astype(np.float32)
    return img * scale[..., None]


def denoise(img, coverage, passes=2):
    """
    Edge-aware blur inside UV islands: average each texel with neighbours of
    similar brightness. `coverage` marks texels that belong to an island.
    """
    out = img
    for step in [1, 2, 3][:passes + 1]:
        lum = out.mean(axis=2)
        acc = out.copy()
        weight = np.ones(lum.shape, np.float32)
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            shifted = np.roll(out, (dy * step, dx * step), axis=(0, 1))
            slum = np.roll(lum, (dy * step, dx * step), axis=(0, 1))
            cov = np.roll(coverage, (dy * step, dx * step), axis=(0, 1))
            diff = np.abs(slum - lum) / (0.12 * (lum + slum) + 0.012)
            w = (np.exp(-diff * diff) * cov).astype(np.float32)
            acc += shifted * w[..., None]
            weight += w
        out = acc / weight[..., None]
    return out


CHUNK = 48  # samples per bake call


def bake_pass(img, targets, samples):
    """
    Bake in small chunks and average them. A GPU that is busy elsewhere may drop
    a job (the result is black or full of holes): such a chunk is tried again.
    """
    sc = bpy.context.scene
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.samples = CHUNK
    select(targets)
    t = time.time()
    wanted = max(1, round(samples / CHUNK))
    chunks = []  # (lit texels, pixels)
    pixels = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    for attempt in range(wanted * 6):
        sc.cycles.seed = attempt * 7919
        try:
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=6, margin_type="EXTEND",
                                use_clear=True)
        except RuntimeError as error:
            print("  chunk failed:", error)
        img.pixels.foreach_get(pixels)
        rgb = pixels.reshape(img.size[1], img.size[0], 4)[::-1, :, :3].copy()
        lit = int((rgb.sum(axis=2) > 0).sum())
        best = max([n for n, _ in chunks] + [lit])
        chunks = [c for c in chunks if c[0] > best * 0.995]
        if lit > best * 0.995 and lit > img.size[0] * img.size[1] * 0.05:
            chunks.append((lit, rgb))
        else:
            print(f"  dropped a broken chunk ({lit} texels lit)")
            time.sleep(8)
        if len(chunks) >= wanted:
            break
    if not chunks:
        raise SystemExit("every bake attempt failed: close other 3D programs, or add --cpu")
    print(f"  baked {len(chunks)} of {wanted} chunks in {time.time() - t:.0f}s")
    return sum(c[1] for c in chunks) / len(chunks)


def bake_proxy(originals):
    """
    One merged copy of everything that receives light. Baking thousands of
    separate objects re-syncs the scene for each one and takes hours.
    """
    copies = []
    for o in originals:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        copies.append(c)
    select(copies)
    bpy.ops.object.join()
    proxy = bpy.context.view_layer.objects.active
    proxy.data.uv_layers.active = proxy.data.uv_layers["UVLight"]
    for o in originals:
        o.hide_render = True
    return proxy


def bake(world, size, samples):
    originals = lightmapped()
    for o in meshes():
        if o.data.materials[0].name == "glass":
            o.hide_render = True
    targets = [bake_proxy(originals)]
    img = bpy.data.images.new("lightmap", size, size, alpha=True, float_buffer=True)
    for mat in bpy.data.materials:
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        mat.node_tree.nodes.active = node

    # coverage: bake a pure white-world pass with no margin to know which texels are used
    results = {}
    for name, world_colour, strength in (("lamps", (1, 1, 1), 0.0), ("sky", (1, 1, 1), 0.30), ("fire", (1, 1, 1), 0.0)):
        print("baking", name)
        use_groups(world, (name,), world_colour, strength)
        results[name] = bake_pass(img, targets, samples)

    coverage = (results["sky"].sum(axis=2) + results["lamps"].sum(axis=2) + results["fire"].sum(axis=2) > 0)
    coverage = coverage.astype(np.float32)
    for name in results:
        results[name] = denoise(despeckle(results[name], coverage), coverage)
        v = results[name]
        print(name, "p50 %.3f p99 %.3f p99.9 %.3f max %.1f" % (*np.percentile(v[coverage > 0], (50, 99, 99.9)), v.max()))

    lum = lambda a: a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # sky and fire are tinted at runtime, so one channel each is enough
    sf = np.stack([lum(results["sky"]) / RANGE_SKY, lum(results["fire"]) / RANGE_FIRE,
                   np.zeros(results["sky"].shape[:2], np.float32)], axis=2)
    half = (sf[0::2, 0::2] + sf[1::2, 0::2] + sf[0::2, 1::2] + sf[1::2, 1::2]) / 4
    write_png(os.path.join(OUT, "light_skyfire.png"), encode(half, 1.0, 2))
    # the colour atlas compresses well as a full-resolution JPEG
    tmp = tempfile.mkdtemp()
    src = os.path.join(tmp, "lamps.png")
    write_png(src, encode(results["lamps"], RANGE_LAMP, 1))
    subprocess.run([shutil.which("ffmpeg") or "ffmpeg", "-y", "-loglevel", "error", "-i", src, "-q:v", "2",
                    "-pix_fmt", "yuvj444p", os.path.join(OUT, "light_lamps.jpg")], check=True)
    shutil.rmtree(tmp)
    bpy.data.objects.remove(targets[0], do_unlink=True)
    for o in meshes():
        o.hide_render = False


# ---------------------------------------------------------------- export
def join_static():
    """Merge everything that never moves, one object per material (fewer draw calls)."""
    groups = {}
    for o in meshes():
        if o.get("keep"):
            continue
        groups.setdefault(o.data.materials[0].name, []).append(o)
    for name, objs in groups.items():
        for o in objs:
            o.data = o.data.copy() if o.data.users > 1 else o.data
        select(objs)
        if len(objs) > 1:
            bpy.ops.object.join()
        bpy.context.view_layer.objects.active.name = "static_" + name


def export():
    for o in bpy.context.scene.collection.objects:
        if o.type == "MESH" and "UVLight" in o.data.uv_layers:
            o.data.uv_layers.active = o.data.uv_layers["UVMap"]
    select(meshes())
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, "room.glb"), export_format="GLB", use_selection=True, export_yup=True,
        export_apply=True, export_texcoords=True, export_normals=True, export_materials="EXPORT",
        export_extras=False, export_cameras=False, export_lights=False,
        export_draco_mesh_compression_enable=False,
    )


def main():
    opts = args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    setup_cycles(use_gpu=not opts["cpu"])
    t = time.time()
    scene.build()
    world = lights()
    bpy.context.view_layer.update()
    ray_flags()
    tris = sum(len(p.vertices) - 2 for o in meshes() for p in o.data.polygons)
    print(f"modelled {len(meshes())} objects, {tris} triangles in {time.time() - t:.1f}s")
    if opts["preview"]:
        preview(world, opts["preview"])
    if opts["bake"]:
        make_uvs()
        print("unwrapped")
        ray_flags()
        bake(world, opts["size"], opts["samples"])
        join_static()
        export()
        print("done in %.0fs" % (time.time() - t))


main()
