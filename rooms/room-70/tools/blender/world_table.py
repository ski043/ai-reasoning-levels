"""The table around the snow globe and everything the giants have left on it."""

import math
import random

import numpy as np
from mathutils import Matrix, Vector, noise

import world_print as printed
from world_kit import (
    GLOBE_CENTRE, GLOBE_RADIUS, TABLE_Z, FLOOR_Z, Material, add, ball_mesh, box, box_mesh, displace, from_three, image_from_pil, lathe,
    place, seen_at, smooth_profile, surface, tube,
)
from world_tree import needle_material, twig_mesh

CM = 0.01
TABLE = {"x": 0.86, "front": 1.16, "back": -0.95}


def on_table(azimuth, distance, yaw=0.0, lift=0.0, **turn):
    """Matrix of an object standing on the table; yaw 0 means that its -Y side faces the guest."""
    return place(seen_at(azimuth, distance, TABLE_Z + lift), yaw=yaw - azimuth, **turn)


def fbm(points, frequency, octaves=3):
    return np.array([noise.fractal(Vector(p) * frequency, 1.0, 2.0, octaves) for p in points])


def build_table():
    wood = Material("table", roughness=0.30, coat_weight=1.0, coat_roughness=0.055, coat_ior=1.52)
    # Boards run towards the window; every board has its own tone and its own grain.
    position = wood.node("ShaderNodeSeparateXYZ", {0: wood.coords()})
    board = wood.math("DIVIDE", position.outputs[0], 0.172)
    number = wood.math("FLOOR", board, 0)
    tone = wood.node("ShaderNodeTexWhiteNoise", {"W": number}, noise_dimensions="1D").outputs[0]
    shifted = wood.node("ShaderNodeCombineXYZ", {0: position.outputs[0], 1: wood.math("ADD", position.outputs[1], wood.math("MULTIPLY", tone, 7.0)), 2: tone})
    stretched = wood.node("ShaderNodeMapping", {"Vector": shifted.outputs[0], "Scale": (30, 1.9, 1)}).outputs[0]
    rings = wood.node("ShaderNodeTexWave", {"Vector": stretched, "Scale": 0.32, "Distortion": 7.0, "Detail": 3.0, "Detail Scale": 0.8}).outputs[0]
    pores = wood.noise(wood.node("ShaderNodeMapping", {"Vector": shifted.outputs[0], "Scale": (900, 26, 1)}).outputs[0], scale=1, detail=2)
    mixed = wood.math("ADD", wood.math("MULTIPLY", rings, 0.55), wood.math("MULTIPLY", pores, 0.35))
    mixed = wood.math("ADD", mixed, wood.math("MULTIPLY", tone, 0.30))
    joint = wood.math("PINGPONG", board, 0.5)
    seam = wood.node("ShaderNodeMapRange", {0: joint, 1: 0.0, 2: 0.008}).outputs[0]
    color = wood.ramp(mixed, (0.25, (0.020, 0.0085, 0.0040)), (0.60, (0.058, 0.024, 0.0105)), (0.95, (0.115, 0.052, 0.022)))
    dark = wood.node("ShaderNodeMix", {"Factor": seam}, data_type="RGBA")
    dark.inputs[6].default_value = (0.004, 0.002, 0.001, 1)
    wood.links.new(color, dark.inputs[7])
    wood.set(base_color=dark.outputs[2])
    # Hand-rubbed polish is never perfectly flat.
    swell = wood.noise(scale=9.0, detail=2)
    coat = wood.node("ShaderNodeBump", {"Height": wood.math("ADD", swell, wood.math("MULTIPLY", seam, 0.08)), "Distance": 0.0012, "Strength": 0.35})
    wood.links.new(coat.outputs[0], wood.bsdf.inputs["Coat Normal"])
    t = TABLE
    box("table", (-t["x"], t["back"], TABLE_Z - 0.035), (t["x"], t["front"], TABLE_Z), wood, 0.012)
    box("table apron", (-t["x"] + 0.06, t["back"] + 0.06, TABLE_Z - 0.13), (t["x"] - 0.06, t["front"] - 0.06, TABLE_Z - 0.035), wood, 0.004)
    for x in (-1, 1):
        for y in (t["back"] + 0.1, t["front"] - 0.1):
            box("table leg", (x * 0.76 - 0.035, y - 0.035, FLOOR_Z), (x * 0.76 + 0.035, y + 0.035, TABLE_Z - 0.03), wood, 0.004)


def build_hidden_casters():
    """Shapes that only cast shadows and reflections: the sleeping cat and the foot of the globe."""
    black = Material("hidden caster", (0.012, 0.010, 0.010), 0.8)
    # The loaf stands broad and flat on the table (it reaches a little into it), the head lies on its front.
    loaf = box_mesh("cat caster", (33 / 120, 24 / 120, 19 / 120), 6 / 120, 6)
    add("cat caster", loaf, black, Matrix.Translation(from_three(4, -5.5, -91))).visible_camera = False
    for centre, (rx, ry, rz) in (((3, 2, -82), (8.2, 7.4, 7.0)), ((-2.2, 9.4, -83), (2.2, 4.4, 1.8)), ((8.2, 9.4, -83), (2.2, 4.4, 1.8)), ((3, -9, -79), (9, 4, 4))):
        m = Matrix.Translation(from_three(*centre)) @ Matrix.Diagonal((rx / 120, rz / 120, ry / 120, 1))
        add("cat caster", ball_mesh("cat caster", 1, 4), black, m).visible_camera = False
    foot = lathe("globe foot", [(0, TABLE_Z), (GLOBE_RADIUS * 1.02, TABLE_Z), (GLOBE_RADIUS * 1.02, TABLE_Z + 0.018), (GLOBE_RADIUS * 0.96, TABLE_Z + 0.026), (0, TABLE_Z + 0.026)], 64)
    add("globe foot", foot, Material("globe foot", (0.06, 0.025, 0.012), 0.3), Matrix.Translation((GLOBE_CENTRE.x, GLOBE_CENTRE.y, 0))).visible_camera = False


