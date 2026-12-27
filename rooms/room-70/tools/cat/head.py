"""Mitzi's head as a signed distance field.

Head space: origin in the middle of the skull, x to the guest's right, y up, z towards the guest.
One unit is one world metre; the head is about 16 wide including the fur. The surface built here
is the skin, the fur adds 0.3 (face) to 1.8 (cheeks).
"""
import numpy as np

from sdf import capsule, carve, catmull_rom, ellipsoid, mix, polyline, smax, smin, smoothstep, unit, vec

# --- eyes ----------------------------------------------------------------------------------------
# An eye frame has x to the outer corner, y up, z along the resting line of sight. The lids open
# around the line through both corners, which lies EYE_CORNER_Z in front of the centre of the eye.
# "Lid angle" below means the angle of a plane through that line: 0 looks straight ahead.
EYE_CENTRE = vec(3.05, 0.35, 3.75)  # of the eye at +x
EYE_RADIUS = 1.9
EYE_CORNER_Z = 0.42 * EYE_RADIUS
EYE_YAW, EYE_SLANT = np.radians(13), np.radians(19)
LID_RADIUS = EYE_RADIUS * 1.085
LID_REST = np.radians(np.array([-28.0, 34.0]))  # lower and upper lid as modelled: half open
LID_SHUT = np.radians(-11.5)  # where they meet


def eye_axes():
    """Columns: outer-corner axis, up axis and line of sight of the eye at +x."""
    z = vec(np.sin(EYE_YAW), 0.02, np.cos(EYE_YAW))
    z = unit(z)
    x = unit(np.cross(vec(0, 1, 0), z))
    y = np.cross(z, x)
    c, s = np.cos(EYE_SLANT), np.sin(EYE_SLANT)
    return np.stack([c * x + s * y, -s * x + c * y, z], axis=1).astype(np.float32)


EYE_AXES = eye_axes()


def to_eye(p):
    """Head space to the space of the eye on the same side; both eyes share one frame by mirroring."""
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return (q - EYE_CENTRE) @ EYE_AXES


def lid_angle(e):
    return np.arctan2(e[:, 1], e[:, 2] - EYE_CORNER_Z)


def lid_reach(e, skew=0.0):
    """1 at the widest point of the opening, 0 at the corners: how far a lid parts there."""
    u = np.clip(e[:, 0] / (0.90 * EYE_RADIUS), -1, 1)
    u = u - skew * (1 - u * u)
    return np.maximum(1 - u * u, 0) ** 0.42


UPPER_SKEW = 0.24  # the upper lid is highest towards the outer corner: awake, not worried


def lid_edges(e, lower=LID_REST[0], upper=LID_REST[1]):
    """Lid angles of both edges at the sideways position of each point."""
    return LID_SHUT + (lower - LID_SHUT) * lid_reach(e), LID_SHUT + (upper - LID_SHUT) * lid_reach(e, UPPER_SKEW)


def lid_weight(e):
    """How far a point follows its lid: 1 at the edge, 0 at the rim of the socket. Upper lid > 0, lower < 0."""
    a, r, x = lid_angle(e), np.linalg.norm(e, axis=1) / EYE_RADIUS, np.abs(e[:, 0]) / EYE_RADIUS
    near = (1 - smoothstep(1.16, 1.6, r)) * smoothstep(-0.2, 0.25, e[:, 2] - EYE_CORNER_Z * 0.55)
    low, high = lid_edges(e)
    upper = 1 - np.clip((a - high - 0.05) / (np.radians(122) - high - 0.05), 0, 1) ** 1.2
    lower = 1 - np.clip((low - 0.05 - a) / (low - 0.05 - np.radians(-88)), 0, 1) ** 1.3
    # Along the edge a point moves exactly as far as the opening is wide there; further away the skin just follows softly.
    soft = 1 - smoothstep(0.45, 1.15, x)
    upper = upper * mix(soft, lid_reach(e, UPPER_SKEW), upper**5)
    lower = lower * mix(soft, lid_reach(e), lower**5)
    return near * np.where(a > (low + high) / 2, upper, -lower)


def pose_lids(e, weight, upper, lower):
    """Turn points around the line through the eye corners so that the edges reach the given angles.

    The distance to the centre of the eye and the sideways position stay, so lids glide over the ball.
    The vertex shader does the same (see lib/room/cat/skin.glsl.ts).
    """
    a = lid_angle(e) + np.where(weight > 0, weight * (upper - LID_REST[1]), -weight * (lower - LID_REST[0]))
    k = EYE_CORNER_Z * np.cos(a)
    s = -k + np.sqrt(np.maximum(k * k - (EYE_CORNER_Z**2 + e[:, 0] ** 2 - (e * e).sum(1)), 0))
    return np.where(weight[:, None] == 0, e, np.stack([e[:, 0], s * np.sin(a), EYE_CORNER_Z + s * np.cos(a)], 1))


