"""Puts the room together, bakes its light and writes the files the browser loads.

  python blender/build.py assemble          props -> .scratch/room.blend (needs all props)
  python blender/build.py bake lamp|sea|sun one light group -> public/room/light_<group>.webp   [--samples N]
  python blender/build.py export            geometry -> public/room/room.bin.gz + room.json
  python blender/build.py sea               everything outside -> public/room/sea.bin.gz + sea.json

Light is baked per source, as irradiance without surface colour, so the browser can mix the groups freely:
the lamps going out, blue water, a sunrise are all just different weights.
"""
import gzip
import json
import math
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import lib  # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "room")
BLEND = os.path.join(ROOT, ".scratch", "room.blend")
SIZE = 2048
RANGE = 6.0            # brightest irradiance the 8-bit maps can hold
UNBAKED = ("glow", "ember", "glass", "dome")
BAY = math.radians(22.5)


def polar(deg, r):
    a = math.radians(deg)
    return math.sin(a) * r, math.cos(a) * r


# prop: (x, y, z, turn in degrees). Props face -Y, so 180 makes them face the windows.
LAYOUT = {
    "bed": [(0, -3.93, 0, 180)],
    "nightstand": [(1.335, -4.66, 0, 168), (-1.335, -4.66, 0, 192)],
    "desk": [(*polar(-67.5, 4.33), 0, 67.5)],
    "chair": [(*polar(-65, 3.42), 0, 180 + 48)],
    "console": [(-0.62, 3.35, 0, 10)],
    "switch": [(*polar(-33.75, 5.045), 1.42, 33.75)],
    "telescope": [(*polar(37, 3.55), 0, -42)],
    "gramophone": [(*polar(112.5, 4.72), 0, -112.5)],
    "armchair": [(3.30, -0.55, 0, 110)],
    "sidetable": [(3.32, 0.52, 0, 60)],
    "stove": [(*polar(-112.5, 4.62), 0, 112.5)],
    "hatch": [(*polar(135, 5.02), 0, -135)],
    "shelves": [(*polar(-135, 4.86), 0, 135)],
}


LIVE = ("dyn_lens_frame", "dyn_filament", "dyn_panes")


def lit(o):
    """Has a place in the light atlas. Small moving parts are baked where they rest."""
    if o.type != "MESH" or not o.data.materials:
        return False
    return o.name == "static" or (o.name.startswith("dyn_") and not o.name.startswith(LIVE) and o.data.materials[0].name not in UNBAKED)


def cull_hidden(ob):
    """Nobody ever stands outside: drop faces that point away from the room at its edge, and undersides on the floor."""
    import bmesh
    me = ob.data
    n = len(me.polygons)
    c = np.empty(n * 3, np.float32); me.polygons.foreach_get("center", c); c = c.reshape(-1, 3)
    d = np.empty(n * 3, np.float32); me.polygons.foreach_get("normal", d); d = d.reshape(-1, 3)
    r = np.hypot(c[:, 0], c[:, 1])
    outward = (c[:, 0] * d[:, 0] + c[:, 1] * d[:, 1]) / np.maximum(r, 1e-6)
    drop = ((r > 4.62) & (outward > 0.45)) | ((c[:, 2] < 0.012) & (d[:, 2] < -0.7)) | ((r > 4.95) & (c[:, 2] > 4.4) & (outward > -0.05) & (d[:, 2] > 0.5))
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.flatnonzero(drop)], context="FACES")
    bm.to_mesh(me); bm.free()


PARTS = os.path.join(ROOT, ".scratch", "parts")


def part_file(name, known={}):
    """Built props are kept until their source changes. The answer stays the same for the whole run."""
    import hashlib
    if name in known:
        return known[name]
    here = os.path.dirname(os.path.abspath(__file__))
    sources = ["lib.py", f"props/{name}.py"] + (["props/console.py"] if name in ("switch", "telescope") else [])
    digest = hashlib.sha1(b"".join(open(os.path.join(here, f), "rb").read() for f in sources)).hexdigest()[:12]
    known[name] = os.path.join(PARTS, f"{name}-{digest}.blend")
    return known[name]


def part(name, path):
    import importlib
    lib.reset()
    importlib.import_module("props." + name).build()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path), compress=False)


