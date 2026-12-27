"""Room shell: floor, walls with openings, panelling, cornice, tray ceiling,
windows, French doors, entrance door, sconces, curtains, roof and facade."""
import math
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

from lib import (B, V, T, PI, TAU, Part, add, orient, rbox, box, grid, lathe, cyl, sphere, torus, tube,
                 sweep, polygon, extrude, quad, catmull, resample, vnoise, fbm, smoothstep, arc_pts, norm)

# openings in the north wall (wall-local s == world x)
DOOR_HW, DOOR_SPRING = 1.2, 2.1
WIN_C, WIN_HW, WIN_SILL, WIN_SPRING = 3.2, 1.0, 0.5, 2.2
DADO = 1.05
CORNICE_Y = 3.38
SOFFIT_Y = 3.62
CEIL_Y = 3.9

FRAMES = {
    'n': T((0, 0, -4)),
    's': T((0, 0, 4), ry=180),
    'e': T((5, 0, 0), ry=-90),
    'w': T((-5, 0, 0), ry=90),
}


def wall_sweep(mat, profile, s0, s1, y, M, caps=True):
    """Moulding along a wall: profile (a = out from wall, b = up)."""
    sweep(mat, profile, [(s1, y, 0), (s0, y, 0)], M=M, caps=caps)


SKIRT = [(0, 0), (0.035, 0), (0.035, 0.11), (0.028, 0.125), (0.018, 0.135), (0.012, 0.16), (0, 0.165)]
RAIL = [(0, -0.03), (0.02, -0.028), (0.028, -0.012), (0.045, -0.006), (0.047, 0.012), (0.035, 0.02), (0.02, 0.03), (0, 0.032)]
CORNICE = [(0, 0), (0.022, 0.0), (0.022, 0.05), (0.052, 0.052), (0.052, 0.095), (0.075, 0.11),
           (0.105, 0.15), (0.11, 0.185), (0.15, 0.19), (0.15, 0.245), (0, 0.245)]
BEAD = [(0, 0), (0.014, 0.004), (0.022, 0.018), (0.014, 0.032), (0, 0.036)]
FRAME_P = [(-0.014, 0.0), (-0.014, 0.008), (-0.006, 0.016), (0.006, 0.016), (0.014, 0.008), (0.014, 0.0)]


def rect_frame(mat, s0, s1, y0, y1, z, profile, M):
    """Closed rectangular moulding lying on the wall plane at depth z."""
    path = [(s0, y0, z), (s1, y0, z), (s1, y1, z), (s0, y1, z)]
    sweep(mat, profile, path, up=(0, 0, 1), closed=True, M=M)


def dado(M, s0, s1, top=DADO, panel=0.92):
    """Walnut wainscot with raised fields between two s positions."""
    w = s1 - s0
    if w < 0.03:
        return
    polygon('walnut_panel', [[(s0, 0.0), (s1, 0.0), (s1, top), (s0, top)]], M=M, z=0.006)
    wall_sweep('walnut', SKIRT, s0, s1, 0.0, M)
    wall_sweep('walnut', RAIL, s0, s1, top, M)
    wall_sweep('brass', [(0.044, -0.004), (0.052, 0.002), (0.044, 0.008)], s0, s1, top, M, caps=False)
    if w < 0.3 or top < 0.6:
        if w > 0.4:
            rect_frame('walnut', s0 + 0.12, s1 - 0.12, 0.23, top - 0.1, 0.006, FRAME_P, M)
        return
    n = max(1, int(round(w / panel)))
    pw = w / n
    for i in range(n):
        a, b_ = s0 + i * pw + 0.075, s0 + (i + 1) * pw - 0.075
        if b_ - a < 0.1:
            continue
        rect_frame('walnut', a, b_, 0.25, top - 0.13, 0.006, [(p[0] * 1.3, p[1] * 1.3) for p in FRAME_P], M)
        rbox('walnut_burl', (b_ - a - 0.1, top - 0.13 - 0.25 - 0.1, 0.022), ((a + b_) / 2, (0.25 + top - 0.13) / 2, 0.006),
             r=0.01, seg=2, M=M, skip=('-z',))


def upper_frame(M, s0, s1, y0=1.2, y1=3.26):
    """Thin double brass frame with notched Deco corners on the wallpaper."""
    if s1 - s0 < 0.3:
        return
    k = 0.07
    path = [(s0 + k, y0, 0), (s1 - k, y0, 0), (s1 - k, y0 + k, 0), (s1, y0 + k, 0), (s1, y1 - k, 0),
            (s1 - k, y1 - k, 0), (s1 - k, y1, 0), (s0 + k, y1, 0), (s0 + k, y1 - k, 0), (s0, y1 - k, 0),
            (s0, y0 + k, 0), (s0 + k, y0 + k, 0)]
    prof = [(-0.009, 0), (-0.009, 0.007), (0, 0.012), (0.009, 0.007), (0.009, 0)]
    sweep('gold', prof, path, up=(0, 0, 1), closed=True, M=M)


def pilaster(M, s, y0=DADO + 0.03, y1=CORNICE_Y, w=0.15):
    rbox('ivory', (w + 0.04, 0.08, 0.05), (s, y0 + 0.04, 0.025), r=0.006, M=M, skip=('-z',))
    rbox('ivory', (w + 0.04, 0.09, 0.05), (s, y1 - 0.045, 0.025), r=0.006, M=M, skip=('-z',))
    rbox('gold', (w + 0.05, 0.018, 0.058), (s, y0 + 0.095, 0.029), r=0.004, M=M, skip=('-z',))
    rbox('gold', (w + 0.05, 0.018, 0.058), (s, y1 - 0.105, 0.029), r=0.004, M=M, skip=('-z',))
    rbox('ivory', (w, y1 - y0 - 0.18, 0.022), (s, (y0 + y1) / 2, 0.011), r=0.004, M=M, skip=('-z',))
    for k in (-1, 0, 1):
        rbox('ivory', (0.022, y1 - y0 - 0.3, 0.02), (s + k * w * 0.28, (y0 + y1) / 2, 0.022), r=0.008, seg=2, M=M, skip=('-z',))


def wall_crown(M, s0, s1):
    wall_sweep('ivory', CORNICE, s0, s1, CORNICE_Y - 0.005, M)
    wall_sweep('gold', BEAD, s0, s1, CORNICE_Y - 0.045, M, caps=False)
    wall_sweep('gold', [(0.05, 0.098), (0.062, 0.104), (0.075, 0.108)], s0, s1, CORNICE_Y - 0.008, M, caps=False)
    # dentils
    n = int((s1 - s0) / 0.09)
    for i in range(n):
        x = s0 + (i + 0.5) * (s1 - s0) / n
        rbox('ivory', (0.042, 0.038, 0.028), (x, CORNICE_Y + 0.074, 0.06), r=0.004, seg=1, M=M, skip=('-z',))


