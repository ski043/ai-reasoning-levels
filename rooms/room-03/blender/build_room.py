"""Models the lantern room and bakes its light. Usage: python build_room.py [size] [samples]
Blender axes: x right, y towards the front window, z up (three.js: x, z, -y)."""
import bpy, bmesh, math, random, sys, os, time
import numpy as np
from mathutils import Matrix, Vector, noise
SIZE = int(sys.argv[1]) if len(sys.argv) > 1 else 512
SAMPLES = int(sys.argv[2]) if len(sys.argv) > 2 else 48
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "room")
os.makedirs(OUT, exist_ok=True)
random.seed(1911)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
rad = math.radians
T = lambda x, y, z=0: Matrix.Translation((x, y, z))
R = lambda d, ax='Z': Matrix.Rotation(rad(d), 4, ax)
Sc = lambda x, y, z: Matrix.Diagonal((x, y, z, 1))
def polar(a, r, z=0, rot=0): return T(r*math.cos(rad(a)), r*math.sin(rad(a)), z) @ R(a-90+rot)

COL = dict(floor=(.20,.10,.05), walnut=(.13,.06,.03), paint=(.035,.10,.10), iron=(.03,.04,.04), brass=(.6,.4,.16), copper=(.55,.25,.14),
  dome=(.02,.035,.08), rug=(.22,.07,.05), linen=(.75,.70,.60), velvet=(.32,.07,.03), leather=(.18,.05,.03), paper=(.7,.62,.46), books=(.3,.2,.12),
  canvas=(.42,.34,.20), rubber=(.02,.02,.02), enamel=(.7,.7,.65), bulb=(.8,.8,.8), ember=(.3,.1,.05), picture=(.3,.3,.3))
MAT = {}
for n, c in COL.items():
    m = bpy.data.materials.new(n); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = .7
    MAT[n] = m
parts = []

def finish(bm, mat, M=Matrix(), smooth=True, uv='cube', color=(1,1,1), grain=None, keep=False, name=None):
    bm.normal_update()
    L = bm.loops.layers.uv.new('UVMap'); C = bm.loops.layers.float_color.new('Color')
    if uv == 'cube':
        co = np.array([v.co for v in bm.verts]); ext = co.max(0)-co.min(0)
        g = int(np.argmax(ext)) if grain is None else grain
        off = (random.random()*3, random.random()*3)
        for f in bm.faces:
            n = [abs(x) for x in f.normal]; k = n.index(max(n)); ax = [i for i in range(3) if i != k]
            if g in ax and ax[0] != g: ax.reverse()
            for l in f.loops: l[L].uv = (l.vert.co[ax[0]]+off[0], l.vert.co[ax[1]]+off[1])
    elif callable(uv):
        for f in bm.faces:
            for l in f.loops: l[L].uv = uv(l.vert.co)
    for f in bm.faces:
        f.smooth = smooth
        for l in f.loops: l[C] = (*color, 1)
    me = bpy.data.meshes.new(name or mat); bm.to_mesh(me); bm.free()
    me.transform(M)
    if M.determinant() < 0: me.flip_normals()
    me.materials.append(MAT[mat])
    o = bpy.data.objects.new(name or mat, me); S.collection.objects.link(o)
    if smooth and uv != 'raw': me.set_sharp_from_angle(angle=rad(42))
    if not keep: parts.append(o)
    return o

def box(mat, size, M=Matrix(), bevel=.008, seg=2, **k):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x*size[0], v.co.y*size[1], v.co.z*size[2]))
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size)*.45), segments=seg, profile=.5, affect='EDGES')
    return finish(bm, mat, M, **k)

def lathe(mat, prof, M=Matrix(), seg=32, a0=0, a1=360, flute=0, flute_from=0, **k):
    bm = bmesh.new(); full = abs(a1-a0) >= 360; n = seg if full else seg+1; rings = []
    for i, (r, z) in enumerate(prof):
        ring = []
        for j in range(n):
            a = rad(a0+(a1-a0)*j/seg)
            rr = r*(1+flute*max(0, i/len(prof)-flute_from)*abs(math.sin(a*4))) if flute else r
            ring.append(bm.verts.new((rr*math.cos(a), rr*math.sin(a), z)))
        rings.append(ring)
    for p, q in zip(rings, rings[1:]):
        for j in range(seg): bm.faces.new((p[j], p[(j+1) % n], q[(j+1) % n], q[j]))
    if full:
        for ring, r in ((rings[0], prof[0][0]), (rings[-1], prof[-1][0])):
            if r > 1e-4 and k.get('cap', True): bm.faces.new(ring if ring is rings[-1] else ring[::-1])
    k.pop('cap', None)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    if full: bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return finish(bm, mat, M, **k)
def cyl(mat, r, h, M=Matrix(), seg=24, b=.004, **k): return lathe(mat, [(r-b, 0), (r, b), (r, h-b), (r-b, h)], M, seg, **k)
def ball(mat, r, M=Matrix(), seg=24, **k):
    return lathe(mat, [(r*math.sin(math.pi*i/14), -r*math.cos(math.pi*i/14)) for i in range(15)], M, seg, **k)

def tube(mat, pts, r, M=Matrix(), seg=12, closed=False, **k):
    pts = [Vector(p) for p in pts]; n = len(pts); bm = bmesh.new(); rings = []; up = None
    for i, p in enumerate(pts):
        d = ((pts[(i+1) % n]-pts[i-1]) if closed else (pts[min(i+1, n-1)]-pts[max(i-1, 0)])).normalized()
        if up is None: up = d.orthogonal().normalized()
        up = (up-d*up.dot(d)).normalized(); s = d.cross(up); rr = r(i/(n-1)) if callable(r) else r
        rings.append([bm.verts.new(p+(up*math.cos(2*math.pi*j/seg)+s*math.sin(2*math.pi*j/seg))*rr) for j in range(seg)])
    for i in range(n if closed else n-1):
        a, b = rings[i], rings[(i+1) % n]
        for j in range(seg): bm.faces.new((a[j], a[(j+1) % seg], b[(j+1) % seg], b[j]))
    if not closed: bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    return finish(bm, mat, M, **k)
