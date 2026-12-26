"""Everything outside the glass: the cat and the living room.  giants.py cat | paw | backdrop | preview"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

WORK = os.environ["ART_WORK"]


def fuse(blobs, voxel, smooth=8, name="fur"):
    """Melts overlapping shapes into one skin."""
    bpy.ops.object.select_all(action="DESELECT")
    for b in blobs: b.select_set(True)
    bpy.context.view_layer.objects.active = blobs[0]
    bpy.ops.object.join(); o = blobs[0]; o.name = o.data.name = name
    m = o.modifiers.new("r", "REMESH"); m.mode = "VOXEL"; m.voxel_size = voxel
    s = o.modifiers.new("s", "SMOOTH"); s.factor = 0.6; s.iterations = smooth
    apply(o)
    return o


def paint(o, fn):
    """Vertex colour: rgb = coat, a = fur length."""
    me = o.data
    for a in list(me.uv_layers): me.uv_layers.remove(a)
    at = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    P = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", P); P = P.reshape(-1, 3)
    N = np.empty_like(P).ravel(); me.vertices.foreach_get("normal", N); N = N.reshape(-1, 3)
    at.data.foreach_set("color", fn(P, N).astype(np.float32).ravel())
    me.materials.clear(); me.materials.append(material("greycat"))
    me.color_attributes.active_color = at


sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
SLATE, DARK, WHITE = np.array([.105, .120, .155]), np.array([.030, .036, .052]), np.array([.80, .82, .86])
EYES = [(s * 0.385, -0.800, 0.10) for s in (-1, 1)]


def cat():
    """Units: half a head. The face looks towards -y (at us), z is up."""
    start()
    f = "greycat"
    head = [sphere(f, (0, 0, 0), (1.06, 0.92, 0.88), 48, 32), sphere(f, (0, -0.10, 0.34), (0.80, 0.70, 0.52), 32, 24)]
    for s in (-1, 1):
        head += [sphere(f, (s * 0.52, -0.34, -0.26), (0.52, 0.48, 0.42), 32, 24), sphere(f, (s * 0.20, -0.82, -0.34), (0.255, 0.235, 0.200), 28, 20)]
        head += [sphere(f, (s * 0.40, -0.70, 0.30), (0.30, 0.20, 0.15), 24, 16, rot=(0, s * -0.25, 0))]
        # ears: leaf-shaped cups
        n, k = 14, 10; vs, fs = [], []
        for j in range(k + 1):
            v = j / k
            for i in range(n + 1):
                u = i / n * 2 - 1; w = 0.40 * (1 - v ** 1.5) ** 0.9 + 0.012
                vs.append((u * w + s * 0.10 * v, 0.24 * (1 - v * 0.7) * (1 - u * u) - 0.10 + v * 0.02, v * 0.86))
        for j in range(k):
            for i in range(n): a = j * (n + 1) + i; fs.append((a, a + 1, a + n + 2, a + n + 1))
        e = mesh(f, vs, fs, (s * 0.60, -0.02, 0.50), (0.05, s * 0.36, s * -0.22), angle=180)
        q = e.modifiers.new("t", "SOLIDIFY"); q.thickness = 0.085; q.offset = 0; apply(e); head.append(e)
    head += [sphere(f, (0, -0.70, 0.02), (0.20, 0.32, 0.30), 24, 16), sphere(f, (0, -0.72, -0.55), (0.24, 0.22, 0.16), 24, 16)]
    h = fuse(head, 0.036, 8, "cat_head")

    def coat(P, N):
        x, y, z = P.T; ax = np.abs(x)
        c = np.tile(SLATE, (len(P), 1)); L = np.ones(len(P))
        t = np.zeros(len(P))
        for cx, w in ((0.0, .055), (0.17, .05), (0.34, .05)):  # the tabby M
            t = np.maximum(t, (1 - sm(w * .5, w * 1.5, np.abs(ax - cx - (z - 0.45) * 0.18))) * sm(0.30, 0.42, z) * (1 - sm(0.95, 1.15, z)) * sm(.35, .1, y) * (y < .35))
        for k in range(3): t = np.maximum(t, (1 - sm(.03, .07, np.abs(z + 0.02 + k * 0.17 - (ax - .6) * 0.35))) * sm(0.62, 0.80, ax) * (z < .45))
        t = np.maximum(t, (1 - sm(.02, .06, np.abs(z - 0.13 - (ax - .5) * .25))) * sm(.52, .62, ax) * (y < 0))
        c = c * (1 - t[:, None] * .8) + DARK * t[:, None] * .8
        w = sm(0.44, 0.24, np.hypot(ax * 0.9, (z + 0.36) * 1.1)) * sm(-0.45, -0.62, y)     # muzzle
        w = np.maximum(w, sm(-0.40, -0.62, z) * sm(.2, -.1, y))                              # chin and throat
        w = np.maximum(w, sm(0.12 + 0.02, 0.05, ax - np.clip(z, 0, 1) * -0.02) * sm(-.3, .1, z) * sm(0.62, 0.35, z) * (y < 0) * .85)  # blaze
        snowy = sm(0.62, 0.98, z) * (0.55 + 0.45 * np.clip(N[:, 2] + .3, 0, 1))              # the "snow" on both peaks
        w = np.maximum(w, snowy * .85)
        c = c * (1 - w[:, None]) + WHITE * w[:, None]
        # inside of the ears
        inner = sm(0.62, 0.80, z) * sm(-0.35, -0.75, N[:, 1]) * sm(.30, .42, ax) * sm(1.24, 1.05, z)
        c = c * (1 - inner[:, None] * .75) + np.array([.30, .15, .15]) * inner[:, None] * .75
        L *= 1 - inner * .35
        L *= 1 - .72 * sm(.50, .25, np.hypot(ax, z + .30)) * (y < -.6)                        # short on the muzzle
        for ex, ey, ez in EYES[1:]: L *= sm(0.20, 0.40, np.sqrt((ax - ex) ** 2 + (z - ez) ** 2 + (y - ey) ** 2)) * .9 + .1
        L *= 1 + .7 * sm(.75, 1.05, ax) * (z < .3)                                            # cheek ruff
        return np.concatenate([c, L[:, None]], 1)
    paint(h, coat)

    # the hill behind: back, haunches and tail, all one shape
    b = [sphere(f, (0.35, 2.05, -0.15), (1.75, 2.05, 1.28), 40, 28), sphere(f, (1.25, 2.6, -0.35), (1.15, 1.35, 1.15), 32, 24), sphere(f, (-0.55, 1.05, -0.45), (1.00, 1.0, 0.95), 32, 24), sphere(f, (0, 0.55, -0.55), (0.85, 0.8, 0.75), 32, 24)]
    b.append(tube(f, [(2.6, 2.4, -1.05), (2.75, 1.4, -1.10), (2.45, 0.5, -1.12), (1.75, -0.25, -1.14), (0.95, -0.62, -1.14)], [.34, .34, .32, .29, .16], 16))
    for s in (-1, 1): b += [sphere(f, (s * .52, -0.30, -1.06), (.36, .66, .24), 24, 16)]
    B = fuse(b, 0.09, 8, "cat_body")

    def coat2(P, N):
        x, y, z = P.T; q = np.sin(y * 5.2 + np.sin(x * 2.2) * .8 + z) * .5 + .5
        c = SLATE * (1 - .62 * sm(.62, .85, q)[:, None]); w = sm(.75, 1.10, z) * .7
        paws = sm(-.25, -.60, y) * (np.abs(x) < .95); w = np.maximum(w, paws); w = np.maximum(w, sm(1.2, .9, x) * (y < -.3) * (z < -.9))
        c = c * (1 - w[:, None]) + WHITE * w[:, None]
        return np.concatenate([c, np.full((len(P), 1), 1.25)], 1)
    paint(B, coat2)
    export("cat", [h, B])
    print("head", len(h.data.vertices), "body", len(B.data.vertices))


def paw():
    """The paw that taps the glass: pads towards -y, the arm runs away along +y and down."""
    start()
    f = "greycat"
    p = [sphere(f, (0, 0.02, -0.02), (0.50, 0.30, 0.46), 32, 24)]
    toes = [(-.36, .26, -.22), (-.135, .42, -.07), (.135, .42, .07), (.36, .26, .22)]
    p += [sphere(f, (x, -.02, z), (.185, .235, .225), 24, 18, rot=(0, r * -1, 0)) for x, z, r in toes]
    p.append(tube(f, [(0, .05, -.1), (0, .35, -.5), (0, .85, -1.05), (0, 1.5, -1.7), (0, 2.3, -2.4)], [.40, .40, .43, .50, .60], 24))
    o = fuse(p, 0.034, 6, "paw_fur")

    def coat(P, N):
        x, y, z = P.T; w = sm(-.75, -.45, z); q = np.sin(z * 9) * .5 + .5
        c = SLATE * (1 - .6 * sm(.6, .85, q)[:, None]); c = c * (1 - w[:, None]) + WHITE * w[:, None]
        L = np.ones(len(P)); L *= 1 - .75 * sm(-.05, -.18, y)
        return np.concatenate([c, L[:, None]], 1)
    paint(o, coat)
    pads = [sphere("rust", (x * .96, -.205, z), (.112, .080, .130), 20, 14, rot=(0, -r, 0)) for x, z, r in [(a, b, c) for a, b, c in toes]]
    pads += [sphere("rust", (0, -.235, -.10), (.20, .085, .15), 24, 16), sphere("rust", (-.15, -.215, -.17), (.13, .08, .12), 20, 14), sphere("rust", (.15, -.215, -.17), (.13, .08, .12), 20, 14)]
    q = fuse(pads, 0.025, 5, "paw_pads"); q.data.materials.clear(); q.data.materials.append(material("rust"))
    export("paw", [o, q])


def backdrop():
    """A living room at night, far too large, seen from inside the globe and out of focus."""
    start()
    def emit(name, col, s):
        m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Emission Color"].default_value = (*col, 1); b.inputs["Emission Strength"].default_value = s; return m
    def glow(o, m): o.data.materials.clear(); o.data.materials.append(m); return o
    # metres of the giants' world; the globe is 24 cm wide and stands on a chest of drawers
    box("walnut", (0, .1, -0.09), (2.6, 1.1, 0.06), bevel=.01); box("oak", (0, 1.5, -1.0), (8, 7, 0.1), bevel=0)
    box("bluepaint", (0, 4.6, .6), (8, .1, 3.4), bevel=0); box("bluepaint", (0, 4.5, -.55), (8, .1, .9), bevel=0)
    for s in (-1, 1): box("bluepaint", (s * 3.6, 1.5, .6), (.1, 7, 3.4), bevel=0)
    box("bluepaint", (0, -1.2, .6), (8, .1, 3.4), bevel=0); box("bluepaint", (0, 1.5, 2.2), (8, 7, .1), bevel=0)
    # window with snow light, bookcases, sofa, stove, a decorated tree
    glow(box("snow", (-1.75, 4.52, .75), (1.3, .06, 1.7), bevel=0), emit("night", (.10, .19, .42), 1.1))
    for x in (-2.4, -1.75, -1.1): box("trim", (x, 4.46, .75), (.07, .08, 1.8), bevel=0)
    for z in (-.1, .75, 1.6): box("trim", (-1.75, 4.46, z), (1.4, .08, .07), bevel=0)
    for s in (-1, 1): box("redpaint", (-1.75 + s * .85, 4.38, .7), (.32, .16, 2.2), bevel=.05)
    for sh in range(6):
        box("walnut", (.35, 4.3, -.7 + sh * .4), (1.7, .4, .03), bevel=0); x = -.45
        while x < 1.1: t = RNG.uniform(.03, .07); box(["redpaint", "bluepaint", "ochre", "greenpaint", "leather"][RNG.integers(5)], (x, 4.28, -.7 + sh * .4 + .15), (t, .25, RNG.uniform(.2, .32)), bevel=0, grain=None); x += t
    box("redpaint", (-.7, 3.1, -.65), (1.9, .8, .45), bevel=.1); box("redpaint", (-.7, 3.45, -.3), (1.9, .25, .7), bevel=.1)
    box("stone", (3.35, 2.4, .5), (.6, 1.6, 3.2), bevel=.02, grain=None); glow(box("snow", (3.04, 2.4, -.45), (.04, .8, .6), bevel=.0), emit("fire", (1, .30, .06), 9))
    tc = Vector((1.95, 3.6, -.9))
    for i in range(5): cyl("fir", tc + Vector((0, 0, .5 + i * .42)), .85 - i * .15, .7, .06, seg=24)
    cols = [(1, .5, .15), (1, .12, .06), (.15, .5, 1), (.2, .9, .3), (1, .5, .15), (1, .3, .6)]
    ms = [emit(f"e{i}", c, 46) for i, c in enumerate(cols)]
    for i in range(64):
        t = i / 64; a = i * 2.4; r = .86 * (1 - t) + .05; glow(sphere("bulb", tc + Vector((r * math.cos(a), r * math.sin(a), .3 + t * 2.25)), .017, 8, 6), ms[i % 6])
    for i in range(46):  # a string of lights across the wall
        x = -3.4 + i * .15; glow(sphere("bulb", (x, 4.35, 1.88 - .10 * abs(math.sin(i * .35))), .016, 8, 6), ms[i % 6])
    for x, y, z in ((-2.9, 2.6, -.2), (-2.6, 2.2, -.1), (-3.1, 1.9, -.2)): glow(sphere("bulb", (x, y, z), (.02, .02, .04), 8, 8), ms[0])
    light("POINT", (2.7, 2.4, -.3), (1, .42, .14), 14, .2, "X"); light("POINT", (1.5, 3.0, .6), (.5, .6, 1), 10, .3, "X"); light("AREA", (-1.75, 4.3, .8), (.35, .55, 1), 60, 1.2, "X", rot=(-math.pi / 2, 0, 0)); light("POINT", (-2.8, 2.2, 0), (1, .6, .3), 4, .1, "X")
    sc = bpy.context.scene; set_lights({"X"}, (.03, .05, .12))
    c = bpy.data.cameras.new("c"); c.type = "PANO"; c.panorama_type = "EQUIRECTANGULAR"
    c.dof.use_dof = True; c.dof.focus_distance = .30; c.dof.aperture_fstop = 1.1
    o = bpy.data.objects.new("cam", c); sc.collection.objects.link(o); sc.camera = o; o.location = (0, 0, .06); o.rotation_euler = (math.pi / 2, 0, 0)
    cycles(260); sc.cycles.use_denoising = True; sc.cycles.sample_clamp_indirect = 3; sc.cycles.sample_clamp_direct = 30
    sc.render.resolution_x, sc.render.resolution_y = 3072, 1536; sc.render.image_settings.file_format = "PNG"; sc.view_settings.view_transform = "Standard"
    sc.render.filepath = f"{WORK}/backdrop.png"; bpy.ops.render.render(write_still=True)
    from PIL import Image
    Image.open(f"{WORK}/backdrop.png").convert("RGB").save(f"{OUT}/backdrop.webp", quality=92, method=6)


def show():
    start(); bpy.ops.import_scene.gltf(filepath=f"{OUT}/cat.glb"); bpy.ops.import_scene.gltf(filepath=f"{OUT}/paw.glb")
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH": continue
        if o.name.startswith("paw"): o.location = (1.8, 0, .4)
        if "Color" in o.data.color_attributes:
            m = bpy.data.materials.new("v"); m.use_nodes = True; a = m.node_tree.nodes.new("ShaderNodeVertexColor"); a.layer_name = "Color"
            m.node_tree.links.new(a.outputs[0], m.node_tree.nodes["Principled BSDF"].inputs[0]); o.data.materials.clear(); o.data.materials.append(m)
    for e in EYES: sphere("mustard", e, .20)
    light("SUN", (0, 0, 0), (1, 1, 1), 3, .1, "X", rot=(.9, 0, -.5)); set_lights({"X"}, (.2, .2, .22))
    preview(f"{WORK}/cat.png", (.3, -5.2, .5), (.4, 0, 0), 48, samples=16)


{"cat": cat, "paw": paw, "backdrop": backdrop, "preview": show}[sys.argv[1]]()
