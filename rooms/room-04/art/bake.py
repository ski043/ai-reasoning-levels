"""Path-traces the light of the lamp room into one texture and writes the room for the browser.
Usage: python art/bake.py <work dir> <atlas size> <samples> [preview]
Red = the great lamp, green = the small lamps and candles, blue = the glow of the sea. Three.js
mixes the three live, so every light in the room is path-traced yet can still be switched."""
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector
WORK, SIZE, SPP = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); PREVIEW = len(sys.argv) > 4
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "room")
bpy.ops.wm.open_mainfile(filepath=WORK + "/room.blend")
sc = bpy.context.scene; sc.render.engine = "CYCLES"
p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "METAL"; p.get_devices()
for d in p.devices: d.use = d.type == "METAL"
cy = sc.cycles; cy.device = "GPU"; cy.samples = SPP; cy.max_bounces = 6; cy.diffuse_bounces = 5; cy.sample_clamp_indirect = 6; cy.use_adaptive_sampling = False; cy.tile_size = 8192  # one tile, so nothing is spilled to disk
UNLIT = {"glow", "glowred", "flame", "lens", "glass", "jellyglow", "glassy", "cup"}
MOVING = {"lens", "lensframe", "water"}
ALBEDO = dict(floor=.62, wood=.62, brass=.75, copper=.8, metal=.8, rug=.12, dome=.06, page_l=.7, page_r=.7, slate=.05, dial=.5, plate=.5, gauge=.6, porthole=.02)
for m in bpy.data.materials:
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new("ShaderNodeOutputMaterial"); b = nt.nodes.new("ShaderNodeBsdfDiffuse"); a = nt.nodes.new("ShaderNodeAttribute"); a.attribute_name = "Col"
    x = nt.nodes.new("ShaderNodeVectorMath"); x.operation = "SCALE"; x.inputs[3].default_value = ALBEDO.get(m.name, .9)
    nt.links.new(a.outputs[0], x.inputs[0]); nt.links.new(x.outputs[0], b.inputs[0]); nt.links.new(b.outputs[0], o.inputs[0])

lit, hidden = [], []
for o in list(sc.objects):
    n, mat = o.name.split("__")
    (hidden if n in MOVING or n.startswith("glass") or mat in UNLIT else lit).append(o)
for o in hidden: o.hide_render = True

# ---- one shared, non-overlapping light atlas
bpy.ops.object.select_all(action="DESELECT")
for o in lit:
    o.select_set(True); o.data.uv_layers.new(name="LM"); o.data.uv_layers.active = o.data.uv_layers["LM"]
bpy.context.view_layer.objects.active = lit[0]
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=1.6 / 4096, shape_method="AABB")
bpy.ops.object.mode_set(mode="OBJECT"); print("unwrapped", flush=True)