# --------------------------------------------------------------------- floor
def floor():
    with B.ctx('static', 0, 1.15):
        quad('parquet', (-5, 0, 4), (5, 0, 4), (5, 0, -4), (-5, 0, -4),
             uv=((-5, -4), (5, -4), (5, 4), (-5, 4)))
    with B.ctx('static', 0, 0.3):
        # black marble border hidden below the walls (revealed when they leave)
        for x0, x1, z0, z1 in ((-5.2, 5.2, -4.2, -4.0), (-5.2, 5.2, 4.0, 4.2), (-5.2, -5.0, -4.0, 4.0), (5.0, 5.2, -4.0, 4.0)):
            quad('marble_black', (x0, 0, z1), (x1, 0, z1), (x1, 0, z0), (x0, 0, z0),
                 uv=((x0, z0), (x1, z0), (x1, z1), (x0, z1)))
        # slab edge mouldings and underside
        path = [(-5.2, -0.3, 4.2), (5.2, -0.3, 4.2), (5.2, -0.3, -4.2), (-5.2, -0.3, -4.2)]
        sweep('facade', [(0, 0), (0.0, 0.06), (-0.04, 0.08), (-0.04, 0.2), (0, 0.22), (0, 0.3)], path, closed=True)
        quad('facade', (-5.2, -0.3, -4.2), (5.2, -0.3, -4.2), (5.2, -0.3, 4.2), (-5.2, -0.3, 4.2))
    with B.ctx('static', 0, 1.0):
        # threshold in the doorway
        rbox('marble_black', (2.4, 0.012, 0.2), (0, 0.0, -4.1), r=0.004)
        rbox('brass', (2.4, 0.008, 0.02), (0, 0.006, -4.01), r=0.003)


# --------------------------------------------------------------------- north wall
def arch_path(c, hw, y0, spring, n=28):
    """Open outline of an arched opening from bottom-left to bottom-right (CW seen from front)."""
    pts = [(c - hw, y0)]
    pts += arc_pts(c, spring, hw, PI, 0, n)
    pts += [(c + hw, y0)]
    return pts


def north_half(side):
    """side = -1 (west half) or +1 (east half). Wall-local s equals world x."""
    root = 'wall_nw' if side < 0 else 'wall_ne'
    B.def_root(root, (side * 3.2, 0, -4.1))
    M = FRAMES['n']
    sg = side
    X = lambda x: x * sg  # mirror helper: author for +side

    def poly(mat, pts, z=0.0, normal=(0, 0, 1)):
        polygon(mat, [[(X(x), y) for x, y in pts]], M=M, z=z, normal=normal)

    c, hw = WIN_C, WIN_HW
    with B.ctx(root, 0, 1.0):
        # interior face above the dado: notches for window and door
        up = [(5.0, DADO), (5.0, CEIL_Y), (0.0, CEIL_Y), (0.0, DOOR_SPRING + DOOR_HW)]
        up += [(x, y) for x, y in arc_pts(0, DOOR_SPRING, DOOR_HW, PI / 2, 0, 18)[1:]]
        up += [(DOOR_HW, DADO), (c - hw, DADO)]
        up += [(x, y) for x, y in arc_pts(c, WIN_SPRING, hw, PI, 0, 28)]
        up += [(c + hw, DADO)]
        poly('wallpaper', up)
        # dado pieces
        for a, b_ in ((DOOR_HW, c - hw), (c + hw, 5.0)):
            s0, s1 = sorted((X(a), X(b_)))
            dado(M, s0, s1)
        s0, s1 = sorted((X(c - hw), X(c + hw)))
        dado(M, s0, s1, top=WIN_SILL - 0.04)
        # window stool (inner sill)
        rbox('marble_black', (2 * hw + 0.16, 0.05, 0.3), (X(c), WIN_SILL - 0.025, -0.07), r=0.012, M=M)
        rbox('walnut', (2 * hw + 0.06, 0.05, 0.02), (X(c), WIN_SILL - 0.07, 0.012), r=0.005, M=M, skip=('-z',))
        # crown, pilaster near corner, casing around the openings
        s0, s1 = sorted((X(0.0), X(5.0)))
        wall_crown(M, s0, s1)
        pilaster(M, X(4.78), w=0.16)

        # casing: arched ivory architrave with a gold bead
        casing = [(0.0, 0.0), (0.0, 0.028), (-0.02, 0.036), (-0.05, 0.028), (-0.065, 0.038), (-0.085, 0.022), (-0.09, 0.0)]
        for cc, chw, y0, spring in ((X(c), hw, WIN_SILL, WIN_SPRING),):
            pts = arch_path(cc, chw, y0, spring)[::-1]  # CCW: a > 0 points into the opening
            sweep('ivory', casing, [(x, y, 0) for x, y in pts], up=(0, 0, 1), M=M)
            sweep('gold', [(-0.096, 0), (-0.1, 0.014), (-0.108, 0.014), (-0.112, 0)], [(x, y, 0) for x, y in pts], up=(0, 0, 1), M=M, caps=False)
            # reveals
            sweep('ivory', [(0, 0), (0, -0.2)], [(x, y, 0) for x, y in pts], up=(0, 0, 1), M=M, caps=False)
        # door casing (half of the arch)
        half = [(X(DOOR_HW), 0.0)] + [(X(x), y) for x, y in arc_pts(0, DOOR_SPRING, DOOR_HW, 0, PI / 2, 22)]
        pts = half if sg > 0 else half[::-1]
        sweep('ivory', casing, [(x, y, 0) for x, y in pts], up=(0, 0, 1), M=M)
        sweep('gold', [(-0.096, 0), (-0.1, 0.014), (-0.108, 0.014), (-0.112, 0)], [(x, y, 0) for x, y in pts], up=(0, 0, 1), M=M, caps=False)
        sweep('ivory', [(0, 0), (0, -0.2)], [(x, y, 0) for x, y in pts], up=(0, 0, 1), M=M, caps=False)
        # keystones
        ks = [(-0.07, 0.0), (0.07, 0.0), (0.1, 0.17), (-0.1, 0.17)]
        extrude('ivory', [(X(c) + x, WIN_SPRING + hw - 0.04 + y * 0.9) for x, y in ks], 0.05, M=M, bevel=0.01, back=False)
        rbox('gold', (0.03, 0.15, 0.02), (X(c), WIN_SPRING + hw + 0.04, 0.056), r=0.006, M=M)
        extrude('ivory', [(X(x), DOOR_SPRING + DOOR_HW - 0.04 + y * 0.8) for x, y in [(0, 0), (0.08, 0), (0.11, 0.15), (0, 0.15)]],
                0.05, M=M, bevel=0.008, back=False)

        window(M, X(c))
    sconce(M, X(1.68), 2.05, root)
    curtains(M, X(c), root)
    facade_north(side, root)