def arc(cx, cz, r, a0, a1, n=12, y=0): return [(cx+r*math.cos(rad(a0+(a1-a0)*i/n)), y, cz+r*math.sin(rad(a0+(a1-a0)*i/n))) for i in range(n+1)]
def ring(mat, R0, r, M=Matrix(), seg=64, s2=10, **k): return tube(mat, [(R0*math.cos(2*math.pi*i/seg), R0*math.sin(2*math.pi*i/seg), 0) for i in range(seg)], r, M, s2, True, **k)

# ───────────── shell
RV = 5.7; AP = RV*math.cos(rad(11.25)); W = 2*RV*math.sin(rad(11.25))
bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=64, radius=5.75)
finish(bm, 'floor', uv=lambda c: (c.x, c.y), smooth=False)
bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=96, radius=2.75)
for f in list(bm.faces):
    e = bmesh.ops.extrude_face_region(bm, geom=[f]); [setattr(v.co, 'z', .018) for v in e['geom'] if isinstance(v, bmesh.types.BMVert)]
finish(bm, 'rug', T(0, .9), uv=lambda c: (c.x/5.5+.5, c.y/5.5+.5), smooth=False)
for r in (3.6, 3.68, 5.2): ring('brass', r, .008, T(0, 0, .001), 96, 6)

WINDOWS = range(-5, 6)
for k in range(16):
    k = k-5; a = 90+22.5*k; win = k in WINDOWS
    if win:
        box('walnut', (W, .16, .60), polar(a, AP+.02, .30), .004)
        for dx in (-.52, .52):
            box('walnut', (.86, .03, .36), polar(a, AP-.07, .33) @ T(dx, 0), .012, 3)
        box('brass', (W-.1, .02, .02), polar(a, AP-.075, .56), .004)
        box('walnut', (W, .10, .10), polar(a, AP-.075, .05), .012)
        box('walnut', (W+.02, .36, .05), polar(a, AP-.05, .635), .014, 3)
        box('iron', (W, .07, .06), polar(a, AP, 3.42), .01)
        box('iron', (W, .09, .06), polar(a, AP, .69), .01)
        # the diamond glazing of a real lantern room, above eye level
        for s in (1, -1):
            for h in (-.5, .5):
                l = math.hypot(W/2, 1.0)
                box('iron', (l, .03, .028), polar(a, AP, 3.94) @ T(h*W/2*1.0, 0) @ R(s*math.degrees(math.atan2(1.0, W/2)), 'Y'), .005, 1)
    else:
        box('walnut', (W, .16, 4.5), polar(a, AP+.04, 2.25), 0, grain=2)
        box('walnut', (W, .10, .16), polar(a, AP-.08, .08), .015)
        box('walnut', (W, .10, .07), polar(a, AP-.07, 2.95), .015)
        for dx in (-.52, .52): box('paint', (.84, .03, 1.15), polar(a, AP-.05, 3.70) @ T(dx, 0), .014, 3)
        for dx in (-.95, .95): box('walnut', (.12, .06, 4.4), polar(a, AP-.055, 2.2) @ T(dx, 0), .01)
    box('iron', (W+.05, .22, .30), polar(a, AP+.02, 4.60), .02)
    # mullion on the edge a+11.25; the front window is three bays wide without heavy columns
    e = a+11.25; thin = abs(((e-90+180) % 360)-180) < 20
    w = .045 if thin else .15
    box('iron', (w, w*1.25, 4.5), polar(e, RV-.02, 2.25), .012, grain=2)
    if not thin:
        cyl('brass', .028, 3.7, polar(e, RV-.14, .68), 10); 
        for z in (.68, 2.5, 4.3): ball('brass', .05, polar(e, RV-.14, z), 12)
    box('brass', (.16, .10, .26), polar(e, RV-.10, 4.60), .02)
# cornice, hidden cove light, dome
ringp = lambda pr, mat, **k: lathe(mat, pr, seg=64, cap=False, **k)
ringp([(5.62, 4.72), (5.42, 4.72), (5.34, 4.78), (5.30, 4.90), (5.36, 4.94), (5.62, 4.86)], 'brass')
ringp([(5.60, 4.90), (5.46, 4.905)], 'bulb')
dome = [(5.62*math.cos(t), 4.86+2.35*math.sin(t)) for t in np.linspace(0, 1.46, 26)]
bm = bmesh.new(); rows = []
for r, z in dome: rows.append([bm.verts.new((r*math.cos(2*math.pi*j/96), r*math.sin(2*math.pi*j/96), z)) for j in range(96)])
for p, q in zip(rows, rows[1:]):
    for j in range(96): bm.faces.new((p[(j+1) % 96], p[j], q[j], q[(j+1) % 96]))
finish(bm, 'dome', uv=lambda c: (.5+c.x/11.3, .5+c.y/11.3))
for k in range(16):
    e = 11.25+22.5*k
    tube('brass', [(r*math.cos(rad(e))*.992, r*math.sin(rad(e))*.992, z-.01) for r, z in dome[::2]], .035, seg=8)
for i in (9, 17): ring('brass', dome[i][0]*.99, .025, T(0, 0, dome[i][1]-.01), 96, 8)
cyl('brass', .75, .10, T(0, 0, 7.12), 48); cyl('brass', .30, .30, T(0, 0, 6.85), 32); cyl('brass', .055, 2.0, T(0, 0, 4.9), 16)

