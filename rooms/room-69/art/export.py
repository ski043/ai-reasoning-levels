"""Joins all parts, lays out their light map and writes the geometry for the browser."""
import json
import math
import time

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import shapes
import surfaces

UV_REPEATS = 16.0  # texture coordinates are stored as 0..16 repeats
FINE = 0.16  # parts smaller than this (radius in metres) are left out when the room is only a toy on the table


def corners(mesh, name, kind, width):
    data = np.empty(len(mesh.loops) * width, np.float32)
    getattr(mesh, kind)[name].data.foreach_get("uv" if kind == "uv_layers" else "color", data)
    return data.reshape(-1, width)


def mark(obj, index):
    """Writes the facts of a part onto its faces, so that they survive joining."""
    mesh = obj.data
    n = len(mesh.polygons)
    for name, value in (("mat", obj["mat"]), ("bone", obj["bone"]), ("part", index)):
        layer = mesh.attributes.new(name, "INT", "FACE")
        layer.data.foreach_set("value", np.full(n, value, np.int32))


def join(parts, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    parts[0].name = parts[0].data.name = name
    return parts[0]


def drop_hidden(obj, extra):
    """Deletes faces nobody can ever see: backs against walls, undersides on floors, insides of closed boxes.

    A face is hidden when every ray leaving it hits the back of another face or something right in front of it.
    Things that move are left alone, their undersides show once they fly.
    """
    started = time.time()
    mesh = obj.data
    vertices = [v.co.copy() for v in mesh.vertices]
    faces = [tuple(p.vertices) for p in mesh.polygons]
    base = len(vertices)
    for other in extra:
        vertices += [v.co.copy() for v in other.data.vertices]
        faces += [tuple(i + base for i in p.vertices) for p in other.data.polygons]
        base = len(vertices)
    tree = BVHTree.FromPolygons(vertices, faces)
    bone = np.empty(len(mesh.polygons), np.int32)
    mesh.attributes["bone"].data.foreach_get("value", bone)
    rng = np.random.default_rng(1)
    fan = [Vector(d) for d in ((0, 0, 1), (0.75, 0, 0.66), (-0.75, 0, 0.66), (0, 0.75, 0.66), (0, -0.75, 0.66), (0.55, 0.55, 0.35), (-0.55, 0.55, 0.35), (0.55, -0.55, 0.35), (-0.55, -0.55, 0.35))]
    hidden = []
    for polygon in mesh.polygons:
        if bone[polygon.index]:
            continue
        n = polygon.normal
        side = n.orthogonal().normalized()
        up = n.cross(side)
        spots = [polygon.center]
        if polygon.area > 0.002:
            ring = [vertices[i] for i in polygon.vertices]
            spots += [polygon.center.lerp(v, t) for v in ring for t in (0.5, 0.93)] if len(ring) < 9 else [polygon.center.lerp(v, 0.8) for v in ring[::3]]
            if polygon.area > 0.05:
                spots += [ring[a].lerp(ring[b], u).lerp(ring[c], v) for a, b, c, u, v in ((*rng.integers(0, len(ring), 3), *rng.random(2)) for _ in range(24))]
        seen = False
        for spot in spots:
            start = spot + n * 0.0004
            for d in fan:
                ray = side * d.x + up * d.y + n * d.z
                place, normal, face, distance = tree.ray_cast(start, ray)
                if face == polygon.index:  # a bent face can be in its own way
                    _, normal, _, distance = tree.ray_cast(place + ray * 0.0002, ray)
                if normal is None or (normal.dot(ray) < 0 and distance > 0.004):
                    seen = True
                    break
            if seen:
                break
        if not seen:
            hidden.append(polygon.index)
    mesh.polygons.foreach_set("select", np.isin(np.arange(len(mesh.polygons)), hidden))
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.select], context="FACES")
    bm.to_mesh(mesh)
    bm.free()
    print(f"dropped {len(hidden)} hidden faces in {time.time() - started:.1f} s")


