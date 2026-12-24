"""Puts all props together, bakes the light and exports the room.

  tools/bl tools/blender/assemble.py -- part --only bed  builds one module into .dev/parts/bed.blend
  tools/bl tools/blender/assemble.py -- build            joins all parts, unwraps lightmaps, saves .dev/room.blend
  tools/bl tools/blender/assemble.py -- bake [--samples 256] [--size 2048] [--atlas shell] [--group fire]
  tools/bl tools/blender/assemble.py -- export           writes .dev/room_raw.glb and public/assets/room.json
  tools/bl tools/blender/assemble.py -- hero [--cam=x,y,z --at=x,y,z --out name]   renders a reference picture
Afterwards `node tools/pack.mjs` compresses everything into public/assets.
"""
import argparse, functools, importlib, json, math, os, random, re, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import bmesh, bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import kit, lights

MODULES = ["shell", "bed", "reception", "bath", "stove", "fixtures", "nook", "gift"]
ATLAS = {"bed": "west", "reception": "west", "nook": "west", "bath": "east", "stove": "east", "fixtures": "east", "shell": "shell", "gift": "west"}
BLEND = os.path.join(kit.ROOT, ".dev", "room.blend")
PARTS = os.path.join(kit.ROOT, ".dev", "parts")
BAKED = os.path.join(kit.ROOT, ".dev", "bake")
GROUPS = ["lamps", "fire", "window"]

ap = argparse.ArgumentParser()
ap.add_argument("stage", choices=["part", "build", "bake", "export", "hero"])
ap.add_argument("--samples", type=int, default=256)
ap.add_argument("--size", type=int, default=2048)
ap.add_argument("--atlas"); ap.add_argument("--group"); ap.add_argument("--only")
ap.add_argument("--cam", default="0.9,-3.9,1.7"); ap.add_argument("--at", default="-0.05,2.6,1.55"); ap.add_argument("--fov", type=float, default=88)
ap.add_argument("--out", default="hero"); ap.add_argument("--off", action="store_true"); ap.add_argument("--res", default="1280x720")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
sc = bpy.context.scene
print = functools.partial(print, flush=True)


def meshes():
    return [o for o in sc.objects if o.type == "MESH" and o.get("role")]


def is_baked(o):
    return o["role"] == "static" or (o["role"] == "dynamic" and o.get("lit") == "bake")


def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def part():
    for name in a.only.split(","):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        kit.forget() if hasattr(kit, "forget") else None
        t = time.time()
        importlib.import_module("props." + name).build()
        for o in bpy.context.scene.objects:
            o["module"] = name
        os.makedirs(PARTS, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(PARTS, name + ".blend"))
        print(f"built {name} in {time.time() - t:.1f}s")


# Lit by probes and reflections instead: too fine for a lightmap.
PROBE = {"D_chandelier", "S_wire"}
# Share of lightmap space per area, where it differs from 1.
WEIGHT = {"S_ceiling": 0.7, "S_bricks": 0.85, "S_floor": 1.15, "S_luggage": 0.75, "S_coat_stand": 0.8, "S_book": 1.4, "S_notice": 1.2, "S_keys": 1.2, "S_ring": 2, "S_bed": 1.2, "S_rug": 1.3, "S_hearth": 1.2, "S_switch": 1.3, "S_call": 1.3, "D_button": 1.3, "S_watch": 1.2, "D_bell": 1.3, "X_floor": 0.7, "X_skirting": 1.6, "X_front_step": 2.5}


EYES = [Vector((x, y, z)) for z in (1.65, 2.25, 1.0) for x, y in ((0.9, -3.8), (-1.2, 0.2), (1.3, 0.9), (0, 2.2), (1.2, -1.9), (-1.3, -2.4), (-2.5, -3.3), (2.0, -0.4), (1.3, 1.9), (-1.0, 1.5), (0, -0.8), (3.6, 0.95), (3.0, -1.6))]


