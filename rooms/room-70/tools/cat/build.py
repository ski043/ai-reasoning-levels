"""Builds public/assets/cat.bin: Mitzi's skin with everything the fur shader needs per vertex.

  python tools/cat/build.py [--preview DIR]

File layout: uint32 length of the JSON header, header (padded with spaces to 4 bytes), then the typed arrays
that the header describes. lib/room/cat/asset.ts reads it.
"""
import json
import struct
import sys
import time
from pathlib import Path

import fast_simplification
import numpy as np

import body as B
import head as H
import paw as P
from coat import BONES, PAW_BONES, CatCoat, PawCoat
from sdf import evaluate, gradient, polygonise, smoothstep, unit, vec

OUT = Path(__file__).resolve().parents[2] / "public" / "assets" / "cat.bin"
PREVIEW = Path(sys.argv[sys.argv.index("--preview") + 1]) if "--preview" in sys.argv else None
started = time.time()


def log(*text):
    print(f"{time.time() - started:6.1f}s", *text, flush=True)


# --- mesh clean-up -----------------------------------------------------------------------------------

def compact(v, t):
    used, inverse = np.unique(t, return_inverse=True)
    return v[used], inverse.reshape(-1, 3)


def vertex_neighbours(t, n):
    """Sparse, row-normalised adjacency."""
    from scipy.sparse import coo_matrix, diags

    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    m = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    m.data[:] = 1
    return diags(1 / np.maximum(np.asarray(m.sum(1)).ravel(), 1)) @ m


class Magnifier:
    """Blows up the space around some points, so that simplifying keeps more triangles there."""

    def __init__(self, spots):
        self.spots = [(np.asarray(c, np.float32), k, s) for c, k, s in spots]  # centre, gain (< 2.2), size

    def apply(self, v):
        for c, k, s in self.spots:
            d = v - c
            v = c + d * (1 + k * np.exp(-((d / s) ** 2).sum(1, keepdims=True)))
        return v.astype(np.float32)

    def undo(self, v):
        for c, k, s in reversed(self.spots):
            r = np.linspace(0, 60, 24000)
            far = r * (1 + k * np.exp(-((r / s) ** 2)))
            d = v - c
            distance = np.linalg.norm(d, axis=1, keepdims=True)
            v = c + d * np.interp(distance, far, r) / np.maximum(distance, 1e-6)
        return v.astype(np.float32)


EYES = [H.EYE_CENTRE * vec(side, 1, 1) + H.EYE_AXES[:, 2] * vec(side, 1, 1) * 1.2 + B.HEAD_CENTRE for side in (-1, 1)]
FACE = Magnifier([(EYES[0], 2.0, 2.1), (EYES[1], 2.0, 2.1), (B.HEAD_CENTRE + vec(0, -2.6, 7.0), 1.0, 2.0)])
EVERYWHERE = Magnifier([])


def simplify(f, v, t, target, focus=EVERYWHERE, relax=4):
    """Fewer triangles, then even them out along the surface and put them back exactly on it."""
    v, t = fast_simplification.simplify(focus.apply(v), t.astype(np.int32), target_count=target, agg=4)
    v, t = compact(focus.undo(np.asarray(v, np.float32)), np.asarray(t, np.int64))
    around = vertex_neighbours(t, len(v))
    edges = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    unique, count = np.unique(edges, axis=0, return_counts=True)
    fixed = np.zeros(len(v), bool)
    fixed[unique[count == 1].ravel()] = True
    n = gradient(f, v, 0.03)
    sharp = np.linalg.norm(around @ n - n, axis=1)  # creases stay where they are
    amount = 0.45 * (1 - smoothstep(0.08, 0.3, sharp)) * ~fixed
    for _ in range(relax):
        move = around @ v - v
        n = gradient(f, v, 0.03)
        move -= n * (move * n).sum(1, keepdims=True)
        v = (v + move * amount[:, None]).astype(np.float32)
        v = (v - n * np.clip(evaluate(f, v), -0.04, 0.04)[:, None]).astype(np.float32)
    return v, t