# --- things to eat ----------------------------------------------------------------------------------


def orange_skin():
    skin = Material("tangerine skin", (0.86, 0.255, 0.018), 0.36, subsurface_weight=0.35, subsurface_radius=(0.012, 0.005, 0.002), subsurface_scale=0.5, coat_weight=0.25, coat_roughness=0.3)
    pores = skin.node("ShaderNodeTexVoronoi", {"Vector": skin.coords(), "Scale": 520.0}).outputs[0]
    return skin.bump(pores, 0.0007, 0.6)


def leaf_mesh(length, width, curl=0.35):
    def fn(u, v):
        half = width / 2 * np.sin(np.pi * np.clip(v, 0, 1) ** 0.8) ** 0.85
        x = (2 * u - 1) * half
        fold = np.abs(2 * u - 1) * half * 0.38 + 0.0009 * np.sin(v * 34) * np.abs(2 * u - 1)
        return x, length * v * (1 - 0.12 * curl * v), fold - curl * length * v**2 * 0.55 + 0.12 * length * np.sin(v * 3)

    return surface("leaf", fn, 12, 24)


def build_tangerines():
    skin = orange_skin()
    leaf = Material("tangerine leaf", (0.028, 0.115, 0.022), 0.30, coat_weight=0.3, subsurface_weight=0.1)
    stem = Material("tangerine stem", (0.10, 0.085, 0.03), 0.7)
    r = 3.45 * CM

    def shape(p):
        n = p / np.linalg.norm(p, axis=1, keepdims=True)
        dimple = np.exp(-((1 - n[:, 2]) / 0.05)) * 0.16
        ribs = 0.014 * np.sin(np.arctan2(n[:, 1], n[:, 0]) * 9) * np.exp(-((1 - n[:, 2]) / 0.22))
        rough = 0.012 * fbm(n, 2.2)
        return n * (r * (1 - dimple + ribs + rough))[:, None] * (1, 1, 0.84)

    m = on_table(21, 0.485, yaw=20, lift=r * 0.83)
    lean = m @ Matrix.Rotation(math.radians(13), 4, "X")
    add("tangerine", displace(ball_mesh("tangerine", 1, 6), shape), skin, lean)
    top = r * 0.70
    add("stem", tube("stem", [(0, 0, top), (0.002, 0, top + 0.007), (0.005, 0.002, top + 0.013)], [0.0022, 0.0017, 0.0021], 8), stem, lean)
    for turn, length, rise in ((-62, 0.058, 16), (48, 0.050, 30), (150, 0.036, 34)):
        add("leaf", leaf_mesh(length, length * 0.42), leaf, lean @ place((0.002, 0, top + 0.007), yaw=turn - 90, pitch=rise))
    second = on_table(28.5, 0.60, yaw=0, lift=r * 0.80)
    add("tangerine", displace(ball_mesh("tangerine 2", 0.97, 6), lambda p: shape(p) * 0.95), skin, second @ Matrix.Rotation(math.radians(-24), 4, "X"))

    # A peeled one, sitting in its peel, and one piece on the table.
    flesh = Material("tangerine flesh", roughness=0.34, subsurface_weight=0.7, subsurface_radius=(0.012, 0.006, 0.002), subsurface_scale=0.7, coat_weight=0.35)
    veins = flesh.noise(scale=190, detail=3)
    flesh.set(base_color=flesh.ramp(veins, (0.42, (0.88, 0.235, 0.016)), (0.66, (0.92, 0.42, 0.10))))
    pith = Material("peel inside", (0.80, 0.62, 0.36), 0.8, subsurface_weight=0.3, subsurface_scale=0.004)
    R = 2.75 * CM

    def lobes(p):
        n = p / np.linalg.norm(p, axis=1, keepdims=True)
        around = np.arctan2(n[:, 1], n[:, 0])
        groove = np.abs(np.sin(around * 5)) ** 0.42
        pole = np.clip(1 - np.abs(n[:, 2]), 0, 1) ** 0.5
        return n * (R * (1 - 0.20 * (1 - groove) - 0.12 * (1 - pole)))[:, None] * (1, 1, 0.86)

    bed = on_table(31, 0.425, yaw=30)
    add("peeled tangerine", displace(ball_mesh("peeled tangerine", 1, 6), lobes), flesh, bed @ Matrix.Translation((0, 0, R * 0.90)) @ Matrix.Rotation(math.radians(18), 4, "X"))
    for i in range(5):

        def petal(u, v, i=i):
            half = 1.45 * CM * np.sin(np.pi * (0.16 + 0.84 * v)) ** 0.7
            out = 0.6 * CM + 4.4 * CM * v
            return (2 * u - 1) * half, out, 0.12 * CM + 1.5 * CM * v**2.2 + 0.35 * CM * (2 * u - 1) ** 2 * v

        turn = bed @ Matrix.Rotation(math.radians(i * 72 + 14), 4, "Z")
        add("peel inside", surface("peel", petal, 10, 16), pith, turn)
        add("peel outside", surface("peel", lambda u, v, p=petal: (p(u, v)[0], p(u, v)[1], p(u, v)[2] - 0.0014), 10, 16), skin, turn)

    def piece(u, v):
        bend = (v - 0.5) * 2.5
        fat = np.sin(np.pi * np.clip(v, 0.02, 0.98)) ** 0.6
        a = u * 2 * np.pi
        across, up = 0.62 * CM * fat * np.cos(a), 0.85 * CM * fat * np.sin(a)
        radius = 1.75 * CM + up
        return radius * np.sin(bend), across, radius * np.cos(bend) - 0.6 * CM

    add("tangerine piece", surface("piece", piece, 20, 30, wrap_u=True), flesh, on_table(25.0, 0.395, yaw=24, lift=0.62 * CM, pitch=84))


