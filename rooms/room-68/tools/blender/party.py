"""What the last second caught: glasses, hats, a cat, and the guests themselves.

The guests are never seen as solid people. The browser scatters gold dust over
these shapes when time runs, so they only need a true outline and a true pose.
"""
import math

from mathutils import Matrix, Vector

from kit import TAU, box, grid, join, lathe, limb, melt, place, tube

# --- Glass and props ---------------------------------------------------------------


def coupe():
    """A champagne coupe: 12.4 cm tall, so the tower can stack at that pitch."""
    lathe("coupe", [(0, 0.0), (0.030, 0.0), (0.031, 0.0015), (0.010, 0.004), (0.0035, 0.010), (0.0030, 0.060), (0.0040, 0.068),
                    (0.020, 0.074), (0.040, 0.086), (0.0475, 0.104), (0.0490, 0.124), (0.0480, 0.124), (0.0463, 0.105), (0.0388, 0.0875), (0.019, 0.0755), (0, 0.0725)],
          "glass.coupe", "moving", seg=28, smooth=80)
    lathe("coupe_wine", [(0, 0.073), (0.019, 0.076), (0.0386, 0.088), (0.0458, 0.105), (0.0470, 0.114), (0, 0.114)], "champagne", "moving", seg=24, smooth=50)


def bottle():
    """Neck at the origin, body along +z, so that it can pour from the origin."""
    glass = lathe("bo1", [(0.0125, 0.0), (0.0155, 0.002), (0.0155, 0.014), (0.0135, 0.016), (0.0140, 0.075), (0.020, 0.105), (0.038, 0.150), (0.043, 0.185), (0.043, 0.305), (0.040, 0.315), (0, 0.306)], "bottle", "moving", seg=36, smooth=50)
    foil = lathe("bo2", [(0.0160, 0.012), (0.0145, 0.018), (0.0148, 0.074), (0.0205, 0.103), (0.0216, 0.108), (0.0200, 0.110)], "brass.foil", "moving", seg=36, smooth=50)
    label = grid("bo3", 24, 1, lambda u, v: (math.cos((u - 0.5) * 2.6) * 0.0436, math.sin((u - 0.5) * 2.6) * 0.0436, 0.205 + 0.075 * v), "screen.label", "moving", uv="keep")
    join([glass, foil, label], "bottle")
    lathe("cork", [(0, 0), (0.0105, 0), (0.0110, 0.002), (0.0105, 0.018), (0.0115, 0.022), (0.0150, 0.026), (0.0155, 0.036), (0.010, 0.043), (0, 0.044)], "wax.cork", "moving", seg=18)


def top_hat():
    crown = lathe("h1", [(0.0, 0.0), (0.085, 0.0), (0.083, 0.03), (0.078, 0.08), (0.084, 0.135), (0.086, 0.142), (0.080, 0.147), (0, 0.147)], "felt", "moving", seg=40, smooth=50)
    brim = lathe("h2", [(0.080, 0.006), (0.118, 0.004), (0.134, 0.012), (0.137, 0.018), (0.133, 0.019), (0.117, 0.011), (0.080, 0.012)], "felt", "moving", seg=40, smooth=60)
    band = lathe("h3", [(0.0855, 0.008), (0.0862, 0.010), (0.0842, 0.036), (0.083, 0.037)], "ribbon", "moving", seg=40)
    return join([crown, brim, band], "hat")


def party_hat():
    cone = lathe("ph1", [(0.068, 0), (0.069, 0.002), (0.002, 0.17), (0, 0.17)], "partyhat", "moving", seg=28)
    puff = lathe("ph2", [(0, -0.02), (0.014, -0.014), (0.02, 0), (0.014, 0.014), (0, 0.02)], "brass", "moving", loc=(0, 0, 0.175), seg=12, ripple=lambda a, h: 1 + 0.25 * math.sin(a * 6))
    return join([cone, puff], "phat")


def bow_tie():
    def wing(s):
        return grid("bt", 8, 8, lambda u, v: (s * (0.006 + 0.052 * u), 0.008 * math.sin(v * math.pi) * (0.4 + u) - 0.004, (v - 0.5) * (0.018 + 0.036 * u ** 0.7)), "ribbon.ivory", "moving", smooth=80)
    knot = box("bt", (-0.009, -0.008, -0.011), (0.009, 0.010, 0.011), "ribbon.ivory", "moving", 0.004)
    return join([wing(1), wing(-1), knot], "tie")


