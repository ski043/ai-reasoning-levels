"""Builds the miniature village and hotel: geometry, light map UVs, baked light, GLB.

    python village.py build  --work <folder>                         models everything, about a minute
    python village.py bake   --work <folder> --light lamps|sky [--samples 512] [--only ground,village,hotel,trees,movers]
    python village.py export --work <folder> --out ../../public/assets

Needs the official bpy module (Blender 5.2) and numpy, scipy, pillow, xatlas, mapbox_earcut. The exported GLB is
compressed afterwards:  npx @gltf-transform/cli meshopt village-raw.glb village.glb --level high
"""
from __future__ import annotations

import argparse
import pickle
from pathlib import Path

import numpy as np

import village_layout as layout
import village_trees as trees

# Texel density of parts of the light map atlases, relative to the best ones.
DENSITY = {"walls": 0.45, "roof": 0.75, "front": 1.0, "entrance": 1.0,
           "track": 0.4, "tunnel": 0.55, "props": 1.0, "church": 1.0, "inn": 1.0}
TREE_TILES = 8  # the trees' light map is a grid of 8 x 8 tiles
LIGHTMAP = {"ground": 2048, "village": 2048, "hotel": 2048, "trees": 512}


def ground_mesh(ground: layout.Ground):
    """An irregular triangle mesh, dense where the snow bends, that ends in a rounded rim under the glass."""
    from scipy.ndimage import gaussian_filter, map_coordinates
    from scipy.spatial import Delaunay, cKDTree

    rng = np.random.default_rng(3)
    texel = 2 * ground.HALF / ground.n
    height = gaussian_filter(ground.height, 0.07 / texel)
    gz, gx = np.gradient(gaussian_filter(ground.height, 0.16 / texel), texel)
    bend = gaussian_filter(np.abs(np.gradient(gx, texel, axis=1)) + np.abs(np.gradient(gz, texel, axis=0)), 0.12 / texel)
    look = lambda field, x, z: map_coordinates(field, [(z - layout.CENTRE[1] + ground.HALF) / texel - 0.5, (x - layout.CENTRE[0] + ground.HALF) / texel - 0.5], order=1, mode="nearest")
    points = np.empty((0, 2))
    for spacing, threshold in ((1.0, 0.0), (0.5, 0.22), (0.27, 0.8)):
        axis = np.arange(-layout.SNOW_RADIUS, layout.SNOW_RADIUS, spacing)
        x, z = np.meshgrid(axis, axis)
        q = np.stack([x.ravel(), z.ravel()], 1) + rng.uniform(-0.28, 0.28, (x.size, 2)) * spacing + layout.CENTRE
        q = q[np.hypot(*(q - layout.CENTRE).T) < layout.SNOW_RADIUS - 0.4]
        q = q[look(bend, q[:, 0], q[:, 1]) >= threshold]
        if len(points):
            q = q[cKDTree(points).query(q)[0] > spacing * 0.55]
        points = np.vstack([points, q])
    boxes = np.min([layout.box_distance(points[:, 0], points[:, 1], *b) for b in layout.footprints()], axis=0)
    points = points[boxes > -0.7]
    around = np.linspace(0, 2 * np.pi, 181)[:-1]
    rim = np.stack([np.cos(around), np.sin(around)], 1)
    points = np.vstack([points, layout.CENTRE + rim * layout.SNOW_RADIUS])
    triangles = Delaunay(points).simplices
    y = look(height, points[:, 0], points[:, 1])
    position = np.column_stack([points[:, 0], y, points[:, 1]])
    up = np.cross(position[triangles[:, 1]] - position[triangles[:, 0]], position[triangles[:, 2]] - position[triangles[:, 0]])[:, 1]
    triangles = np.where(up[:, None] > 0, triangles, triangles[:, ::-1])
    n = len(position) - 180  # the rim curls down to the base
    rows, last = [], np.arange(n, n + 180)
    for reach, drop in ((0.12, 0.03), (0.24, 0.1), (0.3, 0.9)):
        ring = layout.CENTRE + rim * (layout.SNOW_RADIUS + reach)
        new = len(position) + np.arange(180)
        position = np.vstack([position, np.column_stack([ring[:, 0], y[n:n + 180] - drop, ring[:, 1]])])
        a, b, c, d = last, np.roll(last, -1), np.roll(new, -1), new
        rows += [np.stack([a, b, c], 1), np.stack([a, c, d], 1)]
        last = new
    return position, np.concatenate([triangles, *rows])


