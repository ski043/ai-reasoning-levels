"""Blender materials for previews and for baking light, built from materials.json."""
import json
from pathlib import Path

import bpy

HERE = Path(__file__).parent
TABLE = json.loads((HERE / "materials.json").read_text())


def image(path, data=False):
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return img


def make(name, tex, mural, glow=None, relief=True):
    """One node material per entry. `glow` maps a kind of lamp to its emission strength."""
    facts = TABLE[name]
    kind = facts.get("kind")
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    tint = nodes.new("ShaderNodeAttribute")
    tint.attribute_name = "tint"
    if kind == "glass":
        shader = nodes.new("ShaderNodeBsdfTransparent")
        links.new(shader.outputs[0], out.inputs[0])
        return mat
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    links.new(bsdf.outputs[0], out.inputs[0])
    uv = nodes.new("ShaderNodeUVMap")
    uv.uv_map = "UVMap"
    scale = nodes.new("ShaderNodeMapping")
    size = 1.0 if kind == "mural" else facts["size"]
    scale.inputs["Scale"].default_value = (1 / size, 1 / size, 1)
    links.new(uv.outputs[0], scale.inputs[0])
    color = nodes.new("ShaderNodeTexImage")
    color.image = image(mural if kind == "mural" else Path(tex) / f"{facts['surface']}.color.png")
    if kind == "mural":
        color.extension = "EXTEND"
    links.new(scale.outputs[0], color.inputs[0])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    links.new(color.outputs[0], mix.inputs[6])
    links.new(tint.outputs[0], mix.inputs[7])
    paint = mix.outputs[2]
    if kind == "stars":
        flat = nodes.new("ShaderNodeRGB")
        flat.outputs[0].default_value = (0.018, 0.030, 0.085, 1)
        paint = flat.outputs[0]
    links.new(paint, bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = facts.get("metal", 0)
    if relief and kind != "mural":
        img = nodes.new("ShaderNodeTexImage")
        img.image = image(Path(tex) / f"{facts['surface']}.relief.png", data=True)
        links.new(scale.outputs[0], img.inputs[0])
        split = nodes.new("ShaderNodeSeparateColor")
        links.new(img.outputs[0], split.inputs[0])
        rough = nodes.new("ShaderNodeMath")
        rough.operation, rough.use_clamp = "MULTIPLY", True
        rough.inputs[1].default_value = facts["rough"]
        links.new(split.outputs[2], rough.inputs[0])
        links.new(rough.outputs[0], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = 0.6
    if facts.get("sheen"):
        bsdf.inputs["Sheen Weight"].default_value = facts["sheen"] * 0.6
    strength = (glow or {}).get(kind, 0)
    if strength:
        links.new(tint.outputs[0], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat
