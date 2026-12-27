"""Build Suite 365: geometry -> lightmap atlas -> Cycles bake -> GLB.

    python blender/build.py            # full quality
    python blender/build.py --draft    # quick low resolution bake
    python blender/build.py --nobake   # geometry only

(needs a Python with Blender's "bpy" module)

Outputs:
    public/models/suite.glb      meshes named <root>__<atlas>, materials <name>__a<atlas>
    public/models/suite.json     roots (pivot, parent), markers, atlas info
    public/lightmaps/*.webp      a<atlas>_{lamps,fire,sky,ao}; decode: pow(rgb, gamma) * scale
"""
import json
import math
import os
import sys
import time

# specialised Metal kernels are what trips the GPU watchdog while baking
os.environ.setdefault('CYCLES_METAL_SPECIALIZATION_LEVEL', '0')

import numpy as np
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

from lib import B, V  # noqa: E402
import arch  # noqa: E402
import furniture  # noqa: E402
import balcony  # noqa: E402
import materials as MATS  # noqa: E402

ARGS = sys.argv[1:]
DRAFT = '--draft' in ARGS
NOBAKE = '--nobake' in ARGS
ONLY = [a.split('=')[1] for a in ARGS if a.startswith('--only=')]

MODEL_DIR = os.path.join(ROOT, 'public', 'models')
LM_DIR = os.path.join(ROOT, 'public', 'lightmaps')
TMP = os.path.join(ROOT, '.blender-tmp')
for d in (MODEL_DIR, LM_DIR, TMP):
    os.makedirs(d, exist_ok=True)

ATLAS_RES = [4096, 4096, 3072]
GAMMA = 2.2
# how much each light group is downsampled after baking
# Lightmaps are smooth and denoised, so half the atlas resolution is plenty.
DOWN = {'lamps': 2, 'fire': 2, 'sky': 2, 'ao': 2}
PAD = 4
CHUNKS = 12  # short bake calls survive a busy GPU far better than one long one

T0 = time.time()


def log(*a):
    print(f'[{time.time() - T0:7.1f}s]', *a, flush=True)


# --------------------------------------------------------------------------- geometry
def build_geometry():
    arch.build_shell()
    furniture.build_furniture()
    balcony.build_balcony()
    for p in B.parts:
        if p.mat in MATS.NO_BAKE or p.mat in MATS.PROBE_LIT:
            p.atlas = -1
        keep = [i for i, f in enumerate(p.F) if len(set(f)) == len(f)]
        if len(keep) != len(p.F):
            p.F = [p.F[i] for i in keep]
            p.N = [p.N[i] for i in keep]
            p.L = [p.L[i] for i in keep]
            p.C = [p.C[i] for i in keep]
            if p.U is not None:
                p.U = [p.U[i] for i in keep]
    B.parts = [p for p in B.parts if p.F]
    # pivots for loose objects = bounding box centre
    for name, r in B.roots.items():
        if r['pivot'] is None:
            pts = [p.P for p in B.parts if p.root == name]
            for q in [n for n, rr in B.roots.items() if rr['parent'] == name]:
                pts += [p.P for p in B.parts if p.root == q]
            if not pts:
                r['pivot'] = (0.0, 0.0, 0.0)
                continue
            all_ = np.concatenate(pts)
            lo, hi = all_.min(0), all_.max(0)
            r['pivot'] = tuple(float(v) for v in (lo + hi) / 2)
            r['extras']['min'] = [float(v) for v in lo]
            r['extras']['max'] = [float(v) for v in hi]
    log(f'{len(B.parts)} parts, {sum(len(p.F) for p in B.parts)} faces, {len(B.roots)} roots')


def box_uv(part):
    """World-space box projection in metres for parts without explicit UVs."""
    U = []
    for f, n in zip(part.F, part.N):
        pts = part.P[list(f)]
        nn = n.sum(0)
        ax = int(np.argmax(np.abs(nn)))
        if ax == 1:
            uv = np.stack([pts[:, 0], -pts[:, 2]], 1)
        elif ax == 0:
            uv = np.stack([-pts[:, 2] * np.sign(nn[0]), pts[:, 1]], 1)
        else:
            uv = np.stack([pts[:, 0] * np.sign(nn[2]), pts[:, 1]], 1)
        U.append(uv)
    part.U = U