def solid(objs):
    verts, faces, n = [], [], 0
    for o in objs:
        mw = o.matrix_world
        verts += [mw @ v.co for v in o.data.vertices]
        faces += [[n + i for i in p.vertices] for p in o.data.polygons]
        n = len(verts)
    return BVHTree.FromPolygons(verts, faces)


def turn_outwards():
    """Pieces that show guests only their back were modelled inside out: they would be baked black. Turns them round."""
    objs = [o for o in meshes() if o.get("lit") != "glow" and not o.name.startswith(("P_", "D_gift", "X_"))]
    tree = solid(objs)
    rng = random.Random(7)
    for o in objs:
        mw, rot = o.matrix_world, o.matrix_world.to_3x3()
        bm = bmesh.new()
        bm.from_mesh(o.data)
        seen, turned = set(), []
        for first in bm.faces:
            if first in seen:
                continue
            seen.add(first)
            piece, stack = [first], [first]
            while stack:
                for e in stack.pop().edges:
                    for f in e.link_faces:
                        if f not in seen:
                            seen.add(f); piece.append(f); stack.append(f)
            front = back = 0
            for f in piece if len(piece) < 60 else rng.sample(piece, 60):
                c, nor = mw @ f.calc_center_median(), (rot @ f.normal).normalized()
                sides = set()
                for e in EYES:
                    d = e - c
                    side = 1 if d.dot(nor) > 0 else -1
                    if side not in sides and tree.ray_cast(c + nor * 0.003 * side, d, d.length)[0] is None:
                        sides.add(side)
                        if side > 0:
                            break
                front += 1 in sides
                back += sides == {-1}
            if back > 3 * front:
                turned += piece
        if turned:
            print(f"  turned {len(turned)} faces of {o.name} the right way round")
            bmesh.ops.reverse_faces(bm, faces=turned)
            bm.to_mesh(o.data)
        bm.free()


def sort_faces(objs):
    """Where can each face be seen from? Returns, per object, 2 = seen by a guest, 1 = open but behind something, 0 = buried."""
    tree = solid([o for o in meshes() if o.get("lit") != "glow" and not o.name.startswith(("P_", "D_gift", "D_door", "D_casement"))])
    eyes = EYES + [Vector(p) for p in ((-2.7, 1.8, 1.9), (0, 2.85, 1.4), (0, 4.4, 1.7), (-1.5, 5, 1.7), (1.5, 5, 1.7), (0.4, -3.6, 0.4), (-0.6, 1.2, 0.4), (1.2, 1.9, 0.4), (-2.9, -3.4, 0.5))]
    dirs = [Vector((math.cos(t) * math.sqrt(1 - z * z), math.sin(t) * math.sqrt(1 - z * z), z)) for z, t in ((0.98, 0.3), (0.75, 0.0), (0.75, 2.1), (0.75, 4.2), (0.42, 1.0), (0.42, 2.3), (0.42, 3.6), (0.42, 4.9), (0.42, 6.1), (0.15, 0.5), (0.15, 2.0), (0.15, 3.6), (0.15, 5.2))]
    rng = random.Random(51)
    out, area = {}, [0.0, 0.0, 0.0]
    for o in objs:
        mw, rot = o.matrix_world, o.matrix_world.to_3x3()
        single = [m is None or m.use_backface_culling for m in o.data.materials] or [True]
        moving = o.name.startswith(("D_door", "D_casement", "X_"))
        tier = []
        for p in o.data.polygons:
            c, nor = mw @ p.center, (rot @ p.normal).normalized()
            if moving:
                tier.append(2); area[2] += p.area
                continue
            co = [mw @ o.data.vertices[i].co for i in p.vertices]
            spots = [c] + [c.lerp(v, 0.85) for v in co]
            if p.area > 0.004:  # a large face can be half hidden
                for _ in range(min(60, 4 + int(p.area * 40))):
                    w = [rng.random() for _ in co]
                    spots.append(sum((v * k for v, k in zip(co, w)), Vector()) / sum(w))
            one = single[min(p.material_index, len(single) - 1)]
            t = 0
            for q in spots:
                for e in eyes:
                    d = e - q
                    side = d.dot(nor)
                    if side < 0 and one:
                        continue
                    start = q + nor * (0.003 if side > 0 else -0.003)
                    if tree.ray_cast(start, d, d.length)[0] is None:
                        t = 2
                        break
                if t:
                    break
            if not t and lights.X0 - 0.1 < c.x < lights.X1 + 0.3 and lights.Y0 - 0.1 < c.y < lights.Y1 + 0.6 and -0.05 < c.z < lights.H + 0.1:
                q = nor.to_track_quat("Z", "Y")
                t = int(any(tree.ray_cast(c + nor * 0.003, q @ d, 0.10)[0] is None for d in dirs))
            tier.append(t)
            area[t] += p.area
        out[o.name] = tier
    print("  faces by area: seen %.0f%%, open %.0f%%, buried %.0f%%" % tuple(100 * area[i] / sum(area) for i in (2, 1, 0)))
    return out


