"""Room 67 and the village under the glass. X right, Y towards the window, Z up, metres.
Usage: room.py <work dir> build            model, unwrap, export the GLB, save the .blend
       room.py <work dir> bake <atlas> <group> <size> <samples>"""
import sys, os, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
HERE = os.path.dirname(os.path.abspath(__file__)); PUB = os.path.join(HERE, '..', 'public', 'room'); WORK = sys.argv[1]; MODE = sys.argv[2]
HX, Y0, Y1, EAVE, RIDGE = 4.2, -3.6, 3.4, 2.5, 4.9
SL = (RIDGE - EAVE) / HX; ANG = math.atan(SL); roof = lambda x: RIDGE - SL * abs(x)
P = math.pi

def build():
    sc = reset(); random.seed(67)
    T = lambda n: dict(name=n, path=os.path.join(PUB, 'tex', n + '.webp'))
    M = {}
    def m(n, *a, **k): M[n] = mat(n, *a, **k); return M[n]
    m('wallpaper', '#1c3b32', .8, tex=T('wallpaper'), tile=1.15); m('floor', '#8a5530', .38, tex=T('floor'), tile=2.3, normal='floor_n', nscale=.8)
    for i, c in enumerate(('#ffffff', '#ecd9c0', '#fff0d8')): m(f'stick{i}', c, .62, tex=T('stick'), tile=.9 + i * .23)
    m('ruler', '#d9ab55', .45, tex=T('ruler')); m('paint', '#e9dfc8', .5); m('brass', '#d9a648', .24, 1.); m('steel', '#c9ccd2', .22, 1.); m('darkwood', '#4a2716', .42, tex=None)
    m('pencil_y', '#e3a11d', .3); m('pencil_r', '#a92a25', .3); m('pencil_b', '#234b7d', .3); m('pencilwood', '#dcb27c', .7); m('lead', '#26262b', .35, .3); m('eraser', '#d98a86', .8)
    m('domino', '#15151a', .16); m('ivory', '#efe6cf', .3); m('label', '#ffffff', .6, tex=T('label')); m('striker', '#4a2a22', .9, tex=T('striker'), tile=.25); m('paperred', '#b5342a', .7); m('card', '#b9a27a', .85); m('cardblue', '#2a4668', .8)
    m('quilt', '#ffffff', .95, tex=T('quilt'), normal='quilt_n', nscale=1.); m('linen', '#efe7d8', .95, normal='wool_n', nscale=.35, tile=.5); m('rug', '#ffffff', 1., tex=T('rug'), normal='rug_n', nscale=1.2)
    m('thread_r', '#a3252b', .75); m('thread_g', '#d3b069', .7); m('thread_n', '#20355a', .75); m('spool', '#d9b384', .5, tex=T('stick'), tile=.7)
    m('cork', '#c79a62', .85, tex=T('cork'), tile=.8); m('foil', '#c9a13f', .3, 1.); m('china', '#f4f3ee', .1); m('cup', '#ffffff', .1, tex=T('cup')); m('foam', '#ffffff', .5)
    m('fir', '#1f4a2c', .85); m('berry', '#a3142b', .3); m('stamps', '#ffffff', .8, tex=T('stamps')); m('tag', '#ffffff', .8, tex=T('tag')); m('register', '#ffffff', .8, tex=T('register')); m('leather', '#5e2320', .55)
    m('watch', '#ffffff', .4, tex=T('watch')); m('watchback', '#ffffff', .3, .9, tex=T('watchback')); m('black', '#0d0d10', .4); m('walnut', '#7b4f2b', .6); m('cushion', '#8e2430', .95, normal='wool_n', nscale=.5, tile=.5)
    m('redbutton', '#d4121b', .12); m('bottle', '#0e2a18', .08); m('bottlelabel', '#ffffff', .6, tex=T('bottle')); m('wax', '#f3e9e0', .4); m('waxred', '#c5303c', .4); m('wick', '#1a1410', .9); m('wire', '#1d3324', .5)
    m('snow', '#eef3fb', .85, normal='snow_n', nscale=.8, tile=3.); m('clap', '#8c2f27', .7); m('timber', '#5a3a26', .8); m('sign', '#ffffff', .6, tex=T('sign')); m('sugar', '#fbfaf6', .8); m('cap', '#c9372c', .3, .6); m('ember', '#1b0c08', .9, emit='#ff5a14', role='ember')
    for i, c in enumerate(('#c9a57a', '#a8584a', '#6d8a8f', '#d7c08c', '#7d6a58')): m(f'house{i}', c, .9)
    m('vwin', '#1a1208', .4, emit='#ffb457', role='village'); m('lamp', '#1a1208', .4, emit='#ffd08a', role='village'); m('ice', '#a9c4dc', .08); m('chimney', '#6b4238', .9)
    BULBS = dict(a='#ffc673', r='#ff5a44', g='#5fdc84', b='#6aa0ff')
    for k, c in BULBS.items(): m(f'bulb_{k}', c, .15, emit=c, role='lamps')
    m('bulb_main', '#ffcf8f', .1, emit='#ffc27a', role='lamps'); m('tinylight', '#ffcc88', .2, emit='#ffb14d', role='always')
    m('calendar', '#ffffff', .7, role='calendar'); m('water', '#7fb0a8', .05, role='water'); m('glass', '#ffffff', .02, role='glass'); m('crystal', '#ffffff', .03, role='crystal'); m('fizz', '#e8b54c', .1, role='fizz')
    G = {'shell': [], 'stuff': [], 'out': [], 'nobake': []}; DYN = []
    lamps = []   # (group, light)
    def A(atlas, *objs, d=1.):
        for o in objs: o['d'] = d; G[atlas].append(o)
        return objs[0]
    def D(name, objs, pivot=(0, 0, 0), d=1.6, bake=True):
        o = join(objs, name) if len(objs) > 1 else objs[0]; o.name = name; o.data.name = name
        o.data.transform(Matrix.Translation(-Vector(pivot))); o.location = pivot; o['d'] = d; o['dyn'] = 1
        if bake: G['stuff'].append(o)
        DYN.append(o); return o
    vert = (P / 2, 0, 0)

    # ---------- shell ----------
    A('shell', box('floor', (2 * HX, Y1 - Y0 + .2, .1), (0, (Y0 + Y1) / 2 + .1, -.05), M['floor']), d=1.5)
    def outline_wall(outl, y, depth, mm): return prism('w', outl, depth, mm, loc=(0, y, 0), rot=vert)
    A('shell', outline_wall([(-HX, 0), (HX, 0), (HX, EAVE), (0, RIDGE), (-HX, EAVE)], Y0, .02, M['wallpaper']))
    for s in (-1, 1): A('shell', box('side', (.02, Y1 - Y0, EAVE), (s * (HX + .01), (Y0 + Y1) / 2, EAVE / 2), M['wallpaper']))
    pieces = []
    for s in (-1, 1):
        q = lambda l: [(s * x, z) for x, z in l]
        pieces += [q([(3.3, 0), (HX, 0), (HX, EAVE), (3.3, EAVE)]), q([(1.75, 0), (3.3, 0), (3.3, .85), (1.75, .85)]), q([(1.75, 2.2), (3.3, 2.2), (3.3, EAVE), (1.75, EAVE)]), q([(1., 0), (1.75, 0), (1.75, EAVE), (1., EAVE)]),
                   q([(2.2, EAVE), (HX, EAVE), (2.2, roof(2.2))]), q([(0, roof(0) - .35), (2.2, roof(2.2) - .35), (2.2, roof(2.2)), (0, roof(0))])]
    pieces += [[(-1, 2.35), (1, 2.35), (1, EAVE), (-1, EAVE)], [(-2.2, EAVE), (2.2, EAVE), (2.2, 2.7), (-2.2, 2.7)]]
    for o in pieces: A('shell', outline_wall(o, Y1 + .18, .18, M['wallpaper'])); A('out', outline_wall(o, Y1 + .22, .04, M['clap']), d=6)
    # window frames
    def fr(a, b, w=.07, dp=.29, y=Y1 + .11, mm='paint', atlas='shell', d=1.):
        a, b = Vector((a[0], y, a[1])), Vector((b[0], y, b[1])); L = (b - a).length; o = box('fr', (L + w * .98, dp, w), m=M[mm], bevel=.012, seg=1)
        return A(atlas, place(o, (a + b) / 2, (0, -math.atan2(b.z - a.z, b.x - a.x), 0)), d=d)
    for s in (-1, 1):
        for a, b in (((1.75, .85), (3.3, .85)), ((1.75, 2.2), (3.3, 2.2)), ((1.75, .85), (1.75, 2.2)), ((3.3, .85), (3.3, 2.2))): fr((s * a[0], a[1]), (s * b[0], b[1]))
        fr((s * 2.525, .85), (s * 2.525, 2.2), .04, .06); fr((s * 1.75, 1.75), (s * 3.3, 1.75), .04, .06)
        A('shell', box('sill', (1.75, .3, .05), (s * 2.525, Y1 - .06, .86), M['paint'], .015))
        fr((s * 1.022, 0), (s * 1.022, 2.35)); fr((0, roof(0) - .37), (s * 2.2, roof(2.2) - .37)); fr((s * 2.2, 2.72), (s * 2.2, roof(2.2) - .37))
        for x in (.75, 1.5): fr((s * x, 2.72), (s * x, roof(x) - .37), .045, .06)
        fr((0, 3.45), (s * 1.95, 3.45), .045, .06)
    fr((-1.022, 2.37), (1.022, 2.37)); fr((-2.2, 2.72), (2.2, 2.72)); fr((0, 2.72), (0, roof(0) - .37), .06, .08)
    gl = []
    for s in (-1, 1): gl.append(quad('g', (1.55, 1.35), M['glass'], (s * 2.525, Y1 + .1, 1.525)))
    gl.append(poly('g', [(-2.2, Y1 + .1, 2.7), (2.2, Y1 + .1, 2.7), (2.2, Y1 + .1, roof(2.2) - .35), (0, Y1 + .1, roof(0) - .35), (-2.2, Y1 + .1, roof(2.2) - .35)], [(0, 1, 2, 3, 4)], M['glass']))
    G['nobake'] += gl
    # lolly-stick wainscot with a ruler as the rail
    def stick(w, h, t, mm, both=False):
        r = w / 2; out = [(-r, h - r)] ; out = [(r, 0), *[(r * math.cos(a), h - r + r * math.sin(a)) for a in [i / 7 * P for i in range(8)]], (-r, 0)]
        if both: out = [*[(r * math.cos(a), h - r + r * math.sin(a)) for a in [i / 6 * P for i in range(7)]], *[(-r * math.cos(a), r - r * math.sin(a)) for a in [i / 6 * P for i in range(7)]]]
        return prism('st', out, t, mm, .006)
    def rail(a, b, z=1.03):
        a, b = Vector((*a, z)), Vector((*b, z)); L = (b - a).length; o = box('rail', (L, .06, .09), m=M['ruler'], bevel=.006, seg=1, uv=None); ruler_uv(o); return A('shell', place(o, (a + b) / 2, (0, 0, math.atan2(b.y - a.y, b.x - a.x))))
    def ruler_uv(o, per=4.2):
        me = o.data; uv = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap'); c = np.array([v.co[:] for v in me.vertices]); lo, hi = c.min(0), c.max(0)
        for p in me.polygons:
            ax = 2 if abs(p.normal.y) > .5 else 1
            for li in p.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co; x = hi[0] - v.x if p.normal.y > .5 else v.x - lo[0]; uv.data[li].uv = (x / per + .012, (v[ax] - lo[ax]) / (hi[ax] - lo[ax]))
    def sticks(a, b, h=.97):
        a, b = Vector((*a, 0)), Vector((*b, 0)); n = max(1, round((b - a).length / .152)); ang = math.atan2(b.y - a.y, b.x - a.x)
        for i in range(n):
            o = stick(.145, h + random.uniform(-.012, .012), .028, M[f'stick{random.randrange(3)}']); place(o, (0, .03, 0), vert); A('shell', place(o, a + (b - a) * ((i + .5) / n), (random.uniform(-.004, .004), 0, ang)))
    sticks((-HX, Y0), (-.62, Y0)); sticks((.62, Y0), (HX, Y0)); sticks((HX, Y0), (HX, Y1)); sticks((-HX, Y1), (-HX, Y0))
    rail((-HX, Y0 + .02), (-.62, Y0 + .02)); rail((.62, Y0 + .02), (HX, Y0 + .02)); rail((HX - .02, Y0), (HX - .02, Y1)); rail((-HX + .02, Y1), (-HX + .02, Y0))
    for a, b, h in ((3.34, HX, .97), (1.71, 3.34, .8), (1.08, 1.71, .97)): sticks((b, Y1), (a, Y1), h); sticks((-a, Y1), (-b, Y1), h)
    rail((HX, Y1 - .02), (3.36, Y1 - .02)); rail((-3.36, Y1 - .02), (-HX, Y1 - .02))
    # ceiling of lolly sticks, ruler rafters, a pencil as the ridge
    SLEN = math.hypot(HX, RIDGE - EAVE); n = 21
    for s in (-1, 1):
        for i in range(n):
            t = (i + .5) / n; y = Y0
            while y < Y1:
                L = random.uniform(1.6, 2.6); L = min(L, Y1 + .02 - y); 
                if Y1 - (y + L) < .5: L = Y1 + .02 - y
                o = box('cb', (SLEN / n - .008, L - .008, .03), m=M[f'stick{random.randrange(3)}'], bevel=.008, seg=1); A('shell', place(o, (s * HX * (1 - t), y + L / 2, EAVE + (RIDGE - EAVE) * t + .02), (0, s * ANG, 0)), d=.75); y += L
        for y in (-2.75, -.95, .85, 2.65):
            o = box('raf', (SLEN + .1, .05, .26), m=M['ruler'], bevel=.008, seg=1, uv=None); ruler_uv(o, 5.4); place(o, (0, 0, 0), (P / 2, 0, 0)); A('shell', place(o, (s * HX / 2, y, (EAVE + RIDGE) / 2 - .035), (0, s * ANG + (P if s < 0 else 0), 0)))
    def pencil(L, r, mm, eraser=True):
        hexa = [(r * math.cos(i / 6 * TAU), r * math.sin(i / 6 * TAU)) for i in range(6)]; os_ = [prism('pn', hexa, L, M[mm], .004)]
        os_ += [cyl('pw', r * .93, r * 2.4, M['pencilwood'], (0, 0, L - .001), 24, r2=r * .3), cyl('pl', r * .3, r * .8, M['lead'], (0, 0, L + r * 2.4 - .002), 16, r2=.004)]
        if eraser: os_ += [lathe('fe', [(r * 1.02, -.16), (r * 1.06, -.14), (r * 1.0, -.12), (r * 1.06, -.09), (r, -.06), (r * 1.06, -.03), (r * 1.02, 0)], M['brass'], 24), cyl('er', r * .95, .14, M['eraser'], (0, 0, -.29), 24, .03)]
        return os_
    for o in pencil(5.9, .12, 'pencil_y'): place(o, (0, Y0 + .38, RIDGE - .16), (-P / 2, 0, 0)); A('shell', o)
    for s, c in ((-1, 'pencil_b'), (1, 'pencil_r')):
        for o in pencil(2.35, .1, c, False): A('shell', place(o, (s * 1.56, Y1 - .1, 0)))
    # the door is a domino: six and seven
    A('shell', box('door', (1.12, .1, 2.2), (0, Y0 + .05, 1.1), M['domino'], .05, 4), box('dl', (.96, .012, .02), (0, Y0 + .102, 1.1), M['ivory'], .004), sphere('dk', .035, M['brass'], (0, Y0 + .105, 1.1), 16, 8, (1, .5, 1)), sphere('knob', .045, M['brass'], (.45, Y0 + .14, .98), 16, 10))
    for x in (-.6, .6): A('shell', box('df', (.09, .12, 2.33), (x, Y0 + .05, 1.165), M['paint'], .015))
    A('shell', box('df', (1.3, .12, .09), (0, Y0 + .05, 2.29), M['paint'], .015))
    pips = [(-.3, z) for z in (.33, 0, -.33)] + [(.3, z) for z in (.33, 0, -.33)]
    for dz, pp in ((1.63, pips), (.57, pips + [(0, 0)])):
        for x, z in pp: A('shell', cyl('pip', .082, .014, M['ivory'], (-x, Y0 + .1, dz + z), 20, .005, (-P / 2, 0, 0)))
    # rug
    A('shell', box('rugb', (2.24, 2.66, .02), (-.05, .15, .011), M['thread_r'], .008), d=.5); o = poly('rug', [(-1.17, -1.18, .0225), (1.07, -1.18, .0225), (1.07, 1.48, .0225), (-1.17, 1.48, .0225)], [(0, 1, 2, 3)], M['rug'], [(0, 0), (1, 0), (1, 1), (0, 1)]); A('shell', o, d=1.5)
    for s, y in ((-1, -1.18), (1, 1.48)):
        for i in range(44): x = -1.14 + i * .0505; A('shell', tube('fr', [(x, y, .015), (x + random.uniform(-.01, .01), y + s * .05, .02), (x + random.uniform(-.02, .02), y + s * .1, .008)], .008, M['linen'], 5), d=.4)

    # ---------- bed: a matchbox ----------
    bx, by = -3.75, .1
    A('stuff', box('sleeve', (.4, 2.06, 1.62), (bx - .2, by, .81), M['paperred'], .015), box('stA', (.36, .012, 1.56), (bx - .2, by + 1.032, .81), M['striker']), box('stB', (.36, .012, 1.56), (bx - .2, by - 1.032, .81), M['striker']))
    o = quad('label', (1.98, 1.49), M['label']); A('stuff', place(o, (bx + .003, by, .83), (0, 0, P / 2)), d=1.6)
    L, W, H, t = 2.35, 1.96, .4, .035
    for sz, c in (((L, t, H), (L / 2, -W / 2 + t / 2)), ((L, t, H), (L / 2, W / 2 - t / 2)), ((t, W, H), (L - t / 2, 0))): A('stuff', box('tray', sz, (bx + .01 + c[0], by + c[1], H / 2 + .02), M['cardblue'], .008))
    A('stuff', box('matt', (L - .1, W - .1, .42), (bx + L / 2 - .02, by, .33), M['linen'], .09, 4))
    nu, nv = 60, 84; bm = bmesh.new(); Lu = bm.loops.layers.uv.new('UVMap'); vs = []
    for i in range(nu + 1):
        for j in range(nv + 1):
            u, v = i / nu, (j / nv - .5) * 2.66; x = bx + .78 + u * 1.55; av = abs(v); s = math.copysign(1, v); edge = .985
            if av < edge - .06: y, z, hang = v, .575, 0
            else:
                k = av - (edge - .06); th = min(k / .08, P / 2); y = s * (edge - .06 + .08 * math.sin(th)); z = .575 - .08 * (1 - math.cos(th)) - max(0, k - .08 * P / 2); hang = max(0, k - .05)
            puff = .03 * (abs(math.sin(u * P * 5)) * abs(math.sin((j / nv) * P * 8))) ** .5; nz = noise.noise((x * 2.3, v * 2.3, 1)) * .03 + noise.noise((x * 6, v * 6, 4)) * .01
            y += s * (hang * .22 * (1 + math.sin(x * 11 + s) * .8) + puff * (hang > 0)); z += (puff + nz) * (1 if hang == 0 else .3)
            if u > .93: z -= (u - .93) * 1.3
            vs.append(bm.verts.new((x, by + y, z)))
    for i in range(nu):
        for j in range(nv):
            ids = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]; f = bm.faces.new([vs[a * (nv + 1) + b] for a, b in ids])
            for lp, (a, b) in zip(f.loops, ids): lp[Lu].uv = (b / nv, a / nu * .625)
    A('stuff', obj_from(bm, 'quilt', M['quilt'], True, None), d=1.4)
    def pillow(sz, loc, rot, mm):
        o = sphere('pil', 1, mm, seg=40, rings=24)
        for v in o.data.vertices:
            c = v.co; e = lambda q, p: math.copysign(abs(q) ** p, q); x, y, z = e(c.x, .55), e(c.y, .55), c.z; f = max(abs(x), abs(y)); v.co = (x, y, z * (1 - .75 * f ** 4) + noise.noise((c.x * 2, c.y * 2, loc[1] * 3)) * .1)
        box_uv(o, .5); place(o, loc, rot, [s / 2 for s in sz]); return o
    A('stuff', pillow((.52, .84, .26), (bx + .34, by - .44, .66), (0, -.42, .05), M['linen']), pillow((.52, .84, .26), (bx + .34, by + .46, .66), (0, -.38, -.06), M['linen']), pillow((.34, .5, .2), (bx + .62, by + .08, .7), (0, -.6, .12), M['cushion']))
    A('stuff', box('fold', (.24, 1.96, .035), (bx + .83, by, .597), M['linen'], .016))
    # ---------- cotton reels ----------
    def reel(r, h, thread, loc, waist=.78, mm='spool'):
        f = .055 + .03 * h; n = int((h - 2 * f) / .022); prof = [(r * waist, f)]
        for i in range(n): z = f + (h - 2 * f) * i / n; dz = (h - 2 * f) / n; prof += [(r * waist, z), (r * waist + .008, z + dz * .5)]
        prof.append((r * waist, h - f))
        return [lathe('fl', [(0, 0), (r - .02, 0), (r, .02), (r, f - .02), (r * .84, f), (r * waist - .02, f)], M[mm], 48, loc), lathe('th', prof, M[thread], 40, loc, smooth=80), lathe('fl2', [(r * waist - .02, h - f), (r * .84, h - f), (r, h - f + .02), (r, h - .02), (r - .02, h), (.05, h), (.045, h - .06), (0, h - .06)], M[mm], 48, loc)]
    for o in sum((reel(.3, .62, 'thread_r', (-3.72, 1.62, 0)), reel(.56, .74, 'thread_g', (1.95, -.45, 0), .7), reel(.27, .92, 'thread_n', (2.2, 2.3, 0))), []): A('stuff', o)
    for x, y, r in ((-3.72, 1.62, .06),): A('stuff', cyl('plug', r, .01, M['black'], (x, y, .62 if x < 0 else .74), 24))
    # birthday candle on the bedside reel
    cx, cy, cz = -3.72, 1.66, .63
    A('stuff', lathe('cs', [(0, 0), (.13, 0), (.14, .012), (.05, .03), (.05, .07), (.04, .07)], M['brass'], 32, (cx, cy, cz)), cyl('can', .036, .4, M['wax'], (cx, cy, cz + .03), 24, .006), tube('spi', [(cx + .036 * math.cos(a), cy + .036 * math.sin(a), cz + .06 + a / (TAU * 5) * .34) for a in [i / 80 * TAU * 5 for i in range(81)]], .009, M['waxred'], 6), cyl('wk', .005, .05, M['wick'], (cx, cy, cz + .42), 8))
    # champagne for two
    tx, ty, tz = 1.95, -.45, .74
    th = [lathe('thim', [(0, .02), (.1, .02), (.13, .24), (.142, .24), (.145, .225), (.112, 0), (0, 0)], M['steel'], 40)]
    for r in range(6):
        for i in range(24): a = (i + r % 2 * .5) / 24 * TAU; R_ = .115 + .024 * (r + 1.2) / 7; th.append(sphere('dm', .006, M['steel'], (R_ * math.cos(a), R_ * math.sin(a), .035 + r * .024), 6, 4))
    for i in range(16): a = random.random() * TAU; q = random.random() * .1; th.append(box('ic', (.05, .05, .05), (q * math.cos(a), q * math.sin(a), .2 + random.random() * .03), M['ice'], .008, rot=[random.random() * 3 for _ in range(3)]))
    bo = [lathe('bot', [(0, 0), (.05, 0), (.054, .01), (.054, .2), (.045, .26), (.02, .33), (.018, .4), (.022, .4), (.022, .415), (0, .415)], M['bottle'], 32), lathe('foi', [(.0235, .3), (.022, .34), (.0205, .405), (.024, .42), (0, .425)], M['foil'], 24)]
    lb = lathe('lab', [(.0548, .06), (.0548, .165)], M['bottlelabel'], 40); bo.append(place(lb, rot=(0, 0, 0)))
    for o in bo: place(o, (.02, 0, .06), (.0, .3, .6))
    D('dyn_bucket', [place(o, (tx - .16, ty + .16, tz)) for o in th + bo], (tx - .16, ty + .16, tz), d=2.5)
    for k, (gx, gy) in enumerate(((.2, .12), (.12, -.22))):
        g = lathe('gls', [(.045, 0), (.045, .004), (.006, .012), (.005, .1), (.02, .125), (.036, .17), (.038, .22), (.033, .29), (.031, .29), (.035, .22), (.033, .17), (.017, .128), (0, .122)], M['crystal'], 32, smooth=60); fz = lathe('fz', [(0, .125), (.017, .13), (.032, .171), (.034, .22), (.0325, .255), (0, .255)], M['fizz'], 24, smooth=60)
        D(f'dyn_flute{k}', [place(o, (tx + gx, ty + gy, tz)) for o in (g, fz)], (tx + gx, ty + gy, tz), bake=False)
    rb = [lathe('coin', [(0, 0), (.2, 0), (.208, .008), (.208, .02), (.19, .022), (.18, .014), (0, .014)], M['foil'], 48)]
    for i in range(7):
        z = .05 + i * .03; r = .075 * math.sin(math.acos(max(-1, min(1, (i - 2.2) / 4.6)))); n = max(4, int(r * 150))
        for j in range(n): a = (j + i % 2 * .5) / n * TAU; rb.append(sphere('dr', .024, M['berry'], (r * math.cos(a), r * math.sin(a), z), 10, 7))
    D('dyn_berry', [place(o, (tx - .22, ty - .2, tz)) for o in rb], (tx - .22, ty - .2, tz), d=2)
    # champagne-cork stools with their wire cages
    def corkstool():
        c = [lathe('ck', [(0, 0), (.2, 0), (.215, .02), (.2, .2), (.185, .27), (.2, .3), (.235, .33), (.24, .4), (.2, .45), (0, .455)], M['cork'], 40, uv_repeat=(1.6, .8)), lathe('cp', [(.19, .452), (.2, .462), (.19, .474), (0, .47)], M['cap'], 40), tube('wr', [(.215 * math.cos(i / 32 * TAU), .215 * math.sin(i / 32 * TAU), .285) for i in range(32)], .009, M['steel'], 6, True), tube('wr2', [(.19 * math.cos(i / 32 * TAU), .19 * math.sin(i / 32 * TAU), .468) for i in range(32)], .007, M['steel'], 6, True)]
        for k in range(4):
            a = k / 4 * TAU + .4; c.append(tube('wl', [(r * math.cos(a), r * math.sin(a), z) for r, z in ((.19, .47), (.245, .43), (.25, .37), (.222, .29))], .008, M['steel'], 6))
        return c
    for k, (x, y, r) in enumerate(((1.15, -.75, .3), (2.55, -1.05, 1.2))): D(f'dyn_cork{k}', [place(o, (x, y, 0), (0, 0, r)) for o in corkstool()], (x, y, 0), 1.4)
    # ---------- red button on its reel ----------
    ux, uy, uz = 2.2, 2.3, .92
    A('stuff', lathe('cup', [(.12, 0), (.12, .015), (.05, .03), (.05, .07), (0, .07)], M['brass'], 32, (ux, uy, uz)))
    tilt = (.45, 0, 0)
    A('stuff', place(lathe('ring', [(0, -.02), (.25, -.02), (.27, 0), (.27, .03), (.245, .035), (.24, 0), (0, 0)], M['brass'], 56), (ux, uy, uz + .13), tilt))
    bt = [lathe('btn', [(0, .0), (.225, .0), (.232, .02), (.23, .075), (.205, .095), (.175, .085), (.16, .07), (0, .066)], M['redbutton'], 64, smooth=70)]
    for a in range(4): bt.append(cyl('hole', .026, .002, M['black'], (.055 * math.cos(a * P / 2 + P / 4), .055 * math.sin(a * P / 2 + P / 4), .0672), 20)); bt.append(tube('hr', [(.055 * math.cos(a * P / 2 + P / 4) + .028 * math.cos(q / 20 * TAU), .055 * math.sin(a * P / 2 + P / 4) + .028 * math.sin(q / 20 * TAU), .068) for q in range(20)], .005, M['redbutton'], 6, True))
    D('dyn_button', [place(o, (ux, uy, uz + .13), tilt) for o in bt], (ux, uy, uz + .13), 2)
    A('stuff', place(quad('tag', (.46, .25), M['tag']), (ux, uy - .287, .56), (-.05, 0, 0)), box('tagb', (.46, .012, .25), (ux, uy - .28, .56), M['card'], .003, rot=(-.05, 0, 0)))
    # ---------- light switch ----------
    A('shell', box('plate', (.2, .025, .3), (1.27, Y1 - .012, 1.36), M['brass'], .01, 3), *[cyl('scr', .012, .008, M['steel'], (1.27, Y1 - .024, 1.36 + s * .115), 12, .002, (P / 2, 0, 0)) for s in (-1, 1)], box('slot', (.05, .004, .1), (1.27, Y1 - .026, 1.36), M['black']), d=2)
    D('dyn_switch', [place(lathe('lev', [(0, 0), (.014, 0), (.02, .1), (.026, .125), (.018, .145), (0, .15)], M['ivory'], 20), (1.27, Y1 - .02, 1.36), (P / 2, 0, 0))], (1.27, Y1 - .02, 1.36), 2)
    # ---------- music box ----------
    mx, my = 3.72, 1.25
    for y in (-.45, .45):
        A('stuff', box('die', (.3, .3, .3), (mx, my + y, .15), M['ivory'], .035, 3))
        for a, b in ((-.07, .07), (.07, -.07), (0, 0), (.07, .07), (-.07, -.07)): A('stuff', cyl('dp', .024, .003, M['black'] if y > 0 else M['paperred'], (mx - .15, my + y + a, .15 + b), 14, rot=(0, -P / 2, 0)))
    A('stuff', box('mb', (.62, 1.45, .09), (mx, my, .345), M['darkwood'], .02, 3), box('mbp', (.56, 1.38, .02), (mx, my, .4), M['brass'], .006))
    for y in (-.62, .62): A('stuff', box('sup', (.16, .05, .34), (mx + .06, my + y, .57), M['brass'], .015), cyl('axl', .03, .1, M['steel'], (mx + .06, my + y - .05, .66), 16, .005, (-P / 2, 0, 0)))
    tune = json.load(open(os.path.join(HERE, '..', 'lib', 'tune.json'))); nt = len(tune['teeth'])
    cy_ = [lathe('cyl', [(0, -.56), (.15, -.56), (.16, -.55), (.16, .55), (.15, .56), (0, .56)], M['brass'], 56, smooth=30)]
    for b, nn in tune['notes']:
        a = b / tune['beats'] * TAU; z = -.5 + tune['teeth'].index(nn) / (nt - 1); cy_.append(cyl('pin', .007, .03, M['steel'], (0, 0, .158), 6)); place(cy_[-1], (0, 0, 0), (0, P / 2, 0)); place(cy_[-1], (0, 0, z), (0, 0, a))
    D('dyn_cylinder', [place(o, (mx + .06, my, .66), (-P / 2, 0, 0)) for o in cy_], (mx + .06, my, .66), 2)
    A('stuff', box('comb', (.1, 1.12, .03), (mx - .24, my, .635), M['steel'], .004), box('cbase', (.12, 1.12, .2), (mx - .24, my, .52), M['brass'], .01))
    for i in range(nt): A('stuff', box('tth', (.13 + .0, .032, .012), (mx - .175, my - .5 + i / (nt - 1), .655), M['steel'], .002), d=.8)
    # crank with a big key
    A('stuff', cyl('shaft', .018, .22, M['steel'], (mx + .06, my - .84, .66), 12, rot=(-P / 2, 0, 0)))
    D('dyn_key', [place(tube('ky', [(.0 + s * (.1 + .07 * math.cos(i / 24 * TAU)), .07 * math.sin(i / 24 * TAU), 0) for i in range(24)], .018, M['brass'], 8, True), (mx + .06, my - .87, .66), (P / 2, 0, 0)) for s in (-1, 1)] + [box('kb', (.09, .035, .035), (mx + .06, my - .87, .66), M['brass'], .008)], (mx + .06, my - .87, .66))
    # ---------- calendar and register ----------
    ky = -1.02
    A('stuff', box('cf', (.05, 1.86, 1.36), (HX - .05, ky, 1.79), M['darkwood'], .015)); G['nobake'].append(place(quad('calq', (1.74, 1.24), M['calendar']), (HX - .078, ky, 1.79), (0, 0, -P / 2))); G['nobake'][-1].name = 'calendar'
    for i in range(3):
        A('stuff', box('mbx', (.46, .9, .27), (HX - .28, ky, .14 + i * .28), M[('paperred', 'cardblue', 'paperred')[i]], .012), box('drw', (.02, .82, .2), (HX - .52, ky, .14 + i * .28), M['card'], .006))
        for y in (-.22, .22): A('stuff', cyl('pull', .035, .02, M['ivory'], (HX - .53, ky + y, .14 + i * .28), 20, .006, (0, -P / 2, 0)))
    bk = [box('cov', (.62, .44, .02), (0, 0, .01), M['leather'], .006)]
    for s in (-1, 1): bk.append(poly('pg', [(s * (i / 8 * .29), y, .024 + .028 * math.sin(min(1, i / 3) * P / 2) - .02 * (i / 8) ** 2) for y in (-.205, .205) for i in range(9)], [((i, i + 1, i + 10, i + 9) if s > 0 else (i + 1, i, i + 9, i + 10)) for i in range(8)], M['register'], [(.5 + s * i / 16, v) for v in (0, 1) for i in range(9)], True))
    bk.append(box('pgs', (.57, .41, .02), (0, 0, .024), M['linen'], .004))
    D('dyn_register', [place(o, (HX - .3, ky, .86), (0, 0, -P / 2)) for o in [place(q, (0, 0, .03), (.22, 0, 0)) for q in bk]], (HX - .3, ky, .86), 2)
    # ---------- teacup bath ----------
    qx, qy = 2.95, -2.62
    A('stuff', lathe('sauc', [(0, .02), (.5, .02), (.75, .05), (1.0, .11), (1.02, .11), (1.01, .09), (.76, .02), (.5, 0), (0, 0)], M['china'], 64, (qx, qy, 0)))
    A('stuff', lathe('cupo', [(.5, .06), (.52, .1), (.66, .2), (.78, .42), (.83, .66), (.86, .84)], M['cup'], 72, (qx, qy, 0), rot=(0, 0, .5), smooth=True), d=1.3)
    A('stuff', lathe('cupi', [(.86, .84), (.865, .85), (.85, .85), (.8, .62), (.7, .36), (.5, .2), (0, .18)], M['china'], 64, (qx, qy, 0), smooth=True), tube('hand', [(qx - .8 - .33 * math.sin(a), qy + .1 + .06 * math.sin(a), .5 + .21 * math.cos(a) - .04 * math.sin(a)) for a in [i / 20 * P for i in range(21)]], .042, M['china'], 14))
    G['nobake'].append(cyl('bathwater', .83, .001, M['water'], (qx, qy, .7), 64)); G['nobake'][-1].name = 'bathwater'
    for i in range(150):
        a = random.random() * TAU; q = .8 * random.random() ** .5; b = random.uniform(.03, .1) * (1.1 - .3 * q)
        if noise.noise((math.cos(a) * q * 2, math.sin(a) * q * 2, 3)) > -.05: A('stuff', sphere('fo', b, M['foam'], (qx + math.cos(a) * min(q, .8 - b), qy + math.sin(a) * min(q, .8 - b), .7 + b * .2), 12, 8), d=.6)
    A('stuff', tube('str', [(qx - .3, qy + .72, .72), (qx - .33, qy + .8, .87), (qx - .35, qy + .87, .84), (qx - .37, qy + .87, .5)], .006, M['linen'], 5), box('tbt', (.2, .012, .2), (qx - .37, qy + .885, .42), M['paperred'], .003), box('tbt2', (.15, .012, .15), (qx - .37, qy + .89, .42), M['ivory'], .003))
    # ---------- a fir twig in a thimble ----------
    fx, fy = -3.25, -2.7
    A('stuff', lathe('pot', [(0, .05), (.2, .05), (.27, .46), (.3, .46), (.305, .43), (.235, 0), (0, 0)], M['steel'], 48, (fx, fy, 0)), cyl('soil', .26, .02, M['timber'], (fx, fy, .4), 24), cyl('stem', .035, 1.75, M['timber'], (fx, fy, .4), 10, r2=.01))
    bm = bmesh.new()
    def needle(p, d, l):
        s = d.cross(Vector((random.random() - .5, random.random() - .5, random.random() - .5))).normalized() * .006; bm.faces.new([bm.verts.new(p - s), bm.verts.new(p + s), bm.verts.new(p + d * l)])
    tips = []
    for i in range(62):
        t = (i / 61) ** .9; z = .62 + t * 1.45; a = i * 2.4; r = (1 - t) * .82 + .1; p0 = Vector((fx, fy, z)); d = Vector((math.cos(a), math.sin(a), .12 + t * .5)).normalized()
        for k in range(int(r * 100)):
            u = (k + random.random()) / (r * 100); p = p0 + d * u * r - Vector((0, 0, .16 * (u * r) ** 2)); e = (d * .7 + Vector([random.gauss(0, 1) for _ in range(3)]).cross(d).normalized()).normalized(); needle(p, e, random.uniform(.06, .1))
        if i % 2 == 0 and p0.x > -9: tips.append(p0 + d * r * .92 - Vector((0, 0, .16 * r * r)))
    A('stuff', obj_from(bm, 'twig', M['fir'], uv=None), d=.35); box_uv(G['stuff'][-1])
    for i, p in enumerate(tips):
        p = p.copy(); p.x = max(p.x, -HX + .08); p.y = max(p.y, Y0 + .08)
        if i % 3 == 2: G['nobake'].append(sphere('tl', .02, M['tinylight'], p, 10, 7))
        else: A('stuff', sphere('bead', .042, M[('paperred', 'foil', 'ivory')[i % 3 if i % 2 else 1]], p - Vector((0, 0, .05)), 16, 12), d=.8)
    A('stuff', *[place(prism('star', [((.13 if i % 2 == 0 else .055) * math.sin(i / 10 * TAU), (.13 if i % 2 == 0 else .055) * math.cos(i / 10 * TAU)) for i in range(10)], .03, M['foil'], .006), (fx, fy + .015, 2.2), (P / 2, 0, .5))])
    # ---------- walnut rocking chair ----------
    wx, wy = -2.55, 2.3
    o = sphere('wal', .62, M['walnut'], seg=72, rings=48)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, .05), plane_no=(0, 0, 1), clear_outer=True); bm.to_mesh(o.data); bm.free()
    for v in o.data.vertices:
        c = v.co.copy(); k = 1 + .05 * noise.noise(c * 5) + .03 * abs(noise.noise(c * 13)); v.co = Vector((c.x * k * .92, c.y * k * 1.12, c.z * k * .95))
    so = o.modifiers.new('s', 'SOLIDIFY'); so.thickness = .055; so.offset = -1
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data = me; box_uv(o, 1)
    cu = pillow((.95, 1.1, .4), (0, 0, -.2), (0, 0, 0), M['cushion']); c2 = pillow((.7, .5, .22), (0, -.42, .06), (.95, 0, 0), M['linen'])
    rot = (.42, 0, .5); D('dyn_walnut', [place(q, (wx, wy, .585), rot) for q in (o, cu, c2)], (wx, wy, 0), 1.3)
    # ---------- pictures: postage stamps ----------
    def stamp(k, loc, rot, w=.62):
        h = w * 984 / 472; n, mm = 11, 22; out = []; r = w / n * .28
        def side(a, b, cnt):
            a, b = Vector(a), Vector(b); dr = (b - a).normalized(); nn = Vector((-dr.y, dr.x))
            for i in range(cnt):
                c = a + (b - a) * (i + .5) / cnt; out.extend([(c + (-dr * math.cos(q) * r + nn * math.sin(q) * r))[:] for q in (0, P / 3, 2 * P / 3, P)])
        W2, H2 = w / 2, h / 2; side((-W2, -H2), (W2, -H2), n); side((W2, -H2), (W2, H2), mm); side((W2, H2), (-W2, H2), mm and n); side((-W2, H2), (-W2, -H2), mm)
        o = prism('stamp', out, .012, M['stamps']); uv = o.data.uv_layers['UVMap']
        for p in o.data.polygons:
            for li in p.loop_indices: v = o.data.vertices[o.data.loops[li].vertex_index].co; uv.data[li].uv = ((k * 512 + 20 + (v.x / w + .5) * 472) / 2048, 1 - (20 + (.5 - v.y / h) * 984) / 1024)
        place(o, (0, 0, 0), vert); A('stuff', place(o, loc, rot), d=1.4)
    stamp(3, (-1.42, Y0 + .04, 1.88), (0, 0, P)); stamp(0, (1.42, Y0 + .04, 1.88), (0, 0, P)); stamp(2, (-HX + .035, -1.75, 1.76), (0, .03, P / 2)); stamp(1, (-HX + .035, 2.5, 1.76), (0, -.03, P / 2))
    # safety pin coat rack with the room key
    pz = 1.9; px = 2.5
    pin = [(px + .62, pz), (px - .5, pz)] + [(px - .56 + .1 * math.cos(a), pz - .09 + .09 * math.sin(a)) for a in [P / 2 + i / 16 * P * 2.9 for i in range(1, 17)]] + [(px - .4, pz - .2), (px + .1, pz - .2), (px + .56, pz - .1)]
    A('stuff', tube('pin', [(x, Y0 + .07 + (.0 if i < 2 else .03), z) for i, (x, z) in enumerate(pin)], .017, M['steel'], 10), box('ph', (.2, .06, .22), (px + .63, Y0 + .08, pz - .05), M['steel'], .03, 3))
    A('stuff', tube('hk', [(px - .1 + .05 * math.cos(i / 16 * TAU), Y0 + .11, pz - .25 + .05 * math.sin(i / 16 * TAU)) for i in range(16)], .008, M['brass'], 6, True), tube('ks', [(px - .1, Y0 + .11, pz - .3), (px - .1, Y0 + .11, pz - .62)], .014, M['brass'], 8), tube('kb', [(px - .1 + .06 * math.cos(i / 16 * TAU), Y0 + .11, pz - .36 + .06 * math.sin(i / 16 * TAU)) for i in range(16)], .014, M['brass'], 6, True), box('kt', (.09, .02, .03), (px - .06, Y0 + .11, pz - .6), M['brass'], .004), box('kt', (.07, .02, .03), (px - .065, Y0 + .11, pz - .53), M['brass'], .004))
    # ---------- pocket watch on a chain ----------
    vx, vy, vz, vr = -1.62, 1.75, 3.0, .4; top = roof(vx) - .12
    wt = [lathe('wc', [(0, -.07), (vr * .8, -.065), (vr, -.03), (vr + .03, 0), (vr, .035), (vr * .93, .045), (vr * .92, .03)], M['brass'], 64, smooth=50)]
    f = lathe('wf', [(vr * .925, .03), (0, .03)], M['watch'], 64); uvl = f.data.uv_layers['UVMap']
    for p in f.data.polygons:
        for li in p.loop_indices: v = f.data.vertices[f.data.loops[li].vertex_index].co; uvl.data[li].uv = (.5 + v.x / vr / 2 / .925, .5 + v.y / vr / 2 / .925)
    b_ = lathe('wb', [(0, -.0715), (vr * .78, -.0665)], M['watchback'], 48); uvl = b_.data.uv_layers['UVMap']
    for p in b_.data.polygons:
        for li in p.loop_indices: v = b_.data.vertices[b_.data.loops[li].vertex_index].co; uvl.data[li].uv = (.5 - v.x / vr / 1.6, .5 + v.y / vr / 1.6)
    wt += [f, b_, cyl('crn', .045, .09, M['brass'], (0, vr + .02, 0), 16, .01, (-P / 2, 0, 0)), tube('bow', [(.075 * math.cos(i / 20 * TAU), vr + .17 + .075 * math.sin(i / 20 * TAU), 0) for i in range(20)], .014, M['brass'], 8, True)]
    k = 0; z = vz + vr + .28
    for o in wt: place(o, (vx, vy, vz), vert)
    while z < top:
        wt.append(tube('lk', [((.026 * math.cos(i / 12 * TAU), .045 * math.sin(i / 12 * TAU))[0] * (1 if k % 2 else 0) + vx, vy + (0 if k % 2 else .026 * math.cos(i / 12 * TAU)), z + .045 * math.sin(i / 12 * TAU)) for i in range(12)], .0085, M['brass'], 5, True)); z += .068; k += 1
    D('dyn_watch', wt, (vx, vy, top), 1.8)
    for nm, L_, w_ in (('dyn_hour', .2, .022), ('dyn_minute', .31, .015)): D(nm, [place(prism('hn', [(-w_, -.05), (w_, -.05), (w_ * .8, L_ * .7), (0, L_), (-w_ * .8, L_ * .7)], .004, M['black']), (vx, vy - .036 - (.006 if 'min' in nm else 0), vz), vert)], (vx, vy - .036, vz), bake=False)
    # ---------- fairy lights ----------
    def bulb(p, kind, down=Vector((0, 0, -1)), s=1.):
        p = Vector(p); q = Vector((0, 0, -1)).rotation_difference(down).to_euler()
        G['nobake'].append(place(lathe('bu', [(.022 * s, 0), (.04 * s, -.03 * s), (.045 * s, -.07 * s), (.03 * s, -.125 * s), (.008 * s, -.16 * s), (0, -.165 * s)], M[f'bulb_{kind}'], 16, smooth=True), p, q)); A('stuff', place(cyl('so', .026 * s, .06 * s, M['wire'], (0, 0, 0), 12, .004), p, q), d=.6)
        l = point('lamps', p + down * .1 * s, BULBS[kind], 11 if kind == 'a' else 9, .05); lamps.append(l)
    seq = 'araagabaarag' * 5; si = 0
    runs = [[(x, y, z) for y in (-2.75, -.95, .85, 2.65)] for x, z in ((-HX + .13, 2.36), (3.45, roof(3.45) - .2))]  # high on the right, clear of the calendar
    runs += [[(-3.6, Y1 - .13, 2.42), (-1.25, Y1 - .13, 2.5), (1.25, Y1 - .13, 2.5), (3.6, Y1 - .13, 2.42)]]
    for run in runs:
        for a, b in zip(run, run[1:]):
            a, b = Vector(a), Vector(b); pts = [a.lerp(b, i / 16) - Vector((0, 0, .17 * 4 * (i / 16) * (1 - i / 16))) for i in range(17)]; A('stuff', tube('cab', pts, .009, M['wire'], 5), d=.5)
            for i in (3, 8, 13): bulb(pts[i] - Vector((0, 0, .03)), seq[si]); si += 1
    # pendant over the table: one grain-of-wheat bulb
    A('stuff', tube('pc', [(1.95, -.45, roof(1.95) - .02), (1.95, -.45, 2.3)], .008, M['wire'], 6), cyl('ps', .04, .1, M['brass'], (1.95, -.45, 2.22), 20, .01)); G['nobake'].append(lathe('bm', [(.03, 0), (.075, -.06), (.095, -.13), (.075, -.2), (.03, -.235), (0, -.24)], M['bulb_main'], 28, (1.95, -.45, 2.22), smooth=True))
    lamps.append(point('lamps', (1.95, -.45, 2.08), '#ffd5a0', 48, .1))

    # ---------- balcony ----------
    yb0, yb1, xb = Y1 + .2, 5.95, 2.9
    n = 38
    for i in range(n): x = -xb + (i + .5) * 2 * xb / n; A('out', place(stick(2 * xb / n - .012, yb1 - yb0 + .08, .05, M[f'stick{random.randrange(3)}'], True), (x, yb0, -.05)), d=9)
    A('out', box('bj', (2 * xb, .16, .2), (0, yb1 - .12, -.17), M['timber']), box('bj', (2 * xb, .16, .2), (0, yb0 + .1, -.17), M['timber']), d=2)
    def match(x, y, h=1.12): 
        return [box('mt', (.05, .05, h), (x, y, h / 2 - .1), M['stick0'], .004, 1), sphere('mh', .044, M['redbutton'] if False else M['pencil_r'], (x, y, h - .08), 14, 10, (1, 1, 1.5))]
    rp = [(-xb + .08 + i * (2 * xb - .16) / 27, yb1) for i in range(28)] + [(s * (xb - .08), yb0 + .15 + i * .205) for s in (-1, 1) for i in range(11)]
    for i, (x, y) in enumerate(rp): A('out', *match(x, y, 1.16 + random.uniform(-.015, .015)), d=9)
    def brail(a, b):
        a, b = Vector(a), Vector(b); ang = math.atan2(b.y - a.y, b.x - a.x); L = (b - a).length
        A('out', place(box('br', (L + .1, .12, .05), m=M['timber'], bevel=.012), (a + b) / 2, (0, 0, ang)), d=9)
        # a soft ridge of snow
        nn, mm_ = int(L * 14), 8; pts = []
        for i in range(nn + 1):
            for j in range(mm_ + 1):
                q = j / mm_ * P; k = min(1, min(i, nn - i) / 3) ** .5; hh = (.055 + .05 * noise.noise((a.x + i * .16, a.y * 3 + i * .1, 5))) * k; pts.append((-L / 2 + i / nn * L, -.062 * math.cos(q) * (.85 + .15 * k), .02 + max(.004, hh) * math.sin(q)))
        o = poly('sn', pts, [(i * (mm_ + 1) + j, (i + 1) * (mm_ + 1) + j, (i + 1) * (mm_ + 1) + j + 1, i * (mm_ + 1) + j + 1) for i in range(nn) for j in range(mm_)], M['snow'], smooth=True); A('out', place(o, (a + b) / 2, (0, 0, ang)), d=9)
    brail((-xb + .08, yb1 - .0, .93), (xb - .08, yb1, .93)); brail((-xb + .08, yb0 + .1, .93), (-xb + .08, yb1 - .1, .93)); brail((xb - .08, yb0 + .1, .93), (xb - .08, yb1 - .1, .93))
    # drifts in the corners of the deck
    bm = bmesh.new(); gx, gy = 70, 30; vs = []
    for j in range(gy + 1):
        for i in range(gx + 1):
            x = -xb + .1 + i / gx * (2 * xb - .2); y = yb0 + .02 + j / gy * (yb1 - yb0 - .06); e = max(0, 1 - (yb1 - y) / .5) + max(0, 1 - (xb - abs(x)) / .55); h = -.03 + .14 * min(1.4, e) ** 1.5 + .035 * noise.noise((x * 2, y * 2, 0)); vs.append(bm.verts.new((x, y, h)))
    for j in range(gy):
        for i in range(gx):
            f = [vs[j * (gx + 1) + i], vs[j * (gx + 1) + i + 1], vs[(j + 1) * (gx + 1) + i + 1], vs[(j + 1) * (gx + 1) + i]]
            if max(v.co.z for v in f) > .0: bm.faces.new(f)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); A('out', obj_from(bm, 'drift', M['snow'], True), d=9)
    # bottle-cap brazier
    bz = (1.75, 5.05); prof = []; bm = bmesh.new(); L_ = bm.loops.layers.uv.new('UVMap'); rows = []
    for (r, z) in ((.0, .32), (.26, .32), (.32, .36), (.36, .5), (.37, .52), (.35, .52), (.31, .38), (.25, .34), (0, .34)):
        rows.append([bm.verts.new(((r + (.018 * math.cos(i / 126 * TAU * 21) if r > .33 else 0)) * math.cos(i / 126 * TAU) + bz[0], (r + (.018 * math.cos(i / 126 * TAU * 21) if r > .33 else 0)) * math.sin(i / 126 * TAU) + bz[1], z)) for i in range(126)])
    for a, b in zip(rows, rows[1:]):
        for i in range(126): bm.faces.new((a[i], a[(i + 1) % 126], b[(i + 1) % 126], b[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4); A('out', obj_from(bm, 'bcap', M['cap'], 50), d=8)
    for k in range(3): a = k / 3 * TAU; A('out', tube('lg', [(bz[0] + .24 * math.cos(a), bz[1] + .24 * math.sin(a), .33), (bz[0] + .34 * math.cos(a), bz[1] + .34 * math.sin(a), 0)], .018, M['steel'], 8), d=6)
    for i in range(22): a = random.random() * TAU; q = .26 * random.random() ** .5; G['nobake'].append(box('emb', (.09, .07, .06), (bz[0] + q * math.cos(a), bz[1] + q * math.sin(a), .37 + random.random() * .04), M['ember'], .02, rot=[random.random() * 3 for _ in range(3)]))
    # sugar-cube seats
    for x, y, r in ((-1.85, 5.1, .2), (-1.2, 5.35, -.25)): A('out', box('sug', (.44, .44, .42), (x, y, .21), M['sugar'], .025, 3, (0, 0, r)), box('scu', (.42, .42, .07), (x, y, .45), M['cushion'], .03, 3, (0, 0, r)), d=9)
    # hotel sign, roof edge, icicles
    A('out', box('sgb', (.05, 1.3, .68), (-xb + .35, 4.75, 1.75), M['timber'], .012), place(quad('sg', (1.24, .62), M['sign']), (-xb + .378, 4.75, 1.75), (0, 0, P / 2)), tube('sgp', [(-xb + .35, yb0 + .02, 2.2), (-xb + .35, 5.45, 2.2)], .025, M['black'], 8), *[tube('sgc', [(-xb + .35, y, 2.2), (-xb + .35, y, 2.08)], .012, M['black'], 6) for y in (4.3, 5.2)], d=8)
    for s in (-1, 1):
        LL = SLEN + .75
        def slab(th, off, y0, y1, mm, d):
            o = box('rf', (LL, y1 - y0, th), m=M[mm], bevel=.03 if mm == 'snow' else 0); cxs = s * (LL / 2) * math.cos(ANG); A('out', place(o, (cxs + s * math.sin(ANG) * off, (y0 + y1) / 2, RIDGE + .06 - LL / 2 * math.sin(ANG) + math.cos(ANG) * off), (0, s * ANG, 0)), d=d)
        slab(.1, .06, Y1 + .05, 4.35, 'timber', 6); slab(.3, .26, -4.2, 4.42, 'snow', 2.)
        for i in range(17): x = s * (.25 + i * .28); h = random.uniform(.12, .5); G['nobake'].append(lathe('ici', [(0, -h), (.012, -h * .6), (.028, 0), (0, .01)], M['crystal'], 8, (x, 4.3, roof(x) + .08), smooth=True))
    # ---------- hotel body and village ----------
    GZ = -7.
    A('out', box('hb', (8.7, 7.4, 6.9), (0, 0, GZ + 3.4), M['clap']), d=.8)
    for z in (-1.9, -4.7):
        for x in (-3, 0, 3): G['nobake'].append(quad('hw', (.9, 1.3), M['vwin'], (x, 3.72, z), (0, 0, P)))
    C = Vector((0, 2, 10)); R = 54.; gr = math.sqrt(R * R - (GZ - C.z) ** 2)
    pond = (15., 27., 8.5, 5.5)
    path = lambda y: 7 * math.sin(y * .11) - 1
    def gh(x, y):
        r = math.hypot(x, y - C.y); h = GZ + 2.2 * noise.noise((x * .035, y * .035, 2)) + .5 * noise.noise((x * .12, y * .12, 7)) + 3.2 * max(0, (r - 34) / (gr - 34)) ** 2 * (1 + .6 * noise.noise((x * .09, y * .09, 11)))
        near = max(0, 1 - math.hypot(x, y) / 12); h = h * (1 - near) + (GZ - .2) * near; q = math.hypot((x - pond[0]) / pond[2], (y - pond[1]) / pond[3])
        k = max(0, min(1, (1.35 - q) / .35)); h = h * (1 - k) + (GZ + .1 - (.25 if q < 1.05 else 0)) * k
        pd = abs(x - path(y)); 
        if y > 5: h -= .22 * max(0, 1 - pd / 1.4)
        return h
    bm = bmesh.new(); rows = []; NR, NA = 66, 190
    for i in range(1, NR + 1):
        r = (i / NR) ** .9 * (gr + .25); rows.append([bm.verts.new((r * math.cos(a), C.y + r * math.sin(a), gh(r * math.cos(a), C.y + r * math.sin(a)))) for a in [j / NA * TAU for j in range(NA)]])
    for a, b in zip(rows, rows[1:]):
        for j in range(NA): bm.faces.new((a[j], b[j], b[(j + 1) % NA], a[(j + 1) % NA]))
    A('out', obj_from(bm, 'ground', M['snow'], True), d=1.); A('out', cyl('pond', 1, .02, M['ice'], (0, 0, 0), 48), d=.8); place(G['out'][-1], (pond[0], pond[1], GZ + .08), scale=(pond[2] * 1.12, pond[3] * 1.12, 1))
    def snowcap(w, d_, rise, over, th, mm='snow'):
        s_ = math.hypot(w / 2 + over, rise * (w / 2 + over) / (w / 2)); an = math.atan2(rise, w / 2); r = []
        for s in (-1, 1): o = box('sr', (s_ + .1, d_ + 2 * over, th), m=M[mm], bevel=th * .35, seg=2); r.append(place(o, (s * math.cos(an) * s_ / 2, 0, rise - math.sin(an) * s_ / 2 + th * .3), (0, s * an, 0)))
        return r
    def house(x, y, rz, w, d_, h, col, tall=1.):
        z = gh(x, y) - .3; rise = w * .42 * tall; os_ = [prism('hs', [(-w / 2, 0), (w / 2, 0), (w / 2, h), (0, h + rise), (-w / 2, h)], d_, M[col], loc=(0, d_ / 2, 0), rot=vert), *[place(o, (0, 0, h)) for o in snowcap(w, d_, rise, .45, .38)], box('ch', (.6, .6, 1.6), (w * .22, d_ * .2, h + rise * .8), M['chimney']), box('chs', (.7, .7, .2), (w * .22, d_ * .2, h + rise * .8 + .85), M['snow'], .06), box('dr', (.9, .1, 1.7), (0, -d_ / 2 - .02, .85), M['timber'])]
        for sx in (-1, 1): os_ += [box('tb', (.14, .1, h), (sx * (w / 2 - .06), -d_ / 2 - .01, h / 2), M['timber']), box('ws', (1.1, .16, .1), (sx * w * .3, -d_ / 2 - .05, h * .36), M['snow'], .03)]
        wins = [place(quad('vw', (.85, .95), M['vwin']), (sx * w * .3, -d_ / 2 - .04, h * .58)) for sx in (-1, 1)] + [place(quad('vw', (.7, .8), M['vwin']), (0, -d_ / 2 - .04, h + rise * .35))] + [place(quad('vw', (.8, .9), M['vwin']), (sx * (w / 2 + .03), 0, h * .58), (0, 0, sx * P / 2)) for sx in (-1, 1)]
        for o in os_: A('out', place(o, (x, y, z), (0, 0, rz)), d=1.4)
        for o in wins: G['nobake'].append(place(o, (x, y, z), (0, 0, rz)))
        f = Vector((math.sin(rz), -math.cos(rz), 0)); lamps_b.append(point('village', Vector((x, y, z + h * .55)) + f * (d_ / 2 + .5), '#ffab52', 42, .4))
    lamps_b = []
    spots = [(-9, 15, .55), (8.5, 14, -.6), (-5, 24, .1), (4.5, 33, -.2), (-17, 25, .5), (-24, 13, 1.1), (24, 16, -1.), (27, 30, -.7), (-12, 39, .25), (12, 42, -.2), (-28, 31, .6), (-32, -4, 1.6), (33, 0, -1.6), (-20, -20, 2.3), (22, -22, -2.4)]
    for i, (x, y, rz) in enumerate(spots): house(x, y, rz, random.uniform(4.6, 6.2), random.uniform(4.4, 6), random.uniform(2.6, 3.4), f'house{i % 5}')
    # chapel
    kx, ky2 = -20, 37; z = gh(kx, ky2) - .3; house(kx, ky2, .35, 6, 9, 4.6, 'house3', 1.35)
    tw = [box('tw', (2.8, 2.8, 10), (0, 0, 5), M['house3']), lathe('sp', [(2.2, 10), (0, 17.5)], M['snow'], 4, rot=(0, 0, P / 4), smooth=False), lathe('sp2', [(2.25, 9.9), (2.25, 10.05), (2.1, 10.1)], M['timber'], 4, rot=(0, 0, P / 4), smooth=False), tube('cr', [(0, 0, 17.3), (0, 0, 19)], .06, M['brass'], 6), tube('cr', [(-.5, 0, 18.5), (.5, 0, 18.5)], .06, M['brass'], 6)]
    for o in tw: A('out', place(o, (kx + 1.9, ky2 - 5.2, z), (0, 0, .35)), d=1.4)
    for zz in (8., 5.): G['nobake'].append(place(quad('vw', (.8, 1.5), M['vwin'], (0, -1.43, zz)), (kx + 1.9, ky2 - 5.2, z), (0, 0, .35)))
    # firs
    def fir(x, y, h):
        z = gh(x, y) - .1; o = [cyl('tr', .16, h * .2, M['timber'], (x, y, z), 6)]; n = 4
        for k in range(n):
            t = k / n; r = h * .3 * (1 - t * .78); z0 = z + h * (.13 + t * .72); hh = h * .36 * (1 - t * .35); sg = 11
            pts = []; 
            for i in range(sg * 2): a = i / (sg * 2) * TAU + k; q = r * (1 if i % 2 else .74) * random.uniform(.9, 1.1); pts.append((x + q * math.cos(a), y + q * math.sin(a), z0 - (.1 * h * .2 if i % 2 else 0)))
            top_ = (x, y, z0 + hh); o.append(poly('fr', pts + [top_, (x, y, z0 + hh * .15)], [(i, (i + 1) % (sg * 2), sg * 2) for i in range(sg * 2)] + [((i + 1) % (sg * 2), i, sg * 2 + 1) for i in range(sg * 2)], M['fir']))
            sp = [(x + (px_ - x) * .8, y + (py_ - y) * .8, z0 + hh * .2 + .1 + (pz_ - z0) * .5) for px_, py_, pz_ in pts]; o.append(poly('fs', sp + [(x, y, z0 + hh * 1.05)], [(i, (i + 1) % (sg * 2), sg * 2) for i in range(sg * 2)], M['snow'], smooth=True))
        for q in o: A('out', q, d=.7)
    placed = 0; tries = 0
    while placed < 78 and tries < 4000:
        tries += 1; a = random.random() * TAU; r = gr * random.uniform(.25, .93); x, y = r * math.cos(a), C.y + r * math.sin(a)
        if any(math.hypot(x - sx, y - sy) < 5.2 for sx, sy, _ in spots) or math.hypot(x - kx, y - ky2) < 9 or math.hypot(x - kx - 2, y - ky2 + 5) < 4 or abs(x - path(y)) < 2.6 and y > 4 or math.hypot((x - pond[0]) / pond[2], (y - pond[1]) / pond[3]) < 1.4 or math.hypot(x, y) < 9 or (abs(x) < 5 and 5 < y < 17): continue
        if placed < 40 and y < 8: continue
        fir(x, y, random.uniform(3.2, 6.8)); placed += 1
    # lamp posts along the path, a snowman, a fence
    for i in range(9):
        y = 9 + i * 4.6; x = path(y) + (1.9 if i % 2 else -1.9); z = gh(x, y)
        A('out', tube('lp', [(x, y, z), (x, y, z + 2.9)], .06, M['black'], 8), box('lh', (.42, .42, .08), (x, y, z + 3.42), M['black'], .02), sphere('ls', .26, M['snow'], (x, y, z + 3.46), 12, 6, (1, 1, .5)), d=1.2); G['nobake'].append(box('lg', (.28, .28, .42), (x, y, z + 3.12), M['lamp'], .03)); lamps_b.append(point('village', (x, y, z + 3.1), '#ffbe6e', 60, .25))
    x, y = -2.6, 13.5; z = gh(x, y)
    A('out', sphere('s1', .75, M['snow'], (x, y, z + .55), 20, 14), sphere('s2', .52, M['snow'], (x, y, z + 1.5), 20, 14), sphere('s3', .36, M['snow'], (x, y, z + 2.2), 20, 14), cyl('sh', .3, .5, M['black'], (x, y, z + 2.45), 16), cyl('sh', .46, .05, M['black'], (x, y, z + 2.45), 20), cyl('sc', .4, .14, M['paperred'], (x, y, z + 1.86), 20, .05), tube('nz', [(x, y - .3, z + 2.2), (x + .06, y - .75, z + 2.16)], lambda t: .07 * (1 - t) + .01, M['eraser'], 8), *[sphere('ey', .045, M['black'], (x + s * .13, y - .32, z + 2.32), 8, 6) for s in (-1, 1)], *[sphere('bt', .05, M['black'], (x, y - .5, z + 1.4 + i * .2), 8, 6) for i in range(3)], d=2)
    # brass rim where the snow meets the glass
    A('out', tube('rim', [((gr + .3) * math.cos(i / 160 * TAU), C.y + (gr + .3) * math.sin(i / 160 * TAU), GZ + .6) for i in range(160)], 1.2, M['brass'], 8, True), d=.6)

    # ---------- french doors (rest pose: open) ----------
    for s, nm in ((-1, 'dyn_doorL'), (1, 'dyn_doorR')):
        w, h = .985, 2.3; o = []
        for x in (.05, w - .05): o.append(box('dv', (.1, .06, h), (x, 0, h / 2 + .02), M['paint'], .01))
        for z, hh in ((.13, .26), (1.05, .06), (1.7, .06), (h - .04, .12)): o.append(box('dh', (w - .15, .05, hh), (w / 2, 0, z + .02), M['paint'], .008))
        o.append(box('dm', (.045, .045, h - .2), (w / 2, 0, h / 2 + .1), M['paint'], .008)); o.append(sphere('dkn', .035, M['brass'], (w - .05, .06, 1.02), 14, 10)); o.append(sphere('dkn', .035, M['brass'], (w - .05, -.06, 1.02), 14, 10))
        for q in o: place(q, scale=(-s, 1, 1)); place(q, (s * 1.0, Y1 + .1, 0), (0, 0, -s * P * .56))
        g = quad('dg', (w - .15, h - .32), M['glass']); place(g, (w / 2, 0, h / 2 + .13)); place(g, scale=(-s, 1, 1)); place(g, (s * 1.0, Y1 + .1, 0), (0, 0, -s * P * .56))
        D(nm, o, (s * 1.0, Y1 + .1, 0), 1.2); g.data.transform(Matrix.Translation((-s * 1.0, -Y1 - .1, 0))); g.location = (s * 1.0, Y1 + .1, 0); g.name = nm + '_glass'; g['dyn'] = 1; DYN.append(g)

    # lights that never go out. Moonlight comes in through the big window and falls through ours.
    sl = bpy.data.lights.new('moon', 'SUN'); sl.energy = .55; sl.color = srgb('#7fa4ff'); sl.angle = math.radians(5); so_ = bpy.data.objects.new('moon', sl); sc.collection.objects.link(so_); so_.rotation_euler = Vector((-.22, -1, -.66)).to_track_quat('-Z', 'Y').to_euler(); lamps_b.append(so_)
    lamps_b += [point('candle', (cx, cy, cz + .5), '#ff9a3d', 9, .03), point('brazier', (bz[0], bz[1], .62), '#ff7a2a', 38, .15), point('twig', (fx + .35, fy + .4, 1.2), '#ffb14d', 5, .3), point('btn', (ux, uy - .12, uz + .5), '#ff5a48', 2.2, .1)]
    for l in lamps: l['g'] = 'lamps'
    for l in lamps_b: l['g'] = 'night'

    # ---------- join, unwrap, export ----------
    # drop faces nobody can see: undersides on the floor, backs against walls
    def cull(o):
        bm = bmesh.new(); bm.from_mesh(o.data); dead = []
        for f in bm.faces:
            c = f.calc_center_median(); n = f.normal
            if (n.z < -.95 and c.z < .012 and c.z > -.2 and c.y < Y1) or (n.y < -.95 and c.y < Y0 + .012) or (n.x > .95 and c.x > HX - .012 and c.x < HX + .1 and c.y < Y1) or (n.x < -.95 and c.x < -HX + .012 and c.x > -HX - .1 and c.y < Y1): dead.append(f)
        bmesh.ops.delete(bm, geom=dead, context='FACES'); bm.to_mesh(o.data); bm.free()
    for g in ('shell', 'stuff'):
        for o in G[g]:
            if not o.get('dyn'): cull(o)
    sizes = {}
    for g in ('shell', 'stuff', 'out'):
        stat = [o for o in G[g] if not o.get('dyn')]; dyn = [o for o in G[g] if o.get('dyn')]
        # keep density per face through the join
        for o in stat + dyn:
            at = o.data.attributes.new('dens', 'FLOAT', 'FACE'); at.data.foreach_set('value', [o['d']] * len(o.data.polygons))
            if not o.data.uv_layers.get('UVMap'): box_uv(o)
            o.data.uv_layers.new(name='LM')
        j = join(stat, 'static_' + g); objs = [j] + dyn
        for o in bpy.data.objects: o.select_set(False)
        for o in objs: o.select_set(True); o.data.uv_layers.active = o.data.uv_layers['LM']
        bpy.context.view_layer.objects.active = j
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0, area_weight=.2, correct_aspect=False, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        for o in objs:   # one common scale: UV units per metre times density
            me = o.data; n = len(me.loops); uv = np.empty(n * 2, np.float32); me.uv_layers['LM'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
            ar = np.empty(len(me.polygons), np.float32); me.polygons.foreach_get('area', ar); dn = np.empty(len(me.polygons), np.float32); me.attributes['dens'].data.foreach_get('value', dn)
            st = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', st); tot = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_total', tot)
            def pa(k): q = uv[st[k]:st[k] + tot[k]]; return .5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
            ua = np.array([pa(k) for k in range(len(st))]); s = math.sqrt(ar.sum() / max(ua.sum(), 1e-12)); f = np.repeat(dn, tot)[:, None] * s * .01
            uv *= f; me.uv_layers['LM'].data.foreach_set('uv', uv.ravel())
        for o in objs: o.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0012, shape_method='AABB')
        bpy.ops.object.mode_set(mode='OBJECT')
        for o in objs: o['atlas'] = g; o.data.attributes.remove(o.data.attributes['dens']); o.data.uv_layers.active = o.data.uv_layers['UVMap']; o.data.uv_layers['UVMap'].active_render = True
    named = [o for o in G['nobake'] if o.name in ('calendar', 'bathwater')]
    rest = [o for o in G['nobake'] if o not in named]
    for o in rest:
        if not o.data.uv_layers.get('UVMap'): o.data.uv_layers.new(name='UVMap')
    nb = join(rest, 'static_plain')
    json.dump(MATS, open(os.path.join(PUB, 'materials.json'), 'w'))
    bpy.ops.wm.save_as_mainfile(filepath=WORK + '/room.blend')
    tri = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'); print('TRIANGLES', tri)
    for o in bpy.data.objects: o.select_set(o.type == 'MESH')
    bpy.ops.export_scene.gltf(filepath=os.path.join(PUB, 'room.glb'), use_selection=True, export_format='GLB', export_image_format='NONE', export_extras=True, export_lights=False, export_animations=False, export_attributes=False)

def bake(atlas, group, size, spp):
    bpy.ops.wm.open_mainfile(filepath=WORK + '/room.blend'); sc = bpy.context.scene
    prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'METAL'; prefs.get_devices()
    for d in prefs.devices: d.use = d.type == 'METAL'
    sc.cycles.device = 'GPU'; sc.cycles.samples = spp; sc.cycles.use_adaptive_sampling = False; sc.cycles.max_bounces = 7; sc.cycles.diffuse_bounces = 6; sc.cycles.sample_clamp_indirect = 6; sc.cycles.caustics_reflective = False
    for o in bpy.data.objects:
        if o.type == 'LIGHT': o.hide_render = o.get('g') != group
        elif o.name.startswith('static_plain') or 'glass' in o.name or 'flute' in o.name or o.name in ('calendar', 'bathwater', 'dyn_hour', 'dyn_minute'): o.hide_render = True
    for m in bpy.data.materials:   # metals have no diffuse light of their own; bake them as grey
        for n in (m.node_tree.nodes if m.node_tree else []):
            if n.type == 'BSDF_PRINCIPLED': n.inputs['Metallic'].default_value = 0; n.inputs['Emission Strength'].default_value = 0
    w = world(); nt = w.node_tree; bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    if group != 'lamps':
        tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, P / 2); nt.links.new(tc.outputs['Generated'], mp.inputs[0]); add = None
        for f in (('pano_fire', 'pano_rest') if group == 'night' else ('pano_flash',)):
            e = nt.nodes.new('ShaderNodeTexEnvironment'); e.image = bpy.data.images.load(f'{WORK}/{f}.exr'); nt.links.new(mp.outputs[0], e.inputs[0])
            if add is None: add = e.outputs[0]
            else:
                mx = nt.nodes.new('ShaderNodeVectorMath'); mx.operation = 'ADD'; nt.links.new(add, mx.inputs[0]); nt.links.new(e.outputs[0], mx.inputs[1]); add = mx.outputs[0]
        nt.links.new(add, bg.inputs[0])
        for loc, sz in (((-2.525, 3.5, 1.525), (1.55, 1.35)), ((2.525, 3.5, 1.525), (1.55, 1.35)), ((0, 3.5, 1.2), (2, 2.35)), ((0, 3.5, 3.6), (4.4, 1.9))):
            a = area('portal', loc, (loc[0], 0, loc[2]), sz, '#ffffff', 1); a.data.cycles.is_portal = atlas != 'out'
            if atlas == 'out': bpy.data.objects.remove(a)
    objs = [o for o in bpy.data.objects if o.get('atlas') == atlas]
    # What floats during the show leaves no baked shadow behind, and is itself baked a little above its place so that its underside gets light.
    loose = [o for o in bpy.data.objects if o.name in LOOSE]
    for o in loose: o.location.z += .3; o.hide_render = True
    first = [o for o in objs if o not in loose]; out = bake_onto(sc, first, atlas, size)
    if atlas == 'stuff':
        for o in first: o.hide_render = 'flute' in o.name
        out += bake_onto(sc, [o for o in objs if o in loose], atlas, size)
    for _ in range(6):   # grow the islands so that filtering never picks up the black in between
        hole = out.sum(-1) <= 0; acc = np.zeros_like(out); k = np.zeros(out.shape[:2] + (1,), np.float32)
        for d in ((0, 1), (0, -1), (1, 0), (-1, 0)): r = np.roll(out, d, (0, 1)); acc += r; k += r.sum(-1, keepdims=True) > 0
        out[hole] = (acc / np.maximum(k, 1))[hole]
    np.save(f'{WORK}/{atlas}_{group}.npy', out.astype(np.float16)); print('BAKED', atlas, group)