# ───────────── hatch door (back, centre)
D = polar(270, AP-.06)
# local: +y outward, front faces -y
face = lambda z, x=0, y=0: D @ T(x, y, z) @ R(90, 'X')
lathe('iron', [(1.10, -.02), (1.10, .08), (1.04, .12), (.96, .12), (.94, .05), (.94, -.02)], face(1.22), 64, cap=False)
lathe('brass', [(0, .11), (.5, .10), (.86, .07), (.92, .045), (.93, 0)], face(1.22), 64)
ring('brass', .80, .022, face(1.22) @ T(0, 0, .085), 64)
for i in range(24): ball('brass', .026, face(1.22) @ R(i*15) @ T(1.0, 0, .125), 10)
ring('iron', .30, .024, face(1.22) @ T(0, 0, .27), 48); cyl('brass', .07, .2, face(1.22) @ T(0, 0, .1), 20)
for i in range(6): box('iron', (.30, .03, .025), face(1.22) @ R(i*60) @ T(.15, 0, .27), .008)
for z in (-.45, .45): box('iron', (.34, .16, .10), face(1.22) @ T(-1.0, z, .12), .02)
box('iron', (1.6, .5, .08), D @ T(0, -.2, .05), .02)
for s in (-.4, .4): box('brass', (.9, .02, .02), D @ T(0, s*.4-.25, .095), .004)

# ───────────── bookcases
def bookcase(a, w=1.95, h=2.75, d=.34):
    F = polar(a, AP-.05-d/2)
    for x in (-w/2, w/2): box('walnut', (.05, d, h), F @ T(x, 0, h/2), .008, grain=2)
    box('walnut', (w+.12, d+.06, .07), F @ T(0, -.02, h), .02, 3)
    box('walnut', (w, .03, h), F @ T(0, d/2-.02, h/2), 0)
    box('walnut', (w, d, .62), F @ T(0, -.02, .31), .012)
    for x in (-.48, .48):
        box('walnut', (.86, .03, .48), F @ T(x, -d/2-.03, .33), .015, 3); ball('brass', .022, F @ T(x*.18, -d/2-.06, .36), 12)
    pal = [(.30,.06,.04), (.05,.12,.11), (.42,.27,.10), (.08,.08,.14), (.22,.12,.06), (.5,.42,.28), (.12,.16,.08)]
    for s in range(5):
        z = .64+s*.42
        box('walnut', (w-.05, d-.03, .03), F @ T(0, 0, z), .005)
        x = -w/2+.05
        while x < w/2-.10:
            if random.random() < .07:
                x += .13; c = random.choice(['brass', 'enamel', 'copper'])
                lathe(c, [(.04, 0), (.055, .02), (.07, .10), (.03, .17), (.035, .2)], F @ T(x-.06, -.04, z+.015), 16); continue
            t = random.uniform(.022, .055); hh = random.uniform(.22, .34); dd = random.uniform(.17, .23)
            lean = random.uniform(4, 11) if random.random() < .06 else 0
            c = [q*random.uniform(.7, 1.2) for q in random.choice(pal)]
            B = F @ T(x+t/2+lean*.004, -.02-random.random()*.02, z+.015+hh/2) @ R(lean, 'Y')
            box('books', (t, dd, hh), B, .005, 1, color=c)
            for q in (.3, -.3): box('brass', (t*1.02, .004, .008), B @ T(0, -dd/2, q*hh), 0)
            x += t+.002+lean*.008
for a in (247.5, 225, 315): bookcase(a)
# picture above the diver's bay
P = polar(292.5, AP-.10, 1.85)
box('brass', (1.24, .05, .94), P, .02, 3)
bm = bmesh.new(); vs = [bm.verts.new((x*.55, -.03, z*.40)) for x, z in ((-1,-1),(1,-1),(1,1),(-1,1))]; bm.faces.new(vs)
finish(bm, 'picture', P, uv=lambda c: (c.x/1.1+.5, c.z/.8+.5), smooth=False)
tube('brass', [(0, 0, .5), (0, -.12, .56), (0, -.2, .52)], .010, P, 8); cyl('brass', .025, .5, P @ T(-.25, -.2, .5) @ R(90, 'Y'), 12)

# ───────────── bed
B = T(0, .9)
box('walnut', (2.10, 2.30, .20), B @ T(0, 0, .28), .02, 3)
for x in (-.98, .98):
    for y in (-1.08, 1.08): lathe('brass', [(.03, 0), (.045, .02), (.05, .06), (.03, .1), (.03, .2)], B @ T(x, y), 16)
mattress = box('linen', (2.0, 2.2, .26), B @ T(0, 0, .50), .07, 5)
def bedstead(y, h):
    F = B @ T(0, y)
    tube('brass', [(-1.02, 0, .1), (-1.02, 0, h-.35)]+arc(-.67, h-.35, .35, 180, 90)+arc(.67, h-.35, .35, 90, 0)+[(1.02, 0, .1)], .027, F, 12)
    n = 9
    for i in range(1, n):
        x = -1.02+2.04*i/n; t = h if abs(x) < .67 else h-.35+math.sqrt(max(0, .35**2-(abs(x)-.67)**2))
        cyl('brass', .011, t-.32, F @ T(x, 0, .32), 8); ball('brass', .022, F @ T(x, 0, .32+(t-.32)*.55), 10)
    cyl('brass', .016, 2.04, F @ T(-1.02, 0, .34) @ R(90, 'Y'), 10)
    for x in (-1.02, 1.02): ball('brass', .05, F @ T(x, 0, h-.34), 14)
bedstead(-1.17, 1.22); bedstead(1.17, .82)

