"""Paints every texture in the room from noise and maths. Output: public/room/*.jpg"""
import sys, os
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "room")

def noise(n, beta, seed, sx=1.0, sy=1.0):
    """Tiling 1/f^beta noise, 0..1. sx/sy stretch it."""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((n, n)))
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing="ij")
    k = np.sqrt((fx * sx) ** 2 + (fy * sy) ** 2); k[0, 0] = 1
    a = np.real(np.fft.ifft2(f / k ** (beta / 2 + .5)))
    lo, hi = np.percentile(a, [.5, 99.5])
    return np.clip((a - lo) / (hi - lo), 0, 1)

def normal(h, s):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * s
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * s
    n = np.dstack([-dx, dy, np.ones_like(h)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * .5 + .5

def save(name, a, q=90):
    a = np.clip(a, 0, 1)
    if a.ndim == 2: a = np.dstack([a] * 3)
    Image.fromarray((a * 255 + .5).astype(np.uint8)).save(os.path.join(OUT, name + ".jpg"), quality=q, subsampling=0)

def mix(a, b, t): return np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]

def wood():
    n = 1024
    warp = noise(n, 3, 1, 5, 1)
    v = np.linspace(0, 1, n, endpoint=False)[:, None]
    rings = .5 + .5 * np.sin(2 * np.pi * (v * 9 + warp * 5))
    fibre = noise(n, 1.2, 2, 40, 1); pores = noise(n, .6, 3, 26, 1)
    p = np.clip((pores - .66) * 5, 0, 1)
    t = np.clip(.5 * rings ** 2 + .5 * fibre, 0, 1)
    c = mix([.80, .62, .44], [.42, .27, .16], t) * (1 - .55 * p)[..., None]
    c *= (.82 + .36 * noise(n, 2.5, 4))[..., None]
    save("wood", c); save("wood_n", normal(-p * .7 - rings * .15 + fibre * .3, 1.6))
    save("wood_r", .42 + .3 * p + .16 * noise(n, 2, 5))

def metal():
    n = 1024
    blot = noise(n, 2.2, 11); fine = noise(n, 1, 12); r = np.random.default_rng(3)
    im = Image.new("L", (n, n), 0); d = ImageDraw.Draw(im)
    for _ in range(420):
        x, y = r.integers(0, n, 2); a = r.uniform(0, 6.3); l = r.uniform(15, 130)
        d.line([x, y, x + np.cos(a) * l, y + np.sin(a) * l], fill=int(r.integers(40, 170)))
    scr = np.asarray(im.filter(ImageFilter.GaussianBlur(.6))) / 255
    save("metal_r", .2 + .5 * blot ** 1.6 + .12 * fine + .25 * scr)
    save("metal", mix([1, 1, 1], [.55, .6, .52], np.clip(blot * 1.7 - .75, 0, 1)))
    save("metal_n", normal(blot * 1.3 + fine * .25 - scr * .3, 1.4))

def cloth():
    n = 512; y, x = np.mgrid[0:n, 0:n] / n * 2 * np.pi * 64
    w = np.where((np.floor(x / np.pi) + np.floor(y / np.pi)) % 2 < 1, abs(np.sin(x)), abs(np.sin(y)))
    h = w * .7 + .5 * noise(n, 1.4, 21)
    save("cloth_n", normal(h, 1.1)); save("cloth", .78 + .12 * w + .02 * noise(n, 1.8, 22))

def leather():
    n = 1024; r = np.random.default_rng(5); p = r.random((5200, 2)) * n
    g = np.stack(np.meshgrid(np.arange(n), np.arange(n), indexing="ij"), -1).reshape(-1, 2)
    d, _ = cKDTree(p, boxsize=n).query(g, k=2)
    c = np.clip((d[:, 1] - d[:, 0]).reshape(n, n) / 5, 0, 1); b = noise(n, 2.2, 31)
    save("leather_n", normal(c * .8 + b, 1.5)); save("leather", (.62 + .2 * c + .3 * b))
    save("leather_r", .38 + .28 * (1 - c) + .2 * b)

def polar(n):
    y, x = np.mgrid[0:n, 0:n] / (n - 1) * 2 - 1
    return np.hypot(x, y), np.arctan2(y, x)

def rug():
    n = 2048; r, a = polar(n); wob = (noise(n, 2, 41) - .5) * .006; r = r + wob
    ink, oxblood, cream, gold, teal = [np.array(c) for c in ([.035, .07, .10], [.30, .045, .04], [.74, .66, .5], [.62, .40, .13], [.05, .22, .24])]
    c = np.zeros((n, n, 3)) + ink
    def put(m, col): c[...] = c * (1 - np.clip(m, 0, 1)[..., None]) + col * np.clip(m, 0, 1)[..., None]
    aa = lambda d: np.clip(d * n / 3 + .5, 0, 1)
    band = lambda lo, hi: aa(r - lo) * aa(hi - r)
    put(band(.9, .985), oxblood); put(band(.885, .9), gold); put(band(.955, .963), gold)
    for k in range(48):                                    # sucker border
        th = 2 * np.pi * k / 48; q = np.hypot(r * np.cos(a) - .928 * np.cos(th), r * np.sin(a) - .928 * np.sin(th))
        put(aa(.02 - q), cream); put(aa(.011 - q), oxblood)
    put(band(.60, .885), teal * .75)
    for k in range(8):                                     # eight arms curl through the field
        th0 = 2 * np.pi * k / 8
        t = np.linspace(0, 1, 260)
        rad = .56 + .27 * np.sin(t * np.pi * .62) ; ang = th0 + t * 1.12
        cur = np.linspace(0, 1, 90) ** .8; cx, cy = rad[-1] - .06, ang[-1]
        px = rad * np.cos(ang); py = rad * np.sin(ang)
        head = np.arctan2(py[-1] - py[-2], px[-1] - px[-2])
        hs = head - cur * 7.2; st = .012 * (1 - cur * .75)
        px = np.r_[px, px[-1] + np.cumsum(np.cos(hs) * st)]; py = np.r_[py, py[-1] + np.cumsum(np.sin(hs) * st)]
        w = np.linspace(.036, .006, len(px))
        im = Image.new("L", (n, n), 0); d = ImageDraw.Draw(im); im2 = Image.new("L", (n, n), 0); d2 = ImageDraw.Draw(im2)
        im3 = Image.new("L", (n, n), 0); d3 = ImageDraw.Draw(im3)
        for i, (x, y, q) in enumerate(zip(px, py, w)):
            X, Y = (x + 1) / 2 * n, (y + 1) / 2 * n; Q = q * n / 2
            d.ellipse([X - Q - 5, Y - Q - 5, X + Q + 5, Y + Q + 5], fill=255); d2.ellipse([X - Q, Y - Q, X + Q, Y + Q], fill=255)
            if i % 9 == 0 and i > 20:
                j = min(i + 1, len(px) - 1); h = np.arctan2(py[j] - py[j - 1], px[j] - px[j - 1]) + np.pi / 2
                X += np.cos(h) * Q * .5; Y += np.sin(h) * Q * .5; Q *= .34
                d3.ellipse([X - Q, Y - Q, X + Q, Y + Q], fill=255)
        for m, col in ((im, gold), (im2, oxblood * 1.25), (im3, cream)): put(np.asarray(m) / 255., col)
    put(band(.585, .6), gold); put(band(0, .585), ink * 1.2)
    star = lambda k, o, i, ph: i + (o - i) * (1 - abs(((a + ph) * k / (2 * np.pi)) % 1 - .5) * 2) ** 1.0
    tri = lambda k, ph: abs((((a + ph) * k / (2 * np.pi)) % 1) - .5) * 2
    for k, o, ph, col in ((32, .57, 0, gold), (16, .56, np.pi / 16, oxblood), (8, .56, 0, cream)):
        put(aa((.18 + (o - .18) * tri(k, ph) ** 2.2) - r), col)
    c *= (.72 + .4 * noise(n, 1.2, 42))[..., None] * (.8 + .3 * noise(n, 2.6, 43))[..., None]
    save("rug", c, 88)

def dome():
    """The keeper painted the sky that cannot be seen from here: sea creatures in stars."""
    S = 2; n = 2048 * S; r = np.random.default_rng(8)
    line = Image.new("L", (n, n), 0); d = ImageDraw.Draw(line)
    P = lambda x, y: ((x + 1) / 2 * n, (y + 1) / 2 * n)
    def dot(x, y, s, v=255): X, Y = P(x, y); s *= S; d.ellipse([X - s, Y - s, X + s, Y + s], fill=v)
    def star(x, y, s):
        X, Y = P(x, y); s *= S
        pts = [(X + np.cos(k * np.pi / 4) * (s if k % 2 == 0 else s * .27), Y + np.sin(k * np.pi / 4) * (s if k % 2 == 0 else s * .27)) for k in range(8)]
        d.polygon(pts, fill=255)
    for rr in (.33, .66, .97):
        X0, Y0 = P(-rr, -rr); X1, Y1 = P(rr, rr); d.ellipse([X0, Y0, X1, Y1], outline=150, width=3 * S)
    for k in range(72):
        t = k * np.pi / 36; e = .955 if k % 6 else .93
        d.line([P(np.cos(t) * .97, np.sin(t) * .97), P(np.cos(t) * e, np.sin(t) * e)], fill=150, width=2 * S)
    for _ in range(1500):
        q = np.sqrt(r.random()) * .96; t = r.random() * 6.283; dot(q * np.cos(t), q * np.sin(t), r.choice([1, 1.4, 2, 2.8], p=[.45, .3, .17, .08]), int(r.integers(90, 255)))
    fig = {
      "whale": [[(-.5, 0), (-.42, .16), (-.2, .22), (.05, .17), (.3, .06), (.46, -.02), (.6, -.16), (.5, .0), (.62, .12), (.46, -.02)], [(-.5, 0), (-.3, -.06), (0, -.05), (.3, .0), (.46, -.02)], [(-.22, -.05), (-.12, -.2), (-.05, -.05)]],
      "octopus": [[(0, .34), (-.16, .24), (-.17, .06), (0, 0), (.17, .06), (.16, .24), (0, .34)]] + [[(sx * .03 * k, 0), (sx * (.09 * k), -.14), (sx * (.13 * k + .02), -.3 + .03 * k), (sx * (.12 * k + .1), -.34 + .07 * k)] for k in (1, 2, 3) for sx in (-1, 1)],
      "anchor": [[(0, .35), (0, -.3)], [(-.15, .2), (.15, .2)], [(-.3, -.08), (-.2, -.25), (0, -.33), (.2, -.25), (.3, -.08)], [(-.3, -.08), (-.33, -.18)], [(.3, -.08), (.33, -.18)]],
      "ship": [[(-.38, 0), (-.25, -.2), (.25, -.2), (.4, .02), (-.38, 0)], [(0, 0), (0, .42)], [(0, .4), (.27, .08), (0, .08)], [(0, .36), (-.24, .1), (0, .08)]],
      "seahorse": [[(-.2, .2), (-.05, .24), (.05, .34), (.13, .22), (.08, .06), (.15, -.1), (.05, -.27), (-.08, -.32), (-.12, -.22), (-.03, -.2)]],
      "lighthouse": [[(-.12, -.32), (-.07, .16), (.07, .16), (.12, -.32), (-.12, -.32)], [(-.1, .16), (.1, .16)], [(-.06, .16), (-.06, .27), (0, .35), (.06, .27), (.06, .16)], [(.08, .23), (.4, .33)], [(.08, .21), (.4, .1)]],
      "jelly": [[(-.2, .08), (-.14, .24), (0, .3), (.14, .24), (.2, .08), (-.2, .08)], [(-.12, .08), (-.15, -.1), (-.08, -.3)], [(0, .08), (.03, -.12), (-.02, -.34)], [(.12, .08), (.1, -.12), (.17, -.28)]],
    }
    for i, (k, polys) in enumerate(fig.items()):
        th = 2 * np.pi * i / len(fig); R = .66; s = .5
        for poly in polys:
            q = []
            for x, y in poly:                              # upright as seen from below, top toward the crown
                lx, ly = x * s, y * s
                q.append(((R - ly) * np.cos(th) - lx * np.sin(th), (R - ly) * np.sin(th) + lx * np.cos(th)))
            d.line([P(*p) for p in q], fill=135, width=3 * S)
            for p in q: star(*p, r.uniform(11, 19))
    m = np.asarray(line.resize((n // S, n // S), Image.LANCZOS)) / 255.
    n //= S; b = noise(n, 2.4, 61); f = noise(n, 1.2, 62)
    base = mix([.018, .045, .085], [.04, .11, .16], b)
    wear = np.clip(noise(n, 1.7, 63) * 1.5 - .1, .25, 1)
    c = base * (.8 + .4 * f)[..., None]; g = (m * wear)[..., None]
    save("dome", c * (1 - g) + np.array([.86, .62, .26]) * g, 90); save("dome_e", m * wear, 88)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor() as ex:
        for f in [ex.submit(j) for j in (wood, metal, cloth, leather, rug, dome)]: f.result()
