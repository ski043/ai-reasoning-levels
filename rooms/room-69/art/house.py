"""The room's architecture: floor, painted walls, star ceiling, panelling, windows, doors."""
import math

from shapes import TAU, at, ball, bezier, bone, box, cylinder, group, lathe, moulding, polygon, sheet, tube


def srgb(code):
    """'#rrggbb' to linear colour."""
    v = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v)


FIR = srgb("#2f5148")
FIR_LIGHT = srgb("#3f665b")
CREAM = srgb("#efe4cf")
GOLD = srgb("#e8b65c")
OCHRE = srgb("#d79a3c")
WHITE = srgb("#fbfaf7")
INK = srgb("#1d2740")
RED = srgb("#c8281e")
IRON = srgb("#4a4c50")
SILVER = srgb("#e6e8ea")

W, BACK, FRONT = 3.6, -3.0, 3.0  # half width, bed wall, window wall
CEILING, RIDGE, EAVE = 3.9, 0.9, 2.5  # flat ceiling, where the skylight begins, top of the window wall
DADO = 0.95
LOW = DADO - 0.03  # the painted walls reach down behind the panelling
WALL_LENGTH = 19.2
SLOPE = math.hypot(CEILING - EAVE, FRONT - RIDGE)
SLOPE_TILT = -math.degrees(math.atan2(FRONT - RIDGE, CEILING - EAVE))


def floor_and_walls():
    inner, edge = 0.17, W
    x, z0, z1 = W - inner, BACK + inner, FRONT - inner
    d = math.sqrt(0.5)
    with group(density=1.15):
        corners = [(-x, 0, z1), (x, 0, z1), (x, 0, z0), (-x, 0, z0)]
        polygon(corners, "parquet", uvs=[((p[0] + p[2]) * d, (p[2] - p[0]) * d) for p in corners])
        outer = [(-W, 0, FRONT), (W, 0, FRONT), (W, 0, BACK), (-W, 0, BACK)]
        for k in range(4):
            a, b, c, e = outer[k], outer[(k + 1) % 4], corners[(k + 1) % 4], corners[k]
            along = 0 if k % 2 == 0 else 2
            polygon([a, b, c, e], "walnut", uvs=[(p[along], p[2 - along] * 0.9 + k) for p in (a, b, c, e)])

        def painted(points, s):
            polygon(points, "mural", uvs=[(s(p) / WALL_LENGTH, (p[1] - LOW) / (CEILING - LOW)) for p in points])

        painted([(-W, LOW, BACK), (W, LOW, BACK), (W, CEILING, BACK), (-W, CEILING, BACK)], lambda p: 6 + p[0] + W)
        gable = [(LOW, FRONT), (LOW, BACK), (CEILING, BACK), (CEILING, RIDGE), (EAVE, FRONT)]
        painted([(-W, y, z) for y, z in gable], lambda p: FRONT - p[2])
        painted([(W, y, z) for y, z in reversed(gable)], lambda p: 13.2 + p[2] - BACK)
        polygon([(-W, CEILING, BACK), (W, CEILING, BACK), (W, CEILING, RIDGE), (-W, CEILING, RIDGE)], "stars",
                uvs=[(-W, BACK), (W, BACK), (W, RIDGE), (-W, RIDGE)])
    # a thin gilded moulding where the wall becomes sky
    crown = [(0.0, -0.075), (0.012, -0.075), (0.018, -0.055), (0.045, -0.03), (0.050, -0.012), (0.062, -0.008), (0.062, 0.0)]
    moulding([(a, CEILING + b) for a, b in crown], [(-W, RIDGE), (-W, BACK), (W, BACK), (W, RIDGE)][::-1], "gilding", GOLD)
    box((2 * W, 0.10, 0.07), "painted", FIR, at(0, CEILING - 0.02, RIDGE + 0.02))


def wall_frame(side):
    """Local axes along a wall: x to the right seen from the room, z into the room."""
    return {"back": at(-W, 0, BACK), "left": at(-W, 0, FRONT, turn=90), "right": at(W, 0, BACK, turn=-90)}[side]


def panelling(side, start, end, height=DADO):
    length = end - start
    count = max(1, round(length / 0.62))
    step = length / count
    with group(place=wall_frame(side) @ at(start)):
        box((length, height - 0.02, 0.012), "painted", FIR, at(length / 2, height / 2, 0.006), bevel=0, grain="x")
        box((length, 0.15, 0.028), "painted", FIR, at(length / 2, 0.075, 0.014), bevel=0.006)
        box((length, 0.07, 0.022), "painted", FIR, at(length / 2, height - 0.075, 0.011), bevel=0.004)
        box((length, 0.028, 0.050), "painted", FIR_LIGHT, at(length / 2, height - 0.014, 0.025), bevel=0.009, segments=3)
        for k in range(count + 1):
            box((0.085, height - 0.2, 0.021), "painted", FIR, at(min(max(k * step, 0.0425), length - 0.0425), height / 2 + 0.03, 0.0105), bevel=0.004)
        for k in range(count):
            w, h = step - 0.15, height - 0.33
            box((w, h, 0.020), "painted", FIR, at((k + 0.5) * step, 0.185 + h / 2, 0.012), bevel=0.0095, segments=1)