def chart_directions():
    d = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 0), (1, -1, 0), (1, 0, 1), (1, 0, -1), (0, 1, 1), (0, 1, -1), (1, 1, 1), (1, 1, -1), (1, -1, 1), (-1, 1, 1)]
    d = unit(np.array(d, np.float32))
    return np.concatenate([d, -d])


def unwrap(v, t, n):
    """Planar patches along 26 directions. The strand texture is random, so the seams do not show."""
    directions = chart_directions()
    face_n = unit(n[t].mean(1))
    chart = (face_n @ directions.T).argmax(1)
    # Majority filter over the neighbours removes small islands.
    from scipy.sparse import coo_matrix

    corner = coo_matrix((np.ones(t.size), (np.repeat(np.arange(len(t)), 3), t.ravel())), shape=(len(t), len(v))).tocsr()
    for _ in range(4):
        votes = np.eye(len(directions), dtype=np.float32)[chart]
        votes = corner @ (corner.T @ votes)
        votes[(face_n @ directions.T) < 0.72] = 0
        chart = votes.argmax(1)
    keys = t * len(directions) + chart[:, None]
    unique, index = np.unique(keys, return_inverse=True)
    source, chart_of = unique // len(directions), unique % len(directions)
    d = directions[chart_of]
    a = unit(np.cross(np.where(np.abs(d[:, 1:2]) < 0.9, vec(0, 1, 0), vec(1, 0, 0)), d))
    b = np.cross(d, a)
    p = v[source]
    uv = np.stack([(p * a).sum(1) + chart_of * 1.37, (p * b).sum(1) + chart_of * 2.11], 1)
    return source, index.reshape(-1, 3), uv, a, b


# --- light that depends on the shape only --------------------------------------------------------------

LIGHTS = {"fire": (0.97, 0.10, 0.12), "tree": (-0.85, 0.30, 0.42), "night": (-0.10, 0.34, -0.93), "globe": (-0.03, -0.12, 1.0)}


PAW_LIGHT = {"fire": 0.9, "tree": 0.8, "night": 0.4, "globe": 1.0}  # the leg moves, so its shadows are only guessed


def ambient_occlusion(f, v, n, reach=3.2):
    """Average openness over a fan of directions, probed in the distance field."""
    rng = np.random.default_rng(4)
    a = unit(np.cross(n, np.where(np.abs(n[:, 1:2]) < 0.8, vec(0, 1, 0), vec(1, 0, 0))))
    b = np.cross(n, a)
    total = np.zeros(len(v), np.float32)
    fan = [(np.sqrt(u), phi) for u, phi in zip((np.arange(16) + 0.5) / 16, rng.uniform(0, 6.283) + 2.39996 * np.arange(16))]
    for s, phi in fan:
        d = n * np.sqrt(1 - s * s) + (a * np.cos(phi) + b * np.sin(phi)) * s
        open_ = np.ones(len(v), np.float32)
        for step in np.array([0.08, 0.2, 0.45, 1.0]) * reach:
            field = evaluate(f, (v + n * 0.08 + d * step).astype(np.float32))
            open_ = np.minimum(open_, np.clip(field / (0.42 * step) + 0.45, 0, 1))
        total += open_
    return total / len(fan)


def light_visibility(f, v, n, direction, softness=0.28, far=26.0):
    """Soft shadow of the animal on itself for one wide light."""
    d = unit(vec(*direction))
    seen, distance = np.ones(len(v), np.float32), np.full(len(v), 0.35, np.float32)
    start = v + n * 0.22
    for _ in range(26):
        field = evaluate(f, (start + d * distance[:, None]).astype(np.float32))
        seen = np.minimum(seen, np.clip(0.5 + 0.5 * field / (softness * distance), 0, 1))
        distance = np.minimum(distance + np.clip(field, 0.25, 2.2), far)
    return seen * seen * (3 - 2 * seen)


# --- parts -----------------------------------------------------------------------------------------------