def walnut_shape(p, seed, half=False):
    """Wrinkled walnut shell, seam in the plane x = 0, tip at +Z."""
    n = p / np.linalg.norm(p, axis=1, keepdims=True)
    q = n + seed * 3.7
    ridges = 0.050 * (1 - 2 * np.abs(fbm(q * (1, 1, 0.6), 2.4, 2))) + 0.018 * fbm(q * (3, 3, 0.8), 3.0, 2)
    seam = 0.075 * np.exp(-((n[:, 0] / 0.09) ** 2))
    tip = 0.14 * np.exp(-((1 - n[:, 2]) / 0.04))
    return n * (1 + ridges + seam + tip)[:, None] * np.array((1.72, 1.62, 2.02)) * CM


def build_walnuts():
    shell = Material("walnut shell", roughness=0.55)
    veins = shell.noise(shell.coords(scale=(1, 1, 0.38)), scale=150, detail=2, distortion=0.9)
    shell.set(base_color=shell.ramp(veins, (0.30, (0.120, 0.054, 0.020)), (0.44, (0.30, 0.160, 0.066)), (0.70, (0.42, 0.250, 0.115)))).bump(veins, 0.0011, 0.8)
    inside = Material("walnut inside", (0.44, 0.27, 0.13), 0.6)
    kernel = Material("walnut kernel", roughness=0.5, subsurface_weight=0.15, subsurface_scale=0.004)
    skin = kernel.noise(scale=260, detail=4)
    kernel.set(base_color=kernel.ramp(skin, (0.35, (0.42, 0.22, 0.085)), (0.7, (0.70, 0.46, 0.22))))

    def nut(seed, matrix):
        add("walnut", displace(ball_mesh("walnut", 1, 6), lambda p: walnut_shape(p, seed)), shell, matrix @ Matrix.Scale(1.12, 4))

    nut(1, on_table(-28.5, 0.475, yaw=30, lift=1.85 * CM, pitch=78, roll=12))
    nut(2, on_table(-34.5, 0.445, yaw=-50, lift=1.85 * CM, pitch=84))
    nut(3, on_table(-18.0, 0.500, yaw=70, lift=1.85 * CM, pitch=80, roll=-20))

    def half_nut(matrix, seed, with_kernel):
        mesh = ball_mesh("walnut half", 1, 6)
        displace(mesh, lambda p: walnut_shape(p, seed))
        import bmesh

        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x > 0.0008], context="VERTS")
        bm.to_mesh(mesh)
        bm.free()
        half = add("walnut half", mesh, None, matrix)
        mesh.materials.append(shell.material)
        mesh.materials.append(inside.material)
        thick = half.modifiers.new("thickness", "SOLIDIFY")
        thick.thickness = 0.0018
        thick.offset = -1
        thick.material_offset = 1
        thick.material_offset_rim = 1
        if with_kernel:

            def brain(p):
                n = p / np.linalg.norm(p, axis=1, keepdims=True)
                folds = 0.20 * (1 - 2.6 * np.abs(fbm(n * (1, 1.2, 1) + 9, 2.4, 3)))
                split = -0.42 * np.exp(-((n[:, 1] / 0.13) ** 2))
                return n * np.clip(1 + folds + split, 0.3, 2)[:, None] * np.array((0.95, 1.22, 1.55)) * CM + np.array((-0.0035, 0, 0))

            add("walnut kernel", displace(ball_mesh("walnut kernel", 1, 6), brain), kernel, matrix)

    half_nut(on_table(-24.0, 0.415, yaw=8, lift=1.55 * CM) @ Matrix.Rotation(math.radians(62), 4, "Y") @ Matrix.Rotation(math.radians(80), 4, "X"), 4, True)
    half_nut(on_table(-31.0, 0.400, yaw=-25, lift=0.95 * CM) @ Matrix.Rotation(math.radians(-104), 4, "Y") @ Matrix.Rotation(math.radians(75), 4, "X"), 4, False)
    rng = random.Random(5)
    for _ in range(9):
        a, d = rng.gauss(-27.5, 3.5), rng.uniform(0.385, 0.45)
        size = rng.uniform(0.35, 0.8) * CM
        chip = lambda u, v, s=size: ((u - 0.5) * 2 * s, (v - 0.5) * 1.5 * s * (0.6 + 0.4 * np.sin(u * 5)), 0.3 * s * (1 - ((u - 0.5) ** 2 + (v - 0.5) ** 2) * 2))
        add("shell chip", surface("chip", chip, 5, 5), rng.choice((shell, inside)), on_table(a, d, yaw=rng.uniform(0, 360), pitch=rng.uniform(-12, 12), lift=0.0005))


