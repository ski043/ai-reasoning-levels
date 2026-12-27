"""The room itself: walls, beams, the giant window with its curtains, the fireplace, and the dim rest behind the guest."""

import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

from world_kit import (
    CEILING_Z, FLOOR_Z, Material, add, area_lamp, ball_mesh, box, box_mesh, glow, lamp, lathe,
    mesh_from, place, seen_at, smooth_profile, surface, tube, warm_white,
)
from world_tree import basis, needle_material, twig_mesh

LEFT, RIGHT, FRONT, BACK = -2.75, 2.35, 2.65, -2.70

FIRE_COLOR = (1.0, 0.33, 0.065)
CANDLE_COLOR = (1.0, 0.46, 0.15)
LAMP_COLOR = (1.0, 0.62, 0.30)


def wood_material(name, dark, light, scale=(1.2, 14, 14), roughness=0.4, **inputs):
    m = Material(name, roughness=roughness, **inputs)
    grain = m.noise(m.coords("Object", scale), scale=2.5, detail=5, distortion=0.8)
    return m.set(base_color=m.ramp(grain, (0.3, dark), (0.7, light)))


def build_shell():
    wall = Material("wall", roughness=0.85)
    position = wall.node("ShaderNodeSeparateXYZ", {0: wall.coords()})
    along = wall.math("ADD", position.outputs[0], position.outputs[1])
    stripes = wall.node("ShaderNodeMapRange", {0: wall.math("PINGPONG", wall.math("DIVIDE", along, 0.105), 0.5), 1: 0.22, 2: 0.28}).outputs[0]
    wall.set(base_color=wall.ramp(stripes, (0.0, (0.060, 0.105, 0.078)), (1.0, (0.100, 0.155, 0.112))))
    plaster = Material("ceiling plaster", (0.42, 0.36, 0.27), 0.9)
    panel = wood_material("panelling", (0.040, 0.017, 0.008), (0.095, 0.042, 0.018), (12, 12, 1.0), 0.38)
    beam = wood_material("beams", (0.030, 0.014, 0.007), (0.080, 0.038, 0.017), (1.0, 12, 12), 0.6)
    floor = wood_material("floor", (0.045, 0.020, 0.009), (0.105, 0.050, 0.022), (12, 1.0, 12), 0.35)

    window = WINDOW
    t = 0.18
    box("floor", (LEFT - t, BACK - t, FLOOR_Z - 0.1), (RIGHT + t, FRONT + t, FLOOR_Z), floor)
    box("ceiling", (LEFT - t, BACK - t, CEILING_Z), (RIGHT + t, FRONT + t, CEILING_Z + 0.1), plaster)
    box("left wall", (LEFT - t, BACK, FLOOR_Z), (LEFT, FRONT, CEILING_Z), wall)
    box("right wall", (RIGHT, BACK, FLOOR_Z), (RIGHT + t, FRONT, CEILING_Z), wall)
    box("window wall left", (LEFT, FRONT, FLOOR_Z), (window["left"], FRONT + t, CEILING_Z), wall)
    box("window wall right", (window["right"], FRONT, FLOOR_Z), (RIGHT, FRONT + t, CEILING_Z), wall)
    box("window wall below", (window["left"], FRONT, FLOOR_Z), (window["right"], FRONT + t, window["bottom"]), panel)
    box("window wall above", (window["left"], FRONT, window["top"]), (window["right"], FRONT + t, CEILING_Z), wall)

    # Panelling up to the height of the table and a rail on top of it.
    rail = FLOOR_Z + 0.98
    for name, lower, upper in (
        ("left", (LEFT, BACK, FLOOR_Z), (LEFT + 0.03, FRONT, rail)),
        ("right", (RIGHT - 0.03, BACK, FLOOR_Z), (RIGHT, FRONT, rail)),
        ("front left", (LEFT, FRONT - 0.03, FLOOR_Z), (window["left"] - 0.05, FRONT, rail)),
        ("front right", (window["right"] + 0.05, FRONT - 0.03, FLOOR_Z), (RIGHT, FRONT, rail)),
    ):
        box(f"panel {name}", lower, upper, panel)
        lower, upper = Vector(lower), Vector(upper)
        box(f"rail {name}", (lower.x - 0.02, lower.y - 0.02, rail), (upper.x + 0.02, upper.y + 0.02, rail + 0.035), panel, 0.008)

    for y in np.arange(BACK + 0.35, FRONT, 0.78):
        box("beam", (LEFT, y - 0.075, CEILING_Z - 0.17), (RIGHT, y + 0.075, CEILING_Z), beam, 0.012)
    box("main beam", (-0.28, BACK, CEILING_Z - 0.26), (-0.06, FRONT, CEILING_Z - 0.02), beam, 0.015)


# --- the window -------------------------------------------------------------------------------------

WINDOW = {"left": -1.02, "right": 1.24, "bottom": -0.36, "top": 1.74}
MULLIONS = (-0.45, 0.67)
TRANSOM = 0.98


def sky_image(width=64, height=512):
    """Smooth winter night: a pale glow of the snowed-in valley below, deep blue above. Linear values."""
    v = np.linspace(-1, 1, height)[:, None]  # -1 .. 1 = elevation -45 .. +45 degrees
    elevation = v * 45
    low, middle, high = np.array([0.050, 0.100, 0.200]), np.array([0.0165, 0.043, 0.120]), np.array([0.0040, 0.0115, 0.043])
    s = np.clip((elevation + 7) / 20, 0, 1) ** 0.7
    t = np.clip((elevation - 14) / 28, 0, 1)
    color = (low * (1 - s) + middle * s) * (1 - t) + high * t
    return np.repeat(color[:, None, :], width, axis=1)