def pearls(radius=0.078, drop=0.05):
    """A string of pearls lying on a neck that is not there."""
    beads = []
    for i in range(34):
        a = TAU * i / 34
        front = max(0, math.sin(a))
        beads.append(lathe("pe", [(0, -0.0052), (0.0040, -0.0033), (0.0052, 0), (0.0040, 0.0033), (0, 0.0052)], "pearl", "moving",
                           loc=(math.cos(a) * radius, math.sin(a) * radius * (1.0 + 0.25 * front), -drop * front ** 1.5), seg=8, smooth=90))
    return join(beads, "pearls")


def tiara():
    parts = [tube("ti", [(math.cos(a) * 0.078, math.sin(a) * 0.088, 0) for a in [math.pi * i / 24 for i in range(25)]], 0.0028, "brass", "moving", 6)]
    for i in range(9):
        a = math.pi * (0.14 + 0.72 * i / 8)
        h = 0.016 + 0.034 * math.sin(math.pi * i / 8)
        x, y = math.cos(a) * 0.078, math.sin(a) * 0.088
        parts.append(tube("ti", [(x, y, 0), (x * 0.985, y * 0.985, h)], [0.0025, 0.0012], "brass", "moving", 5))
        parts.append(lathe("ti", [(0, -0.005), (0.0045, 0), (0, 0.007)], "pearl", "moving", loc=(x * 0.98, y * 0.98, h + 0.004), seg=6, smooth=0))
    return join(parts, "tiara")


# --- People ---------------------------------------------------------------------------


def turn(at, face):
    """Local axes: +y is forwards, +x is the person's right."""
    return Matrix.Translation((at[0], at[1], 0)) @ Matrix.Rotation(face, 4, "Z")


def bend(a, c, upper, lower, pole):
    """Where the elbow or knee goes, given both ends and a direction to point."""
    a, c = Vector(a), Vector(c)
    d = c - a
    reach = min(d.length, (upper + lower) * 0.998)
    c = a + d.normalized() * reach
    along = (upper ** 2 - lower ** 2 + reach ** 2) / (2 * reach)
    out = math.sqrt(max(upper ** 2 - along ** 2, 0))
    side = Vector(pole) - d.normalized() * Vector(pole).dot(d.normalized())
    return a + d.normalized() * along + side.normalized() * out, c


