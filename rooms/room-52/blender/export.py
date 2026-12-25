"""Writes the scene as compact typed arrays (room.bin) plus a manifest
(room.json), and the lightmaps as WebP. The engine reads exactly this."""

import json
import math
import os

import bpy
import numpy as np
from PIL import Image

import geo
import materials
from bake import GROUPS
from interior import ANCHORS

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "room")


def corners(obj):
    """Per-triangle-corner arrays for one object."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    n = len(mesh.loop_triangles)
    loops = np.empty(n * 3, np.int32)
    mesh.loop_triangles.foreach_get("loops", loops)
    vert_of_loop = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", vert_of_loop)
    verts = vert_of_loop[loops]

    pos = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", pos)
    nrm = np.empty(len(mesh.loops) * 3, np.float32)
    mesh.corner_normals.foreach_get("vector", nrm)

    def uv(name):
        layer = mesh.uv_layers.get(name)
        if layer is None:
            return None
        data = np.empty(len(mesh.loops) * 2, np.float32)
        layer.uv.foreach_get("vector", data)
        return data.reshape(-1, 2)[loops]

    out = {
        "position": pos.reshape(-1, 3)[verts],
        "normal": nrm.reshape(-1, 3)[loops],
        "uv": uv("uv0"),
    }
    if obj["bake"] == "map":
        out["uv2"] = uv("uv1")
    tint = mesh.color_attributes.get("tint")
    if tint is not None:
        data = np.empty(len(tint.data) * 4, np.float32)
        tint.data.foreach_get("color", data)
        data = data.reshape(-1, 4)[:, :3]
        out["tint"] = data[loops] if tint.domain == "CORNER" else data[verts]
    if obj["bake"] == "vertex":
        for i, group in enumerate(GROUPS):
            attr = mesh.color_attributes[f"b_{group}"]
            data = np.empty(len(attr.data) * 4, np.float32)
            attr.data.foreach_get("color", data)
            out[f"light{i}"] = data.reshape(-1, 4)[:, :3][verts]
    return out


def write(maps, encode_quality=93):
    os.makedirs(OUT, exist_ok=True)
    buckets = {}
    for obj in geo.OBJECTS:
        key = (obj["group"], obj["mat"], obj["bake"], obj["atlas"])
        buckets.setdefault(key, []).append(corners(obj))

    # one scale per atlas and group for the per-vertex light
    vertex_scale = {}
    for atlas in ("int", "ext"):
        for i in range(3):
            values = [c[f"light{i}"] for (g, m, b, a), parts in buckets.items() if b == "vertex" and a == atlas for c in parts]
            if values:
                v = np.concatenate(values)
                vertex_scale[f"{atlas}{i}"] = float(max(0.05, np.percentile(v.max(axis=1), 99.6)))

    blob = bytearray()

    def push(array):
        while len(blob) % 4:
            blob.append(0)
        offset = len(blob)
        blob.extend(array.tobytes())
        return offset

    meshes = []
    totals = [0, 0]
    for (group, mat, bake, atlas), parts in sorted(buckets.items()):
        names = [k for k in parts[0]]
        for p in parts[1:]:
            names = [k for k in names if k in p]
        if any("tint" in p for p in parts) and "tint" not in names:
            for p in parts:
                p.setdefault("tint", np.ones((len(p["position"]), 3), np.float32))
            names.append("tint")
        joined = {k: np.concatenate([p[k] for p in parts]) for k in names}

        centre = (joined["position"].max(axis=0) + joined["position"].min(axis=0)) / 2
        scale = float(np.abs(joined["position"] - centre).max()) or 1.0
        encoded = {"position": np.round((joined["position"] - centre) / scale * 32767).astype(np.int16)}
        normal = np.zeros((len(joined["position"]), 4), np.int8)
        normal[:, :3] = np.round(np.clip(joined["normal"], -1, 1) * 127).astype(np.int8)
        encoded["normal"] = normal
        encoded["uv"] = np.round(joined["uv"] * 4096).astype(np.int32)
        if "uv2" in joined:
            encoded["uv2"] = np.round(np.clip(joined["uv2"], 0, 1) * 65535).astype(np.uint16)
        for k in names:
            if k == "tint" or k.startswith("light"):
                top = 1.0 if k == "tint" else vertex_scale[f"{atlas}{k[-1]}"]
                rgba = np.zeros((len(joined[k]), 4), np.uint8)
                rgba[:, :3] = np.round(np.sqrt(np.clip(joined[k] / top, 0, 1)) * 255).astype(np.uint8)
                encoded[k] = rgba

        # share identical corners
        columns = [encoded[k].reshape(len(joined["position"]), -1) for k in encoded]
        raw = np.concatenate([c.view(np.uint8).reshape(len(c), -1) for c in columns], axis=1)
        void = np.ascontiguousarray(raw).view(np.dtype((np.void, raw.shape[1])))
        _, first, inverse = np.unique(void, return_index=True, return_inverse=True)
        order = np.argsort(first)            # keep the original order for locality
        remap = np.empty_like(order)
        remap[order] = np.arange(len(order))
        index = remap[inverse.reshape(-1)]
        keep = first[order]
        count = len(keep)
        entry = {"group": group, "mat": mat, "bake": bake, "atlas": atlas, "count": int(count),
                 "indices": int(len(index)), "centre": [float(c) for c in centre], "scale": scale, "attrs": {}}
        for k, data in encoded.items():
            data = data[keep]
            if k == "uv":
                data = data.astype(np.float32) / 4096
            entry["attrs"][k] = push(data)
        entry["index"] = push(index.astype(np.uint16 if count < 65536 else np.uint32))
        entry["wide"] = bool(count >= 65536)
        meshes.append(entry)
        totals[0] += count
        totals[1] += len(index) // 3

    map_scale = {}
    for atlas, groups in maps.items():
        for i, group in enumerate(GROUPS):
            rgb = groups[group]
            lit = rgb.max(axis=2)
            top = float(max(0.05, np.percentile(lit[lit > 1e-5], 99.7))) if (lit > 1e-5).any() else 1.0
            map_scale[f"{atlas}{i}"] = top
            data = (np.clip(rgb / top, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)
            # Blender stores rows bottom-up; keep them so, the engine does not flip.
            Image.fromarray(data, "RGB").save(os.path.join(OUT, f"lm_{atlas}_{group}.webp"), "WEBP",
                                              quality=encode_quality, method=6)

    manifest = {"meshes": meshes, "materials": materials.export_table(), "anchors": ANCHORS,
                "mapScale": map_scale, "vertexScale": vertex_scale}
    with open(os.path.join(OUT, "room.bin"), "wb") as f:
        f.write(bytes(blob))
    with open(os.path.join(OUT, "room.json"), "w") as f:
        json.dump(manifest, f, separators=(",", ":"))
    print(f"exported {len(meshes)} meshes, {totals[0]} vertices, {totals[1]} triangles, {len(blob) / 1e6:.1f} MB")