def build_window():
    frame = Material("window frame", (0.34, 0.30, 0.23), 0.35, coat_weight=0.4)
    sill = Material("window sill", (0.42, 0.37, 0.29), 0.3, coat_weight=0.5)
    w = WINDOW
    y0, y1 = FRONT + 0.05, FRONT + 0.11

    def bar(x0, x1, z0, z1, depth=0.0):
        box("window bar", (x0, y0 - depth, z0), (x1, y1, z1), frame, 0.006)

    bar(w["left"], w["left"] + 0.07, w["bottom"], w["top"])
    bar(w["right"] - 0.07, w["right"], w["bottom"], w["top"])
    bar(w["left"], w["right"], w["bottom"], w["bottom"] + 0.08)
    bar(w["left"], w["right"], w["top"] - 0.07, w["top"])
    bar(w["left"], w["right"], TRANSOM - 0.04, TRANSOM + 0.04, 0.02)
    for x in MULLIONS:
        bar(x - 0.036, x + 0.036, w["bottom"], w["top"], 0.02)
    # Thin glazing bars: only in the side casements and above the transom, so that the middle stays open.
    for x0, x1 in ((w["left"], MULLIONS[0]), (MULLIONS[1], w["right"])):
        for z in (0.09, 0.53):
            bar(x0, x1, z - 0.012, z + 0.012)
    for a, b in ((w["left"], MULLIONS[0]), (MULLIONS[0], MULLIONS[1]), (MULLIONS[1], w["right"])):
        parts = 3 if b - a > 0.8 else 2
        for i in range(1, parts):
            x = a + (b - a) * i / parts
            bar(x - 0.012, x + 0.012, TRANSOM, w["top"])
        bar(a, b, 1.35, 1.374)
    box("sill", (w["left"] - 0.08, FRONT - 0.13, w["bottom"] - 0.035), (w["right"] + 0.08, FRONT + 0.06, w["bottom"]), sill, 0.012)

    # Snow has piled up on the bars outside.
    snow = Material("snow", (0.75, 0.80, 0.88), 0.7).emit("night", (0.34, 0.58, 1.0), 0.05)
    rng = np.random.default_rng(4)
    for a, b in ((w["left"], MULLIONS[0]), (MULLIONS[0], MULLIONS[1]), (MULLIONS[1], w["right"])):
        for z, height in ((TRANSOM + 0.03, 0.05), (w["bottom"] + 0.06, 0.09)):
            tilt = rng.uniform(-0.35, 0.35)

            def heap(u, v, a=a, b=b, z=z, height=height, tilt=tilt):
                crest = height * (0.62 + tilt * (u - 0.5) + 0.4 * (2 * u - 1) ** 4 + 0.06 * np.sin(u * 17 + tilt * 9))
                return a + (b - a) * u, y1 + 0.055 * v, z + crest * np.sqrt(np.clip(1 - (v - 0.15) ** 2 * 1.1, 0, 1))

            add("snow heap", surface("snow heap", heap, 40, 6), snow)

    pixels = sky_image()
    image = bpy.data.images.new("night sky", pixels.shape[1], pixels.shape[0], float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.concatenate([pixels, np.ones_like(pixels[..., :1])], -1).astype(np.float32).ravel())
    sky = Material("night sky")
    sky.pure_emission("night", sky.image(image, "Linear"), 1.0)
    distance = 4.0

    def backdrop(u, v):
        elevation = np.radians((v * 2 - 1) * 45)
        return (u - 0.5) * 14, FRONT + distance + 0 * u, (distance + FRONT) * np.tan(elevation)

    add("sky", surface("sky", backdrop, 1, 256), sky)
    # The sky alone would leave the room black; this is its soft light, a little stronger than real.
    area_lamp("night", "window light", (0.11, FRONT + 0.02, 0.65), (0.05, 0, -0.1), (2.1, 1.9), (0.22, 0.42, 1.0), 0.16)


def build_curtains():
    velvet = Material("velvet", (0.155, 0.012, 0.022), 0.75, sheen_weight=0.6, sheen_roughness=0.35, sheen_tint=(1.0, 0.35, 0.35))
    gold = Material("curtain gold", (0.60, 0.36, 0.10), 0.42, metallic=0.8)
    top, bottom, tie = 1.86, FLOOR_Z + 0.02, 0.02

    def curtain(outer, inner, tied):
        """Hangs between two x positions; at the tie-back it is drawn to `tied`, near the outer edge."""

        def fn(u, v):
            z = top + (bottom - top) * v
            drop = (top - z) / (top - tie)
            gather = np.where(drop < 1, np.clip(drop, 0, 1) ** 2.6, np.clip(1 - (drop - 1) * 0.55, 0.45, 1))
            edge = inner + (tied - inner) * gather
            folds = 7.0
            wave = np.sin(u * folds * 2 * np.pi + 0.7 * np.sin(v * 3) + 0.5 * np.sin(u * 9))
            depth = 0.050 * (1 - 0.35 * gather)
            return outer + (edge - outer) * u, FRONT - 0.13 - depth * wave - 0.03 * gather, z

        add("curtain", surface("curtain", fn, 240, 60), velvet)
        middle = (outer + tied) / 2
        half = abs(tied - outer) / 2 + 0.015
        band = [(middle + half * math.cos(a), FRONT - 0.15 - 0.085 * math.sin(a), tie - 0.03 * math.sin(a)) for a in np.linspace(-0.2, math.pi + 0.2, 24)]
        add("tie-back", tube("tie-back", band, 0.016, 8), gold)
        tassel = lathe("tassel", [(0, 0), (0.012, -0.004), (0.02, -0.02), (0.014, -0.034), (0.024, -0.06), (0.03, -0.15), (0, -0.155)], 20)
        add("tassel", tassel, gold, Matrix.Translation((middle + half * 0.4, FRONT - 0.25, tie - 0.04)))

    curtain(-1.50, -0.66, -1.12)
    curtain(1.86, 0.98, 1.42)

    def pelmet(u, v):
        x = -1.55 + 3.46 * u
        scallop = 0.055 * np.abs(np.sin(u * math.pi * 6))
        z = 1.97 - v * (0.24 + scallop)
        return x, FRONT - 0.21 - 0.018 * np.sin(u * 150) * v, z

    add("pelmet", surface("pelmet", pelmet, 360, 10), velvet)
    trim = [(-1.55 + 3.46 * u, FRONT - 0.225, 1.97 - 0.24 - 0.055 * abs(math.sin(u * math.pi * 6))) for u in np.linspace(0, 1, 220)]
    add("pelmet trim", tube("pelmet trim", trim, 0.010, 6), gold)
    box("pelmet board", (-1.57, FRONT - 0.24, 1.955), (1.93, FRONT, 1.995), wood_material("pelmet board", (0.05, 0.02, 0.01), (0.12, 0.05, 0.02)), 0.006)


