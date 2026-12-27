"""Cycles look of every surface. The web page has its own version of these in lib/room/materials.ts."""
import os

import bpy

TEX = os.path.join(os.path.dirname(__file__), "../../public/assets/tex")

# name: (colour or texture, metres per tile, roughness, metallic, tint)
SURFACES = {
    "parquet": ("parquet", 1.08, 0.3, 0, (0.88, 0.8, 0.72)),
    "walnut": ("walnut", 1.0, 0.35, 0, (1, 1, 1)),
    "walnut_wall": ("walnut", 1.0, 0.38, 0, (0.95, 0.95, 0.95)),
    "wallpaper": ("wallpaper", 0.64, 0.75, 0, (1, 1, 1)),
    "rug": ("rug", 1.0, 0.95, 0, (1, 1, 1)),
}
PLAIN = {  # sRGB hex, roughness, metallic
    "cornice": ("#e6dcc3", 0.7, 0), "ceiling": ("#e9e0ca", 0.8, 0), "ivory": ("#e4dac2", 0.4, 0), "stone": ("#a89c88", 0.8, 0),
    "stucco": ("#d8c8a4", 0.85, 0), "shutter": ("#1f4a3c", 0.5, 0), "snow": ("#eef2f7", 0.8, 0), "brass": ("#c79a4b", 0.25, 1),
    "brass_dark": ("#8a6a34", 0.35, 1), "brass_paint": ("#b08a48", 0.4, 0.9), "brass_horn": ("#d0a350", 0.18, 1), "gold_leaf": ("#c79a4b", 0.35, 1),
    "gold_frame": ("#b58b45", 0.35, 0.9), "gold_paper": ("#c8a052", 0.4, 0.7), "gold_cord": ("#b48b46", 0.6, 0), "silver": ("#c9c9c6", 0.2, 1), "iron": ("#17181a", 0.45, 0.6),
    "velvet_red": ("#6a1826", 0.9, 0), "velvet_green": ("#1c4a3a", 0.9, 0), "linen": ("#e9e2d2", 0.9, 0), "duvet": ("#efe8d8", 0.85, 0), "wool": ("#2a5a47", 0.95, 0),
    "wool_cream": ("#e3d7bd", 0.95, 0), "leather_red": ("#5c1c20", 0.5, 0), "leather_green": ("#1d3f33", 0.5, 0), "leather_brown": ("#6b4022", 0.5, 0),
    "paper": ("#e6dcc4", 0.9, 0), "card": ("#b9a57c", 0.9, 0), "paper_red": ("#8c2230", 0.8, 0), "paper_cream": ("#e8dcc0", 0.8, 0), "paper_green": ("#23564a", 0.8, 0),
    "bakelite": ("#121110", 0.25, 0), "record": ("#0c0c0c", 0.3, 0), "wax": ("#eadfc6", 0.5, 0), "tile": ("#1f5a46", 0.12, 0), "grout": ("#4a4438", 0.9, 0), "bark": ("#5b402a", 0.95, 0),
    "brick": ("#7c4030", 0.9, 0), "fir": ("#1d3a2a", 0.9, 0), "fir_needles": ("#23483a", 0.9, 0), "terracotta": ("#8a4a30", 0.85, 0), "signal_red": ("#c4141b", 0.2, 0),
    "bottle": ("#0e2013", 0.08, 0), "glass_green": ("#1e6b47", 0.15, 0), "ice": ("#dfe8ee", 0.15, 0), "lens": ("#1a2433", 0.05, 0), "shade": ("#ecdcb8", 0.8, 0),
}
CANVAS = {"canvas_ledger": "#e9dfc6", "canvas_poster": "#22345a", "canvas_founder": "#d9c9a6", "canvas_rules": "#e6dabd", "canvas_print1": "#cdbf9f", "canvas_print2": "#cdbf9f", "canvas_plan": "#e4dac0",
          "canvas_hanger": "#7a1f2b", "canvas_board_sign": "#2a1a10", "canvas_button": "#c79a4b", "canvas_switch": "#c79a4b", "canvas_clock": "#ece3cd", "canvas_bottle": "#e6dcc0", "canvas_sticker0": "#d8c79a", "canvas_sticker1": "#b9862f",
          "canvas_card": "#efe6d0", "canvas_label": "#7a1f2b"}
WARM = (1.0, 0.70, 0.40)
FIRE = (1.0, 0.46, 0.16)
EMIT = {  # light group, colour, strength
    "globe_light": ("lamps", WARM, 85.0), "bulb": ("lamps", WARM, 220.0), "shade": ("lamps", (1.0, 0.72, 0.42), 9.0),
    "flame": ("fire", FIRE, 60.0), "ember": ("fire", (1.0, 0.36, 0.08), 9.0), "fairy": ("fire", (1.0, 0.66, 0.32), 9.0), "night_panes": ("fire", (1.0, 0.66, 0.34), 0.9),
}