def pillow(M, sx, sy, h, mat='linen', seed=0):
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=36, y_segments=26, size=1); top = bm.verts[:]
    geo = bmesh.ops.duplicate(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:])['geom']; bot = [g for g in geo if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.reverse_faces(bm, faces=[g for g in geo if isinstance(g, bmesh.types.BMFace)])
    for vs, s in ((top, 1), (bot, -1)):
        for v in vs:
            x, y = v.co.x, v.co.y; p = max(0, (1-x**4)*(1-y**4))**.55
            wr = noise.noise(Vector((x*2.2+seed, y*2.2, s)))*.16+noise.noise(Vector((x*6+seed, y*5, s)))*.05
            e = 1-.09*(1-abs(x)**2)*abs(y)**3; e2 = 1-.09*(1-abs(y)**2)*abs(x)**3
            v.co = Vector((x*sx/2*e2, y*sy/2*e, s*h/2*p*(1+wr)))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
    return finish(bm, mat, M)
for i, x in enumerate((-.50, .50)):
    pillow(B @ T(x, -.93, .84) @ R(62+i*3, 'X') @ R(i*3-1), .88, .60, .26, seed=i*7)
    pillow(B @ T(x*1.02, -.66, .78) @ R(38-i*4, 'X') @ R(2-i*5), .84, .56, .24, seed=i*5+3)
pillow(B @ T(.08, -.42, .77) @ R(30, 'X') @ R(-6), .62, .36, .18, 'velvet', 9)

def drape(mat, size, seg, M, colliders, frames=70, thick=.02, amp=.01, seed=0):
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=seg[0], y_segments=seg[1], size=.5)
    for v in bm.verts:
        v.co = Vector((v.co.x*size[0], v.co.y*size[1], amp*noise.noise(Vector((v.co.x*7+seed, v.co.y*7, 0)))))
    o = finish(bm, mat, M, uv=lambda c: (c.x, c.y), keep=True)
    for c in colliders:
        if 'Collision' not in c.modifiers: c.modifiers.new('Collision', 'COLLISION'); c.collision.thickness_outer = .012; c.collision.cloth_friction = 40
    m = o.modifiers.new('Cloth', 'CLOTH'); s = m.settings; s.quality = 8; s.mass = .4; s.bending_stiffness = 1.2; s.tension_stiffness = 25; s.compression_stiffness = 10
    m.collision_settings.distance_min = .008; m.collision_settings.use_self_collision = False; m.point_cache.frame_end = frames
    for f in range(1, frames+1): S.frame_set(f)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); me.transform(o.matrix_world)
    bpy.data.objects.remove(o); n = bpy.data.objects.new(mat, me); S.collection.objects.link(n)
    so = n.modifiers.new('s', 'SOLIDIFY'); so.thickness = thick; so.offset = 1; sb = n.modifiers.new('b', 'SUBSURF'); sb.levels = 1
    me2 = bpy.data.meshes.new_from_object(n.evaluated_get(bpy.context.evaluated_depsgraph_get())); n.modifiers.clear(); n.data = me2
    for p in me2.polygons: p.use_smooth = True
    parts.append(n); return n
bedside = box('linen', (2.06, 2.24, .30), B @ T(0, 0, .30), .02, keep=True)
duvet = drape('linen', (2.75, 1.75), (84, 54), B @ T(0, .27, .70), [mattress, bedside], seed=3, thick=.045, amp=.09)
throw = drape('velvet', (2.95, .72), (92, 24), B @ T(0, .72, .84) @ R(4), [duvet, mattress, bedside], seed=8, thick=.012, amp=.05)
bpy.data.objects.remove(bedside)
for o in (mattress, duvet): o.modifiers.clear()

for x in (-1.5, 1.5):
    lathe('walnut', [(.20, 0), (.21, .03), (.06, .07), (.045, .2), (.07, .32), (.045, .42), (.10, .5), (.27, .53), (.275, .555), (.27, .57)], T(x, -.02), 32)
    lathe('brass', [(.10, .57), (.105, .59), (.07, .62), (.085, .65), (.09, .67)], T(x, -.02), 24)
# trunk at the foot of the bed
K = T(0, 2.48)
box('leather', (1.05, .46, .36), K @ T(0, 0, .19), .012); box('leather', (1.07, .48, .12), K @ T(0, 0, .43), .03, 4)
for x in (-.33, .33): box('brass', (.05, .50, .50), K @ T(x, 0, .245), .008)
for x in (-.53, .53):
    for y in (-.23, .23): 
        for z in (.03, .36): ball('brass', .032, K @ T(x, y, z), 10)
box('brass', (.10, .02, .12), K @ T(0, .245, .38), .01)
box('books', (.26, .19, .035), K @ T(-.16, -.02, .51) @ R(14), .004, color=(.05,.14,.13)); box('books', (.23, .16, .03), K @ T(-.15, -.02, .543) @ R(-6), .004, color=(.32,.08,.05))

# ───────────── desk (left): local -y faces the room, the guest looks out to sea
A = polar(202.5, 4.95)
box('walnut', (1.75, .82, .05), A @ T(0, 0, .755), .014, 3, grain=0)
box('leather', (1.2, .55, .006), A @ T(0, -.06, .781), .002)
for x in (-.62, .62):
    box('walnut', (.42, .70, .60), A @ T(x, .02, .42), .01, grain=0)
    for z in (.22, .42, .62): box('walnut', (.36, .03, .17), A @ T(x, -.34, z), .01, 3); ball('brass', .018, A @ T(x, -.375, z), 10)
    box('walnut', (.46, .74, .08), A @ T(x, .02, .06), .015)
BK = A @ T(0, -.10, .79)
box('leather', (.66, .45, .018), BK, .004)
for s in (-1, 1):
    bm = bmesh.new(); g = [[bm.verts.new((s*(.005+.305*i/12), y, .012+.034*math.sin(min(1, i/12*1.5+.12)*math.pi*.5)*(1-.75*(i/12)**2))) for y in (-.21, .21)] for i in range(13)]
    for p, q in zip(g, g[1:]): bm.faces.new((p[0], q[0], q[1], p[1]) if s > 0 else (q[0], p[0], p[1], q[1]))
    finish(bm, 'paper', BK, uv=lambda c: (c.x/.62+.5, c.y/.42+.5))
