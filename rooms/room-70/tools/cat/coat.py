"""What grows where on the cat: fur length, combing direction, colour, wetness and bone weights.

All functions take skin points in the space of the part and return one value (or vector) per point.
Colours are linear albedo.
"""
import numpy as np

import head as H
import paw as P
from body import HEAD_CENTRE, TAIL, neck, tail, torso
from sdf import gradient, mix, polyline, smoothstep, unit, vec

BLACK = vec(0.0036, 0.0034, 0.0036)
WHITE = vec(0.25, 0.228, 0.20)
NOSE = vec(0.0125, 0.0090, 0.0088)
EYELINER = vec(0.0042, 0.0034, 0.0034)
EAR_SKIN = vec(0.040, 0.019, 0.016)
PAD_PINK = vec(0.36, 0.115, 0.105)

BONES = ["body", "head", "earLeft", "earRight", "muzzle", "tail1", "tail2", "tail3", "tail4", "tail5"]
PAW_BONES = ["hand", "toe1", "toe2", "toe3", "toe4", "forearm", "upperArm"]


def ripple(p, scale, seed):
    """Cheap smooth noise (sum of sines), about -1..1; breaks up borders between colours."""
    rng = np.random.default_rng(seed)
    total = np.zeros(len(p), np.float32)
    for _ in range(7):
        k = rng.normal(size=3) * scale
        total += np.sin(p @ k.astype(np.float32) + rng.uniform(0, 6.28))
    return total / 3.5


def blend(base, value, mask):
    mask = mask[:, None] if np.ndim(base) > 1 or np.ndim(value) > 1 or np.shape(value) == (3,) else mask
    return base + (np.asarray(value, np.float32) - base) * mask


# --- head, body and tail ----------------------------------------------------------------------------

