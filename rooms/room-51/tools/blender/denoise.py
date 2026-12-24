"""Denoises the baked lightmaps with OpenImageDenoise and encodes them as 8-bit pictures.
tools/bl tools/blender/denoise.py -- [name ...]
Writes .dev/bake/<name>.png (sRGB-encoded value / scale) and public/assets/lightmaps.json with the scales."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
import kit

BAKED = os.path.join(kit.ROOT, ".dev", "bake")
META = os.path.join(kit.ROOT, "public", "assets", "lightmaps.json")
names = sys.argv[sys.argv.index("--") + 1 :] or sorted(f[:-4] for f in os.listdir(BAKED) if f.endswith(".exr") and not f.startswith("dn_") and not f.endswith("_normal.exr"))
meta = json.load(open(META)) if os.path.exists(META) else {}
sc = bpy.context.scene
sc.render.engine = "CYCLES"
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam
sc.cycles.samples = 1
sc.view_settings.view_transform = "Raw"
for name in names:
    img = bpy.data.images.load(os.path.join(BAKED, name + ".exr"), check_existing=False)
    img.colorspace_settings.name = "Linear Rec.709"
    w, h = img.size
    tree = bpy.data.node_groups.new("denoise", "CompositorNodeTree")
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    src, dn, out = tree.nodes.new("CompositorNodeImage"), tree.nodes.new("CompositorNodeDenoise"), tree.nodes.new("NodeGroupOutput")
    src.image = img
    guide = os.path.join(BAKED, name.rsplit("_", 1)[0] + "_normal.exr")
    if os.path.exists(guide):
        g = bpy.data.images.load(guide, check_existing=False)
        g.colorspace_settings.name = "Non-Color"
        if tuple(g.size) == (w, h):
            coded = tree.nodes.new("CompositorNodeImage"); coded.image = g
            plain = tree.nodes.new("ShaderNodeVectorMath"); plain.operation = "MULTIPLY_ADD"; plain.inputs[1].default_value = (2, 2, 2); plain.inputs[2].default_value = (-1, -1, -1)
            tree.links.new(coded.outputs[0], dn.inputs["Albedo"])
            tree.links.new(coded.outputs[0], plain.inputs[0]); tree.links.new(plain.outputs[0], dn.inputs["Normal"])
    tree.links.new(src.outputs[0], dn.inputs[0]); tree.links.new(dn.outputs[0], out.inputs[0])
    sc.compositing_node_group = tree
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_depth = "32"
    path = os.path.join(BAKED, "dn_" + name + ".exr")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    r = bpy.data.images.load(path, check_existing=False)
    r.colorspace_settings.name = "Non-Color"
    px = np.empty(w * h * 4, np.float32); r.pixels.foreach_get(px)
    px = np.clip(px.reshape(h, w, 4)[..., :3], 0, None)
    scale = float(np.clip(np.percentile(px, 99.8), 0.05, 12))
    v = np.clip(px / scale, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    rng = np.random.default_rng(1)
    v = np.floor(v * 255 + rng.random(v.shape)).clip(0, 255) / 255  # dither against banding
    png = bpy.data.images.new("png", w, h, alpha=False)
    png.colorspace_settings.name = "Non-Color"
    png.pixels.foreach_set(np.concatenate([v, np.ones((h, w, 1))], -1).astype(np.float32).ravel())
    png.filepath_raw = os.path.join(BAKED, name + ".png"); png.file_format = "PNG"; png.save()
    meta[name] = round(scale, 4)
    print("denoised", name, "scale", round(scale, 3), "mean", px.mean((0, 1)).round(3))
json.dump(meta, open(META, "w"), indent=1)
