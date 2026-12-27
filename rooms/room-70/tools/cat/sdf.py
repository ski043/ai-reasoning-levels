"""Small signed-distance toolkit: primitives, smooth booleans and a sparse polygoniser.

Every primitive takes points of shape (N, 3) and returns (N,) distances, negative inside.
The distances are only approximate away from the surface, which is fine for marching cubes.
"""
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from skimage.measure import marching_cubes


def vec(*v):
    return np.array(v, dtype=np.float32)


def unit(v):
    v = np.asarray(v, dtype=np.float32)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


# --- primitives -------------------------------------------------------------------------------

def ellipsoid(p, c, r, rot=None):
    q = p - np.asarray(c, np.float32)
    if rot is not None:
        q = q @ rot  # columns of rot are the local axes
    r = np.asarray(r, np.float32)
    k0 = np.sqrt(((q / r) ** 2).sum(-1))
    k1 = np.sqrt(((q / (r * r)) ** 2).sum(-1))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def capsule(p, a, b, ra, rb=None):
    """Capsule whose radius goes linearly from ra to rb."""
    rb = ra if rb is None else rb
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    d = np.linalg.norm(p - a - t[:, None] * ab, axis=-1)
    return d - (ra + (rb - ra) * t)


def polyline(p, points):
    """Distance to a polyline and the running parameter 0..1 of the closest point."""
    points = np.asarray(points, np.float32)
    lengths = np.linalg.norm(np.diff(points, axis=0), axis=1)
    start = np.concatenate([[0], np.cumsum(lengths)]) / lengths.sum()
    best, param = np.full(len(p), 1e9, np.float32), np.zeros(len(p), np.float32)
    for i in range(len(points) - 1):
        a, ab = points[i], points[i + 1] - points[i]
        t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
        d = np.linalg.norm(p - a - t[:, None] * ab, axis=-1)
        closer = d < best
        best = np.where(closer, d, best)
        param = np.where(closer, mix(start[i], start[i + 1], t), param)
    return best, param


def catmull_rom(points, n):
    """Resample control points to a smooth curve with n points."""
    p = np.asarray(points, np.float32)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    u = np.linspace(0, len(p) - 3 - 1e-4, n)
    i = u.astype(int)
    t = (u - i)[:, None]
    a, b, c, d = p[i], p[i + 1], p[i + 2], p[i + 3]
    return (0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3)).astype(np.float32)


# --- booleans ---------------------------------------------------------------------------------

def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def carve(a, b, k):
    """a without b, with a rounded edge."""
    return smax(a, -b, k)


# --- polygonising -----------------------------------------------------------------------------

def evaluate(f, p, chunk=60000):
    """f over many points, on all cores (numpy releases the GIL)."""
    parts = [p[i:i + chunk] for i in range(0, len(p), chunk)]
    if len(parts) == 1:
        return f(p).astype(np.float32)
    with ThreadPoolExecutor(10) as pool:
        return np.concatenate(list(pool.map(f, parts))).astype(np.float32)


def polygonise(f, lo, hi, voxel, block=16, slack=1.7):
    """Marching cubes of f < 0 in a box; full resolution only in blocks near the surface."""
    lo, hi = np.asarray(lo, np.float32), np.asarray(hi, np.float32)
    n = np.ceil((hi - lo) / voxel / block).astype(int) * block
    blocks = np.stack(np.meshgrid(*[np.arange(k // block) for k in n], indexing="ij"), -1).reshape(-1, 3)
    centres = lo + (blocks + 0.5) * block * voxel
    at_centre = evaluate(f, centres.astype(np.float32))
    reach = block * voxel * np.sqrt(3) / 2 * slack
    field = np.repeat(np.repeat(np.repeat(at_centre.reshape(n // block), block, 0), block, 1), block, 2)
    near = blocks[np.abs(at_centre) < reach]
    cell = np.stack(np.meshgrid(*[np.arange(block)] * 3, indexing="ij"), -1).reshape(-1, 3)
    index = (near[:, None] * block + cell[None]).reshape(-1, 3)
    values = evaluate(f, (lo + index * voxel).astype(np.float32))
    field[index[:, 0], index[:, 1], index[:, 2]] = values
    v, t, _, _ = marching_cubes(field, 0.0)
    return (lo + v * voxel).astype(np.float32), t.astype(np.int64)


def gradient(f, p, h=0.01):
    """Unit gradient (outward normal) by central differences."""
    g = np.empty_like(p)
    for axis in range(3):
        e = np.zeros(3, np.float32)
        e[axis] = h
        g[:, axis] = evaluate(f, p + e) - evaluate(f, p - e)
    return unit(g)
