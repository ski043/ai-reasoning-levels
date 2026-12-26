"""Turns the baked light (npy) and the panorama (exr) into small WebP files. encode.py <work dir>"""
import sys, os, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *; from PIL import Image
W = sys.argv[1]; PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'room'); os.makedirs(PUB + '/light', exist_ok=True); R = {}
def smooth(a):
    """Edge-preserving clean-up of the last bit of path-tracing noise."""
    a = a.astype(np.float32); m = a.mean(-1); near = np.stack([np.roll(m, (dy, dx), (0, 1)) for dy in range(-2, 3) for dx in range(-2, 3)])
    near[near <= 0] = np.inf; near.sort(0); n = np.isfinite(near).sum(0)   # lone bright pixels come down to their surroundings
    mid = np.where(n > 0, np.take_along_axis(near, np.maximum(n - 1, 0)[None] // 2, 0)[0], 0)
    del near; a *= np.where(m > mid * 1.35 + .002, (mid * 1.1 + .001) / np.maximum(m, 1e-6), 1)[..., None]; lum = np.log(a.mean(-1) + .02); out = np.zeros_like(a); wt = np.zeros(a.shape[:2] + (1,), np.float32)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            s = np.roll(a, (dy, dx), (0, 1)); l = np.roll(lum, (dy, dx), (0, 1)); w = (np.exp(-(l - lum) ** 2 / .06 - (dx * dx + dy * dy) / 3.5) * (s.sum(-1) > 0))[..., None]; out += s * w; wt += w
    return out / np.maximum(wt, 1e-6)
for a in ('shell', 'stuff', 'out'):
    for g in ('lamps', 'night', 'flash'):
        p = f'{W}/{a}_{g}.npy'
        if not os.path.exists(p): continue
        x = smooth(np.load(p)); r = float(np.percentile(x.max(-1), 99.8) * 1.15) + 1e-4; R[f'{a}_{g}'] = r
        if g == 'flash': x = np.repeat(x.mean(-1, keepdims=True), 3, -1)
        save_hdr(x, f'{PUB}/light/{a}_{g}.webp', r, 92)
for g in ('fire', 'rest', 'flash'):
    x = pixels(bpy.data.images.load(f'{W}/pano_{g}.exr'))[..., :3]; r = 6. if g != 'flash' else 1.5; R[f'pano_{g}'] = r; save_hdr(x, f'{PUB}/light/pano_{g}.webp', r, 98)
json.dump(R, open(PUB + '/light/ranges.json', 'w'), indent=1); print(R)