def merge_copies(blocks):
    """Every part brings its own copy of shared materials and pictures: keep the first of each."""
    for block in list(blocks):
        base = re.sub(r"\.\d{3}$", "", block.name)
        if base != block.name and blocks.get(base):
            block.user_remap(blocks[base])
            blocks.remove(block)


def light_buried(objs, tiers):
    """A face that no guest should see has no room in the light map. In case one peeps out, it borrows a spot of its nearest lit neighbour."""
    for o in objs:
        me, tier = o.data, tiers[o.name]
        uv = me.uv_layers["Lightmap"].data
        if 0 not in tier or not any(tier):
            continue
        at = {}
        for p in me.polygons:
            for v in p.vertices:
                at.setdefault(v, []).append(p.index)
        spot = {}
        ring = [i for i, t in enumerate(tier) if t]
        for i in ring:
            p = me.polygons[i]
            spot[i] = sum((uv[k].uv for k in p.loop_indices), Vector((0, 0))) / len(p.loop_indices)
        while ring:
            after = []
            for i in ring:
                for v in me.polygons[i].vertices:
                    for q in at[v]:
                        if q not in spot:
                            spot[q] = spot[i]; after.append(q)
            ring = after
        for p in me.polygons:
            if not tier[p.index] and p.index in spot:
                for k in p.loop_indices:
                    uv[k].uv = spot[p.index]


