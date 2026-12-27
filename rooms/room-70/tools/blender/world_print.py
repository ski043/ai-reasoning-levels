"""Everything printed in the giants' world: playing cards, the matchbox label, the bottle label, the coin's relief."""

import math

from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = "/System/Library/Fonts/Supplemental/"


def font(name, size):
    return ImageFont.truetype(FONTS + name, size)


def centred(draw, xy, text, face, fill, spacing=0):
    """Text centred on a point, with optional letter spacing."""
    widths = [draw.textlength(ch, font=face) + spacing for ch in text]
    x = xy[0] - (sum(widths) - spacing) / 2
    for ch, w in zip(text, widths):
        draw.text((x, xy[1]), ch, font=face, fill=fill, anchor="lm")
        x += w


def suit_polygon(suit, cx, cy, s):
    points = []
    for i in range(80):
        t = i / 80 * 2 * math.pi
        if suit in "hs":
            x = 16 * math.sin(t) ** 3 / 17
            y = -(13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 17
            points.append((cx + x * s, cy + (y if suit == "h" else -y * 0.92 - 0.12) * s))
        else:
            x, y = [(0, -1), (0.72, 0), (0, 1), (-0.72, 0)][i // 20], None
            points.append((cx + x[0] * s, cy + x[1] * s))
    return points


def draw_suit(draw, suit, cx, cy, s, color):
    """h, s, d or c, centred, about 2 s high."""
    if suit == "c":
        for dx, dy in ((0, -0.45), (-0.47, 0.22), (0.47, 0.22)):
            draw.ellipse([cx + (dx - 0.44) * s, cy + (dy - 0.44) * s, cx + (dx + 0.44) * s, cy + (dy + 0.44) * s], fill=color)
    else:
        draw.polygon(suit_polygon(suit, cx, cy, s), fill=color)
    if suit in "cs":
        draw.polygon([(cx - 0.07 * s, cy), (cx + 0.07 * s, cy), (cx + 0.32 * s, cy + s), (cx - 0.32 * s, cy + s)], fill=color)


PIPS = {
    "A": [(0.5, 0.5)],
    "2": [(0.5, 0.2), (0.5, 0.8)],
    "5": [(0.3, 0.2), (0.7, 0.2), (0.5, 0.5), (0.3, 0.8), (0.7, 0.8)],
    "7": [(0.3, 0.2), (0.7, 0.2), (0.5, 0.35), (0.3, 0.5), (0.7, 0.5), (0.3, 0.8), (0.7, 0.8)],
    "9": [(0.3, 0.2), (0.7, 0.2), (0.3, 0.4), (0.7, 0.4), (0.5, 0.5), (0.3, 0.6), (0.7, 0.6), (0.3, 0.8), (0.7, 0.8)],
}


def rounded_mask(size, radius):
    mask = Image.new("L", (size[0] * 2, size[1] * 2), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size[0] * 2 - 1, size[1] * 2 - 1], radius * 2, fill=255)
    return mask.resize(size, Image.LANCZOS)


CARD_PIXELS = (504, 704)


def card_face(rank, suit):
    w, h = CARD_PIXELS
    image = Image.new("RGB", (w, h), (243, 236, 219))
    draw = ImageDraw.Draw(image)
    color = (178, 24, 28) if suit in "hd" else (24, 24, 28)
    corner = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    corner_draw = ImageDraw.Draw(corner)
    corner_draw.text((50, 60), rank, font=font("Didot.ttc", 84), fill=color, anchor="mm")
    draw_suit(corner_draw, suit, 50, 132, 25, color)
    for turned in (corner, corner.rotate(180)):
        image.paste(turned, (0, 0), turned)
    if rank in PIPS:
        for x, y in PIPS[rank]:
            draw_suit(draw, suit, x * w, y * h, 104 if rank == "A" else 44, color)
    else:
        draw.rectangle([96, 90, w - 96, h - 90], outline=color, width=4)
        draw.rectangle([106, 100, w - 106, h - 100], outline=(190, 146, 70), width=5)
        portrait = Image.new("RGB", (w, h), (243, 236, 219))
        draw_cat_king(ImageDraw.Draw(portrait), w / 2, h * 0.34, 92, color)
        half = portrait.crop((112, 106, w - 112, h // 2))
        image.paste(half, (112, 106))
        image.paste(half.rotate(180), (112, h - h // 2 - (106 - 0) + 106))
        draw = ImageDraw.Draw(image)
        draw.line([112, h / 2, w - 112, h / 2], fill=color, width=4)
    image.putalpha(rounded_mask((w, h), 26))
    return image


def draw_cat_head(draw, cx, cy, s, fur, eye, line):
    draw.ellipse([cx - s, cy - 0.82 * s, cx + s, cy + 0.86 * s], fill=fur)
    for k in (-1, 1):
        draw.polygon([(cx + k * 0.95 * s, cy - 0.25 * s), (cx + k * 0.86 * s, cy - 1.32 * s), (cx + k * 0.22 * s, cy - 0.72 * s)], fill=fur)
        draw.ellipse([cx + k * 0.42 * s - 0.23 * s, cy - 0.24 * s, cx + k * 0.42 * s + 0.23 * s, cy + 0.16 * s], fill=eye)
        draw.ellipse([cx + k * 0.42 * s - 0.05 * s, cy - 0.22 * s, cx + k * 0.42 * s + 0.05 * s, cy + 0.14 * s], fill=fur)
        for i in (-1, 0, 1):
            draw.line([cx + k * 0.30 * s, cy + (0.40 + 0.07 * i) * s, cx + k * 1.25 * s, cy + (0.36 + 0.22 * i) * s], fill=line, width=max(1, int(s * 0.03)))
    draw.polygon([(cx - 0.10 * s, cy + 0.26 * s), (cx + 0.10 * s, cy + 0.26 * s), (cx, cy + 0.38 * s)], fill=line)


def draw_cat_king(draw, cx, cy, s, color):
    gold = (201, 153, 66)
    draw.polygon([(cx - 1.4 * s, cy + 2.4 * s), (cx - 0.9 * s, cy + 0.6 * s), (cx + 0.9 * s, cy + 0.6 * s), (cx + 1.4 * s, cy + 2.4 * s)], fill=color)
    draw_cat_head(draw, cx, cy, s, (34, 32, 36), gold, (225, 214, 190))
    crown = [(-0.72, -0.62), (-0.86, -1.5), (-0.38, -1.05), (0, -1.65), (0.38, -1.05), (0.86, -1.5), (0.72, -0.62)]
    draw.polygon([(cx + x * s, cy + y * s) for x, y in crown], fill=gold)


def card_back():
    w, h = CARD_PIXELS
    cream, red = (240, 231, 210), (118, 20, 34)
    image = Image.new("RGB", (w, h), cream)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle([26, 26, w - 26, h - 26], 14, fill=red)
    step = 34
    pattern = Image.new("L", (w, h), 0)
    p = ImageDraw.Draw(pattern)
    for k in range(-h, w + h, step):
        p.line([k, 0, k + h, h], fill=255, width=4)
        p.line([k, 0, k - h, h], fill=255, width=4)
    inside = Image.new("L", (w, h), 0)
    ImageDraw.Draw(inside).rounded_rectangle([44, 44, w - 44, h - 44], 8, fill=255)
    image.paste(cream, (0, 0), Image.composite(pattern, Image.new("L", (w, h), 0), inside))
    draw.ellipse([w / 2 - 122, h / 2 - 122, w / 2 + 122, h / 2 + 122], fill=cream)
    draw.ellipse([w / 2 - 110, h / 2 - 110, w / 2 + 110, h / 2 + 110], fill=red)
    draw_cat_head(draw, w / 2, h / 2 + 12, 66, cream, red, red)
    image.putalpha(rounded_mask((w, h), 26))
    return image


def matchbox_label():
    """Our own brand: Katzensprung, a stone's throw in German, literally the leap of a cat."""
    w, h = 1120, 740
    red, cream, ink, gold = (172, 32, 28), (242, 226, 186), (24, 22, 30), (220, 160, 58)
    image = Image.new("RGB", (w, h), cream)
    draw = ImageDraw.Draw(image)
    draw.rectangle([22, 22, w - 22, h - 22], outline=red, width=12)
    draw.rectangle([46, 46, w - 46, h - 46], fill=red)
    cx, cy = w / 2, 372
    for i in range(32):  # sun rays
        a = i * math.pi / 16
        b = a + math.pi / 32
        draw.polygon([(cx, cy)] + [(cx + 900 * math.cos(t), cy + 900 * math.sin(t)) for t in (a, b)], fill=(190, 48, 34))
    draw.rectangle([22, 22, w - 22, h - 22], outline=cream, width=24)
    draw.rectangle([22, 22, w - 22, h - 22], outline=red, width=10)
    draw.ellipse([cx - 196, cy - 196, cx + 196, cy + 196], fill=gold)
    draw.ellipse([cx - 182, cy - 182, cx + 182, cy + 182], fill=cream)
    draw_leaping_cat(draw, cx, cy + 8, 158, ink)
    draw.rectangle([64, 52, w - 64, 168], fill=ink)
    centred(draw, (cx, 112), "KATZENSPRUNG", font("Bodoni 72.ttc", 100), cream, 11)
    draw.rectangle([64, h - 166, w - 64, h - 52], fill=ink)
    centred(draw, (cx, h - 128), "SICHERHEITS-ZÜNDHÖLZER", font("Bodoni 72.ttc", 50), gold, 6)
    centred(draw, (cx, h - 80), "50 STÜCK · FÜR DEN KLEINEN WEG IM DUNKELN", font("Bodoni 72.ttc", 30), cream, 4)
    return image


def draw_leaping_cat(draw, cx, cy, s, color):
    """A cat jumping over a small crescent moon."""
    draw.ellipse([cx - 0.52 * s, cy + 0.22 * s, cx + 0.38 * s, cy + 1.02 * s], fill=(220, 160, 58))
    draw.ellipse([cx - 0.40 * s, cy + 0.10 * s, cx + 0.52 * s, cy + 0.88 * s], fill=(242, 226, 186))

    def stroke(points, widths):
        n = 40
        for i in range(n * (len(points) - 1)):
            k, t = divmod(i / n, 1)
            k = int(k)
            a, b = points[k], points[k + 1]
            r = (widths[k] * (1 - t) + widths[k + 1] * t) * s
            x, y = cx + (a[0] * (1 - t) + b[0] * t) * s, cy + (a[1] * (1 - t) + b[1] * t) * s
            draw.ellipse([x - r, y - r, x + r, y + r], fill=color)

    stroke([(-0.60, 0.02), (-0.42, -0.14), (-0.10, -0.26), (0.22, -0.28), (0.46, -0.34)], [0.12, 0.17, 0.16, 0.15, 0.11])
    stroke([(0.40, -0.30), (0.62, -0.10), (0.86, -0.02)], [0.10, 0.055, 0.045])
    stroke([(0.32, -0.24), (0.50, 0.02), (0.72, 0.14)], [0.10, 0.055, 0.045])
    stroke([(-0.54, 0.04), (-0.72, 0.24), (-0.94, 0.34)], [0.13, 0.06, 0.045])
    stroke([(-0.46, 0.06), (-0.52, 0.30), (-0.74, 0.48)], [0.12, 0.06, 0.045])
    stroke([(-0.62, -0.04), (-0.86, -0.22), (-0.94, -0.50), (-0.80, -0.68)], [0.06, 0.045, 0.04, 0.035])
    stroke([(0.58, -0.44), (0.64, -0.43)], [0.155, 0.14])
    for x in (0.50, 0.68):
        draw.polygon([(cx + (x - 0.08) * s, cy - 0.52 * s), (cx + (x + 0.01) * s, cy - 0.78 * s), (cx + (x + 0.09) * s, cy - 0.50 * s)], fill=color)


def bottle_label():
    w, h = 1000, 620
    cream, ink, gold = (236, 224, 194), (30, 26, 24), (168, 118, 44)
    image = Image.new("RGB", (w, h), cream)
    draw = ImageDraw.Draw(image)
    draw.rectangle([20, 20, w - 20, h - 20], outline=gold, width=10)
    draw.rectangle([38, 38, w - 38, h - 38], outline=ink, width=3)
    draw_cat_head(draw, w / 2, 128, 52, ink, gold, cream)
    centred(draw, (w / 2, 258), "Schnurr & Söhne", font("Didot.ttc", 112), ink)
    centred(draw, (w / 2, 368), "GRANDE CUVÉE", font("Bodoni 72.ttc", 62), gold, 14)
    draw.line([220, 428, w - 220, 428], fill=ink, width=3)
    centred(draw, (w / 2, 476), "SEKT · EXTRA TROCKEN", font("Bodoni 72.ttc", 44), ink, 8)
    centred(draw, (w / 2, 540), "seit neun Leben", font("Didot.ttc", 44), ink)
    return image


def coin_relief(size=512):
    """Height map of the chocolate coin: a cat's head in a ring of beads."""
    n = size * 2
    image = Image.new("L", (n, n), 90)
    draw = ImageDraw.Draw(image)
    c = n / 2
    draw.ellipse([0.02 * n, 0.02 * n, 0.98 * n, 0.98 * n], fill=215)
    draw.ellipse([0.07 * n, 0.07 * n, 0.93 * n, 0.93 * n], fill=90)
    for i in range(60):
        a = i * math.pi / 30
        x, y = c + 0.385 * n * math.cos(a), c + 0.385 * n * math.sin(a)
        draw.ellipse([x - 0.012 * n, y - 0.012 * n, x + 0.012 * n, y + 0.012 * n], fill=200)
    draw_cat_head(draw, c, c + 0.03 * n, 0.225 * n, 225, 70, 80)
    return image.filter(ImageFilter.GaussianBlur(n * 0.005)).resize((size, size), Image.LANCZOS)
