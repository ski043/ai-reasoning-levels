"""The Christmas tree, fir twigs for the garland and the table, and the list of all fairy-light bulbs."""

import math
import random

from mathutils import Matrix, Vector

from world_kit import FLOOR_Z, Material, add, ball_mesh, lamp, mesh_from, seen_at, tube, warm_white

TREE_CENTRE = seen_at(-60, 1.95, FLOOR_Z)
TREE_HEIGHT = 2.62
TREE_RADIUS = 0.95

COLOURED = [(1.0, 0.07, 0.03), (1.0, 0.34, 0.04), (0.10, 0.85, 0.22), (0.10, 0.28, 1.0), (1.0, 0.13, 0.32)]


def needle_material():
    m = Material("fir needles", roughness=0.42, specular_ior_level=0.4)
    tint = m.node("ShaderNodeObjectInfo").outputs["Random"]
    return m.set(base_color=m.ramp(tint, (0.0, (0.018, 0.070, 0.030)), (0.6, (0.034, 0.115, 0.044)), (1.0, (0.070, 0.160, 0.062))))


def twig_mesh(name, length=0.15, needles=90, needle_length=0.021, width=0.0016, seed=1, fullness=1.0):
    """A fir twig along +Y: a thin stem with flat needles to both sides and some on top."""
    rng = random.Random(seed)
    stem = tube(name, [(0, 0, 0), (0, length * 0.5, 0.003), (0, length * 0.97, 0)], [0.0022, 0.0017, 0.0008], sides=5)
    vertices = [tuple(v.co) for v in stem.vertices]
    faces = [tuple(p.vertices) for p in stem.polygons]
    for i in range(needles):
        t = (i + rng.random()) / needles
        base = Vector((0, t * length, 0.002))
        roll = rng.choice([-1, 1]) * math.radians(rng.gauss(78, 26)) * fullness
        lean = math.radians(rng.uniform(42, 62) * (1 - 0.55 * t**3))
        out = Vector((math.sin(roll), 0, math.cos(roll) * 0.8))
        direction = (out * math.sin(lean) + Vector((0, 1, 0)) * math.cos(lean)).normalized()
        side = direction.cross(out).normalized() * width / 2
        reach = needle_length * rng.uniform(0.8, 1.1) * (1 - 0.35 * t**4)
        tip = base + direction * reach
        middle = base + direction * reach * 0.55
        k = len(vertices)
        vertices += [base - side * 0.6, base + side * 0.6, middle + side, middle - side, tip]
        faces += [(k, k + 1, k + 2, k + 3), (k + 3, k + 2, k + 4)]
    return mesh_from(name, vertices, faces, smooth=False)


def basis(location, forward, up=Vector((0, 0, 1)), scale=1.0):
    """Matrix whose +Y looks along `forward`."""
    y = forward.normalized()
    x = y.cross(up).normalized()
    z = x.cross(y)
    m = Matrix((x, y, z)).transposed().to_4x4()
    return Matrix.Translation(location) @ m @ Matrix.Scale(scale, 4)


class Branch:
    def __init__(self, start, direction, length, droop):
        self.start, self.direction, self.length, self.droop = start, direction, length, droop

    def at(self, t):
        """Point at t = 0..1: sags in the middle, the young tip rises again."""
        sag = self.droop * self.length * (math.sin(t * math.pi * 0.8) - 0.55 * t * t)
        return self.start + self.direction * self.length * t - Vector((0, 0, sag))


def build_tree(rng):
    needles = needle_material()
    twigs = [twig_mesh(f"twig {i}", needles=70, seed=i) for i in range(4)]
    bark = Material("bark", (0.05, 0.03, 0.02), 0.9)
    trunk = tube("trunk", [TREE_CENTRE, TREE_CENTRE + Vector((0, 0, TREE_HEIGHT * 0.98))], [0.045, 0.006], sides=12)
    add("trunk", trunk, bark)

    branches = []
    levels = 25
    for level in range(levels):
        h = level / (levels - 1)
        z = 0.42 + h * (TREE_HEIGHT - 0.50)
        reach = TREE_RADIUS * (1 - h) ** 0.86 + 0.05
        count = round(5 + 9 * (1 - h))
        turn = rng.uniform(0, 360)
        for i in range(count):
            a = math.radians(turn + i * 360 / count + rng.gauss(0, 7))
            rise = 0.10 + 0.75 * h**2
            direction = Vector((math.cos(a), math.sin(a), rise)).normalized()
            start = TREE_CENTRE + Vector((0, 0, z + rng.gauss(0, 0.02)))
            branches.append(Branch(start, direction, reach * rng.uniform(0.82, 1.08), 0.16 * (1 - h)))

    for branch in branches:
        add("branch", tube("branch", [branch.at(t) for t in (0, 0.33, 0.66, 0.97)], [0.009, 0.006, 0.004, 0.002], sides=5, caps=False), bark)
        steps = max(3, int(branch.length / 0.042))
        for i in range(steps + 1):
            t = 0.16 + 0.84 * i / steps
            ahead = (branch.at(min(t + 0.03, 1.03)) - branch.at(t - 0.03)).normalized()
            for side in (-1, 1) if i < steps else (0,):
                turn = side * math.radians(rng.uniform(34, 62))
                direction = Matrix.Rotation(turn, 3, "Z") @ ahead + Vector((0, 0, rng.gauss(-0.06, 0.12)))
                size = rng.uniform(0.75, 1.15) * (0.62 + 0.5 * (1 - t))
                add("twig", rng.choice(twigs), needles, basis(branch.at(t), direction, scale=max(size, 0.62)))
    return branches