def untangle(objs, N=2048, gap=2):
    """The packer now and then lays a sliver across another island. Moves the smaller one of the two to a free place."""
    isles = []  # [loops as (uv layer, indices of each face)], one entry per island
    for o in objs:
        me = o.data
        uv = np.empty(len(me.loops) * 2); me.uv_layers["Lightmap"].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
        parent = list(range(len(me.polygons)))
        def find(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]; i = parent[i]
            return i
        seen = {}
        for p in me.polygons:
            for k in p.loop_indices:
                key = (me.loops[k].vertex_index, round(uv[k][0], 6), round(uv[k][1], 6))
                if key in seen:
                    parent[find(p.index)] = find(seen[key])
                else:
                    seen[key] = p.index
        found = {}
        for p in me.polygons:
            q = uv[list(p.loop_indices)]
            if (q.max(0) - q.min(0)).max() > 1e-7:
                found.setdefault(find(p.index), []).append(list(p.loop_indices))
        isles += [(o, f, [uv[k] for k in f]) for f in found.values()]

    def cover(polys):
        """The pixels an island touches, as a mask in its own box."""
        lo = np.floor(np.min([q.min(0) for q in polys], 0) * N).astype(int) - 1
        hi = np.ceil(np.max([q.max(0) for q in polys], 0) * N).astype(int) + 1
        mask = np.zeros((hi[1] - lo[1], hi[0] - lo[0]), bool)
        for q in polys:
            q = q * N - lo
            x0, y0 = np.maximum(np.floor(q.min(0)).astype(int) - 1, 0)
            x1, y1 = np.ceil(q.max(0)).astype(int) + 1
            X, Y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
            if X.shape != mask[y0:y1, x0:x1].shape:
                X, Y = X[: mask.shape[0] - y0, : mask.shape[1] - x0], Y[: mask.shape[0] - y0, : mask.shape[1] - x0]
            inside = [np.ones(X.shape, bool), np.ones(X.shape, bool)]
            for i in range(len(q)):
                e, b = q[i] - q[i - 1], q[i - 1]
                c = (e[0] * (Y - b[1]) - e[1] * (X - b[0])) / max(math.hypot(*e), 1e-9)
                inside[0] &= c > -0.5; inside[1] &= c < 0.5
            mask[y0:y1, x0:x1] |= inside[0] | inside[1]
        return lo, mask

    use = np.zeros((N, N), np.int16)
    shapes = [cover(polys) for _, _, polys in isles]
    def stamp(shape, d):
        (x, y), m = shape
        x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + m.shape[1], N), min(y + m.shape[0], N)
        use[y0:y1, x0:x1] += d * m[y0 - y : y1 - y, x0 - x : x1 - x]
        return use[y0:y1, x0:x1][m[y0 - y : y1 - y, x0 - x : x1 - x]]
    for s in shapes:
        stamp(s, 1)
    moved = lost = 0
    for n in sorted(range(len(isles)), key=lambda n: shapes[n][1].sum()):
        lo, m = shapes[n]
        x, y = lo
        here = use[max(y, 0) : y + m.shape[0], max(x, 0) : x + m.shape[1]]
        own = m[max(-y, 0) :, max(-x, 0) :][: here.shape[0], : here.shape[1]]
        # neighbours always touch by a half-covered pixel: only a deeper overlap counts
        inner = own.copy()
        inner[1:] &= own[:-1]; inner[:-1] &= own[1:]; inner[:, 1:] &= own[:, :-1]; inner[:, :-1] &= own[:, 1:]
        thin = own if inner.sum() < 0.15 * own.sum() else inner
        if (here[thin] > 1).sum() <= 0.12 * thin.sum() and (here[inner] > 1).sum() < 6:
            continue
        o, faces, polys = isles[n]
        stamp(shapes[n], -1)
        for scale, turn in ((1, 0), (1, 1), (0.8, 0), (0.8, 1), (0.6, 0), (0.6, 1), (0.4, 0), (0.4, 1), (0.2, 0), (0.2, 1)):
            q = [(p[:, ::-1] * (1, -1) if turn else p) * scale for p in polys]
            low = np.min([p.min(0) for p in q], 0)
            q = [p - low + 4 / N for p in q]
            lo, m = cover(q)
            h, w = m.shape[0] + 2 * gap, m.shape[1] + 2 * gap
            if h >= N or w >= N:
                continue
            total = np.pad(np.cumsum(np.cumsum(use > 0, 0, dtype=np.int64), 1), ((1, 0), (1, 0)))
            free = np.argwhere(total[h:, w:] - total[:-h, w:] - total[h:, :-w] + total[:-h, :-w] == 0)
            if len(free):
                y, x = free[0]
                move = (np.array([x + gap, y + gap]) - lo) / N
                layer = o.data.uv_layers["Lightmap"].data
                for loops, p in zip(faces, q):
                    for k, v in zip(loops, p + move):
                        layer[k].uv = v
                shapes[n] = (np.array([x + gap, y + gap]), m)
                moved += 1
                break
        else:
            lost += 1
        stamp(shapes[n], 1)
    print(f"  {moved} islands moved off others" + (f", {lost} found no free place" if lost else ""))