# --- the fireplace ----------------------------------------------------------------------------------

BREAST_X = 2.03
HEARTH_Z = -0.39
OPENING = {"y0": 0.33, "y1": 1.29, "top": 0.21}
MANTEL_Z = 0.43
FIRE_CENTRE = Vector((BREAST_X + 0.16, 0.81, HEARTH_Z + 0.09))


def build_fireplace(rng):
    stone = Material("limestone", roughness=0.7)
    speck = stone.noise(scale=7, detail=6)
    stone.set(base_color=stone.ramp(speck, (0.3, (0.30, 0.25, 0.18)), (0.7, (0.46, 0.39, 0.29)))).bump(speck, 0.01, 0.6)
    plaster = Material("breast plaster", roughness=0.9)
    trowel = plaster.noise(scale=3.0, detail=5)
    plaster.set(base_color=plaster.ramp(trowel, (0.3, (0.36, 0.29, 0.19)), (0.7, (0.47, 0.39, 0.27)))).bump(trowel, 0.012, 0.7)
    brick = Material("sooty brick", roughness=0.9)
    bricks = brick.node("ShaderNodeTexBrick", {"Vector": brick.coords(rotation=(math.radians(90), 0, math.radians(90))), "Color1": (0.085, 0.034, 0.020), "Color2": (0.050, 0.022, 0.015), "Mortar": (0.028, 0.022, 0.019), "Scale": 5.0, "Mortar Size": 0.02})
    brick.set(base_color=bricks.outputs[0])
    oak = wood_material("mantel oak", (0.075, 0.032, 0.014), (0.17, 0.08, 0.034), (14, 1.2, 14), 0.42, coat_weight=0.25)

    y0, y1, top = OPENING["y0"], OPENING["y1"], OPENING["top"]
    breast = (0.05, 1.57)
    # Chimney breast around the opening.
    box("breast left", (BREAST_X, y1, FLOOR_Z), (RIGHT, breast[1], CEILING_Z), plaster, 0.01)
    box("breast right", (BREAST_X, breast[0], FLOOR_Z), (RIGHT, y0, CEILING_Z), plaster, 0.01)
    box("breast above", (BREAST_X, y0, top + 0.02), (RIGHT, y1, CEILING_Z), plaster)
    box("hearth", (BREAST_X - 0.32, breast[0] - 0.04, FLOOR_Z), (RIGHT, breast[1] + 0.04, HEARTH_Z), stone, 0.012)
    # Firebox.
    deep = BREAST_X + 0.46
    box("fireback", (deep, y0 - 0.1, HEARTH_Z), (deep + 0.05, y1 + 0.1, top + 0.3), brick)
    for y, slant in ((y0, 0.10), (y1, -0.10)):
        corners = [(BREAST_X, y), (deep, y + slant), (deep, y + slant - math.copysign(0.05, slant)), (BREAST_X, y - math.copysign(0.05, slant))]
        vertices = [(x, yy, z) for z in (HEARTH_Z, top + 0.3) for x, yy in corners]
        add("firebox side", mesh_from("firebox side", vertices, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], smooth=False), brick)
    box("throat", (BREAST_X, y0 - 0.1, top + 0.28), (deep, y1 + 0.1, top + 0.33), brick)

    # Stone surround: two pilasters and a flat arch.
    face = BREAST_X - 0.055
    for a, b in ((y0 - 0.17, y0 + 0.01), (y1 - 0.01, y1 + 0.17)):
        box("pilaster", (face, a, HEARTH_Z), (BREAST_X + 0.05, b, top + 0.03), stone, 0.012)
        box("pilaster foot", (face - 0.02, a - 0.015, HEARTH_Z), (BREAST_X, b + 0.015, HEARTH_Z + 0.09), stone, 0.01)
        box("pilaster head", (face - 0.02, a - 0.015, top - 0.03), (BREAST_X, b + 0.015, top + 0.03), stone, 0.01)
    arch = [(y0 + (y1 - y0) * t, top - 0.085 * (2 * t - 1) ** 2) for t in np.linspace(0, 1, 28)]
    contour = arch + [(y1 + 0.17, top + 0.16), (y0 - 0.17, top + 0.16)]
    k = len(contour)
    vertices = [(x, y, z) for x in (face, BREAST_X + 0.06) for y, z in contour]
    faces = [tuple(range(k)), tuple(range(k, 2 * k))[::-1]] + [(i, i + k, (i + 1) % k + k, (i + 1) % k) for i in range(k)]
    add("lintel", mesh_from("lintel", vertices, faces, smooth=False), stone)
    box("keystone", (face - 0.025, 0.755, top - 0.03), (BREAST_X, 0.865, top + 0.16), stone, 0.01)

    box("mantel", (BREAST_X - 0.21, breast[0] - 0.05, MANTEL_Z - 0.065), (BREAST_X + 0.02, breast[1] + 0.05, MANTEL_Z), oak, 0.012)
    box("mantel under", (BREAST_X - 0.13, breast[0] + 0.02, MANTEL_Z - 0.11), (BREAST_X, breast[1] - 0.02, MANTEL_Z - 0.065), oak, 0.01)

    build_fire(rng)
    build_mantelpiece(rng)
    build_mirror()


