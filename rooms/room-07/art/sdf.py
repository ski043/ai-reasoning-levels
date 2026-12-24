"""Sculpting with distance fields: soft shapes that melt into each other, turned into a mesh by OpenVDB."""
import math

import bpy
import numpy as np
import openvdb
from kit import link, set_tint


class Clay:
    """A block of space, `lo` to `hi`, in which distances are measured every `step` metres."""

    def __init__(self, lo, hi, step):
        self.lo, self.step = np.asarray(lo, np.float32), step
        n = np.ceil((np.asarray(hi) - self.lo) / step).astype(int) + 1
        axes = [self.lo[i] + step * np.arange(n[i], dtype=np.float32) for i in range(3)]
        self.x, self.y, self.z = np.meshgrid(*axes, indexing="ij")
        self.d = np.full(self.x.shape, 1e3, np.float32)

    def ellipsoid(self, c, r, turn=0.0, lean=0.0):
        """`turn` spins it around z, `lean` tips its x axis up. Degrees."""
        x, y, z = self.x - c[0], self.y - c[1], self.z - c[2]
        a, b = math.radians(turn), math.radians(lean)
        x, y = x * math.cos(a) + y * math.sin(a), -x * math.sin(a) + y * math.cos(a)
        x, z = x * math.cos(b) + z * math.sin(b), -x * math.sin(b) + z * math.cos(b)
        k0 = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2)
        k1 = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2) + 1e-6
        return k0 * (k0 - 1) / k1

    def cone(self, a, b, ra, rb):
        """A round-ended rod from a to b."""
        a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
        ab = b - a
        px, py, pz = self.x - a[0], self.y - a[1], self.z - a[2]
        t = np.clip((px * ab[0] + py * ab[1] + pz * ab[2]) / max(float(ab @ ab), 1e-9), 0, 1)
        return np.sqrt((px - t * ab[0]) ** 2 + (py - t * ab[1]) ** 2 + (pz - t * ab[2]) ** 2) - (ra + (rb - ra) * t)

    def chain(self, points, radii, k=0.0):
        d = None
        for a, b, ra, rb in zip(points, points[1:], radii, radii[1:]):
            e = self.cone(a, b, ra, rb)
            d = e if d is None else melt(d, e, k)
        return d

    def add(self, d, k=0.0):
        self.d = melt(self.d, d, k)

    def cut(self, d, k=0.0):
        self.d = -melt(-self.d, d, k)

    def sample(self, field, p):
        """Reads a field at points, linearly."""
        q = (np.asarray(p, np.float32) - self.lo) / self.step
        i = np.clip(np.floor(q).astype(int), 0, np.array(field.shape) - 2)
        f = np.clip(q - i, 0, 1)
        out = 0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    w = np.where(dx, f[:, 0], 1 - f[:, 0]) * np.where(dy, f[:, 1], 1 - f[:, 1]) * np.where(dz, f[:, 2], 1 - f[:, 2])
                    out = out + w * field[i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz]
        return out

    def mesh(self, name, mat, faces=None, coll="static", smooth=1):
        grid = openvdb.FloatGrid(1e3)
        grid.copyFromArray(self.d)
        pts, _, quads = grid.convertToPolygons(0.0, 0.0)
        pts = pts * self.step + self.lo
        me = bpy.data.meshes.new(name)
        me.from_pydata(pts.tolist(), [], quads[:, ::-1].tolist())
        me.materials.append(mat)
        me.uv_layers.new(name="UVMap")
        obj = link(bpy.data.objects.new(name, me), coll)
        from kit import apply_modifiers

        if smooth:
            m = obj.modifiers.new("s", "SMOOTH")
            m.factor, m.iterations = 0.5, smooth
        if faces:
            tris = 2 * len(quads)
            if tris > faces:
                m = obj.modifiers.new("d", "DECIMATE")
                m.ratio = faces / tris
        apply_modifiers(obj)
        me = obj.data
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        if sum(p.area * p.normal.dot(p.center - centre(me)) for p in me.polygons) < 0:
            me.flip_normals()
        set_tint(me, (1, 1, 1))
        return obj


def centre(me):
    from mathutils import Vector

    return sum((v.co for v in me.vertices), Vector()) / len(me.vertices)


def melt(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def corners(obj):
    """Vertex index and position of every face corner."""
    me = obj.data
    vi = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", vi)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    return vi, co.reshape(-1, 3)
