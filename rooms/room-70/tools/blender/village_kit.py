"""A small modelling kit that writes plain numpy meshes.

Everything is modelled in the three.js frame (metres, Y up). A vertex carries a position, a normal, a tiling
UV, a tint (sRGB) and the index of its material layer. Rounded edges cost nothing here: a bevelled box has only
24 vertices, its main faces keep flat normals and the narrow chamfers blend between them.
"""
from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass, field

import mapbox_earcut
import numpy as np

# Material layers. The first eight are slices of the texture array made by village_textures.py.
SNOW, STUCCO, WOOD, PAINT, SHINGLE, STONE, METAL, WINDOW, BULB, GLASS, ICE = range(11)

# Size in metres of one repeat of each texture (u, v). Wood grain runs along u.
TILE = {
    SNOW: (1.6, 1.6), STUCCO: (2.4, 2.4), WOOD: (2.0, 0.5), PAINT: (1.2, 1.2), SHINGLE: (1.6, 1.6),
    STONE: (1.8, 1.8), METAL: (0.8, 0.8), WINDOW: (1, 1), BULB: (1, 1), GLASS: (1, 1), ICE: (0.6, 0.6),
}


def rgb(hex_colour: str) -> np.ndarray:
    h = hex_colour.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def shade(colour, factor: float) -> np.ndarray:
    return np.clip(np.asarray(colour) * factor, 0, 1)


def rotation(rx=0.0, ry=0.0, rz=0.0) -> np.ndarray:
    """Rotation matrix for angles in degrees, applied z first, then x, then y."""
    x, y, z = np.radians([rx, ry, rz])
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    mx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    my = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    mz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return my @ mx @ mz


def normalised(v: np.ndarray) -> np.ndarray:
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


@dataclass
class Mesh:
    """Merged arrays; `part` tells moving pieces apart (train cars, skaters)."""
    position: np.ndarray
    normal: np.ndarray
    uv: np.ndarray
    tint: np.ndarray
    layer: np.ndarray
    part: np.ndarray
    index: np.ndarray

    @property
    def triangles(self) -> int:
        return len(self.index)

    @staticmethod
    def merge(meshes: list["Mesh"]) -> "Mesh":
        offsets = np.cumsum([0] + [len(m.position) for m in meshes[:-1]])
        return Mesh(*(np.concatenate([getattr(m, k) for m in meshes]) for k in ("position", "normal", "uv", "tint", "layer", "part")),
                    index=np.concatenate([m.index + o for m, o in zip(meshes, offsets)]))


def _box_template():
    """Sign patterns of the 24 corners of a chamfered box and its triangles, grouped by main face."""
    corners, axis_of = [], []
    for axis in range(3):
        for side in (-1, 1):
            a, b = [k for k in range(3) if k != axis]
            for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                s = [0, 0, 0]
                s[axis], s[a], s[b] = side, sa, sb
                corners.append(s)
                axis_of.append(axis)
    corners, axis_of = np.array(corners, float), np.array(axis_of)
    point = corners * (1 - 0.2 * (1 - np.eye(3)[axis_of]))  # an example box, only used to orient the triangles
    lookup = {(axis_of[i], *corners[i].astype(int)): i for i in range(24)}

    def oriented(tri):
        p = point[list(tri)]
        return tri if np.dot(np.cross(p[1] - p[0], p[2] - p[0]), p.mean(0)) > 0 else tri[::-1]

    main, chamfer = [], []
    for f in range(6):
        q = range(f * 4, f * 4 + 4)
        main += [oriented((q[0], q[1], q[2])), oriented((q[0], q[2], q[3]))]
    for a in range(3):
        for b in range(a + 1, 3):
            c = 3 - a - b
            for sa in (-1, 1):
                for sb in (-1, 1):
                    s0, s1 = [0, 0, 0], [0, 0, 0]
                    s0[a] = s1[a] = sa
                    s0[b] = s1[b] = sb
                    s0[c], s1[c] = -1, 1
                    q = [lookup[(a, *s0)], lookup[(a, *s1)], lookup[(b, *s1)], lookup[(b, *s0)]]
                    chamfer += [oriented((q[0], q[1], q[2])), oriented((q[0], q[2], q[3]))]
    for s in np.ndindex(2, 2, 2):
        s = tuple(2 * k - 1 for k in s)
        chamfer.append(oriented(tuple(lookup[(a, *s)] for a in range(3))))
    return corners, np.eye(3)[axis_of], np.array(main), np.array(chamfer)


