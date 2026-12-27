"""Lightmaps and export of the suite. Used through room.py.

prepare   second UV set, packed into two atlases (A = house, B = furniture), pieces joined by material
bake      one light group into one atlas, as linear EXR in $BAKE_DIR; with a part number (after samples and size) only one portion
merge     averages such portions, for computers whose graphics driver aborts long renders
finish    denoise and encode all baked groups to public/assets/room_lm_<atlas>_<group>.webp + room.json
export    geometry to $BAKE_DIR/room.raw.glb (then compressed by tools/pack-models.mjs)
"""
import json
import math
import os
import time

import bpy  # first, it brings bmesh along
import bmesh
import numpy as np
from mathutils import Matrix, Vector

import room_materials as rm

HERE = os.path.dirname(__file__)
ASSETS = os.path.abspath(os.path.join(HERE, "../../public/assets"))
DIR = os.environ.get("BAKE_DIR", ".")
PREPARED = os.path.join(DIR, "prepared.blend")
GROUPS = ("lamps", "night", "fire")
SIZE = {"A": 2048, "B": 2048}


def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def join(objs, name):
    select(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


def lightmap_uvs(objs, size):
    """Continuous surfaces keep their own unrolled UVs, solids are unfolded; then everything is packed."""
    param = [o for o in objs if o.get("param_uv")]
    solid = [o for o in objs if not o.get("param_uv")]
    for o in objs:
        uv = o.data.uv_layers
        while len(uv) > 1:
            uv.remove(uv[-1])
        uv[0].name = "UVMap"
        src = np.empty(len(o.data.loops) * 2, np.float32)
        uv[0].data.foreach_get("uv", src)
        new = uv.new(name="Lightmap")
        if first := o.get("second_side"):
            pts = src.reshape(-1, 2)
            width = np.ptp(pts[:, 0]) * 1.05
            for p in o.data.polygons:
                if all(v >= first for v in p.vertices):
                    pts[p.loop_start : p.loop_start + p.loop_total, 0] += width
        new.data.foreach_set("uv", src)
        uv.active = new
        for q in uv:
            q.active_render = q.name == "UVMap"
    if solid:
        select(solid)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    # same texel density everywhere: scale every object's islands to its real surface area
    for o in objs:
        me = o.data
        uv = me.uv_layers["Lightmap"].data
        co = np.empty(len(me.loops) * 2, np.float32)
        uv.foreach_get("uv", co)
        co = co.reshape(-1, 2)
        area_uv = 0.0
        for p in me.polygons:
            q = co[p.loop_start : p.loop_start + p.loop_total]
            area_uv += 0.5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
        area = sum(p.area for p in me.polygons)
        k = math.sqrt(area / max(area_uv, 1e-9)) * o.get("lm_scale", 1.0)
        uv.foreach_set("uv", (co * k).ravel())
    select(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(udim_source="CLOSEST_UDIM", rotate=True, rotate_method="AXIS_ALIGNED", scale=True, margin_method="FRACTION", margin=1.6 / size, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    lo, hi, used, area = np.ones(2) * 9, -np.ones(2) * 9, 0.0, 0.0
    for o in objs:
        me = o.data
        co = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers["Lightmap"].data.foreach_get("uv", co)
        co = co.reshape(-1, 2)
        lo, hi = np.minimum(lo, co.min(0)), np.maximum(hi, co.max(0))
        for p in me.polygons:
            q = co[p.loop_start : p.loop_start + p.loop_total]
            used += 0.5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
            area += p.area
    print(f"atlas: {len(objs)} pieces, {area:.0f} m2, uv {lo.round(3)}..{hi.round(3)}, filled {used * 100:.0f}%, {math.sqrt(used / area) * size:.0f} texels per metre")


def turn_outwards(objs):
    """The web page draws front faces only, so solids and open shells (a plate, a cup) must not be inside out."""
    turned = []
    for o in objs:
        if o.data.materials[0].name.startswith(("velvet", "paper", "gold_paper")):
            continue  # sheets that are drawn from both sides
        bm = bmesh.new()
        bm.from_mesh(o.data)
        seen, wrong = set(), []
        for f in bm.faces:
            if f in seen:
                continue
            part, todo = [], [f]
            seen.add(f)
            while todo:
                q = todo.pop()
                part.append(q)
                for e in q.edges:
                    for nb in e.link_faces:
                        if nb not in seen:
                            seen.add(nb)
                            todo.append(nb)
            # volume enclosed by the faces once every hole is closed with a fan around its middle
            origin = part[0].verts[0].co.copy()
            volume, rim = 0.0, {}
            for q in part:
                v = [w.co - origin for w in q.verts]
                volume += sum(v[0].dot(v[i].cross(v[i + 1])) for i in range(1, len(v) - 1))
                for loop in q.loops:
                    if len(loop.edge.link_faces) == 1:
                        rim[loop.vert] = loop.link_loop_next.vert
            while rim:
                start, nxt = rim.popitem()
                ring = [start]
                while nxt is not None and nxt is not start:
                    ring.append(nxt)
                    nxt = rim.pop(nxt, None)
                pts = [w.co - origin for w in ring]
                middle = sum(pts, Vector()) / len(pts)
                volume += sum(middle.dot(pts[(i + 1) % len(pts)].cross(pts[i])) for i in range(len(pts)))
            area = sum(q.calc_area() for q in part)
            if volume / 6 < -2e-3 * area**1.5:
                wrong += part
        if wrong:
            bmesh.ops.reverse_faces(bm, faces=wrong)
            bm.to_mesh(o.data)
            turned.append(f"{o.name}({len(wrong)}/{len(bm.faces)})")
        bm.free()
    print("turned outwards:", ", ".join(turned))


def prepare():
    t = time.time()
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    turn_outwards(meshes)
    for a in ("A", "B"):
        lightmap_uvs([o for o in meshes if o.get("atlas") == a], SIZE[a])
        print(a, f"{time.time() - t:.0f}s")
    # join what is drawn together
    sets = {}
    for o in meshes:
        key = (o.get("node", ""), o.get("atlas", "-"), o.data.materials[0].name, int(o.get("sway", 0)))
        sets.setdefault(key, []).append(o)
    pivots, loose = {}, {}
    for (node, atlas, mat, _), objs in sets.items():
        for o in objs:
            if node and o.get("pivot"):
                pivots[node] = list(o["pivot"])
            if node and o.get("loose"):
                loose[node] = int(o["loose"])
    for (node, atlas, mat, sway), objs in list(sets.items()):
        o = join(objs, f"{node or 'house'}.{atlas}.{mat}" + (".sway" if sway else ""))
        for k in list(o.keys()):
            del o[k]
        o["node"], o["atlas"], o["mat"] = node, atlas, mat
        sets[(node, atlas, mat, sway)] = o
    for node in {k[0] for k in sets if k[0]}:
        objs = [o for k, o in sets.items() if k[0] == node]
        if node not in pivots:
            pts = np.array([v.co for o in objs for v in o.data.vertices])
            pivots[node] = list((pts.min(0) + pts.max(0)) / 2)
        p = Vector(pivots[node])
        near = [min(max(p[i], min(v.co[i] for o in objs for v in o.data.vertices)), max(v.co[i] for o in objs for v in o.data.vertices)) for i in range(3)]
        assert (Vector(near) - p).length < 0.25, f"the pivot of {node} is not in or near it"
        for o in objs:
            o.data.transform(Matrix.Translation(-p))
            o.location = p
            if node in loose:
                o["loose"] = loose[node]
    bpy.ops.wm.save_as_mainfile(filepath=PREPARED)
    print(f"prepared {len(sets)} meshes in {time.time() - t:.0f}s")


def close_the_house():
    """Bricks behind plaster and mouldings, so that no light finds its way through the joints."""
    for x0, x1, y0, y1, z0, z1 in (
        (-3.9, -3.625, -0.3, 3.6, -3.68, 3.7), (3.625, 3.9, -0.3, 3.6, -3.68, 3.7), (-3.9, 3.9, -0.3, 3.6, 3.425, 3.7),
        (-3.9, 3.9, 3.31, 3.6, -3.68, 3.7), (-3.9, 3.9, -0.4, -0.12, -3.38, 3.7), (-3.62, 3.62, 2.9, 3.31, -3.68, -3.42),
    ):
        bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), scale=(x1 - x0, y1 - y0, z1 - z0))
        o = bpy.context.view_layer.objects.active
        o["atlas"], o["mat"], o["node"] = "-", "bricks", ""


def bake(group, atlas, samples="256", size=None, part=None):
    from room import cycles

    bpy.ops.wm.open_mainfile(filepath=PREPARED)
    t = time.time()
    s = cycles(int(samples))
    s.cycles.use_adaptive_sampling = False
    s.cycles.sample_clamp_indirect = 4
    s.cycles.seed = int(part or 0)
    close_the_house()
    emitters = rm.build()
    strength, moon = rm.world(1.0 if group == "night" else 0.0)
    if group != "night":
        moon.energy = 0
    for g, sockets in emitters.items():
        for socket, value in sockets:
            socket.default_value = value if g == group else 0.0
    px = int(size or SIZE[atlas])
    img = bpy.data.images.new("bake", px, px, float_buffer=True, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    targets = [o for o in bpy.data.objects if o.type == "MESH" and o.get("atlas") == atlas]
    for o in bpy.data.objects:
        if o.type == "MESH" and o["mat"] in ("glass", "clear_glass", "champagne"):
            o.hide_render = True
    for m in {o.data.materials[0] for o in targets}:
        nt = m.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        nt.nodes.active = n
    for o in targets:
        o.data.uv_layers.active = o.data.uv_layers["Lightmap"]
        o.data.uv_layers["UVMap"].active_render = True
    # Joined, because Blender bakes object by object and every margin would paint over the islands before it.
    join(targets, "atlas")
    b = s.render.bake
    b.use_pass_direct = b.use_pass_indirect = True
    b.use_pass_color = False
    b.use_clear = True
    if group == "space":  # how much of a texel's hemisphere is free for the next centimetres
        bpy.context.scene.world.light_settings.distance = 0.04
        bpy.ops.object.bake(type="AO", use_clear=True, margin=0)
    else:
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=0)
    img.filepath_raw = os.path.join(DIR, f"lm_{atlas}_{group}.exr" if part is None else f"lm_{atlas}_{group}.part{part}.exr")
    img.file_format = "OPEN_EXR"
    img.save()
    print(f"baked {atlas} {group} {px}px {samples} spp in {time.time() - t:.0f}s")


def read(path):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def merge(atlas, group):
    """Averages the parts of a map that was baked in portions."""
    import glob

    parts = sorted(glob.glob(os.path.join(DIR, f"lm_{atlas}_{group}.part*.exr")))
    px = sum(read(p) for p in parts) / len(parts)
    img = bpy.data.images.new("merged", px.shape[1], px.shape[0], float_buffer=True, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw, img.file_format = os.path.join(DIR, f"lm_{atlas}_{group}.exr"), "OPEN_EXR"
    img.save()
    print(f"merged {len(parts)} parts of {atlas} {group}")


def fill_covered(path, space):
    """Gives light to every texel without light of its own: the gaps between the islands, and texels under or inside
    another piece, which are black and would bleed into their visible neighbours. They borrow it from the nearest lit
    texel of the same surface. A surface that is covered as a whole, such as the edge of a shut door, gets one even tone."""
    from scipy import ndimage as ndi

    px = read(path)
    outside = px[..., 3] < 0.5
    covered = outside | (space[..., 0] < 0.14)
    nearest = lambda holes: ndi.distance_transform_edt(holes, return_distances=False, return_indices=True)
    near = nearest(covered)
    filled = px[near[0], near[1]]
    surfaces, _ = ndi.label(~outside)
    for number, where in enumerate(ndi.find_objects(surfaces), 1):
        mine = surfaces[where] == number
        lit = mine & ~covered[where]
        dark = mine & ~lit
        if not dark.any():
            continue
        if lit.sum() > 0.04 * mine.sum():
            own = nearest(~lit)
            filled[where][dark] = px[where][own[0], own[1]][dark]
        else:
            filled[where][mine] = filled[where][mine].mean(0)
    near = nearest(outside)
    px = filled[near[0], near[1]]
    img = bpy.data.images.new("filled", px.shape[1], px.shape[0], float_buffer=True, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(px.ravel())
    out = path.replace(".exr", ".filled.exr")
    img.filepath_raw, img.file_format = out, "OPEN_EXR"
    img.save()
    return out


def denoise(path):
    """Run Intel's denoiser over an EXR with Blender's compositor; returns linear RGB, top row first."""
    s = bpy.data.scenes.new("denoise")
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.view_settings.view_transform = "Raw"
    s.render.compositor_device = s.render.compositor_denoise_device = "CPU"  # a busy graphics card returned nonsense
    tree = bpy.data.node_groups.new("dn", "CompositorNodeTree")
    s.compositing_node_group = tree
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    i, d, o = tree.nodes.new("CompositorNodeImage"), tree.nodes.new("CompositorNodeDenoise"), tree.nodes.new("NodeGroupOutput")
    i.image = img
    tree.links.new(i.outputs[0], d.inputs[0])
    tree.links.new(d.outputs[0], o.inputs[0])
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    s.collection.objects.link(cam)
    s.camera = cam
    s.render.engine = "BLENDER_WORKBENCH"
    s.render.image_settings.file_format = "OPEN_EXR"
    s.render.image_settings.color_depth = "32"
    out = path.replace(".exr", ".dn.exr")
    s.render.filepath = out
    bpy.ops.render.render(write_still=True, scene=s.name)
    res = bpy.data.images.load(out)
    res.colorspace_settings.name = "Non-Color"
    before, px = np.empty(w * h * 4, np.float32), np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(before)
    res.pixels.foreach_get(px)
    before, px = before.reshape(h, w, 4)[..., :3], px.reshape(h, w, 4)[..., :3]
    if not np.isfinite(px).all() or abs(px.mean() / before.mean() - 1) > 0.05:
        raise RuntimeError(f"the denoiser failed on {path}: mean {before.mean()} became {px.mean()}")
    return px[::-1]


def calm(px, path, space, width=9.0):
    """The stove is one small light in a corner. Far away from it the picture is mostly noise, which the page then makes
    much brighter: there every surface gets its own soft average, which never mixes with the neighbouring surface."""
    from scipy import ndimage as ndi

    raw = read(path)
    seen = (raw[..., 3] >= 0.5) & (space[..., 0] >= 0.14)
    raw, seen = np.minimum(raw[::-1, :, :3], px * 6 + 1e-4), seen[::-1]
    surfaces, _ = ndi.label(seen)
    soft, reach = px.copy(), int(width * 3)
    for number, where in enumerate(ndi.find_objects(surfaces), 1):
        mine = np.pad((surfaces[where] == number).astype(np.float32), reach)
        weight = np.maximum(ndi.gaussian_filter(mine, width), 1e-6)
        light = np.pad(raw[where], ((reach, reach), (reach, reach), (0, 0))) * mine[..., None]
        light = ndi.gaussian_filter(light, (width, width, 0)) / weight[..., None]
        inner = (slice(reach, -reach),) * 2
        soft[where][mine[inner] > 0] = light[inner][mine[inner] > 0]
    near = ndi.distance_transform_edt(~seen, return_distances=False, return_indices=True)
    soft = soft[near[0], near[1]]
    level = soft.max(-1, keepdims=True) / np.percentile(px.max(-1), 99.8)
    keep = np.clip((level - 0.02) / 0.1, 0, 1)
    return soft + (px - soft) * keep * keep * (3 - 2 * keep)


def finish(*names):
    from PIL import Image

    meta_path = os.path.join(ASSETS, "room.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {"lightmaps": {}}
    for name in names or [f"{a}_{g}" for a in "AB" for g in GROUPS]:
        path = os.path.join(DIR, f"lm_{name}.exr")
        if not os.path.exists(path):
            continue
        space = os.path.join(DIR, f"lm_{name[0]}_space.exr")
        px = np.maximum(denoise(fill_covered(path, read(space))), 0)
        if name.endswith("fire"):
            px = calm(px, path, read(space))
        lum = px.max(-1)
        lit = lum[lum > 1e-5]
        scale = float(np.percentile(lit, 99.8)) if len(lit) else 1.0
        scale = max(scale, 1e-3)
        v = np.clip(px / scale, 0, 1)
        v = np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)
        v += np.random.default_rng(0).uniform(-0.5, 0.5, v.shape) / 255
        im = Image.fromarray((np.clip(v, 0, 1) * 255 + 0.5).astype(np.uint8))
        out = os.path.join(ASSETS, f"room_lm_{name}.webp")
        im.save(out, quality=88, method=6)
        meta["lightmaps"][name] = round(scale, 5)
        print(f"{name}: scale {scale:.3f}, mean {px.mean():.4f}, {os.path.getsize(out) // 1024} KB")
    json.dump(meta, open(meta_path, "w"), indent=1)


def export():
    bpy.ops.wm.open_mainfile(filepath=PREPARED)
    out = os.path.join(DIR, "room.raw.glb")
    for o in bpy.data.objects:  # quantisation moves node origins, so the pivot travels separately
        if o.type == "MESH" and o["node"]:
            o["pivot"] = list(o.location)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=False, export_apply=False, export_extras=True, export_materials="PLACEHOLDER", export_texcoords=True, export_normals=True, export_tangents=False, export_cameras=False, export_lights=False, export_animations=False)
    print("exported", os.path.getsize(out) // 1024, "KB")