def window(M, c):
    """Fixed arched window: walnut-black frame, Deco glazing bars, glass."""
    hw, sill, spring = WIN_HW, WIN_SILL, WIN_SPRING
    z = -0.12
    pts = [(c - hw, sill), (c + hw, sill)] + arc_pts(c, spring, hw, 0, PI, 28)
    frame = [(0.0, -0.025), (0.06, -0.025), (0.07, -0.01), (0.07, 0.01), (0.06, 0.025), (0.0, 0.025)]
    sweep('frame_dark', frame, [(x, y, z) for x, y in pts], up=(0, 0, 1), closed=True, M=M)
    bar = lambda p0, p1, w=0.022: tube('frame_dark', resample([(p0[0], p0[1], z), (p1[0], p1[1], z)], 0.4), w / 2, 6, M=M, flat=1.0)
    # mullions
    bar((c, sill), (c, spring), 0.05)
    for k in (-0.5, 0.5):
        bar((c + k * hw, sill), (c + k * hw, spring), 0.022)
    bar((c - hw, spring), (c + hw, spring), 0.045)
    bar((c - hw, sill + 0.42), (c + hw, sill + 0.42), 0.022)
    bar((c - hw, spring - 0.3), (c + hw, spring - 0.3), 0.022)
    # sunburst in the arch
    r0 = 0.3
    arc = [(c + r0 * math.cos(a), spring + r0 * math.sin(a), z) for a in np.linspace(0, PI, 24)]
    tube('frame_dark', arc, 0.012, 6, M=M)
    arc2 = [(c + 0.68 * math.cos(a), spring + 0.68 * math.sin(a), z) for a in np.linspace(0, PI, 40)]
    tube('frame_dark', arc2, 0.009, 6, M=M)
    for i in range(1, 8):
        a = PI * i / 8
        bar((c + r0 * math.cos(a), spring + r0 * math.sin(a)), (c + (hw - 0.04) * math.cos(a), spring + (hw - 0.04) * math.sin(a)), 0.018)
    # brass knuckles
    for k in (-0.5, 0, 0.5):
        for y in (sill + 0.42, spring - 0.3):
            rbox('brass', (0.05, 0.05, 0.02), (c + k * hw, y, z + 0.018), r=0.008, M=M @ np.eye(4))
    glass = [(c - hw + 0.05, sill + 0.05), (c + hw - 0.05, sill + 0.05)] + arc_pts(c, spring, hw - 0.05, 0, PI, 32)
    x0, x1 = c - hw, c + hw
    polygon('glass_window', [glass], M=M, z=z - 0.004, uvbox=(x0, sill, x1, spring + hw))


def repaint(first, src, dst, facing):
    """Move every face of `src` parts added since `first` whose normal passes `facing` to `dst`."""
    for part in list(B.parts[first:]):
        if part.mat != src:
            continue
        hit = [bool(facing(np.mean(n, axis=0))) for n in part.N]
        if not any(hit):
            continue
        pieces = []
        for mat, want in ((src, False), (dst, True)):
            faces = [i for i, h in enumerate(hit) if h == want]
            if not faces:
                continue
            used = sorted({v for i in faces for v in part.F[i]})
            new_index = {v: k for k, v in enumerate(used)}
            piece = Part(mat, part.P[used], [tuple(new_index[v] for v in part.F[i]) for i in faces],
                         [part.N[i] for i in faces], [part.U[i] for i in faces] if part.U is not None else None,
                         [part.L[i] for i in faces], [part.C[i] for i in faces], part.name)
            piece.root, piece.atlas, piece.weight = part.root, part.atlas, part.weight
            pieces.append(piece)
        at = next(k for k, p in enumerate(B.parts) if p is part)
        B.parts[at:at + 1] = pieces


# --------------------------------------------------------------------- French doors
def french_door(side):
    name = 'door_l' if side < 0 else 'door_r'
    parent = 'wall_nw' if side < 0 else 'wall_ne'
    pivot = (side * 1.2, 0, -4.1)
    B.def_root(name, pivot, parent, {'swing': -side})
    M = FRAMES['n']
    z = -0.1
    R = DOOR_HW - 0.008
    gap = 0.004
    X = lambda x: x * side
    first_part = len(B.parts)
    with B.ctx(name, 0, 1.0):
        arc = arc_pts(0, DOOR_SPRING, R, 0, math.acos(gap / R), 22)
        outline = [(gap, 0.012), (R, 0.012)] + arc
        if side < 0:
            outline = [(-x, y) for x, y in outline][::-1]
        stile = [(0.0, -0.028), (0.085, -0.028), (0.1, -0.012), (0.1, 0.012), (0.085, 0.028), (0.0, 0.028)]
        sweep('door_lacquer', stile, [(x, y, z) for x, y in outline], up=(0, 0, 1), closed=True, M=M)
        xc = X(R / 2 + gap)
        # bottom panel
        rbox('door_lacquer', (R - 0.02, 0.4, 0.048), (xc, 0.21, z), r=0.008, M=M)
        for zz in (z + 0.027, z - 0.027):
            rbox('door_lacquer', (R - 0.3, 0.2, 0.016), (xc, 0.22, zz), r=0.007, M=M)
            rect_frame('gold', xc - (R - 0.24) / 2, xc + (R - 0.24) / 2, 0.09, 0.35, zz, [(p[0] * 0.5, p[1] * 0.5) for p in FRAME_P], M) if zz > z else None

        def bar(p0, p1, w=0.024, mat='door_lacquer'):
            tube(mat, resample([(p0[0], p0[1], z), (p1[0], p1[1], z)], 0.4), w / 2, 6, M=M, flat=1.1)

        bar((X(0.1), 1.05), (X(R - 0.08), 1.05), 0.055)
        bar((X(0.1), DOOR_SPRING), (X(R - 0.09), DOOR_SPRING), 0.04)
        for bx in (0.36, 0.84):
            bar((X(bx), 0.4), (X(bx), DOOR_SPRING))
        bar((X(0.6), 0.4), (X(0.6), 1.05), 0.016)
        bar((X(0.36), 1.82), (X(0.84), 1.82), 0.018)
        # stepped Deco diamond
        dia = [(0.6, 1.3), (0.72, 1.55), (0.6, 1.8), (0.48, 1.55)]
        for i in range(4):
            a, b_ = dia[i], dia[(i + 1) % 4]
            bar((X(a[0]), a[1]), (X(b_[0]), b_[1]), 0.014, 'gold')
        bar((X(0.6), 1.05), (X(0.6), 1.3), 0.014)
        # sunburst
        r0 = 0.42
        pts = [(X(r0 * math.cos(a)), DOOR_SPRING + r0 * math.sin(a), z) for a in np.linspace(0, PI / 2, 20)]
        tube('door_lacquer', pts, 0.014, 6, M=M)
        pts = [(X(0.78 * math.cos(a)), DOOR_SPRING + 0.78 * math.sin(a), z) for a in np.linspace(0, PI / 2, 30)]
        tube('gold', pts, 0.006, 6, M=M)
        for a in (PI * 0.125, PI * 0.25, PI * 0.375):
            bar((X(r0 * math.cos(a)), DOOR_SPRING + r0 * math.sin(a)), (X((R - 0.07) * math.cos(a)), DOOR_SPRING + (R - 0.07) * math.sin(a)), 0.018)
        # handles both sides
        for zz, d in ((z + 0.03, 1), (z - 0.03, -1)):
            rbox('brass', (0.05, 0.24, 0.012), (X(0.055), 1.05, zz), r=0.005, M=M)
            tube('brass', [(X(0.055), 1.05, zz), (X(0.055), 1.05, zz + d * 0.05), (X(0.1), 1.05, zz + d * 0.06), (X(0.17), 1.05, zz + d * 0.06)], 0.011, 8, M=M)
            sphere('brass', 0.016, (X(0.17), 1.05, zz + d * 0.06), 10, 8, M=M)
        # glass
        gl = [(gap + 0.07, 0.42), (R - 0.07, 0.42)] + arc_pts(0, DOOR_SPRING, R - 0.07, 0, math.acos(0.08 / (R - 0.07)), 20)
        if side < 0:
            gl = [(-x, y) for x, y in gl][::-1]
        x0, x1 = sorted((X(0.0), X(R)))
        polygon('glass_window', [gl], M=M, z=z - 0.003, uvbox=(x0, 0.4, x1, DOOR_SPRING + R))
    # ivory towards the room, the same dark lacquer as the window frames towards the balcony
    repaint(first_part, 'door_lacquer', 'frame_dark', lambda n: n[2] < -0.1)


