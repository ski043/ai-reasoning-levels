"""Paints every surface texture from noise and geometry.
Usage: textures.py OUT_DIR [name ...]   (no names: all of them, in parallel)"""
import sys, math, zlib
from multiprocessing import Pool
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter, map_coordinates

OUT = sys.argv[1]
R = np.random.default_rng(1911)


def noise(n, beta=2., stretch=(1, 1), lo=1, hi=None):
    """Tileable noise with a 1/f^beta spectrum. stretch=(v,u) lengthens features."""
    f = np.fft.fftfreq(n) * n
    fv, fu = np.meshgrid(f * stretch[0], f * stretch[1], indexing='ij')
    k = np.hypot(fv, fu); k[0, 0] = 1
    a = k ** (-beta / 2 - .5) * (k >= lo)
    if hi: a = a * np.exp(-(k / hi) ** 2)
    x = np.fft.ifft2(a * np.exp(2j * np.pi * R.random((n, n)))).real
    x -= x.mean()
    return x / x.std()


def worley(n, count, k=1):
    p = R.random((count, 2)) * n
    t = cKDTree(p, boxsize=n)
    g = np.stack(np.meshgrid(np.arange(n), np.arange(n), indexing='ij'), -1).reshape(-1, 2)
    d, i = t.query(g, k=max(2, k))
    return d.reshape(n, n, -1) / n, i.reshape(n, n, -1)


def normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    l = np.sqrt(dx * dx + dy * dy + 1)
    return -dx / l, dy / l


def mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def save(name, rgb, h=None, strength=1., rough=None):
    """rgb: 0..1 sRGB. The second image packs normal.xy and roughness."""
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype('u1')).save(f'{OUT}/{name}.webp', quality=90)
    if h is not None:
        q = 80 if h.shape[0] > 1024 else 90
        nx, ny = normal(h, strength)
        r = np.broadcast_to(rough, h.shape)
        Image.fromarray((np.clip(np.stack([nx * .5 + .5, ny * .5 + .5, r], -1), 0, 1) * 255).astype('u1')).save(f'{OUT}/{name}_n.webp', quality=q)
    print(name)


def grain(n, cu=1.):
    """Wood figure along u."""
    warp = noise(n, 2.6, (1, 6), 1, 40)
    v = np.arange(n)[:, None] / n
    rings = np.sin((v * 34 + warp * 1.6) * 2 * np.pi)
    fibre = noise(n, .6, (1, 40), 4)
    pores = np.clip(noise(n, .3, (1, 22), 30) - 1.3, 0, 2)
    return rings, fibre, pores, warp


def wood():
    n = 1024
    rings, fibre, pores, warp = grain(n)
    t = .5 + .16 * rings + .13 * fibre + .12 * noise(n, 2.2, (1, 3), 1, 12)
    c = mix((.23, .105, .06), (.47, .25, .14), t)
    c *= (1 - .42 * np.clip(pores, 0, 1))[..., None]
    h = -.5 * pores + .1 * fibre + .08 * rings
    save('wood', c, h, .5, .3 + .1 * np.clip(fibre, -1, 1) * .5 + .15 * np.clip(pores, 0, 1) + .05 * noise(n, 2, (1, 1), 1, 20))