def build_cookies():
    """A plate of vanilla crescents, dusted with sugar."""
    china = Material("china", (0.62, 0.60, 0.55), 0.12, coat_weight=0.8)
    gold = Material("china rim", (0.72, 0.46, 0.16), 0.2, metallic=1.0)
    dough = Material("crescents", roughness=0.85)
    sugar = dough.noise(scale=240, detail=4)
    dough.set(base_color=dough.ramp(sugar, (0.38, (0.58, 0.37, 0.17)), (0.56, (0.84, 0.76, 0.62))))
    m = on_table(-80, 0.60)
    profile = [(0, 0), (0.055, 0), (0.058, 0.004), (0.075, 0.009), (0.112, 0.020), (0.1125, 0.0215), (0.075, 0.0115), (0.055, 0.006), (0, 0.006)]
    add("plate", lathe("plate", profile, 72), china, m)
    add("plate rim", tube("plate rim", [(0.1125 * math.cos(a), 0.1125 * math.sin(a), 0.0208) for a in np.linspace(0, 2 * math.pi, 72)], 0.0010, 6, caps=False), gold, m)
    rng = random.Random(8)

    def crescent(u, v):
        a = (v - 0.5) * math.radians(210)
        fat = 0.0095 * np.sin(np.pi * np.clip(v, 0.03, 0.97)) ** 0.55
        r = 0.021 + fat * np.cos(u * 2 * np.pi)
        return r * np.cos(a), r * np.sin(a), 0.0085 + fat * 0.9 * np.sin(u * 2 * np.pi)

    for i in range(15):
        ring, layer = (0.058, 0) if i < 7 else (0.032, 1) if i < 12 else (0.012, 2)
        a = i * 2.4
        add("crescent", surface("crescent", crescent, 16, 28, wrap_u=True), dough, m @ place((ring * math.cos(a), ring * math.sin(a), 0.006 + layer * 0.014), yaw=rng.uniform(0, 360), pitch=rng.gauss(0, 7), roll=rng.gauss(0, 7)))


# --- things to drink --------------------------------------------------------------------------------


def build_champagne():
    glass = Material("coupe glass", (1, 1, 1), 0.0, transmission_weight=1.0, ior=1.5).let_light_through((0.95, 0.96, 0.96))
    wine = Material("champagne", (1.0, 0.66, 0.20), 0.0, transmission_weight=0.80, ior=1.34).let_light_through((0.98, 0.74, 0.34))
    foam = Material("bubbles", (0.95, 0.90, 0.78), 0.15, transmission_weight=0.5, ior=1.2)
    outer = [(3.35, 0.0), (3.35, 0.12), (1.6, 0.32), (0.55, 0.75), (0.36, 1.8), (0.34, 4.0), (0.40, 6.6), (0.58, 7.9), (1.25, 8.6), (2.9, 9.35), (4.3, 10.5), (5.05, 12.2), (5.20, 13.4)]
    inner = [(5.10, 13.4), (4.94, 12.2), (4.19, 10.62), (2.8, 9.50), (1.2, 8.78), (0.0, 8.62)]
    profile = np.vstack([[(0, 0)], smooth_profile(outer[:3], 4), smooth_profile(outer[3:], 5), smooth_profile(inner, 5)]) * CM
    mesh = lathe("coupe", profile, 96)

    def drink(level):
        wall = smooth_profile([(p[0] * 1.004, p[1] - 0.012) for p in inner[::-1]], 6)
        wall = wall[wall[:, 1] <= level]
        edge = np.interp(level, *zip(*[(z, r) for r, z in smooth_profile(inner[::-1], 6)]))
        return lathe("champagne", np.vstack([wall, [(edge * 1.004, level)], [(edge * 0.97, level - 0.03)], [(0, level - 0.03)]]) * CM, 96), edge

    rng = random.Random(12)
    bubble = ball_mesh("bubble", 1, 2)
    for azimuth, distance, level in ((36.5, 0.545, 12.1), (47.5, 0.70, 10.6)):
        m = on_table(azimuth, distance)
        add("coupe", mesh, glass, m)
        liquid, edge = drink(level)
        add("champagne", liquid, wine, m)
        for i in range(150):
            a = rng.uniform(0, 2 * math.pi)
            r = edge * (rng.uniform(0.955, 0.985) if i < 90 else math.sqrt(rng.random()) * 0.9)
            add("bubble", bubble, foam, m @ Matrix.Translation((r * CM * math.cos(a), r * CM * math.sin(a), (level - 0.02) * CM)) @ Matrix.Scale(rng.uniform(0.0004, 0.0010), 4))

    # The bottle, a cork and its wire.
    green = Material("bottle glass", (0.006, 0.022, 0.010), 0.06, coat_weight=1.0, specular_ior_level=0.7)
    foil = Material("bottle foil", (0.72, 0.44, 0.14), 0.30, metallic=1.0)
    foil.bump(foil.noise(scale=120, detail=4, distortion=1.0), 0.0012, 0.7)
    label = Material("bottle label", roughness=0.55)
    label.set(base_color=label.image(image_from_pil("bottle label", printed.bottle_label())))
    m = on_table(58.5, 0.80)
    body = smooth_profile([(4.35, 0.3), (4.4, 1.0), (4.4, 8.0), (4.4, 15.5), (4.1, 18.0), (3.0, 21.0), (1.9, 23.8), (1.5, 26.5), (1.42, 29.0), (1.62, 29.3), (1.62, 30.0), (1.38, 30.4)], 6)
    add("bottle", lathe("bottle", np.vstack([[(0, 0.25)], [(4.1, 0.0)], body, [(1.1, 30.4), (1.0, 26)]]) * CM, 72), green, m)
    add("foil", lathe("foil", np.vstack([smooth_profile([(2.35, 22.9), (1.95, 24.0), (1.56, 26.5), (1.48, 28.6)], 6)]) * CM, 72), foil, m)
    arc = lambda r, z0, z1, a0, a1: (lambda u, v: (r * np.cos(a0 + (a1 - a0) * u), r * np.sin(a0 + (a1 - a0) * u), z0 + (z1 - z0) * v))
    facing = math.radians(-90)
    add("label", surface("label", arc(4.43 * CM, 4.2 * CM, 11.4 * CM, facing - 1.25, facing + 1.25), 48, 1), label, m)
    cork = Material("cork", roughness=0.85)
    crumbs = cork.noise(scale=230, detail=3)
    cork.set(base_color=cork.ramp(crumbs, (0.38, (0.25, 0.13, 0.055)), (0.6, (0.60, 0.40, 0.21)))).bump(crumbs, 0.0006, 0.6)
    profile = np.array([(0, 0), (1.35, 0), (1.42, 0.3), (1.28, 1.5), (1.10, 2.1), (1.45, 2.6), (1.55, 3.2), (1.35, 3.75), (0, 3.95)]) * CM
    add("cork", lathe("cork", profile, 40), cork, on_table(43.5, 0.475, yaw=62, lift=1.42 * CM) @ Matrix.Rotation(math.radians(86), 4, "Y"))


