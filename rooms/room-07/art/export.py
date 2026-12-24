"""Builds the room, bakes the light of every lamp on its own, and writes what the page loads.

    blender -b -P art/export.py -- build           -> <work>/room.blend
    blender -b -P art/export.py -- bake lamp ...   -> <work>/<group>.npz, one group of lights at a time
    blender -b -P art/export.py -- mesh            -> public/room/room.bin and room.json
    python art/export.py pack                      -> public/room/light_*.jpg

`work` is taken from ROOM_WORK. Every group of lights is stored separately, so the
page can switch, dim and flicker each of them without baking anything again.
"""
import json
import math
import os
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "room"
WORK = Path(os.environ.get("ROOM_WORK", ROOT / "art" / ".work"))
SIZE = 2048
#: light group -> samples per point, bounces
GROUPS = {"lamp": (96, 0), "bounce": (420, 5), "sea": (700, 3), "fire": (700, 4), "desk": (420, 4), "bedside": (420, 4), "candle": (420, 4)}

#: how much finer (or coarser) than the rest a piece is lit
DETAIL = {
    "log_leaves": 2.4, "letter": 1.8, "chart": 1.5, "desk": 1.35, "stand": 1.7, "quilt": 1.35, "throw": 1.2, "cat": 1.7, "floor": 1.2, "rug": 1.3, "sill": 1.25,
    "dome": 0.75, "well": 0.55, "well_floor": 0.3, "stair": 0.45, "newel": 0.4, "vent_fins": 0.2, "vent_cap": 0.25, "vent_drop": 0.6, "clock_frame": 0.45, "axle": 0.3,
    "books": 0.6, "under_table": 0.2, "dome_ribs": 0.7, "mattress_base": 0.3, "mattress": 0.6, "sheet_fold": 1.2, "bookcase": 0.8, "shaft": 0.4, "tie": 0.3,
    "gear_great": 0.35, "gear_second": 0.35, "gear_third": 0.35, "gear_fourth": 0.35, "gear_fifth": 0.35, "gear_last": 0.35, "gear_drum": 0.35, "hatch_ring": 1.2, "plinth": 0.9,
}
GLASS = {"glass_green", "glass_clear", "opal"}


# ------------------------------------------------------------------ build


def build_room():
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    sys.path.insert(0, str(ROOT / "art"))
    import shell

    before = set()
    build_shell = shell.build_shell

    def shell_first():
        build_shell()
        before.update(o.name for o in bpy.data.objects)

    shell.build_shell = shell_first
    from build import build

    build()
    import furniture

    for o in bpy.data.objects:
        if o.type == "MESH":
            o["atlas"] = 0 if o.name in before else 1
    unwrap()
    facts = {
        "anchors": {k: list(v) for k, v in furniture.ANCHORS.items()},
        "obstacles": [list(map(float, o)) for o in furniture.OBSTACLES],
        "gears": shell.GEARS,
    }
    bpy.context.scene["facts"] = json.dumps(facts)
    WORK.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK / "room.blend"), compress=True)


def unwrap_again():
    import bpy

    bpy.ops.wm.open_mainfile(filepath=str(WORK / "room.blend"))
    unwrap()
    bpy.ops.wm.save_as_mainfile(filepath=str(WORK / "room.blend"), compress=True)


def visible_objects(atlas=None):
    import bpy

    hidden = bpy.data.collections.get("hidden")
    out = [o for o in bpy.data.objects if o.type == "MESH" and (hidden is None or o.name not in hidden.objects)]
    return [o for o in out if atlas is None or o["atlas"] == atlas]