def floor():
    n = 2048; planks = 16
    v = np.arange(n) / n * planks
    row = v.astype(int); fv = v - row
    rings, fibre, pores, warp = grain(n)
    col = np.zeros((n, n, 3)); h = np.zeros((n, n)); r = np.zeros((n, n))
    u = np.arange(n) / n
    for p in range(planks):
        m = row == p
        s = R.integers(0, n); s2 = R.integers(0, n)
        cut = R.random(); second = (cut + .35 + .3 * R.random()) % 1
        seg = ((u - cut) % 1) < ((second - cut) % 1)
        tone = np.where(seg, R.normal(0, .13), R.normal(0, .13))[None, :]
        roll = lambda a: np.roll(np.roll(a, s, 1), s2, 0)[m]
        t = .5 + .15 * roll(rings) + .14 * roll(fibre) + tone
        c = mix((.24, .145, .095), (.50, .335, .225), t) * (1 - .35 * np.clip(roll(pores), 0, 1))[..., None]
        edge = np.minimum(fv[m], 1 - fv[m])[:, None] * (1 / planks) * 2.24
        ends = np.minimum(np.abs((u - cut + .5) % 1 - .5), np.abs((u - second + .5) % 1 - .5))[None, :] * 2.24
        d = np.minimum(edge, ends)
        gap = np.clip(1 - d / .0028, 0, 1)
        c *= (1 - .86 * gap)[..., None]
        for e in (cut, second):       # two nails at every plank end
            for du in (.018, -.018):
                for dv in (.28, .72):
                    q = np.hypot(((u - e + du / 2.24 + .5) % 1 - .5) * 2.24, ((fv[m][:, None] - dv) / planks) * 2.24)
                    c *= (1 - .6 * np.clip(1.6 - q / .0026, 0, 1))[..., None]
        col[m] = c
        h[m] = np.clip(d / .006, 0, 1) * 2.2 - .35 * roll(pores) + .1 * roll(fibre)
        r[m] = .40 + .5 * gap + .06 * roll(fibre)
    worn = noise(n, 2.4, (1, 1), 1, 10)
    save('floor', col * (1 + .05 * worn)[..., None], h, 1.1, np.clip(r + .07 * worn, .2, 1))


def paint():
    """Many coats of brush-painted iron: near white, tinted per object."""
    n = 1024
    brush = noise(n, .8, (1, 14), 3); lump = noise(n, 2., (1, 1), 2, 40)
    d, i = worley(n, 130); chip = np.clip(1.4 - (d[..., 0] + .0025 * noise(n, 1.4, (1, 1), 8)) / (.001 + .009 * R.random(130) ** 3)[i[..., 0]], 0, 1)
    c = np.ones((n, n, 3)) * (.86 + .035 * lump + .02 * brush)[..., None]
    c = mix(c, (.42, .30, .22), chip * 1.6)
    save('paint', c, lump * .6 + brush * .25 - chip * 2, .5, .42 + .05 * lump + .3 * chip)


def iron():
    n = 512
    f = noise(n, 1.2, (1, 1), 6); l = noise(n, 1.8, (1, 1), 4, 40)
    c = np.array((.20, .20, .21)) * (1 + .1 * f + .15 * l)[..., None]
    c = mix(c, (.30, .19, .13), np.clip(l - 1.1, 0, 1) * .7)
    save('iron', c, f * .8 + l * .4, .8, .55 + .08 * f)


def brass():
    n = 1024
    l = noise(n, 1.7, (1, 1), 5, 90); s = noise(n, .5, (1, 30), 10); f = noise(n, 1.4, (1, 1), 8)
    tarnish = np.clip(l * .32 + .12 * f + .08, 0, 1)
    c = mix((.93, .72, .39), (.56, .37, .18), tarnish)
    save('brass', c, s * .25 + f * .2, .3, .2 + .17 * tarnish + .03 * s)


def leather():
    n = 1024
    d, _ = worley(n, 5200); e = d[..., 1] - d[..., 0]
    l = noise(n, 2.3, (1, 1), 1, 20); w = noise(n, 1.8, (1, 1), 2, 60)
    c = mix((.23, .085, .055), (.45, .19, .115), .45 + .16 * l + 12 * np.clip(e, 0, .03))
    save('leather', c, np.clip(e * 70, 0, 1) * 1.2 + w * .5, .9, .42 - .08 * l)


def weave(name, threads, c0, c1, strength, fuzz, rough):
    n = 1024
    y, x = np.mgrid[0:n, 0:n] / n * threads * np.pi * 2
    a, b = np.sin(x), np.sin(y); over = np.sin(x / 2) * np.sin(y / 2) > 0
    h = np.where(over, np.abs(np.cos(x / 2)) , np.abs(np.cos(y / 2)))
    f = noise(n, .9, (1, 1), 10); l = noise(n, 2.2, (1, 1), 1, 24)
    slub = noise(n, .9, (1, 60), 3) + noise(n, .9, (60, 1), 3)
    c = mix(c0, c1, .55 + .2 * (h - .5) + .1 * l + .1 * slub + fuzz * f)
    save(name, c, h * 1.6 + f * fuzz * 5 + slub * .3, strength, rough)