class CatCoat:
    def __init__(self, p):
        self.p = p
        self.h = h = p - HEAD_CENTRE
        self.side = np.where(h[:, 0] < 0, -1.0, 1.0).astype(np.float32)
        self.e = H.to_eye(h)
        self.ear = H.to_ear(h)
        self.ear_t = np.clip(self.ear[:, 1] / H.EAR_LENGTH, 0, 1)
        skull = H.skull_and_face(h)[0]
        # Compare the distances to head and body to know what a point belongs to.
        self.headness = smoothstep(-1.6, 1.8, np.minimum(torso(p), neck(p)) - np.minimum(skull, H.ear(h)))
        self.is_ear = smoothstep(0.15, 0.7, skull) * smoothstep(0.2, 1.0, self.ear[:, 1]) * self.headness
        # Inside of the ear: the bare, hollow side that looks out of the opening.
        self.in_ear = self.is_ear * smoothstep(0.1, 0.45, self._ear_facing())
        self.tail_d, self.tail_t = tail(p)
        self.is_tail = smoothstep(1.2, 0.3, self.tail_d) * smoothstep(0.0, 0.8, torso(p) - self.tail_d)
        lips, split = H.mouth_distance(h)
        front = smoothstep(2.5, 4.0, h[:, 2])
        self.lips = (1 - smoothstep(0.10, 0.34, lips)) * front
        self.split = (1 - smoothstep(0.08, 0.28, split)) * front
        self.leather = 1 - smoothstep(-0.03, 0.06, H.nose_leather(h))
        r = np.linalg.norm(self.e, axis=1) / H.EYE_RADIUS
        a = H.lid_angle(self.e)
        low, high = H.lid_edges(self.e)
        to_edge = np.where(a > (low + high) / 2, a - high, low - a) * H.EYE_RADIUS
        on_lid = (1 - smoothstep(1.12, 1.4, r)) * smoothstep(0.5, 1.0, self.e[:, 2]) * (np.abs(self.e[:, 0]) < H.EYE_RADIUS * 1.05)
        self.lid_edge = on_lid * (1 - smoothstep(0.03, 0.12, to_edge))
        self.near_eye = 1 - smoothstep(1.15, 1.9, r)
        duct = np.array([(-1.55, -0.1, 1.1), (-2.05, -0.42, 1.42), (-2.3, -0.95, 1.8)], np.float32)
        self.duct = 1 - smoothstep(0.06, 0.26, polyline(self.e, duct)[0])

    def _ear_facing(self):
        """Positive on the hollow side of the ear, from the gradient of the ear itself."""
        n = gradient(H.ear, self.h, 0.03)
        n[:, 0] *= self.side
        return n @ H.EAR_AXES[:, 2]

    def fur_length(self):
        h, y, z = self.h, self.h[:, 1], self.h[:, 2]
        x = np.abs(h[:, 0])
        back = smoothstep(5.0, -3.0, z)
        face = mix(0.42, 1.0, back)
        cheek = smoothstep(3.6, 6.2, x) * smoothstep(3.6, -0.5, y) * smoothstep(5.0, 1.6, z)
        face = mix(face, 2.3, cheek * 0.95)
        face = mix(face, 1.35, smoothstep(-3.6, -5.6, y) * smoothstep(5.4, 2.5, z))  # throat
        bridge = np.exp(-((x / 1.5) ** 2)) * smoothstep(3.6, 5.2, z) * smoothstep(1.6, -0.4, y)
        face = mix(face, 0.24, bridge)
        face = mix(face, 0.33, self.near_eye * 0.8)
        face = np.where(z > 5.0, np.minimum(face, 0.34), face)
        face = mix(face, mix(0.3, 0.16, self.ear_t), self.is_ear)
        face = mix(face, 0.05, self.in_ear)

        p = self.p
        body = mix(1.35, 1.75, smoothstep(-1.0, -7.0, p[:, 1]))
        ruff = np.exp(-(((p - vec(3.2, -5.5, -76)) / vec(7.5, 5.0, 6.5)) ** 2).sum(1))
        body = mix(body, 2.5, ruff)
        folded_paw = np.exp(-(((p - vec(-1.2, -10.3, -75.5)) / vec(2.6, 2.2, 3.2)) ** 2).sum(1) * 1.5)
        body = mix(body, 0.5, folded_paw)
        body = mix(body, mix(1.5, 1.9, self.tail_t), self.is_tail)

        length = mix(body, face, self.headness)
        bare = np.maximum.reduce([self.leather, self.lid_edge, self.lips * 0.9, self.duct * 0.8, self.split * 0.7])
        return length * (1 - bare)

    def comb(self, normal):
        h = self.h
        x = np.abs(h[:, 0])
        flow = unit(h - vec(0, -2.0, 6.6))  # away from the nose
        cheek = smoothstep(3.0, 6.0, x) * smoothstep(3.5, -1.0, h[:, 1])
        flow = flow + cheek[:, None] * np.stack([0.35 * self.side, np.full(len(h), -0.85), np.full(len(h), -0.1)], 1)
        up = H.EAR_AXES[:, 1] * np.stack([self.side, np.ones(len(h)), np.ones(len(h))], 1)
        outward = H.EAR_AXES[:, 0] * np.stack([self.side, np.ones(len(h)), np.ones(len(h))], 1)
        flow = blend(flow, up * 1.2 + outward * 0.25, self.is_ear)
        # Round the eyes the fur leaves the lids and turns towards the ears.
        away = self.e * vec(1, 1, 0) @ H.EYE_AXES.T
        away[:, 0] *= self.side
        flow = flow + (self.near_eye * 0.22)[:, None] * unit(away)

        p = self.p
        front = smoothstep(-86, -77, p[:, 2])[:, None]
        trunk = vec(0, -0.35, -1.0) * (1 - front) + vec(0, -1.0, 0.12) * front
        trunk = trunk + np.stack([(p[:, 0] - 3.6) * 0.05, np.zeros(len(p)), np.zeros(len(p))], 1)
        along = unit(np.gradient(TAIL, axis=0))
        nearest = np.clip((self.tail_t * (len(TAIL) - 1)).round().astype(int), 0, len(TAIL) - 1)
        trunk = blend(trunk, along[nearest], self.is_tail)

        flow = blend(trunk, flow, self.headness)
        return unit(flow - normal * (flow * normal).sum(1, keepdims=True))

    def colour(self):
        p = self.p
        c = np.tile(BLACK, (len(p), 1))
        c *= (1 + 0.16 * ripple(p, 0.35, 1))[:, None]
        # The bib: a small white locket with a ragged edge.
        q = (p - vec(3.0, -6.0, -75.4)) / vec(1.9, 2.5, 5.0)
        bib = smoothstep(1.12, 0.86, np.sqrt((q**2).sum(1)) + 0.2 * ripple(p, 1.3, 2)) * (1 - self.headness)
        c = blend(c, WHITE, bib)
        c = blend(c, BLACK * 0.6, self.is_ear)
        c = blend(c, EAR_SKIN, self.in_ear * smoothstep(0.98, 0.7, self.ear_t))
        c = blend(c, EYELINER, np.maximum(self.lid_edge, self.duct))
        c = blend(c, EYELINER, np.maximum(self.lips, self.split) * 0.8)
        return blend(c, NOSE, self.leather)

    def wetness(self):
        return np.maximum.reduce([self.leather, 0.26 * self.lid_edge, 0.16 * self.duct, 0.3 * self.lips, 0.2 * self.in_ear])

    def lid(self):
        return H.lid_weight(self.e) * self.headness

    def breath(self):
        """How far the skin moves out with each breath."""
        q = (self.p - vec(4.5, -3.5, -96)) / vec(17, 11, 19)
        return np.clip(1.25 - (q**2).sum(1), 0, 1) * (1 - self.headness) * (1 - self.is_tail)

    def bones(self):
        """Two bones per point and the weight of the second one."""
        n = len(self.p)
        a, b, w = np.zeros(n, int), np.full(n, BONES.index("head")), self.headness.copy()
        ear_w = smoothstep(-0.4, 1.6, self.ear[:, 1]) * smoothstep(-0.3, 0.5, H.skull_and_face(self.h)[0])
        muzzle_w = np.exp(-(((self.h - vec(0, -3.0, 6.2)) / vec(2.6, 1.9, 2.4)) ** 2).sum(1))
        for bone, weight in (("earLeft", ear_w * (self.side < 0)), ("earRight", ear_w * (self.side > 0)), ("muzzle", muzzle_w)):
            hit = (weight > 0.02) & (self.headness > 0.98)
            a[hit], b[hit], w[hit] = BONES.index("head"), BONES.index(bone), weight[hit]
        on_tail = self.is_tail > 0.3
        first = BONES.index("tail1")
        s = np.clip(self.tail_t * 5.5 - 1.0, -1, 3.999)
        i = np.floor(s).astype(int)
        a[on_tail] = np.where(i < 0, 0, first + i)[on_tail]
        b[on_tail] = (first + i + 1)[on_tail]
        w[on_tail] = (s - i)[on_tail]
        return a, b, w