def build_parts(names):
    import subprocess
    os.makedirs(PARTS, exist_ok=True)
    todo = [n for n in names if not os.path.exists(part_file(n))]
    running = []
    while todo or running:
        while todo and len(running) < 4:
            n = todo.pop(0)
            running.append((n, subprocess.Popen([sys.executable, os.path.abspath(__file__), "part", n, part_file(n)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)))
        n, job = running.pop(0)
        said, _ = job.communicate()
        if job.returncode:
            raise SystemExit(f"{n} failed:\n{said.decode()[-3000:]}")


def fetch(name):
    """The objects of a built prop, wearing this file's materials."""
    with bpy.data.libraries.load(part_file(name), link=False) as (src, dst):
        dst.objects = src.objects
    obs = [o for o in dst.objects if o is not None and o.type == "MESH"]
    for o in obs:
        bpy.context.scene.collection.objects.link(o)
        for slot in o.material_slots:
            base = slot.material.name.split(".")[0]
            if base != slot.material.name and base in bpy.data.materials:
                slot.material = bpy.data.materials[base]
    bpy.context.view_layer.update()
    return obs


def assemble(only=None):
    t = time.time()
    names = [n for n in LAYOUT if only is None or n in only]
    build_parts(["shell"] + names)
    print(f"props ready {time.time() - t:.1f} s")
    lib.reset()
    everything = fetch("shell")
    for name, spots in LAYOUT.items():
        if only is not None and name not in only:
            continue
        for i, (x, y, z, turn) in enumerate(spots):
            obs = fetch(name)
            lib.place(obs, (x, y, z), math.radians(turn))
            for o in obs:
                if o.name.startswith("dyn_"):
                    o.name = o.name.split(".")[0] + (f"_{i}" if i else "")
            everything += obs
            print(f"  {name:12s} {lib.tris(obs):7d} tris  {time.time() - t:5.1f} s")
    bpy.context.view_layer.update()

    # Merge everything static into one mesh per material, and all bakeable ones share one light atlas.
    groups = {}
    for o in everything:
        if o.name.startswith("dyn_"):
            continue
        m = o.data.materials[0].name
        groups.setdefault(m, []).append(o)
    moving = [o for o in everything if o.name.startswith("dyn_") and lit(o)]
    lamps = []
    for o in groups.get("glow", []) + groups.get("ember", []):
        pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
        lo = [min(p[i] for p in pts) for i in range(3)]; hi = [max(p[i] for p in pts) for i in range(3)]
        lamps.append(dict(kind=o.data.materials[0].name, name=o.name, at=[(a + b) / 2 for a, b in zip(lo, hi)], size=max(b - a for a, b in zip(lo, hi))))
    for m, obs in groups.items():
        for o in obs:
            o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
    baked = [o for m, obs in groups.items() if m not in UNBAKED for o in obs]
    for m in UNBAKED:
        if groups.get(m):
            lib.join(groups[m], "static_" + m)
    whole = lib.join(baked, "static")
    before = lib.tris([whole])
    cull_hidden(whole)
    bake_set = [whole] + moving
    print(f"joined, {before} -> {lib.tris(bake_set)} tris  {time.time() - t:.1f} s")
    bpy.ops.object.select_all(action="DESELECT")
    for o in bake_set:
        o.select_set(True)
        layer = o.data.uv_layers.new(name="Light")
        o.data.uv_layers.active = layer
    bpy.context.view_layer.objects.active = bake_set[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0, area_weight=0.2, correct_aspect=False, scale_to_bounds=False)
    print(f"unwrapped {time.time() - t:.1f} s")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", margin_method="ADD", margin=1.6 / SIZE, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    area = 0.0; world = 0.0
    for o in bake_set:
        me = o.data; me.calc_loop_triangles()
        uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers["Light"].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
        tl = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get("loops", tl); q = uv[tl].reshape(-1, 3, 2)
        e, f = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]
        area += np.abs(e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]).sum() / 2
        world += sum(p.area for p in me.polygons)
    print(f"packed {time.time() - t:.1f} s; atlas {area:.0%} used, {world:.0f} m2, {math.sqrt(area / world) * SIZE:.0f} texels per metre")
    bpy.context.scene["lamps"] = json.dumps(lamps)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND), compress=False)
    print(f"saved {time.time() - t:.1f} s")


def light(kind, name, loc, energy, colour, size=0.05, rot=None, **extra):
    l = bpy.data.lights.new(name, kind)
    l.energy, l.color = energy, colour
    if kind == "POINT":
        l.shadow_soft_size = size
    if kind == "SUN":
        l.angle = size
    if kind == "AREA":
        l.size = size
    o = bpy.data.objects.new(name, l)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    if rot:
        o.rotation_euler = rot
    return o


