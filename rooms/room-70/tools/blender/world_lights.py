"""Exports every small bright light as a bokeh disc: direction, size, colour and the piece of the lens it is seen through."""

import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.ndimage import gaussian_filter

from world_kit import EYE, GLOBE_CENTRE, GLOBE_RADIUS, TABLE_Z, seen_at
from world_table import TABLE

# The virtual macro lens. The panorama camera and the discs of the page use the same one.
FOCUS_DISTANCE = 0.44
APERTURE_RADIUS = 0.0108
MASK_SIZE = 40  # lens samples across one disc
MASKS_PER_ROW = 20

# Not in the way of any light: things that the camera does not see, and the sky itself.
IGNORED = ("globe foot", "sky", "star.", "star_")


def blur_radius(distance, aperture=APERTURE_RADIUS):
    """Angular radius of the bokeh disc of a point beyond the focus."""
    return aperture * (1 / FOCUS_DISTANCE - 1 / distance)


def to_three(v):
    return Vector((v.x, v.z, -v.y))


def from_eye(point):
    """Metres from the guest's eye, in three's axes."""
    return [round(c, 5) for c in to_three(Vector(point) - EYE)]


def direction_to(point):
    d = to_three(Vector(point) - EYE).normalized()
    return [round(c, 5) for c in d]


def lens_basis(direction):
    right = direction.cross(Vector((0, 0, 1))).normalized()
    return right, right.cross(direction)


def triangles(objects):
    """All given meshes as one world-space polygon soup in a search tree."""
    graph = bpy.context.evaluated_depsgraph_get()
    vertices, faces, count = [], [], 0
    for obj in objects:
        mesh = obj.evaluated_get(graph).to_mesh()
        mesh.calc_loop_triangles()
        points = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
        index = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
        mesh.vertices.foreach_get("co", points)
        mesh.loop_triangles.foreach_get("vertices", index)
        matrix = np.array(obj.matrix_world)
        vertices.append(points.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3])
        faces.append(index.reshape(-1, 3) + count)
        count += len(mesh.vertices)
        obj.evaluated_get(graph).to_mesh_clear()
    return BVHTree.FromPolygons(np.concatenate(vertices).tolist(), np.concatenate(faces).tolist(), all_triangles=True)


class Occlusion:
    """Asks the scene which part of the lens sees a light."""

    def __init__(self):
        meshes = [o for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith(IGNORED)]
        self.room = triangles(o for o in meshes if not o.name.startswith("cat caster"))
        self.cat = triangles(o for o in meshes if o.name.startswith("cat caster"))
        s = (np.arange(MASK_SIZE) + 0.5) / MASK_SIZE * 2 - 1
        self.samples = [(x, y) for y in s[::-1] for x in s]  # row 0 is the top of the disc

    def clear(self, start, end, ignore_cat=True):
        way = end - start
        reach = way.length - 0.012
        way.normalize()
        if self.room.ray_cast(start, way, reach)[0] is not None:
            return False
        return ignore_cat or self.cat.ray_cast(start, way, reach)[0] is None

    def mask(self, position, reflected=False):
        target = Vector((position.x, position.y, 2 * TABLE_Z - position.z)) if reflected else position
        right, up = lens_basis((target - EYE).normalized())
        out = np.zeros(len(self.samples), dtype=np.uint8)
        for i, (x, y) in enumerate(self.samples):
            if x * x + y * y > 1.15:
                continue
            lens = EYE + (right * x + up * y) * APERTURE_RADIUS
            if not reflected:
                out[i] = 255 * self.clear(lens, target)
                continue
            t = (TABLE_Z - lens.z) / (target.z - lens.z)
            p = lens.lerp(target, t)
            beyond_globe = (p - GLOBE_CENTRE).to_2d().length > GLOBE_RADIUS * 1.03
            if beyond_globe and abs(p.x) < TABLE["x"] and TABLE["back"] < p.y < TABLE["front"]:
                above = p + Vector((0, 0, 0.0004))
                out[i] = 255 * (self.clear(lens, above) and self.clear(above, position, ignore_cat=False))
        return out.reshape(MASK_SIZE, MASK_SIZE)


