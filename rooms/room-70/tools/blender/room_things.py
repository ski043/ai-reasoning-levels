"""Small things: the Night Board, the red button, clock, switch, telescope, champagne, luggage, pictures."""
import math
import random

import numpy as np

from kit import *
from room_furniture import B, smooth_path
from room_shell import CENTRE, face_towards, lantern

# The Night Board on the right wall above the desk: 7 x 5 nights.
BOARD = dict(x=3.6, y=1.72, z=-0.65, w=1.4, h=0.9, cols=7, rows=5)


def picture_frame(name, w, h, canvas, mat="gold_frame", width=0.05, depth=0.03, mount=True):
    """Hangs in the XY plane, front +Z, centred at the origin."""
    prof = rounded([(0.0, 0.0), (0.0, depth * 0.55), (-width * 0.25, depth * 0.62), (-width * 0.45, depth), (-width * 0.8, depth * 0.9), (-width, depth * 0.45), (-width, 0)], 0.006, 4)
    f = sweep(name + "_frame", rect_path(w, h), prof, mat, ux=(1, 0, 0), uy=(0, 1, 0), un=(0, 0, 1), closed=True, **B)
    bm = bmesh.new()
    bm.from_mesh(f.data)
    for face in bm.faces:  # all faces look away from the wall or sideways out of the frame
        if face.normal.z < -0.01:
            face.normal_flip()
    bm.to_mesh(f.data)
    bm.free()
    return [f, quad(name + "_pic", (-w / 2, -h / 2, depth * 0.35), (w, 0, 0), (0, h, 0), canvas, **B)]


def build_pictures():
    p = picture_frame("poster", 0.7, 1.0, "canvas_poster", "walnut", 0.045, 0.03)
    group(p, ry=math.pi / 2)
    group(p, x=-3.595, y=2.12, z=0.1)
    p = picture_frame("founder", 0.42, 0.52, "canvas_founder", "gold_frame", 0.075, 0.045)
    group(p, ry=math.pi)
    group(p, x=-0.68, y=1.98, z=3.395)
    p = picture_frame("rules", 0.36, 0.5, "canvas_rules", "walnut", 0.03, 0.022)
    group(p, ry=math.pi)
    group(p, x=2.3, y=1.62, z=3.395)
    for k, (x, y, w, h, c) in enumerate(((0.62, 2.12, 0.3, 0.38, "canvas_print1"), (1.12, 2.0, 0.3, 0.38, "canvas_print2"))):
        p = picture_frame(f"print{k}", w, h, c, "gold_frame", 0.035, 0.022)
        group(p, ry=math.pi)
        group(p, x=x, y=y, z=3.395)