# --------------------------------------------------------------------------- atlas packing
def pack_atlas(atlas, res):
    charts = []  # (part index, face ids, min, size)
    for pi, p in enumerate(B.parts):
        if p.atlas != atlas:
            continue
        groups = {}
        for fi, c in enumerate(p.C):
            groups.setdefault(c, []).append(fi)
        for faces in groups.values():
            pts = np.concatenate([p.L[i] for i in faces])
            lo, hi = pts.min(0), pts.max(0)
            charts.append((pi, faces, lo, (hi - lo) * p.weight))
    if not charts:
        return {}, 0
    size = np.array([c[3] for c in charts])
    rot = size[:, 1] > size[:, 0]
    wm = np.where(rot, size[:, 1], size[:, 0])
    hm = np.where(rot, size[:, 0], size[:, 1])

    def attempt(s):
        w = np.maximum(np.ceil(wm * s), 2).astype(int) + 2 * PAD
        h = np.maximum(np.ceil(hm * s), 2).astype(int) + 2 * PAD
        if w.max() > res or h.max() > res:
            return None
        order = np.lexsort((-w, -h))
        pos = np.zeros((len(charts), 2), int)
        shelves = []  # [y, height, used]
        top = 0
        for i in order:
            wi, hi_ = int(w[i]), int(h[i])
            for sh in shelves[-400:]:
                if sh[1] >= hi_ and sh[2] + wi <= res:
                    pos[i] = (sh[2], sh[0])
                    sh[2] += wi
                    break
            else:
                if top + hi_ > res:
                    return None
                shelves.append([top, hi_, wi])
                pos[i] = (0, top)
                top += hi_
        return pos

    lo, hi = 8.0, 3000.0
    best, best_s = None, 0
    for _ in range(22):
        mid = math.sqrt(lo * hi)
        r = attempt(mid)
        if r is None:
            hi = mid
        else:
            lo, best, best_s = mid, r, mid
        if hi / lo < 1.01:
            break
    out = {}
    for i, (pi, faces, mn, sz) in enumerate(charts):
        p = B.parts[pi]
        for fi in faces:
            q = (p.L[fi] - mn) * p.weight * best_s
            if rot[i]:
                q = q[:, ::-1].copy()
                # keep orientation (avoid mirrored charts)
                q[:, 0] = max(1.0, sz[1] * best_s) - q[:, 0]
            out[(pi, fi)] = (q + best[i] + PAD) / res
    return out, best_s


# --------------------------------------------------------------------------- blender meshes
def to_bl(a):
    a = np.asarray(a)
    return np.stack([a[..., 0], -a[..., 2], a[..., 1]], -1)


def make_object(name, part_ids, uv1, bmats, for_bake=False):
    verts, faces, normals, uv0, uvl, mats = [], [], [], [], [], []
    slots = []
    base = 0
    for pi in part_ids:
        p = B.parts[pi]
        verts.append(p.P)
        key = bmats(p)
        if key not in slots:
            slots.append(key)
        mi = slots.index(key)
        for fi, f in enumerate(p.F):
            faces.append([base + i for i in f])
            normals.append(p.N[fi])
            uv0.append(p.U[fi])
            u = uv1.get((pi, fi))
            uvl.append(u if u is not None else np.zeros((len(f), 2)))
            mats.append(mi)
        base += len(p.P)
    V_ = to_bl(np.concatenate(verts))
    me = bpy.data.meshes.new(name)
    me.from_pydata(V_.tolist(), [], faces)
    for k in slots:
        me.materials.append(k)
    me.polygons.foreach_set('material_index', np.array(mats, np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(faces), bool))
    a = me.uv_layers.new(name='UVMap')
    a.uv.foreach_set('vector', np.concatenate(uv0).astype(np.float32).ravel())
    b = me.uv_layers.new(name='lm')
    b.uv.foreach_set('vector', np.concatenate(uvl).astype(np.float32).ravel())
    if for_bake:
        # Cycles writes into the active UV map: that has to be the lightmap one
        me.uv_layers.active_index = 1
        me.uv_layers['lm'].active_render = True
    nl = to_bl(np.concatenate(normals))
    nl = nl / np.maximum(np.linalg.norm(nl, axis=1, keepdims=True), 1e-9)
    me.normals_split_custom_set(nl.tolist())
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'METAL'
    if hasattr(prefs, 'metalrt'):
        prefs.metalrt = 'OFF'
    sc.cycles.device = 'GPU'
    return sc


