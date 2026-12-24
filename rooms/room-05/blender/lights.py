"""The four light groups. Each is baked on its own and mixed live in the app."""
from common import *

GROUPS = ("lamp", "ocean", "moon", "pool")
MOON_EL, MOON_AZ = 20, 10     # the baked beam


def emission(name, strength, color=(1, 1, 1)):
    m = material(name)
    nt = m.node_tree
    nt.nodes.clear()
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs[0].default_value = (*color, 1)
    e.inputs[1].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(e.outputs[0], out.inputs[0])


def world(kind):
    w = bpy.data.worlds.get("w") or bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    nt.links.new(bg.outputs[0], out.inputs[0])
    if kind == "ocean":           # brighter above, darker towards the sea bed
        tc = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        ramp = nt.nodes.new("ShaderNodeMapRange")
        ramp.inputs[1].default_value, ramp.inputs[2].default_value = -0.5, 0.9
        ramp.inputs[3].default_value, ramp.inputs[4].default_value = 0.25, 3.2
        nt.links.new(tc.outputs["Generated"], sep.inputs[0])
        nt.links.new(sep.outputs[2], ramp.inputs[0])
        nt.links.new(ramp.outputs[0], bg.inputs[1])
        bg.inputs[0].default_value = (1, 1, 1, 1)
    else:
        bg.inputs[0].default_value = (1, 1, 1, 1)
        bg.inputs[1].default_value = 0.055 if kind == "moon" else 0


def use(kind):
    """kind: one of GROUPS"""
    for o in list(bpy.data.objects):
        if o.type == "LIGHT":
            bpy.data.objects.remove(o)
    on = kind == "lamp"
    for o in bpy.data.objects:
        if o.get("group") == "globe":
            o.data.materials.clear(); o.data.materials.append(material("globe"))
        if o.name.startswith("strip"):
            o.data.materials.clear(); o.data.materials.append(material("strip"))
    emission("globe", 11.0 if on else 0, (1.0, 0.87, 0.70))
    emission("strip", 5.0 if on else 0, (1.0, 0.72, 0.50))
    emission("glow", 9.0 if on else 0, (1.0, 0.74, 0.48))
    emission("poolglow", 60.0 if kind == "pool" else 0)
    world(kind)
    if kind == "moon":
        l = bpy.data.lights.new("moon", "SUN")
        l.energy, l.angle = 9.0, math.radians(0.8)
        o = bpy.data.objects.new("moon", l)
        bpy.context.scene.collection.objects.link(o)
        el, az = math.radians(MOON_EL), math.radians(MOON_AZ)
        d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
        o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    if kind in ("ocean", "moon"):
        l = bpy.data.lights.new("portal", "AREA")
        l.shape, l.size = "DISK", 3.9
        l.cycles.is_portal = True
        o = bpy.data.objects.new("portal", l)
        bpy.context.scene.collection.objects.link(o)
        o.location = (0, 5.93, 2.35)
        o.rotation_euler = (math.radians(-90), 0, 0)
    s = bpy.context.scene
    s.cycles.max_bounces, s.cycles.diffuse_bounces = 7, 7
    s.cycles.sample_clamp_indirect = 8
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
