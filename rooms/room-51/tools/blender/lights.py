"""The light in the room, in three groups that the runtime can mix: lamps, fire and window."""
import bpy, math
from mathutils import Vector
import kit

# Room size: inside faces of the walls.
X0, X1, Y0, Y1, H = -4.0, 4.0, -4.2, 3.2, 3.6
CHANDELIER = (0.0, -0.4, 2.45)
FLAME = (3.42, -0.1, 0.72)
WINDOW = (0.0, 3.2, 1.8)

# Coloured bulbs of the two fairy-light strings: (x, y, z) and colour. props/lights_props.py puts bulbs here.
COLOURS = ["#ff3b2f", "#ffb12e", "#3ddc5a", "#3f8cff", "#ff5fa8"]


def string_points():
    """Bulb positions along two swags under the ceiling."""
    out = []
    anchors = [
        [(-3.85, -3.9), (-3.8, -0.4), (-3.85, 3.0), (0.0, 3.05), (3.85, 3.0), (3.8, -0.4), (3.85, -3.9)],
    ]
    i = 0
    for line in anchors:
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            n = max(2, round(math.dist((ax, ay), (bx, by)) / 0.62))
            for k in range(n):
                t = (k + 0.5) / n
                sag = 0.34 * 4 * t * (1 - t)
                out.append(((ax + (bx - ax) * t, ay + (by - ay) * t, 3.38 - sag), COLOURS[i % len(COLOURS)]))
                i += 1
    return out


def _light(name, kind, loc, color, watts, group, **kw):
    d = bpy.data.lights.new(name, kind)
    d.color, d.energy = color, watts
    for k, v in kw.items():
        setattr(d, k, v)
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o["group"] = group
    bpy.context.scene.collection.objects.link(o)
    return o


def add(lamps=True, fire=True, window=True):
    made = []
    if lamps:
        for i in range(6):
            a = i * math.pi / 3
            made.append(_light(f"chandelier{i}", "POINT", (CHANDELIER[0] + 0.42 * math.cos(a), CHANDELIER[1] + 0.42 * math.sin(a), CHANDELIER[2] + 0.12), (1.0, 0.76, 0.50), 24, "lamps", shadow_soft_size=0.05))
        for i, (p, c) in enumerate(string_points()):
            made.append(_light(f"bulb{i}", "POINT", (p[0] * 0.985, p[1] * 0.985, p[2] - 0.12), kit.rgb(c)[:3], 2.4, "lamps", shadow_soft_size=0.07))
        made.append(_light("desk_lamp", "POINT", (-3.51, -2.257, 1.68), (1.0, 0.66, 0.34), 7, "lamps", shadow_soft_size=0.04))
        made.append(_light("chair_lamp", "POINT", (3.41, -3.37, 1.70), (1.0, 0.70, 0.40), 9, "lamps", shadow_soft_size=0.05))
    if fire:
        made.append(_light("flame", "POINT", FLAME, (1.0, 0.44, 0.14), 260, "fire", shadow_soft_size=0.09))
    if window:
        w = _light("lobby", "AREA", (WINDOW[0], WINDOW[1] + 0.75, WINDOW[2]), (1.0, 0.86, 0.72), 26, "window", shape="RECTANGLE", size=2.6, size_y=2.2)
        w.rotation_euler = (math.radians(-90), 0, 0)
        made.append(w)
        # Moonlight from the tall lobby window falls through the mouse hole onto the floor beside the rug.
        into = Vector((-0.75, -2.8, -1.8))
        m = _light("moon", "AREA", Vector(WINDOW) - into * 2, (0.26, 0.50, 1.0), 1300, "window", size=0.5)
        m.rotation_euler = into.to_track_quat("-Z", "Y").to_euler()
        made.append(m)
    return made


def outside():
    """Light for the lobby side of the wall: the tree and the ceiling lamps of the lobby, its fire, the moon, and the small lantern by the step."""
    kw = dict(group="outside")
    tree = _light("out_tree", "AREA", (-13, 12, 9), (1.0, 0.70, 0.40), 520, size=6, **kw)
    fire = _light("out_fire", "AREA", (9, 17, 2.6), (1.0, 0.42, 0.14), 420, size=4, **kw)
    moon = _light("out_moon", "AREA", (17, 13, 15), (0.34, 0.54, 1.0), 620, size=4, **kw)
    for o, at in ((tree, (0, 3.7, 1.5)), (fire, (0, 3.7, 1)), (moon, (2, 4, 4))):
        o.rotation_euler = (Vector(at) - o.location).to_track_quat("-Z", "Y").to_euler()
    lantern = _light("out_lantern", "POINT", (2.12, 3.98, 2.22), (1.0, 0.58, 0.24), 16, shadow_soft_size=0.03, **kw)
    # The lamps of our own room, falling out through the mouse hole onto the parquet.
    spill = _light("out_spill", "AREA", (0, 2.2, 2.6), (1.0, 0.70, 0.36), 420, size=1.6, **kw)
    spill.rotation_euler = (Vector((0, 7.4, 0)) - spill.location).to_track_quat("-Z", "Y").to_euler()
    return [tree, fire, moon, lantern, spill]


def stand_in_room():
    """Plain walls, so a prop rendered by itself still sits in believable light."""
    g = kit.lib("plaster", "#6d8a72")
    kit.box("_floor", (8, 7.4, 0.1), kit.lib("birch"), loc=(0, -0.5, -0.05), bevel=0, uv=2)
    kit.box("_ceiling", (8, 7.4, 0.1), kit.lib("pine"), loc=(0, -0.5, H + 0.05), bevel=0, uv=2)
    kit.box("_west", (0.1, 7.4, H), g, loc=(X0 - 0.05, -0.5, H / 2), bevel=0, uv=2)
    kit.box("_east", (0.1, 7.4, H), g, loc=(X1 + 0.05, -0.5, H / 2), bevel=0, uv=2)
    kit.box("_south", (8, 0.1, H), g, loc=(0, Y0 - 0.05, H / 2), bevel=0, uv=2)
    for x in (-2.7, 2.7):
        kit.box("_north", (2.6, 0.1, H), g, loc=(x, Y1 + 0.05, H / 2), bevel=0, uv=2)
    kit.box("_north", (2.8, 0.1, 0.7), g, loc=(0, Y1 + 0.05, 0.35), bevel=0, uv=2)
    kit.box("_north", (2.8, 0.1, 0.75), g, loc=(0, Y1 + 0.05, H - 0.375), bevel=0, uv=2)


def cycles(samples):
    sc = bpy.context.scene
    p = bpy.context.preferences.addons.get("cycles") or bpy.ops.preferences.addon_enable(module="cycles") and bpy.context.preferences.addons["cycles"]
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8
    sc.cycles.sample_clamp_indirect = 8
    if not sc.world:
        sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.02, 0.025, 0.04, 1)
        bg.inputs[1].default_value = 0.0
