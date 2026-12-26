"""Paints every texture of the room from scratch. Run: python art/textures.py"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "room")
rng = np.random.default_rng(65)
FONTS = "/System/Library/Fonts/Supplemental/"


def font(name, size):
    try:
        return ImageFont.truetype(FONTS + name, size)
    except OSError:
        return ImageFont.load_default(size)


def noise(n, cells_x, cells_y=None):
    """Tileable value-gradient noise in 0..1."""
    cells_y = cells_y or cells_x
    g = rng.uniform(0, 2 * np.pi, (cells_y, cells_x))
    gx, gy = np.cos(g), np.sin(g)
    x = np.arange(n) / n * cells_x
    y = np.arange(n) / n * cells_y
    X, Y = np.meshgrid(x, y)
    xi, yi = X.astype(int), Y.astype(int)
    fx, fy = X - xi, Y - yi
    s = lambda t: t * t * t * (t * (t * 6 - 15) + 10)

    def dot(i, j):
        a, b = (yi + j) % cells_y, (xi + i) % cells_x
        return gx[a, b] * (fx - i) + gy[a, b] * (fy - j)

    u, v = s(fx), s(fy)
    top = dot(0, 0) * (1 - u) + dot(1, 0) * u
    bot = dot(0, 1) * (1 - u) + dot(1, 1) * u
    return (top * (1 - v) + bot * v) * 0.75 + 0.5


def fbm(n, cx, cy=None, octaves=5, gain=0.5):
    cy = cy or cx
    out, amp, total = 0, 1, 0
    for o in range(octaves):
        if cx * 2**o > n // 2:
            break
        out = out + amp * noise(n, cx * 2**o, cy * 2**o)
        total += amp
        amp *= gain
    return out / total


def lerp(a, b, t):
    return np.asarray(a) + (np.asarray(b) - np.asarray(a)) * np.clip(t, 0, 1)[..., None]


def save(name, rgb, q=86, **kw):
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f"{OUT}/{name}.webp", quality=q, method=6, **kw)


def normal(name, h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    save(name, n * 0.5 + 0.5, 90)


def wood_field(n):
    """Grain along v."""
    warp = fbm(n, 3, 1, 4)
    X = np.tile(np.arange(n) / n, (n, 1))
    rings = 0.5 + 0.5 * np.sin(2 * np.pi * (X * 7 + warp * 5))
    fibre = noise(n, 128, 4) * 0.6 + noise(n, 256, 8) * 0.4
    return rings, fibre, fbm(n, 4, 1, 4)


# walnut
n = 1024
rings, fibre, big = wood_field(n)
t = rings * 0.45 + fibre * 0.5 + big * 0.35 - 0.15
wal = lerp([0.21, 0.108, 0.062], [0.56, 0.335, 0.20], t)
save("walnut", wal)
normal("walnut_n", fibre * 0.6 + rings * 0.3, 1.2)

# herringbone parquet
CELLS, L = 16, 4
idx = np.arange(n) * CELLS / n
X, Y = np.meshgrid(idx, idx)
i, j = X.astype(int), Y.astype(int)
k = (i - j) % (2 * L)
horiz = k < L
row = np.where(horiz, j, i)
start = np.where(horiz, i - k, j - (2 * L - 1 - k))
pid = (row * 31 + (start % CELLS) * 17 + horiz * 7) % 997
tone = np.random.default_rng(3).uniform(0, 1, 997)[pid]
along = np.where(horiz, k + (X - i), (2 * L - 1 - k) + (Y - j))
across = np.where(horiz, Y - j, X - i)
edge = np.minimum(np.minimum(across, 1 - across), np.minimum(along, L - along))
u = ((across * 0.13 + tone * 7.3) % 1 * n).astype(int)
v = ((along / L * 0.5 + tone * 3.1) % 1 * n).astype(int)
g = rings[v, u] * 0.35 + fibre[v, u] * 0.65
col = lerp([0.24, 0.128, 0.068], [0.60, 0.37, 0.21], g * 0.65 + tone * 0.5 - 0.12)
gap = np.clip(edge / 0.035, 0, 1)
col *= (0.35 + 0.65 * gap)[..., None]
save("parquet", col, 88)
tilt = (tone - 0.5) * 0.35 * across
normal("parquet_n", np.clip(edge / 0.06, 0, 1) * 0.9 + g * 0.10 + tilt, 1.6)

# wallpaper: peacock ground, gilded deco clouds and rays
def scallops(n, cols, rows):
    s = 2
    N = n * s
    img = np.zeros((N, N))
    Xp, Yp = np.meshgrid(np.arange(N) / N * cols, np.arange(N) / N * rows)
    done = np.zeros((N, N), bool)
    for r in range(rows + 2, -3, -1):  # nearest row in front
        off = 0.5 * (r % 2)
        dx = (Xp - off + 0.5) % 1 - 0.5
        dy = (r - Yp)
        d = np.hypot(dx, dy * 0.5)
        inside = (d < 0.5) & (dy > 0) & ~done
        arcs = np.zeros_like(d)
        for rad, w in ((0.485, 0.012), (0.445, 0.005), (0.19, 0.008), (0.10, 0.10)):
            arcs = np.maximum(arcs, np.clip(1.5 - np.abs(d - rad) / w, 0, 1) if rad > 0.1 else (d < 0.055))
        ang = np.arctan2(dx, dy * 0.5)
        ray = (np.abs(((ang / (np.pi / 14)) + 0.5) % 1 - 0.5) * (np.pi / 14) * d < 0.0035) & (d > 0.19) & (d < 0.445)
        img = np.where(inside, np.maximum(arcs, ray), img)
        done |= inside
    return np.asarray(Image.fromarray((img * 255).astype(np.uint8)).resize((n, n), Image.LANCZOS)) / 255.0


gold = scallops(n, 4, 8)
cloth = fbm(n, 8, 8, 5)
base = lerp([0.03, 0.19, 0.205], [0.05, 0.265, 0.275], cloth)
worn = np.clip(0.75 + (fbm(n, 6) - 0.5) * 1.3, 0.25, 1)
save("wallpaper", base * (1 - gold * worn)[..., None] + np.array([0.83, 0.60, 0.29]) * (gold * worn)[..., None], 88)
save("wallpaper_rm", np.stack([np.ones_like(gold), 0.78 - 0.45 * gold, gold * worn], -1), 85)
normal("wallpaper_n", gold * 0.8 + noise(n, 256) * 0.12, 0.8)

# woven cloth normal
m = 512
a = np.arange(m) / m * 64
X, Y = np.meshgrid(a, a)
over = ((X.astype(int) + Y.astype(int)) % 2) == 0
w = np.where(over, np.sin(np.pi * (Y % 1)) * (0.6 + 0.4 * np.sin(np.pi * (X % 1))), np.sin(np.pi * (X % 1)) * (0.6 + 0.4 * np.sin(np.pi * (Y % 1))))
normal("weave_n", w * 0.5 + fbm(m, 16) * 0.6, 1.4)

# velvet: soft directional pile
pile = fbm(m, 6, 6, 3) * 0.6 + noise(m, 128) * 0.4
save("velvet", np.repeat((0.72 + 0.4 * (pile - 0.3))[..., None], 3, -1), 85)

# marble
M = 1024
warp = fbm(M, 3, 3, 6)
vein = 1 - np.abs(np.sin(2 * np.pi * (np.arange(M)[None] / M * 2 + warp * 3.2)))
vein = np.clip((vein - 0.86) / 0.14, 0, 1) ** 2
mar = lerp([0.022, 0.05, 0.048], [0.05, 0.11, 0.10], fbm(M, 5))
save("marble", lerp(mar, [0.78, 0.72, 0.6], vein * 0.8 * fbm(M, 4)), 85)

# clouds: four independent tiling fields
c = [fbm(512, f, f, 7, g) for f, g in ((4, 0.52), (3, 0.5), (8, 0.55), (16, 0.5))]
c = [(x - x.min()) / (x.max() - x.min()) for x in c]
Image.fromarray((np.stack(c[:3], -1) * 255).astype(np.uint8)).save(f"{OUT}/noise.png", optimize=True)

# ---------------------------------------------------------------- drawn pieces
S = 2048
GOLD, INK, CREAM, RUST = (201, 150, 78), (13, 26, 46), (228, 208, 168), (150, 62, 38)


def polar(r, deg, c=S / 2):
    a = np.radians(deg - 90)
    return c + r * np.cos(a), c + r * np.sin(a)


# rug: compass rose
img = Image.new("RGB", (S, S), INK)
d = ImageDraw.Draw(img)
R = S / 2
for r, c, wd in ((0.985, GOLD, 26), (0.95, CREAM, 8), (0.80, GOLD, 10), (0.785, CREAM, 4), (0.36, GOLD, 8)):
    d.ellipse([R - r * R, R - r * R, R + r * R, R + r * R], outline=c, width=wd)
for q in range(72):
    a = q * 5
    d.polygon([polar(0.83 * R, a - 1.7), polar(0.93 * R, a), polar(0.83 * R, a + 1.7)], fill=GOLD if q % 2 else RUST)
for q in range(120):
    d.line([polar(0.40 * R, q * 3), polar(0.775 * R, q * 3)], fill=(24, 44, 70), width=5)
for size, off, cols in ((0.56, 45, (RUST, (96, 36, 26))), (0.76, 0, (CREAM, GOLD))):
    for q in range(4):
        a = off + q * 90
        tip, c0 = polar(size * R, a), (R, R)
        d.polygon([tip, polar(0.15 * R, a - 45), c0], fill=cols[0])
        d.polygon([tip, polar(0.15 * R, a + 45), c0], fill=cols[1])
d.ellipse([R - 0.07 * R, R - 0.07 * R, R + 0.07 * R, R + 0.07 * R], fill=INK, outline=GOLD, width=8)
rug = np.asarray(img.resize((1024, 1024), Image.LANCZOS)) / 255.0
rug = (rug**1.5) * (0.65 + 0.7 * noise(1024, 256)[..., None]) * (0.75 + 0.5 * fbm(1024, 8)[..., None])
save("rug", rug, 86)

# polar route chart
coasts = {
    "america": [(65,-168),(71,-157),(70,-141),(69,-135),(70,-125),(68,-115),(68,-105),(68,-95),(71,-95),(69,-85),(67,-82),(64,-88),(61,-94),(57,-92),(55,-82),(52,-80),(55,-77),(60,-78),(62,-74),(60,-65),(56,-61),(52,-56),(50,-60),(47,-65),(45,-64),(44,-69),(38,-75),(33,-79),(33,-117),(40,-124),(48,-124),(55,-131),(60,-146),(59,-153),(55,-163),(60,-165),(63,-163)],
    "greenland": [(60,-44),(65,-40),(70,-23),(76,-19),(81,-12),(83,-32),(82,-55),(78,-70),(76,-66),(72,-55),(66,-53)],
    "baffin": [(62,-66),(66,-62),(70,-68),(73,-80),(71,-88),(68,-75),(65,-74)],
    "ellesmere": [(76,-80),(79,-75),(83,-70),(82,-90),(77,-90)],
    "victoria": [(69,-105),(72,-105),(73,-115),(70,-117)],
    "iceland": [(63.5,-19),(65,-24),(66.3,-22),(66,-15),(64.5,-14)],
    "svalbard": [(77,16),(79,11),(80,18),(79,22)],
    "novaya": [(71,53),(74,56),(77,68),(76,62),(72,52)],
    "britain": [(50,-5),(51,1),(54,0),(58,-2),(58.5,-5),(55,-5),(52,-4.5)],
    "ireland": [(52,-10),(55,-8),(54,-6),(52,-6)],
    "eurasia": [(33,-9),(40,-9),(43,-9),(43,-2),(47,-2),(48.5,-5),(51,2),(53,6),(57,8),(57.5,10),(54,11),(54,18),(58,22),(60,29),(60,22),(63,21),(66,24),(63,18),(60,17),(56,15),(56,12),(59,10),(58,7),(62,5),(67,14),(70,20),(71,27),(69,36),(67,41),(64,37),(66,44),(68,50),(69,60),(72,70),(73,80),(76,95),(77.5,104),(74,112),(73,127),(72,140),(70,160),(69,175),(66,190),(63,180),(60,165),(52,157),(58,162),(61,158),(59,150),(54,137),(46,138),(40,128),(33,120),(33,90),(33,60),(33,27)],
}
img = Image.new("RGB", (S, S), (214, 192, 150))
d = ImageDraw.Draw(img)
RAD = 0.80 * R
proj = lambda lat, lon: polar((90 - lat) / 48 * RAD, 180 - lon)
d.ellipse([R - RAD, R - RAD, R + RAD, R + RAD], fill=(148, 172, 164))
for pts in coasts.values():
    dense = []
    for (la, lo), (lb, lo2) in zip(pts, pts[1:] + pts[:1]):
        dl = (lo2 - lo + 180) % 360 - 180
        for s in np.linspace(0, 1, 9)[:-1]:
            jit = rng.normal(0, 0.35, 2)
            dense.append(proj(la + (lb - la) * s + jit[0], lo + dl * s + jit[1]))
    d.polygon(dense, fill=(206, 176, 122), outline=(92, 62, 38))
    d.line(dense + dense[:1], fill=(92, 62, 38), width=5)
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).ellipse([R - RAD, R - RAD, R + RAD, R + RAD], fill=255)
frame = Image.new("RGB", (S, S), (20, 34, 52))
frame.paste(img, (0, 0), mask)
img = frame
d = ImageDraw.Draw(img)
for lat in (80, 70, 60, 50):
    r = (90 - lat) / 48 * RAD
    d.ellipse([R - r, R - r, R + r, R + r], outline=(110, 90, 66), width=2)
for lon in range(0, 360, 15):
    d.line([polar(0.02 * R, lon), polar(RAD, lon)], fill=(110, 90, 66), width=2)
r = 12 / 48 * RAD
for a in range(0, 360, 6):
    d.line([polar(r, a), polar(r, a + 3.6)], fill=(178, 34, 24), width=11)
d.ellipse([R - RAD, R - RAD, R + RAD, R + RAD], outline=GOLD, width=16)
d.ellipse([R - 0.985 * R, R - 0.985 * R, R + 0.985 * R, R + 0.985 * R], outline=GOLD, width=16)


def ring_text(img, text, radius, center_deg, f, fill, spacing=1.0, flip=False):
    widths = [f.getlength(ch) * spacing for ch in text]
    total = sum(widths) / radius * 180 / np.pi
    ang = center_deg - total / 2 if not flip else center_deg + total / 2
    for ch, wd in zip(text, widths):
        step = wd / radius * 180 / np.pi
        mid = ang + step / 2 if not flip else ang - step / 2
        tile = Image.new("L", (int(f.size * 2),) * 2, 0)
        ImageDraw.Draw(tile).text((f.size, f.size), ch, font=f, fill=255, anchor="mm")
        tile = tile.rotate(-mid if not flip else -mid + 180, resample=Image.BICUBIC)
        x, y = polar(radius, mid, img.size[0] / 2)
        img.paste(Image.new("RGB", tile.size, fill), (int(x - f.size), int(y - f.size)), tile)
        ang += step if not flip else -step


fut = font("Futura.ttc", 92)
ring_text(img, "ROUTE OF THE LAST MINUTE", 0.89 * R, 0, fut, (226, 186, 110), 1.12)
ring_text(img, "ALWAYS WEST  ·  78° NORTH  ·  347 KM/H", 0.89 * R, 180, font("Futura.ttc", 76), (226, 186, 110), 1.1, True)
arr = np.asarray(img.resize((1024, 1024), Image.LANCZOS)) / 255.0
save("chart", arr * (0.82 + 0.3 * fbm(1024, 5)[..., None]), 90)

# plaque around the red button
P = 1024
img = Image.new("RGB", (P, P), (22, 20, 20))
d = ImageDraw.Draw(img)
c = P / 2
d.ellipse([6, 6, P - 6, P - 6], outline=(224, 178, 96), width=14)
d.ellipse([c - 270, c - 270, c + 270, c + 270], outline=(224, 178, 96), width=8)
ring_text(img, "STOP ENGINES", 395, 0, font("Futura.ttc", 112), (240, 200, 120), 1.12)
ring_text(img, "LETS MIDNIGHT IN", 395, 180, font("Futura.ttc", 88), (232, 90, 66), 1.12, True)
for a in (90, 270):
    x, y = polar(395, a, c)
    d.regular_polygon((x, y, 34), 4, fill=(240, 200, 120))
save("plaque", np.asarray(img) / 255.0, 90)

# open ledger page spread
img = Image.new("RGB", (1024, 720), (236, 222, 190))
d = ImageDraw.Draw(img)
f1, f2 = font("Didot.ttc", 44), font("Bodoni 72 Smallcaps Book.ttf", 26)
for x0, title in ((0, "Guests of"), (512, "Room 65")):
    d.text((x0 + 256, 70), title, font=f1, fill=(70, 34, 24), anchor="mm")
    d.line([(x0 + 50, 108), (x0 + 462, 108)], fill=(150, 60, 40), width=3)
    for q in range(15):
        y = 150 + q * 35
        d.line([(x0 + 44, y), (x0 + 468, y)], fill=(150, 160, 170), width=1)
        if x0 == 0 or q < 6:
            x = x0 + 56
            end = x + rng.integers(120, 330)
            pts = [(x + s, y - 9 - 6 * np.sin(s * 0.42 + q) - 4 * np.sin(s * 0.17)) for s in range(0, end - x, 3)]
            d.line(pts, fill=(34, 40, 84), width=2)
            d.text((x0 + 462, y - 14), "11:59", font=f2, fill=(110, 60, 44), anchor="rm")
shade = 1 - 0.45 * np.exp(-(((np.arange(1024) - 512) / 40.0) ** 2))
save("ledger", np.asarray(img) / 255.0 * shade[None, :, None], 88)
print("textures done")
