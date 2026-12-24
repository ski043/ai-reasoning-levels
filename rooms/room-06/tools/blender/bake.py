"""Builds the room, bakes its light into three maps and writes everything the app loads.
Usage: bake.py OUT_DIR SIZE SAMPLES [pass ...]     passes: lens lamps ocean (none: geometry only)"""
import os, sys, math, time
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
import numpy as np
from PIL import Image
import room, kit

OUT, SIZE, SPP, PASSES = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
T = time.time()
log = lambda *a: print(f'[{time.time() - T:5.1f}s]', *a, flush=True)
RANGE = dict(lens=6., lamps=3., ocean=1.)       # brightest value each map can hold

objs = room.build(); sc = bpy.context.scene
FREE = ('lens_glass', 'lens_frame', 'lens_mantle')          # the turning optic is lit by its own shader
atlas = [o for o in objs if not o.name.startswith(FREE) and o['group'] not in ('glow', 'glassware')]
log('built', len(objs), 'objects')


def select(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


# --- one light map layout for everything ---------------------------------------
for i, o in enumerate(atlas):
    me = o.data; n = len(me.loops)
    me.uv_layers.active = me.uv_layers['Light']
    for nm, v in (('oid', np.full(n, i)), ('lid', np.arange(n))):
        me.attributes.new(nm, 'INT', 'CORNER').data.foreach_set('value', v.astype('i4'))
    d = {'dome': .45, 'ledge': .4, 'floor': .8}.get(o.name, 1.)
    me.attributes.new('den', 'FLOAT', 'FACE').data.foreach_set('value', np.full(len(me.polygons), d, 'f'))
smart = [o for o in atlas if o['light'] == 'smart']
select(smart); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=.3, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
dup = []
for o in atlas:
    c = bpy.data.objects.new('b', o.data.copy()); c.matrix_world = o.matrix_world; sc.collection.objects.link(c); dup.append(c)
select(dup); bpy.ops.object.join(); bk = bpy.context.view_layer.objects.active; bk.name = 'bake'
me = bk.data; me.uv_layers.active = me.uv_layers['Light']
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')
n = len(me.loops); uv = np.empty(n * 2, 'f'); me.uv_layers['Light'].data.foreach_get('uv', uv)
den = np.empty(len(me.polygons), 'f'); me.attributes['den'].data.foreach_get('value', den)
tot = np.empty(len(me.polygons), 'i4'); me.polygons.foreach_get('loop_total', tot)
uv = uv.reshape(-1, 2) * np.repeat(den, tot)[:, None]; me.uv_layers['Light'].data.foreach_set('uv', uv.ravel())
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', margin_method='FRACTION', margin=1.6 / SIZE, shape_method='AABB', scale=True)
bpy.ops.object.mode_set(mode='OBJECT')
me.uv_layers['Light'].data.foreach_get('uv', uv := np.empty(n * 2, 'f')); uv = uv.reshape(-1, 2)
oid, lid = np.empty(n, 'i4'), np.empty(n, 'i4'); me.attributes['oid'].data.foreach_get('value', oid); me.attributes['lid'].data.foreach_get('value', lid)
for i, o in enumerate(atlas):
    k = oid == i; a = np.empty((k.sum(), 2), 'f'); a[lid[k]] = uv[k]; o.data.uv_layers['Light'].data.foreach_set('uv', a.ravel())
log('packed', uv.min(), uv.max())

# --- export --------------------------------------------------------------------
os.makedirs(OUT, exist_ok=True)
for o in objs:
    for nm in ('oid', 'lid', 'den'):
        if nm in o.data.attributes: o.data.attributes.remove(o.data.attributes[nm])
    o.data.uv_layers.active = o.data.uv_layers['Tex']; o.data.uv_layers['Tex'].active_render = True


def export(obs, name):
    select(obs)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', use_selection=True, export_format='GLB', export_materials='EXPORT', export_image_format='NONE',
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False, export_apply=False, export_yup=True, export_tangents=False)
    log('wrote', name, os.path.getsize(f'{OUT}/{name}.glb') // 1024, 'KB')


dyn = [o for o in objs if o['group'] == 'dyn']
export(dyn, 'moving')
static = []
for o in objs:
    if o['group'] == 'dyn': continue
    c = bpy.data.objects.new('s', o.data.copy()); sc.collection.objects.link(c); static.append(c)
select(static); bpy.ops.object.join(); st = bpy.context.view_layer.objects.active; st.name = 'room'
export([st], 'room'); bpy.data.objects.remove(st)
if not PASSES: sys.exit()

# --- bake ----------------------------------------------------------------------
for o in objs: o.hide_render = True
sc.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); sc.cycles.device = 'GPU'
sc.cycles.samples = SPP; sc.cycles.max_bounces = 8; sc.cycles.diffuse_bounces = 6; sc.cycles.sample_clamp_indirect = 4; sc.cycles.use_adaptive_sampling = False
targets = []
for m in bpy.data.materials:
    t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Metallic'].default_value = 0; b.inputs['Specular IOR Level'].default_value = 0
    x = t.nodes.new('ShaderNodeTexImage'); t.nodes.active = x; targets.append(x)
w = bpy.data.worlds.new('w'); sc.world = w; nt = w.node_tree; bg = nt.nodes.get('Background')


