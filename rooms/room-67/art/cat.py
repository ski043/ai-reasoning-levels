"""The neighbour. Sculpted from signed distance functions; unit = one head width. Faces -Y, up is Z.
Writes public/room/cat.bin (position, normal, comb direction, colour + occlusion, fur length, skin weight) and cat.json."""
import sys, os, json
import numpy as np
from skimage.measure import marching_cubes
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'room')
V = lambda *a: np.array(a, np.float32)
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def rotx(p, a): c, s = np.cos(a), np.sin(a); return np.stack([p[..., 0], c * p[..., 1] + s * p[..., 2], -s * p[..., 1] + c * p[..., 2]], -1)
def rotz(p, a): c, s = np.cos(a), np.sin(a); return np.stack([c * p[..., 0] + s * p[..., 1], -s * p[..., 0] + c * p[..., 1], p[..., 2]], -1)
def roty(p, a): c, s = np.cos(a), np.sin(a); return np.stack([c * p[..., 0] - s * p[..., 2], p[..., 1], s * p[..., 0] + c * p[..., 2]], -1)
def ell(p, c, r): q = p - V(*c); r = V(*r); k0 = np.linalg.norm(q / r, axis=-1); k1 = np.linalg.norm(q / (r * r), axis=-1); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
def cap(p, a, b, ra, rb=None):
    rb = ra if rb is None else rb; a, b = V(*a), V(*b); ba = b - a; h = np.clip(((p - a) @ ba) / (ba @ ba), 0, 1); return np.linalg.norm(p - a - h[..., None] * ba, axis=-1) - (ra + (rb - ra) * h)
def sym(p): q = p.copy(); q[..., 0] = np.abs(q[..., 0]); return q
def fbm(p, f, seed=0):
    r = np.zeros(p.shape[:-1], np.float32); rng = np.random.default_rng(seed)
    for o in range(3):
        for _ in range(5): d = rng.normal(size=3); d /= np.linalg.norm(d); r += np.sin(p @ d.astype(np.float32) * f * 2 ** o + rng.random() * 6.28) * .2 / 2 ** o
    return r
EYE, ER = V(.2, -.325, .07), .13

def ear(q):
    e = roty(q - V(.3, .06, .28), .24); h = np.clip(e[..., 2] / .56, 0, 1); w = .235 * (1 - h) ** .8 + .012
    d = np.sqrt((e[..., 0] / 1.) ** 2 + (e[..., 1] / .62) ** 2) - w; d = np.maximum(d * .62, np.maximum(-e[..., 2] - .1, e[..., 2] - .56)); return d, e
def head(p):
    q = sym(p); d = ell(p, (0, .04, .02), (.485, .47, .43)); d = smin(d, ell(q, (.25, -.2, -.13), (.235, .24, .2)), .12)
    d = smin(d, ell(p, (0, -.26, .17), (.27, .22, .2)), .12)
    d = smin(d, cap(p, (0, -.36, .1), (0, -.53, -.075), .085, .07), .09)
    d = smin(d, ell(q, (.095, -.475, -.165), (.13, .125, .1)), .045); d = smin(d, ell(p, (0, -.44, -.275), (.105, .1, .075)), .05)
    d = smin(d, ell(p, (0, -.592, -.085), (.052, .035, .034)), .025)
    e, _ = ear(q); d = smin(d, e, .06); s = roty(q - V(.3, .06 - .1, .3), .24); h = np.clip(s[..., 2] / .5, 0, 1); inner = (np.sqrt(s[..., 0] ** 2 + (s[..., 1] / .8) ** 2) - (.17 * (1 - h) ** .8)) * .7; inner = np.maximum(inner, np.maximum(-s[..., 2], s[..., 2] - .48)); d = smax(d, -inner, .025)
    # eye sockets: almond shaped, with a soft brow above
    k = q - EYE; k = rotz(k, -.12); so = ell(k, (0, -.08, 0), (.138, .19, .108)); return smax(d, -so, .035)
