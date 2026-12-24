"""Every material in the room. The app has a material of the same name for each of these."""
import os

import kit

TEX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "room", "tex")
M = {}
PRINTS = ("sign", "dial", "map", "gauge", "letter", "ledger", "board", "button", "switch", "volcano")


def _img(name):
    return os.path.join(TEX, name + ".webp")


def make():
    def m(name, colour="#ffffff", rough=.6, metal=0, image=None, tile=1.0, emit=None, normal=None, strength=1.0, tinted=False):
        M[name] = kit.material(name, colour, rough, metal, _img(image) if image else None, tile, emit, _img(normal) if normal else None, strength, tinted)

    m("floor", rough=.36, image="floor_c", tile=2.04, normal="floor_n")
    m("walnut", rough=.42, image="walnut_c", tile=(1.7, .85), normal="walnut_n")
    m("wallpaper", rough=.7, image="wallpaper_c", tile=.74)
    m("vault", rough=.65, image="vault_c", tile=1.75)
    m("rug", rough=.95, image="rug_c", tile=(1.92, 3.2), normal="rug_n")
    m("blanket", rough=.95, image="blanket_c", tile=1.12, normal="blanket_n")
    m("stocking", rough=.95, image="stocking_c", tile=(.36, .48), normal="stocking_n")
    m("delft", rough=.18, image="delft_c", tile=.528, normal="delft_n")
    m("wrap_fish", rough=.5, image="wrap_fish_c", tile=.3)
    m("wrap_stripe", rough=.5, image="wrap_stripe_c", tile=.24)
    m("wrap_snow", rough=.5, image="wrap_snow_c", tile=.4)
    m("brass", "#c8923f", .28, 1)
    m("copper", "#b8683c", .3, 1)
    m("iron", "#1c4a4c", .5)                # the painted hull
    m("black", "#0b0c0d", .55)
    m("velvet_red", "#7d1016", .85, normal="velvet_n", tile=.4)
    m("velvet_green", "#12402f", .85, normal="velvet_n", tile=.4)
    m("linen", "#ece4d3", .9, normal="linen_n", tile=.16)
    m("canvas", "#b39a6c", .9, normal="linen_n", tile=.12)
    m("leather", "#5b2413", .5, normal="leather_n", tile=.18)
    m("enamel", "#f0ece0", .2)
    m("plain", "#ffffff", .55, tinted=True)  # takes its colour from the object
    m("cloth", "#ffffff", .92, tinted=True, normal="linen_n", tile=.14)
    m("cloth_soft", "#ffffff", 1, tinted=True)
    m("ribbon", "#a9141c", .38)
    m("fur", "#f3efe6", 1)
    m("shell_tint", "#ffffff", .22, tinted=True)
    m("gold", "#d9a94a", .34, 1)
    m("gilt", "#e8bd63", .36, .35)          # gold leaf: brighter than brass, less of a mirror
    m("pearl", "#f4e8da", .2)
    m("iron_dark", "#25282b", .45, .6)
    m("blanket_small", rough=.95, image="blanket_c", tile=.62, normal="blanket_n")
    m("lamp", "#fff1d8", .5)                # frosted glass; glows when switched on
    m("ember", "#2a0d05", .9)
    m("glass", "#0a1a20", .05)
    m("sea", "#ffffff", .8, tinted=True)     # everything outside the window
    m("wet", "#ffffff", .06, tinted=True)
    m("glow", "#ffffff", 1, tinted=True, emit=(None, 6))
    for name in PRINTS:                      # drawn by the app, so that the lettering stays sharp
        m("print_" + name, "#e9e2cf", .45)
    return M