def lamp(loc, r, watts, color, spot=None):
    l = bpy.data.lights.new('l', 'SPOT' if spot else 'POINT'); l.energy = watts; l.shadow_soft_size = r; l.color = color
    o = bpy.data.objects.new('l', l); o.location = loc; sc.collection.objects.link(o)
    if spot: l.spot_size, l.spot_blend = math.radians(spot), .8
    return o


def lights(which):
    for o in [o for o in sc.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
    bg.inputs['Strength'].default_value = 0
    WARM = (1, .62, .30)
    if which == 'lens':
        lamp((0, 0, 3.42), .32, 620, (1, .70, .40))
    elif which == 'lamps':
        P = kit.polar
        for g in objs:                          # every glowing thing that stands still
            if g['group'] != 'glow': continue
            c = sum((v.co for v in g.data.vertices), kit.Vector()) / len(g.data.vertices)
            nm = g.name.split('.')[0]
            if nm == 'lamp_bed': lamp(c, .09, 26, WARM)
            elif nm == 'lamp_desk': lamp(c, .03, 24, WARM)
            elif nm == 'lamp_door': lamp(c + kit.Vector((0, .10, 0)), .06, 34, WARM)
            elif nm == 'ember': lamp(c + kit.Vector(P(-.05, -130)), .03, 3.2, (1, .22, .04))
        lamp((0, 0, 1.44), .05, 16, (1, .66, .36))                # inside the clockwork
        o = lamp((0, -.98, 1.80), .03, 22, (1, .70, .42), spot=80); o.rotation_euler = (kit.Vector((0, -.60, 1.10)) - o.location).to_track_quat('-Z', 'Y').to_euler()
    else:
        co = nt.nodes.new('ShaderNodeTexCoord'); se = nt.nodes.new('ShaderNodeSeparateXYZ'); ra = nt.nodes.new('ShaderNodeValToRGB'); mr = nt.nodes.new('ShaderNodeMapRange')
        mr.inputs[1].default_value = -1; nt.links.new(co.outputs['Generated'], se.inputs[0]); nt.links.new(se.outputs[2], mr.inputs[0]); nt.links.new(mr.outputs[0], ra.inputs[0]); nt.links.new(ra.outputs[0], bg.inputs['Color'])
        e = ra.color_ramp.elements; e[0].position = .25; e[0].color = (.05, .42, .40, 1); e[1].position = .85; e[1].color = (.10, .42, .95, 1); x = e.new(.5); x.color = (.06, .50, .70, 1)
        bg.inputs['Strength'].default_value = .8


def denoise(img):
    """Open Image Denoise, by way of the compositor."""
    path = f'{OUT}/_noisy_{img.name}.exr'; img.filepath_raw = path; img.file_format = 'OPEN_EXR'; img.save()
    s = bpy.data.scenes.new('d'); s.render.resolution_x = s.render.resolution_y = SIZE; s.render.resolution_percentage = 100
    g = bpy.data.node_groups.new('d', 'CompositorNodeTree'); s.compositing_node_group = g
    g.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    i = g.nodes.new('CompositorNodeImage'); i.image = bpy.data.images.load(path); d = g.nodes.new('CompositorNodeDenoise'); o = g.nodes.new('NodeGroupOutput')
    g.links.new(i.outputs[0], d.inputs[0]); g.links.new(d.outputs[0], o.inputs[0])
    s.render.image_settings.file_format = 'OPEN_EXR'; s.render.filepath = f'{OUT}/_clean_{img.name}.exr'; s.view_settings.view_transform = 'Raw'
    c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(c); s.camera = c; s.render.engine = 'CYCLES'; s.cycles.samples = 1
    bpy.ops.render.render(write_still=True, scene=s.name)
    r = bpy.data.images.load(f'{OUT}/_clean_{img.name}.exr', check_existing=False); b = np.empty(SIZE * SIZE * 4, 'f'); r.pixels.foreach_get(b)
    bpy.data.scenes.remove(s); os.remove(path); os.remove(f'{OUT}/_clean_{img.name}.exr')
    return b.reshape(SIZE, SIZE, 4)[..., :3]


for which in PASSES:
    img = bpy.data.images.new('light', SIZE, SIZE, alpha=False, float_buffer=True, is_data=True)
    for x in targets: x.image = img
    lights(which); select([bk]); bk.data.uv_layers.active = bk.data.uv_layers['Light']
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, margin_type='EXTEND', use_clear=True)
    a = np.empty(SIZE * SIZE * 4, 'f'); img.pixels.foreach_get(a); a = a.reshape(SIZE, SIZE, 4)[..., :3]
    log('baked', which, 'mean', a.mean((0, 1)).round(3), '99.9%', np.percentile(a, 99.9).round(2))
    try: a = denoise(img)
    except Exception as e: log('no denoising:', e)
    # square root keeps the dark end smooth in 8 bits; a little noise hides the last steps
    e = np.sqrt(np.clip(a[::-1] / RANGE[which], 0, 1)) * 255 + np.random.default_rng(1).uniform(-.5, .5, (SIZE, SIZE, 1))
    Image.fromarray(np.clip(np.round(e), 0, 255).astype('u1')).save(f'{OUT}/light_{which}.webp', quality=94, method=4)
    log('wrote', which)