def linear(hexa):
    c = [int(hexa[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def build(preview=True):
    """Give nodes to all materials that exist in the scene. Returns the emission nodes by light group."""
    groups = {"lamps": [], "fire": []}
    for m in list(bpy.data.materials):
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs[0], out.inputs[0])
        name = m.name
        if name in SURFACES:
            tex, metres, rough, metal, tint = SURFACES[name]
            uv = nt.nodes.new("ShaderNodeUVMap")
            uv.uv_map = "UVMap"
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (1 / metres, 1 / metres, 1)
            im = nt.nodes.new("ShaderNodeTexImage")
            im.image = bpy.data.images.load(os.path.join(TEX, tex + ".webp"), check_existing=True)
            mul = nt.nodes.new("ShaderNodeMix")
            mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
            mul.inputs[0].default_value = 1
            mul.inputs[7].default_value = (*tint, 1)
            nt.links.new(uv.outputs[0], mp.inputs[0])
            nt.links.new(mp.outputs[0], im.inputs[0])
            nt.links.new(im.outputs[0], mul.inputs[6])
            nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
            bsdf.inputs["Roughness"].default_value, bsdf.inputs["Metallic"].default_value = rough, metal
        elif name in PLAIN or name in CANVAS:
            hexa, rough, metal = PLAIN.get(name) or (CANVAS[name], 0.8, 0)
            # Only diffuse light is baked. A pure metal has none and would come out black, however bright the place is.
            metal = min(metal, 0.9)
            bsdf.inputs["Base Color"].default_value = (*linear(hexa), 1)
            bsdf.inputs["Roughness"].default_value, bsdf.inputs["Metallic"].default_value = rough, metal
        elif name in ("glass", "clear_glass", "champagne"):
            nt.nodes.remove(bsdf)
            t = nt.nodes.new("ShaderNodeBsdfTransparent")
            nt.links.new(t.outputs[0], out.inputs[0])
        elif name not in EMIT:
            print("!! no look for material", name)
        if name in EMIT:
            g, col, strength = EMIT[name]
            if name in PLAIN:
                bsdf.inputs["Emission Color"].default_value = (*col, 1)
                bsdf.inputs["Emission Strength"].default_value = strength
                groups[g].append((bsdf.inputs["Emission Strength"], strength))
            else:
                nt.nodes.remove(bsdf)
                e = nt.nodes.new("ShaderNodeEmission")
                e.inputs[0].default_value = (*col, 1)
                e.inputs[1].default_value = strength
                nt.links.new(e.outputs[0], out.inputs[0])
                groups[g].append((e.inputs[1], strength))
    return groups


def world(night):
    """Light that falls in from outside: cold night from the front, warm fire from the right, snow glow from below."""
    w = bpy.data.worlds.new("outside")
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out, bg = nt.nodes.new("ShaderNodeOutputWorld"), nt.nodes.new("ShaderNodeBackground")
    nt.links.new(bg.outputs[0], out.inputs[0])
    geo, sep = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Generated"], sep.inputs[0])

    def math_node(op, a, b=None, c=None):
        n = nt.nodes.new("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                nt.links.new(v, n.inputs[i])
        return n.outputs[0]

    x, y, z = sep.outputs
    front = math_node("MAXIMUM", math_node("MULTIPLY", z, -1), 0)
    front = math_node("POWER", front, 2.0)
    right = math_node("POWER", math_node("MAXIMUM", x, 0), 3.0)
    below = math_node("MAXIMUM", math_node("MULTIPLY", y, -1), 0)
    comb = nt.nodes.new("ShaderNodeCombineColor")
    cold, warm, snow = (0.16, 0.30, 0.62), (0.75, 0.36, 0.12), (0.22, 0.28, 0.40)
    for i in range(3):
        s = math_node("ADD", math_node("MULTIPLY", front, cold[i]), math_node("MULTIPLY", right, warm[i]))
        s = math_node("ADD", s, math_node("MULTIPLY", below, snow[i]))
        nt.links.new(math_node("ADD", s, 0.03 * cold[i]), comb.inputs[i])
    nt.links.new(comb.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = night
    # the giant window acts like a large soft moon and draws the muntins on the floor
    sun = bpy.data.lights.new("moon", "SUN")
    sun.energy, sun.color, sun.angle = 1.6 * night, (0.42, 0.62, 1.0), 0.05
    o = bpy.data.objects.new("moon", sun)
    bpy.context.scene.collection.objects.link(o)
    from mathutils import Vector

    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0.33, 0.62, -1.0)).to_track_quat("Z", "Y")
    return bg.inputs[1], sun