lathe('brass', [(.11, 0), (.11, .015), (.03, .03), (.012, .05), (.012, .36), (0, .37)], A @ T(-.62, .16, .78), 24)
tube('brass', [(0, 0, .36), (.06, -.03, .42), (.16, -.07, .42)], .01, A @ T(-.62, .16, .78), 8)
lathe('brass', [(.03, .09), (.06, .07), (.13, 0), (.125, 0), (.055, .06), (0, .075)], A @ T(-.45, .085, 1.13), 28)
ball('bulb', .034, A @ T(-.45, .085, 1.15), 12)
lathe('enamel', [(.035, 0), (.045, .02), (.04, .05), (.018, .055), (.018, .065)], A @ T(.46, .12, .78), 20)
tube('brass', [(.46, .12, .82), (.50, .16, .92), (.56, .20, 1.03)], lambda t: .003+.004*t, A, 6)
box('walnut', (.26, .15, .03), A @ T(.60, -.16, .795), .006); box('brass', (.17, .02, .016), A @ T(.60, -.16, .835), .004); cyl('rubber', .022, .014, A @ T(.68, -.16, .843), 14); cyl('brass', .02, .04, A @ T(.56, -.16, .80), 12)
for i in range(5): box('paper', (.21, .29, .002), A @ T(.20+.02*i, .27, .782+i*.0025) @ R(8+i*5), 0)
# chair
H = polar(208, 4.0) @ R(12)
box('leather', (.48, .46, .08), H @ T(0, 0, .46), .035, 4); box('walnut', (.50, .48, .05), H @ T(0, 0, .41), .012)
for x in (-.21, .21):
    tube('walnut', [(x, .20, .4), (x, .21, .2), (x*1.05, .23, 0)], lambda t: .024-.008*t, H, 10)
    tube('walnut', [(x*1.05, -.28, 0), (x, -.21, .4), (x, -.22, .65), (x*.95, -.29, .98)], .02, H, 10)
tube('walnut', [(-.21, -.29, .97), (-.1, -.33, 1.0), (.1, -.33, 1.0), (.21, -.29, .97)], .032, H, 10); box('leather', (.36, .035, .24), H @ T(0, -.29, .80) @ R(9, 'X'), .015, 3)

# ───────────── stove, armchair, tables (right)
V = polar(334, 4.55)
lathe('iron', [(.26, .16), (.34, .18), (.36, .24), (.31, .28), (.33, .60), (.31, .86), (.37, .90), (.37, .94), (.22, 1.02), (.12, 1.05), (.10, 1.10)], V, 40)
for i in range(4): tube('iron', [(.24, 0, .2), (.32, 0, .12), (.36, 0, 0)], .028, V @ R(45+90*i), 8)
cyl('iron', .085, 4.95, V @ T(0, 0, 1.05), 24)
for z in (1.6, 2.8, 4.0, 5.2): ring('brass', .09, .012, V @ T(0, 0, z), 24, 8)
fr = V @ T(0, -.325, .55)
box('iron', (.34, .05, .34), fr, .015); box('ember', (.24, .02, .22), fr @ T(0, -.022, 0), .004)
for i in range(6): box('iron', (.016, .03, .25), fr @ T(-.1+.04*i, -.034, 0), .004)
ring('brass', .015, .006, fr @ T(.14, -.05, 0), 12, 6); ring('brass', .355, .010, V @ T(0, 0, .92), 40, 8)
lathe('copper', [(.10, 0), (.13, .02), (.13, .12), (.06, .19), (.03, .2), (.02, .225), (0, .23)], V @ T(.12, .05, 1.0), 28); tube('copper', arc(0, .12, .13, 20, 160), .008, V @ T(.12, .05, 1.0), 8); tube('copper', [(.12, 0, .1), (.17, 0, .15), (.2, 0, .19)], lambda t: .022-.012*t, V @ T(.12, .05, 1.0) @ R(-120), 8)
bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=48, radius=.68); finish(bm, 'iron', V @ T(0, -.06, .006), smooth=False)

C = polar(3, 3.95) @ R(-3-90+215)   # chair faces its local -y; turned towards the front window and bed
def soft(mat, size, M, b, **k): return box(mat, size, M, b, 6, **k)
soft('leather', (.90, .82, .26), C @ T(0, 0, .27), .05); soft('leather', (.60, .66, .20), C @ T(0, -.07, .47), .085)
soft('leather', (.72, .22, .72), C @ T(0, .34, .74) @ R(-12, 'X'), .10)
for s in (-1, 1):
    soft('leather', (.18, .78, .36), C @ T(s*.39, -.02, .42), .06); lathe('leather', [(0, 0), (.09, .005), (.115, .03), (.115, .78), (.09, .805), (0, .81)], C @ T(s*.395, .37, .60) @ R(90, 'X'), 24)
    soft('leather', (.17, .30, .50), C @ T(s*.40, .30, .80) @ R(-10, 'X'), .075)
    for i in range(12): ball('brass', .009, C @ T(s*.395, -.445, .60) @ R(i*30, 'Y') @ T(.09, 0, 0), 6)
    for y in (-.33, .33): lathe('walnut', [(.022, 0), (.03, .02), (.04, .15)], C @ T(s*.36, y), 12)
for x in (-.18, 0, .18):
    for z in (.72, .88): ball('brass', .010, C @ T(x, .195+(z-.72)*.2, z), 8)
pillow(C @ T(.03, .04, .76) @ R(68, 'X') @ R(8), .44, .42, .17, 'velvet', 4)
Q = polar(23, 4.55)
lathe('walnut', [(.24, 0), (.25, .025), (.10, .06), (.04, .12), (.06, .3), (.035, .5), (.08, .66), (.33, .69), (.34, .715), (.33, .735)], Q, 36)
lathe('brass', [(.215, .735), (.215, .755), (.19, .765)], Q, 36)