def ice_mesh(ground: layout.Ground):
    """A flat sheet over pond and brook; the snow banks hide its edge."""
    step = 0.4
    axis = np.arange(-ground.HALF, ground.HALF, step)
    x, z = np.meshgrid(axis + layout.CENTRE[0], axis + layout.CENTRE[1])
    row, column = [((v - c + ground.HALF) / (2 * ground.HALF) * ground.n).astype(int).clip(0, ground.n - 1) for v, c in ((z, layout.CENTRE[1]), (x, layout.CENTRE[0]))]
    wet = ground.open_water[row, column] > -0.5
    wet &= np.hypot(x - layout.CENTRE[0], z - layout.CENTRE[1]) < layout.TRACK_RADIUS - 1.2
    from scipy.ndimage import binary_dilation
    corner = binary_dilation(wet, iterations=1)
    cell = corner[:-1, :-1] & corner[1:, :-1] & corner[1:, 1:] & corner[:-1, 1:]
    i = np.arange(x.size).reshape(x.shape)
    a, b, c, d = i[:-1, :-1][cell], i[1:, :-1][cell], i[1:, 1:][cell], i[:-1, 1:][cell]
    index = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
    used, index = np.unique(index, return_inverse=True)
    position = np.column_stack([x.ravel()[used], np.full(len(used), layout.ICE_Y), z.ravel()[used]])
    return position, index.reshape(-1, 3)


def build(work: Path):
    import village_hotel
    import village_houses
    import village_props
    from village_unwrap import unwrap

    ground = layout.Ground(2048)
    scenes = {**village_houses.build_houses(), **village_props.build_props(ground)}
    hotel = village_hotel.build_hotel()
    movers = village_props.movers()
    data = dict(groups={}, lights=[], smoke=[], halos=[])
    for name, members, guess in (("village", scenes, 22.0), ("hotel", hotel, 36.0)):
        print(name, sum(s.mesh().triangles for s in members.values()), "triangles")
        meshes, uvs, _ = unwrap([(s.mesh(), DENSITY.get(k, 0.9)) for k, s in members.items()], LIGHTMAP[name], guess)
        merged = type(meshes[0]).merge(meshes)
        data["groups"][name] = (merged, np.concatenate(uvs))
        for s in members.values():
            data["lights"] += s.lights
            data["smoke"] += s.smoke
            data["halos"] += s.halos
    data["movers"] = movers.mesh()
    data["ground"], data["ice"] = ground_mesh(ground), ice_mesh(ground)
    rng = np.random.default_rng(8)
    x, z, high = layout.CHRISTMAS_TREE
    planted = [layout.Tree(x, z, high, 0.25, 0.1), layout.Tree(-1.75, -6.9, 1.75, 0.55, 0.0), layout.Tree(1.75, -6.9, 1.75, 0.55, 0.0)] + layout.plant_trees()
    assert len(planted) <= TREE_TILES ** 2, len(planted)
    data["trees"] = [dict(x=t.x, y=float(ground.at(t.x, t.z)) + 0.01 * t.height + (0.05 if t.height < 2 else 0), z=t.z, height=t.height, turn=float(rng.uniform(0, 6.283)),
                          frost=t.frost, hue=t.hue, size=trees.size_class(t.height), tile=i) for i, t in enumerate(planted)]
    data["strings"] = village_props.light_strings(ground)
    brush = [trees.brush(i).triangles for i in range(4)]
    counts = {k: v[0].triangles for k, v in data["groups"].items()} | {
        "movers": data["movers"].triangles, "ground": len(data["ground"][1]), "ice": len(data["ice"][1]),
        "trees": sum(brush[t["size"]] for t in data["trees"])}
    print(counts, "=", sum(counts.values()), "triangles;", len(data["trees"]), "trees,", len(data["lights"]), "lights,", len(data["strings"]), "strings")
    work.mkdir(parents=True, exist_ok=True)
    for stale in work.glob("partial-*.npz"):
        stale.unlink()
    pickle.dump(data, open(work / "village.pickle", "wb"))
    np.savez(work / "ground.npz", height=ground.height, wear=ground.wear, water=ground.open_water)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("stage", choices=["build", "bake", "export"])
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--light", choices=["lamps", "sky"], default="lamps")
    parser.add_argument("--samples", type=int, default=256)
    parser.add_argument("--only", default="ground,village,hotel,trees,movers")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if args.stage == "build":
        build(args.work)
    elif args.stage == "bake":
        from village_bake import bake
        bake(args.work, args.light, args.samples, args.only.split(","), LIGHTMAP, TREE_TILES)
    else:
        from village_export import export
        export(args.work, args.out)