def all_panelling():
    panelling("back", 0, 7.2)
    panelling("left", 0.0, 2.72)
    panelling("left", 4.48, 6.0)
    panelling("right", 0, 0.47)
    panelling("right", 1.53, 6.0)
    for x in (2.78, 4.42):  # plain boards between the panelling and the fireplace
        box((0.16, DADO, 0.014), "painted", FIR, wall_frame("left") @ at(x, DADO / 2, 0.007), bevel=0, grain="y")


def lattice(width, height, columns, rows, frame=0.055, bar=0.026, depth=0.05, tint=FIR):
    """A window frame around the origin's upper right quadrant."""
    for x in (frame / 2, width - frame / 2):
        box((frame, height, depth), "painted", tint, at(x, height / 2), bevel=0.006)
    for y in (frame / 2, height - frame / 2):
        box((width, frame, depth), "painted", tint, at(width / 2, y), bevel=0.006)
    for k in range(1, columns):
        box((bar, height - frame, depth * 0.7), "painted", tint, at(frame + (width - 2 * frame) * k / columns, height / 2), bevel=0.006)
    for k in range(1, rows):
        box((width - frame, bar, depth * 0.7), "painted", tint, at(width / 2, frame + (height - 2 * frame) * k / rows), bevel=0.006)


def pane(width, height, place, columns=1, rows=1):
    """Window glass. Its texture coordinates count panes, which is where frost gathers."""
    with group(layer="glass", place=place):
        points = [(0, 0, 0), (width, 0, 0), (width, height, 0), (0, height, 0)]
        polygon(points, "glass", (0.0, 0.0, 0.0), uvs=[(0, 0), (columns, 0), (columns, rows), (0, rows)])


def window_wall():
    z, depth = FRONT + 0.15, 0.30
    for x, w in ((-3.47, 0.34), (3.47, 0.34), (-0.95, 0.20), (0.95, 0.20)):
        box((w, EAVE + 0.06, depth), "painted", FIR, at(x, EAVE / 2 - 0.03, z), bevel=0.012)  # the lower bevel is hidden in the ground
    box((2 * W, 0.13, depth + 0.02), "painted", FIR, at(0, EAVE - 0.05, z), bevel=0.012)
    for side in (-1, 1):
        x = side * 2.175
        box((2.25, 0.5, depth - 0.02), "painted", FIR, at(x, 0.25, z + 0.01), bevel=0.004)
        for k in range(3):
            box((0.60, 0.30, 0.02), "painted", FIR, at(x + (k - 1) * 0.73, 0.28, FRONT + 0.008), bevel=0.0095, segments=1)
        box((2.25, 0.13, 0.03), "painted", FIR, at(x, 0.065, FRONT + 0.004), bevel=0.006)
        box((2.31, 0.035, 0.20), "marble", WHITE, at(x, 0.515, FRONT + 0.03), bevel=0.010)
        box((2.25, 0.035, 0.22), "marble", WHITE, at(x, 0.51, FRONT + 0.32), bevel=0.010)
        with group(place=at(x - 1.125, 0.53, z)):
            lattice(2.25, 1.88, 3, 3)
        pane(2.25, 1.88, at(x - 1.125, 0.53, z), 3, 3)
    # skylight: a leaning glass roof carried by slim rafters
    with group(place=at(0, EAVE, FRONT, tilt=SLOPE_TILT)):
        bays = 11
        for k in range(bays + 1):
            x = -3.3 + 6.6 * k / bays
            heavy = k in (0, bays)
            box((0.06 if heavy else 0.038, SLOPE, 0.10), "painted", FIR, at(x, SLOPE / 2, 0.0), bevel=0.006)
        for k in range(1, 4):
            box((6.6, 0.026, 0.05), "painted", FIR, at(0, SLOPE * k / 4, 0.01), bevel=0.005)
        box((6.6, 0.09, 0.09), "painted", FIR, at(0, 0.02, 0), bevel=0.006)
        for side in (-1, 1):
            box((0.32, SLOPE + 0.05, 0.12), "painted", FIR, at(side * 3.45, SLOPE / 2, 0.03), bevel=0.006)
        pane(6.6, SLOPE, at(-3.3, 0, 0.02), bays, 4)