# --- things to play with ----------------------------------------------------------------------------


class Cards:
    WIDTH, HEIGHT = 6.3 * CM, 8.8 * CM

    def __init__(self):
        self.back = image_from_pil("card back", printed.card_back())
        self.materials = {}

    def material(self, rank, suit):
        """Face on the front, pattern on the back; the picture's alpha rounds the corners."""
        key = rank + suit
        if key not in self.materials:
            m = Material(f"card {key}", roughness=0.36, coat_weight=0.3)
            uv = m.node("ShaderNodeTexCoord").outputs["UV"]
            front = m.node("ShaderNodeTexImage", {0: uv}, image=image_from_pil(key, printed.card_face(rank, suit)), interpolation="Cubic")
            back = m.node("ShaderNodeTexImage", {0: uv}, image=self.back, interpolation="Cubic")
            mix = m.node("ShaderNodeMix", {"Factor": m.node("ShaderNodeNewGeometry").outputs["Backfacing"]}, data_type="RGBA")
            m.links.new(front.outputs[0], mix.inputs[6])
            m.links.new(back.outputs[0], mix.inputs[7])
            self.materials[key] = m.set(base_color=mix.outputs[2], alpha=front.outputs[1])
        return self.materials[key]

    def deal(self, card, matrix, bend=0.0):
        """A card in the XY plane (origin in its middle, front towards +Z)."""
        w, h = self.WIDTH, self.HEIGHT
        mesh = surface("card", lambda u, v: ((u - 0.5) * w, (v - 0.5) * h, bend * ((2 * v - 1) ** 2 - 1) + 0.25 * bend * (2 * u - 1) ** 2), 6, 12)
        return add("playing card", mesh, self.material(*card), matrix)


def build_cards():
    cards = Cards()
    lean = math.radians(16)
    half = cards.HEIGHT / 2
    rise = cards.HEIGHT * math.cos(lean)
    house = on_table(-44, 0.60, yaw=24)

    def tent(x, z, left, right, wobble=0.0):
        for side, card in ((-1, left), (1, right)):
            middle = Matrix.Translation((x + side * half * math.sin(lean), 0, z + rise / 2))
            turn = Matrix.Rotation(math.radians(wobble * side), 4, "Z") @ Matrix.Rotation(-side * lean, 4, "Y") @ Matrix.Rotation(math.radians(90), 4, "Z") @ Matrix.Rotation(math.radians(90), 4, "X")
            if side < 0:
                turn = turn @ Matrix.Rotation(math.pi, 4, "Y")
            cards.deal(card, house @ middle @ turn, 0.0006)

    step = 2 * half * math.sin(lean) + 0.012
    tent(-step, 0, "7d", "Kh", 1.5)
    tent(0, 0, "As", "2c", -1.0)
    tent(step, 0, "9h", "5s", 2.0)
    for x, card in ((-step / 2, "Qd"), (step / 2 + 0.004, "7c")):
        cards.deal(card, house @ place((x, 0.002, rise + 0.0008 + (0.0006 if x > 0 else 0)), yaw=90, roll=0))
    tent(-step / 2, rise + 0.0014, "Ah", "9s", 2.0)
    tent(step / 2, rise + 0.0014, "5d", "Kc", -2.0)
    cards.deal("2h", house @ place((0, 0, 2 * rise + 0.002), yaw=88))
    tent(0, 2 * rise + 0.0024, "Qs", "Ad", 2.0)

    # The rest of the pack, and a few cards face up.
    for i in range(16):
        cards.deal("7s", on_table(84, 0.56, yaw=20 + (i * 37 % 7 - 3) * 0.7, lift=0.0004 + i * 0.0005) @ Matrix.Rotation(math.pi, 4, "Y"))
    for azimuth, distance, yaw, card, bend in ((93, 0.47, 62, "Kd", 0.003), (77, 0.445, -30, "Ac", 0.003), (-54, 0.47, 40, "9d", 0.003), (-47, 0.435, -20, "2s", 0.004)):
        cards.deal(card, on_table(azimuth, distance, yaw=yaw, lift=0.0008 + bend), bend)