def tag_window_edges():
    """The rims of the casements touch the frame while the window is shut and would be baked black. They are lit by hand in relight()."""
    for o in meshes():
        if o.name.startswith("D_casement"):
            tag = o.data.attributes.new("rim", "INT", "FACE").data
            mw, rot = o.matrix_world, o.matrix_world.to_3x3()
            for p in o.data.polygons:
                c, n = mw @ p.center, rot @ p.normal
                d = math.hypot(c.x, max(0, c.z - 1.5))
                out = Vector((c.x, 0, max(0, c.z - 1.5))) / max(d, 1e-6)
                tag[p.index].value = int((d > 1.3 and n.dot(out) > 0.5) or (c.z < 0.80 and n.z < -0.5) or (abs(c.x) < 0.006 and abs(n.x) > 0.5))


def relight(img, whole):
    """Gives the tagged rims the mean light of the casements' faces towards the room."""
    me = whole.data
    tag = me.attributes.get("rim")
    if not tag:
        return
    w, h = img.size
    px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
    uv = me.uv_layers["Lightmap"].data
    rim = [p for p in me.polygons if tag.data[p.index].value == 1]
    near = {v for p in rim for v in p.vertices}
    front = [p for p in me.polygons if not tag.data[p.index].value and p.normal.y < -0.8 and any(v in near for v in p.vertices)]
    spots = np.array([sum((uv[k].uv for k in p.loop_indices), Vector((0, 0))) / len(p.loop_indices) for p in front])
    if not len(spots):
        return
    light = np.median(px[(spots[:, 1] * h).astype(int) % h, (spots[:, 0] * w).astype(int) % w, :3], 0) * 0.85
    for p in rim:
        q = np.array([uv[k].uv for k in p.loop_indices]) * (w, h)
        x0, y0 = np.maximum(np.floor(q.min(0)).astype(int) - 1, 0); x1, y1 = np.ceil(q.max(0)).astype(int) + 1
        X, Y = np.meshgrid(np.arange(x0, min(x1, w)) + 0.5, np.arange(y0, min(y1, h)) + 0.5)
        a_, b_ = np.ones(X.shape, bool), np.ones(X.shape, bool)
        for i in range(len(q)):
            e, b = q[i] - q[i - 1], q[i - 1]
            c = (e[0] * (Y - b[1]) - e[1] * (X - b[0])) / max(math.hypot(*e), 1e-9)
            a_ &= c > -1; b_ &= c < 1
        px[y0 : y0 + X.shape[0], x0 : x0 + X.shape[1], :3][a_ | b_] = light
    img.pixels.foreach_set(px.ravel())
    print(f"  relit {len(rim)} rim faces with {light.round(3)}")


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    globals()["sc"] = scene
    for name in a.only.split(",") if a.only else MODULES:
        with bpy.data.libraries.load(os.path.join(PARTS, name + ".blend"), link=False) as (src, dst):
            dst.objects = src.objects
        for o in dst.objects:
            if o:
                scene.collection.objects.link(o)
        merge_copies(bpy.data.images)
        merge_copies(bpy.data.materials)
    bpy.context.view_layer.update()
    for o in [o for o in scene.objects if not o.get("role")]:
        print("dropping helper without a role:", o.name)
        bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    for o in meshes():
        if o.data.users > 1:
            o.data = o.data.copy()
        if o.modifiers:
            kit.modify(o, "TRIANGULATE")
        if o.name in PROBE:
            o["role"], o["lit"] = "dynamic", "probe"
        o["atlas"] = ("outside" if o.name.startswith("X_") else ATLAS[o["module"]]) if is_baked(o) else ""
        lay = o.data.uv_layers.get("UVMap") or (o.data.uv_layers[0] if o.data.uv_layers else o.data.uv_layers.new(name="UVMap"))
        lay.name = "UVMap"
        for extra in [l.name for l in o.data.uv_layers if l.name != "UVMap"]:
            o.data.uv_layers.remove(o.data.uv_layers[extra])
        o.data.uv_layers["UVMap"].active_render = True
    turn_outwards()
    for atlas in sorted({o["atlas"] for o in meshes()} - {""}):
        objs = [o for o in meshes() if o["atlas"] == atlas]
        for o in objs:
            o.data.uv_layers.new(name="Lightmap")
            o.data.uv_layers.active = o.data.uv_layers["Lightmap"]
            o.data.uv_layers["UVMap"].active_render = True
        begun = time.time()
        tiers = sort_faces(objs)
        select(objs)
        bpy.context.tool_settings.mesh_select_mode = (False, False, True)
        def choose(test):
            bpy.ops.object.mode_set(mode="OBJECT")
            for o in objs:
                o.data.vertices.foreach_set("select", [False] * len(o.data.vertices))
                o.data.edges.foreach_set("select", [False] * len(o.data.edges))
                o.data.polygons.foreach_set("select", [test(t) for t in tiers[o.name]])
            bpy.ops.object.mode_set(mode="EDIT")
        for tier in (1, 2):
            choose(lambda t: t == tier)
            bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, scale_to_bounds=False)
        choose(lambda t: t > 0)
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.average_islands_scale()
        bpy.ops.object.mode_set(mode="OBJECT")
        for o in objs:
            uv, weight = o.data.uv_layers["Lightmap"].data, WEIGHT.get(o.name, 1)
            for p, t in zip(o.data.polygons, tiers[o.name]):
                for i in p.loop_indices:
                    uv[i].uv = uv[i].uv * (weight if t == 2 else 0.35 * weight if t == 1 else 0)
        choose(lambda t: t > 0)
        bpy.ops.uv.select_all(action="SELECT")
        quick = dict(margin_method="SCALED", margin=0.0008, shape_method="AABB", rotate_method="AXIS_ALIGNED")  # hundreds of equal planks
        bpy.ops.uv.pack_islands(rotate=True, scale=True, **(quick if atlas == "outside" else dict(margin_method="FRACTION", margin=0.0008, shape_method="CONVEX", rotate_method="ANY")))
        bpy.ops.object.mode_set(mode="OBJECT")
        light_buried(objs, tiers)
        untangle(objs)
        used = total = 0.0
        for o in objs:
            lm = o.data.uv_layers["Lightmap"].data
            o.data.calc_loop_triangles()
            for tri in o.data.loop_triangles:
                p, q, r = (lm[i].uv for i in tri.loops)
                uv = abs((q - p).cross(r - p)) / 2
                used += uv
                total += tri.area if uv else 0
        print(f"atlas {atlas}: {len(objs)} objects, {used * 100:.0f}% used, {math.sqrt(used / max(total, 1e-6)) * 2048:.0f} texels per unit at 2048, {time.time() - begun:.1f}s")
    tag_window_edges()
    lights.add()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    kit.stats()


