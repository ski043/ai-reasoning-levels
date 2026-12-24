"""Bedside cabinet with a small brass lamp, a glass of water and a book. The worked example for the other props."""
import math

from lib import box, cyl, lathe, rod, sphere, tint, torus


def build():
    obs = []
    add = lambda o: (obs.append(o), o)[1]
    w, d, h = 0.46, 0.40, 0.56
    add(box("ns_top", (w, d, 0.026), (0, 0, h - 0.013), bevel=0.008, segments=3))
    add(box("ns_moulding", (w - 0.03, d - 0.03, 0.018), (0, 0, h - 0.035), bevel=0.007))
    for sx in (-1, 1):
        add(box("ns_side", (0.02, d - 0.05, h - 0.13), (sx * (w / 2 - 0.035), 0, h / 2 + 0.02), grain=2))
        for sy in (-1, 1):
            add(lathe("ns_foot", [(0, 0), (0.014, 0), (0.016, 0.02), (0.022, 0.07), (0.024, 0.085), (0, 0.085)], 16, (sx * (w / 2 - 0.045), sy * (d / 2 - 0.045), 0), mat="brass"))
    add(box("ns_back", (w - 0.07, 0.012, h - 0.13), (0, d / 2 - 0.032, h / 2 + 0.02), grain=2))
    add(box("ns_floor", (w - 0.05, d - 0.05, 0.02), (0, 0, 0.095)))
    add(box("ns_shelf", (w - 0.08, d - 0.07, 0.016), (0, 0.005, 0.34)))
    add(box("ns_drawer", (w - 0.085, 0.02, 0.135), (0, -d / 2 + 0.03, 0.432), bevel=0.006))
    add(sphere("ns_knob", 0.012, (0, -d / 2 + 0.004, 0.432), segments=16))
    for i, (c, t) in enumerate((((0.55, 0.16, 0.10), 0.032), ((0.14, 0.22, 0.24), 0.026), ((0.75, 0.66, 0.45), 0.02))):
        add(tint(box("ns_book", (0.20, 0.14, t), (0.01 * i, 0.02, 0.121 + 0.03 * i), (0, 0, 0.12 * (i - 1)), mat="leather", bevel=0.003), c))
    # Lamp: turned foot, thin stem, ribbed glass globe.
    x, y = -0.09, 0.05
    add(lathe("ns_lamp_foot", [(0, 0), (0.062, 0), (0.064, 0.006), (0.050, 0.012), (0.030, 0.018), (0.012, 0.034), (0.010, 0.06), (0.016, 0.07), (0.008, 0.08), (0.008, 0.17), (0.022, 0.178), (0.026, 0.19), (0.030, 0.20), (0, 0.20)], 32, (x, y, h)))
    ribs = [(0.030 + 0.046 * math.sin(math.pi * t) ** 0.8 + 0.0012 * math.cos(t * 60), 0.20 + 0.135 * t) for t in [i / 40 for i in range(41)]]
    add(lathe("ns_lamp_globe", ribs + [(0, ribs[-1][1])], 32, (x, y, h), mat="glow"))
    add(lathe("ns_lamp_cap", [(0.036, 0.330), (0.032, 0.342), (0.010, 0.350), (0.006, 0.362), (0, 0.366)], 24, (x, y, h)))
    add(torus("ns_lamp_ring", 0.031, 0.0028, (x, y, h + 0.20), sides=8, segments=32))
    # Tumbler.
    add(lathe("ns_glass", [(0, 0.004), (0.026, 0.004), (0.030, 0.0), (0.034, 0.085), (0.0325, 0.085), (0.029, 0.010), (0, 0.010)], 24, (0.13, -0.06, h), mat="glass"))
    return obs