def build_night_board():
    b = BOARD
    a = []
    W, H, cw, ch = b["w"], b["h"], b["w"] / b["cols"], b["h"] / b["rows"]
    a.append(box("nb_back", (W + 0.1, H + 0.12, 0.03), (0, 0, 0.015), "walnut", 0.006, **B))
    # facade with real openings: strips and mullions
    t, wx, wy = 0.022, 0.104, 0.112
    z = 0.03 + t / 2
    for r in range(b["rows"] + 1):
        y0 = -H / 2 + r * ch - (ch - wy) / 2 if r else -H / 2 - 0.02
        y1 = -H / 2 + r * ch + (ch - wy) / 2 if r < b["rows"] else H / 2 + 0.02
        a.append(box(f"nb_row{r}", (W + 0.04, y1 - y0, t), (0, (y0 + y1) / 2, z), "stucco", 0.002, **B))
    for r in range(b["rows"]):
        for c in range(b["cols"] + 1):
            x0 = -W / 2 + c * cw - (cw - wx) / 2 if c else -W / 2 - 0.02
            x1 = -W / 2 + c * cw + (cw - wx) / 2 if c < b["cols"] else W / 2 + 0.02
            yc = -H / 2 + (r + 0.5) * ch
            a.append(box(f"nb_mull{r}{c}", (x1 - x0, wy + 0.002, t), ((x0 + x1) / 2, yc, z), "stucco", 0.001, **B))
    for r in range(b["rows"]):
        for c in range(b["cols"]):
            x, y = -W / 2 + (c + 0.5) * cw, -H / 2 + (r + 0.5) * ch
            f = 0.03 + t
            a.append(quad(f"nb_pane{r}{c}", (x - wx / 2, y - wy / 2, 0.034), (wx, 0, 0), (0, wy, 0), "night_panes", (c / b["cols"], r / b["rows"], (c + 1) / b["cols"], (r + 1) / b["rows"]), light="board"))
            for s in (-1, 1):
                a.append(box(f"nb_shutter{r}{c}{s}", (0.027, wy + 0.006, 0.007), (x + s * (wx / 2 + 0.0155), y, f + 0.0035), "shutter", 0.0015, **B))
                a.append(box(f"nb_jamb{r}{c}{s}", (0.005, wy, 0.006), (x + s * (wx / 2 - 0.0025), y, f), "ivory", 0.001, **B))
            a.append(box(f"nb_head{r}{c}", (wx, 0.005, 0.006), (x, y + wy / 2 - 0.0025, f), "ivory", 0.001, **B))
            a.append(box(f"nb_bar{r}{c}", (0.004, wy, 0.005), (x, y, 0.04), "ivory", 0.0005, **B))
            a.append(box(f"nb_sill{r}{c}", (wx + 0.016, 0.007, 0.018), (x, y - wy / 2 - 0.002, f + 0.006), "stone", 0.002, **B))

            def snow(u, v, x=x, y=y, r=r, c=c):
                k = math.sin(math.pi * u) ** 0.35 * math.sin(math.pi * (0.1 + 0.9 * v)) ** 0.5
                return (x + (u - 0.5) * (wx + 0.012), y - wy / 2 + 0.0015 + k * (0.005 + 0.002 * noise3(u * 4, r, c)), f - 0.002 + 0.017 * v)

            s = surface(f"nb_snow{r}{c}", snow, 10, 5, "snow", **B)
            face_towards(s, (x, y + 9, f))
            a.append(s)
    # roof: slate slope under a heavy cushion of snow, two chimneys, a dormer sign
    y0 = H / 2 + 0.02
    a.append(box("nb_eaves", (W + 0.16, 0.022, 0.13), (0, y0 + 0.011, 0.055), "walnut", 0.005, **B))
    v = [(-W / 2 - 0.06, y0 + 0.02, 0.11), (W / 2 + 0.06, y0 + 0.02, 0.11), (W / 2 - 0.05, y0 + 0.2, 0.02), (-W / 2 + 0.05, y0 + 0.2, 0.02), (-W / 2 - 0.06, y0 + 0.02, 0.0), (W / 2 + 0.06, y0 + 0.02, 0.0), (W / 2 - 0.05, y0 + 0.2, 0.0), (-W / 2 + 0.05, y0 + 0.2, 0.0)]
    a.append(from_pydata("nb_roof", v, [(0, 1, 2, 3), (1, 5, 6, 2), (4, 0, 3, 7), (3, 2, 6, 7)], "shutter", smooth=False, **B))

    def roof_snow(u, v2):
        k = 1 - v2
        x = (u - 0.5) * ((W + 0.13) * (1 - v2) + (W - 0.08) * v2)
        e = min(1, min(u, 1 - u) * 14) ** 0.5
        thick = 0.03 + 0.012 * noise3(u * 9, v2 * 2, 1) + 0.006 * noise3(u * 31, v2 * 5, 2)
        thick *= e * (math.sin(math.pi * (0.06 + 0.88 * v2)) ** 0.35)
        droop = 0.02 * smoothstep(0.12, 0.0, v2) * (0.6 + 0.8 * noise3(u * 17, 0, 6))
        return (x, y0 + 0.02 + 0.185 * v2 + thick * 0.5 - droop, 0.112 - 0.092 * v2 + thick * 0.8)

    s = surface("nb_roof_snow", roof_snow, 150, 16, "snow", **B)
    face_towards(s, (0, 3, 6))
    a.append(s)
    for x in (-0.45, 0.42):
        a.append(box(f"nb_chimney{x}", (0.07, 0.16, 0.05), (x, y0 + 0.22, 0.03), "brick", 0.004, **B))
        a.append(box(f"nb_chimneycap{x}", (0.085, 0.022, 0.062), (x, y0 + 0.307, 0.03), "snow", 0.01, 3, **B))
    sign = box("nb_sign", (0.62, 0.085, 0.012), (0, y0 + 0.075, 0.135), "walnut", 0.004, **B)
    a.append(sign)
    a.append(quad("nb_sign_face", (-0.3, y0 + 0.0365, 0.1416), (0.6, 0, 0), (0, 0.077, 0), "canvas_board_sign", **B))
    # icicles along the eaves
    r = random.Random(4)
    for k in range(34):
        x = -W / 2 - 0.05 + (W + 0.1) * (k + r.random() * 0.8) / 34
        l = r.uniform(0.008, 0.04)
        a.append(lathe(f"nb_ice{k}", [(0, -l), (0.0012, -l * 0.6), (0.0032, 0)], "ice", 6, (x, y0 + 0.012, 0.112)))
    a.append(box("nb_ledge", (W + 0.1, 0.03, 0.1), (0, -H / 2 - 0.035, 0.05), "stone", 0.006, **B))
    group(a, ry=-math.pi / 2)
    group(a, x=b["x"] - 0.001, y=b["y"], z=b["z"])