def body(p):
    d = ell(p, (.35, 1.75, .02), (1.05, 1.5, .82)); d = smin(d, ell(p, (1.15, 2.5, -.12), (.8, .95, .8)), .35)
    d = smin(d, ell(p, (-.5, .95, -.2), (.5, .7, .6)), .3); d = smin(d, ell(p, (.75, .95, -.2), (.5, .7, .6)), .3)
    d = smin(d, cap(p, (.05, 1.1, .1), (0, .22, -.02), .56, .36), .25)
    d = smin(d, cap(p, (-.62, .8, -.78), (-.3, -.42, -.79), .2, .175), .12); d = smin(d, cap(p, (.72, .8, -.78), (.34, -.34, -.79), .2, .175), .12)
    for x, y in ((-.42, -.52), (-.3, -.57), (-.18, -.53), (.22, -.44), (.34, -.49), (.46, -.45)): d = smin(d, ell(p, (x, y, -.82), (.08, .11, .1)), .03)
    t = [(1.75, 2.7, -.75), (2.1, 1.5, -.8), (1.75, .35, -.82), (1.0, -.3, -.83), (.3, -.75, -.84), (-.35, -.98, -.84)]
    for a, b, i in zip(t, t[1:], range(9)): d = smin(d, cap(p, a, b, .19 - i * .008, .182 - i * .008), .08)
    return np.maximum(d, -.985 - p[..., 2])
def paw(p):
    d = ell(p, (0, 0, 0), (.25, .15, .23)); d = smin(d, cap(p, (0, .08, -.12), (0, .75, -1.9), .2, .3), .15)
    for x, z in ((-.09, .235), (.09, .235), (-.235, .13), (.235, .13)): d = smin(d, ell(p, (x, -.02, z), (.1, .125, .125)), .035)
    for x, z, r in ((-.085, .235, .055), (.085, .235, .055), (-.225, .135, .052), (.225, .135, .052)): d = smin(d, ell(p, (x, -.125, z), (r, .045, r * 1.25)), .012)
    pd = smin(smin(ell(p, (0, -.13, -.02), (.12, .06, .085)), ell(p, (-.085, -.12, -.07), (.065, .055, .06)), .04), ell(p, (.085, -.12, -.07), (.065, .055, .06)), .04); return smin(d, pd, .012)

def mesh(f, lo, hi, cell):
    ax = [np.arange(l, h + cell, cell, np.float32) for l, h in zip(lo, hi)]; P = np.stack(np.meshgrid(*ax, indexing='ij'), -1); d = np.concatenate([f(s) for s in np.array_split(P, 12)])
    v, t, _, _ = marching_cubes(d, 0, spacing=(cell,) * 3); v = (v + V(*lo)).astype(np.float32); t = t[:, ::-1]
    for _ in range(2): v -= f(v)[:, None] * grad(f, v) * .8
    n = grad(f, v); fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    if (fn * n[t[:, 0]]).sum() < 0: t = t[:, ::-1]
    return v, n, t
def grad(f, v, e=.004):
    g = np.stack([f(v + V(*o) * e) - f(v - V(*o) * e) for o in ((1, 0, 0), (0, 1, 0), (0, 0, 1))], -1); return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-6)
def occl(f, v, n):
    o = np.zeros(len(v), np.float32)
    for i, h in enumerate((.04, .1, .22, .42)): o += np.clip(h - f(v + n * h), 0, h) / h * .5 ** i
    return np.clip(1 - o * .75, .12, 1)
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mixc(c, col, k): return c + (V(*col) - c) * np.clip(k, 0, 1)[:, None]
SIL, DRK, CRM, PNK = (.36, .35, .34), (.035, .034, .038), (.80, .76, .68), (.62, .26, .23)

