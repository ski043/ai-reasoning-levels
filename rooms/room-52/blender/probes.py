"""Light probes for the things the engine makes itself (stockings with the
guests' names, parcels of the waiting list, the red button, the toy train...).

At each spot a tiny invisible ball is baked with the same three light groups as
the room, and boiled down to an ambient cube: the light arriving from +x, -x,
+y, -y, +z and -z. Written to public/room/probes.json.

    python blender/probes.py        only the probes (a minute)
"""

import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402  (must come before bmesh)
import bmesh  # noqa: E402
import numpy as np  # noqa: E402

import bake  # noqa: E402
from interior import ANCHORS  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "room", "probes.json")
DIRECTIONS = np.array(((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)), np.float32)


def spots():
    """Name → position, all in the room's own coordinates."""
    out = {}
    for i, (x, y, z) in enumerate(ANCHORS["stockings"]):
        out[f"stocking{i}"] = (x - 0.04, y - 0.2, z)
    for i, (x, y, z) in enumerate(ANCHORS["waiting"]):
        out[f"waiting{i}"] = (x, y + 0.16, z)
    x, y, z = ANCHORS["button"]
    out["button"] = (x, y + 0.05, z)
    x, y, z = ANCHORS["sign"]
    out["sign"] = (x, y + 0.05, z + 0.02)
    x, y, z = ANCHORS["letter"]
    out["letter"] = (x, y + 0.02, z)
    x, y, z = ANCHORS["plaque"]["c"]
    out["plaque"] = (x, y, z + 0.2)
    x, y, z = ANCHORS["board"]["c"]
    out["board"] = (x, y, z + 0.03)
    x, y, z = ANCHORS["painting"]["c"]
    out["painting"] = (x, y, z - 0.03)
    x, y, z = ANCHORS["clock"]["c"]
    out["clock"] = (x - 0.04, y, z)
    out["ledger"] = (-2.42, 0.86, -2.45)
    out["switch"] = (-1.86, 1.2, -2.7)
    out["musicbox"] = (ANCHORS["musicbox"][0], ANCHORS["musicbox"][1] + 0.05, ANCHORS["musicbox"][2])
    cx, cy, cz = ANCHORS["track"]["c"]
    r = ANCHORS["track"]["r"]
    for i in range(4):
        a = i * math.pi / 2
        out[f"train{i}"] = (cx + r * math.cos(a), cy + 0.08, cz + r * math.sin(a))
    x, y, z = ANCHORS["cat"]["head"]
    out["cat"] = (x - 0.12, y + 0.02, z)
    return out


def ball(centre, radius=0.012):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=radius)
    verts = [(v.co.x, v.co.y, v.co.z) for v in bm.verts]
    index = {v: i for i, v in enumerate(bm.verts)}
    faces = [[index[v] for v in f.verts] for f in bm.faces]
    bm.free()
    normals = np.array(verts, np.float32) / radius
    return [(centre[0] + v[0], centre[1] + v[1], centre[2] + v[2]) for v in verts], faces, normals


def bake_probes(samples=1200):
    scene = bpy.context.scene
    names, verts, faces, normals, ranges = [], [], [], [], []
    for name, at in spots().items():
        v, f, n = ball(at)
        base = len(verts)
        verts += v
        faces += [[base + i for i in face] for face in f]
        normals.append(n)
        ranges.append((base, len(v)))
        names.append(name)

    mesh = bpy.data.meshes.new("probes")
    mesh.from_pydata(verts, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    white = bpy.data.materials.new("probe_white")
    white.use_nodes = True
    nt = white.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    diffuse = nt.nodes.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = (1, 1, 1, 1)
    nt.links.new(diffuse.outputs["BSDF"], out.inputs["Surface"])
    mesh.materials.append(white)
    obj = bpy.data.objects.new("probes", mesh)
    scene.collection.objects.link(obj)
    # the probes must see the room without the room seeing them
    obj.visible_diffuse = obj.visible_glossy = obj.visible_transmission = obj.visible_shadow = False
    for group in bake.GROUPS:
        mesh.color_attributes.new(f"b_{group}", "FLOAT_COLOR", "POINT")

    scene.cycles.samples = samples
    result = {name: {} for name in names}
    normals = np.concatenate(normals)
    for group in bake.GROUPS:
        bake.enable(group, "int")
        mesh.color_attributes.active_color = mesh.color_attributes[f"b_{group}"]
        bake._select([obj])
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
        data = np.empty(len(verts) * 4, np.float32)
        mesh.color_attributes[f"b_{group}"].data.foreach_get("color", data)
        data = data.reshape(-1, 4)[:, :3]
        for name, (start, count) in zip(names, ranges):
            n, c = normals[start:start + count], data[start:start + count]
            cube = []
            for d in DIRECTIONS:
                w = np.clip(n @ d, 0, None) ** 2
                cube.append([round(float(v), 5) for v in (w[:, None] * c).sum(axis=0) / w.sum()])
            result[name][group] = cube
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    return result


def write(samples=1200):
    result = bake_probes(samples)
    with open(OUT, "w") as f:
        json.dump(result, f, separators=(",", ":"))
    print(f"baked {len(result)} light probes")


if __name__ == "__main__":
    import exterior
    import geo
    import interior

    bpy.ops.wm.read_factory_settings(use_empty=True)
    interior.build()
    exterior.build()
    bake.setup_cycles(128)
    bake.assign_materials()
    bake.build_lights()
    write()