def brass_plate(tag, label):
    """Oval plate with four screws and an engraved line at the bottom, facing +z."""
    plate = lathe(f"{tag}_plate", [(0, 0.012), (0.098, 0.012), (0.106, 0.009), (0.112, 0.004), (0.113, 0)], "brass", 64, axis="z")
    for v in plate.data.vertices:
        v.co.y *= 1.32
    a = [plate]
    for k in range(4):
        s1, s2 = (1 if k % 2 else -1), (1 if k // 2 else -1)
        a.append(lathe(f"{tag}_screw{k}", [(0, 0.0035), (0.005, 0.003), (0.0065, 0)], "brass_dark", 12, (s1 * 0.056, s2 * 0.105, 0.012), axis="z"))
    a.append(quad(f"{tag}_label", (-0.062, -0.118, 0.0128), (0.124, 0, 0), (0, 0.052, 0), label, **B))
    return a


def build_button():
    """Right of the balcony door, x = 1.2, y = 1.32: impossible to miss, polite about it."""
    x, y, z = 1.2, 1.32, -3.4
    a = brass_plate("bt", "canvas_button")
    a.append(lathe("bt_collar", [(0.05, 0.0), (0.062, 0.0), (0.064, 0.008), (0.058, 0.018), (0.05, 0.022), (0.047, 0.018), (0.047, 0.0)], "brass", 56, (0, 0.012, 0.011), axis="z"))
    a.append(lathe("bt_well", [(0.0, 0.002), (0.048, 0.002)], "bakelite", 40, (0, 0.012, 0.012), axis="z", **B))
    a.append(lathe("bt_cap", [(0.0445, 0.004), (0.0445, 0.022), (0.042, 0.029), (0.034, 0.0355), (0.02, 0.0395), (0.0, 0.041)], "signal_red", 56, (0, 0.012, 0.012), axis="z", node="button", pivot=(x, y + 0.012, z + 0.012)))
    # the little service bell that carries further than one would think
    n = dict(node="button_bell", pivot=(x, y + 0.2, z + 0.03))
    a.append(tube("bt_spring", smooth_path([(0, 0.13, 0.01), (0, 0.17, 0.02), (0, 0.205, 0.028), (0, 0.215, 0.05), (0, 0.2, 0.062)], 20), 0.0035, "brass", 8))
    a.append(lathe("bt_bell", [(0.0, 0.045), (0.007, 0.044), (0.012, 0.038), (0.015, 0.022), (0.021, 0.008), (0.028, 0.0), (0.026, 0.0), (0.018, 0.009), (0.0, 0.03)], "brass", 32, (0, 0.158, 0.062), **n))
    a.append(lathe("bt_clapper", [(0, 0), (0.005, 0.003), (0.005, 0.008), (0.0015, 0.012), (0.0015, 0.03)], "brass_dark", 10, (0, 0.151, 0.062), **n))
    group(a, x=x, y=y, z=z)


def build_switch():
    """Two switches for the same lamps: beside the corridor door, and left of the balcony door as a twin of the button."""
    for tag, node, x, z, turn in (("sw", "switch", 3.6, 1.42, -math.pi / 2), ("sv", "switch_window", -1.2, -3.4, 0)):
        a = brass_plate(tag, "canvas_switch")
        a.append(lathe(f"{tag}_rose", [(0.054, 0.0), (0.056, 0.006), (0.05, 0.017), (0.036, 0.024), (0.02, 0.026), (0.016, 0.022)], "ivory", 56, (0, 0.012, 0.012), axis="z", **B))
        a.append(lathe(f"{tag}_boss", [(0.0, 0.026), (0.01, 0.025), (0.0165, 0.018)], "brass_dark", 28, (0, 0.012, 0.012), axis="z"))
        dx, dz = math.sin(turn) * 0.03, math.cos(turn) * 0.03
        a.append(lathe(f"{tag}_lever", [(0.0, 0.0), (0.0062, 0.0), (0.0052, 0.022), (0.0085, 0.04), (0.0125, 0.052), (0.0115, 0.062), (0.006, 0.067), (0, 0.068)], "ivory", 20, (0, 0.012, 0.03), axis="z", node=node, pivot=(x + dx, 1.332, z + dz), **B))
        group(a, ry=turn, x=x, y=1.32, z=z)


def build_clock():
    """Wall clock between the Night Board and the door; hands are separate nodes."""
    a = [lathe("ck_case", [(0.0, 0.004), (0.165, 0.004), (0.165, 0.03), (0.172, 0.04), (0.185, 0.046), (0.2, 0.042), (0.21, 0.028), (0.212, 0)], "walnut", 72, axis="z", **B),
         lathe("ck_bezel", [(0.158, 0.03), (0.16, 0.044), (0.168, 0.048), (0.174, 0.042)], "brass", 72, axis="z")]
    face = lathe("ck_face", [(0.166, 0.012), (0.0, 0.012)], "canvas_clock", 48, axis="z", **B)
    uv = face.data.uv_layers["UVMap"].data
    for li, loop in enumerate(face.data.loops):
        co = face.data.vertices[loop.vertex_index].co
        uv[li].uv = (0.5 + co.x / 0.332, 0.5 + co.y / 0.332)
    face_towards(face, (0, 0, 9))
    a.append(face)
    pos = (3.6, 1.98, 0.82)
    hands = []
    for name, l, w, z, tail in (("clock_hour", 0.082, 0.011, 0.016, 0.018), ("clock_minute", 0.128, 0.0085, 0.0195, 0.022), ("clock_second", 0.138, 0.0028, 0.0225, 0.04)):
        m = "signal_red" if name == "clock_second" else "bakelite"
        pts = [(-w * 0.35, -tail), (w * 0.35, -tail), (w / 2, l * 0.62), (0.0, l), (-w / 2, l * 0.62)]
        h = from_pydata(name, [(px, py, z) for px, py in pts] + [(px, py, z + 0.0014) for px, py in pts], [(5, 6, 7, 8, 9)] + [(i, (i + 1) % 5, (i + 1) % 5 + 5, i + 5) for i in range(5)], m, smooth=False, node=name, pivot=pos, **B)
        hands.append(h)
    a.append(lathe("ck_hub", [(0, 0.027), (0.004, 0.026), (0.007, 0.022), (0.007, 0.012)], "brass", 18, axis="z"))
    group([*a, *hands], ry=-math.pi / 2)
    group([*a, *hands], x=pos[0], y=pos[1], z=pos[2])


def build_telescope():
    """Front right corner; looks through the right window at the Mitzihorn."""
    px, py, pz = 2.62, 1.3, -2.55
    a = []
    for k in range(3):
        an = 0.5 + 2 * math.pi * k / 3
        d = np.array([math.cos(an), 0, math.sin(an)])
        top, foot = np.array([px, py - 0.12, pz]) + d * 0.035, np.array([px, 0.0, pz]) + d * 0.42
        side = np.cross(d, [0, 1, 0])
        for q in (-1, 1):
            mid = top + (foot - top) * 0.62
            a.append(tube(f"tp_leg{k}{q}", [top + side * q * 0.02, mid + side * q * 0.01], 0.009, "walnut", 8, **B))
        a.append(tube(f"tp_low{k}", [top + (foot - top) * 0.52, foot + np.array([0, 0.012, 0])], 0.0085, "walnut", 8, **B))
        a.append(lathe(f"tp_foot{k}", [(0, 0), (0.012, 0), (0.012, 0.02), (0.009, 0.03), (0, 0.03)], "brass", 12, tuple(foot)))
        a.append(tube(f"tp_brace{k}", [np.array([px, 0.62, pz]), top + (foot - top) * 0.55], 0.0035, "brass", 6))
        a.append(tube(f"tp_clamp{k}", [top + (foot - top) * 0.55 - side * 0.02, top + (foot - top) * 0.55 + side * 0.02], 0.007, "brass", 8))
    a.append(lathe("tp_hub", [(0, 0.6), (0.014, 0.6), (0.014, 0.64), (0, 0.64)], "brass", 16, (px, 0, pz)))
    a.append(lathe("tp_head", [(0, 0), (0.045, 0), (0.05, 0.012), (0.045, 0.03), (0.02, 0.045), (0.014, 0.11), (0, 0.112)], "brass", 28, (px, py - 0.13, pz), soft=True))
    # tube, pointed at the sleeping head
    target = np.array([3.0, 5.0, -82.0])
    o = np.array([px, py, pz])
    d = (target - o) / np.linalg.norm(target - o)
    yaw, pitch = math.atan2(-d[0], -d[2]), math.asin(d[1])
    prof = [(0, -0.36), (0.014, -0.36), (0.016, -0.352), (0.016, -0.33), (0.0115, -0.325), (0.0115, -0.25), (0.02, -0.245), (0.021, -0.23), (0.018, -0.225), (0.018, -0.13), (0.027, -0.125), (0.028, -0.1), (0.026, -0.095), (0.026, 0.33), (0.031, 0.335), (0.032, 0.35), (0.032, 0.43), (0.03, 0.434), (0.027, 0.432), (0.027, 0.41)]
    body = [lathe("ts_tube", [(r, h) for r, h in prof], "brass", 36, axis="z"), lathe("ts_wrap", [(0.0268, -0.08), (0.0285, -0.078), (0.0285, 0.3), (0.0268, 0.302)], "leather_red", 36, axis="z", **B), lathe("ts_lens", [(0.027, 0.412), (0.015, 0.418), (0, 0.42)], "lens", 28, axis="z"), lathe("ts_focus", [(0, 0), (0.009, 0), (0.011, 0.004), (0.011, 0.014), (0, 0.016)], "brass", 16, (0.028, -0.02, -0.05), axis="x")]
    for p in body:
        p["node"], p["pivot"] = "telescope", (px, py, pz)
        p.data.transform(Matrix.Rotation(math.pi, 4, "Y"))  # lens towards -Z
        move(p, px, py, pz, ry=yaw, rx=pitch)


def build_champagne():
    """Side table between armchair and door."""
    x, z, y = -1.62, -2.72, 0.6
    lathe("ct_top", [(0, y - 0.022), (0.24, y - 0.022), (0.25, y - 0.014), (0.25, y - 0.006), (0.243, y), (0, y)], "walnut", 56, (x, 0, z), **B)
    lathe("ct_rim", [(0.236, y), (0.238, y + 0.006), (0.245, y + 0.006), (0.247, y - 0.001)], "brass", 56, (x, 0, z))
    lathe("ct_stem", [(0, 0.05), (0.03, 0.05), (0.022, 0.09), (0.032, 0.16), (0.018, 0.22), (0.02, 0.4), (0.034, 0.47), (0.022, 0.52), (0.05, 0.578), (0, 0.58)], "walnut", 28, (x, 0, z), **B, soft=True)
    for k in range(3):
        a = 0.4 + 2 * math.pi * k / 3
        tube(f"ct_leg{k}", smooth_path([(x + math.cos(a) * r, h, z + math.sin(a) * r) for r, h in ((0.015, 0.13), (0.08, 0.12), (0.15, 0.06), (0.2, 0.012), (0.225, 0.012))], 16), 0.016, "walnut", 10, taper=lambda t: 1.15 - 0.45 * t, **B)
    # bucket with ice and bottle
    bx, bz = x - 0.07, z - 0.05
    lathe("bucket", [(0, 0.004), (0.07, 0.004), (0.074, 0.012), (0.068, 0.02), (0.085, 0.16), (0.095, 0.2), (0.101, 0.204), (0.1, 0.209), (0.092, 0.206), (0.082, 0.16), (0.0, 0.158)], "silver", 48, (bx, y, bz), soft=True, **B)
    for s in (-1, 1):
        tube(f"bucket_ear{s}", [(bx + s * (0.09 + 0.018 * math.sin(t)), y + 0.165 + 0.022 * math.cos(t), bz) for t in np.linspace(0, math.pi, 12)], 0.004, "silver", 10, **B)
    r = random.Random(3)
    for k in range(22):
        a, d = r.uniform(0, 6.28), r.uniform(0.02, 0.07)
        o = box(f"ice{k}", (0.028, 0.026, 0.028), (0, 0, 0), "ice", 0.005, **B)
        move(o, bx + math.cos(a) * d, y + 0.163 + r.uniform(0, 0.018), bz + math.sin(a) * d, ry=r.uniform(0, 3), rx=r.uniform(-0.6, 0.6))
    bottle = [lathe("bottle_glass", [(0, 0), (0.038, 0.002), (0.043, 0.01), (0.043, 0.16), (0.04, 0.185), (0.027, 0.215), (0.0165, 0.24), (0.0142, 0.262), (0.0142, 0.286), (0.0155, 0.288), (0.0155, 0.296), (0.0135, 0.299), (0.0105, 0.298), (0.0095, 0.27)], "bottle", 32)]
    # the cork under its gold paper comes off when somebody opens the bottle
    capsule = [lathe("bottle_foil", [(0.0185, 0.222), (0.0158, 0.244), (0.0158, 0.292), (0.0182, 0.296), (0.0182, 0.305), (0.0165, 0.318), (0.01, 0.324), (0, 0.325)], "gold_frame", 24, **B),
               lathe("bottle_cork", [(0, 0.224), (0.013, 0.224), (0.0142, 0.228), (0.0138, 0.262), (0.0125, 0.268), (0.0125, 0.3), (0, 0.3)], "card", 20, **B)]
    lab = surface("bottle_label", lambda u, v: (0.0437 * math.sin((u - 0.5) * 2.4), 0.062 + 0.09 * v, 0.0437 * math.cos((u - 0.5) * 2.4)), 20, 2, "canvas_bottle", **B)
    face_towards(lab, (0, 0.1, 5))
    for li, loop in enumerate(lab.data.loops):
        i = loop.vertex_index
        lab.data.uv_layers["UVMap"].data[li].uv = ((i % 21) / 20, (i // 21) / 2)
    for o in (*bottle, lab, *capsule):
        o["node"] = "cork" if o in capsule else "bottle"
        if o not in capsule:
            o["loose"] = 1
        move(o, bx - 0.006, y + 0.03, bz + 0.008, rz=-0.14, rx=0.08, ry=0.4)  # any more and it leans through the side of the bucket
    for k, (gx, gz) in enumerate(((0.1, 0.07), (0.12, -0.08))):
        g = lathe(f"coupe{k}", [(0, 0), (0.032, 0.0), (0.032, 0.0015), (0.008, 0.005), (0.0032, 0.012), (0.003, 0.085), (0.006, 0.092), (0.026, 0.1), (0.043, 0.118), (0.0475, 0.137), (0.0468, 0.137), (0.042, 0.119), (0.025, 0.1025), (0, 0.098)], "clear_glass", 36, (x + gx, y, z + gz), node=f"coupe{k}", loose=1, soft=True)
        lathe(f"coupe_wine{k}", [(0, 0.1), (0.024, 0.1035), (0.0405, 0.119), (0.0425, 0.126), (0, 0.126)], "champagne", 32, (x + gx, y, z + gz), node=f"wine{k}", pivot=(x + gx, y + 0.1, z + gz))


def build_luggage():
    """Two cases that have been shaken before, right of the cabinet; slippers by the bed."""
    a = []
    for k, (w, h, d, y, mat, dx) in enumerate(((0.72, 0.24, 0.42, 0.12, "leather_brown", 0.0), (0.56, 0.19, 0.36, 0.335, "leather_green", 0.03))):
        n = dict(node=f"case{k}", loose=2 if k == 0 else 1)
        a.append(box(f"case{k}", (w, h, d), (dx, y, 0), mat, 0.022, 4, **n, **B))
        a.append(box(f"case_seam{k}", (w + 0.003, 0.006, d + 0.003), (dx, y + h * 0.14, 0), "bakelite", 0.001, **n, **B))
        for s in (-1, 1):
            a.append(box(f"case_strap{k}{s}", (0.036, h + 0.008, d + 0.008), (dx + s * w * 0.3, y, 0), "leather_red" if k else "walnut", 0.006, **n, **B))
            a.append(box(f"case_buckle{k}{s}", (0.05, 0.04, 0.006), (dx + s * w * 0.3, y + 0.02, d / 2 + 0.006), "brass", 0.002, **n))
            for q in (-1, 1):
                for v in (-1, 1):
                    a.append(box(f"case_corner{k}{s}{q}{v}", (0.045, 0.045, 0.045), (dx + s * (w / 2 - 0.02), y + v * (h / 2 - 0.02), q * (d / 2 - 0.02)), "brass", 0.018, 3, **n))
        a.append(tube(f"case_handle{k}", smooth_path([(dx - 0.075, y + 0.01, d / 2 + 0.004), (dx - 0.07, y + 0.01, d / 2 + 0.035), (dx, y + 0.012, d / 2 + 0.045), (dx + 0.07, y + 0.01, d / 2 + 0.035), (dx + 0.075, y + 0.01, d / 2 + 0.004)], 18), 0.009, mat, 10, **n, **B))
        # both labels are on top, where one can read them
        label = quad(f"case_sticker{k}", (-0.13, 0, 0.0377), (0.26, 0, 0), (0, 0, -0.0754), f"canvas_sticker{k}", node="case1", loose=1, **B)
        a.append(move(label, 0.03 + (0.006 if k else -0.008), 0.4315, 0.075 if k else -0.06, ry=-0.05 if k else 0.07))
    group(a, ry=math.pi + 0.16)
    group(a, x=1.02, z=3.02)

    for s in (-1, 1):
        n = dict(node="slipper_l" if s < 0 else "slipper_r", loose=1)

        def outline(t):
            a2 = 2 * math.pi * t
            w = 0.044 + 0.008 * math.cos(a2)
            return (math.sin(a2) * w, math.cos(a2) * 0.135)

        sole = [(outline(k / 40)) for k in range(40)]
        v = [(p[0], 0.0, p[1]) for p in sole] + [(p[0], 0.014, p[1]) for p in sole]
        f = [list(range(40, 80))] + [(i, (i + 1) % 40, (i + 1) % 40 + 40, i + 40) for i in range(40)]
        o1 = from_pydata(f"slip_sole{s}", v, f, "leather_brown", **n, **B)
        clean(o1, 40)

        def upper(u, t):
            ang = math.pi * u
            zz = 0.133 - 0.145 * t
            half = 0.044 + 0.008 * (zz / 0.135)
            half *= math.sqrt(max(0.0, 1 - max(0, (zz / 0.1355)) ** 4 * 0.98))
            hgt = 0.022 + 0.045 * smoothstep(0.0, 0.8, t) * 1.0
            return (math.cos(ang) * half, 0.012 + math.sin(ang) ** 0.8 * hgt, zz)

        o2 = surface(f"slip_upper{s}", upper, 24, 14, "velvet_red", **n, **B)
        face_towards(o2, (0, 5, 0.5))
        thicken(o2, 0.006, 0)
        o3 = tube(f"slip_trim{s}", [tuple(np.array(upper(k / 24, 1.0))) for k in range(25)], 0.0055, "wool_cream", 8, **n, **B)
        group([o1, o2, o3], x=-1.62 + 0.0 + s * 0.065 * 0, y=0.0, z=0)
        group([o1, o2, o3], x=1.62)
        group([o1, o2, o3], x=-1.02 + (0.03 if s > 0 else 0), y=0.013, z=0.72 + s * 0.075, ry=math.pi / 2 + (0.16 if s > 0 else -0.05))


def build_books():
    r = random.Random(12)
    mats = ["leather_red", "leather_green", "leather_brown", "card"]
    # by the bed
    y = 0.6
    for k in range(3):
        w, d, h = 0.13 + r.random() * 0.03, 0.19 + r.random() * 0.03, 0.022 + r.random() * 0.014
        n = dict(node=f"book{k}", loose=1)
        o = [box(f"bk_cover{k}", (w, h, d), (0, h / 2, 0), mats[k], 0.0025, **n, **B), box(f"bk_pages{k}", (w - 0.006, h - 0.008, d + 0.0012), (0.004, h / 2, 0), "paper", 0.001, **n, **B)]
        group(o, x=-3.3, y=y, z=-1.31 + 0.0, ry=r.uniform(-0.4, 0.4))
        y += h + 0.0008
    # water glass on the other side
    lathe("tumbler", [(0, 0.003), (0.03, 0.003), (0.034, 0.1), (0.0325, 0.1), (0.0285, 0.008), (0, 0.008)], "clear_glass", 28, (-3.24, 0.6, 1.5), node="tumbler", loose=1)
    # card with the good night chocolate on the pillow side of the duvet
    c = quad("night_card", (0, 0, 0), (0.105, 0, 0), (0, 0.0, -0.148), "canvas_card", node="night_card", loose=1, **B)
    move(c, -2.5, 0.655, -0.24, ry=1.15)
    lay_on(c, bpy.data.objects["duvet"])
    # paper crown, waiting for midnight, on the armchair's arm
    n = 11

    def crown(u, v):
        a = 2 * math.pi * u
        zig = abs(((u * n) % 1.0) * 2 - 1)
        h = 0.045 + 0.05 * zig
        rr = 0.086 + 0.01 * v
        return (rr * math.cos(a), h * v, rr * 0.92 * math.sin(a))

    cr = surface("paper_crown", crown, n * 8, 3, "gold_paper", node="paper_crown", loose=1, **B)
    thicken(cr, 0.0012, 0)
    move(cr, 2.42, 0.527, -0.55, ry=0.4, rz=0.05)


def build_garlands():
    """Paper pennants from the chandelier rose to the corners."""
    colours = ["paper_red", "paper_cream", "paper_green", "gold_paper"]
    start = np.array([0, 3.16, -0.1])
    ends = [(-3.42, 2.93, -3.1), (3.42, 2.93, -3.1), (-3.42, 2.93, 3.2), (3.42, 2.93, 3.2)]
    for g, e in enumerate(ends):
        e = np.array(e)
        L = np.linalg.norm(e - start)
        pt = lambda t: start + (e - start) * t + np.array([0, -0.42 * 4 * t * (1 - t) * (0.85 + 0.1 * g), 0])
        tube(f"gl_string{g}", [pt(t) for t in np.linspace(0, 1, 60)], 0.0022, "gold_cord", 5, atlas="B", sway=1)
        n = 17
        side = (e - start) * [1, 0, 1]
        side /= np.linalg.norm(side)
        for k in range(n):
            t = 0.06 + 0.9 * k / (n - 1)
            c = pt(t)
            t2 = pt(min(1, t + 0.012)) - pt(max(0, t - 0.012))
            t2 /= np.linalg.norm(t2)
            w, h = 0.062, 0.15
            curl = np.cross(side, [0, 1, 0]) * 0.014 * math.sin(k * 2.1 + g)
            v = [c - t2 * w, c + t2 * w, c + t2 * w * 0.5 + np.array([0, -h * 0.5, 0]) + curl, c - t2 * w * 0.5 + np.array([0, -h * 0.5, 0]) + curl, c + np.array([0, -h, 0]) + curl * 0.3]
            from_pydata(f"gl_flag{g}{k}", v, [(0, 1, 2, 3), (3, 2, 4)], colours[(k + g) % 4], [(0, 1), (1, 1), (0.75, 0.5), (0.25, 0.5), (0.5, 0)], atlas="B", sway=1)


def build_rug():
    w, d, cx, cz = 3.4, 2.4, 0.35, -0.55
    n1, n2 = 80, 56

    def rug(u, v):
        e = min(u * w, (1 - u) * w, v * d, (1 - v) * d)
        wave = 0.004 * noise3(u * 4, v * 3, 2) + 0.012 * math.exp(-((u - 0.985) / 0.02) ** 2 - ((v - 0.95) / 0.05) ** 2)
        return (cx - w / 2 + u * w, 0.002 + 0.011 * smoothstep(0, 0.012, e) + max(0, wave), cz - d / 2 + v * d)

    o = surface("rug", rug, n1, n2, "rug", **B)
    face_towards(o, (cx, 9, cz))
    uv = o.data.uv_layers["UVMap"].data
    o["param_uv"] = 1
    for li, loop in enumerate(o.data.loops):
        co = o.data.vertices[loop.vertex_index].co
        uv[li].uv = ((co.x - cx) / w + 0.5, 0.5 - (co.z - cz) / d)
    r = random.Random(6)
    verts, faces = [], []
    for s in (-1, 1):  # fringe on the short ends
        for k in range(150):
            z = cz - d / 2 + d * (k + 0.5) / 150
            x = cx + s * w / 2
            b = len(verts)
            l, dz = r.uniform(0.055, 0.075), r.uniform(-0.012, 0.012)
            for t, hh in ((0, 0.011), (0.5, 0.008), (1, 0.003)):
                for q in (-1, 1):
                    verts.append((x + s * l * t, hh, z + dz * t + q * 0.0042))
            for q in (0, 2):
                faces.append((b + q, b + q + 1, b + q + 3, b + q + 2))
    f = from_pydata("rug_fringe", verts, faces, "wool_cream", **B)
    bm = bmesh.new()
    bm.from_mesh(f.data)
    for face in bm.faces:
        if face.normal.y < 0:
            face.normal_flip()
    bm.to_mesh(f.data)
    bm.free()


def build_balcony_things():
    """Two little firs in pots with tiny lights, and lanterns in the snow."""
    r = random.Random(9)
    for s in (-1, 1):
        x, z, h = s * 2.2, -5.12, 1.15 if s > 0 else 0.55  # the left one is young and leaves the view to the armchair
        lathe(f"pot{s}", [(0, 0.02), (0.12, 0.02), (0.15, 0.24), (0.162, 0.245), (0.162, 0.275), (0.145, 0.275), (0.14, 0.25), (0, 0.25)], "terracotta", 32, (x, 0.0, z), atlas="A")
        tube(f"fir_trunk{s}", [(x, 0.25, z), (x, 0.3 + h, z)], 0.012, "iron", 8)
        verts, faces, uvs = [], [], []
        for k in range(3600 if s > 0 else 2000):
            t = r.random() ** 0.85
            y = 0.33 + h * t
            ln = (0.36 * (1 - t) ** 0.8 + 0.035) * r.uniform(0.75, 1.05) * (0.45 + 0.48 * h)
            a = r.uniform(0, 2 * math.pi)
            up = r.uniform(-0.1, 0.4)
            d = np.array([math.cos(a), up, math.sin(a)])
            d /= np.linalg.norm(d)
            sd = np.cross(d, [0, 1, 0])
            sd /= np.linalg.norm(sd)
            o = np.array([x, y, z])
            b = len(verts)
            wd = 0.0035
            for q, tt in ((-1, 0.05), (1, 0.05), (0, 1.0)):
                verts.append(o + d * ln * tt + sd * wd * q)
                uvs.append((tt, t))
            faces.append((b, b + 1, b + 2))
        from_pydata(f"fir{s}", verts, faces, "fir_needles", uvs, smooth=False)
        lights = 26 if s > 0 else 14
        for k in range(lights):
            t = (k + 0.5) / lights
            a = k * 2.399
            rr = (0.36 * (1 - t) ** 0.8 + 0.035) * 0.97 * (0.45 + 0.48 * h)
            lathe(f"fairy{s}{k}", [(0, 0), (0.0065, 0.004), (0.0075, 0.009), (0.005, 0.016), (0, 0.019)], "fairy", 8, (x + math.cos(a) * rr, 0.34 + h * t, z + math.sin(a) * rr), light="fire")
        lantern(f"floor_lantern{s}", s * 1.72, 0.05, -4.0, 1.25)
