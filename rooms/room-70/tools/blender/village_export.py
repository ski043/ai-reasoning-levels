"""Writes the baked village for the page: village-raw.glb, village.json and WebP textures."""
from __future__ import annotations

import json
import pickle
import struct
from pathlib import Path

import numpy as np
from PIL import Image

import village_layout as layout
import village_textures
import village_trees

UV_REPEATS = 32  # tiling UVs are stored as 0..1 = 0..32 repeats
LAYERS = 15


class Glb:
    """Just enough of glTF for static meshes with custom attributes."""

    KINDS = {np.float32: 5126, np.uint8: 5121, np.uint16: 5123, np.uint32: 5125}

    def __init__(self):
        self.blob = bytearray()
        self.json = dict(asset=dict(version="2.0", generator="village.py"), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], accessors=[], bufferViews=[], buffers=[])

    def accessor(self, array, target, normalised=False):
        array = np.ascontiguousarray(array)
        self.json["bufferViews"].append(dict(buffer=0, byteOffset=len(self.blob), byteLength=array.nbytes, target=target))
        self.blob += array.tobytes() + b"\0" * (-array.nbytes % 4)
        flat = array.reshape(len(array), -1)
        entry = dict(bufferView=len(self.json["bufferViews"]) - 1, componentType=self.KINDS[array.dtype.type], count=len(array), type={1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}[flat.shape[1]])
        if normalised:
            entry["normalized"] = True
        if array.dtype == np.float32:
            entry["min"], entry["max"] = flat.min(0).tolist(), flat.max(0).tolist()
        self.json["accessors"].append(entry)
        return len(self.json["accessors"]) - 1

    def add(self, name, index, **attributes):
        """Attributes: float arrays stay floats; (array, "u8") and (array, "u16") are stored as normalised integers."""
        stored = {}
        for key, value in attributes.items():
            if isinstance(value, tuple):
                value, kind = value
                top, dtype = {"u8": (255, np.uint8), "u16": (65535, np.uint16)}[kind]
                stored[key] = self.accessor(np.round(np.clip(value, 0, 1) * top).astype(dtype), 34962, True)
            else:
                stored[key] = self.accessor(np.asarray(value, np.float32), 34962)
        self.json["meshes"].append(dict(name=name, primitives=[dict(attributes=stored, indices=self.accessor(index.astype(np.uint32).ravel(), 34963))]))
        self.json["nodes"].append(dict(name=name, mesh=len(self.json["meshes"]) - 1))
        self.json["scenes"][0]["nodes"].append(len(self.json["nodes"]) - 1)

    def save(self, path: Path):
        self.json["buffers"] = [dict(byteLength=len(self.blob))]
        text = json.dumps(self.json, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(text) + 8 + len(self.blob)))
            f.write(struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(self.blob), b"BIN\0") + self.blob)