def unwrap():
    """A second set of coordinates in which no two surfaces share a spot."""
    import bpy

    for atlas in (0, 1):
        objs = visible_objects(atlas)
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            lm = o.data.uv_layers.get("LM") or o.data.uv_layers.new(name="LM")
            o.data.uv_layers.active = lm
            o.select_set(True)
            kept = np.zeros(len(o.data.polygons), np.int32)
            if "kept" in o.data.attributes:
                o.data.attributes["kept"].data.foreach_get("value", kept)
            o.data.polygons.foreach_set("select", kept == 0)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.context.tool_settings.mesh_select_mode = (False, False, True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(62), margin_method="FRACTION", island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.average_islands_scale()
        bpy.ops.object.mode_set(mode="OBJECT")
        for o in objs:
            k = DETAIL.get(o.name.split(".")[0], 1.0)
            if k != 1.0:
                d = o.data.uv_layers["LM"].data
                a = np.empty(len(d) * 2, np.float32)
                d.foreach_get("uv", a)
                d.foreach_set("uv", a * k)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", scale=True, margin_method="FRACTION", margin=2.2 / SIZE, shape_method="AABB")
        bpy.ops.object.mode_set(mode="OBJECT")
        area = uv = 0.0
        for o in objs:
            a = np.empty(len(o.data.uv_layers["LM"].data) * 2, np.float32)
            o.data.uv_layers["LM"].data.foreach_get("uv", a)
            a = a.reshape(-1, 2)
            for p in o.data.polygons:
                q = a[p.loop_start : p.loop_start + p.loop_total]
                x, y = q.T
                uv += abs(float(x @ np.roll(y, 1) - y @ np.roll(x, 1))) / 2
                area += p.area
        print(f"ATLAS {atlas}: {len(objs)} objects, {area:.0f} m2, {uv * 100:.0f}% filled, {math.sqrt(uv / area) * SIZE:.0f} px per metre", flush=True)


# ------------------------------------------------------------------ bake


def bake(names):
    import bpy
    from mathutils import Matrix, Vector

    bpy.ops.wm.open_mainfile(filepath=str(WORK / "room.blend"))
    scene = bpy.context.scene
    facts = json.loads(scene["facts"])
    at = {k: Vector(v) for k, v in facts["anchors"].items()}
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type != "CPU"
    scene.cycles.device = "GPU"
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.sample_clamp_indirect = 4.0
    scene.render.bake.margin = 3
    scene.render.bake.margin_type = "EXTEND"

    bpy.data.objects["candle"].scale = (1, 1, 0.13)
    for o in bpy.data.collections["hidden"].objects if "hidden" in bpy.data.collections else []:
        o.hide_render = True
    for m in bpy.data.materials:
        if m.name not in GLASS or not m.node_tree:
            continue
        nt = m.node_tree
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        if m.name == "opal":
            n = nt.nodes.new("ShaderNodeBsdfTranslucent")
            n.inputs[0].default_value = (0.55, 0.5, 0.42, 1)
        else:
            n = nt.nodes.new("ShaderNodeBsdfTransparent")
            n.inputs[0].default_value = (0.30, 0.55, 0.40, 1) if m.name == "glass_green" else (1, 1, 1, 1)
        nt.links.new(n.outputs[0], out.inputs[0])

    # One object per atlas is quicker to bake than a hundred.
    fields = []
    for atlas in (0, 1):
        objs = visible_objects(atlas)
        for o in objs:
            o.data.transform(o.matrix_world)
            if o.matrix_world.determinant() < 0:
                o.data.flip_normals()
            o.matrix_world = Matrix()
            o.data.uv_layers.active = o.data.uv_layers["LM"]
            for layer in o.data.uv_layers:
                layer.active_render = layer.name == "LM"
        with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs, selected_editable_objects=objs):
            bpy.ops.object.join()
        fields.append(objs[0])
    img = bpy.data.images.new("bake", SIZE, SIZE, float_buffer=True, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    for o in fields:
        for m in o.data.materials:
            n = m.node_tree.nodes.new("ShaderNodeTexImage")
            n.image = img
            m.node_tree.nodes.active = n

    w = bpy.data.worlds.new("w")
    scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[1].default_value = 0.0

    def lamp(kind, loc, energy, size, aim=None, shape=None):
        d = bpy.data.lights.new("l", kind)
        d.energy = energy
        if kind == "AREA":
            d.shape = "RECTANGLE"
            d.size, d.size_y = shape
        else:
            d.shadow_soft_size = size
        o = bpy.data.objects.new("l", d)
        o.location = loc
        if aim is not None:
            o.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(o)
        return o

    for name in names:
        for o in [o for o in bpy.data.objects if o.type == "LIGHT"]:
            bpy.data.objects.remove(o)
        bg.inputs[1].default_value = 0.0
        samples, bounces = GROUPS[name]
        if name in ("lamp", "bounce"):
            lamp("POINT", (0, 0, 2.45), 400, 0.20)
        elif name == "sea":
            bg.inputs[0].default_value = (1, 1, 1, 1)
            bg.inputs[1].default_value = 1.0
        elif name == "fire":
            stove = at["stove"]
            door = Vector((stove.x, stove.y, 0.525))
            out = -Vector((stove.x, stove.y, 0)).normalized()
            lamp("AREA", door - out * 0.008, 30, 0, door + out, (0.20, 0.145))
            lamp("POINT", (2.53, -2.81, -2.3), 26, 0.12)
        elif name == "desk":
            lamp("POINT", at["desk_lamp"], 14, 0.022)
        elif name == "bedside":
            lamp("POINT", at["bedside_flame"], 11, 0.014)
        elif name == "candle":
            lamp("POINT", at["candle"] + Vector((0, 0, 0.158)), 5, 0.008)
        scene.cycles.samples = samples
        scene.cycles.max_bounces = scene.cycles.diffuse_bounces = max(bounces, 0)
        scene.cycles.transparent_max_bounces = 8
        passes = {"lamp": {"DIRECT"}, "bounce": {"INDIRECT"}}.get(name, {"DIRECT", "INDIRECT"})
        maps = []
        for o in fields:
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.bake(type="DIFFUSE", pass_filter=passes, use_clear=True)
            a = np.empty(SIZE * SIZE * 4, np.float32)
            img.pixels.foreach_get(a)
            a = a.reshape(SIZE, SIZE, 4)
            maps.append((a[..., :3] if name == "bounce" else a[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)).astype(np.float16))
            print(f"BAKED {name} {o.name} max {float(maps[-1].max()):.3f} mean {float(maps[-1].astype(np.float32).mean()):.4f}", flush=True)
        tmp = WORK / f"{name}.tmp.npz"
        np.savez_compressed(tmp, *maps)
        os.replace(tmp, WORK / f"{name}.npz")


# ------------------------------------------------------------------ pack


def pack():
    """Three pictures per atlas. Square roots keep the dark end smooth in eight bits."""
    from PIL import Image

    def quiet(a, radius=1):
        """Takes the grain out of a bake without crossing an edge in it."""
        a = a.astype(np.float32)
        out, total = np.zeros_like(a), np.zeros_like(a)
        spread = 0.10 * a + 0.004
        for dx in range(-radius, radius + 1):
            for dy in range(-radius, radius + 1):
                b = np.roll(a, (dy, dx), (0, 1))
                w = np.exp(-((b - a) / spread) ** 2) * (b > 0) + 1e-6
                out += b * w
                total += w
        return out / total

    data = {}
    for k in GROUPS:
        if (WORK / f"{k}.npz").exists():
            data[k] = np.load(WORK / f"{k}.npz")
        else:
            print("not baked yet:", k)
            data[k] = {f"arr_{i}": np.full((SIZE, SIZE), 1e-3, np.float32) for i in (0, 1)}
    scale = {}
    for k, z in data.items():
        lit = np.concatenate([z[f"arr_{i}"].astype(np.float32).ravel() for i in (0, 1)])
        scale[k] = float(np.percentile(lit[lit > 1e-5], 99.8 if k != "lamp" else 99.9))
    code = lambda a, k: np.clip(np.sqrt(np.maximum(a, 0) / scale[k]), 0, 1)
    for i in (0, 1):
        g = lambda k: data[k][f"arr_{i}"].astype(np.float32)
        a = np.stack([code(quiet(g("lamp")), "lamp"), code(quiet(g("sea"), 2), "sea"), code(quiet(g("fire"), 2), "fire")], -1)
        b = np.stack([code(quiet(g("desk"), 2), "desk"), code(quiet(g("bedside"), 2), "bedside"), code(quiet(g("candle"), 2), "candle")], -1)
        c = np.stack([code(quiet(g("bounce")[..., n], 2), "bounce") for n in range(3)], -1)
        for name, m, size, q in (("a", a, SIZE, 93), ("b", b, SIZE, 91), ("c", c, SIZE // 2, 93)):
            im = Image.fromarray((m[::-1] * 255 + 0.5).astype(np.uint8))
            if size != SIZE:
                im = im.resize((size, size), Image.BOX)
            tmp = OUT / f"light_{i}{name}.tmp"
            im.save(tmp, "JPEG", quality=q, subsampling=0)
            os.replace(tmp, OUT / f"light_{i}{name}.jpg")
    (OUT / "light.json").write_text(json.dumps({k: round(v, 5) for k, v in scale.items()}))
    print("SCALE", scale)


# ------------------------------------------------------------------ mesh


def mesh():
    """Joins what is lit alike and looks alike, and writes it as plain numbers."""
    import bpy
    from mathutils import Vector

    bpy.ops.wm.open_mainfile(filepath=str(WORK / "room.blend"))
    facts = json.loads(bpy.context.scene["facts"])
    moving = {o.name for o in bpy.data.collections["moving"].objects}
    alone = moving | {"cat"}
    groups = {}
    for o in visible_objects():
        me = o.data
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
        if n == 0:
            continue
        loops = np.empty(n * 3, np.int32)
        me.loop_triangles.foreach_get("loops", loops)
        slot = np.empty(n, np.int32)
        me.loop_triangles.foreach_get("material_index", slot)
        vi = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", vi)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        nor = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", nor)
        uv0, uv1 = np.empty(len(me.loops) * 2, np.float32), np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers["UVMap"].data.foreach_get("uv", uv0)
        me.uv_layers["LM"].data.foreach_get("uv", uv1)
        col = np.ones(len(me.loops) * 4, np.float32)
        me.color_attributes["Col"].data.foreach_get("color", col)
        co, nor, uv0, uv1, col = co.reshape(-1, 3), nor.reshape(-1, 3), uv0.reshape(-1, 2), uv1.reshape(-1, 2), col.reshape(-1, 4)
        flow = None
        if "Flow" in me.attributes:
            flow = np.empty(len(me.vertices) * 3, np.float32)
            me.attributes["Flow"].data.foreach_get("vector", flow)
            flow = flow.reshape(-1, 3)
        free = o.name in moving
        if not free:
            m = np.array(o.matrix_world)
            co = co @ m[:3, :3].T + m[:3, 3]
            nor = nor @ np.linalg.inv(m[:3, :3])
        for s in range(max(1, len(me.materials))):
            pick = np.repeat(slot == s, 3)
            if not pick.any():
                continue
            l = loops[pick]
            mat = me.materials[s].name
            key = (o.name if o.name in alone else "", mat, int(o["atlas"]))
            part = [co[vi[l]], nor[l], uv0[l], uv1[l], col[l]] + ([flow[vi[l]]] if flow is not None else [])
            groups.setdefault(key, []).append(part)
    blob, entries = bytearray(), []
    flip = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)

    def put(a):
        while len(blob) % 4:
            blob.append(0)
        at_ = len(blob)
        blob.extend(a.tobytes())
        return at_

    total = 0
    for (name, mat, atlas), parts in sorted(groups.items()):
        cols = [np.concatenate(c) for c in zip(*parts)]
        p, nn, u0, u1, c = cols[:5]
        p, nn = flip(p), flip(nn)
        nn = nn / (np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12)
        lo, hi = p.min(0), p.max(0)
        ulo, uhi = u0.min(0), u0.max(0)
        q = lambda v, a, b: np.round((v - a) / np.maximum(b - a, 1e-6) * 65535).astype(np.uint16)
        pq, uq, lq = q(p, lo, hi), q(u0, ulo, uhi), np.round(np.clip(u1, 0, 1) * 65535).astype(np.uint16)
        nq = np.round(nn * 32767).astype(np.int16)
        cq = np.round(np.clip(c, 0, 1) * 255).astype(np.uint8)
        rows = [pq.view(np.uint8).reshape(len(p), -1), nq.view(np.uint8).reshape(len(p), -1), uq.view(np.uint8).reshape(len(p), -1), lq.view(np.uint8).reshape(len(p), -1), cq]
        if len(cols) > 5:
            fq = np.round(np.clip(flip(cols[5]), -1, 1) * 127).astype(np.int8)
            rows.append(fq.view(np.uint8).reshape(len(p), -1))
        row = np.ascontiguousarray(np.concatenate(rows, 1))
        _, first, index = np.unique(row.view(np.dtype((np.void, row.shape[1]))).ravel(), return_index=True, return_inverse=True)
        order = np.argsort(first)  # keeps neighbours together, which the vertex cache likes
        rank = np.empty_like(order)
        rank[order] = np.arange(len(order))
        first, index = first[order], rank[index.ravel()]
        tri = index.reshape(-1, 3)
        tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
        index = tri.ravel().astype(np.uint32 if len(first) > 65535 else np.uint16)
        e = {"name": name, "material": mat, "atlas": atlas, "vertices": len(first), "indices": len(index), "wide": len(first) > 65535, "lo": [round(float(v), 6) for v in lo], "hi": [round(float(v), 6) for v in hi], "uvLo": [round(float(v), 6) for v in ulo], "uvHi": [round(float(v), 6) for v in uhi]}
        e["at"] = {"position": put(pq[first]), "normal": put(nq[first]), "uv": put(uq[first]), "light": put(lq[first]), "tint": put(cq[first]), "index": put(index)}
        if len(cols) > 5:
            e["at"]["flow"] = put(fq[first])
        if name in moving:
            m = bpy.data.objects[name].matrix_world
            loc, rot, _ = m.decompose()
            e["place"] = [round(v, 6) for v in (loc.x, loc.z, -loc.y, rot.x, rot.z, -rot.y, rot.w)]
        total += len(index) // 3
        entries.append(e)
    v = lambda a: [round(a[0], 5), round(a[2], 5), round(-a[1], 5)]
    doc = {
        "meshes": entries,
        "anchors": {k: v(a) for k, a in facts["anchors"].items()},
        "obstacles": [[round(x, 4), round(-y, 4), round(r, 4)] for x, y, r in facts["obstacles"]],
        "gears": facts["gears"],
    }
    for name, data in (("room.bin", bytes(blob)), ("room.json", json.dumps(doc, separators=(",", ":")).encode())):
        tmp = OUT / (name + ".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, OUT / name)
    print(f"MESH {len(entries)} parts, {total} triangles, {len(blob) / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    {"build": build_room, "unwrap": unwrap_again, "bake": lambda: bake(args[1:] or list(GROUPS)), "pack": pack, "mesh": mesh}[args[0]]()