LOOSE = ('dyn_cork0', 'dyn_cork1', 'dyn_bucket', 'dyn_berry', 'dyn_register', 'dyn_walnut')
def bake_onto(sc, objs, atlas, size):
    dup = []
    for o in objs: c = o.copy(); c.data = o.data.copy(); sc.collection.objects.link(c); dup.append(c); o.hide_render = True
    for o in bpy.data.objects: o.select_set(False)
    t = join(dup, 'target') if len(dup) > 1 else dup[0]; t.hide_render = False
    # doors stand open only for themselves; they must not shade the room
    for o in bpy.data.objects:
        if o.name.startswith('dyn_door') and atlas != 'stuff': o.hide_render = True
    t.select_set(True); bpy.context.view_layer.objects.active = t; t.data.uv_layers.active = t.data.uv_layers['LM']
    img = bpy.data.images.new('bake', size, size, alpha=False, float_buffer=True)
    for s in t.material_slots:
        n = s.material.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; s.material.node_tree.nodes.active = n
    sc.render.bake.margin = 0
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, use_clear=True)
    px = np.array(pixels(img)[..., :3], np.float32); bpy.data.objects.remove(t); bpy.data.images.remove(img); return px

if MODE == 'build': build()
else: bake(sys.argv[3], sys.argv[4], int(sys.argv[5]), int(sys.argv[6]))