def balcony_doors():
    """Two glazed leaves that open outwards around their hinges."""
    for name, side in (("door_left", -1), ("door_right", 1)):
        hinge = (side * 0.85, 0.02, FRONT + 0.16)
        with group(bone=bone(name, hinge), place=at(*hinge)):
            def leaf(x):  # 0 at the hinge, 1 at the middle of the doorway
                return -side * x
            w, h = 0.845, 2.36
            for x in (0.045, w - 0.045):
                box((0.09, h, 0.05), "painted", FIR, at(leaf(x), h / 2), bevel=0.006)
            for y, t in ((0.06, 0.12), (0.50, 0.08), (h - 0.05, 0.10)):
                box((w - 0.12, t, 0.05), "painted", FIR, at(leaf(w / 2), y), bevel=0.006)
            box((w - 0.16, 0.36, 0.022), "painted", FIR, at(leaf(w / 2), 0.29), bevel=0.0105, segments=1)
            box((0.026, h - 0.6, 0.036), "painted", FIR, at(leaf(w / 2), 0.54 + (h - 0.64) / 2), bevel=0.006)
            for k in range(1, 4):
                box((w - 0.14, 0.026, 0.036), "painted", FIR, at(leaf(w / 2), 0.54 + (h - 0.64) * k / 4), bevel=0.006)
            lo, hi = sorted((leaf(0.09), leaf(w - 0.09)))
            pane(hi - lo, h - 0.64, at(lo, 0.54, 0), 2, 4)
            for face in (-1, 1):
                x = leaf(w - 0.045)
                cylinder(0.020, 0.012, "brass", GOLD, at(x, 1.03, face * 0.025, tilt=90 * face), sides=20)
                tube(bezier([(x, 1.03, face * 0.03), (x, 1.03, face * 0.062), (leaf(w - 0.085), 1.034, face * 0.068), (leaf(w - 0.165), 1.028, face * 0.064)], 6),
                     0.0085, "brass", GOLD, sides=10)
    for side in (-1, 1):
        box((0.02, 2.38, 0.16), "painted", FIR, at(side * 0.856, 1.19, FRONT + 0.15), bevel=0.003)
    box((1.72, 0.022, 0.34), "walnut", place=at(0, 0.008, FRONT + 0.15), bevel=0.006)


def entrance_door():
    """The door to the corridor, always closed on this night. Light falls through the gap below."""
    with group(place=wall_frame("right") @ at(1.0)):
        w, h = 0.90, 2.06
        for x in (-w / 2 - 0.045, w / 2 + 0.045):
            box((0.09, h + 0.09, 0.055), "painted", FIR_LIGHT, at(x, (h + 0.09) / 2, 0.0275), bevel=0.012, segments=3)
        box((w + 0.24, 0.12, 0.065), "painted", FIR_LIGHT, at(0, h + 0.06, 0.0325), bevel=0.014, segments=3)
        box((w, h, 0.03), "painted", FIR, at(0, h / 2 + 0.008, 0.015), bevel=0.003)
        for x in (-w / 2 + 0.06, w / 2 - 0.06, 0):
            box((0.11, h, 0.014), "painted", FIR, at(x, h / 2 + 0.008, 0.035), bevel=0.004)
        for y, t in ((0.12, 0.22), (0.92, 0.14), (1.94, 0.13)):
            box((w, t, 0.014), "painted", FIR, at(0, y, 0.0352), bevel=0.004)
        for x in (-0.195, 0.195):
            for y, t in ((0.54, 0.60), (1.43, 0.86)):
                box((0.26, t, 0.02), "painted", FIR, at(x, y, 0.032), bevel=0.0095, segments=1)
        box((0.055, 0.20, 0.008), "brass", GOLD, at(-w / 2 + 0.06, 0.98, 0.045), bevel=0.003)
        tube(bezier([(-0.39, 1.02, 0.05), (-0.39, 1.02, 0.09), (-0.355, 1.022, 0.098), (-0.27, 1.018, 0.094)], 6), 0.010, "brass", GOLD, sides=12)
        cylinder(0.011, 0.010, "brass", GOLD, at(0, 1.53, 0.041, tilt=90), sides=20)
        cylinder(0.006, 0.002, "bakelite", (0.01, 0.01, 0.01), at(0, 1.53, 0.0505, tilt=90), sides=16)
        for y in (0.3, 1.75):
            cylinder(0.011, 0.10, "brass", GOLD, at(w / 2 + 0.004, y, 0.045), sides=14)
        with group(density=2.0):
            board(0.205, 0.28, "notice", at(0, 1.29, 0.0445), frame=0.012)
        polygon([(-w / 2, 0.001, 0.034), (w / 2, 0.001, 0.034), (w / 2, 0.010, 0.034), (-w / 2, 0.010, 0.034)], "window", (1.0, 0.72, 0.42))


PRINTS = {}