# --------------------------------------------------------------------- curtains
def curtain_panel(M, c, sgn, root):
    """One tied-back velvet drape. sgn -1 left, +1 right of the window."""
    y_top, y_tie, y_bot = 3.3, 1.28, 0.015

    def edges(y):
        # distances from window centre (inner edge, outer edge)
        top = (0.52, 1.34)
        tie = (1.07, 1.3)
        bot = (0.8, 1.38)
        if y > y_tie:
            t = (y - y_tie) / (y_top - y_tie)
            k = smoothstep(0, 1, t ** 0.75)
            return tie[0] + (top[0] - tie[0]) * k, tie[1] + (top[1] - tie[1]) * t
        t = (y_tie - y) / (y_tie - y_bot)
        k = smoothstep(0, 1, t ** 0.6)
        return tie[0] + (bot[0] - tie[0]) * k, tie[1] + (bot[1] - tie[1]) * k

    folds = 6

    def fn(u, v):
        y = y_top + (y_bot - y_top) * v
        a, b_ = edges(y)
        d = a + (b_ - a) * u
        gather = 1 - math.exp(-((y - y_tie) / 0.32) ** 2)
        amp = 0.028 + 0.042 * gather
        ph = u * folds * TAU + 0.5 * math.sin(v * 4.0 + c) + 0.8 * vnoise(u * 3, v * 2.0, c)
        w = math.sin(ph)
        w = math.copysign(abs(w) ** 0.75, w)
        z = 0.135 + amp * w + 0.012 * vnoise(u * 7, v * 9, c) + (1 - gather) * 0.03 * math.sin(u * PI)
        # fabric sags towards the tieback
        sag = -0.12 * math.exp(-((y - y_tie - 0.16) / 0.2) ** 2) * (1 - u) ** 2 if y > y_tie else 0
        return (c + sgn * d, y + sag, z)

    grid('velvet_blue', fn, 96, 60, M=M, flip=sgn > 0)

    def edge_line(u, n=60):
        return [np.array(fn(u, v)) + (0, 0, 0.006) for v in np.linspace(0, 1, n)]

    tube('gold_trim', edge_line(0.0), 0.009, 6, M=M)
    # hem band at the bottom
    tube('gold_trim', [np.array(fn(u, 0.955)) + (0, 0, 0.008) for u in np.linspace(0, 1, 80)], 0.007, 5, M=M)
    # tieback rope and tassel
    xm = c + sgn * 1.185
    rope = []
    for a in np.linspace(0, TAU, 33):
        rope.append((xm + 0.135 * math.cos(a), y_tie + 0.015 * math.sin(a) - 0.03 * math.cos(a) * sgn, 0.135 + 0.085 * math.sin(a)))
    tube('gold_trim', rope, 0.014, 8, M=M, closed=True)
    tx, ty, tz = xm - sgn * 0.11, y_tie - 0.02, 0.215
    tube('gold_trim', [(xm - sgn * 0.13, y_tie, 0.17), (tx, ty, tz), (tx, ty - 0.08, tz)], 0.006, 6, M=M)
    lathe('gold_trim', [(0, -0.19), (0.032, -0.188), (0.026, -0.15), (0.017, -0.12), (0.024, -0.1), (0.016, -0.085), (0, -0.08)],
          20, pos=(tx, ty, tz), M=M, flute=(14, 0.16))


def curtains(M, c, root):
    with B.ctx(root, 0, 0.75):
        curtain_panel(M, c, -1, root)
        curtain_panel(M, c, 1, root)
        # stepped pelmet box
        rbox('velvet_blue', (2.78, 0.17, 0.2), (c, 3.31, 0.1), r=0.025, seg=3, M=M, skip=('-z',))
        rbox('velvet_blue', (1.5, 0.07, 0.19), (c, 3.205, 0.095), r=0.02, seg=2, M=M, skip=('-z',))
        for y, w in ((3.385, 2.78), (3.235, 2.78), (3.175, 1.5)):
            tube('gold_trim', [(c - w / 2, y, 0.2), (c + w / 2, y, 0.2)], 0.008, 6, M=M)
        for i in range(9):
            a = -PI / 2 + PI * (i - 4) / 10
            tube('gold', [(c, 3.245, 0.203), (c + 0.13 * math.cos(a + PI), 3.245 + 0.11 * -math.sin(a + PI) , 0.203)], 0.004, 5, M=M) if False else None
        # sunburst appliqué
        for i in range(9):
            a = PI * (i + 0.5) / 9
            tube('gold', [(c + 0.04 * math.cos(a), 3.252 + 0.04 * math.sin(a), 0.202), (c + 0.12 * math.cos(a), 3.252 + 0.12 * math.sin(a), 0.202)], 0.005, 5, M=M)
        sphere('gold', 0.022, (c, 3.252, 0.2), 14, 8, M=M, sy=1.0)
        # fringe
        for i in range(110):
            x = c - 1.37 + i * 2.74 / 109
            y = 3.228 if abs(x - c) > 0.75 else 3.168
            tube('gold_trim', [(x, y, 0.19), (x + vnoise(i * 3.1) * 0.006, y - 0.052, 0.19)], 0.004, 4, M=M, caps=False)


# --------------------------------------------------------------------- sconce
def sconce(M, s, y, root, outside=False):
    with B.ctx(root, 0, 1.0):
        d = 1
        z0 = 0.0
        rbox('brass', (0.11, 0.34, 0.025), (s, y, z0 + 0.012), r=0.01, M=M, skip=('-z',))
        rbox('brass', (0.075, 0.42, 0.018), (s, y - 0.01, z0 + 0.01), r=0.006, M=M, skip=('-z',))
        for i, (h, ang) in enumerate(((0.2, -34), (0.27, -17), (0.33, 0), (0.27, 17), (0.2, 34))):
            a = math.radians(ang)
            base = V(s, y - 0.08, z0 + 0.075)
            tip = base + V(math.sin(a) * h, math.cos(a) * h, 0)
            mid = (base + tip) / 2
            rbox('sconce_glass', (0.045, h, 0.012), (0, 0, 0), r=0.005, M=M @ T(mid, rz=-ang) @ T((0, 0, (i % 2) * 0.008)))
            tube('brass', [base, tip + V(0, 0.012, 0)], 0.004, 6, M=M @ T((0, 0, 0.014 + (i % 2) * 0.008)))
        lathe('brass', [(0, -0.07), (0.03, -0.06), (0.075, -0.02), (0.08, 0.0), (0.06, 0.012), (0, 0.012)], 24,
              pos=(s, y - 0.085, z0 + 0.07), M=M, scale_xz=(1.1, 0.75), flute=(20, 0.08))
        sphere('brass', 0.018, (s, y - 0.165, z0 + 0.07), 10, 8, M=M)
        tube('brass', [(s, y - 0.11, z0 + 0.02), (s, y - 0.11, z0 + 0.07)], 0.009, 8, M=M)
        p = M[:3, :3] @ V(s, y + 0.05, z0 + 0.13) + M[:3, 3]
        B.marker('light_sconce', p, root)


