"""Wick, asleep. Ginger as a flame, and burnt black at the tip of the tail."""
import math

import bpy
import numpy as np
from kit import *
from materials import *
from sdf import Clay, corners, melt

FUR = material("fur", (0.52, 0.25, 0.09))
R = 0.098  # how tightly he curls


def spine(t):
    """From the hips, round the back of the curl, to the neck."""
    a = rad(-38 + 236 * t)
    return np.array([R * 1.04 * math.cos(a), R * 0.94 * math.sin(a) + 0.012, 0.0])


GIRTH = [0.068, 0.080, 0.083, 0.082, 0.079, 0.074, 0.066, 0.053]
HEAD = np.array([-0.040, -0.112, 0.066])
FACE = -14.0  # which way he faces, degrees from +x
TAIL = [tuple(p) for p in curve([(0.098, -0.040, 0.036), (0.116, -0.090, 0.026), (0.090, -0.142, 0.023), (0.040, -0.170, 0.022), (-0.018, -0.182, 0.022), (-0.074, -0.174, 0.022), (-0.116, -0.144, 0.023), (-0.138, -0.106, 0.026)], 4)]


def head_frame(p):
    """x forward, y to his left, z up, seen from the head."""
    a = rad(FACE)
    f = np.array([math.cos(a), math.sin(a), 0.0])
    s = np.array([-math.sin(a), math.cos(a), 0.0])
    lean = rad(-13)
    f2 = f * math.cos(lean) + np.array([0, 0, math.sin(lean)])
    u = np.cross(f2, s)
    return HEAD + (f2 * p[0] + s * p[1] + u * p[2]) * 1.10


def cat():
    c = Clay((-0.23, -0.225, -0.012), (0.21, 0.175, 0.205), 0.0042)
    n = 22
    points, radii = [], []
    for i in range(n):
        t = i / (n - 1)
        r = float(np.interp(t, np.linspace(0, 1, len(GIRTH)), GIRTH))
        p = spine(t)
        points.append((p[0], p[1], r * 0.93))
        radii.append(r)
    c.add(c.chain(points, radii, 0.01))
    c.add(c.ellipsoid((0.0, 0.0, 0.055), (0.085, 0.080, 0.050)), 0.045)  # belly, filling the curl
    c.add(c.ellipsoid((0.088, -0.022, 0.078), (0.066, 0.050, 0.070), 72), 0.018)  # haunch
    c.add(c.ellipsoid((-0.100, -0.030, 0.082), (0.052, 0.040, 0.056), 70), 0.022)  # shoulder
    c.add(c.chain([(0.090, -0.070, 0.026), (0.050, -0.112, 0.021), (0.012, -0.128, 0.020)], [0.026, 0.020, 0.019]), 0.012)  # hind foot
    c.add(c.chain([(-0.105, -0.070, 0.034), (-0.052, -0.112, 0.022), (0.004, -0.106, 0.021)], [0.026, 0.019, 0.018]), 0.010)  # fore paw
    neck = [(-0.098, -0.060, 0.080), tuple(HEAD + np.array([-0.012, 0.012, 0.0]))]
    c.add(c.chain(neck, [0.056, 0.040]), 0.022)
    h = head_frame
    c.add(c.ellipsoid(h((0.0, 0.0, 0.0)), (0.052, 0.049, 0.044), FACE, -13), 0.016)
    c.add(c.ellipsoid(h((0.018, 0.020, -0.010)), (0.026, 0.020, 0.021), FACE), 0.012)
    c.add(c.ellipsoid(h((0.018, -0.020, -0.010)), (0.026, 0.020, 0.021), FACE), 0.012)
    c.add(c.ellipsoid(h((0.044, 0.0, -0.009)), (0.019, 0.0190, 0.0135), FACE, -8), 0.010)
    c.add(c.ellipsoid(h((0.036, 0.0, -0.019)), (0.014, 0.012, 0.009), FACE), 0.006)
    # Sockets, so the closed lids sit in a soft fold.
    for s in (-1, 1):
        c.cut(c.ellipsoid(h((0.040, s * 0.0205, 0.0095)), (0.013, 0.011, 0.0035), FACE + s * 18), 0.006)
    # Ears: a leaf with a hollow in front.
    for s in (-1, 1):
        root, tip = h((-0.006, s * 0.027, 0.026)), h((-0.010, s * 0.041, 0.068))
        ear = c.chain([root, root * 0.45 + tip * 0.55, tip], [0.0235, 0.0155, 0.0040])
        flat = np.array(h((-0.012, s * 0.034, 0.05))) - np.array(h((-0.040, s * 0.028, 0.045)))
        flat = flat / np.linalg.norm(flat)
        q = h((-0.008, s * 0.034, 0.045))
        side = (c.x - q[0]) * flat[0] + (c.y - q[1]) * flat[1] + (c.z - q[2]) * flat[2]
        ear = np.maximum(ear, side - 0.004)
        ear = np.maximum(ear, -side - 0.0085)
        c.add(ear, 0.007)
        hollow = c.chain([h((0.011, s * 0.029, 0.036)), h((0.005, s * 0.037, 0.053))], [0.0155, 0.0060])
        c.cut(hollow, 0.005)
    c.add(c.chain(TAIL, [0.024 - 0.006 * i / (len(TAIL) - 1) - 0.008 * max(0, i / (len(TAIL) - 1) - 0.8) / 0.2 for i in range(len(TAIL))], 0.004), 0.006)
    c.d = np.maximum(c.d, -c.z - 0.004)
    obj = c.mesh("cat", FUR, faces=7600, smooth=2)

    vi, co = corners(obj)
    colour, flow, breath = coat(co)
    set_tint(obj.data, colour[vi])
    attr = obj.data.color_attributes["Col"]
    rgba = np.empty(len(vi) * 4, np.float32)
    attr.data.foreach_get("color", rgba)
    rgba = rgba.reshape(-1, 4)
    rgba[:, 3] = breath[vi]
    attr.data.foreach_set("color", rgba.ravel())
    layer = obj.data.attributes.new("Flow", "FLOAT_VECTOR", "POINT")
    layer.data.foreach_set("vector", flow.astype(np.float32).ravel())

    lids = []
    for s in (-1, 1):  # the line where the lids meet
        path = [h((0.046 - 0.010 * k, s * (0.0125 + 0.0165 * k), 0.0085 - 0.0032 * math.sin(math.pi * k) + 0.0035 * k)) for k in np.linspace(0, 1, 13)]
        path = [stick(c, p, 0.0010) for p in path]
        lids.append(tube("lid", path, 0.0009, EBONY, 6, radius=lambda t: 0.45 + 0.9 * math.sin(math.pi * t)))
    nose = ball("nose", 0.0052, material("nose", (0.50, 0.17, 0.13)), tuple(stick(c, h((0.062, 0, -0.003)), -0.0012)), 14, 0.75)
    return obj, join("cat_face", lids + [nose])