def tiling(uv, index):
    """Moves the UVs of every connected piece into 0..UV_REPEATS."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    edges = np.concatenate([index[:, [0, 1]], index[:, [1, 2]]])
    piece = connected_components(coo_matrix((np.ones(len(edges)), edges.T), shape=(len(uv), len(uv))), directed=False)[1]
    low = np.full((piece.max() + 1, 2), np.inf)
    np.minimum.at(low, piece, uv)
    return np.round((uv - np.floor(low)[piece]) / UV_REPEATS * 16384) / 16384  # coarse steps compress better


def encode(value, name, out: Path, quality):
    """Light maps are stored as code = (value / range) ^ (1/3)."""
    value = np.maximum(value.astype(np.float32), 0)
    top = min(float(np.percentile(value.max(-1), 99.985)), 4.0)
    code = np.clip(value / top, 0, 1) ** (1 / 3)
    path = out / f"village-{name}.avif"
    # AVIF keeps the colour at full resolution; with halved colour, neighbouring charts would stain each other.
    Image.fromarray(np.round(code * 255).astype(np.uint8)).save(path, quality=quality, subsampling="4:4:4", speed=3)
    print(f"{path.name}: range {top:.3f}, mean {value.mean():.4f}, {path.stat().st_size // 1024} KB")
    return round(top, 4)


def ground_map(work: Path, out: Path):
    maps = np.load(work / "ground.npz")
    height = np.where(maps["water"] > -0.6, np.maximum(maps["height"], layout.ICE_Y), maps["height"])
    texel = 2 * layout.Ground.HALF / len(height)
    dz, dx = np.gradient(height, texel)
    length = np.sqrt(dx ** 2 + dz ** 2 + 1)
    ground = np.stack([-dx / length * 0.5 + 0.5, -dz / length * 0.5 + 0.5, maps["wear"]], -1)
    path = out / "village-ground.webp"
    Image.fromarray(np.round(np.clip(ground, 0, 1) * 255).astype(np.uint8)).save(path, quality=84, method=6)
    print(path.name, path.stat().st_size // 1024, "KB")


def launch_points():
    top = lambda x, z, h: [x, round(layout.GROUND_Y + h, 2), z]
    return [top(layout.SQUARE[0] - 1.6, layout.SQUARE[1] + 2.2, 0.4), top(-7.6, -31.5, 0.6), top(layout.POND[0] - 4.2, layout.POND[1] - 4.4, 0.3), top(0.6, -37.2, 0.4),
            top(22.6, -24.0, 0.6), top(-23.4, -21.6, 0.6), [-9.6, 8.0, -1.9], [9.6, 8.0, -1.9]]


def export(work: Path, out: Path):
    out.mkdir(parents=True, exist_ok=True)
    data = pickle.load(open(work / "village.pickle", "rb"))
    village_textures.main(out)
    village_trees.bristle_texture(out / "village-bristles.webp")
    village_trees.fur_texture(out / "village-fur.webp")
    ground_map(work, out)

    glb = Glb()
    glb.add("ground", data["ground"][1], POSITION=data["ground"][0])
    glb.add("ice", data["ice"][1], POSITION=data["ice"][0])
    for name in ("village", "hotel"):
        m, light_uv = data["groups"][name]
        glb.add(name, m.index, POSITION=m.position, NORMAL=m.normal, TEXCOORD_0=(tiling(m.uv, m.index), "u16"), TEXCOORD_1=(light_uv, "u16"),
                _TINT=(np.column_stack([m.tint, m.layer / LAYERS]), "u8"))
    m = data["movers"]
    shade = np.load(work / "bake-movers-sky.npy").astype(float)
    glb.add("movers", m.index, POSITION=m.position, NORMAL=m.normal, TEXCOORD_0=(tiling(m.uv, m.index), "u16"), _TINT=(np.column_stack([m.tint, m.layer / LAYERS]), "u8"),
            _PART=(np.column_stack([m.part / 255, np.clip(shade, 0, 1), 0 * shade, 0 * shade]), "u8"))
    for i, m in enumerate(village_trees.brush(size) for size in range(4)):
        glb.add(f"brush{i}", m.index, POSITION=m.position, NORMAL=m.normal, TEXCOORD_0=(m.uv / UV_REPEATS, "u16"), _KIND=(np.column_stack([m.layer / 255, m.part, 0 * m.part, 0 * m.part]), "u8"))
    glb.save(work / "village-raw.glb")

    ranges = {}
    for name in ("ground", "village", "hotel", "trees"):
        for light in ("lamps", "sky"):
            ranges[f"{name}-{light}"] = encode(np.load(work / f"bake-{name}-{light}.npy"), f"{name}-{light}", out, 64 if light == "lamps" else 60)
    table = lambda rows: [[round(float(v), 3) for v in row] for row in rows]
    detail = np.asarray(Image.open(out / "village-detail.webp").convert("RGB"), float) / 255
    layers = detail.reshape(-1, detail.shape[1], detail.shape[1], 3) ** 2.2
    info = dict(
        ranges=ranges, detailGain=[round(float(1 / layer.mean()), 3) for layer in layers], uvRepeats=UV_REPEATS,
        treeTiles=8, trees=table([t["x"], t["y"], t["z"], t["height"], t["turn"], t["frost"], t["hue"], t["size"], t["tile"]] for t in data["trees"]),
        strings=table(data["strings"]), smoke=table(data["smoke"]), halos=table(data["halos"]), launchPoints=table(launch_points()),
        pond=list(layout.POND), iceY=layout.ICE_Y, track=[layout.TRACK_RADIUS, round(layout.TRACK_Y + 0.07, 3)], tunnel=list(layout.TUNNEL))
    (out / "village.json").write_text(json.dumps(info, separators=(",", ":")))
    print("village-raw.glb", (work / "village-raw.glb").stat().st_size // 1024, "KB")