def lay_out(obj, facts, margin):
    """Gives every surface its own place in the light map, sized by its density."""
    mesh = obj.data
    loops, faces = len(mesh.loops), len(mesh.polygons)
    part = np.empty(faces, np.int32)
    mesh.attributes["part"].data.foreach_get("value", part)
    total = np.empty(faces, np.int32)
    mesh.polygons.foreach_get("loop_total", total)
    face_of = np.repeat(np.arange(faces), total)
    vert = np.empty(loops, np.int32)
    mesh.loops.foreach_get("vertex_index", vert)
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)[vert]
    normal = np.empty(faces * 3, np.float32)
    mesh.polygons.foreach_get("normal", normal)
    normal = normal.reshape(-1, 3)
    axis = np.abs(normal).argmax(1)
    side = np.empty(faces, np.int32)
    mesh.attributes["side"].data.foreach_get("value", side)
    own = (facts["own"][part] | (side >= 0))[face_of]
    side = np.where(side >= 0, side, np.where(facts["own"][part], 0, axis * 2 + (normal[np.arange(faces), axis] > 0)))
    others = np.array([[1, 2], [0, 2], [0, 1]])[axis][face_of]
    flat = np.stack([co[np.arange(loops), others[:, 0]], co[np.arange(loops), others[:, 1]]], 1)
    uv = np.where(own[:, None], corners(mesh, "UVMap", "uv_layers", 2) / facts["grain"][part][face_of][:, None], flat)
    uv = uv * facts["density"][part][face_of][:, None]
    uv[:, 0] += part[face_of] * 60.0
    uv[:, 1] += side[face_of] * 60.0
    # faces that look at nothing but a point in the map (bristles) sit out the packing
    layer = mesh.uv_layers.new(name="light")
    layer.data.foreach_set("uv", uv.astype(np.float32).ravel())
    mesh.uv_layers.active = layer
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    started = time.time()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="CARDINAL", scale=True, margin_method="FRACTION", margin=margin, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    layer = mesh.uv_layers["light"]
    packed = np.empty(loops * 2, np.float32)
    layer.data.foreach_get("uv", packed)
    packed = packed.reshape(-1, 2)

    def area(p):
        start = np.empty(faces, np.int32)
        mesh.polygons.foreach_get("loop_start", start)
        q = np.roll(p, -1, 0).copy()
        q[start + total - 1] = p[start]
        return np.bincount(face_of, p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1], faces) / 2

    before, after = np.abs(area(uv.astype(np.float64))), np.abs(area(packed.astype(np.float64)))
    print(f"light map: {after.sum() * 100:.1f}% used, density 1 = {math.sqrt(after.sum() / before.sum()) * 4096:.0f} px per metre at 4096, packed in {time.time() - started:.1f} s")
    return uv, packed, part[face_of]