def fresnel(cosine, ior=1.52):
    g = math.sqrt(ior * ior - 1 + cosine * cosine)
    a, b = (g - cosine) / (g + cosine), (cosine * (g + cosine) - 1) / (cosine * (g - cosine) + 1)
    return 0.5 * a * a * (1 + b * b)


def bauble_glints(balls, bulbs):
    """Highlights of the nearest bulbs in the glass balls, by the mirror formula for a small sphere."""
    glints = []
    tint = {"red": (1.0, 0.35, 0.28), "gold": (1.0, 0.80, 0.45), "silver": (0.9, 0.95, 1.0), "matt red": None, "green": (0.5, 1.0, 0.65)}
    for centre, radius, kind in balls:
        if tint[kind] is None:
            continue
        near = sorted(bulbs, key=lambda b: (b["position"] - centre).length / b["power"])[:3]
        for bulb in near:
            way = bulb["position"] - centre
            half = (way.normalized() + (EYE - centre).normalized()).normalized()
            power = bulb["power"] * min((radius / 2 / way.length) ** 2 * 2.5, 0.22)
            if power > 0.012:
                color = tuple(c * t for c, t in zip(bulb["color"], tint[kind]))
                glints.append({"kind": "glint", "position": centre + half * (radius + 0.004), "color": color, "power": power, "coloured": bulb["coloured"], "twin": bulb})
    return glints


def town_lights(rng):
    """A few windows far away on the other side of the valley, beside the cat's place."""
    lights = []
    for azimuth, elevation, power in ((15.6, -1.9, 1.0), (17.0, -0.6, 0.7), (19.6, -2.1, 1.1), (20.6, 0.9, 0.4), (-11.6, -1.7, 0.9), (-13.4, -0.4, 0.5)):
        distance = 6.2
        p = seen_at(azimuth, distance, EYE.z + distance * math.tan(math.radians(elevation)))
        warm = rng.uniform(0.48, 0.60)
        lights.append({"kind": "town", "position": p, "color": (1.0, warm, warm * 0.14), "power": power, "coloured": False})
    return lights


# Radiance of a disc whose light has power 1.
BRIGHTNESS = {"bulb": 1.35, "glint": 1.8, "star": 0.9, "candle": 2.4, "town": 0.36}


def export_discs(lights):
    """Returns (json rows, mask atlas). A row is [kind, x, y, z, r, g, b, radius, seed]; hidden lights are dropped.

    Row i uses mask i. Mirror images carry the seed of their light, so that they twinkle together."""
    occlusion = Occlusion()
    rows, masks = [], []
    seeds = {id(light): i for i, light in enumerate(lights)}
    for light in lights:
        seed = seeds[id(light.get("twin", light))]
        for reflected in (False, True):
            if reflected and light["kind"] in ("glint", "town"):
                continue
            position = light["position"]
            seen = Vector((position.x, position.y, 2 * TABLE_Z - position.z)) if reflected else position
            way = seen - EYE
            if reflected and way.normalized().z > -0.09:
                continue
            mask = occlusion.mask(position, reflected)
            if mask.sum() < 255 * MASK_SIZE**2 * 0.14:
                continue
            level = light["power"] * BRIGHTNESS[light["kind"]]
            if reflected:
                level *= fresnel(-way.normalized().z) * 0.9
            kind = "reflection" if reflected else light["kind"]
            rows.append([kind, *direction_to(seen), *(float(f"{c * level:.3g}") for c in light["color"]), round(blur_radius(way.length), 5), seed])
            masks.append(mask)
    height = math.ceil(len(masks) / MASKS_PER_ROW)
    atlas = np.zeros((height * MASK_SIZE, MASKS_PER_ROW * MASK_SIZE), dtype=np.uint8)
    for i, mask in enumerate(masks):
        y, x = divmod(i, MASKS_PER_ROW)
        atlas[y * MASK_SIZE : (y + 1) * MASK_SIZE, x * MASK_SIZE : (x + 1) * MASK_SIZE] = gaussian_filter(mask.astype(np.float32), 0.9)  # needles are not in focus either
    return rows, atlas