def build_matches():
    paper = Material("matchbox label", roughness=0.5)
    paper.set(base_color=paper.image(image_from_pil("matchbox label", printed.matchbox_label())))
    card = Material("matchbox card", (0.42, 0.055, 0.045), 0.6)
    tray = Material("matchbox tray", (0.55, 0.42, 0.25), 0.75)
    striker = Material("striker", (0.060, 0.030, 0.022), 0.9)
    striker.bump(striker.noise(scale=700, detail=1), 0.0004)
    w, h, d = 5.6 * CM, 3.7 * CM, 1.55 * CM
    m = on_table(52.5, 0.425, yaw=-16)
    box("matchbox", (-w / 2, 0, 0), (w / 2, d, h), card, 0.0006, m)
    front = surface("label", lambda u, v: ((u - 0.5) * w * 0.985, 0 * u - 0.00025, h * (0.01 + 0.98 * v)), 1, 1, smooth=False)
    add("matchbox label", front, paper, m)
    box("striker", (-w / 2 + 0.002, 0.0015, h), (w / 2 - 0.002, d - 0.0015, h + 0.0002), striker, 0, m)
    box("matchbox tray", (-w / 2 - 0.013, 0.001, 0.0015), (w / 2 - 0.005, d - 0.001, h - 0.0015), tray, 0.0004, m)

    aspen = Material("match", (0.68, 0.48, 0.26), 0.7)
    head = Material("match head", (0.42, 0.028, 0.020), 0.65)
    burnt = Material("burnt match", (0.012, 0.010, 0.010), 0.9)
    stick = 4.6 * CM

    def match(matrix, used=False):
        t = 0.105 * CM
        if used:
            curve = [(0.0, 0, 0), (0.6 * stick, 0, 0), (0.85 * stick, 0.001, 0.002), (stick, 0.003, 0.006)]
            add("burnt match", tube("burnt match", curve[1:], [t, t * 0.8, t * 0.6], 6), burnt, matrix)
            box("match", (0, -t, -t), (0.62 * stick, t, t), aspen, 0.0002, matrix)
        else:
            box("match", (0, -t, -t), (stick, t, t), aspen, 0.0002, matrix)
            add("match head", ball_mesh("match head", 1, 3), head, matrix @ Matrix.Translation((stick - 0.001, 0, 0)) @ Matrix.Diagonal((0.0032, 0.0019, 0.0019, 1)))

    lying = 0.105 * CM
    match(on_table(47.2, 0.405, yaw=160, lift=lying))
    match(on_table(54.5, 0.385, yaw=14, lift=lying))
    match(on_table(50.0, 0.372, yaw=-24, lift=lying), used=True)
    match(on_table(60.5, 0.425, yaw=68, lift=lying))
    leaning = on_table(57.4, 0.408, yaw=-16)
    match(leaning @ Matrix.Rotation(math.radians(-108), 4, "Y") @ Matrix.Rotation(math.radians(8), 4, "Z") @ Matrix.Translation((0.001, 0, 0)))


def build_coins():
    foil = Material("gold foil", (0.92, 0.58, 0.16), 0.24, metallic=0.92)
    relief = foil.image(image_from_pil("coin relief", printed.coin_relief()))
    crinkle = foil.noise(scale=420, detail=4, distortion=1.4)
    foil.bump(foil.math("ADD", relief, foil.math("MULTIPLY", crinkle, 0.16)), 0.0016, 1.0)
    r, t = 2.05 * CM, 0.36 * CM

    def coin(matrix):
        front = surface("coin", lambda u, v: (r * v * np.cos(u * 2 * np.pi), r * v * np.sin(u * 2 * np.pi), t / 2 + 0 * u), 72, 1, wrap_u=True)
        for loop in front.loops:
            x, y, _ = front.vertices[loop.vertex_index].co
            front.uv_layers[0].data[loop.index].uv = (0.5 + 0.5 * x / r, 0.5 + 0.5 * y / r)
        add("coin", front, foil, matrix)
        add("coin back", front, foil, matrix @ Matrix.Rotation(math.pi, 4, "Y"))
        ribs = lambda u, v: ((r + 0.0004 * np.sin(u * 2 * np.pi * 90)) * np.cos(u * 2 * np.pi), (r + 0.0004 * np.sin(u * 2 * np.pi * 90)) * np.sin(u * 2 * np.pi), (v - 0.5) * t)
        add("coin edge", surface("coin edge", ribs, 540, 1, wrap_u=True), Material("coin edge", (0.90, 0.58, 0.17), 0.33, metallic=0.88), matrix)

    # One leans against a walnut, one lies on the table.
    coin(on_table(-18.6, 0.462, yaw=38, lift=r * math.sin(math.radians(70)) + 0.001, pitch=70) @ Matrix.Rotation(math.radians(-8), 4, "Z"))
    coin(on_table(-14.2, 0.425, yaw=10, lift=t / 2 + 0.0003))
    coin(on_table(66, 0.40, yaw=10, lift=t / 2 + 0.0003))