def dress_head(v, n):
    x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]; w = fbm(v, 5, 3) * .5; c = np.tile(V(*SIL), (len(v), 1)) * (1 + .25 * fbm(v, 9, 5)[:, None])
    front = ss(.15, -.2, y); st = np.zeros(len(v))
    st = np.maximum(st, front * ss(.14, .22, z) * ss(.62, .4, z) * ss(.25, .75, np.cos((x - .02) * 44 + w * 1.5)) * ss(.27, .2, x))    # the M
    back = ss(-.1, .15, y); st = np.maximum(st, back * ss(.1, .7, np.sin(z * 17 + x * 6 + w * 3)) * .85)
    ck = ss(.24, .32, x) * ss(.18, .05, z); st = np.maximum(st, ck * ss(.2, .8, np.sin((z + (y + .3) * .55 - x * .3) * 27 + w * 2)) * .9)
    c = mixc(c, DRK, st * .97)
    mz = ss(.34, .2, np.linalg.norm((v - V(0, -.5, -.2)) / V(1.1, 1, .9), axis=1)); c = mixc(c, CRM, mz * 1.1); c = mixc(c, CRM, ss(-.12, -.3, z) * front * .9)
    k = np.stack([x, y, z], 1) - EYE; ed = np.linalg.norm(k / V(1.2, 1, 1), axis=1); c = mixc(c, CRM, ss(.235, .185, ed) * .7); c = mixc(c, DRK, ss(.165, .15, ed) * .95)
    br = ss(.055, .0, np.abs(x - .035 - (z - .0) * .12)) * ss(-.02, .05, z) * ss(.2, .1, z) * front; c = mixc(c, (.42, .3, .22), br * .5)
    nose = ss(.066, .05, np.linalg.norm((v - V(0, -.61, -.082)) / V(1.15, 1, .75), axis=1)); c = mixc(c, (.60, .20, .19), nose * 1.2)
    mouth = ss(.016, .004, np.abs(v[:, 0])) * ss(-.09, -.12, z) * ss(-.25, -.2, z) * ss(-.5, -.56, y); c = mixc(c, DRK, mouth * .8)
    q = v.copy(); q[:, 0] = x; e = roty(q - V(.3, .06, .28), .24); ins = ss(.02, -.02, e[:, 1] + .0) * ss(.13, .2, e[:, 2]) * ss(.0, -.4, n[:, 1]); inear = ins * ss(.54, .4, e[:, 2]); isear = ss(.12, .22, e[:, 2]); c = mixc(c, PNK, inear * .8); c = mixc(c, DRK, isear * (1 - inear) * .35)
    L = .5 + .35 * ss(.1, .35, x) * ss(.1, -.1, z) + .25 * ss(0, .3, y); L *= 1 - .75 * mz * ss(-.4, -.5, y); L *= .25 + .75 * ss(.15, .24, ed); L *= 1 - .7 * isear; L = np.where(inear > .3, L * .5, L); L *= 1 - np.clip(nose * 1.5, 0, 1); L *= .35 + .65 * ss(.1, .3, np.linalg.norm(v - V(0, -.6, -.08), axis=1))
    fl = v - V(0, -.72, -.02); fl = fl / np.linalg.norm(fl, axis=1, keepdims=True); fl = fl + V(0, .5, -.35) * ss(.1, .4, x)[:, None] + V(0, 0, 1.6) * isear[:, None]
    return c, L, fl
def dress_body(v, n):
    x, y, z = v.T; w = fbm(v, 2.2, 8); c = np.tile(V(*SIL), (len(v), 1)) * (1 + .3 * fbm(v, 4, 2)[:, None])
    s = np.sin(y * 7.5 + w * 3.2 + np.abs(x - .4) * 1.2); st = ss(.15, .75, s) * ss(-.75, -.35, z); st = np.maximum(st, ss(.2, .05, np.abs(x - .35 + w * .1)) * ss(.3, .7, z)); c = mixc(c, DRK, st * .85)
    leg = ss(-.5, -.65, z) * ss(1.0, .6, y); c = mixc(c, DRK, leg * ss(.3, .8, np.sin(y * 13 + w)) * .7); c = mixc(c, CRM, ss(-.1, -.4, y) * ss(-.55, -.7, z) * (x < .56)); c = mixc(c, CRM, ss(.65, .3, y) * ss(.0, -.3, z) * ss(.5, .3, np.abs(x)))
    tail = (ss(.55, .9, x) * ss(.25, .0, y) + ss(1.55, 1.8, x) + ss(-.7, -.8, y)).clip(0, 1) * ss(-.5, -.62, z); tc = np.tile(V(*SIL), (len(v), 1)); tc = mixc(tc, DRK, ss(.1, .5, np.sin((y * 1.0 - x) * 12))); c = c * (1 - tail[:, None]) + tc * tail[:, None]
    L = np.full(len(v), .95) * (.45 + .55 * ss(-.8, -.4, z)); fl = np.tile(V(.1, 1, -.35), (len(v), 1)); fl[:, 1] = np.where(leg > .3, -1, 1); fl[:, 0] = np.where(tail > .5, -1., .1); return c, L, fl