def crust():
    """Barnacles and lime on old iron and stone."""
    n = 1024
    d, i = worley(n, 700); size = (.006 + .016 * R.random(700) ** 2)[i[..., 0]]
    q = d[..., 0] / size
    ring = np.exp(-((q - .62) / .22) ** 2); hole = np.exp(-(q / .35) ** 2)
    l = noise(n, 2, (1, 1), 1, 60); f = noise(n, 1.1, (1, 1), 6)
    c = mix((.23, .25, .24), (.52, .50, .45), .4 + .2 * l + .1 * f)
    c = mix(c, (.80, .77, .70), ring * .9); c = mix(c, (.10, .11, .12), hole * .9)
    save('crust', c, ring * 3 - hole * 2 + l * .8 + f * .4, 1.4, .82)


def marble():
    n = 512
    w = noise(n, 2.2, (1, 1), 1, 40); v = np.abs(noise(n, 1.9, (1, 1), 1, 60) + .3 * w)
    c = mix((.90, .885, .85), (.48, .49, .50), np.clip(1 - v / .14, 0, 1) * .75 * (.5 + .5 * np.clip(w, 0, 1)))
    save('marble', c, v * 0, 1, .16)


def seabed():
    n = 1024
    l = noise(n, 2.2, (1, 1), 1); f = noise(n, .8, (1, 1), 20)
    d, i = worley(n, 260); st = np.clip(1 - d[..., 0] / (.004 + .018 * R.random(260) ** 3)[i[..., 0]], 0, 1) ** .5
    rip = np.sin((np.arange(n)[:, None] / n * 22 + l * .55) * 2 * np.pi)
    c = mix((.36, .35, .33), (.60, .57, .51), .5 + .13 * l + .08 * f + .08 * rip)
    c = mix(c, (.27, .27, .28), st)
    save('seabed', c, l * .8 + rip * .7 + f * .25 + st * 3, 1., .95)


def skin():
    """The hide of something very old: folds, scars, spots."""
    n = 1024
    w = noise(n, 1.9, (1, 1), 2, 80); f = noise(n, 1.2, (1, 1), 10)
    y, x = np.mgrid[0:n, 0:n] / n
    folds = np.sin((y * 26 + w * .42) * 2 * np.pi) + .6 * np.sin((y * 61 + x * 6 + w * .6) * 2 * np.pi)
    im = Image.new('L', (n, n)); dr = ImageDraw.Draw(im)
    for _ in range(46):
        p = R.random(2) * n; a = R.random() * 6.28; q = [tuple(p)]
        for _ in range(14):
            a += R.normal(0, .16); p = p + np.array([math.cos(a), math.sin(a)]) * R.uniform(6, 22); q.append(tuple(p))
        dr.line(q, fill=int(R.uniform(70, 230)), width=int(R.integers(1, 4)))
    scar = np.asarray(im.filter(ImageFilter.GaussianBlur(1))) / 255.
    d, i = worley(n, 500); spot = np.clip(1 - d[..., 0] / (.003 + .011 * R.random(500) ** 2)[i[..., 0]], 0, 1) ** .6
    c = mix((.17, .20, .235), (.36, .40, .43), .42 + .16 * w + .07 * folds + .08 * f)
    c = mix(c, (.66, .69, .68), scar * .75); c = mix(c, (.72, .74, .70), spot * .55)
    save('skin', c, folds * 1.2 + w * 1.1 + f * .3 - scar * 1.2 + spot * .8, 1.2, .5 + .1 * f)


def polar_canvas(n, ss=2):
    im = Image.new('RGB', (n * ss, n * ss)); return im, ImageDraw.Draw(im), n * ss