# --- a twig, a pen, paper streamers -----------------------------------------------------------------


def build_twig():
    needles = needle_material()
    mesh = twig_mesh("table twig", length=0.13, needles=170, needle_length=0.020, width=0.0014, seed=9)
    m = on_table(-66, 0.50, yaw=-22, lift=0.012)
    stem = [(0.0, -0.13, 0.0), (0.0, 0.0, 0.004), (0.004, 0.13, 0.012)]
    add("twig stem", tube("twig stem", smooth_profile(stem, 6), 0.0028, 8), Material("twig bark", (0.10, 0.055, 0.03), 0.8), m @ Matrix.Rotation(math.radians(90), 4, "Z"))
    turn = m @ Matrix.Rotation(math.radians(90), 4, "Z")
    for y, side, size, rise in ((-0.10, 50, 0.8, 8), (-0.09, -48, 0.9, 6), (-0.03, 46, 1.0, 16), (-0.02, -50, 1.05, 4), (0.05, 40, 0.8, 12), (0.055, -42, 0.8, 10), (0.10, 0, 0.85, 8), (-0.03, 4, 1.0, 4), (-0.11, 0, 0.8, 2)):
        add("twig", mesh, needles, turn @ place((0, y, 0.004), yaw=side, pitch=rise, scale=size))

    # A spruce cone: scales in Fibonacci order.
    wood = Material("cone", roughness=0.55)
    shade = wood.node("ShaderNodeSeparateXYZ", {0: wood.node("ShaderNodeTexCoord").outputs["UV"]}).outputs[1]
    wood.set(base_color=wood.ramp(shade, (0.0, (0.075, 0.030, 0.012)), (0.8, (0.22, 0.105, 0.045)), (1.0, (0.36, 0.20, 0.10))))

    def scale(u, v):
        half = 0.0085 * np.sin(np.pi * (0.12 + 0.76 * v)) ** 0.8
        return (2 * u - 1) * half, 0.0135 * v, 0.004 * v**2 - 0.0025 * (2 * u - 1) ** 2

    scale_mesh = surface("cone scale", scale, 6, 6)
    cone = on_table(-57.5, 0.425, yaw=35, lift=0.021) @ Matrix.Rotation(math.radians(90), 4, "X") @ Matrix.Rotation(math.radians(12), 4, "Y")
    count, length = 120, 0.085
    for i in range(count):
        t = (i + 0.5) / count
        girth = 0.0125 * math.sin(math.pi * (0.13 + 0.80 * t)) ** 0.7
        a = i * 2.399963
        out = Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0, girth * 0.55, (t - 0.5) * length)) @ Matrix.Rotation(math.radians(38 + 36 * t), 4, "X")
        add("cone scale", scale_mesh, wood, cone @ out @ Matrix.Scale(0.7 + 0.6 * math.sin(math.pi * (0.1 + 0.8 * t)), 4))


def build_pen():
    leather = Material("notebook", roughness=0.5, coat_weight=0.2)
    hide = leather.noise(scale=260, detail=4)
    leather.set(base_color=leather.ramp(hide, (0.3, (0.050, 0.012, 0.014)), (0.7, (0.105, 0.026, 0.028)))).bump(hide, 0.0005, 0.6)
    pages = Material("pages", (0.70, 0.62, 0.47), 0.8)
    pages.bump(pages.node("ShaderNodeTexWave", {"Vector": pages.coords(), "Scale": 260.0}, bands_direction="Z").outputs[0], 0.0004)
    resin = Material("pen resin", (0.012, 0.012, 0.016), 0.08, coat_weight=1.0)
    gold = Material("pen gold", (0.86, 0.56, 0.20), 0.14, metallic=1.0)
    steel = Material("nib", (0.80, 0.62, 0.34), 0.16, metallic=1.0)
    ribbon = Material("ribbon", (0.32, 0.02, 0.03), 0.5)
    w, d, h = 14.5 * CM, 10 * CM, 1.9 * CM
    m = on_table(70, 0.50, yaw=17)
    box("cover bottom", (-w / 2, -d / 2, 0), (w / 2, d / 2, 0.0022), leather, 0.0009, m)
    box("cover top", (-w / 2, -d / 2, h - 0.0022), (w / 2, d / 2, h), leather, 0.0009, m)
    box("spine", (-w / 2, d / 2 - 0.0022, 0), (w / 2, d / 2 + 0.0005, h), leather, 0.0009, m)
    box("pages", (-w / 2 + 0.003, -d / 2 + 0.003, 0.002), (w / 2 - 0.003, d / 2, h - 0.002), pages, 0, m)
    add("ribbon", surface("ribbon", lambda u, v: (0.02 + 0.004 * u, -d / 2 + 0.004 - 0.022 * v, h * 0.45 * (1 - v) ** 1.6 + 0.0006), 1, 14), ribbon, m)
    body = np.array([(0, 0), (0.30, 0.05), (0.42, 0.4), (0.56, 2.0), (0.60, 4.5), (0.60, 7.4), (0.62, 7.42), (0.62, 7.6), (0.60, 7.62), (0.52, 7.7), (0.46, 9.6), (0.50, 9.7), (0.42, 9.9), (0, 9.9)]) * CM
    pen = m @ place((-0.055, 0.004, h + 0.62 * CM), yaw=-14) @ Matrix.Rotation(math.radians(88.6), 4, "Y")
    add("pen", lathe("pen", body, 48), resin, pen)
    for z, r in ((7.5, 0.632), (2.0, 0.572), (9.65, 0.512)):
        add("pen ring", lathe("pen ring", np.array([(r, -0.09), (r + 0.015, -0.05), (r + 0.015, 0.05), (r, 0.09)]) * CM, 48), gold, pen @ Matrix.Translation((0, 0, z * CM)))
    nib = surface("nib", lambda u, v: (0.36 * CM * (1 - v) ** 0.8 * np.cos((u - 0.5) * 2.6) * 0.9 - 0.0006, 0.42 * CM * (1 - v) ** 0.75 * np.sin((u - 0.5) * 2.6), (9.8 + 2.3 * v) * CM), 12, 16)
    add("nib", nib, steel, pen @ Matrix.Rotation(math.pi, 4, "Z"))
    cap = np.array([(0, 0), (0.45, 0.05), (0.66, 0.5), (0.72, 1.5), (0.74, 5.6), (0.70, 5.7), (0.62, 5.7), (0.62, 5.0)]) * CM
    c = on_table(80, 0.405, yaw=40, lift=0.75 * CM) @ Matrix.Rotation(math.radians(90), 4, "Y")
    add("pen cap", lathe("pen cap", cap, 48), resin, c)
    add("cap ring", lathe("cap ring", np.array([(0.735, 4.9), (0.76, 4.95), (0.76, 5.35), (0.735, 5.4)]) * CM, 48), gold, c)
    clip = [(-0.0075, 0, 0.004), (-0.0105, 0, 0.007), (-0.0098, 0, 0.022), (-0.0084, 0, 0.040), (-0.0095, 0, 0.042)]
    add("cap clip", tube("cap clip", smooth_profile(clip, 5), 0.0011, 8), gold, c)