# ───────────── red button pedestal, telescope
U = polar(62, 4.35)
lathe('iron', [(.25, 0), (.25, .04), (.17, .08), (.12, .14), (.095, .3), (.09, .75), (.13, .86), (.19, .92), (.20, .95)], U, 32)
for i in range(12): cyl('iron', .012, .5, U @ R(i*30) @ T(.10, 0, .25), 6)
lathe('brass', [(.205, .95), (.21, .97), (.205, .99), (.12, 1.0), (.115, .995)], U, 40)
for i in range(8): ball('brass', .010, U @ R(i*45+22) @ T(.17, 0, .995), 8)
Y = polar(118, 4.35)
top = Vector((0, 0, 1.32))
for i in range(3):
    q = Vector((.42*math.cos(rad(90+i*120)), .42*math.sin(rad(90+i*120)), 0)); tube('walnut', [q, q*.5+top*.5, top], lambda t: .018+.006*t, Y, 10)
    ball('brass', .022, Y @ T(*(q+Vector((0, 0, .015)))), 10); tube('brass', [q*.55+top*.45, Vector((0, 0, .60))], .006, Y, 6)
cyl('brass', .045, .12, Y @ T(0, 0, 1.28), 20)
G = Y @ T(0, 0, 1.45) @ R(97, 'X') @ R(180, 'Y') @ T(0, 0, -.45)
lathe('brass', [(0, 0), (.022, 0), (.024, .06), (.018, .07), (.03, .09), (.03, .28), (.038, .29), (.038, .31), (.045, .33), (.045, .62), (.055, .63), (.055, .68), (.045, .68), (.045, .66), (0, .655)], G, 28)
lathe('leather', [(.0465, .36), (.0475, .37), (.0475, .59), (.0465, .60)], G, 28, cap=False)

# ───────────── gramophone cabinet
Z = polar(157.5, 4.98)
box('walnut', (.72, .50, .70), Z @ T(0, 0, .43), .012); box('walnut', (.78, .56, .04), Z @ T(0, 0, .79), .012, 3); box('walnut', (.76, .54, .08), Z @ T(0, 0, .07), .014)
for s in (-1, 1): box('walnut', (.32, .03, .54), Z @ T(s*.175, -.25, .43), .014, 3); ball('brass', .014, Z @ T(s*.03, -.28, .45), 10)
box('walnut', (.42, .40, .15), Z @ T(0, 0, .885), .012); box('brass', (.43, .41, .012), Z @ T(0, 0, .83), .003)
tube('brass', [(0, .17, .95), (0, .20, 1.15), (0, .19, 1.33), (0, .12, 1.42), (0, .03, 1.45)], lambda t: .02+.006*t, Z, 12)
horn = [(.028, 0), (.035, .06), (.05, .14), (.08, .24), (.13, .33), (.20, .39), (.29, .43), (.31, .435)]
lathe('brass', horn+[(.305, .425), (.285, .42), (.195, .375), (.125, .315), (.074, .23), (.044, .13), (.02, 0)], Z @ T(0, .05, 1.45) @ R(66, 'X') @ R(22), 64, flute=.10, flute_from=0, cap=False)
tube('brass', [(.215, .02, .88), (.27, .02, .88), (.27, .02, .82), (.31, .02, .82)], .008, Z, 8)
# umbrella stand, coat? no: coiled rope and lantern by the wall
for i in range(4): ring('canvas', .20-.012*i, .024, polar(337.5-22.5, 4.55, .025+.045*i) @ T(-.55, 0), 40, 8)

# ───────────── curtains framing the front window
def curtain(e, s):
    bm = bmesh.new(); nu, nv = 80, 40; g = []
    for j in range(nv+1):
        t = j/nv; z = .10+3.95*t; tie = math.exp(-((z-1.25)/.42)**2); w = .62*(1-.62*tie)*(1-.12*(1-t)); row = []
        for i in range(nu+1):
            u = i/nu; ph = u*math.pi*2*6.5+math.sin(t*3+u*5)*.5; d = (.060-.028*tie)*math.sin(ph)+.012*math.sin(ph*2.3+t*4)
            row.append(bm.verts.new((s*(u*w-.02), d*1.0-.03*tie, z)))
        g.append(row)
    for p, q in zip(g, g[1:]):
        for i in range(nu): bm.faces.new((p[i], p[i+1], q[i+1], q[i]) if s > 0 else (p[i+1], p[i], q[i], q[i+1]))
    M = polar(e, RV-.30)
    finish(bm, 'velvet', M, grain=2, uv=lambda c: (c.z, c.x*2))
    tube('brass', [(-s*.05, .1, 1.25), (s*.1, -.09, 1.22), (s*.24, -.07, 1.25), (s*.27, .1, 1.28)], .012, M, 8)
    cyl('brass', .018, .86, M @ T(-.12 if s > 0 else -.74, 0, 4.08) @ R(90, 'Y'), 12); ball('brass', .035, M @ T(s*.76, 0, 4.08), 14)
curtain(90-33.75, -1); curtain(90+33.75, 1); curtain(203.75+10, -1) if False else None

# ───────────── wall lights, switch plate
for e in (236.25, 303.75):
    F = polar(e, RV-.13, 2.95)
    lathe('brass', [(.07, 0), (.07, .015), (.03, .03)], F @ R(90, 'X'), 20); tube('brass', [(0, 0, 0), (0, -.10, -.03), (0, -.15, .02), (0, -.15, .08)], .011, F, 8)
    lathe('brass', [(.02, .07), (.05, .09), (.055, .10)], F @ T(0, -.15), 20); ball('bulb', .085, F @ T(0, -.15, .17), 20)
F = polar(281.25, RV-.10)
box('walnut', (.26, .06, .40), F @ T(0, -.02, 1.40), .012, 3); box('enamel', (.20, .02, .34), F @ T(0, -.055, 1.40), .008)
for z in (1.29, 1.51): box('copper', (.09, .03, .03), F @ T(0, -.08, z), .004)
tube('brass', [(0, .02, 1.6), (0, .02, 4.4)], .012, F @ T(0, -.02), 8)