def gather(obj, light=None):
    """Triangles of a joined object as flat arrays, one row per corner."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    n = len(mesh.loop_triangles)
    tri = np.empty(n * 3, np.int32)
    mesh.loop_triangles.foreach_get("loops", tri)
    poly = np.empty(n, np.int32)
    mesh.loop_triangles.foreach_get("polygon_index", poly)
    poly = np.repeat(poly, 3)
    vert = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", vert)
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    normal = np.empty(len(mesh.loops) * 3, np.float32)
    mesh.corner_normals.foreach_get("vector", normal)
    to_web = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)
    face = {}
    for name in ("mat", "bone", "part"):
        face[name] = np.empty(len(mesh.polygons), np.int32)
        mesh.attributes[name].data.foreach_get("value", face[name])
    return {
        "position": to_web(co.reshape(-1, 3)[vert[tri]]),
        "normal": to_web(normal.reshape(-1, 3)[tri]),
        "uv": corners(mesh, "UVMap", "uv_layers", 2)[tri],
        "tint": corners(mesh, "tint", "color_attributes", 4)[tri, :3],
        "light": light[tri] if light is not None else np.zeros((n * 3, 2), np.float32),
        **{k: v[poly] for k, v in face.items()},
    }


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


WEIGHT = {"room": 0.95, "props": 1.15, "outside": 0.52, "balcony": 0.75, "garden": 0.6, "base": 1.0, "doll": 1.0}


def write(parts, folder, margin=0.0006):
    for k, obj in enumerate(parts):
        mark(obj, k)
    names = list(shapes.MATERIALS)
    count = len(parts)
    facts = {
        "own": np.array([o["own"] for o in parts], bool),
        "grain": np.array([o["grain"] for o in parts], np.float32),
        "density": np.array([o["density"] * WEIGHT[o["zone"]] for o in parts], np.float32),
    }
    layer = np.array([{"solid": 0, "glass": 1, "doll": 2, "proxy": 3}[o["layer"]] for o in parts])
    zones = ["room", "props", "outside", "balcony", "garden", "base", "doll"]
    zone = np.array([zones.index(o["zone"]) for o in parts])
    bristles = {k: o["lit_by"] for k, o in enumerate(parts) if "lit_by" in o}
    proxies = {o["proxy"]: k for k, o in enumerate(parts) if "proxy" in o}

    baked = join([o for k, o in enumerate(parts) if layer[k] in (0, 3) and k not in bristles], "world")
    brush = join([o for k, o in enumerate(parts) if k in bristles], "brush")
    glass = join([o for k, o in enumerate(parts) if layer[k] == 1], "glass")
    doll = join([o for k, o in enumerate(parts) if layer[k] == 2], "doll")
    drop_hidden(baked, [])
    raw, packed, owner = lay_out(baked, facts, margin)

    data = [gather(baked, packed), gather(brush), gather(glass), gather(doll)]
    # bristles take their light from the cone they belong to: find where each cone ended up in the map
    leaves = data[1]
    for k, name in bristles.items():
        cone = proxies[name]
        mine = owner == cone
        a = np.c_[raw[mine], np.ones(mine.sum())]
        fit, *_ = np.linalg.lstsq(a, packed[mine], rcond=None)
        span = raw[mine]
        lo, hi = span.min(0), span.max(0)
        rows = leaves["part"] == k
        u, v = leaves["uv"][rows].T
        spot = np.stack([lo[0] + (hi[0] - lo[0]) * (0.03 + 0.94 * u), lo[1] + (hi[1] - lo[1]) * (0.03 + 0.94 * v), np.ones(rows.sum())], 1)
        leaves["light"][rows] = spot @ fit
    rows = {k: np.concatenate([d[k] for d in data]) for k in data[0]}
    keep = layer[rows["part"]] != 3
    rows = {k: v[keep] for k, v in rows.items()}

    # texture coordinates in repeats of the material's surface, moved close to zero
    kinds = [surfaces.TABLE[n].get("kind") for n in names]
    size = np.array([1.0 if k in ("mural", "print", "glass", "window", "moon", "stars") or n == "rug" else surfaces.TABLE[n]["size"] for n, k in zip(names, kinds)], np.float32)
    shift = np.array([k not in ("mural", "print", "glass", "window", "moon", "stars") and n != "rug" for n, k in zip(names, kinds)])
    stars = np.array([k == "stars" for k in kinds])
    uv = rows["uv"] / size[rows["mat"]][:, None]
    uv[stars[rows["mat"]]] += 4
    low = np.full((count, 2), np.inf, np.float32)
    np.minimum.at(low, rows["part"], uv)
    uv -= np.where(shift[rows["mat"]][:, None], np.floor(low[rows["part"]]), 0)
    print("largest texture coordinate", float(uv.max()), "smallest", float(uv.min()))

    # which parts belong together in one draw call
    lo, hi = np.full((count, 3), np.inf), np.full((count, 3), -np.inf)
    np.minimum.at(lo, rows["part"], rows["position"])
    np.maximum.at(hi, rows["part"], rows["position"])
    gone = ~np.isfinite(lo[:, 0])  # parts of which every face was hidden
    lo[gone] = hi[gone] = 0
    middle, reach = (lo + hi) / 2, np.linalg.norm(hi - lo, axis=1) / 2
    fine = (reach < FINE) & (zone == 1)
    cell = np.where(zone == 1, (middle[:, 0] > 0) * 1 + (middle[:, 2] > 0) * 2, np.where(np.isin(zone, (2, 4)), (middle[:, 0] > 0) * 1 + (middle[:, 2] > 0.85) * 2, 0))
    tree = np.zeros(count, int)
    for n, k in enumerate(bristles):
        tree[k] = n + 1
    key = layer * 10_000_000 + zone * 1_000_000 + tree * 10_000 + fine * 1000 + cell.astype(int) * 10
    order_key = key[rows["part"]][::3].astype(np.int64)
    order = np.argsort(order_key, kind="stable")
    corner = (order[:, None] * 3 + np.arange(3)).ravel()
    rows = {k: v[corner] for k, v in rows.items()}
    order_key = order_key[order]

    # pack into small integers and share equal corners
    origin, extent = rows["position"].min(0), rows["position"].max(0) - rows["position"].min(0)
    place = np.round((rows["position"] - origin) / extent * 65535).astype(np.uint16)
    n = rows["normal"] / np.maximum(np.linalg.norm(rows["normal"], axis=1, keepdims=True), 1e-9)
    table = np.zeros(len(place), dtype=[("position", "<u2", 3), ("bone", "<u2"), ("normal", "i1", 3), ("free", "i1"), ("tint", "u1", 3), ("mat", "u1"), ("uv", "<u2", 2), ("light", "<u2", 2)])
    table["position"], table["bone"] = place, rows["bone"]
    table["normal"] = np.round(n * 127)
    table["tint"], table["mat"] = np.round(to_srgb(rows["tint"]) * 255), rows["mat"]
    table["uv"] = np.clip(np.round(uv[corner] / UV_REPEATS * 65535), 0, 65535)
    table["light"] = np.clip(np.round(rows["light"] * 65535), 0, 65535)
    unique, first, index = np.unique(table.view(np.dtype((np.void, table.dtype.itemsize))).ravel(), return_index=True, return_inverse=True)
    # number the vertices in the order in which they are drawn
    rank = np.argsort(np.argsort(first, kind="stable"), kind="stable")
    index = rank[index.ravel()].astype(np.uint32)
    table = table[np.sort(first)]

    chunks = []
    edges = np.flatnonzero(np.r_[True, order_key[1:] != order_key[:-1], True])
    inverse = {v: k for k, v in {"solid": 0, "glass": 1, "doll": 2}.items()}
    for a, b in zip(edges[:-1], edges[1:]):
        p = rows["position"][a * 3:b * 3]
        c = (p.min(0) + p.max(0)) / 2
        k = int(order_key[a])
        chunks.append({"layer": inverse[k // 10_000_000], "zone": zones[k // 1_000_000 % 10], "fine": bool(k // 1000 % 10), "tree": k // 10_000 % 100,
                       "first": int(a * 3), "count": int((b - a) * 3), "center": np.round(c, 3).tolist(), "radius": round(float(np.linalg.norm(p - c, axis=1).max()), 3)})

    bones = []
    for k, bone in enumerate(shapes.BONES):
        mine = np.array([o["bone"] == k for o in FACTS])
        entry = {**bone}
        if mine.any() and k:
            a, b = lo[mine].min(0), hi[mine].max(0)
            entry["pivot"] = [round(float(v), 4) for v in (bone["pivot"] if bone["pivot"] is not None else (a + b) / 2)]
            entry["low"], entry["high"] = np.round(a, 3).tolist(), np.round(b, 3).tolist()
        else:
            entry["pivot"] = [float(v) for v in (bone["pivot"] or (0, 0, 0))]
        bones.append(entry)

    blocks, offset, blob = {}, 0, b""
    for name in table.dtype.names:
        if name in ("bone", "free", "mat"):
            continue
        pair = {"position": ["position", "bone"], "normal": ["normal", "free"], "tint": ["tint", "mat"]}.get(name, [name])
        part_table = np.empty(len(table), dtype=[(q, table.dtype[q]) for q in pair])
        for q in pair:
            part_table[q] = table[q]
        raw_bytes = part_table.tobytes()
        blocks[name] = offset
        offset += len(raw_bytes)
        blob += raw_bytes
    blocks["index"] = offset
    blob += index.tobytes()
    (folder / "world.bin").write_bytes(blob)
    about = {"vertices": len(table), "indices": len(index), "blocks": blocks, "origin": origin.tolist(), "extent": extent.tolist(), "uvRepeats": UV_REPEATS,
             "materials": [{"name": n, **surfaces.TABLE[n]} for n in names], "chunks": chunks, "bones": bones}
    print(f"{len(table)} vertices, {len(index) // 3} triangles, {len(chunks)} chunks, {len(bones)} bones, {len(blob) / 1e6:.1f} MB")
    return about, baked, brush, glass, doll


FACTS = []