def person(name, at=(0, 0), face=0.0, kind="man", tall=1.0, lean=(0, 0), nod=(0, 0), hands=None, world_hands=None,
           poles=None, seated=None, stride=0.0):
    """Builds a guest. Hands are given either in the guest's own space or the room's."""
    m = turn(at, face)
    inverse = m.inverted()
    hands = {k: Vector(v) for k, v in (hands or {}).items()}
    for side, where in (world_hands or {}).items():
        hands[side] = inverse @ Vector(where)
    poles = poles or {}
    k = tall
    hip_z = (0.97 if not seated else seated["z"]) * k
    lx, ly = lean
    up = lambda x, y, z: Vector((x + lx * (z * k - hip_z), y + ly * (z * k - hip_z), z * k))  # noqa: E731
    lift = 0 if not seated else seated["z"] - 0.97
    pelvis, waist, chest = up(0, 0, 0.97 + lift), up(0, 0.005, 1.12 + lift), up(0, 0.012, 1.31 + lift)
    neck = up(0, 0.0, 1.50 + lift)
    head = neck + Vector((nod[0], 0.022 + nod[1], 0.155 * k))
    w = 0.185 if kind == "man" else 0.155
    if kind == "child":
        w = 0.15
    parts = [
        limb([pelvis, waist, chest], [(0.135, 0.105, 0.11), (0.115, 0.088, 0.11), (0.155, 0.108, 0.15)] if kind == "man"
             else [(0.13, 0.105, 0.10), (0.088, 0.074, 0.10), (0.125, 0.100, 0.12)]),
        limb([up(-w, 0, 1.445 + lift), up(0, 0, 1.465 + lift), up(w, 0, 1.445 + lift)], [0.058 * k, 0.062 * k, 0.058 * k] if kind == "man" else [0.043, 0.050, 0.043]),
        limb([neck - Vector((0, 0, 0.03)), head - Vector((0, 0.015, 0.05))], [0.050 * k, 0.045 * k]),
        limb([head], [(0.073, 0.090, 0.108)]),
        limb([head + Vector((0, 0.062, -0.052))], [(0.040, 0.034, 0.038)]),
        limb([head + Vector((0, 0.092, -0.012))], [(0.011, 0.016, 0.018)], seg=8),
    ]
    if kind == "woman":
        parts += [limb([head + Vector((0, -0.045, 0.012))], [(0.082, 0.075, 0.098)]), limb([head + Vector((0, -0.105, 0.05))], [(0.045, 0.042, 0.042)])]
        for s in (-1, 1):
            parts.append(limb([chest + Vector((s * 0.052, 0.075, -0.015))], [(0.052, 0.042, 0.050)]))
    elif kind == "man":
        parts.append(limb([head + Vector((0, -0.018, 0.030))], [(0.078, 0.090, 0.092)]))
    else:
        parts.append(limb([head + Vector((0, -0.02, 0.012))], [(0.088, 0.092, 0.105)]))

    reach = (0.29 * k, 0.27 * k)
    for s, side in ((-1, "left"), (1, "right")):
        shoulder = up(s * w, 0, 1.445 + lift)
        hand = hands.get(side, up(s * 0.27, 0.05, 0.86 + lift))
        elbow, hand = bend(shoulder, hand, *reach, poles.get(side, (s * 0.7, -0.5, -0.8)))
        r = (0.050, 0.040, 0.029) if kind == "man" else (0.036, 0.031, 0.022)
        parts.append(limb([shoulder, elbow, hand], [v * (k if kind != "child" else 1) for v in r]))
        palm = hand + (hand - elbow).normalized() * 0.055
        parts.append(limb([hand, palm], [r[2] * 1.05, (0.032, 0.026, 0.034)]))

    if kind == "woman":
        # A gown that swings with the dance.
        swing = Vector((lean[0] * -0.5 + stride * 0.25, -0.05 - abs(stride) * 0.05, 0))
        rings = []
        for i in range(12):
            t = i / 11
            z = waist.z * (1 - t) + 0.05 * t
            r = 0.100 + 0.30 * t ** 1.25 + (0.035 * math.sin(min(t / 0.25, 1) * math.pi / 2))
            rings.append((waist * (1 - t) + pelvis * 0 + Vector((waist.x, waist.y, 0)) * t + swing * t ** 1.5, r, z, t))
        import bmesh
        bm = bmesh.new()
        loops = []
        for c, r, z, t in rings:
            loop = []
            for j in range(48):
                a = TAU * j / 48
                rr = r * (1 + 0.10 * t * math.sin(a * 9 + 1.3 * t))
                loop.append(bm.verts.new((c.x + math.cos(a) * rr, c.y + math.sin(a) * rr, z)))
            loops.append(loop)
        for a, b in zip(loops, loops[1:]):
            for j in range(48):
                bm.faces.new((a[j], a[(j + 1) % 48], b[(j + 1) % 48], b[j]))
        bm.faces.new(loops[0])
        bm.faces.new(loops[-1])
        parts.append(bm)
    else:
        for s in (-1, 1):
            hip = pelvis + Vector((s * 0.085 * k, 0, -0.03))
            if seated:
                ankle = Vector((s * 0.12, seated["feet"], 0.09))
                pole = (0, 1, 0.8)
            else:
                ankle = Vector((s * 0.105 * k, -0.02 + s * stride, 0.09 + max(0, -s * stride) * 0.25))
                pole = (0, 1, 0)
            knee, ankle = bend(hip, ankle, 0.45 * k, 0.43 * k, pole)
            r = (0.085, 0.056, 0.042) if kind == "man" else (0.062, 0.046, 0.034)
            parts.append(limb([hip, knee, ankle], [v * k if kind == "man" else v for v in r]))
            parts.append(limb([ankle + Vector((0, 0.0, -0.045)), ankle + Vector((0, 0.13 * k, -0.062))], [0.040, (0.040, 0.05, 0.026)]))
        if kind == "man" and not seated:
            for s in (-1, 1):
                parts.append(limb([waist + Vector((s * 0.07, -0.075, -0.05)), pelvis + Vector((s * 0.085, -0.125, -0.22)), pelvis + Vector((s * 0.09, -0.15 - abs(stride) * 0.2, -0.46))],
                                  [(0.055, 0.022, 0.05), (0.050, 0.018, 0.05), (0.036, 0.014, 0.05)]))
    body = melt(name, parts, "ghost", "moving", voxel=0.017, smooth=5, faces=5200)
    body.data.transform(m)
    return {"m": m, "head": m @ head, "neck": m @ (neck + Vector((0, 0.0, 0.028))), "face": face, "body": body}