# --------------------------------------------------------------------------- lights
def srgb_lin(c):
    return tuple(((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


def add_point(col, name, pos, power, color, radius=0.02):
    l = bpy.data.lights.new(name, 'POINT')
    l.energy, l.color, l.shadow_soft_size = power, color, radius
    o = bpy.data.objects.new(name, l)
    o.location = to_bl(np.array(pos))
    col.objects.link(o)
    return o


def add_area(col, name, pos, direction, size, power, color, up=(0, 1, 0)):
    """direction/up are three.js coords."""
    from mathutils import Matrix, Vector
    l = bpy.data.lights.new(name, 'AREA')
    l.shape = 'RECTANGLE'
    l.size, l.size_y = size
    l.energy, l.color = power, color
    o = bpy.data.objects.new(name, l)
    z = -Vector(to_bl(np.array(direction, float))).normalized()
    u = Vector(to_bl(np.array(up, float)))
    x = u.cross(z)
    if x.length < 1e-4:
        x = Vector((1, 0, 0))
    x.normalize()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(to_bl(np.array(pos, float)))
    o.matrix_world = m
    col.objects.link(o)
    return o


LAMP = (1.0, 0.66, 0.38)
FIRE = (1.0, 0.42, 0.13)
CANDLE = (1.0, 0.55, 0.22)
FAIRY = (1.0, 0.68, 0.34)


def make_lights():
    cols = {}
    for g in ('lamps', 'fire', 'sky'):
        c = bpy.data.collections.new('L_' + g)
        bpy.context.scene.collection.children.link(c)
        cols[g] = c
    n = 0
    for m in B.markers:
        nm, p, ex = m['name'], m['pos'], m['extras']
        n += 1
        name = f'{nm}_{n}'
        if nm == 'light_chand':
            add_point(cols['lamps'], name, p, 8.0, LAMP, 0.015)
        elif nm == 'light_chand_core':
            add_point(cols['lamps'], name, p, 34.0, LAMP, 0.14)
        elif nm == 'light_sconce':
            add_point(cols['lamps'], name, p, 17.0, LAMP, 0.05)
        elif nm == 'light_bedlamp':
            add_point(cols['lamps'], name, p, 28.0, (1.0, 0.64, 0.34), 0.03)
        elif nm == 'light_desk':
            add_area(cols['lamps'], name, p, (0, -1, 0), (0.22, 0.08), 22.0, (1.0, 0.72, 0.42), up=(0, 0, 1))
        elif nm == 'light_cove':
            L, axis = ex['len'], ex['axis']
            add_area(cols['lamps'], name, p, (0, 1, 0), (L, 0.05) if axis == 0 else (0.05, L), 2.7, (1.0, 0.64, 0.34), up=(0, 0, 1))
        elif nm == 'light_picture':
            add_area(cols['lamps'], name, p, (0.55, -1, 0), (0.05, 0.62), 4.5, (1.0, 0.75, 0.48), up=(0, 0, 1))
        elif nm == 'light_shelf':
            add_area(cols['lamps'], name, p, (0.5, -1, 0), (0.05, 0.8), 5.0, LAMP, up=(0, 0, 1))
        elif nm == 'light_outlamp':
            add_point(cols['lamps'], name, p, 9.0, (1.0, 0.6, 0.28), 0.05)
        elif nm == 'light_fire':
            add_area(cols['fire'], name, (p[0] + 0.06, p[1] + 0.02, p[2]), (1, 0.05, 0), (0.85, 0.42), 34.0, FIRE)
            add_point(cols['fire'], name + 'i', (p[0] - 0.05, p[1] + 0.02, p[2]), 9.0, FIRE, 0.1)
            add_point(cols['fire'], name + 'o', (p[0] + 0.5, p[1] + 0.25, p[2]), 12.0, FIRE, 0.25)
        elif nm == 'm_flame':
            add_point(cols['fire'], name, p, 1.3 * ex.get('size', 1.0), CANDLE, 0.008)
        elif nm.startswith('fairy'):
            pts = ex['points']
            for k in range(1, len(pts), 3):
                q = pts[k]
                off = (0, -0.02, 0)
                add_point(cols['fire'], f'{name}_{k}', (q[0] + off[0], q[1] + off[1], q[2] + off[2]), 0.22, FAIRY, 0.012)
    # a broad warm bounce under the tray keeps the corners of the suite readable
    add_area(cols['lamps'], 'fill', (0.0, 3.56, 0.0), (0, -1, 0), (7.6, 5.6), 20.0, (1.0, 0.72, 0.48), up=(0, 0, 1))
    # sky: soft boxes in the openings plus a moon casting the glazing bars onto the floor
    for x in (-3.2, 3.2):
        add_area(cols['sky'], f'sky_win{x}', (x, 1.9, -4.23), (0, -0.25, 1), (1.85, 2.5), 24.0, (1, 1, 1))
    add_area(cols['sky'], 'sky_door', (0, 1.75, -4.23), (0, -0.25, 1), (2.2, 3.0), 44.0, (1, 1, 1))
    sun = bpy.data.lights.new('moon', 'SUN')
    sun.energy, sun.color, sun.angle = 1.5, (1, 1, 1), math.radians(1.2)
    o = bpy.data.objects.new('moon', sun)
    from mathutils import Vector
    d = Vector(to_bl(np.array((0.28, -0.56, 0.78), float))).normalized()  # direction of travel
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('-Z', 'Y')
    cols['sky'].objects.link(o)
    return cols


def set_world(strength):
    sc = bpy.context.scene
    w = sc.world or bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    geo = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -1
    mr.inputs['From Max'].default_value = 1
    nt.links.new(geo.outputs['Generated'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], mr.inputs['Value'])
    nt.links.new(mr.outputs[0], ramp.inputs[0])
    el = ramp.color_ramp.elements
    el[0].position, el[0].color = 0.35, (0.06, 0.06, 0.06, 1)
    el[1].position, el[1].color = 0.62, (1, 1, 1, 1)
    bg = nt.nodes.new('ShaderNodeBackground')
    nt.links.new(ramp.outputs[0], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = strength
    out = nt.nodes.new('ShaderNodeOutputWorld')
    nt.links.new(bg.outputs[0], out.inputs['Surface'])


# --------------------------------------------------------------------------- denoise & save
def denoise(arr):
    """arr (H, W, 3) linear -> OpenImageDenoise through the compositor."""
    H, W = arr.shape[:2]
    main = bpy.context.scene
    sc = bpy.data.scenes.new('dn')
    img = bpy.data.images.new('dn_in', W, H, float_buffer=True, alpha=True)
    a = np.ones((H, W, 4), np.float32)
    a[..., :3] = arr
    img.pixels.foreach_set(a.ravel())
    ng = bpy.data.node_groups.new('dncomp', 'CompositorNodeTree')
    sc.compositing_node_group = ng
    inode = ng.nodes.new('CompositorNodeImage')
    inode.image = img
    dn = ng.nodes.new('CompositorNodeDenoise')
    ng.interface.new_socket(name='Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    out = ng.nodes.new('NodeGroupOutput')
    ng.links.new(inode.outputs['Image'], dn.inputs['Image'])
    ng.links.new(dn.outputs['Image'], out.inputs[0])
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    cam = bpy.data.cameras.new('dc')
    co = bpy.data.objects.new('dc', cam)
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'GPU'
    sc.render.image_settings.file_format = 'OPEN_EXR'
    sc.render.image_settings.color_depth = '16'
    path = os.path.join(TMP, 'dn.exr')
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=sc.name)
    r = bpy.data.images.load(path, check_existing=False)
    b = np.empty(W * H * 4, np.float32)
    r.pixels.foreach_get(b)
    bpy.data.images.remove(r)
    bpy.data.images.remove(img)
    bpy.data.cameras.remove(cam)
    bpy.data.scenes.remove(sc)
    bpy.data.node_groups.remove(ng)
    return b.reshape(H, W, 4)[..., :3].copy()


def downsample(a, f):
    if f == 1:
        return a
    H, W = a.shape[:2]
    return a.reshape(H // f, f, W // f, f, -1).mean((1, 3))


def save_webp(path, rgb, quality):
    H, W = rgb.shape[:2]
    img = bpy.data.images.new('out', W, H, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    a = np.ones((H, W, 4), np.float32)
    a[..., :3] = rgb
    img.pixels.foreach_set(a.ravel())
    img.filepath_raw = path
    img.file_format = 'WEBP'
    img.save(quality=quality)
    bpy.data.images.remove(img)


def encode(arr, path, coverage, quality=90, scale=None):
    lum = arr.max(axis=2)
    if scale is None:
        vals = lum[coverage]
        scale = float(np.percentile(vals, 99.6)) * 1.25 if vals.size else 1.0
        scale = max(0.25, min(scale, 16.0))
    enc = np.clip(arr / scale, 0, 1) ** (1 / GAMMA)
    rng = np.random.default_rng(1)
    enc = np.clip(enc + (rng.random(enc.shape[:2])[..., None] - 0.5) / 255.0, 0, 1)
    save_webp(path, enc.astype(np.float32), quality)
    return scale


# --------------------------------------------------------------------------- robust GPU bake
def captured(fn):
    """Run fn and return everything Cycles printed meanwhile (it logs from C++,
    so the file descriptors are redirected, not sys.stdout)."""
    path = os.path.join(TMP, 'bake_call.log')
    sys.stdout.flush()
    sys.stderr.flush()
    saved = os.dup(1), os.dup(2)
    with open(path, 'w') as f:
        os.dup2(f.fileno(), 1)
        os.dup2(f.fileno(), 2)
        try:
            fn()
        finally:
            sys.stdout.flush()
            sys.stderr.flush()
            os.dup2(saved[0], 1)
            os.dup2(saved[1], 2)
            os.close(saved[0])
            os.close(saved[1])
    return open(path, errors='replace').read()


def bake_checked(sc, call, what, img):
    """Metal occasionally drops a command buffer when the GPU is busy elsewhere,
    which silently leaves black or garbage patches: detect that, put the image
    back the way it was and bake again with shorter command buffers."""
    before = np.empty(len(img.pixels), np.float32)
    img.pixels.foreach_get(before)
    # The errors come and go with whatever else is using the GPU, so wait them out;
    # the CPU is only a last resort (a full size atlas takes very long there).
    tries = [('GPU', 256), ('GPU', 192), ('GPU', 128)] + [('GPU', 128), ('GPU', 96)] * 12 + [('CPU', 512)]
    for attempt, (device, tile) in enumerate(tries):
        if attempt:
            img.pixels.foreach_set(before)
        sc.cycles.device = device
        sc.cycles.use_auto_tile = True
        sc.cycles.tile_size = tile
        out = captured(call)
        if 'GPU Hang' not in out and 'Command buffer not completed' not in out and 'Out of memory' not in out:
            sc.cycles.device = 'GPU'
            return
        why = next((ln.strip() for ln in out.splitlines()
                    if 'GPU Hang' in ln or 'Command buffer' in ln or 'Out of memory' in ln or 'Error' in ln), '')
        log(f'{what}: GPU trouble on attempt {attempt + 1}, baking again ({why[:240]})')
        time.sleep(min(45, 4 + 4 * attempt))
    raise RuntimeError(f'could not bake {what}')


def split_chunks(part_ids, uv1, count):
    """Parts of one atlas in `count` groups of roughly equal texel area, so each
    bake call stays short (and cheap to repeat)."""
    areas = []
    for pi in part_ids:
        p = B.parts[pi]
        a = 0.0
        for fi in range(len(p.F)):
            q = uv1.get((pi, fi))
            if q is not None:
                x, y = q[:, 0], q[:, 1]
                a += abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) * 0.5
        areas.append(a)
    chunks = [[] for _ in range(count)]
    load = [0.0] * count
    for i in np.argsort(areas)[::-1]:
        k = int(np.argmin(load))
        chunks[k].append(part_ids[i])
        load[k] += areas[i] + 1e-7
    return [sorted(c) for c in chunks if c]


def dilate(rgb, cov, steps):
    """Grow chart colours into the empty texels around them."""
    rgb, cov = rgb.copy(), cov.copy()
    for _ in range(steps):
        acc = np.zeros_like(rgb)
        n = np.zeros(cov.shape, np.float32)
        for axis, shift in ((0, 1), (0, -1), (1, 1), (1, -1)):
            m = np.roll(cov, shift, axis)
            acc += np.roll(rgb, shift, axis) * m[..., None]
            n += m
        grow = (~cov) & (n > 0)
        rgb[grow] = acc[grow] / n[grow][:, None]
        cov |= grow
    return rgb


# --------------------------------------------------------------------------- main
def main():
    build_geometry()
    for p in B.parts:
        if p.U is None:
            box_uv(p)

    uv1 = {}
    density = []
    for a, res in enumerate(ATLAS_RES):
        m, s = pack_atlas(a, res)
        uv1.update(m)
        density.append(s)
        log(f'atlas {a}: {res}px, {s:.0f} px/m')

    sc = reset_scene()

    # ------------------------------------------------------------ bake meshes
    bake_mats = {}

    def bmat_for(p):
        key = (p.mat, p.atlas)
        if key not in bake_mats:
            bake_mats[key] = MATS.make_blender_material(p.mat, p.atlas)
        return bake_mats[key]

    by_atlas = {a: [i for i, p in enumerate(B.parts) if p.atlas == a] for a in (-1, 0, 1, 2)}
    baked = [[make_object(f'bake{a}_{k}', ids, uv1, bmat_for, True) for k, ids in enumerate(split_chunks(by_atlas[a], uv1, 1 if DRAFT else CHUNKS))]
             for a in (0, 1, 2)]
    occ_ids = [i for i in by_atlas[-1] if B.parts[i].mat in MATS.PROBE_LIT]
    if occ_ids:
        make_object('occluders', occ_ids, {}, bmat_for)

    meta_path = os.path.join(MODEL_DIR, 'suite.json')
    old_maps = None
    if os.path.exists(meta_path):
        try:
            old_maps = json.load(open(meta_path)).get('maps')
        except Exception:
            old_maps = None

    maps = old_maps if NOBAKE else None
    if not NOBAKE:
        maps = [dict(old_maps[a]) if (ONLY and old_maps) else {} for a in range(3)]
        cols = make_lights()
        sc.cycles.max_bounces = 6
        sc.cycles.diffuse_bounces = 4
        sc.cycles.sample_clamp_indirect = 6.0
        sc.cycles.use_light_tree = True
        sc.cycles.caustics_reflective = False
        sc.cycles.caustics_refractive = False
        sc.cycles.use_adaptive_sampling = True
        sc.cycles.adaptive_threshold = 0.008
        sc.render.bake.margin = 6
        sc.render.bake.margin_type = 'EXTEND'
        sc.render.bake.use_selected_to_active = False
        samples = {'lamps': 160, 'fire': 128, 'sky': 192, 'ao': 64}
        if DRAFT:
            samples = {'lamps': 48, 'fire': 32, 'sky': 64, 'ao': 16}
        iso, iso_objects, show_only = None, [], None
        for group in ('lamps', 'fire', 'sky', 'ao'):
            if ONLY and group not in ONLY:
                continue
            if group == 'ao':
                def iso_key(i):
                    r = B.parts[i].root
                    return r if r.startswith(('loose_', 'wall_', 'door_', 'ceiling')) else 'static'

                iso = [[], [], []]
                for a in (0, 1, 2):
                    by_key = {}
                    for i in by_atlas[a]:
                        by_key.setdefault(iso_key(i), []).append(i)
                    for key, ids in sorted(by_key.items()):
                        ob = make_object(f'ao{a}_{key}', ids, uv1, bmat_for, True)
                        iso[a].append((key, ob))
                        iso_objects.append((key, ob))
                for objects in baked:
                    for ob in objects:
                        ob.hide_render = True
                occluders = bpy.data.objects.get('occluders')

                def show_only(key):
                    for other, ob in iso_objects:
                        ob.hide_render = other != key
                    if occluders:
                        occluders.hide_render = key != 'static'
            for g, c in cols.items():
                for o in c.objects:
                    o.hide_render = g != group
            set_world(0.45 if group == 'sky' else 0.0)
            MATS.set_emission(group)
            sc.cycles.samples = samples[group]
            for a, objects in enumerate(baked):
                res = ATLAS_RES[a] // (4 if DRAFT else DOWN[group])
                img = bpy.data.images.new(f'bk_{group}_{a}', res, res, float_buffer=True, alpha=True)
                img.colorspace_settings.name = 'Non-Color'
                img.pixels.foreach_set(np.zeros(res * res * 4, np.float32))
                for (mn, ma), mat in bake_mats.items():
                    if ma == a:
                        MATS.set_bake_image(mat, img)
                t = time.time()
                sc.render.bake.margin = 0
                if group == 'ao':
                    sc.world.light_settings.distance = 0.22
                    call = lambda: bpy.ops.object.bake(type='AO', use_clear=False)
                else:
                    call = lambda: bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, use_clear=False)
                # The ambient map is only used once things have come apart or lifted
                # off, so each moving thing is occluded by itself alone: otherwise the
                # table would leave a black disc on the rug when it floats away.
                jobs = [(None, ob) for ob in objects] if group != 'ao' else iso[a]
                for k, (key, ob) in enumerate(jobs):
                    if key is not None:
                        show_only(key)
                    for o in bpy.context.scene.objects:
                        o.select_set(False)
                    ob.select_set(True)
                    bpy.context.view_layer.objects.active = ob
                    bake_checked(sc, call, f'{group} atlas {a} part {k}', img)
                buf = np.empty(res * res * 4, np.float32)
                img.pixels.foreach_get(buf)
                bpy.data.images.remove(img)
                buf = buf.reshape(res, res, 4)
                rgb = buf[..., :3].copy()
                tb = time.time() - t
                rgb = np.nan_to_num(rgb, nan=0.0, posinf=20.0, neginf=0.0)
                cov = buf[..., 3] > 0.5
                rgb = dilate(rgb, cov, 3 if DRAFT else 7)
                rgb = denoise(rgb)
                rgb = np.maximum(rgb, 0)
                fn = f'a{a}_{group}.webp'
                if group == 'ao':
                    enc = np.clip(rgb.mean(axis=2, keepdims=True), 0, 1).repeat(3, axis=2)
                    save_webp(os.path.join(LM_DIR, fn), enc.astype(np.float32), 85)
                    scale = 1.0
                else:
                    scale = encode(rgb, os.path.join(LM_DIR, fn), cov, quality=92 if group == 'lamps' else 90)
                maps[a][group] = {'file': fn, 'scale': scale}
                size = os.path.getsize(os.path.join(LM_DIR, fn)) / 1e6
                mean = float(rgb[cov].mean()) if cov.any() else 0
                log(f'baked {group} atlas {a}: {tb:.1f}s, mean {mean:.3f}, scale {scale:.2f}, {size:.2f} MB')

    export(uv1, maps, density)


def export(uv1, maps, density):
    sc = reset_scene()
    mats = {}

    def mat_for(p):
        key = (p.mat, p.atlas)
        if key not in mats:
            name = f'{p.mat}__a{p.atlas}' if p.atlas >= 0 else f'{p.mat}__none'
            m = bpy.data.materials.new(name)
            mats[key] = m
        return mats[key]

    groups = {}
    for i, p in enumerate(B.parts):
        groups.setdefault((p.root, p.atlas), []).append(i)
    for (root, atlas), ids in sorted(groups.items()):
        make_object(f'{root}__{atlas if atlas >= 0 else "n"}', ids, uv1, mat_for)
    out = os.path.join(MODEL_DIR, 'suite.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_normals=True,
                              export_texcoords=True, export_tangents=False, export_materials='EXPORT',
                              export_animations=False, export_apply=False)
    MATS.quantize_glb(out)
    meta = {
        'roots': B.roots,
        'markers': B.markers,
        'maps': maps,
        'gamma': GAMMA,
        'density': density,
    }
    with open(os.path.join(MODEL_DIR, 'suite.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    log(f'exported {out}: {os.path.getsize(out) / 1e6:.2f} MB, {len(groups)} mesh groups')


if __name__ == '__main__':
    main()