def bake(name, f, coat_type, v, t, lights):
    n = gradient(f, v, 0.025)
    coat = coat_type(v)
    comb = coat.comb(n)
    around = vertex_neighbours(t, len(v))
    for _ in range(6):  # calm the combing where regions meet
        comb = comb + around @ comb
        comb = unit(comb - n * (comb * n).sum(1, keepdims=True)).astype(np.float32)
    ao = ambient_occlusion(f, v, n)
    vis = np.stack([light_visibility(f, v, n, d) if lights else np.full(len(v), PAW_LIGHT[name], np.float32) for name, d in LIGHTS.items()], 1)
    a, b, w = coat.bones()
    source, index, uv, across, along = unwrap(v, t, n)
    log(name, len(v), "->", len(source), "vertices", len(t), "triangles")
    part = {"position": v, "length": coat.fur_length(), "normal": n, "lid": coat.lid(), "comb": comb, "breath": coat.breath(),
            "colour": coat.colour(), "wet": coat.wetness(), "light": vis, "ao": ao, "boneA": a, "boneB": b, "boneW": w}
    part = {k: np.asarray(x)[source] for k, x in part.items()}
    combed = np.stack([(part["comb"] * across).sum(1), (part["comb"] * along).sum(1)], 1)
    return part | {"uv": uv, "combUv": combed, "index": index}


def without_eye_hollow(v, t):
    """The surface behind the eyeballs is never seen."""
    e = H.to_eye(v - B.HEAD_CENTRE)
    a = H.lid_angle(e)
    low, high = H.lid_edges(e)
    from_edge = np.maximum(a - high, low - a)
    hidden = (np.linalg.norm(e, axis=1) < H.EYE_RADIUS * 1.022) & ((from_edge > 0.10) | (e[:, 2] < H.EYE_CORNER_Z))
    return compact(v, t[~hidden[t].all(1)])


def build_head():
    c = B.HEAD_CENTRE
    v, t = polygonise(B.cat, c + vec(-10, -9.5, -10.5), c + vec(10, 11.6, 8.6), 0.065)
    v, t = compact(v, t[(CatCoat(v).headness[t] > 0.2).any(1)])
    v, t = without_eye_hollow(v, t)
    log("head polygonised", len(v))
    return [bake(name, B.cat, CatCoat, *simplify(B.cat, v, t, count, FACE), True) for name, count in (("head", 26000), ("headFur", 9000))]


def build_body():
    v, t = polygonise(B.cat, (-21, -13, -120), (25, 8, -69), 0.2)
    v, t = compact(v, t[(CatCoat(v).headness[t] < 0.34).any(1) & (v[t][:, :, 1] > B.TABLE_Y + 0.3).any(1)])
    log("body polygonised", len(v))
    return [bake(name, B.cat, CatCoat, *simplify(B.cat, v, t, count), True) for name, count in (("body", 7000), ("bodyFur", 3600))]


def build_paw():
    v, t = polygonise(P.paw, (-8, -44, -9), (8, 8, 2), 0.085)
    log("paw polygonised", len(v))
    return [bake(name, P.paw, PawCoat, *simplify(P.paw, v, t, count), False) for name, count in (("paw", 11000), ("pawFur", 4000))]


# --- single hairs --------------------------------------------------------------------------------------------

def on_surface(f, start, direction, far=6.0):
    """First point of the skin along a ray."""
    s = np.linspace(0, far, 1200, dtype=np.float32)
    d = unit(np.asarray(direction, np.float32))
    ray = (np.asarray(start, np.float32) + s[:, None] * d).astype(np.float32)
    return ray[np.argmax(f(ray) < 0)]


