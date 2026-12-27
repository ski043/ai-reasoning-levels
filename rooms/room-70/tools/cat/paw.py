"""The front leg that bats, straight up with the palm to the guest, at the size it has on the glass.

Paw space: origin in the middle of the big pad, x to the guest's right, y towards the toes, z out of the
palm. The front of the pads is near z = 0.5; the glass will press everything beyond z = 0 flat.
"""
import numpy as np

from sdf import capsule, ellipsoid, smax, smin, smoothstep, vec

# Inner toe first: x, y of the pad, lean of the toe in degrees, size.
TOES = [(-3.45, 2.15, 27, 0.95), (-1.42, 4.0, 9, 1.05), (1.42, 4.05, -8, 1.05), (3.5, 2.05, -27, 0.95)]
WRIST_Y, ELBOW_Y, SHOULDER_Y = -8.5, -25.0, -38.0


def toe_axes(lean):
    a = np.radians(lean)
    return np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]], np.float32)


def digit_pad(p, i):
    x, y, lean, size = TOES[i]
    q = (p - vec(x, y, 0)) @ toe_axes(lean)
    # A drop: broad at the bottom, narrower towards the claw.
    q[:, 0] = q[:, 0] / (1 - 0.13 * np.clip(q[:, 1], -1.5, 1.5) / size)
    return ellipsoid(q, (0, 0, -0.35), (0.98 * size, 1.28 * size, 0.95))


def big_pad(p):
    """Metacarpal pad: a rounded triangle with three lobes at the lower edge."""
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    d = ellipsoid(q, (0, 0.62, -0.4), (1.6, 1.25, 1.08))
    d = smin(d, ellipsoid(q, (0, -0.72, -0.4), (1.35, 1.25, 1.08)), 0.5)
    d = smin(d, ellipsoid(q, (1.56, -0.64, -0.45), (1.06, 1.2, 1.03)), 0.42)
    return d


def small_pads(p):
    dew = ellipsoid(p, (-2.75, -4.6, -0.75), (0.62, 0.78, 0.7))
    wrist = ellipsoid(p, (1.55, -7.6, -0.55), (0.6, 0.75, 0.8))
    return np.minimum(dew, wrist)


def pads(p):
    d = np.minimum(big_pad(p), small_pads(p))
    for i in range(4):
        d = np.minimum(d, digit_pad(p, i))
    return d


def flesh(p):
    """The furry part without the pads."""
    d = ellipsoid(p, (0, -0.7, -2.5), (3.35, 3.5, 2.0))
    for x, y, lean, size in TOES:
        axes = toe_axes(lean)
        q = p - vec(x, y, 0)
        toe = ellipsoid(q @ axes, (0, 0.25, -1.75), (1.42 * size, 2.05 * size, 1.6))
        root = capsule(p, (x * 0.5, y * 0.3 - 0.6, -2.7), (x, y, -2.1), 1.5, 1.35)
        d = smin(d, smin(toe, root, 0.6), 0.45)
    d = smin(d, capsule(p, (0, -2, -2.7), (0, WRIST_Y, -2.7), 2.75, 2.35), 1.6)
    d = smin(d, ellipsoid(p, (-2.4, -4.5, -1.7), (1.1, 1.5, 1.2)), 0.8)  # dew toe
    d = smin(d, capsule(p, (0, WRIST_Y, -2.7), (0, ELBOW_Y, -3.0), 2.35, 3.3), 1.5)
    return smin(d, capsule(p, (0, ELBOW_Y, -3.0), (0, SHOULDER_Y, -3.0), 3.3, 4.2), 1.5)


def paw(p):
    return smin(flesh(p), pads(p), 0.16)
