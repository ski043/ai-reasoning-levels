"""Bedding, dropped into place by Blender's cloth solver."""
import math
import random

import bpy
from kit import *


def _simulate(obj, colliders, frames, settings):
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, frames
    scene.frame_set(1)
    added = []
    for c in colliders:
        m = c.modifiers.new("hit", "COLLISION")
        c.collision.thickness_outer = 0.006
        c.collision.cloth_friction = 12
        added.append((c, m))
    mod = obj.modifiers.new("cloth", "CLOTH")
    s, hit = mod.settings, mod.collision_settings
    s.quality = 7
    s.mass = settings.get("mass", 0.35)
    s.tension_stiffness = s.compression_stiffness = settings.get("stretch", 14)
    s.shear_stiffness = 5
    s.bending_stiffness = settings.get("bend", 0.45)
    s.air_damping = 1.5
    s.shrink_min = settings.get("shrink", 0.0)
    if settings.get("pressure"):
        s.use_pressure = True
        s.uniform_pressure_force = settings["pressure"]
    if "gravity" in settings:
        s.effector_weights.gravity = settings["gravity"]
    hit.use_collision = bool(colliders)
    hit.distance_min = 0.006
    hit.collision_quality = 3
    hit.use_self_collision = settings.get("self", True)
    hit.self_distance_min = 0.006
    mod.point_cache.frame_start, mod.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    deps = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
    obj.modifiers.clear()
    for c, m in added:
        c.modifiers.remove(m)
    obj.data = me
    scene.frame_set(1)


def drape(name, w, h, nx, ny, mat, centre, colliders, puff=0.008, seed=1, shrink=-0.03, frames=64, turn=0.0):
    """Drops a w (x) by h (y) sheet onto the colliders. UVs run 0..1, or metres for cloth by the yard."""
    rnd = random.Random(seed)
    waves = [(rnd.uniform(3, 16), rnd.uniform(3, 16), rnd.random() * 6.3, rnd.uniform(0.3, 1)) for _ in range(9)]
    verts, faces, uvs = [], [], []
    ca, sa = math.cos(rad(turn)), math.sin(rad(turn))
    for i in range(nx + 1):
        for j in range(ny + 1):
            x, y = (i / nx - 0.5) * w, (j / ny - 0.5) * h
            z = sum(math.sin(a * x + b * y + c) * k for a, b, c, k in waves) * 0.0025
            verts.append((centre[0] + x * ca - y * sa, centre[1] + x * sa + y * ca, centre[2] + z + abs(y) * 0.02))
    unique = mat.name == "quilt"
    for i in range(nx):
        for j in range(ny):
            faces.append((i * (ny + 1) + j, (i + 1) * (ny + 1) + j, (i + 1) * (ny + 1) + j + 1, i * (ny + 1) + j + 1))
            for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                uvs.append((1 - b / ny, a / nx) if unique else (b / ny * h, a / nx * w))
    obj = raw(name, verts, faces, uvs, mat, crease=None)
    if obj.data.polygons[0].normal.z < 0:
        obj.data.flip_normals()
    _simulate(obj, colliders, frames, {"shrink": shrink, "self": True})
    if puff:
        s = obj.modifiers.new("thick", "SOLIDIFY")
        s.thickness = puff
        s.offset = 1
        s.use_rim = s.use_rim_only = True  # nobody sees the underside
    sm = obj.modifiers.new("smooth", "SMOOTH")
    sm.factor, sm.iterations = 0.5, 2
    apply_modifiers(obj)
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj["cloth"] = 1
    return obj


def pillow(name, w, h, thick, mat, loc, rot):
    """Two sheets sewn together and inflated. Built lying in xy with its long side along y."""
    nx, ny = 26, 34
    verts, faces, uvs = [], [], []
    top, low = {}, {}
    rnd = random.Random(hash(name) % 1000)
    for i in range(nx + 1):
        for j in range(ny + 1):
            x, y = (i / nx - 0.5) * h, (j / ny - 0.5) * w
            rim = i in (0, nx) or j in (0, ny)
            top[i, j] = len(verts)
            verts.append((x, y, 0 if rim else 0.012 + rnd.random() * 0.002))
            if rim:
                low[i, j] = top[i, j]
            else:
                low[i, j] = len(verts)
                verts.append((x, y, -0.012 - rnd.random() * 0.002))
    for grid_, flip in ((top, False), (low, True)):
        for i in range(nx):
            for j in range(ny):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if flip:
                    q.reverse()
                faces.append([grid_[p] for p in q])
                uvs += [(p[1] / ny * w, p[0] / nx * h) for p in q]
    obj = raw(name, verts, faces, uvs, mat, crease=None)
    _simulate(obj, [], 34, {"pressure": thick * 26, "gravity": 0.0, "shrink": 0.03, "self": False, "bend": 0.9, "stretch": 22})
    # Scale the loft to what was asked for, and let it sag a little where it rests.
    zs = [v.co.z for v in obj.data.vertices]
    k = thick / max(max(zs), 1e-4)
    for v in obj.data.vertices:
        v.co.z *= k if v.co.z > 0 else k * 0.55
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj["cloth"] = 1
    return place(obj, loc, rot)