# ---- lights
def emitter(name, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new("ShaderNodeEmission"); e.inputs[1].default_value = strength; o = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(e.outputs[0], o.inputs[0]); return m
bpy.ops.mesh.primitive_cylinder_add(radius=.80, depth=1.9, location=(0, 0, 3.6), vertices=48); lamp = bpy.context.object; lamp.data.materials.append(emitter("L", 5.2)); lamp.visible_shadow = True
small = []
for loc, w in (((-1.50, 2.03, 1.49), 4.5), ((2.10, -3.09, .78), 16), ((-3.40, -.92, .885), 5), ((3.3, -1.0, 1.02), 1.2)):
    l = bpy.data.lights.new("s", "POINT"); l.energy = w * 4; l.shadow_soft_size = .03; o = bpy.data.objects.new("s", l); o.location = loc; sc.collection.objects.link(o); small.append(o)
# sconces on the bookcases
for a in (60, 120):
    t = math.radians(a); l = bpy.data.lights.new("s", "POINT"); l.energy = 62; l.shadow_soft_size = .04; o = bpy.data.objects.new("s", l); o.location = (4.32 * math.cos(t), 4.32 * math.sin(t), 2.57); sc.collection.objects.link(o); small.append(o)
w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (1, 1, 1, 1)

def only(k):
    lamp.hide_render = k != 0
    for o in small: o.hide_render = k != 1
    bg.inputs[1].default_value = 1.0 if k == 2 else 0

if PREVIEW:
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 18
    sc.render.resolution_x, sc.render.resolution_y = 1100, 640; sc.view_settings.view_transform = "AgX"; cy.use_denoising = True
    lamp.hide_render = False; lamp.active_material.node_tree.nodes["Emission"].inputs[1].default_value = 3
    for i, (pos, tgt) in enumerate([((0, 4.15, 1.62), (0, -1, 1.7)), ((.4, -2.2, 1.7), (0, 5, 1.3)), ((-.6, 2.4, 1.6), (3.6, -1, 1.1)), ((.8, 2.2, 1.6), (-3.6, -.6, .7)), ((0, 3.6, 1.7), (-1.72, 2.3, 1.0)), ((2.6, -1.2, 1.6), (.3, -4.2, .9))]):
        cam.location = pos; cam.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat("-Z", "Y").to_euler(); sc.render.filepath = f"{WORK}/pv{i}.png"; bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- bake each light group
bpy.ops.object.select_all(action="DESELECT")
cp = []
for o in lit: c = o.copy(); c.data = o.data.copy(); sc.collection.objects.link(c); c.select_set(True); cp.append(c); o.hide_render = True
bpy.context.view_layer.objects.active = cp[0]; bpy.ops.object.join(); J = bpy.context.object; J.data.uv_layers.active = J.data.uv_layers["LM"]
img = bpy.data.images.new("LM", SIZE, SIZE, float_buffer=True, is_data=True)
for s in J.material_slots:
    nt = s.material.node_tree; t = nt.nodes.new("ShaderNodeTexImage"); t.image = img; nt.nodes.active = t
sc.render.bake.margin = 6; sc.render.bake.margin_type = "EXTEND"
ch = []
for k in range(3):
    part = f"{WORK}/lm{k}_{SIZE}.npy"               # finished passes are kept, so an interrupted bake can go on
    if os.path.exists(part): ch.append(np.load(part)); continue
    only(k); bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, target="IMAGE_TEXTURES")
    a = np.empty(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(a); ch.append(a.reshape(SIZE, SIZE, 4)[..., :3].mean(2)); np.save(part, ch[-1].astype(np.float16)); print("baked", k, float(np.percentile(ch[-1], 99)), flush=True)

# ---- denoise with Open Image Denoise through the compositor
s2 = bpy.data.scenes.new("dn"); s2.camera = bpy.data.objects.new("c2", bpy.data.cameras.new("c2")); s2.collection.objects.link(s2.camera)
s2.render.engine = "CYCLES"; s2.cycles.samples = 1; s2.render.resolution_x = s2.render.resolution_y = SIZE; s2.render.resolution_percentage = 100
s2.view_settings.view_transform = "Raw"; s2.render.image_settings.file_format = "OPEN_EXR"; s2.render.image_settings.color_depth = "16"
ng = bpy.data.node_groups.new("dn", "CompositorNodeTree"); ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor"); s2.compositing_node_group = ng
im = ng.nodes.new("CompositorNodeImage"); dn = ng.nodes.new("CompositorNodeDenoise"); go = ng.nodes.new("NodeGroupOutput"); ng.links.new(im.outputs[0], dn.inputs[0]); ng.links.new(dn.outputs[0], go.inputs[0])
src = bpy.data.images.new("src", SIZE, SIZE, float_buffer=True, is_data=True); im.image = src; out = []
for k in range(3):
    a = np.ones((SIZE, SIZE, 4), np.float32); a[..., :3] = ch[k][..., None]; src.pixels.foreach_set(a.ravel()); src.update(); src.pack() if k == 0 else None
    s2.render.filepath = f"{WORK}/dn{k}.exr"; bpy.ops.render.render(write_still=True, scene="dn")
    r = bpy.data.images.load(s2.render.filepath); a = np.empty(SIZE * SIZE * 4, np.float32); r.pixels.foreach_get(a); out.append(a.reshape(SIZE, SIZE, 4)[..., 0]); os.remove(s2.render.filepath); print("denoised", k, float(np.abs(out[-1] - ch[k]).mean()), flush=True)
L = np.maximum(np.stack(out, 2), 0); rng = [float(np.percentile(L[..., k][L[..., k] > 0], 99.7)) for k in range(3)]
from PIL import Image
q = np.sqrt(np.clip(L / rng, 0, 1))[::-1]; Image.fromarray((q * 255 + .5).astype(np.uint8)).save(OUT + "/light.jpg", quality=93, subsampling=0)

# ---- geometry for the browser: y up, quantised, one mesh per object and material
head, blob = [], bytearray()
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o
for o in lit + hidden:
    name, mat = o.name.split("__"); me = o.data; me.calc_loop_triangles(); nl = len(me.loops)
    vi = np.empty(nl, int); me.loops.foreach_get("vertex_index", vi); co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)[vi]
    nn = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get("vector", nn); nn = nn.reshape(-1, 3); nn[np.linalg.norm(nn, axis=1) < .1] = (0, 0, 1)
    uv = np.empty(nl * 2, np.float32); me.uv_layers["UVMap"].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    lm = np.zeros((nl, 2), np.float32)
    if "LM" in me.uv_layers: b = np.empty(nl * 2, np.float32); me.uv_layers["LM"].data.foreach_get("uv", b); lm = b.reshape(-1, 2)
    c = np.empty(len(me.vertices) * 4, np.float32); me.color_attributes["Col"].data.foreach_get("color", c); c = c.reshape(-1, 4)[vi]
    tr = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get("loops", tr)
    yup = lambda v: np.c_[v[:, 0], v[:, 2], -v[:, 1]]
    co, nn = yup(co), yup(nn); lo, hi = co.min(0), co.max(0); ex = np.maximum(hi - lo, 1e-5)
    rec = np.zeros(nl, dtype=[("p", "<u2", 4), ("n", "i1", 4), ("u", "<f4", 2), ("l", "<u2", 2), ("c", "u1", 4)])
    rec["p"][:, :3] = np.round((co - lo) / ex * 65535); rec["n"][:, :3] = np.round(nn * 127); rec["u"] = uv; rec["l"] = np.round(np.clip(lm, 0, 1) * 65535); rec["c"][:, :3] = np.round(np.sqrt(np.clip(c[:, :3], 0, 1)) * 255); rec["c"][:, 3] = 255
    u, inv = np.unique(rec, return_inverse=True); M = np.array(o.matrix_world); C = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1.]]); M = C @ M @ C.T
    head.append(dict(node=name, mat=mat, baked=o in lit, verts=len(u), tris=len(tr) // 3, lo=lo.tolist(), ex=ex.tolist(), m=[round(v, 6) for v in M.T.ravel().tolist()], p=put(u["p"]), n=put(u["n"]), u=put(u["u"]), l=put(u["l"]), c=put(u["c"]), i=put(inv.ravel()[tr].astype("<u4"))))
open(OUT + "/room.bin", "wb").write(blob); json.dump(dict(light=rng, parts=head), open(OUT + "/room.json", "w"), separators=(",", ":"))
print("done", len(blob) / 1e6, "MB", rng)