# --------------------------------------------------------------------- facade (north, seen from the balcony)
def facade_north(side, root):
    M = FRAMES['n']
    X = lambda x: x * side
    z = -0.2
    c, hw = WIN_C, WIN_HW
    with B.ctx(root, 2, 1.0):
        out = [(0.0, 0.0), (0.0, -0.3)]
        pts = [(5.2, -0.0), (5.2, 4.2), (0, 4.2), (0, DOOR_SPRING + DOOR_HW)]
        pts += arc_pts(0, DOOR_SPRING, DOOR_HW, PI / 2, 0, 18)[1:]
        pts += [(DOOR_HW, 0.0)]
        hole = [(c - hw, WIN_SILL), (c + hw, WIN_SILL)] + arc_pts(c, WIN_SPRING, hw, 0, PI, 28)
        polygon('facade', [[(X(x), y) for x, y in pts], [(X(x), y) for x, y in hole]], M=M, z=z, normal=(0, 0, -1))
        # top and outer end caps
        x5 = X(5.2)
        quad('facade', (x5, 0, z), (x5, 0, 0), (x5, CEIL_Y, 0), (x5, CEIL_Y, z), M=M) if side < 0 else \
            quad('facade', (x5, 0, 0), (x5, 0, z), (x5, CEIL_Y, z), (x5, CEIL_Y, 0), M=M)
        quad('facade', (min(X(0), x5), CEIL_Y, 0), (min(X(0), x5), CEIL_Y, z), (max(X(0), x5), CEIL_Y, z), (max(X(0), x5), CEIL_Y, 0), M=M)
        # split face at x=0 (visible when the halves part)
        x0 = 0.0
        for y0, y1 in ((DOOR_SPRING + DOOR_HW, CEIL_Y),):
            if side > 0:
                quad('walnut', (x0, y0, z), (x0, y0, 0), (x0, y1, 0), (x0, y1, z), M=M)
            else:
                quad('walnut', (x0, y0, 0), (x0, y0, z), (x0, y1, z), (x0, y1, 0), M=M)

        # stone architraves: stepped, projecting from the facade
        band = [(0.0, -0.2), (0.0, -0.265), (-0.09, -0.265), (-0.09, -0.245), (-0.16, -0.245), (-0.17, -0.22), (-0.17, -0.2)]
        wpts = [(X(x), y, 0) for x, y in arch_path(c, hw, WIN_SILL, WIN_SPRING)[::-1]]
        if side < 0:
            wpts = [(x, y, 0) for x, y in arch_path(X(c), hw, WIN_SILL, WIN_SPRING)[::-1]]
        sweep('facade_trim', band, wpts, up=(0, 0, 1), M=M)
        half = [(X(DOOR_HW), 0.0)] + [(X(x), y) for x, y in arc_pts(0, DOOR_SPRING, DOOR_HW, 0, PI / 2, 22)]
        dp = half if side > 0 else half[::-1]
        sweep('facade_trim', band, [(x, y, 0) for x, y in dp], up=(0, 0, 1), M=M)
        sweep('gold', [(-0.2, -0.2), (-0.2, -0.235), (-0.23, -0.235), (-0.23, -0.2)], [(x, y, 0) for x, y in dp], up=(0, 0, 1), M=M, caps=False)
        # sill with snow
        rbox('facade_trim', (2 * hw + 0.4, 0.1, 0.16), (X(c), WIN_SILL - 0.05, z - 0.05), r=0.015, M=M)
        snow_strip(M, X(c) - hw - 0.18, X(c) + hw + 0.18, WIN_SILL, z - 0.05, 0.14, 0.035)
        # keystones outside
        extrude('facade_trim', [(X(c) + x, WIN_SPRING + hw - 0.02 + y) for x, y in [(-0.08, 0), (0.08, 0), (0.12, 0.26), (-0.12, 0.26)]],
                0.09, M=M @ T((0, 0, z - 0.09)), bevel=0.0)
        # pilasters
        for s, w in ((4.75, 0.3), (1.73, 0.26)):
            rbox('facade_trim', (w, 3.5, 0.07), (X(s), 1.75, z - 0.02), r=0.008, M=M)
            for k in (-1, 0, 1):
                rbox('facade_trim', (0.035, 2.7, 0.05), (X(s) + k * w * 0.27, 1.75, z - 0.055), r=0.014, M=M)
            rbox('facade_trim', (w + 0.08, 0.3, 0.12), (X(s), 0.15, z - 0.04), r=0.012, M=M)
            for j, (ww, hh) in enumerate(((w + 0.06, 0.07), (w + 0.12, 0.07), (w + 0.18, 0.06))):
                rbox('facade_trim', (ww, hh, 0.1 + j * 0.025), (X(s), 3.36 + j * 0.068, z - 0.03 - j * 0.01), r=0.008, M=M)
        # frieze of gilded chevrons and the crown cornice
        x0, x1 = sorted((X(0.0), X(5.2)))
        rbox('facade_trim', (x1 - x0, 0.04, 0.06), ((x0 + x1) / 2, 3.52, z - 0.02), r=0.008, M=M)
        n = int((x1 - x0) / 0.2)
        for i in range(n):
            xx = x0 + (i + 0.5) * (x1 - x0) / n
            for k in (-1, 1):
                rbox('gold' if i % 2 == 0 else 'facade_trim', (0.11, 0.028, 0.03), (0, 0, 0), r=0.006,
                     M=M @ T((xx + k * 0.036, 3.62, z - 0.012), rz=-40 * k))
        prof = [(0, 0), (-0.07, 0.01), (-0.07, 0.07), (-0.13, 0.09), (-0.13, 0.13), (-0.22, 0.17), (-0.22, 0.24), (0.0, 0.26)]
        # a < 0 is "out of the facade" for this travel direction
        sweep('facade_trim', prof, [(x1, 3.72, z), (x0, 3.72, z)], M=M)
        snow_strip(M, x0, x1, 3.985, z - 0.1, 0.22, 0.06)
    lantern_outside(M, X(1.73), 2.25, root)


def lantern_outside(M, s, y, root):
    with B.ctx(root, 2, 1.0):
        z = -0.2
        rbox('iron', (0.09, 0.26, 0.03), (s, y, z - 0.07), r=0.008, M=M)
        tube('iron', [(s, y + 0.08, z - 0.07), (s, y + 0.18, z - 0.15), (s, y + 0.13, z - 0.22)], 0.012, 8, M=M)
        cx, cy, cz = s, y - 0.04, z - 0.22
        for dx in (-1, 1):
            for dz in (-1, 1):
                rbox('brass', (0.014, 0.24, 0.014), (cx + dx * 0.06, cy, cz + dz * 0.06), r=0.004, M=M)
        rbox('brass', (0.15, 0.022, 0.15), (cx, cy + 0.125, cz), r=0.006, M=M)
        rbox('brass', (0.14, 0.02, 0.14), (cx, cy - 0.125, cz), r=0.006, M=M)
        lathe('brass', [(0, 0), (0.09, 0), (0.05, 0.05), (0.02, 0.065), (0, 0.075)], 4, pos=(cx, cy + 0.136, cz), M=M, crease=20, a0=PI / 4, a1=PI / 4 + TAU)
        rbox('lantern_glow', (0.09, 0.2, 0.09), (cx, cy, cz), r=0.02, M=M)
        p = M[:3, :3] @ V(cx, cy, cz - 0.13) + M[:3, 3]
        B.marker('light_outlamp', p, root)


def snow_strip(M, s0, s1, y, zc, depth, h):
    """Rounded ridge of snow lying on a ledge (wall-local)."""
    L = s1 - s0

    def fn(u, v):
        x = s0 + L * u
        a = PI * v
        edge = min(1.0, u * L / 0.08, (1 - u) * L / 0.08)
        hh = h * (0.75 + 0.45 * vnoise(x * 5.0, zc * 3)) * (0.3 + 0.7 * math.sqrt(max(edge, 0)))
        zz = zc + math.cos(a) * depth / 2 * (1 + 0.06 * vnoise(x * 9, 2.0))
        return (x, y + math.sin(a) ** 0.6 * hh if 0 < v < 1 else y - 0.002, zz)

    grid('snow', fn, max(4, int(L / 0.07)), 7, M=M)