def build_baubles(rng, branches):
    """Glass balls and straw stars at the branch tips. Returns the balls as (centre, radius, colour)."""
    glass = {
        "red": Material("bauble red", (0.42, 0.012, 0.012), 0.12, metallic=0.75, coat_weight=1.0),
        "gold": Material("bauble gold", (0.72, 0.42, 0.12), 0.18, metallic=1.0),
        "silver": Material("bauble silver", (0.62, 0.64, 0.68), 0.10, metallic=1.0),
        "matt red": Material("bauble matt red", (0.36, 0.015, 0.02), 0.5),
        "green": Material("bauble green", (0.02, 0.16, 0.07), 0.12, metallic=0.75, coat_weight=1.0),
    }
    straw = Material("straw", (0.74, 0.55, 0.27), 0.55)
    ball = ball_mesh("bauble", 1, 4)
    balls = []
    tips = sorted((b for b in branches if b.length > 0.12), key=lambda b: rng.random())
    for branch in tips:
        hang = branch.at(rng.uniform(0.86, 1.0)) - Vector((0, 0, 0.055))
        if any((hang - c).length < 0.15 for c, _, _ in balls):
            continue
        kind = rng.choices(list(glass), (4, 3, 2, 3, 1))[0]
        radius = rng.uniform(0.027, 0.045)
        mesh = ball.copy()
        add("bauble", mesh, glass[kind], Matrix.Translation(hang) @ Matrix.Scale(radius, 4))
        balls.append((hang, radius, kind))
        if len(balls) >= 95:
            break
    for branch in rng.sample(tips, 26):
        add("straw star", straw_star_mesh(0.058), straw, basis(branch.at(0.97) - Vector((0, 0, 0.06)), Vector((rng.gauss(0, 0.3), rng.gauss(0, 0.3), 1)), Vector((*(branch.direction.xy), 0.01))))
    return balls


def straw_star_mesh(radius, points=8, width=0.007):
    vertices, faces = [], []
    for i in range(points):
        a = i * math.pi / points * 2
        d = Vector((math.cos(a), 0, math.sin(a)))
        s = Vector((-d.z, 0, d.x)) * width / 2
        k = len(vertices)
        vertices += [-s, s, d * radius * 0.7 + s * 0.8, d * radius + s * 0.1, d * radius * 0.7 - s * 0.8]
        faces.append((k, k + 1, k + 2, k + 3, k + 4))
    return mesh_from("straw star", vertices, faces, smooth=False)


def height_of(branch):
    return (branch.start.z - FLOOR_Z) / TREE_HEIGHT


def build_tree_lights(rng, branches, eye):
    """Fairy lights as small spherical lamps. They are invisible to the camera: the page draws their bokeh discs."""
    bulbs = []
    towards_eye = (eye - TREE_CENTRE).to_2d().normalized()
    candidates = [(b, rng.uniform(0.0, 1.0) ** 0.6 * 0.55 + 0.47) for b in branches for _ in range(7)]
    rng.shuffle(candidates)
    for branch, t in candidates:
        facing = branch.direction.to_2d().normalized().dot(towards_eye)
        if facing < -0.5 or (facing < 0.1 and rng.random() < 0.55):
            continue
        below = height_of(branch) > 0.35  # seen from the table, the upper branches show their undersides
        p = branch.at(t) + Vector((rng.gauss(0, 0.012), rng.gauss(0, 0.012), -0.024 if below and rng.random() < 0.8 else 0.022))
        if any((p - b["position"]).length < 0.068 for b in bulbs):
            continue
        coloured = rng.random() < 0.20
        color = rng.choice(COLOURED) if coloured else warm_white(rng)
        power = rng.lognormvariate(-0.1, 0.55) * (0.8 if coloured else 1.0)
        bulbs.append({"kind": "bulb", "position": p, "color": color, "power": power, "coloured": coloured})
        if len(bulbs) >= 420:
            break
    for b in bulbs:
        lamp("tree", "bulb", b["position"], b["color"], 0.0135 * b["power"], radius=0.008, glossy=False)
    return bulbs


def build_star(rng):
    """A glowing glass star on the top."""
    top = TREE_CENTRE + Vector((0, 0, TREE_HEIGHT + 0.06))
    vertices, faces = [(0, 0.022, 0), (0, -0.022, 0)], []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        r = 0.105 if i % 2 == 0 else 0.045
        vertices.append((r * math.cos(a), 0, r * math.sin(a)))
    for i in range(10):
        a, b = 2 + i, 2 + (i + 1) % 10
        faces += [(0, a, b), (1, b, a)]
    star = Material("star", (0.8, 0.6, 0.3), 0.3).emit("tree", (1.0, 0.62, 0.26), 1.6)
    add("star.top", mesh_from("star", vertices, faces, smooth=False), star, Matrix.Translation(top) @ Matrix.Rotation(math.radians(60), 4, "Z"))
    lamp("tree", "star light", top - Vector((0, 0, 0.16)), (1, 0.62, 0.28), 0.03, 0.03, glossy=False)
    return {"kind": "star", "position": top, "color": (1, 0.68, 0.34), "power": 2.0, "coloured": False}
