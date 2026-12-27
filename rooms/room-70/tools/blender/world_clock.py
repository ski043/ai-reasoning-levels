"""The grandfather clock. The page draws its hands and its pendulum, so they are missing here."""

import math

import numpy as np
from mathutils import Matrix, Vector
from PIL import Image, ImageDraw

from world_kit import EYE, FLOOR_Z, Material, add, area_lamp, box, image_from_pil, lathe, mesh_from, seen_at, surface

AZIMUTH, ELEVATION, DIAL_ANGLE, DISTANCE = -22.0, 8.0, 3.5, 2.25
YAW = 12.0  # turned a little from the wall towards the table

DIAL_RADIUS = DISTANCE * math.tan(math.radians(DIAL_ANGLE))
DIAL_CENTRE = seen_at(AZIMUTH, DISTANCE, EYE.z + DISTANCE * math.tan(math.radians(ELEVATION)))
TO_WORLD = Matrix.Translation(DIAL_CENTRE) @ Matrix.Rotation(math.radians(YAW), 4, "Z")  # clock space: dial centre at 0, front = -Y
PENDULUM_LENGTH = 0.30
BOB_RADIUS = 0.052


def dial_image(size=1024):
    """Cream enamel with hand-built Roman numerals, a minute track and a small star. No hands."""
    scale = 2
    n = size * scale
    image = Image.new("RGB", (n, n), (238, 226, 196))
    draw = ImageDraw.Draw(image)
    c = n / 2
    ink = (26, 20, 16)

    def ring(r, width, color=ink):
        draw.ellipse([c - r * c, c - r * c, c + r * c, c + r * c], outline=color, width=int(width * c))

    def polygon(points, angle, color=ink):
        s, k = math.sin(angle), math.cos(angle)
        draw.polygon([(c + (x * k + y * s) * c, c + (x * s - y * k) * c) for x, y in points], fill=color)

    ring(0.985, 0.03, (150, 104, 46))
    ring(0.93, 0.008)
    ring(0.86, 0.008)
    for i in range(60):
        w = 0.013 if i % 5 == 0 else 0.0045
        polygon([(-w, 0.86), (w, 0.86), (w, 0.93), (-w, 0.93)], i * math.pi / 30)

    inner, outer = 0.56, 0.82
    serif, thick, thin = 0.016, 0.046, 0.017

    def stroke(x0, x1, width, angle):
        """One stroke from the inner to the outer edge, with serifs."""
        polygon([(x0 - width / 2, inner), (x0 + width / 2, inner), (x1 + width / 2, outer), (x1 - width / 2, outer)], angle)
        for x, y in ((x0, inner), (x1, outer - serif)):
            polygon([(x - width / 2 - 0.018, y), (x + width / 2 + 0.018, y), (x + width / 2 + 0.018, y + serif), (x - width / 2 - 0.018, y + serif)], angle)

    widths = {"I": 0.085, "V": 0.165, "X": 0.165}
    for hour, numeral in enumerate(["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"]):
        angle = hour * math.pi / 6
        x = -sum(widths[ch] for ch in numeral) / 2
        for ch in numeral:
            w = widths[ch]
            mid = x + w / 2
            if ch == "I":
                stroke(mid, mid, thick, angle)
            elif ch == "V":
                stroke(mid, mid - 0.055, thick, angle)
                stroke(mid, mid + 0.055, thin, angle)
            else:
                stroke(mid + 0.052, mid - 0.052, thick, angle)
                stroke(mid - 0.052, mid + 0.052, thin, angle)
            x += w

    for i in range(8):  # a compass star in the middle
        long, a = (0.30, i * math.pi / 4) if i % 2 == 0 else (0.19, i * math.pi / 4)
        polygon([(-0.035, 0.05), (0, long), (0.035, 0.05), (0, 0)], a, (176, 126, 60) if i % 2 == 0 else (120, 36, 34))
    return image.resize((size, size), Image.LANCZOS)