# --------------------------------------------------------------------- south, east, west walls
def plain_wall(key, root, s0, s1, outer_blind):
    """Interior face + structure + exterior face for a wall without openings."""
    M = FRAMES[key]
    with B.ctx(root, 0, 1.0):
        polygon('wallpaper', [[(s0, DADO), (s1, DADO), (s1, CEIL_Y), (s0, CEIL_Y)]], M=M)
        wall_crown(M, s0, s1)
    with B.ctx(root, 2, 0.45):
        z = -0.2
        e0, e1 = (s0 - 0.2, s1 + 0.2) if key == 's' else (s0, s1)
        polygon('facade', [[(e0, 0), (e1, 0), (e1, 4.2), (e0, 4.2)]], M=M, z=z, normal=(0, 0, -1))
        # end faces and top
        quad('facade', (e0, 0, z), (e0, 0, 0), (e0, CEIL_Y, 0), (e0, CEIL_Y, z), M=M)
        quad('facade', (e1, 0, 0), (e1, 0, z), (e1, CEIL_Y, z), (e1, CEIL_Y, 0), M=M)
        quad('walnut', (e0, CEIL_Y, 0), (e0, CEIL_Y, z), (e1, CEIL_Y, z), (e1, CEIL_Y, 0), M=M)
        prof = [(0, 0), (-0.07, 0.01), (-0.07, 0.07), (-0.13, 0.09), (-0.13, 0.13), (-0.2, 0.17), (-0.2, 0.24), (0.0, 0.26)]
        sweep('facade_trim', prof, [(e1, 3.72, z), (e0, 3.72, z)], M=M)
        sweep('facade_trim', [(0, 0), (-0.06, 0.0), (-0.06, 0.24), (0, 0.3)], [(e1, 0.0, z), (e0, 0.0, z)], M=M)
        n = max(2, int(round((e1 - e0) / 2.0)))
        for i in range(n + 1):
            x = e0 + 0.17 + i * (e1 - e0 - 0.34) / n
            rbox('facade_trim', (0.28, 3.44, 0.08), (x, 1.98, z - 0.02), r=0.01, M=M)
            for k in (-1, 0, 1):
                rbox('facade_trim', (0.032, 2.9, 0.05), (x + k * 0.075, 1.95, z - 0.06), r=0.014, M=M)
        if outer_blind:
            for i in range(n):
                x = e0 + 0.17 + (i + 0.5) * (e1 - e0 - 0.34) / n
                pts = arch_path(x, 0.45, 0.7, 2.5)[::-1]
                sweep('facade_trim', [(0.0, -0.2), (0.0, -0.245), (-0.09, -0.245), (-0.11, -0.2)], [(a, b_, 0) for a, b_ in pts], up=(0, 0, 1), M=M)
                for k in (-0.22, 0, 0.22):
                    rbox('gold', (0.012, 1.6, 0.012), (x + k, 1.55, z - 0.008), r=0.004, M=M)
                rbox('facade_trim', (1.1, 0.09, 0.12), (x, 0.65, z - 0.04), r=0.012, M=M)


def south_wall():
    root = 'wall_s'
    B.def_root(root, (0, 0, 4.1))
    plain_wall('s', root, -5.0, 5.0, False)
    M = FRAMES['s']  # local s = -world x
    with B.ctx(root, 0, 1.0):
        dado(M, -5.0, -0.72)
        dado(M, 0.72, 5.0)
        pilaster(M, -4.86, w=0.14)
        upper_frame(M, -3.9, -1.75)
        upper_frame(M, 1.75, 3.9)
        upper_frame(M, -1.0, 1.0, 3.0, 3.26) if False else None
    entrance_door(M, root)
    sconce(M, -1.32, 2.1, root)
    sconce(M, 1.32, 2.1, root)
    light_switch(M, root)


def entrance_door(M, root):
    with B.ctx(root, 0, 1.25):
        hw, h = 0.56, 2.54
        rbox('walnut_door', (2 * hw, h, 0.05), (0, h / 2, 0.015), r=0.006, M=M, skip=('-z',))
        # raised panels
        for y0, y1 in ((0.16, 0.86), (1.16, 2.38)):
            rect_frame('brass', -0.4, 0.4, y0, y1, 0.04, [(p[0] * 0.8, p[1] * 0.8) for p in FRAME_P], M)
            rect_frame('walnut', -0.36, 0.36, y0 + 0.04, y1 - 0.04, 0.04, FRAME_P, M)
        # sunburst inlay at the top, stepped diamond below
        cy = 1.98
        for i in range(11):
            a = PI * i / 10
            r1 = 0.3 if i % 2 == 0 else 0.22
            tube('brass', [(0.09 * math.cos(a), cy + 0.09 * math.sin(a), 0.043), (r1 * math.cos(a), cy + r1 * math.sin(a), 0.043)], 0.006, 6, M=M)
        tube('brass', [(0.075 * math.cos(a), cy + 0.075 * math.sin(a), 0.043) for a in np.linspace(0, PI, 24)], 0.008, 6, M=M)
        tube('brass', [(-0.32, cy, 0.043), (0.32, cy, 0.043)], 0.006, 6, M=M)
        for k in (-0.12, 0, 0.12):
            tube('brass', [(k, 0.26, 0.043), (k, 0.76 if k == 0 else 0.66, 0.043)], 0.006, 6, M=M)
        # room number
        digits(M, '365', 0.0, 1.55, 0.17, 0.047)
        # brass plate, peephole, handle
        rbox('brass', (0.46, 0.25, 0.008), (0, 1.635, 0.038), r=0.004, M=M) if False else None
        rect_frame('brass', -0.22, 0.22, 1.5, 1.77, 0.04, [(p[0] * 0.6, p[1] * 0.6) for p in FRAME_P], M)
        cyl('brass', 0.022, 0, 0.012, 16, M=M @ T((0, 1.43, 0.04), rx=90))
        hx = 0.43
        rbox('brass', (0.07, 0.3, 0.014), (hx, 1.04, 0.047), r=0.006, M=M)
        tube('brass', [(hx, 1.06, 0.05), (hx, 1.06, 0.1), (hx - 0.05, 1.06, 0.11), (hx - 0.14, 1.055, 0.11)], 0.012, 8, M=M)
        sphere('brass', 0.018, (hx - 0.14, 1.055, 0.11), 12, 8, M=M)
        cyl('brass', 0.016, 0, 0.012, 14, M=M @ T((hx, 0.93, 0.05), rx=90))
        # stepped architrave and pediment
        arch = [(0.0, 0.0), (0.0, 0.05), (-0.05, 0.05), (-0.05, 0.072), (-0.11, 0.072), (-0.11, 0.045), (-0.15, 0.045), (-0.15, 0.0)]
        sweep('ivory', arch, [(hw, 0, 0), (hw, h + 0.01, 0), (-hw, h + 0.01, 0), (-hw, 0, 0)], up=(0, 0, 1), M=M)
        sweep('gold', [(-0.158, 0), (-0.162, 0.03), (-0.172, 0.03), (-0.176, 0)], [(hw, 0, 0), (hw, h + 0.01, 0), (-hw, h + 0.01, 0), (-hw, 0, 0)], up=(0, 0, 1), M=M, caps=False)
        for j, (w, y, hh) in enumerate(((1.5, 2.76, 0.08), (1.14, 2.85, 0.08), (0.74, 2.93, 0.07))):
            rbox('ivory', (w, hh, 0.07 - j * 0.012), (0, y, 0.03 - j * 0.006), r=0.008, M=M, skip=('-z',))
            tube('gold', [(-w / 2 + 0.02, y + hh / 2, 0.066 - j * 0.012), (w / 2 - 0.02, y + hh / 2, 0.066 - j * 0.012)], 0.008, 6, M=M)
        for i in range(9):
            a = PI * (i + 0.5) / 9
            tube('gold', [(0.06 * math.cos(a), 2.975 + 0.06 * math.sin(a), 0.03), (0.25 * math.cos(a), 2.975 + 0.22 * math.sin(a), 0.03)], 0.008, 6, M=M)
    with B.ctx(root, 2, 0.4):
        rbox('walnut_door', (1.12, 2.54, 0.04), (0, 1.27, -0.215), r=0.006, M=M)
        sweep('facade_trim', [(0.0, -0.2), (0.0, -0.27), (-0.14, -0.27), (-0.14, -0.2)], [(0.56, 0, 0), (0.56, 2.55, 0), (-0.56, 2.55, 0), (-0.56, 0, 0)], up=(0, 0, 1), M=M)
        sphere('brass', 0.03, (-0.43, 1.05, -0.255), 12, 8, M=M)