def rug():
    n = 2048
    im, d, N = polar_canvas(n, 2); c = N / 2
    navy, deep, cream, ox, gold, teal = (27, 36, 58), (17, 23, 40), (214, 197, 164), (120, 32, 30), (178, 132, 62), (44, 84, 92)
    ring = lambda r, f: d.ellipse([c - r * c, c - r * c, c + r * c, c + r * c], fill=f)
    pt = lambda r, a: (c + r * c * math.cos(a), c + r * c * math.sin(a))
    ring(1, ox); ring(.975, cream); ring(.965, deep)
    # border of overlapping waves
    for row, r in enumerate((.955, .915, .875, .835)):
        k = 44
        for i in range(k):
            a = (i + (row % 2) / 2) / k * 2 * math.pi; x, y = pt(r - .035, a)
            for q, f in ((.066, cream), (.058, teal if row % 2 else navy), (.044, cream), (.038, deep), (.024, gold), (.017, navy)):
                q *= c; d.ellipse([x - q, y - q, x + q, y + q], fill=f)
    ring(.80, cream); ring(.788, ox); ring(.755, gold); ring(.747, navy)
    # eight whales swim round the compass
    def whale(a0, r0, flip):
        body = []
        L = .29
        up, dn = [], []
        for t in np.linspace(0, 1, 60):
            w = .052 * math.sin(math.pi * min(1, t * 1.02) ** .62) ** .85 * (1 - .62 * t ** 1.5)
            bend = .02 * math.sin(t * 3.4 - .4)
            up.append((t, bend + w)); dn.append((t, bend - w * .72))
        shape = up + dn[::-1]
        tail = [(.93, -.006), (1.03, .055), (1.10, .062), (1.05, .012), (1.10, -.036), (1.03, -.036), (.93, -.016)]
        fin = [(.30, -.03), (.40, -.085), (.47, -.088), (.40, -.03)]
        s = -1 if flip else 1
        m = lambda q: [pt(r0 + y, a0 + s * (x - .5) * L / r0) for x, y in q]
        for q in (shape, tail, fin): d.polygon(m(q), fill=cream)
        ex, ey = m([(.12, .012)])[0]; e = .0055 * c; d.ellipse([ex - e, ey - e, ex + e, ey + e], fill=navy)
        for j in range(4): d.line(m([(.05 + t * .33, -.012 - j * .007 + .01 * t) for t in np.linspace(0, 1, 12)]), fill=navy, width=int(.0022 * c))
    for i in range(8): whale((i + .5) * math.pi / 4, .60, False)
    ring(.475, gold); ring(.468, cream); ring(.46, deep)
    for i in range(72):
        a = i / 72 * 2 * math.pi; d.line([pt(.455, a), pt(.43 if i % 6 else .405, a)], fill=cream, width=int(.004 * c))
    for lvl, (r1, r2, off) in enumerate(((.33, .075, math.pi / 8), (.37, .085, math.pi / 4), (.445, .1, 0))):
        k = 8 if lvl == 0 else 4
        for i in range(k):
            a = off + i / k * 2 * math.pi * (1 if lvl else 1)
            h = math.pi / k if lvl else math.pi / 8
            d.polygon([pt(0, 0), pt(r2, a - h), pt(r1, a)], fill=cream if lvl else teal)
            d.polygon([pt(0, 0), pt(r2, a + h), pt(r1, a)], fill=ox if lvl else gold)
    ring(.05, gold); ring(.036, ox)
    a = np.asarray(im.resize((n, n), Image.LANCZOS)) / 255.
    y, x = np.mgrid[0:n, 0:n]
    knots = np.abs(np.sin(x * np.pi / 4)) * np.abs(np.sin(y * np.pi / 4 + (x // 4 % 2) * np.pi / 2))
    f = noise(n, .7, (1, 1), 30); l = noise(n, 2.2, (1, 1), 1, 14); wear = noise(n, 2., (1, 1), 1, 40)
    a = a * (.80 + .22 * knots + .05 * f + .06 * l)[..., None]
    a = mix(a, a.mean(-1, keepdims=True) * np.array((1.06, .98, .86)), .16 + .10 * wear)
    save('rug', a, knots * 1.5 + f * .8 + l * .5, .8, .96)


# name: right ascension in hours, declination in degrees, brightness in magnitudes
STARS = dict(
    Dubhe=(11.06, 61.75, 1.8), Merak=(11.03, 56.38, 2.4), Phecda=(11.90, 53.69, 2.4), Megrez=(12.26, 57.03, 3.3), Alioth=(12.90, 55.96, 1.8), Mizar=(13.40, 54.93, 2.2), Alkaid=(13.79, 49.31, 1.9),
    Polaris=(2.53, 89.26, 2.0), Yildun=(17.54, 86.59, 4.3), EpsUMi=(16.77, 82.04, 4.2), ZetUMi=(15.73, 77.79, 4.3), Kochab=(14.85, 74.16, 2.1), Pherkad=(15.35, 71.83, 3.0), EtaUMi=(16.29, 75.76, 4.9),
    Caph=(.15, 59.15, 2.3), Schedar=(.68, 56.54, 2.2), GamCas=(.95, 60.72, 2.5), Ruchbah=(1.43, 60.24, 2.7), Segin=(1.91, 63.67, 3.4),
    Alderamin=(21.31, 62.59, 2.5), Alfirk=(21.48, 70.56, 3.2), Errai=(23.66, 77.63, 3.2), IotCep=(22.83, 66.20, 3.5), ZetCep=(22.18, 58.20, 3.4),
    Deneb=(20.69, 45.28, 1.25), Sadr=(20.37, 40.26, 2.2), Gienah=(20.77, 33.97, 2.5), DelCyg=(19.75, 45.13, 2.9), Albireo=(19.51, 27.96, 3.1), EtaCyg=(19.94, 35.08, 3.9),
    Vega=(18.62, 38.78, 0.), Sheliak=(18.83, 33.36, 3.5), Sulafat=(18.98, 32.69, 3.2), DelLyr=(18.91, 36.9, 4.2), ZetLyr=(18.75, 37.6, 4.3),
    Altair=(19.85, 8.87, .8), Tarazed=(19.77, 10.61, 2.7), Alshain=(19.92, 6.41, 3.7),
    Eltanin=(17.94, 51.49, 2.2), Rastaban=(17.51, 52.30, 2.8), Grumium=(17.89, 56.87, 3.7), NuDra=(17.54, 55.18, 4.9), DelDra=(19.21, 67.66, 3.1), ZetDra=(17.15, 65.71, 3.2), EtaDra=(16.40, 61.51, 2.7), TheDra=(16.03, 58.57, 4.0), Edasich=(15.42, 58.97, 3.3), Thuban=(14.07, 64.38, 3.7), KapDra=(12.56, 69.79, 3.9), Giausar=(11.52, 69.33, 3.8), ChiDra=(18.35, 72.73, 3.6),
    Arcturus=(14.26, 19.18, 0.), Izar=(14.75, 27.07, 2.4), Seginus=(14.53, 38.31, 3.0), Nekkar=(15.03, 40.39, 3.5), DelBoo=(15.26, 33.31, 3.5), Rho=(14.53, 30.37, 3.6),
    Alphecca=(15.58, 26.71, 2.2), BetCrB=(15.46, 29.11, 3.7), TheCrB=(15.55, 31.36, 4.1), GamCrB=(15.71, 26.30, 3.8), DelCrB=(15.83, 26.07, 4.6), EpsCrB=(15.96, 26.88, 4.1),
    ZetHer=(16.69, 31.60, 2.8), EtaHer=(16.71, 38.92, 3.5), PiHer=(17.25, 36.81, 3.2), EpsHer=(17.00, 30.93, 3.9), Korneph=(16.50, 21.49, 2.8), DelHer=(17.25, 24.84, 3.1),
    Alpheratz=(.14, 29.09, 2.1), Mirach=(1.16, 35.62, 2.1), Almach=(2.06, 42.33, 2.1), DelAnd=(.66, 30.86, 3.3), Markab=(23.08, 15.21, 2.5), Scheat=(23.06, 28.08, 2.4), Algenib=(.22, 15.18, 2.8), Enif=(21.74, 9.88, 2.4), Homam=(22.69, 10.83, 3.4),
    Mirfak=(3.41, 49.86, 1.8), Algol=(3.14, 40.96, 2.1), GamPer=(3.08, 53.51, 2.9), DelPer=(3.72, 47.79, 3.0), EpsPer=(3.96, 40.01, 2.9), ZetPer=(3.90, 31.88, 2.9),
    Capella=(5.28, 46.0, .1), Menkalinan=(5.99, 44.95, 1.9), TheAur=(5.99, 37.21, 2.6), Elnath=(5.44, 28.61, 1.7), IotAur=(4.95, 33.17, 2.7), EpsAur=(5.03, 43.82, 3.0),
    Aldebaran=(4.60, 16.51, .9), Alcyone=(3.79, 24.11, 2.9), Atlas=(3.82, 24.05, 3.6), Electra=(3.75, 24.11, 3.7), Maia=(3.76, 24.37, 3.9), Merope=(3.77, 23.95, 4.2), ZetTau=(5.63, 21.14, 3.0), Hyadum=(4.33, 15.63, 3.6), Ain=(4.48, 19.18, 3.5),
    Castor=(7.58, 31.89, 1.6), Pollux=(7.76, 28.03, 1.1), Mebsuta=(6.73, 25.13, 3.0), Tejat=(6.38, 22.51, 2.9), Alhena=(6.63, 16.40, 1.9), Wasat=(7.34, 21.98, 3.5),
    Betelgeuse=(5.92, 7.41, .5), Bellatrix=(5.42, 6.35, 1.6), Alnilam=(5.60, -1.20, 1.7), Alnitak=(5.68, -1.94, 1.8), Mintaka=(5.53, -.30, 2.2), Rigel=(5.24, -8.20, .1), Saiph=(5.80, -9.67, 2.1),
    Procyon=(7.66, 5.22, .4), Regulus=(10.14, 11.97, 1.4), Algieba=(10.33, 19.84, 2.0), EtaLeo=(10.12, 16.76, 3.5), Adhafera=(10.28, 23.42, 3.4), RasElased=(9.76, 23.77, 3.0), MuLeo=(9.88, 26.01, 3.9), Denebola=(11.82, 14.57, 2.1), Zosma=(11.24, 20.52, 2.6), Chertan=(11.24, 15.43, 3.3),
    Hamal=(2.12, 23.46, 2.0), Sheratan=(1.91, 20.81, 2.6), CorCaroli=(12.93, 38.32, 2.9), Rasalhague=(17.58, 12.56, 2.1),
)
LINES = """Dubhe Merak Phecda Megrez Dubhe;Megrez Alioth Mizar Alkaid;Polaris Yildun EpsUMi ZetUMi Kochab Pherkad EtaUMi ZetUMi;Caph Schedar GamCas Ruchbah Segin;
Alderamin Alfirk Errai IotCep ZetCep Alderamin;Alfirk IotCep;Deneb Sadr EtaCyg Albireo;Gienah Sadr DelCyg;Vega ZetLyr Sheliak Sulafat DelLyr ZetLyr;Tarazed Altair Alshain;
Eltanin Rastaban NuDra Grumium Eltanin;Grumium DelDra ChiDra ZetDra EtaDra TheDra Edasich Thuban KapDra Giausar;Arcturus Izar DelBoo Nekkar Seginus Rho Arcturus;
TheCrB BetCrB Alphecca GamCrB DelCrB EpsCrB;ZetHer EtaHer PiHer EpsHer ZetHer Korneph;EpsHer DelHer;Alpheratz DelAnd Mirach Almach;Alpheratz Scheat Markab Algenib Alpheratz;Markab Homam Enif;
GamPer Mirfak DelPer EpsPer ZetPer;Mirfak Algol;Capella Menkalinan TheAur Elnath IotAur EpsAur Capella;Hyadum Aldebaran ZetTau;Hyadum Ain Elnath;Alcyone Atlas;Alcyone Maia Electra Merope Alcyone;
Castor Mebsuta Tejat;Pollux Wasat Alhena;Castor Pollux;Betelgeuse Bellatrix Mintaka Alnilam Alnitak Betelgeuse;Mintaka Rigel Saiph Alnitak;Regulus EtaLeo Algieba Adhafera MuLeo RasElased;Algieba Zosma Denebola Chertan Regulus;Zosma Chertan;Hamal Sheratan"""


def dome():
    """The northern sky, painted by hand in luminous paint. Red: paint on the dome. Green: stars. Blue: lines."""
    n = 2048; ss = 2; N = n * ss; c = N / 2
    stars, lines, milky = (Image.new('L', (N, N)) for _ in range(3))
    ds, dl, dm = (ImageDraw.Draw(i) for i in (stars, lines, milky))
    def pos(ra, dec):
        r = (90 - dec) / 104; a = ra / 24 * 2 * math.pi   # seen from below, east is to the left
        return np.array((c + r * c * math.cos(a), c - r * c * math.sin(a)))
    P = {k: pos(v[0], v[1]) for k, v in STARS.items()}
    for path in LINES.replace('\n', '').split(';'):
        q = path.split()
        for a, b in zip(q, q[1:]):
            p, e = P[a], P[b]; L = np.linalg.norm(e - p)
            if L < 60: continue
            u = (e - p) / L; pts = [p + u * (26 + (L - 52) * t) + np.array((-u[1], u[0])) * R.normal(0, 1.1) for t in np.linspace(0, 1, 9)]
            dl.line([tuple(x) for x in pts], fill=int(R.uniform(150, 230)), width=5, joint='curve')
    def star(p, m, f):
        r = 3.2 + 4.1 * max(0, 4.6 - m); w = R.random() * 3
        for k in range(5):      # a few dabs of the brush
            q = p + R.normal(0, r * .14, 2); rr = r * R.uniform(.72, 1.); ds.ellipse([q[0] - rr, q[1] - rr, q[0] + rr, q[1] + rr], fill=f)
        if m < 2.3:             # bright ones get rays
            for k in range(4):
                a = k * math.pi / 2 + .12 * w; e = np.array((math.cos(a), math.sin(a))) * r * (2.6 - .3 * m)
                s = np.array((-e[1], e[0])) / np.linalg.norm(e) * r * .32
                ds.polygon([tuple(p + s), tuple(p + e), tuple(p - s)], fill=f)
    for k, v in STARS.items(): star(P[k], v[2], 255)
    for _ in range(2600):
        r = math.sqrt(R.random()) * .985; a = R.random() * 2 * math.pi
        star(np.array((c + r * c * math.cos(a), c - r * c * math.sin(a))), R.uniform(4.3, 5.4), int(R.uniform(60, 170)))
    # Milky Way: along the galactic equator
    ngp = (12.86, 27.13); g = []
    ra0, de0 = math.radians(ngp[0] * 15), math.radians(ngp[1])
    z = np.array((math.cos(de0) * math.cos(ra0), math.cos(de0) * math.sin(ra0), math.sin(de0)))
    x = np.cross((0, 0, 1), z); x /= np.linalg.norm(x); y = np.cross(z, x)
    for t in np.linspace(0, 2 * math.pi, 900):
        for _ in range(16):
            b = R.normal(0, .085); v = (x * math.cos(t) + y * math.sin(t)) * math.cos(b) + z * math.sin(b)
            dec = math.degrees(math.asin(v[2])); ra = math.degrees(math.atan2(v[1], v[0])) / 15
            if dec < -14: continue
            p = pos(ra, dec); r = R.uniform(1.2, 5.5); dm.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=int(R.uniform(40, 200)))
    small = lambda i: np.asarray(i.resize((n, n), Image.LANCZOS)) / 255.
    m = small(milky); m = np.clip(m * .6 + gaussian_filter(m, 9) * 1.1, 0, 1)
    l = noise(n, 2.2, (1, 1), 1, 60); b = noise(n, .9, (1, 1), 6)
    base = np.clip(.5 + .11 * l + .06 * b, 0, 1)
    Image.fromarray((np.clip(np.stack([base, np.clip(small(stars) + m * .42, 0, 1), small(lines)], -1), 0, 1) * 255).astype('u1')).save(f'{OUT}/dome.webp', quality=92)
    print('dome')


def linen(): weave('linen', 96, (.70, .67, .61), (.93, .91, .86), .5, .04, .92)
def wool(): weave('wool', 40, (.50, .50, .50), (.92, .92, .92), 1.1, .14, .98)


ALL = [wood, floor, paint, iron, brass, leather, linen, wool, crust, marble, seabed, skin, rug, dome]


def run(name):
    global R
    R = np.random.default_rng(zlib.crc32(name.encode()))   # the same picture whatever else is painted
    globals()[name]()


if __name__ == '__main__':
    with Pool(6) as pool:
        pool.map(run, sys.argv[2:] or [f.__name__ for f in ALL], chunksize=1)