def build_fire(rng):
    """Logs on a bed of embers. The bright flames are drawn by the page; here is their light and a calm core."""
    char = Material("charred log", (0.022, 0.016, 0.012), 0.95)
    crack = char.math("POWER", char.noise(scale=26, detail=4), 5.0)
    char.set(emission_color=(1.0, 0.16, 0.02), emission_strength=0)
    _register_multiplied(char, crack, 5.0)
    ember = Material("embers", (0.03, 0.02, 0.02), 1.0)
    hot = ember.math("POWER", ember.noise(scale=30, detail=3), 3.0)
    ember.set(emission_color=(1.0, 0.20, 0.025))
    _register_multiplied(ember, hot, 2.2)
    iron = Material("iron", (0.02, 0.02, 0.02), 0.5, metallic=0.9)

    c = FIRE_CENTRE

    def bed(u, v):
        x, y = (u - 0.5) * 0.30, (v - 0.5) * 0.62
        lump = 0.012 * np.sin(x * 90 + 3 * np.sin(y * 40)) * np.sin(y * 70 + 2 * np.sin(x * 50))
        return c.x + x, c.y + y, HEARTH_Z + 0.062 * np.clip(1 - (2 * u - 1) ** 4, 0, 1) * np.clip(1 - (2 * v - 1) ** 4, 0, 1) + lump + 0.004

    add("embers", surface("embers", bed, 60, 100), ember)
    for dx, z, half, yaw, roll, radius in ((-0.07, 0.085, 0.30, 4, 2, 0.048), (0.08, 0.090, 0.29, -6, -2, 0.054), (0.0, 0.175, 0.27, 11, 4, 0.045), (0.03, 0.245, 0.17, -24, -14, 0.032)):
        path = [(0.006 * math.sin(t * 5 + dx * 40), half * t, 0.005 * math.cos(t * 7)) for t in np.linspace(-1, 1, 24)]
        radii = [radius * (1 + 0.06 * math.sin(t * 9 + dx * 100)) for t in np.linspace(-1, 1, 24)]
        add("log", tube("log", path, radii, 18), char, place((c.x + dx, c.y, HEARTH_Z + z), yaw=yaw, pitch=roll))
    for y in (-0.25, 0.25):
        add("andiron", tube("andiron", [(c.x + 0.12, c.y + y, HEARTH_Z + 0.05), (c.x - 0.15, c.y + y, HEARTH_Z + 0.05), (c.x - 0.17, c.y + y, HEARTH_Z + 0.09), (c.x - 0.17, c.y + y, HEARTH_Z + 0.2)], 0.010, 8), iron)
        add("andiron ball", ball_mesh("andiron ball", 0.024, 3), Material("andiron brass", (0.7, 0.42, 0.14), 0.25, metallic=1.0), Matrix.Translation((c.x - 0.17, c.y + y, HEARTH_Z + 0.215)))

    flame = Material("flame")
    height = flame.node("ShaderNodeSeparateXYZ", {0: flame.node("ShaderNodeTexCoord").outputs["UV"]}).outputs[1]
    color = flame.ramp(height, (0.0, (1.0, 0.34, 0.05)), (0.45, (1.0, 0.26, 0.03)), (1.0, (0.7, 0.08, 0.006)))
    # Calm for the camera, since the page adds the bright moving flames; glass, brass and polish see a full fire.
    mirrored = flame.math("ADD", flame.math("MULTIPLY", flame.node("ShaderNodeLightPath").outputs["Is Glossy Ray"], 3.5), 1.0)
    strength = flame.node("ShaderNodeMath", {0: mirrored, 1: 0.8}, operation="MULTIPLY")
    glow("fire", strength.inputs[1])
    emission = flame.node("ShaderNodeEmission", {"Color": color, "Strength": strength.outputs[0]})
    flame.links.new(emission.outputs[0], flame.output.inputs[0])
    for i in range(15):
        y = rng.gauss(0, 0.12)
        size = rng.uniform(0.6, 1.0) * (1 - abs(y) * 1.6)
        tall, wide, phase = 0.34 * size, 0.045 * (0.6 + size), rng.uniform(0, 6)

        def tongue(u, v, tall=tall, wide=wide, phase=phase):
            w = wide * np.sin(np.clip(v * 0.9 + 0.1, 0, 1) ** 0.6 * np.pi)
            sway = 0.045 * v**1.4 * np.sin(v * 5 + phase)
            return (u - 0.5) * 0.02, sway + (u - 0.5) * 2 * w, tall * v

        tongue_object = add("flame", surface("flame", tongue, 4, 16), flame, Matrix.Translation((c.x + rng.uniform(-0.08, 0.08), c.y + y, HEARTH_Z + rng.uniform(0.08, 0.2))))
        tongue_object.visible_diffuse = False
        tongue_object.visible_shadow = False
    # The light of the fire: three soft spheres low in the hearth.
    for dy, z, power in ((-0.13, 0.20, 0.66), (0.02, 0.29, 0.95), (0.15, 0.19, 0.62)):
        lamp("fire", "fire light", (c.x - 0.05, c.y + dy, HEARTH_Z + z), FIRE_COLOR, power, radius=0.075, glossy=False)


    # The upper flames lean out of the hearth: this lights the mantel, the hearth stone and the room.
    area_lamp("fire", "fire glow", (BREAST_X - 0.10, c.y, HEARTH_Z + 0.27), (0.4, 0.3, 0.25), (0.62, 0.36), FIRE_COLOR, 4.4)