DIGIT_STROKES = {
    '3': [[(0.06, 0.86), (0.24, 1.0), (0.48, 0.93), (0.52, 0.72), (0.4, 0.58), (0.22, 0.52)],
          [(0.22, 0.52), (0.42, 0.48), (0.56, 0.32), (0.52, 0.1), (0.3, 0.0), (0.06, 0.12)]],
    '6': [[(0.5, 0.96), (0.3, 0.98), (0.12, 0.78), (0.05, 0.5), (0.06, 0.22), (0.2, 0.03), (0.4, 0.02), (0.54, 0.18),
           (0.53, 0.4), (0.38, 0.52), (0.2, 0.5), (0.07, 0.36)]],
    '5': [[(0.52, 1.0), (0.12, 1.0)], [(0.12, 1.0), (0.08, 0.55)],
          [(0.08, 0.55), (0.3, 0.64), (0.5, 0.54), (0.56, 0.32), (0.48, 0.08), (0.28, 0.0), (0.05, 0.1)]],
}


def digits(M, text, cx, y, h, z, mat='brass'):
    w = 0.62 * h
    gap = 0.2 * h
    total = len(text) * w + (len(text) - 1) * gap
    x = cx - total / 2
    for ch in text:
        for stroke in DIGIT_STROKES[ch]:
            pts = [(x + px * h, y + py * h, z) for px, py in stroke]
            path = catmull(pts, 8) if len(pts) > 2 else resample(pts, 0.02)
            tube(mat, path, h * 0.052, 10, M=M, flat=0.8)
            sphere(mat, h * 0.052, path[0], 8, 6, M=M)
            sphere(mat, h * 0.052, path[-1], 8, 6, M=M)
        x += w + gap


def light_switch(M, root):
    s = -0.85  # world x = +0.85
    y = 1.2
    with B.ctx(root, 0, 2.0):
        rbox('brass', (0.11, 0.17, 0.014), (s, y, 0.013), r=0.006, seg=2, M=M, skip=('-z',))
        rbox('brass', (0.075, 0.125, 0.008), (s, y, 0.022), r=0.003, M=M, skip=('-z',))
        for dy in (-0.068, 0.068):
            sphere('brass', 0.006, (s, y + dy, 0.021), 8, 6, M=M)
        rbox('black', (0.026, 0.05, 0.006), (s, y, 0.027), r=0.002, M=M)
    B.def_root('switch_lever', (-s, y, 4 - 0.03), root)
    with B.ctx('switch_lever', 0, 2.0):
        tube('brass', [(s, y, 0.026), (s, y + 0.004, 0.066)], lambda t: 0.009 - 0.003 * t, 10, M=M)
        sphere('ivory', 0.012, (s, y + 0.004, 0.07), 12, 8, M=M)


def east_wall():
    root = 'wall_e'
    B.def_root(root, (5.1, 0, 0))
    plain_wall('e', root, -4.0, 4.0, True)
    M = FRAMES['e']  # local s = world z
    with B.ctx(root, 0, 1.0):
        dado(M, -4.0, 4.0)
        pilaster(M, -3.86)
        pilaster(M, 1.55)
        pilaster(M, -2.75)
        upper_frame(M, -2.55, 1.35, 1.2, 3.26)
        upper_frame(M, -3.7, -2.95)


def west_wall():
    root = 'wall_w'
    B.def_root(root, (-5.1, 0, 0))
    plain_wall('w', root, -4.0, 4.0, True)
    M = FRAMES['w']  # local s = -world z
    with B.ctx(root, 0, 1.0):
        # chimney breast spans world z [-1.6, 0.6] -> s [-0.6, 1.6]
        dado(M, -4.0, -0.55)  # right up to the chimney breast
        dado(M, 1.55, 4.0)
        pilaster(M, -3.86)
        pilaster(M, 3.86)
        upper_frame(M, -3.55, -1.95)
        upper_frame(M, -1.55, -0.85)
        upper_frame(M, 2.95, 3.55)
    sconce(M, -1.2, 2.0, root)
    sconce(M, 2.35, 2.0, root)