def setup_group(group):
    s = bpy.context.scene
    world = bpy.data.worlds.new("w"); s.world = world; world.use_nodes = True
    nt = world.node_tree; bg = nt.nodes["Background"]
    bg.inputs[1].default_value = 0
    warm, flame = (1.0, 0.60, 0.27), (1.0, 0.30, 0.07)
    if group == "lamp":
        light("POINT", "lens", (0, 0, 3.36), 460, warm, 0.42)
        light("POINT", "lens_low", (0, 0, 2.10), 52, warm, 0.25)
        for lamp in json.loads(s["lamps"]):
            n, at = lamp["name"], lamp["at"]
            power = 11
            for key, value in (("ns_lamp", 13), ("sconce", 15), ("desk", 13), ("pilot", 0.3), ("lantern", 7), ("table", 7)):
                if key in n:
                    power = value
            if lamp["kind"] == "ember":
                continue
            light("POINT", n, at, power, warm, max(0.02, min(0.05, lamp["size"] / 3)))
        embers = [l["at"] for l in json.loads(s["lamps"]) if l["kind"] == "ember"]
        if embers:
            c = Vector([sum(e[i] for e in embers) / len(embers) for i in range(3)])
            out = Vector((-c.x, -c.y, 0)).normalized()
            light("POINT", "fire", c + out * 0.16 + Vector((0, 0, 0.02)), 13, flame, 0.07)
    elif group == "sea":
        # Water light: nearly even from the sides, a little stronger from above.
        geo = nt.nodes.new("ShaderNodeNewGeometry"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); ramp = nt.nodes.new("ShaderNodeMapRange")
        nt.links.new(geo.outputs["Incoming"], sep.inputs[0]); nt.links.new(sep.outputs[2], ramp.inputs[0])
        ramp.inputs[1].default_value, ramp.inputs[2].default_value, ramp.inputs[3].default_value, ramp.inputs[4].default_value = 0.4, -0.7, 0.35, 1.5
        nt.links.new(ramp.outputs[0], bg.inputs[1])
        bg.inputs[0].default_value = (1, 1, 1, 1)
    elif group == "sun":
        az, el = math.radians(-13), math.radians(8.5)
        d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
        light("SUN", "sun", (0, 0, 9), 6.5, (1.0, 0.60, 0.30), math.radians(0.7), rot=d.to_track_quat("Z", "Y").to_euler())
        bg.inputs[0].default_value = (1.0, 0.62, 0.46, 1); bg.inputs[1].default_value = 0.30
    if group in ("lamp",):
        # The dome is above every lamp; let its bounce exist but never shine.
        pass


def denoise(pixels, size):
    """Open Image Denoise through Blender's compositor."""
    img = bpy.data.images.new("noisy", size, size, alpha=True, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(pixels.astype(np.float32).ravel())
    path = os.path.join(ROOT, ".scratch", f"noisy_{os.getpid()}.exr")
    s = bpy.data.scenes.new("dn")
    s.render.resolution_x = s.render.resolution_y = size
    s.render.engine = "BLENDER_WORKBENCH"
    tree = bpy.data.node_groups.new("dn", "CompositorNodeTree")
    s.compositing_node_group = tree
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    src = tree.nodes.new("CompositorNodeImage"); src.image = img
    dn = tree.nodes.new("CompositorNodeDenoise")
    out = tree.nodes.new("NodeGroupOutput")
    tree.links.new(src.outputs[0], dn.inputs["Image"]); tree.links.new(dn.outputs[0], out.inputs[0])
    cam = bpy.data.objects.new("dn", bpy.data.cameras.new("dn")); s.collection.objects.link(cam); s.camera = cam
    s.view_settings.view_transform = "Raw"
    s.render.image_settings.file_format = "OPEN_EXR"; s.render.image_settings.color_depth = "32"
    s.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=s.name)
    res = bpy.data.images.load(path); res.colorspace_settings.name = "Non-Color"
    buf = np.empty(size * size * 4, np.float32); res.pixels.foreach_get(buf)
    os.remove(path)
    return buf.reshape(size, size, 4)