def _register_multiplied(material, factor, strength):
    """Emission = factor * strength, where only `strength` is switched by the light group."""
    multiply = material.node("ShaderNodeMath", {0: factor, 1: strength}, operation="MULTIPLY")
    material.links.new(multiply.outputs[0], material.bsdf.inputs["Emission Strength"])
    glow("fire", multiply.inputs[1])


CANDLES = []  # flame centres, filled by build_mantelpiece
GARLAND_BULBS = []


def build_mantelpiece(rng):
    wax = Material("candle wax", (0.72, 0.62, 0.45), 0.45, subsurface_weight=0.6, subsurface_radius=(0.03, 0.015, 0.008), subsurface_scale=0.6)
    brass = Material("mantel brass", (0.72, 0.45, 0.16), 0.25, metallic=1.0)
    x = BREAST_X - 0.105

    for y, height, radius, stick in ((0.17, 0.15, 0.011, 0.13), (0.27, 0.10, 0.026, 0.0), (0.345, 0.055, 0.028, 0.0), (1.27, 0.075, 0.028, 0.0), (1.36, 0.16, 0.011, 0.09), (1.45, 0.13, 0.011, 0.15)):
        if stick:
            profile = [(0.0, 0.0), (0.042, 0.0), (0.042, 0.006), (0.016, 0.014), (0.007, 0.03), (0.007, stick * 0.5), (0.013, stick * 0.55), (0.007, stick * 0.62), (0.007, stick - 0.02), (0.02, stick - 0.006), (0.02, stick), (0.0, stick)]
            add("candlestick", lathe("candlestick", profile, 24), brass, Matrix.Translation((x, y, MANTEL_Z)))
        base = MANTEL_Z + stick
        add("candle", lathe("candle", [(0, height - 0.004), (radius * 0.8, height), (radius, height - 0.006), (radius, 0), (0, 0)], 24), wax, Matrix.Translation((x, y, base)))
        flame = Vector((x, y, base + height + 0.022))
        CANDLES.append(flame)
        lamp("fire", "candle light", flame, CANDLE_COLOR, 0.024, radius=0.011, glossy=False)

    # Greeting cards.
    papers = [Material(f"card {i}", c, 0.7) for i, c in enumerate(((0.70, 0.64, 0.52), (0.36, 0.05, 0.05), (0.08, 0.18, 0.13), (0.66, 0.60, 0.50), (0.60, 0.42, 0.20)))]
    for i, (y, w, h) in enumerate(((0.47, 0.115, 0.165), (0.60, 0.15, 0.105), (0.755, 0.12, 0.17), (0.92, 0.155, 0.11), (1.06, 0.11, 0.155))):
        for side in (-1, 1):
            leaf = place((x + 0.03, y, MANTEL_Z), yaw=rng.uniform(-6, 6) + side * 2) @ Matrix.Rotation(math.radians(side * 12), 4, "Y") @ Matrix.Translation((side * h * 0.2, 0, 0))
            box("card", (-0.001, -w / 2, 0), (0.001, w / 2, h), papers[i], 0, leaf)

    # A fir garland along the edge of the mantel, with small warm lights.
    needles = needle_material()
    twigs = [twig_mesh(f"garland twig {i}", length=0.12, needles=60, seed=50 + i) for i in range(3)]
    edge = BREAST_X - 0.235

    def garland(t):
        y = 0.0 + 1.62 * t
        return Vector((edge, y, MANTEL_Z - 0.035 - 0.10 * abs(math.sin(t * math.pi * 3))))

    for i in range(230):
        t = rng.random()
        ahead = garland(min(t + 0.01, 1)) - garland(max(t - 0.01, 0))
        direction = ahead.normalized() * rng.choice([-1, 1]) + Vector((rng.uniform(-0.8, 0.1), 0, rng.gauss(0, 0.55)))
        add("garland twig", rng.choice(twigs), needles, basis(garland(t), direction, scale=rng.uniform(0.6, 0.9)))
    red = Material("garland berries", (0.40, 0.012, 0.012), 0.2, coat_weight=1.0)
    for i in range(16):
        p = garland((i + 0.5) / 16) + Vector((-0.03, rng.gauss(0, 0.02), rng.gauss(0, 0.012)))
        add("berry", ball_mesh("berry", rng.uniform(0.013, 0.021), 3), red, Matrix.Translation(p))
    for i in range(34):
        p = garland(rng.random()) + Vector((-0.036, 0, rng.gauss(0, 0.028)))
        color = warm_white(rng)
        GARLAND_BULBS.append({"kind": "bulb", "position": p, "color": color, "power": rng.lognormvariate(-1.35, 0.5), "coloured": False})
        lamp("tree", "garland bulb", p, color, 0.0026, radius=0.006, glossy=False)

    # Stockings; the small one is the cat's.
    knit = [Material("stocking red", (0.30, 0.018, 0.022), 0.85, sheen_weight=0.3), Material("stocking green", (0.03, 0.10, 0.06), 0.85, sheen_weight=0.3)]
    cuff = Material("stocking cuff", (0.66, 0.60, 0.50), 0.9)
    for y, size, m in ((0.19, 1.0, 0), (1.42, 1.0, 1), (1.30, 0.55, 0)):
        path = [(0, 0, 0), (0, 0, -0.10), (0, 0, -0.19), (0, -0.015, -0.25), (0, -0.055, -0.285), (0, -0.11, -0.295)]
        curve = smooth_profile(path, 5)
        radii = np.interp(np.linspace(0, 1, len(curve)), [0, 0.5, 0.72, 0.9, 1], [0.052, 0.046, 0.052, 0.045, 0.02])
        matrix = Matrix.Translation((BREAST_X - 0.10, y, MANTEL_Z - 0.13)) @ Matrix.Diagonal((0.55 * size, size, size, 1))
        add("stocking", tube("stocking", curve, radii, 16), knit[m], matrix)
        add("stocking cuff", tube("cuff", [(0, 0, -0.055), (0, 0, 0.012)], 0.060, 16), cuff, matrix)


