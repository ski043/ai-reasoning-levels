"""Light map UVs: charts and packing by xatlas, one atlas for many meshes; and the repair of what baking leaves empty."""
from __future__ import annotations

import numpy as np
import xatlas

from village_kit import Mesh


def unwrap(meshes: list[tuple[Mesh, float]], resolution: int, first_guess: float) -> tuple[list[Mesh], list[np.ndarray], float]:
    """meshes: (mesh, texel density factor). Returns re-indexed meshes, their light map UVs and the texels per metre."""
    density = first_guess
    while True:
        atlas = xatlas.Atlas()
        for mesh, factor in meshes:
            atlas.add_mesh((mesh.position * factor).astype(np.float32), mesh.index.astype(np.uint32), mesh.normal.astype(np.float32))
        chart, pack = xatlas.ChartOptions(), xatlas.PackOptions()
        chart.max_iterations = 1
        chart.max_cost = 3.0
        pack.resolution = resolution
        pack.texels_per_unit = density
        pack.padding = 2
        pack.bilinear = True
        pack.rotate_charts = True
        atlas.generate(chart, pack)
        print(f"  {density:.1f} texels/m -> {atlas.chart_count} charts, {atlas.atlas_count} atlas(es), {atlas.width}x{atlas.height}, {atlas.utilization:.0%} used", flush=True)
        if atlas.atlas_count == 1 and max(atlas.width, atlas.height) <= resolution:
            break
        density *= 0.93
    stretch = np.array([atlas.width, atlas.height]) / resolution
    out, uvs = [], []
    for i, (mesh, _) in enumerate(meshes):
        origin, index, uv = atlas[i]
        out.append(Mesh(*(getattr(mesh, k)[origin] for k in ("position", "normal", "uv", "tint", "layer", "part")), index=index.astype(int)))
        uvs.append(uv * stretch)
    return out, uvs, density


def surface_samples(mesh: Mesh, uv: np.ndarray, size: int, spacing=0.5):
    """Points all over the surface, dense enough for the atlas. Yields (column, row, position, normal), in texels."""
    corner = uv[mesh.index] * size - 0.5
    longest = np.max([np.linalg.norm(corner[:, i] - corner[:, i - 1], axis=1) for i in range(3)], axis=0)
    steps = np.ceil(longest / spacing).astype(int) + 1
    for n in np.unique(steps):
        i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1), indexing="ij")
        inside = i + j <= n
        weight = np.stack([i[inside], j[inside], n - i[inside] - j[inside]], 1) / n
        chosen = np.flatnonzero(steps == n)
        for part in np.array_split(chosen, max(1, len(chosen) * len(weight) // 2_000_000)):
            at = np.einsum("wc,tcd->twd", weight, corner[part]).reshape(-1, 2)
            position = np.einsum("wc,tcd->twd", weight, mesh.position[mesh.index[part]]).reshape(-1, 3)
            normal = np.einsum("wc,tcd->twd", weight, mesh.normal[mesh.index[part]]).reshape(-1, 3)
            yield at[:, 0], at[:, 1], position, normal


def fill_gaps(image: np.ndarray, mesh: Mesh, uv: np.ndarray) -> np.ndarray:
    """Charts narrower than a texel get no light from the baker, and the rims of all charts only some.

    Every texel that the page may read is filled from the baked texel that is nearest in space and faces the same way.
    The rest of the atlas is filled softly, which keeps the files small.
    """
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    from scipy.spatial import cKDTree
    size = len(image)
    baked = (image[..., 3] > 0.5).ravel()
    colour = image[..., :3].reshape(-1, 3).copy()
    place, off = np.zeros((size * size, 6), np.float32), np.full(size * size, np.inf, np.float32)
    for column, row, position, normal in surface_samples(mesh, uv, size):
        feature = np.column_stack([position, normal * 0.25]).astype(np.float32)
        for dc, dr in ((0, 0), (1, 0), (0, 1), (1, 1)):
            c, r = np.floor(column).astype(int) + dc, np.floor(row).astype(int) + dr
            texel = np.clip(r, 0, size - 1) * size + np.clip(c, 0, size - 1)
            distance = ((c - column) ** 2 + (r - row) ** 2).astype(np.float32)
            better = np.flatnonzero(distance < off[texel])
            better = better[np.argsort(-distance[better], kind="stable")]  # the nearest sample is written last
            off[texel[better]], place[texel[better]] = distance[better], feature[better]
    needed = np.isfinite(off)
    source, wanted = np.flatnonzero(baked & needed), np.flatnonzero(~baked & needed)
    nearest = cKDTree(place[source], balanced_tree=False, compact_nodes=False).query(place[wanted], workers=-1)[1]
    colour[wanted] = colour[source[nearest]]
    print(f"  {len(wanted)} of {needed.sum()} texels filled from their neighbours in space", flush=True)

    known = needed.reshape(size, size)
    colour = colour.reshape(size, size, 3)
    weight = gaussian_filter(known.astype(np.float32), 3)
    soft = np.stack([gaussian_filter(colour[..., k] * known, 3) for k in range(3)], -1) / np.maximum(weight, 1e-6)[..., None]
    far = colour[tuple(distance_transform_edt(~known, return_distances=False, return_indices=True))]
    empty = np.where((weight > 0.01)[..., None], soft, far)
    return np.where(known[..., None], colour, empty)
