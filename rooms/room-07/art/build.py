"""Puts the whole room together."""
import bpy
from kit import *


def build(parts=None):
    import shell

    shell.build_shell()
    import furniture

    if parts:
        for name in parts:
            getattr(furniture, name)()
        return
    furniture.build_furniture()
    import cat

    furniture.carry_cat(cat.cat())


def lights_for_preview():
    def light(kind, loc, energy, colour, size=0.15):
        d = bpy.data.lights.new("l", kind)
        d.energy, d.color = energy, colour
        d.shadow_soft_size = size
        o = bpy.data.objects.new("l", d)
        o.location = loc
        bpy.context.scene.collection.objects.link(o)

    light("POINT", (0, 0, 2.45), 420, (1, 0.80, 0.52), 0.35)
    light("POINT", (2.53, -2.81, -2.4), 60, (1, 0.6, 0.3))
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.01, 0.06, 0.09, 1)
    bg.inputs[1].default_value = 0.8