MIRROR = {"x": BREAST_X - 0.022, "y0": 0.46, "y1": 1.16, "z0": 0.66, "z1": 1.42}


def build_mirror():
    glass = Material("mirror", (0.80, 0.80, 0.78), 0.02, metallic=1.0)
    gold = Material("mirror frame", (0.60, 0.37, 0.12), 0.35, metallic=0.9)
    gold.bump(gold.noise(scale=45, detail=3), 0.006, 0.7)
    m = MIRROR
    box("mirror glass", (m["x"], m["y0"], m["z0"]), (BREAST_X, m["y1"], m["z1"]), glass)
    w = 0.065
    for lower, upper in (((m["y0"] - w, m["z0"] - w), (m["y1"] + w, m["z0"])), ((m["y0"] - w, m["z1"]), (m["y1"] + w, m["z1"] + w)), ((m["y0"] - w, m["z0"]), (m["y0"], m["z1"])), ((m["y1"], m["z0"]), (m["y1"] + w, m["z1"]))):
        box("mirror frame", (m["x"] - 0.03, *lower), (BREAST_X, *upper), gold, 0.014)
    crest = ball_mesh("mirror crest", 1, 3)
    add("mirror crest", crest, gold, Matrix.Translation((m["x"] - 0.01, (m["y0"] + m["y1"]) / 2, m["z1"] + w + 0.03)) @ Matrix.Diagonal((0.025, 0.14, 0.06, 1)))


# --- furniture and the rest of the room --------------------------------------------------------------


def build_armchair():
    """A wing chair next to the fire, turned towards it."""
    velvet = Material("chair velvet", (0.060, 0.130, 0.095), 0.8, sheen_weight=0.8, sheen_roughness=0.3, sheen_tint=(0.7, 1.0, 0.8))
    wood = Material("chair legs", (0.05, 0.02, 0.01), 0.35)
    p = seen_at(110, 1.80, FLOOR_Z)
    m = place(p, yaw=14)  # chair space: the sitter looks along +Y
    box("chair seat", (-0.31, -0.28, 0.24), (0.31, 0.36, 0.46), velvet, 0.06, m)
    box("chair cushion", (-0.27, -0.22, 0.42), (0.27, 0.38, 0.55), velvet, 0.055, m)
    back = m @ Matrix.Translation((0, -0.30, 0.42)) @ Matrix.Rotation(math.radians(10), 4, "X")
    box("chair back", (-0.33, -0.09, 0), (0.33, 0.09, 0.74), velvet, 0.085, back)
    for side in (-1, 1):
        box("chair arm", (side * 0.36 - 0.075, -0.30, 0.26), (side * 0.36 + 0.075, 0.33, 0.68), velvet, 0.07, m)
        wing = back @ Matrix.Translation((side * 0.33, 0.08, 0.42)) @ Matrix.Rotation(math.radians(side * -14), 4, "Z")
        box("chair wing", (-0.05, -0.14, -0.16), (0.05, 0.17, 0.30), velvet, 0.048, wing)
        for y in (-0.26, 0.28):
            box("chair leg", (side * 0.3 - 0.022, y - 0.022, 0), (side * 0.3 + 0.022, y + 0.022, 0.26), wood, 0.004, m)
    blanket = Material("blanket", roughness=0.95, sheen_weight=0.4)
    check = blanket.node("ShaderNodeTexChecker", {"Vector": blanket.coords("UV"), "Color1": (0.13, 0.016, 0.022), "Color2": (0.20, 0.10, 0.045), "Scale": 11.0}).outputs[0]
    blanket.set(base_color=check)

    def throw(u, v):
        x = -0.02 + 0.30 * u
        arc = v * 0.9 - 0.25
        z = np.where(arc < 0, 1.19 + arc * 1.4, 1.19 - np.clip(arc - 0.14, 0, 1) * 1.1)
        y = -0.40 + np.clip(arc, 0, 0.14) * 1.7 - np.where(arc < 0, 0.10, 0) * 0 + 0.012 * np.sin(u * 14 + v * 4)
        return x, np.where(arc < 0, -0.565 - 0.1 * arc, y), z + 0.008 * np.sin(u * 9)

    add("blanket", surface("blanket", throw, 24, 40), blanket, m)