def prepare_render():
    """Hides what must not cast shadows, and shows closed drawers for the ones instanced at runtime."""
    for o in list(sc.objects):
        if o.type != "MESH":
            continue
        o.hide_render = o.get("lit") == "glow" or o.name.startswith(("P_", "D_gift")) or any(k in o.name for k in ("crystal", "glass", "dome"))
    proto = [o for o in sc.objects if o.name in ("P_drawer", "P_tag")]
    for m in [o for o in sc.objects if o.name.startswith("M_drawer")]:
        for p in proto:
            c = bpy.data.objects.new("_tmp", p.data)
            c.location = m.location
            sc.collection.objects.link(c)
    for m in bpy.data.materials:
        if m.name in ("glass", "water") and m.use_nodes:
            m.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.0


def bake():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    globals()["sc"] = bpy.context.scene
    lights.cycles(a.samples)
    prepare_render()
    os.makedirs(BAKED, exist_ok=True)
    targets = {}
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        nt = m.node_tree
        p = nt.nodes.get("Principled BSDF")
        if p:
            p.inputs["Metallic"].default_value = min(p.inputs["Metallic"].default_value, 0.6)  # pure metal has no diffuse to bake
            for l in list(p.inputs["Normal"].links):
                nt.links.remove(l)
        n = nt.nodes.new("ShaderNodeTexImage")
        nt.nodes.active = n
        targets[m.name] = n
    sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = True
    sc.render.bake.use_pass_color = False
    sc.render.bake.margin = 8
    sc.render.bake.margin_type = "EXTEND"
    lights.outside()
    lamps = [o for o in sc.objects if o.type == "LIGHT"]
    for atlas in [a.atlas] if a.atlas else sorted({o.get("atlas") for o in meshes()} - {"", None}):
        objs = [o for o in meshes() if o.get("atlas") == atlas]
        # One mesh per atlas: Blender bakes object by object, and the margin of each would overwrite its neighbours.
        for o in objs:
            if o.data.users > 1:
                o.data = o.data.copy()
        select(objs)
        bpy.ops.object.join()
        whole = bpy.context.view_layer.objects.active
        whole.data.uv_layers.active = whole.data.uv_layers["Lightmap"]
        def bake_to(name, **kw):
            img = bpy.data.images.new(name, a.size, a.size, alpha=False, float_buffer=True)
            for n in targets.values():
                n.image = img
            select([whole])
            bpy.ops.object.bake(use_clear=True, **kw)
            if kw["type"] == "DIFFUSE":
                relight(img, whole)
            img.filepath_raw = os.path.join(BAKED, img.name + ".exr")
            img.file_format = "OPEN_EXR"
            img.save()
        sc.cycles.samples = 4
        bake_to(f"{atlas}_normal", type="NORMAL", normal_space="OBJECT")  # helps the denoiser to tell neighbouring islands apart
        sc.cycles.samples = a.samples
        # The lobby side of the wall has a single layer: lit by the lobby, its lantern, and the room behind the window.
        for group in ["window"] if atlas == "outside" else [a.group] if a.group else GROUPS:
            t = time.time()
            for l in lamps:
                l.hide_render = l["group"] == "window" if atlas == "outside" else l["group"] != group
            bake_to(f"{atlas}_{group}", type="DIFFUSE")
            print(f"baked {atlas}_{group} in {time.time() - t:.0f}s", flush=True)


