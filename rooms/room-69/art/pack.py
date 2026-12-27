"""Turns the results of the art pipeline into small files for the browser.

    python pack.py --world DIR --bake DIR --tex DIR --mural FILE --out public/world [--only light,surfaces,mural,geometry]
"""
import argparse
import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

Image.MAX_IMAGE_PIXELS = None
args = argparse.ArgumentParser()
args.add_argument("--world", type=Path)
args.add_argument("--bake", type=Path)
args.add_argument("--tex", type=Path)
args.add_argument("--mural", type=Path)
args.add_argument("--out", type=Path)
args.add_argument("--only", default="light,surfaces,mural,geometry")
args.add_argument("--speed", type=int, default=4)
args = args.parse_args()
steps = args.only.split(",")
args.out.mkdir(parents=True, exist_ok=True)


def save(image, name, quality):
    image.save(args.out / name, "AVIF", quality=quality, subsampling="4:4:4", speed=args.speed)
    print(f"{name}: {(args.out / name).stat().st_size / 1e3:.0f} kB")


def light():
    """Three pictures: the lamps in colour; fire, cool glow and warm lights; fireworks and nearness of corners.

    Values are stored as the cube root of value / scale, which keeps the dark parts smooth.
    """
    load = lambda name: np.maximum(np.load(args.bake / f"{name}.npy").astype(np.float32), 0)
    gray = lambda name: load(name).mean(2)
    shade = gray("shade")
    groups = {
        "light-lamps": load("lamps"),
        "light-glow": np.stack([gray("fire"), gray("cool"), gray("warm")], 2),
        "light-rest": np.stack([gray("flash"), shade, np.zeros_like(shade)], 2),
    }
    rng = np.random.default_rng(0)
    scales = {}
    jobs = []
    for name, values in groups.items():
        scale = [max(float(np.percentile(values[..., k][shade > 0], 99.7)), 1e-4) * 1.3 for k in range(3)]
        if name == "light-rest":
            scale[1] = scale[2] = 1.0
        scales[name] = scale
        coded = np.cbrt(np.clip(values / np.array(scale, np.float32), 0, 1)) * 255 + rng.uniform(-0.5, 0.5, values.shape)
        jobs.append((Image.fromarray(np.clip(np.round(coded), 0, 255).astype(np.uint8)), f"{name}.avif", 88))
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda job: save(*job), jobs))
    (args.out / "light.json").write_text(json.dumps(scales))


def surfaces():
    table = json.loads((Path(__file__).parent / "materials.json").read_text())
    names = sorted({m["surface"] for m in table.values()})
    jobs = [(Image.open(args.tex / f"{n}.{kind}.png").convert("RGB"), f"{n}.{kind}.avif", q) for n in names for kind, q in (("color", 82), ("relief", 86))]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda job: save(*job), jobs))


def mural():
    save(Image.open(args.mural).convert("RGB"), "mural.avif", 84)


def coarse(position, index, chunks, cell=0.03):
    """A second, much shorter list of triangles for when the room is only a toy on the table.

    All corners in one little cell move to the one closest to their middle. Every smooth surface keeps its own
    corner there, so light and colour stay right, and no new corners are needed.
    """
    n = len(position)
    edges = np.concatenate([index[:, [0, 1]], index[:, [1, 2]]])
    _, surface = connected_components(coo_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])), shape=(n, n)), directed=False)
    grid = np.floor(position / cell + 0.5).astype(np.int64) + 5000
    _, home = np.unique(grid @ np.array([1 << 40, 1 << 20, 1]), return_inverse=True)
    middle = np.stack([np.bincount(home, position[:, k]) for k in range(3)], 1) / np.bincount(home)[:, None]
    order = np.lexsort([np.linalg.norm(position - middle[home], axis=1)])
    # snap the middle itself to the nearest corner, so that neighbours agree on it
    _, first = np.unique(home[order], return_index=True)
    middle = position[order][first]
    order = np.lexsort([np.linalg.norm(position - middle[home], axis=1)])
    _, first, own = np.unique((home.astype(np.int64) << 32 | surface)[order], return_index=True, return_inverse=True)
    stand_in = np.empty(n, np.int64)
    stand_in[order] = order[first][own]
    lists, start = [], len(index)
    for chunk in chunks:
        if chunk["tree"] or chunk["layer"] == "glass":
            continue
        a, b = chunk["first"] // 3, (chunk["first"] + chunk["count"]) // 3
        cells, corners = home[index[a:b]], stand_in[index[a:b]]
        real = (cells[:, 0] != cells[:, 1]) & (cells[:, 1] != cells[:, 2]) & (cells[:, 0] != cells[:, 2])
        kept = np.unique(corners[real], axis=0) if real.any() else corners[:0]
        chunk["coarse"] = [int(start * 3), int(len(kept) * 3)]
        lists.append(kept)
        start += len(kept)
    print(f"coarse version: {start - len(index)} of {len(index)} triangles")
    return np.concatenate([index, *lists]).astype("<u4")


def geometry():
    """Differences between neighbours, split into byte planes, compress three times better than raw numbers."""
    about = json.loads((args.world / "world.json").read_text())
    blob = (args.world / "world.bin").read_bytes()
    n = about["vertices"]
    kinds = {"position": ("<u2", 4), "normal": ("u1", 4), "tint": ("u1", 4), "uv": ("<u2", 2), "light": ("<u2", 2)}
    out, blocks = bytearray(), {}

    def planes(column):
        change = np.diff(column, prepend=column.dtype.type(0))
        width = column.dtype.itemsize
        raw = change.view(np.uint8).reshape(-1, width)
        for k in range(width):
            out.extend(raw[:, k].tobytes())

    for name, (kind, width) in kinds.items():
        blocks[name] = len(out)
        data = np.frombuffer(blob, kind, n * width, about["blocks"][name]).reshape(-1, width)
        for k in range(width):
            planes(np.ascontiguousarray(data[:, k]))
    position = np.frombuffer(blob, "<u2", n * 4, about["blocks"]["position"]).reshape(-1, 4)[:, :3] / 65535 * about["extent"] + about["origin"]
    index = np.frombuffer(blob, "<u4", about["indices"], about["blocks"]["index"]).reshape(-1, 3)
    index = coarse(position, index, about["chunks"]).ravel()
    about["indices"] = len(index)
    blocks["index"] = len(out)
    planes(index.copy())
    about["blocks"] = blocks
    packed = gzip.compress(bytes(out), 9, mtime=0)
    (args.out / "world.bin").write_bytes(packed)
    (args.out / "world.json").write_text(json.dumps(about, separators=(",", ":")))
    print(f"world.bin: {len(blob) / 1e6:.1f} MB became {len(packed) / 1e6:.1f} MB")


for step in steps:
    {"light": light, "surfaces": surfaces, "mural": mural, "geometry": geometry}[step]()
