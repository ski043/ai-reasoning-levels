"""The living room outside the snow globe, seen from inside it. Real scale: the globe is 11 cm wide.
Three light layers are rendered separately so the browser can flicker the fire and flash the fireworks."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
sc = reset(); random.seed(4)
W = int(sys.argv[1]) if len(sys.argv) > 1 else 1024
SPP = int(sys.argv[2]) if len(sys.argv) > 2 else 48
OUT = sys.argv[3] if len(sys.argv) > 3 else '/tmp'
FAR = 2.3
wall = mat('wall', '#6a4f3f', .9); panel = mat('panel', '#d8cdb8', .6); wood = mat('wood', '#5a3018', .35)
table = mat('table', '#6b3a1c', .28); brick = mat('brick', '#6d3426', .9); soot = mat('soot', '#120c0a', 1)
green = mat('green', '#1f3d25', .8); red = mat('red', '#a3192a', .7); cream = mat('cream', '#efe3cc', .7)
gold = mat('gold', '#d9a441', .25, 1.); cloth = mat('cloth', '#7c1f2b', .95); black = mat('black', '#0b0b0f', .5)
rugm = mat('rugm', '#46302a', 1)
# table grain
nt = table.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
w = nt.nodes.new('ShaderNodeTexNoise'); w.inputs['Scale'].default_value = 9; w.inputs['Detail'].default_value = 8
mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 14, 1); tc = nt.nodes.new('ShaderNodeTexCoord')
cr = nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].color = (*srgb('#3b1c0c'), 1); cr.color_ramp.elements[1].color = (*srgb('#8a5229'), 1)
nt.links.new(tc.outputs['Object'], mp.inputs[0]); nt.links.new(mp.outputs[0], w.inputs[0]); nt.links.new(w.outputs[0], cr.inputs[0]); nt.links.new(cr.outputs[0], b.inputs['Base Color'])

groups = {'fire': [], 'rest': [], 'flash': []}
def glow(name, objs_group, color, strength, maker):
    m = mat(name, '#000000', 1, emit=color, emit_strength=strength); o = maker(m); groups[objs_group].append((m, strength)); return o

box('floor', (8, 8, .1), (0, 0, -.05), rugm); box('ceil', (8, 8, .1), (0, 0, 2.95), panel)
for x in (-3.3, 3.3): box('w', (.1, 8, 3), (x, 0, 1.45), wall)
box('back', (8, .1, 3), (0, -3, 1.45), wall)
# far wall with window hole
wx0, wx1, wz0, wz1 = -.62, .95, .62, 2.55
for a in (((-3.3 + wx0) / 2, (wx0 + 3.3), 0, 3), ((3.3 + wx1) / 2, (3.3 - wx1), 0, 3), ((wx0 + wx1) / 2, wx1 - wx0, 0, wz0), ((wx0 + wx1) / 2, wx1 - wx0, wz1, 3)):
    box('fw', (a[1], .12, a[3] - a[2]), (a[0], FAR + .06, (a[2] + a[3]) / 2), wall)
box('sill', (1.8, .22, .05), (.165, FAR - .06, wz0), panel, .01)
for x in (wx0, wx0 + .52, wx1 - .52, wx1): box('mv', (.05, .06, wz1 - wz0), (x, FAR + .02, (wz0 + wz1) / 2), panel, .008)
for z in (wz0, 1.3, 1.95, wz1): box('mh', (wx1 - wx0, .05, .045), ((wx0 + wx1) / 2, FAR + .02, z), panel, .008)
# curtains
for s, cx in ((-1, wx0 - .16), (1, wx1 + .16)):
    pts = []; n = 40
    for i in range(n): pts.append((cx + (i / (n - 1) - .5) * .46, FAR - .1 + .035 * math.sin(i * 1.25)))
    poly('cur', [(x, y, .05) for x, y in pts] + [(x, y, 2.75) for x, y in pts], [(i, i + 1, i + n + 1, i + n) for i in range(n - 1)], cloth, smooth=True)
box('rod', (2.6, .03, .03), (.165, FAR - .1, 2.76), gold)
# night city outside
sky = mat('sky', '#000000', 1, emit='#1a2f66', emit_strength=.55); groups['rest'].append((sky, .55))
quad('skyq', (30, 16), sky, (0, 14, 3))
cw = mat('citywin', '#000000', 1, emit='#ffc36b', emit_strength=5); groups['rest'].append((cw, 5))
for i in range(26):
    x = random.uniform(-6, 7); h = random.uniform(-.2, 1.5) ; bw = random.uniform(.5, 1.1)
    box('bld', (bw, .3, h + 5), (x, 11 + random.random() * 2, h - 2.4 + .9), black)
    for k in range(9): quad('win', (.05, .08), cw, (x + random.uniform(-.4, .4) * bw, 10.6, random.uniform(0, h + .8)))
# fireplace
fx = -1.95
box('chim', (1.7, .4, 3), (fx, FAR - .1, 1.45), wall)
for x in (-.62, .62): box('pil', (.24, .2, 1.1), (fx + x, FAR - .36, .55), panel, .015)
box('lint', (1.5, .2, .26), (fx, FAR - .36, 1.0), panel, .015); box('mantel', (1.75, .34, .07), (fx, FAR - .4, 1.17), wood, .012)
box('fb', (1.0, .02, .9), (fx, FAR - .295, .45), soot)
for i in range(3): cyl('log', .05, .7, wood, (fx - .35, FAR - .36 + i * .035, .1 + i % 2 * .07), rot=(0, math.pi / 2, i * .1))
def flames(m):
    for i in range(17):
        h = random.uniform(.18, .5) * (1 - abs(i - 8) / 14)
        lathe('fl', [(0, 0), (.045, .06), (.05, .14), (.02, h * .8), (0, h)], m, 10, (fx + (i - 8) * .045, FAR - .4 + random.uniform(-.03, .03), .14), smooth=True)
glow('flame', 'fire', '#ff7a1e', 34, flames)
for i in range(4):  # stockings
    x = fx - .55 + i * .36; c = (red, green, cream, red)[i]
    prism('st', [(-.05, 0), (.05, 0), (.05, -.22), (.13, -.27), (.1, -.34), (-.03, -.32), (-.055, -.2)], .04, c, .01, (x, FAR - .5, 1.13), (math.pi / 2, 0, 0))
    box('cuff', (.13, .06, .05), (x, FAR - .52, 1.12), cream, .012)
def candles(m):
    for i, x in enumerate((-.75, -.64, -.55, .5, .62, .74)):
        h = (.18, .26, .14, .16, .28, .2)[i]
        cyl('cd', .018, h, cream, (fx + x, FAR - .42, 1.205)); sphere('cf', .011, m, (fx + x, FAR - .42, 1.225 + h), 10, 8, (1, 1, 2.2))
glow('candle', 'fire', '#ffb347', 90, candles)
for i in range(60):  # garland
    a = i / 59; x = fx - .85 + 1.7 * a
    for k in range(5): sphere('gr', random.uniform(.02, .035), green, (x, FAR - .5 + random.uniform(-.05, .05), 1.2 - .07 * math.sin(a * math.pi * 3) ** 2 + random.uniform(-.03, .03)), 6, 4)
frame = box('pic', (.7, .04, .8), (fx, FAR - .33, 1.95), gold, .01); box('canvas', (.58, .02, .68), (fx, FAR - .352, 1.95), mat('pict', '#2f4a55', .6))
# longcase clock between fireplace and window. Hands are drawn live in the browser.
kx = -1.0 + .02
box('case', (.34, .26, 2.1), (kx - .02, FAR - .15, 1.05), wood, .012); box('hood', (.42, .3, .46), (kx - .02, FAR - .16, 2.18), wood, .015)
prism('ped', [(-.24, 0), (.24, 0), (0, .16)], .3, wood, .01, (kx - .02, FAR - .01, 2.4), (math.pi / 2, 0, 0))
cyl('dial', .155, .012, cream, (kx - .02, FAR - .315, 2.17), 48, rot=(math.pi / 2, 0, 0)); 
tube('bezel', [(kx - .02 + .16 * math.cos(i / 48 * TAU), FAR - .33, 2.17 + .16 * math.sin(i / 48 * TAU)) for i in range(48)], .011, gold, closed=True)
for i in range(12):
    a = i / 12 * TAU; box('tk', (.008 if i % 3 else .013, .003, .024 if i % 3 else .036), (0, 0, 0), black); place(bpy.context.scene.collection.objects[-1], (0, 0, .125)); place(bpy.context.scene.collection.objects[-1], (kx - .02, FAR - .33, 2.17), (0, a, 0))
box('door', (.2, .02, 1.1), (kx - .02, FAR - .285, 1.2), black, .005); cyl('bob', .06, .015, gold, (kx + .01, FAR - .3, .9), rot=(math.pi / 2, 0, 0)); box('rod2', (.008, .008, .7), (kx - .01, FAR - .3, 1.3), gold)
# Christmas tree
tx, ty = 1.75, 1.45
cyl('trunk', .05, 2, wood, (tx, ty, .1))
bm = bmesh.new()
for i in range(2600):
    t = random.random() ** .75; z = .35 + t * 1.95; r = (1 - t) * .82 + .05; a = random.random() * TAU
    q = random.uniform(.55, 1) * r; c = Vector((tx + math.cos(a) * q, ty + math.sin(a) * q, z - q * .18 + random.uniform(-.05, .05)))
    d = Vector((math.cos(a), math.sin(a), -.25 + random.uniform(-.3, .3))).normalized() * random.uniform(.09, .17); s = d.cross(Vector((random.random() - .5, random.random() - .5, 1))).normalized() * .035
    bm.faces.new([bm.verts.new(c - d * .5 - s), bm.verts.new(c - d * .5 + s), bm.verts.new(c + d * .5)])
obj_from(bm, 'tree', green, uv=None)
for c, colr in enumerate(('#ffb454', '#ffb454', '#ff3b30', '#3f8cff', '#ffb454', '#38d06a')):
    def lights(m):
        for i in range(34):
            t = random.random() ** .8; r = (1 - t) * .84 + .05; a = random.random() * TAU; z = .4 + t * 1.9
            sphere('tl', .009, m, (tx + math.cos(a) * r, ty + math.sin(a) * r, z - r * .18), 8, 6)
    glow(f'tl{c}', 'rest', colr, 95, lights)
for i in range(40):
    t = random.random(); r = (1 - t) * .8 + .04; a = random.random() * TAU
    sphere('bb', .035, random.choice((red, gold, gold, cream)), (tx + math.cos(a) * r, ty + math.sin(a) * r, .35 + t * 1.85 - r * .18), 14, 10)
glow('star', 'rest', '#ffd27a', 26, lambda m: sphere('star', .05, m, (tx, ty, 2.42), 10, 8))
for i in range(6): box('gift', [random.uniform(.2, .4) for _ in range(3)], (tx + random.uniform(-.7, .5), ty + random.uniform(-.6, .3), .15), random.choice((red, cream, green, gold)), .01, rot=(0, 0, random.random()))
# fairy lights around the window
def garl(m):
    for i in range(46):
        a = i / 45; p = a * 3
        if p < 1: x, z = wx0 - .06, .7 + p * 1.9
        elif p < 2: x, z = wx0 - .06 + (p - 1) * (wx1 - wx0 + .12), 2.6 - .1 * math.sin((p - 1) * math.pi * 3) ** 2
        else: x, z = wx1 + .06, 2.6 - (p - 2) * 1.9
        sphere('gl', .009, m, (x + random.uniform(-.02, .02), FAR - .05, z), 8, 6)
glow('garl', 'rest', '#ffc06a', 80, garl)
# armchair on the left, side lamp
box('seat', (.8, .8, .4), (-2.4, .5, .35), cloth, .12, 4); box('bk', (.25, .85, 1.0), (-2.75, .5, .75), cloth, .12, 4)
for y in (.02, .98): box('arm', (.8, .2, .35), (-2.4, y, .6), cloth, .09, 4)
# bookshelves behind and to the sides
for sx in (-3.1, 3.1):
    for z in range(6):
        box('sh', (.3, 2.2, .03), (sx, -1.4, .4 + z * .4), wood)
        y = -2.4
        while y < -.4:
            t = random.uniform(.025, .06); h = random.uniform(.2, .32)
            box('bk', (.2, t, h), (sx - math.copysign(.02, sx), y, .42 + z * .4 + h / 2), mat(f'bk{random.randrange(6)}', random.choice(('#7a2b22', '#28463f', '#c7a867', '#29365c', '#5b3a55', '#a8552b')), .8)); y += t + .004
glow('lamp', 'rest', '#ffbe78', 7, lambda m: lathe('shade', [(.17, 0), (.11, .26)], m, 32, (2.55, .1, 1.35)))
cyl('lampst', .015, 1.3, gold, (2.55, .1, 0))
# table and what stands around the globe
TT = .72
box('tt', (2.0, 1.45, .05), (0, .35, TT - .025), table, .012)
lathe('flute', [(.03, 0), (.03, .003), (.004, .01), (.004, .09), (.018, .12), (.026, .17), (.024, .22)], mat('champ', '#e8b04a', .1, .4), 32, (.33, .16, TT), smooth=True)
lathe('hat', [(.075, 0), (0, .19)], red, 32, (-.5, .1, TT), smooth=True); sphere('pom', .018, gold, (-.5, .1, TT + .195), 12, 8)
for i, (c, dx) in enumerate((('#28463f', 0), ('#c7a867', .01), ('#7a2b22', -.012))): box('bookt', (.24, .17, .035), (.5 + dx, .5, TT + .018 + i * .036), mat(f'btt{i}', c, .8), .003, rot=(0, 0, .2 * i))
box('mbox', (.053, .036, .015), (-.18, -.06, TT + .008), mat('mbx', '#c2392b', .8), .001, rot=(0, 0, .6))
# globe foot below us, so the table does not start under our feet
lathe('foot', [(0, .0), (.062, 0), (.062, .012), (.054, .03), (.0535, .0385), (0, .0385)], wood, 64, (0, -.004, TT), smooth=True)

lights = {
    'fire': [point('fireL', (fx, FAR - .62, .42), '#ff8a35', 26, .16)],
    'rest': [area('moon', (.2, FAR + .5, 1.9), (0, 0, .7), (1.5, 1.9), '#5d86ff', 22), point('lampL', (2.55, .1, 1.5), '#ffb777', 7, .1)] + [point('tr', (tx + math.cos(a) * .9, ty + math.sin(a) * .9 - .1, z), '#ffae5e', .9, .1) for a, z in ((3.6, .9), (4.6, 1.2), (3.9, 1.8))],
    'flash': [area('fw', (.16, FAR + .35, 1.75), (0, 0, .7), (1.5, 1.9), '#ffffff', 60)],
}
for l in sum(lights.values(), []): l.visible_camera = False
world()
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (0, .005, TT + .056); cam.rotation_euler = (math.pi / 2, 0, 0)
cd.type = 'PANO'; cd.panorama_type = 'EQUIRECTANGULAR'; cd.clip_start = .001
cd.dof.use_dof = True; cd.dof.focus_distance = .28; cd.dof.aperture_fstop = 1; 
cd.lens = 9; cd.dof.aperture_fstop = 1.5   # lens / fstop = aperture diameter: 6 mm
sc.render.resolution_x, sc.render.resolution_y = W, W // 2
sc.cycles.samples = SPP; sc.cycles.use_denoising = True; sc.cycles.sample_clamp_indirect = 4; sc.cycles.max_bounces = 5
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'
for g in groups:
    for k in groups:
        for m, s in groups[k]:
            next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Emission Strength'].default_value = s if k == g else 0
        for l in lights[k]: l.hide_render = k != g
    sc.render.filepath = f'{OUT}/pano_{g}.exr'; bpy.ops.render.render(write_still=True)
print('done')