def wear(thing, guest, offset=(0, 0, 0), tilt=(0, 0, 0)):
    """Puts a prop on a guest's head or neck."""
    anchor = guest["head"] if thing.name.startswith(("hat", "phat", "tiara")) else guest["neck"]
    lift = {"hat": 0.052, "pha": 0.082, "tia": 0.068, "tie": -0.018, "pea": -0.030}[thing.name[:3]]
    forward = {"hat": -0.01, "pha": 0.0, "tia": -0.012, "tie": 0.072, "pea": 0.0}[thing.name[:3]]
    local = Vector((offset[0], offset[1] + forward, offset[2] + lift))
    world = anchor + Matrix.Rotation(guest["face"], 3, "Z") @ local
    place(thing, (0, 0, 0), tilt)
    return place(thing, world, (0, 0, guest["face"]))


def guests():
    half = math.pi / 2
    # The dancers. The browser turns them around the rug.
    man = person("w1", (0.05, -0.19), 0, "man", 1.03, lean=(0.03, -0.05), nod=(0.02, 0.0), stride=0.16,
                 world_hands={"left": (-0.60, 0.03, 1.46), "right": (0.13, 0.27, 1.27)}, poles={"left": (-0.5, -0.2, -0.8), "right": (0.9, 0.0, -0.3)})
    woman = person("w2", (-0.05, 0.20), math.pi, "woman", 0.97, lean=(0.05, -0.14), nod=(0.03, -0.03), stride=0.3,
                   world_hands={"right": (-0.60, 0.05, 1.46), "left": (0.24, -0.10, 1.46)}, poles={"left": (-0.9, 0, 0.1), "right": (0.5, -0.2, -0.8)})
    join([wear(bow_tie(), man), wear(pearls(), woman), wear(tiara(), woman, tilt=(-0.15, 0, 0))], "props_waltz")
    join([man["body"], woman["body"]], "ghost_waltz")

    # He holds the bottle over the tower.
    pour = person("ghost_pour", (-1.60, 2.36), half + 0.33, "man", 1.04, lean=(0.0, 0.05), world_hands={"right": (-2.10, 2.545, 1.77), "left": (-1.46, 2.14, 1.10)},
                  poles={"right": (0.8, 0, -0.6), "left": (-0.4, -1, 0)})
    join([wear(top_hat(), pour, tilt=(0.10, 0.06, 0)), wear(bow_tie(), pour)], "props_pour")

    # Two glasses that met a second ago.
    a = person("t1", (2.05, 3.10), -half - 0.45, "man", 1.0, lean=(0, 0.04), world_hands={"right": (2.47, 2.90, 1.44), "left": (1.98, 2.86, 1.05)})
    b = person("t2", (2.98, 2.62), half - 0.48, "woman", 0.98, lean=(0, 0.03), world_hands={"right": (2.60, 2.84, 1.43), "left": (3.22, 2.66, 1.02)})
    join([wear(top_hat(), a, tilt=(-0.10, -0.10, 0)), wear(bow_tie(), a), wear(pearls(0.070), b)], "props_toast")
    join([a["body"], b["body"]], "ghost_toast")

    # A child with a ribbon, and a cat that has seen the ribbon.
    child = person("ghost_child", (0.98, 2.42), -half - 0.75, "child", 0.66, lean=(0.02, 0.04), nod=(0, -0.01), world_hands={"right": (1.24, 2.10, 1.17), "left": (0.86, 2.18, 0.72)})
    wear(party_hat(), child, tilt=(-0.12, 0.10, 0)).name = "props_child"

    # Someone in the armchair, who has just knocked a glass off the table.
    chair = person("ghost_chair", (-2.95, 1.44), math.radians(118), "man", 0.98, lean=(0.05, -0.18), nod=(0.02, 0.05), seated={"z": 0.60, "feet": 0.52},
                   world_hands={"right": (-3.26, 1.72, 0.80), "left": (-3.12, 0.92, 0.72)}, poles={"left": (-0.6, -0.4, -0.5)})
    join([wear(party_hat(), chair, tilt=(-0.10, -0.22, 0)), wear(bow_tie(), chair)], "props_chair")

    # Two people on the balcony with other things on their minds.
    c = person("k1", (0.62, 6.38), -half, "man", 1.04, lean=(0, 0.08), nod=(0.03, 0.045), world_hands={"right": (1.02, 6.22, 1.20), "left": (0.98, 6.62, 1.28)}, poles={"left": (-0.9, 0, -0.2), "right": (0.9, 0, -0.3)})
    d = person("k2", (0.985, 6.40), half, "woman", 0.98, lean=(0, 0.05), nod=(0.02, 0.035), world_hands={"right": (0.60, 6.60, 1.52), "left": (0.58, 6.24, 1.52)}, poles={"left": (-0.7, 0, 0.1), "right": (0.7, 0, 0.1)})
    join([wear(top_hat(), c, tilt=(0.16, 0.05, 0)), wear(tiara(), d)], "props_kiss")
    join([c["body"], d["body"]], "ghost_kiss")