def bake(group, samples):
    from PIL import Image
    t = time.time()
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(BLEND))
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"; p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    s.cycles.device = "GPU"; s.cycles.samples = samples; s.cycles.use_adaptive_sampling = False
    s.cycles.max_bounces = 7; s.cycles.diffuse_bounces = 6; s.cycles.sample_clamp_indirect = 4
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    setup_group(group)
    img = bpy.data.images.new("bake", SIZE, SIZE, float_buffer=True); img.colorspace_settings.name = "Non-Color"
    targets = [o for o in bpy.data.objects if lit(o)]
    for o in targets:
        o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
    # One object bakes many times faster than many; the file on disk keeps them apart.
    targets.sort(key=lambda o: o.name != "static")
    targets = [lib.join(targets, "static")]
    for o in bpy.data.objects:
        m = o.data.materials[0].name if o.type == "MESH" and o.data.materials else ""
        if m in ("glass", "glow", "ember") or o.name.startswith(("dyn_lens_frame", "dyn_filament", "dyn_panes")):
            o.hide_render = True
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if b:  # metals bounce light like matt paint of the same colour, and take a light map like everything else
            b.inputs["Metallic"].default_value = 0; b.inputs["Specular IOR Level"].default_value = 0
            for l in list(b.inputs["Normal"].links):
                m.node_tree.links.remove(l)
        node = m.node_tree.nodes.new("ShaderNodeTexImage"); node.image = img
        m.node_tree.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    for o in targets:
        o.select_set(True); o.data.uv_layers.active = o.data.uv_layers["Light"]
        # Everything else in the material must keep reading the first UV map.
        o.data.uv_layers["UVMap"].active_render = True
    bpy.context.view_layer.objects.active = targets[0]
    s.render.bake.use_pass_color = False
    s.render.bake.margin = 6; s.render.bake.margin_type = "EXTEND"
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, uv_layer="Light")
    buf = np.empty(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(buf); buf = buf.reshape(SIZE, SIZE, 4)
    print(f"{group}: baked {time.time() - t:.1f} s, mean {buf[..., :3][buf[..., 3] > 0].mean(0)}, p99.5 {np.percentile(buf[..., :3], 99.5):.2f}, max {buf[..., :3].max():.1f}")
    clean = denoise(buf, SIZE)[..., :3]
    enc = np.clip(clean / RANGE, 0, 1) ** (1 / 2.2)
    a = (enc[::-1] * 255 + 0.5).astype(np.uint8)
    path = os.path.join(OUT, f"light_{group}.webp")
    Image.fromarray(a).save(path, quality=93, method=4)
    print(f"{group}: done {time.time() - t:.1f} s, {os.path.getsize(path) // 1024} KB")


# ---------------------------------------------------------------- export

AXES = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))  # Blender Z-up -> three.js Y-up