# --------------------------------------------------------------------- ceiling & roof
def ceiling():
    root = 'ceiling'
    B.def_root(root, (0, 3.9, 0))
    Y = CEIL_Y
    with B.ctx(root, 0, 0.7):
        # upper tray surface; it runs on over the cove trough to the back wall behind the lights
        quad('ceiling', (-4.7, Y, -3.7), (4.7, Y, -3.7), (4.7, Y, 3.7), (-4.7, Y, 3.7))
        back = [(-4.7, 3.7), (-4.7, -3.7), (4.7, -3.7), (4.7, 3.7)]
        for i in range(4):
            (ax, az), (bx, bz) = back[i], back[(i + 1) % 4]
            quad('ceiling', (ax, SOFFIT_Y, az), (bx, SOFFIT_Y, bz), (bx, Y, bz), (ax, Y, az))
        # soffit ring underside (facing down)
        ys = SOFFIT_Y
        outer = [(-5.0, -4.0), (5.0, -4.0), (5.0, 4.0), (-5.0, 4.0)]
        inner = [(-4.4, -3.4), (4.4, -3.4), (4.4, 3.4), (-4.4, 3.4)]
        for i in range(4):
            a, b_, c_, d = outer[i], outer[(i + 1) % 4], inner[(i + 1) % 4], inner[i]
            quad('ceiling', (a[0], ys, a[1]), (b_[0], ys, b_[1]), (c_[0], ys, c_[1]), (d[0], ys, d[1]))
        # cove lip: travel so that "left" points to the centre of the room
        path = [(-4.4, ys, -3.4), (-4.4, ys, 3.4), (4.4, ys, 3.4), (4.4, ys, -3.4)]
        lip = [(-0.02, 0.0), (0.0, 0.0), (0.0, 0.05), (0.035, 0.07), (0.035, 0.11), (0.0, 0.12), (-0.025, 0.12), (-0.025, 0.05)]
        sweep('ivory', lip, path, closed=True)
        sweep('gold', [(0.002, -0.004), (0.02, -0.004), (0.02, 0.022), (0.002, 0.04)], path, closed=True)
        sweep('gold', [(0.036, 0.078), (0.045, 0.09), (0.036, 0.102)], path, closed=True)
        # soffit panel inlay line
        p2 = [(-4.7, ys - 0.004, -3.7), (-4.7, ys - 0.004, 3.7), (4.7, ys - 0.004, 3.7), (4.7, ys - 0.004, -3.7)]
        sweep('gilt', [(-0.012, 0.0), (0.012, 0.0), (0.012, 0.006), (-0.012, 0.006)], p2, closed=True)
        # soffit rosettes
        for x in np.arange(-3.6, 3.61, 1.2):
            for z in (-3.7, 3.7):
                lathe('gold', [(0, -0.028), (0.025, -0.022), (0.07, -0.008), (0.085, 0.0)], 24, pos=(x, ys - 0.002, z), flute=(16, 0.18))
        for z in np.arange(-2.4, 2.41, 1.2):
            for x in (-4.7, 4.7):
                lathe('gold', [(0, -0.028), (0.025, -0.022), (0.07, -0.008), (0.085, 0.0)], 24, pos=(x, ys - 0.002, z), flute=(16, 0.18))
        # cove light positions
        for x in np.linspace(-3.8, 3.8, 5):
            for z in (-3.52, 3.52):
                B.marker('light_cove', (x, ys + 0.14, z), root, len=1.6, axis=0)
        for z in np.linspace(-2.6, 2.6, 4):
            for x in (-4.52, 4.52):
                B.marker('light_cove', (x, ys + 0.14, z), root, len=1.6, axis=1)

        # central medallion, stepped downwards
        lathe('ivory', [(0, Y - 0.09), (0.3, Y - 0.09), (0.33, Y - 0.07), (0.56, Y - 0.07), (0.6, Y - 0.045),
                        (1.0, Y - 0.045), (1.04, Y - 0.02), (1.3, Y - 0.02), (1.34, Y)], 96, crease=25)
        for r, y, t in ((0.315, Y - 0.085, 0.016), (0.58, Y - 0.062, 0.018), (1.02, Y - 0.036, 0.02), (1.33, Y - 0.008, 0.018)):
            torus('gold', r, t, (0, y, 0), 96, 8)
        lathe('gold', [(0, Y - 0.15), (0.05, Y - 0.14), (0.17, Y - 0.1), (0.24, Y - 0.09)], 48, flute=(24, 0.14))
        # fluted ring of petals
        for i in range(48):
            a = TAU * i / 48
            r0, r1 = 0.66, 0.95
            tube('gold', [(r0 * math.cos(a), Y - 0.047, r0 * math.sin(a)), (r1 * math.cos(a), Y - 0.047, r1 * math.sin(a))],
                 lambda t: 0.005 + 0.011 * math.sin(PI * t) ** 0.6, 6, flat=0.6)
        # sunburst rays
        for i in range(32):
            a = TAU * (i + 0.5) / 32
            r1 = 2.55 if i % 2 == 0 else 1.95
            w0, w1 = 0.014, 0.05
            ca, sa = math.cos(a), math.sin(a)
            p = lambda r, w: (r * ca - w * sa, Y - 0.006, r * sa + w * ca)
            quad('gilt', p(1.4, w0 / 2), p(1.4, -w0 / 2), p(r1, -w1 / 2), p(r1, w1 / 2))
        torus('gilt', 2.72, 0.016, (0, Y - 0.004, 0), 128, 6)
        torus('gilt', 2.82, 0.008, (0, Y - 0.002, 0), 128, 6)
        # corner fans
        for sx in (-1, 1):
            for sz in (-1, 1):
                cx, cz = sx * 4.4, sz * 3.4
                for r, t in ((0.3, 0.016), (0.62, 0.012), (0.7, 0.007)):
                    pts = [(cx - sx * r * math.cos(a), Y - 0.006, cz - sz * r * math.sin(a)) for a in np.linspace(0, PI / 2, 24)]
                    tube('gilt', pts, t, 6)
                for k in range(1, 8):
                    a = (PI / 2) * k / 8
                    tube('gilt', [(cx - sx * 0.33 * math.cos(a), Y - 0.006, cz - sz * 0.33 * math.sin(a)),
                                  (cx - sx * 0.6 * math.cos(a), Y - 0.006, cz - sz * 0.6 * math.sin(a))], 0.009, 5)
    with B.ctx(root, 2, 0.35):
        # roof: slab sides, parapet, snow, finials
        for x0, x1, z0, z1 in ((-5.2, 5.2, -4.2, -3.95), (-5.2, 5.2, 3.95, 4.2), (-5.2, -4.95, -3.95, 3.95), (4.95, 5.2, -3.95, 3.95)):
            box('facade_trim', x0, x1, 4.2, 4.5, z0, z1, r=0.015)
            box('snow', x0 + 0.02, x1 - 0.02, 4.5, 4.57, z0 + 0.02, z1 - 0.02, r=0.035, seg=3)
        for sx in (-5.07, 5.07):
            for sz in (-4.07, 4.07):
                for j, (w, h) in enumerate(((0.36, 0.16), (0.27, 0.14), (0.18, 0.13))):
                    y = 4.5 + sum((0.16, 0.14, 0.13)[:j])
                    box('facade_trim', sx - w / 2, sx + w / 2, y, y + h, sz - w / 2, sz + w / 2, r=0.02)
                lathe('gold', [(0, 0), (0.07, 0.02), (0.09, 0.09), (0.04, 0.17), (0, 0.3)], 16, pos=(sx, 4.93, sz))
        sweep('facade', [(0, 0), (0, 0.3)], [(-5.2, 3.9, -4.2), (-5.2, 3.9, 4.2), (5.2, 3.9, 4.2), (5.2, 3.9, -4.2)], closed=True) if False else None
        for x0, x1, z0, z1 in ((-5.19, 5.19, -4.19, 4.19),):  # tucked in: no z-fight with the walls
            quad('snow', (x0, 4.2, z1), (x1, 4.2, z1), (x1, 4.2, z0), (x0, 4.2, z0))
            # ring closing the slab edge
            for p0, p1 in (((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x1, z1), (x0, z1)), ((x0, z1), (x0, z0))):
                quad('facade', (p1[0], 3.9, p1[1]), (p0[0], 3.9, p0[1]), (p0[0], 4.2, p0[1]), (p1[0], 4.2, p1[1]))
        # underside of the slab outside the tray (seen once the walls are gone)
        for p in (((-5.2, -4.2), (5.2, -4.2), (5.0, -4.0), (-5.0, -4.0)), ((5.2, 4.2), (-5.2, 4.2), (-5.0, 4.0), (5.0, 4.0)),
                  ((-5.2, 4.2), (-5.2, -4.2), (-5.0, -4.0), (-5.0, 4.0)), ((5.2, -4.2), (5.2, 4.2), (5.0, 4.0), (5.0, -4.0))):
            quad('walnut', *[(a, SOFFIT_Y, b_) for a, b_ in p])


def build_shell():
    floor()
    north_half(-1)
    north_half(1)
    french_door(-1)
    french_door(1)
    south_wall()
    east_wall()
    west_wall()
    ceiling()