def print_uvs(name):
    """Corners of a printed region: lower left, lower right, upper right, upper left."""
    x, y, w, h = PRINTS["regions"][name]
    s = PRINTS["size"]
    return [(x / s, 1 - (y + h) / s), ((x + w) / s, 1 - (y + h) / s), ((x + w) / s, 1 - y / s), (x / s, 1 - y / s)]


def picture(width, height, name, place, mat="print", tint=(1, 1, 1), **kw):
    """A flat print facing +z, centred on the origin."""
    x, y = width / 2, height / 2
    polygon([(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0)], mat, tint, uvs=print_uvs(name), place=place, **kw)


def cutout(width, height, name, outline, place, mat="print", **kw):
    """A piece cut out of a print. `outline` is given in pixels of the print, clockwise as drawn (y points down)."""
    left, bottom, right, top = *print_uvs(name)[0], *print_uvs(name)[2]
    _, _, w, h = PRINTS["regions"][name]
    corners = [((x / w - 0.5) * width, (0.5 - y / h) * height, 0) for x, y in reversed(outline)]
    uvs = [(left + (right - left) * x / w, top + (bottom - top) * y / h) for x, y in reversed(outline)]
    polygon(corners, mat, uvs=uvs, place=place, **kw)


def board(width, height, name, place, frame=0.0, mat="print", back="walnut", tint=(1, 1, 1), thickness=0.008):
    with group(place=place):
        picture(width, height, name, at(0, 0, thickness + 0.0006), mat)
        box((width + 2 * frame, height + 2 * frame, thickness), back, tint, at(0, 0, thickness / 2), bevel=0.0015)
        if frame:
            for x in (-1, 1):
                box((frame, height + 2 * frame, thickness + 0.006), back, tint, at(x * (width + frame) / 2, 0, thickness / 2 + 0.003), bevel=0.003)
                box((width + 2 * frame, frame, thickness + 0.006), back, tint, at(0, x * (height + frame) / 2, thickness / 2 + 0.003), bevel=0.003)


def light_switch():
    """A brass plate with two painted ends, day and night, and a porcelain lever."""
    with group(place=wall_frame("right") @ at(1.86, 1.24, 0), density=2.5):
        box((0.125, 0.19, 0.010), "brass", GOLD, at(0, 0, 0.005), bevel=0.004)
        picture(0.105, 0.158, "switch", at(0, 0, 0.0108), "gloss_print")
        for x in (-1, 1):
            for y in (-1, 1):
                cylinder(0.0042, 0.003, "brass", GOLD, at(x * 0.056, y * 0.0885, 0.0095, tilt=90), sides=12)
        lathe([(0.024, 0), (0.024, 0.006), (0.019, 0.011), (0.013, 0.013), (0, 0.013)], "brass", GOLD, at(0, 0, 0.010, tilt=90), sides=28)
        with group(bone=bone("switch", (W - 0.012, 1.24, BACK + 1.86))):
            lathe([(0, -0.004), (0.0065, 0), (0.006, 0.018), (0.0085, 0.036), (0.0125, 0.046), (0.0115, 0.056), (0.006, 0.0615), (0, 0.0625)],
                  "porcelain", WHITE, at(0, 0, 0.016, tilt=90), sides=24)


def curtains():
    for side in (-1, 1):
        def drape(u, v):
            y = 2.40 * v + 0.012
            gather = 1 - 0.40 * math.exp(-(((y - 1.08) / 0.34) ** 2)) - 0.05 * v
            folds = 0.034 * math.sin(u * TAU * 5.5 + 0.7 * math.sin(v * 5)) * (0.65 + 0.5 * (1 - v)) + 0.010 * math.sin(u * 47 + v * 6)
            x = 3.52 - (0.44 * u * gather)
            return side * x, y, FRONT - 0.075 - folds - 0.03 * (1 - v)
        sheet(drape if side > 0 else (lambda u, v, f=drape: f(1 - u, v)), 110, 34, "velvet", OCHRE, size=(1.3, 2.4), thickness=0.004)
        ring_points = [(side * (3.385 + 0.155 * math.cos(a)), 1.08 + 0.018 * math.sin(a), FRONT - 0.10 + 0.085 * math.sin(a)) for a in (TAU * k / 24 for k in range(24))]
        tube(ring_points, 0.016, "damask", GOLD, sides=10, closed_path=True)
    for side in (-1, 1):
        tube([(side * 3.58, 2.41, FRONT - 0.09), (side * 2.96, 2.41, FRONT - 0.09)], 0.013, "brass", GOLD, sides=14)
        ball(0.026, "brass", GOLD, at(side * 2.95, 2.41, FRONT - 0.09), sides=18)


def build():
    floor_and_walls()
    all_panelling()
    window_wall()
    balcony_doors()
    entrance_door()
    light_switch()
    curtains()