def build_whiskers():
    """Rows of (root, direction, length, bend, width, kind); kind 0 muzzle, 1 brow, 2 chin. Head space."""
    rng = np.random.default_rng(11)
    rows = []
    for side in (-1, 1):
        # Four rows on the pad; the long ones sit at the back.
        for row, (y, count, tilt) in enumerate([(-2.62, 3, 0.30), (-2.98, 4, 0.10), (-3.36, 4, -0.10), (-3.70, 3, -0.30)]):
            for i in range(count):
                x = 1.15 + 0.42 * i + 0.12 * (row % 2)
                root = on_surface(H.head, (side * x, y + 0.03 * i, 9), (0, 0, -1))
                back = i / 3
                d = vec(side * (0.86 + 0.1 * back), tilt + rng.normal() * 0.05, 0.62 - 0.5 * back)
                length = 6.0 + 5.2 * back + rng.normal() * 0.6
                rows.append([*root, *unit(d), length, 0.20 + 0.05 * rng.normal(), 0.060 + 0.016 * back, 0])
        for i, (x, y, length) in enumerate([(2.1, 2.75, 3.4), (2.5, 3.2, 5.8), (3.05, 2.9, 4.7), (3.7, 2.8, 2.8)]):
            root = on_surface(H.head, (side * x, y, 9), (0, 0, -1), 9)
            d = vec(side * (0.12 + 0.22 * i + 0.12 * rng.normal()), 0.85, 0.55 - 0.08 * i + 0.1 * rng.normal())
            rows.append([*root, *unit(d), length, 0.16, 0.045, 1])
        for i in range(2):
            root = on_surface(H.head, (side * (0.5 + 0.4 * i), -4.75 - 0.15 * i, 9), (0, 0, -1), 9)
            rows.append([*root, *unit(vec(side * 0.4, -0.7, 0.5)), 1.7, 0.1, 0.03, 2])
    return np.array(rows, np.float32)


def build_ear_tufts():
    """Long soft hairs that start at the inner edge and the root of each ear and cross the opening."""
    rng = np.random.default_rng(7)
    rows = []
    for side in (-1, 1):
        for i in range(330):
            low = i % 5 == 0  # some start on the outer edge
            t = rng.uniform(0.02, 0.62) ** 1.25 if not low else rng.uniform(0.02, 0.3)
            half = 3.0 * (1 - t) ** 0.74
            x = (-half * rng.uniform(0.62, 0.98)) if not low else half * rng.uniform(0.5, 0.9)
            start = np.array([x, t * H.EAR_LENGTH, 3.2], np.float32) @ H.EAR_AXES.T + H.EAR_BASE
            root = on_surface(H.head, start * vec(side, 1, 1), -H.EAR_AXES[:, 2] * vec(side, 1, 1))
            sweep = vec(0.75, 0.8, 0.42) if not low else vec(-0.4, 0.9, 0.42)
            sweep = sweep + rng.normal(size=3) * 0.16
            out = (H.EAR_AXES @ unit(sweep)) * vec(side, 1, 1)
            up = (H.EAR_AXES @ unit(vec(0.35 if not low else -0.1, 1, 0.05))) * vec(side, 1, 1)
            length = rng.uniform(1.5, 3.4) * (1 - 0.55 * t)
            rows.append([*root, *out, *up, length, 2 if side < 0 else 3])
    return np.array(rows, np.float32)


# --- file -----------------------------------------------------------------------------------------------------

class Writer:
    def __init__(self):
        self.header, self.chunks, self.size = {}, [], 0

    def add(self, array):
        data = np.ascontiguousarray(array).tobytes()
        entry = {"at": self.size, "type": str(array.dtype), "count": int(array.size)}
        data += b"\0" * (-len(data) % 4)
        self.chunks.append(data)
        self.size += len(data)
        return entry

    def save(self, path):
        head = json.dumps(self.header, separators=(",", ":")).encode()
        head += b" " * (-len(head) % 4)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(struct.pack("<I", len(head)) + head + b"".join(self.chunks))


def unorm8(x):
    return np.clip(np.asarray(x) * 255 + 0.5, 0, 255).astype(np.uint8)


def snorm(x, bits):
    top = 2 ** (bits - 1) - 1
    return np.clip(np.round(np.asarray(x) * top), -top, top).astype(np.int8 if bits == 8 else np.int16)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c < 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


SHORT_FUR = 0.75


