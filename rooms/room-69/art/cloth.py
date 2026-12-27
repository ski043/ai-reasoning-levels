"""Lets the bedding fall into place: a small cloth simulation with air inside.

usage: python art/cloth.py <output folder>

Bags of cloth (two layers sewn together) are inflated and dropped onto the bed. Every
edge keeps its length (extended position based dynamics), seams hold the quilted
layers together, and nothing may sink into the mattress or into what already lies there.
"""
import math
import sys
from pathlib import Path

import numpy as np
from numba import njit
from scipy.spatial import cKDTree

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

# centre, half size, rounding of the solid parts of the bed
SOLIDS = np.array([
    (0, 0.46, -1.82, 0.93, 0.12, 1.07, 0.07),  # mattress
    (0, 0.80, -2.97, 1.05, 0.60, 0.09, 0.03),  # headboard
    (0, 0.31, -0.695, 1.01, 0.31, 0.025, 0.02),  # footboard
    (0, -0.5, 0, 5, 0.5, 5, 0.0),  # floor
])


@njit(cache=True)
def solve(p, q, pairs, rest, soft, h):
    """Moves both ends of every pair towards its proper distance."""
    for k in range(pairs.shape[0]):
        a, b = pairs[k]
        dx, dy, dz = p[a, 0] - p[b, 0], p[a, 1] - p[b, 1], p[a, 2] - p[b, 2]
        d = math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9
        s = -(d - rest[k]) / (2 + soft[k] / (h * h)) / d
        p[a, 0] += s * dx; p[a, 1] += s * dy; p[a, 2] += s * dz
        p[b, 0] -= s * dx; p[b, 1] -= s * dy; p[b, 2] -= s * dz


@njit(cache=True)
def push_out(p, q, solids, gap, grip):
    """Keeps points outside the rounded boxes, with friction."""
    for i in range(p.shape[0]):
        for s in range(solids.shape[0]):
            cx, cy, cz, hx, hy, hz, r = solids[s]
            dx, dy, dz = p[i, 0] - cx, p[i, 1] - cy, p[i, 2] - cz
            ax, ay, az = abs(dx) - hx + r, abs(dy) - hy + r, abs(dz) - hz + r
            mx, my, mz = max(ax, 0.0), max(ay, 0.0), max(az, 0.0)
            out = math.sqrt(mx * mx + my * my + mz * mz)
            dist = out + min(max(ax, ay, az), 0.0) - r - gap
            if dist >= 0:
                continue
            if out > 1e-9:
                nx, ny, nz = mx / out, my / out, mz / out
            else:
                nx, ny, nz = 0.0, 0.0, 0.0
                if ax >= ay and ax >= az:
                    nx = 1.0
                elif ay >= az:
                    ny = 1.0
                else:
                    nz = 1.0
            nx, ny, nz = math.copysign(nx, dx), math.copysign(ny, dy), math.copysign(nz, dz)
            p[i, 0] -= dist * nx; p[i, 1] -= dist * ny; p[i, 2] -= dist * nz
            tx, ty, tz = p[i, 0] - q[i, 0], p[i, 1] - q[i, 1], p[i, 2] - q[i, 2]
            along = tx * nx + ty * ny + tz * nz
            tx, ty, tz = tx - along * nx, ty - along * ny, tz - along * nz
            slip = math.sqrt(tx * tx + ty * ty + tz * tz)
            hold = min(1.0, grip * -dist / (slip + 1e-9)) if slip > 1e-9 else 0.0
            p[i, 0] -= hold * tx; p[i, 1] -= hold * ty; p[i, 2] -= hold * tz


@njit(cache=True)
def inflate(p, v, triangles, pressures, mass, h):
    for k in range(triangles.shape[0]):
        a, b, c = triangles[k]
        ux, uy, uz = p[b, 0] - p[a, 0], p[b, 1] - p[a, 1], p[b, 2] - p[a, 2]
        wx, wy, wz = p[c, 0] - p[a, 0], p[c, 1] - p[a, 1], p[c, 2] - p[a, 2]
        f = pressures[k] / 6 / mass * h
        nx, ny, nz = (uy * wz - uz * wy) * f, (uz * wx - ux * wz) * f, (ux * wy - uy * wx) * f
        for i in (a, b, c):
            v[i, 0] += nx; v[i, 1] += ny; v[i, 2] += nz


