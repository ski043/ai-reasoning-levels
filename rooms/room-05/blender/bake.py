"""Stage 1 (`prep`): join, unwrap and export the room.  Stage 2 (`<atlas> <light>`): bake one light group.
Stage 3 (`pack`): encode the baked light into the two images per atlas used by the app."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
SIZE = {"shell": 4096, "furn": 2048}
Q = float(os.environ.get("Q", 1))
BAKED = os.path.join(WORK, "baked.blend")


def prep():
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, "room.blend"))
    for g in ("shell", "furn"):
        obs = [o for o in bpy.data.objects if o.type == "MESH" and o["group"] in ((g,) if g == "shell" else ("furn", "poolglow"))]
        for o in obs:
            while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
            o.data.uv_layers.new(name="light")
        auto = []
        for o in obs:                       # ribs unroll into one clean sheet
            if o.name.split(".")[0] in ("w1", "w2", "e1", "e2", "n1", "n2", "s1", "s2"):
                me = o.data; nu = len(me.vertices) // 5
                xs = [0.0]
                for i in range(1, nu): xs.append(xs[-1] + (me.vertices[i].co - me.vertices[i - 1].co).length)
                for l in me.loops:
                    v = l.vertex_index
                    me.uv_layers[0].data[l.index].uv = (xs[v % nu] / 20, me.vertices[v].co.z / 20)
            else: auto.append(o)
        select(*auto)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0005, area_weight=0.6, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        select(*obs)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.average_islands_scale()
        bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", margin_method="FRACTION", margin=2.5 / SIZE[g], shape_method="CONCAVE" if g == "shell" else "AABB")
        bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active
        j.name = j.data.name = g
        area = sum(p.area for p in j.data.polygons)
        uv = np.empty(len(j.data.loops) * 2); j.data.uv_layers[0].data.foreach_get("uv", uv)
        print(g, "area", round(area, 1), "uv", uv.min(), uv.max(), "tris", sum(len(p.vertices) - 2 for p in j.data.polygons))
    glow = [o for o in bpy.data.objects if o["group"] == "glow" and not o.name.startswith("strip")]
    bpy.ops.wm.save_as_mainfile(filepath=BAKED)
    select(*glow); bpy.ops.object.join(); bpy.context.view_layer.objects.active.name = "glow"
    select(bpy.data.objects["shell"], bpy.data.objects["furn"], bpy.data.objects["glow"])
    bpy.ops.export_scene.gltf(filepath=os.path.join(WORK, "room_raw.glb"), use_selection=True, export_format="GLB", export_apply=False,
                              export_texcoords=True, export_normals=True, export_materials="EXPORT", export_animations=False)


def bake(atlas, kind):
    from lights import use
    bpy.ops.wm.open_mainfile(filepath=BAKED)
    size = int(SIZE[atlas] * Q)
    s = gpu(max(16, int({"lamp": 80, "ocean": 128, "moon": 80, "pool": 128}[kind] * (Q if Q < 1 else 1) * (1 if atlas == "shell" else 1.6))))
    use(kind)
    o = bpy.data.objects[atlas]
    img = bpy.data.images.new("bake", size, size, alpha=False, float_buffer=True)
    for m in o.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img; m.node_tree.nodes.active = n
    select(o)
    s.render.bake.margin, s.render.bake.margin_type = int(12 * Q) or 2, "EXTEND"
    s.render.bake.use_pass_direct = s.render.bake.use_pass_indirect = True
    s.render.bake.use_pass_color = False
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True)
    # denoise with Open Image Denoise through the compositor
    ng = bpy.data.node_groups.new("dn", "CompositorNodeTree")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    a, d, out = ng.nodes.new("CompositorNodeImage"), ng.nodes.new("CompositorNodeDenoise"), ng.nodes.new("NodeGroupOutput")
    a.image = img
    ng.links.new(a.outputs[0], d.inputs[0]); ng.links.new(d.outputs[0], out.inputs[0])
    s.compositing_node_group = ng
    for x in bpy.data.objects: x.hide_render = True
    s.camera = bpy.data.objects.new("c", bpy.data.cameras.new("c")); s.collection.objects.link(s.camera)
    s.render.resolution_x = s.render.resolution_y = size; s.render.resolution_percentage = 100
    s.cycles.samples = 1
    s.render.image_settings.file_format = "OPEN_EXR"; s.render.image_settings.color_depth = "16"; s.render.image_settings.exr_codec = "DWAA"; s.render.image_settings.quality = 97
    s.view_settings.view_transform = "Raw"
    s.render.filepath = os.path.join(WORK, f"light_{atlas}_{kind}.exr")
    bpy.ops.render.render(write_still=True)


def pack():
    from PIL import Image
    info = {}
    for atlas in SIZE:
        px = {}
        for k in ("lamp", "ocean", "moon", "pool"):
            im = bpy.data.images.load(os.path.join(WORK, f"light_{atlas}_{k}.exr"))
            im.colorspace_settings.name = "Non-Color"
            a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a)
            px[k] = np.maximum(a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3], 0)
        rng = np.random.default_rng(1)
        def enc(v):
            s = float(np.percentile(v[v > 0], 99.7))
            return np.clip(np.sqrt(np.clip(v / s, 0, 1)) * 255 + rng.random(v.shape) * 0.8 - 0.4 + 0.5, 0, 255).astype(np.uint8), s
        a, sa = enc(px["lamp"])
        Image.fromarray(a).save(os.path.join(OUT, f"{atlas}_lamp.jpg"), quality=94, subsampling=0)
        ch = [enc(px[k] @ np.array([0.2126, 0.7152, 0.0722], np.float32)) for k in ("ocean", "moon", "pool")]
        Image.fromarray(np.dstack([c[0] for c in ch])).save(os.path.join(OUT, f"{atlas}_sky.jpg"), quality=94, subsampling=0)
        info[atlas] = {"lamp": sa, "sky": [c[1] for c in ch]}
    json.dump(info, open(os.path.join(OUT, "light.json"), "w"))
    print(info)


a = sys.argv[1:]
prep() if a[0] == "prep" else pack() if a[0] == "pack" else bake(*a)
