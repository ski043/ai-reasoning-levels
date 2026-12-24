"""Paints the moon (equirectangular) used by the lamp and by the sky."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import bpy
from mathutils import noise, Vector
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "room")
W, H = 2048, 1024
rng = np.random.default_rng(7)
lon = (np.arange(W) + .5) / W * 2 * np.pi - np.pi; lat = np.pi / 2 - (np.arange(H) + .5) / H * np.pi
P = np.stack([np.cos(lat)[:, None] * np.sin(lon), np.repeat(np.sin(lat)[:, None], W, 1), np.cos(lat)[:, None] * np.cos(lon)], -1).astype(np.float32)
def fbm(freq, seed, octs=5, small=(256, 128)):
    w, h = small; w *= 2; h *= 2
    lo = (np.arange(w) + .5) / w * 2 * np.pi - np.pi; la = np.pi / 2 - (np.arange(h) + .5) / h * np.pi
    a = np.empty((h, w), np.float32)
    for j in range(h):
        for i in range(w):
            v = Vector((np.cos(la[j]) * np.sin(lo[i]) * freq + seed, np.sin(la[j]) * freq, np.cos(la[j]) * np.cos(lo[i]) * freq)); a[j, i] = noise.fractal(v, 1.0, 2.0, octs)
    return np.asarray(Image.fromarray(a).resize((W, H), Image.BICUBIC))
maria = np.clip((fbm(1.35, 3.1, 4, (128, 64)) + 0.08) * 3.2, 0, 1)
base = 0.80 - 0.36 * maria + 0.13 * fbm(9, 11.0, 6) + 0.05 * rng.standard_normal((H, W)).astype(np.float32) * 0.35
def crater(r, rays=False):
    global base
    c = rng.standard_normal(3); c /= np.linalg.norm(c); c = c.astype(np.float32)
    j = np.arcsin(c[1]); reach = r * (9 if rays else 1.7)
    j0, j1 = [int(np.clip((np.pi / 2 - a) / np.pi * H, 0, H)) for a in (j + reach, j - reach)]
    Q = P[j0:max(j1, j0 + 1)]; d = np.arccos(np.clip(Q @ c, -1, 1)) / r
    f = np.where(d < 1, -0.13 * (1 - d ** 4), 0) + 0.2 * np.exp(-((d - 1.0) / 0.13) ** 2) + 0.05 * np.exp(-((d - 1.35) / 0.3) ** 2)
    if rays:
        t = np.cross(c, [0.3, 1, 0.1]); t /= np.linalg.norm(t); b = np.cross(c, t); a = np.arctan2(Q @ b.astype(np.float32), Q @ t.astype(np.float32))
        f = f + 0.2 * np.clip(np.sin(a * 11 + 3 * np.sin(a * 3)), 0, 1) ** 2 * np.exp(-d / 3.2) * (d > 1)
    base[j0:max(j1, j0 + 1)] += f * (0.7 if r < .03 else 1)
for _ in range(900): crater(0.006 + 0.012 * rng.random() ** 2)
for _ in range(130): crater(0.02 + 0.035 * rng.random() ** 2)
for _ in range(12): crater(0.05 + 0.05 * rng.random())
for _ in range(5): crater(0.03 + 0.015 * rng.random(), True)
g = np.clip(base, 0.05, 1.05); g = (np.clip(g, 0, 1) ** 1.15 * 255).astype(np.uint8)
Image.fromarray(np.dstack([g, (g * 0.985).astype(np.uint8), (g * 0.95).astype(np.uint8)])).save(os.path.join(OUT, "moon.jpg"), quality=90)