def build_floor_lamp():
    brass = Material("lamp brass", (0.6, 0.38, 0.15), 0.3, metallic=1.0)
    p = seen_at(134, 2.15, FLOOR_Z)
    add("lamp stand", lathe("lamp stand", [(0.0, 0.0), (0.15, 0.0), (0.15, 0.015), (0.03, 0.035), (0.012, 0.06), (0.012, 1.42), (0, 1.42)], 24), brass, Matrix.Translation(p))
    shade = Material("lamp shade", (0.70, 0.55, 0.34), 0.8)
    height = shade.node("ShaderNodeSeparateXYZ", {0: shade.node("ShaderNodeTexCoord").outputs["UV"]}).outputs[1]
    shade.emit("tree", shade.ramp(height, (0.0, (1.0, 0.56, 0.24)), (0.5, (1.0, 0.50, 0.19)), (1.0, (0.55, 0.22, 0.07))), 0.55)
    add("lamp shade", surface("lamp shade", lambda u, v: ((0.23 - 0.10 * v) * np.cos(u * 2 * np.pi), (0.23 - 0.10 * v) * np.sin(u * 2 * np.pi), 1.30 + 0.26 * v), 32, 6, wrap_u=False), shade, Matrix.Translation(p))
    lamp("tree", "floor lamp", p + Vector((0, 0, 1.40)), LAMP_COLOR, 0.36, 0.035, glossy=False)


def build_bookshelves(rng):
    wood = wood_material("shelf wood", (0.035, 0.015, 0.007), (0.085, 0.038, 0.016), (10, 10, 1.4), 0.4)
    spines = Material("books", roughness=0.6)
    spines.set(base_color=spines.node("ShaderNodeObjectInfo").outputs["Color"])
    palette = [(0.17, 0.03, 0.025), (0.035, 0.075, 0.055), (0.05, 0.065, 0.13), (0.22, 0.13, 0.05), (0.09, 0.045, 0.025), (0.32, 0.26, 0.17), (0.12, 0.02, 0.05)]
    cube = box_mesh("book", (1, 1, 1))
    x0, x1, y0, y1 = -0.95, 2.05, BACK, BACK + 0.30
    levels = np.linspace(FLOOR_Z + 0.10, CEILING_Z - 0.42, 7)
    box("shelf plinth", (x0, y0, FLOOR_Z), (x1, y1 + 0.02, FLOOR_Z + 0.10), wood)
    box("shelf back", (x0, y0, FLOOR_Z), (x1, y0 + 0.02, CEILING_Z - 0.3), wood)
    box("shelf cornice", (x0 - 0.05, y0, CEILING_Z - 0.42), (x1 + 0.05, y1 + 0.05, CEILING_Z - 0.32), wood, 0.02)
    bays = np.linspace(x0, x1, 5)
    for x in bays:
        box("shelf side", (x - 0.018, y0, FLOOR_Z), (x + 0.018, y1, CEILING_Z - 0.4), wood)
    for z in levels:
        box("shelf", (x0, y0, z - 0.013), (x1, y1, z + 0.013), wood)
    for z in levels[:-1]:
        for a, b in zip(bays[:-1], bays[1:]):
            x = a + 0.025
            while x < b - 0.05:
                if rng.random() < 0.07:
                    x += rng.uniform(0.05, 0.16)
                    continue
                w, h, d = rng.uniform(0.018, 0.05), rng.uniform(0.19, 0.285), rng.uniform(0.15, 0.21)
                if x + w > b - 0.02:
                    break
                tilt = rng.choice([0, 0, 0, 0, 0, 7])
                book = add("book", cube, spines, place((x + w / 2, y1 - d / 2 - 0.02, z + 0.013 + h / 2), roll=tilt, scale=(w, d, h)))
                tone = rng.uniform(0.6, 1.3)
                book.color = (*(c * tone for c in rng.choice(palette)), 1)
                x += w + (0.03 if tilt else 0.001)


def build_door():
    """The door to the hallway stands ajar. Behind it is light: the others are celebrating over there."""
    wood = wood_material("door wood", (0.05, 0.021, 0.010), (0.12, 0.054, 0.024), (10, 10, 1.2), 0.35)
    hall = Material("hallway", (0.62, 0.50, 0.34), 0.85)
    brass = Material("door brass", (0.7, 0.45, 0.17), 0.25, metallic=1.0)
    x0, x1, top = -2.25, -1.40, FLOOR_Z + 2.02
    y = BACK
    # The rear wall with the doorway in it.
    wall = bpy.data.materials["wall"]
    for lower, upper in (((LEFT, FLOOR_Z), (x0, CEILING_Z)), ((x1, FLOOR_Z), (RIGHT, CEILING_Z)), ((x0, top), (x1, CEILING_Z))):
        box("rear wall", (lower[0], y - 0.12, lower[1]), (upper[0], y, upper[1]), wall)
    far = y - 1.35
    box("hallway wall", (x0 - 2.2, far - 0.05, FLOOR_Z), (x1 + 1.2, far, CEILING_Z), hall)
    box("hallway end", (x0 - 2.25, far, FLOOR_Z), (x0 - 2.2, y - 0.12, CEILING_Z), hall)
    box("hallway ceiling", (x0 - 2.2, far, CEILING_Z - 0.3), (x1 + 1.2, y - 0.12, CEILING_Z - 0.25), hall)
    box("hallway floor", (x0 - 2.2, far, FLOOR_Z - 0.05), (x1 + 1.2, y - 0.12, FLOOR_Z), wood)
    lamp("tree", "hallway light", (x0 - 0.1, y - 0.75, FLOOR_Z + 1.95), LAMP_COLOR, 0.55, 0.10, glossy=False)
    for a, b in ((x0 - 0.09, x0), (x1, x1 + 0.09)):
        box("door frame", (a, y - 0.12, FLOOR_Z), (b, y + 0.03, top + 0.09), wood, 0.01)
    box("door head", (x0 - 0.12, y - 0.12, top), (x1 + 0.12, y + 0.04, top + 0.12), wood, 0.012)
    leaf = place((x1 - 0.01, y - 0.08, FLOOR_Z), yaw=180 + 50)
    box("door leaf", (0, -0.04, 0.01), (x1 - x0 - 0.02, 0, top - FLOOR_Z - 0.01), wood, 0.006, leaf)
    for z0, z1 in ((0.15, 0.85), (1.0, 1.85)):
        box("door panel", (0.12, -0.005, z0), (0.70, 0.012, z1), wood, 0.01, leaf)
    add("door knob", ball_mesh("door knob", 0.028, 3), brass, leaf @ Matrix.Translation((0.76, 0.045, 0.98)))


