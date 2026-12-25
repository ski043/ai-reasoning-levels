"""One table of materials, shared by the bake (albedo) and the engine (look).

tex/normal  files in public/room/tex (without extension)
color       multiplies the texture (sRGB)
rough       0 mirror .. 1 matte      metal  0..1
glow        emissive strength; "switch" ties it to a light group
double      render both faces
"""

M = {
    # architecture
    "floor": dict(tex="floor", normal="floor_n", color="#ffffff", rough=0.38),
    "boards": dict(tex="boards", normal="boards_n", color="#e9ddc9", rough=0.75),
    "wainscot": dict(tex="wainscot", normal="wainscot_n", color="#ffffff", rough=0.45),
    "wallpaper": dict(tex="wallpaper", color="#ffffff", rough=0.9),
    "beam": dict(tex="oak", normal="oak_n", color="#9a8070", rough=0.55),
    "oak": dict(tex="oak", normal="oak_n", color="#e0c2a0", rough=0.42),
    "walnut": dict(tex="walnut", normal="walnut_n", color="#e8cdb8", rough=0.34),
    "trim": dict(color="#e6dcc6", rough=0.45),
    "stone": dict(tex="stone", normal="stone_n", color="#ffffff", rough=0.82),
    "brick": dict(tex="brick", color="#ffffff", rough=0.95),
    "soot": dict(color="#171210", rough=1.0),
    "iron": dict(color="#34343a", rough=0.42, metal=0.85),
    "brass": dict(color="#c7a25a", rough=0.26, metal=1.0),
    "gold": dict(color="#dcb45e", rough=0.32, metal=1.0),
    # fabric
    "velvet_red": dict(tex="velvet", color="#7e1c27", rough=0.93, sheen=0.55, double=True),
    "velvet_gold": dict(tex="velvet", color="#b07c2c", rough=0.93, sheen=0.55),
    "velvet_green": dict(tex="velvet", color="#2d5c46", rough=0.93, sheen=0.55),
    "linen": dict(tex="linen", color="#efe5d0", rough=0.92, sheen=0.2),
    "quilt": dict(tex="quilt", normal="quilt_n", color="#ffffff", rough=0.9, sheen=0.25, double=True),
    "tartan": dict(tex="tartan", color="#ffffff", rough=0.93, sheen=0.4, double=True),
    "rug": dict(tex="rug", color="#ffffff", rough=0.97, sheen=0.2),
    "knit_red": dict(tex="knit", normal="knit_n", color="#a82533", rough=0.95, sheen=0.4),
    "knit_white": dict(tex="knit", normal="knit_n", color="#f1ece0", rough=0.95, sheen=0.3),
    "leather": dict(color="#5b2018", rough=0.45),
    # small things
    "wrap": dict(tex="wrap", color="#ffffff", rough=0.34),
    "ribbon_gold": dict(color="#d9ae58", rough=0.28, metal=0.75),
    "ribbon_red": dict(color="#b51f2d", rough=0.3),
    "ribbon_white": dict(color="#f2eee4", rough=0.35),
    "book": dict(color="#ffffff", rough=0.62),
    "paper": dict(color="#f0e7d0", rough=0.85),
    "ledger": dict(color="#f0e7d0", rough=0.85),
    "ceramic": dict(color="#ece4d4", rough=0.18),
    "ceramic_red": dict(color="#99202a", rough=0.18),
    "cocoa": dict(color="#3d2014", rough=0.15),
    "cookie": dict(color="#b77a3c", rough=0.8),
    "choc": dict(color="#2e170d", rough=0.5),
    "wax": dict(color="#efe2c6", rough=0.45),
    "black": dict(color="#141214", rough=0.4),
    # plants and animals
    "needles": dict(color="#ffffff", rough=0.78, double=True),
    "bark": dict(tex="bark", normal="bark_n", color="#ffffff", rough=0.9),
    "logend": dict(color="#b98b58", rough=0.8),
    "berry": dict(color="#b5121f", rough=0.2),
    "pot": dict(color="#8f1c25", rough=0.25),
    "fur": dict(color="#ffffff", rough=0.88, sheen=0.5),
    "pink": dict(color="#c9837f", rough=0.6),
    "whisker": dict(color="#f4eee2", rough=0.5),
    "cateye": dict(color="#101010", rough=0.1, glow=("#b7e05a", 1.5)),
    # light givers
    "shade": dict(color="#f0d9a8", rough=0.8, glow=("#ffbf6a", 2.1), switch="lamps", double=True),
    "lamp_glass": dict(color="#ffd9a0", rough=0.1, glow=("#ffb45c", 4.0), switch="lamps"),
    "ember": dict(color="#3a1004", rough=0.9, glow=("#ff5a10", 3.2), switch="fire"),
    "star": dict(color="#ffe2a0", rough=0.3, metal=0.4, glow=("#ffd072", 3.0)),
    # outdoors
    "snow": dict(tex="snow", normal="snow_n", color="#ffffff", rough=0.62, sparkle=1.0),
    "logs": dict(tex="logs", normal="logs_n", color="#d8c2ac", rough=0.8),
    "shutter": dict(color="#23503c", rough=0.5),
    "lantern_glow": dict(color="#ffd9a0", rough=0.1, glow=("#ffb050", 5.0)),
    "nose": dict(color="#8a0d0d", rough=0.2, glow=("#ff2a14", 3.5)),
    "antler": dict(color="#cbb391", rough=0.7),
    "coal": dict(color="#111114", rough=0.5),
    "carrot": dict(color="#e0772a", rough=0.6),
}


def export_table():
    out = {}
    for name, m in M.items():
        row = dict(m)
        if "glow" in row:
            row["glow"] = [row["glow"][0], row["glow"][1]]
        out[name] = row
    return out
