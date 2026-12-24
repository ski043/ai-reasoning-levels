"""Periodic noise. Everything here tiles by construction, because it is made on a torus."""
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree


def grid(n, m=None):
    """u runs along x (columns), v along y (rows), both 0..1."""
    m = m or n
    v, u = np.mgrid[0:m, 0:n].astype(np.float32)
    return (u + 0.5) / n, (v + 0.5) / m


def norm(x, lo=0.0, hi=100.0):
    a, b = np.percentile(x, [lo, hi])
    return np.clip((x - a) / max(b - a, 1e-9), 0, 1).astype(np.float32)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    """Blends numbers, maps, colours or coloured images; `t` may be a number or a map."""
    a, b, t = np.asarray(a), np.asarray(b), np.asarray(t)
    coloured = max(a.ndim, b.ndim) == 3 or 1 in (a.ndim, b.ndim)
    if t.ndim == 2 and coloured:
        t = t[..., None]
    return a * (1 - t) + b * t


def fractal(n, seed, beta=1.8, lo=1.0, hi=None, stretch=(1.0, 1.0), m=None):
    """Noise with a 1/f^beta spectrum between `lo` and `hi` cycles per tile.

    `stretch` lengthens features along (u, v): (8, 1) gives long streaks along u.
    """
    m = m or n
    rng = np.random.default_rng(seed)
    white = np.fft.rfft2(rng.standard_normal((m, n)))
    fu = np.fft.rfftfreq(n, 1 / n)[None, :] * stretch[0]
    fv = np.fft.fftfreq(m, 1 / m)[:, None] * stretch[1]
    f = np.sqrt(fu**2 + fv**2)
    hi = hi or n
    amp = np.where((f >= lo) & (f <= hi), 1 / np.maximum(f, 1e-6) ** (beta / 2 + 0.5), 0)
    amp[0, 0] = 0
    x = np.fft.irfft2(white * amp, s=(m, n))
    return norm(x, 0.2, 99.8)


def warp(img, du, dv):
    """Samples `img` at a displaced position (in tiles), wrapping around."""
    m, n = img.shape[:2]
    v, u = np.mgrid[0:m, 0:n].astype(np.float32)
    coords = [v + dv * m, u + du * n]
    if img.ndim == 2:
        return map_coordinates(img, coords, order=1, mode="grid-wrap")
    return np.stack([map_coordinates(img[..., c], coords, order=1, mode="grid-wrap") for c in range(img.shape[2])], -1)


def cells(n, count, seed, k=2, m=None, aspect=1.0):
    """Distances to the k nearest of `count` random points, plus the nearest point's id."""
    m = m or n
    rng = np.random.default_rng(seed)
    pts = rng.random((count, 2)) * [1.0, aspect]
    tree = cKDTree(pts, boxsize=[1.0, aspect])
    u, v = grid(n, m)
    d, i = tree.query(np.stack([u.ravel(), v.ravel() * aspect], -1), k=k, workers=-1)
    return d.reshape(m, n, k) * np.sqrt(count), i.reshape(m, n, k)


def blur(x, sigma):
    return gaussian_filter(x, sigma, mode="wrap")


def normal_from_height(h, strength):
    """Tangent-space normal of a periodic height map; `strength` is height over texel size."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    # Images are stored top row first, so +v in the texture points up the image.
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)