class Bag:
    def __init__(self, name, width, depth, nx, nz, center, tilt=0.0, turn=0.0, gap=0.01, ears=0.0, seams=None, waves=0.0):
        self.name = name
        index, points, quads, uvs = {}, [], [], []
        def put(i, j, side):
            key = (i, j, 0 if i in (0, nx) or j in (0, nz) else side)
            if key not in index:
                u, w = i / nx * 2 - 1, j / nz * 2 - 1
                pinch = 1 - ears * (abs(u) * abs(w)) ** 3
                index[key] = len(points)
                lift = waves * (math.sin(u * 5.3 + 1) * math.cos(w * 3.1) + 0.6 * math.sin(u * 9 + w * 6 + 2))
                points.append((u * width / 2 * pinch, lift + key[2] * gap, w * depth / 2 * pinch))
            return index[key]
        pairs, rest, soft = [], [], []
        flat = lambda i, j: np.array([i / nx * width, j / nz * depth])
        def tie(a, b, softness):
            pairs.append((put(*a), put(*b)))
            rest.append(np.linalg.norm(flat(*a[:2]) - flat(*b[:2])))
            soft.append(softness)
        for side in (1, -1):
            for i in range(nx + 1):
                for j in range(nz + 1):
                    put(i, j, side)
                    if i < nx: tie((i, j, side), (i + 1, j, side), 2e-6)
                    if j < nz: tie((i, j, side), (i, j + 1, side), 2e-6)
                    if i < nx and j < nz:
                        tie((i, j, side), (i + 1, j + 1, side), 6e-5)
                        tie((i + 1, j, side), (i, j + 1, side), 6e-5)
                    if i < nx - 1: tie((i, j, side), (i + 2, j, side), 5e-4)
                    if j < nz - 1: tie((i, j, side), (i, j + 2, side), 5e-4)
                    if i < nx and j < nz:
                        quad = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)][::side]
                        quads.append([put(a, b, side) for a, b in quad])
                        uvs.append([(a / nx * width, b / nz * depth) for a, b in quad])
        if seams:
            for i in range(1, nx):
                for j in range(1, nz):
                    if i % seams == 0 or j % seams == 0:
                        pairs.append((put(i, j, 1), put(i, j, -1)))
                        rest.append(0.012)
                        soft.append(1e-6)
        self.grid = np.array([[(put(i, j, 1), put(i, j, -1)) for j in range(nz + 1)] for i in range(nx + 1)])
        a, b = math.radians(tilt), math.radians(turn)
        lean = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
        yaw = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]])
        self.p = np.array(points) @ (yaw @ lean).T + np.array(center)
        self.v = np.zeros_like(self.p)
        self.pairs, self.rest, self.soft = np.array(pairs), np.array(rest), np.array(soft)
        self.quads, self.uvs = np.array(quads, np.int32), np.array(uvs, np.float32)
        self.triangles = np.concatenate([self.quads[:, [0, 1, 2]], self.quads[:, [0, 2, 3]]])
        self.filling = np.ones(len(self.triangles))
        if seams:  # no two quilted squares hold the same amount of down
            middle = self.uvs.mean(1) / (width / nx * seams)
            cell = np.floor(middle).astype(int) @ [1, 31]
            self.filling = np.tile(np.random.default_rng(3).uniform(0.55, 1.35, cell.max() + 1)[cell], 2)

    def fall(self, seconds, pressure, weight, others=(), grip=0.6, drag=1.2, shrink=0.0, gap=0.006):
        order = np.random.default_rng(0).permutation(len(self.pairs))  # no preferred direction
        pairs, rest, soft = self.pairs[order], self.rest[order], self.soft[order]
        mass, h = weight / len(self.p), 1 / 480
        obstacle = None
        if others:
            obstacle = np.concatenate([o.p for o in others])
            normals = np.concatenate([o.normals() for o in others])
            tree = cKDTree(obstacle)
        steps = int(seconds / h)
        for step in range(steps):
            q = self.p.copy()
            grow = min(1, step / (steps * 0.3))
            inflate(self.p, self.v, self.triangles, pressure * grow * self.filling, mass, h)
            self.v[:, 1] -= 9.81 * h
            self.v *= max(0.0, 1 - drag * h * (1 + 6 * (step / steps) ** 3))
            self.p += self.v * h
            solve(self.p, q, pairs, rest * (1 - shrink * grow), soft, h)
            push_out(self.p, q, SOLIDS, 0.004, grip)
            if obstacle is not None:
                far, near = tree.query(self.p, k=1, distance_upper_bound=0.09)
                hit = np.isfinite(far)
                n = normals[near[hit]]
                depth = np.einsum("ij,ij->i", self.p[hit] - obstacle[near[hit]], n) - gap
                inside = depth < 0
                rows = np.flatnonzero(hit)[inside]
                n, depth = n[inside], depth[inside]
                self.p[rows] -= np.maximum(depth, -0.01)[:, None] * n
                slip = self.p[rows] - q[rows]
                slip -= np.einsum("ij,ij->i", slip, n)[:, None] * n
                self.p[rows] -= slip * grip
            self.v = (self.p - q) / h
        print(self.name, "fell", self.p.min(0).round(2), self.p.max(0).round(2), "speed", np.abs(self.v).max().round(3), flush=True)

    def normals(self):
        n = np.zeros_like(self.p)
        t = self.triangles
        face = np.cross(self.p[t[:, 1]] - self.p[t[:, 0]], self.p[t[:, 2]] - self.p[t[:, 0]])
        for k in range(3):
            np.add.at(n, t[:, k], face)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

    def settle(self, below, gap=0.012, thick=0.008):
        """Lays a thin blanket cleanly over what carries it: the fall only looks at corners, so faces may cut into each other."""
        share = (np.arange(5) + 0.5) / 5
        u, w = (a.ravel() for a in np.meshgrid(share, share))
        weights = np.stack([(1 - u) * (1 - w), u * (1 - w), u * w, (1 - u) * w])
        ground = np.einsum("qck,cs->qsk", below.p[below.quads], weights).reshape(-1, 3)
        normals = np.einsum("qck,cs->qsk", below.normals()[below.quads], weights).reshape(-1, 3)
        normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        tree = cKDTree(ground)
        middle = self.p[self.grid].mean(2)
        for _ in range(16):
            middle[1:-1, 1:-1] += 0.3 * ((middle[:-2, 1:-1] + middle[2:, 1:-1] + middle[1:-1, :-2] + middle[1:-1, 2:]) / 4 - middle[1:-1, 1:-1])
            _, near = tree.query(middle)
            high = np.einsum("ijk,ijk->ij", middle - ground[near], normals[near])
            middle += np.maximum(0, gap + thick / 2 - high)[..., None] * normals[near]
        up = np.cross(np.gradient(middle, axis=1), np.gradient(middle, axis=0))
        up /= np.linalg.norm(up, axis=2, keepdims=True)
        self.p[self.grid[..., 0]] = middle + up * thick / 2
        self.p[self.grid[..., 1]] = middle - up * thick / 2
        for rim in (np.s_[0, :], np.s_[-1, :], np.s_[:, 0], np.s_[:, -1]):  # sewn together
            self.p[self.grid[rim][:, 0]] = middle[rim]

    def save(self):
        uvs = self.uvs.copy()  # the underside is folded open along one edge, so that both sides lie next to each other
        under = len(uvs) // 2
        uvs[under:, :, 1] = 2 * uvs[..., 1].max() - uvs[under:, :, 1]
        np.savez(OUT / f"{self.name}.npz", verts=self.p.astype(np.float32), faces=self.quads, uvs=uvs)


def main():
    back = [
        Bag("pillow1", 0.86, 0.62, 34, 25, (-0.48, 0.93, -2.66), 66, 2, ears=0.05),
        Bag("pillow2", 0.86, 0.62, 34, 25, (0.48, 0.93, -2.66), 66, -3, ears=0.05),
    ]
    for pillow in back:
        pillow.fall(1.6, 190, 1.1, grip=0.9)
    duvet = Bag("duvet", 2.56, 1.74, 128, 87, (0.02, 0.82, -1.36), 0, 1.6, seams=16, waves=0.035)
    duvet.fall(2.2, 52, 2.6, back, grip=0.35, shrink=-0.06)
    throw = Bag("throw", 2.5, 0.66, 100, 26, (-0.02, 1.0, -1.20), 0, -3, gap=0.007, waves=0.012)
    throw.fall(1.8, 3, 1.4, [duvet], grip=0.45, shrink=-0.03, gap=0.016)
    throw.settle(duvet)
    for bag in [*back, duvet, throw]:
        bag.save()


if __name__ == "__main__":
    main()