class Writer:
    def __init__(self):
        self.blob = bytearray(); self.meshes = []

    def put(self, array):
        while len(self.blob) % 4:
            self.blob += b"\0"
        at = len(self.blob); self.blob += array.tobytes()
        return at

    def add(self, ob, light=False, uv=True, extra=None):
        me = ob.data
        me.calc_loop_triangles()
        n = len(me.loops)
        vi = np.empty(n, np.int32); me.loops.foreach_get("vertex_index", vi)
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)[vi]
        nor = np.empty(n * 3, np.float32); me.corner_normals.foreach_get("vector", nor); nor = nor.reshape(-1, 3)
        cols = [co[:, [0, 2, 1]] * (1, 1, -1), nor[:, [0, 2, 1]] * (1, 1, -1)]
        fields = [cols[0].astype(np.float32), np.round(cols[1] * 127).astype(np.int8)]
        fields[1] = np.concatenate([fields[1], np.zeros((n, 1), np.int8)], 1)
        if uv:
            u = np.empty(n * 2, np.float32); me.uv_layers["UVMap"].data.foreach_get("uv", u); fields.append(u.reshape(-1, 2))
        if light:
            u = np.empty(n * 2, np.float32); me.uv_layers["Light"].data.foreach_get("uv", u)
            fields.append(np.round(np.clip(u.reshape(-1, 2), 0, 1) * 65535).astype(np.uint16))
        c = me.color_attributes.get("Col")
        col = np.empty(n * 4, np.float32); c.data.foreach_get("color", col)
        # Stored gamma-coded, so dark tints keep their detail in 8 bits.
        col = col.reshape(-1, 4); col[:, :3] = np.sqrt(np.clip(col[:, :3], 0, 1))
        fields.append(np.round(np.clip(col, 0, 1) * 255).astype(np.uint8))
        raw = np.concatenate([np.ascontiguousarray(f).reshape(n, -1).view(np.uint8).reshape(n, -1) for f in fields], 1)
        key = np.ascontiguousarray(raw).view(np.dtype((np.void, raw.shape[1]))).ravel()
        _, first, inverse = np.unique(key, return_index=True, return_inverse=True)
        order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(order))
        first = first[order]; inverse = rank[inverse]
        tri = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get("loops", tri)
        slot = np.empty(len(me.loop_triangles), np.int32); me.loop_triangles.foreach_get("material_index", slot)
        everything = inverse[tri].reshape(-1, 3)
        for s, m in enumerate(me.materials):
            part = everything[slot == s].ravel()
            if len(part):
                self.piece(ob, m.name, part, first, fields, uv, light, extra)

    def piece(self, ob, material, idx, first, fields, uv, light, extra):
        used, idx = np.unique(idx, return_inverse=True)
        first = first[used]
        count = len(first)
        name = ob.name if ob.name.startswith("dyn_") or not light else "static_" + material
        entry = dict(name=name, material=material, vertices=count, indices=len(idx))
        names = ["position", "normal"] + (["uv"] if uv else []) + (["light"] if light else []) + ["color"]
        for name, f in zip(names, fields):
            entry[name] = self.put(np.ascontiguousarray(f[first]))
        entry["wide"] = bool(count > 65535)
        entry["index"] = self.put(idx.astype(np.uint32 if count > 65535 else np.uint16))
        if ob.name.startswith("dyn_") or extra == "node":
            m = AXES @ ob.matrix_world @ AXES.inverted()
            entry["matrix"] = [round(m[r][c], 6) for c in range(4) for r in range(4)]
        self.meshes.append(entry)

    def save(self, name, **meta):
        raw = bytes(self.blob)
        path = os.path.join(OUT, name + ".bin.gz")
        with open(path, "wb") as f:
            f.write(gzip.compress(raw, 9, mtime=0))
        with open(os.path.join(OUT, name + ".json"), "w") as f:
            json.dump(dict(bytes=len(raw), meshes=self.meshes, **meta), f, separators=(",", ":"))
        tri = sum(m["indices"] for m in self.meshes) // 3
        print(f"{name}: {len(self.meshes)} meshes, {tri} tris, {sum(m['vertices'] for m in self.meshes)} vertices, {len(raw) / 1e6:.1f} MB raw, {os.path.getsize(path) / 1e6:.1f} MB gz")


def export():
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(BLEND))
    w = Writer()
    for o in sorted(bpy.data.objects, key=lambda o: o.name):
        if o.type != "MESH":
            continue
        w.add(o, light=lit(o))
    lamps = [dict(l, at=[round(l["at"][0], 3), round(l["at"][2], 3), round(-l["at"][1], 3)], size=round(l["size"], 3)) for l in json.loads(bpy.context.scene["lamps"])]
    w.save("room", lightRange=RANGE, lamps=lamps)


def sea():
    import importlib
    lib.reset()
    w = Writer()
    for name in ("whale", "whalefall", "wreck", "hotel", "reef", "gallery", "fish"):
        try:
            obs = importlib.import_module("props." + name).build()
        except ModuleNotFoundError:
            print("missing:", name); continue
        obs = [o for o in obs if o.type == "MESH"]
        bpy.context.view_layer.update()
        if name in ("whalefall", "wreck", "hotel", "gallery"):  # one piece each
            keep = [o for o in obs if o.name.startswith("wreck_light")]
            rest = [o for o in obs if o not in keep]
            for o in rest:
                o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
            obs = [lib.join(rest, name)] + keep
        for o in obs:
            o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
            w.add(o, uv=False)
            print(f"  {o.name:18s} {lib.tris([o])}")
    w.save("sea")


if __name__ == "__main__":
    what = sys.argv[1]
    samples = int(sys.argv[sys.argv.index("--samples") + 1]) if "--samples" in sys.argv else 512
    if what == "assemble":
        assemble(sys.argv[2].split(",") if len(sys.argv) > 2 else None)
    elif what == "part":
        part(sys.argv[2], sys.argv[3])
    elif what == "bake":
        bake(sys.argv[2], samples)
    elif what == "export":
        export()
    elif what == "sea":
        sea()
