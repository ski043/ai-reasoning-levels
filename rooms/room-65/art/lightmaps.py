"""Denoises and packs the raw bakes. Run: BAKE_DIR=... python art/lightmaps.py"""
import json, os
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT, WORK = os.path.join(HERE, "..", "public", "room"), os.environ.get("BAKE_DIR", os.path.join(HERE, "work"))


def denoise(img, radius=2, sigma=0.10):
    """Bilateral filter on perceptual values, so contact shadows and island edges stay put."""
    p = np.sqrt(np.maximum(img, 0))
    lum = p.mean(-1)
    total, weight = np.zeros_like(p), np.zeros_like(lum)
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            q, l = np.roll(p, (dy, dx), (0, 1)), np.roll(lum, (dy, dx), (0, 1))
            w = np.exp(-(dx * dx + dy * dy) / (radius * radius * 0.9)) * np.exp(-(((l - lum) / (sigma * (lum + 0.05))) ** 2) / 2) * (l > 0)
            total += q * w[..., None]
            weight += w
    return (total / np.maximum(weight, 1e-6)[..., None]) ** 2


scales = {}
load = lambda n, k: np.nan_to_num(np.load(f"{WORK}/{n}_{k}.npy").astype(np.float32))
for k in "ab":
    lamps = denoise(load("lamps", k))
    s = float(np.percentile(lamps[lamps > 0], 99.7))
    scales[f"lamps_{k}"] = [s, s, s]
    enc = np.sqrt(np.clip(lamps / s, 0, 1)) * 255 + np.random.default_rng(1).uniform(0, 1, lamps.shape)
    Image.fromarray(np.clip(enc, 0, 255).astype(np.uint8)).save(f"{OUT}/lamps_{k}.webp", quality=93, method=6)
    ch, sc = [], []
    for n in ("moon", "sky", "ember"):
        a = denoise(load(n, k)).mean(-1)
        s = float(np.percentile(a[a > 1e-5], 99.7))
        sc.append(s)
        ch.append(np.sqrt(np.clip(a / s, 0, 1)) * 255 + 0.5)
    scales[f"night_{k}"] = sc
    Image.fromarray(np.clip(np.stack(ch, -1), 0, 255).astype(np.uint8)).save(f"{OUT}/night_{k}.webp", lossless=True, method=4)
json.dump(scales, open(f"{OUT}/lightmaps.json", "w"))
print(scales)
