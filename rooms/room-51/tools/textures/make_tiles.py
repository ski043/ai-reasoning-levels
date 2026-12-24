"""Generates every tileable texture from noise. Run with Blender's bundled Python (it has numpy)."""
import os, struct, sys, zlib
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(OUT, exist_ok=True)
N = 1024


def save(name, rgb):
    a = np.clip(rgb, 0, 1)
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, 2)
    a = (a * 255 + 0.5).astype(np.uint8)
    h, w, _ = a.shape
    raw = b"".join(b"\0" + a[y].tobytes() for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(os.path.join(OUT, name + ".png"), "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def noise(seed, sx, sy=None, beta=1.0, n=N):
    """Tileable noise; sx, sy = feature size in pixels along x and y. Mean 0, deviation 1."""
    sy = sy or sx
    rng = np.random.default_rng(seed)
    f = np.fft.rfft2(rng.standard_normal((n, n)))
    fy, fx = np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None]
    r = np.sqrt((fx * sx) ** 2 + (fy * sy) ** 2)
    f *= np.exp(-r ** 2 * 4) if beta == 0 else 1 / (1 + (r * 3) ** (beta * 2))
    f[0, 0] = 0
    x = np.fft.irfft2(f, s=(n, n))
    return x / x.std()


def normal(height, strength):
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    gy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * strength
    v = np.stack([-gx, -gy, np.ones_like(height)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True) * 0.5 + 0.5


def col(h):
    return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def ramp(t, *stops):
    t = np.clip(t, 0, 1)[..., None]
    k = len(stops) - 1
    out = np.zeros(t.shape[:-1] + (3,))
    for i in range(k):
        a, b = col(stops[i]), col(stops[i + 1])
        u = np.clip(t * k - i, 0, 1)
        out = np.where(t * k >= i, a + (b - a) * u, out)
    return out


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


Y, X = np.mgrid[0:N, 0:N] / N


def wood(name, seed, stops, rings, contrast, rough, bump=1.0):
    """Grain runs along x."""
    warp = noise(seed, 900, 220, 2.2) * 0.05 + noise(seed + 1, 500, 60, 2) * 0.012
    g = np.sin((Y + warp) * 2 * np.pi * rings) * 0.5 + 0.5
    fibre = noise(seed + 2, 420, 2.2, 1.2)
    pores = smooth(noise(seed + 3, 90, 1.6, 1.4), 1.5, 2.6)
    t = 0.5 + (g - 0.5) * contrast + fibre * 0.075 + noise(seed + 4, 700, 160, 2) * 0.07
    c = ramp(t, *stops) * (1 - pores[..., None] * 0.35)
    save(name + "_c", c)
    save(name + "_r", rough + fibre * 0.05 + pores * 0.15 - (g - 0.5) * 0.08)
    save(name + "_n", normal(fibre * 0.35 - pores * 1.2 + g * 0.6, 0.5 * bump))


def knit(name, sts, rows, colour_at, fuzz=0.05):
    """Stockinette: every stitch is a V. colour_at(ix, iy) returns an rgb array for each stitch."""
    u, v = X * sts, Y * rows
    ix = np.floor(u).astype(int)
    fu = u - ix
    side = np.where(fu < 0.5, 0, 1)
    lu = np.where(side == 0, fu * 2, (1 - fu) * 2)  # 0 at the outside of a V, 1 in the middle
    vv = v + lu * 0.95  # legs run down to the middle
    iy = np.floor(vv).astype(int)
    fv = vv - iy
    d = np.sqrt(((lu - 0.5) / 0.52) ** 2 + ((fv - 0.5) / 0.60) ** 2)
    h = np.sqrt(np.clip(1 - d ** 2, 0, 1))
    strands = np.sin((fv * 3 + lu * 2.4) * 2 * np.pi) * 0.5 + 0.5
    hair = noise(91, 14, 3, 1.1)
    c = colour_at(ix % sts, iy % rows)
    shade = 0.30 + 0.70 * h ** 0.7
    save(name + "_c", c * (shade * (0.90 + 0.10 * strands) + hair * fuzz)[..., None])
    save(name + "_n", normal(h * 9 + strands * h * 1.0 + hair * 0.3, 0.33))
    save(name + "_r", 0.92 + hair * 0.02)


def weave(name, count, colour_at, bump=1.0):
    u, v = X * count, Y * count
    ix, iy = np.floor(u).astype(int), np.floor(v).astype(int)
    over = (ix + iy) % 2 == 0
    fu, fv = u - ix, v - iy
    h = np.where(over, np.sin(fv * np.pi) * (0.55 + 0.45 * np.sin(fu * np.pi)), np.sin(fu * np.pi) * (0.55 + 0.45 * np.sin(fv * np.pi)))
    n = noise(17, 8, 8, 1)
    c = colour_at(ix, iy, over) * (0.70 + 0.30 * h + n * 0.03)[..., None]
    save(name + "_c", c)
    save(name + "_n", normal(h * 3 + n * 0.2, 0.4 * bump))
    save(name + "_r", 0.88 + n * 0.02)


def brick_surface():
    """The face of one giant brick, and the mortar around it, seen from up close."""
    t = 0.5 + noise(8, 260, 260, 1.9) * 0.15 + noise(9, 5, 5, 0.8) * 0.07 + noise(16, 40, 14, 1.4) * 0.06
    soot = smooth(noise(10, 420, 420, 2), 0.4, 2.4)[..., None]
    pits = smooth(noise(12, 16, 12, 1.2), 1.5, 2.5)
    grit = smooth(noise(17, 5, 5, 0.9), 2.0, 2.9)
    c = ramp(t, "#55241a", "#8a3b26", "#ab5236", "#c4745a") * (1 - soot * 0.35) * (1 - pits * 0.45)[..., None]
    save("brick_c", c + grit[..., None] * 0.13)
    save("brick_n", normal(noise(13, 34, 34, 1.5) * 1.5 - pits * 5 + noise(14, 5, 5, 0.9) * 0.5 + grit, 0.42))
    save("brick_r", 0.88 + noise(15, 9, 9, 1) * 0.03)
    m = noise(11, 12, 12, 1.0) * 0.5 + noise(18, 120, 120, 1.8) * 0.5
    save("mortar_c", ramp(0.5 + m * 0.16, "#8a7d6c", "#b3a690", "#cbbfa8"))
    save("mortar_n", normal(noise(11, 12, 12, 1.0) * 1.6 + noise(19, 4, 4, 1) * 0.5, 0.45))
    save("mortar_r", 0.95 + m * 0.01)


def main():
    wood("birch", 100, ["#c99b62", "#dfb87f", "#efd3a2", "#f6e2bd"], 7, 0.55, 0.58)
    wood("oak", 120, ["#2b170c", "#4a2a16", "#6b4022", "#8a5832"], 9, 0.75, 0.5)
    wood("pine", 140, ["#8a5a30", "#b17c46", "#cc9a60", "#dcb27a"], 5, 0.9, 0.66, 1.4)

    n = noise(20, 340, 340, 2) * 0.35 + noise(21, 18, 18, 1.2) * 0.65
    save("plaster_c", ramp(0.55 + n * 0.13, "#b9a88c", "#d5c7ab", "#e8dec7"))
    save("plaster_n", normal(n * 2.2 + noise(22, 4, 4, 1) * 0.3, 0.45))
    save("plaster_r", 0.9 + n * 0.02)

    brick_surface()

    g = noise(30, 7, 7, 0.9)
    specks = smooth(noise(31, 13, 7, 1.0), 1.2, 1.9)
    save("cork_c", ramp(0.5 + g * 0.16 + noise(32, 60, 60, 1.6) * 0.09, "#8d5c34", "#bd8a56", "#d8ae7b", "#e6c698") * (1 - specks * 0.55)[..., None])
    save("cork_n", normal(g * 0.9 - specks * 3.4, 0.5))
    save("cork_r", 0.86 + g * 0.03)

    # Metals: colour is the reflectance, most of the interest is in the roughness.
    streak = noise(40, 600, 1.6, 1.1)
    blot = noise(41, 160, 160, 1.9)
    scratch = smooth(noise(42, 240, 1.3, 1.6) + noise(43, 1.3, 240, 1.6), 3.4, 5.0)
    save("tin_c", ramp(0.62 + streak * 0.05 + blot * 0.06, "#8f9090", "#b9b9b6", "#dcdad4"))
    save("tin_r", 0.34 + streak * 0.05 + blot * 0.05 + scratch * 0.2)
    save("tin_n", normal(streak * 0.25 - scratch * 0.8, 0.22))
    tarnish = smooth(noise(44, 90, 90, 1.5) + noise(45, 8, 8, 1) * 0.35, 0.3, 3.4)
    save("brass_c", ramp(0.60 + blot * 0.08 + streak * 0.02 - tarnish * 0.38, "#4d3415", "#8f6829", "#c9983f", "#e8c270"))
    save("brass_r", 0.27 + blot * 0.05 + tarnish * 0.26 + scratch * 0.14)
    save("brass_n", normal(blot * 0.6 - scratch * 0.7, 0.2))

    f = noise(50, 90, 3, 1.1) + noise(51, 3, 90, 1.1)
    p = noise(52, 200, 200, 2)
    save("paper_c", ramp(0.62 + f * 0.035 + p * 0.09, "#c7ac7a", "#e2cfa2", "#f1e5c6", "#f7efda"))
    save("paper_r", 0.86 + f * 0.02)
    save("paper_n", normal(f * 0.5 + p * 0.8, 0.25))
    save("card_c", ramp(0.5 + f * 0.05 + p * 0.07, "#8a6a45", "#b08c60", "#c9a679"))

    fibre = sum(noise(60 + i, *s, 1.1) for i, s in enumerate([(34, 2.2), (2.2, 34), (10, 10)]))
    grey = 0.62 + fibre * 0.07
    save("felt_c", grey)  # tint with the material colour
    save("felt_n", normal(fibre * 0.8, 0.42))
    save("felt_r", 0.96 + fibre * 0.01)

    # Knitting. One tile of "nordic" is 48 stitches by 48 rows, drawn as rows of pixels.
    red, cream, green = col("#9c1b1e"), col("#efe3cb"), col("#1f4a35")
    plain = lambda c: (lambda ix, iy: np.broadcast_to(c, ix.shape + (3,)))
    knit("knit_red", 24, 24, plain(red))
    knit("knit_cream", 24, 24, plain(cream))
    knit("knit_green", 24, 24, plain(green))
    art = [
        "wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww",
        "r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.r.",
        "wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww",
        "................................................",
        "...........w.......................w............",
        "..........www.....................www...........",
        ".....w...wwwww...w...........w...wwwww...w......",
        "....www.wwwwwww.www.........www.wwwwwww.www.....",
        ".....w...wwwww...w...........w...wwwww...w......",
        "..w.......www.......w.....w.......www.......w...",
        ".www..w..wwwww..w..www...www..w..wwwww..w..www..",
        "wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww",
        ".www..w..wwwww..w..www...www..w..wwwww..w..www..",
        "..w.......www.......w.....w.......www.......w...",
        ".....w...wwwww...w...........w...wwwww...w......",
        "....www.wwwwwww.www.........www.wwwwwww.www.....",
        ".....w...wwwww...w...........w...wwwww...w......",
        "..........www.....................www...........",
        "...........w.......................w............",
        "................................................",
        "gggggggggggggggggggggggggggggggggggggggggggggggg",
        "g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.g.",
        "gggggggggggggggggggggggggggggggggggggggggggggggg",
        "................................................",
        "................................................",
        "...ww..ww...............ww..ww..................",
        "..wwwwwwww.............wwwwwwww.................",
        "..wwwwwwww.............wwwwwwww.................",
        "...wwwwww...............wwwwww..........w.......",
        "...wrwwrwwwwww.....w....wrwwrwwwwww.....w.......",
        "...wwwwwwwwwwww....w....wwwwwwwwwwww....w.......",
        "....wwwwwwwwwwww...w.....wwwwwwwwwwww...w.......",
        ".....wwwwwwwwwwwwww.......wwwwwwwwwwwwww........",
        ".....ww.w...ww.w..........ww.w...ww.w...........",
        "................................................",
        "................................................",
        "wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww",
        "w...w...w...w...w...w...w...w...w...w...w...w...",
        "ww.www.www.www.www.www.www.www.www.www.www.www.w",
        "w...w...w...w...w...w...w...w...w...w...w...w...",
        "wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww",
        "................................................",
        ".w...w...w...w...w...w...w...w...w...w...w...w..",
        "................................................",
        "...w...w...w...w...w...w...w...w...w...w...w...w",
        "................................................",
        ".w...w...w...w...w...w...w...w...w...w...w...w..",
        "................................................",
    ]
    key = {"w": cream, ".": red, "r": red, "g": green}
    grid = np.array([[key[ch] for ch in line.ljust(48, ".")[:48]] for line in art])
    knit("nordic", 48, 48, lambda ix, iy: grid[iy, ix], 0.04)

    a, b = col("#a8201f"), col("#f3ead8")
    weave("gingham", 128, lambda ix, iy, over: np.where((np.where(over, iy, ix) // 16 % 2 == 0)[..., None], a, b))
    weave("linen", 128, lambda ix, iy, over: ramp(0.6 + noise(70, 300, 3, 1) * 0.06 * 0 + ((ix * 7 + iy * 13) % 11) / 50, "#cbbd9f", "#e9dfc8", "#f4eedd"))
    print("tiles written to", OUT)


main()
