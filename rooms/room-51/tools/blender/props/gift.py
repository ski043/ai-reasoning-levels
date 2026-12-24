"""What the night porter brings: a gift box with a lid, and the paper star inside it. Built around the origin; the runtime moves them."""
from kit import *


def build():
    paper = lib("paper", "#1f5a3e", key="gift_paper", rough=0.5)
    ribbon = mat("gift_ribbon", "#b3171b", rough=0.32)
    gold = mat("gift_gold", "#d9a441", rough=0.3, metal=1.0)
    s, h, t = 0.74, 0.56, 0.025
    parts = [box("a", (s, s, t), paper, loc=(0, 0, t / 2), bevel=0.008, uv=1.2)]
    for sx, sy, rot in ((0, -1, 0), (0, 1, 0), (-1, 0, 1), (1, 0, 1)):
        size = (t, s, h) if rot else (s, t, h)
        parts.append(box("a", size, paper, loc=(sx * (s - t) / 2, sy * (s - t) / 2, h / 2), bevel=0.008, uv=1.2))
        size = (0.012, 0.13, h) if rot else (0.13, 0.012, h)
        parts.append(box("a", size, ribbon, loc=(sx * (s / 2 + 0.004), sy * (s / 2 + 0.004), h / 2), bevel=0.004, uv=1))
    # Small gold stars printed on the sides.
    random.seed(4)
    for side in range(4):
        for k in range(5):
            u = (-0.30, -0.17, 0.16, 0.31, 0.24)[k]
            z = (0.13, 0.36, 0.17, 0.40, 0.29)[k]
            r = 0.026 + 0.012 * (k % 3)
            pts = [((r if i % 2 == 0 else r * 0.42) * math.sin(i * math.pi / 5), (r if i % 2 == 0 else r * 0.42) * math.cos(i * math.pi / 5)) for i in range(10)][::-1]
            st = outline("a", pts, 0.004, gold)
            st.data.transform(Matrix.Rotation(side * math.pi / 2, 4, "Z") @ Matrix.Translation((u, -s / 2 - 0.004, z)))
            parts.append(st)
    dynamic(join("D_gift_base", parts), lit="probe", hit="gift")

    ls, lh = s + 0.055, 0.15
    lid = [box("a", (ls, ls, t), paper, loc=(0, 0, lh - t / 2), bevel=0.01, uv=1.2)]
    for sx, sy, rot in ((0, -1, 0), (0, 1, 0), (-1, 0, 1), (1, 0, 1)):
        size = (t, ls, lh) if rot else (ls, t, lh)
        lid.append(box("a", size, paper, loc=(sx * (ls - t) / 2, sy * (ls - t) / 2, lh / 2), bevel=0.008, uv=1.2))
        size = (0.012, 0.13, lh) if rot else (0.13, 0.012, lh)
        lid.append(box("a", size, ribbon, loc=(sx * (ls / 2 + 0.004), sy * (ls / 2 + 0.004), lh / 2), bevel=0.004))
    lid.append(box("a", (0.13, ls + 0.01, 0.012), ribbon, loc=(0, 0, lh + 0.004), bevel=0.004))
    lid.append(box("a", (ls + 0.01, 0.13, 0.012), ribbon, loc=(0, 0, lh + 0.006), bevel=0.004))

    def loop(angle, length, lift, width):
        n, across = 18, 4
        verts, faces = [], []
        for i in range(n + 1):
            a = 2 * math.pi * i / n
            x = length * (0.5 - 0.5 * math.cos(a))
            z = lift * math.sin(a) * (0.45 + 0.55 * x / length)
            w = width * (0.35 + 0.65 * math.sin(math.pi * min(1, x / length + 0.12)))
            for j in range(across + 1):
                v = j / across - 0.5
                verts.append((x, v * w, z + lift * 0.45 + 0.02 * (1 - 4 * v * v)))
        for i in range(n):
            for j in range(across):
                k = i * (across + 1) + j
                faces.append((k, k + across + 1, k + across + 2, k + 1))
        o = mesh("a", verts, faces, ribbon, uvs=[(0, 0)] * len(verts), smooth=80, loc=(0, 0, lh + 0.02), rot=(0, 0, angle))
        return modify(o, "SOLIDIFY", thickness=0.008)

    for a in (0.5, 0.5 + math.pi, 2.0, 2.0 + math.pi):
        lid.append(loop(a, 0.31, 0.12, 0.13))
    lid.append(ball("a", 0.055, ribbon, loc=(0, 0, lh + 0.06), seg=16, rings=10, scale=(1.2, 1, 0.8)))
    for a, l in ((1.2, 0.36), (4.0, 0.32)):
        pts = [(math.cos(a) * l * k / 6, math.sin(a) * l * k / 6, lh + 0.03 + 0.03 * math.sin(k * 1.4)) for k in range(7)]
        side = Vector((-math.sin(a), math.cos(a), 0)) * 0.05
        verts = [tuple(Vector(p) + side * d) for p in pts for d in (-1, 1)]
        faces = [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(6)]
        lid.append(modify(mesh("a", verts, faces, ribbon, uvs=[(0, 0)] * len(verts), smooth=80), "SOLIDIFY", thickness=0.008))
    dynamic(join("D_gift_lid", lid), lit="probe", hit="gift")

    # A paper lantern star with 26 points (the directions of a cube's faces, edges and corners).
    bm = bmesh.new()
    lay = bm.loops.layers.uv.new("UVMap")
    dirs = [Vector((x, y, z)) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if (x, y, z) != (0, 0, 0)]
    for d in dirs:
        kind = sum(1 for c in d if c)
        d = d.normalized()
        length, half, sides = {1: (0.40, 0.095, 4), 2: (0.31, 0.09, 4), 3: (0.34, 0.085, 3)}[kind]
        u = d.orthogonal().normalized()
        if kind == 1:
            u = Matrix.Rotation(math.pi / 4, 3, d) @ (Vector((d.y, d.z, d.x)))
        w = d.cross(u)
        base = [d * 0.155 + (u * math.cos(2 * math.pi * i / sides + 0.3) + w * math.sin(2 * math.pi * i / sides + 0.3)) * half for i in range(sides)]
        tip = bm.verts.new(d * length)
        ring = [bm.verts.new(p) for p in base]
        for i in range(sides):
            f = bm.faces.new((ring[i], ring[(i + 1) % sides], tip))
            for loop_, uv in zip(f.loops, ((0, 0), (1, 0), (0.5, 1))):
                loop_[lay].uv = uv
    glow(from_bm("G_gift_star", bm, mat("paperstar", "#ffcf7a", rough=0.6, emit="#ffb347", emit_strength=2), smooth=0))
