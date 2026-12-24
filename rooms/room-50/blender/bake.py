"""
Builds the room, lights it, and writes everything the app loads:

    python blender/bake.py [size] [samples]

    public/room/room.json    what there is, and where it is in room.bin
    public/room/room.bin.gz  the geometry, zipped
    public/room/lamps.webp   light map: the electric light, in colour
    public/room/glow.webp    light map: tree (red), sea (green), fire (blue)

Every surface remembers how much light it gets from each group of lamps on its
own. The app adds them up again with whatever brightness and colour it likes,
which is how the light switch, the flickering stove and the flood work.
"""
import gzip
import json
import math
import os
import sys
import time

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "public", "room")
sys.path.insert(0, HERE)

import preview

SIZE = int(sys.argv[1]) if len(sys.argv) > 1 else 1024
SAMPLES = int(sys.argv[2]) if len(sys.argv) > 2 else 64
ROOM_LIGHT = 1.6     # light values are stored as sqrt(value / this)
SEA_LIGHT = 2.5
ROOM, SEA = ("lamps", "tree", "sea", "fire"), ("moon", "village")
clock = time.time()


def log(*what):
    print(f"[{time.time() - clock:6.1f}s]", *what, flush=True)


# -------------------------------------------------------------- collect

def read(ob):
    """Everything we need from one Blender object, as flat arrays per corner."""
    me = ob.data
    n, m = len(me.loops), len(me.vertices)
    v = np.empty(m * 3, np.float32)
    me.vertices.foreach_get("co", v)
    vi = np.empty(n, np.int32)
    me.loops.foreach_get("vertex_index", vi)
    nor = np.empty(n * 3, np.float32)
    me.corner_normals.foreach_get("vector", nor)
    uv = np.empty(n * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", uv)
    size = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", size)
    tint = np.ones((m, 4), np.float32)
    if "tint" in me.color_attributes:
        me.color_attributes["tint"].data.foreach_get("color", (buf := np.empty(m * 4, np.float32)))
        tint = buf.reshape(-1, 4)
    at = np.array(ob.location, np.float32)
    return dict(v=v.reshape(-1, 3) + at, vi=vi, n=nor.reshape(-1, 3), uv=uv.reshape(-1, 2), size=size, tint=tint[:, :3], at=at,
                material=me.materials[0].name, group=ob["group"], lit=ob["lit"], atlas=ob["atlas"], name=ob.name)


def cull(pieces):
    """Leaves out faces that nobody can ever see, such as the backs of panels that stand against a wall."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    v, f, n = [], [], 0
    for p in pieces:
        v += p["v"].tolist()
        start = np.concatenate([[0], np.cumsum(p["size"])[:-1]])
        f += [(p["vi"][a:a + k] + n).tolist() for a, k in zip(start, p["size"])]
        n += len(p["v"])
    tree = BVHTree.FromPolygons(v, f, epsilon=0)
    r = np.random.default_rng(1)
    rays = r.normal(size=(18, 3))
    rays /= np.linalg.norm(rays, axis=1, keepdims=True)

    def open_at(at, m, some):
        """Does light get to this point from anywhere?"""
        at = Vector((at + m * .0015).tolist())
        if tree.ray_cast(at, Vector(m.tolist()), .045)[0] is None:
            return True
        for d in some:
            d = d if d @ m > 0 else -d
            if tree.ray_cast(at, Vector((d + m * .4).tolist()), .045)[0] is None:
                return True
        return False

    def spread(q):
        """Points all over a face, about a centimetre apart: a board may show through nothing but a narrow gap."""
        for i in range(1, len(q) - 1):
            a, u, v = q[0], q[i] - q[0], q[i + 1] - q[0]
            n = int(min(max(np.linalg.norm(u), np.linalg.norm(v), np.linalg.norm(u - v)) / .009 + 1, 90))
            for x in range(n):
                for y in range(n - x):
                    yield a + u * ((x + .33) / n) + v * ((y + .33) / n)

    gone = total = 0
    for p in pieces:
        if p["lit"] != "map":
            continue
        start = np.concatenate([[0], np.cumsum(p["size"])[:-1]])
        keep = np.zeros(len(start), bool)
        for i, (a, k) in enumerate(zip(start, p["size"])):
            q = p["v"][p["vi"][a:a + k]]
            c, m = q.mean(0), np.cross(q[1] - q[0], q[2] - q[0])
            m = m / max(np.linalg.norm(m), 1e-12)
            keep[i] = any(open_at(at, m, rays) for at in (c, *(c + (q - c) * .92))) or any(open_at(at, m, rays[:5]) for at in spread(q))
        total += len(keep)
        gone += (~keep).sum()
        corners = np.repeat(keep, p["size"])
        p["vi"], p["n"], p["uv"], p["size"] = p["vi"][corners], p["n"][corners], p["uv"][corners], p["size"][keep]
        used, p["vi"] = np.unique(p["vi"], return_inverse=True)
        p["vi"] = p["vi"].astype(np.int32)
        p["v"], p["tint"] = p["v"][used], p["tint"][used]
    log(f"left out {gone} of {total} faces that nobody sees")


def merge(pieces, name):
    """One big object out of many, because Cycles prepares the scene again for every object it bakes."""
    mats = sorted({p["material"] for p in pieces})
    v0 = np.cumsum([0] + [len(p["v"]) for p in pieces])
    l0 = np.cumsum([0] + [len(p["vi"]) for p in pieces])
    for p, a, b in zip(pieces, v0, l0):
        p["v0"], p["l0"] = int(a), int(b)
    size = np.concatenate([p["size"] for p in pieces])
    me = bpy.data.meshes.new(name)
    me.vertices.add(int(v0[-1]))
    me.vertices.foreach_set("co", np.concatenate([p["v"] for p in pieces]).ravel())
    me.loops.add(int(l0[-1]))
    me.loops.foreach_set("vertex_index", np.concatenate([p["vi"] + a for p, a in zip(pieces, v0)]))
    me.polygons.add(len(size))
    me.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(size)[:-1]]).astype(np.int32))
    me.polygons.foreach_set("material_index", np.concatenate([np.full(len(p["size"]), mats.index(p["material"]), np.int32) for p in pieces]))
    me.update(calc_edges=True)
    me.polygons.foreach_set("use_smooth", np.ones(len(size), bool))
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.concatenate([p["uv"] for p in pieces]).ravel())
    t = me.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
    t.data.foreach_set("color", np.concatenate([np.append(p["tint"], np.ones((len(p["tint"]), 1), np.float32), 1) for p in pieces]).ravel())
    me.normals_split_custom_set(np.concatenate([p["n"] for p in pieces]).tolist())
    for m in mats:
        me.materials.append(bpy.data.materials[m])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def activate(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


# ----------------------------------------------------------------- bake

def bake(ob, group, target, samples):
    import lights
    lights.only(group)
    s = bpy.context.scene
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = False
    s.cycles.max_bounces, s.cycles.diffuse_bounces = 6, 4
    s.cycles.sample_clamp_indirect = 4
    s.render.bake.margin = 6
    activate(ob)
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target=target, margin=6)


def bake_vertices(ob, group, samples):
    me = ob.data
    if "light" not in me.color_attributes:
        me.color_attributes.new("light", "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = me.color_attributes["light"]
    bake(ob, group, "VERTEX_COLORS", samples)
    buf = np.empty(len(me.vertices) * 4, np.float32)
    me.color_attributes["light"].data.foreach_get("color", buf)
    return buf.reshape(-1, 4)[:, :3].copy()


def bake_map(ob, group, samples):
    img = bpy.data.images.get("bake") or bpy.data.images.new("bake", SIZE, SIZE, alpha=True, float_buffer=True)
    for slot in ob.material_slots:
        nodes = slot.material.node_tree.nodes
        node = nodes.get("bake") or nodes.new("ShaderNodeTexImage")
        node.name, node.image = "bake", img
        nodes.active = node
    bake(ob, group, "IMAGE_TEXTURES", samples)
    buf = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape(SIZE, SIZE, 4)[:, :, :3].copy()


def even_out(pieces, light):
    """Light on flat prints with things standing on them: hands, needles and little portholes would leave dark spots
    between a few points of measurement, and the first two even move. Finds the smooth light such a print would get on its own."""
    for p in pieces:
        if p["material"] not in ("print_board", "print_map", "print_gauge", "print_dial"):
            continue
        at = p["v"] - p["v"].mean(0)
        x, y = (at @ np.linalg.svd(at, full_matrices=False)[2][:2].T / np.abs(at).max()).T
        A = np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], 1)
        part = light[p["v0"]:p["v0"] + len(at)]
        for c in range(part.shape[1]):
            v, w = part[:, c].astype(float), np.ones(len(at))
            for _ in range(25):
                fit = A @ np.linalg.lstsq(A * w[:, None], v * w, rcond=None)[0]
                w = np.exp(np.minimum((v - fit) / max(fit.mean(), 1e-6), 0) * 9)         # darker than expected: in a shadow
            part[:, c] = np.clip(fit, v.min(), v.max())


def luminance(c):
    return c @ np.array([.2126, .7152, .0722], np.float32)


def denoise(img, guide, radius=3, strength=.05):
    """Averages neighbouring texels that lie on the same surface and are nearly as bright."""
    base = np.sqrt(np.maximum(img, 0))
    from scipy.ndimage import maximum_filter
    ring = np.ones((3, 3, 1), bool)
    ring[1, 1] = False
    base = np.minimum(base, maximum_filter(base, footprint=ring) * 1.02 + .002)      # sparks stand alone; take them out
    base = np.minimum(base, np.sort(np.stack([np.roll(base, s, (0, 1)) for s in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1))]), 0)[-2] * 1.25 + .004)
    out = base.copy()
    from scipy.ndimage import gaussian_filter
    soft = gaussian_filter(base, (1.2, 1.2, 0))
    total = np.ones(img.shape[:2], np.float32)
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if not (dx or dy):
                continue
            q = np.roll(base, (dy, dx), (0, 1))
            qs = np.roll(soft, (dy, dx), (0, 1))
            g = np.roll(guide, (dy, dx), (0, 1))
            w = np.exp(-(dx * dx + dy * dy) / (radius * radius) - ((qs - soft) ** 2).sum(2) / (strength ** 2) - ((g - guide) ** 2).sum(2) / .02)
            out += q * w[..., None]
            total += w
    return (out / total[..., None]) ** 2


def surface_guide(ob):
    """Which way each texel faces, so that the denoiser does not blur around corners."""
    img = bpy.data.images["bake"]
    s = bpy.context.scene
    s.cycles.samples = 1
    activate(ob)
    bpy.ops.object.bake(type="NORMAL", normal_space="OBJECT", target="IMAGE_TEXTURES", margin=6)
    buf = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape(SIZE, SIZE, 4)[:, :, :3].copy()


def save_map(rgb, name):
    from PIL import Image
    r = np.random.default_rng(0)
    v = np.sqrt(np.clip(rgb / ROOM_LIGHT, 0, 1)) * 255
    v = np.floor(v + r.random(v.shape[:2] + (1,), np.float32)).clip(0, 255).astype(np.uint8)
    path = os.path.join(OUT, name + ".webp")
    Image.fromarray(v[::-1]).save(path, lossless=True, quality=60, method=4)
    log(name, "50/90/99%", np.percentile(rgb.reshape(-1, 3), (50, 90, 99), 0).round(3).tolist(), f"{os.path.getsize(path) / 1e6:.1f} MB")


# --------------------------------------------------------------- export

class Bin:
    def __init__(self):
        self.parts, self.size = [], 0

    def add(self, a):
        a = np.ascontiguousarray(a)
        raw = a.tobytes()
        pad = -len(raw) % 4
        at = self.size
        self.parts.append(raw + b"\0" * pad)
        self.size += len(raw) + pad
        return at


PAINTED = ("floor", "walnut", "wallpaper", "vault", "rug", "blanket", "blanket_small", "stocking", "delft", "wrap_fish", "wrap_stripe", "wrap_snow",
           "velvet_red", "velvet_green", "linen", "canvas", "leather", "cloth")     # everything else needs no texture coordinates


def pack(pieces, blob, origin, light=None, uv1=None, tinted=False, precise=False):
    """Corners that agree in everything become one vertex."""
    cols = []
    v = np.concatenate([p["v"][p["vi"]] for p in pieces]) - origin
    n = np.concatenate([p["n"] for p in pieces])
    n8 = np.round(n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9) * 127).astype(np.int8)
    uv = np.concatenate([p["uv"] for p in pieces]).astype(np.float32)
    reach = float(np.abs(v).max()) * 1.0001 or 1.0
    pos = v.astype(np.float32) if precise else np.round(v / reach * 32767).astype(np.int16)
    cols = {"position": pos, "normal": n8}
    if pieces[0]["material"] in PAINTED or pieces[0]["material"].startswith("print_"):
        cols["uv"] = np.round(uv * 4096) / 4096
    if uv1 is not None:
        q = np.concatenate([uv1[p["l0"]:p["l0"] + len(p["vi"])] for p in pieces])
        cols["uv1"] = np.round(np.clip(q, 0, 1) * 65535).astype(np.uint16)
    if light is not None:
        q = np.concatenate([light[p["v0"] + p["vi"]] for p in pieces])
        cols["light"] = q
    if tinted:
        t = np.concatenate([p["tint"][p["vi"]] for p in pieces])
        cols["tint"] = np.round(np.sqrt(np.clip(t, 0, 1)) * 255).astype(np.uint8)
    rows = np.concatenate([np.ascontiguousarray(c).view(np.uint8).reshape(len(v), -1) for c in cols.values()], 1)
    rows = np.ascontiguousarray(rows)
    key = rows.view(np.dtype((np.void, rows.shape[1]))).ravel()
    _, first, inverse = np.unique(key, return_index=True, return_inverse=True)
    order = np.argsort(first, kind="stable")          # keep the original order: kinder to the GPU's cache
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    first, inverse = first[order], rank[inverse.ravel()]
    # fans of triangles
    size = np.concatenate([p["size"] for p in pieces])
    start = np.concatenate([[0], np.cumsum(size)[:-1]])
    tri = []
    for k in range(3, size.max() + 1):
        s = start[size == k]
        if len(s) == 0:
            continue
        if k == 3:
            tri.append(np.stack([s, s + 1, s + 2], 1))
        elif k == 4:
            p = v[s[:, None] + np.arange(4)]
            short = np.linalg.norm(p[:, 0] - p[:, 2], axis=1) <= np.linalg.norm(p[:, 1] - p[:, 3], axis=1)
            for pick, a, b in ((short, (0, 1, 2), (0, 2, 3)), (~short, (0, 1, 3), (1, 2, 3))):
                q = s[pick]
                tri += [np.stack([q + a[0], q + a[1], q + a[2]], 1), np.stack([q + b[0], q + b[1], q + b[2]], 1)]
        else:
            tri += [np.stack([s, s + i, s + i + 1], 1) for i in range(1, k - 1)]
    idx = inverse[np.concatenate(tri).ravel()]
    a = idx.reshape(-1, 3)
    a = a[(a[:, 0] != a[:, 1]) & (a[:, 1] != a[:, 2]) & (a[:, 0] != a[:, 2])]
    a = a[np.argsort(a.min(1), kind="stable")]
    idx = a.ravel().astype(np.uint16 if len(first) < 65536 else np.uint32)
    out = {"count": int(len(first)), "index": [blob.add(idx), int(len(idx)), int(idx.itemsize)], "attributes": {}}
    for name, c in cols.items():
        c = c[first]
        if c.dtype == np.int8 or (c.dtype == np.int16 and c.shape[1] == 3) or (c.dtype == np.uint8 and c.shape[1] % 4):
            c = np.append(c, np.zeros((len(c), 4 - c.shape[1] % 4), c.dtype), 1)     # vertex data wants steps of four bytes
        out["attributes"][name] = [blob.add(c), c.shape[1], {"int16": "i2", "int8": "i1", "uint8": "u1", "uint16": "u2", "float32": "f4", "float64": "f4"}[c.dtype.name]]
    if not precise:
        out["reach"] = reach
    return out


def bytes_of(light, top):
    return np.round(np.sqrt(np.clip(light / top, 0, 1)) * 255).astype(np.uint8)


def main():
    from PIL import Image  # noqa: F401  (fail early if it is missing)
    preview.setup()
    import creatures
    import furniture
    import greenery
    import kit
    import lights
    import materials
    import props
    import room
    import sea
    room.build()
    # single-colour groups are baked in white light; the app adds the colour
    for g in ("tree", "sea", "fire", "moon", "village"):
        for ob in lights.GROUPS[g]:
            ob.data.color = (1, 1, 1)
    # metal has no matt side, so nothing would be measured on it: for the bake, brass is a kind of paint
    for m in bpy.data.materials:
        if m.use_nodes and "Principled BSDF" in m.node_tree.nodes:
            m.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0
    log("built")

    pieces = [read(ob) for ob in kit.OBJECTS]
    indoor = [p for p in pieces if p["atlas"] == "room"]
    outdoor = [p for p in pieces if p["atlas"] == "sea"]
    sets = {"map": [p for p in indoor if p["lit"] == "map"], "vertex": [p for p in indoor if p["lit"] == "vertex"], "sea": [p for p in outdoor if p["lit"] == "vertex"]}
    cull(indoor)
    for ob in kit.OBJECTS:
        if ob["lit"]:
            bpy.data.objects.remove(ob)
    merged = {k: merge(v, k) for k, v in sets.items()}
    log({k: (len(v), len(merged[k].data.vertices), len(merged[k].data.polygons)) for k, v in sets.items()})

    # stand-ins that measure the light where the app draws copies of one thing
    spots, normals = [], []
    for m, size, shade in greenery.PLACES:
        axis = m[:3, 2] / np.linalg.norm(m[:3, 2])
        p = m[:3, 3] + m[:3, 2] * greenery.TWIG * .6
        spots.append(p)
        normals.append(axis)
    spots = np.array(spots)
    normals = np.array(normals)
    where = np.array(greenery.WHERE)
    tx, ty = props.TREE[:2]
    out = np.where((where == "tree")[:, None], np.stack([spots[:, 0] - tx, spots[:, 1] - ty, np.full(len(spots), .25)], 1), 0)
    out[where == "garland"] = np.stack([-np.sign(spots[where == "garland"][:, 0]), 0 * spots[where == "garland"][:, 0], 0 * spots[where == "garland"][:, 0]], 1)
    out[where == "wreath"] = (0, -1, 0)
    out[where == "door"] = (0, 1, 0)
    out[where == "stove"] = (-.7, -.4, .6)
    face = kit.unit(kit.unit(out) + normals * .35)
    probes = []
    for p, n in zip(spots + face * .02, face):
        T = kit.look(p, n)
        probes.append(np.stack([T[:3, 3] + T[:3, :2] @ np.array(q) * .012 for q in ((1, 0), (-.5, .866), (-.5, -.866))]))
    for b in greenery.BALLS:
        for n in ((0, 0, 1), (-1, 0, 0), (0, -1, 0), (.6, .6, -.5)):
            n = kit.unit(np.array(n, float))
            T = kit.look(np.array(b[:3]) + n * (b[3] + .004), n)
            probes.append(np.stack([T[:3, 3] + T[:3, :2] @ np.array(q) * .008 for q in ((1, 0), (-.5, .866), (-.5, -.866))]))
    probes = np.array(probes, np.float32)
    me = bpy.data.meshes.new("probes")
    me.from_pydata(probes.reshape(-1, 3).tolist(), [], np.arange(len(probes) * 3).reshape(-1, 3).tolist())
    probe = bpy.data.objects.new("probes", me)
    me.materials.append(kit.material("probe", "#888888"))
    bpy.context.scene.collection.objects.link(probe)
    probe.visible_shadow = probe.visible_diffuse = probe.visible_glossy = False
    outside_balls = bpy.data.objects.get("balls")

    # light map coordinates
    ob = merged["map"]
    ob.data.uv_layers.new(name="light")
    ob.data.uv_layers.active = ob.data.uv_layers["light"]
    activate(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=2.2 / SIZE, margin_method="ADD", area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv1 = np.empty(len(ob.data.loops) * 2, np.float32)
    ob.data.uv_layers["light"].data.foreach_get("uv", uv1)
    uv1 = uv1.reshape(-1, 2)
    log("unwrapped", uv1.min(0), uv1.max(0))

    # ---- indoors: everything outside waits behind the scenes
    merged["sea"].hide_render = True
    for o in bpy.context.scene.objects:
        if o.get("atlas") == "sea":
            o.hide_render = True
    maps, verts, spot = {}, {}, {}
    for g in ROOM:
        if outside_balls:
            outside_balls.hide_render = False
        maps[g] = bake_map(ob, g, SAMPLES * (2 if g in ("sea", "fire") else 1))
        verts[g] = bake_vertices(merged["vertex"], g, SAMPLES * 4)
        even_out(sets["vertex"], verts[g])
        if outside_balls:
            outside_balls.hide_render = True
        spot[g] = bake_vertices(probe, g, SAMPLES * 4).reshape(-1, 3, 3).mean(1)
        log("baked", g)
    guide = surface_guide(ob)
    lamps = denoise(maps["lamps"], guide)
    glow = denoise(np.stack([luminance(maps[g]) for g in ("tree", "sea", "fire")], 2), guide)
    save_map(lamps, "lamps")
    save_map(glow, "glow")

    # ---- outdoors
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            o.hide_render = o != merged["sea"]
    outside = {g: luminance(bake_vertices(merged["sea"], g, SAMPLES * 4)) for g in SEA}
    log("baked the village", {g: float(np.percentile(v, 99).round(2)) for g, v in outside.items()})

    # ---- write it all down
    blob = Bin()
    vertex_light = np.concatenate([bytes_of(verts["lamps"], ROOM_LIGHT), *[bytes_of(luminance(verts[g]), ROOM_LIGHT)[:, None] for g in ("tree", "sea", "fire")]], 1)
    vertex_light = np.append(vertex_light, np.zeros((len(vertex_light), 2), np.uint8), 1)
    sea_light = np.stack([bytes_of(outside["moon"], SEA_LIGHT), bytes_of(outside["village"], SEA_LIGHT)], 1)
    sea_light = np.append(sea_light, np.zeros((len(sea_light), 2), np.uint8), 1)
    groups = {}
    tinted = ("plain", "cloth", "cloth_soft", "shell_tint", "sea", "glow", "wet")
    for p in pieces:
        g = "static" if p["group"] in ("static", "tree") else p["group"]
        groups.setdefault((g, p["material"], p["lit"], p["atlas"]), []).append(p)
    meshes = []
    for (g, mat, lit, atlas), ps in sorted(groups.items()):
        origin = np.zeros(3) if g in ("static", "village") else ps[0]["at"]
        e = pack(ps, blob, origin, light=vertex_light if lit == "vertex" and atlas == "room" else sea_light if lit == "vertex" else None,
                 uv1=uv1 if lit == "map" else None, tinted=mat in tinted, precise=atlas == "sea")
        e.update(group=g, material=mat, lit=lit or None, outside=atlas == "sea", origin=[round(float(x), 5) for x in origin])
        meshes.append(e)
    log(len(meshes), "meshes,", sum(e["count"] for e in meshes), "vertices,", sum(e["index"][1] // 3 for e in meshes), "triangles")

    # copies: twigs and glass balls
    from mathutils import Matrix
    from scipy.spatial import cKDTree
    n = len(spots)
    near = cKDTree(spots).query(spots, 7)[1]
    twig_light = {g: spot[g][:n][near].mean(1) for g in ROOM}
    twigs = {}
    for w in ("tree", "garland", "wreath", "stove", "door"):
        ids = np.flatnonzero(where == w)
        rng = np.random.default_rng(4)
        ids = rng.permutation(ids)                    # so that a slower computer can simply draw fewer of them
        rows = []
        for i in ids:
            m, size, shade = greenery.PLACES[i]
            q = Matrix((m[:3, :3] / size).tolist()).to_quaternion()
            rows.append((*m[:3, 3], size, q.x, q.y, q.z, q.w))
        light = np.concatenate([bytes_of(twig_light["lamps"][ids], ROOM_LIGHT), *[bytes_of(luminance(twig_light[g][ids]), ROOM_LIGHT)[:, None] for g in ("tree", "sea", "fire")],
                                np.round(np.array([greenery.PLACES[i][2] for i in ids]) * 255).clip(0, 255).astype(np.uint8)[:, None], rng.integers(0, 255, (len(ids), 1), np.uint8)], 1)
        twigs[w] = {"count": len(ids), "place": blob.add(np.array(rows, np.float32)), "light": blob.add(light)}
    shapes = {}
    for name, shape in (("full", greenery.FULL), ("light", greenery.LIGHT)):
        v, f, nn, kind = greenery.twig(*shape)
        shapes[name] = {"count": len(v), "position": blob.add(v.astype(np.float32)), "normal": blob.add(nn.astype(np.float32)), "kind": blob.add(kind.astype(np.float32)), "index": [blob.add(f.astype(np.uint16)), int(f.size)]}
    ball_light = {g: spot[g][n:].reshape(-1, 4, 3).mean(1) for g in ROOM}
    balls = {"count": len(greenery.BALLS), "place": blob.add(np.array(greenery.BALLS, np.float32)), "colours": [c for c, _ in greenery.GLASS],
             "light": blob.add(np.concatenate([bytes_of(ball_light["lamps"], ROOM_LIGHT), *[bytes_of(luminance(ball_light[g]), ROOM_LIGHT)[:, None] for g in ("tree", "sea", "fire")], np.zeros((len(greenery.BALLS), 2), np.uint8)], 1))}
    r4 = lambda rows: [[round(float(x), 4) for x in row] for row in rows]
    doc = {"lightScale": ROOM_LIGHT, "seaLightScale": SEA_LIGHT, "meshes": meshes, "twigs": twigs, "twigShapes": shapes, "balls": balls, "bulbs": r4(greenery.BULBS),
           "instances": {k: r4(v) for k, v in sea.INSTANCES.items() if v}, "anchors": {**props.ANCHORS, **furniture.MARKS, **greenery.MARKS}, "marks": creatures.MARKS, "moon": lights.MOON.tolist(),
           "tree": props.TREE.tolist()}
    os.makedirs(OUT, exist_ok=True)
    raw = b"".join(blob.parts)
    zipped = gzip.compress(raw, 9, mtime=0)
    open(os.path.join(OUT, "room.bin.gz"), "wb").write(zipped)
    text = json.dumps(doc, separators=(",", ":"), default=lambda o: o.tolist() if hasattr(o, "tolist") else str(o))
    open(os.path.join(OUT, "room.json"), "w").write(text)
    log(f"room.bin.gz {len(zipped) / 1e6:.1f} MB ({len(raw) / 1e6:.1f} MB unzipped), room.json {len(text) / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