# ───────────── the diver
def diver():
    M = polar(300.5, 4.72); pr = []
    def el(p, s): pr.append(ball('canvas', 1, M @ T(*p) @ Sc(*s), 20, keep=True))
    def li(pts, r): pr.append(tube('canvas', pts, r, M, 14, keep=True))
    el((0, 0, 1.12), (.235, .175, .36)); el((0, 0, .86), (.215, .175, .2)); el((0, .02, 1.38), (.27, .17, .15))
    for s in (-1, 1):
        li([(s*.10, 0, .85), (s*.13, -.02, .5), (s*.135, .0, .16)], lambda t: .115-.022*t)
        li([(s*.23, .02, 1.40), (s*.33, .01, 1.15), (s*.35, -.06, .90), (s*.34, -.10, .80)], lambda t: .095-.03*t)
    bpy.ops.object.select_all(action='DESELECT')
    for o in pr: o.select_set(True)
    bpy.context.view_layer.objects.active = pr[0]; bpy.ops.object.join(); o = pr[0]
    m = o.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .016; q = o.modifiers.new('s', 'SMOOTH'); q.iterations = 6; q.factor = .5
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
    for v in bm.verts:
        c = v.co; n = noise.noise(Vector((c.x*5, c.y*5, c.z*13)))*.014+noise.noise(c*9)*.007+.009*math.sin(c.z*44+4*noise.noise(c*4)); v.co += v.normal*n
    for l in list(bm.loops.layers.uv): bm.loops.layers.uv.remove(l)
    for l in list(bm.loops.layers.float_color): bm.loops.layers.float_color.remove(l)
    finish(bm, 'canvas')
    for s in (-1, 1):
        B2 = M @ T(s*.14, -.05)
        box('leather', (.15, .34, .12), B2 @ T(0, 0, .11), .05, 4); box('iron', (.17, .36, .05), B2 @ T(0, 0, .025), .015); lathe('brass', [(.0, .04), (.05, .03), (.075, 0)], B2 @ T(0, -.12, .13) @ R(15, 'X'), 16)
        lathe('rubber', [(.066, 0), (.075, .02), (.066, .05)], M @ T(s*.34, -.095, .80), 16); ball('leather', 1, M @ T(s*.34, -.125, .70) @ Sc(.06, .07, .10), 16)
        box('iron', (.14, .05, .18), M @ T(s*.10, -.20, 1.16) @ R(6, 'X'), .02, 3)
    box('leather', (.50, .40, .06), M @ T(0, 0, .93), .025, 3); box('brass', (.09, .03, .07), M @ T(0, -.205, .93), .01)
    lathe('copper', [(.33, 1.36), (.335, 1.39), (.30, 1.44), (.20, 1.50), (.165, 1.52), (.165, 1.56)], M @ Sc(1, .78, 1), 40, cap=False)
    for i in range(12): lathe('brass', [(.017, 0), (.017, .02), (.008, .025), (.008, .035)], M @ R(i*30) @ T(.305, 0, 1.40) if False else M @ T(.305*math.cos(rad(i*30)), .305*.78*math.sin(rad(i*30)), 1.41), 8)
    return M
DM = diver()
# the helmet turns, so it is a separate object with its pivot at the neck (faces local -y)
hs = []
def H_(o): hs.append(o)
H_(lathe('copper', [(.165, 0), (.17, .03), (.195, .08), (.205, .15), (.19, .23), (.14, .30), (.07, .335), (0, .345)], seg=40, keep=True))
H_(ring('brass', .168, .018, T(0, 0, .02), 40, 8, keep=True))
def port(M, r):
    H_(lathe('brass', [(r, -.03), (r, .03), (r-.02, .04), (r-.028, .02), (r-.028, 0)], M, 24, cap=False, keep=True)); H_(lathe('rubber', [(0, .008), (r-.02, .008)], M, 24, cap=False, keep=True))
    for d in (-.35, 0, .35): H_(cyl('brass', .004, 2*r*.95, M @ T(d*r*1.6, -r*.95, .035) @ R(-90, 'X'), 6, .001, keep=True))
    for i in range(8): H_(ball('brass', .007, M @ R(i*45) @ T(r-.008, 0, .04), 6, keep=True))
port(T(0, -.195, .16) @ R(90, 'X'), .085)
for s in (-1, 1): port(R(s*78) @ T(0, -.185, .17) @ R(90, 'X'), .062)
port(T(0, -.125, .295) @ R(38, 'X'), .05)
H_(tube('brass', [(.10, .13, .2), (.13, .2, .2), (.13, .24, .16)], .018, seg=8, keep=True))

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name; return o
for o in parts:
    while len(o.data.uv_layers) > 1: o.data.uv_layers.remove(o.data.uv_layers[-1])
helmet = join(hs, 'helmet'); helmet.matrix_world = DM @ T(0, 0, 1.54)
helmet.hide_render = True
room = join(parts, 'room')
ca = room.data.color_attributes; print('colour layers', [c.name for c in ca]); ca.active_color = ca['Color']; ca.render_color_index = ca.active_color_index
print('triangles', sum(len(p.vertices)-2 for p in room.data.polygons))

# ───────────── lightmap UVs
t0 = time.time()
lm = room.data.uv_layers.new(name='Light'); room.data.uv_layers.active = lm
bpy.ops.object.select_all(action='DESELECT'); room.select_set(True); bpy.context.view_layer.objects.active = room
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=rad(66), island_margin=.0012, margin_method='ADD', area_weight=0, scale_to_bounds=False, rotate_method='AXIS_ALIGNED')
bpy.ops.object.mode_set(mode='OBJECT')
lm = room.data.uv_layers['Light']
uv = np.empty(len(room.data.loops)*2, np.float32); lm.data.foreach_get('uv', uv); print('uv', time.time()-t0, uv.min(), uv.max(), uv.reshape(-1, 2).max(0))
u2 = uv.reshape(-1, 2); u2 = .001+(u2-u2.min(0))/(u2.max(0)-u2.min(0))*.998; lm.data.foreach_set('uv', u2.ravel())