# --- front leg ---------------------------------------------------------------------------------------

class PawCoat:
    def __init__(self, p):
        self.p = p
        d = P.pads(p)
        self.pad = 1 - smoothstep(0.02, 0.10, d)
        self.between = (1 - smoothstep(0.1, 0.9, d)) * (1 - self.pad)
        toes = np.stack([np.linalg.norm((p - vec(x, y, -1.5)) / vec(1, 1.2, 1.4), axis=1) for x, y, _, _ in P.TOES], 1)
        self.toe = toes.argmin(1)

    def fur_length(self):
        y = self.p[:, 1]
        length = mix(0.62, 1.0, smoothstep(-3, -14, y))
        length = mix(length, 1.5, smoothstep(-16, -30, y))
        length = mix(length, 0.95, self.between * 0.8)
        length = np.where(y > 3.5, np.minimum(length, 0.7), length)
        return length * (1 - self.pad)

    def comb(self, normal):
        x, y = self.p[:, 0], self.p[:, 1]
        flow = np.stack([x * 0.06 * smoothstep(-4, 2, y), np.ones(len(x)), np.zeros(len(x))], 1)
        palm = (self.between * smoothstep(-2.6, -1.2, self.p[:, 2]))[:, None]
        flow = flow + palm * vec(0, 0.2, 0.9)
        return unit(flow - normal * (flow * normal).sum(1, keepdims=True))

    def colour(self):
        p = self.p
        sock = smoothstep(-11.6, -10.2, p[:, 1] + 1.1 * ripple(p, 0.9, 5))
        c = blend(np.tile(BLACK, (len(p), 1)), WHITE, sock)
        c = blend(c, WHITE * vec(0.8, 0.62, 0.55), self.between * 0.5)
        pink = PAD_PINK * (1 + 0.08 * ripple(p, 2.2, 8))[:, None]
        return blend(c, pink, self.pad)

    def wetness(self):
        return 0.5 * self.pad

    def lid(self):
        return np.zeros(len(self.p), np.float32)

    def breath(self):
        return np.zeros(len(self.p), np.float32)

    def bones(self):
        p, y = self.p, self.p[:, 1]
        hand, forearm, upper = (PAW_BONES.index(n) for n in ("hand", "forearm", "upperArm"))
        x0 = np.array([t[0] for t in P.TOES], np.float32)[self.toe]
        y0 = np.array([t[1] for t in P.TOES], np.float32)[self.toe]
        root = np.stack([x0 * 0.45, y0 * 0.25 - 0.6], 1)
        axis = np.stack([x0, y0], 1) - root
        along = ((p[:, :2] - root) * axis).sum(1) / (axis**2).sum(1)
        a, b = np.full(len(p), hand), 1 + self.toe
        w = smoothstep(0.25, 0.8, along) * smoothstep(-0.8, 0.6, y)
        arm = y < P.WRIST_Y + 3.0
        a[arm], b[arm], w[arm] = hand, forearm, smoothstep(P.WRIST_Y + 3.0, P.WRIST_Y - 2.5, y)[arm]
        up = y < P.ELBOW_Y + 4.0
        a[up], b[up], w[up] = forearm, upper, smoothstep(P.ELBOW_Y + 4.0, P.ELBOW_Y - 4.0, y)[up]
        return a, b, w