def dress_paw(v, n):
    x, y, z = v.T; c = np.tile(V(*CRM), (len(v), 1)); w = fbm(v, 5, 4); arm = ss(-.3, -.55, z); c = mixc(c, SIL, arm); c = mixc(c, DRK, arm * ss(.2, .8, np.sin(z * 15 + w * 2)) * .85)
    b = np.full(len(v), 9.)
    for bx, bz, r in ((-.085, .235, .055), (.085, .235, .055), (-.225, .135, .052), (.225, .135, .052)): b = np.minimum(b, ell(v, (bx, -.125, bz), (r, .05, r * 1.25)))
    b = np.minimum(b, smin(smin(ell(v, (0, -.13, -.02), (.12, .06, .085)), ell(v, (-.085, -.12, -.07), (.065, .055, .06)), .04), ell(v, (.085, -.12, -.07), (.065, .055, .06)), .04)); pad = ss(.012, .004, b); c = mixc(c, (.62, .25, .24), pad)
    L = .6 * (1 - pad) * (.4 + .6 * ss(.0, .05, b)) ; fl = np.stack([x * .3, y * 0, np.ones_like(z)], 1); return c, L, fl

parts, blob = [], b''
for name, f, dress, lo, hi, cell in (('head', head, dress_head, (-.72, -.72, -.5), (.72, .62, .95), .021), ('body', body, dress_body, (-1.3, -1.25, -1.05), (2.45, 3.7, 1.), .05), ('paw', paw, dress_paw, (-.42, -.25, -2.3), (.42, 1.15, .45), .024)):
    v, n, t = mesh(f, lo, hi, cell); c, L, fl = dress(v, n); ao = occl(f, v, n)
    if name == 'body':  # the floor and the head keep light away
        ao *= .35 + .65 * ss(-1, -.5, v[:, 2])
    fl = fl - n * (fl * n).sum(1, keepdims=True); fl /= np.maximum(np.linalg.norm(fl, axis=1, keepdims=True), 1e-6)
    wgt = ss(1.25, .3, v[:, 1]) * ss(-.62, -.35, v[:, 2]) if name == 'body' else np.ones(len(v))
    order = np.argsort(v[t].mean(1)[:, 1]); t = t[order]   # near faces first, saves overdraw
    b8 = lambda a: np.clip(np.round(a * 127), -127, 127).astype(np.int8); u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
    arrs = [v.astype('<f4'), np.c_[b8(n), np.zeros(len(v), np.int8)], np.c_[b8(fl), np.zeros(len(v), np.int8)], np.c_[u8(np.sqrt(np.clip(c, 0, 1))), u8(ao)], np.c_[u8(L), u8(wgt), np.zeros((len(v), 2), np.uint8)], t.astype('<u4')]
    parts.append(dict(name=name, vertices=len(v), indices=t.size, offset=len(blob))); blob += b''.join(a.tobytes() for a in arrs); print(name, len(v), len(t))
open(os.path.join(OUT, 'cat.bin'), 'wb').write(blob); json.dump(dict(parts=parts, eye=EYE.tolist(), eyeRadius=ER), open(os.path.join(OUT, 'cat.json'), 'w')); print(len(blob))