# --- The cat -----------------------------------------------------------------------------


def cat():
    """Black, of course. Forwards is +x. The head is separate, because it watches you."""
    leap = [
        limb([(-0.17, 0, 0.01), (-0.06, 0, 0.02), (0.06, 0, 0.012), (0.155, 0, 0.03)], [(0.082, 0.066, 0.074), (0.085, 0.063, 0.066), (0.082, 0.062, 0.068), (0.070, 0.056, 0.068)], 18),
        limb([(0.16, 0, 0.045), (0.205, 0, 0.085)], [0.054, 0.046], 16),
        limb([(-0.23, 0, 0.03), (-0.30, 0.01, 0.075), (-0.37, 0.03, 0.150), (-0.40, 0.045, 0.235), (-0.385, 0.05, 0.31), (-0.345, 0.05, 0.36)], [0.022, 0.018, 0.0165, 0.0155, 0.015, 0.012], 10),
    ]
    for s in (-1, 1):
        up = 0.03 * s
        leap.append(limb([(0.14, s * 0.040, 0.0), (0.225, s * 0.045, -0.040 + up), (0.325, s * 0.040, 0.010 + up), (0.375, s * 0.038, 0.030 + up)], [0.036, 0.024, 0.0175, 0.021], 12))
        leap.append(limb([(-0.17, s * 0.042, -0.01), (-0.235, s * 0.050, -0.075), (-0.335, s * 0.047, -0.065 + up), (-0.425, s * 0.044, -0.125 + up), (-0.462, s * 0.044, -0.128 + up)], [0.054, 0.036, 0.021, 0.0165, 0.019], 12))
    melt("cat_leap", leap, "fur", "moving", voxel=0.0075, smooth=5, faces=5600)

    sit = [
        limb([(-0.085, 0, 0.085), (-0.03, 0, 0.13), (0.045, 0, 0.215), (0.070, 0, 0.270)], [(0.098, 0.085, 0.085), (0.088, 0.072, 0.09), (0.066, 0.058, 0.072), (0.052, 0.048, 0.05)], 18),
        limb([(0.070, 0, 0.275), (0.088, 0, 0.318)], [0.049, 0.042], 14),
        limb([(-0.17, 0, 0.026), (-0.20, 0.07, 0.022), (-0.15, 0.135, 0.020), (-0.05, 0.150, 0.020), (0.04, 0.130, 0.020), (0.085, 0.10, 0.020)], [0.024, 0.021, 0.019, 0.018, 0.017, 0.014], 10),
    ]
    for s in (-1, 1):
        sit.append(limb([(0.070, s * 0.034, 0.20), (0.085, s * 0.034, 0.10), (0.092, s * 0.032, 0.022), (0.118, s * 0.032, 0.016)], [0.034, 0.021, 0.0175, 0.018], 12))
        sit.append(limb([(-0.075, s * 0.062, 0.085), (0.005, s * 0.078, 0.075), (-0.025, s * 0.080, 0.024), (0.045, s * 0.076, 0.017)], [0.062, 0.040, 0.022, 0.019], 12))
    melt("cat_sit", sit, "fur", "moving", voxel=0.0075, smooth=5, faces=5600)

    # Neck joint at the origin.
    head = [
        limb([(0.022, 0, 0.018)], [(0.060, 0.061, 0.052)], 20),
        limb([(0.066, 0, 0.000)], [(0.027, 0.032, 0.022)], 14),
        limb([(0.060, 0, -0.018)], [(0.022, 0.022, 0.012)], 12),
        limb([(-0.03, 0, -0.012)], [(0.045, 0.046, 0.044)], 14),
    ]
    for s in (-1, 1):
        head.append(limb([(0.004, s * 0.031, 0.048), (0.000, s * 0.040, 0.085), (-0.003, s * 0.047, 0.118)], [0.027, 0.016, 0.0035], 12))
        head.append(limb([(0.030, s * 0.038, 0.002)], [(0.030, 0.026, 0.026)], 12))
    melt("cat_head", head, "fur", "moving", voxel=0.0052, smooth=4, faces=5200)
    whiskers = []
    for s in (-1, 1):
        for i in range(4):
            a = -0.25 + i * 0.17
            whiskers.append(tube("wh", [(0.078, s * 0.018, -0.004 + i * 0.003), (0.082, s * 0.060, 0.006 * i + a * 0.02), (0.066, s * 0.112, a * 0.09)], [0.0007, 0.0006, 0.0002], "whisker", "moving", 4))
    join(whiskers, "cat_whiskers")
    lathe("cat_nose", [(0, 0.004), (0.005, 0.0025), (0.0062, 0), (0, -0.003)], "bakelite", "moving", loc=(0.0925, 0, 0.0075), rot=(0, math.pi / 2, 0), seg=10)
    lathe("cat_eye", [(0, 0.0125), (0.006, 0.0110), (0.0105, 0.0068), (0.0125, 0)], "eye", "moving", seg=20, smooth=90, rot=(0, math.pi / 2, 0))
    ring = [(math.cos(TAU * i / 28) * 0.049, math.sin(TAU * i / 28) * 0.049, 0) for i in range(28)]
    bell = lathe("bell", [(0, -0.010), (0.008, -0.006), (0.010, 0), (0.008, 0.006), (0, 0.010)], "brass", "moving", loc=(0.054, 0, -0.012), seg=14)
    join([tube("collar", ring, 0.0052, "ribbon.red", "moving", 8, closed=True), bell], "cat_collar")


