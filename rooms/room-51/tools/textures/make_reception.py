"""Coin colour, roughness and normals from its height map, plus a fine normal map for the print atlas. Run after label.mjs (see the end of this file)."""
import os, struct, sys, zlib
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")


def load(name):
    raw = open(os.path.join(OUT, name + ".png"), "rb").read()
    pos, idat = 8, b""
    while pos < len(raw):
        n, kind = struct.unpack(">I4s", raw[pos : pos + 8])
        if kind == b"IHDR":
            w, h, depth, ctype = struct.unpack(">IIBB", raw[pos + 8 : pos + 18])
        if kind == b"IDAT":
            idat += raw[pos + 8 : pos + 8 + n]
        pos += n + 12
    ch = {2: 3, 6: 4, 0: 1}[ctype]
    data, stride = np.frombuffer(zlib.decompress(idat), np.uint8).reshape(h, w * ch + 1), w * ch
    out = np.zeros((h, stride), np.uint8)
    prev = bytearray(stride)
    for y in range(h):
        f, line = data[y, 0], bytearray(data[y, 1:].tobytes())
        if f == 1:
            for i in range(ch, stride):
                line[i] = (line[i] + line[i - ch]) & 255
        elif f == 2:
            line = bytearray(((np.frombuffer(bytes(line), np.uint8).astype(int) + np.frombuffer(bytes(prev), np.uint8)) & 255).astype(np.uint8).tobytes())
        elif f == 3:
            for i in range(stride):
                line[i] = (line[i] + (((line[i - ch] if i >= ch else 0) + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a, b, c = (line[i - ch] if i >= ch else 0), prev[i], (prev[i - ch] if i >= ch else 0)
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        out[y] = np.frombuffer(bytes(line), np.uint8)
        prev = line
    return out.reshape(h, w, ch).astype(float) / 255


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


def blur(a, s):
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * s) ** 2 * (fx ** 2 + fy ** 2)), s=a.shape)


def noise(seed, shape, s):
    n = blur(np.random.default_rng(seed).standard_normal(shape), s)
    return n / n.std()


def normal(height, strength):
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    gy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * strength
    v = np.stack([-gx, -gy, np.ones_like(height)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True) * 0.5 + 0.5


def coin():
    h = load("reception_coin_h")[..., 0]
    s = h.shape
    scratch = np.clip(noise(1, s, 1) * 0, 0, 1)
    rng = np.random.default_rng(3)
    yy, xx = np.mgrid[0 : s[0], 0 : s[1]]
    for _ in range(46):
        a, d, c, l = rng.uniform(0, np.pi), rng.uniform(-230, 230), rng.uniform(-200, 200), rng.uniform(12, 90)
        u, v = (xx - 256) * np.cos(a) + (yy - 256) * np.sin(a), -(xx - 256) * np.sin(a) + (yy - 256) * np.cos(a)
        scratch = np.maximum(scratch, np.exp(-(((v - d + (u - c) ** 2 * 0.0006) / 0.7) ** 2)) * (abs(u - c) < l) * rng.uniform(0.2, 0.9))
    low = np.clip((blur(h, 5) - h) * 4.5 + 0.30 + noise(5, s, 24) * 0.06, 0, 1)[..., None]
    bright, dark = np.array([0.93, 0.76, 0.42]), np.array([0.30, 0.18, 0.07])
    save("reception_coin_c", bright + (dark - bright) * low * 0.85)
    save("reception_coin_r", 0.20 + low[..., 0] * 0.32 + scratch * 0.15 + noise(6, s, 9) * 0.02)
    save("reception_coin_n", normal(h * 20 + noise(7, s, 2) * 0.05 - scratch * 0.5, 0.55))


def prints():
    """Paper fibre everywhere, grit on the striking surfaces, thread and print pressed into the card."""
    a = load("reception_print")[..., :3]
    lum = a @ np.array([0.3, 0.6, 0.1])
    s = lum.shape
    grain = noise(11, s, 0.9) * 0.10 + noise(12, s, 2.6) * 0.16
    dark = np.clip(1 - lum * 4.2, 0, 1)
    h = grain + blur(lum, 0.8) * 1.3 + dark * noise(13, s, 1.1) * 0.45
    x0, y0, w, hh = 1060, 580, 216, 256
    h[y0 : y0 + hh, x0 : x0 + w] = blur(lum, 1.2)[y0 : y0 + hh, x0 : x0 + w] * 5
    n = normal(h, 0.5)
    save("reception_print_n", (n[0::2, 0::2] + n[1::2, 0::2] + n[0::2, 1::2] + n[1::2, 1::2]) / 4)


def gloss():
    """One roughness per swatch of reception_gloss (4 x 4 cells)."""
    r = [[0.34, 0.05, 0.05, 0.05], [0.16, 0.34, 0.24, 0.46], [0.14, 0.14, 0.17, 0.30], [0.05, 0.72, 0.38, 0.40]]
    a = np.repeat(np.repeat(np.array(r), 32, 0), 32, 1)
    save("reception_gloss_r", a + noise(21, a.shape, 1.5) * 0.012)


def knurl():
    """The dimples of a thimble: 4 x 4 round pits in one tile, every second row shifted by half."""
    n = 256
    yy, xx = np.mgrid[0:n, 0:n] / n * 4
    d = np.full((n, n), 9.0)
    for row in range(-1, 6):
        for k in range(-1, 6):
            d = np.minimum(d, np.hypot(xx - k - 0.25 - 0.5 * (row % 2), yy - row - 0.5))
    pit = np.clip(1 - (d / 0.41) ** 2, 0, 1) ** 0.8
    wear, s = noise(31, (n, n), 20), (n, n)
    save("reception_knurl_n", normal(-pit * 13 + noise(32, s, 1.5) * 0.06, 0.55))
    save("reception_knurl_c", np.array([0.80, 0.765, 0.70]) * (1 - pit * 0.62 + np.exp(-(((d - 0.44) / 0.05) ** 2)) * 0.14 + wear * 0.025)[..., None])
    save("reception_knurl_r", 0.27 + pit * 0.25 + wear * 0.03)


coin()
prints()
gloss()
knurl()
# node tools/textures/label.mjs reception_print 2048 1024; ... reception_wood 2048 800; reception_notice 1536 1010; reception_book 1536 1280;
# reception_gloss 512 512; reception_needle 512 256; reception_coin_h 512 512; then .dev/Blender.app/Contents/Resources/5.3/python/bin/python3.13 tools/textures/make_reception.py
