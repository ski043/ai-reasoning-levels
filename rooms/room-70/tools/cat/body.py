"""Mitzi's body, neck and tail in world space, lying as a loaf on the table with the head up."""
import numpy as np

from head import head
from sdf import capsule, catmull_rom, ellipsoid, mix, polyline, smax, smin, smoothstep, vec

TABLE_Y = -12.0
HEAD_CENTRE = vec(3, 3, -82)
SPINE = catmull_rom([(3.2, 0.5, -84), (3.6, -1.2, -89), (4.4, -1.2, -97), (5.2, -2.5, -107), (5.0, -7.0, -114)], 24)

# The tail comes round the guest's left side and ends beside the bib: the shells of one mesh are not sorted,
# so the white fur behind would be painted over the black fur of the tip.
TAIL = catmull_rom([(5, -8.2, -112), (-4, -9.2, -114.5), (-12.5, -9.9, -109), (-16.2, -10.0, -98.5), (-15.2, -10.1, -88), (-11.6, -10.2, -80.0), (-7.0, -10.3, -75.9), (-4.0, -10.3, -74.6)], 40)


def tail(p):
    d, t = polyline(p, TAIL)
    return d - mix(1.75, 1.15, t) * (1 - 0.45 * smoothstep(0.9, 1.0, t)), t


def torso(p):
    d = ellipsoid(p, (4.2, -5.2, -96), (14.5, 9.6, 16))  # ribcage and belly
    for x, side in ((-5.2, -1), (13.2, 1)):
        d = smin(d, ellipsoid(p, (x, -6.2, -87.0), (6.2, 6.6, 6.6)), 5.0)  # shoulder
        d = smin(d, ellipsoid(p, (x + 1.6 * side, -6.6, -104), (6.4, 6.6, 9.5)), 4.5)  # haunch
    d = smin(d, capsule(p, (3.8, -0.8, -90), (5.0, -2.0, -106), 5.2, 5.0), 5.0)  # back
    d = smin(d, ellipsoid(p, (3.2, -6.4, -81.2), (7.6, 6.4, 5.2)), 4.0)  # chest
    # The paw that is folded under the chest.
    d = smin(d, capsule(p, (-5.5, -9.8, -83), (-1.0, -10.3, -76.6), 2.3, 1.9), 1.2)
    return d


def neck(p):
    """Neck with the ruff that slopes down to the shoulders."""
    d = capsule(p, (3.0, 1.2, -84.4), (3.6, -3.6, -87.5), 5.4, 8.4)
    return smin(d, ellipsoid(p, (3.3, -3.8, -86), (10.5, 5.2, 6.0)), 3.0)


def cat(p):
    """The whole animal without the front leg that bats."""
    d = smin(torso(p), neck(p), 3.0)
    d = smin(d, head(p - HEAD_CENTRE), 1.6)
    d = smin(d, tail(p)[0], 0.8)
    return smax(d, TABLE_Y + 0.15 - p[:, 1], 0.8)