# --- ears ----------------------------------------------------------------------------------------
EAR_BASE, EAR_TIP = vec(4.35, 3.6, -0.7), vec(7.1, 10.3, -0.3)
EAR_LENGTH = float(np.linalg.norm(EAR_TIP - EAR_BASE))


def ear_axes():
    """Columns: sideways, up along the ear, out of the opening."""
    up = unit(EAR_TIP - EAR_BASE)
    out = vec(0.5, 0.0, 0.87)
    out = unit(out - up * (out @ up))
    return np.stack([np.cross(up, out), up, out], axis=1).astype(np.float32)


EAR_AXES = ear_axes()


def to_ear(p):
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return (q - EAR_BASE) @ EAR_AXES


def ear(p):
    q = to_ear(p)
    t = np.clip(q[:, 1] / EAR_LENGTH, -0.4, 0.999)
    taper = np.clip(1 - np.maximum(t, 0), 1e-3, 1)
    below = np.clip(-q[:, 1] / 2.0, 0, 1)  # the root narrows and sinks into the head
    # Convex sides that close in a soft tip; the inner side is straighter than the outer one.
    half = 3.15 * taper ** 0.74 * (1 + 0.1 * np.sin(np.pi * np.clip(t, 0, 1))) * (1 - 0.45 * below)
    depth = (2.2 * taper ** 0.8 + 0.12) * (1 - 0.3 * below)
    qz = q[:, 2] + 0.35 * (q[:, 1] / EAR_LENGTH) ** 2  # tip leans back a little

    def cone(shrink):
        a, b = np.maximum(half - shrink, 0.03), np.maximum(depth - shrink, 0.03)
        return (np.sqrt((q[:, 0] / a) ** 2 + (qz / b) ** 2) - 1) * np.minimum(a, b)

    wall = 0.17 + 0.3 * np.clip(1 - t * 2.2, 0, 1)
    rim = 0.55 * depth + 0.25 * np.cos(q[:, 0] / np.maximum(half, 0.1) * 1.6)
    shell = smax(np.abs(cone(0.0) + wall) - wall, qz - rim * 0.55, 0.16)
    # Fleshy bowl at the root so that the opening does not look into the skull.
    bowl = ellipsoid(q, (0, -0.2, -0.5), (2.4, 1.25, 1.7))
    shell = smin(shell, bowl, 0.6)
    # The small double fold ("Henry's pocket") low on the outer edge.
    pocket = capsule(q, (half.max() * 0.86, 0.9, 0.1), (half.max() * 0.86, 2.0, -0.1), 0.2)
    shell = smin(shell, pocket, 0.25)
    return smax(np.maximum(shell, q[:, 1] - EAR_LENGTH), -1.6 - q[:, 1], 0.8)


# --- face ----------------------------------------------------------------------------------------
NOSE_TIP = vec(0, -2.1, 7.35)
MOUTH_FRONT = [(0, -3.66), (0.5, -4.1), (1.3, -4.42), (2.2, -4.34), (2.85, -4.0), (3.3, -3.55)]  # x, y seen from the front
PHILTRUM_FRONT = [(0, -2.8), (0, -3.2), (0, -3.66)]


def nose_leather(p):
    """Signed, about in units: negative on the bare skin of the nose (a rounded triangle)."""
    x, y = np.abs(p[:, 0]), p[:, 1]
    half = 0.90 * np.clip((y + 3.1) / 1.15, 0, 1) ** 0.8
    top = y - (-1.72 + 0.1 * np.cos(np.minimum(x, 1.2) * 4.0) - 0.32 * smoothstep(0.55, 1.1, x))
    front = 6.2 - p[:, 2]
    return np.maximum.reduce([x - half, top, front, -3.15 - y])