def build_clock():
    """Returns all objects of the clock: they are rendered separately, with less blur."""
    # Satin, not glossy: a polished side would mirror the window at a flat angle and vanish against the night sky.
    wood = Material("clock walnut", roughness=0.55, specular_ior_level=0.25)
    grain = wood.noise(wood.coords(scale=(14, 14, 1.6)), scale=3, detail=5, distortion=0.6)
    wood.set(base_color=wood.ramp(grain, (0.3, (0.055, 0.020, 0.008)), (0.7, (0.150, 0.062, 0.024))))
    dark = Material("clock inside", (0.012, 0.007, 0.005), 0.8)
    brass = Material("clock brass", (0.78, 0.50, 0.18), 0.22, metallic=1.0)
    spandrel = Material("clock spandrel", (0.50, 0.32, 0.12), 0.35, metallic=1.0)
    spandrel.bump(spandrel.noise(scale=90, detail=4), 0.004, 0.8)
    dial = Material("clock dial", roughness=0.35)
    dial.set(base_color=dial.image(image_from_pil("dial", dial_image())))

    r = DIAL_RADIUS
    floor = FLOOR_Z - DIAL_CENTRE.z
    objects = []

    def part(name, lower, upper, material=wood, bevel=0.004):
        objects.append(box(name, lower, upper, material, bevel, TO_WORLD))

    def moulding(z, half_width, depth, height):
        part("moulding", (-half_width, -depth, z), (half_width, 0.17, z + height), bevel=height * 0.4)

    # Hood with the dial.
    face = r * 1.16
    part("dial plate", (-face, 0.012, -face - 0.02), (face, 0.03, face + 0.02), spandrel, 0)
    for side in (-1, 1):
        x = side * (face + 0.018)
        part("hood side", (x - 0.02, -0.035, -face - 0.03), (x + 0.02, 0.17, face + 0.03))
        column = lathe("column", [(0.012, -face), (0.012, -face + 0.02), (0.0085, -face + 0.03), (0.0085, face - 0.03), (0.012, face - 0.02), (0.012, face)], 20)
        objects.append(add("column", column, brass, TO_WORLD @ Matrix.Translation((side * (face + 0.02), -0.052, 0))))
    part("hood top", (-face - 0.04, -0.035, face + 0.005), (face + 0.04, 0.17, face + 0.05))
    part("hood bottom", (-face - 0.04, -0.035, -face - 0.05), (face + 0.04, 0.17, -face - 0.005))
    moulding(face + 0.05, face + 0.06, 0.07, 0.022)
    moulding(-face - 0.075, face + 0.055, 0.06, 0.026)

    # Swan-neck pediment and a brass finial.
    base = face + 0.072
    outline = [(face + 0.05, 0), (face + 0.05, 0.02)]
    outline += [((face + 0.05) * (1 - t) + 0.03 * t, 0.02 + 0.085 * (1 - math.cos(t * math.pi)) / 2) for t in np.linspace(0.05, 1, 14)]
    outline += [(0.03, 0.085), (0.022, 0.03)]
    half = [(x, base + z) for x, z in outline]
    contour = half + [(-x, z) for x, z in reversed(half)]
    k = len(contour)
    vertices = [(x, y, z) for y in (-0.05, 0.03) for x, z in contour]
    faces = [tuple(range(k)), tuple(range(k, 2 * k))[::-1]] + [(i, i + k, (i + 1) % k + k, (i + 1) % k) for i in range(k)]
    objects.append(add("pediment", mesh_from("pediment", vertices, faces, smooth=False), wood, TO_WORLD))
    finial = lathe("finial", [(0, 0.085), (0.004, 0.07), (0.016, 0.055), (0.018, 0.045), (0.008, 0.03), (0.014, 0.02), (0.014, 0)], 24)
    objects.append(add("finial", finial, brass, TO_WORLD @ Matrix.Translation((0, -0.02, base + 0.03))))

    # Waist with an open front for the pendulum.
    top, bottom, w = -face - 0.075, -0.70, 0.125
    part("waist back", (-w, 0.12, bottom), (w, 0.16, top), dark, 0)
    for side in (-1, 1):
        part("waist side", (side * w - 0.026, -0.01, bottom), (side * w + 0.026, 0.16, top))
    part("waist head", (-w, -0.01, top - 0.045), (w, 0.02, top))
    part("waist foot", (-w, -0.01, bottom), (w, 0.02, bottom + 0.05))
    moulding(bottom - 0.03, w + 0.06, 0.05, 0.03)
    part("base", (-w - 0.05, -0.035, floor + 0.05), (w + 0.05, 0.17, bottom - 0.03))
    moulding(floor, w + 0.07, 0.055, 0.06)

    # The dial itself and its brass ring.
    dial_mesh = surface("dial", lambda u, v: (r * v * np.cos(u * 2 * np.pi), 0 * u, r * v * np.sin(u * 2 * np.pi)), 72, 2, wrap_u=True)
    uv = dial_mesh.uv_layers.new(name="dial") if not dial_mesh.uv_layers else dial_mesh.uv_layers[0]
    for loop in dial_mesh.loops:
        x, _, z = dial_mesh.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (0.5 + 0.5 * x / r, 0.5 + 0.5 * z / r)
    objects.append(add("dial", dial_mesh, dial, TO_WORLD))
    ring = lathe("dial ring", [(r * 0.985, 0), (r * 0.985, 0.014), (r * 1.02, 0.02), (r * 1.06, 0.012), (r * 1.06, 0)], 96)
    objects.append(add("dial ring", ring, brass, TO_WORLD @ Matrix.Rotation(math.radians(90), 4, "X")))

    # A discreet picture light keeps the time readable in the dim room.
    source = TO_WORLD @ Vector((-0.55, -1.0, 0.45))
    area_lamp("tree", "dial light", source, DIAL_CENTRE, (0.16, 0.16), (1.0, 0.70, 0.40), 3.2, spread=34)
    return objects


def clock_metadata(from_eye):
    """What the page needs to draw the hands and the pendulum: points and axes in metres from the eye."""
    origin = from_eye(EYE)
    axis = lambda v: [a - b for a, b in zip(from_eye(EYE + TO_WORLD.to_3x3() @ Vector(v)), origin)]
    return {
        "centre": from_eye(TO_WORLD @ Vector((0, -0.004, 0))),
        "right": axis((1, 0, 0)),
        "up": axis((0, 0, 1)),
        "radius": round(DIAL_RADIUS, 5),
        "pivot": from_eye(TO_WORLD @ Vector((0, 0.05, -0.12))),
        "pendulum": PENDULUM_LENGTH,
        "bob": BOB_RADIUS,
    }