def export():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    globals()["sc"] = bpy.context.scene
    for o in [o for o in sc.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(o)
    for o in meshes():
        colour = o.data.color_attributes.get("fur")
        if colour:
            o.data.color_attributes.active_color = colour
            o.data.color_attributes.render_color_index = o.data.color_attributes.find("fur")
    os.makedirs(os.path.join(kit.ROOT, "public", "assets"), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(kit.ROOT, ".dev", "room_raw.glb"), export_format="GLB", export_extras=True, export_yup=True,
        export_apply=False, export_animations=False, export_skins=False, export_morph=False, export_lights=False, export_cameras=False,
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, export_image_format="AUTO",
    )
    yup = lambda p: [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]
    with open(os.path.join(kit.ROOT, "public", "assets", "room.json"), "w") as f:
        json.dump({"bulbs": [{"position": yup(p), "color": c} for p, c in lights.string_points()], "chandelier": yup(lights.CHANDELIER), "flame": yup(lights.FLAME), "window": yup(lights.WINDOW)}, f)


def hero():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    globals()["sc"] = bpy.context.scene
    lights.cycles(a.samples)
    prepare_render()
    for l in [o for o in sc.objects if o.type == "LIGHT"]:
        l.hide_render = a.off and l["group"] == "lamps"
    c = bpy.data.cameras.new("c"); c.angle = math.radians(a.fov); c.clip_start = 0.01
    co = bpy.data.objects.new("c", c); sc.collection.objects.link(co); sc.camera = co
    cam, at = (Vector([float(v) for v in s.split(",")]) for s in (a.cam, a.at))
    co.location, co.rotation_euler = cam, (at - cam).to_track_quat("-Z", "Y").to_euler()
    sc.render.resolution_x, sc.render.resolution_y = map(int, a.res.split("x"))
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.render.filepath = os.path.join(kit.ROOT, ".dev", "previews", a.out + ".png")
    bpy.ops.render.render(write_still=True)


{"part": part, "build": build, "bake": bake, "export": export, "hero": hero}[a.stage]()