def stick(c, p, lift):
    """Moves a point onto the skin."""
    p = np.asarray(p, np.float32)[None]
    g = np.gradient(c.d, c.step)
    for _ in range(8):
        n = np.stack([c.sample(a, p) for a in g], 1)
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        p = p - n * (c.sample(c.d, p) - lift)[:, None]
    return p[0]


def coat(co):
    """Colour, lie of the fur and rise of the breath, for every point."""
    x, y, z = co.T
    ginger, dark, cream, soot = (np.array(v, np.float32) for v in ((0.66, 0.29, 0.085), (0.36, 0.115, 0.028), (0.86, 0.70, 0.50), (0.018, 0.014, 0.012)))
    a = np.degrees(np.arctan2(y - 0.012, x))
    ring = np.hypot(x, y - 0.012)
    wob = np.sin(x * 61 + 1.3) * np.cos(y * 53) * 9 + np.sin(z * 90 + x * 40) * 6
    stripe = np.sin(np.radians((a + wob) * 10.5)) * 0.5 + 0.5
    stripe = np.clip((stripe - 0.52) * 3.2, 0, 1) * np.clip((z - 0.035) * 26, 0, 1)
    back = np.exp(-(((ring - 0.125) / 0.020) ** 2)) * np.clip((z - 0.07) * 20, 0, 1)
    col = ginger + (dark - ginger) * np.clip(stripe * 0.75 + back * 0.45, 0, 1)[:, None]
    low = np.clip(1 - z / 0.030, 0, 1) * (ring < 0.12)
    col = col + (cream - col) * (low * 0.55)[:, None]
    # Head: cream muzzle and chin, the M every tabby wears.
    ax = [head_frame(v) - HEAD for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
    q = co - HEAD
    hx, hy, hz = (q @ v for v in ax)
    head = np.exp(-((np.sqrt(hx**2 + hy**2 + hz**2) / 0.060) ** 6))
    muzzle = np.exp(-(((hx - 0.050) / 0.022) ** 2 + (hy / 0.022) ** 2 + ((hz + 0.014) / 0.014) ** 2))
    marks = np.clip(np.sin(np.abs(hy) * 430 + hx * 120) * 1.5, 0, 1) * np.clip((hz - 0.014) * 60, 0, 1) * np.clip((hx + 0.03) * 40, 0, 1)
    face = ginger + (dark - ginger) * (marks * 0.7)[:, None]
    face = face + (cream - face) * np.clip(muzzle * 1.5, 0, 1)[:, None]
    ears = np.clip((hz - 0.044) * 70, 0, 1)
    face = face + (dark * 0.9 - face) * (ears * 0.45)[:, None]
    col = col + (face - col) * head[:, None]
    # Tail: rings, then soot.
    pts = np.asarray(TAIL, np.float32)
    best, along = np.full(len(co), 9.0), np.zeros(len(co))
    tan = np.zeros((len(co), 3))
    for i, (p, r) in enumerate(zip(pts, pts[1:])):
        d = r - p
        t = np.clip(((co - p) @ d) / (d @ d), 0, 1)
        dist = np.linalg.norm(co - p - t[:, None] * d, axis=1)
        near = dist < best
        best = np.where(near, dist, best)
        along = np.where(near, (i + t) / 4, along)
        tan[near] = d / np.linalg.norm(d)
    tail = np.clip((0.0255 - best) * 400, 0, 1) * (along > 0.8)
    rings = np.clip(np.sin(along * 6.2) * 2, 0, 1)
    fur = ginger + (dark - ginger) * (rings * 0.8)[:, None]
    fur = fur + (soot - fur) * np.clip((along - 5.35) * 1.8, 0, 1)[:, None]
    col = col + (fur - col) * tail[:, None]

    # Fur lies from the nose to the tail: against the direction of the spine.
    flow = np.stack([np.sin(np.radians(a)), -np.cos(np.radians(a)), np.full(len(a), -0.25)], 1)
    flow = flow * (1 - head)[:, None] - ax[0][None] * head[:, None]
    flow = flow * (1 - tail)[:, None] + tan * tail[:, None]
    flow /= np.linalg.norm(flow, axis=1, keepdims=True) + 1e-9
    breath = np.exp(-(((a - 65) / 62) ** 2)) * np.clip(z / 0.07, 0, 1) * (1 - tail)
    return np.clip(col, 0, 1), flow, breath