def build_streamers():
    """Paper streamers that somebody blew across the table, and confetti."""
    colors = [(0.62, 0.050, 0.045), (0.80, 0.47, 0.10), (0.72, 0.66, 0.54), (0.05, 0.22, 0.16)]
    papers = [Material(f"streamer {i}", c, 0.6, subsurface_weight=0.0) for i, c in enumerate(colors)]

    def streamer(points, material, radius, turns, width=0.0068, seed=0):
        path = smooth_profile(points, 30)
        ahead = np.gradient(path, axis=0)
        ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)

        def fn(u, v):
            t = v * (len(path) - 1)
            p = np.stack([np.interp(t, np.arange(len(path)), path[:, i]) for i in range(3)], -1)
            f = np.stack([np.interp(t, np.arange(len(path)), ahead[:, i]) for i in range(3)], -1)
            side = np.stack([-f[..., 1], f[..., 0], 0 * f[..., 0]], -1)
            side /= np.linalg.norm(side, axis=-1, keepdims=True)
            a = v * turns * 2 * np.pi + 0.6 * np.sin(v * 13 + seed)
            r = radius * (0.85 + 0.25 * np.sin(v * 9 + seed))
            q = p + side * (r * np.cos(a))[..., None] + f * ((u - 0.5) * width)[..., None]
            z = p[..., 2] + r * (1 + np.sin(a)) + 0.0006
            return q[..., 0], q[..., 1], z

        add("streamer", surface("streamer", fn, 2, int(turns * 28)), material)

    at = lambda azimuth, distance, lift=0.0: tuple(seen_at(azimuth, distance, TABLE_Z + lift))
    streamer([at(-62, 0.72), at(-52, 0.70), at(-39, 0.49), at(-33, 0.56), at(-25, 0.60), at(-20, 0.66)], papers[0], 0.013, 21, seed=1)
    streamer([at(14.5, 0.62), at(22, 0.66), at(31, 0.70), at(38, 0.64), at(44, 0.58), at(52, 0.56)], papers[1], 0.012, 20, seed=2)
    streamer([at(62, 0.66), at(72, 0.64), at(82, 0.68), at(95, 0.60), at(108, 0.55)], papers[2], 0.014, 17, seed=3)
    streamer([at(-92, 0.48), at(-84, 0.44), at(-74, 0.42), at(-64, 0.60)], papers[3], 0.011, 14, seed=4)

    rng = random.Random(3)
    discs = [lathe("confetti", [(0, 0.0002), (0.0030, 0.0002), (0.0030, 0), (0, 0)], 14) for _ in papers]
    for _ in range(420):
        azimuth, distance = rng.uniform(-110, 120), 0.36 + 0.55 * rng.random() ** 1.4
        if abs(azimuth - 2.6) < 13 and distance > 0.52:
            continue
        m = on_table(azimuth, distance, lift=0.0004, yaw=rng.uniform(0, 360), pitch=rng.uniform(-9, 9))
        p = m.translation
        if abs(p.x) < TABLE["x"] - 0.02 and p.y < TABLE["front"] - 0.02:
            i = rng.randrange(len(papers))
            add("confetti", discs[i], papers[i], m)


def build_table_top():
    build_table()
    build_hidden_casters()
    build_tangerines()
    build_walnuts()
    build_cookies()
    build_champagne()
    build_cards()
    build_matches()
    build_coins()
    build_twig()
    build_pen()
    build_streamers()