def skull_and_face(p):
    q = p.copy()
    q[:, 0] = np.sqrt(q[:, 0] ** 2 + 0.02)  # soft mirror plane

    d = ellipsoid(q, (0, 0.9, -1.9), (5.8, 4.75, 5.9))  # cranium
    d = smin(d, ellipsoid(q, (1.2, 2.0, 1.4), (3.9, 2.9, 3.4)), 1.8)  # forehead
    d = smin(d, ellipsoid(q, (4.0, -0.9, 0.3), (3.15, 3.1, 3.7)), 1.8)  # cheekbones
    d = smin(d, ellipsoid(q, (3.0, -3.1, -0.1), (2.9, 2.3, 3.5)), 1.8)  # jowls
    d = smin(d, ellipsoid(q, (0, -3.6, 2.2), (2.7, 2.1, 4.0)), 1.6)  # jaw
    # The face plane that the eyes are set into: almost flush, not in deep sockets.
    d = smin(d, ellipsoid(q, (3.3, 0.5, 2.0), (3.2, 2.9, 2.9)), 1.6)
    # Bridge of the nose: wide between the eyes, slightly hollow at the stop, narrow at the leather.
    d = smin(d, capsule(q, (0, 2.0, 2.9), (0, 0.2, 4.35), 1.9, 1.45), 1.6)
    d = smin(d, capsule(q, (0, 0.3, 4.4), (0, -1.95, 6.65), 1.3, 0.9), 1.0)
    # Side planes of the muzzle flow into the cheeks under the eyes.
    d = smin(d, ellipsoid(q, (1.7, -2.4, 3.6), (2.3, 1.8, 2.7)), 1.4)

    # Whisker pads and chin.
    d = smin(d, ellipsoid(q, (1.38, -3.32, 5.75), (1.72, 1.24, 1.55)), 0.6)
    d = smin(d, ellipsoid(q, (0, -4.75, 4.95), (1.15, 0.72, 1.15)), 0.7)
    # Nose leather with wings.
    d = smin(d, ellipsoid(q, (0, -2.2, 6.74), (0.84, 0.66, 0.74)), 0.45)
    d = smin(d, ellipsoid(q, (0.54, -2.2, 6.72), (0.38, 0.38, 0.52)), 0.22)
    return d, q


def on_face(points, n):
    """Project a curve that was drawn in the front view onto the face, looking along -z."""
    curve = catmull_rom([(x, y, 0) for x, y in points], n)
    z = np.linspace(9, 0, 900, dtype=np.float32)
    for point in curve:
        ray = np.stack([np.full_like(z, point[0]), np.full_like(z, point[1]), z], 1)
        point[2] = z[np.argmax(skull_and_face(ray)[0] < 0)]
    return curve


MOUTH, PHILTRUM = on_face(MOUTH_FRONT, 28), on_face(PHILTRUM_FRONT, 8)


def mouth_distance(p):
    """Distances to the line between the lips and to the groove under the nose."""
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return polyline(q, MOUTH)[0], polyline(q, PHILTRUM)[0]


def head(p):
    d, q = skull_and_face(p)

    # Nostrils: commas that open to the side. Mouth and philtrum: soft engraved lines.
    nostril = capsule(q, (0.32, -2.48, 7.7), (0.86, -2.16, 7.2), 0.12, 0.17)
    d = carve(d, nostril, 0.16)
    lips, split = mouth_distance(p)
    d = carve(d, split - 0.09, 0.3)
    d = carve(d, lips - 0.13, 0.35)

    # Eye sockets, then lids as a skin around the eyeball that flows into the face.
    e = to_eye(p)
    d = carve(d, ellipsoid(e, (0, -0.1, 1.85), (1.85, 1.35, 1.0)), 0.9)
    lids = np.linalg.norm(e, axis=1) - LID_RADIUS
    d = smin(d, lids, 1.2)
    # Tear duct: a fine groove from the inner corner towards the nose.
    duct, _ = polyline(e, np.array([(-1.62, -0.05, 1.1), (-2.05, -0.42, 1.42), (-2.3, -0.95, 1.8)], np.float32))
    d = carve(d, duct - 0.02, 0.35)
    # Opening between the lids and the hollow for the eyeball.
    a = lid_angle(e)
    reach = np.hypot(e[:, 1], e[:, 2] - EYE_CORNER_Z)
    low, high = lid_edges(e)
    upper = reach * np.sin(np.clip(a - high, -1.5, 1.5))
    lower = reach * np.sin(np.clip(low - a, -1.5, 1.5))
    wedge = smax(np.maximum(upper, lower), EYE_CORNER_Z - e[:, 2], 0.05)
    wedge = np.maximum.reduce([wedge, np.abs(e[:, 0]) - 0.89 * EYE_RADIUS, np.linalg.norm(e, axis=1) - 1.4 * EYE_RADIUS])
    ball = np.linalg.norm(e, axis=1) - EYE_RADIUS * 1.012
    d = carve(d, wedge, 0.1)
    d = smax(d, -ball, 0.06)

    return smin(d, ear(p), 0.9)