# --- A small accident ------------------------------------------------------------------------


def spill():
    """Champagne leaving a falling glass. The rim is at the origin, flying towards +x."""
    parts = [
        limb([(-0.045, 0, 0.0), (0.0, 0, 0.004), (0.05, 0.004, 0.018), (0.10, 0.012, 0.020), (0.145, 0.018, 0.006)], [(0.024, 0.036, 0.018), (0.018, 0.036, 0.012), (0.014, 0.026, 0.009), 0.011, 0.013], 14),
        limb([(0.0, 0.02, 0.0), (0.045, 0.040, -0.012), (0.085, 0.052, -0.040)], [0.012, 0.0075, 0.010], 12),
        limb([(0.01, -0.02, 0.004), (0.06, -0.038, 0.022), (0.100, -0.050, 0.030), (0.128, -0.056, 0.026)], [0.012, 0.0070, 0.0052, 0.0088], 12),
        limb([(0.03, 0.0, 0.01), (0.075, -0.012, 0.050), (0.092, -0.014, 0.072)], [0.010, 0.0058, 0.0082], 12),
    ]
    for x, y, z, r in ((0.182, 0.026, -0.006, 0.0095), (0.215, 0.030, -0.030, 0.006), (0.118, 0.066, -0.066, 0.007), (0.160, -0.066, 0.020, 0.0062), (0.106, -0.018, 0.098, 0.0056), (0.185, -0.04, 0.030, 0.0042), (0.250, 0.022, -0.050, 0.0042), (0.150, 0.05, 0.03, 0.0040)):
        parts.append(limb([(x, y, z)], [(r * 1.15, r, r)], 12))
    melt("spill", parts, "champagne", "moving", voxel=0.0034, smooth=4, faces=5000)


def build():
    coupe()
    bottle()
    guests()
    cat()
    spill()