def write_part(w, part):
    v = part["position"]
    lo, hi = v.min(0), v.max(0)
    longest = 3.0
    column = lambda x: np.asarray(x).reshape(-1, 1)
    uv_lo = part["uv"].min(0)
    # Triangles with short fur first: they get by with half the layers.
    short = part["length"][part["index"]].max(1) < SHORT_FUR
    order = np.lexsort((part["index"].min(1), ~short))
    return {
        "shortFur": int(short.sum()) * 3,
        "min": lo.tolist(), "size": (hi - lo).tolist(), "longestFur": longest, "vertices": len(v),
        "position": w.add((np.c_[(v - lo) / (hi - lo), column(part["length"]) / longest] * 65535 + 0.5).clip(0, 65535).astype(np.uint16)),
        "normal": w.add(snorm(np.c_[part["normal"], part["lid"]], 16)),
        "comb": w.add(snorm(np.c_[part["comb"], part["breath"]], 8)),
        "colour": w.add(unorm8(np.c_[to_srgb(part["colour"]), part["wet"]])),
        "light": w.add(unorm8(part["light"])),
        "bones": w.add(np.c_[part["boneA"].astype(np.uint8), part["boneB"].astype(np.uint8), unorm8(part["boneW"]), unorm8(part["ao"])]),
        "uv": w.add(((part["uv"] - uv_lo) / 64 * 65535 + 0.5).astype(np.uint16)), "uvSize": 64,
        "combUv": w.add(snorm(np.c_[part["combUv"], np.zeros((len(v), 2))], 8)),
        "index": w.add(part["index"][order].astype(np.uint16)),
    }


def main():
    # Each part twice: a fine skin and a lighter mesh that is drawn once per layer of fur.
    parts = dict(zip(("head", "headFur", "body", "bodyFur", "paw", "pawFur"), [*build_head(), *build_body(), *build_paw()]))
    w = Writer()
    w.header["parts"] = {name: write_part(w, part) for name, part in parts.items()}
    w.header["whiskers"] = w.add(build_whiskers())
    w.header["earTufts"] = w.add(build_ear_tufts())
    w.header["bones"], w.header["pawBones"] = BONES, PAW_BONES
    w.header["lights"] = {name: unit(vec(*d)).tolist() for name, d in LIGHTS.items()}
    w.header["head"] = {"centre": B.HEAD_CENTRE.tolist(), "neck": [3.3, -2.0, -86.5]}
    w.header["eye"] = {
        "centre": H.EYE_CENTRE.tolist(), "axes": H.EYE_AXES.T.ravel().tolist(), "radius": H.EYE_RADIUS,
        "cornerZ": H.EYE_CORNER_Z, "lidRest": H.LID_REST.tolist(), "lidShut": float(H.LID_SHUT), "upperSkew": H.UPPER_SKEW,
    }
    w.header["ear"] = {"base": H.EAR_BASE.tolist(), "axes": H.EAR_AXES.T.ravel().tolist()}
    s = np.linspace(0, 1, len(B.TAIL))
    joints = [(i + 1.0) / 5.5 for i in range(5)]  # see CatCoat.bones
    w.header["tail"] = [[float(np.interp(j, s, B.TAIL[:, k])) for k in range(3)] for j in joints]
    w.header["paw"] = {"toes": [[t[0] * 0.45, t[1] * 0.25 - 0.6, t[2]] for t in P.TOES], "wristY": P.WRIST_Y, "elbowY": P.ELBOW_Y, "shoulderY": P.SHOULDER_Y}
    w.save(OUT)
    log("wrote", OUT, f"{OUT.stat().st_size / 1e6:.2f} MB")
    if PREVIEW:
        for name, part in parts.items():
            np.savez(PREVIEW / f"final_{name}.npz", v=part["position"], t=part["index"], c=part["colour"] * 1.0)
            for what in ("ao", "length"):
                x = part[what] / max(part[what].max(), 1e-6)
                np.savez(PREVIEW / f"final_{name}_{what}.npz", v=part["position"], t=part["index"], c=np.repeat(x[:, None], 3, 1))
            np.savez(PREVIEW / f"final_{name}_comb.npz", v=part["position"], t=part["index"], c=part["comb"] * 0.5 + 0.5)
            np.savez(PREVIEW / f"final_{name}_light.npz", v=part["position"], t=part["index"], c=part["light"][:, [0, 1, 2]])


if __name__ == "__main__":
    main()
