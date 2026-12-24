"""
Four groups of light, baked separately so that the app can dim, flicker and
recolour each of them on its own:

    lamps  everything the light switch controls
    tree   the bulbs on the tree, the wreath and the garlands
    sea    the glow that comes in through the glass
    fire   the stove
"""
import math

import bpy
import numpy as np

import architecture as arc
from kit import srgb

GROUPS = {"lamps": [], "tree": [], "sea": [], "fire": [], "moon": [], "village": []}
MOON = np.array([5.2, 62.0, 15.5])     # the great jellyfish
WARM, BULB, SEA, FIRE = "#ffd2a0", "#ffb765", "#8fb4f0", "#ff7a2a"


def point(group, at, watts, radius=.05, colour=None):
    d = bpy.data.lights.new(group, "POINT")
    d.energy, d.shadow_soft_size = watts, radius
    d.color = srgb(colour or {"lamps": WARM, "tree": BULB, "sea": SEA, "fire": FIRE, "moon": SEA, "village": BULB}[group])
    ob = bpy.data.objects.new(group, d)
    ob.location = at
    bpy.context.scene.collection.objects.link(ob)
    GROUPS[group].append(ob)
    return ob


def disk(group, at, direction, size, watts, colour=None):
    from mathutils import Vector
    d = bpy.data.lights.new(group, "AREA")
    d.shape, d.size, d.energy = "DISK", size, watts
    d.color = srgb(colour or SEA)
    ob = bpy.data.objects.new(group, d)
    ob.location = at
    ob.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    GROUPS[group].append(ob)
    return ob


def only(*names):
    for group, obs in GROUPS.items():
        for ob in obs:
            ob.hide_render = group not in names


SCONCES = [(s, y) for y in arc.RIBS for s in (-1, 1)]


def sconce_globe(s, y):
    return np.array([s * (arc.W - .27), y, 1.86])


def build():
    for s, y in SCONCES:
        point("lamps", sconce_globe(s, y), 38, .055)
    point("lamps", (0, .2, 3.14), 140, .12)
    point("lamps", (arc.W - .22, -2.86, .985), 7, .03)
    for x in (-.55, .1, .6):
        point("tree", (2.15 + x * .8, 2.35 - .5, 1.0 + (x + .5) * .5), 2.4, .12)
    for z in (.6, 1.3, 2.0, 2.6):
        for a in range(0, 360, 90):
            r = .95 * (2.95 - z) / 2.4
            point("tree", (2.15 + r * math.cos(math.radians(a + z * 60)), 2.35 + r * math.sin(math.radians(a + z * 60)), z), 1.0, .08)
    for a in range(-30, 211, 20):
        r = 1.84
        point("tree", (r * math.cos(math.radians(a)), arc.L - .3, 1.9 + r * math.sin(math.radians(a))), 1.0, .06)
    for s in (-1, 1):
        for y in np.arange(-3.2, 3.3, .8):
            point("tree", (s * (arc.W - .22), y, 2.0), .75, .05)
    disk("sea", (0, arc.L + .12, 1.9), (0, -1, -.12), 2.9, 46)
    for s, y, z in arc.PORTHOLES:
        disk("sea", (s * (arc.W + .1), y, z), (-s, 0, -.1), .46, 1.6)
    point("fire", (2.2, .33, .42), 9, .09)


def outside():
    """Moonlight from the jellyfish, a little sky, and the lamps of the village."""
    import sea
    from mathutils import Vector
    d = bpy.data.lights.new("moon", "SUN")
    d.energy, d.angle, d.color = 1.5, .30, (1, 1, 1)
    ob = bpy.data.objects.new("moon", d)
    ob.rotation_euler = Vector((-.42, -.62, -.66)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    GROUPS["moon"].append(ob)
    d = bpy.data.lights.new("sky", "SUN")
    d.energy, d.angle, d.color = .9, 3.0, (1, 1, 1)
    ob = bpy.data.objects.new("sky", d)
    bpy.context.scene.collection.objects.link(ob)
    GROUPS["moon"].append(ob)
    for at, watts in sea.LAMPS:
        point("village", at, watts, .12)