_CORNERS, _FACE_AXIS, _MAIN, _CHAMFER = _box_template()
_FACE_NAMES = {"-x": 0, "+x": 1, "-y": 2, "+y": 3, "-z": 4, "+z": 5}


@dataclass
class Builder:
    """Collects primitives. Use `with b.at(x, y, z, ry=30):` to model in a local frame."""
    seed: int = 1
    parts: list = field(default_factory=list)
    part: int = 0

    def __post_init__(self):
        self.rng = np.random.default_rng(self.seed)
        self._rotation, self._offset = np.eye(3), np.zeros(3)

    # ---- frames -----------------------------------------------------------------------------------------------
    @contextmanager
    def at(self, x=0.0, y=0.0, z=0.0, ry=0.0, rx=0.0, rz=0.0, scale=1.0):
        saved = self._rotation, self._offset
        self._offset = self._rotation @ np.array([x, y, z], float) + self._offset
        self._rotation = self._rotation @ rotation(rx, ry, rz) * scale
        try:
            yield self
        finally:
            self._rotation, self._offset = saved

    def faces_guest(self, limit=-0.15) -> bool:
        """Whether the local +z side can be seen from the balcony; hidden sides get simpler parts."""
        out = self._rotation @ np.array([0, 0, 1.0])
        to_guest = np.array([0, 1.6, -5]) - self._offset
        return out @ to_guest / np.linalg.norm(to_guest) / np.linalg.norm(out) > limit

    def world(self, *p) -> list[float]:
        """World position of a local point, for lights, smoke and similar anchors."""
        return [round(float(v), 4) for v in self._rotation @ np.array(p, float) + self._offset]

    # ---- raw input ---------------------------------------------------------------------------------------------
    def add(self, position, normal, uv, index, colour, layer):
        n = len(position)
        position, normal = np.asarray(position, float), np.asarray(normal, float)
        colour = np.asarray(colour, float)
        tint = np.broadcast_to(colour, (n, 3)) if colour.ndim == 1 else colour
        self.parts.append(Mesh(
            position @ self._rotation.T + self._offset, normalised(normal @ self._rotation.T), np.asarray(uv, float),
            tint, np.full(n, layer, float), np.full(n, self.part, float), np.asarray(index, int).reshape(-1, 3)))

    def mesh(self) -> Mesh:
        return Mesh.merge(self.parts)

    # ---- primitives ----------------------------------------------------------------------------------------------
    def box(self, centre, size, colour, layer=WOOD, bevel=0.02, grain=None, skip="", wonk=0.0):
        """A box with rounded edges. `skip` drops hidden main faces, e.g. "-y,+z"; `wonk` tilts it by hand-made degrees."""
        size = np.asarray(size, float)
        half = size / 2
        bevel = min(bevel, 0.42 * size.min())
        position = _CORNERS * (half - bevel * (1 - _FACE_AXIS))
        normal = _CORNERS * _FACE_AXIS
        dropped = {_FACE_NAMES[s] for s in skip.split(",") if s}
        index = [_MAIN[2 * f:2 * f + 2] for f in range(6) if f not in dropped]
        if bevel > 0:
            index.append(_CHAMFER)
        grain = int(np.argmax(size)) if grain is None else grain
        uv = np.empty((24, 2))
        for axis in range(3):
            rows = _FACE_AXIS[:, axis] == 1
            a, b = [k for k in range(3) if k != axis]
            if b == grain:
                a, b = b, a
            uv[rows] = position[rows][:, [a, b]]
        uv = uv / np.array(TILE[layer]) + self.rng.random(2)
        if wonk:
            position = position @ rotation(*(self.rng.normal(0, wonk, 3))).T
        self.add(position + np.asarray(centre, float), normal, uv, np.concatenate(index), colour, layer)

    def panel(self, centre, size, colour, layer=PAINT, bevel=0.01, grain=None):
        """A cheap board that is only seen from the front (+z): no back, chamfers around the front face only."""
        w, h, d = np.asarray(size, float) / 2
        bevel = min(bevel, 0.4 * min(w, h), d)
        corner = np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)], float)
        front = np.column_stack([corner * [w - bevel, h - bevel], np.full(4, d)])
        position, normal, index = [front], [np.tile([0, 0, 1.0], (4, 1))], [(0, 1, 2), (0, 2, 3)]
        for i in range(4):
            j = (i + 1) % 4
            out = np.append(corner[i] + corner[j], 0) / 2
            rim = corner[[i, j]] * [w, h]
            side = np.array([[*rim[0], -d], [*rim[1], -d], [*rim[1], d - bevel], [*rim[0], d - bevel]])
            k = 4 + 4 * i
            index += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
            if bevel > 0:
                index += [(k + 3, k + 2, j), (k + 3, j, i)]
            position.append(side)
            normal.append(np.tile(out, (4, 1)))
        position = np.concatenate(position)
        uv = position[:, :2] + np.abs(position[:, 2:])
        if (h > w if grain is None else grain == 1):
            uv = uv[:, ::-1]
        self.add(position + np.asarray(centre, float), np.concatenate(normal), uv / np.array(TILE[layer]) + self.rng.random(2), index, colour, layer)

    def surface(self, points, colour, layer, uv=None, flip=False, wrap_u=False):
        """A smooth grid of points (nu, nv, 3). With wrap_u the first and last rows are the same edge."""
        points = np.asarray(points, float)
        nu, nv, _ = points.shape
        du = np.gradient(points, axis=0)
        dv = np.gradient(points, axis=1)
        if wrap_u:
            du[0] = du[-1] = (points[1] - points[-2]) / 2
        normal = np.cross(du, dv)
        if flip:
            normal = -normal
        if uv is None:
            along_u = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points[:, nv // 2], axis=0), axis=1))])
            along_v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points[nu // 2], axis=0), axis=1))])
            uv = np.stack(np.meshgrid(along_u, along_v, indexing="ij"), -1) / np.array(TILE[layer]) + self.rng.random(2)
        i = np.arange(nu * nv).reshape(nu, nv)
        a, b, c, d = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
        index = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
        if flip:
            index = index[:, ::-1]
        flat = points.reshape(-1, 3)
        area = np.linalg.norm(np.cross(flat[index[:, 1]] - flat[index[:, 0]], flat[index[:, 2]] - flat[index[:, 0]]), axis=1)
        if np.ndim(colour) == 3:
            colour = np.asarray(colour).reshape(-1, 3)
        self.add(flat, normal.reshape(-1, 3), uv.reshape(-1, 2), index[area > 1e-9], colour, layer)

    def lathe(self, profile, colour, layer=PAINT, sides=12, centre=(0, 0, 0), crease=40.0):
        """Turns a profile [(radius, y), ...] listed from the bottom to the top around the Y axis."""
        profile = np.asarray(profile, float)
        d = np.diff(profile, axis=0)
        segment_normal = normalised(np.stack([d[:, 1], -d[:, 0]], 1))
        rings, normals, lengths, links = [], [], [], []
        length = 0.0
        for k in range(len(d)):  # every segment gets two rings; their normals merge where the profile is smooth
            n0 = n1 = segment_normal[k]
            if k > 0 and np.dot(segment_normal[k - 1], n0) > np.cos(np.radians(crease)):
                n0 = normalised(segment_normal[k - 1] + n0)
            if k < len(d) - 1 and np.dot(segment_normal[k + 1], n1) > np.cos(np.radians(crease)):
                n1 = normalised(segment_normal[k + 1] + n1)
            rings += [profile[k], profile[k + 1]]
            normals += [n0, n1]
            step = np.linalg.norm(d[k])
            lengths += [length, length + step]
            length += step
            links.append((2 * k, 2 * k + 1))
        angle = np.linspace(0, 2 * np.pi, sides + 1)
        ring, normal = np.array(rings), np.array(normals)
        c, s = np.cos(angle), np.sin(angle)
        position = np.stack([ring[:, :1] * c, np.repeat(ring[:, 1:], sides + 1, 1), ring[:, :1] * s], -1)
        normal = np.stack([normal[:, :1] * c, np.repeat(normal[:, 1:], sides + 1, 1), normal[:, :1] * s], -1)
        around = angle * max(profile[:, 0].max(), 0.01)
        uv = np.stack([np.repeat(np.array(lengths)[:, None], sides + 1, 1), np.repeat(around[None], len(ring), 0)], -1)
        index = []
        for r0, r1 in links:
            a = r0 * (sides + 1) + np.arange(sides)
            b = r1 * (sides + 1) + np.arange(sides)
            if ring[r0, 0] > 1e-6:
                index.append(np.stack([a, b, a + 1], 1))
            if ring[r1, 0] > 1e-6:
                index.append(np.stack([a + 1, b, b + 1], 1))
        self.add(position.reshape(-1, 3) + np.asarray(centre, float), normal.reshape(-1, 3),
                 uv.reshape(-1, 2) / np.array(TILE[layer]) + self.rng.random(2), np.concatenate(index), colour, layer)

    def ball(self, centre, radius, colour, layer=PAINT, sides=10, rings=6, squash=1.0):
        a = np.linspace(-np.pi / 2, np.pi / 2, rings + 1)
        self.lathe(np.stack([radius * np.cos(a), radius * squash * np.sin(a)], 1), colour, layer, sides, centre, crease=180)

    def cylinder(self, a, b, radius, colour, layer=WOOD, sides=8, radius_b=None, caps=True, chamfer=0.0):
        """A round bar from a to b."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        length = np.linalg.norm(b - a)
        radius_b = radius if radius_b is None else radius_b
        profile = [(radius, 0), (radius_b, length)]
        if chamfer:
            profile = [(radius - chamfer, 0), (radius, chamfer), (radius_b, length - chamfer), (radius_b - chamfer, length)]
        if caps:
            profile = [(0, 0)] + profile + [(0, length)]
        y = (b - a) / length
        x = normalised(np.cross(y, [0, 0, 1] if abs(y[2]) < 0.9 else [1, 0, 0]))
        frame = np.stack([x, y, np.cross(x, y)], 1)
        saved = self._rotation, self._offset
        self._offset = self._rotation @ a + self._offset
        self._rotation = self._rotation @ frame
        self.lathe(profile, colour, layer, sides)
        self._rotation, self._offset = saved

    def disc(self, centre, radius, colour, layer=WOOD, sides=6):
        """A flat round face looking to +z."""
        a = np.arange(sides) * 2 * np.pi / sides
        flat = np.stack([radius * np.cos(a), radius * np.sin(a)], 1)
        self.add(np.column_stack([flat, np.zeros(sides)]) + np.asarray(centre, float), np.tile([0, 0, 1.0], (sides, 1)),
                 flat / np.array(TILE[layer]) + self.rng.random(2), [(0, i, i + 1) for i in range(1, sides - 1)], colour, layer)

    def tube(self, path, radius, colour, layer=METAL, sides=6, cap=True):
        """A bent bar along a path; radius may be one number or one per point."""
        path = np.asarray(path, float)
        n = len(path)
        radius = np.broadcast_to(np.asarray(radius, float), (n,))
        tangent = normalised(np.gradient(path, axis=0))
        side = np.cross(tangent[0], [0, 1, 0] if abs(tangent[0][1]) < 0.9 else [1, 0, 0])
        rows, normals = [], []
        angle = np.linspace(0, 2 * np.pi, sides + 1)
        for k in range(n):  # carry the frame along so that the tube does not twist
            side = normalised(side - tangent[k] * np.dot(side, tangent[k]))
            up = np.cross(tangent[k], side)
            normal = np.cos(angle)[:, None] * side + np.sin(angle)[:, None] * up
            rows.append(path[k] + normal * radius[k])
            normals.append(normal)
        i = np.arange(n * (sides + 1)).reshape(n, sides + 1)
        a, b, c, d = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
        index = np.concatenate([np.stack([a, c, b], 1), np.stack([a, d, c], 1)])
        length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        uv = np.stack(np.broadcast_arrays(length[:, None], angle[None] * radius.max()), -1)
        self.add(np.concatenate(rows), np.concatenate(normals), uv.reshape(-1, 2) / np.array(TILE[layer]) + self.rng.random(2),
                 index, colour, layer)
        if cap:
            for k, sign in ((0, -1), (n - 1, 1)):
                fan = np.stack([np.zeros(sides - 2, int), np.arange(1, sides - 1), np.arange(2, sides)], 1)
                self.add(rows[k][:-1], np.repeat(tangent[k][None] * sign, sides, 0), np.zeros((sides, 2)) + self.rng.random(2),
                         fan if sign > 0 else fan[:, ::-1], colour, layer)

    def plate(self, outline, thickness, colour, layer=PAINT, bevel=0.0, holes=()):
        """An outline in the local XY plane, extruded to z = 0..thickness, front edges chamfered."""
        rings = [np.asarray(outline, float)] + [np.asarray(h, float) for h in holes]
        for i, ring in enumerate(rings):  # outline counter-clockwise, holes clockwise
            area = np.sum(ring[:, 0] * np.roll(ring[:, 1], -1) - np.roll(ring[:, 0], -1) * ring[:, 1])
            if (area > 0) != (i == 0):
                rings[i] = ring[::-1]
        inset = []
        for ring in rings:
            edge = normalised(np.roll(ring, -1, 0) - ring)
            out = np.stack([edge[:, 1], -edge[:, 0]], 1)
            corner = np.roll(out, 1, 0) + out
            corner /= np.maximum(np.sum(corner * out, 1, keepdims=True), 0.35)
            inset.append(ring - corner * bevel)
        flat = np.concatenate(inset)
        tris = mapbox_earcut.triangulate_float64(flat, np.cumsum([len(r) for r in inset]).astype(np.uint32)).reshape(-1, 3).astype(int)
        e1, e2 = flat[tris[:, 1]] - flat[tris[:, 0]], flat[tris[:, 2]] - flat[tris[:, 0]]
        clockwise = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0] < 0
        tris[clockwise] = tris[clockwise][:, ::-1]
        offset = self.rng.random(2)
        self.add(np.column_stack([flat, np.full(len(flat), thickness)]), np.tile([0, 0, 1.0], (len(flat), 1)),
                 flat / np.array(TILE[layer]) + offset, tris, colour, layer)
        for ring, inner in zip(rings, inset):
            nxt = np.roll(ring, -1, 0)
            edge = normalised(nxt - ring)
            out = np.column_stack([edge[:, 1], -edge[:, 0], np.zeros(len(ring))])
            m = len(ring)
            z1 = thickness - bevel
            wall = np.stack([np.column_stack([ring, np.zeros(m)]), np.column_stack([nxt, np.zeros(m)]),
                             np.column_stack([nxt, np.full(m, z1)]), np.column_stack([ring, np.full(m, z1)])], 1)
            quad = (np.arange(m)[:, None, None] * 4 + np.array([[0, 1, 2], [0, 2, 3]])).reshape(-1, 3)
            self.add(wall.reshape(-1, 3), np.repeat(out, 4, 0), wall.reshape(-1, 3)[:, :2] / np.array(TILE[layer]) + offset, quad, colour, layer)
            if bevel > 0:
                front = np.array([0, 0, 1.0])
                chamfer = np.stack([wall[:, 3], wall[:, 2], np.column_stack([np.roll(inner, -1, 0), np.full(m, thickness)]),
                                    np.column_stack([inner, np.full(m, thickness)])], 1)
                normal = np.stack([out, out, np.tile(front, (m, 1)), np.tile(front, (m, 1))], 1)
                self.add(chamfer.reshape(-1, 3), normal.reshape(-1, 3), chamfer.reshape(-1, 3)[:, :2] / np.array(TILE[layer]) + offset,
                         quad, colour, layer)

    # ---- snow and ice ----------------------------------------------------------------------------------------------
    def snow_pad(self, centre, size, thickness=0.12, segments=(7, 5), lump=0.25, colour=(1, 1, 1), heap=False):
        """A soft cushion of snow lying on something; `centre` is on the surface below it. A heap is round and runs out flat."""
        nu, nv = segments
        edge = lambda n: np.sin(np.linspace(-1, 1, n) * np.pi / 2)
        u, v = np.meshgrid(edge(nu), edge(nv), indexing="ij")
        rim = np.maximum(np.abs(u), np.abs(v))
        height = np.cos(rim * np.pi / 2) ** 2 if heap else np.sqrt(np.clip(1 - rim ** 4, 0, 1))
        bumps, wobble = smooth_noise(self.rng, (nu, nv), 1.3), smooth_noise(self.rng, (nu, nv), 1.3)
        round_corner = 1 - 0.12 * (u * v) ** 2
        if heap:  # squeeze the square into a disc
            u, v = u * np.sqrt(1 - v ** 2 / 2), v * np.sqrt(1 - u ** 2 / 2)
        points = np.stack([u * size[0] / 2 * round_corner * (1 + 0.05 * bumps), thickness * height * (1 + lump * bumps),
                           v * size[1] / 2 * round_corner * (1 + 0.05 * wobble)], -1)
        self.surface(points + np.asarray(centre, float), colour, SNOW, flip=True)

    def icicles(self, a, b, count, length=(0.12, 0.5), radius=0.028, fine=False):
        """A row of icicles hanging from the line a-b, long ones between groups of short ones."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        t = np.sort(self.rng.random(count))
        for k in t:
            size = length[0] + (length[1] - length[0]) * self.rng.random() ** 2.4
            r = radius * (0.6 + 0.8 * size / length[1])
            top = a + (b - a) * k
            lean = self.rng.normal(0, 0.03, 2) * size
            profile = np.linspace(0, 1, 9) if fine else np.array([0, 0.3, 0.68, 1.0])
            thickness = 1.25 - 1.6 * profile + 0.39 * profile ** 2
            if fine:  # drops that froze on their way down
                thickness *= 1 + 0.13 * np.sin(profile * self.rng.uniform(14, 20) + self.rng.uniform(0, 6))
            path = top + np.stack([lean[0] * profile ** 2, -size * profile, lean[1] * profile ** 2], 1)
            self.tube(path, r * thickness, (0.86, 0.93, 0.97), ICE, sides=8 if fine else 3 if r < 0.03 else 5, cap=False)


def smooth_noise(rng, shape, sigma=1.0) -> np.ndarray:
    """Smooth random field with zero mean and roughly -1..1."""
    from scipy.ndimage import gaussian_filter
    field_ = gaussian_filter(rng.normal(size=shape), sigma, mode="nearest")
    return field_ / max(np.abs(field_).max(), 1e-6)


def smoothstep(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)