def build_sideboard(rng):
    """Left of the door: a sideboard with a wireless set, its dial glowing, and a painting above."""
    wood = wood_material("sideboard wood", (0.05, 0.02, 0.009), (0.13, 0.055, 0.022), (10, 1.2, 10), 0.3, coat_weight=0.4)
    gold = Material("painting frame", (0.45, 0.28, 0.10), 0.4, metallic=0.8)
    x = LEFT + 0.03
    box("sideboard", (x, -1.75, FLOOR_Z + 0.12), (x + 0.42, -0.45, FLOOR_Z + 0.86), wood, 0.015)
    radio = (x + 0.08, -1.05, FLOOR_Z + 0.86)
    box("wireless", radio, (radio[0] + 0.24, radio[1] + 0.46, radio[2] + 0.34), wood, 0.05)
    dial = Material("wireless dial").pure_emission("tree", (1.0, 0.42, 0.09), 0.40)
    box("wireless dial", (radio[0] + 0.238, radio[1] + 0.09, radio[2] + 0.05), (radio[0] + 0.246, radio[1] + 0.37, radio[2] + 0.11), dial)
    cloth = Material("wireless cloth", (0.24, 0.17, 0.08), 0.9)
    box("wireless cloth", (radio[0] + 0.237, radio[1] + 0.07, radio[2] + 0.14), (radio[0] + 0.243, radio[1] + 0.39, radio[2] + 0.29), cloth)
    canvas = Material("painting", roughness=0.4, coat_weight=0.5)
    paint = canvas.noise(canvas.coords(scale=(1, 2.2, 4)), scale=1.4, detail=6)
    canvas.set(base_color=canvas.ramp(paint, (0.3, (0.03, 0.05, 0.045)), (0.5, (0.11, 0.12, 0.10)), (0.7, (0.30, 0.27, 0.20))))
    box("painting frame", (x, -1.65, 0.62), (x + 0.05, -0.55, 1.42), gold, 0.02)
    box("painting", (x + 0.045, -1.57, 0.70), (x + 0.056, -0.63, 1.34), canvas)


def build_wall_things():
    """A picture and a wall lamp between the window and the fireplace."""
    gold = Material("small frames", (0.42, 0.26, 0.10), 0.4, metallic=0.8)
    paper = Material("prints", (0.50, 0.44, 0.33), 0.5, coat_weight=0.6)
    ink = Material("print ink", (0.10, 0.08, 0.06), 0.6)
    x = RIGHT
    for y, z, w, h in ((2.10, 0.50, 0.36, 0.46),):
        box("small frame", (x - 0.03, y - w / 2, z - h / 2), (x, y + w / 2, z + h / 2), gold, 0.01)
        box("print", (x - 0.034, y - w / 2 + 0.03, z - h / 2 + 0.03), (x - 0.028, y + w / 2 - 0.03, z + h / 2 - 0.03), paper)
        box("motif", (x - 0.037, y - w * 0.22, z - h * 0.2), (x - 0.033, y + w * 0.22, z + h * 0.15), ink)

    brass = Material("wall lamp brass", (0.7, 0.45, 0.17), 0.25, metallic=1.0)
    shade = Material("wall lamp shade", (0.70, 0.52, 0.30), 0.8).emit("tree", (1.0, 0.46, 0.15), 0.42)
    y, z = 2.10, 1.02
    add("wall lamp plate", ball_mesh("wall lamp plate", 1, 3), brass, Matrix.Translation((x - 0.01, y, z - 0.05)) @ Matrix.Diagonal((0.02, 0.05, 0.08, 1)))
    for side in (-1, 1):
        arm = smooth_profile([(x - 0.01, y, z - 0.05), (x - 0.07, y + side * 0.05, z - 0.10), (x - 0.11, y + side * 0.11, z - 0.06), (x - 0.11, y + side * 0.12, z + 0.02)], 6)
        add("wall lamp arm", tube("wall lamp arm", arm, 0.007, 8), brass)
        foot = Matrix.Translation((x - 0.11, y + side * 0.12, z + 0.03))
        add("wall lamp shade", surface("wall lamp shade", lambda u, v: ((0.062 - 0.028 * v) * np.cos(u * 2 * np.pi), (0.062 - 0.028 * v) * np.sin(u * 2 * np.pi), 0.10 * v), 24, 4), shade, foot)
        lamp("tree", "wall lamp", foot @ Vector((0, 0, 0.05)), LAMP_COLOR, 0.035, 0.02, glossy=False)


def build_room(rng):
    build_shell()
    build_window()
    build_curtains()
    build_fireplace(rng)
    build_armchair()
    build_floor_lamp()
    build_bookshelves(rng)
    build_door()
    build_sideboard(rng)
    build_wall_things()