# ───────────── lights, in four layers mixed live in the browser
cols = {}
def light(layer, kind, M, energy, color=(1, 1, 1), size=.1, sy=None):
    d = bpy.data.lights.new(layer, kind); d.energy = energy; d.color = color
    if kind == 'AREA':
        d.size = size
        if sy: d.shape = 'RECTANGLE'; d.size_y = sy
    else: d.shadow_soft_size = size
    o = bpy.data.objects.new(layer, d); o.matrix_world = M; S.collection.objects.link(o); cols.setdefault(layer, []).append(o)
warm = (1, .66, .34)
light('lamp', 'POINT', T(0, 0, 3.75), 330, (1, .74, .42), .32)
for i in range(16): light('lamp', 'AREA', polar(i*22.5, 5.42, 4.93) @ R(180-25, 'X'), 11, warm, 2.0, .05)
for e in (236.25, 303.75): light('lamp', 'POINT', polar(e, RV-.32, 3.12), 34, warm, .09)
light('lamp', 'POINT', A @ T(-.45, .085, 1.13), 15, warm, .03)
light('lamp', 'POINT', P @ T(0, -.24, .46), 7, warm, .03)
for k in WINDOWS: light('sea', 'AREA', polar(90+22.5*k, 5.95, 2.4) @ R(-90, 'X'), 60, size=2.1, sy=3.6)
light('jelly', 'POINT', T(-1.5, -.02, .82), 14, size=.09); light('jelly', 'POINT', T(1.5, -.02, .82), 14, size=.09)
for k in (-1, 0, 1): light('eye', 'AREA', polar(90+18*k, 6.3, 2.2) @ R(-90, 'X'), 120, size=1.8, sy=2.2)
light('ember', 'POINT', V @ T(0, -.44, .52), 26, size=.09)

S.render.engine = 'CYCLES'; S.cycles.samples = SAMPLES; S.cycles.max_bounces = 6; S.cycles.diffuse_bounces = 5; S.cycles.use_adaptive_sampling = False
p = bpy.context.preferences.addons['cycles'].preferences
try:
    p.compute_device_type = 'METAL'; p.get_devices(); [setattr(d, 'use', d.type == 'METAL') for d in p.devices]; S.cycles.device = 'GPU'
except Exception as ex: print('cpu bake', ex)

def denoise(px):
    im = bpy.data.images.new('n', SIZE, SIZE, float_buffer=True, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(px)
    sc = bpy.data.scenes.new('comp'); sc.use_nodes = True; nt = sc.node_tree; nt.nodes.clear()
    a, b, c = nt.nodes.new('CompositorNodeImage'), nt.nodes.new('CompositorNodeDenoise'), nt.nodes.new('CompositorNodeComposite'); a.image = im
    nt.links.new(a.outputs[0], b.inputs[0]); nt.links.new(b.outputs[0], c.inputs[0])
    sc.render.resolution_x = sc.render.resolution_y = SIZE; sc.render.resolution_percentage = 100
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
    f = os.path.join(bpy.app.tempdir, 'd.exr'); sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; sc.render.filepath = f
    bpy.ops.render.render(write_still=True, scene=sc.name)
    r = bpy.data.images.load(f, check_existing=False); r.colorspace_settings.name = 'Non-Color'; o = np.empty(SIZE*SIZE*4, np.float32); r.pixels.foreach_get(o)
    bpy.data.images.remove(r); bpy.data.scenes.remove(sc); return o

def bake(layer):
    t0 = time.time()
    for n, ls in cols.items():
        for l in ls: l.hide_render = n != layer
    img = bpy.data.images.new(layer, SIZE, SIZE, float_buffer=True, alpha=False); img.colorspace_settings.name = 'Non-Color'
    for m in room.data.materials:
        nt = m.node_tree; n = nt.nodes.get('bake') or nt.nodes.new('ShaderNodeTexImage'); n.name = 'bake'; n.image = img; nt.nodes.active = n
    bpy.context.view_layer.objects.active = room; room.select_set(True)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, use_clear=True)
    px = np.empty(SIZE*SIZE*4, np.float32); img.pixels.foreach_get(px); px = denoise(px)
    print('baked', layer, round(time.time()-t0, 1), 's'); return px.reshape(SIZE, SIZE, 4)[:, :, :3].clip(0)
from PIL import Image
scales = {}
def enc(x, name):
    s = float(np.percentile(x[x > 0], 99.7)) if (x > 0).any() else 1; scales[name] = s
    return (np.sqrt((x/s).clip(0, 1))*255+.5).astype(np.uint8)[::-1]
Image.fromarray(enc(bake('lamp'), 'lamp')).save(f'{OUT}/light-lamp.webp', quality=93, method=4)
lum = lambda x: x @ np.array([.2126, .7152, .0722], np.float32)
sea, jelly, eye, ember = (lum(bake(n)) for n in ('sea', 'jelly', 'eye', 'ember'))
# jelly light shares the map with the sea; the eye and the stove take the other two channels
Image.fromarray(np.dstack([enc(sea+jelly*.55, 'sea'), enc(eye, 'eye'), enc(ember, 'ember')])).save(f'{OUT}/light-rest.webp', quality=95, method=4)
import json; json.dump(scales, open(f'{OUT}/light.json', 'w')); print(scales)

for o in list(S.collection.objects):
    if o.type == 'LIGHT': bpy.data.objects.remove(o)
for m in room.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
helmet.hide_render = False
room.data.uv_layers.active_index = 0
bpy.ops.export_scene.gltf(filepath=f'{OUT}/room.glb', export_format='GLB', export_yup=True, export_apply=False, export_materials='EXPORT', export_texcoords=True, export_normals=True, export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=True)
print('done', os.path.getsize(f'{OUT}/room.glb')//1024, 'KB')
os._exit(0)
